import { syncAgentFiles, type SyncResult } from '@loomwork/agents';
import type { BacklogService, RosterEntry } from '@loomwork/core';
import { loadAgentsContext } from '../agents/context.ts';

export interface AppliedRoster {
  readonly commitSha: string | null;
  readonly tools: readonly string[];
  readonly files: SyncResult;
}

/**
 * Writes the entry of `role` into `loomwork.yaml` and regenerates the instructions the way
 * `agents sync` does, so the files outside `.loomwork/` follow the roster at once.
 */
export async function applyRosterEntry(
  getService: () => BacklogService,
  callerCwd: string,
  role: string,
  entry: RosterEntry,
  onAfterWrite: (() => void) | undefined,
): Promise<AppliedRoster> {
  const written = await getService().configSet(`roster.${role}`, entry);
  if (written.commitSha !== null) {
    onAfterWrite?.();
  }
  const context = await loadAgentsContext(getService, callerCwd, undefined);
  const files = syncAgentFiles({
    root: context.root,
    tools: context.selection.tools,
    templateVars: context.templateVars,
    merge: context.merge,
  });
  return { commitSha: written.commitSha, tools: context.selection.tools, files };
}
