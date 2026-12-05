import { minimatch } from 'minimatch';
import { getRuleById, listRules } from '../db/rules.js';

function parseFiles(files) {
  if (typeof files !== 'string' || !files.trim()) return { error: 'files must be a non-empty, comma-separated list of paths.' };
  if (files.length > 4000) return { error: 'files must be at most 4000 characters.' };
  const paths = files.split(',').map((p) => p.trim()).filter(Boolean);
  if (!paths.length || paths.length > 100) return { error: 'files must list 1 to 100 paths.' };
  const bad = paths.find((p) => /^[/\\]/.test(p) || /^[a-zA-Z]:/.test(p) || p.split(/[/\\]/).includes('..'));
  if (bad) return { error: `"${bad}" must be a repo-relative path without "..".` };
  return { paths };
}

export const getRules = async (payload) => {
  const { paths, error } = parseFiles(payload?.files);
  if (error) return { error, rules: [] };
  try {
    const approved = await listRules({ status: 'approved' });
    // ponytail: N+1 getRuleById per approved rule; add a joined query if rule count grows.
    const full = await Promise.all(approved.map((r) => getRuleById(r.id)));
    const rules = [];
    for (const r of full) {
      if (!r) continue;
      const matchedFiles = paths.filter((p) => r.targets.some((t) => minimatch(p, t.pathGlob)));
      if (matchedFiles.length) {
        rules.push({ code: r.code, title: r.title, why: r.why, check: r.check, sources: r.sources, owner: r.ownerAccount, matchedFiles });
      }
    }
    return rules.length ? { rules } : { rules: [], message: 'No approved rules match these files.' };
  } catch (err) {
    console.error('getRules failed', err);
    return { error: 'Preflight rules are unavailable right now. Try again later.', rules: [] };
  }
};
