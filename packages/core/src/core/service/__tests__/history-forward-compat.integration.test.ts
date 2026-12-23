import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogService,
  parseTicket,
  serializeTicket,
  type ActorContext,
  type TicketId,
} from '../../../index.ts';
import { READY_SPEC } from '../../../test-support/ready-spec.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

const ORCH: ActorContext = {
  role: 'orchestrator',
  tier: null,
  actor: 'orchestrator',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'test',
};

async function setupRepo(): Promise<{ backlogDir: string; orch: BacklogService }> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-history-compat-'));
  tempRoots.push(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init']);

  const orch = new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });
  await orch.init({ name: 'history-compat', prefix: 'LW', areas: ['core'] });
  return { backlogDir: path.join(repoDir, '.loomwork'), orch };
}

/** An entry written by a newer Loomwork: unknown action with extra fields. */
function foreignEntryYaml(at: string): string {
  return [
    `  - at: ${at}`,
    '    by: worker:builder',
    '    action: future-thing',
    '    commit: abc1234',
    '    files:',
    '      - packages/core/a.test.ts',
    '      - packages/core/b.test.ts',
    '    note: written by a newer Loomwork',
  ].join('\n');
}

/** Appends `entry` at the end of the frontmatter `history` (its last key). */
function appendHistoryEntry(raw: string, entry: string): string {
  const closing = raw.indexOf('\n---\n', 4);
  expect(closing).toBeGreaterThan(0);
  return `${raw.slice(0, closing)}\n${entry}${raw.slice(closing)}`;
}

async function createTicketWithForeignEntry(): Promise<{
  backlogDir: string;
  orch: BacklogService;
  id: TicketId;
  file: string;
  entry: string;
}> {
  const { backlogDir, orch } = await setupRepo();
  const { ticket } = await orch.create({
    title: 'Ticket with a future action',
    type: 'feature',
    size: 'S',
    area: ['core'],
    spec: READY_SPEC,
  });
  const id = ticket.frontmatter.id;
  const file = path.join(backlogDir, 'tickets', `${id}.md`);
  const entry = foreignEntryYaml(new Date().toISOString());
  const raw = await fs.readFile(file, 'utf8');
  await fs.writeFile(file, appendHistoryEntry(raw, entry), 'utf8');
  return { backlogDir, orch, id, file, entry };
}

describe('history forward compatibility (LW-0030)', () => {
  it('AC1: parse and serialize keep an unknown action and its extra fields byte-for-byte', async () => {
    const { file } = await createTicketWithForeignEntry();
    const raw = await fs.readFile(file, 'utf8');

    const ticket = parseTicket(raw, file);
    expect(serializeTicket(ticket)).toBe(raw);
  });

  it('AC1: show reads the ticket and a mutation writes it back without dropping the entry', async () => {
    const { orch, id, file, entry } = await createTicketWithForeignEntry();

    const shown = await orch.show(id);
    expect(shown.frontmatter.history.map((h) => h.action)).toContain('future-thing');

    await orch.edit(id, { title: 'Renamed after the future action' });
    await orch.move(id, 'ready');

    const after = await fs.readFile(file, 'utf8');
    expect(after).toContain(`${entry}\n`);
    const reread = await orch.show(id);
    expect(reread.frontmatter.title).toBe('Renamed after the future action');
    expect(reread.frontmatter.status).toBe('ready');
  });

  it('AC2: check warns about the unknown action, naming ticket and action, and stays ok', async () => {
    const { orch, id } = await createTicketWithForeignEntry();

    const result = await orch.check();
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
    const warning = result.warnings.find((w) => w.code === 'UNKNOWN_HISTORY_ACTION');
    expect(warning).toBeDefined();
    expect(warning?.ticketId).toBe(id);
    expect(warning?.message).toContain(id);
    expect(warning?.message).toContain('future-thing');
    expect(warning?.message).toContain('newer Loomwork');
  });
});
