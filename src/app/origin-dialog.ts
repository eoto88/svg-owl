import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { LanguageService } from './i18n/language.service';
import { LibraryService } from './library.service';
import { NO_ORIGIN, Origin } from './models';
import { OriginForm } from './origin-form';

/** Origin of all the selected drawings. */
@Component({
  selector: 'app-origin-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatButtonModule, MatCheckboxModule, MatDialogModule, OriginForm],
  template: `
    <h2 mat-dialog-title>{{ t().originOf(count) }}</h2>
    <mat-dialog-content>
      <p>{{ t().originBatchHelp }}</p>
      <app-origin-form [origin]="origin()" (changed)="change($event)" />
      <mat-checkbox [ngModel]="replace()" (ngModelChange)="replace.set($event)">
        {{ t().replaceExisting }}
      </mat-checkbox>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>{{ t().cancel }}</button>
      <button mat-flat-button [disabled]="!filled()" (click)="apply()">{{ t().apply }}</button>
    </mat-dialog-actions>
  `,
  styles: `
    p {
      margin: 0 0 14px;
    }
    mat-checkbox {
      margin-top: 8px;
    }
  `,
})
export class OriginDialog {
  private readonly lib = inject(LibraryService);
  private readonly dialog = inject(MatDialogRef);
  protected readonly t = inject(LanguageService).t;
  protected readonly count = this.lib.selection().size;
  protected readonly origin = signal<Origin>(NO_ORIGIN);
  protected readonly replace = signal(false);
  private readonly entries = computed(() =>
    Object.fromEntries(Object.entries(this.origin()).filter(([, v]) => v.trim())),
  );
  protected readonly filled = computed(() => Object.keys(this.entries()).length > 0);

  protected change(change: Partial<Origin>): void {
    this.origin.update((o) => ({ ...o, ...change }));
  }

  protected async apply(): Promise<void> {
    await this.lib.batchOrigin(this.entries(), this.replace());
    this.dialog.close();
  }
}
