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

### 1b. The revised brief (after I challenged the managed-identity claim)

The first brief said "SWA's managed link to the backend". When I reviewed the deployment, that link turned out
**not** to put any managed-identity token on the API call (see `agent-fix-output.md`, bug 1). This is the brief
I gave next:

```markdown
Review my existing Day 17 Azure Static Web Apps deployment. Do not rewrite working infrastructure.

Current setup: SWA swa-thinkschool-quotes (rg-thinkschool-quotes), linked Container App quotes-api,
Angular calls relative /api routes, GitHub Actions deploys with OIDC + a user-assigned managed identity,
no GitHub client secrets.

Issue: `az containerapp auth show` lists only the azureStaticWebApps provider. That may only validate traffic
proxied through SWA; it does not prove the API receives an access token obtained with a Managed Identity.

1. Inspect the actual Azure configuration and repository.
2. Determine whether API requests carry a real Entra access token obtained using Managed Identity.
3. Identify which component obtains the token and which identity it represents.
4. Check whether the Week-1 Quotes API validates the correct audience and application permissions.
5. If Managed Identity is missing, propose the smallest possible Azure-hosted proxy implementation.
6. Preserve existing user JWT authentication and quote ownership authorization.
7. Do not add client secrets to Angular, GitHub source code, or application settings.
8. Show the proposed changes before applying them.
9. Provide a verification procedure proving the actual token issuer, audience and identity, without printing
   the token itself.

Do not claim Managed Identity authentication works unless you can demonstrate the actual token flow.

Facts: Week-1 API = day-5/piece6 (Container App quotes-api). Entra app registration QuotesApi-Day3,
appId fd8ed3bb-04ef-4b23-b1ba-2e908a67a329, identifier URI api://fd8ed3bb-…, tenant 673380db-….
Endpoints: POST /api/auth/login, GET /api/quotes?page=N&size=N, GET /api/quotes/{id},
POST /api/quotes (can-edit-quotes), DELETE /api/quotes/{id} (owner only).
```

## 2. The agent's output

### 2.1 SWA config: `quotes-ui/public/staticwebapp.config.json`

Angular copies `public/` into the build output, so the file lands next to `index.html`, where SWA reads it.

```json
{
  "$schema": "https://json.schemastore.org/staticwebapp.config.json",
  "navigationFallback": {
    "rewrite": "/index.html",
    "exclude": ["/api/*", "/*.{js,css,map,ico,png,svg,jpg,jpeg,webp,woff,woff2,txt,json}"]
  },
  "globalHeaders": {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  }
}
```

- **`navigationFallback`:** any path that isn't a file returns `index.html`, so a refresh on `/quotes/5` boots
  the app instead of a 404. `/api/*` is excluded: those go to the linked backend.
- **No Content-Security-Policy yet.** Angular inlines critical CSS with an `onload` attribute, which a
  strict CSP blocks (the page would render unstyled). It isn't needed for Lighthouse ≥ 95.

`quotes-ui/public/robots.txt` (`User-agent: *` / `Allow: /`): without it, the fallback answers
`/robots.txt` with HTML, and Lighthouse SEO flags it as invalid.

### 2.2 CI/CD, first version (⚠ the bug: a stored secret)

The first `.github/workflows/swa-deploy.yml` built the app and uploaded it with a **stored GitHub secret**,
exactly as my brief asked ("the only credential: the SWA deployment token as the GitHub secret"):

```yaml
      - name: Deploy to Azure Static Web Apps
        uses: Azure/static-web-apps-deploy@v1
        with:
          azure_static_web_apps_api_token: ${{ secrets.AZURE_STATIC_WEB_APPS_API_TOKEN }}   # ⚠ stored secret
          action: upload
          app_location: day-17/swa-deploy/quotes-ui/dist/quotes-ui/browser
          ...
```

I caught it before adding the secret: the task requires zero secret in the repo **or settings**, and a
repository secret lives in the repo's settings. See `agent-fix-output.md`.

### 2.3 CI/CD, final version: OIDC + managed identity, no stored secret

`.github/workflows/swa-deploy.yml` (abridged; the full file is in the repo):

```yaml
on:
  push:
    branches: [main, day-17-task-1]
    paths: ['day-17/swa-deploy/quotes-ui/**', '.github/workflows/swa-deploy.yml']
  workflow_dispatch:

permissions:
  id-token: write        # lets the job ask GitHub for a short-lived OIDC token
  contents: read

env:
  SWA_NAME: swa-thinkschool-quotes
  SWA_RESOURCE_GROUP: rg-thinkschool-quotes

jobs:
  build-and-deploy:
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: day-17/swa-deploy/quotes-ui } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm, cache-dependency-path: day-17/swa-deploy/quotes-ui/package-lock.json }
      - run: npm ci
      - run: npx ng test --watch=false      # a failing test stops the deploy
      - run: npm run build                  # -> dist/quotes-ui/browser

      - name: Azure login (OIDC, managed identity)
        uses: azure/login@v2
        with:
          client-id: ${{ vars.AZURE_CLIENT_ID }}             # repository VARIABLES: identifiers, not secrets
          tenant-id: ${{ vars.AZURE_TENANT_ID }}
          subscription-id: ${{ vars.AZURE_SUBSCRIPTION_ID }}

      - name: Fetch SWA deployment token (not stored)
        run: |
          token=$(az staticwebapp secrets list --name "$SWA_NAME" --resource-group "$SWA_RESOURCE_GROUP" \
            --query "properties.apiKey" -o tsv)
          echo "::add-mask::$token"
          echo "SWA_DEPLOY_TOKEN=$token" >> "$GITHUB_ENV"

      - name: Deploy to Azure Static Web Apps
        uses: Azure/static-web-apps-deploy@v1
        with:
          azure_static_web_apps_api_token: ${{ env.SWA_DEPLOY_TOKEN }}   # in memory for this job only
          action: upload
          app_location: day-17/swa-deploy/quotes-ui/dist/quotes-ui/browser
          api_location: ''
          output_location: ''
          skip_app_build: true
          skip_api_build: true
```

The Azure side, as run (the commands are in the README):

| Piece | Value |
|---|---|
| User-assigned managed identity | `id-github-swa-deploy` in `rg-thinkschool-quotes` |
| Federated credentials | issuer `https://token.actions.githubusercontent.com`, audience `api://AzureADTokenExchange`, subjects `repo:thinkbridge-rnd@161419152/ThinkSchool-SahilSonawane@1497214649:ref:refs/heads/day-17-task-1` and `…:ref:refs/heads/main` |
| Role | **Contributor scoped to `swa-thinkschool-quotes` only** (lets it read that one SWA's deployment token) |
| GitHub | 3 repository **variables** (`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`); **no secrets** |

### 2.4 First API wiring (⚠ not a managed identity): SWA linked backend

The agent's first answer had no code: the Angular app already calls relative `/api/...` URLs, and the wiring
was the link below. It called this "the managed link" and presented it as the managed-identity requirement.
**It wasn't:** see `agent-fix-output.md`, bug 1. This link has since been removed.

```powershell
$apiId = az containerapp show --name quotes-api --resource-group rg-thinkschool-quotes --query id -o tsv
az containerapp ingress update --name quotes-api --resource-group rg-thinkschool-quotes --allow-insecure false
az staticwebapp backends link --name swa-thinkschool-quotes --resource-group rg-thinkschool-quotes `
  --backend-resource-id $apiId --backend-region "Central India"
```

What linking did to `quotes-api` (`az containerapp auth show`, verified):

```json
{
  "globalValidation": { "unauthenticatedClientAction": "RedirectToLoginPage" },
  "identityProviders": {
    "azureStaticWebApps": {
      "enabled": true,
      "registration": { "clientId": "white-tree-0f97c7500.3.azurestaticapps.net" }
    }
  },
  "platform": { "enabled": true }
}
```

- What this really is: Container Apps **platform auth** that lets through only requests proxied by this SWA.
  A direct call to `*.azurecontainerapps.io` got **401**, and no secret was stored.
- What it is **not**: there is no Entra access token on the request, so the API code never learns which
  identity is calling, and nothing validates an issuer, audience or role.

### 2.5 The real managed-identity wiring: a Function proxy + token validation in the API

```
SWA /api/* ──linked Function──► func-quotes-proxy-1062 ──X-Service-Authorization: Bearer <MI token>──► quotes-api
                                 system-assigned MI                Authorization: Bearer <user JWT>     ServiceJwt + middleware
```

#### The proxy: `day-17/swa-deploy/quotes-proxy/src/index.js` (the code that authenticates via Managed Identity)

```js
const { app } = require('@azure/functions');
const { ManagedIdentityCredential } = require('@azure/identity');

const API_BASE = (process.env.QUOTES_API_BASE_URL || '').replace(/\/+$/, '');
const API_SCOPE = process.env.QUOTES_API_SCOPE || '';     // api://fd8ed3bb-04ef-4b23-b1ba-2e908a67a329/.default
const credential = new ManagedIdentityCredential();       // system-assigned identity, no secret

app.http('quotesProxy', {
  route: '{*path}',                                       // /api/quotes?page=1 -> path "quotes"
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  authLevel: 'anonymous',                                 // once linked, only the SWA can reach it
  handler: async (request, context) => {
    let token;
    try {
      ({ token } = await credential.getToken(API_SCOPE)); // Entra access token for the Quotes API
    } catch (error) {
      context.error(`Could not get a managed-identity token: ${error.message}`);
      return { status: 502, jsonBody: { title: 'Could not authenticate to the Quotes API.' } };
    }
    logTokenClaims(context, token);                       // iss, aud, ver, tid, oid, azp, roles, exp: never the token

    const headers = new Headers();
    for (const name of ['authorization', 'content-type', 'accept']) {   // the user's JWT passes through untouched
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set('x-service-authorization', `Bearer ${token}`);

    const response = await fetch(`${API_BASE}/api/${request.params.path ?? ''}${new URL(request.url).search}`, {
      method: request.method, headers, body: /* the request body for POST/PUT/PATCH */ ...,
    });
    return { status: response.status, headers: /* content-type, location, x-trace-id */ ..., body: ... };
  },
});
```

(Abridged; the full file adds the configuration check, the 502 on an unreachable API, and the claim logger.)

#### The API: `day-5/piece6/QuotesApi`

A third JwtBearer scheme, `ServiceJwt` (`Extensions/AuthenticationExtensions.cs`): same tenant, issuer and
audience as `EntraJwt`, but it reads only `X-Service-Authorization`:

```csharp
services.AddOptions<JwtBearerOptions>(AuthSchemeSelector.ServiceJwtScheme)
    .Configure<IOptions<EntraOptions>, IHttpClientFactory>((options, entraOptions, httpClientFactory) =>
    {
        var entra = entraOptions.Value;
        options.Backchannel = httpClientFactory.CreateClient(ResilienceExtensions.EntraMetadataClient);
        options.Authority = entra.Authority;                 // https://login.microsoftonline.com/{tid}/v2.0
        options.MapInboundClaims = false;                    // keep "roles" and "oid"
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true, ValidIssuer = entra.Authority,
            ValidateAudience = true, ValidAudience = entra.ClientId,   // fd8ed3bb-…
            ValidateLifetime = true, ValidateIssuerSigningKey = true
        };
        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                var header = context.Request.Headers[ServiceAuthOptions.HeaderName].ToString();
                if (AuthenticationHeaderValue.TryParse(header, out var value)
                    && string.Equals(value.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase)
                    && !string.IsNullOrWhiteSpace(value.Parameter))
                    context.Token = value.Parameter;
                else
                    context.NoResult();   // otherwise JwtBearer falls back to Authorization (the USER's token)
                return Task.CompletedTask;
            }
        };
    });
```

The rules (`Authentication/ServiceTokenRules.cs`): the token must carry role `Quotes.Proxy`, and its `oid`
must be the proxy's identity (`ServiceAuth:AllowedObjectId = 8268381b-…`).

The middleware (`Middleware/ServiceTokenMiddleware.cs`), registered before `UseAuthentication()`:

```csharp
if (!settings.Enabled || !context.Request.Path.StartsWithSegments("/api")) { await next(context); return; }

// Returns the result only: HttpContext.User stays the USER from Authorization,
// so can-edit-quotes and the quote-owner check are unchanged.
var result = await context.AuthenticateAsync(AuthSchemeSelector.ServiceJwtScheme);
if (!result.Succeeded)                                   -> 401 "Service token required"
if (ServiceTokenRules.Check(...) != Allowed)             -> 403 "Caller is not the quotes proxy"
logger.LogInformation("Service token accepted: iss {Issuer}, aud {Audience}, ver {Version}, oid {ObjectId}, azp {AuthorizedParty}, roles {Roles}", ...);
await next(context);
```

Config (`appsettings.json`): `"ServiceAuth": { "Enabled": false, "RequiredRole": "Quotes.Proxy", "AllowedObjectId": "8268381b-…" }`.
Off by default (local runs and tests need no Entra); switched on in Azure with `ServiceAuth__Enabled=true`.
Tests: `Quotes.Tests.Unit/Authentication/ServiceTokenRulesTests.cs` (6 tests).

#### The Azure side (I ran these)

| Piece | Value |
|---|---|
| App role | `Quotes.Proxy` (Application) on `QuotesApi-Day3`, id `3fff4158-…` |
| Function | `func-quotes-proxy-1062`, Flex Consumption, Node 20, Central India, **system-assigned identity** `8268381b-…`, HTTPS-only |
| Role assignment | Graph `appRoleAssignments`: `Quotes.Proxy` → the Function's identity |
| Function storage | `AzureWebJobsStorage__accountName` + Blob/Queue/Table data roles; shared-key access **disabled** |
| Function settings | `QUOTES_API_BASE_URL`, `QUOTES_API_SCOPE` (identifiers only) |
| Re-wiring | `az staticwebapp backends unlink --remove-backend-auth` (quotes-api) → `azd deploy quotes-api` → `ServiceAuth__Enabled=true` → `az staticwebapp functions link` (the Function) |

### 2.6 One Lighthouse change (after the first run)

`quotes-ui/src/app/app.config.ts`:

```ts
provideRouter(
  routes,
  withComponentInputBinding(),
  withViewTransitions({ skipInitialTransition: true }),
),
```

The first navigation at page load (the guard's redirect to `/login`) no longer runs a View Transition.
Performance went from 76 to 95 (Total Blocking Time was 1,100 ms).

### 2.7 Assumptions the agent made that the brief didn't state

0. **An SWA linked backend counts as "Managed-Identity auth".** Wrong: it puts no token on the call. Fixed with
   the Function proxy (see `agent-fix-output.md`, bug 1).
1. **The deploy credential could be a GitHub secret.** Wrong for this task; fixed (see `agent-fix-output.md`).
2. **The OIDC subject is `repo:<org>/<repo>:ref:<ref>`.** Wrong for this org: it adds immutable IDs
   (`org@161419152/repo@1497214649`). Fixed from the subject printed in the failed login log.
3. **Any external Container App can be linked.** Wrong: SWA requires HTTPS-only ingress, and the Day 5
   Bicep module left `allowInsecure` on. Fixed with `--allow-insecure false`.
4. **`az functionapp create` gives a keyless Function.** Wrong: it stored a storage connection string with the
   account key in `AzureWebJobsStorage`. Replaced with identity-based storage, and shared-key access disabled.
5. Region East Asia for the SWA (closest available to Central India; the content is served from a global CDN).
6. Deploys also run on `day-17-task-1`, so the site can go live before the PR is merged.
