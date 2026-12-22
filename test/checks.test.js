import { test, expect, vi } from 'vitest';
import { evaluateRules } from '../src/checks/engine.js';

const PF7 = { code: 'PF-7', check: { files: ['payments/**/retry*.ts'], must_contain: ['Idempotency-Key'], action: 'block' } };
const PF3 = { code: 'PF-3', check: { files: ['payments/**/*.ts'], must_not_contain: ['providerClient\\.request\\((?![^)]*timeout)'], action: 'warn' } };
const PF11 = { code: 'PF-11', check: { files: ['payments/**/*.ts', 'refunds/**/*.ts'], must_not_contain: ['\\*\\s*100\\b', '/\\s*100\\b'], action: 'warn' } };

// The sample repo and its branches: https://bitbucket.org/preflightt/preflightdemo
const RETRY_MAIN = `import { providerClient } from "./providerClient";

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
`;
const RETRY_SIMPLIFIED = RETRY_MAIN.replace('        headers: { "Idempotency-Key": idempotencyKey },\n', '');
const RETRY_BACKOFF = RETRY_MAIN.replace('await sleep(200 * attempt);', 'await sleep(200 * 2 ** attempt);');
const CONVERT_FIX = `export function toMinorUnits(amount: number, currency: string) {
  const decimals = ["JPY", "KRW"].includes(currency) ? 0 : 2;
  return Math.round(amount * 10 ** decimals);
}

export function refundMinor(amount: number) {
  return amount * 100;
}
`;

const fetchFrom = (files) => vi.fn(async (p) => files[p]);

test('PF-7 on feature/simplify-retry fails with block and no line', async () => {
  const fetchFile = fetchFrom({ 'payments/retry.ts': RETRY_SIMPLIFIED });
  const { partial, results } = await evaluateRules([PF7], [{ path: 'payments/retry.ts', addedLines: [] }], fetchFile);
  expect(partial).toBe(false);
  expect(results).toEqual([expect.objectContaining({ code: 'PF-7', status: 'FAIL', severity: 'block', line: null, kind: 'must_contain' })]);
});

test('PF-7 on feature/backoff passes', async () => {
  const changed = [{ path: 'payments/retry.ts', addedLines: [{ line: 15, text: '      await sleep(200 * 2 ** attempt);' }] }];
  const { results } = await evaluateRules([PF7], changed, fetchFrom({ 'payments/retry.ts': RETRY_BACKOFF }));
  expect(results[0].status).toBe('PASS');
});

test('PF-11 on feature/refund-fix warns at the added line', async () => {
  const changed = [{ path: 'refunds/convert.ts', addedLines: [{ line: 6, text: 'export function refundMinor(amount: number) {' }, { line: 7, text: '  return amount * 100;' }] }];
  const fetchFile = fetchFrom({ 'refunds/convert.ts': CONVERT_FIX });
  const { results } = await evaluateRules([PF11], changed, fetchFile);
  expect(results.find((r) => r.pattern === '\\*\\s*100\\b')).toMatchObject({ status: 'WARN', line: 7, severity: 'warn' });
  expect(results.find((r) => r.pattern === '/\\s*100\\b').status).toBe('PASS');
  expect(fetchFile).not.toHaveBeenCalled();
});

test('PF-3 warns without timeout and passes with timeout', async () => {
  const bad = [{ path: 'payments/charge.ts', addedLines: [{ line: 3, text: 'providerClient.request("/x", { method: "POST" })' }] }];
  expect((await evaluateRules([PF3], bad, fetchFrom({}))).results[0]).toMatchObject({ status: 'WARN', line: 3 });
  const good = [{ path: 'payments/retry.ts', addedLines: [{ line: 7, text: '      return await providerClient.request("/charges", { method: "POST", timeout: 10_000 });' }] }];
  expect((await evaluateRules([PF3], good, fetchFrom({}))).results[0].status).toBe('PASS');
});

test('a rule matching no changed file is absent', async () => {
  const { results } = await evaluateRules([PF7, PF11], [{ path: 'refunds/convert.ts', addedLines: [] }], fetchFrom({}));
  expect(results.some((r) => r.code === 'PF-7')).toBe(false);
  expect(results.some((r) => r.code === 'PF-11')).toBe(true);
});

test('51 files gives partial and evaluates only 50', async () => {
  const changed = Array.from({ length: 51 }, (_, i) => ({ path: `refunds/f${i}.ts`, addedLines: [] }));
  const { partial, results } = await evaluateRules([PF11], changed, fetchFrom({}));
  expect(partial).toBe(true);
  expect(new Set(results.map((r) => r.file)).size).toBe(50);
  expect(results.some((r) => r.file === 'refunds/f50.ts')).toBe(false);
});

test('a file over 300 KB gives partial and is not fetched when size is known', async () => {
  const fetchFile = fetchFrom({});
  const { partial, results } = await evaluateRules([PF7], [{ path: 'payments/retry.ts', size: 300 * 1024 + 1, addedLines: [] }], fetchFile);
  expect(partial).toBe(true);
  expect(fetchFile).not.toHaveBeenCalled();
  expect(results.some((r) => r.status === 'PASS')).toBe(false);
  const big = await evaluateRules([PF7], [{ path: 'payments/retry.ts', addedLines: [] }], fetchFrom({ 'payments/retry.ts': 'Idempotency-Key'.padEnd(300 * 1024 + 1) }));
  expect(big).toEqual({ partial: true, results: [] });
});

test('fetchFile is called once per file, not per pattern', async () => {
  const rule = { code: 'X', check: { files: ['payments/**/*.ts'], must_contain: ['a', 'b'], action: 'warn' } };
  const fetchFile = fetchFrom({ 'payments/retry.ts': 'a' });
  const { results } = await evaluateRules([rule], [{ path: 'payments/retry.ts', addedLines: [] }], fetchFile);
  expect(fetchFile).toHaveBeenCalledTimes(1);
  expect(results.map((r) => r.status)).toEqual(['PASS', 'WARN']);
});

test('invalid pattern and fetch rejection give ERROR on that rule only', async () => {
  const badRe = { code: 'BAD', check: { files: ['refunds/**/*.ts'], must_not_contain: ['('], action: 'block' } };
  const changed = [
    { path: 'payments/retry.ts', addedLines: [] },
    { path: 'refunds/convert.ts', addedLines: [{ line: 7, text: '  return amount * 100;' }] },
  ];
  const fetchFile = vi.fn(async () => { throw new Error('boom'); });
  const { results } = await evaluateRules([PF7, badRe, PF11], changed, fetchFile);
  expect(results.find((r) => r.code === 'PF-7')).toMatchObject({ status: 'ERROR', reason: 'payments/retry.ts could not be checked: boom' });
  expect(results.find((r) => r.code === 'BAD')).toMatchObject({ status: 'ERROR', reason: 'refunds/convert.ts could not be checked: this rule has an invalid pattern' });
  expect(results.filter((r) => r.code === 'PF-11' && r.file === 'refunds/convert.ts').map((r) => r.status)).toEqual(['WARN', 'PASS']);
});

test.each([
  ['must_contain', 'Idempotency-Key', 'x', 'WARN', 'payments/retry.ts is missing "Idempotency-Key"'],
  ['must_contain', 'Idempotency-Key', 'Idempotency-Key', 'PASS', 'payments/retry.ts contains "Idempotency-Key"'],
  ['must_contain', 'a\\d', 'x', 'WARN', 'payments/retry.ts is missing code this rule requires'],
  ['must_contain', 'a\\d', 'a1', 'PASS', 'payments/retry.ts has the code this rule requires'],
  ['must_not_contain', 'console\\.log', 'console.log(1)', 'WARN', 'payments/retry.ts line 3 contains "console.log", which this rule doesn\'t allow'],
  ['must_not_contain', 'console.log', 'console.log(1)', 'WARN', "payments/retry.ts line 3 has code this rule doesn't allow"],
  ['must_not_contain', 'console\\.log', 'x', 'PASS', "payments/retry.ts has no code this rule doesn't allow"],
  ['must_not_contain', 'console.log', 'x', 'PASS', "payments/retry.ts has no code this rule doesn't allow"],
  ['must_contain', '(', 'x', 'ERROR', 'payments/retry.ts could not be checked: this rule has an invalid pattern'],
  ['must_not_contain', '(', 'x', 'ERROR', 'payments/retry.ts could not be checked: this rule has an invalid pattern'],
])('plain-English reason: %s %s on "%s" is %s', async (kind, pattern, text, status, reason) => {
  const rule = { code: 'X', check: { files: ['**/*.ts'], [kind]: [pattern], action: 'warn' } };
  const { results } = await evaluateRules([rule], [{ path: 'payments/retry.ts', addedLines: [{ line: 3, text }] }], async () => text);
  expect(results).toEqual([expect.objectContaining({ status, reason })]);
});
