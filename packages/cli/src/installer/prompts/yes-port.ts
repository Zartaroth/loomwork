import type { PromptPort } from './port.ts';

/** `--yes`: every prompt takes its initial value (the flag, the detection or the default). */
export function createYesPort(): PromptPort {
  return {
    text: async (question) => question.initial ?? '',
    confirm: async (question) => question.initial ?? true,
    multiselect: async (question) => [...(question.initial ?? [])],
    select: async (question) => {
      if (question.initial !== undefined) {
        return question.initial;
      }
      const first = question.options.find((option) => option.disabled !== true);
      return (first ?? question.options[0]!).value;
    },
  };
}
