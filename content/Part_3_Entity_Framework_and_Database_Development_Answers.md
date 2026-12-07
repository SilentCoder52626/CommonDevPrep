# Part 3 – Entity Framework and Database Development
## Senior .NET Developer Interview Answers

Answers follow questions 85–127 and the practical SQL challenge in the original interview preparation guide. Examples use a loan management / property collateral domain and clearly separate **legacy EF6 / EDMX (.NET Framework)** from **modern EF Core (.NET 6+)**. SQL examples use SQL Server syntax. Version notes (for example "EF Core 7+") show when a feature appeared, so check the version your project actually uses before quoting an API.

### Topics covered
- Entity Framework architecture, modelling approaches, and EDMX
- `DbContext`, `DbSet`, change tracking, and `AsNoTracking()`
- Loading strategies, `Include()`, N+1 queries, and cartesian explosion
- Stored procedures, raw SQL, transactions, and optimistic concurrency
- EF6 versus EF Core, SQL diagnostics, entity states, and bulk operations
- SQL Server indexing, execution plans, and query troubleshooting
- Joins, CTEs, temp tables, window functions, and ranking
- Duplicates, `DELETE`/`TRUNCATE`/`DROP`, identity, and foreign keys
- Deadlocks, isolation levels, and read anomalies
- Parameter sniffing, stored procedure optimization, fragmentation, and pagination

### Sample domain used in examples

```csharp
public class LoanEntry
{
    public int Id { get; set; }
    public string LoanNumber { get; set; } = default!;
    public int BranchId { get; set; }
    public int CustomerId { get; set; }
    public decimal PrincipalAmount { get; set; }
    public decimal OutstandingBalance { get; set; }
    public LoanStatus Status { get; set; }
    public DateTime CreatedDate { get; set; }
    public byte[] RowVersion { get; set; } = default!;           // SQL Server rowversion
    public Customer Customer { get; set; } = default!;
    public List<Repayment> Repayments { get; set; } = new();
    public List<LoanCollateral> Collaterals { get; set; } = new();
}

public class PropertyBalanceDetail
{
    public int Id { get; set; }
    public int PropertyId { get; set; }
    public DateTime ValuationDate { get; set; }
    public decimal MarketValue { get; set; }
    public decimal DistressValue { get; set; }
}
```

---

## 6. Entity Framework / EF6 / EF Core

### 85. Explain the Entity Framework architecture.

Entity Framework is an **object-relational mapper (ORM)**. It translates between .NET objects and relational tables so application code works with entities and LINQ instead of `SqlCommand` and `DataReader`.

**EF6 (legacy) layers:**
| Layer | Responsibility |
|---|---|
| `DbContext` / `ObjectContext` (Object Services) | Entity materialization, change tracking, identity resolution, `SaveChanges` |
| LINQ to Entities / Entity SQL | Query languages, converted to command trees |
| Entity Data Model (EDM) | **CSDL** (conceptual model), **SSDL** (storage model), **MSL** (mapping between them); in EDMX or built from Code First |
| EntityClient provider | Converts canonical command trees into store-specific commands |
| ADO.NET provider (`System.Data.SqlClient`) | Executes SQL against SQL Server |

**EF Core (modern) components:**
- **`DbContext`**: the unit of work, query entry point, and owner of the change tracker.
- **Model**: built from conventions, data annotations, and the Fluent API (`OnModelCreating`), then cached per context type.
- **Query pipeline**: LINQ expression tree → EF query translation → provider SQL generation → materialization into entities or projections. Compiled query plans are cached.
- **Change tracker**: keeps snapshots of tracked entities and computes `INSERT`/`UPDATE`/`DELETE` on `SaveChanges`.
- **Database provider**: SQL Server, PostgreSQL, SQLite, etc. (`Microsoft.EntityFrameworkCore.SqlServer`).
- **Migrations**: versioned schema changes generated from model differences.

```csharp
public class LoanDbContext : DbContext
{
    public LoanDbContext(DbContextOptions<LoanDbContext> options) : base(options) { }

    public DbSet<LoanEntry> LoanEntries => Set<LoanEntry>();
    public DbSet<PropertyBalanceDetail> PropertyBalanceDetails => Set<PropertyBalanceDetail>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<LoanEntry>(e =>
        {
            e.ToTable("LoanEntry");
            e.Property(x => x.LoanNumber).HasMaxLength(30).IsUnicode(false);
            e.Property(x => x.PrincipalAmount).HasPrecision(18, 2);
            e.Property(x => x.RowVersion).IsRowVersion();
            e.HasIndex(x => x.LoanNumber).IsUnique();
        });
    }
}
```

**Important interview points**
- EF does not replace SQL knowledge. The generated SQL still needs indexes, good plans, and sensible transactions.
- The model is built once and cached. The `DbContext` instance is lightweight, short-lived, and **not thread-safe**.

---

### 86. What is the difference between Database First, Code First, and Model First?

| Approach | Source of truth | Tooling | Typical use |
|---|---|---|---|
| **Database First** | Existing database schema | EF6: EDMX + "Update Model from Database". EF Core: `Scaffold-DbContext` / `dotnet ef dbcontext scaffold` | Legacy or DBA-owned databases, heavy stored-procedure use |
| **Code First** | C# entity classes + Fluent API | Migrations (`Add-Migration`, `Update-Database`) | New applications, schema versioned with the code |
| **Model First** | Visual EDMX designer model | EF6 generates DDL from the designer | Rare today; **not supported in EF Core** |

**Practical scenario (banking):** A loan system with a large existing SQL Server database maintained by DBAs often stays *database-first*. In EF Core that means scaffolding entity classes and re-scaffolding (or hand-maintaining mappings) when the schema changes, with the schema itself managed by SQL scripts or a tool such as SSDT/DbUp. A new microservice with its own database usually uses *code-first migrations*.

```powershell
# EF Core "database first" (reverse engineering)
dotnet ef dbcontext scaffold "Server=.;Database=LoanDb;Trusted_Connection=True;TrustServerCertificate=True" `
    Microsoft.EntityFrameworkCore.SqlServer --output-dir Entities --context LoanDbContext --table LoanEntry --table Customer
```

**Trade-offs**
- Code First: schema changes are reviewed alongside code changes, but generated migrations must still be reviewed. A column rename can be generated as drop + add, which loses data.
- Database First: DBAs keep control, and it fits stored procedures, but generated code can drift from the database and needs a regeneration discipline.
- In production, migrations are often applied as **reviewed idempotent scripts** (`dotnet ef migrations script --idempotent`) rather than `Database.Migrate()` at application startup.

---

### 87. What is an EDMX file?

An `.edmx` file is the **EF6 (and earlier) XML model file** used by Database First and Model First. It contains:
- **CSDL**: the conceptual model (entities, associations, complex types, function imports).
- **SSDL**: the storage model (tables, columns, keys, stored procedures as seen in the database).
- **MSL**: the mapping between conceptual and storage models.
- **Designer metadata**: diagram layout.

T4 templates (`Model.tt`, `Model.Context.tt`) generate the entity classes and the `DbContext`. At build time the metadata is usually embedded as resources, which is why the connection string looks like this:

```xml
<add name="LoanEntities"
     connectionString="metadata=res://*/LoanModel.csdl|res://*/LoanModel.ssdl|res://*/LoanModel.msl;
     provider=System.Data.SqlClient;provider connection string=&quot;data source=.;initial catalog=LoanDb;integrated security=True;MultipleActiveResultSets=True&quot;"
     providerName="System.Data.EntityClient" />
```

**Common production problems from legacy EDMX projects**
- Merge conflicts in the large XML file when several developers update the model.
- "Update Model from Database" overwrites manual changes. Customizations should go in **partial classes**, never in generated files.
- Stored-procedure function imports and complex types get out of sync after a procedure changes its result set.
- Very large EDMX models (hundreds of tables) are slow in the designer. Splitting into several models is possible but complicates transactions across contexts.
- **EF Core does not support EDMX.** Migration means scaffolding a new code-based model, and EDMX-specific features (function imports, some inheritance mappings, Entity SQL) need replacements.

---

### 88. Explain `DbContext` and `DbSet`.

- **`DbContext`** represents a session with the database. It implements the **Unit of Work** pattern: it tracks changes to loaded entities and writes them in one `SaveChanges` call. It also manages the connection, the model, and transactions.
- **`DbSet<TEntity>`** represents an entity collection (usually a table). It implements `IQueryable<T>`, so LINQ on a `DbSet` is translated to SQL. `Add`, `Remove`, `Find`, and similar methods operate through the change tracker.

```csharp
// ASP.NET Core registration: one context per request (scoped)
builder.Services.AddDbContext<LoanDbContext>(o =>
    o.UseSqlServer(builder.Configuration.GetConnectionString("LoanDb"),
                   sql => sql.EnableRetryOnFailure()));

public class LoanService(LoanDbContext db)
{
    public async Task<LoanSummaryDto?> GetSummaryAsync(int loanId, CancellationToken ct) =>
        await db.LoanEntries
            .Where(l => l.Id == loanId)
            .Select(l => new LoanSummaryDto(l.LoanNumber, l.OutstandingBalance, l.Customer.FullName))
            .SingleOrDefaultAsync(ct);
}
```

**Lifetime rules (frequently asked)**
- Keep it **short-lived**: one per web request or one per unit of work in a background job. A long-lived context accumulates tracked entities, uses more memory, and slows down `DetectChanges`.
- **Not thread-safe**: never run two operations in parallel on the same instance. `Task.WhenAll` over the same context throws `InvalidOperationException: A second operation was started on this context...`.
- EF6 / MVC 5 with Castle Windsor: register the context as `LifestylePerWebRequest()`, not as a singleton.
- **`AddDbContextPool`** (EF Core 2.0+) reuses context instances to reduce allocation cost. The context must not hold per-request state in fields.
- In a singleton or `BackgroundService`, create a scope (`IServiceScopeFactory`) or use `IDbContextFactory<T>`.

---

### 89. What is change tracking?

Change tracking is how EF knows what to write during `SaveChanges`. When an entity is loaded with a tracking query, EF:
1. Stores it in the **identity map**, so one instance exists per primary key per context.
2. Takes a **snapshot of its original property values**.
3. During `SaveChanges` (or explicit `DetectChanges`), compares current values with the snapshot and marks changed properties as `Modified`.
4. Generates SQL only for changed columns and entities.

**Entity states:** `Added`, `Unchanged`, `Modified`, `Deleted`, `Detached`.

```csharp
var loan = await db.LoanEntries.SingleAsync(l => l.Id == id);   // Unchanged, snapshot taken
loan.Status = LoanStatus.Approved;                                // in-memory change only

var entry = db.Entry(loan);
Console.WriteLine(entry.State);                                   // Modified (after DetectChanges)
Console.WriteLine(entry.Property(l => l.Status).IsModified);      // True

await db.SaveChangesAsync();   // UPDATE LoanEntry SET Status = @p0 WHERE Id = @p1 AND RowVersion = @p2
```

**Performance considerations**
- `DetectChanges` cost grows with the number of tracked entities. Tracking 50,000 rows in one context makes every `Add`/`SaveChanges` slow.
- EF6 `Add` triggers `DetectChanges` each time. For large imports, disable `Configuration.AutoDetectChangesEnabled` temporarily or use `AddRange`.
- EF6 also supports **change-tracking proxies** (all properties `virtual`). EF Core supports notification entities (`INotifyPropertyChanged`) and, since EF Core 5, change-tracking proxies. Snapshot tracking is the normal default.
- Use `db.ChangeTracker.Clear()` (EF Core 5+) between batches in long-running jobs.

---

### 90. What is the difference between tracking and `AsNoTracking()`?

| | Tracking query (default) | `AsNoTracking()` |
|---|---|---|
| Snapshot / identity map | Yes | No |
| Can call `SaveChanges` on modified results | Yes | No (must attach first) |
| Memory and CPU | Higher | Lower, faster materialization |
| Duplicate instances for the same key | No (identity resolution) | Possible |
| Typical use | Load, then update | Read-only screens, reports, APIs, exports |

```csharp
// Read-only listing for a loan grid
var loans = await db.LoanEntries
    .AsNoTracking()
    .Where(l => l.BranchId == branchId && l.Status == LoanStatus.Active)
    .OrderBy(l => l.LoanNumber)
    .Select(l => new LoanListItemDto(l.Id, l.LoanNumber, l.OutstandingBalance))
    .ToListAsync(ct);
```

**Interview follow-ups**
- **Projections to DTOs (`Select`) are not tracked anyway**, because only entity instances are tracked. Projecting is often better than `AsNoTracking()` on full entities because it also reduces the selected columns.
- `AsNoTrackingWithIdentityResolution()` (EF Core 5+) avoids duplicate instances in no-tracking queries that include related data.
- A read-heavy context can default to no tracking: `optionsBuilder.UseQueryTrackingBehavior(QueryTrackingBehavior.NoTracking)`.
- A common bug: loading with `AsNoTracking()`, modifying, calling `SaveChanges()`, and nothing is saved, because EF never tracked the entity.

---

### 91. Explain eager loading, lazy loading, and explicit loading.

| Strategy | How | SQL behaviour | When to use |
|---|---|---|---|
| **Eager** | `Include` / `ThenInclude` | Related data in the same query (JOIN) or split queries | You know you need the related data |
| **Lazy** | Navigation accessed → automatic query | One extra query per navigation access | Rarely in web apps; can be convenient in desktop apps |
| **Explicit** | `Entry(x).Collection(...).Load()` | Separate, deliberate query | Conditionally needed data; filtered related data |

```csharp
// Eager
var loan = await db.LoanEntries
    .Include(l => l.Customer)
    .Include(l => l.Collaterals).ThenInclude(c => c.Property)
    .SingleAsync(l => l.Id == id);

// Explicit (load only the last 12 repayments, and only if needed)
var entry = db.Entry(loan);
if (includeSchedule)
    await entry.Collection(l => l.Repayments)
               .Query().OrderByDescending(r => r.PaidDate).Take(12)
               .LoadAsync();
```

**Lazy loading: legacy vs modern**
- **EF6**: enabled by default when navigation properties are `virtual` and proxy creation is on. This is a common cause of hidden N+1 queries in MVC 5 views, and of serialization problems (JSON serializers walking proxies, or `ObjectDisposedException` after the context is disposed).
- **EF Core**: **off by default**. It requires `Microsoft.EntityFrameworkCore.Proxies` with `UseLazyLoadingProxies()` and `virtual` navigations, or `ILazyLoader` injection.

**Recommendation:** in web APIs, prefer **projection** (`Select` into DTOs) or deliberate eager loading. Treat lazy loading as a risk to performance and predictability.

---

### 92. What is the N+1 query problem?

N+1 happens when one query loads N parent rows and then **one additional query runs per parent** to load related data, for a total of N + 1 round trips. With 500 loans, that is 501 queries. Each query is fast alone, but network latency and connection usage add up.

```csharp
// BAD: EF6 lazy loading (or EF Core with lazy-loading proxies)
var loans = db.LoanEntries.Where(l => l.BranchId == 5).ToList();     // 1 query
foreach (var loan in loans)
    total += loan.Repayments.Sum(r => r.Amount);                      // +1 query per loan

// GOOD: let SQL aggregate, one query
var totals = await db.LoanEntries
    .Where(l => l.BranchId == 5)
    .Select(l => new { l.LoanNumber, Paid = l.Repayments.Sum(r => r.Amount) })
    .ToListAsync();
```

**How to detect it in production**
- SQL Profiler / Extended Events / Application Insights dependency tracking show many identical queries that differ only by parameter.
- EF Core logging shows repeated commands. MiniProfiler flags duplicate queries.
- Symptom: a page is fast with 10 rows of test data and slow with 2,000 production rows.

**Fixes:** projection, `Include`, a batched load of the related rows with `WHERE ParentId IN (...)` and an in-memory join, or a stored procedure for complex reporting.

---

### 93. How does `Include()` work?

`Include()` tells EF to load a navigation property as part of the query. EF translates it into SQL that returns parent and related rows, then **fixes up** relationships in memory.

- **Reference navigation** (`Include(l => l.Customer)`) → usually an `INNER JOIN` (required relationship) or a `LEFT JOIN` (optional).
- **Collection navigation** (`Include(l => l.Repayments)`) → `LEFT JOIN`, which repeats parent columns for each child row. EF Core adds an `ORDER BY` on keys so it can group rows into collections.
- `ThenInclude` loads deeper levels.
- **Filtered include** (EF Core 5+): `Include(l => l.Repayments.Where(r => r.PaidDate >= from).OrderBy(r => r.PaidDate))`.

```csharp
var loans = await db.LoanEntries
    .Where(l => l.BranchId == branchId)
    .Include(l => l.Customer)
    .Include(l => l.Repayments.Where(r => r.PaidDate >= fromDate))
    .ToListAsync();
```

**Pitfalls**
- **`Include` is ignored when you project** with `Select` into a DTO. EF builds the joins the projection needs instead.
- EF6 also supports string-based `Include("Customer")`. Prefer the lambda version for compile-time safety (EF6 needs `using System.Data.Entity;`).
- Including large collections for a list screen loads far more data than the screen shows. Project only the required columns instead.

---

### 94. What happens when you use multiple `Include()` statements?

Each collection `Include` adds another `LEFT JOIN`. With **sibling collections**, the row count multiplies, which is called **cartesian explosion**:

> 1 loan × 24 repayments × 3 collaterals × 10 documents = **720 rows** returned for one loan, each repeating all loan and customer columns.

**EF version behaviour**
- **EF6**: multiple collection includes often produce very large SQL, frequently with `UNION ALL` and many columns. It is slow to compile and execute.
- **EF Core 1.x–2.x**: split collection includes into separate queries automatically.
- **EF Core 3.0+**: generates a **single query** by default. EF Core 5+ warns about multiple collection includes and offers **`AsSplitQuery()`**.

```csharp
var loan = await db.LoanEntries
    .Include(l => l.Repayments)
    .Include(l => l.Collaterals).ThenInclude(c => c.Property)
    .Include(l => l.Documents)
    .AsSplitQuery()                       // one SQL query per collection
    .SingleAsync(l => l.Id == id);

// Or globally:
o.UseSqlServer(cs, sql => sql.UseQuerySplittingBehavior(QuerySplittingBehavior.SplitQuery));
```

**Single vs split query trade-offs**
| Single query | Split query |
|---|---|
| One round trip, consistent snapshot | Several round trips |
| Data duplication, cartesian explosion | No duplication |
| Fine for reference navigations / one collection | Better for several large collections |
| | Without a transaction or snapshot isolation, data may change between queries; requires a stable `OrderBy` when using `Skip`/`Take` |

**Senior answer:** for a detail page, use a split query or separate targeted queries. For a list page, **do not include collections at all**. Project aggregates such as counts and sums.

---

### 95. How do you execute stored procedures using Entity Framework?

**EF6 (legacy)**

```csharp
// Query returning rows mapped to a class (property names must match column names)
var rows = context.Database.SqlQuery<OverdueLoanRow>(
    "EXEC dbo.usp_GetOverdueLoans @BranchId, @AsOfDate",
    new SqlParameter("@BranchId", branchId),
    new SqlParameter("@AsOfDate", asOfDate)).ToList();

// Command (INSERT/UPDATE/DELETE)
int affected = context.Database.ExecuteSqlCommand(
    "EXEC dbo.usp_CloseLoan @LoanId", new SqlParameter("@LoanId", loanId));
```

In EDMX projects, procedures are usually added as **Function Imports** that return complex types, and they are called as `context.usp_GetOverdueLoans(branchId, asOfDate)`.

**EF Core**

```csharp
// Entity type results (EF Core 7+: FromSql; earlier: FromSqlInterpolated)
var loans = await db.LoanEntries
    .FromSql($"EXEC dbo.usp_GetLoansForReview {branchId}")
    .AsNoTracking()
    .ToListAsync();   // EF cannot compose further SQL over EXEC, so no Where/Include translated after this

// Arbitrary result type (EF Core 8+: unmapped types)
var overdue = await db.Database
    .SqlQuery<OverdueLoanRow>($"EXEC dbo.usp_GetOverdueLoans {branchId}, {asOfDate}")
    .ToListAsync();

// Command with OUTPUT parameter
var newId = new SqlParameter("@NewRepaymentId", SqlDbType.Int) { Direction = ParameterDirection.Output };
await db.Database.ExecuteSqlRawAsync(
    "EXEC dbo.usp_PostRepayment @LoanId, @Amount, @NewRepaymentId OUTPUT",
    new SqlParameter("@LoanId", loanId),
    new SqlParameter("@Amount", SqlDbType.Decimal) { Precision = 18, Scale = 2, Value = amount },
    newId);
int repaymentId = (int)newId.Value;
```

**Security and correctness**
- `FromSql` / `FromSqlInterpolated` / `ExecuteSqlInterpolated` convert interpolation holes into **parameters**, so they are safe.
- `FromSqlRaw` with string concatenation (`"... WHERE Name = '" + name + "'"`) is **SQL injection**. Use parameters.
- Set explicit `SqlDbType`, length, and precision on parameters. This avoids implicit conversions and plan-cache pollution from varying `nvarchar` lengths.
- Stored procedures that modify data run in whatever transaction is current. Use `db.Database.BeginTransaction()` if a procedure call and `SaveChanges` must be atomic.

---

### 96. What is the difference between `SaveChanges()` and `SaveChangesAsync()`?

Both detect changes, open a transaction (if none exists), send the `INSERT`/`UPDATE`/`DELETE` commands, and commit.

- `SaveChanges()` **blocks the calling thread** while waiting for the database.
- `SaveChangesAsync()` **releases the thread** during database I/O, which improves **scalability** (more concurrent requests per server). It does **not** make the database work faster.

```csharp
[HttpPost("{id}/approve")]
public async Task<IActionResult> Approve(int id, CancellationToken ct)
{
    var loan = await db.LoanEntries.FindAsync(new object[] { id }, ct);
    if (loan is null) return NotFound();
    loan.Status = LoanStatus.Approved;
    await db.SaveChangesAsync(ct);
    return NoContent();
}
```

**Common mistakes**
- Calling `.Result` or `.Wait()` on `SaveChangesAsync()` in classic ASP.NET MVC 5 can **deadlock** because of the synchronization context. In ASP.NET Core it wastes threads and can cause thread-pool starvation.
- Running multiple `SaveChangesAsync`/query calls in parallel on the **same** context. Async is not concurrency.
- Mixing sync and async inconsistently. Use async end to end in web request paths.
- Pass the request's `CancellationToken`, but consider whether a financial write should be cancelled mid-way. The surrounding transaction ensures atomicity either way.
- Desktop or console batch apps get little benefit from async. Web servers get the most.

---

### 97. How do you handle database transactions in Entity Framework?

**1. Implicit transaction:** a single `SaveChanges()` call is already atomic. All tracked changes commit together or roll back together. For most use cases, design so that **one `SaveChanges` call = one business operation**.

**2. Explicit transaction:** needed when several `SaveChanges` calls, raw SQL, or stored procedures must be atomic.

```csharp
await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
try
{
    loan.OutstandingBalance -= amount;
    db.Repayments.Add(new Repayment { LoanEntryId = loan.Id, Amount = amount, PaidDate = today });
    await db.SaveChangesAsync(ct);

    await db.Database.ExecuteSqlInterpolatedAsync(
        $"EXEC dbo.usp_RecalculateSchedule {loan.Id}", ct);

    await tx.CommitAsync(ct);
}
catch
{
    await tx.RollbackAsync(ct);    // optional; disposing an uncommitted transaction also rolls back
    throw;
}
```

**3. With retry (`EnableRetryOnFailure`):** a user-initiated transaction is not allowed with a retrying execution strategy unless the whole unit is wrapped in the strategy, because a retry must replay the full transaction.

```csharp
var strategy = db.Database.CreateExecutionStrategy();
await strategy.ExecuteAsync(async () =>
{
    await using var tx = await db.Database.BeginTransactionAsync();
    // ... work + SaveChangesAsync ...
    await tx.CommitAsync();
});
```

**4. `TransactionScope`**: supported by EF6 and EF Core (on .NET Core / .NET 5+, distributed transactions are supported only on Windows starting with .NET 7). For async code use `new TransactionScope(TransactionScopeAsyncFlowOption.Enabled)`. Avoid escalation to MSDTC by keeping a single connection.

**EF6 equivalents:** `context.Database.BeginTransaction()` (EF6+) and `context.Database.UseTransaction(existingSqlTransaction)` when sharing an ADO.NET transaction.

**Senior points**
- Keep transactions **short**. Never wait for user input, HTTP calls, or emails inside a transaction, because that holds locks and causes blocking.
- A transaction covers only one database. For a loan disbursement that must also call a core-banking API, use the **outbox pattern**: save the business change and the outgoing message in the same local transaction, then publish asynchronously.

---

### 98. What is optimistic concurrency?

Optimistic concurrency assumes conflicts are rare, so it does **not lock** rows while a user edits. Instead, at update time it checks whether the row changed since it was read. If it did, the update affects 0 rows and EF raises a concurrency exception.

SQL Server's `rowversion` column changes automatically on every update:

```sql
ALTER TABLE dbo.LoanEntry ADD RowVersion rowversion NOT NULL;
```

```csharp
// EF Core Fluent API (EF6/EF Core annotation equivalent: [Timestamp])
modelBuilder.Entity<LoanEntry>().Property(l => l.RowVersion).IsRowVersion();

// Or a specific column as a concurrency token
modelBuilder.Entity<LoanEntry>().Property(l => l.OutstandingBalance).IsConcurrencyToken();
```

Generated SQL:
```sql
UPDATE LoanEntry SET Status = @p0
WHERE Id = @p1 AND RowVersion = @p2;   -- 0 rows affected => DbUpdateConcurrencyException
```

**Optimistic vs pessimistic**
| Optimistic | Pessimistic |
|---|---|
| No locks while reading or editing | Locks rows (`UPDLOCK`, `HOLDLOCK`, `SELECT ... WITH (UPDLOCK)`) |
| Scales well, good for web UIs | Can cause blocking and deadlocks |
| Conflict detected at save | Conflict prevented up front |
| Best when conflicts are rare (two officers editing one loan) | Best for short, high-contention operations (allocating the next sequence number, decrementing a balance) |

**Web scenario:** the `RowVersion` must make the full round trip. Send it to the browser (hidden field or API DTO as Base64) and set it as the **original value** when updating, otherwise EF compares against the freshly loaded value and never detects the conflict.

---

### 99. How do you handle concurrency conflicts in EF?

Catch `DbUpdateConcurrencyException` and choose a resolution strategy:

| Strategy | Meaning | Use when |
|---|---|---|
| **Database wins** | Discard the user's changes, reload | Approval status changed by someone else |
| **Client wins** | Overwrite with the user's values | Low-risk fields only; rarely appropriate in finance |
| **Merge / ask the user** | Show current values, let the user decide | Edit forms, loan amendment screens |
| **Retry the operation** | Re-read and re-apply the business rule | Automated processes (balance recalculation) |

```csharp
public async Task<IActionResult> Update(int id, LoanEditDto dto)
{
    var loan = await db.LoanEntries.SingleAsync(l => l.Id == id);
    db.Entry(loan).Property(l => l.RowVersion).OriginalValue = dto.RowVersion; // value the user saw
    loan.PrincipalAmount = dto.PrincipalAmount;
    loan.Status = dto.Status;

    try
    {
        await db.SaveChangesAsync();
        return NoContent();
    }
    catch (DbUpdateConcurrencyException ex)
    {
        var entry = ex.Entries.Single();
        var dbValues = await entry.GetDatabaseValuesAsync();
        if (dbValues is null) return NotFound("Loan was deleted by another user.");

        var current = (LoanEntry)dbValues.ToObject();
        return Conflict(new                       // HTTP 409
        {
            message = "The loan was modified by another user. Review the latest values.",
            current.PrincipalAmount, current.Status, current.RowVersion
        });
    }
}
```

**Client-wins retry pattern (use with care):**
```csharp
entry.OriginalValues.SetValues(dbValues);   // refresh the token, keep current values
await db.SaveChangesAsync();                // overwrites the other user's change
```

**Interview points**
- In EF6 the exception is `System.Data.Entity.Infrastructure.DbUpdateConcurrencyException`. The resolution is the same: `entry.Reload()` for database wins, or `entry.OriginalValues.SetValues(entry.GetDatabaseValues())` for client wins.
- For APIs, map the conflict to **409 Conflict**, or use HTTP `ETag` / `If-Match` headers carrying the rowversion (412 Precondition Failed on mismatch).
- Concurrency tokens do not replace **domain rules**. A repayment must still validate the current balance inside the same transaction.

---

### 100. What is the difference between EF6 and EF Core?

| Area | EF6 | EF Core |
|---|---|---|
| Platform | .NET Framework (EF 6.3+/6.4 also runs on .NET Core, but has no new features) | .NET (Core) 6/8+, actively developed |
| Model | EDMX (DB-first/model-first) or Code First | Code-based only; scaffolding for DB-first; **no EDMX** |
| Lazy loading | On by default with `virtual` + proxies | Off by default; opt-in proxies |
| Batching | One round trip per INSERT/UPDATE | Batches statements in `SaveChanges` |
| Query translation | Often verbose SQL; throws `NotSupportedException` for untranslatable LINQ | Modern pipeline; EF Core 1.x–2.x silently evaluated some parts on the client, EF Core 3+ throws instead (only the final projection may run on the client) |
| Bulk set-based update/delete | Not built in | `ExecuteUpdate` / `ExecuteDelete` (EF Core 7+) |
| Split queries, filtered `Include` | No | Yes (EF Core 5+) |
| Global query filters | No (third-party) | Yes (soft delete, multi-tenancy) |
| Shadow properties, owned types, value converters | No | Yes |
| Temporal tables, JSON columns | No | Temporal (6+), JSON columns (7+) |
| Compiled models, DbContext pooling | No | Yes |
| Providers | SQL Server, a few others | Many: SQL Server, PostgreSQL, SQLite, Cosmos, in-memory (testing) |
| Entity SQL, `ObjectContext`, some complex inheritance mappings | Yes | No |

**Migration considerations from an EF6/EDMX loan system**
1. Scaffold an EF Core model from the existing database, then compare carefully (keys, relationships, column types, computed columns).
2. Replace function imports with `FromSql` / `SqlQuery<T>` calls.
3. Remove reliance on lazy loading. Find N+1 patterns hidden by EF6 proxies.
4. Re-test every query. Translation differs, and some LINQ that worked in EF6 throws in EF Core, or produces different SQL.
5. Validate decimal precision (`HasPrecision(18,2)`), `datetime` vs `datetime2`, and string Unicode settings to avoid silent truncation or implicit conversions.
6. EF6 and EF Core can coexist in the same application during an incremental migration (different namespaces), but avoid sharing one transaction across both unless you share the connection deliberately.

---

### 101. When would you use raw SQL instead of LINQ?

Use LINQ by default: it is type-safe, refactor-friendly, and parameterized. Choose raw SQL or stored procedures when:

- The query uses SQL Server features EF does not translate well: `MERGE`, `PIVOT`, recursive CTEs, complex window functions (`LAG`, running totals with frames), query hints (`OPTION (RECOMPILE)`), table hints, `STRING_AGG` with ordering, full-text search predicates.
- **Reporting queries** with many joins and aggregations where the generated SQL is hard to tune. A hand-written query with a reviewed execution plan is clearer.
- **Set-based bulk operations** (when EF Core 7+ `ExecuteUpdate`/`ExecuteDelete` is insufficient or you are on EF6).
- **Table-valued parameters (TVPs)** to pass thousands of IDs efficiently.
- Business logic that must stay in an **existing stored procedure** (common in legacy banking databases with DBA-owned procedures).
- Performance-critical hot paths after measurement. Dapper is also a valid option for read models.

```csharp
// Running balance per loan: window function in raw SQL, mapped to a DTO (EF Core 8+)
var statement = await db.Database.SqlQuery<StatementLine>($"""
    SELECT r.PaidDate, r.Amount,
           SUM(r.Amount) OVER (PARTITION BY r.LoanEntryId ORDER BY r.PaidDate, r.Id
                               ROWS UNBOUNDED PRECEDING) AS CumulativePaid
    FROM dbo.Repayment r
    WHERE r.LoanEntryId = {loanId}
    """).ToListAsync();
```

**Trade-offs:** raw SQL loses compile-time checking, can break silently when columns are renamed, and ties the code to SQL Server. Keep it parameterized, centralized (query classes or repositories), and covered by **integration tests against a real SQL Server**, for example with Testcontainers or a test database.

---

### 102. How do you identify whether an EF query is generating inefficient SQL?

**Step 1: see the SQL**

```csharp
// EF Core 5+: SQL for a specific query, without executing it
var query = db.LoanEntries.Where(l => l.BranchId == 5).Select(l => new { l.Id, l.LoanNumber });
Console.WriteLine(query.ToQueryString());

// EF Core: log SQL with timings (development)
o.UseSqlServer(cs)
 .LogTo(Console.WriteLine, new[] { DbLoggerCategory.Database.Command.Name }, LogLevel.Information)
 .EnableSensitiveDataLogging();   // shows parameter values: NEVER in production

// EF6
context.Database.Log = s => Debug.WriteLine(s);
```

In ASP.NET Core, setting `"Microsoft.EntityFrameworkCore.Database.Command": "Information"` in logging configuration logs commands with execution time. Use a higher threshold in production, or log only slow queries with an interceptor.

**Step 2: check the database side**
- **Actual execution plan** in SSMS for the captured SQL (with the same parameter types).
- `SET STATISTICS IO, TIME ON` to see logical reads.
- **Query Store**, Extended Events, or the DMVs (`sys.dm_exec_query_stats`) to find the top queries by CPU, duration, and reads in production.
- Application Insights / OpenTelemetry dependency telemetry, or MiniProfiler, to count queries per request.

**Red flags in EF-generated SQL**
| Red flag | Cause | Fix |
|---|---|---|
| Many similar queries per request | N+1 / lazy loading | Projection, `Include`, batching |
| `SELECT` of every column for a grid | Loading entities instead of projecting | `Select` into a DTO |
| Huge row counts with repeated data | Multiple collection `Include` | `AsSplitQuery`, separate queries |
| `CONVERT_IMPLICIT` in the plan, index scan | `nvarchar` parameter vs `varchar` column | `IsUnicode(false)` / `HasColumnType("varchar(30)")` |
| `WHERE` missing, filtering in memory | `AsEnumerable()`/`ToList()` too early, or EF6 client logic | Keep it `IQueryable` until the end |
| `LIKE '%x%'`, functions on columns | `Contains`, `.Date`, `ToUpper()` in predicates | SARGable range predicates, computed columns, full-text |
| Large `IN (...)` lists with varying parameter counts | `ids.Contains(x.Id)` | EF Core 8 uses `OPENJSON`; otherwise TVP or temp table |

**Practical scenario:** a loan search screen took 8 seconds. The log showed `WHERE [l].[LoanNumber] = @p0` with `@p0 nvarchar(4000)` against a `varchar(30)` column. The implicit conversion caused an index scan of 3 million rows. Mapping the column as non-Unicode turned it into an index seek in milliseconds.

---

### 103. What is the difference between `Attach()`, `Add()`, and `Entry().State`?

| Method | Resulting state | SQL on `SaveChanges` | Typical use |
|---|---|---|---|
| `Add(entity)` | `Added` (whole reachable graph) | `INSERT` | New records |
| `Attach(entity)` | `Unchanged` | Nothing, until properties are modified | Entity exists in DB; you will modify specific properties |
| `Update(entity)` (EF Core) | `Modified` (all properties) | `UPDATE` of **all** columns | Disconnected full update |
| `Entry(entity).State = EntityState.Modified` | `Modified` for this entity only (not the graph) | `UPDATE` all columns | EF6-style disconnected update |
| `Remove(entity)` | `Deleted` | `DELETE` | Delete |

```csharp
// Disconnected partial update: change only Status, without loading the row first
var loan = new LoanEntry { Id = dto.Id, RowVersion = dto.RowVersion };
db.LoanEntries.Attach(loan);                  // Unchanged
loan.Status = LoanStatus.Closed;              // snapshot comparison => only Status is Modified
await db.SaveChangesAsync();                  // UPDATE LoanEntry SET Status=@p0 WHERE Id=@p1 AND RowVersion=@p2

// Equivalent explicit property marking
db.Entry(loan).Property(l => l.Status).IsModified = true;
```

**Pitfalls**
- `Entry(x).State = Modified` on a DTO-mapped entity updates **every column**. Properties not sent by the client become default values (nulls or zeros), which can overwrite good data. In financial screens, prefer **load-then-modify** or explicit property marking.
- **EF Core graph behaviour:** `Attach` and `Update` mark entities with an **unset generated key** (`Id = 0`) as `Added`. EF6 `Attach` marks all entities `Unchanged`.
- Attaching an entity whose key is already tracked throws `InvalidOperationException ... another instance with the same key value is already being tracked`. Common causes are a long-lived context or loading and then attaching a DTO copy.
- For simple bulk-style updates, EF Core 7+ `ExecuteUpdateAsync` avoids change tracking entirely (see Q104).

---

### 104. How would you handle bulk inserts or updates efficiently?

The cost of one row per round trip is the problem. Options, roughly from simplest to most powerful:

**1. EF Core batching (default):** `AddRange` + one `SaveChanges` sends batched commands (SQL Server batches of up to about 42 statements by default; tunable with `MaxBatchSize`). This is fine for thousands of rows. EF6 has **no batching** and sends one `INSERT` per row.

**2. Chunking + clearing the tracker** for large imports:
```csharp
foreach (var chunk in rows.Chunk(2_000))                 // .NET 6+
{
    db.Repayments.AddRange(chunk.Select(Map));
    await db.SaveChangesAsync();
    db.ChangeTracker.Clear();                             // EF Core 5+; EF6: new context per chunk
}
// EF6: context.Configuration.AutoDetectChangesEnabled = false; context.Configuration.ValidateOnSaveEnabled = false;
```

**3. Set-based updates/deletes without loading entities (EF Core 7+):**
```csharp
await db.LoanEntries
    .Where(l => l.Status == LoanStatus.Active && l.MaturityDate < today)
    .ExecuteUpdateAsync(s => s
        .SetProperty(l => l.Status, LoanStatus.Overdue)
        .SetProperty(l => l.UpdatedDate, DateTime.UtcNow));

await db.AuditLogs.Where(a => a.CreatedDate < cutoff).ExecuteDeleteAsync();
```
These bypass the change tracker, `SaveChanges` interceptors, and concurrency tokens, so audit logic implemented in `SaveChanges` will **not** run.

**4. `SqlBulkCopy` into a staging table + set-based `MERGE`/`UPDATE`** for imports of hundreds of thousands to millions of rows (for example, a nightly property revaluation file):
```csharp
using var bulk = new SqlBulkCopy(connection, SqlBulkCopyOptions.Default, transaction)
{
    DestinationTableName = "staging.PropertyValuationImport",
    BatchSize = 10_000,
    BulkCopyTimeout = 300
};
bulk.ColumnMappings.Add("PropertyId", "PropertyId");
bulk.ColumnMappings.Add("ValuationDate", "ValuationDate");
bulk.ColumnMappings.Add("MarketValue", "MarketValue");
await bulk.WriteToServerAsync(dataTable);
```
```sql
INSERT INTO dbo.PropertyBalanceDetail (PropertyId, ValuationDate, MarketValue, DistressValue)
SELECT s.PropertyId, s.ValuationDate, s.MarketValue, s.DistressValue
FROM staging.PropertyValuationImport s
WHERE NOT EXISTS (SELECT 1 FROM dbo.PropertyBalanceDetail d
                  WHERE d.PropertyId = s.PropertyId AND d.ValuationDate = s.ValuationDate);
```

**5. Table-valued parameters** passed to a stored procedure for medium batches with business logic.

**6. Third-party libraries** (EFCore.BulkExtensions, Z.EntityFramework.Extensions): convenient, but check licensing, version compatibility, and whether they bypass your auditing.

**Production considerations**
- Large single transactions grow the transaction log and hold locks. SQL Server may escalate to a **table lock** after about 5,000 locks on one object, blocking online users. Batch the work (for example `UPDATE TOP (5000) ... WHILE @@ROWCOUNT > 0`) and run it off-peak.
- Make imports **idempotent and restartable**: a staging table, a batch ID, and "already processed" checks.
- Validate and log rejected rows rather than failing the whole file on one bad record.

---

## 7. Advanced SQL Server

### 105. Explain clustered and non-clustered indexes.

Both are **B+ tree** structures. They differ in what the leaf level contains.

| | Clustered index | Non-clustered index |
|---|---|---|
| Leaf level | **The actual data rows**, ordered by the clustering key | Index key columns + **row locator** (+ `INCLUDE` columns) |
| Count per table | One (the table *is* the clustered index) | Many (up to 999) |
| Row locator | n/a | Clustering key (if the table is clustered) or RID (if the table is a heap) |
| Best for | Range scans on the key, primary access path | Selective lookups on other columns |

```sql
-- Clustered on the surrogate key (created by the PRIMARY KEY by default)
CREATE TABLE dbo.LoanEntry
(
    Id            int IDENTITY(1,1) NOT NULL CONSTRAINT PK_LoanEntry PRIMARY KEY CLUSTERED,
    LoanNumber    varchar(30)   NOT NULL,
    BranchId      int           NOT NULL,
    CustomerId    int           NOT NULL,
    Status        tinyint       NOT NULL,
    OutstandingBalance decimal(18,2) NOT NULL,
    CreatedDate   datetime2(0)  NOT NULL
);

-- Non-clustered for searches by customer
CREATE NONCLUSTERED INDEX IX_LoanEntry_CustomerId ON dbo.LoanEntry (CustomerId);
```

**How a lookup works:** a query `WHERE CustomerId = 42` seeks `IX_LoanEntry_CustomerId`, finds the matching clustering keys (`Id`), then performs a **Key Lookup** into the clustered index for every other column it needs. Many lookups (thousands of rows) can make the optimizer prefer a full scan instead.

**Choosing a clustering key:** narrow, unique, static (never updated), and ever-increasing (`int`/`bigint IDENTITY`, `SEQUENCE`). A random `uniqueidentifier` (`NEWID()`) as the clustered key causes page splits, fragmentation, and a wide key copied into every non-clustered index. If GUIDs are required, use `NEWSEQUENTIALID()` or keep a separate `int` clustered key.

**Interview points**
- `PRIMARY KEY` ≠ clustered index. The primary key is a logical constraint and is clustered **by default** only.
- Every non-clustered index adds cost to `INSERT`/`UPDATE`/`DELETE` and uses storage. Index based on real query patterns, not every column.
- SQL Server does **not** automatically index foreign key columns (see Q119).

---

### 106. What is a covering index?

A covering index contains **every column a query needs** (filter, join, order, and select columns), so SQL Server answers the query from the index alone **without key lookups** into the clustered index.

```sql
-- Frequent query on the branch dashboard
SELECT LoanNumber, OutstandingBalance, Status
FROM dbo.LoanEntry
WHERE BranchId = @BranchId AND Status = 1
ORDER BY LoanNumber;

-- Covering index: key columns for seek/order, INCLUDE for returned columns
CREATE NONCLUSTERED INDEX IX_LoanEntry_Branch_Status_LoanNumber
ON dbo.LoanEntry (BranchId, Status, LoanNumber)
INCLUDE (OutstandingBalance);
```

**Key columns vs `INCLUDE` columns**
- **Key columns** are sorted and used for seeks, range filtering, and ordering, at every level of the B-tree.
- **`INCLUDE` columns** are stored only at the leaf level. They are used to return data, keep the index key small, and are not limited by the 900/1700-byte key size limit.

**Trade-offs:** covering indexes speed reads, but each one is a copy of data that must be maintained on every write. Avoid "include everything" indexes and near-duplicate indexes. Review `sys.dm_db_index_usage_stats` to find unused indexes. Treat **missing index suggestions** in plans as hints, not instructions: they ignore existing indexes and column-order subtleties.

---

### 107. What is an index seek versus an index scan?

- **Index Seek**: navigates the B-tree directly to matching key values or a key range. Cost is proportional to the rows returned. Ideal for selective predicates.
- **Index Scan / Clustered Index Scan**: reads the whole index (or a large portion of it) from start to end. Cost is proportional to the table size.

A **scan is not always bad**. Reading 60% of a small table, or an aggregate over most rows, is cheaper as a scan. A seek is not always good either: a "seek" with a residual predicate that reads 2 million rows is still expensive. Look at **actual rows read** vs **rows returned** in the actual plan.

**Non-SARGable predicates that prevent seeks** (SARG = Search ARGument):

```sql
-- BAD: function on the column => scan
WHERE YEAR(CreatedDate) = 2026
WHERE CONVERT(varchar(10), CreatedDate, 120) = '2026-12-07'
WHERE LoanNumber LIKE '%4521'                 -- leading wildcard
WHERE ISNULL(BranchId, 0) = @BranchId
WHERE LoanNumber = N'LN-4521'                 -- nvarchar literal vs varchar column (implicit conversion)

-- GOOD: SARGable equivalents
WHERE CreatedDate >= '2026-01-01' AND CreatedDate < '2027-01-01'
WHERE CreatedDate >= '2026-12-07' AND CreatedDate < '2026-12-08'
WHERE LoanNumber LIKE 'LN-45%'                -- trailing wildcard can seek
WHERE BranchId = @BranchId
WHERE LoanNumber = 'LN-4521'
```

**EF link:** `l.CreatedDate.Date == today` or `l.Name.ToUpper() == x` in LINQ can produce non-SARGable SQL. Write range predicates instead.

---

### 108. What is a composite index? How does column order matter?

A composite index has **multiple key columns**. Rows are sorted by the first column, then by the second within each first-column value, and so on, like a phone book sorted by last name, then first name.

```sql
CREATE INDEX IX_Repayment_Loan_PaidDate ON dbo.Repayment (LoanEntryId, PaidDate) INCLUDE (Amount);
```

| Query predicate | Can seek? |
|---|---|
| `WHERE LoanEntryId = @Id` | Yes (leading column) |
| `WHERE LoanEntryId = @Id AND PaidDate >= @From` | Yes, on both columns |
| `WHERE LoanEntryId = @Id ORDER BY PaidDate` | Yes, and no sort needed |
| `WHERE PaidDate >= @From` | **No**: the leading column is not specified, so it scans (or skips the index) |

**Ordering rules of thumb**
1. **Equality columns first, then range/inequality columns.** `(BranchId, Status, CreatedDate)` supports `BranchId = @b AND Status = 1 AND CreatedDate >= @d`. A range on an earlier column stops the later columns from being used for seeking.
2. Put columns that match **`ORDER BY` / `GROUP BY`** after the equality columns to avoid sort operators.
3. Choose the order that serves the **most important queries**. Selectivity matters, but query patterns matter more. "Most selective column first" is an oversimplified rule.
4. Avoid overlapping indexes: `(BranchId)` is redundant if `(BranchId, Status)` exists, unless it is much narrower and heavily used.

---

### 109. What is a SQL execution plan?

An execution plan is the **set of physical operations the query optimizer chose** to run a query: which indexes to access, the join algorithms, the join order, sorts, parallelism, and memory grants. SQL Server's **cost-based optimizer** builds the plan using **statistics** (data distribution histograms) to estimate row counts (cardinality).

- **Estimated plan**: produced without running the query (`Ctrl+L`).
- **Actual plan**: includes runtime information such as actual rows, executions, and warnings (`Ctrl+M`, then execute).
- Plans are **cached** and reused for the same query text and parameterization. See Q124 for why that can be a problem.

**Key operators to recognize**
| Operator | What to check |
|---|---|
| Index Seek / Scan, Clustered Index Scan, Table Scan (heap) | Is a scan expected? Rows read vs returned |
| Key Lookup / RID Lookup | Many executions → covering index candidate |
| Nested Loops / Hash Match / Merge Join | Nested loops with a huge outer input = bad estimate |
| Sort, Hash Match (aggregate) | Memory grant; **spills to tempdb** (warning icon) |
| Parallelism | High CXPACKET/CXCONSUMER waits, skew |
| Warnings | Implicit conversion, missing statistics, spills, missing index |

**Most important diagnostic:** compare **estimated vs actual rows**. A large mismatch (estimate 1, actual 400,000) means bad cardinality estimation. Common causes are stale statistics, parameter sniffing, table variables, non-SARGable predicates, or complex expressions. Fixing the estimate usually fixes the plan.

```sql
SET STATISTICS IO, TIME ON;   -- logical reads per table and CPU/elapsed time in the Messages tab
EXEC dbo.usp_GetOverdueLoans @BranchId = 12, @AsOfDate = '2026-12-07';
```

**Tools:** SSMS, Azure Data Studio, **Query Store** (plan history and regressions, plan forcing), and plans from cache via `sys.dm_exec_query_plan`.

---

### 110. How would you investigate a query taking 20 seconds to execute?

Use a structured approach and **measure before changing anything**.

**1. Clarify the symptom**
- Is it **always** slow, or only sometimes / for certain parameters? "Sometimes" suggests **blocking** or **parameter sniffing**.
- Did it become slow suddenly (after a deployment, data growth, or statistics change) or gradually?
- Is it slow in SSMS too, or only from the application? Different `SET` options such as `ARITHABORT` give a different cached plan. Also check parameter types.

**2. Is it waiting or working?** Check while it runs:
```sql
SELECT r.session_id, r.blocking_session_id, r.status, r.wait_type, r.wait_time,
       r.cpu_time, r.logical_reads, r.total_elapsed_time, t.text AS sql_text, p.query_plan
FROM sys.dm_exec_requests r
CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) t
OUTER APPLY sys.dm_exec_query_plan(r.plan_handle) p
WHERE r.session_id <> @@SPID AND r.session_id > 50;
```
- `blocking_session_id` ≠ 0 / `LCK_M_*` waits → **blocking**. Find the head blocker (often an open transaction or a long batch job).
- `PAGEIOLATCH_*` → reading from disk (large scans, memory pressure).
- `CXPACKET`/`CXCONSUMER` → parallel query, often a large scan.
- `ASYNC_NETWORK_IO` → the **client** is slow consuming rows (for example, the application loads 500,000 rows).
- High CPU and reads with no waits → an inefficient plan.

**3. Analyze the plan and I/O:** capture the **actual execution plan** with `SET STATISTICS IO, TIME ON`. Find the operator with the highest cost or rows read, compare estimated vs actual rows, and look for scans, key lookups, spills, and implicit conversions.

**4. Check history:** Query Store → "Regressed Queries" / "Top Resource Consuming Queries". Did the plan change? If so, compare the old and new plans, and consider forcing the good plan while fixing the root cause.

**5. Fix the root cause (typical fixes)**
- Add or adjust an index (covering, composite order), and remove non-SARGable predicates.
- Update statistics (`UPDATE STATISTICS dbo.LoanEntry WITH FULLSCAN` for skewed tables).
- Rewrite: replace scalar UDFs, cursors, row-by-row logic, `OR`-heavy catch-all predicates, and `SELECT *`; split complex queries using temp tables.
- Address parameter sniffing (Q124) and blocking (shorter transactions, indexing, RCSI).
- Application side: return fewer rows (pagination), avoid N+1.

**6. Verify and prevent:** compare before/after logical reads and duration, test with production-like data volumes, and add monitoring/alerts on duration.

**Interview tip:** describe this as a story. For example: "A month-end loan aging report took about 20 seconds. The actual plan showed a clustered index scan with 4 million reads because of `WHERE CONVERT(date, DueDate) <= @AsOfDate`. Rewriting it as a range predicate and adding a composite index on `(BranchId, DueDate) INCLUDE (...)` reduced it to under a second." Only use metrics you can substantiate from your own experience.

---

### 111. Explain `INNER JOIN`, `LEFT JOIN`, `CROSS JOIN`, and `FULL OUTER JOIN`.

| Join | Returns |
|---|---|
| `INNER JOIN` | Only rows with matches in both tables |
| `LEFT (OUTER) JOIN` | All left rows + matching right rows; `NULL`s where there is no match |
| `RIGHT (OUTER) JOIN` | Mirror of LEFT (usually rewritten as a LEFT JOIN for readability) |
| `FULL OUTER JOIN` | All rows from both sides; `NULL`s on whichever side has no match |
| `CROSS JOIN` | Cartesian product: every left row × every right row |

```sql
-- INNER: active loans with their customer
SELECT l.LoanNumber, c.FullName
FROM dbo.LoanEntry l
INNER JOIN dbo.Customer c ON c.Id = l.CustomerId
WHERE l.Status = 1;

-- LEFT: loans with total repayments, including loans that have no repayment yet
SELECT l.LoanNumber, COALESCE(SUM(r.Amount), 0) AS TotalPaid
FROM dbo.LoanEntry l
LEFT JOIN dbo.Repayment r ON r.LoanEntryId = l.Id AND r.IsReversed = 0   -- filter in ON, not WHERE
GROUP BY l.LoanNumber;

-- LEFT anti-join: loans without any collateral
SELECT l.LoanNumber
FROM dbo.LoanEntry l
LEFT JOIN dbo.LoanCollateral lc ON lc.LoanEntryId = l.Id
WHERE lc.LoanEntryId IS NULL;        -- NOT EXISTS is equivalent and often clearer

-- FULL OUTER: reconcile loan system balances with core banking extract
SELECT COALESCE(a.LoanNumber, b.LoanNumber) AS LoanNumber,
       a.OutstandingBalance AS LoanSystem, b.Balance AS CoreBanking
FROM dbo.LoanEntry a
FULL OUTER JOIN staging.CoreBankingBalance b ON b.LoanNumber = a.LoanNumber
WHERE a.LoanNumber IS NULL OR b.LoanNumber IS NULL OR a.OutstandingBalance <> b.Balance;

-- CROSS: one row per loan per month for a portfolio report skeleton
SELECT l.Id, m.MonthStart
FROM dbo.LoanEntry l
CROSS JOIN dbo.ReportMonth m;
```

**Common mistakes**
- Putting a right-table filter in `WHERE` after a `LEFT JOIN` (`WHERE r.IsReversed = 0`) silently turns it into an inner join, because rows with `NULL` are removed. Put such filters in the `ON` clause.
- Joining two one-to-many children (repayments and collaterals) then using `SUM` **double counts** amounts. Aggregate each child in a subquery or `APPLY` first.
- Accidental cross joins from a missing join condition multiply rows.

---

### 112. What is the difference between CTEs, temporary tables, and table variables?

| | CTE (`WITH`) | Temp table (`#Temp`) | Table variable (`@T`) |
|---|---|---|---|
| Materialized? | **No**, it is an inline named query expanded into the statement | Yes, in tempdb | Yes, in tempdb |
| Scope | Single statement | Session / procedure (and nested procs) | Batch / procedure |
| Statistics | Uses base table stats | **Yes**, column statistics | No column statistics; row count estimate improved by SQL Server 2019 deferred compilation |
| Indexes | n/a | Any (clustered, non-clustered) after creation | Inline PK/UNIQUE/INDEX in declaration |
| Transaction rollback | n/a | Rolled back | **Not** affected by rollback |
| Recompilation | n/a | Can cause recompiles | Fewer recompiles |
| Best for | Readability, recursion, single-use derived sets | Large intermediate results, multi-step processing | Small row sets (< ~100s of rows), TVPs |

```sql
-- CTE: readable and recursive (branch hierarchy)
WITH BranchTree AS
(
    SELECT Id, ParentBranchId, Name, 0 AS Level FROM dbo.Branch WHERE Id = @RegionId
    UNION ALL
    SELECT b.Id, b.ParentBranchId, b.Name, t.Level + 1
    FROM dbo.Branch b JOIN BranchTree t ON b.ParentBranchId = t.Id
)
SELECT * FROM BranchTree OPTION (MAXRECURSION 100);

-- Temp table: materialize a large intermediate set, then index it
SELECT l.Id, l.BranchId, l.OutstandingBalance
INTO #OverdueLoans
FROM dbo.LoanEntry l
WHERE l.Status = 1 AND EXISTS (SELECT 1 FROM dbo.Installment i
                               WHERE i.LoanEntryId = l.Id AND i.DueDate < @AsOfDate AND i.IsPaid = 0);
CREATE CLUSTERED INDEX CX_OverdueLoans ON #OverdueLoans (Id);
```

**Practical guidance**
- A CTE referenced **twice** in the same query is usually evaluated twice. It does not cache results.
- If a complex query with several CTEs gets a bad plan, **splitting it into temp-table steps** often helps, because the optimizer gets real statistics for each step.
- Table variables survive a `ROLLBACK`, which is useful for capturing error or log rows inside a failed transaction.

---

### 113. What are window functions?

Window functions calculate values **across a set of rows related to the current row** without collapsing rows the way `GROUP BY` does. Syntax: `function() OVER (PARTITION BY ... ORDER BY ... [ROWS/RANGE frame])`.

**Categories**
- **Ranking:** `ROW_NUMBER`, `RANK`, `DENSE_RANK`, `NTILE`
- **Aggregate:** `SUM`, `AVG`, `COUNT`, `MIN`, `MAX` with `OVER`
- **Offset:** `LAG`, `LEAD`, `FIRST_VALUE`, `LAST_VALUE`

```sql
SELECT r.LoanEntryId, r.PaidDate, r.Amount,
       -- running total paid per loan
       SUM(r.Amount) OVER (PARTITION BY r.LoanEntryId ORDER BY r.PaidDate, r.Id
                           ROWS UNBOUNDED PRECEDING)                  AS CumulativePaid,
       -- days since previous repayment
       DATEDIFF(day, LAG(r.PaidDate) OVER (PARTITION BY r.LoanEntryId ORDER BY r.PaidDate, r.Id),
                r.PaidDate)                                           AS DaysSincePrevious,
       -- share of the loan's total repayments
       r.Amount * 100.0 / SUM(r.Amount) OVER (PARTITION BY r.LoanEntryId) AS PctOfTotal
FROM dbo.Repayment r;
```

**Performance and correctness points**
- Specify `ROWS UNBOUNDED PRECEDING` for running totals. With `ORDER BY`, the default frame is `RANGE UNBOUNDED PRECEDING`, which treats rows with the same date as peers (a different total) and is slower (on-disk spool).
- `LAST_VALUE` with the default frame returns the current row. Specify `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`.
- An index on `(PartitionColumns, OrderColumns)` avoids the sort operator.
- Window functions cannot be used directly in `WHERE`. Wrap the query in a CTE or derived table, then filter.

---

### 114. Explain `ROW_NUMBER()`, `RANK()`, and `DENSE_RANK()`.

All three number rows within a partition according to `ORDER BY`. They differ in how they handle **ties**.

| Function | Ties | Gaps after ties |
|---|---|---|
| `ROW_NUMBER()` | Unique sequential number; ties broken arbitrarily | n/a |
| `RANK()` | Same rank for ties | **Yes** (1, 2, 2, 4) |
| `DENSE_RANK()` | Same rank for ties | **No** (1, 2, 2, 3) |

```sql
SELECT BranchId, LoanNumber, OutstandingBalance,
       ROW_NUMBER() OVER (PARTITION BY BranchId ORDER BY OutstandingBalance DESC) AS RowNum,
       RANK()       OVER (PARTITION BY BranchId ORDER BY OutstandingBalance DESC) AS Rnk,
       DENSE_RANK() OVER (PARTITION BY BranchId ORDER BY OutstandingBalance DESC) AS DenseRnk
FROM dbo.LoanEntry;
```

| LoanNumber | OutstandingBalance | RowNum | Rnk | DenseRnk |
|---|---|---|---|---|
| LN-001 | 500,000 | 1 | 1 | 1 |
| LN-007 | 450,000 | 2 | 2 | 2 |
| LN-003 | 450,000 | 3 | 2 | 2 |
| LN-010 | 300,000 | 4 | 4 | 3 |

**Use cases**
- `ROW_NUMBER`: latest record per group, de-duplication, pagination. **Always add a unique tie-breaker** (`ORDER BY ValuationDate DESC, Id DESC`), otherwise results are non-deterministic between executions.
- `RANK`: competition-style ranking (top branches by disbursement).
- `DENSE_RANK`: "Nth highest value" questions, such as the second-highest loan amount including ties.

---

### 115. How would you retrieve the latest row for every `PropertyId`?

There are several standard techniques. The right choice depends on data distribution and indexes.

**Option A: `ROW_NUMBER()` (most common, portable)**
```sql
WITH Ranked AS
(
    SELECT d.*, ROW_NUMBER() OVER (PARTITION BY d.PropertyId
                                   ORDER BY d.ValuationDate DESC, d.Id DESC) AS rn
    FROM dbo.PropertyBalanceDetail d
)
SELECT * FROM Ranked WHERE rn = 1;
```

**Option B: `CROSS APPLY` + `TOP (1)`** (efficient when a parent `Property` table exists and each property has many rows)
```sql
SELECT p.Id AS PropertyId, x.Id, x.ValuationDate, x.MarketValue
FROM dbo.Property p
CROSS APPLY (SELECT TOP (1) d.Id, d.ValuationDate, d.MarketValue
             FROM dbo.PropertyBalanceDetail d
             WHERE d.PropertyId = p.Id
             ORDER BY d.ValuationDate DESC, d.Id DESC) x;
```
Use `OUTER APPLY` to keep properties with no valuation (with `NULL`s).

**Option C: join to `MAX()`** (common in legacy code, but **risky**)
```sql
SELECT d.*
FROM dbo.PropertyBalanceDetail d
JOIN (SELECT PropertyId, MAX(ValuationDate) AS MaxDate
      FROM dbo.PropertyBalanceDetail GROUP BY PropertyId) m
  ON m.PropertyId = d.PropertyId AND m.MaxDate = d.ValuationDate;
-- Returns MULTIPLE rows per property when two valuations share the latest date
```

**Supporting index** (makes both A and B efficient):
```sql
CREATE NONCLUSTERED INDEX IX_PBD_Property_ValDate_Id
ON dbo.PropertyBalanceDetail (PropertyId, ValuationDate DESC, Id DESC)
INCLUDE (MarketValue, DistressValue);
```

**Which is faster?**
- `ROW_NUMBER` reads every row once. It is good when there are many properties with few valuations each.
- `CROSS APPLY TOP 1` does one index seek per property. It is good when there are relatively few properties with many valuations each.
- Compare logical reads using your own data distribution.

See the **Practical SQL challenge** below for the complete answer with the tie-breaker requirement, test data, and an EF Core version.

---

### 116. How would you identify duplicate records in a table?

**First define "duplicate" in business terms.** For example: the same `CustomerId` + `CitizenshipNo`, or a repayment with the same `LoanEntryId`, `Amount`, `PaidDate`, and `ReceiptNo`.

```sql
-- 1. Find duplicate groups
SELECT LoanEntryId, ReceiptNo, COUNT(*) AS Cnt, MIN(Id) AS FirstId, MAX(Id) AS LastId
FROM dbo.Repayment
GROUP BY LoanEntryId, ReceiptNo
HAVING COUNT(*) > 1;

-- 2. List all duplicate rows with details
WITH d AS
(
    SELECT r.*, COUNT(*) OVER (PARTITION BY LoanEntryId, ReceiptNo) AS DupCount,
           ROW_NUMBER() OVER (PARTITION BY LoanEntryId, ReceiptNo ORDER BY Id) AS rn
    FROM dbo.Repayment r
)
SELECT * FROM d WHERE DupCount > 1 ORDER BY LoanEntryId, ReceiptNo, rn;

-- 3. Remove duplicates, keeping the first row (after backup and approval)
BEGIN TRAN;
WITH d AS
(
    SELECT Id, ROW_NUMBER() OVER (PARTITION BY LoanEntryId, ReceiptNo ORDER BY Id) AS rn
    FROM dbo.Repayment
)
DELETE FROM d WHERE rn > 1;
-- verify row counts, then COMMIT (or ROLLBACK)
COMMIT;

-- 4. Prevent recurrence
ALTER TABLE dbo.Repayment ADD CONSTRAINT UQ_Repayment_Loan_Receipt UNIQUE (LoanEntryId, ReceiptNo);
```

**Production considerations (financial data)**
- **Never blindly delete duplicate financial transactions.** Duplicates may have affected balances, GL postings, or customer statements. Investigate the cause (double-click submission, retry without idempotency, an import re-run), reverse them through proper business transactions, and keep an audit trail.
- Fix the root cause: a **unique constraint/index** plus **idempotency keys** in the application (see Part 2, Q66).
- Watch for "near duplicates" (trailing spaces, case differences, different formatting) by normalizing values before comparing.

---

### 117. What is the difference between `DELETE`, `TRUNCATE`, and `DROP`?

| | `DELETE` | `TRUNCATE TABLE` | `DROP TABLE` |
|---|---|---|---|
| Removes | Selected rows (`WHERE`) or all rows | All rows | The table: data, structure, indexes, constraints, permissions |
| Logging | Each row logged | Page/extent deallocations logged (minimal) | Logged deallocation |
| Speed on large tables | Slow, locks rows/pages and may escalate | Very fast | Fast |
| Triggers | `DELETE` triggers fire | **Do not** fire | n/a |
| Identity | Not reset | **Reset to seed** | Gone |
| Referenced by a foreign key | Allowed (if no violating children) | **Not allowed** | Not allowed until the FK is dropped |
| Rollback inside a transaction | Yes | **Yes** (in SQL Server) | Yes |
| Permission | `DELETE` | `ALTER` on the table | `CONTROL` / `ALTER` on the schema |

**Interview points**
- A common myth is that `TRUNCATE` cannot be rolled back. In SQL Server it can, inside an explicit transaction.
- Deleting millions of rows in one statement grows the log and blocks users. Delete in **batches**:
```sql
WHILE 1 = 1
BEGIN
    DELETE TOP (5000) FROM dbo.AuditLog WHERE CreatedDate < @Cutoff;
    IF @@ROWCOUNT = 0 BREAK;
END
```
- For very large archival tables, **partition switching** (`ALTER TABLE ... SWITCH`) or `TRUNCATE TABLE ... WITH (PARTITIONS (...))` (SQL Server 2016+) removes old data almost instantly.
- In banking systems, operational data is often **soft-deleted** (`IsDeleted`, `DeletedBy`, `DeletedDate`) or archived for audit and regulatory reasons rather than physically deleted.

---

### 118. Explain identity columns and identity reseeding.

An `IDENTITY(seed, increment)` column automatically generates increasing numeric values on insert.

```sql
CREATE TABLE dbo.Repayment
(
    Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Repayment PRIMARY KEY,
    LoanEntryId int NOT NULL,
    Amount decimal(18,2) NOT NULL
);

-- Get the generated value: SCOPE_IDENTITY() or OUTPUT
INSERT INTO dbo.Repayment (LoanEntryId, Amount)
OUTPUT INSERTED.Id
VALUES (@LoanEntryId, @Amount);
```

**Retrieving the generated identity**
- `SCOPE_IDENTITY()`: last identity in the **current scope and session**. This is the correct choice.
- `@@IDENTITY`: last identity in the session, **any scope**. It returns the **wrong value** if a trigger inserts into an audit table with its own identity.
- `IDENT_CURRENT('dbo.Repayment')`: last value for the table, **any session**. Not safe for concurrency.
- `OUTPUT INSERTED.Id`: works for multi-row inserts. EF Core uses `OUTPUT` / `SCOPE_IDENTITY` internally.

**Gaps are normal.** Rolled-back inserts, failed inserts, and server restarts (identity caching) consume values. **Never use identity values as gapless business numbers** such as receipt or voucher numbers, which banking regulators may require to be sequential. Generate those with a dedicated, transactionally-locked counter table, and use `SEQUENCE` objects when you need numbers shared across tables.

**Reseeding**
```sql
DBCC CHECKIDENT ('dbo.Repayment', NORESEED);       -- report the current identity value
DBCC CHECKIDENT ('dbo.Repayment', RESEED);         -- fix it if lower than MAX(Id)
DBCC CHECKIDENT ('dbo.Repayment', RESEED, 1000);   -- set it explicitly
```
- If the table has had rows (and was not truncated), the next value is **new_reseed_value + increment** (1001 above). If the table is new or was just truncated, the next value is **new_reseed_value** itself.
- Reseeding **below existing values** causes duplicate key errors (or duplicate values if there is no unique constraint).

**Inserting explicit values** (data migration or repair):
```sql
SET IDENTITY_INSERT dbo.Repayment ON;
INSERT INTO dbo.Repayment (Id, LoanEntryId, Amount) VALUES (5001, 10, 2500.00);
SET IDENTITY_INSERT dbo.Repayment OFF;
```

---

### 119. What are foreign key constraints?

A foreign key enforces **referential integrity**: a value in the child column must exist in the referenced primary/unique key of the parent table, or be `NULL` if the column is nullable.

```sql
ALTER TABLE dbo.LoanCollateral
ADD CONSTRAINT FK_LoanCollateral_LoanEntry
    FOREIGN KEY (LoanEntryId) REFERENCES dbo.LoanEntry (Id)
    ON DELETE NO ACTION;          -- default; alternatives: CASCADE, SET NULL, SET DEFAULT

-- SQL Server does NOT create this index automatically: add it
CREATE INDEX IX_LoanCollateral_LoanEntryId ON dbo.LoanCollateral (LoanEntryId);
```

**Why index foreign keys?** Joins use them, and when a parent row is deleted or its key updated, SQL Server must check the child table. Without an index, each parent delete **scans the child table**, causing slow deletes, blocking, and deadlocks.

**Cascade options**
- `ON DELETE CASCADE` suits true composition (an `ApplicationDocument` belonging to a `LoanApplication`). Avoid it for financial records: deleting a customer should never silently delete loans and repayments. Use `NO ACTION` and explicit business logic or soft delete.
- SQL Server rejects multiple cascade paths ("may cause cycles or multiple cascade paths"). EF Core migrations can hit this. Configure `OnDelete(DeleteBehavior.Restrict)` / `NoAction`.

**Trusted vs untrusted constraints**
```sql
ALTER TABLE dbo.LoanCollateral WITH NOCHECK ADD CONSTRAINT ...;    -- existing rows not validated
SELECT name, is_not_trusted, is_disabled FROM sys.foreign_keys;
ALTER TABLE dbo.LoanCollateral WITH CHECK CHECK CONSTRAINT FK_LoanCollateral_LoanEntry; -- re-validate
```
Untrusted constraints (created `WITH NOCHECK` or re-enabled after bulk loads without `WITH CHECK`) cannot be used by the optimizer for join elimination and may hide orphan rows.

**Legacy note:** some older databases omit FKs "for performance" and enforce relationships in application code. This usually leads to orphaned data. The validation cost of FKs is small compared with the cost of data-integrity incidents.

---

### 120. What are database deadlocks, and how would you troubleshoot them?

A deadlock occurs when two or more sessions each hold a lock the other needs, so neither can proceed. SQL Server's lock monitor detects the cycle (checked about every 5 seconds, more often after deadlocks are detected), chooses a **victim** (the cheapest to roll back, unless `DEADLOCK_PRIORITY` is set), rolls back its transaction, and raises **error 1205**.

**Classic example (opposite access order):**
| Time | Session A (repayment posting) | Session B (interest accrual) |
|---|---|---|
| T1 | `UPDATE LoanEntry WHERE Id = 10` (X lock on loan) | `UPDATE Installment WHERE LoanEntryId = 10` (X lock on installment) |
| T2 | `UPDATE Installment WHERE LoanEntryId = 10` → **waits for B** | `UPDATE LoanEntry WHERE Id = 10` → **waits for A** → deadlock |

**Troubleshooting steps**
1. **Capture the deadlock graph.** The default `system_health` Extended Events session already records them:
```sql
SELECT CAST(event_data AS xml).value('(event/@timestamp)[1]', 'datetime2') AS DeadlockTimeUtc,
       CAST(event_data AS xml).query('(event/data/value/deadlock)[1]')     AS DeadlockGraph
FROM sys.fn_xe_file_target_read_file('system_health*.xel', NULL, NULL, NULL)
WHERE object_name = 'xml_deadlock_report'
ORDER BY DeadlockTimeUtc DESC;
```
   Save the XML as `.xdl` and open it in SSMS to see the graphical view. (Trace flag 1222 writes deadlocks to the error log in older setups.)
2. **Read the graph:** the processes, the SQL statements, which resources (key, page, object) each process holds and wants, the lock modes, and the victim.
3. **Identify the pattern:** opposite access order, missing index causing scans that lock more rows, lookup deadlocks (non-clustered index vs clustered key lookup), a `SERIALIZABLE` / `HOLDLOCK` range lock conflict, or a parallel query.

**Fixes**
- Access objects in a **consistent order** in all code paths (for example, always `LoanEntry` → `Installment` → `Repayment`).
- Keep transactions **short**. No user interaction or external API calls inside them.
- **Add indexes** so updates touch fewer rows and pages (FK indexes, covering indexes to avoid lookups).
- Use **`UPDLOCK`** when reading a row you will update later in the same transaction, which prevents conversion deadlocks:
  `SELECT Balance FROM dbo.LoanEntry WITH (UPDLOCK, ROWLOCK) WHERE Id = @Id;`
- Consider **RCSI** so readers do not take shared locks (eliminates reader-writer deadlocks).
- Batch large updates to avoid lock escalation.

**Application-side retry:** deadlock victims are safe to retry because the whole transaction was rolled back.
```csharp
for (int attempt = 1; ; attempt++)
{
    try { await PostRepaymentAsync(cmd); break; }
    catch (SqlException ex) when (ex.Number == 1205 && attempt < 3)
    {
        await Task.Delay(TimeSpan.FromMilliseconds(100 * attempt));   // backoff; log with correlation id
    }
}
```
EF Core's `EnableRetryOnFailure()` (SQL Server execution strategy) treats 1205 as transient. Retries must re-run the **whole** unit of work and must be **idempotent**. Retries hide symptoms, so still fix the access pattern.

---

### 121. Explain transaction isolation levels.

Isolation levels control how much one transaction is affected by concurrent transactions, trading **consistency against concurrency**.

| Isolation level | Dirty read | Non-repeatable read | Phantom read | Mechanism |
|---|---|---|---|---|
| `READ UNCOMMITTED` (`NOLOCK`) | Possible | Possible | Possible | No shared locks |
| `READ COMMITTED` (default) | No | Possible | Possible | Shared locks released after each read |
| `READ COMMITTED SNAPSHOT` (RCSI, database option) | No | Possible | Possible | Row versioning, statement-level snapshot |
| `REPEATABLE READ` | No | No | Possible | Shared locks held until the transaction ends |
| `SNAPSHOT` | No | No | No | Row versioning, transaction-level snapshot; update conflicts raise error 3960 |
| `SERIALIZABLE` | No | No | No | Key-range locks held until the transaction ends |

```sql
-- Session level
SET TRANSACTION ISOLATION LEVEL SNAPSHOT;

-- Database options (RCSI changes READ COMMITTED behaviour for everyone)
ALTER DATABASE LoanDb SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
ALTER DATABASE LoanDb SET ALLOW_SNAPSHOT_ISOLATION ON;
```
```csharp
await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Snapshot);
```

**Practical guidance**
- **`NOLOCK` is not "faster with no downside."** It can read uncommitted data that later rolls back, and it can **skip or double-read rows** during page splits. It is unacceptable for balances, statements, or financial reports.
- **RCSI** is often the best default for OLTP applications. Readers do not block writers and writers do not block readers. The costs are **tempdb version store** usage and a small row-size overhead. Test before enabling it, because logic that relied on blocking reads can behave differently.
- Use higher isolation (`SERIALIZABLE`, or targeted `UPDLOCK, HOLDLOCK` hints) only around the specific critical section that needs it.

---

### 122. What is the difference between `READ COMMITTED` and `SERIALIZABLE`?

- **`READ COMMITTED`**: you only read committed data, but shared locks are released as soon as each row is read. Within one transaction, re-reading can return **changed** rows (non-repeatable read) or **new** rows (phantoms). This gives high concurrency.
- **`SERIALIZABLE`**: the transaction behaves as if it ran alone. Shared locks **and key-range locks** are held until commit, so no other transaction can modify the rows you read or **insert new rows into the ranges you queried**. This gives the strongest consistency, but the most blocking and the highest deadlock risk.

**Scenario: prevent a property from being pledged to two active loans (check-then-insert race)**
```sql
-- Under READ COMMITTED, two sessions can both see "not exists" and both insert
BEGIN TRAN;
IF NOT EXISTS (SELECT 1 FROM dbo.LoanCollateral WITH (UPDLOCK, HOLDLOCK)   -- HOLDLOCK = SERIALIZABLE for this table
               WHERE PropertyId = @PropertyId AND IsActive = 1)
    INSERT INTO dbo.LoanCollateral (LoanEntryId, PropertyId, IsActive) VALUES (@LoanId, @PropertyId, 1);
ELSE
    THROW 50001, 'Property is already pledged to an active loan.', 1;
COMMIT;
```
- `HOLDLOCK` applies serializable range locking to just this statement. `UPDLOCK` makes the second session **wait** instead of both taking shared range locks and then deadlocking on insert, which is a common problem with plain `SERIALIZABLE`.
- The range lock needs a supporting index on `PropertyId`, otherwise SQL Server locks far more.
- **The strongest guarantee is a constraint**, which works regardless of isolation level or application bugs:
```sql
CREATE UNIQUE INDEX UX_LoanCollateral_ActiveProperty ON dbo.LoanCollateral (PropertyId) WHERE IsActive = 1;
```

**Senior answer:** use `READ COMMITTED` (ideally RCSI) as the default. Apply serializable semantics narrowly with hints or short transactions where business invariants require it, and back invariants with **constraints**.

---

### 123. What are dirty reads, non-repeatable reads, and phantom reads?

| Anomaly | Definition | Loan system example |
|---|---|---|
| **Dirty read** | Reading data another transaction has modified but **not committed** | A report reads a disbursement amount that is later rolled back. The report shows money that was never disbursed. |
| **Non-repeatable read** | Reading the **same row twice** in one transaction and getting **different values** because another transaction updated and committed in between | Interest calculation reads the balance (100,000), a repayment commits, and a second read of the balance returns 90,000. The calculation is inconsistent. |
| **Phantom read** | Re-running the **same range query** returns **new or missing rows** because another transaction inserted or deleted rows in that range | Month-end closing counts overdue installments (120), a new overdue installment is inserted, and the later sum query covers 121 rows. Totals do not match. |

**Which isolation levels prevent them:** see the table in Q121. `READ COMMITTED` prevents dirty reads. `REPEATABLE READ` also prevents non-repeatable reads. `SERIALIZABLE` and `SNAPSHOT` prevent all three. SNAPSHOT does this by reading a consistent version rather than by locking.

**Related anomaly worth mentioning: lost update.** Two users read balance 100, each subtracts 10, and both write 90. The final balance should be 80. Prevent it with optimistic concurrency (`rowversion`, Q98), `UPDLOCK`, or an **atomic update**:
```sql
UPDATE dbo.LoanEntry
SET OutstandingBalance = OutstandingBalance - @Amount
WHERE Id = @LoanId AND OutstandingBalance >= @Amount;   -- check @@ROWCOUNT = 1
```

**For month-end reports**, use `SNAPSHOT` isolation or a database snapshot/replica so all report queries see one consistent point in time without blocking online transactions.

---

### 124. What is parameter sniffing?

When a parameterized query or stored procedure is compiled, SQL Server **"sniffs" the parameter values of the first execution** and optimizes the plan for them. The plan is then **cached and reused** for all later values. This is usually beneficial, because it saves compilation. It becomes a problem when data is **skewed**.

**Scenario:**
```sql
CREATE OR ALTER PROCEDURE dbo.usp_GetLoansByBranch @BranchId int
AS
SELECT Id, LoanNumber, OutstandingBalance FROM dbo.LoanEntry WHERE BranchId = @BranchId;
```
- Head office branch (`@BranchId = 1`) has 2,000,000 loans. A rural branch (`@BranchId = 87`) has 300.
- First call after a restart or recompile uses branch 87 → plan = **seek + key lookups** (great for 300 rows).
- The cached plan is reused for branch 1 → 2 million key lookups → the query takes **minutes** instead of seconds.
- The reverse case: a scan plan with a large memory grant compiled for branch 1 wastes resources on tiny branches.

**Symptoms:** "the same procedure is sometimes fast, sometimes slow", "it is fast in SSMS but slow in the application" (different `SET` options create a different cached plan), and "it got fixed after we restarted or updated statistics" (the plan was recompiled).

**Diagnosis:** compare the **compiled parameter values** (plan XML → `ParameterList`, `ParameterCompiledValue` vs `ParameterRuntimeValue`), compare estimated vs actual rows, and check Query Store for multiple plans of one query with different performance.

**Fixes (pick the narrowest)**
| Fix | Effect | Trade-off |
|---|---|---|
| `OPTION (RECOMPILE)` on the statement | Fresh plan per execution for the actual values | CPU cost per call; fine for infrequent or reporting queries |
| `OPTION (OPTIMIZE FOR (@BranchId = 1))` | Always optimize for a representative value | Bad for atypical values |
| `OPTION (OPTIMIZE FOR UNKNOWN)` / copying to local variables | Uses average density, not sniffed values | A "mediocre for everyone" plan |
| Query Store **plan forcing** | Pin a known-good plan without code changes | Must be monitored; a quick mitigation |
| Better index (covering) | Makes one plan good for all values | Write overhead |
| Separate procedures / branches for large vs small cases | Different plans for different shapes | More code |
| SQL Server 2022 **Parameter Sensitive Plan optimization** (compat level 160) | Multiple cached plan variants by parameter range | Version-dependent |

**Do not** fix it by regularly clearing the whole plan cache (`DBCC FREEPROCCACHE`) in production. That causes a CPU spike from recompiling everything and only hides the problem temporarily.

**Related "catch-all" query anti-pattern** (common in search screens):
```sql
WHERE (@BranchId IS NULL OR BranchId = @BranchId)
  AND (@CustomerId IS NULL OR CustomerId = @CustomerId)
OPTION (RECOMPILE);   -- without RECOMPILE, one cached plan is used for every filter combination
```
Alternatively, build **dynamic SQL with `sp_executesql`** and parameters, including only the provided filters. EF Core LINQ with conditional `Where` clauses naturally produces separate SQL per filter combination.

---

### 125. How would you optimize a stored procedure used by thousands of users?

Optimize for **low per-call cost, plan stability, and minimal blocking**, because inefficiencies multiply by call volume.

**1. Measure first:** Query Store / `sys.dm_exec_procedure_stats` for total and average CPU, duration, logical reads, and execution count. Optimize what matters in total, not just the slowest single call.
```sql
SELECT TOP (20) OBJECT_NAME(ps.object_id) AS ProcName, ps.execution_count,
       ps.total_worker_time / ps.execution_count  AS AvgCpuMicroSec,
       ps.total_logical_reads / ps.execution_count AS AvgReads,
       ps.total_elapsed_time / ps.execution_count  AS AvgElapsedMicroSec
FROM sys.dm_exec_procedure_stats ps
WHERE ps.database_id = DB_ID()
ORDER BY ps.total_worker_time DESC;
```

**2. Query and index design**
- SARGable predicates, correct data types (avoid implicit conversions), **covering indexes** for the hot queries.
- Return only the needed columns and rows. **Paginate**. No `SELECT *`.
- Replace cursors and row-by-row loops with **set-based** statements.
- Avoid scalar UDFs in `SELECT`/`WHERE` on large sets. Before SQL Server 2019 they force serial, row-by-row execution (2019 can inline some). Prefer inline table-valued functions.
- Avoid unnecessary `DISTINCT`, `ORDER BY`, and complex `OR`s. Use `EXISTS` instead of `COUNT(*) > 0`.

**3. Plan stability:** handle parameter sniffing (Q124). Avoid catch-all predicates without `RECOMPILE`. Keep statistics current.

**4. Concurrency**
- Keep transactions short. Touch tables in a consistent order. Avoid `SERIALIZABLE` unless required.
- Consider RCSI so read-heavy procedures do not block or get blocked.
- Avoid hot-spot updates on a single counter row (for example, a "last used number" table hit by every call). Use `SEQUENCE` or batch allocation.

**5. Code hygiene**
```sql
CREATE OR ALTER PROCEDURE dbo.usp_GetCustomerLoans
    @CustomerId int, @PageNumber int = 1, @PageSize int = 20
AS
BEGIN
    SET NOCOUNT ON;                -- avoid extra "rows affected" messages
    SET XACT_ABORT ON;             -- roll back the whole transaction on runtime errors

    SELECT l.Id, l.LoanNumber, l.OutstandingBalance, l.Status
    FROM dbo.LoanEntry AS l                                     -- schema-qualified names
    WHERE l.CustomerId = @CustomerId
    ORDER BY l.CreatedDate DESC, l.Id DESC
    OFFSET (@PageNumber - 1) * @PageSize ROWS FETCH NEXT @PageSize ROWS ONLY;
END
```
- Use `TRY...CATCH` with `THROW` for write procedures. Avoid dynamic SQL built by concatenation (SQL injection, plan-cache pollution); use `sp_executesql` with parameters.

**6. Application side:** connection pooling (open late, close early), command timeouts, **caching** of rarely-changing reference data (branches, product types) in the application or Redis rather than calling the procedure thousands of times, async calls, and not calling the procedure in a loop (N+1).

**7. Validate under load:** test with production-like data volume and concurrency, and compare logical reads and duration before and after.

---

### 126. What is SQL Server index fragmentation?

**Two kinds**
- **Logical (external) fragmentation:** the logical order of index pages no longer matches the physical order on disk, mostly because of **page splits** when rows are inserted into full pages (random GUID keys, updates that grow variable-length columns). This hurts **large range scans**, mainly on spinning disks.
- **Low page density (internal fragmentation):** pages are partly empty after splits and deletes. This wastes **memory (buffer pool) and I/O**, because more pages are read for the same rows. On SSDs and in memory-bound systems, page density usually matters more than logical order.

```sql
SELECT OBJECT_NAME(ips.object_id) AS TableName, i.name AS IndexName,
       ips.avg_fragmentation_in_percent, ips.avg_page_space_used_in_percent, ips.page_count
FROM sys.dm_db_index_physical_stats(DB_ID(), NULL, NULL, NULL, 'SAMPLED') ips
JOIN sys.indexes i ON i.object_id = ips.object_id AND i.index_id = ips.index_id
WHERE ips.page_count > 1000                -- small indexes are not worth maintaining
ORDER BY ips.avg_fragmentation_in_percent DESC;
```

**Maintenance options**
| Operation | Behaviour |
|---|---|
| `ALTER INDEX ... REORGANIZE` | Online, interruptible, compacts and reorders leaf pages; lighter |
| `ALTER INDEX ... REBUILD` | Recreates the index; also refreshes statistics with a full scan; `ONLINE = ON` requires Enterprise edition (or Azure SQL); `RESUMABLE = ON` in 2017+ |
| `UPDATE STATISTICS` | Often what actually fixes "performance improved after rebuild" |

```sql
ALTER INDEX IX_LoanEntry_CustomerId ON dbo.LoanEntry REORGANIZE;
ALTER INDEX ALL ON dbo.Repayment REBUILD WITH (ONLINE = ON, FILLFACTOR = 90);
```

**Senior perspective**
- The traditional thresholds ("reorganize at 5–30%, rebuild above 30%") are rules of thumb. Current Microsoft guidance is to **measure the actual benefit** for your workload rather than defragmenting by fixed thresholds.
- Much of the gain after a rebuild often comes from the **statistics update**, not the defragmentation.
- Prevent fragmentation with good key design (sequential keys) and appropriate `FILLFACTOR` (for example 90) only on indexes that suffer frequent mid-page inserts. A lower fill factor wastes space everywhere else.
- Schedule maintenance off-peak. Rebuilds generate heavy log volume (affecting log shipping, Availability Groups, and backups). Widely used tools include Ola Hallengren's maintenance solution.

---

### 127. How would you implement pagination efficiently in SQL Server?

**1. `OFFSET ... FETCH` (SQL Server 2012+): simple, supports jumping to page N**
```sql
SELECT Id, LoanNumber, CustomerName, OutstandingBalance, CreatedDate
FROM dbo.vLoanList
WHERE BranchId = @BranchId
ORDER BY CreatedDate DESC, Id DESC                 -- deterministic: unique tie-breaker required
OFFSET (@PageNumber - 1) * @PageSize ROWS
FETCH NEXT @PageSize ROWS ONLY;
```
**Problem:** SQL Server still reads and discards all skipped rows. Page 5,000 × 50 rows = 250,000 rows read. Deep pages become slow.

**2. Keyset (seek) pagination: constant cost per page, ideal for infinite scroll, APIs, and exports**
```sql
SELECT TOP (@PageSize) Id, LoanNumber, OutstandingBalance, CreatedDate
FROM dbo.LoanEntry
WHERE BranchId = @BranchId
  AND (CreatedDate < @LastCreatedDate
       OR (CreatedDate = @LastCreatedDate AND Id < @LastId))      -- continue after the last row seen
ORDER BY CreatedDate DESC, Id DESC;

CREATE INDEX IX_LoanEntry_Branch_Created_Id
ON dbo.LoanEntry (BranchId, CreatedDate DESC, Id DESC) INCLUDE (LoanNumber, OutstandingBalance);
```
Trade-off: no direct jump to "page 37". Returns a **cursor** (`nextCursor` = last `CreatedDate` + `Id`) to the client. Stable when new rows are inserted, while `OFFSET` can show duplicates or skip rows between page requests.

**3. Total count:** `COUNT(*)` over a large filtered set can cost more than the page itself.
- Run it as a separate query only when the UI needs it (cache it briefly), or return `hasMore` by fetching `PageSize + 1` rows.
- `COUNT(*) OVER()` in the same query is convenient but computes over the full result set on every page.

**EF Core equivalents**
```csharp
// OFFSET/FETCH
var page = await query.OrderByDescending(l => l.CreatedDate).ThenByDescending(l => l.Id)
                      .Skip((pageNumber - 1) * pageSize).Take(pageSize)
                      .Select(l => new LoanListItemDto(l.Id, l.LoanNumber, l.OutstandingBalance))
                      .ToListAsync(ct);

// Keyset
var next = await db.LoanEntries
    .Where(l => l.BranchId == branchId &&
               (l.CreatedDate < lastCreated || (l.CreatedDate == lastCreated && l.Id < lastId)))
    .OrderByDescending(l => l.CreatedDate).ThenByDescending(l => l.Id)
    .Take(pageSize)
    .ToListAsync(ct);
```

**Legacy note:** pre-2012 code (and some old MVC grids) used `ROW_NUMBER() OVER (ORDER BY ...)` in a CTE with `WHERE rn BETWEEN @Start AND @End`. It works, but has the same deep-page cost as `OFFSET`. jQuery DataTables server-side processing maps directly to `OFFSET/FETCH` with `start`/`length` parameters. **Always validate and cap `PageSize`** (for example max 100) so clients cannot request a million rows.

---

## Practical SQL challenge

> *Suppose `PropertyBalanceDetail` contains multiple valuation records for each `PropertyId`. Write a query to retrieve only the latest valuation record for each property, considering the highest valuation date and then the highest ID when dates are equal.*

### Solution: `ROW_NUMBER()` with a deterministic tie-breaker

```sql
WITH RankedValuation AS
(
    SELECT  d.Id, d.PropertyId, d.ValuationDate, d.MarketValue, d.DistressValue,
            ROW_NUMBER() OVER (PARTITION BY d.PropertyId
                               ORDER BY d.ValuationDate DESC, d.Id DESC) AS rn
    FROM dbo.PropertyBalanceDetail AS d
)
SELECT Id, PropertyId, ValuationDate, MarketValue, DistressValue
FROM RankedValuation
WHERE rn = 1
ORDER BY PropertyId;
```

**Why this is correct**
- `PARTITION BY PropertyId` restarts numbering for each property.
- `ORDER BY ValuationDate DESC` puts the latest valuation first. `Id DESC` breaks ties on equal dates by taking the highest ID, exactly as required. Because `Id` is unique, the result is **deterministic**: exactly one row per property.
- `ROW_NUMBER` (not `RANK`/`DENSE_RANK`) guarantees a single row even when ties exist.

### Test data and verification

```sql
DECLARE @PropertyBalanceDetail TABLE (Id int PRIMARY KEY, PropertyId int, ValuationDate date, MarketValue decimal(18,2), DistressValue decimal(18,2));
INSERT INTO @PropertyBalanceDetail VALUES
 (1, 100, '2025-01-10', 5000000, 4000000),
 (2, 100, '2026-03-15', 5500000, 4300000),
 (3, 100, '2026-03-15', 5600000, 4400000),   -- same date as Id 2 => Id 3 wins
 (4, 200, '2026-06-01', 8000000, 6500000),
 (5, 200, '2024-12-31', 7000000, 5600000),
 (6, 300, '2026-02-20', 3000000, 2400000);

WITH r AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY PropertyId ORDER BY ValuationDate DESC, Id DESC) AS rn
           FROM @PropertyBalanceDetail)
SELECT Id, PropertyId, ValuationDate, MarketValue FROM r WHERE rn = 1;
-- Expected: (3, 100, 2026-03-15), (4, 200, 2026-06-01), (6, 300, 2026-02-20)
```

### Alternative: `CROSS APPLY` (when a `Property` master table exists)

```sql
SELECT p.Id AS PropertyId, v.Id, v.ValuationDate, v.MarketValue, v.DistressValue
FROM dbo.Property AS p
CROSS APPLY (SELECT TOP (1) d.Id, d.ValuationDate, d.MarketValue, d.DistressValue
             FROM dbo.PropertyBalanceDetail AS d
             WHERE d.PropertyId = p.Id
             ORDER BY d.ValuationDate DESC, d.Id DESC) AS v;
```
Use `OUTER APPLY` to also list properties that have no valuation yet.

### Supporting index

```sql
CREATE NONCLUSTERED INDEX IX_PropertyBalanceDetail_Property_ValDate_Id
ON dbo.PropertyBalanceDetail (PropertyId, ValuationDate DESC, Id DESC)
INCLUDE (MarketValue, DistressValue);
```
With this index, the `ROW_NUMBER` plan reads rows already in partition order (no Sort operator), and the `CROSS APPLY` version performs one small seek per property.

### EF Core equivalent

```csharp
// EF Core 6+ translates this pattern to a ROW_NUMBER() subquery; verify with ToQueryString()
var latest = await db.PropertyBalanceDetails
    .AsNoTracking()
    .GroupBy(d => d.PropertyId)
    .Select(g => g.OrderByDescending(d => d.ValuationDate).ThenByDescending(d => d.Id).First())
    .ToListAsync();
```
In **EF6** this `GroupBy` pattern produces complex SQL or fails, depending on the shape. A stored procedure or `Database.SqlQuery<T>` with the SQL above is usually the reliable option in legacy projects.

### Edge cases to mention in the interview
- **`NULL` valuation dates:** SQL Server sorts `NULL` lowest, so with `DESC` such rows come last and are chosen only if a property has no dated valuation. If `NULL` should never be selected, filter `WHERE ValuationDate IS NOT NULL` explicitly.
- **Avoid the `MAX(ValuationDate)` join** approach: it returns duplicate rows when two valuations share the latest date, which is exactly the case this requirement calls out.
- **Data type:** if `ValuationDate` is `datetime` and includes a time component, "same date" comparisons behave differently from `date`. Clarify the business meaning.
- **Soft-deleted or unapproved valuations:** in real collateral systems, filter by status (for example `IsApproved = 1 AND IsDeleted = 0`) *inside* the CTE, before ranking. Filtering after ranking would drop properties whose latest row is unapproved instead of falling back to the previous approved valuation.

---

## Interview delivery tips
- Separate **EF6 / EDMX** behaviour (lazy loading by default, no batching, function imports) from **EF Core** behaviour (opt-in lazy loading, batching, split queries, `ExecuteUpdate`) and name the version when a feature is version-specific.
- For every EF performance question, show the **generated SQL** and the **execution plan**. Interviewers want to hear that you verify, not assume.
- For SQL questions, add the **index that supports the query** and the **concurrency implications** (locks, isolation, deadlocks).
- In banking scenarios, emphasize **data integrity first**: constraints, idempotency, transactions, audit trails, and no `NOLOCK` on financial figures.
- Use real troubleshooting stories (slow report, deadlock, duplicate posting) only where you can explain the details and outcome honestly.

---

## Question coverage checklist

**Section 6 – Entity Framework / EF6 / EF Core (85–104)**
- [x] 85 – Entity Framework architecture
- [x] 86 – Database First vs Code First vs Model First
- [x] 87 – EDMX file
- [x] 88 – `DbContext` and `DbSet`
- [x] 89 – Change tracking
- [x] 90 – Tracking vs `AsNoTracking()`
- [x] 91 – Eager, lazy, and explicit loading
- [x] 92 – N+1 query problem
- [x] 93 – How `Include()` works
- [x] 94 – Multiple `Include()` statements
- [x] 95 – Executing stored procedures
- [x] 96 – `SaveChanges()` vs `SaveChangesAsync()`
- [x] 97 – Transactions in EF
- [x] 98 – Optimistic concurrency
- [x] 99 – Handling concurrency conflicts
- [x] 100 – EF6 vs EF Core
- [x] 101 – Raw SQL vs LINQ
- [x] 102 – Identifying inefficient EF SQL
- [x] 103 – `Attach()` vs `Add()` vs `Entry().State`
- [x] 104 – Bulk inserts and updates

**Section 7 – Advanced SQL Server (105–127)**
- [x] 105 – Clustered vs non-clustered indexes
- [x] 106 – Covering index
- [x] 107 – Index seek vs index scan
- [x] 108 – Composite index and column order
- [x] 109 – SQL execution plan
- [x] 110 – Investigating a 20-second query
- [x] 111 – INNER, LEFT, CROSS, FULL OUTER JOIN
- [x] 112 – CTEs vs temp tables vs table variables
- [x] 113 – Window functions
- [x] 114 – `ROW_NUMBER()`, `RANK()`, `DENSE_RANK()`
- [x] 115 – Latest row per `PropertyId`
- [x] 116 – Identifying duplicate records
- [x] 117 – `DELETE` vs `TRUNCATE` vs `DROP`
- [x] 118 – Identity columns and reseeding
- [x] 119 – Foreign key constraints
- [x] 120 – Deadlocks and troubleshooting
- [x] 121 – Transaction isolation levels
- [x] 122 – `READ COMMITTED` vs `SERIALIZABLE`
- [x] 123 – Dirty, non-repeatable, and phantom reads
- [x] 124 – Parameter sniffing
- [x] 125 – Optimizing a high-usage stored procedure
- [x] 126 – Index fragmentation
- [x] 127 – Efficient pagination

**Practical SQL challenge**
- [x] Latest valuation per property (`ValuationDate DESC`, then `Id DESC`)

**Total: 43 numbered questions (85–127) + 1 practical SQL challenge. No questions omitted.**
