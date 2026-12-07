# Part 11 – Real-World System Design Exercises
## Senior .NET Developer Interview Answers

Solutions follow the **four system design exercises** in the original interview preparation guide. Each is written as a **whiteboard-style walkthrough**: clarify requirements, then high-level design, data model, key flows, cross-cutting concerns, trade-offs, and the interviewer's follow-up points. Earlier Parts contain the detailed theory, and this Part pulls it together into complete designs with cross-references.

> **System design interview structure (about 30–45 minutes):**
> 1. **Clarify** functional and non-functional requirements (users, scale, consistency, compliance), about 5 min
> 2. **High-level architecture** (components, boundaries, data flow), about 10 min
> 3. **Data model and key flows**, about 10 min
> 4. **Deep dives** on the interviewer's focus (consistency, scaling, failure handling), about 10 min
> 5. **Trade-offs, risks, and evolution**, about 5 min
>
> State assumptions out loud. Prefer **simple, evolvable designs** (modular monolith first) and justify every added component. In banking, lead with **data integrity, auditability, and security**.

### Exercises covered
| No. | Exercise |
|---|---|
| 1 | Design a Banking Loan Management System |
| 2 | Modernize a Legacy ASP.NET MVC Application |
| 3 | Design a High-Traffic REST API |
| 4 | Design a Multi-Step Financial Workflow |

---

## Exercise 1: Design a Banking Loan Management System

**Required capabilities (from the exercise):** customer management, loan origination, loan approval workflow, collateral and property management, valuation management, loan facility management, audit history, role-based permissions.
**Interviewer follow-up:** *How would you ensure data consistency when a loan has multiple collateral records?*

### 1. Clarify requirements (state assumptions)
| Type | Assumptions to confirm |
|---|---|
| Users | Branch staff (relationship officers), credit officers, approvers (branch manager → regional credit → CCO/committee), valuers (external, possibly via a portal), operations, administrators, auditors (read-only) |
| Scale | e.g. 100–300 branches, 1,000–3,000 internal users, a portfolio of hundreds of thousands of loans, peaks at month end. Internal system: **moderate traffic, high data integrity requirements** |
| Consistency | Strong consistency for financial and collateral data within the system |
| Compliance | Full audit trail, maker-checker, data retention for many years, branch-level data segregation, PII protection |
| Integrations | Core banking (accounts, disbursement, repayments), credit information bureau, SMS/email, document storage, possibly the land registry |
| Availability | Business hours critical (e.g. 99.9%); maintenance windows possible at night; end-of-day batch processing |

### 2. High-level architecture: modular monolith
For one organization, a moderate number of users, and strong consistency needs, a **modular monolith** is the pragmatic choice (Part 4, Q156–Q158). Modules can be extracted later if a real driver appears.

```
                 ┌─────────────────────────── Browser (staff UI: MVC/Razor + jQuery, or React SPA) ───────────────────────────┐
                 │                                         HTTPS, SSO (OIDC / AD)                                              │
                 ▼                                                                                                             │
        ┌──────────────────────── Reverse proxy / WAF / Load balancer (2+ app instances) ────────────────────────┐            │
        ▼                                                                                                        ▼            │
┌──────────────────────────────────────── LoanPlatform (ASP.NET Core, modular monolith) ─────────────────────────────────────┐
│ API / UI layer: controllers, auth (policies), validation, ProblemDetails, rate limiting, correlation IDs                     │
│ ┌──────────┐ ┌─────────────┐ ┌──────────────┐ ┌────────────────────┐ ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌──────────┐ │
│ │ Customer │ │ Origination │ │ Approval/    │ │ Collateral &       │ │ Facility &│ │ Documents │ │ Notifi-   │ │ Identity │ │
│ │ (KYC)    │ │ (applic.)   │ │ Workflow     │ │ Valuation          │ │ Servicing │ │           │ │ cations   │ │ & Access │ │
│ └──────────┘ └─────────────┘ └──────────────┘ └────────────────────┘ └───────────┘ └───────────┘ └───────────┘ └──────────┘ │
│ Building blocks: audit interceptor, outbox, domain events, Money value object, permission + branch-scope services           │
│ Background workers: outbox relay, EOD jobs (accrual, DPD, reminders), document generation                                    │
└──────────────┬───────────────────────────────┬──────────────────────────────────┬─────────────────────────────────────────┘
               ▼                               ▼                                  ▼
     SQL Server (Always On AG)          Blob/document storage             Integration adapters (ACL):
     schema per module, RLS,            (encrypted, versioned)            core banking, credit bureau, SMS/email
     temporal tables, Query Store                                         (outbox → retries → status enquiry)
```

**Module responsibilities (bounded contexts, Part 4 Q162)**
| Module | Owns |
|---|---|
| Customer | Customer/KYC data, relationships (guarantor, co-borrower), deduplication |
| Origination | Loan applications, products, eligibility, appraisal |
| Approval/Workflow | Approval routes (authority matrix), stages, tasks, SLA, history |
| Collateral & Valuation | Properties, owners and shares, valuations, encumbrances, allocations to facilities |
| Facility & Servicing | Sanctioned facilities, loan accounts, schedules, repayments, status/DPD |
| Documents | Checklists per product/stage, uploads, verification, expiry |
| Identity & Access | Users, roles, permissions, branch scopes, approval limits |
| Audit | Data-change audit + business action log + security events (cross-cutting) |

### 3. Data model (core entities)
```
Customer 1──* FacilityParty *──1 LoanFacility 1──* LoanAccount 1──* Installment / Repayment
   │            (role: Borrower/Co-borrower/Guarantor)   │
   │                                                     └──* FacilityCollateral *──1 Collateral(Property) 1──* Valuation
   └──* PropertyOwner *─────────────────────────────────────────────────────────────┘       (share, ValidFrom/To)
LoanApplication 1──1 WorkflowInstance 1──* WorkflowHistory ;  LoanApplication 1──* ApplicationDocument
User *──* Role *──* Permission ;  User 1──* UserBranchScope ;  AuditLog (append-only)
```
Detailed table designs: Part 6, Q196 (facility/collateral), Q206–Q213 (property, owners, valuation), Q198/Q223–Q224 (workflow), Q199 (audit), Q200–Q201 (permissions and branch scope).

**Key modelling decisions**
- **Facility vs loan account:** the facility is the sanctioned limit and terms. Accounts are drawdowns under it.
- **Collateral is shared** across facilities through an allocation table with **allocated value, charge rank, and the valuation used**.
- **Ownership** is many-to-many with **fractional shares** and effective dates. **Valuations** are append-only with status.
- **Money** is `decimal(18,2)`, rates `decimal(9,6)`. Every aggregate root has a **`rowversion`**.
- **History:** temporal tables on key tables, explicit term versions for approved terms, immutable workflow history.

### 4. Key flows
**Origination → approval → disbursement**
1. Officer creates the application (Draft) and links customers and collateral (existing property found by normalized parcel key, or new). Valuation is requested.
2. Submit: server-side validation (eligibility, **mandatory documents verified**, collateral coverage). The **approval route is generated** from the authority matrix based on total exposure (Part 6, Q197–Q198).
3. Approvers act in sequence (maker-checker, delegation, SLA escalation). Every action goes to workflow history and the audit log.
4. Final approval: facility created with approved terms (a version snapshot), **collateral allocations committed**, a domain event goes to the outbox.
5. Security documentation (lien registration recorded) → disbursement request to core banking via the **outbox + idempotent adapter + status enquiry** (Part 5, Q194).
6. Servicing: schedule generated. Repayments come via core banking integration or counter posting. EOD jobs handle accrual, DPD, and reminders (Part 6, Q225–Q227).

### 5. Cross-cutting concerns
| Concern | Design |
|---|---|
| **Authentication** | SSO via the bank's identity provider (AD/Entra ID, OIDC). MFA for approvers and admins |
| **Authorization** | Permission-based policies + **resource-level checks** (approval limits) + **branch scope** via EF global query filters and SQL Server RLS as defence in depth (Part 6, Q200–Q201) |
| **Audit history** | EF `SaveChanges` interceptor (field-level before/after), workflow history, security event log; append-only, same transaction, tamper-evident (Part 6 Q199; Part 8 Q285) |
| **Consistency** | Local ACID transactions per command; optimistic concurrency on aggregate roots; DB constraints as the final guard; outbox for integrations |
| **Data protection** | TLS, TDE/Always Encrypted for sensitive columns, masked PII in UI and logs, document access via authorized endpoints |
| **Observability** | Structured logging with correlation IDs, OpenTelemetry traces, dashboards (pipeline per stage, SLA breaches, integration failures), alerts |
| **Performance** | Server-side paging, projections, indexes per query pattern, caching of reference data, reporting via read-only replica |
| **Availability/DR** | 2+ app instances, SQL Server Always On availability group, backups with point-in-time restore, tested DR runbooks |
| **Delivery** | CI/CD with approvals, migrations as reviewed scripts, feature flags, blue/green or rolling deployments (Part 8) |

### 6. Follow-up: how do you ensure data consistency when a loan has multiple collateral records?

**Invariants to protect**
1. Total allocated value on **each property** ≤ its eligible value (for example distress value or market value × LTV).
2. Collateral coverage for the **loan/facility** ≥ policy (for example Σ allocated values ≥ 125% of the exposure).
3. Each property's **ownership shares total 100%**, and **all owners have consented**.
4. **No duplicate property** records (the same parcel pledged twice under different IDs).
5. Allocations reference the **valuation used at decision time**. Released collateral is kept for history, never deleted.

**Mechanisms (layered)**
| Layer | Mechanism |
|---|---|
| **Domain model** | `LoanFacility` aggregate owns its `FacilityCollateral` allocations and enforces coverage. `Property` aggregate enforces "allocated ≤ available" and ownership rules. All changes go through domain methods, never direct property setters |
| **Single transaction per command** | Pledging several collaterals to a facility (allocations + coverage check + status change + audit + outbox event) commits in **one `SaveChanges`/transaction**: all collateral records are saved or none (Part 6, Q205) |
| **Concurrency** | `rowversion` on aggregate roots (`LoanFacility`, `Property`); every allocation change **touches the root** so concurrent edits conflict. For automated allocation: `UPDLOCK` on the property row(s) **in a consistent order** (ascending Id) inside a short transaction, then re-check availability (Part 6 Q215; Part 10 Challenge 9) |
| **Database constraints** | PK `(FacilityId, CollateralId)` prevents double-linking, unique normalized parcel key prevents duplicate properties, FKs with `NO ACTION`, `CHECK (AllocatedValue > 0)`, filtered unique index for one current valuation per property |
| **Cross-row invariants** (sums) | Not expressible as simple constraints: enforced in the transaction (lock + check), backed by a **reconciliation query** that alerts on over-pledged properties or under-covered facilities |
| **Valuation changes** | New valuation → recompute coverage for all active allocations of that property → raise a **shortfall task** if below policy (eventual, explicit, audited) |
| **Auditing** | Every allocation, release, and valuation change recorded with before/after values, user, and reason |

```csharp
public void PledgeCollaterals(IReadOnlyList<(Property Property, decimal Amount)> pledges, PolicySettings policy, DateOnly on)
{
    if (Status != FacilityStatus.PendingApproval) throw new DomainException("Collateral can only be changed before approval.");
    foreach (var (property, amount) in pledges.OrderBy(p => p.Property.Id))      // deterministic order (locks/updates)
    {
        property.Allocate(Id, amount, on);                                       // checks the property's available value
        _collaterals.Add(new FacilityCollateral(Id, property.Id, amount, property.CurrentValuation!.Id));
    }
    var coverage = _collaterals.Where(c => c.IsActive).Sum(c => c.AllocatedValue) / SanctionedLimit;
    if (coverage < policy.MinimumCoverageRatio)
        throw new DomainException($"Collateral coverage {coverage:P0} is below the required {policy.MinimumCoverageRatio:P0}.");
    Touch();                                                                     // updates the root → rowversion conflict on concurrent edits
}
```
```sql
-- Safety-net reconciliation (scheduled; alerts operations)
SELECT p.Id AS PropertyId, v.DistressValue, SUM(fc.AllocatedValue) AS Allocated
FROM dbo.Property p
CROSS APPLY (SELECT TOP (1) DistressValue FROM dbo.Valuation
             WHERE PropertyId = p.Id AND Status = 'Approved' ORDER BY ValuationDate DESC, Id DESC) v
JOIN dbo.FacilityCollateral fc ON fc.CollateralId = p.Id AND fc.IsActive = 1
GROUP BY p.Id, v.DistressValue
HAVING SUM(fc.AllocatedValue) > v.DistressValue;
```

### 7. Trade-offs and evolution
- **Modular monolith vs microservices:** the monolith gives simple ACID transactions for collateral and facility consistency. Extract (for example) Notifications or Document generation first if scaling or team autonomy requires it.
- **Custom workflow vs engine:** a custom state machine plus configuration tables is auditable and sufficient. Adopt an engine only if business users must design workflows.
- **RLS:** strong defence in depth, but it adds query overhead and complexity. Test the performance.
- **Future:** a customer self-service portal (a separate, internet-facing API with stricter security), a reporting warehouse, and analytics for credit risk.

---

## Exercise 2: Modernize a Legacy ASP.NET MVC Application

**Context:** a large ASP.NET MVC 5 application using EF6, EDMX, SQL Server, and jQuery.
**Explain:** assessment, technical debt, migration to ASP.NET Core, backward compatibility, testing, and deployment without disrupting users.

### 1. Why and what: agree on goals first
Modernization must have **business goals**, not just "new technology": security support (.NET Framework 4.8 is still supported as part of Windows, but receives no new features), performance, delivery speed, hosting options (Linux/containers/cloud), the ability to hire and retain developers, and integration needs (APIs for mobile and partners). Goals determine priorities and the definition of "done".

### 2. Assess the existing architecture (2–4 weeks, timeboxed)
| Area | What to inventory |
|---|---|
| **Solution structure** | Projects, layers, dependencies (dependency graph), shared libraries, size (LOC per area) |
| **Framework dependencies** | `System.Web` usage (`HttpContext.Current`, `Session`, `HttpModules`/`HttpHandlers`, `Global.asax` events), WebForms pages, WCF services, `System.Web.Optimization` bundles, Web API 2 |
| **Data access** | EDMX models (size, function imports, complex types), raw ADO.NET, stored procedures, lazy loading reliance, transactions (`TransactionScope`), EF6-specific features |
| **Cross-cutting** | Authentication (Forms/OWIN cookie/Windows auth), authorization approach, DI container (Castle Windsor?), logging (log4net/ELMAH), caching (`HttpRuntime.Cache`), configuration (`web.config` transforms, appSettings) |
| **Third-party packages** | .NET Standard/.NET compatibility of each NuGet package; licences; abandoned libraries (reporting tools, PDF/Excel libraries, Crystal Reports) |
| **Front end** | jQuery version and plugins, inline scripts, bundling, Razor helpers, partial views loaded by AJAX |
| **Operations** | Build and deployment process, environments, monitoring, incident history, performance hotspots |
| **Tests** | Existing automated tests (often few); manual test cases |
| **Tooling** | Use the **.NET Upgrade Assistant** and API portability analysis to flag incompatible APIs per project |

Output: an **architecture map**, a **dependency/compatibility matrix**, a **risk register**, and a **prioritized migration roadmap** by business area.

### 3. Identify technical debt (Part 9, Q301)
- **Hotspots:** large, complex, frequently changed files (Git history + complexity metrics), for example a 2,000-line `LoanController`.
- **Business logic location:** in controllers, views, JavaScript, stored procedures, and EDMX partial classes. Duplication of rules.
- **Data issues:** missing constraints, inconsistent statuses, N+1 lazy loading, slow queries (Query Store).
- **Security debt:** outdated jQuery and libraries with CVEs, missing CSRF protection, `Html.Raw`, string-concatenated SQL.
- **Process debt:** manual deployments, no CI, no tests.
- Classify each item by **impact × effort × migration relevance**. Some debt should be fixed **before** migration (it makes migration easier), and some is retired **by** migration.

### 4. Migration strategy: incremental strangler fig, not a big-bang rewrite
**Big-bang rewrites of large business systems are high-risk** (years of frozen features and lost business rules). Microsoft's recommended approach for large apps is an **incremental migration**:

```
                         ┌──────────────────────────────────────────────┐
Users ──► IIS / LB ──►   │ NEW ASP.NET Core app (front door)             │
                         │  • migrated routes handled here               │
                         │  • YARP reverse proxy forwards everything     │──► LEGACY MVC 5 app (unchanged URLs)
                         │    not yet migrated to the legacy app         │
                         │  • System.Web adapters: shared auth/session   │
                         └───────────────┬──────────────────────────────┘
                                         ▼
                                SQL Server (shared database during transition)
```
**Steps**
1. **Prepare in place (still .NET Framework):** move business logic out of controllers into service classes (Part 4, Q135). Introduce interfaces and DI. Remove `HttpContext.Current` from business code. Upgrade jQuery and plugins. Add characterization tests. **Extract shared logic into .NET Standard 2.0 libraries** where possible, so both old and new apps can use them.
2. **Create the ASP.NET Core front-door app** with **YARP** proxying all routes to the legacy app. Users see no change.
3. **Share authentication and session** between apps: the `Microsoft.AspNetCore.SystemWebAdapters` packages support **remote app authentication and session**, or share cookies (for example OWIN cookie authentication with compatible data protection). Users log in once.
4. **Migrate one vertical slice at a time** (for example, Reports → Collateral → Origination): controllers, views or APIs, services, and data access. Route that slice to the new app. Prioritize by business value, risk, and dependency.
5. **Data access:** keep the **same database**. Move to **EF Core** per slice: scaffold entities for the tables involved (no EDMX in EF Core), replace function imports with `FromSql`/`SqlQuery<T>`, and remove the dependency on lazy loading (Part 3, Q100). Because EF6 6.4+ also runs on modern .NET, keeping EF6 temporarily is an option for complex areas (the EDMX designer requires workarounds).
6. **Front end:** keep Razor + jQuery initially (Razor views largely port over, but HTML helpers and bundling change). Introduce React or modern UI **only** where it brings clear value. Avoid changing the backend and the UI paradigm at the same time.
7. **Retire** legacy routes, then the legacy app, once all slices are migrated.

**Key technical replacements**
| MVC 5 / .NET Framework | ASP.NET Core |
|---|---|
| `Global.asax`, HttpModules/Handlers | `Program.cs`, middleware |
| Castle Windsor / Unity | Built-in DI (or keep Autofac/Windsor adapters temporarily) |
| `web.config` appSettings, transforms | `appsettings.json` + environment variables + Key Vault, Options pattern |
| Forms/OWIN auth, `[Authorize(Roles)]` | Cookie/OIDC auth, policy-based authorization |
| `HttpContext.Current`, `Session` | Injected `IHttpContextAccessor` (sparingly), distributed session/cache |
| Bundling (`System.Web.Optimization`) | Build-time bundlers / WebOptimizer, `asp-append-version` |
| ELMAH/log4net | `ILogger` + Serilog/OpenTelemetry |
| Web API 2 + MVC (separate stacks) | Unified MVC/API controllers or Minimal APIs |
| EF6 + EDMX | EF Core (code-based model) or Dapper for complex queries |

### 5. Maintain backward compatibility
- **URLs and routes unchanged** (the proxy routes per path). Bookmarks, integrations, and links keep working.
- **API contracts unchanged:** the same JSON shapes, property casing (Newtonsoft vs System.Text.Json defaults differ: PascalCase vs camelCase, date formats, enum handling). Configure serializers to match, and use contract tests.
- **Shared authentication and session**, so users don't notice which app served the page.
- **Database compatibility:** both apps use the same schema during transition. Schema changes follow **expand/contract** (Part 7, Q264), so the legacy app never breaks.
- **Behavioural parity:** the same validation messages, rounding, time zones, culture formatting (Part 6, Q228). Check differences such as `decimal` serialization and DateTime kind handling.
- **Integrations:** external systems calling legacy endpoints continue through the proxy. Version new APIs (Part 5, Q169).

### 6. Test the migration
| Test type | Purpose |
|---|---|
| **Characterization tests** (before migrating a slice) | Capture current behaviour, including quirks, at the service or API level |
| **Unit tests** on extracted business logic | Protect rules (calculations, eligibility, workflow) |
| **Integration tests** (WebApplicationFactory + real SQL Server) | Verify EF Core queries return the same data as EF6 for the same inputs |
| **Contract / comparison tests** | Call the old and new endpoint with the same request and **diff the responses** (JSON comparison, ignoring known differences) |
| **Parallel run / shadow traffic** for critical read endpoints | Send a copy of production reads to the new implementation and compare results without affecting users |
| **UI regression** (Playwright/Selenium) on key journeys | Login → search loan → approve → document |
| **Performance tests** | The new slice must be at least as fast (watch EF Core query translation differences) |
| **UAT with business users** per slice | Domain validation, especially financial screens |

### 7. Deploy without disrupting users
- **Route-level cutover via the proxy:** switch one route group at a time, **behind a feature flag or proxy configuration**. Rollback means routing back to the legacy implementation (seconds, no redeploy).
- **Canary:** route a subset of users or branches (pilot branches) to the new slice first, monitor errors and performance, then expand.
- **Blue/green deployments** of the new app, and **no schema-breaking changes** (expand/contract).
- **Monitoring:** compare error rates, latency, and business metrics (applications created, approvals) between old and new for each slice. Alert on divergence.
- **Communication and training** for users when the UI changes, plus a support plan during cutover windows (avoid month end).
- **Decommission** legacy code only after a stable period, and keep the rollback path until then.

### 8. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Hidden business rules in legacy code, stored procedures, and JavaScript | Characterization tests, domain expert reviews, comparison testing |
| Third-party libraries without .NET support (reporting) | Replace early, isolate behind an interface, or keep in the legacy app until last |
| Team capacity (features continue during migration) | Fixed migration capacity per sprint; migrate areas that need feature work anyway |
| Two systems to support during transition | Keep the transition as short as practical; shared logging and monitoring across both |
| Performance regressions with EF Core | Query review, `ToQueryString()`, Query Store comparison |

---

## Exercise 3: Design a High-Traffic REST API

**Task:** design an API supporting thousands of concurrent users. **Discuss:** authentication and authorization, database optimization, caching, rate limiting, asynchronous processing, logging and monitoring, horizontal scaling.

### 1. Clarify requirements and estimate load
Example context: a **customer-facing loan API** (mobile app and internet banking) where customers view loans, schedules, and statements, make repayments, and apply for loans.

| Question | Assumption |
|---|---|
| Concurrent users at peak | ~10,000 |
| Request pattern | ~1 request every 5–10 s per active user → **~1,000–2,000 requests/s at peak** (back-of-envelope: 10,000 ÷ 5–10 s) |
| Read/write ratio | ~90% reads (balances, schedules, statements), ~10% writes (repayments, applications) |
| Latency SLO | p95 < 300 ms for reads, < 1 s for writes (excluding external processing) |
| Availability | 99.9%+ (customer-facing) |
| Consistency | Reads can be slightly stale for statements and history; **writes (payments) must be exactly-once** |
| Peaks | Salary days, month end, festival seasons (3–5× normal) |

**Capacity reasoning (illustrative):** if one instance handles about 400–600 requests/s for these mostly I/O-bound requests at the target latency (measure with load tests), peak load needs about 4–6 instances, **plus headroom** (N+2) and autoscaling for spikes.

### 2. Architecture
```
Clients (mobile / web)
   │ HTTPS
   ▼
CDN (static assets)      WAF + DDoS protection
   │                        │
   ▼                        ▼
API Gateway (Azure APIM / Kong / YARP): TLS termination, JWT pre-validation, global rate limits, routing, request size limits
   │
   ▼
Load balancer ──► ASP.NET Core API instances (stateless, N replicas, autoscaled on CPU/RPS/latency)
                     │  in-process L1 cache (HybridCache)        │ publish commands/events (outbox)
                     ▼                                            ▼
               Redis (L2 cache, rate-limit counters, locks)   Message broker (Service Bus / RabbitMQ) ──► Worker services
                     │                                                                                   (payments, statements,
                     ▼                                                                                    notifications, PDF)
SQL Server: primary (writes) + readable secondary replicas (reads/reports) ; Query Store ; partitioned large tables
                     │
Observability: OpenTelemetry → logs, metrics, traces (App Insights / Grafana / ELK); alerts on SLOs
```

### 3. Authentication and authorization
- **OAuth 2.0 / OpenID Connect** via an identity provider. Access tokens are **short-lived JWTs** (5–15 min) with refresh-token rotation (Part 8, Q283). Mobile apps use Authorization Code + PKCE.
- **Stateless validation** at each instance (cached signing keys from JWKS), so no session store is needed and instances scale horizontally.
- **Authorization:** scopes for clients, policies for operations, and **object-level checks** (a customer can only access their own loans: filter by the `sub` claim in every query, which prevents BOLA) (Part 8, Q282).
- **Gateway pre-checks** (token presence and validity, IP reputation) reject bad traffic before it reaches the app.
- Step-up authentication (OTP/MFA) for high-risk actions (repayments above a threshold, changing contact details).

### 4. Database optimization
- **Query design:** projections, no N+1, `AsNoTracking`, compiled queries for hot paths, keyset pagination for statements and history (Part 3, Q127; Part 7, Q236–Q238).
- **Indexing** per access pattern: `(CustomerId, LoanId)`, `(LoanId, DueDate)`, `(LoanId, PaidOn DESC)`. Covering indexes for the top queries. Query Store to find regressions.
- **Read scaling:** route read-only queries to **readable secondaries** (Always On AG; `ApplicationIntent=ReadOnly` in the connection string). Accept replica lag for statements and history, but read **from the primary** right after a customer's own write (read-your-writes).
- **Write path:** short transactions, row-level locking, RCSI to avoid reader/writer blocking, idempotent inserts (unique `TransactionRef`).
- **Data volume:** partition very large tables (repayments, audit logs) by date, archive old data, keep statistics current.
- **Connection management:** connection pooling (sized for instances × concurrency), async I/O everywhere, `DbContext` pooling.
- **CQRS-lite:** a denormalized **read model** for the dashboard ("my loans summary": outstanding, next due date, overdue amount) updated by events or on write, so the hottest endpoint is one indexed lookup instead of several aggregations (Part 4, Q146).

### 5. Caching
| Data | Cache strategy |
|---|---|
| Reference data (products, branches, holidays, rates) | L1 in-memory + L2 Redis (`HybridCache`), TTL 30–60 min, invalidate on change |
| Per-customer summaries | Short TTL (30–60 s), invalidated when the customer makes a payment |
| Statement PDFs/history pages | Cache generated documents in blob storage; HTTP caching with `ETag` / `Cache-Control: private` |
| Public, non-personal endpoints | Output caching / CDN |
| **Never cache authoritatively** | Payment status, available balance used for decisions (always from the source) |
Include **stampede protection** and TTL jitter, and degrade gracefully if Redis fails (Part 7, Q235; Part 10, Challenge 12).

### 6. Rate limiting and abuse protection
- **Layered:** the gateway enforces global per-IP and per-client limits (shared state, so it is accurate across instances). The application enforces per-user and per-endpoint limits for expensive operations (`AddRateLimiter`; Part 5, Q173).
- Stricter limits on **authentication, OTP, and payment endpoints**. A **concurrency limiter** on heavy endpoints (statement PDF generation).
- Return `429` with `Retry-After`. Clients use exponential backoff with jitter.
- Request size limits, timeouts, and bot and anomaly detection at the WAF.

### 7. Asynchronous processing
- Anything slow or dependent on external systems runs **off the request path**: payment posting to core banking, statement and PDF generation, notifications, and analytics events.
- Pattern: API validates → stores intent + **outbox** in one transaction → returns **`202 Accepted`** with a status URL (or `201` with status `Pending`) → workers process via the broker → status updated → push notification (Part 5, Q174 and Q189).
- **Idempotency keys** on all write endpoints (Part 10, Challenge 15), **idempotent consumers**, retries with backoff, and DLQs with alerting (Part 5, Q186–Q188).
- Load levelling: the queue absorbs spikes (salary day), and workers scale independently of the API.

### 8. Logging and monitoring
- **Structured logs** with correlation and trace IDs, user and client ID (no PII or secrets), sampled at high volume (Part 5 Q180; Part 8 Q284).
- **Distributed tracing** (OpenTelemetry) across gateway → API → database → broker → workers.
- **Metrics:** RED (Rate, Errors, Duration: p50/p95/p99 per endpoint), USE for resources (CPU, memory, thread pool queue, GC, DB connections), and business metrics (payments/min, failures by reason).
- **SLO-based alerting:** an error-rate or latency budget burn → page on-call. Dependency health checks (`/health/ready`, `/health/live`) for the load balancer and orchestrator.
- Dashboards per release for quick regression detection. Synthetic monitoring of critical journeys.

### 9. Horizontal scaling
- **Stateless API instances:** no in-memory session. Shared **Data Protection keys** (persisted to blob/Redis, protected with Key Vault) so cookies and antiforgery tokens work on any instance. Distributed cache for shared state. **No sticky sessions** required.
- **Autoscaling** on CPU/RPS/latency (Kubernetes HPA, App Service autoscale), with pre-scaling before known peaks (salary day).
- **Graceful shutdown** (drain connections, finish in-flight requests) and **readiness probes**, so scaling and deployments don't drop requests.
- **Scale the data tier:** read replicas, caching, query optimization, and partitioning. The database is usually the real bottleneck, so the API layer scales easily only if the database is protected.
- **Bulkheads:** separate worker pools and connection limits per dependency, so a slow external API cannot exhaust all threads or connections. Circuit breakers on dependencies.
- **Load and soak testing** (k6/NBomber) at 2–3× expected peak before major releases. Chaos testing of dependency failures.

### 10. Trade-offs to mention
- Read replicas and caching introduce **staleness**. Use them only for data where that is acceptable, and use read-your-writes for a user's own actions.
- Asynchronous writes improve throughput and resilience but require status tracking and a UX for "pending".
- A gateway and broker add infrastructure cost and operational complexity. For smaller loads, a well-optimized monolithic API with caching may be enough. **Scale the design to the measured need.**

---

## Exercise 4: Design a Multi-Step Financial Workflow

**Scenario:** a single request must create a **customer, customer documents, loan, collateral, and loan facility**.
**Question:** *What happens if the first four steps succeed but the final step fails?*
**Discuss:** transactions, idempotency, retries, workflow state, compensation, and recovery.

### 1. The answer depends on where each step's data lives
| Case | What happens on failure of step 5 | Approach |
|---|---|---|
| **A. All steps write to the same SQL Server database** (customer, document *metadata*, loan, collateral, facility) | **Nothing is persisted**: the single transaction rolls back steps 1–4 automatically. The client gets an error and can retry safely | **One ACID transaction** (preferred, simplest) |
| **B. Some steps involve separate systems** (documents uploaded to blob storage; loan or facility created in core banking; customer in a separate CRM/KYC service) | Steps 1–4 may have **committed in their systems**. A database rollback cannot undo them, and the system is **partially complete** | **Saga/workflow** with persisted state, idempotent steps, retries, compensation, and recovery |

**Senior answer:** design so that **as much as possible is inside one local transaction** (case A), and treat only genuinely external steps with saga techniques (case B).

### 2. Case A: single local transaction
```csharp
public async Task<Result<CreateLoanResponse>> CreateAsync(CreateLoanRequest req, string idempotencyKey, CancellationToken ct)
{
    var strategy = db.Database.CreateExecutionStrategy();
    return await strategy.ExecuteAsync(async () =>
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);

        if (await db.Requests.AnyAsync(r => r.IdempotencyKey == idempotencyKey, ct))      // idempotent replay
            return Result.Success(await LoadExistingResponseAsync(idempotencyKey, ct));

        var customer = await customers.FindOrCreateAsync(req.Customer, ct);                // 1 (dedup by citizenship no.)
        customer.AttachDocuments(req.DocumentIds);                                          // 2 (metadata of pre-uploaded files)
        var loan = LoanApplication.Create(customer, req.Loan);                              // 3
        var collateral = await properties.FindOrCreateAsync(req.Collateral, ct);            // 4 (dedup by parcel key)
        var facility = LoanFacility.Create(loan, req.Facility);                             // 5
        facility.PledgeCollaterals([(collateral, req.Collateral.AllocatedValue)], policy, today);

        db.AddRange(loan, facility);
        db.Requests.Add(new ProcessedRequest(idempotencyKey, facility.Id));
        db.OutboxMessages.Add(OutboxMessage.Create(new LoanApplicationCreated(loan.Id)));   // side effects after commit
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);                                                           // all 5 steps or none
        return Result.Success(new CreateLoanResponse(customer.Id, loan.Id, facility.Id));
    });
}
```
- **Validate everything first** (cheap checks before any writes): input, eligibility, coverage. Many "step 5 failures" are validation failures that should be caught up front.
- **Documents:** upload files **before** the transaction to a **staging/quarantine** area. The transaction only links metadata. A cleanup job removes orphaned files whose metadata never committed (Part 6, Q205).
- If step 5 fails (constraint violation, concurrency conflict, deadlock): **rollback** → nothing persisted → error to the client (`409`/`422`/`500`). Transient errors (deadlock, failover) are retried by the execution strategy, re-running the **whole** unit.

### 3. Case B: steps span multiple systems
**Example:** (1) customer created in the bank's **CIF/KYC system**, (2) documents in the **document management system**, (3) loan application in the **LMS**, (4) collateral registered (internally, with a lien request to an external system), (5) **facility/limit created in core banking**. Step 5 fails.

**Design: an orchestrated saga with a persisted workflow state machine** (Part 5, Q191–Q192)
```
POST /loan-onboarding  (Idempotency-Key) ──► create OnboardingWorkflow (state = Started) + outbox command → 202 Accepted + status URL
                                                     │
Orchestrator (worker) drives steps; each step: idempotent call with a stable reference = WorkflowId + StepName
   Started → CustomerCreated → DocumentsStored → LoanCreated → CollateralRegistered → FacilityCreated → Completed
                                                                                         │
                                                         step 5 fails ───────────────────┘
                     transient? → retry with backoff (bounded) ──► success → Completed
                     unknown outcome (timeout)? → status enquiry using the reference before any retry
                     business rejection / retries exhausted? → Compensating:
                         release collateral registration → cancel loan application (status Cancelled, kept for audit)
                         → mark documents as orphaned/archived → customer record kept (valid on its own) or flagged
                     → Failed (with reason) + notify officer / ManualReview queue
```

**Workflow state table**
```sql
CREATE TABLE wf.OnboardingWorkflow
(
    Id              uniqueidentifier NOT NULL PRIMARY KEY,
    IdempotencyKey  varchar(64)      NOT NULL UNIQUE,
    State           varchar(30)      NOT NULL,       -- Started, CustomerCreated, ..., Completed, Compensating, Failed, ManualReview
    CustomerRef     varchar(50) NULL, LoanId int NULL, CollateralId int NULL, FacilityRef varchar(50) NULL,
    Attempts        int              NOT NULL DEFAULT 0,
    NextAttemptAtUtc datetime2(0)    NULL,
    LastError       nvarchar(2000)   NULL,
    RequestJson     nvarchar(max)    NOT NULL,       -- original request (sensitive fields protected)
    UpdatedAtUtc    datetime2(0)     NOT NULL,
    RowVersion      rowversion                        -- prevents two workers advancing the same workflow
);
CREATE TABLE wf.OnboardingStepLog (WorkflowId uniqueidentifier NOT NULL, Step varchar(30) NOT NULL, Outcome varchar(20) NOT NULL,
                                   Detail nvarchar(2000) NULL, AtUtc datetime2(0) NOT NULL);   -- append-only history
```

**Step execution pattern**
```csharp
public async Task AdvanceAsync(OnboardingWorkflow wf, CancellationToken ct)
{
    switch (wf.State)
    {
        case "Started":
            wf.CustomerRef = await cif.CreateOrGetCustomerAsync(wf.Request.Customer, reference: $"{wf.Id}:customer", ct);   // idempotent by reference
            wf.MoveTo("CustomerCreated"); break;
        // ... DocumentsStored, LoanCreated, CollateralRegistered ...
        case "CollateralRegistered":
            var result = await coreBanking.CreateFacilityAsync(wf.ToFacilityRequest(), reference: $"{wf.Id}:facility", ct);
            if (result.IsSuccess) { wf.FacilityRef = result.FacilityRef; wf.MoveTo("FacilityCreated"); }
            else if (result.IsBusinessRejection) wf.MoveTo("Compensating", result.Reason);
            else wf.ScheduleRetry(result.Error);                         // transient: backoff; after max attempts → ManualReview
            break;
        case "Compensating":
            await CompensateAsync(wf, ct);                               // reverse order, each compensation idempotent
            wf.MoveTo("Failed"); break;
    }
    await db.SaveChangesAsync(ct);                                       // persist state after EVERY step (crash-safe)
}
```

### 4. The six required topics
| Topic | Design |
|---|---|
| **Transactions** | One ACID transaction for everything in the local database. **No distributed transactions (2PC)** across systems. Each saga step is a local transaction in its own system, and the workflow state is saved after each step together with outbox messages |
| **Idempotency** | Client-level `Idempotency-Key` on the request (duplicate submissions return the same workflow). **Step-level references** (`WorkflowId:StepName`) passed to every external system, plus natural-key dedup (citizenship number, parcel key), so re-executing a step never creates duplicates (Part 10, Challenge 15) |
| **Retries** | Only for **transient** failures, with exponential backoff and jitter, bounded attempts, and persisted `NextAttemptAtUtc`, so retries survive restarts. **Never blindly retry after a timeout on a financial step**: run a **status enquiry** first (Part 5, Q174 and Q194) |
| **Workflow state** | An explicit state machine persisted in the database. The state is updated in the same transaction as the step's local effects and outbox messages. Concurrency is protected by `rowversion`. The client polls a status endpoint or receives a notification |
| **Compensation** | Semantic undo in **reverse order**: release collateral registration, cancel the loan application (status change, kept for audit), archive documents, and possibly keep the customer (a valid standalone record). Compensations are idempotent and retryable. **Order steps so the irreversible one (the pivot) comes last**: creating the core banking facility should be the final step, after all validations and reservations |
| **Recovery** | Background **recovery job** picks up workflows stuck in intermediate states (no progress for X minutes) and resumes from the persisted state. A **ManualReview** queue with an operations UI (view step log, retry step, trigger compensation, with maker-checker). **Daily reconciliation** between the LMS and core banking or CIF finds anything the workflow missed. Alerts on stuck or failed workflows |

### 5. What the user sees
- **Case A:** an immediate success, or a clear error with nothing persisted ("Collateral coverage is insufficient": fix and resubmit).
- **Case B:** `202 Accepted` → "Loan onboarding in progress" with a tracking reference. On failure, the officer sees which step failed and why, what was rolled back, and the options to fix and retry or to cancel. **Never report success until the final step is confirmed.**

### 6. Trade-offs
- Sagas trade **immediate consistency** for **availability and resilience**. Intermediate states are visible, so the system must model them (statuses like `PendingFacility`) and block conflicting actions (semantic locks).
- Orchestration (a central workflow) is easier to monitor and reason about for financial onboarding than choreography (events between services) (Part 5, Q192).
- If all five steps can be brought **into one system and database**, case A is far simpler. Raise that option with the interviewer, because removing distribution is often the best design decision.

---

## Interview delivery tips
- **Start with questions and assumptions** (scale, consistency, compliance, integrations), then draw the high-level architecture before details.
- **Justify components:** every cache, queue, or service must solve a stated requirement. Saying "a modular monolith is sufficient here because…" shows senior judgement.
- **Lead with integrity in banking designs:** transactions, constraints, idempotency, audit, reconciliation. Then performance and scaling.
- **Address failure explicitly:** what happens when the database, cache, broker, or external system fails, and how the system recovers.
- **Connect to experience:** relate Exercise 1 and Exercise 2 to LOAMS/XmartCredit and your modernization work, but describe only what you actually built or observed. Present the rest as your proposed design.
- Practise drawing these diagrams in about 5 minutes on a whiteboard or paper, and explaining one deep dive per exercise in about 5 minutes.

---

## Exercise coverage checklist

- [x] Exercise 1 – Design a Banking Loan Management System (including the follow-up: data consistency with multiple collateral records)
- [x] Exercise 2 – Modernize a Legacy ASP.NET MVC Application (assessment, technical debt, migration, backward compatibility, testing, deployment)
- [x] Exercise 3 – Design a High-Traffic REST API (authentication/authorization, database optimization, caching, rate limiting, asynchronous processing, logging/monitoring, horizontal scaling)
- [x] Exercise 4 – Design a Multi-Step Financial Workflow (transactions, idempotency, retries, workflow state, compensation, recovery)

**Total: 4 exercises. All listed sub-points and follow-up questions addressed.**
