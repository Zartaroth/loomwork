import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BacklogSnapshot } from '@loomwork/board-ui';
import activate, { deactivate, type WorkerMutationResponse } from '../../worker.ts';
import {
  createMultiProjectOrca,
  ProjectLab,
  waitFor,
  type TestProject,
} from './support/projects.ts';

// The worker runs in-process and spawns git (and `gh`) with the process environment, so the
// test points PATH at the isolated folder (git, node, sh and a fake gh) and restores it.
const savedEnv = new Map<string, string | undefined>();
let lab: ProjectLab;

beforeEach(() => {
  lab = new ProjectLab();
  for (const key of ['PATH', 'HOME', 'BACKLOG_DISABLE_PUSH', 'LOOMWORK_DISABLE_SYNC']) {
    savedEnv.set(key, process.env[key]);
  }
  process.env.PATH = lab.iso.env.PATH;
  process.env.HOME = lab.iso.env.HOME;
  process.env.BACKLOG_DISABLE_PUSH = '1';
  process.env.LOOMWORK_DISABLE_SYNC = '1';
});

afterEach(async () => {
  deactivate();
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await lab.dispose();
});

const CREATE = {
  title: 'Written from a surface',
  type: 'feature',
  phase: 0,
  area: ['core'],
  role: 'solver',
  size: 'S',
  priority: 'media',
  deps: [],
  branch: null,
  body: '### Objective\nx\n',
};

function keyOf(snapshot: BacklogSnapshot): string {
  const key = (snapshot as unknown as { projectKey: string | null }).projectKey;
  expect(key).toBeTruthy();
  return key as string;
}

async function ticketCount(project: TestProject): Promise<number> {
  return (await lab.service(project.repoDir).listTicketsFull()).length;
}

describe('LW-0056 AC1: a project without Loomwork never shows another board', () => {
  it('answers not-initialized for the focused project even when another open project shares its branch', async () => {
    const plain = await lab.createProject('plain', { initialized: false });
    const other = await lab.createProject('other');
    await lab.addTicket(other, 'Secret ticket of the other project');
    const mock = createMultiProjectOrca({
      workspaces: [
        { id: 'ws_plain', path: plain.repoDir, branch: 'develop' },
        { id: 'ws_other', path: other.repoDir, branch: 'develop' },
      ],
      focus: 'ws_plain',
    });
    await activate(mock.orca);

    const snapshot = await mock.request<BacklogSnapshot>('backlog.snapshot');
    expect(snapshot.status).toBe('not-initialized');
    expect(snapshot.tickets).toEqual([]);
    expect(snapshot.backlogDir).toBeNull();
    expect(JSON.stringify(snapshot.tickets)).not.toContain('Secret');
    const extra = snapshot as unknown as {
      project: { name: string };
      otherBoards: Array<{ key: string; name: string }>;
    };
    expect(extra.project.name).toBe('plain');
    expect(extra.otherBoards.map((board) => board.name)).toEqual(['other']);
  });

  it('answers not-initialized when no workspace is focused or the focused one is unknown', async () => {
    const other = await lab.createProject('other');
    const mock = createMultiProjectOrca({
      workspaces: [{ id: 'ws_other', path: other.repoDir, branch: 'develop' }],
      focus: null,
    });
    await activate(mock.orca);
    expect((await mock.request<BacklogSnapshot>('backlog.snapshot')).status).toBe(
      'not-initialized',
    );
    await mock.focus('ws_missing');
    expect((await mock.request<BacklogSnapshot>('backlog.refresh')).status).toBe('not-initialized');
  });

  it('keeps the loomworkPath setting as an explicit pin and names the pinned project', async () => {
    const plain = await lab.createProject('plain', { initialized: false });
    const pinned = await lab.createProject('pinned');
    const mock = createMultiProjectOrca({
      workspaces: [{ id: 'ws_plain', path: plain.repoDir, branch: 'develop' }],
      focus: 'ws_plain',
      loomworkPath: pinned.backlogDir ?? '',
    });
    await activate(mock.orca);
    const snapshot = await mock.request<BacklogSnapshot>('backlog.snapshot');
    expect(snapshot.status).toBe('ready');
    expect(snapshot.source).toBe('setting');
    expect(snapshot.config?.project.name).toBe('pinned');
  });
});

describe('LW-0056 AC2: a mutation goes only to the project whose key it carries', () => {
  it('writes in A with A key after focus moved to B, and refuses unknown, foreign or missing keys', async () => {
    const a = await lab.createProject('alpha');
    const b = await lab.createProject('beta');
    const foreign = await lab.createProject('foreign');
    const mock = createMultiProjectOrca({
      workspaces: [
        { id: 'ws_a', path: a.repoDir, branch: 'develop' },
        { id: 'ws_b', path: b.repoDir, branch: 'develop' },
      ],
      focus: 'ws_a',
    });
    await activate(mock.orca);
    const keyA = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    await mock.focus('ws_b');
    const keyB = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    expect(keyB).not.toBe(keyA);

    const written = await mock.request<WorkerMutationResponse>('backlog.create', {
      ...CREATE,
      projectKey: keyA,
    });
    expect(written.ok).toBe(true);
    expect(await ticketCount(a)).toBe(1);
    expect(await ticketCount(b)).toBe(0);

    const before = [
      await lab.fingerprint(a),
      await lab.fingerprint(b),
      await lab.fingerprint(foreign),
    ];
    const refused = [
      await mock.request<WorkerMutationResponse>('backlog.create', {
        ...CREATE,
        projectKey: '/nowhere/.loomwork',
      }),
      await mock.request<WorkerMutationResponse>('backlog.create', {
        ...CREATE,
        projectKey: await fs.realpath(foreign.backlogDir ?? ''),
      }),
      await mock.request<WorkerMutationResponse>('backlog.create', CREATE),
      await mock.request<WorkerMutationResponse>('backlog.move', { id: 'LW-0001', to: 'ready' }),
      await mock.request<WorkerMutationResponse>('backlog.comment', { id: 'LW-0001', text: 'x' }),
    ];
    for (const res of refused) {
      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe('PROJECT_MISMATCH');
    }
    expect([
      await lab.fingerprint(a),
      await lab.fingerprint(b),
      await lab.fingerprint(foreign),
    ]).toEqual(before);
  });

  it('refuses a UI state write without a known key and does not store it', async () => {
    const a = await lab.createProject('alpha');
    const mock = createMultiProjectOrca({
      workspaces: [{ id: 'ws_a', path: a.repoDir, branch: 'develop' }],
      focus: 'ws_a',
    });
    await activate(mock.orca);
    await mock.request('backlog.snapshot');
    await expect(mock.request('backlog.setUiState', { discardedExpanded: true })).rejects.toThrow(
      /PROJECT_MISMATCH/,
    );
    expect([...mock.storage.keys()].filter((k) => k.startsWith('panel-ui-state'))).toEqual([]);
  });
});

describe('LW-0056 the key never reaches the ticket', () => {
  it('edits a ticket with the key in the request and stores no projectKey in it', async () => {
    const a = await lab.createProject('alpha');
    await lab.addTicket(a, 'To rename');
    const mock = createMultiProjectOrca({
      workspaces: [{ id: 'ws_a', path: a.repoDir, branch: 'develop' }],
      focus: 'ws_a',
    });
    await activate(mock.orca);
    const projectKey = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    const res = await mock.request<WorkerMutationResponse>('backlog.edit', {
      projectKey,
      id: 'LW-0001',
      title: 'Renamed',
    });
    expect(res.ok).toBe(true);
    const [ticket] = await lab.service(a.repoDir).listTicketsFull();
    expect(ticket?.frontmatter.title).toBe('Renamed');
    expect(JSON.stringify(ticket?.frontmatter)).not.toContain('projectKey');
  });
});

describe('LW-0056 AC3: each watched project has its own watcher', () => {
  it('posts a refresh of A when A changes while focus is on B, never for B', async () => {
    const a = await lab.createProject('alpha');
    const b = await lab.createProject('beta');
    const mock = createMultiProjectOrca({
      workspaces: [
        { id: 'ws_a', path: a.repoDir, branch: 'develop' },
        { id: 'ws_b', path: b.repoDir, branch: 'develop' },
      ],
      focus: 'ws_a',
    });
    await activate(mock.orca);
    const keyA = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    await mock.request('backlog.snapshot', { projectKey: keyA }, 'editor');
    await mock.focus('ws_b');
    const keyB = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    mock.posts.length = 0;

    await lab.addTicket(a, 'Changed outside');
    await waitFor(() =>
      mock
        .postsOf('backlog.updated')
        .some((p) => (p.payload as BacklogSnapshot & { projectKey: string }).projectKey === keyA),
    );
    const updated = mock
      .postsOf('backlog.updated')
      .map((p) => p.payload as BacklogSnapshot & { projectKey: string; active: boolean });
    const ofA = updated.find((s) => s.projectKey === keyA);
    expect(ofA?.tickets).toHaveLength(1);
    expect(ofA?.active).toBe(false);
    expect(updated.some((s) => s.projectKey === keyB && s.tickets.length > 0)).toBe(false);
  });
});

describe('LW-0056 a late answer of a board that lost the focus', () => {
  it('is not marked active when the focus moved to B while A was still loading', async () => {
    const a = await lab.createProject('alpha');
    const b = await lab.createProject('beta');
    await lab.addTicket(a, 'Ticket of alpha');
    await lab.slowDownBoardLoadOf('alpha', 1);
    const mock = createMultiProjectOrca({
      workspaces: [
        { id: 'ws_a', path: a.repoDir, branch: 'develop' },
        { id: 'ws_b', path: b.repoDir, branch: 'develop' },
      ],
      focus: 'ws_a',
    });
    await activate(mock.orca);
    type Marked = BacklogSnapshot & { projectKey: string; active: boolean };

    const slowReply = mock.request<Marked>('backlog.snapshot');
    await new Promise((resolve) => setTimeout(resolve, 200));
    await mock.focus('ws_b');
    const reply = await slowReply;

    expect(reply.tickets).toHaveLength(1);
    expect(reply.active).toBe(false);
    await waitFor(() =>
      mock.postsOf('backlog.updated').some((post) => (post.payload as Marked).tickets.length === 1),
    );
    const posted = mock.postsOf('backlog.updated').map((post) => post.payload as Marked);
    const activePosts = posted.filter((snap) => snap.active);
    expect(activePosts.length).toBeGreaterThan(0);
    expect(activePosts.every((snap) => snap.tickets.length === 0)).toBe(true);
    expect(posted.filter((snap) => snap.tickets.length === 1).every((snap) => !snap.active)).toBe(
      true,
    );
  });
});

describe('LW-0056 AC4: nothing of A appears in B', () => {
  async function twoProjects() {
    const a = await lab.createProject('alpha');
    const b = await lab.createProject('beta');
    await lab.addTicket(a, 'Same id', { branch: 'feature/x', pr: 44 });
    await lab.addTicket(b, 'Same id', { branch: 'feature/x', pr: 44 });
    lab.installFakeGh();
    const mock = createMultiProjectOrca({
      workspaces: [
        { id: 'ws_a', path: a.repoDir, branch: 'feature/x', name: 'alpha-x' },
        { id: 'ws_b', path: b.repoDir, branch: 'feature/x', name: 'beta-x' },
      ],
      focus: 'ws_a',
      agents: [{ workspaceId: 'ws_a', title: 'agent of alpha', taskTitle: 'LW-0001 build it' }],
    });
    await activate(mock.orca);
    return { a, b, mock };
  }

  it('keeps PR state per project even with the same PR number', async () => {
    const { mock } = await twoProjects();
    const snapA = await mock.request<BacklogSnapshot>('backlog.snapshot');
    await mock.focus('ws_b');
    const snapB = await mock.request<BacklogSnapshot>('backlog.snapshot');
    await waitFor(() => mock.postsOf('backlog.prUpdated').length >= 2);
    const afterA = await mock.request<BacklogSnapshot>('backlog.refresh', {
      projectKey: keyOf(snapA),
    });
    const afterB = await mock.request<BacklogSnapshot>('backlog.refresh', {
      projectKey: keyOf(snapB),
    });
    expect(afterA.tickets[0]?.prStatus?.state).toBe('merged');
    expect(afterB.tickets[0]?.prStatus?.state).toBe('open');
    for (const post of mock.postsOf('backlog.prUpdated')) {
      expect((post.payload as { projectKey?: string }).projectKey).toBeTruthy();
    }
  });

  it('keeps live agents and worktree links inside the project', async () => {
    const { mock } = await twoProjects();
    const snapA = await mock.request<BacklogSnapshot>('backlog.snapshot');
    expect(snapA.tickets[0]?.liveAgent?.workspaceId).toBe('ws_a');
    expect(snapA.tickets[0]?.links.worktreeWorkspaceId).toBe('ws_a');
    await mock.focus('ws_b');
    const snapB = await mock.request<BacklogSnapshot>('backlog.snapshot');
    expect(snapB.tickets[0]?.liveAgent).toBeNull();
    expect(snapB.tickets[0]?.links.worktreeWorkspaceId).toBe('ws_b');
    expect(snapB.tickets[0]?.links.workerTerminalId).toBeNull();
  });

  it('keeps filters per project and drops old unscoped storage', async () => {
    const { mock } = await twoProjects();
    mock.storage.set('panel-ui-state-v1', { filters: { role: 'builder' } });
    mock.storage.set('pr-status-cache-v1', {
      '44': { pr: 44, state: 'merged', label: 'Merged', checkedAt: 1 },
    });
    const keyA = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    await mock.focus('ws_b');
    const keyB = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    await mock.request('backlog.setUiState', {
      projectKey: keyA,
      collapsedListGroups: { done: true },
    });
    const uiA = await mock.request<{ collapsedListGroups?: unknown }>('backlog.getUiState', {
      projectKey: keyA,
    });
    const uiB = await mock.request<{ collapsedListGroups?: unknown; filters?: unknown }>(
      'backlog.getUiState',
      { projectKey: keyB },
    );
    expect(uiA.collapsedListGroups).toEqual({ done: true });
    expect(uiB.collapsedListGroups).toBeUndefined();
    expect(uiB.filters).toBeUndefined();
    expect(mock.storage.has('panel-ui-state-v1')).toBe(false);
    expect(mock.storage.has('pr-status-cache-v1')).toBe(false);
  });

  it('keeps the expanded Kanban columns per project and across a reload', async () => {
    const { mock } = await twoProjects();
    const keyA = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    await mock.focus('ws_b');
    const keyB = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    await mock.request('backlog.setUiState', {
      projectKey: keyA,
      kanbanColumnsExpanded: { backlog: true },
    });
    await mock.request('backlog.setUiState', {
      projectKey: keyA,
      kanbanColumnsExpanded: { done: true },
    });

    deactivate();
    await activate(mock.orca);
    type Expanded = { kanbanColumnsExpanded?: Record<string, boolean> };
    const uiA = await mock.request<Expanded>('backlog.getUiState', { projectKey: keyA });
    const uiB = await mock.request<Expanded>('backlog.getUiState', { projectKey: keyB });
    expect(uiA.kanbanColumnsExpanded).toEqual({ backlog: true, done: true });
    expect(uiB.kanbanColumnsExpanded).toBeUndefined();
  });

  it('tags ticket selection with the project key', async () => {
    const { mock } = await twoProjects();
    const keyA = keyOf(await mock.request<BacklogSnapshot>('backlog.snapshot'));
    await mock.request('backlog.selectTicket', {
      ticketId: 'LW-0001',
      fromSurface: 'panel',
      projectKey: keyA,
    });
    const selected = mock.postsOf('backlog.ticketSelected').at(-1)?.payload as {
      projectKey?: string;
    };
    expect(selected.projectKey).toBe(keyA);
  });
});

describe('LW-0056 AC6: a linked worktree shows its project', () => {
  it('resolves the focused linked worktree to the main checkout board', async () => {
    const a = await lab.createProject('alpha');
    await lab.addTicket(a, 'Ticket of alpha');
    const linked = await lab.addLinkedWorktree(a, 'feature/linked');
    const mock = createMultiProjectOrca({
      workspaces: [{ id: 'ws_linked', path: linked, branch: 'feature/linked' }],
      focus: 'ws_linked',
    });
    await activate(mock.orca);
    const snapshot = await mock.request<BacklogSnapshot>('backlog.snapshot');
    expect(snapshot.status).toBe('ready');
    expect(snapshot.tickets).toHaveLength(1);
    expect(await fs.realpath(snapshot.backlogDir ?? '')).toBe(
      await fs.realpath(path.join(a.repoDir, '.loomwork')),
    );
  });
});

describe('LW-0056 large view: openBoard binds the file to its project', () => {
  it('opens the board of the key it is given and writes that key in board.loomwork', async () => {
    const a = await lab.createProject('alpha');
    const plain = await lab.createProject('plain', { initialized: false });
    const mock = createMultiProjectOrca({
      workspaces: [
        { id: 'ws_a', path: a.repoDir, branch: 'develop' },
        { id: 'ws_plain', path: plain.repoDir, branch: 'develop' },
      ],
      focus: 'ws_plain',
    });
    await activate(mock.orca);
    const home = await mock.request<BacklogSnapshot & { otherBoards: Array<{ key: string }> }>(
      'backlog.snapshot',
    );
    const keyA = home.otherBoards[0]?.key as string;
    const res = await mock.request<{ ok: boolean }>('backlog.openBoard', { projectKey: keyA });
    expect(res.ok).toBe(true);
    expect(mock.editorOpens).toEqual([{ workspaceId: 'ws_a', path: '.loomwork/board.loomwork' }]);
    const file = JSON.parse(
      await fs.readFile(path.join(a.repoDir, '.loomwork', 'board.loomwork'), 'utf8'),
    );
    expect(file.projectKey).toBe(keyA);
    expect(
      (
        await mock.request<{ ok: boolean }>('backlog.openBoard', {
          projectKey: '/nowhere/.loomwork',
        })
      ).ok,
    ).toBe(false);
  });
});
