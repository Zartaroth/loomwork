import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { OUTPUT_PATHS } from './paths.ts';

/** What `.aider.conf.yml` must read: the shared base and the generated conventions. */
export const AIDER_READ_ENTRIES: readonly string[] = [
  OUTPUT_PATHS.agentsMd,
  OUTPUT_PATHS.aiderConventions,
];

const DEFAULT_CONFIG = `read:\n${AIDER_READ_ENTRIES.map((entry) => `  - ${entry}`).join('\n')}\n`;

/**
 * The `.aider.conf.yml` Loomwork needs, built from the project's own file: every key and
 * comment stays, and `read:` gains the missing entries once. Returns `null` when the file
 * cannot be merged (invalid YAML, not a mapping, or `read:` is neither a string nor a list).
 */
export function mergeAiderConfig(existing: string | null): string | null {
  if (existing === null || existing.trim() === '') {
    return DEFAULT_CONFIG;
  }
  const doc = parseDocument(existing);
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    return null;
  }
  const current = doc.get('read', true);
  const wanted = new Set(AIDER_READ_ENTRIES);
  if (current === undefined || current === null || (isScalar(current) && current.value === null)) {
    doc.set('read', doc.createNode([...AIDER_READ_ENTRIES]));
  } else if (isScalar(current) && typeof current.value === 'string') {
    const entries = [current.value, ...AIDER_READ_ENTRIES.filter((e) => e !== current.value)];
    doc.set('read', doc.createNode(entries));
  } else if (isSeq(current)) {
    const present = new Set(current.items.map((item) => (isScalar(item) ? item.value : item)));
    const missing = [...wanted].filter((entry) => !present.has(entry));
    if (missing.length === 0) {
      return existing;
    }
    for (const entry of missing) {
      current.add(doc.createNode(entry));
    }
  } else {
    return null;
  }
  return String(doc);
}
