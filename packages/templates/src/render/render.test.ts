import { describe, expect, it } from 'vitest';
import {
  MissingTemplateVariableError,
  listTemplates,
  renderAll,
  renderTemplate,
  type TemplateVars,
} from '../index.ts';

const VARS: TemplateVars = {
  projectName: 'Acme Portal',
  ticketPrefix: 'ACM',
  language: 'en',
  packageManager: 'pnpm',
  date: '2026-12-22',
};

const BLOCK_BEGIN = '<!-- loomwork:agents:begin -->';
const BLOCK_END = '<!-- loomwork:agents:end -->';

describe('renderAll', () => {
  it.each(['en', 'es'] as const)(
    'AC2: renders every template for %s with no placeholder left and one agents block',
    (language) => {
      const rendered = renderAll({ language, vars: { ...VARS, language } });

      expect(rendered.map((file) => file.path)).toEqual([...listTemplates()]);
      expect(rendered.length).toBeGreaterThanOrEqual(9);
      for (const file of rendered) {
        expect(file.content, file.path).not.toContain('{{');
      }
      const agents = rendered.find((file) => file.path === 'AGENTS.md');
      expect(agents?.content.split(BLOCK_BEGIN)).toHaveLength(2);
      expect(agents?.content.split(BLOCK_END)).toHaveLength(2);
      expect(agents?.content).toMatch(new RegExp(`${BLOCK_BEGIN}\\s*${BLOCK_END}`));
      expect(rendered.some((file) => file.content.includes('Acme Portal'))).toBe(true);
    },
  );
});

describe('renderTemplate', () => {
  it('AC3: throws a typed error naming the missing variable', () => {
    const { ticketPrefix: _omitted, ...vars } = VARS;
    expect(_omitted).toBe('ACM');

    let caught: unknown;
    try {
      renderTemplate('AGENTS.md', { language: 'en', vars });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(MissingTemplateVariableError);
    expect((caught as MissingTemplateVariableError).variables).toContain('ticketPrefix');
    expect((caught as Error).message).toContain('ticketPrefix');
  });

  it('AC3: an unknown language renders English', () => {
    const unknown = renderTemplate('docs/constitution.md', { language: 'fr', vars: VARS });
    const english = renderTemplate('docs/constitution.md', { language: 'en', vars: VARS });
    const spanish = renderTemplate('docs/constitution.md', { language: 'es', vars: VARS });

    expect(unknown).toBe(english);
    expect(spanish).not.toBe(english);
  });
});
