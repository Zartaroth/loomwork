import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { makeDetectEnv } from '../../__tests__/helpers.ts';
import type { CommandResult } from '../../detect/index.ts';
import { AUTOMATION_NAME, automationExists } from '../automation.ts';
import { installPlugin, installedPlugin } from '../plugin.ts';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const ORCA = '/usr/bin/orca-ide';

function fixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(DIR, name), 'utf8')) as Record<string, unknown>;
}

function envAnswering(answer: CommandResult, root = '/work/demo') {
  return makeDetectEnv({ root, run: () => answer });
}

const json = (value: unknown, code = 0): CommandResult => ({
  code,
  stdout: JSON.stringify(value),
  stderr: '',
});

describe('AC1: real Orca JSON — plugin list and approval', () => {
  it('AC1: finds local.loomwork in the real list and never mistakes loomwork-dev for it', async () => {
    const real = envAnswering(json(fixture('plugin-list.json')));
    expect(await installedPlugin(real, ORCA)).toEqual({ version: '0.1.0' });

    const onlyDev = fixture('plugin-list.json') as {
      result: { plugins: Array<{ pluginKey: string }> };
    };
    onlyDev.result.plugins = onlyDev.result.plugins
      .filter((plugin) => plugin.pluginKey.endsWith('.loomwork'))
      .map((plugin) => ({ ...plugin, pluginKey: 'local.loomwork-dev' }));
    expect(await installedPlugin(envAnswering(json(onlyDev)), ORCA)).toBeNull();
  });

  it("AC1: shows the execution line first, then each capability, and Orca's own approve command", async () => {
    const env = envAnswering(json(fixture('plugin-install-approval-required.json'), 3));
    const outcome = await installPlugin({
      env,
      command: ORCA,
      port: {
        packagePlugin: ({ outDir }) => ({
          id: 'loomwork',
          version: '0.1.0',
          outDir,
          capabilities: [],
        }),
      },
    });
    expect(outcome.status).toBe('approval-required');
    if (outcome.status !== 'approval-required') {
      return;
    }
    expect(outcome.access[0]).toMatch(/^Runs its own code in a separate Node\.js process/);
    expect(outcome.access[1]).toMatch(/^workspace:read: Read your projects/);
    expect(outcome.access).toHaveLength(6);
    expect(outcome.approveCommand).toBe(
      `${ORCA} plugin install /work/demo/.loomwork-cache/orca-plugin/loomwork-dev --json --approve ap1-e85071ddb2b43e6c4300801169650428`,
    );
  });
});

describe('AC2: real Orca JSON — automations list', () => {
  it('AC2: matches the name and runContext.path, not other repositories', async () => {
    const list = fixture('automations-list.json') as {
      result: { automations: Array<{ name: string; runContext: { path: string } }> };
    };
    const mine = list.result.automations[1]!;
    mine.name = AUTOMATION_NAME;
    expect(await automationExists(envAnswering(json(list)), ORCA)).toBe(true);
    expect(await automationExists(envAnswering(json(list), '/work/other'), ORCA)).toBe(false);
    mine.name = 'Loomwork · sync con GitHub';
    expect(await automationExists(envAnswering(json(list)), ORCA)).toBe(false);
  });
});
