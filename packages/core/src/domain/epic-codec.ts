import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { normalizeMarkdownBody } from './codec.ts';
import { BacklogError } from './errors.ts';
import { EpicFrontmatterSchema } from './schema.ts';
import type { Epic, EpicFrontmatter, EpicHistoryEntry } from './types.ts';

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/;

function formatZodIssues(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.map(String).join('.') : 'root';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

function normalizeEpicHistoryEntry(entry: EpicHistoryEntry): EpicHistoryEntry {
  const ordered: EpicHistoryEntry = {
    at: entry.at,
    by: entry.by,
    action: entry.action,
  };
  if (entry.from !== undefined) {
    ordered.from = entry.from;
  }
  if (entry.to !== undefined) {
    ordered.to = entry.to;
  }
  if (entry.reason !== undefined) {
    ordered.reason = entry.reason;
  }
  return ordered;
}

/**
 * Rebuilds the frontmatter of an epic with a fixed key order for deterministic serialization.
 */
export function canonicalizeEpicFrontmatter(fm: EpicFrontmatter): EpicFrontmatter {
  const ordered: EpicFrontmatter = {
    id: fm.id,
    title: fm.title,
    ...(fm.phase !== undefined ? { phase: fm.phase } : {}),
    ...(fm.sdd !== undefined ? { sdd: fm.sdd } : {}),
    status: fm.status,
    created: { at: fm.created.at, by: fm.created.by },
    history: fm.history.map(normalizeEpicHistoryEntry),
  };
  return ordered;
}

/**
 * Parses and validates an epic file (`epics/EPIC-<nn>.md`).
 */
export function parseEpic(rawContent: string, sourceLabel = 'epic'): Epic {
  const normalized = rawContent.replace(/\r\n/g, '\n');
  const match = FRONTMATTER_REGEX.exec(normalized);
  if (!match) {
    throw new BacklogError(
      'INVALID_EPIC',
      `The file ${sourceLabel} does not contain a YAML frontmatter delimited by "---".`,
    );
  }

  const rawYaml = match[1] ?? '';
  const rawBody = match[2] ?? '';

  let parsedYaml: unknown;
  try {
    parsedYaml = parseYaml(rawYaml);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'INVALID_EPIC',
      `Invalid YAML in the frontmatter of ${sourceLabel}: ${detail}`,
    );
  }

  const validation = EpicFrontmatterSchema.safeParse(parsedYaml);
  if (!validation.success) {
    throw new BacklogError(
      'INVALID_EPIC',
      `Invalid frontmatter in ${sourceLabel}: ${formatZodIssues(validation.error.issues)}`,
    );
  }

  return {
    frontmatter: canonicalizeEpicFrontmatter(validation.data),
    body: normalizeMarkdownBody(rawBody),
  };
}

/**
 * Serializes an epic in a stable, deterministic way.
 */
export function serializeEpic(epic: Epic): string {
  const canonical = canonicalizeEpicFrontmatter(epic.frontmatter);
  const yamlText = stringifyYaml(canonical, {
    lineWidth: 0,
    sortMapEntries: false,
  }).trimEnd();
  const body = normalizeMarkdownBody(epic.body);
  return body.length > 0 ? `---\n${yamlText}\n---\n\n${body}` : `---\n${yamlText}\n---\n`;
}
