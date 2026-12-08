import type { Command } from 'commander';
import { writeStdout } from '../format/index.ts';

export function registerPlaceholderCommands(program: Command): void {
  program
    .command('agents [args...]')
    .description('Manage AI tool instructions and skills (not available yet: LW-0016)')
    .allowUnknownOption(true)
    .passThroughOptions()
    .action(() => {
      writeStdout('not available yet (LW-0016)');
    });
}
