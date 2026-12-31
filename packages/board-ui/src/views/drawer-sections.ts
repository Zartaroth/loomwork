import type { BacklogConfig, SupportedStatusLanguage, TicketStatus } from '@loomwork/core';
import type { TicketCardDto } from '../protocol/index.ts';
import { escapeHtmlText, formatShortDate, getColumnLabel } from './icons.ts';
import { getPanelStrings } from '../i18n/index.ts';
import { failingDorRules } from './card-view.ts';

export function renderDorWarning(
  card: TicketCardDto,
  language?: SupportedStatusLanguage | null,
): string {
  const failing = failingDorRules(card, language);
  if (failing.length === 0) {
    return '';
  }
  const t = getPanelStrings(language);
  return `
    <div class="drawer-section dor-warning" role="status">
      <div class="section-label"><span class="chip chip-dor-warn">⚠ DoR</span> ${escapeHtmlText(t.drawer.dorFails)}</div>
      <ul class="dor-rules">${failing.map((rule) => `<li>${escapeHtmlText(rule)}</li>`).join('')}</ul>
    </div>`;
}

export function renderTddSection(
  card: TicketCardDto,
  language?: SupportedStatusLanguage | null,
): string {
  const tdd = card.frontmatter.tdd;
  if (!tdd) {
    return '';
  }
  const t = getPanelStrings(language);

  const unlocksByFile = new Map((tdd.unlocks ?? []).map((u) => [u.file, u]));
  const verifiedBadge = tdd.verified
    ? `<span class="tdd-badge tone-${tdd.verified.ok ? 'success' : 'danger'}">${escapeHtmlText(tdd.verified.ok ? t.drawer.tddVerifyOk : t.drawer.tddVerifyFlagged)} · ${escapeHtmlText(formatShortDate(tdd.verified.at, language))}${tdd.verified.commit ? ` (${escapeHtmlText(tdd.verified.commit.slice(0, 7))})` : ''}</span>`
    : `<span class="tdd-badge tone-neutral">${escapeHtmlText(t.drawer.tddVerifyPending)}</span>`;

  const testsHtml =
    tdd.tests.length > 0
      ? `<ul class="tdd-tests-list">${tdd.tests
          .map((file) => {
            const unlock = unlocksByFile.get(file);
            return `<li><code class="mono">${escapeHtmlText(file)}</code>${
              unlock
                ? ` <span class="tdd-unlocked">${escapeHtmlText(t.drawer.tddUnlocked)} (${escapeHtmlText(unlock.reason)})</span>`
                : ''
            }</li>`;
          })
          .join('')}</ul>`
      : `<span class="muted-text">${escapeHtmlText(t.drawer.tddNoTests)}</span>`;

  const redSha = typeof tdd.red === 'string' ? tdd.red : tdd.red.sha;
  const redAuthor =
    typeof tdd.red === 'string'
      ? ''
      : ` · ${escapeHtmlText(tdd.red.by)}${tdd.red.dispatch ? ` (${escapeHtmlText(tdd.red.dispatch)})` : ''}`;

  return `
    <div class="drawer-section tdd-section" data-section="tdd">
      <div class="section-label-row">
        <span class="section-label">${escapeHtmlText(t.drawer.tddTitle)}</span>
        ${verifiedBadge}
      </div>
      <div class="tdd-card">
        <div class="tdd-meta-row">
          <span class="meta-k">${escapeHtmlText(t.drawer.tddRedCommit)}</span>
          <span><code class="mono" title="${escapeHtmlText(redSha)}">${escapeHtmlText(redSha.slice(0, 7))}</code>${redAuthor ? `<span class="muted-text">${redAuthor}</span>` : ''}</span>
        </div>
        <div class="tdd-tests-block">
          <span class="meta-k">${escapeHtmlText(t.drawer.tddContractTests)} (${tdd.tests.length})</span>
          ${testsHtml}
        </div>
      </div>
    </div>`;
}

export interface TimelineEntry {
  at: string;
  by: string;
  kind: 'history' | 'comment';
  title: string;
  detail?: string;
}

export function buildHistoryTimeline(
  card: TicketCardDto,
  config?: BacklogConfig | null,
  language?: SupportedStatusLanguage | null,
): TimelineEntry[] {
  const t = getPanelStrings(language);
  const ha = t.historyActions;
  const formatStatus = (raw?: unknown) => {
    if (typeof raw !== 'string' || raw.length === 0) return '?';
    if (raw in t.statuses) {
      return getColumnLabel(raw as TicketStatus, config, language);
    }
    return raw;
  };
  const entries: TimelineEntry[] = [];
  for (const h of card.frontmatter.history) {
    let title: string = h.action;
    if (h.action === 'create') {
      title = `${ha.createPrefix} ${formatStatus(h.to ?? 'backlog')}`;
    } else if (h.action === 'propose') {
      title = ha.propose;
    } else if (h.action === 'move') {
      title = `${ha.movePrefix} ${formatStatus(h.from)} → ${formatStatus(h.to)}`;
    } else if (h.action === 'approve') {
      title = ha.approve;
    } else if (h.action === 'reject') {
      title = ha.reject;
    } else if (h.action === 'assign') {
      title = ha.assign;
    } else if (h.action === 'edit') {
      title = ha.edit;
    } else if (h.action === 'plan') {
      title = ha.plan;
    } else if (h.action === 'task') {
      title = ha.task;
    } else if (h.action === 'log') {
      title = ha.log;
    } else if (h.action === 'report') {
      title = ha.report;
    } else if (h.action === 'red') {
      title = ha.red;
    } else if (h.action === 'verify') {
      title = ha.verify;
    } else if (h.action === 'unlock-test') {
      title = ha.unlockTest;
    }
    if (h.pr) {
      title += ` (PR #${h.pr})`;
    }
    entries.push({
      at: h.at,
      by: h.by,
      kind: 'history',
      title,
      detail: typeof h.reason === 'string' ? h.reason : undefined,
    });
  }
  entries.sort((a, b) => a.at.localeCompare(b.at));
  return entries;
}
