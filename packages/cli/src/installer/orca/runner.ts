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
    return runner.model === undefined
      ? { tool: runner.tool }
      : { tool: runner.tool, model: runner.model };
  }
  const tool = PROVIDERS_CHEAPEST_FIRST.find((provider) => tools.includes(provider));
  return tool === undefined ? null : { tool };
}

/** `--extra-agent-args=…` for the runner's model, or null when the tool has no model flag. */
export function modelArgument(runner: Runner): string | null {
  return runner.model !== undefined && MODEL_FLAG_TOOLS.has(runner.tool)
    ? `--extra-agent-args=--model ${runner.model}`
    : null;
}
