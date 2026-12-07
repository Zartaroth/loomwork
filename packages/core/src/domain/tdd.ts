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
}

export const DEFAULT_TEST_FILE_PATTERNS: readonly string[] = Object.freeze([
  '**/*.test.ts',
  '**/*.spec.ts',
  '**/__tests__/**',
]);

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
};

/**
 * Resuelve la sección `tdd` de `loomwork.yaml` aplicando los valores por defecto de §9.3.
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
  return cloned;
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
