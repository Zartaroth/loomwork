import type { Command } from 'commander';
import { BacklogError, type BacklogService } from '@loomwork/core';
import { printJson, writeStdout } from '../format/index.ts';
import { addJsonOption, isJsonMode } from '../lib/index.ts';
import { loadAgentsContext } from './agents/context.ts';
import { rosterGapsOnDisk } from './agents/roster-gaps.ts';

export function registerConfigCommands(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  onAfterWrite?: () => void,
): void {
  const config = program
    .command('config')
    .description('Read or update loomwork.yaml configuration');

  addJsonOption(
    config.command('get <key>').description('Print a configuration value by dotted key'),
  ).action(async (key: string, _opts, cmd: Command) => {
    const result = await getService().configGet(key);
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(
      typeof result.value === 'string' ? result.value : JSON.stringify(result.value, null, 2),
    );
  });

  addJsonOption(
    config
      .command('set <key> <json>')
      .description(
        'Set a JSON configuration value by dotted key and commit loomwork.yaml (Owner/Orchestrator only)',
      ),
  ).action(async (key: string, rawJson: string, _opts, cmd: Command) => {
    let parsedValue: unknown;
    try {
      parsedValue = JSON.parse(rawJson);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new BacklogError('VALIDATION_ERROR', `Invalid JSON value for "${key}": ${detail}`);
    }

    const result = await getService().configSet(key, parsedValue);
    if (result.commitSha !== null) {
      onAfterWrite?.();
    }
    const needsAgentsSync = key.startsWith('roster')
      ? rosterGapsOnDisk(await loadAgentsContext(getService, callerCwd, undefined)).length > 0
      : false;
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result, needsAgentsSync });
      return;
    }
    const shaSuffix = result.commitSha
      ? ` [commit ${result.commitSha.slice(0, 7)}]`
      : ' (unchanged)';
    writeStdout(`config ${result.key} updated${shaSuffix}`);
    if (needsAgentsSync) {
      writeStdout(
        'The roster has tools without generated instructions: run `loomwork agents sync` to write them.',
      );
    }
  });
}
