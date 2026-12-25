# Day 17: Deploy quotes-ui to Azure Static Web Apps

## 1. The brief

```markdown
# Brief: Deploy the Angular quotes app to Azure Static Web Apps, calling my Week-1 API with no stored secret

## Goal
Put day-17/swa-deploy/quotes-ui (Angular 21.2, standalone, zoneless, signals) live on Azure Static Web
Apps (SWA), calling my real Week-1 API. The API call must use SWA's managed link to the backend, with NO
client secret, API key or connection string in the repo, in the Angular build, or in SWA app settings.
Lighthouse ≥ 95 on the live site.

## Target
- SWA resource: `swa-thinkschool-quotes` (Standard plan), in resource group `rg-thinkschool-quotes`.
- Live URL: the SWA's default host, https://<generated-name>.azurestaticapps.net
  (a custom domain may be added later; not part of this brief).

## My Week-1 API (already deployed, do not redeploy it)
- Source: day-5/piece6/QuotesApi (deployed with azd, environment `thinkschool-quotes`, Central India).
- Azure resource: Container App `quotes-api` in `rg-thinkschool-quotes`, external ingress on port 8080.
- Base URL: https://quotes-api.wittysky-c3ed2bf4.centralindia.azurecontainerapps.io
  (the frontend must NOT contain this URL; see "Auth model").
- Endpoints the app uses (all already under /api, which SWA requires):

  | Endpoint | Auth | Request | Response |
  |---|---|---|---|
  | POST /api/auth/login | anonymous | { email, password } | 200 { access_token, refresh_token, expires_in }; 401 bad credentials |
  | GET /api/quotes?page=N&size=N | anonymous | page ≥ 1, size 1..Paging:MaxPageSize (100) | 200 Quote[] `{ id, author, text, ownerId }`; 400 ValidationProblemDetails |
  | GET /api/quotes/{id:int} | anonymous | | 200 Quote; 404 empty body |
  | POST /api/quotes | Bearer (app's own JWT, scope quotes.write) | { author, text } trimmed, 2–100 / 5–1000 | 200 Quote; 400 ValidationProblemDetails; 401/403 |
  | DELETE /api/quotes/{id:int} | Bearer, owner only | | 204; 403 not owner; 404 missing |

- The live database currently has no quotes (GET returns []). The smoke-test user test@example.com exists
  (seeded from the azd SEED_USER_PASSWORD secret). Never put that password in any file.

## Auth model (the core requirement)
- Use SWA's **linked backend** (Standard plan): SWA proxies every /api/* request to `quotes-api`.
  Linking makes SWA add an identity provider "Azure Static Web Apps (Linked)" to the Container App, so it
  accepts only traffic proxied through this SWA. No client secret is created or stored by us.
- The Angular app keeps calling **relative** URLs (/api/...). Same origin, so no CORS and no API URL in
  the bundle. Locally, proxy.conf.json keeps doing the same job.
- The user's login still uses the API's own JWT (Authorization: Bearer) for POST/DELETE. That is the app's
  user auth, not service auth, and it must keep working through the proxy.

## What to build
1. `quotes-ui/public/staticwebapp.config.json` (copied into the build output as an asset):
   - navigationFallback → /index.html, excluding /api/* and static files, so a refresh on /quotes/5 works.
   - Security headers: X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy.
2. `quotes-ui/public/robots.txt`, so the SPA fallback doesn't answer /robots.txt with HTML (Lighthouse SEO).
3. `.github/workflows/swa-deploy.yml`:
   - on push to main (paths: day-17/swa-deploy/quotes-ui/**) and workflow_dispatch.
   - Node 22, npm ci, unit tests (a failure stops the deploy), npm run build.
   - Azure/static-web-apps-deploy@v1 with action: upload, skip_app_build: true, uploading
     dist/quotes-ui/browser (Angular 21 output folder).
   - The only credential: the SWA deployment token as the GitHub secret AZURE_STATIC_WEB_APPS_API_TOKEN.
4. A README with the portal steps (create SWA, deployment token, link backend) and the verification log.

## Do NOT
- Hard-code the API URL, http://localhost:5115 or any environment-specific URL in the Angular code.
- Add a client secret, API key, function key or connection string anywhere (repo, bundle, SWA settings).
- Enable CORS on the API as a workaround, or use the Free plan (it can't link a backend).
- Add SWA managed Functions or a separate BFF; the linked backend is the whole server side.
- Change the API code or redeploy the API.

## Verify (I will check each one)
- The live URL loads; a refresh on /quotes and on /quotes/5 does not 404.
- Login (200) and a wrong password (401 message) through the live site.
- States: loading (cold start), empty (no quotes yet), error (bad page / API asleep), 401 session expired.
- Create a quote (POST through the proxy with my Bearer token), open it, delete it.
- A direct call to the Container App URL is rejected now that it is linked.
- Network tab: every API call goes to the SWA origin (/api/...), never to *.azurecontainerapps.io.
- No secret in the repo (search), the bundle (search dist/), or SWA app settings.
- Lighthouse (mobile, incognito) ≥ 95 in Performance, Accessibility, Best Practices, SEO.

## Risks I want called out, not hidden
- Does the linked backend forward my app's Authorization: Bearer header, or replace it? Test POST live.
- Cold start: the API scales to zero and the serverless SQL auto-pauses; the first call can take ~60 s.
- Linking blocks direct traffic to the Container App: anything else calling it directly (Day 5 smoke
  test) will stop working.

## Output
- The files above, in full, and a short list of every assumption not stated in this brief.
```

## 2. The agent's output

_To be filled in after step 4: the config, the workflow and the portal wiring._
