# Day 17: quotes-ui on Azure Static Web Apps, calling my Week-1 API with no stored secret

**Live URL:** https://white-tree-0f97c7500.3.azurestaticapps.net
(custom domain: not added. The SWA supports one; I deferred it and say so here.)

## What is deployed

```
Browser ── https://white-tree-0f97c7500.3.azurestaticapps.net ──► Azure Static Web Apps (Standard)
                                                                   swa-thinkschool-quotes
           /, /login, /quotes, /quotes/5  → Angular files (global CDN, navigationFallback → index.html)
           /api/*  ── linked backend (SWA-managed trust, no client secret) ──► quotes-api (Container App)
                                                                                day-5/piece6/QuotesApi
                                                                                Central India, HTTPS-only
GitHub Actions ── OIDC ──► managed identity id-github-swa-deploy ──► reads the SWA deploy token at run time
```

| Piece | Value |
|---|---|
| Frontend | `day-17/swa-deploy/quotes-ui` (copy of Day 16 Task 2: Angular 21.2, zoneless, signal store) |
| SWA | `swa-thinkschool-quotes`, **Standard** plan (needed for a linked backend), resource group `rg-thinkschool-quotes` |
| Week-1 API | Container App `quotes-api` from `day-5/piece6` (azd env `thinkschool-quotes`), now linked to the SWA |
| API base URL | `https://quotes-api.wittysky-c3ed2bf4.centralindia.azurecontainerapps.io` (**not** in the bundle; direct calls now get 401) |
| CI/CD | `.github/workflows/swa-deploy.yml`: test → build → OIDC login → fetch token → upload |

### The endpoints the live app calls (all through `https://white-tree-…azurestaticapps.net/api/...`)

| Endpoint | Fields | Live result |
|---|---|---|
| `POST /api/auth/login` | `{ email, password }` → `{ access_token, refresh_token, expires_in }` | 200 (and a 500 once, on a cold start) |
| `GET /api/quotes?page=1&size=10` | → `Quote[]` `{ id, author, text, ownerId }` | 200 `[]`, then 200 with my quote |
| `GET /api/quotes/{id}` | → `Quote` | served from the store after create (no GET) |
| `POST /api/quotes` | `{ author, text }` + my app's `Authorization: Bearer` | **200** |
| `DELETE /api/quotes/{id}` | owner only | **204** |

## The two auth paths, and where the managed identity is

| Path | How it authenticates | Secret stored? |
|---|---|---|
| **Browser → API** (the Week-1 call) | SWA **linked backend**. Linking added the `azureStaticWebApps` identity provider to `quotes-api` (`registration.clientId = white-tree-0f97c7500.3.azurestaticapps.net`), with `unauthenticatedClientAction` set. The Container App accepts only traffic proxied by this SWA | **No.** No client secret, no key, no `clientSecretSettingName` |
| **User → API writes** | My API's own JWT (`POST /api/auth/login`), sent as `Authorization: Bearer`. SWA forwards it unchanged | No. The token is in memory only (a refresh logs you out) |
| **GitHub → Azure** (deploy) | OIDC token → federated credential on the **user-assigned managed identity** `id-github-swa-deploy` (Contributor on this SWA only) → reads the deployment token during the job | **No.** GitHub holds 3 IDs as *variables*; there are no secrets |

## Verification log

| # | Check | How | Result |
|---|---|---|---|
| 1 | API live before linking | `curl https://quotes-api.…/health` / `GET /api/quotes?page=1&size=5` | 200 / 200 `[]` (the live database had no quotes) |
| 2 | Login on the live API | Invoke-RestMethod with the azd seed password | 401 with the wrong password, then **200** with the azd `SEED_USER_PASSWORD` |
| 3 | Build output | `npm run build`, `dir dist\quotes-ui\browser` | `index.html`, `staticwebapp.config.json`, `robots.txt` present |
| 4 | Deploy | GitHub Actions | Green after the OIDC fix (see "Findings") |
| 5 | Site loads | open the SWA URL | the app loads, the guard redirects to `/login` |
| 6 | Deep-link refresh | `/quotes/5`, F5 | login page (with `returnUrl`), **not a 404** |
| 7 | Link to API | `az staticwebapp backends link …` / `show` | `provisioningState: Succeeded`, backend `quotes-api` |
| 8 | **Error state** (cold start) | first login after the API slept | `POST /api/auth/login` → **500** via SWA → "Can't reach the server. Check your connection and try again." A later attempt worked |
| 9 | Login through SWA | incognito, Network tab | `POST https://white-tree-…/api/auth/login` → **200**. No request to `*.azurecontainerapps.io` |
| 10 | **Empty state** | list after login, live DB empty | `GET /api/quotes?page=1&size=10` → 200 `[]`, "No quotes on this page." |
| 11 | Direct call blocked | `curl https://quotes-api.…/api/quotes?page=1&size=5` | **401** (was 200 before linking) |
| 12 | Create (Bearer through proxy) | add a quote | `POST /api/quotes` → **200** |
| 13 | Delete | Delete quote on the detail card | `DELETE /api/quotes/{id}` → **204**, back to the list |
| 14 | Refresh after login | F5 on a detail page | back to `/login` (token in memory only; expected) |
| 15 | SWA app settings | `az staticwebapp appsettings list` | `"properties": {}` |
| 16 | API auth config | `az containerapp auth show` | `azureStaticWebApps` provider, **no client secret** |
| 17 | No secret in repo | `git grep` for token, secret, password and key patterns in `day-17` and the workflow | only the deploy action's input *name* and the brief's original line |
| 18 | No API URL in bundle | `Select-String dist\…\*.js "azurecontainerapps.io","localhost:5115","password="` | **no matches** |
| 19 | GitHub settings | Secrets tab / Variables tab | **no secrets**; 3 ID variables |
| 20 | Lighthouse, first run | incognito, mobile, `/login` | **76** / 100 / 100 / 100 (TBT 1,100 ms; FCP 0.9 s, LCP 2.2 s, CLS 0) |
| 21 | Lighthouse, after fix | the same | **95 / 100 / 100 / 100** (Performance / Accessibility / Best Practices / SEO) |
| 22 | Unit tests | in CI before every deploy | green (the workflow stops on a failure) |

## The bug I caught (details in `agent-fix-output.md`)

**The deploy fell back to a stored secret.** The first workflow used the SWA deployment token as a GitHub
repository secret, which violates "zero secret in the repo or app settings". I caught it before entering the
token, and the agent replaced it with OIDC + a user-assigned managed identity that reads the token at run time.

## Other findings along the way (all real, all fixed or documented)

1. **OIDC subject format** (`AADSTS700213`). My org's GitHub adds immutable IDs to the subject
   (`repo:thinkbridge-rnd@161419152/ThinkSchool-SahilSonawane@1497214649:…`). Fixed by copying the exact
   subject from the log.
2. **"Only Container Apps supporting https are allowed as Linked Backends."** The portal only said
   "unexpected error"; `az staticwebapp backends validate` showed the real reason. The Day 5 Bicep (AVM
   container-app module) left `allowInsecure` on. Fixed with
   `az containerapp ingress update --allow-insecure false`. **Lasting fix still to do:**
   `ingressAllowInsecure: false` in `day-5/piece6/infra/resources.bicep`, or the next `azd provision` reverts
   it and breaks the link.
3. **Cold start → 500 on login.** The API scales to zero (`scaleMinReplicas: 0`) and the serverless SQL
   auto-pauses. Login is a POST, so the retry interceptor (GET only) doesn't retry it. Options: `minReplicas: 1`
   (costs a little), turn off auto-pause, or show "The server is waking up" for a bodiless 500 on login.
4. **Lighthouse TBT 1,100 ms** came from `withViewTransitions()` running a transition for the first navigation
   at page load. `skipInitialTransition: true` → Performance 76 → 95.
5. **The live database was empty, and my local test password didn't match.** The Azure user had been seeded
   from the azd `SEED_USER_PASSWORD`, not from my local user-secret.

## What breaks if my API's auth or a key endpoint changes

| Change | What breaks |
|---|---|
| Someone runs `azd provision` from `day-5/piece6` | `allowInsecure` goes back to true, and the Container App's auth config may be overwritten → the SWA link breaks. `/api/*` fails, or the API becomes directly reachable again |
| The API gets its own Easy Auth provider, or the linked provider is removed | Either every proxied call gets 401, or direct calls are allowed again (the "only via SWA" guarantee is gone) |
| A route drops the `/api` prefix (e.g. `/quotes`) | SWA only proxies `/api/*`; the request hits the navigation fallback and gets `index.html` back (a JSON parse error) |
| `POST /api/auth/login` renamed or its response renamed (`accessToken`) | Login fails, or the token is undefined → every write gets 401 → the "session expired" loop |
| The API switches from its own JWT to Entra ID tokens | The Bearer sent by the app is rejected; the app needs MSAL, and the SWA proxy must then forward the Entra token |
| The API moves to another Container App or region | Unlink and link the new resource. The frontend code doesn't change (relative `/api`) |
| SWA host name changes (new SWA) | The linked provider's `clientId` is the SWA host: re-link from the new SWA. A Container App can be linked to only one SWA |
| `GET /api/quotes` page-size limit drops below 10 | Every list load returns 400 "Size must be between 1 and N." |
| The federated credential's branch or subject changes (new branch, repo renamed or moved) | Deploys fail at Azure login with `AADSTS700213` until a credential with the new subject is added |

## Honest limits

- **The API still holds its own secrets.** `quotes-api` keeps its SQL password and JWT signing key as Container
  App secrets (the Week-1 design). Today's call path and deploy store none. The lasting improvement is SQL
  Entra auth with the API's existing user-assigned identity, plus Key Vault for the JWT key.
- **No custom domain yet.** Free managed TLS; up to 5 custom domains on Standard. Deferred by choice.
- **Cost:** SWA Standard is billed while it exists. Delete `swa-thinkschool-quotes` after grading
  (`quotes-api` is unaffected, but unlink first if it should accept direct calls again).

## How to redeploy

Push a change under `day-17/swa-deploy/quotes-ui/**` to `day-17-task-1` or `main`. The workflow tests,
builds and uploads. Locally:

```powershell
cd day-17\swa-deploy\quotes-ui
npm install
npm test
npm run build
npm start   # local dev still uses proxy.conf.json → http://localhost:5115
```
