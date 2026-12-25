import {
  CdkFixedSizeVirtualScroll,
  CdkVirtualForOf,
  CdkVirtualScrollViewport,
} from '@angular/cdk/scrolling';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { LanguageService } from './i18n/language.service';
import { LibraryService } from './library.service';
import { Drawing, thumbnail } from './models';

const MIN_WIDTH = 168;
const HEIGHT = 208;

/** Grid with virtual scrolling: only the visible rows are in the page. */
@Component({
  selector: 'app-gallery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CdkVirtualScrollViewport, CdkFixedSizeVirtualScroll, CdkVirtualForOf, MatIconModule],
  template: `
    <cdk-virtual-scroll-viewport [itemSize]="height" minBufferPx="600" maxBufferPx="1200">
      <div
        *cdkVirtualFor="let row of rows(); trackBy: rowKey"
        class="row"
        [style.height.px]="height"
      >
        @for (d of row; track d.hash) {
          <div
            class="card"
            [class.open]="lib.details()?.hash === d.hash"
            [class.chosen]="lib.selection().has(d.hash)"
          >
            <button
              type="button"
              class="view"
              (click)="click($event, d)"
              [attr.aria-label]="t().view(d.name)"
            >
              <span class="image" [class.dark]="d.background === 'dark'">
                @if (d.error) {
                  <mat-icon class="missing">broken_image</mat-icon>
                } @else {
                  <img [src]="thumbnail(d.hash)" alt="" loading="lazy" decoding="async" />
                }
              </span>
              <span class="name" [title]="d.name">{{ d.name }}</span>
            </button>
            <button
              type="button"
              class="check"
              role="checkbox"
              [attr.aria-checked]="lib.selection().has(d.hash)"
              [attr.aria-label]="t().select(d.name)"
              (click)="lib.toggleSelection(d.hash)"
            >
              <mat-icon>{{
                lib.selection().has(d.hash) ? 'check_circle' : 'radio_button_unchecked'
              }}</mat-icon>
            </button>
            <span class="badges">
              @if (d.favorite) {
                <mat-icon class="favorite" [attr.aria-label]="t().favorite">star</mat-icon>
              }
              @if (d.layers) {
                <span [title]="t().seriesFiles"><mat-icon>layers</mat-icon>{{ d.layers }}</span>
              }
              @if (d.by === 'picture') {
                <mat-icon [title]="t().foundFromPicture">image_search</mat-icon>
              }
            </span>
          </div>
        }
        @for (blank of blanks(row); track $index) {
          <div class="card blank"></div>
        }
      </div>
    </cdk-virtual-scroll-viewport>
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
    }
    cdk-virtual-scroll-viewport {
      height: 100%;
    }
    .row {
      display: flex;
      gap: 12px;
      padding: 6px 16px;
      box-sizing: border-box;
    }
    .card {
      position: relative;
      flex: 1 1 0;
      min-width: 0;
      border-radius: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-lowest);
      overflow: hidden;
    }
    .card.blank {
      visibility: hidden;
    }
    .card:hover {
      border-color: var(--mat-sys-primary);
    }
    .card.open,
    .card.chosen {
      outline: 2px solid var(--mat-sys-primary);
    }
    button {
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;
      padding: 0;
    }
    button:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .view {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
    }
    .image {
      flex: 1;
      min-height: 0;
      display: grid;
      place-items: center;
      padding: 10px;
      background: #fff;
    }
    .image.dark {
      background: #555;
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      min-height: 0;
    }
    .missing {
      color: #999;
    }
    .name {
      padding: 6px 10px;
      font: var(--mat-sys-body-small);
      text-align: left;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .check {
      position: absolute;
      top: 4px;
      left: 4px;
      opacity: 0;
      color: var(--mat-sys-primary);
      height: 24px;
    }
    .card:hover .check,
    .check:focus-visible,
    .chosen .check {
      opacity: 1;
    }
    .badges {
      position: absolute;
      top: 4px;
      right: 4px;
      display: flex;
      gap: 4px;
      font: var(--mat-sys-label-small);
      color: #444;
    }
    .badges > * {
      display: inline-flex;
      align-items: center;
      background: #fffc;
      border-radius: 9px;
      padding: 0 3px;
    }
    .badges mat-icon {
      font-size: 16px;
      width: 16px;
      height: 18px;
      line-height: 18px;
    }
    .badges .favorite {
      color: #b26a00;
    }
  `,
})
export class Gallery {
  protected readonly lib = inject(LibraryService);
  protected readonly t = inject(LanguageService).t;
  protected readonly height = HEIGHT;
  protected readonly thumbnail = thumbnail;
  private readonly width = signal(1000);
  private readonly viewport = viewChild.required(CdkVirtualScrollViewport);

  private readonly columns = computed(() =>
    Math.max(2, Math.floor((this.width() - 20) / (MIN_WIDTH + 12))),
  );
  protected readonly rows = computed(() => {
    const n = this.columns();
    const list = this.lib.drawings();
    return Array.from({ length: Math.ceil(list.length / n) }, (_, i) =>
      list.slice(i * n, i * n + n),
    );
  });

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const observer = new ResizeObserver(([e]) => {
      this.width.set(e.contentRect.width);
      this.viewport().checkViewportSize();
    });
    observer.observe(element);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
    effect(() => {
      this.lib.filters(); // new search: back to the top
      this.viewport().scrollToOffset(0);
    });
  }

  protected readonly rowKey = (_: number, row: Drawing[]) => row[0].hash;
  protected blanks = (row: Drawing[]) => Array(this.columns() - row.length).fill(0);

  protected click(e: MouseEvent, d: Drawing): void {
    if (e.ctrlKey || e.metaKey || this.lib.selection().size) this.lib.toggleSelection(d.hash);
    else void this.lib.openDetails(d.hash);
  }
}
