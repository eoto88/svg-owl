import type { Flag } from '../models';

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** Reference texts. Every other language has the same keys: a missing one stops the build. */
export const en = {
  searchLabel: 'Search',
  searchPlaceholder: 'Keyword, theme or description: “owl on a branch”',
  refresh: 'Refresh',
  language: 'Language',
  cancel: 'Cancel',
  ok: 'OK',

  drawings: (n: number) => plural(n, 'drawing'),
  drawingsWithPictures: (n: number, pictures: number) =>
    `${plural(n, 'drawing')}, including ${pictures.toLocaleString('en')} found from the picture`,
  selected: (n: number) => `${n.toLocaleString('en')} selected`,
  noResult: 'No drawing matches. Try another word or remove a filter.',

  indexing: (done: number, total: number) => `Indexing ${done}/${total}`,
  checkingFolder: 'Checking the folder…',
  analyzingPictures: (done: number, total: number) => `Analyzing pictures ${done}/${total}`,

  noFolder: (file: string) =>
    `No folder of drawings yet. Write {"svgDir": "/path/to/your/drawings"} in ${file}, then restart SVG Owl.`,
  indexFailed: (folder: string) =>
    `The drawings could not be indexed. Check that ${folder} exists and contains SVG files; details are in the server log.`,
  clipFailed: (reason: string) => `Search by picture is unavailable: ${reason}`,
  backupFailed: (reason: string) => `The last backup failed: ${reason}`,
  backupOld: (days: number) => `No successful backup for ${plural(days, 'day')}.`,

  tag: 'Tag',
  tags: 'Tags',
  tagToChange: 'Tag to add or remove',
  add: 'Add',
  remove: 'Remove',
  tagAdded: (tag: string, n: number) => `“${tag}” added to ${plural(n, 'drawing')}.`,
  tagRemoved: (tag: string, n: number) => `“${tag}” removed from ${plural(n, 'drawing')}.`,

  filters: 'Filters',
  clear: (n: number) => `Clear (${n})`,
  groupLayers: 'Group layers',
  features: 'Features',
  other: 'Other',
  colors: 'Colors',
  all: 'All',
  colorChoices: { one: 'Only one', few: '2 to 4', many: '5 or more' },
  complexity: 'Complexity',
  complexities: { simple: 'Simple', medium: 'Medium', complex: 'Complex' } as Record<
    string,
    string
  >,
  folder: 'Folder',
  allFolders: 'All',
  themesAndTags: 'Themes and tags',
  findTag: 'Find a tag',
  moreTags: (n: number) => `Show ${n} more tags`,
  flags: {
    silhouette: 'Silhouette',
    line_art: 'Line art',
    one_piece: 'One piece',
    layered: 'Stacked layers',
    favorite: 'Favorites',
    dxf: 'With a DXF file',
    text: 'Contains editable text',
    bitmap: 'Contains a photo',
    duplicates: 'Several copies',
    suggestions: 'Suggested tags to review',
    untagged: 'Without tags',
    error: 'Unreadable',
  } satisfies Record<Flag, string>,
  hints: {
    silhouette: 'A single color, solid shape (estimate)',
    line_art: 'A single color, mostly outlines (estimate)',
    one_piece: 'No separate parts (estimate)',
    layered: 'Several layers, or one file per layer',
  },

  view: (name: string) => `View ${name}`,
  select: (name: string) => `Select ${name}`,
  favorite: 'Favorite',
  seriesFiles: 'Files in the series',
  foundFromPicture: 'Found from the picture',

  addFavorite: 'Add to favorites',
  removeFavorite: 'Remove from favorites',
  close: 'Close the details',
  noPreview: (reason: string) => `No preview: ${reason}`,
  renderErrors: {
    empty_drawing: 'the drawing is empty',
    render_crashed: 'the rendering crashed',
    render_timeout: 'the rendering took too long',
  } as Record<string, string>,
  seriesLayers: 'Layers of the series',
  viewLayer: (path: string) => `View the layer ${path}`,
  drawingTags: 'Tags of the drawing',
  removeTag: (tag: string) => `Remove ${tag}`,
  addTag: 'Add a tag',
  suggested: 'Suggested from the picture:',
  accept: (tag: string) => `Accept ${tag}`,
  reject: (tag: string) => `Reject ${tag}`,
  corrected: 'corrected',
  backToEstimate: 'Back to the estimate',
  measures: {
    colors: (n: number) => plural(n, 'color'),
    paths: (n: number) => plural(n, 'path'),
    nodes: (n: number) => plural(n, 'node'),
    layers: (n: number) => plural(n, 'layer'),
    complexity: (c: string) => `complexity: ${c}`,
    text: 'editable text',
    bitmap: 'embedded photo',
  },
  file: 'File',
  copies: (n: number) => `Files (${n} identical copies)`,
  path: 'Path',
  also: (path: string) => `Also: ${path}`,
  note: 'Note',
  notePlaceholder: 'Project, settings, license…',
  similar: 'Similar drawings',
  viewSimilar: 'View this similar drawing',
  openingInkscape: 'Opening in Inkscape…',
  pathCopied: 'Path copied.',
  copyFailed: 'The copy failed.',

  serverSilent: 'The SVG Owl server is not responding.',
  /** By error code of the server; its English message is shown for the others. */
  errors: {
    drawing_not_found: 'Drawing not found.',
    file_gone: 'The file no longer exists: refresh the index.',
    launch_failed: 'The program could not be started.',
    internal: 'Internal error: see the server log.',
  } as Record<string, string>,
};

export type Messages = typeof en;
