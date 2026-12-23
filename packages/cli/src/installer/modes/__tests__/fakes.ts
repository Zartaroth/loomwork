import { cpSync } from 'node:fs';
import type { CommandResult } from '../../detect/index.ts';
import type { InstallerIo } from '../../steps/index.ts';
import { fakeBacklog } from '../../__tests__/helpers.ts';

export interface CreatedTicket {
  id: string;
  input: Record<string, unknown>;
}

export interface FakeTickets {
  created: CreatedTicket[];
  proposed: CreatedTicket[];
  create(input: Record<string, unknown>): Promise<{ id: string }>;
  propose(input: Record<string, unknown>): Promise<{ id: string }>;
}

/** Records every ticket the installer asks for; ids are `DM-0001`, `DM-0002`… in call order. */
export function fakeTickets(): FakeTickets {
  let next = 1;
  const issue = (list: CreatedTicket[]) => async (input: Record<string, unknown>) => {
    const id = `DM-${String(next++).padStart(4, '0')}`;
    list.push({ id, input });
    return { id };
  };
  const created: CreatedTicket[] = [];
  const proposed: CreatedTicket[] = [];
  return { created, proposed, create: issue(created), propose: issue(proposed) };
}

export function makeIo(
  prompts: InstallerIo['prompts'],
  lines: string[] = [],
): { io: InstallerIo; tickets: FakeTickets; backlog: ReturnType<typeof fakeBacklog> } {
  const tickets = fakeTickets();
  const backlog = fakeBacklog();
  const io = {
    prompts,
    out: (line: string) => lines.push(line),
    backlog,
    tickets,
  } as unknown as InstallerIo;
  return { io, tickets, backlog };
}

const OK: CommandResult = { code: 0, stdout: '', stderr: '' };

export interface RunnerOptions {
  /** Output of `git ls-tree -r --name-only HEAD`; `null` means no commits yet. */
  tree?: string[] | null;
  /** A folder `git clone` should "download" into its destination. */
  cloneFrom?: string;
  /** What `gh issue list` prints (JSON text). */
  issues?: string;
}

export function fakeRunner(options: RunnerOptions = {}) {
  const calls: Array<{ command: string; args: readonly string[] }> = [];
  const run = (command: string, args: readonly string[]): CommandResult => {
    calls.push({ command, args });
    if (command === 'git' && args[0] === 'ls-tree') {
      return options.tree === null
        ? { code: 128, stdout: '', stderr: 'fatal: Not a valid object name HEAD' }
        : { code: 0, stdout: (options.tree ?? []).join('\n'), stderr: '' };
    }
    if (command === 'git' && args[0] === 'clone') {
      cpSync(options.cloneFrom ?? '', String(args.at(-1)), { recursive: true });
      return OK;
    }
    if (command === 'gh' && args[0] === 'issue' && args[1] === 'list') {
      return { code: 0, stdout: options.issues ?? '[]', stderr: '' };
    }
    return command === 'git' ? OK : { code: 127, stdout: '', stderr: 'not found' };
  };
  return { run, calls };
}
