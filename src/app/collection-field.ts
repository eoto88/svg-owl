import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule, MatAutocompleteTrigger } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { LanguageService } from './i18n/language.service';
import { LibraryService } from './library.service';
import { fold } from './models';

/** Adds drawings to a collection, chosen in the list or created from its name. */
@Component({
  selector: 'app-collection-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  template: `
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ t().addToCollection }}</mat-label>
      <input
        matInput
        maxlength="100"
        [placeholder]="t().collectionName"
        [ngModel]="name()"
        (ngModelChange)="name.set($event)"
        (keydown.enter)="enter(trigger)"
        [matAutocomplete]="auto"
        #trigger="matAutocompleteTrigger"
      />
      <button
        mat-icon-button
        matSuffix
        [disabled]="!name().trim()"
        (click)="add()"
        [attr.aria-label]="t().add"
      >
        <mat-icon>add</mat-icon>
      </button>
      <mat-autocomplete #auto="matAutocomplete">
        @for (c of proposals(); track c.id) {
          <mat-option [value]="c.name">{{ c.name }}</mat-option>
        }
      </mat-autocomplete>
    </mat-form-field>
  `,
  styles: `
    mat-form-field {
      width: 100%;
    }
  `,
})
export class CollectionField {
  readonly hashes = input.required<string[]>();
  /** Collections that are not worth proposing. */
  readonly except = input<number[]>([]);

  private readonly lib = inject(LibraryService);
  protected readonly t = inject(LanguageService).t;
  protected readonly name = signal('');
  protected readonly proposals = computed(() =>
    this.lib
      .collections()
      .filter((c) => !this.except().includes(c.id) && fold(c.name).includes(fold(this.name()))),
  );

  /** On a choice highlighted in the list, Enter only fills the field. */
  protected enter(trigger: MatAutocompleteTrigger): void {
    if (trigger.activeOption) return;
    trigger.closePanel();
    void this.add();
  }

  protected async add(): Promise<void> {
    const name = this.name().trim();
    if (!name) return;
    this.name.set('');
    await this.lib.addToCollection(name, this.hashes());
  }
}
