import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, firstValueFrom } from 'rxjs';
import { LanguageService } from './i18n/language.service';
import {
  Change,
  Collection,
  Details,
  Drawing,
  Facets,
  Filters,
  License,
  NO_FILTERS,
  Origin,
  Results,
  Status,
  VocabularyEntry,
  fold,
} from './models';

/** Central store: filters, results, selection and open details. The whole API goes through it. */
@Injectable({ providedIn: 'root' })
export class LibraryService {
  private readonly http = inject(HttpClient);
  private readonly snack = inject(MatSnackBar);
  private readonly language = inject(LanguageService);

  readonly filters = signal<Filters>(NO_FILTERS);
  readonly drawings = signal<Drawing[]>([]);
  readonly loading = signal(true);
  readonly searchingPictures = signal(false);
  readonly facets = signal<Facets>({ tags: [], folders: [], licenses: [] });
  readonly collections = signal<Collection[]>([]);
  readonly licenses = signal<License[]>([]);
  readonly status = signal<Status | null>(null);
  readonly details = signal<Details | null>(null);
  readonly selection = signal<ReadonlySet<string>>(new Set());

  private readonly vocabulary = signal(new Map<string, VocabularyEntry['label']>());

  readonly activeFilters = computed(() => {
    const { q, group, ...rest } = this.filters();
    return Object.values(rest).filter((v) => (Array.isArray(v) ? v.length : v)).length;
  });

  private request = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private lastQuery = '';

  constructor() {
    effect(() => {
      const f = this.filters();
      clearTimeout(this.timer);
      // Wait for the end of the typing, but apply a filter at once.
      const delay = f.q !== this.lastQuery ? 250 : 0;
      this.lastQuery = f.q;
      this.timer = setTimeout(() => void this.search(), delay);
    });
    void this.loadVocabulary();
    void this.loadLicenses();
    void this.loadFacets();
    void this.loadCollections();
    void this.followStatus();
  }

  /** Name of a tag in the current language; the user's own tags stay as they are. */
  tagLabel(tag: string): string {
    return this.vocabulary().get(tag)?.[this.language.current()] ?? tag;
  }

  /** Whether what the user types matches a tag, in any language. */
  tagMatches(tag: string, typed: string): boolean {
    const q = fold(typed.trim());
    const names = Object.values(this.vocabulary().get(tag) ?? { own: tag });
    return names.some((name) => fold(name).includes(q));
  }

  /** Name of a known license in the current language; any other text stays as it is. */
  licenseLabel(license: string): string {
    return this.licenses().find((l) => l.id === license)?.label[this.language.current()] ?? license;
  }

  licenseId(typed: string): string {
    const text = typed.trim();
    const known = this.licenses().find((l) =>
      Object.values(l.label).some((name) => fold(name) === fold(text)),
    );
    return known?.id ?? text;
  }

  /** What a known license allows; empty for any other text. */
  usualRights(license: string): Origin['commercial'] {
    return this.licenses().find((l) => l.id === license)?.commercial ?? '';
  }

  change(change: Partial<Filters>): void {
    this.filters.update((f) => ({ ...f, ...change }));
  }

  reset(): void {
    this.filters.update((f) => ({ ...NO_FILTERS, group: f.group }));
  }

  private parameters(ai: boolean): URLSearchParams {
    const f = this.filters();
    const p = new URLSearchParams();
    if (f.q.trim()) p.set('q', f.q.trim());
    if (f.flags.length) p.set('f', f.flags.join(','));
    if (f.colors) p.set('colors', f.colors);
    if (f.complexity) p.set('complexity', f.complexity);
    if (f.folder) p.set('folder', f.folder);
    if (f.collection) p.set('collection', String(f.collection));
    if (f.license) p.set('license', f.license);
    if (f.commercial) p.set('commercial', f.commercial);
    for (const t of f.tags) p.append('tag', t);
    if (f.group) p.set('group', '1');
    if (ai) p.set('ai', '1');
    return p;
  }

  /** Keyword results are shown at once; those found from the picture are added afterwards. */
  async search(): Promise<void> {
    const number = ++this.request;
    this.loading.set(true);
    this.searchingPictures.set(false);
    try {
      const r = await this.call(this.http.get<Results>(`/api/drawings?${this.parameters(false)}`));
      if (number !== this.request) return;
      this.drawings.set(r.drawings);
      this.loading.set(false);
      if (this.filters().q.trim() && this.status()?.clip.installed !== false) {
        this.searchingPictures.set(true);
        const ai = await this.call(
          this.http.get<Results>(`/api/drawings?${this.parameters(true)}`),
        );
        if (number === this.request) this.drawings.set(ai.drawings);
      }
    } catch {
      // already reported by call()
    } finally {
      if (number === this.request) {
        this.loading.set(false);
        this.searchingPictures.set(false);
      }
    }
  }

  private async loadVocabulary(): Promise<void> {
    const list = await this.call(this.http.get<VocabularyEntry[]>('/api/vocabulary'));
    this.vocabulary.set(new Map(list.map(({ tag, label }) => [tag, label])));
  }

  private async loadLicenses(): Promise<void> {
    this.licenses.set(await this.call(this.http.get<License[]>('/api/licenses')));
  }

  async loadCollections(): Promise<void> {
    this.collections.set(await this.call(this.http.get<Collection[]>('/api/collections')));
  }

  /** @param name an existing collection, or a new one */
  async addToCollection(name: string, hashes: string[]): Promise<void> {
    const known = this.collections().find((c) => c.name.toLowerCase() === name.toLowerCase());
    const { id } =
      known ?? (await this.call(this.http.post<Collection>('/api/collections', { name })));
    await this.fillCollection(id, { add: hashes });
    this.message(this.language.t().addedToCollection(known?.name ?? name, hashes.length));
  }

  async removeFromCollection(id: number, hashes: string[]): Promise<void> {
    await this.fillCollection(id, { remove: hashes });
  }

  private async fillCollection(
    id: number,
    change: { add?: string[]; remove?: string[] },
  ): Promise<void> {
    await this.call(this.http.post(`/api/collections/${id}/drawings`, change));
    await this.loadCollections();
    const open = this.details()?.hash;
    if (open) void this.openDetails(open);
    if (this.filters().collection === id) void this.search();
  }

  async updateCollection(id: number, change: { name?: string; note?: string }): Promise<void> {
    try {
      await this.call(this.http.patch(`/api/collections/${id}`, change));
    } finally {
      // Also after a refused name: the field shows the saved one again.
      await this.loadCollections();
    }
  }

  async deleteCollection(id: number): Promise<void> {
    await this.call(this.http.delete(`/api/collections/${id}`, { body: {} }));
    if (this.filters().collection === id) this.change({ collection: '' });
    await this.loadCollections();
    const open = this.details()?.hash;
    if (open) void this.openDetails(open);
  }

  credits(id: number): Promise<(Origin & { name: string })[]> {
    return this.call(
      this.http.get<(Origin & { name: string })[]>(`/api/collections/${id}/credits`),
    );
  }

  async loadFacets(): Promise<void> {
    this.facets.set(await this.call(this.http.get<Facets>('/api/facets')));
  }

  async openDetails(hash: string): Promise<void> {
    this.details.set(await this.call(this.http.get<Details>(`/api/drawings/${hash}`)));
  }

  similar(hash: string): Promise<Pick<Drawing, 'hash' | 'background'>[]> {
    return this.call(
      this.http.get<Pick<Drawing, 'hash' | 'background'>[]>(`/api/drawings/${hash}/similar`),
    );
  }

  async update(hash: string, change: Change): Promise<void> {
    const details = await this.call(this.http.patch<Details>(`/api/drawings/${hash}`, change));
    if (this.details()?.hash === hash) this.details.set(details);
    this.drawings.update((l) =>
      l.map((d) => (d.hash === hash ? { ...d, favorite: details.favorite } : d)),
    );
    if (change.tags || change.origin) void this.loadFacets();
    if (change.origin) void this.loadCollections();
  }

  async open(hash: string, file: number, program: 'inkscape' | 'folder'): Promise<void> {
    await this.call(this.http.post(`/api/drawings/${hash}/open`, { file, program }));
    if (program === 'inkscape') this.message(this.language.t().openingInkscape);
  }

  async openLicenseText(id: number): Promise<void> {
    await this.call(this.http.post(`/api/license-texts/${id}/open`, {}));
  }

  /** The selection becomes the drawings on display. */
  selectAll(): void {
    this.selection.set(new Set(this.drawings().map((d) => d.hash)));
  }

  toggleSelection(hash: string): void {
    this.selection.update((s) => {
      const next = new Set(s);
      if (!next.delete(hash)) next.add(hash);
      return next;
    });
  }

  clearSelection(): void {
    this.selection.set(new Set());
  }

  async batchTags(action: 'add' | 'remove', tag: string): Promise<void> {
    const hashes = [...this.selection()];
    await this.call(this.http.post('/api/tags/batch', { hashes, [action]: [tag] }));
    const t = this.language.t();
    this.message((action === 'add' ? t.tagAdded : t.tagRemoved)(tag, hashes.length));
    this.afterBatch();
  }

  async batchOrigin(origin: Partial<Origin>, replace: boolean): Promise<void> {
    const hashes = [...this.selection()];
    await this.call(this.http.post('/api/origins/batch', { hashes, origin, replace }));
    this.message(this.language.t().originSaved(hashes.length));
    void this.loadCollections();
    this.afterBatch();
  }

  private afterBatch(): void {
    const open = this.details()?.hash;
    if (open) void this.openDetails(open);
    this.clearSelection();
    void this.loadFacets();
    void this.search();
  }

  async refresh(): Promise<void> {
    await this.call(this.http.post('/api/index', {}));
    void this.followStatus();
  }

  /** Follows the indexing and CLIP as long as they work, then reloads the gallery. */
  private async followStatus(): Promise<void> {
    let active = false;
    do {
      const status = await firstValueFrom(this.http.get<Status>('/api/status')).catch(() => null);
      if (!status) return;
      this.status.set(status);
      const still = status.index.running || status.clip.running;
      if (active && !still) {
        void this.loadFacets();
        void this.loadCollections();
        void this.search();
      }
      active = still;
      if (active) await new Promise((ok) => setTimeout(ok, 1500));
    } while (active);
  }

  message(text: string): void {
    this.snack.open(text, undefined, { duration: 2500 });
  }

  private async call<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (err) {
      const t = this.language.t();
      const { code, message } = (err instanceof HttpErrorResponse && err.error) || {};
      this.snack.open(t.errors[code] ?? message ?? t.serverSilent, t.ok, { duration: 6000 });
      throw err;
    }
  }
}
