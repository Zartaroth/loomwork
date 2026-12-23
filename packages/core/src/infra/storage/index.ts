export {
  epicAbsolutePath,
  epicRelativePath,
  listEpicFiles,
  readAllEpics,
  readEpic,
  writeEpic,
} from './epic-storage.ts';
export {
  allocateNextEpicId,
  allocateNextTicketId,
  formatEpicId,
  formatTicketId,
  readNextIdNumber,
  writeNextIdNumber,
} from './id-allocator.ts';
export {
  SyncLockTimeoutError,
  withBacklogLock,
  withSyncLockExclusive,
  withSyncLockOrCoalesce,
  type ExclusiveSyncLockContext,
  type ExclusiveSyncLockOptions,
  type LockOptions,
  type SyncLockOptions,
  type SyncLockResult,
} from './lock.ts';
export {
  CURRENT_SCHEMA_VERSION,
  LEGACY_BACKLOG_BRANCH,
  LEGACY_BACKLOG_DIR,
  LEGACY_CONFIG_FILE,
  LOOMWORK_BRANCH,
  LOOMWORK_CONFIG_FILE,
  LOOMWORK_DIR,
} from './storage-constants.ts';
export {
  GITIGNORE_RELATIVE_PATH,
  REQUIRED_GITIGNORE_ENTRIES,
  ensureBaseFiles,
  ensureGitignoreEntries,
  listTicketFiles,
  readAllTickets,
  readBacklogConfig,
  readTicket,
  ticketAbsolutePath,
  ticketRelativePath,
  writeBacklogConfig,
  writeTicket,
  type RawTicketEntry,
} from './storage.ts';
