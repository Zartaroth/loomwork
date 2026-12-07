import type { Command } from 'commander';
import type { BacklogService, GitHubPort } from '@loomwork/core';
import { registerAsCommand, type RunAsInnerFn } from './as-command.ts';
import { triggerBackgroundSync } from './auto-sync.ts';
import { registerBriefCommand } from './brief-command.ts';
import { registerConfigCommands } from './config-commands.ts';
import { registerEpicCommands } from './epic-commands.ts';
import { registerMutationCommands } from './mutation-commands.ts';
import { registerMutationImportCommand } from './mutation-import-command.ts';
import { registerPlaceholderCommands } from './placeholder-commands.ts';
import { registerQueryCommands } from './query-commands.ts';
import { registerTddCommands } from './tdd-commands.ts';

export { addJsonOption, isJsonMode } from './cli-parsers.ts';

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
  registerQueryCommands(program, getService, getGitHub, callerCwd);
  registerBriefCommand(program, getService);
  registerConfigCommands(program, getService, onAfterWrite);
  registerMutationCommands(program, getService, callerCwd, onAfterWrite);
  registerTddCommands(program, getService, onAfterWrite);
  registerMutationImportCommand(program, getService, onAfterWrite);
  registerEpicCommands(program, getService, callerCwd, onAfterWrite);
  registerPlaceholderCommands(program);
  if (options.runAsInner) {
    registerAsCommand(program, env, options.runAsInner);
  }
}
