import type {
  GitHubProjectField,
  GitHubProjectItem,
  GitHubSingleSelectOptionInput,
} from '../port/index.ts';

export interface StoredProject {
  id: string;
  number: number;
  title: string;
  linkedRepoIds: Set<string>;
  fields: GitHubProjectField[];
  items: GitHubProjectItem[];
}

export function applyProjectItemFieldUpdate(
  project: StoredProject,
  itemId: string,
  fieldId: string,
  value: { singleSelectOptionId: string } | { text: string },
): void {
  const item = project.items.find((i) => i.id === itemId);
  const field = project.fields.find((f) => f.id === fieldId);
  if (!item || !field) {
    throw new Error(`Missing item ${itemId} or field ${fieldId}`);
  }

  const nextValues = item.fieldValues.filter((fv) => fv.fieldId !== fieldId);
  if ('singleSelectOptionId' in value && field.dataType === 'SINGLE_SELECT') {
    const optId = value.singleSelectOptionId;
    const opt = field.options.find((o) => o.id === optId);
    nextValues.push({
      fieldId: field.id,
      fieldName: field.name,
      kind: 'single_select',
      optionId: optId,
      name: opt?.name ?? null,
    });
  } else if ('text' in value) {
    nextValues.push({
      fieldId: field.id,
      fieldName: field.name,
      kind: 'text',
      text: value.text,
    });
  }
  const itemIdx = project.items.findIndex((i) => i.id === itemId);
  project.items[itemIdx] = {
    ...item,
    fieldValues: nextValues,
  };
}

export function buildUpdatedProjectField(
  current: GitHubProjectField,
  input: {
    fieldId: string;
    name: string;
    options?: readonly GitHubSingleSelectOptionInput[];
  },
  nextOptionId: () => string,
): GitHubProjectField {
  if (current.dataType === 'TEXT') {
    return {
      id: input.fieldId,
      name: input.name,
      dataType: 'TEXT',
    };
  }
  const options = input.options
    ? input.options.map((opt) => ({
        id: opt.id ?? nextOptionId(),
        name: opt.name,
        color: opt.color,
        description: opt.description,
      }))
    : [...current.options];
  return {
    id: input.fieldId,
    name: input.name,
    dataType: 'SINGLE_SELECT',
    options,
  };
}
