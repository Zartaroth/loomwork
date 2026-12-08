import { agentSummaryToRecord, type TrackedAgentRecord } from '../domain/index.ts';
import type { OrcaWorkerApi, WorkspaceContext, WorkspaceListItem } from '../types/index.ts';

export function upsertTrackedAgentRecord(
  records: Map<string, TrackedAgentRecord>,
  record: TrackedAgentRecord,
): void {
  const key =
    record.sessionId ??
    record.terminalId ??
    (record.workspaceId ? `ws:${record.workspaceId}` : `t:${record.updatedAt}`);
  const prev = records.get(key);
  if (!prev || record.updatedAt >= prev.updatedAt) {
    records.set(key, record);
  }
}

export async function refreshTrackedAgents(
  orca: OrcaWorkerApi,
  focusedContext: WorkspaceContext | null,
  cachedWorkspaces: readonly WorkspaceListItem[],
  records: Map<string, TrackedAgentRecord>,
): Promise<void> {
  if (!orca.host.has('agents.list')) {
    return;
  }
  const targetIds = new Set<string>();
  if (focusedContext?.workspaceId) {
    targetIds.add(focusedContext.workspaceId);
  }
  for (const ws of cachedWorkspaces) {
    if (ws.hostId === null || ws.hostId === 'local') {
      targetIds.add(ws.id);
    }
  }

  if (targetIds.size === 0) {
    try {
      const res = await orca.host.call('agents.list', {});
      for (const agent of res.agents) {
        upsertTrackedAgentRecord(
          records,
          agentSummaryToRecord(agent, focusedContext?.workspaceId ?? null),
        );
      }
    } catch {
      // No focused workspace
    }
    return;
  }

  const supportsWs = orca.api.minor >= 10;
  const ids = supportsWs ? [...targetIds].slice(0, 12) : [focusedContext?.workspaceId ?? ''];
  await Promise.all(
    ids.map(async (wsId) => {
      try {
        const res = await orca.host.call(
          'agents.list',
          supportsWs && wsId ? { workspaceId: wsId } : {},
        );
        for (const agent of res.agents) {
          upsertTrackedAgentRecord(records, agentSummaryToRecord(agent, wsId || null));
        }
      } catch {
        // Ignore transient per-workspace errors
      }
    }),
  );
}
