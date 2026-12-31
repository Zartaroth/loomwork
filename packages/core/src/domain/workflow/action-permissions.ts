import type { ActorRole, HistoryAction } from '../shared/index.ts';

/**
 * Actions of the declarative role matrix (§4.4).
 */
export type BacklogAction =
  | 'create'
  | 'propose'
  | 'approve'
  | 'reject'
  | 'edit'
  | 'assign'
  | 'start'
  | 'plan-submit'
  | 'plan-approve'
  | 'plan-reject'
  | 'block'
  | 'unblock'
  | 'review'
  | 'request-changes'
  | 'complete'
  | 'discard'
  | 'reopen'
  | 'unassign'
  | 'comment'
  | 'plan'
  | 'task'
  | 'log'
  | 'report'
  | 'test'
  | 'red'
  | 'verify'
  | 'unlock-test'
  | 'epic'
  | 'ticket-epic'
  | 'config-set'
  | 'migrate'
  | 'roster';

/**
 * Declarative permission rule for an action.
 */
export interface ActionPermissionSpec {
  readonly action: BacklogAction;
  readonly allowedRoles: readonly ActorRole[];
  readonly workerRequiresOwnTicket: boolean;
  readonly description: string;
}

/**
 * Declarative permission matrix per action (§4.4).
 */
export const ACTION_PERMISSIONS: Readonly<Record<BacklogAction, ActionPermissionSpec>> = {
  create: {
    action: 'create',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Create a ticket in status backlog',
  },
  propose: {
    action: 'propose',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Propose a new ticket with a parent (worker: only its own ticket)',
  },
  approve: {
    action: 'approve',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Approve a proposal (proposed → backlog)',
  },
  reject: {
    action: 'reject',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Reject a proposal (proposed → discarded)',
  },
  edit: {
    action: 'edit',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Edit spec, fields, priority or dependencies',
  },
  assign: {
    action: 'assign',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Assign role/worktree and Orca dispatch',
  },
  start: {
    action: 'start',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Iniciar un ticket (ready → planning)',
  },
  'plan-submit': {
    action: 'plan-submit',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Submit plan (planning → plan-review for L/XL or → in-progress for S/M)',
  },
  'plan-approve': {
    action: 'plan-approve',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Aprobar plan (plan-review → in-progress)',
  },
  'plan-reject': {
    action: 'plan-reject',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Reject plan with a reason (plan-review → planning)',
  },
  block: {
    action: 'block',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Block a ticket with a reason (in-progress → blocked)',
  },
  unblock: {
    action: 'unblock',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Desbloquear un ticket (blocked → in-progress)',
  },
  review: {
    action: 'review',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Send a ticket to review with a PR (in-progress → in-review)',
  },
  'request-changes': {
    action: 'request-changes',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Request changes in review (in-review → in-progress)',
  },
  complete: {
    action: 'complete',
    allowedRoles: ['owner', 'system'],
    workerRequiresOwnTicket: false,
    description: 'Mark a ticket as done (in-review/in-progress → done)',
  },
  discard: {
    action: 'discard',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Discard a ticket with a reason (→ discarded)',
  },
  reopen: {
    action: 'reopen',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Reopen a discarded ticket with a reason (discarded → backlog)',
  },
  unassign: {
    action: 'unassign',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Return to ready with a reason and clear the assignment',
  },
  comment: {
    action: 'comment',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Log alias: add an entry to the ticket Log',
  },
  plan: {
    action: 'plan',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Write or replace the ticket Plan',
  },
  task: {
    action: 'task',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Check or uncheck a task of the Plan',
  },
  log: {
    action: 'log',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Add an entry to the ticket Log',
  },
  report: {
    action: 'report',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Write or replace the free part of the ticket Report',
  },
  test: {
    action: 'test',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Run the affected tests of the ticket with compact output',
  },
  red: {
    action: 'red',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Record the red commit and the contract tests of the ticket',
  },
  verify: {
    action: 'verify',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Verify the lock of the contract tests against the red commit',
  },
  'unlock-test': {
    action: 'unlock-test',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Unlock a contract test with a reason (Orchestrator/Owner only)',
  },
  epic: {
    action: 'epic',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Manage epics (create, edit, list, show, close, discard, reopen)',
  },
  'ticket-epic': {
    action: 'ticket-epic',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Assign or change the epic of a ticket (--epic)',
  },
  'config-set': {
    action: 'config-set',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Change a configuration key in loomwork.yaml',
  },
  roster: {
    action: 'roster',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Read or change the roster: who does each role (roster show, set, fallback)',
  },
  migrate: {
    action: 'migrate',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Apply backlog migrations (upgrade, migrate): they rewrite the whole backlog',
  },
};

export type NonTransitionHistoryAction =
  'edit' | 'assign' | 'plan' | 'task' | 'log' | 'report' | 'red' | 'verify' | 'unlock-test';

const NON_TRANSITION_ACTIONS: ReadonlySet<string> = new Set<NonTransitionHistoryAction>([
  'edit',
  'assign',
  'plan',
  'task',
  'log',
  'report',
  'red',
  'verify',
  'unlock-test',
]);

export function isNonTransitionHistoryAction(
  action: HistoryAction,
): action is NonTransitionHistoryAction {
  return NON_TRANSITION_ACTIONS.has(action);
}
