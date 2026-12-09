# Part 10 – Practical Coding Challenges
## Senior .NET Developer Interview Answers

Solutions follow the **15 coding challenges** in the original interview preparation guide (Part 10 uses challenge numbers 1–15 rather than question numbers). Each challenge gives the **problem framing, a working solution, an explanation, complexity or performance notes, edge cases, and follow-up points**. Code targets **C# 12 / .NET 8** and **SQL Server** unless stated otherwise. Where an earlier Part already explains the concept, this Part focuses on the **complete implementation** and cross-references the theory.

> **How to present a coding challenge in an interview:** (1) restate the problem and ask clarifying questions (inputs, sizes, ties, nulls), (2) explain the approach before typing, (3) write clean, working code, (4) walk through an example and edge cases, (5) discuss complexity, alternatives, and production concerns. Interviewers value step 5 highly for senior roles.

### Challenges covered
| No. | Coding challenge | Difficulty |
|---|---|---|
| 1 | Find duplicate records in a collection using LINQ | Medium |
| 2 | Find the second-highest salary using SQL and LINQ | Medium |
| 3 | Retrieve the latest record for each customer | Medium |
| 4 | Implement pagination with filtering and sorting | Medium |
| 5 | Build a generic repository using C# generics | Medium |
| 6 | Implement a thread-safe Singleton | Medium |
| 7 | Implement custom middleware in ASP.NET Core | Hard |
| 8 | Build a JWT authentication API | Hard |
| 9 | Implement a transaction-safe money transfer | Hard |
| 10 | Implement optimistic concurrency using SQL Server | Hard |
| 11 | Build a background processing service | Hard |
| 12 | Implement a caching mechanism using Redis | Hard |
| 13 | Build a generic exception-handling mechanism | Medium |
| 14 | Optimize a slow SQL query using execution plans | Hard |
| 15 | Design an API with idempotency support | Hard |

---

### Challenge 1. Find duplicate records in a collection using LINQ
**Difficulty:** Medium

**Clarify first:** what defines a duplicate (whole object, or a business key such as `CitizenshipNo`)? Is matching case-insensitive or whitespace-insensitive? Should the result be the duplicate keys, all duplicate records, or only the extra copies?

```csharp
public sealed record Customer(int Id, string FullName, string CitizenshipNo, string District);

var customers = new List<Customer>
{
    new(1, "Sita Sharma",  "12-01-75-01234", "Kathmandu"),
    new(2, "Ram Thapa",    "05-02-70-99887", "Lalitpur"),
    new(3, "Sita  Sharma", "12-01-75-01234 ", "Kathmandu"),   // same person, inconsistent spacing
    new(4, "Hari KC",      "33-01-80-44556", "Bhaktapur"),
    new(5, "Ram Thapa",    "05-02-70-99887", "Lalitpur"),
};

// Normalize the business key so formatting differences don't hide duplicates
static string Key(Customer c) => c.CitizenshipNo.Trim().ToUpperInvariant();

// (a) Duplicate keys with their counts
var duplicateKeys = customers
    .GroupBy(Key)
    .Where(g => g.Count() > 1)
    .Select(g => new { CitizenshipNo = g.Key, Count = g.Count(), Ids = g.Select(c => c.Id).ToList() })
    .ToList();
// → { "12-01-75-01234", 2, [1, 3] }, { "05-02-70-99887", 2, [2, 5] }

// (b) All records that are part of a duplicate group
var allDuplicates = customers.GroupBy(Key).Where(g => g.Skip(1).Any()).SelectMany(g => g).ToList();

// (c) Only the "extra" copies (keep the first by Id), e.g. candidates for merge/cleanup
var extras = customers.GroupBy(Key).SelectMany(g => g.OrderBy(c => c.Id).Skip(1)).ToList();   // → Ids 3, 5

// (d) Composite key (several properties) using an anonymous type / tuple
var dupByNameAndDistrict = customers
    .GroupBy(c => (Name: Normalize(c.FullName), c.District))
    .Where(g => g.Count() > 1)
    .Select(g => g.Key);

static string Normalize(string s) => string.Join(' ', s.Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToUpperInvariant();

// (e) .NET 9+: CountBy is more direct when only counts are needed
// var counts = customers.CountBy(Key).Where(kv => kv.Value > 1);
```

**Single-pass alternative with `HashSet`** (useful for streaming or early exit):
```csharp
public static IEnumerable<T> FindDuplicates<T, TKey>(IEnumerable<T> source, Func<T, TKey> keySelector, IEqualityComparer<TKey>? comparer = null)
{
    var seen = new HashSet<TKey>(comparer);
    foreach (var item in source)
        if (!seen.Add(keySelector(item)))          // Add returns false if the key already exists
            yield return item;                      // yields the 2nd, 3rd, ... occurrence
}
var extraCopies = FindDuplicates(customers, Key).ToList();
var caseInsensitive = FindDuplicates(customers, c => c.FullName, StringComparer.OrdinalIgnoreCase);
```

**Complexity:** `GroupBy` and `HashSet` are both **O(n)** time and O(n) memory. A nested-loop comparison would be O(n²). Avoid it for large lists.

**Edge cases and follow-ups**
- `null` keys: `GroupBy` supports a null key, but `HashSet` with `null` works only for reference/nullable types. Decide whether nulls count as duplicates (in data quality checks they usually should not).
- `g.Skip(1).Any()` avoids counting entire large groups when you only need "more than one".
- **Records** (`record`) have value equality, so `customers.GroupBy(c => c)` groups identical records. Classes use reference equality unless `Equals`/`GetHashCode` are overridden or a comparer is supplied.
- **For database data, do it in SQL** (`GROUP BY ... HAVING COUNT(*) > 1`; Part 3, Q116). With EF, the same LINQ `GroupBy(...).Where(g => g.Count() > 1).Select(g => g.Key)` translates to SQL. Don't load the table into memory.
- Prevent future duplicates with a **unique constraint/index** on the normalized key (Part 6, Q209).

---

### Challenge 2. Find the second-highest salary using SQL and LINQ
**Difficulty:** Medium

**Clarify:** "second highest" means the second highest **distinct** value (if two people share the top salary, the answer is the next lower value). If there is no second value, return `NULL`.

**SQL (several correct approaches)**
```sql
CREATE TABLE dbo.Employee (Id int PRIMARY KEY, Name nvarchar(100), DepartmentId int, Salary decimal(18,2));

-- 1. DENSE_RANK: handles ties, generalizes to Nth highest, returns NULL if none (via the outer aggregate)
SELECT MAX(Salary) AS SecondHighestSalary          -- MAX over zero rows returns NULL
FROM (SELECT Salary, DENSE_RANK() OVER (ORDER BY Salary DESC) AS rnk FROM dbo.Employee) r
WHERE rnk = 2;

-- 2. Subquery with MAX: simple, classic
SELECT MAX(Salary) AS SecondHighestSalary
FROM dbo.Employee
WHERE Salary < (SELECT MAX(Salary) FROM dbo.Employee);

-- 3. DISTINCT + OFFSET/FETCH (SQL Server 2012+), wrapped to return NULL when no row exists
SELECT (SELECT DISTINCT Salary FROM dbo.Employee
        ORDER BY Salary DESC
        OFFSET 1 ROWS FETCH NEXT 1 ROWS ONLY) AS SecondHighestSalary;

-- 4. Nth highest per department (common follow-up), returning the employees who earn it
WITH r AS
(
    SELECT Id, Name, DepartmentId, Salary,
           DENSE_RANK() OVER (PARTITION BY DepartmentId ORDER BY Salary DESC) AS rnk
    FROM dbo.Employee
)
SELECT DepartmentId, Name, Salary FROM r WHERE rnk = 2;
```
**Why `DENSE_RANK` and not `ROW_NUMBER`/`RANK`:** with salaries 100, 100, 90, `ROW_NUMBER` gives the second row as 100 (wrong), and `RANK` gives 90 rank 3 (no rank 2). `DENSE_RANK` gives 90 rank 2 (Part 3, Q114).

**LINQ (in memory or EF Core)**
```csharp
public sealed record Employee(int Id, string Name, int DepartmentId, decimal Salary);

// Returns null when there is no second distinct salary
decimal? secondHighest = employees
    .Select(e => (decimal?)e.Salary)           // nullable so FirstOrDefault returns null, not 0
    .Distinct()
    .OrderByDescending(s => s)
    .Skip(1)
    .FirstOrDefault();

// EF Core: same shape translates to SELECT DISTINCT ... ORDER BY ... OFFSET 1 ROWS FETCH NEXT 1 ROWS ONLY
decimal? secondHighestDb = await db.Employees
    .Select(e => (decimal?)e.Salary).Distinct().OrderByDescending(s => s).Skip(1).FirstOrDefaultAsync(ct);

// Nth highest per department (in memory)
var secondPerDept = employees
    .GroupBy(e => e.DepartmentId)
    .Select(g => new { DepartmentId = g.Key,
                       Second = g.Select(e => (decimal?)e.Salary).Distinct().OrderByDescending(s => s).Skip(1).FirstOrDefault() });
```

**Pitfalls interviewers look for**
- Forgetting **ties/distinct**: `OrderByDescending(e => e.Salary).Skip(1).First()` returns the duplicate top salary.
- Returning **0 instead of null**: `FirstOrDefault()` on `decimal` returns `0m`, which is a valid-looking salary. Use a nullable projection.
- `First()` throws on empty sequences. Use `FirstOrDefault`.
- Performance: an index on `Salary` (or `(DepartmentId, Salary DESC)`) lets SQL Server avoid sorting the whole table.

---

### Challenge 3. Retrieve the latest record for each customer
**Difficulty:** Medium

**Clarify:** "latest" by which column? How are ties on the same timestamp broken? Should customers with no records be included? This is the same pattern as the **Part 3 practical SQL challenge** (latest valuation per property). Here it is shown for SQL, EF Core, and in-memory LINQ.

```sql
-- Table: dbo.CustomerContact (Id, CustomerId, Phone, Email, UpdatedAt)

-- (a) ROW_NUMBER: latest per customer, deterministic tie-breaker on Id
WITH ranked AS
(
    SELECT c.*, ROW_NUMBER() OVER (PARTITION BY c.CustomerId ORDER BY c.UpdatedAt DESC, c.Id DESC) AS rn
    FROM dbo.CustomerContact c
)
SELECT Id, CustomerId, Phone, Email, UpdatedAt FROM ranked WHERE rn = 1;

-- (b) OUTER APPLY: includes customers with no contact rows; efficient with the index below
SELECT cu.Id AS CustomerId, cu.FullName, x.Phone, x.Email, x.UpdatedAt
FROM dbo.Customer cu
OUTER APPLY (SELECT TOP (1) cc.Phone, cc.Email, cc.UpdatedAt
             FROM dbo.CustomerContact cc
             WHERE cc.CustomerId = cu.Id
             ORDER BY cc.UpdatedAt DESC, cc.Id DESC) x;

CREATE INDEX IX_CustomerContact_Customer_Latest ON dbo.CustomerContact (CustomerId, UpdatedAt DESC, Id DESC) INCLUDE (Phone, Email);
```

```csharp
public sealed record CustomerContact(int Id, int CustomerId, string Phone, string Email, DateTime UpdatedAt);

// In memory: OrderBy...ThenBy...First, or .NET 6+ MaxBy with a tuple key: g.MaxBy(c => (c.UpdatedAt, c.Id)) (tuples compare element by element)
var latestInMemory = contacts
    .GroupBy(c => c.CustomerId)
    .Select(g => g.OrderByDescending(c => c.UpdatedAt).ThenByDescending(c => c.Id).First())
    .ToList();

// EF Core 6+: translated to a ROW_NUMBER() subquery (verify with ToQueryString())
var latestDb = await db.CustomerContacts
    .AsNoTracking()
    .GroupBy(c => c.CustomerId)
    .Select(g => g.OrderByDescending(c => c.UpdatedAt).ThenByDescending(c => c.Id).First())
    .ToListAsync(ct);

// EF Core, starting from customers (includes customers without contacts → null), similar to OUTER APPLY
var perCustomer = await db.Customers
    .Select(cu => new
    {
        cu.Id, cu.FullName,
        Latest = cu.Contacts.OrderByDescending(c => c.UpdatedAt).ThenByDescending(c => c.Id)
                            .Select(c => new { c.Phone, c.Email, c.UpdatedAt }).FirstOrDefault()
    })
    .ToListAsync(ct);
```

**Points to mention**
- **Always add a unique tie-breaker** (`Id DESC`), otherwise results are non-deterministic when two rows share a timestamp.
- **Don't use `MAX(UpdatedAt)` + join**: it returns several rows per customer on ties (Part 3, Q115).
- Filter rows **before** ranking if only certain records qualify (for example `IsDeleted = 0` or `Status = 'Approved'`), so the query falls back to the previous valid row.
- `ROW_NUMBER` reads all rows once (good with many customers and few rows each). `APPLY` + `TOP 1` seeks per customer (good with fewer customers and many rows each). Compare logical reads on real data.
- **In EF6** the `GroupBy` + `First` pattern often produces poor SQL. Use raw SQL or a view in legacy projects.

---

### Challenge 4. Implement pagination with filtering and sorting
**Difficulty:** Medium

**Goal:** a **reusable** implementation: request model → validated filters → allow-listed sorting with a tie-breaker → paging in SQL → response with metadata. Design reasoning is in Part 5 Q177 and Part 3 Q127. This is the complete reusable code.

```csharp
// ---------- Contracts ----------
public sealed record PageRequest(int Page = 1, int PageSize = 25, string? SortBy = null, string? SortDir = "asc")
{
    public const int MaxPageSize = 100;
    public int SafePage => Math.Max(1, Page);
    public int SafePageSize => Math.Clamp(PageSize, 1, MaxPageSize);
    public bool Descending => string.Equals(SortDir, "desc", StringComparison.OrdinalIgnoreCase);
}

public sealed record PagedResult<T>(IReadOnlyList<T> Items, int Page, int PageSize, int TotalCount)
{
    public int TotalPages => (int)Math.Ceiling(TotalCount / (double)PageSize);
    public bool HasNext => Page < TotalPages;
}

public interface IHasId { int Id { get; } }

// ---------- Reusable IQueryable extensions ----------
public static class QueryableExtensions
{
    /// Applies an allow-listed sort plus a deterministic Id tie-breaker.
    public static IQueryable<T> ApplySort<T>(this IQueryable<T> query, PageRequest req,
        IReadOnlyDictionary<string, Expression<Func<T, object>>> allowedSorts, string defaultSort) where T : IHasId
    {
        var key = req.SortBy is not null && allowedSorts.ContainsKey(req.SortBy) ? req.SortBy : defaultSort;
        var sort = allowedSorts[key];
        var ordered = req.Descending ? query.OrderByDescending(sort) : query.OrderBy(sort);
        return req.Descending ? ordered.ThenByDescending(x => x.Id) : ordered.ThenBy(x => x.Id);
    }

    public static async Task<PagedResult<TResult>> ToPagedResultAsync<T, TResult>(this IQueryable<T> query, PageRequest req,
        Expression<Func<T, TResult>> projection, CancellationToken ct)
    {
        var total = await query.CountAsync(ct);
        var items = await query.Skip((req.SafePage - 1) * req.SafePageSize).Take(req.SafePageSize)
                               .Select(projection).ToListAsync(ct);
        return new PagedResult<TResult>(items, req.SafePage, req.SafePageSize, total);
    }

    public static IQueryable<T> WhereIf<T>(this IQueryable<T> query, bool condition, Expression<Func<T, bool>> predicate) =>
        condition ? query.Where(predicate) : query;
}

// ---------- Usage for loans ----------
public sealed record LoanFilter(int? BranchId, LoanStatus? Status, DateOnly? DisbursedFrom, DateOnly? DisbursedTo, string? Search);
public sealed record LoanListItem(int Id, string LoanNumber, string CustomerName, decimal Outstanding, DateOnly? DisbursedOn);

public sealed class LoanQueries(LoanDbContext db)
{
    private static readonly Dictionary<string, Expression<Func<LoanEntry, object>>> Sorts = new(StringComparer.OrdinalIgnoreCase)
    {
        ["loanNumber"]  = l => l.LoanNumber,
        ["outstanding"] = l => l.OutstandingBalance,
        ["disbursedOn"] = l => l.DisbursedOn,
        ["customer"]    = l => l.Customer.FullName,
    };

    public Task<PagedResult<LoanListItem>> SearchAsync(LoanFilter f, PageRequest page, CancellationToken ct) =>
        db.LoanEntries.AsNoTracking()
            .WhereIf(f.BranchId is not null,      l => l.BranchId == f.BranchId)
            .WhereIf(f.Status is not null,        l => l.Status == f.Status)
            .WhereIf(f.DisbursedFrom is not null, l => l.DisbursedOn >= f.DisbursedFrom)
            .WhereIf(f.DisbursedTo is not null,   l => l.DisbursedOn <= f.DisbursedTo)
            .WhereIf(!string.IsNullOrWhiteSpace(f.Search), l => l.LoanNumber.StartsWith(f.Search!) || l.Customer.FullName.Contains(f.Search!))
            .ApplySort(page, Sorts, defaultSort: "disbursedOn")
            .ToPagedResultAsync(page, l => new LoanListItem(l.Id, l.LoanNumber, l.Customer.FullName, l.OutstandingBalance, l.DisbursedOn), ct);
}

// ---------- Endpoint ----------
app.MapGet("/api/v1/loans", async ([AsParameters] LoanFilter filter, [AsParameters] PageRequest page, LoanQueries q, CancellationToken ct) =>
    Results.Ok(await q.SearchAsync(filter, page, ct)))
   .RequireAuthorization();
// GET /api/v1/loans?branchId=12&status=Active&search=LN-45&sortBy=outstanding&sortDir=desc&page=2&pageSize=25
```

**Why this design**
- **Allow-listed sorting** (a dictionary of expressions) prevents SQL injection and sorting on unindexed or sensitive columns. Unknown `sortBy` values fall back to the default.
- **Unique tie-breaker** (`ThenBy(Id)`) makes paging deterministic (no repeated or missing rows across pages).
- **Paging, filtering, and projection happen in SQL** (everything stays `IQueryable` until `ToListAsync`), with a **capped page size**.
- `WhereIf` keeps optional filters readable, and each produces a SARGable predicate.
- `Expression<Func<T, object>>` boxes value types. EF Core strips the `Convert` and still generates `ORDER BY [l].[OutstandingBalance]`. Verify with `ToQueryString()`.

**Follow-ups:** `Contains` on `FullName` produces `LIKE '%x%'` (non-SARGable). For large tables, use prefix search or full-text search. The total count is expensive on huge tables, so make it optional or use keyset pagination (Part 3, Q127). The front end (DataTables server-side mode) maps `start`/`length`/`order` to `PageRequest`.

---

### Challenge 5. Build a generic repository using C# generics
**Difficulty:** Medium

**Goal:** demonstrate generics skills: type parameters, **constraints**, generic interfaces, and default implementations. Also show judgement about **when a generic repository is (not) appropriate** with EF (Part 4, Q136 and Q149).

```csharp
// ---------- Abstractions ----------
public interface IEntity<TKey> where TKey : IEquatable<TKey>
{
    TKey Id { get; }
}

public interface IReadRepository<TEntity, TKey>
    where TEntity : class, IEntity<TKey>
    where TKey : IEquatable<TKey>
{
    Task<TEntity?> GetByIdAsync(TKey id, CancellationToken ct = default);
    Task<IReadOnlyList<TEntity>> ListAsync(Expression<Func<TEntity, bool>>? predicate = null, CancellationToken ct = default);
    Task<bool> ExistsAsync(Expression<Func<TEntity, bool>> predicate, CancellationToken ct = default);
    Task<int> CountAsync(Expression<Func<TEntity, bool>>? predicate = null, CancellationToken ct = default);
}

public interface IRepository<TEntity, TKey> : IReadRepository<TEntity, TKey>
    where TEntity : class, IEntity<TKey>
    where TKey : IEquatable<TKey>
{
    Task AddAsync(TEntity entity, CancellationToken ct = default);
    void Update(TEntity entity);
    void Remove(TEntity entity);
    // No SaveChanges here: committing is the Unit of Work's job (Part 4, Q137)
}

// ---------- EF Core implementation ----------
public class EfRepository<TEntity, TKey>(DbContext db) : IRepository<TEntity, TKey>
    where TEntity : class, IEntity<TKey>
    where TKey : IEquatable<TKey>
{
    protected DbSet<TEntity> Set { get; } = db.Set<TEntity>();

    public virtual async Task<TEntity?> GetByIdAsync(TKey id, CancellationToken ct = default) =>
        await Set.FindAsync([id], ct);                                   // uses the identity map before querying

    public virtual async Task<IReadOnlyList<TEntity>> ListAsync(Expression<Func<TEntity, bool>>? predicate = null, CancellationToken ct = default) =>
        await (predicate is null ? Set : Set.Where(predicate)).AsNoTracking().ToListAsync(ct);

    public virtual Task<bool> ExistsAsync(Expression<Func<TEntity, bool>> predicate, CancellationToken ct = default) =>
        Set.AnyAsync(predicate, ct);

    public virtual Task<int> CountAsync(Expression<Func<TEntity, bool>>? predicate = null, CancellationToken ct = default) =>
        predicate is null ? Set.CountAsync(ct) : Set.CountAsync(predicate, ct);

    public virtual async Task AddAsync(TEntity entity, CancellationToken ct = default) => await Set.AddAsync(entity, ct);
    public virtual void Update(TEntity entity) => Set.Update(entity);
    public virtual void Remove(TEntity entity) => Set.Remove(entity);
}

// ---------- Specialization: generic base + aggregate-specific queries ----------
public interface ILoanRepository : IRepository<LoanEntry, int>
{
    Task<LoanEntry?> GetWithScheduleAsync(int id, CancellationToken ct);
}

public sealed class LoanRepository(LoanDbContext db) : EfRepository<LoanEntry, int>(db), ILoanRepository
{
    public Task<LoanEntry?> GetWithScheduleAsync(int id, CancellationToken ct) =>
        Set.Include(l => l.Installments).SingleOrDefaultAsync(l => l.Id == id, ct);
}

// ---------- DI registration: open generic + specific ----------
builder.Services.AddScoped<DbContext>(sp => sp.GetRequiredService<LoanDbContext>());
builder.Services.AddScoped(typeof(IRepository<,>), typeof(EfRepository<,>));     // open generic registration
builder.Services.AddScoped(typeof(IReadRepository<,>), typeof(EfRepository<,>));
builder.Services.AddScoped<ILoanRepository, LoanRepository>();
```

**Generics concepts demonstrated**
- **Constraints:** `where TEntity : class, IEntity<TKey>` guarantees a reference type with an `Id`. `where TKey : IEquatable<TKey>` allows key comparisons without boxing.
- **Open generic DI registration** (`typeof(IRepository<,>)`), so a repository for any entity resolves without individual registrations.
- **Inheritance + specialization:** an aggregate-specific repository extends the generic base with domain queries.

**Critical discussion (expected for a senior answer)**
- EF's `DbSet<T>` is already a generic repository and `DbContext` a Unit of Work, so a thin generic wrapper adds limited value.
- Exposing `ListAsync(predicate)` returning **entities** encourages loading too much data. There is no projection, paging, or `Include` control. A list method returning all rows is dangerous on large tables.
- Prefer **aggregate-specific repositories** (`ILoanRepository`) for the write side, and **query services with projections** (Challenge 4) for the read side. A generic base like this can still reduce boilerplate for simple reference-data entities.
- **Legacy EF6** projects commonly have `GenericRepository<T>` + `UnitOfWork` classes. Know how they work, and their drawbacks, when maintaining them.

---

### Challenge 6. Implement a thread-safe Singleton
**Difficulty:** Medium

(Theory and the problems of singletons are covered in Part 4, Q142. Here are the implementations and their trade-offs.)

```csharp
// 1. RECOMMENDED: Lazy<T> (thread-safe by default: LazyThreadSafetyMode.ExecutionAndPublication)
public sealed class ProductCatalogCache
{
    private static readonly Lazy<ProductCatalogCache> _instance = new(() => new ProductCatalogCache());
    public static ProductCatalogCache Instance => _instance.Value;

    private readonly ConcurrentDictionary<string, LoanProduct> _products = new();   // instance state must be thread-safe too
    private ProductCatalogCache() { /* expensive initialization runs exactly once */ }

    public LoanProduct? Get(string code) => _products.GetValueOrDefault(code);
    public void Set(LoanProduct p) => _products[p.Code] = p;
}

// 2. Static readonly field: thread-safe via the CLR's type initializer guarantee (eager-ish)
public sealed class AppClock
{
    public static AppClock Instance { get; } = new();
    static AppClock() { }          // explicit static ctor prevents 'beforefieldinit' → initialization on first access of the type
    private AppClock() { }
}

// 3. Nested holder class: fully lazy without Lazy<T> (classic pattern)
public sealed class ReportTemplateRegistry
{
    private ReportTemplateRegistry() { }
    public static ReportTemplateRegistry Instance => Holder.Value;
    private static class Holder
    {
        static Holder() { }
        internal static readonly ReportTemplateRegistry Value = new();
    }
}

// 4. Double-checked locking: works correctly in .NET with volatile, but verbose and error-prone; know it, prefer Lazy<T>
public sealed class LegacyConfigManager
{
    private static volatile LegacyConfigManager? _instance;
    private static readonly object _sync = new();
    private LegacyConfigManager() { }

    public static LegacyConfigManager Instance
    {
        get
        {
            if (_instance is null)                     // 1st check: avoid locking after initialization
            {
                lock (_sync)
                {
                    _instance ??= new LegacyConfigManager();   // 2nd check inside the lock
                }
            }
            return _instance;
        }
    }
}
```

**Proving thread safety (quick test)**
```csharp
[Fact]
public void Lazy_singleton_returns_same_instance_across_threads()
{
    var instances = new ConcurrentBag<ProductCatalogCache>();
    Parallel.For(0, 1_000, _ => instances.Add(ProductCatalogCache.Instance));
    Assert.Single(instances.Distinct());
}
```

**Key points**
- The **`sealed` class + private constructor** prevents inheritance and external construction.
- **Thread-safe creation ≠ thread-safe usage.** The singleton's *state* must also be thread-safe (`ConcurrentDictionary`, immutability, locks), because all requests share it.
- Exceptions in the initializer: `Lazy<T>` caches the exception in `ExecutionAndPublication` mode, so later accesses rethrow it. The type-initializer approaches throw `TypeInitializationException`, and the type becomes unusable for the process lifetime.
- **Modern recommendation:** in ASP.NET Core, register the class with `services.AddSingleton<IProductCatalogCache, ProductCatalogCache>()` instead of a static `Instance`. You get one instance, constructor injection, testability, and no hidden global state. Avoid capturing scoped services (`DbContext`) in singletons.

---

### Challenge 7. Implement custom middleware in ASP.NET Core
**Difficulty:** Hard

**Example requirement:** add a **correlation ID** to every request (accept an incoming `X-Correlation-Id` or generate one), expose it in the response header and in all log entries for the request, and **log request duration** with a warning for slow requests.

```csharp
// ---------- Options ----------
public sealed class RequestTrackingOptions
{
    public string HeaderName { get; set; } = "X-Correlation-Id";
    public int SlowRequestThresholdMs { get; set; } = 2_000;
}

// ---------- Convention-based middleware (singleton lifetime: inject scoped services into InvokeAsync, not the ctor) ----------
public sealed class RequestTrackingMiddleware(RequestDelegate next, IOptions<RequestTrackingOptions> options, ILogger<RequestTrackingMiddleware> logger)
{
    private readonly RequestTrackingOptions _opt = options.Value;

    public async Task InvokeAsync(HttpContext context)
    {
        var correlationId = context.Request.Headers.TryGetValue(_opt.HeaderName, out var incoming)
                            && IsValid(incoming.ToString())
            ? incoming.ToString()
            : Guid.NewGuid().ToString("N");

        context.TraceIdentifier = correlationId;
        context.Response.OnStarting(() =>                     // headers must be set before the response starts
        {
            context.Response.Headers[_opt.HeaderName] = correlationId;
            return Task.CompletedTask;
        });

        using (logger.BeginScope(new Dictionary<string, object> { ["CorrelationId"] = correlationId }))
        {
            var start = Stopwatch.GetTimestamp();
            try
            {
                await next(context);                          // call the rest of the pipeline
            }
            finally
            {
                var elapsedMs = Stopwatch.GetElapsedTime(start).TotalMilliseconds;
                var level = elapsedMs > _opt.SlowRequestThresholdMs ? LogLevel.Warning : LogLevel.Information;
                logger.Log(level, "HTTP {Method} {Path} responded {StatusCode} in {ElapsedMs:0} ms",
                    context.Request.Method, context.Request.Path, context.Response.StatusCode, elapsedMs);
            }
        }
    }

    // Accept only reasonable values: prevents log injection / huge headers
    private static bool IsValid(string value) => value.Length is > 0 and <= 64 && value.All(c => char.IsLetterOrDigit(c) || c is '-' or '_');
}

// ---------- Registration extension (clean Program.cs) ----------
public static class RequestTrackingExtensions
{
    public static IServiceCollection AddRequestTracking(this IServiceCollection services, Action<RequestTrackingOptions>? configure = null)
    {
        services.AddOptions<RequestTrackingOptions>().Configure(o => configure?.Invoke(o));
        return services;
    }
    public static IApplicationBuilder UseRequestTracking(this IApplicationBuilder app) => app.UseMiddleware<RequestTrackingMiddleware>();
}

// ---------- Program.cs ----------
builder.Services.AddRequestTracking(o => o.SlowRequestThresholdMs = 1_500);
var app = builder.Build();
app.UseRequestTracking();       // early: so exception handling, auth, and endpoints all log with the correlation ID
app.UseExceptionHandler();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
```

**Factory-based alternative (`IMiddleware`)**, resolved from DI **per request**, so it can take scoped dependencies in its constructor:
```csharp
public sealed class BranchContextMiddleware(IBranchScope scope) : IMiddleware      // IBranchScope is scoped
{
    public async Task InvokeAsync(HttpContext context, RequestDelegate next)
    {
        scope.Initialize(context.User);                                              // e.g. set allowed branches for global query filters
        await next(context);
    }
}
builder.Services.AddScoped<BranchContextMiddleware>();                               // must be registered
app.UseMiddleware<BranchContextMiddleware>();                                        // after UseAuthentication
```

**Unit test without a server**
```csharp
[Fact]
public async Task Adds_correlation_header_and_calls_next()
{
    var called = false;
    var mw = new RequestTrackingMiddleware(_ => { called = true; return Task.CompletedTask; },
        Options.Create(new RequestTrackingOptions()), NullLogger<RequestTrackingMiddleware>.Instance);
    var ctx = new DefaultHttpContext();
    ctx.Request.Headers["X-Correlation-Id"] = "abc-123";

    await mw.InvokeAsync(ctx);

    Assert.True(called);
    Assert.Equal("abc-123", ctx.TraceIdentifier);
}
```
(The `OnStarting` callback only fires when a real response starts. Verify the header with a `WebApplicationFactory` integration test.)

**Key points**
- **Order matters** (Part 2, Q68–Q69). Tracking goes first, then exception handling. Authentication-dependent middleware goes after `UseAuthentication`.
- Convention-based middleware is created **once** (effectively a singleton). Inject scoped services as **`InvokeAsync` parameters**, or use `IMiddleware`.
- Set headers via `Response.OnStarting` or before calling `next`. Changing headers after the body has started throws.
- Use `finally` so timing is logged even on exceptions. Use `Stopwatch.GetTimestamp()` to avoid allocations.
- `Use`/`Run`/`Map` inline lambdas are fine for tiny cases. Classes are testable and reusable.
- In .NET 8+, `Activity.Current?.TraceId` (W3C trace context) is often used as the correlation ID with OpenTelemetry. A custom header is still common for legacy and partner integrations.

---

### Challenge 8. Build a JWT authentication API
**Difficulty:** Hard

**Scope:** a login endpoint that validates credentials and issues a signed JWT access token. Protected endpoints validate the token and apply role/permission policies. (Concepts: Part 2 Q77–Q80, Part 5 Q170–Q171. Refresh-token rotation: Part 8 Q283.)

```csharp
// ---------- appsettings.json (signing key comes from a secret store / user-secrets, NOT the file) ----------
// "Jwt": { "Issuer": "https://auth.loans.example", "Audience": "loan-api", "AccessTokenMinutes": 15 }

public sealed class JwtOptions
{
    [Required] public string Issuer { get; init; } = default!;
    [Required] public string Audience { get; init; } = default!;
    [Required, MinLength(32)] public string SigningKey { get; init; } = default!;   // ≥ 256 bits for HS256
    [Range(1, 60)] public int AccessTokenMinutes { get; init; } = 15;
}

// ---------- Program.cs ----------
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOptions<JwtOptions>().Bind(builder.Configuration.GetSection("Jwt")).ValidateDataAnnotations().ValidateOnStart();
var jwt = builder.Configuration.GetSection("Jwt").Get<JwtOptions>()!;

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.MapInboundClaims = false;                       // keep "sub", "role" claim names as issued
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,           ValidIssuer = jwt.Issuer,
            ValidateAudience = true,         ValidAudience = jwt.Audience,
            ValidateIssuerSigningKey = true, IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.SigningKey)),
            ValidateLifetime = true,         ClockSkew = TimeSpan.FromSeconds(30),
            ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
            NameClaimType = JwtRegisteredClaimNames.Sub,
            RoleClaimType = "role"
        };
    });

builder.Services.AddAuthorizationBuilder()
    .AddPolicy("CanApproveLoans", p => p.RequireClaim("permission", "loan.approve"))
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

builder.Services.AddRateLimiter(o => o.AddFixedWindowLimiter("login", l => { l.PermitLimit = 5; l.Window = TimeSpan.FromMinutes(1); }));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<IUserStore, SqlUserStore>();
builder.Services.AddSingleton<IPasswordHasher<AppUser>, PasswordHasher<AppUser>>();
builder.Services.AddSingleton<ITokenService, TokenService>();

var app = builder.Build();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

// ---------- Endpoints ----------
app.MapPost("/api/v1/auth/login", async (LoginRequest req, IUserStore users, IPasswordHasher<AppUser> hasher, ITokenService tokens, CancellationToken ct) =>
{
    var user = await users.FindByUserNameAsync(req.UserName, ct);
    // Same response for "no such user" and "wrong password": prevents user enumeration
    if (user is null || !user.IsActive || user.IsLockedOut ||
        hasher.VerifyHashedPassword(user, user.PasswordHash, req.Password) == PasswordVerificationResult.Failed)
    {
        if (user is not null) await users.RegisterFailedLoginAsync(user.Id, ct);       // lockout after N attempts
        return Results.Problem("Invalid user name or password.", statusCode: StatusCodes.Status401Unauthorized);
    }

    await users.ResetFailedLoginsAsync(user.Id, ct);
    var permissions = await users.GetPermissionsAsync(user.Id, ct);
    return Results.Ok(tokens.CreateAccessToken(user, permissions));
})
.AllowAnonymous()
.RequireRateLimiting("login");

app.MapGet("/api/v1/me", (ClaimsPrincipal user) =>
    Results.Ok(new { UserId = user.Identity!.Name, Roles = user.FindAll("role").Select(c => c.Value) }));   // fallback policy: authenticated

app.MapPost("/api/v1/loans/{id:int}/approval", (int id) => Results.NoContent())
   .RequireAuthorization("CanApproveLoans");                                                           // 403 if the permission is missing

app.Run();

// ---------- Token service ----------
public sealed record LoginRequest(string UserName, string Password);
public sealed record TokenResponse(string AccessToken, DateTimeOffset ExpiresAt, string TokenType = "Bearer");

public interface ITokenService { TokenResponse CreateAccessToken(AppUser user, IEnumerable<string> permissions); }

public sealed class TokenService(IOptions<JwtOptions> options, TimeProvider clock) : ITokenService
{
    private readonly JwtOptions _opt = options.Value;
    private readonly JsonWebTokenHandler _handler = new();          // Microsoft.IdentityModel.JsonWebTokens (default in .NET 8 JwtBearer)

    public TokenResponse CreateAccessToken(AppUser user, IEnumerable<string> permissions)
    {
        var now = clock.GetUtcNow();
        var expires = now.AddMinutes(_opt.AccessTokenMinutes);

        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString()),      // unique token id (deny-list / audit)
            new("branch_id", user.BranchId.ToString()),
        };
        claims.AddRange(user.Roles.Select(r => new Claim("role", r)));
        claims.AddRange(permissions.Select(p => new Claim("permission", p)));

        var token = _handler.CreateToken(new SecurityTokenDescriptor
        {
            Issuer = _opt.Issuer,
            Audience = _opt.Audience,
            Subject = new ClaimsIdentity(claims),
            IssuedAt = now.UtcDateTime,
            NotBefore = now.UtcDateTime,
            Expires = expires.UtcDateTime,
            SigningCredentials = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_opt.SigningKey)), SecurityAlgorithms.HmacSha256)
        });

        return new TokenResponse(token, expires);
    }
}
```

**Testing it**
```http
POST /api/v1/auth/login
Content-Type: application/json

{ "userName": "credit.officer1", "password": "••••••••" }

### → 200 { "accessToken": "eyJhbGciOiJIUzI1NiIs...", "expiresAt": "...", "tokenType": "Bearer" }

GET /api/v1/me
Authorization: Bearer eyJhbGciOiJIUzI1NiIs...
```
Integration tests: valid login → 200; wrong password → 401 with the same message as an unknown user; no token → 401; expired or tampered token → 401; a token without `loan.approve` → 403 on the approval endpoint.

**Design decisions and production considerations**
| Topic | Decision |
|---|---|
| Algorithm | **HS256** (shared secret) suits a single issuer and API. With multiple APIs or an external identity provider, use **RS256/ES256** (private key signs, APIs validate with the public key via JWKS) |
| Key management | Key from **Key Vault/user-secrets**, ≥ 256 bits, rotation supported (multiple `IssuerSigningKeys` during rotation) |
| Lifetime | Short access tokens (5–15 min) + **refresh tokens with rotation** (Part 8, Q283) |
| Claims | Minimal and **non-sensitive** (the JWT payload is only Base64-encoded, not encrypted). Large permission lists → look them up server-side with caching |
| Validation | Issuer, audience, lifetime, signature, and **allowed algorithms** (rejects `alg: none` and algorithm-confusion attacks) |
| Brute force | Rate limiting, account lockout, MFA for privileged users, generic error messages |
| Passwords | `PasswordHasher` (PBKDF2) with rehash-on-upgrade (Part 8, Q279) |
| Transport | HTTPS only. Tokens never in URLs or logs |
| Build vs buy | For enterprise SSO, use an **identity provider** (Entra ID, Duende IdentityServer, Keycloak, OpenIddict). A custom token endpoint like this is fine for simple internal APIs and to show understanding |

`.NET 8+` also offers `AddIdentityApiEndpoints` / `MapIdentityApi`, which provide built-in login and token endpoints (opaque bearer tokens), useful for simple first-party apps.

---

### Challenge 9. Implement a transaction-safe money transfer
**Difficulty:** Hard

**Requirements:** move an amount from account A to account B such that (1) money is never created or lost (atomic), (2) the balance can't go negative under concurrency, (3) retries don't transfer twice (idempotent), (4) deadlocks are avoided, and (5) there is an audit trail (ledger entries).

**Schema**
```sql
CREATE TABLE dbo.Account
(
    Id         int            NOT NULL PRIMARY KEY,
    AccountNo  varchar(20)    NOT NULL UNIQUE,
    Balance    decimal(18,2)  NOT NULL CONSTRAINT CK_Account_Balance CHECK (Balance >= 0),   -- DB-level safety net
    Currency   char(3)        NOT NULL,
    IsActive   bit            NOT NULL,
    RowVersion rowversion
);

CREATE TABLE dbo.Transfer
(
    Id            bigint IDENTITY PRIMARY KEY,
    TransferRef   varchar(50)   NOT NULL CONSTRAINT UQ_Transfer_Ref UNIQUE,   -- idempotency key from the client/channel
    FromAccountId int           NOT NULL REFERENCES dbo.Account(Id),
    ToAccountId   int           NOT NULL REFERENCES dbo.Account(Id),
    Amount        decimal(18,2) NOT NULL CHECK (Amount > 0),
    CreatedAtUtc  datetime2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_Transfer_DifferentAccounts CHECK (FromAccountId <> ToAccountId)
);

CREATE TABLE dbo.LedgerEntry                                                    -- immutable double-entry ledger
(
    Id           bigint IDENTITY PRIMARY KEY,
    TransferId   bigint        NOT NULL REFERENCES dbo.Transfer(Id),
    AccountId    int           NOT NULL REFERENCES dbo.Account(Id),
    Amount       decimal(18,2) NOT NULL,             -- negative = debit, positive = credit
    BalanceAfter decimal(18,2) NOT NULL,
    CreatedAtUtc datetime2(3)  NOT NULL DEFAULT SYSUTCDATETIME()
);
```

**Stored procedure** (the core logic runs close to the data in one short transaction)
```sql
CREATE OR ALTER PROCEDURE dbo.usp_TransferFunds
    @TransferRef varchar(50), @FromAccountId int, @ToAccountId int, @Amount decimal(18,2)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;                                   -- any runtime error → whole transaction rolled back

    IF @Amount <= 0 THROW 50100, 'Amount must be positive.', 1;
    IF @FromAccountId = @ToAccountId THROW 50101, 'Cannot transfer to the same account.', 1;

    BEGIN TRY
        BEGIN TRAN;

        -- Idempotency: the same reference returns the existing transfer instead of moving money again
        DECLARE @ExistingId bigint = (SELECT Id FROM dbo.Transfer WITH (UPDLOCK, HOLDLOCK) WHERE TransferRef = @TransferRef);
        IF @ExistingId IS NOT NULL
        BEGIN
            COMMIT;
            SELECT @ExistingId AS TransferId, CAST(1 AS bit) AS IsDuplicate;
            RETURN;
        END

        -- Lock both accounts in a CONSISTENT ORDER (lower Id first) to prevent deadlocks
        DECLARE @FirstId int  = IIF(@FromAccountId < @ToAccountId, @FromAccountId, @ToAccountId);
        DECLARE @SecondId int = IIF(@FromAccountId < @ToAccountId, @ToAccountId, @FromAccountId);
        DECLARE @dummy int;
        SELECT @dummy = Id FROM dbo.Account WITH (UPDLOCK, ROWLOCK) WHERE Id = @FirstId;
        SELECT @dummy = Id FROM dbo.Account WITH (UPDLOCK, ROWLOCK) WHERE Id = @SecondId;

        -- Validate with the rows locked (no one else can change them now)
        IF NOT EXISTS (SELECT 1 FROM dbo.Account WHERE Id = @FromAccountId AND IsActive = 1)
            OR NOT EXISTS (SELECT 1 FROM dbo.Account WHERE Id = @ToAccountId AND IsActive = 1)
            THROW 50102, 'Account not found or inactive.', 1;
        IF (SELECT Currency FROM dbo.Account WHERE Id = @FromAccountId) <> (SELECT Currency FROM dbo.Account WHERE Id = @ToAccountId)
            THROW 50103, 'Currency mismatch.', 1;

        -- Atomic conditional debit: fails cleanly if funds are insufficient
        UPDATE dbo.Account SET Balance = Balance - @Amount WHERE Id = @FromAccountId AND Balance >= @Amount;
        IF @@ROWCOUNT = 0 THROW 50104, 'Insufficient funds.', 1;

        UPDATE dbo.Account SET Balance = Balance + @Amount WHERE Id = @ToAccountId;

        INSERT dbo.Transfer (TransferRef, FromAccountId, ToAccountId, Amount) VALUES (@TransferRef, @FromAccountId, @ToAccountId, @Amount);
        DECLARE @TransferId bigint = SCOPE_IDENTITY();

        INSERT dbo.LedgerEntry (TransferId, AccountId, Amount, BalanceAfter)
        SELECT @TransferId, Id, IIF(Id = @FromAccountId, -@Amount, @Amount), Balance
        FROM dbo.Account WHERE Id IN (@FromAccountId, @ToAccountId);

        COMMIT;
        SELECT @TransferId AS TransferId, CAST(0 AS bit) AS IsDuplicate;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        THROW;                                           -- re-raise original error to the caller
    END CATCH
END
```

**C# caller with deadlock-aware retry**
```csharp
public sealed record TransferResult(long TransferId, bool IsDuplicate);

public sealed class TransferService(string connectionString, ILogger<TransferService> log)
{
    public async Task<TransferResult> TransferAsync(string transferRef, int fromId, int toId, decimal amount, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await using var conn = new SqlConnection(connectionString);
                await conn.OpenAsync(ct);
                await using var cmd = new SqlCommand("dbo.usp_TransferFunds", conn) { CommandType = CommandType.StoredProcedure };
                cmd.Parameters.Add("@TransferRef", SqlDbType.VarChar, 50).Value = transferRef;
                cmd.Parameters.Add("@FromAccountId", SqlDbType.Int).Value = fromId;
                cmd.Parameters.Add("@ToAccountId", SqlDbType.Int).Value = toId;
                cmd.Parameters.Add(new SqlParameter("@Amount", SqlDbType.Decimal) { Precision = 18, Scale = 2, Value = amount });

                await using var reader = await cmd.ExecuteReaderAsync(ct);
                await reader.ReadAsync(ct);
                return new TransferResult(reader.GetInt64(0), reader.GetBoolean(1));
            }
            catch (SqlException ex) when (ex.Number == 1205 && attempt < 3)          // deadlock victim: safe to retry (rolled back)
            {
                log.LogWarning("Deadlock on transfer {TransferRef}, attempt {Attempt}", transferRef, attempt);
                await Task.Delay(TimeSpan.FromMilliseconds(50 * attempt * Random.Shared.Next(1, 4)), ct);
            }
            catch (SqlException ex) when (ex.Number is >= 50100 and <= 50199)          // business errors raised by THROW
            {
                throw new TransferRejectedException(ex.Message, ex.Number);
            }
        }
    }
}
```

**Why this is safe**
| Concern | Mechanism |
|---|---|
| Atomicity | Single transaction + `XACT_ABORT` + `TRY/CATCH` rollback |
| Overdraft under concurrency | Conditional `UPDATE ... WHERE Balance >= @Amount` while holding `UPDLOCK`; `CHECK (Balance >= 0)` as a final guard |
| Lost updates | Relative `Balance = Balance - @Amount` updates on locked rows (never read-modify-write in the app) |
| Deadlocks | Locks acquired in a consistent order (lower Id first); short transaction; retry on 1205 |
| Duplicates (retries, double-clicks) | `TransferRef` unique + check under `UPDLOCK, HOLDLOCK`; a duplicate returns the original transfer ID |
| Audit | Immutable `Transfer` + `LedgerEntry` rows with balance-after; corrections via reversal transfers, never updates or deletes |
| Money precision | `decimal(18,2)` everywhere; explicit parameter precision |

**Tests to describe:** concurrent transfers from the same account (balance never negative, total money conserved), the same `TransferRef` sent twice (one transfer), opposite-direction transfers in parallel (no deadlock failures after retry), insufficient funds (no partial changes).

**EF Core variant:** the same logic works in C# with `BeginTransactionAsync`, `FromSql(... WITH (UPDLOCK) ...)` in ID order, and `ExecuteUpdateAsync(s => s.SetProperty(a => a.Balance, a => a.Balance - amount))` with a `Balance >= amount` filter, wrapped in `CreateExecutionStrategy().ExecuteAsync` (Part 6, Q220).

**Distributed note:** if the accounts live in **different systems** (for example, a transfer to another bank), a local transaction is impossible. Use the outbox, a saga, and status enquiry patterns (Part 5, Q189–Q194).

---

### Challenge 10. Implement optimistic concurrency using SQL Server
**Difficulty:** Hard

Part 3 Q98–Q99 showed optimistic concurrency **through EF**. This challenge implements it **at the SQL level** (stored procedure / ADO.NET) and exposes it through the API with **ETag / If-Match**, a common requirement in legacy systems where data access is SQL-based.

**1. Table with `rowversion`**
```sql
ALTER TABLE dbo.Collateral ADD RowVersion rowversion NOT NULL;   -- auto-changes on every UPDATE; 8-byte binary
```

**2. Update procedure that only succeeds if the row is unchanged**
```sql
CREATE OR ALTER PROCEDURE dbo.usp_UpdateCollateralAllocation
    @CollateralId int, @AllocatedValue decimal(18,2), @Remarks nvarchar(500), @ModifiedBy varchar(50),
    @ExpectedRowVersion binary(8)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @New TABLE (RowVersion binary(8));

    UPDATE dbo.Collateral
    SET AllocatedValue = @AllocatedValue, Remarks = @Remarks, ModifiedBy = @ModifiedBy, ModifiedAtUtc = SYSUTCDATETIME()
    OUTPUT inserted.RowVersion INTO @New                                  -- capture the new version
    WHERE Id = @CollateralId AND RowVersion = @ExpectedRowVersion;

    IF @@ROWCOUNT = 0
    BEGIN
        -- Distinguish "not found" from "modified by someone else" (raised BEFORE any result set is returned)
        IF NOT EXISTS (SELECT 1 FROM dbo.Collateral WHERE Id = @CollateralId)
            THROW 50404, 'Collateral not found.', 1;
        THROW 50409, 'Collateral was modified by another user.', 1;
    END

    SELECT RowVersion AS NewRowVersion FROM @New;                         -- return the new version to the caller
END
```

**3. Repository (ADO.NET)**
```csharp
public sealed class CollateralRepository(string connectionString)
{
    public async Task<(CollateralDto Dto, byte[] RowVersion)?> GetAsync(int id, CancellationToken ct)
    {
        await using var conn = new SqlConnection(connectionString);
        await conn.OpenAsync(ct);
        await using var cmd = new SqlCommand("SELECT Id, AllocatedValue, Remarks, RowVersion FROM dbo.Collateral WHERE Id = @id", conn);
        cmd.Parameters.Add("@id", SqlDbType.Int).Value = id;
        await using var r = await cmd.ExecuteReaderAsync(ct);
        if (!await r.ReadAsync(ct)) return null;
        return (new CollateralDto(r.GetInt32(0), r.GetDecimal(1), r.IsDBNull(2) ? null : r.GetString(2)), (byte[])r["RowVersion"]);
    }

    public async Task<byte[]> UpdateAsync(int id, decimal allocated, string? remarks, string user, byte[] expectedVersion, CancellationToken ct)
    {
        await using var conn = new SqlConnection(connectionString);
        await conn.OpenAsync(ct);
        await using var cmd = new SqlCommand("dbo.usp_UpdateCollateralAllocation", conn) { CommandType = CommandType.StoredProcedure };
        cmd.Parameters.Add("@CollateralId", SqlDbType.Int).Value = id;
        cmd.Parameters.Add(new SqlParameter("@AllocatedValue", SqlDbType.Decimal) { Precision = 18, Scale = 2, Value = allocated });
        cmd.Parameters.Add("@Remarks", SqlDbType.NVarChar, 500).Value = (object?)remarks ?? DBNull.Value;
        cmd.Parameters.Add("@ModifiedBy", SqlDbType.VarChar, 50).Value = user;
        cmd.Parameters.Add("@ExpectedRowVersion", SqlDbType.Binary, 8).Value = expectedVersion;
        try
        {
            return (byte[])(await cmd.ExecuteScalarAsync(ct))!;                 // new RowVersion from OUTPUT
        }
        catch (SqlException ex) when (ex.Number == 50409) { throw new ConcurrencyConflictException(ex.Message); }
        catch (SqlException ex) when (ex.Number == 50404) { throw new NotFoundException(ex.Message); }
    }
}
```

**4. API with ETag / If-Match (HTTP-native optimistic concurrency)**
```csharp
app.MapGet("/api/v1/collaterals/{id:int}", async (int id, CollateralRepository repo, HttpResponse res, CancellationToken ct) =>
{
    var found = await repo.GetAsync(id, ct);
    if (found is null) return Results.NotFound();
    res.Headers.ETag = $"\"{Convert.ToBase64String(found.Value.RowVersion)}\"";          // e.g. "AAAAAAAAB9E="
    return Results.Ok(found.Value.Dto);
});

app.MapPut("/api/v1/collaterals/{id:int}", async (int id, UpdateCollateralRequest body, HttpRequest req, HttpResponse res,
                                                   CollateralRepository repo, ClaimsPrincipal user, CancellationToken ct) =>
{
    var ifMatch = req.Headers.IfMatch.ToString().Trim('"');
    if (string.IsNullOrEmpty(ifMatch))
        return Results.Problem("If-Match header is required.", statusCode: StatusCodes.Status428PreconditionRequired);

    try
    {
        var newVersion = await repo.UpdateAsync(id, body.AllocatedValue, body.Remarks, user.Identity!.Name!, Convert.FromBase64String(ifMatch), ct);
        res.Headers.ETag = $"\"{Convert.ToBase64String(newVersion)}\"";
        return Results.NoContent();
    }
    catch (ConcurrencyConflictException)
    {
        return Results.Problem("The collateral was changed by another user. Reload and try again.", statusCode: StatusCodes.Status412PreconditionFailed);
    }
    catch (NotFoundException) { return Results.NotFound(); }
});
```

**Flow:** the client GETs (receives the ETag) → the user edits → the client PUTs with `If-Match: "<etag>"` → success returns a new ETag, while a concurrent modification returns **412** and the UI shows the latest values for the user to re-apply their change.

**Points to mention**
- `rowversion` is **database-wide, monotonically increasing**, and set automatically. It is not a date/time. Alternatives: a manual `Version int` column incremented on update (portable across databases), or comparing all original values (fragile).
- The check and update happen in **one atomic statement** (`WHERE Id = @Id AND RowVersion = @Expected`), so there is no race between checking and writing.
- Use it for **user-edit scenarios** with low conflict rates. For high-contention operations (balances), pessimistic locking or atomic updates are often better (Challenge 9).
- For **aggregates** (collateral + allocations), the version check must be on the **root**, and every child change must touch the root (Part 6, Q215).
- In legacy WebForms/MVC 5 apps, the rowversion is carried in a hidden field (Base64). It must be posted back and used, not re-read before the update, which is a common bug that silently disables the check.

---

### Challenge 11. Build a background processing service
**Difficulty:** Hard

**Example:** API requests queue **document-generation jobs** (sanction letters, statements). A background service processes them with bounded concurrency, scoped services per job, retries, and graceful shutdown. A second example shows a **periodic** job.

```csharp
// ---------- Work item and queue (bounded Channel = back-pressure) ----------
public sealed record DocumentJob(Guid JobId, int LoanId, string DocumentType, string RequestedBy);

public interface IDocumentJobQueue
{
    ValueTask EnqueueAsync(DocumentJob job, CancellationToken ct);
    IAsyncEnumerable<DocumentJob> ReadAllAsync(CancellationToken ct);
}

public sealed class DocumentJobQueue : IDocumentJobQueue
{
    private readonly Channel<DocumentJob> _channel = Channel.CreateBounded<DocumentJob>(
        new BoundedChannelOptions(capacity: 500) { FullMode = BoundedChannelFullMode.Wait, SingleReader = false });

    public ValueTask EnqueueAsync(DocumentJob job, CancellationToken ct) => _channel.Writer.WriteAsync(job, ct);
    public IAsyncEnumerable<DocumentJob> ReadAllAsync(CancellationToken ct) => _channel.Reader.ReadAllAsync(ct);
}

// ---------- Worker ----------
public sealed class DocumentWorker(IDocumentJobQueue queue, IServiceScopeFactory scopes, ILogger<DocumentWorker> log) : BackgroundService
{
    private const int MaxConcurrency = 4;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        log.LogInformation("Document worker started");
        await Parallel.ForEachAsync(queue.ReadAllAsync(stoppingToken),
            new ParallelOptions { MaxDegreeOfParallelism = MaxConcurrency, CancellationToken = stoppingToken },
            async (job, ct) => await ProcessWithRetryAsync(job, ct));
    }

    private async Task ProcessWithRetryAsync(DocumentJob job, CancellationToken ct)
    {
        for (var attempt = 1; attempt <= 3; attempt++)
        {
            try
            {
                using var scope = scopes.CreateScope();                       // scoped DbContext etc. per job
                var generator = scope.ServiceProvider.GetRequiredService<IDocumentGenerator>();
                var jobs = scope.ServiceProvider.GetRequiredService<IJobStatusStore>();

                await jobs.MarkRunningAsync(job.JobId, ct);
                var path = await generator.GenerateAsync(job.LoanId, job.DocumentType, ct);
                await jobs.MarkCompletedAsync(job.JobId, path, ct);
                log.LogInformation("Job {JobId} completed for loan {LoanId}", job.JobId, job.LoanId);
                return;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }      // shutting down
            catch (Exception ex) when (attempt < 3)
            {
                log.LogWarning(ex, "Job {JobId} failed on attempt {Attempt}; retrying", job.JobId, attempt);
                await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, attempt)), ct);
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Job {JobId} failed permanently", job.JobId);   // never let one job crash the worker
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<IJobStatusStore>().MarkFailedAsync(job.JobId, ex.Message, ct);
            }
        }
    }
}

// ---------- Periodic job (.NET 6+ PeriodicTimer) ----------
public sealed class OverdueFlagWorker(IServiceScopeFactory scopes, TimeProvider clock, ILogger<OverdueFlagWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(15));
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<LoanDbContext>();
                var today = DateOnly.FromDateTime(clock.GetLocalNow().DateTime);
                var updated = await db.Installments
                    .Where(i => !i.IsPaid && !i.IsOverdue && i.DueDate < today)
                    .ExecuteUpdateAsync(s => s.SetProperty(i => i.IsOverdue, true), stoppingToken);   // idempotent set-based update
                log.LogInformation("Flagged {Count} installments overdue", updated);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                log.LogError(ex, "Overdue flag run failed");                     // keep running; alert via logs/metrics
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}

// ---------- Registration and producer endpoint ----------
builder.Services.AddSingleton<IDocumentJobQueue, DocumentJobQueue>();
builder.Services.AddHostedService<DocumentWorker>();
builder.Services.AddHostedService<OverdueFlagWorker>();
builder.Services.Configure<HostOptions>(o => o.ShutdownTimeout = TimeSpan.FromSeconds(30));   // time to finish in-flight work

app.MapPost("/api/v1/loans/{loanId:int}/documents/{type}", async (int loanId, string type, IDocumentJobQueue queue,
                                                                  IJobStatusStore jobs, ClaimsPrincipal user, CancellationToken ct) =>
{
    var job = new DocumentJob(Guid.NewGuid(), loanId, type, user.Identity!.Name!);
    await jobs.CreateAsync(job, ct);                               // persist status first (Pending)
    await queue.EnqueueAsync(job, ct);
    return Results.Accepted($"/api/v1/jobs/{job.JobId}", new { job.JobId, Status = "Pending" });   // 202 + status URL
});
```

**Key design points**
- **`BackgroundService` is a singleton.** Create a **scope per unit of work** for scoped services (`DbContext`). Never inject them into the constructor (Part 2, Q72).
- **Bounded channel** gives back-pressure: producers wait when the queue is full instead of exhausting memory.
- **Never let exceptions escape `ExecuteAsync`.** Since .NET 6 an unhandled exception **stops the host** by default (`BackgroundServiceExceptionBehavior.StopHost`). Catch per item, log, and continue.
- **Graceful shutdown:** honour the `stoppingToken`, and configure `ShutdownTimeout`. IIS app pool recycles and deployments trigger shutdown.
- **Durability limitation:** an in-memory channel **loses queued jobs on restart or crash**. For important work (financial postings, regulatory documents), persist the jobs (a database table polled by the worker, the outbox pattern, **Hangfire**, or a message broker) so they survive restarts and are processed exactly once (Part 6, Q226–Q227; Part 5, Q189).
- **Multiple instances:** each web server runs its own hosted services. Periodic jobs may run N times, so use idempotent operations (like the set-based update above), a distributed lock (`sp_getapplock`), or a dedicated worker service.
- **IIS hosting:** app pools idle-out and recycle, which stops background work. Configure AlwaysRunning/preload, or host workers as a separate Windows service or worker process (`dotnet new worker`).

---

### Challenge 12. Implement a caching mechanism using Redis
**Difficulty:** Hard

**Goal:** a reusable **cache-aside service** backed by Redis with JSON serialization, **stampede protection**, **TTL jitter**, **invalidation**, and **graceful degradation** when Redis is unavailable. (Concepts: Part 7, Q231–Q235. Redis is a preparation topic in your guide.)

```csharp
// ---------- Registration ----------
builder.Services.AddStackExchangeRedisCache(o =>
{
    o.InstanceName = "loanapi:";                                         // key prefix / namespace
    o.ConfigurationOptions = new ConfigurationOptions
    {
        EndPoints = { builder.Configuration["Redis:Endpoint"]! },        // e.g. "redis.internal:6380"
        Password = builder.Configuration["Redis:Password"],             // from secret store
        Ssl = true,
        AbortOnConnectFail = false,                                      // keep retrying in background; don't crash at startup
        ConnectTimeout = 2_000,
        SyncTimeout = 1_000,
        AsyncTimeout = 1_000                                             // fail fast → fall back to the database
    };
});
builder.Services.AddSingleton<ICacheService, RedisCacheService>();

// ---------- Abstraction ----------
public interface ICacheService
{
    Task<T?> GetOrSetAsync<T>(string key, Func<CancellationToken, Task<T?>> factory, TimeSpan ttl, CancellationToken ct = default);
    Task RemoveAsync(string key, CancellationToken ct = default);
}

// ---------- Implementation ----------
public sealed class RedisCacheService(IDistributedCache cache, ILogger<RedisCacheService> log) : ICacheService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    // One gate per key. This grows with every distinct key: for unbounded key spaces use a fixed set of striped
    // locks (e.g. 1,024 semaphores picked by key hash) or evict idle entries. .NET 9 HybridCache does this for you.
    private readonly ConcurrentDictionary<string, SemaphoreSlim> _locks = new();

    public async Task<T?> GetOrSetAsync<T>(string key, Func<CancellationToken, Task<T?>> factory, TimeSpan ttl, CancellationToken ct = default)
    {
        var (found, value) = await TryGetAsync<T>(key, ct);
        if (found) return value;

        // Stampede protection (per instance): only one caller per key rebuilds; others wait and re-check
        var gate = _locks.GetOrAdd(key, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(ct);
        try
        {
            (found, value) = await TryGetAsync<T>(key, ct);
            if (found) return value;

            value = await factory(ct);                                   // source of truth (database / API)
            if (value is not null)
                await TrySetAsync(key, value, WithJitter(ttl), ct);
            return value;
        }
        finally
        {
            gate.Release();
        }
    }

    public async Task RemoveAsync(string key, CancellationToken ct = default)
    {
        try { await cache.RemoveAsync(key, ct); }
        catch (Exception ex) when (IsCacheFailure(ex)) { log.LogWarning(ex, "Cache remove failed for {Key}", key); }   // TTL is the safety net
    }

    private async Task<(bool Found, T? Value)> TryGetAsync<T>(string key, CancellationToken ct)
    {
        try
        {
            var bytes = await cache.GetAsync(key, ct);
            return bytes is null ? (false, default) : (true, JsonSerializer.Deserialize<T>(bytes, Json));
        }
        catch (Exception ex) when (IsCacheFailure(ex))
        {
            log.LogWarning(ex, "Cache read failed for {Key}; falling back to source", key);   // degrade, don't fail the request
            return (false, default);
        }
    }

    private async Task TrySetAsync<T>(string key, T value, TimeSpan ttl, CancellationToken ct)
    {
        try
        {
            await cache.SetAsync(key, JsonSerializer.SerializeToUtf8Bytes(value, Json),
                new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = ttl }, ct);
        }
        catch (Exception ex) when (IsCacheFailure(ex)) { log.LogWarning(ex, "Cache write failed for {Key}", key); }
    }

    private static TimeSpan WithJitter(TimeSpan ttl) =>                  // spread expirations to avoid synchronized misses
        ttl + TimeSpan.FromSeconds(Random.Shared.Next(0, (int)Math.Max(1, ttl.TotalSeconds * 0.1)));

    private static bool IsCacheFailure(Exception ex) => ex is RedisException or TimeoutException;   // RedisTimeoutException : TimeoutException
}

// ---------- Usage: reference data with invalidation on change ----------
public sealed class LoanProductService(LoanDbContext db, ICacheService cache)
{
    private static string Key(string code) => $"product:{code}";

    public Task<LoanProductDto?> GetAsync(string code, CancellationToken ct) =>
        cache.GetOrSetAsync(Key(code), token =>
            db.LoanProducts.AsNoTracking().Where(p => p.Code == code)
              .Select(p => new LoanProductDto(p.Code, p.Name, p.MinAmount, p.MaxAmount, p.InterestRate))
              .FirstOrDefaultAsync(token), TimeSpan.FromMinutes(30), ct);

    public async Task UpdateRateAsync(string code, decimal newRate, CancellationToken ct)
    {
        var product = await db.LoanProducts.SingleAsync(p => p.Code == code, ct);
        product.ChangeRate(newRate);
        await db.SaveChangesAsync(ct);          // 1. commit source of truth
        await cache.RemoveAsync(Key(code), ct); // 2. invalidate (next read reloads); TTL covers missed invalidations
    }
}
```

**Local development:** `docker run -d --name redis -p 6379:6379 redis:7` and configuration `localhost:6379` without TLS.

**.NET 9+ alternative: `HybridCache`.** It gives an L1 in-memory + L2 Redis cache, **built-in stampede protection across concurrent callers**, serialization, and tag-based invalidation, which replaces most of the custom code above:
```csharp
builder.Services.AddStackExchangeRedisCache(o => o.Configuration = redisConnectionString);   // used automatically as L2
builder.Services.AddHybridCache();

var product = await hybridCache.GetOrCreateAsync($"product:{code}",
    async token => await LoadProductAsync(code, token),
    new HybridCacheEntryOptions { Expiration = TimeSpan.FromMinutes(30), LocalCacheExpiration = TimeSpan.FromMinutes(2) },
    tags: ["products"], cancellationToken: ct);
await hybridCache.RemoveByTagAsync("products", ct);
```

**Discussion points**
- **What to cache:** reference/slow-changing data (products, branches, rates, permissions with a short TTL). **Not** balances or approval states, where staleness causes wrong decisions.
- **Per-instance lock only:** with N servers, up to N rebuilds can happen simultaneously. That is usually acceptable. For very expensive rebuilds, use a Redis lock (`SET key value NX PX`) or stale-while-revalidate.
- **The cached type is a DTO/record** (immutable, serializable). Never cache EF entities (lazy-loading proxies, tracking, cycles).
- **Key design:** namespaced and versioned keys (`v2:product:HL01`) let a deployment change the DTO shape without deserialization errors.
- **Failure mode:** short timeouts + `AbortOnConnectFail = false` + fallback to the source, so a Redis outage degrades performance but not availability. Monitor hit ratio, latency, memory, and evictions.
- **Security:** TLS, authentication, private network. Don't cache PII unless required, and protect it if you do.

---

### Challenge 13. Build a generic exception-handling mechanism
**Difficulty:** Medium

**Goal:** one central place that converts exceptions into **consistent ProblemDetails responses** with correct status codes and error codes, logs appropriately (warnings for expected business errors, errors for unexpected failures), and **never leaks internals**. Services throw meaningful exceptions; controllers stay free of `try/catch`. (Related: Part 5 Q179, Part 7 Q260.)

```csharp
// ---------- Exception hierarchy (application-level, meaningful) ----------
public abstract class AppException(string message, string errorCode, int statusCode, Exception? inner = null)
    : Exception(message, inner)
{
    public string ErrorCode { get; } = errorCode;
    public int StatusCode { get; } = statusCode;
}

public sealed class NotFoundException(string resource, object key)
    : AppException($"{resource} '{key}' was not found.", "NOT_FOUND", StatusCodes.Status404NotFound);

public sealed class ConflictException(string message, string errorCode = "CONFLICT")
    : AppException(message, errorCode, StatusCodes.Status409Conflict);

public sealed class BusinessRuleException(string message, string errorCode)
    : AppException(message, errorCode, StatusCodes.Status422UnprocessableEntity);

public sealed class ForbiddenException(string message = "You do not have permission to perform this action.")
    : AppException(message, "FORBIDDEN", StatusCodes.Status403Forbidden);

public sealed class RequestValidationException(IDictionary<string, string[]> errors)
    : AppException("One or more validation errors occurred.", "VALIDATION_FAILED", StatusCodes.Status400BadRequest)
{
    public IDictionary<string, string[]> Errors { get; } = errors;
}

// ---------- Central handler (.NET 8+ IExceptionHandler) ----------
public sealed class GlobalExceptionHandler(IProblemDetailsService problemDetails, ILogger<GlobalExceptionHandler> logger,
                                           IHostEnvironment env) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        if (ex is OperationCanceledException && ctx.RequestAborted.IsCancellationRequested)
        {
            logger.LogInformation("Request {Path} cancelled by client", ctx.Request.Path);   // not an error; nothing to send
            return true;
        }

        var (status, title, code) = ex switch
        {
            AppException app             => (app.StatusCode, app.Message, app.ErrorCode),
            DbUpdateConcurrencyException => (StatusCodes.Status409Conflict, "The record was modified by another user. Reload and try again.", "CONCURRENCY_CONFLICT"),
            _                            => (StatusCodes.Status500InternalServerError, "An unexpected error occurred.", "INTERNAL_ERROR")
        };

        if (status >= 500) logger.LogError(ex, "Unhandled exception {ErrorCode} on {Method} {Path}", code, ctx.Request.Method, ctx.Request.Path);
        else               logger.LogWarning("Handled {ErrorCode} ({Status}): {Message}", code, status, ex.Message);

        var problem = ex is RequestValidationException v ? new ValidationProblemDetails(v.Errors) : new ProblemDetails();
        problem.Status = status;
        problem.Title = title;
        problem.Type = $"https://errors.loans.example/{code.ToLowerInvariant().Replace('_', '-')}";
        problem.Instance = ctx.Request.Path;
        problem.Extensions["errorCode"] = code;
        problem.Extensions["traceId"] = Activity.Current?.Id ?? ctx.TraceIdentifier;
        if (env.IsDevelopment() && status >= 500) problem.Detail = ex.ToString();      // stack trace ONLY in development

        ctx.Response.StatusCode = status;
        return await problemDetails.TryWriteAsync(new ProblemDetailsContext { HttpContext = ctx, ProblemDetails = problem, Exception = ex });
    }
}

// ---------- Registration ----------
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
var app = builder.Build();
app.UseExceptionHandler();            // early in the pipeline
app.UseStatusCodePages();             // ProblemDetails for bare 404/405 etc.

// ---------- Usage in application code: no try/catch needed in controllers ----------
public async Task ApproveAsync(int loanId, string user, CancellationToken ct)
{
    var loan = await db.Loans.FindAsync([loanId], ct) ?? throw new NotFoundException("Loan", loanId);
    if (loan.Status != LoanStatus.PendingApproval)
        throw new BusinessRuleException($"Loan {loan.LoanNumber} cannot be approved in status {loan.Status}.", "LOAN_INVALID_STATUS");
    loan.Approve(user);
    await db.SaveChangesAsync(ct);    // DbUpdateConcurrencyException → 409 via the handler
}
```

**Resulting response**
```json
{
  "type": "https://errors.loans.example/loan-invalid-status",
  "title": "Loan LN-4521 cannot be approved in status Closed.",
  "status": 422,
  "instance": "/api/v1/loans/4521/approval",
  "errorCode": "LOAN_INVALID_STATUS",
  "traceId": "00-6f1c...-01"
}
```

**Design notes**
- **Multiple handlers** can be registered (`AddExceptionHandler<A>()`, then `<B>()`); they run in order until one returns `true`. This allows separate handlers (for example a database-specific one).
- **Exceptions vs Result pattern:** many teams return `Result<T>` for **expected** business outcomes (validation, not found) and reserve exceptions for **unexpected** failures. That avoids exception cost and makes outcomes explicit. Both approaches can share the same ProblemDetails mapping. Be ready to discuss the trade-off.
- **Security:** generic messages for 500s, no stack traces or SQL details in production responses, and a `traceId` so support can find the full log.
- **Legacy MVC 5 equivalent:** a global `IExceptionFilter`/`HandleErrorAttribute` (MVC) and `ExceptionHandler`/`ExceptionLogger` (Web API 2) mapping the same exception types, plus `Application_Error` for anything outside MVC.
```csharp
public sealed class AppExceptionFilter : FilterAttribute, IExceptionFilter      // MVC 5 (System.Web.Mvc)
{
    public void OnException(ExceptionContext ctx)
    {
        if (ctx.ExceptionHandled || !(ctx.Exception is AppException app)) return;
        ctx.Result = ctx.HttpContext.Request.IsAjaxRequest()
            ? new JsonResult { Data = new { errorCode = app.ErrorCode, message = app.Message }, JsonRequestBehavior = JsonRequestBehavior.AllowGet }
            : (ActionResult)new ViewResult { ViewName = "BusinessError", ViewData = new ViewDataDictionary(app.Message) };
        ctx.HttpContext.Response.StatusCode = app.StatusCode;
        ctx.HttpContext.Response.TrySkipIisCustomErrors = true;
        ctx.ExceptionHandled = true;
    }
}
// GlobalFilters.Filters.Add(new AppExceptionFilter());   in FilterConfig
```

---

### Challenge 14. Optimize a slow SQL query using execution plans
**Difficulty:** Hard

**Scenario:** a branch loan report takes **about 14 seconds**. `LoanEntry` has about 2 million rows, `Repayment` about 20 million. (Figures in this walkthrough are **illustrative**. In an interview, describe your own measurements. The methodology is the point.)

**Original query**
```sql
DECLARE @BranchCode nvarchar(10) = N'KTM01', @Year int = 2026;      -- parameter types as sent by legacy code

SELECT l.*, c.FullName,
       (SELECT SUM(r.Amount) FROM dbo.Repayment r WHERE r.LoanEntryId = l.Id) AS TotalPaid
FROM dbo.LoanEntry l
JOIN dbo.Customer c ON c.Id = l.CustomerId
JOIN dbo.Branch   b ON b.Id = l.BranchId
WHERE b.BranchCode = @BranchCode                -- Branch.BranchCode is varchar(10)
  AND YEAR(l.DisbursedOn) = @Year
  AND ISNULL(l.IsDeleted, 0) = 0
ORDER BY l.DisbursedOn DESC;
```

**Step 1: measure and capture the actual plan**
```sql
SET STATISTICS IO, TIME ON;     -- run the query with "Include Actual Execution Plan" (Ctrl+M) in SSMS
```
Illustrative `STATISTICS IO` output:
```
Table 'Repayment'. Scan count 1, logical reads 1,160,000 ...
Table 'LoanEntry'. Scan count 9, logical reads 41,000 ...
Table 'Customer'.  Scan count 0, logical reads 5,600 ...
SQL Server Execution Times: CPU time = 21,500 ms, elapsed time = 14,200 ms.
```

**Step 2: read the plan (right to left, biggest costs and arrows first)**
| Plan finding | Cause | Fix |
|---|---|---|
| **Clustered Index Scan** on `LoanEntry`, 2,000,000 rows read → 1,850 returned | `YEAR(l.DisbursedOn)` and `ISNULL(IsDeleted, 0)` are **non-SARGable** (function on column) | Date **range** predicate; make `IsDeleted` `NOT NULL DEFAULT 0` and compare directly |
| **Clustered Index Scan + Hash Match (Aggregate)** on `Repayment`, 20M rows | No index on `Repayment.LoanEntryId`; the subquery aggregates the whole table | Index `(LoanEntryId) INCLUDE (Amount, IsReversed)` → per-loan seeks |
| Yellow **warning: `CONVERT_IMPLICIT`** on `Branch.BranchCode` | `nvarchar` parameter vs `varchar` column (here on a small table, but the same issue on a large table causes scans) | Match the parameter type (`varchar(10)`; EF: `IsUnicode(false)`) |
| **Sort** with a **spill to tempdb** warning; estimated rows 1 vs actual 1,850 | Bad cardinality estimate from non-SARGable predicates; memory grant too small | SARGable predicates give accurate estimates; an index ordered by `DisbursedOn` removes the sort |
| Wide output (`l.*`), large row size | Returns 40 columns, only 6 used by the report | Select only the needed columns (enables a covering index) |

**Step 3: rewrite + indexes**
```sql
-- One-time schema fix (after verifying no NULLs / backfilling them)
ALTER TABLE dbo.LoanEntry ALTER COLUMN IsDeleted bit NOT NULL;   -- with a DEFAULT 0 constraint

CREATE INDEX IX_LoanEntry_Branch_Disbursed
    ON dbo.LoanEntry (BranchId, DisbursedOn DESC)
    INCLUDE (LoanNumber, CustomerId, PrincipalAmount, OutstandingBalance, IsDeleted);

CREATE INDEX IX_Repayment_LoanEntryId
    ON dbo.Repayment (LoanEntryId) INCLUDE (Amount, IsReversed);
```
```sql
DECLARE @BranchCode varchar(10) = 'KTM01',
        @From date = '2026-01-01', @To date = '2027-01-01';         -- half-open range covers the whole year

SELECT l.Id, l.LoanNumber, l.DisbursedOn, l.PrincipalAmount, l.OutstandingBalance, c.FullName,
       COALESCE(p.TotalPaid, 0) AS TotalPaid
FROM dbo.Branch b
JOIN dbo.LoanEntry l ON l.BranchId = b.Id
JOIN dbo.Customer  c ON c.Id = l.CustomerId
OUTER APPLY (SELECT SUM(r.Amount) AS TotalPaid
             FROM dbo.Repayment r
             WHERE r.LoanEntryId = l.Id AND r.IsReversed = 0) p
WHERE b.BranchCode = @BranchCode
  AND l.DisbursedOn >= @From AND l.DisbursedOn < @To
  AND l.IsDeleted = 0
ORDER BY l.DisbursedOn DESC, l.Id DESC;                              -- Id = clustering key, already ordered in the index
```

**Step 4: verify with the new plan and measurements**
| Metric (illustrative) | Before | After |
|---|---|---|
| Elapsed time | ~14,200 ms | ~120 ms |
| Logical reads (Repayment) | ~1,160,000 | ~6,000 |
| Logical reads (LoanEntry) | ~41,000 | ~25 |
| Plan shape | Scans, hash aggregate, sort spill | Index seek on LoanEntry, nested loops + seeks on Repayment, no sort |
| Warnings | Implicit conversion, spill | None |

**Step 5: production checks**
- Test with **several parameter values** (the largest branch and a tiny branch) to check for **parameter sniffing** (Part 3, Q124). If plans differ badly, consider `OPTION (RECOMPILE)` for this report.
- Check **write overhead**: two new indexes on large, busy tables. Confirm insert and update performance, check `sys.dm_db_index_usage_stats` later, and create indexes **online/off-peak** (Part 7, Q264).
- Keep **statistics current**, and use Query Store to confirm the improvement in production and catch regressions.
- Fix the **application side** too: correct parameter types in ADO.NET/EF, select only the needed columns, and add pagination for large branches.

**How to talk through it:** *measure → read the plan for the biggest cost and estimated vs actual mismatches → identify causes (SARGability, missing or covering indexes, implicit conversions, sorts and spills) → targeted rewrite + index → re-measure → check side effects.*

---

### Challenge 15. Design an API with idempotency support
**Difficulty:** Hard

Part 5 Q176 showed an idempotency key **coupled to one endpoint's transaction**. This challenge builds a **reusable mechanism**: endpoints opt in with metadata, and middleware handles key validation, payload fingerprinting, concurrent duplicates, response replay, and cleanup.

**Behaviour contract**
| Situation | Response |
|---|---|
| First request with `Idempotency-Key: K` | Processed normally. Response (status + body) stored for K |
| Retry with the same K and same payload, after completion | **Stored response replayed** (same status/body, header `Idempotent-Replayed: true`). No reprocessing |
| Same K while the first is still processing | `409 Conflict` (client should retry later) |
| Same K with a **different payload** | `422 Unprocessable Entity` (key misuse) |
| Missing key on an endpoint that requires it | `400 Bad Request` |
| First attempt failed with 5xx | Key released, so a retry can process again |

```csharp
// ---------- Opt-in metadata ----------
[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class)]
public sealed class IdempotentAttribute : Attribute { }

// ---------- Storage ----------
public sealed class IdempotencyRecord
{
    public string ClientId { get; set; } = default!;
    public string Key { get; set; } = default!;
    public string RequestHash { get; set; } = default!;
    public string Status { get; set; } = "InProgress";          // InProgress | Completed
    public int? ResponseStatus { get; set; }
    public string? ResponseContentType { get; set; }
    public byte[]? ResponseBody { get; set; }
    public DateTime CreatedAtUtc { get; set; }
    public DateTime LockedUntilUtc { get; set; }
}
// OnModelCreating: entity.HasKey(r => new { r.ClientId, r.Key }); Key max length 64; index on CreatedAtUtc for cleanup

public enum BeginOutcome { Started, Replay, InProgress, Mismatch }
public sealed record StoredResponse(int StatusCode, string? ContentType, byte[] Body);

public sealed class IdempotencyStore(LoanDbContext db, TimeProvider clock)
{
    private static readonly TimeSpan LockDuration = TimeSpan.FromMinutes(2);

    public async Task<(BeginOutcome Outcome, StoredResponse? Response)> TryBeginAsync(string clientId, string key, string hash, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        db.IdempotencyRecords.Add(new IdempotencyRecord { ClientId = clientId, Key = key, RequestHash = hash, CreatedAtUtc = now, LockedUntilUtc = now + LockDuration });
        try
        {
            await db.SaveChangesAsync(ct);                       // primary key = atomic "claim" of the key
            return (BeginOutcome.Started, null);
        }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2627 or 2601 })
        {
            db.ChangeTracker.Clear();
            var existing = await db.IdempotencyRecords.AsNoTracking().SingleAsync(r => r.ClientId == clientId && r.Key == key, ct);

            if (existing.RequestHash != hash) return (BeginOutcome.Mismatch, null);
            if (existing.Status == "Completed")
                return (BeginOutcome.Replay, new StoredResponse(existing.ResponseStatus!.Value, existing.ResponseContentType, existing.ResponseBody ?? []));

            // Stale claim (process crashed mid-request): reclaim atomically, only one caller can win
            var reclaimed = await db.IdempotencyRecords
                .Where(r => r.ClientId == clientId && r.Key == key && r.Status == "InProgress" && r.LockedUntilUtc < now)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.LockedUntilUtc, now + LockDuration), ct);
            return reclaimed == 1 ? (BeginOutcome.Started, null) : (BeginOutcome.InProgress, null);
        }
    }

    public Task CompleteAsync(string clientId, string key, StoredResponse response, CancellationToken ct) =>
        db.IdempotencyRecords.Where(r => r.ClientId == clientId && r.Key == key)
          .ExecuteUpdateAsync(s => s.SetProperty(r => r.Status, "Completed")
                                    .SetProperty(r => r.ResponseStatus, response.StatusCode)
                                    .SetProperty(r => r.ResponseContentType, response.ContentType)
                                    .SetProperty(r => r.ResponseBody, response.Body), ct);

    public Task ReleaseAsync(string clientId, string key, CancellationToken ct) =>
        db.IdempotencyRecords.Where(r => r.ClientId == clientId && r.Key == key && r.Status == "InProgress").ExecuteDeleteAsync(ct);
}

// ---------- Middleware ----------
public sealed class IdempotencyMiddleware(RequestDelegate next, ILogger<IdempotencyMiddleware> log)
{
    private const string HeaderName = "Idempotency-Key";

    public async Task InvokeAsync(HttpContext ctx, IdempotencyStore store)
    {
        if (ctx.GetEndpoint()?.Metadata.GetMetadata<IdempotentAttribute>() is null) { await next(ctx); return; }

        var key = ctx.Request.Headers[HeaderName].ToString();
        if (string.IsNullOrWhiteSpace(key) || key.Length > 64)
        {
            await Results.Problem($"A valid {HeaderName} header is required.", statusCode: 400).ExecuteAsync(ctx);
            return;
        }

        var clientId = ctx.User.FindFirst("client_id")?.Value ?? ctx.User.Identity?.Name ?? "anonymous";
        var hash = await ComputeRequestHashAsync(ctx.Request);
        var ct = ctx.RequestAborted;

        var (outcome, stored) = await store.TryBeginAsync(clientId, key, hash, ct);
        switch (outcome)
        {
            case BeginOutcome.Mismatch:
                await Results.Problem($"{HeaderName} was already used with a different request.", statusCode: 422).ExecuteAsync(ctx); return;
            case BeginOutcome.InProgress:
                await Results.Problem("A request with this key is still being processed.", statusCode: 409).ExecuteAsync(ctx); return;
            case BeginOutcome.Replay:
                ctx.Response.StatusCode = stored!.StatusCode;
                if (stored.ContentType is not null) ctx.Response.ContentType = stored.ContentType;
                ctx.Response.Headers["Idempotent-Replayed"] = "true";
                await ctx.Response.Body.WriteAsync(stored.Body, ct);
                return;
        }

        // Started: execute the endpoint while capturing the response
        var originalBody = ctx.Response.Body;
        await using var buffer = new MemoryStream();
        ctx.Response.Body = buffer;
        try
        {
            await next(ctx);

            var body = buffer.ToArray();
            if (ctx.Response.StatusCode >= 500)
                await store.ReleaseAsync(clientId, key, CancellationToken.None);          // allow a genuine retry
            else
                await store.CompleteAsync(clientId, key, new StoredResponse(ctx.Response.StatusCode, ctx.Response.ContentType, body), CancellationToken.None);

            buffer.Position = 0;
            await buffer.CopyToAsync(originalBody, ct);
        }
        catch
        {
            await store.ReleaseAsync(clientId, key, CancellationToken.None);
            throw;
        }
        finally
        {
            ctx.Response.Body = originalBody;
        }
    }

    private static async Task<string> ComputeRequestHashAsync(HttpRequest request)
    {
        request.EnableBuffering();                                   // allow the endpoint to read the body again
        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        sha.AppendData(Encoding.UTF8.GetBytes($"{request.Method}:{request.Path}:"));
        var buffer = new byte[8192];
        int read;
        while ((read = await request.Body.ReadAsync(buffer)) > 0) sha.AppendData(buffer, 0, read);
        request.Body.Position = 0;
        return Convert.ToHexString(sha.GetHashAndReset());
    }
}

// ---------- Wiring ----------
builder.Services.AddScoped<IdempotencyStore>();
builder.Services.AddSingleton(TimeProvider.System);
var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();
app.UseMiddleware<IdempotencyMiddleware>();          // after auth (client identity), before endpoints execute

app.MapPost("/api/v1/repayments", async (PostRepaymentRequest req, IRepaymentService svc, CancellationToken ct) =>
{
    var result = await svc.PostAsync(req, ct);
    return Results.Created($"/api/v1/repayments/{result.Id}", result);
})
.WithMetadata(new IdempotentAttribute())
.RequireAuthorization();

// ---------- Cleanup (e.g. a periodic BackgroundService or SQL Agent job) ----------
// await db.IdempotencyRecords.Where(r => r.CreatedAtUtc < now.AddHours(-48)).ExecuteDeleteAsync(ct);
```

**Client usage**
```http
POST /api/v1/repayments
Authorization: Bearer eyJ...
Idempotency-Key: 6f0f1c1e-3d2a-4b8e-9a51-0c2d7e4a1b90
Content-Type: application/json

{ "loanId": 4521, "amount": 15000.00, "paidOn": "2026-12-07", "channel": "Counter" }
```
The client generates the key **once per logical operation** (for example, when the payment form is opened) and reuses it for every retry of that operation.

**Design discussion (what makes this a senior answer)**
- **Atomic claim:** inserting the key (with a primary key) before processing means two concurrent duplicates cannot both proceed. One wins, the other gets 409.
- **Fingerprinting** prevents accidental key reuse for a different payment (422).
- **Scope keys per client**, and **expire** them (24–72 h) with a cleanup job.
- **Caching only non-5xx responses:** 4xx validation results are deterministic and replayed. 5xx failures release the key so a later retry can succeed.
- **Known limitation of the middleware approach:** the business transaction and `CompleteAsync` are **separate commits**. If the process crashes after the business commit but before completion, the claim expires and a retry could process again. Mitigations:
  1. Keep **business-level uniqueness** as a final guard (a unique `TransactionRef`/`ReceiptNo` constraint, Part 6 Q222), so the retry fails safely and can return the existing resource.
  2. For the most critical operations, use the **transaction-coupled** variant (Part 5, Q176), where the idempotency record and the business change commit in the **same** transaction.
- **Response buffering** costs memory, so apply it only to endpoints with small responses (POST commands), not to file downloads.
- With multiple instances, the database (or Redis with `SET NX`) is the shared coordination point. In-memory dictionaries would not work.
- Standards: the IETF `Idempotency-Key` header draft, and practice in large payment APIs.

---

## Interview delivery tips
- **Talk before you type.** State assumptions (ties, nulls, sizes, concurrency) and the approach first. Interviewers grade reasoning as much as code.
- **Start simple, then harden.** Give a correct basic version (for example `GroupBy` duplicates), then add production concerns: normalization, complexity, database-side execution, constraints.
- For data problems, show **both SQL and LINQ**, and explain **where the work should execute** (database vs memory).
- For concurrency and money challenges, always mention **atomicity, locking/ordering, idempotency, and audit**. These are the senior differentiators in banking interviews.
- Practise writing these without IntelliSense (as your guide recommends). Small syntax slips are forgiven; unclear reasoning is not.
- Connect solutions to your experience where true (for example "we had the latest-valuation-per-property requirement in LOAMS" or "I fixed a similar slow report").

---

## Challenge coverage checklist

- [x] 1 – Find duplicate records in a collection using LINQ
- [x] 2 – Find the second-highest salary using SQL and LINQ
- [x] 3 – Retrieve the latest record for each customer
- [x] 4 – Implement pagination with filtering and sorting
- [x] 5 – Build a generic repository using C# generics
- [x] 6 – Implement a thread-safe Singleton
- [x] 7 – Implement custom middleware in ASP.NET Core
- [x] 8 – Build a JWT authentication API
- [x] 9 – Implement a transaction-safe money transfer
- [x] 10 – Implement optimistic concurrency using SQL Server
- [x] 11 – Build a background processing service
- [x] 12 – Implement a caching mechanism using Redis
- [x] 13 – Build a generic exception-handling mechanism
- [x] 14 – Optimize a slow SQL query using execution plans
- [x] 15 – Design an API with idempotency support

**Total: 15 challenges (1–15). No challenges omitted.**
