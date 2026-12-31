"use strict";
(() => {
  // ../board-ui/src/domain/board-logic.ts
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
  function isKanbanColumnCollapsed(status, itemCount, options) {
    const override = options.kanbanColumnsExpanded[status];
    if (override !== void 0) {
      return !override;
    }
    if (status === "discarded") {
      return !options.discardedExpanded;
    }
    return itemCount === 0;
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
    const summaries = [buildSummary("all", "all", "All phases", "All", tickets)];
    for (const phase of phases) {
      const subset = tickets.filter((item) => item.frontmatter.phase === phase.id);
      summaries.push(
        buildSummary(
          `phase-${phase.id}`,
          phase.id,
          `Phase ${phase.id} \xB7 ${phase.name}`,
          `F${phase.id}`,
          subset
        )
      );
    }
    const unassigned = tickets.filter((item) => item.frontmatter.phase === null);
    if (unassigned.length > 0) {
      summaries.push(buildSummary("phase-null", null, "No phase", "No phase", unassigned));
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

  // ../board-ui/src/domain/constants.ts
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

  // ../board-ui/src/domain/markdown.ts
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
    const codeSpans = [];
    const urls = [];
    let html = escapeHtml(raw.replaceAll("\uE000", ""));
    html = html.replace(/`([^`]+)`/g, (_m, code) => {
      const idx = codeSpans.length;
      codeSpans.push(`<code>${code}</code>`);
      return `\uE000C${idx}\uE000`;
    });
    html = html.replace(
      /\[([^\]]+)\]\(((?:[^()\s]+|\([^)]*\))+)\)/g,
      (_m, label, url) => {
        const safeUrl = sanitizeHref(url);
        if (!safeUrl) {
          return label;
        }
        const idx = urls.length;
        urls.push(escapeHtml(safeUrl));
        return `<a href="\uE000U${idx}\uE000" data-external-href="\uE000U${idx}\uE000">${label}</a>`;
      }
    );
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(
      /(^|[^\p{L}\p{N}_])__([^_\s](?:[^_]*?[^_\s])?)__(?=$|[^\p{L}\p{N}_])/gu,
      "$1<strong>$2</strong>"
    );
    html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    html = html.replace(
      /(^|[^\p{L}\p{N}_])_([^_\s](?:[^_]*?[^_\s])?)_(?=$|[^\p{L}\p{N}_])/gu,
      "$1<em>$2</em>"
    );
    html = html.replace(/\uE000U(\d+)\uE000/g, (_m, idx) => urls[Number(idx)] ?? "");
    html = html.replace(/\uE000C(\d+)\uE000/g, (_m, idx) => codeSpans[Number(idx)] ?? "");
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

  // ../board-ui/src/i18n/resolve.ts
  function normalizeInterfaceLanguage(raw) {
    if (typeof raw !== "string") {
      return null;
    }
    const normalized = raw.trim().toLowerCase();
    if (normalized === "auto" || normalized === "en" || normalized === "es") {
      return normalized;
    }
    return null;
  }
  function resolveLocaleLanguage(locale) {
    if (typeof locale !== "string") {
      return null;
    }
    const base = locale.trim().toLowerCase().split(/[-_]/)[0];
    if (base === "es" || base === "en") {
      return base;
    }
    return null;
  }
  function resolveInterfaceLanguage(options) {
    const explicit = normalizeInterfaceLanguage(options.setting);
    if (explicit === "en" || explicit === "es") {
      return explicit;
    }
    const fromLocale = resolveLocaleLanguage(options.hostLocale);
    if (fromLocale) {
      return fromLocale;
    }
    return resolveLocaleLanguage(options.projectLanguage) ?? "en";
  }

  // ../board-ui/src/state/state.ts
  function createInitialPanelState(options) {
    const surface = options?.mode ?? options?.surface ?? "sidebar";
    return {
      surface,
      capabilities: {
        openWorktree: options?.capabilities?.openWorktree ?? false,
        focusWorkerChat: options?.capabilities?.focusWorkerChat ?? false,
        openBoard: options?.capabilities?.openBoard ?? surface !== "editor",
        openProjectBoard: options?.capabilities?.openProjectBoard ?? false,
        setLanguage: options?.capabilities?.setLanguage ?? false
      },
      readOnly: options?.readOnly ?? false,
      viewportWidth: options?.viewportWidth ?? 1024,
      loading: true,
      busy: false,
      snapshot: null,
      filters: { ...DEFAULT_FILTERS },
      compactFiltersOpen: false,
      discardedExpanded: false,
      kanbanColumnsExpanded: {},
      collapsedListGroups: {},
      focusedTicketId: null,
      selectedTicketId: null,
      editorFallbackDrawerOpen: false,
      proposalsOpen: false,
      draggingTicketId: null,
      dragOverColumn: null,
      rejectedDrag: null,
      errorBanner: null,
      fatalMessage: null,
      modal: { kind: "none" }
    };
  }
  function resolveStateLanguage(state) {
    return state.uiLanguage ?? state.snapshot?.language ?? resolveLocaleLanguage(state.snapshot?.config?.project.language) ?? "en";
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
    if (patch.kanbanColumnsExpanded !== void 0) {
      state.kanbanColumnsExpanded = { ...patch.kanbanColumnsExpanded };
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
      } else if (isKanbanColumnCollapsed(status, grouped[status].length, {
        discardedExpanded: options.discardedExpanded,
        kanbanColumnsExpanded: options.kanbanColumnsExpanded ?? {}
      })) {
        continue;
      }
      for (const card of grouped[status]) {
        ids.push(card.frontmatter.id);
      }
    }
    return ids;
  }

  // ../board-ui/src/i18n/en.ts
  var en = {
    common: {
      role: "Role",
      effort: "effort",
      ownerHuman: "owner (human)",
      phase: "Phase",
      noPhase: "No phase",
      allPhases: "All phases",
      allPhasesShort: "All",
      phaseShortPrefix: "P",
      none: "None",
      notFound: "Not found",
      noTickets: "No tickets",
      cancel: "Cancel",
      confirm: "Confirm",
      critical: "Critical",
      criticalTooltip: "Critical ticket: requires a separate tester (solver \u2192 red \u2192 builder)",
      depShort: "dep.",
      depsPendingTitle: "Dependencies not finished yet",
      depsDoneTitle: "All dependencies are done",
      moveToPrefix: "Move to",
      rolePrefix: "Role:",
      closeModalAria: "Close dialog",
      total: "total"
    },
    statuses: {
      proposed: "Proposals",
      backlog: "Backlog",
      ready: "Ready",
      planning: "Planning",
      "plan-review": "Plan review",
      "in-progress": "In progress",
      blocked: "Blocked",
      "in-review": "In review",
      done: "Done",
      discarded: "Discarded"
    },
    priorities: {
      alta: "High",
      media: "Medium",
      baja: "Low"
    },
    transitions: {
      proposedToBacklog: "Approve",
      proposedToDiscarded: "Reject",
      backlogToReady: "Mark ready",
      readyToBacklog: "Return to backlog",
      readyToPlanning: "Start",
      planningToPlanReview: "Send plan to review",
      planningToInProgress: "Start execution",
      planReviewToInProgress: "Approve plan",
      planReviewToPlanning: "Reject plan",
      unassign: "Unassign",
      inProgressToBlocked: "Block",
      blockedToInProgress: "Resume",
      inProgressToInReview: "Send to review",
      inReviewToInProgress: "Request changes",
      markDone: "Mark done",
      discardedToBacklog: "Reopen",
      discard: "Discard"
    },
    transitionDescriptions: {
      "proposed->backlog": "Approve proposal and move it to the backlog",
      "proposed->discarded": "Reject proposal with a reason",
      "backlog->ready": "Prepare ticket for dispatch (requires its dependencies done)",
      "ready->backlog": "Return ticket to the backlog",
      "ready->planning": "Start planning the ticket",
      "planning->plan-review": "Send plan to review (size L/XL)",
      "planning->in-progress": "Send plan and start execution (size S/M)",
      "plan-review->in-progress": "Approve plan and move to execution",
      "plan-review->planning": "Reject plan with a reason and return to planning",
      "planning->ready": "Return to ready from planning and clear the assignment",
      "plan-review->ready": "Return to ready from plan-review and clear the assignment",
      "in-progress->ready": "Return to ready and clear the worker assignment",
      "blocked->ready": "Return blocked ticket to ready and clear the assignment",
      "in-progress->blocked": "Block ticket with a reason",
      "blocked->in-progress": "Resume blocked ticket",
      "in-progress->in-review": "Send to review with an open PR",
      "in-review->in-progress": "Request changes on the PR",
      "in-review->done": "Mark as done after the PR is merged or closed manually",
      "in-progress->done": "Close owner work as done without a PR",
      "backlog->discarded": "Discard ticket from the backlog",
      "ready->discarded": "Discard ticket in ready",
      "planning->discarded": "Discard ticket in planning",
      "plan-review->discarded": "Discard ticket in plan-review",
      "in-progress->discarded": "Discard ticket in progress",
      "blocked->discarded": "Discard blocked ticket",
      "in-review->discarded": "Discard ticket in review",
      "discarded->backlog": "Reopen discarded ticket to the backlog"
    },
    prStates: {
      open: "Open",
      draft: "Draft",
      review: "In review",
      changes_requested: "Changes",
      approved: "Approved",
      merged: "Merged",
      closed: "Closed"
    },
    agentStates: {
      working: "Working",
      waiting: "Waiting",
      blocked: "Blocked",
      done: "Done"
    },
    toolbar: {
      roleFilterAria: "Filter by role",
      roleAll: "Role: All",
      areaFilterAria: "Filter by area",
      areaAll: "Area: All",
      typeFilterAria: "Filter by type",
      typeAll: "Type: All",
      priorityFilterAria: "Filter by priority",
      priorityAll: "Priority: All",
      searchPlaceholderCompact: "Search tickets\u2026",
      searchPlaceholderFull: "Search by ID, title, branch or spec\u2026",
      searchAria: "Search tickets",
      filtersButton: "Filters",
      toggleFiltersTitle: "Show or hide filters",
      clearFilters: "Clear",
      clearFiltersTitle: "Clear filters",
      shortcutsTitle: "Keyboard shortcuts",
      shortcutNew: "new",
      shortcutNavigate: "navigate",
      shortcutOpen: "open",
      phasesAria: "Project phases",
      completedSuffix: "% completed"
    },
    board: {
      brandTitle: "Backlog",
      manualPath: "Manual path",
      warningsTitle: "Problems detected by backlog check",
      warningsSuffix: "warnings",
      proposals: "Proposals",
      newTicket: "+ New",
      openBoardTitle: "Open in a large view (tab)",
      openBoardAria: "Open in a large view",
      openBoardLabel: "Open in large view",
      refreshTitle: "Refresh backlog",
      refreshAria: "Refresh",
      languageSwitchAria: "Interface language",
      switchToSpanishTitle: "Switch interface to Spanish",
      switchToEnglishTitle: "Switch interface to English",
      loadErrorHeading: "The backlog could not be loaded",
      notInitializedHeading: "Backlog not initialized",
      notInitializedBody: "Open a workspace with an initialized .loomwork/ (loomwork init) or set a path in Settings \u2192 Loomwork \u2192 loomworkPath.",
      retry: "Retry",
      dragRejected: "Drag rejected",
      operationRejected: "Operation rejected",
      dismissBannerAria: "Dismiss notice",
      noFilterMatches: "No ticket matches the current filters.",
      resetFilters: "Reset filters",
      collapsedColAriaPrefix: "Column",
      collapsedColAriaSuffix: "(collapsed)",
      expandColTitlePrefix: "Expand column",
      collapseColTitle: "Collapse column",
      collapseCol: "Collapse"
    },
    drag: {
      alreadyInColumn: "The ticket is already in this column.",
      transitionNotAllowedPrefix: "Transition not allowed by the state machine:",
      transitionNotAllowedCore: "Transition not allowed by the core.",
      dropAskReason: "Drop (will ask for a reason)",
      dropAskPr: "Drop (will ask for a PR)",
      dropHere: "Drop here"
    },
    card: {
      priorityTitlePrefix: "Priority",
      dorWarnTitle: "Fails the Definition of Ready:",
      wipOverPrefix: "WIP over the limit:",
      wipActiveHintPrefix: "Active tickets (planning, plan-review, in-progress). Max",
      wipActiveHintSuffix: "per actor."
    },
    drawer: {
      ticketDetailAria: "Ticket detail",
      backToList: "\u2190 Back to list",
      back: "\u2190 Back",
      edit: "Edit",
      closeDetailAria: "Close detail",
      allowedActionsTitle: "Allowed actions (owner)",
      noTransitions: "No outgoing transitions available",
      notAllowed: "Not allowed",
      openPrPrefix: "Open PR #",
      noPr: "No PR",
      noLinkedPrTitle: "No linked PR",
      openWorktree: "Open worktree",
      noWorktreeTitle: "No active worktree for this branch",
      workerChat: "Worker chat",
      noWorkerChatTitle: "No active worker terminal",
      fieldEpic: "Epic",
      fieldRole: "Role",
      fieldType: "Type",
      fieldSize: "Size",
      fieldPriority: "Priority",
      fieldBranch: "Branch",
      fieldAreas: "Areas",
      fieldParent: "Parent",
      dependencies: "Dependencies",
      spec: "Spec",
      doneWhenPrefix: "Done when:",
      emptySpec: "This ticket has no spec yet.",
      plan: "Plan",
      emptyPlan: "No plan recorded yet.",
      log: "Log",
      emptyLog: "No log entries yet.",
      logInputPlaceholder: "Add a log entry as owner\u2026",
      logSubmit: "Record",
      report: "Report",
      emptyReport: "No report yet.",
      history: "History",
      emptyHistory: "No entries recorded yet.",
      dorFails: "Fails the Definition of Ready",
      tddTitle: "Test contract (TDD)",
      tddVerifyOk: "\u2713 verify ok",
      tddVerifyFlagged: "\u2717 verify flagged",
      tddVerifyPending: "verify pending",
      tddRedCommit: "Red commit",
      tddContractTests: "Contract tests",
      tddNoTests: "No test files recorded.",
      tddUnlocked: "unlocked"
    },
    historyActions: {
      createPrefix: "created the ticket in",
      propose: "proposed the ticket",
      movePrefix: "moved",
      approve: "approved the proposal",
      reject: "rejected the proposal",
      assign: "assigned the worker",
      edit: "edited the spec/ticket",
      plan: "updated the plan",
      task: "updated a plan task",
      log: "added a log entry",
      report: "updated the report",
      red: "recorded the red commit",
      verify: "verified the test contract",
      unlockTest: "unlocked a contract test"
    },
    modals: {
      confirmTransitionAria: "Confirm transition",
      requiredReason: "Required reason",
      reasonPlaceholder: "Explain the reason for this transition\u2026",
      prNumber: "PR number",
      prPlaceholder: "e.g. 26",
      branchOptional: "Branch (optional)",
      newTicketAria: "New ticket",
      editPrefix: "Edit",
      createHeading: "Create ticket in backlog",
      title: "Title",
      titlePlaceholder: "Short, clear ticket title",
      depsLabel: "Dependencies (IDs separated by commas)",
      specLabel: "Spec (Markdown)",
      createSubmit: "Create ticket",
      saveSubmit: "Save changes",
      convertAria: "Convert proposal into a subticket",
      convertHeadingPrefix: "Convert",
      convertHeadingSuffix: "into subticket",
      parentLabel: "Parent ticket (parent)",
      markReadyPrefix: "Mark directly as",
      markReadyStatus: "Ready",
      markReadySuffix: "after approving",
      convertSubmit: "Approve and convert",
      defaultSpecTemplate: "## Objective\nDescribe in 2-4 lines what must exist or work when finished.\n\n## Context to read\n- \n\n## Changes\n1. \n\n## Done when\n- [ ] Lint, typecheck and tests green\n- [ ] PR opened against develop\n"
    },
    proposals: {
      trayAria: "Proposals tray",
      trayTitle: "Proposals tray",
      closeTrayAria: "Close tray",
      traySubtitle: "Review ideas or debt detected by workers: approve, reject with a reason, or convert into a subticket.",
      fromPrefix: "from",
      suggestedRole: "Suggested role:",
      approve: "Approve",
      convert: "Convert to subticket",
      reject: "Reject",
      viewSpec: "View spec",
      emptyTitle: "No proposals are waiting for review.",
      emptyHintBefore: "When a worker runs",
      emptyHintAfter: "proposals will appear here."
    },
    errors: {
      operationFailed: "The operation could not be completed.",
      openBoardFailed: "Could not open the board in a tab.",
      boardWithoutProject: 'This board is not linked to a project that is open. Open it again with "Loomwork: open board" from the project.'
    },
    errorCodes: {
      PROJECT_MISMATCH: "This board belongs to a project that is not open any more. Open it again from the project.",
      PERMISSION_DENIED: "You do not have permission to perform this action.",
      VALIDATION_ERROR: "The submitted data is not valid.",
      DOR_FAILED: "The ticket does not meet the Definition of Ready.",
      TRANSITION_NOT_ALLOWED: "This status transition is not allowed.",
      NOT_FOUND: "The requested ticket or resource was not found.",
      UNKNOWN_ERROR: "An unexpected error occurred."
    },
    dor: {
      sectionsMissingPrefix: "Missing or empty Spec sections (### headings):",
      doneWhenMissing: '"Done when" needs at least one checkbox (- [ ] AC1 \u2026).',
      acceptanceIdsMissing: '"Done when" needs at least one acceptance criterion with an id (- [ ] AC1 \u2026).',
      acceptanceIdsDuplicatePrefix: '"Done when" repeats acceptance ids:',
      sizeTooBigPrefix: "Size",
      sizeTooBigSuffix: "is too big for ready: split it into S, M or L tickets.",
      depsPendingPrefix: "Dependencies not done:",
      roleInvalidPrefix: "Role",
      roleInvalidSuffix: "is not in the roster",
      bugRegressionMissing: 'A bug must name its regression test in "Done when".',
      missingSuffix: "missing"
    },
    transitionReasons: {
      alreadyInStatusPrefix: "Already in status",
      notAllowedByRolePrefix: "This role cannot perform this transition:",
      allowedRolesPrefix: "Allowed roles:",
      workerOwnTicketPrefix: "A worker can only move its own assigned ticket:",
      workerNotAssignedSuffix: "is not assigned to its session or dispatch.",
      sizeNotAllowedPrefix: "Tickets of this size cannot move there:",
      allowedSizesPrefix: "Allowed sizes:",
      pendingDepsPrefix: "Unfinished dependencies:",
      missingDepSuffix: "does not exist",
      definitionOfReadyPrefix: "Definition of Ready:"
    },
    noLoomwork: {
      noProject: "No project in focus",
      body: "This project does not use Loomwork.",
      commandLabel: "To set it up, run this in the project folder:",
      copy: "Copy",
      copied: "Copied",
      otherBoardsHeading: "Open another project's board",
      openBoardAria: "Open the board of {name}"
    }
  };

  // ../board-ui/src/i18n/es.ts
  var es = {
    common: {
      role: "Rol",
      effort: "esfuerzo",
      ownerHuman: "owner (humano)",
      phase: "Fase",
      noPhase: "Sin fase",
      allPhases: "Todas las fases",
      allPhasesShort: "Todas",
      phaseShortPrefix: "F",
      none: "Ninguna",
      notFound: "No encontrado",
      noTickets: "Sin tickets",
      cancel: "Cancelar",
      confirm: "Confirmar",
      critical: "Cr\xEDtico",
      criticalTooltip: "Ticket cr\xEDtico: requiere tester separado (solver \u2192 red \u2192 builder)",
      depShort: "dep.",
      depsPendingTitle: "Dependencias a\xFAn sin terminar",
      depsDoneTitle: "Todas las dependencias est\xE1n hechas",
      moveToPrefix: "Mover a",
      rolePrefix: "Rol:",
      closeModalAria: "Cerrar di\xE1logo",
      total: "total"
    },
    statuses: {
      proposed: "Propuestas",
      backlog: "Backlog",
      ready: "Listo",
      planning: "Planificando",
      "plan-review": "Revisi\xF3n del plan",
      "in-progress": "En curso",
      blocked: "Bloqueado",
      "in-review": "En revisi\xF3n",
      done: "Hecho",
      discarded: "Descartado"
    },
    priorities: {
      alta: "Alta",
      media: "Media",
      baja: "Baja"
    },
    transitions: {
      proposedToBacklog: "Aprobar",
      proposedToDiscarded: "Rechazar",
      backlogToReady: "Marcar listo",
      readyToBacklog: "Devolver a backlog",
      readyToPlanning: "Iniciar",
      planningToPlanReview: "Enviar plan a revisi\xF3n",
      planningToInProgress: "Iniciar ejecuci\xF3n",
      planReviewToInProgress: "Aprobar plan",
      planReviewToPlanning: "Rechazar plan",
      unassign: "Desasignar",
      inProgressToBlocked: "Bloquear",
      blockedToInProgress: "Reanudar",
      inProgressToInReview: "Enviar a revisi\xF3n",
      inReviewToInProgress: "Pedir cambios",
      markDone: "Marcar hecho",
      discardedToBacklog: "Reabrir",
      discard: "Descartar"
    },
    transitionDescriptions: {
      "proposed->backlog": "Aprobar propuesta y moverla al backlog",
      "proposed->discarded": "Rechazar propuesta con motivo",
      "backlog->ready": "Preparar ticket para despacho (requiere sus dependencias hechas)",
      "ready->backlog": "Devolver ticket al backlog",
      "ready->planning": "Iniciar la planificaci\xF3n del ticket",
      "planning->plan-review": "Enviar plan a revisi\xF3n (tama\xF1o L/XL)",
      "planning->in-progress": "Enviar plan e iniciar ejecuci\xF3n (tama\xF1o S/M)",
      "plan-review->in-progress": "Aprobar plan y pasar a ejecuci\xF3n",
      "plan-review->planning": "Rechazar plan con motivo y volver a planificaci\xF3n",
      "planning->ready": "Devolver a listo desde planificaci\xF3n y limpiar la asignaci\xF3n",
      "plan-review->ready": "Devolver a listo desde revisi\xF3n del plan y limpiar la asignaci\xF3n",
      "in-progress->ready": "Devolver a listo y limpiar la asignaci\xF3n del worker",
      "blocked->ready": "Devolver ticket bloqueado a listo y limpiar la asignaci\xF3n",
      "in-progress->blocked": "Bloquear ticket con motivo",
      "blocked->in-progress": "Reanudar ticket bloqueado",
      "in-progress->in-review": "Enviar a revisi\xF3n con PR abierto",
      "in-review->in-progress": "Pedir cambios en el PR",
      "in-review->done": "Marcar como hecho tras fusionar el PR o cerrarlo manualmente",
      "in-progress->done": "Cerrar trabajo del owner como hecho sin PR",
      "backlog->discarded": "Descartar ticket del backlog",
      "ready->discarded": "Descartar ticket en listo",
      "planning->discarded": "Descartar ticket en planificaci\xF3n",
      "plan-review->discarded": "Descartar ticket en revisi\xF3n del plan",
      "in-progress->discarded": "Descartar ticket en curso",
      "blocked->discarded": "Descartar ticket bloqueado",
      "in-review->discarded": "Descartar ticket en revisi\xF3n",
      "discarded->backlog": "Reabrir ticket descartado al backlog"
    },
    prStates: {
      open: "Abierto",
      draft: "Borrador",
      review: "En revisi\xF3n",
      changes_requested: "Cambios",
      approved: "Validado",
      merged: "Fusionado",
      closed: "Cerrado"
    },
    agentStates: {
      working: "Trabajando",
      waiting: "Esperando",
      blocked: "Bloqueado",
      done: "Hecho"
    },
    toolbar: {
      roleFilterAria: "Filtrar por rol",
      roleAll: "Rol: Todos",
      areaFilterAria: "Filtrar por \xE1rea",
      areaAll: "\xC1rea: Todas",
      typeFilterAria: "Filtrar por tipo",
      typeAll: "Tipo: Todos",
      priorityFilterAria: "Filtrar por prioridad",
      priorityAll: "Prioridad: Todas",
      searchPlaceholderCompact: "Buscar tickets\u2026",
      searchPlaceholderFull: "Buscar por ID, t\xEDtulo, rama o spec\u2026",
      searchAria: "Buscar tickets",
      filtersButton: "Filtros",
      toggleFiltersTitle: "Mostrar u ocultar filtros",
      clearFilters: "Limpiar",
      clearFiltersTitle: "Limpiar filtros",
      shortcutsTitle: "Atajos de teclado",
      shortcutNew: "nuevo",
      shortcutNavigate: "navegar",
      shortcutOpen: "abrir",
      phasesAria: "Fases del proyecto",
      completedSuffix: "% completado"
    },
    board: {
      brandTitle: "Backlog",
      manualPath: "Ruta manual",
      warningsTitle: "Problemas detectados por backlog check",
      warningsSuffix: "avisos",
      proposals: "Propuestas",
      newTicket: "+ Nuevo",
      openBoardTitle: "Abrir en vista grande (pesta\xF1a)",
      openBoardAria: "Abrir en vista grande",
      openBoardLabel: "Abrir en grande",
      refreshTitle: "Actualizar backlog",
      refreshAria: "Actualizar",
      languageSwitchAria: "Idioma de la interfaz",
      switchToSpanishTitle: "Cambiar interfaz a espa\xF1ol",
      switchToEnglishTitle: "Cambiar interfaz a ingl\xE9s",
      loadErrorHeading: "No se pudo cargar el backlog",
      notInitializedHeading: "Backlog sin inicializar",
      notInitializedBody: "Abre un workspace con .loomwork/ inicializado (loomwork init) o configura una ruta en Settings \u2192 Loomwork \u2192 loomworkPath.",
      retry: "Reintentar",
      dragRejected: "Arrastre denegado",
      operationRejected: "Operaci\xF3n denegada",
      dismissBannerAria: "Cerrar aviso",
      noFilterMatches: "Ning\xFAn ticket coincide con los filtros actuales.",
      resetFilters: "Restablecer filtros",
      collapsedColAriaPrefix: "Columna",
      collapsedColAriaSuffix: "(plegada)",
      expandColTitlePrefix: "Expandir columna",
      collapseColTitle: "Plegar columna",
      collapseCol: "Plegar"
    },
    drag: {
      alreadyInColumn: "El ticket ya est\xE1 en esta columna.",
      transitionNotAllowedPrefix: "Transici\xF3n no permitida por la m\xE1quina de estados:",
      transitionNotAllowedCore: "Transici\xF3n no permitida por el core.",
      dropAskReason: "Soltar (pedir\xE1 motivo)",
      dropAskPr: "Soltar (pedir\xE1 PR)",
      dropHere: "Soltar aqu\xED"
    },
    card: {
      priorityTitlePrefix: "Prioridad",
      dorWarnTitle: "Incumple la Definition of Ready:",
      wipOverPrefix: "WIP por encima del l\xEDmite:",
      wipActiveHintPrefix: "Tickets activos (planning, plan-review, in-progress). M\xE1ximo",
      wipActiveHintSuffix: "por actor."
    },
    drawer: {
      ticketDetailAria: "Detalle del ticket",
      backToList: "\u2190 Volver a la lista",
      back: "\u2190 Volver",
      edit: "Editar",
      closeDetailAria: "Cerrar detalle",
      allowedActionsTitle: "Acciones permitidas (owner)",
      noTransitions: "No hay transiciones salientes disponibles",
      notAllowed: "No permitido",
      openPrPrefix: "Abrir PR #",
      noPr: "Sin PR",
      noLinkedPrTitle: "Sin PR vinculado",
      openWorktree: "Abrir worktree",
      noWorktreeTitle: "Sin worktree activo para esta rama",
      workerChat: "Chat del worker",
      noWorkerChatTitle: "Sin terminal activa de worker",
      fieldEpic: "\xC9pica",
      fieldRole: "Rol",
      fieldType: "Tipo",
      fieldSize: "Tama\xF1o",
      fieldPriority: "Prioridad",
      fieldBranch: "Rama",
      fieldAreas: "\xC1reas",
      fieldParent: "Padre",
      dependencies: "Dependencias",
      spec: "Spec",
      doneWhenPrefix: "Hecho cuando:",
      emptySpec: "Este ticket a\xFAn no tiene spec.",
      plan: "Plan",
      emptyPlan: "A\xFAn no hay plan.",
      log: "Log",
      emptyLog: "A\xFAn no hay entradas en el log.",
      logInputPlaceholder: "A\xF1ade una entrada al log como owner\u2026",
      logSubmit: "Registrar",
      report: "Reporte",
      emptyReport: "A\xFAn no hay reporte.",
      history: "Historial",
      emptyHistory: "Sin entradas todav\xEDa.",
      dorFails: "Incumple la Definition of Ready",
      tddTitle: "Contrato de tests (TDD)",
      tddVerifyOk: "\u2713 verify ok",
      tddVerifyFlagged: "\u2717 verify marcado",
      tddVerifyPending: "verify pendiente",
      tddRedCommit: "Commit red",
      tddContractTests: "Tests de contrato",
      tddNoTests: "Sin archivos de test.",
      tddUnlocked: "liberado"
    },
    historyActions: {
      createPrefix: "cre\xF3 el ticket en",
      propose: "propuso el ticket",
      movePrefix: "movi\xF3",
      approve: "aprob\xF3 la propuesta",
      reject: "rechaz\xF3 la propuesta",
      assign: "asign\xF3 el worker",
      edit: "edit\xF3 la spec/ticket",
      plan: "actualiz\xF3 el plan",
      task: "actualiz\xF3 una tarea del plan",
      log: "a\xF1adi\xF3 una entrada al log",
      report: "actualiz\xF3 el reporte",
      red: "registr\xF3 el commit red",
      verify: "verific\xF3 el contrato de tests",
      unlockTest: "desbloque\xF3 un test de contrato"
    },
    modals: {
      confirmTransitionAria: "Confirmar transici\xF3n",
      requiredReason: "Motivo obligatorio",
      reasonPlaceholder: "Explica el motivo de esta transici\xF3n\u2026",
      prNumber: "N\xFAmero de PR",
      prPlaceholder: "Ej. 26",
      branchOptional: "Rama (opcional)",
      newTicketAria: "Nuevo ticket",
      editPrefix: "Editar",
      createHeading: "Crear ticket en backlog",
      title: "T\xEDtulo",
      titlePlaceholder: "T\xEDtulo corto y claro del ticket",
      depsLabel: "Dependencias (IDs separados por coma)",
      specLabel: "Spec (Markdown)",
      createSubmit: "Crear ticket",
      saveSubmit: "Guardar cambios",
      convertAria: "Convertir propuesta en subticket",
      convertHeadingPrefix: "Convertir",
      convertHeadingSuffix: "en subticket",
      parentLabel: "Ticket padre (parent)",
      markReadyPrefix: "Marcar directamente como",
      markReadyStatus: "Listo",
      markReadySuffix: "tras aprobar",
      convertSubmit: "Aprobar y convertir",
      defaultSpecTemplate: "## Objetivo\nDescribe en 2-4 l\xEDneas qu\xE9 debe existir o funcionar al terminar.\n\n## Contexto a leer\n- \n\n## Cambios\n1. \n\n## Hecho cuando\n- [ ] Lint, typecheck y tests en verde\n- [ ] PR abierto contra develop\n"
    },
    proposals: {
      trayAria: "Bandeja de propuestas",
      trayTitle: "Bandeja de propuestas",
      closeTrayAria: "Cerrar bandeja",
      traySubtitle: "Revisa ideas o deuda detectada por los workers: aprueba, rechaza con motivo o convierte en subticket.",
      fromPrefix: "de",
      suggestedRole: "Rol sugerido:",
      approve: "Aprobar",
      convert: "Convertir en subticket",
      reject: "Rechazar",
      viewSpec: "Ver spec",
      emptyTitle: "No hay propuestas pendientes de revisi\xF3n.",
      emptyHintBefore: "Cuando un worker ejecute",
      emptyHintAfter: "aparecer\xE1n aqu\xED."
    },
    errors: {
      operationFailed: "No se pudo completar la operaci\xF3n.",
      openBoardFailed: "No se pudo abrir la vista grande en una pesta\xF1a.",
      boardWithoutProject: 'Este tablero no est\xE1 vinculado a un proyecto abierto. \xC1brelo de nuevo con "Loomwork: open board" desde el proyecto.'
    },
    errorCodes: {
      PROJECT_MISMATCH: "Este tablero pertenece a un proyecto que ya no est\xE1 abierto. \xC1brelo de nuevo desde el proyecto.",
      PERMISSION_DENIED: "No tienes permiso para realizar esta acci\xF3n.",
      VALIDATION_ERROR: "Los datos enviados no son v\xE1lidos.",
      DOR_FAILED: "El ticket no cumple la Definition of Ready.",
      TRANSITION_NOT_ALLOWED: "Esta transici\xF3n de estado no est\xE1 permitida.",
      NOT_FOUND: "No se encontr\xF3 el ticket o recurso solicitado.",
      UNKNOWN_ERROR: "Ocurri\xF3 un error inesperado."
    },
    dor: {
      sectionsMissingPrefix: "Faltan secciones de la Spec o est\xE1n vac\xEDas (t\xEDtulos ###):",
      doneWhenMissing: '"Hecho cuando" necesita al menos una casilla (- [ ] AC1 \u2026).',
      acceptanceIdsMissing: '"Hecho cuando" necesita al menos un criterio de aceptaci\xF3n con id (- [ ] AC1 \u2026).',
      acceptanceIdsDuplicatePrefix: '"Hecho cuando" repite ids de aceptaci\xF3n:',
      sizeTooBigPrefix: "El tama\xF1o",
      sizeTooBigSuffix: "es demasiado grande para listo: div\xEDdelo en tickets S, M o L.",
      depsPendingPrefix: "Dependencias sin terminar:",
      roleInvalidPrefix: "El rol",
      roleInvalidSuffix: "no est\xE1 en el roster",
      bugRegressionMissing: 'Un bug debe nombrar su test de regresi\xF3n en "Hecho cuando".',
      missingSuffix: "falta"
    },
    transitionReasons: {
      alreadyInStatusPrefix: "Ya est\xE1 en estado",
      notAllowedByRolePrefix: "Este rol no puede realizar esta transici\xF3n:",
      allowedRolesPrefix: "Roles permitidos:",
      workerOwnTicketPrefix: "Un worker solo puede mover su propio ticket asignado:",
      workerNotAssignedSuffix: "no est\xE1 asignado a su sesi\xF3n o despacho.",
      sizeNotAllowedPrefix: "Los tickets de este tama\xF1o no pueden pasar ah\xED:",
      allowedSizesPrefix: "Tama\xF1os permitidos:",
      pendingDepsPrefix: "Dependencias sin terminar:",
      missingDepSuffix: "no existe",
      definitionOfReadyPrefix: "Definition of Ready:"
    },
    noLoomwork: {
      noProject: "Ning\xFAn proyecto en foco",
      body: "Este proyecto no usa Loomwork.",
      commandLabel: "Para configurarlo, ejecuta esto en la carpeta del proyecto:",
      copy: "Copiar",
      copied: "Copiado",
      otherBoardsHeading: "Abrir el tablero de otro proyecto",
      openBoardAria: "Abrir el tablero de {name}"
    }
  };

  // ../board-ui/src/i18n/translate.ts
  var STATUS_SET = new Set(Object.keys(en.statuses));
  function getStrings(language) {
    return language === "es" ? es : en;
  }
  function formatStatusId(rawStatus, config, language) {
    if (!STATUS_SET.has(rawStatus)) {
      return rawStatus;
    }
    const status = rawStatus;
    const configured = config?.statuses?.find((item) => item.id === status)?.column?.trim();
    if (configured && configured !== en.statuses[status] && configured !== es.statuses[status]) {
      return configured;
    }
    return getStrings(language).statuses[status];
  }
  function translateTransitionDescription(from, to, fallback, language) {
    const t = getStrings(language);
    return t.transitionDescriptions[`${from}->${to}`] ?? fallback;
  }
  function translateDorRuleMessage(rule, language) {
    if (language !== "es") {
      return rule.message;
    }
    const d = es.dor;
    const msg = rule.message;
    const secMatch = /^Missing or empty Spec sections \(### headings\):\s*(.+?)\.?$/i.exec(msg);
    if (rule.id === "sections" && secMatch?.[1]) {
      return `${d.sectionsMissingPrefix} ${secMatch[1]}.`;
    }
    if (rule.id === "done-when") {
      return d.doneWhenMissing;
    }
    const dupMatch = /^"Done when" repeats acceptance ids:\s*(.+?)\.?$/i.exec(msg);
    if (rule.id === "acceptance-ids") {
      return dupMatch?.[1] ? `${d.acceptanceIdsDuplicatePrefix} ${dupMatch[1]}.` : d.acceptanceIdsMissing;
    }
    const sizeMatch = /^Size\s+(\S+)\s+is too big/i.exec(msg);
    if (rule.id === "size" && sizeMatch?.[1]) {
      return `${d.sizeTooBigPrefix} ${sizeMatch[1]} ${d.sizeTooBigSuffix}`;
    }
    const depsMatch = /^Dependencies not done:\s*(.+?)\.?$/i.exec(msg);
    if (rule.id === "deps" && depsMatch?.[1]) {
      const localizedList = depsMatch[1].replaceAll("(missing)", `(${d.missingSuffix})`);
      return `${d.depsPendingPrefix} ${localizedList}.`;
    }
    const roleMatch = /^Role\s+"([^"]+)"\s+is not in the roster\s*(\([^)]+\))?\.?$/i.exec(msg);
    if (rule.id === "role" && roleMatch?.[1]) {
      return `${d.roleInvalidPrefix} "${roleMatch[1]}" ${d.roleInvalidSuffix}${roleMatch[2] ? ` ${roleMatch[2]}` : ""}.`;
    }
    if (rule.id === "bug-regression-test") {
      return d.bugRegressionMissing;
    }
    return msg;
  }
  function translateTransitionReason(reason, config, language) {
    if (language !== "es") {
      return reason;
    }
    const tr = es.transitionReasons;
    if (reason.startsWith("Definition of Ready:")) {
      const body = reason.slice("Definition of Ready:".length).trim();
      const translatedBody = body.replace(/\bmissing\b/gi, es.dor.missingSuffix).replace(/Missing or empty Spec sections \(### headings\):/gi, es.dor.sectionsMissingPrefix).replace(/"Done when" needs at least one checkbox \(- \[ \] AC1 …\)\./gi, es.dor.doneWhenMissing).replace(
        /"Done when" needs at least one acceptance criterion with an id \(- \[ \] AC1 …\)\./gi,
        es.dor.acceptanceIdsMissing
      ).replace(/Dependencies not done:/gi, es.dor.depsPendingPrefix).replace(/A bug must name its regression test in "Done when"\./gi, es.dor.bugRegressionMissing);
      return `${tr.definitionOfReadyPrefix} ${translatedBody}`;
    }
    const alreadyMatch = /^Ticket\s+(\S+)\s+is already in status\s+"([^"]+)"\.?$/i.exec(reason);
    if (alreadyMatch?.[1] && alreadyMatch[2]) {
      return `${alreadyMatch[1]}: ${tr.alreadyInStatusPrefix} "${formatStatusId(alreadyMatch[2], config, language)}".`;
    }
    const machineMatch = /^Transition not allowed by the state machine:\s*"([^"]+)"\s*→\s*"([^"]+)"\.?$/i.exec(reason);
    if (machineMatch?.[1] && machineMatch[2]) {
      return `${es.drag.transitionNotAllowedPrefix} "${formatStatusId(machineMatch[1], config, language)}" \u2192 "${formatStatusId(machineMatch[2], config, language)}".`;
    }
    const roleMatch = /^Role\s+"([^"]+)"\s+\(([^)]+)\)\s+cannot move a ticket from\s+"([^"]+)"\s+to\s+"([^"]+)"\.\s+Allowed roles:\s*(.+?)\.?$/i.exec(
      reason
    );
    if (roleMatch?.[1] && roleMatch[3] && roleMatch[4] && roleMatch[5]) {
      return `${tr.notAllowedByRolePrefix} ${roleMatch[1]} (${formatStatusId(roleMatch[3], config, language)} \u2192 ${formatStatusId(roleMatch[4], config, language)}). ${tr.allowedRolesPrefix} ${roleMatch[5]}.`;
    }
    const workerMatch = /^Worker\s+"([^"]+)"\s+can only move its own assigned ticket\s+\(([^)]+)\s+is not assigned to its session or dispatch\)\.?$/i.exec(
      reason
    );
    if (workerMatch?.[1] && workerMatch[2]) {
      return `${tr.workerOwnTicketPrefix} ${workerMatch[1]} (${workerMatch[2]} ${tr.workerNotAssignedSuffix})`;
    }
    const sizeMatch = /^Tickets of size\s+"([^"]+)"\s+cannot move from\s+"([^"]+)"\s+to\s+"([^"]+)"\s+\(allowed sizes:\s*([^)]+)\)\.?$/i.exec(
      reason
    );
    if (sizeMatch?.[1] && sizeMatch[2] && sizeMatch[3] && sizeMatch[4]) {
      return `${tr.sizeNotAllowedPrefix} ${sizeMatch[1]} (${formatStatusId(sizeMatch[2], config, language)} \u2192 ${formatStatusId(sizeMatch[3], config, language)}). ${tr.allowedSizesPrefix} ${sizeMatch[4]}.`;
    }
    const depsMatch = /^Cannot move\s+\S+\s+to\s+"([^"]+)"\s+because it has unfinished dependencies:\s*(.+?)\.?$/i.exec(
      reason
    );
    if (depsMatch?.[1] && depsMatch[2]) {
      const localizedDeps = depsMatch[2].replaceAll("(does not exist)", `(${tr.missingDepSuffix})`);
      return `${tr.pendingDepsPrefix} ${localizedDeps} (\u2192 ${formatStatusId(depsMatch[1], config, language)}).`;
    }
    return reason;
  }
  function translateBackendError(errorCode, errorMessage, config, language) {
    const t = getStrings(language);
    const raw = errorMessage?.trim() ?? "";
    if (language === "es") {
      if (errorCode === "PROJECT_MISMATCH") {
        return t.errorCodes.PROJECT_MISMATCH;
      }
      if (raw) {
        const translatedReason = translateTransitionReason(raw, config, language);
        if (translatedReason !== raw) {
          return translatedReason;
        }
        if (raw === "Could not open the backlog board.") {
          return t.errors.openBoardFailed;
        }
        if (raw === "There is no initialized .loomwork/ directory to open the board.") {
          return t.board.notInitializedBody;
        }
      }
      if (errorCode && errorCode in t.errorCodes) {
        return raw || t.errorCodes[errorCode];
      }
    }
    if (raw) {
      return raw;
    }
    if (errorCode && errorCode in t.errorCodes) {
      return t.errorCodes[errorCode];
    }
    return t.errors.operationFailed;
  }

  // ../board-ui/src/i18n/index.ts
  function getPanelStrings(language) {
    return language === "es" ? es : en;
  }

  // ../board-ui/src/state/actions.ts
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
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
    const cols = root.querySelectorAll("[data-status-col]");
    for (const col of cols) {
      const status = col.dataset.statusCol;
      if (!status) {
        continue;
      }
      const existingHint = col.querySelector(".drop-hint");
      existingHint?.remove();
      for (const tempEl of col.querySelectorAll("[data-drag-temp]")) {
        tempEl.remove();
      }
      col.classList.remove(
        "drop-origin",
        "drop-allowed",
        "drop-disabled",
        "is-over",
        "is-drag-expanded"
      );
      if (draggedCard.frontmatter.status === status) {
        col.classList.add("drop-origin");
        continue;
      }
      const match = draggedCard.allowedTransitions.find((item) => item.to === status);
      const allowed = Boolean(match?.allowed);
      const reason = match ? match.allowed ? match.spec.description : translateTransitionReason(
        match.reason ?? match.spec.description,
        state.snapshot?.config,
        language
      ) : `${t.drag.transitionNotAllowedPrefix} "${draggedCard.frontmatter.status}" \u2192 "${status}".`;
      const hintEl = document.createElement("div");
      if (allowed) {
        col.classList.add("drop-allowed");
        hintEl.className = "drop-hint drop-hint-ok";
        hintEl.textContent = match?.spec.requiresReason ? t.drag.dropAskReason : match?.spec.requiresPr ? t.drag.dropAskPr : t.drag.dropHere;
        if (col.classList.contains("is-collapsed")) {
          const rail = col.querySelector(".collapsed-rail");
          const titleText = rail?.querySelector(".collapsed-title")?.textContent ?? status;
          const countText = rail?.querySelector(".col-count")?.textContent ?? "0";
          if (rail) {
            rail.hidden = true;
          }
          col.classList.remove("is-collapsed");
          col.classList.add("is-drag-expanded");
          col.dataset.dragExpanded = "1";
          const headerEl = document.createElement("div");
          headerEl.className = "col-header";
          headerEl.dataset.dragTemp = "1";
          const titleWrap = document.createElement("div");
          titleWrap.className = "col-title-wrap";
          const titleEl = document.createElement("h2");
          titleEl.className = "col-title";
          titleEl.textContent = titleText;
          titleWrap.appendChild(titleEl);
          const rightEl = document.createElement("div");
          rightEl.className = "col-header-right";
          const countEl = document.createElement("span");
          countEl.className = "col-count";
          countEl.textContent = countText;
          rightEl.appendChild(countEl);
          headerEl.appendChild(titleWrap);
          headerEl.appendChild(rightEl);
          hintEl.dataset.dragTemp = "1";
          const cardsEl = document.createElement("div");
          cardsEl.className = "col-cards";
          cardsEl.dataset.dragTemp = "1";
          const emptyEl = document.createElement("div");
          emptyEl.className = "col-empty";
          emptyEl.textContent = t.common.noTickets;
          cardsEl.appendChild(emptyEl);
          col.appendChild(headerEl);
          col.appendChild(hintEl);
          col.appendChild(cardsEl);
          continue;
        }
      } else {
        col.classList.add("drop-disabled");
        hintEl.className = "drop-hint drop-hint-no";
        hintEl.textContent = reason;
        hintEl.title = reason;
      }
      const header = col.querySelector(".col-header");
      if (header && header.parentElement === col) {
        header.insertAdjacentElement("afterend", hintEl);
      } else if (col.classList.contains("is-collapsed")) {
        col.appendChild(hintEl);
      } else {
        col.prepend(hintEl);
      }
    }
  }
  function clearDragStylesOnDom(root) {
    const cols = root.querySelectorAll("[data-status-col]");
    for (const col of cols) {
      col.classList.remove(
        "drop-origin",
        "drop-allowed",
        "drop-disabled",
        "is-over",
        "is-drag-expanded"
      );
      col.querySelector(".drop-hint")?.remove();
      for (const tempEl of col.querySelectorAll("[data-drag-temp]")) {
        tempEl.remove();
      }
      if (col.dataset.dragExpanded === "1") {
        delete col.dataset.dragExpanded;
        col.classList.add("is-collapsed");
        const rail = col.querySelector(".collapsed-rail");
        if (rail) {
          rail.hidden = false;
        }
      }
    }
    const draggingCards = root.querySelectorAll(".kanban-card.is-dragging");
    for (const card of draggingCards) {
      card.classList.remove("is-dragging");
    }
  }

  // ../board-ui/src/events/drawer-events.ts
  function bindChangeAndSubmitEvents(root, state, deps) {
    const { render, executeMutation, syncUiState } = deps;
    const onChange = (event) => {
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
    };
    const onSubmit = (event) => {
      const form = event.target;
      if (!form) {
        return;
      }
      event.preventDefault();
      if (form.id === "comment-form" && state.selectedTicketId) {
        const input = form.querySelector("#comment-input");
        const text = input?.value.trim() ?? "";
        if (text.length > 0) {
          void executeMutation(
            "backlog.comment",
            { id: state.selectedTicketId, text },
            { clearCommentDraft: true }
          );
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
    };
    root.addEventListener("change", onChange);
    root.addEventListener("submit", onSubmit);
    return () => {
      root.removeEventListener("change", onChange);
      root.removeEventListener("submit", onSubmit);
    };
  }

  // ../board-ui/src/events/input-events.ts
  function bindDragAndKeyboardEvents(root, state, handlers) {
    const { render, triggerTransition, selectTicket, syncUiState } = handlers;
    const onDragStart = (event) => {
      const cardEl = event.target?.closest(
        ".kanban-card[data-ticket-id]"
      );
      if (!cardEl || state.readOnly) {
        event.preventDefault();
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
    };
    const onDragOver = (event) => {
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
    };
    const onDrop = (event) => {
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
    };
    const onDragEnd = () => {
      state.draggingTicketId = null;
      state.dragOverColumn = null;
      clearDragStylesOnDom(root);
    };
    const onKeyDown = (event) => {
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
        if (state.snapshot?.status === "ready" && !state.readOnly) {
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
          kanbanColumnsExpanded: state.kanbanColumnsExpanded,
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
    };
    root.addEventListener("dragstart", onDragStart);
    root.addEventListener("dragover", onDragOver);
    root.addEventListener("drop", onDrop);
    root.addEventListener("dragend", onDragEnd);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      root.removeEventListener("dragstart", onDragStart);
      root.removeEventListener("dragover", onDragOver);
      root.removeEventListener("drop", onDrop);
      root.removeEventListener("dragend", onDragEnd);
      document.removeEventListener("keydown", onKeyDown);
    };
  }

  // ../board-ui/src/views/icons.ts
  var STATUS_META = {
    proposed: { tone: "violet" },
    backlog: { tone: "neutral" },
    ready: { tone: "blue" },
    planning: { tone: "blue" },
    "plan-review": { tone: "amber" },
    "in-progress": { tone: "accent" },
    blocked: { tone: "danger" },
    "in-review": { tone: "amber" },
    done: { tone: "success" },
    discarded: { tone: "muted" }
  };
  function getColumnLabel(status, config, language) {
    const configured = config?.statuses?.find((item) => item.id === status)?.column?.trim();
    if (configured && configured !== en.statuses[status] && configured !== es.statuses[status]) {
      return configured;
    }
    return getPanelStrings(language).statuses[status];
  }
  var TRANSITION_KEY_BY_EDGE = {
    "proposed->backlog": "proposedToBacklog",
    "proposed->discarded": "proposedToDiscarded",
    "backlog->ready": "backlogToReady",
    "ready->backlog": "readyToBacklog",
    "ready->planning": "readyToPlanning",
    "planning->plan-review": "planningToPlanReview",
    "planning->in-progress": "planningToInProgress",
    "plan-review->in-progress": "planReviewToInProgress",
    "plan-review->planning": "planReviewToPlanning",
    "planning->ready": "unassign",
    "plan-review->ready": "unassign",
    "in-progress->ready": "unassign",
    "blocked->ready": "unassign",
    "in-progress->blocked": "inProgressToBlocked",
    "blocked->in-progress": "blockedToInProgress",
    "in-progress->in-review": "inProgressToInReview",
    "in-review->in-progress": "inReviewToInProgress",
    "in-review->done": "markDone",
    "in-progress->done": "markDone",
    "discarded->backlog": "discardedToBacklog"
  };
  function transitionButtonLabel(from, to, config, language) {
    const t = getPanelStrings(language);
    if (to === "discarded" && from !== "proposed") {
      return t.transitions.discard;
    }
    const key = TRANSITION_KEY_BY_EDGE[`${from}->${to}`];
    if (key) {
      return t.transitions[key];
    }
    return `${t.common.moveToPrefix} ${getColumnLabel(to, config, language)}`;
  }
  function formatRoleLabel(role, language) {
    if (!role) return getPanelStrings(language).common.role;
    return role.split("-").map((part) => part.length > 0 ? part[0].toUpperCase() + part.slice(1) : part).join(" ");
  }
  function formatRoleTooltip(role, config, language) {
    const t = getPanelStrings(language);
    if (role === "owner") {
      return `${t.common.rolePrefix} ${t.common.ownerHuman}`;
    }
    const entry = config?.roster?.[role];
    if (!entry) {
      return `${t.common.rolePrefix} ${role}`;
    }
    const details = [
      entry.tool,
      entry.model,
      entry.effort ? `${t.common.effort}: ${entry.effort}` : null
    ].filter(Boolean);
    return details.length > 0 ? `${t.common.rolePrefix} ${role} (${details.join(" \xB7 ")})` : `${t.common.rolePrefix} ${role}`;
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
  function formatShortDate(iso, language) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return iso;
    }
    return new Intl.DateTimeFormat(language === "es" ? "es-ES" : "en-US", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  }

  // ../board-ui/src/views/no-loomwork-view.ts
  var INIT_COMMAND = "npx loomwork init";
  function renderNoLoomworkHtml(snapshot, canOpenOther, language) {
    const t = getPanelStrings(language ?? snapshot.language);
    const text = t.noLoomwork;
    const others = (snapshot.otherBoards ?? []).filter((board) => board.key !== null);
    const name = snapshot.project?.name ?? text.noProject;
    const othersHtml = canOpenOther && others.length > 0 ? `<div class="no-loomwork-others">
          <h3>${escapeHtmlText(text.otherBoardsHeading)}</h3>
          <ul class="no-loomwork-list">
            ${others.map(
      (board) => `<li>
              <button type="button" class="btn btn-secondary btn-sm" data-open-board-key="${escapeHtmlText(board.key ?? "")}"
                aria-label="${escapeHtmlText(text.openBoardAria.replace("{name}", board.name))}"
                title="${escapeHtmlText(board.path)}">${escapeHtmlText(board.name)}</button>
            </li>`
    ).join("")}
          </ul>
        </div>` : "";
    return `
    <section class="empty-screen no-loomwork">
      <div class="empty-card">
        <h2 class="no-loomwork-project" title="${escapeHtmlText(snapshot.project?.path ?? "")}">${escapeHtmlText(name)}</h2>
        ${snapshot.project ? `<p>${escapeHtmlText(text.body)}</p>` : ""}
        ${snapshot.project ? `<p class="no-loomwork-hint">${escapeHtmlText(text.commandLabel)}</p>
        <div class="no-loomwork-command">
          <code>${escapeHtmlText(INIT_COMMAND)}</code>
          <button type="button" id="btn-copy-init" class="btn btn-secondary btn-sm">${escapeHtmlText(text.copy)}</button>
        </div>` : ""}
        ${othersHtml}
      </div>
    </section>
  `;
  }

  // ../board-ui/src/events/project-events.ts
  async function copyToClipboard(text, actions) {
    if (actions.copyText) {
      await actions.copyText(text);
      return;
    }
    await navigator.clipboard.writeText(text);
  }
  function handleProjectClick(target, state, actions, render) {
    const copyBtn = target.closest("#btn-copy-init");
    if (copyBtn) {
      const strings = getPanelStrings(resolveStateLanguage(state)).noLoomwork;
      void copyToClipboard(INIT_COMMAND, actions).then(() => {
        copyBtn.textContent = strings.copied;
        setTimeout(() => {
          if (copyBtn.isConnected) {
            copyBtn.textContent = strings.copy;
          }
        }, 1500);
      }).catch(() => void 0);
      return true;
    }
    const openBtn = target.closest("[data-open-board-key]");
    if (openBtn?.dataset.openBoardKey && actions.openProjectBoard) {
      void Promise.resolve(actions.openProjectBoard(openBtn.dataset.openBoardKey)).then((res) => {
        if (res && typeof res === "object" && "ok" in res && !res.ok) {
          state.errorBanner = res.error ?? getPanelStrings(resolveStateLanguage(state)).errors.openBoardFailed;
          render();
        }
      }).catch((error) => {
        state.errorBanner = error instanceof Error ? error.message : String(error);
        render();
      });
      return true;
    }
    return false;
  }

  // ../board-ui/src/events/events.ts
  function bindPanelEvents(root, state, actions, handlers) {
    const { render, refreshBacklog, executeMutation, triggerTransition, selectTicket, syncUiState } = handlers;
    let searchSyncTimer = null;
    const onClick = (event) => {
      const target = event.target;
      if (!target) {
        return;
      }
      const externalLink = target.closest("[data-external-href]");
      if (externalLink) {
        event.preventDefault();
        const href = externalLink.dataset.externalHref;
        if (href) {
          void actions.openExternal(href);
        }
        return;
      }
      if (handleProjectClick(target, state, actions, render)) {
        return;
      }
      if (target.closest("#btn-refresh") || target.closest("#btn-retry-load")) {
        void refreshBacklog();
        return;
      }
      const langBtn = target.closest("[data-set-language]");
      if (langBtn) {
        const nextLang = langBtn.dataset.setLanguage;
        if (nextLang === "es" || nextLang === "en") {
          handlers.setLanguage?.(nextLang);
        }
        return;
      }
      if (target.closest("#btn-open-board") && actions.openBoard) {
        const language = resolveStateLanguage(state);
        const fallback = getPanelStrings(language).errors.openBoardFailed;
        void Promise.resolve(actions.openBoard()).then((res) => {
          if (res && typeof res === "object" && "ok" in res && !res.ok) {
            const errObj = res;
            const raw = typeof errObj.error === "string" && errObj.error.trim() || typeof errObj.errorMessage === "string" && errObj.errorMessage.trim() || "";
            state.errorBanner = raw ? translateBackendError(void 0, raw, state.snapshot?.config, language) : fallback;
            render();
          }
        }).catch((error) => {
          const msg = error instanceof Error ? error.message.trim() : String(error ?? "").trim();
          state.errorBanner = msg || fallback;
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
      if (target.closest("#btn-new-ticket") && !state.readOnly) {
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
      const colToggleBtn = target.closest("[data-toggle-kanban-col]");
      if (colToggleBtn) {
        const status = colToggleBtn.dataset.toggleKanbanCol;
        if (status) {
          const filtered = state.snapshot ? filterTickets(state.snapshot.tickets, state.filters) : [];
          const itemsCount = filtered.filter((item) => item.frontmatter.status === status).length;
          const currentCollapsed = isKanbanColumnCollapsed(status, itemsCount, state);
          const nextExpanded = currentCollapsed;
          state.kanbanColumnsExpanded = {
            ...state.kanbanColumnsExpanded,
            [status]: nextExpanded
          };
          if (status === "discarded") {
            state.discardedExpanded = nextExpanded;
          }
          void syncUiState({
            kanbanColumnsExpanded: state.kanbanColumnsExpanded,
            ...status === "discarded" ? { discardedExpanded: state.discardedExpanded } : {}
          });
          render();
        }
        return;
      }
      if (target.closest("#btn-toggle-discarded")) {
        state.discardedExpanded = !state.discardedExpanded;
        state.kanbanColumnsExpanded = {
          ...state.kanbanColumnsExpanded,
          discarded: state.discardedExpanded
        };
        void syncUiState({
          discardedExpanded: state.discardedExpanded,
          kanbanColumnsExpanded: state.kanbanColumnsExpanded
        });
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
        if (url) {
          void actions.openExternal(url);
        }
        return;
      }
      const openWtBtn = target.closest("[data-open-worktree]");
      if (openWtBtn && actions.openWorktree) {
        const wsId = openWtBtn.dataset.openWorktree;
        if (wsId) {
          void actions.openWorktree(wsId);
        }
        return;
      }
      const focusChatBtn = target.closest("[data-focus-chat]");
      if (focusChatBtn && actions.focusWorkerChat) {
        const termId = focusChatBtn.dataset.focusChat;
        if (termId) {
          void actions.focusWorkerChat(termId);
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
    };
    const onInput = (event) => {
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
    };
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    const cleanupDrawer = bindChangeAndSubmitEvents(root, state, {
      render,
      executeMutation,
      syncUiState
    });
    const cleanupDragAndKeys = bindDragAndKeyboardEvents(root, state, {
      render,
      triggerTransition,
      selectTicket,
      syncUiState
    });
    return () => {
      if (searchSyncTimer) {
        clearTimeout(searchSyncTimer);
        searchSyncTimer = null;
      }
      root.removeEventListener("click", onClick);
      root.removeEventListener("input", onInput);
      cleanupDrawer();
      cleanupDragAndKeys();
    };
  }

  // ../board-ui/src/views/board-toolbar.ts
  function hasAnyFilter(state) {
    const f = state.filters;
    return f.role !== "all" || f.area !== "all" || f.type !== "all" || f.priority !== "all" || f.search.trim().length > 0;
  }
  function renderFilterSelectsHtml(state) {
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
    const f = state.filters;
    const roles = getConfiguredPanelRoles(state.snapshot?.config);
    const roleOpts = roles.map(
      (r) => `<option value="${escapeHtmlText(r)}"${f.role === r ? " selected" : ""}>${escapeHtmlText(formatRoleLabel(r, language))}</option>`
    ).join("");
    const areaOpts = (state.snapshot?.config?.fields.areas ?? []).map((a) => `<option value="${a}"${f.area === a ? " selected" : ""}>${a}</option>`).join("");
    const typeOpts = PANEL_TICKET_TYPES.map(
      (type) => `<option value="${type}"${f.type === type ? " selected" : ""}>${type}</option>`
    ).join("");
    const prioOpts = PANEL_TICKET_PRIORITIES.map(
      (p) => `<option value="${p}"${f.priority === p ? " selected" : ""}>${escapeHtmlText(t.priorities[p])}</option>`
    ).join("");
    return `
    <select id="filter-role" class="select" aria-label="${escapeHtmlText(t.toolbar.roleFilterAria)}">
      <option value="all">${escapeHtmlText(t.toolbar.roleAll)}</option>
      ${roleOpts}
    </select>
    <select id="filter-area" class="select" aria-label="${escapeHtmlText(t.toolbar.areaFilterAria)}">
      <option value="all">${escapeHtmlText(t.toolbar.areaAll)}</option>
      ${areaOpts}
    </select>
    <select id="filter-type" class="select" aria-label="${escapeHtmlText(t.toolbar.typeFilterAria)}">
      <option value="all">${escapeHtmlText(t.toolbar.typeAll)}</option>
      ${typeOpts}
    </select>
    <select id="filter-priority" class="select" aria-label="${escapeHtmlText(t.toolbar.priorityFilterAria)}">
      <option value="all">${escapeHtmlText(t.toolbar.priorityAll)}</option>
      ${prioOpts}
    </select>
  `;
  }
  function renderSearchInputHtml(state, compact) {
    const t = getPanelStrings(resolveStateLanguage(state));
    return `
    <div class="search-wrap">
      <input
        id="board-search"
        type="search"
        class="input search-input"
        value="${escapeHtmlText(state.filters.search)}"
        placeholder="${escapeHtmlText(compact ? t.toolbar.searchPlaceholderCompact : t.toolbar.searchPlaceholderFull)}"
        aria-label="${escapeHtmlText(t.toolbar.searchAria)}"
      />
      <kbd class="kbd-hint">/</kbd>
    </div>
  `;
  }
  function renderFiltersBar(state, viewMode) {
    const t = getPanelStrings(resolveStateLanguage(state));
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
            title="${escapeHtmlText(t.toolbar.toggleFiltersTitle)}"
          >
            ${renderFilterIconSvg()}
            <span>${escapeHtmlText(t.toolbar.filtersButton)}</span>
            ${activeDropdowns > 0 ? `<span class="count-pill is-accent">${activeDropdowns}</span>` : ""}
          </button>
          ${activeAny ? `<button type="button" id="btn-clear-filters" class="btn btn-ghost btn-sm" title="${escapeHtmlText(t.toolbar.clearFiltersTitle)}">${escapeHtmlText(t.toolbar.clearFilters)}</button>` : ""}
        </div>
        ${state.compactFiltersOpen ? `<div class="compact-filters-drawer">${selectsHtml}</div>` : ""}
      </div>
    `;
    }
    return `
    <div class="filters-bar">
      ${renderSearchInputHtml(state, false)}
      ${selectsHtml}
      ${activeAny ? `<button type="button" id="btn-clear-filters" class="btn btn-ghost btn-sm">${escapeHtmlText(t.toolbar.clearFilters)}</button>` : ""}
      <div class="shortcuts-legend" title="${escapeHtmlText(t.toolbar.shortcutsTitle)}">
        <span><kbd>n</kbd> ${escapeHtmlText(t.toolbar.shortcutNew)}</span>
        <span><kbd>j</kbd>/<kbd>k</kbd> ${escapeHtmlText(t.toolbar.shortcutNavigate)}</span>
        <span><kbd>\u21B5</kbd> ${escapeHtmlText(t.toolbar.shortcutOpen)}</span>
      </div>
    </div>
  `;
  }
  function renderPhaseBar(state) {
    const snapshot = state.snapshot;
    if (!snapshot || !snapshot.config) {
      return "";
    }
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
    const filteredWithoutPhase = filterTickets(snapshot.tickets, state.filters, {
      includePhase: false
    });
    const summaries = computePhaseSummaries(filteredWithoutPhase, snapshot.config.phases);
    const activeSummary = summaries.find((item) => item.phase === state.filters.phase) ?? summaries[0];
    const phaseById = new Map(snapshot.config.phases.map((p) => [p.id, p]));
    const formatPhaseLabels = (phase) => {
      if (phase === "all") {
        return { label: t.common.allPhases, shortLabel: t.common.allPhasesShort };
      }
      if (phase === null) {
        return { label: t.common.noPhase, shortLabel: t.common.noPhase };
      }
      const cfgPhase = phaseById.get(phase);
      return {
        label: `${t.common.phase} ${phase}${cfgPhase ? ` \xB7 ${cfgPhase.name}` : ""}`,
        shortLabel: `${t.common.phaseShortPrefix}${phase}`
      };
    };
    const tabsHtml = summaries.map((summary) => {
      const isActive = summary.phase === state.filters.phase;
      const phaseValue = summary.phase === "all" ? "all" : summary.phase === null ? "null" : String(summary.phase);
      const labels = formatPhaseLabels(summary.phase);
      return `
        <button
          type="button"
          role="tab"
          aria-selected="${isActive ? "true" : "false"}"
          class="phase-tab${isActive ? " is-active" : ""}"
          data-phase-select="${phaseValue}"
          title="${escapeHtmlText(labels.label)}"
        >
          <span>${escapeHtmlText(labels.shortLabel)}</span>
          <span class="phase-count">${summary.doneCount}/${summary.total}</span>
        </button>
      `;
    }).join("");
    const activeCounts = activeSummary?.countsByStatus;
    const breakdownHtml = activeCounts ? ["ready", "planning", "plan-review", "in-progress", "blocked", "in-review", "done"].filter((s) => activeCounts[s] > 0).map(
      (s) => `<span class="status-pill tone-${STATUS_META[s].tone}">${escapeHtmlText(getColumnLabel(s, snapshot.config, language))}: ${activeCounts[s]}</span>`
    ).join("") : "";
    const activeLabels = activeSummary ? formatPhaseLabels(activeSummary.phase) : null;
    return `
    <div class="phase-strip">
      <div class="phase-tabs-wrap">
        <div class="phase-tabs" role="tablist" aria-label="${escapeHtmlText(t.toolbar.phasesAria)}">
          ${tabsHtml}
        </div>
      </div>
      ${activeSummary && activeLabels ? `
        <div class="phase-progress-wrap">
          <div class="phase-progress-meta">
            <span class="phase-progress-label">${escapeHtmlText(activeLabels.label)}</span>
            <span class="phase-progress-pct">${activeSummary.percent}${escapeHtmlText(t.toolbar.completedSuffix)}</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${activeSummary.percent}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill" style="width: ${activeSummary.percent}%"></div>
          </div>
          ${breakdownHtml ? `<div class="phase-breakdown">${breakdownHtml}</div>` : ""}
        </div>` : ""}
    </div>
  `;
  }

  // ../board-ui/src/views/card-view.ts
  function getColumnDropEvaluation(draggedCard, targetStatus, language) {
    const t = getPanelStrings(language);
    const fromStatus = draggedCard.frontmatter.status;
    if (fromStatus === targetStatus) {
      return { allowed: false, reason: t.drag.alreadyInColumn };
    }
    const match = draggedCard.allowedTransitions.find((item) => item.to === targetStatus);
    if (!match) {
      return {
        allowed: false,
        reason: `${t.drag.transitionNotAllowedPrefix} "${fromStatus}" \u2192 "${targetStatus}".`
      };
    }
    if (!match.allowed) {
      return {
        allowed: false,
        reason: match.reason ?? t.drag.transitionNotAllowedCore,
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
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
    const fm = card.frontmatter;
    const agentLabel = card.liveAgent ? t.agentStates[card.liveAgent.state] ?? card.liveAgent.label : "";
    const liveDot = card.liveAgent ? `<span class="live-agent-pill tone-${card.liveAgent.tone}" title="${escapeHtmlText(`${card.liveAgent.title ?? formatRoleLabel(fm.role, language)}: ${agentLabel}`)}"><span class="live-dot ${card.liveAgent.pulse ? "is-pulsing" : ""}"></span><span>${escapeHtmlText(agentLabel)}</span></span>` : "";
    const criticalBadge = isCardCritical(card, state.snapshot?.config) ? `<span class="chip chip-critical" title="${escapeHtmlText(t.common.criticalTooltip)}">${escapeHtmlText(t.common.critical)}</span>` : "";
    const epicSummary = fm.epic ? state.snapshot?.epics?.find((e) => e.id === fm.epic) : void 0;
    const epicBadge = fm.epic ? `<span class="chip chip-epic" title="${escapeHtmlText(epicSummary ? `${fm.epic}: ${epicSummary.title}` : fm.epic)}">${escapeHtmlText(fm.epic)}</span>` : "";
    const prLabel = card.prStatus ? t.prStates[card.prStatus.state] ?? card.prStatus.label : "";
    const prBadge = fm.pr ? `<span class="chip chip-pr pr-${card.prStatus?.state ?? "open"}" title="PR #${fm.pr}${card.prStatus ? ` (${escapeHtmlText(prLabel)})` : ""}">#${fm.pr}${card.prStatus ? ` \xB7 ${escapeHtmlText(prLabel)}` : ""}</span>` : "";
    const depsBadge = card.pendingDepsCount > 0 ? `<span class="chip chip-deps-pending" title="${escapeHtmlText(t.common.depsPendingTitle)}">${card.pendingDepsCount} ${escapeHtmlText(t.common.depShort)}</span>` : fm.deps.length > 0 ? `<span class="chip chip-deps-ok" title="${escapeHtmlText(t.common.depsDoneTitle)}">${fm.deps.length} ${escapeHtmlText(t.common.depShort)} \u2713</span>` : "";
    const areasHtml = fm.area.map((area) => `<span class="chip chip-area">${escapeHtmlText(area)}</span>`).join("");
    return {
      liveDot,
      criticalBadge,
      epicBadge,
      prBadge,
      depsBadge,
      areasHtml,
      dorBadge: renderDorBadge(card, language)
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
  function failingDorRules(card, language) {
    if (card.frontmatter.status !== "ready" || !card.dor || card.dor.ready) {
      return [];
    }
    return card.dor.rules.filter((r) => !r.ok).map((r) => `${r.id}: ${translateDorRuleMessage(r, language)}`);
  }
  function renderDorBadge(card, language) {
    const failing = failingDorRules(card, language);
    if (failing.length === 0) {
      return "";
    }
    const t = getPanelStrings(language);
    return `<span class="chip chip-dor-warn" title="${escapeHtmlText(`${t.card.dorWarnTitle}
${failing.join("\n")}`)}">\u26A0 DoR</span>`;
  }
  function renderWipBadge(wip, language) {
    const t = getPanelStrings(language);
    const over = wip.over.length > 0;
    const title = over ? `${t.card.wipOverPrefix} ${wip.over.map((v) => `${v.actorKey ?? t.common.total} ${v.active.length}/${v.limit}`).join(", ")}` : `${t.card.wipActiveHintPrefix} ${wip.maxActivePerActor} ${t.card.wipActiveHintSuffix}`;
    return `<span class="wip-badge${over ? " is-over" : ""}" title="${escapeHtmlText(title)}">WIP ${wip.active}/${wip.maxActive}</span>`;
  }
  function renderKanbanCard(card, state) {
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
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
      ${state.readOnly ? "" : 'draggable="true"'}
      tabindex="0"
      data-ticket-id="${escapeHtmlText(fm.id)}"
      aria-label="${escapeHtmlText(`${fm.id} ${fm.title}`)}"
    >
      <div class="card-top">
        <div class="card-id-group">
          <span class="card-id">${escapeHtmlText(fm.id)}</span>
          <span class="prio-dot prio-${fm.priority}" title="${escapeHtmlText(`${t.card.priorityTitlePrefix} ${t.priorities[fm.priority]}`)}"></span>
        </div>
        ${liveDot}
      </div>
      <h3 class="card-title">${escapeHtmlText(fm.title)}</h3>
      <div class="card-meta">
        <span class="chip chip-agent" title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config, language))}">
          ${renderRoleIconSvg(fm.role)}
          <span>${escapeHtmlText(formatRoleLabel(fm.role, language))}</span>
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
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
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
        <span class="prio-dot prio-${fm.priority}" title="${escapeHtmlText(`${t.card.priorityTitlePrefix} ${t.priorities[fm.priority]}`)}"></span>
        <span class="card-id">${escapeHtmlText(fm.id)}</span>
        <span class="list-row-title">${escapeHtmlText(fm.title)}</span>
        ${liveDot}
      </div>
      <div class="list-row-line2">
        <span class="chip chip-agent" title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config, language))}">
          ${renderRoleIconSvg(fm.role)}
          <span>${escapeHtmlText(formatRoleLabel(fm.role, language))}</span>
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

  // ../board-ui/src/views/list-view.ts
  function renderCompactListHtml(state, grouped) {
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
    const groupsHtml = KANBAN_STATUS_ORDER.map((status) => {
      const meta = STATUS_META[status];
      const colLabel = getColumnLabel(status, state.snapshot?.config, language);
      const items = grouped[status];
      const isCollapsed = isListGroupCollapsed(status, state.collapsedListGroups);
      const rowsHtml = !isCollapsed ? items.length > 0 ? `<div class="list-group-rows">${items.map((card) => renderCompactListRow(card, state)).join("")}</div>` : `<div class="list-group-empty">${escapeHtmlText(t.common.noTickets)}</div>` : "";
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

  // ../board-ui/src/views/board-view.ts
  function renderBoardHtml(state) {
    const viewMode = resolveViewMode(state.surface, state.viewportWidth);
    const snapshot = state.snapshot;
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
    const proposalsCount = snapshot?.tickets.filter((item) => item.frontmatter.status === "proposed").length ?? 0;
    const langSwitchBtn = state.capabilities.setLanguage ? `<div class="lang-switch" role="group" aria-label="${escapeHtmlText(t.board.languageSwitchAria)}">
        <button
          type="button"
          class="btn btn-ghost lang-switch-btn${language === "es" ? " is-active" : ""}"
          data-set-language="es"
          aria-pressed="${language === "es" ? "true" : "false"}"
          title="${escapeHtmlText(t.board.switchToSpanishTitle)}"
        >ES</button>
        <button
          type="button"
          class="btn btn-ghost lang-switch-btn${language === "en" ? " is-active" : ""}"
          data-set-language="en"
          aria-pressed="${language === "en" ? "true" : "false"}"
          title="${escapeHtmlText(t.board.switchToEnglishTitle)}"
        >EN</button>
      </div>` : "";
    const openBoardBtn = state.surface !== "editor" && state.capabilities.openBoard ? `<button
          type="button"
          id="btn-open-board"
          class="btn btn-secondary btn-sm btn-open-board"
          title="${escapeHtmlText(t.board.openBoardTitle)}"
          aria-label="${escapeHtmlText(t.board.openBoardAria)}"
          ${snapshot?.status !== "ready" ? "disabled" : ""}
        >
          ${renderExpandIconSvg()}
          <span class="btn-open-board-label">${escapeHtmlText(t.board.openBoardLabel)}</span>
        </button>` : "";
    const projectLabel = snapshot?.source === "setting" ? `${t.board.manualPath}: ${snapshot.config?.project.name ?? "backlog"}` : snapshot?.config?.project.name ?? "backlog";
    const projectTitle = snapshot?.backlogDir ? `${projectLabel} \u2014 ${snapshot.backlogDir}` : projectLabel;
    const repoBadgeHtml = snapshot?.status === "ready" ? `<span class="repo-badge" title="${escapeHtmlText(projectTitle)}">${escapeHtmlText(projectLabel)}</span>` : "";
    const wipBadgeHtml = snapshot?.status === "ready" && snapshot.wip ? renderWipBadge(snapshot.wip, language) : "";
    const warnBadgeHtml = snapshot && snapshot.checkIssuesCount > 0 ? `<span class="badge-warn" title="${escapeHtmlText(t.board.warningsTitle)}">${snapshot.checkIssuesCount} ${escapeHtmlText(t.board.warningsSuffix)}</span>` : "";
    const proposalsBtnHtml = `
    <button
      type="button"
      id="btn-proposals"
      class="btn btn-secondary btn-sm${state.proposalsOpen ? " is-active" : ""}"
    >
      <span>${escapeHtmlText(t.board.proposals)}</span>
      <span class="count-pill${proposalsCount > 0 ? " is-accent" : ""}">${proposalsCount}</span>
    </button>
  `;
    const newTicketBtnHtml = state.readOnly || snapshot?.status === "not-initialized" ? "" : `<button type="button" id="btn-new-ticket" class="btn btn-primary btn-sm" ${snapshot?.status !== "ready" ? "disabled" : ""}>
        ${escapeHtmlText(t.board.newTicket)}
      </button>`;
    const refreshBtnHtml = `
    <button type="button" id="btn-refresh" class="btn btn-ghost btn-icon" title="${escapeHtmlText(t.board.refreshTitle)}" aria-label="${escapeHtmlText(t.board.refreshAria)}">
      \u21BB
    </button>
  `;
    const headerHtml = viewMode === "list" ? `
    <header class="topbar topbar-list">
      <div class="topbar-row topbar-row-primary">
        <div class="brand">
          <span class="brand-title">${escapeHtmlText(t.board.brandTitle)}</span>
          ${repoBadgeHtml}
        </div>
        <div class="topbar-actions">
          ${langSwitchBtn}
          ${openBoardBtn}
          ${refreshBtnHtml}
        </div>
      </div>
      <div class="topbar-row topbar-row-secondary">
        <div class="topbar-badges">
          ${wipBadgeHtml}
          ${warnBadgeHtml}
        </div>
        <div class="topbar-actions">
          ${proposalsBtnHtml}
          ${newTicketBtnHtml}
        </div>
      </div>
    </header>
  ` : `
    <header class="topbar">
      <div class="topbar-left">
        <div class="brand">
          <span class="brand-title">${escapeHtmlText(t.board.brandTitle)}</span>
          ${repoBadgeHtml}
          ${wipBadgeHtml}
          ${warnBadgeHtml}
        </div>
      </div>
      <div class="topbar-actions">
        ${proposalsBtnHtml}
        ${newTicketBtnHtml}
        ${langSwitchBtn}
        ${openBoardBtn}
        ${refreshBtnHtml}
      </div>
    </header>
  `;
    const errorBannerHtml = state.errorBanner ? `<div class="banner banner-danger" role="alert">
        <div class="banner-body">
          <strong>${escapeHtmlText(t.board.operationRejected)}</strong>
          <span>${escapeHtmlText(state.errorBanner)}</span>
        </div>
        <button type="button" class="btn-close-banner" data-dismiss-banner="error" aria-label="${escapeHtmlText(t.board.dismissBannerAria)}">\xD7</button>
      </div>` : "";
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
    if (!snapshot && state.fatalMessage) {
      return `
      ${headerHtml}
      <section class="empty-screen">
        <div class="empty-card">
          <h2>${escapeHtmlText(t.board.loadErrorHeading)}</h2>
          <p>${escapeHtmlText(state.fatalMessage)}</p>
          <div class="empty-actions">
            <button type="button" id="btn-retry-load" class="btn btn-primary btn-sm">${escapeHtmlText(t.board.retry)}</button>
          </div>
        </div>
      </section>
    `;
    }
    if (snapshot?.status === "not-initialized" && snapshot.project !== void 0) {
      return `
      ${headerHtml}
      ${renderNoLoomworkHtml(snapshot, Boolean(state.capabilities.openProjectBoard), language)}
    `;
    }
    if (!snapshot || snapshot.status !== "ready") {
      const isError = snapshot?.status === "error";
      const rawSnapshotErr = snapshot?.errorMessage;
      const displayErr = rawSnapshotErr ? translateBackendError(snapshot?.errorCode, rawSnapshotErr, snapshot?.config, language) : t.board.notInitializedBody;
      return `
      ${headerHtml}
      ${errorBannerHtml}
      <section class="empty-screen">
        <div class="empty-card">
          <h2>${escapeHtmlText(isError ? t.board.loadErrorHeading : t.board.notInitializedHeading)}</h2>
          <p>${escapeHtmlText(displayErr)}</p>
          <div class="empty-actions">
            <button type="button" id="btn-retry-load" class="btn btn-primary btn-sm">${escapeHtmlText(t.board.retry)}</button>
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
            <strong>${escapeHtmlText(t.board.dragRejected)} (${escapeHtmlText(state.rejectedDrag.ticketId)}: ${escapeHtmlText(getColumnLabel(state.rejectedDrag.from, snapshot.config, language))} \u2192 ${escapeHtmlText(getColumnLabel(state.rejectedDrag.to, snapshot.config, language))})</strong>
            <span>${escapeHtmlText(translateTransitionReason(state.rejectedDrag.reason, snapshot.config, language))}</span>
          </div>
          <button type="button" class="btn-close-banner" data-dismiss-banner="drag" aria-label="${escapeHtmlText(t.board.dismissBannerAria)}">\xD7</button>
        </div>` : "",
      errorBannerHtml
    ].join("");
    const noMatches = snapshot.tickets.length > 0 && filtered.length === 0 ? `<div class="empty-filtered">
          <p>${escapeHtmlText(t.board.noFilterMatches)}</p>
          <button type="button" id="btn-reset-empty" class="btn btn-secondary btn-sm">${escapeHtmlText(t.board.resetFilters)}</button>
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
      const colLabel = getColumnLabel(status, snapshot.config, language);
      const items = grouped[status];
      const isCollapsed = isKanbanColumnCollapsed(status, items.length, state);
      let dropClass = "";
      let dropOverlay = "";
      let effectiveCollapsed = isCollapsed;
      if (draggedCard) {
        const evalRes = getColumnDropEvaluation(draggedCard, status, language);
        if (draggedCard.frontmatter.status === status) {
          dropClass = "drop-origin";
        } else if (evalRes.allowed) {
          dropClass = state.dragOverColumn === status ? "drop-allowed is-over" : "drop-allowed";
          if (isCollapsed) {
            effectiveCollapsed = false;
          }
          const hint = evalRes.spec?.requiresReason ? t.drag.dropAskReason : evalRes.spec?.requiresPr ? t.drag.dropAskPr : t.drag.dropHere;
          dropOverlay = `<div class="drop-hint drop-hint-ok">${escapeHtmlText(hint)}</div>`;
        } else {
          dropClass = state.dragOverColumn === status ? "drop-disabled is-over" : "drop-disabled";
          const reason = translateTransitionReason(evalRes.reason, snapshot.config, language);
          dropOverlay = `<div class="drop-hint drop-hint-no" title="${escapeHtmlText(reason)}">${escapeHtmlText(reason)}</div>`;
        }
      }
      if (effectiveCollapsed) {
        return `
        <section
          class="kanban-col is-collapsed ${dropClass}"
          data-status-col="${status}"
          aria-label="${escapeHtmlText(`${t.board.collapsedColAriaPrefix} ${colLabel} ${t.board.collapsedColAriaSuffix}`)}"
        >
          <button
            type="button"
            ${status === "discarded" ? 'id="btn-toggle-discarded"' : ""}
            class="collapsed-rail"
            data-toggle-kanban-col="${status}"
            aria-expanded="false"
            aria-label="${escapeHtmlText(`${t.board.expandColTitlePrefix} ${colLabel} (${items.length})`)}"
            title="${escapeHtmlText(`${t.board.expandColTitlePrefix} ${colLabel} (${items.length})`)}"
          >
            <span class="col-count">${items.length}</span>
            <span class="collapsed-title">${escapeHtmlText(colLabel)}</span>
          </button>
          ${dropOverlay}
        </section>
      `;
      }
      const cardsHtml = items.length > 0 ? items.map((card) => renderKanbanCard(card, state)).join("") : `<div class="col-empty">${escapeHtmlText(t.common.noTickets)}</div>`;
      return `
      <section class="kanban-col ${dropClass}" data-status-col="${status}" aria-label="${escapeHtmlText(colLabel)}">
        <div class="col-header">
          <div class="col-title-wrap">
            <span class="status-dot tone-${meta.tone}"></span>
            <h2 class="col-title">${escapeHtmlText(colLabel)}</h2>
          </div>
          <div class="col-header-right">
            <span class="col-count">${items.length}</span>
            <button
              type="button"
              ${status === "discarded" ? 'id="btn-toggle-discarded"' : ""}
              class="btn btn-ghost btn-xs col-collapse-btn"
              data-toggle-kanban-col="${status}"
              aria-expanded="true"
              aria-label="${escapeHtmlText(`${t.board.collapseColTitle}: ${colLabel}`)}"
              title="${escapeHtmlText(t.board.collapseColTitle)}"
            >\xAB</button>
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

  // ../board-ui/src/views/drawer-sections.ts
  function renderDorWarning(card, language) {
    const failing = failingDorRules(card, language);
    if (failing.length === 0) {
      return "";
    }
    const t = getPanelStrings(language);
    return `
    <div class="drawer-section dor-warning" role="status">
      <div class="section-label"><span class="chip chip-dor-warn">\u26A0 DoR</span> ${escapeHtmlText(t.drawer.dorFails)}</div>
      <ul class="dor-rules">${failing.map((rule) => `<li>${escapeHtmlText(rule)}</li>`).join("")}</ul>
    </div>`;
  }
  function renderTddSection(card, language) {
    const tdd = card.frontmatter.tdd;
    if (!tdd) {
      return "";
    }
    const t = getPanelStrings(language);
    const unlocksByFile = new Map((tdd.unlocks ?? []).map((u) => [u.file, u]));
    const verifiedBadge = tdd.verified ? `<span class="tdd-badge tone-${tdd.verified.ok ? "success" : "danger"}">${escapeHtmlText(tdd.verified.ok ? t.drawer.tddVerifyOk : t.drawer.tddVerifyFlagged)} \xB7 ${escapeHtmlText(formatShortDate(tdd.verified.at, language))}${tdd.verified.commit ? ` (${escapeHtmlText(tdd.verified.commit.slice(0, 7))})` : ""}</span>` : `<span class="tdd-badge tone-neutral">${escapeHtmlText(t.drawer.tddVerifyPending)}</span>`;
    const testsHtml = tdd.tests.length > 0 ? `<ul class="tdd-tests-list">${tdd.tests.map((file) => {
      const unlock = unlocksByFile.get(file);
      return `<li><code class="mono">${escapeHtmlText(file)}</code>${unlock ? ` <span class="tdd-unlocked">${escapeHtmlText(t.drawer.tddUnlocked)} (${escapeHtmlText(unlock.reason)})</span>` : ""}</li>`;
    }).join("")}</ul>` : `<span class="muted-text">${escapeHtmlText(t.drawer.tddNoTests)}</span>`;
    const redSha = typeof tdd.red === "string" ? tdd.red : tdd.red.sha;
    const redAuthor = typeof tdd.red === "string" ? "" : ` \xB7 ${escapeHtmlText(tdd.red.by)}${tdd.red.dispatch ? ` (${escapeHtmlText(tdd.red.dispatch)})` : ""}`;
    return `
    <div class="drawer-section tdd-section" data-section="tdd">
      <div class="section-label-row">
        <span class="section-label">${escapeHtmlText(t.drawer.tddTitle)}</span>
        ${verifiedBadge}
      </div>
      <div class="tdd-card">
        <div class="tdd-meta-row">
          <span class="meta-k">${escapeHtmlText(t.drawer.tddRedCommit)}</span>
          <span><code class="mono" title="${escapeHtmlText(redSha)}">${escapeHtmlText(redSha.slice(0, 7))}</code>${redAuthor ? `<span class="muted-text">${redAuthor}</span>` : ""}</span>
        </div>
        <div class="tdd-tests-block">
          <span class="meta-k">${escapeHtmlText(t.drawer.tddContractTests)} (${tdd.tests.length})</span>
          ${testsHtml}
        </div>
      </div>
    </div>`;
  }
  function buildHistoryTimeline(card, config, language) {
    const t = getPanelStrings(language);
    const ha = t.historyActions;
    const formatStatus = (raw) => {
      if (typeof raw !== "string" || raw.length === 0) return "?";
      if (raw in t.statuses) {
        return getColumnLabel(raw, config, language);
      }
      return raw;
    };
    const entries = [];
    for (const h of card.frontmatter.history) {
      let title = h.action;
      if (h.action === "create") {
        title = `${ha.createPrefix} ${formatStatus(h.to ?? "backlog")}`;
      } else if (h.action === "propose") {
        title = ha.propose;
      } else if (h.action === "move") {
        title = `${ha.movePrefix} ${formatStatus(h.from)} \u2192 ${formatStatus(h.to)}`;
      } else if (h.action === "approve") {
        title = ha.approve;
      } else if (h.action === "reject") {
        title = ha.reject;
      } else if (h.action === "assign") {
        title = ha.assign;
      } else if (h.action === "edit") {
        title = ha.edit;
      } else if (h.action === "plan") {
        title = ha.plan;
      } else if (h.action === "task") {
        title = ha.task;
      } else if (h.action === "log") {
        title = ha.log;
      } else if (h.action === "report") {
        title = ha.report;
      } else if (h.action === "red") {
        title = ha.red;
      } else if (h.action === "verify") {
        title = ha.verify;
      } else if (h.action === "unlock-test") {
        title = ha.unlockTest;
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

  // ../board-ui/src/views/detail-drawer.ts
  function renderDetailDrawerHtml(state) {
    if (state.surface === "editor" && !state.editorFallbackDrawerOpen) {
      return "";
    }
    const card = findTicketCard(state, state.selectedTicketId);
    if (!card) {
      return "";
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
      state.snapshot?.tickets.map((ticket) => [ticket.frontmatter.id, ticket]) ?? []
    );
    const allowedActionsHtml = card.allowedTransitions.filter((tr) => tr.allowed).map((tr) => {
      const toneClass = tr.to === "discarded" ? "btn-danger-outline" : tr.to === "done" || tr.to === "in-progress" || tr.to === "backlog" ? "btn-primary" : "btn-secondary";
      return `<button
        type="button"
        class="btn ${toneClass} btn-sm"
        data-transition-to="${tr.to}"
        data-requires-reason="${tr.spec.requiresReason ? "1" : "0"}"
        data-requires-pr="${tr.spec.requiresPr ? "1" : "0"}"
        title="${escapeHtmlText(translateTransitionDescription(fm.status, tr.to, tr.spec.description, language))}"
      >${escapeHtmlText(transitionButtonLabel(fm.status, tr.to, config, language))}</button>`;
    }).join("");
    const blockedTransitionsHtml = card.allowedTransitions.filter((tr) => !tr.allowed).map((tr) => {
      const reason = tr.reason ? translateTransitionReason(tr.reason, config, language) : t.drawer.notAllowed;
      return `
      <div class="blocked-transition-row" title="${escapeHtmlText(reason)}">
        <span class="blocked-target">\u2192 ${escapeHtmlText(getColumnLabel(tr.to, config, language))}</span>
        <span class="blocked-reason">${escapeHtmlText(reason)}</span>
      </div>`;
    }).join("");
    const depsHtml = fm.deps.length > 0 ? fm.deps.map((depId) => {
      const dep = byId.get(depId);
      const done = dep?.frontmatter.status === "done";
      const statusText = dep ? getColumnLabel(dep.frontmatter.status, config, language) : t.common.notFound;
      return `<button type="button" class="dep-chip${done ? " is-done" : " is-pending"}" data-open-ticket="${escapeHtmlText(depId)}">
              <span>${done ? "\u2713" : "\u23F3"}</span>
              <span>${escapeHtmlText(depId)}</span>
              <span class="dep-status">${escapeHtmlText(statusText)}</span>
            </button>`;
    }).join("") : `<span class="muted-text">${escapeHtmlText(t.common.none)}</span>`;
    const worktreeBtnHtml = state.capabilities.openWorktree ? `<button
        type="button"
        class="btn btn-secondary btn-xs"
        data-open-worktree="${escapeHtmlText(card.links.worktreeWorkspaceId ?? "")}"
        ${card.links.worktreeWorkspaceId ? "" : `disabled title="${escapeHtmlText(t.drawer.noWorktreeTitle)}"`}
      >
        ${escapeHtmlText(t.drawer.openWorktree)}
      </button>` : "";
    const workerChatBtnHtml = state.capabilities.focusWorkerChat ? `<button
        type="button"
        class="btn btn-secondary btn-xs"
        data-focus-chat="${escapeHtmlText(card.links.workerTerminalId ?? "")}"
        ${card.links.workerTerminalId ? "" : `disabled title="${escapeHtmlText(t.drawer.noWorkerChatTitle)}"`}
      >
        ${escapeHtmlText(t.drawer.workerChat)}
      </button>` : "";
    const linksHtml = `
    <div class="drawer-links">
      <button
        type="button"
        class="btn btn-secondary btn-xs"
        data-open-pr="${escapeHtmlText(card.links.prUrl ?? "")}"
        ${card.links.prUrl ? "" : `disabled title="${escapeHtmlText(t.drawer.noLinkedPrTitle)}"`}
      >
        ${fm.pr ? `${escapeHtmlText(t.drawer.openPrPrefix)}${fm.pr}` : escapeHtmlText(t.drawer.noPr)}
      </button>
      ${worktreeBtnHtml}
      ${workerChatBtnHtml}
    </div>
  `;
    const logTimelineHtml = logEntries.length > 0 ? logEntries.map(
      (entry) => `
          <div class="timeline-item kind-comment">
            <div class="timeline-dot"></div>
            <div class="timeline-content">
              <div class="timeline-head">
                <strong>${escapeHtmlText(entry.by)}</strong>
                ${entry.at ? `<time>${escapeHtmlText(formatShortDate(entry.at, language))}</time>` : ""}
              </div>
              <p class="timeline-detail">${escapeHtmlText(entry.text)}</p>
            </div>
          </div>`
    ).join("") : `<p class="muted-text">${escapeHtmlText(t.drawer.emptyLog)}</p>`;
    const historyHtml = historyTimeline.length > 0 ? historyTimeline.map(
      (entry) => `
          <div class="timeline-item kind-${entry.kind}">
            <div class="timeline-dot"></div>
            <div class="timeline-content">
              <div class="timeline-head">
                <strong>${escapeHtmlText(entry.by)}</strong>
                <span>${escapeHtmlText(entry.title)}</span>
                <time>${escapeHtmlText(formatShortDate(entry.at, language))}</time>
              </div>
              ${entry.detail ? `<p class="timeline-detail">${escapeHtmlText(entry.detail)}</p>` : ""}
            </div>
          </div>`
    ).join("") : `<p class="muted-text">${escapeHtmlText(t.drawer.emptyHistory)}</p>`;
    const liveAgentLabel = card.liveAgent ? t.agentStates[card.liveAgent.state] ?? card.liveAgent.label : "";
    return `
    <aside class="side-drawer" role="dialog" aria-label="${escapeHtmlText(`${t.drawer.ticketDetailAria} ${fm.id}`)}">
      <div class="drawer-header">
        <div class="drawer-header-top">
          <div class="drawer-badges">
            <span class="card-id">${escapeHtmlText(fm.id)}</span>
            <span class="status-badge tone-${statusMeta.tone}">${escapeHtmlText(statusLabel)}</span>
            ${isCardCritical(card, config) ? `<span class="chip chip-critical" title="${escapeHtmlText(t.common.criticalTooltip)}">${escapeHtmlText(t.common.critical)}</span>` : ""}
            ${card.liveAgent ? `<span class="live-agent-pill tone-${card.liveAgent.tone}"><span class="live-dot ${card.liveAgent.pulse ? "is-pulsing" : ""}"></span><span>${escapeHtmlText(liveAgentLabel)}</span></span>` : ""}
          </div>
          <div class="drawer-header-actions">
            ${state.surface !== "editor" ? `<button type="button" id="btn-back-to-list" class="btn btn-secondary btn-xs">${escapeHtmlText(viewMode === "list" ? t.drawer.backToList : t.drawer.back)}</button>` : ""}
            ${state.readOnly ? "" : `<button type="button" id="btn-edit-ticket" class="btn btn-ghost btn-xs">${escapeHtmlText(t.drawer.edit)}</button>`}
            <button type="button" id="btn-close-drawer" class="btn btn-ghost btn-icon" aria-label="${escapeHtmlText(t.drawer.closeDetailAria)}">\xD7</button>
          </div>
        </div>
        <h2 class="drawer-title">${escapeHtmlText(fm.title)}</h2>
      </div>

      <div class="drawer-body">
        ${linksHtml}
        ${renderDorWarning(card, language)}

        ${state.readOnly ? "" : `<div class="drawer-section">
          <div class="section-label">${escapeHtmlText(t.drawer.allowedActionsTitle)}</div>
          <div class="action-buttons">${allowedActionsHtml || `<span class="muted-text">${escapeHtmlText(t.drawer.noTransitions)}</span>`}</div>
          ${blockedTransitionsHtml ? `<div class="blocked-transitions">${blockedTransitionsHtml}</div>` : ""}
        </div>`}

        <div class="meta-grid">
          <div><span class="meta-k">${escapeHtmlText(t.common.phase)}</span><span class="meta-v">${fm.phase === null ? escapeHtmlText(t.common.noPhase) : `${escapeHtmlText(t.common.phase)} ${fm.phase}`}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldEpic)}</span><span class="meta-v">${fm.epic ? (() => {
      const epicInfo = state.snapshot?.epics?.find((e) => e.id === fm.epic);
      return `<span class="mono">${escapeHtmlText(fm.epic)}</span>${epicInfo ? ` \xB7 ${escapeHtmlText(epicInfo.title)}` : ""}`;
    })() : "\u2014"}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldRole)}</span><span class="meta-v inline-v" title="${escapeHtmlText(formatRoleTooltip(fm.role, config, language))}">${renderRoleIconSvg(fm.role)} ${escapeHtmlText(formatRoleLabel(fm.role, language))}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldType)}</span><span class="meta-v">${escapeHtmlText(fm.type)}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldSize)}</span><span class="meta-v">${escapeHtmlText(fm.size)}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldPriority)}</span><span class="meta-v">${escapeHtmlText(t.priorities[fm.priority])}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldBranch)}</span><span class="meta-v mono">${escapeHtmlText(fm.branch ?? "\u2014")}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldAreas)}</span><span class="meta-v">${escapeHtmlText(fm.area.join(", "))}</span></div>
          <div><span class="meta-k">${escapeHtmlText(t.drawer.fieldParent)}</span><span class="meta-v">${fm.parent ? `<button type="button" class="link-inline" data-open-ticket="${escapeHtmlText(fm.parent)}">${escapeHtmlText(fm.parent)}</button>` : "\u2014"}</span></div>
        </div>

        <div class="drawer-section">
          <div class="section-label">${escapeHtmlText(t.drawer.dependencies)}</div>
          <div class="deps-list">${depsHtml}</div>
        </div>

        ${renderTddSection(card, language)}

        <div class="drawer-section" data-section="spec">
          <div class="section-label-row">
            <span class="section-label">${escapeHtmlText(t.drawer.spec)}</span>
            ${specChecklist.total > 0 ? `<span class="checklist-counter">${escapeHtmlText(t.drawer.doneWhenPrefix)} ${specChecklist.done}/${specChecklist.total}</span>` : ""}
          </div>
          <div class="markdown-body" data-spec-markdown="1">
            ${sections.spec.trim().length > 0 ? renderMarkdownToHtml(sections.spec, {
      interactiveChecklist: card.permissions.edit && !state.readOnly
    }) : `<p class="muted-text">${escapeHtmlText(t.drawer.emptySpec)}</p>`}
          </div>
        </div>

        <div class="drawer-section" data-section="plan">
          <div class="section-label-row">
            <span class="section-label">${escapeHtmlText(t.drawer.plan)}</span>
            ${planStats.total > 0 ? `<span class="checklist-counter">${planStats.done}/${planStats.total}</span>` : ""}
          </div>
          <div class="markdown-body" data-plan-markdown="1">
            ${sections.plan.trim().length > 0 ? renderMarkdownToHtml(sections.plan, { interactiveChecklist: false }) : `<p class="muted-text">${escapeHtmlText(t.drawer.emptyPlan)}</p>`}
          </div>
        </div>

        <div class="drawer-section" data-section="log">
          <div class="section-label">${escapeHtmlText(t.drawer.log)} (${logEntries.length})</div>
          <div class="timeline">${logTimelineHtml}</div>
          ${state.readOnly ? "" : `<form id="comment-form" class="comment-form">
            <input
              id="comment-input"
              type="text"
              class="input"
              placeholder="${escapeHtmlText(t.drawer.logInputPlaceholder)}"
              required
            />
            <button type="submit" class="btn btn-primary btn-sm">${escapeHtmlText(t.drawer.logSubmit)}</button>
          </form>`}
        </div>

        <div class="drawer-section" data-section="report">
          <div class="section-label">${escapeHtmlText(t.drawer.report)}</div>
          <div class="markdown-body" data-report-markdown="1">
            ${sections.report.trim().length > 0 ? renderMarkdownToHtml(sections.report, { interactiveChecklist: false }) : `<p class="muted-text">${escapeHtmlText(t.drawer.emptyReport)}</p>`}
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

  // ../board-ui/src/views/modals.ts
  function renderPhaseOptions(selected, phases, language) {
    const t = getPanelStrings(language);
    const opts = [
      `<option value="null"${selected === null ? " selected" : ""}>${escapeHtmlText(t.common.noPhase)}</option>`
    ];
    for (const phase of phases) {
      opts.push(
        `<option value="${phase.id}"${selected === phase.id ? " selected" : ""}>${escapeHtmlText(t.common.phase)} ${phase.id} \xB7 ${escapeHtmlText(phase.name)}</option>`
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
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
    const phases = state.snapshot?.config?.phases ?? [];
    const areas = state.snapshot?.config?.fields.areas ?? [];
    const roles = getConfiguredPanelRoles(state.snapshot?.config);
    const defaultRole = roles.includes("builder") ? "builder" : roles[0] ?? "orchestrator";
    const prefix = state.snapshot?.config?.project.ticketPrefix ?? "ID";
    if (modal.kind === "transition") {
      return `
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card" role="dialog" aria-label="${escapeHtmlText(t.modals.confirmTransitionAria)}">
          <div class="modal-header">
            <h3>${escapeHtmlText(modal.ticketId)}: ${escapeHtmlText(getColumnLabel(modal.from, state.snapshot?.config, language))} \u2192 ${escapeHtmlText(getColumnLabel(modal.to, state.snapshot?.config, language))}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1" aria-label="${escapeHtmlText(t.common.closeModalAria)}">\xD7</button>
          </div>
          <form id="modal-transition-form" class="modal-form">
            ${modal.requiresReason ? `<label class="field">
                    <span>${escapeHtmlText(t.modals.requiredReason)}</span>
                    <textarea name="reason" class="textarea" rows="3" required placeholder="${escapeHtmlText(t.modals.reasonPlaceholder)}"></textarea>
                  </label>` : ""}
            ${modal.requiresPr ? `<label class="field">
                    <span>${escapeHtmlText(t.modals.prNumber)}</span>
                    <input name="pr" type="number" min="1" class="input" required value="${modal.defaultPr ?? ""}" placeholder="${escapeHtmlText(t.modals.prPlaceholder)}" />
                  </label>
                  <label class="field">
                    <span>${escapeHtmlText(t.modals.branchOptional)}</span>
                    <input name="branch" type="text" class="input" value="${escapeHtmlText(modal.defaultBranch ?? "")}" placeholder="feature/..." />
                  </label>` : ""}
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">${escapeHtmlText(t.common.cancel)}</button>
              <button type="submit" class="btn btn-primary btn-sm">${escapeHtmlText(t.common.confirm)}</button>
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
        <div class="modal-card modal-lg" role="dialog" aria-label="${escapeHtmlText(modal.kind === "create" ? t.modals.newTicketAria : `${t.modals.editPrefix} ${fm?.id ?? ""}`)}">
          <div class="modal-header">
            <h3>${escapeHtmlText(modal.kind === "create" ? t.modals.createHeading : `${t.modals.editPrefix} ${fm?.id ?? ""}`)}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1" aria-label="${escapeHtmlText(t.common.closeModalAria)}">\xD7</button>
          </div>
          <form id="modal-ticket-form" data-mode="${modal.kind}" data-ticket-id="${escapeHtmlText(fm?.id ?? "")}" class="modal-form">
            <label class="field">
              <span>${escapeHtmlText(t.modals.title)}</span>
              <input name="title" type="text" class="input" required value="${escapeHtmlText(fm?.title ?? "")}" placeholder="${escapeHtmlText(t.modals.titlePlaceholder)}" />
            </label>
            <div class="form-grid-3">
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldType)}</span>
                <select name="type" class="select">
                  ${PANEL_TICKET_TYPES.map((type) => `<option value="${type}"${(fm?.type ?? "feature") === type ? " selected" : ""}>${type}</option>`).join("")}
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
                  ${roles.map((r) => `<option value="${escapeHtmlText(r)}" title="${escapeHtmlText(formatRoleTooltip(r, state.snapshot?.config, language))}"${(fm?.role ?? defaultRole) === r ? " selected" : ""}>${escapeHtmlText(formatRoleLabel(r, language))}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldSize)}</span>
                <select name="size" class="select">
                  ${PANEL_TICKET_SIZES.map((s) => `<option value="${s}"${(fm?.size ?? "M") === s ? " selected" : ""}>${s}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldPriority)}</span>
                <select name="priority" class="select">
                  ${PANEL_TICKET_PRIORITIES.map((p) => `<option value="${p}"${(fm?.priority ?? "media") === p ? " selected" : ""}>${escapeHtmlText(t.priorities[p])}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.modals.branchOptional)}</span>
                <input name="branch" type="text" class="input" value="${escapeHtmlText(fm?.branch ?? "")}" placeholder="feature/..." />
              </label>
            </div>
            <div class="field">
              <span>${escapeHtmlText(t.drawer.fieldAreas)}</span>
              <div class="area-checks">${renderAreaCheckboxes(fm?.area ?? [], areas)}</div>
            </div>
            <label class="field">
              <span>${escapeHtmlText(t.modals.depsLabel)}</span>
              <input name="deps" type="text" class="input" value="${escapeHtmlText((fm?.deps ?? []).join(", "))}" placeholder="${prefix}-0001, ${prefix}-0002" />
            </label>
            <label class="field">
              <span>${escapeHtmlText(t.modals.specLabel)}</span>
              <textarea name="body" class="textarea mono-textarea" rows="8">${escapeHtmlText(existing ? existing.sections?.spec ?? existing.body : t.modals.defaultSpecTemplate)}</textarea>
            </label>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal="1">${escapeHtmlText(t.common.cancel)}</button>
              <button type="submit" class="btn btn-primary btn-sm">${escapeHtmlText(modal.kind === "create" ? t.modals.createSubmit : t.modals.saveSubmit)}</button>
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
        <div class="modal-card" role="dialog" aria-label="${escapeHtmlText(t.modals.convertAria)}">
          <div class="modal-header">
            <h3>${escapeHtmlText(`${t.modals.convertHeadingPrefix} ${fm.id} ${t.modals.convertHeadingSuffix}`)}</h3>
            <button type="button" class="btn btn-ghost btn-icon" data-close-modal="1" aria-label="${escapeHtmlText(t.common.closeModalAria)}">\xD7</button>
          </div>
          <form id="modal-convert-form" data-ticket-id="${escapeHtmlText(fm.id)}" class="modal-form">
            <label class="field">
              <span>${escapeHtmlText(t.modals.parentLabel)}</span>
              <input name="parent" type="text" class="input" value="${escapeHtmlText(fm.parent ?? "")}" placeholder="${prefix}-0003" />
            </label>
            <div class="form-grid-3">
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldType)}</span>
                <select name="type" class="select">
                  ${PANEL_PROPOSE_TYPES.map((type) => `<option value="${type}"${fm.type === type ? " selected" : ""}>${type}</option>`).join("")}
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
                  ${roles.map((r) => `<option value="${escapeHtmlText(r)}" title="${escapeHtmlText(formatRoleTooltip(r, state.snapshot?.config, language))}"${fm.role === r ? " selected" : ""}>${escapeHtmlText(formatRoleLabel(r, language))}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldSize)}</span>
                <select name="size" class="select">
                  ${PANEL_TICKET_SIZES.map((s) => `<option value="${s}"${fm.size === s ? " selected" : ""}>${s}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                <span>${escapeHtmlText(t.drawer.fieldPriority)}</span>
                <select name="priority" class="select">
                  ${PANEL_TICKET_PRIORITIES.map((p) => `<option value="${p}"${fm.priority === p ? " selected" : ""}>${escapeHtmlText(t.priorities[p])}</option>`).join("")}
                </select>
              </label>
            </div>
            <div class="field">
              <span>${escapeHtmlText(t.drawer.fieldAreas)}</span>
              <div class="area-checks">${renderAreaCheckboxes(fm.area, areas)}</div>
            </div>
            <label class="area-check">
              <input type="checkbox" name="markReady" />
              <span>${escapeHtmlText(t.modals.markReadyPrefix)} <strong>${escapeHtmlText(getColumnLabel("ready", state.snapshot?.config, language))}</strong> ${escapeHtmlText(t.modals.markReadySuffix)}</span>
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
    return "";
  }

  // ../board-ui/src/views/proposals-tray.ts
  function renderProposalsTrayHtml(state) {
    if (!state.proposalsOpen || !state.snapshot) {
      return "";
    }
    const language = resolveStateLanguage(state);
    const t = getPanelStrings(language);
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
                  <span class="chip">${escapeHtmlText(t.priorities[fm.priority])}</span>
                  ${fm.parent ? `<button type="button" class="link-inline" data-open-ticket="${escapeHtmlText(fm.parent)}">${escapeHtmlText(`${t.proposals.fromPrefix} ${fm.parent}`)}</button>` : ""}
                </div>
                <span class="muted-text">${escapeHtmlText(fm.created.by)} \xB7 ${escapeHtmlText(formatShortDate(fm.created.at, language))}</span>
              </div>
              <h3 class="proposal-title">${escapeHtmlText(fm.title)}</h3>
              <div class="proposal-meta">
                <span title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config, language))}">${escapeHtmlText(t.proposals.suggestedRole)} <strong>${escapeHtmlText(formatRoleLabel(fm.role, language))}</strong></span>
                <span>${escapeHtmlText(t.drawer.fieldAreas)}: ${escapeHtmlText(fm.area.join(", "))}</span>
                <span>${escapeHtmlText(t.drawer.fieldSize)}: ${escapeHtmlText(fm.size)}</span>
              </div>
              ${excerpt ? `<p class="proposal-excerpt">${escapeHtmlText(excerpt)}${specText.length > 180 ? "\u2026" : ""}</p>` : ""}
              <div class="proposal-actions">
                ${state.readOnly ? "" : `<button type="button" class="btn btn-primary btn-xs" data-proposal-approve="${escapeHtmlText(fm.id)}">${escapeHtmlText(t.proposals.approve)}</button>
                <button type="button" class="btn btn-secondary btn-xs" data-proposal-convert="${escapeHtmlText(fm.id)}">${escapeHtmlText(t.proposals.convert)}</button>
                <button type="button" class="btn btn-danger-outline btn-xs" data-proposal-reject="${escapeHtmlText(fm.id)}">${escapeHtmlText(t.proposals.reject)}</button>`}
                <button type="button" class="btn btn-ghost btn-xs" data-open-ticket="${escapeHtmlText(fm.id)}">${escapeHtmlText(t.proposals.viewSpec)}</button>
              </div>
            </article>
          `;
    }).join("") : `<div class="empty-proposals">
          <p>${escapeHtmlText(t.proposals.emptyTitle)}</p>
          <span class="muted-text">${escapeHtmlText(t.proposals.emptyHintBefore)} <code>loomwork propose</code>, ${escapeHtmlText(t.proposals.emptyHintAfter)}</span>
        </div>`;
    return `
    <aside class="side-drawer proposals-drawer" role="dialog" aria-label="${escapeHtmlText(t.proposals.trayAria)}">
      <div class="drawer-header">
        <div class="drawer-header-top">
          <div class="drawer-badges">
            <h2 class="drawer-title">${escapeHtmlText(t.proposals.trayTitle)}</h2>
            <span class="count-pill${proposals.length > 0 ? " is-accent" : ""}">${proposals.length}</span>
          </div>
          <button type="button" id="btn-close-proposals" class="btn btn-ghost btn-icon" aria-label="${escapeHtmlText(t.proposals.closeTrayAria)}">\xD7</button>
        </div>
        <p class="drawer-subtitle">${escapeHtmlText(t.proposals.traySubtitle)}</p>
      </div>
      <div class="drawer-body">
        ${itemsHtml}
      </div>
    </aside>
  `;
  }

  // ../board-ui/src/mount/draft.ts
  function getModalIdentityKey(modal) {
    if (modal.kind === "none") return "none";
    if (modal.kind === "create") return "create";
    if (modal.kind === "edit") return `edit:${modal.ticketId}`;
    if (modal.kind === "convert-proposal") return `convert:${modal.ticketId}`;
    return `transition:${modal.ticketId}:${modal.from}:${modal.to}`;
  }
  function readFieldValue(form, name) {
    const el = form.elements.namedItem(name);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      return el.value;
    }
    return "";
  }
  function writeFieldValue(form, name, value) {
    const el = form.elements.namedItem(name);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      el.value = value;
    }
  }
  function readCheckedValues(form, name) {
    return [...form.querySelectorAll(`input[name="${name}"]`)].filter((input) => input.checked).map((input) => input.value);
  }
  function writeCheckedValues(form, name, values) {
    const set = new Set(values);
    for (const input of form.querySelectorAll(`input[name="${name}"]`)) {
      input.checked = set.has(input.value);
    }
  }
  function captureFocus(root) {
    if (typeof document === "undefined") {
      return void 0;
    }
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !root.contains(active)) {
      return void 0;
    }
    let selector = "";
    if (active.id) {
      selector = `#${active.id}`;
    } else {
      const form = active.closest("form");
      const name = active.getAttribute("name");
      if (form?.id && name) {
        selector = `#${form.id} [name="${name}"]`;
      }
    }
    if (!selector) {
      return void 0;
    }
    const isTextInput = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
    return {
      selector,
      selectionStart: isTextInput ? active.selectionStart : null,
      selectionEnd: isTextInput ? active.selectionEnd : null
    };
  }
  function captureFormDraft(root, state, prevModalKey, prevSelectedTicketId) {
    const modalKey = getModalIdentityKey(state.modal);
    const commentInput = root.querySelector("#comment-input");
    const commentText = commentInput && prevSelectedTicketId !== null && state.selectedTicketId === prevSelectedTicketId ? commentInput.value : null;
    const draft = {
      modalKey,
      selectedTicketId: state.selectedTicketId,
      commentText,
      focus: captureFocus(root)
    };
    if (modalKey !== prevModalKey) {
      return draft;
    }
    const transitionForm = root.querySelector("#modal-transition-form");
    if (transitionForm && state.modal.kind === "transition") {
      draft.transitionForm = {
        reason: readFieldValue(transitionForm, "reason"),
        pr: readFieldValue(transitionForm, "pr"),
        branch: readFieldValue(transitionForm, "branch")
      };
    }
    const ticketForm = root.querySelector("#modal-ticket-form");
    if (ticketForm && (state.modal.kind === "create" || state.modal.kind === "edit")) {
      draft.ticketForm = {
        title: readFieldValue(ticketForm, "title"),
        type: readFieldValue(ticketForm, "type"),
        phase: readFieldValue(ticketForm, "phase"),
        role: readFieldValue(ticketForm, "role"),
        size: readFieldValue(ticketForm, "size"),
        priority: readFieldValue(ticketForm, "priority"),
        branch: readFieldValue(ticketForm, "branch"),
        areas: readCheckedValues(ticketForm, "area"),
        deps: readFieldValue(ticketForm, "deps"),
        body: readFieldValue(ticketForm, "body")
      };
    }
    const convertForm = root.querySelector("#modal-convert-form");
    if (convertForm && state.modal.kind === "convert-proposal") {
      const markReadyEl = convertForm.elements.namedItem("markReady");
      draft.convertForm = {
        parent: readFieldValue(convertForm, "parent"),
        type: readFieldValue(convertForm, "type"),
        phase: readFieldValue(convertForm, "phase"),
        role: readFieldValue(convertForm, "role"),
        size: readFieldValue(convertForm, "size"),
        priority: readFieldValue(convertForm, "priority"),
        areas: readCheckedValues(convertForm, "area"),
        markReady: markReadyEl instanceof HTMLInputElement ? markReadyEl.checked : false
      };
    }
    return draft;
  }
  function restoreFormDraft(root, state, draft) {
    if (draft.commentText !== null && draft.commentText.length > 0) {
      const commentInput = root.querySelector("#comment-input");
      if (commentInput) {
        commentInput.value = draft.commentText;
      }
    }
    if (draft.transitionForm) {
      const form = root.querySelector("#modal-transition-form");
      if (form) {
        writeFieldValue(form, "reason", draft.transitionForm.reason);
        writeFieldValue(form, "pr", draft.transitionForm.pr);
        writeFieldValue(form, "branch", draft.transitionForm.branch);
      }
    }
    if (draft.ticketForm) {
      const form = root.querySelector("#modal-ticket-form");
      if (form) {
        writeFieldValue(form, "title", draft.ticketForm.title);
        writeFieldValue(form, "type", draft.ticketForm.type);
        writeFieldValue(form, "phase", draft.ticketForm.phase);
        writeFieldValue(form, "role", draft.ticketForm.role);
        writeFieldValue(form, "size", draft.ticketForm.size);
        writeFieldValue(form, "priority", draft.ticketForm.priority);
        writeFieldValue(form, "branch", draft.ticketForm.branch);
        writeCheckedValues(form, "area", draft.ticketForm.areas);
        writeFieldValue(form, "deps", draft.ticketForm.deps);
        const isDefaultTemplate = state.modal.kind === "create" && (draft.ticketForm.body === en.modals.defaultSpecTemplate || draft.ticketForm.body === es.modals.defaultSpecTemplate);
        if (!isDefaultTemplate) {
          writeFieldValue(form, "body", draft.ticketForm.body);
        }
      }
    }
    if (draft.convertForm) {
      const form = root.querySelector("#modal-convert-form");
      if (form) {
        writeFieldValue(form, "parent", draft.convertForm.parent);
        writeFieldValue(form, "type", draft.convertForm.type);
        writeFieldValue(form, "phase", draft.convertForm.phase);
        writeFieldValue(form, "role", draft.convertForm.role);
        writeFieldValue(form, "size", draft.convertForm.size);
        writeFieldValue(form, "priority", draft.convertForm.priority);
        writeCheckedValues(form, "area", draft.convertForm.areas);
        const markReadyEl = form.elements.namedItem("markReady");
        if (markReadyEl instanceof HTMLInputElement) {
          markReadyEl.checked = draft.convertForm.markReady;
        }
      }
    }
    if (draft.focus) {
      const target = root.querySelector(draft.focus.selector);
      if (target) {
        target.focus();
        if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && draft.focus.selectionStart !== null && draft.focus.selectionEnd !== null) {
          try {
            target.setSelectionRange(draft.focus.selectionStart, draft.focus.selectionEnd);
          } catch {
          }
        }
      }
    }
  }

  // ../board-ui/src/mount/transitions.ts
  function createTransitionTrigger(state, render, executeMutation) {
    return function triggerTransition(ticketId, to) {
      const card = findTicketCard(state, ticketId);
      if (!card) {
        return;
      }
      const evalRes = getColumnDropEvaluation(card, to, resolveStateLanguage(state));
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
    };
  }

  // ../board-ui/src/mount/project-scope.ts
  var UNSCOPED_METHODS = /* @__PURE__ */ new Set([
    "backlog.panelAck",
    "backlog.openWorktree",
    "backlog.focusWorkerChat",
    "backlog.openBoard",
    "backlog.setLoomworkPath"
  ]);
  function projectIdentity(snapshot) {
    if (!snapshot) {
      return null;
    }
    if (snapshot.projectKey) {
      return snapshot.projectKey;
    }
    return snapshot.project?.path ? `none:${snapshot.project.path}` : null;
  }
  function scopePayload(method, payload, key) {
    if (!method.startsWith("backlog.") || UNSCOPED_METHODS.has(method)) {
      return payload;
    }
    const base = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
    return key === null ? base : { ...base, projectKey: key };
  }
  function isOwnProject(eventKey, ownKey) {
    return eventKey === void 0 || eventKey === ownKey;
  }
  function resetStateForProject(state) {
    state.modal = { kind: "none" };
    state.rejectedDrag = null;
    state.errorBanner = null;
    state.draggingTicketId = null;
    state.dragOverColumn = null;
    state.selectedTicketId = null;
    state.focusedTicketId = null;
    state.proposalsOpen = false;
    state.editorFallbackDrawerOpen = false;
    state.compactFiltersOpen = false;
    state.filters = { ...DEFAULT_FILTERS };
    state.collapsedListGroups = {};
    state.kanbanColumnsExpanded = {};
    state.discardedExpanded = false;
  }

  // ../board-ui/src/mount/transport-events.ts
  function subscribeTransportEvents(deps) {
    const {
      root,
      mode,
      state,
      transport,
      currentKey,
      adoptSnapshot,
      onLanguageChange,
      render
    } = deps;
    const unsubs = [
      transport.subscribe("backlog.updated", (snapshot) => {
        if (!adoptSnapshot(snapshot, "event")) {
          return;
        }
        state.loading = false;
        render();
      }),
      transport.subscribe("backlog.prUpdated", (event) => {
        if (!isOwnProject(event.projectKey, currentKey())) {
          return;
        }
        applyPrUpdateToSnapshot(state.snapshot, event);
        render();
      }),
      transport.subscribe("backlog.agentUpdated", (event) => {
        if (!isOwnProject(event.projectKey, currentKey())) {
          return;
        }
        applyAgentUpdateToSnapshot(state.snapshot, event);
        render();
      }),
      transport.subscribe("backlog.uiState", (uiState) => {
        if (!isOwnProject(uiState.projectKey, currentKey())) {
          return;
        }
        applyUiStatePatch(state, uiState);
        render();
      }),
      transport.subscribe("backlog.ticketSelected", (event) => {
        if (!isOwnProject(event.projectKey, currentKey())) {
          return;
        }
        if (mode === "sidebar" && event.probeId) {
          const isVisible = typeof document !== "undefined" && document.visibilityState === "visible" && root.getBoundingClientRect().width > 0;
          if (isVisible) {
            void transport.request("backlog.panelAck", { probeId: event.probeId, visible: true }).catch(() => void 0);
          }
        }
        if (state.selectedTicketId === event.ticketId && !(mode === "editor" && event.ticketId === null && state.editorFallbackDrawerOpen)) {
          return;
        }
        state.selectedTicketId = event.ticketId;
        if (event.ticketId) {
          state.focusedTicketId = event.ticketId;
          state.proposalsOpen = false;
        } else if (mode === "editor") {
          state.editorFallbackDrawerOpen = false;
        }
        render();
        if (mode === "editor" && event.ticketId) {
          root.querySelector(`[data-ticket-id="${event.ticketId}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      }),
      transport.subscribe("theme", () => {
        render();
      }),
      transport.subscribe("language", (nextLanguage) => {
        onLanguageChange(normalizeInterfaceLanguage(nextLanguage) ?? "auto");
        render();
      })
    ];
    return () => {
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }

  // ../board-ui/src/mount/viewport.ts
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
  function observeViewportWidth(root, state, mode, render, onSameMode = () => {
  }) {
    if (mode === "editor") {
      return () => {
      };
    }
    const handleResize = () => {
      const nextWidth = measureWidth(root);
      const prevMode = resolveViewMode(state.surface, state.viewportWidth);
      const nextMode = resolveViewMode(state.surface, nextWidth);
      state.viewportWidth = nextWidth;
      if (prevMode !== nextMode) {
        render();
      } else {
        onSameMode();
      }
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(handleResize) : null;
    observer?.observe(root);
    if (typeof window !== "undefined") {
      window.addEventListener("resize", handleResize);
    }
    return () => {
      observer?.disconnect();
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", handleResize);
      }
    };
  }

  // ../board-ui/src/mount/phase-scroll.ts
  function updatePhaseTabsFade(tabsEl) {
    const wrap = tabsEl.closest(".phase-tabs-wrap");
    if (!wrap) {
      return;
    }
    const maxScroll = Math.max(0, tabsEl.scrollWidth - tabsEl.clientWidth);
    wrap.classList.toggle("can-scroll-left", tabsEl.scrollLeft > 1);
    wrap.classList.toggle("can-scroll-right", maxScroll > 1 && tabsEl.scrollLeft < maxScroll - 1);
  }
  function syncPhaseTabsScroll(root, previousScrollLeft, scrollActiveIntoView) {
    const tabsEl = root.querySelector(".phase-tabs");
    if (!tabsEl) {
      return;
    }
    tabsEl.scrollLeft = previousScrollLeft;
    if (scrollActiveIntoView) {
      const activeTab = tabsEl.querySelector(".phase-tab.is-active");
      if (activeTab) {
        const tabLeft = activeTab.offsetLeft;
        const tabRight = tabLeft + activeTab.offsetWidth;
        const viewLeft = tabsEl.scrollLeft;
        const viewRight = viewLeft + tabsEl.clientWidth;
        if (tabLeft < viewLeft) {
          tabsEl.scrollLeft = Math.max(0, tabLeft - 12);
        } else if (tabRight > viewRight) {
          tabsEl.scrollLeft = Math.max(0, tabRight - tabsEl.clientWidth + 12);
        }
      }
    }
    tabsEl.addEventListener(
      "scroll",
      () => {
        updatePhaseTabsFade(tabsEl);
      },
      { passive: true }
    );
    updatePhaseTabsFade(tabsEl);
  }

  // ../board-ui/src/mount/mount.ts
  function mountBoard(root, host) {
    const { mode, actions } = host;
    const protocolSurface = mode === "editor" ? "editor" : "panel";
    let disposed = false;
    let readyNotified = false;
    const isBound = typeof host.resolveProjectKey === "function";
    let boundKey = null;
    let lastScrolledPhase = null;
    let hostLanguageSetting = normalizeInterfaceLanguage(host.language) ?? "auto";
    let renderedModalKey = "none";
    let renderedSelectedTicketId = null;
    const state = createInitialPanelState({
      mode,
      capabilities: {
        openWorktree: Boolean(actions.openWorktree),
        focusWorkerChat: Boolean(actions.focusWorkerChat),
        openBoard: mode === "sidebar" && Boolean(actions.openBoard),
        openProjectBoard: Boolean(actions.openProjectBoard),
        setLanguage: Boolean(actions.setLanguage)
      },
      viewportWidth: measureWidth(root),
      readOnly: host.readOnly === true
    });
    function syncUiLanguage() {
      const resolved = resolveInterfaceLanguage({
        setting: hostLanguageSetting,
        hostLocale: host.locale,
        projectLanguage: state.snapshot?.language ?? state.snapshot?.config?.project.language
      });
      state.uiLanguage = resolved;
      if (typeof document !== "undefined" && document.documentElement) {
        document.documentElement.lang = resolved;
      }
      return resolved;
    }
    function currentKey() {
      return isBound ? boundKey : state.snapshot?.projectKey ?? null;
    }
    const transport = {
      subscribe: host.transport.subscribe,
      request: (method, payload) => {
        const isRead = method === "backlog.snapshot" || method === "backlog.refresh";
        const scoped = isRead && !isBound ? payload : scopePayload(method, payload, currentKey());
        return host.transport.request(method, scoped);
      }
    };
    function adoptSnapshot(next, via) {
      const previous = state.snapshot;
      if (isBound) {
        if (next.projectKey !== boundKey) {
          return false;
        }
      } else if (projectIdentity(previous) !== projectIdentity(next) && next.active === false) {
        if (via === "event" || previous !== null) {
          return false;
        }
      }
      state.snapshot = next;
      syncUiLanguage();
      if (previous && projectIdentity(previous) !== projectIdentity(next)) {
        resetStateForProject(state);
        void reloadUiState();
      }
      return true;
    }
    async function reloadUiState() {
      if (!state.snapshot?.projectKey) {
        return;
      }
      const identity = projectIdentity(state.snapshot);
      try {
        const uiState = await transport.request("backlog.getUiState");
        if (!disposed && projectIdentity(state.snapshot) === identity) {
          applyUiStatePatch(state, uiState);
          render();
        }
      } catch {
      }
    }
    async function resolveBoundKey() {
      if (!host.resolveProjectKey) {
        return true;
      }
      boundKey = await host.resolveProjectKey().catch(() => null);
      state.fatalMessage = boundKey ? null : getPanelStrings(syncUiLanguage()).errors.boardWithoutProject;
      return boundKey !== null;
    }
    function applySurfaceClasses() {
      const viewMode = resolveViewMode(state.surface, state.viewportWidth);
      root.classList.toggle("read-only", state.readOnly);
      root.classList.toggle("surface-editor", state.surface === "editor");
      root.classList.toggle("surface-panel", state.surface !== "editor");
      root.classList.toggle("view-kanban", viewMode === "kanban");
      root.classList.toggle("view-list", viewMode === "list");
      root.classList.toggle(
        "view-narrow",
        viewMode === "list" && state.viewportWidth > 0 && state.viewportWidth < 420
      );
    }
    function render() {
      if (disposed) {
        return;
      }
      syncUiLanguage();
      applySurfaceClasses();
      const capturedDraft = captureFormDraft(root, state, renderedModalKey, renderedSelectedTicketId);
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
      const phaseTabsEl = root.querySelector(".phase-tabs");
      const phaseTabsScrollLeft = phaseTabsEl?.scrollLeft ?? 0;
      root.innerHTML = [
        renderBoardHtml(state),
        renderDetailDrawerHtml(state),
        renderProposalsTrayHtml(state),
        renderModalHtml(state)
      ].join("");
      renderedModalKey = getModalIdentityKey(state.modal);
      renderedSelectedTicketId = state.selectedTicketId;
      restoreFormDraft(root, state, capturedDraft);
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
      const phaseKey = state.snapshot?.status === "ready" ? String(state.filters.phase) : null;
      const shouldScrollActivePhase = phaseKey !== null && phaseKey !== lastScrolledPhase;
      if (phaseKey !== null) {
        lastScrolledPhase = phaseKey;
      }
      syncPhaseTabsScroll(root, phaseTabsScrollLeft, shouldScrollActivePhase);
    }
    async function syncUiState(patch) {
      try {
        const payload = {
          discardedExpanded: state.discardedExpanded,
          kanbanColumnsExpanded: state.kanbanColumnsExpanded,
          collapsedListGroups: state.collapsedListGroups,
          filters: state.filters,
          rejectedDragNotice: state.rejectedDrag,
          ...patch
        };
        await transport.request("backlog.setUiState", payload);
      } catch {
      }
    }
    function notifyHostReady() {
      if (readyNotified) {
        return;
      }
      readyNotified = true;
      host.onReady?.();
    }
    async function loadInitial() {
      state.loading = true;
      render();
      try {
        const [, resolvedLang] = await Promise.all([
          resolveBoundKey(),
          host.resolveLanguage ? host.resolveLanguage().catch(() => null) : Promise.resolve(null)
        ]);
        const normalized = normalizeInterfaceLanguage(resolvedLang);
        if (normalized) {
          hostLanguageSetting = normalized;
          syncUiLanguage();
        }
        if (isBound && boundKey === null) {
          return;
        }
        const snapshot = await transport.request("backlog.snapshot");
        if (disposed) {
          return;
        }
        adoptSnapshot(snapshot, "read");
        if (snapshot.projectKey) {
          const uiState = await transport.request("backlog.getUiState").catch(() => ({}));
          if (!disposed) {
            applyUiStatePatch(state, uiState);
          }
        }
      } catch (error) {
        if (!disposed) {
          state.errorBanner = error instanceof Error ? error.message : String(error);
        }
      } finally {
        if (!disposed) {
          state.loading = false;
          render();
          notifyHostReady();
        }
      }
    }
    async function refreshBacklog() {
      state.busy = true;
      try {
        if (isBound && boundKey === null && !await resolveBoundKey()) {
          return;
        }
        adoptSnapshot(await transport.request("backlog.refresh"), "read");
        state.errorBanner = null;
      } catch (error) {
        state.errorBanner = error instanceof Error ? error.message : String(error);
      } finally {
        state.busy = false;
        render();
      }
    }
    async function executeMutation(method, payload, mutOptions = {}) {
      if (state.readOnly) {
        return false;
      }
      state.busy = true;
      state.errorBanner = null;
      const startedIn = projectIdentity(state.snapshot);
      try {
        const res = await transport.request(method, payload);
        if (projectIdentity(state.snapshot) !== startedIn) {
          return res.ok;
        }
        if (!res.ok) {
          state.errorBanner = translateBackendError(
            res.errorCode,
            res.errorMessage,
            state.snapshot?.config,
            syncUiLanguage()
          );
          render();
          return false;
        }
        if (res.snapshot && projectIdentity(res.snapshot) === startedIn) {
          state.snapshot = res.snapshot;
        }
        if (mutOptions.closeModal) {
          state.modal = { kind: "none" };
        }
        if (mutOptions.clearCommentDraft) {
          const commentInput = root.querySelector("#comment-input");
          if (commentInput) {
            commentInput.value = "";
          }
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
    function selectTicket(ticketId) {
      state.selectedTicketId = ticketId;
      if (ticketId) {
        state.focusedTicketId = ticketId;
        state.proposalsOpen = false;
      } else if (mode === "editor") {
        state.editorFallbackDrawerOpen = false;
      }
      render();
      void transport.request("backlog.selectTicket", {
        ticketId,
        fromSurface: protocolSurface
      }).then((res) => {
        if (mode === "editor" && ticketId !== null && state.selectedTicketId === ticketId) {
          const shouldShowFallback = !res.panelVisible;
          if (state.editorFallbackDrawerOpen !== shouldShowFallback) {
            state.editorFallbackDrawerOpen = shouldShowFallback;
            render();
          }
        }
      }).catch(() => {
        if (mode === "editor" && ticketId !== null && state.selectedTicketId === ticketId) {
          state.editorFallbackDrawerOpen = true;
          render();
        }
      });
    }
    const triggerTransition = createTransitionTrigger(state, render, executeMutation);
    const cleanupEvents = bindPanelEvents(root, state, actions, {
      render,
      refreshBacklog,
      executeMutation,
      triggerTransition,
      selectTicket,
      syncUiState,
      setLanguage: (language) => {
        hostLanguageSetting = language;
        void actions.setLanguage?.(language);
        render();
      }
    });
    const cleanupTransport = subscribeTransportEvents({
      root,
      mode,
      state,
      transport,
      currentKey,
      adoptSnapshot,
      onLanguageChange: (setting) => {
        hostLanguageSetting = setting;
      },
      render
    });
    const cleanupViewport = observeViewportWidth(root, state, mode, render, () => {
      applySurfaceClasses();
      const tabsEl = root.querySelector(".phase-tabs");
      if (tabsEl) {
        updatePhaseTabsFade(tabsEl);
      }
    });
    void loadInitial();
    return {
      unmount: () => {
        disposed = true;
        cleanupEvents();
        cleanupTransport();
        cleanupViewport();
      }
    };
  }

  // src/host/orca-host.ts
  function getBoardRoot() {
    const el = document.getElementById("app");
    if (!el) {
      throw new Error("The #app container of the panel is missing.");
    }
    return el;
  }
  async function readBoardFileProjectKey(orca2) {
    try {
      const doc = await orca2.document?.get();
      if (!doc || doc.content.kind !== "text") {
        return null;
      }
      const parsed = JSON.parse(doc.content.text);
      const key = parsed?.projectKey;
      return typeof key === "string" && key.length > 0 ? key : null;
    } catch {
      return null;
    }
  }
  function copyWithSelection(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
    } finally {
      area.remove();
    }
  }
  function createOrcaBoardHost(mode, orca2) {
    return {
      mode,
      locale: orca2.locale,
      resolveLanguage: async () => {
        try {
          return normalizeInterfaceLanguage(await orca2.settings?.get("language")) ?? "auto";
        } catch {
          return "auto";
        }
      },
      ...mode === "editor" ? { resolveProjectKey: () => readBoardFileProjectKey(orca2) } : {},
      transport: {
        request: (method, payload) => orca2.plugin.request(method, payload),
        subscribe: (event, handler) => {
          if (event === "language") {
            if (!orca2.settings?.onDidChange) {
              return () => {
              };
            }
            const disposable2 = orca2.settings.onDidChange((change) => {
              if (change.key === "language") {
                void Promise.resolve(orca2.settings.get("language")).then((val) => {
                  handler(normalizeInterfaceLanguage(val) ?? "auto");
                }).catch(() => void 0);
              }
            });
            return () => disposable2.dispose();
          }
          const disposable = event === "theme" ? orca2.on("theme", (payload) => handler(payload)) : orca2.plugin.on(event, handler);
          return () => disposable.dispose();
        }
      },
      actions: {
        openExternal: async (url) => {
          if (orca2.shell) {
            await orca2.shell.openExternal(url);
          }
        },
        openWorktree: (workspaceId) => orca2.plugin.request("backlog.openWorktree", { workspaceId }),
        focusWorkerChat: (terminalId) => orca2.plugin.request("backlog.focusWorkerChat", { terminalId }),
        copyText: async (text) => {
          try {
            await navigator.clipboard.writeText(text);
          } catch {
            copyWithSelection(text);
          }
        },
        ...mode === "sidebar" ? {
          openBoard: () => orca2.plugin.request("backlog.openBoard"),
          openProjectBoard: (projectKey) => orca2.plugin.request("backlog.openBoard", { projectKey })
        } : {}
      },
      ...mode === "editor" ? {
        onReady: () => {
          if (!orca2.document) {
            return;
          }
          void orca2.document.get().catch(() => void 0);
          orca2.document.onDidChange(() => {
          });
        }
      } : {}
    };
  }
  function mountOrcaBoard(mode, orca2) {
    return mountBoard(getBoardRoot(), createOrcaBoardHost(mode, orca2));
  }

  // src/editor/main.ts
  mountOrcaBoard("editor", orca);
})();
