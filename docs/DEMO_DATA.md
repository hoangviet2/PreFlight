# DEMO_DATA.md — Seeder content

The seeder (admin page → "Load demo data") creates this content through **real APIs** so judges see real behaviour on an empty site. Everything it creates is tagged (label `preflight-demo`, `is_demo = true`) so "Remove demo data" can clean up. All names and events are fictional.

Company: **Acme Pay** (fictional). Jira project **PAY**. Confluence space **ENG**. Bitbucket repo **payments-service**.

If the PAY project or ENG space doesn't exist, the seeder should offer to create them or let the admin pick existing ones.

---

## 1. Jira issues

| Key (expected) | Type | Summary | Status | Labels |
|---|---|---|---|---|
| PAY-219 | Bug (or Incident if JSM) | INC-219: Customers charged twice after payment retry | Done | incident, preflight-demo |
| PAY-288 | Task | Revert: Remove timeout from payment provider calls | Done | revert, preflight-demo |
| PAY-401 | Bug | Refund amounts off by 100x for JPY | Reopened | reopened, preflight-demo |
| PAY-231 | Bug (or Incident) | INC-231: Checkout webhook processed twice | Done | incident, preflight-demo |

Description for PAY-219:
> On Oct 14, 2026, 1,284 customers were charged twice. A change to `payments/retry.ts` rebuilt the HTTP request on retry and dropped the `Idempotency-Key` header, so the provider treated retries as new payments. Fixed by restoring the header. See postmortem "Double charge, Oct 2026" and Slack #inc-219.

---

## 2. Confluence postmortems (space `ENG`, or the first writable space; labels `postmortem` + `preflight-demo`)

### Page: "Postmortem — Double charge, Oct 2026"
**Summary:** A retry refactor removed the Idempotency-Key header. 1,284 customers were charged twice for 47 minutes.
**Timeline:** 14:02 deploy · 14:09 first support ticket · 14:31 incident declared · 14:49 rollback.
**Root cause:** `payments/retry.ts` created a new request object on each retry without copying the `Idempotency-Key` header.
**Lessons learned:**
- Every retry of a payment call must reuse the original Idempotency-Key.
- Changes to retry logic need review by the payments owner (Carlos).
**Action items:** add a test for idempotency on retries · add owner review for `payments/**/retry*`.

### Page: "Postmortem — Provider timeouts, Sep 2026"
**Summary:** Calls to the payment provider had no timeout; a provider slowdown exhausted the worker pool.
**Lessons learned:**
- All calls to the payment provider must set a timeout (10 s max).
**Action items:** lint for `providerClient.request(` without `timeout`.

### Page: "Postmortem — JPY refunds, Nov 2026"
**Summary:** Refund amounts for JPY were multiplied by 100 because the code assumed every currency has 2 decimal places.
**Lessons learned:**
- Never hardcode `* 100` / `/ 100` for currency conversion; use `toMinorUnits(amount, currency)`.

---

## 3. Expected draft rules (what a good agent run should produce)

Use these to test the agent prompt (RISK_CHECKS step 6) and as fallback seed rules.

```yaml
- code: PF-7
  title: Retries must reuse the idempotency key
  why: INC-219 / PAY-219 — retries without the key charged 1,284 customers twice.
  paths: ["payments/**/retry*.ts"]
  must_contain: ["Idempotency-Key"]
  action: block
  owner: Carlos
  sources: [PAY-219, "Postmortem — Double charge, Oct 2026", "#inc-219"]

- code: PF-3
  title: Payment provider calls need a timeout
  why: Sep 2026 provider slowdown exhausted the worker pool (PAY-288 revert).
  paths: ["payments/**/*.ts"]
  must_not_contain: ["providerClient\\.request\\((?![^)]*timeout)"]
  action: warn
  sources: [PAY-288, "Postmortem — Provider timeouts, Sep 2026"]

- code: PF-11
  title: Use toMinorUnits for currency amounts
  why: PAY-401 — JPY refunds were 100x too large.
  paths: ["payments/**/*.ts", "refunds/**/*.ts"]
  must_not_contain: ["\\*\\s*100\\b", "/\\s*100\\b"]
  action: warn
  sources: [PAY-401, "Postmortem — JPY refunds, Nov 2026"]
```

(The PF-3 regex is deliberately simple for the demo; a real team would refine it.)

---

## 4. Sample repo: `payments-service`

Push these files to the Bitbucket repo before recording. The seeder cannot create the repo; the README tells judges how to fork/import it (VERIFY whether we can provide a public repo to import).

`payments/retry.ts` (good version on `main`):
```ts
import { providerClient } from "./providerClient";

export async function chargeWithRetry(req: ChargeRequest, maxAttempts = 3) {
  const idempotencyKey = req.idempotencyKey;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await providerClient.request("/charges", {
        method: "POST",
        timeout: 10_000,
        headers: { "Idempotency-Key": idempotencyKey },
        body: req.body,
      });
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      await sleep(200 * attempt);
    }
  }
}

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }
```

`payments/providerClient.ts`:
```ts
export const providerClient = {
  async request(path: string, opts: { method: string; timeout?: number; headers?: Record<string,string>; body?: unknown }) {
    // stub for demo
    return { ok: true, path, opts };
  },
};
```

`refunds/convert.ts`:
```ts
export function toMinorUnits(amount: number, currency: string) {
  const decimals = ["JPY", "KRW"].includes(currency) ? 0 : 2;
  return Math.round(amount * 10 ** decimals);
}
```

### Demo branches
- `feature/simplify-retry` (Dan's risky PR): rewrites the loop and **drops** the `Idempotency-Key` header → PF-7 FAIL (block).
- `feature/backoff` (Maya + Claude Code): adds exponential backoff and **keeps** the header → PF-7 PASS.
- `feature/refund-fix`: adds `amount * 100` in `refunds/` → PF-11 WARN.

---

## 5. Slack (manual, for the video only)

Channel `#inc-219-double-charge` with a short thread (fictional):
- "Seeing duplicate charges in support queue"
- "Retry refactor went out at 14:02 — new request on each retry, no idempotency header"
- "Rolling back. Lesson: retries MUST reuse the idempotency key. Let's make sure this never happens again."

Channel `#inc-231-webhooks` thread for the "make this a rule" moment:
- "Webhook handler processed the same event twice"
- "We don't check event id before processing. Lesson: always dedupe webhooks by event id."
