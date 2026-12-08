import { mountOrcaBoard } from '../host/index.ts';
import type { OrcaFrameApi } from '../types/orca-api.ts';

declare const orca: OrcaFrameApi;

mountOrcaBoard('sidebar', orca);
