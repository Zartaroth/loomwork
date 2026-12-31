import { Help, type Command } from 'commander';

interface HelpGroupSpec {
  readonly title: string;
  readonly commands: readonly string[];
}

const HELP_GROUPS: readonly HelpGroupSpec[] = [
  {
    title: 'Backlog',
    commands: ['init', 'migrate', 'board', 'list', 'show', 'dor', 'brief', 'config'],
  },
  {
    title: 'Ticket workflow',
    commands: [
      'create',
      'propose',
      'approve',
      'reject',
      'edit',
      'assign',
      'move',
      'start',
      'plan',
      'plan-submit',
      'plan-approve',
      'plan-reject',
      'task',
      'log',
      'comment',
      'report',
      'block',
      'unblock',
      'review',
      'request-changes',
      'discard',
    ],
  },
  {
    title: 'Tests',
    commands: ['test', 'red', 'verify', 'unlock-test', 'mutation-import'],
  },
  {
    title: 'Epics',
    commands: ['epic'],
  },
  {
    title: 'Sync',
    commands: ['sync', 'agents', 'roster', 'orca'],
  },
  {
    title: 'Diagnostics',
    commands: ['whoami', 'check', 'as'],
  },
];

/**
 * Configures grouped `--help` output at the top level while keeping default formatting for subcommands.
 */
export function configureGroupedHelp(program: Command): void {
  const defaultFormatHelp = Help.prototype.formatHelp;

  program.configureHelp({
    formatHelp(cmd, helper) {
      if (cmd.parent !== null) {
        return defaultFormatHelp.call(this, cmd, helper);
      }

      const termWidth = helper.padWidth(cmd, helper);
      const helpWidth = helper.helpWidth ?? 80;
      const formatList = (items: string[]) => items.map((item) => `  ${item}`).join('\n');

      const sections: string[] = [`Usage: ${helper.commandUsage(cmd)}`];
      const desc = helper.commandDescription(cmd);
      if (desc.length > 0) {
        sections.push(desc);
      }

      const visible = helper.visibleCommands(cmd);
      const byName = new Map<string, Command>();
      for (const sub of visible) {
        byName.set(sub.name(), sub);
      }
      const placed = new Set<string>();

      for (const group of HELP_GROUPS) {
        const rows: string[] = [];
        for (const name of group.commands) {
          const sub = byName.get(name);
          if (!sub) continue;
          placed.add(name);
          rows.push(
            helper.formatItem(
              helper.subcommandTerm(sub),
              termWidth,
              helper.subcommandDescription(sub),
              helper,
            ),
          );
        }
        if (rows.length > 0) {
          sections.push(`${group.title}:\n${formatList(rows)}`);
        }
      }

      const remaining = visible.filter((sub) => !placed.has(sub.name()));
      if (remaining.length > 0) {
        const rows = remaining.map((sub) =>
          helper.formatItem(
            helper.subcommandTerm(sub),
            termWidth,
            helper.subcommandDescription(sub),
            helper,
          ),
        );
        sections.push(`Other:\n${formatList(rows)}`);
      }

      const optionRows = helper
        .visibleOptions(cmd)
        .map((opt) =>
          helper.formatItem(
            helper.optionTerm(opt),
            termWidth,
            helper.optionDescription(opt),
            helper,
          ),
        );
      if (optionRows.length > 0) {
        sections.push(`Options:\n${formatList(optionRows)}`);
      }

      return `${sections.join('\n\n').slice(0, Math.max(helpWidth, sections.join('\n\n').length))}\n`;
    },
  });
}
