// Where a drawing comes from and what its license allows. Only the user fills this in:
// what is found in the files is shown as a hint, never saved by itself.
import { sql } from './db.mjs';
import LICENSES from './licenses.json' with { type: 'json' };
import { fold } from './words.mjs';

export { LICENSES };
const FIELDS = { author: 200, source: 1000, license: 200, commercial: 20, credit: 1000 };
const COMMERCIAL = ['', 'yes', 'conditions', 'no'];
const EMPTY = Object.fromEntries(Object.keys(FIELDS).map((f) => [f, '']));

/** Id of a known license typed in either language; any other text stays as it is. */
export function resolveLicense(text) {
  const typed = fold(text);
  const known = LICENSES.find((l) =>
    [l.id, ...Object.values(l.label)].some((name) => fold(name) === typed),
  );
  return known?.id ?? text;
}

/** Only the known fields that are present, as clean texts. Null when a value is not valid. */
export function cleanOrigin(body) {
  if (!body || typeof body !== 'object') return null;
  const origin = {};
  for (const [field, max] of Object.entries(FIELDS)) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== 'string') return null;
    origin[field] = body[field].trim().slice(0, max);
  }
  if (origin.license) origin.license = resolveLicense(origin.license);
  return COMMERCIAL.includes(origin.commercial ?? '') ? origin : null;
}

export const originOf = (db, hash) => ({
  ...EMPTY,
  ...sql(db, 'SELECT author, source, license, commercial, credit FROM origins WHERE hash = ?').get(
    hash,
  ),
});

/** The drawing and the other layers of its series. */
export const withLayers = (db, hash) => [
  hash,
  ...sql(
    db,
    `SELECT DISTINCT hash FROM files WHERE hash <> ?1 AND series IN
       (SELECT series FROM files WHERE hash = ?1 AND series IS NOT NULL)`,
  )
    .all(hash)
    .map((f) => f.hash),
];

/** Values that a batch may add without contradicting what is already known. */
function onlyMissing(before, change) {
  const added = Object.fromEntries(Object.entries(change).filter(([f]) => !before[f]));
  // The rights go with a license, and the credit with an author: do not mix two of them.
  if (before.license && before.license !== change.license) delete added.commercial;
  if (before.author && before.author !== change.author) delete added.credit;
  return added;
}

/** @param fill keeps the values that are already there */
export function changeOrigin(db, hash, change, { fill = false } = {}) {
  for (const h of withLayers(db, hash)) {
    const before = originOf(db, h);
    const o = { ...before, ...(fill ? onlyMissing(before, change) : change) };
    if (Object.values(o).some(Boolean))
      sql(
        db,
        `INSERT OR REPLACE INTO origins (hash, author, source, license, commercial, credit)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(h, o.author, o.source, o.license, o.commercial, o.credit);
    else sql(db, 'DELETE FROM origins WHERE hash = ?').run(h);
  }
}

/** License texts delivered in the folder of a file, or in a folder above it. */
export function licenseTexts(db, paths) {
  return sql(db, 'SELECT id, path FROM license_texts ORDER BY path')
    .all()
    .filter((t) => {
      const folder = t.path.slice(0, t.path.lastIndexOf('/') + 1);
      return paths.some((p) => p.startsWith(folder));
    });
}
