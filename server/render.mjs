// Rendering process: reads an SVG, computes its hash, its thumbnail and its features.
// Started by indexer.mjs, which kills it after a delay (a native rendering cannot be interrupted).
import { Resvg } from '@resvg/resvg-js';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { analyzePicture, analyzeSvg, estimate } from './analyze.mjs';
import { thumbnailPath } from './config.mjs';

const SIZE = 512;
const run = promisify(execFile);

function decode(bytes) {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes, { maxOutputLength: 200e6 });
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  return new TextDecoder().decode(bytes);
}

function render(svg, fonts) {
  const options = { font: { loadSystemFonts: fonts }, logLevel: 'off' };
  const trial = new Resvg(svg, options);
  // Cropped to the drawing: many files are lost in a large empty page.
  const box = trial.getBBox();
  if (!box || !(box.width > 0 || box.height > 0)) throw new Error('empty_drawing');
  const mode = box.width >= box.height ? 'width' : 'height';
  const r = new Resvg(svg, { ...options, fitTo: { mode, value: SIZE } });
  r.cropByBBox(r.getBBox());
  return r.render();
}

/** Very thin cut lines (0.1 mm on a 3 m board): thickened in the thumbnail only. */
function thicken(svg) {
  const box = new Resvg(svg, { logLevel: 'off' }).getBBox();
  if (!box) throw new Error('empty_drawing');
  const stroke = Math.max(box.width, box.height) / 200;
  return svg
    .replace(/stroke-width\s*=\s*(["'])[^"']*\1/g, `stroke-width="${stroke}"`)
    .replace(/stroke-width\s*:\s*[^;"'}]+/g, `stroke-width:${stroke}`);
}

async function renderWithInkscape(path) {
  const folder = await mkdtemp(join(tmpdir(), 'svg-owl-'));
  try {
    const png = join(folder, 'thumbnail.png');
    await run(
      'inkscape',
      [
        '--export-type=png',
        `--export-filename=${png}`,
        '--export-area-drawing',
        `--export-width=${SIZE}`,
        path,
      ],
      { timeout: 40_000, env: { ...process.env, INKSCAPE_PROFILE_DIR: folder } },
    );
    const bytes = await readFile(png);
    const w = bytes.readUInt32BE(16);
    const h = bytes.readUInt32BE(20);
    const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image width="${w}" height="${h}" href="data:image/png;base64,${bytes.toString('base64')}"/></svg>`;
    return render(picture, false);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const reasonOf = (err) => String(err?.message ?? err).slice(0, 300);

export async function processFile(path) {
  const bytes = await readFile(path);
  const hash = createHash('sha256').update(bytes).digest('hex');
  try {
    const source = decode(bytes);
    const svg = analyzeSvg(source);
    const attempts = [
      () => render(source, svg.text),
      () => render(thicken(source), svg.text),
      () => renderWithInkscape(path),
    ];
    let rendered;
    let picture;
    let reason;
    for (const attempt of attempts) {
      try {
        rendered = await attempt();
        picture = analyzePicture(rendered.pixels, rendered.width, rendered.height);
        if (!picture.empty) break;
      } catch (err) {
        reason ??= err;
      }
    }
    if (!picture || picture.empty) throw reason ?? new Error('empty_drawing');
    const thumbnail = thumbnailPath(hash);
    await mkdir(dirname(thumbnail), { recursive: true });
    const tmp = `${thumbnail}.${process.pid}`;
    await writeFile(tmp, rendered.asPng());
    await rename(tmp, thumbnail);
    return { hash, features: { ...svg, ...picture, ...estimate(svg, picture) } };
  } catch (err) {
    return { hash, error: reasonOf(err) };
  }
}

if (process.send) {
  process.on('message', async ({ path }) => {
    try {
      process.send(await processFile(path));
    } catch (err) {
      process.send({ error: reasonOf(err) }); // unreadable file
    }
  });
}
