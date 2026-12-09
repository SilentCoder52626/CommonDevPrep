# Part 8 – Testing, Security and DevOps: Interview multiple-choice questions

### Q266

**Question:** A `LoanQueryService` passes all its unit tests (repository mocked with Moq), but in production `GetOverdueLoansAsync` throws because a LINQ expression using a custom C# helper method cannot be translated to SQL. Which test would have caught this before release?

- [ ] A unit test with `MockBehavior.Strict` on the repository mock
- [ ] A unit test that verifies the repository method was called exactly once
- [x] An integration test running the query against a real SQL Server database
- [ ] A unit test that raises branch coverage of the service to 100%

**Explanation:** Query translation happens inside EF Core's SQL Server provider, which only an integration test against a real database exercises. Strict mocks, call verification and coverage all stay on the mocked side and never execute the real LINQ-to-SQL translation.

### Q267

**Question:** In an xUnit test class, a `private readonly List<Repayment> _posted = new();` field is filled by one `[Fact]`. Another `[Fact]` in the same class asserts that `_posted` is empty. What happens?

- [x] It passes, because xUnit creates a new instance of the test class for every test
- [ ] It fails if the first test runs earlier, because the field is shared across the class
- [ ] It fails randomly, because tests in the same class run in parallel on one instance
- [ ] It passes only if the class implements `IClassFixture<T>` to reset state

**Explanation:** xUnit constructs a fresh test-class instance per test, so instance fields are never shared between tests. Sharing state across a class requires an explicit `IClassFixture<T>`; tests inside one class run sequentially by default, while parallelism happens across collections.

### Q268

**Question:** You are unit-testing `LoanApprovalService`, which uses an `ICreditBureauClient`, a `Loan` entity, a `Money` value object and `TimeProvider`. Which set of dependencies should you normally replace with test doubles?

- [ ] `Loan`, `Money` and `ICreditBureauClient`, so that the service under test is fully isolated
- [x] `ICreditBureauClient` and `TimeProvider`, the boundary and the clock
- [ ] Only `Loan` and `Money`, because entities carry most of the business logic
- [ ] All four, because a unit test must not touch any other class

**Explanation:** Mock what crosses a boundary (the external bureau) or is non-deterministic (time, via `FakeTimeProvider`). Entities and value objects are part of the logic under test; mocking them makes tests brittle and tests the mocks rather than the behaviour.

### Q269

**Question:** Using Moq with default settings, what does this test observe?

```csharp
var repo = new Mock<ILoanRepository>();
repo.Setup(r => r.GetAsync(42, It.IsAny<CancellationToken>()))
    .ReturnsAsync(activeLoan);

var loan = await repo.Object.GetAsync(7, CancellationToken.None);
Console.WriteLine(loan is null);
```

- [ ] It throws `MockException` because no setup matches the argument `7`
- [ ] It prints `False`, because the setup returns `activeLoan` for any id
- [ ] It throws `NullReferenceException` because the returned task is `null`
- [x] It prints `True`, because unmatched calls return a default result

**Explanation:** Moq's default behaviour is Loose: calls with no matching setup return defaults, and for `Task<T>` that is a completed task whose result is `default` (here `null`). Only `MockBehavior.Strict` would throw a `MockException`.

### Q270

**Question:** A test uses an `InMemoryLoanRepository` backed by a `Dictionary<int, Loan>`, shared across many test classes, and asserts on its contents after the service runs. What kind of test double is it?

- [ ] A stub, because it hands back canned answers to every call it receives
- [ ] A mock, because the test inspects it after the action
- [ ] A spy, because it records every loan that was added
- [x] A fake, because it is a working but simplified implementation

**Explanation:** A fake has real (simplified) behaviour that is not fit for production, and tests assert on its state. A stub only returns hard-coded answers, and a mock is pre-programmed with expectations that verify interactions.

### Q271

**Question:** `RepaymentService.PostAsync` should reject a repayment larger than the outstanding balance. Which test gives the strongest evidence that the rule is implemented correctly?

- [ ] Verify that `ILoanRepository.GetAsync` was called once with the loan id
- [ ] Assert that the method completes without throwing for a repayment amount of 12,000
- [x] Assert an `Invalid` result, an unchanged balance, and no `SaveChangesAsync` call
- [ ] Use `MockBehavior.Strict` on every dependency so unexpected calls fail the test

**Explanation:** The rule is about outcomes: a rejection status, no change to loan state, and nothing persisted. Verifying that the loan was loaded or using strict mocks only checks interactions and says nothing about whether the over-payment was refused.

### Q272

**Question:** You want an automated test that proves `POST /api/v1/loans` returns 403 when the caller lacks the `LoanOfficer` role and 400 for a negative amount. What is the best approach?

- [ ] Instantiate `LoansController` directly and call `Create` with a model built in the test
- [ ] Unit-test the validator and the authorization policy separately with mocked dependencies
- [ ] Deploy to a test server and run a Postman collection manually before each release
- [x] Send HTTP requests through `WebApplicationFactory<Program>` with a test auth handler

**Explanation:** `WebApplicationFactory` runs the real pipeline in memory, so routing, model binding, validation, authentication and authorization all execute. Calling the controller directly bypasses filters, model validation and `[Authorize]`, so it cannot show the 400 or 403.

### Q273

**Question:** In a TDD cycle for a new `PenaltyCalculator`, you have just written a test that fails. What should you do next?

- [ ] Design the complete calculator, including grace periods, so later tests pass at once
- [x] Write the simplest code that makes this test pass, then refactor with all tests green
- [ ] Refactor the existing code first so the new feature fits cleanly, then fix the test
- [ ] Add the remaining edge-case tests so the whole requirement is specified before coding

**Explanation:** Red-Green-Refactor: after a failing test, write the minimum code to turn it green, then improve the design while tests stay green. Designing everything up front or adding many failing tests at once abandons the short feedback loop that TDD relies on.

### Q274

**Question:** A team reports 95% line coverage on the interest module, yet a production bug slipped through where `>` should have been `>=`. Which practice most directly reveals this kind of weakness in the tests?

- [ ] Raising the coverage gate to 100% line coverage for the module
- [ ] Switching the metric from line coverage to method coverage
- [x] Running mutation testing (for example Stryker.NET) on the module
- [ ] Excluding generated code so the coverage figure becomes more accurate

**Explanation:** Mutation testing changes operators such as `>` to `>=` and checks whether any test fails; surviving mutants expose weak assertions. Coverage only shows that lines executed, so even 100% can coexist with tests that never check the boundary.

### Q275

**Question:** A developer writes golden EMI tests for a loan calculator. Why does this code fail to compile?

```csharp
[Theory]
[InlineData(1_000_000m, 12m, 12, 88_848.79m)]
public void Emi_matches_reference(decimal p, decimal r, int n, decimal expected)
    => Assert.Equal(expected, _calc.CalculateEmi(p, r, n));
```

- [ ] `[Theory]` requires a `[MemberData]` attribute and cannot use `[InlineData]` alone
- [ ] xUnit cannot pass more than three values through `[InlineData]`
- [ ] `Assert.Equal` has no overload for comparing two `decimal` values
- [x] `decimal` is not a valid attribute argument type in C#

**Explanation:** C# attribute arguments must be compile-time constants of primitive types, strings, `Type` or enums, and `decimal` is not one of them. Use `TheoryData<...>` with `[MemberData]` (or strings converted carefully); `[InlineData]` itself works fine with `[Theory]` for valid types.

### Q276

**Question:** In EF Core, `no` holds a citizenship number typed by the user. Which call is vulnerable to SQL injection?

- [x] `db.Customers.FromSqlRaw($"SELECT * FROM dbo.Customer WHERE CitizenshipNo = '{no}'")`
- [ ] `db.Customers.FromSql($"SELECT * FROM dbo.Customer WHERE CitizenshipNo = {no}")`
- [ ] `db.Customers.FromSqlInterpolated($"SELECT * FROM dbo.Customer WHERE CitizenshipNo = {no}")`
- [ ] `db.Customers.Where(c => c.CitizenshipNo == no).ToListAsync()`

**Explanation:** `FromSqlRaw` receives an already-built string, so the interpolation pastes the input straight into the SQL text. `FromSql` and `FromSqlInterpolated` take a `FormattableString` and turn each hole into a parameter, and LINQ queries are parameterized automatically.

### Q277

**Question:** A loan "remarks" field is shown to credit officers with `@Html.Raw(Model.Remarks)` so line breaks render. An applicant saves `<script>` content in that field. What is the correct primary fix?

- [ ] Add a regex filter on input that removes `<script>` tags before the remarks are saved
- [ ] Mark the authentication cookie `HttpOnly` so the script cannot read it
- [x] Render it encoded with `@Model.Remarks`, or use an allow-list HTML sanitizer
- [ ] Restrict CORS to the bank's own origin so injected scripts cannot run

**Explanation:** This is stored XSS, and the defence is context-aware output encoding; `Html.Raw` switches it off, so only trusted or sanitized HTML belongs there. Home-made regex filters are easy to bypass, `HttpOnly` only limits the damage, and CORS does not stop scripts on your own page.

### Q278

**Question:** Which statement about Cross-Site Request Forgery is accurate?

- [x] An API authenticated only by a bearer token in the `Authorization` header is not exposed to classic CSRF
- [ ] Restricting CORS to the bank's origin stops a malicious site from submitting a cross-site form POST
- [ ] Marking the authentication cookie `HttpOnly` prevents the browser from attaching it to any forged cross-site request
- [ ] Using GET instead of POST for the approve action avoids CSRF because forms cannot trigger it

**Explanation:** Browsers attach cookies automatically but never add an `Authorization` header on their own, so bearer-token APIs are not hit by classic CSRF (they must guard tokens against XSS instead). CORS only controls reading responses, `HttpOnly` only hides the cookie from scripts, and a GET can be triggered by an `<img>` tag.

### Q279

**Question:** A legacy staff portal is moving away from storing passwords as unsalted SHA-1. Which replacement is appropriate?

- [ ] SHA-256 of the password combined with a unique random salt per user
- [x] ASP.NET Core Identity's `PasswordHasher<TUser>` (salted PBKDF2)
- [ ] AES-256 encryption of the password, with the key kept in Azure Key Vault
- [ ] SHA-512 applied twice with one application-wide secret pepper

**Explanation:** Passwords need a salted, deliberately slow, upgradeable hash (PBKDF2, bcrypt, scrypt, Argon2id). A salted SHA-256 defeats rainbow tables but is still fast enough for GPU brute force, and encryption is reversible, so a key leak exposes every password.

### Q280

**Question:** Citizenship numbers are stored encrypted with AES-GCM using a random nonce per row. Branch staff must still find a customer by exact citizenship number. What is the secure way to support this lookup?

- [ ] Encrypt the search term with a fresh nonce and compare it with the stored ciphertext
- [ ] Store a plain SHA-256 hash of the number beside the ciphertext and search on it
- [ ] Store a Base64 copy of the number, which keeps it unreadable to casual viewers
- [x] Store an HMAC of the normalized number, keyed with a secret, as a blind index

**Explanation:** A keyed HMAC gives a deterministic, searchable value that an attacker cannot recompute without the key. Randomized encryption never produces the same ciphertext twice, an unkeyed hash of a short, structured ID can be brute-forced by enumeration, and Base64 is just encoding.

### Q281

**Question:** A developer pushed `appsettings.Production.json` with the SQL Server password to the team's private Git repository and removed it in the next commit an hour later. What is the essential next step?

- [ ] Nothing more, because the file is gone from the latest commit and the repository is private
- [ ] Rewrite history with a force-push so the secret disappears from every branch
- [x] Rotate the password, then load it from a secret store such as Key Vault or User Secrets
- [ ] Encrypt `appsettings.Production.json` with `aspnet_regiis` and commit it again

**Explanation:** Repository history (and every clone of it) keeps the old commit, so the secret must be treated as leaked and rotated. Rewriting history alone cannot recall existing copies, and `aspnet_regiis` protects `web.config` sections on a server, not files committed to Git.

### Q282

**Question:** In an ASP.NET Core loan API, developers sometimes forget `[Authorize]` on new controllers. Which setting makes every endpoint require an authenticated user unless it is explicitly marked `[AllowAnonymous]`?

- [x] Setting the authorization **fallback policy** to `RequireAuthenticatedUser()`
- [ ] Setting the authorization **default policy** to `RequireAuthenticatedUser()`
- [ ] Configuring CORS to accept requests from the bank's front-end origin only
- [ ] Registering `AddJwtBearer` as the default authentication scheme

**Explanation:** The fallback policy applies to endpoints that have no authorization metadata at all, so new endpoints are protected by default. The default policy is only used where `[Authorize]` is present without a named policy, the bearer scheme only authenticates without requiring anything, and CORS is not access control.

### Q283

**Question:** A server uses refresh-token rotation. A client used RT2 and received RT3. Later, RT2 is presented again from a different IP address. What should the server do?

- [ ] Issue a new token pair, because RT2 has not yet reached its expiry time
- [x] Treat it as reuse and revoke the whole token family, forcing a new sign-in
- [ ] Reject the request but leave RT3 valid, since the legitimate client holds it
- [ ] Revoke only the current access token by adding its `jti` claim to a deny-list

**Explanation:** A rotated token appearing again means a copy was stolen, and the server cannot tell whether the attacker or the user holds RT3, so it revokes the entire family. Leaving RT3 valid lets an attacker who used it first keep the session.

### Q284

**Question:** Support staff need logs to trace failed disbursements. Which logging approach fits a bank's data-protection rules?

- [ ] Log the full command with Serilog `{@Command}` at Debug level so it is off by default
- [ ] Log the full account number, but restrict access to the log platform to the support team
- [ ] Log the account number Base64-encoded so it is not readable in plain text
- [x] Log `LoanId`, `TransactionRef` and the account number masked to its last 4 digits

**Explanation:** Log identifiers and masked values only; details can be looked up in the application under proper authorization. Debug levels get switched on in production, access control on logs is defence in depth rather than a reason to log raw data, and Base64 is reversible encoding.

### Q285

**Question:** After `SaveChangesAsync` commits a loan approval, the service calls `auditLogger.WriteAsync` on a separate connection. Occasionally the process crashes between the two, leaving approvals with no audit record. What is the best fix?

- [x] Save the audit record in the same transaction as the approval
- [ ] Write the audit event first, then the approval, so the audit trail is never missing
- [ ] Log the approval at Warning level in the application log as a backup copy
- [ ] Retry `WriteAsync` three times with Polly before giving up on the audit entry

**Explanation:** Saving the audit record atomically with the business change guarantees an approval cannot exist without it. Writing the audit first just flips the problem (audit records for approvals that never happened), and retries cannot help when the process itself dies.

### Q286

**Question:** Which statement about `git rebase` is true?

- [ ] It keeps the original commit SHAs and only moves the branch pointer
- [x] It creates new commits, so rebasing a branch others pulled causes duplicates
- [ ] It is safe on shared branches like `main` as long as no merge conflicts occur during it
- [ ] It resolves all conflicts once, in a single commit, like a merge does

**Explanation:** Rebase rewrites history: each replayed commit gets a new SHA, so anyone who based work on the old commits ends up with duplicates; hence the golden rule of never rebasing shared commits. A merge resolves conflicts once in the merge commit, while a rebase may stop for each replayed commit.

### Q287

**Question:** A production fix was committed to `main` as `4f2c9ab`. `main` also contains unreleased features. The `release/2026.12` branch needs only that fix. What should you do?

- [x] On the release branch, run `git cherry-pick -x 4f2c9ab`, then build and test
- [ ] On the release branch, run `git merge main` and then revert the unwanted features
- [ ] Rebase the release branch onto `main` so it gains the fix with a linear history
- [ ] Merge the release branch into `main` so both branches share the fix

**Explanation:** Cherry-pick copies just the selected commit as a new commit, and `-x` records where it came from for traceability. Merging or rebasing onto `main` would bring every unreleased feature with it, and merging release into `main` does not change the release branch at all.

### Q288

**Question:** You are rebasing `feature/loan-amendment` onto `origin/main` and hit a conflict in `LoanService.cs`. You run `git checkout --ours LoanService.cs`. Whose version do you get?

- [ ] Your feature branch's version, because "ours" always refers to your own work
- [x] The `origin/main` side, because a rebase swaps "ours" and "theirs"
- [ ] The common ancestor's version from before either branch changed the file
- [ ] Whichever side has the more recent commit timestamp for that file

**Explanation:** A rebase replays your commits on top of the upstream branch, so `HEAD` ("ours") is the upstream side and "theirs" is your commit being replayed, the reverse of a merge. Git never picks a side by timestamp, and the base version is only shown in three-way merge tools.

### Q289

**Question:** A bank's pipeline builds and tests every merge to `main`, deploys it automatically to staging, and deploys to production only after a release manager (not the author) approves. Which practice is this?

- [ ] Continuous Integration only, since production needs a manual step
- [ ] Continuous Deployment, since every change reaches staging automatically
- [x] Continuous Delivery, since production release is an approval decision
- [ ] Trunk-based development, since all work is merged into `main`

**Explanation:** Continuous Delivery keeps every passing change ready for release and leaves the production step to a business decision, which suits banking approval and segregation-of-duties rules. Continuous Deployment would push to production with no manual gate, and CI on its own stops at build and test.

### Q290

**Question:** Staging tests passed, but production failed because the production job rebuilt the app from source and picked up a newer transitive package. How should the GitHub Actions pipeline be structured?

- [ ] Tag the commit and rebuild from that tag in each environment's deploy job
- [x] Publish once, upload the artifact, and deploy that same artifact everywhere
- [ ] Build staging in Debug and production in Release so each gets suitable settings
- [ ] Rebuild per environment with that environment's `appsettings` baked into the output

**Explanation:** "Build once, deploy many" promotes the exact tested artifact, so production runs what staging verified. Rebuilding from a tag can still resolve different dependencies or tooling, and baking environment settings into builds breaks the same principle.

### Q291

**Question:** A team wants to run its legacy ASP.NET MVC 5 (.NET Framework 4.8) loan portal in containers on their existing Linux Docker hosts. What is the key constraint?

- [x] Containers share the host kernel, so it needs Windows containers on a Windows host
- [ ] Docker bundles a full guest operating system, so the Windows app runs on the Linux host unchanged
- [ ] The `mcr.microsoft.com/dotnet/aspnet:8.0` image includes .NET Framework 4.8 for compatibility
- [ ] Only the database must stay on Windows; the MVC 5 web tier itself runs in any Linux container

**Explanation:** Containers are isolated processes that share the host kernel; unlike VMs they carry no guest OS, and .NET Framework needs Windows. The `aspnet:8.0` image contains only the modern .NET runtime, which is why migrating to .NET often comes before containerization.

### Q292

**Question:** A loan API container saves uploaded collateral documents to `/app/uploads`. During a release, the container is removed and a new one is started from the same image tag. What happens to the documents?

- [ ] They are kept, because every container from one image shares a single writable layer
- [ ] They are kept, because Docker commits container changes back into the image on stop
- [ ] They are kept until the image itself is deleted from the host's local cache
- [x] They are lost, because they lived in the removed container's own writable layer

**Explanation:** An image is read-only; each container gets its own thin writable layer, which is deleted with the container. Persistent files belong in a volume or external storage such as blob storage, never inside the container.

### Q293

**Question:** You copy the `dotnet publish` output of a .NET 8 API to a fresh Windows Server, create an IIS site for it, and get HTTP 500.19 saying the `aspNetCore` section in `web.config` is not recognized. What is missing?

- [ ] The application pool must be set to .NET CLR v4.0 with the Integrated pipeline
- [x] The .NET Hosting Bundle, which installs the runtime and the ASP.NET Core Module
- [ ] The .NET 8 SDK, which IIS needs in order to compile the site on first request
- [ ] The `web.config` file, which should be deleted because the app uses `appsettings.json`

**Explanation:** The `aspNetCore` handler comes from the ASP.NET Core Module (ANCM), installed by the Hosting Bundle (restart IIS afterwards). The app pool should use "No Managed Code", the SDK neither installs ANCM nor is needed at runtime, and IIS requires the generated `web.config` to start the app.

### Q294

**Question:** With `ASPNETCORE_ENVIRONMENT=Production` and the default ASP.NET Core configuration sources, what value does `Notifications:SendSms` have?

```text
appsettings.json             : "Notifications": { "SendSms": false }
appsettings.Production.json  : "Notifications": { "SendSms": true }
Environment variable         : Notifications__SendSms=false
```

- [ ] `true`, because the environment-specific JSON file takes priority over other sources
- [ ] `true`, because a `false` setting cannot override a `true` set by an earlier source
- [x] `false`, because environment variables are added after the JSON files and override them
- [ ] It throws at startup, because the same key is defined differently in several sources

**Explanation:** Configuration sources are layered and later ones win: `appsettings.json`, then `appsettings.{Environment}.json`, then (in Development) User Secrets, then environment variables, then command-line arguments. Duplicate keys across sources are normal and simply overridden.

### Q295

**Question:** A loan API runs on three instances and calls `context.Database.Migrate()` at startup in production. What is the recommended alternative?

- [x] Apply a reviewed idempotent script or bundle in the pipeline with a separate DDL identity
- [ ] Keep `Migrate()` at startup but wrap it in try/catch so a failed migration does not stop the app
- [ ] Replace `Migrate()` with `EnsureCreated()`, which is safe to run from several instances at once
- [ ] Keep `Migrate()` at startup and rely on each migration's `Down()` method for rollback

**Explanation:** Running migrations from the pipeline avoids instances racing each other, adds a review and approval point, and lets the runtime identity keep only data permissions. `EnsureCreated()` bypasses migrations entirely, swallowing failures hides a half-migrated schema, and `Down()` migrations are rarely safe on production data.
