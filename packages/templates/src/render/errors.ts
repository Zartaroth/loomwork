/** Thrown when a template still has placeholders after substitution. */
export class MissingTemplateVariableError extends Error {
  readonly templateId: string;
  readonly variables: readonly string[];

  constructor(templateId: string, variables: readonly string[]) {
    super(`Template ${templateId} has unresolved variables: ${variables.join(', ')}`);
    this.name = 'MissingTemplateVariableError';
    this.templateId = templateId;
    this.variables = variables;
  }
}
