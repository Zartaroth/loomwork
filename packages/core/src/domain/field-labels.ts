import { resolveStatusLanguage, type SupportedStatusLanguage } from './status-labels.ts';

/** Labels of the fields and fixed texts printed by `show` and `board`, per language. */
export interface FieldLabels {
  id: string;
  status: string;
  type: string;
  phase: string;
  size: string;
  priority: string;
  role: string;
  area: string;
  epic: string;
  critical: string;
  dependencies: string;
  parent: string;
  assignee: string;
  branch: string;
  pr: string;
  created: string;
  history: string;
  none: string;
  noPhase: string;
  unassigned: string;
  fullBoard: string;
  boardPhase: string;
  wip: string;
  overLimit: string;
  empty: string;
  by: string;
  notFound: string;
}

const FIELD_LABELS_EN: FieldLabels = {
  id: 'ID',
  status: 'Status',
  type: 'Type',
  phase: 'Phase',
  size: 'Size',
  priority: 'Priority',
  role: 'Role',
  area: 'Area',
  epic: 'Epic',
  critical: 'Critical',
  dependencies: 'Dependencies',
  parent: 'Parent',
  assignee: 'Assignee',
  branch: 'Branch',
  pr: 'PR',
  created: 'Created',
  history: 'History',
  none: 'none',
  noPhase: 'no phase',
  unassigned: 'unassigned',
  fullBoard: 'Full board',
  boardPhase: 'Board · Phase',
  wip: 'WIP',
  overLimit: 'over limit',
  empty: '(empty)',
  by: 'by',
  notFound: 'not found',
};

const FIELD_LABELS_ES: FieldLabels = {
  id: 'ID',
  status: 'Estado',
  type: 'Tipo',
  phase: 'Fase',
  size: 'Tamaño',
  priority: 'Prioridad',
  role: 'Rol',
  area: 'Área',
  epic: 'Épica',
  critical: 'Crítico',
  dependencies: 'Dependencias',
  parent: 'Padre',
  assignee: 'Asignado',
  branch: 'Rama',
  pr: 'PR',
  created: 'Creado',
  history: 'Historial',
  none: 'ninguna',
  noPhase: 'sin fase',
  unassigned: 'sin asignar',
  fullBoard: 'Tablero completo',
  boardPhase: 'Tablero · Fase',
  wip: 'WIP',
  overLimit: 'por encima del límite',
  empty: '(vacío)',
  by: 'por',
  notFound: 'no encontrada',
};

const FIELD_LABELS: Record<SupportedStatusLanguage, FieldLabels> = {
  en: FIELD_LABELS_EN,
  es: FIELD_LABELS_ES,
};

/**
 * Returns the field labels for the project language (`en` by default,
 * and `en` as the fallback for unsupported languages).
 */
export function getFieldLabels(language?: string | null): FieldLabels {
  return FIELD_LABELS[resolveStatusLanguage(language)];
}
