# Part 1 – C# and Advanced .NET
## Senior .NET Developer Interview Answers

Answers follow the 48 questions in the original preparation guide. Examples are aimed at enterprise applications; verify language/runtime compatibility before using newer C# features.


## 1. C# fundamentals and advanced concepts


### 1. Value types vs reference types
Value-type assignment copies the value; reference-type assignment copies a reference, so variables can point to the same object. Examples: int/struct versus class/array. Value types are not always on the stack; placement depends on context.


### 2. Stack and heap
The stack stores per-thread call frames and execution state. The managed heap stores objects whose lifetime is managed by the GC. Do not simplify this to 'value types on stack, reference types on heap'; value-type fields can live inside heap objects.


### 3. Object creation with new
The runtime allocates object memory, initializes fields to defaults, establishes runtime metadata, invokes the constructor, and returns a reference. Managed allocation is usually fast, but allocations contribute to GC work.


### 4. IEnumerable, IQueryable, ICollection, IList
IEnumerable supports enumeration; IQueryable builds provider-translatable expressions (often SQL); ICollection adds Count/Add/Remove; IList adds index-based access. Keep EF filters on IQueryable until ready to execute.


### 5. Boxing and unboxing
Boxing wraps a value type as object; unboxing extracts it. Both can add overhead, and boxing allocates. Prefer generics such as List<int> over non-generic collections and object-based APIs.


### 6. const, readonly, static readonly
const is a compile-time constant and implicitly static. readonly is assigned at declaration or instance construction. static readonly is assigned at declaration or static construction and shared by the type.


### 7. ref, out, in
ref passes an initialized variable by reference and permits changes; out requires assignment by the method; in passes a readonly reference. Use only when by-reference semantics provide a real benefit.


### 8. Delegates, events, multicast delegates
A delegate is a type-safe method reference. A multicast delegate invokes an invocation list. An event exposes controlled subscription; only its declaring type can raise it.


### 9. Func, Action, Predicate
Func<T..., TResult> returns a value; Action<T...> returns void; Predicate<T> accepts one value and returns bool. Example: Func<Loan, decimal> balance = x => x.Balance;


### 10. Abstract class vs interface
An abstract class can hold state, constructors, and shared implementation; a class has one base class. Interfaces define contracts and allow multiple implementations. Choose based on shared identity/implementation versus capability.


### 11. Default interface methods
C# 8+ allows an interface to provide a default method body. This helps evolve interfaces, but support depends on target runtime and compiler. Check compatibility in legacy .NET Framework projects.


### 12. Overloading vs overriding
Overloading uses the same method name with different parameter signatures and is resolved at compile time. Overriding replaces an inherited virtual/abstract implementation and uses runtime polymorphism.


### 13. virtual, override, new
virtual permits overriding; override supplies the derived implementation; new hides a base member and selection depends on compile-time type. Prefer override for polymorphic behavior.


### 14. Covariance and contravariance
Covariance (out) permits a more derived output type, e.g. IEnumerable<Dog> as IEnumerable<Animal>. Contravariance (in) permits a less derived input type, e.g. Action<Animal> as Action<Dog>.


### 15. Generics
Generics provide reusable, type-safe classes and methods without casts and often avoid boxing. Examples include List<T>, repository abstractions, and Result<T>. Constraints restrict acceptable type arguments.


### 16. Reflection
Reflection inspects types, members, attributes, and assemblies at runtime. Frameworks use it for serialization, model binding, DI discovery, and mapping. Cache metadata if repeatedly used; excessive reflection reduces safety and may cost performance.


### 17. dynamic, var, object
var is compile-time type inference; object is the base type and generally needs casting to access specific members; dynamic defers binding to runtime and errors may occur only when executed.


### 18. Extension methods
An extension method is a static method called with instance syntax; its first parameter uses this. It cannot access private members or change the original type, and real instance methods take precedence.


### 19. Nullable reference types
C# 8 nullable annotations distinguish intended non-null string from nullable string?. They enable compiler warnings but do not add runtime null checks or change the CLR reference type.


### 20. Garbage collection
The GC finds objects reachable from roots and reclaims unreachable objects. Generations 0, 1, and 2 optimize short-lived versus long-lived objects; the LOH handles large objects. Dispose unmanaged resources deterministically; avoid routine GC.Collect().


## 2. Async programming and multithreading


### 21. async/await internally
The compiler creates a state machine. At an incomplete await, the method saves state, registers a continuation, and returns; it resumes when the awaited operation completes. async does not automatically create a thread.


### 22. Synchronous vs asynchronous
Synchronous calls occupy the caller until completion. Async I/O can yield while waiting, freeing a thread to serve other work. It improves scalability for I/O waits, not necessarily the operation's raw speed.


### 23. Task, Task<T>, Thread
Task represents an operation; Task<T> also returns a result; Thread is an OS execution thread. Tasks are higher-level and may use thread-pool threads or represent I/O completion.


### 24. Calling async without await
The method runs until its first incomplete await, then continues independently. The caller cannot naturally observe completion or exceptions, which can cause races and lost failures. Await it, return the task, or use durable background processing.


### 25. WhenAll vs WhenAny
WhenAll completes after all tasks finish; WhenAny completes when the first task finishes and returns that task. Other tasks continue unless cancelled. Bound concurrency when calling external services or databases.


### 26. Async deadlock
A deadlock is indefinite waiting caused by blocked dependencies. Blocking with Result/Wait can block a synchronization context needed by a continuation. Avoid sync-over-async and acquire multiple locks in consistent order.


### 27. Result, Wait, await
Result and Wait block the current thread and can cause deadlocks or thread starvation. await yields asynchronously and propagates exceptions through the async method. Prefer await.


### 28. ConfigureAwait(false)
It avoids requiring continuation on the captured synchronization context. It is useful in reusable library code; ASP.NET Core usually has no custom request context, so it is less critical there. It does not create a thread.


### 29. CancellationToken
A token communicates cooperative cancellation. Pass it through controller/service/repository and I/O calls, check it during long work, and use cancellable APIs. Cancellation is not forced thread termination.


### 30. Concurrency vs parallelism
Concurrency means multiple operations make progress with overlapping lifetimes; they may take turns on one thread. Parallelism means operations execute simultaneously on multiple cores/threads.


### 31. Race condition
A race occurs when results depend on timing. Two requests can read the same balance and overwrite each other's updates. Use atomic SQL, transactions, optimistic concurrency, or appropriate locking.


### 32. Thread-safe collection
A concurrent collection supports documented safe concurrent operations, e.g. ConcurrentDictionary and ConcurrentQueue. Individual thread-safe operations do not make a multi-step business transaction atomic.


### 33. lock, Monitor, SemaphoreSlim, Mutex
lock is mutual exclusion (Monitor-based); Monitor offers explicit enter/exit and wait/pulse; SemaphoreSlim limits concurrent entrants and supports WaitAsync; Mutex can coordinate across processes. Never await inside lock; a process-local lock cannot protect a multi-server database.


### 34. Parallel.ForEach vs Task.WhenAll
Use parallel loops for CPU-bound work with bounded parallelism. Use WhenAll for independent asynchronous I/O tasks. Limit concurrency to protect connection pools and downstream services.


### 35. Task.Run in ASP.NET Core
Do not wrap naturally async I/O in Task.Run; it consumes a thread without improving async behavior. Use async APIs directly. For durable background work, use a hosted worker/queue.




### 36. Prevent simultaneous financial updates
Use a DB transaction plus atomic conditional update or optimistic concurrency with rowversion. Check affected rows and report conflicts; retry only when safe. Use idempotency keys and audit records. In-memory locks do not protect multiple servers.


## Practical scenario: 100 simultaneous loan updates
Avoid read-modify-write in application memory. For a debit, use one conditional SQL update: UPDATE LoanAccount SET Balance = Balance - @Amount WHERE Id = @Id AND Balance >= @Amount; then check @@ROWCOUNT. For complex changes use rowversion/transactions, safe retries, idempotency keys, short transactions, and an audit trail. A distributed lock does not replace database consistency.


## 3. LINQ and collections


### 37. Deferred execution
Many LINQ operators build a query without running it. Enumeration, ToList, or Count executes it. Repeated enumeration can repeat database work; materialize once when reuse is needed.


### 38. First/FirstOrDefault/Single/SingleOrDefault
First requires at least one; FirstOrDefault permits none. Single requires exactly one; SingleOrDefault permits zero or one. Single throws if multiple rows exist, so use it when uniqueness is a business invariant.


### 39. Select vs SelectMany
Select maps each element to one result and can create nested sequences. SelectMany maps each item to a sequence and flattens those sequences.


### 40. Enumerating IQueryable multiple times
Each enumeration may execute SQL again and may observe different data. Materialize once if a stable reusable result is required; otherwise keep it queryable for server-side composition.


### 41. GroupBy, Join, GroupJoin, SelectMany
GroupBy groups by key; Join is an inner join; GroupJoin associates each outer item with matching inner items; SelectMany flattens nested sequences and can shape left-join results.


### 42. Any vs Count > 0
Any expresses existence and can stop at the first match; EF commonly translates it to EXISTS. Count may count all matches. Use Any for existence checks.


### 43. IQueryable vs IEnumerable with EF
IQueryable builds expression trees translated by EF to SQL. After materialization or conversion to IEnumerable, subsequent operations generally run in memory. Filter and project before materializing.


### 44. ToList on IQueryable
ToList executes the query immediately, retrieves matching rows, and stores them in memory. Apply filters, projection, ordering, and paging before calling it.


### 45. Find duplicates with LINQ
Group by the expected unique key and select groups with Count() > 1. For large tables, let SQL perform the grouping rather than loading every row.


### 46. Latest record per LoanEntryId
Group by LoanEntryId, order each group by CreatedDate descending and then unique Id descending, and take first. EF translation varies; SQL ROW_NUMBER() OVER (PARTITION BY LoanEntryId ORDER BY CreatedDate DESC, Id DESC) is often reliable.


### 47. Latest three per loan
Order each LoanEntryId group by date and unique ID descending, then Take(3). For scale/provider compatibility, use ROW_NUMBER() partitioned by LoanEntryId and filter rn <= 3.


### 48. Optimize LINQ queries
Filter early, project only needed columns, page results, use AsNoTracking for read-only queries, avoid N+1 and unnecessary Include, and delay ToList until needed. Inspect generated SQL and execution plans; index filter/join columns and measure actual performance.


## Interview delivery tips
- Define the concept, explain when to use it, and mention trade-offs.
- For database/concurrency questions, prioritize correctness before performance.
- Be precise about framework compatibility, especially in legacy .NET Framework/C# projects.
- Describe preparation topics as learning/architecture knowledge unless you have professional experience with them.
