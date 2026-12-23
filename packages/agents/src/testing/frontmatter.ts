import { parse as parseYaml } from 'yaml';

export interface SplitDocument {
  /** Parsed YAML frontmatter, or `null` when the document has none. */
  readonly frontmatter: Record<string, unknown> | null;
  /** Everything after the closing `---` (or the whole document). */
  readonly body: string;
}

export function splitFrontmatter(content: string): SplitDocument {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  if (match === null) {
    return { frontmatter: null, body: content };
  }
  const parsed: unknown = parseYaml(match[1] ?? '');
  return {
    frontmatter:
      parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {},
    body: content.slice(match[0].length),
  };
}

/** The first non-blank line after the frontmatter, if any. */
export function firstBodyLine(content: string): string {
  return (
    splitFrontmatter(content)
      .body.split('\n')
      .find((line) => line.trim() !== '') ?? ''
  );
}
