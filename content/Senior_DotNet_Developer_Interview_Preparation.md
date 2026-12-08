# Senior .NET Developer – Intensive Interview Preparation

**Candidate:** Kaman Khadka  
**Target role:** Senior .NET Developer  
**Experience profile:** Approximately 8 years of software development experience, including financial and ERP application development.

> This preparation guide is based on the CV details discussed: C#, ASP.NET MVC, .NET Core, .NET Framework, Entity Framework, SQL Server, REST APIs, JavaScript/jQuery, financial and loan-management software, ERP development, and junior developer mentoring. Topics such as Redis, RabbitMQ, Docker, Clean Architecture, React.js, MongoDB, and Azure Cosmos DB are included as preparation areas, not as claims of existing professional experience.

## How to use this guide

- Answer each question aloud before looking up an explanation.
- For technical questions, explain the concept, show a practical example, discuss trade-offs, and mention common pitfalls.
- For experience questions, use a specific situation: context, your responsibility, actions, technical decisions, and outcome.
- Do not claim ownership, tools, metrics, or project outcomes that you cannot substantiate.
- Practise writing SQL and C# code without relying on autocomplete.

## Interview focus areas

1. C# and .NET fundamentals
2. ASP.NET MVC and ASP.NET Core
3. Entity Framework and SQL Server
4. Software architecture, architecture styles, and design patterns
5. REST APIs and distributed systems
6. Banking and financial application scenarios
7. Performance optimization and production troubleshooting
8. Testing, security, Git, deployment, and DevOps
9. Senior developer ownership and leadership
10. Practical coding and system design
11. React.js front-end development
12. Databases: SQL and NoSQL

---

# Part 1 – C# and Advanced .NET

## 1. C# fundamentals and advanced concepts

1. What is the difference between value types and reference types?
2. Explain stack memory and heap memory. How does memory allocation work in .NET?
3. What happens internally when you create an object using the `new` keyword?
4. What is the difference between `IEnumerable`, `IQueryable`, `ICollection`, and `IList`?
5. Explain boxing and unboxing. How can you avoid unnecessary boxing?
6. What is the difference between `const`, `readonly`, and `static readonly`?
7. Explain the difference between `ref`, `out`, and `in` parameters.
8. What are delegates, events, and multicast delegates?
9. What are `Func`, `Action`, and `Predicate`?
10. What is the difference between an abstract class and an interface?
11. Can an interface contain implementation? Explain default interface methods.
12. What is the difference between method overloading and method overriding?
13. Explain `virtual`, `override`, and `new` keywords.
14. What are covariance and contravariance in C#?
15. What are generics, and why are they useful?
16. What is reflection? Where would you use it in an enterprise application?
17. What is the difference between `dynamic`, `var`, and `object`?
18. Explain extension methods and their limitations.
19. What are nullable reference types?
20. How does garbage collection work in .NET?

## 2. Async programming and multithreading

21. Explain how `async` and `await` work internally.
22. What is the difference between synchronous and asynchronous programming?
23. What is the difference between `Task`, `Task<T>`, and `Thread`?
24. What happens when you call an async method without awaiting it?
25. What is the difference between `Task.WhenAll()` and `Task.WhenAny()`?
26. What is a deadlock in asynchronous programming?
27. Explain `.Result`, `.Wait()`, and `await`.
28. What is `ConfigureAwait(false)`? When is it useful?
29. What is a `CancellationToken`? How would you implement request cancellation?
30. What is the difference between concurrency and parallelism?
31. What is a race condition?
32. What is a thread-safe collection?
33. Explain `lock`, `Monitor`, `SemaphoreSlim`, and `Mutex`.
34. When would you use `Parallel.ForEach` versus `Task.WhenAll`?
35. Why should you avoid using `Task.Run()` unnecessarily in ASP.NET Core?
36. How would you prevent two simultaneous requests from updating the same financial record incorrectly?

**Practical scenario:** A banking application receives 100 simultaneous requests to update the same loan account. How would you prevent inconsistent balance updates?

## 3. LINQ and collections

37. What is deferred execution in LINQ?
38. What is the difference between `First()`, `FirstOrDefault()`, `Single()`, and `SingleOrDefault()`?
39. What is the difference between `Select()` and `SelectMany()`?
40. What happens when you enumerate an `IQueryable` multiple times?
41. Explain `GroupBy`, `Join`, `GroupJoin`, and `SelectMany`.
42. What is the difference between `Any()` and `Count() > 0`?
43. How does `IQueryable` differ from `IEnumerable` when working with Entity Framework?
44. What happens when you call `ToList()` on an `IQueryable`?
45. How would you find duplicate records using LINQ?
46. How would you retrieve the latest record for each `LoanEntryId`?
47. How would you retrieve the latest three records for every loan?
48. How do you optimize LINQ queries to avoid loading unnecessary database records?

---

# Part 2 – ASP.NET MVC and ASP.NET Core

## 4. ASP.NET MVC architecture

49. Explain the complete ASP.NET MVC request lifecycle.
50. What happens when a user accesses a URL in an MVC application?
51. What is the responsibility of Controller, Model, and View?
52. What is the difference between `ViewData`, `ViewBag`, and `TempData`?
53. What are action filters, authorization filters, and exception filters?
54. What is model binding?
55. How does model validation work?
56. What is the difference between `ActionResult`, `JsonResult`, and `ViewResult`?
57. What is the difference between partial views and layouts?
58. What is the purpose of Areas in MVC?
59. How does dependency injection work?
60. What is the difference between constructor injection and property injection?
61. Explain Castle Windsor and how you would register services and repositories.
62. How would you manage database transactions across multiple service methods?
63. What is the difference between session state and cookies?
64. How do you protect an MVC application against CSRF attacks?
65. How would you implement centralized exception handling?
66. How do you prevent duplicate form submissions?

## 5. ASP.NET Core and modern .NET

67. What are the major differences between ASP.NET MVC 5 and ASP.NET Core MVC?
68. Explain the ASP.NET Core middleware pipeline.
69. What happens if middleware is registered in the wrong order?
70. What is the difference between `Use`, `Run`, and `Map`?
71. Explain Transient, Scoped, and Singleton service lifetimes.
72. Why is injecting a Scoped service into a Singleton service problematic?
73. What is Kestrel?
74. How does configuration work in ASP.NET Core?
75. What is the Options pattern?
76. What is the difference between `appsettings.json` and environment variables?
77. How does authentication differ from authorization?
78. Explain JWT authentication.
79. What are refresh tokens, and how should they be stored?
80. How would you implement role-based and policy-based authorization?
81. What are Minimal APIs?
82. What are Hosted Services and `BackgroundService`?
83. How would you implement centralized logging in ASP.NET Core?
84. How would you migrate an ASP.NET MVC 5 application to ASP.NET Core?

---

# Part 3 – Entity Framework and Database Development

## 6. Entity Framework / EF6 / EF Core

85. Explain the Entity Framework architecture.
86. What is the difference between Database First, Code First, and Model First?
87. What is an EDMX file?
88. Explain `DbContext` and `DbSet`.
89. What is change tracking?
90. What is the difference between tracking and `AsNoTracking()`?
91. Explain eager loading, lazy loading, and explicit loading.
92. What is the N+1 query problem?
93. How does `Include()` work?
94. What happens when you use multiple `Include()` statements?
95. How do you execute stored procedures using Entity Framework?
96. What is the difference between `SaveChanges()` and `SaveChangesAsync()`?
97. How do you handle database transactions in Entity Framework?
98. What is optimistic concurrency?
99. How do you handle concurrency conflicts in EF?
100. What is the difference between EF6 and EF Core?
101. When would you use raw SQL instead of LINQ?
102. How do you identify whether an EF query is generating inefficient SQL?
103. What is the difference between `Attach()`, `Add()`, and `Entry().State`?
104. How would you handle bulk inserts or updates efficiently?

## 7. Advanced SQL Server

105. Explain clustered and non-clustered indexes.
106. What is a covering index?
107. What is an index seek versus an index scan?
108. What is a composite index? How does column order matter?
109. What is a SQL execution plan?
110. How would you investigate a query taking 20 seconds to execute?
111. Explain `INNER JOIN`, `LEFT JOIN`, `CROSS JOIN`, and `FULL OUTER JOIN`.
112. What is the difference between CTEs, temporary tables, and table variables?
113. What are window functions?
114. Explain `ROW_NUMBER()`, `RANK()`, and `DENSE_RANK()`.
115. How would you retrieve the latest row for every `PropertyId`?
116. How would you identify duplicate records in a table?
117. What is the difference between `DELETE`, `TRUNCATE`, and `DROP`?
118. Explain identity columns and identity reseeding.
119. What are foreign key constraints?
120. What are database deadlocks, and how would you troubleshoot them?
121. Explain transaction isolation levels.
122. What is the difference between `READ COMMITTED` and `SERIALIZABLE`?
123. What are dirty reads, non-repeatable reads, and phantom reads?
124. What is parameter sniffing?
125. How would you optimize a stored procedure used by thousands of users?
126. What is SQL Server index fragmentation?
127. How would you implement pagination efficiently in SQL Server?

**Practical SQL challenge:** Suppose `PropertyBalanceDetail` contains multiple valuation records for each `PropertyId`. Write a query to retrieve only the latest valuation record for each property, considering the highest valuation date and then the highest ID when dates are equal.

---

# Part 4 – Software Architecture and Design Patterns

## 8. SOLID principles

128. Explain all five SOLID principles with real-world C# examples.
129. What is the Single Responsibility Principle?
130. What is the Open/Closed Principle?
131. What is the Liskov Substitution Principle?
132. What is the Interface Segregation Principle?
133. What is the Dependency Inversion Principle?
134. How do you identify a violation of SOLID principles in an existing application?
135. How would you refactor a large controller containing 2,000 lines of code?

## 9. Design patterns

136. Explain Repository Pattern.
137. What is Unit of Work?
138. What is the difference between Repository and Unit of Work?
139. Explain Factory Pattern with an example.
140. What is Abstract Factory?
141. Explain Strategy Pattern.
142. Explain Singleton Pattern and its potential problems.
143. What is the Decorator Pattern?
144. Explain Observer Pattern.
145. What is the Mediator Pattern?
146. What is CQRS?
147. When would you use Specification Pattern?
148. What is the difference between Dependency Injection and Service Locator?
149. Is Repository Pattern always necessary when using Entity Framework?
150. How would you implement a notification system using design patterns?

## 10. Clean Architecture and enterprise architecture

151. Explain Clean Architecture.
152. What are the responsibilities of Domain, Application, Infrastructure, and Presentation layers?
153. Why should the Domain layer not depend on Infrastructure?
154. What is the Dependency Rule?
155. What is the difference between layered architecture and Clean Architecture?
156. What is a modular monolith?
157. What are microservices?
158. When would you choose a modular monolith over microservices?
159. How do you manage transactions across multiple services?
160. What is Domain-Driven Design (DDD)?
161. Explain entities, value objects, aggregates, and aggregate roots.
162. What is a bounded context?
163. What is the difference between domain services and application services?
164. How would you structure a large banking application to support multiple development teams?

## 33. Architecture styles and approaches

Questions 398–416 were added after the original guide, so they continue the overall numbering.

398. What are architecture characteristics (quality attributes), and how do they drive architectural decisions?
399. What are the main software architecture styles, and how do you choose between them?
400. What is the difference between a monolith, a distributed monolith, and microservices?
401. Explain Hexagonal Architecture (Ports and Adapters) and Onion Architecture. How do they relate to Clean Architecture?
402. What is Vertical Slice Architecture, and how does it compare with Clean Architecture?
403. What is Service-Oriented Architecture (SOA), and how does it differ from microservices?
404. What is event-driven architecture? Explain choreography versus orchestration.
405. What is Event Sourcing, and when would you combine it with CQRS?
406. What is the microkernel (plug-in) architecture? Where would you use it in an enterprise application?
407. What is serverless architecture, and when is it a good or poor fit?
408. What is an API gateway? What is the Backend for Frontend (BFF) pattern?
409. Explain resilience patterns: retry, timeout, circuit breaker, bulkhead, and fallback.
410. What is a service mesh, and what is the sidecar pattern?
411. How do you decompose a system into microservices and decide service boundaries and data ownership?
412. What is the Strangler Fig pattern, and how would you use it to modernize a legacy application?
413. What is the Twelve-Factor App methodology, and what does cloud-native mean?
414. What are Architecture Decision Records (ADRs)? How do you document an architecture, for example with the C4 model?
415. What is Conway's Law, and how does team structure affect architecture?
416. What is multi-tenant architecture, and what are the options for isolating tenants' data?

---

# Part 5 – REST APIs and Integration

## 11. REST API development

165. What makes an API RESTful?
166. Explain GET, POST, PUT, PATCH, and DELETE.
167. What is idempotency?
168. What are the differences between HTTP status codes 200, 201, 204, 400, 401, 403, 404, 409, and 500?
169. How do you implement API versioning?
170. How do you secure an API?
171. What is the difference between JWT and API key authentication?
172. How do you implement request validation?
173. What is rate limiting?
174. How do you handle API timeouts?
175. What is retry with exponential backoff?
176. How do you prevent duplicate API requests?
177. How would you implement pagination, filtering, and sorting?
178. How do you handle large file uploads?
179. How would you design a generic API response structure?
180. How would you log incoming requests and outgoing responses without exposing sensitive data?

## 12. Integration and distributed systems

181. What is the difference between synchronous and asynchronous communication?
182. What is RabbitMQ?
183. What is a message broker?
184. What is MassTransit?
185. What is the difference between a queue and a topic?
186. What happens if a consumer fails while processing a message?
187. What is a dead-letter queue?
188. How do you ensure messages are not processed twice?
189. What is the Outbox Pattern?
190. What is eventual consistency?
191. How do you handle partial failure in a multi-step business workflow?
192. What is the Saga Pattern?
193. How would you integrate two independently deployed .NET applications?
194. How would you design a reliable integration between a loan-management system and an external banking system?

---

# Part 6 – Banking and Financial Software Scenarios

These questions connect technical knowledge to financial and loan-management application development.

## 13. Loan management system

195. How would you design a loan origination workflow?
196. How would you model Customer, Loan, LoanFacility, Collateral, and Valuation entities?
197. How would you ensure that a loan cannot be approved without mandatory documentation?
198. How would you implement loan approval workflows with multiple approval levels?
199. How would you maintain an audit trail for every change made to a loan?
200. How would you implement role-based permissions for branch users, credit officers, and administrators?
201. How would you prevent unauthorized users from viewing another branch's loan records?
202. How would you handle changes to loan information after approval?
203. How would you maintain historical versions of loan information?
204. How would you design a loan status tracking system?
205. How would you handle failed transactions when creating a loan with customer, collateral, and facility information?

## 14. Property and collateral management

206. How would you design a database for land and building collateral?
207. How would you establish relationships between LoanEntry, Property, PropertyOwner, and Valuation?
208. A property can be associated with multiple loans. How would you model this relationship?
209. How would you prevent duplicate property records?
210. How would you match two properties based on Kitta Number, Malpot Name, and owner details?
211. How would you handle properties having multiple owners?
212. How would you calculate the allocated fair market value for each property owner?
213. How would you handle a property having multiple valuation records?
214. How would you retrieve the latest valuation for a particular property?
215. How would you prevent two users from simultaneously changing collateral allocation?
216. How would you maintain historical property ownership and valuation records?
217. How would you implement soft deletion without breaking historical financial records?

## 15. Financial calculations and workflow reliability

218. How do you handle decimal precision in financial applications?
219. Why should you avoid using `float` or `double` for financial calculations?
220. How would you implement transaction-safe financial calculations?
221. What is the difference between a database transaction and a business transaction?
222. How would you prevent duplicate financial transactions?
223. How would you implement an approval workflow with multiple stages?
224. How would you maintain workflow history?
225. How would you implement automated reminders for overdue financial activities?
226. How would you implement a background job for periodic loan calculations?
227. How would you ensure that a scheduled job does not process the same loan twice?
228. How would you troubleshoot a financial calculation that produces different results in different application environments?

---

# Part 7 – Performance Optimization and Production Troubleshooting

## 16. Backend performance

229. An API takes 10 seconds to respond. How would you investigate the problem?
230. How do you identify slow database queries?
231. What is caching?
232. Explain In-Memory Cache and Distributed Cache.
233. What is Redis?
234. What is cache invalidation?
235. How do you prevent cache stampedes?
236. How would you optimize an application that loads thousands of records?
237. What is pagination, and why is it important?
238. How do you avoid unnecessary database calls?
239. What is connection pooling?
240. How do you identify memory leaks in .NET applications?
241. What is `IDisposable`?
242. Explain the difference between `using` and `await using`.
243. What is garbage collection pressure?
244. How would you optimize a high-traffic ASP.NET application?

## 17. Frontend and browser performance

245. What happens internally when you execute `$('#container').load(url)`?
246. Why might an AJAX request complete quickly while the page still takes several seconds to become usable?
247. What is the difference between document ready and window load?
248. How would you avoid multiple AJAX requests being triggered simultaneously?
249. What is event delegation in jQuery?
250. What is the difference between `.on()`, `.click()`, and `.delegate()`?
251. How would you debug a JavaScript function that is undefined even though its script file is included?
252. How would you optimize a page containing multiple DataGrids and Select2 controls?
253. What is the difference between client-side and server-side pagination?
254. How do you prevent memory leaks caused by event handlers?
255. How would you improve Largest Contentful Paint (LCP) on a complex MVC page?

## 18. Debugging and production support

256. A feature works locally but fails in production. How do you investigate?
257. How do you troubleshoot an intermittent `NullReferenceException`?
258. How do you investigate SQL timeout exceptions?
259. How would you identify whether an issue is in the frontend, backend, or database?
260. How do you implement centralized exception logging?
261. How would you troubleshoot a deadlock occurring only during peak hours?
262. How do you investigate high CPU usage in an IIS-hosted .NET application?
263. What would you do if an application suddenly started returning HTTP 500?
264. How do you safely deploy a database schema change to a production system?
265. How would you roll back a faulty deployment?

---

# Part 8 – Testing, Security and DevOps

## 19. Software testing

266. What is the difference between unit testing and integration testing?
267. What is xUnit?
268. What is mocking?
269. What is Moq?
270. What is the difference between a mock, stub, and fake?
271. How would you unit-test a service that depends on a repository?
272. How do you test an API endpoint?
273. What is test-driven development?
274. What is code coverage?
275. How would you test a financial calculation service?

## 20. Application security

276. Explain SQL Injection and how to prevent it.
277. What is Cross-Site Scripting (XSS)?
278. What is Cross-Site Request Forgery (CSRF)?
279. How should passwords be stored?
280. What is the difference between hashing and encryption?
281. How do you secure sensitive application configuration?
282. How do you prevent unauthorized access to REST APIs?
283. What are refresh-token rotation and token revocation?
284. How do you protect sensitive financial data in logs?
285. How would you implement audit logging for sensitive operations?

## 21. Git, deployment and DevOps

286. Explain Git merge and rebase.
287. What is the difference between Git merge and cherry-pick?
288. How do you resolve merge conflicts?
289. What is CI/CD?
290. How would you implement a CI/CD pipeline for an ASP.NET Core application?
291. What is Docker?
292. What is the difference between a Docker image and container?
293. How do you deploy an ASP.NET application to IIS?
294. What are environment-specific configurations?
295. How do you manage database migrations during deployment?

---

# Part 9 – Senior Developer and Leadership Questions

## 22. Code quality and team leadership

296. How do you review code submitted by junior developers?
297. What do you consider when deciding whether code is maintainable?
298. How do you handle disagreements about technical implementation?
299. How do you estimate development tasks?
300. How do you break down a large feature into smaller development tasks?
301. How do you identify technical debt?
302. How do you convince management to invest time in refactoring?
303. How do you handle urgent production bugs while working on planned features?
304. How do you ensure consistency across a large development team?
305. Have you ever disagreed with a technical decision? How did you handle it?
306. How would you mentor a junior developer struggling with debugging?
307. How would you take ownership of an unfamiliar legacy application?
308. How do you balance delivery speed with code quality?

## 23. Experience-based HR and technical questions

309. Tell me about yourself.
310. Walk me through your professional journey from Crystal Solution to Asteroid Venture.
311. What are your primary responsibilities at Asteroid Venture?
312. Describe the architecture of the financial application you currently work on.
313. What was the most technically challenging feature you developed?
314. Describe a difficult production issue you resolved.
315. Have you significantly contributed to modernizing legacy applications?
316. What improvements have you introduced to existing applications?
317. How do you handle complex business requirements?
318. Have you mentored junior developers?
319. What is your strongest technical skill?
320. Which area of .NET development do you want to improve?
321. Why do you consider yourself a senior developer?
322. Why are you looking for a new opportunity?
323. What would you do if you joined our company and found that the existing codebase was poorly structured?
324. What would your first 30 days look like as a senior developer?

---

# Part 10 – Practical Coding Challenges

Practise these exercises by writing working code and explaining your solution.

| No. | Coding challenge | Difficulty |
|---|---|---|
| 1 | Find duplicate records in a collection using LINQ | Medium |
| 2 | Find the second-highest salary using SQL and LINQ | Medium |
| 3 | Retrieve the latest record for each customer | Medium |
| 4 | Implement pagination with filtering and sorting | Medium |
| 5 | Build a generic repository using C# generics | Medium |
| 6 | Implement a thread-safe Singleton | Medium |
| 7 | Implement custom middleware in ASP.NET Core | Hard |
| 8 | Build a JWT authentication API | Hard |
| 9 | Implement a transaction-safe money transfer | Hard |
| 10 | Implement optimistic concurrency using SQL Server | Hard |
| 11 | Build a background processing service | Hard |
| 12 | Implement a caching mechanism using Redis | Hard |
| 13 | Build a generic exception-handling mechanism | Medium |
| 14 | Optimize a slow SQL query using execution plans | Hard |
| 15 | Design an API with idempotency support | Hard |

---

# Part 11 – Real-World System Design Exercises

## Exercise 1: Design a Banking Loan Management System

Design a system containing:

- Customer management
- Loan origination
- Loan approval workflow
- Collateral and property management
- Valuation management
- Loan facility management
- Audit history
- Role-based permissions

**Interviewer follow-up:** How would you ensure data consistency when a loan has multiple collateral records?

## Exercise 2: Modernize a Legacy ASP.NET MVC Application

You inherit a large ASP.NET MVC 5 application using EF6, EDMX, SQL Server, and jQuery.

Explain:

- How you would assess the existing architecture.
- How you would identify technical debt.
- How you would migrate functionality to ASP.NET Core.
- How you would maintain backward compatibility.
- How you would test the migration.
- How you would deploy without disrupting existing users.

## Exercise 3: Design a High-Traffic REST API

Design an API supporting thousands of concurrent users.

Discuss:

- Authentication and authorization.
- Database optimization.
- Caching.
- Rate limiting.
- Asynchronous processing.
- Logging and monitoring.
- Horizontal scaling.

## Exercise 4: Design a Multi-Step Financial Workflow

A single request must create a customer, customer documents, loan, collateral, and loan facility.

What happens if the first four steps succeed but the final step fails?

Discuss transactions, idempotency, retries, workflow state, compensation, and recovery.

---

# Part 12 – React.js

## 24. React fundamentals and rendering

325. What is React, and how do the virtual DOM and reconciliation work?
326. What is JSX, and what does it compile to?
327. What is the difference between props and state?
328. Explain the render phase and the commit phase. What triggers a re-render?
329. Why are keys important when rendering lists?
330. What are controlled and uncontrolled components?
331. What is the difference between function components and class components?
332. How does event handling work in React?
333. What is lifting state up, and when would you use composition instead of prop drilling?

## 25. Hooks

334. Explain `useState` and how React batches state updates.
335. Explain `useEffect`: dependencies, cleanup, and common mistakes.
336. What is the difference between `useEffect` and `useLayoutEffect`?
337. When should you use `useMemo` and `useCallback`?
338. What is `useRef`, and when would you use it?
339. Explain `useReducer`. When would you prefer it over `useState`?
340. What is the Context API, and what are its performance pitfalls?
341. How do you write a custom hook? Give an example.
342. What are the Rules of Hooks, and why do they exist?

## 26. State management and data fetching

343. How do you decide between local state, Context, and a state-management library such as Redux Toolkit or Zustand?
344. Explain Redux Toolkit: store, slices, reducers, and middleware.
345. What is the difference between server state and client state? How does TanStack Query help?
346. How would you call an ASP.NET Core API from React, including loading, error, and cancellation handling?
347. How do you handle forms and validation in React?
348. How do you avoid race conditions when fetching data in effects?

## 27. Performance

349. What causes unnecessary re-renders, and how do you find and fix them?
350. What is `React.memo`, and when does it not help?
351. How do you render very large lists efficiently?
352. Explain code splitting and lazy loading with `React.lazy` and `Suspense`.
353. What are `useTransition` and `useDeferredValue`, and what problem do they solve?
354. How would you measure and improve the performance of a slow React page?

## 28. Architecture, routing, and modern React

355. How would you structure a large React application?
356. How does client-side routing work with React Router? How do you implement protected routes?
357. How do you use TypeScript effectively with React components and hooks?
358. What are error boundaries, and which errors do they not catch?
359. What is the difference between client-side rendering, server-side rendering, and static generation? When would you use Next.js?
360. What are React Server Components, and how do they differ from server-side rendering?
361. What changed in React 18 and React 19?

## 29. Security, testing, and integration with ASP.NET Core

362. How do you secure a React SPA that calls an ASP.NET Core API?
363. How does React protect against XSS, and when are you still vulnerable?
364. How do you handle CORS and environment configuration for a React app that calls an ASP.NET Core API?
365. How do you test React components?
366. How would you build and deploy a React app alongside an ASP.NET Core backend?
367. How do you make a React application accessible?
368. How would you migrate a jQuery or Razor-based MVC page to React incrementally?

**Practical scenario:** Build a loan repayment schedule screen in React that loads data from an ASP.NET Core API, supports filtering and paging, and shows loading, empty, and error states. How would you design and implement it?

---

# Part 13 – Databases: SQL and NoSQL

Part 3 covers Entity Framework and SQL Server query performance. This Part covers database design, SQL beyond performance tuning, database operations, and NoSQL databases.

## 30. Database design and SQL fundamentals

369. What is normalization? Explain 1NF, 2NF, and 3NF, and when you would denormalize.
370. What is the difference between a primary key, a unique key, a surrogate key, and a natural key?
371. What are the ACID properties of a transaction?
372. Which data types would you use to store money, dates, and identifiers in SQL Server, and why?
373. How does SQL handle `NULL` values, and what are common `NULL`-related bugs?
374. What is the difference between `WHERE` and `HAVING`? Explain the logical order in which a query is processed.
375. What is the difference between a subquery, a correlated subquery, `EXISTS`, and `IN`?
376. What is the difference between `UNION` and `UNION ALL`?
377. What are views? When would you use an indexed view?
378. What is the difference between stored procedures and functions, including scalar, inline table-valued, and multi-statement functions?

## 31. Advanced SQL and database operations

379. What are triggers, and why should they be used carefully?
380. Explain the `MERGE` statement. How would you implement an upsert safely?
381. Why is set-based SQL preferred over cursors and row-by-row processing?
382. How would you write a search query with many optional filters that is both safe and efficient?
383. How would you keep an audit history of changes to financial records?
384. What is table partitioning, and when does it help?
385. Explain SQL Server backup types and recovery models. What are RPO and RTO?
386. What high-availability and disaster-recovery options does SQL Server offer?
387. How do you deploy database schema changes safely?
388. What is the difference between OLTP and OLAP? How would you handle heavy reporting on a busy transactional database?

## 32. NoSQL databases

389. What is NoSQL? Explain document, key-value, wide-column, and graph databases.
390. When would you choose a NoSQL database over a relational database, especially in a financial application?
391. Explain the CAP theorem and eventual consistency.
392. How do you model data in a document database such as MongoDB? When do you embed and when do you reference?
393. How do indexing and querying work in MongoDB?
394. What is a partition key in Azure Cosmos DB, and how do you choose one?
395. Beyond caching, what can Redis be used for?
396. How do you use MongoDB from .NET, and how are transactions and concurrency handled in NoSQL databases?
397. What is polyglot persistence? How would you keep data consistent between SQL Server and a NoSQL store?

**Practical database design challenge:** Design the database schema for a loan repayment system with customers, loans, repayment schedules, payments, and an audit trail. Explain your keys, constraints, indexes, and data types, and write a query that lists overdue installments with the days overdue and the outstanding amount.

---

# Part 14 – Interactive Interview Practice

Use these questions for mock interview sessions. Answer each one aloud or in writing before moving to the next.

## Mock Interview – Round 1

### Question 1: C# / LINQ
Explain the difference between `IEnumerable` and `IQueryable`. Give an example where choosing the wrong one causes performance problems.

### Question 2: Performance
You have an API that executes five database queries sequentially. How would you investigate and optimize it?

### Question 3: Database / Concurrency
Explain how you would prevent two users from updating the same collateral record simultaneously.

### Question 4: Architecture
Describe the architecture of a banking application you have worked on. Explain the request flow from browser to database.

### Question 5: Modernization
How would you modernize an ASP.NET MVC 5 application without rewriting the entire system?

### Question 6: Troubleshooting
A production API is intermittently returning HTTP 500. Explain your investigation process.

### Question 7: Architecture
Explain SOLID principles using examples from an actual enterprise application.

### Question 8: System Design
How would you design a reliable loan approval workflow involving multiple departments?

### Question 9: C# / Concurrency
Explain async/await, thread pool usage, and how deadlocks can occur in .NET.

### Question 10: SQL Server
A SQL query takes 15 seconds with 2 million records. Walk through your optimization process.

**What the interviewer expects:** Explain the concept, give a practical example, discuss trade-offs, and connect it to an enterprise application you have worked on.

---

# Part 15 – Recommended Preparation Strategy

## Study priority

| Priority | Subject | Preparation focus |
|---|---|---|
| 1 | Advanced C# | Async, memory, collections, LINQ |
| 2 | SQL Server | Indexes, execution plans, transactions |
| 3 | ASP.NET Core | Middleware, DI, authentication |
| 4 | EF6 / EF Core | Tracking, queries, performance |
| 5 | Architecture | SOLID, Clean Architecture, patterns |
| 6 | System Design | Scalability, concurrency, reliability |
| 7 | Banking domain | Loan, collateral, valuation workflows |
| 8 | Production support | Debugging and performance |
| 9 | API development | Security, integration, versioning |
| 10 | Leadership | Code review, mentoring, ownership |

## Suggested 30-day study plan

| Days | Focus | Expected output |
|---|---|---|
| 1–3 | C# fundamentals and advanced concepts | Explain advanced C# with examples |
| 4–5 | Async, multithreading, LINQ | Solve concurrency and LINQ exercises |
| 6–8 | ASP.NET MVC and ASP.NET Core | Explain request pipeline and DI |
| 9–11 | EF6, EF Core and SQL Server | Write and optimize SQL queries |
| 12–14 | SOLID and design patterns | Refactor sample code |
| 15–17 | Clean Architecture and API design | Design a maintainable API |
| 18–20 | Banking application scenarios | Design a loan workflow |
| 21–22 | Performance and troubleshooting | Diagnose sample production problems |
| 23–24 | Testing and security | Write tests and secure endpoints |
| 25–26 | Git, deployment and DevOps | Explain deployment workflow |
| 27–28 | System design | Complete two architecture exercises |
| 29–30 | Mock interviews | Practise technical and HR rounds |

---

# Part 16 – Your Three Most Important Experience Stories

Your strongest interview advantage is your experience working on actual enterprise financial software, not simply knowing C# syntax.

Prepare to explain these three areas in depth:

## 1. LOAMS / XmartCredit – Asteroid Venture

Be ready to explain:

- The application's architecture.
- Your responsibilities and ownership.
- Complex business workflows.
- Database interactions and relationships.
- Production troubleshooting.
- Performance improvements.
- Technical decisions and their alternatives.

## 2. ERP Development – Crystal Solution

Be ready to explain:

- The ERP modules you developed.
- How you translated business requirements into software.
- How you maintained existing functionality.
- How you collaborated with other developers.
- Difficult technical challenges.

## 3. Application Modernization

Be ready to explain:

- How you assess existing applications.
- How you refactor legacy code.
- How you improve database operations.
- How you introduce better development practices.
- How you maintain backward compatibility.

**Important:** Be prepared for follow-up questions such as:

- Why did you choose that approach?
- What alternatives did you consider?
- What happens if it fails?
- How would you test it?
- How would you scale it?
- What would you improve if you implemented it again?

## Final preparation advice

Advanced topics such as Redis, RabbitMQ, Clean Architecture, Docker, and MassTransit are included as senior-level preparation topics. Do not present them as professional experience unless you have actually worked with them.

Your goal should be to demonstrate that you can independently design, develop, troubleshoot, optimize, and maintain enterprise .NET applications.

---

**End of Senior .NET Developer Interview Preparation Guide**
