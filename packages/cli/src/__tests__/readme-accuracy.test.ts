import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { describe, expect, it } from 'vitest';
import { TICKET_STATUSES, type BacklogService } from '@loomwork/core';
import type { GitHubPort } from '@loomwork/github';
import { registerCommands } from '../commands/index.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const READMES = ['README.md', 'README.es.md'] as const;
const MAX_LINES = 300;

function readReadme(name: string): string {
  return fs.readFileSync(path.join(ROOT, name), 'utf8');
}

interface Block {
  lang: string;
  body: string;
}

interface Parsed {
  headings: number[];
  blocks: Block[];
  prose: string;
}

/** Splits a Markdown file into headings, fenced blocks and the text outside fences. */
function parse(markdown: string): Parsed {
  const headings: number[] = [];
  const blocks: Block[] = [];
  const prose: string[] = [];
  let current: { lang: string; lines: string[] } | undefined;
  for (const line of markdown.split('\n')) {
    const fence = /^```(\S*)/.exec(line);
    if (fence && !current) {
      current = { lang: fence[1] ?? '', lines: [] };
    } else if (line.startsWith('```') && current) {
      blocks.push({ lang: current.lang, body: current.lines.join('\n') });
      current = undefined;
    } else if (current) {
      current.lines.push(line);
    } else {
      prose.push(line);
      const heading = /^(#{1,6})\s+\S/.exec(line);
      if (heading) {
        headings.push(heading[1]!.length);
      }
    }
  }
  return { headings, blocks, prose: prose.join('\n') };
}

function countByLevel(levels: number[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const level of levels) {
    counts[level] = (counts[level] ?? 0) + 1;
  }
  return counts;
}

function buildProgram(): Command {
  const program = new Command();
  program.name('loomwork');
  const unused = (): never => {
    throw new Error('not used while reading the command tree');
  };
  registerCommands(program, unused as () => BacklogService, ROOT, unused as () => GitHubPort, {
    onAfterWrite: () => {},
    env: {},
    runAsInner: async () => {},
  });
  return program;
}

/** Text a reader would type: fenced shell blocks and inline code spans. */
function codeSnippets(parsed: Parsed): string[] {
  const shell = parsed.blocks.filter((b) => b.lang !== 'mermaid').map((b) => b.body);
  const inline = [...parsed.prose.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!);
  return [...shell, ...inline].flatMap((text) => text.split('\n'));
}

function mentionedCommands(parsed: Parsed): string[][] {
  const found: string[][] = [];
  for (const snippet of codeSnippets(parsed)) {
    for (const match of snippet.matchAll(/\bloomwork((?: [a-z][\w-]*)+)/g)) {
      found.push(match[1]!.trim().split(' '));
    }
    for (const match of snippet.matchAll(/\bpnpm lw((?: [a-z][\w-]*)+)/g)) {
      found.push(match[1]!.trim().split(' '));
    }
  }
  return found;
}

describe('README accuracy (LW-0020)', () => {
  it('AC1: both READMEs exist, stay under 300 lines, link to each other and carry the diagrams', () => {
    for (const name of READMES) {
      const text = readReadme(name);
      expect(text.split('\n').length, `${name} length`).toBeLessThan(MAX_LINES);
      const parsed = parse(text);
      const mermaid = parsed.blocks.filter((b) => b.lang === 'mermaid');
      expect(mermaid.length, `${name} mermaid blocks`).toBeGreaterThanOrEqual(3);
      expect(
        mermaid.some((b) => b.body.trimStart().startsWith('stateDiagram')),
        `${name} lifecycle diagram`,
      ).toBe(true);
      expect(
        mermaid.filter((b) => /^\s*(flowchart|graph)\b/.test(b.body)).length,
        `${name} roles and packages diagrams`,
      ).toBeGreaterThanOrEqual(2);
    }
    expect(readReadme('README.md')).toContain('(README.es.md)');
    expect(readReadme('README.es.md')).toContain('(README.md)');
  });

  it('AC2: every loomwork command mentioned in either README is registered', () => {
    const program = buildProgram();
    for (const name of READMES) {
      const mentions = mentionedCommands(parse(readReadme(name)));
      expect(mentions.length, `${name} mentions commands`).toBeGreaterThan(5);
      for (const [top, second] of mentions) {
        const command = program.commands.find((c) => c.name() === top);
        expect(command, `${name}: loomwork ${top}`).toBeDefined();
        if (command && second && command.commands.length > 0) {
          const sub = command.commands.find((c) => c.name() === second);
          expect(sub, `${name}: loomwork ${top} ${second}`).toBeDefined();
        }
      }
    }
  });

  it('AC2: both READMEs have the same headings per level and the same Mermaid blocks', () => {
    const [en, es] = READMES.map((name) => parse(readReadme(name)));
    expect(countByLevel(es!.headings)).toEqual(countByLevel(en!.headings));
    const count = (p: Parsed): number => p.blocks.filter((b) => b.lang === 'mermaid').length;
    expect(count(es!)).toBe(count(en!));
  });

  it('AC2: the lifecycle diagram lists exactly the core status ids', () => {
    for (const name of READMES) {
      const lifecycle = parse(readReadme(name)).blocks.find((b) =>
        b.body.trimStart().startsWith('stateDiagram'),
      );
      expect(lifecycle, `${name} lifecycle block`).toBeDefined();
      const ids = [...lifecycle!.body.matchAll(/state "([^"]+)" as/g)].map((m) => m[1]!);
      expect([...ids].sort(), name).toEqual([...TICKET_STATUSES].sort());
    }
  });

  it('AC3: every relative link in both READMEs resolves to a file in the repository', () => {
    for (const name of READMES) {
      const parsed = parse(readReadme(name));
      const targets = [...parsed.prose.matchAll(/\]\(([^)\s]+)\)/g)]
        .map((m) => m[1]!)
        .filter((t) => !/^([a-z][a-z0-9+.-]*:|#)/i.test(t));
      expect(targets.length, `${name} relative links`).toBeGreaterThan(5);
      for (const target of targets) {
        const file = decodeURIComponent(target.split('#')[0]!);
        expect(fs.existsSync(path.join(ROOT, file)), `${name} -> ${target}`).toBe(true);
      }
    }
  });
});
