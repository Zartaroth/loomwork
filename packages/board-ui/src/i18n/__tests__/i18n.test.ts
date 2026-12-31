import { describe, expect, it } from 'vitest';
import { en, es, getPanelStrings } from '../index.ts';

function collectKeysAndValues(
  obj: Record<string, unknown>,
  prefix = '',
): Array<{ key: string; value: string }> {
  const entries: Array<{ key: string; value: string }> = [];
  for (const key of Object.keys(obj).sort()) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    const val = obj[key];
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      entries.push(...collectKeysAndValues(val as Record<string, unknown>, fullKey));
    } else {
      entries.push({ key: fullKey, value: typeof val === 'string' ? val : '' });
    }
  }
  return entries;
}

describe('LW-0035 AC2: panel i18n dictionaries', () => {
  it('en and es dictionaries have identical keys and no empty values', () => {
    const enEntries = collectKeysAndValues(en as unknown as Record<string, unknown>);
    const esEntries = collectKeysAndValues(es as unknown as Record<string, unknown>);

    expect(enEntries.map((e) => e.key)).toEqual(esEntries.map((e) => e.key));
    for (const entry of enEntries) {
      expect(entry.value.trim().length, `en.${entry.key} must not be empty`).toBeGreaterThan(0);
    }
    for (const entry of esEntries) {
      expect(entry.value.trim().length, `es.${entry.key} must not be empty`).toBeGreaterThan(0);
    }
  });

  it('picks the dictionary from the resolved snapshot language with en fallback', () => {
    expect(getPanelStrings('en')).toBe(en);
    expect(getPanelStrings('es')).toBe(es);
    expect(getPanelStrings(undefined)).toBe(en);
  });

  it('AC4: includes interface-language header and transition descriptions in both en and es with identical keys', () => {
    const enRecord = en as unknown as Record<string, Record<string, string>>;
    const esRecord = es as unknown as Record<string, Record<string, string>>;

    expect(enRecord.board?.languageSwitchAria).toBeTruthy();
    expect(esRecord.board?.languageSwitchAria).toBeTruthy();
    expect(enRecord.transitionDescriptions?.['proposed->backlog']).toBeTruthy();
    expect(esRecord.transitionDescriptions?.['proposed->backlog']).toBeTruthy();
    expect(enRecord.errorCodes?.PROJECT_MISMATCH).toBeTruthy();
    expect(esRecord.errorCodes?.PROJECT_MISMATCH).toBeTruthy();
  });
});
