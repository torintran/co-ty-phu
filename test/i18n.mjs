// Locale consistency check (no browser): every language has every key of the default language, the same
// {placeholders}, the same value shape (text vs list), and every key used in code exists.
// Run: npm run test:i18n   (add --unused to also list keys no code refers to)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCALES } from '../src/i18n/locales/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [base, ...others] = LOCALES;
const problems = [];
const ph = (v) => [...new Set((Array.isArray(v) ? v.join(' ') : v).match(/\{\w+\}/g) || [])].sort().join(',');

for (const loc of others) {
  const code = loc._meta.code;
  for (const [k, v] of Object.entries(base)) {
    if (k === '_meta') continue;
    if (!(k in loc)) { problems.push(`${code}: missing ${k}`); continue; }
    if (Array.isArray(v) !== Array.isArray(loc[k])) problems.push(`${code}: ${k} should be ${Array.isArray(v) ? 'a list' : 'text'}`);
    else if (ph(v) !== ph(loc[k])) problems.push(`${code}: ${k} placeholders ${ph(loc[k]) || '-'} ≠ ${ph(v) || '-'}`);
  }
  for (const k of Object.keys(loc)) if (!(k in base)) problems.push(`${code}: extra key ${k} (not in ${base._meta.code})`);
  for (const f of ['code', 'name', 'flag', 'localeTag']) if (!loc._meta?.[f]) problems.push(`${code}: _meta.${f} missing`);
}

// keys referenced from code: tr('x'), trList('x'), bi('x'), biDesc('x'), data-i18n="x", nameKey: 'x', 'token.x'
const used = new Set();
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const files = [...walk(path.join(root, 'src')), ...walk(path.join(root, 'server')), path.join(root, 'index.html')]
  .filter((f) => /\.(m?js|html)$/.test(f) && !f.includes(`${path.sep}locales${path.sep}`));
const re = /(?:\b(?:tr|trList|t|bi|biDesc)\(\s*'(\w[\w.]*\w)'|data-i18n(?:-[a-z]+)?="([\w.]+)"|nameKey: '([\w.]+)'|'(token\.\w+)')/g;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(re)) {
    const k = m[1] || m[2] || m[3] || m[4];
    used.add(k);
    if (!(k in base)) problems.push(`${path.relative(root, f)}: key not in locales: ${k}`);
  }
  for (const m of src.matchAll(/'(\w[\w.]*\w)'/g)) if (m[1] in base) used.add(m[1]); // keys chosen at runtime, e.g. trList(up ? 'a' : 'b')
}
// keys built at runtime
for (const k of Object.keys(base)) if (/^(ai\.banter\.|app\.title|lang\.)/.test(k)) used.add(k);

if (process.argv.includes('--unused')) {
  const unused = Object.keys(base).filter((k) => k !== '_meta' && !used.has(k));
  console.log(`unused keys (${unused.length}):\n  ${unused.join('\n  ')}`);
}
if (problems.length) {
  console.error(`❌ ${problems.length} i18n problem(s):\n  ${problems.slice(0, 50).join('\n  ')}`);
  process.exit(1);
}
console.log(`✅ i18n: ${LOCALES.map((l) => l._meta.code).join(', ')} · ${Object.keys(base).length - 1} keys · ${[...used].filter((k) => k in base).length} referenced in code`);
