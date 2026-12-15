# Day 3 -- Task 1: Microsoft Entra ID Authentication

## 1. What did we build?

We integrated **Microsoft Entra ID authentication** into our ASP.NET
Core Quotes API.

We tested a protected API endpoint using an access token issued by
Microsoft Entra ID. The request succeeded and created a quote.

**Successful test result:** `HTTP/1.1 200 OK`

------------------------------------------------------------------------

## 2. Program.cs -- Authentication setup

### Register authentication services

``` csharp
builder.Services.AddJwtAuthentication(builder.Configuration);
```

-   Registers the application's JWT authentication configuration.
-   Our setup supports internal JWT authentication and Microsoft Entra
    ID JWT authentication.
-   The configured smart scheme selects the appropriate authentication
    handler for the incoming token.

### Add authentication and authorization middleware

``` csharp
app.UseAuthentication();
app.UseAuthorization();
```

The order matters:

1.  `UseAuthentication()` identifies the caller by validating the bearer
    token.
2.  `UseAuthorization()` checks whether the authenticated caller is
    allowed to access the endpoint.

**Remember:** - Authentication = Who are you? - Authorization = What are
you allowed to access?

Authentication must run before authorization.

------------------------------------------------------------------------

## 3. How does Entra ID authentication work?

1.  A client obtains an access token from Microsoft Entra ID.
2.  The client sends the token to our API in the HTTP `Authorization`
    header.
3.  The API's authentication handler validates the token.
4.  If the token is valid, ASP.NET Core establishes the user's
    authenticated identity.
5.  Authorization checks whether the endpoint allows that identity.
6.  If access is allowed, the API processes the request.

The token is sent using the **Bearer** authentication scheme:

``` http
Authorization: Bearer <ACCESS_TOKEN>
```

Never share or commit a real access token. Treat it like a password.

------------------------------------------------------------------------

## 4. Important token concepts

  -----------------------------------------------------------------------
  Concept                             Meaning
  ----------------------------------- -----------------------------------
  Issuer (`iss`)                      Identifies who issued the token.
                                      Our API expects the configured
                                      Entra tenant.

  Audience (`aud`)                    Identifies the API for which the
                                      token was issued.

  Signature                           Allows the API to verify that the
                                      token was signed by a trusted
                                      issuer and has not been tampered
                                      with.

  Expiration (`exp`)                  Defines when the token expires.

  Scope (`scp`)                       Describes delegated permissions
                                      granted to the client, when using
                                      delegated access.
  -----------------------------------------------------------------------

**Important:** A token having a valid signature is not enough. The
issuer, audience, expiry, and other configured validation requirements
must also be correct.

------------------------------------------------------------------------

## 5. Generate an Entra access token using Azure CLI

We used this command in **Windows CMD**:

``` cmd
az account get-access-token --tenant <TENANT_ID> --resource <API_RESOURCE_URI> --query accessToken -o tsv
```

What the options mean:

-   `--tenant`: Specifies the Microsoft Entra tenant.
-   `--resource`: Specifies the API resource for which the token is
    requested.
-   `--query accessToken`: Selects only the access-token value.
-   `-o tsv`: Prints the value as plain text.

The command returns an access token. Do not paste the token into source
control, screenshots, or chat messages.

------------------------------------------------------------------------

## 6. Test the protected API using curl

Our protected endpoint:

``` http
POST http://localhost:5115/api/quotes
```

Example CMD command:

``` cmd
curl.exe -i -X POST "http://localhost:5115/api/quotes" -H "Authorization: Bearer <ENTRA_ACCESS_TOKEN>" -H "Content-Type: application/json" --data "{\"author\":\"Sahil\",\"text\":\"Learning Microsoft Entra ID authentication.\"}"
```

Request body:

``` json
{
  "author": "Sahil",
  "text": "Learning Microsoft Entra ID authentication."
}
```

### Actual successful response

``` http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
```

``` json
{
  "id": 7,
  "author": "Sahil",
  "text": "Learning Microsoft Entra ID authentication."
}
```

This confirms that our Entra-authenticated request successfully reached
the protected endpoint and created a quote.

------------------------------------------------------------------------

## 7. What could break authentication?

  -----------------------------------------------------------------------
  Problem                             Expected result / effect
  ----------------------------------- -----------------------------------
  Missing access token                `401 Unauthorized`

  Expired access token                `401 Unauthorized`

  Invalid token signature             `401 Unauthorized`

  Wrong issuer or tenant              `401 Unauthorized`

  Wrong audience                      `401 Unauthorized`

  Incorrect token validation          Authentication may fail, often with
  configuration                       `401`

  Missing required scope or role      Usually `403 Forbidden`, depending
                                      on the authorization policy

  Incorrect middleware order          Authentication or authorization may
                                      not work as intended

  Incorrect endpoint authorization    The endpoint may be unintentionally
  configuration                       unprotected or reject valid callers
  -----------------------------------------------------------------------

### 401 vs 403

-   **401 Unauthorized:** The request is not successfully authenticated.
    For example, the token is missing or invalid.
-   **403 Forbidden:** The caller is authenticated, but does not have
    the permission required by the endpoint.

------------------------------------------------------------------------

## 8. Quick revision

-   `AddJwtAuthentication()` registers the authentication configuration.
-   `UseAuthentication()` authenticates the caller.
-   `UseAuthorization()` checks access permissions.
-   Entra ID issues the access token.
-   The client sends the token as a Bearer token.
-   The API validates the token before allowing access to protected
    endpoints.
-   Issuer tells us who issued the token.
-   Audience tells us which API the token is meant for.
-   Signature validation helps establish that the token is trusted and
    unmodified.
-   A successful `curl` request returned `200 OK` and created a quote.

------------------------------------------------------------------------

## 9. Check your understanding

Try answering these without looking at the notes:

1.  What is the difference between authentication and authorization?
2.  Why must `UseAuthentication()` come before `UseAuthorization()`?
3.  What does the issuer (`iss`) represent?
4.  What does the audience (`aud`) represent?
5.  Why does our API validate the token signature?
6.  What is the difference between HTTP 401 and HTTP 403?
7.  Where does the client send the access token in an HTTP request?
8.  What did our successful `curl` test prove?

### One-minute explanation

"We integrated Microsoft Entra ID authentication into our ASP.NET Core
API. We registered the JWT authentication configuration in `Program.cs`
and added authentication and authorization middleware in the correct
order. We obtained an access token from Entra ID using Azure CLI and
sent it as a Bearer token in a curl request to our protected POST
endpoint. The API validated the token and successfully created a quote,
returning HTTP 200 OK."


# **Day 3 — Wire Entra ID as the Identity Provider**

This task takes your existing JWT authentication and adds **Microsoft Entra ID (formerly Azure Active Directory)** as an external identity provider.

The main idea is:

Your Quotes API previously issued and validated its own JWT tokens. Now it will also trust tokens issued by Microsoft Entra ID.

You will support two types of callers:

1. Internal callers using your own JWT.
2. SPA (Single Page Application) users signing in through Entra ID.

The important concept is that **your API does not need to manage every user's password itself when it uses an external identity provider.**

## **1. First, what is Microsoft Entra ID?**

[File:Microsoft Entra ID color icon.svg - Wikimedia Commons](https://images.openai.com/static-rsc-4/Dlpi2-mzEzSJE_F6kXS3JV_T5Uf9HIRAYDdWk2P8RhGxiEXbmA5e3lzLkqMzCW1oUMOu2VOyoiaq39pz3I1z2-u8Z7SHxSAjKOheNvXIcD92FgyI0fv1aHQJVDipoDltGrva_FSgyK11wgUQZhgkAvvUdc7eHSW5W7J6n6Lkv4k?purpose=inline)

**Microsoft Entra ID**

Microsoft's cloud identity and access management service, previously called Azure Active Directory (Azure AD).

Think of Entra ID as an external service responsible for user identity and sign-in.

For example, imagine your Quotes API is used by 1,000 customers.

If you manage passwords yourself, you are responsible for:

- Password storage.
- Password reset.
- Multi-factor authentication.
- Account protection.
- Sign-in security.

If you delegate authentication to Entra ID, Microsoft provides those identity-management capabilities.

Your API still has to validate tokens and enforce its own authorization rules.

### **Self-hosted JWT vs Entra ID**

| Self-hosted JWT                           | Entra ID                                    |
| ----------------------------------------- | ------------------------------------------- |
| Your API issues tokens                    | Entra issues tokens                         |
| You manage user credentials               | Entra manages sign-in                       |
| You maintain signing-key security         | Entra manages its signing keys              |
| Useful for internal systems               | Useful for external identity and SSO        |
| You implement account-management features | Entra provides identity-management features |

**Interview point:** Delegating authentication does not mean delegating authorization. Your Quotes API must still decide which authenticated users can create or delete quotes.

## **2. Understand the important Entra terms**

Your assignment asks you to register an API in the Azure portal and note three values.

### **A. Tenant ID**

A tenant is an organization's identity directory in Microsoft Entra ID.

It contains things such as:

- Users.
- Groups.
- Applications.
- Identity settings.

The Tenant ID uniquely identifies that directory.

Example:

```
12345678-1234-1234-1234-123456789abc
```

Your API uses the tenant ID to know which Entra directory it trusts.

### **B. Client ID**

When you register an application in Entra ID, Microsoft assigns it an Application (client) ID.

Example:

```
abcdef12-3456-7890-abcd-ef1234567890
```

It identifies an application registration.

Important: Your API application and your SPA can have separate app registrations and therefore separate client IDs.

### **C. Audience**

Audience answers:

**"Which application or API is this access token intended for?"**

Imagine a token issued for your Quotes API.

Its audience must identify your Quotes API, not some unrelated application.

For an Entra API registration, the audience commonly corresponds to the API's Application ID URI or application client ID, depending on the configuration.

Your API should validate the audience expected for its own registration.

### **Easy way to remember**

| Value     | Question it answers                |
| --------- | ---------------------------------- |
| Tenant ID | Which identity directory?          |
| Client ID | Which application?                 |
| Audience  | Which API is this token meant for? |

## **3. What is App Registration?**

Before your API can trust Entra ID, you must register your application in the Azure portal.

An App Registration tells Entra ID:

"This application exists, and it wants to use Microsoft identity services."

For your Quotes API, the registration represents the API that will receive access tokens.

[Call an ASP.NET Core web API with cURL - Microsoft identity platform | Microsoft Learn](https://images.openai.com/static-rsc-4/pmyX-10rtF_Uhfks2tz9EDO5HKxMIaXR1JMpwwna3FakYGsIOq26q3Ab_qElFK2p-8dkDM7ykbF9mRwfSPpuw-3OKgLAgczsNYBaGwTbbOn2TsobGijDqrisNfYyrdF0rPXCs4VYaNYwJK_77-PJw4bebnBZcsUFS7jpU19YMaU?purpose=inline)

[learn.microsoft.com](https://learn.microsoft.com/en-us/entra/identity-platform/howto-call-a-web-api-with-curl?utm_source=chatgpt.com)

Typical steps:

1. Open the Microsoft Entra admin center.
2. Navigate to **App registrations**.
3. Select **New registration**.
4. Enter an application name, such as `QuotesApi`.
5. Select the supported account types appropriate for your application.
6. Register the application.
7. Record its Tenant ID and Client ID.
8. Configure the API's exposed scopes and audience.

### **What are exposed scopes?**

A scope represents a permission that a client application can request.

For example:

```
quotes.read
quotes.write
```

You might define:

- `quotes.read`: permission to read quotes.
- `quotes.write`: permission to create or modify quotes.

The SPA requests permission to access your API. Entra issues an access token containing the granted permissions.

Your API then checks whether the token has the required permission.

**Important:** Registering an API alone does not automatically configure all permissions. You must expose the API and configure the client application's API permissions as appropriate.

## **4. What does Authority mean?**

Your assignment gives this configuration:

```
https://login.microsoftonline.com/{tenant}/v2.0
```

This is called the Authority URL.

Let's break it down:

| Part                        | Meaning                                 |
| --------------------------- | --------------------------------------- |
| `login.microsoftonline.com` | Microsoft's identity platform           |
| `{tenant}`                  | Your Entra tenant ID                    |
| `/v2.0`                     | Microsoft identity platform v2 endpoint |

The Authority tells your API where to find identity-provider information.

Your API uses the provider's OpenID Connect metadata to discover information such as:

- Token issuer.
- Supported signing algorithms.
- Public signing keys.
- Token validation endpoints.

### **What are signing keys?**

Entra signs its tokens using private signing keys.

Your API obtains the corresponding public keys from Entra's published metadata.

It uses those public keys to verify the token signature.

This is different from your own HS256 JWT implementation:

| Your JWT                     | Entra JWT                  |
| ---------------------------- | -------------------------- |
| HS256                        | Commonly RS256             |
| Shared secret                | Public/private key pair    |
| Your API manages signing key | Entra manages signing keys |
| Your API issues token        | Entra issues token         |

Your API does not need Entra's private signing key. It only needs to validate the signature using the published public keys.

## **5. What does AddJwtBearer do?**

Previously, you configured JWT authentication for tokens issued by your own application.

Now you need another JWT authentication scheme for Entra-issued tokens.

Conceptually:

```
.AddJwtBearer("EntraJwt", options =>
{
    options.Authority =
        "https://login.microsoftonline.com/{tenant}/v2.0";

    options.TokenValidationParameters.ValidAudience =
        "your-api-audience";
});
```

This is an illustrative configuration, not your complete implementation.

Let's understand the important properties.

- `"EntraJwt"`: the name of the authentication scheme.
- `Authority`: tells ASP.NET Core where to discover the identity provider.
- `ValidAudience`: identifies the API for which the token must have been issued.

When an Entra access token arrives, ASP.NET Core checks:

1. Is the token signed by a trusted Entra signing key?
2. Is the issuer trusted?
3. Is the audience correct?
4. Has the token expired?
5. Are the token's other validation requirements satisfied?

If validation succeeds, ASP.NET Core creates an authenticated user identity.

**Important:** Don't disable issuer, audience, lifetime or signature validation just to make a token work.

## **6. Why do we need two authentication schemes?**

This is the main architectural concept in this assignment.

Your Quotes API must accept two kinds of JWTs.

**Two types of callers**

**Internal caller**

Your own JWT issuer

**SPA user**

Microsoft Entra ID

**Quotes API**

**Authentication scheme selection**

Choose the appropriate JWT validator

**Authenticated user identity**

**Authorization and API endpoint**

If you configure only your own JWT scheme, Entra tokens will not automatically be accepted.

If you configure only Entra, your existing internal callers using your own JWT may stop working.

That's why you need both.

## **7. What is AddPolicyScheme?**

This is the clever part of the assignment.

`AddPolicyScheme` allows ASP.NET Core to select an authentication scheme dynamically.

For example:

- Token from your internal issuer → use `InternalJwt`.
- Token from Microsoft Entra → use `EntraJwt`.

Your assignment says to select based on the issuer claim.

The issuer claim is commonly called `iss`.

Example internal token payload:

```
{
  "iss": "QuotesApi",
  "aud": "QuotesApiClient"
}
```

Example Entra token payload:

```
{
  "iss": "https://login.microsoftonline.com/tenant-id/v2.0",
  "aud": "your-api-audience"
}
```

An illustrative policy scheme configuration:

```
.AddPolicyScheme("Smart", "JWT selector", options =>
{
    options.ForwardDefaultSelector = context =>
    {
        // Inspect the incoming token's issuer.
        // Select InternalJwt or EntraJwt.
    };
});
```

The selector chooses which validator should handle the token.

**Important security detail:** The issuer read by the selector is not trusted yet. It is only used to choose a validation scheme. The selected JWT bearer handler must still independently validate the signature, issuer, audience and expiry.

Never accept a token merely because its decoded `iss` claim looks correct.

### **Interview question: Why use AddPolicyScheme?**

It allows one API to support multiple authentication providers without manually duplicating authentication logic across every endpoint.

## **8. How does the SPA get an Entra access token?**

SPA means Single Page Application.

Examples include applications built with:

- React.
- Angular.
- Vue.

Imagine your Quotes API has a React frontend.

The flow looks like this:

1. **User opens the SPA**

   The user selects Sign in.
2. **SPA redirects to Entra ID**

   Entra handles the sign-in process.
3. **User authenticates**

   For example, with their organizational account.
4. **SPA obtains an access token**

   The token is intended for your Quotes API.
5. **SPA calls Quotes API**

   It sends the access token in the Authorization header.
6. **Quotes API validates the token**

   The Entra authentication scheme validates it.

Example API request:

```
GET /api/quotes
Authorization: Bearer <entra_access_token>
```

Remember the distinction from your previous task:

- ID token: tells the SPA about the signed-in user.
- Access token: authorizes calls to the Quotes API.

Your backend should receive the access token, not the ID token.

## **9. What is az account get-access-token?**

Your assignment also gives a way to test Entra authentication without building a SPA first.

Azure CLI can request an access token.

Example:

```
az login

az account get-access-token --resource "YOUR_API_APP_ID_URI"
```

The command returns token information, including an access token.

However, there is an important detail: `--resource` is associated with the older v1 resource-based token request style. For a v2 API registration, you may instead need to request a scope, for example:

```
az account get-access-token --scope "api://YOUR_API_CLIENT_ID/quotes.write"
```

The exact scope must exist in your Entra app registration and be granted to the client.

Also, having an Azure CLI login does not guarantee that the user has permission to obtain a token for your API.

## **10. How do you test this?**

You should test both authentication schemes separately.

| Test                                    | Expected result  |
| --------------------------------------- | ---------------- |
| No token on protected endpoint          | 401 Unauthorized |
| Valid internal JWT                      | Accepted         |
| Valid Entra access token                | Accepted         |
| Expired Entra token                     | 401 Unauthorized |
| Wrong audience                          | 401 Unauthorized |
| Untrusted issuer                        | 401 Unauthorized |
| Valid token without required permission | 403 Forbidden    |

Example PowerShell request:

```
curl.exe -k -i `
  -H "Authorization: Bearer YOUR_ENTRA_ACCESS_TOKEN" `
  "https://localhost:7072/api/quotes"
```

Use an actual access token obtained for your Quotes API.

Don't paste real tokens into GitHub commits, screenshots or public logs.

## **11. What is the connection to Azure App Service?**

Your assignment mentions Azure App Service because this authentication configuration becomes particularly useful when you deploy your API.

[Use Azure App Service with Azure Traffic Manager | Microsoft Learn](https://images.openai.com/static-rsc-4/CF5WMXUnavaAJSSTx2QlIORAC9Rc9rwVkgxaHpkN7iVZcPzNyVprNexcDGAcT9ScVs5L5PS4i-BFhNur7zIG_848p4q_O7tGaR-KR2mMPSLjKnQNa1dncGnZjdmurFhHu8tP3Ha4H9QlGgC8IvfJ5sA0cwVUPeUwzwnk_TOAplw?purpose=inline)

[learn.microsoft.com](https://learn.microsoft.com/pl-pl/azure/traffic-manager/traffic-manager-use-azure-app-service?utm_source=chatgpt.com)

Azure App Service is Microsoft's managed hosting platform for web applications and APIs.

When deploying Quotes API:

- The API runs on Azure App Service.
- Entra ID remains responsible for issuing identity tokens.
- Your API validates tokens when requests arrive.
- Configuration values such as tenant ID and audience are stored in application settings.
- Signing secrets for your internal JWT scheme must be stored securely, not committed to source control.

One important distinction: App Service hosting and Entra authentication are separate things. Hosting your API on Azure App Service does not automatically mean that your API validates Entra bearer tokens. You still need to configure your application or an appropriate App Service authentication integration.

## **12. Common mistakes and interview questions**

| Mistake                           | Why it matters                                                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Wrong tenant ID                   | API trusts the wrong identity directory                                                                          |
| Wrong audience                    | Legitimate token may be rejected, or an incorrectly configured API may accept a token meant for another resource |
| Missing Entra scheme              | Entra-issued tokens cannot be validated                                                                          |
| Missing internal scheme           | Existing internal callers may stop working                                                                       |
| Accepting ID token                | Token is intended for the client, not API authorization                                                          |
| Skipping signature validation     | Forged tokens may be accepted                                                                                    |
| Trusting only the issuer selector | Unvalidated claims are not proof of token authenticity                                                           |

**Q1. What is Microsoft Entra ID?**

A cloud identity provider that manages users, sign-in and access tokens.

**Q2. What is the difference between Tenant ID and Client ID?**

Tenant ID identifies the directory. Client ID identifies an application registration.

**Q3. What is the purpose of Authority?**

It identifies the identity provider and allows the API to discover its token-validation metadata.

**Q4. Why does the API need ValidAudience?**

To ensure that the access token was issued for the Quotes API.

**Q5. Why use two JWT schemes?**

To support both internally issued JWTs and externally issued Entra tokens.

**Q6. What is AddPolicyScheme?**

It selects the appropriate authentication scheme dynamically based on the incoming request.

**Q7. Does Entra ID replace authorization inside your API?**

No. Entra authenticates the user and issues tokens. Your API still enforces its own permissions.

## **13. What you learned / what could break?**

**What you learned:**

- What Microsoft Entra ID does.
- Why applications are registered in Entra.
- What Tenant ID, Client ID and Audience mean.
- How an Authority URL works.
- How Entra signs tokens.
- How `AddJwtBearer()` validates external tokens.
- Why your API needs two authentication schemes.
- How `AddPolicyScheme()` selects the correct scheme.
- How a SPA obtains and sends an access token.
- How Entra authentication fits into Azure App Service deployment.

**What could break?**

- Incorrect tenant configuration.
- Incorrect audience.
- Missing authentication scheme.
- Selecting the wrong scheme.
- Accepting ID tokens instead of API access tokens.
- Missing authorization scopes.
- Trusting an issuer without validating the actual JWT.

## **14. Quick revision quiz**

**Test your understanding**

5/5 answered

**1. What is Microsoft Entra ID?**

A database

An identity provider

A programming language

**Correct**

Entra ID manages identities, sign-in and token issuance.

**2. What does Tenant ID identify?**

An identity directory

A user's password

A JWT algorithm

**Correct**

Tenant ID identifies the Entra directory.

**3. What does ValidAudience check?**

Whether the token is expired

Whether the token is intended for this API

Whether the user has a database account

**Correct**

Audience validation ensures the token is intended for the receiving API.

**4. Why use AddPolicyScheme?**

To create database tables

To select an authentication scheme dynamically

To generate refresh tokens

**Correct**

It routes requests to the appropriate JWT validation scheme.

**5. Which token should the SPA send to Quotes API?**

ID token

Access token

Password

**Correct**

The API expects an access token intended for it.

Check answers

## **Score: 5/5**

Try again

**Revision checkpoint:** Explain this sentence in your own words:

"My Quotes API supports two authentication providers. Internal callers use our own JWT, while SPA users authenticate through Microsoft Entra ID. The API selects the correct validation scheme and validates the token before allowing access."

One practical note for your Azure work: you previously encountered a subscription/tenant-access issue with Azure CLI. That is separate from understanding Entra authentication; if the CLI command fails again, we should diagnose the account and tenant access rather than changing your JWT validation to make the test pass.&#x20;