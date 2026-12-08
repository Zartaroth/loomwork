import { BacklogError } from '../domain/errors.ts';
import { canActorPerformAction } from '../domain/permissions.ts';
import { BacklogConfigSchema } from '../domain/schema.ts';
import type { BacklogConfig } from '../domain/types.ts';
import { LOOMWORK_CONFIG_FILE } from '../infra/storage-constants.ts';
import { writeBacklogConfig } from '../infra/storage.ts';
import type { CommitAndPushFn } from './github-refs.ts';
import type { ConfigGetResult, ConfigSetResult, LockedBacklogContext } from './service-types.ts';

const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Splits and validates a dotted configuration key path (e.g. `tdd.checks.core`).
 */
export function parseConfigKeyPath(rawKey: string): string[] {
  const key = rawKey.trim();
  if (key.length === 0) {
    throw new BacklogError('VALIDATION_ERROR', 'Configuration key cannot be empty.');
  }
  const segments = key.split('.');
  for (const segment of segments) {
    if (segment.length === 0) {
      throw new BacklogError('VALIDATION_ERROR', `Invalid configuration key "${rawKey}".`);
    }
    if (FORBIDDEN_PATH_SEGMENTS.has(segment)) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Forbidden configuration key segment "${segment}".`,
      );
    }
  }
  return segments;
}

/**
 * Reads a dotted key from a validated `BacklogConfig`.
 */
export function getConfigValueAtPath(config: BacklogConfig, rawKey: string): ConfigGetResult {
  const segments = parseConfigKeyPath(rawKey);
  const key = segments.join('.');
  let current: unknown = config;

  for (const segment of segments) {
    if (!isPlainRecord(current) || !Object.prototype.hasOwnProperty.call(current, segment)) {
      throw new BacklogError('VALIDATION_ERROR', `Configuration key "${key}" is not set.`);
    }
    current = current[segment];
    if (current === undefined) {
      throw new BacklogError('VALIDATION_ERROR', `Configuration key "${key}" is not set.`);
    }
  }

  return { key, value: current };
}

/**
 * Returns a schema-validated copy of `config` with `value` applied at dotted `rawKey`.
 */
export function applyConfigValueAtPath(
  config: BacklogConfig,
  rawKey: string,
  value: unknown,
): BacklogConfig {
  const segments = parseConfigKeyPath(rawKey);
  const key = segments.join('.');
  const candidate = structuredClone(config) as unknown as Record<string, unknown>;
  let current: Record<string, unknown> = candidate;

  for (let i = 0; i < segments.length - 1; i += 1) {
    const segment = segments[i]!;
    const existing = Object.prototype.hasOwnProperty.call(current, segment)
      ? current[segment]
      : undefined;
    if (existing === undefined) {
      const created: Record<string, unknown> = {};
      current[segment] = created;
      current = created;
    } else if (isPlainRecord(existing)) {
      current = existing;
    } else {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Cannot traverse configuration key "${key}": "${segment}" is not an object.`,
      );
    }
  }

  const leaf = segments[segments.length - 1]!;
  current[leaf] = value;

  const parsed = BacklogConfigSchema.safeParse(candidate);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || key}: ${issue.message}`)
      .join('; ');
    throw new BacklogError('INVALID_CONFIG', `Invalid configuration value for "${key}": ${detail}`);
  }

  return parsed.data;
}

/**
 * Sets a dotted key in `loomwork.yaml` after role and schema validation, committing the change.
 */
export async function executeConfigSet(
  ctx: LockedBacklogContext,
  rawKey: string,
  value: unknown,
  commitAndPush: CommitAndPushFn,
): Promise<ConfigSetResult> {
  const perm = canActorPerformAction('config-set', ctx.actor);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }

  const key = parseConfigKeyPath(rawKey).join('.');
  const nextConfig = applyConfigValueAtPath(ctx.config, key, value);
  if (JSON.stringify(ctx.config) === JSON.stringify(nextConfig)) {
    return {
      key,
      value,
      config: ctx.config,
      commitSha: null,
      pushStarted: false,
      retriedPendingPush: false,
    };
  }

  await writeBacklogConfig(ctx.backlogDir, nextConfig);
  const gitRes = await commitAndPush(
    ctx.backlogDir,
    [LOOMWORK_CONFIG_FILE],
    `config set ${key} [${ctx.actor.actor}]`,
  );

  return {
    key,
    value,
    config: nextConfig,
    ...gitRes,
  };
}
