# Part 12 – React.js: Interview multiple-choice questions

### Q325

**Question:** A loan screen toggles between two components. A user sorts the table, switches to the card view and back again. What happens to the table's local sort state?

```tsx
function LoanView({ compact, loans }: { compact: boolean; loans: Loan[] }) {
  return compact ? <LoanCards loans={loans} /> : <LoanTable loans={loans} />;
}
```

- [ ] It is kept, because the virtual DOM diff reuses the instance in the same position
- [ ] It is kept, because both components receive the same `loans` prop reference
- [x] It is lost, because a different component type at that position unmounts the old subtree
- [ ] It is lost only in development, because StrictMode remounts components on every toggle

**Explanation:** Reconciliation treats a different element type at the same position as a new subtree: the old one is destroyed with its state and a new one is mounted. Position alone does not preserve state when the type changes, and StrictMode's extra mount happens only on initial mount, not on every toggle.

### Q326

**Question:** What does this component render when the borrower has no overdue installments (`count` is `0`)?

```tsx
function OverdueBadge({ count }: { count: number }) {
  return <div>{count && <span className="badge">{count} overdue</span>}</div>;
}
```

- [ ] An empty `div`, because `&&` short-circuits on falsy values
- [x] A `div` containing the text `0`
- [ ] A `div` containing the text `false`
- [ ] A `span` reading `0 overdue`

**Explanation:** `0 && x` evaluates to `0`, and React renders numbers (unlike `false`, `null` or `undefined`, which render nothing). Use `count > 0 && ...` or a ternary to render nothing.

### Q327

**Question:** A child component initialises state from a prop. The parent later selects a different loan and passes a new `loan`. What does the child show?

```tsx
function AmountEditor({ loan }: { loan: Loan }) {
  const [amount, setAmount] = useState(loan.amount);
  return <input value={amount} onChange={e => setAmount(Number(e.target.value))} />;
}
```

- [ ] The new loan's amount, because a prop change re-runs the `useState` initialiser
- [ ] The new loan's amount, but only after the user types in the field
- [ ] Nothing, because copying a prop into state throws a development warning and aborts the render
- [x] The previous loan's amount, because the initial value is used only on the first render

**Explanation:** The argument to `useState` is read only on mount; later renders ignore it. Use the prop directly, or reset the child with `key={loan.id}` so a fresh instance mounts for each loan.

### Q328

**Question:** A parent re-renders with exactly the same props for a non-memoized child, and the child's output is identical. Which statement is true?

- [x] The child function runs again, but the commit phase makes no DOM changes
- [ ] The child is skipped entirely, because React compares props before rendering
- [ ] The child re-renders and React rewrites its DOM nodes with the same values
- [ ] The child is skipped only in production builds, because development disables bail-outs

**Explanation:** By default children re-render whenever the parent does; only `React.memo` skips that based on props. Re-rendering is not touching the DOM: reconciliation finds no differences, so the commit applies nothing.

### Q329

**Question:** Each row in a loan list has an uncontrolled "remarks" input and uses `key={index}`. A user types remarks for the first loan (A), then deletes loan A. What do they see?

- [ ] Loan A's row and its typed remarks are removed, because React tracks rows by content
- [x] Loan B's row now shows the remarks typed for loan A, and the last row's DOM is removed
- [ ] All rows remount with new DOM nodes, so every remarks input is cleared
- [ ] React throws a duplicate-key error, because indexes are reused after deletion

**Explanation:** With index keys, keys 0..n-2 still exist after the deletion, so React keeps those DOM nodes (with their uncontrolled values) and removes the last one; loan A's remarks now sit next to loan B. A stable `key={loan.id}` removes exactly the deleted row, and index keys never produce a warning.

### Q330

**Question:** A loan amount input is written as `<input value={amount} />` with no `onChange`, and `amount` comes from state. What happens when the user types?

- [ ] The value updates in the DOM, but state stays out of sync until submit
- [ ] React switches it to an uncontrolled input after the first keystroke
- [x] The field does not change, because React keeps resetting it to `amount`
- [ ] The typed text is stored in state automatically, because `value` creates two-way binding

**Explanation:** A controlled input always displays the `value` React gives it; without an `onChange` that updates state, the field is effectively read-only (React also warns). React has no two-way binding; use `defaultValue` for an uncontrolled field.

### Q331

**Question:** A handler starts a 3-second timeout that logs the current loan ID; before it fires, the parent switches to another loan. Which statement is true?

- [ ] Both component styles log the new ID, because props are mutable objects shared across renders
- [ ] A function component logs the new ID; a class component logs the ID from when the timeout started
- [ ] Both component styles log the original ID, because JavaScript closures capture by value
- [x] A function component logs the original ID; a class component reading `this.props` logs the new one

**Explanation:** Function components capture the props of the render the handler came from, while a class reads the mutable `this.props` when the callback runs and so sees newer data. This "captured values" difference is a key behavioural contrast between the two styles.

### Q332

**Question:** A repayment form uses `<form onSubmit={handleSubmit}>`. Which handler correctly stops the browser's full-page form post?

- [ ] `function handleSubmit() { return false; }`
- [ ] `function handleSubmit(e) { e.stopPropagation(); }`
- [x] `function handleSubmit(e) { e.preventDefault(); }`
- [ ] `function handleSubmit(e) { e.nativeEvent = null; }`

**Explanation:** React requires an explicit `e.preventDefault()`; returning `false` does nothing in React handlers. `stopPropagation()` only stops bubbling to ancestors and does not cancel the default submit action.

### Q333

**Question:** `LoanDetailsLayout` and `Sidebar` pass `user` down three levels only so a deep `ApproveButton` can check `user.canApprove`. Nothing else in the middle uses `user`. What is the preferred first fix?

- [x] Have the page build `<ApproveButton />` and pass it into the layout as `children` or a slot prop
- [ ] Put `user` in a new Context provider and read it with `useContext` inside `ApproveButton`
- [ ] Move `user` into a Redux Toolkit slice so `ApproveButton` can select it from the store
- [ ] Lift `user` state into `LoanDetailsLayout` so the layout owns the approval decision

**Explanation:** When middle layers only forward props, composition removes the drilling: the component that owns the data creates the child and the layout just renders what it is given. Context or a store also works but hides dependencies and is meant for truly cross-cutting or frequently shared state.

### Q334

**Question:** In React 18+, after this handler runs once with `paidCount` at `0`, what does the button show and what is logged?

```tsx
async function recordTwo() {
  await api.post('/api/loans/42/repayments', { count: 2 });
  setPaidCount(paidCount + 1);
  setPaidCount(paidCount + 1);
  console.log(paidCount);
}
```

- [ ] Shows `2`, logs `2`
- [ ] Shows `2`, logs `0`
- [ ] Shows `1`, logs `1`
- [x] Shows `1`, logs `0`

**Explanation:** Both calls read the same snapshot (`0`), so each sets `1`; the functional updater `c => c + 1` is needed to get `2`. The variable in the current render never changes, so the log prints `0`, and React 18 batches both updates into one render even after `await`.

### Q335

**Question:** What happens when this component renders?

```tsx
function BranchLoans({ branchCode }: { branchCode: string }) {
  const [loans, setLoans] = useState<Loan[]>([]);
  const query = { branchCode, status: 'Active' };
  useEffect(() => {
    api.get('/api/loans', query).then(setLoans);
  }, [query]);
  return <LoanTable loans={loans} />;
}
```

- [ ] It fetches once, because the values inside `query` do not change between renders
- [x] It fetches in an endless loop, because `query` is a new object on every render
- [ ] It fetches once in production and twice in development, because of StrictMode only
- [ ] It never fetches, because objects are not allowed in a dependency array

**Explanation:** Dependencies are compared with `Object.is`, so a freshly created object is "changed" on every render; the effect sets state, which renders again and creates another object. Move `query` inside the effect and depend on `branchCode`, or memoize it.

### Q336

**Question:** A collateral tooltip must flip above its field when there is no room below. With `useEffect`, users briefly see it in the wrong place before it jumps. Why does `useLayoutEffect` fix this?

- [ ] It runs before React updates the DOM, so the first render already has the right position
- [ ] It runs during server rendering as well, so the measured position is already in the HTML
- [x] It runs after the DOM update but before paint, so the corrected position renders first
- [ ] It runs in a Web Worker, so measuring does not block the main thread and avoids a frame

**Explanation:** `useLayoutEffect` fires synchronously after DOM mutation and before paint, so a measurement-driven state update is rendered before the user sees anything. It does not run on the server (neither hook does) and it blocks painting, so it should be used only for layout work.

### Q337

**Question:** A parent passes `onPay={useCallback(fn, [])}` to `ScheduleGrid`, which is a plain function component (not wrapped in `React.memo`). What does `useCallback` achieve here?

- [ ] It prevents the inline function from being created on each parent render
- [ ] It stops `ScheduleGrid` from re-rendering when the parent re-renders
- [ ] It guarantees `fn` is created exactly once for the component's lifetime, so it can hold one-time side effects
- [x] Practically nothing, because a non-memoized child re-renders with the parent regardless of prop identity

**Explanation:** A stable reference helps only when something compares it: a `React.memo` child or a dependency array. The inline function is still created each render, and memoization is a performance hint React may discard, never a semantic guarantee.

### Q338

**Question:** A component stores an autosave timer ID that the UI never displays, and clears it on each keystroke. Where should the ID live?

- [x] In `useRef`, because `.current` persists across renders without triggering a re-render
- [ ] In `useState`, because only state reliably survives between renders of a function component
- [ ] In a module-level variable, because refs are recreated and reset on every re-render
- [ ] In `useMemo`, because it caches a value between renders until its dependencies change

**Explanation:** A ref is like an instance field: the same object is returned each render and mutating it causes no render. State would cause pointless re-renders; a module variable is shared by every instance; `useMemo` is a cache React may discard.

### Q339

**Question:** A multi-step loan application has `step`, `status` and `error` that must never contradict each other (for example, `status: 'editing'` with a stale error). Which approach fits best?

- [ ] Three separate `useState` calls, each updated together inside every handler
- [ ] A Context provider that exposes three setters to each of the step components
- [x] `useReducer` with a discriminated-union `Action` type and a pure reducer
- [ ] `useRef` holding one mutable object that each step component edits directly

**Explanation:** When several values change together through named transitions, `useReducer` centralises the logic in one pure, unit-testable function, and its `dispatch` is stable to pass down. Separate setters spread the rules across handlers; a mutated ref never re-renders.

### Q340

**Question:** A provider renders `<SessionContext.Provider value={{ user, branchCode }}>`. A deep `BranchBadge` is wrapped in `React.memo` and calls `useContext(SessionContext)`. When the provider's parent re-renders with the same `user` and `branchCode`, what happens to `BranchBadge`?

- [x] It re-renders, because the value is a new object reference each time
- [ ] It is skipped, because `React.memo` blocks updates when its props are unchanged
- [ ] It is skipped, because Context compares the value's fields shallowly
- [ ] It re-renders only if it reads `user`, because consumers subscribe to the fields they use

**Explanation:** Consumers re-render whenever the provider's `value` changes by reference, and `React.memo` does not block context updates. Context has no field-level selectors; memoize the value with `useMemo` and split contexts by change frequency.

### Q341

**Question:** Two components on the same page each call the custom hook `useLoan(42)`, which uses `useState` and `useEffect` to fetch the loan. What happens?

- [ ] They share one state object, because custom hooks are module-level singletons
- [ ] The second call reuses the first call's response, because React deduplicates fetches in effects
- [ ] The second call throws, because a hook may only be used by one component instance
- [x] Each component gets independent state and sends its own request

**Explanation:** Custom hooks share logic, not data: every call has its own hook slots, so two requests are made. For shared, deduplicated, cached server state wrap TanStack Query instead.

### Q342

**Question:** A component returns early when `loanId` is missing, and calls `useState` and `useEffect` after that `return`. The prop goes from `undefined` to `42`. Why is this a bug?

- [ ] Hooks after a `return` statement are removed by the compiler, so state is never created
- [x] React matches hooks by call order, so the number of hook calls changes between renders
- [ ] `useEffect` cannot read props that were `undefined` when the component first mounted
- [ ] React matches hooks by variable name, and the early return hides the names from React

**Explanation:** React keeps a per-instance list of hook slots and identifies each hook by its call position; a conditional path changes the count, so React throws ("Rendered more hooks than during the previous render") or hooks read the wrong slots. Call hooks unconditionally or split the component.

### Q343

**Question:** A five-person team builds mostly CRUD screens for loans and repayments. The list page needs a status filter that users can bookmark and share. Where should that filter live?

- [ ] In a Redux Toolkit slice, so every screen can read the selected status
- [ ] In a Context provider at the app root, so the table and filter panel share it
- [x] In the URL search params, so it survives reloads and can be shared as a link
- [ ] In TanStack Query, by caching the selected status under its own query key

**Explanation:** Filters, page numbers and tabs are serializable UI state that belongs in the URL when links should be shareable. A global store or root Context makes it outlive the screen, and TanStack Query is for server data, not a client-state store.

### Q344

**Question:** Inside a Redux Toolkit `createSlice` reducer a developer writes `state.items.push(action.payload)`. What happens?

- [ ] It mutates the store directly, so subscribed components do not re-render
- [x] Immer records the change on a draft and produces a new immutable state
- [ ] RTK throws in development, because reducers must return a new object
- [ ] It works only if the reducer also returns `state` at the end of the function

**Explanation:** `createSlice` reducers run on an Immer draft, so "mutating" code yields a new immutable state, and returning nothing is fine. This is safe only inside RTK reducers; mutating state elsewhere is still a bug that the dev middleware warns about.

### Q345

**Question:** The loan header and the repayment panel both call `useQuery({ queryKey: ['loans', 42], ... })` on the same page. After a teller posts a repayment, the mutation calls `invalidateQueries({ queryKey: ['loans', 42] })`. Which statement is true?

- [ ] Two requests are sent on load, one per component, and only the header refetches after the mutation
- [ ] Data is cached for 5 minutes by default, so invalidation has no effect until `gcTime` expires
- [ ] One request is sent on load, but invalidation clears the cache and both components show a loading state again
- [x] One request is shared on load, and invalidation also refetches active queries such as `['loans', 42, 'schedule']`

**Explanation:** Queries with the same key are deduplicated, and invalidation matches by key prefix, refetching active queries in the background while existing data stays visible. `gcTime` controls removal of unused entries; freshness is governed by `staleTime` (default 0).

### Q346

**Question:** A React client calls `fetch('/api/loans/999')` and the ASP.NET Core API returns `404` with `application/problem+json`. What does the `fetch` promise do?

- [x] It resolves with a `Response` whose `ok` is `false`, so the client must check it
- [ ] It rejects with a `TypeError`, because any non-2xx status is treated as a failure
- [ ] It rejects with the parsed ProblemDetails object as the error value
- [ ] It resolves with `null`, because the body is not `application/json`

**Explanation:** `fetch` rejects only on network failure or abort; HTTP errors resolve normally, so a shared API client must check `res.ok` and turn the ProblemDetails body into an error. Treating every non-2xx as a "network error" is a common mistake.

### Q347

**Question:** A loan form uses React Hook Form with a Zod schema. The API returns `400` `ValidationProblemDetails` with `errors: { "PrincipalNpr": ["Exceeds branch limit"] }`. What is the right handling?

- [ ] Ignore it, because the Zod schema already validated the field on the client
- [ ] Show a generic "Request failed" banner, because server errors cannot be mapped to fields
- [ ] Add the branch limit to the Zod schema and resubmit, so the server never has to reject it
- [x] Map `PrincipalNpr` to `principalNpr` and call `setError` so the message appears on that field

**Explanation:** Client validation is for UX and the server is the source of truth; its `errors` dictionary uses C# property names, so normalise to camelCase and call `setError` (unmatched keys go to a form-level error). Duplicating every server rule on the client is not always possible and still leaves the server check needed.

### Q348

**Question:** An effect fetches `/api/loans/${loanId}` and calls `setLoan` when the response arrives, with no cleanup. The user switches from loan 101 to 102, and the 101 request is slower. What does the screen show?

- [ ] Loan 102, because React discards state updates from effects whose dependencies changed
- [x] Loan 101's data under loan 102's heading, because the late response wins
- [ ] Loan 102, because the browser cancels the first request when the second one starts
- [ ] An error, because React warns about setting state from a stale effect and aborts it

**Explanation:** Responses arrive in any order, and without cleanup the stale promise still calls `setLoan`. Abort the request (or set an `ignore` flag) in the effect cleanup, or let TanStack Query store results per key.

### Q349

**Question:** On a loan page, typing in a notes `textarea` makes a 3,000-row `RepaymentScheduleTable` (a sibling) lag. Both live in `LoanPage`, which owns the note state. What is the simplest effective first fix?

- [ ] Wrap every row component in `useCallback` and `useMemo`
- [ ] Put the note text in a Context so only consumers re-render
- [ ] Debounce the textarea's `onChange` by 300 ms
- [x] Move the note state into its own `NoteEditor` component

**Explanation:** Moving state down means typing re-renders only `NoteEditor`, so the table is no longer a child of the state owner and does not re-render at all. Debouncing delays the typed text (a controlled input would feel broken), and a Context does not stop the provider's children from re-rendering.

### Q350

**Question:** `InstallmentRow` is wrapped in `React.memo`. The parent renders `<InstallmentRow installment={r} onPay={(n) => pay(n)} />`. When the parent's unrelated `selected` state changes, what happens to the rows?

- [ ] They are skipped, because `memo` compares the function's source text
- [x] They re-render, because `onPay` is a new function reference each render
- [ ] They are skipped, because `installment` is the same object reference
- [ ] They re-render only if a row calls `onPay` during that render

**Explanation:** `memo` compares each prop with `Object.is`; an inline arrow is a new reference every render, so the comparison fails. Stabilise it with `useCallback` (or use the React Compiler) for `memo` to help.

### Q351

**Question:** A branch manager's portfolio screen must browse about 50,000 loans with sorting and search. What is the best first step?

- [ ] Fetch all loans once and wrap each row in `React.memo` with a stable `key`
- [ ] Fetch all loans and render them with a virtualizer such as TanStack Virtual
- [x] Page, sort and filter on the server, then virtualize only if a page is still large
- [ ] Fetch all loans and filter them with `useDeferredValue` to keep typing responsive

**Explanation:** The first layer is not fetching everything: server-side paging, sorting and filtering limit payload, memory and render cost. Virtualization, memoized rows and deferred values are later layers for what remains.

### Q352

**Question:** A developer writes this inside a component to load a heavy report screen. What problem does it cause?

```tsx
function ReportsPage() {
  const CollateralReport = lazy(() => import('./CollateralReport'));
  return (
    <Suspense fallback={<Spinner />}>
      <CollateralReport />
    </Suspense>
  );
}
```

- [ ] None, because the module cache makes repeated `lazy` calls return the same component
- [ ] The chunk is bundled into the main file, because `import()` inside a function is not split
- [ ] `Suspense` cannot catch it, because `lazy` components must be inside a route
- [x] Each render creates a new component type, so the report remounts and loses its state

**Explanation:** `lazy` must be declared at module scope; calling it during render returns a new component type each time, and reconciliation remounts it. The module itself is cached, but the wrapper component is not.

### Q353

**Question:** A loan search input filters 5,000 rows in a memoized `LoanTable`, and typing lags. The team adds `useDeferredValue(query)` for the table's filter. Which statement is true?

- [x] The input updates at once while the table re-renders with the lagging value in an interruptible render
- [ ] It waits a fixed delay after the last keystroke, so fewer `/api/loans?search=` requests are sent
- [ ] It makes the filter function itself faster by moving that work into a separate worker thread
- [ ] It should be paired with wrapping the input's own `setQuery` in `startTransition` for the best result

**Explanation:** `useDeferredValue` lets urgent updates (the input) render first and re-renders the slow child with the lagging value, dropping stale work if more keystrokes arrive. It is not debouncing, does not reduce network calls, and wrapping a controlled input's own setter in a transition makes the input feel broken.

### Q354

**Question:** Real-user monitoring shows a loan dashboard with a p75 INP of 450 ms, while LCP and CLS are good. Where should you look first?

- [ ] Image sizes and the initial bundle size, because INP measures how fast the page first loads
- [x] Long tasks during interactions in the Performance panel, then the React Profiler for slow renders
- [ ] Layout shifts from banners injected above the content, because INP measures visual stability
- [ ] A Lighthouse run on a development build, because lab data replaces field data for INP

**Explanation:** INP measures responsiveness to interactions (good is 200 ms or less), so the cause is long main-thread tasks and expensive re-renders after clicks or typing. LCP covers loading and CLS stability, and profiling must use a production build.

### Q355

**Question:** A loan-management SPA has grown to 120 screens and three teams. Every change touches `components/`, `hooks/`, `services/` and `types/`. Which structure fits best?

- [x] Feature folders with a small public `index.ts` each, a `shared` layer, and lint-enforced import rules
- [ ] Keep the folders by file type, but split each one into sub-folders per team so ownership is clear
- [ ] Feature folders where any feature may import another feature's internal files directly, for speed
- [ ] One large barrel file at `src/index.ts` that re-exports everything, so imports never need paths

**Explanation:** Feature-based folders keep code that changes together in one place, and dependency rules (app → features → shared, no reaching into another feature's internals) keep them decoupled. Huge barrel files hurt tree-shaking and cause circular imports.

### Q356

**Question:** A React Router app wraps `/approvals` in a `RequireAuth permission="loan.approve"` layout route. A tester calls `POST /api/loans/42/approve` directly with a valid token for a user without that permission. What decides the outcome?

- [ ] The route guard, because the SPA's router intercepts every request to the app's origin
- [ ] The route guard, because it removed the approval link from that user's menu
- [x] Only the ASP.NET Core endpoint's `[Authorize]` policy, because client-side guards are UX only
- [ ] The browser, because CORS blocks API calls that did not originate from a React route

**Explanation:** Route guards only control what the SPA renders; anyone can call the API directly, so each endpoint must enforce authorization with policies. CORS is a browser read restriction, not an authorization mechanism.

### Q357

**Question:** A component does `const loan = (await res.json()) as Loan;`, and the API has renamed `outstandingNpr` to `outstanding`. What happens?

- [ ] The TypeScript compiler fails the build, because `as Loan` checks the JSON shape
- [ ] An exception is thrown at runtime when the cast finds the missing property
- [x] It compiles and runs; `loan.outstandingNpr` is `undefined` at runtime
- [ ] TypeScript converts the property name automatically, because both are numbers

**Explanation:** `as` is a compile-time cast, not a runtime check. Generate types from the OpenAPI document so renames break the build, and validate critical responses with Zod at runtime.

### Q358

**Question:** A repayment schedule is wrapped in an `ErrorBoundary`. Clicking "Pay" runs an `onClick` handler that throws because the API returned an unexpected shape. What happens?

- [ ] The boundary catches it and shows its fallback, because the handler belongs to its child tree
- [x] The boundary does not catch it; the handler must `try/catch` and show an error itself
- [ ] React unmounts the entire root, because any uncaught error in the tree is fatal
- [ ] The boundary catches it only if the handler is declared with `useCallback`

**Explanation:** Error boundaries catch errors during rendering, lifecycle methods and constructors, not in event handlers or async code. Handle it in the handler, or push it into the boundary with `showBoundary` from `react-error-boundary`.

### Q359

**Question:** A bank is building an internal loan-processing app used by staff behind login all day, and a public interest-rates page that should rank in search and change roughly hourly. Which combination fits best?

- [ ] Next.js SSR for both, because server rendering is always faster for every user
- [ ] A Vite CSR SPA for both, because rate pages can be indexed once JavaScript runs
- [ ] Static generation for both, rebuilding the internal app whenever loan data changes
- [x] A Vite CSR SPA for the internal app, and SSG with hourly ISR for the public rates page

**Explanation:** Internal screens behind login do not need SEO, so a CSR SPA served by ASP.NET Core is simplest; public content benefits from static generation with periodic revalidation. SSR is not automatically faster: it moves work to the server and adds hydration cost.

### Q360

**Question:** In a Next.js App Router page, a Server Component renders `<PrepaymentForm>`, a file marked `'use client'`. Which statement is true?

- [ ] `PrepaymentForm` renders only in the browser, so it is missing from the initial HTML
- [x] `PrepaymentForm`'s code ships and hydrates; the Server Component's code never reaches the client
- [ ] Both components hydrate in the browser, because SSR always hydrates the whole tree
- [ ] The Server Component may pass `PrepaymentForm` an ordinary function prop such as `onSaved`

**Explanation:** Server Components run only on the server and ship no code; client components are still server-rendered to HTML and then hydrated. Props crossing the boundary must be serializable, so ordinary functions (other than Server Functions) are not allowed.

### Q361

**Question:** A team upgrades a loan app from React 17 to React 18 using `createRoot`. Which behaviour change should they expect without any other code changes?

- [x] Several state updates inside a `fetch().then` callback now cause one render instead of several
- [ ] Every state update becomes interruptible, so slow renders no longer block typing
- [ ] `forwardRef` is no longer needed, because `ref` becomes a normal prop on function components
- [ ] Form `action` functions get automatic pending state through `useActionState`

**Explanation:** React 18 with `createRoot` batches updates everywhere, including promises and timeouts. Concurrency applies only to transitions and deferred values, while `ref` as a prop and `useActionState` arrived in React 19.

### Q362

**Question:** A bank's loan portal is a React SPA hosted with its ASP.NET Core API on one origin, and the bank controls the server. Where should the OAuth tokens live?

- [x] Server-side in a BFF, with the browser holding only an `HttpOnly`, `SameSite` session cookie
- [ ] In `localStorage`, encrypted with a key bundled into the SPA so other scripts cannot read them
- [ ] In `sessionStorage`, because it is cleared when the tab closes and so it is safe from XSS attacks
- [ ] In a cookie readable by JavaScript, so the SPA can attach it as a `Bearer` header

**Explanation:** With a Backend-for-Frontend the tokens never reach JavaScript, so an XSS bug cannot steal them; CSRF is then handled with SameSite plus a custom header or antiforgery token. Any storage readable by script, encrypted with a bundled key or not, is exposed to XSS.

### Q363

**Question:** Loan officers can enter a "customer website" that is rendered as `<a href={customer.website}>Website</a>`, and notes rendered as `{loan.remarks}`. Which statement is true?

- [ ] Both are safe, because JSX escapes every value it renders, including URLs in attributes
- [ ] Both are vulnerable, because React escapes text content but never escapes attribute values
- [x] The notes are safe, but the link needs a scheme check, as `javascript:` URLs execute
- [ ] The link is safe, but the notes need DOMPurify, because text nodes can run scripts

**Explanation:** JSX escapes text and attribute values, so `{loan.remarks}` cannot inject markup, but a `javascript:` URL in `href` is code by the browser's own rules. React warns (and React 19 blocks it), yet validating to `http:`/`https:` is still required.

### Q364

**Question:** The team builds the React app once and deploys the same artifact to UAT and production, which call different API base URLs. The URL is currently in `VITE_API_BASE_URL`. What is the problem and fix?

- [ ] None, because Vite reads `.env.production` from the server at runtime on each page load
- [x] `VITE_*` values are baked in at build time; load a per-environment `/config.json` at startup
- [ ] `VITE_*` values are secret on the server only; expose the URL with a `REACT_APP_` prefix instead
- [ ] The browser blocks the call by CORS; add `AllowAnyOrigin()` with credentials so both environments work

**Explanation:** Vite replaces `import.meta.env.VITE_*` during the build, so one artifact cannot target two environments; a runtime config file served by ASP.NET Core fixes that. `AllowAnyOrigin` cannot be combined with credentials, and `REACT_APP_` is the deprecated CRA convention.

### Q365

**Question:** A component test for a loan list needs to check that a 500 error shows a "could not load" message. Which approach gives the most confidence?

- [x] Render with React Testing Library, return a 500 from an MSW handler, and await `findByRole('alert')`
- [ ] Mock the `api` module with `vi.fn()` to throw, then assert that the component's `error` state is set
- [ ] Shallow-render the component and snapshot the output after forcing the `isError` flag to `true`
- [ ] Use Playwright against production, because component tests cannot simulate server errors

**Explanation:** MSW intercepts at the network level, so the real client, status handling and query cache run, and RTL asserts on what the user sees. Mocking the module skips serialization and error mapping; asserting on state or snapshots tests implementation details.

### Q366

**Question:** The SPA is served from ASP.NET Core `wwwroot` with `MapFallbackToFile("index.html")`. A typo calls `/api/loan/42` (missing `s`), and the client fails with "Unexpected token '<' in JSON". What is the best fix?

- [ ] Remove the fallback, because client routes should be handled by IIS URL Rewrite instead
- [ ] Serve `index.html` with `Cache-Control: immutable`, so the browser stops requesting it
- [ ] Parse every response as text first and ignore HTML bodies on the client
- [x] Map `/api/{**rest}` to a 404 before the fallback, so unknown API paths never return `index.html`

**Explanation:** The fallback answers any unmatched path with `index.html` and status 200, so a wrong API URL returns HTML. An explicit `/api` catch-all returning 404 keeps deep links working while giving API callers a proper error; `index.html` itself should be `no-cache`.

### Q367

**Question:** A loan list's "Approve" control is `<div className="btn" onClick={approve}>Approve</div>`. A keyboard-only user cannot use it. What is the best fix?

- [ ] Add `aria-label="Approve"` so screen readers announce the div as a button
- [ ] Add `tabIndex={5}` so the div is reachable early in the tab order
- [x] Replace the div with a native `<button type="button" onClick={approve}>`
- [ ] Add `role="button"` only, because the role makes Enter and Space trigger `onClick`

**Explanation:** A native button is focusable, has the button role and activates with Enter and Space for free; the first rule of ARIA is not to use it when a native element exists. A role alone adds no keyboard behaviour, and positive `tabIndex` values break the natural tab order.

### Q368

**Question:** A large Razor/jQuery loan-management system must move to React without stopping feature work. Which first step is strongest?

- [ ] Freeze feature work, rewrite the whole UI as a React SPA, then switch every user over in one release
- [x] Mount a React island for one self-contained widget in a Razor view, reusing cookie auth and JSON endpoints
- [ ] Load React inside existing jQuery plugins so both libraries update the same DOM nodes during the transition
- [ ] Copy the business rules from the MVC actions into React so the new UI no longer depends on the server

**Explanation:** The strangler-fig approach replaces the UI piece by piece: a React root owns one container in a Razor view and reuses existing auth and services. Big-bang rewrites stall delivery, React and jQuery must never modify the same nodes, and business rules stay on the server.

### Practical

**Question:** On the repayment schedule screen, filters and page number live in the URL search params, and data comes from `useQuery({ queryKey: ['loans', loanId, 'schedule', filters], placeholderData: keepPreviousData, ... })`. A user on page 5 changes the status filter to "Overdue". What should happen?

- [x] The page resets to 1, old rows stay dimmed while loading, and an empty result offers "Clear filters"
- [ ] The page stays at 5, and the component filters the already cached rows on the client to avoid a request
- [ ] The whole table is replaced by a full-page spinner until the new request completes, then page 5 loads
- [ ] The previous request finishes first and its rows are shown, because TanStack Query applies responses in order

**Explanation:** Changing a filter resets `page` to 1 (avoiding "page 5 of 2"), the new query key triggers a server request while `keepPreviousData` keeps the previous rows visible, and an empty result is a distinct state with a way out. Results are stored per key, so a late response for old filters cannot overwrite the new view, and paging and filtering belong on the server.
