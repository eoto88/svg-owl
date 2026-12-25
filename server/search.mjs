// Filters and search of the gallery.
import { ftsMentions, ftsWords, parseQuery, pictureTexts } from './words.mjs';

const FLAGS = {
  silhouette: 'd.silhouette = 1',
  line_art: 'd.line_art = 1',
  one_piece: 'd.one_piece = 1',
  layered: 'd.layered = 1',
  favorite: 'd.favorite = 1',
  dxf: `f.companions LIKE '%.dxf"%'`,
  text: "json_extract(d.features, '$.text') = 1",
  bitmap: "json_extract(d.features, '$.bitmap') = 1",
  duplicates: '(SELECT count(*) FROM files x WHERE x.hash = d.hash) > 1',
  error: 'f.error IS NOT NULL',
  no_origin: 'o.hash IS NULL',
  untagged:
    "NOT EXISTS (SELECT 1 FROM drawing_tags t WHERE t.hash = d.hash AND t.state = 'accepted')",
  suggestions:
    "EXISTS (SELECT 1 FROM drawing_tags t WHERE t.hash = d.hash AND t.state = 'suggested')",
};
const COLORS = {
  one: 'd.colors = 1',
  few: 'd.colors BETWEEN 2 AND 4',
  many: 'd.colors >= 5',
};
const COMMERCIAL = new Set(['yes', 'conditions', 'no', 'unknown']);
const PICTURE_GAP = 0.05; // further than this from the best score, the link becomes doubtful
const MAX_PICTURES = 120;

/** Drawings that match every concept and word, best first. */
function searchWords(db, query) {
  let ranks = null; // hash → rank, lower is better
  const keep = (found) => {
    if (!ranks) ranks = found;
    else
      ranks = new Map(
        [...ranks].filter(([h]) => found.has(h)).map(([h, rank]) => [h, rank + found.get(h)]),
      );
  };
  const mentions = db.prepare('SELECT hash FROM search WHERE search MATCH ?');
  const tagged = db.prepare(
    "SELECT hash, source FROM drawing_tags WHERE tag = ? AND state = 'accepted'",
  );
  for (const concept of query.concepts.filter((c) => c.type === 'tag')) {
    const found = new Map(mentions.all(ftsMentions(concept)).map((m) => [m.hash, 1]));
    // Named or tagged by hand first, then drawings that are only in a folder of that name.
    for (const t of tagged.all(concept.key)) found.set(t.hash, t.source === 'folder' ? 1 : 0);
    keep(found);
  }
  const fts = ftsWords(query);
  if (fts) {
    const found = db
      .prepare('SELECT hash FROM search WHERE search MATCH ? ORDER BY bm25(search, 0, 5, 5, 3, 2)')
      .all(fts);
    keep(new Map(found.map((m, i) => [m.hash, i / found.length])));
  }
  return ranks ?? new Map();
}

/**
 * @param p URLSearchParams
 * @returns {Promise<{ total: number, ai: boolean, drawings: object[] }>}
 */
export async function search(db, clip, p) {
  const where = [];
  const values = [];
  for (const f of (p.get('f') ?? '').split(',')) if (Object.hasOwn(FLAGS, f)) where.push(FLAGS[f]);
  const colors = p.get('colors') ?? '';
  if (Object.hasOwn(COLORS, colors)) where.push(COLORS[colors]);
  if (p.get('complexity')) {
    where.push('d.complexity = ?');
    values.push(p.get('complexity'));
  }
  if (p.get('collection')) {
    where.push(
      'EXISTS (SELECT 1 FROM collection_drawings c WHERE c.hash = d.hash AND c.collection_id = ?)',
    );
    values.push(Number(p.get('collection')) || 0);
  }
  if (p.get('license')) {
    where.push('o.license = ?');
    values.push(p.get('license'));
  }
  if (COMMERCIAL.has(p.get('commercial'))) {
    where.push("coalesce(o.commercial, '') = ?");
    values.push(p.get('commercial') === 'unknown' ? '' : p.get('commercial'));
  }
  for (const tag of p.getAll('tag')) {
    where.push(
      "EXISTS (SELECT 1 FROM drawing_tags t WHERE t.hash = d.hash AND t.tag = ? AND t.state = 'accepted')",
    );
    values.push(tag);
  }
  if (p.get('folder')) {
    const d = `${p.get('folder')}/`;
    where.push('substr(f.path, 1, ?) = ?');
    values.push(d.length, d);
  }
  if (p.get('group') === '1') where.push('f.main = 1');

  const rows = db
    .prepare(
      `SELECT d.hash, min(f.path) AS path, json_extract(d.features, '$.background') AS background,
              d.favorite, f.series, d.error IS NOT NULL AS error
       FROM files f JOIN drawings d ON d.hash = f.hash LEFT JOIN origins o ON o.hash = d.hash
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       GROUP BY d.hash ORDER BY path COLLATE NOCASE`,
    )
    .all(...values);
  const layers = new Map(
    db
      .prepare('SELECT series, count(*) AS n FROM files WHERE series IS NOT NULL GROUP BY series')
      .all()
      .map((s) => [s.series, s.n]),
  );
  const card = (r, by) => ({
    hash: r.hash,
    name: r.path.split('/').at(-1).slice(0, -4),
    background: r.background ?? 'white',
    favorite: !!r.favorite,
    error: !!r.error,
    layers: layers.get(r.series) ?? 0,
    by,
  });

  const q = (p.get('q') ?? '').trim();
  if (!q) return { total: rows.length, ai: false, drawings: rows.map((r) => card(r, null)) };

  const query = parseQuery(q);
  const ranks = searchWords(db, query);
  // The sort is stable: with the same rank, drawings stay in path order.
  const drawings = rows
    .filter((r) => ranks.has(r.hash))
    .sort((a, b) => ranks.get(a.hash) - ranks.get(b.hash))
    .map((r) => card(r, 'words'));

  let ai = false;
  // Without any letters ("1541890081"), there is nothing to recognize in a picture.
  if (p.get('ai') === '1' && clip.vectors.size && /\p{L}{2}/u.test(q)) {
    ai = true;
    const byHash = new Map(rows.map((r) => [r.hash, r]));
    const already = new Set(drawings.map((d) => d.hash));
    const ranking = await clip.search(pictureTexts(q, query));
    const threshold = ranking[0].score - PICTURE_GAP;
    drawings.push(
      ...ranking
        .filter((c) => c.score >= threshold && byHash.has(c.hash) && !already.has(c.hash))
        .slice(0, MAX_PICTURES)
        .map((c) => card(byHash.get(c.hash), 'picture')),
    );
  }
  return { total: drawings.length, ai, drawings };
}
