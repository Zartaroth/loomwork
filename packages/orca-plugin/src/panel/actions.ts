import type {
  BacklogConfig,
  ProposeType,
  TicketArea,
  TicketId,
  TicketPhase,
  TicketPriority,
  TicketRole,
  TicketSize,
  TicketStatus,
  TicketType,
} from '../../vendor/backlog-core.d.mts';
import type {
  ConvertProposalPayload,
  CreateTicketPayload,
  EditTicketPayload,
} from '../protocol.ts';
import type { PanelAppState } from './state.ts';
import { findTicketCard } from './state.ts';
import { getPanelStrings } from './i18n/index.ts';

export function parsePhaseInput(raw: string): TicketPhase {
  if (raw === 'null' || raw === '') {
    return null;
  }
  const num = Number(raw);
  if (num >= 0 && Number.isInteger(num)) {
    return num;
  }
  return null;
}

/** Regex of backlog ids: with their configured prefix, or the generic form without config. */
function ticketIdRegex(config: BacklogConfig | null): RegExp {
  return new RegExp(`^${config?.project.ticketPrefix ?? '[A-Z][A-Z0-9]{1,9}'}-\\d{4,}$`);
}

export function parseDepsInput(raw: string, config: BacklogConfig | null): TicketId[] {
  const idRegex = ticketIdRegex(config);
  return raw
    .split(/[\s,]+/)
    .map((item) => item.trim().toUpperCase())
    .filter((item): item is TicketId => idRegex.test(item));
}

export function parseTicketFormPayload(
  form: HTMLFormElement,
  config: BacklogConfig | null,
): CreateTicketPayload | EditTicketPayload {
  const data = new FormData(form);
  const mode = form.dataset.mode === 'edit' ? 'edit' : 'create';
  const areas = data.getAll('area').map(String) as TicketArea[];
  const branchRaw = String(data.get('branch') ?? '').trim();

  const specText = String(data.get('body') ?? '');
  const base = {
    title: String(data.get('title') ?? '').trim(),
    type: String(data.get('type') ?? 'feature') as TicketType,
    phase: parsePhaseInput(String(data.get('phase') ?? '0')),
    area: areas,
    role: String(data.get('role') ?? 'builder') as TicketRole,
    size: String(data.get('size') ?? 'M') as TicketSize,
    priority: String(data.get('priority') ?? 'media') as TicketPriority,
    deps: parseDepsInput(String(data.get('deps') ?? ''), config),
    branch: branchRaw.length > 0 ? branchRaw : null,
    spec: specText,
    body: specText,
  };

  if (mode === 'edit') {
    return {
      ...base,
      id: form.dataset.ticketId as TicketId,
    };
  }
  return base;
}

export function parseConvertProposalPayload(
  form: HTMLFormElement,
  config: BacklogConfig | null,
): ConvertProposalPayload {
  const data = new FormData(form);
  const areas = data.getAll('area').map(String) as TicketArea[];
  const parentRaw = String(data.get('parent') ?? '')
    .trim()
    .toUpperCase();

  return {
    id: form.dataset.ticketId as TicketId,
    parent: ticketIdRegex(config).test(parentRaw) ? (parentRaw as TicketId) : null,
    type: String(data.get('type') ?? 'feature') as ProposeType,
    phase: parsePhaseInput(String(data.get('phase') ?? '0')),
    area: areas,
    role: String(data.get('role') ?? 'builder') as TicketRole,
    size: String(data.get('size') ?? 'M') as TicketSize,
    priority: String(data.get('priority') ?? 'media') as TicketPriority,
    markReady: data.get('markReady') === 'on',
  };
}

export function applyDragStylesOnDom(root: HTMLElement, state: PanelAppState): void {
  const draggedCard = findTicketCard(state, state.draggingTicketId);
  if (!draggedCard) {
    return;
  }
  const t = getPanelStrings(state.snapshot?.language);
  const cols = root.querySelectorAll<HTMLElement>('[data-status-col]');
  for (const col of cols) {
    const status = col.dataset.statusCol as TicketStatus | undefined;
    if (!status) {
      continue;
    }
    const existingHint = col.querySelector('.drop-hint');
    existingHint?.remove();
    col.classList.remove('drop-origin', 'drop-allowed', 'drop-disabled', 'is-over');

    if (draggedCard.frontmatter.status === status) {
      col.classList.add('drop-origin');
      continue;
    }

    const match = draggedCard.allowedTransitions.find((item) => item.to === status);
    const allowed = Boolean(match?.allowed);
    const reason = match
      ? (match.reason ?? match.spec.description)
      : `${t.drag.transitionNotAllowedPrefix} "${draggedCard.frontmatter.status}" → "${status}".`;

    const hintEl = document.createElement('div');
    if (allowed) {
      col.classList.add('drop-allowed');
      hintEl.className = 'drop-hint drop-hint-ok';
      hintEl.textContent = match?.spec.requiresReason
        ? t.drag.dropAskReason
        : match?.spec.requiresPr
          ? t.drag.dropAskPr
          : t.drag.dropHere;
    } else {
      col.classList.add('drop-disabled');
      hintEl.className = 'drop-hint drop-hint-no';
      hintEl.textContent = reason;
      hintEl.title = reason;
    }

    const header = col.querySelector('.col-header');
    if (header && header.parentElement === col) {
      header.insertAdjacentElement('afterend', hintEl);
    } else if (!col.classList.contains('is-collapsed')) {
      col.prepend(hintEl);
    }
  }
}

export function clearDragStylesOnDom(root: HTMLElement): void {
  const cols = root.querySelectorAll<HTMLElement>('[data-status-col]');
  for (const col of cols) {
    col.classList.remove('drop-origin', 'drop-allowed', 'drop-disabled', 'is-over');
    col.querySelector('.drop-hint')?.remove();
  }
  const draggingCards = root.querySelectorAll<HTMLElement>('.kanban-card.is-dragging');
  for (const card of draggingCards) {
    card.classList.remove('is-dragging');
  }
}
