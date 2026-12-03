import type { Command } from 'commander';
import type { BacklogService } from '../core/service.ts';
import { registerMutationCommands } from './mutation-commands.ts';
import { registerQueryCommands } from './query-commands.ts';

export { addJsonOption, isJsonMode } from './cli-parsers.ts';

export function registerCommands(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
): void {
  registerQueryCommands(program, getService);
  registerMutationCommands(program, getService, callerCwd);
}
