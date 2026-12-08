import type { BacklogConfig, TicketFrontmatter } from '@loomwork/core';
import type { GitHubProjectField, GitHubProjectItem } from '../port/index.ts';
import {
  PROJECT_FIELD_NAMES,
  formatPhaseForTicket,
  formatStatusColumn,
  type ProjectFieldKey,
} from './field-specs.ts';

export interface DesiredProjectFieldUpdate {
  fieldKey: ProjectFieldKey;
  fieldName: string;
  fieldId: string;
  value: { singleSelectOptionId: string } | { text: string };
  displayValue: string;
}

export function computeProjectItemFieldUpdates(
  ticket: TicketFrontmatter,
  config: BacklogConfig,
  fieldsByName: ReadonlyMap<string, GitHubProjectField>,
  existingItem: GitHubProjectItem | null,
): DesiredProjectFieldUpdate[] {
  const updates: DesiredProjectFieldUpdate[] = [];
  const currentByFieldName = new Map(
    (existingItem?.fieldValues ?? []).map((fv) => [fv.fieldName, fv]),
  );

  const desiredSingleSelects: Array<{
    key: Exclude<ProjectFieldKey, 'areas'>;
    name: string;
    optionName: string;
  }> = (
    [
      ['estado', formatStatusColumn(ticket.status, config)],
      ['fase', formatPhaseForTicket(ticket.phase, config)],
      ['agente', ticket.role],
      ['tamano', ticket.size],
      ['prioridad', ticket.priority],
    ] as const
  ).map(([key, optionName]) => ({ key, name: PROJECT_FIELD_NAMES[key], optionName }));

  for (const desired of desiredSingleSelects) {
    const field = fieldsByName.get(desired.name);
    if (!field || field.dataType !== 'SINGLE_SELECT') {
      continue;
    }
    const option = field.options.find((opt) => opt.name === desired.optionName);
    if (!option) {
      continue;
    }
    const current = currentByFieldName.get(desired.name);
    if (current?.kind === 'single_select' && current.optionId === option.id) {
      continue;
    }
    updates.push({
      fieldKey: desired.key,
      fieldName: desired.name,
      fieldId: field.id,
      value: { singleSelectOptionId: option.id },
      displayValue: option.name,
    });
  }

  const areasField = fieldsByName.get(PROJECT_FIELD_NAMES.areas);
  if (areasField && areasField.dataType === 'TEXT') {
    const desiredText = ticket.area.join(', ');
    const current = currentByFieldName.get(PROJECT_FIELD_NAMES.areas);
    const currentText = current?.kind === 'text' ? (current.text ?? '') : '';
    if (currentText !== desiredText) {
      updates.push({
        fieldKey: 'areas',
        fieldName: PROJECT_FIELD_NAMES.areas,
        fieldId: areasField.id,
        value: { text: desiredText },
        displayValue: desiredText,
      });
    }
  }

  return updates;
}
