import { extractChecklistStats, resolveViewMode } from '../domain/board-logic.ts';
import { renderMarkdownToHtml } from '../domain/markdown.ts';
import type { TicketCardDto } from '../protocol.ts';
import {
  AGENT_LABELS,
  escapeHtmlText,
  formatShortDate,
  getColumnLabel,
  PRIORITY_LABELS,
  renderAgentIconSvg,
  STATUS_META,
  transitionButtonLabel,
} from './icons.ts';
import type { PanelAppState } from './state.ts';
import { findTicketCard } from './state.ts';

interface TimelineEntry {
  at: string;
  by: string;
  kind: 'history' | 'comment';
  title: string;
  detail?: string;
}

function buildTimeline(card: TicketCardDto): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  for (const h of card.frontmatter.history) {
    let title: string = h.action;
    if (h.action === 'create') {
      title = `creó el ticket en ${h.to ?? 'backlog'}`;
    } else if (h.action === 'propose') {
      title = `propuso el ticket`;
    } else if (h.action === 'move') {
      title = `movió ${h.from ?? '?'} → ${h.to ?? '?'}`;
    } else if (h.action === 'approve') {
      title = `aprobó la propuesta`;
    } else if (h.action === 'reject') {
      title = `rechazó la propuesta`;
    } else if (h.action === 'assign') {
      title = `asignó el worker`;
    } else if (h.action === 'edit') {
      title = `editó la ficha`;
    }
    if (h.pr) {
      title += ` (PR #${h.pr})`;
    }
    entries.push({
      at: h.at,
      by: h.by,
      kind: 'history',
      title,
      detail: h.reason,
    });
  }
  for (const c of card.frontmatter.comments) {
    entries.push({
      at: c.at,
      by: c.by,
      kind: 'comment',
      title: 'comentó',
      detail: c.text,
    });
  }
  entries.sort((a, b) => a.at.localeCompare(b.at));
  return entries;
}

export function renderDetailDrawerHtml(state: PanelAppState): string {
  if (state.surface === 'editor' && !state.editorFallbackDrawerOpen) {
    return '';
  }
  const card = findTicketCard(state, state.selectedTicketId);
  if (!card) {
    return '';
  }
  const viewMode = resolveViewMode(state.surface, state.viewportWidth);

  const fm = card.frontmatter;
  const config = state.snapshot?.config;
  const statusMeta = STATUS_META[fm.status];
  const statusLabel = getColumnLabel(fm.status, config);
  const checklist = extractChecklistStats(card.body);
  const timeline = buildTimeline(card);
  const byId = new Map(state.snapshot?.tickets.map((t) => [t.frontmatter.id, t]) ?? []);

  const allowedActionsHtml = card.allowedTransitions
    .filter((tr) => tr.allowed)
    .map((tr) => {
      const toneClass =
        tr.to === 'discarded'
          ? 'btn-danger-outline'
          : tr.to === 'done' || tr.to === 'in-progress' || tr.to === 'backlog'
            ? 'btn-primary'
            : 'btn-secondary';
      return `<button
        type="button"
        class="btn ${toneClass} btn-sm"
        data-transition-to="${tr.to}"
        data-requires-reason="${tr.spec.requiresReason ? '1' : '0'}"
        data-requires-pr="${tr.spec.requiresPr ? '1' : '0'}"
        title="${escapeHtmlText(tr.spec.description)}"
      >${escapeHtmlText(transitionButtonLabel(fm.status, tr.to, config))}</button>`;
    })
    .join('');

  const blockedTransitionsHtml = card.allowedTransitions
    .filter((tr) => !tr.allowed)
    .map(
      (tr) => `
      <div class="blocked-transition-row" title="${escapeHtmlText(tr.reason ?? '')}">
        <span class="blocked-target">→ ${escapeHtmlText(getColumnLabel(tr.to, config))}</span>
        <span class="blocked-reason">${escapeHtmlText(tr.reason ?? 'No permitido')}</span>
      </div>`,
    )
    .join('');

  const depsHtml =
    fm.deps.length > 0
      ? fm.deps
          .map((depId) => {
            const dep = byId.get(depId);
            const done = dep?.frontmatter.status === 'done';
            const statusText = dep
              ? getColumnLabel(dep.frontmatter.status, config)
              : 'No encontrada';
            return `<button type="button" class="dep-chip${done ? ' is-done' : ' is-pending'}" data-open-ticket="${escapeHtmlText(depId)}">
              <span>${done ? '✓' : '⏳'}</span>
              <span>${escapeHtmlText(depId)}</span>
              <span class="dep-status">${escapeHtmlText(statusText)}</span>
            </button>`;
          })
          .join('')
      : '<span class="muted-text">Ninguna</span>';

  const linksHtml = `
    <div class="drawer-links">
      <button
        type="button"
        class="btn btn-secondary btn-xs"
        data-open-pr="${escapeHtmlText(card.links.prUrl ?? '')}"
        ${card.links.prUrl ? '' : 'disabled title="Sin PR enlazado"'}
      >
        ${fm.pr ? `Abrir PR #${fm.pr}` : 'Sin PR'}
      </button>
      <button
        type="button"
        class="btn btn-secondary btn-xs"
        data-open-worktree="${escapeHtmlText(card.links.worktreeWorkspaceId ?? '')}"
        ${card.links.worktreeWorkspaceId ? '' : 'disabled title="No hay worktree activo en Orca para esta rama"'}
      >
        Abrir worktree
      </button>
      <button
        type="button"
        class="btn btn-secondary btn-xs"
        data-focus-chat="${escapeHtmlText(card.links.workerTerminalId ?? '')}"
        ${card.links.workerTerminalId ? '' : 'disabled title="No hay terminal activa del worker en Orca"'}
      >
        Chat del worker
      </button>
    </div>
  `;

  const timelineHtml =
    timeline.length > 0
      ? timeline
          .map(
            (entry) => `
          <div class="timeline-item kind-${entry.kind}">
            <div class="timeline-dot"></div>
            <div class="timeline-content">
              <div class="timeline-head">
                <strong>${escapeHtmlText(entry.by)}</strong>
                <span>${escapeHtmlText(entry.title)}</span>
                <time>${escapeHtmlText(formatShortDate(entry.at))}</time>
              </div>
              ${
                entry.detail ? `<p class="timeline-detail">${escapeHtmlText(entry.detail)}</p>` : ''
              }
            </div>
          </div>`,
          )
          .join('')
      : '<p class="muted-text">Sin entradas registradas aún.</p>';

  return `
    <aside class="side-drawer" role="dialog" aria-label="Detalle del ticket ${escapeHtmlText(fm.id)}">
      <div class="drawer-header">
        <div class="drawer-header-top">
          <div class="drawer-badges">
            <span class="card-id">${escapeHtmlText(fm.id)}</span>
            <span class="status-badge tone-${statusMeta.tone}">${escapeHtmlText(statusLabel)}</span>
            ${
              card.liveAgent
                ? `<span class="live-agent-pill tone-${card.liveAgent.tone}"><span class="live-dot ${card.liveAgent.pulse ? 'is-pulsing' : ''}"></span><span>${escapeHtmlText(card.liveAgent.label)}</span></span>`
                : ''
            }
          </div>
          <div class="drawer-header-actions">
            ${
              state.surface === 'panel'
                ? `<button type="button" id="btn-back-to-list" class="btn btn-secondary btn-xs">${viewMode === 'list' ? '← Volver a la lista' : '← Volver'}</button>`
                : ''
            }
            <button type="button" id="btn-edit-ticket" class="btn btn-ghost btn-xs">Editar</button>
            <button type="button" id="btn-close-drawer" class="btn btn-ghost btn-icon" aria-label="Cerrar detalle">×</button>
          </div>
        </div>
        <h2 class="drawer-title">${escapeHtmlText(fm.title)}</h2>
      </div>

      <div class="drawer-body">
        ${linksHtml}

        <div class="drawer-section">
          <div class="section-label">Acciones permitidas (titular)</div>
          <div class="action-buttons">${allowedActionsHtml || '<span class="muted-text">Sin transiciones salientes disponibles</span>'}</div>
          ${
            blockedTransitionsHtml
              ? `<div class="blocked-transitions">${blockedTransitionsHtml}</div>`
              : ''
          }
        </div>

        <div class="meta-grid">
          <div><span class="meta-k">Fase</span><span class="meta-v">${fm.phase === null ? 'Sin fase' : `Fase ${fm.phase}`}</span></div>
          <div><span class="meta-k">Agente</span><span class="meta-v inline-v">${renderAgentIconSvg(fm.agent)} ${AGENT_LABELS[fm.agent]}</span></div>
          <div><span class="meta-k">Tipo</span><span class="meta-v">${escapeHtmlText(fm.type)}</span></div>
          <div><span class="meta-k">Tamaño</span><span class="meta-v">${escapeHtmlText(fm.size)}</span></div>
          <div><span class="meta-k">Prioridad</span><span class="meta-v">${PRIORITY_LABELS[fm.priority]}</span></div>
          <div><span class="meta-k">Rama</span><span class="meta-v mono">${escapeHtmlText(fm.branch ?? '—')}</span></div>
          <div><span class="meta-k">Áreas</span><span class="meta-v">${escapeHtmlText(fm.area.join(', '))}</span></div>
          <div><span class="meta-k">Parent</span><span class="meta-v">${fm.parent ? `<button type="button" class="link-inline" data-open-ticket="${escapeHtmlText(fm.parent)}">${escapeHtmlText(fm.parent)}</button>` : '—'}</span></div>
        </div>

        <div class="drawer-section">
          <div class="section-label">Dependencias</div>
          <div class="deps-list">${depsHtml}</div>
        </div>

        <div class="drawer-section">
          <div class="section-label-row">
            <span class="section-label">Especificación</span>
            ${
              checklist.total > 0
                ? `<span class="checklist-counter">Hecho cuando: ${checklist.done}/${checklist.total}</span>`
                : ''
            }
          </div>
          <div class="markdown-body">
            ${
              card.body.trim().length > 0
                ? renderMarkdownToHtml(card.body, { interactiveChecklist: card.permissions.edit })
                : '<p class="muted-text">Este ticket no tiene cuerpo Markdown todavía.</p>'
            }
          </div>
        </div>

        <div class="drawer-section">
          <div class="section-label">Cronología (${timeline.length})</div>
          <div class="timeline">${timelineHtml}</div>
          <form id="comment-form" class="comment-form">
            <input
              id="comment-input"
              type="text"
              class="input"
              placeholder="Añadir comentario como titular…"
              required
            />
            <button type="submit" class="btn btn-primary btn-sm">Comentar</button>
          </form>
        </div>
      </div>
    </aside>
  `;
}
