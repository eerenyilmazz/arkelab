// The key commits and branches use for a card: the Jira issue key for Jira cards, the board key otherwise.
export function cardKey(task) {
  if (task?.source === 'jira' && typeof task.remoteId === 'string' && task.remoteId.includes(':'))
    return task.remoteId.slice(task.remoteId.indexOf(':') + 1);
  return typeof task?.key === 'string' ? task.key : null;
}
