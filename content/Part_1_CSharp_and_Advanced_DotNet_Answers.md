# Part 1 – C# and Advanced .NET
## Senior .NET Developer Interview Answers

Answers follow questions 1–48 and the practical scenario in the original interview preparation guide. Examples use a loan management / banking domain and clearly separate **legacy .NET Framework** behaviour from **modern .NET (8+)**. Version notes (for example "C# 11+" or ".NET 8+") show when a feature appeared, so check the language version and target framework your project actually uses before quoting an API.

### Topics covered
- Type system and memory: value vs reference types, stack and heap, boxing, `const`/`readonly`, `ref`/`out`/`in`
- Delegates, events, generics, variance, reflection, extension methods, and nullable reference types
- Object-oriented design in C#: abstract classes, interfaces, default interface methods, overriding and hiding
- Garbage collection, async/await internals, tasks, threads, cancellation, and async deadlocks
- Concurrency: race conditions, locks, `SemaphoreSlim`, thread-safe collections, and safe financial updates
- LINQ: deferred execution, query operators, `IQueryable` vs `IEnumerable`, and efficient EF queries


## 1. C# fundamentals and advanced concepts


### 1. Value types vs reference types
Value-type assignment copies the value; reference-type assignment copies a reference, so variables can point to the same object. Examples: int/struct versus class/array. Value types are not always on the stack; placement depends on context.

| Aspect | Value type | Reference type |
|---|---|---|
| Declared with | `struct`, `enum`, `record struct`, built-ins (`int`, `decimal`, `bool`, `DateTime`) | `class`, `record`, `interface`, `delegate`, arrays, `string` |
| Variable holds | The data itself | A reference to an object on the managed heap |
| Assignment / parameter passing | Copies all fields | Copies the reference only |
| Default value | All fields zeroed (`0`, `false`) | `null` |
| Equality (default) | `ValueType.Equals` compares fields (may use reflection unless overridden) | Reference identity (unless overridden, as in `record` and `string`) |
| Inheritance | Cannot inherit; implicitly sealed | Single class inheritance |

```csharp
public struct Money { public decimal Amount; public string Currency; }
public class LoanEntry { public Money Principal; }

var a = new Money { Amount = 500_000m, Currency = "NPR" };
var b = a;            // full copy
b.Amount = 0;         // a.Amount is still 500,000

var loan1 = new LoanEntry { Principal = a };
var loan2 = loan1;    // same object
loan2.Principal.Amount = 0; // loan1.Principal.Amount is now 0 too
```

A value type is stored **inline** wherever it is declared. A local `int` usually sits in the stack frame or a register, but a `Money` field inside a `LoanEntry` lives inside that heap object. Placement follows the container, not the type. What really differs is **copy semantics** and identity.

- `string` is a reference type with value-like behaviour: it is **immutable** and overrides `==`.
- `Nullable<T>` (`int?`) is a struct, not a reference.

**Pitfalls**
- Large or mutable structs. Each copy duplicates every field, and mutating a copy (for example an item from `List<Money>` through the indexer) silently changes nothing on the original. Keep structs small (roughly 16 bytes or less) and immutable (`readonly struct`).
- Casting a struct to an interface or `object` boxes it (Q5).

**Interview tip:** Say "value types are copied by value and stored inline in their container" instead of "value types live on the stack". Interviewers often probe this exact misconception (Q2).


### 2. Stack and heap
The stack stores per-thread call frames and execution state. The managed heap stores objects whose lifetime is managed by the GC. Do not simplify this to 'value types on stack, reference types on heap'; value-type fields can live inside heap objects.

**Stack**
- One per thread (1 MB default on Windows for the main thread). Holds locals, parameters, return addresses, and spilled registers.
- Allocation is moving a pointer. Memory is released when the method returns, with no GC involvement.
- Too deep recursion causes `StackOverflowException`, which cannot be caught and kills the process.

**Managed heap**
- Objects are allocated by **bumping a pointer** inside a per-thread allocation context, so `new` is usually very cheap.
- The **GC** reclaims objects that are no longer reachable from roots (statics, locals in live frames, GC handles). It uses generations 0, 1 and 2 because most objects die young (Q20).
- Objects of 85,000 bytes or more go to the **Large Object Heap (LOH)**, which is collected with Gen 2 and not compacted by default.

A value type is stored on the stack only when it is a **local or parameter** that is not captured. If it is a field of a class, an array element, captured by a lambda, or used as a local inside an `async` method or iterator, it ends up on the heap. The compiler moves such locals into a heap-allocated **state machine** or closure class.

```csharp
public async Task<decimal> GetOutstandingAsync(int loanId)
{
    decimal total = 0m;                    // becomes a field of the async state machine
    var repayments = await _repo.GetRepaymentsAsync(loanId);
    foreach (var r in repayments) total += r.Amount;
    return total;
}

// Explicit stack allocation for small, short-lived buffers (C# 7.2+ with Span<T>)
Span<decimal> installments = stackalloc decimal[12];
```

**Production considerations**
- Allocation is cheap but collection is not. High allocation rates cause frequent Gen 0 collections, and survivors promoted to Gen 2 cause expensive full GCs (Part 7, Q243).
- Large temporary arrays (report exports, statement PDFs) land on the LOH and fragment it. Use `ArrayPool<T>.Shared` for big buffers.
- `ref struct` types such as `Span<T>` are guaranteed never to escape to the heap. That is why they cannot be fields of classes or used across `await`.

**Interview tip:** Explain where data lives by context (local, field, captured, async), and mention that the JIT may even keep a local in a register only.


### 3. Object creation with new
The runtime allocates object memory, initializes fields to defaults, establishes runtime metadata, invokes the constructor, and returns a reference. Managed allocation is usually fast, but allocations contribute to GC work.

For a class, `new LoanEntry(...)` roughly does the following:

1. **Size calculation.** The JIT knows the instance size from the type's **MethodTable**. Every object has an object header (sync block index) and a MethodTable pointer, 16 bytes of overhead on 64-bit.
2. **Allocation.** The allocator bumps a pointer in the thread's allocation context on Gen 0. If the context is exhausted, it gets a new one, and this may trigger a GC. Objects of 85,000 bytes or more go to the LOH.
3. **Zeroing.** Memory is already zeroed, so every field starts at `default` (`0`, `null`, `false`).
4. **Constructor chain.** Field initializers of the derived class run first, then the base constructor, then the derived constructor body.
5. **Reference returned** and stored in the variable.

The order in step 4 matters. **Field initializers** run before the base constructor, but the **constructor body** runs after it. So a `virtual` method called from a base constructor sees initialized fields of the derived class but not values set in the derived constructor body.

```csharp
public class Installment
{
    public decimal Amount { get; }
    public DateOnly DueDate { get; }
    public string Currency { get; } = "NPR";   // field initializer

    public Installment(decimal amount, DateOnly dueDate)
    {
        if (amount <= 0) throw new ArgumentOutOfRangeException(nameof(amount));
        Amount = amount;
        DueDate = dueDate;
    }
}

var first = new Installment(25_000m, new DateOnly(2026, 1, 15));
Installment second = new(25_000m, new DateOnly(2026, 2, 15)); // C# 9 target-typed new
```

**Struct note:** `new Money()` on a struct does not allocate on the heap. It initializes the value in place, wherever the variable lives. Since C# 10, structs can declare a parameterless constructor, but `default(Money)` and array elements still skip it.

**Pitfalls**
- Calling virtual methods from a constructor. The derived override runs before the derived constructor finished.
- Heavy work or I/O in constructors. It makes objects hard to test and can fail halfway. Prefer factory methods or an async `CreateAsync`.
- Allocating per item in hot loops, for example a new `StringBuilder` or `List` for each of 100,000 rows.

**Interview tip:** Mention that allocation is cheap and the real cost is the GC work later, especially if objects survive to Gen 2.


### 4. IEnumerable, IQueryable, ICollection, IList
IEnumerable supports enumeration; IQueryable builds provider-translatable expressions (often SQL); ICollection adds Count/Add/Remove; IList adds index-based access. Keep EF filters on IQueryable until ready to execute.

| Interface | Namespace | Adds | Where the work runs |
|---|---|---|---|
| `IEnumerable<T>` | System.Collections.Generic | `GetEnumerator()` only, forward-only | In memory; LINQ operators take `Func<T,bool>` delegates |
| `IQueryable<T>` | System.Linq | `Expression` + `Provider` | Provider translates an expression tree (EF Core to SQL) |
| `ICollection<T>` | System.Collections.Generic | `Count`, `Add`, `Remove`, `Contains`, `Clear` | In memory |
| `IList<T>` | System.Collections.Generic | Indexer `[i]`, `IndexOf`, `Insert`, `RemoveAt` | In memory |

The hierarchy is `IList<T>` : `ICollection<T>` : `IEnumerable<T>`, and `IQueryable<T>` : `IEnumerable<T>`. Both `IEnumerable<T>` and `IQueryable<T>` use **deferred execution** (Q37). The key difference is that `IQueryable<T>` operators take `Expression<Func<T,bool>>`, so EF can turn the lambda into a SQL `WHERE`. Once a query is treated as `IEnumerable<T>`, the remaining operators run in memory.

```csharp
// Good: filter, sort and page run in SQL Server
IQueryable<LoanEntry> query = db.LoanEntries
    .Where(l => l.BranchId == branchId && l.Status == LoanStatus.Overdue);
var page = await query.OrderBy(l => l.DueDate).Take(50).ToListAsync();

// Bad: AsEnumerable() switches to LINQ to Objects, so the whole table is loaded first
var overdue = db.LoanEntries.AsEnumerable()
    .Where(l => l.BranchId == branchId)
    .ToList();
```

**Choosing a type for APIs**
- Accept the **weakest** interface you need (`IEnumerable<T>` or `IReadOnlyCollection<T>`), and return a concrete or read-only type (`IReadOnlyList<T>`).
- Do not return `IQueryable<T>` from a repository or service unless you mean to let callers compose queries. It leaks persistence concerns and can execute after the `DbContext` is disposed.

**Pitfalls**
- Multiple enumeration of an `IEnumerable<T>` re-runs the query or iterator each time. Materialize once with `ToList()`.
- Calling `Count()` on an `IEnumerable<T>` that is not a collection walks the whole sequence.
- Methods the provider cannot translate (custom C# methods inside `Where`) throw at runtime in EF Core 3+ instead of silently evaluating on the client.

**Senior answer:** Keep composition on `IQueryable` inside the data layer, project to DTOs with `Select`, materialize once, and expose read-only collections (Q48).


### 5. Boxing and unboxing
Boxing wraps a value type as object; unboxing extracts it. Both can add overhead, and boxing allocates. Prefer generics such as List<int> over non-generic collections and object-based APIs.

When a value is **boxed**, the runtime allocates a new heap object, copies the value into it, and returns an `object` (or interface) reference. **Unboxing** checks that the object is exactly that boxed type and copies the value back out. A wrong type throws `InvalidCastException`, even for a widening case such as unboxing a boxed `int` as `long`.

```csharp
int days = 30;
object o = days;        // box: heap allocation
int back = (int)o;      // unbox: type check + copy
long bad = (long)o;     // InvalidCastException
```

**Where boxing hides**
- Non-generic collections: `ArrayList`, `Hashtable`, `DataRow` values.
- Passing a struct to a parameter of type `object` or an interface: `IComparable c = amount;`.
- `string.Format`, `Console.WriteLine("{0}", amount)` and `params object[]` APIs. Interpolated strings with the C# 10+ interpolated string handlers avoid boxing for most cases.
- Calling `Equals`, `GetHashCode` or `ToString` on a struct that does not override them.
- Using a struct as a `Dictionary` key without implementing `IEquatable<T>`.
- Enum `HasFlag` on .NET Framework (the JIT removes this boxing since .NET Core 2.1).

**How to avoid it**
- Use generic collections and generic methods: `List<decimal>`, `Dictionary<int, LoanEntry>`.
- Implement `IEquatable<T>` and override `GetHashCode` on structs, or use a `readonly record struct`, which generates them.
- Use generic constraints (`where T : struct, IComparable<T>`) so calls are made on the value directly without boxing.

```csharp
public readonly record struct LoanKey(int BranchId, long LoanNumber); // IEquatable<LoanKey> generated

var cache = new Dictionary<LoanKey, decimal>();
cache[new LoanKey(12, 100045)] = 1_250_000m;   // no boxing on lookup or insert
```

**Production considerations:** One box costs little. Boxing inside a loop over 500,000 repayment rows adds 500,000 short-lived allocations and extra Gen 0 collections. Confirm with a profiler or `dotnet-counters` allocation rate before optimizing (Part 7, Q243).

**Interview tip:** Mention that unboxing itself does not allocate; the cost is the type check and copy. The allocation happens on boxing.


### 6. const, readonly, static readonly
const is a compile-time constant and implicitly static. readonly is assigned at declaration or instance construction. static readonly is assigned at declaration or static construction and shared by the type.

| | `const` | `readonly` | `static readonly` |
|---|---|---|---|
| Value known | Compile time | Runtime, per instance | Runtime, once per type |
| Assigned in | Declaration only | Declaration or instance constructor (also `init` accessors) | Declaration or static constructor |
| Allowed types | Primitives, `decimal`, `string`, enums, `null` | Any | Any |
| Storage | Value copied into every call site | Field per object | One field per type |
| Implicitly static | Yes | No | Yes |

A `const` value is **inlined** into the IL of every assembly that uses it. If a shared library changes `public const decimal MaxLoanAmount` and a consuming assembly is not recompiled, the consumer keeps the old value. A `static readonly` field is read at runtime, so it does not have this **versioning problem**.

```csharp
public class LoanPolicy
{
    public const int MonthsPerYear = 12;                         // truly fixed
    public static readonly TimeSpan GracePeriod = TimeSpan.FromDays(7); // not a compile-time constant
    private readonly decimal _maxLtvRatio;                       // per instance

    public LoanPolicy(decimal maxLtvRatio) => _maxLtvRatio = maxLtvRatio;
}
```

**Pitfalls**
- `readonly` makes the **field** read-only, not the object. A `static readonly List<string>` can still be modified with `Add`. Use `IReadOnlyList<T>`, `ImmutableArray<T>` or `FrozenSet<T>` (.NET 8+) for true immutability.
- A `readonly` field of a mutable struct type causes **defensive copies** when you call its methods. Mark the struct `readonly struct` to avoid them.
- Business values such as interest rates, penalty percentages and limits are not constants. They change by regulation or product. Keep them in configuration or the database, not in `const`.

**Interview tip:** Use `const` only for values that can never change (`MonthsPerYear`), and `static readonly` for public "constants" exposed from shared libraries.


### 7. ref, out, in
ref passes an initialized variable by reference and permits changes; out requires assignment by the method; in passes a readonly reference. Use only when by-reference semantics provide a real benefit.

| Modifier | Caller must initialize | Method must assign | Method can modify | Typical use |
|---|---|---|---|---|
| `ref` | Yes | No | Yes | Update a caller's variable, avoid copying large structs |
| `out` | No | Yes, before returning | Yes (must) | Return extra values: `TryParse` pattern |
| `in` | Yes | No | No | Pass large `readonly struct` without copying |

All three pass a **reference to the variable**, not the value. That differs from passing a reference type normally. A class parameter without `ref` already lets you change the object, but assigning a new object to the parameter does not change the caller's variable. With `ref`, it does.

```csharp
public static bool TryCalculateEmi(decimal principal, decimal annualRate, int months, out decimal emi)
{
    emi = 0m;
    if (principal <= 0 || months <= 0) return false;
    var r = annualRate / 12 / 100;
    if (r == 0) { emi = principal / months; return true; }
    var f = (decimal)Math.Pow((double)(1 + r), months);
    emi = Math.Round(principal * r * f / (f - 1), 2);
    return true;
}

if (TryCalculateEmi(1_000_000m, 12m, 60, out var emi))
    Console.WriteLine($"EMI: NPR {emi:N2}");

public static decimal Outstanding(in Money principal, in Money paid) => principal.Amount - paid.Amount;
```

**Rules and details**
- `async` methods and iterators cannot have `ref`, `out` or `in` parameters.
- Overloads cannot differ only by `ref` vs `out` vs `in`.
- `in` on a non-`readonly` struct can cause **defensive copies** when members are called, which defeats the purpose. Use it with `readonly struct`.
- C# 12 added `ref readonly` parameters, which make the by-reference intent explicit at the call site.
- Related features: `ref` returns and `ref` locals, used in high-performance code with `Span<T>`.

**Pitfalls:** Using `ref` or `out` to return several values makes APIs harder to read. In modern C#, return a tuple `(decimal Emi, decimal TotalInterest)` or a small record instead, except for the established `TryXxx` pattern.

**Interview tip:** Mention that `in` is a performance tool for large structs. For small types such as `int` or `decimal`, passing by value is just as fast or faster.


### 8. Delegates, events, multicast delegates
A delegate is a type-safe method reference. A multicast delegate invokes an invocation list. An event exposes controlled subscription; only its declaring type can raise it.

**Delegate:** A type that defines a method signature. An instance holds a target object (for instance methods) and a method pointer. Delegates enable callbacks, strategy injection, and LINQ.

**Multicast delegate:** Every C# delegate derives from `System.MulticastDelegate`. Combining with `+=` builds an **invocation list** that is called in order. For a non-void delegate, only the **last** return value is returned. If one handler throws, the remaining handlers are not called.

**Event:** A wrapper around a delegate field that exposes only `add` and `remove` to outside code. External code can subscribe and unsubscribe, but cannot invoke the event or replace the whole list with `=`. This protects the publisher's encapsulation.

```csharp
public sealed class RepaymentReceivedEventArgs(long loanId, decimal amount) : EventArgs
{
    public long LoanId { get; } = loanId;
    public decimal Amount { get; } = amount;
}

public class RepaymentService
{
    public event EventHandler<RepaymentReceivedEventArgs>? RepaymentReceived;

    public void Record(long loanId, decimal amount)
    {
        // ... save repayment ...
        RepaymentReceived?.Invoke(this, new RepaymentReceivedEventArgs(loanId, amount));
    }
}

var service = new RepaymentService();
service.RepaymentReceived += (s, e) => Console.WriteLine($"Loan {e.LoanId}: NPR {e.Amount:N2}");
service.RepaymentReceived += (s, e) => notifier.SendSms(e.LoanId);
// service.RepaymentReceived = null;   // compile error outside the class
// service.RepaymentReceived(...);     // compile error outside the class
```

Delegates are **immutable**, so `+=` creates a new invocation list. Copying the event to a local, or using the `?.Invoke` pattern, avoids a race where another thread unsubscribes the last handler between the null check and the call.

**Pitfalls**
- **Memory leaks:** the publisher holds a reference to every subscriber. A long-lived publisher (singleton) with short-lived subscribers keeps them alive until they unsubscribe (Part 7, Q254).
- An exception in one handler stops the remaining handlers. Iterate `GetInvocationList()` if each must run independently.
- `async void` handlers cannot be awaited and their exceptions crash the process.

**Senior answer:** In-process events suit UI and simple notifications. For business events that must not be lost (a repayment posting a ledger entry), use a domain event dispatcher or an outbox with a message broker instead.


### 9. Func, Action, Predicate
Func<T..., TResult> returns a value; Action<T...> returns void; Predicate<T> accepts one value and returns bool. Example: Func<Loan, decimal> balance = x => x.Balance;

These are **built-in generic delegate types**, so you rarely need to declare your own delegate.

| Delegate | Signature | Arity | Common use |
|---|---|---|---|
| `Func<T1..T16, TResult>` | Returns `TResult` | 0 to 16 inputs | LINQ `Select`, `Where`, factories |
| `Action<T1..T16>` | Returns `void` | 0 to 16 inputs | Callbacks, `ForEach`, options configuration |
| `Predicate<T>` | Returns `bool` | Exactly 1 input | `List<T>.Find`, `FindAll`, `RemoveAll`, `Array.Exists` |

`Predicate<T>` and `Func<T, bool>` have the same shape but are **different types**, so one cannot be assigned to the other directly. LINQ uses `Func<T, bool>`, while older `List<T>` and `Array` methods use `Predicate<T>`. Pass a lambda and the compiler picks the right type.

```csharp
Func<LoanEntry, decimal> outstanding = l => l.Principal - l.PaidAmount;
Action<LoanEntry> log = l => logger.LogInformation("Loan {Id} checked", l.Id);
Predicate<LoanEntry> isOverdue = l => l.DueDate < DateOnly.FromDateTime(DateTime.Today);

List<LoanEntry> loans = await db.LoanEntries.Where(l => l.BranchId == 12).ToListAsync();
var firstOverdue = loans.Find(isOverdue);
var totalOutstanding = loans.Sum(outstanding);
loans.ForEach(log);

// Func<T,bool> vs Expression<Func<T,bool>>
Func<LoanEntry, bool> inMemory = l => l.Status == LoanStatus.Active;
Expression<Func<LoanEntry, bool>> translatable = l => l.Status == LoanStatus.Active;
db.LoanEntries.Where(inMemory);      // binds to Enumerable.Where: loads all rows
db.LoanEntries.Where(translatable);  // binds to Queryable.Where: SQL WHERE
```

**Pitfalls**
- Passing a `Func<T,bool>` variable to an EF query silently switches to in-memory filtering (Q4). Use `Expression<Func<T,bool>>` for reusable query filters.
- Lambdas that capture variables allocate a **closure** object. In hot paths, use `static` lambdas (C# 9+) to prevent accidental capture.
- Lambdas cannot have `ref`, `out` or `in` parameters with these types. Declare a custom delegate for that.

**Interview tip:** Mention that C# 10+ lambdas have a "natural type", so `var calc = (decimal p) => p * 0.12m;` infers `Func<decimal, decimal>`.


### 10. Abstract class vs interface
An abstract class can hold state, constructors, and shared implementation; a class has one base class. Interfaces define contracts, and a class can implement many interfaces. Choose based on shared identity/implementation versus capability.

| Aspect | Abstract class | Interface |
|---|---|---|
| Inheritance | One base class only | A class or struct can implement many |
| Instance fields / state | Yes | No (static fields allowed, C# 8+) |
| Constructors | Yes | No |
| Implementation | Abstract and concrete members | Default interface methods (C# 8+, Q11), static abstract members (C# 11+) |
| Access modifiers | Any | Members public by default; others allowed since C# 8 |
| Usable by structs | No | Yes |
| Relationship | "is-a", shared identity | "can-do", capability |
| Adding a member later | Add a concrete member without breaking derived classes | Breaks implementers unless a default implementation is given |

Use an **abstract class** when related types share real state and logic, and you want to enforce a fixed workflow (Template Method). Use an **interface** for a capability or a boundary you will mock, swap, or register in **dependency injection**. In modern .NET most services depend on interfaces, and abstract classes stay inside a module.

```csharp
public interface IInterestCalculator
{
    decimal CalculateMonthlyInterest(decimal outstanding, decimal annualRate);
}

public abstract class LoanProduct
{
    protected LoanProduct(string code, decimal maxAmount) { Code = code; MaxAmount = maxAmount; }
    public string Code { get; }
    public decimal MaxAmount { get; }

    // Template Method: fixed workflow, variable step
    public bool IsEligible(Customer customer, decimal requested) =>
        requested <= MaxAmount && customer.IsKycVerified && CheckProductRules(customer, requested);

    protected abstract bool CheckProductRules(Customer customer, decimal requested);
}

public sealed class HomeLoan(decimal maxAmount) : LoanProduct("HOME", maxAmount)
{
    protected override bool CheckProductRules(Customer c, decimal requested) => c.HasCollateral;
}
```

**Trade-offs:** Deep abstract base hierarchies become rigid and hard to test. Prefer **composition** and small interfaces, and use an abstract class only when shared state and behaviour are genuine. A common pattern combines both: an interface for the contract and an abstract base class that provides an optional partial implementation.

**Interview tip:** Mention that default interface methods (Q11) narrowed the gap, but interfaces still cannot hold instance state or constructors. That remains the deciding difference.


### 11. Default interface methods
C# 8+ allows an interface to provide a default method body. This helps evolve interfaces, but it needs runtime support: it works on .NET Core 3.0+ and .NET 5+, and it is not supported on .NET Framework. Check the target framework in legacy projects.

So yes, an interface can contain implementation. Since C# 8 it can also hold static members, private helper methods and (C# 11+) **static abstract** members used by generic math. It still cannot hold **instance fields**, so it has behaviour but no per-object state.

The main use case is **API evolution**. You ship `IInterestCalculator` in a shared library, ten implementations exist across teams, and you need a new method. Without a default body, every implementation breaks. With one, old code keeps compiling and implementations can override it when they are ready.

```csharp
public interface IInterestCalculator
{
    decimal CalculateMonthlyInterest(decimal principal, decimal annualRate);

    // Added in v2. Existing implementations still compile.
    decimal CalculatePenalty(decimal overdueAmount, int daysOverdue)
        => Math.Round(overdueAmount * 0.0005m * daysOverdue, 2);
}

public sealed class FlatRateCalculator : IInterestCalculator
{
    public decimal CalculateMonthlyInterest(decimal principal, decimal annualRate)
        => Math.Round(principal * annualRate / 12m, 2);
}

var calc = new FlatRateCalculator();
// calc.CalculatePenalty(50_000m, 10);    // compile error: not a member of the class
IInterestCalculator i = calc;
decimal penalty = i.CalculatePenalty(50_000m, 10);   // NPR 250.00
```

A default member is not inherited by the class. It is only reachable through the **interface reference**, which surprises many developers. If a class implements two interfaces that both supply a default for the same base member, the compiler requires a **most specific implementation**; otherwise it reports an error, so the classic diamond problem is caught at compile time.

**Pitfalls**
- Business logic hidden in interfaces is hard to find. Keep defaults small and obvious.
- Defaults cannot use instance state, so they often end up calling other interface members.
- Adding a default member is source compatible, but a class that already had a method with the same name and signature now silently implements it.

**Interview tip:** compare with abstract classes (Q10). An abstract class can hold state and constructors; a default interface method only helps you add members without breaking implementers.


### 12. Overloading vs overriding
Overloading uses the same method name with different parameter signatures and is resolved at compile time. Overriding replaces an inherited virtual/abstract implementation and uses runtime polymorphism.

| | Overloading | Overriding |
|---|---|---|
| Where | Same class (or across base/derived) | Derived class only |
| Signature | Must differ in parameter count, types or `ref`/`out`/`in` | Must match exactly |
| Return type | Can differ, but cannot be the only difference | Same (C# 9+ allows a more derived return type) |
| Keywords | None | `virtual`/`abstract` in base, `override` in derived |
| Binding | **Compile time**, based on static types | **Runtime**, based on the actual object type |
| Kind of polymorphism | Static (ad hoc) | Dynamic (subtype) |

```csharp
public class LoanEntry
{
    public decimal Principal { get; init; }
    public decimal AnnualRate { get; init; }

    // Overloads: same name, different parameters
    public decimal CalculateEmi(int months) => CalculateEmi(months, AnnualRate);
    public decimal CalculateEmi(int months, decimal annualRate)
    {
        var r = annualRate / 12m;
        var factor = (decimal)Math.Pow((double)(1 + r), months);
        return Math.Round(Principal * r * factor / (factor - 1), 2);
    }

    // Overridable
    public virtual decimal ProcessingFee() => Math.Round(Principal * 0.01m, 2);
}

public sealed class HomeLoan : LoanEntry
{
    public override decimal ProcessingFee() => Math.Min(base.ProcessingFee(), 25_000m);
}

LoanEntry loan = new HomeLoan { Principal = 5_000_000m, AnnualRate = 0.11m };
loan.ProcessingFee();   // NPR 25,000: HomeLoan version chosen at runtime
```

Overload resolution uses the **static type** of each argument, not the runtime type. If you pass a variable declared as `object` that holds a `string`, the `object` overload is chosen. Overriding uses **virtual dispatch** through the method table, so the declared type of the variable does not matter.

**Pitfalls**
- Overloads that differ only by `int` vs `long` or by optional parameters create ambiguous or surprising calls. Prefer distinct names (`CalculateEmiForTenure`) when meaning differs.
- If a derived class declares an applicable overload, the compiler prefers it over a better-matching base-class overload. This is a common source of "wrong method called" bugs.
- `double` is used above only for `Math.Pow`; keep money in `decimal` and round once at the end.

**Interview tip:** say "overloading is resolved by the compiler, overriding by the runtime", then show the `new` vs `override` difference (Q13).


### 13. virtual, override, new
virtual permits overriding; override supplies the derived implementation; new hides a base member and selection depends on compile-time type. Prefer override for polymorphic behavior.

- **`virtual`**: the base class opts in to being replaced. Methods are non-virtual by default in C# (unlike Java).
- **`abstract`**: virtual with no body; derived non-abstract classes must override it.
- **`override`**: replaces the base implementation in the virtual slot. The call goes to the most derived override, whatever the variable type. `base.Method()` calls the parent version.
- **`sealed override`**: stops further overriding down the hierarchy.
- **`new`**: declares a **separate member** that hides the base one. Which method runs depends on the **compile-time type** of the reference.

```csharp
public class RepaymentScheduler
{
    public virtual string Frequency() => "Monthly";
    public string Channel() => "Branch";
}

public class AgriLoanScheduler : RepaymentScheduler
{
    public override string Frequency() => "Quarterly";   // replaces
    public new string Channel() => "Mobile";             // hides
}

RepaymentScheduler s = new AgriLoanScheduler();
s.Frequency();                        // "Quarterly"  (runtime type)
s.Channel();                          // "Branch"     (compile-time type)
((AgriLoanScheduler)s).Channel();     // "Mobile"
```

The compiler warns when you hide a member by accident: **CS0108** when a member hides a non-virtual base member, and **CS0114** when it hides a virtual one without `override`. The `new` keyword only silences the warning; it does not change behaviour. Treat these warnings as errors in financial code because silent hiding breaks **polymorphism** and produces different results depending on how a service is referenced.

**When `new` is legitimate**
- A base class from a library you do not control adds a member with the same name as yours.
- Narrowing a return type in legacy code before C# 9 covariant returns existed.

**Pitfalls**
- Calling a virtual method from a **constructor** runs the derived override before the derived constructor has initialised its fields.
- Static methods cannot be `virtual`. Interfaces can declare `static abstract` members (C# 11+), but that is compile-time generic dispatch, not runtime polymorphism.
- Marking everything `virtual` "just in case" makes a class hard to change safely. Seal classes that are not designed for inheritance.

**Senior answer:** use `override` for behaviour that varies by type, `sealed` by default, and `new` only to resolve name clashes you cannot avoid.


### 14. Covariance and contravariance
Covariance (out) permits a more derived output type, e.g. IEnumerable<Dog> as IEnumerable<Animal>. Contravariance (in) permits a less derived input type, e.g. Action<Animal> as Action<Dog>.

Variance answers one question: when `HomeLoan : LoanEntry`, can a generic of one be used where a generic of the other is expected? It is safe in only one direction for each position. A type that only **returns** `T` can be covariant (`out T`). A type that only **accepts** `T` can be contravariant (`in T`). A type that does both, such as `List<T>`, must be **invariant**.

| | Covariance | Contravariance | Invariance |
|---|---|---|---|
| Keyword | `out T` | `in T` | none |
| `T` used as | Output only | Input only | Both |
| Direction | Derived to base | Base to derived | Exact match only |
| BCL examples | `IEnumerable<out T>`, `IReadOnlyList<out T>`, `Func<out TResult>` | `IComparer<in T>`, `Action<in T>`, `IEqualityComparer<in T>` | `List<T>`, `IList<T>`, `Dictionary<K,V>` |

```csharp
public interface ILoanValidator<in T> where T : LoanEntry
{
    bool IsValid(T loan);
}

public sealed class GeneralLoanValidator : ILoanValidator<LoanEntry>
{
    public bool IsValid(LoanEntry loan) => loan.Principal > 0;
}

IEnumerable<HomeLoan> homeLoans = GetHomeLoans(branchId);
IEnumerable<LoanEntry> allLoans = homeLoans;                       // covariance

ILoanValidator<HomeLoan> v = new GeneralLoanValidator();           // contravariance
bool ok = v.IsValid(new HomeLoan { Principal = 3_000_000m });

// List<LoanEntry> list = new List<HomeLoan>();   // compile error: List<T> is invariant
```

**Rules and limits**
- Variance works only on **generic interfaces and delegates**, never on classes or structs.
- It works only for **reference types**. `IEnumerable<int>` is not an `IEnumerable<object>`, because that would need boxing.
- **Array covariance** is older and unsafe: `object[] arr = new string[1]; arr[0] = 1;` compiles and throws `ArrayTypeMismatchException` at runtime.
- C# 9 **covariant return types** for overrides are a different feature with a similar name.

**Interview tip:** explain the "only out" / "only in" rule and why `List<T>` cannot be covariant: if it were, you could add a `PersonalLoan` into a list of `HomeLoan`.


### 15. Generics
Generics provide reusable, type-safe classes and methods without casts and often avoid boxing. Examples include List<T>, repository abstractions, and Result<T>. Constraints restrict acceptable type arguments.

**Why they matter**
- **Type safety**: errors are caught at compile time instead of `InvalidCastException` at runtime (compare `ArrayList`).
- **Performance**: for value types the JIT generates **specialised code** per type, so `List<decimal>` stores raw `decimal` values with no boxing (Q5). Reference types share one compiled implementation.
- **Reuse**: one `Result<T>` or paging helper serves every entity.

```csharp
public sealed record Result<T>
{
    public bool IsSuccess { get; private init; }
    public T? Value { get; private init; }
    public string? Error { get; private init; }

    public static Result<T> Ok(T value) => new() { IsSuccess = true, Value = value };
    public static Result<T> Fail(string error) => new() { IsSuccess = false, Error = error };
}

public interface IEntity { int Id { get; } }

public sealed class ReadRepository<TEntity>(AppDbContext db) where TEntity : class, IEntity
{
    public Task<TEntity?> FindAsync(int id, CancellationToken ct) =>
        db.Set<TEntity>().FirstOrDefaultAsync(e => e.Id == id, ct);
}

// Generic math (C# 11+, .NET 7+)
static T SumAmounts<T>(IEnumerable<T> amounts) where T : INumber<T>
{
    T total = T.Zero;
    foreach (var a in amounts) total += a;
    return total;
}
```

The `where` clause adds **constraints** that tell the compiler what the type argument can do: `class`, `struct`, `notnull`, `unmanaged`, `new()`, a base class, an interface, or (C# 13) `allows ref struct`. Without constraints you can only use members of `object` on `T`.

**Pitfalls**
- Static fields in a generic class exist **once per closed type**: `Cache<Loan>` and `Cache<Customer>` have separate statics.
- A generic repository that wraps every EF Core method adds little value over `DbSet<T>` (Part 4, Q149).
- Too many type parameters make APIs unreadable. If callers must write `Process<A, B, C, D>`, redesign.

**Senior answer:** use generics for infrastructure that is truly type-independent (results, paging, caching, validation pipelines). Keep business rules in concrete types where the domain language is clear.


### 16. Reflection
Reflection inspects types, members, attributes, and assemblies at runtime. Frameworks use it for serialization, model binding, DI discovery, and mapping. Cache metadata if repeatedly used; excessive reflection reduces safety and may cost performance.

Reflection lives in `System.Reflection` and starts from a `Type` object (`typeof(LoanEntry)` or `obj.GetType()`). From there you can list properties, read attributes, invoke methods and create instances with `Activator.CreateInstance`.

**Where it fits in an enterprise application**
- **Assembly scanning** to register all handlers, validators or repayment rules in DI.
- **Attribute-driven behaviour**: audit masking, permission checks, custom validation.
- **Plugin loading**: loading a bank-specific integration DLL at startup.
- Infrastructure you already use: ASP.NET model binding, EF Core model building, AutoMapper, `System.Text.Json`, xUnit test discovery.

```csharp
[AttributeUsage(AttributeTargets.Property)]
public sealed class SensitiveAttribute : Attribute { }

public sealed class Customer
{
    public int Id { get; init; }
    public string FullName { get; init; } = "";
    [Sensitive] public string CitizenshipNo { get; init; } = "";
}

public static class AuditSnapshot
{
    private static readonly ConcurrentDictionary<Type, (PropertyInfo Prop, bool Mask)[]> Cache = new();

    public static Dictionary<string, object?> Create(object entity)
    {
        var props = Cache.GetOrAdd(entity.GetType(), t => t
            .GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Select(p => (p, p.IsDefined(typeof(SensitiveAttribute))))
            .ToArray());

        return props.ToDictionary(x => x.Prop.Name,
                                  x => x.Mask ? "***" : x.Prop.GetValue(entity));
    }
}

// Assembly scanning for DI
foreach (var t in typeof(IRepaymentRule).Assembly.GetTypes()
             .Where(t => t is { IsClass: true, IsAbstract: false }
                      && typeof(IRepaymentRule).IsAssignableFrom(t)))
{
    services.AddScoped(typeof(IRepaymentRule), t);
}
```

Looking up `PropertyInfo` and attributes is the expensive part, so **cache metadata** per type, as above. For hot paths, turn reflection into delegates once (`Delegate.CreateDelegate` or compiled expression trees) or move the work to compile time with **source generators**.

**Pitfalls**
- Errors move from compile time to runtime: renaming a property silently breaks string-based lookups. Use `nameof`.
- Never create types from **user-supplied type names**; that is a remote code execution risk.
- **Native AOT and trimming** can remove members only used via reflection. Source-generated serializers avoid this.

**Legacy note:** .NET Framework loaded plugins into separate `AppDomain`s. Modern .NET uses `AssemblyLoadContext`, which can be collectible (unloadable).


### 17. dynamic, var, object
var is compile-time type inference; object is the base type and generally needs casting to access specific members; dynamic defers binding to runtime and errors may occur only when executed.

| | `var` | `object` | `dynamic` |
|---|---|---|---|
| What it is | Inferred static type | Actual base type of all types | `object` plus runtime binding |
| Type known at | Compile time | Compile time (as `object`) | Runtime |
| Member access | Full IntelliSense, checked | Only `object` members; cast needed | Anything compiles; checked at runtime |
| Value types | No boxing | Boxed | Boxed |
| Failure mode | Compile error | `InvalidCastException` on bad cast | `RuntimeBinderException` |
| Use as field/parameter | No (locals only) | Yes | Yes |

```csharp
var loan = new LoanEntry { Principal = 800_000m };   // loan is LoanEntry
// loan = "text";                                    // compile error

object boxed = loan.Principal;                       // decimal is boxed
decimal p = (decimal)boxed;                          // explicit unboxing

dynamic d = loan;
decimal x = d.Principal;    // bound at runtime
d.Principall = 1m;          // compiles, throws RuntimeBinderException
```

`var` is pure syntax: the compiled IL is identical to writing the type. Use it when the type is obvious from the right-hand side or unnamable (**anonymous types** from LINQ). `dynamic` compiles to `object` and every member access goes through the **DLR**, which uses a runtime binder and call-site caching. It is slower than static calls and gives no compile-time safety.

**Where `dynamic` is still reasonable**
- **COM interop** (Excel, Word automation in legacy reporting).
- Calling into dynamic languages or `ExpandoObject`.

**Pitfalls**
- Extension methods cannot be called with dynamic syntax on a `dynamic` receiver (Q18).
- Parsing unknown JSON with `dynamic` hides missing fields. Prefer typed DTOs, or `JsonDocument` / `JsonNode` for truly variable payloads.
- `var` hurts readability when the type is not obvious (`var result = service.Process(x);`). Follow the team convention.

**Legacy note:** ASP.NET MVC 5 `ViewBag` is `dynamic`, so typos in property names fail only at runtime. Prefer strongly typed view models in both MVC 5 and ASP.NET Core.


### 18. Extension methods
An extension method is a static method called with instance syntax; its first parameter uses this. It cannot access private members or change the original type, and real instance methods take precedence.

It must be declared in a **non-generic, non-nested static class**, and callers need the namespace imported. The compiler rewrites `loan.IsOverdue(today)` into `LoanExtensions.IsOverdue(loan, today)`. All of LINQ is built this way on `IEnumerable<T>` and `IQueryable<T>`.

```csharp
public static class LoanExtensions
{
    public static bool IsOverdue(this Installment installment, DateOnly today) =>
        installment.PaidOn is null && installment.DueDate < today;

    public static string ToNpr(this decimal amount) =>
        string.Create(CultureInfo.InvariantCulture, $"NPR {amount:N2}");

    // Must stay translatable to SQL: only use expressions EF Core understands
    public static IQueryable<LoanEntry> ActiveInBranch(this IQueryable<LoanEntry> query, int branchId) =>
        query.Where(l => l.BranchId == branchId && l.Status == LoanStatus.Active);
}

var overdue = await db.LoanEntries.ActiveInBranch(branchId)
    .SelectMany(l => l.Installments)
    .Where(i => i.PaidOn == null && i.DueDate < today)
    .ToListAsync(ct);
```

Extension methods are **statically bound**: the compiler picks them from the declared type of the variable, so they cannot be overridden and give no **polymorphism**. They also accept a **null receiver** without throwing at the call site, because the call is just a static method with an argument.

**Limitations**
- No access to private or protected members.
- Cannot add state. Before C# 14 they cannot add properties, operators or static members; C# 14 (.NET 10) **extension members** add extension properties and static members, but still no instance fields.
- An instance method with a matching signature always wins, so a library update that adds a member of the same name silently replaces your extension.
- Not usable with `dynamic` receivers.
- Hard to mock in unit tests because they are static. Keep them pure; put I/O behind injected services.
- Inside an EF Core `Where`, a custom method like `installment.IsOverdue(today)` cannot be translated to SQL. Write the condition inline or return an `Expression<Func<T,bool>>`.

**Interview tip:** mention that you use them for small, pure helpers and query composition, not for hiding business logic that belongs on the domain type.


### 19. Nullable reference types
C# 8 nullable annotations distinguish intended non-null string from nullable string?. They enable compiler warnings but do not add runtime null checks or change the CLR reference type.

The feature is switched on per project (new templates enable it by default since .NET 6) or per file with the `#nullable enable` directive. With it on, `string` means "should never be null" and `string?` means "may be null". The compiler runs **flow analysis** and warns when you dereference a maybe-null value or assign null to a non-nullable one.

```xml
<PropertyGroup>
  <Nullable>enable</Nullable>
  <WarningsAsErrors>nullable</WarningsAsErrors>
</PropertyGroup>
```

```csharp
public sealed class Customer
{
    public required string FullName { get; init; }   // C# 11+: must be set by caller
    public string? Email { get; set; }
    public List<LoanEntry> Loans { get; } = [];
}

public bool TryGetLoan(int id, [NotNullWhen(true)] out LoanEntry? loan)
{
    loan = _db.LoanEntries.Find(id);
    return loan is not null;
}

if (TryGetLoan(id, out var loan))
    Console.WriteLine(loan.Principal);      // no warning: compiler knows it is not null

public void Disburse(Customer customer)
{
    ArgumentNullException.ThrowIfNull(customer);   // runtime guard, .NET 6+
    var domain = customer.Email?.Split('@')[1];    // must handle null explicitly
}
```

Annotations are metadata only, so callers without NRT, reflection, deserializers and old libraries can still pass null. Keep `ArgumentNullException.ThrowIfNull` at **public boundaries**. Attributes such as `[NotNullWhen]`, `[MaybeNull]` and `[MemberNotNull]` teach the compiler about patterns it cannot infer.

**Side effects in frameworks**
- **EF Core** treats a non-nullable `string` property as a required (`NOT NULL`) column when NRT is enabled. Enabling NRT on an existing model can generate migrations.
- **ASP.NET Core** model validation treats non-nullable reference properties as implicitly `[Required]`.

**Pitfalls**
- The **null-forgiving operator** `!` and `= default!;` silence warnings without fixing anything. Review them like casts.
- JSON deserialization can leave a non-nullable property null if the field is missing. Validate DTOs.
- On a large legacy codebase, enable it file by file or project by project rather than in one change.

**Interview tip:** connect it to production support: most intermittent `NullReferenceException`s come from data paths the type system did not describe (Part 7, Q257).


### 20. Garbage collection
The GC finds objects reachable from roots and reclaims unreachable objects. Generations 0, 1, and 2 optimize short-lived versus long-lived objects; the LOH handles large objects. Dispose unmanaged resources deterministically; avoid routine GC.Collect().

**How a collection works**
1. Allocation is a fast pointer bump in gen 0. When the gen 0 budget fills up, a GC is triggered.
2. **Mark**: starting from **roots** (local variables and registers of running threads, static fields, GC handles, the finalization queue) the GC marks every reachable object.
3. **Sweep/compact**: unreachable objects are reclaimed; survivors are usually compacted and **promoted** to the next generation.

The design rests on the **generational hypothesis**: most objects die young. Gen 0 collections are cheap and frequent; **gen 2** collections scan the whole heap and are expensive. A write barrier and card table let the GC collect gen 0 without scanning all of gen 2.

**Heaps and modes**
- **LOH**: objects of 85,000 bytes or more. Collected only with gen 2 and not compacted by default, so it can fragment.
- **POH** (.NET 5+): pinned object heap for buffers that must not move.
- **Workstation vs Server GC**: ASP.NET Core uses Server GC by default (one heap per core, higher throughput, more memory). **Background GC** lets gen 2 run mostly concurrently with app threads.
- **DATAS** (.NET 8 opt-in, default with Server GC in .NET 9) adapts heap count to load, reducing memory in containers.

```csharp
// Exporting a large repayment statement without a new LOH array per request
var buffer = ArrayPool<byte>.Shared.Rent(256 * 1024);
try
{
    int read;
    while ((read = await source.ReadAsync(buffer.AsMemory(0, buffer.Length), ct)) > 0)
        await response.Body.WriteAsync(buffer.AsMemory(0, read), ct);
}
finally
{
    ArrayPool<byte>.Shared.Return(buffer);
}
```

**Common misconceptions**
- The GC does not close connections or files promptly. That is the job of `IDisposable` (Part 7, Q241).
- "Managed code cannot leak" is false. Objects referenced from a static cache, a long-lived event, or a singleton never become unreachable (Part 7, Q240, Q254).
- Finalizers delay collection: an object with a finalizer survives at least one extra GC.

**Production considerations**
- Watch `dotnet-counters` for gen 2 count, % time in GC and LOH size. High allocation rates cause **GC pressure** (Part 7, Q243).
- Calling `GC.Collect()` in request code forces blocking full collections and usually makes latency worse. It is acceptable only in tests or rare, measured cases.


## 2. Async programming and multithreading


### 21. async/await internally
The compiler creates a state machine. At an incomplete await, the method saves state, registers a continuation, and returns; it resumes when the awaited operation completes. async does not automatically create a thread.

The compiler rewrites an `async` method into a **state machine** type that implements `IAsyncStateMachine`. Its local variables become fields, and its body moves into a `MoveNext()` method split at each `await`. A builder such as `AsyncTaskMethodBuilder<T>` creates the `Task` the caller receives and completes it at the end.

- **Awaiter pattern**: `await x` calls `x.GetAwaiter()`, then checks `IsCompleted`. Any type with this pattern can be awaited, not only `Task`.
- **Fast path**: if `IsCompleted` is true, execution simply continues synchronously. Nothing is scheduled and nothing is yielded.
- **Slow path**: the state machine stores its `state` number, registers `MoveNext` as the continuation (`AwaitUnsafeOnCompleted`), and returns to the caller.
- **Resumption**: when the operation completes, `MoveNext` runs again, jumps to the saved state, and calls `GetResult()`, which returns the value or rethrows the exception.
- **Context**: by default the await captures the current `SynchronizationContext` (or `TaskScheduler`) and resumes there. `ExecutionContext` (AsyncLocal, culture, security) always flows.

```csharp
public async Task<decimal> GetOutstandingAsync(int loanId, CancellationToken ct)
{
    var loan = await _db.LoanEntries.FindAsync(new object[] { loanId }, ct);       // state 0
    var paid = await _repayments.SumPaidAsync(loanId, ct);                         // state 1
    return loan!.PrincipalNpr - paid;
}

// Roughly what the compiler generates (simplified):
// struct <GetOutstandingAsync>d__0 : IAsyncStateMachine
// {
//     public int state; public AsyncTaskMethodBuilder<decimal> builder;
//     LoanEntry loan; TaskAwaiter<decimal> awaiter1; ...
//     void MoveNext()
//     {
//         if (state == 0) goto resume0; if (state == 1) goto resume1;
//         var a0 = FindAsync(...).GetAwaiter();
//         if (!a0.IsCompleted) { state = 0; builder.AwaitUnsafeOnCompleted(ref a0, ref this); return; }
//         resume0: loan = a0.GetResult(); ...
//         builder.SetResult(loan.PrincipalNpr - paid);   // or builder.SetException(ex) in catch
//     }
// }
```

In Release builds the state machine is a **struct**. It is boxed to the heap only the first time an await really suspends, so a method that completes synchronously allocates very little. Exceptions are caught inside `MoveNext` and stored on the returned `Task`; they surface when the caller awaits it.

**Pitfalls**
- "async makes code run on another thread" is a myth. Until the first incomplete await, an async method runs synchronously on the caller's thread. During true I/O no thread is waiting at all.
- `async void` has no task to store exceptions in, so they are raised on the captured context and can crash the process. Use it only for event handlers.

**Interview tip:** Say "state machine, awaiter pattern, continuation, captured context" in one sentence, then explain the fast path. It shows you understand why async is cheap when results are cached.


### 22. Synchronous vs asynchronous
Synchronous calls occupy the caller until completion. Async I/O can yield while waiting, freeing a thread to serve other work. It improves scalability for I/O waits, not necessarily the operation's raw speed.

| Aspect | Synchronous | Asynchronous (async/await) |
|---|---|---|
| Thread during I/O wait | Blocked, doing nothing | Returned to the pool; no thread waits |
| Single-request latency | Baseline | Same or slightly higher (state machine overhead) |
| Throughput under load | Limited by thread count | Much higher for I/O-bound work |
| Code style | Simple call stack | `async` all the way up, returns `Task` |
| Best for | CPU-bound work, very short calls | Database, HTTP, file, queue calls |

A server has a limited **thread pool**. If each request blocks a thread while SQL Server runs a query, a burst of traffic uses every thread, and new requests wait in a queue even though the CPU is idle. With async I/O the thread is released at the `await`, and an **I/O completion port** signals when the data is ready. The same pool can then serve far more concurrent requests.

```csharp
// Synchronous: thread blocked for the whole SQL round trip
public IActionResult GetStatement(int loanId)
{
    var rows = _db.Repayments.Where(r => r.LoanId == loanId).ToList();
    return Ok(rows);
}

// Asynchronous: thread released while SQL Server works
public async Task<IActionResult> GetStatementAsync(int loanId, CancellationToken ct)
{
    var rows = await _db.Repayments.Where(r => r.LoanId == loanId).ToListAsync(ct);
    return Ok(rows);
}
```

Asynchronous is also not the same as **parallel**. Awaiting two calls one after the other is still sequential; running them concurrently needs `Task.WhenAll` (Q25), and running CPU work on many cores is parallelism (Q30).

**Pitfalls**
- Wrapping CPU-bound code in `Task.Run` inside ASP.NET Core gives no benefit: it just moves work to another pool thread (Q35).
- Mixing styles (sync-over-async) gives the costs of both and can deadlock (Q26).

**Senior answer:** Async is a scalability tool, not a speed tool. Use it end to end for I/O in web APIs and background workers; keep pure calculations, such as an EMI schedule, synchronous.


### 23. Task, Task<T>, Thread
Task represents an operation; Task<T> also returns a result; Thread is an OS execution thread. Tasks are higher-level and may use thread-pool threads or represent I/O completion.

| | `Thread` | `Task` | `Task<T>` |
|---|---|---|---|
| What it is | An OS thread with its own stack (typically 1 MB reserved on Windows) | A promise for an operation that completes later | Same, plus a result value |
| Result | None (share state manually) | None | `T` via `await` |
| Exceptions | Unhandled exception crashes the process | Stored on the task, rethrown on `await` | Same |
| Composition | `Join()` only | `await`, `WhenAll`, `WhenAny`, `ContinueWith` | Same |
| Cancellation | Manual flags | `CancellationToken` support | Same |
| Cost | Expensive to create | Cheap object; may use no thread at all | Same |

The key idea is that a `Task` is not a thread. A task from `Task.Run` runs a delegate on a **thread-pool** thread, but a task from `HttpClient.GetAsync` or `ToListAsync` is backed by an I/O operation and uses no thread while waiting. `Thread` is the low-level primitive; `Task` is the abstraction you compose.

```csharp
// I/O-bound: no thread is used while waiting
Task<Customer?> customerTask = _db.Customers.FindAsync(customerId).AsTask();

// CPU-bound: runs on a pool thread (fine in a desktop or batch app)
Task<IReadOnlyList<Installment>> scheduleTask =
    Task.Run(() => EmiCalculator.BuildSchedule(principalNpr: 500_000m, ratePct: 11.5m, months: 60));

// Dedicated thread: rare, e.g. a long-lived loop that must not occupy a pool thread
var listener = new Thread(ListenToCoreBankingFeed) { IsBackground = true, Name = "CbsFeed" };
listener.Start();
```

**Related types**
- **`ValueTask<T>`**: avoids a `Task` allocation when the result is often available synchronously (for example a cache hit). Await it only once.
- **`TaskCreationOptions.LongRunning`**: a hint that usually gives a dedicated thread instead of a pool thread.
- **`Task.Factory.StartNew`**: lower level than `Task.Run`; with an async lambda it returns `Task<Task>`, a classic bug.

**Pitfalls**
- Creating `new Thread` per request does not scale and bypasses the pool's management.
- `Task.Run` in ASP.NET Core request code usually only adds a thread hop (Q35).

**Interview tip:** Say clearly "a Task is a promise, not a thread". Interviewers often check exactly this.


### 24. Calling async without await
The method runs until its first incomplete await, then continues independently. The caller cannot naturally observe completion or exceptions, which can cause races and lost failures. Await it, return the task, or use durable background processing.

The call still starts the work immediately; the returned `Task` is simply dropped. This is called **fire-and-forget**. The compiler warns with `CS4014` inside an async method, and a discard (`_ = SendAsync()`) only hides the warning; it does not fix the design. Any exception, even one thrown before the first `await`, is stored on the dropped task and is never seen. At most it raises `TaskScheduler.UnobservedTaskException` when the task is collected.

```csharp
// Bug: request returns 200 even if SMS fails; DbContext may already be disposed
[HttpPost("{loanId}/repayments")]
public async Task<IActionResult> Post(int loanId, RepaymentDto dto, CancellationToken ct)
{
    await _repayments.RecordAsync(loanId, dto, ct);
    _notifier.SendReceiptSmsAsync(loanId, dto.AmountNpr);   // not awaited
    return Ok();
}

// Better: hand the work to a queue processed by a BackgroundService
await _repayments.RecordAsync(loanId, dto, ct);
await _receiptQueue.Writer.WriteAsync(new ReceiptMessage(loanId, dto.AmountNpr), ct); // Channel<T>
return Ok();
```

**What goes wrong**
- **Lost errors**: failures are silent, so a customer never gets a receipt and nobody knows.
- **Disposed dependencies**: the request scope ends, so a scoped `DbContext` used by the forgotten task throws `ObjectDisposedException`.
- **Races**: the caller continues and may read data before the background write finishes.
- **Lost work on shutdown**: if the app restarts or IIS recycles, the in-flight task is lost.
- **`async void`** is worse: an exception there is raised on the context and can terminate the process.

**Options, from weakest to strongest**
1. Await it, or return the task to the caller.
2. Start several tasks and await them together with `Task.WhenAll` (Q25).
3. Queue to an in-process `Channel<T>` read by a `BackgroundService` (Part 2, Q82). Survives the request, not a crash.
4. For financial side effects, use a durable queue or the **Outbox Pattern** (Part 5, Q189) so the work survives restarts.

**Senior answer:** Fire-and-forget is acceptable only when losing the work is truly harmless. In banking, notifications, ledger postings and audit entries need a durable mechanism.


### 25. WhenAll vs WhenAny
WhenAll completes after all tasks finish; WhenAny completes when the first task finishes and returns that task. Other tasks continue unless cancelled. Bound concurrency when calling external services or databases.

| | `Task.WhenAll` | `Task.WhenAny` |
|---|---|---|
| Completes when | Every task has completed | The first task completes (success, fault or cancel) |
| Returns | `Task` or `Task<T[]>` with all results | `Task<Task<T>>`: the task that finished first |
| Exceptions | Faulted if any task faulted; `await` rethrows the first, `.Exception` holds all | Never faults itself; you must await the returned task to see its error |
| Typical use | Load independent data concurrently | Timeouts, first-response-wins, process as each completes |

`Task.WhenAll` is the normal way to run **independent I/O** concurrently, so total time is close to the slowest call, not the sum. `Task.WhenAny` returns a completed task, not a result. You still need to `await` that task, and you should cancel the losers with a **`CancellationToken`**, because they keep running otherwise.

```csharp
// WhenAll: three independent calls, about max(latency) instead of the sum
var customerTask = _customers.GetAsync(customerId, ct);
var loansTask    = _loans.GetActiveAsync(customerId, ct);
var scoreTask    = _creditBureau.GetScoreAsync(customerId, ct);
await Task.WhenAll(customerTask, loansTask, scoreTask);
var dashboard = new CustomerDashboard(customerTask.Result, loansTask.Result, scoreTask.Result); // safe: completed

// WhenAny: first valuation provider wins, the other is cancelled
using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
var first = await Task.WhenAny(_valuerA.ValueAsync(collateralId, cts.Token),
                               _valuerB.ValueAsync(collateralId, cts.Token));
cts.Cancel();
decimal valueNpr = await first;   // rethrows if the winner faulted
```

**Pitfalls**
- **Unbounded fan-out**: `WhenAll` over 10,000 loans sends 10,000 calls at once. Use `Parallel.ForEachAsync` with `MaxDegreeOfParallelism` (.NET 6+) or a `SemaphoreSlim` (Q33, Q34).
- **One `DbContext` is not thread-safe**: running two queries on the same context concurrently throws. Use separate contexts or run them sequentially.
- For a simple timeout, `task.WaitAsync(TimeSpan)` (.NET 6+) is clearer than `WhenAny` with `Task.Delay`.
- Calling `WhenAny` in a loop to process results as they finish is O(n²); .NET 9+ adds `Task.WhenEach` for this.


### 26. Async deadlock
A deadlock is indefinite waiting caused by blocked dependencies. Blocking with Result/Wait can block a synchronization context needed by a continuation. Avoid sync-over-async and acquire multiple locks in consistent order.

The classic async deadlock needs two things: a single-threaded **`SynchronizationContext`** (WinForms, WPF, or classic ASP.NET on .NET Framework) and **sync-over-async** blocking with `.Result` or `.Wait()`. The calling thread blocks while holding the context. The awaited operation finishes and its continuation is posted back to that same context, which is blocked. Neither side can progress.

```csharp
// ASP.NET MVC 5 (.NET Framework) controller: hangs forever
public ActionResult Balance(int loanId)
{
    var balance = _service.GetBalanceAsync(loanId).Result;   // blocks the request thread
    return View(balance);
}

public async Task<decimal> GetBalanceAsync(int loanId)
{
    var loan = await _db.LoanEntries.FindAsync(loanId);       // continuation needs the request context
    return loan.OutstandingNpr;
}

// Fix: async all the way
public async Task<ActionResult> Balance(int loanId)
    => View(await _service.GetBalanceAsync(loanId));
```

**Forms of async deadlock and hang**
- **Context deadlock**: the case above. Fix with async all the way; `ConfigureAwait(false)` in the library helps only if every await in the chain uses it (Q28).
- **Thread-pool starvation** (ASP.NET Core): there is no request context, so the classic deadlock does not occur, but many requests blocking on `.Result` exhaust the pool. Continuations wait for a free thread, and the app looks hung under load.
- **Lock ordering**: two flows take `SemaphoreSlim` A then B, and B then A. Always acquire in the same order, and always `Release()` in `finally`.
- **Awaiting inside a lock**: `lock` cannot contain `await` (compiler error CS1996). Use `SemaphoreSlim.WaitAsync` instead (Q33).

**Diagnosing**
- Take a memory dump or use `dotnet-stack` / `dotnet-dump analyze` and look for many threads blocked in `Task.Wait` or `GetResult`.
- `dotnet-counters` showing a growing thread-pool queue length with low CPU is a strong sign of starvation.

**Legacy note:** The context deadlock is mostly a .NET Framework, WinForms and WPF problem. ASP.NET Core removed `AspNetSynchronizationContext`, but blocking is still harmful there.

Database deadlocks are a different topic: SQL Server detects them and kills a victim (Part 3, Q120).


### 27. Result, Wait, await
Result and Wait block the current thread and can cause deadlocks or thread starvation. await yields asynchronously and propagates exceptions through the async method. Prefer await.

| | `.Result` | `.Wait()` | `.GetAwaiter().GetResult()` | `await` |
|---|---|---|---|---|
| Blocks the thread | Yes | Yes | Yes | No, returns to the caller |
| Returns a value | Yes (`Task<T>`) | No | Yes | Yes |
| Exception type | `AggregateException` wrapper | `AggregateException` wrapper | Original exception | Original exception |
| Deadlock risk with a context | Yes | Yes | Yes | No |

The main difference is that `await` releases the thread, while `.Result` and `.Wait()` hold it until the task completes. Blocking also changes error handling: the exception is wrapped in an **`AggregateException`**, so a `catch (SqlException)` block does not run. `await` unwraps and rethrows the first inner exception with its original **stack trace**.

```csharp
try
{
    var installments = _schedule.GetDueAsync(loanId).Result;   // blocks; wraps errors
}
catch (TimeoutException) { /* never hit: exception is AggregateException */ }

try
{
    var installments = await _schedule.GetDueAsync(loanId, ct); // no blocking; original exception
}
catch (TimeoutException ex) { _logger.LogWarning(ex, "Schedule lookup timed out for {LoanId}", loanId); }
```

**When blocking is acceptable**
- Reading `.Result` on a task that is already complete, for example after `await Task.WhenAll(...)` (Q25).
- A synchronous entry point you cannot change. Even then, prefer `async Task Main` (C# 7.1+), async controller actions, and async interfaces.
- If you truly must block, `GetAwaiter().GetResult()` at least gives the original exception, but it has the same deadlock and starvation risks.

**Pitfalls**
- `.Wait(timeout)` returns `false` on timeout but leaves the operation running.
- Calling `.Result` on a `ValueTask` that is not complete is not supported; convert with `AsTask()` first or just await it.

**Interview tip:** Mention both problems of blocking: deadlock in context-based apps and **thread-pool starvation** in ASP.NET Core. Many candidates name only the first.


### 28. ConfigureAwait(false)
It avoids requiring continuation on the captured synchronization context. It is useful in reusable library code; ASP.NET Core usually has no custom request context, so it is less critical there. It does not create a thread.

By default, `await` captures the current `SynchronizationContext` (or the current non-default `TaskScheduler`) and posts the continuation back to it. `ConfigureAwait(false)` tells the awaiter not to do that, so the rest of the method continues on whatever thread completed the operation, usually a **thread-pool** thread.

```csharp
// Reusable library (NuGet package used by MVC 5, WPF and ASP.NET Core apps)
public async Task<CollateralValuation> GetValuationAsync(int collateralId, CancellationToken ct)
{
    using var response = await _http.GetAsync($"valuations/{collateralId}", ct).ConfigureAwait(false);
    response.EnsureSuccessStatusCode();
    return (await response.Content.ReadFromJsonAsync<CollateralValuation>(ct).ConfigureAwait(false))!;
}

// WPF view model: do NOT use it before touching UI controls
var valuation = await _client.GetValuationAsync(id, ct);   // resumes on the UI thread
ValueTextBlock.Text = valuation.MarketValueNpr.ToString("N2");
```

**Why it is useful**
- **Performance**: avoids posting back to a busy UI or legacy request context.
- **Deadlock safety**: if a consumer blocks with `.Result` on the library call, the library's continuations do not need the blocked context (Q26).

**Where it matters**
- **Library code**: use it on every await, because you do not know the host.
- **ASP.NET Core application code**: there is no `SynchronizationContext`, so it has no practical effect. Most teams omit it for readability.
- **UI and MVC 5 code**: avoid it in code that later needs the UI thread or `HttpContext.Current`.

**Pitfalls**
- It only matters when the await actually suspends. If the task is already complete, execution continues synchronously on the original context, so one `ConfigureAwait(false)` does not "switch off" the context for the rest of the method.
- It is not a fix for sync-over-async. One await in the chain without it is enough to deadlock again.
- It does not affect `ExecutionContext`; `AsyncLocal` values and culture still flow.

**Modern note:** .NET 8+ adds `ConfigureAwait(ConfigureAwaitOptions)` for `Task`, with options such as `ForceYielding` and `SuppressThrowing`.


### 29. CancellationToken
A token communicates cooperative cancellation. Pass it through controller/service/repository and I/O calls, check it during long work, and use cancellable APIs. Cancellation is not forced thread termination.

A `CancellationTokenSource` owns the signal and the `CancellationToken` is the read-only view you pass down. In ASP.NET Core, a `CancellationToken` action parameter is bound to `HttpContext.RequestAborted`, which fires when the client disconnects. Nothing stops by itself: every layer must **pass the token on** or **check it**.

- **Pass it to async APIs**: EF Core `ToListAsync(ct)`, `HttpClient.GetAsync(url, ct)`, `Stream.ReadAsync(buffer, ct)`.
- **Check it in CPU loops**: `ct.ThrowIfCancellationRequested()` every N items.
- **Timeouts**: combine the request token with a timeout using `CancellationTokenSource.CreateLinkedTokenSource(ct)` plus `CancelAfter(...)`.
- **Result**: cancellation surfaces as `OperationCanceledException` (or `TaskCanceledException`). Treat it as an expected outcome, not an error.

```csharp
[HttpGet("branches/{branchId}/overdue")]
public async Task<IActionResult> GetOverdue(int branchId, CancellationToken ct)
{
    using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
    cts.CancelAfter(TimeSpan.FromSeconds(10)); // hard limit for this report

    var loans = await _db.LoanEntries
        .Where(l => l.BranchId == branchId && l.DaysOverdue > 0)
        .Select(l => new OverdueDto(l.Id, l.Customer.Name, l.OutstandingBalance))
        .ToListAsync(cts.Token);

    return Ok(loans);
}
```

**Pitfalls**
- Catching `Exception` and logging cancellations as errors floods logs. Filter with `catch (OperationCanceledException) when (ct.IsCancellationRequested)`.
- Forgetting to dispose a `CancellationTokenSource` that uses `CancelAfter` leaks a timer.
- **Financial writes**: once a repayment has started committing, do not abandon it because the browser closed. Pass the token to the reads and validation; use an idempotency key so a client retry is safe (Q36).
- Accepting a token and never passing it on is a silent bug. Analyzer CA2016 flags it.

**Legacy note:** ASP.NET MVC 5 and Web API 2 also bind a `CancellationToken` action parameter, but what triggers it depends on the host and on attributes like `[AsyncTimeout]`. `CancellationTokenSource.CancelAsync()` is .NET 8+.

**Interview tip:** say "cooperative": the token asks code to stop, and the code decides where it is safe to stop.


### 30. Concurrency vs parallelism
Concurrency means multiple operations make progress with overlapping lifetimes; they may take turns on one thread. Parallelism means operations execute simultaneously on multiple cores/threads.

| | Concurrency | Parallelism |
|---|---|---|
| Goal | Handle many things at once (responsiveness, throughput) | Do one big job faster |
| Typical work | I/O-bound: DB queries, HTTP calls, file reads | CPU-bound: calculations, parsing, compression |
| Needs multiple cores? | No | Yes, to gain anything |
| .NET tools | `async`/`await`, `Task.WhenAll` | `Parallel.For/ForEach`, PLINQ, `Parallel.ForEachAsync` |
| Thread usage | Few threads; none blocked while waiting on I/O | One busy thread per core |

A web server is the classic example of **concurrency**: thousands of requests are in flight, but most of them are waiting on the database, so `async` I/O lets a small **thread pool** serve them all. Running an EMI schedule calculation for 50,000 loans is **parallelism**: the work is pure CPU, so splitting it across cores reduces wall-clock time.

```csharp
// Concurrency: three I/O calls overlap; no thread is blocked while they wait.
var customerTask = _customerApi.GetAsync(customerId, ct);
var creditTask   = _creditBureau.GetScoreAsync(customerId, ct);
var loansTask    = _loanRepo.GetActiveAsync(customerId, ct);
await Task.WhenAll(customerTask, creditTask, loansTask);

// Parallelism: CPU-bound work spread over cores.
Parallel.ForEach(loans, new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount },
    loan => loan.Schedule = EmiCalculator.Build(loan.Principal, loan.AnnualRate, loan.TenureMonths));
```

**Pitfalls**
- Using parallelism for I/O wastes threads that just sit blocked.
- Both concurrency and parallelism expose **shared state** to races (Q31). Async code that runs on one thread at a time can still interleave between `await` points.

**Interview tip:** "concurrency is about structure, parallelism is about execution." Then link to Q34 for the practical choice.


### 31. Race condition
A race occurs when results depend on timing. Two requests can read the same balance and overwrite each other's updates. Use atomic SQL, transactions, optimistic concurrency, or appropriate locking.

The root cause is almost always a **read-modify-write** or **check-then-act** sequence that is not atomic. Between the read and the write, another thread or request changes the data, and one update is lost.

```csharp
// Lost update: both requests read 100,000 NPR, both write their own result.
var account = await _db.LoanAccounts.FindAsync(id);      // reads 100,000
if (account.OutstandingBalance < amount) return BadRequest();
account.OutstandingBalance -= amount;                     // 100,000 - 5,000
await _db.SaveChangesAsync();                             // last writer wins
```

Two repayments of 5,000 NPR and 10,000 NPR can leave the balance at 90,000 instead of 85,000. No exception is thrown, which is why races are dangerous in finance: the data is silently wrong.

**Common forms**
- **Lost update**: two writers overwrite each other (above).
- **Check-then-act**: `if (!dict.ContainsKey(k)) dict.Add(k, v)` from two threads.
- **Non-atomic increment**: `_counter++` is read, add, write. Use `Interlocked.Increment(ref _counter)`.
- **Double submission**: a user double-clicks "Disburse" and two requests both pass validation.

**Fixes by scope**
- In-process shared memory: `lock`, `Interlocked`, concurrent collections (Q32, Q33).
- Database data across servers: an atomic conditional `UPDATE`, **optimistic concurrency** with `rowversion` (Part 3, Q98), or a short pessimistic lock (Q36).
- Duplicate requests: **idempotency keys** (Part 5, Q167).

**Pitfalls**
- Races rarely show up in local testing. They appear under load, so reproduce them with parallel integration tests that fire many requests at one record.
- `async` code is not immune: two requests on different threads still share the same database row.

**Interview tip:** name the exact interleaving (read, read, write, write). It shows you understand the problem rather than reciting "use a lock".


### 32. Thread-safe collection
A concurrent collection supports documented safe concurrent operations, e.g. ConcurrentDictionary and ConcurrentQueue. Individual thread-safe operations do not make a multi-step business transaction atomic.

`List<T>` and `Dictionary<TKey,TValue>` are safe for concurrent **reads** only. A concurrent write can corrupt their internal state, sometimes causing infinite loops or lost items. The `System.Collections.Concurrent` types use fine-grained locking or lock-free techniques instead.

| Type | Use for |
|---|---|
| `ConcurrentDictionary<K,V>` | Shared caches and lookups; `GetOrAdd`, `AddOrUpdate`, `TryRemove` |
| `ConcurrentQueue<T>` / `ConcurrentStack<T>` | FIFO / LIFO hand-off between threads |
| `ConcurrentBag<T>` | Unordered items where the same thread often adds and takes |
| `BlockingCollection<T>` | Older bounded producer/consumer with blocking `Take` |
| `Channel<T>` | Modern async producer/consumer with backpressure |
| `ImmutableDictionary`, `FrozenDictionary` (.NET 8+) | Read-mostly data replaced as a whole |

The trap is that each **method** is atomic, but a **sequence** of calls is not. `if (!cache.ContainsKey(k)) cache[k] = Load(k);` is still a race. Also, the `valueFactory` passed to `GetOrAdd` can run **more than once** under contention; only one result is stored. Wrap expensive or side-effecting factories in `Lazy<T>`.

```csharp
private readonly ConcurrentDictionary<int, Lazy<Task<InterestRate>>> _rates = new();

public Task<InterestRate> GetRateAsync(int productId) =>
    _rates.GetOrAdd(productId,
        id => new Lazy<Task<InterestRate>>(() => _repo.LoadRateAsync(id))).Value;
```

**Pitfalls**
- Mutating an object stored in a concurrent collection is not protected. Thread-safe container does not mean thread-safe contents.
- `Count` and enumeration are snapshots or moment-in-time views; do not base decisions on them.
- A process-local collection cannot coordinate several web servers. Shared state across servers belongs in the database or a distributed cache.

**Interview tip:** mention that `Channel<T>` with a `BackgroundService` is the current recommended queue for in-process background work (Q35).


### 33. lock, Monitor, SemaphoreSlim, Mutex
lock is mutual exclusion (Monitor-based); Monitor offers explicit enter/exit and wait/pulse; SemaphoreSlim limits concurrent entrants and supports WaitAsync; Mutex can coordinate across processes. Never await inside lock; a process-local lock cannot protect a multi-server database.

| Primitive | Scope | Async-friendly | Typical use |
|---|---|---|---|
| `lock` | One process | No (compiler error on `await` inside) | Short critical section over in-memory state |
| `Monitor` | One process | No | `TryEnter` with timeout, `Wait`/`Pulse` signalling |
| `SemaphoreSlim` | One process | Yes, `WaitAsync` | Async critical section or throttling to N callers |
| `Mutex` | Machine (named) | No, thread-affine | Single instance of a desktop app or Windows service |

`lock (obj)` compiles to `Monitor.Enter` / `Monitor.Exit` in a `try/finally`. Lock on a **private readonly object**, never on `this`, a `Type`, or a string. In C# 13 / .NET 9, the new `System.Threading.Lock` type is recognised by `lock` and is slightly faster. A **`Mutex`** must be released by the thread that acquired it, so it cannot span an `await`, and it is much slower because it is a kernel object.

```csharp
public sealed class TokenProvider
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private AccessToken? _token;

    public async Task<AccessToken> GetAsync(CancellationToken ct)
    {
        if (_token is { IsExpired: false }) return _token;
        await _gate.WaitAsync(ct);
        try
        {
            if (_token is { IsExpired: false }) return _token;   // double-check
            _token = await _authClient.RequestTokenAsync(ct);  // await is fine here
            return _token;
        }
        finally { _gate.Release(); }
    }
}
```

Throttling example: `new SemaphoreSlim(5)` limits calls to the credit bureau to five at a time.

**Pitfalls**
- Forgetting `Release()` in `finally` blocks callers forever.
- `SemaphoreSlim` is not re-entrant; acquiring it twice on the same flow deadlocks.
- Nested locks taken in different orders cause deadlocks. Keep one lock order.

**Senior answer:** these primitives protect **memory inside one process**. With two or more app servers, use the database (conditional update, `rowversion`, `UPDLOCK`) or, if truly needed, a distributed lock such as SQL Server `sp_getapplock` or Redis (Q36).


### 34. Parallel.ForEach vs Task.WhenAll
Use parallel loops for CPU-bound work with bounded parallelism. Use WhenAll for independent asynchronous I/O tasks. Limit concurrency to protect connection pools and downstream services.

| | `Parallel.ForEach` | `Task.WhenAll` | `Parallel.ForEachAsync` (.NET 6+) |
|---|---|---|---|
| Work type | CPU-bound, synchronous | Async I/O | Async I/O over many items |
| Threads | Blocks the caller, uses pool threads | No threads blocked while waiting | Uses pool, awaits each body |
| Concurrency limit | `MaxDegreeOfParallelism` | None built in (all start at once) | `MaxDegreeOfParallelism` |
| Exceptions | `AggregateException` | `await` rethrows the first; all in `Task.Exception` | Stops scheduling new items, throws |

`Task.WhenAll` is ideal for a **small, fixed set** of independent calls. For 10,000 items, starting every task at once can exhaust the **connection pool** or trigger rate limits. Use `Parallel.ForEachAsync` with a limit, or a `SemaphoreSlim`.

```csharp
// Send repayment reminders to many customers, at most 8 at a time.
await Parallel.ForEachAsync(dueInstallments,
    new ParallelOptions { MaxDegreeOfParallelism = 8, CancellationToken = ct },
    async (inst, token) =>
    {
        await _sms.SendAsync(inst.CustomerPhone,
            $"Installment of NPR {inst.Amount:N2} due on {inst.DueDate:d}", token);
    });
```

**Pitfalls**
- **`Parallel.ForEach` with an async lambda** creates `async void` delegates. The loop returns before the work finishes and exceptions crash the process.
- **`DbContext` is not thread-safe.** Never share one instance across parallel bodies; create a scope or use `IDbContextFactory<T>` per item.
- Inside ASP.NET Core requests, `Parallel.ForEach` steals threads from other requests. Reserve it for batch jobs and workers.

**Interview tip:** answer with the question "is the work CPU-bound or I/O-bound?" first. See Q30 and connection pooling (Part 7, Q239).


### 35. Task.Run in ASP.NET Core
Do not wrap naturally async I/O in Task.Run; it consumes a thread without improving async behavior. Use async APIs directly. For durable background work, use a hosted worker/queue.

ASP.NET Core has no UI thread and no `SynchronizationContext`. Every request already runs on a **thread pool** thread. `await Task.Run(...)` inside a request only moves the work to another pool thread while the first one waits: two context switches, no gain, and more pressure on the pool under load.

**Why it hurts**
- **Thread pool starvation**: wrapping sync-over-async (`Task.Run(() => db.Query())`) blocks pool threads; at peak load, new requests queue and latency climbs.
- **Fire-and-forget loses the request scope**: the scoped `DbContext` is disposed when the response finishes, so background code fails with `ObjectDisposedException`.
- **Lost work and exceptions**: the host does not track the task. A deployment or app pool recycle kills it, and unobserved exceptions disappear.

```csharp
// Bad: fake async + fire-and-forget with a scoped DbContext
_ = Task.Run(() => _db.AuditLogs.Add(new AuditLog(...)));

// Good: enqueue and let a hosted worker process it with its own scope
public sealed class StatementQueue(Channel<int> channel)
{
    public ValueTask EnqueueAsync(int loanId, CancellationToken ct) =>
        channel.Writer.WriteAsync(loanId, ct);
}

public sealed class StatementWorker(Channel<int> channel, IServiceScopeFactory scopes) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var loanId in channel.Reader.ReadAllAsync(stoppingToken))
        {
            using var scope = scopes.CreateScope();
            var generator = scope.ServiceProvider.GetRequiredService<IStatementGenerator>();
            await generator.GenerateAsync(loanId, stoppingToken);
        }
    }
}
```

An in-memory `Channel<T>` is still lost on restart. For work that must not be lost, such as interest posting or disbursement notifications, persist it first (an outbox table, Hangfire, or a message broker).

**When `Task.Run` is fine:** offloading CPU work from a UI thread in WPF/WinForms, or running a few CPU-heavy pieces in parallel inside a worker service.

**Legacy note:** in ASP.NET MVC 5, `HostingEnvironment.QueueBackgroundWorkItem` was the safer alternative to raw `Task.Run`. In ASP.NET Core use `BackgroundService` (Part 2, Q82).


### 36. Prevent simultaneous financial updates
Use a DB transaction plus atomic conditional update or optimistic concurrency with rowversion. Check affected rows and report conflicts; retry only when safe. Use idempotency keys and audit records. In-memory locks do not protect multiple servers.

The principle is to let the **database** be the single point of serialisation, because it is the only component every app server shares. Choose the technique by how much logic sits between the read and the write.

| Technique | How it works | Best for |
|---|---|---|
| **Atomic conditional update** | `UPDATE ... SET Balance = Balance - @x WHERE Id = @id AND Balance >= @x`, check rows affected | Simple balance changes, hot rows |
| **Optimistic concurrency** | `rowversion` in the `WHERE`; 0 rows means someone else changed it | Edits with domain logic, low contention, user edit forms |
| **Pessimistic lock** | `SELECT ... WITH (UPDLOCK, ROWLOCK)` inside a short transaction | Complex multi-step changes on a contended row |
| **Serializable / snapshot isolation** | Isolation level prevents or detects the anomaly | Rules that span several rows (Part 3, Q121) |
| **Idempotency key** | Unique key per client operation, stored with the result | Double clicks, client and gateway retries |

An **optimistic** approach fails fast and asks the caller to reload or retry. A **pessimistic** `UPDLOCK` makes the second request wait until the first commits, then read the new balance. Both keep the transaction **short**: never hold a lock while calling an external API or waiting for user input.

```csharp
await using var tx = await _db.Database.BeginTransactionAsync(ct);

var account = await _db.LoanAccounts
    .FromSqlInterpolated($"SELECT * FROM LoanAccount WITH (UPDLOCK, ROWLOCK) WHERE Id = {id}")
    .SingleAsync(ct);                        // second request blocks here

account.ApplyRepayment(amount, valueDate);   // rules: penalty first, then interest, then principal
_db.LoanTransactions.Add(LoanTransaction.Repayment(account.Id, amount, idempotencyKey));

await _db.SaveChangesAsync(ct);
await tx.CommitAsync(ct);
```

**Checklist a senior should mention**
- Check **rows affected** or catch `DbUpdateConcurrencyException`; never assume success (Part 3, Q99).
- Retry only **idempotent** operations, with a limit and backoff (Part 5, Q175).
- Write an immutable **ledger / audit row** in the same transaction as the balance change.
- Return `409 Conflict` for concurrency conflicts so the client knows to reload.

**Pitfalls**
- `lock` or `SemaphoreSlim` in the service works on one server and fails silently after scaling out.
- Long transactions and inconsistent lock order cause **deadlocks** (Part 3, Q120).

The worked 100-request version follows in the practical scenario below; the same reasoning applies to collateral allocation (Part 6, Q215).


## Practical scenario: 100 simultaneous loan updates
Avoid read-modify-write in application memory. For a debit, use one conditional SQL update: UPDATE LoanAccount SET Balance = Balance - @Amount WHERE Id = @Id AND Balance >= @Amount; then check @@ROWCOUNT. For complex changes use rowversion/transactions, safe retries, idempotency keys, short transactions, and an audit trail. A distributed lock does not replace database consistency.

**Step 1: make the balance change atomic in SQL.** SQL Server takes an update lock on the row, so the 100 statements run one after another. Each sees the committed balance of the previous one; none can overdraw.

```sql
CREATE OR ALTER PROCEDURE dbo.ApplyRepayment
    @LoanAccountId int, @Amount decimal(18,2), @IdempotencyKey uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
        -- Unique index on IdempotencyKey: a duplicate request fails here (error 2601/2627).
        INSERT dbo.ProcessedRequest (IdempotencyKey, LoanAccountId, CreatedAtUtc)
        VALUES (@IdempotencyKey, @LoanAccountId, SYSUTCDATETIME());

        UPDATE dbo.LoanAccount
           SET OutstandingBalance = OutstandingBalance - @Amount
         WHERE Id = @LoanAccountId AND OutstandingBalance >= @Amount;

        IF @@ROWCOUNT = 0
        BEGIN
            ROLLBACK;
            THROW 50001, 'Account not found or amount exceeds outstanding balance.', 1;
        END

        INSERT dbo.LoanTransaction (LoanAccountId, Amount, Type, IdempotencyKey, CreatedAtUtc)
        VALUES (@LoanAccountId, @Amount, 'Repayment', @IdempotencyKey, SYSUTCDATETIME());
    COMMIT;
END
```

The EF Core 7+ equivalent of the conditional update is `ExecuteUpdateAsync`, which returns the affected row count:

```csharp
var rows = await db.LoanAccounts
    .Where(a => a.Id == id && a.OutstandingBalance >= amount)
    .ExecuteUpdateAsync(s => s.SetProperty(
        a => a.OutstandingBalance, a => a.OutstandingBalance - amount), ct);
if (rows == 0) return Results.Conflict("Insufficient outstanding balance or account not found.");
```

**Step 2: when domain logic needs the entity, use `rowversion`.** Load, apply rules, save; EF adds `WHERE RowVersion = @original`. With 100 requests on one hot row, most attempts conflict, so retry a few times with jitter and clear the tracker between attempts.

```csharp
for (var attempt = 1; ; attempt++)
{
    var account = await db.LoanAccounts.SingleAsync(a => a.Id == id, ct);
    account.ApplyRepayment(amount);              // allocation rules, status changes
    try { await db.SaveChangesAsync(ct); break; }
    catch (DbUpdateConcurrencyException) when (attempt < 3)
    {
        db.ChangeTracker.Clear();
        await Task.Delay(Random.Shared.Next(20, 100), ct);
    }
}
```

**Step 3: make retries safe with an idempotency key.** The client sends an `Idempotency-Key` header per logical payment. A retried request with the same key returns the stored result instead of debiting twice.

**Why in-memory locks fail.** A `lock` or `SemaphoreSlim` only serialises threads in **one process**. Behind a load balancer with three instances, three requests still update the row at the same moment, and an app pool recycle drops the lock entirely. A distributed lock (Redis, `sp_getapplock`) can reduce contention, but it can expire or be lost while the holder still writes, so the **database constraint** must remain the final guard.

**Trade-offs:** the conditional update is fastest and has no retries, but keeps logic in SQL. `rowversion` keeps logic in C# but performs poorly on a very hot row. `UPDLOCK` (Q36) queues requests instead of rejecting them.


## 3. LINQ and collections


### 37. Deferred execution
Many LINQ operators build a query without running it. Enumeration, ToList, or Count executes it. Repeated enumeration can repeat database work; materialize once when reuse is needed.

Operators such as `Where`, `Select`, `OrderBy`, `Skip`, and `Take` return a query object that describes the work. Nothing runs until something pulls values from it. With **LINQ to Objects** that object is an iterator. With EF it is an `IQueryable` holding an **expression tree**, which becomes SQL only at enumeration time.

- **Deferred operators**: `Where`, `Select`, `SelectMany`, `OrderBy`, `GroupBy`, `Join`, `Skip`, `Take`, `Distinct`.
- **Immediate operators**: `ToList`, `ToArray`, `ToDictionary`, `Count`, `Any`, `First`, `Single`, `Sum`, `Max`, and `foreach`.
- **Streaming vs buffering**: `Where` and `Select` yield one item at a time. `OrderBy` and `GroupBy` are still deferred, but they read the whole source on the first `MoveNext` before yielding anything.

Because the query is evaluated late, a **captured variable** is read when the query runs, not when it is declared. Exceptions are also thrown at **enumeration time**, so a stack trace may point at the `foreach` instead of the line that built the query.

```csharp
decimal threshold = 100_000m;                       // NPR
var largeLoans = loans.Where(l => l.Principal > threshold);   // nothing runs yet

threshold = 500_000m;                               // changes the result
foreach (var loan in largeLoans) { /* uses 500,000 */ }

// EF Core: the query is built in steps and runs once, as a single SQL statement
IQueryable<LoanEntry> query = db.LoanEntries.Where(l => l.BranchId == branchId);
if (status is not null) query = query.Where(l => l.Status == status);
var page = await query.OrderBy(l => l.Id).Take(50).ToListAsync(ct);   // executes here
```

**Pitfalls**
- Enumerating the same query twice runs it twice: two SQL round trips, or the in-memory pipeline runs twice (Q40).
- Returning a deferred query from a method whose `DbContext` is then disposed causes `ObjectDisposedException` when the caller enumerates it.
- Side effects inside `Select` (logging, counters) run once per enumeration, not once per declaration.

**Interview tip:** Deferred execution is what makes it possible to compose a query in steps. Build filters as `IQueryable`, then materialize once at the edge, with `ToListAsync` in the repository or handler (Q43, Q44).


### 38. First/FirstOrDefault/Single/SingleOrDefault
First requires at least one; FirstOrDefault permits none. Single requires exactly one; SingleOrDefault permits zero or one. Single throws if multiple rows exist, so use it when uniqueness is a business invariant.

| Method | 0 matches | 1 match | 2+ matches | EF Core SQL (SQL Server) |
|---|---|---|---|---|
| `First()` | throws | returns it | returns first | `TOP(1)` |
| `FirstOrDefault()` | `default(T)` | returns it | returns first | `TOP(1)` |
| `Single()` | throws | returns it | throws | `TOP(2)` |
| `SingleOrDefault()` | `default(T)` | returns it | throws | `TOP(2)` |

Both kinds of failure throw `InvalidOperationException` ("Sequence contains no elements" or "...more than one element"). `Single` must read a second row to prove that there is no duplicate. That is why EF sends `TOP(2)`. The extra cost is small, and it buys a **uniqueness check** at runtime.

```csharp
// Business invariant: one active loan account per account number
var loan = await db.LoanEntries
    .SingleOrDefaultAsync(l => l.AccountNo == accountNo && l.IsActive, ct);

// "Latest" has no uniqueness rule, so use First with a deterministic order
var lastRepayment = await db.Repayments
    .Where(r => r.LoanEntryId == loanId)
    .OrderByDescending(r => r.PaidDate).ThenByDescending(r => r.Id)
    .FirstOrDefaultAsync(ct);
```

`FirstOrDefault` without `OrderBy` returns an **arbitrary row**. SQL Server guarantees no order without `ORDER BY`, and EF Core logs a warning for `First` without `OrderBy` or a filter. For value types `default(T)` is `0` or `0m`, which can be confused with a real zero amount. Use a nullable projection (`Select(r => (decimal?)r.Amount)`) or the .NET 6+ overload `FirstOrDefault(defaultValue)`.

**Pitfalls**
- Using `FirstOrDefault` to "make the exception go away" hides duplicate-data bugs. If two active customers share a citizenship number, `Single` exposes the problem.
- Looking up by primary key: `FindAsync(id)` checks the change tracker before going to the database. `SingleOrDefaultAsync` always queries.

**Senior answer:** Choose the operator that expresses the rule. Use `Single` for "must be unique" and `First` plus `OrderBy` for "pick one". Add `OrDefault` only when "not found" is a valid outcome that the caller handles, for example by returning 404.


### 39. Select vs SelectMany
Select maps each element to one result and can create nested sequences. SelectMany maps each item to a sequence and flattens those sequences.

| | `Select` | `SelectMany` |
|---|---|---|
| Projection | `T -> TResult` | `T -> IEnumerable<TResult>` |
| Output shape | One output per input | Zero or more outputs per input, flattened |
| Loans -> installments | `IEnumerable<List<Installment>>` | `IEnumerable<Installment>` |
| Query syntax | `select` | a second `from` clause |

`Select` keeps the outer structure, so selecting a collection gives a **sequence of sequences**. `SelectMany` concatenates the inner sequences into one **flat sequence**. An input whose inner sequence is empty contributes nothing. That is why `SelectMany` over a navigation behaves like an inner join.

```csharp
// Nested: one list of installments per loan
IEnumerable<List<Installment>> nested = loans.Select(l => l.Installments);

// Flat: every overdue installment across the branch, with loan context
var overdue = await db.LoanEntries
    .Where(l => l.BranchId == branchId)
    .SelectMany(l => l.Installments,
                (l, i) => new { l.AccountNo, i.DueDate, i.AmountDue })   // result selector
    .Where(x => x.DueDate < today)
    .ToListAsync(ct);
```

EF Core translates `SelectMany` over a collection navigation into a join (simplified):

```sql
SELECT [l].[AccountNo], [i].[DueDate], [i].[AmountDue]
FROM [LoanEntries] AS [l]
INNER JOIN [Installments] AS [i] ON [l].[Id] = [i].[LoanEntryId]
WHERE [l].[BranchId] = @branchId AND [i].[DueDate] < @today
```

**Pitfalls**
- Loans with no installments disappear from a `SelectMany` result. To keep them, use `l.Installments.DefaultIfEmpty()`, which gives a `LEFT JOIN` (Q41).
- `Select(...).ToList()` followed by a nested `foreach` that loads children causes N+1 queries (Part 3, Q92). Flatten on the server with `SelectMany` instead.
- In LINQ to Objects, `SelectMany` over two independent collections is a Cartesian product. Check that this is what you intended.


### 40. Enumerating IQueryable multiple times
Each enumeration may execute SQL again and may observe different data. Materialize once if a stable reusable result is required; otherwise keep it queryable for server-side composition.

An `IQueryable` is a **query definition**, not a result. Every `foreach`, `ToList`, `Count`, or `Any` on it sends a new command to the database. EF does not cache query results. It caches only the compiled translation. A tracking query does use **identity resolution**, so the same `LoanEntry` instance comes back, but the SQL still runs again.

```csharp
IQueryable<LoanEntry> overdue = db.LoanEntries.Where(l => l.DaysPastDue > 90);

var count = await overdue.CountAsync(ct);      // SQL #1: SELECT COUNT(*) ...
var list  = await overdue.ToListAsync(ct);     // SQL #2: SELECT ... (data may have changed)
foreach (var l in overdue) { }                 // SQL #3
```

Between call #1 and call #2 a batch job may mark more loans overdue, so `count != list.Count`. In a report that totals NPR amounts, this gives **inconsistent figures** on one screen.

**When re-execution is correct**
- Pagination: a `COUNT(*)` for the total plus a paged `SELECT` is intended. They are two different queries over the same filter.
- Composition: reusing a base `IQueryable` with different extra filters is the point of deferred execution (Q37).

**When to materialize**
- You need the same rows several times (calculate, then validate, then export). Call `ToListAsync` once and work on the list.
- You need a consistent snapshot across several queries. Run them in one transaction with a suitable isolation level, such as `SNAPSHOT`, rather than relying on materialization alone.

The same problem exists with plain `IEnumerable`. A `yield` iterator or a LINQ pipeline repeats all its work on each enumeration. The .NET analyzer **CA1851** and ReSharper's "possible multiple enumeration" warning flag this.

**Pitfalls**
- Enumerating an `IQueryable` inside a `foreach` over another open query fails with "There is already an open DataReader" unless MARS is enabled. Materialize the outer query first.
- Passing `IQueryable` to a view or serializer that enumerates it twice doubles database load without any visible sign in the code.

**Interview tip:** "Is this a query or a result?" is the question to ask. Name variables to match (`overdueQuery` vs `overdueLoans`) so a reviewer can see when SQL runs.


### 41. GroupBy, Join, GroupJoin, SelectMany
GroupBy groups by key; Join is an inner join; GroupJoin associates each outer item with matching inner items; SelectMany flattens nested sequences and can shape left-join results.

- **`GroupBy`**: returns `IGrouping<TKey, T>`. With EF it is translated to SQL `GROUP BY` when followed by aggregates (`Count`, `Sum`, `Max`).
- **`Join`**: inner join on equal keys. Outer items without a match are dropped.
- **`GroupJoin`**: each outer item plus a (possibly empty) collection of matching inner items. It is a hierarchical result, not flat rows.
- **`SelectMany`**: flattens. `GroupJoin` + `SelectMany` + `DefaultIfEmpty` is the classic **left outer join** pattern.

```csharp
// GroupBy -> aggregate per branch
var exposure = await db.LoanEntries
    .GroupBy(l => l.BranchId)
    .Select(g => new { BranchId = g.Key, Loans = g.Count(), Outstanding = g.Sum(l => l.OutstandingAmount) })
    .ToListAsync(ct);

// Join -> only loans that have collateral
var secured = db.LoanEntries.Join(db.Collaterals,
    l => l.Id, c => c.LoanEntryId,
    (l, c) => new { l.AccountNo, c.CollateralType, c.MarketValue });

// GroupJoin + SelectMany + DefaultIfEmpty -> LEFT JOIN (unsecured loans included)
var allLoans = from l in db.LoanEntries
               join c in db.Collaterals on l.Id equals c.LoanEntryId into cs
               from c in cs.DefaultIfEmpty()
               select new { l.AccountNo, MarketValue = (decimal?)c.MarketValue };
```

The `GroupBy` query above becomes (simplified):

```sql
SELECT [l].[BranchId], COUNT(*) AS [Loans], COALESCE(SUM([l].[OutstandingAmount]), 0.0) AS [Outstanding]
FROM [LoanEntries] AS [l]
GROUP BY [l].[BranchId]
```

In EF Core, a standalone `GroupJoin` is generally **not translatable**. It works when followed by `SelectMany` for a left join. When navigation properties exist, `l.Collaterals` in a projection is usually clearer than an explicit join, and EF generates the join for you. .NET 10 adds a `LeftJoin` operator that EF Core 10 translates directly, but most codebases still use the `DefaultIfEmpty` pattern.

**Pitfalls**
- In a left join the inner side can be `null`. Cast value columns to nullable (`(decimal?)c.MarketValue`), or materialization fails on `NULL`.
- A `GroupBy` that returns whole groups instead of aggregates either loads every row or fails to translate, depending on the EF version. Check with `ToQueryString()`.
- In EF6 / LINQ to Entities, complex `GroupBy` shapes often produce deeply nested SQL. Inspect it before shipping.


### 42. Any vs Count > 0
Any expresses existence and can stop at the first match; EF commonly translates it to EXISTS. Count may count all matches. Use Any for existence checks.

| | `Any()` | `Count() > 0` |
|---|---|---|
| Question asked | "Is there at least one?" | "How many?", then compare |
| LINQ to Objects | Stops at the first match | Enumerates everything (unless the source is an `ICollection<T>` without a predicate) |
| EF Core SQL | `EXISTS (SELECT 1 ...)` | `SELECT COUNT(*) ...` |
| Intent | Clear | Indirect |

```csharp
bool hasMissedInstallment = await db.Installments
    .AnyAsync(i => i.LoanEntryId == loanId && i.Status == InstallmentStatus.Missed, ct);
```

```sql
-- EF Core (simplified)
SELECT CASE WHEN EXISTS (
    SELECT 1 FROM [Installments] AS [i]
    WHERE [i].[LoanEntryId] = @loanId AND [i].[Status] = 2)
THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END
```

`EXISTS` lets SQL Server stop after the first qualifying row, so with an index on `(LoanEntryId, Status)` it is a single **index seek**. `COUNT(*)` has to visit every matching row. The optimizer can sometimes rewrite a simple count comparison, but you should not rely on that. For a loan with 240 installments, the difference is small. For "does this customer have any transaction in 10 years", it is large.

**In-memory nuances**
- For a `List<T>` or array, use the **`Count`/`Length` property**. It is O(1) and needs no LINQ. Analyzer **CA1860** recommends it over `Any()`.
- `Any()` without a predicate on an `ICollection<T>` is O(1) in modern .NET. `Any(predicate)` and `Count(predicate)` both have to enumerate, but `Any` stops early.
- On a lazy `IEnumerable` (a `yield` iterator, a database stream), `Count()` consumes the whole sequence, which may be expensive or impossible to repeat.

**Pitfalls**
- `if (query.Any()) { var items = query.ToList(); }` runs two queries. If you need the rows anyway, materialize once and check `items.Count > 0`.
- `Any()` as a guard does not prevent races. Checking "no duplicate receipt exists" and then inserting can still create a duplicate under concurrency. Enforce it with a **unique index** (Part 3, Q116).


### 43. IQueryable vs IEnumerable with EF
IQueryable builds expression trees translated by EF to SQL. After materialization or conversion to IEnumerable, subsequent operations generally run in memory. Filter and project before materializing.

| | `IQueryable<T>` | `IEnumerable<T>` |
|---|---|---|
| Namespace | `System.Linq` (inherits `IEnumerable<T>`) | `System.Collections.Generic` |
| Lambdas compiled to | `Expression<Func<T,bool>>` (data) | `Func<T,bool>` (delegate) |
| Executed by | Query provider (EF -> SQL) | CLR, in memory |
| `Where` runs | In the database | In the application, after rows arrive |
| Can call any C# method | No, only translatable ones | Yes |

The static type decides which `Where` overload is chosen at compile time: `Queryable.Where` or `Enumerable.Where`. Once a query is typed as `IEnumerable<T>`, by `AsEnumerable()`, by a method return type, or by a variable declaration, every following operator is **client-side**, even if no rows have been read yet.

```csharp
// BAD: repository hides IQueryable behind IEnumerable
public IEnumerable<LoanEntry> GetLoans() => _db.LoanEntries;

var npl = repo.GetLoans().Where(l => l.DaysPastDue > 90).Take(20).ToList();
// SQL: SELECT ... FROM [LoanEntries]          <- entire table streamed to the app
// Where/Take run in memory

// GOOD: filter, project, page on the server, then materialize
var npl2 = await _db.LoanEntries
    .Where(l => l.DaysPastDue > 90)
    .OrderBy(l => l.Id)
    .Select(l => new NplRow(l.AccountNo, l.OutstandingAmount))
    .Take(20)
    .ToListAsync(ct);
// SQL: SELECT TOP(@p) [l].[AccountNo], [l].[OutstandingAmount] FROM [LoanEntries] AS [l]
//      WHERE [l].[DaysPastDue] > 90 ORDER BY [l].[Id]
```

Use `AsEnumerable()` deliberately, when the remaining logic cannot be translated (for example a custom interest-calculation method), and only **after** the database has reduced the rows to a small set.

**Legacy note:** EF Core 1.x and 2.x silently switched to client evaluation for untranslatable parts and logged a warning. EF Core 3.0+ throws an `InvalidOperationException` instead, except in the final `Select`. EF6 throws `NotSupportedException` ("LINQ to Entities does not recognize the method..."). Code upgraded from EF Core 2 can start failing at runtime for this reason.

**Trade-offs:** Exposing `IQueryable` from a repository gives flexibility but leaks EF concerns into callers. Many teams return materialized DTOs, or accept a specification or filter object, so that query shape stays inside the data layer.


### 44. ToList on IQueryable
ToList executes the query immediately, retrieves matching rows, and stores them in memory. Apply filters, projection, ordering, and paging before calling it.

**What happens, step by step (EF Core)**
1. The **expression tree** is compiled to SQL, or the translation is taken from the query cache.
2. A connection is taken from the pool and opened. Parameters are bound.
3. The command executes and a `DbDataReader` streams rows back.
4. Each row is **materialized** into an entity or DTO.
5. For tracking queries, entities are registered in the **change tracker** with a snapshot of original values. Identity resolution ensures one instance per key.
6. The reader closes, the connection returns to the pool, and the full `List<T>` is returned.

After this point the data is a **snapshot**. Later operators on the list run in memory, and database changes are not reflected. `ToListAsync` does the same work but releases the thread during I/O. In ASP.NET Core always use the async version.

```csharp
// BAD: materializes everything, then filters and projects in memory
var all = db.Repayments.ToList();
var total = all.Where(r => r.LoanEntryId == loanId).Sum(r => r.Amount);

// GOOD: let SQL do it; nothing but one decimal crosses the wire
var total2 = await db.Repayments
    .Where(r => r.LoanEntryId == loanId)
    .SumAsync(r => r.Amount, ct);
// SELECT COALESCE(SUM([r].[Amount]), 0.0) FROM [Repayments] AS [r] WHERE [r].[LoanEntryId] = @loanId
```

**Pitfalls**
- `ToList()` too early, then `Where`/`Count`. All the filtering happens after the rows are loaded.
- `ToList()` inside a loop. That is one query per iteration (N+1, Part 3, Q92).
- Large result sets: memory grows with row count, and tracking roughly doubles the cost because of the snapshots. Use `AsNoTracking()` for read-only lists (Part 3, Q90) and paging (Part 7, Q237).
- `.ToList().Count` just to get a count. Use `CountAsync()`.

**Alternatives to full buffering:** For exports and batch jobs, `await foreach (var r in query.AsAsyncEnumerable())` streams rows one at a time without building a list. Combine it with `AsNoTracking()` so the change tracker does not grow.

**Interview tip:** Say what is in memory and when. "Everything before `ToList` is SQL, everything after is C#" is a short, accurate summary for EF Core.


### 45. Find duplicates with LINQ
Group by the expected unique key and select groups with Count() > 1. For large tables, let SQL perform the grouping rather than loading every row.

Start by defining the **business key** that should be unique, for example `(LoanEntryId, ReceiptNo)` for repayments or a normalized `CitizenshipNo` for customers. The in-memory variants (keys only, all duplicate rows, extra copies only, a `HashSet` single pass, .NET 9 `CountBy`) are covered in Part 10, Challenge 1. This answer focuses on doing it **in the database** with EF.

```csharp
// 1. Duplicate keys with counts, computed by SQL
var dupKeys = await db.Repayments
    .GroupBy(r => new { r.LoanEntryId, r.ReceiptNo })
    .Where(g => g.Count() > 1)
    .Select(g => new { g.Key.LoanEntryId, g.Key.ReceiptNo, Count = g.Count(), TotalNpr = g.Sum(r => r.Amount) })
    .ToListAsync(ct);
```

```sql
SELECT [r].[LoanEntryId], [r].[ReceiptNo], COUNT(*) AS [Count], COALESCE(SUM([r].[Amount]), 0.0) AS [TotalNpr]
FROM [Repayments] AS [r]
GROUP BY [r].[LoanEntryId], [r].[ReceiptNo]
HAVING COUNT(*) > 1
```

```csharp
// 2. Full rows that belong to a duplicate group: compose the key query as a subquery (no ToList in between)
var keyQuery = db.Repayments
    .GroupBy(r => new { r.LoanEntryId, r.ReceiptNo })
    .Where(g => g.Count() > 1)
    .Select(g => g.Key);

var dupRows = await db.Repayments
    .Join(keyQuery, r => new { r.LoanEntryId, r.ReceiptNo }, k => k, (r, k) => r)
    .OrderBy(r => r.LoanEntryId).ThenBy(r => r.Id)
    .AsNoTracking()
    .ToListAsync(ct);
```

The second query stays a single statement because `keyQuery` is never materialized. EF inlines it as a **derived table** with `GROUP BY ... HAVING`. Materializing the keys first and then using `Contains` would not work for a composite key, and it would make two round trips. Check the generated SQL with `ToQueryString()` on your EF Core version before relying on it.

**Pitfalls**
- Formatting differences hide duplicates: trailing spaces, case, `"12-01-75-01234"` vs `"120175 01234"`. Normalize in a computed column or during import, not with `Trim().ToUpper()` inside the query. Functions on the column make the predicate non-sargable.
- `NULL` keys group together in SQL `GROUP BY`. Decide whether rows with a missing receipt number really are duplicates.

**Production considerations:** Finding duplicates is diagnosis. In financial data, do not delete them blindly. Investigate the cause and reverse them through proper transactions. Prevent new ones with a **unique index** and idempotency keys (Part 3, Q116; Part 6, Q209).


### 46. Latest record per LoanEntryId
Group by LoanEntryId, order each group by CreatedDate descending and then unique Id descending, and take first. EF translation varies; SQL ROW_NUMBER() OVER (PARTITION BY LoanEntryId ORDER BY CreatedDate DESC, Id DESC) is often reliable.

This is the "greatest-n-per-group" problem with n = 1. The SQL techniques (`ROW_NUMBER`, `CROSS APPLY TOP 1`, and the risky `MAX()` join) and their performance trade-offs are covered in Part 3, Q115 and the Part 3 practical SQL challenge. The customer version is Part 10, Challenge 3. Here the focus is the EF side, using a `LoanStatusHistory` table.

```csharp
// EF Core 6+: translated to ROW_NUMBER()
var latest = await db.LoanStatusHistory
    .AsNoTracking()
    .GroupBy(h => h.LoanEntryId)
    .Select(g => g.OrderByDescending(h => h.CreatedDate).ThenByDescending(h => h.Id).First())
    .ToListAsync(ct);
```

```sql
-- Shape EF Core generates (simplified)
SELECT [t0].[Id], [t0].[LoanEntryId], [t0].[Status], [t0].[CreatedDate]
FROM (SELECT [h].[LoanEntryId] FROM [LoanStatusHistory] AS [h] GROUP BY [h].[LoanEntryId]) AS [t]
LEFT JOIN (
    SELECT [t1].*
    FROM (SELECT [h0].*, ROW_NUMBER() OVER(PARTITION BY [h0].[LoanEntryId]
                 ORDER BY [h0].[CreatedDate] DESC, [h0].[Id] DESC) AS [row]
          FROM [LoanStatusHistory] AS [h0]) AS [t1]
    WHERE [t1].[row] <= 1
) AS [t0] ON [t].[LoanEntryId] = [t0].[LoanEntryId]
```

Starting from the parent is often cleaner. It also keeps loans with no history (the latest value is `null`):

```csharp
var loans = await db.LoanEntries
    .Where(l => l.BranchId == branchId)
    .Select(l => new
    {
        l.AccountNo,
        LatestStatus = l.StatusHistory
            .OrderByDescending(h => h.CreatedDate).ThenByDescending(h => h.Id)
            .Select(h => h.Status).FirstOrDefault()
    })
    .ToListAsync(ct);
```

The **tie-breaker** `Id DESC` makes the result deterministic when two rows share a `CreatedDate`, which is common with date-only columns or bulk imports. The supporting index is `(LoanEntryId, CreatedDate DESC, Id DESC)` with `INCLUDE` for the projected columns.

**Legacy note:** EF6 and EF Core before 6 translate `GroupBy(...).Select(g => g.OrderBy...First())` poorly or not at all. In those projects, use the parent-projection form, a correlated subquery, a database view, or raw SQL (`FromSqlRaw` / `FromSqlInterpolated`, or `FromSql` in EF Core 7+) with the `ROW_NUMBER` query. Always verify the generated SQL with `ToQueryString()` (EF Core 5+).

**Pitfalls**
- `MaxBy(h => h.CreatedDate)` (.NET 6+) is fine in memory but has no tie-breaker.
- Filter before ranking. If only approved statuses count, put `Where(h => h.IsApproved)` before `GroupBy`. Otherwise a newer rejected row hides the latest approved one.


### 47. Latest three per loan
Order each LoanEntryId group by date and unique ID descending, then Take(3). For scale/provider compatibility, use ROW_NUMBER() partitioned by LoanEntryId and filter rn <= 3.

This is the same pattern as Q46 with n = 3. The extra issues are **how ties are counted** and whether loans with fewer than three rows (or none) must appear.

```csharp
// Flat list: up to 3 recent repayments per loan (loans with none are excluded)
var recent = await db.LoanEntries
    .Where(l => l.BranchId == branchId)
    .SelectMany(l => l.Repayments
        .OrderByDescending(r => r.PaidDate).ThenByDescending(r => r.Id)
        .Take(3)
        .Select(r => new { l.AccountNo, r.PaidDate, r.Amount }))
    .AsNoTracking()
    .ToListAsync(ct);

// Nested: every loan, with a list of up to 3 repayments (empty list if none)
var perLoan = await db.LoanEntries
    .Where(l => l.BranchId == branchId)
    .Select(l => new
    {
        l.AccountNo,
        Recent = l.Repayments
            .OrderByDescending(r => r.PaidDate).ThenByDescending(r => r.Id)
            .Take(3)
            .Select(r => new { r.PaidDate, r.Amount })
            .ToList()
    })
    .ToListAsync(ct);
```

EF Core translates a correlated `Take` either into a `ROW_NUMBER()` subquery filtered on `row <= 3` or, on SQL Server, a `CROSS APPLY`/`OUTER APPLY` with `TOP(3)`. The shape depends on version and query. Check with `ToQueryString()`. The equivalent hand-written SQL:

```sql
WITH ranked AS (
    SELECT r.LoanEntryId, r.Id, r.PaidDate, r.Amount,
           ROW_NUMBER() OVER (PARTITION BY r.LoanEntryId ORDER BY r.PaidDate DESC, r.Id DESC) AS rn
    FROM dbo.Repayment r
)
SELECT LoanEntryId, Id, PaidDate, Amount FROM ranked WHERE rn <= 3;

-- Alternative: one seek per loan, good when each loan has many repayments
SELECT l.AccountNo, x.PaidDate, x.Amount
FROM dbo.LoanEntry l
CROSS APPLY (SELECT TOP (3) r.PaidDate, r.Amount FROM dbo.Repayment r
             WHERE r.LoanEntryId = l.Id ORDER BY r.PaidDate DESC, r.Id DESC) x;
```

`ROW_NUMBER` always returns at most three rows per loan. `RANK` and `DENSE_RANK` give tied rows the same number, so `rank <= 3` can return four or more rows when payments share a date. Choose based on the business rule: "last three receipts" means `ROW_NUMBER`, "all payments on the last three payment dates" means `DENSE_RANK`.

**Pitfalls**
- Without the unique `Id` tie-breaker, the "third" row can change between runs, which shows up as a flaky report.
- The nested projection is one query in EF Core 3+ (a `LEFT JOIN` to the ranked subquery). In EF Core 5+ a filtered `Include` with `Take(3)` also works, but it loads full entities.
- Supporting index: `(LoanEntryId, PaidDate DESC, Id DESC) INCLUDE (Amount)`. Without it, both forms sort the whole table.


### 48. Optimize LINQ queries
Filter early, project only needed columns, page results, use AsNoTracking for read-only queries, avoid N+1 and unnecessary Include, and delay ToList until needed. Inspect generated SQL and execution plans; index filter/join columns and measure actual performance.

**Checklist**
- **Filter in SQL**: keep the query `IQueryable` until the last step (Q43). Avoid functions on columns in `Where` (`l.CreatedDate.Date == today`, `Name.ToUpper()`). They prevent index seeks. Use range predicates instead.
- **Project to DTOs** with `Select`. That reads only the needed columns, skips tracking, and makes `Include` unnecessary (Part 3, Q93).
- **`AsNoTracking()`** for read-only queries (Part 3, Q90).
- **Page** with `OrderBy` + `Skip`/`Take`, or keyset paging (`Where(l => l.Id > lastId).Take(50)`) for deep pages (Part 7, Q237).
- **Avoid N+1**: no queries inside loops; project the children or load them with one query (Part 3, Q92). Use `AsSplitQuery()` when several collection `Include`s cause a Cartesian explosion (Part 3, Q94).
- **Aggregate in SQL**: `AnyAsync`, `CountAsync`, `SumAsync` instead of loading rows (Q42, Q44).
- **Bulk updates** without loading entities: `ExecuteUpdateAsync` / `ExecuteDeleteAsync` (EF Core 7+).

```csharp
// Before: loads full entities + customer + all repayments, filters in memory
var rows = db.LoanEntries.Include(l => l.Customer).Include(l => l.Repayments).ToList()
    .Where(l => l.BranchId == branchId && l.DaysPastDue > 30).ToList();

// After: one narrow, paged, untracked query
var page = await db.LoanEntries
    .Where(l => l.BranchId == branchId && l.DaysPastDue > 30)
    .OrderBy(l => l.Id)
    .Select(l => new OverdueRow(l.AccountNo, l.Customer.FullName, l.OutstandingAmount,
                                l.Repayments.Max(r => (DateTime?)r.PaidDate)))
    .Skip(skip).Take(50)
    .TagWith("Overdue loans screen")
    .ToListAsync(ct);
```

**How to verify:** Read the SQL with `ToQueryString()` (EF Core 5+) or `LogTo`. `TagWith` adds a comment that makes the query easy to find in Query Store or Profiler. Then look at the **execution plan** and logical reads. Index the filter, join, and sort columns, for example `(BranchId, DaysPastDue) INCLUDE (AccountNo, OutstandingAmount)` (Part 3, Q105–Q108; Part 7, Q230).

For hot paths, `EF.CompileAsyncQuery` removes the per-call translation cost, although EF Core's query cache already handles most cases. A query built with different **constant values** each time defeats that cache. Captured variables become parameters, so prefer them over values embedded in dynamically built expression trees.

**Pitfalls**
- `Contains` with a large in-memory list: before EF Core 8 each value became a separate parameter or literal, which caused plan-cache churn. EF Core 8+ sends the list as one JSON parameter (`OPENJSON`). Very large lists may still be better in a temp table or a TVP.
- Optimizing without measuring. Compare duration and reads before and after (Part 7, Q236, Q238).

**Senior answer:** Make the database return exactly the rows and columns the screen needs, in as few round trips as possible, and prove it with the SQL and the plan.


## Interview delivery tips
- Define the concept, explain when to use it, and mention trade-offs.
- For database/concurrency questions, prioritize correctness before performance.
- Be precise about framework compatibility, especially in legacy .NET Framework/C# projects.
- Describe preparation topics as learning/architecture knowledge unless you have professional experience with them.
