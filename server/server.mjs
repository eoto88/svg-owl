// Local API + Angular application. Only listens on this computer (127.0.0.1).
// The folder of drawings is never modified: everything is written in data/.
import { fork, spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClip } from './clip.mjs';
import { changeCollection, collectionsOf, creditsOf, listCollections } from './collections.mjs';
import { BACKUP_STATUS, CONFIG_FILE, PORT, STATIC_DIR, SVG_DIR, thumbnailPath } from './config.mjs';
import {
  CORRECTABLE,
  applyCorrections,
  changeTags,
  openDatabase,
  sql,
  transaction,
  updateSearch,
} from './db.mjs';
import { LICENSES, changeOrigin, cleanOrigin, licenseTexts, originOf } from './origins.mjs';
import { search } from './search.mjs';
import { TAGS } from './words.mjs';

/** The interface translates the code (src/app/i18n); the message is for logs and other clients. */
class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'";
const HASH = /^[0-9a-f]{64}$/;
/** Files whose name contains a hash of their content ("main-NBF6OJWU.js") never change. */
const HASHED_NAME = /-[0-9A-Z]{8}\.\w+$/;

const launch = (command, args) =>
  new Promise((resolve, reject) => {
    const p = spawn(command, args, { detached: true, stdio: 'ignore' });
    p.on('error', () =>
      reject(new HttpError(500, 'launch_failed', `${command} could not be started.`)),
    );
    p.on('spawn', () => {
      p.unref();
      resolve(p);
    });
  });

/** Shows the file, selected, in the file manager; failing that, opens its folder. */
async function reveal(path) {
  const url = pathToFileURL(path).href.replaceAll("'", '%27');
  const code = await launch('gdbus', [
    ...['call', '--session', '--dest', 'org.freedesktop.FileManager1'],
    ...['--object-path', '/org/freedesktop/FileManager1'],
    ...['--method', 'org.freedesktop.FileManager1.ShowItems', `['${url}']`, ''],
  ]).then(
    (p) => new Promise((ok) => p.on('exit', ok)),
    () => 1,
  );
  if (code !== 0) await launch('xdg-open', [dirname(path)]);
}

const PROGRAMS = {
  inkscape: (path) => launch('inkscape', [path]),
  folder: reveal,
};
const openDocument = (path) => launch('xdg-open', [path]);

export function createServer({
  db,
  clip,
  root = SVG_DIR,
  port = PORT,
  programs = PROGRAMS,
  document = openDocument,
}) {
  const index = { running: false, done: 0, total: 0, summary: null, failed: false };
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = new Set([...hosts, 'localhost:4200', '127.0.0.1:4200'].map((h) => `http://${h}`));

  /** In a separate process: the interface stays responsive. */
  function startIndex() {
    if (index.running || !root) return;
    Object.assign(index, { running: true, done: 0, total: 0, failed: false });
    const p = fork(join(import.meta.dirname, 'indexer.mjs'), {
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    p.on('message', (m) => Object.assign(index, m));
    p.on('exit', (code) => {
      index.running = false;
      if (code) index.failed = true;
      else void clip.complete();
    });
  }

  /** Any other web page must not be able to drive this API. */
  function checkOrigin(req) {
    if (!hosts.has(req.headers.host)) throw new HttpError(403, 'forbidden', 'Host refused.');
    const { origin } = req.headers;
    if ((origin && !origins.has(origin)) || req.headers['sec-fetch-site'] === 'cross-site')
      throw new HttpError(403, 'forbidden', 'Origin refused.');
    if (req.method !== 'GET' && !req.headers['content-type']?.startsWith('application/json'))
      throw new HttpError(415, 'invalid_request', 'JSON expected.');
  }

  async function readBody(req) {
    let text = '';
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 1e6) throw new HttpError(413, 'invalid_request', 'Request too large.');
    }
    try {
      const v = JSON.parse(text || '{}');
      if (v && typeof v === 'object') return v;
    } catch {
      // same answer as for a value that is not an object
    }
    throw new HttpError(400, 'invalid_request', 'Invalid JSON.');
  }

  function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  function tagList(v) {
    if (v === undefined) return [];
    if (!Array.isArray(v)) throw new HttpError(400, 'invalid_request', 'List of tags expected.');
    return [...new Set(v.map((t) => String(t).trim().slice(0, 60)).filter(Boolean))];
  }

  function readOrigin(v) {
    const origin = cleanOrigin(v);
    if (!origin) throw new HttpError(400, 'invalid_request', 'Invalid origin.');
    return origin;
  }

  function checkDrawing(hash) {
    if (!HASH.test(hash ?? '') || !sql(db, 'SELECT 1 FROM drawings WHERE hash = ?').get(hash))
      throw new HttpError(404, 'drawing_not_found', 'Drawing not found.');
  }

  function details(hash) {
    checkDrawing(hash);
    const d = sql(db, 'SELECT * FROM drawings WHERE hash = ?').get(hash);
    const files = sql(
      db,
      'SELECT id, path, size, modified, companions, series FROM files WHERE hash = ? ORDER BY path',
    ).all(hash);
    const series = files.find((f) => f.series)?.series;
    return {
      hash,
      features: {
        ...JSON.parse(d.features ?? '{}'),
        ...Object.fromEntries(CORRECTABLE.map((c) => [c, !!d[c]])),
      },
      corrections: JSON.parse(d.corrections),
      error: d.error,
      favorite: !!d.favorite,
      note: d.note,
      origin: originOf(db, hash),
      collections: collectionsOf(db, hash),
      licenseTexts: licenseTexts(
        db,
        files.map((f) => f.path),
      ),
      tags: sql(
        db,
        "SELECT tag, source, state, score FROM drawing_tags WHERE hash = ? AND state <> 'rejected' ORDER BY state, tag",
      ).all(hash),
      files: files.map((f) => ({
        ...f,
        fullPath: join(root ?? '', f.path),
        companions: JSON.parse(f.companions),
      })),
      series: series
        ? sql(
            db,
            `SELECT f.id, f.hash, f.path, json_extract(d.features, '$.background') AS background FROM files f
             JOIN drawings d ON d.hash = f.hash WHERE f.series = ? ORDER BY f.path`,
          ).all(series)
        : [],
    };
  }

  function change(hash, body) {
    checkDrawing(hash);
    const tags = { add: tagList(body.tags?.add), remove: tagList(body.tags?.remove) };
    const origin = body.origin === undefined ? null : readOrigin(body.origin);
    transaction(db, () => {
      if (body.favorite !== undefined)
        sql(db, 'UPDATE drawings SET favorite = ? WHERE hash = ?').run(
          Number(!!body.favorite),
          hash,
        );
      if (body.note !== undefined)
        sql(db, 'UPDATE drawings SET note = ? WHERE hash = ?').run(
          String(body.note).slice(0, 5000),
          hash,
        );
      if (body.corrections) {
        const c = JSON.parse(
          sql(db, 'SELECT corrections FROM drawings WHERE hash = ?').get(hash).corrections,
        );
        for (const key of CORRECTABLE) {
          if (typeof body.corrections[key] === 'boolean') c[key] = body.corrections[key];
          else if (body.corrections[key] === null) delete c[key]; // back to the computed value
        }
        sql(db, 'UPDATE drawings SET corrections = ? WHERE hash = ?').run(JSON.stringify(c), hash);
        applyCorrections(db, hash);
      }
      if (origin) changeOrigin(db, hash, origin);
      changeTags(db, hash, tags);
      updateSearch(db, hash);
    });
    return details(hash);
  }

  function similar(hash) {
    checkDrawing(hash);
    const visible = sql(
      db,
      `SELECT json_extract(features, '$.background') AS background FROM drawings d WHERE hash = ?
       AND EXISTS (SELECT 1 FROM files f WHERE f.hash = d.hash AND f.main = 1)`,
    );
    const list = [];
    for (const s of clip.similar(hash)) {
      const d = visible.get(s.hash);
      if (d) list.push({ hash: s.hash, background: d.background });
      if (list.length === 18) break;
    }
    return list;
  }

  async function existing(relative) {
    const path = join(root, relative);
    if (!(await stat(path).catch(() => null)))
      throw new HttpError(404, 'file_gone', 'The file no longer exists: refresh the index.');
    return path;
  }

  async function openFile(hash, { program, file }) {
    checkDrawing(hash);
    // The client gives a number, never a path.
    const f = sql(db, 'SELECT path FROM files WHERE hash = ? AND id = ?').get(
      hash,
      Number(file) || 0,
    );
    if (!f || !root) throw new HttpError(404, 'file_gone', 'File not found.');
    if (!Object.hasOwn(programs, String(program)))
      throw new HttpError(400, 'invalid_request', 'Unknown program.');
    await programs[program](await existing(f.path));
    return { ok: true };
  }

  async function openLicenseText(id) {
    const t = sql(db, 'SELECT path FROM license_texts WHERE id = ?').get(Number(id) || 0);
    if (!t || !root) throw new HttpError(404, 'file_gone', 'File not found.');
    await document(await existing(t.path));
    return { ok: true };
  }

  function drawingList(hashes) {
    if (!Array.isArray(hashes) || hashes.length > 14000)
      throw new HttpError(400, 'invalid_request', 'List of drawings expected.');
    hashes.forEach(checkDrawing);
    return hashes;
  }

  function checkCollection(id) {
    const found = sql(db, 'SELECT id FROM collections WHERE id = ?').get(Number(id) || 0);
    if (!found) throw new HttpError(404, 'collection_not_found', 'Collection not found.');
    return found.id;
  }

  /** @param id null to create a collection */
  function saveCollection(id, { name, note }) {
    if (id !== null) id = checkCollection(id);
    if (name !== undefined || id === null) {
      name = String(name ?? '')
        .trim()
        .slice(0, 100);
      if (!name) throw new HttpError(400, 'invalid_request', 'Name expected.');
      const same = sql(db, 'SELECT id FROM collections WHERE name = ?').get(name);
      if (same && same.id !== id)
        throw new HttpError(409, 'collection_exists', 'This name is already used.');
    }
    transaction(db, () => {
      if (id === null)
        id = Number(sql(db, 'INSERT INTO collections (name) VALUES (?)').run(name).lastInsertRowid);
      else if (name) sql(db, 'UPDATE collections SET name = ? WHERE id = ?').run(name, id);
      if (note !== undefined)
        sql(db, 'UPDATE collections SET note = ? WHERE id = ?').run(
          String(note).slice(0, 5000),
          id,
        );
    });
    return listCollections(db).find((c) => c.id === id);
  }

  function deleteCollection(id) {
    sql(db, 'DELETE FROM collections WHERE id = ?').run(checkCollection(id));
    return { ok: true };
  }

  function fillCollection(id, body) {
    id = checkCollection(id);
    const add = drawingList(body.add ?? []);
    const remove = drawingList(body.remove ?? []);
    transaction(db, () => changeCollection(db, id, { add, remove }));
    return { ok: true };
  }

  function batchOrigins(body) {
    const hashes = drawingList(body.hashes);
    const origin = readOrigin(body.origin);
    const fill = body.replace !== true;
    transaction(db, () => hashes.forEach((h) => changeOrigin(db, h, origin, { fill })));
    return { changed: hashes.length };
  }

  function batchTags(body) {
    const hashes = drawingList(body.hashes);
    const choice = { add: tagList(body.add), remove: tagList(body.remove) };
    transaction(db, () => hashes.forEach((h) => changeTags(db, h, choice)));
    return { changed: hashes.length };
  }

  const facets = () => ({
    licenses: sql(
      db,
      `SELECT license, count(*) AS n FROM origins o WHERE license <> ''
       AND EXISTS (SELECT 1 FROM files f WHERE f.hash = o.hash) GROUP BY license ORDER BY n DESC`,
    ).all(),
    tags: sql(
      db,
      `SELECT tag, count(*) AS n FROM drawing_tags t WHERE state = 'accepted'
       AND EXISTS (SELECT 1 FROM files f WHERE f.hash = t.hash) GROUP BY tag ORDER BY tag`,
    ).all(),
    folders: sql(
      db,
      `SELECT substr(path, 1, instr(path, '/') - 1) AS folder, count(*) AS n FROM files
       WHERE instr(path, '/') GROUP BY 1 ORDER BY 1 COLLATE NOCASE`,
    ).all(),
  });

  async function api(req, res, url) {
    const [resource, id, action] = url.pathname.slice('/api/'.length).split('/');
    switch (`${req.method} ${resource}${id ? '/:id' : ''}${action ? `/${action}` : ''}`) {
      case 'GET drawings':
        return send(res, 200, await search(db, clip, url.searchParams));
      case 'GET drawings/:id':
        return send(res, 200, details(id));
      case 'PATCH drawings/:id':
        return send(res, 200, change(id, await readBody(req)));
      case 'GET drawings/:id/similar':
        return send(res, 200, similar(id));
      case 'POST drawings/:id/open':
        return send(res, 200, await openFile(id, await readBody(req)));
      case 'POST tags/:id':
        if (id !== 'batch') break;
        return send(res, 200, batchTags(await readBody(req)));
      case 'POST origins/:id':
        if (id !== 'batch') break;
        return send(res, 200, batchOrigins(await readBody(req)));
      case 'GET collections':
        return send(res, 200, listCollections(db));
      case 'POST collections':
        return send(res, 201, saveCollection(null, await readBody(req)));
      case 'PATCH collections/:id':
        return send(res, 200, saveCollection(id, await readBody(req)));
      case 'DELETE collections/:id':
        return send(res, 200, deleteCollection(id));
      case 'POST collections/:id/drawings':
        return send(res, 200, fillCollection(id, await readBody(req)));
      case 'GET collections/:id/credits':
        return send(res, 200, creditsOf(db, checkCollection(id)));
      case 'GET licenses':
        return send(res, 200, LICENSES);
      case 'POST license-texts/:id/open':
        return send(res, 200, await openLicenseText(id));
      case 'GET facets':
        return send(res, 200, facets());
      case 'GET vocabulary':
        return send(
          res,
          200,
          TAGS.map(({ id: tag, label }) => ({ tag, label })),
        );
      case 'GET status':
        return send(res, 200, {
          index,
          clip: clip.status,
          folder: root,
          configFile: CONFIG_FILE,
          files: sql(db, 'SELECT count(*) AS n FROM files').get().n,
          backup: await readFile(BACKUP_STATUS, 'utf8')
            .then(JSON.parse)
            .catch(() => null),
        });
      case 'POST index':
        startIndex();
        return send(res, 202, index);
      case 'GET thumbnails/:id': {
        const hash = id.replace(/\.png$/, '');
        const png = HASH.test(hash) && (await readFile(thumbnailPath(hash)).catch(() => null));
        if (!png) break;
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Cache-Control': 'private, max-age=86400',
        });
        return res.end(png);
      }
    }
    throw new HttpError(404, 'not_found', 'Not found.');
  }

  async function serveStatic(res, pathname) {
    let path;
    try {
      path = normalize(join(STATIC_DIR, decodeURIComponent(pathname)));
    } catch {
      throw new HttpError(400, 'invalid_request', 'Invalid address.');
    }
    if (!`${path}${sep}`.startsWith(STATIC_DIR + sep))
      throw new HttpError(403, 'forbidden', 'Forbidden.');
    const exists = await stat(path)
      .then((s) => s.isFile())
      .catch(() => false);
    if (!exists) path = join(STATIC_DIR, 'index.html');
    const content = await readFile(path).catch(() => {
      throw new HttpError(404, 'not_found', 'The interface is missing: run "npm run build".');
    });
    res.writeHead(200, {
      'Content-Type': MIME[extname(path)] ?? 'application/octet-stream',
      'Cache-Control': HASHED_NAME.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Content-Security-Policy': CSP,
    });
    res.end(content);
  }

  const server = createHttpServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      checkOrigin(req);
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else if (req.method === 'GET') await serveStatic(res, url.pathname);
      else throw new HttpError(405, 'invalid_request', 'Method refused.');
    } catch (err) {
      const known =
        err instanceof HttpError ? err : new HttpError(500, 'internal', 'Internal error.');
      if (known !== err) console.error(err);
      if (res.headersSent) res.end();
      else send(res, known.status, { code: known.code, message: known.message });
    }
  });
  return { server, startIndex };
}

if (import.meta.main) {
  const db = openDatabase();
  const clip = createClip(db);
  const { server, startIndex } = createServer({ db, clip });
  server.on('error', (err) => {
    const taken = `Port ${PORT} is already in use: SVG Owl may already be running.`;
    console.error(err.code === 'EADDRINUSE' ? taken : err);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`SVG Owl: http://localhost:${PORT}`);
    console.log(
      SVG_DIR ? `Drawings: ${SVG_DIR}` : `No folder of drawings: set SVG_DIR or ${CONFIG_FILE}`,
    );
    startIndex();
  });
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      clip.stop();
      process.exit(0);
    });
}
