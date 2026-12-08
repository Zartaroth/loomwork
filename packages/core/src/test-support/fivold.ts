import type { BacklogInitOptions } from '../core/init-config.ts';

/**
 * Vocabulario de Fivold (prefijo, áreas y fases) para las pruebas que ejercitan un backlog
 * con la configuración histórica. El núcleo ya no lo conoce: se declara en `backlog.yaml`.
 */
export const FIVOLD_INIT_OPTIONS = {
  name: 'fivold-platform',
  prefix: 'FIV',
  areas: ['api', 'panel', 'portal', 'packages', 'e2e', 'docs', 'tools'],
  phases: [
    { id: 0, name: 'Base', description: 'Repositorios, plantilla API, OAuth/SSO y permisos.' },
    { id: 1, name: 'Comercial', description: 'Customers, projects, quotes y portal comercial.' },
    { id: 2, name: 'Orders', description: 'Purchase orders, integrations and automations.' },
    { id: 3, name: 'Projects', description: 'Phases with rules, deliverables and approvals.' },
    { id: 4, name: 'Repositories', description: 'Repositories module and GitHub integration.' },
    { id: 5, name: 'Boards', description: 'Kanban/Scrum boards, sprints and metrics.' },
  ],
} as const satisfies BacklogInitOptions;
