# Part 4 – Software Architecture and Design Patterns
## Senior .NET Developer Interview Answers

Answers follow questions 128–164 in the original interview preparation guide. Examples use a loan management / banking domain and compare **legacy ASP.NET MVC 5 + EF6 + Castle Windsor** code with **modern ASP.NET Core + EF Core + built-in DI**. Clean Architecture, CQRS, DDD, modular monoliths, and microservices are listed in the guide as **preparation areas**. Present them as architectural knowledge and design reasoning unless you have used them in production.

### Topics covered
- SOLID principles with C# examples, detecting violations, and refactoring a large controller
- Repository, Unit of Work, Factory, Abstract Factory, Strategy, Singleton, Decorator, Observer, Mediator, and Specification patterns
- CQRS, Dependency Injection vs Service Locator, and whether a repository is needed with EF
- Designing a notification system with patterns
- Clean Architecture, layers, the Dependency Rule, and layered vs Clean
- Modular monoliths, microservices, and cross-service transactions (saga, outbox)
- Domain-Driven Design: entities, value objects, aggregates, bounded contexts, and domain vs application services
- Structuring a large banking application for multiple teams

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
- Combining specifications with `And`/`Or` requires **rewriting expression parameters** (an `ExpressionVisitor`), because EF Core cannot translate `Expression.Invoke`. Libraries such as **Ardalis.Specification** provide composition, includes, ordering, and paging.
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

**Total: 37 questions (128–164). No questions omitted.**
