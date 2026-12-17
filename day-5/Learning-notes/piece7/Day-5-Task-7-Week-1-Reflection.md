# Week 1 reflection, written after the live smoke test

Smoke-test report: [`piece6/evidence/smoke-test.md`](../../piece6/evidence/smoke-test.md)
(12 Dec first run; 17 Dec fix and re-run: **39 of 39 checks passed**, including creating,
collecting and deleting a quote, and a real Entra sign-in).

## 1. What did AI accelerate the most?

The Day 1 refactor of the 300-line `OrderController`. With Claude Code I split the god method
into Controller, Service and Repository layers, made it async with cancellation tokens, moved
promotions into a strategy pattern, and added unit and integration tests in about an hour.
By hand that would have taken me a day. AI also generated the deliberately bad original from my
prompt, so I studied smells I had chosen myself. On Day 5 it helped me turn a few manual curl calls
into a repeatable smoke script that now runs 39 checks with trace IDs.

## 2. Where did AI suggest something subtly wrong, and how did I catch it?

**The suggestion:** during the refactor, the AI put `[Route("api/[controller]")]` on the new
`OrderController`. It looks like the standard convention, but `[controller]` is replaced by the class
name, so the public route silently changed from `POST /api/orders` to `POST /api/Order`. The
integration test written in the same step called `/api/Order`, so the test and the bug moved together
and CI stayed green.

**How it was caught:** honestly, I did not catch it; my mentor did in review. I then proved it with
one test run three ways. Against the original controller it failed because shipping was saved as 8.99
instead of 0. Against my refactor it failed with 404, because `/api/orders` no longer existed. After
the fix it passed, along with the other 12 tests.

**What I changed:** I restored `[Route("api/orders")]`. The integration test now calls the exact route
clients use, and it checks the **saved** order in the database (`Shipping == 0` with `FREESHIP`),
not only the response.

**Lesson:** a refactor must not change the public contract, and a test generated together with the
code can share the code's mistake.

## 3. Weakest competency: "Don't ship what you can't explain"

I shipped the `can-edit-quotes` policy without being able to explain which real token could pass it.
The answer was **none**. Login tokens had no `quotes.write` scope, and Entra puts scopes in `scp`, not
`scope`. All 197 tests were green because a test helper built tokens by hand. Only the live smoke test
showed that nobody could create a quote. The fix took two small changes and one new test that logs in
through `/api/auth/login`.

**My plan before Week 2 (by Sunday 20 Dec):**
1. Apply the same rule to the open collection endpoints (finding 2). Add `RequireAuthorization()`, take
   the owner from the token instead of the request body, add one test that uses a real login token,
   then redeploy and re-run the smoke test.
2. From now on, before merging any AI-written change, write one sentence in the PR on what changes
   for callers (route, status codes, required claims) and which test proves it.

## 4. What surprised me about the pace?

Building was fast, but verifying was not. Each piece worked on its own and the tests passed. The real
problems sat between the pieces: no users in production, no token that could create a quote, open
collection endpoints, and a 59-second cold start. Even this week's fix showed it. The code change was
small, but proving it live took an Entra app-registration change, a deploy that left the API unreachable
for several minutes, and a 39-step smoke run. AI made writing code cheap, so checking it became the
real work.

## Delivery

Emailed to sai@zpqv.com with the subject **[Sahil Sonawane] week-1 reflection** on
`<date and time sent>`.
