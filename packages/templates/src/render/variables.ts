/** The only placeholders a template may use. */
export const TEMPLATE_VARIABLES = [
  'projectName',
  'ticketPrefix',
  'language',
  'packageManager',
  'date',
] as const;

export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

export type TemplateVars = Readonly<Record<TemplateVariable, string>>;
