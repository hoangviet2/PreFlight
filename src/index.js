import { Queue } from '@forge/events';
import api, { route } from '@forge/api';
import { runMigrations } from './db/migrations';
import { addLessonSourceOnce } from './db/rules.js';
import { lessonFromIssueEvent } from './triggers/issueUpdated.js';

const jobs = new Queue({ key: 'preflight-jobs' });

// Lifecycle trigger (install/upgrade): queue migrations so they run in the longer-lived consumer.
export const onLifecycle = async () => {
  await jobs.push({ body: { type: 'migrate' } });
};

export const onIssueUpdated = async (event) => {
  const lesson = lessonFromIssueEvent(event);
  if (lesson) await jobs.push({ body: { type: 'lesson', ...lesson } });
};

const DRAFT_COMMENT = 'Preflight: this looks like a lesson. Draft a rule?';

export const jobsHandler = async (event) => {
  const body = event.body;
  if (body?.type === 'migrate') await runMigrations();
  if (body?.type === 'lesson' && (await addLessonSourceOnce(body))) {
    try {
      const res = await api.asApp().requestJira(route`/rest/api/3/issue/${body.sourceRef}/comment`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: DRAFT_COMMENT }] }] },
        }),
      });
      if (!res.ok) console.error(`Draft comment on ${body.sourceRef} failed: ${res.status}`);
    } catch (err) {
      console.error(`Draft comment on ${body.sourceRef} failed`, err);
    }
  }
};

export { getRules } from './actions/getRules.js';
export { rulesWebtrigger } from './bridge/webtrigger.js';
export { listLessonSources, readLessonSource, createDraftRule, explainRule, proposeRule, reportNearMiss } from './actions/lessons.js';
export { trustDecay } from './triggers/trustDecay.js';
export { onConnectionChange as onGraphConnectionChange } from './graph/publish.js';
