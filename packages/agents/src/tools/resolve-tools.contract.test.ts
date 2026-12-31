import { describe, expect, it } from 'vitest';
import { resolveTools } from '../index.ts';

describe('AC3: tool selection', () => {
  it('AC3: defaults to the distinct roster tools mapped to targets', () => {
    const result = resolveTools({ rosterTools: ['claude', 'claude', 'codex', 'gemini'] });
    expect([...result.tools].sort()).toEqual(['antigravity', 'claude', 'codex']);
    expect(result.unknown).toEqual([]);
  });

  it('AC3: antigravity and gemini map to the same target once', () => {
    const result = resolveTools({ rosterTools: ['antigravity', 'gemini'] });
    expect(result.tools).toEqual(['antigravity']);
  });

  it('AC4: agents.tools adds extra tools to the roster tools', () => {
    const result = resolveTools({ rosterTools: ['claude'], configTools: ['cursor', 'copilot'] });
    expect([...result.tools].sort()).toEqual(['claude', 'copilot', 'cursor']);
  });

  it('AC1: a roster tool missing from agents.tools is still generated', () => {
    const result = resolveTools({ rosterTools: ['cursor'], configTools: ['claude'] });
    expect([...result.tools].sort()).toEqual(['claude', 'cursor']);
  });

  it('AC4: a tool in both lists is generated once, and unknown names from both are reported', () => {
    const result = resolveTools({
      rosterTools: ['claude', 'emacs'],
      configTools: ['claude', 'vim'],
    });
    expect(result.tools).toEqual(['claude']);
    expect([...result.unknown].sort()).toEqual(['emacs', 'vim']);
  });

  it('AC3: --tools overrides both the config and the roster', () => {
    const result = resolveTools({
      rosterTools: ['claude'],
      configTools: ['cursor'],
      flagTools: ['codex'],
    });
    expect(result.tools).toEqual(['codex']);
  });

  it('AC3: an unknown tool is reported and skipped', () => {
    const result = resolveTools({ rosterTools: ['claude', 'emacs'], flagTools: ['codex', 'vim'] });
    expect(result.tools).toEqual(['codex']);
    expect(result.unknown).toEqual(['vim']);
    const fromRoster = resolveTools({ rosterTools: ['claude', 'emacs'] });
    expect(fromRoster.tools).toEqual(['claude']);
    expect(fromRoster.unknown).toEqual(['emacs']);
  });

  it('AC3: the manual tool has no target and is not reported', () => {
    const result = resolveTools({ rosterTools: ['manual', 'claude'] });
    expect(result.tools).toEqual(['claude']);
    expect(result.unknown).toEqual([]);
  });
});
