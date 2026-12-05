// Pure validation for draft rules. No Forge imports, no I/O.

const isBlank = (v) => typeof v !== 'string' || v.trim() === '';

function balancedGlob(glob) {
  const stack = [];
  for (const c of glob) {
    if (c === '[' || c === '{') stack.push(c);
    else if (c === ']' || c === '}') {
      if (stack.pop() !== (c === ']' ? '[' : '{')) return false;
    }
  }
  return stack.length === 0;
}

// Heuristic ReDoS guard: a group containing *, +, {n,} or {n,m} that is itself quantified.
function hasNestedQuantifier(p) {
  const groups = [false];
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '\\') {
      i++;
    } else if (c === '[') {
      for (i++; i < p.length && p[i] !== ']'; i++) if (p[i] === '\\') i++;
    } else if (c === '(') {
      groups.push(false);
    } else if (c === ')' && groups.length > 1) {
      const inner = groups.pop();
      const next = p[i + 1];
      if (inner && (next === '*' || next === '+' || next === '?' || next === '{')) return true;
      if (inner) groups[groups.length - 1] = true;
    } else if (c === '*' || c === '+' || (c === '{' && /^\{\d+,\d*\}/.test(p.slice(i)))) {
      groups[groups.length - 1] = true;
    }
  }
  return false;
}

function checkPatterns(field, list, errors) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) {
    errors.push({ field, message: `${field}: must be an array of patterns` });
    return [];
  }
  const out = list.map((p) => (typeof p === 'string' ? p.trim() : p));
  out.forEach((p, i) => {
    const f = `${field}[${i}]`;
    if (isBlank(p)) return errors.push({ field: f, message: `${f}: pattern is empty` });
    if (p.length > 200) return errors.push({ field: f, message: `${f}: pattern longer than 200 chars "${p}"` });
    try {
      new RegExp(p);
    } catch {
      return errors.push({ field: f, message: `${f}: invalid regex "${p}"` });
    }
    if (hasNestedQuantifier(p)) errors.push({ field: f, message: `${f}: pattern has nested quantifiers "${p}"` });
  });
  return out;
}

export function validateRule(draft = {}) {
  const { title, why, paths, mustContain, mustNotContain, action } = draft;
  const errors = [];

  if (isBlank(title)) errors.push({ field: 'title', message: 'title: required' });
  else if (title.trim().length > 200) errors.push({ field: 'title', message: 'title: longer than 200 chars' });

  if (isBlank(why)) errors.push({ field: 'why', message: 'why: required' });
  else if (why.trim().length > 5000) errors.push({ field: 'why', message: 'why: longer than 5000 chars' });

  if (!Array.isArray(paths) || paths.length === 0) {
    errors.push({ field: 'paths', message: 'paths: at least one glob is required' });
  } else {
    paths.forEach((g, i) => {
      const f = `paths[${i}]`;
      if (isBlank(g)) errors.push({ field: f, message: `${f}: glob is empty` });
      else if (g.trim().length > 300) errors.push({ field: f, message: `${f}: glob longer than 300 chars "${g}"` });
      else if (!balancedGlob(g)) errors.push({ field: f, message: `${f}: invalid glob "${g}"` });
    });
  }

  const must = checkPatterns('mustContain', mustContain, errors);
  const mustNot = checkPatterns('mustNotContain', mustNotContain, errors);

  if (action !== 'warn' && action !== 'block') errors.push({ field: 'action', message: 'action: must be "warn" or "block"' });

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    rule: {
      title: title.trim(),
      why: why.trim(),
      paths: paths.map((g) => g.trim()),
      mustContain: must,
      mustNotContain: mustNot,
      action,
    },
  };
}
