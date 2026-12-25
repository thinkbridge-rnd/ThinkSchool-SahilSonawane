# Day 17 Task 1: Deploy to Azure Static Web Apps, calling the API with a managed-identity token — Learning Notes

## 1. What I did, in one minute

I put my Angular 21 app live on **Azure Static Web Apps** at https://white-tree-0f97c7500.3.azurestaticapps.net.
Every `/api/*` call goes from SWA to a small **Azure Function proxy** (`func-quotes-proxy-1062`). The proxy gets
an **Entra access token with its own system-assigned managed identity** and calls my real Week-1 API
(`quotes-api`, from `day-5/piece6`). The API validates that token (issuer, audience, role `Quotes.Proxy`,
identity) and rejects everything else. GitHub Actions deploys the UI with **OIDC + a user-assigned managed
identity**. No secret is stored in the repo, GitHub, SWA or the Function. Lighthouse: **95 / 100 / 100 / 100**.

The main bug I caught: the agent first called SWA's *linked backend* "managed identity". It wasn't: no token was
on the API call.

## 2. Static Web Apps in plain words

- SWA = hosting for front-end files (`index.html`, JS, CSS) on a global CDN, with HTTPS, custom domains and
  GitHub deploys built in.
- An SPA has one real HTML file. Every route (`/quotes/5`) must return `index.html`, or a refresh gives a 404.
  That's the **navigation fallback** in `staticwebapp.config.json`.
- Angular 17+ builds into `dist/<project>/browser`. Upload that folder, not `dist/<project>`.
- Files in `public/` are copied into the build output. That's where `staticwebapp.config.json` and
  `robots.txt` go.

## 3. Linked backends: what they do, and what they don't

- SWA (Standard) can forward `/api/*` to **one** backend: a Function App, Container App, App Service or APIM.
  Same origin → no CORS, and the API URL never appears in the JS bundle.
- Linking adds a provider called `azureStaticWebApps` to the backend's **platform auth** (Easy Auth). From then
  on the backend only lets through requests that came via **this** SWA. Direct calls get **401**.
- **What it is NOT:** an access token. The backend's code receives no Entra token proving who called. It's a
  gate in front of the app, not authentication *to* the app.
- That's why my first design wasn't "Managed-Identity auth", even though it had no secret.

## 4. Managed identity, tokens and claims, simply

- **Managed identity (MI):** an identity Azure gives a *service*. The service asks Azure for a token; Azure
  holds and rotates the credential, so there's no password or client secret to store.
- **System-assigned** (lives and dies with one resource, like my Function) vs **user-assigned** (a separate
  resource you can attach to several services, like my deploy identity).
- A **browser can't use an MI**: it isn't running in Azure. That's why a server-side hop (the proxy) is needed.
- `getToken("api://<app-id>/.default")` asks for a token **for my API**. `.default` means "all the
  application permissions (app roles) granted to me".
- **App role** = a permission defined on the API's app registration (`Quotes.Proxy`, type *Application*) and
  *assigned* to an identity. It shows up in the token's `roles` claim.
- The claims I check:

  | Claim | Meaning | My value |
  |---|---|---|
  | `iss` | who issued it | `https://login.microsoftonline.com/<tenant>/v2.0` |
  | `aud` | who it's for | `fd8ed3bb-…` (my API's app) |
  | `oid` | which identity | `8268381b-…` (the Function's MI) |
  | `azp` | which app asked | `b965f9b4-…` (the MI's app id) |
  | `roles` | granted app roles | `Quotes.Proxy` |

- **Prove it without leaking it:** log the decoded claims, never the token.

## 5. Two tokens on one request

```
Authorization:           Bearer <user's JWT from POST /api/auth/login>   → who the USER is
X-Service-Authorization: Bearer <Entra token from the proxy's MI>        → that the CALLER is my proxy
```

- `Authorization` was already taken by the user's token, so the service token needs its own header.
- In the API, a third JwtBearer scheme (`ServiceJwt`) reads only `X-Service-Authorization`. A middleware calls
  `AuthenticateAsync("ServiceJwt")`, which **returns** the result without replacing `HttpContext.User`. So
  the user login, `can-edit-quotes` and the quote-owner rule work exactly as before.
- **Trap:** if the header is missing, JwtBearer falls back to `Authorization`, so a user's Entra token could pass
  as a service token. `OnMessageReceived` → `context.NoResult()` closes that gap.
- 401 = "no valid service token"; 403 = "valid token, but not my proxy (no role or wrong `oid`)".

## 6. OIDC for the deploy

- Each GitHub run can ask GitHub for a short-lived signed token: "I'm repo X, branch Y". A **federated
  credential** on the user-assigned MI tells Azure to trust tokens with that exact subject.
- GitHub run → OIDC → Azure login as `id-github-swa-deploy` (Contributor on the SWA only) → read the SWA
  deployment token → upload. The token lives in memory for one job, masked in logs.
- Client, tenant and subscription IDs are **identifiers, not secrets**: GitHub *variables*.

## 7. "Zero secret": where secrets usually hide

| Place | Typical secret | Today |
|---|---|---|
| Repo files | connection strings, keys in config | none (grep checked) |
| GitHub secrets | deployment token, client secret | **none** (OIDC instead) |
| SWA app settings | API keys | `{}` |
| JS bundle | API URL or key baked in | none (relative `/api`) |
| Proxy → API | client secret on an app registration | none (**managed identity**) |
| Function's storage | `AzureWebJobsStorage` connection string with the account key | none: identity-based, shared key **disabled** |

What I can't honestly claim: the **API itself** still has its SQL password and JWT key as Container App secrets
(the Week-1 design). The next step is SQL Entra auth with its existing MI, plus Key Vault.

## 8. The bugs I caught and made the agent fix

**Bug 1 (main): the managed-identity overclaim.**
- **What:** the agent linked `quotes-api` to SWA and called it "the managed link". The docs and my first
  exercise paste presented it as Managed-Identity auth.
- **How I found it:** `az containerapp auth show` listed only `azureStaticWebApps`. I asked the agent to prove
  the token flow or stop claiming it. It confirmed there was no token.
- **Fix:** the Function proxy with a system-assigned MI + `ServiceJwt` and `ServiceTokenMiddleware` in the API +
  the `Quotes.Proxy` app role.
- **Proof:** the claims in both logs; `oid`/`azp` match `az functionapp identity show` / `az ad sp show`; 401
  direct, 403 with my own token, 401 with a fake one.

**Bug 2: the deploy used a stored secret.** The first workflow read `secrets.AZURE_STATIC_WEB_APPS_API_TOKEN`.
Replaced with OIDC + `id-github-swa-deploy`. Inside that fix, the OIDC subject was wrong (my org adds IDs:
`thinkbridge-rnd@161419152/ThinkSchool-SahilSonawane@1497214649`) → `AADSTS700213` until I copied the subject
from the log.

## 9. Other things that went wrong (and what they taught me)

1. **The portal said "unexpected error"; the CLI told the truth.** `backends validate` showed "Only Container
   Apps supporting https are allowed". **Lesson:** when the portal is vague, run the same operation in the CLI.
2. **`SubscriptionNotFound` meant "provider not registered".** The first storage account in a subscription needs
   `az provider register --namespace Microsoft.Storage`. **Lesson:** Azure error text can mislead; check the
   provider state.
3. **A "keyless" Function created a key.** `az functionapp create` stored a storage connection string. **Lesson:**
   always list the app settings after creating a resource.
4. **Infra drift.** `allowInsecure=false` and `ServiceAuth__Enabled=true` were set with the CLI, not in the
   Bicep. The next `azd provision` would undo both, and enforcement would **fail open**. **Lesson:** a manual fix
   isn't finished until the IaC matches.
5. **Cold start = a real error state.** Scale-to-zero + auto-pausing SQL (+ now the Function) → the first login
   returned 500. A POST isn't retried.
6. **`000` from curl = no connection at all.** Right after enabling enforcement, the new revision was still
   starting. A minute later: 401 / 200.
7. **The live database is not the local database.** The Azure user was seeded from the azd secret.
8. **Windows PowerShell 5.1 breaks inline JSON** for `curl.exe` and `az rest`. Use `Invoke-RestMethod` with
   `ConvertTo-Json`, or write the body to a file. Also: variables vanish in a new window.

## 10. Lighthouse: reading the report, not guessing

- First run: 76. **TBT 1,100 ms** was the only red metric.
- "Minimize main-thread work" showed **Other 944 ms + Style & Layout 452 ms**: a **View Transition** during the
  very first navigation (the guard's redirect to `/login`).
- Fix: `withViewTransitions({ skipInitialTransition: true })` → **95**. One change, measured again.
- Run on the **clean URL** in incognito, more than once: mobile scores vary.

## 11. What breaks if the API's auth or an endpoint changes

- Role `Quotes.Proxy` removed or unassigned → every call **403**.
- The Function is recreated → new `oid` → **403** until the role is reassigned and `AllowedObjectId` updated.
- The app registration changes → wrong audience → **401**; update `QUOTES_API_SCOPE` and `Entra:ClientId` together.
- `azd provision` from Day 5 → enforcement off and insecure ingress back → the API is directly reachable again.
- A route without `/api` → SWA serves `index.html` instead of JSON, and the middleware doesn't guard it.
- Login renamed, or its response changed → no user token → every write 401.
- A new branch or repo rename → OIDC subject changes → deploy fails with `AADSTS700213`.

## 12. Interview questions to practise

1. Why can't the Angular app use a managed identity directly?
2. What does an SWA linked backend do, and why isn't it "Managed-Identity auth"?
3. Walk through one `GET /api/quotes` request from the browser to SQL. Which tokens exist, and who checks each?
4. Why does the service token go in `X-Service-Authorization` instead of `Authorization`?
5. How did you prove the token's issuer, audience and identity without printing it?
6. What's the difference between 401 and 403 in your middleware? Show a request that gets each.
7. Why `context.NoResult()` in `OnMessageReceived`? What would go wrong without it?
8. System-assigned vs user-assigned managed identity: where did you use each, and why?
9. What is an app role, and how is it different from a scope (`scp`)?
10. Why isn't a GitHub repository secret "zero secret"? What did you use instead?
11. What is infra drift, and why does yours "fail open"?
12. What secrets still exist in your system, and how would you remove them?

## 13. One-line summary

The site is on SWA, the API is reachable only with an Entra token from my proxy's managed identity (validated for
issuer, audience, role and `oid`), the deploy uses OIDC plus a managed identity, nothing secret is stored in
today's path, Lighthouse 95+, and every claim was proven from the logs and the CLI, not taken on trust.
