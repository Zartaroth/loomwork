import { findString } from './cli.ts';

interface Grants {
  readonly executionDescription?: unknown;
  readonly capabilities?: unknown;
}

/** `error.data.grants` of an `approval_required` answer, wherever the JSON nests it. */
function findGrants(json: unknown): Grants {
  const data = (json as { error?: { data?: { grants?: Grants } } } | null)?.error?.data;
  return data?.grants ?? {};
}

/**
 * What the plugin asks for, most important first: that it runs its own code, then each
 * capability as `kind: description`.
 */
export function requestedAccess(json: unknown): string[] {
  const grants = findGrants(json);
  const lines: string[] = [];
  if (typeof grants.executionDescription === 'string') {
    lines.push(grants.executionDescription);
  }
  if (Array.isArray(grants.capabilities)) {
    for (const item of grants.capabilities as Array<Record<string, unknown>>) {
      if (typeof item.kind === 'string') {
        lines.push(
          typeof item.description === 'string' ? `${item.kind}: ${item.description}` : item.kind,
        );
      }
    }
  }
  return lines;
}

/** Orca's own approve command, with the detected command in place of its bare `orca`. */
export function orcaApproveCommand(json: unknown, command: string): string | null {
  const given = (json as { error?: { data?: { command?: unknown } } } | null)?.error?.data?.command;
  return typeof given === 'string' && given !== '' ? given.replace(/^orca(?= )/, command) : null;
}

export function approvalFingerprint(json: unknown, text: string): string {
  return (
    findString(json, ['approvalFingerprint', 'fingerprint']) ??
    /--approve[ =]+(\S+)/.exec(text)?.[1] ??
    '<fingerprint>'
  );
}
