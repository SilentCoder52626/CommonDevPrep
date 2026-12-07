# Part 8 – Testing, Security and DevOps
## Senior .NET Developer Interview Answers

Answers follow questions 266–295 in the original interview preparation guide. Examples use xUnit, Moq, ASP.NET Core, SQL Server, Git, GitHub Actions / Azure DevOps, Docker, and IIS, with notes for legacy ASP.NET MVC 5 / .NET Framework where practices differ. **Docker and container-based deployment are listed in the guide as preparation areas.** Present them as knowledge unless you have used them in production. Several topics extend earlier answers (security in Parts 2 and 5, audit trails in Part 6, schema deployment in Part 7). Those are cross-referenced instead of repeated.

### Topics covered
- Unit vs integration testing, xUnit, mocking, Moq, mocks vs stubs vs fakes
- Testing services with repositories, testing API endpoints, TDD, code coverage, testing financial calculations
- SQL injection, XSS, CSRF, password storage, hashing vs encryption
- Securing configuration, preventing unauthorized API access, refresh-token rotation and revocation
- Protecting financial data in logs, audit logging for sensitive operations
- Git merge, rebase, cherry-pick, conflict resolution
- CI/CD concepts and an ASP.NET Core pipeline, Docker images and containers
- IIS deployment, environment-specific configuration, database migrations during deployment

---

## 19. Software testing

### 266. What is the difference between unit testing and integration testing?

| | Unit test | Integration test |
|---|---|---|
| Scope | **One unit** (a class/method) in isolation | **Several components together**, including real infrastructure (database, HTTP pipeline, file system, message broker) |
| Dependencies | Replaced with test doubles (mocks/stubs/fakes) | Real implementations (or realistic substitutes such as a SQL Server container) |
| Speed | Milliseconds; thousands per run | Seconds; slower and fewer |
| What it proves | Logic is correct given its inputs | Components are wired correctly: SQL translation, mappings, DI registration, serialization, middleware, transactions |
| Failure diagnosis | Pinpoints the exact logic | Wider area to investigate |
| Stability | Deterministic | Can be flaky (timing, shared data) if poorly designed |
| Example | `EmiCalculator` returns 15,234.56 for given inputs | `POST /api/v1/repayments` saves a repayment, updates installments, and returns 201 against a real SQL Server database |

**The testing pyramid**
```
          /\        E2E / UI tests (few: critical user journeys, e.g. Selenium/Playwright)
         /  \
        /----\      Integration tests (some: API + DB, repositories, external adapters with stubs)
       /      \
      /--------\    Unit tests (many: domain rules, calculations, validators, services)
```

**What each catches that the other does not**
- Unit tests won't catch an EF LINQ query that **cannot be translated to SQL**, a missing DI registration, a wrong column mapping, or a decimal precision mismatch in the database. Integration tests catch these.
- Integration tests are too slow and coarse to cover all **combinations of business rules** (every interest method × tenure × rounding edge case). Unit tests do that efficiently.

**Practical guidance for a loan system:** unit-test the domain and calculation logic heavily, integration-test every repository/query and API endpoint for the main success and failure paths, and keep a small set of end-to-end tests for critical journeys (apply → approve → disburse → repay).

---

### 267. What is xUnit?

**xUnit.net** is a free, open-source unit testing framework for .NET, written by the original author of NUnit v2. It is the framework used by the .NET team and by default in many templates (`dotnet new xunit`). Alternatives are **NUnit** and **MSTest**, and all three are viable.

**Key concepts**
| Feature | xUnit | NUnit / MSTest equivalent |
|---|---|---|
| Simple test | `[Fact]` | `[Test]` / `[TestMethod]` |
| Parameterized test | `[Theory]` + `[InlineData]`, `[MemberData]`, `[ClassData]` | `[TestCase]` / `[DataRow]` |
| Per-test setup | **Constructor** (a new class instance per test) | `[SetUp]` / `[TestInitialize]` |
| Per-test teardown | `IDisposable.Dispose` / `IAsyncLifetime.DisposeAsync` | `[TearDown]` / `[TestCleanup]` |
| Shared setup across a class | `IClassFixture<T>` | `[OneTimeSetUp]` / `[ClassInitialize]` |
| Shared across classes | `ICollectionFixture<T>` + `[Collection]` | `[SetUpFixture]` / `[AssemblyInitialize]` |
| Output | `ITestOutputHelper` injected | `TestContext` |

```csharp
public class EmiCalculatorTests
{
    private readonly ReducingBalanceCalculator _sut = new();     // new instance for EVERY test → isolation

    [Fact]
    public void Zero_rate_divides_principal_equally()
    {
        var emi = _sut.CalculateEmi(120_000m, 0m, 12);
        Assert.Equal(10_000.00m, emi);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-5)]
    public void Non_positive_tenure_throws(int months) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => _sut.CalculateEmi(100_000m, 12m, months));
}
```

**Characteristics worth mentioning**
- **A new test-class instance per test** encourages isolation (no shared mutable state between tests).
- Tests in **different classes (collections) run in parallel** by default. Tests sharing a database must be placed in one collection or isolated by data.
- Supports `async Task` tests natively. Avoid `async void`.
- **xUnit v3** (released 2024–2025) runs tests as standalone executables and adds features such as `TestContext` and better cancellation. Many existing projects still use v2.
- Assertion libraries: built-in `Assert`, **Shouldly**, or **FluentAssertions** (note that FluentAssertions v8 moved to a **commercial license** in 2025, while v7 remains open source). Check licensing for new projects.

---

### 268. What is mocking?

**Mocking** replaces a real dependency with a **controllable test double** so a unit can be tested **in isolation**. You configure what the double returns and/or **verify how it was called**.

**Why mock**
- **Isolation:** test `LoanApprovalService` logic without a database, credit bureau API, or SMTP server.
- **Control:** simulate hard-to-reproduce situations: the credit bureau times out, the repository returns null, the SMS gateway throws.
- **Speed and determinism:** no network or database, so tests are fast and repeatable.
- **Verify interactions:** "a notification was published exactly once when the loan was approved".

```csharp
var bureau = new Mock<ICreditBureauClient>();
bureau.Setup(b => b.GetScoreAsync("123-456", It.IsAny<CancellationToken>()))
      .ThrowsAsync(new TimeoutException());                       // simulate an outage

var service = new LoanApprovalService(bureau.Object, loans.Object);
var decision = await service.EvaluateAsync(applicationId: 10, CancellationToken.None);

Assert.Equal(DecisionType.Refer, decision.Type);                  // business rule: refer to a human when the bureau is unavailable
```

**Good practices**
- **Mock only what you own and what crosses a boundary:** interfaces for repositories, external services, the clock, messaging. **Don't mock** value objects, domain entities, DTOs, or `DbContext` internals.
- Prefer **state-based assertions** (the result returned, the entity state) over verifying every call. Over-verification makes tests brittle: they break on harmless refactoring.
- If a class needs 8 mocks to test, the class probably has too many responsibilities (Part 4, Q129).
- Abstract **time** (`TimeProvider` in .NET 8+, with `FakeTimeProvider` from `Microsoft.Extensions.TimeProvider.Testing`) so time-dependent logic is testable.
- Mocks verify your **assumptions** about a dependency. Integration tests verify the dependency actually behaves that way.

---

### 269. What is Moq?

**Moq** is the most widely used **mocking library for .NET**. It creates test doubles for interfaces (and virtual members of classes) at runtime using dynamic proxies (Castle DynamicProxy), configured with lambda expressions.

```csharp
var repo = new Mock<ILoanRepository>();

// Setup: return values
repo.Setup(r => r.GetAsync(42, It.IsAny<CancellationToken>()))
    .ReturnsAsync(LoanBuilder.Active().WithId(42).WithOutstanding(100_000m).Build());

// Argument matching
repo.Setup(r => r.GetByLoanNumberAsync(It.Is<string>(n => n.StartsWith("LN-")), It.IsAny<CancellationToken>()))
    .ReturnsAsync((Loan?)null);

// Exceptions and sequences
var gateway = new Mock<IPaymentGateway>();
gateway.SetupSequence(g => g.ChargeAsync(It.IsAny<PaymentRequest>(), It.IsAny<CancellationToken>()))
       .ThrowsAsync(new HttpRequestException())                       // first call fails
       .ReturnsAsync(PaymentResult.Success("TX-1"));                  // retry succeeds

// Capture arguments
Repayment? saved = null;
var repayments = new Mock<IRepaymentRepository>();
repayments.Setup(r => r.Add(It.IsAny<Repayment>())).Callback<Repayment>(r => saved = r);

// Verify interactions
var uow = new Mock<IUnitOfWork>();
// ... act ...
uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
repo.Verify(r => r.Add(It.IsAny<Loan>()), Times.Never);
```

**Behaviours**
- **Loose** (default): un-setup calls return defaults (`null`, `0`, completed tasks). **Strict** (`MockBehavior.Strict`): un-setup calls throw. That is useful occasionally, but brittle.
- Can mock interfaces and **virtual/abstract** members only. It cannot mock sealed classes, static methods, or non-virtual members, which is a design signal to depend on interfaces.

**Notable context:** in 2023, Moq 4.20.0 briefly included the **SponsorLink** component, which collected hashed developer email addresses during builds. It caused a privacy controversy and was removed in subsequent releases. Some teams switched to **NSubstitute** or **FakeItEasy**, which have similar capabilities with a different syntax:
```csharp
var repo = Substitute.For<ILoanRepository>();                   // NSubstitute
repo.GetAsync(42, Arg.Any<CancellationToken>()).Returns(loan);
await uow.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
```

---

### 270. What is the difference between a mock, stub, and fake?

All are **test doubles** (Gerard Meszaros' terminology, popularized by Martin Fowler).

| Double | Purpose | Has logic? | Verified? | Example |
|---|---|---|---|---|
| **Dummy** | Fills a parameter that isn't used | No | No | `null` logger, `new object()` |
| **Stub** | Provides **canned answers** to calls made during the test (controls **indirect inputs**) | No (hard-coded) | No | Exchange-rate provider always returns 1.0; repository returns a specific loan |
| **Spy** | A stub that also **records** how it was called, for later assertions | Minimal | Yes (by inspection) | Records sent SMS messages in a list |
| **Mock** | Pre-programmed with **expectations**; the test **verifies interactions** (indirect outputs) | No | **Yes** | Verify `PublishAsync(LoanApproved)` called once |
| **Fake** | A **working, simplified implementation** unsuitable for production | **Yes** | No (assert on its state) | In-memory repository backed by a `List<T>`, fake clock, fake SMTP server, SQLite in-memory database |

```csharp
// Fake: working in-memory implementation, reusable across many tests
public sealed class InMemoryLoanRepository : ILoanRepository
{
    private readonly Dictionary<int, Loan> _loans = new();
    public Task<Loan?> GetAsync(int id, CancellationToken ct) => Task.FromResult(_loans.GetValueOrDefault(id));
    public Task<Loan?> GetByLoanNumberAsync(string no, CancellationToken ct) => Task.FromResult(_loans.Values.FirstOrDefault(l => l.LoanNumber == no));
    public Task<bool> HasActiveLoanOnPropertyAsync(int propertyId, CancellationToken ct) => Task.FromResult(false);
    public void Add(Loan loan) => _loans[loan.Id] = loan;
}

// Stub (with Moq): just a canned answer
var rates = new Mock<IInterestRateProvider>();
rates.Setup(r => r.GetBaseRate(It.IsAny<DateOnly>())).Returns(9.5m);

// Mock (with Moq): verify an interaction is the point of the test
notifier.Verify(n => n.PublishAsync(It.Is<LoanApproved>(e => e.LoanId == 42), It.IsAny<CancellationToken>()), Times.Once);
```

**Practical guidance**
- In Moq/NSubstitute, the same object can act as a stub or a mock. The difference is **how you use it** (provide data vs verify calls).
- Prefer **stubs and fakes with state-based assertions** for most tests. Use **mocks** when the interaction itself is the requirement (an audit entry must be written, a message must be published, an external system must not be called twice).
- Fakes for repositories can hide query-translation problems, so back them with integration tests against SQL Server.

---

### 271. How would you unit-test a service that depends on a repository?

**Scenario:** `RepaymentService.PostAsync` loads a loan via `ILoanRepository`, applies the repayment (domain logic), adds a `Repayment`, and commits via `IUnitOfWork`.

**Approach**
1. Depend on **interfaces** (constructor injection), so the repository can be replaced.
2. Arrange test data with **builders**, stub the repository, act, and assert **outcomes** (result, entity state), then verify **important interactions** (save called once, nothing saved on failure).
3. Cover the **success path, not-found, business-rule violations, and exceptions**.

```csharp
public class RepaymentServiceTests
{
    private readonly Mock<ILoanRepository> _loans = new();
    private readonly Mock<IRepaymentRepository> _repayments = new();
    private readonly Mock<IUnitOfWork> _uow = new();
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 7, 4, 0, 0, TimeSpan.Zero));
    private RepaymentService CreateSut() => new(_loans.Object, _repayments.Object, _uow.Object, _clock);

    [Fact]
    public async Task Posts_repayment_and_reduces_outstanding_balance()
    {
        var loan = LoanBuilder.Active().WithId(42).WithOutstanding(100_000m).WithInstallmentDue(15_000m).Build();
        _loans.Setup(r => r.GetAsync(42, It.IsAny<CancellationToken>())).ReturnsAsync(loan);

        var result = await CreateSut().PostAsync(new PostRepayment(42, 15_000m, "TX-001"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(85_000m, loan.OutstandingBalance);                                         // state-based assertion
        _repayments.Verify(r => r.Add(It.Is<Repayment>(p => p.Amount == 15_000m && p.TransactionRef == "TX-001")), Times.Once);
        _uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Returns_not_found_and_saves_nothing_when_loan_does_not_exist()
    {
        _loans.Setup(r => r.GetAsync(It.IsAny<int>(), It.IsAny<CancellationToken>())).ReturnsAsync((Loan?)null);

        var result = await CreateSut().PostAsync(new PostRepayment(99, 1_000m, "TX-002"), CancellationToken.None);

        Assert.Equal(ResultStatus.NotFound, result.Status);
        _uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Rejects_repayment_greater_than_outstanding()
    {
        var loan = LoanBuilder.Active().WithId(42).WithOutstanding(10_000m).Build();
        _loans.Setup(r => r.GetAsync(42, It.IsAny<CancellationToken>())).ReturnsAsync(loan);

        var result = await CreateSut().PostAsync(new PostRepayment(42, 12_000m, "TX-003"), CancellationToken.None);

        Assert.Equal(ResultStatus.Invalid, result.Status);
        Assert.Equal(10_000m, loan.OutstandingBalance);                                         // unchanged
    }
}
```

**Good practices**
- **Arrange–Act–Assert** structure. One behaviour per test. Descriptive names (`Method_Scenario_ExpectedResult` or plain sentences).
- **Test data builders** (`LoanBuilder`) keep tests readable and resilient to constructor changes.
- Inject time (`TimeProvider`/`FakeTimeProvider`) instead of using `DateTime.Now`.
- If the service uses `DbContext` directly (no repository), unit-test the **domain logic** separately and test the service with an **integration test** against SQL Server (Testcontainers) or SQLite. Avoid the EF InMemory provider for this (Part 4, Q149).
- **Legacy code** with `new LoanEntities()` inside services cannot be unit-tested this way. Introducing an interface or constructor injection is the first refactoring step (a good modernization talking point).

---

### 272. How do you test an API endpoint?

**1. Integration tests with `WebApplicationFactory`** (`Microsoft.AspNetCore.Mvc.Testing`). They run the **real ASP.NET Core pipeline** in memory: routing, model binding, validation, filters, middleware, authentication/authorization, serialization, and DI. They are fast because there is no real network.

```csharp
public sealed class LoanApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private readonly MsSqlContainer _sql = new MsSqlBuilder().WithImage("mcr.microsoft.com/mssql/server:2022-latest").Build();   // Testcontainers

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<DbContextOptions<LoanDbContext>>();
            services.AddDbContext<LoanDbContext>(o => o.UseSqlServer(_sql.GetConnectionString()));
            services.AddSingleton<ICreditBureauClient, StubCreditBureauClient>();          // external dependency stubbed
            services.AddAuthentication(TestAuthHandler.Scheme)
                    .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.Scheme, _ => { });
        });
    }

    public async Task InitializeAsync()
    {
        await _sql.StartAsync();
        using var scope = Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<LoanDbContext>().Database.MigrateAsync();
    }
    public new async Task DisposeAsync() => await _sql.DisposeAsync();
}

public class LoansEndpointTests(LoanApiFactory factory) : IClassFixture<LoanApiFactory>
{
    [Fact]
    public async Task Create_loan_returns_201_with_location()
    {
        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/v1/loans",
            new { productCode = "HL-01", customerId = 1, principalAmount = 2_500_000m, tenureMonths = 120 });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.NotNull(response.Headers.Location);
    }

    [Fact]
    public async Task Create_loan_with_invalid_amount_returns_400_problem_details()
    {
        var response = await factory.CreateClient().PostAsJsonAsync("/api/v1/loans",
            new { productCode = "HL-01", customerId = 1, principalAmount = -5m, tenureMonths = 120 });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
        Assert.Contains("PrincipalAmount", problem!.Errors.Keys, StringComparer.OrdinalIgnoreCase);
    }
}
```
With top-level statements in `Program.cs`, add `public partial class Program { }` so the test project can reference `Program`. `TestAuthHandler` is a small custom `AuthenticationHandler` that signs in a test user with chosen roles and claims, so authorization rules (401/403, branch scoping) can be tested.

**2. What to cover per endpoint**
- Success status codes, response body, and headers (`201` + `Location`).
- **Validation** (400 with field errors), **not found** (404), **conflict** (409, for example concurrency or duplicate idempotency keys).
- **Security:** no token → 401, wrong role → 403, **another branch's resource → 404** (BOLA tests, Part 6 Q201).
- Idempotency (the same `Idempotency-Key` twice → one record) and pagination limits.
- Contract stability: JSON property names, enums as strings, date and decimal formats.

**3. Other levels**
- **Unit-test controllers or handlers** only when they contain logic (prefer thin controllers).
- **Contract tests** (Pact, OpenAPI diff in CI) for APIs consumed by other teams.
- **Manual and exploratory testing:** Postman/Bruno collections or `.http` files in Visual Studio. These can also run in CI (Newman).
- **Performance tests** (k6, NBomber) for critical endpoints, and **smoke tests** after deployment.

**Test data:** each test creates its own data (unique loan numbers) or resets the database between tests (Respawn), so tests are independent and parallel-safe.

---

### 273. What is test-driven development?

**TDD** is a development practice where you **write a failing test before writing the production code**, in short cycles:

1. **Red:** write a small test for the next piece of behaviour. Run it and see it fail (for the right reason).
2. **Green:** write the **simplest** code that makes the test pass.
3. **Refactor:** improve the design (names, duplication, structure) while keeping all tests green.

**Example: penalty calculation for an overdue installment**
```csharp
// RED: the requirement as a test
[Fact]
public void Penalty_is_2_percent_per_annum_on_overdue_principal_per_day()
{
    var calc = new PenaltyCalculator(annualPenaltyRatePercent: 2m);
    var penalty = calc.Calculate(overduePrincipal: 50_000m, daysOverdue: 30);
    Assert.Equal(82.19m, penalty);           // 50,000 × 2% × 30 / 365 = 82.19
}

// GREEN: simplest implementation
public sealed class PenaltyCalculator(decimal annualPenaltyRatePercent)
{
    public decimal Calculate(decimal overduePrincipal, int daysOverdue) =>
        Math.Round(overduePrincipal * annualPenaltyRatePercent / 100m * daysOverdue / 365m, 2, MidpointRounding.AwayFromZero);
}

// Next RED tests: zero days → 0; negative days → exception; grace period of 3 days → no penalty ...
```

**Benefits**
- Requirements become **executable specifications**. Edge cases are considered up front.
- Code is **testable by design** (small units, injected dependencies), which is a strong push toward SOLID.
- A safety net for refactoring, and fewer regressions.
- Particularly valuable for **calculation-heavy and rule-heavy** code (interest, penalties, eligibility, allocation).

**Costs and criticism**
- Slower initial development and a learning curve. Tests can become coupled to implementation details if written poorly.
- Less natural for exploratory work, UI layout, or integration-heavy code where the design is not yet known (spike first, then write tests).

**Related practices:** **BDD** (behaviour-driven development, scenarios in Given–When–Then form, for example with Reqnroll/SpecFlow) and **outside-in TDD** (start from an API-level test, then drive inner units).

**Honest interview answer:** "I write tests first for calculation and business-rule code where requirements are clear, and write tests alongside or after for UI and integration code." That is more credible than claiming strict TDD everywhere, unless you actually practise it.

---

### 274. What is code coverage?

**Code coverage** measures **which parts of the production code are executed** while tests run, usually expressed as a percentage.

**Types**
| Metric | Measures |
|---|---|
| **Line (statement) coverage** | Percentage of executable lines run |
| **Branch coverage** | Percentage of decision outcomes (both sides of each `if`, each `switch` case) run; more meaningful than line coverage |
| Method coverage | Percentage of methods called at least once |

**Tooling in .NET**
```bash
dotnet test --collect:"XPlat Code Coverage"                 # coverlet collector → coverage.cobertura.xml
reportgenerator -reports:"**/coverage.cobertura.xml" -targetdir:coverage-report -reporttypes:Html
```
Azure DevOps and GitHub Actions can publish the Cobertura report. SonarQube/SonarCloud show coverage on **new code** in pull requests. Visual Studio Enterprise also has built-in coverage.

**How to use it well**
- Coverage shows **what is not tested**. It does **not** prove that what *is* executed is tested correctly. A test that calls a method with no assertions gives 100% coverage and 0% value.
- **Don't chase 100%.** Set meaningful targets **by area**: high (90%+ branch) for financial calculations, domain rules, validators, and authorization logic; lower for generated code, DTOs, `Program.cs` setup, and UI glue. Exclude generated code (`[ExcludeFromCodeCoverage]`, EF migrations).
- Use a **coverage gate on new or changed code** in PRs (for example, ≥ 80% on new code) rather than a global number that punishes legacy code.
- Look for untested **branches** in critical code: error handling, boundary conditions, `else` paths.
- **Mutation testing** (Stryker.NET) measures test *quality*. It changes the code (for example, `>` to `>=`) and checks whether tests fail. Surviving mutants reveal weak assertions. This is especially valuable for financial logic.

**Legacy context:** for an old MVC/EF6 codebase with near-zero coverage, a realistic strategy is to require tests for **every bug fix and new change** (the coverage of changed code grows) and add **characterization tests** before refactoring (Part 4, Q135), rather than trying to raise global coverage at once.

---

### 275. How would you test a financial calculation service?

Financial calculations (EMI, interest accrual, penalties, repayment allocation, fair-value allocation, provisioning) need **exhaustive, precise, and reproducible** tests, because one-paisa errors multiplied across a portfolio become reconciliation breaks and customer complaints.

**1. Make the code testable**
- **Pure functions** with explicit inputs: amount, rate, dates, day-count convention, rounding mode. No `DateTime.Now`, no database access inside the calculation (Part 6, Q220).
- Central rounding helper and `decimal` everywhere (Part 6, Q218).

**2. Golden test cases verified by the business**
- Get expected results from **finance/product teams** (their Excel models, regulatory examples, or existing system outputs) and encode them as data-driven tests.
- Note: C# attributes cannot hold `decimal` constants, so `[InlineData(100000.50m)]` does not compile. Use `TheoryData<...>` / `[MemberData]`, or pass strings or doubles and convert carefully:
```csharp
public static TheoryData<decimal, decimal, int, decimal> EmiCases => new()
{
    // principal,     annual rate %, months, expected EMI (verified by finance)
    { 1_000_000m,     12m,            12,     88_848.79m },
    { 2_500_000m,     10.5m,          120,    33_733.75m },
    { 500_000m,       0m,             10,     50_000.00m },
};

[Theory, MemberData(nameof(EmiCases))]
public void Emi_matches_finance_reference(decimal principal, decimal rate, int months, decimal expected) =>
    Assert.Equal(expected, new ReducingBalanceCalculator().CalculateEmi(principal, rate, months));
```
(The values above are correct for the standard reducing-balance formula with half-up rounding. In practice, confirm them against the business's own reference model.)

**3. Boundary and edge cases**
| Category | Cases |
|---|---|
| Amounts | Minimum and maximum loan amounts, very large values (overflow and precision), amounts with odd paisa |
| Rates | Zero rate, very high rate, rate changes mid-tenure |
| Tenure | 1 month, maximum tenure |
| Dates | **Leap years** (29 Feb), month-ends (31 Jan → 28/29 Feb), year boundaries, holidays shifting due dates, disbursement on the last day of the month |
| Rounding | Values exactly at midpoint (x.xx5), confirming the chosen `MidpointRounding` |
| Partial and over-payments | Payment less than penalty, exactly the installment, more than the outstanding amount |
| Day-count conventions | Actual/365 vs Actual/360 vs 30/360 per product |

**4. Invariant (property-based) tests:** properties that must hold for any valid input. Generate many random inputs with **FsCheck** or **CsCheck**:
- The sum of the schedule's principal components **equals the loan amount exactly**.
- Outstanding balance never goes negative. The final installment brings the balance to exactly zero.
- Allocations to owners/loans **sum exactly** to the total (Part 6, Q212).
- A higher rate never produces a lower EMI (monotonicity).

**5. Regression tests from production issues:** every calculation bug found in production becomes a test with the exact inputs that failed (Part 6, Q228).

**6. Environment independence:** set the culture explicitly in tests (or use invariant parsing), use `FakeTimeProvider` for dates, and run the tests in CI on the same OS family as production. This catches culture and time-zone differences.

**7. Integration and reconciliation tests:** if parts of the calculation are in **stored procedures**, test them with SQL integration tests and compare results between the C# and SQL implementations for the same inputs. End-to-end: generate a schedule, post repayments, run EOD accrual for a period, then verify balances and GL totals.

**8. Mutation testing** (Stryker.NET) on the calculation library confirms the tests actually detect changes to operators and constants.

---

## 20. Application security

### 276. Explain SQL Injection and how to prevent it.

**SQL injection** occurs when **untrusted input is concatenated into a SQL statement**, so the input changes the **structure** of the query instead of being treated as a value. Consequences include data theft (all customer and loan records), authentication bypass, data modification or deletion, and, with excessive privileges, server compromise.

**Vulnerable code (typical in legacy ADO.NET / string-built queries):**
```csharp
var sql = "SELECT * FROM dbo.Customer WHERE CitizenshipNo = '" + txtCitizenship.Text + "'";
// Input:  ' OR 1=1 --              → returns every customer
// Input:  '; DROP TABLE dbo.Customer; --   → destructive (if permissions allow)
```

**Prevention**

**1. Parameterized queries (primary defence).** The value is sent separately from the SQL text and is never parsed as SQL.
```csharp
await using var cmd = new SqlCommand("SELECT Id, FullName FROM dbo.Customer WHERE CitizenshipNo = @c", conn);
cmd.Parameters.Add("@c", SqlDbType.VarChar, 30).Value = citizenshipNo;     // explicit type and length
```
- **EF / LINQ** queries are parameterized automatically.
- **EF raw SQL:** `FromSql($"... {value}")`, `FromSqlInterpolated`, and `ExecuteSqlInterpolated` create parameters. **`FromSqlRaw` / `ExecuteSqlRaw` with string concatenation or `$""` passed as a raw string are vulnerable.**
```csharp
db.Customers.FromSql($"SELECT * FROM dbo.Customer WHERE CitizenshipNo = {no}");          // safe (parameterized)
db.Customers.FromSqlRaw("SELECT * FROM dbo.Customer WHERE CitizenshipNo = '" + no + "'"); // VULNERABLE
db.Customers.FromSqlRaw($"SELECT * FROM dbo.Customer WHERE CitizenshipNo = '{no}'");     // VULNERABLE (interpolated into a raw string)
```
- **Dapper:** `conn.QueryAsync<Customer>("... WHERE CitizenshipNo = @no", new { no })`.

**2. Stored procedures are safe only if they don't build dynamic SQL unsafely inside.**
```sql
-- VULNERABLE inside the procedure
EXEC('SELECT * FROM dbo.LoanEntry WHERE LoanNumber = ''' + @LoanNumber + '''');

-- SAFE: sp_executesql with parameters; identifiers validated and quoted
DECLARE @sql nvarchar(max) = N'SELECT Id, LoanNumber FROM dbo.LoanEntry WHERE BranchId = @b ORDER BY ' + QUOTENAME(@SortColumn);
EXEC sp_executesql @sql, N'@b int', @b = @BranchId;     -- and @SortColumn checked against an allow-list first
```

**3. Identifiers cannot be parameterized** (column names for sorting, table names). Use **allow-lists** that map user input to known column names (Part 5, Q177). Never pass user text directly into `ORDER BY`.

**4. Defence in depth**
- **Least privilege:** the application's database login has only the needed permissions (no `db_owner`, no `sysadmin`, no DDL rights). Use separate logins for migrations and the application (Q295).
- Input validation (types, lengths, formats). This helps, but it is not a substitute for parameterization.
- Don't expose SQL error details to users (they help attackers map the schema).
- Escape `LIKE` wildcards (`%`, `_`, `[`) in user search terms when they should be literal.
- Watch for **second-order injection**: data stored safely and later concatenated into SQL elsewhere (for example in reporting procedures).
- Detection: SAST tools (SonarQube, Roslyn security analyzers), code review for `FromSqlRaw`/`ExecuteSqlRaw`/`EXEC(`, a WAF, and penetration tests.

---

### 277. What is Cross-Site Scripting (XSS)?

**XSS** happens when an application includes **untrusted data in a web page without proper encoding**, so an attacker's script runs in **other users' browsers** in the context of your site. The script can steal session tokens (if accessible), perform actions as the user (approve a loan, change details), read sensitive data on the page, or show fake login forms.

**Types**
| Type | How | Example |
|---|---|---|
| **Stored** | Malicious script saved in the database and shown to other users | A customer's "address" or a loan "remarks" field containing `<script>...</script>`, shown to credit officers in a grid |
| **Reflected** | Script in a URL/request parameter echoed back in the response | `/search?q=<script>...</script>` rendered as "Results for ..." |
| **DOM-based** | Client-side JavaScript writes untrusted data into the DOM unsafely | `$('#msg').html(location.hash.substring(1))` |

**Prevention**

**1. Context-aware output encoding (primary defence)**
- **Razor encodes by default:** `@Model.Remarks` is HTML-encoded. **`@Html.Raw(...)` disables encoding**, so use it only with trusted or sanitized HTML.
- In JavaScript, insert untrusted data as **text**, not HTML:
```javascript
$('#customerName').text(customer.name);                      // safe
$('#customerName').html(customer.name);                      // VULNERABLE if name contains markup
element.textContent = customer.name;                         // safe (vanilla JS)
```
- **DataTables:** use `render: $.fn.dataTable.render.text()` for user-provided columns. Avoid building HTML strings with concatenated data.
- Embedding server data in a `<script>` block: serialize with a JSON encoder (`@Json.Serialize(model)` in ASP.NET Core, which escapes `<`, `>`, `&`). Never concatenate strings into JavaScript.
- **React** escapes by default. `dangerouslySetInnerHTML` is the equivalent of `Html.Raw`.
- URL attributes: validate the scheme (block `javascript:` URLs).

**2. Sanitize when rich HTML is genuinely needed** (for example, formatted notes): use an allow-list HTML sanitizer (such as the **HtmlSanitizer** NuGet package) on input or output. Never write your own regex-based filters.

**3. Content Security Policy (CSP)** as defence in depth. It restricts where scripts can load from and blocks inline scripts:
```
Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'
```
Legacy pages with many inline `onclick="..."` handlers and inline scripts make strict CSP hard to apply. Moving to external scripts and event binding (Part 7, Q251) enables it.

**4. Limit the damage**
- **HttpOnly** cookies, so scripts cannot read the session or authentication cookie.
- Avoid storing tokens in `localStorage` for high-value apps (XSS can read it). Prefer HttpOnly cookies or the BFF pattern.
- Validate input (length, format), which reduces the attack surface but does not replace encoding.

**Legacy MVC note:** MVC 5's request validation (`ValidateInput`, "A potentially dangerous Request.Form value was detected") blocks some obvious payloads but is **not a complete defence**. Disabling it with `[AllowHtml]`/`ValidateInput(false)` without sanitization is a common vulnerability.

---

### 278. What is Cross-Site Request Forgery (CSRF)?

**CSRF** tricks a **logged-in user's browser** into sending an unwanted, state-changing request to your application. The browser **automatically attaches cookies** (including the authentication cookie), so the server sees a valid authenticated request.

**Attack example:** a credit officer is logged in to the loan system. They open a malicious page or email containing:
```html
<form action="https://loans.bank.example/Loan/Approve/4521" method="post" id="f"></form>
<script>document.getElementById('f').submit();</script>
```
Without CSRF protection, the loan is approved with the officer's identity.

**Prevention** (Part 2, Q64 covered the MVC basics)

**1. Anti-forgery (synchronizer) tokens** for every state-changing request using cookie authentication:
- MVC 5: `@Html.AntiForgeryToken()` + `[ValidateAntiForgeryToken]`.
- ASP.NET Core MVC/Razor Pages: form tag helpers add the token automatically. Apply **`[AutoValidateAntiforgeryToken]` globally** (validates all non-GET requests):
```csharp
builder.Services.AddControllersWithViews(o => o.Filters.Add(new AutoValidateAntiforgeryTokenAttribute()));
```
- **AJAX/jQuery:** send the token in a header and configure the header name on the server:
```javascript
$.ajaxSetup({ headers: { 'RequestVerificationToken': $('input[name="__RequestVerificationToken"]').val() } });
```
```csharp
builder.Services.AddAntiforgery(o => o.HeaderName = "RequestVerificationToken");
```
- **SPA with cookie auth:** use `IAntiforgery` to issue an `XSRF-TOKEN` cookie that JavaScript reads and sends back in a header.

**2. SameSite cookies:** `SameSite=Lax` (default in modern browsers) blocks cookies on most cross-site POSTs. `Strict` is stronger but affects navigation from external links. This is defence in depth, not a replacement for tokens.

**3. Never change state with GET requests** (`/Loan/Delete/5` via a link). GET requests can be triggered by `<img src>`.

**4. Re-authentication or a second factor** for highly sensitive actions (approving large loans, changing bank account details).

**When is CSRF *not* a concern?** APIs authenticated with **bearer tokens in the `Authorization` header** (not cookies) are not vulnerable to classic CSRF, because browsers don't attach those headers automatically. Such apps must instead protect tokens against XSS. If an API uses cookies for authentication, CSRF protection is required.

**Note:** CORS does not prevent CSRF. CORS restricts which origins can *read responses*, but a simple cross-site form POST is still sent.

---

### 279. How should passwords be stored?

**Never store passwords in plain text or with reversible encryption, and never with fast hashes** (MD5, SHA-1, SHA-256 alone). Store a **salted, slow, adaptive password hash**.

**Requirements**
- **Unique random salt per password** (stored with the hash), which defeats rainbow tables and makes identical passwords produce different hashes.
- **Deliberately slow / work-factor algorithm**, so brute-forcing a stolen database is expensive:
  - **Argon2id** (OWASP's first recommendation), **scrypt**, **bcrypt**, or **PBKDF2** (FIPS-approved; used by ASP.NET Core Identity).
- **Constant-time comparison** when verifying (prevents timing attacks).
- **Upgradeable:** store the algorithm and parameters with the hash, so you can increase the work factor and **rehash on next successful login**.

**Use ASP.NET Core Identity's `PasswordHasher<TUser>`** (PBKDF2 with HMAC-SHA512 and 100,000 iterations in .NET 7+; earlier versions used HMAC-SHA256 with fewer iterations) rather than writing your own:
```csharp
var hasher = new PasswordHasher<AppUser>();
string hash = hasher.HashPassword(user, password);                     // format includes version, PRF, iterations, salt

var result = hasher.VerifyHashedPassword(user, user.PasswordHash, attempt);
if (result == PasswordVerificationResult.SuccessRehashNeeded)
    user.PasswordHash = hasher.HashPassword(user, attempt);            // transparently upgrade old hashes on login
```

**What a manual PBKDF2 implementation looks like** (for understanding; prefer the library):
```csharp
byte[] salt = RandomNumberGenerator.GetBytes(16);
byte[] hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations: 210_000, HashAlgorithmName.SHA512, outputLength: 32);
// store: algorithm, iterations, salt, hash
bool ok = CryptographicOperations.FixedTimeEquals(hash, Rfc2898DeriveBytes.Pbkdf2(attempt, salt, 210_000, HashAlgorithmName.SHA512, 32));
```

**The rest of a secure password system**
- **Account lockout or throttling** after repeated failures (per user and per IP). **MFA** for staff, especially approvers and administrators.
- Check new passwords against **breached password lists**. Prefer length (passphrases) over complex composition rules (current NIST SP 800-63B guidance).
- Secure reset flows: single-use, short-lived, hashed reset tokens. Don't reveal whether an account exists.
- Better still: **delegate authentication** to an identity provider (Microsoft Entra ID, Active Directory/ADFS for bank staff, Keycloak/Duende), so the application never stores passwords.

**Legacy migration:** old ASP.NET Membership providers used SHA-1 (sometimes unsalted or encrypted). Migrate by verifying with the old algorithm at the next login and immediately rehashing with the new one, and force password resets for accounts that never log in.

---

### 280. What is the difference between hashing and encryption?

| | Hashing | Encryption |
|---|---|---|
| Direction | **One-way**: cannot recover the input from the output | **Two-way**: ciphertext can be decrypted with the key |
| Key | No key (or a secret key for **HMAC**) | Requires a key (symmetric: same key; asymmetric: public/private key pair) |
| Output | Fixed-length digest | Ciphertext roughly the size of the input (plus IV/nonce/tag) |
| Purpose | **Integrity** checks, password storage (with slow algorithms), de-duplication, indexing, digital signature inputs | **Confidentiality**: protect data so authorized parties can read it later |
| Examples | SHA-256, SHA-512; for passwords: PBKDF2, bcrypt, Argon2; **HMAC-SHA256** for keyed integrity | **AES-GCM** (symmetric), RSA / ECC (asymmetric), TLS for data in transit |
| Typical use in banking apps | Passwords, file integrity (statement import file hash), API request signing (HMAC), searchable "blind index" of encrypted values | National ID numbers, account numbers, documents at rest, connection strings, data in transit |

**Encoding is neither.** Base64 is a reversible **representation**, not protection.

**Examples**
```csharp
// Hash for integrity/de-duplication of an imported bank file (Part 6, Q222)
string fileHash = Convert.ToHexString(SHA256.HashData(fileBytes));

// HMAC: integrity + authenticity with a shared secret (e.g. verifying a payment gateway callback)
bool valid = CryptographicOperations.FixedTimeEquals(
    HMACSHA256.HashData(sharedSecret, Encoding.UTF8.GetBytes(payload)), Convert.FromHexString(receivedSignature));

// Authenticated symmetric encryption (AES-GCM) for a sensitive field
byte[] nonce = RandomNumberGenerator.GetBytes(AesGcm.NonceByteSizes.MaxSize);   // 12 bytes; NEVER reuse with the same key
byte[] plaintext = Encoding.UTF8.GetBytes(accountNumber);
byte[] ciphertext = new byte[plaintext.Length], tag = new byte[16];
using var aes = new AesGcm(key, tagSizeInBytes: 16);                             // key from Key Vault / HSM, never hard-coded
aes.Encrypt(nonce, plaintext, ciphertext, tag);                                  // store nonce + ciphertext + tag
```

**Practical guidance**
- In ASP.NET Core, prefer **higher-level APIs**: the **Data Protection API** (`IDataProtector`) for application-level encryption of tokens and values, with key management and rotation built in. In SQL Server, use **Always Encrypted** (column-level, keys held by the client) or **TDE** (whole-database encryption at rest).
- **Key management is the hard part:** store keys in Key Vault or an HSM, rotate them, restrict access, and never store keys next to the encrypted data.
- **Searching encrypted data:** you cannot `WHERE` on randomized ciphertext. Store an **HMAC "blind index"** of the normalized value (for example, citizenship number) alongside the encrypted value for exact-match lookups.
- Use hashing for passwords (Q279), and encryption for data you need to read back.

---

### 281. How do you secure sensitive application configuration?

**Sensitive configuration:** database connection strings and passwords, API keys (credit bureau, SMS gateway, payment gateway), JWT signing keys, certificates and private keys, encryption keys, SMTP credentials.

**Principles**
1. **Never commit secrets to source control.** This includes `appsettings.json`, `web.config`, scripts, and test projects. Assume repository history is permanent: a committed secret must be **rotated**, not just deleted.
2. **Store secrets in a secret store, and load them at runtime.**
3. **Prefer identities over secrets** where possible.
4. **Least privilege, rotation, auditing.**

**By environment**
| Environment | Approach |
|---|---|
| Developer machine | **.NET User Secrets** (`dotnet user-secrets set "ConnectionStrings:LoanDb" "..."`), stored outside the repository |
| Cloud / modern | **Azure Key Vault** (or AWS Secrets Manager, HashiCorp Vault) loaded as a configuration provider, accessed with **Managed Identity** (no secret needed to read secrets) |
| Containers / Kubernetes | Kubernetes secrets (ideally synced from a vault via CSI driver), environment variables injected at runtime |
| CI/CD | Pipeline secret variables or variable groups linked to Key Vault, masked in logs |
| On-premises IIS (legacy) | **Windows integrated authentication** to SQL Server using the app pool identity (no password in config); **encrypted `web.config` sections**; environment variables or machine-level config with restricted file ACLs |

```csharp
// ASP.NET Core + Azure Key Vault with managed identity (package: Azure.Extensions.AspNetCore.Configuration.Secrets)
if (!builder.Environment.IsDevelopment())
    builder.Configuration.AddAzureKeyVault(new Uri(builder.Configuration["KeyVault:Uri"]!), new DefaultAzureCredential());
// Key Vault secret named "ConnectionStrings--LoanDb" maps to configuration key "ConnectionStrings:LoanDb"
```

```bat
:: Legacy ASP.NET (.NET Framework): encrypt the connectionStrings section of web.config on the server
aspnet_regiis -pef "connectionStrings" "C:\inetpub\LoanSystem"
```
(The app decrypts it transparently. The protected configuration key is machine- or container-specific, so encrypt per server or use an RSA key container exported to all web-farm nodes.)

**Further measures**
- **Validate configuration at startup** (`ValidateOnStart()` on options) so missing secrets fail fast instead of at the first request.
- **Never log configuration values** or include them in error pages. Watch for exceptions that print connection strings.
- **Secret scanning** in repositories and pipelines (GitHub secret scanning / push protection, gitleaks, detect-secrets).
- **Rotation:** design for rotating database passwords and API keys without downtime (support two active keys; reload with `IOptionsMonitor`). Alert on **certificate and key expiry**.
- **Separate credentials per environment.** Production secrets are accessible only to production systems and a few authorized people, with access logged.

---

### 282. How do you prevent unauthorized access to REST APIs?

(Part 5, Q170 covered API security broadly. This answer focuses on the **access-control checklist**.)

**1. Authenticate every request**
- Validate tokens fully: signature, issuer, audience, expiry, and algorithm (reject `none`, pin expected algorithms). Use standard middleware (`AddJwtBearer`) rather than custom parsing.
- **Fallback policy = authenticated users required**, so new endpoints are protected by default:
```csharp
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
// Explicitly opt out: [AllowAnonymous] on health checks, login, public endpoints only
```

**2. Authorize at three levels**
| Level | Question | Mechanism |
|---|---|---|
| **Function** | Can this user call "approve loan" at all? | Permission-based policies (Part 6, Q200) |
| **Object/record** | Can this user act on **this** loan (branch, ownership)? | Resource-based authorization, global query filters, RLS (Part 6, Q201) |
| **Field/data** | Can this user see this field (full national ID, salary)? | Different DTOs/projections per permission; masking |

**OWASP API Security Top 10** highlights: **Broken Object Level Authorization (BOLA)**, broken authentication, **Broken Object Property Level Authorization** (mass assignment and excessive data exposure), **Broken Function Level Authorization** (admin endpoints callable by normal users), and unrestricted resource consumption.

**3. Service-to-service access:** OAuth 2.0 client credentials with **scopes** per API (`loans.read`, `repayments.write`), **mTLS** or network restrictions for internal APIs, and API keys only for limited partner scenarios (Part 5, Q171).

**4. Reduce exposure**
- An API gateway (Azure API Management, YARP, Kong) for central authentication checks, rate limiting, and IP allow-lists.
- Don't expose internal or admin APIs publicly (separate host, network segmentation, private endpoints).
- Disable or protect Swagger UI in production. Remove unused endpoints and legacy versions.
- **CORS is not access control:** it only controls which browsers' scripts can read responses. Configure specific origins, but never rely on CORS to protect data.

**5. Verify continuously**
- Automated **authorization tests** for every endpoint (anonymous → 401, wrong role → 403, another branch's ID → 404) (Q272).
- Log and alert on authorization failures and enumeration patterns. Periodic penetration tests and access reviews.

---

### 283. What are refresh-token rotation and token revocation?

**Context:** short-lived **access tokens** (for example 5–15 minutes, JWT) are used for API calls. Longer-lived **refresh tokens** obtain new access tokens without the user logging in again (Part 2, Q79). Because refresh tokens are powerful and long-lived, they need extra protection.

**Refresh-token rotation:** every time a refresh token is used, the server **issues a new refresh token and invalidates the old one**. Each token is single-use.

**Reuse detection:** if an **already-used (rotated) refresh token** is presented again, either the legitimate client or an attacker has a stolen copy. The server **revokes the entire token family** (all tokens descended from the same login), forcing re-authentication.

```
Login → RT1 ─refresh→ RT2 (RT1 marked used) ─refresh→ RT3 (RT2 used)
Attacker replays stolen RT2 → reuse detected → revoke family {RT1, RT2, RT3} → user must log in again
```

**Data model and handling (opaque refresh tokens stored hashed)**
```csharp
public sealed class RefreshToken
{
    public Guid Id { get; init; }
    public string TokenHash { get; init; } = default!;      // SHA-256 of the random token, never the token itself
    public Guid FamilyId { get; init; }                     // all rotations from one login
    public string UserId { get; init; } = default!;
    public DateTime ExpiresAtUtc { get; init; }             // sliding expiry per token
    public DateTime FamilyExpiresAtUtc { get; init; }       // absolute session lifetime (e.g. 12 h for staff)
    public DateTime? UsedAtUtc { get; set; }
    public DateTime? RevokedAtUtc { get; set; }
    public string? RevokedReason { get; set; }
}

public async Task<TokenPair> RefreshAsync(string presentedToken, CancellationToken ct)
{
    var hash = Sha256(presentedToken);
    var token = await db.RefreshTokens.SingleOrDefaultAsync(t => t.TokenHash == hash, ct) ?? throw new SecurityTokenException("Invalid");

    if (token.UsedAtUtc is not null || token.RevokedAtUtc is not null)
    {
        await RevokeFamilyAsync(token.FamilyId, "Reuse detected", ct);      // possible theft
        throw new SecurityTokenException("Token reuse");
    }
    if (token.ExpiresAtUtc < clock.UtcNow || token.FamilyExpiresAtUtc < clock.UtcNow) throw new SecurityTokenException("Expired");

    token.UsedAtUtc = clock.UtcNow;
    var (newRaw, newEntity) = CreateRefreshToken(token.UserId, token.FamilyId, token.FamilyExpiresAtUtc);
    db.RefreshTokens.Add(newEntity);
    await db.SaveChangesAsync(ct);                                         // concurrency: unique/rowversion so two refreshes can't both win
    return new TokenPair(CreateAccessToken(token.UserId), newRaw);
}
```

**Token revocation:** invalidating tokens **before** they expire.
- **Refresh tokens** (stateful, stored server-side) are easy to revoke: mark them revoked on **logout, password change, role or permission change, account disable, suspected compromise**, or an admin "sign out all sessions".
- **Access tokens (JWTs)** are self-contained and validated without a database, so revocation is harder. Options:
  1. **Short lifetimes** (minutes), so a revoked user loses access quickly once refresh fails. This is the most common approach.
  2. A **deny-list** of revoked token IDs (`jti`) checked per request (for example in Redis), at the cost of a lookup.
  3. A **security stamp/version** claim compared with the user's current value (ASP.NET Core Identity's security stamp validation), checked periodically.
  4. **Reference (opaque) tokens + introspection** at the identity provider for high-security APIs.

**Storage on clients:** browser apps keep refresh tokens in **HttpOnly, Secure, SameSite cookies** (or use the BFF pattern), not in `localStorage`. Mobile apps use the OS secure store (Keychain/Keystore). Never put tokens in URLs or logs.

**Standards:** OAuth 2.0 Security Best Current Practice (RFC 9700) recommends sender-constrained refresh tokens or rotation for public clients. **RFC 7009** defines a token revocation endpoint. Identity products (Entra ID, Duende IdentityServer, Keycloak, OpenIddict) implement these, so prefer them over custom token servers.

---

### 284. How do you protect sensitive financial data in logs?

(Part 5, Q180 covered safe request/response logging. This answer focuses on **financial data classification and enforcement**.)

**1. Classify the data and define rules**
| Classification | Examples | Logging rule |
|---|---|---|
| **Secret** | Passwords, OTPs, PINs, tokens, API keys, card CVV | **Never log**, not even masked |
| **Highly sensitive PII/financial** | Full account numbers, card numbers (PAN), national ID / citizenship numbers, salary, credit score details | **Mask** (show the last 4 digits) or use a **token/hash** |
| **Personal** | Names, phone numbers, emails, addresses | Avoid by default; log internal IDs (`CustomerId`) instead |
| **Business identifiers** | LoanId, LoanNumber, TransactionRef, amounts (per policy) | Allowed; needed for troubleshooting |

**2. Log identifiers, not data:** `"Repayment posted for loan {LoanId}, ref {TransactionRef}"` is enough. Support staff can look up the details in the application with proper authorization.

**3. Enforce technically**
- **Typed logging DTOs** (log `new { cmd.LoanId, cmd.Amount }`, never the whole request or entity object).
- **Masking helpers** and **attributes** on sensitive properties, applied by a destructuring policy (Serilog) or the .NET **compliance/redaction** libraries (`Microsoft.Extensions.Compliance.Redaction`, which classifies data and redacts it in logging).
```csharp
public static partial class Log
{
    [LoggerMessage(EventId = 1201, Level = LogLevel.Information,
                   Message = "Disbursement {TransactionRef} sent for loan {LoanId} to account {MaskedAccount}")]
    public static partial void DisbursementSent(ILogger logger, string transactionRef, int loanId, string maskedAccount);
}
Log.DisbursementSent(logger, tx.Reference, loan.Id, Mask.Account(loan.DisbursementAccountNo));   // ************1234
```
- Disable `EnableSensitiveDataLogging()` (EF Core) and full-body HTTP logging in production. Check that exception messages don't contain sensitive values (for example, a validation message echoing an account number).
- Third-party SDK logs (HTTP client handlers, payment SDKs) can dump full payloads at Debug level. Configure their log levels.

**4. Protect the logs themselves:** role-based access to the log platform, encryption at rest and in transit, defined **retention** (keep only as long as needed), and an audit of who searched the logs.

**5. Detect leaks:** automated scanning of logs for patterns (16-digit card numbers with Luhn validation, JWT `eyJ` prefixes, `password=`), tests that assert sensitive values never appear in captured log output, and code review checklists.

**6. Remember compliance:** card data falls under **PCI DSS** (PAN must be masked; sensitive authentication data must never be stored). Banking regulators and data protection laws require protecting customer data. Logs are often the forgotten copy of that data.

---

### 285. How would you implement audit logging for sensitive operations?

(Part 6, Q199 covered **data-change** auditing for loans. This answer focuses on **security-relevant operations**.)

**What counts as a sensitive operation**
- **Authentication:** login success/failure, lockout, MFA changes, password reset.
- **Authorization changes:** user creation, role or permission assignment, approval limit changes, branch scope changes.
- **Financial actions:** approvals, disbursements, reversals, write-offs, interest-rate overrides, waivers.
- **Data access:** viewing full customer PII, **exports** (Excel/CSV of customer lists), document downloads, report generation.
- **Configuration and administrative actions:** product parameter changes, feature flags, production data fixes, impersonation or "login as" by support.

**What to record (an audit event)**
```csharp
public sealed record AuditEvent(
    string EventType,            // "Loan.Approved", "User.RoleAssigned", "Customer.ExportedPii"
    string ActorUserId, string? OnBehalfOf, string ActorRoles,
    string? TargetType, string? TargetId,
    string Outcome,              // Success / Denied / Failed
    string? Reason,              // comment or justification
    IReadOnlyDictionary<string, string?>? Details,   // e.g. old/new limit, row count exported (no sensitive values)
    string ClientIp, string UserAgent, string CorrelationId, DateTime OccurredAtUtc);
```
Record **denied attempts** too (403s on sensitive endpoints, failed logins), because they matter for detecting abuse.

**How to capture it consistently**
- An **`IAuditLogger` service** called explicitly in application services for business events (approval, export).
- An **action filter/endpoint filter** for declarative auditing of sensitive endpoints:
```csharp
[Audited("Customer.ViewPii")]
[HttpGet("customers/{id:int}/full-profile")]
public Task<ActionResult<CustomerFullDto>> GetFullProfile(int id) { /* ... */ }

public sealed class AuditedAttribute(string eventType) : Attribute, IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext ctx, ActionExecutionDelegate next)
    {
        var executed = await next();
        var audit = ctx.HttpContext.RequestServices.GetRequiredService<IAuditLogger>();
        var status = executed.HttpContext.Response.StatusCode;
        await audit.WriteAsync(eventType, targetId: ctx.RouteData.Values["id"]?.ToString(),
            outcome: executed.Exception is null && status < 400 ? "Success" : status == 403 ? "Denied" : "Failed");
    }
}
```
- Authentication events from the identity provider (sign-in logs) are collected centrally as well.

**Where and how to store it**
- A **separate audit store** (a separate database or schema, or a SIEM such as Microsoft Sentinel or Splunk), not mixed with debug logs.
- **Append-only:** the application identity can insert but not update or delete. Administrators of the application cannot edit audit records.
- **Tamper evidence:** a **hash chain** (each record stores `SHA256(previousHash + recordData)`) or a WORM/immutable storage tier. Periodic verification detects modification.
- **Write it reliably:** for business events, in the same transaction as the business change (outbox), so an approval cannot happen without its audit record.
- **Retention** per regulation (often many years for financial records), with archival.

**Use the audit data**
- **Alerts:** many failed logins, privilege changes outside working hours, large exports, an approver approving their own applications, a user acting outside their branch.
- **Periodic reviews:** user access reviews, privileged-activity reports for compliance and internal audit.
- **Investigations:** a searchable timeline by user, customer, or loan.

---

## 21. Git, deployment and DevOps

### 286. Explain Git merge and rebase.

Both integrate changes from one branch into another. They differ in **how history is recorded**.

**Merge:** combines the two histories and creates a **merge commit** with two parents. Existing commits are unchanged.
```
Before:                       After `git switch feature && git merge main`:
main:     A─B─C               main:     A─B─C
              \                             \     \
feature:       D─E            feature:       D─E───M   (M = merge commit)
```
**Rebase:** **replays** your branch's commits on top of the target branch, creating **new commits** (new SHAs) and a **linear history**.
```
After `git switch feature && git rebase main`:
main:     A─B─C
               \
feature:        D'─E'        (D', E' are rewritten copies of D, E)
```

```bash
# Keep a feature branch up to date with main
git fetch origin
git switch feature/loan-amendment
git rebase origin/main          # or: git merge origin/main
# after rebasing an already-pushed branch (only YOUR branch):
git push --force-with-lease     # safer than --force: fails if someone else pushed in the meantime
```

| | Merge | Rebase |
|---|---|---|
| History | True history with merge commits (branching visible) | Linear, cleaner history |
| Commits | Preserved (same SHAs) | Rewritten (new SHAs) |
| Safety on shared branches | Safe | **Dangerous**: rewriting commits others have pulled causes duplicate commits and confusion |
| Conflict resolution | Once, in the merge commit | Possibly per replayed commit |
| Traceability | Shows when a branch was integrated | Hides the parallel development |

**Golden rule:** **never rebase commits that others have based work on** (shared branches such as `main` and `develop`). Rebasing your own local or feature branch before opening or updating a pull request is fine.

**Common team conventions**
- Rebase (or merge) `main` into your feature branch to stay current, and resolve conflicts locally.
- Use interactive rebase (`git rebase -i`) to squash or reword messy work-in-progress commits before review.
- PR merge strategies: **squash merge** (one commit per PR, clean `main`), **merge commit** (preserves all commits), or **rebase merge** (linear, keeps individual commits). Choose one team standard.

---

### 287. What is the difference between Git merge and cherry-pick?

- **Merge** integrates **an entire branch's history** (all commits not yet in the target) into the target branch.
- **Cherry-pick** **copies one or more specific commits** onto the current branch as **new commits** (new SHAs), without bringing the rest of the source branch.

```bash
# Production hotfix was committed to main; apply only that fix to the release branch
git switch release/2026.12
git cherry-pick -x 4f2c9ab          # -x appends "(cherry picked from commit 4f2c9ab)" for traceability
git cherry-pick a1b2c3d..e4f5g6h    # a range (excludes the first commit; use a1b2c3d^..e4f5g6h to include it)
git cherry-pick --continue          # after resolving conflicts (or --abort)
```

| | Merge | Cherry-pick |
|---|---|---|
| What moves | All commits of a branch | Selected commits only |
| Commit identity | Same commits (merge commit added) | New commits with the same changes but different SHAs |
| Git's knowledge | Knows the branches are integrated | Doesn't know; later merges may show the change "twice" (usually resolved automatically, sometimes conflicts) |
| Typical use | Integrating features and releases | **Hotfix backports** to release/support branches; recovering a commit from an abandoned branch; applying a fix to multiple maintained versions |

**Risks and good practice**
- Cherry-picked commits that depend on earlier commits (not picked) may not compile or may behave differently. Pick the full set of dependent commits, and **build and test** on the target branch.
- Overuse leads to diverging branches with duplicated changes that are hard to reason about. Prefer merging when the whole branch should be integrated.
- Use `-x` and reference the work item or ticket so auditors and teammates can trace where a fix came from (useful in regulated environments).
- Typical hotfix flow: fix on a `hotfix/*` branch from the production tag → merge to `main` (and to the release branch), or fix on `main` and cherry-pick to the release branch, according to the team's branching strategy.

---

### 288. How do you resolve merge conflicts?

A conflict occurs when two branches change **the same lines** of a file (or one modifies a file the other deletes), so Git cannot decide automatically.

**Process**
```bash
git merge origin/main               # or rebase / cherry-pick → "CONFLICT (content): Merge conflict in LoanService.cs"
git status                          # lists conflicted files ("both modified")
```
```text
<<<<<<< HEAD
    var rate = product.BaseRate + riskPremium;
=======
    var rate = product.GetEffectiveRate(asOfDate);
>>>>>>> origin/main
```
1. **Understand both changes.** Read the related commits or PRs (`git log --merge -p <file>`), and talk to the other developer if the intent is unclear. Do not just pick one side.
2. **Edit the file to the correct combined result.** Remove the markers. Often the result is a combination of both changes (for example, the new method plus the risk premium).
3. Use a merge tool for complex files: Visual Studio / VS Code / Rider three-way merge (base, ours, theirs). `git checkout --ours <file>` / `--theirs <file>` takes one side entirely, but note that **during a rebase, "ours" and "theirs" are swapped** (ours = the branch being rebased onto).
4. **Build and run tests**, because a textually clean resolution can still be semantically wrong.
5. Mark it resolved and continue:
```bash
git add LoanService.cs
git merge --continue                # or: git rebase --continue / git cherry-pick --continue
# escape hatch: git merge --abort / git rebase --abort
```

**.NET-specific conflict hotspots**
| File | Advice |
|---|---|
| **EF Core migrations / `ModelSnapshot.cs`** | Don't hand-merge snapshots casually. Typically keep `main`'s migrations, then **remove and re-create** your own migration on top so the snapshot is regenerated correctly |
| **EDMX (EF6)** | Huge XML, very hard to merge. Coordinate model updates (one person at a time) and regenerate from the database where possible |
| `.csproj` / `packages.config` / `Directory.Packages.props` | Merge both package references; restore and build to verify; avoid unnecessary formatting changes |
| `.sln` files | Usually mechanical; re-add projects with `dotnet sln add` if the file is corrupted |
| Lock files (`package-lock.json`) | Regenerate (`npm install`) rather than hand-merging |
| Resource/translation files | Merge entries carefully; check for duplicate keys |

**Preventing painful conflicts**
- **Small, short-lived branches and PRs.** Integrate frequently (pull or rebase `main` daily).
- Avoid mass reformatting mixed with logic changes. Enforce formatting via `.editorconfig` / `dotnet format` so formatting doesn't produce conflicts.
- Split very large files (2,000-line controllers, Part 4 Q135), which are conflict magnets.
- `git rerere` ("reuse recorded resolution") helps when the same conflict recurs during repeated rebases.

---

### 289. What is CI/CD?

**CI/CD** is the practice of automating how code changes are integrated, tested, and released.

| Term | Meaning |
|---|---|
| **Continuous Integration (CI)** | Developers integrate (merge) changes into the main branch **frequently** (at least daily). **Every change triggers an automated build and test run**, so integration problems are found within minutes, not weeks |
| **Continuous Delivery (CD)** | Every change that passes the pipeline is **automatically prepared for release** (built, tested, packaged, deployed to test/staging). **Production deployment is a business decision**, often a manual approval click |
| **Continuous Deployment** | Every change that passes all stages is **deployed to production automatically**, with no manual approval |

**Typical pipeline stages**
```
Commit/PR → Build → Unit tests → Static analysis & security scans → Package (artifact/image)
         → Deploy to Test → Integration/API tests → Deploy to Staging/UAT → Smoke & acceptance tests
         → Approval (manual gate) → Deploy to Production → Smoke tests → Monitoring/alerts
```

**Benefits**
- **Fast feedback:** a broken build or failing test is found within minutes of the change.
- **Repeatable, reliable releases:** the same scripted process every time. No "it only works when one particular person deploys it manually".
- **Smaller, lower-risk releases** that are easier to roll back (Part 7, Q265).
- **Auditability:** who changed what, who approved it, and what was deployed when, which is important for banking change-management and audit requirements.

**Enablers:** version control for everything (code, pipeline YAML, infrastructure as code, database scripts), automated tests, build once and deploy the **same artifact** to every environment, environment-specific configuration outside the artifact (Q294), feature flags, and monitoring.

**In regulated banking environments**, continuous *delivery* with **approval gates**, segregation of duties (the developer who wrote the code is not the only approver of the production release), and change tickets is more common than fully automatic continuous *deployment*.

---

### 290. How would you implement a CI/CD pipeline for an ASP.NET Core application?

**Example: GitHub Actions** (Azure DevOps Pipelines YAML has equivalent stages, jobs, and environments with approvals).

```yaml
name: loan-api

on:
  pull_request:
    branches: [ main ]
  push:
    branches: [ main ]

jobs:
  build-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-dotnet@v4
        with:
          dotnet-version: '8.0.x'
      - run: dotnet restore
      - run: dotnet build --no-restore -c Release
      - run: dotnet format --verify-no-changes            # style gate
      - run: dotnet test --no-build -c Release --collect:"XPlat Code Coverage" --logger trx
      - run: dotnet list package --vulnerable --include-transitive
      - run: dotnet publish src/LoanApi/LoanApi.csproj -c Release -o out/app --no-build
      - run: |
          dotnet tool install --global dotnet-ef
          dotnet ef migrations bundle --project src/LoanApi.Infrastructure --startup-project src/LoanApi -o out/efbundle --self-contained -r linux-x64
      - uses: actions/upload-artifact@v4
        with:
          name: loan-api
          path: out/

  deploy-staging:
    needs: build-test
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    environment: staging                                 # environment-scoped secrets
    steps:
      - uses: actions/download-artifact@v4
        with: { name: loan-api, path: out }
      - run: ./out/efbundle --connection "${{ secrets.DB_CONNECTION }}"       # apply migrations first (expand-only changes)
      - run: ./scripts/deploy.sh staging out/app                              # e.g. az webapp deploy / Web Deploy / container push
      - run: ./scripts/smoke-test.sh https://staging.loans.example/health

  deploy-production:
    needs: deploy-staging
    runs-on: ubuntu-latest
    environment: production                              # required reviewers = manual approval gate
    steps:
      - uses: actions/download-artifact@v4
        with: { name: loan-api, path: out }
      - run: ./out/efbundle --connection "${{ secrets.DB_CONNECTION }}"
      - run: ./scripts/deploy.sh production out/app      # blue/green or slot swap
      - run: ./scripts/smoke-test.sh https://loans.example/health
```

**Design points to explain**
1. **PR validation:** every pull request runs build, tests, and analysis. **Branch protection** requires passing checks and code review before merging to `main`.
2. **Build once, deploy many:** the same artifact (published output, container image, or migration bundle) is promoted through staging to production. No rebuilding per environment.
3. **Quality and security gates:** unit + integration tests (Testcontainers for SQL Server), coverage on new code, SonarQube/CodeQL (SAST), dependency vulnerability scanning, secret scanning, and container image scanning if using Docker.
4. **Database changes** are applied by the pipeline as **idempotent scripts or EF migration bundles**, using a separate deployment identity, before the app deployment (Q295; Part 7, Q264).
5. **Configuration and secrets** come from environment-scoped secrets or Key Vault. Nothing environment-specific is baked into the artifact (Q294).
6. **Deployment strategy:** Azure App Service **deployment slots** (deploy to staging slot → warm up → swap), blue/green, rolling deployment, or IIS Web Deploy for on-premises servers (Q293).
7. **Post-deployment verification:** health checks (`app.MapHealthChecks("/health")` including database and dependency checks), smoke tests on critical flows, monitoring dashboards, and **automatic or one-click rollback** (Part 7, Q265).
8. **Approvals and audit trail:** production requires approval from someone other than the author. The pipeline history records who deployed which commit and when.

**Legacy .NET Framework / MVC 5 equivalent:** a Windows build agent with `msbuild /p:DeployOnBuild=true /p:PublishProfile=...` or `/t:Package` to create a **Web Deploy package**, `vstest.console` for tests, `web.config` transforms or tokenization per environment, and deployment with `msdeploy.exe` to IIS servers, or Azure DevOps release pipelines with deployment groups.

---

### 291. What is Docker?

**Docker** is a platform for building, shipping, and running applications in **containers**: lightweight, isolated processes that package an application **with its runtime, libraries, and configuration defaults**, so it runs the same way on a developer laptop, a CI server, and production.

**Containers vs virtual machines**
| | Container | Virtual machine |
|---|---|---|
| Isolation | Process-level (shares the host OS kernel; namespaces + cgroups) | Full guest OS on a hypervisor |
| Size | MBs (app + runtime layers) | GBs (entire OS) |
| Startup | Seconds or less | Minutes |
| Density | Many per host | Fewer |
| OS | Linux containers on a Linux kernel; Windows containers on a Windows host | Any guest OS |

**Benefits for .NET teams:** environment consistency ("works on my machine" problems shrink), fast and reproducible deployments, easy local dependencies (`docker run` SQL Server, Redis, RabbitMQ for development and **Testcontainers** in tests), and a foundation for orchestration (Kubernetes, Azure Container Apps, AWS ECS).

**Multi-stage Dockerfile for an ASP.NET Core 8 API**
```dockerfile
# Build stage: full SDK
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY ["src/LoanApi/LoanApi.csproj", "src/LoanApi/"]
COPY ["src/LoanApi.Application/LoanApi.Application.csproj", "src/LoanApi.Application/"]
COPY ["src/LoanApi.Infrastructure/LoanApi.Infrastructure.csproj", "src/LoanApi.Infrastructure/"]
RUN dotnet restore "src/LoanApi/LoanApi.csproj"            # cached layer while project files don't change
COPY . .
RUN dotnet publish "src/LoanApi/LoanApi.csproj" -c Release -o /app/publish /p:UseAppHost=false

# Runtime stage: small ASP.NET runtime image only
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS final
WORKDIR /app
COPY --from=build /app/publish .
USER $APP_UID                                               # .NET 8 images include a non-root 'app' user
EXPOSE 8080                                                 # .NET 8 images listen on 8080 by default
ENTRYPOINT ["dotnet", "LoanApi.dll"]
```
```bash
docker build -t loanapi:1.4.2 .
docker run -d -p 8080:8080 -e ASPNETCORE_ENVIRONMENT=Staging -e ConnectionStrings__LoanDb="..." loanapi:1.4.2
```
.NET 8+ can also build images without a Dockerfile: `dotnet publish /t:PublishContainer`.

**Production considerations:** no secrets in images (inject at runtime), small base images and regular rebuilds for security patches, image vulnerability scanning, health checks, logging to stdout, resource limits, and persistent data **outside** containers (databases, file storage). **Legacy .NET Framework apps** require **Windows containers** (`mcr.microsoft.com/dotnet/framework/aspnet`), which are much larger and less common. Modernization to .NET is often a prerequisite for comfortable containerization.

**Your experience:** treat Docker as a preparation topic unless you have used it. Explaining a Dockerfile and the image/container distinction confidently is usually enough at this level.

---

### 292. What is the difference between a Docker image and container?

| | Image | Container |
|---|---|---|
| What it is | A **read-only template**: filesystem layers + metadata (entrypoint, environment defaults, exposed ports) | A **running (or stopped) instance** of an image |
| Analogy | A **class** (or an installer/ISO) | An **object** (or a running installed program) |
| State | Immutable; never changes once built | Has a **thin writable layer** on top of the image layers; runtime state, processes, network |
| Created by | `docker build` (from a Dockerfile) / pulled from a registry | `docker run` / `docker create` |
| Stored in | Registries (Docker Hub, Azure Container Registry, GitHub Container Registry) and local cache | On a host, managed by the container runtime |
| Identity | Tag (`loanapi:1.4.2`) and immutable **digest** (`sha256:...`) | Container ID/name |
| Lifetime | Long-lived, versioned artifact | Ephemeral: stop, remove, replace |
| Count | One image | Many containers can run from the same image simultaneously (scaling out) |

```bash
docker build -t loanapi:1.4.2 .                         # create an image
docker images                                           # list images
docker run -d --name loanapi-1 -p 8081:8080 loanapi:1.4.2   # container 1
docker run -d --name loanapi-2 -p 8082:8080 loanapi:1.4.2   # container 2 from the same image
docker ps                                               # running containers
docker logs loanapi-1
docker stop loanapi-1 && docker rm loanapi-1            # container gone; the image remains
```

**Key implications**
- **Layers are shared:** containers from the same image share read-only layers (efficient). Images that share base layers (`aspnet:8.0`) download them only once.
- **Containers are disposable:** anything written inside the container's writable layer (uploaded documents, logs written to files) is **lost** when the container is removed. Use **volumes** or external storage (blob storage, databases), and log to stdout.
- **Immutability enables reliable deployments:** the same image digest runs in staging and production, and a rollback means running the previous image tag (Part 7, Q265).
- Use **specific tags or digests** in production, not `latest`, so deployments are reproducible.

---

### 293. How do you deploy an ASP.NET application to IIS?

**A. ASP.NET Core (.NET 6/8+) on IIS**

**Server preparation (once)**
1. Install the IIS role (with required features: Static Content, Windows Authentication if needed, etc.).
2. Install the **.NET Hosting Bundle** matching the app's runtime version. It installs the runtime and the **ASP.NET Core Module (ANCM)**. Restart IIS (or run `net stop was /y` then `net start w3svc`).
3. Create an **application pool** with **.NET CLR version = "No Managed Code"** (ASP.NET Core runs its own runtime) and an appropriate identity (`ApplicationPoolIdentity` or a domain service account for Windows-authenticated SQL access).
4. Create the **site**: physical path, **HTTPS binding with a certificate**, host name. Grant the app pool identity read access to the folder and write access only where needed (logs, temp uploads).

**Publish and deploy**
```bash
dotnet publish src/LoanApi/LoanApi.csproj -c Release -o C:\deploy\LoanApi\1.4.2
```
- The publish output includes a generated **`web.config`** that tells IIS to run the app via ANCM:
```xml
<aspNetCore processPath="dotnet" arguments=".\LoanApi.dll" hostingModel="inprocess" stdoutLogEnabled="false" stdoutLogFile=".\logs\stdout">
  <environmentVariables>
    <environmentVariable name="ASPNETCORE_ENVIRONMENT" value="Production" />
  </environmentVariables>
</aspNetCore>
```
- **Hosting models:** **in-process** (default, runs inside `w3wp.exe`, faster) vs **out-of-process** (IIS reverse-proxies to Kestrel in a separate `dotnet` process).
- **Zero-downtime-ish file deployment:** drop an **`app_offline.htm`** in the site root (ANCM shuts down the app and releases file locks), copy the new files, then remove `app_offline.htm`. Alternatives: **Web Deploy (msdeploy)** with the `-enableRule:AppOffline` rule, or deploy to a new versioned folder and switch the site's physical path (which also makes rollback easy).
- With multiple servers behind a load balancer, drain one server at a time (rolling deployment).

**B. Legacy ASP.NET MVC 5 (.NET Framework) on IIS**
- App pool with **.NET CLR v4.0**, **Integrated** pipeline mode.
- Publish via Visual Studio publish profiles or MSBuild (`/p:DeployOnBuild=true /p:PublishProfile=Release`), producing files or a **Web Deploy package**. **`web.config` transforms** (`Web.Release.config`) set production values (Q294).
- Ensure `<compilation debug="false">` and `customErrors` are configured for production.
- Deployment replaces files in place. Changing `web.config` or the `bin` folder **restarts the app domain** automatically (in-memory session and cache are lost).

**Post-deployment checklist (both)**
- Smoke-test critical pages and endpoints. Check health endpoints and Event Viewer/logs.
- Confirm the correct environment configuration (connection strings point to production, not UAT).
- App pool settings: idle timeout / **AlwaysRunning** + **Preload Enabled** for warm starts, recycling schedule off-peak (Part 7, Q244).
- Troubleshooting startup errors: **500.30/500.31** for ASP.NET Core (enable stdout logging temporarily), Event Viewer, and Failed Request Tracing (Part 7, Q263).

---

### 294. What are environment-specific configurations?

Settings that **differ between environments** (Development, Test, UAT/Staging, Production) while the **same build artifact** is deployed everywhere. Examples: connection strings, external API URLs (credit bureau sandbox vs production), logging levels, feature flags, email/SMS sending (disabled or redirected outside production), CORS origins, cache durations, and secrets.

**ASP.NET Core configuration model**
- `ASPNETCORE_ENVIRONMENT` (or `DOTNET_ENVIRONMENT`) selects the environment (`Development`, `Staging`, `Production`, or custom names like `UAT`).
- Providers are layered, and **later sources override earlier ones**:
  1. `appsettings.json` (shared defaults)
  2. `appsettings.{Environment}.json` (for example `appsettings.Production.json`)
  3. User Secrets (Development only)
  4. **Environment variables** (`ConnectionStrings__LoanDb`; double underscore = section separator)
  5. Command-line arguments
  6. Key Vault or other providers added explicitly (secrets)

```json
// appsettings.json
{ "CreditBureau": { "BaseUrl": "https://sandbox.bureau.example/", "TimeoutSeconds": 10 },
  "Notifications": { "SendSms": false },
  "Logging": { "LogLevel": { "Default": "Information" } } }

// appsettings.Production.json  (no secrets here)
{ "CreditBureau": { "BaseUrl": "https://api.bureau.example/" },
  "Notifications": { "SendSms": true },
  "Logging": { "LogLevel": { "Default": "Warning" } } }
```
```csharp
builder.Services.AddOptions<CreditBureauOptions>()
    .Bind(builder.Configuration.GetSection("CreditBureau"))
    .ValidateDataAnnotations()
    .ValidateOnStart();                               // fail fast at startup if config is missing/invalid
```

**Legacy .NET Framework: `web.config` transforms**
```xml
<!-- Web.Release.config -->
<connectionStrings>
  <add name="LoanEntities" connectionString="metadata=res://*/...;provider connection string=&quot;data source=PRODSQL;initial catalog=LoanDb;integrated security=True&quot;"
       xdt:Transform="SetAttributes" xdt:Locator="Match(name)" />
</connectionStrings>
<system.web>
  <compilation xdt:Transform="RemoveAttributes(debug)" />
  <customErrors mode="On" xdt:Transform="Replace" />
</system.web>
```
Transforms are applied at **publish** time per build configuration, so each environment needs its own build or package. That is weaker than "build once". Alternatives: pipeline **tokenization/variable substitution** at deploy time, or **configuration builders** (.NET Framework 4.7.1+) that read environment variables or Key Vault at runtime.

**Best practices**
- **Same artifact, different configuration**: never rebuild per environment in modern pipelines.
- **No secrets in config files.** Use secret stores (Q281).
- **Safe defaults:** the default configuration should be **non-production and harmless** (sandbox URLs, SMS disabled). Production values are applied explicitly. This prevents a test environment accidentally sending SMS to real customers or calling the production core banking system, which is a real and costly class of incident.
- Keep `if (env.IsProduction())` checks in code minimal. Prefer configuration values and feature flags, so behaviour is testable.
- Version configuration (in the repository or pipeline variable groups), and **review changes** like code.
- Make it visible: log the environment name and app version at startup, and show the environment in the UI header (for example, a "UAT" banner) so users don't confuse environments.

---

### 295. How do you manage database migrations during deployment?

(Part 7, Q264 covered **writing safe schema changes**: expand/contract, online operations, batching, backups. This answer focuses on the **deployment mechanics**.)

**1. Choose a migration mechanism and keep it in source control**
| Tool | Approach | Typical use |
|---|---|---|
| **EF Core migrations** | Code-first migration classes + model snapshot; `__EFMigrationsHistory` table records applied migrations | Code-first applications |
| **EF6 migrations** | Similar; `migrate.exe` or `Update-Database -Script` | Legacy code-first EF6 |
| **SSDT / DACPAC** (`SqlPackage`) | Declarative: the desired schema is compared with the target and a diff script is generated | Database-first teams, DBA-managed schemas, legacy EDMX projects |
| **DbUp / Flyway / RoundhousE** | Ordered, versioned SQL scripts with a journal table | Teams preferring explicit SQL scripts |

**2. Generate deployable artifacts in CI, review them, apply them in CD**
```bash
# Option A: idempotent SQL script (reviewable by DBAs; safe to rerun)
dotnet ef migrations script --idempotent -o artifacts/migrate.sql

# Option B: migration bundle (.NET 6+): a self-contained executable applying pending migrations
dotnet ef migrations bundle --self-contained -r win-x64 -o artifacts/efbundle.exe
artifacts\efbundle.exe --connection "<from secret store>"

# DACPAC: generate the script for review, then publish
SqlPackage /Action:Script  /SourceFile:LoanDb.dacpac /TargetConnectionString:"..." /OutputPath:deploy.sql
SqlPackage /Action:Publish /SourceFile:LoanDb.dacpac /TargetConnectionString:"..." /p:BlockOnPossibleDataLoss=true
```
- **Review generated SQL** in the pull request or release (EF can produce destructive operations: drops, table rebuilds). For DACPAC, keep **`BlockOnPossibleDataLoss=true`**.
- Test the scripts against a **production-like copy** in staging, measuring duration and locking (Part 7, Q264).

**3. Apply migrations as a pipeline step, not at application startup (in production)**
- Avoid `context.Database.Migrate()` at startup in production. Multiple instances starting together can race, the application identity would need DDL permissions (least privilege violation), failures happen mid-startup, and there is no review or approval point. It is acceptable for local development and simple single-instance internal tools.
- Use a **dedicated deployment identity** with DDL rights. The **runtime application identity** has only data permissions (`db_datareader`/`db_datawriter` or specific `EXECUTE`/`SELECT`/`INSERT` grants).

**4. Order and compatibility**
- **Expand** migrations (additive) run **before** the new application version is deployed. The old version keeps working with them.
- **Contract** migrations (drops, `NOT NULL` tightening) run in a **later release**, after no running version uses the old schema.
- With blue/green or rolling deployments, both versions run against the same database simultaneously, so backward compatibility is mandatory.

**5. Safety and auditability**
- A backup or point-in-time restore point before deployment, a maintenance window for heavy operations, and monitoring of blocking during execution.
- The migration history table, plus pipeline logs, show **which migrations ran where and when**. **Drift detection** (DACPAC compare, or checking that `__EFMigrationsHistory` matches expectations) catches manual hotfixes applied directly to production.
- **Data migrations** (backfills, reference data) are versioned scripts too. They must be idempotent and batched for large tables.
- **Rollback strategy:** prefer forward fixes. EF `Down()` migrations are rarely safe for production data. Restoring a backup loses newer transactions, which is a last resort in financial systems (Part 7, Q264–Q265).

**Legacy note:** many older MVC/EF6 database-first systems deploy schema changes as **manually executed SQL scripts** sent to DBAs. A practical improvement is to put those scripts in source control with **DbUp** (or SSDT) and run them from the pipeline with a journal table. This gives repeatability and an audit trail without changing the development model.

---

## Interview delivery tips
- **Testing:** show a balanced strategy: many unit tests for domain and financial logic, integration tests with `WebApplicationFactory` + a real SQL Server for data access and APIs, and a few end-to-end tests. Be honest about how much TDD and coverage you have used in practice.
- **Security:** use the pattern **threat → example in a banking app → primary defence → defence in depth**. Mention OWASP Top 10 categories, least privilege, and that frameworks (Razor encoding, EF parameterization, Identity password hashing, antiforgery) should be used rather than custom solutions.
- **Git:** know the golden rule for rebasing, when to cherry-pick (hotfix backports), and how to handle EF migration and EDMX conflicts.
- **DevOps:** emphasize "build once, deploy many", configuration outside the artifact, migrations as a reviewed pipeline step, approvals for production, and rollback readiness. Relate them to the deployment process you actually used (manual IIS deployment, scripts to DBAs, or pipelines) and how you would improve it.
- Present Docker and container orchestration as preparation knowledge unless you have used them in production.

---

## Question coverage checklist

**Section 19 – Software testing (266–275)**
- [x] 266 – Unit testing vs integration testing
- [x] 267 – xUnit
- [x] 268 – Mocking
- [x] 269 – Moq
- [x] 270 – Mock vs stub vs fake
- [x] 271 – Unit-testing a service that depends on a repository
- [x] 272 – Testing an API endpoint
- [x] 273 – Test-driven development
- [x] 274 – Code coverage
- [x] 275 – Testing a financial calculation service

**Section 20 – Application security (276–285)**
- [x] 276 – SQL Injection and prevention
- [x] 277 – Cross-Site Scripting (XSS)
- [x] 278 – Cross-Site Request Forgery (CSRF)
- [x] 279 – Password storage
- [x] 280 – Hashing vs encryption
- [x] 281 – Securing sensitive configuration
- [x] 282 – Preventing unauthorized access to REST APIs
- [x] 283 – Refresh-token rotation and token revocation
- [x] 284 – Protecting sensitive financial data in logs
- [x] 285 – Audit logging for sensitive operations

**Section 21 – Git, deployment and DevOps (286–295)**
- [x] 286 – Git merge and rebase
- [x] 287 – Git merge vs cherry-pick
- [x] 288 – Resolving merge conflicts
- [x] 289 – CI/CD
- [x] 290 – CI/CD pipeline for ASP.NET Core
- [x] 291 – Docker
- [x] 292 – Docker image vs container
- [x] 293 – Deploying an ASP.NET application to IIS
- [x] 294 – Environment-specific configurations
- [x] 295 – Database migrations during deployment

**Total: 30 questions (266–295). No questions omitted.**
