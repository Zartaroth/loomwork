import path from 'node:path';
import type {
  ActorContext,
  ActorName,
  ActorRole,
  TicketId,
  TicketStatus,
} from '../shared/index.ts';
import type { TicketFrontmatter } from '../ticket/index.ts';
import {
  ACTION_PERMISSIONS,
  type ActionPermissionSpec,
  type BacklogAction,
} from './action-permissions.ts';
import {
  findTransitionSpec,
  getOutgoingTransitions,
  type TransitionSpec,
} from './state-machine.ts';

export { ACTION_PERMISSIONS, type ActionPermissionSpec, type BacklogAction };

/**
 * Maps the actor name stored in YAML (`history[].by`) to the authorization role.
 */
export function actorNameToRole(actor: ActorName): ActorRole {
  if (actor === 'owner') {
    return 'owner';
  }
  if (actor === 'orchestrator') {
    return 'orchestrator';
  }
  if (actor === 'system') {
    return 'system';
  }
  return 'worker';
}

/**
 * Checks whether a worker is the assigned owner of a ticket.
 */
export function isTicketOwnedByActor(ticket: TicketFrontmatter, actor: ActorContext): boolean {
  if (actor.role !== 'worker') {
    return true;
  }
  if (actor.ownedTicketId !== null && ticket.id === actor.ownedTicketId) {
    return true;
  }
  if (actor.rule === 'worktree') {
    if (!actor.worktree || !ticket.assignee?.worktree) {
      return false;
    }
    return path.resolve(ticket.assignee.worktree) === path.resolve(actor.worktree);
  }
  if (!ticket.assignee) {
    return false;
  }
  if (
    actor.worktree &&
    ticket.assignee.worktree &&
    path.resolve(ticket.assignee.worktree) === path.resolve(actor.worktree)
  ) {
    return true;
  }
  if (actor.sessionId && ticket.assignee.session === actor.sessionId) {
    return true;
  }
  if (actor.dispatchId && ticket.assignee.dispatch === actor.dispatchId) {
    return true;
  }
  return false;
}

export type PermissionCheckResult = { allowed: true } | { allowed: false; reason: string };

/**
 * Evaluates whether `actor` can run `action` on `ticket` (when the action applies to a ticket).
 */
export function canActorPerformAction(
  action: BacklogAction,
  actor: ActorContext,
  ticket?: TicketFrontmatter,
): PermissionCheckResult {
  const spec = ACTION_PERMISSIONS[action];
  if (!spec.allowedRoles.includes(actor.role)) {
    return {
      allowed: false,
      reason: `Role "${actor.role}" (${actor.actor}) is not allowed to "${action}" (${spec.description}). Allowed roles: ${spec.allowedRoles.join(', ')}.`,
    };
  }
  if (actor.role === 'worker' && spec.workerRequiresOwnTicket) {
    if (!ticket) {
      return {
        allowed: false,
        reason: `A worker needs an assigned ticket to run "${action}".`,
      };
    }
    if (!isTicketOwnedByActor(ticket, actor)) {
      return {
        allowed: false,
        reason: `Worker "${actor.actor}" can only run "${action}" on its own assigned ticket (${ticket.id} does not match its session/dispatch).`,
      };
    }
    if (
      (action === 'plan' || action === 'task') &&
      ticket.status !== 'planning' &&
      ticket.status !== 'in-progress'
    ) {
      return {
        allowed: false,
        reason: `A worker can only change the Plan of ${ticket.id} in status "planning" or "in-progress" (current status: "${ticket.status}").`,
      };
    }
    if (action === 'report' && ticket.status !== 'in-progress') {
      return {
        allowed: false,
        reason: `A worker can only write the Report of ${ticket.id} in status "in-progress" (current status: "${ticket.status}").`,
      };
    }
  }
  return { allowed: true };
}

export type TransitionEvaluation =
  | { allowed: true; spec: TransitionSpec }
  | { allowed: false; reason: string; spec?: TransitionSpec };

export interface TransitionEvaluationOptions {
  /** Map of backlog tickets to check dependencies in `ready`/`planning`. */
  ticketsById?: ReadonlyMap<TicketId, TicketFrontmatter>;
  /** Reason given for the transition (if evaluated before running it). */
  reason?: string;
  /** PR number given or already present on the ticket. */
  pr?: number | null;
  /** Whether to skip checks of parameters not yet introduced (e.g. a plugin modal). */
  ignoreInputRequirements?: boolean;
}

/**
 * Evaluates whether `actor` can move `ticket` to status `to`, returning the exact reason if rejected.
 */
export function evaluateTransition(
  ticket: TicketFrontmatter,
  to: TicketStatus,
  actor: ActorContext,
  options: TransitionEvaluationOptions = {},
): TransitionEvaluation {
  if (ticket.status === to) {
    return {
      allowed: false,
      reason: `Ticket ${ticket.id} is already in status "${to}".`,
    };
  }

  const spec = findTransitionSpec(ticket.status, to);
  if (!spec) {
    return {
      allowed: false,
      reason: `Transition not allowed by the state machine: "${ticket.status}" → "${to}".`,
    };
  }

  if (!spec.allowedRoles.includes(actor.role)) {
    return {
      allowed: false,
      spec,
      reason: `Role "${actor.role}" (${actor.actor}) cannot move a ticket from "${ticket.status}" to "${to}". Allowed roles: ${spec.allowedRoles.join(', ')}.`,
    };
  }

  if (actor.role === 'worker' && !isTicketOwnedByActor(ticket, actor)) {
    return {
      allowed: false,
      spec,
      reason: `Worker "${actor.actor}" can only move its own assigned ticket (${ticket.id} is not assigned to its session or dispatch).`,
    };
  }

  if (spec.allowedSizes && !spec.allowedSizes.includes(ticket.size)) {
    return {
      allowed: false,
      spec,
      reason: `Tickets of size "${ticket.size}" cannot move from "${ticket.status}" to "${to}" (allowed sizes: ${spec.allowedSizes.join(', ')}).`,
    };
  }

  if (spec.requiresDepsDone && options.ticketsById) {
    const pendingDeps: string[] = [];
    for (const depId of ticket.deps) {
      const dep = options.ticketsById.get(depId);
      if (!dep) {
        pendingDeps.push(`${depId} (does not exist)`);
      } else if (dep.status !== 'done') {
        pendingDeps.push(`${depId} (${dep.status})`);
      }
    }
    if (pendingDeps.length > 0) {
      return {
        allowed: false,
        spec,
        reason: `Cannot move ${ticket.id} to "${to}" because it has unfinished dependencies: ${pendingDeps.join(', ')}.`,
      };
    }
  }

  if (!options.ignoreInputRequirements) {
    if (spec.requiresReason && (!options.reason || options.reason.trim().length === 0)) {
      return {
        allowed: false,
        spec,
        reason: `The transition "${ticket.status}" → "${to}" requires a reason (--reason).`,
      };
    }
    const effectivePr = options.pr ?? ticket.pr;
    if (spec.requiresPr && (!effectivePr || effectivePr <= 0)) {
      return {
        allowed: false,
        spec,
        reason: `The transition "${ticket.status}" → "${to}" requires a valid PR number (--pr).`,
      };
    }
  }

  return { allowed: true, spec };
}

export interface AllowedTransitionOption {
  readonly to: TicketStatus;
  readonly allowed: boolean;
  readonly reason?: string;
  readonly spec: TransitionSpec;
}

/**
 * Query meant for the Kanban panel: returns all possible transitions
 * from the current ticket status, saying which this actor can do and why the others are disabled.
 * are disabled.
 */
export function getAllowedTransitions(
  ticket: TicketFrontmatter,
  actor: ActorContext,
  ticketsById?: ReadonlyMap<TicketId, TicketFrontmatter>,
): readonly AllowedTransitionOption[] {
  return getOutgoingTransitions(ticket.status).map((spec) => {
    const result = evaluateTransition(ticket, spec.to, actor, {
      ticketsById,
      ignoreInputRequirements: true,
    });
    if (result.allowed) {
      return { to: spec.to, allowed: true, spec };
    }
    return { to: spec.to, allowed: false, reason: result.reason, spec };
  });
}
