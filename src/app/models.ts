export type Background = 'white' | 'dark';

export interface Drawing {
  hash: string;
  name: string;
  background: Background;
  favorite: boolean;
  error: boolean;
  /** Number of files in the series, 0 for a drawing on its own. */
  layers: number;
  /** Found by its words, or by CLIP from the picture. */
  by: 'words' | 'picture' | null;
}

export interface Results {
  total: number;
  ai: boolean;
  drawings: Drawing[];
}

export interface Facets {
  tags: { tag: string; n: number }[];
  folders: { folder: string; n: number }[];
  licenses: { license: string; n: number }[];
}

/** Known tag; the tags that people create themselves have no translation. */
export interface VocabularyEntry {
  tag: string;
  label: { en: string; fr: string };
}

export const COMMERCIAL = ['yes', 'conditions', 'no'] as const;
export type Commercial = (typeof COMMERCIAL)[number] | '';

/** Where a drawing comes from; an empty text means unknown. */
export interface Origin {
  author: string;
  source: string;
  /** Id of a known license, or any text. */
  license: string;
  commercial: Commercial;
  credit: string;
}

export const NO_ORIGIN: Origin = {
  author: '',
  source: '',
  license: '',
  commercial: '',
  credit: '',
};

export interface License {
  id: string;
  /** What this license usually allows. */
  commercial: Commercial;
  label: { en: string; fr: string };
}

export interface Collection {
  id: number;
  name: string;
  note: string;
  /** A series counts as one drawing. */
  n: number;
  /** Drawings whose commercial use is unknown, or not allowed. */
  unknown: number;
  forbidden: number;
}

export const FEATURES = ['silhouette', 'line_art', 'one_piece', 'layered'] as const;
export type Feature = (typeof FEATURES)[number];

export const OTHER_FLAGS = [
  'favorite',
  'dxf',
  'text',
  'bitmap',
  'duplicates',
  'suggestions',
  'untagged',
  'no_origin',
  'error',
] as const;
export type Flag = Feature | (typeof OTHER_FLAGS)[number];

export interface Details {
  hash: string;
  features: Record<Feature, boolean> & {
    background?: Background;
    colors?: number;
    paths?: number;
    nodes?: number;
    layers?: number;
    text?: boolean;
    bitmap?: boolean;
    complexity?: string;
    /** Found in the metadata of the file. */
    origin?: Pick<Origin, 'author' | 'source' | 'license'>;
  };
  corrections: Partial<Record<Feature, boolean>>;
  error: string | null;
  favorite: boolean;
  note: string;
  origin: Origin;
  /** Ids of the collections. */
  collections: number[];
  /** License files delivered with the drawing. */
  licenseTexts: { id: number; path: string }[];
  tags: { tag: string; source: string; state: 'accepted' | 'suggested'; score: number | null }[];
  files: { id: number; path: string; fullPath: string; size: number; companions: string[] }[];
  series: { id: number; hash: string; path: string; background: Background }[];
}

export interface Change {
  favorite?: boolean;
  note?: string;
  origin?: Partial<Origin>;
  corrections?: Partial<Record<Feature, boolean | null>>;
  tags?: { add?: string[]; remove?: string[] };
}

export interface Status {
  index: {
    running: boolean;
    done: number;
    total: number;
    failed: boolean;
    summary: { total: number; errors: number } | null;
  };
  clip: { installed: boolean; running: boolean; done: number; total: number; error: string | null };
  folder: string | null;
  configFile: string;
  files: number;
  backup: { ok: boolean; message: string; lastSuccess?: string } | null;
}

export interface Filters {
  q: string;
  flags: Flag[];
  colors: string;
  complexity: string;
  folder: string;
  /** Id, or an empty text. */
  collection: number | '';
  license: string;
  commercial: Commercial | 'unknown';
  tags: string[];
  group: boolean;
}

export const NO_FILTERS: Filters = {
  q: '',
  flags: [],
  colors: '',
  complexity: '',
  folder: '',
  collection: '',
  license: '',
  commercial: '',
  tags: [],
  group: true,
};

export const thumbnail = (hash: string) => `/api/thumbnails/${hash}.png`;

/** To compare texts typed by people: no accents, no capitals. */
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
