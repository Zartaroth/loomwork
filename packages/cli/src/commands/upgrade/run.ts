import { syncAgentFiles } from '@loomwork/agents';
import type { BacklogService } from '@loomwork/core';
import { loadAgentsContext } from '../agents/context.ts';
import { planAgents } from './agents-plan.ts';
import { planOrcaUpgrade, type OrcaUpgrade } from './orca-plan.ts';
import type { DetectEnv } from '../../installer/detect/index.ts';
import type { UpgradePlan } from './types.ts';

export interface UpgradeServices {
  readonly getService: () => BacklogService;
  readonly callerCwd: string;
  readonly detectEnv: DetectEnv;
  /** Also delete `origin/backlog` after pushing `loomwork` (migration 0001). */
  readonly deleteLegacyRemote?: boolean;
}

export interface PlannedUpgrade {
  readonly plan: UpgradePlan;
  readonly orca: OrcaUpgrade;
}

/** Reads everything and writes nothing. */
export async function planUpgrade(services: UpgradeServices): Promise<PlannedUpgrade> {
  const migrations = (
    await services.getService().migrate({
      dryRun: true,
      deleteLegacyRemote: services.deleteLegacyRemote,
    })
  ).results.filter((result) => result.applied || result.plan.length > 0);
  let agents: Awaited<ReturnType<typeof planAgents>> | null = null;
  let agentsNote: string | null = null;
  try {
    agents = await planAgents(services.getService, services.callerCwd);
  } catch (error) {
    if (migrations.length === 0) {
      throw error;
    }
    agentsNote = 'planned after the backlog migrations (the config needs migrating first)';
  }
  const orca = await planOrcaUpgrade(services.detectEnv);
  const plan: UpgradePlan = {
    migrations,
    agents: agents?.changes ?? [],
    conflicts: agents?.conflicts ?? [],
    agentsNote,
    plugin: orca.change,
    upToDate:
      migrations.length === 0 &&
      agentsNote === null &&
      (agents?.changes.length ?? 0) === 0 &&
      orca.change === null,
  };
  return { plan, orca };
}

/** Migrates, regenerates the agent files, then reinstalls the plugin. Returns the lines to print. */
export async function applyUpgrade(
  services: UpgradeServices,
  planned: PlannedUpgrade,
): Promise<string[]> {
  const lines: string[] = [];
  if (planned.plan.migrations.length > 0) {
    const summary = await services.getService().migrate({
      dryRun: false,
      deleteLegacyRemote: services.deleteLegacyRemote,
    });
    const done = summary.results.filter((result) => result.applied);
    lines.push(`✔ ${done.length} backlog migration(s) applied`);
  }
  const context = await loadAgentsContext(services.getService, services.callerCwd, undefined);
  const synced = syncAgentFiles({
    root: context.root,
    tools: context.selection.tools,
    templateVars: context.templateVars,
    merge: context.merge,
  });
  lines.push(
    `✔ Agent files: ${synced.created.length} created, ${synced.updated.length} updated, ${synced.removed.length} removed`,
  );
  lines.push(...(await planned.orca.apply()));
  return lines;
}
