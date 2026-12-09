# Part 3 – Entity Framework and Database Development: Interview multiple-choice questions

### Q85

**Question:** Which statement about how EF Core builds its model and uses `DbContext` instances is correct?

- [ ] The model is rebuilt from `OnModelCreating` every time a new context instance is created
- [x] The model is built once per context type and cached, so creating short-lived contexts is cheap
- [ ] A `DbContext` is thread-safe, so one singleton context can serve all concurrent requests
- [ ] LINQ expression trees are sent to SQL Server, and the database engine translates them to SQL

**Explanation:** EF Core builds the model (conventions, annotations, Fluent API) once per context type and caches it; the context itself is a lightweight, short-lived, non-thread-safe unit of work. Translation to SQL happens inside EF's query pipeline and provider, not in the database.

### Q86

**Question:** A loan system is moving to EF Core. Its large SQL Server database is owned by DBAs, and schema changes ship as reviewed SQL scripts. Which modelling approach fits best?

- [ ] Model First: design the entities in the EF Core designer and generate the DDL from it
- [ ] Code First: let EF own the schema and apply migrations via `Database.Migrate()` at startup
- [ ] Keep the old EDMX file, since EF Core reads its CSDL, SSDL and MSL sections at runtime
- [x] Database First: scaffold the entities with `dotnet ef dbcontext scaffold` after schema changes

**Explanation:** When the database is the source of truth, reverse-engineering (scaffolding) is the EF Core form of Database First. Model First and EDMX are not supported in EF Core, and Code First would conflict with DBA-owned scripts.

### Q87

**Question:** A team is porting an EF6 application built around `LoanModel.edmx` (with function imports for stored procedures) to EF Core 8. What do they need to know about the EDMX?

- [x] EF Core has no EDMX support, so the model must be recreated in code, for example by scaffolding
- [ ] EF Core can load the EDMX if the connection string keeps its `metadata=res://...` section
- [ ] EF Core reads only the CSDL part of the EDMX, so mappings must be moved into the CSDL
- [ ] The first `Add-Migration` converts the EDMX into Fluent API configuration automatically

**Explanation:** EDMX (CSDL/SSDL/MSL plus designer metadata) is an EF6-and-earlier artifact; EF Core uses a code-based model only. Function imports must be replaced with `FromSql`, `SqlQuery<T>` or `ExecuteSql` calls.

### Q88

**Question:** What happens when this code runs against one injected `LoanDbContext`?

```csharp
var loansTask = db.LoanEntries.Where(l => l.BranchId == 5).ToListAsync();
var repaymentsTask = db.Repayments.Where(r => r.BranchId == 5).ToListAsync();
await Task.WhenAll(loansTask, repaymentsTask);
```

- [ ] Both queries run in parallel over one connection using MARS, roughly halving the time
- [ ] EF notices the overlap and queues the second query until the first one completes
- [x] It throws `InvalidOperationException`: a second operation was started on this context
- [ ] It succeeds, but identity resolution is skipped, so the results contain duplicate entities

**Explanation:** A `DbContext` is not thread-safe and EF Core detects concurrent use, throwing "A second operation was started on this context instance". Async is not concurrency; await the queries one after another or use separate contexts (for example via `IDbContextFactory<T>`).

### Q89

**Question:** A tracked loan was loaded with `Status = Pending`. What does `SaveChangesAsync()` send to the database?

```csharp
var loan = await db.LoanEntries.SingleAsync(l => l.Id == 7);
loan.Status = LoanStatus.Approved;
loan.Status = LoanStatus.Pending;
await db.SaveChangesAsync();
```

- [ ] Two `UPDATE` statements, one for each assignment to `Status`
- [ ] One `UPDATE` of `Status`, because the property setter was called
- [ ] One `UPDATE` of every column, because EF always rewrites the whole row
- [x] No `UPDATE`, because the current value equals the original snapshot

**Explanation:** With snapshot change tracking, `DetectChanges` compares current values with the snapshot taken at load time; the value is back to its original, so the property is not marked modified. EF does not record setter calls, and it updates only changed columns.

### Q90

**Question:** A repayment endpoint has this code, yet the outstanding balance never changes in the database. Why?

```csharp
var loan = await db.LoanEntries.AsNoTracking().SingleAsync(l => l.Id == id);
loan.OutstandingBalance -= amount;
await db.SaveChangesAsync();
```

- [x] The entity was never tracked, so `SaveChangesAsync` has no change to detect and writes nothing
- [ ] `SaveChangesAsync` throws for detached entities, and the exception is being swallowed upstream
- [ ] The update is written, but without the `RowVersion` check, so a later save overwrites it
- [ ] `AsNoTracking` makes the entity read-only, so the property setter silently ignores the change

**Explanation:** `AsNoTracking()` skips the snapshot and identity map, so the change tracker knows nothing about the entity and `SaveChanges` silently does nothing. Load with tracking (or attach and mark modified) when you intend to update.

### Q91

**Question:** After moving from EF6 to EF Core 8, a view shows `loan.Repayments` as an empty list although the database has rows. The query is `db.LoanEntries.Single(l => l.Id == id)` and the navigation is still `virtual`. What is the cause?

- [ ] EF Core lazy-loads only inside an explicit transaction, and the view runs outside one
- [x] EF Core does not lazy-load by default; it needs `Include`, explicit loading or proxies
- [ ] EF Core lazy-loads only collections declared as `ICollection<T>`, not as `List<T>`
- [ ] The context was disposed before rendering, which clears loaded collections in EF Core

**Explanation:** In EF6, `virtual` navigations plus proxy creation enable lazy loading by default. EF Core needs `Microsoft.EntityFrameworkCore.Proxies` with `UseLazyLoadingProxies()` (or `ILazyLoader`); otherwise unloaded collections simply stay empty.

### Q92

**Question:** A branch report loads 500 loans and then, inside a `foreach`, sums `loan.Repayments` through lazy loading. Production logs show 501 nearly identical queries. What is the best fix?

- [ ] Add `AsNoTracking()` to the loan query so that each of the lazy-load queries becomes cheaper
- [ ] Switch the loop to async lazy loading so the 500 child queries run in parallel
- [x] Project in one query: `Select(l => new { l.LoanNumber, Paid = l.Repayments.Sum(r => r.Amount) })`
- [ ] Wrap the whole loop in one transaction so that all the child queries share a single round trip

**Explanation:** This is the N+1 problem; projecting with an aggregate lets SQL Server compute the sums in a single query. A transaction does not batch round trips, and one context cannot run queries in parallel.

### Q93

**Question:** What SQL does EF Core generate for this query?

```csharp
var rows = await db.LoanEntries
    .Include(l => l.Repayments)
    .Select(l => new LoanRowDto(l.LoanNumber, l.OutstandingBalance))
    .ToListAsync();
```

- [ ] A `LEFT JOIN` to `Repayment`; the repayment rows are discarded after materialization
- [ ] A second query for repayments, because `Include` on collections always splits queries
- [ ] Nothing: it throws, because `Include` cannot be combined with a `Select` projection
- [x] A query on `LoanEntry` selecting two columns; the `Include` is ignored entirely

**Explanation:** When the query ends in a projection that does not return the entity, `Include` is ignored and EF generates only the joins the projection needs. EF Core 3.0+ also uses a single query by default unless `AsSplitQuery()` is set.

### Q94

**Question:** On EF Core 8 with default settings, a detail page loads one loan with `.Include(l => l.Repayments).Include(l => l.Collaterals).Include(l => l.Documents)`. The loan has 24 repayments, 3 collaterals and 10 documents. About how many rows does SQL Server return?

- [x] 720 rows, because sibling collection joins multiply the row count
- [ ] 37 rows, because EF Core unions the three collections into one result
- [ ] 38 rows, because EF Core runs one separate query per collection
- [ ] 24 rows, because the largest collection determines the row count

**Explanation:** Since EF Core 3.0 the default is a single query, and joining sibling collections produces a cartesian product (24 × 3 × 10). `AsSplitQuery()` or targeted separate queries avoid this "cartesian explosion".

### Q95

**Question:** What happens when this EF Core 8 code runs against SQL Server?

```csharp
var loans = await db.LoanEntries
    .FromSql($"EXEC dbo.usp_GetLoansForReview {branchId}")
    .Where(l => l.Status == LoanStatus.Active)
    .ToListAsync();
```

- [ ] The `Where` is passed to the procedure as an extra parameter named `@Status`
- [x] It fails at runtime, because EF tries to compose SQL over a non-composable `EXEC`
- [ ] It runs the procedure and silently ignores the `Where`, returning every status
- [ ] It is vulnerable to SQL injection, because `branchId` is inserted into the text

**Explanation:** EF wraps the raw SQL in a subquery to apply `Where`, which SQL Server cannot do with `EXEC`; call `AsAsyncEnumerable()` before filtering, or filter inside the procedure. `FromSql` with an interpolated string turns `{branchId}` into a parameter, so it is not injectable.

### Q96

**Question:** Which statement about `SaveChangesAsync()` compared with `SaveChanges()` is correct?

- [ ] It makes SQL Server execute the generated `INSERT` and `UPDATE` statements faster
- [ ] It lets several `SaveChangesAsync` calls run in parallel safely on one context
- [x] It releases the request thread during database I/O, which improves server throughput
- [ ] It skips the implicit transaction, so multi-row saves must be wrapped manually

**Explanation:** Async frees the thread while waiting on I/O, so a web server handles more concurrent requests; the database work itself is unchanged. Both methods wrap the save in a transaction if none exists, and a context still cannot run two operations at once.

### Q97

**Question:** The context is registered with `sql => sql.EnableRetryOnFailure()`. A repayment service calls `db.Database.BeginTransactionAsync()` directly, then two `SaveChangesAsync()` calls and `CommitAsync()`. What happens?

- [ ] It works; the strategy retries each `SaveChangesAsync` on its own inside the open transaction
- [ ] It works; EF turns off retries for that context while the user transaction is open
- [x] It throws; the transaction must run inside `CreateExecutionStrategy().ExecuteAsync(...)`
- [ ] It works, but a transient error commits the first save and rolls back only the second

**Explanation:** A retrying execution strategy cannot replay part of a user-initiated transaction, so EF Core throws `InvalidOperationException`. Wrapping the whole unit (begin, saves, commit) in the strategy lets EF retry the full transaction.

### Q98

**Question:** `LoanEntry.RowVersion` is mapped with `IsRowVersion()`. Officer A opens the edit form; officer B then saves a change to the same loan; officer A submits. What does this handler do?

```csharp
var loan = await db.LoanEntries.SingleAsync(l => l.Id == dto.Id);
loan.PrincipalAmount = dto.PrincipalAmount;
await db.SaveChangesAsync();
```

- [x] It overwrites B's change, because the token compared is the one just loaded
- [ ] It throws `DbUpdateConcurrencyException`, because B's save changed the row
- [ ] It blocks until B's transaction ends, because rowversion takes an update lock
- [ ] It saves A's change and merges B's other changed columns into the same row

**Explanation:** The `WHERE RowVersion = @p` check uses the entity's original value, which here comes from the fresh load in this request, so it matches. The value the user saw must round-trip in the DTO and be set as `OriginalValue` for the conflict to be detected.

### Q99

**Question:** A nightly interest-posting job updates `OutstandingBalance` and occasionally gets `DbUpdateConcurrencyException` because a teller posted a repayment at the same moment. Which resolution is most appropriate?

- [ ] Client wins: copy the database values into `OriginalValues` and save again unchanged
- [ ] Database wins: reload the entry and skip the interest posting for that loan tonight
- [ ] Prevent it by running the whole job under `SERIALIZABLE` without any token checks
- [x] Retry: re-read the loan, re-apply the interest rule to the new balance, then save

**Explanation:** For automated processes, re-reading and re-applying the business rule produces a correct balance. Client wins would overwrite the teller's repayment, and database wins silently drops the interest.

### Q100

**Question:** Which statement about EF6 versus EF Core is correct?

- [ ] EF6 batches the `INSERT` statements from one `SaveChanges` into a few round trips
- [x] EF Core 3.0+ throws when a `Where` predicate cannot be translated to SQL
- [ ] EF Core lazy-loads `virtual` navigation properties by default, like EF6 does
- [ ] EF Core can still load an EDMX model through its optional designer package

**Explanation:** EF Core 1.x–2.x silently evaluated untranslatable parts on the client; EF Core 3.0+ throws instead (only the final projection may run client-side). EF6 sends one statement per row, EF Core lazy loading is opt-in, and EF Core has no EDMX support.

### Q101

**Question:** On EF Core 8, which requirement is the strongest reason to write raw SQL instead of LINQ?

- [x] A statement needing `SUM() OVER (... ROWS UNBOUNDED PRECEDING)` plus `OPTION (RECOMPILE)`
- [ ] A paged loan grid filtered by branch and status, projected into a small list-item DTO
- [ ] Marking every matured active loan as overdue without loading the rows into memory
- [ ] Inserting a repayment together with its foreign key to the parent loan entry

**Explanation:** Framed window functions and query hints are not translated by EF Core LINQ, so raw SQL (for example `SqlQuery<T>`) is justified. A filtered grid and an insert are standard LINQ work, and EF Core 7+ `ExecuteUpdateAsync` handles the set-based update.

### Q102

**Question:** A loan search is slow. The EF log shows `WHERE [l].[LoanNumber] = @p0` with `@p0 nvarchar(4000)`, the column is `varchar(30)` with an index, and the plan shows an index scan with `CONVERT_IMPLICIT`. What is the fix?

- [ ] Add `AsNoTracking()` so that EF stops sending the parameter as Unicode text
- [ ] Add `AsSplitQuery()` so the predicate is sent to SQL Server as a separate query
- [x] Map the property with `IsUnicode(false)` and `HasMaxLength(30)` to match the column
- [ ] Add another non-clustered index on `LoanNumber` that uses an `nvarchar` collation

**Explanation:** EF defaults strings to `nvarchar`; comparing a `varchar` column with an `nvarchar` parameter converts the column side and prevents an efficient seek. Correct column mapping makes the parameter `varchar(30)`, which restores the seek.

### Q103

**Question:** A disconnected API receives only `Id`, `RowVersion` and the new `Status` for a loan. Which EF Core code updates **only** the `Status` column without loading the row first?

- [ ] Build the entity with those three values, then set `db.Entry(loan).State = EntityState.Modified`
- [ ] Build the entity with those three values, then call `db.LoanEntries.Update(loan)`
- [ ] Build the entity with those three values, then call `db.LoanEntries.Add(loan)`
- [x] Build the entity with `Id` and `RowVersion`, call `Attach(loan)`, then set `loan.Status`

**Explanation:** `Attach` marks the entity `Unchanged` and snapshots it, so the later `Status` assignment is the only detected change. `State = Modified` and `Update` mark every property modified, overwriting other columns with defaults, and `Add` attempts an `INSERT`.

### Q104

**Question:** A team audits changes by overriding `SaveChangesAsync`. They rewrite the nightly "mark overdue" job with `ExecuteUpdateAsync` on EF Core 8, and the audit rows stop appearing. Why?

- [ ] `ExecuteUpdateAsync` runs only inside an explicit transaction, so the update was rolled back
- [x] `ExecuteUpdateAsync` sends SQL directly and bypasses the change tracker and `SaveChanges`
- [ ] `ExecuteUpdateAsync` queues the update, which is flushed by the next `SaveChanges` call
- [ ] `ExecuteUpdateAsync` requires `AsNoTracking()`, otherwise it updates no rows at all

**Explanation:** `ExecuteUpdate`/`ExecuteDelete` execute immediately as set-based SQL without loading entities, so `SaveChanges` overrides, interceptors and concurrency tokens are not involved. Auditing must move to the database (triggers, temporal tables) or be done explicitly.

### Q105

**Question:** A `Repayment` table uses `Id uniqueidentifier DEFAULT NEWID()` as its clustered primary key and receives heavy inserts. What problem does this cause?

- [x] Random inserts split pages, and the wide key is repeated in every non-clustered index
- [ ] Inserts all compete for the last page of the index, creating a hotspot on a single page
- [ ] SQL Server cannot cluster on `uniqueidentifier`, so the table silently becomes a heap
- [ ] Non-clustered indexes store a RID instead of the key, so every lookup reads the heap

**Explanation:** Random GUIDs insert all over the B-tree, splitting pages, and the clustering key is the row locator in every non-clustered index. The last-page hotspot is the opposite pattern, caused by ever-increasing keys; `NEWSEQUENTIALID()` or an `int` clustered key avoids the problem.

### Q106

**Question:** Which index lets SQL Server **seek**, avoid key lookups **and** avoid a sort for this query?

```sql
SELECT LoanNumber, OutstandingBalance, Status
FROM dbo.LoanEntry
WHERE BranchId = @BranchId AND Status = 1
ORDER BY LoanNumber;
```

- [ ] `(BranchId, Status) INCLUDE (LoanNumber)`
- [ ] `(LoanNumber) INCLUDE (BranchId, Status, OutstandingBalance)`
- [x] `(BranchId, Status, LoanNumber) INCLUDE (OutstandingBalance)`
- [ ] `(BranchId, Status, OutstandingBalance) INCLUDE (LoanNumber)`

**Explanation:** Equality columns first allow the seek, `LoanNumber` next keeps rows in the required order, and the `INCLUDE` covers the remaining column. The first option lacks `OutstandingBalance` (key lookups), the second cannot seek, and the last needs a sort.

### Q107

**Question:** `LoanEntry` has a non-clustered index on `CreatedDate`. Which predicate lets SQL Server use an index seek to find loans created in 2026?

- [ ] `WHERE DATEFROMPARTS(YEAR(CreatedDate), 1, 1) = '20260101'`
- [ ] `WHERE CONVERT(varchar(4), CreatedDate, 112) = '2026'`
- [ ] `WHERE DATEDIFF(year, CreatedDate, '2026-01-01') = 0`
- [x] `WHERE CreatedDate >= '20260101' AND CreatedDate < '20270101'`

**Explanation:** Wrapping the column in a function makes the predicate non-SARGable, so the optimizer must scan and evaluate every row. A half-open range on the bare column can seek, and it also handles time portions correctly.

### Q108

**Question:** A frequent query filters `WHERE BranchId = @b AND Status = 1 AND CreatedDate >= @from`. Which composite index lets SQL Server seek on all three predicates?

- [ ] `(BranchId, CreatedDate, Status)`
- [x] `(BranchId, Status, CreatedDate)`
- [ ] `(CreatedDate, BranchId, Status)`
- [ ] `(Status, CreatedDate, BranchId)`

**Explanation:** Equality columns go first and the range column last; once a key column is used for a range, later key columns can only be residual filters. Putting `CreatedDate` in the middle or first stops `Status` or `BranchId` from being used for seeking.

### Q109

**Question:** In the actual execution plan of an overdue-loans procedure, a Nested Loops join with a Key Lookup shows **Estimated rows: 1** and **Actual rows: 400,000**. What is the best interpretation?

- [ ] The plan is fine; estimates only change the relative cost percentages that SSMS displays
- [ ] Nested Loops is the wrong operator here, so add a hash join hint to fix the query for good
- [ ] The missing-index suggestion explains it, so create that index exactly as it is shown
- [x] The optimizer picked the plan from a bad row estimate, so check statistics and sniffing

**Explanation:** Plan choices (join type, lookups, memory grants) follow cardinality estimates; a 1-versus-400,000 gap usually comes from stale statistics, parameter sniffing, table variables or non-SARGable predicates. Fixing the estimate fixes the plan, while a hint or blindly created index only treats the symptom.

### Q110

**Question:** While a 20-second loan export runs, `sys.dm_exec_requests` shows `wait_type = ASYNC_NETWORK_IO`, low CPU and no blocking session. What is the most likely cause?

- [x] The application is consuming the result set slowly, for example loading a huge row set
- [ ] Another session holds locks on `LoanEntry`, so the export is waiting for them to clear
- [ ] SQL Server is reading data pages from disk because the buffer pool is under pressure
- [ ] The query is running in parallel and the threads are waiting for each other to finish

**Explanation:** `ASYNC_NETWORK_IO` means SQL Server has rows ready and is waiting for the client to fetch them. Blocking shows as `LCK_M_*`, disk reads as `PAGEIOLATCH_*`, and parallelism as `CXPACKET`/`CXCONSUMER`.

### Q111

**Question:** A report should list every loan with its total non-reversed repayments, showing 0 for loans that have none. What does this query return?

```sql
SELECT l.LoanNumber, COALESCE(SUM(r.Amount), 0) AS TotalPaid
FROM dbo.LoanEntry l
LEFT JOIN dbo.Repayment r ON r.LoanEntryId = l.Id
WHERE r.IsReversed = 0
GROUP BY l.LoanNumber;
```

- [ ] Every loan, with `TotalPaid = 0` for the loans that have no repayment rows
- [ ] Every loan, with `TotalPaid = NULL` for the loans that have no repayment rows
- [x] Only loans that have at least one non-reversed repayment; the others are missing
- [ ] An error, because `COALESCE` cannot wrap an aggregate inside a grouped query

**Explanation:** For loans without repayments, `r.IsReversed` is `NULL`, and the `WHERE` filter removes those rows, effectively turning the outer join into an inner join. Moving `r.IsReversed = 0` into the `ON` clause keeps every loan.

### Q112

**Question:** A month-end procedure chains five CTEs, two of them referenced twice, and the actual plan shows wildly wrong row estimates in the middle steps. What is the most effective first change?

- [ ] Leave it as is, since each CTE is materialized once and its result is cached for reuse
- [x] Materialize the intermediate steps into `#temp` tables, which get their own statistics
- [ ] Replace the CTEs with table variables, which get full column statistics on each step
- [ ] Add `OPTION (MAXRECURSION 0)` so that the optimizer evaluates each CTE more fully

**Explanation:** CTEs are inline query definitions, not materialized results, so a CTE referenced twice is usually evaluated twice and estimates compound. Temp tables have column statistics and can be indexed; table variables do not get column statistics.

### Q113

**Question:** A loan has repayments of 2,000 on 10 January, then 1,000 and 500 both on 10 February. What does `CumulativePaid` show for the two February rows?

```sql
SELECT PaidDate, Amount,
       SUM(Amount) OVER (PARTITION BY LoanEntryId ORDER BY PaidDate) AS CumulativePaid
FROM dbo.Repayment
WHERE LoanEntryId = 42;
```

- [x] 3,500 on both rows, because the default frame treats same-date rows as peers
- [ ] 3,000 and 3,500, because the default frame accumulates row by row in order
- [ ] 1,500 on both rows, because the sum restarts for each distinct `PaidDate`
- [ ] 2,000 on both rows, because peer rows are excluded from the default frame

**Explanation:** With `ORDER BY` and no frame, the default is `RANGE UNBOUNDED PRECEDING`, which includes all peers with the same `PaidDate`. Use `ROWS UNBOUNDED PRECEDING` with a unique tie-breaker (`ORDER BY PaidDate, Id`) for a true row-by-row running balance.

### Q114

**Question:** Within one branch, the outstanding balances in descending order are 500,000, 450,000, 450,000 and 300,000. What do `RANK()` and `DENSE_RANK()` return for the 300,000 loan?

- [ ] `RANK()` = 3 and `DENSE_RANK()` = 3
- [ ] `RANK()` = 4 and `DENSE_RANK()` = 4
- [ ] `RANK()` = 3 and `DENSE_RANK()` = 4
- [x] `RANK()` = 4 and `DENSE_RANK()` = 3

**Explanation:** Both give the tied rows rank 2; `RANK()` then leaves a gap (next is 4), while `DENSE_RANK()` continues without gaps (next is 3). `ROW_NUMBER()` would also give 4, but with an arbitrary order between the tied rows.

### Q115

**Question:** What is the problem with this legacy "latest valuation per property" query?

```sql
SELECT d.*
FROM dbo.PropertyBalanceDetail d
JOIN (SELECT PropertyId, MAX(ValuationDate) AS MaxDate
      FROM dbo.PropertyBalanceDetail GROUP BY PropertyId) m
  ON m.PropertyId = d.PropertyId AND m.MaxDate = d.ValuationDate;
```

- [ ] It skips properties that have only a single valuation row in the table
- [x] It returns several rows for a property when two valuations share the latest date
- [ ] It returns the earliest valuation, because `MAX` on dates picks the oldest one
- [ ] It fails, because a derived table with `GROUP BY` cannot appear inside a join

**Explanation:** Joining back on the maximum date matches every row with that date, so ties produce duplicates. `ROW_NUMBER()` ordered by `ValuationDate DESC, Id DESC` (or `CROSS APPLY TOP (1)` with the same order) returns exactly one row.

### Q116

**Question:** A query finds repayments that share the same `LoanEntryId` and `ReceiptNo` in production, apparently from double-submitted forms. What is the right course of action?

- [ ] Delete every row with `ROW_NUMBER() > 1` immediately, then add a unique constraint
- [ ] Add a unique constraint now; SQL Server removes existing duplicates while creating it
- [x] Assess the impact on balances, reverse via business transactions, then add a unique key
- [ ] Soft-delete the duplicate receipts so reports hide them, leaving the balances untouched

**Explanation:** Duplicate financial transactions may already have changed balances, GL postings or statements, so they must be investigated and corrected with an audit trail. Creating a unique constraint fails while duplicates exist (it does not remove them), and an idempotency key should stop new ones.

### Q117

**Question:** Which statement about `TRUNCATE TABLE` in SQL Server is correct?

- [x] It can be rolled back inside an explicit transaction, and it resets identity to the seed
- [ ] It fires the table's `DELETE` triggers, but it logs less than an equivalent `DELETE`
- [ ] It works on a table referenced by a foreign key as long as no child rows point to it
- [ ] It cannot be rolled back at all, because page deallocations are never written to the log

**Explanation:** `TRUNCATE` logs page and extent deallocations, so it is transactional and can be rolled back; it also resets identity. It does not fire triggers and is refused on any table referenced by a foreign key, even if no child rows exist.

### Q118

**Question:** `dbo.Repayment` has `Id bigint IDENTITY(1,1)` and contains rows up to `Id = 950`. A DBA runs `DBCC CHECKIDENT ('dbo.Repayment', RESEED, 1000);`. What `Id` does the next insert get?

- [ ] 951
- [ ] 1000
- [ ] 1, because a reseed restarts the column at its original seed
- [x] 1001

**Explanation:** For a table that has had rows (and was not truncated), the next value is the new reseed value plus the increment. Only for a new or just-truncated table is the reseed value itself used.

### Q119

**Question:** `LoanCollateral.LoanEntryId` has a foreign key to `LoanEntry(Id)` with `ON DELETE NO ACTION`, and no other index. Deleting a single cancelled loan application takes seconds and blocks other users. What is the most likely cause?

- [ ] `NO ACTION` locks the whole child table for the full duration of each parent delete by design
- [x] SQL Server does not auto-index foreign keys, so each delete scans `LoanCollateral` for references
- [ ] The foreign key is untrusted, so SQL Server re-validates every existing child row on each delete
- [ ] Foreign keys always run their checks after the transaction commits, so the delete waits

**Explanation:** Creating a foreign key does not create an index on the child column, so verifying that no child row references the deleted parent requires a scan, which is slow and takes many locks. An index on `LoanEntryId` turns the check into a seek.

### Q120

**Question:** Repayment posting updates `LoanEntry` and then `Installment`; the interest-accrual job updates `Installment` and then `LoanEntry` for the same loans. Error 1205 appears every night. What is the most effective fix?

- [ ] Add `WITH (NOLOCK)` to both `UPDATE` statements so that they stop taking locks
- [ ] Raise both transactions to `SERIALIZABLE` so they hold their locks until commit
- [x] Make both code paths update the tables in the same order, and retry 1205 victims
- [ ] Increase `LOCK_TIMEOUT` so the waiting session eventually acquires the lock

**Explanation:** This is a classic opposite-access-order deadlock; a consistent order removes the cycle, and retrying the rolled-back victim covers the rare remaining cases. `NOLOCK` does not apply to the locks an `UPDATE` takes, `SERIALIZABLE` adds locks, and a timeout cannot break a cycle the lock monitor already resolves.

### Q121

**Question:** A DBA enables `READ_COMMITTED_SNAPSHOT` on the loan database. Which statement about the effect is correct?

- [x] Statements read the last committed row versions, so readers no longer wait for writers
- [ ] Readers now behave like `NOLOCK`, so reports may see uncommitted repayment amounts
- [ ] Re-reading the same row inside one transaction now always returns the same value as before
- [ ] Two sessions updating the same loan row no longer block each other at all

**Explanation:** RCSI uses row versions in tempdb to give each statement a consistent view of committed data, so readers and writers stop blocking each other. It is statement-level, so non-repeatable reads remain possible, and writers still block writers.

### Q122

**Question:** Under `READ COMMITTED`, two sessions can both run `IF NOT EXISTS (active pledge for property) INSERT ...` and pledge the same property to two active loans. What gives the strongest guarantee against this?

- [ ] Wrap the check and the insert in one explicit transaction at `READ COMMITTED`
- [ ] Run the check and the insert inside one transaction at `SNAPSHOT` isolation
- [ ] Add `WITH (NOLOCK)` to the check so that it also sees in-flight inserts
- [x] Add a filtered unique index on `PropertyId` with `WHERE IsActive = 1`

**Explanation:** A constraint holds regardless of isolation level or code path. A `READ COMMITTED` transaction releases shared locks after reading, and `SNAPSHOT` reads a version without range locks, so both still allow the race (as does `NOLOCK`); `UPDLOCK, HOLDLOCK` on the check would also work but depends on every caller using it.

### Q123

**Question:** Inside one transaction, an interest calculation reads a loan balance of NPR 100,000. A teller's repayment then commits, and the same transaction reads the balance again and gets NPR 90,000. Which anomaly is this?

- [ ] A dirty read
- [x] A non-repeatable read
- [ ] A phantom read
- [ ] A lost update

**Explanation:** The same row read twice returned different committed values, which `READ COMMITTED` allows and `REPEATABLE READ`, `SERIALIZABLE` or `SNAPSHOT` prevent. A dirty read involves uncommitted data, and a phantom involves rows appearing in or disappearing from a range.

### Q124

**Question:** `usp_GetLoansByBranch` runs `SELECT Id, LoanNumber, OutstandingBalance FROM dbo.LoanEntry WHERE BranchId = @BranchId` with an index on `BranchId` only. After a restart it is fast for small branches but takes minutes for head office; the plan shows `ParameterCompiledValue = 87`. What is the most durable fix?

- [ ] Schedule `DBCC FREEPROCCACHE` every night so a new plan is compiled each morning
- [ ] Add `WITH (NOLOCK)` so that the large branch is no longer slowed by locking
- [x] Make the index cover the query with `INCLUDE (LoanNumber, OutstandingBalance)`
- [ ] Rebuild every index nightly so that the procedure always gets the best plan

**Explanation:** The plan compiled for a small branch uses key lookups, which are disastrous for 2 million rows; a covering index removes the lookups so one plan suits every branch. Clearing the plan cache or rebuilding indexes only forces a recompile, and the problem returns with the next unlucky first call.

### Q125

**Question:** `sys.dm_exec_procedure_stats` shows procedure A averaging 2 seconds over 50 calls a day, and procedure B averaging 40 ms over 200,000 calls a day. Server CPU is the bottleneck. Which should you optimize first?

- [x] Procedure B, because its total cost across all calls is far larger
- [ ] Procedure A, because its average duration per call is fifty times higher
- [ ] Neither, because adding `WITH RECOMPILE` to both procedures is enough
- [ ] Procedure A, because 40 ms is too fast to improve meaningfully

**Explanation:** B consumes about 8,000 seconds a day versus about 100 for A, so small per-call savings on B matter far more. For high-volume procedures, optimize total cost and plan stability; `WITH RECOMPILE` on a hot procedure would add CPU.

### Q126

**Question:** A team rebuilds fragmented indexes every night and notices that a slow loan query becomes fast right after each rebuild. What is the most likely explanation?

- [ ] Defragmented leaf pages are much faster to read on the server's SSD storage
- [ ] The rebuild clears the buffer pool, so the query no longer reads stale pages
- [ ] Rebuilding and reorganizing both refresh statistics, but only rebuild resets plans
- [x] The rebuild refreshes statistics with a full scan, which corrects the row estimates

**Explanation:** `ALTER INDEX ... REBUILD` updates the index's statistics with a full scan, which triggers recompilation with better estimates; often that, not the defragmentation, is the gain. `REORGANIZE` does not update statistics, and logical order matters little on SSDs.

### Q127

**Question:** A loan export API pages with `OFFSET (@Page - 1) * 50 ROWS FETCH NEXT 50 ROWS ONLY`, and page 5,000 is very slow. Why, and what does keyset pagination change?

- [ ] `OFFSET` re-sorts the whole table on each call; keyset caches the sort order in tempdb
- [x] `OFFSET` reads and discards all skipped rows; keyset seeks directly past the last row seen
- [ ] `OFFSET` locks every skipped row; keyset reads those rows under snapshot isolation instead
- [ ] `OFFSET` cannot use any index; keyset forces the right index through a table hint

**Explanation:** Page 5,000 still reads about 250,000 rows before returning 50, while a keyset predicate on `(CreatedDate, Id)` with a matching index seeks straight to the next page. The trade-off is that keyset pagination cannot jump directly to an arbitrary page number.

### Practical

**Question:** The query must return exactly one valuation per property: the latest `ValuationDate`, and the highest `Id` when dates are equal. Which window expression should replace `<expr>`?

```sql
WITH Ranked AS
(
    SELECT d.*, <expr> AS rn
    FROM dbo.PropertyBalanceDetail AS d
)
SELECT * FROM Ranked WHERE rn = 1;
```

- [ ] `RANK() OVER (PARTITION BY PropertyId ORDER BY ValuationDate DESC, Id ASC)`
- [ ] `ROW_NUMBER() OVER (PARTITION BY ValuationDate ORDER BY PropertyId, Id DESC)`
- [x] `ROW_NUMBER() OVER (PARTITION BY PropertyId ORDER BY ValuationDate DESC, Id DESC)`
- [ ] `ROW_NUMBER() OVER (PARTITION BY PropertyId ORDER BY Id DESC, ValuationDate DESC)`

**Explanation:** Partitioning by `PropertyId` and ordering by date then `Id` descending picks the required row deterministically. The `RANK` option breaks date ties toward the lowest `Id`, partitioning by date mixes properties, and ordering by `Id` first ignores the valuation date.
