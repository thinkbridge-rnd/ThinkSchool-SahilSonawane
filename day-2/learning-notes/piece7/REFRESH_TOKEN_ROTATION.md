# Task 7 – Refresh Token Rotation & Reuse Detection
## Learning and Revision Notes

### 1. Problem Statement

Implement a secure refresh-token authentication system in the Quotes API.

Requirements:
- Access token expires in **15 minutes**.
- Refresh token expires in **7 days**.
- Refresh tokens are stored server-side as hashes.
- Every successful refresh generates a new refresh token.
- Previous refresh tokens become invalid.
- Reusing an old refresh token triggers reuse detection.
- All active tokens in the same token family must be revoked.
- Logout revokes the refresh token.

---

### 2. Access Token vs Refresh Token

| Access Token | Refresh Token |
|---|---|
| Used to access protected APIs | Used to obtain a new access token |
| Expires in 15 minutes | Expires in 7 days |
| JWT format | Random secure string |
| Validated using JWT signature and claims | Validated using database |
| Not stored in our database | Stored as SHA-256 hash |

**Remember:** Access tokens provide API access. Refresh tokens maintain the user's login session.

### 3. What is Refresh Token Rotation?

Refresh token rotation means issuing a new refresh token every time the existing token is successfully used.

Example:

```text
Login
  |
  v
Refresh Token A
  |
  | Refresh request
  v
Refresh Token A revoked
  |
  v
Refresh Token B issued
  |
  | Next refresh request
  v
Refresh Token B revoked
  |
  v
Refresh Token C issued
```

Only the latest active refresh token should be usable.

### 4. Database Design

We created a `RefreshTokens` table.

| Column | Purpose |
|---|---|
| Id | Primary key |
| Token | SHA-256 hash of refresh token |
| UserId | Owner of the token |
| FamilyId | Groups tokens from one login session |
| ExpiresAt | Expiration timestamp |
| RevokedAt | When token was revoked |
| ReplacedByToken | Hash of the replacement token |

**Why FamilyId?**

Imagine a user logs in and receives Token A.

After rotation:

- Token A is revoked.
- Token B is issued.
- Both tokens belong to the same family.

If someone reuses Token A, the server can identify the family and revoke all its active tokens.

A family represents one login session, not necessarily every session belonging to that user.

### 5. Why Store a Hash Instead of the Raw Token?

We generate a secure random token:

```csharp
var rawToken = Base64UrlEncoder.Encode(
    RandomNumberGenerator.GetBytes(64));
```

Then calculate its SHA-256 hash:

```csharp
var hash = SHA256.HashData(
    Encoding.UTF8.GetBytes(rawToken));

var tokenHash = Convert.ToHexString(hash);
```

The database stores `tokenHash`, not `rawToken`.

**Why?**

If the database is compromised, an attacker should not immediately obtain usable refresh tokens.

The raw token is returned to the client only when it is issued.

### 6. Refresh Token Lifecycle

#### Step 1: Login

1. Find the user by email.
2. Verify the password using BCrypt.
3. Generate an access token.
4. Generate a new FamilyId.
5. Generate a refresh token.
6. Store its hash in the database.
7. Return both tokens.

#### Step 2: Refresh

1. Client sends its refresh token.
2. Server hashes the received token.
3. Server searches for the matching database record.
4. Check whether the token exists.
5. Check whether it is expired.
6. Check whether it has already been revoked.
7. If valid, revoke the old token.
8. Generate a replacement token.
9. Store its hash with the same FamilyId.
10. Return the new access and refresh tokens.

#### Step 3: Reuse Detection

Suppose the original token was already rotated:

```text
Token A -> Token B -> Token C
```

Someone sends Token A again.

The server discovers:

- Token A exists.
- Token A is revoked.
- Token A has a ReplacedByToken value.

This indicates possible token theft.

The server revokes all active tokens with the same FamilyId.

```text
Token A: Revoked
Token B: Revoked
Token C: Revoked
```

The user must authenticate again.

#### Step 4: Logout

1. Client sends its refresh token.
2. Server hashes it.
3. Server finds the corresponding record.
4. Server sets RevokedAt.
5. The refresh token can no longer be used.

---

### 7. Important Code Components

**RefreshToken.cs**

Represents a refresh-token database record.

**RefreshTokenService.cs**

Contains the main business logic:

- `GenerateRawToken()` – generates a secure random token.
- `HashToken()` – hashes the token using SHA-256.
- `CreateAsync()` – creates and stores a refresh token.
- `RotateAsync()` – validates and rotates a refresh token, including reuse detection.
- `RevokeAsync()` – revokes a refresh token.

**TokenService.cs**

Responsible for generating JWT access tokens.

**RefreshTokenRequest.cs**

Receives the refresh token from the request body.

**AuthEndpointExtensions.cs**

Defines the authentication endpoints:

- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/logout`

**AppDbContext.cs**

Defines the database configuration, indexes, and relationship between users and refresh tokens.

### 8. Why Use Database Transactions?

Token rotation requires multiple database changes:

1. Revoke the old token.
2. Store the replacement token.
3. Link the old token to its replacement.

These operations should succeed or fail together.

We used a Serializable transaction:

```csharp
await using var transaction =
    await _dbContext.Database.BeginTransactionAsync(
        IsolationLevel.Serializable,
        cancellationToken);
```

After saving:

```csharp
await _dbContext.SaveChangesAsync(cancellationToken);
await transaction.CommitAsync(cancellationToken);
```

**Important:** Transactions help maintain consistency, but they do not automatically solve every concurrency problem. Production systems need appropriate database-level concurrency protection and atomic updates.

### 9. Testing Performed

| Test | Expected result | Actual result |
|---|---|---|
| Login | Both tokens returned | Passed |
| Access token lifetime | 900 seconds | Passed |
| First refresh | New token pair returned | Passed |
| Old token reuse | HTTP 401 | Passed |
| New token after family revocation | HTTP 401 | Passed |
| Logout | HTTP 204 | Passed |
| Refresh after logout | HTTP 401 | Passed |

**Most important test:**

```text
Login -> Token A
Refresh Token A -> Token B
Reuse Token A -> HTTP 401
Use Token B -> HTTP 401
```

This proves that reuse detection revokes the entire token family.

### 10. What Could Break This Implementation?

1. **Concurrent refresh requests:** Two requests may try to rotate the same token simultaneously.
2. **Database failure:** Saving the replacement token or revocation may fail.
3. **Raw token leakage:** Logging or exposing raw refresh tokens could allow session hijacking.
4. **Incorrect family revocation:** Revoking only the reused token would leave other active tokens usable.
5. **Weak JWT signing key:** Attackers could potentially forge access tokens.
6. **Access-token limitation:** Revoking a refresh-token family does not immediately invalidate existing JWT access tokens. They remain valid until expiry unless additional revocation mechanisms are implemented.

### 11. Interview Questions

**Q1. What is refresh token rotation?**

It is a security mechanism where every successful refresh generates a new refresh token and invalidates the previous one.

**Q2. Why do we store refresh tokens as hashes?**

To prevent attackers from directly using refresh tokens if the database is compromised.

**Q3. What is token reuse detection?**

It detects an attempt to use a refresh token that has already been rotated and revoked.

**Q4. What is a token family?**

A group of refresh tokens originating from the same login session, connected through rotation.

**Q5. Why revoke the entire family?**

Because reuse of an old token may indicate that someone has stolen the token chain. Revoking all active tokens in that family prevents continued session use.

**Q6. Why use SHA-256 instead of BCrypt for refresh tokens?**

Refresh tokens are high-entropy random values. SHA-256 is fast and suitable for deterministic lookup. Passwords are human-chosen and require a deliberately slow password-hashing algorithm such as BCrypt.

**Q7. Does logout invalidate an existing access token?**

Not immediately in this implementation. The access token remains valid until its expiration unless a denylist or another revocation mechanism is implemented.

**Q8. Why use a database transaction during rotation?**

To ensure the old token's revocation and new token's creation happen consistently.

### 12. Important Commands to Remember

```powershell
# Build project
dotnet build

# Run API
dotnet run

# List migrations
dotnet ef migrations list

# Check database context
dotnet ef dbcontext info

# Check Git status
git status

# Review latest commit
git log -1 --oneline
```

---

### 13. My Key Learnings

- I learned how refresh-token rotation works.
- I understood secure random token generation and SHA-256 hashing.
- I learned how to store and manage refresh tokens using Entity Framework Core.
- I implemented token-family tracking using GUIDs.
- I understood how reuse detection can identify suspicious session activity.
- I learned why database transactions matter during token rotation.
- I tested successful refresh, token reuse, family revocation, and logout.
- I understood the difference between revoking refresh tokens and revoking already-issued JWT access tokens.

### Final Revision Summary

Remember this sequence:

**Generate → Hash → Store → Validate → Rotate → Revoke → Detect Reuse → Revoke Family**

The main lesson: Refresh-token rotation is not simply about issuing new tokens. It is about maintaining secure sessions and detecting suspicious reuse.




# **Day 2 — Refresh Tokens with Rotation**

This task builds on the JWT authentication you just learned.

In the previous task, you created:

- A login endpoint.
- A JWT access token valid for 15 minutes.
- A refresh token that allows the user to obtain a new access token.

Now you are learning how to manage refresh tokens securely, especially when someone steals or reuses an old token.

The most important concept in this task is **refresh token rotation**.

## **1. Why do we need refresh tokens?**

Imagine you log in to your Quotes API.

The API gives you:

- Access token: valid for 15 minutes.
- Refresh token: valid for 7 days.

After 15 minutes, your access token expires.

Without a refresh token, the user would need to log in again with their email and password.

With a refresh token, the client can request a new access token without asking the user to log in again.

**Token lifetimes**

Access token

**15 minutes**

Refresh token

**7 days**

Illustrative comparison of token lifetimes.

**Remember:**

- Access token → used to access protected APIs.
- Refresh token → used to obtain a new access token.

The refresh token should not be sent with ordinary API requests.

## **2. What is refresh token rotation?**

Refresh token rotation means:

**Every time a refresh token is successfully used, the server issues a new refresh token and invalidates the old one.**

For example:

**Login**

Access Token A + Refresh Token A

Refresh Token A used

**First refresh**

Access Token B + Refresh Token B

Refresh Token A is revoked.

Refresh Token B used

**Second refresh**

Access Token C + Refresh Token C

Refresh Token B is revoked.

Notice that the old refresh token is never reused.

Why is this useful?

Suppose an attacker steals Refresh Token A.

You use it legitimately and receive Refresh Token B.

Now the attacker tries to use Refresh Token A again.

The server detects that Refresh Token A was already used and replaced.

This is called **refresh token reuse detection**.

## **3. Understand the RefreshTokens table**

The assignment asks you to create a database table named `RefreshTokens`.

It contains:

| Column            | Meaning                          |
| ----------------- | -------------------------------- |
| `Token`           | Hashed refresh token             |
| `UserId`          | User who owns the token          |
| `ExpiresAt`       | When the token expires           |
| `RevokedAt`       | When the token was revoked       |
| `ReplacedByToken` | Identifies the replacement token |

Let's understand each column.

### **A. Token (hashed)**

The server should not store the original refresh token.

Instead, it stores a hash.

Example:

Original refresh token:

```
rT_abc123xyz987...
```

Stored value:

```
SHA256(rT_abc123xyz987...)
```

When the client sends the refresh token:

1. Server receives the original token.
2. Server hashes it using the same method.
3. Server searches for the matching hash in the database.
4. If found, it checks whether the token is valid.

Why hash it?

If someone steals your database, they cannot directly use the stored hashes as refresh tokens.

For high-entropy, randomly generated refresh tokens, a cryptographic hash such as SHA-256 is appropriate. This differs from passwords: passwords need a deliberately slow password-hashing algorithm such as BCrypt because people choose predictable passwords.

### **B. UserId**

This connects the refresh token to its owner.

For example:

```
UserId = 15
```

It tells the application which user should receive the new access token.

### **C. ExpiresAt**

This stores the refresh token's expiry date and time.

For example:

```
ExpiresAt = 2026-12-20 10:30:00 UTC
```

After this time, the token must not be accepted.

### **D. RevokedAt**

This tells us whether the token has been invalidated.

- `NULL` means it has not been revoked.
- A date/time means it has been revoked.

### **E. ReplacedByToken**

This connects the old token to its replacement.

For example:

```
Refresh A → Refresh B → Refresh C
```

This relationship helps the server understand token history and detect reuse.

One important design detail: if the `Token` column stores hashes, `ReplacedByToken` should also identify the replacement using its stored hash, not expose the replacement's original secret.

## **4. Understand token families**

A token family is a group of refresh tokens that belong to the same login session and are connected through rotation.

For example:

**Family 1 — User login session**

**Token A**

Revoked

**Token B**

Revoked

**Token C**

Active

**Family 2 — Another login session**

**Token D**

Active

Why have different families?

Suppose the same user logs in from:

- Their laptop.
- Their mobile phone.

These can be two separate login sessions, each with its own refresh token family.

If the laptop's refresh token is stolen, you can revoke the laptop's family without necessarily logging out the mobile session.

### **Important implementation detail**

Your assignment says to revoke every token in the same family when reuse is detected.

To implement this reliably, your data model needs a way to identify family membership.

For example, add:

```
FamilyId
```

Each login creates a new family ID. Every replacement token inherits the same family ID.

Without a family identifier or an equivalent reliable relationship, revoking the entire family becomes more difficult.

## **5. Understand the three operations**

### **A. Login**

When the user logs in:

1. Verify email and password.
2. Generate an access token.
3. Generate a random refresh token.
4. Hash the refresh token.
5. Save its hash and metadata in the database.
6. Return the original refresh token and access token to the client.

Example response:

```
{
  "access_token": "eyJhbGciOiJIUzI1NiJ9...",
  "refresh_token": "random-secret-value",
  "expires_in": 900
}
```

Notice the difference:

- Database stores the hashed refresh token.
- Client receives the original refresh token.

### **B. Refresh**

The client calls:

```
POST /api/auth/refresh
```

Example body:

```
{
  "refresh_token": "random-secret-value"
}
```

The server performs these steps:

1. Hash the refresh token received from the client.
2. Find the matching record in the database.
3. Check whether it exists.
4. Check whether it has expired.
5. Check whether it has already been revoked.
6. Generate a new access token and refresh token.
7. Revoke the old refresh token.
8. Store the replacement relationship.
9. Save the changes and return the new pair.

The old and new token updates should happen in a database transaction.

Why?

Imagine the server revokes the old token but fails before saving the replacement.

The user's session could become unusable.

A transaction helps ensure that the related database changes succeed or fail together.

Also, two simultaneous refresh requests can create a race condition. Use an atomic concurrency strategy so that only one request can successfully rotate a token.

### **C. Logout**

When the user logs out:

```
POST /api/auth/logout
```

The server receives the refresh token and marks it as revoked.

After logout, that refresh token cannot be used to obtain new access tokens.

One nuance: revoking a refresh token does not automatically invalidate an already-issued JWT access token. That access token may remain valid until it expires unless your API uses an additional revocation mechanism.

## **6. Reuse detection — the most important security concept**

Let's understand the attack scenario.

Imagine:

1. You log in and receive Refresh Token A.
2. An attacker steals Refresh Token A.
3. You use Token A legitimately.
4. The server revokes Token A and gives you Token B.
5. The attacker tries to use Token A.

The server finds that Token A has already been replaced.

**Refresh token reuse detected**

The server knows an already-used token has been presented again.

**Required response:**

1. Identify the token's family.
2. Revoke all refresh tokens in that family.
3. Record a security event.
4. Require the user to authenticate again.

   Treat as a potential token leak

Why revoke the entire family?

Because the server cannot reliably know whether the attacker or legitimate user has the current replacement token.

Revoking the family invalidates all refresh tokens associated with that login session.

### **What is a security event?**

A security event is a record that something important happened from a security perspective.

For example:

```
Event: RefreshTokenReuseDetected
UserId: 15
FamilyId: abc-123
Timestamp: 2026-12-13T10:30:00Z
```

You can log this using structured logging:

```
logger.LogWarning(
    "Refresh token reuse detected for user {UserId} and family {FamilyId}",
    userId,
    familyId);
```

Never log the original refresh token. It is a secret.

## **7. What is the complete flow?**

**Normal login and refresh**

1. **Login**

   Issue Access A and Refresh A. Store hash of Refresh A.
2. **Access token expires**

   Client uses Refresh A.
3. **Refresh endpoint**

   Validate A, revoke A, store hash of B.
4. **New tokens returned**

   Return Access B and Refresh B.

**Suspicious reuse**

1. Old Refresh A is presented again.
2. Server discovers A has been replaced.
3. Server revokes the entire family.
4. Server logs the security event and requires a new login.

## **8. What could break?**

| Mistake                           | What could happen                                        |
| --------------------------------- | -------------------------------------------------------- |
| Store raw refresh tokens          | Database theft exposes usable tokens                     |
| Forget to check expiry            | Expired tokens may be accepted                           |
| Forget to check revocation        | Used tokens may be accepted                              |
| Don't rotate tokens               | Stolen refresh tokens can remain usable                  |
| Don't detect reuse                | Token theft may go unnoticed                             |
| Don't track token families        | Entire login session may not be revoked correctly        |
| Don't use transactions            | Old token may be revoked without replacement being saved |
| Allow concurrent refreshes        | Two requests may both attempt to rotate the same token   |
| Log the raw token                 | Secrets may leak into application logs                   |
| Assume logout kills access tokens | Existing JWTs may still work until expiration            |

## **9. Important interview questions**

**Q1. What is refresh token rotation?**

Issuing a new refresh token every time the current refresh token is used and revoking the old one.

**Q2. Why store a hash of a refresh token?**

To prevent someone who steals the database from directly using the stored token values.

**Q3. What is refresh token reuse detection?**

Detecting when an already-revoked and replaced refresh token is presented again.

**Q4. What is a token family?**

A group of refresh tokens connected to the same login session through rotation.

**Q5. Why revoke the entire family after reuse?**

Because the server cannot confidently identify which party possesses the legitimate current token.

**Q6. Why use a database transaction during refresh?**

To ensure revoking the old token and storing its replacement happen consistently.

**Q7. Does logout immediately invalidate an existing JWT access token?**

Not necessarily. A stateless JWT may remain valid until expiration unless additional revocation checks are implemented.

**Q8. Why is a refresh token different from a password?**

A refresh token is a randomly generated secret with high entropy. It should be securely generated, stored as a hash server-side, and rotated. A password is user-selected and needs a slow password-hashing algorithm such as BCrypt.

## **10. What you learned / what would break?**

**What you learned:**

- Why access tokens are short-lived.
- Why refresh tokens have a longer lifetime.
- How to store refresh token hashes in a database.
- How refresh token rotation works.
- How to revoke a token.
- How to detect reuse of an old token.
- Why token families are needed.
- Why transactions and concurrency handling matter.
- How to log security events safely.

**What could break?**

A stolen refresh token could remain usable if the server doesn't revoke it after rotation. A missing family relationship could prevent complete session revocation. A database failure during rotation could leave the user's session in an inconsistent state.

## **11. Quick revision quiz**

**Test your understanding**

5/5 answered

**1. Why do we rotate refresh tokens?**

To make access tokens permanent

To replace a used refresh token and reduce theft risk

To avoid storing users

**Correct**

Every successful refresh replaces the old refresh token with a new one.

**2. What should the database store?**

Original refresh token

Hashed refresh token

User password

**Correct**

Store the hash, while returning the original secret to the client.

**3. What should happen when an old replaced token is reused?**

Ignore it

Issue another token

Revoke its family and log a security event

**Correct**

Reuse may indicate theft, so the whole family should be revoked.

**4. Why use a transaction during rotation?**

To make database changes consistent

To encrypt the JWT

To increase token lifetime

**Correct**

The old token revocation and replacement storage should succeed or fail together.

**5. Does revoking a refresh token automatically invalidate an existing access JWT?**

Yes, always

No, not necessarily

**Correct**

An already-issued JWT can remain valid until expiry unless additional revocation checks exist.

Check answers

## **Score: 5/5**

Try again

**Revision checkpoint:** Try explaining this in your own words:

"Why does the server revoke an old refresh token, issue a new one, and revoke the entire token family if the old token is reused?"

If you can explain that clearly, you've understood the most important security idea in this task.