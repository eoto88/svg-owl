import { Clipboard } from '@angular/cdk/clipboard';
import { ChangeDetectionStrategy, Component, inject, input, linkedSignal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { LanguageService } from './i18n/language.service';
import { LibraryService } from './library.service';
import { Collection } from './models';

/** The collection chosen in the filters: name, note, rights to check and credits. */
@Component({
  selector: 'app-collection-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule],
  template: `
    @let c = collection();
    @if (c.forbidden) {
      <button type="button" class="alert" (click)="lib.change({ commercial: 'no' })">
        {{ t().notForSale(c.forbidden) }}
      </button>
    }
    @if (c.unknown) {
      <button type="button" class="alert" (click)="lib.change({ commercial: 'unknown' })">
        {{ t().rightsUnknown(c.unknown) }}
      </button>
    }
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ t().collectionName }}</mat-label>
      <input
        matInput
        maxlength="100"
        [ngModel]="c.name"
        [ngModelOptions]="{ updateOn: 'blur' }"
        (ngModelChange)="rename($event)"
      />
    </mat-form-field>
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ t().note }}</mat-label>
      <textarea
        matInput
        rows="2"
        maxlength="5000"
        [ngModel]="c.note"
        [ngModelOptions]="{ updateOn: 'blur' }"
        (ngModelChange)="lib.updateCollection(c.id, { note: $event })"
      ></textarea>
    </mat-form-field>
    <div>
      <button mat-button [disabled]="!c.n" (click)="copyCredits()">
        <mat-icon>content_copy</mat-icon> {{ t().copyCredits }}
      </button>
      @if (deleting()) {
        <p>{{ t().deleteHelp }}</p>
        <button mat-button (click)="lib.deleteCollection(c.id)">{{ t().confirmDelete }}</button>
        <button mat-button (click)="deleting.set(false)">{{ t().cancel }}</button>
      } @else {
        <button mat-button (click)="deleting.set(true)">
          <mat-icon>delete</mat-icon> {{ t().delete }}
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: grid;
      gap: 10px;
    }
    .alert {
      padding: 8px 12px;
      border: 0;
      border-radius: 8px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
      font: var(--mat-sys-body-medium);
      text-align: left;
      cursor: pointer;
    }
    p {
      margin: 4px 0;
      font: var(--mat-sys-body-small);
    }
  `,
})
export class CollectionPanel {
  readonly collection = input.required<Collection>();
  protected readonly lib = inject(LibraryService);
  protected readonly t = inject(LanguageService).t;
  private readonly clipboard = inject(Clipboard);
  /** Another collection starts without the question. */
  protected readonly deleting = linkedSignal({
    source: () => this.collection().id,
    computation: () => false,
  });

  protected rename(name: string): void {
    if (name.trim()) void this.lib.updateCollection(this.collection().id, { name: name.trim() });
  }

  protected async copyCredits(): Promise<void> {
    const t = this.t();
    const list = await this.lib.credits(this.collection().id);
    const text = list
      .map((d) => {
        const known = [d.author, d.source, this.lib.licenseLabel(d.license)].filter(Boolean);
        return `${d.name}: ${d.credit || known.join(', ') || t.originUnknown}`;
      })
      .join('\n');
    this.lib.message(this.clipboard.copy(text) ? t.creditsCopied(list.length) : t.copyFailed);
  }
}
