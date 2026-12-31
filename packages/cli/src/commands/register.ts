import type { Command } from 'commander';
import type { BacklogService } from '@loomwork/core';
import type { GitHubPort } from '@loomwork/github';
import { triggerBackgroundSync } from '../lib/index.ts';
import { registerAgentsCommand } from './agents/index.ts';
import { registerAsCommand, type RunAsInnerFn } from './as-command.ts';
import { registerBoardCommand } from './board-command.ts';
import { registerBriefCommand } from './brief-command.ts';
import { registerConfigCommands } from './config-commands.ts';
import { registerEpicCommands } from './epic-commands.ts';
import { registerMetricsCommand } from './metrics-command.ts';
import { registerMutationImportCommand } from './mutation-import-command.ts';
import { registerOrcaCommands } from './orca/index.ts';
import { registerRosterCommand } from './roster/index.ts';
import { registerQueryCommands } from './query-commands.ts';
import { registerTddCommands } from './tdd-commands.ts';
import { registerTicketMutationCommands } from './ticket-mutation-commands.ts';
import { registerUpgradeCommand } from './upgrade/index.ts';
import { registerTicketWorkflowCommands } from './ticket-workflow-commands.ts';

export { addJsonOption, isJsonMode } from '../lib/index.ts';

export interface RegisterCommandsOptions {
  githubFactory?: () => GitHubPort;
  onAfterWrite?: () => void;
  env?: NodeJS.ProcessEnv;
  runAsInner?: RunAsInnerFn;
}

export function registerCommands(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  getGitHub: () => GitHubPort,
  options: RegisterCommandsOptions = {},
): void {
  const env = options.env ?? process.env;
  const onAfterWrite =
    options.onAfterWrite ?? (() => triggerBackgroundSync({ cwd: callerCwd, env }));
  registerQueryCommands(program, getService, getGitHub, callerCwd, env);
  registerBoardCommand(program, getService, callerCwd);
  registerBriefCommand(program, getService);
  registerMetricsCommand(program, getService);
  registerConfigCommands(program, getService, callerCwd, onAfterWrite);
  registerTicketMutationCommands(program, getService, callerCwd, onAfterWrite);
  registerTicketWorkflowCommands(program, getService, callerCwd, onAfterWrite);
  registerTddCommands(program, getService, onAfterWrite);
  registerMutationImportCommand(program, getService, onAfterWrite);
  registerEpicCommands(program, getService, callerCwd, onAfterWrite);
  registerOrcaCommands(program, callerCwd);
  registerAgentsCommand(program, getService, callerCwd);
  registerRosterCommand(program, getService, callerCwd, { env, onAfterWrite });
  registerUpgradeCommand(program, getService, callerCwd, { env });
  if (options.runAsInner) {
    registerAsCommand(program, env, options.runAsInner);
  }
}
