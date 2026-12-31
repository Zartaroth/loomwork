import type { TrackedAgentRecord } from '../../domain/agent-status.ts';
import type { WorkspaceListItem } from '../../types/orca-api.ts';

/**
 * Keeps the agent records that belong to the workspaces of one project. A record with no
 * workspace cannot be attributed to a project, so it matches none (it is not guessed).
 */
export function recordsOfWorkspaces(
  records: readonly TrackedAgentRecord[],
  workspaces: readonly WorkspaceListItem[],
): TrackedAgentRecord[] {
  const ids = new Set(workspaces.map((ws) => ws.id));
  return records.filter((record) => record.workspaceId !== null && ids.has(record.workspaceId));
}
