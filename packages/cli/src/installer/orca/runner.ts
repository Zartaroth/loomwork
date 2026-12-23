import type { RosterConfig } from '@loomwork/core';
import type { Runner } from './types.ts';

/** The tools Orca can launch as an automation provider, cheapest first. */
const PROVIDERS_CHEAPEST_FIRST = ['claude', 'codex', 'antigravity'] as const;
/** Tools whose CLI takes `--model <id>`. Others use their own default model. */
const MODEL_FLAG_TOOLS = new Set(['claude', 'codex']);

/** The roster's runner, or else the cheapest selected tool Orca can launch. */
export function pickRunner(roster: RosterConfig, tools: readonly string[]): Runner | null {
  const runner = roster.runner;
  if (
    runner !== undefined &&
    (PROVIDERS_CHEAPEST_FIRST as readonly string[]).includes(runner.tool)
  ) {
    return {
      tool: runner.tool,
      ...(runner.model === undefined ? {} : { model: runner.model }),
      ...(runner.effort === undefined ? {} : { effort: runner.effort }),
    };
  }
  const tool = PROVIDERS_CHEAPEST_FIRST.find((provider) => tools.includes(provider));
  return tool === undefined ? null : { tool };
}

/** `--extra-agent-args=--model X --effort Y`, or null when the tool takes neither flag. */
export function modelArgument(runner: Runner): string | null {
  if (!MODEL_FLAG_TOOLS.has(runner.tool)) {
    return null;
  }
  const flags = [
    ...(runner.model === undefined ? [] : [`--model ${runner.model}`]),
    ...(runner.effort === undefined ? [] : [`--effort ${runner.effort}`]),
  ];
  return flags.length === 0 ? null : `--extra-agent-args=${flags.join(' ')}`;
}
