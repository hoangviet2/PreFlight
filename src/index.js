import { Queue } from '@forge/events';
import { runMigrations } from './db/migrations';

const jobs = new Queue({ key: 'preflight-jobs' });

// Lifecycle trigger (install/upgrade): queue migrations so they run in the longer-lived consumer.
export const onLifecycle = async () => {
  await jobs.push({ body: { type: 'migrate' } });
};

export const jobsHandler = async (event) => {
  if (event.body?.type === 'migrate') await runMigrations();
};

export { getRules } from './actions/getRules.js';
export { rulesWebtrigger } from './bridge/webtrigger.js';
export { listLessonSources, readLessonSource, createDraftRule, explainRule } from './actions/lessons.js';
export { trustDecay } from './triggers/trustDecay.js';
