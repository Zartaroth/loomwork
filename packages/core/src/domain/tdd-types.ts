import type { ActorName, TicketSize, TicketType } from './types.ts';

/**
 * Políticas TDD admitidas por tipo y tamaño de ticket (§9.3).
 */
export const TDD_POLICY_VALUES = ['required', 'optional', 'none'] as const;
export type TddPolicyValue = (typeof TDD_POLICY_VALUES)[number];

/**
 * Resultado de la última verificación del contrato de tests (`verify`).
 */
export interface TicketTddVerified {
  at: string;
  ok: boolean;
  commit?: string;
}

/**
 * Registro de un desbloqueo de test aprobado por Orchestrator u Owner (`unlock-test`).
 */
export interface TicketTddUnlock {
  file: string;
  reason: string;
  at: string;
  by: ActorName;
}

/**
 * Registro del commit red y de quién lo registró (§9.2, §9.4).
 */
export interface TicketTddRed {
  sha: string;
  by: ActorName;
  dispatch: string | null;
}

/**
 * Contrato TDD registrado en el frontmatter de un ticket (§9.2).
 */
export interface TicketTdd {
  red: string | TicketTddRed;
  tests: string[];
  verified?: TicketTddVerified;
  unlocks?: TicketTddUnlock[];
}

/**
 * Política TDD por tamaño para un tipo de ticket en `loomwork.yaml` (§9.3).
 */
export type TddTypePolicyInput = Partial<Record<TicketSize, TddPolicyValue>>;

/**
 * Sección `tdd` de `loomwork.yaml` (§9.3–§9.5): cada clave es opcional y toma su valor por defecto.
 */
export interface TddConfigInput {
  testFilePatterns?: string[];
  criticalAreas?: string[];
  policy?: Partial<Record<TicketType, TddTypePolicyInput>>;
  baseBranch?: string;
  testCommand?: string;
  relatedCommand?: string;
  checks?: Record<string, string[]>;
}
