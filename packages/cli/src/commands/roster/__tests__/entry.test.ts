import { describe, expect, it } from 'vitest';
import { entryFromSubstitute, firstInstalledSubstitute, nextEntry } from '../entry.ts';

describe('nextEntry', () => {
  const current = {
    tool: 'claude',
    model: 'claude-sonnet-5-6',
    effort: 'medium',
    fallback: [{ tool: 'codex' }, { tool: 'cursor' }],
  };

  it('keeps model and effort when the tool is the same, and lets the flags win', () => {
    expect(nextEntry(current, 'Claude', { effort: 'high' })).toEqual({
      ...current,
      effort: 'high',
    });
  });

  it('drops model and effort when the tool changes, and the new tool leaves the substitutes', () => {
    expect(nextEntry(current, 'codex', {})).toEqual({
      tool: 'codex',
      fallback: [{ tool: 'cursor' }],
    });
    expect(nextEntry(current, 'codex', { model: 'gpt-5.5' }).model).toBe('gpt-5.5');
  });

  it('writes no empty fallback list', () => {
    expect(nextEntry({ tool: 'claude', fallback: [{ tool: 'codex' }] }, 'codex', {})).toEqual({
      tool: 'codex',
    });
  });
});

describe('substitutes', () => {
  const entry = { tool: 'a', fallback: [{ tool: 'x' }, { tool: 'y', model: 'm' }, { tool: 'z' }] };

  it('picks the first installed one and keeps the ones after it', () => {
    const picked = firstInstalledSubstitute(entry, (tool) => tool !== 'x');
    expect(picked?.chosen).toEqual({ tool: 'y', model: 'm' });
    expect(picked?.rest).toEqual([{ tool: 'x' }, { tool: 'z' }]);
    expect(
      entryFromSubstitute(picked!.chosen, picked!.rest, { tool: 'a', model: 'am', effort: 'e' }),
    ).toEqual({
      tool: 'y',
      model: 'm',
      fallback: [{ tool: 'x' }, { tool: 'z' }, { tool: 'a', model: 'am', effort: 'e' }],
    });
  });

  it('picks nothing when none is installed', () => {
    expect(firstInstalledSubstitute(entry, () => false)).toBeNull();
  });
});
