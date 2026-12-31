import { escapeHtmlText, formatRoleLabel, formatRoleTooltip, formatShortDate } from './icons.ts';
import { getPanelStrings } from '../i18n/index.ts';
import { resolveStateLanguage, type PanelAppState } from '../state/index.ts';

export function renderProposalsTrayHtml(state: PanelAppState): string {
  if (!state.proposalsOpen || !state.snapshot) {
    return '';
  }

  const language = resolveStateLanguage(state);
  const t = getPanelStrings(language);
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
                  <span class="chip">${escapeHtmlText(t.priorities[fm.priority])}</span>
                  ${
                    fm.parent
                      ? `<button type="button" class="link-inline" data-open-ticket="${escapeHtmlText(fm.parent)}">${escapeHtmlText(`${t.proposals.fromPrefix} ${fm.parent}`)}</button>`
                      : ''
                  }
                </div>
                <span class="muted-text">${escapeHtmlText(fm.created.by)} · ${escapeHtmlText(formatShortDate(fm.created.at, language))}</span>
              </div>
              <h3 class="proposal-title">${escapeHtmlText(fm.title)}</h3>
              <div class="proposal-meta">
                <span title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config, language))}">${escapeHtmlText(t.proposals.suggestedRole)} <strong>${escapeHtmlText(formatRoleLabel(fm.role, language))}</strong></span>
                <span>${escapeHtmlText(t.drawer.fieldAreas)}: ${escapeHtmlText(fm.area.join(', '))}</span>
                <span>${escapeHtmlText(t.drawer.fieldSize)}: ${escapeHtmlText(fm.size)}</span>
              </div>
              ${excerpt ? `<p class="proposal-excerpt">${escapeHtmlText(excerpt)}${specText.length > 180 ? '…' : ''}</p>` : ''}
              <div class="proposal-actions">
                ${
                  state.readOnly
                    ? ''
                    : `<button type="button" class="btn btn-primary btn-xs" data-proposal-approve="${escapeHtmlText(fm.id)}">${escapeHtmlText(t.proposals.approve)}</button>
                <button type="button" class="btn btn-secondary btn-xs" data-proposal-convert="${escapeHtmlText(fm.id)}">${escapeHtmlText(t.proposals.convert)}</button>
                <button type="button" class="btn btn-danger-outline btn-xs" data-proposal-reject="${escapeHtmlText(fm.id)}">${escapeHtmlText(t.proposals.reject)}</button>`
                }
                <button type="button" class="btn btn-ghost btn-xs" data-open-ticket="${escapeHtmlText(fm.id)}">${escapeHtmlText(t.proposals.viewSpec)}</button>
              </div>
            </article>
          `;
          })
          .join('')
      : `<div class="empty-proposals">
          <p>${escapeHtmlText(t.proposals.emptyTitle)}</p>
          <span class="muted-text">${escapeHtmlText(t.proposals.emptyHintBefore)} <code>loomwork propose</code>, ${escapeHtmlText(t.proposals.emptyHintAfter)}</span>
        </div>`;

  return `
    <aside class="side-drawer proposals-drawer" role="dialog" aria-label="${escapeHtmlText(t.proposals.trayAria)}">
      <div class="drawer-header">
        <div class="drawer-header-top">
          <div class="drawer-badges">
            <h2 class="drawer-title">${escapeHtmlText(t.proposals.trayTitle)}</h2>
            <span class="count-pill${proposals.length > 0 ? ' is-accent' : ''}">${proposals.length}</span>
          </div>
          <button type="button" id="btn-close-proposals" class="btn btn-ghost btn-icon" aria-label="${escapeHtmlText(t.proposals.closeTrayAria)}">×</button>
        </div>
        <p class="drawer-subtitle">${escapeHtmlText(t.proposals.traySubtitle)}</p>
      </div>
      <div class="drawer-body">
        ${itemsHtml}
      </div>
    </aside>
  `;
}
