import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createIsolatedEnv, writeExecutable, type IsolatedEnv } from '@loomwork/config/test-env';
import { BacklogService } from '../../../../vendor/backlog-core.mjs';
import type { JsonValue, OrcaWorkerApi } from '../../../types/orca-api.ts';

const execFileAsync = promisify(execFile);

const OWNER = {
  role: 'owner',
  tier: null,
  actor: 'owner',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'Test setup',
} as const;

export interface TestProject {
  name: string;
  repoDir: string;
  backlogDir: string | null;
}

export class ProjectLab {
  readonly iso: IsolatedEnv = createIsolatedEnv({ tools: ['cat', 'sleep'] });
  private readonly dirs: string[] = [];

  async git(cwd: string, args: string[]): Promise<string> {
    const { stdout } = await execFileAsync('git', args, { cwd, env: this.iso.env });
    return stdout.trim();
  }

  async createProject(
    name: string,
    options: { initialized?: boolean; branch?: string } = {},
  ): Promise<TestProject> {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), `lw-iso-${name}-`));
    this.dirs.push(parent);
    const repoDir = path.join(parent, name);
    await fs.mkdir(repoDir);
    await this.git(repoDir, ['init', '-b', options.branch ?? 'develop']);
    await this.git(repoDir, ['config', 'user.name', 'Test']);
    await this.git(repoDir, ['config', 'user.email', 'test@example.invalid']);
    await fs.writeFile(path.join(repoDir, 'README.md'), `# ${name}\n`, 'utf8');
    await this.git(repoDir, ['add', 'README.md']);
    await this.git(repoDir, ['commit', '-m', 'chore: init']);
    if (options.initialized === false) {
      return { name, repoDir, backlogDir: null };
    }
    const service = this.service(repoDir);
    const init = await service.init({
      name,
      prefix: 'LW',
      areas: ['core'],
      phases: [{ id: 0, name: 'Base', description: 'Base.' }],
    });
    return { name, repoDir, backlogDir: init.backlogDir };
  }

  service(repoDir: string): BacklogService {
    return new BacklogService({
      cwd: repoDir,
      disablePush: true,
      env: this.iso.env,
      actorOverride: OWNER,
    });
  }

  /** Creates a ticket with fixed branch and PR so two projects can share ids, branches and PRs. */
  async addTicket(
    project: TestProject,
    title: string,
    extra: { branch?: string; pr?: number } = {},
  ): Promise<void> {
    const service = this.service(project.repoDir);
    await service.create({
      title,
      type: 'feature',
      phase: 0,
      area: ['core'],
      role: 'solver',
      size: 'S',
      priority: 'media',
      deps: [],
      branch: extra.branch ?? null,
      body: '### Objective\nx\n',
    });
    if (extra.pr) {
      await service.edit('LW-0001', { pr: extra.pr });
    }
  }

  async addLinkedWorktree(project: TestProject, branch: string): Promise<string> {
    const dir = path.join(path.dirname(project.repoDir), `${project.name}-${branch}`);
    await this.git(project.repoDir, ['worktree', 'add', '-b', branch, dir]);
    return dir;
  }

  /** A `gh` that answers MERGED for the repository folder `alpha` and OPEN for any other. */
  installFakeGh(): void {
    writeExecutable(
      path.join(this.iso.binDir, 'gh'),
      `#!/bin/sh
case "$(pwd -P)" in
  */alpha) echo '{"state":"MERGED","url":"https://example.invalid/alpha/pull/44","isDraft":false,"reviewDecision":null}' ;;
  *) echo '{"state":"OPEN","url":"https://example.invalid/beta/pull/44","isDraft":false,"reviewDecision":null}' ;;
esac
`,
    );
  }

  /**
   * Makes `git remote get-url` (run while a snapshot builds) take `seconds` in the repository
   * folder `alpha`, so a test can move the focus while that board is still loading.
   */
  async slowDownBoardLoadOf(folder: string, seconds: number): Promise<void> {
    const gitLink = path.join(this.iso.binDir, 'git');
    const realGit = await fs.realpath(gitLink);
    await fs.rm(gitLink);
    writeExecutable(
      gitLink,
      `#!/bin/sh
if [ "$1" = "remote" ]; then
  case "$(pwd -P)" in
    */${folder}) sleep ${seconds} ;;
  esac
fi
exec ${realGit} "$@"
`,
    );
  }

  /** Hash of every file of a repository (the backlog included) and of the backlog HEAD. */
  async fingerprint(project: TestProject): Promise<string> {
    const hash = createHash('sha256');
    const walk = async (dir: string): Promise<void> => {
      const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      for (const entry of entries) {
        if (entry.name === 'board.loomwork' || entry.name === 'runs') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'objects' || entry.name === 'logs') continue;
          await walk(full);
        } else if (entry.isFile()) {
          hash.update(full).update(await fs.readFile(full));
        }
      }
    };
    await walk(project.repoDir);
    if (project.backlogDir) {
      hash.update(await this.git(project.backlogDir, ['rev-parse', 'HEAD']));
    }
    return hash.digest('hex');
  }

  async dispose(): Promise<void> {
    this.iso.cleanup();
    for (const dir of this.dirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
}

export interface MockWorkspace {
  id: string;
  path: string;
  branch: string;
  name?: string;
}

export interface AgentFixture {
  workspaceId: string;
  title: string;
  taskTitle: string;
  sessionId?: string;
}

/** An Orca worker API whose focused workspace, workspace list and agents the test controls. */
export function createMultiProjectOrca(options: {
  workspaces: MockWorkspace[];
  focus: string | null;
  agents?: AgentFixture[];
  loomworkPath?: string;
}) {
  const handlers = new Map<string, (input: unknown, ctx: unknown) => Promise<unknown>>();
  const eventHandlers = new Map<string, Array<(payload: unknown) => unknown>>();
  const posts: Array<{ event: string; payload: unknown }> = [];
  const editorOpens: Array<{ workspaceId: string; path: string }> = [];
  const storage = new Map<string, JsonValue>();
  const settings = new Map<string, JsonValue>([['loomworkPath', options.loomworkPath ?? '']]);
  const state = { workspaces: options.workspaces, focus: options.focus };

  const contextOf = () => {
    const ws = state.workspaces.find((item) => item.id === state.focus);
    return ws
      ? { workspaceId: ws.id, branch: ws.branch, displayName: ws.name ?? ws.id, terminals: [] }
      : null;
  };

  const orca = {
    api: { major: 1, minor: 10 },
    commands: { register: () => ({ dispose: () => {} }) },
    events: {
      on: (event: string, fn: (payload: unknown) => unknown) => {
        eventHandlers.set(event, [...(eventHandlers.get(event) ?? []), fn]);
        return { dispose: () => {} };
      },
    },
    host: {
      has: (m: string) =>
        ['workspace.readContext', 'workspace.list', 'agents.list', 'editor.open'].includes(m),
      call: async (method: string, params?: { workspaceId?: string }) => {
        if (method === 'workspace.readContext') return contextOf();
        if (method === 'workspace.list') {
          return {
            workspaces: state.workspaces.map((ws) => ({
              id: ws.id,
              kind: 'worktree',
              name: ws.name ?? ws.id,
              path: ws.path,
              branch: `refs/heads/${ws.branch}`,
              hostId: 'local',
            })),
            truncated: false,
          };
        }
        if (method === 'agents.list') {
          const wanted = params?.workspaceId;
          return {
            agents: (options.agents ?? [])
              .filter((agent) => !wanted || agent.workspaceId === wanted)
              .map((agent) => ({
                terminalId: `term_${agent.workspaceId}`,
                title: agent.title,
                agent: 'claude',
                state: 'working',
                stateStartedAt: 1_000,
                sessionId: agent.sessionId ?? null,
                task: { title: agent.taskTitle },
              })),
          };
        }
        if (method === 'editor.open') {
          editorOpens.push(params as unknown as { workspaceId: string; path: string });
          return { opened: true };
        }
        return {};
      },
    },
    panels: {
      handle: (name: string, fn: (input: unknown, ctx: unknown) => Promise<unknown>) => {
        handlers.set(name, fn);
        return { dispose: () => handlers.delete(name) };
      },
      post: (event: string, payload: unknown) => {
        posts.push({ event, payload });
      },
    },
    storage: {
      get: async (k: string) => storage.get(k) ?? null,
      set: async (k: string, v: JsonValue) => void storage.set(k, v),
      delete: async (k: string) => void storage.delete(k),
      keys: async () => [...storage.keys()],
      onDidChange: () => ({ dispose: () => {} }),
    },
    settings: {
      get: async (key?: string) =>
        key ? settings.get(key) : Object.fromEntries(settings.entries()),
      set: async (k: string, v: JsonValue) => void settings.set(k, v),
      onDidChange: () => ({ dispose: () => {} }),
    },
    grantedCapabilities: [],
    log: () => {},
  } as unknown as OrcaWorkerApi;

  return {
    orca,
    posts,
    editorOpens,
    storage,
    state,
    request: async <T>(
      name: string,
      input?: unknown,
      surface: 'panel' | 'editor' = 'panel',
    ): Promise<T> => {
      const fn = handlers.get(name);
      if (!fn) throw new Error(`Missing handler ${name}`);
      return (await fn(input, {
        panel: { id: `${surface}-1`, surface, contributionId: surface },
        signal: new AbortController().signal,
      })) as T;
    },
    /** Moves the focus and fires `workspace.changed` as Orca does. */
    focus: async (workspaceId: string | null) => {
      state.focus = workspaceId;
      for (const fn of eventHandlers.get('workspace.changed') ?? []) {
        await fn({ context: contextOf() });
      }
    },
    postsOf: (event: string) => posts.filter((item) => item.event === event),
  };
}

export async function waitFor(check: () => boolean, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
