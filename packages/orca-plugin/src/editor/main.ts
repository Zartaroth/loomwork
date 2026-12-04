import type { OrcaFrameApi } from '../types/orca-api.ts';
import { mountBacklogUi } from '../panel/mount.ts';

declare const orca: OrcaFrameApi;

mountBacklogUi({ surface: 'editor', orca });
