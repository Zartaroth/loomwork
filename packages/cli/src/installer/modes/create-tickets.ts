import type { TicketId } from '@loomwork/core';
import type { DetectEnv } from '../detect/index.ts';
import type { WriteReport } from '../write/index.ts';
import { buildFirstTicket } from './first-ticket.ts';
import { importIssues, listOpenIssues } from './import/index.ts';
import { isDraftDocument } from './new/index.ts';
import type { ModeId, Survey, TicketsPort, TicketsReport } from './types.ts';

export interface CreateTicketsInput {
  readonly env: DetectEnv;
  readonly tickets: TicketsPort | undefined;
  readonly mode: ModeId;
  readonly written: Pick<WriteReport, 'backlog' | 'docs' | 'base'>;
  readonly survey: Survey | null;
  /** Phase id of the first phase when the Owner named phases. */
  readonly phase: number | undefined;
  readonly importRequested: boolean;
}

const NOTHING: TicketsReport = {
  first: null,
  imported: [],
  pullRequestsSkipped: 0,
  errors: [],
  importRequested: false,
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Creates the first ticket (and imports issues) after the backlog exists. Failures are reported,
 * never thrown: the files are already written. An existing backlog gets no new first ticket, so
 * running the installer again does not pile up tickets.
 */
export async function createModeTickets(input: CreateTicketsInput): Promise<TicketsReport> {
  const report = { ...NOTHING, importRequested: input.importRequested };
  if (input.tickets === undefined || input.written.backlog.alreadyInitialized) {
    return report;
  }
  let first: { id: TicketId; title: string };
  try {
    const ticket = buildFirstTicket({
      mode: input.mode,
      draftFiles: input.written.docs.created.filter(isDraftDocument),
      base: input.written.base ?? null,
      survey: input.survey,
      ...(input.phase === undefined ? {} : { phase: input.phase }),
    });
    const created = await input.tickets.create(ticket);
    first = { id: created.id, title: ticket.title };
  } catch (error) {
    return { ...report, errors: [`The first ticket was not created: ${messageOf(error)}`] };
  }
  if (!input.importRequested) {
    return { ...report, first };
  }
  const listed = await listOpenIssues(input.env);
  if (!listed.ok) {
    return {
      ...report,
      first,
      errors: [`Could not read the open issues with gh: ${listed.error}`],
    };
  }
  const outcome = await importIssues(input.tickets, first.id, listed.issues);
  return {
    ...report,
    first,
    imported: outcome.imported,
    pullRequestsSkipped: listed.pullRequests,
    errors: outcome.errors,
  };
}
