import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, firstValueFrom } from 'rxjs';
import { LanguageService } from './i18n/language.service';
import {
  Change,
  Details,
  Drawing,
  Facets,
  Filters,
  NO_FILTERS,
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
  readonly facets = signal<Facets>({ tags: [], folders: [] });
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
    void this.loadFacets();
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
    if (change.tags) void this.loadFacets();
  }

  async open(hash: string, file: number, program: 'inkscape' | 'folder'): Promise<void> {
    await this.call(this.http.post(`/api/drawings/${hash}/open`, { file, program }));
    if (program === 'inkscape') this.message(this.language.t().openingInkscape);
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
