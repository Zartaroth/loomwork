import type { AutomationOutcome, PluginOutcome } from './types.ts';
import { AUTOMATION_NAME } from './automation.ts';
import { PLUGIN_ID } from './plugin.ts';

/** The lines the installer prints for the plugin outcome. */
export function describePlugin(outcome: PluginOutcome): string[] {
  switch (outcome.status) {
    case 'installed':
      return [`✔ Orca plugin ${PLUGIN_ID} ${outcome.version} installed`];
    case 'already-installed':
      return [`✔ Orca plugin ${PLUGIN_ID} is already installed: skipped`];
    case 'approval-required':
      return [
        `! Orca needs the Owner's approval for the ${PLUGIN_ID} plugin. It asks for this access:`,
        ...(outcome.access.length > 0 ? outcome.access : ['(Orca did not list it)']).map(
          (item) => `    - ${item}`,
        ),
        '  The installer does not approve capabilities. After reviewing them, the Owner runs:',
        `    ${outcome.approveCommand}`,
      ];
    case 'failed':
      return [`! Orca plugin not installed: ${outcome.reason}`];
    case 'skipped':
      return [`! Orca plugin skipped: ${outcome.reason}`];
  }
}

export function describeAutomation(outcome: AutomationOutcome): string[] {
  switch (outcome.status) {
    case 'created':
      return [`✔ Orca automation "${AUTOMATION_NAME}" created (every 10 minutes)`];
    case 'exists':
      return [`✔ Orca automation "${AUTOMATION_NAME}" already exists: skipped`];
    case 'declined':
      return [`- Orca automation "${AUTOMATION_NAME}" not created`];
    case 'disabled':
      return ['- Orca automation skipped (--no-automation)'];
    case 'failed':
      return [`! Orca automation not created: ${outcome.reason}`];
    case 'skipped':
      return [`! Orca automation skipped: ${outcome.reason}`];
  }
}
