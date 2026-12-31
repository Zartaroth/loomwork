import type { PhaseConfig, SupportedStatusLanguage, TicketPhase } from '@loomwork/core';
import {
  getConfiguredPanelRoles,
  PANEL_PROPOSE_TYPES,
  PANEL_TICKET_PRIORITIES,
  PANEL_TICKET_SIZES,
  PANEL_TICKET_TYPES,
} from '../domain/index.ts';
import { escapeHtmlText, formatRoleLabel, formatRoleTooltip, getColumnLabel } from './icons.ts';
import { getPanelStrings } from '../i18n/index.ts';
import { findTicketCard, resolveStateLanguage, type PanelAppState } from '../state/index.ts';

function renderPhaseOptions(
  selected: TicketPhase,
  phases: readonly PhaseConfig[],
  language?: SupportedStatusLanguage | null,
): string {
  const t = getPanelStrings(language);
  const opts = [
    `<option value="null"${selected === null ? ' selected' : ''}>${escapeHtmlText(t.common.noPhase)}</option>`,
  ];
  for (const phase of phases) {
    opts.push(
      `<option value="${phase.id}"${selected === phase.id ? ' selected' : ''}>${escapeHtmlText(t.common.phase)} ${phase.id} · ${escapeHtmlText(phase.name)}</option>`,
    );
  }
  return opts.join('');
}

function renderAreaCheckboxes(selected: readonly string[], areas: readonly string[]): string {
  return areas
    .map(
      (area) => `
    <label class="area-check">
      <input type="checkbox" name="area" value="${area}"${selected.includes(area) ? ' checked' : ''} />
      <span>${area}</span>
    </label>`,
    )
    .join('');
}

export function renderModalHtml(state: PanelAppState): string {
  const modal = state.modal;
  if (modal.kind === 'none') {
    return '';
  }
  const language = resolveStateLanguage(state);
  const t = getPanelStrings(language);
  const phases = state.snapshot?.config?.phases ?? [];
  const areas = state.snapshot?.config?.fields.areas ?? [];
  const roles = getConfiguredPanelRoles(state.snapshot?.config);
  const defaultRole = roles.includes('builder') ? 'builder' : (roles[0] ?? 'orchestrator');
  const prefix = state.snapshot?.config?.project.ticketPrefix ?? 'ID';

  if (modal.kind === 'transition') {
    return `
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card" role="dialog" aria-label="${escapeHtmlText(t.modals.confirmTransitionAria)}">
          <div class="modal-header">
            <h3>${escapeHtmlText(modal.ticketId)}: ${escapeHtmlText(getColumnLabel(modal.from, state.snapshot?.config, language))} → ${escapeHtmlText(getColumnLabel(modal.to, state.snapshot?.config, language))}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1" aria-label="${escapeHtmlText(t.common.closeModalAria)}">×</button>
          </div>
          <form id="modal-transition-form" class="modal-form">
            ${
              modal.requiresReason
                ? `<label class="field">
                    <span>${escapeHtmlText(t.modals.requiredReason)}</span>
                    <textarea name="reason" class="textarea" rows="3" required placeholder="${escapeHtmlText(t.modals.reasonPlaceholder)}"></textarea>
                  </label>`
                : ''
            }
            ${
              modal.requiresPr
                ? `<label class="field">
                    <span>${escapeHtmlText(t.modals.prNumber)}</span>
                    <input name="pr" type="number" min="1" class="input" required value="${modal.defaultPr ?? ''}" placeholder="${escapeHtmlText(t.modals.prPlaceholder)}" />
                  </label>
                  <label class="field">
                    <span>${escapeHtmlText(t.modals.branchOptional)}</span>
                    <input name="branch" type="text" class="input" value="${escapeHtmlText(modal.defaultBranch ?? '')}" placeholder="feature/..." />
                  </label>`
                : ''
            }
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">${escapeHtmlText(t.common.cancel)}</button>
              <button type="submit" class="btn btn-primary btn-sm">${escapeHtmlText(t.common.confirm)}</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (modal.kind === 'create' || modal.kind === 'edit') {
    const existing = modal.kind === 'edit' ? findTicketCard(state, modal.ticketId) : null;
    const fm = existing?.frontmatter;
    const defaultPhase: TicketPhase =
      fm?.phase !== undefined
        ? fm.phase
        : typeof state.filters.phase === 'number'
          ? state.filters.phase
          : (phases[0]?.id ?? null);

    return `
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card modal-lg" role="dialog" aria-label="${escapeHtmlText(modal.kind === 'create' ? t.modals.newTicketAria : `${t.modals.editPrefix} ${fm?.id ?? ''}`)}">
          <div class="modal-header">
            <h3>${escapeHtmlText(modal.kind === 'create' ? t.modals.createHeading : `${t.modals.editPrefix} ${fm?.id ?? ''}`)}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1" aria-label="${escapeHtmlText(t.common.closeModalAria)}">×</button>
          </div>
          <form id="modal-ticket-form" data-mode="${modal.kind}" data-ticket-id="${escapeHtmlText(fm?.id ?? '')}" class="modal-form">
            <label class="field">
              <span>${escapeHtmlText(t.modals.title)}</span>
              <input name="title" type="text" class="input" required value="${escapeHtmlText(fm?.title ?? '')}" placeholder="${escapeHtmlText(t.modals.titlePlaceholder)}" />
            </label>
            <div class="form-grid-3">
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldType)}</span>
                <select name="type" class="select">
                  ${PANEL_TICKET_TYPES.map((type) => `<option value="${type}"${(fm?.type ?? 'feature') === type ? ' selected' : ''}>${type}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.common.phase)}</span>
                <select name="phase" class="select">
                  ${renderPhaseOptions(defaultPhase, phases, language)}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldRole)}</span>
                <select name="role" class="select">
                  ${roles.map((r) => `<option value="${escapeHtmlText(r)}" title="${escapeHtmlText(formatRoleTooltip(r, state.snapshot?.config, language))}"${(fm?.role ?? defaultRole) === r ? ' selected' : ''}>${escapeHtmlText(formatRoleLabel(r, language))}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldSize)}</span>
                <select name="size" class="select">
                  ${PANEL_TICKET_SIZES.map((s) => `<option value="${s}"${(fm?.size ?? 'M') === s ? ' selected' : ''}>${s}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldPriority)}</span>
                <select name="priority" class="select">
                  ${PANEL_TICKET_PRIORITIES.map((p) => `<option value="${p}"${(fm?.priority ?? 'media') === p ? ' selected' : ''}>${escapeHtmlText(t.priorities[p])}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.modals.branchOptional)}</span>
                <input name="branch" type="text" class="input" value="${escapeHtmlText(fm?.branch ?? '')}" placeholder="feature/..." />
              </label>
            </div>
            <div class="field">
              <span>${escapeHtmlText(t.drawer.fieldAreas)}</span>
              <div class="area-checks">${renderAreaCheckboxes(fm?.area ?? [], areas)}</div>
            </div>
            <label class="field">
              <span>${escapeHtmlText(t.modals.depsLabel)}</span>
              <input name="deps" type="text" class="input" value="${escapeHtmlText((fm?.deps ?? []).join(', '))}" placeholder="${prefix}-0001, ${prefix}-0002" />
            </label>
            <label class="field">
              <span>${escapeHtmlText(t.modals.specLabel)}</span>
              <textarea name="body" class="textarea mono-textarea" rows="8">${escapeHtmlText(existing ? (existing.sections?.spec ?? existing.body) : t.modals.defaultSpecTemplate)}</textarea>
            </label>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">${escapeHtmlText(t.common.cancel)}</button>
              <button type="submit" class="btn btn-primary btn-sm">${escapeHtmlText(modal.kind === 'create' ? t.modals.createSubmit : t.modals.saveSubmit)}</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (modal.kind === 'convert-proposal') {
    const card = findTicketCard(state, modal.ticketId);
    if (!card) {
      return '';
    }
    const fm = card.frontmatter;
    return `
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card" role="dialog" aria-label="${escapeHtmlText(t.modals.convertAria)}">
          <div class="modal-header">
            <h3>${escapeHtmlText(`${t.modals.convertHeadingPrefix} ${fm.id} ${t.modals.convertHeadingSuffix}`)}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1" aria-label="${escapeHtmlText(t.common.closeModalAria)}">×</button>
          </div>
          <form id="modal-convert-form" data-ticket-id="${escapeHtmlText(fm.id)}" class="modal-form">
            <label class="field">
              <span>${escapeHtmlText(t.modals.parentLabel)}</span>
              <input name="parent" type="text" class="input" value="${escapeHtmlText(fm.parent ?? '')}" placeholder="${prefix}-0003" />
            </label>
            <div class="form-grid-3">
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldType)}</span>
                <select name="type" class="select">
                  ${PANEL_PROPOSE_TYPES.map((type) => `<option value="${type}"${fm.type === type ? ' selected' : ''}>${type}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.common.phase)}</span>
                <select name="phase" class="select">
                  ${renderPhaseOptions(fm.phase, phases, language)}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldRole)}</span>
                <select name="role" class="select">
                  ${roles.map((r) => `<option value="${escapeHtmlText(r)}" title="${escapeHtmlText(formatRoleTooltip(r, state.snapshot?.config, language))}"${fm.role === r ? ' selected' : ''}>${escapeHtmlText(formatRoleLabel(r, language))}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldSize)}</span>
                <select name="size" class="select">
                  ${PANEL_TICKET_SIZES.map((s) => `<option value="${s}"${fm.size === s ? ' selected' : ''}>${s}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldPriority)}</span>
                <select name="priority" class="select">
                  ${PANEL_TICKET_PRIORITIES.map((p) => `<option value="${p}"${fm.priority === p ? ' selected' : ''}>${escapeHtmlText(t.priorities[p])}</option>`).join('')}
                </select>
              </label>
            </div>
            <div class="field">
              <span>${escapeHtmlText(t.drawer.fieldAreas)}</span>
              <div class="area-checks">${renderAreaCheckboxes(fm.area, areas)}</div>
            </div>
            <label class="area-check">
              <input type="checkbox" name="markReady" />
              <span>${escapeHtmlText(t.modals.markReadyPrefix)} <strong>${escapeHtmlText(getColumnLabel('ready', state.snapshot?.config, language))}</strong> ${escapeHtmlText(t.modals.markReadySuffix)}</span>
            </label>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">${escapeHtmlText(t.common.cancel)}</button>
              <button type="submit" class="btn btn-primary btn-sm">${escapeHtmlText(t.modals.convertSubmit)}</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  return '';
}
