# Part 10 – Practical Coding Challenges: Interview multiple-choice questions

### Challenge 1

**Question:** What does this code print?

```csharp
var receipts = new[] { "R1", "R2", "R1", "R3", "R1", "r2" };
var seen = new HashSet<string>();
var dups = receipts.Where(r => !seen.Add(r)).ToList();
Console.WriteLine(string.Join(",", dups));
```

- [ ] `R1`
- [ ] `R1,R2`
- [x] `R1,R1`
- [ ] `R1,R1,r2`

**Explanation:** `HashSet.Add` returns `false` when the key already exists, so every occurrence after the first is yielded: the second and third `R1`. The default comparer is case-sensitive, so `r2` is a new key; pass `StringComparer.OrdinalIgnoreCase` (or normalize the key) if case should not matter.

### Challenge 2

**Question:** Every employee in the branch earns NPR 50,000. What does `secondHighest` contain?

```csharp
decimal secondHighest = employees
    .Select(e => e.Salary)
    .Distinct()
    .OrderByDescending(s => s)
    .Skip(1)
    .FirstOrDefault();
```

- [x] `0`, which looks like a valid salary
- [ ] `null`, because no second value exists
- [ ] `50000`, the duplicate top salary
- [ ] It throws `InvalidOperationException`

**Explanation:** After `Distinct` only one value remains, `Skip(1)` leaves an empty sequence, and `FirstOrDefault()` on `decimal` returns `0m`, a misleading result. Project to `decimal?` first so the empty case yields `null`; `First()` would be the one that throws.

### Challenge 3

**Question:** To get each customer's latest contact, a developer joins `CustomerContact` to `SELECT CustomerId, MAX(UpdatedAt) ... GROUP BY CustomerId`. A customer has two rows with the same latest `UpdatedAt`. What happens?

- [ ] One of the two rows is returned, chosen arbitrarily
- [ ] SQL Server raises an error about the ambiguous join
- [ ] Only the row with the lower `Id` is returned
- [x] Both rows are returned for that customer

**Explanation:** The join matches every row whose `UpdatedAt` equals the maximum, so ties produce several rows per customer. `ROW_NUMBER() OVER (PARTITION BY CustomerId ORDER BY UpdatedAt DESC, Id DESC)` with `rn = 1` (or `OUTER APPLY ... TOP (1)`) returns exactly one row thanks to the unique tie-breaker.

### Challenge 4

**Question:** A paged loan list sorts only by `DisbursedOn`, and hundreds of loans share each date. Users report that some loans appear on two pages while others never appear. What is the fix?

- [ ] Switch from `Skip`/`Take` to loading all rows and paging them in memory
- [x] Add a unique tie-breaker such as `ThenBy(l => l.Id)` after the sort
- [ ] Wrap the count and page queries in a serializable transaction together
- [ ] Use `AsNoTracking()` so EF stops caching rows between page requests

**Explanation:** With duplicate sort keys the database may return tied rows in any order on each query, so `OFFSET` boundaries shift between pages. A unique tie-breaker makes the order deterministic; in-memory paging and tracking changes do not address the ordering problem.

### Challenge 5

**Question:** A generic repository exposes `Task<IReadOnlyList<T>> ListAsync(Expression<Func<T, bool>>? predicate)` returning entities. What is the strongest review objection?

- [ ] EF Core cannot translate a predicate passed in as an `Expression` into SQL
- [ ] Every entity needs its own DI registration, which defeats the generic design
- [x] Callers get no projection or paging, so loading whole tables is easy
- [ ] The `IEquatable<TKey>` constraint forces `int` keys to be boxed on comparison

**Explanation:** Returning full entities with no projection, paging or `Include` control encourages over-fetching on large tables; query services with projections are better for reads. Expression predicates translate fine, open generic registration (`typeof(IRepository<,>)`) covers all entities, and `IEquatable<TKey>` exists precisely to avoid boxing.

### Challenge 6

**Question:** A product catalog singleton uses `private static readonly Lazy<ProductCatalogCache> _instance = new(() => new ProductCatalogCache());` and stores products in a field. Which statement is true?

- [x] Creation happens once across threads, but the stored products still need thread-safe storage
- [ ] The default `Lazy<T>` mode is `PublicationOnly`, so several instances may be created under load
- [ ] Each thread gets its own instance on first access, as with a `[ThreadStatic]` field
- [ ] It is only safe if `Instance` is also wrapped in a `lock`, like double-checked locking

**Explanation:** `Lazy<T>` defaults to `ExecutionAndPublication`, so exactly one instance is created; but thread-safe creation is not thread-safe usage, so shared state needs `ConcurrentDictionary`, immutability or locks. No extra lock is required around `Lazy<T>`, and instances are not per-thread.

### Challenge 7

**Question:** A convention-based middleware takes a scoped `IBranchScope` in its constructor and is added with `app.UseMiddleware<BranchMiddleware>()`. What happens?

- [ ] It works: ASP.NET Core creates a new middleware instance for every request
- [ ] It fails to compile, because a middleware constructor may only take `RequestDelegate`
- [ ] It works correctly as long as the middleware class itself is registered with `AddScoped`
- [x] It is built once, so it fails scope validation or captures one scope for all requests

**Explanation:** Convention-based middleware is constructed once at pipeline build time from the root provider, so a scoped constructor dependency either throws under scope validation (on by default in Development) or becomes a captive dependency. Inject scoped services as `InvokeAsync` parameters, or implement `IMiddleware`, which is resolved per request.

### Challenge 8

**Question:** You are designing the login and token endpoint of a loan API that issues HS256 JWTs. Which statement is correct?

- [ ] The signature encrypts the payload, so including a customer's account number in a claim is safe
- [x] Anyone holding the token can decode its claims, so keep them minimal and non-sensitive
- [ ] Returning "user not found" and "wrong password" separately is fine since both are 401 responses
- [ ] The signing key belongs in `appsettings.json`, so every instance validates with the same key

**Explanation:** A JWT payload is only Base64Url-encoded; the signature prevents tampering, not reading, so claims must not carry sensitive data. Distinct failure messages allow user enumeration, and the signing key belongs in a secret store (Key Vault, user-secrets), not a config file.

### Challenge 9

**Question:** Two concurrent transfers run in opposite directions (account 7 → 9 and 9 → 7), each locking the source account first and then the destination. They occasionally fail with error 1205. What is the best fix?

- [ ] Read the balances `WITH (NOLOCK)` so the two transactions never block each other
- [ ] Raise the isolation level to `SERIALIZABLE` so the transfers run one after another
- [x] Lock both accounts in a consistent order (lower `Id` first) and retry on 1205
- [ ] Commit the debit and the credit in two separate transactions to keep locks short

**Explanation:** Opposite lock order creates a cycle; acquiring locks in a consistent order removes it, and retrying the rolled-back deadlock victim covers the rest. `NOLOCK` reads uncommitted data, `SERIALIZABLE` adds range locks and usually more deadlocks, and splitting the transaction breaks atomicity so money can be lost.

### Challenge 10

**Question:** In a legacy MVC collateral edit, the POST action re-reads the row from the database, takes its current `RowVersion`, and passes it to `usp_UpdateCollateralAllocation` as `@ExpectedRowVersion`. What is the effect?

- [x] The check is silently disabled, and concurrent edits are lost (last write wins)
- [ ] Every save now fails with error 50409, because the version always differs on POST
- [ ] Concurrency stays fully protected, because the version read is always the newest one
- [ ] The procedure deadlocks, because the row is read and updated in the same request

**Explanation:** The expected version must be the one the user originally loaded (round-tripped in a hidden field or `If-Match`); re-reading it just before the update compares the row with itself, so the `WHERE RowVersion = @Expected` check always passes. This is the common bug the answer warns about.

### Challenge 11

**Question:** In a .NET 8 worker, an exception escapes `BackgroundService.ExecuteAsync` for a document-generation job. With default settings, what happens?

- [ ] It is logged, and the host restarts `ExecuteAsync` automatically after a short delay
- [x] It is logged, and the whole host shuts down (`BackgroundServiceExceptionBehavior.StopHost`)
- [ ] It is ignored silently; that worker stops while the rest of the application keeps running
- [ ] Only the current job is failed, and the worker continues reading the next job from the queue

**Explanation:** Since .NET 6 the default behaviour is `StopHost`, so one unhandled exception stops the application; catch per item, log and continue instead. Silently stopping only the worker was the pre-.NET 6 behaviour, and nothing restarts `ExecuteAsync` or skips the job for you.

### Challenge 12

**Question:** A cache-aside service guards rebuilds with a per-key `SemaphoreSlim` held in a `ConcurrentDictionary` inside each process. A popular loan-product key expires while 500 requests arrive, spread across 4 web servers. At most how many database rebuilds run for that key?

- [ ] Exactly 1, because the semaphores coordinate the servers through Redis
- [ ] Up to 500, because `SemaphoreSlim` only limits threads inside one request
- [ ] None, because Redis keeps serving the expired value until a rebuild ends
- [x] Up to 4, one per server, since each process has its own semaphore

**Explanation:** The lock is per instance, so each server lets one caller rebuild while its other callers wait and re-check; with N servers up to N rebuilds can happen, which is usually acceptable. For very expensive rebuilds use a Redis lock (`SET key value NX PX`) or stale-while-revalidate; an expired Redis key is simply gone.

### Challenge 13

**Question:** An API registers `AddExceptionHandler<DatabaseExceptionHandler>()` and then `AddExceptionHandler<GlobalExceptionHandler>()`. For an `InvalidOperationException`, the database handler's `TryHandleAsync` returns `false`. What happens next?

- [ ] Nothing more runs, because only the first registered handler is ever consulted
- [ ] The exception is rethrown at once and the server closes the connection without a response
- [x] `GlobalExceptionHandler` is tried, since handlers run in order until one returns `true`
- [ ] Both handlers always run for every exception, and the last response written wins

**Explanation:** `IExceptionHandler` implementations are invoked in registration order, and the first to return `true` ends the chain; if none handles it, the exception-handler middleware falls back to its default 500 response. This lets a specialised handler sit in front of a general one.

### Challenge 14

**Question:** A branch report filters with `YEAR(l.DisbursedOn) = @Year`, and the actual plan shows a clustered index scan reading 2,000,000 `LoanEntry` rows to return 1,850, even though an index on `(BranchId, DisbursedOn DESC)` exists. Which predicate lets the optimizer seek on that index?

- [ ] `DATEPART(year, l.DisbursedOn) = @Year`
- [ ] `YEAR(l.DisbursedOn) = @Year OPTION (RECOMPILE)`
- [ ] `CONVERT(char(4), l.DisbursedOn, 112) = @YearText`
- [x] `l.DisbursedOn >= @From AND l.DisbursedOn < @To`

**Explanation:** Wrapping the column in a function makes the predicate non-SARGable, so the index cannot be used for a range seek; a half-open date range on the bare column can. `OPTION (RECOMPILE)` only changes plan caching and does not make a function on the column seekable.

### Challenge 15

**Question:** A repayment POST with `Idempotency-Key: K` completed with `201` for NPR 15,000. The client then sends the same key with the amount changed to NPR 1,500. What should a correct idempotency mechanism return?

- [x] `422`, because the key was reused with a different request payload
- [ ] `201` again, replaying the stored response for the NPR 15,000 payment
- [ ] `409`, because a request with this key is still being processed now
- [ ] `201` for a new NPR 1,500 payment, since the request body has changed

**Explanation:** The middleware fingerprints the request (method, path, body); the same key with a different hash is key misuse and returns 422 rather than silently replaying or processing a different payment. A replay is only correct for the same payload, and 409 is for a duplicate arriving while the first is still in progress.
