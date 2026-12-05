// Spike only (risk check 4): returns one fixed rule so the rovo:mcp tool can be
// called end to end. Replaced by the Forge SQL query once rule storage lands.
export const getRules = async () => ({
  rule: 'Every new database migration must be reversible.',
  why: 'A one-way migration blocked the rollback during a past incident.',
  sources: ['Spike test rule'],
  owner: 'Preflight spike',
  check: 'Files matching migrations/** must contain "down"',
});
