import {
  AGENT_NAMES,
  TICKET_AREAS,
  TICKET_PRIORITIES,
  TICKET_SIZES,
  TICKET_TYPES,
  type BacklogConfig,
} from '../domain/types.ts';

/**
 * Configuración por defecto escrita en `.backlog/backlog.yaml` al ejecutar `init`.
 */
export const DEFAULT_BACKLOG_CONFIG: BacklogConfig = {
  version: 1,
  project: {
    name: 'fivold-platform',
    ticketPrefix: 'FIV',
  },
  phases: [
    {
      id: 0,
      name: 'Base',
      description: 'Repositorios, plantilla API, OAuth/SSO, monorepo web, shell, tema y permisos.',
    },
    {
      id: 1,
      name: 'Comercial',
      description: 'Customers, núcleo de projects, quotes, documents (PDF) y portal comercial.',
    },
    {
      id: 2,
      name: 'Órdenes y automatización',
      description: 'Purchase orders, integraciones (Drive, WhatsApp), automatizaciones y avisos.',
    },
    {
      id: 3,
      name: 'Proyectos en curso',
      description: 'Fases con reglas, entregables, equipo y aprobaciones del cliente en el portal.',
    },
    {
      id: 4,
      name: 'Repositorios',
      description: 'Módulo repositories e integración con GitHub App.',
    },
    {
      id: 5,
      name: 'Tableros',
      description: 'Boards Kanban/Scrum, puntos, sprints, métricas y tiempo real.',
    },
  ],
  statuses: [
    {
      id: 'propuesta',
      column: 'Propuestas',
      description: 'Un worker la ha pedido; espera aprobación de opus o del titular.',
    },
    {
      id: 'backlog',
      column: 'Backlog',
      description: 'Aceptado, pendiente de preparar su spec o dependencias.',
    },
    {
      id: 'listo',
      column: 'Listo',
      description: 'Spec completa y dependencias hechas; listo para despachar.',
    },
    {
      id: 'en-curso',
      column: 'En curso',
      description: 'Un worker está trabajando actualmente en el ticket.',
    },
    {
      id: 'bloqueado',
      column: 'Bloqueado',
      description: 'Parado con motivo obligatorio.',
    },
    {
      id: 'en-revision',
      column: 'En revisión',
      description: 'PR abierto, esperando la revisión de opus.',
    },
    {
      id: 'hecho',
      column: 'Hecho',
      description: 'PR fusionado o trabajo cerrado por el titular.',
    },
    {
      id: 'descartado',
      column: 'Descartado',
      description: 'No se hará, con motivo obligatorio.',
    },
  ],
  fields: {
    types: [...TICKET_TYPES],
    areas: [...TICKET_AREAS],
    agents: [...AGENT_NAMES],
    sizes: [...TICKET_SIZES],
    priorities: [...TICKET_PRIORITIES],
  },
  roles: {
    titular: 'Control total del backlog, único actor humano autorizado a marcar hecho a mano.',
    opus: 'Coordinador: crea, edita, asigna, aprueba/rechaza propuestas y solicita cambios.',
    worker:
      'Agente en ejecución: mueve su propio ticket (start, block, unblock, review), comenta y propone subtickets.',
    sistema: 'Sincronización automática: marca hecho cuando el PR enlazado está fusionado.',
  },
  github: {
    owner: null,
    repo: null,
    projectNumber: null,
    projectId: null,
    fieldIds: {},
  },
};

/**
 * README escrito en la raíz de la rama huérfana `backlog`.
 */
export const DEFAULT_BACKLOG_README = `# Rama \`backlog\` — no editar a mano

Esta rama huérfana almacena la fuente de verdad de los tickets del proyecto
(\`tickets/FIV-NNNN.md\`), la configuración (\`backlog.yaml\`) y el contador
(\`next-id\`). No comparte historia con \`develop\` ni con \`main\`, y nunca debe
fusionarse en otras ramas.

## Regla de escritura única

**No edites estos ficheros directamente.** Todo cambio debe pasar por la CLI o la
API de \`@fivold/backlog\`:

\`\`\`bash
pnpm backlog board
pnpm backlog list
pnpm backlog show FIV-0001
pnpm backlog check
\`\`\`

El núcleo valida esquemas, dependencias, máquina de estados y permisos por rol,
serializa escrituras mediante \`.lock\` y registra un commit auditable por cada
operación.
`;
