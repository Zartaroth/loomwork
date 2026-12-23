import type { CommandTree } from './cli-commands.ts';

const FENCE = /^\s*(```|~~~)/;
const INLINE_CODE = /`([^`\n]+)`/g;
const MENTION = /\bloomwork((?:[ \t]+[a-z][a-z-]*)+)/g;

/** Text inside inline code spans and fenced blocks, one entry per span or line. */
export function codeSnippets(markdown: string): string[] {
  const snippets: string[] = [];
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (FENCE.test(line)) {
      fenced = !fenced;
    } else if (fenced) {
      snippets.push(line);
    } else {
      for (const match of line.matchAll(INLINE_CODE)) {
        snippets.push(match[1] ?? '');
      }
    }
  }
  return snippets;
}

/** Every `loomwork <command> [<subcommand>]` written in code, as the word path after `loomwork`. */
export function extractCommandMentions(markdown: string): string[][] {
  const mentions: string[][] = [];
  for (const snippet of codeSnippets(markdown)) {
    for (const match of snippet.matchAll(MENTION)) {
      mentions.push((match[1] ?? '').trim().split(/\s+/));
    }
  }
  return mentions;
}

/** Mentions whose command or subcommand is not registered; returned as `loomwork a b`. */
export function findUnknownCommands(markdown: string, tree: CommandTree): string[] {
  const unknown: string[] = [];
  for (const words of extractCommandMentions(markdown)) {
    const [top = '', ...rest] = words;
    const subs = tree.get(top);
    if (subs === undefined) {
      unknown.push(`loomwork ${top}`);
      continue;
    }
    const sub = subs.length > 0 ? rest[0] : undefined;
    if (sub !== undefined && !subs.includes(sub)) {
      unknown.push(`loomwork ${top} ${sub}`);
    }
  }
  return unknown;
}
