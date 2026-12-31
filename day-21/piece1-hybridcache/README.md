# Day 21: HybridCache + stampede protection

`GET /api/quotes/{id}` now reads through `HybridCache`: app memory (L1), then Redis (L2), then SQL Server.

```
GET /api/quotes/{id} -> memory -> Redis -> SQL Server (only on a miss in both, then saved in both)
```

**Why this read:** quotes cannot be edited, the answer is the same for every caller, and each request used to run one
SQL query. The app has no real traffic, so the endpoint was chosen by reasoning and made "hot" by the load test.

The API is a copy of `day-20/piece1-outbox`.

| File | Change |
|---|---|
| `docker-compose.yml` | New: Redis |
| `load-test/load-test.js`, `load-test/stampede.js` | New: k6 scripts |
| `QuotesApi/Program.cs`, `appsettings.json`, `QuotesApi.csproj` | Cache setup, Redis address, two packages |
| `QuotesApi/Repositories/QuoteRepository.cs` | Cached read; the key is cleared on add and delete |

## Results

### Load test: 200 requests/sec for 30 seconds, one quote

| | Before | After |
|---|---|---|
| Requests | 6,001 | 6,000 |
| DB queries | 6,031 | 20 |
| **DB queries/sec** | **201** | **0.7** |
| Median | 4.76 ms | 1.68 ms |
| **p99** | **22.07 ms** | **13.16 ms** |

- **DB queries fell by 99.7%.** The count is for the whole SQL Server, so it includes background work such as the
  outbox relay, which checks for new rows every 2 seconds.
- **Hit rate: at least 99.7%.** This is the share of requests that needed no SQL query of their own:
  `1 - 20 / 6000`. It includes requests that waited for another request's query.
- The "after" run started with quote 2002 not cached.

### Stampede test: 100 simultaneous requests for one uncached quote

| | Without cache | With HybridCache |
|---|---|---|
| Queries for the quote | 100 | **1** |
| DB queries, whole server | 104 | 5 |
| Median response | 934 ms | 538 ms |

All 100 requests succeeded in both runs. For this test only, the read had a 500 ms delay, so that the requests
overlapped, and printed one line per query, so that the queries could be counted. Both were then removed.

## The code

`Program.cs`:

```csharp
builder.Services.AddStackExchangeRedisCache(options =>
    options.Configuration = builder.Configuration.GetConnectionString("Redis")
        ?? throw new InvalidOperationException("ConnectionStrings:Redis is required."));

builder.Services.AddHybridCache(options =>
    options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(5),          // total lifetime, including Redis
        LocalCacheExpiration = TimeSpan.FromMinutes(1) // lifetime in this app's memory
    });
```

`QuoteRepository.GetByIdAsync`:

```csharp
return await cache.GetOrCreateAsync(
    CacheKey(id),                                  // "quote:{id}"
    async token => await dbContext.Quotes          // runs only on a miss
        .AsNoTracking()
        .FirstOrDefaultAsync(q => q.Id == id, token),
    cancellationToken: cancellationToken);
```

**Stampede protection** is built into `GetOrCreateAsync`: when several requests miss the same key at once, the first one
runs the query and the others wait for its result.

**Clearing the cache:** `DeleteAsync` and `AddAsync` call `cache.RemoveAsync(CacheKey(id))` after saving. `AddAsync` does
it because "not found" may have been cached for that id. A future update method must do the same.

## Other checks

| Check | Result |
|---|---|
| Text changed directly in SQL, then read | Old text: the cache answered |
| App restarted, then read | Old text: Redis kept the entry |
| Quote deleted through the API, then read | 404: the key was cleared |

## Limits

- **Stampede protection is per app copy.** Three copies could run up to three queries for the same missing key.
- **Other copies can be out of date for up to 1 minute** after a delete, because `RemoveAsync` clears Redis and the
  memory of the current copy only.
- **Changes made directly in SQL** are not seen until the entry expires (up to 5 minutes).
- **Not tested:** the first request being cancelled while others wait for its query. The query uses that request's
  `DbContext`, so the waiting requests could fail.
- **Measurements:** one run each, with the app, SQL Server, Redis and k6 on one laptop. The query counts are clear
  evidence; the response times are approximate.

## Run it

Needs Docker, k6, the user secrets from the earlier days, and `az login` for the Service Bus workers.

```powershell
docker compose -f C:\Thinkschool\day-5\piece6\docker-compose.yml up -d   # SQL Server
cd C:\Thinkschool\day-21\piece1-hybridcache
docker compose up -d                                                     # Redis
cd QuotesApi
dotnet run -c Release --launch-profile http -- --Serilog:MinimumLevel:Override:Microsoft.EntityFrameworkCore.Database.Command=Warning --Serilog:MinimumLevel:Override:Serilog.AspNetCore=Warning
```

In a second terminal, in `day-21\piece1-hybridcache`:

```powershell
k6 run load-test\load-test.js                  # another quote: -e QUOTE_ID=2003
k6 run load-test\stampede.js
```

DB queries were counted by reading SQL Server's `Batch Requests/sec` counter (a running total, in
`sys.dm_os_performance_counters`) before and after each run.
