import type { PromptPort, SelectQuestion } from '../prompts/index.ts';

export interface ScriptedPort extends PromptPort {
  /** Ids of the prompts in the order they were asked. */
  readonly asked: string[];
}

/** Answers prompts by id; a prompt without a scripted answer takes its initial value. */
export function scriptedPort(answers: Record<string, unknown> = {}): ScriptedPort {
  const asked: string[] = [];
  const pick = <T>(id: string, fallback: T): T => {
    asked.push(id);
    return (id in answers ? answers[id] : fallback) as T;
  };
  return {
    asked,
    text: async (q) => pick(q.id, q.initial ?? ''),
    confirm: async (q) => pick(q.id, q.initial ?? true),
    multiselect: async (q) => pick(q.id, q.initial ?? []),
    select: async <T extends string>(q: SelectQuestion<T>) =>
      pick(q.id, q.initial ?? (q.options.find((o) => o.disabled !== true) as { value: T }).value),
  };
}
