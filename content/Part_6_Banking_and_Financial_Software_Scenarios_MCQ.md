# Part 6 – Banking and Financial Software Scenarios: Interview multiple-choice questions

### Q195

**Question:** In a legacy loan system, 14 different code paths set `application.Status = "Approved"` directly, and a bug let an application jump from Draft straight to Approved. What is the best structural fix?

- [ ] Hide the Approve button in the UI unless the application is currently in PendingApproval status
- [x] Route every change through one `TransitionTo` method that checks an allowed-transition table
- [ ] Replace the status string with an integer code so that typos can no longer occur
- [ ] Adopt a generic workflow engine so business users can draw the flow visually

**Explanation:** An explicit state machine with an allowed-transition table, enforced on the server in one place, makes invalid jumps impossible and gives one point for history and events. Hiding the button only changes the UI; the API can still be called directly.

### Q196

**Question:** A father pledges his land for his son's NPR 10M term loan, and the same land also secures the father's own overdraft facility. Which model handles this correctly?

- [ ] `Collateral` holds a single `LoanId` foreign key and an `OwnerCustomerId` foreign key
- [ ] `Loan` holds a `CollateralId` foreign key, and the borrower is assumed to be the owner
- [ ] `Customer` owns many `Collateral` rows, and each `Loan` copies the collateral value it relies on
- [x] Facility–Collateral and Collateral–Owner junctions carrying allocated value and ownership share

**Explanation:** One property can secure several facilities and the owner can be a third party, so both relationships are many-to-many with business data on the link. A single `LoanId` on the collateral cannot express the second pledge, and assuming owner = borrower breaks third-party collateral.

### Q197

**Question:** Which approach actually guarantees that a loan cannot be approved without its mandatory documents?

- [x] The server-side `Approve` method requires every mandatory document verified and unexpired, or waived
- [ ] The UI disables the Approve button until every item on the mandatory document checklist shows as uploaded
- [ ] A nightly report lists approved loans with missing documents so the branch manager can follow up
- [ ] The approval API checks that at least one file of each mandatory document type has been uploaded

**Explanation:** Enforcement belongs in the domain at the transition, and "uploaded" is not enough: a document must be verified by a checker and still valid (valuations expire). The upload-only API check is the tempting option, but it would accept a rejected or expired document.

### Q198

**Question:** The approval matrix for home loans is: up to NPR 5M, Branch Manager; above 5M up to 20M, Branch Manager → Regional Credit Head; above 20M, add the Chief Credit Officer. A customer group already has NPR 12M outstanding and applies for a NPR 4M home loan. Which route should be generated?

- [ ] Branch Manager only, because the new loan itself is below 5M
- [ ] Regional Credit Head only, because the exposure is between 5M and 20M
- [x] Branch Manager → Regional Credit Head, based on the 16M total exposure
- [ ] Branch Manager → Regional Credit Head → Chief Credit Officer, as 12M + 4M is near 20M

**Explanation:** Approval authority is based on total customer/group exposure (existing 12M + new 4M = 16M), not just the new loan, and levels are sequential. Using only the new loan amount is the classic mistake that lets large exposures be approved at branch level in small pieces.

### Q199

**Question:** Loan changes are audited by an EF Core `SaveChangesInterceptor`. Support runs a data fix with `ExecuteUpdateAsync` to correct interest rates on 300 loans. What happens to the audit trail?

- [ ] The interceptor records it, because every EF Core write passes through `SaveChanges`
- [x] The fix bypasses the interceptor; temporal tables, triggers or controlled scripts must cover it
- [ ] The interceptor records it only when change tracking is enabled for the `LoanEntry` entity
- [ ] SQL Server writes the application user into the transaction log, so the audit is still complete

**Explanation:** `ExecuteUpdate`/`ExecuteDelete`, raw SQL and stored procedures go straight to the database without the change tracker, so a `SaveChanges` interceptor never sees them. Database-level capture (temporal tables or triggers) plus approved, logged data-fix scripts close that gap.

### Q200

**Question:** Permissions are issued as claims in a JWT with an 8-hour lifetime. At 10:00 an administrator revokes a credit officer's `application.approve` permission. What is the risk, and the usual mitigation?

- [ ] No risk: ASP.NET Core re-reads the user's permissions from the database on every request
- [ ] No risk: the token is rejected immediately because its claims no longer match the database
- [ ] The officer keeps the permission until the role name is removed from every `[Authorize(Roles)]`
- [x] The officer can approve until the token expires; use short-lived tokens or server-side lookups

**Explanation:** A JWT is self-contained, so its claims stay valid until expiry regardless of database changes. Short token lifetimes, or a server-side permission lookup with a short cache, make revocations take effect promptly.

### Q201

**Question:** A Branch 12 user changes the URL from `/loans/4521` to `/loans/4522`, a Branch 7 loan. The `DbContext` has a branch-scope global query filter. Following the recommended design, what does the API return?

- [x] 404 Not Found, because the filtered query returns null and existence is not revealed
- [ ] 403 Forbidden, because the user is authenticated but the loan is outside their branch scope
- [ ] 401 Unauthorized, so that the user can sign in again under a different branch context
- [ ] 200 OK with masked fields, so that the UI can show the loan belongs to another branch

**Explanation:** The global filter makes out-of-scope rows invisible, so the lookup returns null and the API answers 404, which avoids confirming that loan 4522 exists (an IDOR/enumeration defence). 403 would leak existence; it is used for in-scope resources the user still may not act on, such as an amount over their limit.

### Q202

**Question:** A disbursed, active loan has two change requests: the customer's new mobile number, and a tenure extension from 5 to 7 years. How should they be handled?

- [ ] Both are edited on the loan screen by an authorized user, and both are recorded in the audit log
- [ ] Both go through an amendment request that is re-approved at the original approval level
- [x] The mobile number is an audited edit; the tenure goes to amendment, re-approval and restructuring
- [ ] The mobile number needs maker-checker; the new tenure is picked up automatically by the nightly schedule job

**Explanation:** Administrative fields can be edited with permission and audit, but a material credit term changes the approved decision and, after disbursement, is a restructuring with accounting and regulatory effects. Sending both through re-approval is over-control for contact details, and terms are never silently changed by a job.

### Q203

**Question:** `LoanEntry` is a SQL Server temporal table. A rate cut is entered and approved on 10 March, effective from 1 April. An auditor asks which rate applied to interest accrued on 20 March. Which statement is true?

- [ ] `TemporalAsOf` for 20 March returns the rate that should have applied to the interest for that day
- [x] Temporal tables record when the row changed in the database; the effective date needs its own column
- [ ] Temporal periods are stored in server local time, so the query must use Nepal local time for 20 March
- [ ] The temporal history automatically records which application user made each change

**Explanation:** System time (when the database changed) differs from business time (when the rate applies): as of 20 March the row already shows the new rate, though it was not effective until 1 April. Store `EffectiveFrom`/`EffectiveTo` explicitly; temporal periods are UTC and do not capture the app user.

### Q204

**Question:** A legacy job sets `LoanEntry.Status = 'Overdue'` when an installment is missed, but nothing clears it after the customer pays, so reports are wrong. What is the better design?

- [x] Keep the stored lifecycle status, and derive DPD and aging daily from unpaid installments
- [ ] Add a trigger that resets the status to Active whenever any repayment row is inserted for the loan
- [ ] Store Overdue as a separate flag that the cashier clears after accepting the payment
- [ ] Keep Overdue as a lifecycle state and add a manual transition back to Active

**Explanation:** Overdue is a condition computed from data (days past due and aging bucket), not a workflow state, so it should be derived and recalculated rather than stored and forgotten. The trigger is tempting but wrong: a partial payment can still leave the loan overdue.

### Q205

**Question:** This stored procedure runs with default settings (`XACT_ABORT OFF`) and no `TRY...CATCH`. The second `INSERT` fails with a foreign key violation. What is the result?

```sql
BEGIN TRAN;
    INSERT dbo.Customer (CitizenshipNo, FullName) VALUES (@CitNo, @Name);
    INSERT dbo.LoanFacility (CustomerId, ProductId, SanctionedLimit)
    VALUES (SCOPE_IDENTITY(), @BadProductId, @Limit);   -- FK violation
COMMIT;
```

- [ ] The whole transaction is rolled back automatically when the foreign key error is raised
- [ ] The `COMMIT` fails because the foreign key error has made the transaction uncommittable (doomed)
- [ ] Nothing is committed, because SQL Server keeps the transaction open waiting for `ROLLBACK`
- [x] The customer row is committed without a facility; only the failing statement was rolled back

**Explanation:** With `XACT_ABORT OFF`, a constraint violation is statement-terminating: execution continues and `COMMIT` saves the customer, leaving an orphan. `SET XACT_ABORT ON` plus `TRY...CATCH` with `ROLLBACK` (or one EF `SaveChanges` for the whole graph) makes the operation all-or-nothing.

### Q206

**Question:** The `Property` table stores both `AreaOriginal` (for example `'0-4-2-0'` in Ropani-Aana-Paisa-Daam) and `AreaSqm decimal(14,4)`. What is the main reason for keeping both?

- [ ] Ropani-based notation cannot be converted to square metres with any useful accuracy
- [ ] `AreaSqm` exists only because SQL Server cannot index `nvarchar` columns efficiently
- [x] The original keeps legal fidelity to the Lalpurja; m² is one canonical unit for calculation
- [ ] The original notation drives all of the calculations, and m² is kept only for display in reports

**Explanation:** The certificate's notation must be reproduced exactly for legal purposes, while hilly (R-A-P-D) and Terai (B-K-D) units need a common canonical value for valuation and comparison. Conversion factors are well known and should live in a business-approved reference table.

### Q207

**Question:** Why model `LoanEntry`–`Property` in EF Core with an explicit `LoanCollateral` entity instead of an implicit many-to-many (skip navigations only)?

- [ ] EF Core cannot map many-to-many relationships at all without a junction entity class
- [x] The link carries business data such as allocated value, charge rank and valuation used
- [ ] Implicit join tables always cascade deletes, and this behaviour can never be configured otherwise
- [ ] SQL Server creates indexes on foreign key columns only for explicit junction entities

**Explanation:** The relationship itself has payload (allocated value, charge rank, `ValuationId`, active flag, dates), so it must be a first-class entity. EF Core has supported implicit many-to-many since version 5, and delete behaviour is configurable; SQL Server never indexes foreign keys automatically.

### Q208

**Question:** A property's latest approved distress value is NPR 8,000,000. It has an active allocation of 5,000,000 to loan X and a released (inactive) allocation of 2,000,000 from closed loan Y. An officer pledges 3,000,000 to new loan Z. What should happen?

- [x] Allowed: 3,000,000 is available, because released allocations are not counted
- [ ] Rejected: only 1,000,000 is available once all allocation rows are summed
- [ ] Allowed up to market value instead, as distress value is only a reporting figure
- [ ] Rejected: a property with an active pledge cannot secure any other loan

**Explanation:** Available value = eligible value − sum of **active** allocations = 8M − 5M = 3M. Released allocations are kept for history but no longer consume value; one property can secure several loans as long as the total stays within the eligible value.

### Q209

**Question:** Which design best prevents duplicate land records, including when two officers save the same parcel at the same moment?

- [ ] A unique index on `KittaNo` exactly as the user typed it on the entry screen
- [ ] A unique index on `KittaNoNormalized` alone, since Kitta numbers are unique nationally
- [ ] An application check that searches existing records before insert, with no DB constraint
- [x] A unique index on local unit, ward, map sheet and normalized Kitta, for non-deleted rows

**Explanation:** Kitta numbers are unique only within a location, and raw input varies (Devanagari digits, separators), so the key must be location + normalized Kitta. Only a database constraint is safe against concurrent inserts; the application check is for a friendly message.

### Q210

**Question:** A new entry has the same normalized Kitta number and Malpot office as an existing property. The old record uses a former VDC name and ward, the owner is "Shrestha" in one and "Shreshtha" in the other, and no citizenship number matches. What should the matching process do?

- [ ] Merge the records automatically, since Kitta and Malpot together identify the land
- [ ] Treat them as different properties, because the recorded ward numbers do not match exactly
- [x] Flag a possible match for a reviewer's side-by-side decision, which is then audited
- [ ] Compare owner names with `SOUNDEX` and merge when `DIFFERENCE` returns 4

**Explanation:** Without a citizenship match and with only a fuzzy name match, this is a "possible" match: a human confirms it after mapping the former VDC to the current local unit. `SOUNDEX` is built for English pronunciation and is unreliable for Nepali transliterations, and silent merges are risky.

### Q211

**Question:** Three siblings jointly own a plot, one third each. Why does the design store `ShareNumerator`/`ShareDenominator` instead of a `decimal(5,2)` percentage?

- [ ] SQL Server cannot validate percentage columns of a decimal type with a `CHECK` constraint
- [x] 33.33% three times is 99.99%, which breaks the 100% rule; fractions sum exactly
- [ ] Fractions let a per-row `CHECK` constraint ensure all owners total 100%
- [ ] The Land Revenue Office rejects percentages on ownership certificates

**Explanation:** Fractions represent one third exactly, so "current shares total exactly 1" can be validated; percentages can be derived for display. A per-row `CHECK` cannot see other rows, so the total is enforced in the `Property` aggregate inside the transaction.

### Q212

**Question:** A property with fair market value NPR 10,000,000.00 is owned one third each by owners 101, 102 and 103. Using the largest remainder method with ties broken by ascending owner ID, what are the allocations?

- [ ] 3,333,333.33 each; the remaining 0.01 is written off as a rounding difference
- [ ] 3,333,333.33 / 3,333,333.33 / 3,333,333.34, where the last owner takes the cent
- [ ] 3,333,333.34 each, because each share is rounded half away from zero
- [x] 3,333,333.34 / 3,333,333.33 / 3,333,333.33, where owner 101 receives the cent

**Explanation:** Each share is floored to 3,333,333.33, leaving 0.01; all remainders are equal, so the tie-break gives the cent to owner 101 and the total is exactly 10,000,000.00. Note that 3,333,333.333… rounds to .33, not .34, and writing off the cent breaks reconciliation.

### Q213

**Question:** Loan LN-4521 was sanctioned last year using valuation #17 of its collateral. Today valuation #42 is approved with a lower distress value. What should the system do?

- [x] Keep #17 as the sanction valuation; use #42 for current coverage and shortfall alerts
- [ ] Update the stored figures on valuation #17 so that every report shows the current value
- [ ] Re-point the allocation's `ValuationId` to #42 so all reports use one valuation
- [ ] Delete #17, because a superseded valuation is not needed after a new approval

**Explanation:** Valuations are never overwritten: `LoanCollateral.ValuationId` records what the credit decision used, so audits of the sanction stay correct. The new approved valuation becomes current and triggers a coverage recalculation and a shortfall alert if needed.

### Q214

**Question:** This query should return the latest **approved** valuation per property. What is wrong with it?

```sql
SELECT PropertyId, MarketValue
FROM (SELECT v.*, ROW_NUMBER() OVER (PARTITION BY PropertyId
                                     ORDER BY ValuationDate DESC) AS rn
      FROM dbo.Valuation v) x
WHERE rn = 1 AND Status = 'Approved';
```

- [ ] `ROW_NUMBER` cannot be filtered in the outer `WHERE` of a derived table
- [ ] It returns two rows for a property when two valuations share the same date
- [x] A property whose newest row is a Draft disappears instead of falling back
- [ ] `PARTITION BY` restarts numbering per date, so several rows get `rn = 1`

**Explanation:** The status filter is applied after ranking, so if the newest row is a draft, `rn = 1` is that draft and the property is dropped; filter `Status = 'Approved'` inside the subquery. Same-date ties do not produce duplicates (`ROW_NUMBER` is unique), but they do make the choice non-deterministic, so add `Id DESC` as a tie-breaker.

### Q215

**Question:** `Collateral` has a `rowversion` column. Two officers load the same property, each sees NPR 5,000,000 available, and each pledges an amount by adding a new `LoanCollateral` row through `property.Pledge(...)`; the property row itself is not modified. Both call `SaveChangesAsync` at the same moment. What happens?

- [ ] The second save throws `DbUpdateConcurrencyException`, since the root entity has a `rowversion`
- [x] Both saves succeed, because no `UPDATE` hits the root, so its `rowversion` is never checked
- [ ] SQL Server blocks the second insert until the first commits, then rejects it as a duplicate
- [ ] EF Core re-runs the domain check on save and throws a `DomainException` for the second one

**Explanation:** EF only includes a concurrency token in the `WHERE` of an `UPDATE`/`DELETE` of that row; inserting child rows does not touch the root, so both pledges commit and the property is over-pledged. The domain method must update the root (or mark it modified), or the save must use an `UPDLOCK` with a transactional re-check.

### Q216

**Question:** An auditor asks two questions about a property: (1) "Who legally owned it on 2024-06-01?" and (2) "What did our system show as the owner on 2024-06-01, before last month's data-entry correction?" Which mechanisms answer them?

- [ ] Both come from the temporal table, queried with `FOR SYSTEM_TIME AS OF '2024-06-01'`
- [ ] Both come from the `ValidFrom`/`ValidTo` columns on the `PropertyOwner` rows
- [ ] (1) comes from the application audit log, and (2) comes from the `ValidFrom`/`ValidTo` columns
- [x] (1) comes from `ValidFrom`/`ValidTo`, and (2) comes from the temporal (system-time) history

**Explanation:** Legal ownership is business (valid) time, maintained from registry dates; what the database contained at a moment is system (transaction) time, captured by temporal tables or an audit log. Answering both needs a bitemporal design; a corrected registration date would make the temporal table wrong for question (1).

### Q217

**Question:** `Property` has the global query filter `p => !p.IsDeleted`, and `LoanCollateral.Property` is a **required** navigation. A property is soft-deleted. What does `db.LoanCollaterals.Include(lc => lc.Property).ToListAsync()` return?

- [x] The `LoanCollateral` rows linked to that property are filtered out as well
- [ ] Those `LoanCollateral` rows are returned with `Property` set to `null`
- [ ] The query throws, because a required navigation cannot be loaded as `null`
- [ ] Those rows are returned with the property, as filters are skipped inside `Include`

**Explanation:** For a required relationship EF Core uses an inner join, and the principal's filter removes the row, so the dependents silently disappear (EF Core warns about this configuration). This is why historical reports on financial records need `IgnoreQueryFilters()` or careful relationship design.

### Q218

**Question:** A schedule is calculated in C# and checked by a SQL Server report. What do these produce?

```csharp
Console.WriteLine(Math.Round(2.345m, 2));
```
```sql
SELECT ROUND(2.345, 2);
```

- [ ] 2.35 in C# and 2.350 in SQL Server
- [ ] 2.34 in C# and 2.340 in SQL Server
- [x] 2.34 in C# and 2.350 in SQL Server
- [ ] 2.35 in C# and 2.340 in SQL Server

**Explanation:** `Math.Round` defaults to banker's rounding (`MidpointRounding.ToEven`), so the midpoint goes to the even digit 4, while T-SQL `ROUND` rounds half away from zero. Always pass the mode explicitly through one central helper to avoid 1-paisa mismatches.

### Q219

**Question:** What happens with this repayment logic?

```csharp
double outstanding = 0.3;
outstanding -= 0.1;   // first repayment
outstanding -= 0.2;   // second repayment
if (outstanding == 0) loan.Close();
```

- [ ] The loan closes, because doubles are exact for values with one decimal place
- [x] The loan stays open, because `outstanding` is a tiny non-zero value near -2.8E-17
- [ ] The loan closes, because the compiler folds the constants into exact decimals
- [ ] The loan stays open, because subtracting below zero turns `outstanding` into `NaN`

**Explanation:** 0.1, 0.2 and 0.3 have no exact binary representation, so 0.3 − 0.1 − 0.2 leaves about −2.78E-17 and the equality check fails. Using `decimal` (0.3m − 0.1m − 0.2m == 0m) gives exactly zero.

### Q220

**Question:** Loan LN-4521 has NPR 100,000 outstanding. Two repayments of 10,000 are posted at the same moment; each request reads 100,000, computes 90,000 and writes it, leaving 90,000 instead of 80,000. Which fix prevents this?

- [ ] Wrap each posting in an explicit transaction at the default `READ COMMITTED` isolation level
- [ ] Load the loan with `AsNoTracking()` so that each request works on fresh data
- [ ] Recalculate the outstanding in the browser before the second repayment is submitted
- [x] Lock the loan row with `UPDLOCK` in the transaction, or check a `rowversion` and retry

**Explanation:** This is a lost update: under `READ COMMITTED` both transactions can read 100,000 because shared locks are released after the read. Serializing with `UPDLOCK` (or optimistic `rowversion` with retry, or an atomic `UPDATE ... SET Outstanding = Outstanding - @Amt`) makes the second posting see 90,000.

### Q221

**Question:** A developer wraps the whole loan origination (application, approval days later, then disbursement via the core banking API) in one `TransactionScope`. What is the senior alternative?

- [x] A sequence of short local transactions with explicit states, idempotency and compensations
- [ ] One distributed MSDTC transaction spanning the LMS and core banking for the whole process
- [ ] One long transaction at `SNAPSHOT` isolation, so that no locks are held while users decide
- [ ] One transaction per screen, rolling back the earlier screens' commits if a later step fails

**Explanation:** A business transaction spans days, users and systems, so it is implemented as several short database transactions, each leaving a valid intermediate state such as `PendingApproval`, with sagas, compensations and reconciliation. A committed transaction cannot be rolled back later, and snapshot isolation still keeps a transaction open for days.

### Q222

**Question:** A payment gateway retries its "payment succeeded" callback, so the same notification with gateway reference `TXN-88231` arrives twice, milliseconds apart, on two servers. What is the strongest protection against a double posting?

- [ ] A C# check that queries for an existing repayment with that reference before inserting
- [ ] Disabling the Pay button on the customer's payment page after the first click
- [x] A unique index on the gateway reference, with the violation treated as a duplicate
- [ ] A nightly query that flags same-amount repayments posted within ten minutes

**Explanation:** Both requests can pass a check-then-insert at the same moment; only a database uniqueness constraint guarantees one row, and the second attempt then returns the original result. The UI change does not help with server-to-server retries, and the nightly query only detects after the fact.

### Q223

**Question:** A new "Legal review" stage is added to the collateral-release workflow while 40 release requests are in progress. With versioned workflow definitions, as designed, what happens?

- [ ] All in-flight requests move into the new stage at their next action
- [x] In-flight requests keep their original version; new requests use the new one
- [ ] In-flight requests are cancelled and must be resubmitted under the new version
- [ ] The new version is held back until every in-flight request has completed

**Explanation:** Each `WorkflowInstance` keeps the `DefinitionId` (version) it started with, so changing configuration affects only new instances and in-flight approvals are not silently altered. Holding the change back or cancelling requests would block or disrupt work unnecessarily.

### Q224

**Question:** A loan was approved at NPR 8M by a Regional Credit Head, who was later promoted to Chief Credit Officer; the loan was then amended to 12M. The history table stores only `InstanceId`, `Action`, `ActedBy` and `ActedAtUtc`, and the timeline screen joins it to the current loan and user tables. What is the problem?

- [ ] None; joining to the current tables always reproduces what the approver saw
- [ ] The history becomes editable, because joined views allow `UPDATE` through them
- [ ] Only performance suffers, because joins on a large history table are slow
- [x] The timeline shows a CCO approving 12M, which misrepresents the decision

**Explanation:** History must denormalize what can change later: the actor's role at that time and a snapshot of the decision data (amount, rate, risk grade). Otherwise later amendments and role changes rewrite what the audit appears to show.

### Q225

**Question:** A reminder job is scheduled for 00:30 Nepal time (UTC+05:45) and takes its business date from `DateOnly.FromDateTime(DateTime.UtcNow)`. What goes wrong?

- [x] It uses the previous day's date, because 00:30 in Nepal is 18:45 UTC of the day before
- [ ] It uses the next day's date, because UTC is ahead of Nepal time by five hours and 45 minutes
- [ ] Nothing, because SQL Server converts the UTC date to the server's local date on insert
- [ ] It throws, because `DateOnly.FromDateTime` rejects `DateTime` values of kind `Utc`

**Explanation:** Nepal is ahead of UTC, so just after local midnight the UTC date is still yesterday and every "due in 3 days" or "1 day overdue" reminder fires a day late. Run against the bank's business date (after end-of-day), not the server clock.

### Q226

**Question:** The end-of-day server was down on Monday and Tuesday. On Wednesday night the EOD job (interest accrual, penalty, DPD and aging, classification) starts. What should it do?

- [ ] Process only Wednesday, accruing three days of interest in a single step
- [ ] Skip the missed dates, leaving them for the month-end process to correct
- [x] Process Monday, then Tuesday, then Wednesday in order, via a control table
- [ ] Run Monday, Tuesday and Wednesday in parallel and merge all of the results

**Explanation:** Each business date's steps depend on the previous date's results (penalties and DPD change daily, and classification follows DPD), so missed dates are caught up sequentially and tracked in a business-date control table. A single three-day accrual would get penalties, DPD and day-level history wrong.

### Q227

**Question:** The EOD accrual job accidentally runs on two servers at once, and both reach loan 501 for business date 2025-06-30. Which measure still guarantees the loan is accrued only once, even if the single-runner lock fails?

- [ ] The Hangfire `[DisableConcurrentExecution]` attribute placed on the recurring job method
- [x] A primary key on `(LoanId, AccrualDate)`, with row and balance in one transaction
- [ ] A `JobRun` row with status Running, checked at the start of each run
- [ ] An `AnyAsync` check for an existing accrual row before calculating

**Explanation:** Only the database uniqueness guarantee holds under every race: the second insert fails, its transaction rolls back the balance change too, and the error is ignored as "already processed". The lock attributes and the `AnyAsync` check are useful layers, but two processes can pass a check-then-act at the same moment.

### Q228

**Question:** A C# unit test with the captured inputs gives the same EMI schedule on every machine, including the production server. But the values stored in production, produced by a legacy stored procedure, differ by 0.01 on a few installments. What is the most likely cause?

- [ ] The server culture, where a comma decimal separator misreads the principal amount
- [ ] The server time zone, where `DateTime.Now` changes the number of days in a period
- [ ] The `decimal` type, which rounds differently on the Windows and Linux runtimes
- [x] Midpoint rounding: T-SQL `ROUND` goes away from zero, `Math.Round` goes to even

**Explanation:** A 0.01 difference on only some lines is the signature of midpoint rounding differences between two implementations of the calculation. A culture or day-count error would produce much larger differences, and `decimal` arithmetic is deterministic across platforms.
