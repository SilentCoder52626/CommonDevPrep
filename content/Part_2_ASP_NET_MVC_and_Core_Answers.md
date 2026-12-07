# Part 2 – ASP.NET MVC and ASP.NET Core
## Senior .NET Developer Interview Answers

Answers follow questions 49–84 in the original interview preparation guide. Examples distinguish legacy ASP.NET MVC 5 / .NET Framework applications from modern ASP.NET Core.

## 4. ASP.NET MVC architecture

### 49. Explain the complete ASP.NET MVC request lifecycle.
A request reaches IIS and the ASP.NET runtime, then MVC routing selects a controller and action. MVC creates the controller, binds and validates request values, runs authorization/action/result filters, executes the action, and renders the selected result (such as a view or JSON). The response passes back through the hosting pipeline to the client. Exact stages vary between MVC 5 and ASP.NET Core.

### 50. What happens when a user accesses a URL in an MVC application?
The web server receives the HTTP request. Routing matches the URL and HTTP method to a route, controller, and action. Model binding populates action parameters, filters run, and the action executes application logic. The action returns a result; MVC renders a view or serializes a response and sends it to the client. Authentication, authorization, validation, and exception handling should be applied at the appropriate stages.

### 51. What is the responsibility of Controller, Model, and View?
The Controller handles the request, coordinates application logic, and selects the response. The Model represents application data and/or business concepts; in larger systems, business rules should live in domain/services rather than being embedded in controllers. The View presents data to the user. Keep controllers thin and avoid putting database and complex business logic directly in views or controller actions.

### 52. What is the difference between `ViewData`, `ViewBag`, and `TempData`?
`ViewData` is a dictionary used to pass data from a controller to a view for the current request. `ViewBag` is a dynamic wrapper over ViewData. `TempData` is intended to retain data for the next request, commonly across a redirect; by default it is often backed by session state in MVC 5 and uses a provider in ASP.NET Core. Prefer strongly typed view models for normal page data.

### 53. What are action filters, authorization filters, and exception filters?
Authorization filters decide whether a request is authorized to execute an action. Action filters run before and/or after action execution and are useful for cross-cutting concerns. Exception filters handle unhandled exceptions within the MVC action pipeline. In ASP.NET Core, filters are part of MVC while middleware is generally better for application-wide concerns such as centralized exception handling, logging, and security headers.

### 54. What is model binding?
Model binding maps values from the HTTP request—route values, query strings, form fields, and sometimes request bodies—into action parameters or model properties. It handles type conversion and reports binding errors through model state. Use dedicated request/view models rather than binding database entities directly, especially for sensitive or over-postable fields.

### 55. How does model validation work?
Validation checks model properties using attributes such as `[Required]`, `[StringLength]`, and custom validation rules. MVC populates ModelState with binding and validation errors. The action should check `ModelState.IsValid` and return useful validation feedback. Client-side validation improves usability, but server-side validation is mandatory because clients can bypass browser checks.

### 56. What is the difference between `ActionResult`, `JsonResult`, and `ViewResult`?
`ActionResult` is the general MVC result abstraction. `ViewResult` renders a view, while `JsonResult` returns JSON data. In MVC 5, actions commonly return `ActionResult` and concrete result types. In ASP.NET Core, `IActionResult` and `ActionResult<T>` are common abstractions. Choose the result that accurately represents the response contract.

### 57. What is the difference between partial views and layouts?
A layout defines the shared page structure, such as header, navigation, footer, and script/style references. A partial view renders a reusable portion of a page, such as a customer summary or collateral section. Partials help reuse UI but should not become a substitute for clear component boundaries or independent API endpoints.

### 58. What is the purpose of Areas in MVC?
Areas divide a large MVC application into functional sections, each with its own controllers, views, and routes. For example, an application might have Credit, Administration, and Reports areas. Areas improve organization and route separation, but they do not automatically create separate security or deployment boundaries.

### 59. How does dependency injection work?
Dependency injection supplies a class's dependencies from outside rather than having the class construct them. A controller can request an interface such as `ILoanService` through its constructor; the DI container resolves the registered implementation. This improves testability and reduces coupling. Register dependencies with appropriate lifetimes and avoid service-locator patterns.

### 60. What is the difference between constructor injection and property injection?
Constructor injection provides required dependencies when the object is created, making them explicit and ensuring the object cannot be created without them. Property injection sets dependencies after construction and is useful mainly for optional dependencies or legacy frameworks. Prefer constructor injection for required services because it makes dependencies visible and easier to test.

### 61. Explain Castle Windsor and how you would register services and repositories.
Castle Windsor is an IoC/DI container commonly used in legacy .NET applications. Register service and repository implementations against their interfaces, configure appropriate lifestyles, and integrate the container with MVC controller creation. For example, register `ILoanService` to `LoanService` and `ILoanRepository` to `LoanRepository`. Ensure the container releases/disposes components correctly and that scoped database contexts are not accidentally shared across requests.

### 62. How would you manage database transactions across multiple service methods?
Define the business operation's transaction boundary at the application/service layer. If multiple repository operations must succeed or fail together, execute them using the same DbContext/connection and transaction, then commit once. Avoid each repository independently committing changes when the overall use case needs atomicity. For work spanning separate databases or services, a local SQL transaction is insufficient; use an integration workflow such as an outbox/saga with compensating actions where appropriate.

### 63. What is the difference between session state and cookies?
Cookies are stored by the browser and sent with matching requests; they have size limits and security attributes such as HttpOnly, Secure, and SameSite. Session state stores server-side per-user data and typically uses a session identifier cookie to locate it. Session is not a reliable store for durable business data and can complicate scaling; use a database or distributed cache for durable/shared state.

### 64. How do you protect an MVC application against CSRF attacks?
Use anti-forgery tokens for state-changing requests. In MVC 5, apply `[ValidateAntiForgeryToken]` and render `@Html.AntiForgeryToken()` in forms. In ASP.NET Core, use the antiforgery services and validation filters or the form tag helper. Also use appropriate SameSite cookie settings, avoid state changes through GET requests, and validate authorization independently—CSRF protection does not replace authorization.

### 65. How would you implement centralized exception handling?
Log exceptions centrally with a correlation/request ID and return a safe, consistent error response without exposing stack traces or sensitive details. In MVC 5, use application-level error handling and exception filters where appropriate. In ASP.NET Core, use exception-handling middleware (`UseExceptionHandler`) and structured logging. Handle expected business errors separately from unexpected system failures.

### 66. How do you prevent duplicate form submissions?
Disable the submit button after the first submission for user experience, but do not rely on the browser alone. Use a server-side idempotency key or unique request token and enforce uniqueness in the database for operations that must not repeat. For financial operations, store the request key and outcome transactionally so retries return the original result rather than processing the payment/debit again.

## 5. ASP.NET Core and modern .NET

### 67. What are the major differences between ASP.NET MVC 5 and ASP.NET Core MVC?
ASP.NET MVC 5 runs on the .NET Framework and is tightly integrated with System.Web and IIS. ASP.NET Core is a redesigned, modular, cross-platform framework with a middleware pipeline, built-in DI, modern configuration/logging, and Kestrel hosting. ASP.NET Core supports modern deployment models such as containers and can run behind a reverse proxy. Migration is not a simple namespace change; dependencies and hosting assumptions may need redesign.

### 68. Explain the ASP.NET Core middleware pipeline.
Middleware components are registered in order and form a request/response pipeline. Each component can inspect or modify the request, call the next middleware, and then inspect or modify the response on the way back. Typical components include exception handling, HTTPS redirection, static files, routing, authentication, authorization, and endpoint mapping. Order matters because each middleware sees only what earlier components have made available.

### 69. What happens if middleware is registered in the wrong order?
The application may behave incorrectly or expose security issues. For example, authentication must run before authorization so the user identity is available. Exception handling should be early enough to catch downstream failures. Routing must be configured before endpoint execution, and static-file middleware placement determines whether static files pass through later middleware. Follow the framework's recommended order and test the actual pipeline.

### 70. What is the difference between `Use`, `Run`, and `Map`?
`Use` adds middleware that can call the next component. `Run` adds terminal middleware and does not call the next component. `Map` branches the pipeline based on a path match. Use `Use` for cross-cutting processing, `Run` for terminal handling, and `Map` for path-specific branches.

### 71. Explain Transient, Scoped, and Singleton service lifetimes.
Transient creates a new instance each time the service is requested. Scoped creates one instance per scope—typically one per HTTP request in a web app. Singleton creates one instance for the application's lifetime. A DbContext is usually scoped; stateless shared services may be singleton if thread-safe. Choose lifetime based on state, resource ownership, and concurrency.

### 72. Why is injecting a Scoped service into a Singleton service problematic?
A singleton lives longer than a request scope, so it can capture a scoped dependency beyond that dependency's intended lifetime. This can cause disposed-object errors, stale state, or cross-request data leakage. Avoid the lifetime mismatch; create an explicit scope with `IServiceScopeFactory` when a singleton background service needs scoped services, and resolve them within that scope.

### 73. What is Kestrel?
Kestrel is ASP.NET Core's cross-platform web server. It can serve HTTP directly or run behind a reverse proxy such as IIS, Nginx, or Apache. In production, proxy configuration, forwarded headers, TLS termination, request limits, and network exposure should be configured deliberately.

### 74. How does configuration work in ASP.NET Core?
Configuration is assembled from providers such as appsettings JSON files, environment-specific JSON files, environment variables, command-line arguments, and secret stores. Later providers generally override earlier values according to provider precedence. Bind related settings to typed options classes and avoid storing production secrets in source-controlled configuration files.

### 75. What is the Options pattern?
The Options pattern binds configuration sections to strongly typed classes and injects them using `IOptions<T>`, `IOptionsSnapshot<T>`, or `IOptionsMonitor<T>`. `IOptions<T>` provides a stable value; `IOptionsSnapshot<T>` is scoped and can refresh per request; `IOptionsMonitor<T>` supports change notifications and is suitable for singleton consumers. Validate important settings at startup.

### 76. What is the difference between `appsettings.json` and environment variables?
`appsettings.json` is a file-based configuration source, often used for non-secret defaults. Environment variables are supplied by the hosting environment and are useful for deployment-specific overrides and container configuration. Environment variables commonly override JSON values. Keep secrets in a secure secret manager or platform secret store rather than committing them to source control.

### 77. How does authentication differ from authorization?
Authentication establishes who the user is, typically by validating credentials or a token and creating a user identity. Authorization determines what that authenticated identity is allowed to do, based on roles, claims, or policies. A user can be authenticated but still receive 403 Forbidden when they lack permission.

### 78. Explain JWT authentication.
A JSON Web Token is a signed token containing claims such as subject, issuer, audience, and expiry. The client sends it, commonly in the Authorization Bearer header. The API validates the signature, issuer, audience, and lifetime before accepting the identity. A signed JWT is not necessarily encrypted, so do not put secrets or sensitive personal data in its payload.

### 79. What are refresh tokens, and how should they be stored?
A refresh token is a longer-lived credential used to obtain a new short-lived access token without asking the user to authenticate again. Store it securely, preferably hashed server-side when using opaque tokens, rotate it on use, detect reuse, and support revocation. For browser clients, use secure HttpOnly cookies where appropriate and protect cookie-based flows against CSRF. Never expose refresh tokens in URLs or logs.

### 80. How would you implement role-based and policy-based authorization?
Role-based authorization grants access based on roles such as BranchOfficer or CreditAdmin. Policy-based authorization defines rules using roles, claims, or custom requirements and handlers, such as requiring a user to have permission `loan.approve` and belong to the loan's branch. Policies are more expressive and maintainable for complex enterprise permissions. Always enforce authorization on the server and at the resource level.

### 81. What are Minimal APIs?
Minimal APIs provide a concise way to define HTTP endpoints in ASP.NET Core without requiring controller classes. They support routing, DI, filters, validation patterns, and OpenAPI integration. They work well for small services and focused endpoints; controllers may be preferable when an application benefits from conventions, filters, and larger endpoint organization.

### 82. What are Hosted Services and `BackgroundService`?
Hosted services run background tasks within the ASP.NET Core host lifecycle. `BackgroundService` is a base class for implementing a long-running asynchronous worker through `ExecuteAsync`. Use a scoped service scope for per-job dependencies such as DbContext. For critical work that must survive application restarts, use a durable queue or persisted job system rather than relying only on in-memory work.

### 83. How would you implement centralized logging in ASP.NET Core?
Use the built-in logging abstractions with structured logging providers. Include correlation IDs, request context, service name, and relevant business identifiers while excluding credentials, tokens, and sensitive financial/customer data. Centralize logs in an appropriate platform and configure severity levels, retention, access controls, and alerting. Log exceptions with context rather than only logging message strings.

### 84. How would you migrate an ASP.NET MVC 5 application to ASP.NET Core?
Start with an inventory of projects, framework dependencies, authentication, DI, EF version, session, filters, bundles, and third-party libraries. Identify incompatible APIs and choose a migration strategy—often incremental migration with separate Core endpoints/services or a strangler approach. Move business logic into reusable service/domain layers, replace System.Web-specific features, configure middleware and DI, migrate authentication and data access carefully, and add automated regression tests. Migrate one bounded area at a time, validate performance/security, and deploy behind controlled routing. Do not assume EDMX, legacy libraries, or MVC 5 filters will work unchanged.

---

## Interview delivery tips
- Relate MVC 5 answers to the legacy applications you have maintained, and distinguish them clearly from ASP.NET Core.
- Explain the reason behind middleware order, DI lifetimes, and transaction boundaries rather than merely listing definitions.
- For security questions, mention both client-side usability and mandatory server-side enforcement.
- Use concrete examples you can explain confidently; do not overstate production experience with technologies you have only studied.
