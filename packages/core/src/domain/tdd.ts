import {
  TICKET_SIZES,
  TICKET_TYPES,
  type BacklogConfig,
  type TddConfigInput,
  type TddPolicyValue,
  type TicketSize,
  type TicketType,
} from './types.ts';

export type ResolvedTddPolicy = Record<TicketType, Record<TicketSize, TddPolicyValue>>;

export interface TddConfig {
  testFilePatterns: string[];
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
 * Resuelve la sección `tdd` de `loomwork.yaml` aplicando los valores por defecto de §9.3 y §9.5.
 */
export function resolveTddConfig(config: Pick<BacklogConfig, 'tdd'>): TddConfig {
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
    policy,
    ...(input.baseBranch !== undefined ? { baseBranch: input.baseBranch } : {}),
    testCommand: input.testCommand ?? DEFAULT_TEST_COMMAND,
    relatedCommand: input.relatedCommand ?? DEFAULT_RELATED_COMMAND,
    checks: cloneChecksMap(input.checks),
  };
}

/**
 * Devuelve la política TDD efectiva para un tipo y tamaño concretos.
 */
export function resolveTicketTddPolicy(
  type: TicketType,
  size: TicketSize,
  config: Pick<BacklogConfig, 'tdd'>,
): TddPolicyValue {
  return resolveTddConfig(config).policy[type][size];
}

export function cloneTddConfigInput(tdd: TddConfigInput): TddConfigInput {
  const cloned: TddConfigInput = {};
  if (tdd.testFilePatterns !== undefined) {
    cloned.testFilePatterns = [...tdd.testFilePatterns];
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
 * Envuelve entre comillas simples POSIX un argumento si contiene espacios o caracteres especiales.
 */
export function quoteShellArg(arg: string): string {
  if (SAFE_SHELL_TOKEN_REGEX.test(arg)) {
    return arg;
  }
  return `'${arg.replace(/'/g, "'\\''")}'`;
}

/**
 * Sustituye los marcadores `{base}` y `{files}` en una plantilla de comando de `tdd`.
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
 * Recoge en orden los comandos de `tdd.checks` para las áreas del ticket, sin repetir duplicados.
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
 * Convierte un patrón glob POSIX (con `*`, `**`, `?`) en una expresión regular.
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
 * Comprueba si `filePath` (relativo a la raíz del repo) coincide con alguno de `patterns`.
 */
export function matchesTestFilePatterns(filePath: string, patterns: readonly string[]): boolean {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  return patterns.some((pattern) => globToRegExp(pattern).test(normalized));
}
