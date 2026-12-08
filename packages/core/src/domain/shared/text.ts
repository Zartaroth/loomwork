import type { TicketAssignee } from './types.ts';

export const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/;

export function formatZodIssues(
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
): string {
  return issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.map(String).join('.') : 'root';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

export function normalizeContent(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, '');
}

/**
 * Normalizes the Markdown body to LF line breaks and a single final newline.
 */
export function normalizeMarkdownBody(body: string): string {
  const lf = normalizeContent(body);
  return lf.length > 0 ? `${lf}\n` : '';
}

export function updateFenceState(
  trimmedLine: string,
  fence: { char: '`' | '~'; length: number } | null,
): { char: '`' | '~'; length: number } | null {
  const match = /^(`{3,}|~{3,})(.*)$/.exec(trimmedLine);
  if (!match) {
    return fence;
  }
  const marker = match[1] ?? '';
  const char = marker[0] as '`' | '~';
  const rest = match[2] ?? '';
  if (!fence) {
    if (char === '`' && rest.includes('`')) {
      return null;
    }
    return { char, length: marker.length };
  }
  if (fence.char === char && marker.length >= fence.length && rest.trim().length === 0) {
    return null;
  }
  return fence;
}

export function canonicalizeAssignee(assignee: TicketAssignee | null): TicketAssignee | null {
  if (!assignee) {
    return null;
  }
  return {
    dispatch: assignee.dispatch,
    session: assignee.session,
    ...(assignee.worktree !== undefined && assignee.worktree !== null
      ? { worktree: assignee.worktree }
      : {}),
  };
}
