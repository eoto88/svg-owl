import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const base = await mkdtemp(join(tmpdir(), 'svg-owl-test-'));
const root = join(base, 'svg');
process.env.DATA_DIR = join(base, 'data');
process.env.SVG_DIR = root;
process.env.XDG_STATE_HOME = base;
const { openDatabase } = await import('../server/db.mjs');
const { index } = await import('../server/indexer.mjs');
const { search } = await import('../server/search.mjs');
const { createServer } = await import('../server/server.mjs');
const { TAGS, parseQuery, pictureTexts, resolveTag, tagsFromText } =
  await import('../server/words.mjs');
const { findSeries } = await import('../server/series.mjs');
const { default: vocabulary } = await import('../server/vocabulary.json', {
  with: { type: 'json' },
});

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`;
const write = async (path, body) => {
  await mkdir(join(root, path, '..'), { recursive: true });
  await writeFile(join(root, path), body);
};
const noClip = {
  vectors: new Map(),
  status: {},
  similar: () => [],
  complete() {},
  stop() {},
};
const opened = [];
const port = 18090;
let db;
let server;

const results = async (q) =>
  (await search(db, noClip, new URLSearchParams(q))).drawings.map((d) => d.name);
const find = (q) => results({ q });
const drawing = (path) =>
  db.prepare('SELECT d.* FROM drawings d JOIN files f USING (hash) WHERE path = ?').get(path);
const tags = (hash) =>
  db
    .prepare("SELECT tag FROM drawing_tags WHERE hash = ? AND state = 'accepted'")
    .all(hash)
    .map((t) => t.tag);
const fileCount = () => db.prepare('SELECT count(*) AS n FROM files').get().n;
let size = 1;
const unique = () => svg(`<rect x="1" y="1" width="50" height="${++size}"/>`);

before(async () => {
  const round = svg('<circle cx="50" cy="50" r="40"/>');
  await write('Halloween/bat-1.svg', round);
  await write('Halloween/copy.svg', round);
  await write(
    'Trees/forêt.svg',
    svg('<path d="M10 10h20v20h-20z"/><path fill="red" d="M60 60h20v20h-20z"/>'),
  );
  await write('Trees/forêt.dxf', '0');
  await write('white.svg', svg('<rect fill="#fff" x="10" y="10" width="50" height="50"/>'));
  await write(
    'thin.svg',
    svg('<path fill="none" stroke="#000" stroke-width="0.001" d="M0 0L100 50"/>'),
  );
  await write('broken.svg', '<svg not xml');
  await write('Sun/Sun_Layer1.svg', svg('<circle cx="50" cy="50" r="49"/>'));
  await write(
    'Sun/Sun_Layer2.svg',
    svg('<circle cx="50" cy="50" r="20" fill="blue"/><rect width="9" height="9"/>'),
  );
  for (const name of [
    ...['kitty/cat 1', 'kitty/chat noir', 'kitty/black cat', 'kitty/BlackDog', 'kitty/labrador'],
    ...['sea/catfish', 'films/beetlejuice', 'insects/bee', 'xmas/christmas tree', 'xmas/sapin'],
  ])
    await write(`${name}.svg`, unique());
  await write('__MACOSX/._x.svg', 'x');
  db = openDatabase();
  await index(db);
  const programs = { inkscape: async (p) => opened.push(p) };
  ({ server } = createServer({
    ...{ db, clip: noClip, root, port, programs },
    document: async (p) => opened.push(p),
  }));
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
});

after(async () => {
  server?.close();
  db?.close();
  await rm(base, { recursive: true });
});

const call = (method, path, { body, headers = {} } = {}) =>
  new Promise((ok, fail) => {
    const r = request(
      {
        ...{ host: '127.0.0.1', port, path, method },
        headers: { host: `localhost:${port}`, 'content-type': 'application/json', ...headers },
      },
      async (res) => {
        let text = '';
        for await (const chunk of res) text += chunk;
        ok({ status: res.statusCode, headers: res.headers, text });
      },
    );
    r.on('error', fail);
    r.end(body && JSON.stringify(body));
  });

test('measured and estimated features', () => {
  const round = drawing('Halloween/bat-1.svg');
  assert.deepEqual(
    [round.silhouette, round.one_piece, round.colors, round.complexity],
    [1, 1, 1, 'simple'],
  );
  const forest = drawing('Trees/forêt.svg');
  assert.deepEqual([forest.silhouette, forest.one_piece, forest.colors], [0, 0, 2]);
  assert.equal(JSON.parse(drawing('white.svg').features).background, 'dark');
  assert.equal(drawing('thin.svg').error, null, 'very thin lines are rendered');
});

test('broken file recorded, macOS files ignored', () => {
  assert.ok(drawing('broken.svg').error);
  assert.equal(fileCount(), 18);
});

test('duplicates grouped, DXF attached, series of layers', async () => {
  assert.equal(drawing('Halloween/bat-1.svg').hash, drawing('Halloween/copy.svg').hash);
  assert.deepEqual(await results('f=dxf'), ['forêt']);
  assert.equal((await results('f=layered')).length, 2);
  assert.deepEqual(await results('f=layered&group=1'), ['Sun_Layer2']);
  const series = findSeries([
    ...['W/Layer 1/a.svg', 'W/Layer 2/a.svg', 'W/Full design/a.svg'],
    ...['M/Blue 5/Blue 5.svg', 'M/Blue 5/m0.svg', 'D/1.svg', 'D/2.svg'],
  ]);
  assert.equal(series.size, 5);
});

test('search: accents, plurals, synonyms, special characters', async () => {
  assert.deepEqual(await find('foret'), ['forêt']);
  assert.deepEqual(await find('forêts'), ['forêt']);
  assert.equal((await find('chauve-souris')).length, 1);
  assert.equal((await find('unicorn')).length, 0);
  assert.deepEqual(await find('" OR * NEAR('), []);
  assert.deepEqual(await find('labra'), ['labrador'], 'the beginning of an unknown word');
  assert.ok(!tagsFromText('star wars').includes('star'));
});

test('English and French give the same results', async () => {
  const cats = await find('cats');
  assert.deepEqual([...cats].sort(), ['black cat', 'cat 1', 'chat noir']);
  for (const q of ['cat', 'chat', 'chats', 'CATS']) assert.deepEqual(await find(q), cats, q);
  const black = await find('black cat');
  assert.deepEqual([...black].sort(), ['black cat', 'chat noir']);
  assert.deepEqual(await find('chats noirs'), black);
  assert.deepEqual(await find('bee'), ['bee']);
  assert.deepEqual(await find('abeilles'), ['bee']);
});

test('trees are not Christmas trees; a precise word stays precise', async () => {
  assert.deepEqual(await find('tree'), ['forêt']);
  assert.deepEqual(await find('arbres'), ['forêt']);
  assert.deepEqual((await find('sapin')).sort(), ['christmas tree', 'sapin']);
  assert.deepEqual(await find('christmas trees'), await find('sapins'));
  assert.equal((await find('dog')).length, 2);
  assert.deepEqual(await find('labrador'), ['labrador']);
});

test('every vocabulary entry means the same thing in both languages', () => {
  const same = (words) => {
    const parsed = words.map((w) => [w, parseQuery(w)]);
    const [, first] = parsed[0];
    assert.deepEqual([first.concepts.length, first.unknown], [1, []], words[0]);
    for (const [w, query] of parsed) {
      assert.deepEqual(query, first, `${w} = ${words[0]}`);
      assert.deepEqual(pictureTexts(w, query), pictureTexts(words[0], first), w);
    }
  };
  for (const t of TAGS) {
    const words = [...Object.values(t.label), ...t.words.en, ...t.words.fr];
    same([...words, ...words.filter((w) => !/[sx]$/.test(w)).map((w) => `${w}s`)]);
  }
  for (const g of vocabulary.glossary) same([...g.en, ...g.fr]);
});

test('tags typed in either language are the same tag', () => {
  assert.equal(resolveTag('Cats'), 'cat');
  assert.equal(resolveTag('chat'), 'cat');
  assert.equal(resolveTag('Père Noël'), 'santa-claus');
  assert.equal(resolveTag('Workshop'), 'Workshop');
  assert.equal(resolveTag('Labrador'), 'Labrador', 'more precise than a known tag');
});

test('manual and rejected tags survive a new indexing and a renaming', async () => {
  const { hash } = drawing('Halloween/bat-1.svg');
  const body = {
    favorite: true,
    corrections: { silhouette: false },
    tags: { add: ['Workshop', 'Chats'], remove: ['Halloween'] },
  };
  assert.equal((await call('PATCH', `/api/drawings/${hash}`, { body })).status, 200);
  await rename(join(root, 'Halloween/bat-1.svg'), join(root, 'Halloween/renamed.svg'));
  await index(db, { all: true });
  const d = drawing('Halloween/renamed.svg');
  assert.deepEqual([d.hash, d.favorite, d.silhouette], [hash, 1, 0]);
  assert.deepEqual(tags(hash).sort(), ['Workshop', 'cat']);
  assert.equal((await find('workshops')).length, 1);
  assert.equal((await find('chat')).length, 4);
  assert.equal((await find('halloween')).length, 0, 'a removed tag is respected');
});

test('changed file: its choices follow; indexing without changes redoes nothing', async () => {
  const { hash } = drawing('white.svg');
  await call('PATCH', `/api/drawings/${hash}`, { body: { note: 'pour le salon, avec un hibou' } });
  await write('white.svg', svg('<rect x="5" y="5" width="50" height="50"/>'));
  await utimes(join(root, 'white.svg'), 1, 1);
  assert.equal((await index(db)).processed, 1);
  assert.equal(drawing('white.svg').note, 'pour le salon, avec un hibou');
  assert.deepEqual(await find('owl'), ['white'], 'notes are searched in both languages');
  assert.equal((await index(db)).processed, 0);
});

test('empty, missing or unset folder: the index is kept', async () => {
  await mkdir(join(base, 'empty'));
  await assert.rejects(index(db, { root: join(base, 'empty') }));
  await assert.rejects(index(db, { root: join(base, 'missing') }));
  await assert.rejects(index(db, { root: null }));
  assert.equal(fileCount(), 18);
});

test('security: host, origin, type and paths', async () => {
  const status = async (...args) => (await call(...args)).status;
  assert.equal(await status('GET', '/api/status'), 200);
  const refused = await call('GET', '/api/status', { headers: { host: 'evil.example' } });
  assert.equal(refused.status, 403);
  assert.equal(JSON.parse(refused.text).code, 'forbidden');
  assert.equal(
    await status('POST', '/api/index', { headers: { origin: 'https://evil.example' } }),
    403,
  );
  assert.equal(
    await status('POST', '/api/index', { headers: { 'content-type': 'text/plain' } }),
    415,
  );
  assert.equal(await status('GET', '/api/thumbnails/..%2f..%2flibrary.db'), 404);
  const { hash } = drawing('Trees/forêt.svg');
  const { id } = db.prepare('SELECT id FROM files WHERE hash = ?').get(hash);
  const open = (body) => status('POST', `/api/drawings/${hash}/open`, { body });
  assert.equal(await open({ program: 'inkscape', file: '/etc/passwd' }), 404);
  assert.equal(await open({ program: 'constructor', file: id }), 400);
  assert.equal(await open({ program: 'inkscape', file: id }), 200);
  assert.deepEqual(opened, [join(root, 'Trees/forêt.svg')]);
});

const NO_ORIGIN = { author: '', source: '', license: '', commercial: '', credit: '' };
const details = async (hash) => JSON.parse((await call('GET', `/api/drawings/${hash}`)).text);
const setOrigin = (hash, origin) => call('PATCH', `/api/drawings/${hash}`, { body: { origin } });

test('origin: hints found in the files are shown, never saved by themselves', async () => {
  await write(
    'pack/tux.svg',
    svg(`<metadata xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"
      xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><cc:license rdf:resource="http://creativecommons.org/licenses/by-nc-sa/3.0/"/>
      <dc:rights/><dc:creator><cc:Agent><dc:title>Ann &amp; Bob</dc:title></cc:Agent></dc:creator>
      </metadata><circle r="31"/>`),
  );
  await write('pack/License free.txt', 'Free');
  await write('pack/License plate.txt', 'a drawing, not a license');
  await write('README.txt', 'at the root');
  await index(db);
  const d = await details(drawing('pack/tux.svg').hash);
  assert.deepEqual(d.features.origin, { author: 'Ann & Bob', source: '', license: 'cc-by-nc-sa' });
  assert.deepEqual(d.origin, NO_ORIGIN);
  assert.deepEqual(
    d.licenseTexts.map((t) => t.path),
    ['pack/License free.txt'],
  );
  assert.deepEqual((await details(drawing('white.svg').hash)).licenseTexts, []);
  const [{ id }] = d.licenseTexts;
  assert.equal((await call('POST', `/api/license-texts/${id}/open`, { body: {} })).status, 200);
  assert.equal(opened.at(-1), join(root, 'pack/License free.txt'));
  assert.equal((await call('POST', '/api/license-texts/999/open', { body: {} })).status, 404);
});

test('origin: saved, filtered, and kept when the file changes, moves or comes back', async () => {
  const { hash } = drawing('pack/tux.svg');
  const origin = { ...NO_ORIGIN, author: 'Ann', license: 'Ma création', commercial: 'yes' };
  assert.equal((await setOrigin(hash, origin)).status, 200);
  assert.equal((await details(hash)).origin.license, 'own', 'a label in either language is its id');
  assert.deepEqual(await results('license=own'), ['tux']);
  assert.deepEqual(await results('commercial=yes'), ['tux']);
  assert.ok(!(await results('commercial=unknown')).includes('tux'));
  assert.ok(!(await results('f=no_origin')).includes('tux'));

  await rename(join(root, 'pack/tux.svg'), join(root, 'pack/moved.svg'));
  await index(db, { all: true });
  assert.equal((await details(hash)).origin.author, 'Ann');
  await write('pack/moved.svg', svg('<circle r="32"/><path d="M0 0h9v9z"/>'));
  await index(db);
  const changed = drawing('pack/moved.svg').hash;
  assert.notEqual(changed, hash);
  assert.equal((await details(changed)).origin.author, 'Ann');
  await rename(join(root, 'pack/moved.svg'), join(base, 'away.svg'));
  await index(db);
  await rename(join(base, 'away.svg'), join(root, 'pack/moved.svg'));
  await index(db);
  assert.equal((await details(changed)).origin.author, 'Ann');

  assert.equal((await setOrigin(hash, { commercial: 'maybe' })).status, 400);
  assert.equal((await setOrigin(hash, { author: 3 })).status, 400);
  await setOrigin(changed, NO_ORIGIN);
  assert.ok((await results('f=no_origin')).includes('moved'), 'an emptied origin is no origin');
});

test('origin: a batch fills what is missing without mixing two licenses', async () => {
  const [a, b, c] = ['kitty/cat 1.svg', 'kitty/chat noir.svg', 'kitty/black cat.svg'].map(
    (p) => drawing(p).hash,
  );
  await setOrigin(a, { license: 'Shop terms', author: 'Zoe' });
  await setOrigin(b, { source: 'https://example.com/b' });
  const batch = (body) =>
    call('POST', '/api/origins/batch', { body: { hashes: [a, b, c], ...body } });
  const origin = { source: 'Etsy', author: 'Max', license: 'cc-by', commercial: 'conditions' };
  await batch({ origin: { ...origin, credit: 'By Max' } });
  assert.deepEqual((await details(a)).origin, {
    ...NO_ORIGIN,
    ...{ license: 'Shop terms', author: 'Zoe', source: 'Etsy' },
  });
  assert.deepEqual((await details(b)).origin, {
    ...{ ...origin, credit: 'By Max' },
    source: 'https://example.com/b',
  });
  await batch({ origin: { author: 'Eve' }, replace: true });
  assert.equal((await details(a)).origin.author, 'Eve');
  assert.equal((await details(c)).origin.source, 'Etsy', 'other fields are left alone');
});

test('origin: applies to every layer of a series', async () => {
  await setOrigin(drawing('Sun/Sun_Layer2.svg').hash, { author: 'Sol' });
  assert.equal((await details(drawing('Sun/Sun_Layer1.svg').hash)).origin.author, 'Sol');
});

test('collections: drawings grouped by project', async () => {
  const api = async (method, path, body) => {
    const r = await call(method, `/api/collections${path}`, { body });
    return { status: r.status, body: JSON.parse(r.text) };
  };
  const created = await api('POST', '', { name: ' Salon  ' });
  assert.deepEqual([created.status, created.body.name, created.body.n], [201, 'Salon', 0]);
  const { id } = created.body;
  assert.equal((await api('POST', '', { name: 'salon' })).status, 409, 'same name');
  assert.equal((await api('POST', '', { name: ' ' })).status, 400);

  const [cat, bee, sun] = ['kitty/cat 1.svg', 'insects/bee.svg', 'Sun/Sun_Layer2.svg'].map(
    (p) => drawing(p).hash,
  );
  await api('POST', `/${id}/drawings`, { add: [cat, bee, sun] });
  await api('POST', `/${id}/drawings`, { add: [cat] });
  await setOrigin(cat, { ...NO_ORIGIN, commercial: 'no', credit: 'By Zoe' });
  const [c] = (await api('GET', '')).body;
  assert.deepEqual([c.n, c.unknown, c.forbidden], [3, 2, 1], 'a series counts once');
  assert.equal((await results(`collection=${id}`)).length, 4, 'with all its layers');
  assert.deepEqual((await details(cat)).collections, [id]);
  const credits = (await api('GET', `/${id}/credits`)).body;
  assert.deepEqual(
    credits.map((x) => [x.name, x.credit]),
    [
      ['bee', ''],
      ['cat 1', 'By Zoe'],
      ['Sun_Layer2', ''],
    ],
  );

  // The place of a drawing follows its file, even when that is its only choice.
  await write('insects/bee.svg', unique());
  await index(db);
  assert.notEqual(drawing('insects/bee.svg').hash, bee);
  assert.ok((await results(`collection=${id}`)).includes('bee'));

  assert.equal((await api('PATCH', `/${id}`, { name: 'Market', note: 'June' })).body.note, 'June');
  await api('POST', `/${id}/drawings`, { remove: [sun] });
  assert.equal((await results(`collection=${id}`)).length, 2, 'the series leaves as a whole');
  const before = fileCount();
  assert.equal((await api('DELETE', `/${id}`, {})).status, 200);
  assert.equal((await api('PATCH', `/${id}`, { name: 'X' })).status, 404);
  assert.equal(fileCount(), before);
  assert.equal((await details(cat)).origin.credit, 'By Zoe');
  assert.deepEqual((await details(cat)).collections, []);
});
