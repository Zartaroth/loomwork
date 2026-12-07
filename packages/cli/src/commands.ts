import type { Command } from 'commander';
import type { BacklogService } from '../core/service.ts';
import type { GitHubPort } from '../github/port.ts';
import { triggerBackgroundSync } from './auto-sync.ts';
import { registerEpicCommands } from './epic-commands.ts';
import { registerMutationCommands } from './mutation-commands.ts';
import { registerMutationImportCommand } from './mutation-import-command.ts';
import { registerQueryCommands } from './query-commands.ts';
import { registerTddCommands } from './tdd-commands.ts';

export { addJsonOption, isJsonMode } from './cli-parsers.ts';

export interface RegisterCommandsOptions {
  githubFactory?: () => GitHubPort;
  onAfterWrite?: () => void;
}

export function registerCommands(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  getGitHub: () => GitHubPort,
  options: RegisterCommandsOptions = {},
): void {
  const onAfterWrite =
    options.onAfterWrite ?? (() => triggerBackgroundSync({ cwd: callerCwd, env: process.env }));
  registerQueryCommands(program, getService, getGitHub, callerCwd);
  registerMutationCommands(program, getService, callerCwd, onAfterWrite);
  registerTddCommands(program, getService, onAfterWrite);
  registerMutationImportCommand(program, getService, onAfterWrite);
  registerEpicCommands(program, getService, callerCwd, onAfterWrite);
}
