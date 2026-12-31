import type { TicketId, TicketStatus } from '@loomwork/core';
import { findTicketCard, resolveStateLanguage, type PanelAppState } from '../state/index.ts';
import { getColumnDropEvaluation } from '../views/index.ts';

/**
 * Builds the handler of a card dropped on a column: a refused move shows its reason, a move that
 * needs a reason or a PR opens a modal, any other goes straight to the host.
 */
export function createTransitionTrigger(
  state: PanelAppState,
  render: () => void,
  executeMutation: (method: string, payload: unknown) => Promise<boolean>,
): (ticketId: TicketId, to: TicketStatus) => void {
  return function triggerTransition(ticketId: TicketId, to: TicketStatus): void {
    const card = findTicketCard(state, ticketId);
    if (!card) {
      return;
    }
    const evalRes = getColumnDropEvaluation(card, to, resolveStateLanguage(state));
    if (!evalRes.allowed) {
      state.rejectedDrag = {
        ticketId,
        from: card.frontmatter.status,
        to,
        reason: evalRes.reason,
      };
      render();
      return;
    }

    if (evalRes.spec?.requiresReason || evalRes.spec?.requiresPr) {
      state.modal = {
        kind: 'transition',
        ticketId,
        from: card.frontmatter.status,
        to,
        requiresReason: evalRes.spec.requiresReason,
        requiresPr: evalRes.spec.requiresPr,
        defaultPr: card.frontmatter.pr,
        defaultBranch: card.frontmatter.branch,
      };
      render();
      return;
    }

    void executeMutation('backlog.move', { id: ticketId, to });
  };
}
