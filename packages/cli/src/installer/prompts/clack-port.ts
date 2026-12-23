import * as clack from '@clack/prompts';
import {
  InstallerCancelledError,
  type Choice,
  type MultiselectQuestion,
  type PromptPort,
  type SelectQuestion,
} from './port.ts';

function unwrap<T>(answer: T): Exclude<T, symbol> {
  if (clack.isCancel(answer)) {
    clack.cancel('Installer cancelled.');
    throw new InstallerCancelledError();
  }
  return answer as Exclude<T, symbol>;
}

/** Clack options are typed per primitive; the steps only use strings, so values are strings. */
function toOptions<T extends string>(options: readonly Choice<T>[]) {
  return options.map((option) => ({
    value: option.value as string,
    label: option.label,
    hint: option.disabled === true ? `${option.hint ?? ''} (coming soon)`.trim() : option.hint,
    disabled: option.disabled,
  }));
}

/** The interactive port, backed by `@clack/prompts` (bundled into the CLI). */
export function createClackPort(): PromptPort {
  return {
    text: async (question) =>
      unwrap(
        await clack.text({
          message: question.message,
          initialValue: question.initial,
          placeholder: question.initial,
        }),
      ),
    confirm: async (question) =>
      unwrap(await clack.confirm({ message: question.message, initialValue: question.initial })),
    select: async <T extends string>(question: SelectQuestion<T>) =>
      unwrap(
        await clack.select<string>({
          message: question.message,
          options: toOptions(question.options),
          initialValue: question.initial as string | undefined,
        }),
      ) as T,
    multiselect: async <T extends string>(question: MultiselectQuestion<T>) =>
      unwrap(
        await clack.multiselect<string>({
          message: question.message,
          options: toOptions(question.options),
          initialValues: question.initial === undefined ? undefined : [...question.initial],
          required: false,
        }),
      ) as T[],
  };
}
