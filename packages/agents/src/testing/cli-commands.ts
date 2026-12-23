import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { REPO_ROOT } from './paths.ts';

const run = promisify(execFile);

/** Registered commands: name → names of its subcommands (empty for a leaf). */
export type CommandTree = Map<string, string[]>;

const SECTION_HEADER = /^[A-Za-z][\w ]*:$/;
const NON_COMMAND_SECTIONS = new Set(['Options:', 'Arguments:']);

/**
 * Reads the command names out of a commander `--help` text. Works for the
 * grouped root help and for the plain `Commands:` section of a command group.
 */
export function parseHelpCommands(help: string): string[] {
  const names: string[] = [];
  let inCommands = false;
  let entryIndent = -1;
  for (const line of help.split('\n')) {
    if (SECTION_HEADER.test(line)) {
      inCommands = !NON_COMMAND_SECTIONS.has(line);
      entryIndent = -1;
      continue;
    }
    if (!inCommands || line.trim() === '') {
      continue;
    }
    const indent = line.length - line.trimStart().length;
    entryIndent = entryIndent === -1 ? indent : entryIndent;
    if (indent !== entryIndent) {
      continue;
    }
    const name = line.trim().split(/\s+/)[0] ?? '';
    if (name !== 'help' && /^[a-z][a-z-]*$/.test(name)) {
      names.push(name);
    }
  }
  return names;
}

async function helpOf(args: string[]): Promise<string> {
  const { stdout } = await run(
    'node',
    [path.join(REPO_ROOT, 'scripts/lw.mjs'), ...args, '--help'],
    {
      cwd: REPO_ROOT,
      env: { ...process.env, INIT_CWD: REPO_ROOT },
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  return stdout;
}

let cached: Promise<CommandTree> | undefined;

/** Reads the real command tree from the repo CLI in a child process (no import of the CLI package). */
export function loadCommandTree(): Promise<CommandTree> {
  cached ??= (async () => {
    const top = parseHelpCommands(await helpOf([]));
    const entries = await Promise.all(
      top.map(async (name): Promise<[string, string[]]> => [
        name,
        parseHelpCommands(await helpOf([name])),
      ]),
    );
    return new Map(entries);
  })();
  return cached;
}
