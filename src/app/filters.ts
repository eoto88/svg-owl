import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { CollectionPanel } from './collection-panel';
import { LanguageService } from './i18n/language.service';
import { LibraryService } from './library.service';
import { COMMERCIAL, FEATURES, Flag, OTHER_FLAGS } from './models';

const SHORT_LIST = 24;

@Component({
  selector: 'app-filters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CollectionPanel,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatChipsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  template: `
    <header>
      <h2>{{ t().filters }}</h2>
      @if (lib.activeFilters()) {
        <button mat-button (click)="lib.reset()">
          {{ t().clear(lib.activeFilters()) }}
        </button>
      }
    </header>

    <mat-slide-toggle [ngModel]="f().group" (ngModelChange)="lib.change({ group: $event })">
      {{ t().groupLayers }}
    </mat-slide-toggle>

    @if (lib.collections().length) {
      <div class="fields">
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>{{ t().collection }}</mat-label>
          <mat-select
            [ngModel]="f().collection"
            (ngModelChange)="lib.change({ collection: $event })"
          >
            <mat-option value="">{{ t().all }}</mat-option>
            @for (c of lib.collections(); track c.id) {
              <mat-option [value]="c.id">{{ c.name }} ({{ c.n }})</mat-option>
            }
          </mat-select>
        </mat-form-field>
        @if (collection(); as c) {
          <app-collection-panel [collection]="c" />
        }
      </div>
    }

    <h3>{{ t().features }}</h3>
    @for (p of features; track p) {
      <mat-checkbox
        [ngModel]="f().flags.includes(p)"
        (ngModelChange)="toggle(p, $event)"
        [title]="t().hints[p]"
      >
        {{ t().flags[p] }}
      </mat-checkbox>
    }

    <div class="fields">
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>{{ t().colors }}</mat-label>
        <mat-select [ngModel]="f().colors" (ngModelChange)="lib.change({ colors: $event })">
          <mat-option value="">{{ t().all }}</mat-option>
          <mat-option value="one">{{ t().colorChoices.one }}</mat-option>
          <mat-option value="few">{{ t().colorChoices.few }}</mat-option>
          <mat-option value="many">{{ t().colorChoices.many }}</mat-option>
        </mat-select>
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>{{ t().complexity }}</mat-label>
        <mat-select [ngModel]="f().complexity" (ngModelChange)="lib.change({ complexity: $event })">
          <mat-option value="">{{ t().all }}</mat-option>
          <mat-option value="simple">{{ t().complexities['simple'] }}</mat-option>
          <mat-option value="medium">{{ t().complexities['medium'] }}</mat-option>
          <mat-option value="complex">{{ t().complexities['complex'] }}</mat-option>
        </mat-select>
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>{{ t().folder }}</mat-label>
        <mat-select [ngModel]="f().folder" (ngModelChange)="lib.change({ folder: $event })">
          <mat-option value="">{{ t().allFolders }}</mat-option>
          @for (d of lib.facets().folders; track d.folder) {
            <mat-option [value]="d.folder">{{ d.folder }} ({{ d.n }})</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>{{ t().license }}</mat-label>
        <mat-select [ngModel]="f().license" (ngModelChange)="lib.change({ license: $event })">
          <mat-option value="">{{ t().all }}</mat-option>
          @for (l of licenses(); track l.license) {
            <mat-option [value]="l.license"
              >{{ lib.licenseLabel(l.license) }} ({{ l.n }})</mat-option
            >
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>{{ t().commercial }}</mat-label>
        <mat-select [ngModel]="f().commercial" (ngModelChange)="lib.change({ commercial: $event })">
          <mat-option value="">{{ t().allChoices }}</mat-option>
          @for (c of commercial; track c) {
            <mat-option [value]="c">{{ t().commercialChoices[c] }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>

    <h3>{{ t().themesAndTags }}</h3>
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ t().findTag }}</mat-label>
      <input matInput [ngModel]="typed()" (ngModelChange)="typed.set($event)" />
    </mat-form-field>
    <mat-chip-listbox
      multiple
      [attr.aria-label]="t().tags"
      [ngModel]="f().tags"
      (ngModelChange)="lib.change({ tags: $event ?? [] })"
    >
      @for (item of tags(); track item.tag) {
        <mat-chip-option [value]="item.tag"
          >{{ lib.tagLabel(item.tag) }} <small>{{ item.n }}</small></mat-chip-option
        >
      }
    </mat-chip-listbox>
    @if (more()) {
      <button mat-button (click)="showAll.set(true)">{{ t().moreTags(more()) }}</button>
    }

    <h3>{{ t().other }}</h3>
    @for (o of others; track o) {
      <mat-checkbox [ngModel]="f().flags.includes(o)" (ngModelChange)="toggle(o, $event)">
        {{ t().flags[o] }}
      </mat-checkbox>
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
      justify-content: space-between;
      min-height: 40px;
    }
    h2 {
      font: var(--mat-sys-title-medium);
      margin: 0;
    }
    h3 {
      font: var(--mat-sys-title-small);
      margin: 20px 0 4px;
    }
    .fields {
      display: grid;
      gap: 10px;
      margin-top: 12px;
    }
    mat-chip-listbox {
      margin-top: 10px;
    }
    small {
      opacity: 0.65;
      margin-left: 2px;
    }
  `,
})
export class FiltersPanel {
  protected readonly lib = inject(LibraryService);
  private readonly language = inject(LanguageService);
  protected readonly t = this.language.t;
  protected readonly f = this.lib.filters;
  protected readonly features = FEATURES;
  protected readonly collection = computed(() =>
    this.lib.collections().find((c) => c.id === this.f().collection),
  );
  protected readonly others = OTHER_FLAGS;
  protected readonly commercial = [...COMMERCIAL, 'unknown'] as const;
  /** The chosen license stays in the list, even when no drawing has it any more. */
  protected readonly licenses = computed(() => {
    const list = this.lib.facets().licenses;
    const { license } = this.f();
    return !license || list.some((l) => l.license === license)
      ? list
      : [...list, { license, n: 0 }];
  });
  protected readonly typed = signal('');
  protected readonly showAll = signal(false);

  private readonly matching = computed(() => {
    const list = this.lib.facets().tags.filter((x) => this.lib.tagMatches(x.tag, this.typed()));
    const collator = new Intl.Collator(this.language.current());
    return this.typed() || this.showAll()
      ? list.sort((a, b) => collator.compare(this.lib.tagLabel(a.tag), this.lib.tagLabel(b.tag)))
      : list.sort((a, b) => b.n - a.n);
  });
  protected readonly tags = computed(() => {
    const visible =
      this.typed() || this.showAll() ? this.matching() : this.matching().slice(0, SHORT_LIST);
    // A chosen tag always stays visible, so that it can be removed.
    const missing = this.f().tags.filter((tag) => !visible.some((v) => v.tag === tag));
    return [...missing.map((tag) => ({ tag, n: this.count(tag) })), ...visible];
  });
  protected readonly more = computed(() =>
    this.typed() || this.showAll() ? 0 : Math.max(0, this.matching().length - SHORT_LIST),
  );

  private count(tag: string): number {
    return this.lib.facets().tags.find((x) => x.tag === tag)?.n ?? 0;
  }

  protected toggle(flag: Flag, active: boolean): void {
    const others = this.f().flags.filter((o) => o !== flag);
    this.lib.change({ flags: active ? [...others, flag] : others });
  }
}
