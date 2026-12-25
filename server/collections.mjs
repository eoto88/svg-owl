// Collections: drawings grouped by project. The folders of drawings are not involved.
import { sql } from './db.mjs';
import { originOf, withLayers } from './origins.mjs';

/** Every collection, with its size and what to check before selling. A series counts as one drawing. */
export const listCollections = (db) =>
  sql(
    db,
    `SELECT c.id, c.name, c.note, count(x.hash) AS n,
            count(CASE WHEN x.hash IS NOT NULL AND x.commercial = '' THEN 1 END) AS unknown,
            count(CASE WHEN x.commercial = 'no' THEN 1 END) AS forbidden
     FROM collections c LEFT JOIN (
       SELECT cd.collection_id, cd.hash, coalesce(o.commercial, '') AS commercial
       FROM collection_drawings cd LEFT JOIN origins o ON o.hash = cd.hash
       WHERE EXISTS (SELECT 1 FROM files f WHERE f.hash = cd.hash AND f.main = 1)
     ) x ON x.collection_id = c.id
     GROUP BY c.id ORDER BY c.name COLLATE NOCASE`,
  ).all();

export const collectionsOf = (db, hash) =>
  sql(db, 'SELECT collection_id AS id FROM collection_drawings WHERE hash = ?')
    .all(hash)
    .map((c) => c.id);

/** Series are added and removed as a whole. */
export function changeCollection(db, id, { add = [], remove = [] }) {
  for (const hash of add.flatMap((h) => withLayers(db, h)))
    sql(db, 'INSERT OR IGNORE INTO collection_drawings (collection_id, hash) VALUES (?, ?)').run(
      id,
      hash,
    );
  for (const hash of remove.flatMap((h) => withLayers(db, h)))
    sql(db, 'DELETE FROM collection_drawings WHERE collection_id = ? AND hash = ?').run(id, hash);
}

/** What is known of the origin of each drawing, to write the credits. */
export const creditsOf = (db, id) =>
  sql(
    db,
    `SELECT cd.hash, min(f.path) AS path FROM collection_drawings cd JOIN files f ON f.hash = cd.hash
     WHERE cd.collection_id = ? AND f.main = 1 GROUP BY cd.hash ORDER BY path COLLATE NOCASE`,
  )
    .all(id)
    .map(({ hash, path }) => ({
      name: path.split('/').at(-1).slice(0, -4),
      ...originOf(db, hash),
    }));
