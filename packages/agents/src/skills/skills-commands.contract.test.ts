import { describe, expect, it } from 'vitest';
import { loadCommandTree, parseHelpCommands } from '../testing/cli-commands.ts';
import { extractCommandMentions, findUnknownCommands } from '../testing/command-mentions.ts';
import { listSkillMarkdown, read, skillFile, SKILL_NAMES } from '../testing/paths.ts';

const ROOT_HELP = `Usage: loomwork [options] [command]

Backlog:
    init [options]                      Create the loomwork orphan branch
    show [options] <id>                 Show the full ticket with its spec
                                      and history

Ticket workflow:
    start [options] <id>                Shortcut: ready → planning

Options:
  -h, --help                display help for command
`;

const GROUP_HELP = `Usage: loomwork epic [options] [command]

Options:
  -h, --help                display help for command

Commands:
  create [options]          Create a new epic in status open
  discard [options] <epic>  Discard an epic (requires no tickets that are not
                            discarded)
  help [command]            display help for command
`;

describe('skill commands', () => {
  it('AC2: every loomwork command written in a skill or reference is registered in the CLI', async () => {
    const tree = await loadCommandTree();
    expect(tree.has('start')).toBe(true);
    expect(tree.get('epic')).toContain('create');
    for (const skill of SKILL_NAMES) {
      const skillMentions = extractCommandMentions(read(skillFile(skill)));
      expect(skillMentions.length, `${skill} mentions at least one command`).toBeGreaterThan(0);
      for (const file of listSkillMarkdown(skill)) {
        expect(findUnknownCommands(read(file), tree), file).toEqual([]);
      }
    }
  }, 120_000);

  it('AC2: the check fails when a command is renamed', () => {
    const renamed = parseHelpCommands(ROOT_HELP).map((name) => (name === 'start' ? 'begin' : name));
    const tree = new Map(renamed.map((name) => [name, [] as string[]]));
    tree.set('epic', parseHelpCommands(GROUP_HELP));
    expect(tree.has('begin')).toBe(true);
    const text = 'Run `loomwork start <ID>` then `loomwork epic create` and `loomwork epic nope`.';
    expect(findUnknownCommands(text, tree)).toEqual(['loomwork start', 'loomwork epic nope']);
    expect(parseHelpCommands(GROUP_HELP)).toEqual(['create', 'discard']);
    expect(parseHelpCommands(ROOT_HELP)).toEqual(['init', 'show', 'start']);
  });
});
