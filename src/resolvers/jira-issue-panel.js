import ResolverModule from '@forge/resolver';
// "type": "module" makes Forge's bundler hand back the CJS exports object, not the class; vitest hands back the class.
const Resolver = ResolverModule.default ?? ResolverModule;
import { getRuleById, listDraftRulesForIssue } from '../db/rules.js';
import { approveRule, rejectRule, safe, updateCheck } from './shared.js';

const resolver = new Resolver();

resolver.define(
  'listDraftRules',
  safe(async ({ context }) => {
    const key = context?.extension?.issue?.key;
    if (!key) return { error: 'No issue found for this panel.' };
    const rows = await listDraftRulesForIssue(key);
    return { rules: await Promise.all(rows.map((r) => getRuleById(r.id))) };
  }),
);
resolver.define('updateCheck', updateCheck);
resolver.define('approveRule', approveRule);
resolver.define('rejectRule', rejectRule);

export const handler = resolver.getDefinitions();
