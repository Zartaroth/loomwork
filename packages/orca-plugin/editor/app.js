"use strict";
(() => {
  // src/domain/board-logic.ts
  var COMPACT_VIEW_BREAKPOINT_PX = 720;
  function resolveViewMode(surface, viewportWidth) {
    if (surface === "editor") {
      return "kanban";
    }
    if (viewportWidth > 0 && viewportWidth < COMPACT_VIEW_BREAKPOINT_PX) {
      return "list";
    }
    return "kanban";
  }
  function isListGroupCollapsed(status, collapsedGroups) {
    const override = collapsedGroups[status];
    if (override !== void 0) {
      return override;
    }
    return status === "discarded";
  }
  function countActiveDropdownFilters(filters) {
    let count = 0;
    if (filters.role !== "all") count += 1;
    if (filters.area !== "all") count += 1;
    if (filters.type !== "all") count += 1;
    if (filters.priority !== "all") count += 1;
    return count;
  }
  var KANBAN_STATUS_ORDER = [
    "proposed",
    "backlog",
    "ready",
    "planning",
    "plan-review",
    "in-progress",
    "blocked",
    "in-review",
    "done",
    "discarded"
  ];
  var DEFAULT_FILTERS = {
    phase: "all",
    role: "all",
    area: "all",
    type: "all",
    priority: "all",
    search: ""
  };
  var PRIORITY_RANK = {
    alta: 0,
    media: 1,
    baja: 2
  };
  function createEmptyStatusCounts() {
    return {
      proposed: 0,
      backlog: 0,
      ready: 0,
      planning: 0,
      "plan-review": 0,
      "in-progress": 0,
      blocked: 0,
      "in-review": 0,
      done: 0,
      discarded: 0
    };
  }
  function filterTickets(tickets, filters, options = {}) {
    const includePhase = options.includePhase ?? true;
    const query = filters.search.trim().toLowerCase();
    return tickets.filter((item) => {
      const fm = item.frontmatter;
      if (includePhase && filters.phase !== "all" && fm.phase !== filters.phase) {
        return false;
      }
      if (filters.role !== "all" && fm.role !== filters.role) {
        return false;
      }
      if (filters.area !== "all" && !fm.area.includes(filters.area)) {
        return false;
      }
      if (filters.type !== "all" && fm.type !== filters.type) {
        return false;
      }
      if (filters.priority !== "all" && fm.priority !== filters.priority) {
        return false;
      }
      if (query.length > 0) {
        const haystack = [fm.id, fm.title, fm.role, fm.type, fm.branch ?? "", ...fm.area, item.body].join(" ").toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    });
  }
  function sortColumnTickets(tickets) {
    return [...tickets].sort((a, b) => {
      const prioDiff = PRIORITY_RANK[a.frontmatter.priority] - PRIORITY_RANK[b.frontmatter.priority];
      if (prioDiff !== 0) {
        return prioDiff;
      }
      return a.frontmatter.id.localeCompare(b.frontmatter.id);
    });
  }
  function groupTicketsByStatus(tickets) {
    const grouped = {
      proposed: [],
      backlog: [],
      ready: [],
      planning: [],
      "plan-review": [],
      "in-progress": [],
      blocked: [],
      "in-review": [],
      done: [],
      discarded: []
    };
    for (const ticket of tickets) {
      grouped[ticket.frontmatter.status].push(ticket);
    }
    for (const status of KANBAN_STATUS_ORDER) {
      grouped[status] = sortColumnTickets(grouped[status]);
    }
    return grouped;
  }
  function computePhaseSummaries(tickets, phases) {
    const buildSummary = (key, phase, label, shortLabel, subset) => {
      const countsByStatus = createEmptyStatusCounts();
      for (const item of subset) {
        countsByStatus[item.frontmatter.status] += 1;
      }
      const activeTotal = subset.filter(
        (item) => item.frontmatter.status !== "discarded" && item.frontmatter.status !== "proposed"
      ).length;
      const doneCount = countsByStatus.done;
      const denominator = activeTotal > 0 ? activeTotal : subset.length;
      const percent = denominator > 0 ? Math.round(doneCount / denominator * 100) : 0;
      return {
        key,
        phase,
        label,
        shortLabel,
        total: subset.length,
        doneCount,
        percent,
        countsByStatus
      };
    };
    const summaries = [
      buildSummary("all", "all", "Todas las fases", "Todas", tickets)
    ];
    for (const phase of phases) {
      const subset = tickets.filter((item) => item.frontmatter.phase === phase.id);
      summaries.push(
        buildSummary(
          `phase-${phase.id}`,
          phase.id,
          `Fase ${phase.id} \xB7 ${phase.name}`,
          `F${phase.id}`,
          subset
        )
      );
    }
    const unassigned = tickets.filter((item) => item.frontmatter.phase === null);
    if (unassigned.length > 0) {
      summaries.push(buildSummary("phase-null", null, "Sin fase", "Sin fase", unassigned));
    }
    return summaries;
  }
  function extractChecklistStats(body) {
    const items = [];
    const lines = body.split(/\r?\n/);
    let index = 0;
    for (const line of lines) {
      const match = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/.exec(line);
      if (match) {
        items.push({
          index,
          checked: match[1]?.toLowerCase() === "x",
          text: match[2]?.trim() ?? ""
        });
        index += 1;
      }
    }
    const done = items.filter((item) => item.checked).length;
    return { total: items.length, done, items };
  }
  function toggleMarkdownChecklistItem(body, targetIndex) {
    const lines = body.split(/\r?\n/);
    let index = 0;
    const updated = lines.map((line) => {
      const match = /^(\s*[-*]\s+\[)([ xX])(\]\s+.+)$/.exec(line);
      if (!match) {
        return line;
      }
      const current = index;
      index += 1;
      if (current !== targetIndex) {
        return line;
      }
      const nextMark = match[2]?.toLowerCase() === "x" ? " " : "x";
      return `${match[1]}${nextMark}${match[3]}`;
    });
    return updated.join("\n");
  }
  var LOG_TIMELINE_REGEX = /^- (\S+) · ([a-z0-9:-]+) · (.+)$/;
  function parseLogTimelineEntries(logMarkdown) {
    const entries = [];
    for (const rawLine of logMarkdown.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) {
        continue;
      }
      const match = LOG_TIMELINE_REGEX.exec(line);
      if (match?.[1] && match[2] && match[3]) {
        entries.push({ at: match[1], by: match[2], text: match[3].trim() });
      } else {
        entries.push({ at: "", by: "log", text: line.replace(/^-\s*/, "") });
      }
    }
    return entries;
  }
  function resolveCardSections(card) {
    if (card.sections) {
      return card.sections;
    }
    return { spec: card.body, plan: "", log: "", report: "" };
  }

  // src/domain/constants.ts
  var PANEL_TICKET_TYPES = [
    "feature",
    "bug",
    "fix",
    "chore",
    "docs",
    "spike"
  ];
  var PANEL_PROPOSE_TYPES = [
    "feature",
    "bug",
    "fix",
    "chore",
    "docs"
  ];
  var DEFAULT_PANEL_ROLES = [
    "builder",
    "solver",
    "runner",
    "orchestrator",
    "owner"
  ];
  function getConfiguredPanelRoles(config) {
    if (!config?.roster) {
      return [...DEFAULT_PANEL_ROLES];
    }
    const rosterKeys = Object.keys(config.roster).filter((key) => key !== "orchestrator");
    const ordered = [...rosterKeys, "orchestrator", "owner"];
    return [...new Set(ordered)];
  }
  var PANEL_TICKET_SIZES = ["S", "M", "L", "XL"];
  var PANEL_TICKET_PRIORITIES = ["alta", "media", "baja"];

  // src/panel/icons.ts
  var STATUS_META = {
    proposed: { label: "Proposals", shortLabel: "Prop.", tone: "violet" },
    backlog: { label: "Backlog", shortLabel: "Backlog", tone: "neutral" },
    ready: { label: "Ready", shortLabel: "Ready", tone: "blue" },
    planning: { label: "Planning", shortLabel: "Plan.", tone: "blue" },
    "plan-review": { label: "Plan review", shortLabel: "P.Rev.", tone: "amber" },
    "in-progress": { label: "In progress", shortLabel: "Prog.", tone: "accent" },
    blocked: { label: "Blocked", shortLabel: "Block.", tone: "danger" },
    "in-review": { label: "In review", shortLabel: "Review", tone: "amber" },
    done: { label: "Done", shortLabel: "Done", tone: "success" },
    discarded: { label: "Discarded", shortLabel: "Disc.", tone: "muted" }
  };
  function getColumnLabel(status, config) {
    const configured = config?.statuses?.find((item) => item.id === status)?.column?.trim();
    if (configured) {
      return configured;
    }
    return STATUS_META[status].label;
  }
  var TRANSITION_ACTION_LABELS = {
    "proposed->backlog": "Aprobar",
    "proposed->discarded": "Rechazar",
    "backlog->ready": "Marcar listo",
    "ready->backlog": "Devolver a backlog",
    "ready->planning": "Iniciar",
    "planning->plan-review": "Enviar plan a revisi\xF3n",
    "planning->in-progress": "Iniciar ejecuci\xF3n",
    "plan-review->in-progress": "Aprobar plan",
    "plan-review->planning": "Rechazar plan",
    "planning->ready": "Desasignar",
    "plan-review->ready": "Desasignar",
    "in-progress->ready": "Desasignar",
    "blocked->ready": "Desasignar",
    "in-progress->blocked": "Bloquear",
    "blocked->in-progress": "Reanudar",
    "in-progress->in-review": "Enviar a revisi\xF3n",
    "in-review->in-progress": "Pedir cambios",
    "in-review->done": "Marcar hecho",
    "in-progress->done": "Marcar hecho",
    "discarded->backlog": "Reabrir"
  };
  function transitionButtonLabel(from, to, config) {
    if (to === "discarded" && from !== "proposed") {
      return "Descartar";
    }
    return TRANSITION_ACTION_LABELS[`${from}->${to}`] ?? `Mover a ${getColumnLabel(to, config)}`;
  }
  var PRIORITY_LABELS = {
    alta: "Alta",
    media: "Media",
    baja: "Baja"
  };
  function formatRoleLabel(role) {
    if (!role) return "Role";
    return role.split("-").map((part) => part.length > 0 ? part[0].toUpperCase() + part.slice(1) : part).join(" ");
  }
  function formatRoleTooltip(role, config) {
    if (role === "owner") {
      return "Rol: owner (humano)";
    }
    const entry = config?.roster?.[role];
    if (!entry) {
      return `Rol: ${role}`;
    }
    const details = [entry.tool, entry.model, entry.effort ? `effort: ${entry.effort}` : null].filter(
      Boolean
    );
    return details.length > 0 ? `Rol: ${role} (${details.join(" \xB7 ")})` : `Rol: ${role}`;
  }
  function renderRoleIconSvg(role) {
    switch (role) {
      case "builder":
        return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><path d="M8 1.5l1.8 4.7L14.5 8l-4.7 1.8L8 14.5l-1.8-4.7L1.5 8l4.7-1.8z" fill="currentColor"/></svg>';
      case "orchestrator":
        return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>';
      case "solver":
        return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><path d="M3 4.5h10M3 8h7M3 11.5h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
      case "runner":
        return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><path d="M9.5 1.5L4 9h4l-1.5 5.5L12 7H8z" fill="currentColor"/></svg>';
      case "owner":
        return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><circle cx="8" cy="5.2" r="2.7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
      default:
        return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="8" r="1.8" fill="currentColor"/></svg>';
    }
  }
  function renderExpandIconSvg() {
    return '<svg viewBox="0 0 16 16" class="ui-svg" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  function renderFilterIconSvg() {
    return '<svg viewBox="0 0 16 16" class="ui-svg" aria-hidden="true"><path d="M2.5 3.5h11l-4.2 5v4l-2.6-1.3V8.5l-4.2-5z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  }
  function renderChevronIconSvg() {
    return '<svg viewBox="0 0 16 16" class="chevron-svg" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  function escapeHtmlText(value) {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  }
  function formatShortDate(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return iso;
    }
    return new Intl.DateTimeFormat("es-ES", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  }

  // src/panel/card-view.ts
  function getColumnDropEvaluation(draggedCard, targetStatus) {
    const fromStatus = draggedCard.frontmatter.status;
    if (fromStatus === targetStatus) {
      return { allowed: false, reason: "El ticket ya est\xE1 en esta columna." };
    }
    const match = draggedCard.allowedTransitions.find((item) => item.to === targetStatus);
    if (!match) {
      return {
        allowed: false,
        reason: `Transici\xF3n no permitida por la m\xE1quina de estados: "${fromStatus}" \u2192 "${targetStatus}".`
      };
    }
    if (!match.allowed) {
      return {
        allowed: false,
        reason: match.reason ?? "Transici\xF3n no permitida por el n\xFAcleo.",
        spec: match.spec
      };
    }
    return {
      allowed: true,
      reason: match.spec.description,
      spec: match.spec
    };
  }
  function buildTicketBadges(card, state) {
    const fm = card.frontmatter;
    const liveDot = card.liveAgent ? `<span class="live-agent-pill tone-${card.liveAgent.tone}" title="${escapeHtmlText(`${card.liveAgent.title ?? formatRoleLabel(fm.role)}: ${card.liveAgent.label}`)}"><span class="live-dot ${card.liveAgent.pulse ? "is-pulsing" : ""}"></span><span>${escapeHtmlText(card.liveAgent.label)}</span></span>` : "";
    const criticalBadge = isCardCritical(card, state.snapshot?.config) ? `<span class="chip chip-critical" title="Ticket cr\xEDtico: requiere tester separado (solver \u2192 red \u2192 builder)">Cr\xEDtico</span>` : "";
    const epicSummary = fm.epic ? state.snapshot?.epics?.find((e) => e.id === fm.epic) : void 0;
    const epicBadge = fm.epic ? `<span class="chip chip-epic" title="${escapeHtmlText(epicSummary ? `${fm.epic}: ${epicSummary.title}` : fm.epic)}">${escapeHtmlText(fm.epic)}</span>` : "";
    const prBadge = fm.pr ? `<span class="chip chip-pr pr-${card.prStatus?.state ?? "open"}" title="PR #${fm.pr}${card.prStatus ? ` (${card.prStatus.label})` : ""}">#${fm.pr}${card.prStatus ? ` \xB7 ${escapeHtmlText(card.prStatus.label)}` : ""}</span>` : "";
    const depsBadge = card.pendingDepsCount > 0 ? `<span class="chip chip-deps-pending" title="Dependencias pendientes de finalizar">${card.pendingDepsCount} dep.</span>` : fm.deps.length > 0 ? `<span class="chip chip-deps-ok" title="Todas las dependencias est\xE1n hechas">${fm.deps.length} dep. \u2713</span>` : "";
    const areasHtml = fm.area.map((area) => `<span class="chip chip-area">${escapeHtmlText(area)}</span>`).join("");
    return {
      liveDot,
      criticalBadge,
      epicBadge,
      prBadge,
      depsBadge,
      areasHtml,
      dorBadge: renderDorBadge(card)
    };
  }
  function isCardCritical(card, config) {
    const fm = card.frontmatter;
    if (fm.critical === true) {
      return true;
    }
    if (fm.critical === false) {
      return false;
    }
    if (card.dor && typeof card.dor.critical === "boolean") {
      return card.dor.critical;
    }
    const criticalAreas = config?.tdd?.criticalAreas ?? [];
    return fm.area.some((area) => criticalAreas.includes(area));
  }
  function failingDorRules(card) {
    if (card.frontmatter.status !== "ready" || !card.dor || card.dor.ready) {
      return [];
    }
    return card.dor.rules.filter((r) => !r.ok).map((r) => `${r.id}: ${r.message}`);
  }
  function renderDorBadge(card) {
    const failing = failingDorRules(card);
    if (failing.length === 0) {
      return "";
    }
    return `<span class="chip chip-dor-warn" title="${escapeHtmlText(`Fails the Definition of Ready:
${failing.join("\n")}`)}">\u26A0 DoR</span>`;
  }
  function renderWipBadge(wip) {
    const over = wip.over.length > 0;
    const title = over ? `WIP over the limit: ${wip.over.map((v) => `${v.actorKey ?? "total"} ${v.active.length}/${v.limit}`).join(", ")}` : `Active tickets (planning, plan-review, in-progress). Max ${wip.maxActivePerActor} per actor.`;
    return `<span class="wip-badge${over ? " is-over" : ""}" title="${escapeHtmlText(title)}">WIP ${wip.active}/${wip.maxActive}</span>`;
  }
  function renderKanbanCard(card, state) {
    const fm = card.frontmatter;
    const isFocused = state.focusedTicketId === fm.id;
    const isSelected = state.selectedTicketId === fm.id;
    const isDragging = state.draggingTicketId === fm.id;
    const classes = [
      "kanban-card",
      `prio-${fm.priority}`,
      isFocused ? "is-focused" : "",
      isSelected ? "is-selected" : "",
      isDragging ? "is-dragging" : ""
    ].filter(Boolean).join(" ");
    const { liveDot, criticalBadge, epicBadge, prBadge, depsBadge, areasHtml, dorBadge } = buildTicketBadges(card, state);
    return `
    <article
      class="${classes}"
      draggable="true"
      tabindex="0"
      data-ticket-id="${escapeHtmlText(fm.id)}"
      aria-label="${escapeHtmlText(`${fm.id} ${fm.title}`)}"
    >
      <div class="card-top">
        <div class="card-id-group">
          <span class="card-id">${escapeHtmlText(fm.id)}</span>
          <span class="prio-dot prio-${fm.priority}" title="Prioridad ${PRIORITY_LABELS[fm.priority]}"></span>
        </div>
        ${liveDot}
      </div>
      <h3 class="card-title">${escapeHtmlText(fm.title)}</h3>
      <div class="card-meta">
        <span class="chip chip-agent" title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config))}">
          ${renderRoleIconSvg(fm.role)}
          <span>${escapeHtmlText(formatRoleLabel(fm.role))}</span>
        </span>
        <span class="chip chip-size">${escapeHtmlText(fm.size)}</span>
        ${criticalBadge}
        ${epicBadge}
        ${areasHtml}
        ${prBadge}
        ${depsBadge}
        ${dorBadge}
      </div>
    </article>
  `;
  }
  function renderCompactListRow(card, state) {
    const fm = card.frontmatter;
    const isFocused = state.focusedTicketId === fm.id;
    const isSelected = state.selectedTicketId === fm.id;
    const classes = [
      "list-row",
      `prio-${fm.priority}`,
      isFocused ? "is-focused" : "",
      isSelected ? "is-selected" : ""
    ].filter(Boolean).join(" ");
    const { liveDot, criticalBadge, epicBadge, prBadge, depsBadge, dorBadge } = buildTicketBadges(
      card,
      state
    );
    return `
    <article
      class="${classes}"
      tabindex="0"
      data-ticket-id="${escapeHtmlText(fm.id)}"
      aria-label="${escapeHtmlText(`${fm.id} ${fm.title}`)}"
    >
      <div class="list-row-line1">
        <span class="prio-dot prio-${fm.priority}" title="Prioridad ${PRIORITY_LABELS[fm.priority]}"></span>
        <span class="card-id">${escapeHtmlText(fm.id)}</span>
        <span class="list-row-title">${escapeHtmlText(fm.title)}</span>
        ${liveDot}
      </div>
      <div class="list-row-line2">
        <span class="chip chip-agent" title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config))}">
          ${renderRoleIconSvg(fm.role)}
          <span>${escapeHtmlText(formatRoleLabel(fm.role))}</span>
        </span>
        <span class="chip chip-size">${escapeHtmlText(fm.size)}</span>
        ${criticalBadge}
        ${epicBadge}
        ${prBadge}
        ${depsBadge}
        ${dorBadge}
      </div>
    </article>
  `;
  }

  // src/panel/list-view.ts
  function renderCompactListHtml(state, grouped) {
    const groupsHtml = KANBAN_STATUS_ORDER.map((status) => {
      const meta = STATUS_META[status];
      const colLabel = getColumnLabel(status, state.snapshot?.config);
      const items = grouped[status];
      const isCollapsed = isListGroupCollapsed(status, state.collapsedListGroups);
      const rowsHtml = !isCollapsed ? items.length > 0 ? `<div class="list-group-rows">${items.map((card) => renderCompactListRow(card, state)).join("")}</div>` : '<div class="list-group-empty">Sin tickets</div>' : "";
      return `
      <section
        class="list-group${isCollapsed ? " is-collapsed" : ""}"
        data-status-group="${status}"
        aria-label="${escapeHtmlText(colLabel)}"
      >
        <button
          type="button"
          class="list-group-header"
          data-toggle-list-group="${status}"
          aria-expanded="${isCollapsed ? "false" : "true"}"
        >
          <span class="list-group-left">
            ${renderChevronIconSvg()}
            <span class="status-dot tone-${meta.tone}"></span>
            <span class="list-group-title">${escapeHtmlText(colLabel)}</span>
          </span>
          <span class="col-count">${items.length}</span>
        </button>
        ${rowsHtml}
      </section>
    `;
    }).join("");
    return `<main class="compact-list">${groupsHtml}</main>`;
  }

  // src/panel/state.ts
  function createInitialPanelState(options) {
    return {
      surface: options?.surface ?? "panel",
      viewportWidth: options?.viewportWidth ?? 1024,
      loading: true,
      busy: false,
      snapshot: null,
      filters: { ...DEFAULT_FILTERS },
      compactFiltersOpen: false,
      discardedExpanded: false,
      collapsedListGroups: {},
      focusedTicketId: null,
      selectedTicketId: null,
      editorFallbackDrawerOpen: false,
      proposalsOpen: false,
      draggingTicketId: null,
      dragOverColumn: null,
      rejectedDrag: null,
      errorBanner: null,
      modal: { kind: "none" }
    };
  }
  function findTicketCard(state, id) {
    if (!id || !state.snapshot) {
      return null;
    }
    return state.snapshot.tickets.find((item) => item.frontmatter.id === id) ?? null;
  }
  function applyUiStatePatch(state, patch) {
    if (patch.discardedExpanded !== void 0) {
      state.discardedExpanded = patch.discardedExpanded;
    }
    if (patch.collapsedListGroups !== void 0) {
      state.collapsedListGroups = { ...patch.collapsedListGroups };
    }
    if (patch.filters !== void 0) {
      const rawFilters = patch.filters;
      const { agent: _legacyAgent, ...restFilters } = rawFilters;
      state.filters = { ...DEFAULT_FILTERS, ...restFilters };
    }
    if (patch.rejectedDragNotice !== void 0) {
      state.rejectedDrag = patch.rejectedDragNotice;
    }
  }
  function applyPrUpdateToSnapshot(snapshot, event) {
    if (!snapshot) {
      return;
    }
    for (const ticket of snapshot.tickets) {
      const pr = ticket.frontmatter.pr;
      if (pr && event.prStates[pr]) {
        const updatedPr = event.prStates[pr];
        ticket.prStatus = updatedPr;
        if (updatedPr.url) {
          ticket.links = { ...ticket.links, prUrl: updatedPr.url };
        }
      }
    }
  }
  function applyAgentUpdateToSnapshot(snapshot, event) {
    if (!snapshot) {
      return;
    }
    for (const ticket of snapshot.tickets) {
      const id = ticket.frontmatter.id;
      if (id in event.agentsByTicketId) {
        ticket.liveAgent = event.agentsByTicketId[id] ?? null;
      }
      if (id in event.linksByTicketId) {
        const nextLinks = event.linksByTicketId[id];
        if (nextLinks) {
          ticket.links = nextLinks;
        }
      }
    }
  }
  function getVisibleTicketOrder(grouped, statuses, options) {
    const ids = [];
    for (const status of statuses) {
      if (options.mode === "list") {
        if (isListGroupCollapsed(status, options.collapsedListGroups)) {
          continue;
        }
      } else if (status === "discarded" && !options.discardedExpanded) {
        continue;
      }
      for (const card of grouped[status]) {
        ids.push(card.frontmatter.id);
      }
    }
    return ids;
  }

  // src/panel/board-view.ts
  function hasAnyFilter(state) {
    const f = state.filters;
    return f.role !== "all" || f.area !== "all" || f.type !== "all" || f.priority !== "all" || f.search.trim().length > 0;
  }
  function renderFilterSelectsHtml(state) {
    const f = state.filters;
    const roles = getConfiguredPanelRoles(state.snapshot?.config);
    const roleOpts = roles.map(
      (r) => `<option value="${escapeHtmlText(r)}"${f.role === r ? " selected" : ""}>${escapeHtmlText(formatRoleLabel(r))}</option>`
    ).join("");
    const areaOpts = (state.snapshot?.config?.fields.areas ?? []).map((a) => `<option value="${a}"${f.area === a ? " selected" : ""}>${a}</option>`).join("");
    const typeOpts = PANEL_TICKET_TYPES.map(
      (t) => `<option value="${t}"${f.type === t ? " selected" : ""}>${t}</option>`
    ).join("");
    const prioOpts = PANEL_TICKET_PRIORITIES.map(
      (p) => `<option value="${p}"${f.priority === p ? " selected" : ""}>${PRIORITY_LABELS[p]}</option>`
    ).join("");
    return `
    <select id="filter-role" class="select" aria-label="Filtrar por rol">
      <option value="all">Rol: Todos</option>
      ${roleOpts}
    </select>
    <select id="filter-area" class="select" aria-label="Filtrar por \xE1rea">
      <option value="all">\xC1rea: Todas</option>
      ${areaOpts}
    </select>
    <select id="filter-type" class="select" aria-label="Filtrar por tipo">
      <option value="all">Tipo: Todos</option>
      ${typeOpts}
    </select>
    <select id="filter-priority" class="select" aria-label="Filtrar por prioridad">
      <option value="all">Prioridad: Todas</option>
      ${prioOpts}
    </select>
  `;
  }
  function renderSearchInputHtml(state, compact) {
    return `
    <div class="search-wrap">
      <input
        id="board-search"
        type="search"
        class="input search-input"
        value="${escapeHtmlText(state.filters.search)}"
        placeholder="${compact ? "Buscar tickets\u2026" : "Buscar por ID, t\xEDtulo, rama o spec\u2026"}"
        aria-label="Buscar tickets"
      />
      <kbd class="kbd-hint">/</kbd>
    </div>
  `;
  }
  function renderFiltersBar(state, viewMode) {
    const activeAny = hasAnyFilter(state);
    const selectsHtml = renderFilterSelectsHtml(state);
    if (viewMode === "list") {
      const activeDropdowns = countActiveDropdownFilters(state.filters);
      return `
      <div class="compact-filters-wrap">
        <div class="compact-filters-row">
          ${renderSearchInputHtml(state, true)}
          <button
            type="button"
            id="btn-toggle-filters"
            class="btn btn-secondary btn-sm btn-filters-toggle${state.compactFiltersOpen ? " is-active" : ""}"
            aria-expanded="${state.compactFiltersOpen ? "true" : "false"}"
            title="Mostrar u ocultar filtros"
          >
            ${renderFilterIconSvg()}
            <span>Filtros</span>
            ${activeDropdowns > 0 ? `<span class="count-pill is-accent">${activeDropdowns}</span>` : ""}
          </button>
          ${activeAny ? '<button type="button" id="btn-clear-filters" class="btn btn-ghost btn-sm" title="Limpiar filtros">Limpiar</button>' : ""}
        </div>
        ${state.compactFiltersOpen ? `<div class="compact-filters-drawer">${selectsHtml}</div>` : ""}
      </div>
    `;
    }
    return `
    <div class="filters-bar">
      ${renderSearchInputHtml(state, false)}
      ${selectsHtml}
      ${activeAny ? '<button type="button" id="btn-clear-filters" class="btn btn-ghost btn-sm">Limpiar</button>' : ""}
      <div class="shortcuts-legend" title="Atajos de teclado">
        <span><kbd>n</kbd> nuevo</span>
        <span><kbd>j</kbd>/<kbd>k</kbd> navegar</span>
        <span><kbd>\u21B5</kbd> abrir</span>
      </div>
    </div>
  `;
  }
  function renderPhaseBar(state) {
    const snapshot = state.snapshot;
    if (!snapshot || !snapshot.config) {
      return "";
    }
    const filteredWithoutPhase = filterTickets(snapshot.tickets, state.filters, {
      includePhase: false
    });
    const summaries = computePhaseSummaries(filteredWithoutPhase, snapshot.config.phases);
    const activeSummary = summaries.find((item) => item.phase === state.filters.phase) ?? summaries[0];
    const tabsHtml = summaries.map((summary) => {
      const isActive = summary.phase === state.filters.phase;
      const phaseValue = summary.phase === "all" ? "all" : summary.phase === null ? "null" : String(summary.phase);
      return `
        <button
          type="button"
          class="phase-tab${isActive ? " is-active" : ""}"
          data-phase-select="${phaseValue}"
          title="${escapeHtmlText(summary.label)}"
        >
          <span>${escapeHtmlText(summary.shortLabel)}</span>
          <span class="phase-count">${summary.doneCount}/${summary.total}</span>
        </button>
      `;
    }).join("");
    const activeCounts = activeSummary?.countsByStatus;
    const breakdownHtml = activeCounts ? ["ready", "planning", "plan-review", "in-progress", "blocked", "in-review", "done"].filter((s) => activeCounts[s] > 0).map(
      (s) => `<span class="status-pill tone-${STATUS_META[s].tone}">${escapeHtmlText(getColumnLabel(s, snapshot.config))}: ${activeCounts[s]}</span>`
    ).join("") : "";
    return `
    <div class="phase-strip">
      <div class="phase-tabs" role="tablist" aria-label="Fases del proyecto">
        ${tabsHtml}
      </div>
      ${activeSummary ? `
        <div class="phase-progress-wrap">
          <div class="phase-progress-meta">
            <span class="phase-progress-label">${escapeHtmlText(activeSummary.label)}</span>
            <span class="phase-progress-pct">${activeSummary.percent}% completado</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${activeSummary.percent}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill" style="width: ${activeSummary.percent}%"></div>
          </div>
          ${breakdownHtml ? `<div class="phase-breakdown">${breakdownHtml}</div>` : ""}
        </div>` : ""}
    </div>
  `;
  }
  function renderBoardHtml(state) {
    const viewMode = resolveViewMode(state.surface, state.viewportWidth);
    const snapshot = state.snapshot;
    const proposalsCount = snapshot?.tickets.filter((item) => item.frontmatter.status === "proposed").length ?? 0;
    const openBoardBtn = state.surface === "panel" ? `<button
          type="button"
          id="btn-open-board"
          class="btn btn-secondary btn-sm btn-open-board"
          title="Abrir en grande (pesta\xF1a)"
          aria-label="Abrir en grande"
          ${snapshot?.status !== "ready" ? "disabled" : ""}
        >
          ${renderExpandIconSvg()}
          <span class="btn-open-board-label">Abrir en grande</span>
        </button>` : "";
    const headerHtml = `
    <header class="topbar">
      <div class="topbar-left">
        <div class="brand">
          <span class="brand-title">Backlog</span>
          ${snapshot?.status === "ready" ? `<span class="repo-badge" title="${escapeHtmlText(snapshot.backlogDir ?? "")}">${snapshot.source === "setting" ? "Ruta manual" : escapeHtmlText(snapshot.config?.project.name ?? "backlog")}</span>` : ""}
          ${snapshot?.status === "ready" && snapshot.wip ? renderWipBadge(snapshot.wip) : ""}
          ${snapshot && snapshot.checkIssuesCount > 0 ? `<span class="badge-warn" title="Problemas detectados por backlog check">${snapshot.checkIssuesCount} avisos</span>` : ""}
        </div>
      </div>
      <div class="topbar-actions">
        <button
          type="button"
          id="btn-proposals"
          class="btn btn-secondary btn-sm${state.proposalsOpen ? " is-active" : ""}"
        >
          <span>Propuestas</span>
          <span class="count-pill${proposalsCount > 0 ? " is-accent" : ""}">${proposalsCount}</span>
        </button>
        <button type="button" id="btn-new-ticket" class="btn btn-primary btn-sm" ${snapshot?.status !== "ready" ? "disabled" : ""}>
          + Nuevo
        </button>
        ${openBoardBtn}
        <button type="button" id="btn-refresh" class="btn btn-ghost btn-icon" title="Actualizar backlog" aria-label="Actualizar">
          \u21BB
        </button>
      </div>
    </header>
  `;
    if (state.loading && !snapshot) {
      return `
      ${headerHtml}
      <div class="skeleton-board">
        ${Array.from({ length: viewMode === "list" ? 2 : 4 }).map(
        () => `
          <div class="skeleton-col">
            <div class="skeleton-line w-60"></div>
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
          </div>`
      ).join("")}
      </div>
    `;
    }
    if (!snapshot || snapshot.status !== "ready") {
      const isError = snapshot?.status === "error";
      return `
      ${headerHtml}
      <section class="empty-screen">
        <div class="empty-card">
          <h2>${isError ? "No se pudo cargar el backlog" : "Backlog no inicializado"}</h2>
          <p>${escapeHtmlText(snapshot?.errorMessage ?? "Abre un workspace de Fivold con .backlog/ inicializado (pnpm backlog init) o configura una ruta en Ajustes \u2192 Fivold Backlog \u2192 backlogPath.")}</p>
          <div class="empty-actions">
            <button type="button" id="btn-retry-load" class="btn btn-primary btn-sm">Reintentar</button>
          </div>
        </div>
      </section>
    `;
    }
    const filtered = filterTickets(snapshot.tickets, state.filters);
    const grouped = groupTicketsByStatus(filtered);
    const draggedCard = findTicketCard(state, state.draggingTicketId);
    const bannersHtml = [
      state.rejectedDrag ? `<div class="banner banner-danger" role="alert">
          <div class="banner-body">
            <strong>Arrastre rechazado (${escapeHtmlText(state.rejectedDrag.ticketId)}: ${escapeHtmlText(getColumnLabel(state.rejectedDrag.from, snapshot.config))} \u2192 ${escapeHtmlText(getColumnLabel(state.rejectedDrag.to, snapshot.config))})</strong>
            <span>${escapeHtmlText(state.rejectedDrag.reason)}</span>
          </div>
          <button type="button" class="btn-close-banner" data-dismiss-banner="drag" aria-label="Cerrar aviso">\xD7</button>
        </div>` : "",
      state.errorBanner ? `<div class="banner banner-danger" role="alert">
          <div class="banner-body">
            <strong>Operaci\xF3n rechazada</strong>
            <span>${escapeHtmlText(state.errorBanner)}</span>
          </div>
          <button type="button" class="btn-close-banner" data-dismiss-banner="error" aria-label="Cerrar aviso">\xD7</button>
        </div>` : ""
    ].join("");
    const noMatches = snapshot.tickets.length > 0 && filtered.length === 0 ? `<div class="empty-filtered">
          <p>Ning\xFAn ticket coincide con los filtros actuales.</p>
          <button type="button" id="btn-reset-empty" class="btn btn-secondary btn-sm">Restablecer filtros</button>
        </div>` : "";
    if (viewMode === "list") {
      return `
      ${headerHtml}
      ${renderPhaseBar(state)}
      ${renderFiltersBar(state, viewMode)}
      ${bannersHtml}
      ${noMatches}
      ${renderCompactListHtml(state, grouped)}
    `;
    }
    const columnsHtml = KANBAN_STATUS_ORDER.map((status) => {
      const meta = STATUS_META[status];
      const colLabel = getColumnLabel(status, snapshot.config);
      const items = grouped[status];
      const isCollapsed = status === "discarded" && !state.discardedExpanded;
      let dropClass = "";
      let dropOverlay = "";
      if (draggedCard) {
        const evalRes = getColumnDropEvaluation(draggedCard, status);
        if (draggedCard.frontmatter.status === status) {
          dropClass = "drop-origin";
        } else if (evalRes.allowed) {
          dropClass = state.dragOverColumn === status ? "drop-allowed is-over" : "drop-allowed";
          const hint = evalRes.spec?.requiresReason ? "Soltar (pedir\xE1 motivo)" : evalRes.spec?.requiresPr ? "Soltar (pedir\xE1 PR)" : "Soltar aqu\xED";
          dropOverlay = `<div class="drop-hint drop-hint-ok">${hint}</div>`;
        } else {
          dropClass = state.dragOverColumn === status ? "drop-disabled is-over" : "drop-disabled";
          dropOverlay = `<div class="drop-hint drop-hint-no" title="${escapeHtmlText(evalRes.reason)}">${escapeHtmlText(evalRes.reason)}</div>`;
        }
      }
      if (isCollapsed) {
        return `
        <section
          class="kanban-col is-collapsed ${dropClass}"
          data-status-col="${status}"
          aria-label="Columna ${escapeHtmlText(colLabel)} (plegada)"
        >
          <button
            type="button"
            id="btn-toggle-discarded"
            class="collapsed-rail"
            title="Expandir columna ${escapeHtmlText(colLabel)} (${items.length})"
          >
            <span class="col-count">${items.length}</span>
            <span class="collapsed-title">${escapeHtmlText(colLabel)}</span>
          </button>
        </section>
      `;
      }
      const cardsHtml = items.length > 0 ? items.map((card) => renderKanbanCard(card, state)).join("") : '<div class="col-empty">Sin tickets</div>';
      return `
      <section class="kanban-col ${dropClass}" data-status-col="${status}" aria-label="${escapeHtmlText(colLabel)}">
        <div class="col-header">
          <div class="col-title-wrap">
            <span class="status-dot tone-${meta.tone}"></span>
            <h2 class="col-title">${escapeHtmlText(colLabel)}</h2>
          </div>
          <div class="col-header-right">
            <span class="col-count">${items.length}</span>
            ${status === "discarded" ? '<button type="button" id="btn-toggle-discarded" class="btn btn-ghost btn-xs" title="Plegar columna">Plegar</button>' : ""}
          </div>
        </div>
        ${dropOverlay}
        <div class="col-cards">
          ${cardsHtml}
        </div>
      </section>
    `;
    }).join("");
    return `
    ${headerHtml}
    ${renderPhaseBar(state)}
    ${renderFiltersBar(state, viewMode)}
    ${bannersHtml}
    ${noMatches}
    <main class="kanban-board">
      ${columnsHtml}
    </main>
  `;
  }

  // src/domain/markdown.ts
  function escapeHtml(text) {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  }
  function sanitizeHref(raw) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("mailto:")) {
      return trimmed;
    }
    return null;
  }
  function renderInline(raw) {
    let html = escapeHtml(raw);
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    html = html.replace(
      /\[([^\]]+)\]\(((?:[^()\s]+|\([^)]*\))+)\)/g,
      (_m, label, url) => {
        const safeUrl = sanitizeHref(url);
        if (!safeUrl) {
          return label;
        }
        return `<a href="${escapeHtml(safeUrl)}" data-external-href="${escapeHtml(safeUrl)}">${label}</a>`;
      }
    );
    return html;
  }
  function renderMarkdownToHtml(markdown, options = {}) {
    const interactive = options.interactiveChecklist ?? true;
    const lines = markdown.split(/\r?\n/);
    const out = [];
    let inCodeBlock = false;
    let codeLines = [];
    let listType = null;
    let checklistIndex = 0;
    const closeList = () => {
      if (listType) {
        out.push(`</${listType}>`);
        listType = null;
      }
    };
    for (const line of lines) {
      if (line.trim().startsWith("```")) {
        closeList();
        if (!inCodeBlock) {
          inCodeBlock = true;
          codeLines = [];
        } else {
          out.push(`<pre class="md-code"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
          inCodeBlock = false;
          codeLines = [];
        }
        continue;
      }
      if (inCodeBlock) {
        codeLines.push(line);
        continue;
      }
      const trimmed = line.trim();
      if (trimmed.length === 0) {
        closeList();
        continue;
      }
      if (/^---+$/.test(trimmed)) {
        closeList();
        out.push("<hr />");
        continue;
      }
      const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
      if (headingMatch) {
        closeList();
        const level = headingMatch[1]?.length ?? 2;
        const content = headingMatch[2] ?? "";
        out.push(`<h${level}>${renderInline(content)}</h${level}>`);
        continue;
      }
      const quoteMatch = /^>\s?(.*)$/.exec(trimmed);
      if (quoteMatch) {
        closeList();
        out.push(`<blockquote>${renderInline(quoteMatch[1] ?? "")}</blockquote>`);
        continue;
      }
      const checkMatch = /^[-*]\s+\[([ xX])\]\s+(.+)$/.exec(trimmed);
      if (checkMatch) {
        if (listType !== "ul") {
          closeList();
          listType = "ul";
          out.push('<ul class="md-list">');
        }
        const checked = checkMatch[1]?.toLowerCase() === "x";
        const idx = checklistIndex;
        checklistIndex += 1;
        const disabledAttr = interactive ? "" : " disabled";
        const checkedAttr = checked ? " checked" : "";
        const doneClass = checked ? " is-checked" : "";
        out.push(
          `<li class="md-check-item${doneClass}"><label><input type="checkbox" data-checklist-index="${idx}"${checkedAttr}${disabledAttr} /><span>${renderInline(checkMatch[2] ?? "")}</span></label></li>`
        );
        continue;
      }
      const ulMatch = /^[-*]\s+(.+)$/.exec(trimmed);
      if (ulMatch) {
        if (listType !== "ul") {
          closeList();
          listType = "ul";
          out.push('<ul class="md-list">');
        }
        out.push(`<li>${renderInline(ulMatch[1] ?? "")}</li>`);
        continue;
      }
      const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
      if (olMatch) {
        if (listType !== "ol") {
          closeList();
          listType = "ol";
          out.push('<ol class="md-list">');
        }
        out.push(`<li>${renderInline(olMatch[1] ?? "")}</li>`);
        continue;
      }
      closeList();
      out.push(`<p>${renderInline(trimmed)}</p>`);
    }
    if (inCodeBlock) {
      out.push(`<pre class="md-code"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
    }
    closeList();
    return out.join("\n");
  }

  // src/panel/detail-drawer.ts
  function renderDorWarning(card) {
    const failing = failingDorRules(card);
    if (failing.length === 0) {
      return "";
    }
    return `
    <div class="drawer-section dor-warning" role="status">
      <div class="section-label"><span class="chip chip-dor-warn">\u26A0 DoR</span> Fails the Definition of Ready</div>
      <ul class="dor-rules">${failing.map((rule) => `<li>${escapeHtmlText(rule)}</li>`).join("")}</ul>
    </div>`;
  }
  function renderTddSection(card) {
    const tdd = card.frontmatter.tdd;
    if (!tdd) {
      return "";
    }
    const unlocksByFile = new Map((tdd.unlocks ?? []).map((u) => [u.file, u]));
    const verifiedBadge = tdd.verified ? `<span class="tdd-badge tone-${tdd.verified.ok ? "success" : "danger"}">${tdd.verified.ok ? "\u2713 verify ok" : "\u2717 verify flagged"} \xB7 ${escapeHtmlText(formatShortDate(tdd.verified.at))}${tdd.verified.commit ? ` (${escapeHtmlText(tdd.verified.commit.slice(0, 7))})` : ""}</span>` : `<span class="tdd-badge tone-neutral">verify pendiente</span>`;
    const testsHtml = tdd.tests.length > 0 ? `<ul class="tdd-tests-list">${tdd.tests.map((file) => {
      const unlock = unlocksByFile.get(file);
      return `<li><code class="mono">${escapeHtmlText(file)}</code>${unlock ? ` <span class="tdd-unlocked">unlocked (${escapeHtmlText(unlock.reason)})</span>` : ""}</li>`;
    }).join("")}</ul>` : '<span class="muted-text">Sin ficheros de test registrados.</span>';
    const redSha = typeof tdd.red === "string" ? tdd.red : tdd.red.sha;
    const redAuthor = typeof tdd.red === "string" ? "" : ` \xB7 ${escapeHtmlText(tdd.red.by)}${tdd.red.dispatch ? ` (${escapeHtmlText(tdd.red.dispatch)})` : ""}`;
    return `
    <div class="drawer-section tdd-section" data-section="tdd">
      <div class="section-label-row">
        <span class="section-label">Contrato de tests (TDD)</span>
        ${verifiedBadge}
      </div>
      <div class="tdd-card">
        <div class="tdd-meta-row">
          <span class="meta-k">Red commit</span>
          <span><code class="mono" title="${escapeHtmlText(redSha)}">${escapeHtmlText(redSha.slice(0, 7))}</code>${redAuthor ? `<span class="muted-text">${redAuthor}</span>` : ""}</span>
        </div>
        <div class="tdd-tests-block">
          <span class="meta-k">Contract tests (${tdd.tests.length})</span>
          ${testsHtml}
        </div>
      </div>
    </div>`;
  }
  function buildHistoryTimeline(card) {
    const entries = [];
    for (const h of card.frontmatter.history) {
      let title = h.action;
      if (h.action === "create") {
        title = `cre\xF3 el ticket en ${h.to ?? "backlog"}`;
      } else if (h.action === "propose") {
        title = `propuso el ticket`;
      } else if (h.action === "move") {
        title = `movi\xF3 ${h.from ?? "?"} \u2192 ${h.to ?? "?"}`;
      } else if (h.action === "approve") {
        title = `aprob\xF3 la propuesta`;
      } else if (h.action === "reject") {
        title = `rechaz\xF3 la propuesta`;
      } else if (h.action === "assign") {
        title = `asign\xF3 el worker`;
      } else if (h.action === "edit") {
        title = `edit\xF3 la spec/ficha`;
      } else if (h.action === "plan") {
        title = `actualiz\xF3 el plan`;
      } else if (h.action === "task") {
        title = `actualiz\xF3 una tarea del plan`;
      } else if (h.action === "log") {
        title = `registr\xF3 una entrada en el log`;
      } else if (h.action === "report") {
        title = `actualiz\xF3 el reporte`;
      } else if (h.action === "red") {
        title = `registr\xF3 el commit red`;
      } else if (h.action === "verify") {
        title = `verific\xF3 el contrato de tests`;
      } else if (h.action === "unlock-test") {
        title = `desbloque\xF3 un test del contrato`;
      }
      if (h.pr) {
        title += ` (PR #${h.pr})`;
      }
      entries.push({
        at: h.at,
        by: h.by,
        kind: "history",
        title,
        detail: typeof h.reason === "string" ? h.reason : void 0
      });
    }
    entries.sort((a, b) => a.at.localeCompare(b.at));
    return entries;
  }
  function renderDetailDrawerHtml(state) {
    if (state.surface === "editor" && !state.editorFallbackDrawerOpen) {
      return "";
    }
    const card = findTicketCard(state, state.selectedTicketId);
    if (!card) {
      return "";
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
    const allowedActionsHtml = card.allowedTransitions.filter((tr) => tr.allowed).map((tr) => {
      const toneClass = tr.to === "discarded" ? "btn-danger-outline" : tr.to === "done" || tr.to === "in-progress" || tr.to === "backlog" ? "btn-primary" : "btn-secondary";
      return `<button
        type="button"
        class="btn ${toneClass} btn-sm"
        data-transition-to="${tr.to}"
        data-requires-reason="${tr.spec.requiresReason ? "1" : "0"}"
        data-requires-pr="${tr.spec.requiresPr ? "1" : "0"}"
        title="${escapeHtmlText(tr.spec.description)}"
      >${escapeHtmlText(transitionButtonLabel(fm.status, tr.to, config))}</button>`;
    }).join("");
    const blockedTransitionsHtml = card.allowedTransitions.filter((tr) => !tr.allowed).map(
      (tr) => `
      <div class="blocked-transition-row" title="${escapeHtmlText(tr.reason ?? "")}">
        <span class="blocked-target">\u2192 ${escapeHtmlText(getColumnLabel(tr.to, config))}</span>
        <span class="blocked-reason">${escapeHtmlText(tr.reason ?? "No permitido")}</span>
      </div>`
    ).join("");
    const depsHtml = fm.deps.length > 0 ? fm.deps.map((depId) => {
      const dep = byId.get(depId);
      const done = dep?.frontmatter.status === "done";
      const statusText = dep ? getColumnLabel(dep.frontmatter.status, config) : "No encontrada";
      return `<button type="button" class="dep-chip${done ? " is-done" : " is-pending"}" data-open-ticket="${escapeHtmlText(depId)}">
              <span>${done ? "\u2713" : "\u23F3"}</span>
              <span>${escapeHtmlText(depId)}</span>
              <span class="dep-status">${escapeHtmlText(statusText)}</span>
            </button>`;
    }).join("") : '<span class="muted-text">Ninguna</span>';
    const linksHtml = `
    <div class="drawer-links">
      <button
        type="button"
        class="btn btn-secondary btn-xs"
        data-open-pr="${escapeHtmlText(card.links.prUrl ?? "")}"
        ${card.links.prUrl ? "" : 'disabled title="Sin PR enlazado"'}
      >
        ${fm.pr ? `Abrir PR #${fm.pr}` : "Sin PR"}
      </button>
      <button
        type="button"
        class="btn btn-secondary btn-xs"
        data-open-worktree="${escapeHtmlText(card.links.worktreeWorkspaceId ?? "")}"
        ${card.links.worktreeWorkspaceId ? "" : 'disabled title="No hay worktree activo en Orca para esta rama"'}
      >
        Abrir worktree
      </button>
      <button
        type="button"
        class="btn btn-secondary btn-xs"
        data-focus-chat="${escapeHtmlText(card.links.workerTerminalId ?? "")}"
        ${card.links.workerTerminalId ? "" : 'disabled title="No hay terminal activa del worker en Orca"'}
      >
        Chat del worker
      </button>
    </div>
  `;
    const logTimelineHtml = logEntries.length > 0 ? logEntries.map(
      (entry) => `
          <div class="timeline-item kind-comment">
            <div class="timeline-dot"></div>
            <div class="timeline-content">
              <div class="timeline-head">
                <strong>${escapeHtmlText(entry.by)}</strong>
                ${entry.at ? `<time>${escapeHtmlText(formatShortDate(entry.at))}</time>` : ""}
              </div>
              <p class="timeline-detail">${escapeHtmlText(entry.text)}</p>
            </div>
          </div>`
    ).join("") : '<p class="muted-text">Sin entradas en el log todav\xEDa.</p>';
    const historyHtml = historyTimeline.length > 0 ? historyTimeline.map(
      (entry) => `
          <div class="timeline-item kind-${entry.kind}">
            <div class="timeline-dot"></div>
            <div class="timeline-content">
              <div class="timeline-head">
                <strong>${escapeHtmlText(entry.by)}</strong>
                <span>${escapeHtmlText(entry.title)}</span>
                <time>${escapeHtmlText(formatShortDate(entry.at))}</time>
              </div>
              ${entry.detail ? `<p class="timeline-detail">${escapeHtmlText(entry.detail)}</p>` : ""}
            </div>
          </div>`
    ).join("") : '<p class="muted-text">Sin entradas registradas a\xFAn.</p>';
    return `
    <aside class="side-drawer" role="dialog" aria-label="Detalle del ticket ${escapeHtmlText(fm.id)}">
      <div class="drawer-header">
        <div class="drawer-header-top">
          <div class="drawer-badges">
            <span class="card-id">${escapeHtmlText(fm.id)}</span>
            <span class="status-badge tone-${statusMeta.tone}">${escapeHtmlText(statusLabel)}</span>
            ${isCardCritical(card, config) ? '<span class="chip chip-critical" title="Ticket cr\xEDtico: requiere tester separado (solver \u2192 red \u2192 builder)">Cr\xEDtico</span>' : ""}
            ${card.liveAgent ? `<span class="live-agent-pill tone-${card.liveAgent.tone}"><span class="live-dot ${card.liveAgent.pulse ? "is-pulsing" : ""}"></span><span>${escapeHtmlText(card.liveAgent.label)}</span></span>` : ""}
          </div>
          <div class="drawer-header-actions">
            ${state.surface === "panel" ? `<button type="button" id="btn-back-to-list" class="btn btn-secondary btn-xs">${viewMode === "list" ? "\u2190 Volver a la lista" : "\u2190 Volver"}</button>` : ""}
            <button type="button" id="btn-edit-ticket" class="btn btn-ghost btn-xs">Editar</button>
            <button type="button" id="btn-close-drawer" class="btn btn-ghost btn-icon" aria-label="Cerrar detalle">\xD7</button>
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
          ${blockedTransitionsHtml ? `<div class="blocked-transitions">${blockedTransitionsHtml}</div>` : ""}
        </div>

        <div class="meta-grid">
          <div><span class="meta-k">Fase</span><span class="meta-v">${fm.phase === null ? "Sin fase" : `Fase ${fm.phase}`}</span></div>
          <div><span class="meta-k">\xC9pica</span><span class="meta-v">${fm.epic ? (() => {
      const epicInfo = state.snapshot?.epics?.find((e) => e.id === fm.epic);
      return `<span class="mono">${escapeHtmlText(fm.epic)}</span>${epicInfo ? ` \xB7 ${escapeHtmlText(epicInfo.title)}` : ""}`;
    })() : "\u2014"}</span></div>
          <div><span class="meta-k">Rol</span><span class="meta-v inline-v" title="${escapeHtmlText(formatRoleTooltip(fm.role, config))}">${renderRoleIconSvg(fm.role)} ${escapeHtmlText(formatRoleLabel(fm.role))}</span></div>
          <div><span class="meta-k">Tipo</span><span class="meta-v">${escapeHtmlText(fm.type)}</span></div>
          <div><span class="meta-k">Tama\xF1o</span><span class="meta-v">${escapeHtmlText(fm.size)}</span></div>
          <div><span class="meta-k">Prioridad</span><span class="meta-v">${PRIORITY_LABELS[fm.priority]}</span></div>
          <div><span class="meta-k">Rama</span><span class="meta-v mono">${escapeHtmlText(fm.branch ?? "\u2014")}</span></div>
          <div><span class="meta-k">\xC1reas</span><span class="meta-v">${escapeHtmlText(fm.area.join(", "))}</span></div>
          <div><span class="meta-k">Parent</span><span class="meta-v">${fm.parent ? `<button type="button" class="link-inline" data-open-ticket="${escapeHtmlText(fm.parent)}">${escapeHtmlText(fm.parent)}</button>` : "\u2014"}</span></div>
        </div>

        <div class="drawer-section">
          <div class="section-label">Dependencias</div>
          <div class="deps-list">${depsHtml}</div>
        </div>

        ${renderTddSection(card)}

        <div class="drawer-section" data-section="spec">
          <div class="section-label-row">
            <span class="section-label">Spec</span>
            ${specChecklist.total > 0 ? `<span class="checklist-counter">Hecho cuando: ${specChecklist.done}/${specChecklist.total}</span>` : ""}
          </div>
          <div class="markdown-body" data-spec-markdown="1">
            ${sections.spec.trim().length > 0 ? renderMarkdownToHtml(sections.spec, {
      interactiveChecklist: card.permissions.edit
    }) : '<p class="muted-text">Este ticket no tiene spec todav\xEDa.</p>'}
          </div>
        </div>

        <div class="drawer-section" data-section="plan">
          <div class="section-label-row">
            <span class="section-label">Plan</span>
            ${planStats.total > 0 ? `<span class="checklist-counter">${planStats.done}/${planStats.total}</span>` : ""}
          </div>
          <div class="markdown-body" data-plan-markdown="1">
            ${sections.plan.trim().length > 0 ? renderMarkdownToHtml(sections.plan, { interactiveChecklist: false }) : '<p class="muted-text">Sin plan registrado a\xFAn.</p>'}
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
              placeholder="A\xF1adir entrada al log como owner\u2026"
              required
            />
            <button type="submit" class="btn btn-primary btn-sm">Registrar</button>
          </form>
        </div>

        <div class="drawer-section" data-section="report">
          <div class="section-label">Report</div>
          <div class="markdown-body" data-report-markdown="1">
            ${sections.report.trim().length > 0 ? renderMarkdownToHtml(sections.report, { interactiveChecklist: false }) : '<p class="muted-text">Sin reporte todav\xEDa.</p>'}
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

  // src/panel/actions.ts
  function parsePhaseInput(raw) {
    if (raw === "null" || raw === "") {
      return null;
    }
    const num = Number(raw);
    if (num >= 0 && Number.isInteger(num)) {
      return num;
    }
    return null;
  }
  function ticketIdRegex(config) {
    return new RegExp(`^${config?.project.ticketPrefix ?? "[A-Z][A-Z0-9]{1,9}"}-\\d{4,}$`);
  }
  function parseDepsInput(raw, config) {
    const idRegex = ticketIdRegex(config);
    return raw.split(/[\s,]+/).map((item) => item.trim().toUpperCase()).filter((item) => idRegex.test(item));
  }
  function parseTicketFormPayload(form, config) {
    const data = new FormData(form);
    const mode = form.dataset.mode === "edit" ? "edit" : "create";
    const areas = data.getAll("area").map(String);
    const branchRaw = String(data.get("branch") ?? "").trim();
    const specText = String(data.get("body") ?? "");
    const base = {
      title: String(data.get("title") ?? "").trim(),
      type: String(data.get("type") ?? "feature"),
      phase: parsePhaseInput(String(data.get("phase") ?? "0")),
      area: areas,
      role: String(data.get("role") ?? "builder"),
      size: String(data.get("size") ?? "M"),
      priority: String(data.get("priority") ?? "media"),
      deps: parseDepsInput(String(data.get("deps") ?? ""), config),
      branch: branchRaw.length > 0 ? branchRaw : null,
      spec: specText,
      body: specText
    };
    if (mode === "edit") {
      return {
        ...base,
        id: form.dataset.ticketId
      };
    }
    return base;
  }
  function parseConvertProposalPayload(form, config) {
    const data = new FormData(form);
    const areas = data.getAll("area").map(String);
    const parentRaw = String(data.get("parent") ?? "").trim().toUpperCase();
    return {
      id: form.dataset.ticketId,
      parent: ticketIdRegex(config).test(parentRaw) ? parentRaw : null,
      type: String(data.get("type") ?? "feature"),
      phase: parsePhaseInput(String(data.get("phase") ?? "0")),
      area: areas,
      role: String(data.get("role") ?? "builder"),
      size: String(data.get("size") ?? "M"),
      priority: String(data.get("priority") ?? "media"),
      markReady: data.get("markReady") === "on"
    };
  }
  function applyDragStylesOnDom(root, state) {
    const draggedCard = findTicketCard(state, state.draggingTicketId);
    if (!draggedCard) {
      return;
    }
    const cols = root.querySelectorAll("[data-status-col]");
    for (const col of cols) {
      const status = col.dataset.statusCol;
      if (!status) {
        continue;
      }
      const existingHint = col.querySelector(".drop-hint");
      existingHint?.remove();
      col.classList.remove("drop-origin", "drop-allowed", "drop-disabled", "is-over");
      if (draggedCard.frontmatter.status === status) {
        col.classList.add("drop-origin");
        continue;
      }
      const match = draggedCard.allowedTransitions.find((item) => item.to === status);
      const allowed = Boolean(match?.allowed);
      const reason = match ? match.reason ?? match.spec.description : `Transici\xF3n no permitida por la m\xE1quina de estados: "${draggedCard.frontmatter.status}" \u2192 "${status}".`;
      const hintEl = document.createElement("div");
      if (allowed) {
        col.classList.add("drop-allowed");
        hintEl.className = "drop-hint drop-hint-ok";
        hintEl.textContent = match?.spec.requiresReason ? "Soltar (pedir\xE1 motivo)" : match?.spec.requiresPr ? "Soltar (pedir\xE1 PR)" : "Soltar aqu\xED";
      } else {
        col.classList.add("drop-disabled");
        hintEl.className = "drop-hint drop-hint-no";
        hintEl.textContent = reason;
        hintEl.title = reason;
      }
      const header = col.querySelector(".col-header");
      if (header && header.parentElement === col) {
        header.insertAdjacentElement("afterend", hintEl);
      } else if (!col.classList.contains("is-collapsed")) {
        col.prepend(hintEl);
      }
    }
  }
  function clearDragStylesOnDom(root) {
    const cols = root.querySelectorAll("[data-status-col]");
    for (const col of cols) {
      col.classList.remove("drop-origin", "drop-allowed", "drop-disabled", "is-over");
      col.querySelector(".drop-hint")?.remove();
    }
    const draggingCards = root.querySelectorAll(".kanban-card.is-dragging");
    for (const card of draggingCards) {
      card.classList.remove("is-dragging");
    }
  }

  // src/panel/input-events.ts
  function bindDragAndKeyboardEvents(root, state, handlers) {
    const { render, triggerTransition, selectTicket, syncUiState } = handlers;
    root.addEventListener("dragstart", (event) => {
      const cardEl = event.target?.closest(
        ".kanban-card[data-ticket-id]"
      );
      if (!cardEl) {
        return;
      }
      const ticketId = cardEl.dataset.ticketId;
      if (!ticketId) {
        return;
      }
      state.draggingTicketId = ticketId;
      cardEl.classList.add("is-dragging");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", ticketId);
      }
      requestAnimationFrame(() => applyDragStylesOnDom(root, state));
    });
    root.addEventListener("dragover", (event) => {
      const colEl = event.target?.closest("[data-status-col]");
      if (!colEl || !state.draggingTicketId) {
        return;
      }
      event.preventDefault();
      const status = colEl.dataset.statusCol;
      if (!status || state.dragOverColumn === status) {
        return;
      }
      state.dragOverColumn = status;
      for (const col of root.querySelectorAll("[data-status-col]")) {
        col.classList.toggle("is-over", col.dataset.statusCol === status);
      }
    });
    root.addEventListener("drop", (event) => {
      const colEl = event.target?.closest("[data-status-col]");
      if (!colEl || !state.draggingTicketId) {
        return;
      }
      event.preventDefault();
      const targetStatus = colEl.dataset.statusCol;
      const ticketId = state.draggingTicketId;
      state.draggingTicketId = null;
      state.dragOverColumn = null;
      clearDragStylesOnDom(root);
      if (targetStatus) {
        triggerTransition(ticketId, targetStatus);
      }
    });
    root.addEventListener("dragend", () => {
      state.draggingTicketId = null;
      state.dragOverColumn = null;
      clearDragStylesOnDom(root);
    });
    document.addEventListener("keydown", (event) => {
      const target = event.target;
      const isTyping = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || Boolean(target?.isContentEditable);
      if (event.key === "Escape") {
        if (state.modal.kind !== "none") {
          state.modal = { kind: "none" };
          render();
        } else if (state.selectedTicketId) {
          selectTicket(null);
        } else if (state.proposalsOpen) {
          state.proposalsOpen = false;
          void syncUiState({});
          render();
        } else if (isTyping && target) {
          target.blur();
        }
        return;
      }
      if (isTyping || state.modal.kind !== "none") {
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("board-search")?.focus();
        return;
      }
      if (event.key === "n") {
        event.preventDefault();
        if (state.snapshot?.status === "ready") {
          state.modal = { kind: "create" };
          render();
        }
        return;
      }
      if (event.key === "j" || event.key === "k" || event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!state.snapshot) {
          return;
        }
        event.preventDefault();
        const filtered = filterTickets(state.snapshot.tickets, state.filters);
        const grouped = groupTicketsByStatus(filtered);
        const mode = resolveViewMode(state.surface, state.viewportWidth);
        const order = getVisibleTicketOrder(grouped, KANBAN_STATUS_ORDER, {
          mode,
          discardedExpanded: state.discardedExpanded,
          collapsedListGroups: state.collapsedListGroups
        });
        if (order.length === 0) {
          return;
        }
        const delta = event.key === "j" || event.key === "ArrowDown" ? 1 : -1;
        const currentIdx = state.focusedTicketId ? order.indexOf(state.focusedTicketId) : -1;
        const nextIdx = currentIdx === -1 ? delta > 0 ? 0 : order.length - 1 : (currentIdx + delta + order.length) % order.length;
        state.focusedTicketId = order[nextIdx] ?? null;
        render();
        if (state.focusedTicketId) {
          root.querySelector(`[data-ticket-id="${state.focusedTicketId}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
        return;
      }
      if (event.key === "Enter" && state.focusedTicketId) {
        event.preventDefault();
        selectTicket(state.focusedTicketId);
      }
    });
  }

  // src/panel/events.ts
  function bindPanelEvents(root, state, orcaApi, handlers) {
    const { render, refreshBacklog, executeMutation, triggerTransition, selectTicket, syncUiState } = handlers;
    let searchSyncTimer = null;
    root.addEventListener("click", (event) => {
      const target = event.target;
      if (!target) {
        return;
      }
      const externalLink = target.closest("[data-external-href]");
      if (externalLink) {
        event.preventDefault();
        const href = externalLink.dataset.externalHref;
        if (href && orcaApi.shell) {
          void orcaApi.shell.openExternal(href);
        }
        return;
      }
      if (target.closest("#btn-refresh") || target.closest("#btn-retry-load")) {
        void refreshBacklog();
        return;
      }
      if (target.closest("#btn-open-board")) {
        void orcaApi.plugin.request("backlog.openBoard").then((res) => {
          if (!res.ok) {
            state.errorBanner = res.error ?? "No se pudo abrir el tablero en una pesta\xF1a.";
            render();
          }
        }).catch((error) => {
          state.errorBanner = error instanceof Error ? error.message : String(error);
          render();
        });
        return;
      }
      if (target.closest("#btn-toggle-filters")) {
        state.compactFiltersOpen = !state.compactFiltersOpen;
        render();
        return;
      }
      const groupToggleBtn = target.closest("[data-toggle-list-group]");
      if (groupToggleBtn) {
        const status = groupToggleBtn.dataset.toggleListGroup;
        if (status) {
          const currentCollapsed = isListGroupCollapsed(status, state.collapsedListGroups);
          state.collapsedListGroups = {
            ...state.collapsedListGroups,
            [status]: !currentCollapsed
          };
          void syncUiState({ collapsedListGroups: state.collapsedListGroups });
          render();
        }
        return;
      }
      if (target.closest("#btn-new-ticket")) {
        state.modal = { kind: "create" };
        render();
        return;
      }
      if (target.closest("#btn-proposals")) {
        state.proposalsOpen = !state.proposalsOpen;
        if (state.proposalsOpen && state.selectedTicketId) {
          selectTicket(null);
          return;
        }
        void syncUiState({});
        render();
        return;
      }
      if (target.closest("#btn-close-proposals")) {
        state.proposalsOpen = false;
        void syncUiState({});
        render();
        return;
      }
      if (target.closest("#btn-clear-filters") || target.closest("#btn-reset-empty")) {
        state.filters = { ...DEFAULT_FILTERS };
        void syncUiState({ filters: state.filters });
        render();
        return;
      }
      if (target.closest("#btn-toggle-discarded")) {
        state.discardedExpanded = !state.discardedExpanded;
        void syncUiState({});
        render();
        return;
      }
      const dismiss = target.closest("[data-dismiss-banner]");
      if (dismiss) {
        if (dismiss.dataset.dismissBanner === "drag") {
          state.rejectedDrag = null;
          void syncUiState({ rejectedDragNotice: null });
        } else {
          state.errorBanner = null;
        }
        render();
        return;
      }
      const phaseBtn = target.closest("[data-phase-select]");
      if (phaseBtn) {
        const val = phaseBtn.dataset.phaseSelect ?? "all";
        state.filters.phase = val === "all" ? "all" : parsePhaseInput(val);
        void syncUiState({ filters: state.filters });
        render();
        return;
      }
      if (target.closest("#btn-close-drawer") || target.closest("#btn-back-to-list")) {
        selectTicket(null);
        return;
      }
      if (target.closest("#btn-edit-ticket") && state.selectedTicketId) {
        state.modal = { kind: "edit", ticketId: state.selectedTicketId };
        render();
        return;
      }
      if (target.closest("[data-close-modal]") || target.matches("[data-modal-backdrop]")) {
        state.modal = { kind: "none" };
        render();
        return;
      }
      const openTicketBtn = target.closest("[data-open-ticket]");
      if (openTicketBtn) {
        const id = openTicketBtn.dataset.openTicket;
        if (id) {
          selectTicket(id);
        }
        return;
      }
      const openPrBtn = target.closest("[data-open-pr]");
      if (openPrBtn) {
        const url = openPrBtn.dataset.openPr;
        if (url && orcaApi.shell) {
          void orcaApi.shell.openExternal(url);
        }
        return;
      }
      const openWtBtn = target.closest("[data-open-worktree]");
      if (openWtBtn) {
        const wsId = openWtBtn.dataset.openWorktree;
        if (wsId) {
          void orcaApi.plugin.request("backlog.openWorktree", { workspaceId: wsId });
        }
        return;
      }
      const focusChatBtn = target.closest("[data-focus-chat]");
      if (focusChatBtn) {
        const termId = focusChatBtn.dataset.focusChat;
        if (termId) {
          void orcaApi.plugin.request("backlog.focusWorkerChat", { terminalId: termId });
        }
        return;
      }
      const transitionBtn = target.closest("[data-transition-to]");
      if (transitionBtn && state.selectedTicketId) {
        const to = transitionBtn.dataset.transitionTo;
        if (to) {
          triggerTransition(state.selectedTicketId, to);
        }
        return;
      }
      const approveBtn = target.closest("[data-proposal-approve]");
      if (approveBtn) {
        const id = approveBtn.dataset.proposalApprove;
        if (id) {
          void executeMutation("backlog.approve", { id });
        }
        return;
      }
      const rejectBtn = target.closest("[data-proposal-reject]");
      if (rejectBtn) {
        const id = rejectBtn.dataset.proposalReject;
        if (id) {
          state.modal = {
            kind: "transition",
            ticketId: id,
            from: "proposed",
            to: "discarded",
            requiresReason: true,
            requiresPr: false,
            defaultPr: null,
            defaultBranch: null
          };
          render();
        }
        return;
      }
      const convertBtn = target.closest("[data-proposal-convert]");
      if (convertBtn) {
        const id = convertBtn.dataset.proposalConvert;
        if (id) {
          state.modal = { kind: "convert-proposal", ticketId: id };
          render();
        }
        return;
      }
      const cardEl = target.closest("[data-ticket-id]");
      if (cardEl && (cardEl.classList.contains("kanban-card") || cardEl.classList.contains("list-row"))) {
        const id = cardEl.dataset.ticketId;
        if (id) {
          selectTicket(id);
        }
      }
    });
    root.addEventListener("input", (event) => {
      const target = event.target;
      if (target?.id === "board-search") {
        state.filters.search = target.value;
        const cursorPos = target.selectionStart ?? target.value.length;
        if (searchSyncTimer) {
          clearTimeout(searchSyncTimer);
        }
        searchSyncTimer = setTimeout(() => {
          searchSyncTimer = null;
          void syncUiState({ filters: state.filters });
        }, 150);
        render();
        const restored = document.getElementById("board-search");
        if (restored) {
          restored.focus();
          restored.setSelectionRange(cursorPos, cursorPos);
        }
      }
    });
    root.addEventListener("change", (event) => {
      const target = event.target;
      if (!target) {
        return;
      }
      if (target instanceof HTMLSelectElement) {
        if (target.id === "filter-role") {
          state.filters.role = target.value;
        } else if (target.id === "filter-area") {
          state.filters.area = target.value;
        } else if (target.id === "filter-type") {
          state.filters.type = target.value;
        } else if (target.id === "filter-priority") {
          state.filters.priority = target.value;
        }
        void syncUiState({ filters: state.filters });
        render();
        return;
      }
      if (target instanceof HTMLInputElement && target.type === "checkbox" && target.dataset.checklistIndex !== void 0 && target.closest("[data-spec-markdown]") && state.selectedTicketId) {
        const card = findTicketCard(state, state.selectedTicketId);
        const idx = Number(target.dataset.checklistIndex);
        if (card && Number.isInteger(idx)) {
          const currentSpec = card.sections?.spec ?? card.body;
          const nextSpec = toggleMarkdownChecklistItem(currentSpec, idx);
          void executeMutation("backlog.edit", { id: card.frontmatter.id, spec: nextSpec });
        }
      }
    });
    root.addEventListener("submit", (event) => {
      const form = event.target;
      if (!form) {
        return;
      }
      event.preventDefault();
      if (form.id === "comment-form" && state.selectedTicketId) {
        const input = form.querySelector("#comment-input");
        const text = input?.value.trim() ?? "";
        if (text.length > 0) {
          void executeMutation("backlog.comment", { id: state.selectedTicketId, text });
        }
        return;
      }
      if (form.id === "modal-transition-form" && state.modal.kind === "transition") {
        const data = new FormData(form);
        const reason = String(data.get("reason") ?? "").trim();
        const prRaw = String(data.get("pr") ?? "").trim();
        const branchRaw = String(data.get("branch") ?? "").trim();
        const prNum = prRaw ? Number(prRaw) : void 0;
        void executeMutation(
          "backlog.move",
          {
            id: state.modal.ticketId,
            to: state.modal.to,
            reason: reason || void 0,
            pr: prNum,
            branch: branchRaw || void 0
          },
          { closeModal: true }
        );
        return;
      }
      if (form.id === "modal-ticket-form") {
        const payload = parseTicketFormPayload(form, state.snapshot?.config ?? null);
        const method = form.dataset.mode === "edit" ? "backlog.edit" : "backlog.create";
        void executeMutation(method, payload, { closeModal: true });
        return;
      }
      if (form.id === "modal-convert-form") {
        const payload = parseConvertProposalPayload(form, state.snapshot?.config ?? null);
        void executeMutation("backlog.convertProposal", payload, { closeModal: true });
      }
    });
    bindDragAndKeyboardEvents(root, state, {
      render,
      triggerTransition,
      selectTicket,
      syncUiState
    });
  }

  // src/panel/modals.ts
  var DEFAULT_SPEC_TEMPLATE = `## Objetivo
Describe en 2-4 l\xEDneas qu\xE9 tiene que existir o funcionar al acabar.

## Contexto que leer
- 

## Cambios
1. 

## Hecho cuando
- [ ] Lint, typecheck y pruebas en verde
- [ ] PR abierto contra develop
`;
  function renderPhaseOptions(selected, phases) {
    const opts = [`<option value="null"${selected === null ? " selected" : ""}>Sin fase</option>`];
    for (const phase of phases) {
      opts.push(
        `<option value="${phase.id}"${selected === phase.id ? " selected" : ""}>Fase ${phase.id} \xB7 ${escapeHtmlText(phase.name)}</option>`
      );
    }
    return opts.join("");
  }
  function renderAreaCheckboxes(selected, areas) {
    return areas.map(
      (area) => `
    <label class="area-check">
      <input type="checkbox" name="area" value="${area}"${selected.includes(area) ? " checked" : ""} />
      <span>${area}</span>
    </label>`
    ).join("");
  }
  function renderModalHtml(state) {
    const modal = state.modal;
    if (modal.kind === "none") {
      return "";
    }
    const phases = state.snapshot?.config?.phases ?? [];
    const areas = state.snapshot?.config?.fields.areas ?? [];
    const roles = getConfiguredPanelRoles(state.snapshot?.config);
    const defaultRole = roles.includes("builder") ? "builder" : roles[0] ?? "orchestrator";
    const prefix = state.snapshot?.config?.project.ticketPrefix ?? "ID";
    if (modal.kind === "transition") {
      return `
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card" role="dialog" aria-label="Confirmar transici\xF3n">
          <div class="modal-header">
            <h3>${escapeHtmlText(modal.ticketId)}: ${escapeHtmlText(getColumnLabel(modal.from, state.snapshot?.config))} \u2192 ${escapeHtmlText(getColumnLabel(modal.to, state.snapshot?.config))}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1">\xD7</button>
          </div>
          <form id="modal-transition-form" class="modal-form">
            ${modal.requiresReason ? `<label class="field">
                    <span>Motivo obligatorio</span>
                    <textarea name="reason" class="textarea" rows="3" required placeholder="Explica el motivo de esta transici\xF3n\u2026"></textarea>
                  </label>` : ""}
            ${modal.requiresPr ? `<label class="field">
                    <span>N\xFAmero de PR</span>
                    <input name="pr" type="number" min="1" class="input" required value="${modal.defaultPr ?? ""}" placeholder="Ej. 26" />
                  </label>
                  <label class="field">
                    <span>Rama (opcional)</span>
                    <input name="branch" type="text" class="input" value="${escapeHtmlText(modal.defaultBranch ?? "")}" placeholder="feature/..." />
                  </label>` : ""}
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">Cancelar</button>
              <button type="submit" class="btn btn-primary btn-sm">Confirmar</button>
            </div>
          </form>
        </div>
      </div>
    `;
    }
    if (modal.kind === "create" || modal.kind === "edit") {
      const existing = modal.kind === "edit" ? findTicketCard(state, modal.ticketId) : null;
      const fm = existing?.frontmatter;
      const defaultPhase = fm?.phase !== void 0 ? fm.phase : typeof state.filters.phase === "number" ? state.filters.phase : phases[0]?.id ?? null;
      return `
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card modal-lg" role="dialog" aria-label="${modal.kind === "create" ? "Nuevo ticket" : `Editar ${fm?.id ?? ""}`}">
          <div class="modal-header">
            <h3>${modal.kind === "create" ? "Crear ticket en backlog" : `Editar ${escapeHtmlText(fm?.id ?? "")}`}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1">\xD7</button>
          </div>
          <form id="modal-ticket-form" data-mode="${modal.kind}" data-ticket-id="${escapeHtmlText(fm?.id ?? "")}" class="modal-form">
            <label class="field">
              <span>T\xEDtulo</span>
              <input name="title" type="text" class="input" required value="${escapeHtmlText(fm?.title ?? "")}" placeholder="T\xEDtulo breve y claro del ticket" />
            </label>
            <div class="form-grid-3">
              <label class="field">
                <span>Tipo</span>
                <select name="type" class="select">
                  ${PANEL_TICKET_TYPES.map((t) => `<option value="${t}"${(fm?.type ?? "feature") === t ? " selected" : ""}>${t}</option>`).join("")}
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
                  ${roles.map((r) => `<option value="${escapeHtmlText(r)}" title="${escapeHtmlText(formatRoleTooltip(r, state.snapshot?.config))}"${(fm?.role ?? defaultRole) === r ? " selected" : ""}>${escapeHtmlText(formatRoleLabel(r))}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>Tama\xF1o</span>
                <select name="size" class="select">
                  ${PANEL_TICKET_SIZES.map((s) => `<option value="${s}"${(fm?.size ?? "M") === s ? " selected" : ""}>${s}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>Prioridad</span>
                <select name="priority" class="select">
                  ${PANEL_TICKET_PRIORITIES.map((p) => `<option value="${p}"${(fm?.priority ?? "media") === p ? " selected" : ""}>${PRIORITY_LABELS[p]}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>Rama (opcional)</span>
                <input name="branch" type="text" class="input" value="${escapeHtmlText(fm?.branch ?? "")}" placeholder="feature/..." />
              </label>
            </div>
            <div class="field">
              <span>\xC1reas</span>
              <div class="area-checks">${renderAreaCheckboxes(fm?.area ?? [], areas)}</div>
            </div>
            <label class="field">
              <span>Dependencias (IDs separados por coma)</span>
              <input name="deps" type="text" class="input" value="${escapeHtmlText((fm?.deps ?? []).join(", "))}" placeholder="${prefix}-0001, ${prefix}-0002" />
            </label>
            <label class="field">
              <span>Spec (Markdown)</span>
              <textarea name="body" class="textarea mono-textarea" rows="8">${escapeHtmlText(existing ? existing.sections?.spec ?? existing.body : DEFAULT_SPEC_TEMPLATE)}</textarea>
            </label>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">Cancelar</button>
              <button type="submit" class="btn btn-primary btn-sm">${modal.kind === "create" ? "Crear ticket" : "Guardar cambios"}</button>
            </div>
          </form>
        </div>
      </div>
    `;
    }
    if (modal.kind === "convert-proposal") {
      const card = findTicketCard(state, modal.ticketId);
      if (!card) {
        return "";
      }
      const fm = card.frontmatter;
      return `
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card" role="dialog" aria-label="Convertir propuesta en subticket">
          <div class="modal-header">
            <h3>Convertir ${escapeHtmlText(fm.id)} en subticket</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1">\xD7</button>
          </div>
          <form id="modal-convert-form" data-ticket-id="${escapeHtmlText(fm.id)}" class="modal-form">
            <label class="field">
              <span>Ticket padre (parent)</span>
              <input name="parent" type="text" class="input" value="${escapeHtmlText(fm.parent ?? "")}" placeholder="${prefix}-0003" />
            </label>
            <div class="form-grid-3">
              <label class="field">
                <span>Tipo</span>
                <select name="type" class="select">
                  ${PANEL_PROPOSE_TYPES.map((t) => `<option value="${t}"${fm.type === t ? " selected" : ""}>${t}</option>`).join("")}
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
                  ${roles.map((r) => `<option value="${escapeHtmlText(r)}" title="${escapeHtmlText(formatRoleTooltip(r, state.snapshot?.config))}"${fm.role === r ? " selected" : ""}>${escapeHtmlText(formatRoleLabel(r))}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>Tama\xF1o</span>
                <select name="size" class="select">
                  ${PANEL_TICKET_SIZES.map((s) => `<option value="${s}"${fm.size === s ? " selected" : ""}>${s}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>Prioridad</span>
                <select name="priority" class="select">
                  ${PANEL_TICKET_PRIORITIES.map((p) => `<option value="${p}"${fm.priority === p ? " selected" : ""}>${PRIORITY_LABELS[p]}</option>`).join("")}
                </select>
              </label>
            </div>
            <div class="field">
              <span>\xC1reas</span>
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
    return "";
  }

  // src/panel/proposals-tray.ts
  function renderProposalsTrayHtml(state) {
    if (!state.proposalsOpen || !state.snapshot) {
      return "";
    }
    const proposals = state.snapshot.tickets.filter((item) => item.frontmatter.status === "proposed");
    const itemsHtml = proposals.length > 0 ? proposals.map((card) => {
      const fm = card.frontmatter;
      const specText = card.sections?.spec ?? card.body;
      const excerpt = specText.replace(/^#+\s*/gm, "").replace(/^\s*[-*]\s+\[[ xX]\]\s+/gm, "\u2022 ").replace(/\s+/g, " ").trim().slice(0, 180);
      return `
            <article class="proposal-item">
              <div class="proposal-top">
                <div class="proposal-ids">
                  <span class="card-id">${escapeHtmlText(fm.id)}</span>
                  <span class="chip">${escapeHtmlText(fm.type)}</span>
                  <span class="chip">${PRIORITY_LABELS[fm.priority]}</span>
                  ${fm.parent ? `<button type="button" class="link-inline" data-open-ticket="${escapeHtmlText(fm.parent)}">desde ${escapeHtmlText(fm.parent)}</button>` : ""}
                </div>
                <span class="muted-text">${escapeHtmlText(fm.created.by)} \xB7 ${escapeHtmlText(formatShortDate(fm.created.at))}</span>
              </div>
              <h3 class="proposal-title">${escapeHtmlText(fm.title)}</h3>
              <div class="proposal-meta">
                <span title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config))}">Rol sugerido: <strong>${escapeHtmlText(formatRoleLabel(fm.role))}</strong></span>
                <span>\xC1reas: ${escapeHtmlText(fm.area.join(", "))}</span>
                <span>Tama\xF1o: ${escapeHtmlText(fm.size)}</span>
              </div>
              ${excerpt ? `<p class="proposal-excerpt">${escapeHtmlText(excerpt)}${specText.length > 180 ? "\u2026" : ""}</p>` : ""}
              <div class="proposal-actions">
                <button type="button" class="btn btn-primary btn-xs" data-proposal-approve="${escapeHtmlText(fm.id)}">Aprobar</button>
                <button type="button" class="btn btn-secondary btn-xs" data-proposal-convert="${escapeHtmlText(fm.id)}">Convertir en subticket</button>
                <button type="button" class="btn btn-danger-outline btn-xs" data-proposal-reject="${escapeHtmlText(fm.id)}">Rechazar</button>
                <button type="button" class="btn btn-ghost btn-xs" data-open-ticket="${escapeHtmlText(fm.id)}">Ver spec</button>
              </div>
            </article>
          `;
    }).join("") : `<div class="empty-proposals">
          <p>No hay propuestas pendientes de revisi\xF3n.</p>
          <span class="muted-text">Cuando un worker ejecute <code>pnpm backlog propose</code> aparecer\xE1n aqu\xED.</span>
        </div>`;
    return `
    <aside class="side-drawer proposals-drawer" role="dialog" aria-label="Bandeja de propuestas">
      <div class="drawer-header">
        <div class="drawer-header-top">
          <div class="drawer-badges">
            <h2 class="drawer-title">Bandeja de propuestas</h2>
            <span class="count-pill${proposals.length > 0 ? " is-accent" : ""}">${proposals.length}</span>
          </div>
          <button type="button" id="btn-close-proposals" class="btn btn-ghost btn-icon" aria-label="Cerrar bandeja">\xD7</button>
        </div>
        <p class="drawer-subtitle">Revisa ideas o deuda detectada por los workers: aprueba, rechaza con motivo o convierte en subticket.</p>
      </div>
      <div class="drawer-body">
        ${itemsHtml}
      </div>
    </aside>
  `;
  }

  // src/panel/mount.ts
  function getRoot() {
    const el = document.getElementById("app");
    if (!el) {
      throw new Error("Falta el contenedor #app del panel.");
    }
    return el;
  }
  function measureWidth(root) {
    const rectWidth = root.getBoundingClientRect().width;
    if (rectWidth > 0) {
      return Math.round(rectWidth);
    }
    if (typeof window !== "undefined" && window.innerWidth > 0) {
      return window.innerWidth;
    }
    return 1024;
  }
  function mountBacklogUi(options) {
    const { surface, orca: orca2 } = options;
    const root = getRoot();
    const state = createInitialPanelState({
      surface,
      viewportWidth: measureWidth(root)
    });
    function applySurfaceClasses() {
      const viewMode = resolveViewMode(state.surface, state.viewportWidth);
      root.classList.toggle("surface-editor", state.surface === "editor");
      root.classList.toggle("surface-panel", state.surface === "panel");
      root.classList.toggle("view-kanban", viewMode === "kanban");
      root.classList.toggle("view-list", viewMode === "list");
    }
    function render() {
      applySurfaceClasses();
      const scrollPositions = /* @__PURE__ */ new Map();
      for (const col of root.querySelectorAll(".col-cards")) {
        const status = col.closest("[data-status-col]")?.dataset.statusCol;
        if (status) {
          scrollPositions.set(status, col.scrollTop);
        }
      }
      const boardEl = root.querySelector(".kanban-board");
      const boardScrollLeft = boardEl?.scrollLeft ?? 0;
      const listEl = root.querySelector(".compact-list");
      const listScrollTop = listEl?.scrollTop ?? 0;
      root.innerHTML = [
        renderBoardHtml(state),
        renderDetailDrawerHtml(state),
        renderProposalsTrayHtml(state),
        renderModalHtml(state)
      ].join("");
      const nextBoardEl = root.querySelector(".kanban-board");
      if (nextBoardEl) {
        nextBoardEl.scrollLeft = boardScrollLeft;
      }
      const nextListEl = root.querySelector(".compact-list");
      if (nextListEl) {
        nextListEl.scrollTop = listScrollTop;
      }
      for (const col of root.querySelectorAll(".col-cards")) {
        const status = col.closest("[data-status-col]")?.dataset.statusCol;
        if (status && scrollPositions.has(status)) {
          col.scrollTop = scrollPositions.get(status) ?? 0;
        }
      }
    }
    async function syncUiState(patch) {
      try {
        const payload = {
          discardedExpanded: state.discardedExpanded,
          collapsedListGroups: state.collapsedListGroups,
          filters: state.filters,
          rejectedDragNotice: state.rejectedDrag,
          ...patch
        };
        await orca2.plugin.request("backlog.setUiState", payload);
      } catch {
      }
    }
    let documentInitialized = false;
    function ensureEditorDocumentSubscribed() {
      if (documentInitialized || surface !== "editor" || !orca2.document) {
        return;
      }
      documentInitialized = true;
      void orca2.document.get().catch(() => void 0);
      orca2.document.onDidChange(() => {
      });
    }
    async function loadInitial() {
      state.loading = true;
      render();
      try {
        const [snapshot, uiState] = await Promise.all([
          orca2.plugin.request("backlog.snapshot"),
          orca2.plugin.request("backlog.getUiState").catch(() => ({}))
        ]);
        state.snapshot = snapshot;
        applyUiStatePatch(state, uiState);
      } catch (error) {
        state.errorBanner = error instanceof Error ? error.message : String(error);
      } finally {
        state.loading = false;
        render();
        ensureEditorDocumentSubscribed();
      }
    }
    async function refreshBacklog() {
      state.busy = true;
      try {
        state.snapshot = await orca2.plugin.request("backlog.refresh");
        state.errorBanner = null;
      } catch (error) {
        state.errorBanner = error instanceof Error ? error.message : String(error);
      } finally {
        state.busy = false;
        render();
      }
    }
    async function executeMutation(method, payload, mutOptions = {}) {
      state.busy = true;
      state.errorBanner = null;
      try {
        const res = await orca2.plugin.request(method, payload);
        if (!res.ok) {
          state.errorBanner = res.errorMessage ?? "No se pudo completar la operaci\xF3n.";
          render();
          return false;
        }
        if (res.snapshot) {
          state.snapshot = res.snapshot;
        }
        if (mutOptions.closeModal) {
          state.modal = { kind: "none" };
        }
        state.rejectedDrag = null;
        render();
        return true;
      } catch (error) {
        state.errorBanner = error instanceof Error ? error.message : String(error);
        render();
        return false;
      } finally {
        state.busy = false;
      }
    }
    function triggerTransition(ticketId, to) {
      const card = findTicketCard(state, ticketId);
      if (!card) {
        return;
      }
      const evalRes = getColumnDropEvaluation(card, to);
      if (!evalRes.allowed) {
        state.rejectedDrag = {
          ticketId,
          from: card.frontmatter.status,
          to,
          reason: evalRes.reason
        };
        render();
        return;
      }
      if (evalRes.spec?.requiresReason || evalRes.spec?.requiresPr) {
        state.modal = {
          kind: "transition",
          ticketId,
          from: card.frontmatter.status,
          to,
          requiresReason: evalRes.spec.requiresReason,
          requiresPr: evalRes.spec.requiresPr,
          defaultPr: card.frontmatter.pr,
          defaultBranch: card.frontmatter.branch
        };
        render();
        return;
      }
      void executeMutation("backlog.move", { id: ticketId, to });
    }
    function selectTicket(ticketId) {
      state.selectedTicketId = ticketId;
      if (ticketId) {
        state.focusedTicketId = ticketId;
        state.proposalsOpen = false;
      } else if (surface === "editor") {
        state.editorFallbackDrawerOpen = false;
      }
      render();
      void orca2.plugin.request("backlog.selectTicket", {
        ticketId,
        fromSurface: surface
      }).then((res) => {
        if (surface === "editor" && ticketId !== null && state.selectedTicketId === ticketId) {
          const shouldShowFallback = !res.panelVisible;
          if (state.editorFallbackDrawerOpen !== shouldShowFallback) {
            state.editorFallbackDrawerOpen = shouldShowFallback;
            render();
          }
        }
      }).catch(() => {
        if (surface === "editor" && ticketId !== null && state.selectedTicketId === ticketId) {
          state.editorFallbackDrawerOpen = true;
          render();
        }
      });
    }
    function subscribeWorkerPosts() {
      orca2.plugin.on("backlog.updated", (snapshot) => {
        state.snapshot = snapshot;
        state.loading = false;
        render();
      });
      orca2.plugin.on("backlog.prUpdated", (event) => {
        applyPrUpdateToSnapshot(state.snapshot, event);
        render();
      });
      orca2.plugin.on("backlog.agentUpdated", (event) => {
        applyAgentUpdateToSnapshot(state.snapshot, event);
        render();
      });
      orca2.plugin.on("backlog.uiState", (uiState) => {
        applyUiStatePatch(state, uiState);
        render();
      });
      orca2.plugin.on("backlog.ticketSelected", (event) => {
        if (surface === "panel" && event.probeId) {
          const isVisible = typeof document !== "undefined" && document.visibilityState === "visible" && root.getBoundingClientRect().width > 0;
          if (isVisible) {
            void orca2.plugin.request("backlog.panelAck", { probeId: event.probeId, visible: true }).catch(() => void 0);
          }
        }
        if (state.selectedTicketId === event.ticketId && !(surface === "editor" && event.ticketId === null && state.editorFallbackDrawerOpen)) {
          return;
        }
        state.selectedTicketId = event.ticketId;
        if (event.ticketId) {
          state.focusedTicketId = event.ticketId;
          state.proposalsOpen = false;
        } else if (surface === "editor") {
          state.editorFallbackDrawerOpen = false;
        }
        render();
        if (surface === "editor" && event.ticketId) {
          root.querySelector(`[data-ticket-id="${event.ticketId}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      });
      orca2.on("theme", () => {
        render();
      });
    }
    function observeViewportWidth() {
      if (surface === "editor") {
        return;
      }
      const handleResize = () => {
        const nextWidth = measureWidth(root);
        const prevMode = resolveViewMode(state.surface, state.viewportWidth);
        const nextMode = resolveViewMode(state.surface, nextWidth);
        state.viewportWidth = nextWidth;
        if (prevMode !== nextMode) {
          render();
        }
      };
      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(handleResize);
        observer.observe(root);
      }
      if (typeof window !== "undefined") {
        window.addEventListener("resize", handleResize);
      }
    }
    bindPanelEvents(root, state, orca2, {
      render,
      refreshBacklog,
      executeMutation,
      triggerTransition,
      selectTicket,
      syncUiState
    });
    subscribeWorkerPosts();
    observeViewportWidth();
    void loadInitial();
  }

  // src/editor/main.ts
  mountBacklogUi({ surface: "editor", orca });
})();
