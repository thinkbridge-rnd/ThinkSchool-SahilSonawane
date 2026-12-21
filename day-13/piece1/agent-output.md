I've added the quote list component and wired it into the app. I haven't built or run it, because you run the commands yourself. The app is still zoneless: there's no zone.js and no `provideZoneChangeDetection`. Your existing `proxy.conf.json` is already set up in [angular.json](day-13/piece1/quotes-ui/angular.json), so the code only uses the relative URL `/api/quotes`.

### New: [src/app/quote.ts](day-13/piece1/quotes-ui/src/app/quote.ts)
```ts
export interface Quote {
  id: number;
  author: string;
  text: string;
  ownerId: string;
}
```

### New: [src/app/quotes.service.ts](day-13/piece1/quotes-ui/src/app/quotes.service.ts)
```ts
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Quote } from './quote';

@Injectable({ providedIn: 'root' })
export class QuotesService {
  private readonly http = inject(HttpClient);

  getQuotes(page: number, size: number): Observable<Quote[]> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.http.get<Quote[]>('/api/quotes', { params });
  }
}
```

### New: [src/app/quote-list.ts](day-13/piece1/quotes-ui/src/app/quote-list.ts)
```ts
import { Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Quote } from './quote';
import { QuotesService } from './quotes.service';

@Component({
  selector: 'app-quote-list',
  template: `
    <section>
      <h1>Quotes</h1>

      <label>
        Filter by author:
        <input
          type="text"
          [value]="authorFilter()"
          (input)="authorFilter.set($any($event.target).value)"
          placeholder="e.g. Twain"
        />
      </label>

      <div class="pager">
        <button type="button" (click)="previous()" [disabled]="page() === 1 || loading()">
          Previous
        </button>
        <span>Page {{ page() }}</span>
        <button type="button" (click)="next()" [disabled]="loading()">Next</button>
      </div>

      @if (loading()) {
        <p>Loading...</p>
      } @else if (error()) {
        <p class="error">{{ error() }}</p>
      } @else {
        <p>Showing {{ visibleCount() }} of {{ quotes().length }} on this page</p>
        <ul>
          @for (q of visibleQuotes(); track q.id) {
            <li>
              <strong>{{ q.author }}</strong>: {{ q.text }}
            </li>
          } @empty {
            <li>No quotes match.</li>
          }
        </ul>
      }
    </section>
  `,
  styles: `
    .pager { display: flex; gap: 0.75rem; align-items: center; margin: 1rem 0; }
    .error { color: #b00020; }
  `,
})
export class QuoteList {
  private readonly quotesService = inject(QuotesService);
  private readonly size = 10;

  readonly quotes = signal<Quote[]>([]);
  readonly authorFilter = signal('');
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly visibleQuotes = computed(() => {
    const filter = this.authorFilter().trim().toLowerCase();
    const all = this.quotes();
    return filter ? all.filter(q => q.author.toLowerCase().includes(filter)) : all;
  });

  readonly visibleCount = computed(() => this.visibleQuotes().length);

  constructor() {
    this.load();
  }

  previous(): void {
    if (this.page() > 1) {
      this.page.update(p => p - 1);
      this.load();
    }
  }

  next(): void {
    this.page.update(p => p + 1);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.quotesService.getQuotes(this.page(), this.size).subscribe({
      next: quotes => {
        this.quotes.set(quotes);
        this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.quotes.set([]);
        this.error.set(`Could not load quotes (HTTP ${err.status || 'network error'}).`);
        this.loading.set(false);
      },
    });
  }
}
```

### Changed: [src/app/app.config.ts](day-13/piece1/quotes-ui/src/app/app.config.ts)
```ts
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(),
  ]
};
```

### Changed: [src/app/app.html](day-13/piece1/quotes-ui/src/app/app.html)
```html
<app-quote-list />
```

### Changed: [src/app/app.ts](day-13/piece1/quotes-ui/src/app/app.ts)
```ts
import { Component } from '@angular/core';
import { QuoteList } from './quote-list';

@Component({
  selector: 'app-root',
  imports: [QuoteList],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {}
```
I had to change `app.ts` as well: `App` needs `QuoteList` in its `imports` to render the tag. I also removed the unused `title` signal.

**Other things to know:**
- **Your existing test will fail:** [app.spec.ts](day-13/piece1/quotes-ui/src/app/app.spec.ts) still checks for an `h1` saying "Hello, quotes-ui". The test setup also doesn't provide `HttpClient`, which `QuoteList` now needs. I didn't change the spec because it wasn't in your list. If you want, I can update it to use `provideHttpClient()` and `provideHttpClientTesting()`.
- **Paging:** I disable both buttons while a page is loading, so double-clicks don't send overlapping requests. Going past the last page returns `[]`, which shows "No quotes match."
- **Errors:** a failed request clears the list and shows the HTTP status, for example "Could not load quotes (HTTP 400)."

To try it, start the API, then run:
```
cd day-13/piece1/quotes-ui
npm start
```
I replaced the `styles` block in [quote-list.ts](day-13/piece1/quotes-ui/src/app/quote-list.ts). I didn't touch the template or the TypeScript, and I haven't run the app to look at it.

```ts
  styles: `
    :host {
      display: block;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      color: #1f2328;
    }

    section {
      max-width: 720px;
      margin: 2rem auto;
      padding: 0 1rem;
    }

    h1 {
      font-size: 1.75rem;
      margin: 0 0 1.25rem;
    }

    label {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      font-size: 0.9rem;
      color: #57606a;
    }

    input {
      font: inherit;
      color: #1f2328;
      padding: 0.5rem 0.75rem;
      border: 1px solid #d0d7de;
      border-radius: 6px;
    }

    input:focus {
      outline: none;
      border-color: #0969da;
      box-shadow: 0 0 0 3px rgba(9, 105, 218, 0.2);
    }

    .pager {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      margin: 1rem 0;
    }

    button {
      font: inherit;
      padding: 0.45rem 1rem;
      border: 1px solid #d0d7de;
      border-radius: 6px;
      background: #f6f8fa;
      color: #1f2328;
      cursor: pointer;
    }

    button:hover:not(:disabled) {
      background: #eaeef2;
    }

    button:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    p {
      color: #57606a;
      font-size: 0.9rem;
    }

    ul {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    li {
      padding: 1rem 1.25rem;
      border: 1px solid #d0d7de;
      border-radius: 8px;
      background: #fff;
      line-height: 1.5;
    }

    li strong {
      display: block;
      margin-bottom: 0.25rem;
    }

    li:not(:has(strong)) {
      color: #57606a;
      font-style: italic;
      text-align: center;
    }

    .error {
      color: #b00020;
    }
  `,
```

- **Author line:** `li strong { display: block }` puts the author on its own line without changing the markup.
- **Disabled buttons:** they fade to 45% opacity, show a not-allowed cursor and get no hover change.
- **"No quotes match.":** it still appears as a card, but grey, italic and centred, so it doesn't look like a quote. The rule picks the item that has no `<strong>` inside it.

**Decision for you:** each quote's text line will start with a stray ": ". The template has `<strong>{{ q.author }}</strong>: {{ q.text }}`, and once the author moves to its own line, the colon goes down with the text. CSS can't hide that colon without also hiding the quote text. The fix is a markup-only change on that one line in the template, with no logic involved:

```html
<strong>{{ q.author }}</strong>{{ q.text }}
```

Do you want me to make that change?