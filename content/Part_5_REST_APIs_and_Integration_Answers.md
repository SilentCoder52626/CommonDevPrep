# Part 5 – REST APIs and Integration
## Senior .NET Developer Interview Answers

Answers follow questions 165–194 in the original interview preparation guide. Examples use ASP.NET Core (.NET 8+) Web APIs in a loan management / banking context, with notes where legacy ASP.NET Web API 2 / MVC 5 behaves differently. **RabbitMQ, MassTransit, and message-broker architectures are listed in the guide as preparation areas.** Present them as design knowledge unless you have used them in production.

### Topics covered
- REST principles, HTTP methods, idempotency, and status codes
- API versioning, security, JWT vs API keys, validation, and rate limiting
- Timeouts, retries with exponential backoff, and duplicate-request prevention
- Pagination/filtering/sorting, large file uploads, response design, and safe request logging
- Synchronous vs asynchronous communication, message brokers, RabbitMQ, and MassTransit
- Queues vs topics, consumer failures, dead-letter queues, and idempotent consumers
- Outbox pattern, eventual consistency, partial failures, and sagas
- Integrating independently deployed .NET applications and external banking systems

---

## 11. REST API development

### 165. What makes an API RESTful?

REST (Representational State Transfer, Roy Fielding, 2000) is an **architectural style** defined by a set of constraints. An API is RESTful to the degree that it follows them. Using HTTP and JSON alone does not make an API RESTful.

**The six constraints**
| Constraint | Meaning | Practical implication |
|---|---|---|
| **Client–server** | UI and data storage concerns are separated | React/jQuery front end and API evolve independently |
| **Stateless** | Each request carries all the information needed to process it; no server-side session per client | Auth via a token on every request; any server instance can handle any request (horizontal scaling) |
| **Cacheable** | Responses declare whether they can be cached | `Cache-Control`, `ETag`, `Last-Modified` headers on read endpoints |
| **Uniform interface** | Resources identified by URIs; manipulated through representations; self-descriptive messages; hypermedia (HATEOAS) | Nouns in URLs, standard HTTP methods and status codes, media types |
| **Layered system** | The client cannot tell whether it talks to the server directly or through intermediaries | Gateways, load balancers, CDNs, reverse proxies |
| **Code on demand** (optional) | The server can send executable code | Rarely used in APIs |

**Resource-oriented design in practice**
```
GET    /api/v1/loans?branchId=12&status=active     list (filtered)
GET    /api/v1/loans/4521                          single resource
POST   /api/v1/loans                               create → 201 + Location header
PUT    /api/v1/loans/4521                          full replace
PATCH  /api/v1/loans/4521                          partial update
DELETE /api/v1/loans/4521                          delete (or soft delete)
GET    /api/v1/loans/4521/repayments               sub-resource collection
POST   /api/v1/loans/4521/approval                 state transition modelled as a resource
```

**Common non-RESTful patterns:** verbs in URLs (`/api/GetLoanById?id=5`, `/api/loans/delete/5`), everything via `POST`, always returning `200 OK` with `{ "success": false }` in the body, and server-side session state.

**Richardson Maturity Model** (useful for interviews): Level 0 is a single endpoint (RPC/SOAP style), Level 1 adds resources, Level 2 adds **HTTP verbs + status codes**, and Level 3 adds hypermedia (HATEOAS). Most production "REST" APIs are **Level 2**, which is usually acceptable. Say so honestly rather than claiming full HATEOAS.

**Pragmatic note:** some business operations are not natural CRUD, such as approving, disbursing, or reversing a repayment. Model them as **sub-resources or state-transition resources** (`POST /loans/4521/approval`, `POST /repayments/889/reversal`) rather than forcing them into `PATCH status`. That keeps business rules and auditing explicit.

---

### 166. Explain GET, POST, PUT, PATCH, and DELETE.

| Method | Purpose | Request body | Safe | Idempotent | Typical success response |
|---|---|---|---|---|---|
| **GET** | Retrieve a resource/collection | No | **Yes** | **Yes** | `200 OK` |
| **POST** | Create a resource or trigger a process | Yes | No | **No** | `201 Created` + `Location`, or `202 Accepted` / `200` |
| **PUT** | **Replace** the entire resource at a known URI (or create it at that URI) | Full representation | No | **Yes** | `200 OK` / `204 No Content` (`201` if created) |
| **PATCH** | **Partially** update a resource | Changes only | No | Not necessarily | `200 OK` / `204 No Content` |
| **DELETE** | Remove a resource | Usually no | No | **Yes** | `204 No Content` (or `200`/`202`) |

*Safe* = does not change server state. *Idempotent* = repeating the same request has the same effect on server state as sending it once (Q167).

```csharp
[ApiController]
[Route("api/v1/loans")]
public sealed class LoansController(ILoanService loans) : ControllerBase
{
    [HttpGet("{id:int}")]
    public async Task<ActionResult<LoanDto>> Get(int id, CancellationToken ct) =>
        await loans.GetAsync(id, ct) is { } dto ? Ok(dto) : NotFound();

    [HttpPost]
    public async Task<ActionResult<LoanDto>> Create(CreateLoanRequest req, CancellationToken ct)
    {
        var created = await loans.CreateAsync(req, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);   // 201 + Location: /api/v1/loans/4521
    }

    [HttpPut("{id:int}")]
    public async Task<IActionResult> Replace(int id, UpdateLoanRequest req, CancellationToken ct) =>
        await loans.ReplaceAsync(id, req, ct) ? NoContent() : NotFound();

    [HttpPatch("{id:int}")]
    public async Task<IActionResult> Patch(int id, PatchLoanRequest req, CancellationToken ct) =>   // only non-null fields applied
        await loans.PatchAsync(id, req, ct) ? NoContent() : NotFound();

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct) =>
        await loans.DeleteAsync(id, ct) ? NoContent() : NotFound();
}
```

**PUT vs PATCH detail**
- `PUT` with missing fields means those fields become **empty/default**. That is dangerous if the client sends a partial object, because it silently overwrites data (the same problem as `Entry().State = Modified` in EF, Part 3 Q103).
- `PATCH` formats:
  - **JSON Merge Patch** (RFC 7396, `application/merge-patch+json`): send a partial JSON object.
  - **JSON Patch** (RFC 6902, `application/json-patch+json`): a list of operations (`[{ "op": "replace", "path": "/tenureMonths", "value": 36 }]`). In ASP.NET Core this historically required Newtonsoft.Json; .NET 10 adds a System.Text.Json-based JsonPatch package.
  - A **dedicated partial DTO** with nullable properties is the simplest option, but it cannot distinguish "not sent" from "set to null".
- **Never use `GET` for state changes** (for example `/loans/5/approve` via GET). Crawlers, prefetching, and CSRF can trigger it, and proxies may cache it.

---

### 167. What is idempotency?

An operation is **idempotent** if performing it **once or many times produces the same server state**. The *response* may differ, though. A second `DELETE` may return `404`, but the resource is still deleted, so the state is the same.

**Why it matters:** networks are unreliable. A client times out after sending a request and does not know whether the server processed it. With an idempotent operation, the client can **safely retry**. With a non-idempotent one, a retry can cause **duplicate side effects**, such as a repayment posted twice or a loan disbursed twice.

| Operation | Idempotent? | Reason |
|---|---|---|
| `GET /loans/5` | Yes | No state change |
| `PUT /loans/5 { ...full state... }` | Yes | Same final state every time |
| `DELETE /loans/5` | Yes | Deleted either way |
| `POST /repayments { loanId: 5, amount: 10000 }` | **No** | Each call creates another repayment |
| `PATCH /loans/5 { "status": "Closed" }` | Yes (set semantics) | Same result each time |
| `PATCH /accounts/5 { "op": "increment", "value": 100 }` | **No** | Relative change accumulates |

**Making non-idempotent operations idempotent**
1. **Idempotency key:** the client generates a unique key (GUID) per logical operation and sends it in an `Idempotency-Key` header. The server stores the key together with the result, and duplicates return the stored result (implementation in Q176).
2. **Natural business keys + unique constraints:** for example a unique `(LoanId, ReceiptNo)` or a bank transaction reference.
3. **Set absolute values instead of relative changes:** `SET Status = 'Closed'` rather than `Balance = Balance - x` (where business semantics allow it).
4. **State checks:** "approve" is a no-op (or `409`) if the loan is already approved.

**Interview point:** idempotency is a **server-side guarantee**. Disabling a button in the browser helps the user experience but does not protect against network retries, double-clicks from slow connections, or retrying clients and proxies.

---

### 168. What are the differences between HTTP status codes 200, 201, 204, 400, 401, 403, 404, 409, and 500?

| Code | Name | Meaning | Loan API example |
|---|---|---|---|
| **200** | OK | Success with a response body | `GET /loans/5` returns the loan |
| **201** | Created | A new resource was created; include a `Location` header (and usually the body) | `POST /loans` → `Location: /api/v1/loans/4521` |
| **204** | No Content | Success with no response body | `PUT`/`DELETE` succeeded |
| **400** | Bad Request | The request is malformed or fails validation; the client must fix it | Missing `principalAmount`, invalid date, malformed JSON |
| **401** | Unauthorized | **Not authenticated**: missing, invalid, or expired credentials. Should include a `WWW-Authenticate` header | Expired JWT |
| **403** | Forbidden | **Authenticated but not allowed** | A branch officer tries to approve a loan above their limit, or a loan from another branch |
| **404** | Not Found | The resource does not exist (or is hidden from this user) | `GET /loans/999999` |
| **409** | Conflict | The request conflicts with the current state of the resource | Approving an already-closed loan; `rowversion` concurrency conflict; duplicate loan number |
| **500** | Internal Server Error | Unexpected server failure; not the client's fault | Unhandled exception or database outage (log it, do not leak details) |

**Related codes worth mentioning:** `202 Accepted` (asynchronous processing started, such as a report generation job), `412 Precondition Failed` (`If-Match` ETag mismatch), `415 Unsupported Media Type`, `422 Unprocessable Entity` (semantically invalid; some APIs use it for business-rule violations), `429 Too Many Requests` (rate limited, with `Retry-After`), `502/503/504` (gateway/unavailable/timeout from upstream dependencies).

**Guidelines**
- `4xx` = client should change the request. `5xx` = server problem, and the request may succeed if retried later. Retry logic should depend on this: **retry 5xx/408/429, never retry 400/401/403/404 unchanged.**
- **401 vs 403** is the most common interview trap: *who are you?* (401) vs *you can't do this* (403).
- **Security consideration:** returning `404` instead of `403` for resources from another branch or customer avoids revealing that the resource exists (prevents enumeration).
- Use **ProblemDetails** (RFC 9457, which supersedes RFC 7807) bodies for errors (Q179).

```csharp
return loan.Status switch
{
    LoanStatus.Closed => Conflict(new ProblemDetails { Title = "Loan already closed", Status = 409 }),
    _ when !user.CanApprove(loan.Amount) => Forbid(),
    _ => NoContent()
};
```

---

### 169. How do you implement API versioning?

Versioning lets an API evolve **without breaking existing clients** (mobile apps, partner banks, internal systems that cannot all upgrade at once).

**Strategies**
| Strategy | Example | Pros | Cons |
|---|---|---|---|
| **URL path** | `/api/v1/loans` | Visible, easy to test, cache-friendly, most common | Version is part of the resource URI (REST purists object) |
| **Query string** | `/api/loans?api-version=1.0` | Easy to add | Easy to forget; mixes with filters |
| **Header** | `X-Api-Version: 1.0` | Clean URLs | Not visible in browser; harder to test manually |
| **Media type** | `Accept: application/vnd.bank.loan.v1+json` | Most "RESTful" | Complex for clients and tooling |

**ASP.NET Core implementation** with the `Asp.Versioning.Mvc` package (successor of `Microsoft.AspNetCore.Mvc.Versioning`):

```csharp
builder.Services.AddApiVersioning(o =>
{
    o.DefaultApiVersion = new ApiVersion(1, 0);
    o.AssumeDefaultVersionWhenUnspecified = true;
    o.ReportApiVersions = true;     // adds api-supported-versions / api-deprecated-versions response headers
    o.ApiVersionReader = ApiVersionReader.Combine(
        new UrlSegmentApiVersionReader(),
        new HeaderApiVersionReader("X-Api-Version"));
})
.AddMvc()
.AddApiExplorer(o => { o.GroupNameFormat = "'v'VVV"; o.SubstituteApiVersionInUrl = true; });   // one Swagger doc per version

[ApiController]
[ApiVersion("1.0", Deprecated = true)]
[ApiVersion("2.0")]
[Route("api/v{version:apiVersion}/loans")]
public sealed class LoansController : ControllerBase
{
    [HttpGet("{id:int}"), MapToApiVersion("1.0")]
    public LoanDtoV1 GetV1(int id) => /* ... */;

    [HttpGet("{id:int}"), MapToApiVersion("2.0")]
    public LoanDtoV2 GetV2(int id) => /* ... */;     // e.g. amounts as { amount, currency } objects
}
```

**Versioning policy (more important than the mechanism)**
- **Avoid breaking changes** whenever possible. Adding optional fields or new endpoints is **non-breaking** and needs no new version. Clients must ignore unknown fields.
- **Breaking changes** need a new major version: removing or renaming fields, changing types or meanings, new required fields, changed validation, or changed status codes.
- Support at least N-1, publish a **deprecation and sunset timeline** (the `Sunset` and `Deprecation` HTTP headers), and track which clients still call old versions using logs and metrics.
- Keep versions as **thin adapters** (different DTOs and mappings) over the same application layer, rather than duplicating business logic.

**Legacy note:** ASP.NET Web API 2 used `Microsoft.AspNet.WebApi.Versioning` with similar attributes. Many legacy MVC systems had no versioning, which is why changes to their JSON endpoints broke jQuery pages and mobile apps.

---

### 170. How do you secure an API?

Use **defence in depth**: several independent layers.

**1. Transport**
- **HTTPS only** (TLS 1.2+), HSTS (`app.UseHsts()`), and redirecting or rejecting HTTP. For partner and bank integrations, consider **mutual TLS (mTLS)**.

**2. Authentication: who is calling**
- Users: **OAuth 2.0 / OpenID Connect** via an identity provider (Microsoft Entra ID, Duende IdentityServer, Keycloak) issuing **JWT access tokens**. Validate the signature, issuer, audience, and lifetime.
- Services: OAuth 2.0 **client credentials** flow, mTLS, or API keys for simple cases (Q171).

```csharp
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.Authority = "https://login.bank.example/";      // discovery provides signing keys
        o.Audience = "loan-api";
        o.TokenValidationParameters = new() { ValidateIssuer = true, ValidateAudience = true, ValidateLifetime = true, ClockSkew = TimeSpan.FromMinutes(1) };
    });
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("CanApproveLoans", p => p.RequireClaim("permission", "loan.approve"));
```

**3. Authorization: what they can do**
- **Deny by default.** Apply a fallback policy that requires authenticated users, then opt out explicitly with `[AllowAnonymous]`.
- Policy-based permissions (Part 2, Q80), and **resource-based authorization**: check that *this* user can access *this* loan (branch ownership, approval limit). **Broken Object Level Authorization (BOLA/IDOR)** is the #1 risk in the OWASP API Security Top 10. Changing `/loans/4521` to `/loans/4522` must not expose another customer's loan.

**4. Input handling**
- Validate all input (Q172). Use **parameterized queries / EF** (SQL injection). Limit request size.
- **Prevent mass assignment** with dedicated request DTOs. Never bind directly to EF entities, because a client could set `IsApproved = true`.

**5. Output and data protection**
- Return only the necessary fields (DTOs). Mask sensitive data (account numbers, national IDs). Do not leak stack traces, using ProblemDetails with a `traceId`.
- Use encryption at rest for sensitive columns where required (Always Encrypted / TDE).

**6. Abuse protection:** rate limiting (Q173), request size limits, timeouts, and a WAF/API gateway at the edge.

**7. Configuration and secrets:** no secrets in source control. Use Azure Key Vault or another secret manager. Restrict CORS to known origins (never `AllowAnyOrigin` together with credentials). Set security headers.

**8. Monitoring and audit:** log authentication failures, authorization denials, and sensitive operations with user, IP, and correlation ID. Alert on anomalies. Keep **audit trails** for financial changes.

**9. Process:** dependency scanning (`dotnet list package --vulnerable`), static analysis (SAST), penetration testing, and threat modelling for new endpoints.

---

### 171. What is the difference between JWT and API key authentication?

| Aspect | API key | JWT (bearer token) |
|---|---|---|
| What it is | A long random **opaque secret string** identifying a client application | A **signed, self-contained token** with claims (subject, roles, permissions, expiry, issuer, audience) |
| Identifies | Usually an **application/partner**, not a user | A **user** (or a service, with client credentials) plus its permissions |
| Validation | Server looks the key up (hashed) in a store | Server verifies the **signature** and claims locally; no database lookup needed |
| Expiry | Usually long-lived until rotated | Short-lived (e.g. 5–60 minutes), refreshed via refresh tokens |
| Revocation | Easy: delete/disable the key | Hard before expiry (needs short lifetimes, a deny list, or token introspection) |
| Contains authorization data | No (looked up server-side) | Yes (claims/scopes) |
| Issuance | Generated once by an admin or developer portal | Issued by an identity provider after authentication (OAuth 2.0 / OIDC) |
| Typical use | Server-to-server partner integrations, internal tools, rate-limit identification | User-facing apps (SPA/React, mobile), microservice-to-microservice with OAuth |
| Risk if leaked | Full access until rotated | Access until expiry (short) |

**API key implementation sketch** (store a **hash** of the key, never the plain key):
```csharp
public sealed class ApiKeyEndpointFilter(IApiClientStore clients) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        if (!ctx.HttpContext.Request.Headers.TryGetValue("X-Api-Key", out var key) ||
            await clients.FindByKeyHashAsync(Sha256(key!)) is not { IsActive: true })
            return Results.Unauthorized();
        return await next(ctx);
    }
    private static string Sha256(string v) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(v)));
}
```

**Senior guidance**
- API keys are **not** a substitute for user authentication. Use them only for identifying client applications, ideally combined with **IP allowlisting** or **mTLS** for bank/partner integrations.
- Send keys and tokens **only in headers** over HTTPS, never in query strings, because URLs end up in logs, browser history, and proxies.
- JWTs are signed, **not encrypted** by default. Never put secrets or sensitive PII in claims.
- For service-to-service calls in an enterprise, OAuth 2.0 **client credentials** (JWT) is generally preferred over static API keys: tokens are short-lived, scoped, and centrally managed.
- Support **key rotation**: allow two active keys per client during a rotation window.

---

### 172. How do you implement request validation?

Validate at several levels:
1. **Syntactic/format:** types, required fields, lengths, ranges, formats.
2. **Semantic/business:** cross-field rules, existence of referenced records, state rules (in the application/domain layer).
3. **Database constraints** as the final safety net.

**1. Data annotations + `[ApiController]`.** Invalid models automatically return **400 with `ValidationProblemDetails`**, before the action runs.
```csharp
public sealed record CreateLoanRequest(
    [Required, StringLength(20)] string ProductCode,
    [Range(1, int.MaxValue)] int CustomerId,
    [Range(typeof(decimal), "10000", "50000000")] decimal PrincipalAmount,
    [Range(6, 360)] int TenureMonths);
```

**2. FluentValidation** for richer, testable rules (common in enterprise code):
```csharp
public sealed class CreateLoanRequestValidator : AbstractValidator<CreateLoanRequest>
{
    public CreateLoanRequestValidator(IProductCatalog products)
    {
        RuleFor(x => x.PrincipalAmount).GreaterThan(0).PrecisionScale(18, 2, ignoreTrailingZeros: true);
        RuleFor(x => x.TenureMonths).InclusiveBetween(6, 360);
        RuleFor(x => x).MustAsync(async (r, ct) =>
            await products.IsAmountWithinLimitsAsync(r.ProductCode, r.PrincipalAmount, ct))
            .WithMessage("Amount is outside the product's allowed range.").WithErrorCode("LOAN_AMOUNT_OUT_OF_RANGE");
    }
}

// Explicit validation (FluentValidation recommends this over its deprecated automatic MVC integration)
var result = await validator.ValidateAsync(request, ct);
if (!result.IsValid) return ValidationProblem(new ValidationProblemDetails(result.ToDictionary()));
```
For Minimal APIs, run validators in an **endpoint filter**. .NET 10 also adds built-in DataAnnotations validation for Minimal APIs (`builder.Services.AddValidation()`).

**3. Business rule validation** belongs in the **domain/application** layer and returns `409`/`422`/`400` with a clear error code. Examples: "customer already has an active loan of this product", "loan is not in a state that allows approval".

**Best practices**
- **Server-side validation is mandatory.** Client-side validation (jQuery Validate, React forms) is only for user experience.
- Return **all** field errors at once in a consistent format with machine-readable codes, so the front end can map them to fields.
- Use **allow-lists** (enums, regex for formats such as loan numbers) rather than trying to block "bad" characters.
- Validate **sizes** (strings, collections, file uploads) to prevent resource exhaustion.
- Treat validation messages as part of the API contract, and do not reveal internal details.

---

### 173. What is rate limiting?

Rate limiting **restricts how many requests a client can make in a period**. It protects the API from abuse (brute-force login, scraping, DoS), protects downstream resources (database, external bureau calls that cost money), and ensures fair use among clients. Requests over the limit receive **`429 Too Many Requests`**, ideally with a **`Retry-After`** header.

**Algorithms**
| Algorithm | Behaviour | Use |
|---|---|---|
| **Fixed window** | N requests per fixed interval (per minute) | Simple; allows bursts at window edges |
| **Sliding window** | Window divided into segments; smoother | General API limits |
| **Token bucket** | Tokens refill at a steady rate; bursts allowed up to bucket size | Allow short bursts, cap the average rate |
| **Concurrency** | Max N requests in progress simultaneously | Protect expensive endpoints (report generation) |

**ASP.NET Core built-in middleware (.NET 7+):**
```csharp
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

    // Per-client partition: authenticated user/client id, otherwise IP
    o.AddPolicy("per-client", ctx => RateLimitPartition.GetSlidingWindowLimiter(
        partitionKey: ctx.User.FindFirst("client_id")?.Value ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "anon",
        factory: _ => new SlidingWindowRateLimiterOptions
        {
            PermitLimit = 100, Window = TimeSpan.FromMinutes(1), SegmentsPerWindow = 6, QueueLimit = 0
        }));

    o.AddConcurrencyLimiter("reports", c => { c.PermitLimit = 5; c.QueueLimit = 10; });

    o.OnRejected = (ctx, _) =>
    {
        ctx.HttpContext.Response.Headers.RetryAfter = "60";
        return ValueTask.CompletedTask;
    };
});

app.UseRateLimiter();   // after UseRouting/UseAuthentication when policies depend on the user

app.MapGet("/api/v1/reports/portfolio", GenerateReport).RequireRateLimiting("reports");
// Controllers: [EnableRateLimiting("per-client")] / [DisableRateLimiting]
```

**Production considerations**
- The built-in limiter is **per instance**. With 4 servers, each allows 100 requests, so the effective limit is 400. For global limits, enforce at the **API gateway** (Azure API Management, NGINX, Kong, YARP with a shared store) or use a **distributed store (Redis)**.
- Behind a proxy, configure **Forwarded Headers** so the client IP is real, not the load balancer's.
- Use **different limits per client tier** and endpoint (stricter for login/OTP endpoints: a few attempts per minute per user *and* per IP).
- Rate limiting complements, but does not replace, authentication, account lockout, and WAF protection.

---

### 174. How do you handle API timeouts?

Timeouts exist in both directions: **calls your API makes** to dependencies, and **requests clients make** to your API. Without timeouts, slow dependencies tie up threads and connections and cause **cascading failures**.

**1. Outgoing calls (HttpClient)**
- The default `HttpClient.Timeout` is **100 seconds**, far too long for most banking API calls. Set explicit timeouts per dependency based on its SLA.
- Use **resilience pipelines** (.NET 8+: `Microsoft.Extensions.Http.Resilience`, built on Polly v8) with an **attempt timeout** and a **total timeout**:

```csharp
builder.Services.AddHttpClient<ICreditBureauClient, CreditBureauClient>(c => c.BaseAddress = new Uri(cfg["Bureau:Url"]!))
    .AddStandardResilienceHandler(o =>
    {
        o.AttemptTimeout.Timeout = TimeSpan.FromSeconds(5);         // each try
        o.TotalRequestTimeout.Timeout = TimeSpan.FromSeconds(20);    // including retries
        o.Retry.MaxRetryAttempts = 2;
    });
```

**2. Propagate cancellation:** pass `HttpContext.RequestAborted` / the action's `CancellationToken` to EF, HttpClient, and other async calls, so abandoned requests stop consuming resources.

**3. Database timeouts:** the SQL `CommandTimeout` defaults to **30 seconds**. Set it deliberately (EF Core `o.CommandTimeout(...)`), and fix slow queries rather than just raising timeouts.

**4. Incoming request timeouts:** .NET 8 adds a request timeouts middleware (`AddRequestTimeouts` / `[RequestTimeout]`). Load balancers and gateways also have idle timeouts (Azure App Gateway / IIS `requestTimeout`).

**5. Long-running operations:** do not keep HTTP requests open for minutes. Return **`202 Accepted`** with a status URL, process in the background (queue + worker), and let the client poll or receive a webhook/SignalR notification.
```http
POST /api/v1/reports/portfolio-aging        → 202 Accepted, Location: /api/v1/jobs/7f3c
GET  /api/v1/jobs/7f3c                       → { "status": "Running", "progress": 40 }
GET  /api/v1/jobs/7f3c                       → { "status": "Completed", "resultUrl": "/api/v1/reports/7f3c.xlsx" }
```

**6. A timeout does not mean the operation failed.** This is the critical point for financial integrations. If a call to the core banking system to credit an account times out, the transfer **may have succeeded**. Never blindly retry non-idempotent operations. Mark the transaction **`Unknown/PendingConfirmation`** and run a **status enquiry** using your unique transaction reference (Q194).

**7. Circuit breaker:** after repeated timeouts, stop calling the failing dependency for a while (fail fast), and show a degraded message or queue the work.

---

### 175. What is retry with exponential backoff?

A retry strategy for **transient failures** (network blips, `503`, `429`, SQL deadlock 1205, timeouts) where the **delay between attempts grows exponentially**: 1s, 2s, 4s, 8s. **Jitter** (randomness) is usually added so many clients do not retry at exactly the same moment, which is called a "thundering herd" or "retry storm".

`delay = min(maxDelay, baseDelay × 2^attempt) ± random jitter`

**.NET 8+ (Polly v8 via `Microsoft.Extensions.Http.Resilience`):**
```csharp
builder.Services.AddHttpClient<ICoreBankingClient, CoreBankingClient>()
    .AddResilienceHandler("core-banking", b =>
    {
        var retry = new HttpRetryStrategyOptions
        {
            MaxRetryAttempts = 3,
            BackoffType = DelayBackoffType.Exponential,
            UseJitter = true,
            Delay = TimeSpan.FromMilliseconds(500)
            // default ShouldHandle = transient: HttpRequestException, timeouts, 408, 429, 5xx
        };
        retry.DisableForUnsafeHttpMethods();   // no automatic retry of POST/PUT/PATCH/DELETE; postings rely on idempotency keys + status enquiry
        b.AddRetry(retry);
        b.AddCircuitBreaker(new HttpCircuitBreakerStrategyOptions { FailureRatio = 0.5, MinimumThroughput = 10, BreakDuration = TimeSpan.FromSeconds(30) });
        b.AddTimeout(TimeSpan.FromSeconds(5));
    });
```

**Legacy Polly v7 syntax** (often seen in .NET Framework / older Core projects):
```csharp
var retry = Policy.Handle<HttpRequestException>()
    .OrResult<HttpResponseMessage>(r => (int)r.StatusCode >= 500)
    .WaitAndRetryAsync(3, attempt => TimeSpan.FromSeconds(Math.Pow(2, attempt)));
```

**EF Core:** `UseSqlServer(cs, o => o.EnableRetryOnFailure(maxRetryCount: 5, maxRetryDelay: TimeSpan.FromSeconds(10), errorNumbersToAdd: null))` retries transient SQL errors with backoff (Part 3, Q97).

**Rules**
- **Retry only transient errors.** Never retry 400/401/403/404 or validation failures.
- **Retry only idempotent operations**, or operations protected by an **idempotency key**. Otherwise you can duplicate a payment.
- **Cap the attempts and total time.** Retries multiply load on an already struggling dependency.
- **Avoid retries at every layer.** If the gateway, the service, and the client each retry 3 times, one failure becomes 27 calls. Retry at one well-chosen layer.
- Honour `Retry-After` on 429/503. Combine with a **circuit breaker** and **timeouts**.
- Log retries with the attempt number and correlation ID. Frequent retries are an early warning sign.

---

### 176. How do you prevent duplicate API requests?

Duplicates come from double-clicks, mobile apps retrying on poor networks, client and proxy retries after timeouts, and users refreshing pages. For financial operations (repayments, disbursements, transfers), duplicates are **serious incidents**.

**Layers of protection**
1. **Client UX:** disable the submit button and show a "processing" state. Helpful, **never sufficient**.
2. **Idempotency key (primary server-side mechanism):** the client sends `Idempotency-Key: <uuid>` once per logical operation and reuses it on retries.
3. **Business uniqueness constraints:** unique indexes on natural keys (`ReceiptNo`, `BankTransactionRef`, `(LoanId, InstallmentNo)`).
4. **State-based checks:** "cannot disburse a loan that is already disbursed" (plus optimistic concurrency).

**Idempotency key implementation (SQL Server-backed, safe across multiple instances):**
```sql
CREATE TABLE dbo.IdempotencyRecord
(
    IdempotencyKey  varchar(64)    NOT NULL,
    ClientId        varchar(50)    NOT NULL,
    RequestHash     char(64)       NOT NULL,      -- SHA-256 of method + path + body
    Status          varchar(20)    NOT NULL,      -- InProgress / Completed
    ResponseCode    int            NULL,
    ResponseBody    nvarchar(max)  NULL,
    CreatedAtUtc    datetime2(0)   NOT NULL,
    CONSTRAINT PK_IdempotencyRecord PRIMARY KEY (ClientId, IdempotencyKey)
);
```
```csharp
public async Task<IResult> PostRepayment(PostRepaymentRequest req, [FromHeader(Name = "Idempotency-Key")] string? key,
                                         LoanDbContext db, IRepaymentService svc, ClaimsPrincipal user, CancellationToken ct)
{
    if (string.IsNullOrWhiteSpace(key)) return Results.Problem("Idempotency-Key header is required.", statusCode: 400);
    var clientId = user.FindFirstValue("client_id")!;
    var hash = HashRequest(req);

    var existing = await db.IdempotencyRecords.AsNoTracking().SingleOrDefaultAsync(r => r.ClientId == clientId && r.IdempotencyKey == key, ct);
    if (existing is not null)
    {
        if (existing.RequestHash != hash) return Results.Problem("Idempotency-Key reused with a different request.", statusCode: 422);
        return Results.Content(existing.ResponseBody, "application/json", statusCode: existing.ResponseCode);   // replay original result
    }

    try
    {
        // Claim the key and do the business work in ONE transaction
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var record = new IdempotencyRecord(clientId, key, hash, "InProgress", DateTime.UtcNow);
        db.IdempotencyRecords.Add(record);
        await db.SaveChangesAsync(ct);                    // a concurrent duplicate blocks here until we commit

        var result = await svc.PostAsync(req, ct);        // uses the same DbContext
        record.Complete(201, JsonSerializer.Serialize(result));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Created($"/api/v1/repayments/{result.Id}", result);
    }
    catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2627 or 2601 })
    {
        // We were the concurrent duplicate: our insert waited on the key until the first request committed.
        // Its record is now complete, so replay its result instead of failing the client's retry.
        db.ChangeTracker.Clear();
        var winner = await db.IdempotencyRecords.AsNoTracking().SingleAsync(r => r.ClientId == clientId && r.IdempotencyKey == key, ct);
        return winner.RequestHash != hash
            ? Results.Problem("Idempotency-Key reused with a different request.", statusCode: 422)
            : Results.Content(winner.ResponseBody, "application/json", statusCode: winner.ResponseCode);
    }
}
```

**Design points**
- Scope keys **per client** and **expire** them after a defined period (for example 24–72 hours) with a cleanup job.
- Reject reuse of a key with a **different payload** (`422`).
- Store the **original response** so a retry returns the same result (same repayment ID), not a new one.
- Because the key and the business change are written in **one transaction**, a crash cannot leave a "completed" key without the repayment, or the reverse.
- A concurrent duplicate **waits** on the key's lock until the first request commits, then hits the unique key and replays the stored response. Other requests only ever see a completed record, so there is no visible "in progress" state.
- Trade-off: the key stays locked for the whole operation, so keep it short. For long-running work (for example a slow call to a core banking system), reserve the key first in its **own committed transaction** with `Status = InProgress`, return `409 Conflict` to duplicates while it runs, and mark it `Completed` afterwards; you then also need a recovery job for keys stuck in `InProgress` after a crash.
- Implement it once as **middleware or an endpoint filter** for all `POST` endpoints that need it, rather than in every action.
- The IETF has a draft standard for the `Idempotency-Key` header, and the approach is widely used by payment APIs.

---

### 177. How would you implement pagination, filtering, and sorting?

**API contract**
```
GET /api/v1/loans?branchId=12&status=Active&disbursedFrom=2026-01-01&search=LN-45
                 &sortBy=disbursedDate&sortDir=desc&page=2&pageSize=25
```
```json
{
  "items": [ { "id": 4521, "loanNumber": "LN-4521", "customerName": "...", "outstanding": 452000.00 } ],
  "page": 2, "pageSize": 25, "totalCount": 1340, "totalPages": 54
}
```
For large or infinite-scroll datasets, use **cursor (keyset) pagination**: `?pageSize=25&cursor=eyJkIjoiMjAyNi0wMy0xNSIsImlkIjo0NTIxfQ` and return a `nextCursor` (see Part 3, Q127 for the SQL).

**Implementation (EF Core)**
```csharp
public sealed record LoanQuery(int? BranchId, LoanStatus? Status, DateOnly? DisbursedFrom, string? Search,
                               string SortBy = "disbursedDate", string SortDir = "desc", int Page = 1, int PageSize = 25);

public async Task<PagedResult<LoanListItem>> SearchAsync(LoanQuery q, CancellationToken ct)
{
    var pageSize = Math.Clamp(q.PageSize, 1, 100);                // cap page size
    var page = Math.Max(q.Page, 1);

    IQueryable<Loan> query = db.Loans.AsNoTracking();

    // Filtering: each optional filter adds a SARGable predicate
    if (q.BranchId is not null)      query = query.Where(l => l.BranchId == q.BranchId);
    if (q.Status is not null)        query = query.Where(l => l.Status == q.Status);
    if (q.DisbursedFrom is not null) query = query.Where(l => l.DisbursedDate >= q.DisbursedFrom);
    if (!string.IsNullOrWhiteSpace(q.Search))
        query = query.Where(l => l.LoanNumber.StartsWith(q.Search));      // prefix search can use an index; avoid leading wildcards

    // Sorting: allow-listed fields only, always with a unique tie-breaker
    bool desc = q.SortDir.Equals("desc", StringComparison.OrdinalIgnoreCase);
    query = q.SortBy.ToLowerInvariant() switch
    {
        "loannumber"  => desc ? query.OrderByDescending(l => l.LoanNumber)         : query.OrderBy(l => l.LoanNumber),
        "outstanding" => desc ? query.OrderByDescending(l => l.OutstandingBalance) : query.OrderBy(l => l.OutstandingBalance),
        _             => desc ? query.OrderByDescending(l => l.DisbursedDate)      : query.OrderBy(l => l.DisbursedDate),
    };
    query = desc ? ((IOrderedQueryable<Loan>)query).ThenByDescending(l => l.Id) : ((IOrderedQueryable<Loan>)query).ThenBy(l => l.Id);

    var total = await query.CountAsync(ct);
    var items = await query.Skip((page - 1) * pageSize).Take(pageSize)
        .Select(l => new LoanListItem(l.Id, l.LoanNumber, l.Customer.FullName, l.OutstandingBalance))
        .ToListAsync(ct);

    return new PagedResult<LoanListItem>(items, page, pageSize, total);
}
```

**Key points**
- **Allow-list sort fields.** Never pass a client string into dynamic SQL `ORDER BY` (SQL injection), and only allow sorts that are supported by indexes.
- **Always add a unique tie-breaker** (`Id`), otherwise rows can repeat or disappear across pages.
- **Cap `pageSize`** to prevent "give me 1,000,000 rows" requests.
- **Filter and sort in the database** (keep `IQueryable` until `ToListAsync`). Never load everything and page in memory.
- The total count can be expensive on large tables. Make it optional (`includeTotal=false`), cache it, or return `hasNextPage` by fetching `pageSize + 1`.
- **Legacy note:** jQuery DataTables server-side processing sends `start`, `length`, `order[0][column]`, and `search[value]`. Map these to the same allow-listed query object.

---

### 178. How do you handle large file uploads?

**Scenario:** loan documents (scanned property deeds, valuation reports, KYC documents) of 5–200 MB, or bulk import files.

**1. Choose the right upload mechanism**
| Approach | How | When |
|---|---|---|
| **Buffered (`IFormFile`)** | Model binding reads the whole multipart section; files over 64 KB are buffered to a temp file on disk | Small/medium files (up to tens of MB) |
| **Streaming** (`MultipartReader`) | Read the request body section by section and stream directly to storage, without buffering the whole file | Large files; avoid memory/disk pressure |
| **Direct-to-storage** (pre-signed URLs) | API issues a short-lived **SAS URL** (Azure Blob) / pre-signed URL (S3); the client uploads directly to storage; the API is notified afterwards | Very large files, high volume; takes load off the API servers |
| **Chunked/resumable** | Upload in chunks (e.g. 5 MB) with resume support (tus protocol, Azure Blob block uploads) | Unreliable networks, mobile, files of hundreds of MB |

**2. Configure size limits** (defaults reject large uploads):
- Kestrel `MaxRequestBodySize` defaults to about **30 MB** (28.6 MiB). Override it per endpoint with `[RequestSizeLimit(200_000_000)]`.
- Multipart: `[RequestFormLimits(MultipartBodyLengthLimit = 200_000_000)]` (default 128 MB).
- IIS: `maxAllowedContentLength` in `web.config` (default about 30 MB).
- Legacy MVC 5: **both** `<httpRuntime maxRequestLength="...">` (in **KB**, default 4096 = 4 MB) **and** `<requestLimits maxAllowedContentLength="...">` (in **bytes**). Mismatched units are a classic production bug.

```csharp
[HttpPost("{loanId:int}/documents")]
[RequestSizeLimit(50_000_000), RequestFormLimits(MultipartBodyLengthLimit = 50_000_000)]
public async Task<IActionResult> Upload(int loanId, IFormFile file, [FromForm] DocumentType type, CancellationToken ct)
{
    if (file.Length == 0) return BadRequest("Empty file.");
    if (!AllowedExtensions.Contains(Path.GetExtension(file.FileName).ToLowerInvariant())) return BadRequest("File type not allowed.");

    await using var stream = file.OpenReadStream();
    if (!await FileSignatureValidator.IsPdfOrImageAsync(stream, ct)) return BadRequest("File content does not match an allowed type.");
    stream.Position = 0;

    var storageName = $"{loanId}/{Guid.NewGuid():N}{Path.GetExtension(file.FileName)}";   // never use the client's file name as a path
    await blobContainer.GetBlobClient(storageName).UploadAsync(stream, overwrite: false, ct);

    var doc = await documents.AddAsync(loanId, type, storageName, Path.GetFileName(file.FileName), file.Length, User.Identity!.Name!, ct);
    return CreatedAtAction(nameof(GetDocument), new { loanId, documentId = doc.Id }, doc);
}
```

**3. Security (file uploads are a major attack surface)**
- Validate **extension *and* content signature (magic bytes)**. Do not trust `Content-Type` or the file name.
- **Generate your own storage names** to prevent path traversal (`../../web.config`) and overwrites. Keep the original name only as metadata.
- Store files **outside the web root**, preferably in blob storage, and serve them through an authorized endpoint or short-lived SAS URL.
- **Antivirus/malware scanning** before files become available (for example, a quarantine container that is then promoted).
- Authorization: the user must have access to *this* loan's documents.
- Limit size and count per request, and rate limit uploads.

**4. Reliability:** record metadata in the database **after** a successful upload. Clean up orphaned blobs if the database insert fails (or write metadata first with `Pending` status and complete it later). Compute and store a **hash** for integrity and de-duplication.

---

### 179. How would you design a generic API response structure?

There are two common schools of thought. A senior answer explains both and recommends consistency.

**Recommended approach: HTTP semantics + ProblemDetails for errors**
- **Success:** return the resource (or a paged collection envelope) directly, with correct status codes (`200`, `201` + `Location`, `204`).
- **Errors:** return **ProblemDetails** (RFC 9457, `application/problem+json`), the standard ASP.NET Core supports natively, extended with a `traceId` and machine-readable error codes.

```json
{
  "type": "https://api.bank.example/errors/loan-amount-out-of-range",
  "title": "Loan amount is outside the product limits.",
  "status": 400,
  "detail": "Principal 75,000,000 exceeds the maximum of 50,000,000 for product HL-01.",
  "instance": "/api/v1/loans",
  "traceId": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
  "errorCode": "LOAN_AMOUNT_OUT_OF_RANGE",
  "errors": { "principalAmount": [ "Must be between 10,000 and 50,000,000." ] }
}
```

```csharp
builder.Services.AddProblemDetails(o => o.CustomizeProblemDetails = ctx =>
    ctx.ProblemDetails.Extensions["traceId"] = Activity.Current?.Id ?? ctx.HttpContext.TraceIdentifier);
builder.Services.AddExceptionHandler<DomainExceptionHandler>();     // .NET 8+ IExceptionHandler

app.UseExceptionHandler();
app.UseStatusCodePages();

public sealed class DomainExceptionHandler(IProblemDetailsService problems) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        if (ex is not DomainException de) return false;               // let the default handler return a generic 500
        ctx.Response.StatusCode = StatusCodes.Status409Conflict;
        return await problems.TryWriteAsync(new() { HttpContext = ctx, Exception = ex,
            ProblemDetails = { Title = de.Message, Status = 409, Extensions = { ["errorCode"] = de.Code } } });
    }
}
```

**Paged collection envelope** (an envelope is justified here because metadata is needed):
```csharp
public sealed record PagedResult<T>(IReadOnlyList<T> Items, int Page, int PageSize, int TotalCount)
{
    public int TotalPages => (int)Math.Ceiling(TotalCount / (double)PageSize);
}
```

**Alternative: a uniform envelope for every response** (common in enterprise and legacy jQuery-based systems):
```csharp
public sealed record ApiResponse<T>(bool Success, T? Data, string? Message, IReadOnlyList<ApiError>? Errors, string TraceId);
```
- **Pros:** one predictable shape for front-end developers, and a place for messages or warnings.
- **Cons:** it duplicates HTTP semantics. It often leads to the **anti-pattern of `200 OK` with `"success": false`**, which breaks monitoring, caching, retries, and standard tooling. It also adds noise to OpenAPI contracts.
- If the organization standard requires an envelope, still **use correct HTTP status codes** with it.

**Rules regardless of style**
- Be consistent across all endpoints (enforce it with shared filters and handlers).
- Never expose stack traces, SQL errors, or internal IDs in production errors. Include a **trace ID** so support can find the logs.
- Use stable, documented **error codes** that clients can use in logic. Message text can change; codes must not.
- Use consistent naming (camelCase), ISO 8601 dates in UTC (`2026-12-07T10:15:00Z`), and money as decimal values with a currency (never floating point).

---

### 180. How would you log incoming requests and outgoing responses without exposing sensitive data?

**Goals:** enough information to troubleshoot production issues (what was called, by whom, how long it took, what failed) **without** logging passwords, tokens, OTPs, card or account numbers, national IDs, or full personal details. Leaking these violates security and privacy regulations, and log systems are widely accessible.

**1. Log metadata by default, bodies only by exception**
- Always log: method, path (with route template), status code, duration, client/user ID, correlation/trace ID, response size, and the remote IP (consider masking it).
- Log request/response **bodies** only for specific endpoints, at Debug level, or temporarily during an incident, **with redaction**.

**2. Built-in HTTP logging (.NET 6+, enhanced in .NET 8)**
```csharp
builder.Services.AddHttpLogging(o =>
{
    o.LoggingFields = HttpLoggingFields.RequestMethod | HttpLoggingFields.RequestPath | HttpLoggingFields.ResponseStatusCode
                    | HttpLoggingFields.Duration | HttpLoggingFields.RequestHeaders;
    o.RequestHeaders.Add("X-Correlation-Id");          // headers not in the allow-list are logged as [Redacted]
    o.CombineLogs = true;                              // .NET 8+: one log entry per request
});
app.UseHttpLogging();
```
`Authorization` and `Cookie` headers are redacted unless explicitly allowed, and they should never be allowed. .NET 8 also supports `IHttpLoggingInterceptor` for per-request decisions.

**3. Structured logging with correlation**
```csharp
app.Use(async (ctx, next) =>
{
    using (logger.BeginScope(new Dictionary<string, object>
    {
        ["CorrelationId"] = ctx.Request.Headers["X-Correlation-Id"].FirstOrDefault() ?? ctx.TraceIdentifier,
        ["ClientId"] = ctx.User.FindFirst("client_id")?.Value ?? "anonymous"
    }))
    {
        await next();
    }
});

logger.LogInformation("Repayment posted for loan {LoanId}, amount {Amount}", loanId, amount);   // message template, not string interpolation
```

**4. Redaction for bodies and objects**
- Use **allow-listed DTOs for logging** (log `new { req.LoanId, req.Amount }`, not the whole request).
- Mask sensitive fields with a redaction helper or **Serilog destructuring policies**. Mark sensitive properties with attributes, or use `Microsoft.Extensions.Compliance.Redaction` (.NET 8+) with data classification.
```csharp
public static class Mask
{
    public static string Account(string? v) => string.IsNullOrEmpty(v) || v.Length <= 4 ? "****" : new string('*', v.Length - 4) + v[^4..];
}
// "Account ************1234"
```
- Never log **query strings** that contain tokens or PII. Prefer route templates (`/api/v1/customers/{id}`).

**5. Outgoing calls to external systems:** use a `DelegatingHandler` on `HttpClient` that logs the method, host, path, status, duration, and correlation ID. For bank integrations where **full request/response audit** is a regulatory requirement, store the messages in a **separate, access-controlled, encrypted audit store** with retention policies, not in general application logs.

**6. Operational controls**
- Restrict log access (role-based), use encryption in transit and at rest, and set retention limits.
- Run automated scans or alerts for patterns such as card numbers and JWTs (`eyJ...`) in logs.
- Review logging in code reviews ("does this log statement include PII?").
- Use sampling and appropriate log levels in production to control volume and cost.

---

## 12. Integration and distributed systems

### 181. What is the difference between synchronous and asynchronous communication?

**Synchronous (request/response):** the caller sends a request and **waits** for the response before continuing. Examples: HTTP/REST, gRPC, a SOAP call to a core banking system.
**Asynchronous (messaging):** the caller sends a message to a **broker/queue** and **continues without waiting** for processing. The receiver processes it later, independently. Examples: RabbitMQ, Azure Service Bus, Kafka, a database outbox/queue table.

| Aspect | Synchronous | Asynchronous |
|---|---|---|
| Coupling in time | Both must be available **at the same time** | Receiver can be down; messages wait in the queue |
| Response | Immediate result | Result later (event, callback, polling) |
| Latency for the caller | Sum of all downstream calls | Fast acknowledgement |
| Failure impact | Cascades: if B is slow, A is slow | Isolated: the queue absorbs spikes and outages |
| Load handling | Peaks hit every service at once | **Load levelling**: consumers process at their own pace |
| Consistency | Easier to reason about (immediate) | **Eventual consistency** |
| Complexity | Simpler to build, debug, and trace | Broker infrastructure, retries, duplicates, ordering, DLQs |
| Typical use | Queries; operations needing an immediate answer (credit score check during application, balance enquiry) | Notifications, document generation, GL posting, integration events, batch processing, long-running workflows |

**Do not confuse this with C# `async/await`.** An `await httpClient.GetAsync()` call is still **synchronous communication** (the business flow waits for the response). It is just **non-blocking** at the thread level. Asynchronous communication is an architectural concept about decoupling sender and receiver.

**Example (loan approval)**
- **Synchronous:** the approval API calls the credit bureau and waits, because the officer needs the score on screen now.
- **Asynchronous:** after approval, publish `LoanApproved`. Schedule generation, the customer SMS, and the GL entry happen via consumers. The approval response returns immediately, and a temporary SMS gateway outage does not block approvals.

**Guideline:** use synchronous calls where the user needs the answer to continue. Use asynchronous messaging for side effects and cross-system workflows. Avoid long **synchronous call chains** (A → B → C → D), because availability multiplies: 99.9%⁴ ≈ 99.6%.

---

### 182. What is RabbitMQ?

**RabbitMQ** is a widely used open-source **message broker** that implements **AMQP 0-9-1** (plus MQTT, STOMP, and AMQP 1.0 via plugins/natively in newer versions). Producers publish messages, and RabbitMQ routes them to queues where consumers receive them.

**Core concepts**
| Concept | Meaning |
|---|---|
| **Producer / Publisher** | Application that sends messages |
| **Exchange** | Receives messages from producers and **routes** them to queues based on type and bindings |
| **Queue** | Buffer that stores messages until consumed |
| **Binding** | Rule linking an exchange to a queue (with a routing key or pattern) |
| **Routing key** | Message attribute used by the exchange for routing (e.g. `loan.approved.branch12`) |
| **Consumer** | Application that receives messages from a queue |
| **Ack / Nack** | Consumer confirms success (message removed) or failure (requeue or dead-letter) |
| **Virtual host** | Logical isolation (separate exchanges/queues/permissions) on one broker |

**Exchange types**
- **Direct:** routes to queues whose binding key exactly matches the routing key.
- **Topic:** pattern matching (`loan.*.branch12`, `loan.#`). `*` matches one word and `#` matches zero or more.
- **Fanout:** broadcasts to all bound queues (pub/sub).
- **Headers:** routes on header values.

**Reliability features**
- **Durable queues + persistent messages** survive broker restarts.
- **Publisher confirms**: the broker acknowledges that it has safely received the message.
- **Manual consumer acknowledgements** (`autoAck: false`): a message is removed only after successful processing.
- **Prefetch (QoS)** limits unacknowledged messages per consumer (back-pressure).
- **Quorum queues**: replicated, Raft-based queues for high availability, recommended over classic mirrored queues, which are deprecated and removed in RabbitMQ 4.
- **Dead-letter exchanges** (Q187).

**.NET example (RabbitMQ.Client 7.x, fully async API; 6.x used the synchronous `IModel`)**
```csharp
var factory = new ConnectionFactory { HostName = "rabbitmq.internal", UserName = user, Password = pwd };
await using var connection = await factory.CreateConnectionAsync();
await using var channel = await connection.CreateChannelAsync();

await channel.QueueDeclareAsync("loan.disbursement", durable: true, exclusive: false, autoDelete: false,
    arguments: new Dictionary<string, object?> { ["x-queue-type"] = "quorum", ["x-dead-letter-exchange"] = "dlx" });

// Publish
var body = JsonSerializer.SerializeToUtf8Bytes(new DisburseLoan(loanId, amount));
var props = new BasicProperties { Persistent = true, MessageId = Guid.NewGuid().ToString(), CorrelationId = correlationId };
await channel.BasicPublishAsync(exchange: "", routingKey: "loan.disbursement", mandatory: true, basicProperties: props, body: body);

// Consume with manual ack
await channel.BasicQosAsync(prefetchSize: 0, prefetchCount: 10, global: false);
var consumer = new AsyncEventingBasicConsumer(channel);
consumer.ReceivedAsync += async (_, ea) =>
{
    try
    {
        var msg = JsonSerializer.Deserialize<DisburseLoan>(ea.Body.Span)!;
        await handler.HandleAsync(msg, ea.BasicProperties.MessageId!);
        await channel.BasicAckAsync(ea.DeliveryTag, multiple: false);
    }
    catch (Exception ex)
    {
        logger.LogError(ex, "Failed to process message {MessageId}", ea.BasicProperties.MessageId);
        await channel.BasicNackAsync(ea.DeliveryTag, multiple: false, requeue: false);   // → dead-letter exchange
    }
};
await channel.BasicConsumeAsync("loan.disbursement", autoAck: false, consumer);
```
In practice, most .NET teams use a library such as **MassTransit** (Q184) on top of the raw client for retries, serialization, topology, and the outbox.

**Alternatives:** Azure Service Bus (managed, with built-in DLQ, sessions, and duplicate detection), Amazon SQS/SNS, and Apache Kafka (a distributed **log** for event streaming and high throughput with replay, which is a different model from a traditional queue).

---

### 183. What is a message broker?

A message broker is **middleware that receives messages from producers and delivers them to consumers**, decoupling them in **time** (they do not need to run simultaneously), **location** (they do not need to know each other's addresses), and **scale** (each side scales independently).

**Responsibilities**
- **Routing:** deliver to the right queue or subscribers (point-to-point, pub/sub, content-based).
- **Buffering/persistence:** store messages durably until consumers are ready (load levelling during month-end spikes).
- **Delivery guarantees:** acknowledgements, redelivery, ordering (within limits), at-least-once delivery.
- **Failure handling:** retries, dead-letter queues, message TTL.
- **Sometimes transformation, scheduling/delayed delivery, deduplication, and sessions**, depending on the product.

**Messaging patterns enabled**
- **Point-to-point** (work queues, competing consumers): one message, one consumer, such as "generate sanction letter for loan 4521".
- **Publish/subscribe:** one event, many subscribers, such as `LoanApproved` → schedule service, notification service, accounting.
- **Request/reply** over messaging (with correlation IDs).

**Commands vs events**
| Command | Event |
|---|---|
| "Do this": `DisburseLoan`, `SendSms` | "This happened": `LoanDisbursed`, `RepaymentPosted` |
| Exactly one intended receiver | Zero to many subscribers |
| Sent to a queue | Published to a topic/exchange |
| Imperative name | Past-tense name |

**Trade-offs:** extra infrastructure to operate and secure (clustering, monitoring, upgrades); eventual consistency; duplicate and out-of-order delivery must be handled; harder debugging (needs correlation IDs and distributed tracing).

**Examples:** RabbitMQ, Azure Service Bus, Amazon SQS/SNS, ActiveMQ/Artemis, IBM MQ (common in banks), Apache Kafka (a streaming platform often used in a similar role).

---

### 184. What is MassTransit?

**MassTransit** is an open-source **.NET distributed application framework** that provides a **high-level abstraction over message transports** (RabbitMQ, Azure Service Bus, Amazon SQS, ActiveMQ, Kafka riders, an in-memory transport for tests, and SQL-based transports). You write **consumers** and **messages** as plain C# types, and MassTransit handles the infrastructure.

**What it gives you over the raw client**
- **Topology management:** creates exchanges, queues, and bindings from message types automatically.
- **Serialization**, message envelopes (MessageId, CorrelationId, ConversationId, headers).
- **Retry and redelivery policies** (immediate, interval, exponential, and delayed second-level redelivery).
- **Error and dead-letter handling:** failed messages move to `<queue>_error` with exception details, and unrecognized messages to `_skipped`.
- **Transactional outbox and inbox** (EF Core / MongoDB): solves dual writes and duplicate processing (Q188, Q189).
- **Sagas / state machines** (Automatonymous-style) for long-running workflows (Q192).
- **Request/response**, scheduling, observability (OpenTelemetry), and a **test harness** for unit testing consumers.
- **Transport independence:** switching RabbitMQ ↔ Azure Service Bus is mostly configuration.

```csharp
builder.Services.AddMassTransit(x =>
{
    x.AddConsumer<LoanApprovedConsumer>();

    x.AddEntityFrameworkOutbox<LoanDbContext>(o =>
    {
        o.UseSqlServer();
        o.UseBusOutbox();            // messages published inside SaveChanges are stored, then delivered reliably
    });

    x.UsingRabbitMq((ctx, cfg) =>
    {
        cfg.Host("rabbitmq.internal", "/", h => { h.Username(user); h.Password(pwd); });
        cfg.UseMessageRetry(r => r.Exponential(5, TimeSpan.FromSeconds(1), TimeSpan.FromMinutes(1), TimeSpan.FromSeconds(5)));
        cfg.ConfigureEndpoints(ctx);  // a queue per consumer, by convention
    });
});

public sealed record LoanApproved(int LoanId, int CustomerId, decimal Amount);

public sealed class LoanApprovedConsumer(IScheduleService schedules, ILogger<LoanApprovedConsumer> log) : IConsumer<LoanApproved>
{
    public async Task Consume(ConsumeContext<LoanApproved> context)
    {
        log.LogInformation("Generating schedule for loan {LoanId}, message {MessageId}", context.Message.LoanId, context.MessageId);
        await schedules.GenerateAsync(context.Message.LoanId, context.CancellationToken);   // must be idempotent
    }
}

// Publishing (e.g. in an application service): stored in the outbox with the business change
await publishEndpoint.Publish(new LoanApproved(loan.Id, loan.CustomerId, loan.Amount), ct);
await db.SaveChangesAsync(ct);
```

**Considerations**
- **Licensing:** MassTransit v8 is open source (Apache 2.0). The maintainers announced a **commercial license for v9 onwards**. Verify current terms before adopting it for a new project. Alternatives include NServiceBus (commercial), Wolverine, Rebus, Brighter, or the raw SDKs.
- Its conventions hide complexity, so the team still needs to understand the underlying broker concepts to troubleshoot.
- **Your experience:** treat this as a preparation topic unless you have used it. Explaining *why* you would use it (outbox, retries, sagas) shows sound judgement.

---

### 185. What is the difference between a queue and a topic?

| | Queue (point-to-point) | Topic (publish/subscribe) |
|---|---|---|
| Delivery | Each message is processed by **exactly one** consumer | Each message is delivered to **every subscription** |
| Multiple consumers | **Competing consumers**: share the workload | Each subscriber gets its own copy |
| Typical message | **Command**: `GenerateSanctionLetter`, `SendSms` | **Event**: `LoanApproved`, `RepaymentPosted` |
| Coupling | Sender knows the destination | Publisher does not know who subscribes |
| Scaling | Add consumers → more throughput | Add subscribers → more reactions to the same event |

**How brokers implement it**
- **RabbitMQ:** consumers always read from **queues**. Pub/sub is achieved with a **fanout/topic exchange** bound to **one queue per subscribing service**. "Topic exchange" in RabbitMQ refers to **routing-key pattern matching**, which is a slightly different meaning from the generic "topic".
- **Azure Service Bus:** explicit **queues** and **topics with subscriptions**. Each subscription behaves like a queue with optional filters.
- **Kafka:** everything is a **topic** (partitioned log). **Consumer groups** give queue-like behaviour (each partition is read by one consumer in the group), and multiple groups give pub/sub. Messages are retained and can be **replayed**.

```
Queue:   [Producer] → (loan.documents.generate) → Worker A | Worker B | Worker C   (each message to one worker)

Topic:   [Loan Service] → LoanApproved ─┬→ schedule-service queue      → Schedule consumer
                                         ├→ notification-service queue  → SMS/Email consumer
                                         └→ accounting-service queue    → GL posting consumer
```

**Ordering note:** with competing consumers, **strict ordering is not guaranteed**, because message 2 can finish before message 1. If order matters per entity (all events for loan 4521), use **partitioning/sessions** (Kafka partition key, Service Bus sessions with `SessionId = LoanId`, or a single active consumer), or design consumers to handle out-of-order messages using version numbers or timestamps.

---

### 186. What happens if a consumer fails while processing a message?

It depends on the **acknowledgement mode** and where the failure happens. With correct configuration (manual acknowledgement, which is the default in most libraries), **the message is not lost. It is redelivered.**

**Scenarios**
| Failure | Broker behaviour |
|---|---|
| Consumer throws an exception, library **nacks** with requeue | Message goes back to the queue and is **redelivered** (immediately, possibly to another consumer) |
| Consumer process **crashes** or the connection drops before ack | RabbitMQ requeues all unacked messages on that channel. Azure Service Bus makes the message visible again when the **peek-lock expires** |
| Processing takes longer than the lock/visibility timeout (SQS, Service Bus) | Message becomes visible again and **another consumer processes it in parallel**, causing a duplicate |
| **Auto-ack** mode (`autoAck: true`) | Message removed on delivery, so a crash during processing = **message lost**. Avoid for business messages |
| Consumer succeeded but crashed **before** sending the ack | Message is redelivered and **processed twice**. This is why consumers must be idempotent (Q188) |

**Poison messages:** a message that always fails (bad data, a bug, a missing referenced record) would be retried forever, blocking the queue or burning CPU. Prevent this with:
- **Bounded retries**: immediate retries for transient glitches, then **delayed redelivery** with backoff (seconds → minutes) for longer outages.
- Then move the message to a **dead-letter / error queue** (Q187). Service Bus uses `MaxDeliveryCount` (default 10). RabbitMQ quorum queues support a `delivery-limit`. MassTransit moves messages to `_error`.

**Classify errors**
- **Transient** (database timeout, deadlock, downstream 503): retry with backoff.
- **Permanent** (validation failure, unknown loan ID, deserialization error): **do not retry**. Dead-letter immediately with a reason, and alert.

**Consumer design checklist**
- Manual ack **after** the work (including database commit) completes.
- **Idempotent** processing (duplicates are expected).
- Keep processing time well below the lock duration, or renew the lock for long work.
- Log with the MessageId and CorrelationId. Emit metrics (failures, retries, queue depth, message age).

---

### 187. What is a dead-letter queue?

A **dead-letter queue (DLQ)** is a separate queue where messages are moved when they **cannot be processed or delivered successfully**, so they **do not block the main queue and are not lost**. They can then be inspected, fixed, and **replayed** or discarded.

**Typical reasons for dead-lettering**
- Exceeded the **maximum delivery/retry count** (poison message).
- **Rejected** by the consumer without requeue (permanent error such as invalid data).
- **Expired**: the message TTL elapsed before consumption (for example, an OTP SMS that is useless after 5 minutes).
- **Queue length limit** exceeded.
- Deserialization failure or unknown message type.

**Broker specifics**
- **RabbitMQ:** configure a **dead-letter exchange** (`x-dead-letter-exchange` queue argument or policy). Dead-lettered messages carry an `x-death` header with the reason, queue, and count.
- **Azure Service Bus:** every queue/subscription has a built-in `$DeadLetterQueue` sub-queue. Messages include `DeadLetterReason` and `DeadLetterErrorDescription`.
- **MassTransit:** faulted messages go to `<queue>_error` with exception headers, and a `Fault<T>` event is published.

**Operational process (often missing in real systems)**
1. **Monitor and alert** on DLQ depth > 0 for business-critical queues. A dead-lettered `DisburseLoan` message means a customer is waiting for money.
2. **Investigate:** read the message, failure reason, and exception. Correlate with logs using the CorrelationId.
3. **Fix the root cause:** a code bug, reference data, or a downstream configuration problem.
4. **Replay** the message back to the main queue (tools: RabbitMQ Shovel, Service Bus Explorer, MassTransit/admin tooling, or a custom admin screen). Consumers must be **idempotent**, because replay may duplicate partially processed work.
5. **Discard** with an audit record if the message is no longer valid.

**Banking consideration:** DLQ messages may contain sensitive data. Restrict access, apply retention policies, and provide an **operations dashboard** with controlled replay, so that support staff do not need direct broker access.

---

### 188. How do you ensure messages are not processed twice?

Most brokers guarantee **at-least-once** delivery. "Exactly-once delivery" across a network is not achievable in general. Duplicates occur through redelivery after crashes, producer retries, lock expiry, and outbox relays republishing. The practical goal is **exactly-once *processing effect***, achieved by making consumers **idempotent**.

**Techniques**

**1. Inbox / processed-message table** (the most general technique): record the MessageId **in the same database transaction** as the business change, protected by a unique key.
```sql
CREATE TABLE dbo.InboxMessage
(
    MessageId     uniqueidentifier NOT NULL,
    Consumer      varchar(100)     NOT NULL,
    ProcessedAtUtc datetime2(0)    NOT NULL,
    CONSTRAINT PK_InboxMessage PRIMARY KEY (MessageId, Consumer)
);
```
```csharp
public async Task Consume(ConsumeContext<RepaymentReceived> ctx)
{
    var messageId = ctx.MessageId!.Value;
    await using var tx = await db.Database.BeginTransactionAsync(ctx.CancellationToken);

    if (await db.InboxMessages.AnyAsync(m => m.MessageId == messageId && m.Consumer == nameof(PostRepaymentConsumer)))
        return;                                                     // already processed: ack and skip

    db.InboxMessages.Add(new InboxMessage(messageId, nameof(PostRepaymentConsumer), DateTime.UtcNow));
    var loan = await db.Loans.Include(l => l.Installments).SingleAsync(l => l.Id == ctx.Message.LoanId);
    loan.ApplyRepayment(new Money(ctx.Message.Amount, ctx.Message.Currency), ctx.Message.PaidOn);

    await db.SaveChangesAsync(ctx.CancellationToken);              // PK violation if a parallel duplicate won the race → retry sees it as processed
    await tx.CommitAsync(ctx.CancellationToken);
}
```
MassTransit's EF Core outbox includes an **inbox** that does this automatically.

**2. Natural idempotency / business keys:** use a unique constraint on a business identifier carried in the message, such as `BankTransactionRef` or `ReceiptNo`. A second insert fails, and the consumer treats that as "already done".

**3. Idempotent operations by design:** "set status to Approved" or an upsert (`MERGE` / `IF NOT EXISTS ... INSERT`) instead of "increment" or "append".

**4. Version/sequence checks:** apply an event only if `event.Version == entity.Version + 1`. This also handles out-of-order delivery.

**5. Broker-level deduplication** (helpful, not sufficient): Azure Service Bus **duplicate detection** (MessageId within a time window), SQS FIFO deduplication, and Kafka idempotent producers / transactions (exactly-once semantics only *within* Kafka-to-Kafka processing).

**Important subtleties**
- The deduplication record and the business change **must be in the same transaction**. Otherwise a crash between them causes either a lost update or a duplicate.
- **External side effects** (calling a bank API, sending SMS) cannot be rolled back with your database transaction. Pass an **idempotency key / transaction reference to the external system**, or record "SMS sent for message X" and accept a small duplicate risk for non-critical actions.
- Choose a stable MessageId at the **producer**, so that producer retries keep the same ID.
- Clean up old inbox records after a retention period longer than the maximum redelivery window.

---

### 189. What is the Outbox Pattern?

The **Transactional Outbox** pattern solves the **dual-write problem**: an operation that must **update the database *and* publish a message** cannot do both atomically, because the database and the broker are separate systems.

**What goes wrong without it**
| Order | Failure | Result |
|---|---|---|
| Save to DB, then publish | Crash or broker unavailable after commit | Loan approved, **event never published**: no schedule, no SMS, no GL entry |
| Publish, then save to DB | DB commit fails (deadlock, validation) | Event published for an approval that **never happened** |
| Publish inside the DB transaction | Rollback after publishing | Same as above; you cannot "unpublish" |

**Solution**
1. In the **same local database transaction** as the business change, insert the message into an **`OutboxMessage` table**.
2. A separate **relay/dispatcher** (background service) reads unsent outbox rows, publishes them to the broker, and marks them as sent.
3. Consumers are **idempotent**, because the relay can publish a message more than once (crash after publish, before marking sent). This gives **at-least-once** delivery.

```sql
CREATE TABLE dbo.OutboxMessage
(
    Id             uniqueidentifier NOT NULL PRIMARY KEY,   -- also used as MessageId for consumer de-duplication
    Type           varchar(200)     NOT NULL,
    Payload        nvarchar(max)    NOT NULL,
    CorrelationId  varchar(64)      NULL,
    OccurredAtUtc  datetime2(3)     NOT NULL,
    ProcessedAtUtc datetime2(3)     NULL,
    Attempts       int              NOT NULL DEFAULT 0,
    LastError      nvarchar(2000)   NULL
);
CREATE INDEX IX_OutboxMessage_Unprocessed ON dbo.OutboxMessage (OccurredAtUtc) WHERE ProcessedAtUtc IS NULL;
```

```csharp
// 1. Business change + outbox insert in one transaction (SaveChanges is atomic)
loan.Approve(user, clock.UtcNow);
db.OutboxMessages.Add(OutboxMessage.Create(new LoanApproved(loan.Id, loan.CustomerId, loan.Amount), correlationId));
await db.SaveChangesAsync(ct);

// 2. Relay
public sealed class OutboxRelay(IServiceScopeFactory scopes, ILogger<OutboxRelay> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<LoanDbContext>();
            var bus = scope.ServiceProvider.GetRequiredService<IMessagePublisher>();
            await using var tx = await db.Database.BeginTransactionAsync(ct);   // keeps the row locks until commit

            // UPDLOCK + READPAST lets several relay instances work without picking the same rows
            var batch = await db.OutboxMessages
                .FromSql($"SELECT TOP (50) * FROM dbo.OutboxMessage WITH (UPDLOCK, READPAST, ROWLOCK) WHERE ProcessedAtUtc IS NULL ORDER BY OccurredAtUtc")
                .ToListAsync(ct);

            foreach (var m in batch)
            {
                try { await bus.PublishAsync(m.Type, m.Payload, messageId: m.Id, m.CorrelationId, ct); m.ProcessedAtUtc = DateTime.UtcNow; }
                catch (Exception ex) { m.Attempts++; m.LastError = ex.Message; log.LogWarning(ex, "Outbox publish failed {Id}", m.Id); }
            }
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);    // small batches keep lock duration short
            if (batch.Count == 0) await Task.Delay(TimeSpan.FromSeconds(2), ct);
        }
    }
}
```

**Design considerations**
- **Ordering:** publish in `OccurredAtUtc` order. If strict per-aggregate ordering is required, process per aggregate sequentially.
- **Latency:** polling adds a small delay (seconds). Alternatives include **Change Data Capture** (SQL Server CDC + Debezium) to stream outbox rows.
- **Cleanup:** delete or archive processed rows regularly (batched deletes, Part 3 Q117).
- **Monitoring:** alert on old unprocessed rows (the relay is stuck or the broker is down).
- **Libraries:** MassTransit, NServiceBus, Wolverine, and CAP have built-in outbox implementations.
- **The inbox pattern (Q188) is the consumer-side counterpart.** Together they give effectively-once processing.

---

### 190. What is eventual consistency?

**Eventual consistency** means that after an update, different parts of a distributed system **may temporarily show different data**, but if no new updates occur, **all parts converge to the same state** after some time (usually milliseconds to seconds, sometimes longer during failures).

It contrasts with **strong (immediate) consistency**, where every read after a write sees that write, as with a single SQL Server transaction.

**Why accept it?** In distributed systems, the **CAP theorem** says that during a network partition you must choose between consistency and availability. **PACELC** adds that even without partitions you trade **latency vs consistency**. Messaging-based integration across services or systems accepts eventual consistency in exchange for **availability, decoupling, and scalability**.

**Examples in a loan system**
- A repayment is posted in the Loan service. The **Customer portal read model** shows the new balance about 2 seconds later.
- A loan is approved. The **accounting/GL** entry is created by a consumer a few seconds later.
- The **reporting database / data warehouse** is updated hourly or nightly. Reports are explicitly "as of" a time.

**How to design for it**
- **Decide where strong consistency is mandatory.** Within an aggregate and within one service's database (balance and installment updates), use ACID transactions. Across services and integrations, eventual consistency is acceptable.
- **Make intermediate states explicit:** `DisbursementPending`, `PaymentProcessing`. The UI shows "Processing" instead of pretending the operation is complete.
- **Read-your-own-writes:** after a command, return the updated state from the write side, or have the UI optimistically display the change, so users are not confused by stale read models.
- **Reliable propagation:** outbox + idempotent consumers + retries, so convergence actually happens.
- **Detect divergence:** **reconciliation jobs** compare systems (loan system vs core banking vs GL) and raise exceptions for operations teams. In banking, reconciliation is a standard control, not an afterthought.
- **Timeouts and compensations** for steps that never complete (sagas, Q192).

**Interview point:** eventual consistency is a **business decision as much as a technical one**. Ask the business whether it is acceptable for the customer's SMS to arrive 30 seconds after approval (usually yes), or for the available balance to lag behind a withdrawal (usually no).

---

### 191. How do you handle partial failure in a multi-step business workflow?

**Scenario: loan disbursement**
1. Validate and mark the loan `DisbursementPending` (loan DB)
2. Register a lien on the collateral (collateral module / external land registry)
3. Credit the customer's account via the core banking system (external)
4. Post GL entries (accounting)
5. Generate the repayment schedule; mark the loan `Disbursed`
6. Notify the customer (SMS/email)

Step 3 may succeed and step 4 may fail, or step 3 may **time out with an unknown result**. A single database transaction cannot span these systems.

**Approach**

**1. Model the workflow as an explicit, persisted state machine.** Store the workflow state (`Pending → LienRegistered → Credited → GlPosted → Completed`, plus `Failed`/`Compensating`/`ManualReview`) in the database. After a crash, the workflow **resumes from the last completed step** instead of starting again or being forgotten.

**2. Make every step idempotent** with a stable reference (for example `DisbursementId` + step name) passed to external systems. Re-executing a step after a crash does not duplicate it.

**3. Classify failures and respond differently**
| Failure type | Example | Response |
|---|---|---|
| **Transient** | Timeout, 503, deadlock | Retry with exponential backoff (bounded) |
| **Unknown outcome** | Core banking call timed out | **Do not retry blindly.** Status enquiry using the transaction reference, then continue or compensate |
| **Business rejection** | Account frozen, lien refused | Stop; run **compensating actions** for completed steps; mark `Failed` with a reason |
| **Persistent technical failure** | Retries exhausted | Park the workflow in **ManualReview**; alert operations |

**4. Compensation instead of rollback:** undo completed steps with business operations, such as releasing the lien, posting a **reversal** transaction (never deleting financial records), and setting the loan back to `Approved`. Compensations must themselves be idempotent and retryable.

**5. Order steps to minimize compensation:** do **validations and reservations first**, and **irreversible actions last**. The step that cannot be undone (the money transfer) is the *pivot*. After it, the remaining steps should be **retriable until they succeed** (GL posting, schedule generation, notification), not compensated.

**6. Timeouts and monitoring:** detect workflows stuck in an intermediate state beyond an SLA (for example, `Credited` for more than 15 minutes without `GlPosted`). Alert, and provide an **operations screen** to view the step history, retry a step, or trigger compensation with an audit trail.

**7. Reconciliation as a safety net:** a daily reconciliation between the loan system, core banking, and the GL catches anything the workflow missed.

**8. User communication:** the API returns `202 Accepted` with a status resource. The UI shows "Disbursement in progress" rather than a false success or failure.

This is the **Saga pattern** applied in practice (Q192).

---

### 192. What is the Saga Pattern?

A **saga** is a way to manage a **business transaction that spans multiple services or systems** without a distributed (2PC) transaction. It is a **sequence of local transactions**. Each one updates a single service or system and triggers the next step. If a step fails, the saga executes **compensating transactions** to semantically undo the preceding steps. (The concept was introduced by Garcia-Molina and Salem in 1987 for long-lived database transactions.)

Part 4, Q159 introduced sagas as the answer to cross-service transactions. This answer focuses on **design details**.

**Coordination styles**
| | Choreography | Orchestration |
|---|---|---|
| Control | Decentralized: each service reacts to events and emits new ones | Central **orchestrator** sends commands and tracks state |
| Visibility | Flow spread across services; hard to see the whole process | Whole flow in one place; easy to monitor ("where is disbursement 881?") |
| Coupling | Services coupled to each other's events | Services coupled to the orchestrator's commands |
| Best for | Simple flows with 2–4 steps | Complex, long-running, business-critical flows (most banking workflows) |
| Risk | Cyclic dependencies, "event spaghetti" | The orchestrator becoming a "god service" with business logic of other services |

**Types of saga steps** (Chris Richardson's terminology; useful for a senior-level answer)
- **Compensatable transactions:** can be undone (reserve funds → release reservation).
- **Pivot transaction:** the go/no-go point. Once it succeeds, the saga will run to completion (the actual money transfer).
- **Retriable transactions:** after the pivot, guaranteed to eventually succeed with retries (GL posting, notification).

**Orchestrated saga: persisted state (framework-neutral sketch)**
```csharp
public sealed class DisbursementSaga               // stored in its own table, updated in the same transaction as the outbox messages it sends
{
    public Guid Id { get; init; }                   // correlation id, also used as the external transaction reference
    public int LoanId { get; init; }
    public DisbursementState State { get; private set; } = DisbursementState.Started;
    public byte[] RowVersion { get; private set; } = default!;   // concurrency: two events for one saga must not race

    public IEnumerable<object> Handle(LienRegistered _)  { State = DisbursementState.LienRegistered; yield return new CreditCustomerAccount(Id, LoanId); }
    public IEnumerable<object> Handle(AccountCredited _) { State = DisbursementState.Credited;       yield return new PostDisbursementGl(Id, LoanId); }
    public IEnumerable<object> Handle(GlPosted _)        { State = DisbursementState.Completed;      yield return new LoanDisbursed(LoanId); }

    public IEnumerable<object> Handle(AccountCreditRejected e)       // business failure before the pivot → compensate
    {
        State = DisbursementState.Compensating;
        yield return new ReleaseLien(Id, LoanId, e.Reason);
    }
}
```
MassTransit (`MassTransitStateMachine<TState>`), NServiceBus sagas, and Azure Durable Functions provide this infrastructure: state persistence, correlation, timeouts, and concurrency.

**Design challenges**
- **Lack of isolation:** other transactions can see intermediate states (the loan is `DisbursementPending`). Counter this with **semantic locks** (status flags that block conflicting operations), reread values before acting, and commutative updates.
- **Compensations are business operations, not technical rollbacks.** An SMS cannot be "unsent". Send a correction instead. Money transfers are reversed with new entries.
- **Timeouts:** schedule a timeout message ("if no `AccountCredited` within 10 minutes → status enquiry / manual review").
- **Idempotency and duplicates:** every saga step handler and every participant must tolerate duplicate messages.
- **Observability:** persist step history with timestamps and correlation IDs, and expose an operations dashboard.

---

### 193. How would you integrate two independently deployed .NET applications?

**Example:** the Loan Management System (LMS) must exchange data with a separate Customer/KYC application owned by another team.

**1. Choose the integration style based on the need**
| Style | Use when | .NET tooling |
|---|---|---|
| **REST/HTTP API** | Request/response; the caller needs data now (get KYC status) | ASP.NET Core Web API, typed `HttpClient`, OpenAPI-generated clients (NSwag, Kiota) |
| **gRPC** | Internal, high-performance, strongly typed service-to-service calls | `Grpc.AspNetCore`, `.proto` contracts (needs HTTP/2) |
| **Asynchronous messaging** | Notify about changes, decouple availability, workflows | RabbitMQ / Azure Service Bus with MassTransit or the SDKs, outbox |
| **Webhooks** | Push notifications to external/partner systems over HTTP | Signed callbacks (HMAC), retries, idempotency |
| **File/batch transfer** | Bulk data, end-of-day processes, legacy partners | SFTP + scheduled jobs (Hangfire/Quartz), staging tables, `SqlBulkCopy` |
| **Shared database** | **Avoid.** It couples schemas and deployments, and creates hidden dependencies | n/a (at most, read-only views for reporting, with an agreed contract) |

A common combination: **REST for queries + events for state changes.** For example, the LMS calls `GET /customers/{id}/kyc-status`, and the KYC app publishes `CustomerKycUpdated`, which the LMS consumes to update its local copy.

**2. Define and own the contract**
- **OpenAPI** specification (or `.proto` files, or message contracts in a shared NuGet package of DTOs only). Never share domain or EF entity assemblies.
- **Versioning and backward compatibility** rules (Q169). Use **consumer-driven contract tests** (for example Pact) so a provider change that breaks the consumer fails CI.

**3. Security**
- Service-to-service authentication: **OAuth 2.0 client credentials** (JWT with audience and scopes), or **mTLS** within the network. Use an API key only for simple internal cases.
- Least privilege: scopes such as `kyc.read`. Network restrictions (private endpoints, firewall rules). Secrets in a vault.

**4. Resilience**
- Typed `HttpClient` via `IHttpClientFactory` with **timeouts, retries (idempotent calls only), and a circuit breaker** (Q174, Q175).
- **Graceful degradation:** if KYC is down, show "KYC status unavailable" and block only the steps that truly need it. Use cached or replicated data where acceptable.
- Messaging: outbox, idempotent consumers, and a DLQ (Q187–Q189).

```csharp
builder.Services.AddHttpClient<IKycClient, KycClient>(c =>
    {
        c.BaseAddress = new Uri(builder.Configuration["Kyc:BaseUrl"]!);
        c.DefaultRequestHeaders.Add("Accept", "application/json");
    })
    .AddHttpMessageHandler<ClientCredentialsTokenHandler>()     // attaches a cached OAuth access token
    .AddStandardResilienceHandler();

public sealed class KycClient(HttpClient http) : IKycClient
{
    public async Task<KycStatus?> GetStatusAsync(int customerId, CancellationToken ct)
    {
        using var resp = await http.GetAsync($"api/v1/customers/{customerId}/kyc-status", ct);
        if (resp.StatusCode == HttpStatusCode.NotFound) return null;
        resp.EnsureSuccessStatusCode();
        return await resp.Content.ReadFromJsonAsync<KycStatus>(cancellationToken: ct);
    }
}
```

**5. Observability:** propagate **correlation/trace IDs**. ASP.NET Core and `HttpClient` propagate the W3C `traceparent` header automatically, and OpenTelemetry provides end-to-end distributed tracing. Log the dependency name, latency, and status, and add **health checks** for dependencies.

**6. Deployment independence:** each app deploys on its own schedule. Configuration (URLs, credentials) is per environment. Integration tests run against a **stub/mock server** (WireMock.Net) in CI, and smoke tests run in staging.

---

### 194. How would you design a reliable integration between a loan-management system and an external banking system?

**Context:** the LMS must interact with the bank's **core banking system (CBS)** to open loan accounts, **disburse** funds to customer accounts, **collect repayments** (auto-debit), and **reconcile** balances. The CBS is owned by another team or vendor, may use REST, SOAP, ISO 8583/ISO 20022, or file exchange, and has its own downtime windows, cut-off times, and rate limits. Errors mean **real money**.

**1. Architecture: isolate the integration behind an anti-corruption layer**
```
LMS (Loan domain) ──commands/events──► CBS Integration Adapter (ACL) ──► Core Banking (REST/SOAP/ISO/files)
       ▲                                       │
       └──────── results/events ◄──────────────┘   + Integration DB: requests, statuses, audit, reconciliation
```
- The adapter translates LMS concepts to CBS formats and codes, so CBS details never leak into the loan domain.
- All CBS calls go through **one component**. That makes it the single place for security, retries, logging, throttling, and the circuit breaker.

**2. Every financial request is a persisted, uniquely referenced transaction**
```sql
CREATE TABLE integration.CbsTransaction
(
    Id               bigint IDENTITY PRIMARY KEY,
    TransactionRef   varchar(35)    NOT NULL UNIQUE,   -- sent to CBS; the idempotency key on both sides
    LoanId           int            NOT NULL,
    Type             varchar(20)    NOT NULL,          -- Disbursement / Repayment / Reversal
    Amount           decimal(18,2)  NOT NULL,
    Status           varchar(20)    NOT NULL,          -- Pending, Sent, Succeeded, Failed, Unknown, ManualReview
    CbsReference     varchar(50)    NULL,
    Attempts         int            NOT NULL DEFAULT 0,
    LastError        nvarchar(1000) NULL,
    CreatedAtUtc     datetime2(3)   NOT NULL,
    UpdatedAtUtc     datetime2(3)   NOT NULL,
    RowVersion       rowversion
);
```
- The record is created **in the same transaction as the business change** (outbox principle), so no request is ever lost.
- A **unique `TransactionRef`** sent with every request lets the CBS reject duplicates. If the CBS does not support idempotency, the adapter must **always enquire before resending**.

**3. Status state machine, including the "unknown" outcome**
```
Pending ──send──► Sent ──success──► Succeeded
                   │  ──business reject──► Failed  (compensate in LMS: loan back to Approved, notify officer)
                   └──timeout / 5xx / connection reset──► Unknown ──status enquiry(TransactionRef)──► Succeeded | Failed | (still unknown → retry enquiry → ManualReview)
```
- **Never blindly resend a disbursement after a timeout.** Query the CBS status first. This single rule prevents most duplicate-payment incidents.
- Only after the CBS confirms "not found" (and outside any in-flight processing window) is it safe to resend with the **same** `TransactionRef`.

**4. Resilience**
- Asynchronous processing via a queue/outbox worker, so CBS slowness does not block loan officers. The UI shows "Disbursement in progress".
- **Timeouts** per operation, **retries with exponential backoff and jitter** for enquiries and idempotent calls, and a **circuit breaker** when the CBS is down. Queue work during CBS maintenance windows and **respect cut-off times** and banking holidays (value dates).
- **Throttling** to stay within CBS rate limits, especially for end-of-day bulk repayment collection.

**5. Security**
- **mTLS** and/or OAuth 2.0 client credentials, IP allowlisting, and private network connectivity (VPN/private link).
- **Message signing** (HMAC or digital signatures) where the CBS supports it, plus validation of responses and callbacks.
- Secrets and certificates in a vault, with **rotation procedures and expiry monitoring** (expired certificates are a classic outage cause).
- Least-privilege accounts. Mask account numbers in logs.

**6. Audit and compliance**
- Store **every request and response** (masked where required) with timestamps, user, and correlation ID in a tamper-evident, access-controlled **audit store** with defined retention.
- Use **maker-checker** for manual actions (manual retry, forced status change, reversal), with full audit.

**7. Reconciliation: the ultimate safety net**
- **Daily (or intraday) reconciliation** between LMS transactions and the CBS statement or extract file:
  - In LMS, not in CBS → investigate (failed, or an unknown that never completed)
  - In CBS, not in LMS → critical (money moved without an LMS record)
  - Amount or status mismatch → exception
- Exceptions go to an **operations work queue** with an SLA, and reports go to finance (see the `FULL OUTER JOIN` reconciliation query in Part 3, Q111).

**8. Observability and operations**
- Dashboards: transactions per status, `Unknown`/`ManualReview` counts, age of the oldest pending transaction, CBS latency and error rates, circuit breaker state.
- **Alerts**: any `Unknown` older than X minutes, DLQ messages, reconciliation breaks, certificate expiry.
- An **operations console**: search by loan, `TransactionRef`, or CBS reference; view the message history; trigger an enquiry; escalate.

**9. Testing and change management**
- A CBS **sandbox/UAT** environment, a **simulator** (WireMock.Net) for timeouts, duplicates, partial failures, and slow responses in automated tests, and **contract tests** for message formats.
- Failure drills: what happens if the CBS is down for 2 hours at month end?
- Versioned contracts and coordinated release plans with the CBS team or vendor.

**Interview delivery:** summarize as **"isolate (ACL) → persist and uniquely reference every transaction → handle unknown outcomes with enquiry, not blind retry → asynchronous with resilience → secure and audit → reconcile daily → monitor and give operations tools."** If you have worked on loan disbursement or repayment flows in LOAMS/XmartCredit, connect this to the real integration points you handled, and describe only what you actually did.

---

## Interview delivery tips
- For REST questions, combine **HTTP semantics** (methods, status codes, idempotency) with **ASP.NET Core implementation details** and **security**. Interviewers want both.
- In financial contexts, mention **idempotency keys, unique transaction references, and "timeout ≠ failure"** whenever retries or duplicates come up.
- For messaging questions, structure answers around **delivery guarantees (at-least-once) → idempotent consumers → retries/DLQ → outbox → monitoring**.
- Be clear about which tools you have used in production (REST APIs, SQL Server, jQuery integrations) and which you have studied (RabbitMQ, MassTransit, sagas). Design reasoning is valuable even without production experience.

---

## Question coverage checklist

**Section 11 – REST API development (165–180)**
- [x] 165 – What makes an API RESTful
- [x] 166 – GET, POST, PUT, PATCH, DELETE
- [x] 167 – Idempotency
- [x] 168 – HTTP status codes 200, 201, 204, 400, 401, 403, 404, 409, 500
- [x] 169 – API versioning
- [x] 170 – Securing an API
- [x] 171 – JWT vs API key authentication
- [x] 172 – Request validation
- [x] 173 – Rate limiting
- [x] 174 – API timeouts
- [x] 175 – Retry with exponential backoff
- [x] 176 – Preventing duplicate API requests
- [x] 177 – Pagination, filtering, and sorting
- [x] 178 – Large file uploads
- [x] 179 – Generic API response structure
- [x] 180 – Logging requests/responses without sensitive data

**Section 12 – Integration and distributed systems (181–194)**
- [x] 181 – Synchronous vs asynchronous communication
- [x] 182 – RabbitMQ
- [x] 183 – Message broker
- [x] 184 – MassTransit
- [x] 185 – Queue vs topic
- [x] 186 – Consumer failure during processing
- [x] 187 – Dead-letter queue
- [x] 188 – Preventing duplicate message processing
- [x] 189 – Outbox Pattern
- [x] 190 – Eventual consistency
- [x] 191 – Partial failure in a multi-step workflow
- [x] 192 – Saga Pattern
- [x] 193 – Integrating two independently deployed .NET applications
- [x] 194 – Reliable integration between a loan-management system and an external banking system

**Total: 30 questions (165–194). No questions omitted.**
