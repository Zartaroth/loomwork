import type { Command } from 'commander';
import { printJson, writeStdout } from '../../format/index.ts';
import { isJsonMode } from '../../lib/index.ts';
import { packageOrcaPlugin } from './package-plugin.ts';

export function registerOrcaCommands(program: Command, callerCwd: string): void {
  const orca = program.command('orca').description('Orca plugin packaging and integration tools');

  orca
    .command('package')
    .description('Write a self-contained, symlink-free Orca plugin package')
    .option('--dev', 'Package with development id (loomwork-dev) and name "Loomwork (dev)"', false)
    .option(
      '--out <dir>',
      'Output directory (default: dist/orca-plugin/<id>/ under the repository root)',
    )
    .action(function (this: Command, opts: { dev?: boolean; out?: string }) {
      const result = packageOrcaPlugin({
        callerCwd,
        dev: opts.dev,
        out: opts.out,
      });

      if (isJsonMode(this)) {
        printJson({ ok: true, ...result });
        return;
      }

      const lines = [
        `Packaged Orca plugin: ${result.name} (${result.id} v${result.version})`,
        `Path: ${result.outDir}`,
        `Execution: ${result.execution}`,
        'Capabilities to approve:',
        ...result.capabilities.map((cap) => `  - ${cap}`),
      ];
      writeStdout(lines.join('\n'));
    });
}
