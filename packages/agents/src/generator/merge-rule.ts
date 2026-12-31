/** Who merges a reviewed pull request: `workflow.merge` in `loomwork.yaml`. */
export type MergeRule = 'owner' | 'orchestrator';

export const DEFAULT_MERGE_RULE: MergeRule = 'owner';

/**
 * A skill says who merges with one block per rule, each marker on its own line:
 *
 *     <!-- merge:owner -->
 *     The Owner merges.
 *     <!-- merge:orchestrator -->
 *     The Orchestrator merges.
 *     <!-- /merge -->
 *
 * The generator keeps the block of the project's rule and drops the others, markers included.
 */
const OPEN_MARKER = /^<!-- merge:(owner|orchestrator) -->$/;
const CLOSE_MARKER = '<!-- /merge -->';

export function resolveMergeVariants(content: string, rule: MergeRule): string {
  const kept: string[] = [];
  let variant: string | null = null;
  // Prettier puts a blank line after a marker: dropping the marker must not leave two in a row.
  let afterMarker = false;
  for (const line of content.split('\n')) {
    const open = OPEN_MARKER.exec(line);
    if (open !== null) {
      variant = open[1] ?? null;
      afterMarker = true;
    } else if (line === CLOSE_MARKER) {
      variant = null;
      afterMarker = true;
    } else if (variant === null || variant === rule) {
      const doubleBlank = afterMarker && line === '' && kept[kept.length - 1] === '';
      if (!doubleBlank) {
        kept.push(line);
      }
      afterMarker = false;
    }
  }
  return kept.join('\n');
}

/** The sentence of the `AGENTS.md` block that tells every agent who merges. */
export function mergeSentence(rule: MergeRule): string {
  return rule === 'orchestrator'
    ? 'Merging: the Orchestrator merges a pull request once it has reviewed it; the Owner approves designs and ADRs. Workers never merge.'
    : 'Merging: the Owner merges every pull request; the Orchestrator reviews it first. Workers never merge.';
}
