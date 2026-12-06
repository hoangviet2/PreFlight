// Pure filter for avi:jira:updated:issue: a reopened Bug or a resolved Incident is a lesson.
export function lessonFromIssueEvent(event) {
  const issue = event?.issue;
  const type = issue?.fields?.issuetype?.name;
  const statusItems = (event?.changelog?.items ?? []).filter((i) => i.field === 'status');
  if (!issue?.key || !statusItems.length) return null;
  let sourceType = null;
  if (type === 'Bug' && statusItems.some((i) => String(i.toString).toLowerCase() === 'reopened')) {
    sourceType = 'reopened_bug';
  } else if (type === 'Incident' && issue.fields.status?.statusCategory?.key === 'done') {
    sourceType = 'incident';
  }
  if (!sourceType) return null;
  // issue.self is "<site>/rest/api/<v>/issue/<id>".
  const site = typeof issue.self === 'string' ? issue.self.split('/rest/')[0] : null;
  return { sourceType, sourceRef: issue.key, url: site ? `${site}/browse/${issue.key}` : null };
}
