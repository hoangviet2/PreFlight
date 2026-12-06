import api, { route } from '@forge/api';

export const toCheck = (r) => ({ files: r.paths, must_contain: r.mustContain, must_not_contain: r.mustNotContain, action: r.action });

// Every resolver returns { error } instead of throwing, so the page never crashes.
export const safe = (fn) => async (req) => {
  try {
    return await fn(req);
  } catch (e) {
    console.error(e);
    return { error: 'Something went wrong. Try again.' };
  }
};

// Jira admins only, checked as the user before anything else.
export async function isJiraAdmin() {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!res.ok) return false;
  return (await res.json()).permissions?.ADMINISTER?.havePermission === true;
}

export const adminOnly = (fn, error) =>
  safe(async (req) => ((await isJiraAdmin()) ? fn(req) : { error, forbidden: true }));
