import path from 'node:path';
import { BacklogError } from '../domain/errors.ts';
import { ROSTER_KEY_REGEX } from '../domain/schema.ts';
import type {
  ActorContext,
  ActorName,
  ActorRole,
  RosterConfig,
  TicketFrontmatter,
} from '../domain/types.ts';
import {
  CliOrcaAdapter,
  extractWorktreePath,
  parseWorkerShowResponse,
  resolveDispatchAssignment,
  type OrcaCliPort,
  type OrcaWorkerDetail,
  type OrcaWorkerSummary,
} from './orca-cli.ts';
import { resolveBacklogLocations } from './worktree.ts';

export {
  CliOrcaAdapter,
  extractWorktreePath,
  parseWorkerShowResponse,
  resolveDispatchAssignment,
  type OrcaCliPort,
  type OrcaWorkerDetail,
  type OrcaWorkerSummary,
};

const RESERVED_ROSTER_TIERS = new Set(['orchestrator', 'owner', 'system', 'worker']);

export interface ActorResolutionContext {
  currentWorktreeDir?: string | null;
  mainWorktreeDir?: string | null;
  roster?: RosterConfig | null;
}

/**
 * Puerto de resolución de identidad del actor (§2.3).
 */
export interface ActorResolutionPort {
  resolveActor(
    tickets: readonly TicketFrontmatter[],
    context?: ActorResolutionContext,
  ): Promise<ActorContext>;
}

function isWorkerTierKey(value: string | null | undefined): value is string {
  if (!value) return false;
  return ROSTER_KEY_REGEX.test(value) && !RESERVED_ROSTER_TIERS.has(value);
}

function inferDefaultTierFromAgentString(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.toLowerCase();
  if (
    normalized.includes('antigravity') ||
    normalized.includes('gemini') ||
    normalized.includes('agy')
  ) {
    return 'builder';
  }
  if (normalized.includes('sonnet')) return 'solver';
  if (normalized.includes('haiku')) return 'runner';
  return null;
}

function matchTierFromRoster(
  orcaAgent: string | null | undefined,
  orcaModel: string | null | undefined,
  roster: RosterConfig | null | undefined,
  preferredTier: string | null,
): string | null {
  if (!roster) return null;
  const entries = Object.entries(roster).filter(([key]) => isWorkerTierKey(key));
  const targetModel = orcaModel?.toLowerCase() ?? orcaAgent?.toLowerCase() ?? '';
  if (targetModel) {
    const modelMatches = entries
      .filter(([, entry]) => entry.model && targetModel.includes(entry.model.toLowerCase()))
      .map(([key]) => key);
    if (modelMatches.length === 1 && modelMatches[0]) return modelMatches[0];
    if (modelMatches.length > 1 && preferredTier && modelMatches.includes(preferredTier)) {
      return preferredTier;
    }
  }
  const targetTool = orcaAgent?.toLowerCase() ?? '';
  if (targetTool) {
    const toolMatches = entries
      .filter(([, entry]) => targetTool.includes(entry.tool.toLowerCase()))
      .map(([key]) => key);
    if (toolMatches.length === 1 && toolMatches[0]) return toolMatches[0];
    if (toolMatches.length > 1 && preferredTier && toolMatches.includes(preferredTier)) {
      return preferredTier;
    }
  }
  return null;
}

function defaultWorkerTier(roster: RosterConfig | null | undefined): string {
  if (!roster || 'builder' in roster) return 'builder';
  return Object.keys(roster).find((key) => isWorkerTierKey(key)) ?? 'builder';
}

function validateEnvTier(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (!isWorkerTierKey(trimmed)) {
    throw new BacklogError(
      'ACTOR_RESOLUTION_FAILED',
      `LOOMWORK_TIER inválido "${trimmed}": debe ser una clave kebab-case distinta de owner/orchestrator/system/worker.`,
    );
  }
  return trimmed;
}

/**
 * Resuelve el actor llamante según la precedencia de §2.3:
 * 1. worktree enlazado → worker
 * 2. orca-worker (sesión/terminal Orca) → worker
 * 3. variables explícitas LOOMWORK_ROLE / LOOMWORK_TIER → env
 * 4. sesión Orca sin worker → orchestrator
 * 5. checkout principal sin variables → owner
 */
export class OrcaActorResolver implements ActorResolutionPort {
  private readonly env: NodeJS.ProcessEnv;
  private readonly orca: OrcaCliPort;
  private readonly cwd?: string;
  private readonly fixedCurrentWorktreeDir?: string | null;
  private readonly fixedMainWorktreeDir?: string | null;
  private readonly fixedRoster?: RosterConfig | null;

  constructor(
    options: {
      env?: NodeJS.ProcessEnv;
      orca?: OrcaCliPort;
      cwd?: string;
      currentWorktreeDir?: string | null;
      mainWorktreeDir?: string | null;
      roster?: RosterConfig | null;
    } = {},
  ) {
    this.env = options.env ?? process.env;
    this.orca = options.orca ?? new CliOrcaAdapter(this.env);
    this.cwd = options.cwd ?? this.env.INIT_CWD;
    this.fixedCurrentWorktreeDir = options.currentWorktreeDir;
    this.fixedMainWorktreeDir = options.mainWorktreeDir;
    this.fixedRoster = options.roster;
  }

  private async resolveWorktreePair(
    context?: ActorResolutionContext,
  ): Promise<{ current: string | null; main: string | null }> {
    const current = context?.currentWorktreeDir ?? this.fixedCurrentWorktreeDir ?? null;
    const main = context?.mainWorktreeDir ?? this.fixedMainWorktreeDir ?? null;
    if (current && main) {
      return { current: path.resolve(current), main: path.resolve(main) };
    }
    if (!this.cwd) {
      return { current: null, main: null };
    }
    try {
      const loc = await resolveBacklogLocations(this.cwd);
      return {
        current: path.resolve(loc.currentWorktreeDir),
        main: path.resolve(main ?? loc.mainWorktreeDir),
      };
    } catch {
      return { current: null, main: null };
    }
  }

  async resolveActor(
    tickets: readonly TicketFrontmatter[],
    context?: ActorResolutionContext,
  ): Promise<ActorContext> {
    const sessionId = this.env.ORCA_AGENT_SESSION_ID?.trim() || null;
    const terminalHandle = this.env.ORCA_TERMINAL_HANDLE?.trim() || null;
    const roster = context?.roster ?? this.fixedRoster ?? null;
    const envTier = validateEnvTier(this.env.LOOMWORK_TIER);
    const { current: currentWt, main: mainWt } = await this.resolveWorktreePair(context);

    // Regla 1: worktree enlazado distinto del checkout principal -> siempre worker (fail closed).
    if (currentWt && mainWt && currentWt !== mainWt) {
      const assignedByWt = tickets.find(
        (t) => t.assignee?.worktree && path.resolve(t.assignee.worktree) === currentWt,
      );
      const preferredTier =
        assignedByWt && isWorkerTierKey(assignedByWt.role) ? assignedByWt.role : null;
      const tier = preferredTier ?? envTier ?? defaultWorkerTier(roster);
      const actor = `worker:${tier}` as ActorName;
      return {
        role: 'worker',
        tier,
        actor,
        ownedTicketId: assignedByWt?.id ?? null,
        rule: 'worktree',
        worktree: currentWt,
        sessionId,
        dispatchId: assignedByWt?.assignee?.dispatch ?? null,
        terminalHandle,
        orcaAgent: null,
        reason: assignedByWt
          ? `Worktree enlazado (${currentWt}) asignado a ${assignedByWt.id} (${actor}).`
          : `Worktree enlazado (${currentWt}) sin ticket asignado: worker sin propiedad (solo lectura).`,
      };
    }

    // Regla 2: coincidencia de worker en Orca.
    const assignedBySession = sessionId
      ? tickets.find((t) => t.assignee?.session === sessionId)
      : undefined;
    const workers =
      (sessionId || terminalHandle) && this.orca.isAvailable() ? await this.orca.listWorkers() : [];

    let matchedWorker = terminalHandle
      ? workers.find((w) => w.terminal === terminalHandle)
      : undefined;
    if (!matchedWorker && assignedBySession?.assignee?.dispatch) {
      matchedWorker = workers.find((w) => w.dispatchId === assignedBySession.assignee?.dispatch);
    }

    let matchedDetail: OrcaWorkerDetail | null = null;
    if (!matchedWorker && sessionId && this.orca.isAvailable()) {
      for (const candidate of workers.filter((w) => w.liveness === 'live')) {
        const detail = await this.orca.showWorker(candidate.dispatchId);
        if (detail?.sessionId === sessionId) {
          matchedWorker = candidate;
          matchedDetail = detail;
          break;
        }
      }
    }

    if (matchedWorker || assignedBySession || terminalHandle?.startsWith('structworker_')) {
      if (matchedWorker && !matchedDetail && this.orca.isAvailable()) {
        const hasModel = inferDefaultTierFromAgentString(matchedWorker.agent) !== null;
        if (!hasModel) {
          matchedDetail = await this.orca.showWorker(matchedWorker.dispatchId);
        }
      }
      const preferredTier =
        assignedBySession && isWorkerTierKey(assignedBySession.role)
          ? assignedBySession.role
          : null;
      const tier =
        preferredTier ??
        matchTierFromRoster(
          matchedWorker?.agent ?? matchedDetail?.agent,
          matchedDetail?.model,
          roster,
          preferredTier,
        ) ??
        inferDefaultTierFromAgentString(matchedWorker?.agent) ??
        inferDefaultTierFromAgentString(matchedDetail?.model) ??
        inferDefaultTierFromAgentString(matchedDetail?.agent) ??
        envTier ??
        defaultWorkerTier(roster);
      const actor = `worker:${tier}` as ActorName;
      const resolvedOrcaAgent =
        matchedWorker?.agent ??
        (matchedDetail?.agent && matchedDetail?.model
          ? `${matchedDetail.agent}/${matchedDetail.model}`
          : (matchedDetail?.model ?? matchedDetail?.agent ?? null));

      return {
        role: 'worker',
        tier,
        actor,
        ownedTicketId: assignedBySession?.id ?? null,
        rule: 'orca-worker',
        worktree: assignedBySession?.assignee?.worktree ?? matchedDetail?.worktree ?? null,
        sessionId,
        dispatchId: matchedWorker?.dispatchId ?? assignedBySession?.assignee?.dispatch ?? null,
        terminalHandle,
        orcaAgent: resolvedOrcaAgent,
        reason: `Identificado como worker (${actor}) por sesión/terminal de Orca.`,
      };
    }

    // Regla 3: variables explícitas LOOMWORK_ROLE / LOOMWORK_TIER (modo manual).
    const rawEnvRole = this.env.LOOMWORK_ROLE?.trim();
    if (rawEnvRole) {
      if (rawEnvRole !== 'owner' && rawEnvRole !== 'orchestrator' && rawEnvRole !== 'worker') {
        throw new BacklogError(
          'ACTOR_RESOLUTION_FAILED',
          `LOOMWORK_ROLE inválido "${rawEnvRole}": debe ser owner, orchestrator o worker.`,
        );
      }
      const role: ActorRole = rawEnvRole;
      if (role === 'worker') {
        const tier = envTier ?? defaultWorkerTier(roster);
        const actor = `worker:${tier}` as ActorName;
        return {
          role: 'worker',
          tier,
          actor,
          ownedTicketId: null,
          rule: 'env',
          worktree: null,
          sessionId,
          dispatchId: null,
          terminalHandle,
          orcaAgent: null,
          reason: `Modo manual: LOOMWORK_ROLE=worker con tier "${tier}".`,
        };
      }
      return {
        role,
        tier: null,
        actor: role,
        ownedTicketId: null,
        rule: 'env',
        worktree: null,
        sessionId,
        dispatchId: null,
        terminalHandle,
        orcaAgent: null,
        reason: `Modo manual: LOOMWORK_ROLE=${role}.`,
      };
    }

    // Regla 4: sesión Orca sin worker coincidente -> orchestrator.
    if (sessionId) {
      return {
        role: 'orchestrator',
        tier: null,
        actor: 'orchestrator',
        ownedTicketId: null,
        rule: 'orca-session',
        worktree: null,
        sessionId,
        dispatchId: null,
        terminalHandle,
        orcaAgent: null,
        reason: `ORCA_AGENT_SESSION_ID (${sessionId}) activo sin coincidencia de worker: orchestrator.`,
      };
    }

    // Regla 5: checkout principal sin variables Orca ni Loomwork -> owner.
    return {
      role: 'owner',
      tier: null,
      actor: 'owner',
      ownedTicketId: null,
      rule: 'main-checkout',
      worktree: null,
      sessionId: null,
      dispatchId: null,
      terminalHandle,
      orcaAgent: null,
      reason: 'Checkout principal sin variables Orca ni Loomwork: sesión local del owner.',
    };
  }
}
