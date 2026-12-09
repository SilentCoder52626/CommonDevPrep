# Part 7 – Performance Optimization and Production Troubleshooting: Interview multiple-choice questions

### Q229

**Question:** The `GET /loans/{id}/details` endpoint takes about 10 seconds in production but 300 ms on your machine. Nothing obvious changed. What is the best first step?

- [ ] Add `IMemoryCache` around the whole endpoint, since caching will hide whatever is slow
- [x] Measure where the time goes per layer (APM traces, per-phase timings, dependency durations)
- [ ] Scale the App Service plan up a tier, since production hardware under real load is usually the bottleneck
- [ ] Rewrite the EF Core queries as stored procedures, because the database is the usual cause

**Explanation:** The principle is to measure before you change anything: find out whether the time goes to the database, an external call such as the credit bureau, CPU, thread pool starvation or a cold start. Caching or rewriting queries before you know the bottleneck may fix nothing and hide the real cause.

### Q230

**Question:** Query Store shows two candidates. Query A averages 5 seconds and runs once a day for a report. Query B averages 50 ms and runs 2 million times a day for loan lookups. Which should usually be looked at first to reduce overall server load?

- [ ] Query A, because the average duration is what ranks queries by impact
- [ ] Query A, because queries above one second always cause blocking for other sessions
- [x] Query B, because its total CPU and reads across all executions are far higher
- [ ] Neither, because queries under 10 seconds do not show up in Query Store

**Explanation:** Rank by total impact (execution count multiplied by cost), not only by average duration. Query B uses about 100,000 seconds of elapsed time a day against Query A's 5 seconds, so a small gain on B saves much more.

### Q231

**Question:** Which data in a loan-management system is the best candidate for an application cache with a one-hour TTL?

- [x] The list of active branches and loan products shown in dropdowns
- [ ] The outstanding balance shown before a teller posts a repayment
- [ ] The approval status of a loan that is currently in the workflow
- [ ] The available overdraft limit that is checked during each disbursement

**Explanation:** Good cache candidates are read often, change rarely and are expensive to produce, like reference data. Balances, approval status and limits are transactional data: a stale value there can lead to a wrong financial decision.

### Q232

**Question:** A loan API runs on three load-balanced servers and caches loan products in `IMemoryCache`. An admin updates a product's interest rate, and the code calls `cache.Remove("product:HL01")`. What do users see next?

- [ ] Every server sees the new rate, because `IMemoryCache` keeps all instances in sync
- [ ] Every server sees the new rate after the next app pool recycle, but not before
- [ ] No server sees the new rate until the TTL expires, because `Remove` is only queued for the next compaction
- [x] Only the updating server reloads it; the others keep the old rate until their entries expire

**Explanation:** `IMemoryCache` lives inside each process, so invalidating it on one server does nothing to the others. Use a distributed cache, `HybridCache` with a backplane or invalidation messages, or short TTLs when you need the same data on every server.

### Q233

**Question:** A developer runs `KEYS loanapi:*` against the production Redis instance to find cached products. Why is this a problem?

- [ ] `KEYS` deletes the matching keys after returning them, so the cache is emptied
- [x] Commands run mostly on one thread, so a full keyspace scan blocks all other clients
- [ ] `KEYS` only works when persistence is off, so it fails on a server that uses AOF
- [ ] `KEYS` returns keys from the primary only, so the result silently misses keys held on the replicas

**Explanation:** Redis runs commands mostly on one thread, so a slow O(N) command like `KEYS *` stalls all clients. Use `SCAN`, which walks the keyspace in small steps. `KEYS` is read-only and does not delete anything.

### Q234

**Question:** A service updates a loan product and has to invalidate its distributed cache entry. Which order is safest?

- [ ] Remove the cache key, then call `SaveChangesAsync`, so no reader can see the old cached value
- [ ] Update the cache with the new value first, then save to the database, so the cache is never empty
- [x] Call `SaveChangesAsync` first, then remove the cache key, and keep a TTL as a safety net
- [ ] Skip removal and rely only on sliding expiration, since it resets whenever the data changes

**Explanation:** If you remove the key first, a concurrent request can reload the old row into the cache before the commit, and that stale value then stays cached. Commit first, then invalidate; a TTL limits the damage from the races that remain. Sliding expiration resets on reads, not on data changes.

### Q235

**Question:** A hot cache entry with all interest rate tables expires at 10:00 during peak load, and 500 concurrent requests all run the expensive SQL query to rebuild it. Which change directly prevents this?

- [x] A single-flight rebuild where one caller runs the factory and the rest await it, as `HybridCache` does
- [ ] Switching from `cache.Set` to `IMemoryCache.GetOrCreateAsync`, which only lets one caller run the factory
- [ ] Making the TTL much longer so the entry expires less often, which removes the stampede risk for this key
- [ ] Moving from absolute to sliding expiration so busy keys expire at random times

**Explanation:** The fix is request coalescing: only one caller rebuilds the key. `HybridCache` and Output Caching do this for you. `IMemoryCache.GetOrCreateAsync` is not stampede-safe, because concurrent callers can all run the factory, and a longer TTL only makes the stampede happen less often.

### Q236

**Question:** A legacy MVC page loads 50,000 loans with customers and collateral into a grid, takes 20 seconds and freezes the browser. Which change gives the biggest improvement?

- [ ] Add `AsNoTracking()` to the existing query and keep returning all rows to the grid
- [ ] Turn on gzip compression so the 50,000-row payload is smaller on the wire
- [ ] Load all rows once into `IMemoryCache` and page through them in memory on the server
- [x] Page, filter and project in SQL, returning about 50 DTO rows per request

**Explanation:** The real problem is that the page loads far more data than any user can read. Paging and filtering in SQL with a narrow projection cuts database, network, server and DOM cost all at once. `AsNoTracking` and compression help only a little, and caching 50,000 entities uses a lot of memory and goes stale.

### Q237

**Question:** A repayment-history API uses `OFFSET/FETCH` ordered by `PaymentDate DESC`. While users page through it, new repayments keep arriving. What problem will they likely see, and what fixes it?

- [ ] Nothing changes, because `OFFSET` pins a snapshot of the result for the session
- [x] Rows shift between pages (duplicates or skips); keyset paging on `(PaymentDate, Id)` fixes it
- [ ] Deep pages return an error once the offset passes the table's index depth; a bigger page size fixes it
- [ ] Rows shift between pages, so duplicates or skipped rows appear; adding `NOLOCK` to the query fixes it

**Explanation:** Offset paging recounts from the top every time, so inserts move rows across page boundaries. Keyset (cursor) paging with a unique tie-breaker is stable under inserts and stays fast on deep pages. `NOLOCK` changes locking behaviour, not which rows fall on which page.

### Q238

**Question:** What is the main problem with this code, and what is the right fix?

```csharp
foreach (var r in repayments)
    r.LoanNumber = (await db.Loans.FindAsync(r.LoanId))!.LoanNumber;
```

- [ ] `FindAsync` ignores the change tracker, so swap it for `FirstOrDefaultAsync`
- [ ] Awaiting inside a loop deadlocks, so start all the tasks and use `Task.WhenAll`
- [x] One round trip per loan; load all IDs in one `Contains` query into a dictionary
- [ ] It loads full entities, so add `AsNoTracking()` before `FindAsync` to remove the extra queries

**Explanation:** This is the query-in-a-loop (N+1) pattern: one database call for every untracked loan. Collect the distinct IDs, load them in one `WHERE Id IN (...)` query and look them up in memory. A `DbContext` does not support parallel queries, so `Task.WhenAll` on one context would throw, and `FindAsync` does check the change tracker first.

### Q239

**Question:** Under month-end load the loan API logs: *"Timeout expired. The timeout period elapsed prior to obtaining a connection from the pool."* SQL Server CPU is low. What is the most likely cause and the right fix?

- [ ] The default pool of 10 connections is too small for month-end traffic; raise `Max Pool Size` to 1,000
- [ ] SQL Server ran out of worker threads; turn off pooling with `Pooling=false`
- [ ] EF Core opens one connection per `DbContext` for its whole life; switch to `AddDbContextPool`
- [x] Connections are leaked or held too long; fix the missing disposal or slow transactions

**Explanation:** The default `Max Pool Size` is 100, and running out of it usually means connections are not returned quickly enough. Raising the limit hides the leak and can overload SQL Server. `DbContextPool` pools context instances, which is not the same as ADO.NET connection pooling.

### Q240

**Question:** An IIS-hosted loan API's memory grows steadily over two days under constant load until the app pool recycles. Which approach best finds the cause?

- [x] Take two heap snapshots hours apart, diff the growing types, then follow their GC roots
- [ ] Call `GC.Collect()` on a timer; if memory then drops, the leak is fixed
- [ ] Look at the CPU flame graph in `dotnet-trace` for the method that allocates the most memory per request
- [ ] Raise the app pool's private memory limit, since steady growth is normal Gen 2 behaviour

**Explanation:** A managed leak means objects are still reachable from a root, such as a static collection, an event subscription or a captive `DbContext`. Comparing snapshots shows what grows, and `gcroot` shows what holds it. Forcing a GC cannot free reachable objects, and allocation hotspots are not the same as retention.

### Q241

**Question:** A scoped service receives `LoanDbContext` through constructor injection. A developer adds `public void Dispose() => _db.Dispose();` to the service "to avoid leaks". What is the problem?

- [ ] Nothing; every class that holds an `IDisposable` field must dispose it in its own `Dispose`
- [x] The service does not own the context; the container disposes it when the scope ends
- [ ] `DbContext` does not implement `IDisposable`, so the call fails to compile
- [ ] The service must also add a finalizer that calls `Dispose`, or the context is never released

**Explanation:** The rule is to dispose what you create, not what you are given. The container disposes services it created when the scope ends, and disposing an injected context early breaks any other component in the same scope that shares it. A finalizer is only for types that directly own unmanaged resources.

### Q242

**Question:** In an ASP.NET Core action with default settings, what happens when this code runs?

```csharp
using var writer = new StreamWriter(Response.Body);
await writer.WriteLineAsync("LoanNumber,Outstanding");
// end of action: writer is disposed here
```

- [ ] It works, because `using` on a `StreamWriter` calls `DisposeAsync` automatically inside `async` methods
- [ ] It works, but the CSV header is lost because `Dispose` does not flush buffered data
- [ ] It fails to compile, because `using` declarations cannot be used in `async` methods
- [x] `Dispose` flushes synchronously, which throws because sync I/O is disallowed by default

**Explanation:** A plain `using` always calls the synchronous `Dispose()`, and here that flushes buffered text to `Response.Body` synchronously. Kestrel sets `AllowSynchronousIO = false` by default, so this throws `InvalidOperationException`. `await using` calls `DisposeAsync` and flushes asynchronously.

### Q243

**Question:** A nightly EOD interest job shows `time-in-gc` above 30% and frequent Gen 2 collections. The profiler shows that it builds a 40 MB `MemoryStream` and a large concatenated `string` for every branch report. Which explanation and fix fit best?

- [x] Buffers of 85 KB or more go to the LOH, collected only in Gen 2; stream or pool them
- [ ] Gen 0 is too small; set `GCSettings.LatencyMode` to `Batch` so large objects stay in Gen 0
- [ ] Server GC causes the pauses; switch to Workstation GC so allocations become cheaper
- [ ] The GC is not running often enough; call `GC.Collect()` after each branch to free the buffers

**Explanation:** Objects of 85,000 bytes or more are allocated on the Large Object Heap, which is collected only with Gen 2 and is not compacted by default. Large per-report buffers therefore drive expensive full GCs. Streaming to the destination, `ArrayPool<byte>` or `RecyclableMemoryStream` remove the allocations instead of hiding them.

### Q244

**Question:** A legacy ASP.NET MVC 5 dashboard fires six AJAX calls at once on page load, but in the Network panel they finish one after another, even though each action takes only 200 ms on the server. What is the most likely cause?

- [ ] Browsers allow only one XHR per origin at a time when the site uses HTTP/1.1
- [ ] IIS processes one request per app pool at a time unless a web garden is configured
- [x] Read/write session state locks the session, so requests from the same user run one at a time
- [ ] jQuery queues `$.ajax` calls one after another by default unless `async: true` is set on each call

**Explanation:** Classic ASP.NET takes an exclusive lock on read/write session state, so concurrent requests from one session wait for each other. Mark such controllers `[SessionState(SessionStateBehavior.ReadOnly)]` or `Disabled`. Browsers allow about six connections per host over HTTP/1.1, and jQuery requests are asynchronous by default.

### Q245

**Question:** A partial view contains an inline `<script>` that initialises a date picker. It is loaded with `$('#panel').load('/Loan/Details/5 #summary')`. The HTML appears but the date picker never initialises. Why?

- [ ] `.load()` never runs scripts in the response; call `$.getScript` afterwards
- [x] With a selector after the URL, jQuery inserts only that fragment and drops scripts
- [ ] The `#summary` selector turns the request into a POST, and POST responses are not run
- [ ] Inline scripts run before insertion, so the date picker element does not exist yet

**Explanation:** Without a selector, `.load()` runs the scripts in the response as it inserts them. With a selector it inserts only the matched fragment and drops the scripts. Only a data object as the second argument turns `.load()` into a POST.

### Q246

**Question:** The Network panel shows the `/loans/search` AJAX call finished in 180 ms, yet the page stays frozen for about 4 seconds afterwards. The response builds a 5,000-row table and initialises DataTables and Select2 on every row. What is happening?

- [ ] The response is still being downloaded in the background after the network timing finished
- [ ] The browser runs AJAX callbacks on a worker thread, which competes with the UI thread
- [ ] The server keeps the HTTP connection open, so the browser waits for it to close
- [x] Long main-thread tasks (parsing, layout, plugin set-up) block input until they end

**Explanation:** The work after the response (DOM insertion, style and layout, and plugin initialisation) runs on the single main thread and creates long tasks that block clicks and typing. The Performance panel shows them. Fix it with server-side paging, lazy initialisation and building the DOM in one step.

### Q247

**Question:** A legacy page upgraded from jQuery 1.12 to jQuery 3.x now throws an error on `$(window).load(function () { equalizeCardHeights(); });`. What is the correct fix?

- [x] Use `$(window).on('load', fn)`, because jQuery 3 removed the `.load()` event shorthand
- [ ] Use `$(document).on('ready', fn)`, which fires after the images have loaded
- [ ] Use `$(fn)`, because document ready waits for images and stylesheets in jQuery 3
- [ ] Keep `$(window).load(fn)` but move it inside `$(fn)` so it is registered after the DOM is ready

**Explanation:** In jQuery 3, `.load()` means only the AJAX method, so the event shorthand must become `.on('load', ...)`. Document ready fires when the DOM is parsed, before images load, so code that measures card heights belongs in window load. `$(document).on('ready')` was removed in 3.0.

### Q248

**Question:** A loan search box sends `$.getJSON` on every `input` event. Results sometimes show matches for "KTM-10" while the box contains "KTM-1023". What fixes both the request volume and the wrong results?

- [ ] Use `async: false` so each request finishes before the next keystroke is handled
- [ ] Disable the input while each request is in flight, then enable it again in `.always()`
- [x] Debounce the input about 300 ms and abort the previous jqXHR before sending a new one
- [ ] Cache each response by term in an object so repeated terms skip the server

**Explanation:** Debouncing cuts requests to one per pause in typing, and aborting the earlier request stops an older, slower response from overwriting newer results. Synchronous XHR freezes the UI, and disabling the box makes typing unusable. Caching does not stop out-of-order responses.

### Q249

**Question:** A DataTables grid binds its "View" buttons in document ready with `$('#loanTable .btn-view').on('click', viewLoan)`. The buttons on page 1 work, but after the user moves to page 2 they do nothing. What is the best fix?

- [ ] Bind the handler again in the DataTables `drawCallback` after every redraw
- [x] Use one delegated handler: `$('#loanTable').on('click', '.btn-view', viewLoan)`
- [ ] Move the binding from document ready to `$(window).on('load', ...)` so all pages exist
- [ ] Use `$(document).on('click', '.btn-view', viewLoan)` inside `drawCallback`

**Explanation:** Direct binding attaches handlers only to elements that exist at that moment, and DataTables creates new row elements when it redraws. A delegated handler on the stable table catches the clicks as they bubble up from current and future rows. Binding again on every draw, or adding a document handler on every draw, stacks up duplicate handlers.

### Q250

**Question:** Which statement about these jQuery event methods is correct?

- [ ] `.click(handler)` is delegated to `document`, so it also works for rows added later
- [ ] `.delegate()` is the recommended API in jQuery 3, and `.on()` is its deprecated alias
- [ ] `.on('click', handler)` and `.on('click', '.btn', handler)` both bind directly to the matched elements
- [x] `.click()` with no arguments triggers a click, and `.delegate()` is deprecated

**Explanation:** `.on()` is the unified API, and it delegates only when you pass a selector. `.click(handler)` is shorthand for direct binding, and `.click()` with no arguments triggers the event. `.delegate()` has been deprecated since jQuery 3.0, and the always-on-`document` `.live()` was removed in 1.9.

### Q251

**Question:** A view has `<button onclick="calculateEmi()">`, and `loan.js` is included and returns 200 with the expected content. Clicking the button gives `ReferenceError: calculateEmi is not defined`. `loan.js` contains:

```javascript
$(function () {
    function calculateEmi() { /* ... */ }
});
```

- [x] The function is local to the ready callback, so `onclick` cannot see it
- [ ] The ready callback has not run yet, because document ready waits for all images
- [ ] Function declarations inside callbacks are hoisted to `window` only in strict mode
- [ ] The browser served a cached copy of the file, so the function is missing

**Explanation:** Inline `onclick` attributes look up names in global scope, but a function declared inside a callback is visible only in that callback. Expose it on purpose through a namespace such as `window.LoanApp`, or better, bind the handler in JavaScript. The Network check already rules out a stale or missing file.

### Q252

**Question:** A loan appraisal page has five tabbed grids and a customer Select2 with 40,000 `<option>` elements, and it takes about 9 seconds to become usable. Which combination targets the real cost?

- [ ] Put all grids in client-side DataTables mode and preload every tab up front, so switching tabs is instant
- [ ] Wrap each plugin initialisation in `setTimeout(fn, 0)` so the page paints first
- [x] Initialise grids on first tab view, page them on the server, and use AJAX-mode Select2
- [ ] Keep the current design and enable gzip on the page, because HTML size is the main cost

**Explanation:** The cost is loading and initialising data for hidden tabs and rendering tens of thousands of DOM nodes. Lazy tab initialisation, server-side processing and AJAX Select2 with `minimumInputLength` remove that work. `setTimeout` only moves the same long tasks to later, and gzip does not reduce the DOM or script cost.

### Q253

**Question:** For which grid is client-side pagination the better choice?

- [ ] The branch's loan list, about 80,000 loans and growing, with search by customer name
- [ ] The audit log of user actions, filtered by date range and user
- [ ] A customer search list where each officer may see only customers from their own branch
- [x] One loan's 24-installment repayment schedule, where users sort and filter instantly

**Explanation:** Client-side paging suits small, bounded data sets: it loads everything once and then sorts and filters instantly. Large or growing data, data that must be fresh, and access-controlled data belong on the server, because client-side paging sends every row to the browser.

### Q254

**Question:** After each AJAX refresh of a loan grid, this runs: `$('#btnApproveAll').on('click', approveAll);`. The button sits outside the refreshed area. Users report that one click sometimes submits three approvals. What is the cause and the fix?

- [ ] jQuery fires one click event per AJAX request still in flight; abort all the pending requests first
- [x] Handlers pile up on the persistent button; bind with `.off('click.grid').on('click.grid', fn)`
- [ ] The browser fires click for every child element of the button; use `e.stopPropagation()`
- [ ] `.on()` binds the handler once per matched element in the document; use `.one()` instead

**Explanation:** The button is never replaced, so each refresh adds another identical handler. Making the binding idempotent with a namespaced `.off().on()`, or binding once with delegation, fixes the multiple submissions and the slow growth in memory. `.one()` would stop the button from working after the first click.

### Q255

**Question:** On an MVC dashboard, Lighthouse reports a 6-second LCP. The LCP element is the main loan grid. The page renders an empty shell, then five AJAX calls build the grid, and TTFB is 2.8 seconds because the controller loads every widget's data. Which change helps LCP most directly?

- [x] Render the grid's first page in the initial HTML and load other widgets afterwards
- [ ] Add `loading="lazy"` to every image on the page so the browser downloads less up front
- [ ] Move all CSS to the end of `<body>` so it no longer blocks the first paint
- [ ] Load the grid's five AJAX calls with `async: false` so they finish before `window.onload`

**Explanation:** Both delays come from how the main content is produced: a slow controller adds to TTFB, and building the grid from AJAX after load adds render delay. Rendering the critical content in the first response and deferring the other widgets cuts both. Lazy-loading images does nothing for a grid, and moving CSS to the end causes unstyled flashes and layout shifts.

### Q256

**Question:** Uploading a loan document works locally but fails in production with `UnauthorizedAccessException` on `D:\LoanDocs\`. Which cause should you check first?

- [ ] The production SQL Server is missing the documents table migration
- [ ] The load balancer strips the `Content-Type` header from multipart requests
- [x] The IIS application pool identity has no write permission on that folder
- [ ] The production build was compiled for x86, so the 64-bit path is not found

**Explanation:** `UnauthorizedAccessException` on a file path points to file-system permissions. Locally the code runs as the developer's account, but in production it runs as the app pool identity (for example `IIS AppPool\LoanApi`), which needs explicit rights on the folder. The other options would produce different errors.

### Q257

**Question:** A `LoanCalculatorService` registered as a **singleton** throws `NullReferenceException` at random under load, and never in single-user testing. What is the most likely cause?

```csharp
private LoanProduct? _product;
public decimal Calculate(Loan loan)
{
    _product = loan.Product;
    return _product!.Rate * loan.Amount;
}
```

- [ ] `loan.Product` is lazy-loaded, and lazy loading works only in singletons
- [ ] The `!` operator throws at runtime when the compiler cannot prove the value is not null
- [ ] The GC sometimes collects `_product` between the two lines because it is nullable
- [x] Per-request state sits in a shared field that concurrent requests overwrite

**Explanation:** A singleton is shared by all requests, so one request can set `_product` to another loan's product, or to `null` when that loan's `Product` was not loaded, between the assignment and its use. Pass the data as parameters or use a scoped service. The `!` operator only silences the compiler warning and has no runtime effect.

### Q258

**Question:** The loan list endpoint starts throwing `SqlException` number -2, *"Execution Timeout Expired"*, every day around 17:00 while the EOD interest job runs. What should you check first?

- [ ] Whether the connection pool has run out at 17:00, and raise `Max Pool Size` to fix it
- [x] Blocking, via `sys.dm_exec_requests` (`blocking_session_id`, waits) during the incident
- [ ] Whether SQL Server is reachable, because -2 means the login did not finish in 15 seconds
- [ ] Nothing; set `CommandTimeout` to 0 for the whole application so queries never time out

**Explanation:** Error -2 is a command timeout: the query did not finish within 30 seconds. With the EOD job running at the same time, blocking by its long transactions is the prime suspect. Pool exhaustion and connection timeouts give different messages, and a global unlimited timeout only hides the problem while requests pile up.

### Q259

**Question:** A user says the "Loan Search" page is slow. In DevTools the `/api/loans/search` request shows 7.5 seconds of "Waiting for server response" and 40 ms of content download. The same call from Postman also takes about 7.5 seconds. What is the right next step?

- [x] Check the server trace for that request to see how much of the time is spent in SQL calls
- [ ] Profile the page in the Performance panel, since a long TTFB usually means JavaScript is blocking the request
- [ ] Turn on response compression, since the delay comes from transferring the payload
- [ ] Add a CDN in front of the API, since TTFB mostly measures network latency between the user's browser and the server

**Explanation:** A long TTFB that also shows up when you call the API directly rules out the frontend and payload size, so the time is spent on the server. Server traces then show whether it goes to the database, an external dependency or application code. Content download, the part compression helps, is only 40 ms.

### Q260

**Question:** A team adds `try { ... } catch (Exception ex) { _log.LogError(ex, "..."); throw; }` to every repository, service and controller method, and also has a global `IExceptionHandler`. What is the main problem?

- [ ] `throw;` resets the stack trace, so the global handler logs the wrong line
- [ ] The global handler will not run, because the exception was already logged once
- [x] One failure is logged several times, which floods logs and inflates alerts
- [ ] `LogError` with an exception parameter marks it handled, so the client gets 200 OK

**Explanation:** The rule is to log once, at the boundary: the global handler logs with full context and returns a generic ProblemDetails response with a trace ID. Logging and rethrowing at every layer creates duplicate entries for one failure. `throw;` keeps the original stack trace; only `throw ex;` resets it.

### Q261

**Question:** Deadlocks between repayment posting and schedule recalculation happen only at peak hours. The deadlock graphs show that posting updates `Repayment` then `LoanSchedule`, while recalculation updates `LoanSchedule` then `Repayment`. What is the root-cause fix?

- [ ] Add `WITH (NOLOCK)` to the statements in both procedures so neither of them takes locks any more
- [x] Use one table access order in both paths, and retry victims (error 1205) as a safety net
- [ ] Wrap both operations in a `TransactionScope` with default options so they run serializably
- [ ] Raise `CommandTimeout` so SQL Server waits longer instead of choosing a deadlock victim

**Explanation:** Taking locks in opposite orders is the classic cycle, and it appears only when the two transactions overlap, which happens at peak. A consistent access order removes the cycle. `NOLOCK` does not apply to the locks that updates take, and `TransactionScope` defaults to Serializable, which makes deadlocks more likely. A command timeout does not stop SQL Server's deadlock detection.

### Q262

**Question:** `w3wp.exe` for the loan app pool sits at 95% CPU, and support wants to recycle the app pool right away. What should you do first?

- [ ] Recycle immediately; the cause can be found later from the IIS logs
- [ ] Attach the Visual Studio remote debugger to production and step through the busy requests
- [ ] Raise the app pool's CPU limit so IIS stops throttling the process
- [x] Capture a few dumps seconds apart with ProcDump, then recycle and compare the hot stacks

**Explanation:** A recycle destroys the evidence, and IIS logs do not show what threads were doing. A few dumps taken seconds apart, analysed with `!runaway` and `clrstack`, show the same hot stack in each dump, such as an infinite loop, catastrophic regex backtracking or exception storms. Stepping through code in a live debugger freezes production.

### Q263

**Question:** Right after a Windows patch night, an ASP.NET Core app hosted in-process on IIS returns **HTTP 500.31** for every request. No code was deployed. What is the most likely cause?

- [x] The .NET runtime or Hosting Bundle the app targets is missing or mismatched on the server
- [ ] An unhandled exception in `Program.cs`, such as a missing configuration value, during startup
- [ ] The app took longer to start than the ANCM startup time limit allows after the reboot
- [ ] The application pool is set to 32-bit while the app was published for x64 only

**Explanation:** 500.31 means the ANCM could not find the native runtime dependencies, which typically happens when patching or reinstalling changes the installed runtime or Hosting Bundle. A startup exception is 500.30, a slow start is 500.37, and a bitness mismatch is 500.32.

### Q264

**Question:** You must rename `LoanEntry.CustName` to `CustomerName` in a production system that deploys to several servers with rolling updates and may need an application rollback. Which plan is safest?

- [ ] Run `sp_rename` and deploy the new app in the same release window, since a rename is metadata-only
- [ ] Apply the EF Core migration generated by renaming the property, without reviewing the script
- [x] Add `CustomerName`, dual-write, backfill in batches, switch reads, drop `CustName` later
- [ ] Restore last night's backup to a new database with the new column, then point the app at it

**Explanation:** Expand, migrate, contract keeps the old and new app versions working with the schema at every step, so a rolling deploy and an app rollback are both safe. An instant rename breaks every server still running the old code. EF can generate a rename as drop and add, which loses data. Restoring a backup loses the transactions written since it was taken.

### Q265

**Question:** A release that changed repayment allocation logic went live 40 minutes ago, and it posts wrong principal and interest splits. The release made only additive schema changes. Which response is best?

- [ ] Restore the database from the pre-release backup so the bad postings disappear along with the release
- [x] Redeploy the previous artifact, then correct affected repayments with audited reversals
- [ ] Keep the release live and write a hotfix, because rolling back an app is never safe once data has changed
- [ ] Roll back the application, then delete the wrong repayment rows directly in SQL to restore balances

**Explanation:** Additive schema changes mean version N-1 still runs, so rolling back the application quickly stops the damage. Data written by the faulty version is then corrected with traceable reversal transactions. Restoring a backup would wipe out 40 minutes of valid transactions, and deleting financial records breaks the audit trail.
