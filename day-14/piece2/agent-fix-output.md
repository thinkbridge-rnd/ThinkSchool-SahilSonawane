# Day 14 Task 2: The bug I caught + the agent's fix

## What I found

The first `npm test` didn't even build:

```
X [ERROR] TS2774: This condition will always return true since this function is always defined.
    src/app/quotes/quote-form-signal/quote-form-signal.ts:197:10:
      197 │       if (fieldTree) {
```

## The wrong assumption

```ts
const fields: Record<string, FieldTree<string>> = { author: this.f.author, text: this.f.text };
...
const fieldTree = fields[key.toLowerCase()];
if (fieldTree) { /* put the error on the field */ } else { /* form-level error */ }
```

- `Record<string, FieldTree<string>>` tells TypeScript: **every** string key has a field.
- A `FieldTree` is a function, so TypeScript reports `if (fieldTree)` as "always true". The `else` branch,
  which shows unknown keys as a form-level error, is dead code as far as the types go.
- That's wrong for **my API**. `POST /api/quotes` can return 400 with
  `errors: { "Quote": ["Owner is required."] }` (from `Quote.Create` in the API), and `Quote` is not a form
  field.
- The agent assumed every 400 key maps to a field. The contract says otherwise.

## My fix request to the agent

> The build fails with TS2774. Your field lookup claims every server error key has a form field, but my
> API also returns `errors.Quote`, which has no field. Type the lookup so a missing key is possible, keep
> unknown keys as a form-level error, and make sure a test covers the `Quote` key.

## The agent's fix

```diff
-    const fields: Record<string, FieldTree<string>> = { author: this.f.author, text: this.f.text };
+    // Partial: a server key with no matching field ("Quote") returns undefined.
+    const fields: Partial<Record<string, FieldTree<string>>> = { author: this.f.author, text: this.f.text };
```

The existing test covers it:

```ts
it('failed submit, unknown 400 key: form-level error', async () => {
  await fillValidAndSubmit();
  http.expectOne('/api/quotes').flush(
    { title: 'Quote validation failed.', errors: { Quote: ['Owner is required.'] } },
    { status: 400, statusText: 'Bad Request' },
  );
  await settle();
  expect(root.querySelector('[role="alert"]')?.textContent).toContain('Owner is required.');
});
```

## Re-check after the fix

- `npm test`: **40 passed** (piece 1's 26 + 14 new Signal Forms tests).
- Real API, real 400: I temporarily set `AUTHOR_MIN = 1`, saved Author `a`, and got the API's own
  message under the Author field. Then I set it back to `2`.

## Lesson

Strict TypeScript caught this one before it ran, but the mistake underneath was about the **contract**,
not syntax. Without `strict`, the code would have run fine, and the types would have kept claiming
something the API doesn't guarantee.
