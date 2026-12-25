import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { LanguageService } from './i18n/language.service';
import { LibraryService } from './library.service';
import { CollectionField } from './collection-field';
import { DetailsPanel } from './details';
import { FiltersPanel } from './filters';
import { Gallery } from './gallery';
import { OriginDialog } from './origin-dialog';

const DAYS_WITHOUT_BACKUP = 7;

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    CollectionField,
    DetailsPanel,
    FiltersPanel,
    Gallery,
  ],
  template: `
    <header class="bar">
      <span class="brand">
        <picture>
          <source srcset="logo-dark.svg" media="(prefers-color-scheme: dark)" />
          <img src="logo-light.svg" alt="" width="40" height="40" />
        </picture>
        SVG Owl
      </span>
      <label class="search">
        <mat-icon>search</mat-icon>
        <input
          type="search"
          [placeholder]="t().searchPlaceholder"
          [attr.aria-label]="t().searchLabel"
          autofocus
          [ngModel]="lib.filters().q"
          (ngModelChange)="lib.change({ q: $event })"
        />
      </label>
      <button mat-button (click)="lib.refresh()" [disabled]="!!work()">
        <mat-icon>sync</mat-icon> {{ t().refresh }}
      </button>
      <button mat-button [matMenuTriggerFor]="languages" [attr.aria-label]="t().language">
        <mat-icon>translate</mat-icon> {{ language.current().toUpperCase() }}
      </button>
      <mat-menu #languages="matMenu">
        @for (l of language.all; track l.id) {
          <button mat-menu-item [attr.lang]="l.id" (click)="language.choose(l.id)">
            {{ l.name }}
          </button>
        }
      </mat-menu>
    </header>

    @if (lib.loading() || lib.searchingPictures() || work()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @for (n of notices(); track n) {
      <p class="notice"><mat-icon>warning</mat-icon> {{ n }}</p>
    }

    <main>
      <aside class="filters"><app-filters /></aside>
      <section>
        <div class="count" role="status">
          @if (lib.selection().size) {
            <strong>{{ t().selected(lib.selection().size) }}</strong>
            <input
              class="batch"
              list="known-tags"
              [placeholder]="t().tag"
              [attr.aria-label]="t().tagToChange"
              [ngModel]="batchTag()"
              (ngModelChange)="batchTag.set($event)"
              (keydown.enter)="batch('add')"
            />
            <datalist id="known-tags">
              @for (x of lib.facets().tags; track x.tag) {
                <option [value]="lib.tagLabel(x.tag)"></option>
              }
            </datalist>
            <button mat-button [disabled]="!batchTag().trim()" (click)="batch('add')">
              {{ t().add }}
            </button>
            <button mat-button [disabled]="!batchTag().trim()" (click)="batch('remove')">
              {{ t().remove }}
            </button>
            <button mat-button (click)="editOrigin()">{{ t().origin }}…</button>
            <app-collection-field [hashes]="chosen()" />
            @if (lib.filters().collection; as id) {
              <button mat-button (click)="removeFrom(id)">
                {{ t().removeFromCollection }}
              </button>
            }
            <button mat-button (click)="lib.selectAll()">{{ t().selectAll }}</button>
            <button mat-button (click)="lib.clearSelection()">{{ t().cancel }}</button>
          } @else {
            <span>{{ summary() }}</span>
            @if (lib.drawings().length) {
              <button mat-button (click)="lib.selectAll()">{{ t().selectAll }}</button>
            }
          }
          <span class="work">{{ work() }}</span>
        </div>
        @if (!lib.drawings().length && !lib.loading() && !lib.searchingPictures()) {
          <p class="empty">{{ t().noResult }}</p>
        }
        <app-gallery />
      </section>
      @if (lib.details()) {
        <aside class="details"><app-details /></aside>
      }
    </main>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100dvh;
    }
    .bar {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 10px 16px;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      font: var(--mat-sys-title-large);
      white-space: nowrap;
    }
    .brand img {
      display: block;
    }
    .search {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: 720px;
      margin: 0 auto;
      padding: 0 14px;
      height: 44px;
      border-radius: 22px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
    }
    .search:focus-within {
      outline: 2px solid var(--mat-sys-primary);
    }
    .search input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: 0;
      background: none;
      color: inherit;
      font: var(--mat-sys-body-large);
    }
    main {
      flex: 1;
      min-height: 0;
      display: flex;
    }
    aside {
      overflow-y: auto;
      flex: none;
      background: var(--mat-sys-surface-container-low);
    }
    .filters {
      width: 280px;
    }
    .details {
      width: 380px;
    }
    section {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    app-gallery {
      flex: 1;
      min-height: 0;
    }
    .count {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 8px;
      min-height: 48px;
      padding: 6px 16px;
      box-sizing: border-box;
    }
    .work {
      margin-left: auto;
      color: var(--mat-sys-on-surface-variant);
    }
    .batch {
      height: 32px;
      padding: 0 10px;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 8px;
      font: inherit;
    }
    app-collection-field {
      width: 250px;
    }
    .empty {
      padding: 32px 16px;
      text-align: center;
    }
    .notice {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      padding: 8px 16px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    @media (max-width: 1100px) {
      .filters {
        width: 230px;
      }
      .details {
        width: 320px;
      }
    }
  `,
})
export class App {
  protected readonly lib = inject(LibraryService);
  protected readonly language = inject(LanguageService);
  protected readonly t = this.language.t;
  private readonly dialog = inject(MatDialog);
  protected readonly batchTag = signal('');

  protected readonly chosen = computed(() => [...this.lib.selection()]);

  protected readonly summary = computed(() => {
    const list = this.lib.drawings();
    const pictures = list.filter((d) => d.by === 'picture').length;
    return pictures
      ? this.t().drawingsWithPictures(list.length, pictures)
      : this.t().drawings(list.length);
  });

  protected readonly work = computed(() => {
    const s = this.lib.status();
    if (s?.index.running)
      return s.index.total
        ? this.t().indexing(s.index.done, s.index.total)
        : this.t().checkingFolder;
    if (s?.clip.running) return this.t().analyzingPictures(s.clip.done, s.clip.total);
    return '';
  });

  protected readonly notices = computed(() => {
    const s = this.lib.status();
    if (!s) return [];
    const t = this.t();
    if (!s.folder) return [t.noFolder(s.configFile)];
    const notices: string[] = [];
    if (s.index.failed) notices.push(t.indexFailed(s.folder));
    if (s.clip.error) notices.push(t.clipFailed(s.clip.error));
    const b = s.backup;
    if (b && !b.ok) notices.push(t.backupFailed(b.message));
    else if (b?.lastSuccess) {
      const days = Math.floor((Date.now() - Date.parse(b.lastSuccess)) / 86_400_000);
      if (days > DAYS_WITHOUT_BACKUP) notices.push(t.backupOld(days));
    }
    return notices;
  });

  protected editOrigin(): void {
    this.dialog.open(OriginDialog, { width: '480px' });
  }

  /** The drawings leave the display: they do not stay selected. */
  protected async removeFrom(collection: number): Promise<void> {
    await this.lib.removeFromCollection(collection, this.chosen());
    this.lib.clearSelection();
  }

  protected batch(action: 'add' | 'remove'): void {
    const tag = this.batchTag().trim();
    if (!tag) return;
    void this.lib.batchTags(action, tag);
    this.batchTag.set('');
  }
}
