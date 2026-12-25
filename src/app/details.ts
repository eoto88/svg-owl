import { Clipboard } from '@angular/cdk/clipboard';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { CollectionField } from './collection-field';
import { LanguageService } from './i18n/language.service';
import { LibraryService } from './library.service';
import { Drawing, FEATURES, Feature, Origin, thumbnail } from './models';
import { OriginForm } from './origin-form';

@Component({
  selector: 'app-details',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CollectionField,
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatChipsModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    OriginForm,
  ],
  template: `
    @if (lib.details(); as d) {
      <header>
        <h2>{{ name() }}</h2>
        <button
          mat-icon-button
          (click)="lib.update(d.hash, { favorite: !d.favorite })"
          [attr.aria-label]="d.favorite ? t().removeFavorite : t().addFavorite"
          [attr.aria-pressed]="d.favorite"
        >
          <mat-icon [class.favorite]="d.favorite">star</mat-icon>
        </button>
        <button mat-icon-button (click)="lib.details.set(null)" [attr.aria-label]="t().close">
          <mat-icon>close</mat-icon>
        </button>
      </header>

      <div class="preview" [class.dark]="d.features.background === 'dark'">
        @if (d.error) {
          <p>{{ t().noPreview(t().renderErrors[d.error] ?? d.error) }}</p>
        } @else {
          <img [src]="thumbnail(d.hash)" [alt]="name()" />
        }
      </div>

      @if (d.series.length) {
        <h3>{{ t().seriesLayers }}</h3>
        <div class="small">
          @for (s of d.series; track s.id) {
            <button
              type="button"
              [class.dark]="s.background === 'dark'"
              [class.current]="s.hash === d.hash"
              [title]="s.path"
              [attr.aria-label]="t().viewLayer(s.path)"
              (click)="lib.openDetails(s.hash)"
            >
              <img [src]="thumbnail(s.hash)" alt="" />
            </button>
          }
        </div>
      }

      <h3>{{ t().tags }}</h3>
      <mat-chip-set [attr.aria-label]="t().drawingTags">
        @for (x of accepted(); track x.tag) {
          <mat-chip (removed)="lib.update(d.hash, { tags: { remove: [x.tag] } })">
            {{ lib.tagLabel(x.tag) }}
            <button matChipRemove [attr.aria-label]="t().removeTag(lib.tagLabel(x.tag))">
              <mat-icon>cancel</mat-icon>
            </button>
          </mat-chip>
        }
      </mat-chip-set>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>{{ t().addTag }}</mat-label>
        <input
          matInput
          [ngModel]="newTag()"
          (ngModelChange)="newTag.set($event)"
          (keydown.enter)="add()"
          [matAutocomplete]="auto"
        />
        <mat-autocomplete #auto="matAutocomplete" (optionSelected)="add($event.option.value)">
          @for (x of proposals(); track x) {
            <mat-option [value]="lib.tagLabel(x)">{{ lib.tagLabel(x) }}</mat-option>
          }
        </mat-autocomplete>
      </mat-form-field>
      @if (suggested().length) {
        <p class="quiet">{{ t().suggested }}</p>
        @for (x of suggested(); track x.tag) {
          <div class="suggestion">
            <span>{{ lib.tagLabel(x.tag) }}</span>
            <button
              mat-icon-button
              (click)="lib.update(d.hash, { tags: { add: [x.tag] } })"
              [attr.aria-label]="t().accept(lib.tagLabel(x.tag))"
            >
              <mat-icon>check</mat-icon>
            </button>
            <button
              mat-icon-button
              (click)="lib.update(d.hash, { tags: { remove: [x.tag] } })"
              [attr.aria-label]="t().reject(lib.tagLabel(x.tag))"
            >
              <mat-icon>close</mat-icon>
            </button>
          </div>
        }
      }

      <h3>{{ t().collections }}</h3>
      @if (collections().length) {
        <mat-chip-set [attr.aria-label]="t().collections">
          @for (c of collections(); track c.id) {
            <mat-chip (removed)="lib.removeFromCollection(c.id, [d.hash])">
              {{ c.name }}
              <button matChipRemove [attr.aria-label]="t().removeTag(c.name)">
                <mat-icon>cancel</mat-icon>
              </button>
            </mat-chip>
          }
        </mat-chip-set>
      }
      <app-collection-field [hashes]="[d.hash]" [except]="d.collections" />

      <h3>{{ t().features }}</h3>
      @for (p of features; track p) {
        <div class="feature">
          <mat-checkbox
            [ngModel]="d.features[p]"
            (ngModelChange)="correct(p, $event)"
            [title]="t().hints[p]"
          >
            {{ t().flags[p] }}
          </mat-checkbox>
          @if (d.corrections[p] !== undefined) {
            <button mat-button (click)="correct(p, null)" [title]="t().backToEstimate">
              {{ t().corrected }}
            </button>
          }
        </div>
      }
      <p class="quiet">{{ measures() }}</p>

      <h3>
        {{ d.files.length > 1 ? t().copies(d.files.length) : t().file }}
      </h3>
      @for (f of d.files; track f.id) {
        <div class="file">
          <code>{{ f.path }}</code>
          <div>
            <button mat-button (click)="lib.open(d.hash, f.id, 'inkscape')">
              <mat-icon>draw</mat-icon> Inkscape
            </button>
            <button mat-button (click)="lib.open(d.hash, f.id, 'folder')">
              <mat-icon>folder_open</mat-icon> {{ t().folder }}
            </button>
            <button mat-button (click)="copy(f.fullPath)">
              <mat-icon>content_copy</mat-icon> {{ t().path }}
            </button>
          </div>
          @for (a of f.companions; track a) {
            <p class="quiet">{{ t().also(a) }}</p>
          }
        </div>
      }

      <h3>{{ t().origin }}</h3>
      <app-origin-form [origin]="d.origin" (changed)="lib.update(d.hash, { origin: $event })" />
      @if (d.series.length) {
        <p class="quiet">{{ t().originOfSeries }}</p>
      }
      @if (link(); as url) {
        <a mat-button [href]="url" target="_blank" rel="noopener noreferrer">
          <mat-icon>open_in_new</mat-icon> {{ t().openSource }}
        </a>
      }
      @if (hint(); as h) {
        <div class="suggestion">
          <span class="quiet">{{ t().foundInFile(h.text) }}</span>
          <button mat-button (click)="lib.update(d.hash, { origin: h.missing })">
            {{ t().use }}
          </button>
        </div>
      }
      @if (d.licenseTexts.length) {
        <p class="quiet">{{ t().licenseTexts }}</p>
        @for (l of d.licenseTexts; track l.id) {
          <button mat-button [title]="l.path" (click)="lib.openLicenseText(l.id)">
            <mat-icon>description</mat-icon> {{ l.path.split('/').at(-1) }}
          </button>
        }
      }

      <h3>{{ t().note }}</h3>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>{{ t().notePlaceholder }}</mat-label>
        <textarea
          matInput
          rows="3"
          maxlength="5000"
          [ngModel]="d.note"
          [ngModelOptions]="{ updateOn: 'blur' }"
          (ngModelChange)="lib.update(d.hash, { note: $event })"
        ></textarea>
      </mat-form-field>

      @if (similar().length) {
        <h3>{{ t().similar }}</h3>
        <div class="small">
          @for (s of similar(); track s.hash) {
            <button
              type="button"
              [class.dark]="s.background === 'dark'"
              (click)="lib.openDetails(s.hash)"
              [attr.aria-label]="t().viewSimilar"
            >
              <img [src]="thumbnail(s.hash)" alt="" loading="lazy" />
            </button>
          }
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      padding: 12px 16px 32px;
    }
    header {
      display: flex;
      align-items: center;
    }
    h2 {
      flex: 1;
      min-width: 0;
      margin: 0;
      font: var(--mat-sys-title-medium);
      overflow-wrap: anywhere;
    }
    h3 {
      font: var(--mat-sys-title-small);
      margin: 20px 0 6px;
    }
    .favorite {
      color: #b26a00;
    }
    .preview {
      background: #fff;
      border-radius: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      padding: 12px;
      margin-top: 8px;
    }
    .preview img {
      display: block;
      width: 100%;
      height: 280px;
      object-fit: contain;
    }
    .preview p {
      color: #444;
    }
    .dark {
      background: #555 !important;
    }
    .small {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(64px, 1fr));
      gap: 6px;
    }
    .small button {
      aspect-ratio: 1;
      padding: 5px;
      background: #fff;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      cursor: pointer;
    }
    .small button:hover,
    .small .current {
      border-color: var(--mat-sys-primary);
      box-shadow: 0 0 0 1px var(--mat-sys-primary);
    }
    .small img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    mat-chip-set {
      margin-bottom: 10px;
    }
    .quiet {
      margin: 6px 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      overflow-wrap: anywhere;
    }
    .suggestion {
      display: flex;
      align-items: center;
    }
    .suggestion span {
      flex: 1;
    }
    .feature {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: 40px;
    }
    .file {
      margin-bottom: 8px;
    }
    code {
      font-size: 12px;
      overflow-wrap: anywhere;
    }
  `,
})
export class DetailsPanel {
  protected readonly lib = inject(LibraryService);
  protected readonly t = inject(LanguageService).t;
  private readonly clipboard = inject(Clipboard);
  protected readonly features = FEATURES;
  protected readonly thumbnail = thumbnail;
  protected readonly newTag = signal('');
  protected readonly similar = signal<Pick<Drawing, 'hash' | 'background'>[]>([]);

  private readonly hash = computed(() => this.lib.details()?.hash);
  protected readonly name = computed(
    () => this.lib.details()?.files[0]?.path.split('/').at(-1)?.slice(0, -4) ?? '',
  );
  protected readonly accepted = computed(
    () => this.lib.details()?.tags.filter((x) => x.state === 'accepted') ?? [],
  );
  protected readonly suggested = computed(
    () => this.lib.details()?.tags.filter((x) => x.state === 'suggested') ?? [],
  );
  protected readonly proposals = computed(() => {
    const already = new Set(this.accepted().map((x) => x.tag));
    return this.lib
      .facets()
      .tags.map((x) => x.tag)
      .filter((tag) => !already.has(tag) && this.lib.tagMatches(tag, this.newTag()))
      .slice(0, 20);
  });
  protected readonly measures = computed(() => {
    const f = this.lib.details()?.features;
    if (!f?.paths) return '';
    const m = this.t().measures;
    const complexity = this.t().complexities[f.complexity ?? ''] ?? '';
    return [
      m.colors(f.colors ?? 0),
      m.paths(f.paths),
      m.nodes(f.nodes ?? 0),
      m.complexity(complexity.toLowerCase()),
      ...(f.layers ? [m.layers(f.layers)] : []),
      ...(f.text ? [m.text] : []),
      ...(f.bitmap ? [m.bitmap] : []),
    ].join(' · ');
  });

  protected readonly collections = computed(() => {
    const ids = this.lib.details()?.collections ?? [];
    return this.lib.collections().filter((c) => ids.includes(c.id));
  });
  /** Only web addresses become links. */
  protected readonly link = computed(() => {
    const source = this.lib.details()?.origin.source ?? '';
    return /^https?:\/\//i.test(source) && URL.canParse(source) ? source : null;
  });
  /** What the file says about itself, as long as it can fill an empty field. */
  protected readonly hint = computed(() => {
    const d = this.lib.details();
    const found = d?.features.origin;
    if (!d || !found) return null;
    const missing: Partial<Origin> = Object.fromEntries(
      Object.entries(found).filter(([field, v]) => v && !d.origin[field as keyof Origin]),
    );
    if (!Object.keys(missing).length) return null;
    if (missing.license && !d.origin.commercial)
      missing.commercial = this.lib.usualRights(missing.license);
    const text = [found.author, this.lib.licenseLabel(found.license), found.source]
      .filter(Boolean)
      .join(' · ');
    return { missing, text };
  });

  constructor() {
    effect(() => {
      const hash = this.hash();
      untracked(() => {
        this.similar.set([]);
        this.newTag.set('');
        if (hash)
          void this.lib.similar(hash).then(
            (l) => hash === this.hash() && this.similar.set(l),
            () => {},
          );
      });
    });
  }

  protected add(tag = this.newTag()): void {
    const hash = this.hash();
    if (!tag.trim() || !hash) return;
    void this.lib.update(hash, { tags: { add: [tag.trim()] } });
    // After the selection, Material puts the chosen value back in the field: empty it afterwards.
    setTimeout(() => this.newTag.set(''));
  }

  protected correct(feature: Feature, value: boolean | null): void {
    void this.lib.update(this.hash()!, { corrections: { [feature]: value } });
  }

  protected copy(path: string): void {
    this.lib.message(this.clipboard.copy(path) ? this.t().pathCopied : this.t().copyFailed);
  }
}
