import type { TicketId } from '@loomwork/core';
import { en, es } from '../i18n/index.ts';
import type { ActiveModal, PanelAppState } from '../state/index.ts';

export interface CapturedFormDraft {
  modalKey: string;
  selectedTicketId: TicketId | null;
  commentText: string | null;
  transitionForm?: {
    reason: string;
    pr: string;
    branch: string;
  };
  ticketForm?: {
    title: string;
    type: string;
    phase: string;
    role: string;
    size: string;
    priority: string;
    branch: string;
    areas: string[];
    deps: string;
    body: string;
  };
  convertForm?: {
    parent: string;
    type: string;
    phase: string;
    role: string;
    size: string;
    priority: string;
    areas: string[];
    markReady: boolean;
  };
  focus?: {
    selector: string;
    selectionStart: number | null;
    selectionEnd: number | null;
  };
}

export function getModalIdentityKey(modal: ActiveModal): string {
  if (modal.kind === 'none') return 'none';
  if (modal.kind === 'create') return 'create';
  if (modal.kind === 'edit') return `edit:${modal.ticketId}`;
  if (modal.kind === 'convert-proposal') return `convert:${modal.ticketId}`;
  return `transition:${modal.ticketId}:${modal.from}:${modal.to}`;
}

function readFieldValue(form: HTMLFormElement, name: string): string {
  const el = form.elements.namedItem(name);
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  ) {
    return el.value;
  }
  return '';
}

function writeFieldValue(form: HTMLFormElement, name: string, value: string): void {
  const el = form.elements.namedItem(name);
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  ) {
    el.value = value;
  }
}

function readCheckedValues(form: HTMLFormElement, name: string): string[] {
  return [...form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)]
    .filter((input) => input.checked)
    .map((input) => input.value);
}

function writeCheckedValues(form: HTMLFormElement, name: string, values: readonly string[]): void {
  const set = new Set(values);
  for (const input of form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)) {
    input.checked = set.has(input.value);
  }
}

function captureFocus(root: HTMLElement): CapturedFormDraft['focus'] {
  if (typeof document === 'undefined') {
    return undefined;
  }
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !root.contains(active)) {
    return undefined;
  }
  let selector = '';
  if (active.id) {
    selector = `#${active.id}`;
  } else {
    const form = active.closest('form');
    const name = active.getAttribute('name');
    if (form?.id && name) {
      selector = `#${form.id} [name="${name}"]`;
    }
  }
  if (!selector) {
    return undefined;
  }
  const isTextInput = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
  return {
    selector,
    selectionStart: isTextInput ? active.selectionStart : null,
    selectionEnd: isTextInput ? active.selectionEnd : null,
  };
}

/**
 * Captures unsent draft values from open drawer/modal inputs before `root.innerHTML` redraws.
 */
export function captureFormDraft(
  root: HTMLElement,
  state: PanelAppState,
  prevModalKey: string,
  prevSelectedTicketId: TicketId | null,
): CapturedFormDraft {
  const modalKey = getModalIdentityKey(state.modal);
  const commentInput = root.querySelector<HTMLInputElement>('#comment-input');
  const commentText =
    commentInput && prevSelectedTicketId !== null && state.selectedTicketId === prevSelectedTicketId
      ? commentInput.value
      : null;

  const draft: CapturedFormDraft = {
    modalKey,
    selectedTicketId: state.selectedTicketId,
    commentText,
    focus: captureFocus(root),
  };

  if (modalKey !== prevModalKey) {
    return draft;
  }

  const transitionForm = root.querySelector<HTMLFormElement>('#modal-transition-form');
  if (transitionForm && state.modal.kind === 'transition') {
    draft.transitionForm = {
      reason: readFieldValue(transitionForm, 'reason'),
      pr: readFieldValue(transitionForm, 'pr'),
      branch: readFieldValue(transitionForm, 'branch'),
    };
  }

  const ticketForm = root.querySelector<HTMLFormElement>('#modal-ticket-form');
  if (ticketForm && (state.modal.kind === 'create' || state.modal.kind === 'edit')) {
    draft.ticketForm = {
      title: readFieldValue(ticketForm, 'title'),
      type: readFieldValue(ticketForm, 'type'),
      phase: readFieldValue(ticketForm, 'phase'),
      role: readFieldValue(ticketForm, 'role'),
      size: readFieldValue(ticketForm, 'size'),
      priority: readFieldValue(ticketForm, 'priority'),
      branch: readFieldValue(ticketForm, 'branch'),
      areas: readCheckedValues(ticketForm, 'area'),
      deps: readFieldValue(ticketForm, 'deps'),
      body: readFieldValue(ticketForm, 'body'),
    };
  }

  const convertForm = root.querySelector<HTMLFormElement>('#modal-convert-form');
  if (convertForm && state.modal.kind === 'convert-proposal') {
    const markReadyEl = convertForm.elements.namedItem('markReady');
    draft.convertForm = {
      parent: readFieldValue(convertForm, 'parent'),
      type: readFieldValue(convertForm, 'type'),
      phase: readFieldValue(convertForm, 'phase'),
      role: readFieldValue(convertForm, 'role'),
      size: readFieldValue(convertForm, 'size'),
      priority: readFieldValue(convertForm, 'priority'),
      areas: readCheckedValues(convertForm, 'area'),
      markReady: markReadyEl instanceof HTMLInputElement ? markReadyEl.checked : false,
    };
  }

  return draft;
}

/**
 * Restores unsent draft values and active focus after `root.innerHTML` redraws.
 */
export function restoreFormDraft(
  root: HTMLElement,
  state: PanelAppState,
  draft: CapturedFormDraft,
): void {
  if (draft.commentText !== null && draft.commentText.length > 0) {
    const commentInput = root.querySelector<HTMLInputElement>('#comment-input');
    if (commentInput) {
      commentInput.value = draft.commentText;
    }
  }

  if (draft.transitionForm) {
    const form = root.querySelector<HTMLFormElement>('#modal-transition-form');
    if (form) {
      writeFieldValue(form, 'reason', draft.transitionForm.reason);
      writeFieldValue(form, 'pr', draft.transitionForm.pr);
      writeFieldValue(form, 'branch', draft.transitionForm.branch);
    }
  }

  if (draft.ticketForm) {
    const form = root.querySelector<HTMLFormElement>('#modal-ticket-form');
    if (form) {
      writeFieldValue(form, 'title', draft.ticketForm.title);
      writeFieldValue(form, 'type', draft.ticketForm.type);
      writeFieldValue(form, 'phase', draft.ticketForm.phase);
      writeFieldValue(form, 'role', draft.ticketForm.role);
      writeFieldValue(form, 'size', draft.ticketForm.size);
      writeFieldValue(form, 'priority', draft.ticketForm.priority);
      writeFieldValue(form, 'branch', draft.ticketForm.branch);
      writeCheckedValues(form, 'area', draft.ticketForm.areas);
      writeFieldValue(form, 'deps', draft.ticketForm.deps);

      const isDefaultTemplate =
        state.modal.kind === 'create' &&
        (draft.ticketForm.body === en.modals.defaultSpecTemplate ||
          draft.ticketForm.body === es.modals.defaultSpecTemplate);
      if (!isDefaultTemplate) {
        writeFieldValue(form, 'body', draft.ticketForm.body);
      }
    }
  }

  if (draft.convertForm) {
    const form = root.querySelector<HTMLFormElement>('#modal-convert-form');
    if (form) {
      writeFieldValue(form, 'parent', draft.convertForm.parent);
      writeFieldValue(form, 'type', draft.convertForm.type);
      writeFieldValue(form, 'phase', draft.convertForm.phase);
      writeFieldValue(form, 'role', draft.convertForm.role);
      writeFieldValue(form, 'size', draft.convertForm.size);
      writeFieldValue(form, 'priority', draft.convertForm.priority);
      writeCheckedValues(form, 'area', draft.convertForm.areas);
      const markReadyEl = form.elements.namedItem('markReady');
      if (markReadyEl instanceof HTMLInputElement) {
        markReadyEl.checked = draft.convertForm.markReady;
      }
    }
  }

  if (draft.focus) {
    const target = root.querySelector<HTMLElement>(draft.focus.selector);
    if (target) {
      target.focus();
      if (
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
        draft.focus.selectionStart !== null &&
        draft.focus.selectionEnd !== null
      ) {
        try {
          target.setSelectionRange(draft.focus.selectionStart, draft.focus.selectionEnd);
        } catch {
          // Input types such as number do not support setSelectionRange
        }
      }
    }
  }
}
