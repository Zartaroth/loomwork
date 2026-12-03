import type { TicketFrontmatter } from '../../vendor/backlog-core.d.mts';
import type { LiveAgentInfo, LiveAgentState, LiveAgentTone, TicketLinks } from '../protocol.ts';
import type {
  AgentStatusChangedPayload,
  OrcaAgentSummary,
  WorkspaceListItem,
} from '../types/orca-api.ts';

export interface TranslatedAgentState {
  state: LiveAgentState;
  label: string;
  tone: LiveAgentTone;
  pulse: boolean;
}

export interface TrackedAgentRecord {
  sessionId: string | null;
  terminalId: string | null;
  workspaceId: string | null;
  title: string | null;
  taskTitle: string | null;
  state: LiveAgentState;
  updatedAt: number;
}

const STATE_TRANSLATION: Record<LiveAgentState, Omit<TranslatedAgentState, 'state'>> = {
  working: { label: 'Trabajando', tone: 'accent', pulse: true },
  waiting: { label: 'Esperando', tone: 'warning', pulse: false },
  blocked: { label: 'Bloqueado', tone: 'danger', pulse: false },
  done: { label: 'Terminado', tone: 'success', pulse: false },
};

/**
 * Traduce el estado de agente de Orca al modelo visual en español del tablero.
 */
export function translateAgentState(
  rawState: 'working' | 'waiting' | 'blocked' | 'done' | 'permission',
): TranslatedAgentState {
  const normalized: LiveAgentState = rawState === 'permission' ? 'blocked' : rawState;
  const meta = STATE_TRANSLATION[normalized];
  return { state: normalized, ...meta };
}

/**
 * Normaliza un nombre de rama git quitando el prefijo `refs/heads/`.
 */
export function normalizeBranchRef(branch: string | null | undefined): string | null {
  if (!branch) {
    return null;
  }
  const trimmed = branch.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.startsWith('refs/heads/') ? trimmed.slice('refs/heads/'.length) : trimmed;
}

/**
 * Convierte un resumen de `agents.list` a `TrackedAgentRecord`.
 */
export function agentSummaryToRecord(
  agent: OrcaAgentSummary,
  workspaceId: string | null,
): TrackedAgentRecord {
  return {
    sessionId: agent.sessionId ?? null,
    terminalId: agent.terminalId ?? null,
    workspaceId,
    title: agent.title ?? agent.agent ?? null,
    taskTitle: agent.task?.title ?? null,
    state: agent.state,
    updatedAt: agent.stateStartedAt,
  };
}

/**
 * Convierte un evento `agent.status.changed` a `TrackedAgentRecord`.
 */
export function agentEventToRecord(event: AgentStatusChangedPayload): TrackedAgentRecord {
  const effectiveState = event.mainAgent?.state ?? event.state;
  return {
    sessionId: event.sessionId ?? null,
    terminalId: event.terminalId ?? null,
    workspaceId: event.workspaceListId ?? event.workspaceId ?? null,
    title: event.title ?? null,
    taskTitle: null,
    state: effectiveState,
    updatedAt: event.receivedAt,
  };
}

function toLiveAgentInfo(record: TrackedAgentRecord): LiveAgentInfo {
  const translated = translateAgentState(record.state);
  return {
    state: translated.state,
    label: translated.label,
    tone: translated.tone,
    pulse: translated.pulse,
    terminalId: record.terminalId,
    sessionId: record.sessionId,
    workspaceId: record.workspaceId,
    title: record.title,
    updatedAt: record.updatedAt,
  };
}

/**
 * Resuelve el workspace de Orca asociado a un ticket (por rama coincidente).
 */
export function findMatchingWorkspace(
  ticket: TicketFrontmatter,
  workspaces: readonly WorkspaceListItem[],
): WorkspaceListItem | null {
  const targetBranch = normalizeBranchRef(ticket.branch);
  if (!targetBranch) {
    return null;
  }
  return (
    workspaces.find((ws) => normalizeBranchRef(ws.branch) === targetBranch) ?? null
  );
}

/**
 * Empareja un ticket con su agente en vivo en Orca (por sesión, workspace de su rama o título de tarea).
 */
export function resolveTicketLiveAgent(
  ticket: TicketFrontmatter,
  records: readonly TrackedAgentRecord[],
  workspaces: readonly WorkspaceListItem[],
): LiveAgentInfo | null {
  if (ticket.status === 'hecho' || ticket.status === 'descartado') {
    return null;
  }

  const targetSession = ticket.assignee?.session ?? null;
  if (targetSession) {
    const bySession = records
      .filter((r) => r.sessionId === targetSession)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (bySession) {
      return toLiveAgentInfo(bySession);
    }
  }

  const matchedWorkspace = findMatchingWorkspace(ticket, workspaces);
  if (matchedWorkspace) {
    const byWorkspace = records
      .filter((r) => r.workspaceId === matchedWorkspace.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (byWorkspace) {
      return toLiveAgentInfo(byWorkspace);
    }
    if (
      matchedWorkspace.status &&
      (matchedWorkspace.status.state === 'working' ||
        matchedWorkspace.status.state === 'permission' ||
        matchedWorkspace.status.state === 'done')
    ) {
      const translated = translateAgentState(matchedWorkspace.status.state);
      return {
        state: translated.state,
        label: translated.label,
        tone: translated.tone,
        pulse: translated.pulse,
        terminalId: null,
        sessionId: targetSession,
        workspaceId: matchedWorkspace.id,
        title: matchedWorkspace.name,
        updatedAt: matchedWorkspace.status.lastActivityAt ?? Date.now(),
      };
    }
  }

  const byTask = records
    .filter((r) => r.taskTitle?.includes(ticket.id))
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (byTask) {
    return toLiveAgentInfo(byTask);
  }

  return null;
}

/**
 * Construye los enlaces rápidos del detalle lateral (PR en GitHub, worktree y terminal/chat del worker).
 */
export function resolveTicketLinks(
  ticket: TicketFrontmatter,
  liveAgent: LiveAgentInfo | null,
  workspaces: readonly WorkspaceListItem[],
  githubRepoUrl: string | null,
  cachedPrUrl: string | null,
): TicketLinks {
  const matchedWorkspace = findMatchingWorkspace(ticket, workspaces);
  const prUrl =
    cachedPrUrl ??
    (ticket.pr && githubRepoUrl ? `${githubRepoUrl.replace(/\/$/, '')}/pull/${ticket.pr}` : null);

  return {
    prUrl,
    worktreeWorkspaceId: liveAgent?.workspaceId ?? matchedWorkspace?.id ?? null,
    workerTerminalId: liveAgent?.terminalId ?? null,
  };
}
