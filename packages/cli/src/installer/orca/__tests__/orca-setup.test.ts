import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeBacklog } from '../../__tests__/helpers.ts';
import { ORCA, APPROVE_FINGERPRINT, makeFakeMachine } from '../../__tests__/fake-tools.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { runInstaller, type InstallerFlags } from '../../steps/index.ts';

const CACHE_DIR = ['.loomwork-cache', 'orca-plugin', 'loomwork'];

function hasSymlink(dir: string): boolean {
  return readdirSync(dir).some((entry) => {
    const full = path.join(dir, entry);
    return lstatSync(full).isSymbolicLink() || (lstatSync(full).isDirectory() && hasSymlink(full));
  });
}

async function install(
  machine: ReturnType<typeof makeFakeMachine>,
  flags: InstallerFlags = {},
  answers: Record<string, unknown> = {},
) {
  const out: string[] = [];
  const packaged: string[] = [];
  const state = await runInstaller({
    detectEnv: machine.env,
    flags: { yes: true, name: 'demo', language: 'es', tools: ['claude'], ...flags },
    io: {
      prompts: scriptedPort(answers),
      out: (line) => out.push(line),
      backlog: fakeBacklog(),
      orca: {
        packagePlugin: ({ outDir }) => {
          mkdirSync(path.join(outDir, 'worker'), { recursive: true });
          writeFileSync(path.join(outDir, 'orca-plugin.json'), '{"id":"loomwork"}');
          writeFileSync(path.join(outDir, 'worker/worker.mjs'), '//');
          packaged.push(outDir);
          return { id: 'loomwork', version: '1.0.0', outDir, capabilities: ['worker', 'panel'] };
        },
      },
      github: {
        refreshScope: async () => false,
        syncInit: async () => {
          throw new Error('not used here');
        },
      },
    },
    nodeRange: '>=22',
  });
  return { state, out, packaged, text: out.join('\n') };
}

describe('AC1: the Orca plugin', () => {
  it('AC1: packages without symlinks, installs, never approves, skips an installed plugin, never uses -dev', async () => {
    const fresh = makeFakeMachine();
    const first = await install(fresh);
    const dir = path.join(fresh.root, ...CACHE_DIR);
    expect(first.packaged).toEqual([dir]);
    expect(hasSymlink(dir)).toBe(false);
    const installCall = fresh.orcaCalls().find((call) => call.args[1] === 'install');
    expect(installCall?.args).toEqual(['plugin', 'install', dir, '--json']);

    const gated = makeFakeMachine({ installExit: 3 });
    const second = await install(gated);
    const gatedDir = path.join(gated.root, ...CACHE_DIR);
    expect(gated.orcaCalls().some((call) => call.args.includes('--approve'))).toBe(false);
    expect(second.text).toContain(
      `${ORCA} plugin install ${gatedDir} --approve ${APPROVE_FINGERPRINT}`,
    );
    expect(second.text).toContain('worker');
    expect(second.text).toContain('panel');
    expect(second.state.stopped).toBeUndefined();
    expect(second.state.summary).not.toBeNull();

    const installed = makeFakeMachine({ installedPlugins: ['loomwork'] });
    const third = await install(installed);
    expect(installed.orcaCalls().some((call) => call.args[1] === 'install')).toBe(false);
    expect(third.text).toMatch(/loomwork.*already installed/i);

    for (const machine of [fresh, gated, installed]) {
      const everything = machine.orcaCalls().flatMap((call) => call.args);
      expect(everything.some((arg) => arg.includes('loomwork-dev'))).toBe(false);
    }
  });
});

function stubLoomwork(root: string, json: string): void {
  const bin = path.join(root, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, 'loomwork'), `#!/bin/sh\necho '${json}'\n`);
  chmodSync(path.join(bin, 'loomwork'), 0o755);
}

function runPrecheck(root: string, precheck: string): number {
  return spawnSync('sh', ['-c', precheck], { cwd: root, encoding: 'utf8' }).status ?? -1;
}

describe('AC2: the sync automation', () => {
  it('AC2: is created once with the 10-minute rule, the precheck, the language prompt and the runner', async () => {
    const machine = makeFakeMachine();
    await install(machine);
    const creates = machine
      .orcaCalls()
      .filter((call) => call.args.join(' ').startsWith('automations create'));
    expect(creates).toHaveLength(1);
    const args = creates[0]!.args;
    const value = (flag: string): string | undefined => args[args.indexOf(flag) + 1];
    expect(value('--name')).toBe('Loomwork · sync');
    expect(value('--trigger')).toBe('*/10 * * * *');
    expect(value('--provider')).toBe('claude');
    expect(args).toContain('--extra-agent-args=--model claude-haiku-5-5');
    expect(value('--repo')).toBe(`path:${machine.root}`);
    expect(value('--workspace-mode')).toBe('existing');
    expect(args).toContain('--json');
    expect(value('--prompt')).toContain('loomwork sync --dry-run');
    expect(value('--prompt')).toMatch(/resum/i);
    expect(value('--prompt')).toMatch(/3.{1,3}5/);

    const precheck = value('--precheck') ?? '';
    stubLoomwork(machine.root, '{"ok":true,"mode":"sync","result":{"warnings":[]}}');
    expect(runPrecheck(machine.root, precheck)).toBe(1);
    stubLoomwork(machine.root, '{"ok":true,"mode":"sync","result":{"warnings":["x"]}}');
    expect(runPrecheck(machine.root, precheck)).toBe(0);
    stubLoomwork(machine.root, 'not json');
    expect(runPrecheck(machine.root, precheck)).toBe(0);

    await install(machine);
    expect(
      machine.orcaCalls().filter((call) => call.args.join(' ').startsWith('automations create')),
    ).toHaveLength(1);

    const skipped = makeFakeMachine();
    await install(skipped, { automation: false });
    expect(
      skipped.orcaCalls().some((call) => call.args.join(' ').startsWith('automations create')),
    ).toBe(false);
    expect(existsSync(path.join(skipped.root, ...CACHE_DIR))).toBe(true);
  });
});
