import type { BacklogConfig, TicketFrontmatter, TicketId, TicketSize } from './types.ts';

/**
 * Definition of Ready (§4.5), configurada en la sección `dor` de `loomwork.yaml`. Funciones
 * puras: el servicio la aplica en cada entrada a `ready` y `check` la usa para avisar.
 * Los límites WIP (§4.6) están en `wip.ts`.
 */

export interface DorConfig {
  /** Claves normalizadas de los encabezados H3 que la Spec debe tener, no vacíos. */
  requiredSections: string[];
  /** Cada casilla de "Done when" empieza por `AC<n>`. */
  requireAcceptanceIds: boolean;
  /** Un `bug` nombra en "Done when" la prueba de regresión que se escribirá. */
  bugNeedsRegressionTest: boolean;
}

export const DEFAULT_DOR_CONFIG: Readonly<DorConfig> = Object.freeze({
  requiredSections: ['objective', 'context', 'scope', 'done-when'],
  requireAcceptanceIds: true,
  bugNeedsRegressionTest: true,
});

/** Tamaños admitidos en `ready`: un XL se divide antes. */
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
 * Clave de un encabezado de la Spec: minúsculas, sin puntuación y con guiones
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
 * Subsecciones H3 de la Spec, por clave normalizada y con su contenido recortado. Un H1/H2
 * cierra la subsección en curso; los encabezados dentro de bloques de código se ignoran.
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
 * Busca la subsección `key`: coincidencia exacta o por palabras iniciales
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
  rules: DorRuleResult[];
}

/**
 * Evalúa todas las reglas de la Definition of Ready para `ticket` con la Spec `spec`.
 * Devuelve cada regla, cumplida o no, en orden estable; `ready` es su conjunción.
 */
export function evaluateDefinitionOfReady(
  ticket: Pick<TicketFrontmatter, 'id' | 'type' | 'size' | 'deps' | 'role'>,
  spec: string,
  config: Pick<BacklogConfig, 'dor' | 'roster'>,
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
    const withoutId = checkboxes.filter((item) => !ACCEPTANCE_ID_REGEX.test(item));
    rules.push(
      withoutId.length === 0
        ? { id: 'acceptance-ids', ok: true, message: 'Every "Done when" item has an AC id.' }
        : {
            id: 'acceptance-ids',
            ok: false,
            message: `"Done when" items without an AC<n> id: ${withoutId.map((i) => `"${truncate(i)}"`).join(', ')}.`,
          },
    );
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

  return { ticketId: ticket.id, ready: rules.every((r) => r.ok), rules };
}

/** Mensaje de rechazo con todas las reglas incumplidas. */
export function formatDorFailure(report: DorReport): string {
  const failed = report.rules.filter((r) => !r.ok);
  return `${report.ticketId} does not meet the Definition of Ready (${failed.length} rule(s) failed):\n${failed
    .map((r) => `  - [${r.id}] ${r.message}`)
    .join('\n')}`;
}

function truncate(text: string, max = 40): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
