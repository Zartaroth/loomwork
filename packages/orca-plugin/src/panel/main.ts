import type { OrcaFrameApi } from '../types/orca-api.ts';
import { mountBacklogUi } from './mount.ts';

declare const orca: OrcaFrameApi;

mountBacklogUi({ surface: 'panel', orca });
