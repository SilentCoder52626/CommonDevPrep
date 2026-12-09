# Part 1 – C# and Advanced .NET: Interview multiple-choice questions

### Q1

**Question:** `Money` is a mutable `struct`; `LoanEntry` is a `class` with a `Money Principal` field. What does this print?

```csharp
var a = new Money { Amount = 500m, Currency = "NPR" };
var b = a;
b.Amount = 0m;
var loan1 = new LoanEntry { Principal = a };
var loan2 = loan1;
loan2.Principal.Amount = 0m;
Console.WriteLine($"{a.Amount} {loan1.Principal.Amount}");
```

- [x] `500 0`
- [ ] `0 0`
- [ ] `500 500`
- [ ] `0 500`

**Explanation:** `b = a` copies the struct, so `a` keeps 500. `loan2 = loan1` copies only the reference, so both variables see the same object, and its inline `Principal` field is changed to 0. Assigning `Principal = a` also copied the struct, so `a` is untouched by the last write.

### Q2

**Question:** Which statement about where a `decimal` value is stored is accurate?

- [ ] A `decimal` field of a `LoanEntry` class lives on the stack, because `decimal` is a value type.
- [ ] A `decimal` local captured by a lambda is boxed into an `object` on the heap.
- [x] A `decimal` local used across an `await` becomes a field of a heap-allocated state machine.
- [ ] A `Span<decimal>` field in a class keeps its `stackalloc` buffer alive after the method returns.

**Explanation:** Locals that live across an `await` are hoisted into the async state machine, which ends up on the heap once the method suspends. A captured local is hoisted into a closure class as a typed field, not boxed; a field of a class lives inline inside the heap object; and `Span<T>` is a `ref struct` that cannot be a class field at all.

### Q3

**Question:** What does `new Loan()` print?

```csharp
class Base
{
    protected Base() => Print();
    protected virtual void Print() { }
}
class Loan : Base
{
    private string _currency = "NPR";
    private int _months;
    public Loan() => _months = 12;
    protected override void Print() => Console.WriteLine($"{_currency} {_months}");
}
```

- [ ] `NPR 12`
- [x] `NPR 0`
- [ ] ` 0` (empty currency, because no derived code has run yet)
- [ ] It throws `NullReferenceException` inside `Print`

**Explanation:** Derived field initializers run before the base constructor, and the derived constructor body runs after it. So the override called from `Base()` sees `_currency = "NPR"` but `_months` is still its default 0.

### Q4

**Question:** A repository exposes `IEnumerable<LoanEntry> GetAll() => _db.LoanEntries;`. A caller runs the code below. What happens against SQL Server?

```csharp
var page = repo.GetAll()
    .Where(l => l.BranchId == 12)
    .Take(50)
    .ToList();
```

- [ ] EF translates `Where` and `Take` into SQL, because the runtime object is still a `DbSet`.
- [ ] EF throws at runtime, because the query cannot be translated after the cast.
- [ ] It does not compile, because `IEnumerable<T>` has no `Take` operator defined.
- [x] SQL runs with no `WHERE`; rows stream back and the filter and `Take` run in memory.

**Explanation:** Overload resolution uses the static type, so `Enumerable.Where` and `Enumerable.Take` (LINQ to Objects) are bound. EF executes a plain `SELECT` over the table and the filtering happens on the client, stopping after 50 matches. Returning `IQueryable<T>` (or filtering inside the repository) keeps it in SQL.

### Q5

**Question:** What happens when this code runs?

```csharp
int days = 30;
object o = days;
long total = (long)o;
```

- [ ] `total` is 30, because `int` to `long` is an implicit widening conversion.
- [x] It throws `InvalidCastException` at the unboxing step.
- [ ] It fails to compile, because `object` cannot be cast to `long`.
- [ ] `total` is 30, but a second heap allocation is made for the `long`.

**Explanation:** Unboxing requires the exact boxed type (or its nullable form), so unboxing a boxed `int` as `long` throws. Write `(long)(int)o` to unbox first and then widen. The compiler accepts the cast because `object` could hold a boxed `long`.

### Q6

**Question:** A shared `Lending.Core.dll` declares `public const decimal MaxLoanAmount = 5_000_000m;`. It is changed to `7_500_000m` and only the DLL is redeployed; the consuming web app is not recompiled. What limit does the web app use?

- [x] 5,000,000, because the value was copied into the web app's IL at compile time.
- [ ] 7,500,000, because the JIT reads the constant from the referenced assembly at load time.
- [ ] Neither: the runtime throws `MissingFieldException` because the field's value changed.
- [ ] 7,500,000 after a restart, because tiered compilation re-reads constants on rejit.

**Explanation:** `const` values are inlined at every call site, so consumers keep the old value until rebuilt. A `public static readonly` field is read at runtime and avoids this versioning problem; business limits like this belong in configuration anyway.

### Q7

**Question:** What does this print?

```csharp
static void Reset(LoanEntry loan) => loan = new LoanEntry { Balance = 0m };
static void ResetRef(ref LoanEntry loan) => loan = new LoanEntry { Balance = 0m };

var a = new LoanEntry { Balance = 100m };
var b = new LoanEntry { Balance = 100m };
Reset(a);
ResetRef(ref b);
Console.WriteLine($"{a.Balance} {b.Balance}");
```

- [ ] `0 0`
- [ ] `100 100`
- [x] `100 0`
- [ ] `0 100`

**Explanation:** Without `ref`, the method receives a copy of the reference, so assigning a new object to the parameter does not affect the caller's `a`. With `ref`, the parameter is an alias of the caller's variable, so `b` now points to the new object.

### Q8

**Question:** What is the value of `result`?

```csharp
Func<decimal, decimal> fee = amount => amount * 0.01m;
fee += amount => amount * 0.02m;
decimal result = fee(1_000m);
```

- [ ] `10`, because only the first handler's return value is kept
- [ ] `30`, because the return values of all handlers are summed
- [ ] It throws, because only `void` delegates can be multicast
- [x] `20`, because only the last handler's return value is returned

**Explanation:** Both handlers run in order, but a multicast delegate returns only the last invocation's result. To get every result, iterate `GetInvocationList()` and invoke each delegate.

### Q9

**Question:** `loans` is a `List<LoanEntry>`. Which statement about this code is true?

```csharp
Predicate<LoanEntry> isOverdue = l => l.DaysPastDue > 0;
var first = loans.Find(isOverdue);
var all = loans.Where(isOverdue).ToList();
```

- [ ] Both lines compile, since `Predicate<T>` and `Func<T, bool>` have identical signatures.
- [x] `Find` compiles, but `Where` fails, since a `Predicate<T>` is not a `Func<T, bool>`.
- [ ] Both lines compile, but `Where` wraps the predicate in a new `Func` and allocates per item.
- [ ] The `Where` line compiles, but `Find` fails since it expects a `Func<T, bool>` parameter.

**Explanation:** Delegate types with the same shape are still distinct types, so a `Predicate<T>` variable cannot be passed where `Func<T, bool>` is expected. `List<T>.Find` takes `Predicate<T>`; LINQ takes `Func<T, bool>`. Passing `l => isOverdue(l)` or a lambda directly fixes it.

### Q10

**Question:** C# 8+ interfaces can contain method bodies. What still forces you to choose an abstract class over an interface?

- [x] You need per-instance state or a constructor shared by all derived types.
- [ ] You need to provide a method body that implementers can override.
- [ ] You need members that are not `public`, such as a `protected` helper.
- [ ] You need the type to be implemented by a `struct` as well as by classes.

**Explanation:** Interfaces still cannot declare instance fields or constructors, so shared state plus a fixed workflow (Template Method) needs an abstract class. Default interface methods provide overridable bodies, interfaces allow non-public members since C# 8, and only interfaces (not abstract classes) can be implemented by structs.

### Q11

**Question:** `IInterestCalculator` gains a default method `CalculatePenalty(...)`. `FlatRateCalculator` implements the interface but does not define `CalculatePenalty`. What happens?

```csharp
var calc = new FlatRateCalculator();
var p1 = calc.CalculatePenalty(50_000m, 10);
IInterestCalculator i = calc;
var p2 = i.CalculatePenalty(50_000m, 10);
```

- [ ] Both calls compile, because the class inherits the default body like a base-class method.
- [ ] Neither call compiles until `FlatRateCalculator` implements `CalculatePenalty` itself.
- [x] The `p1` line is a compile error; the call through the interface reference compiles and runs.
- [ ] Both compile, but the `p1` call throws `NotImplementedException` at runtime.

**Explanation:** A default interface member is not inherited into the class's public surface; it is reachable only through the interface type. Existing implementers keep compiling, which is the point of the feature, but callers must use the interface reference.

### Q12

**Question:** What does this print?

```csharp
static void Post(object o) => Console.WriteLine("object");
static void Post(string s) => Console.WriteLine("string");

object receipt = "RCPT-1001";
Post(receipt);
```

- [ ] `string`, because overload resolution checks the runtime type of the argument
- [ ] Nothing: it is a compile error, because both overloads are applicable
- [ ] `string`, because the most specific overload is preferred when both apply
- [x] `object`, because the overload is chosen from the static type of the argument

**Explanation:** Overloading is resolved by the compiler using the declared (static) type, and `receipt` is declared as `object`. Only virtual dispatch (overriding) looks at the runtime type; `dynamic` would also defer the choice to runtime.

### Q13

**Question:** What does this print?

```csharp
class RepaymentScheduler
{
    public virtual string Frequency() => "Monthly";
    public string Channel() => "Branch";
}
class AgriLoanScheduler : RepaymentScheduler
{
    public override string Frequency() => "Quarterly";
    public new string Channel() => "Mobile";
}
RepaymentScheduler s = new AgriLoanScheduler();
Console.WriteLine($"{s.Frequency()} {s.Channel()}");
```

- [x] `Quarterly Branch`
- [ ] `Quarterly Mobile`
- [ ] `Monthly Branch`
- [ ] `Monthly Mobile`

**Explanation:** `override` replaces the virtual slot, so the runtime type decides and `Quarterly` runs. `new` only hides the base member, so the compile-time type `RepaymentScheduler` decides and `Branch` runs.

### Q14

**Question:** Given `class HomeLoan : LoanEntry`, which assignment compiles?

- [ ] `List<LoanEntry> list = new List<HomeLoan>();`
- [ ] `IEnumerable<object> amounts = new List<decimal>();`
- [x] `Action<HomeLoan> logHome = logAnyLoan;` where `logAnyLoan` is an `Action<LoanEntry>`
- [ ] `IComparer<LoanEntry> cmp = homeCmp;` where `homeCmp` is an `IComparer<HomeLoan>`

**Explanation:** `Action<in T>` is contravariant, so a handler that accepts any `LoanEntry` can stand in for one that accepts `HomeLoan`. `List<T>` is invariant, variance never applies to value-type arguments such as `decimal`, and `IComparer<in T>` only converts from base to derived, not the other way.

### Q15

**Question:** What does this print?

```csharp
class RateCache<T> { public static int Hits; }

RateCache<LoanEntry>.Hits++;
RateCache<LoanEntry>.Hits++;
RateCache<Customer>.Hits++;
Console.WriteLine($"{RateCache<LoanEntry>.Hits} {RateCache<Customer>.Hits}");
```

- [ ] `3 3`
- [x] `2 1`
- [ ] `3 1`
- [ ] Nothing: generic classes cannot declare static fields

**Explanation:** Each closed generic type (`RateCache<LoanEntry>`, `RateCache<Customer>`) gets its own copy of the static fields. This is useful for per-type caches but surprising if you expected one shared counter.

### Q16

**Question:** An audit service builds a snapshot of every entity on every save, reading properties and a `[Sensitive]` attribute via reflection. A profiler shows `GetProperties` and `IsDefined` dominating CPU. What is the best fix?

- [ ] Switch the snapshot code to `dynamic`, so the DLR caches the property lookups.
- [ ] Pass `BindingFlags.DeclaredOnly` to `GetProperties`, so base types are skipped.
- [ ] Run the snapshot inside `Task.Run`, so the reflection cost leaves the request thread.
- [x] Cache the property list and mask flags per `Type` after the first lookup.

**Explanation:** Metadata lookup is the expensive part of reflection and it never changes for a type, so caching it (for example in a `ConcurrentDictionary<Type, ...>`) removes the repeated cost; compiled delegates or source generators go further. `dynamic` cannot enumerate attributes, `DeclaredOnly` would miss inherited properties, and `Task.Run` only moves the same CPU work to another pool thread.

### Q17

**Question:** What happens with this code?

```csharp
dynamic d = new LoanEntry { Principal = 800_000m };
d.Principall = 1m;   // typo
```

- [x] It compiles, then throws `RuntimeBinderException` when the line executes.
- [ ] It fails to compile with CS1061, because `LoanEntry` has no `Principall`.
- [ ] It compiles and adds a new `Principall` member to that object at runtime.
- [ ] It compiles, then throws `NullReferenceException` because the member is missing.

**Explanation:** Member access on `dynamic` is bound at runtime by the C# runtime binder, so the typo is only detected when executed. Only `ExpandoObject`-style types accept new members; an ordinary class does not.

### Q18

**Question:** Your project has an extension method `IsOverdue(this Installment i, DateOnly today)`. A NuGet update adds an instance method `Installment.IsOverdue(DateOnly today)` with different rules. After the update, what does `installment.IsOverdue(today)` call?

- [ ] Nothing: the build fails with an ambiguous call between the two methods.
- [ ] Your extension method, because an imported namespace is more specific.
- [x] The new instance method, silently; your extension is no longer used.
- [ ] Whichever method was compiled into the most recently built assembly.

**Explanation:** The compiler considers extension methods only when no applicable instance method exists, so the instance method wins without any error or warning. This is a real risk when library types grow members with names your extensions already use.

### Q19

**Question:** A project has `<Nullable>enable</Nullable>`. Which statement is true at runtime?

- [ ] A non-nullable `string` parameter throws `ArgumentNullException` automatically when null is passed.
- [x] A JSON body missing a field can still leave a non-nullable `string` property null.
- [ ] `string?` compiles to `Nullable<string>`, so it exposes `HasValue` and `Value`.
- [ ] The `!` operator inserts a runtime null check that throws before the dereference.

**Explanation:** Nullable reference types are compile-time annotations and flow analysis only; the CLR type is the same `string`, and no runtime checks are added. Deserializers and reflection can still set nulls, so validate DTOs and keep `ThrowIfNull` guards at public boundaries.

### Q20

**Question:** A singleton `RateService` exposes an event. Each scoped `StatementBuilder` subscribes in its constructor and never unsubscribes. Memory grows with every request. Why?

- [ ] Gen 2 is only collected when `GC.Collect()` is called, so scoped objects pile up.
- [ ] Scoped services are allocated on the LOH, which is never compacted by default.
- [ ] Subscribing to an event makes an object finalizable, so it must survive extra GCs.
- [x] The singleton's delegate list keeps every subscriber reachable from a GC root.

**Explanation:** The GC only reclaims unreachable objects; the singleton is rooted and its invocation list references each builder, so none can be collected. Unsubscribe (or avoid the long-lived event); gen 2 collections happen automatically, and object size, not lifetime, decides LOH placement.

### Q21

**Question:** An async method does `var rate = await _rateCache.GetAsync(productCode);` and the cache returns an already-completed task. What happens at that `await`?

- [ ] The method returns to its caller, and the rest is queued to the thread pool.
- [x] Execution continues synchronously on the same thread; nothing is scheduled.
- [ ] A new thread is started to run the code that follows the `await`.
- [ ] The continuation is posted back to the captured `SynchronizationContext`.

**Explanation:** `await` first checks `IsCompleted` on the awaiter; if it is true, `GetResult()` is called and the method simply carries on (the fast path). Only an incomplete await stores state, registers a continuation and returns to the caller.

### Q22

**Question:** A loan API uses synchronous EF calls. Under a traffic burst, requests queue up while CPU sits at 15%. You switch the actions to `await ...ToListAsync(ct)`. What improves?

- [ ] Each SQL query runs faster, because async uses a faster ADO.NET code path.
- [ ] Sequential queries inside each action now run in parallel automatically.
- [x] Threads are released during SQL waits, so the same pool serves more requests.
- [ ] CPU use falls further, because async continuations run only on I/O threads.

**Explanation:** Async is a scalability tool: the thread returns to the pool while SQL Server works, so a small pool handles many more in-flight requests. Single-request latency is the same or slightly higher, and awaits written one after another stay sequential unless you use `Task.WhenAll`.

### Q23

**Question:** Which statement about `Task` and `Thread` is true?

- [x] A `Task` returned by `ToListAsync` uses no thread while SQL Server is working.
- [ ] Every `Task` runs on its own thread-pool thread until the task completes.
- [ ] An unhandled exception inside a `Task` crashes the process, as with a `Thread`.
- [ ] `Task.Run` creates a dedicated OS thread with its own stack for each call.

**Explanation:** A task is a promise for a result, not a thread; I/O-backed tasks complete via I/O completion with no thread waiting. Exceptions in a task are stored and rethrown on `await`, and `Task.Run` queues work to existing pool threads.

### Q24

**Question:** A repayment endpoint calls `_notifier.SendReceiptSmsAsync(loanId, amount);` without `await`, then `return Ok();`. The SMS method uses the scoped `DbContext` after its first `await` and throws. What does the client see?

- [ ] A slower response, because the request waits for tasks started in its scope.
- [ ] HTTP 500, because the SMS exception propagates back into the controller.
- [ ] HTTP 200 and no SMS attempt at all, because a task that is not awaited never runs.
- [x] HTTP 200, while the SMS failure is stored on a task that nobody observes.

**Explanation:** Calling the method starts it immediately; dropping the task means its exceptions (often `ObjectDisposedException` once the request scope ends) are never seen. Await it, or hand the work to a queue or outbox for durable processing.

### Q25

**Question:** A service runs `var first = await Task.WhenAny(valuerA.ValueAsync(id), valuerB.ValueAsync(id));` with no cancellation token. Which statement is true?

- [ ] `Task.WhenAny` throws if the first task to finish has faulted.
- [x] The slower call keeps running unless it is cancelled with a token.
- [ ] `first` is the winner's `decimal` result, ready to use directly.
- [ ] The slower task is aborted automatically as soon as a winner exists.

**Explanation:** `WhenAny` returns the completed `Task` (never faulting itself), so you must `await first` to get the value or the error. The other operation is not stopped; pass a linked `CancellationToken` and cancel it after a winner is chosen.

### Q26

**Question:** `var balance = _service.GetBalanceAsync(id).Result;` hangs forever in an ASP.NET MVC 5 (.NET Framework) controller. The same code in an ASP.NET Core controller returns for a single request. Why?

- [ ] ASP.NET Core runs every `await` continuation on a dedicated new thread.
- [ ] The ASP.NET Core compiler rewrites `.Result` into an `await` for controllers.
- [x] No `SynchronizationContext` exists, so continuations run on any pool thread.
- [ ] ASP.NET Core detects the deadlock and resumes the request on another thread.

**Explanation:** The classic deadlock needs a single-threaded context: the blocked request thread holds it while the continuation waits to be posted back to it. ASP.NET Core has no such context, but blocking is still harmful because many blocked requests cause thread-pool starvation.

### Q27

**Question:** `GetDueAsync` throws `TimeoutException`. What happens here?

```csharp
try
{
    var due = _schedule.GetDueAsync(loanId).Result;
}
catch (TimeoutException) { _logger.LogWarning("Schedule timed out"); }
```

- [x] The catch is skipped, because the error arrives wrapped in `AggregateException`.
- [ ] The catch block runs, because `.Result` rethrows the original exception unchanged.
- [ ] The catch block runs, but the original exception's stack trace is replaced.
- [ ] No exception is raised; `.Result` returns `default` when the task has faulted.

**Explanation:** `.Result` and `.Wait()` wrap failures in `AggregateException`, so a `catch (TimeoutException)` does not match. `await` (and `GetAwaiter().GetResult()`) rethrow the original exception with its stack trace.

### Q28

**Question:** Which statement about `ConfigureAwait(false)` is true?

- [ ] It makes the awaited operation start on a thread-pool thread, in parallel with the caller.
- [ ] It is required in ASP.NET Core application code to avoid the classic `.Result` deadlock.
- [ ] Using it on the first `await` makes the rest of the method run without the context.
- [x] In a shared library it stops continuations from needing the caller's context.

**Explanation:** It only tells the awaiter not to post the continuation back to the captured context, which matters for libraries used by UI or MVC 5 hosts. ASP.NET Core has no context, and if the first awaited task is already complete, execution stays on the original context, so every await needs it.

### Q29

**Question:** A report action declares a `CancellationToken ct` parameter but calls `await query.ToListAsync()` without passing it. The user closes the browser after one second. What happens to the 40-second SQL query?

- [ ] ASP.NET Core aborts the worker thread, which also stops the SQL command.
- [x] It runs to completion, because the token was never passed to the query.
- [ ] EF Core reads `HttpContext.RequestAborted` itself and cancels the command.
- [ ] It throws `OperationCanceledException` at the next `await` in the action.

**Explanation:** Cancellation is cooperative: `RequestAborted` fires, but only code that receives the token can react. Pass `ct` to `ToListAsync(ct)` (analyzer CA2016 flags this mistake); nothing in .NET forcibly kills threads.

### Q30

**Question:** A nightly job recalculates EMI schedules for 50,000 loans (pure CPU, 8 cores). An API action needs data from three independent HTTP services. Which pairing fits?

- [ ] `Task.WhenAll` for the EMI job, and `Parallel.ForEach` for the three HTTP calls
- [ ] `async`/`await` for the EMI job, since async spreads CPU work across cores
- [x] `Parallel.ForEach` for the EMI job, and `Task.WhenAll` for the three HTTP calls
- [ ] `Parallel.ForEach` for both, so each HTTP call blocks a core of its own

**Explanation:** CPU-bound work gains from parallelism across cores; I/O-bound calls need concurrency, where `Task.WhenAll` overlaps the waits without blocking threads. Async by itself does not use more cores, and blocking threads on HTTP wastes them.

### Q31

**Question:** A loan has an outstanding balance of NPR 100,000. Repayments of 5,000 and 10,000 arrive at the same moment, each handled by this code (no `rowversion`). What final balances are possible?

```csharp
var account = await _db.LoanAccounts.FindAsync(id);
account.OutstandingBalance -= amount;
await _db.SaveChangesAsync();
```

- [x] 85,000, 90,000 or 95,000, depending on how the reads and writes interleave
- [ ] Only 85,000, because `SaveChanges` wraps each update in its own transaction
- [ ] 85,000, or the second request fails with `DbUpdateConcurrencyException`
- [ ] Only 85,000, because async requests touching one row run one at a time

**Explanation:** This is a read-modify-write lost update: if both requests read 100,000 before either writes, the last writer wins (90,000 or 95,000) with no error. The `SaveChanges` transaction does not cover the earlier read, and EF raises concurrency exceptions only when a concurrency token is configured.

### Q32

**Question:** A rate cache uses `_rates.GetOrAdd(productId, id => _repo.LoadRate(id))` on a `ConcurrentDictionary`. Under load, logs show the database load running twice for the same product. Why?

- [ ] `ConcurrentDictionary` is only safe for concurrent reads, not concurrent writes.
- [ ] `GetOrAdd` locks the whole dictionary, so a waiting caller times out and reloads.
- [ ] A resize briefly maps the same `int` key to two buckets, so both callers miss.
- [x] `GetOrAdd` can run the factory on several threads; only one result is stored.

**Explanation:** The dictionary's operations are atomic, but the `valueFactory` runs outside its internal lock, so contending threads may each run it. Store `Lazy<T>` (or `Lazy<Task<T>>`) values so the expensive or side-effecting work runs once.

### Q33

**Question:** A shared `TokenProvider` must let only one caller refresh an access token, and the refresh is `await _authClient.RequestTokenAsync(ct)`. Which guard is correct?

- [ ] `lock (_sync) { _token = await _authClient.RequestTokenAsync(ct); }`
- [x] `await _gate.WaitAsync(ct)` on a `SemaphoreSlim(1, 1)`, with `Release()` in `finally`
- [ ] A named `Mutex` acquired before the `await` and released after it completes
- [ ] `Monitor.Enter(_sync)` before the `await`, with `Monitor.Exit(_sync)` in `finally`

**Explanation:** `SemaphoreSlim` is not tied to a thread and supports `WaitAsync`, so it can span an `await`. `await` inside `lock` is a compile error (CS1996), and `Monitor` and `Mutex` are thread-affine: the continuation may resume on another thread and the release then throws.

### Q34

**Question:** A batch job runs this. What is wrong?

```csharp
Parallel.ForEach(dueInstallments, async inst =>
{
    await _sms.SendAsync(inst.CustomerPhone, "Your installment is due", ct);
});
_logger.LogInformation("All reminders sent");
```

- [ ] It sends the SMS one at a time, because `Parallel.ForEach` awaits each body.
- [ ] It does not compile, because `Parallel.ForEach` rejects lambdas that use `await`.
- [x] The lambda becomes `async void`, so the loop returns before the sends finish.
- [ ] It deadlocks, because `Parallel.ForEach` blocks the threads the awaits need.

**Explanation:** `Parallel.ForEach` takes an `Action<T>`, so the async lambda compiles to `async void`: each body returns at its first `await`, the log line runs early, and exceptions can crash the process. Use `Parallel.ForEachAsync` with `MaxDegreeOfParallelism`.

### Q35

**Question:** An ASP.NET Core action contains `var loans = await Task.Run(() => _db.LoanEntries.Where(l => l.BranchId == id).ToList());`. What is the best assessment?

- [x] It only moves blocking work to another pool thread; call `ToListAsync` directly.
- [ ] It improves throughput, because the request thread is freed for other requests.
- [ ] It is needed, because EF Core queries must not run on the request's thread.
- [ ] It is fine once `ConfigureAwait(false)` is added after the `Task.Run` call.

**Explanation:** Requests already run on pool threads, so `Task.Run` frees one pool thread by blocking another, adding a thread hop and starvation risk under load. Truly async I/O (`ToListAsync`) releases the thread with nothing blocked.

### Q36

**Question:** A repayment service guards balance updates with a `static SemaphoreSlim(1, 1)`. After scaling to three instances behind a load balancer, balances are occasionally wrong again. What is the right fix?

- [ ] Replace the semaphore with `lock`, which the runtime coordinates across servers.
- [ ] Register the semaphore as a DI singleton so all three instances share it.
- [ ] Use `READ UNCOMMITTED` so each request sees the others' in-flight changes.
- [x] Use a conditional `UPDATE` or a `rowversion` check, and treat 0 rows as a conflict.

**Explanation:** In-process primitives serialize threads in one process only; the database is the one component all instances share. An atomic conditional update or optimistic concurrency, with rows-affected checks and idempotency keys, protects the record. `READ UNCOMMITTED` adds dirty reads and fixes nothing.

### Practical

**Question:** A loan account has NPR 50,000 outstanding. 100 simultaneous requests each try to apply a 1,000 debit with this statement. What is the outcome?

```csharp
var rows = await db.LoanAccounts
    .Where(a => a.Id == id && a.OutstandingBalance >= amount)
    .ExecuteUpdateAsync(s => s.SetProperty(
        a => a.OutstandingBalance, a => a.OutstandingBalance - amount), ct);
if (rows == 0) return Results.Conflict("Insufficient balance");
```

- [ ] All 100 succeed and the balance ends at -50,000, because the updates run in parallel.
- [x] 50 succeed and the balance ends at 0; the rest affect 0 rows and get a 409.
- [ ] The first succeeds and the other 99 fail with SQL Server deadlock error 1205.
- [ ] The result varies, because each statement may use a stale balance it read earlier.

**Explanation:** The single `UPDATE ... WHERE OutstandingBalance >= @amount` reads and writes under the row's update lock, so the statements serialize and each sees the previous committed balance. Once the balance hits 0 the condition fails and `rows == 0` reports the conflict; there is no separate stale read to lose.

### Q37

**Question:** `loans` holds three loans with principals 200,000, 300,000 and 600,000. What is `count`?

```csharp
decimal threshold = 100_000m;
var large = loans.Where(l => l.Principal > threshold);
threshold = 500_000m;
var count = large.Count();
```

- [ ] `3`, because the threshold is captured when `Where` is called
- [ ] Nothing: it is a compile error, because a captured local cannot be reassigned
- [x] `1`, because the lambda reads `threshold` when `Count()` enumerates
- [ ] `0`, because changing a captured variable resets the deferred query

**Explanation:** The lambda captures the variable, not its value, and `Where` runs only when `Count()` enumerates, by which time `threshold` is 500,000. C# (unlike Java) allows reassigning captured locals.

### Q38

**Question:** A statement screen shows "Last payment: NPR 0.00" for loans that have never been paid. What is the best fix?

```csharp
decimal last = await db.Repayments
    .Where(r => r.LoanEntryId == loanId)
    .OrderByDescending(r => r.PaidDate).ThenByDescending(r => r.Id)
    .Select(r => r.Amount)
    .FirstOrDefaultAsync(ct);
```

- [x] Project to `(decimal?)r.Amount` so that "no rows" comes back as `null`.
- [ ] Use `SingleOrDefaultAsync`, which returns `null` when no row matches.
- [ ] Drop the `OrderByDescending`, because ordering makes EF return a default row.
- [ ] Use `FirstAsync`, which returns `null` for value types when nothing matches.

**Explanation:** `FirstOrDefault` on a `decimal` sequence returns `default(decimal)`, which is indistinguishable from a real zero. A nullable projection makes "not found" explicit. `SingleOrDefault` has the same default and would also throw for a loan with several repayments; `First` throws on an empty sequence.

### Q39

**Question:** Which statement about this EF Core query is true?

```csharp
var rows = await db.LoanEntries
    .Where(l => l.BranchId == branchId)
    .SelectMany(l => l.Installments, (l, i) => new { l.AccountNo, i.DueDate, i.AmountDue })
    .ToListAsync(ct);
```

- [ ] It returns one list per loan, so a nested loop is still needed to flatten the result.
- [ ] Loans with no installments appear once, with `null` installment values in the row.
- [ ] EF runs a separate installments query for each loan, which is an N+1 pattern.
- [x] It becomes an `INNER JOIN`, so loans with no installments are left out of `rows`.

**Explanation:** `SelectMany` flattens, and over a collection navigation EF translates it to an inner join in one SQL statement. To keep loans without installments, use `l.Installments.DefaultIfEmpty()`, which produces a `LEFT JOIN`.

### Q40

**Question:** A dashboard runs this. A batch job marks more loans overdue in between the two calls. Which statement is true?

```csharp
IQueryable<LoanEntry> overdue = db.LoanEntries.Where(l => l.DaysPastDue > 90);
var count = await overdue.CountAsync(ct);
var list  = await overdue.ToListAsync(ct);
```

- [ ] EF caches the rows from the first call, so the second reads nothing from SQL.
- [ ] Both calls share one SQL round trip, because the query object is the same.
- [x] Two separate SQL commands run, so `count` can differ from `list.Count`.
- [ ] The second call throws, because an `IQueryable` can be enumerated only once.

**Explanation:** An `IQueryable` is a query definition; each execution sends a new command (EF caches only the translation, not results). Materialize once and use `list.Count`, or run both in one transaction with suitable isolation when a consistent snapshot matters.

### Q41

**Question:** A report must list every loan, including unsecured loans, with its collateral market value (or `null`). Which LINQ shape gives that result in EF Core?

- [x] `GroupJoin` into `cs`, then `from c in cs.DefaultIfEmpty()` with a nullable projection
- [ ] `Join` on `LoanEntryId`, which keeps loans that have no matching collateral row
- [ ] A standalone `GroupJoin`, which EF Core translates into a SQL `LEFT JOIN` directly
- [ ] `GroupBy(c => c.LoanEntryId)` over collaterals, which also yields loans with no group

**Explanation:** `GroupJoin` + `SelectMany` + `DefaultIfEmpty` is the left-outer-join pattern EF translates; cast value columns to nullable for the missing side. `Join` is an inner join, a standalone `GroupJoin` is generally not translatable, and grouping collaterals cannot produce loans that have none.

### Q42

**Question:** Which statement about `Any()` and `Count() > 0` is true?

- [ ] `Count() > 0` is O(1) on any `IEnumerable<T>`, because LINQ caches the count.
- [ ] `AnyAsync` makes a "no duplicate receipt" check safe against concurrent inserts.
- [ ] For a `List<T>`, analyzer CA1860 prefers `Any()` over the `Count` property.
- [x] In EF Core, `AnyAsync` becomes `EXISTS`, which can stop at the first matching row.

**Explanation:** `EXISTS` lets SQL Server stop after one qualifying row, while `COUNT(*)` visits every match. `Count()` on a lazy sequence enumerates it, CA1860 recommends the `Count`/`Length` property over `Any()`, and only a unique index prevents duplicate inserts under concurrency.

### Q43

**Question:** On EF Core 8, what happens with this query, where `IsHighRisk` is an ordinary C# method?

```csharp
var risky = await db.LoanEntries
    .Where(l => _riskCalculator.IsHighRisk(l))
    .ToListAsync(ct);
```

- [ ] EF loads every row and runs `IsHighRisk` in memory, logging a warning.
- [x] EF throws at runtime, because the method call cannot be translated to SQL.
- [ ] EF translates the body of `IsHighRisk` into SQL by inspecting its IL.
- [ ] It fails to compile, because `Queryable.Where` only accepts SQL functions.

**Explanation:** The lambda compiles to an expression tree that EF must translate; since EF Core 3.0 an untranslatable call in a filter throws `InvalidOperationException` instead of silently evaluating on the client (the EF Core 1.x/2.x behaviour). Filter in SQL first, then switch to `AsEnumerable()` for the custom rule on the reduced set.

### Q44

**Question:** What does SQL Server receive for this code?

```csharp
var all = db.Repayments.ToList();
var total = all.Where(r => r.LoanEntryId == loanId).Sum(r => r.Amount);
```

- [ ] One query with `WHERE` and `SUM`, because EF still sees the operators after `ToList`.
- [ ] A query with the `WHERE` only; the `Sum` then runs in memory on matching rows.
- [ ] No query until `Sum` runs, because `ToList` is deferred in the same way as `Where`.
- [x] A `SELECT` of every repayment row; the filter and the sum then run in memory.

**Explanation:** `ToList()` executes immediately and materializes the whole table; everything after it is LINQ to Objects. `Where(...).SumAsync(...)` on the `IQueryable` sends one `SELECT SUM ... WHERE` and returns a single value.

### Q45

**Question:** A 20-million-row `Repayments` table should be unique on `(LoanEntryId, ReceiptNo)`. You need the duplicated keys and their counts. Which approach fits?

- [x] `GroupBy` the key on the `IQueryable`, keep `g.Count() > 1`, and project keys and counts.
- [ ] Load the table with `ToList`, then group in memory, since EF cannot translate `HAVING`.
- [ ] Compare the count of `Distinct()` keys with the total row count of the table.
- [ ] Loop over each row and call `AnyAsync` to look for another row with the same key.

**Explanation:** EF translates `GroupBy` + `Where(g => g.Count() > 1)` + aggregate projection to `GROUP BY ... HAVING COUNT(*) > 1`, so only the duplicate keys cross the wire. The `Distinct` comparison only says whether duplicates exist, and per-row checks are 20 million round trips.

### Q46

**Question:** `LoanStatusHistory.CreatedDate` is date-only, so a loan can have two rows with the same date. Which query reliably returns the latest row per `LoanEntryId`?

- [ ] Load the rows, then `GroupBy(h => h.LoanEntryId).Select(g => g.MaxBy(h => h.CreatedDate))`
- [ ] `OrderByDescending(h => h.CreatedDate)` then `First()`, since SQL keeps insertion order
- [x] Order each group by `CreatedDate` descending, then `Id` descending, and take the first
- [ ] Join each loan to its `MAX(CreatedDate)`, which returns exactly one row per loan

**Explanation:** The unique `Id` tie-breaker makes the choice deterministic; EF Core 6+ translates the grouped `OrderByDescending(...).ThenByDescending(...).First()` to `ROW_NUMBER()`. `MaxBy` has no tie-breaker, SQL guarantees no order without `ORDER BY`, and the `MAX()` join returns both tied rows.

### Q47

**Question:** "Last three receipts per loan" uses `RANK() OVER (PARTITION BY LoanEntryId ORDER BY PaidDate DESC)` with `WHERE rnk <= 3`. Some loans return four rows. What is the cause and fix?

- [ ] `RANK` skips tied rows, so switch to `DENSE_RANK` to get exactly three rows.
- [x] Rows with the same `PaidDate` share a rank; use `ROW_NUMBER` with an `Id` tie-breaker.
- [ ] The `PARTITION BY` is ignored with `RANK`, so the numbering runs across all loans.
- [ ] `RANK` starts counting at 0, so the filter should be `WHERE rnk < 3` instead.

**Explanation:** `RANK` and `DENSE_RANK` give ties the same number, so `<= 3` can return more than three rows; `ROW_NUMBER` with `PaidDate DESC, Id DESC` always gives at most three, deterministically. `DENSE_RANK` would return even more rows when dates tie.

### Q48

**Question:** The overdue-loans screen is slow. Which change gives the largest improvement?

```csharp
var rows = db.LoanEntries
    .Include(l => l.Customer)
    .Include(l => l.Repayments)
    .ToList()
    .Where(l => l.BranchId == branchId && l.DaysPastDue > 30)
    .ToList();
```

- [x] Filter, order and page in SQL, and `Select` only the needed columns into a DTO.
- [ ] Add `AsNoTracking()` before the first `ToList()` and leave the rest unchanged.
- [ ] Replace the first `ToList()` with `ToListAsync()` so SQL Server runs it faster.
- [ ] Add `AsSplitQuery()` so the two `Include` calls run as separate SQL queries.

**Explanation:** The code loads every loan with its customer and all repayments, then filters in memory; moving the filter, paging and a narrow projection into SQL removes almost all of that work. `AsNoTracking`, async and split queries each help a little but still load the whole table.
