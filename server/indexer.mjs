// Incremental indexing of the folder of drawings (read only).
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { extname, join } from 'node:path';
import { LOCAL_VOCABULARY, SVG_DIR, thumbnailPath } from './config.mjs';
import { applyCorrections, openDatabase, sql, transaction, updateSearch } from './db.mjs';
import { findSeries } from './series.mjs';
import { tagsFromText } from './words.mjs';

const COMPANIONS = new Set(['.dxf', '.ai', '.eps', '.pdf', '.lbrn', '.lbrn2']);
/** "License free.txt", "ReadMe - Terms of use.txt", but not "license plate.pdf". */
const LICENSE_TEXT = /\b(?:licen[cs]es?(?![ _-]*plate)|read ?me|terms)\b.*\.(?:txt|md|rtf|pdf)$/i;
const TIMEOUT = 60_000;

/** Changes when the vocabulary, the rules or the companion files change: tags and series to redo. */
function signature(companions, licenses) {
  const h = createHash('sha256').update(
    JSON.stringify([[...companions].sort(), [...licenses].sort()]),
  );
  for (const f of ['vocabulary.json', 'words.mjs', 'series.mjs', 'db.mjs'])
    h.update(readFileSync(join(import.meta.dirname, f)));
  if (existsSync(LOCAL_VOCABULARY)) h.update(readFileSync(LOCAL_VOCABULARY));
  return h.digest('hex');
}

const isMacCopy = (name) => name.startsWith('._') || name === '__MACOSX';

export async function scan(root) {
  const svgs = [];
  const companions = new Map(); // name without extension → files
  const licenses = [];
  let ignored = 0;
  async function visit(relative, hidden) {
    for (const e of await readdir(join(root, relative), { withFileTypes: true })) {
      const path = relative ? `${relative}/${e.name}` : e.name;
      const skip = hidden || isMacCopy(e.name);
      if (e.isDirectory()) await visit(path, skip);
      else if (e.isFile()) {
        const ext = extname(e.name).toLowerCase();
        // At the root, a text would seem to apply to the whole collection.
        if (!skip && relative && LICENSE_TEXT.test(e.name)) licenses.push(path);
        if (ext === '.svg') {
          if (skip) ignored++;
          else {
            const s = await stat(join(root, path));
            svgs.push({ path, size: s.size, modified: s.mtimeMs });
          }
        } else if (!skip && COMPANIONS.has(ext)) {
          const key = e.name.slice(0, -ext.length).toLowerCase();
          if (!companions.has(key)) companions.set(key, []);
          companions.get(key).push(path);
        }
      }
    }
  }
  await visit('', false);
  return { svgs, companions, licenses, ignored };
}

/** Same name, in the same folder or a neighboring one ("SVG/wolf.svg" and "DXF/wolf.dxf"). */
function companionsOf(path, companions) {
  const parts = path.split('/');
  const base = parts.pop().slice(0, -4).toLowerCase();
  const folder = parts.join('/');
  const parent = parts.slice(0, -1).join('/');
  return (companions.get(base) ?? []).filter((c) => {
    const d = c.split('/').slice(0, -1);
    return d.join('/') === folder || (parent && d.slice(0, -1).join('/') === parent);
  });
}

/** Pool of rendering processes; one that is too slow or crashed is replaced. */
function createPool(size) {
  const free = [];
  const waiting = [];
  const all = new Set();
  const create = () => {
    const p = fork(join(import.meta.dirname, 'render.mjs'), {
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    all.add(p);
    return p;
  };
  const release = (p) => (waiting.length ? waiting.shift()(p) : free.push(p));
  for (let i = 0; i < size; i++) free.push(create());
  return {
    async process(path) {
      const p = free.pop() ?? (await new Promise((ok) => waiting.push(ok)));
      return new Promise((ok) => {
        const finish = (result, dead) => {
          clearTimeout(timer);
          p.off('message', received);
          p.off('exit', exited);
          if (dead) {
            all.delete(p);
            p.kill('SIGKILL');
          }
          release(dead ? create() : p);
          ok(result);
        };
        const received = (m) => finish(m, false);
        const exited = () => finish({ error: 'render_crashed' }, true);
        const timer = setTimeout(() => finish({ error: 'render_timeout' }, true), TIMEOUT);
        p.on('message', received);
        p.on('exit', exited);
        p.send({ path });
      });
    },
    close: () => all.forEach((p) => p.kill()),
  };
}

const hasChoices = (db, hash) =>
  !!sql(
    db,
    `SELECT 1 FROM drawings WHERE hash = ? AND (favorite = 1 OR note <> '' OR corrections <> '{}'
       OR EXISTS (SELECT 1 FROM origins o WHERE o.hash = drawings.hash)
       OR EXISTS (SELECT 1 FROM collection_drawings c WHERE c.hash = drawings.hash)
       OR EXISTS (SELECT 1 FROM drawing_tags t WHERE t.hash = drawings.hash AND (t.source = 'manual' OR t.state = 'rejected')))`,
  ).get(hash);

/** File changed in place: the new version keeps the user's choices. */
function carryChoices(db, from, to) {
  if (!hasChoices(db, from) || hasChoices(db, to)) return;
  sql(
    db,
    `UPDATE drawings SET (favorite, note, corrections) =
       (SELECT favorite, note, corrections FROM drawings WHERE hash = ?) WHERE hash = ?`,
  ).run(from, to);
  sql(
    db,
    `INSERT OR REPLACE INTO drawing_tags (hash, tag, source, state, score)
     SELECT ?, tag, source, state, score FROM drawing_tags WHERE hash = ? AND (source = 'manual' OR state = 'rejected')`,
  ).run(to, from);
  sql(
    db,
    `INSERT INTO origins (hash, author, source, license, commercial, credit)
     SELECT ?, author, source, license, commercial, credit FROM origins WHERE hash = ?`,
  ).run(to, from);
  sql(
    db,
    `INSERT INTO collection_drawings (collection_id, hash)
     SELECT collection_id, ? FROM collection_drawings WHERE hash = ?`,
  ).run(to, from);
}

function save(db, f, r) {
  const before = sql(db, 'SELECT hash FROM files WHERE path = ?').get(f.path)?.hash;
  if (r.hash) {
    sql(
      db,
      `INSERT INTO drawings (hash, features, error) VALUES (?, ?, ?)
       ON CONFLICT (hash) DO UPDATE SET features = excluded.features, error = excluded.error`,
    ).run(r.hash, r.features ? JSON.stringify(r.features) : null, r.error ?? null);
    if (before && before !== r.hash) carryChoices(db, before, r.hash);
  }
  sql(
    db,
    `INSERT INTO files (path, hash, size, modified, error) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (path) DO UPDATE SET hash = excluded.hash, size = excluded.size,
       modified = excluded.modified, error = excluded.error`,
  ).run(f.path, r.hash ?? null, f.size, f.modified, r.error ?? null);
}

function automaticTags(db, hash, paths) {
  sql(
    db,
    "DELETE FROM drawing_tags WHERE hash = ? AND source IN ('folder', 'name') AND state = 'accepted'",
  ).run(hash);
  const put = (source, text) => {
    for (const tag of tagsFromText(text))
      sql(
        db,
        `INSERT INTO drawing_tags (hash, tag, source, state) VALUES (?, ?, ?, 'accepted')
         ON CONFLICT (hash, tag) DO UPDATE SET source = excluded.source, state = 'accepted'
           WHERE state = 'suggested'`,
      ).run(hash, tag, source);
  };
  for (const p of paths) {
    const i = p.lastIndexOf('/');
    put('name', p.slice(i + 1, -4));
    // Each folder is read separately: "Movies / Christmas" is not an expression.
    if (i > 0)
      p.slice(0, i)
        .split('/')
        .forEach((d) => put('folder', d));
  }
}

/** Ids stay the same between two indexings: an open page may still use them. */
function saveLicenseTexts(db, licenses) {
  const present = new Set(licenses);
  for (const { path } of db.prepare('SELECT path FROM license_texts').all())
    if (!present.has(path)) sql(db, 'DELETE FROM license_texts WHERE path = ?').run(path);
  for (const path of licenses)
    sql(db, 'INSERT OR IGNORE INTO license_texts (path) VALUES (?)').run(path);
}

function finalize(db, svgs, companions) {
  const series = findSeries(svgs.map((f) => f.path));
  for (const { path } of svgs)
    sql(db, 'UPDATE files SET companions = ?, series = ?, main = 1 WHERE path = ?').run(
      JSON.stringify(companionsOf(path, companions)),
      series.get(path) ?? null,
      path,
    );
  // The most complete drawing stands for the series.
  db.exec(`
    UPDATE files SET main = 0 WHERE series IS NOT NULL AND id NOT IN (
      SELECT id FROM (
        SELECT f.id, row_number() OVER (PARTITION BY f.series ORDER BY
          d.colors DESC, json_extract(d.features, '$.paths') DESC, f.path) AS place
        FROM files f LEFT JOIN drawings d ON d.hash = f.hash WHERE f.series IS NOT NULL
      ) WHERE place = 1)`);
  const byHash = new Map();
  for (const { hash, path } of db
    .prepare('SELECT hash, path FROM files WHERE hash IS NOT NULL')
    .all())
    byHash.set(hash, [...(byHash.get(hash) ?? []), path]);
  for (const [hash, paths] of byHash) {
    automaticTags(db, hash, paths);
    applyCorrections(db, hash);
    updateSearch(db, hash);
  }
}

/**
 * @param progress receives { done, total } during rendering
 * @returns summary: total, ignored, processed, errors, removed
 */
export async function index(db, { root = SVG_DIR, progress = () => {}, all = false } = {}) {
  if (!root) throw new Error('No folder of drawings is configured (SVG_DIR).');
  const { svgs, companions, licenses, ignored } = await scan(root);
  // Missing folder, disk not mounted…: above all, do not empty the index.
  if (!svgs.length) throw new Error(`No SVG found in ${root}: index left as it was.`);

  const known = new Map(
    db
      .prepare('SELECT * FROM files')
      .all()
      .map((f) => [f.path, f]),
  );
  const todo = svgs.filter((f) => {
    const k = known.get(f.path);
    return all || !k || k.size !== f.size || k.modified !== f.modified;
  });
  progress({ done: 0, total: todo.length });
  if (todo.length) {
    const pool = createPool(
      Math.min(todo.length, Math.max(2, Math.floor(availableParallelism() / 2))),
    );
    let done = 0;
    try {
      await Promise.all(
        todo.map(async (f) => {
          const r = await pool.process(join(root, f.path));
          transaction(db, () => save(db, f, r));
          progress({ done: ++done, total: todo.length });
        }),
      );
    } finally {
      pool.close();
    }
  }

  const present = new Set(svgs.map((f) => f.path));
  const gone = [...known.keys()].filter((p) => !present.has(p));
  const sig = signature(companions, licenses);
  const upToDate = sql(db, "SELECT value FROM meta WHERE key = 'signature'").get()?.value === sig;
  const nothingToDo = upToDate && !todo.length && !gone.length;
  const orphans = nothingToDo
    ? []
    : transaction(db, () => {
        for (const p of gone) sql(db, 'DELETE FROM files WHERE path = ?').run(p);
        finalize(db, svgs, companions);
        saveLicenseTexts(db, licenses);
        sql(db, "INSERT OR REPLACE INTO meta VALUES ('signature', ?)").run(sig);
        // A drawing that is gone but annotated is kept: it gets its tags back if it returns.
        const list = db
          .prepare(
            'SELECT hash FROM drawings WHERE hash NOT IN (SELECT hash FROM files WHERE hash IS NOT NULL)',
          )
          .all()
          .map((d) => d.hash);
        for (const h of list) sql(db, 'DELETE FROM search WHERE hash = ?').run(h);
        const useless = list.filter((h) => !hasChoices(db, h));
        for (const h of useless) sql(db, 'DELETE FROM drawings WHERE hash = ?').run(h);
        return useless;
      });
  await Promise.all(orphans.map((h) => rm(thumbnailPath(h), { force: true })));

  const errors = db.prepare('SELECT count(*) AS n FROM files WHERE error IS NOT NULL').get().n;
  return { total: svgs.length, ignored, processed: todo.length, errors, removed: gone.length };
}

if (import.meta.main) {
  // Started by the server (fork): progress and summary as messages; otherwise, on screen.
  const start = Date.now();
  const say = (m) => (process.send ? process.send(m) : console.log(m));
  const summary = await index(openDatabase(), {
    all: process.argv.includes('--all'),
    progress: ({ done, total }) => {
      if (done % (process.send ? 25 : 500) === 0 || done === total) say({ done, total });
    },
  });
  say({ summary: { ...summary, seconds: Math.round((Date.now() - start) / 1000) } });
  if (process.send) process.disconnect();
}
