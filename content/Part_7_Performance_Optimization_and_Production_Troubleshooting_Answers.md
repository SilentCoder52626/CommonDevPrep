# Part 7 – Performance Optimization and Production Troubleshooting
## Senior .NET Developer Interview Answers

Answers follow questions 229–265 in the original interview preparation guide. Examples cover **legacy ASP.NET MVC 5 on IIS with jQuery** as well as **modern ASP.NET Core (.NET 8+)**, SQL Server, and browser tooling. **Redis and distributed caching are listed in the guide as preparation areas.** Present them as design knowledge unless you have used them in production. Production troubleshooting is one of the strongest topics for experience-based stories, so use real incidents where you can describe them accurately.

### Topics covered
- Investigating slow APIs and slow queries; measuring before optimizing
- Caching: in-memory, distributed, Redis, invalidation, stampede prevention
- Loading large data sets, pagination, avoiding unnecessary database calls, connection pooling
- Memory leaks, `IDisposable`, `using` vs `await using`, GC pressure, high-traffic optimization
- jQuery internals (`.load`, ready vs load, event delegation, `.on`/`.click`/`.delegate`), AJAX concurrency, script debugging
- Pages with many DataGrids/Select2 controls, client vs server pagination, event-handler leaks, Largest Contentful Paint
- Production debugging: environment-only failures, intermittent `NullReferenceException`, SQL timeouts, isolating the failing tier
- Centralized exception logging, peak-hour deadlocks, high CPU on IIS, sudden HTTP 500s
- Safe database schema deployment and rollback of faulty deployments

---

## 16. Backend performance

### 229. An API takes 10 seconds to respond. How would you investigate the problem?

**Principle: measure, don't guess.** Find **where** the 10 seconds is spent before changing anything.

**Step 1: clarify the symptom**
- Is it always slow, or only for certain inputs, users, times (peak hours, month end), or servers?
- When did it start: after a deployment, data growth, or a configuration or infrastructure change?
- Is it the first request only (cold start: JIT, cache warm-up, IIS app pool startup) or every request?

**Step 2: break down the request time**
| Where | How to measure |
|---|---|
| Client/network | Browser DevTools Network timing (queueing, TTFB, content download); `curl -w "%{time_starttransfer}"` from the server's network |
| Web server pipeline | Request duration logs (Serilog request logging, IIS logs `time-taken`), APM traces (Application Insights, OpenTelemetry) |
| Database | APM dependency timings, EF Core command logging with durations, Query Store, Extended Events |
| External dependencies | `HttpClient` telemetry (duration per dependency), logs around calls |
| CPU/GC/thread pool | `dotnet-counters` (CPU, GC, thread pool queue length), PerfMon on IIS |

A quick technique is a **Server-Timing header** or structured timing logs per phase:
```csharp
var sw = Stopwatch.StartNew();
var loan = await loans.GetDetailsAsync(id, ct);              var dbMs = sw.ElapsedMilliseconds;
var score = await bureau.GetScoreAsync(loan.NationalId, ct); var bureauMs = sw.ElapsedMilliseconds - dbMs;
logger.LogInformation("Loan details {LoanId}: db={DbMs}ms bureau={BureauMs}ms total={Total}ms", id, dbMs, bureauMs, sw.ElapsedMilliseconds);
Response.Headers["Server-Timing"] = $"db;dur={dbMs}, bureau;dur={bureauMs}";   // visible in browser DevTools → Timing
```

**Step 3: typical root causes and fixes**
| Finding | Typical cause | Fix |
|---|---|---|
| Many DB calls per request | N+1 queries, lazy loading | Projection, `Include`, batching (Part 3, Q92) |
| One slow query | Missing index, scan, parameter sniffing, blocking | Execution plan analysis, index, rewrite (Part 3, Q110) |
| Huge response | Returning thousands of rows / full entities | Pagination, projection, compression |
| Slow external call | Third-party latency, no timeout | Timeouts, caching, async processing, circuit breaker |
| CPU-bound work | Heavy calculation, serialization, regex, Excel generation | Optimize algorithm, background job, caching |
| Waiting for threads | **Thread pool starvation** from sync-over-async (`.Result`, `.Wait()`) | Async end to end |
| Blocking/locks | Long transactions, lock contention | Shorter transactions, RCSI, indexing |
| Cold start | App pool recycle, JIT, cache warm-up | IIS Always Running + preload, warm-up endpoints, ReadyToRun |

**Step 4: verify and prevent.** Compare before/after in the same environment with production-like data. Add **alerts on latency percentiles (p95/p99)**, not just averages, and add a performance test for the endpoint.

**Interview structure:** *reproduce → measure per layer → find the bottleneck → fix the root cause → verify → prevent regression*. Add a real example if you have one (for example, a loan list API that was slow because of N+1 queries, fixed with projection).

---

### 230. How do you identify slow database queries?

**1. From the application side**
- **APM / OpenTelemetry / Application Insights dependency tracking:** shows SQL calls per request with durations.
- **EF Core logging** (`Microsoft.EntityFrameworkCore.Database.Command` at `Information`) logs commands with elapsed time. A **slow-query interceptor** logs only queries above a threshold:
```csharp
public sealed class SlowQueryInterceptor(ILogger<SlowQueryInterceptor> log) : DbCommandInterceptor
{
    public override ValueTask<DbDataReader> ReaderExecutedAsync(DbCommand cmd, CommandExecutedEventData e, DbDataReader result, CancellationToken ct = default)
    {
        if (e.Duration > TimeSpan.FromMilliseconds(500))
            log.LogWarning("Slow query {Ms} ms: {Sql}", (long)e.Duration.TotalMilliseconds, cmd.CommandText);   // no parameter values (PII)
        return base.ReaderExecutedAsync(cmd, e, result, ct);
    }
}
```
- EF6: `Database.Log`, or an `IDbCommandInterceptor` with timings. MiniProfiler for per-page query counts and timings in development.

**2. From SQL Server**
- **Query Store** (SQL Server 2016+): top resource-consuming queries, regressed queries, and plan history. This is the best starting point in production.
- **DMVs**: top queries since the plan was cached:
```sql
SELECT TOP (20)
       qs.execution_count,
       qs.total_elapsed_time / qs.execution_count / 1000  AS avg_ms,
       qs.total_logical_reads / qs.execution_count        AS avg_reads,
       qs.total_worker_time / 1000                         AS total_cpu_ms,
       SUBSTRING(t.text, qs.statement_start_offset / 2 + 1,
                 (CASE qs.statement_end_offset WHEN -1 THEN DATALENGTH(t.text) ELSE qs.statement_end_offset END - qs.statement_start_offset) / 2 + 1) AS statement_text,
       p.query_plan
FROM sys.dm_exec_query_stats qs
CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) t
CROSS APPLY sys.dm_exec_query_plan(qs.plan_handle) p
ORDER BY qs.total_worker_time DESC;      -- or avg_ms / total_logical_reads
```
- **Currently running and blocked queries**: `sys.dm_exec_requests` (Part 3, Q110), or community tools such as `sp_WhoIsActive`.
- **Extended Events** session capturing `sql_statement_completed` / `rpc_completed` with `duration > 1s` (lightweight compared with the legacy SQL Profiler).

**3. Rank by impact.** A 50 ms query executed 2 million times per day can matter more than a 5-second report run once a day. Look at **total** CPU/reads as well as the average.

**4. Then analyze each candidate:** the actual execution plan, `SET STATISTICS IO, TIME ON`, estimated vs actual rows, scans, key lookups, implicit conversions, and spills (Part 3, Q109).

---

### 231. What is caching?

**Caching stores the result of an expensive operation (database query, computation, external call, rendered output) in faster storage so later requests can reuse it** instead of recomputing it. It trades **freshness and memory** for **speed and reduced load**.

**Levels of caching in a web application**
| Level | Example |
|---|---|
| Browser | `Cache-Control`, `ETag` for static files and API GETs |
| CDN / reverse proxy | Static assets, public content |
| Output/response caching | ASP.NET Core **Output Caching** middleware (.NET 7+), MVC 5 `[OutputCache]` |
| Application data cache | `IMemoryCache`, `IDistributedCache` (Redis), `HybridCache` (.NET 9+) |
| ORM / database | SQL Server buffer pool and plan cache (automatic) |

**Good candidates:** data that is **read often, changes rarely, and is expensive to produce**, such as reference data (branches, loan products, interest rate tables, district and municipality lists, dropdown values), configuration, permissions per user (short TTL), and results of expensive external calls (credit bureau, with an appropriate TTL and consent).

**Poor candidates:** frequently changing **transactional** data where staleness is risky (account balances, outstanding loan amount, approval status), highly personalized data with low reuse, and anything containing secrets unless protected.

**Cache-aside (the most common pattern):**
```csharp
public async Task<IReadOnlyList<BranchDto>> GetBranchesAsync(CancellationToken ct) =>
    (await cache.GetOrCreateAsync("ref:branches", async entry =>
    {
        entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(1);
        entry.Size = 1;                                            // required if SizeLimit is configured
        return await db.Branches.AsNoTracking().Where(b => b.IsActive)
                               .Select(b => new BranchDto(b.Id, b.Code, b.Name)).ToListAsync(ct);
    }))!;
```

**Trade-offs to mention:** stale data (invalidation, Q234), memory usage (limits and eviction), consistency across servers (Q232), cache stampedes (Q235), and complexity in debugging ("is it the cache?"). **Measure first.** Caching hides slow queries instead of fixing them, so fix obvious query problems before caching.

---

### 232. Explain In-Memory Cache and Distributed Cache.

| | In-memory cache (`IMemoryCache`) | Distributed cache (`IDistributedCache`, e.g. Redis, SQL Server) |
|---|---|---|
| Location | Inside the application process memory | External shared service |
| Speed | Fastest (no network, no serialization) | Network round trip + serialization (typically sub-millisecond to a few ms) |
| Shared across servers | **No**, each instance has its own copy | **Yes**, all instances see the same data |
| Survives app restart/recycle | No (lost on IIS app pool recycle / deployment) | Yes |
| Stored values | Any .NET object (by reference) | Bytes (serialize to JSON/MessagePack) |
| Consistency with multiple servers | Each server may hold different versions; invalidation affects only the local server | One source; invalidation is visible to all |
| Capacity | Limited by process memory; competes with the app (GC pressure) | Scales separately |
| Operational cost | None | Infrastructure to run, secure, and monitor |

```csharp
// In-memory
builder.Services.AddMemoryCache(o => o.SizeLimit = 10_000);      // bound the cache to avoid unbounded growth

// Distributed (Redis)
builder.Services.AddStackExchangeRedisCache(o =>
{
    o.Configuration = builder.Configuration.GetConnectionString("Redis");
    o.InstanceName = "loanapi:";
});

public async Task<LoanProductDto?> GetProductAsync(string code, CancellationToken ct)
{
    var key = $"product:{code}";
    var cached = await distributedCache.GetStringAsync(key, ct);
    if (cached is not null) return JsonSerializer.Deserialize<LoanProductDto>(cached);

    var product = await db.LoanProducts.AsNoTracking().Where(p => p.Code == code)
                          .Select(p => new LoanProductDto(p.Code, p.Name, p.MaxAmount, p.InterestRate)).FirstOrDefaultAsync(ct);
    if (product is not null)
        await distributedCache.SetStringAsync(key, JsonSerializer.Serialize(product),
            new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(30) }, ct);
    return product;
}
```

**Choosing**
- **Single server, small reference data:** in-memory is simplest and fastest.
- **Multiple servers / load-balanced, need consistency, large data, or the cache must survive restarts:** distributed.
- **Two-level (L1 in-memory + L2 distributed):** fast local reads with shared invalidation. **.NET 9+ `HybridCache`** provides this, with built-in **stampede protection** and tag-based invalidation (Q235).

**Pitfalls**
- **Mutating cached objects** from `IMemoryCache` changes them for everyone (shared reference). Cache immutable DTOs or records.
- Unbounded `IMemoryCache` growth causes memory pressure. Set `SizeLimit` and expirations.
- In-memory caches on a **web farm** cause "user sees different data depending on the server". Use a short TTL or a distributed/hybrid cache.
- **Legacy MVC 5:** `HttpRuntime.Cache` / `MemoryCache.Default` are in-process and lost on app pool recycle.

---

### 233. What is Redis?

**Redis** is an open-source, **in-memory data structure store** used as a **distributed cache**, message broker (pub/sub, streams), session store, rate-limiter backend, and distributed lock service. Data is held in memory (very fast), with optional persistence to disk.

**Data structures beyond simple key–value**
| Type | Use case in a banking app |
|---|---|
| String | Cached JSON (loan product, user permissions), counters |
| Hash | An object's fields (cached customer summary) |
| List | Simple queues, recent activity |
| Set / Sorted set | Unique items; leaderboards and time-ordered items (sliding-window rate limiting) |
| Stream | Append-only event log with consumer groups |
| Pub/Sub | Cache invalidation messages to all app servers |

**Key features**
- **TTL/expiry** per key, and **eviction policies** when memory is full (`allkeys-lru`, `volatile-ttl`).
- **Atomic operations** (`INCR`, `SET key value NX PX 30000`), useful for rate limiting and **distributed locks**.
- **Persistence:** RDB snapshots and/or AOF (append-only file). A cache usually tolerates data loss, but session or lock usage must consider it.
- **High availability:** replication with Sentinel failover, or **Redis Cluster** (sharding). Managed offerings include Azure Cache for Redis.
- Mostly **single-threaded command execution**, so a slow command (`KEYS *`, huge values) blocks everyone. Use `SCAN` and keep values small.

**.NET usage**
```csharp
// High-level: IDistributedCache (Microsoft.Extensions.Caching.StackExchangeRedis), see Q232
// Low-level: StackExchange.Redis; register ONE shared multiplexer (it is thread-safe and expensive to create)
builder.Services.AddSingleton<IConnectionMultiplexer>(_ => ConnectionMultiplexer.Connect(redisConnectionString));

public sealed class OtpAttemptLimiter(IConnectionMultiplexer redis)
{
    public async Task<bool> TryRegisterAttemptAsync(string userId)
    {
        var db = redis.GetDatabase();
        var key = $"otp-attempts:{userId}";
        var attempts = await db.StringIncrementAsync(key);
        if (attempts == 1) await db.KeyExpireAsync(key, TimeSpan.FromMinutes(15));
        return attempts <= 5;                                     // max 5 OTP attempts per 15 minutes
    }
}
```

**Production considerations**
- **Security:** require authentication (ACLs/password), **TLS**, and private network access only. Never expose Redis to the internet. Do not store sensitive data unencrypted unless policy allows.
- **Key design:** namespaced keys (`loanapi:product:HL01`), with TTLs on almost everything.
- **Failure handling:** the application should **degrade gracefully** when Redis is unavailable (fall back to the database, with short timeouts), not fail every request.
- **Monitoring:** memory usage, evictions, hit ratio, latency, connected clients.
- **Licensing note:** Redis changed its license in 2024 (source-available, then added AGPL in 2025). Valkey is a community open-source fork. Organizations check licensing and managed-service terms. This is a good awareness point, but not a deep interview topic.

**Your experience:** treat Redis as a preparation topic. Explain where you *would* use it in LOAMS-type systems (reference data cache across servers, rate limiting, distributed locks for EOD jobs) and the trade-offs.

---

### 234. What is cache invalidation?

**Cache invalidation is removing or updating cached data when the underlying source changes**, so users do not see stale data. It is famously one of the "two hard things in computer science", because you must balance freshness, performance, and complexity.

**Strategies**
| Strategy | How | Pros | Cons |
|---|---|---|---|
| **Time-based expiration (TTL)** | Absolute (`expire after 30 min`) or sliding (`expire after 10 min without access`) | Simple, self-healing | Data can be stale for up to the TTL |
| **Explicit invalidation on write** | After updating data, remove/update the cache key | Fresh data immediately | Every write path must remember to invalidate; multi-server issues |
| **Write-through** | Write to the cache and database together | Cache always populated | More write latency; still needs failure handling |
| **Event-based invalidation** | Publish a "product changed" event; all servers evict | Works across servers and services | Messaging infrastructure; eventual |
| **Versioned keys** | Include a version in the key (`products:v42`); bump the version on change | No delete races; old entries expire naturally | Need to store/lookup the current version |
| **Tag-based** | Group entries by tag (`branch:12`) and evict by tag | Evict related entries together | Supported by Output Caching and `HybridCache`; manual otherwise |

```csharp
public async Task UpdateProductAsync(UpdateProductCommand cmd, CancellationToken ct)
{
    var product = await db.LoanProducts.SingleAsync(p => p.Code == cmd.Code, ct);
    product.Update(cmd.Name, cmd.MaxAmount, cmd.InterestRate);
    await db.SaveChangesAsync(ct);                                  // 1. commit the source of truth first

    await cache.RemoveAsync($"product:{cmd.Code}", ct);             // 2. then invalidate (next read reloads)
    await cache.RemoveAsync("product:list", ct);                    // remember derived/aggregate keys too
}
```

**Pitfalls and senior points**
- **Order matters:** update the database first, then invalidate. Invalidating first allows another request to repopulate the cache with **old** data before the commit. Under high concurrency, a race can still occur; short TTLs as a safety net or versioned keys mitigate it.
- **Multiple servers with `IMemoryCache`:** invalidation on server A does not clear server B. Use a distributed cache, a backplane (Redis pub/sub), `HybridCache`, or short TTLs.
- **Derived data:** a product change might affect cached lists, dropdowns, and computed eligibility results. Map out dependent keys, or use tags.
- **Changes outside the app** (DBA scripts, other systems) bypass invalidation. A TTL is always a safety net.
- **Financial data:** do not cache values where staleness causes wrong decisions (balances, limits), or cache them only for very short periods with clear UI timestamps ("as of 10:15").

---

### 235. How do you prevent cache stampedes?

A **cache stampede** (thundering herd / dogpile) happens when a popular cache entry **expires** (or the cache is cleared after a deployment) and **many concurrent requests simultaneously miss** and all hit the database or external service to rebuild the same value. This can overload the database exactly at peak time.

**Note:** `IMemoryCache.GetOrCreateAsync` is **not** stampede-safe. Concurrent callers can all execute the factory.

**Techniques**

**1. Single-flight / request coalescing:** only one caller rebuilds a key and the others wait for its result.
```csharp
public sealed class CoalescingCache(IMemoryCache cache)
{
    private readonly ConcurrentDictionary<string, SemaphoreSlim> _locks = new();

    public async Task<T> GetOrCreateAsync<T>(string key, Func<CancellationToken, Task<T>> factory, TimeSpan ttl, CancellationToken ct)
    {
        if (cache.TryGetValue(key, out T? value)) return value!;

        var gate = _locks.GetOrAdd(key, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(ct);
        try
        {
            if (cache.TryGetValue(key, out value)) return value!;          // double-check: another caller may have filled it
            value = await factory(ct);
            cache.Set(key, value, ttl);
            return value;
        }
        finally { gate.Release(); }   // production code would also clean up unused semaphores
    }
}
```

**2. `HybridCache` (.NET 9+)** has stampede protection built in. Concurrent requests for the same key share one factory execution:
```csharp
builder.Services.AddHybridCache();
var product = await hybridCache.GetOrCreateAsync($"product:{code}",
    async token => await LoadProductAsync(code, token),
    new HybridCacheEntryOptions { Expiration = TimeSpan.FromMinutes(30) }, cancellationToken: ct);
```
**ASP.NET Core Output Caching** also coalesces concurrent requests for the same cached response by default.

**3. Jittered expiration:** add randomness to TTLs (30 min ± 5 min) so many keys created at the same time do not expire together.

**4. Early/background refresh:** refresh a hot entry **before** it expires (refresh-ahead), or serve the **stale** value while one background task refreshes ("stale-while-revalidate"). Users never wait on the rebuild.

**5. Distributed lock across servers** (for very expensive rebuilds in a web farm): a Redis lock `SET lock:key value NX PX 10000` so only one server rebuilds, while the others briefly wait or serve stale data.

**6. Cache warm-up** after deployments and restarts for critical reference data, and avoid flushing the entire cache in production.

**7. Protect the backend anyway:** database query optimization, timeouts, bulkhead/concurrency limits on the expensive dependency.

---

### 236. How would you optimize an application that loads thousands of records?

**Scenario:** a legacy MVC loan list page loads 50,000 loans with customers and collateral into a grid, taking 20+ seconds, using hundreds of MB of memory, and freezing the browser.

**1. Question the requirement first.** No user reads 50,000 rows. They **search, filter, and page**. Clarify what the user actually needs: a filtered worklist, a summary, or an export.

**2. Database and query**
- **Server-side pagination** (Q237, Part 3 Q127). Return 25–100 rows per request.
- **Filter in SQL** (keep `IQueryable` until `ToListAsync`), using indexes that support the filters and sort order.
- **Project only needed columns** (`Select` into a DTO) instead of full entities with `Include`. Fewer columns mean less I/O, less memory, and less serialization.
- `AsNoTracking()` for read-only lists.
- Avoid **N+1** (Part 3, Q92). Compute aggregates (total paid, overdue days) in SQL.
- For complex lists, use a **purpose-built query/view/stored procedure** or a reporting read model.

**3. Transfer and serialization**
- Smaller payloads: DTOs, no unused fields, response **compression** (gzip/Brotli).
- For large **exports** (Excel/CSV), **stream** the results instead of building everything in memory:
```csharp
[HttpGet("export")]
public async Task Export(CancellationToken ct)
{
    Response.ContentType = "text/csv";
    Response.Headers.ContentDisposition = "attachment; filename=loans.csv";
    await using var writer = new StreamWriter(Response.Body);
    await writer.WriteLineAsync("LoanNumber,Customer,Outstanding");
    await foreach (var l in db.Loans.AsNoTracking()
                     .Select(l => new { l.LoanNumber, l.Customer.FullName, l.OutstandingBalance })
                     .AsAsyncEnumerable().WithCancellation(ct))                // rows streamed, not buffered
        await writer.WriteLineAsync($"{l.LoanNumber},\"{l.FullName.Replace("\"", "\"\"")}\",{l.OutstandingBalance.ToString(CultureInfo.InvariantCulture)}");
}
```
  For very large or slow exports, generate the file in a **background job** and notify the user (Part 5, Q174).

**4. Browser and UI**
- DataTables with **server-side processing** (`serverSide: true`) or virtual scrolling instead of rendering thousands of DOM rows.
- **Lazy-load** secondary data (tabs, details on expand).
- Avoid initializing heavy plugins on every row (Q252).

**5. Processing many records in background jobs:** process in **batches/chunks** with keyset paging, `ChangeTracker.Clear()`, and set-based SQL where possible (Part 6, Q226; Part 3, Q104).

**6. Measure the result:** query duration, response size, server memory, and browser time to interactive, before and after.

---

### 237. What is pagination, and why is it important?

**Pagination divides a large result set into smaller pages** that are retrieved and displayed one at a time (page 3 of 120, 25 rows per page) instead of returning everything at once.

**Why it matters**
| Area | Impact without pagination |
|---|---|
| Database | Large scans and reads, memory grants, longer locks, more blocking |
| Network | Megabytes of JSON/HTML per request |
| Server | High memory usage, GC pressure, slow serialization, thread time |
| Browser | Huge DOM, slow rendering, unresponsive page |
| User experience | Long waits; users cannot use thousands of rows anyway |
| Stability | One user's "show all" can degrade the system for everyone |
| Security | Limits bulk data exposure through a single request |

**Types**
- **Offset pagination** (`OFFSET/FETCH`, `Skip/Take`): supports page numbers and jumping, but gets slower on deep pages and can show duplicates or skip rows if data changes between pages.
- **Keyset/cursor pagination** (`WHERE (Date, Id) < (@lastDate, @lastId)`): fast at any depth and stable under inserts, with "next/previous" navigation only.

Implementation details are covered in **Part 3, Q127** (SQL) and **Part 5, Q177** (API design with filtering and sorting).

**Rules:** always paginate in the **database** (not in memory after loading everything), enforce a **maximum page size**, use a **deterministic sort with a unique tie-breaker**, and make the total count optional or cached on large tables.

---

### 238. How do you avoid unnecessary database calls?

**1. Eliminate N+1 patterns.** Load related data in one query (projection or `Include`), or batch with `WHERE Id IN (...)` (Part 3, Q92). Disable lazy loading in web apps.

**2. Load once per request, reuse.** A common legacy problem is the same data (current user, branch, permissions, product settings) being loaded repeatedly by several services or partial views in one request.
- EF's change tracker already returns tracked entities by key via `FindAsync` without querying again (identity map).
- Store per-request data in a **scoped service** (loaded once per request).

**3. Cache reference and slow-changing data** (Q231–Q235): products, branches, rates, lookups, and permissions with a short TTL.

**4. Fetch exactly what you need**
- Use `AnyAsync()` instead of `CountAsync() > 0` or loading a list to check existence.
- Use projections instead of full entities. Do not call `ToList()` then filter in memory.
- Combine several small lookups into one query or one endpoint where reasonable.

**5. Avoid queries in loops**
```csharp
// BAD: one query per row
foreach (var r in repayments)
    r.LoanNumber = (await db.Loans.FindAsync(r.LoanId))!.LoanNumber;

// GOOD: one query, then in-memory lookup
var ids = repayments.Select(r => r.LoanId).Distinct().ToList();
var numbers = await db.Loans.Where(l => ids.Contains(l.Id)).ToDictionaryAsync(l => l.Id, l => l.LoanNumber, ct);
foreach (var r in repayments) r.LoanNumber = numbers[r.LoanId];
```

**6. Batch writes:** one `SaveChanges` per unit of work (EF Core batches statements), `ExecuteUpdate`/`ExecuteDelete` for set-based changes (Part 3, Q104).

**7. Frontend-driven calls:** avoid one AJAX call per dropdown or row on page load. Combine lookup data into one request, debounce search inputs (Q248), and use HTTP caching for static lookup endpoints.

**8. Measure:** log query counts per request (MiniProfiler, APM). Set a budget (for example, a list page should need fewer than 5 queries) and catch regressions in code review or tests.

---

### 239. What is connection pooling?

Opening a physical database connection is expensive: a TCP connection, TLS handshake, authentication, and session setup. **Connection pooling keeps physical connections open and reuses them.** When code calls `connection.Open()`, ADO.NET (`Microsoft.Data.SqlClient` / `System.Data.SqlClient`) takes an idle connection from the pool. `Close()`/`Dispose()` **returns it to the pool** instead of closing it.

**How it works**
- A **separate pool per unique connection string** (exact string match) per process. With integrated security, the pool is also per Windows identity.
- Defaults: `Min Pool Size=0`, **`Max Pool Size=100`**, `Pooling=true`. Connections are reset (`sp_reset_connection`) when reused.
- EF Core/EF6 open and close connections per operation, so they rely on pooling automatically.

**Classic production error:**
> *"Timeout expired. The timeout period elapsed prior to obtaining a connection from the pool. This may have occurred because all pooled connections were in use and max pool size was reached."*

**Causes**
1. **Connection leaks:** connections not disposed (missing `using`, exceptions before `Close()`, `DataReader` left open).
2. **Long-running queries or transactions** holding connections (slow SQL, blocking), so the pool is exhausted under load.
3. **Thread pool starvation / sync-over-async**, so connections are held longer.
4. **Too many distinct connection strings** (for example, building strings dynamically per user), creating many small pools.

**Correct usage**
```csharp
await using var conn = new SqlConnection(connectionString);       // returned to the pool on dispose, even on exceptions
await conn.OpenAsync(ct);
await using var cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.LoanEntry WHERE BranchId = @b", conn);
cmd.Parameters.Add("@b", SqlDbType.Int).Value = branchId;
var count = (int)(await cmd.ExecuteScalarAsync(ct))!;
// Open late, close early: don't hold a connection while calling an external API
```

**Diagnosis**
- `dotnet-counters monitor Microsoft.Data.SqlClient.EventSource` (active, free, pooled connections, and wait counts in .NET), or PerfMon counters for .NET Framework.
- SQL Server: `SELECT program_name, COUNT(*) FROM sys.dm_exec_sessions GROUP BY program_name` to see connections per application. Set `Application Name=LoanApi` in the connection string so sessions can be identified.
- Look for long-running and blocked sessions.

**Don't simply raise `Max Pool Size`.** It hides leaks and slow queries and can overload SQL Server. Fix the leak or the slow query.

**Related concepts:** `HttpClient` also pools connections per handler (`IHttpClientFactory`). **EF Core `DbContextPool`** pools **context instances**, which is a different thing from database connection pooling.

---

### 240. How do you identify memory leaks in .NET applications?

In managed code, a "memory leak" usually means **objects remain reachable** (still referenced from a GC root) so the GC cannot collect them, or **unmanaged resources are not released**. Symptoms include steadily growing memory (working set / Gen2 heap) across hours or days, frequent IIS app pool recycles (memory limits), `OutOfMemoryException`, and increasing GC time.

**1. Confirm it is a leak, not normal caching or GC behaviour.** Monitor over time. Memory that grows and never stabilizes **under the same load**, especially in **Gen 2 / LOH**, indicates a leak.
```bash
dotnet-counters monitor -p <pid> System.Runtime     # gc-heap-size, gen-2-size, loh-size, time-in-gc, alloc-rate
```
On IIS/.NET Framework, use PerfMon (`.NET CLR Memory\# Bytes in all Heaps`, `Gen 2 heap size`, `Private Bytes`).

**2. Capture snapshots or dumps at two points in time and compare**
| Tool | Use |
|---|---|
| `dotnet-gcdump collect -p <pid>` | Lightweight managed heap snapshot (.NET Core 3.1+); open in Visual Studio/PerfView |
| `dotnet-dump collect` + `dotnet-dump analyze` | Full dump: `dumpheap -stat`, `dumpheap -mt <MT>`, `gcroot <address>` (who holds it) |
| Visual Studio Diagnostic Tools / Memory Usage | Snapshot diff during local reproduction |
| JetBrains dotMemory, PerfView | Retention graphs, snapshot comparison |
| ProcDump / Task Manager "Create dump file", DebugDiag (IIS) | Dumps from production IIS servers |

**Analysis:** which **types grow the most** between snapshots, and what is the **GC root path** keeping them alive (a static field, an event handler, a cache, a timer)?

**3. Common leak causes in ASP.NET applications**
| Cause | Example |
|---|---|
| Static collections / singletons growing forever | `static Dictionary<string, Report> _cache` never cleared |
| **Event handlers** not unsubscribed | Short-lived object subscribes to a long-lived (static/singleton) publisher's event |
| Unbounded caches | `IMemoryCache` without size limits/expiration; keys including user input |
| **Captive dependencies** | Singleton holding a scoped `DbContext` that tracks more and more entities |
| Long-lived `DbContext` | Context used for a whole batch job without `ChangeTracker.Clear()` |
| Timers / background tasks | `System.Threading.Timer` capturing objects and never disposed |
| Unmanaged resources | Undisposed streams, bitmaps, `HttpResponseMessage`, COM objects (Excel interop on servers), native handles |
| Closures capturing large objects | Lambdas stored in long-lived delegates |
| Large Object Heap fragmentation | Frequent large arrays/strings (> 85 KB), such as building big Excel files in memory |
| Castle Windsor transients not released | Windsor tracks disposable transients until `Release` is called |

**4. Fix and verify:** remove the reference (unsubscribe, bound or expire caches, correct lifetimes, dispose resources), then run a load test or soak test and confirm memory stabilizes.

**Interview tip:** describe the method clearly: **observe trend → two snapshots → diff growing types → GC root path → fix → soak test**.

---

### 241. What is `IDisposable`?

`IDisposable` is the .NET interface (`void Dispose()`) for **deterministically releasing resources** that the garbage collector does not manage promptly or at all: database connections, file handles, network sockets, streams, timers, OS handles, and unmanaged memory.

The GC frees **managed memory** eventually, but you cannot predict **when**. Waiting for GC to close a SQL connection or file handle would exhaust pools and lock files. `Dispose()` releases them **immediately**.

```csharp
public sealed class StatementExporter : IDisposable
{
    private readonly FileStream _file;
    private readonly StreamWriter _writer;
    private bool _disposed;

    public StatementExporter(string path)
    {
        _file = new FileStream(path, FileMode.CreateNew, FileAccess.Write);
        _writer = new StreamWriter(_file);
    }

    public void WriteLine(string line)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);     // .NET 7+
        _writer.WriteLine(line);
    }

    public void Dispose()
    {
        if (_disposed) return;                                 // Dispose must be safe to call multiple times
        _writer.Dispose();                                     // disposes the underlying stream too
        _disposed = true;
    }
}

using var exporter = new StatementExporter(path);              // Dispose called at end of scope, even on exceptions
```

**Full dispose pattern** (only for classes that **directly own unmanaged resources** or are designed for inheritance):
```csharp
protected virtual void Dispose(bool disposing)
{
    if (_disposed) return;
    if (disposing) { /* dispose managed IDisposable fields */ }
    /* free unmanaged resources (better: wrap them in SafeHandle) */
    _disposed = true;
}
public void Dispose() { Dispose(true); GC.SuppressFinalize(this); }
~MyResource() => Dispose(false);        // finalizer only if you hold unmanaged resources directly
```
Modern guidance: wrap native handles in **`SafeHandle`** and avoid writing finalizers yourself. Most classes only need a simple `Dispose` that disposes their fields.

**Rules**
- **If you create it and it is `IDisposable`, dispose it** (`using`), unless ownership is transferred.
- **Don't dispose what you don't own.** The DI container disposes services **it created** at the end of their scope (`DbContext` at the end of the request). Do not manually dispose injected dependencies.
- Exceptions: `HttpClient` should be reused (via `IHttpClientFactory`), not created and disposed per call. Disposing a `Task` is not necessary.
- Castle Windsor and other containers may track disposable transients. Use the container's release mechanism to avoid leaks (Q240).

---

### 242. Explain the difference between `using` and `await using`.

| | `using` | `await using` |
|---|---|---|
| Interface | `IDisposable` → `Dispose()` | `IAsyncDisposable` → `ValueTask DisposeAsync()` |
| Cleanup | **Synchronous**: blocks the thread while releasing resources | **Asynchronous**: cleanup that performs I/O (flushing buffers, closing network connections, committing) does not block the thread |
| Available since | C# 1.0 (using declarations since C# 8) | C# 8 / .NET Core 3.0 |
| Context | Any method | `async` methods only |

```csharp
// Statement form and declaration form (C# 8) for IDisposable
using (var reader = new StreamReader(path)) { /* ... */ }
using var hash = SHA256.Create();                                  // disposed at end of enclosing scope

// Async disposal: flushing/closing may involve I/O
await using var conn = new SqlConnection(cs);                     // DbConnection implements IAsyncDisposable (.NET Core 3.0+)
await using var tx = await db.Database.BeginTransactionAsync(ct); // IDbContextTransaction implements IAsyncDisposable
await using var file = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.None, 4096, useAsync: true);
await using var writer = new StreamWriter(file);                  // DisposeAsync flushes the buffer asynchronously
await writer.WriteLineAsync("LoanNumber,Outstanding");
```

**Why it matters**
- Some disposals do real I/O: `StreamWriter`/`Utf8JsonWriter` flush buffered data, `DbConnection` returns or closes a connection, and network streams send close frames. A synchronous `Dispose()` in a highly concurrent web app **blocks thread-pool threads**. In ASP.NET Core, synchronous I/O on the request/response body is **disallowed by default** (`AllowSynchronousIO = false`), so synchronously flushing a writer over `Response.Body` throws `InvalidOperationException`. `await using` avoids this.
- If a type implements **both**, prefer `await using` inside async code.
- With `await using`, `ConfigureAwait(false)` can be applied in library code: `await using (var x = resource.ConfigureAwait(false)) { ... }`.

**Implementing `IAsyncDisposable`** for your own types that own async resources:
```csharp
public sealed class AuditBatchWriter : IAsyncDisposable
{
    private readonly SqlConnection _conn;
    public AuditBatchWriter(SqlConnection conn) => _conn = conn;
    public async ValueTask DisposeAsync()
    {
        await FlushPendingAsync();                      // write remaining audit rows
        await _conn.DisposeAsync();
    }
    private Task FlushPendingAsync() => Task.CompletedTask;
}
```

**Legacy note:** .NET Framework 4.x code (EF6, MVC 5) uses `using` only. `IAsyncDisposable` is not available there without additional packages.

---

### 243. What is garbage collection pressure?

**GC pressure** is the load placed on the .NET garbage collector by the application's **allocation rate and patterns**. High pressure means the GC runs frequently (or does expensive Gen 2 collections), consuming CPU, causing pauses, and increasing latency.

**How the .NET GC works (briefly)**
- **Generational heap:** new objects go to **Gen 0**. Survivors are promoted to **Gen 1**, then **Gen 2**. Gen 0 collections are cheap. **Gen 2 (full) collections are expensive.**
- **Large Object Heap (LOH):** objects of **85,000 bytes or more** (large arrays, big strings) are allocated directly in the LOH, collected only with Gen 2, and not compacted by default, which risks **fragmentation**.
- **Server GC** (the default for ASP.NET Core) uses a heap and GC thread per core for throughput. **Workstation GC** is for desktop apps. (.NET 9 enables **DATAS**, dynamic heap count adaptation, by default with Server GC.)

**Symptoms of high GC pressure:** high `% Time in GC` (sustained > 10–20% is a concern), a high allocation rate (hundreds of MB/s), frequent Gen 2 collections, CPU spikes, latency spikes (p99), and growing memory.
```bash
dotnet-counters monitor -p <pid> System.Runtime    # alloc-rate, gen-0/1/2-gc-count, time-in-gc, loh-size
dotnet-trace collect -p <pid> --profile gc-verbose  # allocation sources, analyzed in PerfView / VS
```

**Common causes and fixes**
| Cause | Fix |
|---|---|
| String concatenation in loops, `string.Format` in hot paths | `StringBuilder`, interpolated string handlers, `string.Create`, avoid needless `ToString()` |
| Loading large data sets into memory (`ToList()` of 100k entities) | Pagination, streaming (`AsAsyncEnumerable`), projections |
| Large byte arrays / `MemoryStream` for files and reports | Stream directly to the response/blob; `ArrayPool<byte>.Shared`; `RecyclableMemoryStream` |
| Boxing (value types to object, non-generic collections) | Generics, avoid `object` APIs |
| LINQ allocations in hot paths (closures, iterators) | Plain loops where it matters (measure first) |
| Excess logging string building | Structured logging with message templates; `LoggerMessage` source generators; level checks |
| JSON serialization of huge object graphs | DTOs, `System.Text.Json` with streaming |
| Short-lived `HttpClient`, `Regex` construction per call | Reuse instances (`IHttpClientFactory`, static compiled/source-generated `Regex`) |
| `Span<T>`/`Memory<T>` not used for parsing | Slice without allocating substrings |

**Key point:** optimize **allocation hotspots identified by profiling**, not everything. Most business code is fine. The gains come from hot paths (per-row processing in batch jobs, high-traffic endpoints, file and report generation).

---

### 244. How would you optimize a high-traffic ASP.NET application?

**Approach:** set goals (requests/sec, p95 latency), **load test** to find bottlenecks (k6, JMeter, NBomber, Azure Load Testing), fix the biggest bottleneck, and repeat.

**1. Application code**
- **Async all the way** for I/O. No `.Result`/`.Wait()` (thread pool starvation is a classic failure under load).
- Efficient data access: projections, no N+1, `AsNoTracking`, pagination, compiled queries for hot paths, `DbContext` pooling.
- Reduce allocations in hot paths (Q243). Use `System.Text.Json` and source-generated serializers where useful.
- Move slow work (emails, PDFs, reports, integrations) to **background processing / queues**.

**2. Caching:** reference data (`IMemoryCache`/`HybridCache`/Redis), **Output Caching** (.NET 7+) for cacheable GET responses, HTTP caching headers and ETags, and a **CDN** for static files.

**3. Response size and transport:** response **compression** (Brotli/gzip; at the proxy or with `UseResponseCompression`), minified and bundled static assets with cache-busting (`asp-append-version`), and HTTP/2 or HTTP/3.

**4. Database:** indexing and query tuning (Query Store), RCSI to reduce blocking, read replicas for reporting, connection pool health, avoiding chatty calls.

**5. Resilience under load:** timeouts and circuit breakers for dependencies, **rate limiting** (Part 5, Q173), bulkheads/concurrency limits for expensive endpoints, and graceful degradation.

**6. Hosting and scaling**
- **Stateless** application servers (no in-process session dependence; distributed cache or data protection keys shared) so you can **scale out** behind a load balancer.
- ASP.NET Core: Kestrel behind a reverse proxy, Server GC (default), ReadyToRun or tiered compilation tuning for startup, appropriate instance sizes.
- **IIS** (legacy and in-process ASP.NET Core hosting): app pool settings (disable idle timeout or use **AlwaysRunning** + preload for warm starts), schedule recycling off-peak instead of every 29 hours by default, avoid web gardens (they break in-memory caches and sessions), configure queue length, and enable compression and static content caching.
- Classic ASP.NET MVC 5: `<compilation debug="false">` in production, bundling and minification enabled, session state set to read-only/disabled where not needed (**session locking serializes concurrent requests from the same user**), and `async` controllers for I/O-bound actions.

**7. Observability:** APM with p50/p95/p99 latency, throughput, error rates, dependency timings, `dotnet-counters` (thread pool queue length, GC, exceptions/sec), and alerts on SLO breaches.

**8. Continuous verification:** performance tests in the pipeline for critical endpoints, and capacity planning ahead of known peaks (month end, festival seasons, interest posting days).

---

## 17. Frontend and browser performance

### 245. What happens internally when you execute `$('#container').load(url)`?

`.load()` is a jQuery convenience method that **fetches HTML from the server and inserts it into the matched elements**. Internally:

1. **Builds an AJAX request** with `jQuery.ajax()`:
   - **GET** by default. If a **data object** is passed as the second argument (`.load(url, { id: 5 })`), it becomes a **POST**. A data string keeps it a GET.
   - `dataType: "html"`. It goes through jQuery's normal AJAX pipeline (global AJAX events such as `ajaxStart`/`ajaxComplete`, `ajaxSetup` defaults, headers including `X-Requested-With: XMLHttpRequest`).
2. **Parses an optional selector** in the URL: `.load("/Loan/Details/5 #summary")`. jQuery splits on the first space, requests the URL, and inserts **only the matching fragment**.
3. **On success, inserts the HTML** with `.html(responseText)`, or with the selected fragment.
   - `.html()` first **cleans up the existing content**: it removes jQuery data and **event handlers bound to the old child elements** (`jQuery.cleanData`), then replaces the DOM. Handlers bound directly to old children are gone, which is why **event delegation** is needed for dynamically loaded content (Q249).
   - **Scripts:** when **no selector** is used, inline and external `<script>` tags in the response **are executed** (jQuery evaluates them during insertion). When a **selector is used**, scripts are **stripped and not executed**. This is a classic "my partial view's JavaScript doesn't run" bug.
4. **On error**, nothing is inserted. The existing content stays.
5. **Calls the complete callback** (`function (responseText, textStatus, jqXHR)`) **once per matched element**, after insertion, for both success and error.

```javascript
$('#loan-details').load('/Loan/DetailsPartial/' + loanId, function (response, status, xhr) {
    if (status === 'error') {
        $(this).html('<div class="alert alert-danger">Could not load loan details.</div>');
        console.error('Load failed', xhr.status, xhr.statusText);
        return;
    }
    initDetailWidgets(this);                    // re-initialise plugins for the new content
});
```

**Server side (MVC 5 / ASP.NET Core MVC):** usually returns a **partial view** (`return PartialView("_LoanDetails", model)`). `Request.IsAjaxRequest()` (MVC 5) checks the `X-Requested-With` header.

**Practical concerns**
- **Caching:** jQuery GET requests can be cached by browsers (historically IE), so stale partials appear. Use `$.ajaxSetup({ cache: false })` for specific calls (adds `_=timestamp`) or correct `Cache-Control` headers on the server.
- **No anti-forgery token** is added automatically for the POST form of `.load()`. Add it for state-changing requests, or better, don't use `.load` for state changes.
- **Session expiry:** if the session or authentication cookie expired, the server may return the **login page HTML**, which gets injected into the container. Detect this (return 401 for AJAX requests) and redirect.
- For JSON APIs, prefer `$.ajax`/`fetch` and render client-side. `.load` is HTML-oriented.

---

### 246. Why might an AJAX request complete quickly while the page still takes several seconds to become usable?

The network request is only part of the work. After the response arrives, the browser's **main thread** must do much more, and the page is unusable while that thread is busy.

**Common causes**
| Cause | Example |
|---|---|
| **Large DOM insertion and layout** | Inserting a 5,000-row HTML table; browser parses HTML, calculates styles, lays out, and paints |
| **Heavy JavaScript after the response** | Initializing DataTables on 5,000 rows client-side; Select2 on 20 dropdowns each with 3,000 options; looping and building DOM elements one by one |
| **Layout thrashing** | Code that alternates DOM writes and reads (`.css()` then `.height()` in a loop), forcing repeated synchronous layouts |
| **Sequential (waterfall) requests** | The first AJAX call finishes fast, but its callback triggers 8 more calls one after another |
| **Scripts executed in the loaded partial** | Each partial includes and re-initializes the same libraries |
| **Images, fonts, iframes** | Content shows, but layout keeps shifting as resources load |
| **Synchronous work in event handlers** | Big JSON parsing, client-side sorting/filtering of large arrays |
| **Long tasks blocking input** | Any task > 50 ms blocks clicks and typing (poor INP: Interaction to Next Paint) |

**How to diagnose**
- Chrome DevTools **Performance** panel: record the interaction and look at the main-thread flame chart for **long tasks** (red markers), scripting vs rendering vs painting time, and which functions take time.
- **Network** panel: see whether requests run in parallel or as a waterfall, and their sizes.
- **Lighthouse / Performance insights**, and `performance.mark()`/`measure()` around your own code.

**Fixes**
- Return and render **less**: server-side paging, virtualization, lazy-load tabs and sections (Q252).
- Build DOM efficiently: one `.html()` call with a joined string, or a `DocumentFragment`, instead of appending in a loop. Batch reads before writes.
- Initialize plugins **lazily** (on tab open or first focus), and use Select2 **AJAX mode** instead of thousands of `<option>` elements.
- Run independent requests **in parallel** (`$.when(...)` / `Promise.all`).
- Defer non-critical work (`requestIdleCallback`, `setTimeout`) and split long loops into chunks.

---

### 247. What is the difference between document ready and window load?

| | Document ready (`$(fn)`, `DOMContentLoaded`) | Window load (`$(window).on('load', fn)`, `window.onload`) |
|---|---|---|
| Fires when | The **HTML is parsed and the DOM tree is built**; deferred scripts have executed | **Everything** has loaded: images, stylesheets, iframes, fonts, other sub-resources |
| Timing | Earlier | Later (can be seconds later on image-heavy pages) |
| Typical use | Binding event handlers, initializing plugins, starting AJAX calls | Code needing final dimensions of images/layout, e.g. measuring image sizes, some carousel/chart plugins |

```javascript
$(function () {                                       // shorthand for $(document).ready(...)
    $('#loanGrid').on('click', '.btn-approve', onApproveClick);
    loadDashboardCounts();
});

$(window).on('load', function () {                    // all images/styles/iframes loaded
    equalizeCardHeights();
});
```

**jQuery version notes**
- **jQuery 3.0 removed the `.load()` *event* shorthand** (`$(window).load(fn)` throws an error, because `.load` now only means the AJAX method). Use `$(window).on('load', fn)`. This is a common upgrade breakage in legacy MVC applications.
- In jQuery 3, ready handlers run **asynchronously**, even if the DOM is already ready, which changes timing compared with jQuery 1.x/2.x.
- `$(document).ready(fn)` and `$(fn)` are equivalent. `$(document).on('ready', fn)` was removed in 3.0.

**Performance point:** do not delay essential initialization until window load. Scripts placed at the end of `<body>`, or with `defer`, can run as soon as the DOM is ready, which improves perceived performance.

---

### 248. How would you avoid multiple AJAX requests being triggered simultaneously?

**Scenarios:** double-clicking "Approve" or "Save", typing in a search box (a request per keystroke), repeated clicks on a "Load" button, or several widgets requesting the same data.

**1. Disable the trigger while a request is in flight (actions/forms)**
```javascript
$('#loanGrid').on('click', '.btn-approve', function () {
    var $btn = $(this);
    if ($btn.data('busy')) return;                          // in-flight guard
    $btn.data('busy', true).prop('disabled', true).text('Approving...');

    $.ajax({
        url: '/api/v1/loans/' + $btn.data('loan-id') + '/approval',
        type: 'POST',
        headers: { 'RequestVerificationToken': $('input[name="__RequestVerificationToken"]').val(),
                   'Idempotency-Key': $btn.data('idem-key') }      // generated once per action when the row is rendered
    })
    .done(function () { refreshRow($btn.closest('tr')); })
    .fail(function (xhr) { showError(xhr); })
    .always(function () { $btn.data('busy', false).prop('disabled', false).text('Approve'); });
});
```

**2. Abort the previous request + debounce (search/autocomplete)**
```javascript
var searchXhr = null, debounceTimer = null;
$('#loanSearch').on('input', function () {
    var term = this.value.trim();
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
        if (searchXhr) searchXhr.abort();                       // keep only the latest request
        if (term.length < 3) return;
        searchXhr = $.getJSON('/api/v1/loans/search', { q: term })
            .done(renderResults)
            .fail(function (xhr, status) { if (status !== 'abort') showError(xhr); });
    }, 300);                                                    // wait 300 ms after the user stops typing
});
```
Aborting also prevents **out-of-order responses**, where an older, slower request overwrites newer results.

**3. Share one in-flight request for the same data (request de-duplication)**
```javascript
var pending = {};
function getLookup(name) {
    if (!pending[name]) {
        pending[name] = $.getJSON('/api/v1/lookups/' + name)
            .fail(function () { delete pending[name]; });       // allow retry after failure
    }
    return pending[name];                                       // same promise for all callers (effectively a cache)
}
```

**4. Server-side protection is still required.** UI guards fail with multiple tabs, browser retries, or scripted clients. Use **idempotency keys and unique constraints** for financial actions (Part 5, Q176; Part 6, Q222).

**5. Legacy MVC 5 note:** ASP.NET **session state locking** already serializes concurrent requests from the same session when session is read/write. This can make "parallel" AJAX calls slow, because they run one at a time. Mark controllers `[SessionState(SessionStateBehavior.ReadOnly)]` where possible.

---

### 249. What is event delegation in jQuery?

**Event delegation** attaches **one event handler to a stable ancestor element** instead of to each target element. It relies on **event bubbling**: an event on a child bubbles up to its ancestors, and jQuery checks whether the original target matches a **selector** before invoking the handler.

```javascript
// Direct binding: only rows that exist NOW get handlers; rows added later by AJAX/DataTables paging do not
$('#loanTable .btn-view').on('click', viewLoan);

// Delegated binding: one handler on the table, works for current AND future rows
$('#loanTable').on('click', '.btn-view', function (e) {
    var loanId = $(this).data('loan-id');     // `this` is the matched .btn-view element
    viewLoan(loanId);
});
```

**Benefits**
- **Works for dynamically added elements:** content loaded via `.load()`, DataTables redraws and paging, rows added by JavaScript. This is the most common reason to use it.
- **Fewer handlers:** one handler instead of thousands (less memory, faster binding), important for large grids.
- **Fewer memory leaks:** no need to re-bind or unbind handlers on every refresh (Q254).

**Guidelines**
- Delegate to the **closest stable container** (`#loanTable`, `#container`), not `document` for everything. Handlers on `document` run selector matching for every click on the page, and events from deep elements must bubble all the way up.
- Events that don't bubble natively (`focus`, `blur`) are handled by jQuery via `focusin`/`focusout`. `mouseenter`/`mouseleave` are emulated. Others, such as `load` and `scroll` on elements, don't delegate.
- If a child handler calls `e.stopPropagation()`, delegated handlers above it never fire. This is a common source of "the click handler doesn't work" bugs.
- Use `e.target` vs `this` carefully: `this` is the element matching the selector, while `e.target` may be a nested `<i>` icon inside the button.

---

### 250. What is the difference between `.on()`, `.click()`, and `.delegate()`?

| Method | What it is | Delegation | Status |
|---|---|---|---|
| `.on(events, [selector], [data], handler)` | The **unified event binding API** (jQuery 1.7+) | Yes, when a `selector` is passed | **Recommended** |
| `.click(handler)` | Shorthand for `.on('click', handler)` | **No** (direct binding only) | Works; `.click()` with **no arguments** *triggers* a click (`.trigger('click')`). The event shorthand methods are **deprecated as of jQuery 3.3** in favour of `.on`/`.trigger` |
| `.delegate(selector, events, handler)` | Older delegation API (1.4.2+) | Yes | **Deprecated since jQuery 3.0**; use `.on` with a selector |
| `.live(events, handler)` | Even older; always delegated to `document` | Yes (document only) | **Removed in jQuery 1.9**; common in very old code, which breaks on upgrade |
| `.bind(events, handler)` | Old direct binding | No | Deprecated since 3.0 |

```javascript
$('#btnSave').click(saveLoan);                                   // direct
$('#btnSave').on('click', saveLoan);                             // direct (same as above)
$('#loanTable').on('click', '.btn-approve', approveLoan);        // delegated
$('#loanTable').delegate('.btn-approve', 'click', approveLoan);  // old delegated syntax (avoid)

// Namespaced events: remove only your own handlers without affecting others
$('#loanTable').on('click.loanGrid', '.btn-approve', approveLoan);
$('#loanTable').off('.loanGrid');

// Run once
$('#btnAcceptTerms').one('click', acceptTerms);
```

**Migration tip:** when upgrading jQuery in a legacy MVC application, use the **jQuery Migrate** plugin in development. It logs warnings for deprecated and removed APIs (`.live`, `.delegate`, `$(window).load`, `.size()`), so they can be replaced systematically.

---

### 251. How would you debug a JavaScript function that is undefined even though its script file is included?

**Typical error:** `Uncaught ReferenceError: calculateEmi is not defined` or `TypeError: x.calculateEmi is not a function`.

**Systematic checks (in order)**

**1. Did the file actually load?** DevTools **Network** tab: is the script request **404**, **blocked** (CSP, mixed content HTTP on an HTTPS page), or served with the **wrong MIME type** (`text/html`, which is often the login page or an error page returned instead of the JS)? Check **Sources** to confirm the file content is what you expect (not an old **cached** version; use `asp-append-version="true"` or bundle versioning to bust caches).

**2. Did the file execute without errors?** A **syntax or runtime error earlier in the file** stops execution before the function is defined. Check the **Console** for the first error, not the last one.

**3. Load order:** the caller runs **before** the defining script.
- The script is included at the bottom of the layout, but an inline script in a view (or a partial) calls the function earlier.
- `async` scripts execute in **unpredictable order**. `defer` scripts run after parsing, in order.
- In MVC layouts, view-specific scripts should go in `@section Scripts { }` rendered **after** the library bundles (`@RenderSection("Scripts", required: false)` at the end of the layout).

**4. Scope:** the function is not global.
```javascript
$(function () {
    function calculateEmi() { /* ... */ }      // local to the ready callback, invisible to onclick="calculateEmi()" attributes
});
// Fix: expose deliberately via a namespace, or bind handlers in JS instead of inline attributes
window.LoanApp = window.LoanApp || {};
LoanApp.calculateEmi = function () { /* ... */ };
```
Also check **ES modules** (`<script type="module">` has its own scope, so top-level functions are not on `window`), IIFEs, and bundler output (webpack/Vite wrap code in modules).

**5. Bundling/minification (legacy MVC `BundleConfig`)**
- With `BundleTable.EnableOptimizations = true` (or `debug="false"`), files can be **reordered** (`IncludeDirectory` sorts alphabetically), **missing** from the bundle, or broken by minification (a missing semicolon between files).
- `.min.js` files may be chosen instead of the source, or excluded. Compare debug vs release behaviour.

**6. Name collisions:** another script redefines the same global name, or a second copy of **jQuery is loaded later**, which overwrites `$` and loses previously registered plugins (`$(...).select2 is not a function`). Search the page for duplicate jQuery includes.

**7. AJAX-loaded partials:** scripts inside partials loaded with `.load(url + ' #fragment')` **do not execute** (Q245). Scripts in HTML inserted with `innerHTML` never execute.

**Debugging tools:** `typeof calculateEmi` in the Console at the failure point; breakpoints in Sources; the **Initiator** column in Network to see which code requested a file; "Pause on exceptions".

---

### 252. How would you optimize a page containing multiple DataGrids and Select2 controls?

**Typical legacy scenario:** a loan appraisal page has tabs with 5 grids (repayment schedule, collateral, documents, guarantors, history) and 15 Select2 dropdowns (branches, products, districts, municipalities, valuers, customers). It loads all data up front, so page load is 8–10 seconds and the page freezes.

**1. Measure first:** DevTools Performance (scripting time per plugin initialization), Network (number, size, and sequence of requests), and server timings.

**2. Load less, later**
- **Lazy-load tabs:** initialize a grid only when its tab is first shown.
```javascript
$('a[data-toggle="tab"]').on('shown.bs.tab', function (e) {          // Bootstrap 3/4; Bootstrap 5 uses data-bs-toggle
    var target = $(e.target).attr('href');
    if (!$(target).data('initialised')) { initGrid(target); $(target).data('initialised', true); }
});
```
- **Server-side processing** for large grids (DataTables `serverSide: true`): the server returns only the current page, sorted and filtered in SQL.
- `deferRender: true` (DataTables) creates DOM rows only when they are displayed, for client-side data.

**3. Select2 optimizations**
- **AJAX mode** with search and paging for large lists (customers, valuers, properties), instead of rendering thousands of `<option>` elements:
```javascript
$('#customerSelect').select2({
    ajax: {
        url: '/api/v1/customers/lookup',
        dataType: 'json',
        delay: 300,                                        // debounce
        data: function (p) { return { q: p.term, page: p.page || 1 }; },
        processResults: function (d) { return { results: d.items, pagination: { more: d.hasMore } }; }
    },
    minimumInputLength: 2,
    width: '100%',
    dropdownParent: $('#loanModal')                        // needed inside Bootstrap modals
});
```
- **Small static lists** (loan status, gender) do not need Select2 at all. A native `<select>` is faster.
- **Cascading dropdowns** (District → Municipality → Ward) load child options on change, not all combinations up front.
- Initialize Select2 **lazily** (on first focus) or only for visible controls.

**4. Reduce request count and waterfalls**
- Combine reference lookups into **one endpoint** returning several small lists, and **cache** them (HTTP caching / server cache, Q231).
- Run independent requests **in parallel** rather than chaining them.

**5. Avoid repeated initialization and leaks:** destroy plugins before re-initializing them after AJAX refreshes (`table.destroy()`, `$el.select2('destroy')`), and use **event delegation** for grid row buttons (Q249, Q254).

**6. Server side:** each grid endpoint uses projections, pagination, and indexes. The initial page render (MVC view) should not query data for hidden tabs.

**7. Verify:** compare time to interactive, number of requests, DOM node count, and JS heap before and after.

---

### 253. What is the difference between client-side and server-side pagination?

| | Client-side pagination | Server-side pagination |
|---|---|---|
| Data transfer | **All rows** loaded once; the browser pages in memory | Only the **current page** is requested per page change |
| Initial load | Slower (proportional to total rows) | Fast and constant |
| Page switching, sorting, filtering | Instant (no server calls) | A server request per action |
| Scalability | Breaks down with large data (thousands+ rows: memory, DOM, JSON size) | Scales to millions of rows |
| Server/DB load | One large query | Many small, indexed queries |
| Data freshness | A snapshot from load time | Current data per page |
| Implementation | Simple (DataTables default) | Requires API support: paging, sorting, filtering parameters, total count (Part 5, Q177) |
| Search | Searches only loaded data | Searches the full data set in the database |
| Security | All rows sent to the browser (exposes more data) | Only the page the user views |

**When to use which**
- **Client-side:** small, bounded data sets (for example, a loan's 24-installment schedule, or a list of 30 branches), where instant sorting and filtering improve UX.
- **Server-side:** large or growing data (loan lists, customers, transactions, audit logs), or data that must be fresh or access-controlled.

**DataTables example (server-side):**
```javascript
$('#loanTable').DataTable({
    serverSide: true, processing: true, deferRender: true,
    ajax: { url: '/Loan/GridData', type: 'POST', data: function (d) { d.branchId = $('#branch').val(); } },
    columns: [{ data: 'loanNumber' }, { data: 'customerName' }, { data: 'outstanding', className: 'text-end' }],
    order: [[0, 'asc']], pageLength: 25
});
```
The server reads `start`, `length`, `order[0][column]`, `order[0][dir]`, and `search[value]`, maps them to **allow-listed** columns, and returns `{ draw, recordsTotal, recordsFiltered, data }`. `draw` must be echoed back so the client ignores out-of-order responses.

---

### 254. How do you prevent memory leaks caused by event handlers?

**How handler leaks happen in jQuery-based pages**
| Cause | What happens |
|---|---|
| **Re-binding on every refresh** | `$('.btn-approve').on('click', ...)` runs after every AJAX reload. Handlers accumulate on persistent elements, so **one click fires the handler multiple times** (double submissions) and memory grows |
| Handlers on `document`/`window` from dynamically loaded partials | Every time a partial or modal loads, it adds another global handler that is never removed |
| **Removing elements without jQuery** | `element.innerHTML = ''` or native `removeChild` skips jQuery's cleanup, leaving jQuery data and handlers referenced in internal caches (older jQuery) |
| **Plugins not destroyed** | DataTables, Select2, date pickers, charts keep references, timers, and document-level handlers |
| **Timers** | `setInterval` polling (for example, refreshing notification counts) never cleared when the section is removed |
| **Closures holding large data** | A handler closure references a large JSON array or detached DOM nodes, keeping them alive |
| Detached DOM trees | References in JavaScript variables keep removed DOM subtrees alive |

**Prevention**
```javascript
// 1. Prefer delegation: bind once to a stable container; nothing to re-bind on refresh
$('#loanTable').on('click.loanGrid', '.btn-approve', approveLoan);

// 2. If you must bind directly, unbind your namespace first (idempotent binding)
$('#btnRefresh').off('click.loanPage').on('click.loanPage', refreshLoans);

// 3. Clean up before replacing dynamic content or closing a modal
function destroyLoanModal($modal) {
    $modal.find('select.select2-hidden-accessible').select2('destroy');
    $modal.find('table.dataTable').each(function () { $(this).DataTable().destroy(); });   // only initialised tables have .dataTable
    $(document).off('.loanModal');                 // remove global handlers this modal added
    clearInterval($modal.data('pollTimer'));
    $modal.remove();                               // jQuery .remove() also cleans data and handlers
}
```
- Use jQuery's `.remove()`, `.empty()`, and `.html()` to remove elements (they clean up jQuery data and events). Use `.detach()` only when you will reinsert the element.
- In modern JavaScript, use `AbortController` signals with `addEventListener(..., { signal })` to remove groups of listeners at once. React components remove listeners in `useEffect` cleanup functions.

**Detect**
- Chrome DevTools **Performance monitor**: watch "JS event listeners", "DOM Nodes", and "JS heap size" while repeatedly opening and closing a modal or refreshing a grid. They should return to baseline.
- **Memory** panel heap snapshots: compare before and after repeated actions; filter for **"Detached"** DOM nodes.
- Console: `getEventListeners(document)` (Chrome) to see accumulated handlers.

---

### 255. How would you improve Largest Contentful Paint (LCP) on a complex MVC page?

**LCP** (a Core Web Vital) measures when the **largest visible content element** (a hero image, large text block, or main table/card) is rendered. Thresholds: **good ≤ 2.5 s**, poor > 4 s (at the 75th percentile of page loads).

**Step 1: identify the LCP element and break down its time.** Use Lighthouse, DevTools Performance (the "LCP" marker), PageSpeed Insights, or the `web-vitals` library for real-user data. LCP time has four parts: **TTFB** → **resource load delay** → **resource load time** → **element render delay**.

**Step 2: fix each part**

**1. Server response time (TTFB).** This is often the biggest issue on complex MVC pages.
- The controller runs many queries to build a huge view model (dashboard counts, grids, dropdowns, notifications). Optimize queries (N+1, indexes), **cache** reference data and expensive counts, and render the **main content first**, loading secondary widgets asynchronously.
- Use **output caching** for non-personalized fragments. Avoid MVC 5 child actions (`Html.Action`) that execute expensive queries for every page view.
- Watch for IIS app pool cold starts (AlwaysRunning/preload), and session-state locking delaying the page request.

**2. Render-blocking resources**
- Large CSS and JS bundles in `<head>` block rendering. Use **`defer`** for scripts (or move them to the end of `<body>`), split page-specific scripts out of the global bundle, remove unused libraries (do you need jQuery UI, Moment.js, and three chart libraries on every page?), and inline small **critical CSS**.
- Bundle and minify (MVC 5 `System.Web.Optimization`; ASP.NET Core WebOptimizer/build-time bundlers), with compression (Brotli/gzip) and long-term caching with versioned URLs (`asp-append-version`).

**3. LCP resource load (if the LCP element is an image)**
- Compress (WebP/AVIF), size correctly (`srcset`), and **do not lazy-load the LCP image**. Add `fetchpriority="high"` and/or `<link rel="preload" as="image">`.
- Serve from a CDN with caching headers. Use HTTP/2.

**4. Element render delay**
- **Do not render the main content via AJAX after page load** when it can be server-rendered. A page that loads an empty shell and then calls 5 APIs to build the main grid delays LCP. Render the critical content in the initial HTML.
- Avoid heavy plugin initialization that hides content until it finishes (for example, a grid hidden until DataTables initializes).
- Fonts: `font-display: swap`, preload key fonts, limit font variants.

**Step 3: also watch the related metrics.** **CLS** (layout shifts: reserve space for images, ads, and late-loading widgets) and **INP** (responsiveness: long JS tasks, Q246).

**Step 4: verify** with lab tools (Lighthouse) and **real-user monitoring** (the web-vitals library sending metrics to Application Insights or analytics), since internal users on branch networks may have very different conditions from developers.

---

## 18. Debugging and production support

### 256. A feature works locally but fails in production. How do you investigate?

**Principle:** something differs between the environments. Gather **evidence** from production first, then systematically compare environments. Avoid guessing and "trying fixes" directly in production.

**Step 1: collect evidence**
- The exact error, timestamp, user, URL/endpoint, and **correlation ID**. Exception details and stack traces from centralized logs (Q260), Event Viewer, IIS logs, and APM.
- Scope: does it fail for all users or some, all servers or one, always or intermittently? Since when (a deployment or configuration change)?

**Step 2: compare the usual differences**
| Area | Examples |
|---|---|
| **Configuration** | Wrong connection string or API URL, missing `appsettings.Production.json` value, environment variables, `web.config` transforms not applied, feature flags |
| **Permissions/identity** | IIS **app pool identity** lacks rights to a folder (uploads, temp, logs), a certificate's private key, a network share, or the SQL database; Windows authentication or Kerberos delegation differences |
| **Data** | Production data volumes and **edge cases** (nulls, special characters, Nepali Unicode text, very large amounts, old records missing new fields) |
| **Infrastructure/network** | Firewall rules, proxy, DNS, **TLS versions/certificates**, outbound access to external APIs, load balancer behaviour (HTTPS offloading, forwarded headers, sticky sessions) |
| **Platform** | OS version, IIS vs Kestrel, missing runtime/hosting bundle, 32-bit vs 64-bit app pool, **culture and time zone** settings, Linux case-sensitive paths in containers |
| **Dependencies** | Different DLL/NuGet versions deployed, missing files in the publish output, database schema not migrated, stored procedure versions |
| **Scale/concurrency** | Race conditions, timeouts, connection pool exhaustion visible only under real load |
| **Security settings** | CSP headers blocking scripts, cookie `Secure`/`SameSite` attributes behaving differently on HTTPS, CORS origins |

**Step 3: reproduce safely**
- Reproduce in **staging/UAT** with production-like configuration and (masked) data. Use the specific production record that fails if possible.
- Add targeted logging around the failing path if the evidence is insufficient, and deploy it through the normal pipeline.
- Use remote debugging or snapshot debugging only under controlled procedures. Never edit code or config directly on production servers without change control.

**Step 4: fix, verify, prevent**
- Fix the root cause, verify in staging, then in production.
- Prevent recurrence: environment parity (infrastructure as code, containerization), configuration validation at startup (`ValidateOnStart` for options), health checks for dependencies, smoke tests after deployment, and checklists for permissions and certificates.

**Interview tip:** the classic real-world causes are **app pool identity permissions, missing configuration, TLS/certificate issues, and data edge cases**. Mention any you have personally diagnosed.

---

### 257. How do you troubleshoot an intermittent `NullReferenceException`?

Intermittent means it depends on **specific data, timing, or state**. The goal is to capture enough context to identify which reference is null and why.

**1. Get a precise location**
- Full stack traces with **line numbers**: deploy **PDB files** (portable PDBs) with release builds, or use source link and symbol servers. Without them, you only get the method name.
- .NET 6+ messages do not name the null variable, so a long line with chained calls (`loan.Customer.Address.City.Name`) is ambiguous. Break such lines up or add guard clauses to pinpoint the reference.

**2. Log context with the exception:** loan ID, user, branch, request parameters (masked), and correlation ID, so you can find the **data** that triggers it.

**3. Consider the typical causes**
| Category | Example |
|---|---|
| **Data-dependent** | Optional relationship missing (a loan without a guarantor, a property without a valuation); a nullable DB column with an unexpected `NULL`; legacy records created before a field existed |
| **Loading strategy** | Navigation property not loaded (`Include` missing) because lazy loading is disabled in EF Core; EF6 proxies behaving differently for detached entities |
| **Concurrency / shared state** | A **singleton or static field** holding per-request state, overwritten by another request; non-thread-safe collections (`Dictionary`) modified concurrently |
| **Session/cache expiry** | `Session["BranchId"]` is null after a session timeout or app pool recycle; a cache entry expired between check and use |
| **External data** | An API response missing an optional field; deserialization leaves properties null |
| **Async issues** | `async void` methods; fire-and-forget tasks using a disposed `DbContext` or `HttpContext` after the request ended |
| **Initialization order** | Properties set by a framework later (model binding failure leaves the model null) |

**Concurrency example (classic intermittent bug):**
```csharp
public sealed class LoanCalculatorService          // registered as SINGLETON
{
    private LoanProduct? _product;                 // per-request state in a singleton: race condition
    public decimal Calculate(Loan loan)
    {
        _product = loan.Product;                   // request B overwrites this while request A is still using it
        return _product!.Rate * loan.Amount;       // sometimes null / wrong product
    }
}
// Fix: no per-request state in singletons; pass data as parameters or use a scoped service
```

**4. Reproduce:** use the identified data in a test environment. For concurrency issues, use load tests or parallel unit tests.

**5. Fix and prevent**
- Fix the root cause (load the data, handle the optional relationship, correct the lifetime), not just `?.` everywhere, which can hide bugs and produce wrong results silently.
- Enable **nullable reference types** (`<Nullable>enable</Nullable>`) so the compiler flags possible nulls. Add **guard clauses** (`ArgumentNullException.ThrowIfNull`). Validate external input and database data assumptions.
- Add a regression test for the data scenario.

---

### 258. How do you investigate SQL timeout exceptions?

**First identify which timeout it is.** They have different causes.
| Error | Meaning | Typical cause |
|---|---|---|
| `Execution Timeout Expired. The timeout period elapsed prior to completion of the operation` (`SqlException.Number == -2`) | **Command timeout**: the query did not finish within `CommandTimeout` (default **30 s**) | Slow query, **blocking**, parameter sniffing, resource pressure |
| `Timeout expired... prior to obtaining a connection from the pool` | **Connection pool exhaustion** | Connection leaks, long-running queries holding connections, load spikes (Q239) |
| `Connection Timeout Expired` / network-related error during login | **Cannot connect** within `Connect Timeout` (default 15 s) | Server down, network/DNS/firewall, failover in progress, SQL Server overloaded |

**For command timeouts**
1. **Is the query slow or waiting?** While it is happening, check `sys.dm_exec_requests` for `blocking_session_id`, `wait_type`, and the head blocker (Part 3, Q110). Many timeouts are **blocking** caused by another long transaction (a batch job, an open transaction from a SSMS session, a long EF transaction).
2. **Find the statement and its plan:** Query Store (regressed queries, plan changes around the incident time), and the actual plan with production-like parameters.
3. **Check for parameter sniffing** if it is slow only for some parameter values or started suddenly (Part 3, Q124).
4. **Check server health:** CPU, memory, I/O latency, tempdb, maintenance jobs (index rebuilds, backups, `DBCC CHECKDB`) running at the same time.
5. **Correlate with time patterns:** peak hours, EOD jobs, month-end reports.

**Application-side checks**
- The SQL query was cancelled by the **client** at 30 s, so SQL Server logs it as an **attention** event (visible in Extended Events as `attention`). Capture it to identify which statements time out.
- Sync-over-async and thread pool starvation can delay reading results and inflate apparent durations.
- Be careful with retry logic: re-running a query that timed out because it is slow or blocked adds more load. Check which errors your retry strategy (EF `EnableRetryOnFailure`, Polly) treats as transient.

**Fix the cause, not the symptom**
- Index and rewrite queries, shorten transactions, use RCSI to remove reader-writer blocking, schedule batch jobs off-peak, and split large operations into batches.
- **Raising `CommandTimeout` is only acceptable for known long operations** (reports, batch jobs) and should be set explicitly for those calls, not globally to hide problems.
```csharp
// Explicit longer timeout for one known long-running report query only
db.Database.SetCommandTimeout(TimeSpan.FromMinutes(3));
```

---

### 259. How would you identify whether an issue is in the frontend, backend, or database?

**Use timing at each layer and narrow down by elimination**, ideally with a **correlation ID** that links browser, API, and database activity.

**1. Start in the browser (DevTools)**
- **Network tab:** for the slow or failing action, check whether the request is sent at all, its status code, and its timing breakdown:
  - Long **"Waiting for server response" (TTFB)** → backend or database.
  - Long **"Content Download"** → large payload or network.
  - Request completes quickly, but the UI is slow → **frontend** rendering or JavaScript (Q246).
  - Request **not sent** or **stalled/queued** → JavaScript error, browser connection limits, or session locking (MVC 5).
- **Console:** JavaScript errors (an undefined function, a failing plugin) → frontend.
- **Performance tab:** long scripting or rendering tasks after the response → frontend.

**2. Call the API directly** (Postman, `curl`, Swagger) with the same parameters and authentication.
- Fast and correct → the problem is in the frontend or in how the frontend calls it.
- Slow or wrong → backend/database.

**3. Inside the backend:** request logs and APM traces show total duration vs time in **dependencies**:
- Most of the time is in SQL calls → **database** (then find the query: Q230).
- Most of the time is in an external API → **integration dependency**.
- Little dependency time but high total → **application code** (CPU, locks, thread pool starvation, serialization).

A **`Server-Timing` header** exposes backend phases directly in the browser's Network → Timing tab:
```csharp
app.Use(async (ctx, next) =>
{
    var sw = Stopwatch.StartNew();
    ctx.Response.OnStarting(() =>
    {
        var dbMs = ctx.Items.TryGetValue("DbMs", out var v) ? (long)v! : 0;     // accumulated by a DbCommandInterceptor
        ctx.Response.Headers.Append("Server-Timing", $"app;dur={sw.ElapsedMilliseconds}, db;dur={dbMs}");
        return Task.CompletedTask;
    });
    await next();
});
```

**4. In the database:** run the captured SQL in SSMS with the same parameters. Check its duration, plan, waits, and blocking. If SQL is fast in isolation but slow from the app, consider **blocking at that moment**, different `SET` options/plans (parameter sniffing), or network latency.

**5. Data issues:** if results are *wrong* rather than slow, compare the API response with direct SQL results to see whether the data is wrong in the database or transformed incorrectly in code or the UI.

**Summary:** browser timing → direct API call → server-side traces → SQL analysis. **Correlation IDs** (returned in a response header and shown in error messages) let support staff jump straight from a user report to the server logs.

---

### 260. How do you implement centralized exception logging?

**Goals:** every unhandled exception, from all servers, APIs, background jobs, and even the browser, is captured **once**, with **context**, in a **central searchable store**, with **alerts**, without leaking sensitive data to users or logs.

**1. Global exception handling at the boundary**
```csharp
// ASP.NET Core (.NET 8+)
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
app.UseExceptionHandler();

public sealed class GlobalExceptionHandler(ILogger<GlobalExceptionHandler> log, IProblemDetailsService problems) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        log.LogError(ex, "Unhandled exception for {Method} {Path}", ctx.Request.Method, ctx.Request.Path);   // logged ONCE, here
        ctx.Response.StatusCode = StatusCodes.Status500InternalServerError;
        return await problems.TryWriteAsync(new() { HttpContext = ctx, Exception = ex,
            ProblemDetails = { Title = "An unexpected error occurred.", Status = 500,
                               Extensions = { ["traceId"] = Activity.Current?.Id ?? ctx.TraceIdentifier } } });   // no stack trace to the client
    }
}
```
**Legacy MVC 5:** `Application_Error` in `Global.asax`, `HandleErrorAttribute`/a custom `IExceptionFilter` registered in `GlobalFilters`, Web API `ExceptionLogger`/`ExceptionHandler`, and libraries such as **ELMAH**, log4net, or NLog.

**2. Structured logging to a central sink**
```csharp
builder.Host.UseSerilog((ctx, cfg) => cfg
    .ReadFrom.Configuration(ctx.Configuration)
    .Enrich.FromLogContext()
    .Enrich.WithProperty("Application", "LoanApi")
    .Enrich.WithMachineName()
    .WriteTo.Console()
    .WriteTo.Seq(ctx.Configuration["Seq:Url"]!));            // or Application Insights, Elasticsearch, Splunk, Datadog
app.UseSerilogRequestLogging();
```
- Enrich logs with **correlation/trace ID**, user ID, branch, environment, application version, and server.
- Use OpenTelemetry for logs, traces, and metrics in one model where possible.

**3. Cover every entry point:** background jobs (Hangfire, `BackgroundService`: catch and log per job item), message consumers, startup failures (`try/catch` around `Host.Run` with `Log.Fatal`), and **frontend errors** (`window.onerror` / `unhandledrejection` posting to a logging endpoint, with rate limits).

**4. Rules**
- **Log once, at the boundary.** Don't log-and-rethrow at every layer, which creates duplicate entries. Add context with `throw` + inner exceptions or log scopes.
- Distinguish **expected business errors** (validation, "loan already approved": Warning/Information, 4xx) from **unexpected failures** (Error, 5xx) so alerts are meaningful.
- **Never log secrets or PII** (passwords, tokens, full account numbers) (Part 5, Q180).
- Return a **generic message + trace ID** to users. Support staff search by that ID.

**5. Alerting and review:** alerts on error-rate spikes and new exception types (Application Insights smart detection, Seq signals, Grafana alerts), dashboards per release, and a regular triage of top exceptions.

---

### 261. How would you troubleshoot a deadlock occurring only during peak hours?

Deadlocks that appear only at peak are **concurrency-dependent**: the conflicting transactions only overlap when many requests run at once, or when **batch jobs overlap with online traffic**.

**1. Capture evidence from the peak period.** The `system_health` Extended Events session records `xml_deadlock_report` by default (query in Part 3, Q120). Collect several deadlock graphs and look for **repeating patterns**: the same procedures, tables, and indexes. Application logs (error 1205 with correlation IDs) show which endpoints or jobs were the victims.

**2. Analyze the graphs**
- Which **statements** and **resources** (key, page, object), the lock modes held and requested, and the isolation level.
- Is one participant a **batch job** (EOD accrual, report generation, data import) running during business hours?
- Are there **page or object locks** (lock escalation from large updates) instead of row locks?

**3. Typical peak-only patterns and fixes**
| Pattern | Fix |
|---|---|
| Two code paths update the same tables in **opposite order** (repayment posting vs schedule recalculation) | Consistent access order across all code paths |
| **Missing index** → updates/deletes scan and lock many rows; more overlap at peak | Index FK and filter columns so statements touch only the needed rows |
| **Lock escalation** from large batch updates during the day | Batch updates in small chunks (`TOP (2000)` loops); move batch jobs off-peak |
| **Key lookup deadlock** (reader uses non-clustered index + lookup, writer updates the clustered row) | Covering index; RCSI |
| **Read-then-update** in one transaction (`SELECT` then `UPDATE` same row) → conversion deadlocks | `UPDLOCK` on the initial read, or a single atomic `UPDATE` |
| Long transactions (external calls inside transactions) | Shorten transactions; call external services outside |
| `SERIALIZABLE` / `TransactionScope` defaults (TransactionScope defaults to **Serializable**) | Use `ReadCommitted` explicitly with `TransactionScope`; targeted hints |
| Triggers updating other tables | Review trigger logic and order |

**4. Short-term mitigation:** **retry deadlock victims** (error 1205) with backoff in the application, which is safe because the transaction was rolled back (Part 3, Q120). Reschedule overlapping jobs.

**5. Reproduce and verify:** a load test that replays peak traffic mixes (including the batch job) in staging, then confirm deadlocks per hour drop in production after the fix (monitor the count from `system_health` or alerts).

**6. Consider RCSI** if many deadlocks involve readers. This is a database-wide change that needs testing (Part 3, Q121).

---

### 262. How do you investigate high CPU usage in an IIS-hosted .NET application?

**1. Identify the process and application**
- Task Manager / Resource Monitor shows the `w3wp.exe` with high CPU. Map its PID to the app pool:
```bat
%windir%\system32\inetsrv\appcmd list wp
```
- Check whether CPU correlates with traffic (load), a specific time (batch job, recycle), or is constant (a runaway thread).

**2. Gather quick metrics**
- PerfMon (.NET Framework): `% Processor Time`, `.NET CLR Memory\% Time in GC`, `.NET CLR Exceptions\# of Exceps Thrown / sec`, `ASP.NET\Requests Current`, `Requests Queued`.
- .NET Core/5+ (in-process or out-of-process under IIS): `dotnet-counters monitor -p <pid> System.Runtime` (cpu-usage, time-in-gc, exception-count, threadpool-queue-length).
- High **% time in GC** → allocation problem (Q243). High **exceptions/sec** → exceptions used for control flow, or a failing loop.

**3. Capture what the CPU is doing while it is high** (before recycling the app pool, which destroys the evidence):
- **Several dumps a few seconds apart** with ProcDump: `procdump -ma -c 80 -s 10 -n 3 <PID>` (a full dump when CPU > 80% for 10 consecutive seconds, three times). Alternatives: **DebugDiag** (with a CPU analysis report) or Task Manager "Create dump file".
- **.NET Core:** `dotnet-trace collect -p <pid> --duration 00:00:30` (CPU sampling; open in Visual Studio/PerfView/speedscope), or `dotnet-dump collect`.

**4. Analyze**
- In dumps: which threads consume CPU (WinDbg `!runaway`), and their managed stacks (`!clrstack`, `~*e !clrstack`; or `dotnet-dump analyze` → `clrstack -all`, `parallelstacks`). **The same stack appearing in consecutive dumps** is the culprit.
- In traces: the hottest methods by inclusive CPU time.

**5. Common causes**
| Cause | Example |
|---|---|
| Infinite or very long loops | A `while` loop on a condition that never changes due to bad data |
| **Regex catastrophic backtracking** | A validation regex on user input; fix with a timeout, simpler patterns, `RegexOptions.NonBacktracking` (.NET 7+) |
| Excessive GC | Large allocations per request (building big strings, Excel/PDF in memory) |
| Exceptions as control flow | Thousands of exceptions per second (parsing with try/catch instead of `TryParse`) |
| Inefficient algorithms on large data | O(n²) matching in memory (for example, matching repayments to loans with nested loops instead of a dictionary) |
| Spinning/busy waits | `while (!done) {}` or `Thread.SpinWait` loops |
| Heavy serialization/logging | Serializing huge objects for logs on every request |
| Hot path reflection | Reflection-based mapping on every call without caching |

**6. Mitigate, then fix:** if production is impacted, **capture dumps first**, then recycle the app pool or move traffic as a temporary measure. Deploy the real fix after root-cause analysis, then confirm with metrics. Configure IIS **CPU limits/alerts** and APM alerts for early detection.

---

### 263. What would you do if an application suddenly started returning HTTP 500?

Treat it as an **incident**: restore service first, then find the root cause.

**1. Assess impact quickly (first minutes)**
- All endpoints or some? All users or some? All servers or one? Since when exactly?
- Check monitoring dashboards: error rate, health checks, dependency failures. Inform stakeholders or the incident channel early.

**2. Ask "what changed?"** Most sudden failures follow a change:
- **Deployment** (application, database scripts, configuration)
- **Configuration or secrets** (rotated database password, expired API key, changed connection string)
- **Certificates expired** (TLS to a dependency, token signing certificates)
- **Infrastructure:** Windows updates, IIS changes, a runtime or hosting bundle update, DNS/firewall changes
- **Dependencies:** database down or failed over, disk full (logs, tempdb, transaction log), external API changes
- **Data:** a new record shape breaking code (a null or unexpected value)

**3. Read the actual error**
- Centralized logs / APM for the exception and stack trace, using the correlation ID from a failing request.
- **IIS-specific:** check the substatus in IIS logs (`sc-status`/`sc-substatus`), Event Viewer (Application log), and Failed Request Tracing.
- **ASP.NET Core on IIS startup failures** show specific codes: **500.30** (in-process start failure: often a configuration exception or missing setting at startup), **500.31** (runtime/native dependencies not found: wrong or missing hosting bundle), **500.32–500.35** (bitness mismatch, handler load failure, mixed or multiple in-process hosting models), **500.37** (startup time limit exceeded), **502.5** (out-of-process process failure). Temporarily enable `stdoutLogEnabled="true"` in `web.config` to capture startup errors, then disable it.
- **Legacy MVC 5:** Event Viewer and Yellow Screen details (locally, or with `customErrors` temporarily set to `RemoteOnly` on the server), plus ELMAH logs.

**4. Mitigate**
- **Roll back** the recent deployment or configuration (Q265), fail over, toggle a **feature flag** off, restore a secret or certificate, or free disk space.
- Communicate status and an ETA.

**5. Fix the root cause and follow up**
- Fix, test, and deploy through the normal pipeline.
- Hold a **blameless postmortem**: timeline, root cause, why monitoring didn't catch it earlier, and action items (alerts on certificate expiry, configuration validation at startup, deployment smoke tests, disk space monitoring).

**Common real causes:** an expired certificate, a changed database password not updated in config, a missing configuration key in production, a disk full from logs, an incompatible runtime after server patching, and a database migration not applied before the app deployment.

---

### 264. How do you safely deploy a database schema change to a production system?

**Goal:** zero or minimal downtime, no data loss, compatibility between the database and the **currently running** and **new** application versions, and a recovery path.

**1. Make changes backward compatible: expand → migrate → contract** (parallel change)

**Example: rename `LoanEntry.CustName` to `CustomerName`**
| Release | Database | Application |
|---|---|---|
| **1. Expand** | Add nullable column `CustomerName`; (optionally a trigger or dual-write to keep both in sync) | Writes **both** columns, reads the old one |
| **2. Migrate** | Backfill `CustomerName` from `CustName` **in batches** | Reads the new column (falls back to the old if null) |
| **3. Contract** (a later release, after verification) | Drop `CustName` | Uses only the new column |

At every step, **the previous app version still works** with the current schema. That makes **app rollback safe** (Q265). The same approach applies to splitting tables, changing types, and adding `NOT NULL` constraints.

**2. Write safe scripts**
- **Idempotent** (`IF NOT EXISTS`, `IF COL_LENGTH(...) IS NULL`), so reruns are harmless. For EF Core use `dotnet ef migrations script --idempotent`. Alternatives are SSDT/DACPAC with schema compare, DbUp, Flyway, or reviewed manual scripts.
- **Review generated migrations**: EF can generate a column rename as drop + add (data loss) or rebuild a table.
- Avoid **long blocking operations** during business hours:
  - Adding a **nullable** column is a metadata-only operation (fast). Adding a `NOT NULL` column with a constant default is metadata-only on SQL Server 2012+ **Enterprise** edition (and Azure SQL). On other editions it can rewrite the table.
  - Create indexes with `ONLINE = ON` (Enterprise/Azure), or during a maintenance window.
  - **Backfill large tables in batches** to limit locks and transaction log growth:
```sql
WHILE 1 = 1
BEGIN
    UPDATE TOP (5000) dbo.LoanEntry SET CustomerName = CustName
    WHERE CustomerName IS NULL AND CustName IS NOT NULL;
    IF @@ROWCOUNT = 0 BREAK;
END
```
  - Adding foreign keys or check constraints validates existing rows (it can be slow, and it fails if bad data exists). Clean the data first.
- Set `SET XACT_ABORT ON` and use transactions where operations must be atomic. Note that some operations cannot be in a transaction, and large ones should not be.

**3. Test properly**
- Run the scripts against a **restored copy of production** (masked) to measure duration, locking, and log growth, and to catch data-dependent failures.
- Run the application's integration and regression tests against the migrated schema.

**4. Deploy with safeguards**
- A fresh **backup** (or confirmed point-in-time restore capability) before the change, and enough transaction log and disk space.
- Deploy **database changes before** the application version that needs them (expand first). Contract changes go **after** the old app version is gone.
- A maintenance window for risky operations, with stakeholders informed. Monitor blocking, errors, and performance during and after.
- Use a **pipeline** with approvals (maker-checker for production DB changes). No manual ad-hoc changes in production.

**5. Recovery plan:** for additive changes, rollback is usually not needed (the old app ignores new columns). For destructive changes, prefer a **forward fix**. **Restoring a backup loses data written since the backup**, so in a live financial system it is a last resort and requires business approval.

---

### 265. How would you roll back a faulty deployment?

**Prepare before deploying.** Rollback must be **planned, practised, and fast**, not improvised during an incident.

**1. Decide quickly: roll back or roll forward?**
- **Roll back** when the impact is significant, the cause is unclear, or a fix will take time. Restoring service comes first.
- **Roll forward** (hotfix) when the fix is small, well understood, and faster than rolling back, or when the rollback itself is risky (data changes).
- Define criteria in advance (for example, error rate above X% or a critical flow broken → roll back immediately).

**2. Application rollback strategies**
| Strategy | How | Rollback speed |
|---|---|---|
| **Redeploy previous artifact** | Pipelines keep versioned, immutable build artifacts; redeploy version N-1 | Minutes |
| **Blue/green** | Two identical environments; switch traffic back to the old one (load balancer, Azure App Service **slot swap**) | Seconds |
| **Canary / staged rollout** | Release to a small percentage of users or servers first; stop and revert if metrics degrade | Limits blast radius |
| **Feature flags** | Deploy code dark; turn the feature off without redeploying | Seconds |
| **IIS manual (legacy)** | Keep the previous release folder; switch the site's physical path or redeploy the previous Web Deploy package; recycle the app pool | Minutes |

**3. Don't forget the other parts**
- **Configuration:** roll back config changes too (versioned configuration; not hand-edited `web.config` on servers).
- **Database:** application rollback is only safe if the schema is **backward compatible** (expand/contract, Q264). If the release ran destructive migrations, you need a forward fix or a carefully planned restore (data-loss implications).
- **Data written by the faulty version:** identify records created or modified incorrectly (via audit logs, Part 6 Q199) and correct them with controlled scripts or reversals. In financial systems, correct via **reversal transactions**, not deletes.
- **Messages and integrations:** events published by the faulty version may need compensation. Consumers may need to handle messages in both old and new formats.
- **Caches:** clear or version caches that hold data shaped by the new version.
- **Client-side assets:** browsers may have cached new JS/CSS. Versioned asset URLs make this predictable.

**4. Verify and communicate:** run smoke tests after rollback (login, loan search, approval, repayment posting), monitor error rates, and update stakeholders.

**5. Learn:** run a postmortem. Why did testing miss it? Improve automated tests, staging parity, canary metrics, and deployment checklists. **Practise rollbacks** periodically so the procedure works when needed.

**Interview tip:** emphasize that **good rollback starts with how you deploy**: immutable versioned artifacts, backward-compatible database changes, feature flags, health checks, and a documented decision process.

---

## Interview delivery tips
- Performance answers should follow **measure → find bottleneck → fix root cause → verify → prevent**. Name the tools you would use (DevTools, APM, Query Store, `dotnet-counters`, dumps) and what each tells you.
- Separate **legacy** (IIS, MVC 5, jQuery, `HttpRuntime.Cache`, ELMAH, session locking) from **modern** (ASP.NET Core, Output Caching, `HybridCache`, OpenTelemetry) and show you can work in both.
- For production incidents, show **calm, structured incident handling**: impact → what changed → evidence → mitigate (rollback/flag) → root cause → postmortem.
- Production troubleshooting is where **real stories** matter most. Prepare 2–3 concrete incidents from LOAMS / XmartCredit or the ERP (slow page, SQL timeout, deadlock, a production-only failure) with what you found and what you changed. Use only accurate details and metrics.
- Present Redis/distributed caching as preparation knowledge unless you have used it in production.

---

## Question coverage checklist

**Section 16 – Backend performance (229–244)**
- [x] 229 – Investigating a 10-second API response
- [x] 230 – Identifying slow database queries
- [x] 231 – Caching
- [x] 232 – In-Memory Cache vs Distributed Cache
- [x] 233 – Redis
- [x] 234 – Cache invalidation
- [x] 235 – Preventing cache stampedes
- [x] 236 – Optimizing an application that loads thousands of records
- [x] 237 – Pagination and why it is important
- [x] 238 – Avoiding unnecessary database calls
- [x] 239 – Connection pooling
- [x] 240 – Identifying memory leaks in .NET
- [x] 241 – `IDisposable`
- [x] 242 – `using` vs `await using`
- [x] 243 – Garbage collection pressure
- [x] 244 – Optimizing a high-traffic ASP.NET application

**Section 17 – Frontend and browser performance (245–255)**
- [x] 245 – What `$('#container').load(url)` does internally
- [x] 246 – Fast AJAX but slow-to-use page
- [x] 247 – Document ready vs window load
- [x] 248 – Avoiding simultaneous duplicate AJAX requests
- [x] 249 – Event delegation in jQuery
- [x] 250 – `.on()` vs `.click()` vs `.delegate()`
- [x] 251 – Debugging an undefined JavaScript function
- [x] 252 – Optimizing a page with multiple DataGrids and Select2 controls
- [x] 253 – Client-side vs server-side pagination
- [x] 254 – Preventing event-handler memory leaks
- [x] 255 – Improving Largest Contentful Paint on an MVC page

**Section 18 – Debugging and production support (256–265)**
- [x] 256 – Works locally, fails in production
- [x] 257 – Intermittent `NullReferenceException`
- [x] 258 – SQL timeout exceptions
- [x] 259 – Frontend vs backend vs database
- [x] 260 – Centralized exception logging
- [x] 261 – Deadlocks only during peak hours
- [x] 262 – High CPU in an IIS-hosted .NET application
- [x] 263 – Sudden HTTP 500 errors
- [x] 264 – Safely deploying a database schema change
- [x] 265 – Rolling back a faulty deployment

**Total: 37 questions (229–265). No questions omitted.**
