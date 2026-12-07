import { BacklogError } from './errors.ts';
import { isValidActorName } from './schema.ts';
import {
  TICKET_SECTION_NAMES,
  type ActorName,
  type LegacyActorName,
  type LogEntry,
  type PlanTask,
  type TicketSectionName,
  type TicketSections,
} from './types.ts';

export const SECTION_HEADINGS: Readonly<Record<TicketSectionName, string>> = {
  spec: '## Spec',
  plan: '## Plan',
  log: '## Log',
  report: '## Report',
};

const HEADING_TO_SECTION: Readonly<Record<string, TicketSectionName>> = {
  '## Spec': 'spec',
  '## Plan': 'plan',
  '## Log': 'log',
  '## Report': 'report',
};

const PLAN_TASK_LINE_REGEX = /^(\s*[-*]\s+\[)([ xX])(\])(?:\s+(.*))?$/;
const TASK_ID_PREFIX_REGEX = /^(T([1-9]\d*))(?:\s+([\s\S]+))?$/;
const STRICT_TASK_ID_REGEX = /^T[1-9]\d*$/;
const LOG_LINE_REGEX = /^- (\S+) · ([a-z0-9:-]+) · (.+)$/;
const ISO_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export interface SectionInspection {
  sections: TicketSections;
  presentHeadings: TicketSectionName[];
  missingHeadings: TicketSectionName[];
  duplicateHeadings: TicketSectionName[];
  outOfOrder: boolean;
  hasAllCanonicalHeadings: boolean;
}

export function normalizeContent(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, '');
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

/**
 * Inspecciona el cuerpo Markdown de un ticket y extrae sus cuatro secciones canónicas.
 * Cualquier texto previo al primer encabezado canónico pertenece a `spec`.
 */
export function inspectTicketSections(rawBody: string): SectionInspection {
  const normalized = rawBody.replace(/\r\n/g, '\n');
  const lines = normalized.length > 0 ? normalized.split('\n') : [];

  const preambleLines: string[] = [];
  const buffers: Record<TicketSectionName, string[]> = {
    spec: [],
    plan: [],
    log: [],
    report: [],
  };

  let activeSection: TicketSectionName | null = null;
  let fence: { char: '`' | '~'; length: number } | null = null;
  const presentHeadings: TicketSectionName[] = [];
  const seen = new Set<TicketSectionName>();
  const duplicateSet = new Set<TicketSectionName>();

  for (const line of lines) {
    const trimmed = line.trim();
    const nextFence = updateFenceState(trimmed, fence);
    if (nextFence !== fence) {
      fence = nextFence;
      if (activeSection) {
        buffers[activeSection].push(line);
      } else {
        preambleLines.push(line);
      }
      continue;
    }

    if (!fence) {
      const headingSection = HEADING_TO_SECTION[trimmed];
      if (headingSection) {
        if (seen.has(headingSection)) {
          duplicateSet.add(headingSection);
        } else {
          seen.add(headingSection);
        }
        presentHeadings.push(headingSection);
        activeSection = headingSection;
        continue;
      }
    }

    if (activeSection) {
      buffers[activeSection].push(line);
    } else {
      preambleLines.push(line);
    }
  }

  const preambleText = normalizeContent(preambleLines.join('\n'));
  const explicitSpec = normalizeContent(buffers.spec.join('\n'));
  const spec =
    preambleText && explicitSpec
      ? `${preambleText}\n\n${explicitSpec}`
      : preambleText || explicitSpec;

  const sections: TicketSections = {
    spec,
    plan: normalizeContent(buffers.plan.join('\n')),
    log: normalizeContent(buffers.log.join('\n')),
    report: normalizeContent(buffers.report.join('\n')),
  };

  const missingHeadings = TICKET_SECTION_NAMES.filter((name) => !seen.has(name));
  const duplicateHeadings = TICKET_SECTION_NAMES.filter((name) => duplicateSet.has(name));

  let lastOrderIdx = -1;
  let outOfOrder = false;
  for (const heading of presentHeadings) {
    const orderIdx = TICKET_SECTION_NAMES.indexOf(heading);
    if (orderIdx < lastOrderIdx) {
      outOfOrder = true;
      break;
    }
    lastOrderIdx = orderIdx;
  }

  return {
    sections,
    presentHeadings,
    missingHeadings,
    duplicateHeadings,
    outOfOrder,
    hasAllCanonicalHeadings:
      missingHeadings.length === 0 && duplicateHeadings.length === 0 && !outOfOrder,
  };
}

/**
 * Parsea el cuerpo Markdown de un ticket en sus cuatro secciones (`spec`, `plan`, `log`, `report`).
 */
export function parseTicketSections(rawBody: string): TicketSections {
  return inspectTicketSections(rawBody).sections;
}

/**
 * Serializa las cuatro secciones en el orden canónico `## Spec`, `## Plan`, `## Log`, `## Report`.
 */
export function serializeTicketSections(sections: TicketSections): string {
  const blocks = TICKET_SECTION_NAMES.map((name) => {
    const heading = SECTION_HEADINGS[name];
    const content = normalizeContent(sections[name]);
    return content.length > 0 ? `${heading}\n\n${content}` : heading;
  });
  return `${blocks.join('\n\n')}\n`;
}

/**
 * Si el contenido pasado para una sección empieza con su propio encabezado canónico (`## Spec`, etc.)
 * y no introduce otras secciones canónicas, retira ese encabezado redundante.
 */
export function unwrapLeadingSectionHeading(content: string, section: TicketSectionName): string {
  const normalized = normalizeContent(content);
  if (!normalized) {
    return '';
  }
  const lines = normalized.split('\n');
  if (lines[0]?.trim() !== SECTION_HEADINGS[section]) {
    return normalized;
  }
  const rest = lines.slice(1).join('\n');
  const inspection = inspectTicketSections(rest);
  if (inspection.presentHeadings.length === 0) {
    return normalizeContent(rest);
  }
  return normalized;
}

export interface PlanParseResult {
  tasks: PlanTask[];
  stats: { total: number; done: number };
  errors: string[];
}

/**
 * Parsea y valida las tareas `- [ ] T1 ...` / `- [x] T2 ...` de `## Plan`.
 */
export function parsePlanTasks(planMarkdown: string): PlanParseResult {
  const lines = planMarkdown.replace(/\r\n/g, '\n').split('\n');
  const tasks: PlanTask[] = [];
  const errors: string[] = [];
  const seenIds = new Set<number>();
  let prevNum = 0;
  let fence: { char: '`' | '~'; length: number } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    const nextFence = updateFenceState(trimmed, fence);
    if (nextFence !== fence) {
      fence = nextFence;
      continue;
    }
    if (fence) {
      continue;
    }

    const checkMatch = PLAN_TASK_LINE_REGEX.exec(line);
    if (!checkMatch) {
      continue;
    }

    const lineNum = i + 1;
    const mark = checkMatch[2] ?? ' ';
    const body = (checkMatch[4] ?? '').trim();
    const idMatch = TASK_ID_PREFIX_REGEX.exec(body);
    if (!idMatch || !idMatch[1] || !idMatch[2] || !idMatch[3]?.trim()) {
      errors.push(
        `Línea ${lineNum} de Plan: la tarea "${trimmed}" debe tener el formato "- [ ] T<n> <texto>".`,
      );
      continue;
    }

    const id = idMatch[1];
    const num = Number.parseInt(idMatch[2], 10);
    const text = idMatch[3].trim();

    if (seenIds.has(num)) {
      errors.push(`Línea ${lineNum} de Plan: identificador de tarea duplicado "${id}".`);
    } else if (num <= prevNum) {
      errors.push(
        `Línea ${lineNum} de Plan: el identificador "${id}" debe ir en orden ascendente (después de T${prevNum}).`,
      );
    }

    seenIds.add(num);
    if (num > prevNum) {
      prevNum = num;
    }
    tasks.push({
      id,
      number: num,
      done: mark.toLowerCase() === 'x',
      text,
    });
  }

  const done = tasks.filter((t) => t.done).length;
  return {
    tasks,
    stats: { total: tasks.length, done },
    errors,
  };
}

/**
 * Marca o desmarca la tarea `taskId` (`T1`, `T2`, ...) dentro de `## Plan`.
 */
export function setPlanTaskState(planMarkdown: string, taskId: string, done: boolean): string {
  const normalizedId = taskId.trim();
  if (!STRICT_TASK_ID_REGEX.test(normalizedId)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Identificador de tarea inválido "${taskId}". Debe tener el formato T<n> (p. ej. T1).`,
    );
  }

  const lines = planMarkdown.replace(/\r\n/g, '\n').split('\n');
  let fence: { char: '`' | '~'; length: number } | null = null;
  let found = false;

  const updated = lines.map((line) => {
    const trimmed = line.trim();
    const nextFence = updateFenceState(trimmed, fence);
    if (nextFence !== fence) {
      fence = nextFence;
      return line;
    }
    if (fence) {
      return line;
    }

    const checkMatch = PLAN_TASK_LINE_REGEX.exec(line);
    if (!checkMatch) {
      return line;
    }
    const body = (checkMatch[4] ?? '').trim();
    const idMatch = TASK_ID_PREFIX_REGEX.exec(body);
    if (idMatch?.[1] === normalizedId) {
      found = true;
      const mark = done ? 'x' : ' ';
      return `${checkMatch[1]}${mark}${checkMatch[3]} ${body}`;
    }
    return line;
  });

  if (!found) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `No existe la tarea "${normalizedId}" en la sección Plan.`,
    );
  }

  return normalizeContent(updated.join('\n'));
}

/**
 * Formatea una entrada de `## Log`: `- <ISO timestamp> · <actor> · <text>`.
 */
export function formatLogEntry(
  timestamp: string,
  actor: ActorName | LegacyActorName,
  text: string,
): string {
  const normalizedText = text
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalizedText.length === 0) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      'El texto de la entrada de log no puede estar vacío.',
    );
  }
  return `- ${timestamp} · ${actor} · ${normalizedText}`;
}

/**
 * Añade una entrada al final de la sección `## Log`.
 */
export function appendLogEntry(
  logMarkdown: string,
  timestamp: string,
  actor: ActorName | LegacyActorName,
  text: string,
): string {
  const line = formatLogEntry(timestamp, actor, text);
  const existing = normalizeContent(logMarkdown);
  return existing.length > 0 ? `${existing}\n${line}` : line;
}

export interface LogParseResult {
  entries: LogEntry[];
  errors: string[];
}

/**
 * Parsea y valida el formato `- <ISO timestamp> · <actor> · <text>` de `## Log`.
 */
export function parseLogEntries(logMarkdown: string): LogParseResult {
  const lines = logMarkdown.replace(/\r\n/g, '\n').split('\n');
  const entries: LogEntry[] = [];
  const errors: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? '').trim();
    if (trimmed.length === 0) {
      continue;
    }

    const match = LOG_LINE_REGEX.exec(trimmed);
    if (!match) {
      errors.push(
        `Línea ${i + 1} de Log: formato inválido "${trimmed}". Se espera "- <ISO timestamp> · <actor> · <text>".`,
      );
      continue;
    }

    const at = match[1] ?? '';
    const by = match[2] ?? '';
    const text = (match[3] ?? '').trim();

    if (!ISO_TIMESTAMP_REGEX.test(at) || Number.isNaN(Date.parse(at))) {
      errors.push(`Línea ${i + 1} de Log: timestamp ISO inválido "${at}".`);
      continue;
    }
    if (!isValidActorName(by)) {
      errors.push(`Línea ${i + 1} de Log: actor desconocido "${by}".`);
      continue;
    }
    if (text.length === 0) {
      errors.push(`Línea ${i + 1} de Log: el texto de la entrada está vacío.`);
      continue;
    }

    entries.push({ at, by: by as ActorName, text });
  }

  return { entries, errors };
}
