import { describe, expect, it } from 'vitest';
import { renderTemplate } from './render.ts';

const BASE = {
  projectName: 'Demo',
  ticketPrefix: 'DM',
  packageManager: 'pnpm',
  date: '2026-01-01',
};
const VISION = 'docs/sdd/01-vision-and-scope.md' as const;

describe('AC1: optional goal variable', () => {
  it('AC1: the goal fills the vision', () => {
    const out = renderTemplate(VISION, {
      language: 'en',
      vars: { ...BASE, language: 'en', goal: 'Help teams ship small.' },
    });
    expect(out).toContain('Help teams ship small.');
  });

  it('AC1: an empty or missing goal renders the English placeholder line', () => {
    for (const goal of ['', undefined]) {
      const out = renderTemplate(VISION, {
        language: 'en',
        vars: { ...BASE, language: 'en', ...(goal === undefined ? {} : { goal }) },
      });
      expect(out).toContain('To be written with the Owner');
      expect(out).not.toContain('{{');
    }
  });

  it('AC1: an empty goal renders the Spanish placeholder line', () => {
    const out = renderTemplate(VISION, {
      language: 'es',
      vars: { ...BASE, language: 'es', goal: '' },
    });
    expect(out).toContain('Por redactar con el Owner');
  });
});
