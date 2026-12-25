import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

const PROJECT = resolve(import.meta.dirname, '..');
const xdg = (variable, fallback) => process.env[variable] || join(homedir(), fallback);

export const CONFIG_FILE = join(xdg('XDG_CONFIG_HOME', '.config'), 'svg-owl/config.json');

/** SVG_DIR wins over the config file. Null when neither is set: the interface then explains what to do. */
function findSvgDir() {
  if (process.env.SVG_DIR) return resolve(process.env.SVG_DIR);
  let text;
  try {
    text = readFileSync(CONFIG_FILE, 'utf8');
  } catch {
    return null;
  }
  const { svgDir } = JSON.parse(text);
  if (!svgDir) return null;
  const dir = svgDir.replace(/^~(?=\/|$)/, homedir());
  if (!isAbsolute(dir)) throw new Error(`"svgDir" must be an absolute path in ${CONFIG_FILE}.`);
  return resolve(dir);
}

/** Folder of drawings: only ever read, never modified. */
export const SVG_DIR = findSvgDir();
export const DATA_DIR = resolve(process.env.DATA_DIR ?? join(PROJECT, 'data'));
export const THUMBNAILS = join(DATA_DIR, 'thumbnails');
export const DB_FILE = join(DATA_DIR, 'library.db');
export const LOCAL_VOCABULARY = join(DATA_DIR, 'vocabulary.local.json');
export const STATIC_DIR = join(PROJECT, 'dist/svg-owl/browser');
export const CLIP_PYTHON = join(PROJECT, 'clip/.venv/env/bin/python');
export const CLIP_WORKER = join(PROJECT, 'clip/clip_worker.py');
export const CLIP_MODEL = join(PROJECT, 'clip/.venv/model');
export const PORT = Number(process.env.PORT ?? 8090);
export const BACKUP_STATUS = join(xdg('XDG_STATE_HOME', '.local/state'), 'svg-owl/backup.json');

export const thumbnailPath = (hash) => join(THUMBNAILS, hash.slice(0, 2), `${hash}.png`);
