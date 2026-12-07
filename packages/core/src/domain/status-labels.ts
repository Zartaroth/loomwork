import {
  TICKET_STATUSES,
  type BacklogConfig,
  type StatusConfig,
  type TicketStatus,
} from './types.ts';

export type SupportedStatusLanguage = 'en' | 'es';

interface StatusTranslation {
  column: string;
  description: string;
}

const STATUS_LABELS_EN: Record<TicketStatus, StatusTranslation> = {
  proposed: {
    column: 'Proposals',
    description: 'Asked by a worker, waiting for approval.',
  },
  backlog: {
    column: 'Backlog',
    description: 'Accepted, spec or dependencies not ready.',
  },
  ready: {
    column: 'Ready',
    description: 'Passes the Definition of Ready and dependencies are done.',
  },
  planning: {
    column: 'Planning',
    description: 'The worker is writing its plan.',
  },
  'plan-review': {
    column: 'Plan review',
    description: 'Size L: the plan waits for the Orchestrator.',
  },
  'in-progress': {
    column: 'In progress',
    description: 'Executing the plan.',
  },
  blocked: {
    column: 'Blocked',
    description: 'Stopped, with a mandatory reason.',
  },
  'in-review': {
    column: 'In review',
    description: 'PR open, waiting for the Orchestrator.',
  },
  done: {
    column: 'Done',
    description: 'PR merged, or closed by the Owner.',
  },
  discarded: {
    column: 'Discarded',
    description: 'Will not be done, with a mandatory reason.',
  },
};

const STATUS_LABELS_ES: Record<TicketStatus, StatusTranslation> = {
  proposed: {
    column: 'Propuestas',
    description: 'Un worker la ha pedido; espera aprobación de opus o del titular.',
  },
  backlog: {
    column: 'Backlog',
    description: 'Aceptado, pendiente de preparar su spec o dependencias.',
  },
  ready: {
    column: 'Listo',
    description: 'Spec completa y dependencias hechas; listo para despachar.',
  },
  planning: {
    column: 'Planificando',
    description: 'El worker está escribiendo su plan.',
  },
  'plan-review': {
    column: 'Revisión del plan',
    description: 'Tamaño L: el plan espera la aprobación del coordinador.',
  },
  'in-progress': {
    column: 'En curso',
    description: 'Ejecutando el plan.',
  },
  blocked: {
    column: 'Bloqueado',
    description: 'Parado con motivo obligatorio.',
  },
  'in-review': {
    column: 'En revisión',
    description: 'PR abierto, esperando revisión.',
  },
  done: {
    column: 'Hecho',
    description: 'PR fusionado o trabajo cerrado por el titular.',
  },
  discarded: {
    column: 'Descartado',
    description: 'No se hará, con motivo obligatorio.',
  },
};

const STATUS_LABELS: Record<SupportedStatusLanguage, Record<TicketStatus, StatusTranslation>> = {
  en: STATUS_LABELS_EN,
  es: STATUS_LABELS_ES,
};

/**
 * Resuelve la etiqueta de idioma del proyecto a un idioma soportado (`en` o `es`),
 * usando `en` como respaldo para cualquier idioma no soportado.
 */
export function resolveStatusLanguage(language?: string | null): SupportedStatusLanguage {
  if (!language) {
    return 'en';
  }
  const base = language.trim().toLowerCase().split(/[-_]/)[0];
  return base === 'es' ? 'es' : 'en';
}

/**
 * Genera la lista canónica de los 10 estados con etiqueta `column` y descripción
 * en el idioma del proyecto (`en` por defecto).
 */
export function buildDefaultStatuses(language?: string | null): StatusConfig[] {
  const resolved = resolveStatusLanguage(language);
  const table = STATUS_LABELS[resolved];
  return TICKET_STATUSES.map((id) => ({
    id,
    column: table[id].column,
    description: table[id].description,
  }));
}

/**
 * Devuelve la etiqueta de columna de un estado a partir de `loomwork.yaml`
 * o del idioma del proyecto (`en` como respaldo).
 */
export function getStatusColumnLabel(
  status: TicketStatus,
  languageOrConfig?: string | Pick<BacklogConfig, 'project' | 'statuses'> | null,
): string {
  if (languageOrConfig && typeof languageOrConfig === 'object') {
    const configured = languageOrConfig.statuses.find((s) => s.id === status);
    if (configured) {
      return configured.column;
    }
    return STATUS_LABELS[resolveStatusLanguage(languageOrConfig.project.language)][status].column;
  }
  return STATUS_LABELS[resolveStatusLanguage(languageOrConfig)][status].column;
}
