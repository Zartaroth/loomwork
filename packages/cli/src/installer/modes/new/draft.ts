const DRAFT_FRONTMATTER = '---\nstatus: draft\n---\n\n';

/** Documents the New mode writes are drafts until the Owner completes them with the Orchestrator. */
export function markAsDraft(content: string): string {
  return `${DRAFT_FRONTMATTER}${content}`;
}

/** The files the installer drafts: everything under `docs/`. `AGENTS.md` is a generated entry point. */
export function isDraftDocument(relativePath: string): boolean {
  return relativePath.startsWith('docs/') && relativePath.endsWith('.md');
}
