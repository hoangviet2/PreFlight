import { addRuleEventOnce, listRuleEvents, listRules, updateRule } from '../db/rules.js';
import { decayTrust } from '../checks/trust.js';

// Daily: each acknowledged event not yet marked by a trust_decay event lowers the rule's trust once.
export const trustDecay = async () => {
  for (const rule of await listRules({ status: 'approved' })) {
    try {
      const events = await listRuleEvents(rule.id);
      const counted = new Set(events.filter((e) => e.type === 'trust_decay').map((e) => e.ref));
      const fresh = events.filter((e) => e.type === 'acknowledged' && !counted.has(e.id));
      if (!fresh.length) continue;
      for (const e of fresh) {
        await addRuleEventOnce({ ruleId: rule.id, type: 'trust_decay', actorType: 'system', ref: e.id });
      }
      const { trust, stale } = decayTrust(rule.trust, fresh.length);
      await updateRule(rule.id, stale ? { trust, status: 'stale' } : { trust });
    } catch (err) {
      console.error(`trustDecay failed for rule ${rule.id}`, err);
    }
  }
};
