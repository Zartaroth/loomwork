import {
  BacklogError,
  isValidActorName,
  normalizeContent,
  updateFenceState,
  type ActorName,
} from '../shared/index.ts';
import type { LogEntry, PlanTask } from './types.ts';

const PLAN_TASK_LINE_REGEX = /^(\s*[-*]\s+\[)([ xX])(\])(?:\s+(.*))?$/;
const TASK_ID_PREFIX_REGEX = /^(T([1-9]\d*))(?:\s+([\s\S]+))?$/;
const STRICT_TASK_ID_REGEX = /^T[1-9]\d*$/;
const LOG_LINE_REGEX = /^- (\S+) · ([a-z0-9:-]+) · (.+)$/;
const ISO_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export interface PlanParseResult {
  tasks: PlanTask[];
  stats: { total: number; done: number };
  errors: string[];
}

/**
 * Parses and validates the tasks `- [ ] T1 ...` / `- [x] T2 ...` of `## Plan`.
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
        `Line ${lineNum} of Plan: task "${trimmed}" must have the format "- [ ] T<n> <text>".`,
      );
      continue;
    }

    const id = idMatch[1];
    const num = Number.parseInt(idMatch[2], 10);
    const text = idMatch[3].trim();

    if (seenIds.has(num)) {
      errors.push(`Line ${lineNum} of Plan: duplicate task id "${id}".`);
    } else if (num <= prevNum) {
      errors.push(
        `Line ${lineNum} of Plan: the id "${id}" must be in ascending order (after T${prevNum}).`,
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
 * Checks or unchecks the task `taskId` (`T1`, `T2`, ...) inside `## Plan`.
 */
export function setPlanTaskState(planMarkdown: string, taskId: string, done: boolean): string {
  const normalizedId = taskId.trim();
  if (!STRICT_TASK_ID_REGEX.test(normalizedId)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Invalid task id "${taskId}". It must have the format T<n> (e.g. T1).`,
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
      `Task "${normalizedId}" does not exist in the Plan section.`,
    );
  }

  return normalizeContent(updated.join('\n'));
}

/**
 * Formats a `## Log` entry: `- <ISO timestamp> · <actor> · <text>`.
 */
export function formatLogEntry(timestamp: string, actor: ActorName | string, text: string): string {
  const normalizedText = text
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalizedText.length === 0) {
    throw new BacklogError('VALIDATION_ERROR', 'The log entry text cannot be empty.');
  }
  return `- ${timestamp} · ${actor} · ${normalizedText}`;
}

/**
 * Appends an entry at the end of the `## Log` section.
 */
export function appendLogEntry(
  logMarkdown: string,
  timestamp: string,
  actor: ActorName | string,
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
 * Parses and validates the `- <ISO timestamp> · <actor> · <text>` format of `## Log`.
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
        `Line ${i + 1} of Log: invalid format "${trimmed}". Expected "- <ISO timestamp> · <actor> · <text>".`,
      );
      continue;
    }

    const at = match[1] ?? '';
    const by = match[2] ?? '';
    const text = (match[3] ?? '').trim();

    if (!ISO_TIMESTAMP_REGEX.test(at) || Number.isNaN(Date.parse(at))) {
      errors.push(`Line ${i + 1} of Log: invalid ISO timestamp "${at}".`);
      continue;
    }
    if (!isValidActorName(by)) {
      errors.push(`Line ${i + 1} of Log: unknown actor "${by}".`);
      continue;
    }
    if (text.length === 0) {
      errors.push(`Line ${i + 1} of Log: the entry text is empty.`);
      continue;
    }

    entries.push({ at, by: by as ActorName, text });
  }

  return { entries, errors };
}
