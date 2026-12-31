import type { TicketArea, TicketPriority, TicketRole, TicketType } from '@loomwork/core';
import { toggleMarkdownChecklistItem } from '../domain/index.ts';
import type { PanelUiState } from '../protocol/index.ts';
import {
  findTicketCard,
  parseConvertProposalPayload,
  parseTicketFormPayload,
  type PanelAppState,
} from '../state/index.ts';

export interface DrawerEventDeps {
  render: () => void;
  executeMutation: (
    method: string,
    payload: unknown,
    options?: { closeModal?: boolean; clearCommentDraft?: boolean },
  ) => Promise<boolean | void>;
  syncUiState: (patch: PanelUiState) => Promise<void>;
}

export function bindChangeAndSubmitEvents(
  root: HTMLElement,
  state: PanelAppState,
  deps: DrawerEventDeps,
): () => void {
  const { render, executeMutation, syncUiState } = deps;

  const onChange = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target) {
      return;
    }
    if (target instanceof HTMLSelectElement) {
      if (target.id === 'filter-role') {
        state.filters.role = target.value as 'all' | TicketRole;
      } else if (target.id === 'filter-area') {
        state.filters.area = target.value as 'all' | TicketArea;
      } else if (target.id === 'filter-type') {
        state.filters.type = target.value as 'all' | TicketType;
      } else if (target.id === 'filter-priority') {
        state.filters.priority = target.value as 'all' | TicketPriority;
      }
      void syncUiState({ filters: state.filters });
      render();
      return;
    }

    if (
      target instanceof HTMLInputElement &&
      target.type === 'checkbox' &&
      target.dataset.checklistIndex !== undefined &&
      target.closest('[data-spec-markdown]') &&
      state.selectedTicketId
    ) {
      const card = findTicketCard(state, state.selectedTicketId);
      const idx = Number(target.dataset.checklistIndex);
      if (card && Number.isInteger(idx)) {
        const currentSpec = card.sections?.spec ?? card.body;
        const nextSpec = toggleMarkdownChecklistItem(currentSpec, idx);
        void executeMutation('backlog.edit', { id: card.frontmatter.id, spec: nextSpec });
      }
    }
  };

  const onSubmit = (event: Event) => {
    const form = event.target as HTMLFormElement | null;
    if (!form) {
      return;
    }
    event.preventDefault();

    if (form.id === 'comment-form' && state.selectedTicketId) {
      const input = form.querySelector<HTMLInputElement>('#comment-input');
      const text = input?.value.trim() ?? '';
      if (text.length > 0) {
        void executeMutation(
          'backlog.comment',
          { id: state.selectedTicketId, text },
          { clearCommentDraft: true },
        );
      }
      return;
    }

    if (form.id === 'modal-transition-form' && state.modal.kind === 'transition') {
      const data = new FormData(form);
      const reason = String(data.get('reason') ?? '').trim();
      const prRaw = String(data.get('pr') ?? '').trim();
      const branchRaw = String(data.get('branch') ?? '').trim();
      const prNum = prRaw ? Number(prRaw) : undefined;
      void executeMutation(
        'backlog.move',
        {
          id: state.modal.ticketId,
          to: state.modal.to,
          reason: reason || undefined,
          pr: prNum,
          branch: branchRaw || undefined,
        },
        { closeModal: true },
      );
      return;
    }

    if (form.id === 'modal-ticket-form') {
      const payload = parseTicketFormPayload(form, state.snapshot?.config ?? null);
      const method = form.dataset.mode === 'edit' ? 'backlog.edit' : 'backlog.create';
      void executeMutation(method, payload, { closeModal: true });
      return;
    }

    if (form.id === 'modal-convert-form') {
      const payload = parseConvertProposalPayload(form, state.snapshot?.config ?? null);
      void executeMutation('backlog.convertProposal', payload, { closeModal: true });
    }
  };

  root.addEventListener('change', onChange);
  root.addEventListener('submit', onSubmit);

  return () => {
    root.removeEventListener('change', onChange);
    root.removeEventListener('submit', onSubmit);
  };
}
