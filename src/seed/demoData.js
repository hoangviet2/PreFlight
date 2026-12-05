// Demo content from docs/DEMO_DATA.md §1 (Jira issues) and §3 (draft rules). Fictional.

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
