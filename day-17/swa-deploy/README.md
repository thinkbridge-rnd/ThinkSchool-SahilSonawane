# Day 17: quotes-ui on Azure Static Web Apps, calling my Week-1 API with a managed-identity token

**Live URL:** https://white-tree-0f97c7500.3.azurestaticapps.net
(custom domain: not added. The SWA supports one; I deferred it and say so here.)

## What is deployed

```
Browser ── https://white-tree-0f97c7500.3.azurestaticapps.net ──► Azure Static Web Apps (Standard)
                                                                   swa-thinkschool-quotes
   /, /login, /quotes, /quotes/5 → Angular files (global CDN, navigationFallback → index.html)
   /api/*  ── linked Function (only this SWA may call it) ──► func-quotes-proxy-1062 (Azure Functions, Flex)
                                                               │ 1. ManagedIdentityCredential → Entra
                                                               │    token for api://fd8ed3bb-…/.default
                                                               │ 2. X-Service-Authorization: Bearer <MI token>
                                                               │    Authorization: Bearer <user token> (unchanged)
                                                               ▼
                                                             quotes-api (Container App, day-5/piece6)
                                                               ServiceTokenMiddleware: valid Entra token,
                                                               role Quotes.Proxy, oid = the proxy → else 401/403
GitHub Actions ── OIDC ──► managed identity id-github-swa-deploy ──► reads the SWA deploy token at run time
```

| Piece | Value |
|---|---|
| Frontend | `day-17/swa-deploy/quotes-ui` (copy of Day 16 Task 2: Angular 21.2, zoneless, signal store) |
| SWA | `swa-thinkschool-quotes`, **Standard** plan (needed for a linked backend), resource group `rg-thinkschool-quotes` |
| Proxy | `day-17/swa-deploy/quotes-proxy` → Function App `func-quotes-proxy-1062` (Node 20, Flex Consumption, Central India), **system-assigned managed identity** `oid 8268381b-70bf-40ab-936a-4488e34e7703` (`appId b965f9b4-…`) |
| Week-1 API | Container App `quotes-api` from `day-5/piece6` (azd env `thinkschool-quotes`), HTTPS-only, enforcement `ServiceAuth__Enabled=true` |
| API base URL | `https://quotes-api.wittysky-c3ed2bf4.centralindia.azurecontainerapps.io` (**not** in the bundle; direct calls get 401) |
| Token audience | App registration `QuotesApi-Day3`, `api://fd8ed3bb-04ef-4b23-b1ba-2e908a67a329`, v2 tokens, app role **`Quotes.Proxy`** (Application) assigned to the proxy's identity |
| CI/CD | `.github/workflows/swa-deploy.yml`: test → build → OIDC login → fetch token → upload |

### The endpoints the live app calls (all through `https://white-tree-…azurestaticapps.net/api/...`)

| Endpoint | Fields | Live result |
|---|---|---|
| `POST /api/auth/login` | `{ email, password }` → `{ access_token, refresh_token, expires_in }` | 200 (and a 500 once, on a cold start) |
| `GET /api/quotes?page=1&size=10` | → `Quote[]` `{ id, author, text, ownerId }` | 200 `[]`, later 200 with quote `id 6` |
| `GET /api/quotes/{id}` | → `Quote` | served from the store after create (no GET) |
| `POST /api/quotes` | `{ author, text }` + my app's `Authorization: Bearer` | **200** |
| `DELETE /api/quotes/{id}` | owner only | **204** |

## The auth paths, and where the managed identity is

| Path | How it authenticates | Secret stored? |
|---|---|---|
| **SWA → proxy** | SWA "bring your own Functions" link: only this SWA may call the Function (direct call → **401**) | No |
| **Proxy → API** (the Week-1 call) | The Function's **system-assigned managed identity** gets an Entra access token (`ManagedIdentityCredential.getToken("api://fd8ed3bb-…/.default")`) and sends it in `X-Service-Authorization`. The API validates it with a third JwtBearer scheme, `ServiceJwt` (issuer, audience, signature, lifetime), then requires role `Quotes.Proxy` and `oid` = the proxy | **No.** No client secret anywhere: the identity's credential is managed by Azure |
| **User → API** | My API's own JWT (`POST /api/auth/login`) in `Authorization: Bearer`, forwarded untouched by the proxy. `can-edit-quotes` and the quote-owner rule work exactly as before | No. The token is in memory only (a refresh logs you out) |
| **Function → its storage** | Identity-based (`AzureWebJobsStorage__accountName`, storage data roles); **shared-key access disabled** on `stquotesproxy5367` | No |
| **GitHub → Azure** (deploy) | OIDC → federated credential on the **user-assigned managed identity** `id-github-swa-deploy` (Contributor on this SWA only) → reads the deploy token during the job | No. 3 IDs as GitHub *variables*, no secrets |

### Proof that the API call carries a managed-identity token (claims only, never the token)

Logged by the proxy (Application Insights) **and** by the API (`ServiceTokenMiddleware`):

| Claim | Value | Checked against |
|---|---|---|
| `iss` | `https://login.microsoftonline.com/673380db-2ef0-411e-82dc-022184b4326a/v2.0` | my tenant |
| `aud` | `fd8ed3bb-04ef-4b23-b1ba-2e908a67a329` | the `QuotesApi-Day3` app (Entra `ClientId` in `appsettings.json`) |
| `ver` | `2.0` | the app requests v2 tokens |
| `oid` | `8268381b-70bf-40ab-936a-4488e34e7703` | `az functionapp identity show` → `principalId` (same) |
| `azp` | `b965f9b4-6005-4733-b9b9-f025b8315c87` | `az ad sp show --id 8268381b-…` → `appId`, name `func-quotes-proxy-1062` (same) |
| `roles` | `["Quotes.Proxy"]` | the app-role assignment to the proxy's identity |

## Verification log

| # | Check | How | Result |
|---|---|---|---|
| 1 | API live before linking | `curl https://quotes-api.…/health` / `GET /api/quotes?page=1&size=5` | 200 / 200 `[]` (the live database had no quotes) |
| 2 | Login on the live API | Invoke-RestMethod with the azd seed password | 401 with the wrong password, then **200** with the azd `SEED_USER_PASSWORD` |
| 3 | Build output | `npm run build`, `dir dist\quotes-ui\browser` | `index.html`, `staticwebapp.config.json`, `robots.txt` present |
| 4 | Deploy | GitHub Actions | Green after the OIDC fix (see "Findings") |
| 5 | Site loads | open the SWA URL | the app loads, the guard redirects to `/login` |
| 6 | Deep-link refresh | `/quotes/5`, F5 | login page (with `returnUrl`), **not a 404** |
| 7 | **Error state** (cold start) | first login after the API slept | `POST /api/auth/login` → **500** via SWA → "Can't reach the server. Check your connection and try again." A later attempt worked |
| 8 | **Empty state** | list after login, live DB empty | `GET /api/quotes?page=1&size=10` → 200 `[]`, "No quotes on this page." |
| 9 | Create / delete | add a quote, then Delete on the detail card | `POST /api/quotes` → **200**; `DELETE /api/quotes/{id}` → **204** |
| 10 | Lighthouse, first run | incognito, mobile, `/login` | **76** / 100 / 100 / 100 (TBT 1,100 ms) |
| 11 | Lighthouse, after fix | the same | **95 / 100 / 100 / 100** (Performance / Accessibility / Best Practices / SEO) |
| 12 | No API URL in bundle | `Select-String dist\…\*.js "azurecontainerapps.io","localhost:5115","password="` | **no matches** |
| 13 | **MI review** | `az containerapp auth show` on the first design | only the `azureStaticWebApps` provider: **no Entra token on the API call** → the bug below |
| 14 | Proxy deployed | `az functionapp function list` | `func-quotes-proxy-1062/quotesProxy` |
| 15 | Old link removed | `backends unlink --remove-backend-auth`, `auth show` | `identityProviders: {}`, `platform.enabled: false` |
| 16 | Proxy → API before enforcement | `curl https://func-quotes-proxy-1062…/api/quotes?page=1&size=5` | 200 |
| 17 | Right after enabling enforcement | the same two curls | `000` (no connection) while the new revision started; fine a minute later |
| 18 | **Direct call, no service token** | `curl https://quotes-api.…/api/quotes?page=1&size=5` | **401** `"Service token required"` |
| 19 | **Through the proxy (MI token)** | `curl https://func-quotes-proxy-1062…/api/quotes?page=1&size=5` | **200** `[{"id":6,…}]` |
| 20 | Function locked to the SWA | the same curl after `staticwebapp functions link` | **401** (was 200) |
| 21 | Site through the new path | incognito: login, list, create, delete | works |
| 22 | **Token claims (API log)** | `az containerapp logs show … \| Select-String "Service token accepted"` | `iss …/673380db-…/v2.0`, `aud fd8ed3bb-…`, `ver 2.0`, `oid 8268381b-…`, `azp b965f9b4-…`, `roles Quotes.Proxy` |
| 23 | **Token claims (proxy log)** | `az monitor app-insights query … traces` | the same claims, plus `tid` and `exp` (+24 h) |
| 24 | **Identity match** | `az functionapp identity show`, `az ad sp show --id 8268381b-…` | principalId `8268381b-…`; appId `b965f9b4-…`, name `func-quotes-proxy-1062` |
| 25 | **Wrong identity → 403** | my own Entra token for the same API in `X-Service-Authorization` (kept in a variable, never printed) | **403** `"Caller is not the quotes proxy"` (valid token, no `Quotes.Proxy` role) |
| 26 | **Fake token → 401** | `X-Service-Authorization: Bearer abc.def.ghi` | **401** `"Service token required"` |
| 27 | No secret in settings | Function app settings / SWA settings / storage | `APPLICATIONINSIGHTS_CONNECTION_STRING`, `AzureWebJobsStorage__accountName`, `QUOTES_API_BASE_URL`, `QUOTES_API_SCOPE` / `{}` / `allowSharedKeyAccess: false` |
| 28 | No secret in repo | `git grep "client_secret\|clientsecret\|AccountKey=\|SharedAccessSignature"` in `day-17` and `day-5/piece6/QuotesApi` | only sentences in these docs that mention the words |
| 29 | GitHub settings | Secrets tab / Variables tab | **no secrets**; 3 ID variables |
| 30 | API unit tests | `dotnet test` in `day-5/piece6` | all green, including 6 new `ServiceTokenRulesTests` |
| 31 | UI unit tests | in CI before every deploy | green (the workflow stops on a failure) |

## The bug I caught (details in `agent-fix-output.md`)

**The agent called the SWA linked backend "managed identity", but the API call carried no managed-identity
token.** After linking, `az containerapp auth show` listed only an `azureStaticWebApps` provider: Container Apps
platform auth that accepts traffic proxied by this SWA. That is a lock on who may reach the API, not an Entra
access token, and the API never saw which identity was calling. The docs and my first exercise paste
overclaimed it. I challenged it ("do not claim Managed Identity works unless you can show the token flow"), and
the agent replaced it with a Function proxy whose **system-assigned managed identity** gets a real Entra token
that the API validates, proved by the claims above and the 401/403 tests.

An earlier wrong assumption, also caught and fixed: **the first workflow stored the SWA deployment token as a
GitHub secret.** Replaced with OIDC + a user-assigned managed identity that reads the token at run time.

## Other findings along the way (all real, all fixed or documented)

1. **OIDC subject format** (`AADSTS700213`). My org's GitHub adds immutable IDs to the subject
   (`repo:thinkbridge-rnd@161419152/ThinkSchool-SahilSonawane@1497214649:…`). Fixed by copying the exact
   subject from the log.
2. **"Only Container Apps supporting https are allowed as Linked Backends."** The portal only said
   "unexpected error"; `az staticwebapp backends validate` showed the real reason. Fixed with
   `az containerapp ingress update --allow-insecure false`.
3. **`SubscriptionNotFound` when creating the storage account.** Misleading message: the subscription had never
   used `Microsoft.Storage`. Fixed with `az provider register --namespace Microsoft.Storage`.
4. **The new Function stored a storage key.** `az functionapp create` wrote an `AzureWebJobsStorage` connection
   string with the account key. Replaced with `AzureWebJobsStorage__accountName` + storage data roles, then
   shared-key access was switched off on the account.
5. **Cold start → 500 on login.** The API scales to zero and the serverless SQL auto-pauses; the Function now adds
   its own cold start. Login is a POST, so the retry interceptor (GET only) doesn't retry it.
6. **Lighthouse TBT 1,100 ms** came from `withViewTransitions()` running a transition for the first navigation
   at page load. `skipInitialTransition: true` → Performance 76 → 95.

## What breaks if my API's auth or a key endpoint changes

| Change | What breaks |
|---|---|
| `Quotes.Proxy` role removed, or its assignment to the proxy deleted | Every call → **403** "Caller is not the quotes proxy" (the token no longer carries the role) |
| The Function is recreated (new system identity, new `oid`) | Every call → **403** (`AllowedObjectId` no longer matches) until the role is reassigned and `ServiceAuth:AllowedObjectId` updated |
| App registration changes (new client ID / identifier URI) | The proxy's token has the old audience → **401**; update `QUOTES_API_SCOPE` and `Entra:ClientId` together |
| Someone runs `azd provision` from `day-5/piece6` | `ServiceAuth__Enabled` and `allowInsecure=false` are not in the Bicep → enforcement **switches off** and the API is directly reachable again. Lasting fix: add both to `infra/resources.bicep` |
| A route drops the `/api` prefix | SWA only proxies `/api/*`, the API middleware only guards `/api/*`; the request hits the navigation fallback and gets `index.html` (a JSON parse error) |
| `POST /api/auth/login` renamed, or its response renamed (`accessToken`) | Login fails, or the user token is undefined → every write gets 401 → the "session expired" loop |
| The API moves (new URL) | Update `QUOTES_API_BASE_URL` on the Function. The frontend doesn't change (relative `/api`) |
| A new SWA | Re-link the Function from the new SWA |
| `GET /api/quotes` page-size limit drops below 10 | Every list load returns 400 "Size must be between 1 and N." |
| The federated credential's branch or subject changes | Deploys fail at Azure login with `AADSTS700213` |

## Honest limits

- **Enforcement fails open if the switch is lost.** `ServiceAuth:Enabled` defaults to `false` (so local runs and
  tests need no Entra); in Azure it's an env var set with `az containerapp update`. It belongs in the Bicep.
- **The API still holds its own secrets.** `quotes-api` keeps its SQL password and JWT signing key as Container
  App secrets (the Week-1 design). The SWA, the proxy and the deploy store none. Next step: SQL Entra auth with
  the API's existing identity, and Key Vault for the JWT key.
- **`APPLICATIONINSIGHTS_CONNECTION_STRING`** on the Function only lets it *send* telemetry, not read it.
  Microsoft doesn't treat it as a secret; it can be made Entra-only later.
- **The proxy is deployed by hand** (`az functionapp deployment source config-zip`); the workflow deploys only
  the UI.
- **No custom domain yet.** **Cost:** SWA Standard is billed while it exists; Flex Consumption bills per use.

## How to redeploy

UI: push a change under `day-17/swa-deploy/quotes-ui/**` to `day-17-task-1` or `main`. The workflow tests,
builds and uploads.

Proxy:
```powershell
cd day-17\swa-deploy\quotes-proxy
npm install --omit=dev
tar -a -cf ..\quotes-proxy.zip host.json package.json src node_modules
az functionapp deployment source config-zip --name func-quotes-proxy-1062 --resource-group rg-thinkschool-quotes --src ..\quotes-proxy.zip
```

API (never `azd provision`/`azd up`):
```powershell
cd day-5\piece6
azd deploy quotes-api
```
