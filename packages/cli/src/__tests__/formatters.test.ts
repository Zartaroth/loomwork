import { describe, expect, it } from 'vitest';
import { buildBacklogConfig, buildBoardSummary } from '@loomwork/core';
import { formatBoard } from '../formatters.ts';

describe('formatBoard column labels', () => {
  it('renders Spanish and English column labels from config', () => {
    const esConfig = buildBacklogConfig({ name: 'demo', prefix: 'DM', language: 'es' });
    const esRendered = formatBoard(buildBoardSummary([], undefined, esConfig));
    for (const status of esConfig.statuses) {
      expect(esRendered).toContain(status.column);
    }

    const enConfig = buildBacklogConfig({ name: 'demo', prefix: 'DM', language: 'en' });
    const enRendered = formatBoard(buildBoardSummary([], undefined, enConfig));
    for (const status of enConfig.statuses) {
      expect(enRendered).toContain(status.column);
    }
  });
});
