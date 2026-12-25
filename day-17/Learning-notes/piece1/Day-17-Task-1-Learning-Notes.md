# Day 17 Task 1: Deploy to Azure Static Web Apps with no stored secret — Learning Notes

## 1. What I did, in one minute

I put my Angular 21 app live on **Azure Static Web Apps** at https://white-tree-0f97c7500.3.azurestaticapps.net.
It calls my real Week-1 API (`quotes-api` Container App, from `day-5/piece6`) through SWA's **linked
backend**, so the API now accepts only traffic proxied by my SWA. GitHub Actions deploys it with **OIDC + a
user-assigned managed identity**, so nothing secret is stored in the repo, GitHub settings or SWA settings.
Lighthouse: **95 / 100 / 100 / 100**. The bug I caught: the agent's first workflow used a stored GitHub
secret for the deploy token.

## 2. Static Web Apps in plain words

- SWA = hosting for front-end files (`index.html`, JS, CSS) on a global CDN, with HTTPS, custom domains and
  GitHub deploys built in.
- An SPA has one real HTML file. Every route (`/quotes/5`) must return `index.html`, or a refresh gives a 404.
  That's the **navigation fallback** in `staticwebapp.config.json`.
- Angular 17+ builds into `dist/<project>/browser`. Upload that folder, not `dist/<project>`.
- Files in `public/` are copied into the build output. That's where `staticwebapp.config.json` and
  `robots.txt` go.

## 3. Linked backend: how the browser reaches the API

```
browser → https://<swa>/api/quotes → SWA proxy → https://quotes-api…/api/quotes
```

- **Same origin**, so no CORS, and the API URL never appears in the JS bundle. The app keeps relative `/api` URLs.
- Linking adds an identity provider (`azureStaticWebApps`) to the Container App's built-in auth. It trusts
  only requests that come through **this** SWA. Direct calls get **401**.
- Needs the **Standard** plan, routes must start with `/api`, the backend must be **HTTPS-only**, and a
  Container App can be linked to only one SWA.
- The browser's own `Authorization: Bearer` header is still forwarded, so my app's login JWT keeps working.

## 4. Managed identity and OIDC, simply

- **Managed identity (MI):** an identity Azure gives a *service*. Azure issues its tokens and rotates them,
  so there's no password to store.
- A **browser can't use MI**: it isn't in Azure. MI only works server to server.
- **OIDC from GitHub:** each workflow run can ask GitHub for a short-lived signed token that says "I'm repo X,
  branch Y". A **federated credential** on the MI tells Azure "trust tokens from this exact repo and branch".
- So: GitHub run → OIDC token → Azure login as the MI → the MI (Contributor on the SWA only) reads the
  deployment token → upload. The token lives in memory for one job, masked in logs.
- The client, tenant and subscription IDs are **identifiers, not secrets**. They go in GitHub *variables*.

## 5. "Zero secret": where secrets usually hide

| Place | Typical secret | Today |
|---|---|---|
| Repo files | connection strings, keys in config | none (grep checked) |
| GitHub secrets | deployment token, client secret | **none** (OIDC instead) |
| SWA app settings | API keys | empty |
| JS bundle | API URL or key baked in | none (relative `/api`) |
| Service-to-service auth | client secret on an app registration | none (SWA linked provider) |

What I can't honestly claim: the **API itself** still has its SQL password and JWT key as Container App secrets
(the Week-1 design). The next step is SQL Entra auth with its existing MI, plus Key Vault.

## 6. The bug I caught and made the agent fix

- **What:** the first workflow used `${{ secrets.AZURE_STATIC_WEB_APPS_API_TOKEN }}`, and the next step was
  "add a repository secret".
- **Why it was wrong:** the task says zero secret in the repo **or settings**, and a repo secret is a
  long-lived credential in settings.
- **How I found it:** I re-read the acceptance criteria *before* pasting the token.
- **Fix:** OIDC + the user-assigned MI `id-github-swa-deploy`, scoped to the SWA only, which reads the token
  during the job.
- **A second wrong assumption inside the fix:** the OIDC subject format. My org adds IDs
  (`thinkbridge-rnd@161419152/ThinkSchool-SahilSonawane@1497214649`), so Azure said `AADSTS700213` until I
  copied the exact subject from the log.

## 7. Other things that went wrong (and what they taught me)

1. **The portal said "unexpected error"; the CLI told the truth.** `az staticwebapp backends validate` showed
   "Only Container Apps supporting https are allowed". **Lesson:** when the portal is vague, run the same
   operation in the CLI.
2. **Infra drift.** I fixed `allowInsecure` with the CLI, but the Bicep still says otherwise. The next
   `azd provision` would undo it. **Lesson:** a manual fix isn't finished until the IaC matches.
3. **Cold start = a real error state.** Scale-to-zero plus an auto-pausing serverless SQL → the first login
   returned 500. **Lesson:** cheap infra has a latency cost; a POST isn't retried.
4. **The live database is not the local database.** Azure was empty, and the user was seeded from the azd
   secret, not my local user-secret.
5. **Windows PowerShell 5.1 breaks `curl.exe` JSON quoting.** Use `Invoke-RestMethod` with
   `ConvertTo-Json`, or Postman.

## 8. Lighthouse: reading the report, not guessing

- First run: 76. **TBT 1,100 ms** was the only red metric. FCP 0.9 s, LCP 2.2 s and CLS 0 were fine.
- "Minimize main-thread work" showed **Other 944 ms + Style & Layout 452 ms**: the browser was snapshotting
  and animating a **View Transition** during the very first navigation (the guard's redirect to `/login`).
- Fix: `withViewTransitions({ skipInitialTransition: true })` → **95**. One change, measured again.
- Run on the **clean URL** in incognito, and run it more than once: mobile scores vary.

## 9. Verification I did

| What | Evidence |
|---|---|
| Live URL loads, deep link refresh | app at the SWA URL; `/quotes/5` → login, not a 404 |
| Calls go through SWA | Network: `POST https://white-tree-…/api/auth/login` 200 |
| States | loading/cold start, **error** (500 → "Can't reach the server…"), **empty** ("No quotes on this page.") |
| Writes through the proxy | `POST /api/quotes` 200, `DELETE /api/quotes/{id}` 204 |
| API locked to SWA | direct `curl` → **401** (was 200) |
| No secret | appsettings `{}`; `auth show` has no client secret; repo grep and bundle search clean; GitHub Secrets empty |
| Lighthouse | 76 → **95**, 100, 100, 100 |

## 10. What breaks if the API's auth or an endpoint changes

- `azd provision` from Day 5 → insecure ingress comes back and the auth config may be reset → the link breaks.
- A route without `/api` → SWA serves `index.html` instead of JSON.
- Login renamed, or its response shape changed → no token → every write gets 401.
- The API moves to Entra tokens → the app needs MSAL. Its own JWT would be rejected.
- A new branch or a repo rename → the OIDC subject changes → deploy fails with `AADSTS700213`.

## 11. Interview questions to practise

1. Why can't the Angular app use a managed identity directly?
2. What does an SWA linked backend do to the Container App, and how do you prove direct calls are blocked?
3. Where is the managed identity in your setup, and what is it allowed to do?
4. Why isn't a GitHub repository secret "zero secret"? What did you use instead?
5. What is an OIDC subject, and why did yours fail?
6. Why does a refresh on `/quotes/5` 404 without `staticwebapp.config.json`?
7. Your Lighthouse score was 76. How did you find the cause, and what did you change?
8. What is infra drift, and where did you create some today?
9. What happens on the first request after the API has been idle, and how would you fix it?
10. What secrets still exist in your system, and how would you remove them?

## 12. One-line summary

The site is on SWA, the API is reachable only through SWA's managed link, and the deploy uses OIDC plus a
managed identity: no secret stored anywhere in today's path, Lighthouse 95+, and every claim checked from the
CLI or the Network tab rather than taken on trust.
