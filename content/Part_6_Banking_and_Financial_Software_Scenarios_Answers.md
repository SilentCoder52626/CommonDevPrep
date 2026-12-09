# Part 6 – Banking and Financial Software Scenarios
## Senior .NET Developer Interview Answers

Answers follow questions 195–228 in the original interview preparation guide. These questions connect technical knowledge to **loan management, collateral, and financial workflow** scenarios, which is your strongest interview area. Examples use ASP.NET Core / EF Core and SQL Server, with notes for legacy ASP.NET MVC 5 / EF6 systems. The property section uses the **Nepal land-registry context** implied by the source questions (Kitta Number, Malpot). Regulatory thresholds, approval limits, and policies shown are **illustrative**: always follow the actual bank policy and central-bank directives.

> **How to use these answers in an interview:** each question is a design question. Connect it to what you built or maintained in LOAMS / XmartCredit, using the structure *requirement → design → data model → enforcement → failure handling → audit*. Describe only what you actually implemented, and present the rest as how you would design it.

### Topics covered
- Loan origination workflow, core entity modelling, mandatory documents, multi-level approvals
- Audit trails, role-based permissions, branch-level data isolation
- Post-approval changes, historical versions, status tracking, transactional loan creation
- Land and building collateral design, LoanEntry–Property–Owner–Valuation relationships
- Shared collateral, duplicate prevention, property matching, multiple owners, fair-value allocation
- Valuation history, latest valuation, concurrent allocation changes, ownership history, soft delete
- Decimal precision, avoiding floating point, transaction-safe calculations
- Database vs business transactions, duplicate prevention, multi-stage workflows and history
- Overdue reminders, background calculation jobs, preventing double processing, environment-specific calculation bugs

---

## 13. Loan management system

### 195. How would you design a loan origination workflow?

**Loan origination** is the process from a customer's application to a disbursed loan. It is a **long-running business process** (days to weeks) with many participants, rules, and documents. Model it as an **explicit, configurable state machine**, not as scattered status updates.

**Typical stages**
```
Application ─► KYC/AML check ─► Document collection ─► Credit appraisal ─► Collateral valuation
   (Draft)        (screening)      (checklist)         (income, DBR, credit   (valuator report,
                                                        bureau report, risk)    legal verification)
     ─► Recommendation ─► Approval (authority levels) ─► Offer / Sanction letter ─► Customer acceptance
     ─► Security documentation (mortgage deed, lien registration at the Land Revenue Office)
     ─► Disbursement ─► Servicing (schedule, repayments)
Side exits: Returned for rework · Rejected · Withdrawn by customer · Expired (offer not accepted in time)
```

**Design elements**
| Element | Design |
|---|---|
| **State machine** | `LoanApplication.Status` with an explicit **allowed-transition table**; each transition has a required permission and preconditions |
| **Configurable per product** | Required documents, appraisal checks, approval levels, and SLAs per loan product (home, business, vehicle, gold), stored in configuration tables, not hard-coded |
| **Tasks / work queues** | Each stage creates a task for a role and branch (`Credit Officer – Branch 12`), with an SLA and escalation |
| **Rules / validations** | Eligibility (age, income, debt burden ratio), exposure limits, collateral coverage, mandatory documents (Q197) |
| **Integrations** | Credit bureau, KYC/AML screening, core banking (account opening, disbursement), document storage |
| **Audit and history** | Every transition with user, time, comment, before/after data (Q199, Q224) |
| **Notifications** | Customer and staff notifications via outbox (Part 4, Q150) |

```csharp
public enum ApplicationStatus { Draft, Submitted, KycInProgress, DocumentsPending, UnderAppraisal, ValuationPending,
                                Recommended, PendingApproval, Approved, OfferIssued, Accepted, SecurityDocumentation,
                                ReadyForDisbursement, Disbursed, Returned, Rejected, Withdrawn, Expired }

public sealed class LoanApplication : AggregateRoot
{
    private static readonly Dictionary<ApplicationStatus, ApplicationStatus[]> Allowed = new()
    {
        [ApplicationStatus.Draft]           = [ApplicationStatus.Submitted, ApplicationStatus.Withdrawn],
        [ApplicationStatus.UnderAppraisal]  = [ApplicationStatus.ValuationPending, ApplicationStatus.Recommended, ApplicationStatus.Returned, ApplicationStatus.Rejected],
        [ApplicationStatus.PendingApproval] = [ApplicationStatus.Approved, ApplicationStatus.Returned, ApplicationStatus.Rejected],
        [ApplicationStatus.Approved]        = [ApplicationStatus.OfferIssued],
        // ...
    };

    public ApplicationStatus Status { get; private set; }

    public void TransitionTo(ApplicationStatus next, string userId, string? comment, DateTime nowUtc)
    {
        if (!Allowed.TryGetValue(Status, out var targets) || !targets.Contains(next))
            throw new DomainException($"Invalid transition {Status} → {next}.");
        AddHistory(Status, next, userId, comment, nowUtc);   // Q224
        Status = next;
        AddDomainEvent(new ApplicationStatusChanged(Id, next));
    }
}
```

**Senior considerations**
- **Server-side enforcement** of every rule and transition. The UI only reflects them.
- **Concurrency:** two officers acting on the same application → `rowversion` (Q215).
- **Configurability vs complexity:** a **custom state machine with configuration tables** is often clearer and easier to audit than a generic workflow engine (Elsa, Workflow Core). Use an engine only if business users really need to design workflows themselves.
- **Reporting:** pipeline dashboards (applications per stage, time in stage, SLA breaches) built from the workflow history.

---

### 196. How would you model Customer, Loan, LoanFacility, Collateral, and Valuation entities?

**Concepts**
- **Customer:** an individual or institution (borrower, co-borrower, guarantor, collateral owner).
- **LoanFacility:** the **sanctioned credit limit and terms** approved for a customer (for example, "Term loan facility NPR 10M, 7 years" or "Overdraft limit NPR 2M"). One customer can have several facilities.
- **Loan (LoanEntry / account):** the **actual drawdown/account** under a facility. A term loan usually has one; a revolving facility can have many over time.
- **Collateral:** an asset securing facilities (land, building, vehicle, fixed deposit, shares). It is often owned by someone other than the borrower.
- **Valuation:** a dated appraisal of a collateral's value (market value, distress/forced-sale value, government value).

```
Customer 1 ──< FacilityParty >── * LoanFacility 1 ──< * Loan ──< * Installment / Repayment
   │ (role: Borrower / Co-borrower / Guarantor)           │
   │                                                       └──< FacilityCollateral >── * Collateral 1 ──< * Valuation
   └──< CollateralOwner >── * Collateral                         (allocated value, charge rank)
```

**Key relationship decisions**
- **Customer ↔ Facility is many-to-many** through `FacilityParty` with a **role**. Joint borrowers and guarantors are common, and a person can be a borrower on one facility and a guarantor on another.
- **Facility ↔ Collateral is many-to-many** through `FacilityCollateral` (allocation). One property can secure several facilities, and one facility can be secured by several properties (Q208).
- **Collateral ↔ Owner is many-to-many** with ownership shares (Q211).
- **Collateral subtypes:** property, vehicle, deposit. Use a base `Collateral` table plus detail tables (**TPT**), or TPH in EF Core. TPT keeps type-specific columns clean, while TPH is simpler and faster for queries. With many type-specific attributes, TPT or separate detail tables are clearer.

```sql
CREATE TABLE dbo.LoanFacility
(
    Id              int IDENTITY PRIMARY KEY,
    FacilityNo      varchar(30)    NOT NULL UNIQUE,
    ProductId       int            NOT NULL REFERENCES dbo.LoanProduct(Id),
    BranchId        int            NOT NULL REFERENCES dbo.Branch(Id),
    SanctionedLimit decimal(18,2)  NOT NULL CHECK (SanctionedLimit > 0),
    InterestRate    decimal(9,6)   NOT NULL,
    TenureMonths    int            NOT NULL,
    Status          varchar(20)    NOT NULL,
    SanctionedOn    date           NULL,
    ExpiryDate      date           NULL,
    RowVersion      rowversion
);

CREATE TABLE dbo.FacilityCollateral
(
    FacilityId      int            NOT NULL REFERENCES dbo.LoanFacility(Id),
    CollateralId    int            NOT NULL REFERENCES dbo.Collateral(Id),
    AllocatedValue  decimal(18,2)  NOT NULL CHECK (AllocatedValue >= 0),
    ChargeRank      tinyint        NOT NULL DEFAULT 1,       -- first charge, second charge...
    ValuationId     int            NULL REFERENCES dbo.Valuation(Id),   -- valuation used at sanction
    IsActive        bit            NOT NULL DEFAULT 1,
    PledgedOn       date           NOT NULL,
    ReleasedOn      date           NULL,
    CONSTRAINT PK_FacilityCollateral PRIMARY KEY (FacilityId, CollateralId)
);
CREATE INDEX IX_FacilityCollateral_Collateral ON dbo.FacilityCollateral (CollateralId) INCLUDE (AllocatedValue, IsActive);
```

**Modelling principles**
- Money as `decimal(18,2)`, rates as `decimal(9,6)` (Q218). Dates as `date` where time is irrelevant.
- Store **what was used at decision time**: which valuation and which terms were approved (Q203, Q213).
- Use **aggregate boundaries** (Part 4, Q161): `LoanFacility` (with its allocations) and `Collateral` (with valuations and owners) are separate aggregates, referenced by ID.

---

### 197. How would you ensure that a loan cannot be approved without mandatory documentation?

**1. Make required documents configuration-driven**
```sql
CREATE TABLE dbo.ProductDocumentRequirement
(
    Id               int IDENTITY PRIMARY KEY,
    ProductId        int          NOT NULL,
    DocumentTypeId   int          NOT NULL,      -- Citizenship, Lalpurja (land ownership certificate), Valuation report, Income proof...
    RequiredAtStage  varchar(30)  NOT NULL,      -- 'Approval', 'Disbursement'
    MinLoanAmount    decimal(18,2) NULL,         -- conditional: only above a threshold
    AppliesToRole    varchar(20)  NULL,          -- Borrower / Guarantor / CollateralOwner
    IsMandatory      bit          NOT NULL
);
```

**2. Enforce in the domain, on the server, at the transition**
```csharp
public void Approve(ApprovalContext ctx, IReadOnlyCollection<DocumentRequirement> requirements, DateTime nowUtc)
{
    var missing = requirements
        .Where(r => r.IsMandatory && r.AppliesTo(this))
        .Where(r => !_documents.Any(d => d.DocumentTypeId == r.DocumentTypeId
                                      && d.Status == DocumentStatus.Verified           // uploaded is not enough
                                      && (d.ExpiryDate is null || d.ExpiryDate >= DateOnly.FromDateTime(nowUtc))))
        .Where(r => !_waivers.Any(w => w.DocumentTypeId == r.DocumentTypeId && w.IsApproved))
        .Select(r => r.DocumentTypeName)
        .ToList();

    if (missing.Count > 0)
        throw new DomainException($"Cannot approve: missing or unverified documents: {string.Join(", ", missing)}.");

    TransitionTo(ApplicationStatus.Approved, ctx.UserId, ctx.Comment, nowUtc);
}
```

**3. Supporting rules**
- **Verified, not just uploaded:** documents have a status (`Uploaded → Verified / Rejected`) set by an authorized checker. Maker-checker applies.
- **Validity:** valuation reports and some documents **expire**. Check expiry at approval *and* at disbursement.
- **Per party:** documents may be required for each borrower, guarantor, and collateral owner, not just once per application.
- **Deferral or waiver** with authority and an audit record. Banks sometimes allow a document to be submitted after disbursement within N days under approval. Model this explicitly, never as a silent bypass.
- **Re-check before disbursement.** Documents could be rejected or expire between approval and disbursement.

**4. UX:** show a **checklist** with status per document, and disable the approve button when incomplete. That is only a convenience; the API still enforces the rule.

**SQL check (useful for reports and diagnostics):**
```sql
SELECT r.DocumentTypeId
FROM dbo.ProductDocumentRequirement r
WHERE r.ProductId = @ProductId AND r.IsMandatory = 1 AND r.RequiredAtStage = 'Approval'
  AND (r.MinLoanAmount IS NULL OR @Amount >= r.MinLoanAmount)
  AND NOT EXISTS (SELECT 1 FROM dbo.ApplicationDocument d
                  WHERE d.ApplicationId = @ApplicationId AND d.DocumentTypeId = r.DocumentTypeId
                    AND d.Status = 'Verified' AND (d.ExpiryDate IS NULL OR d.ExpiryDate >= @Today));
```

---

### 198. How would you implement loan approval workflows with multiple approval levels?

**Requirement:** approval authority depends on the **loan amount, product, risk grade, and total customer/group exposure** (a **delegation of authority** matrix). Larger loans require more senior approvers in sequence. Maker-checker is mandatory.

**1. Approval authority matrix (configuration)**
| Product | Exposure from | Exposure to | Required levels (in order) |
|---|---|---|---|
| Home loan | 0 | 5,000,000 | Branch Manager |
| Home loan | 5,000,000.01 | 20,000,000 | Branch Manager → Regional Credit Head |
| Home loan | 20,000,000.01 | 100,000,000 | Branch Manager → Regional Credit Head → Chief Credit Officer |
| Any | > 100,000,000 | | … → Credit Committee (collective approval) |
*(Illustrative numbers.)*

```sql
CREATE TABLE dbo.ApprovalMatrix
(
    Id            int IDENTITY PRIMARY KEY,
    ProductId     int           NULL,              -- NULL = all products
    MinExposure   decimal(18,2) NOT NULL,
    MaxExposure   decimal(18,2) NULL,
    LevelNo       tinyint       NOT NULL,
    ApproverRole  varchar(50)   NOT NULL,
    EffectiveFrom date          NOT NULL,
    EffectiveTo   date          NULL               -- matrix changes over time; keep history
);
```

**2. Generate the approval route when the application is submitted for approval**
```csharp
public async Task<IReadOnlyList<ApprovalStep>> BuildRouteAsync(LoanApplication app, CancellationToken ct)
{
    var exposure = app.Amount + await exposureService.GetExistingExposureAsync(app.CustomerGroupId, ct);   // total, not just this loan
    var levels = await db.ApprovalMatrix
        .Where(m => (m.ProductId == null || m.ProductId == app.ProductId)
                 && exposure >= m.MinExposure && (m.MaxExposure == null || exposure <= m.MaxExposure)
                 && m.EffectiveFrom <= today && (m.EffectiveTo == null || m.EffectiveTo >= today))
        .OrderBy(m => m.LevelNo).ToListAsync(ct);

    return levels.Select(l => new ApprovalStep(app.Id, l.LevelNo, l.ApproverRole, ApprovalStepStatus.Pending)).ToList();
}
```
Persist the generated route with the application. A later matrix change must not silently alter in-flight approvals, and the audit must show which rule applied.

**3. Act on a step**
```csharp
public void ApproveStep(int levelNo, Approver approver, string comment, DateTime nowUtc)
{
    var step = _steps.Single(s => s.LevelNo == levelNo);
    if (step.Status != ApprovalStepStatus.Pending) throw new DomainException("Step already completed.");
    if (_steps.Any(s => s.LevelNo < levelNo && s.Status != ApprovalStepStatus.Approved))
        throw new DomainException("Previous levels must approve first.");
    if (!approver.Roles.Contains(step.ApproverRole)) throw new DomainException("Not authorized for this level.");
    if (approver.UserId == CreatedBy || _steps.Any(s => s.ActedBy == approver.UserId))
        throw new DomainException("Maker-checker violation: the same user cannot initiate and approve, or approve twice.");

    step.Approve(approver.UserId, comment, nowUtc);
    if (_steps.All(s => s.Status == ApprovalStepStatus.Approved))
        TransitionTo(ApplicationStatus.Approved, approver.UserId, comment, nowUtc);
}
```

**4. Other actions and rules**
- **Return for rework** (back to the officer with comments; the route may restart), **Reject** (final), **Recommend with conditions** (for example, "approve subject to additional guarantor").
- **Delegation:** an approver on leave delegates authority to another user for a period. Record "approved by X on behalf of Y".
- **Escalation** when SLA timers expire. **Committee approvals** may need a quorum (N of M members).
- **Concurrency:** optimistic concurrency on the application, so two approvers cannot act on the same step simultaneously.
- **Branch scope:** approvers must also have data access to the application's branch or region (Q201).
- **Re-approval triggers:** material changes after partial approval reset the route (Q202).

---

### 199. How would you maintain an audit trail for every change made to a loan?

**What auditors and regulators expect:** *who* changed *what*, *when*, *from which value to which value*, *why* (comment/reason), *from where* (IP/channel), plus approvals and views of sensitive data. The audit must be **complete, tamper-resistant, and queryable**.

**Options**
| Approach | Captures | Pros | Cons |
|---|---|---|---|
| **EF Core `SaveChanges` interceptor** | Entity changes made through EF, with application user context | Knows the real app user and business context; one place | Misses raw SQL, SPs, `ExecuteUpdate`, direct DB edits |
| **SQL Server temporal tables** | Every row version (system time) | Automatic, complete for that table; easy "as of" queries | No application user unless stored in the row (`ModifiedBy`); history grows |
| **Triggers** | Any change, including direct SQL | Complete | Hidden logic, performance cost; app user via `SESSION_CONTEXT` |
| **Change Data Capture (CDC)** | Changes from the transaction log | Low overhead, good for integration | No app user; operational complexity |
| **Business event log** | Meaningful actions ("Loan approved", "Rate changed from 12% to 11.5%") | Readable for business users | Must be written explicitly |

**Recommended combination:** a **business action log** (workflow history, Q224) + **field-level change audit** via an interceptor (or temporal tables for critical tables) + **database permissions** preventing direct changes in production.

```csharp
public sealed class AuditInterceptor(ICurrentUser user, TimeProvider clock) : SaveChangesInterceptor
{
    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData e, InterceptionResult<int> result, CancellationToken ct = default)
    {
        var db = e.Context!;
        var now = clock.GetUtcNow().UtcDateTime;
        foreach (var entry in db.ChangeTracker.Entries().Where(x => x.Entity is IAudited &&
                 x.State is EntityState.Added or EntityState.Modified or EntityState.Deleted).ToList())
        {
            var changes = entry.Properties
                .Where(p => entry.State != EntityState.Modified || p.IsModified)
                .Where(p => !p.Metadata.IsShadowProperty() && p.Metadata.Name != "RowVersion")
                .ToDictionary(p => p.Metadata.Name, p => new { Old = entry.State == EntityState.Added ? null : p.OriginalValue,
                                                               New = entry.State == EntityState.Deleted ? null : p.CurrentValue });
            db.Set<AuditLog>().Add(new AuditLog
            {
                EntityName = entry.Metadata.ClrType.Name,
                EntityKey = string.Join(",", entry.Properties.Where(p => p.Metadata.IsPrimaryKey()).Select(p => p.CurrentValue)),
                Action = entry.State.ToString(),
                ChangesJson = JsonSerializer.Serialize(changes),
                UserId = user.UserId, BranchId = user.BranchId, IpAddress = user.IpAddress, CorrelationId = user.CorrelationId,
                OccurredAtUtc = now
            });
        }
        return base.SavingChangesAsync(e, result, ct);
    }
}
```
**Note:** for `Added` entities with identity keys, the key is not known until after the insert. Capture these in `SavedChangesAsync`, or link the audit row to the parent business key.

**Production considerations**
- **The audit is written in the same transaction** as the change. No change without an audit, and no audit without a change.
- **Immutability:** the application's database user gets `INSERT`-only permission on the audit schema (no `UPDATE`/`DELETE`). Optionally chain hashes (each row stores the hash of the previous one) for tamper evidence. Archive to WORM storage per retention policy.
- **Direct DB changes** (data fixes by support) must go through a controlled script process with approval and logging. Temporal tables or triggers capture these too.
- **Sensitive data:** do not copy full national IDs or account numbers into audit JSON unless required, and mask or encrypt where needed.
- **Volume:** partition the audit table by month, index `(EntityName, EntityKey, OccurredAtUtc)`, and provide an audit viewer screen ("history of loan LN-4521").
- **EF6 equivalent:** override `SaveChanges()` in the `DbContext` and iterate `ChangeTracker.Entries()` with `OriginalValues`/`CurrentValues`. `ExecuteSqlCommand` and SPs bypass it, the same as in EF Core.

---

### 200. How would you implement role-based permissions for branch users, credit officers, and administrators?

**Design principle:** separate **what** a user can do (**permissions**) from **where/which data** they can do it on (**data scope**) and **how much** (**limits**). Code checks **permissions**, not role names. Roles are just named bundles of permissions that administrators manage.

| Role (example) | Permissions | Data scope | Limits |
|---|---|---|---|
| Branch user / relationship officer | `application.create`, `application.edit`, `document.upload`, `loan.view` | Own branch | n/a |
| Credit officer | `application.appraise`, `application.recommend`, `document.verify`, `loan.view` | Assigned branches/region | Recommend only |
| Branch manager | `application.approve` | Own branch | Approval up to the matrix limit (Q198) |
| Credit head / CCO | `application.approve`, `report.portfolio` | Region / all | Higher limits |
| Administrator | `user.manage`, `role.manage`, `config.manage` | All | **No** loan approval permissions (segregation of duties) |
| Auditor | `*.view`, `audit.view` | All | Read-only |

**Data model**
```
User ──< UserRole >── Role ──< RolePermission >── Permission
User ──< UserBranchScope (BranchId | RegionId | AllBranches)
User ──< ApprovalLimit (ProductId, MaxAmount)  (or derived from role + matrix)
```

**ASP.NET Core implementation: permission-based policies**
```csharp
public sealed record PermissionRequirement(string Permission) : IAuthorizationRequirement;

public sealed class PermissionHandler(IPermissionService permissions) : AuthorizationHandler<PermissionRequirement>
{
    protected override async Task HandleRequirementAsync(AuthorizationHandlerContext ctx, PermissionRequirement req)
    {
        var userId = ctx.User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (userId is not null && await permissions.HasPermissionAsync(userId, req.Permission))   // cached per user, short TTL
            ctx.Succeed(req);
    }
}

builder.Services.AddAuthorizationBuilder()
    .AddPolicy("loan.approve", p => p.AddRequirements(new PermissionRequirement("application.approve")))
    .AddPolicy("user.manage",  p => p.AddRequirements(new PermissionRequirement("user.manage")))
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());   // deny anonymous by default
builder.Services.AddScoped<IAuthorizationHandler, PermissionHandler>();

[Authorize(Policy = "loan.approve")]
[HttpPost("{id:int}/approval")]
public Task<IActionResult> Approve(int id) { /* + resource check: branch scope and amount limit */ }
```
For many permissions, a custom `IAuthorizationPolicyProvider` that creates policies from names such as `[Authorize(Policy = "perm:application.approve")]` avoids registering each one manually.

**Important points**
- Permission checks alone are not enough. Add a **resource-based check** (this loan's branch, this amount) in the handler or service (Q201).
- **Segregation of duties:** administrators manage users but cannot approve loans. A user cannot assign roles to themselves. Role changes require maker-checker approval and are audited.
- **Permission changes take effect promptly:** if permissions are put into JWT claims, a revoked permission lasts until token expiry. Use short-lived tokens or look permissions up (with caching) on the server.
- **UI:** hide or disable menus and buttons based on permissions (the API returns the user's permission list). This is for usability only; the server enforces.
- **Legacy MVC 5:** commonly `[Authorize(Roles = "BranchManager,CreditHead")]`, or a custom `AuthorizeAttribute` reading permissions from the database or session. Role-name checks scattered in code make policy changes require deployments, which is a good modernization talking point.

---

### 201. How would you prevent unauthorized users from viewing another branch's loan records?

This is **object-level / row-level authorization**. The classic vulnerability is **IDOR/BOLA**: a user changes `/loans/4521` to `/loans/4522` in the URL or API call and sees another branch's (or customer's) data. Apply **defence in depth**.

**1. Central data-scope filter in the data access layer (EF Core global query filter)**
```csharp
public sealed class LoanDbContext(DbContextOptions<LoanDbContext> options, IBranchScope scope) : DbContext(options)
{
    // Referencing context members makes EF parameterize these per DbContext instance (per request)
    private bool AllBranches => scope.AllBranches;
    private IReadOnlyCollection<int> BranchIds => scope.BranchIds;

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<LoanEntry>().HasQueryFilter(l => AllBranches || BranchIds.Contains(l.BranchId));
        b.Entity<LoanApplication>().HasQueryFilter(a => AllBranches || BranchIds.Contains(a.BranchId));
    }
}
```
Every query (lists, search, details, exports) is filtered automatically, and forgetting a `Where` no longer leaks data. `IgnoreQueryFilters()` is reserved for explicitly authorized cases (head-office reports) and should be reviewed in code review. **Note:** with `AddDbContextPool`, the scope must not be captured in constructor state. Use a scoped accessor pattern, or avoid pooling for this context.

**2. Resource-based authorization in the API/application layer**
```csharp
var loan = await db.LoanEntries.SingleOrDefaultAsync(l => l.Id == id, ct);   // filtered → null if out of scope
if (loan is null) return NotFound();                                          // 404, not 403: don't reveal existence
var auth = await authorizationService.AuthorizeAsync(User, loan, "CanApproveLoan");   // amount limit, branch rules
if (!auth.Succeeded) return Forbid();
```

**3. SQL Server Row-Level Security (RLS)** as a database-level safety net, including for reports, raw SQL, and stored procedures (SQL Server 2016+):
```sql
CREATE FUNCTION security.fn_BranchAccess(@BranchId int)
RETURNS TABLE WITH SCHEMABINDING
AS RETURN
    SELECT 1 AS AccessResult
    WHERE CAST(SESSION_CONTEXT(N'AllBranches') AS bit) = 1
       OR EXISTS (SELECT 1 FROM security.UserBranchScope s
                  WHERE s.UserId = CAST(SESSION_CONTEXT(N'UserId') AS int) AND s.BranchId = @BranchId);
GO
CREATE SECURITY POLICY security.LoanBranchPolicy
    ADD FILTER PREDICATE security.fn_BranchAccess(BranchId) ON dbo.LoanEntry,
    ADD BLOCK PREDICATE  security.fn_BranchAccess(BranchId) ON dbo.LoanEntry AFTER INSERT
WITH (STATE = ON);
```
The application sets `EXEC sp_set_session_context @key = N'UserId', @value = @UserId, @read_only = 1;` on each opened connection (for example in a `DbConnectionInterceptor`). Session context is cleared when a pooled connection is reset. RLS needs careful testing for performance (predicate on every query) and for administrative and batch accounts.

**4. Cover every path:** search endpoints, autocomplete, **exports and reports** (Excel/PDF), dashboards, file downloads (documents for loans in other branches), background-generated reports emailed to users, caches (cache keys must include the user or scope), and GraphQL/OData if used.

**5. Testing and monitoring:** automated tests where a branch A user requests branch B resources (expect 404). Log and alert on repeated 404/403 patterns, which may indicate enumeration attempts. Periodic access reviews.

**Legacy note:** many MVC 5 systems filter by branch in each controller action (`where l.BranchId == Session["BranchId"]`). One forgotten action leaks data. Centralizing the filter is a strong refactoring story.

---

### 202. How would you handle changes to loan information after approval?

**Principle:** the approved terms are a **decision record**. They must not be silently edited. Changes after approval are classified and routed.

**1. Classify the fields**
| Category | Examples | Handling |
|---|---|---|
| **Non-material / administrative** | Customer phone, email, mailing address, internal notes | Edit allowed with permission; audited |
| **Material credit terms** | Amount, tenure, interest rate, repayment frequency, collateral, guarantors, purpose | **Amendment request → re-approval** at the appropriate authority level |
| **System-derived** | Schedule, outstanding balance | Never edited manually; recalculated by the system from approved terms and transactions |

**2. Amendment workflow instead of direct edit**
```csharp
public LoanAmendment RequestAmendment(LoanTerms proposed, string reason, string requestedBy, DateTime nowUtc)
{
    if (Status is not (LoanStatus.Approved or LoanStatus.Disbursed or LoanStatus.Active))
        throw new DomainException("Amendments apply only to approved/active loans.");
    if (_amendments.Any(a => a.Status == AmendmentStatus.Pending))
        throw new DomainException("Another amendment is already pending.");

    var amendment = new LoanAmendment(Id, CurrentTerms, proposed, reason, requestedBy, nowUtc);   // stores before/after
    _amendments.Add(amendment);
    AddDomainEvent(new LoanAmendmentRequested(Id, amendment.Id));
    return amendment;
}

public void ApplyAmendment(LoanAmendment amendment, string approvedBy, DateTime nowUtc)
{
    amendment.MarkApproved(approvedBy, nowUtc);
    _termVersions.Add(new LoanTermsVersion(Id, _termVersions.Count + 1, amendment.Proposed, effectiveFrom: amendment.EffectiveDate, approvedBy));   // Q203
    CurrentTerms = amendment.Proposed;
    AddDomainEvent(new LoanTermsChanged(Id));   // → regenerate schedule from effective date, notify customer
}
```

**3. Rules to cover**
- The approval route for the amendment is determined by **the new exposure** (an increase may need higher authority) and the type of change (a rate change may need treasury or pricing approval).
- **Before disbursement:** an amendment may simply require re-approval and a new sanction letter.
- **After disbursement:** changes become **restructuring/rescheduling**, with accounting effects (recalculated schedule, interest from the effective date) and often **regulatory implications** (classification, provisioning). They must be explicitly flagged.
- Collateral changes (release or substitution) require valuation and coverage checks (Q208).
- The customer may need to sign a new agreement. Track document requirements again (Q197).
- **Lock** material fields in the domain model. The edit screen for an approved loan shows read-only terms and an "Request amendment" action.

---

### 203. How would you maintain historical versions of loan information?

**Why:** answer questions like "what were the terms when the loan was approved?", "what was the interest rate in March 2025?", "who changed the tenure and when?", and support restatement, dispute resolution, and regulatory reporting.

**Options**
| Approach | How | Best for |
|---|---|---|
| **Explicit version table** (business versioning) | `LoanTermsVersion (LoanId, VersionNo, Amount, Rate, Tenure, EffectiveFrom, EffectiveTo, ApprovedBy, ApprovedOn)` | **Business-meaningful versions**: approved terms, amendments, effective dates |
| **SQL Server temporal tables** (system versioning) | `SYSTEM_VERSIONING = ON` keeps every row change in a history table automatically | Technical completeness: every update, including corrections |
| **Snapshot at key events** | Store an immutable JSON/row snapshot at approval, disbursement, restructuring | "Exactly what was approved", sanction letter reproduction |
| **Event sourcing** | State rebuilt from events | Advanced; rarely justified for a typical LMS |

**Recommended:** **explicit term versions with effective dates** (business time) for credit terms, **temporal tables** (system time) on key tables for full technical history, and **immutable snapshots** for approvals.

```sql
CREATE TABLE dbo.LoanTermsVersion
(
    LoanId        int           NOT NULL,
    VersionNo     int           NOT NULL,
    PrincipalAmount decimal(18,2) NOT NULL,
    InterestRate  decimal(9,6)  NOT NULL,
    TenureMonths  int           NOT NULL,
    EffectiveFrom date          NOT NULL,
    EffectiveTo   date          NULL,
    ChangeReason  nvarchar(500) NOT NULL,
    ApprovedBy    varchar(50)   NOT NULL,
    ApprovedAtUtc datetime2(0)  NOT NULL,
    CONSTRAINT PK_LoanTermsVersion PRIMARY KEY (LoanId, VersionNo)
);

-- Terms in effect on a given date
SELECT TOP (1) * FROM dbo.LoanTermsVersion
WHERE LoanId = @LoanId AND EffectiveFrom <= @AsOf AND (EffectiveTo IS NULL OR EffectiveTo >= @AsOf)
ORDER BY VersionNo DESC;
```

**Temporal table (SQL Server 2016+) and EF Core 6+ support:**
```csharp
modelBuilder.Entity<LoanEntry>().ToTable("LoanEntry", t => t.IsTemporal(h =>
{
    h.HasPeriodStart("ValidFrom"); h.HasPeriodEnd("ValidTo"); h.UseHistoryTable("LoanEntryHistory");
}));

var asOfMarch = await db.LoanEntries.TemporalAsOf(new DateTime(2025, 3, 31, 18, 15, 0, DateTimeKind.Utc))
                                    .SingleAsync(l => l.Id == loanId);
var allVersions = await db.LoanEntries.TemporalAll().Where(l => l.Id == loanId)
                                      .OrderBy(l => EF.Property<DateTime>(l, "ValidFrom")).ToListAsync();
```

**Points to mention**
- **System time vs business time.** Temporal tables record *when the database changed* (system time). Business validity (*when the new rate applies*) is a different dimension, so store `EffectiveFrom` explicitly. A model with both is **bitemporal** (Q216).
- Temporal history stores **UTC** periods. Convert to the business time zone for display.
- Temporal history tables grow. Plan retention (`HISTORY_RETENTION_PERIOD`) according to regulatory requirements; financial records typically must be retained for years.
- Include `ModifiedBy` columns in temporal tables, because the history itself does not record the application user.

---

### 204. How would you design a loan status tracking system?

**1. Define statuses explicitly with a state machine.** Use an enum or lookup table, never free text.
```
Application:  Draft → Submitted → UnderAppraisal → PendingApproval → Approved → Disbursed
Account:      Active → (Overdue) → Restructured → Closed / WrittenOff
Other:        Rejected, Withdrawn, Cancelled, Suspended (legal/frozen)
```
Separate the **lifecycle status** (workflow-driven, stored) from **derived conditions** (computed from data):
- **Days past due (DPD)** and **aging bucket** (Current, 1–30, 31–60, 61–90, 90+) are **derived** from unpaid installments and recalculated daily by a job (Q226), with a snapshot stored for reporting.
- **Performing / non-performing classification** follows regulatory rules based on DPD. Store it with an effective date for provisioning history.

**2. Allowed transitions and guards** (as in Q195) live in the domain. Each transition has a required permission, preconditions, and side effects (events).

**3. Status history table**
```sql
CREATE TABLE dbo.LoanStatusHistory
(
    Id           bigint IDENTITY PRIMARY KEY,
    LoanId       int           NOT NULL,
    FromStatus   varchar(30)   NULL,
    ToStatus     varchar(30)   NOT NULL,
    ChangedBy    varchar(50)   NOT NULL,         -- user or 'SYSTEM:EOD-Job'
    ChangedAtUtc datetime2(3)  NOT NULL,
    Reason       nvarchar(500) NULL,
    CorrelationId varchar(64)  NULL
);
CREATE INDEX IX_LoanStatusHistory_Loan ON dbo.LoanStatusHistory (LoanId, ChangedAtUtc);
```
The **current status** is also stored on the loan row for fast filtering and indexing (`IX_LoanEntry_Branch_Status`). The current status and the history row are written in the **same transaction**.

**4. Queries and reporting**
```sql
-- Time spent in each status (for SLA / turnaround analysis)
SELECT LoanId, ToStatus AS Status, ChangedAtUtc AS EnteredAt,
       DATEDIFF(hour, ChangedAtUtc, LEAD(ChangedAtUtc, 1, SYSUTCDATETIME()) OVER (PARTITION BY LoanId ORDER BY ChangedAtUtc, Id)) AS HoursInStatus
FROM dbo.LoanStatusHistory
WHERE LoanId = @LoanId;
```

**5. Visibility:** a timeline UI per loan, a pipeline dashboard (count per status and branch), and alerts for loans stuck in a status beyond the SLA. Expose status changes as events for notifications and integrations.

**Common legacy problems:** status stored as magic numbers (`Status = 7`) or strings with typos, statuses changed from many places in code with no history, and "overdue" stored as a status that is never cleared when the customer pays.

---

### 205. How would you handle failed transactions when creating a loan with customer, collateral, and facility information?

**Goal:** creating a loan that involves a new or updated customer, collateral, owners, valuation, facility, and allocation must be **all-or-nothing**. A failure must not leave orphaned customers, half-created facilities, or collateral without owners.

**1. Single unit of work (preferred).** Build the whole graph and call `SaveChanges` **once**. EF wraps it in one transaction.
```csharp
public async Task<Result<int>> CreateAsync(CreateLoanCommand cmd, CancellationToken ct)
{
    var validation = await validator.ValidateAsync(cmd, ct);           // validate everything BEFORE touching the DB
    if (!validation.IsValid) return Result.Invalid(validation);

    var customer = await db.Customers.SingleOrDefaultAsync(c => c.CitizenshipNo == cmd.Customer.CitizenshipNo, ct)
                   ?? Customer.Create(cmd.Customer);
    var property = await propertyMatcher.FindExistingAsync(cmd.Property, ct) ?? Property.Create(cmd.Property);   // Q209
    property.AddValuation(cmd.Valuation);

    var facility = LoanFacility.Create(customer, cmd.Product, cmd.Amount, cmd.TenureMonths, cmd.Rate);
    facility.PledgeCollateral(property, cmd.AllocatedValue);

    db.Add(facility);                                                  // the reachable graph is inserted
    try
    {
        await db.SaveChangesAsync(ct);                                 // ONE transaction: all inserts succeed or none
        return Result.Success(facility.Id);
    }
    catch (DbUpdateException ex) when (ex.IsUniqueViolation())
    {
        return Result.Conflict("A record with the same citizenship number or property already exists.");
    }
}
```

**2. Explicit transaction** when several `SaveChanges` calls or stored procedures are involved (for example, generating a facility number via an SP, or saving the customer first to get its ID for a legacy SP):
```csharp
var strategy = db.Database.CreateExecutionStrategy();
await strategy.ExecuteAsync(async () =>
{
    await using var tx = await db.Database.BeginTransactionAsync(ct);
    db.Customers.Add(customer); await db.SaveChangesAsync(ct);
    await db.Database.ExecuteSqlInterpolatedAsync($"EXEC dbo.usp_CreateFacility {customer.Id}, {cmd.Amount}", ct);
    // ... collateral, allocation
    await tx.CommitAsync(ct);                                         // dispose without commit = rollback
});
```

**3. Stored-procedure equivalent (common in legacy systems)**
```sql
CREATE OR ALTER PROCEDURE dbo.usp_CreateLoanWithCollateral /* params */
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;            -- any runtime error rolls back the whole transaction
    BEGIN TRY
        BEGIN TRAN;
            INSERT dbo.Customer (...) VALUES (...);          DECLARE @CustomerId int = SCOPE_IDENTITY();
            INSERT dbo.LoanFacility (...) VALUES (...);      DECLARE @FacilityId int = SCOPE_IDENTITY();
            INSERT dbo.Property (...) VALUES (...);          DECLARE @PropertyId int = SCOPE_IDENTITY();
            INSERT dbo.PropertyOwner (...) SELECT ... FROM @Owners;   -- table-valued parameter
            INSERT dbo.FacilityCollateral (...) VALUES (@FacilityId, @PropertyId, ...);
        COMMIT;
        SELECT @FacilityId AS FacilityId;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        THROW;                                       -- re-raise to the application with the original error
    END CATCH
END
```

**4. Things outside the database transaction**
- **Uploaded documents** (blob storage) cannot be rolled back by SQL. Upload to a **temporary/pending location** first, link them in the transaction, then promote them, and run a cleanup job for orphans. Or store metadata as `Pending` and finalize after commit.
- **External calls** (credit bureau, core banking account opening) should happen **before** (read-only checks) or **after** commit via the outbox (Part 5, Q189). Never in the middle of a long transaction.

**5. User experience for long forms:** for a multi-page application wizard, save progress as a **Draft** (each page commits), then perform the final **Submit** as one validated transaction. This avoids huge transactions and lost work if the session times out.

**6. Idempotency and error reporting:** the client may retry after a timeout, so use an idempotency key (Part 5, Q176) so the retry does not create a second loan. Return clear validation errors, log technical failures with a correlation ID, and never show raw SQL errors to users.

---

## 14. Property and collateral management

> **Context notes (Nepal land records):** a land parcel is identified by its **Kitta (plot) number**, which is unique only **within a location**: district + municipality/rural municipality (formerly VDC) + ward + **map sheet number**. Ownership is evidenced by the land ownership certificate (**Lalpurja**). Records are held at the **Land Revenue Office (Malpot Karyalaya)**. Areas are recorded in traditional units (Ropani–Aana–Paisa–Daam in hilly areas, Bigha–Kattha–Dhur in the Terai). The 2017 local-level restructuring replaced many former VDC names and ward numbers, which matters for matching old and new records. Confirm exact identifiers and conventions with your organization's data standards.

### 206. How would you design a database for land and building collateral?

**Requirements:** support land-only, building-only (rare), and land + building collateral; precise legal identification; multiple owners; multiple valuations over time; legal documents; lien/mortgage registration; and use across multiple loans.

```sql
-- Base collateral (supports other types: vehicle, deposit, shares via their own detail tables)
CREATE TABLE dbo.Collateral
(
    Id              int IDENTITY PRIMARY KEY,
    CollateralType  varchar(20)  NOT NULL,                    -- 'Property', 'Vehicle', 'FixedDeposit'
    Status          varchar(20)  NOT NULL,                    -- Draft, Verified, Pledged, Released
    CreatedBy varchar(50) NOT NULL, CreatedAtUtc datetime2(0) NOT NULL,
    IsDeleted bit NOT NULL DEFAULT 0,
    RowVersion rowversion
);

CREATE TABLE dbo.Property
(
    CollateralId        int           NOT NULL PRIMARY KEY REFERENCES dbo.Collateral(Id),
    PropertyType        varchar(20)   NOT NULL,               -- Land, LandAndBuilding, Apartment
    DistrictId          int           NOT NULL REFERENCES ref.District(Id),
    LocalUnitId         int           NOT NULL REFERENCES ref.LocalUnit(Id),   -- municipality / rural municipality
    WardNo              tinyint       NOT NULL,
    FormerLocalUnitName nvarchar(100) NULL,                   -- old VDC name as written on older Lalpurja
    FormerWardNo        tinyint       NULL,
    MapSheetNo          varchar(20)   NOT NULL,
    KittaNo             varchar(20)   NOT NULL,               -- as recorded (may contain Devanagari digits, '/', '-')
    KittaNoNormalized   varchar(20)   NOT NULL,               -- normalized for matching (Q209)
    LandRevenueOfficeId int           NOT NULL REFERENCES ref.LandRevenueOffice(Id),   -- "Malpot" office
    AreaOriginal        nvarchar(50)  NOT NULL,               -- e.g. '0-4-2-0' (R-A-P-D) as on the certificate
    AreaUnitSystem      varchar(10)   NOT NULL,               -- 'RAPD' or 'BKD'
    AreaSqm             decimal(14,4) NOT NULL,               -- canonical value for calculations
    LandUse             varchar(30)   NULL,                   -- residential, commercial, agricultural
    RoadAccess          varchar(50)   NULL
);
CREATE UNIQUE INDEX UX_Property_Parcel
    ON dbo.Property (LocalUnitId, WardNo, MapSheetNo, KittaNoNormalized);        -- Q209

CREATE TABLE dbo.Building
(
    Id              int IDENTITY PRIMARY KEY,
    CollateralId    int           NOT NULL REFERENCES dbo.Property(CollateralId),
    Floors          decimal(4,1)  NOT NULL,                   -- 2.5 storeys
    BuiltUpAreaSqft decimal(12,2) NOT NULL,
    ConstructionYear smallint     NULL,
    StructureType   varchar(30)   NULL,                       -- RCC frame, load-bearing
    HasApprovedDrawing bit        NOT NULL                    -- building permit / approved blueprint (naksha)
);

CREATE TABLE dbo.PropertyOwner      (/* Q211 */);
CREATE TABLE dbo.Valuation          (/* Q213 */);
CREATE TABLE dbo.CollateralDocument (Id int IDENTITY PRIMARY KEY, CollateralId int NOT NULL, DocumentTypeId int NOT NULL,
                                     StoragePath varchar(400) NOT NULL, Status varchar(20) NOT NULL, ExpiryDate date NULL);
CREATE TABLE dbo.CollateralEncumbrance                         -- mortgage/lien registered at the Land Revenue Office
(
    Id int IDENTITY PRIMARY KEY, CollateralId int NOT NULL, FacilityId int NOT NULL,
    RegistrationNo varchar(50) NOT NULL, RegisteredOn date NOT NULL, ReleasedOn date NULL, ChargeRank tinyint NOT NULL
);
```

**Design decisions to explain**
- **Canonical area in m²** plus the **original notation** as printed on the certificate (legal fidelity). Commonly used conversions are 1 Ropani = 16 Aana ≈ 508.74 m², 1 Aana = 4 Paisa, 1 Paisa = 4 Daam, and 1 Bigha = 20 Kattha ≈ 6,772.63 m², 1 Kattha = 20 Dhur. Keep the conversion factors in a **reference table** approved by the business, not hard-coded.
- **Reference tables** for districts, local units, and land revenue offices, plus a **mapping of former VDCs to current local units**.
- Land and building are separate because buildings depreciate while land typically does not, and valuers value them separately.
- **Documents** (Lalpurja, cadastral map/trace, tax clearance, building permit, valuation report) with verification status and expiry.
- **Encumbrance records:** the bank's lien must be registered before disbursement. Model the registration number and release on loan closure.
- Audit, soft delete, and `rowversion` on the aggregate root (Q215–Q217).

---

### 207. How would you establish relationships between LoanEntry, Property, PropertyOwner, and Valuation?

```
Customer ─┐
          │ 1..*                                1..*
LoanEntry ┴──< LoanCollateral >── Property ──< PropertyOwner >── Customer (owner may differ from borrower)
              (AllocatedValue,         │
               ChargeRank, IsActive,   └──< Valuation (history; latest approved = current)
               ValuationId used)
```

| Relationship | Cardinality | Implemented by |
|---|---|---|
| LoanEntry ↔ Property | **Many-to-many** (a loan can be secured by several properties; a property can secure several loans) | Junction `LoanCollateral` with payload columns |
| Property ↔ Owner (Customer) | **Many-to-many** with ownership share | `PropertyOwner (PropertyId, CustomerId, ShareNumerator, ShareDenominator, ValidFrom, ValidTo)` |
| Property → Valuation | **One-to-many** (history) | `Valuation.PropertyId` FK |
| LoanCollateral → Valuation | Many-to-one (optional) | `LoanCollateral.ValuationId` records **which valuation was used for the credit decision** |

**EF Core configuration (junction with payload as an explicit entity):**
```csharp
modelBuilder.Entity<LoanCollateral>(e =>
{
    e.HasKey(x => new { x.LoanEntryId, x.PropertyId });
    e.HasOne(x => x.LoanEntry).WithMany(l => l.Collaterals).HasForeignKey(x => x.LoanEntryId).OnDelete(DeleteBehavior.Restrict);
    e.HasOne(x => x.Property).WithMany(p => p.LoanLinks).HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Restrict);
    e.HasOne(x => x.Valuation).WithMany().HasForeignKey(x => x.ValuationId).OnDelete(DeleteBehavior.Restrict);
    e.Property(x => x.AllocatedValue).HasPrecision(18, 2);
});

modelBuilder.Entity<PropertyOwner>(e =>
{
    e.HasKey(x => x.Id);
    e.HasIndex(x => new { x.PropertyId, x.CustomerId, x.ValidFrom }).IsUnique();
    e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
});

modelBuilder.Entity<Valuation>().HasIndex(v => new { v.PropertyId, v.ValuationDate, v.Id });   // latest-valuation queries (Q214)
```

**Points**
- Use an **explicit junction entity** (not EF's implicit many-to-many), because the relationship carries business data (allocated value, rank, dates, active flag).
- **`DeleteBehavior.Restrict`** everywhere on financial relationships. No cascading deletes of loans or valuations (Part 3, Q119).
- The **owner can be a third party** (for example a parent pledging land for a child's loan). Such owners usually also need to be recorded as **guarantors/collateral providers** on the facility, with their own KYC and consent documents.
- **Index all FK columns** (`LoanCollateral.PropertyId`, `Valuation.PropertyId`, `PropertyOwner.CustomerId`).

---

### 208. A property can be associated with multiple loans. How would you model this relationship?

Use a **junction table with allocation data**, and enforce that **total allocations never exceed the property's eligible value**.

```sql
CREATE TABLE dbo.LoanCollateral
(
    LoanEntryId     int           NOT NULL REFERENCES dbo.LoanEntry(Id),
    PropertyId      int           NOT NULL REFERENCES dbo.Property(CollateralId),
    AllocatedValue  decimal(18,2) NOT NULL CHECK (AllocatedValue > 0),
    ChargeRank      tinyint       NOT NULL,          -- 1 = first charge, 2 = second charge (subordinate)
    ValuationId     int           NOT NULL REFERENCES dbo.Valuation(Id),
    IsActive        bit           NOT NULL DEFAULT 1,
    PledgedOn       date          NOT NULL,
    ReleasedOn      date          NULL,
    CONSTRAINT PK_LoanCollateral PRIMARY KEY (LoanEntryId, PropertyId),
    CONSTRAINT CK_LoanCollateral_Release CHECK (ReleasedOn IS NULL OR IsActive = 0)
);
```

**Available value for a new loan**
```sql
SELECT p.CollateralId AS PropertyId,
       v.DistressValue                                          AS EligibleValue,      -- policy: lending based on distress value
       COALESCE(SUM(lc.AllocatedValue), 0)                       AS AlreadyAllocated,
       v.DistressValue - COALESCE(SUM(lc.AllocatedValue), 0)     AS AvailableValue
FROM dbo.Property p
CROSS APPLY (SELECT TOP (1) DistressValue FROM dbo.Valuation
             WHERE PropertyId = p.CollateralId AND Status = 'Approved'
             ORDER BY ValuationDate DESC, Id DESC) v
LEFT JOIN dbo.LoanCollateral lc ON lc.PropertyId = p.CollateralId AND lc.IsActive = 1
WHERE p.CollateralId = @PropertyId
GROUP BY p.CollateralId, v.DistressValue;
```

**Business rules**
- **Sum of active allocations ≤ eligible value** (for example the distress value, or the market value × the policy's maximum loan-to-value). This must be enforced **transactionally** against concurrent allocations (Q215).
- **Cross-collateralization:** one loan secured by several properties. Coverage = Σ allocated values across properties / loan amount ≥ the policy's required coverage.
- **Same customer vs different customers:** pledging one property for loans of *different* borrowers may need explicit owner consent and a second-charge registration.
- **Release:** when a loan closes, its allocation becomes `IsActive = 0` with `ReleasedOn`. The record is **kept** for history. A property cannot be released while any active allocation exists without approval.
- **Revaluation impact:** if a new valuation drops below the total allocations, raise a **collateral shortfall** alert for top-up or review.

```csharp
public void Pledge(int loanId, decimal amount, Valuation current, int chargeRank, DateOnly on)
{
    var allocated = _loanLinks.Where(l => l.IsActive).Sum(l => l.AllocatedValue);
    if (allocated + amount > current.DistressValue)
        throw new DomainException($"Allocation exceeds available collateral value ({current.DistressValue - allocated:N2} available).");
    _loanLinks.Add(new LoanCollateral(loanId, Id, amount, chargeRank, current.Id, on));
}
```

---

### 209. How would you prevent duplicate property records?

Duplicates cause **double pledging** (the same land securing loans beyond its value), incorrect exposure reports, and audit findings.

**1. Define the natural key.** Location + parcel: `LocalUnit + Ward + MapSheetNo + KittaNo`. The Land Revenue Office (or district) can be included depending on how records are kept. **Kitta number alone is not unique.**

**2. Normalize before storing and comparing.** Data entry varies: `"१२३४"` (Devanagari digits) vs `"1234"`, `" 1234 "`, `"1234/1"` vs `"1234-1"`, leading zeros, and old VDC names vs new municipality names.
```csharp
public static class KittaNormalizer
{
    public static string Normalize(string raw)
    {
        var sb = new StringBuilder(raw.Length);
        foreach (var ch in raw.Trim())
        {
            if (ch is >= '०' and <= '९') sb.Append((char)('0' + (ch - '०')));   // Devanagari digits → ASCII
            else if (char.IsDigit(ch) || char.IsLetter(ch)) sb.Append(char.ToUpperInvariant(ch));
            else if (ch is '/' or '-' or '.') sb.Append('/');                                   // unify separators
        }
        return sb.ToString().TrimStart('0');
    }
}
```

**3. Enforce in the database.** A **unique index on the normalized key** (shown in Q206), optionally filtered to non-deleted rows:
```sql
CREATE UNIQUE INDEX UX_Property_Parcel_Active
ON dbo.Property (LocalUnitId, WardNo, MapSheetNo, KittaNoNormalized)
WHERE IsDeleted = 0;          -- requires IsDeleted on the table (or a persisted computed column)
```
The application checks first for a friendly message ("This property already exists as COL-00912, pledged to loan LN-4521"), but **the database constraint is the guarantee** against concurrent inserts.

**4. Reuse instead of re-create.** The collateral entry screen searches existing properties first, and a new loan **links** to the existing property record.

**5. Handle legitimate exceptions**
- **Plot subdivision/merger** (*kitta kat*): one parcel becomes several new Kitta numbers, or several merge. Model a **parent–child lineage** (`PropertyLineage`) instead of editing numbers in place.
- **Address restructuring:** map former VDC/ward to the current local unit/ward through a reference mapping. Store both as recorded.

**6. Detect existing duplicates** (data clean-up in legacy databases):
```sql
SELECT LocalUnitId, WardNo, MapSheetNo, KittaNoNormalized, COUNT(*) AS Cnt, STRING_AGG(CAST(CollateralId AS varchar(10)), ',') AS Ids
FROM dbo.Property
GROUP BY LocalUnitId, WardNo, MapSheetNo, KittaNoNormalized
HAVING COUNT(*) > 1;
```
Merging duplicates in production requires a controlled process: choose a survivor, re-point loan links, valuations, and documents, keep an audit of the merge, and get business sign-off.

---

### 210. How would you match two properties based on Kitta Number, Malpot Name, and owner details?

**Use case:** check whether a property being entered (or an imported record, or a record in another branch) is the **same land** as an existing record, despite inconsistent data entry. Matching should produce a **confidence level** with human review, not a silent automatic merge.

**Matching strategy: deterministic rules first, then scored fuzzy matching**
| Level | Criteria | Result |
|---|---|---|
| **Exact** | Same normalized Kitta + same Malpot (Land Revenue Office) + same map sheet + same ward/local unit (after old→new mapping) | Treat as the same property (block duplicate creation) |
| **Strong** | Same normalized Kitta + same Malpot, location differs slightly (former VDC recorded) **and** at least one owner matches by citizenship number | Probable match → reviewer confirms |
| **Possible** | Same Kitta + Malpot, owners match only by fuzzy name | Flag for manual review |
| **No match** | Kitta or Malpot differs | Different property |

**Owner comparison**
- **Strong identifier:** citizenship certificate number + issuing district, normalized (digits, separators, Devanagari digits).
- **Names:** normalize (trim, case, remove honorifics and extra spaces), then use similarity metrics such as **Jaro-Winkler / Levenshtein** and **token-set comparison** (word order differences). Handle **transliteration variants** (e.g. "Shrestha"/"Shreshtha", "Kumar"/"Kumaar") and records kept in Nepali script vs English. SQL Server `SOUNDEX`/`DIFFERENCE` are designed for English pronunciation and work poorly here.
- Also compare father's/grandfather's names (commonly recorded in Nepali identity documents) to disambiguate common names.

**Candidate selection in SQL, scoring in C#**
```sql
SELECT p.CollateralId, p.KittaNo, p.MapSheetNo, p.WardNo, p.LocalUnitId, o.CustomerId, c.FullName, c.CitizenshipNoNormalized
FROM dbo.Property p
JOIN dbo.PropertyOwner o ON o.PropertyId = p.CollateralId AND o.ValidTo IS NULL
JOIN dbo.Customer c      ON c.Id = o.CustomerId
WHERE p.KittaNoNormalized = @KittaNoNormalized
  AND p.LandRevenueOfficeId = @LandRevenueOfficeId;      -- narrow candidates by indexed keys first
```
```csharp
public MatchResult Score(PropertyInput input, PropertyCandidate c)
{
    int score = 0;
    if (c.MapSheetNo == input.MapSheetNo) score += 30;
    if (locationMap.SameCurrentLocation(c.LocalUnitId, c.WardNo, input.LocalUnitId, input.WardNo)) score += 30;

    bool ownerIdMatch = input.Owners.Any(o => o.CitizenshipNoNormalized == c.CitizenshipNoNormalized);
    double bestName = input.Owners.Max(o => NameSimilarity.JaroWinkler(NameNormalizer.Normalize(o.FullName), NameNormalizer.Normalize(c.FullName)));
    if (ownerIdMatch) score += 40; else if (bestName >= 0.92) score += 20;

    return score switch { >= 90 => MatchResult.Exact, >= 60 => MatchResult.Probable, >= 40 => MatchResult.Possible, _ => MatchResult.None };
}
```

**Operational design**
- Present **side-by-side comparison** to an authorized reviewer. Their decision (same/different) is stored and audited, and the matching rules improve over time.
- Tune thresholds with real data and measure false positives/negatives with the business.
- Index `(KittaNoNormalized, LandRevenueOfficeId)` so candidate selection stays fast.
- Where an official land-records integration is available, verify against the authoritative source rather than relying only on internal fuzzy matching.

---

### 211. How would you handle properties having multiple owners?

**Model ownership as a many-to-many relationship with an ownership share and validity period:**
```sql
CREATE TABLE dbo.PropertyOwner
(
    Id               int IDENTITY PRIMARY KEY,
    PropertyId       int          NOT NULL REFERENCES dbo.Property(CollateralId),
    CustomerId       int          NOT NULL REFERENCES dbo.Customer(Id),
    ShareNumerator   int          NOT NULL CHECK (ShareNumerator > 0),
    ShareDenominator int          NOT NULL CHECK (ShareDenominator > 0),
    OwnershipType    varchar(20)  NOT NULL,          -- Sole, Joint, Inherited
    ValidFrom        date         NOT NULL,          -- registration/transfer date (business time)
    ValidTo          date         NULL,              -- NULL = current owner
    ConsentDocumentId int         NULL,              -- owner's consent to mortgage
    CONSTRAINT CK_PropertyOwner_Share CHECK (ShareNumerator <= ShareDenominator)
);
CREATE UNIQUE INDEX UX_PropertyOwner_Current ON dbo.PropertyOwner (PropertyId, CustomerId) WHERE ValidTo IS NULL;
```
Storing shares as **fractions** (1/3) avoids the rounding problem of storing 33.33%. Percentages can be derived for display.

**Rules**
- **Current shares must total exactly 100%.** A per-row CHECK constraint cannot enforce this, so validate it in the domain (the `Property` aggregate) when owners change, inside the transaction, and run a data-quality query:
```sql
SELECT PropertyId, SUM(CAST(ShareNumerator AS decimal(18,10)) / ShareDenominator) AS TotalShare
FROM dbo.PropertyOwner
WHERE ValidTo IS NULL
GROUP BY PropertyId
HAVING ABS(SUM(CAST(ShareNumerator AS decimal(18,10)) / ShareDenominator) - 1) > 0.0000001;
```
- **Consent and documentation:** every owner must consent to the mortgage and sign the mortgage deed. Require KYC documents and a consent document **per owner** before approval (Q197).
- **Owner roles on the loan:** an owner who is not a borrower is a **third-party collateral provider/guarantor**. Record that role on the facility for legal and notification purposes.
- **Special cases:** minors (guardian consent), deceased owners (inheritance transfer → ownership history, Q216), and owners abroad (power of attorney documents).
- **Ownership changes** never overwrite rows. Close the old row (`ValidTo`) and insert the new owners, which preserves history.
- **Domain enforcement:**
```csharp
public void ReplaceOwners(IReadOnlyList<OwnerShare> newOwners, DateOnly effective)
{
    var total = newOwners.Aggregate(Fraction.Zero, (sum, o) => sum + o.Share);
    if (total != Fraction.One) throw new DomainException("Ownership shares must total 100%.");
    foreach (var current in _owners.Where(o => o.ValidTo is null)) current.Close(effective.AddDays(-1));
    _owners.AddRange(newOwners.Select(o => new PropertyOwner(Id, o.CustomerId, o.Share, effective)));
}
```

---

### 212. How would you calculate the allocated fair market value for each property owner?

**Basic formula:** `Owner allocated FMV = Property FMV × owner share`. Where the property secures several loans, the same principle applies per loan allocation: `Owner allocation for loan = LoanCollateral.AllocatedValue × owner share`.

**The real problem is rounding.** FMV 10,000,000.00 split three ways (1/3 each) gives 3,333,333.33 × 3 = **9,999,999.99**. The owners' values must **sum exactly to the property value**, otherwise reports and reconciliations break.

**Solution: largest remainder method.** Round each share down to 2 decimals, then distribute the leftover cents to owners with the largest fractional remainders, with a deterministic tie-break.
```csharp
public static IReadOnlyList<(int OwnerId, decimal Amount)> Allocate(decimal total, IReadOnlyList<(int OwnerId, int Num, int Den)> owners)
{
    var raw = owners.Select(o => (o.OwnerId, Exact: total * o.Num / o.Den)).ToList();
    var floored = raw.Select(r => (r.OwnerId, r.Exact, Amount: Math.Floor(r.Exact * 100m) / 100m)).ToList();

    int centsLeft = (int)((total - floored.Sum(f => f.Amount)) * 100m);      // always 0..owners.Count-1 cents
    var receivers = floored.OrderByDescending(f => f.Exact - f.Amount).ThenBy(f => f.OwnerId)   // deterministic tie-break
                           .Take(centsLeft).Select(f => f.OwnerId).ToHashSet();

    return floored.Select(f => (f.OwnerId, receivers.Contains(f.OwnerId) ? f.Amount + 0.01m : f.Amount)).ToList();
}

// 10,000,000.00 with shares 1/3, 1/3, 1/3 → 3,333,333.34 / 3,333,333.33 / 3,333,333.33 (sum = 10,000,000.00)
```

**SQL version** (for reports, using the same deterministic rule):
```sql
WITH s AS
(
    SELECT o.CustomerId,
           v.MarketValue * o.ShareNumerator / o.ShareDenominator                                   AS ExactValue,
           FLOOR(v.MarketValue * o.ShareNumerator / o.ShareDenominator * 100) / 100                AS FloorValue,
           v.MarketValue                                                                           AS Total
    FROM dbo.PropertyOwner o
    CROSS APPLY (SELECT TOP (1) MarketValue FROM dbo.Valuation
                 WHERE PropertyId = o.PropertyId AND Status = 'Approved' ORDER BY ValuationDate DESC, Id DESC) v
    WHERE o.PropertyId = @PropertyId AND o.ValidTo IS NULL
),
r AS
(
    SELECT *, ROW_NUMBER() OVER (ORDER BY ExactValue - FloorValue DESC, CustomerId) AS rn,
              CAST((Total - SUM(FloorValue) OVER ()) * 100 AS int)                AS CentsLeft
    FROM s
)
SELECT CustomerId, FloorValue + CASE WHEN rn <= CentsLeft THEN 0.01 ELSE 0 END AS AllocatedFairMarketValue
FROM r;
```

**Points to clarify with the business**
- **Which value?** Market value, distress (forced-sale) value, or government valuation. Lending limits usually use distress value; customer statements may use market value.
- **Which valuation?** The one used at sanction (snapshot) for historical reports, or the latest approved valuation for current exposure (Q213).
- **Land vs building:** if owners differ for land and building, or shares differ, allocate each component separately.
- Store **calculated allocations with their inputs** (valuation ID, share, rounding method) when they feed official documents, so results are reproducible.

---

### 213. How would you handle a property having multiple valuation records?

**Never overwrite a valuation.** Each valuation is a dated, signed professional opinion and a key audit document. Keep all of them, and define which one is **current** and which one was **used for each decision**.

```sql
CREATE TABLE dbo.Valuation
(
    Id               int IDENTITY PRIMARY KEY,
    PropertyId       int           NOT NULL REFERENCES dbo.Property(CollateralId),
    ValuationDate    date          NOT NULL,
    ValuatorId       int           NOT NULL REFERENCES dbo.Valuator(Id),   -- empanelled valuer/firm
    Purpose          varchar(30)   NOT NULL,      -- NewLoan, Renewal, Periodic, Enhancement, Recovery
    LandValue        decimal(18,2) NOT NULL,
    BuildingValue    decimal(18,2) NOT NULL,
    MarketValue      decimal(18,2) NOT NULL,      -- land + building
    DistressValue    decimal(18,2) NOT NULL,      -- forced-sale value
    GovernmentValue  decimal(18,2) NULL,          -- official rate value
    ValidUntil       date          NOT NULL,      -- revaluation due date per policy
    Status           varchar(20)   NOT NULL,      -- Draft, Submitted, Approved, Rejected, Superseded
    ApprovedBy       varchar(50)   NULL,
    ApprovedAtUtc    datetime2(0)  NULL,
    ReportDocumentId int           NULL,
    CONSTRAINT CK_Valuation_Values CHECK (DistressValue <= MarketValue)
);
CREATE INDEX IX_Valuation_Property_Latest ON dbo.Valuation (PropertyId, ValuationDate DESC, Id DESC)
    INCLUDE (MarketValue, DistressValue, Status, ValidUntil);
```

**Rules**
- **Status workflow:** only **Approved** valuations count. Drafts and rejected ones are kept for the record.
- **Current valuation** = latest approved, not expired (Q214). Older approved valuations become `Superseded`, or this is derived at query time.
- **Decision snapshot:** `LoanCollateral.ValuationId` stores the valuation used when the loan was sanctioned, so historical reports and audits remain correct even after revaluation.
- **Periodic revaluation:** policy-driven (for example, every N years, or when the market changes). A job flags properties whose `ValidUntil` is approaching (Q225).
- **Conflicting valuations:** if policy requires two valuers for large exposures, a common rule is to use the **lower** value. Implement it as an explicit rule, not an ad-hoc choice.
- **Valuer independence:** the valuer must not be related to the borrower. Check the valuer's empanelment validity on the valuation date.
- **Impact of a new valuation:** recompute coverage for all active allocations. If coverage falls below policy, raise a **shortfall** alert.

**Optional optimization:** maintain an `IsCurrent` flag with a **filtered unique index** guaranteeing at most one current valuation per property, updated in the same transaction as approval:
```sql
CREATE UNIQUE INDEX UX_Valuation_Current ON dbo.Valuation (PropertyId) WHERE IsCurrent = 1;
```

---

### 214. How would you retrieve the latest valuation for a particular property?

**For one property:**
```sql
SELECT TOP (1) v.Id, v.ValuationDate, v.MarketValue, v.DistressValue, v.ValidUntil
FROM dbo.Valuation AS v
WHERE v.PropertyId = @PropertyId
  AND v.Status = 'Approved'                      -- filter BEFORE choosing the latest
ORDER BY v.ValuationDate DESC, v.Id DESC;        -- Id DESC breaks ties on the same date deterministically
```
With the index `IX_Valuation_Property_Latest` (Q213), this is a single index seek.

**Reusable inline table-valued function** (inlined by the optimizer, unlike scalar UDFs):
```sql
CREATE OR ALTER FUNCTION dbo.fn_LatestApprovedValuation (@PropertyId int)
RETURNS TABLE
AS RETURN
    SELECT TOP (1) v.Id, v.ValuationDate, v.MarketValue, v.DistressValue, v.ValidUntil
    FROM dbo.Valuation v
    WHERE v.PropertyId = @PropertyId AND v.Status = 'Approved'
    ORDER BY v.ValuationDate DESC, v.Id DESC;
GO
-- Use for many properties of a loan
SELECT lc.PropertyId, lv.*
FROM dbo.LoanCollateral lc
OUTER APPLY dbo.fn_LatestApprovedValuation(lc.PropertyId) lv
WHERE lc.LoanEntryId = @LoanId AND lc.IsActive = 1;
```

**EF Core:**
```csharp
var latest = await db.Valuations.AsNoTracking()
    .Where(v => v.PropertyId == propertyId && v.Status == ValuationStatus.Approved)
    .OrderByDescending(v => v.ValuationDate).ThenByDescending(v => v.Id)
    .Select(v => new ValuationDto(v.Id, v.ValuationDate, v.MarketValue, v.DistressValue, v.ValidUntil))
    .FirstOrDefaultAsync(ct);
```

**For all properties at once**, use `ROW_NUMBER()` or `CROSS APPLY TOP (1)`. This is covered in full in the **Part 3 practical SQL challenge** (latest valuation per `PropertyId` with the date + ID tie-breaker).

**Points to mention:** filter by status **inside** the ranking (otherwise a property whose newest row is a draft disappears instead of falling back to the previous approved one). Decide whether expired valuations should still be returned, perhaps flagged as `IsExpired` for the UI. Handle "no valuation" with `OUTER APPLY` / `FirstOrDefault`.

---

### 215. How would you prevent two users from simultaneously changing collateral allocation?

**Race condition:** a property has 5,000,000 available. Officer A allocates 4,000,000 to loan X and Officer B allocates 3,000,000 to loan Y at the same moment. Each check sees 5,000,000 available and both succeed, so the property is **over-pledged by 2,000,000**.

**Option 1: optimistic concurrency on the aggregate root (preferred for UI edits)**
- Treat `Property` (with its allocations) as one aggregate, with a `rowversion` on `Collateral`.
- Every allocation change **updates the root** (for example `LastAllocationChangeAtUtc`), so the root's `rowversion` changes. The second concurrent save fails with `DbUpdateConcurrencyException`.
```csharp
var property = await db.Properties.Include(p => p.LoanLinks).SingleAsync(p => p.CollateralId == id, ct);
db.Entry(property).Property(p => p.RowVersion).OriginalValue = dto.RowVersion;   // version the user saw
property.Pledge(dto.LoanId, dto.Amount, currentValuation, dto.ChargeRank, today); // re-checks available value
try { await db.SaveChangesAsync(ct); }
catch (DbUpdateConcurrencyException)
{
    return Conflict("Collateral allocation was changed by another user. Please reload and review the available value.");
}
```
EF only includes the root's `rowversion` in the `UPDATE` if the root row itself is updated. That is why the domain method must touch the root, or the code must mark it as modified explicitly.

**Option 2: pessimistic lock inside a short transaction (good for automated/batch allocation)**
```sql
BEGIN TRAN;
    -- Serialize allocation changes per property: lock the property row
    SELECT Id FROM dbo.Collateral WITH (UPDLOCK, ROWLOCK) WHERE Id = @PropertyId;

    DECLARE @Available decimal(18,2) =
        (SELECT TOP (1) DistressValue FROM dbo.Valuation WHERE PropertyId = @PropertyId AND Status = 'Approved' ORDER BY ValuationDate DESC, Id DESC)
      - (SELECT COALESCE(SUM(AllocatedValue), 0) FROM dbo.LoanCollateral WHERE PropertyId = @PropertyId AND IsActive = 1);

    IF @Amount > @Available
        THROW 50010, 'Insufficient available collateral value.', 1;

    INSERT dbo.LoanCollateral (LoanEntryId, PropertyId, AllocatedValue, ChargeRank, ValuationId, PledgedOn)
    VALUES (@LoanId, @PropertyId, @Amount, @ChargeRank, @ValuationId, @Today);
COMMIT;
```
The `UPDLOCK` on the parent row makes the second session **wait** until the first commits, then it sees the updated total. Keep the transaction very short. Use the same pattern in EF with `FromSql(... WITH (UPDLOCK) ...)` inside `BeginTransaction`.

**Option 3: application-level "checkout" lock** (an editing lock with an owner and expiry, for long editing sessions). It is user-friendly ("being edited by Officer A"), but it must expire and **does not replace** the database-level check.

**Recommendation:** optimistic concurrency for interactive screens (good UX, no blocking) **plus** a transactional re-check of available value at save time. Add a **reconciliation query** that flags any over-pledged property as a safety net.

---

### 216. How would you maintain historical property ownership and valuation records?

**Two kinds of history (bitemporal thinking)**
| Dimension | Question answered | How |
|---|---|---|
| **Business (valid) time** | "Who **legally owned** the land on 2024-06-01?" (transfer registered on a specific date) | `ValidFrom` / `ValidTo` columns maintained by the application from registry dates |
| **System (transaction) time** | "What did **our system show** on 2024-06-01, and who corrected it later?" | SQL Server **temporal tables** (automatic) or an audit log |

**Ownership history: effective-dated rows, never updated in place**
```sql
-- Owners as of a business date
SELECT o.CustomerId, c.FullName, o.ShareNumerator, o.ShareDenominator
FROM dbo.PropertyOwner o JOIN dbo.Customer c ON c.Id = o.CustomerId
WHERE o.PropertyId = @PropertyId
  AND o.ValidFrom <= @AsOfDate AND (o.ValidTo IS NULL OR o.ValidTo >= @AsOfDate);
```
A transfer (sale, inheritance, gift) **closes** current rows and **inserts** new ones in one transaction. If a pledged property's ownership changes, the system should **alert** (pledged land normally cannot be transferred without the bank's lien release).

**System-time history with temporal tables** captures corrections to data entry errors:
```sql
ALTER TABLE dbo.PropertyOwner ADD
    SysStartTime datetime2(3) GENERATED ALWAYS AS ROW START HIDDEN CONSTRAINT DF_PropertyOwner_SysStart DEFAULT SYSUTCDATETIME(),
    SysEndTime   datetime2(3) GENERATED ALWAYS AS ROW END   HIDDEN CONSTRAINT DF_PropertyOwner_SysEnd DEFAULT CONVERT(datetime2(3), '9999-12-31 23:59:59.999'),
    PERIOD FOR SYSTEM_TIME (SysStartTime, SysEndTime);
ALTER TABLE dbo.PropertyOwner SET (SYSTEM_VERSIONING = ON (HISTORY_TABLE = dbo.PropertyOwnerHistory));

-- What the system recorded at a past moment (UTC)
SELECT * FROM dbo.PropertyOwner FOR SYSTEM_TIME AS OF '2025-03-31T12:00:00' WHERE PropertyId = @PropertyId;
```

**Valuation history** is naturally **append-only**: new valuations are new rows with status workflow (Q213). Corrections to a valuation record (a typo) are captured by a temporal table or audit log. Approved valuations should be **immutable**. A wrong approved valuation is corrected by a new, superseding valuation with a reason.

**Practical points**
- Keep **document evidence** linked to each history row (Lalpurja copy after transfer, valuation report PDF).
- Provide a **timeline view** per property (ownership changes, valuations, pledges, releases) for credit officers and auditors.
- Plan retention and archival. History tables grow, but financial and collateral records typically must be kept for many years.

---

### 217. How would you implement soft deletion without breaking historical financial records?

**Why soft delete:** financial records (loans, repayments, collateral, valuations) are referenced by other records, reports, GL postings, and audits. Physically deleting them breaks foreign keys, history, and regulatory retention requirements.

**First distinguish two concepts**
| Concept | Meaning | Example | Implementation |
|---|---|---|---|
| **Business end-of-life** | The record was valid but is no longer active | Collateral released, loan closed, owner transferred | **Status/dates** (`IsActive = 0`, `ReleasedOn`, `ValidTo`), **not** deletion |
| **Deletion of an erroneous record** | The record should never have existed (data-entry mistake, duplicate) | A duplicate draft property | **Soft delete** (`IsDeleted`, `DeletedBy`, `DeletedAtUtc`, `DeleteReason`), only if not referenced by financial transactions |

**Implementation with EF Core**
```csharp
public interface ISoftDeletable { bool IsDeleted { get; } DateTime? DeletedAtUtc { get; } string? DeletedBy { get; } }

// 1. Global query filter: normal queries never see deleted rows
modelBuilder.Entity<Property>().HasQueryFilter(p => !p.IsDeleted);

// 2. Interceptor converts Remove() into an UPDATE with metadata
public sealed class SoftDeleteInterceptor(ICurrentUser user, TimeProvider clock) : SaveChangesInterceptor
{
    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData e, InterceptionResult<int> r, CancellationToken ct = default)
    {
        foreach (var entry in e.Context!.ChangeTracker.Entries<ISoftDeletable>().Where(x => x.State == EntityState.Deleted))
        {
            entry.State = EntityState.Modified;
            entry.Property(nameof(ISoftDeletable.IsDeleted)).CurrentValue = true;
            entry.Property(nameof(ISoftDeletable.DeletedAtUtc)).CurrentValue = clock.GetUtcNow().UtcDateTime;
            entry.Property(nameof(ISoftDeletable.DeletedBy)).CurrentValue = user.UserId;
        }
        return base.SavingChangesAsync(e, r, ct);
    }
}

// 3. History and audit screens explicitly include deleted rows
var all = await db.Properties.IgnoreQueryFilters().Where(p => p.CollateralId == id).ToListAsync(ct);
```

**Keeping historical records correct**
- **Domain rule:** a record referenced by financial transactions **cannot be deleted** (for example, a property with any pledge history, or a loan with repayments). It can only be closed or released. Check this before allowing soft delete.
- **Foreign keys remain valid**, because the row still exists. Historical joins (old loan → its collateral) still work.
- **Reports on historical periods** must not apply "current" filters blindly. A loan closed or a collateral released last year must still appear in last year's report. Use `IgnoreQueryFilters()` or as-of logic for historical reporting.
- **Navigation properties and filters:** a required navigation to a soft-deleted entity can make EF Core filter out the dependent entity too, because of the query filter on the principal. Review required relationships carefully (EF Core warns about this).
- **Unique constraints:** use **filtered unique indexes** (`WHERE IsDeleted = 0`) so a corrected record can be re-created with the same natural key (Q209).
- **Bypass paths:** `ExecuteDeleteAsync`, raw SQL, and stored procedures bypass the interceptor. Restrict physical `DELETE` permissions on financial tables at the database level.
- **Restore:** support "undelete" with an audit trail. Use **purge/archival** policies only per retention rules, through an approved process.

**Legacy note:** many legacy systems have `IsDeleted` columns but filter them manually in every query. A missed `WHERE IsDeleted = 0` shows deleted records in one screen. EF Core global query filters (or views in SQL-heavy systems) centralize the rule. EF6 has no built-in global filters (third-party libraries exist).

---

## 15. Financial calculations and workflow reliability

### 218. How do you handle decimal precision in financial applications?

**1. Use exact decimal types end to end**
| Layer | Type | Notes |
|---|---|---|
| C# | `decimal` | 128-bit base-10 type, 28–29 significant digits, exact for decimal fractions such as 0.10 |
| SQL Server | `decimal(p,s)` / `numeric(p,s)` | e.g. `decimal(18,2)` for amounts, `decimal(9,6)` for rates, `decimal(19,6)` or more for intermediate/accrual values |
| EF Core | `HasPrecision(18, 2)` / `HasColumnType("decimal(18,2)")` | Without configuration EF Core maps `decimal` to `decimal(18,2)` and logs a warning; **configure explicitly** |
| JSON / API | Number (System.Text.Json serializes `decimal` exactly) or **string** for strict clients | JavaScript numbers are **doubles**, so the front end must not do authoritative money maths |
| Avoid | `float`, `double`, `real`, and SQL `money` | `money` has fixed 4 decimal places and loses precision in division and multiplication chains |

**2. Define precision and scale per kind of value**
- **Amounts** in the currency's minor units: 2 decimals for NPR/USD/INR. Some currencies have 0 (JPY) or 3 (KWD). Store the currency alongside the amount (the `Money` value object, Part 4 Q161).
- **Rates:** `decimal(9,6)`, e.g. 11.250000%.
- **Intermediate values** (daily accrual, per-day interest): keep **more decimals** (6–10) and round only at **defined business points**.

**3. Rounding policy: explicit, documented, consistent**
- **C# `Math.Round` defaults to banker's rounding** (`MidpointRounding.ToEven`): `Math.Round(2.345m, 2)` → **2.34**. **SQL Server `ROUND` rounds half away from zero**: `ROUND(2.345, 2)` → **2.35**. Mixing them produces 1-paisa differences between application and database calculations, a classic production bug (Q228).
- Always specify the mode in C#: `Math.Round(x, 2, MidpointRounding.AwayFromZero)` (or `ToEven` if policy says so). Centralize it in one helper.
- **Round at the right moments:** per installment, per posting, per statement. Not after every arithmetic step, and not only at the very end, which would make totals not match the line items.
- **Distribute rounding residues deterministically:** for example, the **last installment absorbs the difference** so the schedule's principal total equals the loan amount exactly. Use the largest-remainder method for allocations (Q212).

```csharp
public static class FinancialMath
{
    public const MidpointRounding Mode = MidpointRounding.AwayFromZero;   // per bank policy
    public static decimal RoundAmount(decimal value) => Math.Round(value, 2, Mode);
    public static decimal RoundRate(decimal value)   => Math.Round(value, 6, Mode);
}

// Schedule: round each installment, adjust the last one so principal totals exactly
var principalParts = schedule.Select(s => FinancialMath.RoundAmount(s.Principal)).ToList();
principalParts[^1] += loanAmount - principalParts.Sum();
```

**4. Be careful with SQL decimal arithmetic.** Division and multiplication of high-precision decimals can **reduce the result scale** (for example to 6 decimals) when precision would exceed 38. Cast to appropriate precision before dividing, and test edge cases.

**5. Test with golden data:** unit tests with known expected results (verified by finance/Excel) for EMI, interest, penalties, and allocations, including edge cases: leap years, month-ends, zero rates, first and last installments, and very large amounts.

---

### 219. Why should you avoid using `float` or `double` for financial calculations?

`float` (32-bit) and `double` (64-bit) are **binary floating-point** types (IEEE 754). They represent numbers as binary fractions, and most **decimal fractions (0.1, 0.2, 0.01) cannot be represented exactly** in binary, just as 1/3 cannot be written exactly in decimal. Every operation can introduce tiny representation errors, which **accumulate** and surface as wrong cents, failed equality checks, and reconciliation differences.

```csharp
double a = 0.1 + 0.2;
Console.WriteLine(a);                 // 0.30000000000000004
Console.WriteLine(a == 0.3);          // False

double total = 0;
for (int i = 0; i < 10; i++) total += 0.1;
Console.WriteLine(total);             // 0.9999999999999999

decimal m = 0.1m + 0.2m;
Console.WriteLine(m == 0.3m);         // True: decimal represents base-10 fractions exactly
```

**Real-world consequences**
- Interest accrued daily over thousands of loans as `double` drifts from the expected totals, and the **GL does not reconcile** with the subledger.
- `if (outstanding == 0)` fails because the balance is `1.4210854715202004E-14`, so the loan never closes.
- Rounding to 2 decimals produces wrong results at midpoints, because 2.675 is stored as 2.67499999… and rounds to 2.67.
- JavaScript (all numbers are doubles) has the same issue: `(1.005).toFixed(2)` returns `"1.00"`. Front-end EMI previews must be labelled indicative, and the server computes official values with `decimal`.

**Where `double` appears unexpectedly**
- `Math.Pow(double, double)`: the EMI formula `(1 + r)^n` is often computed with `Math.Pow`, which converts to double. Use a decimal power loop (Part 4, Q130) or accept double for the factor only with care, then round and adjust residuals in decimal.
- SQL `float` columns or `FLOAT` literals in legacy tables and scripts. Excel imports (Excel stores numbers as doubles, so parse cell text or round on import).
- Legacy code using `Convert.ToDouble` for amounts, or `double` properties in EF6-generated classes mapped from `float` columns.

**When `double` is acceptable:** scientific or statistical computations where small relative error is fine, such as credit-scoring models, probability-of-default estimates, and analytics. Convert the final **monetary** result to `decimal` with an explicit rounding rule.

**Trade-off:** `decimal` is slower (software-implemented) and has a smaller range than `double`. For financial workloads, correctness matters far more than this cost.

---

### 220. How would you implement transaction-safe financial calculations?

**Goal:** a calculation that changes balances (posting a repayment, accruing interest, disbursing) must be **correct under concurrency, atomic, idempotent, auditable, and reproducible**.

**1. Calculate and persist inside one database transaction, on current, protected data**
```csharp
public async Task<Result<int>> PostRepaymentAsync(PostRepayment cmd, CancellationToken ct)
{
    var strategy = db.Database.CreateExecutionStrategy();
    return await strategy.ExecuteAsync(async () =>
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);

        // Idempotency: the same bank reference is never posted twice (unique index on TransactionRef)
        if (await db.Repayments.AnyAsync(r => r.TransactionRef == cmd.TransactionRef, ct))
            return Result.Duplicate<int>(cmd.TransactionRef);

        // Lock the loan row so concurrent postings for the same loan are serialized
        var loan = await db.Loans.FromSql($"SELECT * FROM dbo.LoanEntry WITH (UPDLOCK, ROWLOCK) WHERE Id = {cmd.LoanId}")
                                 .Include(l => l.Installments).SingleAsync(ct);

        var allocation = allocator.Allocate(loan.Product, cmd.Amount, loan.DueInstallments(cmd.ValueDate));   // pure, deterministic
        var repayment = loan.ApplyRepayment(cmd, allocation);           // updates installments + outstanding; enforces invariants

        db.JournalEntries.AddRange(ledger.CreateEntries(repayment));    // double-entry: debits == credits
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Result.Success(repayment.Id);
    });
}
```

**2. Principles behind it**
- **Concurrency control:** `UPDLOCK` (pessimistic) for short posting transactions, or `rowversion` (optimistic) with retry. Never "read balance → compute in memory → write balance" without either one (the lost-update problem, Part 3 Q123).
- **Atomic set-based alternative** for simple updates: `UPDATE ... SET Outstanding = Outstanding - @Amt WHERE Id = @Id AND Outstanding >= @Amt`, then check `@@ROWCOUNT`.
- **Idempotency:** a unique business reference per financial transaction (Q222).
- **Invariants enforced in code *and* the database:** `CHECK (OutstandingPrincipal >= 0)`, a unique `(LoanId, InstallmentNo)`, and journal balance validation:
```sql
-- Every journal must balance (run as a control/alert; also validated in code before commit)
SELECT JournalId FROM dbo.JournalLine GROUP BY JournalId HAVING SUM(DebitAmount) <> SUM(CreditAmount);
```
- **Immutable ledger:** financial entries are never updated or deleted. Corrections are **reversal entries** plus new entries, which preserves the audit trail.
- **Deterministic calculations:** pure functions with explicit inputs (amount, rate, day count, value date, rounding mode). **No `DateTime.Now`** inside the calculation; inject `TimeProvider` (.NET 8+) or pass the business date.
- **Store calculation inputs and outputs** (rate used, days, method, allocation breakdown) with the transaction, so the result can be **reproduced and explained** months later.
- **Keep the transaction short:** compute from data already loaded, and do external calls (SMS, core banking) after commit via the outbox.

**3. Verification controls:** daily reconciliation of subledger balances (sum of loan outstanding) vs GL control accounts, plus automated alerts on differences.

---

### 221. What is the difference between a database transaction and a business transaction?

| | Database transaction | Business transaction |
|---|---|---|
| **Definition** | A unit of work inside **one database** with ACID guarantees | A **complete business operation** as the business sees it |
| **Duration** | Milliseconds to seconds | Minutes, days, or weeks |
| **Scope** | One database connection / resource manager | Multiple requests, users, screens, systems, and database transactions |
| **Consistency** | Atomic, isolated, rollback on failure | Achieved by **process design**: states, validations, compensations, reconciliation |
| **Failure handling** | `ROLLBACK` | **Compensating actions** (reversal, cancellation), retries, manual intervention |
| **Locking** | Locks held for the transaction's duration | Cannot hold DB locks across user think time; uses **optimistic offline locks** (rowversion), status flags, checkout locks |
| **Example** | `INSERT Repayment` + `UPDATE Installment` + `INSERT JournalLine`, committed together | **Loan origination**: application → appraisal → approval → documentation → disbursement (Q195); or a **disbursement** spanning LMS, collateral, core banking, and GL (Part 5, Q191) |

**How they relate:** a business transaction is implemented as a **sequence of database transactions**, each leaving the system in a **valid, explicitly represented intermediate state** (`PendingApproval`, `DisbursementPending`). Martin Fowler's *Patterns of Enterprise Application Architecture* calls this a **business transaction** that spans several **system transactions**. Concurrency across them is handled with an **optimistic offline lock** (rowversion carried through the UI) or a **pessimistic offline lock** (a checkout flag).

**Why the distinction matters in interviews:** a junior answer tries to wrap a whole multi-step workflow in one `TransactionScope`, holding locks for minutes or spanning external systems. A senior answer keeps database transactions **short and local**, and manages the long-running business transaction with **state machines, idempotency, sagas/compensations, and reconciliation**.

---

### 222. How would you prevent duplicate financial transactions?

Duplicate postings (a repayment applied twice, a disbursement credited twice) are among the most serious financial incidents. Use **layered prevention, detection, and correction**.

**Prevention**
1. **Unique business references + database constraints** (the strongest layer):
```sql
CREATE UNIQUE INDEX UX_Repayment_TransactionRef ON dbo.Repayment (TransactionRef);              -- bank/gateway reference
CREATE UNIQUE INDEX UX_Repayment_Receipt ON dbo.Repayment (BranchId, ReceiptNo);                -- counter receipts
CREATE UNIQUE INDEX UX_Disbursement_Facility ON dbo.Disbursement (FacilityId) WHERE IsReversed = 0;   -- one active disbursement per term facility
```
2. **Idempotency keys for API/UI submissions** (Part 5, Q176). Double-click or retry returns the original result.
3. **State checks with concurrency control:** "disburse" is allowed only from `ReadyForDisbursement`. The state change and the posting happen in one transaction with `rowversion` or `UPDLOCK` (Q220).
4. **Idempotent message consumers** (inbox pattern, Part 5 Q188) for events and integrations.
5. **File imports** (bank statement, bulk repayment files): store a **file hash** (unique) so the same file cannot be imported twice. Each row's bank reference is unique as above. Process via a staging table with "already posted" checks.
6. **External callbacks** (payment gateway notifications): deduplicate by the gateway's transaction ID, and verify the callback signature and status with the gateway before posting.
7. **Scheduled jobs:** unique `(LoanId, BusinessDate)` keys for accruals and penalties (Q227).
8. **Timeouts with external systems:** use a **status enquiry** before resending (Part 5, Q194).

**Detection** (defence in depth, because some duplicates come from people, such as a cashier entering the same cheque twice with different receipt numbers):
```sql
-- Suspicious: same loan, same amount, within 10 minutes, different references
SELECT a.LoanId, a.Amount, a.Id AS FirstId, b.Id AS SecondId, a.PostedAtUtc, b.PostedAtUtc
FROM dbo.Repayment a
JOIN dbo.Repayment b ON b.LoanId = a.LoanId AND b.Amount = a.Amount AND b.Id > a.Id
                    AND b.PostedAtUtc BETWEEN a.PostedAtUtc AND DATEADD(minute, 10, a.PostedAtUtc)
WHERE a.IsReversed = 0 AND b.IsReversed = 0;
```
Add **daily reconciliation** with bank statements and the GL.

**Correction:** never delete a duplicate posting. Post a **reversal** through maker-checker, with a reason and audit trail, and recalculate dependent values (interest, penalty, DPD).

---

### 223. How would you implement an approval workflow with multiple stages?

Q198 focused on the **authority matrix** (who can approve how much). This answer focuses on a **reusable, configurable workflow mechanism** for any multi-stage process: loan approval, collateral release, amendments, write-offs, or user-role changes.

**1. Workflow definition (configuration, versioned)**
```sql
CREATE TABLE wf.WorkflowDefinition (Id int IDENTITY PRIMARY KEY, Code varchar(50) NOT NULL, Version int NOT NULL, IsActive bit NOT NULL,
                                     CONSTRAINT UX_WorkflowDefinition UNIQUE (Code, Version));
CREATE TABLE wf.Stage      (Id int IDENTITY PRIMARY KEY, DefinitionId int NOT NULL, Code varchar(50) NOT NULL, Name nvarchar(100) NOT NULL,
                            SlaHours int NULL, IsFinal bit NOT NULL);
CREATE TABLE wf.Transition (Id int IDENTITY PRIMARY KEY, DefinitionId int NOT NULL, FromStageId int NOT NULL, Action varchar(30) NOT NULL,   -- Approve, Return, Reject
                            ToStageId int NOT NULL, RequiredPermission varchar(100) NOT NULL, ConditionCode varchar(50) NULL);          -- e.g. 'AmountAbove20M'
```

**2. Workflow instance (runtime)**
```sql
CREATE TABLE wf.WorkflowInstance (Id bigint IDENTITY PRIMARY KEY, DefinitionId int NOT NULL, EntityType varchar(50) NOT NULL, EntityId int NOT NULL,
                                  CurrentStageId int NOT NULL, StartedBy varchar(50) NOT NULL, StartedAtUtc datetime2(0) NOT NULL,
                                  StageEnteredAtUtc datetime2(0) NOT NULL, RowVersion rowversion);
```
**In-flight instances keep the definition version they started with.** Changing the workflow configuration affects only new instances.

**3. Engine service: execute a transition safely**
```csharp
public async Task<Result> ExecuteAsync(long instanceId, string action, string comment, CancellationToken ct)
{
    var instance = await db.WorkflowInstances.SingleAsync(i => i.Id == instanceId, ct);
    var transition = await db.Transitions.SingleOrDefaultAsync(t => t.DefinitionId == instance.DefinitionId
                                                                && t.FromStageId == instance.CurrentStageId && t.Action == action, ct);
    if (transition is null) return Result.Invalid($"Action '{action}' is not allowed at this stage.");
    if (!await permissions.HasAsync(user.UserId, transition.RequiredPermission, instance.EntityId, ct)) return Result.Forbidden();
    if (transition.ConditionCode is { } cond && !await conditions.EvaluateAsync(cond, instance, ct))
        return Result.Invalid("Transition condition not met.");
    if (await history.HasUserActedAsync(instanceId, user.UserId, ct) && action == "Approve")
        return Result.Invalid("Maker-checker: you have already acted on this request.");

    history.Add(instance, transition, user.UserId, comment, clock.UtcNow);           // Q224
    instance.MoveTo(transition.ToStageId, clock.UtcNow);
    await handlers.OnStageEnteredAsync(instance, ct);                                // domain side effects: e.g. Loan.Approve() when final
    await db.SaveChangesAsync(ct);                                                   // rowversion protects against concurrent actions
    return Result.Success();
}
```

**4. Features to cover**
- **Sequential and parallel stages:** for example, legal review and valuation review in parallel, both required before credit approval. Model this with a join condition ("all parallel tasks approved").
- **Return/rework loops** with mandatory comments. **Reject** as a final stage.
- **Conditions** (amount, product, risk grade) selecting the path, implemented as **named, tested condition handlers** rather than arbitrary script expressions stored in the database.
- **Assignment and work queues:** tasks assigned to a role + branch/region, with claim/release by users.
- **SLA and escalation:** a background job checks `StageEnteredAtUtc + SlaHours` and escalates or reminds (Q225).
- **Delegation** while approvers are on leave, recorded as "on behalf of".
- **Notifications** on stage entry, via the outbox.

**Build vs buy:** a custom engine like this is often enough and easy to audit. Workflow libraries (Elsa Workflows, Workflow Core) or BPM tools make sense when business users must design flows visually or the processes are numerous and frequently changing. That brings learning curve, versioning, and operational costs.

---

### 224. How would you maintain workflow history?

**Requirements:** a complete, ordered, **immutable** record of every action in a workflow: who, what, when, from which stage to which, comments, and on whose behalf. It is used for audit, dispute resolution, SLA analysis, and showing the timeline to users.

```sql
CREATE TABLE wf.WorkflowHistory
(
    Id               bigint IDENTITY PRIMARY KEY,
    InstanceId       bigint        NOT NULL REFERENCES wf.WorkflowInstance(Id),
    FromStageCode    varchar(50)   NULL,
    ToStageCode      varchar(50)   NOT NULL,
    Action           varchar(30)   NOT NULL,         -- Submit, Approve, Return, Reject, Escalate, Reassign, Delegate
    ActedBy          varchar(50)   NOT NULL,
    OnBehalfOf       varchar(50)   NULL,             -- delegation
    ActorRole        varchar(50)   NOT NULL,         -- role used for the action (roles change over time)
    Comment          nvarchar(2000) NULL,
    DataSnapshotJson nvarchar(max) NULL,             -- key values at decision time (amount, rate, risk grade)
    ActedAtUtc       datetime2(3)  NOT NULL,
    ClientIp         varchar(45)   NULL,
    CorrelationId    varchar(64)   NULL
);
CREATE INDEX IX_WorkflowHistory_Instance ON wf.WorkflowHistory (InstanceId, ActedAtUtc, Id);
```

**Design rules**
- **Append-only:** the application role has `INSERT`/`SELECT` only. History is written **in the same transaction** as the stage change (Q223).
- **Denormalize what may change later:** store stage *codes*, the actor's *role at that time*, and a **snapshot of the decision data** (amount, terms). Approvers decided based on those values, and later amendments must not rewrite what they saw.
- **System actions** (SLA escalation, auto-expiry) are recorded with `ActedBy = 'SYSTEM:<job>'`.
- Include **delegation** and **reassignment** events, not just approvals.

**Using the history**
```sql
-- Average hours spent in each stage per branch over the last quarter (SLA analysis)
WITH h AS
(
    SELECT wh.InstanceId, wh.ToStageCode, wh.ActedAtUtc,
           LEAD(wh.ActedAtUtc) OVER (PARTITION BY wh.InstanceId ORDER BY wh.ActedAtUtc, wh.Id) AS LeftAtUtc
    FROM wf.WorkflowHistory wh
    WHERE wh.ActedAtUtc >= DATEADD(month, -3, SYSUTCDATETIME())
)
SELECT la.BranchId, h.ToStageCode, AVG(DATEDIFF(minute, h.ActedAtUtc, h.LeftAtUtc)) / 60.0 AS AvgHoursInStage, COUNT(*) AS Cases
FROM h
JOIN wf.WorkflowInstance wi ON wi.Id = h.InstanceId AND wi.EntityType = 'LoanApplication'
JOIN dbo.LoanApplication la ON la.Id = wi.EntityId
WHERE h.LeftAtUtc IS NOT NULL
GROUP BY la.BranchId, h.ToStageCode
ORDER BY AvgHoursInStage DESC;
```
- **Timeline UI** on each application: stage, actor, time, comment, and duration.
- **Audit reports:** all approvals by a user, approvals outside working hours, approvals completed unusually fast (possible rubber-stamping), and actions using delegated authority.
- **Retention and archival** per regulatory requirements, plus partitioning by date for large volumes.

---

### 225. How would you implement automated reminders for overdue financial activities?

**Examples:** customer reminders before the installment due date and after it becomes overdue, staff alerts for collection follow-up, valuation and insurance expiry, document deferral deadlines, and approval SLA breaches.

**1. Configurable reminder rules**
```sql
CREATE TABLE dbo.ReminderRule
(
    Id            int IDENTITY PRIMARY KEY,
    EventType     varchar(30)  NOT NULL,      -- InstallmentDue, ValuationExpiry, DocumentDeferral, ApprovalSla
    OffsetDays    int          NOT NULL,      -- -3 (3 days before), 0, +1, +7, +30 ...
    Audience      varchar(20)  NOT NULL,      -- Customer, RelationshipOfficer, BranchManager, CollectionTeam
    Channel       varchar(10)  NOT NULL,      -- Sms, Email, Push, Task
    TemplateCode  varchar(50)  NOT NULL,
    ProductId     int          NULL,
    IsActive      bit          NOT NULL
);
CREATE TABLE dbo.ReminderLog
(
    Id bigint IDENTITY PRIMARY KEY, RuleId int NOT NULL, InstallmentId int NOT NULL, BusinessDate date NOT NULL,
    Status varchar(20) NOT NULL, CreatedAtUtc datetime2(0) NOT NULL,
    CONSTRAINT UX_ReminderLog UNIQUE (RuleId, InstallmentId)       -- each reminder at most once
);
```

**2. Daily job selects due reminders (set-based) and queues notifications**
```sql
INSERT INTO dbo.ReminderLog (RuleId, InstallmentId, BusinessDate, Status, CreatedAtUtc)
OUTPUT inserted.Id, inserted.RuleId, inserted.InstallmentId          -- rows to hand to the notification outbox
SELECT r.Id, i.Id, @BusinessDate, 'Queued', SYSUTCDATETIME()
FROM dbo.ReminderRule r
JOIN dbo.Installment i ON DATEADD(day, r.OffsetDays, i.DueDate) = @BusinessDate
JOIN dbo.LoanEntry l   ON l.Id = i.LoanEntryId AND l.Status = 'Active'
WHERE r.IsActive = 1 AND r.EventType = 'InstallmentDue'
  AND (r.ProductId IS NULL OR r.ProductId = l.ProductId)
  AND i.PaidAmount < i.DueAmount                                        -- still unpaid
  AND NOT EXISTS (SELECT 1 FROM dbo.ReminderLog x WHERE x.RuleId = r.Id AND x.InstallmentId = i.Id);
```
`DATEADD(day, r.OffsetDays, i.DueDate) = @BusinessDate` applies a function to the column. For large tables, rewrite it as `i.DueDate = DATEADD(day, -r.OffsetDays, @BusinessDate)` so an index on `DueDate` can be used (Part 3, Q107).

**3. Delivery through the notification pipeline** (Part 4, Q150): outbox → channel strategies → retries → delivery status.

**Important details**
- **Re-check just before sending.** The customer may have paid between job selection and delivery. Never send "you are overdue" to someone who has paid.
- **Idempotency:** the unique `(RuleId, InstallmentId)` prevents duplicate reminders if the job reruns (Q227).
- **Business date and time zone:** run against the bank's **business date** (after end-of-day processing), not the server's UTC date. Nepal is UTC+05:45, so a UTC-based server date can be wrong for up to 5 h 45 min around midnight. Account for **holidays** (due dates falling on public holidays may shift per policy).
- **Customer experience and regulation:** quiet hours (no SMS at night), language preference, opt-out for non-mandatory messages, maximum messages per period, and accurate amounts (include the amount due as of the message date).
- **Escalation for staff:** create **collection tasks** at DPD thresholds (for example 30/60/90 days) assigned to collection officers, with follow-up outcomes recorded (promise-to-pay date, visit notes).
- **Monitoring:** reminders generated vs sent vs failed, SMS gateway costs, and job duration and failure alerts.

---

### 226. How would you implement a background job for periodic loan calculations?

**Typical periodic (end-of-day) calculations:** daily **interest accrual**, **penalty/late fee** calculation, **DPD and aging** updates, **loan classification** (performing/non-performing) and **provisioning**, installment status updates, and reminder generation. These usually run in a defined **order** as part of an **end-of-day (EOD) process** for a **business date**.

**1. Choose the scheduler**
| Option | Pros | Cons |
|---|---|---|
| **Hangfire** | Persistent jobs in SQL Server, retries, dashboard, recurring (cron) jobs, works on .NET Framework and .NET | Extra tables; dashboard must be secured |
| **Quartz.NET** | Rich scheduling, clustering | More configuration |
| **`BackgroundService` + `PeriodicTimer`** | Built in, no dependencies | You build persistence, retries, single-instance coordination, and monitoring yourself |
| **SQL Server Agent job + stored procedure** | Close to the data, set-based | Business logic in SQL; harder to test and version |
| **Windows Service / Task Scheduler** (legacy) | Familiar in .NET Framework environments | Deployment and monitoring overhead |

**2. Hangfire example (recurring, non-overlapping)**
```csharp
builder.Services.AddHangfire(c => c.UseSqlServerStorage(builder.Configuration.GetConnectionString("Jobs")));
builder.Services.AddHangfireServer();

RecurringJob.AddOrUpdate<EndOfDayJob>("eod-loan-processing", job => job.RunAsync(CancellationToken.None),
    "30 0 * * *",                                                     // 00:30 every day
    new RecurringJobOptions { TimeZone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Kathmandu") });   // IANA id; .NET 6+ also maps Windows ids

public sealed class EndOfDayJob(IBusinessCalendar calendar, IEodStepRunner steps, ILogger<EndOfDayJob> log)
{
    [DisableConcurrentExecution(timeoutInSeconds: 3600)]              // never two EOD runs at once
    [AutomaticRetry(Attempts = 0)]                                    // EOD failures need investigation; steps are restartable
    public async Task RunAsync(CancellationToken ct)
    {
        var businessDate = await calendar.GetNextBusinessDateToProcessAsync(ct);   // catch up missed days in order
        while (businessDate is { } date)
        {
            await steps.RunAsync(date, ["InterestAccrual", "Penalty", "DpdAndAging", "Classification", "Reminders"], ct);
            await calendar.MarkProcessedAsync(date, ct);
            businessDate = await calendar.GetNextBusinessDateToProcessAsync(ct);
        }
    }
}
```

**3. Process in chunks, one transaction per loan or batch**
```csharp
public async Task AccrueInterestAsync(DateOnly businessDate, CancellationToken ct)
{
    int lastId = 0;
    while (true)
    {
        var ids = await db.Loans.Where(l => l.Status == LoanStatus.Active && l.Id > lastId)
                                .OrderBy(l => l.Id).Select(l => l.Id).Take(500).ToListAsync(ct);   // keyset paging
        if (ids.Count == 0) break;

        foreach (var id in ids)
        {
            try { await accrualService.AccrueAsync(id, businessDate, ct); }          // own small transaction, idempotent (Q227)
            catch (Exception ex) { log.LogError(ex, "Accrual failed for loan {LoanId} on {Date}", id, businessDate); failures.Record(id, businessDate, ex); }
        }
        lastId = ids[^1];
        db.ChangeTracker.Clear();
    }
}

// Daily interest (Actual/365 shown; the day-count convention is a product parameter)
decimal dailyInterest = Math.Round(outstandingPrincipal * annualRate / 100m / 365m, 6, MidpointRounding.AwayFromZero);
```
- For very large portfolios, a **set-based stored procedure** (one `INSERT ... SELECT` for all loans) is much faster than per-loan C# processing. Choose per step: complex rules in C#, simple bulk arithmetic in SQL.
- One failed loan must **not** stop the whole run. Record failures, continue, and report them. Some steps (classification) may require all previous steps to complete first.

**4. Operational requirements**
- **Business date control table** (`ProcessedBusinessDate`) with start/end times and status. The process can **resume** where it stopped and **catch up** missed dates in order.
- **Idempotency:** rerunning a date must not double-accrue (Q227).
- **Monitoring:** job duration, processed and failed counts, alerts on failure or when the job has not finished by a deadline. Secure the Hangfire dashboard (authorization filter).
- **Day-count conventions and calendars:** Actual/365, Actual/360, or 30/360 per product; leap years; holiday calendars for due-date shifting.
- **Performance:** run off-peak, use indexes for the selection queries, avoid long locks (small transactions), and consider RCSI so online users are not blocked (Part 3, Q121).

---

### 227. How would you ensure that a scheduled job does not process the same loan twice?

Duplicates happen when **two job instances run concurrently** (multiple servers, overlapping schedules, a manual trigger during an automatic run) or when a job **reruns after a partial failure**. Use several layers.

**1. Make each unit of work idempotent with a database uniqueness guarantee (most important)**
```sql
CREATE TABLE dbo.InterestAccrual
(
    LoanId       int           NOT NULL,
    AccrualDate  date          NOT NULL,
    Amount       decimal(19,6) NOT NULL,
    RateUsed     decimal(9,6)  NOT NULL,
    PrincipalBase decimal(18,2) NOT NULL,
    JobRunId     bigint        NOT NULL,
    CONSTRAINT PK_InterestAccrual PRIMARY KEY (LoanId, AccrualDate)      -- a loan can be accrued once per date, ever
);
```
```csharp
public Task AccrueAsync(int loanId, DateOnly date, CancellationToken ct)
{
    // With EnableRetryOnFailure (Q205, Q220) a user-started transaction must run inside the execution strategy,
    // so a transient failure retries the whole unit instead of throwing InvalidOperationException.
    var strategy = db.Database.CreateExecutionStrategy();
    return strategy.ExecuteAsync(async () =>
    {
        db.ChangeTracker.Clear();                                // a retry starts from a clean context
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (await db.InterestAccruals.AnyAsync(a => a.LoanId == loanId && a.AccrualDate == date, ct)) return;   // already done

        var loan = await db.Loans.SingleAsync(l => l.Id == loanId, ct);
        var accrual = calculator.Accrue(loan, date);
        db.InterestAccruals.Add(accrual);
        loan.AddAccruedInterest(accrual.Amount);             // balance update + accrual row in the SAME transaction

        try { await db.SaveChangesAsync(ct); await tx.CommitAsync(ct); }
        catch (DbUpdateException ex) when (ex.IsUniqueViolation()) { /* another instance processed it: safe to ignore */ }
    });
}
```
The accrual row and the balance change commit together, so a crash between them is impossible. A rerun sees the existing row and skips.

**2. Prevent concurrent job instances (single-runner lock)**
- Hangfire `[DisableConcurrentExecution]`, Quartz `[DisallowConcurrentExecution]` (with clustering), or a **SQL Server application lock**:
```sql
DECLARE @r int;
EXEC @r = sp_getapplock @Resource = 'EOD-LoanProcessing', @LockMode = 'Exclusive', @LockOwner = 'Session', @LockTimeout = 0;
IF @r < 0 THROW 50020, 'EOD processing is already running.', 1;
-- ... run (the lock is released by sp_releaseapplock or when the session ends) ...
EXEC sp_releaseapplock @Resource = 'EOD-LoanProcessing', @LockOwner = 'Session';
```
Session-owned app locks require keeping the **same connection open** for the job's duration. With a distributed cache available, a Redis lock with expiry is an alternative.

**3. Job run tracking per business date**
```sql
CREATE TABLE dbo.JobRun (Id bigint IDENTITY PRIMARY KEY, JobName varchar(50) NOT NULL, BusinessDate date NOT NULL,
                         Status varchar(20) NOT NULL, StartedAtUtc datetime2(0) NOT NULL, CompletedAtUtc datetime2(0) NULL,
                         CONSTRAINT UX_JobRun UNIQUE (JobName, BusinessDate));
```
A completed date is never started again automatically. A failed run **resumes**, and idempotent steps skip already-processed loans.

**4. If work is distributed across workers**, claim loans atomically so two workers never take the same loan:
```sql
UPDATE TOP (500) q SET Status = 'Processing', WorkerId = @WorkerId, ClaimedAtUtc = SYSUTCDATETIME()
OUTPUT inserted.LoanId
FROM dbo.EodWorkQueue q WITH (UPDLOCK, READPAST, ROWLOCK)
WHERE q.BusinessDate = @Date AND q.Status = 'Pending';
```
(With a timeout to reclaim items from crashed workers.)

**5. Verification:** post-run control totals (number of active loans vs accrual rows for the date, sum of accruals vs the GL interest receivable movement). Alert on mismatches.

---

### 228. How would you troubleshoot a financial calculation that produces different results in different application environments?

**Scenario:** the EMI or interest for the same loan is 15,234.56 in UAT but 15,234.55 in production, or a developer's machine differs from the server.

**Step 1: reproduce with identical inputs.** Capture the **exact inputs** (principal, rate, tenure, dates, product parameters, holidays) from both environments, ideally from stored calculation details (Q220). Write a unit test with those inputs and run it in both environments. Most "environment" differences turn out to be **data or configuration** differences.

**Step 2: check the usual suspects**
| Cause | How it shows | Fix |
|---|---|---|
| **Different data/configuration** | Different product rates, day-count settings, holiday calendars, rounding settings in config tables | Compare configuration tables and appsettings; version configuration |
| **Rounding mode differences** | 1-paisa differences at midpoints; C# `Math.Round` default (`ToEven`) vs SQL `ROUND` (away from zero) vs JavaScript `toFixed` | Explicit `MidpointRounding` everywhere; one central rounding helper; calculate in one place |
| **`double` vs `decimal`** | Tiny differences that flip rounding; `Math.Pow` in EMI formulas | Decimal throughout; decimal power function |
| **Culture / locale** | `decimal.Parse("1,234.50")` fails or misreads where the decimal separator differs; dates parsed as `dd/MM` vs `MM/dd` | `CultureInfo.InvariantCulture` for parsing and serialization; explicit culture only for display; check server regional settings |
| **Time zone / clock** | Different day counts or "today"; `DateTime.Now` on a UTC server vs a local developer machine (Nepal UTC+05:45); business date vs system date | Inject `TimeProvider`/business date; store UTC; convert explicitly; never use `DateTime.Now` in calculations |
| **Different code/library versions** | A fix deployed to UAT but not to production; different NuGet versions; .NET Framework vs .NET runtime differences (for example, `double` formatting/parsing changed in .NET Core 3.0) | Compare build/commit hashes and dependency versions; reproducible builds |
| **SQL Server differences** | Different compatibility level, `ARITHABORT`/`ANSI_WARNINGS` settings, implicit conversions, **decimal scale reduction** in division (result truncated to 6 decimals), different stored procedure versions | Compare DB object definitions and settings; cast explicitly before dividing |
| **Calculation location** | One environment computes in C#, another in a stored procedure or front-end JavaScript | Single authoritative implementation (server-side) |
| **Data type truncation** | A column `decimal(18,2)` in production but `(18,4)` in UAT; intermediate values rounded on save | Compare schemas (SSDT schema compare); migrations applied consistently |
| **Order of operations** | Summing rounded values vs rounding the sum; different `ORDER BY` in allocation | Define and document the exact algorithm; deterministic ordering |

**Step 3: trace step by step.** Log or record intermediate values (daily accrual amounts, the per-installment breakdown) in both environments and **diff them**. The first point of divergence identifies the cause.

**Step 4: fix and prevent**
- Add a **regression test** with the failing inputs, plus **golden test cases** verified by finance (including leap years, month-ends, and midpoint rounding cases).
- Pin culture (`CultureInfo.DefaultThreadCurrentCulture` or explicit invariant parsing), time (an injected clock), and rounding (a central helper) so tests behave the same everywhere.
- Automate **schema and configuration comparison** between environments as part of release checks.
- Store calculation inputs and versions with results, so production discrepancies can be investigated without guessing.

**Interview tip:** a concrete story works well, for example: "UAT and production differed by 0.01 on some installments. Production computed the schedule in a stored procedure using `ROUND`, while the new API used `Math.Round` with default banker's rounding. Specifying `MidpointRounding.AwayFromZero` and moving to one implementation fixed it." Use such an example only if it, or something like it, really happened in your projects. Otherwise present it as a typical cause.

---

## Interview delivery tips
- These questions test **domain judgement**. Start each answer with the business rule or risk (over-pledged collateral, duplicate posting, unauthorized branch access), then explain data model → enforcement (domain + database constraints) → concurrency → audit → monitoring.
- Always mention **server-side enforcement, database constraints as the final guarantee, and audit trails**. These separate senior answers from UI-only answers.
- Show financial maturity: `decimal` with explicit rounding, immutable ledgers with reversals, idempotency, reconciliation, and maker-checker.
- Use Nepal-specific land-record details (Kitta, Malpot, Lalpurja, area units, VDC restructuring) only as far as you can explain them confidently, and say that conventions should follow the organization's data standards.
- Tie answers to **LOAMS / XmartCredit** where accurate: which of these you implemented, which you maintained, and what you would improve. Interviewers often follow up with "why?", "what if it fails?", and "how would you test it?".

---

## Question coverage checklist

**Section 13 – Loan management system (195–205)**
- [x] 195 – Loan origination workflow
- [x] 196 – Modelling Customer, Loan, LoanFacility, Collateral, Valuation
- [x] 197 – Preventing approval without mandatory documentation
- [x] 198 – Multi-level loan approval workflows
- [x] 199 – Audit trail for every loan change
- [x] 200 – Role-based permissions for branch users, credit officers, administrators
- [x] 201 – Preventing access to another branch's loan records
- [x] 202 – Changes to loan information after approval
- [x] 203 – Historical versions of loan information
- [x] 204 – Loan status tracking system
- [x] 205 – Failed transactions when creating loan with customer, collateral, facility

**Section 14 – Property and collateral management (206–217)**
- [x] 206 – Database design for land and building collateral
- [x] 207 – Relationships between LoanEntry, Property, PropertyOwner, Valuation
- [x] 208 – Property associated with multiple loans
- [x] 209 – Preventing duplicate property records
- [x] 210 – Matching properties by Kitta Number, Malpot Name, owner details
- [x] 211 – Properties with multiple owners
- [x] 212 – Allocated fair market value per owner
- [x] 213 – Multiple valuation records per property
- [x] 214 – Latest valuation for a property
- [x] 215 – Preventing simultaneous collateral allocation changes
- [x] 216 – Historical ownership and valuation records
- [x] 217 – Soft deletion without breaking historical financial records

**Section 15 – Financial calculations and workflow reliability (218–228)**
- [x] 218 – Decimal precision in financial applications
- [x] 219 – Avoiding `float`/`double` for financial calculations
- [x] 220 – Transaction-safe financial calculations
- [x] 221 – Database transaction vs business transaction
- [x] 222 – Preventing duplicate financial transactions
- [x] 223 – Multi-stage approval workflow
- [x] 224 – Maintaining workflow history
- [x] 225 – Automated reminders for overdue activities
- [x] 226 – Background job for periodic loan calculations
- [x] 227 – Preventing a scheduled job from processing a loan twice
- [x] 228 – Troubleshooting calculation differences across environments

**Total: 34 questions (195–228). No questions omitted.**
