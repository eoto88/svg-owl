// Series: one drawing delivered as one file per layer.
import { basename, dirname } from 'node:path/posix';

// "calque" and "couche" mean "layer" in French file names.
const LAYER = /(?:layer|calque|couche)[ _-]*\d+/i;
const LAYERS_FOLDER = /(?:^|[^0-9])[2-9][ _-]*layers?/i;
const MAX = 16;

/** @returns Map path → series id */
export function findSeries(paths) {
  const byFolder = new Map();
  for (const p of paths) {
    const d = dirname(p);
    if (!byFolder.has(d)) byFolder.set(d, []);
    byFolder.get(d).push(p);
  }
  const series = new Map();
  const add = (id, list) =>
    list.length > 1 && list.length <= MAX && list.forEach((p) => series.set(p, id));

  const groups = new Map(); // "Heart Layer1.svg", "Heart Layer2.svg"… or "Layer 1/x.svg", "Layer 2/x.svg"
  for (const [folder, list] of byFolder) {
    if (LAYER.test(basename(folder))) {
      const parent = dirname(folder);
      // The neighboring "Full design" folder belongs to the series.
      const full = [...byFolder].filter(
        ([d]) => dirname(d) === parent && /full|complet/i.test(basename(d)),
      );
      const id = `${parent}/`;
      groups.set(id, [
        ...new Set([...(groups.get(id) ?? []), ...list, ...full.flatMap(([, l]) => l)]),
      ]);
      continue;
    }
    const layers = list.filter((p) => LAYER.test(basename(p)));
    for (const p of layers) {
      const id = `${folder}/${basename(p).replace(LAYER, '#')}`;
      groups.set(id, [...(groups.get(id) ?? []), p]);
    }
    if (layers.length > 1 && list.length - layers.length === 1) {
      // The only other file of the folder is the full drawing.
      const id = `${folder}/${basename(layers[0]).replace(LAYER, '#')}`;
      groups.get(id)?.push(list.find((p) => !layers.includes(p)));
    }
    if (layers.length) continue;
    // "3_Layer Socks/9_sock/*.svg"; "Blue mandala 5/{Blue mandala 5,mandala0,mandala1…}.svg"
    const numbered = list.filter((p) => /^[a-z]+\d+\.svg$/i.test(basename(p))).length;
    const full = list.some(
      (p) => basename(p, '.svg').toLowerCase() === basename(folder).toLowerCase(),
    );
    if (LAYERS_FOLDER.test(basename(dirname(folder))) || (full && numbered === list.length - 1))
      add(`${folder}/`, list);
  }
  for (const [id, list] of groups) add(id, list);
  return series;
}
