import type { BacklogConfig, MergeRule } from './types.ts';

/** Who merges: `workflow.merge`, `owner` when the project does not say. */
export function mergeRuleOf(config: BacklogConfig): MergeRule {
  return config.workflow?.merge ?? 'owner';
}
