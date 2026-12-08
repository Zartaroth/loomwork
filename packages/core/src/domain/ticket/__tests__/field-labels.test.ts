import { describe, expect, it } from 'vitest';
import { getFieldLabels } from '../field-labels.ts';

describe('getFieldLabels', () => {
  it('returns English field labels for en and for unknown languages', () => {
    expect(getFieldLabels('en').status).toBe('Status');
    expect(getFieldLabels('en').assignee).toBe('Assignee');
    expect(getFieldLabels(undefined).dependencies).toBe('Dependencies');
    expect(getFieldLabels('fr').size).toBe('Size');
  });

  it('returns Spanish field labels for es and es-ES', () => {
    expect(getFieldLabels('es').status).toBe('Estado');
    expect(getFieldLabels('es').assignee).toBe('Asignado');
    expect(getFieldLabels('es-ES').priority).toBe('Prioridad');
  });

  it('keeps the same keys in both languages', () => {
    expect(Object.keys(getFieldLabels('es')).sort()).toEqual(
      Object.keys(getFieldLabels('en')).sort(),
    );
  });
});
