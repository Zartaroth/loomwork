import {
  TICKET_SIZES,
  TICKET_TYPES,
  type ActorName,
  type TicketArea,
  type TicketSize,
  type TicketType,
} from '../shared/index.ts';
import type { TddConfigInput, TddPolicyValue, TicketTdd } from './tdd-types.ts';

interface TddConfigHolder {
  tdd?: TddConfigInput;
}

interface TddTicketLike {
  area: TicketArea[];
  critical?: boolean;
}

interface TddRedHistoryHolder {
  tdd?: TicketTdd;
  history: ReadonlyArray<{ action: string; by?: ActorName }>;
}

export type ResolvedTddPolicy = Record<TicketType, Record<TicketSize, TddPolicyValue>>;

export interface TddConfig {
  testFilePatterns: string[];
  criticalAreas: string[];
  policy: ResolvedTddPolicy;
  baseBranch?: string;
  testCommand: string;
  relatedCommand: string;
  checks: Record<string, string[]>;
}

export const DEFAULT_TEST_FILE_PATTERNS: readonly string[] = Object.freeze([
  '**/*.test.ts',
  '**/*.spec.ts',
  '**/__tests__/**',
]);

export const DEFAULT_TEST_COMMAND = 'pnpm turbo run test --filter=...[{base}]';
export const DEFAULT_RELATED_COMMAND = 'pnpm vitest related --run {files}';
export const DEFAULT_TDD_CHECKS: Readonly<Record<string, readonly string[]>> = Object.freeze({});

export const DEFAULT_TDD_POLICY: Readonly<ResolvedTddPolicy> = {
  feature: { S: 'optional', M: 'required', L: 'required', XL: 'required' },
  fix: { S: 'optional', M: 'required', L: 'required', XL: 'required' },
  bug: { S: 'required', M: 'required', L: 'required', XL: 'required' },
  chore: { S: 'none', M: 'none', L: 'none', XL: 'none' },
  docs: { S: 'none', M: 'none', L: 'none', XL: 'none' },
  spike: { S: 'none', M: 'none', L: 'none', XL: 'none' },
};

export const DEFAULT_TDD_CONFIG: Readonly<TddConfig> = {
  testFilePatterns: [...DEFAULT_TEST_FILE_PATTERNS],
  criticalAreas: [],
  policy: DEFAULT_TDD_POLICY,
  testCommand: DEFAULT_TEST_COMMAND,
  relatedCommand: DEFAULT_RELATED_COMMAND,
  checks: {},
};

function cloneChecksMap(checks: Record<string, string[]> | undefined): Record<string, string[]> {
  const cloned: Record<string, string[]> = {};
  if (!checks) {
    return cloned;
  }
  for (const [area, commands] of Object.entries(checks)) {
    cloned[area] = [...commands];
  }
  return cloned;
}

/**
 * Resolves the `tdd` section of `loomwork.yaml` applying the defaults of §9.3 and §9.5.
 */
export function resolveTddConfig(config: TddConfigHolder): TddConfig {
  const input = config.tdd ?? {};
  const policy = {} as ResolvedTddPolicy;
  for (const type of TICKET_TYPES) {
    const defaultSizes = DEFAULT_TDD_POLICY[type];
    const overrideSizes = input.policy?.[type];
    const resolvedSizes = {} as Record<TicketSize, TddPolicyValue>;
    for (const size of TICKET_SIZES) {
      resolvedSizes[size] = overrideSizes?.[size] ?? defaultSizes[size];
    }
    policy[type] = resolvedSizes;
  }
  return {
    testFilePatterns: [...(input.testFilePatterns ?? DEFAULT_TEST_FILE_PATTERNS)],
    criticalAreas: [...(input.criticalAreas ?? [])],
    policy,
    ...(input.baseBranch !== undefined ? { baseBranch: input.baseBranch } : {}),
    testCommand: input.testCommand ?? DEFAULT_TEST_COMMAND,
    relatedCommand: input.relatedCommand ?? DEFAULT_RELATED_COMMAND,
    checks: cloneChecksMap(input.checks),
  };
}

/**
 * Returns the effective TDD policy for a given type and size.
 */
export function resolveTicketTddPolicy(
  type: TicketType,
  size: TicketSize,
  config: TddConfigHolder,
): TddPolicyValue {
  return resolveTddConfig(config).policy[type][size];
}

export function cloneTddConfigInput(tdd: TddConfigInput): TddConfigInput {
  const cloned: TddConfigInput = {};
  if (tdd.testFilePatterns !== undefined) {
    cloned.testFilePatterns = [...tdd.testFilePatterns];
  }
  if (tdd.criticalAreas !== undefined) {
    cloned.criticalAreas = [...tdd.criticalAreas];
  }
  if (tdd.policy !== undefined) {
    const policy: NonNullable<TddConfigInput['policy']> = {};
    for (const type of TICKET_TYPES) {
      const entry = tdd.policy[type];
      if (entry !== undefined) {
        policy[type] = { ...entry };
      }
    }
    cloned.policy = policy;
  }
  if (tdd.baseBranch !== undefined) {
    cloned.baseBranch = tdd.baseBranch;
  }
  if (tdd.testCommand !== undefined) {
    cloned.testCommand = tdd.testCommand;
  }
  if (tdd.relatedCommand !== undefined) {
    cloned.relatedCommand = tdd.relatedCommand;
  }
  if (tdd.checks !== undefined) {
    cloned.checks = cloneChecksMap(tdd.checks);
  }
  return cloned;
}

const SAFE_SHELL_TOKEN_REGEX = /^[A-Za-z0-9_./:-]+$/;

/**
 * Wraps an argument in POSIX single quotes if it contains spaces or special characters.
 */
export function quoteShellArg(arg: string): string {
  if (SAFE_SHELL_TOKEN_REGEX.test(arg)) {
    return arg;
  }
  return `'${arg.replace(/'/g, "'\\''")}'`;
}

/**
 * Replaces the `{base}` and `{files}` markers in a `tdd` command template.
 */
export function substituteCommandPlaceholders(
  template: string,
  vars: { base?: string; files?: readonly string[] },
): string {
  let command = template;
  if (vars.base !== undefined) {
    command = command.replaceAll('{base}', quoteShellArg(vars.base));
  }
  if (vars.files !== undefined) {
    const formattedFiles = vars.files.map(quoteShellArg).join(' ');
    command = command.replaceAll('{files}', formattedFiles);
  }
  return command;
}

/**
 * Collects in order the `tdd.checks` commands for the areas of the ticket, without duplicates.
 */
export function resolveAreaChecks(
  areas: readonly string[],
  checks: Readonly<Record<string, readonly string[]>>,
): string[] {
  const seen = new Set<string>();
  const resolved: string[] = [];
  for (const area of areas) {
    for (const cmd of checks[area] ?? []) {
      if (!seen.has(cmd)) {
        seen.add(cmd);
        resolved.push(cmd);
      }
    }
  }
  return resolved;
}

const REGEX_META_CHARS = /[.+^${}()|[\]\\]/g;

/**
 * Converts a POSIX glob pattern (with `*`, `**`, `?`) into a regular expression.
 */
export function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, '/').replace(/^\.\//, '');
  let regex = '';
  let i = 0;
  while (i < normalized.length) {
    if (normalized.startsWith('**/', i)) {
      regex += '(?:.*/)?';
      i += 3;
      continue;
    }
    if (normalized.startsWith('**', i)) {
      regex += '.*';
      i += 2;
      continue;
    }
    const ch = normalized[i] ?? '';
    if (ch === '*') {
      regex += '[^/]*';
    } else if (ch === '?') {
      regex += '[^/]';
    } else {
      regex += ch.replace(REGEX_META_CHARS, '\\$&');
    }
    i += 1;
  }
  return new RegExp(`^${regex}$`);
}

/**
 * Checks whether `filePath` (relative to the repo root) matches any of `patterns`.
 */
export function matchesTestFilePatterns(filePath: string, patterns: readonly string[]): boolean {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  return patterns.some((pattern) => globToRegExp(pattern).test(normalized));
}

export interface TicketCriticality {
  critical: boolean;
  source: 'ticket-override' | 'critical-area' | 'none';
  matchedAreas: string[];
}

/**
 * Evaluates whether a ticket is critical according to `tdd.criticalAreas` and the `ticket.critical` override (§9.4).
 */
export function evaluateTicketCriticality(
  ticket: TddTicketLike,
  config: TddConfigHolder,
): TicketCriticality {
  const criticalAreas = resolveTddConfig(config).criticalAreas;
  const matchedAreas = ticket.area.filter((area) => criticalAreas.includes(area));
  if (ticket.critical === true) {
    return { critical: true, source: 'ticket-override', matchedAreas };
  }
  if (ticket.critical === false) {
    return { critical: false, source: 'ticket-override', matchedAreas };
  }
  if (matchedAreas.length > 0) {
    return { critical: true, source: 'critical-area', matchedAreas };
  }
  return { critical: false, source: 'none', matchedAreas: [] };
}

export function isTicketCritical(ticket: TddTicketLike, config: TddConfigHolder): boolean {
  return evaluateTicketCriticality(ticket, config).critical;
}

export function getTddRedSha(red: TicketTdd['red']): string {
  return typeof red === 'string' ? red : red.sha;
}

export interface TddRedAuthor {
  sha: string;
  by: ActorName | null;
  dispatch: string | null;
}

/**
 * Extracts the author and dispatch of the red commit; for the legacy string format it looks at
 * the last `red` history entry (or returns an unknown author if it is missing).
 */
export function resolveTddRedAuthor(ticket: TddRedHistoryHolder): TddRedAuthor | null {
  const red = ticket.tdd?.red;
  if (!red) {
    return null;
  }
  if (typeof red !== 'string') {
    return { sha: red.sha, by: red.by, dispatch: red.dispatch ?? null };
  }
  const redEntry = [...ticket.history].reverse().find((entry) => entry.action === 'red');
  if (!redEntry) {
    return { sha: red, by: null, dispatch: null };
  }
  const dispatch =
    'dispatch' in redEntry && typeof redEntry.dispatch === 'string' && redEntry.dispatch.trim()
      ? redEntry.dispatch.trim()
      : null;
  return { sha: red, by: redEntry.by ?? null, dispatch };
}
