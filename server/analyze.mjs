// Features of a drawing: measured in the SVG, estimated from the rendered picture.

const count = (text, re) => (text.match(re) ?? []).length;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const CC_LICENSE =
  /creativecommons\.org\/(?:licenses\/(by(?:-nc)?(?:-nd|-sa)?|publicdomain)|publicdomain\/(zero|mark))\b/i;

/** Author, source and license written in the metadata of the file, if any. */
export function readOrigin(source) {
  const text = (tag) =>
    (source.match(new RegExp(`<${tag}(?:\\s[^>]*)?(?<!/)>([\\s\\S]*?)</${tag}>`))?.[1] ?? '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name])
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  const url = source.match(/<cc:license\b[^>]*\brdf:resource\s*=\s*["']([^"']+)["']/)?.[1] ?? '';
  const cc = url.match(CC_LICENSE);
  let license = url.slice(0, 200);
  if (cc?.[2]) license = cc[2].toLowerCase() === 'zero' ? 'cc0' : 'public-domain';
  else if (cc)
    license =
      cc[1].toLowerCase() === 'publicdomain' ? 'public-domain' : `cc-${cc[1].toLowerCase()}`;
  const origin = {
    author: text('dc:creator') || text('dc:rights'),
    source: text('dc:source'),
    license,
  };
  return Object.values(origin).some(Boolean) ? origin : undefined;
}

export function analyzeSvg(source) {
  const layers =
    count(source, /inkscape:groupmode\s*=\s*["']layer["']/g) ||
    // "Layer_1-2" is excluded: Illustrator always nests it in "Layer_2", without a real layer.
    // "calque" and "couche" are the names used by the French versions of drawing programs.
    count(source, /<g\b[^>]*\bid\s*=\s*["'](?:layer|calque|couche)(?:[ _]|_x0020_)*\d+_?["']/gi);
  let nodes = 0;
  for (const [, d] of source.matchAll(/\sd\s*=\s*["']([^"']*)["']/g))
    nodes += count(d, /[a-df-z]/gi);
  nodes += count(source, /<(?:rect|circle|ellipse|line)\b/g) * 4;
  for (const [, p] of source.matchAll(/\spoints\s*=\s*["']([^"']*)["']/g))
    nodes += Math.round(p.trim().split(/[\s,]+/).length / 2);
  return {
    paths: count(source, /<(?:path|rect|circle|ellipse|polygon|polyline|line)\b/g),
    nodes,
    layers,
    text: /<text\b/.test(source),
    bitmap: /<image\b/.test(source),
    origin: readOrigin(source),
    stroke: /\bstroke\s*[:=]\s*["']?\s*(?!none|["'])[#a-z]/i.test(source),
  };
}

const SIDE = 256; // the shape is studied on a grid of at most 256 × 256

/** Connected areas of a grid; `value` = 1 for ink (8 neighbors), 0 for empty space (4 neighbors). */
function areas(grid, w, h, value) {
  const seen = new Uint8Array(grid.length);
  const stack = new Int32Array(grid.length);
  const result = [];
  for (let start = 0; start < grid.length; start++) {
    if (seen[start] || grid[start] !== value) continue;
    let n = 0;
    let size = 0;
    let edge = false;
    stack[n++] = start;
    seen[start] = 1;
    while (n) {
      const i = stack[--n];
      const x = i % w;
      const y = (i - x) / w;
      size++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || (value === 0 && dx && dy)) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (!seen[j] && grid[j] === value) {
            seen[j] = 1;
            stack[n++] = j;
          }
        }
    }
    result.push({ size, edge });
  }
  return result;
}

/** @param pixels RGBA, premultiplied or not: only opaque pixels count for colors. */
export function analyzePicture(pixels, width, height) {
  const step = Math.max(1, Math.ceil(Math.max(width, height) / SIDE));
  const w = Math.floor(width / step) + 2; // an empty margin all around
  const h = Math.floor(height / step) + 2;
  const grid = new Uint8Array(w * h);
  const shades = new Map();
  let opaque = 0;
  let light = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (pixels[i + 3] < 100) continue;
      const gx = Math.floor(x / step) + 1;
      const gy = Math.floor(y / step) + 1;
      if (gx < w - 1 && gy < h - 1) grid[gy * w + gx] = 1;
      if (pixels[i + 3] < 250) continue;
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      opaque++;
      if (0.299 * r + 0.587 * g + 0.114 * b > 225) light++;
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      shades.set(key, (shades.get(key) ?? 0) + 1);
    }
  const pieces = areas(grid, w, h, 1);
  const ink = pieces.reduce((s, a) => s + a.size, 0);
  if (!ink) return { empty: true, background: 'white', colors: 0, pieces: 0, solidity: 0, main: 0 };
  const holes = areas(grid, w, h, 0)
    .filter((a) => !a.edge)
    .reduce((s, a) => s + a.size, 0);
  return {
    empty: false,
    // Mostly light drawings are shown on a dark background.
    background: opaque && light / opaque > 0.6 ? 'dark' : 'white',
    colors: Math.max(1, [...shades.values()].filter((n) => n / opaque > 0.015).length),
    pieces: Math.max(1, pieces.filter((a) => a.size > Math.max(3, ink * 0.0005)).length),
    solidity: ink / (ink + holes),
    main: Math.max(...pieces.map((a) => a.size)) / ink,
  };
}

/** Estimates, shown as such in the interface, and correctable by hand. */
export function estimate(svg, picture) {
  return {
    silhouette: picture.colors === 1 && picture.solidity > 0.85 && picture.main > 0.8,
    line_art: picture.colors === 1 && picture.solidity <= 0.5,
    one_piece: picture.pieces === 1,
    complexity: svg.nodes < 150 ? 'simple' : svg.nodes < 1500 ? 'medium' : 'complex',
  };
}
