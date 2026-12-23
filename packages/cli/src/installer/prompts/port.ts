export interface TextQuestion {
  readonly id: string;
  readonly message: string;
  readonly initial?: string;
}

export interface ConfirmQuestion {
  readonly id: string;
  readonly message: string;
  readonly initial?: boolean;
}

export interface Choice<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly hint?: string;
  /** Shown but not selectable ("coming soon"). */
  readonly disabled?: boolean;
}

export interface SelectQuestion<T extends string> {
  readonly id: string;
  readonly message: string;
  readonly options: readonly Choice<T>[];
  readonly initial?: T;
}

export interface MultiselectQuestion<T extends string> {
  readonly id: string;
  readonly message: string;
  readonly options: readonly Choice<T>[];
  readonly initial?: readonly T[];
}

/**
 * Choices are strings (ids of modes and tools). What the steps need from a terminal. `@clack/prompts` implements it for people, `--yes`
 * answers with the initial values, and tests script it by prompt id.
 */
export interface PromptPort {
  text(question: TextQuestion): Promise<string>;
  confirm(question: ConfirmQuestion): Promise<boolean>;
  select<T extends string>(question: SelectQuestion<T>): Promise<T>;
  multiselect<T extends string>(question: MultiselectQuestion<T>): Promise<readonly T[]>;
}

/** The Owner cancelled (Ctrl+C) a prompt. */
export class InstallerCancelledError extends Error {
  constructor() {
    super('Installer cancelled.');
    this.name = 'InstallerCancelledError';
  }
}
