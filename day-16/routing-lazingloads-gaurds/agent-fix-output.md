# Day 16 Task 1: the bug I caught and made the agent fix

## What I saw

On the quote list I clicked **Next →** to page 2, opened a quote, then pressed the browser **Back** button.
The list came back on **page 1**, not page 2. The Network tab showed `GET /api/quotes?page=1&size=10`
instead of `page=2`.

All 73 tests were green, and the build showed the lazy chunks, so nothing automated caught this.

## The wrong assumption

The agent kept the current page as local state inside the list component:

```ts
// quote-list.ts (first version)
readonly page = signal(1);
constructor() { this.load(); }
next(): void { this.page.update(p => p + 1); this.load(); }
```

That worked on Day 15, when the app was one screen and the list was never destroyed. With routing it's wrong:
opening `/quotes/5` **destroys** the list page, and Back creates a **new** one, so `page` starts at 1 again.
The page number belongs to the API's own contract, `GET /api/quotes?page=N&size=N`, but it wasn't part of the
route.

## My request

> Back from a quote detail resets the list to page 1, because the page number is a signal inside QuoteList and
> the router recreates the component. Put the page in the URL as a query param (/quotes?page=2), the same
> `page` the API takes in GET /api/quotes?page=N&size=N. Invalid values (abc, 0, -1) fall back to 1. Keep the
> list's look the same. Add a regression test.

## The fix

**`quote-list-page.ts`**: the routed page owns the page number, read from the URL:
```ts
/** ?page=2 → 2. Missing or not a whole number ≥ 1 (abc, 0, -1) → 1. */
export function parsePage(raw: string | undefined): number {
  return raw && /^\d+$/.test(raw) && Number(raw) >= 1 ? Number(raw) : 1;
}

readonly page = input<string>();                       // bound from ?page= by withComponentInputBinding()
readonly pageNumber = computed(() => parsePage(this.page()));

onPageChange(page: number): void {
  this.router.navigate(['/quotes'], { queryParams: { page } });   // a new history entry per page
}
```
```html
<app-quote-list [page]="pageNumber()" (pageChange)="onPageChange($event)" />
```

**`quote-list.ts`**: the list no longer owns the page. It receives it and loads whenever it changes:
```diff
- readonly page = signal(1);
+ readonly page = input(1);
+ readonly pageChange = output<number>();

- constructor() { this.load(); }
+ constructor() {
+   effect(() => {
+     const page = this.page();
+     untracked(() => this.load(page));
+   });
+ }

- next(): void { this.page.update(p => p + 1); this.load(); }
+ next(): void { this.pageChange.emit(this.page() + 1); }

  private load(page: number): void {
+   this.request?.unsubscribe();   // quick Back/Forward: a late answer can't overwrite this page
    ...
  }
```

## Tests added (app.spec.ts)

- `/quotes?page=2` → `GET /api/quotes?page=2`, and the list shows "Page 2".
- Clicking **Next →** on a full page writes `?page=2` to the URL and loads page 2.

## Re-check

- `npm test` → **75 passed** (73 + 2).
- In the browser: Next → the address bar shows `/quotes?page=2`; open a quote → Back → **page 2**.
- A bonus from putting the page in the URL: browser Back now steps back through list pages too.
