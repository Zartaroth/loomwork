/** The placeholders a template may use. `goal` is optional: see `GOAL_PLACEHOLDER`. */
export const TEMPLATE_VARIABLES = [
  'projectName',
  'ticketPrefix',
  'language',
  'packageManager',
  'date',
  'goal',
] as const;

export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

/** Variables every render needs; `goal` falls back to a placeholder line. */
export type RequiredTemplateVariable = Exclude<TemplateVariable, 'goal'>;

export type TemplateVars = Readonly<Record<RequiredTemplateVariable, string>> & {
  readonly goal?: string;
};

/** What `{{goal}}` renders when the Owner gave no goal, in the language of the document. */
export const GOAL_PLACEHOLDER = {
  en: '*To be written with the Owner.*',
  es: '*Por redactar con el Owner.*',
} as const;
