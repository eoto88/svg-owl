// Bilingual vocabulary: tags found in folder and file names, and search queries turned into concepts.
import { readFileSync } from 'node:fs';
import { LOCAL_VOCABULARY } from './config.mjs';
import vocabulary from './vocabulary.json' with { type: 'json' };

const LANGUAGES = ['en', 'fr'];

/** Optional additions for one collection: extra hints for known tags, new tags, glossary entries. */
function readLocal() {
  let text;
  try {
    text = readFileSync(LOCAL_VOCABULARY, 'utf8');
  } catch {
    return {};
  }
  return JSON.parse(text);
}

function mergeTags(base, extra = []) {
  const byId = new Map(base.map((t) => [t.id, structuredClone(t)]));
  for (const t of extra) {
    const known = byId.get(t.id);
    if (!known) byId.set(t.id, structuredClone(t));
    else {
      known.hints = [...(known.hints ?? []), ...(t.hints ?? [])];
      for (const l of LANGUAGES) known.words[l] = [...known.words[l], ...(t.words?.[l] ?? [])];
    }
  }
  return [...byId.values()];
}

/** Lowercase, no accents; also "oe" for "œ", which Unicode does not decompose. */
export const fold = (text) =>
  text
    .replace(/[œŒ]/g, 'oe')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Folded text with CamelCase split, and punctuation and digits replaced with spaces. */
export const normalize = (text) =>
  fold(text.replace(/([a-zà-ÿ])([A-Z])/g, '$1 $2'))
    .replace(/[^a-z]+/g, ' ')
    .trim();

const local = readLocal();
/**
 * `words` are translations and synonyms: any of them means the tag, in a name or in a query.
 * `hints` only imply the tag in a name: "labrador" makes a dog, but a search for it is not "dog".
 */
export const TAGS = mergeTags(vocabulary.tags, local.tags);
const GLOSSARY = [...vocabulary.glossary, ...(local.glossary ?? [])];
/** What can be recognized in a picture: no abstract notions. */
export const VISIBLE_TAGS = TAGS.filter((t) => !t.abstract);
const BY_ID = new Map(TAGS.map((t) => [t.id, t]));

const longestFirst = (a, b) => b.word.length - a.word.length;

const NAME_WORDS = new Map(); // word → tags; none for an ignored expression
for (const t of TAGS)
  for (const w of [...t.words.en, ...t.words.fr, ...(t.hints ?? [])].map(normalize))
    NAME_WORDS.set(w, [...(NAME_WORDS.get(w) ?? []), t.id]);
for (const w of [...vocabulary.ignored, ...(local.ignored ?? [])]) NAME_WORDS.set(normalize(w), []);
// Longest expressions first: "star wars" does not also give "star".
const NAME_EXPRESSIONS = [...NAME_WORDS]
  .map(([word, tags]) => ({ word, tags, re: new RegExp(` ${word}(?:s|es)?(?= )`, 'g') }))
  .sort(longestFirst);

const NOISE = new Set(
  (
    'svg png dxf eps jpg pdf ai otf ttf tif zip bundle file files part main separate for with and the of ' +
    'only inside thumbnail laser cut layer layers asset clipart vector design preview dans les des une sur ' +
    'com download free copy copie image bonus set sep'
  ).split(' '),
);

/** A tag and all its ancestors. */
export function withParents(id) {
  const ids = [];
  for (let t = id; t && !ids.includes(t); t = BY_ID.get(t)?.parent) ids.push(t);
  return ids;
}

export function tagsFromText(text) {
  let rest = ` ${normalize(text)} `;
  const found = new Set();
  for (const { re, tags } of NAME_EXPRESSIONS) {
    const after = rest.replace(re, ' |');
    if (after !== rest) tags.flatMap(withParents).forEach((t) => found.add(t));
    rest = after;
  }
  return [...found];
}

export const usefulWords = (text) =>
  [...new Set(normalize(text).split(' '))].filter((w) => w.length > 1 && !NOISE.has(w));

/** Every label and word of a known tag, in both languages; nothing for a custom tag. */
export function tagWords(id) {
  const t = BY_ID.get(id);
  return t ? [...Object.values(t.label), ...t.words.en, ...t.words.fr] : [];
}

export const isKnownTag = (id) => BY_ID.has(id);

// Regular plurals of each word, in both languages; irregular ones are listed in the vocabulary.
const pluralPattern = (expression) =>
  expression
    .split(' ')
    .map((w) => (w.length > 2 ? `${w}(?:s|es|x)?` : w))
    .join(' ');

const LABELS = TAGS.flatMap((t) =>
  Object.values(t.label).map((l) => ({
    id: t.id,
    re: new RegExp(`^${pluralPattern(normalize(l))}$`),
  })),
);

/** Id of the known tag that a person typed in either language; otherwise their own tag, unchanged. */
export function resolveTag(text) {
  if (BY_ID.has(text)) return text;
  const n = normalize(text);
  // Digits are not normalized away: "Cat 2" is not "Cat".
  if (/\d/.test(text)) return text;
  return LABELS.find(({ re }) => re.test(n))?.id ?? text;
}

const EMPTY_WORDS = new Set(
  'un une le la les l de des du d et ou a au aux avec sur dans en pour the of on in with and an'.split(
    ' ',
  ),
);

const GLOSSARY_CONCEPTS = GLOSSARY.map((g, i) => ({
  type: 'word',
  key: String(i).padStart(4, '0'),
  words: [...g.en, ...g.fr].map(normalize),
  text: { en: g.en[0], fr: g.fr[0] },
}));
const TAG_CONCEPTS = TAGS.map((t) => ({
  type: 'tag',
  key: t.id,
  words: [...new Set(tagWords(t.id).map(normalize))],
  text: { en: t.label.en.toLowerCase(), fr: t.label.fr.toLowerCase() },
}));
const QUERY_EXPRESSIONS = [...TAG_CONCEPTS, ...GLOSSARY_CONCEPTS]
  .flatMap((concept) => concept.words.map((word) => ({ word, concept })))
  .sort(longestFirst)
  .map(({ word, concept }) => ({ concept, re: new RegExp(` ${pluralPattern(word)}(?= )`, 'g') }));

/**
 * Splits a query into known concepts, the same in English and in French, and unknown words.
 * @returns {{ concepts: { type: 'tag' | 'word', key: string, words: string[], text: object }[], unknown: string[] }}
 */
export function parseQuery(q) {
  let rest = ` ${fold(q)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
  const concepts = new Set();
  for (const { concept, re } of QUERY_EXPRESSIONS) {
    const after = rest.replace(re, ' |');
    if (after !== rest) concepts.add(concept);
    rest = after;
  }
  return {
    // Fixed order, so that "black cat" and "chat noir" are the same query.
    concepts: [...concepts].sort((a, b) =>
      a.type === b.type ? (a.key < b.key ? -1 : 1) : a.type === 'word' ? -1 : 1,
    ),
    unknown: rest.split(/[ |]+/).filter((w) => w && !EMPTY_WORDS.has(w)),
  };
}

const plurals = (word) => (word.length > 2 ? [word, `${word}s`, `${word}es`, `${word}x`] : [word]);
/** Exact words, in both languages, as a full-text (FTS5) expression. */
const anyOf = (words) =>
  `(${words
    .flatMap(plurals)
    .map((w) => `"${w}"`)
    .join(' OR ')})`;

/** Texts typed by the user (their own tags, notes) that mention a tag. */
export const ftsMentions = (concept) => `{custom note} : ${anyOf(concept.words)}`;

/** Glossary words match exactly; unknown ones match the beginning of a word, plural ignored. */
export const ftsWords = ({ concepts, unknown }) =>
  [
    ...concepts.filter((c) => c.type === 'word').map((c) => anyOf(c.words)),
    ...unknown.map((w) => `"${w.length > 3 ? w.replace(/[sx]$/, '') : w}"*`),
  ].join(' AND ');

/** What to look for in pictures: the same texts for the same concepts, whatever the language. */
export function pictureTexts(q, { concepts, unknown }) {
  if (!concepts.length || unknown.length) return [q];
  const texts = (list, l) => list.map((c) => c.text[l]);
  return [
    texts(concepts, 'en').join(' '),
    // French adjectives usually follow the noun: "chat noir".
    texts([...concepts].reverse(), 'fr').join(' '),
  ];
}
