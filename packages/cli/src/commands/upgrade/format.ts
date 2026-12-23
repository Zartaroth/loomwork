import type { UpgradePlan } from './types.ts';

export const NOTHING_TO_DO =
  'Nothing to do: the backlog, the agent files and the plugin are up to date.';

/** The plan the Owner confirms: migrations first, then the agent files and the plugin. */
export function formatPlan(plan: UpgradePlan, dryRun: boolean): string {
  const prefix = dryRun ? '[DRY-RUN] ' : '';
  const lines: string[] = [`${prefix}Upgrade plan`];
  if (plan.migrations.length > 0) {
    lines.push('', 'Backlog migrations:');
    for (const migration of plan.migrations) {
      lines.push(`  • ${migration.id}: ${migration.description}`);
      lines.push(...migration.plan.map((step) => `      - ${step}`));
    }
  }
  if (plan.agentsNote !== null) {
    lines.push('', `Agent files: ${plan.agentsNote}`);
  }
  if (plan.agents.length > 0) {
    lines.push('', 'Agent files:');
    for (const change of plan.agents) {
      lines.push(`  ${change.kind}: ${change.path}`);
    }
    for (const change of plan.agents) {
      if (change.diff !== null && change.diff !== '') {
        lines.push('', change.diff);
      }
    }
  }
  if (plan.conflicts.length > 0) {
    lines.push('', 'Left alone (they exist without the generated header):');
    lines.push(...plan.conflicts.map((file) => `  ${file}`));
  }
  if (plan.plugin !== null) {
    lines.push(
      '',
      `Orca plugin: ${plan.plugin.from ?? 'installed'} -> ${plan.plugin.to} (repackaged and reinstalled; the Owner approves its access)`,
    );
  }
  return lines.join('\n');
}
