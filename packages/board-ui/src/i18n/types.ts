import type { TicketPriority, TicketStatus } from '@loomwork/core';
import type { LiveAgentState, PrBadgeState } from '../protocol/index.ts';

export type InterfaceLanguageSetting = 'auto' | 'en' | 'es';

export type KnownBackendErrorCode =
  | 'PROJECT_MISMATCH'
  | 'PERMISSION_DENIED'
  | 'VALIDATION_ERROR'
  | 'DOR_FAILED'
  | 'TRANSITION_NOT_ALLOWED'
  | 'NOT_FOUND'
  | 'UNKNOWN_ERROR';

export interface PanelStrings {
  common: {
    role: string;
    effort: string;
    ownerHuman: string;
    phase: string;
    noPhase: string;
    allPhases: string;
    allPhasesShort: string;
    phaseShortPrefix: string;
    none: string;
    notFound: string;
    noTickets: string;
    cancel: string;
    confirm: string;
    critical: string;
    criticalTooltip: string;
    depShort: string;
    depsPendingTitle: string;
    depsDoneTitle: string;
    moveToPrefix: string;
    rolePrefix: string;
    closeModalAria: string;
    total: string;
  };
  statuses: Record<TicketStatus, string>;
  priorities: Record<TicketPriority, string>;
  transitions: {
    proposedToBacklog: string;
    proposedToDiscarded: string;
    backlogToReady: string;
    readyToBacklog: string;
    readyToPlanning: string;
    planningToPlanReview: string;
    planningToInProgress: string;
    planReviewToInProgress: string;
    planReviewToPlanning: string;
    unassign: string;
    inProgressToBlocked: string;
    blockedToInProgress: string;
    inProgressToInReview: string;
    inReviewToInProgress: string;
    markDone: string;
    discardedToBacklog: string;
    discard: string;
  };
  transitionDescriptions: Record<string, string>;
  prStates: Record<PrBadgeState, string>;
  agentStates: Record<LiveAgentState, string>;
  toolbar: {
    roleFilterAria: string;
    roleAll: string;
    areaFilterAria: string;
    areaAll: string;
    typeFilterAria: string;
    typeAll: string;
    priorityFilterAria: string;
    priorityAll: string;
    searchPlaceholderCompact: string;
    searchPlaceholderFull: string;
    searchAria: string;
    filtersButton: string;
    toggleFiltersTitle: string;
    clearFilters: string;
    clearFiltersTitle: string;
    shortcutsTitle: string;
    shortcutNew: string;
    shortcutNavigate: string;
    shortcutOpen: string;
    phasesAria: string;
    completedSuffix: string;
  };
  board: {
    brandTitle: string;
    manualPath: string;
    warningsTitle: string;
    warningsSuffix: string;
    proposals: string;
    newTicket: string;
    openBoardTitle: string;
    openBoardAria: string;
    openBoardLabel: string;
    refreshTitle: string;
    refreshAria: string;
    languageSwitchAria: string;
    switchToSpanishTitle: string;
    switchToEnglishTitle: string;
    loadErrorHeading: string;
    notInitializedHeading: string;
    notInitializedBody: string;
    retry: string;
    dragRejected: string;
    operationRejected: string;
    dismissBannerAria: string;
    noFilterMatches: string;
    resetFilters: string;
    collapsedColAriaPrefix: string;
    collapsedColAriaSuffix: string;
    expandColTitlePrefix: string;
    collapseColTitle: string;
    collapseCol: string;
  };
  drag: {
    alreadyInColumn: string;
    transitionNotAllowedPrefix: string;
    transitionNotAllowedCore: string;
    dropAskReason: string;
    dropAskPr: string;
    dropHere: string;
  };
  card: {
    priorityTitlePrefix: string;
    dorWarnTitle: string;
    wipOverPrefix: string;
    wipActiveHintPrefix: string;
    wipActiveHintSuffix: string;
  };
  drawer: {
    ticketDetailAria: string;
    backToList: string;
    back: string;
    edit: string;
    closeDetailAria: string;
    allowedActionsTitle: string;
    noTransitions: string;
    notAllowed: string;
    openPrPrefix: string;
    noPr: string;
    noLinkedPrTitle: string;
    openWorktree: string;
    noWorktreeTitle: string;
    workerChat: string;
    noWorkerChatTitle: string;
    fieldEpic: string;
    fieldRole: string;
    fieldType: string;
    fieldSize: string;
    fieldPriority: string;
    fieldBranch: string;
    fieldAreas: string;
    fieldParent: string;
    dependencies: string;
    spec: string;
    doneWhenPrefix: string;
    emptySpec: string;
    plan: string;
    emptyPlan: string;
    log: string;
    emptyLog: string;
    logInputPlaceholder: string;
    logSubmit: string;
    report: string;
    emptyReport: string;
    history: string;
    emptyHistory: string;
    dorFails: string;
    tddTitle: string;
    tddVerifyOk: string;
    tddVerifyFlagged: string;
    tddVerifyPending: string;
    tddRedCommit: string;
    tddContractTests: string;
    tddNoTests: string;
    tddUnlocked: string;
  };
  historyActions: {
    createPrefix: string;
    propose: string;
    movePrefix: string;
    approve: string;
    reject: string;
    assign: string;
    edit: string;
    plan: string;
    task: string;
    log: string;
    report: string;
    red: string;
    verify: string;
    unlockTest: string;
  };
  modals: {
    confirmTransitionAria: string;
    requiredReason: string;
    reasonPlaceholder: string;
    prNumber: string;
    prPlaceholder: string;
    branchOptional: string;
    newTicketAria: string;
    editPrefix: string;
    createHeading: string;
    title: string;
    titlePlaceholder: string;
    depsLabel: string;
    specLabel: string;
    createSubmit: string;
    saveSubmit: string;
    convertAria: string;
    convertHeadingPrefix: string;
    convertHeadingSuffix: string;
    parentLabel: string;
    markReadyPrefix: string;
    markReadyStatus: string;
    markReadySuffix: string;
    convertSubmit: string;
    defaultSpecTemplate: string;
  };
  proposals: {
    trayAria: string;
    trayTitle: string;
    closeTrayAria: string;
    traySubtitle: string;
    fromPrefix: string;
    suggestedRole: string;
    approve: string;
    convert: string;
    reject: string;
    viewSpec: string;
    emptyTitle: string;
    emptyHintBefore: string;
    emptyHintAfter: string;
  };
  errors: {
    operationFailed: string;
    openBoardFailed: string;
    boardWithoutProject: string;
  };
  errorCodes: Record<KnownBackendErrorCode, string>;
  dor: {
    sectionsMissingPrefix: string;
    doneWhenMissing: string;
    acceptanceIdsMissing: string;
    acceptanceIdsDuplicatePrefix: string;
    sizeTooBigPrefix: string;
    sizeTooBigSuffix: string;
    depsPendingPrefix: string;
    roleInvalidPrefix: string;
    roleInvalidSuffix: string;
    bugRegressionMissing: string;
    missingSuffix: string;
  };
  transitionReasons: {
    alreadyInStatusPrefix: string;
    notAllowedByRolePrefix: string;
    allowedRolesPrefix: string;
    workerOwnTicketPrefix: string;
    workerNotAssignedSuffix: string;
    sizeNotAllowedPrefix: string;
    allowedSizesPrefix: string;
    pendingDepsPrefix: string;
    missingDepSuffix: string;
    definitionOfReadyPrefix: string;
  };
  noLoomwork: {
    noProject: string;
    body: string;
    commandLabel: string;
    copy: string;
    copied: string;
    otherBoardsHeading: string;
    /** `{name}` is replaced with the project name. */
    openBoardAria: string;
  };
}
