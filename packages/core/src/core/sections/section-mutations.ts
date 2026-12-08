import {
  BacklogError,
  VERIFY_OWNED_REPORT_SUBSECTIONS,
  appendLogEntry,
  canActorPerformAction,
  extractReportSubsection,
  parsePlanTasks,
  serializeTicketSections,
  setPlanTaskState,
  unwrapLeadingSectionHeading,
  upsertReportSubsection,
  type ActorContext,
  type Ticket,
  type TicketId,
  type TicketSections,
} from '../../domain/index.ts';
import {
  saveAndCommitTicketOp,
  type MutationResult,
  type ServiceRuntime,
} from '../shared/index.ts';

export function executeSectionUpdate(
  rt: ServiceRuntime,
  owner: string,
  id: TicketId,
  mutate: (ticket: Ticket, actor: ActorContext, ts: string) => Ticket,
  verb: string,
): Promise<MutationResult> {
  return rt.mutateTicket(owner, id, (ticket, { backlogDir, actor, timestamp }) =>
    saveAndCommitTicketOp(
      backlogDir,
      mutate(ticket, actor, timestamp),
      `${id} ${verb} [${actor.actor}]`,
      rt.commitFn,
    ),
  );
}

export function applyPlanToTicket(
  ticket: Ticket,
  content: string,
  actor: ActorContext,
  timestamp: string,
): Ticket {
  const perm = canActorPerformAction('plan', actor, ticket.frontmatter);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }
  const nextPlan = unwrapLeadingSectionHeading(content, 'plan');
  const parsed = parsePlanTasks(nextPlan);
  if (parsed.errors.length > 0) {
    throw new BacklogError('VALIDATION_ERROR', parsed.errors.join(' '));
  }
  const sections: TicketSections = { ...ticket.sections, plan: nextPlan };
  return {
    frontmatter: {
      ...ticket.frontmatter,
      history: [...ticket.frontmatter.history, { at: timestamp, by: actor.actor, action: 'plan' }],
    },
    sections,
    body: serializeTicketSections(sections),
  };
}

export function applyTaskToTicket(
  ticket: Ticket,
  taskId: string,
  done: boolean,
  actor: ActorContext,
  timestamp: string,
): Ticket {
  const perm = canActorPerformAction('task', actor, ticket.frontmatter);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }
  const nextPlan = setPlanTaskState(ticket.sections.plan, taskId, done);
  const sections: TicketSections = { ...ticket.sections, plan: nextPlan };
  return {
    frontmatter: {
      ...ticket.frontmatter,
      history: [...ticket.frontmatter.history, { at: timestamp, by: actor.actor, action: 'task' }],
    },
    sections,
    body: serializeTicketSections(sections),
  };
}

export function applyLogToTicket(
  ticket: Ticket,
  text: string,
  actor: ActorContext,
  timestamp: string,
): Ticket {
  const perm = canActorPerformAction('log', actor, ticket.frontmatter);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }
  const nextLog = appendLogEntry(ticket.sections.log, timestamp, actor.actor, text);
  const sections: TicketSections = { ...ticket.sections, log: nextLog };
  return {
    frontmatter: {
      ...ticket.frontmatter,
      history: [...ticket.frontmatter.history, { at: timestamp, by: actor.actor, action: 'log' }],
    },
    sections,
    body: serializeTicketSections(sections),
  };
}

export function applyReportToTicket(
  ticket: Ticket,
  content: string,
  actor: ActorContext,
  timestamp: string,
): Ticket {
  const perm = canActorPerformAction('report', actor, ticket.frontmatter);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }
  let nextReport = unwrapLeadingSectionHeading(content, 'report');
  for (const heading of VERIFY_OWNED_REPORT_SUBSECTIONS) {
    const ownedBlock = extractReportSubsection(ticket.sections.report, heading);
    if (ownedBlock !== null) {
      nextReport = upsertReportSubsection(nextReport, heading, ownedBlock);
    }
  }
  const sections: TicketSections = { ...ticket.sections, report: nextReport };
  return {
    frontmatter: {
      ...ticket.frontmatter,
      history: [
        ...ticket.frontmatter.history,
        { at: timestamp, by: actor.actor, action: 'report' },
      ],
    },
    sections,
    body: serializeTicketSections(sections),
  };
}

export function applyCommentToTicket(
  ticket: Ticket,
  text: string,
  actor: ActorContext,
  timestamp: string,
): Ticket {
  return applyLogToTicket(ticket, text, actor, timestamp);
}
