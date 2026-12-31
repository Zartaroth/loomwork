import type {
  PhaseConfig,
  TicketFrontmatter,
  TicketId,
  TicketPriority,
  TicketSections,
  TicketStatus,
} from '@loomwork/core';
import type {
  BoardFilters,
  BoardMode,
  PendingDepInfo,
  PhaseSummary,
  PluginSurface,
  TicketCardDto,
} from '../protocol/index.ts';

export const COMPACT_VIEW_BREAKPOINT_PX = 720;

export type BoardViewMode = 'kanban' | 'list';

export function resolveViewMode(
  surface: BoardMode | PluginSurface,
  viewportWidth: number,
): BoardViewMode {
  if (surface === 'editor') {
    return 'kanban';
  }
  if (viewportWidth > 0 && viewportWidth < COMPACT_VIEW_BREAKPOINT_PX) {
    return 'list';
  }
  return 'kanban';
}

export function isListGroupCollapsed(
  status: TicketStatus,
  collapsedGroups: Partial<Record<TicketStatus, boolean>>,
): boolean {
  const override = collapsedGroups[status];
  if (override !== undefined) {
    return override;
  }
  return status === 'discarded';
}

export function isKanbanColumnCollapsed(
  status: TicketStatus,
  itemCount: number,
  options: {
    discardedExpanded: boolean;
    kanbanColumnsExpanded: Partial<Record<TicketStatus, boolean>>;
  },
): boolean {
  const override = options.kanbanColumnsExpanded[status];
  if (override !== undefined) {
    return !override;
  }
  if (status === 'discarded') {
    return !options.discardedExpanded;
  }
  return itemCount === 0;
}

export function countActiveDropdownFilters(filters: BoardFilters): number {
  let count = 0;
  if (filters.role !== 'all') count += 1;
  if (filters.area !== 'all') count += 1;
  if (filters.type !== 'all') count += 1;
  if (filters.priority !== 'all') count += 1;
  return count;
}

export const KANBAN_STATUS_ORDER: readonly TicketStatus[] = [
  'proposed',
  'backlog',
  'ready',
  'planning',
  'plan-review',
  'in-progress',
  'blocked',
  'in-review',
  'done',
  'discarded',
];

export const DEFAULT_FILTERS: BoardFilters = {
  phase: 'all',
  role: 'all',
  area: 'all',
  type: 'all',
  priority: 'all',
  search: '',
};

const PRIORITY_RANK: Record<TicketPriority, number> = {
  alta: 0,
  media: 1,
  baja: 2,
};

function createEmptyStatusCounts(): Record<TicketStatus, number> {
  return {
    proposed: 0,
    backlog: 0,
    ready: 0,
    planning: 0,
    'plan-review': 0,
    'in-progress': 0,
    blocked: 0,
    'in-review': 0,
    done: 0,
    discarded: 0,
  };
}

/**
 * Filters tickets by phase, agent, area, type, priority and search text.
 */
export function filterTickets(
  tickets: readonly TicketCardDto[],
  filters: BoardFilters,
  options: { includePhase?: boolean } = {},
): TicketCardDto[] {
  const includePhase = options.includePhase ?? true;
  const query = filters.search.trim().toLowerCase();

  return tickets.filter((item) => {
    const fm = item.frontmatter;
    if (includePhase && filters.phase !== 'all' && fm.phase !== filters.phase) {
      return false;
    }
    if (filters.role !== 'all' && fm.role !== filters.role) {
      return false;
    }
    if (filters.area !== 'all' && !fm.area.includes(filters.area)) {
      return false;
    }
    if (filters.type !== 'all' && fm.type !== filters.type) {
      return false;
    }
    if (filters.priority !== 'all' && fm.priority !== filters.priority) {
      return false;
    }
    if (query.length > 0) {
      const haystack = [fm.id, fm.title, fm.role, fm.type, fm.branch ?? '', ...fm.area, item.body]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Sorts cards inside a column: highest priority first, then by ascending identifier.
 */
export function sortColumnTickets(tickets: readonly TicketCardDto[]): TicketCardDto[] {
  return [...tickets].sort((a, b) => {
    const prioDiff = PRIORITY_RANK[a.frontmatter.priority] - PRIORITY_RANK[b.frontmatter.priority];
    if (prioDiff !== 0) {
      return prioDiff;
    }
    return a.frontmatter.id.localeCompare(b.frontmatter.id);
  });
}

/**
 * Groups tickets by the 10 columns of the Kanban flow, in the SDD order (§4.3).
 */
export function groupTicketsByStatus(
  tickets: readonly TicketCardDto[],
): Record<TicketStatus, TicketCardDto[]> {
  const grouped: Record<TicketStatus, TicketCardDto[]> = {
    proposed: [],
    backlog: [],
    ready: [],
    planning: [],
    'plan-review': [],
    'in-progress': [],
    blocked: [],
    'in-review': [],
    done: [],
    discarded: [],
  };

  for (const ticket of tickets) {
    grouped[ticket.frontmatter.status].push(ticket);
  }

  for (const status of KANBAN_STATUS_ORDER) {
    grouped[status] = sortColumnTickets(grouped[status]);
  }

  return grouped;
}

/**
 * Computes summaries and progress per phase (`All` and the configured phases).
 * Excludes `discarded` and `proposed` from the progress denominator when real progress is measured,
 * although their counts are kept in `countsByStatus`. If there are only proposals/discarded tickets, it uses the active total.
 */
export function computePhaseSummaries(
  tickets: readonly TicketCardDto[],
  phases: readonly PhaseConfig[],
): PhaseSummary[] {
  const buildSummary = (
    key: string,
    phase: BoardFilters['phase'],
    label: string,
    shortLabel: string,
    subset: readonly TicketCardDto[],
  ): PhaseSummary => {
    const countsByStatus = createEmptyStatusCounts();
    for (const item of subset) {
      countsByStatus[item.frontmatter.status] += 1;
    }
    const activeTotal = subset.filter(
      (item) => item.frontmatter.status !== 'discarded' && item.frontmatter.status !== 'proposed',
    ).length;
    const doneCount = countsByStatus.done;
    const denominator = activeTotal > 0 ? activeTotal : subset.length;
    const percent = denominator > 0 ? Math.round((doneCount / denominator) * 100) : 0;

    return {
      key,
      phase,
      label,
      shortLabel,
      total: subset.length,
      doneCount,
      percent,
      countsByStatus,
    };
  };

  const summaries: PhaseSummary[] = [buildSummary('all', 'all', 'All phases', 'All', tickets)];

  for (const phase of phases) {
    const subset = tickets.filter((item) => item.frontmatter.phase === phase.id);
    summaries.push(
      buildSummary(
        `phase-${phase.id}`,
        phase.id,
        `Phase ${phase.id} · ${phase.name}`,
        `F${phase.id}`,
        subset,
      ),
    );
  }

  const unassigned = tickets.filter((item) => item.frontmatter.phase === null);
  if (unassigned.length > 0) {
    summaries.push(buildSummary('phase-null', null, 'No phase', 'No phase', unassigned));
  }

  return summaries;
}

/**
 * Resolves the current state of the declared dependencies of a ticket.
 */
export function computePendingDeps(
  ticket: TicketFrontmatter,
  ticketsById: ReadonlyMap<TicketId, TicketFrontmatter>,
): { depsInfo: PendingDepInfo[]; pendingCount: number } {
  const depsInfo: PendingDepInfo[] = ticket.deps.map((depId) => {
    const dep = ticketsById.get(depId);
    if (!dep) {
      return { id: depId, status: 'missing', done: false };
    }
    return {
      id: depId,
      status: dep.status,
      done: dep.status === 'done',
    };
  });

  const pendingCount = depsInfo.filter((dep) => !dep.done).length;
  return { depsInfo, pendingCount };
}

export interface ChecklistItem {
  index: number;
  text: string;
  checked: boolean;
}

export interface ChecklistStats {
  total: number;
  done: number;
  items: ChecklistItem[];
}

/**
 * Extracts Markdown checklist items (`- [ ] ...` / `- [x] ...`) from the spec body.
 */
export function extractChecklistStats(body: string): ChecklistStats {
  const items: ChecklistItem[] = [];
  const lines = body.split(/\r?\n/);
  let index = 0;

  for (const line of lines) {
    const match = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (match) {
      items.push({
        index,
        checked: match[1]?.toLowerCase() === 'x',
        text: match[2]?.trim() ?? '',
      });
      index += 1;
    }
  }

  const done = items.filter((item) => item.checked).length;
  return { total: items.length, done, items };
}

/**
 * Toggles the checked/unchecked state of item `targetIndex` of the Markdown checklist.
 */
export function toggleMarkdownChecklistItem(body: string, targetIndex: number): string {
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
    const nextMark = match[2]?.toLowerCase() === 'x' ? ' ' : 'x';
    return `${match[1]}${nextMark}${match[3]}`;
  });

  return updated.join('\n');
}

export interface LogTimelineItem {
  at: string;
  by: string;
  text: string;
}

const LOG_TIMELINE_REGEX = /^- (\S+) · ([a-z0-9:-]+) · (.+)$/;

/**
 * Extracts the `- <ISO> · <actor> · <text>` entries from the `## Log` section.
 */
export function parseLogTimelineEntries(logMarkdown: string): LogTimelineItem[] {
  const entries: LogTimelineItem[] = [];
  for (const rawLine of logMarkdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    const match = LOG_TIMELINE_REGEX.exec(line);
    if (match?.[1] && match[2] && match[3]) {
      entries.push({ at: match[1], by: match[2], text: match[3].trim() });
    } else {
      entries.push({ at: '', by: 'log', text: line.replace(/^-\s*/, '') });
    }
  }
  return entries;
}

/**
 * Returns the four sections of a card, using `card.sections` when it exists.
 */
export function resolveCardSections(
  card: Pick<TicketCardDto, 'body' | 'sections'>,
): TicketSections {
  if (card.sections) {
    return card.sections;
  }
  return { spec: card.body, plan: '', log: '', report: '' };
}
