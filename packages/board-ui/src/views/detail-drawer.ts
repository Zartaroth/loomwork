import {
  extractChecklistStats,
  parseLogTimelineEntries,
  renderMarkdownToHtml,
  resolveCardSections,
  resolveViewMode,
} from '../domain/index.ts';
import {
  escapeHtmlText,
  formatRoleLabel,
  formatRoleTooltip,
  formatShortDate,
  getColumnLabel,
  renderRoleIconSvg,
  STATUS_META,
  transitionButtonLabel,
} from './icons.ts';
import {
  getPanelStrings,
  translateTransitionDescription,
  translateTransitionReason,
} from '../i18n/index.ts';
import { isCardCritical } from './card-view.ts';
import { buildHistoryTimeline, renderDorWarning, renderTddSection } from './drawer-sections.ts';
import { findTicketCard, resolveStateLanguage, type PanelAppState } from '../state/index.ts';

export function renderDetailDrawerHtml(state: PanelAppState): string {
  if (state.surface === 'editor' && !state.editorFallbackDrawerOpen) {
    return '';
  }
  const card = findTicketCard(state, state.selectedTicketId);
  if (!card) {
    return '';
  }
  const viewMode = resolveViewMode(state.surface, state.viewportWidth);
  const language = resolveStateLanguage(state);
  const t = getPanelStrings(language);

  const fm = card.frontmatter;
  const config = state.snapshot?.config;
  const statusMeta = STATUS_META[fm.status];
  const statusLabel = getColumnLabel(fm.status, config, language);
  const sections = resolveCardSections(card);
  const specChecklist = extractChecklistStats(sections.spec);
  const planStats = extractChecklistStats(sections.plan);
  const logEntries = parseLogTimelineEntries(sections.log);
  const historyTimeline = buildHistoryTimeline(card, config, language);
  const byId = new Map(
    state.snapshot?.tickets.map((ticket) => [ticket.frontmatter.id, ticket]) ?? [],
  );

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
        title="${escapeHtmlText(translateTransitionDescription(fm.status, tr.to, tr.spec.description, language))}"
      >${escapeHtmlText(transitionButtonLabel(fm.status, tr.to, config, language))}</button>`;
    })
    .join('');

  const blockedTransitionsHtml = card.allowedTransitions
    .filter((tr) => !tr.allowed)
    .map((tr) => {
      const reason = tr.reason
        ? translateTransitionReason(tr.reason, config, language)
        : t.drawer.notAllowed;
      return `
      <div class="blocked-transition-row" title="${escapeHtmlText(reason)}">
        <span class="blocked-target">→ ${escapeHtmlText(getColumnLabel(tr.to, config, language))}</span>
        <span class="blocked-reason">${escapeHtmlText(reason)}</span>
      </div>`;
    })
    .join('');

  const depsHtml =
    fm.deps.length > 0
      ? fm.deps
          .map((depId) => {
            const dep = byId.get(depId);
            const done = dep?.frontmatter.status === 'done';
            const statusText = dep
              ? getColumnLabel(dep.frontmatter.status, config, language)
              : t.common.notFound;
            return `<button type="button" class="dep-chip${done ? ' is-done' : ' is-pending'}" data-open-ticket="${escapeHtmlText(depId)}">
              <span>${done ? '✓' : '⏳'}</span>
              <span>${escapeHtmlText(depId)}</span>
              <span class="dep-status">${escapeHtmlText(statusText)}</span>
            </button>`;
          })
          .join('')
      : `<span class="muted-text">${escapeHtmlText(t.common.none)}</span>`;

  const worktreeBtnHtml = state.capabilities.openWorktree
    ? `<button
        type="button"
        class="btn btn-secondary btn-xs"
        data-open-worktree="${escapeHtmlText(card.links.worktreeWorkspaceId ?? '')}"
        ${card.links.worktreeWorkspaceId ? '' : `disabled title="${escapeHtmlText(t.drawer.noWorktreeTitle)}"`}
      >
        ${escapeHtmlText(t.drawer.openWorktree)}
      </button>`
    : '';

  const workerChatBtnHtml = state.capabilities.focusWorkerChat
    ? `<button
        type="button"
        class="btn btn-secondary btn-xs"
        data-focus-chat="${escapeHtmlText(card.links.workerTerminalId ?? '')}"
        ${card.links.workerTerminalId ? '' : `disabled title="${escapeHtmlText(t.drawer.noWorkerChatTitle)}"`}
      >
        ${escapeHtmlText(t.drawer.workerChat)}
      </button>`
    : '';

  const linksHtml = `
    <div class="drawer-links">
      <button
        type="button"
        class="btn btn-secondary btn-xs"
        data-open-pr="${escapeHtmlText(card.links.prUrl ?? '')}"
        ${card.links.prUrl ? '' : `disabled title="${escapeHtmlText(t.drawer.noLinkedPrTitle)}"`}
      >
        ${fm.pr ? `${escapeHtmlText(t.drawer.openPrPrefix)}${fm.pr}` : escapeHtmlText(t.drawer.noPr)}
      </button>
      ${worktreeBtnHtml}
      ${workerChatBtnHtml}
    </div>
  `;

  const logTimelineHtml =
    logEntries.length > 0
      ? logEntries
          .map(
            (entry) => `
          <div class="timeline-item kind-comment">
            <div class="timeline-dot"></div>
            <div class="timeline-content">
              <div class="timeline-head">
                <strong>${escapeHtmlText(entry.by)}</strong>
                ${entry.at ? `<time>${escapeHtmlText(formatShortDate(entry.at, language))}</time>` : ''}
              </div>
              <p class="timeline-detail">${escapeHtmlText(entry.text)}</p>
            </div>
          </div>`,
          )
          .join('')
      : `<p class="muted-text">${escapeHtmlText(t.drawer.emptyLog)}</p>`;

  const historyHtml =
    historyTimeline.length > 0
      ? historyTimeline
          .map(
            (entry) => `
          <div class="timeline-item kind-${entry.kind}">
            <div class="timeline-dot"></div>
            <div class="timeline-content">
              <div class="timeline-head">
                <strong>${escapeHtmlText(entry.by)}</strong>
                <span>${escapeHtmlText(entry.title)}</span>
                <time>${escapeHtmlText(formatShortDate(entry.at, language))}</time>
              </div>
              ${
                entry.detail ? `<p class="timeline-detail">${escapeHtmlText(entry.detail)}</p>` : ''
              }
            </div>
          </div>`,
          )
          .join('')
      : `<p class="muted-text">${escapeHtmlText(t.drawer.emptyHistory)}</p>`;

  const liveAgentLabel = card.liveAgent
    ? (t.agentStates[card.liveAgent.state] ?? card.liveAgent.label)
    : '';

  return `
    <aside class="side-drawer" role="dialog" aria-label="${escapeHtmlText(`${t.drawer.ticketDetailAria} ${fm.id}`)}">
      <div class="drawer-header">
        <div class="drawer-header-top">
          <div class="drawer-badges">
            <span class="card-id">${escapeHtmlText(fm.id)}</span>
            <span class="status-badge tone-${statusMeta.tone}">${escapeHtmlText(statusLabel)}</span>
            ${
              isCardCritical(card, config)
                ? `<span class="chip chip-critical" title="${escapeHtmlText(t.common.criticalTooltip)}">${escapeHtmlText(t.common.critical)}</span>`
                : ''
            }
            ${
              card.liveAgent
                ? `<span class="live-agent-pill tone-${card.liveAgent.tone}"><span class="live-dot ${card.liveAgent.pulse ? 'is-pulsing' : ''}"></span><span>${escapeHtmlText(liveAgentLabel)}</span></span>`
                : ''
            }
          </div>
          <div class="drawer-header-actions">
            ${
              state.surface !== 'editor'
                ? `<button type="button" id="btn-back-to-list" class="btn btn-secondary btn-xs">${escapeHtmlText(viewMode === 'list' ? t.drawer.backToList : t.drawer.back)}</button>`
                : ''
            }
            ${state.readOnly ? '' : `<button type="button" id="btn-edit-ticket" class="btn btn-ghost btn-xs">${escapeHtmlText(t.drawer.edit)}</button>`}
            <button type="button" id="btn-close-drawer" class="btn btn-ghost btn-icon" aria-label="${escapeHtmlText(t.drawer.closeDetailAria)}">×</button>
          </div>
        </div>
        <h2 class="drawer-title">${escapeHtmlText(fm.title)}</h2>
      </div>

      <div class="drawer-body">
        ${linksHtml}
        ${renderDorWarning(card, language)}

        ${
          state.readOnly
            ? ''
            : `<div class="drawer-section">
          <div class="section-label">${escapeHtmlText(t.drawer.allowedActionsTitle)}</div>
          <div class="action-buttons">${allowedActionsHtml || `<span class="muted-text">${escapeHtmlText(t.drawer.noTransitions)}</span>`}</div>
          ${
            blockedTransitionsHtml
              ? `<div class="blocked-transitions">${blockedTransitionsHtml}</div>`
              : ''
          }
        </div>`
        }

        <div class="meta-grid">
          <div><span class="meta-k">${escapeHtmlText(t.common.phase)}</span><span class="meta-v">${fm.phase === null ? escapeHtmlText(t.common.noPhase) : `${escapeHtmlText(t.common.phase)} ${fm.phase}`}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldEpic)}</span><span class="meta-v">${
            fm.epic
              ? (() => {
                  const epicInfo = state.snapshot?.epics?.find((e) => e.id === fm.epic);
                  return `<span class="mono">${escapeHtmlText(fm.epic)}</span>${epicInfo ? ` · ${escapeHtmlText(epicInfo.title)}` : ''}`;
                })()
              : '—'
          }</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldRole)}</span><span class="meta-v inline-v" title="${escapeHtmlText(formatRoleTooltip(fm.role, config, language))}">${renderRoleIconSvg(fm.role)} ${escapeHtmlText(formatRoleLabel(fm.role, language))}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldType)}</span><span class="meta-v">${escapeHtmlText(fm.type)}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldSize)}</span><span class="meta-v">${escapeHtmlText(fm.size)}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldPriority)}</span><span class="meta-v">${escapeHtmlText(t.priorities[fm.priority])}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldBranch)}</span><span class="meta-v mono">${escapeHtmlText(fm.branch ?? '—')}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldAreas)}</span><span class="meta-v">${escapeHtmlText(fm.area.join(', '))}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldParent)}</span><span class="meta-v">${fm.parent ? `<button type="button" class="link-inline" data-open-ticket="${escapeHtmlText(fm.parent)}">${escapeHtmlText(fm.parent)}</button>` : '—'}</span></div>
        </div>

        <div class="drawer-section">
          <div class="section-label">${escapeHtmlText(t.drawer.dependencies)}</div>
          <div class="deps-list">${depsHtml}</div>
        </div>

        ${renderTddSection(card, language)}

        <div class="drawer-section" data-section="spec">
          <div class="section-label-row">
            <span class="section-label">${escapeHtmlText(t.drawer.spec)}</span>
            ${
              specChecklist.total > 0
                ? `<span class="checklist-counter">${escapeHtmlText(t.drawer.doneWhenPrefix)} ${specChecklist.done}/${specChecklist.total}</span>`
                : ''
            }
          </div>
          <div class="markdown-body" data-spec-markdown="1">
            ${
              sections.spec.trim().length > 0
                ? renderMarkdownToHtml(sections.spec, {
                    interactiveChecklist: card.permissions.edit && !state.readOnly,
                  })
                : `<p class="muted-text">${escapeHtmlText(t.drawer.emptySpec)}</p>`
            }
          </div>
        </div>

        <div class="drawer-section" data-section="plan">
          <div class="section-label-row">
            <span class="section-label">${escapeHtmlText(t.drawer.plan)}</span>
            ${
              planStats.total > 0
                ? `<span class="checklist-counter">${planStats.done}/${planStats.total}</span>`
                : ''
            }
          </div>
          <div class="markdown-body" data-plan-markdown="1">
            ${
              sections.plan.trim().length > 0
                ? renderMarkdownToHtml(sections.plan, { interactiveChecklist: false })
                : `<p class="muted-text">${escapeHtmlText(t.drawer.emptyPlan)}</p>`
            }
          </div>
        </div>

        <div class="drawer-section" data-section="log">
          <div class="section-label">${escapeHtmlText(t.drawer.log)} (${logEntries.length})</div>
          <div class="timeline">${logTimelineHtml}</div>
          ${
            state.readOnly
              ? ''
              : `<form id="comment-form" class="comment-form">
            <input
              id="comment-input"
              type="text"
              class="input"
              placeholder="${escapeHtmlText(t.drawer.logInputPlaceholder)}"
              required
            />
            <button type="submit" class="btn btn-primary btn-sm">${escapeHtmlText(t.drawer.logSubmit)}</button>
          </form>`
          }
        </div>

        <div class="drawer-section" data-section="report">
          <div class="section-label">${escapeHtmlText(t.drawer.report)}</div>
          <div class="markdown-body" data-report-markdown="1">
            ${
              sections.report.trim().length > 0
                ? renderMarkdownToHtml(sections.report, { interactiveChecklist: false })
                : `<p class="muted-text">${escapeHtmlText(t.drawer.emptyReport)}</p>`
            }
          </div>
        </div>

        <div class="drawer-section" data-section="history">
          <div class="section-label">${escapeHtmlText(t.drawer.history)} (${historyTimeline.length})</div>
          <div class="timeline">${historyHtml}</div>
        </div>
      </div>
    </aside>
  `;
}
