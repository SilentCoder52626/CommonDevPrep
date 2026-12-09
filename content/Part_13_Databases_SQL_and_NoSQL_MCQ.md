# Part 13 – Databases: SQL and NoSQL: Interview multiple-choice questions

### Q369

**Question:** A table is defined as `Installment(LoanEntryId, InstallmentNo, DueDate, DueAmount, CustomerName)` with the primary key `(LoanEntryId, InstallmentNo)`. `CustomerName` is determined by `LoanEntryId` alone. Which normal form does the table break first?

- [ ] First normal form, because `CustomerName` is not an atomic value
- [x] Second normal form, because a non-key column depends on only part of the composite key
- [ ] Third normal form, because `CustomerName` depends on another non-key column
- [ ] None, because `CustomerName` is a historical snapshot and may be copied

**Explanation:** 2NF requires every non-key column to depend on the whole composite key; `CustomerName` depends only on `LoanEntryId`. It is not a 3NF (transitive) problem, because the determinant is part of the key, not a non-key column.

### Q370

**Question:** In SQL Server, `Customer.PanNo` is optional, and you add `CONSTRAINT UQ_Customer_PanNo UNIQUE (PanNo)`. What happens when several customers without a PAN are inserted?

- [ ] All inserts succeed, because two `NULL` values are never equal to each other
- [ ] Creating the constraint fails, because unique columns must be declared `NOT NULL`
- [x] The second insert with a `NULL` PAN fails with a duplicate key error
- [ ] The inserts succeed, but the constraint is silently disabled for those rows

**Explanation:** A SQL Server unique constraint allows only one `NULL`; to allow many, use a filtered unique index `WHERE PanNo IS NOT NULL`. The "NULLs are never equal" behaviour is PostgreSQL's, not SQL Server's.

### Q371

**Question:** A procedure runs `BEGIN TRANSACTION`, inserts a `Repayment`, then updates `LoanEntry`, then `COMMIT`. `SET XACT_ABORT` is **OFF** and there is no `TRY...CATCH`. The `UPDATE` fails a `CHECK` constraint. What is the most likely result?

- [ ] Both statements are rolled back, because a transaction is always all or nothing
- [ ] The whole batch stops and the transaction is left open until the connection closes
- [ ] SQL Server retries the `UPDATE` once before rolling back the whole transaction
- [x] The `INSERT` is committed while the `UPDATE` is not, because only that statement was aborted

**Explanation:** With `XACT_ABORT OFF`, many run-time errors abort only the current statement; execution continues and `COMMIT` keeps the insert, breaking atomicity. `SET XACT_ABORT ON` (or `TRY...CATCH` with rollback) makes any error roll back the whole transaction.

### Q372

**Question:** Which statement about SQL Server data types for a loan ledger is correct?

- [x] `money` is exact, but `money * money` returns `money`, so chained interest steps keep only 4 decimals
- [ ] `float` is fine for amounts as long as the totals are rounded to 2 decimals for display
- [ ] `datetime` beats `datetime2` for timestamps because it stores time with finer precision
- [ ] Random `NEWID()` values make good clustered keys because they spread inserts and avoid page splits

**Explanation:** `money` truncates intermediate results to 4 decimal places, so `decimal(19,4)` (with more scale for rates) is preferred. `float` cannot represent 0.1 exactly, `datetime` is coarser (about 3 ms) than `datetime2`, and random GUIDs as clustered keys cause page splits.

### Q373

**Question:** Loan 7 has three `Penalty` rows, and `Amount` is `NULL` in all three. What does this return?

```sql
SELECT COUNT(*), COUNT(Amount), SUM(Amount)
FROM dbo.Penalty
WHERE LoanEntryId = 7;
```

- [ ] `3, 3, 0`
- [x] `3, 0, NULL`
- [ ] `3, 0, 0`
- [ ] `0, 0, NULL`

**Explanation:** `COUNT(*)` counts rows, `COUNT(Amount)` counts non-null values, and `SUM` over only NULLs returns `NULL`, not 0. Wrap it in `COALESCE(SUM(Amount), 0)` when the report needs zero.

### Q374

**Question:** What happens with this query?

```sql
SELECT   CustomerId, SUM(DueAmount) AS OverdueTotal
FROM     dbo.OverdueInstallment
GROUP BY CustomerId
HAVING   OverdueTotal > 100000;
```

- [ ] It works, because `HAVING` is evaluated after the `SELECT` list
- [ ] It fails, and the condition must be moved into the `WHERE` clause
- [x] It fails: the alias is unknown in `HAVING`, so repeat `SUM(DueAmount)`
- [ ] It works only if `OverdueTotal` is also added to the `GROUP BY` list

**Explanation:** Logically `HAVING` runs before `SELECT`, so a `SELECT` alias is unknown there (it is usable only in `ORDER BY`). `WHERE` cannot contain aggregates at all, so moving the condition there is also an error.

### Q375

**Question:** `Repayment.LoanEntryId` is nullable and one row has `NULL` there. What does this query return?

```sql
SELECT l.LoanEntryId
FROM   dbo.LoanEntry l
WHERE  l.LoanEntryId NOT IN (SELECT r.LoanEntryId FROM dbo.Repayment r);
```

- [ ] Loans with no repayment, because `NOT IN` ignores the `NULL` value
- [ ] Every loan, because a comparison with `NULL` counts as not equal
- [ ] An error, because the subquery may not return a `NULL` value
- [x] No rows, because `x <> NULL` is UNKNOWN for every loan

**Explanation:** `NOT IN` expands to `x <> a AND x <> b AND x <> NULL`; the last term is UNKNOWN, so no row qualifies. `NOT EXISTS` with a correlated predicate gives the intended anti-join and is NULL-safe.

### Q376

**Question:** A customer statement combines repayments from the current and archive tables with `UNION`, selecting `LoanEntryId, PaidAtUtc, Amount`. A customer made two NPR 5,000 repayments recorded with the same timestamp. What is the effect?

- [x] The two repayments collapse into one row, so the statement total is understated by NPR 5,000
- [ ] Both rows are kept, because `UNION` only removes rows that come from different tables
- [ ] The query fails, because `UNION` requires a unique key in each input
- [ ] Both rows are kept, but they come back in random order compared with `UNION ALL`

**Explanation:** `UNION` removes duplicate rows across the whole result, including duplicates within one branch, so identical rows merge. For disjoint or legitimately repeating data, use `UNION ALL`, which also avoids the sort or hash step.

### Q377

**Question:** You create an indexed view `vw_BranchOutstanding` (with `SCHEMABINDING` and a unique clustered index) on SQL Server **Standard Edition**. The dashboard query still scans `LoanEntry`. Why?

- [ ] The view's rows are refreshed only by a nightly job, so the optimizer avoids stale data
- [x] Outside Enterprise Edition the optimizer does not match it; the query must use `WITH (NOEXPAND)`
- [ ] Indexed views store no data, so they are always expanded into the base tables
- [ ] The clustered index on a view is used only for writes, never for reads

**Explanation:** Indexed views are persisted and maintained in the same transaction as base-table writes, but automatic view matching is an Enterprise (and Azure SQL) feature. Elsewhere you must reference the view with `NOEXPAND` to read its stored rows.

### Q378

**Question:** A report calls the scalar function `dbo.fn_PaidAmount(i.Id)` for 200,000 installments on a database at compatibility level 140. It is slow and runs serially. What is the best rewrite?

- [ ] Turn it into a multi-statement TVF so it can be joined with `CROSS APPLY`
- [ ] Turn it into a stored procedure and call it from the `SELECT` list
- [x] Turn it into an inline TVF (`RETURNS TABLE AS RETURN SELECT ...`) used with `CROSS APPLY`
- [ ] Keep it as a scalar function but wrap the report query in a view

**Explanation:** An inline TVF is expanded into the calling query like a parameterized view, so it can use indexes, real statistics and a parallel plan. A multi-statement TVF gets a fixed row estimate, procedures cannot be called inside `SELECT`, and a view does not change how the scalar UDF runs.

### Q379

**Question:** An audit trigger on `LoanEntry` is written as below. A nightly job runs one `UPDATE` that changes the status of 3,000 loans. What happens?

```sql
CREATE TRIGGER dbo.trg_LoanEntry_Audit ON dbo.LoanEntry AFTER UPDATE AS
BEGIN
    DECLARE @Id int, @Status varchar(20);
    SELECT @Id = Id, @Status = Status FROM inserted;
    INSERT dbo.LoanStatusHistory (LoanEntryId, NewStatus) VALUES (@Id, @Status);
END;
```

- [ ] The trigger fires 3,000 times, once per row, and writes 3,000 history rows
- [ ] The `UPDATE` fails, because `inserted` may hold only one row in a variable assignment
- [ ] The trigger is skipped, because multi-row updates do not fire `AFTER` triggers
- [x] The trigger fires once and writes a single history row for an arbitrary loan

**Explanation:** Triggers fire once per statement, and `inserted` holds all affected rows; assigning to variables keeps just one arbitrary row. Write the trigger set-based: `INSERT ... SELECT` from `inserted` joined to `deleted`.

### Q380

**Question:** Two sessions run the same `MERGE` (no table hints, `READ COMMITTED`) at the same moment to upsert a valuation for a collateral that has no row yet. A unique index exists on `(CollateralId, ValuationDate)`. What can happen?

- [x] Both see no matching row and insert; one fails with a duplicate key error
- [ ] Nothing bad, because a single `MERGE` statement cannot race with another `MERGE`
- [ ] SQL Server serializes all `MERGE` statements on the same table automatically
- [ ] The second session silently updates the first row, because `MERGE` re-checks matches

**Explanation:** Being one statement makes `MERGE` atomic, not isolated: under `READ COMMITTED` both sessions can read "no row" before either inserts. `WITH (HOLDLOCK)` (or `UPDLOCK, SERIALIZABLE` on an update-then-insert) takes a key-range lock so the second session waits.

### Q381

**Question:** A nightly job loops a `FAST_FORWARD` cursor over 200,000 overdue installments and runs one `UPDATE` per row to set a 2% penalty. It is rewritten as a single `UPDATE ... WHERE DueDate < @AsOfDate AND Status = 'Unpaid'`. Why is the rewrite usually much faster?

- [ ] Set-based statements bypass the transaction log, so far less is written to disk
- [x] One statement lets the optimizer pick the access path and parallelism, avoiding 200,000 separate executions
- [ ] The cursor was slow only because it was not declared `STATIC`; a static cursor would match it
- [ ] A `WHILE` loop with `SELECT TOP 1 ... ORDER BY Id` would be just as fast as the single `UPDATE`

**Explanation:** Row-by-row code pays per-statement overhead (plan lookup, lock work, log flushes) 200,000 times and is fixed to single-row access. The set-based `UPDATE` is still fully logged; a `WHILE` loop with `TOP 1` is just a cursor in disguise.

### Q382

**Question:** A loan search procedure uses `WHERE (@BranchId IS NULL OR BranchId = @BranchId) AND (@CustomerId IS NULL OR CustomerId = @CustomerId) AND ...`. It is slow for most filter combinations. Which fix is best for a busy search screen?

- [ ] Replace each predicate with `ISNULL(@BranchId, BranchId) = BranchId` so indexes can seek
- [ ] Concatenate the supplied values into the SQL string so each search gets its own plan
- [x] Build the `WHERE` from supplied filters only and run it with parameters via `sp_executesql`
- [ ] Add a single-column index on every filter so the one cached plan can always seek

**Explanation:** Parameterized dynamic SQL gives each filter combination its own SQL text and cached plan, without injection risk. The `ISNULL` form is still not SARGable and drops `NULL` rows, and concatenating values opens SQL injection and floods the plan cache.

### Q383

**Question:** `LoanEntry` is a system-versioned temporal table with a `ModifiedBy` column that the application sets on every write. An auditor asks what loan 1001 looked like on 31 March, and who deleted it last week. Which statement is true?

- [ ] Both answers come from the period columns, which record the login of every change
- [ ] Enabling Change Data Capture would answer the "who" question, because CDC records the user
- [ ] Change Tracking keeps every old row version, so it can replace the temporal history table
- [x] `FOR SYSTEM_TIME AS OF` answers the first, but the history keeps the last modifier, not the deleter

**Explanation:** Temporal tables store row versions with UTC periods but not who made a delete; the last history row shows the previous `ModifiedBy`. CDC and Change Tracking do not record users either, so use an audit table or soft delete for "who and why".

### Q384

**Question:** `Repayment` (500 million rows) is partitioned by month on `PaymentDate`. The most frequent query is `SELECT ... FROM Repayment WHERE LoanEntryId = 1001`. What is the effect of partitioning on that query?

- [x] No gain: with no `PaymentDate` filter, every partition must be searched
- [ ] Partition elimination limits it to one partition, so it reads one month of data
- [ ] Each partition is scanned on its own thread, so it speeds up in line with the partition count
- [ ] The query fails, because queries on a partitioned table must filter on the partition column

**Explanation:** Partition elimination works only when the `WHERE` clause filters on the partition column. Partitioning mainly helps data management (switching old months out, per-partition maintenance); OLTP lookups still need a proper index on `LoanEntryId`.

### Q385

**Question:** `LoanDb` uses the `FULL` recovery model with a nightly full backup, a 4-hourly differential and log backups every 15 minutes, all on another server. The data and log disks are destroyed together. Which statement is correct?

- [ ] With the `SIMPLE` model the same schedule would still allow restore to any point in time
- [x] Up to about 15 minutes of committed transactions can be lost, since no tail-log backup is possible
- [ ] Log backups are optional here, because each full backup already truncates the transaction log
- [ ] Running `RESTORE VERIFYONLY` nightly proves the backups restore cleanly and measures the RTO

**Explanation:** RPO is bounded by the log-backup interval when the log cannot be backed up after the failure. `SIMPLE` has no log backups, a full backup does not truncate the log, and `VERIFYONLY` only checks readability, not consistency or restore time.

### Q386

**Question:** A bank runs a synchronous-commit availability group in its primary data centre and an asynchronous replica in the DR site. The whole primary site is lost and you fail over to the DR replica. What should the team expect?

- [ ] No data loss, because every replica in an availability group commits at the same moment
- [ ] No data loss, because the DR replica also acts as a backup of all previous versions
- [x] The last seconds of committed transactions may be missing, so payments must be reconciled
- [ ] The failover is automatic, because asynchronous replicas support automatic failover too

**Explanation:** Asynchronous commit does not wait for the DR replica, so a forced failover can lose recently committed work. Replicas are not backups (a bad `DELETE` replicates instantly), and automatic failover requires synchronous commit.

### Q387

**Question:** You must rename `LoanEntry.Rate` to `InterestRate` with zero downtime. The app is deployed as a rolling update, so old and new versions run side by side for a while. What is the safest approach?

- [ ] Run `sp_rename` in the same release, because a rename is a quick metadata-only change
- [ ] Let `Database.Migrate()` at app startup apply an EF Core `RenameColumn` migration
- [ ] Drop and re-add the column with `ONLINE = ON` so readers are not blocked during the change
- [x] Add `InterestRate`, write both and backfill, then drop `Rate` in a later release

**Explanation:** Expand-and-contract keeps the schema compatible with both app versions during the rollout. An immediate rename breaks the old instances still reading `Rate`, whatever tool applies it; startup migrations also run on every instance without review.

### Q388

**Question:** A month-end portfolio report on the OLTP database blocks tellers posting repayments. A developer proposes adding `WITH (NOLOCK)` to the report. What is the better first step?

- [x] Enable `READ_COMMITTED_SNAPSHOT` so readers use row versions instead of shared locks
- [ ] Use `NOLOCK` anyway, since it reads uncommitted data but never skips or repeats rows
- [ ] Run the report under `SERIALIZABLE` so it reads a stable snapshot without blocking anyone
- [ ] Move the report to an async readable secondary, which is guaranteed to have zero lag

**Explanation:** RCSI removes reader/writer blocking with committed, consistent data; `NOLOCK` can skip or double-count rows during page splits, which is unacceptable in financial reports. `SERIALIZABLE` blocks more, not less, and readable secondaries can lag.

### Q389

**Question:** The fraud team wants to find customers linked through shared phone numbers, addresses or guarantors, following the links three or four hops deep. Which kind of database fits this access pattern best?

- [ ] A document store, embedding each customer's phones and addresses in one document
- [ ] A key-value store, keyed by phone number with the customer list as the value
- [x] A graph database, storing customers, phones and addresses as nodes joined by edges
- [ ] A wide-column store, partitioned by customer and clustered by phone number

**Explanation:** Multi-hop relationship traversal is what graph databases (Neo4j, Cosmos DB for Gremlin) are built for; each hop follows edges instead of running another self-join or lookup. Document and key-value stores answer one-hop lookups well but need repeated application-side queries for deeper links.

### Q390

**Question:** A lending platform keeps SQL Server as its main database. Which workload is the strongest candidate to move to a document database?

- [ ] Posting a repayment, which updates installments and writes journal lines together
- [x] Loan applications whose KYC fields differ by product and change often
- [ ] Month-end reconciliation queries that auditors write ad hoc across many tables
- [ ] The general ledger, where foreign keys and `CHECK` constraints must stop bad data

**Explanation:** Variable, document-shaped data read as one unit suits a document store. Multi-entity money movement, ad-hoc reporting and constraint-enforced ledgers are exactly where a relational system of record is stronger.

### Q391

**Question:** Which statement about the CAP theorem is correct?

- [ ] A distributed database can permanently choose "CA" and give up partition tolerance
- [ ] The "C" in CAP means the same as the "C" in ACID: declared constraints always hold
- [ ] Eventual consistency guarantees that every read sees the latest write within a fixed delay
- [x] Without a network partition, a system can be both consistent and available at once

**Explanation:** Partitions are unavoidable in a distributed system, so the C-versus-A choice is forced only while one is happening (PACELC adds the latency trade-off otherwise). CAP's C means linearizability, not ACID constraints, and eventual consistency promises convergence, not a time bound.

### Q392

**Question:** You model loans in MongoDB. Each loan has a 60-installment schedule shown with the loan, belongs to a customer who has other loans, and collects payments for up to 20 years. Which model fits best?

- [x] Embed the schedule, reference the customer with a copied name, store payments in their own collection
- [ ] Embed the schedule, the full customer document and every payment, so one read returns all data
- [ ] Store the schedule, the customer and the payments each in their own collection, joined with `$lookup`
- [ ] Embed the payments in the customer document and reference the schedule from each payment

**Explanation:** Embed what is bounded, owned and read together (the schedule); reference what is shared (the customer) or grows without limit (payments), which would bloat the document towards the 16 MB limit. Splitting everything and always using `$lookup` rebuilds a relational model without foreign keys.

### Q393

**Question:** Following the ESR rule, which compound index best serves this MongoDB query?

```js
db.loans.find({
  branchId: 12,
  status: "Disbursed",
  principalNpr: { $gte: NumberDecimal("500000") }
}).sort({ disbursedOn: -1 })
```

- [ ] `{ branchId: 1, status: 1, principalNpr: 1, disbursedOn: -1 }`
- [ ] `{ disbursedOn: -1, branchId: 1, status: 1, principalNpr: 1 }`
- [x] `{ branchId: 1, status: 1, disbursedOn: -1, principalNpr: 1 }`
- [ ] `{ principalNpr: 1, branchId: 1, status: 1, disbursedOn: -1 }`

**Explanation:** Equality fields first, then the sort field, then the range field: the index returns documents already in `disbursedOn` order and avoids a blocking in-memory `SORT`. Putting the range field before the sort key (the first option) breaks the sort order and forces that sort stage.

### Q394

**Question:** A Cosmos DB container of repayment events uses `/receivedOn` (the calendar date) as its partition key. Provisioned throughput is ample, yet writes are throttled during business hours. What is the cause?

- [ ] Dates have too many distinct values, so the container splits into too many partitions
- [x] All of today's writes land in one logical partition, which returns HTTP 429 while others idle
- [ ] Cosmos DB throttles any container whose partition key is a date, string or timestamp
- [ ] The partition key is fine, but the indexing policy indexes too many paths on each write

**Explanation:** A date key creates a hot partition: one key value receives all current writes, so one physical partition hits its RU limit. Choose a high-cardinality key that matches the hot queries, such as `/loanId`, or a synthetic key; the key cannot be changed in place.

### Q395

**Question:** A worker takes a Redis lock with `SET lock:loan:LN-125 <token> NX PX 30000` before posting a repayment, then pauses for 40 seconds during garbage collection. Which statement is true?

- [ ] The lock is safe, because Redis extends the TTL while the owner's connection stays open
- [ ] Using Redlock across five Redis nodes would fully guarantee mutual exclusion here
- [ ] The lock was never safe, because `SET ... NX PX` is not an atomic Redis command
- [x] A second worker can take the expired lock, so the database must still guard the balance

**Explanation:** A Redis lock with a TTL is a lease: after expiry another process can acquire it while the paused one resumes. Use a fencing token or a database guarantee (unique constraint, `rowversion` check); Redlock reduces but does not remove this risk.

### Q396

**Question:** An ASP.NET Core service updates loan documents with the MongoDB .NET driver. Which practice is correct?

- [x] Use one singleton `IMongoClient`; a version-filtered update with `ModifiedCount == 0` is a conflict
- [ ] Create a new `MongoClient` per request so each request gets its own isolated connection pool
- [ ] Use multi-document transactions on a standalone `mongod` in development, since no replica set is needed
- [ ] Map money as `double`, because `Decimal128` values cannot be changed with atomic operators like `$inc`

**Explanation:** `MongoClient` is thread-safe and owns the pool, so one per request exhausts connections; optimistic concurrency filters on `Version` and detects lost races through `ModifiedCount`. Transactions require a replica set, and money should be `Decimal128`, which `$inc` supports.

### Q397

**Question:** After disbursing a loan, a service commits to SQL Server and then updates the customer 360 document in MongoDB. Occasionally the process crashes between the two writes and the document is never updated. What is the best fix?

- [ ] Wrap both writes in a `TransactionScope` so the distributed transaction coordinator commits both
- [ ] Write to MongoDB first and then to SQL Server, so the read model is never behind
- [x] Insert an outbox row in the same SQL transaction and let an idempotent consumer update MongoDB
- [ ] Retry the MongoDB write three times in a `catch` block before logging the failure

**Explanation:** The outbox makes the event part of the SQL commit, and a relay delivers it at least once to an idempotent, version-aware consumer. MongoDB does not take part in DTC transactions, reversing the order just moves the gap, and in-process retries are lost when the process crashes.

### Practical

**Question:** The overdue-installments query relies on a filtered index `IX_Installment_Open_DueDate ON Installment(DueDate) ... WHERE Status IN ('Due','PartiallyPaid')`. Which edit to the query below is most likely to stop SQL Server from using that index?

```sql
SELECT i.InstallmentNo, i.DueDate,
       DATEDIFF(day, i.DueDate, @AsOf)  AS DaysOverdue,
       i.AmountDue - i.AmountPaid       AS OutstandingAmount
FROM   dbo.Installment       AS i
JOIN   dbo.RepaymentSchedule AS s ON s.ScheduleId = i.ScheduleId AND s.IsActive = 1
WHERE  i.Status IN ('Due','PartiallyPaid')
  AND  i.DueDate < DATEADD(day, -@GraceDays, @AsOf);
```

- [ ] Adding `SUM(i.AmountDue - i.AmountPaid) OVER (PARTITION BY s.LoanId)` to the select list
- [x] Replacing the literal status list with `i.Status = @Status`, passed in as a parameter
- [ ] Ordering the result by `DaysOverdue DESC` instead of by `i.DueDate`
- [ ] Joining `RepaymentSchedule` to `Loan` to keep only loans with status `Disbursed`

**Explanation:** A filtered index is used only when the optimizer can prove the query's predicate falls inside the filter; a parameter could hold any status, so a reusable cached plan cannot use it. The other edits change the output or add joins, but the literal `Status` predicate still matches the filter.
