# Part 2 – ASP.NET MVC and ASP.NET Core: Interview multiple-choice questions

### Q49

**Question:** In an ASP.NET Core app using endpoint routing (`UseRouting`, `UseAuthentication`, `UseAuthorization`, then `MapControllerRoute`), where is an `[Authorize(Roles = "LoanOfficer")]` attribute on a controller actually enforced?

- [ ] Inside the MVC action filter pipeline, after model binding has run
- [x] By the authorization middleware, using the metadata of the endpoint routing selected
- [ ] By the authentication middleware, before routing has picked any endpoint
- [ ] By Kestrel, before the request enters the middleware pipeline at all

**Explanation:** `UseRouting` selects the endpoint and exposes its metadata, so `UseAuthorization` (placed after it) can evaluate `[Authorize]` before MVC even creates the controller. Authentication only establishes who the user is; it does not apply authorization rules.

### Q50

**Question:** An MVC controller (no `[ApiController]`) has `public IActionResult Details(int id)` and the conventional route `{controller}/{action}/{id?}` with no constraint. A user requests `/Loan/Details/abc`. What happens?

- [ ] Routing returns 404 because `abc` is not an integer
- [ ] Model binding throws `FormatException` and the request ends in a 500
- [x] The action runs with `id = 0` and `ModelState` holds a binding error
- [ ] An automatic 400 `ValidationProblemDetails` is returned before the action runs

**Explanation:** Without a `{id:int}` constraint the route matches, and a failed conversion adds a `ModelState` error while the parameter gets its default value. The automatic 400 only applies to `[ApiController]` controllers, and a 404 would need a route constraint.

### Q51

**Question:** Loans can be approved from an MVC screen, a REST API and a nightly batch job. Where should the rule "approved amount must not exceed 70% of the collateral value" live?

- [ ] In the MVC controller action, right after checking `ModelState.IsValid`
- [ ] In the Razor view, so the officer sees the error before submitting
- [ ] In a global action filter that inspects every loan approval request
- [x] In the domain or application service that every entry point calls

**Explanation:** Putting the rule behind the controller in the service/domain layer means the MVC screen, the API and the batch job all enforce it. A controller, view or MVC filter only protects the one HTTP entry point it belongs to, so the batch job would bypass it.

### Q52

**Question:** In ASP.NET Core, a POST action sets `TempData["Success"] = "Repayment recorded."` and redirects to `Details`. The `Details` view reads and displays `TempData["Success"]`. The user then presses F5 on the `Details` page. What do they see?

- [x] No message, because reading the value marked it for deletion at the end of that request
- [ ] The message again, because TempData values live for the rest of the session
- [ ] The message again, because the cookie TempData provider keeps values for 20 minutes
- [ ] No message on either load, because TempData does not survive a redirect

**Explanation:** TempData survives exactly until it is read; the read marks it for deletion, so the refresh shows nothing unless `Keep()` or `Peek()` was used. Surviving a redirect is precisely what TempData is for, which is why the Post-Redirect-Get pattern uses it.

### Q53

**Question:** A `NullReferenceException` is thrown inside `Details.cshtml` while the view renders. The app has a global MVC exception filter and also calls `app.UseExceptionHandler("/error")`. Which component handles the exception?

- [ ] The exception filter, because it wraps the entire MVC filter pipeline
- [x] `UseExceptionHandler`, because Core exception filters do not cover result execution
- [ ] Neither, because Razor swallows rendering errors and returns an empty page
- [ ] The exception filter, but only when it is registered through `ServiceFilter`

**Explanation:** In ASP.NET Core, exception filters cover controller creation, model binding, action filters and the action, but not result filters or result execution such as view rendering. The exception-handling middleware sits outside MVC and catches it, which is why centralized handling belongs in middleware.

### Q54

**Question:** An edit action is declared as `Edit(LoanEntry loan)` and saves the bound entity. A tester adds `InterestRate=0` to the posted form and the rate is changed. What is the right fix?

- [ ] Add `[ValidateAntiForgeryToken]` so that forged form fields are rejected
- [ ] Mark the action `[HttpPost]` so that extra values cannot be bound
- [x] Bind to a dedicated input model that contains only the editable fields
- [ ] Add `[Required]` to `InterestRate` so that a changed value fails validation

**Explanation:** This is over-posting (mass assignment): the binder sets any property whose name matches a posted field. An input model exposes only what the user may change. Antiforgery tokens stop cross-site forged requests, not extra fields posted by the legitimate user.

### Q55

**Question:** An `[ApiController]` action binds this body from JSON. A client sends `{ "customerId": 7 }`, omitting `principalNpr`. What happens?

```csharp
public sealed class CreateLoanRequest
{
    public int CustomerId { get; init; }
    [Required] public decimal PrincipalNpr { get; init; }
}
```

- [ ] A 400 is returned, because `[Required]` detects the property was missing from the JSON
- [ ] System.Text.Json throws, because a non-nullable property is missing from the payload
- [ ] A 400 is returned, because nullable reference types make every property required
- [x] Validation passes and the action receives the request with `PrincipalNpr = 0`

**Explanation:** `[Required]` on a non-nullable value type never fails: the missing property simply keeps its default `0`, which counts as a value. Use `decimal?` with `[Required]`, a `[Range]`, or `[JsonRequired]`; implicit required-ness from nullable reference types applies to reference types such as `string`, not to `decimal`.

### Q56

**Question:** In ASP.NET MVC 5, `public JsonResult Installments(int loanId) => Json(_service.GetInstallments(loanId));` is called from jQuery with `$.get`. What happens?

- [x] The call fails, because GET is blocked unless `JsonRequestBehavior.AllowGet` is passed
- [ ] The JSON is returned normally, with camelCase names from `JavaScriptSerializer`
- [ ] HTML is returned, because MVC 5 content-negotiates on the `Accept` header
- [ ] The call fails with 405, because `Json()` is only allowed on `[HttpPost]` actions

**Explanation:** MVC 5 `JsonResult` refuses GET requests by default (a defence against JSON hijacking) and throws `InvalidOperationException` unless `JsonRequestBehavior.AllowGet` is passed. `JavaScriptSerializer` does not camelCase, and MVC 5 controllers do no content negotiation.

### Q57

**Question:** The ASP.NET Core layout must show a "Pending approvals: 12" badge on every page, and the count comes from the database. What is the idiomatic way to build it?

- [ ] A child action marked `[ChildActionOnly]` and called with `Html.Action`
- [x] A view component invoked with `await Component.InvokeAsync("PendingApprovals")`
- [ ] A partial view that uses `@inject` to query the loan repository directly
- [ ] A layout section that each view fills by querying the count itself

**Explanation:** A view component has its own class, DI and async logic, which is exactly what a self-contained fragment with its own data needs. Child actions were removed in ASP.NET Core, and a partial with `@inject` hides data access inside markup.

### Q58

**Question:** A team adds an `Administration` area in ASP.NET Core with `[Area("Administration")]` controllers but no `[Authorize]` attributes, and there is no fallback authorization policy. Which statement is true?

- [ ] The area automatically requires a role whose name matches the area name
- [ ] The area compiles into its own assembly, so it needs a separate auth setup
- [x] The area's actions are open to any caller, including anonymous users
- [ ] The area is unreachable until `AreaRegistration.RegisterAllAreas()` is called

**Explanation:** An area is only a folder and routing convention; it adds no security boundary. Protect it with a base controller carrying a policy, a convention or a fallback policy. `AreaRegistration` is the MVC 5 mechanism and does not exist in Core.

### Q59

**Question:** In ASP.NET Core, `LoanRepository` and `RepaymentRepository` are both registered with `AddScoped`, and both take `LoanDbContext` (registered with `AddDbContext`) in their constructors. A controller uses both during one request. Which statement is true?

- [ ] Each repository receives its own `DbContext`, since they are resolved separately
- [ ] Both share one `DbContext` instance for as long as the application runs
- [ ] Only the first receives a `DbContext`; the second must resolve one via `GetService`
- [x] Both share one `DbContext` instance that belongs to that request's DI scope

**Explanation:** `AddDbContext` registers the context as scoped, and each HTTP request has its own scope, so every component resolved in that request gets the same instance. That shared context is what lets one `SaveChanges` act as a unit of work; it is disposed when the request ends.

### Q60

**Question:** After migrating to ASP.NET Core, a filter attribute declares `public IAuditLog AuditLog { get; set; }` and is applied as `[Audit]` on a controller. `IAuditLog` is registered in the built-in container. What happens at runtime?

- [x] `AuditLog` stays `null`, because the built-in container does not do property injection
- [ ] The container sets `AuditLog`, because public settable properties are injected by default
- [ ] Startup fails, because `ValidateOnBuild` detects the unresolved property dependency
- [ ] The container sets `AuditLog` only if the attribute is also registered with `AddScoped`

**Explanation:** Attribute filters are instantiated by the framework, and the built-in container supports only constructor injection, so the property is never set and the filter throws `NullReferenceException` when used. Use `ServiceFilter`/`TypeFilter` with constructor injection instead.

### Q61

**Question:** In an MVC 5 app using Castle Windsor, a developer registers `Component.For<ILoanService>().ImplementedBy<LoanService>()` with no lifestyle. `LoanService` holds a `LoanDbContext`. What is the effect?

- [ ] A new `LoanService` per resolve, because Windsor defaults to Transient
- [x] One `LoanService` for the whole app, sharing its `DbContext` across users
- [ ] One `LoanService` per web request, because MVC 5 scopes components per request
- [ ] Windsor throws at registration, because every component must declare a lifestyle

**Explanation:** Windsor's default lifestyle is Singleton, so the service and the `DbContext` it holds are shared by every request and thread, which causes stale data and thread-safety failures. Set `LifestylePerWebRequest()` or `LifestyleTransient()` explicitly.

### Q62

**Question:** `LoanRepository.MarkDisbursed` and `InstallmentRepository.AddSchedule` each call `SaveChanges()` internally. A service calls them in that order within one request, sharing one scoped `DbContext`. The second save fails with a constraint violation. What is the state of the database?

- [ ] Both writes are rolled back, because they share one scoped `DbContext`
- [ ] Both writes are rolled back, because EF wraps each HTTP request in a transaction
- [ ] Both writes succeed, because EF retries the failed save until it commits
- [x] The loan is saved as disbursed, with no installment schedule saved

**Explanation:** Each `SaveChanges` runs in its own transaction, so the first one committed before the second failed, breaking atomicity. Sharing a `DbContext` does not create a transaction; the use case should call `SaveChanges` once or wrap both saves in an explicit transaction.

### Q63

**Question:** In an MVC 5 loan dashboard with session enabled, a page fires four AJAX requests at once, but the server processes them one after another. What is the most likely cause?

- [x] MVC 5 takes an exclusive session lock per request, so writable-session requests are serialized
- [ ] Browsers allow only one AJAX request per domain at a time, so they queue on the client
- [ ] IIS processes only one request per authenticated user at a time, whatever the session mode
- [ ] Each response rewrites the session cookie, which forces the next request to wait for it

**Explanation:** ASP.NET (System.Web) locks the session for the whole request when the handler needs read/write session, so concurrent calls from one session run serially; `SessionStateBehavior.ReadOnly` or disabling session on those controllers fixes it. Browsers allow several parallel connections per host, and ASP.NET Core session does not lock.

### Q64

**Question:** A React SPA keeps its JWT in memory and calls the loan API with an `Authorization: Bearer` header. The API uses no cookies. Is the API exposed to CSRF?

- [ ] Yes, because the browser attaches the bearer token to cross-site requests automatically
- [ ] Yes, unless the API also returns `SameSite=Strict` on every response it sends
- [x] No, because a forged cross-site request cannot add the `Authorization` header itself
- [ ] No, because CORS stops a forged request from ever reaching the server

**Explanation:** CSRF relies on credentials the browser sends automatically, which is true for cookies but not for an `Authorization` header set by script. CORS only controls whether the attacker's page can read the response; simple cross-site requests still reach the server, which is why cookie-authenticated APIs need antiforgery tokens.

### Q65

**Question:** An unexpected `SqlException` reaches the global `IExceptionHandler` of a loan API. What should the 500 response body contain?

- [ ] A `ProblemDetails` that includes `ex.Message` so support can diagnose quickly
- [ ] The full stack trace, but only when the caller is in the `Admin` role
- [ ] A 200 status with `{ "success": false }` so clients handle errors uniformly
- [x] A generic `ProblemDetails` with a `traceId` that matches the logged error

**Explanation:** The client gets a safe, consistent body, and the `traceId` links the user's report to the full error in the logs. Exception messages can leak SQL, table names or account data, and a 200 with a failure flag hides the error from clients, proxies and monitoring.

### Q66

**Question:** A repayment form carries a per-render `RequestId`. The POST first checks `FirstOrDefaultAsync(r => r.RequestId == form.RequestId)` and inserts only if none is found. A teller double-clicks and two requests arrive at the same moment. What actually guarantees only one repayment is stored?

- [x] The unique index on `RequestId`, which makes the database reject the second insert
- [ ] The `FirstOrDefaultAsync` check, which finds the first request's row before inserting
- [ ] Disabling the submit button in JavaScript as soon as the first click happens
- [ ] The Post/Redirect/Get redirect that the action returns after a successful save

**Explanation:** Both concurrent requests can pass the check before either inserts, so check-then-insert has a race; only the unique index makes the database enforce it. Disabling the button and PRG improve usability but cannot stop retries, scripted calls or a refresh before the redirect.

### Q67

**Question:** Which statement about ASP.NET Core MVC compared with ASP.NET MVC 5 is true?

- [ ] It no longer depends on `System.Web`, but it still requires IIS to host it
- [ ] Child actions still exist, although view components are now the preferred option
- [x] MVC and Web API are unified, and API controllers derive from `ControllerBase`
- [ ] `web.config` app settings are still read through `ConfigurationManager.AppSettings`

**Explanation:** ASP.NET Core merged MVC and Web API into one framework with one routing, binding and filter system. It is hosted by Kestrel (IIS is optional), child actions were removed, and configuration comes from providers behind `IConfiguration`.

### Q68

**Question:** A convention-based `BranchContextMiddleware` takes a scoped `IBranchContext` in its constructor. What is wrong with this?

- [ ] Middleware is created per request, so the constructor runs far too often
- [x] Convention middleware is created once, so the scoped service is captured app-wide
- [ ] Middleware constructors cannot take parameters, so the code does not compile
- [ ] Scoped services cannot be used by middleware at all, only by controllers

**Explanation:** Convention-based middleware is instantiated once for the application, so a scoped constructor dependency becomes a captive dependency (and scope validation throws in Development). Take scoped services as `InvokeAsync` parameters, or implement `IMiddleware`, which is resolved per request.

### Q69

**Question:** Requests arrive with a valid JWT. What does this audit middleware log as the user name?

```csharp
app.UseRouting();
app.Use(async (ctx, next) =>
{
    log.LogInformation("Request by {User}", ctx.User.Identity?.Name);
    await next(ctx);
});
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
```

- [ ] The officer's name, because Kestrel validates the JWT before any middleware runs
- [ ] Nothing; it throws `NullReferenceException`, because `User` is null before authentication
- [ ] The officer's name, because `UseRouting` already resolved the endpoint and its claims
- [x] An empty name, because `HttpContext.User` is still an unauthenticated principal there

**Explanation:** Middleware can only use what earlier middleware set up; `UseAuthentication` populates `HttpContext.User`, and it runs after this logger. Before that, `User` is an empty, unauthenticated `ClaimsPrincipal` rather than null, so every approval would be logged as anonymous.

### Q70

**Question:** What does this pipeline write to the console for one request?

```csharp
app.Use(async (ctx, next) => { Console.Write("A"); await next(ctx); Console.Write("B"); });
app.Run(async ctx => { Console.Write("C"); await ctx.Response.WriteAsync("OK"); });
app.Use(async (ctx, next) => { Console.Write("D"); await next(ctx); });
```

- [x] `ACB`
- [ ] `ACDB`
- [ ] `ADCB`
- [ ] `AC`

**Explanation:** `Run` is terminal, so the middleware registered after it never executes; control then unwinds back through the first `Use`, which writes `B` after `next` returns. `AC` would be the output only if the first middleware wrote nothing after awaiting `next`.

### Q71

**Question:** `IEmiCalculator` is registered with `AddTransient`, and `InterestRateCache` (registered with `AddSingleton`) takes it in its constructor. How many `EmiCalculator` instances does the cache use over the application's lifetime?

- [ ] A new one for every method call the cache makes on it
- [ ] One per HTTP request, since transients follow the request scope
- [x] One, created with the singleton and held until shutdown
- [ ] None, because `ValidateScopes` rejects transients inside singletons

**Explanation:** Transient means a new instance per resolve, and the singleton is resolved once, so its transient dependency is captured for the app's lifetime. Scope validation only rejects scoped services resolved from the root, so it does not flag this case.

### Q72

**Question:** A `BackgroundService` marks overdue installments every hour and needs `LoanDbContext`. Which approach is correct?

- [ ] Inject `IServiceProvider` and call `GetRequiredService<LoanDbContext>()` each cycle
- [x] Create a scope per cycle with `IServiceScopeFactory` and resolve the context from it
- [ ] Register `LoanDbContext` as a singleton so that both lifetimes match each other
- [ ] Inject `LoanDbContext` in the constructor and call `ChangeTracker.Clear()` each cycle

**Explanation:** Hosted services are singletons, so each unit of work needs its own scope, which also disposes the context afterwards. Resolving from the injected root provider is the same captive dependency in disguise, and a singleton or constructor-injected `DbContext` is shared and never refreshed.

### Q73

**Question:** A loan API runs on Kestrel behind Nginx, which terminates TLS. Audit logs show the proxy's IP for every request, and `UseHttpsRedirection` causes redirect loops. What is the right fix?

- [ ] Switch from Kestrel to HTTP.sys so that the real client IP becomes visible
- [ ] Give Kestrel its own TLS certificate so that it sees every request as HTTPS
- [ ] Read `X-Forwarded-For` manually in each controller that needs the client IP
- [x] Run `UseForwardedHeaders` first, configured to trust only the known proxy address

**Explanation:** The Forwarded Headers middleware applies `X-Forwarded-For` and `X-Forwarded-Proto` so `RemoteIpAddress` and the request scheme are correct for everything downstream. Restricting it to known proxies stops clients from spoofing their IP; changing servers or reading headers per action does not fix the scheme seen by middleware.

### Q74

**Question:** The environment is `Production`. `appsettings.json` sets `LoanPolicy:MaxTenureMonths` to 240, `appsettings.Production.json` sets it to 180, and the environment variable `LoanPolicy__MaxTenureMonths=120` is defined. There are no command-line arguments. What does `GetValue<int>("LoanPolicy:MaxTenureMonths")` return?

- [x] 120
- [ ] 180
- [ ] 240
- [ ] 0, because `__` in a variable name is not mapped to `:`

**Explanation:** With the default providers, environment variables are added after both JSON files, and the last provider to supply a key wins; `__` is translated to the `:` hierarchy separator. 180 would be the answer only if environment-specific JSON had the highest precedence.

### Q75

**Question:** A singleton `InterestRateCache` must use the latest `LoanPolicy` settings when `appsettings.json` is edited on the server, without restarting the app. What should it inject?

- [ ] `IOptions<LoanPolicyOptions>`, re-reading `.Value` on every call
- [x] `IOptionsMonitor<LoanPolicyOptions>`, reading `CurrentValue` on every call
- [ ] `IOptionsSnapshot<LoanPolicyOptions>`, injected through the constructor
- [ ] `IConfiguration`, read once in the constructor and cached in a field

**Explanation:** `IOptionsMonitor<T>` is a singleton that tracks reloads, so it is the right choice for singleton consumers. `IOptions<T>` computes its value once, and `IOptionsSnapshot<T>` is scoped, so injecting it into a singleton fails scope validation (a captive dependency).

### Q76

**Question:** A containerized loan API receives its production SQL password through the environment variable `ConnectionStrings__LoanDb`. Which statement is accurate?

- [ ] The OS encrypts environment variables at rest, so they are a proper secret store
- [ ] Putting it in `appsettings.Production.json` is safer, since files are private to the process
- [x] It overrides the JSON value, but `docker inspect` or dumps can expose it; a vault is better
- [ ] User secrets are the better choice in production, since they live outside the repository

**Explanation:** Environment variables override JSON and keep secrets out of source control, but any sufficiently privileged process, `docker inspect`, or a crash dump can reveal them. A secret store such as Key Vault with managed identity is preferred; user secrets are a Development-only convenience stored as plain JSON.

### Q77

**Question:** A branch officer signs in successfully and calls `POST /loans/42/approve` with a valid JWT, but the endpoint requires the `CanApproveLoan` policy and the token has no `loan.approve` permission. What does ASP.NET Core return?

- [ ] 401 Unauthorized, because the token lacks the required permission claim
- [ ] 302 to the login page, because the policy evaluation failed for the user
- [ ] 404 Not Found, because the framework hides endpoints the user cannot use
- [x] 403 Forbidden, because the user is authenticated but lacks the permission

**Explanation:** An authenticated identity that fails a policy triggers a forbid (403); a challenge (401, or a login redirect with cookies) is for requests with no valid identity. Returning 404 is a deliberate application choice for hiding resources, not the framework default.

### Q78

**Question:** Which statement about an RS256-signed JWT access token is true?

- [ ] Its payload is encrypted, so citizenship IDs can safely be placed in claims
- [x] The API verifies it locally with the issuer's public key on every request
- [ ] A server-side logout immediately invalidates all tokens already issued
- [ ] The API must hold the issuer's private key in order to verify the signature

**Explanation:** With asymmetric signing the issuer signs with its private key and APIs validate with the public key from the JWKS endpoint, so no per-request call to the issuer is needed. The payload is only Base64Url-encoded and readable by anyone, and a JWT cannot be revoked before `exp` without extra state.

### Q79

**Question:** A loan app uses refresh-token rotation. The server receives a refresh token that was already rotated (marked revoked) an hour ago. What is the safest response?

- [x] Revoke the whole token family and require the user to sign in again
- [ ] Accept the token, since it has not yet reached its expiry date
- [ ] Reject only this token and keep the newer token in the family valid
- [ ] Issue a new access token, but withhold a new refresh token this time

**Explanation:** Reuse of a rotated token means someone copied it, and the server cannot tell whether the attacker or the user holds the newest token, so the whole family must be revoked. Rejecting only the old token leaves the attacker's possibly valid newer token alive.

### Q80

**Question:** `POST /loans/{id}/approve` requires the `CanApproveLoan` policy (permission claim `loan.approve`). An officer in the Pokhara branch changes the ID and approves a Kathmandu loan. What correctly prevents this?

- [ ] Adding `[Authorize(Roles = "BranchManager")]` alongside the existing policy
- [ ] Adding a `branch_id` claim to the JWT, which the policy then checks on its own
- [x] A resource-based check via `IAuthorizationService` against the loaded loan
- [ ] Hiding other branches' loans in the UI grid so their IDs are never shown

**Explanation:** The rule depends on the record itself, so it needs resource-based authorization: load the loan, then evaluate a `SameBranch` requirement against it. Roles and claims alone cannot compare the user's branch with this loan's branch, and hiding IDs in the UI is not authorization (this is an IDOR bug).

### Q81

**Question:** A .NET 8 Minimal API endpoint `MapPost("/loans", (CreateLoanRequest req, ILoanService s) => ...)` binds a request whose properties carry `[Range]` attributes. A client posts an out-of-range amount, and no filters are configured. What happens?

- [ ] A 400 `ValidationProblemDetails` is returned, as with `[ApiController]`
- [x] The handler runs with the invalid values, because nothing validates them
- [ ] A 422 is returned, because Minimal APIs validate data annotations by default
- [ ] Startup fails, because Minimal API parameters cannot carry data annotations

**Explanation:** Before .NET 10's `AddValidation()`, Minimal APIs do not run data-annotation validation; you add an endpoint filter or a library such as FluentValidation. The automatic 400 is an `[ApiController]` behaviour that Minimal APIs do not have.

### Q82

**Question:** On .NET 8, a `BackgroundService` that applies overdue penalties throws an unhandled exception from `ExecuteAsync` on its third run. With default settings, what happens?

- [ ] The exception is logged, and the worker restarts automatically after a delay
- [ ] The worker stops silently, while the web app keeps serving requests as normal
- [ ] The exception is swallowed, and the loop simply continues with the next tick
- [x] The exception is logged, and the whole host shuts down because of the default

**Explanation:** Since .NET 6, `BackgroundServiceExceptionBehavior.StopHost` is the default, so an unhandled exception stops the application; that is why workers catch and log per iteration. Stopping silently was the behaviour before .NET 6, and nothing restarts the worker automatically.

### Q83

**Question:** Which call keeps `LoanEntryId` and `AmountNpr` as separate, searchable properties in a structured log store such as Seq?

- [x] `logger.LogInformation("Loan {LoanEntryId} approved for NPR {AmountNpr}", loan.Id, loan.AmountNpr)`
- [ ] `logger.LogInformation($"Loan {loan.Id} approved for NPR {loan.AmountNpr}")`
- [ ] `logger.LogInformation("Loan " + loan.Id + " approved for NPR " + loan.AmountNpr)`
- [ ] `logger.LogInformation(string.Format("Loan {0} approved for NPR {1}", loan.Id, loan.AmountNpr))`

**Explanation:** A message template with named placeholders lets the provider store each argument as a field. Interpolation, concatenation and `string.Format` all produce a flat string before the logger sees it, so the values are lost as fields and the formatting cost is paid even when the level is disabled.

### Q84

**Question:** A large MVC 5 loan system must keep shipping features every sprint while it moves to ASP.NET Core. Which migration strategy fits best?

- [ ] Freeze features, rewrite everything in ASP.NET Core, then cut over in one release
- [ ] Retarget the MVC 5 project to .NET 8 and fix compile errors, as namespaces mostly match
- [ ] Host the existing MVC 5 controllers in Kestrel using the `System.Web` adapters package
- [x] Front it with a Core app using YARP, forward unmigrated routes, and move areas one by one

**Explanation:** The strangler-fig approach lets the Core app take over routes incrementally while YARP forwards the rest to the legacy app, so both stay deployable. A retarget fails on `System.Web` dependencies, and the System.Web adapters only help shared library code during migration; they do not run MVC 5 controllers on Kestrel.
