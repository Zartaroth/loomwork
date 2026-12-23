export {
  buildDesiredEpicIssueSnapshot,
  formatEpicIssueBody,
  formatEpicIssueTitle,
  formatEpicOptionName,
  getExpectedEpicIssueState,
  indexIssuesByEpicId,
  type DesiredEpicIssueSnapshot,
} from './epic-mapping.ts';
export { reconcileTicketSubIssues, syncEpicIssues, type EpicSyncSummary } from './epic-sync.ts';
