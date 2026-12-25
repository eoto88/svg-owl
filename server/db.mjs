import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname } from 'node:path';
import { DB_FILE } from './config.mjs';
import { isKnownTag, resolveTag, tagWords, usefulWords } from './words.mjs';

/** Estimated features that the user can correct. */
export const CORRECTABLE = ['silhouette', 'line_art', 'one_piece', 'layered'];

export function openDatabase(file = DB_FILE) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 10000;
    PRAGMA foreign_keys = ON;
    -- A drawing is a content (SHA-256): its tags follow it when it is renamed or moved.
    CREATE TABLE IF NOT EXISTS drawings (
      hash TEXT PRIMARY KEY,
      features TEXT,              -- JSON: computed features
      corrections TEXT NOT NULL DEFAULT '{}', -- JSON: the user's choices, which win
      silhouette INTEGER, line_art INTEGER, one_piece INTEGER, layered INTEGER,
      colors INTEGER, complexity TEXT, error TEXT,
      favorite INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      vector BLOB
    );
    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY,
      path TEXT NOT NULL UNIQUE,  -- relative to the folder of drawings
      hash TEXT REFERENCES drawings(hash),
      size INTEGER NOT NULL, modified REAL NOT NULL,
      companions TEXT NOT NULL DEFAULT '[]',
      series TEXT,                -- layers of one drawing, in separate files
      main INTEGER NOT NULL DEFAULT 1, -- file that stands for the series in the gallery
      error TEXT
    );
    CREATE INDEX IF NOT EXISTS files_hash ON files(hash);
    CREATE INDEX IF NOT EXISTS files_series ON files(series);
    CREATE TABLE IF NOT EXISTS drawing_tags (
      hash TEXT NOT NULL REFERENCES drawings(hash) ON DELETE CASCADE,
      tag TEXT NOT NULL,          -- id from vocabulary.json, or the user's own tag
      source TEXT NOT NULL CHECK (source IN ('folder', 'name', 'clip', 'manual')),
      state TEXT NOT NULL CHECK (state IN ('accepted', 'suggested', 'rejected')),
      score REAL,
      PRIMARY KEY (hash, tag)
    );
    CREATE INDEX IF NOT EXISTS drawing_tags_tag ON drawing_tags(tag, state);
    -- Entered by the user. An empty text means unknown.
    CREATE TABLE IF NOT EXISTS origins (
      hash TEXT PRIMARY KEY REFERENCES drawings(hash) ON DELETE CASCADE,
      author TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',     -- web address, or any text
      license TEXT NOT NULL DEFAULT '',    -- id from licenses.json, or any text
      commercial TEXT NOT NULL DEFAULT '' CHECK (commercial IN ('', 'yes', 'conditions', 'no')),
      credit TEXT NOT NULL DEFAULT ''      -- exact words that the author asks for
    );
    CREATE TABLE IF NOT EXISTS collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      note TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS collection_drawings (
      collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      hash TEXT NOT NULL REFERENCES drawings(hash) ON DELETE CASCADE,
      PRIMARY KEY (collection_id, hash)
    );
    CREATE INDEX IF NOT EXISTS collection_drawings_hash ON collection_drawings(hash);
    CREATE TABLE IF NOT EXISTS license_texts (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(
      hash UNINDEXED, tags, custom, names, note, tokenize = 'unicode61 remove_diacritics 2'
    );
  `);
  return db;
}

const statements = new WeakMap();
/** Prepared statement, kept in memory. */
export function sql(db, text) {
  let cache = statements.get(db);
  if (!cache) statements.set(db, (cache = new Map()));
  let s = cache.get(text);
  if (!s) cache.set(text, (s = db.prepare(text)));
  return s;
}

export function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Displayed and filtered values: computed ones, then the user's corrections. */
export function applyCorrections(db, hash) {
  const d = sql(db, 'SELECT features, corrections FROM drawings WHERE hash = ?').get(hash);
  const v = { ...JSON.parse(d.features ?? '{}'), ...JSON.parse(d.corrections) };
  const inSeries = sql(db, 'SELECT 1 FROM files WHERE hash = ? AND series IS NOT NULL LIMIT 1').get(
    hash,
  );
  const layered = v.layered ?? (v.layers >= 2 || !!inSeries);
  const bit = (x) => (x === undefined ? null : Number(!!x));
  sql(
    db,
    `UPDATE drawings SET silhouette = ?, line_art = ?, one_piece = ?, layered = ?, colors = ?, complexity = ?
     WHERE hash = ?`,
  ).run(
    bit(v.silhouette),
    bit(v.line_art),
    bit(v.one_piece),
    Number(layered),
    v.colors ?? null,
    v.complexity ?? null,
    hash,
  );
}

/** Rebuilds the full-text row of a drawing. */
export function updateSearch(db, hash) {
  const tags = sql(db, "SELECT tag FROM drawing_tags WHERE hash = ? AND state = 'accepted'")
    .all(hash)
    .map((t) => t.tag);
  const paths = sql(db, 'SELECT path FROM files WHERE hash = ?').all(hash);
  const note = sql(db, 'SELECT note FROM drawings WHERE hash = ?').get(hash)?.note ?? '';
  sql(db, 'DELETE FROM search WHERE hash = ?').run(hash);
  if (!paths.length) return;
  const names = paths.map((p) => p.path.replace(/\.svg$/i, ''));
  // The exact name too, to find "1541890081".
  const raw = names.map((n) => n.split('/').at(-1));
  const text = (words) => words.join(' ').replace(/[œŒ]/g, 'oe');
  sql(db, 'INSERT INTO search (hash, tags, custom, names, note) VALUES (?, ?, ?, ?, ?)').run(
    hash,
    text(tags.flatMap(tagWords)),
    text(tags.filter((t) => !isKnownTag(t))),
    text([...names.flatMap(usefulWords), ...raw]),
    text([note]),
  );
}

export function changeTags(db, hash, { add = [], remove = [] }) {
  for (const tag of add.map(resolveTag))
    sql(
      db,
      `INSERT INTO drawing_tags (hash, tag, source, state) VALUES (?, ?, 'manual', 'accepted')
       ON CONFLICT (hash, tag) DO UPDATE SET source = 'manual', state = 'accepted'`,
    ).run(hash, tag);
  for (const tag of remove.map(resolveTag))
    // The refusal is kept: the next indexing will not bring this tag back.
    sql(
      db,
      `INSERT INTO drawing_tags (hash, tag, source, state) VALUES (?, ?, 'manual', 'rejected')
       ON CONFLICT (hash, tag) DO UPDATE SET state = 'rejected'`,
    ).run(hash, tag);
  updateSearch(db, hash);
}
