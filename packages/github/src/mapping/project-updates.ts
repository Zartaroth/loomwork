import type { BacklogConfig, Epic, EpicId, TicketFrontmatter } from '@loomwork/core';
import type { GitHubProjectField, GitHubProjectItem } from '../port/index.ts';
import {
  formatEpicOptionName,
  formatPhaseForTicket,
  formatStatusColumn,
  getNoEpicOption,
  getProjectFieldNames,
  type ProjectFieldKey,
} from './field-specs.ts';

export interface DesiredProjectFieldUpdate {
  fieldKey: ProjectFieldKey;
  fieldName: string;
  fieldId: string;
  value: { singleSelectOptionId: string } | { text: string };
  displayValue: string;
}

function resolveEpicOptionName(
  ticket: TicketFrontmatter,
  config: BacklogConfig,
  epicsById: ReadonlyMap<EpicId, Epic>,
): string {
  if (ticket.epic) {
    const epic = epicsById.get(ticket.epic);
    if (epic) {
      return formatEpicOptionName(epic);
    }
  }
  return getNoEpicOption(config.project.language);
}

export function computeProjectItemFieldUpdates(
  ticket: TicketFrontmatter,
  config: BacklogConfig,
  fieldsByName: ReadonlyMap<string, GitHubProjectField>,
  existingItem: GitHubProjectItem | null,
  epicsById: ReadonlyMap<EpicId, Epic> = new Map(),
): DesiredProjectFieldUpdate[] {
  const updates: DesiredProjectFieldUpdate[] = [];
  const fieldNames = getProjectFieldNames(config.project.language);
  const currentByFieldId = new Map((existingItem?.fieldValues ?? []).map((fv) => [fv.fieldId, fv]));
  const currentByFieldName = new Map(
    (existingItem?.fieldValues ?? []).map((fv) => [fv.fieldName, fv]),
  );

  const desiredSingleSelects: Array<{
    key: Exclude<ProjectFieldKey, 'areas'>;
    name: string;
    optionName: string;
  }> = (
    [
      ['state', formatStatusColumn(ticket.status, config)],
      ['phase', formatPhaseForTicket(ticket.phase, config)],
      ['role', ticket.role],
      ['size', ticket.size],
      ['priority', ticket.priority],
      ['epic', resolveEpicOptionName(ticket, config, epicsById)],
    ] as const
  ).map(([key, optionName]) => ({ key, name: fieldNames[key], optionName }));

  for (const desired of desiredSingleSelects) {
    const field = fieldsByName.get(desired.name);
    if (!field || field.dataType !== 'SINGLE_SELECT') {
      continue;
    }
    const option = field.options.find((opt) => opt.name === desired.optionName);
    if (!option) {
      continue;
    }
    const current = currentByFieldId.get(field.id) ?? currentByFieldName.get(desired.name);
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

  const areasName = fieldNames.areas;
  const areasField = fieldsByName.get(areasName);
  if (areasField && areasField.dataType === 'TEXT') {
    const desiredText = ticket.area.join(', ');
    const current = currentByFieldId.get(areasField.id) ?? currentByFieldName.get(areasName);
    const currentText = current?.kind === 'text' ? (current.text ?? '') : '';
    if (currentText !== desiredText) {
      updates.push({
        fieldKey: 'areas',
        fieldName: areasName,
        fieldId: areasField.id,
        value: { text: desiredText },
        displayValue: desiredText,
      });
    }
  }

  return updates;
}
