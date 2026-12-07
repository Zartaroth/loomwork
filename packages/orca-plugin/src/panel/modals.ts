import type { PhaseConfig, TicketPhase } from '../../vendor/backlog-core.d.mts';
import {
  getConfiguredPanelRoles,
  PANEL_PROPOSE_TYPES,
  PANEL_TICKET_PRIORITIES,
  PANEL_TICKET_SIZES,
  PANEL_TICKET_TYPES,
} from '../domain/constants.ts';
import {
  escapeHtmlText,
  formatRoleLabel,
  formatRoleTooltip,
  getColumnLabel,
  PRIORITY_LABELS,
} from './icons.ts';
import { findTicketCard, type PanelAppState } from './state.ts';

const DEFAULT_SPEC_TEMPLATE = `## Objetivo
Describe en 2-4 líneas qué tiene que existir o funcionar al acabar.

## Contexto que leer
- 

## Cambios
1. 

## Hecho cuando
- [ ] Lint, typecheck y pruebas en verde
- [ ] PR abierto contra develop
`;

function renderPhaseOptions(selected: TicketPhase, phases: readonly PhaseConfig[]): string {
  const opts = [`<option value="null"${selected === null ? ' selected' : ''}>Sin fase</option>`];
  for (const phase of phases) {
    opts.push(
      `<option value="${phase.id}"${selected === phase.id ? ' selected' : ''}>Fase ${phase.id} · ${escapeHtmlText(phase.name)}</option>`,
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
  const phases = state.snapshot?.config?.phases ?? [];
  const areas = state.snapshot?.config?.fields.areas ?? [];
  const roles = getConfiguredPanelRoles(state.snapshot?.config);
  const defaultRole = roles.includes('builder') ? 'builder' : (roles[0] ?? 'orchestrator');
  const prefix = state.snapshot?.config?.project.ticketPrefix ?? 'ID';

  if (modal.kind === 'transition') {
    return `
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card" role="dialog" aria-label="Confirmar transición">
          <div class="modal-header">
            <h3>${escapeHtmlText(modal.ticketId)}: ${escapeHtmlText(getColumnLabel(modal.from, state.snapshot?.config))} → ${escapeHtmlText(getColumnLabel(modal.to, state.snapshot?.config))}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1">×</button>
          </div>
          <form id="modal-transition-form" class="modal-form">
            ${
              modal.requiresReason
                ? `<label class="field">
                    <span>Motivo obligatorio</span>
                    <textarea name="reason" class="textarea" rows="3" required placeholder="Explica el motivo de esta transición…"></textarea>
                  </label>`
                : ''
            }
            ${
              modal.requiresPr
                ? `<label class="field">
                    <span>Número de PR</span>
                    <input name="pr" type="number" min="1" class="input" required value="${modal.defaultPr ?? ''}" placeholder="Ej. 26" />
                  </label>
                  <label class="field">
                    <span>Rama (opcional)</span>
                    <input name="branch" type="text" class="input" value="${escapeHtmlText(modal.defaultBranch ?? '')}" placeholder="feature/..." />
                  </label>`
                : ''
            }
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">Cancelar</button>
              <button type="submit" class="btn btn-primary btn-sm">Confirmar</button>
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
        <div class="modal-card modal-lg" role="dialog" aria-label="${modal.kind === 'create' ? 'Nuevo ticket' : `Editar ${fm?.id ?? ''}`}">
          <div class="modal-header">
            <h3>${modal.kind === 'create' ? 'Crear ticket en backlog' : `Editar ${escapeHtmlText(fm?.id ?? '')}`}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1">×</button>
          </div>
          <form id="modal-ticket-form" data-mode="${modal.kind}" data-ticket-id="${escapeHtmlText(fm?.id ?? '')}" class="modal-form">
            <label class="field">
              <span>Título</span>
              <input name="title" type="text" class="input" required value="${escapeHtmlText(fm?.title ?? '')}" placeholder="Título breve y claro del ticket" />
            </label>
            <div class="form-grid-3">
              <label class="field">
                <span>Tipo</span>
                <select name="type" class="select">
                  ${PANEL_TICKET_TYPES.map((t) => `<option value="${t}"${(fm?.type ?? 'feature') === t ? ' selected' : ''}>${t}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>Fase</span>
                <select name="phase" class="select">
                  ${renderPhaseOptions(defaultPhase, phases)}
                </select>
              </label>
              <label class="field">
                <span>Rol</span>
                <select name="role" class="select">
                  ${roles.map((r) => `<option value="${escapeHtmlText(r)}" title="${escapeHtmlText(formatRoleTooltip(r, state.snapshot?.config))}"${(fm?.role ?? defaultRole) === r ? ' selected' : ''}>${escapeHtmlText(formatRoleLabel(r))}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>Tamaño</span>
                <select name="size" class="select">
                  ${PANEL_TICKET_SIZES.map((s) => `<option value="${s}"${(fm?.size ?? 'M') === s ? ' selected' : ''}>${s}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>Prioridad</span>
                <select name="priority" class="select">
                  ${PANEL_TICKET_PRIORITIES.map((p) => `<option value="${p}"${(fm?.priority ?? 'media') === p ? ' selected' : ''}>${PRIORITY_LABELS[p]}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>Rama (opcional)</span>
                <input name="branch" type="text" class="input" value="${escapeHtmlText(fm?.branch ?? '')}" placeholder="feature/..." />
              </label>
            </div>
            <div class="field">
              <span>Áreas</span>
              <div class="area-checks">${renderAreaCheckboxes(fm?.area ?? [], areas)}</div>
            </div>
            <label class="field">
              <span>Dependencias (IDs separados por coma)</span>
              <input name="deps" type="text" class="input" value="${escapeHtmlText((fm?.deps ?? []).join(', '))}" placeholder="${prefix}-0001, ${prefix}-0002" />
            </label>
            <label class="field">
              <span>Spec (Markdown)</span>
              <textarea name="body" class="textarea mono-textarea" rows="8">${escapeHtmlText(existing ? (existing.sections?.spec ?? existing.body) : DEFAULT_SPEC_TEMPLATE)}</textarea>
            </label>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">Cancelar</button>
              <button type="submit" class="btn btn-primary btn-sm">${modal.kind === 'create' ? 'Crear ticket' : 'Guardar cambios'}</button>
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
        <div class="modal-card" role="dialog" aria-label="Convertir propuesta en subticket">
          <div class="modal-header">
            <h3>Convertir ${escapeHtmlText(fm.id)} en subticket</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1">×</button>
          </div>
          <form id="modal-convert-form" data-ticket-id="${escapeHtmlText(fm.id)}" class="modal-form">
            <label class="field">
              <span>Ticket padre (parent)</span>
              <input name="parent" type="text" class="input" value="${escapeHtmlText(fm.parent ?? '')}" placeholder="${prefix}-0003" />
            </label>
            <div class="form-grid-3">
              <label class="field">
                <span>Tipo</span>
                <select name="type" class="select">
                  ${PANEL_PROPOSE_TYPES.map((t) => `<option value="${t}"${fm.type === t ? ' selected' : ''}>${t}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>Fase</span>
                <select name="phase" class="select">
                  ${renderPhaseOptions(fm.phase, phases)}
                </select>
              </label>
              <label class="field">
                <span>Rol</span>
                <select name="role" class="select">
                  ${roles.map((r) => `<option value="${escapeHtmlText(r)}" title="${escapeHtmlText(formatRoleTooltip(r, state.snapshot?.config))}"${fm.role === r ? ' selected' : ''}>${escapeHtmlText(formatRoleLabel(r))}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>Tamaño</span>
                <select name="size" class="select">
                  ${PANEL_TICKET_SIZES.map((s) => `<option value="${s}"${fm.size === s ? ' selected' : ''}>${s}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>Prioridad</span>
                <select name="priority" class="select">
                  ${PANEL_TICKET_PRIORITIES.map((p) => `<option value="${p}"${fm.priority === p ? ' selected' : ''}>${PRIORITY_LABELS[p]}</option>`).join('')}
                </select>
              </label>
            </div>
            <div class="field">
              <span>Áreas</span>
              <div class="area-checks">${renderAreaCheckboxes(fm.area, areas)}</div>
            </div>
            <label class="area-check">
              <input type="checkbox" name="markReady" />
              <span>Marcar directamente como <strong>Listo</strong> tras aprobar</span>
            </label>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">Cancelar</button>
              <button type="submit" class="btn btn-primary btn-sm">Aprobar y convertir</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  return '';
}
