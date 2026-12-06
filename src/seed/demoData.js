// Demo content from docs/DEMO_DATA.md §1 (Jira issues), §2 (postmortems) and §3 (draft rules). Fictional.

export const DEMO_LABEL = 'preflight-demo';

export const DEMO_ISSUES = [
  {
    type: 'Bug',
    summary: 'INC-219: Customers charged twice after payment retry',
    labels: ['incident', DEMO_LABEL],
    description:
      'On Oct 14, 2026, 1,284 customers were charged twice. A change to payments/retry.ts rebuilt the HTTP request on retry and dropped the Idempotency-Key header, so the provider treated retries as new payments. Fixed by restoring the header. See postmortem "Double charge, Oct 2026" and Slack #inc-219.',
  },
  { type: 'Task', summary: 'Revert: Remove timeout from payment provider calls', labels: ['revert', DEMO_LABEL] },
  { type: 'Bug', summary: 'Refund amounts off by 100x for JPY', labels: ['reopened', DEMO_LABEL] },
  { type: 'Bug', summary: 'INC-231: Checkout webhook processed twice', labels: ['incident', DEMO_LABEL] },
];

// validateRule input shape.
export const DEMO_RULES = [
  {
    code: 'PF-7',
    title: 'Retries must reuse the idempotency key',
    why: 'INC-219 / PAY-219 — retries without the key charged 1,284 customers twice.',
    paths: ['payments/**/retry*.ts'],
    mustContain: ['Idempotency-Key'],
    action: 'block',
    sources: ['PAY-219', 'Postmortem — Double charge, Oct 2026', '#inc-219'],
  },
  {
    code: 'PF-3',
    title: 'Payment provider calls need a timeout',
    why: 'Sep 2026 provider slowdown exhausted the worker pool (PAY-288 revert).',
    paths: ['payments/**/*.ts'],
    mustNotContain: ['providerClient\\.request\\((?![^)]*timeout)'],
    action: 'warn',
    sources: ['PAY-288', 'Postmortem — Provider timeouts, Sep 2026'],
  },
  {
    code: 'PF-11',
    title: 'Use toMinorUnits for currency amounts',
    why: 'PAY-401 — JPY refunds were 100x too large.',
    paths: ['payments/**/*.ts', 'refunds/**/*.ts'],
    mustNotContain: ['\\*\\s*100\\b', '/\\s*100\\b'],
    action: 'warn',
    sources: ['PAY-401', 'Postmortem — JPY refunds, Nov 2026'],
  },
];

// docs/DEMO_DATA.md §2. `issue` is the index of the linked DEMO_ISSUES entry.
export const DEMO_POSTMORTEMS = [
  {
    title: 'Postmortem — Double charge, Oct 2026',
    issue: 0,
    body: [
      'Summary: A retry refactor removed the Idempotency-Key header. 1,284 customers were charged twice for 47 minutes.',
      'Timeline: 14:02 deploy · 14:09 first support ticket · 14:31 incident declared · 14:49 rollback.',
      'Root cause: payments/retry.ts created a new request object on each retry without copying the Idempotency-Key header.',
      'Lessons learned:',
      '- Every retry of a payment call must reuse the original Idempotency-Key.',
      '- Changes to retry logic need review by the payments owner (Carlos).',
      'Action items: add a test for idempotency on retries · add owner review for payments/**/retry*.',
    ],
  },
  {
    title: 'Postmortem — Provider timeouts, Sep 2026',
    issue: 1,
    body: [
      'Summary: Calls to the payment provider had no timeout; a provider slowdown exhausted the worker pool.',
      'Lessons learned:',
      '- All calls to the payment provider must set a timeout (10 s max).',
      'Action items: lint for providerClient.request( without timeout.',
    ],
  },
  {
    title: 'Postmortem — JPY refunds, Nov 2026',
    issue: 2,
    body: [
      'Summary: Refund amounts for JPY were multiplied by 100 because the code assumed every currency has 2 decimal places.',
      'Lessons learned:',
      '- Never hardcode * 100 / / 100 for currency conversion; use toMinorUnits(amount, currency).',
    ],
  },
];
