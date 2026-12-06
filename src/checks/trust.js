export const STEP = 0.05;
export const STALE_BELOW = 0.3;

// Lowers trust by STEP per new acknowledged event, floored at 0.
export function decayTrust(trust, newEvents) {
  const next = Math.round(Math.max(0, trust - STEP * newEvents) * 100) / 100;
  return { trust: next, stale: next < STALE_BELOW };
}
