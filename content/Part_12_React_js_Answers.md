# Part 12 – React.js
## Senior .NET Developer Interview Answers

Answers follow questions 325–368 and the practical scenario in the original interview preparation guide. They target a senior full-stack role in which React is the front end and ASP.NET Core is the back end. Examples use a loan management / banking domain and modern React (**function components, hooks, React 18/19**) with TypeScript. Version notes (for example "React 19+") show when a feature appeared, so check the version your project uses before quoting an API.

### Topics covered
- Rendering model: virtual DOM, reconciliation, JSX, props and state, keys, controlled inputs
- Hooks: `useState`, `useEffect`, `useMemo`, `useCallback`, `useRef`, `useReducer`, Context, custom hooks
- State management and data fetching: Redux Toolkit, TanStack Query, forms, race conditions
- Performance: re-renders, `React.memo`, virtualization, code splitting, concurrent features
- Architecture: project structure, React Router, TypeScript, error boundaries, SSR, Server Components
- Security, testing, accessibility, deployment, and integration with ASP.NET Core APIs


## 24. React fundamentals and rendering

### 325. Virtual DOM and reconciliation
React is a library that builds UI as a tree of components. Each render returns a lightweight tree of React elements (the "virtual DOM"); reconciliation diffs it against the previous tree and applies only the needed changes to the real DOM.

You describe *what* the screen should look like for the current state, not *how* to change it. This is the opposite of jQuery code that finds elements and mutates them by hand. When state changes, React calls the affected components again, gets a new element tree, compares it with the last one, and commits the minimal set of DOM operations.

**How reconciliation decides what to do**
- **Different element type** (`<div>` becomes `<section>`, or `LoanTable` becomes `LoanCards`): React destroys the old subtree, including its state, and mounts a new one.
- **Same type**: React keeps the DOM node or component instance and updates only changed props.
- **Lists**: children are matched by **`key`**, not by position (Q329).
- These heuristics make diffing O(n) instead of the O(n³) of a general tree diff.

```tsx
function LoanView({ compact, loans }: { compact: boolean; loans: Loan[] }) {
  // Switching compact changes the component type at this position,
  // so the old subtree unmounts and its local state (sort, selection) is lost.
  return compact ? <LoanCards loans={loans} /> : <LoanTable loans={loans} />;
}
```

Since React 16 the engine is **Fiber**: each component is a unit of work, so rendering can be split up, paused and prioritised. React 18 builds **concurrent rendering** on top of it (Q353), so an urgent keystroke can interrupt a slow list render. The element tree itself is just plain objects, cheap to create and throw away.

**Pitfalls**
- Misconception: "the virtual DOM makes React fast." Hand-written DOM updates can be faster. The virtual DOM makes *declarative* code fast enough, and React still re-runs your components, so expensive render logic is your cost (Q349).
- Defining a component inside another component creates a new type on every render, so React remounts it each time and loses input focus and state.
- Mutating the DOM directly (jQuery plugins) behind React's back leads to the real DOM and React's view of it drifting apart.

**Interview tip:** Say "React re-renders components, then reconciles; re-rendering is not the same as touching the DOM." Then mention keys and the type-change rule, because those are the two places developers see reconciliation in practice.


### 326. JSX
JSX is a syntax extension that lets you write HTML-like markup inside TypeScript or JavaScript. It is not HTML and not a template language: the compiler turns each tag into a function call, `jsx()` from `react/jsx-runtime` (React 17+), or `React.createElement` in older setups.

```tsx
// Source
const row = <LoanRow loan={loan} highlighted={loan.daysOverdue > 30} />;

// Roughly what the compiler emits (automatic runtime)
import { jsx as _jsx } from "react/jsx-runtime";
const row = _jsx(LoanRow, { loan, highlighted: loan.daysOverdue > 30 });

// Result at runtime: a plain object
// { type: LoanRow, props: { loan, highlighted: true }, key: null, ... }
```

Because JSX is just **expressions**, you use ordinary language features instead of template directives: `map` for loops, ternaries or `&&` for conditions, and functions for reuse. Lowercase tags (`div`) become strings; capitalised tags (`LoanRow`) are treated as **component references**, which is why component names must start with a capital letter.

**Rules that differ from HTML**
- `className` instead of `class`, `htmlFor` instead of `for`; event and attribute names are camelCase (`onClick`, `tabIndex`); `aria-*` and `data-*` stay hyphenated.
- `style` takes an object: `style={{ marginTop: 8 }}`.
- A component returns one root; use a **Fragment** `<>...</>` to group without an extra DOM node.
- Every tag must be closed: `<input />`, `<br />`.
- `{}` embeds an expression, never a statement (no `if` or `for` inside braces).

```tsx
function OverdueBadge({ loan }: { loan: Loan }) {
  return (
    <>
      {loan.daysOverdue > 0 && (
        <span className="badge badge-danger">{loan.daysOverdue} days overdue</span>
      )}
      <span>NPR {loan.outstanding.toLocaleString("en-IN")}</span>
    </>
  );
}
```

**Pitfalls**
- `{count && <Badge />}` renders `0` when `count` is 0. Use `count > 0 && ...` or a ternary.
- Strings in `{}` are **escaped** automatically, which is React's main XSS defence; `dangerouslySetInnerHTML` bypasses it (Q363).
- `key` and `ref` are not normal props (in React 19, `ref` is readable as a prop for function components; `key` still is not).

**Production considerations:** TypeScript compiles JSX in `.tsx` files with `"jsx": "react-jsx"` in `tsconfig.json`; Vite and SWC/Babel do the same. With the automatic runtime you no longer need `import React` in every file.

**Interview tip:** Compare JSX with Razor: Razor mixes C# into HTML and renders a string on the server; JSX produces objects that describe UI, which React then reconciles in the browser.


### 327. Props vs state
Props are read-only inputs passed from a parent to a child, like method parameters. State is data a component owns and changes over time with a setter such as `setState`; updating state schedules a re-render of that component and its children.

| | Props | State |
|---|---|---|
| Owner | Parent component | The component itself |
| Mutable by the component | No (read-only) | Yes, only through the setter |
| Changes when | Parent re-renders with new values | Setter is called |
| Typical content | Data and callbacks to display/use | UI and interaction data: input text, open/closed, selected row |
| .NET analogy | View model passed to a partial view | Fields a component keeps between requests (no MVC equivalent) |

Data flows **one way**: down through props, and back up only through callback props such as `onApprove`. A child never edits its parent's data directly. This makes it easy to trace who changed what, which is the main reason React apps scale better than two-way-bound jQuery screens.

```tsx
type Props = { loan: Loan; onApprove: (id: number) => void };

function LoanApprovalCard({ loan, onApprove }: Props) {
  const [remarks, setRemarks] = useState("");       // state: owned here
  const [confirming, setConfirming] = useState(false);

  return (
    <article>
      <h3>{loan.borrowerName}</h3>                   {/* props: read-only */}
      <p>NPR {loan.amount.toLocaleString("en-IN")}</p>
      <textarea value={remarks} onChange={e => setRemarks(e.target.value)} />
      {confirming
        ? <button onClick={() => onApprove(loan.id)}>Confirm approval</button>
        : <button onClick={() => setConfirming(true)}>Approve</button>}
    </article>
  );
}
```

State should be the **minimal** source of truth. Anything you can compute from props or other state, such as a filtered list or a total, is **derived data** and should be calculated during render, not stored.

**Pitfalls**
- Copying a prop into state (`useState(props.loan.amount)`) only reads the initial value; later prop changes are ignored. Use the prop directly, or reset the child with a `key` (Q329).
- Mutating state (`loan.status = "Approved"; setLoan(loan)`) does not re-render, because React compares by reference (`Object.is`). Create a new object.
- State is a **snapshot** per render: after `setCount(count + 1)`, `count` is still the old value in that handler (Q334).

**Interview tip:** If two components need the same state, lift it to their common parent (Q333). If it comes from the server, it is server state and belongs in a cache like TanStack Query, not `useState` (Q345).


### 328. Render and commit phases
In the render phase React calls your components to compute the new element tree and diffs it; this must be pure and may be paused, repeated or discarded. In the commit phase React applies DOM changes, attaches refs and runs effects; it is synchronous and cannot be interrupted.

**Render phase**
- React calls the component function and reconciles the result with the previous tree (Q325).
- No DOM is touched. Side effects here (API calls, subscriptions, mutating outside variables) are bugs.
- With **concurrent rendering** (React 18+), a render can be interrupted by a higher-priority update and restarted, so it may run more times than it commits.
- **StrictMode** deliberately calls components, initialisers and reducers twice in development to expose impure code. It does not happen in production.

**Commit phase**
- React inserts, updates and removes DOM nodes and sets `ref`s.
- `useLayoutEffect` callbacks run synchronously after the DOM mutation, before the browser paints (Q336).
- `useEffect` callbacks run after paint, usually asynchronously (Q335). Cleanups from the previous render run first.

```tsx
function RepaymentSummary({ loanId }: { loanId: number }) {
  const [schedule, setSchedule] = useState<Installment[]>([]);

  // Render phase: pure calculation from state
  const totalDue = schedule.reduce((sum, i) => sum + i.amountNpr, 0);

  // Commit phase: side effect after the DOM is updated
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/loans/${loanId}/schedule`, { signal: ctrl.signal })
      .then(r => r.json())
      .then(setSchedule)
      .catch(() => {});
    return () => ctrl.abort();
  }, [loanId]);

  return <p>Total due: NPR {totalDue.toLocaleString("en-IN")}</p>;
}
```

**What triggers a re-render**
- **State update** in the component (`useState` setter, `useReducer` dispatch). If the new value is `Object.is`-equal to the current one, React can bail out.
- **Parent re-render**: by default all children re-render, even if their props did not change. `React.memo` can skip this (Q350).
- **Context change**: every consumer of a context re-renders when its `value` changes (Q340).
- An external store update via `useSyncExternalStore` (Redux, Zustand use this).

A common misconception is that changing props triggers a re-render. Props only change because the **parent re-rendered**, and a re-render is not the same as a **DOM update**: if the output is identical, the commit does nothing to the DOM.

**Pitfalls**
- Calling `setState` during render without a guard causes an infinite loop.
- Treating StrictMode's double render or double effect in development as a production bug.

**Interview tip:** Relate it to a database transaction: the render phase prepares the change set and can be retried; the commit phase applies it atomically, so the user never sees a half-updated screen.


### 329. Keys in lists
A `key` gives each list item a stable identity among its siblings, so reconciliation can match items between renders when they are added, removed or reordered. Without stable keys React matches by position and can reuse the wrong DOM node and state.

When React reconciles a list it pairs old and new children by **key**. Same key means "same item, update it"; a new key means mount; a missing key means unmount. Use an ID from the data, such as the loan ID or installment number, much like a primary key in SQL Server.

```tsx
function InstallmentList({ installments }: { installments: Installment[] }) {
  return (
    <ul>
      {installments.map(i => (
        <InstallmentRow key={i.installmentNo} installment={i} />
      ))}
    </ul>
  );
}
```

**Why the array index is risky**
Imagine each row has an uncontrolled "remarks" input. With `key={index}`, deleting the first loan shifts every index down by one. React sees keys 0..n-2 still present, keeps their DOM nodes and state, and removes the last row. The remarks typed for loan A now appear next to loan B. With `key={loan.id}` React removes exactly the deleted row.

| Key choice | Verdict |
|---|---|
| Database ID (`loan.id`) | Best: stable and unique |
| Composite (`${loan.id}-${i.installmentNo}`) | Fine when no single ID exists |
| Array index | Acceptable only for static lists that never reorder, filter or insert, and hold no state |
| `Math.random()` / `crypto.randomUUID()` in render | Wrong: new key each render remounts every row |

**Key rules**
- Keys must be unique **among siblings**, not globally.
- `key` is not passed to the component as a prop; pass the ID separately if the child needs it.
- To key a group without a wrapper element, use `<Fragment key={id}>`.
- Missing keys produce a console warning; index keys do not, so the bug is silent.

**Using key to reset state:** changing a component's key forces React to unmount and mount a fresh instance. This is the clean way to reset a form when the selected record changes, instead of syncing props into state with an effect.

```tsx
<CollateralForm key={selectedLoanId} loanId={selectedLoanId} />
```

**Pitfalls**
- Generating IDs for new unsaved rows in render; generate them once when the row is created (for example `crypto.randomUUID()` in the add handler) and store them.
- Duplicate keys from data with repeated values (e.g. keying by borrower name).

**Interview tip:** Explain the deleted-row bug in one sentence; it shows you understand reconciliation, not only the warning message.


### 330. Controlled vs uncontrolled components
A controlled input gets its `value` from React state and reports every change through `onChange`, so React is the single source of truth. An uncontrolled input keeps its own value in the DOM; you set an initial `defaultValue` and read it when needed with a ref or `FormData`.

| | Controlled | Uncontrolled |
|---|---|---|
| Source of truth | React state | The DOM element |
| Props | `value` + `onChange` | `defaultValue` (or `defaultChecked`), optional `ref` |
| Read the value | Any time, from state | On submit via `ref.current.value` or `FormData` |
| Re-renders | On every keystroke | None while typing |
| Good for | Live validation, formatting, dependent fields | Simple forms, large forms, file inputs, non-React widgets |

```tsx
// Controlled: format and validate as the user types
function LoanAmountField() {
  const [amount, setAmount] = useState("");          // keep raw text, not number
  const parsed = Number(amount.replace(/,/g, ""));
  const error = amount && (isNaN(parsed) || parsed < 10_000)
    ? "Minimum loan is NPR 10,000" : null;

  return (
    <label>
      Amount (NPR)
      <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)}
             aria-invalid={!!error} />
      {error && <span role="alert">{error}</span>}
    </label>
  );
}

// Uncontrolled: read everything on submit
function CollateralNoteForm({ onSave }: { onSave: (note: string) => void }) {
  return (
    <form onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      onSave(String(data.get("note") ?? ""));
    }}>
      <textarea name="note" defaultValue="" />
      <button type="submit">Save</button>
    </form>
  );
}
```

Most real projects use a form library. **React Hook Form** registers inputs as uncontrolled for performance and still gives you validation and errors; pair it with a schema validator such as Zod (Q347). React 19 adds **form actions**: `<form action={fn}>` with `useActionState`, which reads `FormData` and works naturally with uncontrolled inputs.

**Pitfalls**
- Warning "changing an uncontrolled input to be controlled": `value` started as `undefined` and later became a string. Initialise with `""`.
- `value` without `onChange` makes the field read-only.
- `<input type="file">` is always uncontrolled; its value cannot be set from code.
- Storing amounts as `number` in state breaks typing of "1," or "0."; keep text and parse on submit.

**Interview tip:** Relate it to MVC: an uncontrolled form is like a classic post where model binding reads the fields at the end (Part 2, Q54); a controlled form is like validating every keystroke with jQuery, but with state instead of DOM queries.


### 331. Function vs class components
Function components are plain functions that take props and return JSX, using hooks for state, effects and context. Class components extend `React.Component`, keep state in `this.state` and use lifecycle methods. Function components are the modern standard; classes are legacy but still supported.

| | Function component | Class component |
|---|---|---|
| Definition | `function LoanRow(props) { return ... }` | `class LoanRow extends React.Component` |
| State | `useState`, `useReducer` | `this.state` + `this.setState` (merges objects) |
| Side effects | `useEffect`, `useLayoutEffect` | `componentDidMount`, `componentDidUpdate`, `componentWillUnmount` |
| Logic reuse | Custom hooks (Q341) | HOCs and render props |
| `this` binding | None | Handlers need binding or arrow class fields |
| Values in callbacks | Captured per render (closure) | Read from mutable `this.props` at call time |
| Error boundaries | Not possible yet | Required (`componentDidCatch`) |

```tsx
// Modern
function LoanStatus({ loanId }: { loanId: number }) {
  const [status, setStatus] = useState<string>("Loading");
  useEffect(() => {
    const ctrl = new AbortController();
    getStatus(loanId, ctrl.signal).then(setStatus).catch(() => {});
    return () => ctrl.abort();
  }, [loanId]);
  return <span>{status}</span>;
}
```

```tsx
// Legacy equivalent: same logic spread over three lifecycle methods
class LoanStatusLegacy extends React.Component<{ loanId: number }, { status: string }> {
  state = { status: "Loading" };
  componentDidMount() { this.load(); }
  componentDidUpdate(prev: { loanId: number }) {
    if (prev.loanId !== this.props.loanId) this.load();
  }
  componentWillUnmount() { /* cancel request */ }
  load() { getStatus(this.props.loanId).then(status => this.setState({ status })); }
  render() { return <span>{this.state.status}</span>; }
}
```

Hooks group code by **concern** rather than by lifecycle moment, and they let you extract that concern into a custom hook. Function components also **capture rendered values**: a timeout started in a handler sees the props of the render it came from, while a class reads `this.props` later and may see newer data.

**Why classes still appear**
- **Error boundaries** need `componentDidCatch` / `getDerivedStateFromError`; most teams use the `react-error-boundary` package (Q358).
- `getSnapshotBeforeUpdate` has no hook equivalent.
- Large existing codebases from before 2019.

**Pitfalls**
- Thinking `useEffect` is "componentDidMount with a different name". It synchronises with props and state, runs after every relevant change, and the mental model is different (Q335).
- Forgetting that `setState` in a class merges; the `useState` setter replaces the whole value.

**Legacy note:** `componentWillMount`, `componentWillReceiveProps` and `componentWillUpdate` are renamed `UNSAFE_` and are unsafe with concurrent rendering. React 19 removed old APIs such as string refs and `propTypes`/`defaultProps` on function components. New code, and the React Compiler, assume function components.


### 332. Event handling
React attaches handlers with camelCase props such as `onClick` and `onChange`, passing a function, not a string. Handlers receive a `SyntheticEvent`, a cross-browser wrapper over the native event, and React delegates them through one listener at the root container rather than on each element.

```tsx
function RepaymentForm({ loanId, onPaid }: { loanId: number; onPaid: () => void }) {
  const [amount, setAmount] = useState("");

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setAmount(e.target.value);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();                 // returning false does NOT work in React
    await fetch(`/api/loans/${loanId}/repayments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountNpr: Number(amount) }),
    });
    onPaid();
  }

  return (
    <form onSubmit={handleSubmit}>
      <input value={amount} onChange={handleChange} inputMode="decimal" />
      <button type="submit">Pay</button>
    </form>
  );
}
```

**Key points**
- Pass the function, do not call it: `onClick={handleApprove}`, not `onClick={handleApprove()}`. To pass arguments, wrap it: `onClick={() => approve(loan.id)}`.
- **`onChange`** fires on every keystroke (it maps to the native `input` event), unlike the DOM's `change` event that fires on blur.
- Use `e.preventDefault()` and `e.stopPropagation()` explicitly; `e.currentTarget` is the element the handler is on, `e.target` the element that was clicked.
- Capture-phase handlers use the `Capture` suffix: `onClickCapture`.
- State updates inside a handler are **batched** into one re-render (Q334).

Since React 17, handlers are attached to the **root container** instead of `document`, which lets several React roots or React islands coexist with legacy jQuery code on one page (Q368). React 17 also removed **event pooling**, so reading `e.target` after an `await` is safe now.

**Event handlers vs effects:** logic caused by a specific user action (submit, approve, delete) belongs in the event handler. Effects are for synchronising with something because the component is shown, such as subscribing to a socket. Posting a repayment from a `useEffect` that watches a "submitted" flag is a common anti-pattern.

**Pitfalls**
- Native listeners attached directly to inner elements (jQuery plugins) run before React handlers, because React handles the event only when it bubbles to the root; React's `stopPropagation` cannot stop them.
- Double submissions: disable the button while pending (React 19's `useActionState` or `useFormStatus` gives a pending flag), and make the API idempotent anyway.
- Clickable `div`s without `role`, `tabIndex` and keyboard handlers; use a real `button` (Q367).

**Interview tip:** Mention the TypeScript event types (`React.ChangeEvent<HTMLInputElement>`, `React.FormEvent<HTMLFormElement>`) and root delegation; both signal real project experience.


### 333. Lifting state up and composition
Lifting state up means moving shared state to the closest common parent and passing it down as props with callbacks, so two siblings stay in sync. When data must pass through many layers that do not use it, prefer composition (`children` and slot props) before reaching for Context.

**Lifting state up**
If a filter panel and a loan table both need the selected status, neither should own it. Move it to the parent page; the panel receives the value and an `onChange` callback, the table receives the value. There is now one **source of truth**.

```tsx
function LoanPortfolioPage() {
  const [status, setStatus] = useState<LoanStatus>("Active");   // lifted here
  return (
    <>
      <LoanFilter status={status} onStatusChange={setStatus} />
      <LoanTable status={status} />
    </>
  );
}
```

**Prop drilling** is the problem that follows: a value passes through components such as `Layout` and `Sidebar` only so a deep child can read it. It couples intermediate components to data they do not care about and makes refactoring noisy.

**Composition first**
Instead of passing data down, pass already-built elements down. The parent that owns the data creates the child that needs it, and intermediate components just render `children` or a slot prop. This is similar to Razor layouts with `@RenderBody` and sections (Part 2, Q57).

```tsx
function LoanDetailsLayout({ header, actions, children }: {
  header: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section>
      <header>{header}{actions}</header>
      <div className="content">{children}</div>
    </section>
  );
}

function LoanDetailsPage({ loan, user }: { loan: Loan; user: User }) {
  return (
    <LoanDetailsLayout
      header={<h1>{loan.borrowerName}</h1>}
      actions={user.canApprove && <ApproveButton loanId={loan.id} />}
    >
      <RepaymentSchedule loanId={loan.id} />
    </LoanDetailsLayout>
  );
}
```

`LoanDetailsLayout` never sees `user` or `loan`; it only arranges what it is given.

**Choosing the tool**
| Situation | Use |
|---|---|
| Two siblings share a value | Lift state to the parent |
| Middle layers only forward props | Composition (`children`, slots) |
| Truly global, rarely changing data (current user, theme, locale) | Context (Q340) |
| Frequently changing app-wide client state | Redux Toolkit or Zustand (Q343) |
| Data from the API | TanStack Query cache (Q345) |

**Trade-offs:** Lifting state too high makes the whole page re-render on every change; keep state as close as possible to where it is used and lift only as far as needed. Context removes drilling but hides dependencies and re-renders all consumers on change.

**Senior answer:** "I keep state local, lift it to the nearest common parent when siblings share it, use composition to avoid drilling through layout components, and use Context only for stable cross-cutting values. Server data goes into a query cache, not into lifted state."


## 25. Hooks

### 334. useState and batching
`useState` gives a component a state value and a setter. Calling the setter schedules a re-render; it does not change the variable in the current render. React 18+ batches several updates into one render, even inside promises and timeouts.

Each render sees a **state snapshot**. Inside one event handler, `amount` keeps the value it had when the render started, even after `setAmount(...)`. React stores the new value and renders again later. If the next value depends on the previous one, pass a **functional updater** such as `setCount(c => c + 1)`, because React queues updaters and runs them in order.

**Key points**
- **Replace, not merge**: unlike class `setState`, the setter replaces the value. Spread objects yourself: `setForm(f => ({ ...f, tenor: 24 }))`.
- **Lazy initializer**: `useState(() => parseDraft(localStorage))` runs the function only on the first render.
- **Bail-out**: if the new value is the same by `Object.is`, React can skip the re-render. Mutating an array and passing the same reference is therefore a bug: nothing updates.
- **Automatic batching (React 18+ with `createRoot`)**: updates in event handlers, `setTimeout`, promises and native listeners produce one render. Before React 18, only updates inside React event handlers were batched.
- **`flushSync`** from `react-dom` forces an immediate synchronous render. Use it rarely, for example before measuring the DOM.

```tsx
function RepaymentCounter() {
  const [paidCount, setPaidCount] = useState(0);
  const [lastPaidNpr, setLastPaidNpr] = useState<number | null>(null);

  async function recordTwoInstallments() {
    await api.post('/api/loans/42/repayments', { count: 2 });
    // Wrong: both read the same snapshot, result is +1
    // setPaidCount(paidCount + 1); setPaidCount(paidCount + 1);
    setPaidCount(c => c + 1);
    setPaidCount(c => c + 1);      // +2, as intended
    setLastPaidNpr(15_000);
    console.log(paidCount);        // still the old value: snapshot
  }                                // React 18+: one render for all three updates
  return <button onClick={recordTwoInstallments}>Paid: {paidCount}</button>;
}
```

**Pitfalls**
- Reading state right after setting it and expecting the new value.
- Storing values that can be **derived** from props or other state (totals, filtered lists). Compute them during render instead.
- Copying a prop into state (`useState(props.loan)`) and expecting it to follow later prop changes. The initial value is used only once; use a `key` to reset (Q329).

**Legacy note:** In React 17 and earlier, two setters inside a `fetch().then` callback caused two renders. React 18 kept that behaviour only for the legacy `ReactDOM.render` root, which React 19 removed.

**Interview tip:** Compare it to a C# method that queues a message instead of assigning a field: the change is visible on the next render, not on the next line.


### 335. useEffect
`useEffect` synchronizes a component with something outside React, such as a fetch, a subscription or a timer. It runs after render is committed, re-runs when a dependency changes by `Object.is`, and its cleanup runs before the next run and on unmount.

A common misconception is that `useEffect` is a lifecycle method like `componentDidMount`. It is better to think of it as **synchronization**: "while this component shows loan `loanId`, keep a subscription for that loan open". The **dependency array** lists every reactive value the effect reads. The **cleanup function** undoes what the effect did, much like `Dispose` on an `IDisposable` (Part 7, Q241).

**Dependency forms**
- No array: runs after every render. Rarely what you want.
- `[]`: runs once after mount (twice in development under StrictMode, see below).
- `[loanId]`: runs after mount and whenever `loanId` changes.

```tsx
function LoanSummary({ loanId }: { loanId: number }) {
  const [loan, setLoan] = useState<Loan | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();      // like a CancellationToken
    fetch(`/api/loans/${loanId}`, { signal: controller.signal })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setLoan)
      .catch(e => { if (e.name !== 'AbortError') setError(e.message); });
    return () => controller.abort();               // runs on loanId change and unmount
  }, [loanId]);

  if (error) return <p role="alert">{error}</p>;
  return loan ? <p>Outstanding: NPR {loan.outstanding}</p> : <p>Loading...</p>;
}
```

The `AbortController` maps directly to `CancellationToken` (Part 1, Q29): the cleanup cancels the old request so a slow response for the previous loan cannot overwrite the new one (Q348).

**Common mistakes**
- **Missing dependencies**: the effect reads a stale value. Do not silence `react-hooks/exhaustive-deps`; fix the code.
- **Infinite loops**: an object or function created during render is a new reference every time, so the effect re-runs, sets state, and renders again. Move it inside the effect or memoize it (Q337).
- **`async` effect function**: `useEffect(async () => ...)` returns a promise, not a cleanup. Define an async function inside and call it.
- **Effects for derived data**: computing `total` in an effect and storing it in state costs an extra render. Calculate during render.
- **Effects for user events**: submit logic belongs in the event handler, not in an effect that watches a `submitted` flag.

**StrictMode:** in development, React 18+ mounts, unmounts and mounts again to prove the cleanup is correct. Two requests in the Network tab in dev is expected, not a production bug.

**Senior answer:** For server data in real apps, prefer TanStack Query or a router loader (Q345); keep `useEffect` for true external synchronization such as WebSockets, timers and third-party widgets.


### 336. useEffect vs useLayoutEffect
`useLayoutEffect` runs synchronously after React updates the DOM but before the browser paints, so it can measure layout and change it without a visible flicker. `useEffect` usually runs after paint and does not block it. Default to `useEffect`.

Both hooks have the same signature and cleanup rules. The only difference is **timing**. Because `useLayoutEffect` blocks the paint, any slow code inside it delays what the user sees. Use it only when the effect must read layout (`getBoundingClientRect`, scroll position) and then update the UI before the first paint.

| | `useEffect` | `useLayoutEffect` |
|---|---|---|
| When it runs | After commit, usually after paint | After DOM mutation, before paint |
| Blocks painting | No | Yes |
| Typical use | Fetching, subscriptions, logging, timers | Measuring DOM, positioning tooltips/popovers, scroll restore |
| Server rendering | Does not run on the server | Does not run on the server; layout-dependent UI may flash after hydration |
| Risk | Visible flicker if used for layout | Slower, janky UI if overused |

```tsx
function CollateralTooltip({ anchor, text }: { anchor: HTMLElement; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);

  useLayoutEffect(() => {
    const tip = ref.current!.getBoundingClientRect();
    const box = anchor.getBoundingClientRect();
    // Flip above the field if there is no room below; done before paint, so no jump
    setTop(box.bottom + tip.height > window.innerHeight ? box.top - tip.height : box.bottom);
  }, [anchor, text]);

  return <div ref={ref} role="tooltip" style={{ position: 'fixed', top }}>{text}</div>;
}
```

With `useEffect` here, the user could briefly see the tooltip in the wrong place and then see it jump. With `useLayoutEffect`, React re-renders synchronously with the corrected `top` before the browser paints.

**Pitfalls**
- Using `useLayoutEffect` "to be safe". It makes every update slower and gives no benefit for fetches or subscriptions.
- Expecting it to work in SSR. On the server neither hook runs, so the server HTML cannot contain measured values. Render a sensible default or render the measured part only on the client.

**Related:** `useInsertionEffect` (React 18+) runs before layout effects and is meant only for CSS-in-JS libraries that inject `<style>` tags. Application code should not need it.

**Legacy note:** `useLayoutEffect` has the same timing as `componentDidMount` / `componentDidUpdate` in class components, which is why converting class code directly sometimes needs it.


### 337. useMemo and useCallback
`useMemo` caches the result of a calculation and `useCallback` caches a function reference between renders until a dependency changes. Use them for expensive work or to keep a prop stable for a `React.memo` child or a hook dependency, not on every value.

`useCallback(fn, deps)` is the same as `useMemo(() => fn, deps)`. Neither makes a component faster by itself. They help only when something downstream compares references: a child wrapped in **`React.memo`** (Q350), or a **dependency array** of `useEffect` or another memo. Memoization also costs memory and a dependency comparison on every render.

**When they help**
- **Expensive calculation**: building a 360-row amortization schedule or filtering 10,000 loans on every keystroke.
- **Referential stability**: passing a handler or object to a memoized child or to a context value (Q340).
- **Effect dependencies**: an object used in `useEffect` deps that would otherwise be new every render.

```tsx
function LoanSchedulePage({ principalNpr, ratePct, months }: LoanTerms) {
  const [filter, setFilter] = useState<'all' | 'overdue'>('all');

  // Recomputed only when the loan terms change, not when the filter changes
  const schedule = useMemo(
    () => buildAmortizationSchedule(principalNpr, ratePct, months),
    [principalNpr, ratePct, months]
  );

  // Stable reference, so the memoized grid does not re-render on every parent render
  const handlePay = useCallback((installmentNo: number) => {
    api.post(`/api/loans/repayments`, { installmentNo });
  }, []);

  return <ScheduleGrid rows={schedule} filter={filter} onPay={handlePay} />;
}
const ScheduleGrid = memo(function ScheduleGrid(props: ScheduleGridProps) { /* ... */ });
```

**Misconceptions**
- **"`useMemo` is a semantic guarantee."** It is a performance hint. React may discard the cache (for example, in development or for offscreen parts), so code must still be correct if the function runs again. Do not use it to run side effects only once.
- **"`useCallback` prevents the function from being created."** The inline function is still created each render; React just returns the cached one.
- Memoizing a callback passed to a plain (non-memo) child achieves nothing.

**React Compiler (stable 1.0 since late 2025, opt-in build plugin):** `babel-plugin-react-compiler` analyses components at build time and inserts memoization automatically. It works best with React 19 and supports React 17/18 through `react-compiler-runtime`. In a project that has enabled it, most manual `useMemo`, `useCallback` and `React.memo` become unnecessary for new code; keep existing ones until profiling shows they can go. It relies on code following the Rules of Hooks and the purity rules (Q342), and `"use no memo"` opts a component out. Without the compiler, the manual advice above still applies.

**Interview tip:** Say "measure first with the React DevTools Profiler, then memoize the specific hot path" (Q354). That answer is stronger than "I wrap everything in `useCallback`".


### 338. useRef
`useRef` returns a mutable object whose `.current` property survives across renders without causing a re-render when it changes. Use it to reference DOM nodes and to hold values such as timer ids or the latest callback that the UI does not display.

Think of a ref as an **instance field** on the component, the way a C# class keeps a private field that is not part of its public state. State is for data that affects the output; a ref is for data that does not. Changing `ref.current` never triggers a render, and the same object is returned on every render.

**Common uses**
- **DOM access**: focusing an input, scrolling a grid row into view, measuring size (Q336), integrating a non-React widget such as a chart library.
- **Mutable instance values**: interval or timeout ids, an `AbortController`, a WebSocket connection.
- **Latest value** for long-lived callbacks: store the newest handler in a ref so a subscription set up once can call it without re-subscribing.
- **Previous value**: keep the last rendered value for comparison.

```tsx
function RepaymentForm({ loanId }: { loanId: number }) {
  const amountRef = useRef<HTMLInputElement>(null);
  const autosaveTimer = useRef<number | undefined>(undefined);

  useEffect(() => { amountRef.current?.focus(); }, []);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    window.clearTimeout(autosaveTimer.current);              // no re-render needed
    autosaveTimer.current = window.setTimeout(() => {
      api.put(`/api/loans/${loanId}/draft`, { amountNpr: Number(e.target.value) });
    }, 800);
  }
  useEffect(() => () => window.clearTimeout(autosaveTimer.current), []);

  return <label>Amount (NPR) <input ref={amountRef} onChange={handleChange} /></label>;
}
```

**Pitfalls**
- **Reading or writing `ref.current` during render** (except a one-time lazy initialization). The output then depends on a value React does not track, and it breaks under concurrent rendering and the React Compiler.
- Using a ref to "fix" stale state. If the UI must show the value, it belongs in state.
- Expecting `ref.current` to be set during the first render. DOM refs are attached in the commit phase, so read them in effects or event handlers.

**React 19 changes**
- **`ref` as a prop**: function components receive `ref` like any other prop, so `forwardRef` is no longer needed for new code (it still works).
- **Ref callback cleanup**: a callback ref can return a cleanup function, called when the element is removed.
- The TypeScript types require an argument: `useRef<T>(null)` or `useRef<T>(undefined)`.

**Related:** `useImperativeHandle` lets a component expose a small API (for example `focus()` or `reset()`) through a ref instead of the raw DOM node.


### 339. useReducer
`useReducer(reducer, initialState)` manages state through a pure `(state, action) => newState` function and returns `[state, dispatch]`. Prefer it over `useState` when several values change together or the next state depends on named transitions, such as a multi-step loan application.

The **reducer** holds all update logic in one pure function, outside the component. Components describe *what happened* by calling `dispatch({ type: 'submitted' })`; the reducer decides *how state changes*. This is the same model as Redux (Q344), scoped to one component. The `dispatch` function has a **stable identity**, so it is safe to pass to children or Context without memoization.

| | `useState` | `useReducer` |
|---|---|---|
| Best for | Independent, simple values | Related values updated together |
| Update logic | Spread across handlers | Centralised in one pure function |
| Testing | Through the component | Reducer is unit-testable on its own |
| Passing down | Several setters | One stable `dispatch` |
| Boilerplate | Minimal | More (action types) |

```tsx
type State = { step: 1 | 2 | 3; status: 'editing' | 'submitting' | 'error'; error?: string };
type Action =
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'submit' }
  | { type: 'failed'; message: string };

function applicationReducer(state: State, action: Action): State {
  switch (action.type) {
    case 'next':   return { ...state, step: Math.min(state.step + 1, 3) as State['step'] };
    case 'back':   return { ...state, step: Math.max(state.step - 1, 1) as State['step'] };
    case 'submit': return { ...state, status: 'submitting', error: undefined };
    case 'failed': return { ...state, status: 'error', error: action.message };
  }
}

function LoanApplicationWizard() {
  const [state, dispatch] = useReducer(applicationReducer, { step: 1, status: 'editing' });
  return <WizardSteps state={state} dispatch={dispatch} />;
}
```

A TypeScript **discriminated union** for `Action` makes the `switch` exhaustive: add a new action type and the compiler flags every reducer that does not handle it, much like a `switch` over an enum with a nullable-warning check in C#.

**When to prefer `useReducer`**
- The next state depends on the previous state and on the kind of event (wizard steps, form status machines).
- Several fields must stay consistent, for example `status` and `error` never contradicting each other.
- Deeply nested children need to trigger updates: pass `dispatch` through Context (Q340).

**Pitfalls**
- Mutating `state` inside the reducer. Always return a new object; React bails out if the reference is unchanged.
- Side effects in the reducer (API calls, `localStorage`). Reducers must be pure; StrictMode calls them twice in development to expose this.
- Using `useReducer` for one boolean. That is ceremony without benefit.

**Interview tip:** The optional third argument, `useReducer(reducer, arg, init)`, lazily builds the initial state, similar to the lazy initializer of `useState`.


### 340. Context API
The Context API passes a value down the tree without prop drilling: a provider supplies it and any descendant reads it with `useContext`. Its main performance pitfall is that every consumer re-renders when the provider's value changes by reference.

Context is a **transport mechanism**, not a state manager. It works like **scoped dependency injection** in ASP.NET Core (Part 2, Q71): a provider registers a value for a subtree, and components "resolve" it with `useContext`. Good uses are values that change rarely: the current user, permissions, theme, locale, the selected branch, or a service such as an API client.

```tsx
type Session = { user: User; branchCode: string };
const SessionContext = createContext<Session | null>(null);
const SessionActionsContext = createContext<{ switchBranch(code: string): void } | null>(null);

export function SessionProvider({ user, children }: { user: User; children: React.ReactNode }) {
  const [branchCode, setBranchCode] = useState(user.defaultBranch);
  const session = useMemo(() => ({ user, branchCode }), [user, branchCode]);   // stable value
  const actions = useMemo(() => ({ switchBranch: setBranchCode }), []);
  return (
    <SessionContext.Provider value={session}>
      <SessionActionsContext.Provider value={actions}>{children}</SessionActionsContext.Provider>
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
```

**Performance pitfalls**
- **New object every render**: `value={{ user, branchCode }}` creates a new reference each time the provider renders, so all consumers re-render even if nothing changed. Memoize the value.
- **One big context**: any field change re-renders every consumer. Split by how often things change, for example state and actions in separate contexts.
- **No selectors**: a component that needs only `branchCode` still re-renders when `user` changes. Context has no built-in subscription to part of a value.
- **`React.memo` does not block it**: a memoized component that calls `useContext` re-renders when the context changes.

**Fixes:** memoize the value, split contexts, keep the provider low in the tree, pass `dispatch` from `useReducer` (stable) instead of many callbacks (Q339). For frequently changing, widely shared state, use Redux Toolkit or Zustand, which let components subscribe to a slice (Q343).

**React 19+:** `<SessionContext value={session}>` can be rendered directly as a provider (`.Provider` still works), and `use(SessionContext)` reads context and, unlike `useContext`, may be called inside conditions.

**Pitfalls**
- Using Context for fast-changing data such as form input values or a live NPR exchange rate ticker.
- Forgetting a default or a guard: `createContext(null)` plus a custom hook that throws gives a clear error instead of `undefined` bugs.


### 341. Custom hooks
A custom hook is a function whose name starts with `use` and that calls other hooks to package reusable stateful logic, such as fetching a loan with loading and error state. Each component that calls it gets its own independent state; the hook shares logic, not data.

Custom hooks are the hooks-era replacement for **higher-order components** and **render props**. They let you pull logic out of a component the way you would extract a service class in C#, but they still run inside the component's render. The `use` prefix is not decoration: it tells the linter and the React Compiler that the function follows the Rules of Hooks (Q342).

**Guidelines**
- Name by purpose: `useLoan`, `useDebouncedValue`, `useOnlineStatus`, not `useEffectOnce`.
- Return what callers need: a tuple for two values (like `useState`), an object when there are more, so callers can pick by name.
- Keep inputs explicit and list them in effect dependencies.
- If a function calls no hooks, it is a plain utility; do not prefix it with `use`.

```tsx
type LoanState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'success'; loan: Loan };

export function useLoan(loanId: number): LoanState {
  const [state, setState] = useState<LoanState>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    fetch(`/api/loans/${loanId}`, { signal: controller.signal })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((loan: Loan) => setState({ status: 'success', loan }))
      .catch(e => { if (e.name !== 'AbortError') setState({ status: 'error', message: e.message }); });
    return () => controller.abort();
  }, [loanId]);

  return state;
}

// Usage: the component focuses on presentation
function LoanHeader({ loanId }: { loanId: number }) {
  const result = useLoan(loanId);
  if (result.status === 'loading') return <Spinner label="Loading loan" />;
  if (result.status === 'error') return <p role="alert">{result.message}</p>;
  return <h2>{result.loan.borrowerName}: NPR {result.loan.outstanding}</h2>;
}
```

Returning a **discriminated union** instead of three separate flags (`isLoading`, `error`, `data`) makes impossible combinations unrepresentable, and TypeScript narrows `result.loan` only in the `success` branch.

**Testing:** use `renderHook` from `@testing-library/react` with a mocked `fetch` or MSW (Q365).

**Pitfalls**
- Expecting two components calling `useLoan(42)` to share one request or cache. They do not; for shared server state with caching and deduplication, wrap TanStack Query instead (Q345).
- Returning new objects or functions every render that callers put in dependency arrays. Memoize returned callbacks, or rely on the React Compiler if the project uses it (Q337).

**Senior answer:** Good custom hooks form a small domain layer for the UI: `useRepaymentSchedule`, `usePermissions`, `useCollateralForm`. Components stay thin and the logic is testable without rendering markup.


### 342. Rules of Hooks
Hooks must be called at the top level of a function component or custom hook, never inside conditions, loops, nested functions or after an early return, and never from plain functions or class components. React identifies each hook by its call order.

React does not know hooks by name. For each component instance it keeps a **list of hook slots** and matches them by **call order**: the first `useState` call gets slot 1, the next hook slot 2, and so on. If a condition skips a hook on one render, every later hook reads the wrong slot, and state from one hook appears in another. The rules guarantee that the order is identical on every render.

**The two rules**
- **Only call hooks at the top level**: not in `if`, loops, `try/catch` blocks, callbacks or after a conditional `return`.
- **Only call hooks from React functions**: function components and custom hooks (names starting with `use`), not from utility functions, event handlers or class components.

```tsx
// Wrong: hook after an early return, so the order changes when loanId is missing
function CollateralPanel({ loanId }: { loanId?: number }) {
  if (!loanId) return <p>No loan selected</p>;
  const [items, setItems] = useState<Collateral[]>([]);   // sometimes slot 1, sometimes skipped
  useEffect(() => { /* load collateral for loanId */ }, [loanId]);
  return <CollateralList items={items} />;
}

// Right: call hooks unconditionally, put the condition inside them or split the component
function CollateralPanelFixed({ loanId }: { loanId?: number }) {
  const [items, setItems] = useState<Collateral[]>([]);
  useEffect(() => {
    if (!loanId) return;                                    // condition inside the effect
    /* load collateral for loanId */
  }, [loanId]);
  if (!loanId) return <p>No loan selected</p>;
  return <CollateralList items={items} />;
}
```

Often the cleanest fix is to **split the component**: the parent handles the "no loan" case and renders `<CollateralDetails loanId={id} />` only when an id exists, so the child's hooks always run.

**Enforcement**
- `eslint-plugin-react-hooks`: `rules-of-hooks` reports violations as errors; `exhaustive-deps` checks dependency arrays. Treat both as build-breaking in CI.
- React detects a changed hook count at runtime and throws "Rendered fewer hooks than expected".

**Exceptions and React 19**
- **`use` (React 19+)** reads a promise or context and is the one API that may be called inside conditions and loops. It must still be called during render, not in callbacks.
- The broader **Rules of React** also require components and hooks to be pure and props, state and hook arguments to be treated as immutable. The React Compiler (Q337) depends on these rules and skips components that break them.

**Legacy note:** Class components keep state in fields on an instance, so they never needed call-order rules, but they also cannot call hooks.

**Interview tip:** Explaining the call-order slot list is what separates a senior answer from reciting the rules.


## 26. State management and data fetching

### 343. Choosing a state approach
Pick the smallest scope that works: local `useState` for one component, lifted state or Context for a subtree that changes rarely, and Redux Toolkit or Zustand for shared client state that many screens update often. Server data belongs in TanStack Query, not in any of these.

Start by asking **who owns the data** and **how often it changes**. Most "state management" problems come from treating API data as client state. Once loans, schedules and customers live in a query cache (Q345), what remains is usually small: the logged-in user, theme, a wizard's draft, UI filters.

| Option | Good for | Watch out for |
|---|---|---|
| `useState` / `useReducer` | Form fields, toggles, one screen's filters | Prop drilling if many levels need it (Q333) |
| URL (search params) | Filters, page number, selected tab | Must be serializable; shareable links are a bonus |
| Context | Theme, locale, current user, DI-like services | Every consumer re-renders when the value changes (Q340) |
| Zustand | Shared client state with selectors, little boilerplate | Less structure; conventions are up to the team |
| Redux Toolkit | Large apps, many teams, complex workflows, DevTools time travel | More ceremony; overkill for small apps (Q344) |
| TanStack Query / RTK Query | Anything fetched from the API | Not a general client-state store |

Context is a **dependency injection** mechanism, not a store. It has no selectors, so a provider whose value changes often re-renders every consumer. A library such as **Zustand** or **Redux** lets a component subscribe to one slice with a selector, so it re-renders only when that slice changes.

```tsx
import { create } from 'zustand';

type LoanFilterState = {
  branchId: string | null;
  status: 'Active' | 'Overdue' | 'Closed' | 'All';
  setStatus: (s: LoanFilterState['status']) => void;
};

export const useLoanFilters = create<LoanFilterState>()((set) => ({
  branchId: null,
  status: 'All',
  setStatus: (status) => set({ status }),
}));

// Re-renders only when status changes, not when branchId changes
const status = useLoanFilters((s) => s.status);
```

**Interview tip:** Say the decision order out loud: local first, then URL, then lift or compose, then Context for rarely changing values, then a store. Then add "and server state goes to a query cache". That shows you are not reaching for Redux by default.

**Pitfalls**
- One giant Context holding everything, so a keystroke re-renders the whole app.
- Copying query results into Redux and then fighting to keep them in sync.
- Global state for data only one screen uses; it outlives the screen and leaks between navigations.

**Senior answer:** Mention the **team** factor. Redux Toolkit gives a large team strong conventions and good tooling. A five-person team with mostly CRUD screens is usually better served by TanStack Query plus a little Zustand or Context.


### 344. Redux Toolkit
Redux Toolkit (RTK) is the official way to write Redux: `configureStore` builds a single store, `createSlice` generates reducers and action creators for one feature using Immer, and middleware such as thunks or the listener middleware handles side effects between dispatch and reducer.

The core idea is unchanged from classic Redux. The whole client state lives in one **store**. Components **dispatch** plain action objects. **Reducers** are pure functions `(state, action) => newState`. RTK removes the boilerplate: no hand-written action type constants, no `switch` statements, no spread-heavy immutable updates.

- **Store**: `configureStore` combines slice reducers, adds the thunk middleware, and in development adds checks for accidental mutation and non-serializable values. Redux DevTools work out of the box.
- **Slice**: `createSlice` takes a name, initial state and reducer functions. It returns `slice.reducer` and `slice.actions`.
- **Reducers with Immer**: you write `state.items.push(x)`. Immer records the changes on a draft and produces a new immutable object. Mutation is only safe inside RTK reducers.
- **Middleware**: sits between `dispatch` and the reducers, much like ASP.NET Core middleware wraps a request. Used for async logic (`createAsyncThunk`), logging, and `createListenerMiddleware` for "when X happens, do Y".
- **RTK Query**: the data-fetching and caching layer bundled with RTK. It plays the same role as TanStack Query (Q345).

```ts
import { createSlice, configureStore, type PayloadAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';

type DraftState = { principalNpr: number; tenureMonths: number; step: 1 | 2 | 3 };
const initialState: DraftState = { principalNpr: 0, tenureMonths: 12, step: 1 };

const loanDraftSlice = createSlice({
  name: 'loanDraft',
  initialState,
  reducers: {
    setPrincipal(state, action: PayloadAction<number>) {
      state.principalNpr = action.payload; // Immer makes this immutable
    },
    nextStep(state) {
      if (state.step < 3) state.step++;
    },
    reset: () => initialState,
  },
});

export const { setPrincipal, nextStep, reset } = loanDraftSlice.actions;

export const store = configureStore({ reducer: { loanDraft: loanDraftSlice.reducer } });
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
```

A component reads with `useAppSelector((s) => s.loanDraft.step)` and re-renders only when that selected value changes by reference. Selectors that build new arrays or objects should be memoized with **`createSelector`**, otherwise every store update re-renders the component.

**Pitfalls**
- Putting API responses in slices by hand; use RTK Query or TanStack Query instead.
- Storing non-serializable values (class instances, `Date`, promises) in the store.
- Returning a new object from `useSelector` on every call.

**Legacy note:** Older code uses `createStore`, `connect`, `mapStateToProps` and hand-written action types. RTK 2 removed the object form of `extraReducers` (use the `builder` callback) and requires the `middleware` option to be a callback.


### 345. Server state vs client state
Server state is data owned by the backend, such as loans or repayment schedules: it is shared, can go stale, and must be fetched and cached. Client state is owned by the browser, like an open modal or a form draft. TanStack Query manages server state with caching, deduplication and refetching.

Server state is a **cache of someone else's data**. Another teller can post a repayment at any moment, so your copy is out of date as soon as it arrives. Treating it like client state means hand-writing loading flags, error flags, refetch logic and cache invalidation in every component.

| | Server state | Client state |
|---|---|---|
| Owner | ASP.NET Core API / SQL Server | The browser tab |
| Freshness | Can be stale; needs refetching | Always current |
| Shared | Across users and tabs | Usually one user, one tab |
| Tool | TanStack Query, RTK Query | `useState`, Context, Zustand, Redux |

TanStack Query keys each cache entry by a **`queryKey`** and keeps it fresh for **`staleTime`** (default 0). Unused entries are removed after **`gcTime`** (default 5 minutes). Two components asking for the same key share one request.

```tsx
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

export function useLoan(id: number) {
  return useQuery({
    queryKey: ['loans', id],
    queryFn: ({ signal }) => api<LoanDto>(`/api/loans/${id}`, { signal }),
    staleTime: 30_000,
  });
}

export function usePostRepayment(loanId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { amountNpr: number }) =>
      api<void>(`/api/loans/${loanId}/repayments`, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['loans', loanId] }); // also matches ['loans', loanId, 'schedule']
    },
  });
}

function LoanHeader({ id }: { id: number }) {
  const { data, isPending, isError, error } = useLoan(id);
  if (isPending) return <Skeleton />;
  if (isError) return <ErrorBanner error={error} />;
  return <h1>{data.loanNumber}</h1>;
}
```

**What TanStack Query gives you**
- **Deduplication** and caching by key, so it also prevents race conditions (Q348).
- **Background refetch** on window focus, reconnect, or interval.
- **Cancellation**: `queryFn` receives an `AbortSignal`.
- **Retries** (3 by default for queries), pagination with `placeholderData: keepPreviousData`, infinite queries, optimistic updates.

**Pitfalls**
- Copying `data` into `useState` "to edit it"; derive or initialise a form from it instead.
- Keys that miss a parameter (`['loans']` for a filtered list), which shows the wrong data.
- Retrying 4xx errors such as 404 or 403; configure `retry` to skip them.

**Legacy note:** In v5, `cacheTime` was renamed `gcTime`, the loading status is `isPending` (v4 `isLoading`), and `useQuery` takes a single options object.


### 346. Calling an ASP.NET Core API
Wrap `fetch` in one typed client that sets the base URL and auth, checks `response.ok`, parses ProblemDetails bodies into an error object, and accepts an `AbortSignal`. Components then show loading, error and empty states, and abort the request when they unmount.

Do not scatter raw `fetch` calls across components. A single client is the React equivalent of a typed `HttpClient` registered with `IHttpClientFactory`: one place for headers, base URL, error mapping and logging. Remember that `fetch` **does not reject on 4xx or 5xx**; it only rejects on network failure or abort, so you must check `res.ok`.

```ts
export type ProblemDetails = {
  type?: string; title?: string; status?: number; detail?: string;
  traceId?: string; errors?: Record<string, string[]>;
};

export class ApiError extends Error {
  constructor(public status: number, public problem: ProblemDetails) {
    super(problem.title ?? `HTTP ${status}`);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${import.meta.env.VITE_API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
    credentials: 'include',
  });
  if (!res.ok) {
    const isProblem = res.headers.get('content-type')?.includes('application/problem+json');
    const problem: ProblemDetails = isProblem ? await res.json() : { title: res.statusText };
    throw new ApiError(res.status, problem);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
```

On the server, `AddProblemDetails()` plus the exception handler middleware returns `application/problem+json` for errors (Part 2, Q65). Accepting a `CancellationToken` lets an aborted browser request stop the SQL query too (Part 1, Q29).

```csharp
[HttpGet("{id:int}")]
public async Task<ActionResult<LoanDto>> Get(int id, CancellationToken ct)
{
    var loan = await _loans.FindAsync(id, ct); // ct is bound to HttpContext.RequestAborted
    return loan is null ? Problem(statusCode: 404, title: "Loan not found") : loan;
}
```

In a component, either use TanStack Query (Q345), which passes the **`signal`** for you, or write an effect that creates an **`AbortController`** and calls `abort()` in its cleanup. Abort errors (`AbortError`) are expected and must not be shown as failures.

**UI states**
- **Loading**: skeleton rows, not a page-wide spinner; keep old data visible while refetching.
- **Error**: show `problem.title`, plus `traceId` so support can find the log entry. A 401 triggers re-login; 403 shows "no access".
- **Empty**: a real message ("No overdue loans in this branch"), not a blank table.

**Pitfalls**
- Treating every non-2xx as "network error".
- Calling `res.json()` on a 204 or an HTML error page.
- Logging out on a 403; that is an authorization problem, not an expired session.

**Production considerations:** Configure CORS on the API or proxy `/api` through Vite in development. Add a timeout with `AbortSignal.timeout(15_000)` combined via `AbortSignal.any` where supported.


### 347. Forms and validation
Small forms can use controlled inputs with `useState`; larger ones usually use React Hook Form with a Zod schema for client-side checks. The server still validates, and its `ValidationProblemDetails` errors are mapped back onto the matching fields with `setError`.

Client validation is for **user experience**; server validation is for **correctness**. This is the same rule as MVC with jQuery unobtrusive validation (Part 2, Q55): the browser can be bypassed, so `[ApiController]` model validation stays the source of truth.

- **Controlled inputs** (Q330): simple, but every keystroke re-renders the form. Fine for a login form.
- **React Hook Form**: registers mostly uncontrolled inputs through refs, so typing does not re-render the whole form. Tracks dirty, touched and submitting state.
- **Schema validation**: Zod (or Yup, Valibot) via `zodResolver`. The schema also produces the TypeScript type, so the form type and rules cannot drift apart.
- **React 19+**: `<form action={fn}>` with `useActionState` and `useFormStatus` handles pending state and works well with server functions in frameworks such as Next.js.

```tsx
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

const schema = z.object({
  principalNpr: z.coerce.number().min(10_000, 'Minimum is NPR 10,000'),
  tenureMonths: z.coerce.number().int().min(1).max(360),
  collateralValueNpr: z.coerce.number().positive(),
});
type LoanForm = z.infer<typeof schema>;

export function LoanApplicationForm() {
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } =
    useForm<LoanForm>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: LoanForm) => {
    try {
      await api('/api/loans', { method: 'POST', body: JSON.stringify(values) });
    } catch (e) {
      if (e instanceof ApiError && e.status === 400 && e.problem.errors) {
        for (const [key, messages] of Object.entries(e.problem.errors)) {
          const field = (key.charAt(0).toLowerCase() + key.slice(1)) as keyof LoanForm;
          if (field in schema.shape) setError(field, { message: messages[0] });
          else setError('root.server', { message: messages[0] });
        }
      } else throw e;
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <label htmlFor="principal">Principal (NPR)</label>
      <input id="principal" inputMode="decimal" aria-invalid={!!errors.principalNpr}
        aria-describedby="principal-err" {...register('principalNpr')} />
      <p id="principal-err" role="alert">{errors.principalNpr?.message}</p>
      {errors.root?.server && <p role="alert">{errors.root.server.message}</p>}
      <button disabled={isSubmitting}>Submit</button>
    </form>
  );
}
```

`ValidationProblemDetails` returns an **`errors`** dictionary keyed by the C# property name, for example `PrincipalNpr`, so the client normalises the key to camelCase before calling **`setError`**. Errors with no matching field, such as `IValidatableObject` rules keyed with an empty string or JSON paths like `$.tenureMonths`, go to a form-level message.

**Pitfalls**
- Using `type="number"` for money; it allows `e` and loses formatting. Use text with `inputMode="decimal"` and parse.
- Floating-point maths for amounts; send strings or integer paisa if precision matters.
- Showing errors only by red borders; link messages with `aria-describedby` and `aria-invalid`.


### 348. Race conditions in data fetching
A race happens when an older request resolves after a newer one, for example typing loan IDs quickly, and overwrites the screen with stale data. Prevent it by ignoring or aborting the previous request in the effect cleanup, or let TanStack Query manage results by query key.

Responses do not arrive in the order you sent them. If the user switches from loan 101 to loan 102 and the request for 101 is slow, the 101 response arrives last and wins. The UI then shows loan 101's balance under loan 102's heading, which in a banking app is a real defect, not a cosmetic one.

The effect **cleanup** runs before the next effect and on unmount (Q335). Use it either to set an **`ignore` flag** so the stale result is dropped, or to call **`abort()`** on an `AbortController` so the browser cancels the request and ASP.NET Core sees `RequestAborted`.

```tsx
function LoanSummary({ loanId }: { loanId: number }) {
  const [loan, setLoan] = useState<LoanDto | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoan(null);
    setError(null);

    api<LoanDto>(`/api/loans/${loanId}`, { signal: controller.signal })
      .then(setLoan)
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e);
      });

    return () => controller.abort(); // cancels the request for the previous loanId
  }, [loanId]);

  if (error) return <ErrorBanner error={error} />;
  return loan ? <LoanCard loan={loan} /> : <Skeleton />;
}
```

**Options compared**
- **Ignore flag** (`let ignore = false; return () => { ignore = true; }`): simplest, works with any promise, but the request still runs to completion.
- **AbortController**: actually cancels the request and saves server work. Must swallow `AbortError`.
- **TanStack Query / RTK Query**: results are stored per key, and the component reads the key it currently asks for, so a late response for `['loans', 101]` cannot overwrite `['loans', 102]`. This is the recommended default (Q345).
- **Search boxes**: debounce input and combine with abort, or use `useDeferredValue` (Q353).

**Pitfalls**
- Async effect functions: `useEffect(async () => ...)` returns a promise, not a cleanup. Define an inner async function instead.
- Assuming StrictMode's double effect run in development is a bug. It deliberately mounts, cleans up and remounts to expose missing cleanup; correct cleanup makes it harmless.
- The same race exists in mutations: two quick "save" clicks can finish out of order. Disable the button or use concurrency tokens on the server (`rowversion`).

**Interview tip:** Mention that the official React docs recommend a framework or a data library for fetching rather than raw effects, precisely because of races, caching and waterfalls.


## 27. Performance

### 349. Unnecessary re-renders
A component re-renders when its own state changes, its parent re-renders, or a Context it reads changes. Re-renders become unnecessary when the output is unchanged; find them with the React DevTools Profiler, and fix them by moving state down, splitting context, or memoizing.

A re-render is not a DOM update. React calls the component function, diffs the result, and touches the DOM only if something changed (Q328). Most re-renders are cheap. They matter when a component is expensive or when one keystroke re-renders hundreds of rows. Measure before fixing.

**Common causes**
- **State too high**: a search box's text lives in the page component, so every keystroke re-renders the whole loan table.
- **New references every render**: `style={{...}}`, `onClick={() => ...}` or `options={[...]}` break `React.memo` on the child (Q350).
- **Broad Context**: one provider value object `{ user, theme, filters }` recreated on every render re-renders all consumers (Q340).
- **Derived state in effects**: `useEffect(() => setTotal(...))` causes an extra render; compute during render instead.
- **Unstable keys**: `key={Math.random()}` remounts rows instead of re-rendering them (Q329).

**How to find them**
- React DevTools **Profiler**: record an interaction, look at the flame chart, and enable "Record why each component rendered".
- "Highlight updates when components render" in DevTools settings to see what flashes.
- Chrome Performance panel for long tasks over 50 ms.

The cheapest fix is often structural. **Moving state down** into the component that uses it, or passing static content as **`children`**, means the expensive part is no longer a child of the state owner, so it does not re-render at all. Memoization comes after that.

```tsx
// Before: typing re-renders RepaymentScheduleTable (thousands of rows)
function LoanPage({ loanId }: { loanId: number }) {
  const [note, setNote] = useState('');
  return (
    <>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} />
      <RepaymentScheduleTable loanId={loanId} />
    </>
  );
}

// After: the state lives in its own component
function NoteEditor() {
  const [note, setNote] = useState('');
  return <textarea value={note} onChange={(e) => setNote(e.target.value)} />;
}
function LoanPage({ loanId }: { loanId: number }) {
  return (
    <>
      <NoteEditor />
      <RepaymentScheduleTable loanId={loanId} />
    </>
  );
}
```

**Other fixes:** split one Context into several, or memoize its value with `useMemo`; use selector-based stores (Q343); wrap expensive children in `React.memo` with stable props from `useCallback` and `useMemo` (Q337).

**Production considerations:** The **React Compiler** (stable 1.0 since late 2025, works with React 17+ via a runtime package, best with 19) memoizes components and values automatically at build time, which removes much manual `useMemo`/`useCallback` work. It still cannot fix state placed too high or broad context values.

**Pitfalls**
- Wrapping everything in `memo` and `useCallback` "just in case"; it adds cost and noise.
- Profiling a development build. Development React is much slower; confirm with a production build.


### 350. React.memo
`React.memo` wraps a component so React skips re-rendering it when its parent re-renders with props that are shallowly equal by `Object.is`. It does not help when props are new objects or functions each render, when the component's own state or Context changes, or when rendering is cheap.

`memo` is an **optimization hint**, not a guarantee. React may still re-render the component, and your code must work the same without it. It compares each prop with **`Object.is`**, which is a reference check for objects, arrays and functions. That is why `memo` usually needs **`useCallback`** and **`useMemo`** in the parent to keep props stable (Q337).

```tsx
type RowProps = { installment: Installment; onPay: (no: number) => void };

const InstallmentRow = memo(function InstallmentRow({ installment, onPay }: RowProps) {
  return (
    <tr>
      <td>{installment.no}</td>
      <td>{formatNpr(installment.amountNpr)}</td>
      <td><button onClick={() => onPay(installment.no)}>Pay</button></td>
    </tr>
  );
});

function ScheduleTable({ rows, loanId }: { rows: Installment[]; loanId: number }) {
  const [selected, setSelected] = useState<number | null>(null);
  // Stable across renders, so memoized rows skip when only `selected` changes
  const handlePay = useCallback((no: number) => setSelected(no), []);
  return (
    <table>
      <tbody>
        {rows.map((r) => <InstallmentRow key={r.no} installment={r} onPay={handlePay} />)}
      </tbody>
    </table>
  );
}
```

**When `memo` does not help**
- **New references each render**: `onPay={(n) => pay(n)}`, `style={{ color: 'red' }}`, or `columns={[...]}` fail the comparison every time.
- **`children` as JSX**: `<Card><Total /></Card>` creates a new element object on every render, so a memoized `Card` re-renders anyway.
- **Own state or Context**: `memo` only looks at props. A `useContext` value change or the component's own `setState` still re-renders it.
- **Data refetched as new objects**: a query that returns fresh objects every time breaks equality unless the library keeps structural sharing (TanStack Query does by default).
- **Cheap components**: the comparison itself costs something; for a label or icon it is pure overhead.

A custom comparison can be passed as the second argument: `memo(Component, (prev, next) => prev.installment.version === next.installment.version)`. Use it carefully. Returning `true` while a callback prop has changed leaves the component calling a **stale closure**.

| Tool | Memoizes | Use for |
|---|---|---|
| `React.memo` | A component's render output | Expensive child of a frequently rendering parent |
| `useMemo` | A computed value | Expensive calculation, stable object prop |
| `useCallback` | A function reference | Callback passed to a memoized child or effect dependency |

**Interview tip:** Mention the React Compiler (Q349). With it enabled, most manual `memo` calls become unnecessary, but understanding referential equality still explains why a component re-renders.

**Legacy note:** `React.memo` is the function-component equivalent of `PureComponent` or `shouldComponentUpdate` in class components. Note that `shouldComponentUpdate` returns `true` to render, while the `memo` comparer returns `true` to skip.


### 351. Large lists
Do not put thousands of rows in the DOM. Page or filter on the server first, then virtualize what remains with TanStack Virtual or react-window so only the visible rows plus a small overscan are rendered, and keep row components memoized with stable keys.

A loan portfolio or a 30-year repayment schedule can have thousands of rows. Rendering all of them costs JavaScript time on every update, layout time in the browser, and memory. The fix has layers, in this order.

1. **Do not fetch everything.** Use server-side **pagination**, filtering and sorting (Part 5, Q177; Part 7, Q253). Users rarely need 50,000 rows on one screen. Keyset paging suits infinite scroll; offset paging suits numbered pages.
2. **Virtualize** (windowing): render only the rows in the viewport, and use a spacer element to keep the scrollbar correct.
3. **Make each row cheap**: `React.memo` rows, stable callbacks, stable `key` from the ID (Q329, Q350), and no per-row data fetching.
4. **Keep typing responsive**: filter with `useDeferredValue` or `useTransition` so the input stays responsive while the list catches up (Q353).

With **virtualization**, a list of 10,000 items keeps perhaps 30 rows in the DOM. The library absolutely positions each visible item using an **`estimateSize`** and the scroll offset, and `overscan` renders a few extra rows so fast scrolling does not show blanks.

```tsx
import { useVirtualizer } from '@tanstack/react-virtual';

export function LoanList({ loans }: { loans: LoanSummaryDto[] }) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: loans.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 48,
    overscan: 8,
  });

  return (
    <div ref={parentRef} style={{ height: 600, overflow: 'auto' }} role="list" aria-label="Loans">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const loan = loans[item.index];
          return (
            <div key={loan.id} role="listitem"
              style={{ position: 'absolute', top: 0, left: 0, width: '100%',
                       height: item.size, transform: `translateY(${item.start}px)` }}>
              <LoanRow loan={loan} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
```

For infinite scrolling, combine it with `useInfiniteQuery` and fetch the next page when the last virtual item comes near the end.

**Trade-offs:**
- Browser **Ctrl+F** cannot find rows that are not rendered; offer a search box.
- Screen readers see only rendered rows; set `aria-rowcount` and `aria-rowindex` on table-like grids.
- Variable row heights need measurement (`measureElement`), which costs some accuracy and complexity.
- Printing and "export all" need a separate path, usually a server-generated Excel or PDF.

**Pitfalls**
- Virtualizing 200 rows; pagination or plain rendering is simpler and fine.
- Using the array index as key when the list can be sorted or filtered.
- A container with no fixed height, so the virtualizer thinks everything is visible.

**Production considerations:** For moderately long static pages, the CSS `content-visibility: auto` property lets the browser skip layout and paint for off-screen sections without any library. For heavy grids (sorting, grouping, column resize), a data-grid component such as AG Grid or TanStack Table plus TanStack Virtual is usually cheaper than building your own.


### 352. Code splitting and lazy loading
Code splitting breaks the bundle into chunks loaded on demand. `React.lazy(() => import('./X'))` turns a dynamic import into a component that loads its chunk on first render, while a `<Suspense fallback>` boundary shows a placeholder until the chunk arrives.

Without splitting, a user opening the loan list downloads the code for reports, admin screens and charting too. The bundler (Vite/Rollup, webpack) sees each **dynamic `import()`** and emits a separate chunk. `React.lazy` wraps that promise; while it is pending the component **suspends**, and the nearest **`Suspense` boundary** renders its fallback. The best split point is usually the **route**, because users expect a short wait when they navigate.

```tsx
import { lazy, Suspense, useState } from 'react';

// lazy() expects a module with a default export
const RepaymentSchedule = lazy(() => import('./features/loans/RepaymentSchedule'));
// Named export: map it to default
const CollateralReport = lazy(() =>
  import('./features/reports/CollateralReport').then(m => ({ default: m.CollateralReport })));

export function LoanDetails({ loanId }: { loanId: string }) {
  const [showSchedule, setShowSchedule] = useState(false);
  return (
    <>
      <button onClick={() => setShowSchedule(true)}
              onMouseEnter={() => import('./features/loans/RepaymentSchedule')}>
        View schedule
      </button>
      {showSchedule && (
        <Suspense fallback={<p>Loading schedule...</p>}>
          <RepaymentSchedule loanId={loanId} />
        </Suspense>
      )}
    </>
  );
}
```

- **Route-level splitting**: with React Router data routers (v6.4+) use the route `lazy` property so the code and the `loader` load in parallel, instead of a waterfall.
- **Preloading**: calling the same `import()` on hover or after first paint warms the chunk; the module cache makes the later `lazy` call instant.
- **Declare `lazy` at module scope.** Calling it inside a component creates a new component type every render and resets its state.
- **Suspense placement**: one boundary per region (page body, side panel) keeps the shell and navigation visible. Avoid a single boundary at the root that blanks the whole app.

**Pitfalls**
- Splitting tiny components adds requests and spinners for no gain. Split heavy, rarely used code: charts, PDF/Excel export, rich text editors, admin areas.
- After a deployment, old chunk file names disappear and an open tab gets a **chunk load error**. Wrap lazy regions in an error boundary (Q358) that offers a reload.
- `React.lazy` splits code, not data. Fetching inside the lazy component still starts only after the chunk loads.

**Interview tip:** Compare it to bundling in MVC: instead of one huge `BundleConfig` bundle on every page, each screen pulls only the scripts it needs. Mention measuring with a bundle visualizer (e.g. `rollup-plugin-visualizer` for Vite) before and after (Q354).

**Legacy note:** Before React 16.6 people used `react-loadable`. `React.lazy` with SSR streaming works from React 18 onward.


### 353. useTransition and useDeferredValue
Both are React 18+ concurrent features that mark some rendering as non-urgent, so typing and clicking stay responsive while an expensive re-render happens in the background. `useTransition` wraps a state update you control; `useDeferredValue` defers a value you receive, such as a prop or search text.

React normally renders an update synchronously to completion; a filter over 5,000 loans can block the main thread and make the input lag. A **transition** is an interruptible, low-priority render: if a new keystroke arrives, React drops the stale work and starts again. Urgent updates (the input value itself) are never put in a transition.

```tsx
import { memo, useDeferredValue, useState, useTransition } from 'react';

function LoanSearch({ loans }: { loans: Loan[] }) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);        // lags behind while busy
  const isStale = query !== deferredQuery;

  return (
    <>
      <input value={query} onChange={e => setQuery(e.target.value)} />  {/* urgent */}
      <div style={{ opacity: isStale ? 0.6 : 1 }}>
        <LoanTable loans={loans} filter={deferredQuery} />
      </div>
    </>
  );
}
const LoanTable = memo(function LoanTable({ loans, filter }: { loans: Loan[]; filter: string }) {
  const rows = loans.filter(l => l.borrowerName.toLowerCase().includes(filter.toLowerCase()));
  return <table>{/* rows */}</table>;
});

function StatusTabs() {
  const [tab, setTab] = useState<'active' | 'overdue' | 'closed'>('active');
  const [isPending, startTransition] = useTransition();
  return (
    <>
      <button onClick={() => startTransition(() => setTab('overdue'))}>Overdue</button>
      {isPending && <Spinner />}
      <TabPanel tab={tab} />
    </>
  );
}
```

| | `useTransition` | `useDeferredValue` |
|---|---|---|
| Wraps | The state update (`startTransition`) | A value |
| Use when | You own the setter | Value comes from props or another hook |
| Pending signal | `isPending` | Compare `value !== deferred` |

`useDeferredValue` only helps when the slow child is wrapped in **`memo`** (Q350); otherwise the child re-renders with the urgent update anyway. With Suspense, a transition also keeps the **old UI visible** instead of falling back to a spinner when the new screen suspends.

**Pitfalls**
- It is not **debouncing**: there is no fixed delay and the network is not called less often. If each keystroke hits `/api/loans?search=`, you still need debouncing or query cancellation (Q348).
- Do not wrap a controlled input's own `setState` in `startTransition`; the input will feel broken.
- It does not make slow code faster. If one render takes 2 seconds, fix the work (virtualization, Q351).

**React 19 note:** `startTransition` accepts async functions (Actions), with `isPending` covering the whole request; `useDeferredValue(value, initialValue)` gained an optional initial value.


### 354. Measuring and improving page performance
Measure first, then fix the biggest cause. Use field Core Web Vitals (LCP, INP, CLS) to find which pages are slow for real users, the React DevTools Profiler to find which components render too often or too slowly, and the browser Performance and Network panels for bundles, requests and long tasks.

**Core Web Vitals** are Google's user-centric metrics, judged at the 75th percentile:

| Metric | Measures | Good |
|---|---|---|
| **LCP** (Largest Contentful Paint) | Loading: when the main content appears | 2.5 s or less |
| **INP** (Interaction to Next Paint) | Responsiveness of every interaction; replaced FID in March 2024 | 200 ms or less |
| **CLS** (Cumulative Layout Shift) | Visual stability | 0.1 or less |

Lighthouse gives **lab data** on your machine; real-user (**field data**) comes from CrUX or your own RUM. Report it with the `web-vitals` package:

```ts
import { onLCP, onINP, onCLS, type Metric } from 'web-vitals';

function send(metric: Metric) {
  navigator.sendBeacon('/api/telemetry/web-vitals',
    JSON.stringify({ name: metric.name, value: metric.value, page: location.pathname }));
}
onLCP(send); onINP(send); onCLS(send);
```

The **React Profiler** (DevTools tab) records commits and shows a flame graph, ranked render times and, with "Record why each component rendered" enabled, the changed props, state or hooks. For production timing use the `<Profiler id onRender>` component, which reports `actualDuration` against `baseDuration`; it needs the profiling build.

A systematic investigation of a slow loan dashboard:
- **Network first**: waterfalls of dependent requests, oversized JSON (return a paged DTO, not every column), missing compression or caching. Often the API is the problem (Part 7, Q229).
- **Bundle**: large initial JS delays LCP and hydration. Split routes and heavy libraries (Q352), drop duplicated dependencies.
- **Rendering**: Context values re-created every render (Q340), unstable props defeating `memo` (Q349, Q350), unvirtualized 2,000-row tables (Q351).
- **Interactions** (poor INP): long tasks over 50 ms in the Performance panel; defer non-urgent rendering with transitions (Q353).
- **CLS**: reserve space for images, charts and skeletons; do not inject banners above content.

**Pitfalls**
- Profiling a development build. Dev mode and StrictMode's double rendering are much slower; confirm in a production build.
- Adding `useMemo` everywhere without a measurement. It adds cost and noise when the bottleneck is network.

**Production considerations:** Set a **performance budget** (e.g. initial JS under 200 KB gzipped) checked in CI, and alert on p75 INP regressions per route. React 19.2 also adds React tracks to the Chrome Performance panel, and the React Compiler can remove most manual memoization.

**Interview tip:** Give the order: measure in the field, reproduce, profile, fix the top cause, re-measure. It is the same discipline as LCP work on an MVC page (Part 7, Q255).


## 28. Architecture, routing, and modern React

### 355. Structuring a large application
Structure a large React app by feature, not by file type: each feature folder (loans, collateral, repayments) owns its components, hooks, API calls and types behind a small public entry point, while shared UI, the API client and app setup live in separate layers with enforced dependency rules.

A `components/`, `hooks/`, `services/` layout works for ten screens but fails at a hundred: one change touches five folders, and nobody knows who owns what. A **feature-based structure** keeps code that changes together in one place, much like **Areas** in MVC (Part 2, Q58) or modules in a **modular monolith** (Part 4, Q156).

```text
src/
  app/            providers, router, query client, error boundary, layout
  features/
    loans/
      api/        loansApi.ts, useLoans.ts (TanStack Query hooks)
      components/ LoanTable.tsx, LoanStatusBadge.tsx
      routes/     LoanListPage.tsx, LoanDetailsPage.tsx
      types.ts
      index.ts    public API of the feature
    collateral/
    repayments/
  shared/
    ui/           Button, Modal, MoneyInput (no business logic)
    lib/          httpClient.ts, formatNpr.ts, dates.ts
    auth/
```

```ts
// features/loans/index.ts - other features import only from here
export { LoanListPage } from './routes/LoanListPage';
export { useLoan } from './api/useLoans';
export type { LoanSummary } from './types';
```

Dependency direction matters as much as folders. `app` may import `features`; features import `shared`; `shared` never imports a feature, and one feature should not reach into another's internals. Enforce this with **ESLint import rules** (`eslint-plugin-boundaries` or `import/no-restricted-paths`), the same idea as the **dependency rule** in Clean Architecture (Part 4, Q154).

- **Separate concerns inside a feature**: data access in hooks (Q341, Q345), presentation in components, pure logic such as EMI calculation in plain TypeScript functions that are easy to test.
- **One API client** in `shared/lib` handles base URL, auth headers, `ProblemDetails` errors and cancellation (Q346). Generate request and response types from the ASP.NET Core OpenAPI document.
- **State placement**: server data in TanStack Query, a small amount of global client state in Redux Toolkit or Zustand, the rest local (Q343).
- **Colocate** tests, styles and stories next to the component.
- **Path aliases** (`@/features/loans`) via `tsconfig` paths and Vite `resolve.alias` avoid `../../../`.

**Trade-offs:** Deep folder rules feel heavy for a small app; start flat and split when a feature grows. Large **barrel files** that re-export everything can hurt tree-shaking and cause circular imports, so keep `index.ts` small.

**Senior answer:** For several teams, use a monorepo (Nx or Turborepo, pnpm workspaces) with shared packages for the design system and API client, and give each team ownership of feature folders through CODEOWNERS (Part 4, Q164). Micro-frontends are a last resort for independent deployment, not a default.


### 356. React Router and protected routes
React Router uses the History API (`pushState`, `popstate`) to change the URL and render the matching route tree without a page reload. A protected route is a layout route or loader that checks auth and redirects to login; the API must still enforce authorization.

In MVC every URL goes to the server and a controller action returns a view. In an SPA the server returns `index.html` once; after that, `<Link>` clicks are intercepted, the URL changes, and the router matches **nested routes** and renders them through **`<Outlet />`**, like a layout with `@RenderBody()`. The **data router** (`createBrowserRouter` + `RouterProvider`, v6.4+) adds `loader` and `action` functions so data loads in parallel with code before rendering. In v7, import everything from `react-router`; `react-router-dom` is only a re-export.

```tsx
import { createBrowserRouter, RouterProvider, Navigate, Outlet, useLocation } from 'react-router';

function RequireAuth({ permission }: { permission?: string }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <PageSpinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (permission && !user.permissions.includes(permission)) return <Navigate to="/forbidden" replace />;
  return <Outlet />;
}

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAuth />,               // pathless layout route guards all children
    children: [
      { path: '/loans', element: <LoanListPage /> },
      { path: '/loans/:loanId', lazy: () => import('./features/loans/routes/LoanDetailsRoute') },
      {
        element: <RequireAuth permission="loan.approve" />,
        children: [{ path: '/approvals', element: <ApprovalQueue /> }],
      },
    ],
  },
]);

export const App = () => <RouterProvider router={router} />;
```

After login, read `location.state.from` and `navigate(from, { replace: true })` to send the user back. With data routers you can instead guard in a loader and `throw redirect('/login')`, which stops the loader from fetching data before the check. Hide menu items the user cannot use as well, but do not rely on that.

**Pitfalls**
- Client-side guards are **UX only**. Anyone can call `/api/loans/42` directly, so every endpoint needs `[Authorize]` and policy checks (Part 2, Q80); see Q362.
- Deep links return 404 unless the server falls back to `index.html` for non-API routes (`app.MapFallbackToFile("index.html")` in ASP.NET Core).
- Forgetting `replace` on the redirect lets the Back button bounce the user to the login page.
- Redirecting before the auth state is known (first token refresh) logs users out on every page refresh; render a loading state.

```csharp
app.MapControllers();                    // /api/... handled by ASP.NET Core
app.MapFallbackToFile("index.html");     // everything else goes to the SPA
```

**Interview tip:** Mention that route params are strings (`useParams` returns `string | undefined`), so validate and convert `loanId` before calling the API.


### 357. TypeScript with React
Type props, state, events and API data explicitly and let inference do the rest. Use discriminated unions for states, generics for reusable components and hooks, `ComponentProps` to extend native elements, and runtime validation at the API boundary.

- **Props**: a `type` or `interface` per component; `children: React.ReactNode`. Typing the function directly is preferred over `React.FC`; since React 18 types, `FC` no longer adds `children` implicitly, so the main old reason is gone.
- **State**: inference works for primitives; annotate when the initial value is empty: `useState<Loan | null>(null)`.
- **Refs**: `useRef<HTMLInputElement>(null)` for DOM refs. React 19 types require an argument to `useRef`, and `ref` is a normal prop for function components, so `forwardRef` is no longer needed.
- **Events**: `React.ChangeEvent<HTMLInputElement>`, `React.FormEvent<HTMLFormElement>`; inline handlers infer them.
- **Extending HTML elements**: `ComponentProps<'button'>` keeps `disabled`, `aria-*` and `onClick` without retyping them.

```tsx
type LoanStatus = 'Pending' | 'Active' | 'Overdue' | 'Closed';

interface MoneyProps extends Omit<React.ComponentProps<'span'>, 'children'> {
  amount: number;
  currency?: 'NPR' | 'USD';
}
export function Money({ amount, currency = 'NPR', ...rest }: MoneyProps) {
  return <span {...rest}>{new Intl.NumberFormat('en-NP', { style: 'currency', currency }).format(amount)}</span>;
}

// Generic component: the row type flows into render callbacks
interface DataTableProps<T> {
  rows: T[];
  getKey: (row: T) => string;
  columns: { header: string; cell: (row: T) => React.ReactNode }[];
}
export function DataTable<T>({ rows, getKey, columns }: DataTableProps<T>) {
  return (
    <table>
      <tbody>
        {rows.map(r => <tr key={getKey(r)}>{columns.map(c => <td key={c.header}>{c.cell(r)}</td>)}</tr>)}
      </tbody>
    </table>
  );
}

// Discriminated union: impossible states cannot be represented
type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'success'; data: T };
```

A **discriminated union** on `status` lets the compiler narrow `data` only in the success branch, so `data` cannot be read while loading. A custom hook that returns a tuple should use **`as const`** so callers get `[Loan[], boolean]` instead of an array of the union type.

**API types:** Generate TypeScript types from the ASP.NET Core **OpenAPI** document (`openapi-typescript`, NSwag or Orval) so a renamed C# DTO property breaks the build, not production. Types do not validate responses; for untrusted or critical data parse with **Zod** and use `z.infer` to get the type from the schema.

**Pitfalls**
- `any` and non-null assertions (`loan!.amount`) silence the compiler exactly where bugs live. Enable `strict` and `noUncheckedIndexedAccess`.
- C# `decimal` becomes a JSON number (a `double` in JS). For money, agree on rounding, or send amounts in paisa as integers or as strings.
- `as Loan` on `await res.json()` is a cast, not a check.

**Interview tip:** Mention `satisfies` (TS 4.9+) for config objects: it checks the shape while keeping the narrow literal types.


### 358. Error boundaries
An error boundary is a component that catches errors thrown while rendering, in lifecycle methods and in constructors of its child tree, and shows a fallback UI instead of unmounting the whole app. It does not catch errors in event handlers, async code, server rendering, or in the boundary itself.

Since React 16, an uncaught render error **unmounts the entire root**, so a bug in one widget leaves a blank page. Boundaries contain the damage, like a try/catch around a region of the tree, or an exception filter for one area (Part 2, Q53, Q65). They must be **class components**: there is still no hook equivalent, because they use `static getDerivedStateFromError` (render the fallback) and `componentDidCatch` (log the error).

```tsx
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props { fallback: (reset: () => void) => ReactNode; children: ReactNode }
interface State { hasError: boolean }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };
  static getDerivedStateFromError(): State { return { hasError: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    logToServer({ message: error.message, stack: info.componentStack });
  }
  reset = () => this.setState({ hasError: false });
  render() { return this.state.hasError ? this.props.fallback(this.reset) : this.props.children; }
}

// Usage: one boundary per independent region
<ErrorBoundary fallback={reset => <p>Repayment schedule failed to load. <button onClick={reset}>Retry</button></p>}>
  <RepaymentSchedule loanId={loanId} />
</ErrorBoundary>
```

In practice most teams use the `react-error-boundary` package, which adds `resetKeys`, `onReset` and the `useErrorBoundary` hook.

What boundaries do **not** catch, and what to do instead:

| Not caught | Why | Handle with |
|---|---|---|
| Event handlers | They run outside rendering | `try/catch` in the handler, show a toast or form error |
| Async code (`setTimeout`, promises, `fetch`) | Thrown after render returned | Catch, store in state, or rethrow during render |
| Server-side rendering | Different code path | Framework error pages (`error.tsx` in Next.js) |
| Errors in the boundary itself | It cannot catch its own failure | A parent boundary |

To push an async error into a boundary, call `showBoundary(error)` from `useErrorBoundary`, or `setState(() => { throw error; })`. Libraries already do this: TanStack Query's `throwOnError` and Suspense queries throw during render, and the React 19 **`use`** hook throws a rejected promise into the nearest boundary. React Router data routers have their own `errorElement` for loader and render errors.

**Production considerations**
- Place boundaries at the app root, at each route, and around risky widgets (charts, third-party components), so one failed panel keeps the rest of the loan page usable.
- React 19 adds the root options `onCaughtError` and `onUncaughtError` to `createRoot` (alongside `onRecoverableError`, available since React 18) for central logging.
- In development, React still shows the error overlay even when a boundary catches it; check the fallback in a production build.

**Pitfalls:** A fallback without a reset leaves the region stuck until reload. Reset when the input changes (`resetKeys={[loanId]}`), and treat 401 responses as auth flow, not as a boundary error.


### 359. CSR, SSR, SSG and Next.js
The difference is when and where HTML is produced. CSR builds the page in the browser from JavaScript after load; SSR renders HTML on the server for each request and then hydrates it; SSG renders HTML once at build time and serves it from a CDN. Use Next.js when you need SSR, SSG, SEO or React Server Components.

| | CSR (Vite SPA) | SSR | SSG |
|---|---|---|---|
| HTML generated | In the browser | Per request, on the server | At build time |
| First contentful paint | Slow: empty shell until JS runs | Fast | Fastest (CDN) |
| SEO / link previews | Weak | Good | Good |
| Data freshness | Live | Live per request | Stale until rebuild or revalidation |
| Hosting | Static files, e.g. from ASP.NET Core `wwwroot` | Node server or edge runtime | Static host or CDN |
| Server cost | Lowest | Highest | Low |

With SSR and SSG the browser first shows server HTML, then React runs the same components and attaches event handlers: **hydration**. Until it finishes, buttons look ready but do not respond, so SSR improves **LCP** but can hurt **INP** if the JS bundle is large. If server and client output differ (dates, `Math.random`, `window` checks), React reports a **hydration mismatch**. React 18+ supports streaming SSR with Suspense, so slow sections arrive later without blocking the shell.

**Next.js** (App Router) lets you mix strategies per route: static by default when possible, dynamic when you read cookies or headers, and **ISR** (incremental static regeneration) with `revalidate` to rebuild static pages periodically.

```tsx
// app/rates/page.tsx - public interest-rate page, regenerated at most every hour
export const revalidate = 3600;

export default async function RatesPage() {
  const res = await fetch(`${process.env.API_URL}/api/rates`);
  const rates: { product: string; annualRate: number }[] = await res.json();
  return (
    <ul>
      {rates.map(r => <li key={r.product}>{r.product}: {r.annualRate}%</li>)}
    </ul>
  );
}
```

When to choose what for a lending business:
- **Internal loan-management or ERP screens behind login**: a CSR SPA (Vite) is usually right. SEO is irrelevant, users stay for hours, and ASP.NET Core serves the static files and the API from one origin.
- **Public site, product pages, EMI calculator for marketing**: SSG/ISR with Next.js for SEO and fast first load.
- **Personalised pages that must load fast** (customer portal dashboard): SSR, or Server Components (Q360).

**Trade-offs:** Next.js adds a Node runtime to deploy, monitor and secure next to ASP.NET Core, plus its own caching rules (fetch caching defaults changed in Next.js 15). Razor Pages and MVC already give server rendering; React SSR is worth it only when you need React interactivity and server-rendered HTML together.

**Legacy note:** Create React App is deprecated; start new SPAs with Vite. Pages Router APIs (`getServerSideProps`, `getStaticProps`) still exist, but new Next.js work uses the App Router.

**Interview tip:** Say that SSR is not automatically faster: it moves work to the server and adds hydration cost. Choose per page based on SEO, freshness and interactivity.


### 360. React Server Components
React Server Components (stable in React 19, used via frameworks like Next.js) run only on the server or at build time, can be `async`, and ship none of their code to the client. SSR instead renders every component to HTML and then hydrates all of it in the browser.

With classic SSR every component is still a client component: its code ships to the browser and runs again during hydration. A **Server Component** never hydrates and has no state or effects, so a large markdown parser or date library used only to render a loan statement costs zero client JavaScript. Interactive parts opt in with the **`'use client'`** directive, which marks a boundary: that file and everything it imports become client components.

```tsx
// app/loans/[id]/page.tsx - Server Component (default in the App Router)
import { getLoan } from '@/server/loans';          // runs on the server only
import { PrepaymentForm } from './PrepaymentForm';

export default async function LoanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loan = await getLoan(id);                  // direct call: no client fetch, no API key exposed
  return (
    <section>
      <h1>Loan {loan.number}</h1>
      <p>Outstanding: NPR {loan.outstanding.toLocaleString('en-NP')}</p>
      <PrepaymentForm loanId={loan.id} maxAmount={loan.outstanding} />
    </section>
  );
}
```

```tsx
// PrepaymentForm.tsx
'use client';
import { useState } from 'react';
export function PrepaymentForm({ loanId, maxAmount }: { loanId: string; maxAmount: number }) {
  const [amount, setAmount] = useState(0);
  return <input type="number" max={maxAmount} value={amount} onChange={e => setAmount(+e.target.value)} />;
}
```

| | SSR | Server Components |
|---|---|---|
| Output | HTML for the first request | RSC payload (serialized tree), usable on navigation too |
| Component code on client | Yes, all of it | Only client components |
| Hydration | Whole tree | Only client components |
| Data access | Via loaders or client fetch | Directly with `await` in the component |
| Re-runs | Only on full request | Server can re-render a subtree on navigation or refresh |

They are complementary: Next.js uses RSC to build the tree and SSR to turn that tree, including client components, into first-load HTML. RSC can work without SSR.

- **Props across the boundary** must be **serializable**: no ordinary functions (Server Functions are the exception), class instances or symbols. Plain objects, arrays, `Date`, `Map` and promises are fine.
- **Server Functions** (`'use server'`, React 19+) let a client form call server code; validate and authorize them like public endpoints.
- A server component can render a client component, and pass server components to it as `children`, but a client module cannot import a server component.

**Pitfalls**
- `'use client'` does not mean "render only in the browser"; client components are still SSR'd. `'use server'` marks Server Functions, not Server Components.
- Importing secrets or DB code into a client file leaks it to the bundle; use the `server-only` package to fail the build.
- Requires a framework and bundler integration. A Vite SPA served by ASP.NET Core cannot use RSC directly.

**Interview tip:** RSC is close to a Razor view that renders data on the server, with React client components as interactive islands; the difference is one component model and client navigation without full page reloads.


### 361. React 18 and React 19
React 18 added concurrent rendering through `createRoot`, automatic batching, transitions and streaming SSR. React 19 added Actions (`useActionState`, `useFormStatus`, `useOptimistic`), the `use` API, `ref` as a prop and stable Server Components, and removed long-deprecated legacy APIs.

| Area | React 18 (2022) | React 19 (Dec 2024) |
|---|---|---|
| Root / rendering | `createRoot`, concurrent features opt-in via transitions | Legacy `ReactDOM.render` and `hydrate` removed |
| Updates | Automatic batching everywhere (timeouts, promises) | Actions: async functions in transitions handle pending/error state |
| New hooks | `useTransition`, `useDeferredValue`, `useId`, `useSyncExternalStore`, `useInsertionEffect` | `useActionState`, `useFormStatus` (react-dom), `useOptimistic`, `use` |
| Server | Streaming SSR with `renderToPipeableStream`, Suspense on the server | Server Components and Server Actions stable for frameworks (Q360) |
| DX | StrictMode mounts, unmounts and remounts effects in development | `ref` as a normal prop, ref cleanup functions, `<Context>` as provider, `<title>`/`<meta>` hoisting, better hydration error diffs |

The headline of React 18 is **concurrent rendering**: React can prepare a render in the background and interrupt it for urgent input. Nothing changes until you use a **transition** (Q353). React 19 builds on it: an async function passed to `startTransition` or a form `action` is an **Action**, and React tracks its pending state for you.

```tsx
// React 19+: no manual isSubmitting/error useState pair
async function approve(_prev: string | null, form: FormData) {
  const res = await fetch(`/api/loans/${form.get("loanId")}/approve`, { method: "POST" });
  return res.ok ? null : "Approval failed. Try again.";
}

function ApproveLoanForm({ loanId }: { loanId: string }) {
  const [error, formAction, isPending] = useActionState(approve, null);
  return (
    <form action={formAction}>
      <input type="hidden" name="loanId" value={loanId} />
      <button disabled={isPending}>{isPending ? "Approving..." : "Approve"}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
```

**Breaking changes in 19 worth naming:** `propTypes` and `defaultProps` on function components are ignored (use default parameters), string refs and legacy context are gone, `act` moves to `react`, and in TypeScript `useRef` now requires an argument. `forwardRef` still works but is no longer needed.

**Later 19.x:** React 19.2 added `<Activity>` (hide UI while keeping its state) and `useEffectEvent`. The **React Compiler** (automatic memoization) ships separately from React itself.

**Pitfalls**
- Thinking React 18 makes every update concurrent. Only transitions and deferred values are interruptible.
- Being surprised by double effects in development. That is StrictMode testing your cleanup (Q335), not a production bug.
- Using `use` like `await` on a promise created during render. The promise must be cached (by a framework or library), or it is recreated every render.

**Interview tip:** Say which version your project uses and one feature you actually adopted, for example `useId` for label ids or `useActionState` for a form.


## 29. Security, testing, and integration with ASP.NET Core

### 362. Securing a SPA with an ASP.NET Core API
The safest design is a Backend-for-Frontend: ASP.NET Core runs the OpenID Connect login, keeps tokens server-side and gives the browser only an `HttpOnly`, `Secure`, `SameSite` session cookie. If the SPA must hold tokens, use authorization code flow with PKCE and keep them in memory, never `localStorage`.

The browser is a hostile place for secrets. Any token readable by JavaScript can be stolen by one XSS bug (Q363). In the **BFF pattern** the SPA and the BFF share an origin. The BFF signs the user in with **OIDC + PKCE**, stores access and refresh tokens server-side, and forwards API calls with the token attached (for example with YARP). This is the approach recommended by the IETF "OAuth 2.0 for Browser-Based Apps" guidance.

| Option | Token location | Main risk | Use when |
|---|---|---|---|
| BFF + cookie | Server | CSRF (mitigated by SameSite + header check) | Banking, internal LOB apps |
| SPA + PKCE (MSAL, oidc-client-ts) | JS memory | XSS can use the token | No server you control, third-party APIs |
| Token in `localStorage` | Disk, readable by any script | XSS steals a long-lived token | Avoid |

```csharp
builder.Services.AddAuthentication(o => {
        o.DefaultScheme = CookieAuthenticationDefaults.AuthenticationScheme;
        o.DefaultChallengeScheme = OpenIdConnectDefaults.AuthenticationScheme;
    })
    .AddCookie(o => {
        o.Cookie.HttpOnly = true;
        o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
        o.Cookie.SameSite = SameSiteMode.Strict;
        // APIs must return 401, not a 302 to the login page
        o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = 401; return Task.CompletedTask; };
    })
    .AddOpenIdConnect(o => {
        o.Authority = builder.Configuration["Oidc:Authority"];
        o.ClientId = "loan-portal";
        o.ResponseType = "code";      // PKCE is on by default
        o.SaveTokens = true;          // tokens stay in the server-side ticket
    });
```

```ts
// Client: same-origin call, cookie sent automatically, custom header blocks cross-site forms
await fetch("/api/loans/42/approve", {
  method: "POST",
  credentials: "include",
  headers: { "X-CSRF": "1" },
});
```

- **CSRF**: cookies are sent automatically, so require a custom header or an antiforgery token on state-changing requests (Part 8, Q278). A cross-site form cannot set custom headers without a CORS preflight.
- **Authorization lives on the server.** Protected routes in React (Q356) are UX only; every endpoint needs `[Authorize]` and policy checks, including ownership of `/api/loans/{id}`.
- **Session expiry**: on 401, redirect to `/bff/login` (or your login endpoint) and keep the return URL.
- **Refresh tokens** rotate server-side in the BFF (Part 8, Q283).

**Production considerations:** add a strict Content Security Policy, short access-token lifetimes and server-side session revocation. Duende BFF and Microsoft.Identity.Web package most of this.

**Senior answer:** "For a loan system I use a BFF with an HttpOnly cookie, CSRF header checks and server-side authorization. Tokens never reach JavaScript."


### 363. XSS in React
JSX escapes every value rendered as text or as an attribute, so `{loan.remarks}` cannot inject markup. You are still vulnerable through `dangerouslySetInnerHTML`, user-controlled URLs such as `javascript:`, direct DOM writes via refs, unsafe third-party libraries and server-rendered state.

React builds DOM nodes with `textContent` and `setAttribute`, not string concatenation, so `<script>` in a customer name renders as text. That **auto-escaping** is the same protection Razor's `@Model.Name` gives you. The holes are the places where you opt out of it or where the browser treats data as code, such as **`dangerouslySetInnerHTML`** and URL attributes.

```tsx
import DOMPurify from "dompurify";

// 1. Rich text from a CMS or loan officer notes: sanitise first
function OfficerNote({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />;
}

// 2. User-supplied links: allow only http/https
function safeUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw, window.location.origin);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}
<a href={safeUrl(customer.website)}>Website</a>;
```

**Where React does not protect you**
- **`dangerouslySetInnerHTML`**: the name is the warning. Sanitize with DOMPurify, or render Markdown with a library that does not allow raw HTML.
- **`javascript:` URLs** in `href`, `src` or `formAction`. React warns, and React 19 blocks them, but validate the scheme anyway because older versions and other attributes are not covered.
- **Refs and jQuery**: `ref.current.innerHTML = value` or `$(el).html(value)` bypass React completely.
- **SSR state**: embedding `JSON.stringify(state)` in a `<script>` tag lets `</script>` in data break out. Use a serializer that escapes `<`.
- **Spreading props from data**: `<div {...userObject} />` can set `dangerouslySetInnerHTML` or event handlers.
- **`eval`, `new Function`, dynamic `import()` of user input**, and vulnerable npm packages.

**Defence in depth:** a **Content Security Policy** without `unsafe-inline` scripts stops most injected scripts even when a bug slips through. Add **Trusted Types** where the browser supports them. Keep tokens out of JavaScript (Q362) so a successful XSS cannot steal a long-lived credential. Encode on output on the server too: ASP.NET Core APIs return JSON, but emails and PDFs built from the same data need their own encoding (Part 8, Q277).

**Pitfalls**
- Sanitizing on input only. Sanitize at the point of rendering HTML, because data arrives from many paths.
- Trusting "internal" data. Loan remarks typed by staff are still user input.

**Interview tip:** Name the two classic holes (`dangerouslySetInnerHTML` and `javascript:` URLs), then CSP. That shows you know React's guarantee and its limits.


### 364. CORS and environment configuration
Avoid CORS where you can: use the Vite dev-server proxy locally and serve the SPA from the same origin as the API in production. When origins must differ, configure an explicit ASP.NET Core CORS policy, and keep environment values in `VITE_*` build variables or a runtime config file.

**CORS** is a browser rule, not server security. The browser blocks a script from reading a cross-origin response unless the server returns matching `Access-Control-Allow-*` headers. Non-simple requests (JSON body, `Authorization` header, PUT/DELETE) send an **OPTIONS preflight** first. Postman and curl ignore CORS, so it never replaces authentication.

```ts
// vite.config.ts: same-origin in development, no CORS needed
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { "/api": { target: "https://localhost:7043", changeOrigin: true, secure: false } },
  },
});
```

```csharp
builder.Services.AddCors(o => o.AddPolicy("LoanPortal", p => p
    .WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>()!)
    .WithMethods("GET", "POST", "PUT", "DELETE")
    .WithHeaders("Content-Type", "Authorization", "X-CSRF")
    .AllowCredentials()));          // cannot be combined with AllowAnyOrigin

app.UseRouting();
app.UseCors("LoanPortal");          // before authentication/authorization
app.UseAuthentication();
app.UseAuthorization();
```

**Environment configuration in Vite**
- Files: `.env`, `.env.development`, `.env.production`, `.env.local` (git-ignored). Only variables prefixed `VITE_` reach client code, read as `import.meta.env.VITE_API_BASE_URL`.
- Type them in `vite-env.d.ts` with an `ImportMetaEnv` interface so typos fail the build.
- Values are **baked in at build time**. That breaks "build once, deploy to UAT and production". For that, serve `/config.json` from ASP.NET Core (from `appsettings.{Environment}.json`) and load it before rendering.
- **Never put secrets** in `VITE_*` variables. Everything in the bundle is public (Part 8, Q281).

```ts
type RuntimeConfig = { apiBaseUrl: string; oidcAuthority: string };
export async function loadConfig(): Promise<RuntimeConfig> {
  const res = await fetch("/config.json", { cache: "no-store" });
  if (!res.ok) throw new Error("Configuration could not be loaded");
  return res.json();
}
```

**Pitfalls**
- `AllowAnyOrigin()` with credentials: ASP.NET Core rejects the combination, and reflecting any origin with credentials is a real vulnerability.
- `UseCors` after `UseAuthorization`, or missing on endpoints with `[Authorize]`: the preflight fails with a confusing 401/405.
- Trailing slashes or wrong scheme in `WithOrigins`: `https://portal.bank.com/` never matches.
- Debugging the error in the console only. Check the preflight response headers in the Network tab.

**Production considerations:** same-origin hosting (Q366) removes CORS and makes cookie auth simple. See Part 8, Q294 for environment-specific configuration on the server side.


### 365. Testing React components
Test components the way users use them: render with React Testing Library, find elements by role and label, interact with `user-event`, and assert on visible output. Run tests with Vitest or Jest in jsdom, mock the network with MSW, and keep a few Playwright end-to-end tests.

The guiding rule of **React Testing Library** is "the more your tests resemble the way your software is used, the more confidence they give you". So you query with **`getByRole`** and `getByLabelText`, not CSS classes or component state. A refactor that keeps behaviour the same should not break tests. **MSW** (Mock Service Worker) intercepts `fetch` at the network level, so the real API client, TanStack Query cache and error handling all run.

| Layer | Tool | Example |
|---|---|---|
| Pure logic | Vitest | EMI calculation, date helpers |
| Hooks | `renderHook` | `useLoanFilters` URL parsing |
| Components | RTL + user-event + MSW | Loan list shows overdue badge |
| End-to-end | Playwright | Login, approve loan, check audit log |

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

const server = setupServer(
  http.get("/api/loans", () =>
    HttpResponse.json({ items: [{ id: "L-1", customer: "Sita Sharma", outstanding: 250000 }], total: 1 })),
);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

test("shows loans and handles a server error", async () => {
  renderWithProviders(<LoanList />);          // wraps QueryClientProvider with retry: false
  expect(await screen.findByRole("cell", { name: "Sita Sharma" })).toBeInTheDocument();

  server.use(http.get("/api/loans", () => HttpResponse.json({ title: "Boom" }, { status: 500 })));
  await userEvent.click(screen.getByRole("button", { name: /refresh/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/could not load/i);
});
```

- Use **`findBy*`** for async UI and **`queryBy*`** to assert absence.
- Create a **fresh `QueryClient` per test** with `retry: false`, or error tests time out and cache leaks between tests.
- Set up `@testing-library/jest-dom` matchers and `environment: "jsdom"` in `vitest.config.ts`. Vitest shares Vite's config, so it is the natural choice for Vite projects.

**Pitfalls**
- Testing implementation details: calling component methods, asserting on state, shallow rendering. Enzyme is dead and does not support React 18.
- Mocking `fetch` or the API module per test. It skips serialization, status handling and the client itself.
- `act(...)` warnings ignored. They usually mean an unawaited async update; await `findBy` or `waitFor`.
- Snapshot tests of whole pages. They break on every change and get blindly updated.

**Interview tip:** Mirror your .NET habits: RTL tests are like integration tests with `WebApplicationFactory` (Part 8, Q272), MSW plays the role of a fake HTTP handler, and Playwright covers the few critical journeys.


### 366. Building and deploying with ASP.NET Core
Build the React app with Vite into static files, then either serve them from the ASP.NET Core app (`wwwroot` plus `MapFallbackToFile("index.html")`) for one same-origin deployment, or host them on a CDN behind a reverse proxy. Both ship from one CI pipeline with hashed assets and correct cache headers.

The simplest production shape is **same-origin hosting**: one deployable, no CORS, and cookie auth works naturally. The Visual Studio "React and ASP.NET Core" template uses this: in development the SPA proxy starts Vite next to the API, and in production the built files sit in `wwwroot`. The **SPA fallback** returns `index.html` for client routes such as `/loans/42/schedule`, so deep links and refreshes work.

```csharp
var app = builder.Build();
app.UseDefaultFiles();
app.MapStaticAssets();               // .NET 9+; use UseStaticFiles() on earlier versions
app.UseAuthentication();
app.UseAuthorization();

app.MapGroup("/api").MapLoanEndpoints().RequireAuthorization();
app.Map("/api/{**rest}", () => Results.NotFound());   // unknown API path must not return index.html
app.MapFallbackToFile("index.html");
app.Run();
```

```yaml
steps:   # CI: build the client, then publish the server
  - run: npm ci && npm run build          # vite build -> ClientApp/dist
    working-directory: ClientApp
  - run: cp -r ClientApp/dist/. Api/wwwroot/
  - run: dotnet publish Api -c Release -o out
```

| Option | Pros | Cons |
|---|---|---|
| Same ASP.NET Core app | One deploy, same origin, simple auth | UI release tied to API release |
| CDN / static host + API | Independent releases, edge caching | CORS or a proxy, two pipelines |
| Docker multi-stage (node stage, then sdk, then aspnet) | Reproducible image | Larger build time |

**Caching:** Vite emits content-hashed files (`assets/index-4f2a.js`), so serve `/assets/*` with `Cache-Control: public, max-age=31536000, immutable` and `index.html` with `no-cache`. A stale `index.html` pointing to deleted chunks causes "failed to fetch dynamically imported module" after a release (Q352).

- **Sub-path hosting** (IIS virtual directory `/loanportal`): set `base` in `vite.config.ts` and `basename` in the router.
- **IIS without ASP.NET Core**: add a URL Rewrite rule to `index.html`; with ASP.NET Core the fallback handles it (Part 8, Q293).
- **Runtime configuration**: serve `/config.json` per environment rather than rebuilding (Q364).

**Pitfalls**
- Fallback placed before API routes, or no `/api` guard: wrong API URLs return `200` HTML and the client fails parsing JSON.
- Forgetting source maps policy: upload them to your error tracker but do not serve them publicly if that is a concern.

**Production considerations:** run lint, type-check, tests and `vite build` in CI before `dotnet publish` (Part 8, Q290), and add security headers (CSP, HSTS) in middleware.


### 367. Accessibility
Accessibility starts with semantic HTML in JSX: real `<button>`, `<label>`, `<table>` and headings, all usable by keyboard. React-specific work is managing focus on route changes and dialogs, announcing async updates with live regions, and checking with eslint-plugin-jsx-a11y, axe and screen readers.

React does not make an app accessible or inaccessible; the markup does. The usual target is **WCAG 2.2 AA**, which many banks and governments require. The first rule of **ARIA** is not to use it when a native element exists: a `<div onClick>` is not focusable, has no role and ignores Enter and Space, while a `<button>` gets all of that for free.

```tsx
function CollateralValueField({ error }: { error?: string }) {
  const id = useId();                       // React 18+: stable ids, SSR-safe
  return (
    <div>
      <label htmlFor={id}>Collateral value (NPR)</label>
      <input
        id={id}
        inputMode="decimal"
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && <p id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

// Announce async results without moving focus
<p aria-live="polite" className="sr-only">{isFetching ? "Loading loans" : `${total} loans found`}</p>
```

**Checklist for a React app**
- **Keyboard**: every action reachable with Tab, Enter, Space and Escape; visible focus styles; no positive `tabIndex`.
- **Focus management**: after client-side navigation, move focus to the page `<h1>` (or announce the title); dialogs trap focus and return it to the trigger on close. The native `<dialog>` with `showModal()` or Radix/React Aria handles this.
- **Forms**: every input has a label; errors are linked with `aria-describedby` and focus moves to the first invalid field on submit (Q347).
- **Dynamic content**: loading, empty and error states use `aria-live` or `role="status"`/`role="alert"`; tables have `<caption>` and `<th scope="col">`.
- **Colour**: contrast of at least 4.5:1 for text; never show "overdue" with red alone, add text or an icon with a label.
- **Page title**: update `document.title` per route (React 19 hoists `<title>` rendered in components).

**Tools:** `eslint-plugin-jsx-a11y` catches mistakes while typing, RTL's `getByRole` fails when roles or names are missing (Q365), `vitest-axe`/`jest-axe` or `@axe-core/playwright` scan pages in CI, and manual checks with NVDA or VoiceOver find what automation cannot (automated scans catch only part of the problems).

**Pitfalls**
- Custom dropdowns and date pickers built from divs. Use a tested headless library (React Aria, Radix) instead.
- Removing outlines with `outline: none` and no replacement.
- Spinners with no text. Screen-reader users hear nothing.

**Interview tip:** Mention one concrete fix you made, such as focus returning to the "Add collateral" button after the dialog closes.


### 368. Migrating jQuery or Razor pages to React
Use the strangler-fig approach: keep the MVC app running, mount React "islands" into individual Razor views with `createRoot`, move one screen at a time behind the same cookie auth and APIs, and retire jQuery code only when its page is fully replaced. Avoid a big-bang rewrite.

A big-bang rewrite of a loan-management UI stalls feature work for months and rarely reaches parity. The **strangler fig pattern** replaces the system piece by piece. Start with a high-value, self-contained widget such as the repayment schedule grid. The Razor view keeps the layout, menu and **antiforgery token**; React owns only one `div`.

```cshtml
@* Views/Loans/Details.cshtml *@
<div id="repayment-schedule"
     data-loan-id="@Model.LoanId"
     data-can-reschedule="@User.IsInRole("LoanOfficer").ToString().ToLower()"></div>
<script type="module" src="@ViteAsset("src/islands/repayment-schedule.tsx")"></script>
```

```tsx
// src/islands/repayment-schedule.tsx
const el = document.getElementById("repayment-schedule");
if (el) {
  createRoot(el).render(
    <QueryClientProvider client={queryClient}>
      <RepaymentSchedule
        loanId={el.dataset.loanId!}
        canReschedule={el.dataset.canReschedule === "true"}
      />
    </QueryClientProvider>,
  );
}
```

**Steps that work**
1. **Add a Vite build** to the MVC project with multiple entry points and `build.manifest: true`. A small Razor helper (here `ViteAsset`) reads `manifest.json` to emit hashed file names; in development it points at the Vite dev server.
2. **Expose JSON endpoints** next to the existing controllers. Reuse the services and validation behind the MVC actions; do not duplicate business rules in React.
3. **Pass initial data** through `data-*` attributes or JSON-encoded `<script type="application/json">`, never by building JS strings in Razor (Q363).
4. **Same origin and cookies**: the island calls `/api/...` with the existing auth cookie and sends the antiforgery token as a header (Part 8, Q278).
5. **Communicate across the boundary** with DOM `CustomEvent`s if jQuery code must react to changes. Never let jQuery and React modify the same DOM nodes.
6. **Promote to routes**: once several islands exist, move whole pages to a React Router SPA and route them by URL prefix (or with YARP) while old pages stay in MVC.

**Trade-offs:** islands give fast, low-risk value but you temporarily ship two UI stacks, two styling approaches and duplicated layout pieces. Agree a finish line per module, or the hybrid becomes permanent.

**Pitfalls**
- Loading jQuery plugins inside React components. Wrap them in a component with a ref and cleanup only as a short-term bridge.
- Each island creating its own `QueryClient` and design tokens. Share one bootstrap module.
- Forgetting `createRoot(...).unmount()` when old jQuery code replaces the container (for example in partial-page updates).

**Senior answer:** "I would migrate screen by screen, measured by usage and pain, keep the server as the source of truth for rules and authorization, and add RTL tests for each new island so behaviour is pinned before jQuery code is deleted."


## Practical scenario: Loan repayment schedule screen
Build it in thin layers: an ASP.NET Core endpoint `GET /api/loans/{loanId}/schedule` with server-side paging, filtering and ProblemDetails errors, a typed API client, a TanStack Query hook keyed by URL search params, and an accessible component with loading, empty and error states, tested with MSW.

**1. API contract (ASP.NET Core).** Paging and filtering happen on the server, in SQL, not in the browser (Part 5, Q177). Errors use RFC 7807 **ProblemDetails** so the client has one error shape (Part 2, Q65).

```csharp
public record ScheduleQuery(string? Status, DateOnly? From, DateOnly? To, int Page = 1, int PageSize = 20);
public record InstallmentDto(int No, DateOnly DueDate, decimal Principal, decimal Interest,
                             decimal Total, decimal Paid, string Status);
public record PagedResult<T>(IReadOnlyList<T> Items, int Page, int PageSize, int TotalCount);

app.MapGet("/api/loans/{loanId:guid}/schedule", async (
        Guid loanId, [AsParameters] ScheduleQuery q, IScheduleService svc, CancellationToken ct) =>
    {
        if (q.PageSize is < 1 or > 100)
            return Results.ValidationProblem(new Dictionary<string, string[]> {
                ["pageSize"] = ["Page size must be between 1 and 100."] });
        var result = await svc.GetScheduleAsync(loanId, q, ct);   // AsNoTracking, Skip/Take, ORDER BY No
        return result is null ? Results.Problem(statusCode: 404, title: "Loan not found") : Results.Ok(result);
    })
    .RequireAuthorization("CanViewLoan");      // also checks the user's branch owns the loan
```

The `CancellationToken` matters: when the user changes filters, the client aborts the old request and EF Core cancels the SQL query.

**2. Typed API client.** One place converts HTTP into typed results and ProblemDetails into an `ApiError`.

```ts
export type Installment = { no: number; dueDate: string; principal: number; interest: number;
  total: number; paid: number; status: "Paid" | "Due" | "Overdue" | "Partial" };
export type Paged<T> = { items: T[]; page: number; pageSize: number; totalCount: number };
export type ScheduleFilters = { status?: string; from?: string; to?: string; page: number; pageSize: number };

export class ApiError extends Error {
  constructor(public status: number, public problem?: { title?: string; errors?: Record<string, string[]> }) {
    super(problem?.title ?? `Request failed (${status})`);
  }
}

export async function getSchedule(loanId: string, f: ScheduleFilters, signal?: AbortSignal) {
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => [k, String(v)]));
  const res = await fetch(`/api/loans/${loanId}/schedule?${qs}`, { signal, credentials: "include" });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => undefined));
  return (await res.json()) as Paged<Installment>;
}
```

Amounts are display-only here. The schedule is calculated by the server with `decimal`, and the client never recomputes money in floating point.

**3. Hook with URL-driven state.** The filters live in the **URL search params**, so refresh, back button and shared links all work. The **query key** contains every input, so TanStack Query caches each page separately and handles race conditions and cancellation (Q345, Q348).

```ts
export function useScheduleFilters() {
  const [params, setParams] = useSearchParams();
  const filters: ScheduleFilters = {
    status: params.get("status") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    page: Math.max(1, Number(params.get("page")) || 1),
    pageSize: 20,
  };
  const update = (patch: Partial<ScheduleFilters>) =>
    setParams(prev => {
      const next = new URLSearchParams(prev);
      Object.entries({ page: 1, ...patch }).forEach(([k, v]) => (v ? next.set(k, String(v)) : next.delete(k)));
      return next;
    });
  return { filters, update };
}

export function useSchedule(loanId: string, filters: ScheduleFilters) {
  return useQuery({
    queryKey: ["loans", loanId, "schedule", filters],
    queryFn: ({ signal }) => getSchedule(loanId, filters, signal),
    placeholderData: keepPreviousData,       // keep the old page visible while the next loads
    staleTime: 30_000,
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
  });
}
```

Changing any filter resets `page` to 1, which avoids showing "page 7 of 2".

**4. Component with all states.**

```tsx
const npr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "NPR" });

export function RepaymentSchedule({ loanId }: { loanId: string }) {
  const { filters, update } = useScheduleFilters();
  const { data, error, isPending, isFetching, isPlaceholderData, refetch } = useSchedule(loanId, filters);
  const totalPages = data ? Math.max(1, Math.ceil(data.totalCount / data.pageSize)) : 1;

  return (
    <section aria-labelledby="schedule-heading">
      <h2 id="schedule-heading">Repayment schedule</h2>
      <label>Status{" "}
        <select value={filters.status ?? ""} onChange={e => update({ status: e.target.value })}>
          <option value="">All</option><option>Due</option><option>Overdue</option><option>Paid</option>
        </select>
      </label>
      <p role="status" className="sr-only">{isFetching ? "Loading schedule" : data ? `${data.totalCount} installments` : ""}</p>

      {isPending ? <ScheduleSkeleton rows={5} />
       : error ? (
        <div role="alert">
          <p>{error instanceof ApiError && error.status === 404 ? "This loan was not found." : "Could not load the schedule."}</p>
          <button onClick={() => refetch()}>Try again</button>
        </div>)
       : data.items.length === 0 ? (
        <p>No installments match these filters. <button onClick={() => update({ status: undefined })}>Clear filters</button></p>)
       : (
        <table aria-busy={isFetching} style={{ opacity: isPlaceholderData ? 0.6 : 1 }}>
          <caption>Installments, page {filters.page} of {totalPages}</caption>
          <thead><tr>{["No.", "Due date", "Principal", "Interest", "Total", "Status"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>
            {data.items.map(i => (
              <tr key={i.no}>
                <td>{i.no}</td><td>{i.dueDate}</td><td>{npr.format(i.principal)}</td>
                <td>{npr.format(i.interest)}</td><td>{npr.format(i.total)}</td>
                <td><StatusBadge status={i.status} /></td>
              </tr>))}
          </tbody>
        </table>)}

      <nav aria-label="Schedule pages">
        <button disabled={filters.page <= 1} onClick={() => update({ page: filters.page - 1 })}>Previous</button>
        <button disabled={filters.page >= totalPages || isPlaceholderData} onClick={() => update({ page: filters.page + 1 })}>Next</button>
      </nav>
    </section>
  );
}
```

- **Loading**: a skeleton only on the first load (`isPending`); later page changes keep the old rows dimmed, so the layout does not jump.
- **Empty**: distinct from error, with a way out ("Clear filters").
- **Error**: `role="alert"`, a human message, and a retry. A render crash is caught by a route-level error boundary (Q358).
- **Accessibility**: `<table>` with `<caption>` and `scope="col"`, a `role="status"` live region, `StatusBadge` shows the word "Overdue", not just red (Q367).
- **Large schedules**: a 30-year mortgage has 360 rows; paging solves it here, virtualization is the alternative (Q351).

**5. Test.**

```tsx
test("filters to overdue installments and shows the empty state", async () => {
  server.use(http.get("/api/loans/:id/schedule", ({ request }) => {
    const status = new URL(request.url).searchParams.get("status");
    const items = status === "Overdue" ? [] : [{ no: 1, dueDate: "2026-01-15", principal: 8000,
      interest: 1500, total: 9500, paid: 9500, status: "Paid" }];
    return HttpResponse.json({ items, page: 1, pageSize: 20, totalCount: items.length });
  }));
  renderWithProviders(<RepaymentSchedule loanId="b1c2" />, { route: "/loans/b1c2/schedule" });

  expect(await screen.findByRole("cell", { name: /9,500/ })).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Status"), "Overdue");
  expect(await screen.findByText(/no installments match/i)).toBeInTheDocument();
});
```

**Trade-offs:** URL state costs a little parsing code but gives bookmarkable, shareable views, which loan officers use constantly. Server-side paging needs a total count query; for very large tables, keyset paging is faster but makes "jump to page N" harder (Part 5, Q177).

**Senior answer:** "I agree the contract first, including ProblemDetails, let the server own money calculations and authorization, keep server state in TanStack Query keyed by URL params, design loading, empty and error states up front, and pin the behaviour with an RTL and MSW test."


---

## Interview delivery tips
- Explain *why* React behaves as it does (rendering, identity, closures) rather than listing hook names.
- Connect front-end answers to the ASP.NET Core APIs you have built: contracts, validation, authentication, and error responses.
- Be honest about depth: if your production experience is mainly jQuery and Razor, say so, and show how you have learned React and what you have built with it.
- Mention accessibility, loading/empty/error states, and testing without being asked; they show production experience.
