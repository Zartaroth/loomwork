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
    { id: 2, name: 'Órdenes', description: 'Purchase orders, integraciones y automatizaciones.' },
    { id: 3, name: 'Proyectos', description: 'Fases con reglas, entregables y aprobaciones.' },
    { id: 4, name: 'Repositorios', description: 'Módulo repositories e integración con GitHub.' },
    { id: 5, name: 'Tableros', description: 'Boards Kanban/Scrum, sprints y métricas.' },
  ],
} as const satisfies BacklogInitOptions;
