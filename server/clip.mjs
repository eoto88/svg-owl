// CLIP: search by description, similar drawings, suggested tags.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { CLIP_MODEL, CLIP_PYTHON, CLIP_WORKER, thumbnailPath } from './config.mjs';
import { sql, transaction } from './db.mjs';
import { VISIBLE_TAGS } from './words.mjs';

const BATCH = 32;
const TAG_THRESHOLD = 0.5; // below this probability, the tag is not suggested
const IDLE = 15 * 60_000; // without requests, the model is removed from memory

const floats = (b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
/** Direction halfway between unit vectors. */
function average(vectors) {
  if (vectors.length === 1) return vectors[0];
  const sum = vectors[0].map((_, i) => vectors.reduce((s, v) => s + v[i], 0));
  const norm = Math.sqrt(dot(sum, sum)) || 1;
  return sum.map((x) => x / norm);
}

export function createClip(db) {
  const vectors = new Map();
  const rows = db.prepare('SELECT hash, vector FROM drawings WHERE vector IS NOT NULL');
  for (const { hash, vector } of rows.iterate()) vectors.set(hash, floats(vector));

  let worker = null;
  let lastId = 0;
  let timer;
  let busy = null;
  const waiting = new Map();
  const texts = new Map();
  const status = {
    installed: existsSync(CLIP_PYTHON),
    done: 0,
    total: 0,
    running: false,
    error: null,
  };

  function start() {
    const p = spawn(CLIP_PYTHON, [CLIP_WORKER], {
      stdio: ['pipe', 'pipe', 'inherit'],
      env: { ...process.env, HF_HOME: CLIP_MODEL, HF_HUB_OFFLINE: '1' },
    });
    worker = p;
    createInterface({ input: p.stdout }).on('line', (line) => {
      const r = JSON.parse(line);
      const w = waiting.get(r.id);
      waiting.delete(r.id);
      if (r.error) w?.reject(new Error(r.error));
      else w?.resolve(r.vectors.map((v) => v && floats(Buffer.from(v, 'base64'))));
    });
    p.stdin.on('error', () => {});
    const end = (err) => {
      if (worker !== p) return;
      worker = null;
      for (const w of waiting.values())
        w.reject(err instanceof Error ? err : new Error('CLIP stopped.'));
      waiting.clear();
    };
    p.on('error', end);
    p.on('exit', end);
  }

  const stop = () => worker?.kill();

  function ask(body) {
    if (!worker) start();
    clearTimeout(timer);
    timer = setTimeout(() => waiting.size || stop(), IDLE);
    timer.unref();
    const id = ++lastId;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      worker.stdin.write(JSON.stringify({ id, ...body }) + '\n');
    });
  }

  async function textVector(text) {
    const key = text.trim().toLowerCase();
    const known = texts.get(key);
    if (known) return known;
    const [v] = await ask({ type: 'texts', texts: [key] });
    if (texts.size > 500) texts.clear();
    texts.set(key, v);
    return v;
  }

  /** Tags suggested from the picture, all recomputed: it is fast, and the vocabulary may change. */
  async function suggest() {
    // Both languages, as in searches: some words are vague in one of them ("frame").
    const prompts = VISIBLE_TAGS.flatMap(({ label }) => [
      `a drawing of ${label.en.toLowerCase()}`,
      `un dessin de ${label.fr.toLowerCase()}`,
    ]);
    const key = JSON.stringify([TAG_THRESHOLD, prompts]);
    const done = sql(db, "SELECT value FROM meta WHERE key = 'suggestions'").get()?.value;
    if (done === key && !status.done) return;
    const promptVectors = await ask({ type: 'texts', texts: prompts });
    const tagVectors = VISIBLE_TAGS.map((_, i) => average(promptVectors.slice(2 * i, 2 * i + 2)));
    transaction(db, () => {
      db.exec("DELETE FROM drawing_tags WHERE source = 'clip' AND state = 'suggested'");
      for (const [hash, v] of vectors) {
        const s = tagVectors.map((t) => Math.exp(100 * dot(v, t)));
        const total = s.reduce((a, b) => a + b, 0);
        s.forEach((x, i) => {
          if (x / total >= TAG_THRESHOLD)
            // A tag that is already accepted or rejected is not suggested again.
            sql(
              db,
              `INSERT INTO drawing_tags (hash, tag, source, state, score)
               SELECT ?1, ?2, 'clip', 'suggested', ?3 WHERE EXISTS (SELECT 1 FROM drawings WHERE hash = ?1)
               ON CONFLICT DO NOTHING`,
            ).run(hash, VISIBLE_TAGS[i].id, x / total);
        });
      }
      sql(db, "INSERT OR REPLACE INTO meta VALUES ('suggestions', ?)").run(key);
    });
  }

  /** Vectors of the new thumbnails, then suggested tags. */
  async function complete() {
    if (!status.installed) return;
    const missing = db
      .prepare(
        "SELECT hash, json_extract(features, '$.background') AS background FROM drawings WHERE vector IS NULL AND error IS NULL",
      )
      .all();
    Object.assign(status, { running: true, done: 0, total: missing.length, error: null });
    try {
      for (let i = 0; i < missing.length; i += BATCH) {
        const batch = missing.slice(i, i + BATCH);
        const images = batch.map((d) => ({
          path: thumbnailPath(d.hash),
          background: d.background,
        }));
        const vs = await ask({ type: 'images', images });
        transaction(db, () =>
          batch.forEach(({ hash }, j) => {
            if (!vs[j]) return;
            sql(db, 'UPDATE drawings SET vector = ? WHERE hash = ?').run(
              new Uint8Array(vs[j].buffer),
              hash,
            );
            vectors.set(hash, vs[j]);
          }),
        );
        status.done += batch.length;
      }
      await suggest();
    } catch (err) {
      status.error = err.message;
      console.error('CLIP:', err.message);
    } finally {
      status.running = false;
    }
  }

  const rank = (v) =>
    [...vectors].map(([hash, w]) => ({ hash, score: dot(v, w) })).sort((a, b) => b.score - a.score);

  return {
    status,
    vectors,
    complete: () => (busy ??= complete().finally(() => (busy = null))),
    /** @param list texts with the same meaning, for example in two languages */
    search: async (list) => rank(average(await Promise.all(list.map(textVector)))),
    similar: (hash) =>
      vectors.has(hash) ? rank(vectors.get(hash)).filter((x) => x.hash !== hash) : [],
    stop,
  };
}
