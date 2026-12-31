import { describe, expect, it } from 'vitest';
import { resolveMergeVariants } from './merge-rule.ts';

const TEXT = [
  'before',
  '',
  '<!-- merge:owner -->',
  '',
  'owner text',
  '<!-- merge:orchestrator -->',
  '',
  'orchestrator text',
  '<!-- /merge -->',
  '',
  'after',
].join('\n');

describe('resolveMergeVariants', () => {
  it('keeps the variant of the rule, without markers or doubled blank lines', () => {
    expect(resolveMergeVariants(TEXT, 'owner')).toBe('before\n\nowner text\n\nafter');
    expect(resolveMergeVariants(TEXT, 'orchestrator')).toBe('before\n\norchestrator text\n\nafter');
  });

  it('leaves a text without markers as it is', () => {
    expect(resolveMergeVariants('a\n\n\nb\n', 'owner')).toBe('a\n\n\nb\n');
  });
});
