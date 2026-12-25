import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { LanguageService } from './i18n/language.service';
import { LibraryService } from './library.service';
import { COMMERCIAL, Origin } from './models';

/** Fields of an origin, for one drawing or for a selection. */
@Component({
  selector: 'app-origin-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ t().author }}</mat-label>
      <input
        matInput
        maxlength="200"
        [ngModel]="origin().author"
        [ngModelOptions]="{ updateOn: 'blur' }"
        (ngModelChange)="emit({ author: $event })"
      />
    </mat-form-field>
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ t().source }}</mat-label>
      <input
        matInput
        maxlength="1000"
        [placeholder]="t().sourcePlaceholder"
        [ngModel]="origin().source"
        [ngModelOptions]="{ updateOn: 'blur' }"
        (ngModelChange)="emit({ source: $event })"
      />
    </mat-form-field>
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ t().license }}</mat-label>
      <input
        matInput
        maxlength="200"
        [ngModel]="license()"
        [ngModelOptions]="{ updateOn: 'blur' }"
        (ngModelChange)="setLicense($event)"
        [matAutocomplete]="auto"
      />
      <mat-autocomplete #auto="matAutocomplete" (optionSelected)="setLicense($event.option.value)">
        @for (l of lib.licenses(); track l.id) {
          <mat-option [value]="lib.licenseLabel(l.id)">{{ lib.licenseLabel(l.id) }}</mat-option>
        }
      </mat-autocomplete>
    </mat-form-field>
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ t().commercial }}</mat-label>
      <mat-select [ngModel]="origin().commercial" (ngModelChange)="emit({ commercial: $event })">
        <mat-option value="">{{ t().commercialChoices.unknown }}</mat-option>
        @for (c of choices; track c) {
          <mat-option [value]="c">{{ t().commercialChoices[c] }}</mat-option>
        }
      </mat-select>
    </mat-form-field>
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ t().credit }}</mat-label>
      <input
        matInput
        maxlength="1000"
        [placeholder]="t().creditPlaceholder"
        [ngModel]="origin().credit"
        [ngModelOptions]="{ updateOn: 'blur' }"
        (ngModelChange)="emit({ credit: $event })"
      />
    </mat-form-field>
  `,
  styles: `
    :host {
      display: grid;
      gap: 10px;
    }
  `,
})
export class OriginForm {
  readonly origin = input.required<Origin>();
  readonly changed = output<Partial<Origin>>();

  protected readonly lib = inject(LibraryService);
  protected readonly t = inject(LanguageService).t;
  protected readonly choices = COMMERCIAL;
  protected readonly license = computed(() => this.lib.licenseLabel(this.origin().license));

  /** Only what differs: a field may report the same value twice (choice, then blur). */
  protected emit(change: Partial<Origin>): void {
    const before = this.origin();
    const keys = Object.keys(change) as (keyof Origin)[];
    if (keys.some((k) => change[k] !== before[k])) this.changed.emit(change);
  }

  protected setLicense(typed: string): void {
    const license = this.lib.licenseId(typed);
    const before = this.origin();
    if (license === before.license) return;
    // The usual rights of a known license are filled in, and leave with it.
    const usual = this.lib.usualRights(license);
    const untouched = before.commercial === this.lib.usualRights(before.license);
    this.emit(usual || untouched ? { license, commercial: usual } : { license });
  }
}
