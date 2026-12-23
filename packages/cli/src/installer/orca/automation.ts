import type { DetectEnv } from '../detect/index.ts';
import { collectObjects, runOrca } from './cli.ts';
import { buildPrecheck } from './precheck.ts';
import { automationPrompt } from './prompt.ts';
import { modelArgument } from './runner.ts';
import type { AutomationOutcome, Runner } from './types.ts';

export const AUTOMATION_NAME = 'Loomwork · sync';
/** Every 10 minutes (Orca takes a 5-field cron expression). */
export const AUTOMATION_TRIGGER = '*/10 * * * *';

/** Whether an automation with this name already targets this repository. */
export async function automationExists(env: DetectEnv, command: string): Promise<boolean> {
  const { result, json } = await runOrca(env, command, ['automations', 'list', '--json']);
  if (result.code !== 0) {
    return false;
  }
  return collectObjects(json).some(
    (entry) =>
      entry.name === AUTOMATION_NAME &&
      (entry.runContext as { path?: unknown } | undefined)?.path === env.root,
  );
}

export interface CreateAutomationInput {
  readonly env: DetectEnv;
  readonly command: string;
  readonly language: string;
  readonly runner: Runner;
}

export async function createAutomation(input: CreateAutomationInput): Promise<AutomationOutcome> {
  const { env, runner } = input;
  const model = modelArgument(runner);
  const { result } = await runOrca(env, input.command, [
    'automations',
    'create',
    '--name',
    AUTOMATION_NAME,
    '--trigger',
    AUTOMATION_TRIGGER,
    '--precheck',
    buildPrecheck(env.root),
    '--prompt',
    automationPrompt(input.language),
    '--provider',
    runner.tool,
    ...(model === null ? [] : [model]),
    '--repo',
    `path:${env.root}`,
    '--workspace-mode',
    'existing',
    '--json',
  ]);
  if (result.code === 0) {
    return { status: 'created' };
  }
  return {
    status: 'failed',
    reason: result.stderr.trim() || result.stdout.trim() || `exit code ${result.code}`,
  };
}
