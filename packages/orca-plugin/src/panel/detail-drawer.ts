import {
  extractChecklistStats,
  parseLogTimelineEntries,
  resolveCardSections,
  resolveViewMode,
} from '../domain/board-logic.ts';
import { renderMarkdownToHtml } from '../domain/markdown.ts';
import type { TicketCardDto } from '../protocol.ts';
import {
  escapeHtmlText,
  formatRoleLabel,
  formatRoleTooltip,
  formatShortDate,
  getColumnLabel,
  PRIORITY_LABELS,
  renderRoleIconSvg,
  STATUS_META,
  transitionButtonLabel,
} from './icons.ts';
import { failingDorRules, isCardCritical } from './card-view.ts';
import type { PanelAppState } from './state.ts';
import { findTicketCard } from './state.ts';

function renderDorWarning(card: TicketCardDto): string {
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

function renderTddSection(card: TicketCardDto): string {
  const tdd = card.frontmatter.tdd;
  if (!tdd) {
    return '';
  }

  const unlocksByFile = new Map((tdd.unlocks ?? []).map((u) => [u.file, u]));
  const verifiedBadge = tdd.verified
    ? `<span class="tdd-badge tone-${tdd.verified.ok ? 'success' : 'danger'}">${tdd.verified.ok ? '✓ verify ok' : '✗ verify flagged'} · ${escapeHtmlText(formatShortDate(tdd.verified.at))}${tdd.verified.commit ? ` (${escapeHtmlText(tdd.verified.commit.slice(0, 7))})` : ''}</span>`
    : `<span class="tdd-badge tone-neutral">verify pendiente</span>`;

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
      : '<span class="muted-text">Sin ficheros de test registrados.</span>';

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

interface TimelineEntry {
  at: string;
  by: string;
  kind: 'history' | 'comment';
  title: string;
  detail?: string;
}

function buildHistoryTimeline(card: TicketCardDto): TimelineEntry[] {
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
      title = `editó la spec/ficha`;
    } else if (h.action === 'plan') {
      title = `actualizó el plan`;
    } else if (h.action === 'task') {
      title = `actualizó una tarea del plan`;
    } else if (h.action === 'log') {
      title = `registró una entrada en el log`;
    } else if (h.action === 'report') {
      title = `actualizó el reporte`;
    } else if (h.action === 'red') {
      title = `registró el commit red`;
    } else if (h.action === 'verify') {
      title = `verificó el contrato de tests`;
    } else if (h.action === 'unlock-test') {
      title = `desbloqueó un test del contrato`;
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
  const sections = resolveCardSections(card);
  const specChecklist = extractChecklistStats(sections.spec);
  const planStats = extractChecklistStats(sections.plan);
  const logEntries = parseLogTimelineEntries(sections.log);
  const historyTimeline = buildHistoryTimeline(card);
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
                ${entry.at ? `<time>${escapeHtmlText(formatShortDate(entry.at))}</time>` : ''}
              </div>
              <p class="timeline-detail">${escapeHtmlText(entry.text)}</p>
            </div>
          </div>`,
          )
          .join('')
      : '<p class="muted-text">Sin entradas en el log todavía.</p>';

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
              isCardCritical(card, config)
                ? '<span class="chip chip-critical" title="Ticket crítico: requiere tester separado (solver → red → builder)">Crítico</span>'
                : ''
            }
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
        ${renderDorWarning(card)}

        <div class="drawer-section">
          <div class="section-label">Acciones permitidas (owner)</div>
          <div class="action-buttons">${allowedActionsHtml || '<span class="muted-text">Sin transiciones salientes disponibles</span>'}</div>
          ${
            blockedTransitionsHtml
              ? `<div class="blocked-transitions">${blockedTransitionsHtml}</div>`
              : ''
          }
        </div>

        <div class="meta-grid">
          <div><span class="meta-k">Fase</span><span class="meta-v">${fm.phase === null ? 'Sin fase' : `Fase ${fm.phase}`}</span></div>
          <div><span class="meta-k">Épica</span><span class="meta-v">${
            fm.epic
              ? (() => {
                  const epicInfo = state.snapshot?.epics?.find((e) => e.id === fm.epic);
                  return `<span class="mono">${escapeHtmlText(fm.epic)}</span>${epicInfo ? ` · ${escapeHtmlText(epicInfo.title)}` : ''}`;
                })()
              : '—'
          }</span></div>
          <div><span class="meta-k">Rol</span><span class="meta-v inline-v" title="${escapeHtmlText(formatRoleTooltip(fm.role, config))}">${renderRoleIconSvg(fm.role)} ${escapeHtmlText(formatRoleLabel(fm.role))}</span></div>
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

        ${renderTddSection(card)}

        <div class="drawer-section" data-section="spec">
          <div class="section-label-row">
            <span class="section-label">Spec</span>
            ${
              specChecklist.total > 0
                ? `<span class="checklist-counter">Hecho cuando: ${specChecklist.done}/${specChecklist.total}</span>`
                : ''
            }
          </div>
          <div class="markdown-body" data-spec-markdown="1">
            ${
              sections.spec.trim().length > 0
                ? renderMarkdownToHtml(sections.spec, {
                    interactiveChecklist: card.permissions.edit,
                  })
                : '<p class="muted-text">Este ticket no tiene spec todavía.</p>'
            }
          </div>
        </div>

        <div class="drawer-section" data-section="plan">
          <div class="section-label-row">
            <span class="section-label">Plan</span>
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
                : '<p class="muted-text">Sin plan registrado aún.</p>'
            }
          </div>
        </div>

        <div class="drawer-section" data-section="log">
          <div class="section-label">Log (${logEntries.length})</div>
          <div class="timeline">${logTimelineHtml}</div>
          <form id="comment-form" class="comment-form">
            <input
              id="comment-input"
              type="text"
              class="input"
              placeholder="Añadir entrada al log como owner…"
              required
            />
            <button type="submit" class="btn btn-primary btn-sm">Registrar</button>
          </form>
        </div>

        <div class="drawer-section" data-section="report">
          <div class="section-label">Report</div>
          <div class="markdown-body" data-report-markdown="1">
            ${
              sections.report.trim().length > 0
                ? renderMarkdownToHtml(sections.report, { interactiveChecklist: false })
                : '<p class="muted-text">Sin reporte todavía.</p>'
            }
          </div>
        </div>

        <div class="drawer-section" data-section="history">
          <div class="section-label">Historial (${historyTimeline.length})</div>
          <div class="timeline">${historyHtml}</div>
        </div>
      </div>
    </aside>
  `;
}
