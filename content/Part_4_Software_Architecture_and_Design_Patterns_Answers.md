# Part 4 – Software Architecture and Design Patterns
## Senior .NET Developer Interview Answers

Answers follow questions 128–164 and the architecture styles section (398–416) in the original interview preparation guide. Examples use a loan management / banking domain and compare **legacy ASP.NET MVC 5 + EF6 + Castle Windsor** code with **modern ASP.NET Core + EF Core + built-in DI**. Clean Architecture, CQRS, DDD, modular monoliths, and microservices are listed in the guide as **preparation areas**. Present them as architectural knowledge and design reasoning unless you have used them in production.

### Topics covered
- SOLID principles with C# examples, detecting violations, and refactoring a large controller
- Repository, Unit of Work, Factory, Abstract Factory, Strategy, Singleton, Decorator, Observer, Mediator, and Specification patterns
- CQRS, Dependency Injection vs Service Locator, and whether a repository is needed with EF
- Designing a notification system with patterns
- Clean Architecture, layers, the Dependency Rule, and layered vs Clean
- Modular monoliths, microservices, and cross-service transactions (saga, outbox)
- Domain-Driven Design: entities, value objects, aggregates, bounded contexts, and domain vs application services
- Structuring a large banking application for multiple teams
- Architecture styles and approaches: quality attributes, Hexagonal/Onion, Vertical Slice, SOA, event-driven, Event Sourcing, microkernel, serverless, API gateway/BFF, resilience patterns, service mesh, Strangler Fig, Twelve-Factor, ADRs and C4, Conway's Law, multi-tenancy

---

## 8. SOLID principles

### 128. Explain all five SOLID principles with real-world C# examples.

SOLID is a set of five object-oriented design principles that keep code **easy to change, test, and extend**. They are guidelines that help manage change, not rules to apply mechanically.

| Principle | One-line meaning | Loan-system example |
|---|---|---|
| **S** – Single Responsibility | A class should have one reason to change (one actor or stakeholder) | Separate `EmiCalculator`, `LoanRepository`, and `LoanNotificationService`, instead of one `LoanManager` doing everything |
| **O** – Open/Closed | Open for extension, closed for modification | Add a new interest method by adding a class implementing `IInterestCalculator`, without editing a `switch` |
| **L** – Liskov Substitution | Subtypes must be usable wherever the base type is expected without surprises | A `FixedDepositAccount` must not inherit `Withdraw()` and then throw an exception |
| **I** – Interface Segregation | Clients should not depend on methods they do not use | Split a 40-method `ILoanService` into `ILoanQueryService`, `ILoanApprovalService`, `ILoanReportExporter` |
| **D** – Dependency Inversion | High-level policy depends on abstractions, not on low-level details | `LoanApprovalService` depends on `ICreditBureauClient`; the HTTP implementation lives in Infrastructure |

**A compact example touching all five:**

```csharp
// I + D: small abstractions owned by the business layer
public interface IInterestCalculator
{
    InterestMethod Method { get; }
    decimal CalculateEmi(decimal principal, decimal annualRatePercent, int months);
}

// O + L: new methods are new classes; each honours the same contract (returns a valid EMI, no exceptions for valid input)
public sealed class FlatInterestCalculator : IInterestCalculator
{
    public InterestMethod Method => InterestMethod.Flat;
    public decimal CalculateEmi(decimal p, decimal rate, int months)
    {
        decimal totalInterest = p * rate / 100m * months / 12m;
        return Math.Round((p + totalInterest) / months, 2, MidpointRounding.AwayFromZero);
    }
}

// S: this class only chooses a calculator and produces an EMI; persistence and notifications live elsewhere
public sealed class EmiService(IEnumerable<IInterestCalculator> calculators)
{
    public decimal GetEmi(LoanProduct product, decimal principal, int months) =>
        calculators.Single(c => c.Method == product.InterestMethod)
                   .CalculateEmi(principal, product.AnnualRatePercent, months);
}
```

Questions 129–133 explain each principle in detail.

**Important interview points**
- SOLID principles reinforce one another. DIP and ISP make OCP practical, and SRP makes classes small enough to substitute safely (LSP).
- **Over-applying SOLID** (an interface for every class, ten one-line classes for a simple CRUD screen) also hurts maintainability. Apply the principles where change is likely or where testing demands it.

---

### 129. What is the Single Responsibility Principle?

**"A class should have only one reason to change."** Robert C. Martin later refined this as: a module should be responsible to **one actor**, meaning one group of stakeholders who request changes. It does not mean "a class should do only one thing" or "have only one method".

**Violation (very common in legacy MVC services):**

```csharp
public class LoanService
{
    public void DisburseLoan(int loanId)
    {
        using var db = new LoanEntities();                                 // data access
        var loan = db.LoanEntries.Find(loanId);
        if (loan.Status != "Approved") throw new Exception("Not approved"); // business rule
        loan.Status = "Disbursed";
        var emi = loan.Principal * 0.012m;                                  // calculation (hard-coded)
        db.SaveChanges();
        var pdf = new PdfDocument(); /* ... 150 lines of layout ... */      // document generation
        new SmtpClient("mail.bank.local").Send(/* ... */);                  // notification
        File.AppendAllText(@"C:\logs\loan.txt", $"Disbursed {loanId}");     // logging
    }
}
```

Different actors change this class for different reasons: credit policy (rules), finance (EMI formula), operations (PDF format), IT (SMTP server, logging). Every change risks breaking unrelated behaviour, and the class cannot be unit tested without a database and a mail server.

**Refactored:**

```csharp
public sealed class DisburseLoanHandler(
    ILoanRepository loans, IEmiService emi, IDisbursementAdviceGenerator advice,
    INotificationPublisher notifications, IUnitOfWork uow, ILogger<DisburseLoanHandler> log)
{
    public async Task HandleAsync(int loanId, CancellationToken ct)
    {
        var loan = await loans.GetAsync(loanId, ct) ?? throw new LoanNotFoundException(loanId);
        loan.Disburse(emi.Calculate(loan));               // business rule lives in the Loan entity
        await uow.SaveChangesAsync(ct);
        await advice.GenerateAsync(loan, ct);
        await notifications.PublishAsync(new LoanDisbursed(loan.Id), ct);
        log.LogInformation("Loan {LoanId} disbursed", loan.Id);
    }
}
```

The handler now only **orchestrates** the use case. Each collaborator has a single reason to change.

**How to spot SRP violations**
- Class names like `Manager`, `Helper`, `Utility`, or `Processor` with thousands of lines.
- Many unrelated `using` statements (Data, Mail, IO, PDF) in one file.
- Many constructor dependencies (more than about 5–7) usually means too many responsibilities.
- Merge conflicts because many developers edit the same file for unrelated features.

---

### 130. What is the Open/Closed Principle?

**"Software entities should be open for extension but closed for modification."** You should be able to add new behaviour by **adding new code** (a new class, a new registration), not by editing existing, tested code.

**Violation: a growing `switch` on type**

```csharp
public decimal CalculateEmi(Loan loan) => loan.InterestMethod switch
{
    "FLAT"     => /* ... */,
    "REDUCING" => /* ... */,
    "BALLOON"  => /* ... */,          // every new product edits this method and its tests
    _ => throw new NotSupportedException()
};
```

**OCP-compliant: polymorphism + DI**

```csharp
public sealed class ReducingBalanceCalculator : IInterestCalculator
{
    public InterestMethod Method => InterestMethod.ReducingBalance;

    public decimal CalculateEmi(decimal p, decimal annualRatePercent, int n)
    {
        decimal r = annualRatePercent / 12m / 100m;                // monthly rate
        if (r == 0) return Math.Round(p / n, 2);
        decimal factor = 1m;
        for (int i = 0; i < n; i++) factor *= 1 + r;              // (1 + r)^n in decimal, avoids double rounding
        return Math.Round(p * r * factor / (factor - 1), 2, MidpointRounding.AwayFromZero);
    }
}

// Registration: adding a new method = new class + one line here, no edits to EmiService
builder.Services.AddSingleton<IInterestCalculator, FlatInterestCalculator>();
builder.Services.AddSingleton<IInterestCalculator, ReducingBalanceCalculator>();
builder.Services.AddSingleton<IInterestCalculator, BalloonPaymentCalculator>();
```

`EmiService` from Q128 receives `IEnumerable<IInterestCalculator>` and never changes when new products are added.

**Other OCP mechanisms in .NET:** ASP.NET Core middleware and filters, `IValidator<T>` registrations, EF Core interceptors, Decorator (Q143), and configuration-driven rules (product parameters stored in tables rather than code).

**Trade-off:** you cannot make code closed against **every** possible change. Apply OCP at points of **known variation** (interest methods, fee rules, report formats, payment channels). A two-case `switch` that has not changed in five years does not need a strategy hierarchy.

---

### 131. What is the Liskov Substitution Principle?

**"Objects of a subtype must be substitutable for objects of the base type without altering the correctness of the program."** A subclass must honour the **behavioural contract** of the base type, not just its method signatures.

**Rules of the contract**
- **Preconditions cannot be strengthened** in a subtype. Do not require more than the base type does.
- **Postconditions cannot be weakened.** Do not guarantee less.
- **Invariants must be preserved.**
- **No new unexpected exceptions.** Do not throw `NotSupportedException` or `NotImplementedException` for base-type operations.

**Violation:**

```csharp
public class Account
{
    public decimal Balance { get; protected set; }
    public virtual void Withdraw(decimal amount) { /* validates and debits */ }
}

public class FixedDepositAccount : Account
{
    public override void Withdraw(decimal amount) =>
        throw new InvalidOperationException("Withdrawal not allowed before maturity");   // LSP violation
}

// Client code written against Account breaks when given a FixedDepositAccount
foreach (var acc in customer.Accounts) acc.Withdraw(serviceCharge);
```

**Fix: model capabilities explicitly**

```csharp
public abstract class Account { public decimal Balance { get; protected set; } }
public interface IWithdrawable { void Withdraw(decimal amount); }

public sealed class SavingsAccount : Account, IWithdrawable { public void Withdraw(decimal amount) { /* ... */ } }
public sealed class FixedDepositAccount : Account { public void PrematureClose(DateOnly date) { /* penalty rules */ } }

foreach (var acc in customer.Accounts.OfType<IWithdrawable>()) acc.Withdraw(serviceCharge);
```

**Other common LSP violations in .NET code**
- A `ReadOnlyLoanRepository : ILoanRepository` whose `Add` throws. Split the interface instead (ISP).
- An override that silently does nothing, such as `Save() { }` in a "demo" subclass.
- In .NET itself, `ReadOnlyCollection<T>` implements `IList<T>` and throws on `Add`. This is a well-known compromise. Mention it to show you understand the principle and its practical limits.

**Interview tip:** the classic Rectangle/Square example shows the idea. A banking example like the one above shows you can apply it.

---

### 132. What is the Interface Segregation Principle?

**"Clients should not be forced to depend on methods they do not use."** Prefer several small, role-specific interfaces over one "fat" interface.

**Violation: a fat interface from a legacy project**

```csharp
public interface ILoanService
{
    LoanDto Get(int id);
    IList<LoanDto> Search(LoanSearchCriteria c);
    void Create(LoanDto dto);
    void Approve(int id, string user);
    void Reject(int id, string reason);
    void Disburse(int id);
    byte[] ExportToExcel(LoanSearchCriteria c);
    byte[] GenerateSanctionLetter(int id);
    void RecalculateAllSchedules();     // nightly batch only
    // ... 30 more
}
```

Problems:
- The `LoanInquiryController` (read-only) depends on approval and batch methods it never calls.
- Every implementation or **test mock** must provide all 40 members.
- Any change to the interface forces recompiling and retesting all consumers.

**Segregated:**

```csharp
public interface ILoanQueries      { Task<LoanDto?> GetAsync(int id); Task<PagedResult<LoanListItem>> SearchAsync(LoanSearchCriteria c); }
public interface ILoanApproval     { Task ApproveAsync(int id, string user); Task RejectAsync(int id, string reason); }
public interface ILoanDisbursement { Task DisburseAsync(int id); }
public interface ILoanDocuments    { Task<byte[]> GenerateSanctionLetterAsync(int id); }
public interface IScheduleBatch    { Task RecalculateAllSchedulesAsync(CancellationToken ct); }
```

One class can still implement several of these interfaces if the implementation is cohesive. ISP is about what **clients** see.

**Related point:** ISP also applies to **repositories**. A read model or reporting component should depend on a query interface, not on a repository with `Add`/`Delete`.

---

### 133. What is the Dependency Inversion Principle?

**Two parts:**
1. High-level modules (business policy) should not depend on low-level modules (database, HTTP, SMTP). **Both should depend on abstractions.**
2. Abstractions should not depend on details. **Details depend on abstractions.**

The key word is **inversion**: the business layer **owns** the interface, and the infrastructure layer implements it. Source-code dependencies then point toward the business logic.

```csharp
// Application/Domain project: owns the abstraction, expressed in business terms
public interface ICreditBureauClient
{
    Task<CreditScore> GetScoreAsync(string nationalId, CancellationToken ct);
}

public sealed class LoanApprovalService(ICreditBureauClient bureau, ILoanRepository loans)
{
    public async Task<ApprovalDecision> EvaluateAsync(int applicationId, CancellationToken ct)
    {
        var app = await loans.GetApplicationAsync(applicationId, ct);
        var score = await bureau.GetScoreAsync(app.NationalId, ct);
        return score.Value >= 650 ? ApprovalDecision.Approve() : ApprovalDecision.Refer("Low score");
    }
}

// Infrastructure project: references Application and implements the detail
public sealed class HttpCreditBureauClient(HttpClient http) : ICreditBureauClient
{
    public async Task<CreditScore> GetScoreAsync(string nationalId, CancellationToken ct)
    {
        var dto = await http.GetFromJsonAsync<BureauResponse>($"scores/{nationalId}", ct);
        return new CreditScore(dto!.Score);
    }
}

// Composition root (Program.cs)
builder.Services.AddHttpClient<ICreditBureauClient, HttpCreditBureauClient>(c => c.BaseAddress = new(bureauUrl));
```

**DIP vs DI vs IoC (frequently confused)**
| Term | What it is |
|---|---|
| **Dependency Inversion Principle** | A *design principle* about the direction of dependencies and ownership of abstractions |
| **Dependency Injection** | A *technique*: supply dependencies from outside (constructor injection) |
| **Inversion of Control container** | A *tool* (ASP.NET Core DI, Castle Windsor, Autofac) that automates DI |

You can use DI and still violate DIP. For example, injecting a concrete `SqlLoanRepository` from a data project into business logic, or defining `ILoanRepository` in the data project, still points the dependency the wrong way.

**Benefits:** business rules are unit testable with fakes, vendors can be swapped (a new credit bureau or SMS gateway), and teams can work in parallel against agreed interfaces.

---

### 134. How do you identify a violation of SOLID principles in an existing application?

Combine **code smells**, **tooling**, and **change history**.

**Code smells mapped to principles**
| Smell | Likely violation |
|---|---|
| Classes/controllers with 1,000+ lines, names like `Manager`, `Helper`, `Common` | SRP |
| Constructors with 8+ dependencies | SRP |
| `switch`/`if-else` chains on type or product code repeated in several places | OCP |
| `throw new NotImplementedException()` / `NotSupportedException()` in overrides or interface implementations | LSP, ISP |
| Type checks such as `if (account is FixedDepositAccount)` in client code | LSP |
| Interfaces with dozens of members; mocks that stub mostly unused methods | ISP |
| `new SqlConnection`, `new SmtpClient`, `DateTime.Now`, `HttpContext.Current`, static helpers inside business logic | DIP |
| Business project referencing `System.Data.SqlClient`, `System.Web`, or EF directly | DIP |

**Tooling**
- Visual Studio **Code Metrics** (maintainability index, cyclomatic complexity, class coupling), **SonarQube/SonarCloud** (cognitive complexity, code smells), NDepend.
- Dependency graphs: Visual Studio dependency diagrams, or architecture tests (NetArchTest, ArchUnitNET) that fail the build on forbidden references.

**Change history (often the most useful signal)**
```bash
# Files changed most often in the last year: "hotspots"
git log --since="1 year ago" --name-only --pretty=format: | sort | uniq -c | sort -rn | head -20
```
A file that is large, complex, **and** changed frequently is the best refactoring candidate. A large, ugly file nobody touches is low priority.

**Testing pain:** if writing a unit test for a business rule requires a database, configuration file, or web server, dependencies are not inverted.

**Senior perspective:** report violations in terms of **business impact** (a slow feature, regression risk, onboarding time), prioritize hotspots, and refactor incrementally with tests. Do not propose a big rewrite.

---

### 135. How would you refactor a large controller containing 2,000 lines of code?

This is a common legacy MVC 5 scenario, such as a `LoanController` containing data access, validation, calculations, Excel export, and email. The approach should be **safe and incremental**, not a rewrite.

**Step 1: Protect behaviour first**
- Write **characterization tests** that capture current behaviour (even odd behaviour) for critical actions, at least at the service level or through integration tests.
- Use the application in a test environment and record the important flows (create, approve, and disburse a loan).

**Step 2: Understand and group responsibilities**
- List the actions and the private methods each one uses. Group them by feature (Application, Approval, Disbursement, Documents, Reports) and by concern (data access, validation, mapping, calculation, external calls).

**Step 3: Extract in small, reviewable steps**
1. **Data access** → repositories or query services (or a direct `DbContext` in handlers).
2. **Business rules** → application services, use-case handlers, or domain methods.
3. **Validation** → view-model attributes / FluentValidation validators.
4. **Mapping** → dedicated mapping methods or a mapper.
5. **Cross-cutting concerns** (logging, auditing, exception handling, authorization checks repeated in each action) → **filters** (MVC 5) or **filters/middleware** (ASP.NET Core).
6. **Split the controller** by feature: `LoanApplicationController`, `LoanApprovalController`, `LoanDocumentsController`. Use attribute routing or route constraints to keep existing URLs unchanged.

**Before:**
```csharp
public ActionResult Approve(int id)
{
    using (var db = new LoanEntities())
    {
        var loan = db.LoanEntries.Find(id);
        if (loan == null) return HttpNotFound();
        if (loan.Status != "Pending") { TempData["Error"] = "Invalid status"; return RedirectToAction("Details", new { id }); }
        if (!User.IsInRole("CreditManager") && loan.Amount > 500000) { /* ... */ }
        loan.Status = "Approved"; loan.ApprovedBy = User.Identity.Name; loan.ApprovedOn = DateTime.Now;
        db.AuditLogs.Add(new AuditLog { /* ... */ });
        db.SaveChanges();
        // ... 80 more lines: email, SMS, schedule generation
    }
    return RedirectToAction("Details", new { id });
}
```

**After:**
```csharp
public class LoanApprovalController : Controller
{
    private readonly ILoanApprovalService _approval;
    public LoanApprovalController(ILoanApprovalService approval) => _approval = approval;   // registered in Castle Windsor / built-in DI

    [HttpPost, ValidateAntiForgeryToken]
    public async Task<ActionResult> Approve(int id)
    {
        var result = await _approval.ApproveAsync(id, User.Identity.Name);
        if (!result.Succeeded) TempData["Error"] = result.Error;
        return RedirectToAction("Details", "Loan", new { id });
    }
}
```

The controller now handles only HTTP concerns: binding, calling the use case, and choosing the response.

**Step 4: Deliver safely**
- Use one refactoring per pull request, with no functional changes mixed in. Run regression tests and deploy normally.
- Measure progress (controller line count, test coverage of the new services) and keep going opportunistically: the "boy scout rule".
- Extracted services also become the **migration seam** for a later ASP.NET Core move (Part 2, Q84), because business logic no longer depends on `System.Web`.

**Interview tip:** emphasize **risk management** (tests, small steps, no behaviour change, code review) as much as the target design.

---

## 9. Design patterns

### 136. Explain Repository Pattern.

A repository **mediates between the domain and data mapping layers**, acting like an **in-memory collection of domain objects**. Callers ask for aggregates ("get loan 42", "add this loan") without knowing about SQL, EF, or stored procedures.

```csharp
// Application/Domain layer
public interface ILoanRepository
{
    Task<Loan?> GetAsync(int id, CancellationToken ct);
    Task<Loan?> GetByLoanNumberAsync(string loanNumber, CancellationToken ct);
    Task<bool> HasActiveLoanOnPropertyAsync(int propertyId, CancellationToken ct);
    void Add(Loan loan);
}

// Infrastructure layer (EF Core)
public sealed class LoanRepository(LoanDbContext db) : ILoanRepository
{
    public Task<Loan?> GetAsync(int id, CancellationToken ct) =>
        db.Loans.Include(l => l.Installments).SingleOrDefaultAsync(l => l.Id == id, ct);

    public Task<Loan?> GetByLoanNumberAsync(string no, CancellationToken ct) =>
        db.Loans.SingleOrDefaultAsync(l => l.LoanNumber == no, ct);

    public Task<bool> HasActiveLoanOnPropertyAsync(int propertyId, CancellationToken ct) =>
        db.LoanCollaterals.AnyAsync(c => c.PropertyId == propertyId && c.IsActive, ct);

    public void Add(Loan loan) => db.Loans.Add(loan);
}
```

**Benefits**
- Centralizes data-access logic and **aggregate loading rules** (always load installments with a loan).
- Business code is unit testable with a fake repository.
- Isolates persistence technology. This mattered more in the EF4/EF6 era, when mocking `ObjectContext` was hard.

**Common anti-patterns**
- **Generic repository over EF** (`IRepository<T>` with `GetAll()`, `Find(Expression)`, `Update(T)` for every table). It duplicates `DbSet<T>`, encourages loading entire tables, and hides EF capabilities such as projection, `Include`, and `AsNoTracking`.
- **Returning `IQueryable<T>`** from the repository leaks query construction (and EF translation rules) to callers. The abstraction stops abstracting.
- **`SaveChanges` inside each repository method**, which breaks atomicity across repositories. Commit in the Unit of Work instead (Q137).
- One repository per table instead of **one per aggregate root**.

---

### 137. What is Unit of Work?

Unit of Work **tracks all changes made during a business transaction and commits them together as one atomic operation** (or rolls them all back). It coordinates writes across multiple repositories.

**EF's `DbContext` already is a Unit of Work**: it tracks changes and `SaveChanges()` commits them in one transaction. A custom UoW interface is a thin wrapper that keeps the Application layer independent of EF:

```csharp
public interface IUnitOfWork
{
    Task<int> SaveChangesAsync(CancellationToken ct = default);
}

public sealed class LoanDbContext : DbContext, IUnitOfWork { /* DbSets... SaveChangesAsync is inherited */ }

// Registration: the same scoped DbContext instance serves repositories and the UoW
builder.Services.AddDbContext<LoanDbContext>(o => o.UseSqlServer(cs));
builder.Services.AddScoped<IUnitOfWork>(sp => sp.GetRequiredService<LoanDbContext>());
builder.Services.AddScoped<ILoanRepository, LoanRepository>();
builder.Services.AddScoped<IRepaymentRepository, RepaymentRepository>();
```

```csharp
public async Task PostRepaymentAsync(PostRepaymentCommand cmd, CancellationToken ct)
{
    var loan = await _loans.GetAsync(cmd.LoanId, ct) ?? throw new LoanNotFoundException(cmd.LoanId);
    var repayment = loan.ApplyRepayment(cmd.Amount, cmd.PaidOn);    // updates installments and balance
    _repayments.Add(repayment);
    await _uow.SaveChangesAsync(ct);                                 // single atomic commit
}
```

**Legacy EF6 style (common in older MVC projects):**
```csharp
public class UnitOfWork : IDisposable
{
    private readonly LoanEntities _context = new LoanEntities();
    private LoanRepository _loans;
    public LoanRepository Loans => _loans ??= new LoanRepository(_context);
    public void Save() => _context.SaveChanges();
    public void Dispose() => _context.Dispose();
}
```
This works, but it hard-codes construction (DIP violation) and often lists every repository. Prefer DI with a per-request context (Castle Windsor `LifestylePerWebRequest`).

**Key point:** the scope of the Unit of Work should equal the **business transaction / use case**, usually one HTTP request or one message being handled.

---

### 138. What is the difference between Repository and Unit of Work?

| | Repository | Unit of Work |
|---|---|---|
| Responsibility | **Retrieve and add/remove** objects of one aggregate type | **Track changes and commit** them atomically |
| Scope | One aggregate root type (`ILoanRepository`) | All repositories in one business transaction |
| Typical methods | `GetAsync`, `Find...`, `Add`, `Remove` | `SaveChangesAsync`, `BeginTransaction`, `Commit`, `Rollback` |
| EF equivalent | `DbSet<T>` (+ query logic) | `DbContext` / `SaveChanges()` |
| Without it | Query logic scattered across services | Each repository saves separately, so a partial failure leaves inconsistent data |

**How they work together:** repositories share the **same `DbContext` instance** (same scope), so changes made through several repositories are committed by one `SaveChanges` in the Unit of Work.

**Typical bug in legacy code:** each repository creates its own `new LoanEntities()` context and calls `SaveChanges()`. When disbursement updates the loan (repository A) and then fails inserting the GL entry (repository B), the loan is marked disbursed with no accounting entry. A shared context with a single commit prevents this.

---

### 139. Explain Factory Pattern with an example.

A factory **encapsulates object creation**. Callers ask for an object by intent or parameter, and the factory decides which concrete type to create and how to build it. This removes `new ConcreteType()` and selection logic from business code.

**Variants**
- **Simple factory**: one method/class with selection logic (not a GoF pattern, but very common).
- **Factory Method** (GoF): a base class defines `CreateX()` and subclasses decide which concrete product to create.
- **Abstract Factory** (GoF): creates **families** of related objects (Q140).

**Example: choose a payment gateway for loan repayments (DI-friendly factory)**

```csharp
public interface IPaymentGateway
{
    PaymentChannel Channel { get; }
    Task<PaymentResult> ChargeAsync(PaymentRequest request, CancellationToken ct);
}

public interface IPaymentGatewayFactory { IPaymentGateway Create(PaymentChannel channel); }

public sealed class PaymentGatewayFactory(IEnumerable<IPaymentGateway> gateways) : IPaymentGatewayFactory
{
    private readonly Dictionary<PaymentChannel, IPaymentGateway> _map = gateways.ToDictionary(g => g.Channel);

    public IPaymentGateway Create(PaymentChannel channel) =>
        _map.TryGetValue(channel, out var g) ? g : throw new NotSupportedException($"Channel {channel} not configured");
}

// Usage
var gateway = _gatewayFactory.Create(request.Channel);
var result = await gateway.ChargeAsync(request, ct);
```

**.NET 8+ keyed services** offer a built-in alternative for simple cases:
```csharp
builder.Services.AddKeyedScoped<IPaymentGateway, WalletGateway>(PaymentChannel.Wallet);
builder.Services.AddKeyedScoped<IPaymentGateway, CardGateway>(PaymentChannel.Card);

var gateway = serviceProvider.GetRequiredKeyedService<IPaymentGateway>(request.Channel);
// or constructor parameter: [FromKeyedServices(PaymentChannel.Card)] IPaymentGateway cardGateway
```

**Other factories you already use:** `IHttpClientFactory`, `ILoggerFactory`, `IDbContextFactory<T>`, `Task.Factory`.

**When to use:** creation involves selection logic, configuration, or complex setup, or the concrete type depends on runtime data. Do not introduce a factory when `new` or simple DI registration is enough.

---

### 140. What is Abstract Factory?

Abstract Factory provides an interface for creating **families of related objects** without specifying their concrete classes. It guarantees that objects which must work together are created **consistently** from the same family.

**Factory Method vs Abstract Factory:** a factory method creates **one** product. An abstract factory creates **several related** products.

**Banking example: integration with different core banking systems.** A loan platform deployed at different banks must talk to whichever core banking system (CBS) each bank uses. Each CBS needs a matching **account client, transaction poster, and statement parser**. Mixing vendor A's poster with vendor B's parser would be a bug.

```csharp
public interface ICoreBankingFactory
{
    IAccountClient CreateAccountClient();
    ITransactionPoster CreateTransactionPoster();
    IStatementParser CreateStatementParser();
}

public sealed class VendorACoreBankingFactory(IHttpClientFactory http, IOptions<VendorAOptions> opt) : ICoreBankingFactory
{
    public IAccountClient CreateAccountClient()         => new VendorAAccountClient(http.CreateClient("VendorA"), opt.Value);
    public ITransactionPoster CreateTransactionPoster() => new VendorATransactionPoster(http.CreateClient("VendorA"), opt.Value);
    public IStatementParser CreateStatementParser()     => new VendorAIsoStatementParser();
}

public sealed class VendorBCoreBankingFactory : ICoreBankingFactory { /* SOAP-based family */ }

// Composition root picks the family once, from configuration
builder.Services.AddSingleton<ICoreBankingFactory>(sp =>
    builder.Configuration["CoreBanking:Vendor"] switch
    {
        "VendorA" => ActivatorUtilities.CreateInstance<VendorACoreBankingFactory>(sp),
        "VendorB" => ActivatorUtilities.CreateInstance<VendorBCoreBankingFactory>(sp),
        var v => throw new InvalidOperationException($"Unknown core banking vendor '{v}'")
    });

// Business code depends only on the abstract factory
public sealed class DisbursementService(ICoreBankingFactory cbs)
{
    public Task PostAsync(Disbursement d, CancellationToken ct) => cbs.CreateTransactionPoster().PostAsync(d.ToPosting(), ct);
}
```

**Other examples:** UI themes (button + textbox + dialog families), database provider families (`DbProviderFactory` in ADO.NET creates matching `DbConnection`, `DbCommand`, `DbParameter`), and per-country regulatory report families (formatter + validator + submitter).

**Trade-off:** adding a **new product type** to the family (for example, `CreateFxRateClient()`) means changing the interface and every factory. Abstract Factory makes adding families easy and adding products harder.

---

### 141. Explain Strategy Pattern.

Strategy defines a **family of interchangeable algorithms**, encapsulates each one in its own class, and lets the client choose one at runtime. It replaces conditional logic with polymorphism and is the most common way to achieve OCP (Q130).

**Banking example: repayment allocation.** When a borrower pays less or more than the installment due, products allocate the money differently:
- **Standard:** penalty → interest → principal (oldest installment first).
- **Principal-first:** some regulated or staff loans.
- **Prepayment:** reduce tenure or reduce EMI.

```csharp
public interface IRepaymentAllocationStrategy
{
    string Code { get; }
    AllocationResult Allocate(decimal amount, IReadOnlyList<InstallmentDue> dues);
}

public sealed class PenaltyInterestPrincipalStrategy : IRepaymentAllocationStrategy
{
    public string Code => "PIP";
    public AllocationResult Allocate(decimal amount, IReadOnlyList<InstallmentDue> dues)
    {
        var result = new AllocationResult();
        foreach (var due in dues.OrderBy(d => d.DueDate))
        {
            amount -= result.Apply(due, AllocationBucket.Penalty,   Math.Min(amount, due.PenaltyDue));
            amount -= result.Apply(due, AllocationBucket.Interest,  Math.Min(amount, due.InterestDue));
            amount -= result.Apply(due, AllocationBucket.Principal, Math.Min(amount, due.PrincipalDue));
            if (amount == 0) break;
        }
        result.Excess = amount;   // advance payment / suspense
        return result;
    }
}

public sealed class RepaymentAllocator(IEnumerable<IRepaymentAllocationStrategy> strategies)
{
    public AllocationResult Allocate(LoanProduct product, decimal amount, IReadOnlyList<InstallmentDue> dues) =>
        strategies.Single(s => s.Code == product.AllocationStrategyCode).Allocate(amount, dues);
}
```

The **strategy code is stored on the loan product** (configuration), so the business can assign rules per product without code changes.

**Strategy vs Factory:** a factory *creates/selects* an object. A strategy *is* the interchangeable behaviour. They are often combined, with a factory or DI selecting the strategy.

**Strategy vs Template Method:** Strategy uses **composition** (swap the whole algorithm at runtime). Template Method uses **inheritance** (the base class fixes the skeleton and subclasses override steps).

**Benefits:** each algorithm can be unit tested in isolation (critical for financial calculations) and new rules are added without touching existing ones. **Cost:** more classes. Use it when there are real, varying algorithms.

---

### 142. Explain Singleton Pattern and its potential problems.

Singleton ensures a class has **only one instance** and provides a **global access point** to it.

**Thread-safe classic implementation:**
```csharp
public sealed class ExchangeRateCache
{
    private static readonly Lazy<ExchangeRateCache> _instance = new(() => new ExchangeRateCache());   // thread-safe by default
    public static ExchangeRateCache Instance => _instance.Value;

    private readonly ConcurrentDictionary<string, decimal> _rates = new();
    private ExchangeRateCache() { }        // prevents external construction

    public decimal? Get(string currency) => _rates.TryGetValue(currency, out var r) ? r : null;
    public void Set(string currency, decimal rate) => _rates[currency] = rate;
}
```
`Lazy<T>` avoids the error-prone double-checked locking pattern. A `static readonly` field initializer is also thread-safe, though less lazy.

**Potential problems**
| Problem | Explanation |
|---|---|
| **Hidden dependencies** | `ExchangeRateCache.Instance` inside a method does not appear in the constructor. Dependencies are invisible. |
| **Hard to test** | You cannot replace it with a fake, and tests share global state and interfere with each other (especially in parallel test runs). |
| **Global mutable state** | Any code can change it. Bugs are hard to trace. |
| **Thread safety** | All instance state is shared by all requests, so it must be thread-safe (`ConcurrentDictionary`, immutability, locks). |
| **Lifetime issues** | It lives for the entire application lifetime. Holding a `DbContext`, a user context, or request data in it causes **data leakage between users** and stale data. |
| **Scaling out** | "Single" means one per process. With 4 web servers or containers there are 4 instances, so a singleton cache is not a distributed cache or lock. |
| **SRP** | The class manages its own lifetime as well as its business purpose. |

**Modern approach: let the DI container manage the lifetime**
```csharp
builder.Services.AddSingleton<IExchangeRateCache, ExchangeRateCache>();   // normal public ctor, injectable, testable
```
You get one instance per application, explicit dependencies, and testability. Watch for **captive dependencies**: a singleton must not depend on scoped services such as `DbContext` (see Part 2, Q72). ASP.NET Core validates this in Development with `ValidateScopes`.

**Good singleton candidates:** stateless or thread-safe services such as configuration snapshots, `IMemoryCache`, `HttpClient` via `IHttpClientFactory`, and `JsonSerializerOptions`. **Legacy note:** the classic `new HttpClient()` per call caused socket exhaustion, while a static `HttpClient` ignored DNS changes. `IHttpClientFactory` (or `SocketsHttpHandler.PooledConnectionLifetime`) solves both.

---

### 143. What is the Decorator Pattern?

A decorator **wraps an object implementing an interface with another object implementing the same interface**, adding behaviour before/after delegating to the wrapped object. Callers do not know the difference. It adds responsibilities **without modifying the original class** (OCP) and without inheritance explosion.

**Example: add caching and logging to a credit bureau client**

```csharp
public sealed class CachingCreditBureauClient(ICreditBureauClient inner, IMemoryCache cache) : ICreditBureauClient
{
    public Task<CreditScore> GetScoreAsync(string nationalId, CancellationToken ct) =>
        cache.GetOrCreateAsync($"score:{nationalId}", e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(1);
            return inner.GetScoreAsync(nationalId, ct);
        })!;
}

public sealed class LoggingCreditBureauClient(ICreditBureauClient inner, ILogger<LoggingCreditBureauClient> log) : ICreditBureauClient
{
    public async Task<CreditScore> GetScoreAsync(string nationalId, CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        try { return await inner.GetScoreAsync(nationalId, ct); }
        finally { log.LogInformation("Credit bureau call took {Elapsed} ms", sw.ElapsedMilliseconds); }   // never log the national ID
    }
}
```

**Registration**
```csharp
// Manual composition with built-in DI
builder.Services.AddHttpClient<HttpCreditBureauClient>();
builder.Services.AddScoped<ICreditBureauClient>(sp =>
    new LoggingCreditBureauClient(
        new CachingCreditBureauClient(sp.GetRequiredService<HttpCreditBureauClient>(), sp.GetRequiredService<IMemoryCache>()),
        sp.GetRequiredService<ILogger<LoggingCreditBureauClient>>()));

// Or with the Scrutor library
builder.Services.AddScoped<ICreditBureauClient, HttpCreditBureauClient>();
builder.Services.Decorate<ICreditBureauClient, CachingCreditBureauClient>();
builder.Services.Decorate<ICreditBureauClient, LoggingCreditBureauClient>();
```
Castle Windsor supports decorators natively: register the decorator first and the container chains them.

**Decorators you already use in .NET:** `BufferedStream`/`GZipStream` wrapping a `Stream`, `DelegatingHandler` in the `HttpClient` pipeline (Polly retry handlers), ASP.NET Core middleware (conceptually similar), and MediatR pipeline behaviors.

**Use cases:** caching, logging, retries, metrics, authorization checks, auditing, and transaction handling around command handlers.

**Pitfalls:** wrapping order matters (logging outside caching logs cache hits, inside logs only misses). Deep chains can be hard to debug. Make sure decorators do not change the contract semantics (LSP).

---

### 144. Explain Observer Pattern.

Observer defines a **one-to-many dependency**: when a **subject** changes state, all registered **observers** are notified automatically. The subject knows observers only through an interface, so they are loosely coupled.

**.NET implementations**
- **C# events/delegates**: the built-in observer mechanism (`event EventHandler<T>`).
- `IObservable<T>` / `IObserver<T>` (Reactive Extensions).
- **Domain events** dispatched to multiple handlers (application-level observer).
- At system level: **publish/subscribe messaging** (RabbitMQ, Azure Service Bus). This is the same idea across processes, with durability.

**Example: domain events when a loan is approved**

```csharp
public sealed record LoanApproved(int LoanId, int CustomerId, decimal Amount, DateTime ApprovedAtUtc) : IDomainEvent;

public interface IDomainEventHandler<in TEvent> where TEvent : IDomainEvent
{
    Task HandleAsync(TEvent e, CancellationToken ct);
}

// Observers: each reacts independently; the Loan aggregate does not know about them
public sealed class GenerateRepaymentScheduleHandler(IScheduleService s) : IDomainEventHandler<LoanApproved>
{ public Task HandleAsync(LoanApproved e, CancellationToken ct) => s.GenerateAsync(e.LoanId, ct); }

public sealed class NotifyCustomerHandler(INotificationPublisher n) : IDomainEventHandler<LoanApproved>
{ public Task HandleAsync(LoanApproved e, CancellationToken ct) => n.PublishAsync(new LoanApprovedNotification(e.CustomerId, e.LoanId), ct); }

// Subject side: dispatcher notifies all registered observers
public sealed class DomainEventDispatcher(IServiceProvider sp)
{
    public async Task DispatchAsync<TEvent>(TEvent e, CancellationToken ct) where TEvent : IDomainEvent
    {
        foreach (var handler in sp.GetServices<IDomainEventHandler<TEvent>>())
            await handler.HandleAsync(e, ct);
    }
}
```

**Pitfalls**
- **Memory leaks with C# events:** a long-lived publisher (singleton or static event) keeps references to subscribers that never unsubscribe (`-=`). Classic in WinForms/WPF and in static events in web apps.
- **Ordering and failures:** observers should not depend on notification order. Decide what happens when one handler fails: should the whole operation fail, or should others continue?
- **Reliability:** in-process events are lost if the process crashes after commit. For critical side effects (GL posting, regulatory reporting), persist events via the **outbox pattern** (Q159) and process them durably.
- Hidden control flow: it is harder to see "what happens when a loan is approved". Document event handlers.

---

### 145. What is the Mediator Pattern?

Mediator defines an object that **encapsulates how a set of objects interact**. Instead of components referring to each other directly (many-to-many coupling), they communicate **through the mediator** (many-to-one).

**Classic GoF example:** UI components on a loan application form (a product dropdown changes the tenure options, which recalculate the EMI and enable the submit button) coordinated by a form mediator instead of referencing each other.

**In modern .NET** the term usually refers to **in-process request/response dispatching**, popularized by the **MediatR** library: controllers send a request object, and the mediator routes it to exactly one handler.

```csharp
public sealed record ApproveLoanCommand(int LoanId, string ApprovedBy) : IRequest<Result>;

public sealed class ApproveLoanHandler(ILoanRepository loans, IUnitOfWork uow) : IRequestHandler<ApproveLoanCommand, Result>
{
    public async Task<Result> Handle(ApproveLoanCommand cmd, CancellationToken ct)
    {
        var loan = await loans.GetAsync(cmd.LoanId, ct);
        if (loan is null) return Result.NotFound();
        var outcome = loan.Approve(cmd.ApprovedBy);
        if (outcome.IsFailure) return outcome;
        await uow.SaveChangesAsync(ct);
        return Result.Success();
    }
}

[ApiController, Route("api/loans")]
public sealed class LoansController(IMediator mediator) : ControllerBase
{
    [HttpPost("{id:int}/approve")]
    public async Task<IActionResult> Approve(int id, CancellationToken ct) =>
        (await mediator.Send(new ApproveLoanCommand(id, User.Identity!.Name!), ct)).ToActionResult();
}

// Pipeline behavior = decorator around every handler (validation, logging, transactions)
public sealed class ValidationBehavior<TReq, TRes>(IEnumerable<IValidator<TReq>> validators)
    : IPipelineBehavior<TReq, TRes> where TReq : notnull
{
    public async Task<TRes> Handle(TReq request, RequestHandlerDelegate<TRes> next, CancellationToken ct)
    {
        var failures = validators.Select(v => v.Validate(request)).SelectMany(r => r.Errors).ToList();
        if (failures.Count > 0) throw new ValidationException(failures);
        return await next();
    }
}
```

**Benefits:** thin controllers, one class per use case (SRP), uniform cross-cutting pipeline, and a natural fit for CQRS (Q146).

**Trade-offs and criticism**
- **Indirection:** "Go to definition" on `Send` does not lead to the handler, which slows navigation for new developers.
- It can hide a **service locator** and makes dependencies less explicit.
- For small apps, directly injecting a use-case handler or service is simpler and equally testable.
- **Licensing:** recent MediatR versions moved to a commercial license (2025). Check the license, or write a small in-house dispatcher, which is a few dozen lines.

**Mediator vs Observer:** Mediator routes a request to **one** handler and often returns a result (command/query). Observer broadcasts a notification to **zero or more** subscribers.

---

### 146. What is CQRS?

**Command Query Responsibility Segregation** separates the model used to **change state (commands)** from the model used to **read state (queries)**. It extends the CQS principle (a method either changes state or returns data, not both) to the architectural level.

| | Commands (write side) | Queries (read side) |
|---|---|---|
| Purpose | `ApproveLoan`, `PostRepayment`, `DisburseLoan` | `GetLoanDetails`, `SearchLoans`, `PortfolioAgingReport` |
| Model | Rich domain model / aggregates enforcing invariants | Flat DTOs / read models shaped for screens |
| Data access | EF Core with change tracking, transactions | `AsNoTracking` projections, Dapper, views, stored procedures, a read replica |
| Returns | Success/failure, maybe the new ID | Data |
| Optimized for | Consistency and business rules | Performance and flexibility |

**Level 1: same database, separate handlers (most common, low cost)**
```csharp
// Command: domain model + EF tracking
public sealed class PostRepaymentHandler(LoanDbContext db) : IRequestHandler<PostRepaymentCommand, Result>
{
    public async Task<Result> Handle(PostRepaymentCommand c, CancellationToken ct)
    {
        var loan = await db.Loans.Include(l => l.Installments).SingleAsync(l => l.Id == c.LoanId, ct);
        loan.ApplyRepayment(c.Amount, c.PaidOn);
        await db.SaveChangesAsync(ct);
        return Result.Success();
    }
}

// Query: direct SQL/Dapper or a projection, no domain model
public sealed class GetLoanAgingHandler(IDbConnection conn) : IRequestHandler<GetLoanAgingQuery, IReadOnlyList<AgingRow>>
{
    public async Task<IReadOnlyList<AgingRow>> Handle(GetLoanAgingQuery q, CancellationToken ct) =>
        (await conn.QueryAsync<AgingRow>(new CommandDefinition(
            "dbo.usp_LoanAgingReport", new { q.BranchId, q.AsOfDate },
            commandType: CommandType.StoredProcedure, cancellationToken: ct))).ToList();
}
```

**Level 2: separate read store** (denormalized tables, a reporting database, or a search index) updated from events. This gives **eventual consistency**: the read side may lag by milliseconds to seconds.

**Level 3: CQRS + Event Sourcing**, where state is stored as a sequence of events. This is powerful for audit-heavy domains but complex. CQRS **does not require** event sourcing.

**When to use**
- Read and write workloads differ greatly (heavy reporting on top of transactional loan processing).
- Complex business rules on writes, combined with many varied read screens.
- Different scaling needs (reads can go to a replica).

**When not to:** simple CRUD screens. CQRS adds code and, at level 2+, consistency challenges such as "I saved but the list doesn't show it yet." Start with level 1 and move up only for a measured need.

---

### 147. When would you use Specification Pattern?

A Specification **encapsulates a business rule or query criterion in a named, reusable object** that can be evaluated in memory (`IsSatisfiedBy(entity)`) and/or translated to a query (`Expression<Func<T, bool>>` for EF).

**Use it when:**
- The **same criteria are repeated** in several places, such as "overdue loan" used in a dashboard, a collections queue, a report, an SMS reminder job, and a validation rule. If the definition changes (from 1 day past due to 30 days), it should change in one place.
- Criteria have **business meaning** that deserves a name (`EligibleForRestructuringSpec`).
- You need to **compose** criteria dynamically (branch + product + overdue) for search screens.
- Repositories risk an explosion of methods such as `GetOverdueLoansByBranchAndProduct...`.

```csharp
public abstract class Specification<T>
{
    public abstract Expression<Func<T, bool>> Criteria { get; }
    private Func<T, bool>? _compiled;
    public bool IsSatisfiedBy(T entity) => (_compiled ??= Criteria.Compile())(entity);
}

public sealed class OverdueLoanSpec(DateOnly asOf, int minDaysPastDue = 1) : Specification<Loan>
{
    public override Expression<Func<Loan, bool>> Criteria =>
        l => l.Status == LoanStatus.Active &&
             l.Installments.Any(i => !i.IsPaid && i.DueDate <= asOf.AddDays(-minDaysPastDue));
}

// Query side: translated to SQL by EF Core
var overdue = await db.Loans.Where(new OverdueLoanSpec(today, 30).Criteria).CountAsync(ct);

// In-memory side: domain rule check on a loaded aggregate
if (new OverdueLoanSpec(today).IsSatisfiedBy(loan)) throw new DomainException("Cannot top up an overdue loan.");
```

**Notes**
- Combining specifications with `And`/`Or` means **rewriting expression parameters** (an `ExpressionVisitor`) so both sides share one parameter. EF6 rejects `Expression.Invoke` outright; EF Core can usually inline an invoked lambda, but the rewritten expression is portable and translates predictably. Libraries such as **Ardalis.Specification** provide composition, includes, ordering, and paging.
- Keep specifications **translatable**: only use expressions EF can turn into SQL (no custom C# methods inside the criteria).
- **Avoid it when** the criterion is used once or is trivial. A plain LINQ `Where` is clearer. Specifications add value through **reuse and naming**, not as a default for every query.

---

### 148. What is the difference between Dependency Injection and Service Locator?

Both decouple a class from concrete implementations, but they differ in **who obtains the dependency** and **how visible it is**.

| | Dependency Injection | Service Locator |
|---|---|---|
| How dependencies arrive | **Pushed** in from outside (constructor) | **Pulled** by the class from a global/static registry |
| Visibility | Explicit in the constructor signature | Hidden inside method bodies |
| Missing registration | Fails at object creation (or startup validation) | Fails at runtime, deep in a code path, possibly in production |
| Unit testing | Pass fakes to the constructor | Must configure the locator/container in every test |
| Coupling | Class knows only its abstractions | Class also depends on the locator/container |

```csharp
// Service Locator: anti-pattern in business code (common in older Castle Windsor / Unity projects)
public class LoanApprovalService
{
    public void Approve(int id)
    {
        var repo = IoC.Container.Resolve<ILoanRepository>();          // hidden dependency
        var notifier = IoC.Container.Resolve<INotificationService>(); // which services does this class need? Read every line to find out
        // ...
    }
}

// In ASP.NET Core, the same anti-pattern looks like:
var repo = HttpContext.RequestServices.GetRequiredService<ILoanRepository>();

// Dependency Injection
public class LoanApprovalService(ILoanRepository repo, INotificationService notifier) { /* ... */ }
```

**Why Service Locator is considered an anti-pattern:** hidden dependencies, runtime failures, harder tests, and it encourages classes to grow because adding a dependency costs nothing visible.

**Legitimate uses of `IServiceProvider` (infrastructure only, not business logic)**
- The **composition root** (`Program.cs`, the Castle Windsor installer, the MVC 5 controller factory).
- **Factories** that select an implementation at runtime (Q139).
- **Creating scopes** in singletons/background services: `IServiceScopeFactory.CreateScope()` to resolve a scoped `DbContext` per job.
- Framework extension points (middleware `InvokeAsync` parameters, dispatchers resolving handlers).

**Legacy note:** in MVC 5 with Castle Windsor, the correct setup is a custom `IControllerFactory` (or `IDependencyResolver`) that resolves controllers. Every class below the controller then gets constructor injection and **never** references the container. Remember to release transient components (`container.Release`) to avoid memory leaks with Windsor's release policy.

---

### 149. Is Repository Pattern always necessary when using Entity Framework?

**No.** `DbContext` already implements **Unit of Work**, and `DbSet<T>` already behaves like a **repository** (a collection-like interface over a table). Wrapping it again is often redundant. Whether to add repositories is a design decision with trade-offs.

**Arguments against custom repositories over EF Core**
- A **generic repository** (`IRepository<T>`) mostly hides useful EF features (`Include`, projection, `AsNoTracking`, `AsSplitQuery`, `ExecuteUpdate`) or leaks them anyway through `IQueryable`.
- It adds code and indirection with little benefit for simple CRUD.
- The "we might switch ORMs" argument rarely materializes, and when it does, query semantics differ anyway.
- Mocking repositories for unit tests is possible, but **integration tests against a real database** (SQLite or SQL Server via Testcontainers) catch query translation issues that mocks hide. The EF Core **InMemory provider is not a relational database** (no SQL translation, transactions, or constraints) and is discouraged for testing data-access behaviour.

**Arguments for repositories**
- **DDD aggregates:** a repository per aggregate root enforces that aggregates are always loaded and saved as a whole (for example, `Loan` with its `Installments`) and restricts what can be loaded directly.
- **Encapsulating complex queries** (stored procedures, raw SQL, multiple data sources) behind business-named methods.
- **Clean Architecture purity:** the Application layer depends on an interface, not on EF.
- **Legacy EF6 code** with large EDMX models, where the context is hard to fake.

**Pragmatic middle ground (common in modern .NET)**
- **Commands/write side:** aggregate-specific repositories (`ILoanRepository`) with a small surface, or the `DbContext` directly in handlers.
- **Queries/read side:** use `DbContext` with projections, or Dapper, directly in query handlers. No repository is needed.
- An `IApplicationDbContext` interface exposing the `DbSet`s is another common compromise in Clean Architecture templates.

**Interview answer in one sentence:** "Not always. EF already provides repository and Unit of Work behaviour. I add specific aggregate repositories when they protect domain invariants or hide complex data access, and avoid generic repositories that just wrap `DbSet`."

---

### 150. How would you implement a notification system using design patterns?

**Requirements (loan system):** notify customers and staff by **SMS, email, and push notifications** about events such as application received, loan approved, installment due in 3 days, overdue, and repayment received. Requirements include templates per event and language, customer channel preferences, retries, no duplicate SMS, auditability, and no slowing down the business transaction.

**Patterns and where they fit**
| Concern | Pattern |
|---|---|
| Business events trigger notifications without coupling | **Observer** / domain events |
| Do not lose notifications if the process crashes after commit | **Transactional Outbox** |
| Different delivery mechanisms (SMS, email, push) | **Strategy** (one `INotificationChannel` per channel) |
| Selecting channel implementations and templates | **Factory** |
| Building the message (load template → fill placeholders → localize) | **Template Method** or a builder |
| Retry, logging, rate limiting around channels | **Decorator** (Polly policies on `HttpClient`) |
| Choosing a vendor per channel (two SMS gateways with failover) | **Strategy + Chain of Responsibility** |

**Design**

```
LoanApproved (domain event)
   └─► Handler writes NotificationRequest to Outbox (same DB transaction as the approval)
          └─► Background dispatcher (BackgroundService / Hangfire) reads pending rows
                 ├─► Resolve recipient preferences + template (factory)
                 ├─► Render message (template method)
                 └─► Send via channel strategy (SMS / Email / Push), wrapped by retry + logging decorators
                        └─► Update status: Sent / Failed (attempts, provider message ID) → audit trail
```

```csharp
public interface INotificationChannel
{
    NotificationChannelType Type { get; }
    Task<DeliveryResult> SendAsync(RenderedMessage message, CancellationToken ct);
}

public sealed class SmsChannel(ISmsGatewayClient gateway) : INotificationChannel
{
    public NotificationChannelType Type => NotificationChannelType.Sms;
    public async Task<DeliveryResult> SendAsync(RenderedMessage m, CancellationToken ct) =>
        await gateway.SendAsync(m.Recipient, m.Body, ct);
}

// Observer: reacts to the business event and only records the intent (fast, transactional)
public sealed class LoanApprovedNotificationHandler(LoanDbContext db) : IDomainEventHandler<LoanApproved>
{
    public Task HandleAsync(LoanApproved e, CancellationToken ct)
    {
        db.NotificationOutbox.Add(new NotificationOutboxItem
        {
            EventType = "LoanApproved",
            RecipientCustomerId = e.CustomerId,
            PayloadJson = JsonSerializer.Serialize(e),
            IdempotencyKey = $"LoanApproved:{e.LoanId}",          // unique index prevents duplicates
            Status = OutboxStatus.Pending
        });
        return Task.CompletedTask;                                  // saved with the approval's SaveChanges
    }
}

// Dispatcher: background worker that delivers using the strategies
public sealed class NotificationDispatcher(IServiceScopeFactory scopes, ILogger<NotificationDispatcher> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<LoanDbContext>();
            var channels = scope.ServiceProvider.GetServices<INotificationChannel>().ToDictionary(c => c.Type);
            var renderer = scope.ServiceProvider.GetRequiredService<ITemplateRenderer>();

            var batch = await db.NotificationOutbox
                .Where(n => n.Status == OutboxStatus.Pending && n.NextAttemptAt <= DateTime.UtcNow)
                .OrderBy(n => n.Id).Take(50).ToListAsync(ct);

            foreach (var item in batch)
            {
                foreach (var message in await renderer.RenderAsync(item, ct))   // one per preferred channel
                {
                    var result = await channels[message.Channel].SendAsync(message, ct);
                    item.RecordAttempt(result);   // Sent, or Failed with backoff until max attempts
                }
            }
            await db.SaveChangesAsync(ct);
            await Task.Delay(TimeSpan.FromSeconds(5), ct);
        }
    }
}
```

**Production considerations**
- **Idempotency:** a unique key per (event, recipient, channel) prevents duplicate SMS on retries, because customers complain and SMS costs money.
- With multiple app instances, lock outbox rows so two dispatchers do not pick the same row: `UPDLOCK, READPAST` in SQL, or a status update claim (`UPDATE ... SET Status = 'Processing' OUTPUT inserted.*`). At scale, use a message broker.
- **Retries with exponential backoff**, a maximum number of attempts, and a **dead-letter** status with alerting. Fail over to a secondary SMS provider.
- **Quiet hours, rate limits, opt-outs**, and regulatory consent for marketing vs transactional messages.
- **Security:** no full account numbers or OTPs in logs. Mask PII in stored payloads where possible.
- **Observability:** delivery rates per channel and provider, latency, and failure reasons on a dashboard.

---

## 10. Clean Architecture and enterprise architecture

### 151. Explain Clean Architecture.

Clean Architecture (Robert C. Martin, 2012) organizes code into **concentric layers** with **business rules at the centre** and technical details (UI, database, frameworks, external services) at the edges. Its single governing rule is the **Dependency Rule** (Q154): source-code dependencies point **inward only**. It shares its core idea with **Hexagonal Architecture (Ports and Adapters)** and **Onion Architecture**.

```
        ┌─────────────────────────────────────────────┐
        │ Presentation / Infrastructure (outer)       │  ASP.NET Core API, MVC, EF Core, SQL Server,
        │   ┌─────────────────────────────────────┐   │  SMTP, credit bureau HTTP client, file storage
        │   │ Application (use cases)             │   │  ApproveLoanHandler, interfaces (ports),
        │   │   ┌─────────────────────────────┐   │   │  DTOs, validation, authorization rules
        │   │   │ Domain (entities, rules)    │   │   │  Loan, Installment, Money, LoanApproved event
        │   │   └─────────────────────────────┘   │   │
        │   └─────────────────────────────────────┘   │
        └─────────────────────────────────────────────┘
                   Dependencies point INWARD →
```

**Typical .NET solution structure**
```
src/
  LoanSystem.Domain/          // no references to other projects or EF/ASP.NET
  LoanSystem.Application/     // → Domain
  LoanSystem.Infrastructure/  // → Application, Domain (EF Core, Dapper, HTTP clients, email)
  LoanSystem.Api/             // → Application, Infrastructure (composition root only)
tests/
  LoanSystem.Domain.Tests/  LoanSystem.Application.Tests/  LoanSystem.Api.IntegrationTests/
```

**Benefits**
- Business rules can be **tested without a database, web server, or UI**.
- **Framework independence:** you can upgrade EF6 → EF Core or MVC → Web API, or change SMS vendors, without rewriting business logic. This is very relevant when modernizing legacy banking systems.
- Clear places for code to live, which helps teams and onboarding.

**Costs and criticism**
- More projects, interfaces, and mapping code. **Overkill for simple CRUD applications.**
- Purism can backfire: wrapping every EF feature in abstractions often makes code harder to optimize.
- A common pragmatic variant is to allow the Application layer to use EF Core abstractions (`IApplicationDbContext`) for queries.

**Interview tip:** explain Clean Architecture as **a way to protect business rules from changing technology**, then mention its costs. Interviewers look for judgement, not just the diagram.

---

### 152. What are the responsibilities of Domain, Application, Infrastructure, and Presentation layers?

| Layer | Responsibility | Contains | Must NOT contain |
|---|---|---|---|
| **Domain** | Core business concepts and rules, independent of use cases and technology | Entities, value objects, aggregates, domain events, domain services, domain exceptions, enums | EF, SQL, HTTP, `DateTime.Now`, logging frameworks, DTOs |
| **Application** | **Use cases**: orchestrates the domain to fulfil a user/system request | Command/query handlers or application services, DTOs, validators, interfaces (ports) for repositories, email, clock, current user; transaction boundaries; authorization checks | UI code, EF configuration, concrete infrastructure |
| **Infrastructure** | Implements the technical details behind Application interfaces | `DbContext`, EF configurations, migrations, repositories, Dapper queries, HTTP clients (credit bureau, core banking), SMTP/SMS, file storage, caching, message bus | Business rules |
| **Presentation** | Interacts with users/clients and translates to/from use cases | ASP.NET Core controllers/Minimal API endpoints, MVC views, view models, filters, middleware, API contracts, authentication setup, `Program.cs` DI registration | Business rules, direct SQL |

**Following a request through the layers: "Approve loan"**
1. **Presentation:** `POST /api/loans/42/approve` → controller authenticates the user, binds the request, and sends `ApproveLoanCommand`.
2. **Application:** `ApproveLoanHandler` validates input, checks that the user has approval authority for the amount, loads the loan via `ILoanRepository`, calls `loan.Approve(...)`, and saves via `IUnitOfWork`.
3. **Domain:** `Loan.Approve()` enforces invariants (status must be `UnderReview`, collateral coverage ≥ 125%) and raises `LoanApproved`.
4. **Infrastructure:** EF Core persists changes. The outbox stores the event. The SMS adapter later notifies the customer.

```csharp
// Domain
public void Approve(string approvedBy, DateTime nowUtc)
{
    if (Status != LoanStatus.UnderReview) throw new DomainException($"Cannot approve a loan in status {Status}.");
    if (CollateralCoverageRatio < 1.25m) throw new DomainException("Collateral coverage below 125%.");
    Status = LoanStatus.Approved; ApprovedBy = approvedBy; ApprovedAtUtc = nowUtc;
    AddDomainEvent(new LoanApproved(Id, CustomerId, Principal.Amount, nowUtc));
}
```

---

### 153. Why should the Domain layer not depend on Infrastructure?

1. **Different rates and reasons for change.** Business rules (loan eligibility, interest, provisioning) change because of business or regulatory decisions. Infrastructure changes because of technology decisions (EF6 → EF Core, SQL Server version, a new SMS vendor, cloud migration). Coupling them means a technical upgrade risks breaking business rules, and vice versa.
2. **Testability.** Domain logic with no infrastructure dependencies runs in fast, deterministic unit tests. This is critical for financial calculations, where you want hundreds of test cases for EMI, penalties, and allocation without a database.
3. **Clarity.** Business rules are not mixed with SQL, retries, serialization, or HTTP plumbing. A domain expert can read `loan.Approve()` and recognize the policy.
4. **Reuse.** The same domain can serve a web API, a batch job, and a message consumer.
5. **Avoiding leaky decisions.** If an entity calls `DbContext` or `HttpClient` directly, persistence and network failures (timeouts, deadlocks) appear inside business logic, and transaction boundaries become unclear.

**How the domain still uses infrastructure: Dependency Inversion**
- The **Application** layer defines interfaces (`ILoanRepository`, `IClock`, `ICreditBureauClient`), and Infrastructure implements them.
- Domain entities receive what they need as **method parameters** (for example `DateTime nowUtc` instead of calling `DateTime.Now`, which also makes time-dependent rules testable).

**Pragmatic EF Core note:** keep EF configuration in Infrastructure with **Fluent API `IEntityTypeConfiguration<T>`** rather than data annotations on domain classes. EF Core still imposes small constraints (a private parameterless constructor, backing fields for collections), and most teams accept these. In legacy **EDMX** projects, entities are generated classes tied to EF, which is one reason business logic in those systems tends to leak into services and controllers.

---

### 154. What is the Dependency Rule?

**"Source code dependencies can only point inward."** Nothing in an inner circle can know anything about something in an outer circle. This includes classes, functions, variables, data formats, and framework types.

**What this means in practice**
- `Domain` references **no** other project and no framework packages (apart from base libraries).
- `Application` references only `Domain`.
- `Infrastructure` and `Presentation` reference inward layers. **The inner layers never reference them.**
- Data crossing a boundary uses types owned by the **inner** layer (DTOs/commands defined in Application). The outer layer converts its formats (HTTP request models, EF entities, vendor responses) to and from them.

**Crossing a boundary "outward" at runtime (Application needs to call the database or send SMS)** uses **Dependency Inversion**. The inner layer declares an interface (a **port**), and the outer layer implements it (an **adapter**). The runtime flow of control goes outward, but the source dependency points inward.

**Enforcing the rule**
1. **Project references.** The compiler prevents `Domain` from using `Infrastructure` types if there is no reference.
2. **Architecture tests** in CI:
```csharp
[Fact]
public void Domain_should_not_depend_on_infrastructure_or_frameworks()
{
    var result = Types.InAssembly(typeof(Loan).Assembly)
        .ShouldNot().HaveDependencyOnAny("LoanSystem.Infrastructure", "Microsoft.EntityFrameworkCore", "Microsoft.AspNetCore")
        .GetResult();                                                        // NetArchTest.Rules
    Assert.True(result.IsSuccessful, string.Join(", ", result.FailingTypeNames ?? []));
}
```
3. **Code review** for "convenience" violations, such as passing `HttpContext` into an application service or returning EF entities from the API.

---

### 155. What is the difference between layered architecture and Clean Architecture?

**Traditional N-tier / layered architecture** (typical of many ASP.NET MVC 5 + EF6 applications):
```
Presentation (MVC)  →  Business Logic Layer (BLL)  →  Data Access Layer (DAL, EF6/EDMX)  →  Database
```
- Each layer depends on the layer **below**. The **BLL depends on the DAL**, so business logic is built on top of data access.
- Entities are often the **EF/EDMX-generated classes** defined in the DAL and used everywhere, including views.
- The database schema effectively sits at the **centre** of the design ("database-driven design").

**Clean Architecture:**
```
Presentation → Application → Domain ← Infrastructure
                    ↑                       │
                    └───── implements ──────┘
```
- The **Domain is at the centre** and depends on nothing.
- **Infrastructure (data access) depends on the core**, the opposite of layered. Data access is a plug-in detail.

| | Layered (N-tier) | Clean Architecture |
|---|---|---|
| Centre of design | Database / DAL | Domain / business rules |
| BLL → DAL dependency | Direct | Inverted through interfaces |
| Entities | Often ORM-generated, anaemic | Rich domain objects, persistence-ignorant |
| Testing business logic | Usually needs a database or heavy mocking | Pure unit tests |
| Changing ORM or database | Ripples through BLL | Contained in Infrastructure |
| Complexity | Simpler, familiar | More projects and abstractions |

**Key insight:** a layered architecture **with interfaces defined in the BLL and implemented in the DAL** is already most of the way to Clean Architecture. The essential difference is the **direction of dependencies and ownership of abstractions**, not the number of projects.

**Practical scenario:** in a legacy EF6/EDMX loan system, a first modernization step is to move business rules out of controllers and EDMX partial classes into services that depend on interfaces, which inverts the BLL → DAL dependency. This prepares the code for a later EF Core and ASP.NET Core migration.

---

### 156. What is a modular monolith?

A modular monolith is a **single deployable application** (one process, usually one database server) internally divided into **well-defined, loosely coupled modules** aligned with business capabilities. Each module has clear boundaries, its own data, and a public contract.

```
LoanPlatform (one deployment)
├── Modules/
│   ├── Origination      (applications, credit assessment)     → schema: origination
│   ├── Collateral       (properties, valuations)              → schema: collateral
│   ├── Servicing        (schedules, repayments, interest)     → schema: servicing
│   ├── Collections      (overdue follow-up, restructuring)    → schema: collections
│   └── Notifications                                          → schema: notifications
├── Shared.Kernel/       (Money, Result, IDomainEvent: kept very small)
└── Host/                (ASP.NET Core startup, composition root)
```

**Rules that make it "modular" rather than a "big ball of mud"**
- Each module exposes a **public API** (interfaces, integration events, contracts project). Its internals (`internal` classes, its own `DbContext`) are hidden.
- **No direct access to another module's tables.** Each module has its own **schema** and `DbContext`. Cross-module data comes through the module's API or events.
- Communication through **in-process calls to public interfaces** or **in-process integration events** (with an outbox for reliability).
- Boundaries are **enforced** with separate projects, `internal` visibility, and architecture tests.

**Benefits:** one deployment, one process (simple debugging, no network failures between modules), **local ACID transactions** are still available when truly needed, simpler operations and DevOps, and clear ownership for teams. Modules can be **extracted into microservices later**, because the boundaries already exist.

**Risks:** boundaries erode without enforcement, the whole application scales and deploys as one unit, and one module's memory leak or bad query affects all.

---

### 157. What are microservices?

Microservices are an architectural style where an application is composed of **small, independently deployable services**, each owning a **single business capability** and **its own data**, communicating over the network (HTTP/gRPC or asynchronous messaging).

**Key characteristics**
- **Independent deployment:** a team can release the Collections service without redeploying Origination.
- **Database per service:** no shared tables. Data is shared via APIs or events.
- **Organized around business capabilities** (bounded contexts, Q162), not technical layers.
- **Decentralized:** teams choose appropriate technology and data storage within guardrails.
- **Designed for failure:** timeouts, retries, circuit breakers, idempotency.
- **Automated infrastructure:** CI/CD, containers (Docker), orchestration (Kubernetes), centralized logging, distributed tracing (OpenTelemetry).

**Benefits**
- Independent scaling (scale the repayment-posting service at month end).
- Independent deployment and team autonomy.
- Fault isolation, when designed well.
- Technology flexibility.

**Costs (often underestimated)**
- **Distributed systems complexity:** network latency, partial failures, versioning of contracts.
- **Data consistency:** no cross-service ACID transactions. You need sagas, outboxes, and eventual consistency (Q159).
- Cross-service queries and reporting (portfolio reports across services) need a reporting store or data pipeline.
- **Operational overhead:** monitoring, tracing, service discovery, secrets, many pipelines.
- Testing end-to-end flows is harder.

**Anti-pattern: the "distributed monolith".** Services share a database, must be deployed together, or call each other synchronously in long chains. This gives all the costs of microservices with none of the benefits.

**Note:** this is a preparation area in your guide. Answer with design reasoning, and mention any exposure (for example, integrating with external services or separate APIs) only as far as it is accurate.

---

### 158. When would you choose a modular monolith over microservices?

**Default recommendation for most enterprise systems: start with a well-structured modular monolith** and extract services only when a specific, measured need justifies the cost.

**Choose a modular monolith when**
- The **team is small or medium** (for example, fewer than about 3–4 teams). Microservices mainly solve **organizational scaling** problems.
- **Domain boundaries are not yet clear.** Getting service boundaries wrong is expensive (chatty services, distributed transactions), while moving code between modules is cheap.
- Business operations need **strong consistency**. In loan servicing, posting a repayment updates installments, balances, and the GL atomically, and a local transaction is far simpler than a saga.
- **DevOps maturity is limited** (no container orchestration, distributed tracing, or on-call practices).
- It is a **modernization of a legacy monolith**. Modularizing in place is lower risk than splitting into services immediately.
- Regulatory and audit requirements favour fewer moving parts and simpler data lineage.

**Choose microservices (or extract a module) when**
- A component has **very different scaling needs** (a high-volume public payment API vs a back-office approval workflow).
- **Independent release cadence** is essential, and many teams are blocked by a shared deployment.
- **Different availability or security requirements**: an internet-facing customer channel isolated from the core loan system.
- A different **technology stack** is genuinely required (an ML scoring service in Python).
- The team has the **operational maturity** to run distributed systems.

| Factor | Modular monolith | Microservices |
|---|---|---|
| Team size | 1–4 teams | Many autonomous teams |
| Domain understanding | Evolving | Stable boundaries |
| Consistency needs | Strong / transactional | Eventual consistency acceptable |
| Deployment | One pipeline | Independent pipelines |
| Ops maturity required | Moderate | High |
| Cost of a wrong boundary | Low (refactor) | High (re-architect) |

**Senior answer:** "Microservices are a trade-off, not an upgrade. For a loan management platform, I would build a modular monolith with strict module boundaries and its own schema per module, and extract a service only when there is a clear driver such as independent scaling or team autonomy."

---

### 159. How do you manage transactions across multiple services?

Across services, there is **no shared database transaction**. Classic distributed transactions (2PC via MSDTC) are generally avoided: they are slow, they reduce availability (locks held across services), they are poorly supported by modern brokers and cloud databases, and they couple services tightly. Instead, design for **eventual consistency** with reliable messaging and **compensating actions**.

**1. Saga pattern:** a long-running business transaction split into a sequence of **local transactions**, each publishing an event or message that triggers the next step. If a step fails, previously completed steps are undone by **compensating transactions**.

**Loan disbursement example:**
| Step | Service | Local transaction | Compensation if a later step fails |
|---|---|---|---|
| 1 | Loan | Mark loan `DisbursementPending` | Mark `DisbursementFailed` |
| 2 | Collateral | Lock collateral as pledged | Release pledge |
| 3 | Core Banking adapter | Credit customer account, debit loan GL | Post a **reversal entry** (never delete) |
| 4 | Loan | Mark `Disbursed`, generate schedule | n/a (final) |
| 5 | Notification | Send SMS/email | n/a (non-critical; retry only) |

**Two coordination styles**
- **Choreography:** each service listens for events and reacts (`LoanDisbursementRequested` → Collateral pledges → `CollateralPledged` → ...). Simple for 2–3 steps, but the flow becomes hard to follow as it grows.
- **Orchestration:** a central **saga orchestrator** (process manager) sends commands and tracks state in a persisted state machine. This is clearer for complex financial workflows and easier to monitor ("which disbursements are stuck at step 3?"). Libraries such as MassTransit and NServiceBus provide this (check current licensing), or you can build it with a table plus a background worker.

**2. Transactional Outbox: solving the "dual write" problem.** Updating the database **and** publishing a message are two separate operations. If the process crashes between them, the system becomes inconsistent. The solution is to save the message to an **outbox table in the same local transaction** as the business change, and have a separate relay publish it.

```csharp
await using var tx = await db.Database.BeginTransactionAsync(ct);
loan.MarkDisbursementPending();
db.OutboxMessages.Add(OutboxMessage.From(new DisburseLoanRequested(loan.Id, loan.Principal, loan.AccountNo)));
await db.SaveChangesAsync(ct);   // both rows commit atomically
await tx.CommitAsync(ct);
// OutboxPublisher (BackgroundService) reads unpublished rows → publishes to the broker → marks them published
```

**3. Idempotent consumers (Inbox).** Brokers deliver **at least once**, so the same message can arrive twice. Consumers record processed message IDs (with a unique constraint) or use business idempotency keys, so a duplicate `DisburseLoanRequested` **never credits the customer twice**.

**4. Other essentials**
- **Timeouts and stuck-saga detection:** alerts when a disbursement stays pending longer than X minutes. Include manual resolution screens for operations staff.
- **Reconciliation jobs:** compare loan system and core banking records daily (see the `FULL OUTER JOIN` example in Part 3, Q111). In banking, reconciliation is the safety net for eventual consistency.
- **Correlation IDs** across all messages for tracing.
- Semantic locks / pending states (`DisbursementPending`) to prevent conflicting operations while the saga runs.

**Interview point:** inside a **single service** (or modular monolith module), still use normal ACID transactions. Sagas are for crossing service boundaries.

---

### 160. What is Domain-Driven Design (DDD)?

DDD (Eric Evans, 2003) is an approach to building software for **complex business domains** by placing the **domain model**, developed collaboratively with domain experts, at the centre of the design.

**Strategic DDD (big picture; usually the most valuable part)**
- **Ubiquitous language:** developers and business experts use the **same precise terms** in conversations, code, and tests. If credit officers say "sanction", "disbursement", "tranche", and "NPA/non-performing loan", the code uses `Sanction()`, `Disburse()`, `Tranche`, and `IsNonPerforming`, not `UpdateStatus(3)`.
- **Bounded contexts:** explicit boundaries within which a model and its language are consistent (Q162).
- **Context mapping:** how contexts relate (customer/supplier, conformist, **anti-corruption layer**, shared kernel, published language).
- **Subdomains:** **core** (competitive advantage, such as credit risk assessment), **supporting** (collateral management), and **generic** (authentication, notifications: buy or use off-the-shelf).

**Tactical DDD (building blocks inside a context)**
- **Entities, value objects, aggregates** (Q161), **domain events**, **domain services** (Q163), **repositories**, **factories**.

**When DDD fits:** complex, rule-heavy domains with knowledgeable experts and a long lifetime. Banking, lending, and insurance are classic examples: loan lifecycles, interest rules, collateral, provisioning, regulatory constraints.

**When it does not:** simple CRUD or data-entry applications, reporting tools, or very small teams on short projects. Full tactical DDD there adds ceremony without benefit. You can still use the ubiquitous language and bounded contexts.

**Common misconceptions**
- DDD is **not** a folder structure or "having an Entities folder".
- Tactical patterns without the strategic work (talking to experts, finding boundaries) usually produce an overly complex **anaemic** model.

---

### 161. Explain entities, value objects, aggregates, and aggregate roots.

| Concept | Definition | Loan-domain example |
|---|---|---|
| **Entity** | Has a **unique identity** that persists over time; attributes can change while it remains the same object | `Loan` (LoanId), `Customer`, `Installment` |
| **Value object** | Defined only by its **attributes**; no identity; **immutable**; equal if all values are equal | `Money` (amount + currency), `InterestRate`, `Address`, `DateRange` |
| **Aggregate** | A **cluster of entities and value objects** treated as **one consistency boundary**; invariants within it are always enforced together in one transaction | `Loan` + its `Installments` + `Repayments` |
| **Aggregate root** | The **single entry point** entity of an aggregate; outside code may only hold references to the root and must change the aggregate through the root's methods | `Loan` |

```csharp
// Value object: immutable, equality by value (record provides it)
public sealed record Money
{
    public decimal Amount { get; }
    public string Currency { get; }
    public Money(decimal amount, string currency)
    {
        if (amount < 0) throw new DomainException("Amount cannot be negative.");
        Amount = decimal.Round(amount, 2, MidpointRounding.AwayFromZero);
        Currency = currency;
    }
    public Money Subtract(Money other) =>
        other.Currency == Currency ? new Money(Amount - other.Amount, Currency) : throw new DomainException("Currency mismatch.");
}

// Aggregate root: protects invariants, exposes behaviour instead of public setters
public sealed class Loan : AggregateRoot
{
    private readonly List<Installment> _installments = new();
    public int Id { get; private set; }
    public int CustomerId { get; private set; }              // reference to another aggregate BY ID, not by object
    public Money Outstanding { get; private set; } = default!;
    public LoanStatus Status { get; private set; }
    public IReadOnlyCollection<Installment> Installments => _installments.AsReadOnly();

    private Loan() { }                                        // for EF Core

    public Repayment ApplyRepayment(Money amount, DateOnly paidOn)
    {
        if (Status != LoanStatus.Active) throw new DomainException("Repayments only allowed on active loans.");
        if (amount.Amount > Outstanding.Amount) throw new DomainException("Repayment exceeds outstanding balance.");

        var remaining = amount.Amount;
        foreach (var inst in _installments.Where(i => !i.IsPaid).OrderBy(i => i.DueDate))
        {
            remaining = inst.Pay(remaining, paidOn);          // Installment is an entity inside the aggregate
            if (remaining == 0) break;
        }
        Outstanding = Outstanding.Subtract(amount);
        if (Outstanding.Amount == 0) { Status = LoanStatus.Closed; AddDomainEvent(new LoanClosed(Id)); }
        return new Repayment(Id, amount, paidOn);
    }
}
```

**Aggregate design rules (Vaughn Vernon)**
1. **Protect true invariants inside the boundary.** For example, the sum of unpaid installment principal must equal the outstanding balance.
2. **Design small aggregates.** Do not put `Customer` → all `Loans` → all `Repayments` into one aggregate, because loading and locking it would be huge and cause contention.
3. **Reference other aggregates by ID** (`CustomerId`), not by object reference.
4. **Modify one aggregate per transaction.** Use domain events for eventual consistency between aggregates. Pragmatic exception: inside one monolith database, updating two aggregates in one transaction is sometimes acceptable, but do it deliberately.

**EF Core mapping:** owned types or (EF Core 8+) complex types for value objects, private setters and backing fields for collections, and `rowversion` on the aggregate root for optimistic concurrency.

**Contrast with legacy code:** EDMX-generated entities with public setters and no behaviour are an **anaemic domain model**. Any code can set `loan.Status = "Closed"` while leaving installments unpaid.

---

### 162. What is a bounded context?

A bounded context is an **explicit boundary within which a particular domain model, and its ubiquitous language, applies consistently**. Inside the boundary, every term has one precise meaning. Across boundaries, the same word can mean different things, and that is acceptable.

**"Loan" means different things in different contexts:**
| Bounded context | What "Loan" means | Key data / behaviour |
|---|---|---|
| **Origination** | An *application* being assessed | Applicant details, documents, credit score, approval workflow |
| **Collateral** | An *obligation secured by assets* | Pledged properties, valuations, coverage ratio, lien registration |
| **Servicing** | An *active account* | Schedule, repayments, interest accrual, outstanding balance |
| **Collections** | A *delinquent exposure* | Days past due, follow-up actions, restructuring proposals |
| **Accounting** | *GL balances* | Principal/interest receivable accounts, provisioning |

Forcing all of these into one giant `Loan` class (a single "enterprise data model") produces a 150-property entity that every team edits and nobody fully understands. **This is common in legacy EDMX systems.**

**How contexts relate (context map)**
- **Integration events:** Origination publishes `LoanApproved`, and Servicing creates its own `LoanAccount` model from it.
- **Anti-Corruption Layer (ACL):** a translation layer protecting your model from an external or legacy model. For example, a core banking adapter converts the vendor's cryptic codes and structures into your domain concepts so they do not leak into your code.
- **Shared kernel:** a small, jointly owned shared model (`Money`, `CustomerId`), kept minimal.
- **Customer/Supplier, Conformist, Published Language:** relationship styles between teams.

**Practical mapping:** a bounded context often becomes a **module** in a modular monolith (Q156) or a **service** in microservices, and it is ideally owned by **one team**. Note that a bounded context is a *model boundary*, not necessarily a deployment boundary.

---

### 163. What is the difference between domain services and application services?

| | Domain service | Application service / use-case handler |
|---|---|---|
| Layer | Domain | Application |
| Purpose | **Business logic** that does not naturally belong to a single entity or value object, often involving several aggregates | **Orchestrates a use case**: load aggregates, call domain logic, persist, publish events, handle transactions |
| Language | Ubiquitous language (`CollateralCoverageCalculator`, `InterestAccrualPolicy`) | Use-case names (`ApproveLoanHandler`, `PostRepaymentService`) |
| Dependencies | Domain objects only (pure, ideally stateless) | Repositories, Unit of Work, domain services, external service interfaces, current user, clock |
| Contains business rules? | **Yes** | **No**, it delegates rules to domain objects and services |
| Transactions, security, DTO mapping | No | **Yes** |
| Testing | Pure unit tests | Unit tests with fakes, or integration tests |

```csharp
// Domain service: business rule spanning Loan and Property aggregates
public sealed class CollateralCoveragePolicy
{
    private const decimal MinimumCoverage = 1.25m;
    public bool IsSufficient(Money loanAmount, IEnumerable<PropertyValuation> valuations)
    {
        var totalDistressValue = valuations.Sum(v => v.DistressValue.Amount);
        return totalDistressValue / loanAmount.Amount >= MinimumCoverage;
    }
}

// Application service: coordinates the use case, contains no business rules itself
public sealed class SanctionLoanHandler(
    ILoanRepository loans, IPropertyValuationReader valuations, CollateralCoveragePolicy policy,
    ICurrentUser user, IClock clock, IUnitOfWork uow)
{
    public async Task<Result> HandleAsync(int loanId, CancellationToken ct)
    {
        if (!user.HasPermission("loan.sanction")) return Result.Forbidden();
        var loan = await loans.GetAsync(loanId, ct);
        if (loan is null) return Result.NotFound();

        var latest = await valuations.GetLatestForLoanAsync(loanId, ct);  // latest valuation per property (Part 3 challenge)
        if (!policy.IsSufficient(loan.Principal, latest)) return Result.Failure("Insufficient collateral coverage.");

        loan.Sanction(user.UserName, clock.UtcNow);                         // entity rule: status transitions
        await uow.SaveChangesAsync(ct);
        return Result.Success();
    }
}
```

**Common mistakes**
- **Anaemic model + fat application services:** all rules live in `LoanService` and entities are data bags. This is the typical legacy pattern.
- **Domain services that call repositories or HTTP:** this pushes infrastructure into the domain. Load data in the application service and pass it in.
- Making everything a domain service. If logic belongs to one entity (`Loan.Approve`), put it on the entity.

---

### 164. How would you structure a large banking application to support multiple development teams?

The goal is to let several teams **work and release in parallel without breaking each other**, while protecting data integrity, security, and auditability.

**1. Split by business capability (bounded contexts), and align teams to them (Conway's Law)**
- Origination, Collateral, Servicing, Collections, Accounting/GL integration, Customer, plus generic capabilities (Identity, Notifications, Reporting).
- Each team **owns** one or more modules end to end: code, schema, tests, and on-call.

**2. Start as a modular monolith, with service extraction where justified (Q158)**
```
LoanPlatform.sln
├── src/
│   ├── Host/LoanPlatform.Api                 // composition root, middleware, auth, API versioning
│   ├── Modules/
│   │   ├── Origination/
│   │   │   ├── Origination.Domain
│   │   │   ├── Origination.Application
│   │   │   ├── Origination.Infrastructure    // OriginationDbContext → schema [origination]
│   │   │   └── Origination.Contracts         // public: integration events, query interfaces, DTOs
│   │   ├── Collateral/  ...                  // same structure
│   │   ├── Servicing/   ...
│   │   └── Collections/ ...
│   ├── BuildingBlocks/                       // outbox, event bus abstraction, Result, Money: small, stable
│   └── Integrations/CoreBanking.Adapter      // anti-corruption layer for the core banking system
└── tests/  (unit, integration per module, architecture tests, contract tests)
```

**3. Enforce boundaries technically, not just by agreement**
- Modules reference only each other's **`.Contracts`** projects. Use `internal` for everything else.
- A **separate schema and `DbContext` per module**, with no cross-schema joins or foreign keys across modules. Reporting uses a dedicated read model or data warehouse.
- **Architecture tests** in CI fail on forbidden references.
- **CODEOWNERS** so changes to a module require its team's review. Changes to shared building blocks require architecture review.

**4. Communication between modules/teams**
- **Asynchronous integration events** via an outbox for state changes (`LoanApproved` → Servicing creates the account).
- **Synchronous query interfaces** for read needs, kept minimal.
- **Versioned contracts**, with backward-compatible changes only. Use consumer-driven contract tests if modules become services.

**5. Delivery and DevOps**
- **Trunk-based development or short-lived branches**, with **feature flags** to merge incomplete work safely.
- CI runs only the affected modules' tests for fast feedback, plus a full regression before release.
- Independent **database migrations per module**, applied as reviewed, idempotent scripts.
- Blue/green or staged deployments, with automated smoke tests on critical flows (approve, disburse, post repayment).

**6. Cross-cutting standards owned by a platform/architecture group**
- Authentication/authorization (policy-based permissions, maker-checker for approvals), audit logging, structured logging with correlation IDs, OpenTelemetry tracing, error handling and `ProblemDetails`, API versioning, secrets management.
- **Architecture Decision Records (ADRs)** documenting key decisions and trade-offs.
- Shared **coding standards, analyzers, and templates** so new modules start consistently.

**7. Banking-specific concerns**
- **Data integrity:** money as `decimal` / a `Money` value object, idempotency for every financial command, reconciliation jobs, no hard deletes of financial records.
- **Compliance:** audit trails (who/what/when, before/after values), data retention, PII masking, role segregation (developers have no production data access by default).
- **Integration isolation:** core banking, credit bureau, and payment gateways behind anti-corruption adapters with timeouts, retries, circuit breakers, and fallbacks.

**8. Evolve incrementally.** For an existing legacy MVC/EF6 system, use the **strangler fig** approach. Carve out one capability at a time into a well-bounded module, route traffic to it, and retire the old code. Avoid a big-bang rewrite.

**Interview delivery:** structure the answer as **teams and boundaries → code structure → boundary enforcement → communication → delivery → governance → banking concerns**. That order shows you think beyond code organization.

---

## 33. Architecture styles and approaches

### 398. Architecture characteristics and trade-offs
Architecture characteristics (quality attributes, the "-ilities") are the non-functional qualities a system must have, such as availability, scalability, security and auditability. They decide the architecture style, because every style improves some of them at the cost of others.

**Three groups**
- **Operational:** availability, performance, scalability, elasticity, recoverability.
- **Structural:** maintainability, testability, extensibility, deployability.
- **Cross-cutting:** security, auditability, compliance, data integrity, observability.

**How they drive decisions**
1. **Find them.** Some are stated ("the repayment API must handle the month-end peak"). Others come from the domain: a bank never says "auditability", but every change to a loan must be traceable.
2. **Pick the top three.** You cannot maximize all of them. Mark Richards and Neal Ford call the result the "least worst architecture".
3. **Make them measurable.** "Fast" is not a requirement. "p95 under 300 ms at 200 requests per second" is.
4. **Protect them with fitness functions:** automated checks in CI, such as architecture tests (Q154), load tests and security scans.

| Banking need | Characteristic | Architecture consequence |
|---|---|---|
| Repayments posted exactly once | Data integrity | ACID transactions, idempotency keys, fewer network hops |
| Customer portal open 24/7 | Availability | Isolate the portal from back-office batch jobs |
| Month-end interest accrual | Scalability (batch) | Partitioned jobs, a separately scalable worker |
| Regulator asks "who changed this rate?" | Auditability | Audit tables, append-only history, maybe event sourcing (Q405) |
| Weekly releases for four teams | Deployability | Module boundaries, possibly separate services |

A **trade-off** is never free. Higher **availability** across services usually means **eventual consistency** (the CAP theorem during a network partition). Stronger **security** adds encryption and extra checks that cost latency. Finer-grained **deployability** adds network calls and makes integrity harder. The senior skill is to say which quality you are giving up and why the business accepts that.

**Pitfalls**
- Choosing microservices for "scalability" when the real bottleneck is one slow SQL query.
- Leaving out implicit needs (audit, data retention) and adding them late at high cost.
- Calling everything "high priority", which means nothing is.

**Interview tip:** start every architecture answer with "the key characteristics here are X, Y and Z". For a loan platform, that is usually data integrity, auditability and maintainability, ahead of extreme scalability.

---

### 399. Choosing an architecture style
The main styles are layered (n-tier), modular monolith, microkernel, event-driven, service-based, microservices and serverless. You choose by ranking the required characteristics, the domain's complexity and the team's size and operational maturity, not by fashion.

| Style | Shape | Strong at | Weak at | Details |
|---|---|---|---|---|
| **Layered / n-tier** | UI → business → data layers, one deployment | Simplicity, familiarity, low cost | Modularity, scaling parts separately | Q155 |
| **Modular monolith** | One deployment, modules by business capability | Integrity, simple operations, clear boundaries | Independent scaling and releases | Q156, Q158 |
| **Microkernel (plug-in)** | Stable core plus plug-ins | Extensibility, per-client customization | Core changes, plug-in contracts | Q406 |
| **Event-driven** | Components react to events through a broker | Decoupling, responsiveness, scale | Tracing the flow, consistency, debugging | Q404 |
| **Service-based** | A few coarse services (often 4–12), often one shared database | A pragmatic middle step, separate deploys | Fine-grained scaling, data isolation | Q400 |
| **Microservices** | Many small services, database per service | Team autonomy, independent scaling | Operational cost, distributed data | Q157, Q400 |
| **Serverless** | Functions and managed services, pay per use | Spiky or event-triggered work, low operations | Long-running work, cold starts, lock-in | Q407 |

Choose a **style** per system, not per company. Real systems are hybrids: a **modular monolith** for core loan servicing, **event-driven** integration for notifications and reporting, and a **serverless** function that processes uploaded bank statements. The style follows the top **architecture characteristics** (Q398).

**A practical decision path**
1. List the top characteristics and the constraints (budget, compliance, on-premises or cloud, skills).
2. Assess the domain. A simple CRUD back office fits layered. A rich domain with several teams fits a modular monolith with DDD (Q160).
3. Assess the organization. Microservices solve team scaling problems and need CI/CD, containers, tracing and on-call maturity (Q158, Q415).
4. Start with the simplest style that meets the characteristics. Record the decision in an ADR (Q414).
5. Revisit when a measured driver appears, for example one module needing ten times the throughput.

**Pitfalls**
- Copying the architecture of a big tech company with a fraction of its scale and staff.
- Mixing up code organization (Clean, Hexagonal, Vertical Slice: Q401, Q402) with deployment style. A modular monolith can use Clean Architecture inside each module.

**Senior answer:** "For a mid-size bank's loan platform I would start with a modular monolith, use events for integration with notifications and the general ledger, and keep service extraction as a later, measured option."

---

### 400. Monolith, distributed monolith, and microservices
A monolith is one deployable unit. Microservices are independently deployable services that each own their data. A distributed monolith looks like microservices but must still change and deploy together, so it has the costs of both and the benefits of neither.

| | Monolith (ideally modular) | Distributed monolith | Microservices |
|---|---|---|---|
| Deployment | One unit | Many units, released together | Independent |
| Data | One database (schemas per module) | Shared database or shared tables | Database per service |
| Communication | In-process calls | Long synchronous HTTP chains | Mostly asynchronous events, few sync calls |
| Failure | The whole process | Cascading across services | Isolated, with graceful degradation |
| Consistency | Local ACID | Broken ACID with no saga | Sagas, outbox, eventual consistency |
| Complexity | Low | Highest | High, but it buys autonomy |

**How to recognize a distributed monolith**
- **Lockstep releases:** adding a field to a loan needs coordinated deploys of four services.
- **Shared database:** Collections reads Servicing's tables directly.
- **Chatty synchronous chains:** Origination → Customer → Credit Scoring → Collateral → Pricing, all in one HTTP request.
- **Shared domain library:** a `Bank.Common.Domain` NuGet package that every service must upgrade together.
- **No single team** can ship a feature on its own.

Synchronous chains also multiply failure. If five services each have 99.9% **availability**, a request that needs all five succeeds about 99.5% of the time (0.999^5), roughly 3.6 hours of downtime a month instead of 43 minutes. This **temporal coupling** is why microservices prefer asynchronous messaging (Part 5, Q181).

**How teams end up there:** they split by technical layer ("data service", "validation service") instead of business capability, split before the boundaries were understood, or kept the shared database "for now".

**Ways out**
- Merge services that always change together back into one service or module. This is a legitimate fix.
- Give each service its own data, and replace shared tables with events or APIs (Q411).
- Replace synchronous chains with events and locally cached copies of reference data.
- Use contract tests and versioned contracts so services can deploy independently.

**Senior answer:** "A well-structured modular monolith beats a distributed monolith every time. I would only split when each service can be released, scaled and fail on its own."

**Legacy note:** splitting a legacy ASP.NET MVC application into services that all keep using the same SQL Server database is the most common route to a distributed monolith. Use the Strangler Fig approach (Q412) and move data ownership along with the code.

---

### 401. Hexagonal and Onion Architecture
Hexagonal Architecture (Ports and Adapters, Alistair Cockburn, 2005) puts the application core behind ports, with adapters for UI, database and external systems. Onion Architecture (Jeffrey Palermo, 2008) arranges the same idea as rings around the domain. Clean Architecture (2012) merges both.

**Hexagonal: ports and adapters**
- **Port:** an interface owned by the core that describes a conversation with the outside world.
- **Driving (primary) ports** are called by the outside: a use case such as `IApproveLoan`. The adapters are an API controller, a message consumer, a test.
- **Driven (secondary) ports** are called by the core: `ILoanRepository`, `ICreditBureau`. The adapters are EF Core, an HTTP client, a fake.
- The hexagon shape means "many sides, all equal". There is no "top" (UI) or "bottom" (database), and every external actor is just another adapter.

```csharp
// Core (Application): driven port
public interface ICreditBureau
{
    Task<CreditScore> GetScoreAsync(NationalId id, CancellationToken ct);
}

// Infrastructure: adapter that translates the vendor's model
public sealed class BureauHttpAdapter(HttpClient http) : ICreditBureau
{
    public async Task<CreditScore> GetScoreAsync(NationalId id, CancellationToken ct)
    {
        var dto = await http.GetFromJsonAsync<BureauResponse>($"scores/{id.Value}", ct);
        return new CreditScore(dto!.Score, dto.ReportDate);   // vendor fields stop here
    }
}
// Tests use FakeCreditBureau: the core cannot tell the difference
```

**Onion: rings around the domain**
```text
Domain model → Domain services → Application services → UI / Infrastructure / Tests
(innermost)                                                (outermost)
```
Interfaces are defined in the inner rings and implemented in the outer ring. The database is outside, not at the bottom, which reverses the classic n-tier dependency (Q155).

All three styles share one rule: dependencies point **inward**, and the core owns the abstractions (**Dependency Inversion**). Hexagonal talks about **ports** and adapters, Onion about rings, Clean about named layers (Entities, Use Cases, Interface Adapters, Frameworks). In a .NET solution they usually produce the same projects (Q151).

| | Hexagonal | Onion | Clean |
|---|---|---|---|
| Focus | Inside vs outside, symmetric adapters | Domain at the centre in rings | Explicit layers plus the Dependency Rule |
| Main vocabulary | Ports, adapters, driving/driven | Domain model, services, rings | Entities, use cases, interface adapters |

**Pitfalls**
- A port per database table, or `IRepository<T>` wrappers over EF Core that add nothing.
- Letting vendor DTOs (`BureauResponse`) leak past the adapter. The adapter is an anti-corruption layer.

**Interview tip:** say "they are the same idea with different emphasis". Then show that you know the real value: swapping the credit bureau vendor or testing loan approval without HTTP only touches an adapter.

---

### 402. Vertical Slice Architecture
Vertical Slice Architecture (popularized by Jimmy Bogard) organizes code by feature: each request, such as `ApproveLoan`, is one slice containing its endpoint, validation, handler and data access. Clean Architecture organizes code by technical layer. VSA minimizes coupling between slices rather than between layers.

**Idea:** "add or change a feature in one place". Every slice can choose its own approach. A simple query can use Dapper. A complex command can use a rich domain model.

```csharp
// Features/Loans/ApproveLoan.cs: the whole feature in one file or folder
public static class ApproveLoan
{
    public sealed record Command(Guid LoanId, string ApprovedBy);

    public static void Map(IEndpointRouteBuilder app) =>
        app.MapPost("/loans/{id:guid}/approve", async (Guid id, ApproveRequest req, LoanDbContext db,
            TimeProvider clock, CancellationToken ct) =>
        {
            var loan = await db.Loans.FindAsync([id], ct);
            if (loan is null) return Results.NotFound();
            loan.Approve(req.ApprovedBy, clock.GetUtcNow().UtcDateTime);   // rules still live in the domain
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization("LoanApprover");
}
```

| | Clean Architecture | Vertical Slice |
|---|---|---|
| Organized by | Layer (Domain, Application, Infrastructure, Api) | Feature (`ApproveLoan`, `GetLoanSchedule`) |
| A new feature touches | Several projects and folders | One folder |
| Abstractions | Repositories and ports everywhere | Only where a slice needs them; `DbContext` used directly |
| Shared code | Encouraged through layers | Deliberately limited; duplication accepted until a pattern is clear |
| Risk | Ceremony and indirection for simple CRUD | Business rules duplicated across slices |

Each slice is usually a **command** or **query** (CQRS, Q146), often dispatched through MediatR or plain endpoints (Q145). The main risk is an **anaemic domain**: rules copied into each handler. The fix is to push shared invariants into domain entities (Q161), as `loan.Approve()` does above.

**When VSA fits:** many independent features, read-heavy back offices, teams that keep adding screens and reports. **When Clean fits better:** a rich, shared domain model with strict rules, such as interest calculation and repayment allocation, used by many entry points.

**Senior answer:** they combine well. In a modular monolith (Q156), each module (Origination, Collateral) can use vertical slices for its use cases and a small, pure domain model for its invariants. Clean's dependency direction still applies: slices depend on the domain, never the reverse.

**Legacy note:** feature folders are an easy first step in a legacy ASP.NET MVC application. Grouping by feature instead of `Controllers/`, `Services/` and `Repositories/` makes ownership clear before any deeper refactoring.

---

### 403. SOA vs microservices
Service-Oriented Architecture (SOA) builds enterprise systems from reusable, shared services connected through central integration, often an Enterprise Service Bus with a canonical data model. Microservices are smaller, independently deployable services that own their data and use simple transports.

| | SOA (classic enterprise) | Microservices |
|---|---|---|
| Goal | **Reuse** and integration across the enterprise | **Independent change** and team autonomy |
| Scope | Enterprise-wide services (Customer, Account) shared by many apps | One bounded context per service (Q162) |
| Integration | **ESB** with routing, transformation and orchestration inside the bus | "Smart endpoints, dumb pipes": HTTP, gRPC, a simple broker |
| Contracts | SOAP/WSDL, WS-* standards, a canonical data model | REST/JSON, gRPC, events; each context owns its model |
| Data | Services often share large databases | Database per service |
| Governance | Central architecture team and standards | Decentralized within guardrails |
| Deployment | Often large and coordinated | Independent, automated CI/CD |

The **ESB** is the defining difference. In SOA, business logic often moves into the bus (routing rules, transformations), so one central team becomes a bottleneck. Microservices keep logic in the services and keep the pipes simple. A **canonical data model** ("one Customer schema for the bank") sounds tidy but couples every system to the same changes. Microservices accept different models per context and translate at the edges.

**Banking reality**
- Many banks still run an ESB or integration layer in front of the core banking system (IBM, MuleSoft, Microsoft BizTalk Server). A new loan platform often calls core banking through it.
- Microsoft points BizTalk users to **Azure Integration Services** (Logic Apps, Service Bus, API Management, Event Grid).
- Wrap the ESB or SOAP endpoint in an **anti-corruption adapter** (Q401, Part 5, Q194) so its contracts do not leak into your domain.

```csharp
// Legacy SOAP service behind a port: the domain never sees the WSDL types
public sealed class CoreBankingSoapAdapter(CoreBankingServiceClient soap) : ICoreBanking
{
    public async Task<PostingResult> CreditAsync(AccountNo acc, Money amount, string reference)
    {
        var r = await soap.PostCreditAsync(new PostCreditRequest
            { Account = acc.Value, Amount = amount.Amount, Currency = amount.Currency, Ref = reference });
        return r.Status == "00" ? PostingResult.Ok(r.TxnId) : PostingResult.Failed(r.Status);
    }
}
```
(`CoreBankingServiceClient` stands for a proxy generated by `dotnet-svcutil`.)

**What SOA got right:** service contracts, business-aligned services, reuse of genuinely shared capabilities. Microservices keep those ideas and drop the central bus and shared data.

**Pitfalls**
- Calling a set of web services around one shared database "microservices".
- Rebuilding an ESB as a "smart" API gateway full of business rules (Q408).

**Interview tip:** describe microservices as "SOA done with bounded contexts, owned data and dumb pipes". Show respect for existing SOA estates: in banks you will integrate with them for years.

---

### 404. Event-driven architecture
In event-driven architecture, components communicate by publishing facts that have happened, such as `LoanApproved`, to a broker, and other components react asynchronously. In choreography each service reacts to events on its own. In orchestration a central coordinator sends commands and tracks the workflow.

**Kinds of events (Martin Fowler's categories)**
- **Event notification:** "`LoanApproved`, id 42". Consumers call back for details if they need them.
- **Event-carried state transfer:** the event carries the data (amount, customer, schedule), so consumers keep a local copy and need no call back.
- **Event sourcing:** events are the system of record (Q405).

Domain events stay inside a module or service. **Integration events** cross boundaries and are versioned public contracts. Publish them reliably with the **Outbox** (Part 5, Q189), and make consumers idempotent because delivery is at least once (Part 5, Q188).

**Choreography vs orchestration**
```text
Choreography:  Loan --LoanApproved--> Collateral --CollateralPledged--> Disbursement --LoanDisbursed--> Notifications
Orchestration: DisbursementSaga --PledgeCollateral--> Collateral
               DisbursementSaga --CreditAccount-->    CoreBankingAdapter   (each replies; the saga stores state)
```

| | Choreography | Orchestration |
|---|---|---|
| Control | Distributed; each service knows its own reaction | Central process manager or state machine |
| Coupling | Loose; the publisher does not know its consumers | The orchestrator knows every participant |
| Visibility | The flow is implicit and spread across services | One place answers "where is disbursement 42?" |
| Failure handling | Every service handles compensation itself | Central timeouts and compensations |
| Best for | Simple fan-out: notifications, audit, reporting | Multi-step money flows with compensation |

**Choreography** suits side effects. When `RepaymentPosted` is published, Notifications sends an SMS, Reporting updates its read model and Collections closes an overdue case, and none of them needs the others. **Orchestration** suits flows where order, timeouts and compensation matter, such as disbursement (Q159, Part 5, Q192). Most systems use both.

**Where EDA helps:** decoupling slow or unreliable consumers, absorbing peaks (month-end repayment files queue up instead of failing), and building audit trails and read models.

**Pitfalls**
- **Event spaghetti:** long choreographed chains that nobody can follow. Add correlation IDs, distributed tracing (OpenTelemetry) and an event catalogue.
- Using events for request/response questions, such as "is this customer eligible?". That is a query and belongs in a synchronous call (Part 5, Q181).
- Treating eventual consistency as a technical detail. The business must accept that the portal can show "pending" for a few seconds.

**Senior answer:** "I use choreography for notifications and projections, and an orchestrated saga with persisted state for anything that moves money."

---

### 405. Event Sourcing
Event Sourcing stores every change to an aggregate as an immutable, append-only sequence of domain events and rebuilds current state by replaying them. It pairs naturally with CQRS because an event stream is a poor query model, so projections build the read side.

Instead of `UPDATE Loans SET Outstanding = ...`, the write side appends `RepaymentPosted` to the loan's **event stream**. The stream is the **source of truth**; balances and statuses are derived. Each append checks the **expected stream version**, which gives optimistic concurrency per aggregate (Q161).

```csharp
public sealed class LoanAccount
{
    private readonly List<object> _pending = [];
    public Guid Id { get; private set; }
    public decimal Outstanding { get; private set; }
    public int Version { get; private set; }

    public static LoanAccount Rehydrate(IEnumerable<object> history)
    {
        var loan = new LoanAccount();
        foreach (var e in history) { loan.Apply(e); loan.Version++; }
        return loan;
    }

    public void PostRepayment(decimal amount, DateOnly paidOn)
    {
        if (amount <= 0) throw new DomainException("Repayment must be positive.");
        Raise(new RepaymentPosted(Id, amount, paidOn));
    }

    private void Raise(object e) { Apply(e); _pending.Add(e); }
    private void Apply(object e)
    {
        switch (e)
        {
            case LoanDisbursed d: Id = d.LoanId; Outstanding = d.Principal; break;
            case RepaymentPosted r: Outstanding -= r.Amount; break;
        }
    }
}
// store.AppendAsync($"loan-{id}", expectedVersion: loan.Version, pendingEvents)
```

**Key mechanics**
- **Projections:** subscribers that turn events into read models (loan summary table, arrears report, GL postings). Inline projections update in the same transaction; async ones are eventually consistent. A new report can be built by **replaying history from the start**, with no data migration. This is why it combines with CQRS (Q146, level 3).
- **Snapshots:** periodically save the derived state (for example every 200 events) so a 20-year mortgage with daily accrual events loads as snapshot + recent events. A snapshot is a cache, never the source of truth.
- **Event versioning:** stored events are never edited. Add optional fields with defaults, use **upcasters** that convert `RepaymentPostedV1` to V2 on read, or introduce a new event type. Mistakes are fixed with compensating events such as `RepaymentReversed`.
- **Tooling:** Marten (PostgreSQL), EventStoreDB (now KurrentDB), or a SQL Server table with a unique `(StreamId, Version)` key.

**Why it fits ledgers:** an accounting ledger is already event-sourced. Journal entries are appended, never updated, and balances are derived. You get a complete audit trail, temporal queries ("outstanding balance on 31 March as known on 2 April"), and the ability to replay events to diagnose an interest calculation bug.

**Pitfalls**
- Events are a permanent contract; poor event design is expensive to undo.
- Read models lag, so the UI must handle "saved but not yet visible".
- Right-to-erasure conflicts with immutability (crypto-shredding of personal data is the usual answer).
- Querying across aggregates needs projections; ad hoc SQL on the event table is painful.

**Senior answer:** "I would use Event Sourcing for the ledger or repayment posting core, where history is the business. For most of a loan system, state tables plus history tables (Part 6, Q203) and outbox events (Part 5, Q189) give most of the audit benefit at a fraction of the complexity."

---

### 406. Microkernel (plug-in) architecture
The microkernel architecture has a small, stable core system that provides shared services and a plug-in contract, while optional features live in separate plug-in modules discovered at startup or runtime, so new behaviour is added without changing the core.

**Parts**
- **Core system:** the minimum to run (loan lifecycle, persistence, security, workflow).
- **Plug-in contract:** interfaces and DTOs in their own assembly, versioned like a public API.
- **Registry:** how the core finds plug-ins (DI registration, configuration, a plug-in folder).
- **Plug-ins:** independent modules that implement the contract.

**Banking uses:** interest calculation methods (flat, reducing balance, EMI), loan product rules, central-bank regulatory report plug-ins, payment channel adapters, and credit scoring providers. It is common in a packaged LMS sold to several banks: each client gets its own plug-ins instead of a forked codebase.

```csharp
public interface IInterestCalculator
{
    IReadOnlyList<Installment> BuildSchedule(LoanTerms terms);
}

// Compile-time plug-ins with .NET 8 keyed services
builder.Services.AddKeyedSingleton<IInterestCalculator, FlatInterestCalculator>("FLAT");
builder.Services.AddKeyedSingleton<IInterestCalculator, ReducingBalanceCalculator>("REDUCING");

public sealed class ScheduleService(IServiceProvider sp)
{
    public IReadOnlyList<Installment> Build(LoanProduct p, LoanTerms t) =>
        sp.GetRequiredKeyedService<IInterestCalculator>(p.InterestMethod).BuildSchedule(t);
}

// Runtime plug-ins: load report DLLs from a folder
foreach (var path in Directory.GetFiles(pluginDir, "*.Reports.dll"))
{
    var asm = new PluginLoadContext(path).LoadFromAssemblyPath(path); // AssemblyLoadContext + AssemblyDependencyResolver
    foreach (var t in asm.GetTypes().Where(t => typeof(IReportPlugin).IsAssignableFrom(t) && !t.IsAbstract))
        builder.Services.AddSingleton(typeof(IReportPlugin), t);
}
```

The main design work is the **plug-in contract**. It must stay small and stable. The contract assembly must be loaded once, in the default context. If each `AssemblyLoadContext` loads its own copy, the plug-in's `IReportPlugin` is a different type and the cast fails.

**Pitfalls**
- **No sandbox:** .NET Core has no Code Access Security or AppDomains, so a plug-in runs with full trust. Load only signed, reviewed assemblies.
- Dependency version conflicts between plug-ins; unloading needs collectible contexts and is fragile.
- Calculation plug-ins in banking need the same change control and regression tests as core code.

**Trade-offs:** most "pluggable" requirements are met by the Strategy pattern (Q141) behind Open/Closed design (Q130), plus product configuration in the database. Choose runtime assembly loading only when plug-ins are built or released independently of the core, for example by a client's own team.

**Legacy note:** .NET Framework apps used MEF (`System.ComponentModel.Composition`) and AppDomains for isolation. In modern .NET use DI, `AssemblyLoadContext`, or `System.Composition`.

---

### 407. Serverless architecture
Serverless means running code as event-triggered functions or managed services where the provider runs the servers, scales automatically (often to zero) and bills per execution. It suits spiky, short, event-driven work and suits steady high load or long, latency-critical requests poorly.

**Azure Functions basics:** a function has one **trigger** (HTTP, Timer, Service Bus, Queue, Blob, Event Grid) and optional input and output **bindings**. Use the **isolated worker model** for .NET; support for the in-process model ended in November 2026.

```csharp
public sealed class OverdueReminders(IReminderService reminders)
{
    [Function("OverdueReminders")]
    public Task Run([TimerTrigger("0 0 6 * * *")] TimerInfo timer, CancellationToken ct) =>
        reminders.SendDueRemindersAsync(ct);   // daily at 06:00 UTC
}
```

| Plan | Scale to zero | Cold start | Notes |
|---|---|---|---|
| Consumption | Yes | Yes | Default timeout 5 min, max 10 min |
| Flex Consumption | Yes | Reduced with always-ready instances | VNet support, per-instance memory choice |
| Premium | No | Pre-warmed instances | Higher fixed cost |
| Dedicated (App Service) | No | No | Pay for the plan |

**Cold starts:** after idle time, the first request waits while an instance starts and loads your app, often seconds for .NET. Mitigate with pre-warmed or always-ready instances, a small package, and light startup code. AWS Lambda offers provisioned concurrency and SnapStart for .NET.

**Durable Functions** add stateful workflows: an orchestrator calls activities, waits for external events and sets timers. The orchestrator replays its history (event sourcing, Q405), so it must be **deterministic**: use `context.CurrentUtcDateTime`, never `DateTime.UtcNow`, and do no I/O directly. Patterns include chaining, fan-out/fan-in, and human approval with a timeout, for example a loan approval that escalates after three days.

**Cost model:** Consumption bills per execution and memory-time (GB-seconds), with a monthly free grant. That is very cheap for low or bursty volume. At constant load, an App Service plan or containers is usually cheaper and more predictable. Also count storage transactions, networking and Application Insights.

Queue and Service Bus triggers deliver **at least once** and retry on failure, and a restarted host can rerun a function. So any function that touches money must be **idempotent** (Part 6, Q227).

**Good fit:** overdue reminders (Part 6, Q225), OCR of KYC documents on blob upload, payment gateway webhooks, notification consumers.

**Poor fit**
- The core repayment-posting API with steady traffic and strict p99 latency.
- End-of-day interest accrual for millions of loans in one run (use a worker service or Durable fan-out).
- Heavy SQL Server use: rapid scale-out can exhaust connections.
- Banks that require on-premises hosting, or teams that need easy local debugging.

**Interview tip:** say "serverless for the edges, not the core". It shows judgement.

---

### 408. API gateway and Backend for Frontend
An API gateway is a single entry point in front of backend services that routes requests and handles edge concerns such as authentication, rate limiting and TLS. A Backend for Frontend (BFF) is a separate backend per client type, shaped for that one client.

**Gateway responsibilities:** routing and path rewriting, TLS termination, JWT validation, rate limiting and quotas (Part 5, Q173), IP allow-lists, request size limits, caching, correlation IDs, and API versioning. Keep **business logic out of the gateway**; it belongs in services.

| Option | Type | Good for |
|---|---|---|
| Azure API Management | Managed service with XML policies, products, subscription keys, developer portal | Partner and open banking APIs, external consumers, analytics |
| YARP | .NET reverse-proxy library hosted in ASP.NET Core | Code-level control, internal gateway, Strangler Fig (Part 11, Exercise 2) |
| Azure Application Gateway / Front Door | L7 load balancer + WAF | Edge protection, not API management |
| Ocelot, Kong, AWS API Gateway | Other gateways | Existing estates |

```csharp
builder.Services.AddReverseProxy()
    .LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"));
app.UseAuthentication(); app.UseAuthorization(); app.UseRateLimiter();
app.MapReverseProxy();
```
```json
{
  "ReverseProxy": {
    "Routes": {
      "loans": {
        "ClusterId": "servicing",
        "AuthorizationPolicy": "BranchStaff",
        "Match": { "Path": "/api/loans/{**catch-all}" }
      }
    },
    "Clusters": {
      "servicing": {
        "Destinations": { "d1": { "Address": "https://servicing.internal/" } }
      }
    }
  }
}
```

The difference is scope. A general **API gateway** serves all clients with generic edge concerns. A **Backend for Frontend** serves one client experience and may combine several downstream calls into one response, for example a mobile "my loan" screen that needs balance, next installment and collateral status in one round trip.

**Why BFF**
- The mobile app, the branch staff portal and partner APIs need different data shapes, authentication flows and release cycles.
- The front-end team owns its BFF and changes it without negotiating a shared API.
- **Security BFF:** the BFF keeps OAuth tokens on the server and gives the SPA an HTTP-only cookie, so no token is exposed to JavaScript (Part 12, Q362; Duende.BFF implements this).

**Pitfalls**
- The gateway becomes a bottleneck or single point of failure: run several instances and monitor latency.
- Business rules creep into the gateway or get duplicated across BFFs.
- Every hop adds latency, and retries at the gateway plus the service multiply load (Q409).

**Senior answer:** "For a modular monolith, a WAF plus the app's own middleware is often enough. I add Azure API Management when we publish APIs to partners, YARP when I need a programmable internal proxy, and a BFF per channel only when the channels really diverge."

---

### 409. Resilience patterns
Resilience patterns stop one failing dependency from taking a service down: retry handles transient faults, timeout bounds waiting, circuit breaker fails fast while a dependency is unhealthy, bulkhead isolates resources, and fallback returns a degraded but safe result.

| Pattern | Problem solved | Banking example |
|---|---|---|
| **Retry** (backoff + jitter) | Short network blips, 503, 429 | Re-query the credit bureau score |
| **Timeout** | Slow calls holding threads and connections | 3 s per attempt to core banking |
| **Circuit breaker** | Hammering a dependency that is down | Stop calling the SMS gateway for 30 s |
| **Bulkhead** | One slow dependency exhausting shared capacity | At most 20 concurrent bureau calls |
| **Fallback** | No answer available | Route the application to manual review |

A **circuit breaker** has three states. **Closed** passes calls and counts failures. **Open** rejects calls immediately for the break duration. **Half-open** lets a trial call through to decide whether to close again.

In .NET 8+ use **Polly v8** `ResiliencePipeline`s. `Microsoft.Extensions.Http.Resilience` adds them to `HttpClient`: `AddStandardResilienceHandler()` chains rate limiter, total timeout, retry, circuit breaker and attempt timeout with sensible defaults (HTTP examples: Part 5, Q174 and Q175). For non-HTTP calls, register a named pipeline:

```csharp
builder.Services.AddResiliencePipeline<string, ScoreResult>("credit-bureau", b => b
    .AddFallback(new FallbackStrategyOptions<ScoreResult>
    {
        ShouldHandle = new PredicateBuilder<ScoreResult>()
            .Handle<BrokenCircuitException>().Handle<TimeoutRejectedException>().Handle<HttpRequestException>(),
        FallbackAction = _ => Outcome.FromResultAsValueTask(ScoreResult.ManualReview)
    })
    .AddConcurrencyLimiter(permitLimit: 20, queueLimit: 10)   // bulkhead, Polly.RateLimiting
    .AddTimeout(TimeSpan.FromSeconds(10))                     // total
    .AddRetry(new RetryStrategyOptions<ScoreResult>
        { MaxRetryAttempts = 2, BackoffType = DelayBackoffType.Exponential, UseJitter = true })
    .AddCircuitBreaker(new CircuitBreakerStrategyOptions<ScoreResult>
        { FailureRatio = 0.5, MinimumThroughput = 10, BreakDuration = TimeSpan.FromSeconds(30) })
    .AddTimeout(TimeSpan.FromSeconds(3)));                    // per attempt

// usage: provider.GetPipeline<ScoreResult>("credit-bureau").ExecuteAsync(ct => client.GetScoreAsync(id, ct), ct)
```

Order matters: the first strategy added is the outermost. Fallback wraps everything, the total timeout caps all retries, and the per-attempt timeout sits innermost.

**Idempotency is the precondition for retry.** A timed-out `POST /disbursements` may already have credited the customer. Retry only idempotent operations or requests carrying an **idempotency key** (Part 5, Q167 and Q176). Otherwise mark the transaction as unknown and run a status enquiry (Part 5, Q194). `DisableForUnsafeHttpMethods()` turns off automatic retries for POST, PUT, PATCH and DELETE.

**Pitfalls**
- Retrying at every layer (gateway, mesh, service, client): three retries at three layers turns one failure into 27 calls.
- A fallback that hides data problems, such as a cached balance shown as current. Fallbacks must be safe for the business.
- Breakers without alerts. An open circuit to core banking is an incident, not a log line.

**Legacy note:** Polly v7 used `Policy.Handle<...>().WaitAndRetryAsync(...)` and `PolicyWrap`. The v8 API is different, so migrate deliberately.

---

### 410. Service mesh and sidecar
A service mesh is an infrastructure layer that manages service-to-service traffic, adding mTLS, retries, traffic shifting and telemetry without code changes. It usually relies on the sidecar pattern: a helper proxy container deployed next to each service instance.

The **sidecar pattern** puts a helper process in the same pod as the application, sharing its network and lifecycle. Examples are an Envoy proxy, a log shipper, or the Dapr runtime. A mesh has a **data plane** (the proxies that carry traffic) and a **control plane** that configures them and issues certificates.

**What a mesh provides**
- **mTLS everywhere:** each service gets a workload identity and certificate, rotated automatically. This supports zero-trust and "encryption in transit" requirements from regulators.
- **Traffic management:** canary releases (5% of traffic to `repayments-v2`), retries, timeouts, fault injection.
- **Observability:** request rates, errors and latency per service pair. Apps still have to propagate trace headers (OpenTelemetry).
- **Policy:** "only the Collections service may call the Customer service".

Products: **Istio** (Envoy sidecars, plus a sidecar-less ambient mode), **Linkerd**, and the Istio-based add-on for AKS.

```yaml
apiVersion: security.istio.io/v1
kind: PeerAuthentication
metadata:
  name: default
  namespace: lending
spec:
  mtls:
    mode: STRICT
```

**Dapr** is also a sidecar, but it targets application concerns rather than network ones. The app calls its local sidecar over HTTP or gRPC for **building blocks**: service invocation (with mTLS), pub/sub, state stores, bindings, secrets, workflows and actors. Swapping RabbitMQ for Azure Service Bus becomes a component configuration change. Azure Container Apps has Dapr built in.

| | Service mesh | Dapr | In-process libraries |
|---|---|---|---|
| Layer | Network (L4/L7) | Application APIs | Application code |
| Code changes | None | Calls the Dapr API or SDK | Polly, OpenTelemetry, MassTransit |
| Typical host | Kubernetes | Kubernetes, Container Apps | Anywhere |

**When it is overkill**
- A monolith or modular monolith (Q156), or a handful of services on App Service.
- No Kubernetes and platform skills on the team: a mesh is another distributed system to upgrade and debug.
- Every pod pays CPU and memory for its proxy, and every hop adds latency.

**Pitfalls:** retries configured in both the mesh and Polly multiply load (Q409). Teams also assume the mesh handles business idempotency; it does not.

**Senior answer:** "With 20+ services on Kubernetes and a regulatory need for mTLS and per-service policy, a mesh pays for itself. Below that, TLS, managed identities, Polly and OpenTelemetry in the app give most of the value with far less operational cost."

---

### 411. Service boundaries and data ownership
Decompose by business capability and bounded context, not by technical layer or by entity: each service owns one capability end to end, is the only writer of its data (database per service), and shares that data only through APIs or events.

**Heuristics for finding boundaries**
- **Business capabilities:** what the bank *does* (originate loans, value collateral, service repayments, collect arrears, notify customers). These change slowly, unlike org charts or screens.
- **Bounded contexts (Q162):** where the meaning of "Loan" changes, a boundary probably belongs.
- **Transactional boundaries:** data that must change atomically (installments, balance and GL posting for one repayment) belongs in one service. If a split needs a distributed transaction for a core use case, the split is wrong.
- **Change cadence and team ownership:** things that change together and are owned by one team stay together (Q415).
- **Different non-functional needs:** a public payment API with month-end peaks vs a back-office approval workflow (Q158).

**Wrong-boundary smells:** entity services (`CustomerService`, `LoanService`) that every flow calls; **chatty** synchronous chains (Origination → Customer → Collateral → Scoring for one screen); services that must deploy together; two services writing the same table. That is a distributed monolith (Q400).

Data ownership is the hardest rule. With **database per service**, only the owning service reads or writes its tables, so it can change its schema freely. Other services keep a **local read model** built from integration events, or call the owner's API. A **shared database** couples every service to one schema and one release train.

| Option | Coupling | When |
|---|---|---|
| Database per service | Lowest | Independent teams and scaling |
| Schema per service, same server | Low, if no cross-schema joins | Modular monolith, early extraction (Q156) |
| Shared tables | High | Never as a target, only during migration |

**Getting data you do not own**
- **Events + local copy:** Servicing subscribes to `LoanApproved` and stores the fields it needs. Published via an outbox (Part 5, Q189), eventually consistent (Part 5, Q190).
- **API composition:** a gateway or BFF calls two services for one screen (Q408). Fine for low volume, adds latency and failure points.
- **Reporting:** portfolio and regulatory reports come from a warehouse or reporting store fed by events or CDC, never from cross-service joins (Part 13, Q388).
- **Cross-service workflows:** a saga, not a distributed transaction (Part 5, Q192).

**Pitfalls**
- Splitting by entity instead of capability.
- Splitting before the domain is understood. Moving code between modules is cheap; moving data between services is not.
- Many tiny services per small team: operational cost without autonomy.

**Senior answer:** "I find boundaries in a modular monolith first: separate schemas, no cross-module joins, events between modules. When a module has a real driver to leave, such as scaling or team autonomy, its data ownership is already clean, so extraction is mostly deployment work."

---

### 412. Strangler Fig pattern
The Strangler Fig pattern (named by Martin Fowler) replaces a legacy system gradually: a facade in front of it routes each migrated capability to new code and everything else to the old system, until the legacy system handles nothing and can be retired.

The alternative, a **big-bang rewrite**, freezes features for months and loses undocumented business rules (interest rounding, penalty edge cases). Strangling keeps the system live and makes every step **reversible**.

**Applying it to a legacy MVC 5 loan system** (full exercise in Part 11, Exercise 2; framework migration details in Part 2, Q84)
1. **Put a facade in front:** a new ASP.NET Core app with **YARP** proxies every request to the MVC 5 app. Users see no change.
2. **Pick a slice:** a capability with clear value and few dependencies, such as collateral valuation or reports. Add characterization tests for its current behaviour.
3. **Build it in the new app**, behind an **anti-corruption layer** so the legacy model does not leak into new code.
4. **Route that path to the new code**, with a feature flag or canary branches. Rollback is a routing change.
5. **Retire** the legacy code for that slice. Repeat. Remove the proxy at the end.

```json
"ReverseProxy": {
  "Routes": {
    "legacy-fallback": {
      "ClusterId": "legacyMvc",
      "Match": { "Path": "{**catch-all}" },
      "Order": 1000
    }
  },
  "Clusters": {
    "legacyMvc": {
      "Destinations": { "mvc5": { "Address": "https://loans-legacy.internal/" } }
    }
  }
}
```
Migrated controllers (for example `/collateral/*`) are mapped normally. The catch-all route has a high `Order`, so it only matches what the new app does not handle yet. `Microsoft.AspNetCore.SystemWebAdapters` can share authentication and session between the two apps.

The **anti-corruption layer** translates the legacy model into the new domain model, so codes like `STS = 'A3'` or a 150-column `tbl_Loan` stay inside one adapter. During transition both apps often share the database, so schema changes must follow **expand/contract** (Part 7, Q264).

```csharp
public sealed class LegacyLoanAdapter(LegacyDbContext db) : ILoanStatusReader
{
    public async Task<LoanStatus> GetStatusAsync(LoanId id, CancellationToken ct)
    {
        var row = await db.TblLoan.AsNoTracking()
            .SingleAsync(l => l.LoanNo == id.Value, ct);
        return row.Sts switch
        {
            "A1" or "A3" => LoanStatus.Active,
            "C"          => LoanStatus.Closed,
            "W"          => LoanStatus.WrittenOff,
            _ => throw new UnknownLegacyStatusException(row.Sts)
        };
    }
}
```

**Pitfalls**
- Never finishing: two systems run forever. Agree a retirement plan per slice.
- Migrating a slice with heavy shared state first (core repayment posting) instead of an edge capability.
- Changing backend, UI and data model at once. Change one dimension per step.

**Interview tip:** describe the facade, the first slice and how you would roll back. That shows you have thought about risk, not only target state.

---

### 413. Twelve-Factor and cloud-native
The Twelve-Factor App, published by Heroku engineers in 2011, is a set of rules for building services that run well on cloud platforms: config in the environment, stateless processes, logs as event streams, fast disposability. Cloud-native extends this to containers, orchestration and automation.

**The factors mapped to ASP.NET Core**
| Factor | Rule | ASP.NET Core practice |
|---|---|---|
| I Codebase | One repo, many deploys | One pipeline per deployable |
| II Dependencies | Declare explicitly | NuGet `PackageReference`, lock files, no GAC |
| III Config | In the environment | `IConfiguration`, env vars, Key Vault, Options pattern (Part 2, Q74) |
| IV Backing services | Attached resources | SQL Server, Redis, RabbitMQ via connection strings |
| V Build, release, run | Separate stages | Build one image once, promote it with per-environment config |
| VI Processes | Stateless | No in-memory session; distributed cache, data in SQL |
| VII Port binding | Self-contained | Kestrel listens on a port, no IIS required |
| VIII Concurrency | Scale out | More instances or pods, not bigger servers |
| IX Disposability | Fast start, graceful stop | `IHostApplicationLifetime`, cancellation tokens |
| X Dev/prod parity | Keep them similar | Docker, Testcontainers |
| XI Logs | Event streams | `ILogger` to stdout, collected centrally (Part 2, Q83) |
| XII Admin processes | One-off tasks | Migrations as a separate job (Part 8, Q295) |

**Disposability** matters for money. On `SIGTERM`, the host stops accepting requests and waits `HostOptions.ShutdownTimeout` (30 seconds by default since .NET 6) for in-flight work. A `BackgroundService` posting repayments must honour its `stoppingToken` and keep each batch idempotent, so a killed pod never leaves half a posting (Part 2, Q82).

**Health checks** tell the orchestrator what to do with an instance:
```csharp
builder.Services.AddHealthChecks()
    .AddDbContextCheck<LoansDbContext>(tags: ["ready"]);

app.MapHealthChecks("/health/live", new() { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new() { Predicate = c => c.Tags.Contains("ready") });
```
Liveness says "the process works; do not restart me". Readiness says "my dependencies work; send me traffic". Never put the database in liveness, or a database blip restarts every pod.

**Cloud-native**, in the CNCF definition, means systems built for dynamic environments: **containers**, **orchestration** (Kubernetes, Azure Container Apps), microservices where justified, immutable infrastructure, declarative configuration, and strong observability (OpenTelemetry). It describes how software is built and run, not where it is hosted.

**Legacy note:** a typical MVC 5 app breaks several factors: `web.config` transforms per environment (III, V), in-process session and IIS affinity (VI), log files on local disk (XI), and manual SQL scripts run on deployment day (XII). Fixing these is worth doing even if the app stays on IIS.

**Trade-offs:** strict statelessness and external config add infrastructure (Redis, Key Vault). For a single internal app on two IIS servers, apply the factors that pay off (config, logs, stateless) without moving to Kubernetes.

---

### 414. ADRs and the C4 model
An Architecture Decision Record (ADR) is a short, versioned document capturing one significant decision: its context, the decision, and its consequences. The C4 model (Simon Brown) documents the architecture as four zoom levels: Context, Containers, Components and Code.

**Why ADRs:** a year later, nobody remembers why repayments are posted through a queue or why the bank chose a modular monolith. Without the reasoning, people repeat old debates or undo decisions without knowing the constraints. ADRs record **why**, not only **what**.

**ADR practice**
- One decision per file, numbered, kept in the repo (`docs/adr/0007-...md`) and reviewed in pull requests: **docs as code**.
- **Immutable once accepted.** To change a decision, write a new ADR that **supersedes** the old one.
- Write ADRs for decisions that are expensive to reverse: architecture style, database, messaging, auth, tenancy model. Not for library choices with no lasting impact.
- Format popularised by Michael Nygard: Title, Status, Context, Decision, Consequences.

```text
ADR-0007: Post repayments asynchronously through a queue
Status: Accepted (2026-03-14)
Context: Month-end repayment files (80k rows) time out the HTTP API
  and block branch users. Posting must be idempotent and auditable.
Decision: The API validates and stores the file, then publishes
  RepaymentBatchReceived. A worker posts rows idempotently by
  PaymentReference, using the outbox for events.
Consequences: + no timeouts, retryable, scalable workers.
  - Status is eventually consistent; UI needs a progress view.
  - Adds RabbitMQ to operate and monitor.
Alternatives: bigger timeouts (rejected), stored procedure batch job.
```

**The C4 model** gives each audience the right level of detail:
| Level | Shows | Audience |
|---|---|---|
| 1 System Context | The loan platform, its users (branch staff, customers) and external systems (core banking, credit bureau, SMS gateway) | Everyone, including business |
| 2 Containers | Deployable units: web app, API, worker, SQL Server, RabbitMQ, and how they talk | Architects, developers, ops |
| 3 Components | Major parts inside one container: Origination module, Servicing module, core banking adapter | Developers |
| 4 Code | Classes and tables | Rarely drawn; generate from code if needed |

C4 is notation-independent: what matters is that every box has a **name, type and responsibility** and every arrow says **what** is sent and **how** (`HTTPS/JSON`, `AMQP`). Supporting views include a **deployment diagram** and a **dynamic diagram** for key flows such as loan approval. Tools: Structurizr (diagrams as code), PlantUML C4, Mermaid.

**Pitfalls**
- Diagrams in a wiki that drift from reality. Keep them in the repo, small, and update them with the change.
- Level 4 diagrams for everything: expensive and outdated in weeks.
- ADRs written after the fact to justify a decision already made.

**Interview tip:** in a legacy team without documentation, start with one Context diagram, one Container diagram and ADRs for new decisions only. That is cheap and immediately useful for onboarding and audits.

---

### 415. Conway's Law
Conway's Law (Melvin Conway, 1968) states that organisations design systems that mirror their own communication structure, so team boundaries tend to become system boundaries, whether or not those boundaries suit the domain.

**How it shows up in banking software**
- A UI team, a backend team and a DBA team produce a **layered system** where every feature needs three teams and a shared database that nobody can change safely.
- Two teams editing one legacy MVC solution and one EDMX model produce constant merge conflicts and a shared release train, even if the code is "modular".
- A separate integration team owns all core banking calls, so every feature waits in its queue.

The **inverse Conway manoeuvre** uses the law deliberately: design the team structure you want the architecture to follow. If you want independent **Origination**, **Servicing** and **Collections** modules (Q164), create long-lived teams that own each one end to end, including schema, tests and on-call. Reorganising teams without changing ownership of code and data rarely works, and neither does a new architecture that cuts across existing teams.

**Team Topologies** (Matthew Skelton and Manuel Pais, 2019) gives vocabulary for this:
| Team type | Purpose | Banking example |
|---|---|---|
| Stream-aligned | Owns a business flow end to end | Loan origination team |
| Platform | Self-service internal platform | CI/CD templates, logging, Kubernetes |
| Enabling | Temporarily coaches other teams | Helps teams adopt EF Core or OpenTelemetry |
| Complicated-subsystem | Deep specialist area | Interest and provisioning calculation engine |

It also names three interaction modes (collaboration, X-as-a-Service, facilitating) and stresses **cognitive load**: a team should own no more than it can understand and run.

**Practical consequences**
- **Service boundaries should match team boundaries.** One team per service or module; avoid services co-owned by several teams.
- **Microservices with one team** create overhead without autonomy, which is a strong argument for a modular monolith (Q158).
- **Shared code needs an owner.** A "common" library edited by everyone becomes the coupling point.
- Communication paths matter: if Collections and Servicing must talk daily to ship anything, the boundary may be wrong.

**Trade-offs:** aligning teams to capabilities reduces handoffs but can duplicate specialist skills (DBA, security). Platform and enabling teams fill that gap without becoming a bottleneck.

**Senior answer:** "When I propose boundaries, I ask who will own each part. If the answer is 'everyone' or 'the same five people', I keep it as one deployable with clear modules until the organisation changes."

---

### 416. Multi-tenant architecture
Multi-tenant architecture serves several customers (tenants) from one deployment while keeping each tenant's data isolated. The main options are database-per-tenant, schema-per-tenant, and a shared schema with a `TenantId` column, trading isolation against cost.

**Who is the tenant?** In a SaaS loan platform used by several banks or microfinance institutions, each institution is a tenant: data must never cross. **Branches of one bank are usually not tenants.** Head office needs cross-branch reports, so branch is a data-scoping and authorization dimension (Part 2, Q80), not an isolation boundary. Getting this wrong is a common design error.

| Option | Isolation | Cost and operations | Fits |
|---|---|---|---|
| Database per tenant | Strongest; per-tenant backup, restore, encryption | Many databases to migrate and monitor; Azure SQL elastic pools help | Banks with strict regulatory or data-residency needs |
| Schema per tenant | Medium; same server | Migrations per schema, hard beyond hundreds of tenants | Few tenants, moderate isolation |
| Shared schema + `TenantId` | Weakest; relies on every query filtering | Cheapest, one migration | Many small tenants |

Hybrids are common: small tenants in a shared database, large or regulated tenants in their own database, chosen by a **tenant catalog** at runtime.

**Resolving the tenant:** from a validated JWT claim (`tenant_id`) or the host name, never from an unchecked header. Store it in a scoped `ITenantContext`.

With a shared schema, an **EF Core global query filter** adds the tenant predicate to every query on that entity, so a forgotten `Where` cannot leak another bank's loans. `IgnoreQueryFilters()` bypasses it, so restrict and review its use.

```csharp
public sealed class LoansDbContext : DbContext
{
    private readonly ITenantContext _tenant;
    public LoansDbContext(DbContextOptions<LoansDbContext> o, ITenantContext t) : base(o) => _tenant = t;

    private Guid TenantId => _tenant.TenantId;  // read per context instance

    protected override void OnModelCreating(ModelBuilder b) =>
        b.Entity<Loan>().HasQueryFilter(l => l.TenantId == TenantId);
}
```
Also set `TenantId` automatically in `SaveChanges` or an interceptor for new entities. Raw SQL, Dapper and stored procedures do not see EF filters.

**Defence in depth: SQL Server Row-Level Security.** A security policy with a filter predicate (on reads) and block predicate (on writes) compares the row's `TenantId` with `SESSION_CONTEXT(N'TenantId')`. A connection interceptor calls `sp_set_session_context` when a connection opens. RLS then protects Dapper queries and reporting users too.

**Noisy neighbours:** one tenant's month-end batch or heavy report slows everyone. Mitigate with per-tenant rate limiting, queued batch jobs with fair scheduling, read replicas for reporting, and moving large tenants to their own database.

**Pitfalls**
- Cache keys without the tenant (`loan:123` instead of `bank7:loan:123`).
- Background jobs that run without a tenant context, so filters see nothing or everything.
- Unique indexes that ignore `TenantId` (loan number unique per tenant, not globally).
- No automated cross-tenant leak tests.

**Senior answer:** "For banks I default to database-per-tenant or a hybrid, because isolation, per-tenant restore and audit outweigh cost. A shared schema needs both EF query filters and RLS."


---

## Interview delivery tips
- For each pattern, give **what it is → a banking example → when to use → when not to use**. Senior answers always include the trade-offs and costs.
- Separate **legacy practice** (EF6 generic repositories, Castle Windsor service locator, EDMX anaemic entities) from **modern practice** (aggregate repositories or `DbContext` directly, constructor injection, rich domain models), and explain *why* the practice changed.
- Do not present Clean Architecture, CQRS, DDD, or microservices as universally better. Show judgement: "modular monolith first", "CQRS level 1 is often enough", "no repository is required for simple queries".
- When asked about architecture you have not implemented in production, answer with design reasoning and say honestly where your experience comes from: refactoring legacy code, study, or smaller-scale use.

---

## Question coverage checklist

**Section 8 – SOLID principles (128–135)**
- [x] 128 – All five SOLID principles with C# examples
- [x] 129 – Single Responsibility Principle
- [x] 130 – Open/Closed Principle
- [x] 131 – Liskov Substitution Principle
- [x] 132 – Interface Segregation Principle
- [x] 133 – Dependency Inversion Principle
- [x] 134 – Identifying SOLID violations in an existing application
- [x] 135 – Refactoring a 2,000-line controller

**Section 9 – Design patterns (136–150)**
- [x] 136 – Repository Pattern
- [x] 137 – Unit of Work
- [x] 138 – Repository vs Unit of Work
- [x] 139 – Factory Pattern
- [x] 140 – Abstract Factory
- [x] 141 – Strategy Pattern
- [x] 142 – Singleton Pattern and its problems
- [x] 143 – Decorator Pattern
- [x] 144 – Observer Pattern
- [x] 145 – Mediator Pattern
- [x] 146 – CQRS
- [x] 147 – Specification Pattern
- [x] 148 – Dependency Injection vs Service Locator
- [x] 149 – Is Repository necessary with Entity Framework?
- [x] 150 – Notification system using design patterns

**Section 10 – Clean Architecture and enterprise architecture (151–164)**
- [x] 151 – Clean Architecture
- [x] 152 – Domain, Application, Infrastructure, Presentation responsibilities
- [x] 153 – Why Domain must not depend on Infrastructure
- [x] 154 – The Dependency Rule
- [x] 155 – Layered architecture vs Clean Architecture
- [x] 156 – Modular monolith
- [x] 157 – Microservices
- [x] 158 – Modular monolith vs microservices
- [x] 159 – Transactions across multiple services
- [x] 160 – Domain-Driven Design
- [x] 161 – Entities, value objects, aggregates, aggregate roots
- [x] 162 – Bounded context
- [x] 163 – Domain services vs application services
- [x] 164 – Structuring a large banking application for multiple teams

**Section 33 – Architecture styles and approaches (398–416)**
- [x] 398 – Architecture characteristics and trade-offs
- [x] 399 – Overview of architecture styles and how to choose
- [x] 400 – Monolith vs distributed monolith vs microservices
- [x] 401 – Hexagonal and Onion Architecture
- [x] 402 – Vertical Slice Architecture
- [x] 403 – SOA vs microservices
- [x] 404 – Event-driven architecture, choreography vs orchestration
- [x] 405 – Event Sourcing and CQRS
- [x] 406 – Microkernel (plug-in) architecture
- [x] 407 – Serverless architecture
- [x] 408 – API gateway and BFF
- [x] 409 – Resilience patterns
- [x] 410 – Service mesh and sidecar
- [x] 411 – Service boundaries and data ownership
- [x] 412 – Strangler Fig pattern
- [x] 413 – Twelve-Factor App and cloud-native
- [x] 414 – ADRs and the C4 model
- [x] 415 – Conway's Law and team structure
- [x] 416 – Multi-tenant architecture and data isolation

**Total: 56 questions (128–164, 398–416). No questions omitted.**
