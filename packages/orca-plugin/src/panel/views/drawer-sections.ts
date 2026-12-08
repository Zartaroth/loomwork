import type { TicketCardDto } from '../../protocol.ts';
import { escapeHtmlText, formatShortDate } from '../icons.ts';
import { failingDorRules } from './card-view.ts';

export function renderDorWarning(card: TicketCardDto): string {
  const failing = failingDorRules(card);
  if (failing.length === 0) {
    return '';
  }
  return `
    <div class="drawer-section dor-warning" role="status">
      <div class="section-label"><span class="chip chip-dor-warn">⚠ DoR</span> Fails the Definition of Ready</div>
      <ul class="dor-rules">${failing.map((rule) => `<li>${escapeHtmlText(rule)}</li>`).join('')}</ul>
    </div>`;
}

export function renderTddSection(card: TicketCardDto): string {
  const tdd = card.frontmatter.tdd;
  if (!tdd) {
    return '';
  }

  const unlocksByFile = new Map((tdd.unlocks ?? []).map((u) => [u.file, u]));
  const verifiedBadge = tdd.verified
    ? `<span class="tdd-badge tone-${tdd.verified.ok ? 'success' : 'danger'}">${tdd.verified.ok ? '✓ verify ok' : '✗ verify flagged'} · ${escapeHtmlText(formatShortDate(tdd.verified.at))}${tdd.verified.commit ? ` (${escapeHtmlText(tdd.verified.commit.slice(0, 7))})` : ''}</span>`
    : `<span class="tdd-badge tone-neutral">verify pending</span>`;

  const testsHtml =
    tdd.tests.length > 0
      ? `<ul class="tdd-tests-list">${tdd.tests
          .map((file) => {
            const unlock = unlocksByFile.get(file);
            return `<li><code class="mono">${escapeHtmlText(file)}</code>${
              unlock
                ? ` <span class="tdd-unlocked">unlocked (${escapeHtmlText(unlock.reason)})</span>`
                : ''
            }</li>`;
          })
          .join('')}</ul>`
      : '<span class="muted-text">No test files recorded.</span>';

  const redSha = typeof tdd.red === 'string' ? tdd.red : tdd.red.sha;
  const redAuthor =
    typeof tdd.red === 'string'
      ? ''
      : ` · ${escapeHtmlText(tdd.red.by)}${tdd.red.dispatch ? ` (${escapeHtmlText(tdd.red.dispatch)})` : ''}`;

  return `
    <div class="drawer-section tdd-section" data-section="tdd">
      <div class="section-label-row">
        <span class="section-label">Contrato de tests (TDD)</span>
        ${verifiedBadge}
      </div>
      <div class="tdd-card">
        <div class="tdd-meta-row">
          <span class="meta-k">Red commit</span>
          <span><code class="mono" title="${escapeHtmlText(redSha)}">${escapeHtmlText(redSha.slice(0, 7))}</code>${redAuthor ? `<span class="muted-text">${redAuthor}</span>` : ''}</span>
        </div>
        <div class="tdd-tests-block">
          <span class="meta-k">Contract tests (${tdd.tests.length})</span>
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

export function buildHistoryTimeline(card: TicketCardDto): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  for (const h of card.frontmatter.history) {
    let title: string = h.action;
    if (h.action === 'create') {
      title = `created the ticket in ${h.to ?? 'backlog'}`;
    } else if (h.action === 'propose') {
      title = `proposed the ticket`;
    } else if (h.action === 'move') {
      title = `moved ${h.from ?? '?'} → ${h.to ?? '?'}`;
    } else if (h.action === 'approve') {
      title = `approved the proposal`;
    } else if (h.action === 'reject') {
      title = `rejected the proposal`;
    } else if (h.action === 'assign') {
      title = `assigned the worker`;
    } else if (h.action === 'edit') {
      title = `edited the spec/ticket`;
    } else if (h.action === 'plan') {
      title = `updated the plan`;
    } else if (h.action === 'task') {
      title = `updated a plan task`;
    } else if (h.action === 'log') {
      title = `added a log entry`;
    } else if (h.action === 'report') {
      title = `updated the report`;
    } else if (h.action === 'red') {
      title = `recorded the red commit`;
    } else if (h.action === 'verify') {
      title = `verified the test contract`;
    } else if (h.action === 'unlock-test') {
      title = `unlocked a contract test`;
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
