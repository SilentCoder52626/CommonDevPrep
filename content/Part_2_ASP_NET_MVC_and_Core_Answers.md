# Part 2 – ASP.NET MVC and ASP.NET Core
## Senior .NET Developer Interview Answers

Answers follow questions 49–84 in the original interview preparation guide. Examples use a loan management / banking domain and clearly separate **legacy ASP.NET MVC 5 (System.Web, .NET Framework)** from **modern ASP.NET Core (.NET 8+)**. Version notes (for example ".NET 8+") show when a feature appeared, so check the framework your project actually uses before quoting an API.

### Topics covered
- MVC request lifecycle, routing, controllers, views, layouts, partials, and Areas
- Passing data, filters, model binding, validation, and action results
- Dependency injection, service lifetimes, and transaction boundaries
- ASP.NET Core middleware, hosting, configuration, and the options pattern
- Authentication, JWT, refresh tokens, and role- and policy-based authorization
- Minimal APIs, background services, centralized logging, and migrating MVC 5 to ASP.NET Core

## 4. ASP.NET MVC architecture

### 49. Explain the complete ASP.NET MVC request lifecycle.
A request reaches IIS and the ASP.NET runtime, then MVC routing selects a controller and action. MVC creates the controller, binds and validates request values, runs authorization/action/result filters, executes the action, and renders the selected result (such as a view or JSON). The response passes back through the hosting pipeline to the client. Exact stages vary between MVC 5 and ASP.NET Core.

**ASP.NET MVC 5 (System.Web, .NET Framework)**
1. **IIS** hands the request to the ASP.NET runtime, which raises `HttpApplication` events (`BeginRequest`, `AuthenticateRequest`, `AuthorizeRequest`, ...). HTTP modules hook into these events.
2. **`UrlRoutingModule`** matches the URL against the `RouteTable` and gets an `MvcRouteHandler`, which returns an **`MvcHandler`**.
3. `MvcHandler` asks the **controller factory** (`DefaultControllerFactory`, or a DI container's factory) to create the controller.
4. **`ControllerActionInvoker`** selects the action, runs authentication filters (MVC 5+), authorization filters, model binding and validation, action filters, the action, then result filters and result execution. A `ViewResult` asks the **view engine** to find and render the Razor view.
5. Exception filters handle errors. The response flows back through `EndRequest`.

**ASP.NET Core**
1. **Kestrel** receives the request (often behind IIS, Nginx or a load balancer) and builds an `HttpContext`.
2. The **middleware pipeline** runs in registration order: exception handling, HTTPS redirection, static files, `UseRouting`, `UseAuthentication`, `UseAuthorization` (Q68, Q69).
3. **Endpoint routing** selects the controller action. With endpoint routing, `[Authorize]` is enforced by the authorization middleware.
4. The MVC **filter pipeline** runs: authorization, resource, model binding, action, exception and result filters, then the result executes.

In ASP.NET Core there is no `Global.asax` and no `HttpApplication` events. The ordered **middleware pipeline** replaces HTTP modules and handlers, and **endpoint routing** decides which endpoint runs before authorization middleware executes. This is why middleware order matters so much.

```csharp
var app = builder.Build();

app.UseExceptionHandler("/error");   // outermost: catches everything below
app.UseHttpsRedirection();
app.UseStaticFiles();                // short-circuits for /css, /js
app.UseRouting();                    // selects the endpoint
app.UseAuthentication();             // who is the user?
app.UseAuthorization();              // may they reach this endpoint?
app.MapControllerRoute("default", "{controller=Loan}/{action=Index}/{id?}");
app.Run();
```

**Interview tip:** Walk the request end to end and name where each concern lives: hosting, middleware/modules, routing, controller creation, filters, model binding, action, result. Then say what differs between MVC 5 and Core. For details on the differences see Q67.


### 50. What happens when a user accesses a URL in an MVC application?
The web server receives the HTTP request. Routing matches the URL and HTTP method to a route, controller, and action. Model binding populates action parameters, filters run, and the action executes application logic. The action returns a result; MVC renders a view or serializes a response and sends it to the client. Authentication, authorization, validation, and exception handling should be applied at the appropriate stages.

Take `GET /Loan/Details/1042` in a loan-management application:

1. **DNS, TLS, server.** The browser resolves the host and opens a TLS connection. IIS (MVC 5) or Kestrel (Core) accepts the request.
2. **Pre-routing pipeline.** Exception handling, HTTPS redirection and static-file handling run first. A request for `/css/site.css` ends here.
3. **Routing.** The pattern `{controller}/{action}/{id?}` maps the URL to `LoanController.Details` with `id = 1042`. Attribute routes such as `[HttpGet("loans/{id:int}")]` also take part. No match gives a **404**.
4. **Authentication and authorization.** The auth cookie or bearer token is read and the user is checked against `[Authorize]` rules. Failure gives a redirect to login or a **401/403**.
5. **Controller creation.** The controller is created and its dependencies are injected (Q59).
6. **Model binding and validation.** `id` is converted from the route string to `int`. Errors go into `ModelState` (Q54, Q55).
7. **Action filters and action.** The action calls a service, which loads data through a repository or `DbContext`.
8. **Result execution.** A `ViewResult` renders Razor with the layout. A `JsonResult` or `Ok(dto)` serializes JSON.
9. **Response.** Status code, headers and body go back through the pipeline to the browser.

```csharp
[Authorize(Roles = "LoanOfficer")]
public class LoanController(ILoanService loans) : Controller   // C# 12 primary constructor
{
    [HttpGet]
    public async Task<IActionResult> Details(int id, CancellationToken ct)
    {
        LoanDetailsViewModel? vm = await loans.GetDetailsAsync(id, ct);
        if (vm is null) return NotFound();
        return View(vm);   // Views/Loan/Details.cshtml inside _Layout.cshtml
    }
}
```

The URL only identifies a resource. The **route template** decides which action runs, and **route constraints** such as `{id:int}` reject bad input before the action is called. Constraints are for disambiguation, not validation.

**Pitfalls**
- Checking that the user may see *loan 1042* is not done by `[Authorize]`. Resource-level checks (same branch, same customer) belong in the action or service, or in a resource-based authorization handler. Missing them is an IDOR bug.
- Pass `CancellationToken` through to EF calls so an abandoned request stops its database work.


### 51. What is the responsibility of Controller, Model, and View?
The Controller handles the request, coordinates application logic, and selects the response. The Model represents application data and/or business concepts; in larger systems, business rules should live in domain/services rather than being embedded in controllers. The View presents data to the user. Keep controllers thin and avoid putting database and complex business logic directly in views or controller actions.

- **Controller**: HTTP concerns only. It reads input, checks `ModelState`, calls an application service, maps the outcome to a result (`View`, `RedirectToAction`, `NotFound`, `BadRequest`). It should not build SQL or calculate interest.
- **Model**: in practice this word covers three different things:
  - **Domain model**: `LoanEntry`, `Collateral`, with invariants and business rules.
  - **View model**: shaped for one screen (`LoanDetailsViewModel`), holds display text and dropdown lists.
  - **Input model**: what a form posts (`CreateLoanRequest`), carries validation attributes.
- **View**: Razor markup that renders a view model. It may contain display logic (formatting NPR, showing a badge), but no data access or business decisions.

Keeping these apart is what makes the code testable. A **thin controller** can be unit-tested with a mocked service, and a separate **view model** stops EF entities and their lazy-loaded navigation properties from leaking into Razor.

```csharp
[HttpPost, ValidateAntiForgeryToken]
public async Task<IActionResult> Approve(ApproveLoanRequest input, CancellationToken ct)
{
    if (!ModelState.IsValid) return View(input);

    Result result = await _loanService.ApproveAsync(input.LoanEntryId, input.ApprovedAmount, User.Identity!.Name!, ct);
    if (!result.Succeeded)
    {
        ModelState.AddModelError("", result.Error);   // e.g. "Approved amount exceeds collateral value"
        return View(input);
    }
    TempData["Message"] = "Loan approved.";
    return RedirectToAction(nameof(Details), new { id = input.LoanEntryId });
}
```

The collateral-coverage rule lives in `ILoanService` and the domain, not in the controller. The same rule then applies when an API, a batch job or a message consumer approves a loan.

**Pitfalls**
- **Fat controllers**: 300-line actions with `DbContext` queries, mapping and business rules mixed together.
- Passing EF entities to views: lazy loading in Razor causes N+1 queries and exposes fields the screen never needed.
- Calling services or `@inject`-ed repositories from views hides data access where nobody reviews it.

**Senior answer:** MVC is a presentation pattern. The real business logic sits in an application/domain layer behind the controller, so MVC 5 and Core controllers can share it during a migration (Q84).


### 52. What is the difference between `ViewData`, `ViewBag`, and `TempData`?
`ViewData` is a dictionary used to pass data from a controller to a view for the current request. `ViewBag` is a dynamic wrapper over ViewData. `TempData` is intended to retain data for the next request, commonly across a redirect; by default it is backed by session state in MVC 5 and by a cookie-based provider in ASP.NET Core. Prefer strongly typed view models for normal page data.

| | `ViewData` | `ViewBag` | `TempData` |
|---|---|---|---|
| Type | `ViewDataDictionary` (string keys) | `dynamic` wrapper over `ViewData` | `ITempDataDictionary` / `TempDataDictionary` |
| Lifetime | Current request | Current request | Until read, then removed at end of that request |
| Survives redirect | No | No | Yes |
| Casting | Required | Not required, but no compile-time checks | Required |
| Storage | Memory | Memory | MVC 5: session. Core: cookie by default (`CookieTempDataProvider`), session optional |

`TempData` implements the **Post-Redirect-Get** pattern: set a message in the POST, redirect, show it on the GET. Reading a value marks it for deletion. **`Keep()`** keeps all values for another request and **`Peek()`** reads one without marking it.

```csharp
// POST: save, then redirect (PRG)
TempData["Success"] = $"Repayment of NPR {amount:N2} recorded.";
return RedirectToAction(nameof(Details), new { id = loanEntryId });

// Layout or view
@if (TempData["Success"] is string msg)
{
    <div class="alert alert-success">@msg</div>
}
```

```csharp
// Prefer this over ViewBag.Branches
public sealed class LoanCreateViewModel
{
    public CreateLoanRequest Input { get; init; } = new();
    public IReadOnlyList<SelectListItem> Branches { get; init; } = [];
}
```

**Pitfalls**
- `ViewBag.CustomerName` typos fail only at runtime. `ViewData["Title"]` for the page title is fine. Business data belongs in a view model.
- In Core the cookie provider has a size limit (about 4 KB per cookie, chunked). Store short messages or IDs, never full objects.
- The cookie provider serializes with System.Text.Json, so only simple types (string, int, bool, Guid, DateTime, arrays) are supported. Serialize complex objects to a string yourself.
- In MVC 5, TempData needs session. Session in a web farm needs an out-of-process store (SQL Server or Redis), see Q63.


### 53. What are action filters, authorization filters, and exception filters?
Authorization filters decide whether a request is authorized to execute an action. Action filters run before and/or after action execution and are useful for cross-cutting concerns. Exception filters handle unhandled exceptions within the MVC action pipeline. In ASP.NET Core, filters are part of MVC while middleware is generally better for application-wide concerns such as centralized exception handling, logging, and security headers.

**Order of execution**
- **MVC 5**: authentication filters (MVC 5+) -> **authorization** (`IAuthorizationFilter`, `[Authorize]`) -> **action** (`OnActionExecuting` / `OnActionExecuted`) -> **result** (`OnResultExecuting` / `OnResultExecuted`). **Exception** filters (`IExceptionFilter`, `[HandleError]`) catch errors from these stages, including view rendering.
- **ASP.NET Core**: **authorization** -> **resource** (wrap model binding, good for caching or short-circuiting) -> model binding -> **action** -> **exception** -> **result**. Core exception filters cover controller creation, model binding, action filters and the action. They **do not** catch errors in resource filters, result filters or result execution.

Filters see MVC context such as `ActionArguments`, `ModelState` and the selected action. **Middleware** sees only `HttpContext`, but it wraps the whole app, including static files and non-MVC endpoints. Use a **filter** when you need action metadata and middleware when the concern applies to every request.

```csharp
// Core: audit every state-changing loan action
public sealed class AuditLoanActionFilter(IAuditLog audit, ILogger<AuditLoanActionFilter> log) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext ctx, ActionExecutionDelegate next)
    {
        if (!ctx.ModelState.IsValid)
        {
            ctx.Result = new BadRequestObjectResult(ctx.ModelState);   // short-circuit
            return;
        }
        ActionExecutedContext executed = await next();               // runs the action
        if (executed.Exception is null)
            await audit.WriteAsync(ctx.HttpContext.User.Identity?.Name, ctx.ActionDescriptor.DisplayName);
    }
}

// Registration: DI-aware, so use ServiceFilter / TypeFilter or a global filter
builder.Services.AddScoped<AuditLoanActionFilter>();
[ServiceFilter(typeof(AuditLoanActionFilter))]
public class RepaymentController : Controller { /* ... */ }
```

**Scopes**: global (`options.Filters.Add(...)` in Core, `GlobalFilters.Filters` in MVC 5), controller, or action.

**Pitfalls**
- Attribute filters are created by the framework, so constructor injection does not work on them. In Core use `ServiceFilter`, `TypeFilter` or `IFilterFactory`. In MVC 5 containers often fall back to property injection (Q60).
- In Core, prefer **policy-based authorization** (Q80) over custom `IAuthorizationFilter` implementations.
- Centralized exception handling belongs in `UseExceptionHandler` / `IExceptionHandler` (.NET 8+), not only in an exception filter (Q65).


### 54. What is model binding?
Model binding maps values from the HTTP request—route values, query strings, form fields, and sometimes request bodies—into action parameters or model properties. It handles type conversion and reports binding errors through model state. Use dedicated request/view models rather than binding database entities directly, especially for sensitive or over-postable fields.

**How it works**
- **Value providers** read the sources. In Core the default order for simple types is form fields, then route values, then query string. Files come from `IFormFile`.
- **Model binders** convert strings into the target type (`int`, `decimal`, `DateOnly`, enums, collections, complex types by property name).
- Failures (for example `"abc"` for an `int`) add an error to **`ModelState`**. The parameter gets its default value, so always check `ModelState`.

**ASP.NET Core source attributes**: `[FromRoute]`, `[FromQuery]`, `[FromForm]`, `[FromBody]`, `[FromHeader]`, `[FromServices]`, `[FromKeyedServices]` (.NET 8+). With **`[ApiController]`**, sources are inferred (complex types from the body) and invalid models get an automatic **400** `ValidationProblemDetails`.

```csharp
public sealed class RecordRepaymentRequest
{
    public int LoanEntryId { get; init; }
    [Range(1, 50_000_000)] public decimal AmountNpr { get; init; }
    public DateOnly PaidOn { get; init; }
    // No Status, ApprovedBy or BranchId: the client must not set them
}

[ApiController, Route("api/loans/{loanId:int}/repayments")]
public class RepaymentsController(IRepaymentService service) : ControllerBase
{
    [HttpPost]
    public async Task<IActionResult> Post(int loanId, [FromBody] RecordRepaymentRequest req, CancellationToken ct)
        => Ok(await service.RecordAsync(loanId, req, ct));
}
```

**Over-posting** (mass assignment) happens when a form binds straight onto an entity. An attacker adds `IsApproved=true` or `InterestRate=0` to the POST and the **model binder** sets it. A dedicated **input model** that lists only editable fields removes the risk. `[Bind]` include lists also work, but are easy to forget when the entity changes.

**Legacy note:** MVC 5 used `IValueProvider` / `IModelBinder` from `System.Web.Mvc` and read JSON through `JsonValueProviderFactory`. Web API 2 had its own, separate binding stack with media-type formatters. ASP.NET Core unified both: one binding system, with input formatters (System.Text.Json by default) for `[FromBody]`.

**Pitfalls**
- Only one `[FromBody]` parameter per action. The body stream is read once.
- Culture affects decimals and dates bound from query strings and forms. Agree on invariant formats for amounts in NPR.
- `TryUpdateModelAsync` on a tracked entity has the same over-posting risk unless you list the properties.


### 55. How does model validation work?
Validation checks model properties using attributes such as `[Required]`, `[StringLength]`, and custom validation rules. MVC populates ModelState with binding and validation errors. The action should check `ModelState.IsValid` and return useful validation feedback. Client-side validation improves usability, but server-side validation is mandatory because clients can bypass browser checks.

**Layers of validation**
- **Data annotations**: `[Required]`, `[StringLength]`, `[Range]`, `[RegularExpression]`, `[EmailAddress]`, `[Compare]`.
- **Custom attributes**: derive from `ValidationAttribute` for reusable field rules.
- **`IValidatableObject`**: cross-field rules inside the model (`MaturityDate` after `DisbursementDate`). It runs only after the property attributes pass.
- **Business rules**: checks that need the database (customer exists, collateral not already pledged) belong in the service. Report them with `ModelState.AddModelError` or a domain result.
- **Client side**: jQuery unobtrusive validation reads the `data-val-*` attributes rendered by tag helpers or HTML helpers. It is a convenience only.

```csharp
public sealed class CreateLoanRequest : IValidatableObject
{
    [Required] public int CustomerId { get; init; }
    [Range(10_000, 100_000_000)] public decimal PrincipalNpr { get; init; }
    [Range(1, 360)] public int TenureMonths { get; init; }
    public decimal CollateralValueNpr { get; init; }

    public IEnumerable<ValidationResult> Validate(ValidationContext context)
    {
        if (PrincipalNpr > CollateralValueNpr * 0.7m)
            yield return new ValidationResult("Principal exceeds 70% loan-to-value.", [nameof(PrincipalNpr)]);
    }
}
```

In MVC controllers you must check **`ModelState.IsValid`** yourself and redisplay the form. In API controllers marked **`[ApiController]`** the framework returns a 400 automatically before the action runs.

**ASP.NET Core specifics**
- With nullable reference types enabled, a non-nullable `string` property is treated as **implicitly required**.
- `[Remote]` calls an action for live checks (for example a duplicate citizenship number), but the server must recheck on submit.
- Minimal APIs do not run data-annotation validation automatically before .NET 10 (which adds `AddValidation()`). Earlier, use endpoint filters or a library such as FluentValidation (third-party).

**Pitfalls**
- Forgetting `ModelState.IsValid` in MVC actions, so invalid data reaches the service.
- `[Required]` on a non-nullable `int` or `decimal` never fails: the default `0` is a value. Use `int?` with `[Required]` or a `[Range]`.
- Keep the final guard in the domain. Validation attributes protect only one entry point.


### 56. What is the difference between `ActionResult`, `JsonResult`, and `ViewResult`?
`ActionResult` is the general MVC result abstraction. `ViewResult` renders a view, while `JsonResult` returns JSON data. In MVC 5, actions commonly return `ActionResult` and concrete result types. In ASP.NET Core, `IActionResult` and `ActionResult<T>` are common abstractions. Choose the result that accurately represents the response contract.

| Type | What it is | Typical use |
|---|---|---|
| `ActionResult` | Abstract base class (MVC 5 and Core) | Action may return several result types |
| `IActionResult` | Core interface implemented by all results | Default return type in Core MVC |
| `ActionResult<T>` | Core 2.1+: either a `T` or any `ActionResult` | Typed APIs, better OpenAPI metadata |
| `ViewResult` | Finds and renders a Razor view | Server-rendered pages |
| `PartialViewResult` | Renders a view without the layout | AJAX fragments |
| `JsonResult` | Serializes an object to JSON | AJAX endpoints in MVC controllers |

Returning **`ActionResult`** or **`IActionResult`** lets one action return `View()`, `RedirectToAction()` or `NotFound()` depending on the outcome. A concrete return type like `JsonResult` documents the contract but makes error responses awkward. For APIs in Core, **`ActionResult<T>`** gives both.

```csharp
// Core API
[HttpGet("{id:int}")]
public async Task<ActionResult<LoanSummaryDto>> Get(int id, CancellationToken ct)
{
    LoanSummaryDto? dto = await _loans.GetSummaryAsync(id, ct);
    return dto is null ? NotFound() : dto;   // implicit conversion to ActionResult<T>
}
```

```csharp
// MVC 5: JsonResult blocks GET by default
public JsonResult Installments(int loanId)
{
    var items = _service.GetInstallments(loanId);
    return Json(items, JsonRequestBehavior.AllowGet);
}
```

**Legacy note:** MVC 5 `JsonResult` uses `JavaScriptSerializer` and refuses GET requests unless you pass `JsonRequestBehavior.AllowGet`. That default was a defence against JSON hijacking of top-level arrays. It also has a `MaxJsonLength` limit that large grids hit. Web API 2 used a separate `IHttpActionResult`. ASP.NET Core has no `JsonRequestBehavior` and serializes with System.Text.Json (camelCase by default).

**Content negotiation**: in Core, `Ok(dto)` returns an `ObjectResult` that respects the `Accept` header and the registered output formatters. `Json(dto)` always returns JSON. For APIs prefer `Ok`/`ActionResult<T>` on `ControllerBase`. Minimal APIs use `Results.*` or `TypedResults.*` instead (Q81).

**Pitfalls**
- Returning `ViewResult` from an API endpoint, or HTML error pages to an AJAX caller expecting JSON.
- Returning `200` with `{ "success": false }` instead of a proper status code and `ProblemDetails`.


### 57. What is the difference between partial views and layouts?
A layout defines the shared page structure, such as header, navigation, footer, and script/style references. A partial view renders a reusable portion of a page, such as a customer summary or collateral section. Partials help reuse UI but should not become a substitute for clear component boundaries or independent API endpoints.

| | Layout | Partial view |
|---|---|---|
| Purpose | Outer page shell | Reusable fragment inside a page |
| Key calls | `@RenderBody()`, `@RenderSection()` | `<partial>` tag helper, `Html.PartialAsync` |
| Set by | `_ViewStart.cshtml` or `Layout = ...` | Called from a view or returned by `PartialView()` |
| Own data access | No | No; it renders the model it is given |
| Count per page | One (layouts can nest) | Many |

The **layout** wraps a view: the view's output is placed where **`@RenderBody()`** is called, and named **sections** such as `scripts` let a view inject page-specific content. A **partial** receives a model from its parent and has no controller of its own.

```html
@* Views/Shared/_Layout.cshtml *@
<body>
    <partial name="_BranchHeader" />
    <main>@RenderBody()</main>
    @await RenderSectionAsync("Scripts", required: false)
</body>

@* Views/Loan/Details.cshtml *@
@model LoanDetailsViewModel
<h1>Loan @Model.LoanNumber</h1>
<partial name="_CollateralSummary" model="Model.Collaterals" />
@section Scripts { <script src="~/js/repayment-schedule.js"></script> }
```

**When a fragment needs its own data**
- **MVC 5**: child actions with `@Html.Action("BranchMenu")` and `[ChildActionOnly]`. They run the full action pipeline.
- **ASP.NET Core**: child actions were removed. Use a **View Component** (`@await Component.InvokeAsync("PendingApprovals")`). It has its own class, DI, and async logic, without going through routing.

**Legacy note:** MVC 5 used `@Html.Partial` (returns a string) or `@Html.RenderPartial` (writes to the output stream, slightly faster). In Core use the `<partial>` tag helper or `await Html.PartialAsync`. The synchronous `Html.Partial` triggers analyzer warning MVC1000 because it can deadlock. `_ViewImports.cshtml` is Core only.

**Pitfalls**
- Partials that fetch data through `@inject` hide queries inside markup. Use a view component.
- Forgetting to pass a model: the partial silently receives the parent's model.
- Using partial views as a poor man's API for AJAX screens. If several clients need the data, expose a JSON endpoint.


### 58. What is the purpose of Areas in MVC?
Areas divide a large MVC application into functional sections, each with its own controllers, views, and routes. For example, an application might have Credit, Administration, and Reports areas. Areas improve organization and route separation, but they do not automatically create separate security or deployment boundaries.

Each area has its own `Controllers`, `Views` (and in MVC 5, `Models`) folders under `Areas/<Name>`. Two areas can each have a `DashboardController` without a route conflict, because the **area** becomes a route value alongside controller and action.

**ASP.NET MVC 5**
- Each area has an `AreaRegistration` subclass with its own routes. `AreaRegistration.RegisterAllAreas()` in `Global.asax` registers them.
- Same-named controllers need **namespaces** on the routes, otherwise MVC throws an "ambiguous controller" error.

**ASP.NET Core**
- Mark controllers with **`[Area("Credit")]`**. Folder location alone is not enough.
- Map an area route **before** the default route.

```csharp
// Program.cs
app.MapControllerRoute(
    name: "areas",
    pattern: "{area:exists}/{controller=Dashboard}/{action=Index}/{id?}");
app.MapControllerRoute("default", "{controller=Home}/{action=Index}/{id?}");

// Areas/Credit/Controllers/LoanApprovalController.cs
[Area("Credit")]
[Authorize(Policy = "CreditOfficer")]   // security is still explicit
public class LoanApprovalController : Controller
{
    public IActionResult Pending() => View();   // Areas/Credit/Views/LoanApproval/Pending.cshtml
}
```

```html
<a asp-area="Credit" asp-controller="LoanApproval" asp-action="Pending">Pending approvals</a>
<a asp-area="" asp-controller="Home" asp-action="Index">Home</a>
```

An **area** is only a folder and routing convention. It does not apply any `[Authorize]` rule by itself, so an Administration area without a policy is open to every signed-in user. Put a **base controller** with the policy in each area, or add a global convention, so new controllers are protected by default.

**Pitfalls**
- Links generated from inside an area keep the current area. Links to non-area pages need `asp-area=""` or `area = ""`.
- Shared views in `Views/Shared` are visible to all areas. Area-specific shared views go in `Areas/<Name>/Views/Shared`.

**Trade-offs:** Areas suit a modular monolith with clear business sections. If teams need separate release cycles or scaling, areas are not enough; you need separate services or at least separate assemblies.


### 59. How does dependency injection work?
Dependency injection supplies a class's dependencies from outside rather than having the class construct them. A controller can request an interface such as `ILoanService` through its constructor; the DI container resolves the registered implementation. This improves testability and reduces coupling. Register dependencies with appropriate lifetimes and avoid service-locator patterns.

**The three steps**
1. **Register**: map abstractions to implementations with a lifetime.
2. **Resolve**: when the framework creates a controller, the container builds the object graph, recursively resolving constructor parameters.
3. **Dispose**: scoped and transient `IDisposable` services are disposed when their scope (in web apps, the HTTP request) ends.

```csharp
// Program.cs (ASP.NET Core)
builder.Services.AddDbContext<LoanDbContext>(o => o.UseSqlServer(cs));   // scoped
builder.Services.AddScoped<ILoanRepository, LoanRepository>();
builder.Services.AddScoped<ILoanService, LoanService>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddKeyedScoped<IInterestCalculator, ReducingBalanceCalculator>("reducing"); // .NET 8+

public class LoanService(ILoanRepository repo, TimeProvider clock, ILogger<LoanService> log) : ILoanService
{
    public Task<LoanSummaryDto?> GetSummaryAsync(int id, CancellationToken ct) => repo.GetSummaryAsync(id, ct);
}
```

In ASP.NET Core each request gets a **DI scope** (`HttpContext.RequestServices`). Controllers are not registered as services by default; the **controller activator** creates them and fills constructor parameters from the request scope. That is why every repository in one request shares the same scoped `DbContext`.

**Legacy note:** MVC 5 has no built-in container. You plug one in (Castle Windsor, Autofac, Unity, Simple Injector) through `DependencyResolver.SetResolver` or a custom `IControllerFactory` (Q61). Web API 2 needs a separate `GlobalConfiguration.Configuration.DependencyResolver`. Without a container, MVC 5 controllers need a parameterless constructor.

**Production considerations**
- Lifetimes matter: transient, scoped, singleton (Q71). A scoped service inside a singleton becomes a **captive dependency** (Q72). Core validates scopes in the Development environment by default; you can enable `ValidateScopes` and `ValidateOnBuild` elsewhere too.
- Outside a request (background services, Q82), create a scope with `IServiceScopeFactory`.

**Pitfalls**
- **Service locator**: injecting `IServiceProvider` and calling `GetService` everywhere hides dependencies and moves errors to runtime.
- Constructors with ten dependencies signal a class doing too much, not a DI problem.


### 60. What is the difference between constructor injection and property injection?
Constructor injection provides required dependencies when the object is created, making them explicit and ensuring the object cannot be created without them. Property injection sets dependencies after construction and is useful mainly for optional dependencies or legacy frameworks. Prefer constructor injection for required services because it makes dependencies visible and easier to test.

| | Constructor injection | Property injection |
|---|---|---|
| When set | During construction | After construction, by the container |
| Required/optional | Required | Optional (or forced by framework) |
| Object always valid | Yes | No, can be used before the property is set |
| Immutability | `readonly` fields / primary constructor | Settable public property |
| Built-in Core container | Supported | **Not supported** |
| Testability | Compiler forces tests to pass mocks | Easy to forget a property, fails at runtime |

**Constructor injection** guarantees an object is never half-built. **Property injection** creates temporal coupling: the object exists but may throw `NullReferenceException` until the container sets the property, and a test that forgets it still compiles.

```csharp
// Preferred: constructor injection (C# 12 primary constructor)
public class RepaymentService(IRepaymentRepository repo, IClock clock) : IRepaymentService { /* ... */ }

// MVC 5 + Autofac: filter attributes are created by .NET, not the container,
// so property injection was the usual workaround
public class AuditAttribute : ActionFilterAttribute
{
    public IAuditLog AuditLog { get; set; }   // set by builder.RegisterFilterProvider()
}
```

**Where property injection still appears**
- MVC 5 filter attributes and `Global.asax`-era code. Castle Windsor injects public settable properties by default; Autofac needs `PropertiesAutowired()`.
- Blazor components use `[Inject]` properties, and Razor views use `@inject`.
- Truly optional dependencies with a safe default, such as `ILogger` defaulting to `NullLogger.Instance`.

**ASP.NET Core alternatives**: the built-in container does not do property injection. For filters use `ServiceFilter`/`TypeFilter` (Q53). For a dependency used by one action use **method injection** with `[FromServices]`.

**Pitfalls**
- Using property injection to hide a long constructor. The real problem is too many responsibilities.
- In Windsor, a property dependency that fails to resolve is silently skipped, so the bug shows up later as a null.

**Interview tip:** Say "constructor injection for required dependencies, property injection only when the framework creates the object or the dependency is optional", then give the MVC 5 filter attribute example.


### 61. Explain Castle Windsor and how you would register services and repositories.
Castle Windsor is an IoC/DI container commonly used in legacy .NET applications. Register service and repository implementations against their interfaces, configure appropriate lifestyles, and integrate the container with MVC controller creation. For example, register `ILoanService` to `LoanService` and `ILoanRepository` to `LoanRepository`. Ensure the container releases/disposes components correctly and that scoped database contexts are not accidentally shared across requests.

Windsor follows a **Register, Resolve, Release** model. You register components once at startup (usually in **installers** that implement `IWindsorInstaller`), let the container resolve the object graph for each controller, and release the root component when the request ends. Unlike many containers, Windsor's **default lifestyle is Singleton**, so forgetting to set a lifestyle is a classic source of cross-request bugs.

- **Installers** group registrations by layer; **convention registration** (`WithServiceDefaultInterfaces()`) maps each `XxxRepository` to `IXxxRepository`.
- **Lifestyles**: `LifestyleTransient()`, `LifestylePerWebRequest()` (needs Windsor's per-web-request HTTP module), `LifestyleSingleton()`, `LifestyleScoped()`.
- **Controller factory**: MVC 5 creates controllers itself, so you plug Windsor in through a custom `DefaultControllerFactory`.

```csharp
public class RepositoriesInstaller : IWindsorInstaller
{
    public void Install(IWindsorContainer container, IConfigurationStore store)
    {
        container.Register(
            Component.For<LoanDbContext>().LifestylePerWebRequest(),
            Classes.FromThisAssembly()
                   .Where(t => t.Name.EndsWith("Repository"))
                   .WithServiceDefaultInterfaces()
                   .LifestylePerWebRequest(),
            Component.For<ILoanService>().ImplementedBy<LoanService>().LifestylePerWebRequest(),
            Classes.FromThisAssembly().BasedOn<IController>().LifestyleTransient());
    }
}

public class WindsorControllerFactory : DefaultControllerFactory
{
    private readonly IKernel _kernel;
    public WindsorControllerFactory(IKernel kernel) => _kernel = kernel;

    protected override IController GetControllerInstance(RequestContext ctx, Type controllerType)
        => controllerType == null
            ? base.GetControllerInstance(ctx, controllerType)
            : (IController)_kernel.Resolve(controllerType);

    public override void ReleaseController(IController controller)
        => _kernel.ReleaseComponent(controller); // disposes tracked transients
}

// Global.asax Application_Start
var container = new WindsorContainer().Install(FromAssembly.This());
ControllerBuilder.Current.SetControllerFactory(new WindsorControllerFactory(container.Kernel));
```

**Pitfalls**
- **No lifestyle set** means Singleton. A singleton `LoanService` holding a `DbContext` shares one context across all users and threads.
- **Not releasing transients**: Windsor tracks disposable transients until they are released. Without `ReleaseController` you get a slow memory leak.
- **Captive dependency**: a singleton depending on a per-web-request component keeps the first request's instance forever (Q72).

**Legacy note:** In ASP.NET Core the built-in `IServiceCollection` container covers most needs, with `AddScoped` replacing per-web-request. When migrating (Q84), move registrations to the built-in container unless you rely on Windsor-only features such as interceptors or typed factories.


### 62. How would you manage database transactions across multiple service methods?
Define the business operation's transaction boundary at the application/service layer. If multiple repository operations must succeed or fail together, execute them using the same DbContext/connection and transaction, then commit once. Avoid each repository independently committing changes when the overall use case needs atomicity. For work spanning separate databases or services, a local SQL transaction is insufficient; use an integration workflow such as an outbox/saga with compensating actions where appropriate.

The simplest correct design is a **unit of work** per request: one scoped `DbContext` shared by all repositories, and a single `SaveChanges` call made by the use case, not by repositories. `SaveChanges` already wraps all pending inserts and updates in one database transaction. An explicit transaction is only needed when the use case calls `SaveChanges` more than once, mixes EF with raw SQL, or needs a specific isolation level.

```csharp
public async Task DisburseLoanAsync(int loanId, CancellationToken ct)
{
    var strategy = _db.Database.CreateExecutionStrategy(); // needed if retry-on-failure is enabled
    await strategy.ExecuteAsync(async () =>
    {
        await using var tx = await _db.Database.BeginTransactionAsync(ct);

        var loan = await _loans.GetAsync(loanId, ct);
        loan.MarkDisbursed(DateTime.UtcNow);
        _installments.AddRange(_scheduleBuilder.Build(loan)); // same DbContext
        await _db.SaveChangesAsync(ct);                      // needs generated IDs

        _ledger.PostDisbursement(loan.Id, loan.Amount);       // amount in NPR, decimal
        await _db.SaveChangesAsync(ct);

        await tx.CommitAsync(ct); // dispose without commit = rollback
    });
}
```

- **EF6 / MVC 5**: `db.Database.BeginTransaction()` or `TransactionScope`. With async code, create the scope with `TransactionScopeAsyncFlowOption.Enabled`, or the ambient transaction is lost after the first `await`.
- **Dapper or ADO.NET alongside EF**: share the connection and pass the transaction (`Database.UseTransaction` in EF Core).
- **Isolation level**: default Read Committed. Raise it only when the business rule needs it (Part 3, Q121).

**Pitfalls**
- Repositories that call `SaveChanges` internally break atomicity. The second write can fail after the first has committed.
- `TransactionScope` with two different connections can escalate to a **distributed transaction** (MSDTC). .NET Core did not support this at all; .NET 7+ supports it on Windows only. Treat escalation as a design smell.
- Long transactions that wait on HTTP calls hold locks and cause blocking. Never call an external API inside a database transaction.

**Senior answer:** A database transaction protects one database. When disbursing a loan also has to notify the core banking system, write an outbox row in the same transaction and publish it afterwards (Part 5, Q189), or model the flow as a saga with compensations (Part 5, Q192). See also Part 3, Q97 and Part 6, Q221.


### 63. What is the difference between session state and cookies?
Cookies are stored by the browser and sent with matching requests; they have size limits and security attributes such as HttpOnly, Secure, and SameSite. Session state stores server-side per-user data and typically uses a session identifier cookie to locate it. Session is not a reliable store for durable business data and can complicate scaling; use a database or distributed cache for durable/shared state.

| Aspect | Cookie | Session state |
|---|---|---|
| Where data lives | Browser | Server (memory, SQL Server, Redis) |
| Size | About 4 KB per cookie | Limited by server store |
| Sent on every request | Yes, whole value | Only the session ID cookie |
| Tamper risk | Client can edit unless protected | Client sees only an opaque ID |
| Lifetime | Expires/Max-Age, or browser session | Idle timeout on the server |
| Scaling | Stateless for the server | Needs sticky sessions or a shared store |

A session belongs to a **browser**, not to a user account. It is identified by a cookie (`ASP.NET_SessionId` in MVC 5, `.AspNetCore.Session` in Core), so logging in on another device gives a different session. Sensitive cookies should be marked `HttpOnly` (no JavaScript access), `Secure` (HTTPS only) and have a suitable `SameSite` mode.

```csharp
// ASP.NET Core
builder.Services.AddDistributedSqlServerCache(o => { /* connection, schema, table */ });
builder.Services.AddSession(o =>
{
    o.IdleTimeout = TimeSpan.FromMinutes(20);
    o.Cookie.HttpOnly = true;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    o.Cookie.IsEssential = true;
});
app.UseSession(); // after UseRouting, before endpoints

// In a controller: only small values (strings, ints, serialized JSON)
HttpContext.Session.SetInt32("SelectedBranchId", branchId);
```

**Legacy note:** MVC 5 session modes are `InProc` (default, lost on app pool recycle), `StateServer` and `SQLServer`. MVC 5 also **locks** the session per request, so concurrent AJAX calls from one user run one at a time unless you use `SessionStateBehavior.ReadOnly`. ASP.NET Core session does not lock; the last write wins.

**Pitfalls**
- Keeping a half-completed loan application only in `InProc` session loses it on a deployment or when the load balancer routes to another node.
- Storing roles or limits in a plain cookie lets the user change them. Use signed or encrypted cookies (the auth cookie is protected by Data Protection) and re-check on the server.

**Interview tip:** Mention that authentication normally uses its own cookie, not session. Session is a convenience cache, not the source of truth.


### 64. How do you protect an MVC application against CSRF attacks?
Use anti-forgery tokens for state-changing requests. In MVC 5, apply `[ValidateAntiForgeryToken]` and render `@Html.AntiForgeryToken()` in forms. In ASP.NET Core, use the antiforgery services and validation filters or the form tag helper. Also use appropriate SameSite cookie settings, avoid state changes through GET requests, and validate authorization independently—CSRF protection does not replace authorization.

CSRF works because the browser attaches **cookies automatically** to any request to your domain, even one triggered by a malicious page. The anti-forgery defence uses a **synchronizer token**: the server sets a token in a cookie and also embeds a related token in the form. An attacker's page can make the browser send the cookie but cannot read your page to obtain the form token, so validation fails.

```csharp
// MVC 5
[HttpPost, ValidateAntiForgeryToken]
public ActionResult ApproveLoan(int id) { ... }
// View: @using (Html.BeginForm()) { @Html.AntiForgeryToken() ... }

// ASP.NET Core: validate every unsafe method (POST/PUT/DELETE) globally
builder.Services.AddControllersWithViews(o =>
    o.Filters.Add(new AutoValidateAntiforgeryTokenAttribute()));
builder.Services.AddAntiforgery(o => o.HeaderName = "X-CSRF-TOKEN"); // for AJAX
```

- **Core form tag helper**: `<form method="post" asp-action="ApproveLoan">` emits the hidden token automatically. Razor Pages validate tokens by default.
- **AJAX**: read the token (from the page or `IAntiforgery.GetAndStoreTokens`) and send it in the configured header.
- **Opt-out**: `[IgnoreAntiforgeryToken]` for endpoints such as webhooks that use other authentication.
- **SameSite**: `Lax` or `Strict` on the auth cookie stops most cross-site POSTs. It is defence in depth, not a replacement for tokens.

**Pitfalls**
- **GET actions that change state** (`/Loan/Delete/5`) cannot be protected by tokens and can be triggered by an image tag.
- Adding the attribute to one controller and forgetting others. Prefer the global filter.
- APIs authenticated with a **bearer token** in the `Authorization` header are not exposed to CSRF, because the browser does not add that header automatically. APIs that use cookie authentication are exposed and need tokens too.

**Interview tip:** CSRF tricks a logged-in user into sending a request; it does not bypass authorization. The approve action must still check that this officer may approve this loan for this branch. See Part 8, Q278.


### 65. How would you implement centralized exception handling?
Log exceptions centrally with a correlation/request ID and return a safe, consistent error response without exposing stack traces or sensitive details. In MVC 5, use application-level error handling and exception filters where appropriate. In ASP.NET Core, use exception-handling middleware (`UseExceptionHandler`) and structured logging. Handle expected business errors separately from unexpected system failures.

Centralized handling means controllers do not wrap every action in `try/catch`. Exceptions bubble up to **one place** that logs them, maps them to an HTTP status, and returns a standard body. For APIs that body should be **`ProblemDetails`** (RFC 7807/9457) with a `traceId` the support team can search in the logs.

```csharp
// ASP.NET Core 8+
public sealed class GlobalExceptionHandler(ILogger<GlobalExceptionHandler> log) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        var (status, title) = ex switch
        {
            LoanNotFoundException       => (StatusCodes.Status404NotFound, "Loan not found"),
            InsufficientBalanceException => (StatusCodes.Status422UnprocessableEntity, "Insufficient balance"),
            _                           => (StatusCodes.Status500InternalServerError, "Unexpected error")
        };
        if (status >= 500) log.LogError(ex, "Unhandled exception for {Path}", ctx.Request.Path);

        ctx.Response.StatusCode = status;
        await ctx.Response.WriteAsJsonAsync(new ProblemDetails
        {
            Status = status, Title = title,
            Extensions = { ["traceId"] = ctx.TraceIdentifier }
        }, ct);
        return true;
    }
}

builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();
app.UseExceptionHandler(); // register first so it wraps the whole pipeline
```

**Legacy note:** MVC 5 has several layers. `HandleErrorAttribute` registered in `GlobalFilters` handles action exceptions when `customErrors` is on. `Application_Error` in `Global.asax` catches everything else, including errors outside MVC. Web API 2 uses its own `IExceptionHandler` and `IExceptionLogger`. In ASP.NET Core, one middleware covers MVC, Razor Pages and minimal APIs (Q53 covers filters).

- **Business vs system errors**: a validation or rule failure is expected and returns 400/409/422 with a clear message, logged at Information or Warning. A bug or outage returns 500 with a generic message, logged at Error.
- **Correlation**: include the trace ID in logs and responses; it links the user's report to the log entry.

**Pitfalls**
- Returning `ex.Message` or stack traces to clients leaks SQL, table names or account data. Use the Developer Exception Page only in Development.
- Catching and swallowing exceptions in services hides failures. Catch only where you can add context or recover.
- If the response has already started streaming, the handler cannot change the status code.

See also Part 7, Q260 for centralized logging.


### 66. How do you prevent duplicate form submissions?
Disable the submit button after the first submission for user experience, but do not rely on the browser alone. Use a server-side idempotency key or unique request token and enforce uniqueness in the database for operations that must not repeat. For financial operations, store the request key and outcome transactionally so retries return the original result rather than processing the payment/debit again.

Duplicates come from double clicks, browser refresh after a POST, network retries and impatient users on slow pages. Use layers. The **Post/Redirect/Get (PRG)** pattern stops refresh resubmission: after a successful POST, redirect to a GET page, so F5 reloads the result instead of reposting. An **idempotency key**, generated when the form is rendered and stored with a **unique index**, makes the database itself reject the second attempt.

```csharp
// GET: render form with a fresh key in a hidden field
public IActionResult NewRepayment(int loanId) =>
    View(new RepaymentForm { LoanId = loanId, RequestId = Guid.NewGuid() });

[HttpPost, ValidateAntiForgeryToken]
public async Task<IActionResult> NewRepayment(RepaymentForm form, CancellationToken ct)
{
    var existing = await _db.Repayments.AsNoTracking()
        .FirstOrDefaultAsync(r => r.RequestId == form.RequestId, ct);
    if (existing is not null)
        return RedirectToAction(nameof(Receipt), new { id = existing.Id }); // same outcome

    var repayment = new Repayment(form.LoanId, form.AmountNpr, form.RequestId);
    _db.Repayments.Add(repayment);
    try
    {
        await _db.SaveChangesAsync(ct); // unique index on RequestId
    }
    catch (DbUpdateException ex) when (IsUniqueViolation(ex)) // SQL Server error 2601/2627
    {
        var winner = await _db.Repayments.AsNoTracking().FirstAsync(r => r.RequestId == form.RequestId, ct);
        return RedirectToAction(nameof(Receipt), new { id = winner.Id });
    }
    return RedirectToAction(nameof(Receipt), new { id = repayment.Id }); // PRG
}
```

```sql
CREATE UNIQUE INDEX UX_Repayment_RequestId ON dbo.Repayment(RequestId);
```

- **Client side**: disable the button and show a spinner on submit. Re-enable it if validation fails.
- **APIs**: clients send an `Idempotency-Key` header; the server stores key, request hash and response, and replays the response for repeats (Part 5, Q167).

**Pitfalls**
- The check-then-insert alone has a race: two requests can both pass the check. The unique index is what actually guarantees it.
- Using business data as the key (same loan, same amount, same day) blocks legitimate second payments. Use a per-attempt key.
- Saving the key in a different transaction from the repayment allows a crash between the two.

**Interview tip:** For money movement, say "the database enforces it", not "the button is disabled". See Part 6, Q222.


## 5. ASP.NET Core and modern .NET

### 67. What are the major differences between ASP.NET MVC 5 and ASP.NET Core MVC?
ASP.NET MVC 5 runs on the .NET Framework and is tightly integrated with System.Web and IIS. ASP.NET Core is a redesigned, modular, cross-platform framework with a middleware pipeline, built-in DI, modern configuration/logging, and Kestrel hosting. ASP.NET Core supports modern deployment models such as containers and can run behind a reverse proxy. Migration is not a simple namespace change; dependencies and hosting assumptions may need redesign.

| Area | ASP.NET MVC 5 | ASP.NET Core MVC |
|---|---|---|
| Runtime | .NET Framework 4.x, Windows only | .NET 8/9, Windows, Linux, macOS |
| Hosting | IIS via `System.Web` | Kestrel, optionally behind IIS, Nginx or YARP |
| Startup | `Global.asax`, `App_Start` | `Program.cs` with `WebApplication` |
| Pipeline | HTTP modules and handlers, IIS events | Ordered middleware |
| DI | None built in (Windsor, Unity, Autofac) | Built-in `IServiceCollection` |
| Config | `web.config`, `ConfigurationManager` | `appsettings.json`, env vars, Key Vault, Options pattern |
| MVC vs Web API | Separate frameworks (`Controller` vs `ApiController`) | One framework, `ControllerBase` for APIs |
| Reusable UI | Child actions, HTML helpers | View components, tag helpers |
| Request context | `HttpContext.Current` (static) | `HttpContext` on controllers, `IHttpContextAccessor` |
| Logging | Third-party (log4net, NLog) | Built-in `ILogger<T>` abstraction |

The biggest conceptual change is that ASP.NET Core removed `System.Web`. Code that reaches for static `HttpContext.Current`, reads `ConfigurationManager.AppSettings`, or depends on IIS events like `Application_BeginRequest` must be rewritten around **middleware** and **dependency injection**. ASP.NET Core is also async throughout, and Kestrel disallows synchronous body reads by default.

- **Performance**: ASP.NET Core is much faster and allocates less, which matters for high-traffic loan and payment APIs.
- **Deployment**: self-contained apps, Docker images, side-by-side runtime versions; MVC 5 depends on the machine-wide .NET Framework.
- **Security defaults**: Data Protection API replaces `machineKey`; HTTPS redirection and HSTS are part of the template.

**Pitfalls**
- Assuming every NuGet package exists for modern .NET. Old reporting, PDF or SOAP libraries often block migration.
- Session behaves differently (no locking, needs a distributed cache) and `Server.MapPath` is replaced by `IWebHostEnvironment`.

**Senior answer:** I would not big-bang migrate a large banking app. I would use the strangler-fig approach, often with YARP routing some paths to the new app, and move features one by one (Q84). See also Q73 for Kestrel.


### 68. Explain the ASP.NET Core middleware pipeline.
Middleware components are registered in order and form a request/response pipeline. Each component can inspect or modify the request, call the next middleware, and then inspect or modify the response on the way back. Typical components include exception handling, HTTPS redirection, static files, routing, authentication, authorization, and endpoint mapping. Order matters because each middleware sees only what earlier components have made available.

Each middleware is a function of the form `Task Invoke(HttpContext context)` that holds a reference to the **next** delegate (`RequestDelegate`). The pipeline is like nested layers: code before `await next(context)` runs on the way in, code after it runs on the way out. A middleware that does not call `next` **short-circuits** the pipeline, which is how static files, CORS preflight and auth challenges return early.

```csharp
var app = builder.Build();

app.UseExceptionHandler("/error");   // outermost: catches everything below
app.UseHsts();
app.UseHttpsRedirection();
app.UseStaticFiles();                // may short-circuit for /css, /js
app.UseRouting();                    // selects the endpoint
app.UseCors();
app.UseAuthentication();             // sets HttpContext.User
app.UseAuthorization();              // uses User + endpoint metadata
app.UseMiddleware<BranchContextMiddleware>();
app.MapControllers();                // endpoint execution
app.Run();

public sealed class BranchContextMiddleware(RequestDelegate next)
{
    // Scoped services go in InvokeAsync, not the constructor
    public async Task InvokeAsync(HttpContext ctx, IBranchContext branch)
    {
        if (ctx.User.FindFirst("branch_id")?.Value is { } id)
            branch.BranchId = int.Parse(id);

        ctx.Response.OnStarting(() =>   // headers must be set before the body starts
        {
            ctx.Response.Headers["X-Branch"] = branch.BranchId.ToString();
            return Task.CompletedTask;
        });
        await next(ctx);             // inbound above, outbound below
    }
}
```

- **Convention-based middleware** is created **once** for the app's lifetime, so treat it like a singleton. Inject scoped services as `InvokeAsync` parameters.
- **Factory-based middleware** (`IMiddleware`) is resolved from DI per request and can have any lifetime.
- **Endpoint routing** splits selection (`UseRouting`) from execution (endpoints), so middleware in between can read endpoint metadata such as `[Authorize]`.

**Pitfalls**
- Headers cannot be changed after the response body has started. Set them before `next` or register `ctx.Response.OnStarting(...)`.
- Reading the request body in middleware consumes it unless you call `Request.EnableBuffering()` and rewind.

**Legacy note:** MVC 5 used IIS integrated pipeline events (`BeginRequest`, `AuthenticateRequest`) with `IHttpModule`. Middleware replaces modules, and endpoints replace handlers. See Q69 and Q70.


### 69. What happens if middleware is registered in the wrong order?
The application may behave incorrectly or expose security issues. For example, authentication must run before authorization so the user identity is available. Exception handling should be early enough to catch downstream failures. Routing must be configured before endpoint execution, and static-file middleware placement determines whether static files pass through later middleware. Follow the framework's recommended order and test the actual pipeline.

Order bugs rarely throw errors at startup. The app starts fine and then behaves wrongly at runtime, which is why they reach production. The rule is simple: a middleware can only use what **earlier** middleware has set up, and can only catch or modify what **later** middleware does.

| Wrong order | Symptom |
|---|---|
| `UseAuthorization` before `UseAuthentication` | `User` is anonymous, so every `[Authorize]` endpoint returns 401 or redirects to login |
| `UseExceptionHandler` registered late | Exceptions from earlier middleware produce a raw 500 or connection reset |
| `UseCors` after `UseAuthorization` or after endpoints | Preflight `OPTIONS` requests fail; browser reports a CORS error |
| `UseStaticFiles` after auth with a fallback policy | Login page CSS/JS blocked; or placed first, protected files become public |
| `UseForwardedHeaders` not first behind a proxy | Wrong scheme and client IP; HTTPS redirect loops, wrong audit IPs |
| Custom tenant/branch middleware before `UseAuthentication` | Claims not yet available, branch context empty |

```csharp
// Behind Nginx or a load balancer: must run before anything that reads scheme or IP
app.UseForwardedHeaders();
app.UseExceptionHandler("/error");
app.UseHttpsRedirection();
app.UseStaticFiles();
app.UseRouting();
app.UseCors("BranchPortal");
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
```

In .NET 6+ minimal hosting, `WebApplication` adds `UseRouting` at the start and endpoint execution at the end if you do not call them, and .NET 7+ also adds authentication and authorization middleware when those services are registered. Calling them explicitly, in the documented order, keeps the pipeline readable and avoids surprises when custom middleware needs to sit between them.

**Production considerations**
- Write integration tests with `WebApplicationFactory<Program>` that call a protected endpoint anonymously (expect 401) and with a token (expect 200). These catch order regressions.
- Test the deployed topology: forwarded-header and HTTPS issues often appear only behind the real proxy.

**Interview tip:** Give a concrete security example. Placing a custom audit middleware before authentication logs every loan approval as "anonymous", which fails a banking audit. See Q68.


### 70. What is the difference between `Use`, `Run`, and `Map`?
`Use` adds middleware that can call the next component. `Run` adds terminal middleware and does not call the next component. `Map` branches the pipeline based on a path match. Use `Use` for cross-cutting processing, `Run` for terminal handling, and `Map` for path-specific branches.

| Method | Receives `next`? | Effect |
|---|---|---|
| `Use` | Yes | Runs logic, may call `next`, may short-circuit |
| `Run` | No | Terminal: always ends the pipeline |
| `Map` | Branch has its own pipeline | Path prefix match; branch does not rejoin |
| `MapWhen` | Branch has its own pipeline | Predicate match (header, query, etc.) |
| `UseWhen` | Yes | Conditional branch that **rejoins** the main pipeline |

```csharp
app.Use(async (context, next) =>
{
    var sw = Stopwatch.StartNew();
    await next(context);                       // .NET 6+ overload taking RequestDelegate
    app.Logger.LogInformation("{Path} took {Ms} ms", context.Request.Path, sw.ElapsedMilliseconds);
});

app.Map("/health-legacy", branch =>
{
    branch.Run(ctx => ctx.Response.WriteAsync("OK")); // terminal inside the branch
});

app.UseWhen(ctx => ctx.Request.Path.StartsWithSegments("/api/loans"),
    b => b.UseMiddleware<LoanAuditMiddleware>()); // then continues to MapControllers

app.MapControllers();
```

`Map` removes the matched segment from `Request.Path` and appends it to `Request.PathBase`, so inside `/health-legacy` the path is empty. That matters if branch code builds URLs. Any `Use` delegate that never calls `next` is also terminal, so `Run` is mainly a clearer way to say "this is the end".

**Pitfalls**
- Do not confuse `app.Map` (pipeline branching) with endpoint routing methods such as `MapGet`, `MapControllers` or `MapHealthChecks`. Those register endpoints, not branches.
- Middleware registered after a `Run` never executes.
- Writing to the response and then calling `next` can break later middleware that tries to set headers.

**Interview tip:** Modern apps use `Map` branching rarely. Most routing goes through endpoints, and `UseWhen` is the usual tool for "apply this middleware only to these paths".


### 71. Explain Transient, Scoped, and Singleton service lifetimes.
Transient creates a new instance each time the service is requested. Scoped creates one instance per scope—typically one per HTTP request in a web app. Singleton creates one instance for the application's lifetime. A DbContext is usually scoped; stateless shared services may be singleton if thread-safe. Choose lifetime based on state, resource ownership, and concurrency.

| Lifetime | Instances | Disposed | Typical use |
|---|---|---|---|
| `AddTransient` | New on every resolve | At end of the scope that resolved it | Lightweight, stateless helpers, validators |
| `AddScoped` | One per scope (HTTP request) | End of request | `DbContext`, unit of work, current-user context |
| `AddSingleton` | One per app | App shutdown | Config snapshots, caches, `TimeProvider` |

```csharp
builder.Services.AddDbContext<LoanDbContext>(o => o.UseSqlServer(cs)); // Scoped by default
builder.Services.AddScoped<ILoanRepository, LoanRepository>();
builder.Services.AddScoped<ICurrentBranch, CurrentBranch>();
builder.Services.AddTransient<IEmiCalculator, EmiCalculator>();
builder.Services.AddSingleton<IInterestRateCache, InterestRateCache>(); // must be thread-safe
builder.Services.AddHttpClient<ICreditBureauClient, CreditBureauClient>();
```

The key rule is that a service must not depend on anything with a **shorter lifetime**; a singleton holding a scoped service is a **captive dependency** (Q72). A `DbContext` is scoped because it is not thread-safe and tracks entities for one unit of work. A singleton is shared by all concurrent requests, so any mutable state in it needs locking or concurrent collections (Part 1, Q32).

- **Disposal**: the container disposes `IDisposable` services it created. Disposable transients resolved from the **root** provider live until shutdown, which looks like a memory leak.
- **Scope validation**: in Development, `ValidateScopes` throws when a scoped service is resolved from the root. Enable `ValidateOnBuild` too.
- **Keyed services** (.NET 8+): `AddKeyedScoped<IPaymentGateway, EsewaGateway>("esewa")` with `[FromKeyedServices("esewa")]`.

**Pitfalls**
- Registering a `DbContext` as singleton causes concurrency exceptions and stale data across users.
- Making everything transient is not "safe": a transient injected into a singleton is captured just like a scoped one.
- Creating `HttpClient` per request exhausts sockets; use `IHttpClientFactory`.

**Legacy note:** MVC 5 containers use different names: Windsor `PerWebRequest`, Autofac `InstancePerRequest`, Unity `PerRequestLifetimeManager` (Q61). See Part 3, Q88 for `DbContext`.


### 72. Why is injecting a Scoped service into a Singleton service problematic?
A singleton lives longer than a request scope, so it can capture a scoped dependency beyond that dependency's intended lifetime. This can cause disposed-object errors, stale state, or cross-request data leakage. Avoid the lifetime mismatch; create an explicit scope with `IServiceScopeFactory` when a singleton background service needs scoped services, and resolve them within that scope.

This is the **captive dependency** problem. The singleton is constructed once, so whatever it receives in its constructor is held for the life of the app. If that is a `DbContext`, every request on every thread shares one change tracker and one connection. If it is a `CurrentUser` service, a loan approved by one officer may be audited under another officer's name.

ASP.NET Core catches the direct case in Development: **`ValidateScopes`** makes the container throw `InvalidOperationException` ("Cannot consume scoped service ... from singleton ..."). In Production that check is off by default, so the bug can slip through if it was not exercised in Development. Turn on validation explicitly in tests.

```csharp
public sealed class OverdueInstallmentJob(
    IServiceScopeFactory scopeFactory, ILogger<OverdueInstallmentJob> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            await using var scope = scopeFactory.CreateAsyncScope(); // .NET 6+
            var db = scope.ServiceProvider.GetRequiredService<LoanDbContext>();

            var overdue = await db.Installments
                .Where(i => i.DueDate < DateOnly.FromDateTime(DateTime.UtcNow) && !i.IsPaid)
                .ToListAsync(stoppingToken);
            foreach (var i in overdue) i.MarkOverdue();
            await db.SaveChangesAsync(stoppingToken);
            log.LogInformation("Marked {Count} installments overdue", overdue.Count);
        } // scope disposed: DbContext disposed each cycle
    }
}
```

- **Hosted services** are singletons, so this pattern is mandatory there (Q82, Part 6, Q226).
- **Middleware** is also created once: inject scoped services into `InvokeAsync`, not the constructor (Q68).
- **EF Core alternative**: `IDbContextFactory<T>` (`AddDbContextFactory`) lets a singleton create short-lived contexts.
- `IHttpContextAccessor` is safe in a singleton because it reads the current request through `AsyncLocal`, not a captured instance.

**Pitfalls**
- Injecting `IServiceProvider` into a singleton and resolving scoped services from it resolves them from the **root**, which is the same captive problem in disguise.
- Fixing the error by making the scoped service a singleton just moves the bug.

**Interview tip:** Name the rule ("never depend on a shorter lifetime"), the symptom (shared `DbContext`, wrong user), the detection (`ValidateScopes`, `ValidateOnBuild`) and the fix (`IServiceScopeFactory`).


### 73. What is Kestrel?
Kestrel is ASP.NET Core's cross-platform web server. It can serve HTTP directly or run behind a reverse proxy such as IIS, Nginx, or Apache. In production, proxy configuration, forwarded headers, TLS termination, request limits, and network exposure should be configured deliberately.

Kestrel is the default server that `WebApplication.CreateBuilder` wires up. It is fully managed, asynchronous, and supports **HTTP/1.1**, **HTTP/2**, and **HTTP/3** (HTTP/3 needs QUIC support in the OS). Your app code never talks to it directly: Kestrel parses the request into an `HttpContext` and hands it to the middleware pipeline (Q68).

- **Edge server**: Kestrel faces the internet directly. Supported, but you own TLS certificates, limits, and hardening.
- **Behind a reverse proxy**: IIS, Nginx, a load balancer, or Azure Front Door terminates TLS and forwards to Kestrel. This is the usual banking setup because the proxy adds WAF rules, central certificates, and port sharing.
- **IIS in-process hosting** is the exception: the app runs inside the IIS worker process and uses the **IIS HTTP Server**, not Kestrel. Out-of-process hosting uses the ASP.NET Core Module to forward to Kestrel.
- **HTTP.sys** is a Windows-only alternative server, used for Windows authentication without IIS.

When a proxy sits in front, Kestrel only sees the proxy's IP and scheme. The **Forwarded Headers middleware** reads `X-Forwarded-For` and `X-Forwarded-Proto` so that `RemoteIpAddress`, HTTPS redirection, and generated links are correct. Only trust headers from known proxies, or a client can spoof its IP.

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(o =>
{
    o.AddServerHeader = false;                        // do not advertise "Kestrel"
    o.Limits.MaxRequestBodySize = 10 * 1024 * 1024;   // 10 MB, e.g. collateral document upload
    o.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(15);
});

builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.KnownProxies.Add(IPAddress.Parse("10.10.0.4")); // the Nginx / gateway address
});

var app = builder.Build();
app.UseForwardedHeaders();   // must run before auth, HSTS, logging of client IPs
```

**Pitfalls**
- Forgetting `UseForwardedHeaders` (or placing it late) makes audit logs record the proxy IP for every loan approval.
- Binding to `0.0.0.0` in a container without a network policy exposes the app past the gateway.
- Default body limit is about 30 MB. Lower it for normal APIs; raise it only on the upload endpoint with `[RequestSizeLimit]`.

**Legacy note:** ASP.NET MVC 5 runs only on IIS through `System.Web`. There is no self-hosted server for MVC 5 (OWIN self-host covers Web API 2 only). Kestrel is one of the reasons ASP.NET Core runs on Linux and in containers.

**Interview tip:** Say "Kestrel behind a reverse proxy, with forwarded headers, limits, and TLS handled deliberately", then explain why each matters.


### 74. How does configuration work in ASP.NET Core?
Configuration is assembled from providers such as appsettings JSON files, environment-specific JSON files, environment variables, command-line arguments, and secret stores. Later providers generally override earlier values according to provider precedence. Bind related settings to typed options classes and avoid storing production secrets in source-controlled configuration files.

`WebApplication.CreateBuilder` registers providers in this default order. Each one overrides keys from the ones before it:

1. `appsettings.json`
2. `appsettings.{Environment}.json` (environment comes from `ASPNETCORE_ENVIRONMENT` / `DOTNET_ENVIRONMENT`)
3. **User secrets** — only when the environment is `Development`
4. Environment variables
5. Command-line arguments

All providers flatten into one key/value view behind `IConfiguration`. Hierarchy uses a colon: `LoanPolicy:MaxTenureMonths`. Environment variables use a double underscore because colons are not allowed on every platform: `LoanPolicy__MaxTenureMonths`.

The **last provider wins** rule is why the same build artifact can run in every environment. You ship one image and change only `ASPNETCORE_ENVIRONMENT`, environment variables, and the secret store per stage. Adding a provider such as **Azure Key Vault** after the defaults lets real secrets override placeholder values.

```csharp
var builder = WebApplication.CreateBuilder(args);

// Extra provider added last, so it overrides JSON and env vars
if (builder.Environment.IsProduction())
{
    builder.Configuration.AddAzureKeyVault(
        new Uri(builder.Configuration["KeyVault:Uri"]!),
        new DefaultAzureCredential());   // Azure.Extensions.AspNetCore.Configuration.Secrets
}

string loanDb = builder.Configuration.GetConnectionString("LoanDb")!;     // ConnectionStrings:LoanDb
int maxTenure = builder.Configuration.GetValue<int>("LoanPolicy:MaxTenureMonths");

// Preferred: bind the section to a typed class (Options pattern, Q75)
builder.Services.Configure<LoanPolicyOptions>(builder.Configuration.GetSection("LoanPolicy"));
```

```json
{
  "LoanPolicy": { "MaxTenureMonths": 240, "MinAmountNpr": 50000 },
  "ConnectionStrings": { "LoanDb": "Server=.;Database=Loans;Trusted_Connection=True;" }
}
```

**Pitfalls**
- Reading `IConfiguration["..."]` with magic strings everywhere. Typos return `null` silently. Bind to typed options and validate.
- Expecting user secrets in staging or production. They are a developer convenience stored in plain JSON in the user profile, not a secret store.
- JSON files reload on change by default, but only consumers using `IOptionsSnapshot` or `IOptionsMonitor` see new values.

**Legacy note:** MVC 5 used `web.config` with `ConfigurationManager.AppSettings` and build-time XDT transforms (`Web.Release.config`). Configuration was XML, mostly flat, and tied to the deployment. ASP.NET Core replaced this with composable providers that work equally in IIS, containers, and Linux.

**Interview tip:** Name the precedence order and explain how you keep secrets out of the repository (Part 8, Q281).


### 75. What is the Options pattern?
The Options pattern binds configuration sections to strongly typed classes and injects them using `IOptions<T>`, `IOptionsSnapshot<T>`, or `IOptionsMonitor<T>`. `IOptions<T>` provides a stable value; `IOptionsSnapshot<T>` is scoped and can refresh per request; `IOptionsMonitor<T>` supports change notifications and is suitable for singleton consumers. Validate important settings at startup.

| Interface | Lifetime | Picks up changes | Named options | Typical use |
|---|---|---|---|---|
| `IOptions<T>` | Singleton | No (read once) | No | Values fixed for app lifetime |
| `IOptionsSnapshot<T>` | Scoped | Yes, per request | Yes | Request-level code that wants fresh values |
| `IOptionsMonitor<T>` | Singleton | Yes, with `OnChange` | Yes | Singletons, background services |

The pattern keeps services free of `IConfiguration` and magic strings. A service asks for `IOptions<LoanPolicyOptions>`, and the settings become a typed, testable dependency. The key benefit for a bank is **fail-fast validation**: with `ValidateOnStart()` (.NET 6+), a missing interest-rate cap stops the app at startup instead of breaking the first loan approval.

```csharp
public sealed class LoanPolicyOptions
{
    public const string Section = "LoanPolicy";

    [Range(1, 360)] public int MaxTenureMonths { get; init; }
    [Range(1, double.MaxValue)] public decimal MinAmountNpr { get; init; }
    [Range(0, 36)] public decimal MaxInterestRatePercent { get; init; }
}

builder.Services.AddOptions<LoanPolicyOptions>()
    .Bind(builder.Configuration.GetSection(LoanPolicyOptions.Section))
    .ValidateDataAnnotations()
    .Validate(o => o.MaxTenureMonths % 12 == 0, "Tenure must be whole years")
    .ValidateOnStart();

public sealed class LoanEligibilityService(IOptions<LoanPolicyOptions> options)
{
    private readonly LoanPolicyOptions _policy = options.Value;

    public bool IsEligible(decimal amountNpr, int tenureMonths) =>
        amountNpr >= _policy.MinAmountNpr && tenureMonths <= _policy.MaxTenureMonths;
}
```

- **Named options**: `Configure<SmsOptions>("Primary", ...)` and `Configure<SmsOptions>("Fallback", ...)`, read with `IOptionsMonitor<T>.Get(name)`.
- **Complex rules**: implement `IValidateOptions<T>` for cross-field checks. .NET 8+ also offers the `[OptionsValidator]` source generator, which avoids reflection and works with Native AOT.
- **Post-configuration**: `PostConfigure<T>` applies defaults after all binding.

**Pitfalls**
- Injecting `IOptionsSnapshot<T>` into a singleton fails scope validation, the same captive-dependency issue as Q72. Use `IOptionsMonitor<T>`.
- Without `ValidateOnStart`, validation runs lazily on the first `.Value` access, so errors surface in production traffic.
- Binding is case-insensitive and ignores unknown keys. A renamed JSON key silently leaves the property at its default. `BinderOptions.ErrorOnUnknownConfiguration` (.NET 6+) can catch this.

**Interview tip:** Mention which interface you would inject into a singleton and why. That single detail shows you understand lifetimes, not just the API.


### 76. What is the difference between `appsettings.json` and environment variables?
`appsettings.json` is a file-based configuration source, often used for non-secret defaults. Environment variables are supplied by the hosting environment and are useful for deployment-specific overrides and container configuration. Environment variables commonly override JSON values. Keep secrets in a secure secret manager or platform secret store rather than committing them to source control.

| Aspect | `appsettings.json` | Environment variables |
|---|---|---|
| Where it lives | File shipped with the build, in source control | Set by host: OS, IIS app pool, container, Kubernetes, App Service |
| Structure | Nested JSON, arrays, objects | Flat strings; hierarchy via `__` |
| Precedence (default) | Lower | Higher, overrides JSON |
| Changes need | Redeploy or file edit (can reload on change) | Process restart |
| Good for | Defaults, feature settings, log levels | Environment name, endpoints, per-deployment overrides |
| Secrets | Never | Better than JSON, but not a vault |

Both feed the same `IConfiguration`, so code does not care where a value came from. An environment variable named `ConnectionStrings__LoanDb` overrides `ConnectionStrings:LoanDb` from the JSON file. Arrays use the index as a key: `Cors__AllowedOrigins__0`.

```bash
ASPNETCORE_ENVIRONMENT=Production
LoanPolicy__MaxTenureMonths=180
ConnectionStrings__LoanDb="Server=sql-prod;Database=Loans;..."
```

```yaml
env:
  - name: ConnectionStrings__LoanDb
    valueFrom:
      secretKeyRef: { name: loan-db, key: connection-string }
```

Environment variables are a better place for secrets than a committed file, but they are not truly secret. Any process with enough rights can read them, `docker inspect` shows them, and crash dumps or diagnostic endpoints may include them. For a bank, use a **secret store** such as Azure Key Vault or AWS Secrets Manager, ideally with **managed identity** so no credential is stored at all.

**Pitfalls**
- Using `:` in variable names. It works on Windows but not in many Linux shells. Always use `__`.
- Committing a production connection string to `appsettings.Production.json`. It stays in Git history even after you delete it; rotate the credential.
- Logging the whole configuration at startup for debugging. That leaks secrets into the log platform (Part 8, Q284).

**Senior answer:** "JSON holds safe defaults, environment variables hold deployment differences, and the vault holds secrets. One artifact moves through every stage." See Part 8, Q281 for securing sensitive configuration.


### 77. How does authentication differ from authorization?
Authentication establishes who the user is, typically by validating credentials or a token and creating a user identity. Authorization determines what that authenticated identity is allowed to do, based on roles, claims, or policies. A user can be authenticated but still receive 403 Forbidden when they lack permission.

| Aspect | Authentication | Authorization |
|---|---|---|
| Question | Who are you? | What may you do? |
| Input | Cookie, JWT, certificate, API key | `ClaimsPrincipal` + policy + optionally the resource |
| Output | `HttpContext.User` (a `ClaimsPrincipal`) | Allow or deny |
| Failure | **401 Unauthorized** (challenge) | **403 Forbidden** (forbid) |
| ASP.NET Core piece | `AddAuthentication`, schemes, handlers | `AddAuthorization`, policies, `[Authorize]` |

In ASP.NET Core, the **authentication middleware** runs the default scheme handler, which reads the cookie or bearer token and builds `HttpContext.User`. Later, the **authorization middleware** checks endpoint metadata such as `[Authorize(Policy = "CanApproveLoan")]`. If there is no identity, it issues a **challenge** (401 or a login redirect). If there is an identity without permission, it issues a **forbid** (403).

```csharp
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer();   // configured in Q78

builder.Services.AddAuthorization(o =>
    o.AddPolicy("CanApproveLoan", p => p.RequireClaim("permission", "loan.approve")));

var app = builder.Build();
app.UseRouting();
app.UseAuthentication();   // who are you?
app.UseAuthorization();    // may you do this?

app.MapPost("/loans/{id:int}/approve", (int id) => Results.Ok())
   .RequireAuthorization("CanApproveLoan");
```

**Pitfalls**
- Swapping the order of `UseAuthentication` and `UseAuthorization` (Q69). Authorization then sees an anonymous user and rejects everyone.
- Returning 404 versus 403 is a choice. For loans belonging to another branch, many banks return 404 so the API does not confirm the record exists.
- Hiding a button in the UI is not authorization. The server must check every request.
- An "authorized" endpoint that loads `/loans/{id}` without checking ownership is an **IDOR** vulnerability. Resource-level checks are covered in Q80.

**Legacy note:** In MVC 5, authentication was Forms Authentication or OWIN cookie middleware (`Microsoft.Owin.Security`), and `[Authorize]` returned 401, which Forms Auth turned into a 302 to the login page. ASP.NET Core separates these clearly through schemes, challenge, and forbid.

**Interview tip:** Give the 401 vs 403 distinction with a concrete example: a logged-in branch officer trying to approve a loan above their limit gets 403.


### 78. Explain JWT authentication.
A JSON Web Token is a signed token containing claims such as subject, issuer, audience, and expiry. The client sends it, commonly in the Authorization Bearer header. The API validates the signature, issuer, audience, and lifetime before accepting the identity. A signed JWT is not necessarily encrypted, so do not put secrets or sensitive personal data in its payload.

A JWT has three Base64Url parts separated by dots: **header** (algorithm, key id `kid`), **payload** (claims such as `sub`, `iss`, `aud`, `exp`, `branch_id`), and **signature**. Anyone can decode the payload; only the signature proves it was not changed.

The flow: the user signs in at an identity provider (Entra ID, Keycloak, Duende IdentityServer, or your own token endpoint), receives a short-lived **access token**, and sends `Authorization: Bearer <token>` on each call. The API never calls the issuer per request. It validates locally using the issuer's public keys, which is why JWT is **stateless** and scales well.

- **Symmetric (HS256)**: one shared secret signs and verifies. Fine for a single system, risky when many services must hold the secret.
- **Asymmetric (RS256/ES256)**: the issuer signs with a private key; APIs verify with the public key from the JWKS endpoint. Preferred for multiple services.

```csharp
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.Authority = "https://login.examplebank.com/";   // downloads metadata + signing keys
        o.Audience = "loan-api";
        o.MapInboundClaims = false;                         // keep "sub", "role" as issued
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ClockSkew = TimeSpan.FromSeconds(30),           // default is 5 minutes
            RoleClaimType = "role",
            NameClaimType = "sub"
        };
    });
```

**Pitfalls**
- A JWT **cannot be revoked** before `exp` without extra state. Keep access tokens short (5–15 minutes) and use refresh tokens (Q79) or a deny-list for emergencies.
- Disabling validation flags "to make it work" in development and shipping that code.
- Storing tokens in `localStorage` exposes them to any XSS. For browser apps, a backend-for-frontend with HttpOnly cookies is safer.
- Putting account numbers, balances, or citizenship IDs in claims. The payload is readable by anyone who holds the token.
- Huge tokens with hundreds of permission claims inflate every request header.

**Production considerations:** Rotate signing keys through the JWKS endpoint and let `kid` select the right key. Log token validation failures without logging the token itself.

**Interview tip:** Contrast JWT with API keys (Part 5, Q171) and mention rotation and revocation (Part 8, Q283).


### 79. What are refresh tokens, and how should they be stored?
A refresh token is a longer-lived credential used to obtain a new short-lived access token without asking the user to authenticate again. Store it securely, preferably hashed server-side when using opaque tokens, rotate it on use, detect reuse, and support revocation. For browser clients, use secure HttpOnly cookies where appropriate and protect cookie-based flows against CSRF. Never expose refresh tokens in URLs or logs.

Short access tokens limit damage if one leaks, but users should not log in every 10 minutes. The refresh token bridges that gap. Because it lives longer, it is the more valuable target, so the server treats it like a password: random, stored only as a hash, bound to a user and device, and revocable.

**Refresh token rotation** means every use returns a new refresh token and invalidates the old one. If an old token is presented again, that is **reuse detection**: someone copied it. The safe reaction is to revoke the whole token family and force a new login.

```csharp
public sealed class RefreshToken
{
    public long Id { get; set; }
    public int CustomerId { get; set; }
    public byte[] TokenHash { get; set; } = [];   // SHA-256 of the raw token, never the raw value
    public Guid FamilyId { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
    public DateTime? RevokedAtUtc { get; set; }
}

public async Task<TokenPair> RefreshAsync(string rawToken, CancellationToken ct)
{
    var hash = SHA256.HashData(Convert.FromBase64String(rawToken));
    var stored = await db.RefreshTokens.SingleOrDefaultAsync(t => t.TokenHash == hash, ct)
                 ?? throw new SecurityTokenException("Unknown token");

    if (stored.RevokedAtUtc is not null)          // reuse of a rotated token
    {
        await db.RefreshTokens.Where(t => t.FamilyId == stored.FamilyId)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAtUtc, DateTime.UtcNow), ct);
        throw new SecurityTokenException("Token reuse detected");
    }
    if (stored.ExpiresAtUtc <= DateTime.UtcNow) throw new SecurityTokenException("Expired");

    stored.RevokedAtUtc = DateTime.UtcNow;
    var newRaw = Convert.ToBase64String(RandomNumberGenerator.GetBytes(64));
    db.RefreshTokens.Add(new RefreshToken
    {
        CustomerId = stored.CustomerId, FamilyId = stored.FamilyId,
        TokenHash = SHA256.HashData(Convert.FromBase64String(newRaw)),
        ExpiresAtUtc = DateTime.UtcNow.AddDays(7)
    });
    await db.SaveChangesAsync(ct);
    return new TokenPair(tokenIssuer.CreateAccessToken(stored.CustomerId), newRaw);
}
```

**Where the client stores it**
- **Browser**: an `HttpOnly`, `Secure`, `SameSite=Strict` cookie scoped to the refresh path (for example `/auth/refresh`). JavaScript cannot read it, so XSS cannot steal it directly. Because cookies are sent automatically, add CSRF protection (Q64).
- **SPA**: prefer a **backend-for-frontend** that keeps tokens server-side.
- **Mobile**: iOS Keychain or Android Keystore, never plain preferences.

**Pitfalls**
- Two parallel requests refreshing at once can trip reuse detection. Allow a short grace window or serialize refresh on the client.
- Not revoking tokens on password change, logout, or account lock.

See Part 8, Q283 for rotation and revocation in depth.


### 80. How would you implement role-based and policy-based authorization?
Role-based authorization grants access based on roles such as BranchOfficer or CreditAdmin. Policy-based authorization defines rules using roles, claims, or custom requirements and handlers, such as requiring a user to have permission `loan.approve` and belong to the loan's branch. Policies are more expressive and maintainable for complex enterprise permissions. Always enforce authorization on the server and at the resource level.

**Role-based** checks are simple. `[Authorize(Roles = "CreditAdmin,BranchManager")]` means either role (OR). Stacking two `[Authorize]` attributes means both (AND). Roles break down when rules depend on data: approval limits, branch ownership, or maker-checker rules. Adding roles like `BranchManagerKathmanduAbove5Lakh` is a sign of **role explosion**.

**Policy-based** authorization names a rule once and applies it everywhere. A policy is a set of **requirements**; each requirement is checked by an **authorization handler**. For rules that need the actual record, use **resource-based authorization** with `IAuthorizationService`.

```csharp
public sealed record SameBranchRequirement : IAuthorizationRequirement;

public sealed class SameBranchHandler : AuthorizationHandler<SameBranchRequirement, LoanEntry>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context, SameBranchRequirement req, LoanEntry loan)
    {
        var branch = context.User.FindFirstValue("branch_id");
        if (branch == loan.BranchId.ToString() || context.User.IsInRole("CreditAdmin"))
            context.Succeed(req);
        return Task.CompletedTask;
    }
}

builder.Services.AddSingleton<IAuthorizationHandler, SameBranchHandler>();
builder.Services.AddAuthorizationBuilder()                     // .NET 7+
    .AddPolicy("CanApproveLoan", p => p
        .RequireAuthenticatedUser()
        .RequireClaim("permission", "loan.approve"))
    .AddPolicy("SameBranch", p => p.AddRequirements(new SameBranchRequirement()));

// Endpoint: static policy first, then the resource check
app.MapPost("/loans/{id:int}/approve", async (int id, ClaimsPrincipal user,
        IAuthorizationService auth, LoanDbContext db) =>
{
    var loan = await db.LoanEntries.FindAsync(id);
    if (loan is null) return Results.NotFound();

    var result = await auth.AuthorizeAsync(user, loan, "SameBranch");
    if (!result.Succeeded) return Results.Forbid();

    // maker-checker: the creator cannot approve their own loan
    if (loan.CreatedBy == user.FindFirstValue("sub")) return Results.Forbid();
    loan.Approve();
    await db.SaveChangesAsync();
    return Results.NoContent();
}).RequireAuthorization("CanApproveLoan");
```

A policy succeeds only if every requirement has at least one handler that calls `Succeed` and no handler calls `Fail`. This model keeps **permission claims** such as `loan.approve` separate from roles, so the business can change who holds which permission without code changes.

**Pitfalls**
- Checking only the endpoint policy and forgetting the resource check: any officer could approve any branch's loan by changing the ID.
- Permissions embedded in a JWT stay stale until it expires. For sensitive changes, keep tokens short or load permissions server-side.
- Registering handlers with the wrong lifetime. Handlers that use `DbContext` must be scoped.

**Interview tip:** Start with roles, then show why a bank needs policies and resource checks: branch scope, approval limits, and maker-checker.


### 81. What are Minimal APIs?
Minimal APIs provide a concise way to define HTTP endpoints in ASP.NET Core without requiring controller classes. They support routing, DI, filters, validation patterns, and OpenAPI integration. They work well for small services and focused endpoints; controllers may be preferable when an application benefits from conventions, filters, and larger endpoint organization.

Minimal APIs arrived in .NET 6 and matured quickly. An endpoint is a route plus a delegate. Parameters are bound from the route, query, body, headers, or DI by convention. They run on the same routing, middleware, authentication, and authorization as controllers; they skip the MVC action pipeline, so there is less overhead per request.

Key features by version:
- **`MapGroup`** (.NET 7+) groups routes with a shared prefix, auth, and filters.
- **Endpoint filters** (.NET 7+) are the Minimal API version of action filters.
- **`TypedResults`** (.NET 7+) gives typed return values, so OpenAPI metadata is inferred.
- **`[AsParameters]`** (.NET 7+) binds a parameter object.
- **Native AOT** support with the request delegate source generator (.NET 8+).
- Built-in OpenAPI document generation with `Microsoft.AspNetCore.OpenApi` (.NET 9+); built-in DataAnnotations validation with `AddValidation()` (.NET 10+). On .NET 8/9, validate with an endpoint filter or FluentValidation.

```csharp
var loans = app.MapGroup("/api/loans")
    .RequireAuthorization()
    .WithTags("Loans");

loans.MapGet("/{id:int}", async Task<Results<Ok<LoanDto>, NotFound>> (
        int id, ILoanQueries queries, CancellationToken ct) =>
    await queries.GetAsync(id, ct) is { } loan
        ? TypedResults.Ok(loan)
        : TypedResults.NotFound());

loans.MapPost("/", async (CreateLoanRequest req, ILoanService service, CancellationToken ct) =>
    {
        var id = await service.CreateAsync(req, ct);
        return TypedResults.Created($"/api/loans/{id}", new { id });
    })
    .AddEndpointFilter<ValidationFilter<CreateLoanRequest>>();
```

| Aspect | Minimal APIs | Controllers |
|---|---|---|
| Ceremony | Low; delegates and groups | Classes, attributes, conventions |
| Filters | Endpoint filters | Action, result, exception, resource filters |
| Model validation | Manual or .NET 10+ built-in | Automatic with `[ApiController]` |
| Organization | Extension methods per feature | One controller per resource |
| Views / Razor | Not supported | MVC views supported |

**Pitfalls**
- Putting everything in `Program.cs`. Organize with one `MapLoanEndpoints(this IEndpointRouteBuilder)` extension per feature.
- Writing business logic inside lambdas. Keep endpoints thin and call services, exactly as with controllers.
- Assuming `[ApiController]` behaviors (automatic 400 on invalid model) exist here. They do not.

**Interview tip:** Say that choice depends on team and codebase, not performance alone. Mixing both in one app is fully supported.


### 82. What are Hosted Services and `BackgroundService`?
Hosted services run background tasks within the ASP.NET Core host lifecycle. `BackgroundService` is a base class for implementing a long-running asynchronous worker through `ExecuteAsync`. Use a scoped service scope for per-job dependencies such as DbContext. For critical work that must survive application restarts, use a durable queue or persisted job system rather than relying only on in-memory work.

`IHostedService` has two methods: `StartAsync`, called when the host starts, and `StopAsync`, called on graceful shutdown. `BackgroundService` implements both and gives you one method, `ExecuteAsync(CancellationToken stoppingToken)`. The token is cancelled when the host stops, so the loop can finish the current item and exit cleanly. .NET 8 adds `IHostedLifecycleService` for hooks such as `StartingAsync` and `StoppedAsync`.

Hosted services are registered as **singletons**. A `DbContext` is scoped, so injecting it directly is the captive-dependency problem from Q72. Inject `IServiceScopeFactory` and create a scope per run instead.

```csharp
public sealed class OverduePenaltyWorker(
    IServiceScopeFactory scopeFactory,
    ILogger<OverduePenaltyWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));   // .NET 6+
        do
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var service = scope.ServiceProvider.GetRequiredService<IPenaltyService>();
                int count = await service.ApplyOverduePenaltiesAsync(DateOnly.FromDateTime(DateTime.UtcNow), stoppingToken);
                logger.LogInformation("Applied penalties to {InstallmentCount} installments", count);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Overdue penalty run failed");   // keep the worker alive
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}

builder.Services.AddHostedService<OverduePenaltyWorker>();
```

Since .NET 6, an unhandled exception in `ExecuteAsync` **stops the host** by default (`BackgroundServiceExceptionBehavior.StopHost`). That is why the loop catches and logs per iteration. The `PeriodicTimer` waits asynchronously without overlapping runs, unlike `System.Threading.Timer`.

**Pitfalls**
- **Multiple instances**: with three pods, the worker runs three times. Penalties must be idempotent (Part 5, Q167), or use a distributed lock or a scheduler with clustering.
- Long synchronous work before the first `await` in `ExecuteAsync` blocks application startup.
- In-memory queues (`Channel<T>`) lose items on restart or crash. Use a durable queue or the Outbox pattern (Part 5, Q189) for payments and notifications.
- IIS may recycle or idle-shut down the app pool, stopping the worker. Configure "AlwaysRunning" or host jobs in a separate Worker Service.

**Trade-offs:** `BackgroundService` is ideal for light, app-local work. For schedules, retries, dashboards, and persistence, use **Hangfire** or **Quartz.NET**. See Part 6, Q226 for periodic loan calculations.

**Legacy note:** MVC 5 had `HostingEnvironment.QueueBackgroundWorkItem` (.NET 4.5.2+), which only delayed app-domain shutdown briefly. Real jobs needed Windows Services or Hangfire.


### 83. How would you implement centralized logging in ASP.NET Core?
Use the built-in logging abstractions with structured logging providers. Include correlation IDs, request context, service name, and relevant business identifiers while excluding credentials, tokens, and sensitive financial/customer data. Centralize logs in an appropriate platform and configure severity levels, retention, access controls, and alerting. Log exceptions with context rather than only logging message strings.

Application code depends only on `ILogger<T>` from `Microsoft.Extensions.Logging`. The provider decides where logs go: console, **Serilog** sinks (Seq, Elasticsearch), **OpenTelemetry** exporters (Application Insights, Grafana Loki), or Datadog. Changing platforms does not touch business code.

**Structured logging** means the message template keeps named properties: `"Loan {LoanEntryId} approved for {AmountNpr}"` stores `LoanEntryId` as a searchable field. String interpolation (`$"Loan {id}"`) flattens it into text and allocates even when the level is disabled. For correlation, ASP.NET Core creates an `Activity` per request with a W3C **trace ID**, which flows across `HttpClient` calls through the `traceparent` header.

```csharp
builder.Host.UseSerilog((ctx, services, cfg) => cfg
    .ReadFrom.Configuration(ctx.Configuration)
    .Enrich.FromLogContext()
    .Enrich.WithProperty("Service", "loan-api")
    .WriteTo.Console(new RenderedCompactJsonFormatter()));   // stdout JSON, shipped by the platform

app.UseSerilogRequestLogging();   // one summary line per request instead of many

public sealed partial class LoanApprovalService(ILogger<LoanApprovalService> logger)
{
    public async Task ApproveAsync(LoanEntry loan, string approverId, CancellationToken ct)
    {
        using var _ = logger.BeginScope(new Dictionary<string, object>
        {
            ["LoanEntryId"] = loan.Id, ["BranchId"] = loan.BranchId
        });
        // ... approval logic
        LogApproved(loan.Id, loan.AmountNpr, approverId);
    }

    [LoggerMessage(Level = LogLevel.Information,
        Message = "Loan {LoanEntryId} approved for NPR {AmountNpr} by {ApproverId}")]
    private partial void LogApproved(int loanEntryId, decimal amountNpr, string approverId);  // .NET 6+ source generator
}
```

**What to log and what not to**
- Log: trace ID, user ID (not name), branch, loan ID, operation, duration, outcome, exception with stack trace.
- Never log: passwords, tokens, full card or account numbers, citizenship IDs, raw request bodies. .NET 8 offers `Microsoft.Extensions.Compliance.Redaction` for classified data.

**Production considerations**
- Set levels per category in configuration: `Microsoft.AspNetCore` at `Warning`, your namespaces at `Information`.
- Alert on error rate and specific events, not on every log line.
- Restrict log access and set retention to match regulatory rules. Logs are not the audit trail; audit records belong in the database (Part 8, Q285).

**Pitfalls**
- Logging the same exception at every layer, producing five copies. Log once at the boundary (Part 7, Q260).
- Writing logs to local files inside containers. They disappear with the pod.

See Part 5, Q180 and Part 8, Q284 for request logging and data protection in logs.


### 84. How would you migrate an ASP.NET MVC 5 application to ASP.NET Core?
Start with an inventory of projects, framework dependencies, authentication, DI, EF version, session, filters, bundles, and third-party libraries. Identify incompatible APIs and choose a migration strategy—often incremental migration with separate Core endpoints/services or a strangler approach. Move business logic into reusable service/domain layers, replace System.Web-specific features, configure middleware and DI, migrate authentication and data access carefully, and add automated regression tests. Migrate one bounded area at a time, validate performance/security, and deploy behind controlled routing. Do not assume EDMX, legacy libraries, or MVC 5 filters will work unchanged.

A big-bang rewrite of a loan system is high risk: months without releases and a parallel codebase that drifts. Microsoft's recommended path is **incremental migration** with the **strangler fig** pattern. A new ASP.NET Core app sits in front and uses **YARP** to forward any route it does not handle yet to the old MVC 5 app. Routes move one at a time; the legacy app shrinks until it can be retired.

```csharp
// New ASP.NET Core front app (Program.cs)
builder.Services.AddHttpForwarder();
var app = builder.Build();

app.MapControllers();   // already-migrated areas, e.g. /loans, /collateral

// Everything else goes to the legacy MVC 5 site
app.MapForwarder("/{**catch-all}", app.Configuration["LegacyAppUrl"]!)
   .Add(static b => ((RouteEndpointBuilder)b).Order = int.MaxValue);
```

**Typical mapping**

| MVC 5 / .NET Framework | ASP.NET Core |
|---|---|
| `Global.asax`, `HttpModule`, `HttpHandler` | `Program.cs`, middleware |
| `HttpContext.Current` | Injected `HttpContext` or `IHttpContextAccessor` |
| `web.config` app settings | `appsettings.json`, options (Q74, Q75) |
| Castle Windsor / Unity | Built-in DI, or keep Windsor via its adapter (Q61) |
| Separate MVC and Web API 2 controllers | One unified `ControllerBase` model |
| Forms Auth / OWIN cookies | Cookie auth or OIDC; share cookies during migration |
| `System.Web.Optimization` bundling | Build-time tooling (Vite, WebOptimizer) |
| EF6 with EDMX | EF6 code-based runs on modern .NET; EDMX needs conversion; or move to EF Core |
| WCF services | CoreWCF, gRPC, or REST |

**Steps**
1. Inventory dependencies with the .NET Upgrade Assistant or a portability analysis; find `System.Web` usage.
2. Move domain and service code into **.NET Standard 2.0** or multi-targeted libraries so both apps share it.
3. Add characterization tests around critical flows: EMI calculation, repayment posting, approvals.
4. Stand up the Core app with YARP, shared authentication, and the same database.
5. Migrate one bounded area at a time, compare behavior and performance, then cut over.

`System.Web` adapters (`Microsoft.AspNetCore.SystemWebAdapters`) let shared code keep calling `HttpContext.Current`-style APIs and can share **session** and authentication between the two apps during the transition. Remove them once migration is complete.

**Pitfalls**
- Session in ASP.NET Core is opt-in, async, and stores bytes, not objects. Code that puts DataTables in session will break.
- Behavior differences: JSON serializer (Newtonsoft vs `System.Text.Json` casing and dates), model binding, and route matching.
- Synchronous I/O is disallowed by default in Kestrel.

**Senior answer:** "Test first, share the domain, route with YARP, migrate by business area, and keep both apps deployable until the last route moves." Mention schema changes and rollbacks (Part 8, Q295; Part 7, Q265).


---

## Interview delivery tips
- Relate MVC 5 answers to the legacy applications you have maintained, and distinguish them clearly from ASP.NET Core.
- Explain the reason behind middleware order, DI lifetimes, and transaction boundaries rather than merely listing definitions.
- For security questions, mention both client-side usability and mandatory server-side enforcement.
- Use concrete examples you can explain confidently; do not overstate production experience with technologies you have only studied.
