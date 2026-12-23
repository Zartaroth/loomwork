import { createHash, timingSafeEqual } from 'node:crypto';

export type ViewerFilter =
  { kind: 'epics'; values: readonly string[] } | { kind: 'areas'; values: readonly string[] };

export interface Viewer {
  name: string;
  /** Lower-case hex sha256 of the viewer token. */
  tokenHash: string;
  filter: ViewerFilter | null;
}

const NAME_PATTERN = /^[A-Za-z0-9._-]+$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;

function parseFilter(raw: string, lineNumber: number): ViewerFilter {
  const separator = raw.indexOf('=');
  const key = separator === -1 ? raw : raw.slice(0, separator);
  const values = (separator === -1 ? '' : raw.slice(separator + 1))
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if ((key !== 'epics' && key !== 'areas') || values.length === 0) {
    throw new Error(
      `Viewer line ${lineNumber}: the filter must be "epics=EPIC-01,EPIC-02" or "areas=api,web".`,
    );
  }
  return { kind: key, values };
}

/**
 * Parses viewer lines `name:sha256hex[:filter]`. Blank lines and lines that start with `#` are
 * skipped. Error messages name the line, never its content, so a token hash is not leaked to logs.
 */
export function parseViewers(text: string): Viewer[] {
  const viewers: Viewer[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) {
      return;
    }
    const lineNumber = index + 1;
    const [name, hash, filter, ...rest] = line.split(':');
    if (!name || !NAME_PATTERN.test(name)) {
      throw new Error(`Viewer line ${lineNumber}: the name must match [A-Za-z0-9._-]+.`);
    }
    if (!hash || !HASH_PATTERN.test(hash.toLowerCase())) {
      throw new Error(`Viewer line ${lineNumber}: expected "name:sha256hex[:filter]".`);
    }
    if (rest.length > 0) {
      throw new Error(`Viewer line ${lineNumber}: too many ":" separators.`);
    }
    if (viewers.some((viewer) => viewer.name === name)) {
      throw new Error(`Viewer line ${lineNumber}: duplicate viewer name "${name}".`);
    }
    viewers.push({
      name,
      tokenHash: hash.toLowerCase(),
      filter: filter ? parseFilter(filter, lineNumber) : null,
    });
  });
  return viewers;
}

/**
 * Finds the viewer whose token hash matches `token`. It compares against every viewer in
 * constant time, so the response time does not tell which hash was close.
 */
export function findViewerByToken(viewers: readonly Viewer[], token: string): Viewer | null {
  const candidate = createHash('sha256').update(token, 'utf8').digest();
  let match: Viewer | null = null;
  for (const viewer of viewers) {
    const expected = Buffer.from(viewer.tokenHash, 'hex');
    if (timingSafeEqual(candidate, expected) && match === null) {
      match = viewer;
    }
  }
  return match;
}
