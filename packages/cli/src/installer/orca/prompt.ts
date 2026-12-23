/** The prompt of the sync automation, in the project language (`es`, otherwise English). */
export function automationPrompt(language: string): string {
  if (language.toLowerCase().startsWith('es')) {
    return 'Ejecuta `loomwork sync --dry-run` en este repositorio y resume las advertencias en 3 a 5 líneas. No cambies nada: no edites archivos, tickets ni GitHub, y no ejecutes comandos que escriban.';
  }
  return 'Run `loomwork sync --dry-run` in this repository and summarize its warnings in 3-5 lines. Change nothing: do not edit files, tickets or GitHub, and do not run any command that writes.';
}
