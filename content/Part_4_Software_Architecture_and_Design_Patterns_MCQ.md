# Part 4 – Software Architecture and Design Patterns: Interview multiple-choice questions

### Q128

**Question:** A code review of the loan module lists four findings. Which one is matched with the SOLID principle it actually violates?

- [ ] `LoanApprovalService` calls `new HttpCreditBureauClient()` inside its method: Interface Segregation
- [x] `FixedDepositAccount.Withdraw` is overridden only to throw an exception: Liskov Substitution
- [ ] A read-only controller depends on a 40-method `ILoanService` with batch methods: Open/Closed
- [ ] `EmiCalculator` has a `switch` that grows with every new interest method: Single Responsibility

**Explanation:** A subtype that throws for a base-type operation breaks callers written against `Account`, which is an LSP violation. The others are mismatched: `new` on an infrastructure class is a DIP issue, the fat interface is ISP, and the growing `switch` is OCP.

### Q129

**Question:** `LoanService.DisburseLoan` changes the loan status, computes the EMI with a hard-coded rate, builds a 150-line PDF and sends mail through SMTP. A colleague says "it does one thing: it disburses a loan". What is the strongest SRP-based counter-argument?

- [x] Credit, finance, operations and IT each request changes to it for different reasons
- [ ] SRP sets a maximum method length, and this method is well beyond that limit
- [ ] SRP requires each class to expose a single public method, and this class has helpers
- [ ] SRP forbids creating objects with `new` inside a class that holds business rules

**Explanation:** SRP means one reason to change, that is, responsibility to one actor. Here several stakeholder groups change the same class, so their edits collide and can break each other. SRP says nothing about method counts or line limits, and avoiding `new` is a DIP concern.

### Q130

**Question:** `CalculateEmi` uses a `switch` on `InterestMethod`, and the business adds a new interest product almost every quarter. Which change applies the Open/Closed Principle?

- [ ] Move the `switch` into a static `EmiHelper` so that the service file itself stops changing
- [ ] Mark `CalculateEmi` as `sealed` so that subclasses cannot alter the tested behaviour
- [x] Add one `IInterestCalculator` class per method and let `EmiService` pick the match
- [ ] Add a `default` branch that falls back to the flat method for any unknown product code

**Explanation:** With one class per method and selection over `IEnumerable<IInterestCalculator>`, a new product means a new class and one registration, with no edits to tested code. Moving the `switch` into a helper only relocates the code that still has to be modified for every product.

### Q131

**Question:** `Account.Withdraw(decimal amount)` accepts any positive amount up to the balance. Which subclass behaviour violates the Liskov Substitution Principle?

- [ ] `SavingsAccount` adds a `CalculateInterest()` method that `Account` does not have
- [ ] `ForeignCurrencyAccount.Withdraw` writes an audit row before it debits the balance
- [x] `KioskAccount.Withdraw` throws unless the amount is a multiple of NPR 500
- [ ] `SalaryAccount` seals its `Withdraw` override so no further subclass can change it

**Explanation:** Requiring a multiple of NPR 500 strengthens the precondition, so code that is valid against `Account` fails when given a `KioskAccount`. Adding members, adding side effects that keep the contract, or sealing an override does not change what callers of `Account` can rely on.

### Q132

**Question:** The team split a 40-method `ILoanService` into `ILoanQueries`, `ILoanApproval`, `ILoanDisbursement` and `ILoanDocuments`. A colleague insists that `LoanService` must now also be split into four classes. Is that required by ISP?

- [ ] Yes, ISP requires one implementation class per interface so that each class stays small
- [ ] Yes, otherwise the DI container cannot resolve one class for several service types
- [ ] No, ISP applies only to public library APIs, not to internal application services
- [x] No, ISP concerns what clients depend on; one cohesive class may implement several roles

**Explanation:** ISP is about the interface each client sees, so the read-only controller now depends only on `ILoanQueries`. One class may still implement all four interfaces if the implementation is cohesive. Whether to split it further is an SRP decision, not an ISP one, and the container can register one class for several interfaces without trouble.

### Q133

**Question:** In a legacy solution, `ILoanRepository` and `SqlLoanRepository` both live in `Bank.DataAccess`. `Bank.Business` references that project, and `LoanApprovalService` receives `ILoanRepository` through constructor injection. Does this design satisfy the Dependency Inversion Principle?

- [x] No, because the data project owns the interface the business layer depends on
- [ ] Yes, because constructor injection through a container is what the principle requires
- [ ] Yes, because the service depends on an interface, so the project reference does not matter
- [ ] No, because DIP forbids an interface that has only one concrete implementation

**Explanation:** DIP is about ownership and direction: the business layer should own `ILoanRepository` and the data project should reference it, so source dependencies point toward business logic. Using DI is a technique and does not by itself invert the dependency, which is the trap in the second option.

### Q134

**Question:** You have time to refactor one area of a legacy loan application this quarter. Which candidate gives the best return?

- [ ] A 3,000-line `LegacyReportHelper` that nobody has modified in the last four years
- [x] A 1,200-line, highly complex `LoanController` that changed in 140 commits last year
- [ ] A 150-line `EmiCalculator` with 95% test coverage that changes almost every week
- [ ] A 40-member interface in a vendor SDK that the payment module calls in two places

**Explanation:** A file that is large, complex and frequently changed (a "hotspot" in `git log` history) costs the team on every change, so refactoring it pays back fastest. A large, ugly file nobody touches is low priority, and a small well-tested file that changes often is not a problem.

### Q135

**Question:** You inherit a 2,000-line MVC 5 `LoanController` mixing EF queries, validation, EMI calculation, Excel export and email. What should come first?

- [ ] Rebuild it in ASP.NET Core with Clean Architecture on a branch and switch over at the end
- [ ] Split it into feature controllers and rename the routes to match the new controller names
- [x] Write characterization tests that pin current behaviour, including odd behaviour, of key actions
- [ ] Fix the suspicious business rules you notice while extracting, inside the same pull requests

**Explanation:** Characterization tests protect existing behaviour so that each small extraction can be verified. A big-bang rewrite carries the most risk, changing URLs breaks existing clients, and mixing behaviour changes into refactoring pull requests makes regressions impossible to trace.

### Q136

**Question:** A team's `ILoanRepository` exposes `IQueryable<Loan> Query()` so that services can "filter however they like". What is the main design problem?

- [ ] `IQueryable<T>` cannot be used with async EF Core methods such as `ToListAsync`
- [ ] `IQueryable<T>` runs the query immediately and loads the whole table into memory
- [ ] `IQueryable<T>` cannot be faked in unit tests because it needs a real database
- [x] Callers build queries, so query logic and EF translation rules leak out

**Explanation:** Returning `IQueryable<T>` pushes query construction, and EF's translation limits, to every caller, so the repository no longer encapsulates data access. `IQueryable<T>` is deferred, works with `ToListAsync`, and can be faked with `AsQueryable()`, so the other options are false.

### Q137

**Question:** Why does the registration below use a lambda for `IUnitOfWork` instead of `AddScoped<IUnitOfWork, LoanDbContext>()`?

```csharp
builder.Services.AddDbContext<LoanDbContext>(o => o.UseSqlServer(cs));
builder.Services.AddScoped<IUnitOfWork>(sp => sp.GetRequiredService<LoanDbContext>());
builder.Services.AddScoped<ILoanRepository, LoanRepository>();
```

- [x] The type mapping creates a second context, so the commit skips the repositories' changes
- [ ] The type mapping does not compile, because a `DbContext` cannot be registered against an interface
- [ ] The type mapping registers the context as a singleton, so it would be shared by every request
- [ ] The lambda delays opening the SQL connection until `SaveChangesAsync` is finally called

**Explanation:** `AddScoped<IUnitOfWork, LoanDbContext>()` is a separate registration, so resolving `IUnitOfWork` creates a new `LoanDbContext` that has tracked nothing. The lambda returns the same scoped instance the repositories use, so one `SaveChangesAsync` commits all their changes. The type mapping compiles and stays scoped; it is simply a different instance.

### Q138

**Question:** During disbursement, `LoanRepository` marks the loan as disbursed and calls `SaveChanges()` on its own `new LoanEntities()` context. `GlEntryRepository` then fails to insert the GL entry in its own context. The loan is now disbursed with no accounting entry. What is the correct fix?

- [ ] Wrap each repository's `SaveChanges()` in `try/catch` and log the failure for manual repair
- [ ] Call the GL repository first so that any failure happens before the loan row is updated
- [x] Make both repositories share one scoped context and commit once through the Unit of Work
- [ ] Register both repositories as singletons so that they share the same tracked entities

**Explanation:** Repositories retrieve and add objects; the Unit of Work commits every change of the business transaction in one `SaveChanges`, so both writes succeed or fail together. Reordering the calls only moves the inconsistency (the GL entry could then exist without the loan update), and singleton contexts would leak data across requests.

### Q139

**Question:** `PaymentGatewayFactory` builds its map with `gateways.ToDictionary(g => g.Channel)` from an injected `IEnumerable<IPaymentGateway>`. By mistake, two registered gateways both report `Channel = PaymentChannel.Wallet`. What happens?

- [ ] The last registration wins, following the usual DI rule for duplicate registrations
- [x] `ToDictionary` throws an `ArgumentException` when the factory instance is constructed
- [ ] The first registration wins, and the second gateway is silently ignored at runtime
- [ ] `Create(PaymentChannel.Wallet)` throws `NotSupportedException` on each call

**Explanation:** `ToDictionary` throws `ArgumentException` on a duplicate key, so building the factory fails, which surfaces the configuration error early. "Last registration wins" applies only when a single service is resolved, not to `IEnumerable<T>`, which returns every registration.

### Q140

**Question:** A loan platform uses `ICoreBankingFactory` with `CreateAccountClient()`, `CreateTransactionPoster()` and `CreateStatementParser()`, implemented by `VendorACoreBankingFactory` and `VendorBCoreBankingFactory`. Which statement about evolving it is correct?

- [ ] Supporting a Vendor C core system means editing both existing factories and the interface
- [ ] Adding `CreateFxRateClient()` is cheap because only the factories that need it implement it
- [ ] Both changes are equally cheap because the composition root chooses the family at startup
- [x] Adding Vendor C is one new class; adding `CreateFxRateClient()` changes every factory

**Explanation:** Abstract Factory makes adding a family easy (a new implementation of the same interface) and adding a product type hard, because the interface and every existing factory must change. That trade-off is the main design cost of the pattern.

### Q141

**Question:** Which statement correctly contrasts the Strategy pattern with Template Method?

- [x] Strategy swaps a whole algorithm by composition; Template Method fixes a skeleton and subclasses override steps
- [ ] Strategy fixes a skeleton and subclasses override steps; Template Method swaps the algorithm by composition
- [ ] Both rely on inheritance; Strategy differs only because a DI container picks the subclass at runtime
- [ ] Template Method is chosen at runtime from configuration; Strategy is fixed when the code is compiled

**Explanation:** A strategy such as `IRepaymentAllocationStrategy` is a separate object the client holds and can replace at runtime, for example from a code stored on the loan product. Template Method uses inheritance: the base class owns the algorithm's order and subclasses fill in steps.

### Q142

**Question:** An `ExchangeRateCache` singleton (thread-safe `Lazy<T>`) also holds a flag so that only one NPR/USD rate refresh runs at a time. The API now runs in four containers. What happens?

- [ ] `Lazy<T>` coordinates across processes, so only one container performs the refresh
- [ ] The first container to start owns the instance, and the other containers reuse it remotely
- [x] Each container has its own instance, so up to four refreshes can run at the same time
- [ ] The other containers throw `InvalidOperationException` because the instance already exists

**Explanation:** A singleton means one instance per process, so four containers have four instances and four independent flags. Cross-instance coordination needs a distributed lock or a single scheduled job; `Lazy<T>` only makes creation thread-safe inside one process.

### Q143

**Question:** The credit bureau client is composed as below. What does the logging decorator record?

```csharp
builder.Services.AddScoped<ICreditBureauClient>(sp =>
    new LoggingCreditBureauClient(
        new CachingCreditBureauClient(
            sp.GetRequiredService<HttpCreditBureauClient>(),
            sp.GetRequiredService<IMemoryCache>()),
        sp.GetRequiredService<ILogger<LoggingCreditBureauClient>>()));
```

- [ ] Only the calls that miss the cache and actually reach the credit bureau over HTTP
- [x] Every call to the client, including cache hits that never reach the credit bureau
- [ ] Nothing for cache hits or misses, because the caching layer returns before logging runs
- [ ] Each call twice, once for the cache lookup and once for the underlying HTTP request

**Explanation:** Logging is the outermost decorator, so it times every call before delegating to the cache. To log only real bureau calls, put the logging decorator inside the caching one. Decorator order changes behaviour, which is a common pitfall.

### Q144

**Question:** A singleton `RateFeed` exposes `public event EventHandler<RateChanged> Changed;`. Each scoped `QuoteService` subscribes with `+=` in its constructor and never unsubscribes. What happens over time?

- [ ] Event handlers hold weak references, so each `QuoteService` is collected after its request
- [ ] The compiler rejects the subscription because a scoped type cannot handle a singleton event
- [ ] Disposing the request scope automatically removes the subscriptions of scoped services
- [x] The singleton's delegate list keeps every `QuoteService` alive, and stale handlers still run

**Explanation:** A C# event holds strong references to subscriber instances, so a long-lived publisher keeps every subscriber reachable: memory grows and handlers on finished requests keep executing. The DI container does not know about event subscriptions, so the subscriber must unsubscribe with `-=` or the design should avoid long-lived events.

### Q145

**Question:** Which statement correctly distinguishes the Mediator pattern, as used with MediatR's `Send`, from the Observer pattern?

- [x] Mediator routes a request to exactly one handler, often with a result; Observer notifies any number of subscribers
- [ ] Mediator notifies every registered handler of a request; Observer delivers each notification to exactly one handler
- [ ] Both deliver to all subscribers; Mediator differs only by adding pipeline behaviours around each handler
- [ ] Mediator requires a message broker between processes; Observer works only inside one process

**Explanation:** `mediator.Send(new ApproveLoanCommand(...))` goes to one handler and typically returns a result, while Observer (events, domain event handlers, pub/sub) broadcasts to zero or more subscribers. MediatR runs in process, and Observer also exists across processes as publish/subscribe messaging.

### Q146

**Question:** The loan module has complex write rules and heavy aging reports. A colleague says "CQRS would mean event sourcing and a separate read database, which is too much for us". What is the accurate response?

- [ ] They are right: without event sourcing there are no events from which to build the read side
- [ ] Partly right: event sourcing is optional, but CQRS always requires a separate read database
- [x] CQRS can start with separate command and query handlers on one database, with lighter reads
- [ ] CQRS needs neither, but commands and queries must then use two different ORMs to stay separate

**Explanation:** At the simplest level, commands use EF aggregates with change tracking, and queries use `AsNoTracking` projections, Dapper or stored procedures on the same database. A separate read store and event sourcing are later, optional steps for a measured need, and they bring eventual consistency.

### Q147

**Question:** "Overdue loan" is defined in a dashboard, the collections queue, an SMS reminder job and a top-up validation rule, and the threshold is changing from 1 to 30 days past due. Which approach fits best?

- [ ] A static `LoanRules.IsOverdue(Loan l)` C# method called inside each EF Core `Where` clause
- [x] An `OverdueLoanSpec` whose expression EF Core translates and which also checks a loaded loan
- [ ] Repository methods such as `GetOverdueLoansByBranchAndProduct` for every filter combination
- [ ] A days-past-due setting in `appsettings.json` read by each copy of the existing `Where` clause

**Explanation:** A specification names the rule once as an `Expression<Func<Loan, bool>>` that EF Core can translate to SQL and that `IsSatisfiedBy` can evaluate in memory. EF Core cannot translate a custom C# method inside a `Where` and throws, and a shared setting still leaves the rule logic copied in four places.

### Q148

**Question:** In a Castle Windsor project, `LoanApprovalService.Approve` calls `IoC.Container.Resolve<INotificationService>()` on its last line, and someone forgot to register `INotificationService`. When does the problem surface?

- [ ] At startup, because the container checks every `Resolve` call when it is built
- [ ] At compile time, because the generic `Resolve<T>` call needs a registered type
- [ ] When `LoanApprovalService` is constructed, because its dependencies are resolved first
- [x] Only when `Approve` runs that line, possibly for the first time in production

**Explanation:** With a service locator the dependency is pulled inside the method body, so neither the constructor nor startup validation knows about it, and the failure appears deep in a code path at runtime. Constructor injection makes the dependency visible and fails when the object is created or during scope validation.

### Q149

**Question:** A team lead asks whether every EF Core project needs a repository layer. Which answer is the most accurate?

- [x] Not always; `DbContext` already acts as a Unit of Work, so add aggregate repositories where they guard invariants
- [ ] Yes; without repositories the Application layer cannot be tested at all, since `DbContext` cannot be replaced
- [ ] Yes; a generic `IRepository<T>` over every table is the safest default because it hides EF from callers
- [ ] No; repositories are never needed, since the EF Core InMemory provider faithfully replaces SQL Server in tests

**Explanation:** `DbContext` is a Unit of Work and `DbSet<T>` is already repository-like, so wrapping them again is often redundant; specific repositories pay off when they enforce aggregate loading or hide complex data access. The InMemory provider is not relational (no SQL translation, transactions or constraints), and generic repositories hide useful EF features.

### Q150

**Question:** When a loan is approved, the customer must get an SMS. The notification must not be lost if the process crashes, must not be sent for an approval that rolls back, and must not slow the approval. Which design meets all three?

- [ ] Call the SMS gateway inside the database transaction, just before `SaveChangesAsync` commits
- [x] Add an outbox row in the approval transaction and send the SMS from a background worker
- [ ] Start a fire-and-forget `Task.Run` that sends the SMS right after `SaveChangesAsync` succeeds
- [ ] Raise an in-process event after commit and let an event handler call the SMS gateway at once

**Explanation:** The outbox row commits atomically with the approval, so a rollback discards it and a crash after commit leaves it pending for the dispatcher, which retries outside the request. Sending inside the transaction can text a customer about a rolled-back approval, and the in-process and `Task.Run` options lose the message if the process dies after commit.

### Q151

**Question:** A single developer maintains a small internal CRUD app for branch holiday calendars. A colleague proposes Clean Architecture with Domain, Application, Infrastructure and Api projects, interfaces and mapping layers. What is the best judgement?

- [ ] Adopt it, because Clean Architecture is the expected standard for any .NET app with a database
- [ ] Adopt it, because the extra layers make queries faster by keeping EF Core away from the UI
- [ ] Adopt it, but keep the EF entities in Domain so that the mapping layers can be removed later
- [x] Probably skip it, because the extra projects and mapping cost more than they protect here

**Explanation:** Clean Architecture protects complex business rules from changing technology; for simple CRUD with few rules, its projects, interfaces and mapping are overhead. Interviewers look for this judgement rather than a reflex to apply the same template everywhere.

### Q152

**Question:** "A loan can be approved only in `UnderReview` status with collateral coverage of at least 125%" and "the current user must have approval authority for this amount". Where should each check live in Clean Architecture?

- [ ] Both in the controller, because it already has access to the authenticated user and the request
- [ ] Both in `Loan.Approve`, which reads the current user and role from `HttpContext.Current`
- [x] The status and coverage rule in `Loan.Approve`; the authority check in the use-case handler
- [ ] The coverage rule as a SQL check constraint in Infrastructure; the authority check in Domain

**Explanation:** Invariants of the loan belong to the Domain entity, while authorization for a use case is an Application concern (the handler gets the current user through an interface). The domain must not touch `HttpContext`, and controllers should only handle HTTP concerns.

### Q153

**Question:** `Loan.ApplyPenalty()` calls `DateTime.Now` and queries `LoanDbContext` for the penalty rate. Which change best keeps the domain independent of infrastructure?

- [ ] Inject `LoanDbContext` into the `Loan` entity and test it with the EF Core InMemory provider
- [x] Pass the current time and penalty rate in as parameters, supplied by the application layer
- [ ] Switch to `DateTime.UtcNow` and move the rate query into a private method on the entity
- [ ] Make `ApplyPenalty` static so that it can run without a loaded `Loan` aggregate instance

**Explanation:** Receiving `nowUtc` and the rate as parameters keeps the rule deterministic and testable, and the application layer loads the rate through an interface such as a repository or `IClock`. Switching to `UtcNow` fixes time zones but not testability, and any `DbContext` call still drags persistence failures into business logic.

### Q154

**Question:** An application-layer handler must send an SMS, so control flows outward to an SMS vendor at runtime. How is this reconciled with the Dependency Rule?

- [x] Application declares an `ISmsSender` port; Infrastructure implements it as an adapter
- [ ] Application references Infrastructure for SMS only, since external services are exempt
- [ ] Infrastructure declares `ISmsSender`, and Application references only that interface assembly
- [ ] Application references the vendor's SDK package directly, since NuGet packages are not layers

**Explanation:** The inner layer owns the interface and the outer layer implements it, so source dependencies point inward while runtime calls go outward. An interface owned by Infrastructure still points Application outward, and framework or vendor types count as outer details too.

### Q155

**Question:** What is the essential difference between a traditional N-tier (BLL to DAL) design and Clean Architecture?

- [ ] Clean Architecture splits code into more projects, while N-tier always keeps exactly three
- [ ] N-tier designs cannot use interfaces, while Clean Architecture is built entirely on them
- [ ] Clean Architecture forbids the API project from referencing the Infrastructure project
- [x] In Clean Architecture the core owns the abstractions, so data access depends on business logic

**Explanation:** In N-tier the BLL depends on the DAL and often on its ORM-generated entities, while Clean Architecture inverts that so Infrastructure implements interfaces owned by the core. The number of projects is not the difference, and the API project does reference Infrastructure as the composition root.

### Q156

**Question:** In a modular monolith, the Servicing module needs a property's latest valuation owned by the Collateral module. Both modules' schemas sit in the same SQL Server database. Which approach respects module boundaries?

- [ ] Map `collateral.Valuations` into Servicing's `DbContext` and join it, as the database is shared
- [x] Call the Collateral module's public contract, such as `ICollateralModule.GetValuationAsync`
- [ ] Make Collateral's internal repository `public` so that Servicing can reuse its query logic
- [ ] Move the valuation tables into `Shared.Kernel` so that both modules can read them directly

**Explanation:** Modules expose a public API or integration events and keep their tables and internals private; reading another module's schema couples the modules exactly as a big ball of mud does. `Shared.Kernel` should stay tiny (types like `Money`), not hold another module's data.

### Q157

**Question:** Origination, Servicing and Collections run as separate containers but share one SQL Server database and its tables, so every schema change forces all three to be released together. What is this?

- [ ] A modular monolith, because the code is already split along business capabilities
- [ ] Proper microservices, because each service runs and scales in its own container
- [x] A distributed monolith: network costs of microservices without independent deployment
- [ ] Microservices with a shared kernel, the recommended way to share reference data

**Explanation:** Shared tables and lock-step releases remove the main benefits of microservices (independent deployment and data ownership) while keeping network latency and partial failures. It is not a modular monolith either, since that is a single deployable unit.

### Q158

**Question:** A lending company has two development teams, domain boundaries that are still shifting, no container orchestration or distributed tracing, and repayments that must update installments, balances and GL postings atomically. Which architecture fits best?

- [x] A modular monolith with a schema per module, extracting a service later only for a measured need
- [ ] Microservices from the start, because extracting services later from any monolith is impractical
- [ ] Microservices with one service per main table, so that each team can deploy its tables separately
- [ ] A monolith without internal modules, because module boundaries only matter for microservices

**Explanation:** Small team count, evolving boundaries, strong consistency needs and limited ops maturity all favour a modular monolith: wrong boundaries are cheap to fix and repayment posting stays a local ACID transaction. Microservices mainly solve organisational scaling and bring sagas and eventual consistency, and modules with clear boundaries are what make later extraction possible.

### Q159

**Question:** A handler saves a loan as `DisbursementPending` and then publishes `DisburseLoanRequested` to a message broker. If the process crashes after the commit but before the publish, the loan stays pending forever. What is the standard fix?

- [ ] Enlist the database and the broker in one MSDTC two-phase commit through `TransactionScope`
- [ ] Publish the message first and save the loan afterwards, so a crash cannot lose the message
- [ ] Retry the publish three times with Polly before the handler returns its HTTP response
- [x] Store the message in an outbox table in the same local transaction and let a relay publish it

**Explanation:** The transactional outbox makes the state change and the message one atomic write; a relay publishes later and consumers must be idempotent because delivery is at least once. Two-phase commit is slow, hurts availability and is poorly supported by brokers, publishing first just reverses the inconsistency, and in-process retries do not survive a crash.

### Q160

**Question:** Which statement about Domain-Driven Design is accurate?

- [ ] DDD mainly means organising a project into `Entities`, `ValueObjects` and `Repositories` folders
- [ ] Tactical patterns alone, without work with domain experts, deliver most of the value of DDD
- [x] Strategic work, such as a ubiquitous language and bounded contexts, often delivers the most value
- [ ] DDD suits simple CRUD screens best, because its building blocks reduce ceremony in small apps

**Explanation:** The strategic side (shared language with experts, explicit boundaries, context maps) is usually where DDD pays off, and it can be used even where full tactical DDD is overkill. Tactical patterns without that work tend to produce a complex but anaemic model, and DDD is not a folder layout.

### Q161

**Question:** To "keep everything consistent", a developer models `Customer` as an aggregate root that contains all of the customer's `Loan` objects, each with all its `Repayment` rows. What is the main problem?

- [x] The aggregate is too large: every repayment loads and locks the whole history, causing contention
- [ ] Nothing: larger aggregates are better, since every rule is then enforced in a single transaction
- [ ] Only load time, which EF Core lazy-loading proxies on `Loans` and `Repayments` would solve
- [ ] `Customer` must be a value object, because a customer is fully described by the loans it holds

**Explanation:** Aggregates should be small consistency boundaries around true invariants; here `Loan` should be its own root that references the customer by `CustomerId`. Lazy loading hides the load cost but keeps the concurrency conflicts, and a customer has identity, so it is an entity, not a value object.

### Q162

**Question:** Origination's "loan" carries applicant documents and a credit score; Servicing's "loan" needs a schedule, accrued interest and an outstanding balance. An architect proposes one shared `Loan` entity holding everything. What does bounded-context thinking suggest?

- [ ] Put one complete `Loan` entity in a shared kernel so that every team uses identical properties
- [x] Give each context its own model; Servicing builds a `LoanAccount` from a `LoanApproved` event
- [ ] Keep one `Loan` table with nullable columns per team, and build a database view for each team
- [ ] Derive `OriginationLoan` and `ServicingLoan` from one common `LoanBase` entity shared by both

**Explanation:** Within a bounded context each term has one precise meaning, and the same word may mean different things in other contexts. Separate models linked by integration events avoid the 150-property "enterprise" entity that every team edits; a shared kernel should stay tiny, such as `Money` or `CustomerId`.

### Q163

**Question:** `CollateralCoveragePolicy`, a domain service, checks that distress values cover the loan by 125%. It needs the latest valuation of each pledged property. Where should those valuations be loaded?

- [ ] Inside the policy, through an injected `IPropertyValuationRepository` that it calls itself
- [ ] Inside the policy, through an injected `LoanDbContext`, so the rule always sees fresh data
- [ ] Nowhere separately: move the whole coverage rule into `SanctionLoanHandler` instead
- [x] In `SanctionLoanHandler`, which loads them and passes them to the policy as arguments

**Explanation:** Application services orchestrate (load data, call domain logic, save), while domain services hold pure business rules over domain objects. A domain service that calls repositories or `DbContext` pulls infrastructure into the domain, and moving the rule into the handler produces an anaemic model with a fat application service.

### Q164

**Question:** Five teams work on one loan platform built as a modular monolith. Servicing developers keep joining Origination tables and calling Origination's internal classes. What is the most proportionate way to enforce boundaries without leaving the monolith?

- [ ] Publish a wiki page of module boundaries and review violations at a quarterly architecture meeting
- [ ] Move all modules onto one shared `DbContext` so that cross-module joins are at least type-checked
- [x] Allow references only to `.Contracts` projects, keep internals `internal`, add architecture tests
- [ ] Turn every module into a separate microservice at once, so the only path between them is the network

**Explanation:** Technical enforcement (contracts-only references, `internal` visibility, a schema and `DbContext` per module, architecture tests and CODEOWNERS) stops erosion at build and review time. A wiki relies on goodwill, a shared `DbContext` removes the boundary entirely, and an immediate split into microservices adds distributed-system cost the stem rules out.

### Q398

**Question:** A product owner says the new repayment API "must be fast, especially at month-end". As the architect, what is the best next step?

- [ ] Split repayments into microservices so each endpoint can scale on its own
- [ ] Put a Redis cache in front of every read endpoint before the first release
- [x] Restate it as "p95 under 300 ms at 200 requests/s" and guard it with a CI load test
- [ ] Mark performance as high priority alongside every other quality attribute

**Explanation:** A characteristic only drives decisions once it is measurable, and a fitness function (a load test in CI) protects it over time. Jumping to microservices or caching chooses a solution before the requirement is known, and calling everything high priority means nothing is.

### Q399

**Question:** A mid-size bank has one team of eight developers, a rich loan domain (interest, repayment allocation), on-premises SQL Server and little DevOps experience. Which starting architecture fits best?

- [x] A modular monolith with clear module boundaries, using events to integrate with notifications and the GL
- [ ] Microservices per entity (Loan, Customer, Collateral) so each can scale independently later
- [ ] Serverless functions for every use case to avoid managing servers on-premises
- [ ] A shared-database service-based design with one service per technical layer

**Explanation:** The style follows the top characteristics and the team's size and maturity; one small team with a rich domain fits a modular monolith with extraction kept as a later, measured option. Microservices solve team-scaling problems and need operational maturity this team lacks, and entity or layer splits produce distributed monoliths.

### Q400

**Question:** A team split a legacy MVC loan app into Origination, Servicing, Collections and Customer services. All four still use the same SQL Server database, Collections reads Servicing's tables directly, and most features need three services released together. What is the most accurate assessment?

- [ ] It is a healthy microservices design because each service has its own process and pipeline
- [x] It is a distributed monolith; move data ownership to each service or merge services that change together
- [ ] It becomes proper microservices once an API gateway routes all traffic to the four services
- [ ] It can be fixed by moving shared domain types into a common NuGet package all services reference

**Explanation:** Lockstep releases and a shared database are the signature of a distributed monolith: the costs of distribution with none of the autonomy. A gateway changes nothing about coupling, and a shared domain package adds another lockstep upgrade.

### Q401

**Question:** In a Hexagonal (Ports and Adapters) loan application, which of these is a **driven (secondary) port**?

- [ ] `IApproveLoan`, the use-case interface that the API controller calls
- [ ] `BureauHttpAdapter`, the class that calls the credit bureau over HTTP
- [ ] `LoansController`, which receives HTTP requests and invokes the core
- [x] `ICreditBureau`, an interface owned by the core and called by it

**Explanation:** A driven port is an interface the core owns and calls to reach the outside world; adapters such as `BureauHttpAdapter` implement it. `IApproveLoan` is a driving port (called from outside), and the controller is a driving adapter.

### Q402

**Question:** A team using Vertical Slice Architecture finds the rule "a loan cannot be approved while its collateral is unvalued" copied into the `ApproveLoan`, `BulkApprove` and `MobileApprove` handlers, and the copies have drifted. What is the best fix?

- [ ] Accept the copies, because vertical slices deliberately allow duplication between features
- [ ] Restructure the whole module into Clean Architecture layers with repositories for every feature
- [x] Move the invariant into `Loan.Approve()` so every slice calls the same domain rule
- [ ] Create a shared base handler class that all approval slices must inherit from

**Explanation:** VSA accepts duplication only until a pattern is clear; a business invariant belongs in the domain model, which slices depend on. Switching the whole module to layers is unnecessary ceremony, and a base handler class couples slices through inheritance instead of the domain.

### Q403

**Question:** What is the defining architectural difference between classic SOA and microservices?

- [x] SOA often puts routing, transformation and logic in a central ESB with a canonical model; microservices keep logic in services and use simple pipes
- [ ] SOA services are always synchronous SOAP calls, whereas microservices must communicate only through asynchronous events
- [ ] Microservices aim for enterprise-wide reuse of shared services, whereas SOA builds one service per application screen
- [ ] SOA services own their data with a database each, whereas microservices are designed to share one enterprise database

**Explanation:** The ESB, with logic and a canonical data model in the bus, is the key difference; microservices follow "smart endpoints, dumb pipes" and each context owns its model. Protocol is not the defining point (microservices also use sync HTTP and gRPC), and the reuse and data statements are reversed.

### Q404

**Question:** Loan disbursement must pledge collateral, then credit the customer's account through core banking, and release the pledge if the credit fails. Operations must be able to ask "where is disbursement 42?". Which design fits best?

- [ ] Choreography, where each service reacts to the previous service's event on its own
- [ ] A distributed two-phase commit spanning the Collateral and core banking databases
- [ ] One `LoanApproved` notification event, with each consumer calling back for details
- [x] An orchestrated saga with persisted state that sends commands and runs compensations

**Explanation:** Multi-step money flows with ordering, timeouts and compensation suit orchestration, which also gives one place to see each instance's state. Choreography suits simple fan-out such as notifications; its flow is implicit and spread across services, and 2PC across services and core banking is not a realistic option.

### Q405

**Question:** In an event-sourced loan account, a `RepaymentPosted` event was stored with NPR 50,000 instead of NPR 5,000. What is the correct way to fix it?

- [ ] Update the stored event's payload to 5,000 and rebuild the projections
- [x] Append a compensating `RepaymentReversed` and then a correct `RepaymentPosted`
- [ ] Delete the wrong event from the stream and replay the remaining history
- [ ] Overwrite the latest snapshot with the corrected outstanding balance

**Explanation:** Stored events are immutable and the stream is the source of truth, so mistakes are corrected with compensating events, which also keeps the audit trail. A snapshot is only a cache; changing it would be overwritten on the next rebuild and would disagree with the stream.

### Q406

**Question:** A loan platform loads report plug-ins from a folder, each through its own `AssemblyLoadContext`. A plug-in type clearly implements `IReportPlugin`, yet `typeof(IReportPlugin).IsAssignableFrom(t)` returns `false`. What is the most likely cause?

- [ ] Plug-in assemblies must be strongly named before .NET can match their interface types
- [ ] .NET 8 requires each plug-in to be loaded into a separate AppDomain for type checks
- [x] Each context loaded its own copy of the contract assembly, so the interface types differ
- [ ] Interfaces discovered by reflection are not visible until registered as keyed services

**Explanation:** A type's identity includes the assembly instance it was loaded from; the shared contract must be loaded once, in the default context, for plug-in and host to agree. AppDomains do not exist for this purpose in modern .NET, and strong naming or DI registration does not affect type identity.

### Q407

**Question:** Which loan-platform workload is the best fit for Azure Functions on the Consumption plan?

- [x] OCR of KYC documents triggered by blob uploads, a few hundred a day arriving in bursts
- [ ] The core repayment-posting API, with steady traffic all day and a strict p99 latency target
- [ ] End-of-day interest accrual for two million loans, run as a single two-hour function call
- [ ] A branch reporting API that opens many SQL Server connections under heavy parallel load

**Explanation:** Serverless suits spiky, short, event-triggered work and scales to zero between bursts. Steady latency-critical APIs suffer cold starts and cost more than a plan, a Consumption function times out after at most 10 minutes, and rapid scale-out can exhaust SQL Server connections.

### Q408

**Question:** A React branch-staff portal calls the loan APIs. The security review forbids any access token that JavaScript can read. Which approach satisfies this?

- [ ] Keep the access token in `sessionStorage` instead of `localStorage`
- [ ] Validate the JWT at the API gateway so the SPA can skip token checks
- [ ] Hold the access token in memory and the refresh token in `localStorage`
- [x] A BFF runs the OAuth flow, keeps tokens server-side and issues an HTTP-only cookie

**Explanation:** The security BFF pattern keeps tokens on the server and gives the browser only an HTTP-only cookie, so no token is exposed to scripts. Storage APIs and in-memory variables are all readable by JavaScript, and gateway validation still needs the SPA to send a token.

### Q409

**Question:** The credit bureau is down. The API gateway, the service mesh and the service's `HttpClient` pipeline are each configured to make up to 3 attempts per request. How many calls can one user request generate against the bureau?

- [ ] 3
- [x] 27
- [ ] 9
- [ ] 81

**Explanation:** Retries multiply across layers: 3 x 3 x 3 = 27 calls, which hammers a dependency that is already failing. Retry at one layer, with backoff and jitter, and let a circuit breaker fail fast while the bureau is unhealthy.

### Q410

**Question:** A bank runs 25 services on Kubernetes and adopts Istio. Which statement about what the mesh gives them is accurate?

- [x] Sidecars add mTLS with rotated certificates without code changes, but apps must still propagate trace headers
- [ ] Mesh retries make `POST /repayments` safe to repeat because the sidecar deduplicates business requests
- [ ] Combining mesh retries with Polly retries reduces total calls, because each layer shares the retry budget
- [ ] Dapr is a network-layer mesh like Istio, so adopting it requires no changes to application code

**Explanation:** A mesh handles mTLS, traffic shifting and per-hop telemetry transparently, yet distributed traces still need the app to forward headers. A mesh knows nothing about business idempotency, retries in the mesh and Polly multiply load, and Dapr is an application-level sidecar the code calls explicitly.

### Q411

**Question:** Posting one repayment must update the installments, the outstanding balance and the GL entry atomically. A team proposes separate Installment, Balance and GL Posting services. What is the best assessment?

- [ ] Fine, as long as a distributed transaction (2PC) spans the three service databases
- [ ] Fine, as long as all three services keep sharing one database and its transactions
- [x] Wrong split: data that must change atomically in a core use case belongs in one service
- [ ] Fine, as long as the calls are synchronous HTTP with retries between the three services

**Explanation:** Transactional boundaries are a key heuristic: if a core use case needs a distributed transaction, the boundary is wrong, and these are entity-style services rather than a capability. Sharing a database or chaining sync calls with retries produces a distributed monolith.

### Q412

**Question:** Which plan best applies the Strangler Fig pattern to a legacy ASP.NET MVC 5 loan system?

- [ ] Freeze new features, rewrite everything in .NET 8, then switch all users over on one weekend
- [ ] Start with core repayment posting, since it is the highest-value and most-used capability
- [ ] Run a new app beside the old one, sync both databases two-way and let each branch choose
- [x] Put a YARP facade in front, migrate collateral valuation first, and roll back by routing

**Explanation:** Strangler Fig routes each migrated slice through a facade to new code, starting with an edge capability with few dependencies, so every step is reversible. A big-bang rewrite loses hidden rules, and starting with heavily shared repayment posting maximizes risk.

### Q413

**Question:** Pods of the loan API are configured with these health endpoints. During a 20-second SQL Server failover, Kubernetes restarts every pod. What is the fix?

```csharp
builder.Services.AddHealthChecks()
    .AddDbContextCheck<LoansDbContext>();

app.MapHealthChecks("/health/live");   // liveness probe
app.MapHealthChecks("/health/ready");  // readiness probe
```

- [ ] Increase `HostOptions.ShutdownTimeout` so pods survive longer database outages
- [x] Tag the database check `ready` and exclude it from the liveness endpoint
- [ ] Remove the database check entirely so neither probe depends on SQL Server
- [ ] Point both probes at the same endpoint so they always agree on pod health

**Explanation:** Liveness should only say "the process works"; with the database in it, a database blip fails every liveness probe and restarts every pod. Readiness is where dependencies belong, so traffic stops but pods stay up; removing the check loses that signal, and the shutdown timeout does not affect probes.

### Q414

**Question:** ADR-0007 (accepted in March) chose to post repayments asynchronously through a queue. In December the team decides to post small branch repayments synchronously. How should this be documented?

- [x] Write a new ADR that supersedes ADR-0007 and mark ADR-0007 as superseded
- [ ] Edit the Decision and Consequences sections of ADR-0007 to match the new design
- [ ] Delete ADR-0007 from the repo so nobody follows the outdated decision
- [ ] Update the level 4 C4 code diagram in the wiki and leave the ADRs as they are

**Explanation:** Accepted ADRs are immutable; a change of decision is a new ADR that supersedes the old one, preserving why the original choice was made. Editing or deleting it loses that history, and diagrams record structure rather than the reasoning behind decisions.

### Q415

**Question:** A bank has a UI team, a backend team and a DBA team, and every feature needs all three. It wants independent Origination, Servicing and Collections modules. Which move is most likely to achieve that?

- [ ] Keep the current teams and split the codebase into three microservices
- [ ] Add a central integration team that owns all calls between the modules
- [x] Form long-lived teams that each own one module end to end, including schema
- [ ] Regroup developers by module while the DBA team keeps all schema changes

**Explanation:** Conway's Law says systems mirror team communication, so the inverse Conway manoeuvre designs teams to match the target boundaries, with full ownership of code and data. Splitting code without changing teams keeps the layered handoffs, and a central DBA or integration team becomes the coupling point and bottleneck.

### Q416

**Question:** A SaaS loan platform serves several microfinance institutions from a shared schema. `Loan` has an EF Core global query filter on `TenantId`. Which of these can return another institution's loans?

- [ ] `db.Loans.Where(l => l.Status == LoanStatus.Active).ToListAsync()`
- [ ] `db.Loans.CountAsync()` on the dashboard, with no tenant condition
- [ ] `db.Loans.Select(l => new LoanDto(l.Id, l.Amount)).ToListAsync()`
- [x] A Dapper query `SELECT * FROM Loans WHERE Status = 'A'` on the same database

**Explanation:** EF global query filters apply to every LINQ query on the entity, including counts and projections, but raw SQL through Dapper never sees them. That is why the answer recommends SQL Server Row-Level Security with `SESSION_CONTEXT` as defence in depth.
