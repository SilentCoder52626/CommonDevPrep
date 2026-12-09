# Part 13 – Databases: SQL and NoSQL
## Senior .NET Developer Interview Answers

Answers follow questions 369–397 and the practical database design challenge in the original interview preparation guide. Part 3 covers Entity Framework and SQL Server query performance (indexes, execution plans, isolation levels, deadlocks); this Part covers **database design, SQL beyond tuning, database operations, and NoSQL**. Examples use a loan management / banking domain and SQL Server syntax unless stated otherwise. Version notes (for example "SQL Server 2022+") show when a feature appeared, so check the version your project uses before quoting a feature.

### Topics covered
- Relational design: normalization, keys, constraints, ACID, and data types for financial data
- SQL fundamentals: `NULL` semantics, logical query order, subqueries and `EXISTS`, set operators, views, functions
- Advanced SQL: triggers, `MERGE` and upserts, set-based processing, dynamic search queries, audit history, partitioning
- Operations: backups and recovery, high availability and disaster recovery, schema deployments, OLTP vs OLAP
- NoSQL: database types, CAP, document modelling, MongoDB, Cosmos DB partitioning, Redis, and polyglot persistence


## 30. Database design and SQL fundamentals

### 369. Normalization and denormalization
Normalization organizes tables so each fact is stored once: 1NF removes repeating groups, 2NF removes dependency on part of a composite key, 3NF removes dependency on non-key columns. Denormalize only for a measured read need.

- **1NF:** every column holds one atomic value, there are no repeating groups (`Phone1`, `Phone2`, `Phone3`) and every row is identifiable by a key.
- **2NF:** 1NF, and every non-key column depends on the **whole** composite key. In `Installment(LoanEntryId, InstallmentNo, DueDate, CustomerName)`, `CustomerName` depends only on `LoanEntryId`, so it belongs elsewhere.
- **3NF:** 2NF, and no **transitive dependency**: a non-key column must not depend on another non-key column. `LoanEntry(..., BranchId, BranchName)` breaks 3NF because `BranchName` depends on `BranchId`.
- **BCNF** tightens 3NF: every determinant must be a candidate key. Most interview answers stop at 3NF.

The goal of normalization is to prevent **update anomalies**: if a customer's address is copied into every loan row, one update can miss a row and the data contradicts itself. A normalized OLTP schema also keeps rows narrow, so more rows fit per page and **write paths** stay simple.

```sql
-- 3NF: each fact in one place
CREATE TABLE dbo.Customer  (CustomerId int IDENTITY PRIMARY KEY, FullName nvarchar(200) NOT NULL);
CREATE TABLE dbo.LoanEntry (LoanEntryId int IDENTITY PRIMARY KEY,
                            CustomerId int NOT NULL REFERENCES dbo.Customer(CustomerId),
                            PrincipalAmount decimal(19,4) NOT NULL);
CREATE TABLE dbo.Installment (LoanEntryId int NOT NULL REFERENCES dbo.LoanEntry(LoanEntryId),
                              InstallmentNo smallint NOT NULL,
                              DueDate date NOT NULL,
                              DueAmount decimal(19,4) NOT NULL,
                              CONSTRAINT PK_Installment PRIMARY KEY (LoanEntryId, InstallmentNo));
```

**When to denormalize**
- **Reporting and dashboards** that join many tables on every call: use a reporting table, an indexed view (Q377) or a separate OLAP store (Q388).
- **Stored totals** such as `LoanEntry.OutstandingPrincipal`, when recomputing from all repayments is too slow. Update it in the same transaction as the repayment.
- **Read models** in CQRS or document stores (Q392), where the shape matches the screen.

**Pitfalls**
- Calling a **historical snapshot** "denormalization". The interest rate, the customer's name on the loan agreement or the collateral valuation at sanction time are separate facts. They must be copied and must not change when the master record changes.
- Denormalizing without a single owner of the copy. Two code paths that update `OutstandingPrincipal` will eventually disagree with the repayment ledger.

**Senior answer:** Normalize to 3NF by default for transactional data. Denormalize deliberately, after measuring, with a documented sync mechanism and a reconciliation query that proves the copy still matches the source.


### 370. Primary, unique, surrogate, and natural keys
A primary key uniquely identifies each row, is NOT NULL and is one per table; a unique key enforces uniqueness on other columns. Surrogate keys are system-generated values with no business meaning; natural keys are real-world identifiers such as a citizenship number.

| Key | Meaning | SQL Server behaviour |
|---|---|---|
| **Primary key** | The chosen row identifier | One per table, columns `NOT NULL`, clustered index by default |
| **Unique key** | Another column set that must be unique | Many per table, nonclustered by default, allows **one** `NULL` |
| **Candidate / alternate key** | Any column set that could be the PK / the ones not chosen | Enforced with unique constraints |
| **Surrogate key** | Generated value: `IDENTITY`, `SEQUENCE`, `uniqueidentifier` | Stable, narrow, meaningless |
| **Natural key** | Business identifier: citizenship no, PAN, receipt no | Meaningful, but can change or be wrong |

Primary and unique are **constraints** (how uniqueness is enforced). Surrogate and natural describe **where the value comes from**. A surrogate key can be the primary key while the natural key is protected by a unique constraint, and that is the usual design.

```sql
CREATE TABLE dbo.Customer
(
    CustomerId     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Customer PRIMARY KEY,  -- surrogate
    CitizenshipNo  varchar(30)  NOT NULL,                                           -- natural
    PanNo          varchar(15)  NULL,
    FullName       nvarchar(200) NOT NULL,
    CONSTRAINT UQ_Customer_CitizenshipNo UNIQUE (CitizenshipNo)
);

-- PAN is optional: a UNIQUE constraint would allow only one NULL, so use a filtered unique index
CREATE UNIQUE INDEX UX_Customer_PanNo ON dbo.Customer(PanNo) WHERE PanNo IS NOT NULL;
```

**Why surrogate keys for most tables**
- Natural keys change: a citizenship number is reissued, a typo is corrected. Changing a PK means updating every foreign key that references it.
- Surrogates are narrow. The clustered key is copied into every nonclustered index, so a 4-byte `int` beats a 30-character string.
- The choice between `int`, `bigint` and `uniqueidentifier` is covered in Q372; identity behaviour in Part 3, Q118; foreign keys in Part 3, Q119.

**When a natural or composite key is fine:** junction tables (`LoanCollateral(LoanEntryId, CollateralId)`), child rows identified by their parent (`Installment(LoanEntryId, InstallmentNo)`), and stable code tables (ISO currency `NPR`).

**Pitfalls**
- A surrogate PK **without** a unique constraint on the natural key. The database then happily stores the same customer twice (Part 3, Q116).
- Assuming SQL Server unique constraints work like PostgreSQL's, where multiple `NULL`s are allowed. In SQL Server they are not; use a filtered index.

**Interview tip:** Say "surrogate primary key plus a unique constraint on the business key". It shows you know both kinds of key do different jobs.


### 371. ACID properties
ACID describes what a database transaction guarantees: Atomicity (all or nothing), Consistency (constraints hold before and after), Isolation (concurrent transactions do not see each other's partial work) and Durability (committed data survives a crash).

- **Atomicity:** every statement in the transaction commits, or none does. SQL Server uses the **transaction log** to undo partial work on rollback or crash recovery.
- **Consistency:** the transaction moves the database from one valid state to another. The database enforces declared rules (PK, FK, `CHECK`, `NOT NULL`); business rules such as "a repayment cannot exceed the outstanding amount" must be enforced by your code or constraints.
- **Isolation:** concurrent transactions behave as if run in some order, to the degree the **isolation level** allows. Locks or row versioning implement it (Part 3, Q121 and Q123).
- **Durability:** once `COMMIT` returns, the change is in the log on disk (**write-ahead logging**). Data pages can be written later; recovery replays the log.

Posting a repayment touches several tables, which is why ACID matters in lending. With `SET XACT_ABORT ON`, any run-time error rolls back the whole transaction instead of leaving it open with half the statements applied. Without it, many errors abort only the **current statement** and the transaction continues.

```sql
CREATE OR ALTER PROCEDURE dbo.PostRepayment
    @LoanEntryId int, @Amount decimal(19,4), @ReceiptNo varchar(30)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;            -- any error rolls back everything

    BEGIN TRANSACTION;

    INSERT dbo.Repayment (LoanEntryId, Amount, ReceiptNo, PaidAtUtc)
    VALUES (@LoanEntryId, @Amount, @ReceiptNo, SYSUTCDATETIME());   -- UQ on ReceiptNo blocks duplicates

    UPDATE dbo.LoanEntry
    SET    OutstandingPrincipal -= @Amount
    WHERE  LoanEntryId = @LoanEntryId
      AND  OutstandingPrincipal >= @Amount;        -- business rule in the predicate

    IF @@ROWCOUNT = 0
        THROW 50001, 'Loan not found or amount exceeds outstanding principal.', 1;

    COMMIT TRANSACTION;
END;
```

**Pitfalls**
- Thinking a single `UPDATE` needs `BEGIN TRAN` to be atomic. Every statement runs in its own **autocommit** transaction. Explicit transactions are needed for **multiple** statements.
- Catching an exception in C# and continuing on the same connection while the transaction is doomed. Check `XACT_STATE()` in T-SQL `CATCH` blocks; in EF, dispose the transaction (Part 3, Q97).
- **Delayed durability** (SQL Server 2014+) returns from commit before the log flush. It trades durability for throughput and is wrong for financial postings.

**Trade-offs:** Stronger isolation costs concurrency. Distributed work across services or a NoSQL store cannot rely on one ACID transaction, so it needs patterns such as the outbox or sagas (Q397). Many NoSQL stores do offer ACID transactions within limits (Q396).

**Interview tip:** Give one concrete failure for each letter, for example "the debit posts but the credit does not" for atomicity, rather than reciting the definitions.


### 372. Data types for money, dates, and identifiers
Use `decimal(19,4)` (or the precision your currency rules need) for money, never `float`; `date` for calendar dates and `datetime2` or `datetimeoffset` for timestamps; `int` or `bigint` identity keys, with `uniqueidentifier` only when IDs must be generated outside the database.

**Money**

| Type | Verdict |
|---|---|
| `decimal(p,s)` / `numeric` | **Use it.** Exact base-10 arithmetic; you choose the scale. `decimal(19,4)` uses 9 bytes. |
| `money` | Exact, 8 bytes, fixed 4 decimal places, but multiplying or dividing `money` values returns `money`, so intermediate results keep only 4 decimal places and chained calculations (interest, allocation) lose precision. SQL Server-specific. Avoid. |
| `float` / `real` | **Never** for amounts. Binary floating point cannot represent 0.1 exactly, so sums drift. |

Store the **currency code** (`char(3)`) when more than one currency exists. Round explicitly, at the point the business rule says, for example when generating the installment schedule. Interest rates need more scale, for example `decimal(9,6)`.

**Dates and times**
- `date` (3 bytes) for **calendar facts**: due date, date of birth, value date. No time part means no midnight-boundary bugs.
- `datetime2(n)` for timestamps: 100 ns precision at `n = 7`, range from year 0001. Store **UTC** (`SYSUTCDATETIME()`) and convert at the edge.
- `datetimeoffset` when the original offset matters, for example a branch in another time zone. `AT TIME ZONE` (2016+) converts between zones.
- `datetime` is legacy: rounding to .000/.003/.007 seconds and a range starting in 1753. Avoid it for new tables.
- The Nepali calendar (Bikram Sambat) is a **display concern**. Store Gregorian dates and convert in the application.

**Identifiers**
- `int` IDENTITY (4 bytes, about 2.1 billion values) for most tables; `bigint` (8 bytes) for high-volume ledgers, logs and audit tables. Changing `int` to `bigint` later on a large table is expensive.
- `uniqueidentifier` (16 bytes) when IDs are created by clients or merged from several databases. Random `NEWID()` values as a **clustered key** cause page splits and fragmentation; use `NEWSEQUENTIALID()` (default constraint only) or sequential GUIDs generated in the app (Part 3, Q126).
- Business identifiers with possible leading zeros or separators (citizenship no, phone, account no) are **strings**, not numbers.

A common senior design is an `int` or `bigint` clustered **surrogate key** inside the database and a `uniqueidentifier` **public ID** exposed in APIs, so internal keys are not enumerable and stay narrow in every index.

```sql
CREATE TABLE dbo.Repayment
(
    RepaymentId  bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Repayment PRIMARY KEY,
    PublicId     uniqueidentifier NOT NULL CONSTRAINT DF_Repayment_PublicId DEFAULT NEWID(),
    LoanEntryId  int            NOT NULL,
    Amount       decimal(19,4)  NOT NULL CONSTRAINT CK_Repayment_Amount CHECK (Amount > 0),
    CurrencyCode char(3)        NOT NULL CONSTRAINT DF_Repayment_Ccy DEFAULT 'NPR',
    ValueDate    date           NOT NULL,
    PaidAtUtc    datetime2(3)   NOT NULL,
    ReceiptNo    varchar(30)    NOT NULL CONSTRAINT UQ_Repayment_ReceiptNo UNIQUE
);
```

**Pitfalls**
- In EF Core, an unconfigured C# `decimal` maps to `decimal(18,2)` with a warning. Set `HasPrecision(19, 4)`.
- `varchar` for names in Devanagari loses characters unless you use `nvarchar` or a UTF-8 collation (SQL Server 2019+).


### 373. NULL handling
`NULL` means unknown or missing, so SQL uses three-valued logic: any comparison with `NULL` returns UNKNOWN, not true or false, and `WHERE` keeps only TRUE rows. Typical bugs are `= NULL`, `<>` silently dropping NULL rows, and `NOT IN` with a NULL.

**Rules to remember**
- Test with `IS NULL` / `IS NOT NULL`. `Col = NULL` is never true (with the default `ANSI_NULLS ON`).
- `WHERE Status <> 'Closed'` **excludes** rows where `Status IS NULL`.
- Aggregates ignore NULLs: `COUNT(col)` counts non-null values, `COUNT(*)` counts rows, `AVG` divides by the non-null count, and `SUM` over only NULLs returns `NULL`, not 0.
- `'Loan ' + NULL` is `NULL`; `CONCAT` (2012+) treats NULL as an empty string.
- `GROUP BY` and `DISTINCT` treat all NULLs as one group. `ORDER BY ... ASC` puts NULLs first in SQL Server.
- A `CHECK` constraint **passes** when its expression is UNKNOWN, so `CHECK (Amount > 0)` accepts `NULL`. Add `NOT NULL`.
- `NOT IN (subquery)` returns no rows if the subquery returns any NULL (Q375).

`ISNULL` and `COALESCE` both replace NULLs but behave differently. `ISNULL(a, b)` takes the **data type of `a`**, so a longer replacement can be truncated, and it takes two arguments. `COALESCE` takes many arguments and returns the type with highest **data type precedence**; it is expanded to a `CASE` expression, so a subquery argument can be evaluated twice.

```sql
-- Bug: loans with no penalty row disappear, and NULL penalties are not counted
SELECT l.LoanEntryId, SUM(p.Amount) AS Penalty
FROM dbo.LoanEntry l JOIN dbo.Penalty p ON p.LoanEntryId = l.LoanEntryId
GROUP BY l.LoanEntryId;

-- Fix: keep every loan, show 0 instead of NULL
SELECT l.LoanEntryId, COALESCE(SUM(p.Amount), 0) AS Penalty
FROM dbo.LoanEntry l
LEFT JOIN dbo.Penalty p ON p.LoanEntryId = l.LoanEntryId
GROUP BY l.LoanEntryId;

-- NULL-safe comparison (SQL Server 2022+); older versions need OR ... IS NULL logic
SELECT * FROM dbo.LoanEntry WHERE ClosedDate IS DISTINCT FROM @ClosedDate;
```

**Pitfalls**
- `WHERE ISNULL(ClosedDate, '9999-12-31') > @d` wraps the column in a function and can prevent an index seek (Part 3, Q107). Prefer `ClosedDate > @d OR ClosedDate IS NULL`.
- A `UNIQUE` constraint allows only one `NULL` in SQL Server; use a filtered unique index (Q370).
- In C#, `DBNull.Value` is not `null`. With ADO.NET, check `reader.IsDBNull` before reading. EF Core maps nullable columns to `int?` or `string?` and, by default, translates `==` between nullable values with extra `IS NULL` checks to mimic C# semantics.

**Senior answer:** Decide NULL meaning in the design. Make columns `NOT NULL` with a default wherever "unknown" is not a real business state; it removes whole classes of bugs.


### 374. WHERE vs HAVING and logical query order
`WHERE` filters individual rows before grouping and cannot use aggregates; `HAVING` filters groups after `GROUP BY` and can use aggregates such as `SUM(Amount) > 100000`. Logically, FROM/JOIN runs first, then WHERE, GROUP BY, HAVING, SELECT, ORDER BY.

**Logical processing order (SQL Server)**
1. `FROM` (with `JOIN ... ON`, `APPLY`, `PIVOT`)
2. `WHERE`
3. `GROUP BY`
4. `HAVING`
5. `SELECT` (expressions, aliases, window functions)
6. `DISTINCT`
7. `ORDER BY`
8. `TOP` / `OFFSET ... FETCH`

This order explains several common errors. A column **alias** defined in `SELECT` cannot be used in `WHERE`, `GROUP BY` or `HAVING`, because those run earlier, but it can be used in `ORDER BY`. **Window functions** are computed in the `SELECT` step, so `WHERE ROW_NUMBER() OVER (...) = 1` is not allowed; filter in an outer query (Part 3, Q113).

| | `WHERE` | `HAVING` |
|---|---|---|
| Filters | Rows | Groups |
| Runs | Before `GROUP BY` | After `GROUP BY` |
| Aggregates allowed | No | Yes |
| Without `GROUP BY` | Normal | Treats the whole result as one group |

```sql
-- Customers whose overdue installments total more than NPR 100,000
SELECT   l.CustomerId,
         COUNT(*)            AS OverdueCount,
         SUM(i.DueAmount)    AS OverdueTotal
FROM     dbo.Installment i
JOIN     dbo.LoanEntry   l ON l.LoanEntryId = i.LoanEntryId
WHERE    i.DueDate < CAST(GETDATE() AS date)     -- row filter: runs before grouping
  AND    i.PaidDate IS NULL
GROUP BY l.CustomerId
HAVING   SUM(i.DueAmount) > 100000               -- group filter: needs the aggregate
ORDER BY OverdueTotal DESC;                       -- alias allowed here
```

**Pitfalls**
- Putting row conditions in `HAVING` (`HAVING l.CustomerId > 100`). It works, and the optimizer often moves it, but it is unclear. Filter rows in `WHERE` so fewer rows are grouped.
- With a `LEFT JOIN`, a condition on the right table in `WHERE` removes the NULL-extended rows and turns it into an inner join. Put it in `ON` when you want to keep unmatched rows (Part 3, Q111).
- Assuming the logical order is the **physical** order. The optimizer can evaluate predicates in any order, so `WHERE ISNUMERIC(Ref) = 1 AND CAST(Ref AS int) > 10` can still fail on conversion. Use `TRY_CAST` (2012+) or a `CASE`.

**Interview tip:** Write the eight steps from memory, then use them to explain why the alias and window-function errors happen. That is what interviewers are testing.


### 375. Subqueries, correlated subqueries, EXISTS, and IN
A subquery is a query nested inside another; a correlated subquery references columns of the outer query, so it is logically evaluated per outer row. `EXISTS` tests whether any matching row exists, while `IN` compares a value with a list, which breaks with NULLs as `NOT IN`.

- **Self-contained subquery:** runs independently of the outer query. A **scalar** subquery must return at most one row, or it fails with error 512.
- **Correlated subquery:** refers to the outer row (`WHERE r.LoanEntryId = l.LoanEntryId`). "Executed once per row" is the logical model; SQL Server usually rewrites it as a join or **semi-join**.
- **`EXISTS`:** true as soon as one row matches. The select list is ignored, so `SELECT 1` is conventional.
- **`IN`:** value is equal to any value in a list or single-column subquery.

For positive checks, `IN (subquery)` and `EXISTS` normally produce the **same plan** in SQL Server, both a semi-join. The real difference is the negative form. `x NOT IN (a, b, NULL)` means `x <> a AND x <> b AND x <> NULL`, and the last part is UNKNOWN, so the whole query returns **no rows**. `NOT EXISTS` has no such trap.

```sql
-- Loans with no repayment at all
-- Wrong if Repayment.LoanEntryId can be NULL: returns nothing
SELECT l.LoanEntryId FROM dbo.LoanEntry l
WHERE  l.LoanEntryId NOT IN (SELECT r.LoanEntryId FROM dbo.Repayment r);

-- Correct and NULL-safe
SELECT l.LoanEntryId FROM dbo.LoanEntry l
WHERE  NOT EXISTS (SELECT 1 FROM dbo.Repayment r WHERE r.LoanEntryId = l.LoanEntryId);

-- Correlated scalar subquery: last repayment date per loan
SELECT l.LoanEntryId,
       (SELECT MAX(r.PaidAtUtc) FROM dbo.Repayment r
        WHERE  r.LoanEntryId = l.LoanEntryId) AS LastPaidAtUtc
FROM   dbo.LoanEntry l;
```

| Need | Prefer |
|---|---|
| Rows that have a match, no duplicates | `EXISTS` or `IN` (semi-join) |
| Rows with no match | `NOT EXISTS` |
| Columns from the other table | `JOIN` or `APPLY` |
| Small fixed list of values | `IN (1, 2, 3)` |

**Pitfalls**
- Replacing `EXISTS` with an `INNER JOIN` to a one-to-many table duplicates outer rows, and someone then adds `DISTINCT` to hide it.
- `LEFT JOIN ... WHERE r.LoanEntryId IS NULL` is a valid anti-join, but `NOT EXISTS` states the intent more clearly and is usually at least as fast.
- Several correlated scalar subqueries in one `SELECT` that each read the same table. Use one `OUTER APPLY` or a grouped join instead.
- Huge `IN` lists built from C# (`ids.Contains(x)` in EF with thousands of values). Use a table-valued parameter or a join to a staging table.

**Interview tip:** Mention the `NOT IN` NULL trap without being asked. It is the most common subquery bug in real reports.


### 376. UNION vs UNION ALL
`UNION` combines the results of two queries and removes duplicate rows, which needs a sort or hash step; `UNION ALL` simply appends all rows, keeping duplicates, so it is cheaper. Use `UNION ALL` unless you really need duplicates removed.

| | `UNION` | `UNION ALL` |
|---|---|---|
| Duplicates | Removed (like `DISTINCT` over the whole row) | Kept |
| Cost | Extra sort or hash aggregate, memory grant, possible tempdb spill | Concatenation only |
| Typical use | Merging lists that genuinely overlap | Disjoint sets: current + archive, different event types |

Both operators require the **same number of columns** with compatible types. Column **names** come from the first query, and the result type of each column follows **data type precedence**, so mixing `int` and `varchar` can cause conversion errors. `ORDER BY` is allowed only once, at the end, and applies to the combined result. For duplicate removal, `UNION` treats NULLs as equal.

```sql
-- Customer statement: repayments and penalties in one timeline
SELECT r.LoanEntryId, r.PaidAtUtc AS EventAtUtc, 'Repayment' AS EventType, r.Amount
FROM   dbo.Repayment r
WHERE  r.LoanEntryId = @LoanEntryId
UNION ALL
SELECT p.LoanEntryId, p.ChargedAtUtc, 'Penalty', p.Amount
FROM   dbo.Penalty p
WHERE  p.LoanEntryId = @LoanEntryId
ORDER BY EventAtUtc;
```

Here `UNION` would be a **bug**, not only slower. Two repayments of NPR 5,000 posted at the same timestamp would collapse into one row, and the statement total would be wrong. The `EventType` column also makes the two branches distinct, so there is nothing to remove anyway.

**Related set operators**
- `INTERSECT`: rows present in both results. `EXCEPT`: rows in the first but not in the second. Both remove duplicates and treat NULLs as equal, which makes `EXCEPT` handy for comparing two tables during a data migration.
- A **partitioned view** (`SELECT ... FROM Repayment2024 UNION ALL SELECT ... FROM Repayment2025`) with `CHECK` constraints lets the optimizer skip tables; native partitioning is covered in Q384.

**Pitfalls**
- Using `UNION` "to be safe". It hides data problems and adds a blocking operator that must read every row before returning the first.
- Relying on the order of rows without `ORDER BY`. Neither operator guarantees order.
- Putting `ORDER BY` inside a branch. It is not allowed without `TOP`, and even then it does not order the final result.

**Interview tip:** If duplicates in the combined result are a data error, `UNION ALL` plus a constraint or a check query is better than `UNION`, because `UNION` silently hides the problem.


### 377. Views and indexed views
A view is a saved `SELECT` that behaves like a virtual table and stores no data. An indexed view has a unique clustered index, so SQL Server stores its result rows and keeps them updated on every write, which suits expensive aggregates that are read often.

**Plain views: when to use them**
- **Encapsulation:** hide joins and column names behind a stable interface (for example `dbo.vw_ActiveLoans`) so reports do not break when tables are refactored.
- **Security:** grant `SELECT` on the view but not on the base tables. Users then see only some columns or rows, for example no national ID number.
- **Not a performance feature:** the optimizer expands a plain view into the outer query, so the plan is the same as writing the query by hand.

**Pitfalls**
- `ORDER BY` inside a view is not guaranteed. `TOP 100 PERCENT ... ORDER BY` is ignored. Sort in the outer query.
- `SELECT *` in a view is resolved when the view is created. Added columns are not shown until `sp_refreshview` runs. List the columns explicitly.
- Views stacked on views hide complexity and lead to joins nobody needed. The optimizer cannot always remove them.
- Views take no parameters. Use an inline table-valued function for a "parameterized view" (Q378).

An **indexed view** must be created `WITH SCHEMABINDING`, use two-part names, and contain only deterministic expressions. Its first index must be a **unique clustered index**. With `GROUP BY` it must include `COUNT_BIG(*)`. `SUM` cannot use a nullable expression. Outer joins, `DISTINCT`, subqueries and `TOP` are not allowed.

```sql
CREATE VIEW dbo.vw_BranchOutstanding
WITH SCHEMABINDING
AS
SELECT l.BranchId,
       SUM(l.OutstandingBalance) AS TotalOutstandingNpr,  -- column must be NOT NULL
       COUNT_BIG(*)              AS LoanCount
FROM dbo.LoanEntry AS l
WHERE l.Status = 'Active'
GROUP BY l.BranchId;
GO
CREATE UNIQUE CLUSTERED INDEX IX_vw_BranchOutstanding
    ON dbo.vw_BranchOutstanding (BranchId);
GO
SELECT BranchId, TotalOutstandingNpr, LoanCount
FROM dbo.vw_BranchOutstanding WITH (NOEXPAND);   -- read the stored rows
```

**When an indexed view helps:** a dashboard runs the same aggregate many times a minute over millions of rows, and the base tables change at a moderate rate.

**Trade-offs:** every `INSERT`/`UPDATE`/`DELETE` on `LoanEntry` must also update the view's index inside the same transaction. A view that aggregates to a few rows (one per branch) becomes a **hot spot**, because concurrent writers lock the same aggregate row. Callers also need the required `SET` options (`ANSI_NULLS`, `QUOTED_IDENTIFIER` and others ON), otherwise writes to the base tables fail.

**Production considerations:** only Enterprise Edition (and Azure SQL) matches queries to indexed views automatically. In other editions you must reference the view with `WITH (NOEXPAND)`. Many teams use `NOEXPAND` everywhere because it also gives more reliable statistics.

**Interview tip:** for heavy reporting, also mention the alternatives: a summary table refreshed by a job, columnstore indexes, or a readable replica (Q388).


### 378. Stored procedures vs functions
Stored procedures can change data, manage transactions, run dynamic SQL and return several result sets, but cannot be used inside a `SELECT`. Functions return a value or a table, can be used in queries, and cannot change database state. Scalar and multi-statement functions are often slow; inline TVFs are not.

| Aspect | Stored procedure | User-defined function |
|---|---|---|
| Called by | `EXEC`, from the application | Inside `SELECT`, `WHERE`, `JOIN`, `APPLY` |
| Modify data | Yes | No (only local table variables) |
| Transactions, `TRY...CATCH` | Yes | No |
| Dynamic SQL, temp tables | Yes | No |
| Output | Result sets, `OUTPUT` parameters, return code | One scalar value or one table |

**Three kinds of function**
- **Scalar UDF:** returns one value. Before SQL Server 2019 it runs **once per row**, blocks a parallel plan, and its cost is hidden in the execution plan.
- **Inline table-valued function (iTVF):** a single `RETURN (SELECT ...)`. The optimizer expands it into the calling query like a **parameterized view**, so it uses indexes and real statistics. This is usually the best choice.
- **Multi-statement TVF (MSTVF):** fills a `@table` variable in several statements. The optimizer guesses its row count (1 row before 2014, 100 rows with the newer cardinality estimator). **Interleaved execution** in SQL Server 2017+ (compatibility level 140) fixes the guess in some plans.

SQL Server 2019 (compatibility level 150) adds **scalar UDF inlining**: an eligible scalar function is rewritten into the calling query as an expression. Functions with `WHILE` loops or time-dependent calls such as `GETDATE()` are not inlined. Check `sys.sql_modules.is_inlineable`.

```sql
-- Slow pattern: scalar UDF called for every installment row
CREATE FUNCTION dbo.fn_PaidAmount (@InstallmentId int) RETURNS decimal(19,4)
AS BEGIN
    RETURN (SELECT COALESCE(SUM(Amount), 0) FROM dbo.Repayment WHERE InstallmentId = @InstallmentId);
END;
GO
-- Better: inline TVF used with APPLY
CREATE FUNCTION dbo.tvf_InstallmentPaid (@InstallmentId int)
RETURNS TABLE WITH SCHEMABINDING
AS RETURN
    SELECT COALESCE(SUM(r.Amount), 0) AS PaidNpr
    FROM dbo.Repayment AS r WHERE r.InstallmentId = @InstallmentId;
GO
SELECT i.Id, i.DueAmount, p.PaidNpr, i.DueAmount - p.PaidNpr AS RemainingNpr
FROM dbo.Installment AS i
CROSS APPLY dbo.tvf_InstallmentPaid(i.Id) AS p
WHERE i.LoanEntryId = 1001;
```

**Pitfalls**
- Do not trust "it is inlined" on a 2019 server. The database compatibility level must be 150+, and the function must qualify.
- A function that looks cheap (`fn_GetCustomerName`) hides a query per row. 10,000 rows mean 10,000 lookups.
- Procedures are not automatically faster than ad hoc SQL. Parameterized queries are cached too (Part 3, Q125).

**Senior answer:** "Procedures for actions and write workflows; inline TVFs for reusable query logic; scalar and multi-statement functions only on small sets or after checking the plan."


## 31. Advanced SQL and database operations

### 379. Triggers
A trigger is code that SQL Server runs automatically after or instead of an `INSERT`, `UPDATE` or `DELETE`, inside the same transaction. Triggers must be used carefully because they hide logic, run once per statement rather than per row, and add cost to every write.

**Types**
- **`AFTER` triggers** on tables: run after the statement and its constraints succeed.
- **`INSTEAD OF` triggers**: replace the statement. Used mainly to make complex views updatable.
- **DDL and logon triggers**: react to `CREATE`/`ALTER`/`DROP` or logins, for example to block schema changes in production.

A trigger reads the changed rows from the **`inserted`** and **`deleted`** pseudo-tables. An `UPDATE` fills both. A trigger fires **once per statement**, so code that assumes one row (`SELECT @Id = Id FROM inserted`) is wrong for a multi-row update.

```sql
CREATE OR ALTER TRIGGER dbo.trg_LoanEntry_StatusAudit
ON dbo.LoanEntry
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT UPDATE(Status) RETURN;            -- column was in the SET list

    INSERT dbo.LoanStatusHistory (LoanEntryId, OldStatus, NewStatus, ChangedAtUtc, ChangedBy)
    SELECT d.Id, d.Status, i.Status, SYSUTCDATETIME(),
           COALESCE(CAST(SESSION_CONTEXT(N'UserName') AS nvarchar(100)), SUSER_SNAME())
    FROM inserted AS i
    JOIN deleted  AS d ON d.Id = i.Id
    WHERE d.Status <> i.Status;               -- set-based: handles 1 or 10,000 rows
END;
```

**Why use them carefully**
- **Hidden behaviour:** a developer reading the C# code does not see that saving a loan also writes three other tables.
- **Performance and locking:** the trigger runs inside the caller's transaction. A slow trigger makes every write slow and holds locks longer.
- **Failure rolls back the write:** an error in the trigger rolls back the original statement.
- **Nesting and recursion:** a trigger that updates another table can fire that table's triggers (up to 32 levels).
- **Skipped cases:** `TRUNCATE TABLE` does not fire `DELETE` triggers. `BULK INSERT` and `SqlBulkCopy` skip triggers unless `FIRE_TRIGGERS` is set.

**Good uses:** audit history close to the data (Q383), enforcing a rule that every application must follow, and DDL protection. **Poor uses:** calling external systems, sending emails, or business workflows. Those belong in application code or an outbox (Part 5, Q189).

**Pitfalls**
- EF Core 7+ uses an `OUTPUT` clause when saving, which SQL Server rejects on a table with triggers. Declare them with `tb.HasTrigger("trg_...")` in the model.
- Forgetting `SET NOCOUNT ON` returns extra row counts that can confuse older clients.

**Interview tip:** say "set-based, short, idempotent, documented" whenever you defend a trigger.


### 380. MERGE and safe upserts
`MERGE` compares a source with a target table and runs `INSERT`, `UPDATE` or `DELETE` per matched or unmatched row in one statement. It is not safe for concurrent upserts by default: two sessions can both see "no row" and both insert, unless you add `HOLDLOCK` or use an `UPDLOCK, SERIALIZABLE` pattern.

```sql
MERGE dbo.PropertyValuation WITH (HOLDLOCK) AS t
USING (SELECT @CollateralId AS CollateralId, @ValuationDate AS ValuationDate,
              @ValueNpr AS ValueNpr) AS s
   ON t.CollateralId = s.CollateralId AND t.ValuationDate = s.ValuationDate
WHEN MATCHED AND t.ValueNpr <> s.ValueNpr THEN
    UPDATE SET ValueNpr = s.ValueNpr, UpdatedAtUtc = SYSUTCDATETIME()
WHEN NOT MATCHED BY TARGET THEN
    INSERT (CollateralId, ValuationDate, ValueNpr, UpdatedAtUtc)
    VALUES (s.CollateralId, s.ValuationDate, s.ValueNpr, SYSUTCDATETIME())
OUTPUT $action, inserted.CollateralId;      -- MERGE must end with a semicolon
```

**The race condition:** under `READ COMMITTED`, both sessions read the target, find no row, and both try to insert. One gets a duplicate key error, or a duplicate row if there is no unique constraint. `HOLDLOCK` (same as `SERIALIZABLE`) takes a **key-range lock** on the searched key, so the second session waits until the first commits.

**Simpler alternative many teams prefer:**
```sql
SET XACT_ABORT ON;
BEGIN TRAN;
    UPDATE dbo.PropertyValuation WITH (UPDLOCK, SERIALIZABLE)
       SET ValueNpr = @ValueNpr, UpdatedAtUtc = SYSUTCDATETIME()
     WHERE CollateralId = @CollateralId AND ValuationDate = @ValuationDate;

    IF @@ROWCOUNT = 0
        INSERT dbo.PropertyValuation (CollateralId, ValuationDate, ValueNpr, UpdatedAtUtc)
        VALUES (@CollateralId, @ValuationDate, @ValueNpr, SYSUTCDATETIME());
COMMIT;
```
`UPDLOCK` stops two sessions from both reading the key as "free", and `SERIALIZABLE` locks the key range even when no row exists yet.

**Pitfalls**
- **No unique constraint:** locking hints are not enough on their own. A **unique index** on the business key is the final guarantee.
- **Duplicate source rows:** if two source rows match the same target row, `MERGE` fails with error 8672. Deduplicate the source first.
- **Filtering in `ON`:** put only join conditions in `ON`. Filtering the target there can delete or insert rows you did not intend. Filter the target with a CTE.
- **Bug history:** `MERGE` has had many reported bugs (with indexed views, filtered indexes, triggers). Many teams use it only for batch loads from a staging table (Part 3, Q104), not for hot single-row upserts.

**Alternative for rare conflicts:** try the `INSERT` first and catch error 2627/2601 (duplicate key), then `UPDATE`. This is cheap when conflicts are rare and the unique index does the work.

**Senior answer:** "Unique constraint first, then `UPDLOCK, SERIALIZABLE` or `MERGE WITH (HOLDLOCK)`, short transactions, and an idempotent API so retries are safe (Part 5, Q167)."


### 381. Set-based SQL vs cursors
Set-based SQL describes the result for all rows in one statement, so the optimizer can choose joins, indexes and parallelism and write the log efficiently. Cursors and loops process one row at a time, causing many separate statements, longer locks and much higher CPU and logging cost.

Row-by-row processing is often called **RBAR** ("row by agonizing row"). A loop over 200,000 installments runs 200,000 `UPDATE` statements, each with its own plan lookup, lock work and log record. A single set-based `UPDATE` does the same work in one operation and can use a **parallel plan**. The difference is often seconds versus hours.

```sql
-- Row-by-row (avoid)
DECLARE @Id int, @DueAmount decimal(19,4);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR
    SELECT Id, DueAmount FROM dbo.Installment
    WHERE DueDate < @AsOfDate AND Status = 'Unpaid';
OPEN c;
FETCH NEXT FROM c INTO @Id, @DueAmount;
WHILE @@FETCH_STATUS = 0
BEGIN
    UPDATE dbo.Installment SET PenaltyAmount = ROUND(@DueAmount * 0.02, 2), Status = 'Overdue'
    WHERE Id = @Id;
    FETCH NEXT FROM c INTO @Id, @DueAmount;
END;
CLOSE c; DEALLOCATE c;

-- Set-based (prefer)
UPDATE dbo.Installment
   SET PenaltyAmount = ROUND(DueAmount * 0.02, 2),
       Status        = 'Overdue'
 WHERE DueDate < @AsOfDate AND Status = 'Unpaid';
```

**Why set-based wins**
- The optimizer can pick **hash/merge joins**, seeks or scans, and parallelism. A cursor fixes the plan to nested single-row operations.
- Fewer statements mean fewer **round trips**, less plan-cache work and fewer log flushes.
- One statement is **atomic**. A loop that fails halfway leaves some rows changed unless you wrap it in a transaction.
- Problems that look sequential often are not. Running balances and "previous row" logic use **window functions** (`SUM() OVER`, `LAG`) (Part 3, Q113).

**When row-by-row is acceptable**
- Each row needs a call that cannot be set-based: a stored procedure per item, sending an email, or calling an external service (better done in the application).
- Admin scripts that loop over databases or tables.
- **Batching** a huge set-based change into chunks (`UPDATE TOP (5000) ... WHERE ...` in a loop) to keep the log and lock time small. This is still set-based per batch.

**Pitfalls**
- A `WHILE` loop with `SELECT TOP 1 ... ORDER BY Id` is still a cursor, only harder to read.
- If you must use a cursor, declare it `LOCAL FAST_FORWARD` (read-only, forward-only). The default cursor is global, updatable and slower.
- The same problem exists in C#: loading 10,000 entities with EF and saving them one by one. Use `ExecuteUpdateAsync` (EF Core 7+) or a set-based statement instead.

**Interview tip:** describe the rewrite you did: "a nightly penalty job went from 40 minutes with a cursor to under a minute with one `UPDATE` and a supporting index."


### 382. Search queries with optional filters
For a search screen with many optional filters, include only the filters the user supplied, always pass values as parameters, and avoid one cached plan for all combinations. Use a catch-all query with `OPTION (RECOMPILE)` or parameterized dynamic SQL through `sp_executesql`.

The core problem is the **catch-all query**: `WHERE (@CustomerId IS NULL OR CustomerId = @CustomerId) AND ...`. One cached plan must serve every filter combination, so it usually scans. Parameter sniffing makes it worse (Part 3, Q124).

**Option 1: catch-all with `OPTION (RECOMPILE)`**
```sql
SELECT l.Id, l.LoanNumber, l.OutstandingBalance, l.Status
FROM dbo.LoanEntry AS l
WHERE (@BranchId   IS NULL OR l.BranchId   = @BranchId)
  AND (@CustomerId IS NULL OR l.CustomerId = @CustomerId)
  AND (@Status     IS NULL OR l.Status     = @Status)
  AND (@FromDate   IS NULL OR l.DisbursedDate >= @FromDate)
OPTION (RECOMPILE);
```
With `RECOMPILE`, SQL Server embeds the actual values and removes the branches that do not apply, so each call gets a seek on the supplied filters. The cost is a **compile on every execution**. It is fine for a few searches per second, not for thousands.

**Option 2: dynamic SQL with `sp_executesql`**
```sql
DECLARE @sql nvarchar(max) = N'
SELECT l.Id, l.LoanNumber, l.OutstandingBalance, l.Status
FROM dbo.LoanEntry AS l
WHERE 1 = 1';
IF @BranchId   IS NOT NULL SET @sql += N' AND l.BranchId = @BranchId';
IF @CustomerId IS NOT NULL SET @sql += N' AND l.CustomerId = @CustomerId';
IF @Status     IS NOT NULL SET @sql += N' AND l.Status = @Status';
IF @FromDate   IS NOT NULL SET @sql += N' AND l.DisbursedDate >= @FromDate';
SET @sql += N' ORDER BY l.DisbursedDate DESC, l.Id DESC
OFFSET @Skip ROWS FETCH NEXT @Take ROWS ONLY;';

EXEC sys.sp_executesql @sql,
     N'@BranchId int, @CustomerId int, @Status varchar(20), @FromDate date, @Skip int, @Take int',
     @BranchId, @CustomerId, @Status, @FromDate, @Skip, @Take;
```
Each filter combination produces different SQL text, so it gets **its own cached plan**. Unused parameters are passed but not referenced, which is allowed. Values are never concatenated, so there is no **SQL injection** (Part 8, Q276).

**Option 3 from .NET:** EF Core with conditional `if (filter.BranchId is int b) query = query.Where(l => l.BranchId == b);` produces the same result as option 2: one parameterized SQL text per combination.

**Pitfalls**
- **Sort columns** cannot be parameters. Map the user's choice to a whitelist (`"amount" => "l.OutstandingBalance"`), never concatenate the input.
- `ISNULL(@x, Col) = Col` looks shorter but drops rows where `Col` is NULL and still is not SARGable.
- `LIKE '%' + @Name + '%'` cannot seek. Use a prefix search (`LIKE @Name + '%'`) or full-text search for name search.
- Always page and cap the page size. An empty filter set must not return two million loans.
- Index the common filter combinations (Part 3, Q108), not every column.

**Trade-offs:** `RECOMPILE` is simplest and gives the best plan per call but costs CPU. Dynamic SQL caches plans but is harder to read and test. Many teams use dynamic SQL for hot search screens and `RECOMPILE` for back-office reports.


### 383. Audit history for financial records
For financial records, keep an append-only history that shows every version of a row, when it changed and who changed it. Common SQL Server options are system-versioned temporal tables (2016+), audit tables written by triggers or the application, and ledger tables (2022+) for tamper evidence.

**Options compared**
| Option | Captures | Who changed it | Typical use |
|---|---|---|---|
| **System-versioned temporal table** (2016+) | Every old row version with UTC period | Only if you add a `ModifiedBy` column | "What did this loan look like on 31 March?" |
| **Audit table** (trigger or EF interceptor) | Old/new values, user, reason, correlation ID | Yes | Regulatory audit trail (Part 6, Q199) |
| **Change Data Capture (CDC)** | All changes, read asynchronously from the log | No | Feeding a data warehouse or other systems |
| **Change Tracking** | Only *that* a row changed (key + version), no old values | No | Sync of mobile/offline clients |
| **Ledger tables** (SQL Server 2022+) | Versions plus cryptographic hashes | No | Proving data was not tampered with |
| **SQL Server Audit** | Who ran which statement, including reads | Yes (login) | Security audit, DDL changes |

A **temporal table** keeps the current row in the main table and moves the old version into a **history table** on every update or delete. Queries use `FOR SYSTEM_TIME AS OF` to read a past state.

```sql
ALTER TABLE dbo.LoanEntry ADD
    ModifiedBy nvarchar(100) NOT NULL CONSTRAINT DF_LoanEntry_ModifiedBy DEFAULT (SUSER_SNAME()),
    ValidFrom datetime2(3) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL
        CONSTRAINT DF_LoanEntry_ValidFrom DEFAULT SYSUTCDATETIME(),
    ValidTo   datetime2(3) GENERATED ALWAYS AS ROW END HIDDEN NOT NULL
        CONSTRAINT DF_LoanEntry_ValidTo DEFAULT CONVERT(datetime2(3), '9999-12-31 23:59:59.999'),
    PERIOD FOR SYSTEM_TIME (ValidFrom, ValidTo);

ALTER TABLE dbo.LoanEntry
    SET (SYSTEM_VERSIONING = ON (HISTORY_TABLE = dbo.LoanEntryHistory));

-- Interest rate and balance of a loan at the end of the fiscal year (UTC)
SELECT Id, InterestRate, OutstandingBalance, ModifiedBy
FROM dbo.LoanEntry FOR SYSTEM_TIME AS OF '2026-07-16T00:00:00'
WHERE Id = 1001;
```

**Pitfalls**
- Temporal tables do not record **who** made a change. The application must set `ModifiedBy` on every write. For a delete, the history keeps the last modifier, not the user who deleted. Use soft delete or an audit table for that.
- Period columns are **UTC**. Convert dates in reports with `AT TIME ZONE`.
- CDC needs SQL Server Agent and is asynchronous. It is not a "who changed it" audit.
- An audit table that the application account can `UPDATE` or `DELETE` is not an audit. Deny those permissions, or use an append-only **ledger table**.

**Design advice for financial data**
- Prefer **append-only transactions** (a `Repayment` row, a reversal row) over updating a balance in place. The history is then the data itself, and balances are derived.
- Store the reason and the request **correlation ID** with each change, so an auditor can link it to the API call.
- Plan retention and size: history tables grow forever. Use a retention policy (`HISTORY_RETENTION_PERIOD`, 2017+ / Azure SQL) or partition the history (Q384).

**Senior answer:** "Temporal tables for point-in-time state, an audit table for who and why, and a ledger or locked-down permissions when the auditor asks how we prove nobody edited the history."


### 384. Table partitioning
Table partitioning splits one large table into partitions by a column such as a date, using a partition function and scheme, while queries still see one table. It mainly helps data management, such as fast archiving through partition switching, and only helps queries when they filter on the partition column.

**How it works**
- A **partition function** defines the boundaries (for example one partition per month).
- A **partition scheme** maps each partition to a filegroup (often all to `PRIMARY`).
- The table and its indexes are created **on the scheme**. Indexes partitioned the same way are **aligned**.

The value that matters most is **partition switching**: `ALTER TABLE ... SWITCH` moves a whole partition to or from another table by changing metadata only, so no rows are copied. The other benefit is **partition elimination**, where the optimizer skips partitions that the `WHERE` clause on the partition column rules out.

```sql
CREATE PARTITION FUNCTION pf_RepaymentMonth (date)
    AS RANGE RIGHT FOR VALUES ('2026-01-01', '2026-02-01', '2026-03-01');  -- add months over time
CREATE PARTITION SCHEME ps_RepaymentMonth
    AS PARTITION pf_RepaymentMonth ALL TO ([PRIMARY]);

CREATE TABLE dbo.Repayment (
    Id            bigint IDENTITY NOT NULL,
    LoanEntryId   int            NOT NULL,
    PaymentDate   date           NOT NULL,
    AmountNpr     decimal(19,4)  NOT NULL,
    CONSTRAINT PK_Repayment PRIMARY KEY CLUSTERED (PaymentDate, Id)  -- key includes the partition column
) ON ps_RepaymentMonth (PaymentDate);

-- Archive the oldest month: a metadata-only operation, takes milliseconds
ALTER TABLE dbo.Repayment SWITCH PARTITION 2 TO dbo.Repayment_Archive2026_01;
```

**Where it helps**
- **Sliding window:** switch out old months and `SPLIT` a new boundary in, instead of deleting millions of rows with a huge log. `TRUNCATE TABLE ... WITH (PARTITIONS (2))` is also available (2016+).
- **Partition elimination:** a query with `WHERE PaymentDate >= '2026-03-01'` reads only the matching partitions.
- **Maintenance:** rebuild or compress one partition at a time, and keep old months on cheaper storage or with page compression.
- **Incremental statistics** per partition for very large tables.

**Where it does not help:** typical OLTP lookups such as "repayments for loan 1001" do not filter on `PaymentDate`. They must check **every partition**, which can be slower than one ordinary index. Partitioning is not a replacement for good indexes (Part 3, Q105).

**Pitfalls**
- A unique index that is aligned must include the partition column. `Id` alone cannot be unique without being non-aligned, and non-aligned indexes block `SWITCH`.
- Always keep an **empty partition at each end**. Splitting a partition that holds data moves rows and can take hours.
- `RANGE LEFT` vs `RANGE RIGHT` decides which partition gets the boundary value. For dates use `RANGE RIGHT` so `2026-02-01` starts the February partition.
- A function or conversion on the partition column in `WHERE` prevents elimination.

**Production considerations:** available in all editions since SQL Server 2016 SP1, up to 15,000 partitions per table. Automate boundary creation with a monthly job and alert if the last partition starts to fill. Partitioning is inside one server; spreading data across servers is **sharding**, a different decision.

**Interview tip:** say "partitioning is for managing data volume; indexing is for query speed", then give the archive example.


### 385. Backups, recovery models, RPO and RTO
SQL Server has full, differential and transaction log backups, and the recovery model (`SIMPLE`, `FULL`, `BULK_LOGGED`) decides whether log backups and point-in-time restore are possible. RPO is the data loss the business accepts; RTO is how long recovery may take.

**Backup types**
- **Full**: the whole database plus enough log to make it consistent.
- **Differential**: extents changed since the last full backup (the *differential base*). Restore = last full + latest differential.
- **Transaction log**: log records since the previous log backup. Only in `FULL`/`BULK_LOGGED`. Enables point-in-time restore.
- **Tail-log backup**: the log not yet backed up, taken after a failure (`NO_TRUNCATE`) so you lose nothing that is still on disk.
- **Copy-only**: an ad-hoc full backup that does not reset the differential base. Use it for "give me a copy for UAT".

| Recovery model | Log backups | Point-in-time restore | Typical use |
|---|---|---|---|
| `SIMPLE` | No (log truncated at checkpoint) | No, only to the last full/differential | Dev, staging, rebuildable data |
| `FULL` | Yes | Yes | Production OLTP, required for availability groups |
| `BULK_LOGGED` | Yes | Not within a log backup that contains minimally logged operations | Temporarily, during large bulk loads |

The **RPO** (recovery point objective) is set mainly by **log backup frequency**: log backups every 15 minutes give an RPO of up to about 15 minutes. The **RTO** (recovery time objective) depends on database size, the length of the restore chain and how practised the team is.

```sql
-- Nightly full, 4-hourly differential, log every 15 minutes
BACKUP DATABASE LoanDb TO URL = 'https://backup.blob.core.windows.net/sql/LoanDb_full.bak'
    WITH COMPRESSION, CHECKSUM;
BACKUP LOG LoanDb TO DISK = 'R:\Backup\LoanDb_log_1415.trn' WITH CHECKSUM;

-- Someone ran a bad UPDATE on Repayment at 14:32. Restore a copy to 14:31.
RESTORE DATABASE LoanDb_Recover FROM URL = 'https://backup.blob.core.windows.net/sql/LoanDb_full.bak'
    WITH MOVE 'LoanDb' TO 'D:\Data\LoanDb_Recover.mdf', MOVE 'LoanDb_log' TO 'L:\Log\LoanDb_Recover.ldf', NORECOVERY;
RESTORE DATABASE LoanDb_Recover FROM DISK = 'R:\Backup\LoanDb_diff_1200.bak' WITH NORECOVERY;
-- Then EVERY log backup taken after the differential, in order; skipping one breaks the log chain.
RESTORE LOG LoanDb_Recover FROM DISK = 'R:\Backup\LoanDb_log_1215.trn' WITH NORECOVERY;
-- ... 12:30, 12:45 ... 14:00, each WITH NORECOVERY ...
RESTORE LOG LoanDb_Recover FROM DISK = 'R:\Backup\LoanDb_log_1415.trn' WITH NORECOVERY;
RESTORE LOG LoanDb_Recover FROM DISK = 'R:\Backup\LoanDb_log_1430.trn' WITH NORECOVERY;
RESTORE LOG LoanDb_Recover FROM DISK = 'R:\Backup\LoanDb_log_1445.trn'
    WITH STOPAT = '2026-12-08T14:31:00', RECOVERY;
```

Restoring to a separate database and copying back only the damaged rows keeps the payments posted after 14:32.

**Restore testing**
- A backup is only proven by a **restore**. Schedule automated restores to a test server, run `DBCC CHECKDB` on the result and record the time taken. That time is your real RTO.
- `RESTORE VERIFYONLY` only checks the file is readable, not that the database is consistent.

**Pitfalls**
- `FULL` recovery with no log backups: the log grows until the disk fills.
- A full backup does not truncate the log, and an ad-hoc non-copy-only full backup breaks the next differential's base.
- Backups on the same server or storage as the database are not disaster recovery. Keep off-site or immutable copies (ransomware).
- Azure SQL Database backs up automatically (point-in-time restore up to 35 days, plus long-term retention). You still own restore testing.

**Interview tip:** start from business numbers ("at most 15 minutes of data loss, 1 hour down"), then derive the backup schedule and HA design (Q386).


### 386. High availability and disaster recovery
SQL Server offers Always On availability groups, failover cluster instances, log shipping and backups to URL/off-site, plus replication for copying data. Azure SQL adds built-in HA, geo-replication and failover groups. HA survives a server failure; DR survives losing a site.

| Option | Protects | Unit | Data copies | Failover | Typical RPO / RTO |
|---|---|---|---|---|---|
| **Availability group** (2012+) | Server, storage, site | Group of databases | Yes, one per replica | Automatic (sync commit) or manual | ~0 / seconds (sync); seconds of loss (async) |
| **Failover cluster instance** | Server/OS failure | Whole instance (logins, jobs) | No, one shared storage | Automatic | 0 / about a minute |
| **Log shipping** | Server, site | Database | Yes, restored from log backups | Manual | Minutes / minutes to an hour |
| **Transactional replication** | Not an HA tool | Tables/articles | Partial | None built in | Used for distribution and reporting |
| **Backup and restore** | Last line of DR | Database | Off-site files | Manual restore | Log backup interval / hours |

**Availability groups**
- Each replica has its own copy of the data. **Synchronous commit** waits for the secondary to harden the log (no data loss, extra commit latency, needs low network latency). **Asynchronous commit** is used for a distant DR site.
- A **listener** gives clients one name. Use `MultiSubnetFailover=True` in the connection string.
- **Readable secondaries** (Enterprise) offload reporting and backups (Q388).
- Edition notes: Standard edition 2016+ has **Basic AGs** (two replicas, one database, no readable secondary). **Contained AGs** (SQL Server 2022+) also replicate logins and Agent jobs. Otherwise you must sync logins, jobs and linked servers yourself.
- Requires the `FULL` recovery model (Q385).

A **failover cluster instance** moves the whole instance between nodes of a Windows Server Failover Cluster, but there is only one copy of the data on shared storage, so a storage failure takes it down. Many banks combine an **FCI** at the primary site with an **async AG replica** in the DR site.

**Azure options**
- **Azure SQL Database / Managed Instance**: HA built in (local replicas, optional zone redundancy); you do not build clusters.
- **Active geo-replication** (SQL Database): readable secondaries in other regions.
- **Failover groups**: geo-replication of a group of databases with read-write and read-only listener endpoints that keep the same names after failover.
- **Geo-restore** from geo-redundant backups as the cheapest, slowest DR.

**Pitfalls**
- Treating replication or a readable secondary as a backup: a `DELETE` without `WHERE` replicates instantly.
- Async DR replica: failover can lose the last seconds of committed transactions. Business must accept that, or reconcile payments after failover.
- Never testing failover. Run planned DR drills and measure the real RTO.
- Database mirroring is deprecated; use AGs.

**Senior answer:** "For a loan system I would use a synchronous AG in the primary data centre for HA, an async replica in the DR site, backups to off-site immutable storage, and quarterly failover drills, sized from the agreed RPO and RTO."


### 387. Deploying schema changes safely
Deploy schema changes through versioned, reviewed scripts in a pipeline (EF Core migrations, a DACPAC, or numbered migration scripts), keep every change backward compatible with the running app (expand-and-contract), and use online, batched operations so large tables are not locked.

The full release-by-release expand-and-contract example, batched backfills, testing and recovery plan are in (Part 7, Q264) and (Part 7, Q265). This answer focuses on the tooling choice and the SQL Server mechanics.

| Approach | Model | Strengths | Watch out for |
|---|---|---|---|
| **EF Core migrations** | Imperative, code-first; history in `__EFMigrationsHistory` | Changes live next to the model; easy for app teams | Review generated SQL (renames as drop + add); no stored procs/jobs unless written by hand |
| **DACPAC / SSDT** | Declarative: desired state in a `.sqlproj`; `SqlPackage` computes the diff | Whole schema in source control, drift reports, refactor log for renames | The generated diff can rebuild tables; `BlockOnPossibleDataLoss` must stay on |
| **Migration scripts** (DbUp, Flyway) | Ordered, hand-written scripts, applied once | Full control, DBA-friendly, easy to review | Discipline: idempotent, never edit an applied script |

With EF Core, a release pipeline should apply an **idempotent script** or a **migration bundle**, not `Database.Migrate()` at application startup. Startup migration runs on every instance, needs DDL rights for the app account, and fails half-way with no reviewer.

```bash
dotnet ef migrations script --idempotent -o LoanDb_release_42.sql
dotnet ef migrations bundle --self-contained -o efbundle
```

**Backward-compatible rules of thumb**
- Additive first: new nullable columns, new tables and new indexes are safe for the old app.
- Never rename or drop in the same release the app stops using something; contract in a later release.
- `NOT NULL` with a constant default is metadata-only on SQL Server 2012+ Enterprise and Azure SQL; on Standard it can rewrite the table.
- New `CHECK`/foreign keys validate existing rows; use `WITH NOCHECK` only as a deliberate, temporary step, because it leaves the constraint untrusted.

**Online index operations**

```sql
-- Enterprise / Azure SQL. RESUMABLE for index create is SQL Server 2019+ (rebuild: 2017+).
CREATE NONCLUSTERED INDEX IX_Installment_DueDate_Status
    ON dbo.Installment (DueDate, Status) INCLUDE (AmountDue, AmountPaid)
    WITH (ONLINE = ON, RESUMABLE = ON, MAX_DURATION = 60 MINUTES);

-- If the window closes or the build hurts production:
ALTER INDEX IX_Installment_DueDate_Status ON dbo.Installment PAUSE;
ALTER INDEX IX_Installment_DueDate_Status ON dbo.Installment RESUME;
```

An **online index build** still takes a short **Sch-M lock** at the end. If a long report holds a lock, the DDL waits and every new query queues behind it. `WAIT_AT_LOW_PRIORITY` (rebuilds since 2014, `CREATE INDEX` since SQL Server 2022) avoids that blocking chain.

**Pitfalls**
- Running DDL with no `SET LOCK_TIMEOUT`, then blocking the whole `Repayment` table at month-end.
- Schema drift: hotfixes applied by hand in production that the next DACPAC publish silently reverts.

**Interview tip:** say which tool you have used (EF migrations in LOAMS, for example), then explain why the *process* (review, idempotent script, restored-prod rehearsal, expand-and-contract) matters more than the tool.


### 388. OLTP vs OLAP and reporting
OLTP serves many short, concurrent reads and writes on current data (posting a repayment); OLAP serves few large scans and aggregations over history. Heavy reports belong on a readable secondary, a columnstore index, or a separate reporting database or warehouse.

| | OLTP | OLAP |
|---|---|---|
| Workload | Many small transactions, single-row seeks | Few large queries scanning millions of rows |
| Schema | Normalized (3NF) for integrity | Denormalized star schema: facts and dimensions |
| Data | Current state | History, snapshots, aggregates |
| Storage | Rowstore B-tree indexes | Columnstore, compressed, batch mode |
| Priority | Latency, concurrency, consistency | Throughput of scans |

A month-end "portfolio at risk" report that scans `Installment` and `Repayment` can take **shared locks**, fill the **buffer pool** with cold pages and burn CPU while tellers post payments. Options, from cheapest to biggest:

- **RCSI** (Part 3, Q121): with **`READ_COMMITTED_SNAPSHOT`**, readers use row versions, so reports no longer block postings and postings no longer block reports. It fixes blocking, not CPU or IO load. Do not reach for `NOLOCK`: it can skip or double-count rows, which is unacceptable in financial reports.
- **Readable secondary** (Q386): route reports with `ApplicationIntent=ReadOnly` to an AG secondary, or to the read scale-out replica in Azure SQL Business Critical/Premium/Hyperscale. Queries there run under snapshot isolation automatically. Data may lag by seconds, and the extra replica needs licensing.
- **Nonclustered columnstore index** (updatable since SQL Server 2016): real-time operational analytics on the OLTP table itself.
- **Reporting database or data warehouse**: load through ETL, CDC or replication into a star schema (`FactRepayment`, `DimCustomer`, `DimDate`) on SQL Server, Azure Synapse or Fabric. Best isolation and history; data is as fresh as the last load.
- **Resource Governor** (Enterprise) can cap CPU and memory for the reporting login as a short-term guard.

```sql
-- Aggregations over Repayment use batch mode on a columnstore,
-- while point lookups keep using the rowstore indexes.
CREATE NONCLUSTERED COLUMNSTORE INDEX NCCI_Repayment_Reporting
    ON dbo.Repayment (LoanEntryId, PaidOn, PrincipalPaid, InterestPaid, PenaltyPaid)
    WITH (COMPRESSION_DELAY = 30);  -- minutes; keeps hot rows in the delta store
```

```csharp
// Separate connection string for reports
"Reporting": "Server=tcp:loan-ag-listener,1433;Database=LoanDb;ApplicationIntent=ReadOnly;MultiSubnetFailover=True;..."
```

**Trade-offs:** each step trades freshness for isolation. A regulator report "as at 31 December" wants a stable snapshot from the warehouse; a collections dashboard wants minutes-old data from a secondary.

**Senior answer:** measure first (Query Store: which reports cost most), enable RCSI, move reports to a read-only replica, and build a warehouse when reports need history and cross-system data. This is CQRS at the database level (Part 4, Q146).


## 32. NoSQL databases

### 389. NoSQL database types
NoSQL ("not only SQL") means non-relational databases built around one access pattern: document stores hold JSON documents, key-value stores map keys to values, wide-column stores partition rows by key across nodes, and graph databases store nodes and relationships.

| Type | Data model | Examples | Good fit in a loan platform |
|---|---|---|---|
| **Document** | JSON/BSON documents, nested arrays, flexible fields | MongoDB, Azure Cosmos DB (NoSQL API), Couchbase | Loan application with varied KYC data and uploaded document metadata |
| **Key-value** | Opaque value by key, O(1) lookups | Redis, DynamoDB, Azure Table Storage | Sessions, OTP codes, rate limits, idempotency keys |
| **Wide-column** | Rows grouped by partition key, sorted by clustering key | Apache Cassandra, ScyllaDB, HBase, Cosmos DB for Apache Cassandra | High-volume time series: card transactions, audit events per account |
| **Graph** | Nodes and edges with properties | Neo4j, Cosmos DB for Apache Gremlin | Fraud rings: customers sharing phones, addresses, guarantors |

Most NoSQL stores are designed for **horizontal scaling**: data is spread across nodes by a **partition key** (shard key), so queries that include the key are cheap and queries that do not are expensive. You design the model from the queries, not from normalization.

```json
{
  "_id": "LN-2026-00042",
  "customer": { "customerId": 1001, "name": "Sita Sharma" },
  "principal": { "$numberDecimal": "500000.00" },
  "currency": "NPR",
  "collateral": [ { "type": "Land", "valuation": { "$numberDecimal": "1200000.00" } } ]
}
```

```text
SET otp:customer:1001 "482913" EX 300 NX
INCR ratelimit:api:customer:1001:202612081432
```

```sql
-- Cassandra CQL (wide-column): one partition per account per day, newest first
CREATE TABLE txn_by_account (account_id text, day date, ts timestamp, amount decimal,
  PRIMARY KEY ((account_id, day), ts)) WITH CLUSTERING ORDER BY (ts DESC);
```

```text
MATCH (c1:Customer)-[:HAS_PHONE]->(p:Phone)<-[:HAS_PHONE]-(c2:Customer)
WHERE c1 <> c2 RETURN p.number, collect(c2.name)
```

**Common misconceptions**
- **"NoSQL means no schema."** It means *schema-on-read*: the application still has a schema, it is just not enforced by the database unless you add one (MongoDB `$jsonSchema` validation).
- **"NoSQL means no transactions."** MongoDB has multi-document ACID transactions (replica sets since 4.0, sharded clusters since 4.2). Cosmos DB has transactional batches within one logical partition.
- **"NoSQL is always faster."** It is fast for the access pattern you designed for and slow or impossible for ad-hoc joins and reporting.

Other categories you may hear: search engines (Elasticsearch), time-series (InfluxDB) and multi-model services such as Cosmos DB. Redis beyond caching is covered in (Q395); MongoDB modelling in (Q392).


### 390. Choosing NoSQL vs relational
Choose NoSQL when the data is naturally document- or key-shaped, the schema varies, or you need horizontal scale, global distribution or very low latency. In a financial application keep the ledger, balances and repayments in a relational database and use NoSQL beside it.

**Where relational wins (system of record)**
- **Money movement** needs atomic multi-row changes: posting a repayment updates `Installment`, inserts `Repayment` and writes journal lines in one ACID transaction.
- **Constraints** (foreign keys, `CHECK`, unique keys) stop bad data at the database, not only in code. Auditors and regulators like that.
- **Ad-hoc queries and reporting**: joins, aggregates, reconciliation queries, and mature tooling for backups, point-in-time restore and auditing.
- Team skills and existing SQL Server investment matter too.

**Where NoSQL fits well**
- **Variable documents**: loan applications whose KYC fields differ by product, scanned document metadata, bank-statement analysis results.
- **Read models / projections** (CQRS): a denormalized "customer 360" document built from SQL events and served in one read.
- **Very high write volume**: event logs, API audit trails, device telemetry, card authorizations at scale.
- **Low-latency key access**: sessions, idempotency keys, rate limits, feature flags in Redis.
- **Relationship-heavy queries**: fraud detection across shared phones, addresses and guarantors in a graph database.
- **Multi-region apps** that need local reads and writes (Cosmos DB, MongoDB Atlas global clusters).

| Question to ask | Points to relational | Points to NoSQL |
|---|---|---|
| Do changes span many entities atomically? | Yes | Mostly single document |
| Is the schema stable and shared? | Yes | Varies per record |
| Are queries known in advance? | No, ad hoc | Yes, a few access patterns |
| Scale beyond one powerful server? | Not needed | Needed |

The usual design in banking is **polyglot persistence** (Q397): SQL Server stays the **system of record**, and NoSQL stores serve specific workloads, fed by an outbox or change data capture so they can always be rebuilt from SQL.

```csharp
// MongoDB .NET driver: store money as Decimal128, never double
public class LoanApplicationDoc
{
    public string Id { get; set; } = default!;
    [BsonRepresentation(BsonType.Decimal128)]
    public decimal RequestedAmount { get; set; }  // NPR
    public Dictionary<string, object> KycFields { get; set; } = new();
}
```

**Pitfalls**
- Choosing MongoDB "because it is flexible" for the ledger, then rebuilding foreign keys, joins and transactions in application code.
- Storing money as `double` in JSON. Use `Decimal128` in MongoDB or integer minor units (paisa) where `decimal` is not available.
- Cosmos DB transactions do not cross logical partitions, so "transfer between two customers" needs a different design (saga, or one partition per account plus a ledger).

**Senior answer:** "I default to SQL Server for anything that is money or a legal record. I add a document store or Redis when a specific workload (flexible applications, read models, high-volume events) is measured to need it, and I make it rebuildable from the relational source."


### 391. CAP theorem and eventual consistency
The CAP theorem says that during a network partition a distributed data store must choose between consistency (every read sees the latest write) and availability (every node still answers). Eventual consistency means replicas may differ briefly but converge once writes stop.

- **C - Consistency**: linearizability. Every read returns the most recent write or an error. This is *not* the "C" in ACID, which means constraints hold.
- **A - Availability**: every request to a non-failed node gets a non-error response.
- **P - Partition tolerance**: the system keeps working while messages between nodes are lost.

The common misconception is **"pick any two at all times."** In a distributed system partitions will happen, so P is not optional. The real choice is made *during* a partition: a **CP** system refuses some requests (the minority side of a MongoDB replica set cannot elect a primary or accept writes); an **AP** system answers with possibly stale data (Cassandra at consistency `ONE`). When there is no partition, a system can be both consistent and available.

**PACELC** completes the picture: if **P**artition, choose **A** or **C**; **E**lse, choose **L**atency or **C**onsistency. Even on a healthy network, waiting for remote replicas costs latency. That everyday trade-off matters more than the rare partition.

**Eventual consistency** guarantees convergence, not freshness. Useful in-between guarantees are **read-your-writes** (session), **monotonic reads** and **consistent prefix** (you never see writes out of order).

| Product | Knobs |
|---|---|
| **Azure Cosmos DB** | Account-level: Strong, Bounded staleness, Session (default), Consistent prefix, Eventual. Strong is not available with multi-region writes. |
| **MongoDB** | `writeConcern: { w: "majority" }`, `readConcern: "majority"` or `"linearizable"`, `readPreference` (primary vs secondaries) |
| **Cassandra** | Per-query consistency level; `QUORUM` reads + `QUORUM` writes overlap and give strong reads |
| **SQL Server AG** | Sync commit (no loss on failover) vs async commit; readable secondaries lag slightly (Q386) |

```js
// MongoDB: the repayment is acknowledged only after a majority of replicas have it,
// so a failover cannot roll it back.
db.repayments.insertOne(
  { loanId: "LN-2026-00042", amount: NumberDecimal("15250.00"), paidOn: new Date() },
  { writeConcern: { w: "majority", wtimeout: 5000 } }
);
```

**Loan-domain example:** a customer pays an installment; SQL Server commits immediately, and the mobile app's balance read model in Cosmos DB updates a second later. If the app reads from the read model, the customer may see the old balance. Fix it with session consistency, by showing "payment received, processing", or by reading the authoritative balance from SQL for that screen. Eventual consistency between microservices (outbox, messaging) is covered in (Part 5, Q190).

**Pitfalls**
- Reading from a secondary right after a write and treating the result as current.
- Using eventual consistency for anything that enforces a limit: available balance, credit limit, duplicate-payment checks. Those need a strongly consistent source or an idempotency key.

**Interview tip:** say "CAP is about behaviour during a partition; PACELC is about the latency cost the rest of the time," then give one concrete product setting you would choose and why.


### 392. Document data modelling
In MongoDB you model for the application's access patterns rather than for normal form: embed data that is read together, bounded in size and owned by the parent; reference data that is shared, grows without limit or is updated on its own.

The relational habit is "normalize first, join at query time" (Q369). In a document database the question is "which data does one screen or API call need, and how does it change?" A single-document write is always atomic, so whatever must change together is a strong candidate to live in one document.

| Embed when | Reference when |
|---|---|
| Data is read together with the parent (one round trip) | Data is read on its own or by many parents |
| The child is **owned** by the parent (installments of one loan) | The entity is **shared** (customer used by many loans) |
| The array is **bounded** (a 60-installment schedule) | The array grows **without limit** (payment history, audit events) |
| The child changes together with the parent | The child is updated independently and often |

```json
{
  "_id": "LN-2024-00125",
  "customer": { "customerId": "C-1001", "name": "Sita Sharma" },
  "principalNpr": { "$numberDecimal": "1500000.00" },
  "annualRatePct": { "$numberDecimal": "11.50" },
  "status": "Disbursed",
  "schedule": [
    { "no": 1, "dueDate": { "$date": "2025-02-15T00:00:00Z" }, "amountDueNpr": { "$numberDecimal": "32989.40" }, "paidNpr": { "$numberDecimal": "32989.40" } },
    { "no": 2, "dueDate": { "$date": "2025-03-15T00:00:00Z" }, "amountDueNpr": { "$numberDecimal": "32989.40" }, "paidNpr": { "$numberDecimal": "0" } }
  ],
  "schemaVersion": 2
}
```

Here the schedule is embedded (bounded, owned, read with the loan), the customer is a reference with a copied `name` (the **extended reference** pattern), and payments live in their own collection with a `loanId` field because they grow for the life of the loan.

**Useful patterns**
- **Subset pattern:** keep the last 10 payments embedded for the loan summary; the full history stays in a separate collection.
- **Bucket pattern:** group time-series data (daily balances) into one document per loan per month instead of one tiny document per day.
- **Computed pattern:** store totals such as `outstandingNpr` and update them in the same write as the change that affects them.
- **Schema versioning:** add a `schemaVersion` field and migrate lazily on read or in a background job.

**Pitfalls**
- **Unbounded arrays.** A document is limited to **16 MB**, and large, growing documents make every update and read more expensive long before that limit.
- Duplicated data (the copied customer name) must have an owner and an update strategy, or it silently goes stale.
- `$lookup` exists, but if every query needs it you have rebuilt a relational model without foreign keys.
- "Schemaless" is a misconception: the schema lives in code. Enforce the important rules with `$jsonSchema` collection validation.

**Interview tip:** Start with "what are the top queries and writes?" and then justify each embed or reference against them. That is the senior signal.


### 393. MongoDB indexing and querying
MongoDB indexes are B-tree indexes on document fields: single-field, compound, multikey (arrays), text, geospatial, hashed and wildcard. For compound indexes follow the ESR rule (Equality, Sort, Range) and check plans with `explain("executionStats")`.

Without a usable index a query does a **collection scan** (`COLLSCAN`), the equivalent of a table scan. Index theory is the same as in SQL Server (Part 3, Q105, Q108); what differs is the index types and the tooling.

- **Compound index:** field order matters, and a prefix of the index can serve queries, just like a composite index.
- **Multikey index:** created automatically when an indexed field holds an array; one entry per array element. A compound index can include at most one array field per document.
- **Unique, partial, sparse and TTL** options: a partial index indexes only documents that match a filter; a **TTL index** deletes documents after a time (good for sessions or idempotency keys, never for financial records).
- **Text, 2dsphere, hashed and wildcard** indexes cover text search, geospatial queries, hashed sharding and unpredictable field names.

The **ESR rule** orders compound index keys as **Equality** fields first, then **Sort** fields, then **Range** fields. Equality narrows the index to a contiguous range, the sort then reads keys in order, and the range filter applies last, so the server avoids a blocking in-memory `SORT` stage.

```js
// Query: open loans of one branch, newest disbursement first, above an amount
db.loans.find(
  { branchId: 12, status: "Disbursed", principalNpr: { $gte: NumberDecimal("500000") } },
  { _id: 0, loanNo: 1, principalNpr: 1, disbursedOn: 1 }
).sort({ disbursedOn: -1 })

// ESR: equality (branchId, status), sort (disbursedOn), range (principalNpr)
db.loans.createIndex({ branchId: 1, status: 1, disbursedOn: -1, principalNpr: 1, loanNo: 1 })

db.loans.find({ branchId: 12, status: "Disbursed" }).sort({ disbursedOn: -1 }).explain("executionStats")
```

**Reading `explain()`**
- `winningPlan` should show `IXSCAN`, not `COLLSCAN`, and ideally no `SORT` stage.
- Compare `nReturned`, `totalKeysExamined` and `totalDocsExamined`. Ideally all three are close; many more keys or documents examined than returned means a poor index.
- A **covered query** has `totalDocsExamined: 0`: the projection uses only indexed fields and excludes `_id` (unless `_id` is in the index).

**Querying**
- `find()` for filters and projection; the **aggregation pipeline** (`$match`, `$group`, `$lookup`, `$project`) for reporting. Put `$match` and `$sort` first so they can use indexes.
- A blocking sort has a 100 MB memory limit; beyond it the stage spills to disk (allowed by default since 6.0) or fails.

**Pitfalls**
- String comparisons are case-sensitive unless the index and query use the same **collation**.
- A regex without a `^` prefix anchor cannot use the index efficiently.
- Every index slows writes and uses RAM; remove unused ones (`$indexStats`).


### 394. Cosmos DB partition keys
A Cosmos DB partition key is the item property whose value decides the logical partition an item lives in. Choose a key with high cardinality that spreads storage and RU/s evenly and appears in most queries, because transactions and efficient queries are scoped to one partition.

Items with the same key value form a **logical partition**. Cosmos DB maps logical partitions to **physical partitions**, each serving up to 10,000 RU/s and 50 GB, and splits physical partitions as data grows. A single logical partition is limited to **20 GB**, and the key cannot be changed after the container is created; changing it means copying data to a new container.

**A good partition key**
- **High cardinality:** many distinct values (`customerId`, `loanId`), not `status` or `branchId`.
- **Even distribution** of both storage and request load.
- **In the filter of the hot queries:** a query with the key goes to one partition; without it the query **fans out** to every physical partition and costs more RUs.
- **Matches the transaction boundary:** `TransactionalBatch` and stored procedures work only within one logical partition.

A **hot partition** happens when one key value receives a large share of requests, for example `partitionKey = today's date` for repayment events. Every write of the day lands on one physical partition, which gets **throttled (HTTP 429)** while the provisioned RU/s on other partitions sit unused. Fixes are a different key or a **synthetic key** such as `loanId` plus a suffix.

```json
{
  "id": "rep-9f1c2a",
  "loanId": "LN-2024-00125",
  "customerId": "C-1001",
  "type": "Repayment",
  "amountNpr": 32989.40,
  "receivedOn": "2025-02-15",
  "_etag": "\"0000a51c-0000-0700-0000-67b0f1f20000\""
}
```

For this container, `/loanId` keeps a loan and its repayments together, enabling point reads and a transactional batch per loan. Note that the JSON number above is a double in most SDKs; store money as an integer of paisa or as a string if exactness matters (Part 6, Q219).

**Hierarchical partition keys** (subpartitioning) let you define up to three levels, for example `/tenantId`, `/customerId`, `/loanId`. Queries on a prefix (`tenantId` only) are routed to the relevant partitions, and one large tenant can grow beyond 20 GB because the limit applies to each full key path.

**Consistency levels** (strongest to weakest): **Strong**, **Bounded Staleness**, **Session** (the default: a client reads its own writes), **Consistent Prefix** and **Eventual**. Weaker levels cost fewer RUs for reads and give lower latency. Strong is not available with multi-region writes. See Q391 for the CAP trade-off.

**Pitfalls**
- `id` is unique only within a logical partition, not across the container.
- Cross-partition `ORDER BY` and aggregates on large containers are expensive; design a separate container or a materialized view via the change feed.

**Interview tip:** Name the key, the top query it serves and the 20 GB per-value growth check.


### 395. Redis beyond caching
Beyond caching, Redis is an in-memory data-structure server used for distributed locks, rate limiting, counters, leaderboards and delay queues (sorted sets), lightweight messaging with Streams and pub/sub, session storage and idempotency keys.

Part 7, Q233 covers Redis as a cache. The value of Redis beyond caching comes from its **atomic commands on data structures**: each command runs on a single thread, so `INCR` or `SET NX` cannot interleave with another client's command.

| Structure | Typical use in a loan system |
|---|---|
| String + `INCR` | Counters, rate limits, idempotency keys |
| Hash | Session or a small object with fields |
| Sorted set | Delay queue (score = due time), leaderboards, sliding-window limits |
| Set / HyperLogLog | Unique visitors, distinct counts |
| Stream | Durable event log with consumer groups |
| Pub/sub | Fire-and-forget notifications |

```text
-- Distributed lock: set only if absent, auto-expire after 30 s, value = unique token
SET lock:loan:LN-2024-00125 7f3c9e NX PX 30000
-- Release only if we still own it (atomic compare-and-delete via Lua)
EVAL "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end" 1 lock:loan:LN-2024-00125 7f3c9e

-- Fixed-window rate limit: 100 requests per minute per API key
INCR rl:apikey42:202502151030
EXPIRE rl:apikey42:202502151030 60 NX

-- Stream with a consumer group
XADD repayments * loanId LN-2024-00125 amountNpr 32989.40
XGROUP CREATE repayments notifier $ MKSTREAM
XREADGROUP GROUP notifier worker-1 COUNT 10 BLOCK 5000 STREAMS repayments >
XACK repayments notifier 1739612345678-0
```

**Limits of Redis locks.** A lock with a TTL is a **lease**, not a guarantee. A process can pause (GC, network) past the TTL while another process takes the lock, and with asynchronous replication a failover can lose a lock that was just granted. Redlock across several nodes reduces but does not remove these risks. For correctness, pass a **fencing token** to the protected resource or rely on the database: a unique constraint or a `rowversion` check (Part 6, Q215, Q227). Use Redis locks to avoid duplicate work, not to protect balances.

**Streams vs pub/sub**
- **Pub/sub** delivers only to subscribers connected at that moment; nothing is stored, so a restart loses messages.
- **Streams** are persisted in the stream, support **consumer groups**, acknowledgements (`XACK`), a pending list (`XPENDING`) and reclaiming stuck messages (`XAUTOCLAIM`, 6.2+). They suit modest workloads; for high-volume, long-retention messaging use RabbitMQ or Kafka (Part 5, Q182).

**Rate limiting** (Part 5, Q173): fixed window with `INCR` + `EXPIRE` is simple but allows bursts at window edges; a sliding window uses a sorted set of timestamps; a token bucket is best done in a Lua script so the read and update are atomic.

**Production considerations:** Redis keeps data in memory, so set `maxmemory` and an eviction policy, and choose persistence (RDB snapshots, AOF) deliberately. With `allkeys-lru` eviction, locks and rate-limit keys can be evicted like any cache entry.


### 396. MongoDB from .NET, transactions, and concurrency
From .NET you use the official `MongoDB.Driver`: one singleton `MongoClient`, typed `IMongoCollection<T>` and LINQ or `Builders<T>` filters. Single-document writes are atomic; multi-document ACID transactions need a replica set, and concurrency is usually optimistic via a version field.

**Setup**
- Register `IMongoClient` as a **singleton**: it is thread-safe and owns the connection pool. Creating one per request exhausts connections.
- Map POCOs by convention or with attributes / `BsonClassMap`. Configure money explicitly as `Decimal128`; do not rely on the default `decimal` representation.
- Query with LINQ (`AsQueryable()`) or `Builders<T>.Filter`, and create indexes at startup or in a migration (Q393).

```csharp
public sealed class LoanDoc
{
    [BsonId] public string Id { get; set; } = default!;           // "LN-2024-00125"
    public string CustomerId { get; set; } = default!;
    [BsonRepresentation(BsonType.Decimal128)] public decimal OutstandingNpr { get; set; }
    public int Version { get; set; }
}

// Optimistic concurrency: the update succeeds only if nobody changed the version
var filter = Builders<LoanDoc>.Filter.Eq(l => l.Id, loan.Id)
           & Builders<LoanDoc>.Filter.Eq(l => l.Version, loan.Version);
var update = Builders<LoanDoc>.Update
    .Set(l => l.OutstandingNpr, newOutstanding)
    .Inc(l => l.Version, 1);
var result = await loans.UpdateOneAsync(filter, update, cancellationToken: ct);
if (result.ModifiedCount == 0) throw new ConcurrencyConflictException(loan.Id);

// Multi-document transaction: repayment + loan balance
using var session = await client.StartSessionAsync(cancellationToken: ct);
await session.WithTransactionAsync(async (s, token) =>
{
    await repayments.InsertOneAsync(s, repayment, cancellationToken: token);
    var r = await loans.UpdateOneAsync(s, filter, update, cancellationToken: token);
    if (r.ModifiedCount == 0) throw new ConcurrencyConflictException(loan.Id);
    return true;
}, cancellationToken: ct);
```

**Transactions in NoSQL**
- "NoSQL has no transactions" is a misconception. MongoDB has multi-document ACID transactions since **4.0** (replica sets) and **4.2** (sharded clusters). They require a replica set, even in development.
- `WithTransactionAsync` retries the callback on `TransientTransactionError` and the commit on `UnknownTransactionCommitResult`, so the callback must be safe to re-run.
- Transactions have a default 60-second lifetime and cost more than single-document writes. If you need them everywhere, the data is probably modelled for a relational database (Q392).
- **Cosmos DB:** `TransactionalBatch` is atomic within one logical partition, up to 100 operations (Q394).

Concurrency in document stores is usually **optimistic concurrency**: read a `Version` (or Cosmos DB `_etag`), then update with a filter on that value. A zero `ModifiedCount` in MongoDB, or **HTTP 412 Precondition Failed** with `IfMatchEtag` in Cosmos DB, means someone else won; reload and retry or report a conflict. This is the same idea as `rowversion` in EF (Part 3, Q98, Q99). For simple counters, prefer atomic operators such as `$inc` instead of read-modify-write.

**Pitfalls**
- Use `"majority"` write concern for financial data so an acknowledged write survives a failover.
- Reads outside the session do not see uncommitted transaction writes; pass the session to every operation inside the callback.


### 397. Polyglot persistence
Polyglot persistence means using different data stores for different needs, such as SQL Server for loans and ledgers, Redis for caching and MongoDB or Cosmos DB for read models. To keep them consistent, make one store the system of record and propagate changes with the outbox pattern or change data capture.

**Typical split in a lending platform**
- **SQL Server:** customers, loans, schedules, payments, ledger. Needs ACID, constraints and reporting.
- **MongoDB / Cosmos DB:** denormalized customer 360 view, mobile-app read models, document metadata.
- **Redis:** cache, sessions, rate limits (Q395). **Elasticsearch / Azure AI Search:** full-text search.

**The core problem is the dual write.** Code that saves to SQL Server and then writes to MongoDB can fail between the two, and there is no shared distributed transaction across them. Retrying in the application does not help if the process crashes.

| Technique | How it works | Trade-offs |
|---|---|---|
| **Outbox** (Part 5, Q189) | Insert an `OutboxMessage` row in the same SQL transaction; a relay publishes it and the consumer updates the NoSQL store | Explicit domain events; extra table and relay |
| **CDC** | SQL Server Change Data Capture reads the transaction log into change tables; Debezium can stream them to Kafka | No application change; row-level, schema-coupled events |
| **Change Tracking** | Records which rows changed (keys only); a sync job reads `CHANGETABLE` and pulls current values | Light, synchronous; no history of intermediate values |
| **Reconciliation job** | Periodically compares counts or checksums and repairs drift | Safety net, not a primary mechanism |

```sql
-- Outbox written in the same transaction as the business change
BEGIN TRAN;
    UPDATE dbo.Loan SET Status = 'Disbursed', DisbursedOn = @Today WHERE LoanId = @LoanId;
    INSERT dbo.OutboxMessage (MessageId, Type, Payload, OccurredAtUtc)
    VALUES (NEWID(), 'LoanDisbursed', @PayloadJson, SYSUTCDATETIME());
COMMIT;
```

The consumer that updates the read model must be an **idempotent consumer** (Part 5, Q188), because the relay delivers **at least once**. It should also apply a change only if its **source version** (a `rowversion` or sequence number) is newer than the stored one, so a late, out-of-order message cannot overwrite fresher data.

**Reverse direction:** when the NoSQL store is the source, use MongoDB **change streams** (with a resume token) or the Cosmos DB **change feed**. In its default latest-version mode the change feed does not emit deletes, so use soft deletes with a TTL.

**Trade-offs:** Each extra store adds operations, backup, security and monitoring work, and readers of the copy see **eventual consistency** (Q391, Part 5, Q190). Balances shown for payment decisions should come from the system of record, not from a read model.

**Senior answer:** "SQL Server stays the source of truth. Other stores are projections fed by an outbox, with idempotent, version-aware consumers and a reconciliation job. I add a store only when a concrete access pattern justifies it."


## Practical database design challenge
The schema uses a customer, loan, versioned repayment schedule with installments, immutable payments split into allocations, and an append-only audit log. Money is `decimal(19,4)`, business rules are enforced by constraints, and every index is tied to a specific query.

**Assumptions:** NPR only, monthly installments, a loan can be rescheduled (new schedule version), payments can be reversed but never edited or deleted, and payment posting runs in a stored procedure or service inside one transaction.

```sql
CREATE TABLE dbo.Customer (
    CustomerId     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Customer PRIMARY KEY,
    CustomerNo     varchar(20)   NOT NULL CONSTRAINT UQ_Customer_CustomerNo UNIQUE,
    FullName       nvarchar(200) NOT NULL,
    CitizenshipNo  nvarchar(50)  NULL,
    MobileNo       varchar(20)   NULL,
    CreatedAtUtc   datetime2(3)  NOT NULL CONSTRAINT DF_Customer_Created DEFAULT SYSUTCDATETIME(),
    RowVer         rowversion    NOT NULL
);
-- Unique only when present (a plain UNIQUE constraint allows just one NULL)
CREATE UNIQUE INDEX UX_Customer_CitizenshipNo ON dbo.Customer (CitizenshipNo) WHERE CitizenshipNo IS NOT NULL;

CREATE TABLE dbo.Loan (
    LoanId          int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Loan PRIMARY KEY,
    LoanNo          varchar(20)   NOT NULL CONSTRAINT UQ_Loan_LoanNo UNIQUE,
    CustomerId      int           NOT NULL CONSTRAINT FK_Loan_Customer REFERENCES dbo.Customer (CustomerId),
    PrincipalAmount decimal(19,4) NOT NULL,
    AnnualRatePct   decimal(9,6)  NOT NULL,
    TermMonths      smallint      NOT NULL,
    Status          varchar(20)   NOT NULL CONSTRAINT DF_Loan_Status DEFAULT 'Draft',
    DisbursedOn     date          NULL,
    CreatedAtUtc    datetime2(3)  NOT NULL CONSTRAINT DF_Loan_Created DEFAULT SYSUTCDATETIME(),
    RowVer          rowversion    NOT NULL,
    CONSTRAINT CK_Loan_Principal CHECK (PrincipalAmount > 0),
    CONSTRAINT CK_Loan_Rate      CHECK (AnnualRatePct >= 0 AND AnnualRatePct < 100),
    CONSTRAINT CK_Loan_Term      CHECK (TermMonths BETWEEN 1 AND 480),
    CONSTRAINT CK_Loan_Status    CHECK (Status IN ('Draft','Approved','Disbursed','Closed','WrittenOff')),
    CONSTRAINT CK_Loan_Disbursed CHECK (Status IN ('Draft','Approved') OR DisbursedOn IS NOT NULL)
);
-- "Loans of a customer" screen; also supports the FK join
CREATE INDEX IX_Loan_CustomerId ON dbo.Loan (CustomerId) INCLUDE (LoanNo, Status);

CREATE TABLE dbo.RepaymentSchedule (
    ScheduleId    int IDENTITY(1,1) NOT NULL CONSTRAINT PK_RepaymentSchedule PRIMARY KEY,
    LoanId        int           NOT NULL CONSTRAINT FK_Schedule_Loan REFERENCES dbo.Loan (LoanId),
    VersionNo     smallint      NOT NULL,
    IsActive      bit           NOT NULL,
    Reason        nvarchar(200) NULL,          -- 'Original', 'Rescheduled after restructuring'
    CreatedAtUtc  datetime2(3)  NOT NULL CONSTRAINT DF_Schedule_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT UQ_Schedule_Loan_Version UNIQUE (LoanId, VersionNo)
);
-- At most one active schedule per loan
CREATE UNIQUE INDEX UX_Schedule_ActivePerLoan ON dbo.RepaymentSchedule (LoanId) WHERE IsActive = 1;

CREATE TABLE dbo.Installment (
    InstallmentId  bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Installment PRIMARY KEY,
    ScheduleId     int           NOT NULL CONSTRAINT FK_Installment_Schedule REFERENCES dbo.RepaymentSchedule (ScheduleId),
    InstallmentNo  smallint      NOT NULL,
    DueDate        date          NOT NULL,
    PrincipalDue   decimal(19,4) NOT NULL,
    InterestDue    decimal(19,4) NOT NULL,
    PenaltyDue     decimal(19,4) NOT NULL CONSTRAINT DF_Installment_Penalty DEFAULT 0,
    AmountDue      AS (PrincipalDue + InterestDue + PenaltyDue) PERSISTED,
    AmountPaid     decimal(19,4) NOT NULL CONSTRAINT DF_Installment_Paid DEFAULT 0,
    Status         varchar(12)   NOT NULL CONSTRAINT DF_Installment_Status DEFAULT 'Due',
    RowVer         rowversion    NOT NULL,
    CONSTRAINT UQ_Installment_Schedule_No UNIQUE (ScheduleId, InstallmentNo),
    CONSTRAINT CK_Installment_Amounts CHECK (PrincipalDue >= 0 AND InterestDue >= 0 AND PenaltyDue >= 0),
    CONSTRAINT CK_Installment_Paid CHECK (AmountPaid >= 0 AND AmountPaid <= PrincipalDue + InterestDue + PenaltyDue),
    CONSTRAINT CK_Installment_Status CHECK (Status IN ('Due','PartiallyPaid','Paid','Waived','Rescheduled'))
);
-- Overdue query: open installments by due date (filtered, so it stays small)
CREATE INDEX IX_Installment_Open_DueDate ON dbo.Installment (DueDate)
    INCLUDE (ScheduleId, InstallmentNo, AmountDue, AmountPaid)
    WHERE Status IN ('Due','PartiallyPaid');

CREATE TABLE dbo.Payment (
    PaymentId           bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Payment PRIMARY KEY,
    LoanId              int              NOT NULL CONSTRAINT FK_Payment_Loan REFERENCES dbo.Loan (LoanId),
    Amount              decimal(19,4)    NOT NULL,
    ReceivedOn          date             NOT NULL,
    Channel             varchar(20)      NOT NULL,
    ExternalReference   varchar(64)      NULL,     -- bank or wallet transaction id
    IdempotencyKey      uniqueidentifier NOT NULL CONSTRAINT UQ_Payment_IdempotencyKey UNIQUE,
    ReversalOfPaymentId bigint           NULL CONSTRAINT FK_Payment_Reversal REFERENCES dbo.Payment (PaymentId),
    CreatedAtUtc        datetime2(3)     NOT NULL CONSTRAINT DF_Payment_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy           nvarchar(128)    NOT NULL,
    CONSTRAINT CK_Payment_Channel CHECK (Channel IN ('Cash','BankTransfer','Cheque','Wallet')),
    -- A normal payment is positive; a reversal is negative and points at the original
    CONSTRAINT CK_Payment_Sign CHECK ((Amount > 0 AND ReversalOfPaymentId IS NULL)
                                   OR (Amount < 0 AND ReversalOfPaymentId IS NOT NULL))
);
CREATE UNIQUE INDEX UX_Payment_Channel_ExternalRef ON dbo.Payment (Channel, ExternalReference) WHERE ExternalReference IS NOT NULL;
CREATE UNIQUE INDEX UX_Payment_ReversedOnce ON dbo.Payment (ReversalOfPaymentId) WHERE ReversalOfPaymentId IS NOT NULL;
-- Loan statement: payments of a loan in date order
CREATE INDEX IX_Payment_Loan_ReceivedOn ON dbo.Payment (LoanId, ReceivedOn) INCLUDE (Amount, Channel);

CREATE TABLE dbo.PaymentAllocation (
    PaymentAllocationId bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_PaymentAllocation PRIMARY KEY,
    PaymentId     bigint        NOT NULL CONSTRAINT FK_Allocation_Payment REFERENCES dbo.Payment (PaymentId),
    InstallmentId bigint        NOT NULL CONSTRAINT FK_Allocation_Installment REFERENCES dbo.Installment (InstallmentId),
    Component     varchar(10)   NOT NULL,
    Amount        decimal(19,4) NOT NULL,
    CONSTRAINT CK_Allocation_Component CHECK (Component IN ('Penalty','Interest','Principal')),
    CONSTRAINT CK_Allocation_Amount CHECK (Amount <> 0),
    CONSTRAINT UQ_Allocation UNIQUE (PaymentId, InstallmentId, Component)
);
-- "How was this installment paid?" and FK checks when deleting/changing installments
CREATE INDEX IX_Allocation_InstallmentId ON dbo.PaymentAllocation (InstallmentId) INCLUDE (Component, Amount);

CREATE TABLE dbo.AuditLog (
    AuditId       bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_AuditLog PRIMARY KEY,
    TableName     sysname          NOT NULL,
    RecordId      bigint           NOT NULL,
    Action        char(1)          NOT NULL,
    ChangedAtUtc  datetime2(3)     NOT NULL CONSTRAINT DF_AuditLog_Changed DEFAULT SYSUTCDATETIME(),
    ChangedBy     nvarchar(128)    NOT NULL,
    CorrelationId uniqueidentifier NULL,
    OldValues     nvarchar(max)    NULL,
    NewValues     nvarchar(max)    NULL,
    CONSTRAINT CK_AuditLog_Action CHECK (Action IN ('I','U','D')),
    CONSTRAINT CK_AuditLog_Json CHECK ((OldValues IS NULL OR ISJSON(OldValues) = 1)
                                   AND (NewValues IS NULL OR ISJSON(NewValues) = 1))
);
-- "History of loan 125": all changes to one record in time order
CREATE INDEX IX_AuditLog_Record ON dbo.AuditLog (TableName, RecordId, ChangedAtUtc);
-- The application role may insert but never change history
DENY UPDATE, DELETE ON dbo.AuditLog TO LoanAppRole;
```

**Overdue installments query**

```sql
DECLARE @AsOf date = CAST(SYSDATETIMEOFFSET() AT TIME ZONE 'Nepal Standard Time' AS date);  -- 2016+
DECLARE @GraceDays int = 0;

SELECT  c.CustomerNo,
        c.FullName,
        l.LoanNo,
        i.InstallmentNo,
        i.DueDate,
        DATEDIFF(day, i.DueDate, @AsOf)                    AS DaysOverdue,
        i.AmountDue - i.AmountPaid                         AS OutstandingAmount,
        SUM(i.AmountDue - i.AmountPaid) OVER (PARTITION BY l.LoanId) AS LoanOverdueTotal,
        CASE WHEN DATEDIFF(day, i.DueDate, @AsOf) <= 30 THEN '1-30'
             WHEN DATEDIFF(day, i.DueDate, @AsOf) <= 60 THEN '31-60'
             WHEN DATEDIFF(day, i.DueDate, @AsOf) <= 90 THEN '61-90'
             ELSE '90+' END                                AS AgingBucket
FROM    dbo.Installment       AS i
JOIN    dbo.RepaymentSchedule AS s ON s.ScheduleId = i.ScheduleId AND s.IsActive = 1
JOIN    dbo.Loan              AS l ON l.LoanId = s.LoanId
JOIN    dbo.Customer          AS c ON c.CustomerId = l.CustomerId
WHERE   i.Status IN ('Due','PartiallyPaid')               -- literal values match the filtered index
  AND   i.DueDate < DATEADD(day, -@GraceDays, @AsOf)       -- sargable: no function on DueDate
  AND   l.Status = 'Disbursed'
ORDER BY DaysOverdue DESC, l.LoanNo, i.InstallmentNo;
```

**Design decisions**
- **Keys:** `int`/`bigint` identity surrogate keys keep the clustered index narrow and ever-increasing; business numbers (`LoanNo`, `CustomerNo`) get `UNIQUE` constraints (Q370). High-volume tables (installments, payments, allocations, audit) use `bigint`.
- **Data types:** `decimal(19,4)` for money, never `float` (Q372, Part 6, Q219); `date` for due and value dates because time of day is meaningless there; `datetime2(3)` in UTC for timestamps.
- **Constraints in the database:** CHECKs stop negative amounts, overpaid installments and invalid statuses even when a script or a second application writes directly. Foreign keys have no `ON DELETE CASCADE`: financial rows are never deleted (Part 6, Q217).

`Payment` is **immutable**: corrections are a negative reversal row, never an `UPDATE`, which keeps the ledger reconstructable. `PaymentAllocation` records which `Component` of which installment each rupee settled (usually penalty, then interest, then principal). Installment `AmountPaid` is a **denormalized total** updated in the same transaction as the allocation rows, which is what makes the filtered overdue index possible.

- **Cross-row rules:** "allocations must not exceed the payment" cannot be a CHECK constraint. The posting procedure enforces it inside one transaction, locking the loan's open installments with `UPDLOCK` (Part 3, Q120), and a nightly reconciliation compares `AmountPaid` with `SUM(PaymentAllocation.Amount)`.
- **Duplicates:** `IdempotencyKey` and the unique `(Channel, ExternalReference)` index stop a retried bank callback from posting twice (Part 6, Q222). `rowversion` columns support optimistic concurrency from EF (Part 3, Q98).
- **Schedules:** rescheduling inserts a new version and marks the old schedule's open installments `Rescheduled`, so history is preserved and the overdue query sees only the active schedule.
- **Audit:** the generic `AuditLog` is written by the application in the same transaction, with the user taken from the request context. For full row history of `Loan` and `Installment`, system-versioned **temporal tables** (2016+) are a strong complement (Q383, Part 6, Q199).

**Pitfalls**
- Filtered indexes and indexed computed columns need `SET QUOTED_IDENTIFIER ON` and `ANSI_NULLS ON` in every session that modifies the table, or the insert fails.
- A filtered index is used only when the query's predicate matches it; a parameterized `@Status` would not match.
- `DATEDIFF(day, ...)` counts date boundaries, which is exactly right for `date` columns; with `datetime` values it can surprise.

**Production considerations:** At tens of millions of installments, partition `Installment` and `AuditLog` by date (Q384) and run aging reports from a readable secondary (Q388).


---

## Interview delivery tips
- For design questions, start from the business rules (what must never happen) and derive keys, constraints, and indexes from them.
- Say which database and version you are talking about; behaviour differs between SQL Server, PostgreSQL, MongoDB, and Cosmos DB.
- In financial systems, argue for correctness first: exact numeric types, constraints in the database, transactions, and an audit trail.
- Treat NoSQL as a trade-off, not an upgrade: name the access pattern it serves and the consistency you give up.
