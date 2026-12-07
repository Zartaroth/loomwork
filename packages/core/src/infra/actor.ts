import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BacklogError } from '../domain/errors.ts';
import type { ActorContext, ActorName, TicketFrontmatter } from '../domain/types.ts';

const execFileAsync = promisify(execFile);

export interface OrcaWorkerSummary {
  dispatchId: string;
  taskId: string;
  state: string;
  liveness: string;
  agent?: string;
  terminal?: string;
  workspace?: string;
}

export interface OrcaWorkerDetail {
  dispatchId: string;
  sessionId: string | null;
  terminalHandle: string | null;
  agent: string | null;
  model: string | null;
}

/**
 * Puerto para consultar trabajadores activos en Orca sin acoplarse al binario.
 */
export interface OrcaCliPort {
  isAvailable(): boolean;
  listWorkers(): Promise<OrcaWorkerSummary[]>;
  showWorker(dispatchId: string): Promise<OrcaWorkerDetail | null>;
}

/**
 * Puerto de resolución de identidad del actor (§4.1).
 */
export interface ActorResolutionPort {
  resolveActor(tickets: readonly TicketFrontmatter[]): Promise<ActorContext>;
}

interface RawWorkerShowResponse {
  ok?: boolean;
  result?: {
    dispatchId?: string;
    dispatch?: {
      id?: string;
      processIncarnation?: string | null;
      assigneeHandle?: string | null;
      assigneePaneKey?: string | null;
    };
    worker?: {
      dispatchId?: string;
      agentTerminalHandle?: string | null;
      effects?: Array<{
        kind?: string;
        role?: string;
        id?: string;
        sessionId?: string;
      }>;
      startOptions?: {
        agent?: string;
        launch?: {
          effective?: {
            agent?: string;
            model?: string;
          };
          requested?: {
            agent?: string;
            model?: string;
          };
        };
      };
    };
    projection?: {
      provider?: {
        id?: string;
        model?: string;
      };
    };
    terminal?: string | null;
    terminalResource?: {
      terminalHandle?: string | null;
      endpointIncarnation?: string | null;
    };
  };
}

interface RawWorkerListResponse {
  ok?: boolean;
  result?: {
    workers?: OrcaWorkerSummary[];
  };
}

function extractSessionFromIncarnation(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (value.startsWith('structured:')) {
    return value.slice('structured:'.length) || null;
  }
  if (value.startsWith('structured-agent-session-')) {
    const rest = value.slice('structured-agent-session-'.length);
    const colon = rest.indexOf(':');
    return (colon >= 0 ? rest.slice(0, colon) : rest) || null;
  }
  return null;
}

/**
 * Extrae los datos de sesión y modelo de la respuesta JSON de `worker-show --full`.
 */
export function parseWorkerShowResponse(
  raw: RawWorkerShowResponse,
  dispatchId: string,
): OrcaWorkerDetail | null {
  if (!raw.ok || !raw.result) {
    return null;
  }
  const res = raw.result;
  const terminalEffect = res.worker?.effects?.find(
    (item) => item.kind === 'terminal' && item.role === 'agent',
  );
  const sessionId =
    terminalEffect?.sessionId ??
    extractSessionFromIncarnation(res.dispatch?.processIncarnation) ??
    extractSessionFromIncarnation(res.terminalResource?.endpointIncarnation) ??
    extractSessionFromIncarnation(res.dispatch?.assigneePaneKey) ??
    null;

  const terminalHandle =
    res.worker?.agentTerminalHandle ??
    terminalEffect?.id ??
    res.terminalResource?.terminalHandle ??
    res.dispatch?.assigneeHandle ??
    res.terminal ??
    null;

  const effective = res.worker?.startOptions?.launch?.effective;
  const requested = res.worker?.startOptions?.launch?.requested;
  const agent =
    res.projection?.provider?.id ??
    effective?.agent ??
    requested?.agent ??
    res.worker?.startOptions?.agent ??
    null;
  const model = res.projection?.provider?.model ?? effective?.model ?? requested?.model ?? null;

  return {
    dispatchId: res.dispatch?.id ?? res.worker?.dispatchId ?? res.dispatchId ?? dispatchId,
    sessionId,
    terminalHandle,
    agent,
    model,
  };
}

/**
 * Adaptador real que invoca el binario indicado por `$ORCA_CLI_COMMAND`.
 */
export class CliOrcaAdapter implements OrcaCliPort {
  private readonly cliCommand: string | null;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    const cmd = env.ORCA_CLI_COMMAND?.trim();
    this.cliCommand = cmd && cmd.length > 0 ? cmd : null;
  }

  isAvailable(): boolean {
    return this.cliCommand !== null;
  }

  async listWorkers(): Promise<OrcaWorkerSummary[]> {
    if (!this.cliCommand) {
      return [];
    }
    try {
      const { stdout } = await execFileAsync(
        this.cliCommand,
        ['orchestration', 'worker-list', '--environment', 'local', '--json'],
        { encoding: 'utf8', timeout: 5_000 },
      );
      const parsed = JSON.parse(stdout) as RawWorkerListResponse;
      return parsed.ok && Array.isArray(parsed.result?.workers) ? parsed.result.workers : [];
    } catch {
      return [];
    }
  }

  async showWorker(dispatchId: string): Promise<OrcaWorkerDetail | null> {
    if (!this.cliCommand) {
      return null;
    }
    try {
      const { stdout } = await execFileAsync(
        this.cliCommand,
        ['orchestration', 'worker-show', '--dispatch', dispatchId, '--json', '--full'],
        { encoding: 'utf8', timeout: 5_000 },
      );
      const parsed = JSON.parse(stdout) as RawWorkerShowResponse;
      return parseWorkerShowResponse(parsed, dispatchId);
    } catch {
      return null;
    }
  }
}

function matchKnownActorName(value: string | null | undefined): ActorName | null {
  if (!value) {
    return null;
  }
  const normalized = value.toLowerCase();
  if (
    normalized.includes('antigravity') ||
    normalized.includes('gemini') ||
    normalized.includes('agy')
  ) {
    return 'agy';
  }
  if (normalized.includes('sonnet')) {
    return 'sonnet';
  }
  if (normalized.includes('haiku')) {
    return 'haiku';
  }
  if (normalized.includes('opus')) {
    return 'opus';
  }
  return null;
}

/**
 * Traduce el nombre de agente/modelo reportado por Orca al nombre corto del backlog.
 */
export function mapOrcaAgentToActorName(
  orcaAgent: string | null | undefined,
  fallback: ActorName = 'agy',
): ActorName {
  return matchKnownActorName(orcaAgent) ?? fallback;
}

/**
 * Resuelve el actor llamante combinando variables de entorno de Orca, tickets asignados y CLI de Orca.
 */
export class OrcaActorResolver implements ActorResolutionPort {
  private readonly env: NodeJS.ProcessEnv;
  private readonly orca: OrcaCliPort;

  constructor(options: { env?: NodeJS.ProcessEnv; orca?: OrcaCliPort } = {}) {
    this.env = options.env ?? process.env;
    this.orca = options.orca ?? new CliOrcaAdapter(this.env);
  }

  async resolveActor(tickets: readonly TicketFrontmatter[]): Promise<ActorContext> {
    const sessionId = this.env.ORCA_AGENT_SESSION_ID?.trim() || null;
    const terminalHandle = this.env.ORCA_TERMINAL_HANDLE?.trim() || null;

    if (!sessionId && !terminalHandle) {
      return {
        role: 'titular',
        actor: 'titular',
        sessionId: null,
        dispatchId: null,
        terminalHandle: null,
        orcaAgent: null,
        reason:
          'Sin ORCA_AGENT_SESSION_ID ni ORCA_TERMINAL_HANDLE: sesión local del titular o panel.',
      };
    }

    const assignedTicket = sessionId
      ? tickets.find((t) => t.assignee?.session === sessionId)
      : undefined;

    const workers = this.orca.isAvailable() ? await this.orca.listWorkers() : [];

    let matchedWorker = terminalHandle
      ? workers.find((w) => w.terminal === terminalHandle)
      : undefined;

    if (!matchedWorker && assignedTicket?.assignee?.dispatch) {
      matchedWorker = workers.find((w) => w.dispatchId === assignedTicket.assignee?.dispatch);
    }

    let matchedDetail: OrcaWorkerDetail | null = null;
    if (!matchedWorker && sessionId && this.orca.isAvailable()) {
      const liveWorkers = workers.filter((w) => w.liveness === 'live');
      for (const candidate of liveWorkers) {
        const detail = await this.orca.showWorker(candidate.dispatchId);
        if (detail?.sessionId === sessionId) {
          matchedWorker = candidate;
          matchedDetail = detail;
          break;
        }
      }
    }

    if (matchedWorker || assignedTicket || terminalHandle?.startsWith('structworker_')) {
      const fallbackAgent =
        assignedTicket &&
        (assignedTicket.agent === 'agy' ||
          assignedTicket.agent === 'sonnet' ||
          assignedTicket.agent === 'haiku')
          ? assignedTicket.agent
          : 'agy';

      let actor = matchKnownActorName(matchedWorker?.agent);
      if (!actor && matchedWorker && this.orca.isAvailable()) {
        matchedDetail ??= await this.orca.showWorker(matchedWorker.dispatchId);
        actor =
          matchKnownActorName(matchedDetail?.model) ?? matchKnownActorName(matchedDetail?.agent);
      }
      const resolvedActor = actor ?? fallbackAgent;
      const resolvedOrcaAgent =
        matchedWorker?.agent && matchKnownActorName(matchedWorker.agent)
          ? matchedWorker.agent
          : matchedDetail?.agent && matchedDetail?.model
            ? `${matchedDetail.agent}/${matchedDetail.model}`
            : (matchedWorker?.agent ?? matchedDetail?.model ?? null);

      const reasons: string[] = [];
      if (assignedTicket) {
        reasons.push(`coincide con assignee.session de ${assignedTicket.id}`);
      }
      if (matchedWorker) {
        reasons.push(
          `worker vivo en Orca (${matchedWorker.dispatchId}, agente ${resolvedOrcaAgent ?? resolvedActor})`,
        );
      } else if (terminalHandle?.startsWith('structworker_')) {
        reasons.push(`ORCA_TERMINAL_HANDLE de worker estructurado (${terminalHandle})`);
      }

      return {
        role: 'worker',
        actor: resolvedActor,
        sessionId,
        dispatchId: matchedWorker?.dispatchId ?? assignedTicket?.assignee?.dispatch ?? null,
        terminalHandle,
        orcaAgent: resolvedOrcaAgent,
        reason: `Identificado como worker (${resolvedActor}): ${reasons.join('; ')}.`,
      };
    }

    if (!sessionId) {
      return {
        role: 'titular',
        actor: 'titular',
        sessionId: null,
        dispatchId: null,
        terminalHandle,
        orcaAgent: null,
        reason: `Sin ORCA_AGENT_SESSION_ID y terminal (${terminalHandle}) no corresponde a un worker: sesión del titular.`,
      };
    }

    return {
      role: 'opus',
      actor: 'opus',
      sessionId,
      dispatchId: null,
      terminalHandle,
      orcaAgent: null,
      reason: `ORCA_AGENT_SESSION_ID (${sessionId}) activo sin coincidencia con ningún worker ni ticket asignado: rol coordinador (opus).`,
    };
  }
}

export async function resolveDispatchSessionId(
  orca: OrcaCliPort,
  dispatchId: string,
  explicitSessionId?: string | null,
): Promise<string | null> {
  if (explicitSessionId !== undefined && explicitSessionId !== null) {
    return explicitSessionId;
  }
  if (!orca.isAvailable()) {
    return null;
  }
  const detail = await orca.showWorker(dispatchId);
  if (!detail) {
    throw new BacklogError(
      'ACTOR_RESOLUTION_FAILED',
      `No se encontró el dispatch "${dispatchId}" en Orca (worker-show).`,
    );
  }
  return detail.sessionId;
}
