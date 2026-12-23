import type { CommandResult } from '../detect/index.ts';
import { makeDetectEnv, makeTempRoot } from './helpers.ts';

export const ORCA = '/usr/bin/orca-ide';
export const APPROVE_FINGERPRINT = 'ap1-abc123';

export interface FakeMachineOptions {
  root?: string;
  /** Plugin ids Orca already has. */
  installedPlugins?: string[];
  /** Exit code of `plugin install`: 3 answers `approval_required`. */
  installExit?: 0 | 1 | 3;
  /** Automations Orca already has. */
  automations?: Array<Record<string, unknown>>;
  ghInstalled?: boolean;
  ghScopes?: string;
  ghOwnerType?: string;
  noOrca?: boolean;
}

export interface Call {
  command: string;
  args: readonly string[];
}

const ok = (stdout = ''): CommandResult => ({ code: 0, stdout, stderr: '' });

/** A machine with a fake Orca CLI and a fake `gh`. Nothing real is ever run. */
export function makeFakeMachine(options: FakeMachineOptions = {}) {
  const root = options.root ?? makeTempRoot();
  const plugins = [...(options.installedPlugins ?? [])];
  const automations = [...(options.automations ?? [])];
  let scopes = options.ghScopes ?? "'repo', 'read:org'";
  const bins: Record<string, string> = {};
  if (options.noOrca !== true) {
    bins['orca-ide'] = ORCA;
  }
  if (options.ghInstalled !== false) {
    bins.gh = '/usr/bin/gh';
  }
  const env = makeDetectEnv({
    root,
    bins,
    run: (command, args) => {
      if (command === 'git') {
        return ok();
      }
      if (command === 'gh') {
        if (args[0] === 'api') {
          return ok(`${options.ghOwnerType ?? 'User'}\n`);
        }
        return ok(`Logged in\n  - Token scopes: ${scopes}\n`);
      }
      if (command !== ORCA) {
        return { code: 127, stdout: '', stderr: 'not found' };
      }
      const key = args.slice(0, 2).join(' ');
      if (key === 'status') {
        return ok();
      }
      if (key === 'plugin list') {
        return ok(JSON.stringify({ plugins: plugins.map((id) => ({ id, enabled: true })) }));
      }
      if (key === 'plugin install') {
        if (options.installExit === 3) {
          return {
            code: 3,
            stdout: JSON.stringify({
              ok: false,
              error: {
                code: 'approval_required',
                fingerprint: APPROVE_FINGERPRINT,
                access: [{ kind: 'worker', reason: 'runs the sync worker' }, { kind: 'panel' }],
              },
            }),
            stderr: '',
          };
        }
        if (options.installExit === 1) {
          return { code: 1, stdout: '', stderr: 'boom' };
        }
        plugins.push('loomwork');
        return ok(JSON.stringify({ ok: true, plugin: { id: 'loomwork' } }));
      }
      if (key === 'automations list') {
        return ok(JSON.stringify({ automations }));
      }
      if (key === 'automations create') {
        const name = args[args.indexOf('--name') + 1];
        automations.push({ name, repo: args[args.indexOf('--repo') + 1] });
        return ok(JSON.stringify({ ok: true }));
      }
      return { code: 1, stdout: '', stderr: `unexpected: ${args.join(' ')}` };
    },
  });
  return {
    root,
    env,
    automations,
    grantScope: () => {
      scopes = "'repo', 'project'";
    },
    orcaCalls: (): Call[] => env.calls.filter((call) => call.command === ORCA),
    ghCalls: (): Call[] => env.calls.filter((call) => call.command === 'gh'),
  };
}
