# Day 14: The bug I caught + the agent's fix

## What I found (manual keyboard check)

DevTools → Network → **Slow 3G**. Keyboard only: fill Author and Text, Tab to **Save quote**,
press **Enter**. After "Quote #N saved." appeared, I pressed **Tab** once.

**Focus jumped back to the top of the page.**

The 25 unit tests were all green. None of them checked where keyboard focus goes while saving.

## My fix request to the agent

> After a save, Tab jumps back to the top of the page. The Save button gets `[disabled]` while
> submitting, and Chrome drops focus from an element the moment it becomes disabled, so keyboard
> and screen-reader users lose their place. Keep the button focusable while saving, still block a
> double submit, apply the same fix to the login form, and add a regression test.

## Why it happened

My own brief said *"Use `[disabled]` only while submitting"*. That was a wrong assumption:
a disabled button can't keep focus. The double-submit protection never needed `disabled`,
because `submit()` already returns early while `state() === 'submitting'`.

## The agent's fix

### `quotes/quote-form/quote-form.ts`

```diff
-      <button type="submit" [disabled]="state() === 'submitting'">
+      <!-- aria-disabled, not disabled: a disabled button loses keyboard focus
+           (Tab then restarts at the top of the page). submit() ignores clicks
+           while saving, so there is still no double submit. -->
+      <button type="submit" [attr.aria-disabled]="state() === 'submitting' ? 'true' : null">
```

### `auth/login-form/login-form.ts` (same problem)

```diff
-      <button type="submit" [disabled]="submitting()">
+      <!-- aria-disabled, not disabled: keeps keyboard focus (see quote-form.ts). -->
+      <button type="submit" [attr.aria-disabled]="submitting() ? 'true' : null">
```

### `shared/form.css`

```diff
-button[type='submit']:hover:not(:disabled) { background: #4338ca; }
-button[type='submit']:disabled { opacity: 0.65; cursor: progress; }
+button[type='submit']:hover:not([aria-disabled='true']) { background: #4338ca; }
+button[type='submit'][aria-disabled='true'] { opacity: 0.65; cursor: progress; }
```

### New test in `quotes/quote-form/quote-form.spec.ts`

```ts
// Bug caught in manual verification: with [disabled], Chrome dropped focus
// from the button while saving, so the next Tab restarted at the top of the page.
it('keeps keyboard focus on the Save button while saving and after success', async () => {
  await fill(author(), 'Seneca');
  await fill(text(), VALID_TEXT);
  button().focus();
  await submit();

  expect(button().disabled).toBe(false);
  expect(button().getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button());

  http.expectOne('/api/quotes').flush({ id: 7, author: 'Seneca', text: VALID_TEXT, ownerId: 'u1' });
  await fixture.whenStable();

  expect(document.activeElement).toBe(button());
});
```

The tests that checked `button().disabled` now check `aria-disabled` instead.

**Limit of this test:** jsdom probably doesn't drop focus from a disabled element the way Chrome
does. So the test pins down the fix (the button is never `disabled`, and it gets `aria-disabled`
while saving). The proof that the real bug is gone is the browser re-check below.

## Re-check after the fix

- `npm test`: **26 passed** (25 + the new focus test).
- Browser, Slow 3G, keyboard only: after "Quote #N saved." **focus stays on Save quote**, and Tab
  moves to the next element.
- Enter pressed twice fast while saving: **only one POST** in the Network tab.
