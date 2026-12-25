# Day 17: The bugs I caught

1. **The agent called the SWA linked backend "managed identity", but the API call carried no token** (the main one)
2. The deploy fell back to a stored secret

---

# Bug 1: "Managed identity" that wasn't

## What the agent did

It linked `quotes-api` to the SWA as a backend and described it as "the managed link" and "SWA-managed trust,
no client secret". The README, the learning notes and my first exercise paste presented it under the
Managed-Identity requirement.

## Why it was wrong

`az containerapp auth show` after linking:

```json
"identityProviders": { "azureStaticWebApps": { "enabled": true,
  "registration": { "clientId": "white-tree-0f97c7500.3.azurestaticapps.net" } } }
```

That's Container Apps **platform auth** that only lets requests through if this SWA proxied them. It's a lock on
who may reach the API, and it stores no secret, but:

- there's **no Entra access token** on the request, so nothing ever proves an issuer, an audience or an identity;
- the API code never sees who the caller is, and has no role or audience check for it;
- no managed identity is involved at all. The only managed identity in the design was the deploy's.

The task asks for "the code that authenticates to your API via Managed Identity" and proof that "the API call
carries a managed-identity token". There was no such code and no such token.

## How I caught it

Reading the `auth show` output against the task wording, I asked the agent to verify the claim, with the rule
"do not claim Managed Identity authentication works unless you can demonstrate the actual token flow". It
confirmed the overclaim, explained what the linked backend really does, and proposed the smallest fix.

## The fix: a Function proxy with a system-assigned managed identity, validated by the API

- **Proxy** `day-17/swa-deploy/quotes-proxy` → `func-quotes-proxy-1062`: for every `/api/*` request it calls
  `ManagedIdentityCredential.getToken("api://fd8ed3bb-04ef-4b23-b1ba-2e908a67a329/.default")` and sends the
  token in `X-Service-Authorization`. The user's `Authorization: Bearer` passes through untouched.
- **API** `day-5/piece6`: a third JwtBearer scheme `ServiceJwt` (issuer, audience, signature, lifetime), plus
  `ServiceTokenMiddleware` on `/api/*`: no or invalid token → 401, no `Quotes.Proxy` role or wrong `oid` → 403.
  `HttpContext.User` is untouched, so the user login, `can-edit-quotes` and the quote-owner rule don't change.
- **Entra**: app role `Quotes.Proxy` (Application) on `QuotesApi-Day3`, assigned to the Function's identity.
- **Wiring**: unlink `quotes-api` (`--remove-backend-auth`), deploy the API, set `ServiceAuth__Enabled=true`,
  link the Function to the SWA.

The code is in `agent-output.md` §2.5.

## A trap the fix avoids

If a request has no `X-Service-Authorization` header, `JwtBearer` falls back to reading `Authorization`. Then
a *user's* Entra token for the same API would be validated as if it were a service token. `OnMessageReceived`
calls `context.NoResult()` when the header is missing, so that can't happen.

## Re-check (all run against the live resources)

| Check | Result |
|---|---|
| Direct call to `quotes-api`, no service token | **401** `Service token required` |
| Through the proxy | **200** `[{"id":6,…}]` |
| Direct call to the Function after linking | **401** (only the SWA may call it) |
| API log `Service token accepted` | `iss https://login.microsoftonline.com/673380db-…/v2.0`, `aud fd8ed3bb-…`, `ver 2.0`, `oid 8268381b-…`, `azp b965f9b4-…`, `roles Quotes.Proxy` |
| Proxy log (Application Insights) | the same claims, plus `tid` and `exp` |
| `az functionapp identity show` / `az ad sp show --id 8268381b-…` | principalId `8268381b-…` = `oid`; appId `b965f9b4-…` = `azp`; name `func-quotes-proxy-1062` |
| My own valid Entra token in `X-Service-Authorization` | **403** `Caller is not the quotes proxy` (no role) |
| `Bearer abc.def.ghi` | **401** |
| Function settings / SWA settings / storage shared key | no secrets / `{}` / `false` |
| `dotnet test` | green, including 6 new `ServiceTokenRulesTests` |
| The live site | login, list, create, delete all work through the new path |

## What I'd tell a reviewer

"The first design met 'no stored secret' but not 'Managed-Identity auth', and the docs said otherwise. I caught
the overclaim by reading the real Azure config instead of the agent's description. Now the API call carries an
Entra token from the proxy's managed identity, and the claims in both logs match the identity Azure reports."

---

# Bug 2: The deploy fell back to a stored secret

## What the agent did

The first workflow (`.github/workflows/swa-deploy.yml`) uploaded the site with the SWA **deployment token
stored as a GitHub repository secret**:

```yaml
azure_static_web_apps_api_token: ${{ secrets.AZURE_STATIC_WEB_APPS_API_TOKEN }}
```

The next step it gave me was: "Settings → Secrets and variables → Actions → New repository secret → paste
the token."

## Why it was wrong

The task requires the deploy to work **"with zero secret in the repo or app settings"**. A repository secret
is stored in the repo's settings, and it's a long-lived credential: anyone who gets the token can replace my
live site, and nothing rotates it. "It's only a deploy token, not API auth" is exactly the kind of fallback
the exercise warns about ("fell back to a client secret").

The agent's assumption came straight from the brief's first draft ("the only credential: the SWA deployment
token as the GitHub secret"), which is still visible in `agent-output.md` §1. Neither of us noticed the clash
with the requirement until I re-read the task **before** pasting the token.

## How I caught it

At step 6, about to add the secret, I re-read the problem statement: *"…carries a managed-identity token with
zero secret in the repo or app settings."* I stopped and asked the agent to justify it. It checked the SWA docs:

- SWA's "GitHub" deployment policy is not documented for an app created with source "Other", and the docs'
  own example still passes the token secret.
- The deploy action marks the token input as **required**.

So the fix had to keep the token, but **not store it**.

## The fix: OIDC + a user-assigned managed identity

```
GitHub Actions job ──OIDC token (short-lived, no secret)──► Azure: federated credential on id-github-swa-deploy
                                                            │ Contributor on swa-thinkschool-quotes ONLY
job: az staticwebapp secrets list  ◄────────────────────────┘
     → token masked in logs, kept in $GITHUB_ENV for this job, gone when it ends
     → Azure/static-web-apps-deploy@v1 uploads dist/quotes-ui/browser
```

Workflow changes:

```diff
+permissions:
+  id-token: write
+  contents: read
 ...
+      - name: Azure login (OIDC, managed identity)
+        uses: azure/login@v2
+        with:
+          client-id: ${{ vars.AZURE_CLIENT_ID }}
+          tenant-id: ${{ vars.AZURE_TENANT_ID }}
+          subscription-id: ${{ vars.AZURE_SUBSCRIPTION_ID }}
+
+      - name: Fetch SWA deployment token (not stored)
+        run: |
+          token=$(az staticwebapp secrets list --name "$SWA_NAME" --resource-group "$SWA_RESOURCE_GROUP" \
+            --query "properties.apiKey" -o tsv)
+          echo "::add-mask::$token"
+          echo "SWA_DEPLOY_TOKEN=$token" >> "$GITHUB_ENV"
 ...
-          azure_static_web_apps_api_token: ${{ secrets.AZURE_STATIC_WEB_APPS_API_TOKEN }}
+          azure_static_web_apps_api_token: ${{ env.SWA_DEPLOY_TOKEN }}
```

Azure side (I ran these):

```powershell
$rg = "rg-thinkschool-quotes"
az identity create --name id-github-swa-deploy --resource-group $rg
az identity federated-credential create --name github-day-17-branch-ids --identity-name id-github-swa-deploy `
  --resource-group $rg --issuer "https://token.actions.githubusercontent.com" `
  --subject "repo:thinkbridge-rnd@161419152/ThinkSchool-SahilSonawane@1497214649:ref:refs/heads/day-17-task-1" `
  --audiences "api://AzureADTokenExchange"
# ... the same for refs/heads/main
$swaId = az staticwebapp show --name swa-thinkschool-quotes --resource-group $rg --query id -o tsv
az role assignment create --assignee-object-id <principalId> --assignee-principal-type ServicePrincipal `
  --role Contributor --scope $swaId
```

GitHub: three repository **variables** (client, tenant and subscription IDs). These are identifiers, not
secrets: knowing them doesn't let anyone sign in. Only this repo's workflow, on the two trusted branches, can.

## A second wrong assumption inside the fix

The first run failed at Azure login:

```
Error: AADSTS700213: No matching federated identity record found for presented assertion subject
'repo:thinkbridge-rnd@161419152/ThinkSchool-SahilSonawane@1497214649:ref:refs/heads/day-17-task-1'.
```

The agent had created the federated credentials with the standard subject
`repo:thinkbridge-rnd/ThinkSchool-SahilSonawane:ref:refs/heads/day-17-task-1`. My company's GitHub org uses
a customised OIDC subject that adds immutable org and repo IDs, and Azure matches the subject string exactly.
I recreated both credentials with the subject **copied from the log**, deleted the wrong ones, and re-ran
the job.

## Re-check

- The workflow is green: Install → Unit tests → Build → **Azure login** → **Fetch SWA deployment token** → Deploy.
- GitHub → Settings → Secrets and variables → Actions → **Secrets: none**. Variables: the 3 IDs only.
- `git grep -i -E "api_token|client_secret|password=|SigningKey=|AccountKey=" -- day-17 .github/workflows/swa-deploy.yml`
  finds only the action's input *name* (its value is the runtime env var) and the brief's original wording.
- `az staticwebapp appsettings list` → `"properties": {}`.
- The live site deploys and works (see the README verification log).

## What I'd tell a reviewer

"The agent did what my first brief said, and my first brief contradicted the requirement. I caught it by
re-reading the acceptance criteria before entering a credential, not after. The replacement is stronger than
the original ask: even the deploy authenticates with a managed identity, and the only things in GitHub are
public identifiers."
