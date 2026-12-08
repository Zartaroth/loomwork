import {
  escapeHtmlText,
  formatRoleLabel,
  formatRoleTooltip,
  formatShortDate,
  PRIORITY_LABELS,
} from './icons.ts';
import type { PanelAppState } from './state.ts';

export function renderProposalsTrayHtml(state: PanelAppState): string {
  if (!state.proposalsOpen || !state.snapshot) {
    return '';
  }

  const proposals = state.snapshot.tickets.filter((item) => item.frontmatter.status === 'proposed');

  const itemsHtml =
    proposals.length > 0
      ? proposals
          .map((card) => {
            const fm = card.frontmatter;
            const specText = card.sections?.spec ?? card.body;
            const excerpt = specText
              .replace(/^#+\s*/gm, '')
              .replace(/^\s*[-*]\s+\[[ xX]\]\s+/gm, '• ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 180);
            return `
            <article class="proposal-item">
              <div class="proposal-top">
                <div class="proposal-ids">
                  <span class="card-id">${escapeHtmlText(fm.id)}</span>
                  <span class="chip">${escapeHtmlText(fm.type)}</span>
                  <span class="chip">${PRIORITY_LABELS[fm.priority]}</span>
                  ${
                    fm.parent
                      ? `<button type="button" class="link-inline" data-open-ticket="${escapeHtmlText(fm.parent)}">desde ${escapeHtmlText(fm.parent)}</button>`
                      : ''
                  }
                </div>
                <span class="muted-text">${escapeHtmlText(fm.created.by)} · ${escapeHtmlText(formatShortDate(fm.created.at))}</span>
              </div>
              <h3 class="proposal-title">${escapeHtmlText(fm.title)}</h3>
              <div class="proposal-meta">
                <span title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config))}">Rol sugerido: <strong>${escapeHtmlText(formatRoleLabel(fm.role))}</strong></span>
                <span>Areas: ${escapeHtmlText(fm.area.join(', '))}</span>
                <span>Size: ${escapeHtmlText(fm.size)}</span>
              </div>
              ${excerpt ? `<p class="proposal-excerpt">${escapeHtmlText(excerpt)}${specText.length > 180 ? '…' : ''}</p>` : ''}
              <div class="proposal-actions">
                <button type="button" class="btn btn-primary btn-xs" data-proposal-approve="${escapeHtmlText(fm.id)}">Aprobar</button>
                <button type="button" class="btn btn-secondary btn-xs" data-proposal-convert="${escapeHtmlText(fm.id)}">Convertir en subticket</button>
                <button type="button" class="btn btn-danger-outline btn-xs" data-proposal-reject="${escapeHtmlText(fm.id)}">Rechazar</button>
                <button type="button" class="btn btn-ghost btn-xs" data-open-ticket="${escapeHtmlText(fm.id)}">Ver spec</button>
              </div>
            </article>
          `;
          })
          .join('')
      : `<div class="empty-proposals">
          <p>No proposals are waiting for review.</p>
          <span class="muted-text">When a worker runs <code>pnpm backlog propose</code>, proposals will appear here.</span>
        </div>`;

  return `
    <aside class="side-drawer proposals-drawer" role="dialog" aria-label="Bandeja de propuestas">
      <div class="drawer-header">
        <div class="drawer-header-top">
          <div class="drawer-badges">
            <h2 class="drawer-title">Bandeja de propuestas</h2>
            <span class="count-pill${proposals.length > 0 ? ' is-accent' : ''}">${proposals.length}</span>
          </div>
          <button type="button" id="btn-close-proposals" class="btn btn-ghost btn-icon" aria-label="Cerrar bandeja">×</button>
        </div>
        <p class="drawer-subtitle">Review ideas or debt detected by workers: approve, reject with a reason, or convert into a subticket.</p>
      </div>
      <div class="drawer-body">
        ${itemsHtml}
      </div>
    </aside>
  `;
}
