import type { BacklogConfig } from '../config/index.ts';
import type { TicketId, TicketSize } from '../shared/index.ts';
import { evaluateTicketCriticality } from '../tdd/index.ts';
import type { TicketFrontmatter } from '../ticket/index.ts';

/**
 * Definition of Ready (§4.5), configured in the `dor` section of `loomwork.yaml`. Pure
 * functions: the service applies it on every entry to `ready` and `check` uses it to warn.
 * The WIP limits (§4.6) are in `wip.ts`.
 */

export interface DorConfig {
  /** Normalized keys of the H3 headings the Spec must have, non-empty. */
  requiredSections: string[];
  /**
   * "Done when" has at least one `AC<n>` checkbox and its ids are not repeated. The other checkboxes
   * (red commit, green checks, PR with changeset) are process steps and are accepted.
   */
  requireAcceptanceIds: boolean;
  /** A `bug` names in "Done when" the regression test that will be written. */
  bugNeedsRegressionTest: boolean;
}

export const DEFAULT_DOR_CONFIG: Readonly<DorConfig> = Object.freeze({
  requiredSections: ['objective', 'context', 'scope', 'done-when'],
  requireAcceptanceIds: true,
  bugNeedsRegressionTest: true,
});

/** Sizes allowed in `ready`: an XL is split first. */
export const READY_SIZES: readonly TicketSize[] = ['S', 'M', 'L'];

const DONE_WHEN_KEY = 'done-when';

export function resolveDorConfig(config: Pick<BacklogConfig, 'dor'>): DorConfig {
  const dor = config.dor ?? {};
  return {
    requiredSections: [...(dor.requiredSections ?? DEFAULT_DOR_CONFIG.requiredSections)],
    requireAcceptanceIds: dor.requireAcceptanceIds ?? DEFAULT_DOR_CONFIG.requireAcceptanceIds,
    bugNeedsRegressionTest: dor.bugNeedsRegressionTest ?? DEFAULT_DOR_CONFIG.bugNeedsRegressionTest,
  };
}

/**
 * Key of a Spec heading: lowercase, without punctuation and with hyphens
 * (`### Done when:` → `done-when`).
 */
export function normalizeSpecHeading(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, '-');
}

/**
 * H3 subsections of the Spec, by normalized key and with trimmed content. An H1/H2
 * closes the current subsection; headings inside code blocks are ignored.
 */
export function parseSpecSubsections(spec: string): Map<string, string> {
  const sections = new Map<string, string>();
  let currentKey: string | null = null;
  let buffer: string[] = [];
  let inFence = false;

  const flush = (): void => {
    if (currentKey !== null && !sections.has(currentKey)) {
      sections.set(currentKey, buffer.join('\n').trim());
    }
    buffer = [];
  };

  for (const line of spec.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
    }
    if (!inFence) {
      const h3 = /^###\s+(.+?)\s*#*\s*$/.exec(line);
      if (h3?.[1] !== undefined) {
        flush();
        currentKey = normalizeSpecHeading(h3[1]);
        continue;
      }
      if (/^#{1,2}\s/.test(line)) {
        flush();
        currentKey = null;
        continue;
      }
    }
    if (currentKey !== null) {
      buffer.push(line);
    }
  }
  flush();
  return sections;
}

/**
 * Looks up the subsection `key`: exact match or by leading words
 * (`context` encuentra `### Context to read`).
 */
function findSubsection(sections: ReadonlyMap<string, string>, key: string): string | undefined {
  const exact = sections.get(key);
  if (exact !== undefined) {
    return exact;
  }
  for (const [heading, content] of sections) {
    if (heading.startsWith(`${key}-`)) {
      return content;
    }
  }
  return undefined;
}

const CHECKBOX_REGEX = /^\s*[-*+]\s+\[[ xX]\]\s*(.*)$/;
const ACCEPTANCE_ID_REGEX = /^AC\d+\b/;
const REGRESSION_TEST_REGEX = /regression|regresi[oó]n/i;

/** Rule `acceptance-ids`: at least one `AC<n>` criterion and no repeated ids. */
function checkAcceptanceIds(checkboxes: readonly string[]): DorRuleResult {
  if (checkboxes.length === 0) {
    // Without checkboxes `done-when` already fails; the same problem is not repeated.
    return { id: 'acceptance-ids', ok: true, message: 'No "Done when" items yet (see done-when).' };
  }
  const ids = checkboxes
    .map((item) => ACCEPTANCE_ID_REGEX.exec(item)?.[0])
    .filter((id): id is string => id !== undefined);
  if (ids.length === 0) {
    return {
      id: 'acceptance-ids',
      ok: false,
      message: '"Done when" needs at least one acceptance criterion with an id (- [ ] AC1 …).',
    };
  }
  const duplicated = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (duplicated.length > 0) {
    return {
      id: 'acceptance-ids',
      ok: false,
      message: `"Done when" repeats acceptance ids: ${duplicated.join(', ')}.`,
    };
  }
  return {
    id: 'acceptance-ids',
    ok: true,
    message: `"Done when" has ${ids.length} acceptance criteria (${ids.join(', ')}).`,
  };
}

function parseCheckboxes(content: string): string[] {
  const items: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const match = CHECKBOX_REGEX.exec(line);
    if (match) {
      items.push((match[1] ?? '').trim());
    }
  }
  return items;
}

export type DorRuleId =
  'sections' | 'done-when' | 'acceptance-ids' | 'size' | 'deps' | 'role' | 'bug-regression-test';

export interface DorRuleResult {
  id: DorRuleId;
  ok: boolean;
  message: string;
}

export interface DorReport {
  ticketId: TicketId;
  ready: boolean;
  critical: boolean;
  criticalReason?: string;
  rules: DorRuleResult[];
}

function formatCriticalReason(
  ticket: Partial<Pick<TicketFrontmatter, 'critical'>>,
  criticality: ReturnType<typeof evaluateTicketCriticality>,
): string | undefined {
  if (criticality.critical) {
    return criticality.source === 'ticket-override'
      ? 'Marked critical (critical: true)'
      : `Critical area(s): ${criticality.matchedAreas.join(', ')}`;
  }
  if (ticket.critical === false && criticality.matchedAreas.length > 0) {
    return `Not critical (critical: false overrides ${criticality.matchedAreas.join(', ')})`;
  }
  return undefined;
}

/**
 * Evaluates all Definition of Ready rules for `ticket` with the Spec `spec`.
 * Returns each rule, met or not, in stable order; `ready` is their conjunction.
 */
export function evaluateDefinitionOfReady(
  ticket: Pick<TicketFrontmatter, 'id' | 'type' | 'size' | 'deps' | 'role'> &
    Partial<Pick<TicketFrontmatter, 'area' | 'critical'>>,
  spec: string,
  config: Pick<BacklogConfig, 'dor' | 'roster'> & Partial<Pick<BacklogConfig, 'tdd'>>,
  ticketsById: ReadonlyMap<TicketId, Pick<TicketFrontmatter, 'status'>>,
): DorReport {
  const dor = resolveDorConfig(config);
  const sections = parseSpecSubsections(spec);
  const rules: DorRuleResult[] = [];

  const missing = dor.requiredSections.filter((key) => {
    const content = findSubsection(sections, key);
    return content === undefined || content.length === 0;
  });
  rules.push(
    missing.length === 0
      ? {
          id: 'sections',
          ok: true,
          message: `Spec sections present: ${dor.requiredSections.join(', ') || 'none required'}.`,
        }
      : {
          id: 'sections',
          ok: false,
          message: `Missing or empty Spec sections (### headings): ${missing.join(', ')}.`,
        },
  );

  const doneWhen = findSubsection(sections, DONE_WHEN_KEY);
  const checkboxes = doneWhen === undefined ? [] : parseCheckboxes(doneWhen);
  rules.push(
    checkboxes.length > 0
      ? { id: 'done-when', ok: true, message: `"Done when" has ${checkboxes.length} checkbox(es).` }
      : {
          id: 'done-when',
          ok: false,
          message: '"Done when" needs at least one checkbox (- [ ] AC1 …).',
        },
  );

  if (!dor.requireAcceptanceIds) {
    rules.push({ id: 'acceptance-ids', ok: true, message: 'Acceptance ids not required.' });
  } else {
    rules.push(checkAcceptanceIds(checkboxes));
  }

  rules.push(
    READY_SIZES.includes(ticket.size)
      ? { id: 'size', ok: true, message: `Size ${ticket.size}.` }
      : {
          id: 'size',
          ok: false,
          message: `Size ${ticket.size} is too big for ready: split it into S, M or L tickets.`,
        },
  );

  const pendingDeps: string[] = [];
  for (const depId of ticket.deps) {
    const dep = ticketsById.get(depId);
    if (!dep) {
      pendingDeps.push(`${depId} (missing)`);
    } else if (dep.status !== 'done') {
      pendingDeps.push(`${depId} (${dep.status})`);
    }
  }
  rules.push(
    pendingDeps.length === 0
      ? { id: 'deps', ok: true, message: 'Every dependency is done.' }
      : {
          id: 'deps',
          ok: false,
          message: `Dependencies not done: ${pendingDeps.join(', ')}.`,
        },
  );

  const validRoles = [...Object.keys(config.roster), 'owner'];
  rules.push(
    validRoles.includes(ticket.role)
      ? { id: 'role', ok: true, message: `Role "${ticket.role}" is in the roster.` }
      : {
          id: 'role',
          ok: false,
          message: `Role "${ticket.role}" is not in the roster (${validRoles.join(', ')}).`,
        },
  );

  if (ticket.type !== 'bug' || !dor.bugNeedsRegressionTest) {
    rules.push({
      id: 'bug-regression-test',
      ok: true,
      message:
        ticket.type === 'bug' ? 'Regression test not required.' : 'Not a bug: no regression test.',
    });
  } else {
    rules.push(
      doneWhen !== undefined && REGRESSION_TEST_REGEX.test(doneWhen)
        ? { id: 'bug-regression-test', ok: true, message: '"Done when" names a regression test.' }
        : {
            id: 'bug-regression-test',
            ok: false,
            message: 'A bug must name its regression test in "Done when".',
          },
    );
  }

  const criticality = evaluateTicketCriticality(
    { area: ticket.area ?? [], critical: ticket.critical },
    config,
  );
  const criticalReason = formatCriticalReason(ticket, criticality);
  return {
    ticketId: ticket.id,
    ready: rules.every((r) => r.ok),
    critical: criticality.critical,
    ...(criticalReason !== undefined ? { criticalReason } : {}),
    rules,
  };
}

/** Rejection message listing all unmet rules. */
export function formatDorFailure(report: DorReport): string {
  const failed = report.rules.filter((r) => !r.ok);
  return `${report.ticketId} does not meet the Definition of Ready (${failed.length} rule(s) failed):\n${failed
    .map((r) => `  - [${r.id}] ${r.message}`)
    .join('\n')}`;
}
