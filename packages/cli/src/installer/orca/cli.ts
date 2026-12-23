import type { CommandResult, DetectEnv } from '../detect/index.ts';

export interface OrcaJsonResult {
  readonly result: CommandResult;
  /** The parsed `--json` output, or null when it was not JSON. */
  readonly json: unknown;
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** Runs the detected Orca command (never the bare `orca`) and parses its JSON output. */
export async function runOrca(
  env: DetectEnv,
  command: string,
  args: readonly string[],
): Promise<OrcaJsonResult> {
  const result = await env.run(command, args);
  return { result, json: parseJson(result.stdout) };
}

/** Every object inside a JSON value, at any depth. Orca's list shapes are not fixed. */
export function collectObjects(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) {
    return value.flatMap(collectObjects);
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    return [record, ...Object.values(record).flatMap(collectObjects)];
  }
  return [];
}

/** The first string stored under one of `keys`, at any depth. */
export function findString(value: unknown, keys: readonly string[]): string | null {
  for (const object of collectObjects(value)) {
    for (const key of keys) {
      const found = object[key];
      if (typeof found === 'string' && found !== '') {
        return found;
      }
    }
  }
  return null;
}
