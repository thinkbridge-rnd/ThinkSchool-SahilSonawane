# Day 17: The bug I caught: the deploy fell back to a stored secret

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
