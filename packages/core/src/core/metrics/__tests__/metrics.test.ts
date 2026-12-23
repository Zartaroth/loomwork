import { describe, expect, it } from 'vitest';
import { computeFlowMetrics } from '../index.ts';
import { HOUR, T0, at, fixtureBacklog, fixtureTicket } from './fixture.ts';

const NOW = new Date(T0 + 400 * HOUR);

function group(result: ReturnType<typeof computeFlowMetrics>, key: string) {
  const found = result.groups.find((g) => g.key === key);
  if (found === undefined) throw new Error(`group ${key} missing`);
  return found;
}

describe('computeFlowMetrics (AC1)', () => {
  it('computes per-ticket lead time, cycle time, review rounds, plan rejections and blocked time', () => {
    const result = computeFlowMetrics(fixtureBacklog(), { now: NOW });
    const byId = new Map(result.tickets.map((t) => [t.id, t]));

    // Went back from in-review to in-progress twice.
    expect(byId.get('LW-0001')).toMatchObject({
      leadTimeMs: 38 * HOUR,
      cycleTimeMs: 28 * HOUR,
      reviewRounds: 2,
      planRejections: 0,
      blockedMs: 0,
    });
    expect(byId.get('LW-0002')).toMatchObject({
      leadTimeMs: 177 * HOUR,
      cycleTimeMs: 172 * HOUR,
      reviewRounds: 0,
      planRejections: 1,
      blockedMs: 6 * HOUR,
    });
    expect(byId.get('LW-0003')).toMatchObject({
      leadTimeMs: 12 * HOUR,
      cycleTimeMs: 10 * HOUR,
      reviewRounds: 0,
    });
  });

  it('leaves unfinished tickets without lead and cycle time and leaves discarded ones out', () => {
    const result = computeFlowMetrics(fixtureBacklog(), { now: NOW });
    const open = result.tickets.find((t) => t.id === 'LW-0005');
    expect(open).toMatchObject({ leadTimeMs: null, cycleTimeMs: null, status: 'in-progress' });
    expect(result.tickets.map((t) => t.id)).not.toContain('LW-0004');
    expect(result.discarded).toBe(1);
  });

  it('computes median and p85 per role group, with review rounds averaged over done tickets', () => {
    const result = computeFlowMetrics(fixtureBacklog(), { group: 'role', now: NOW });
    expect(result.group).toBe('role');
    expect(result.groups.map((g) => g.key)).toEqual(['builder', 'solver']);

    const solver = group(result, 'solver');
    expect(solver.tickets).toBe(3);
    expect(solver.done).toBe(2);
    expect(solver.leadTime).toEqual({ count: 2, medianMs: 107.5 * HOUR, p85Ms: 177 * HOUR });
    expect(solver.cycleTime).toEqual({ count: 2, medianMs: 100 * HOUR, p85Ms: 172 * HOUR });
    expect(solver.reviewRounds).toEqual({ total: 2, average: 1 });
    expect(solver.planRejections).toBe(1);
    expect(solver.blockedMs).toBe(6 * HOUR);

    const builder = group(result, 'builder');
    expect(builder.leadTime).toEqual({ count: 1, medianMs: 12 * HOUR, p85Ms: 12 * HOUR });
    expect(builder.reviewRounds).toEqual({ total: 0, average: 0 });
  });

  it('computes the totals over every kept ticket', () => {
    const { totals } = computeFlowMetrics(fixtureBacklog(), { now: NOW });
    expect(totals.tickets).toBe(4);
    expect(totals.done).toBe(3);
    expect(totals.leadTime.medianMs).toBe(38 * HOUR);
    expect(totals.leadTime.p85Ms).toBe(177 * HOUR);
    expect(totals.reviewRounds.total).toBe(2);
    expect(totals.reviewRounds.average).toBeCloseTo(2 / 3, 5);
    expect(totals.planRejections).toBe(1);
  });

  it('counts throughput per week, Monday based, filling empty weeks', () => {
    const { throughput } = computeFlowMetrics(fixtureBacklog(), { now: NOW });
    expect(throughput).toEqual([
      { week: '2026-01-05', done: 2 },
      { week: '2026-01-12', done: 1 },
    ]);
  });

  it('groups by epic, phase, size and type, naming the missing value "none"', () => {
    const backlog = fixtureBacklog();
    expect(
      computeFlowMetrics(backlog, { group: 'epic', now: NOW }).groups.map((g) => g.key),
    ).toEqual(['EPIC-01', 'none']);
    expect(
      computeFlowMetrics(backlog, { group: 'phase', now: NOW }).groups.map((g) => g.key),
    ).toEqual(['1', 'none']);
    expect(
      computeFlowMetrics(backlog, { group: 'size', now: NOW }).groups.map((g) => g.key),
    ).toEqual(['L', 'M', 'S']);
    expect(
      computeFlowMetrics(backlog, { group: 'type', now: NOW }).groups.map((g) => g.key),
    ).toEqual(['bug', 'feature']);
  });

  it('keeps tickets finished (or, if open, created) on or after --since', () => {
    const result = computeFlowMetrics(fixtureBacklog(), { since: at(100), now: NOW });
    expect(result.since).toBe(at(100));
    expect(result.tickets.map((t) => t.id)).toEqual(['LW-0002']);
    expect(result.discarded).toBe(0);
    expect(result.throughput).toEqual([{ week: '2026-01-12', done: 1 }]);
  });

  it('counts the time a ticket is still blocked until now', () => {
    const stuck = fixtureTicket({
      id: 'LW-0009',
      role: 'solver',
      type: 'bug',
      size: 'S',
      status: 'blocked',
      steps: [
        [1, 'ready', 'in-progress'],
        [5, 'in-progress', 'blocked'],
      ],
    });
    const [ticket] = computeFlowMetrics([stuck], { now: new Date(T0 + 15 * HOUR) }).tickets;
    expect(ticket?.blockedMs).toBe(10 * HOUR);
  });

  it('is stable: the same input gives the same output and carries a version', () => {
    const first = computeFlowMetrics(fixtureBacklog(), { now: NOW });
    const second = computeFlowMetrics(fixtureBacklog().reverse(), { now: NOW });
    expect(second).toEqual(first);
    expect(first.version).toBe(1);
  });

  it('handles an empty backlog', () => {
    const result = computeFlowMetrics([], { now: NOW });
    expect(result.tickets).toEqual([]);
    expect(result.throughput).toEqual([]);
    expect(result.totals.leadTime).toEqual({ count: 0, medianMs: null, p85Ms: null });
  });
});
