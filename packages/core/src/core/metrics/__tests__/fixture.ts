import type { HistoryEntry, TicketFrontmatter } from '../../../domain/index.ts';

const HOUR = 3_600_000;

/** Monday 2026-01-05 00:00 UTC: the start of ISO week 2026-01-05 used by the fixture. */
export const T0 = Date.parse('2026-01-05T00:00:00.000Z');

export function at(hours: number): string {
  return new Date(T0 + hours * HOUR).toISOString();
}

type Step = readonly [hours: number, from: string, to: string];

interface FixtureOptions {
  id: string;
  role: string;
  type: TicketFrontmatter['type'];
  size: TicketFrontmatter['size'];
  status: TicketFrontmatter['status'];
  phase?: number | null;
  epic?: `EPIC-${string}`;
  createdHours?: number;
  steps?: readonly Step[];
}

/** Builds a ticket frontmatter with a `create` entry followed by one `move` per step. */
export function fixtureTicket(options: FixtureOptions): TicketFrontmatter {
  const createdAt = at(options.createdHours ?? 0);
  const history = [
    { at: createdAt, by: 'orchestrator', action: 'create', to: 'backlog' },
    ...(options.steps ?? []).map(([hours, from, to]) => ({
      at: at(hours),
      by: 'worker:solver',
      action: 'move',
      from,
      to,
    })),
  ] as HistoryEntry[];
  return {
    id: options.id,
    ...(options.epic === undefined ? {} : { epic: options.epic }),
    title: `Ticket ${options.id}`,
    type: options.type,
    phase: options.phase === undefined ? 1 : options.phase,
    area: ['core'],
    role: options.role,
    size: options.size,
    priority: 'media',
    status: options.status,
    deps: [],
    parent: null,
    assignee: null,
    branch: null,
    pr: null,
    github: null,
    created: { at: createdAt, by: 'orchestrator' },
    history,
  } as TicketFrontmatter;
}

/**
 * Backlog with known answers (hours after Monday 2026-01-05 00:00 UTC):
 *
 * - A (solver, EPIC-01, M, feature): in-progress at 10h, back from in-review twice, done at 38h.
 *   lead 38h, cycle 28h, 2 review rounds.
 * - B (solver, EPIC-01, S, bug): one plan rejection, blocked 6h, done at 177h (week 2026-01-12).
 *   lead 177h, cycle 172h.
 * - C (builder, no epic, L, feature): straight from in-progress to done. lead 12h, cycle 10h.
 * - D (solver, chore): discarded from backlog.
 * - E (solver, EPIC-01, S, feature): still in-progress, created at 48h, never done.
 */
export function fixtureBacklog(): TicketFrontmatter[] {
  return [
    fixtureTicket({
      id: 'LW-0001',
      role: 'solver',
      type: 'feature',
      size: 'M',
      status: 'done',
      epic: 'EPIC-01',
      steps: [
        [10, 'ready', 'in-progress'],
        [20, 'in-progress', 'in-review'],
        [24, 'in-review', 'in-progress'],
        [30, 'in-progress', 'in-review'],
        [32, 'in-review', 'in-progress'],
        [36, 'in-progress', 'in-review'],
        [38, 'in-review', 'done'],
      ],
    }),
    fixtureTicket({
      id: 'LW-0002',
      role: 'solver',
      type: 'bug',
      size: 'S',
      status: 'done',
      epic: 'EPIC-01',
      steps: [
        [1, 'ready', 'planning'],
        [2, 'planning', 'plan-review'],
        [3, 'plan-review', 'planning'],
        [4, 'planning', 'plan-review'],
        [5, 'plan-review', 'in-progress'],
        [7, 'in-progress', 'blocked'],
        [13, 'blocked', 'in-progress'],
        [15, 'in-progress', 'in-review'],
        [177, 'in-review', 'done'],
      ],
    }),
    fixtureTicket({
      id: 'LW-0003',
      role: 'builder',
      type: 'feature',
      size: 'L',
      status: 'done',
      phase: null,
      steps: [
        [2, 'ready', 'in-progress'],
        [12, 'in-progress', 'done'],
      ],
    }),
    fixtureTicket({
      id: 'LW-0004',
      role: 'solver',
      type: 'chore',
      size: 'S',
      status: 'discarded',
      steps: [[6, 'backlog', 'discarded']],
    }),
    fixtureTicket({
      id: 'LW-0005',
      role: 'solver',
      type: 'feature',
      size: 'S',
      status: 'in-progress',
      epic: 'EPIC-01',
      createdHours: 48,
      steps: [[50, 'ready', 'in-progress']],
    }),
  ];
}

export { HOUR };
