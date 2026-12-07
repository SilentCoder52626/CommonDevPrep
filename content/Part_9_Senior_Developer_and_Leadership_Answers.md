# Part 9 – Senior Developer and Leadership Questions
## Senior .NET Developer Interview Answers

Answers follow questions 296–324 in the original interview preparation guide. This Part is different from Parts 1–8. Interviewers use these questions to judge **judgement, ownership, communication, and honesty**, not recall.

- **Section 22 (296–308)** gives model answers with practical approaches and examples from a loan-management context.
- **Section 23 (309–324)** asks about **your own career**. These answers are **frameworks and model answers with `[placeholders]`**. Replace every placeholder with **real, verifiable details** from your work. The only facts used are those in your preparation guide: about 8 years of experience, ERP development at **Crystal Solution**, financial/loan-management software (**LOAMS / XmartCredit**) at **Asteroid Venture**, the listed technology stack, and mentoring junior developers. Remove anything that is not true for you.

> **Rule from your guide:** do not claim ownership, tools, metrics, or outcomes you cannot substantiate. A modest, specific, true answer beats an impressive vague one, because interviewers follow up with "why?", "what alternatives?", "what happened next?", and "what would you do differently?".

### Topics covered
- Code reviews, maintainability, technical disagreements, estimation, task breakdown
- Technical debt, justifying refactoring, balancing production bugs and planned work
- Team consistency, mentoring, owning legacy applications, speed vs quality
- Self-introduction, career journey, responsibilities, architecture walkthrough
- Challenging features, production incidents, modernization, improvements, complex requirements
- Mentoring, strengths, growth areas, seniority, motivation for change, poor codebases, first 30 days

### Answer technique: STAR + T (for experience questions)
| Step | Content | Time |
|---|---|---|
| **S**ituation | Context: system, team, business impact | 15–20 s |
| **T**ask | Your responsibility | 10 s |
| **A**ction | What **you** did: technical steps, decisions, alternatives considered | 60–90 s (the main part) |
| **R**esult | Outcome, measurable only if you can substantiate it | 15–20 s |
| **+T**akeaway | What you learned / would do differently | 10 s |

Use "I" for your own actions and "we" for team outcomes. Keep most answers to **about 2 minutes**, then let the interviewer dig deeper.

---

## 22. Code quality and team leadership

### 296. How do you review code submitted by junior developers?

**Goals of a review:** correctness, security, maintainability, consistency, and **helping the developer grow**. It is not about showing that the reviewer is clever.

**My approach**

**1. Understand the context first.** Read the ticket and requirements, and run or test the change if it is non-trivial. A review without understanding the requirement only catches style issues.

**2. Review in priority order**
| Priority | What I check | Loan-system examples |
|---|---|---|
| 1. Correctness | Does it meet the requirement and handle edge cases? | Null/optional relationships, rounding, leap-year dates, status transitions |
| 2. Data integrity and security | Transactions, concurrency, validation, authorization, injection, sensitive data in logs | Repayment posted without a transaction; missing branch check; `FromSqlRaw` with concatenation; account number logged |
| 3. Performance | N+1 queries, loading entire tables, missing pagination, sync-over-async | `ToList()` before `Where`, a query inside a loop |
| 4. Design and maintainability | Responsibilities, naming, duplication, testability | Business logic in the controller; 200-line method |
| 5. Tests | Are the important paths tested? | Calculation tests with edge cases |
| 6. Style | Only what tooling doesn't already enforce | Automated by `.editorconfig`, analyzers, `dotnet format` |

**3. Give feedback that teaches**
- **Explain why**, and link to a guideline or example: "This loads all repayments into memory before filtering. With 2 million rows this will time out. Keep it as `IQueryable` and filter in SQL; see the paging helper in `LoanQueries`."
- **Ask questions** rather than issuing commands where appropriate: "What happens if two officers approve this at the same time?"
- **Label severity:** `blocking:` (must fix: bug, security), `suggestion:`, `nit:` (optional). Juniors otherwise treat every comment as equally important.
- **Acknowledge good work** specifically ("nice use of a projection here").
- Keep review comments about the **code, not the person**.

**4. Know when to switch channels.** If there are many comments or a design misunderstanding, **pair** for 20–30 minutes instead of writing 25 comments. Large structural problems are best caught **before** coding through a short design discussion.

**5. Keep reviews flowing:** review promptly (within a day), encourage **small PRs**, and approve with minor suggestions rather than blocking on preferences.

**6. Turn recurring issues into improvements:** a checklist, an analyzer rule, a shared helper, or a short team session ("how we do pagination", "how we write EF queries").

**Model closing line:** "My aim is that after a few months, the junior developer catches these issues themselves, so my reviews get shorter."

---

### 297. What do you consider when deciding whether code is maintainable?

**Maintainable code is code that another developer can understand, change, and verify safely and quickly.** I look at:

| Aspect | Questions I ask |
|---|---|
| **Readability** | Do names express business intent (`ApplyRepayment`, `IsOverdue`)? Can I follow the flow without jumping across 10 files? |
| **Single responsibility / cohesion** | Does each class/method have one reason to change? Are controllers thin? |
| **Coupling** | Can I change one part without breaking unrelated parts? Are dependencies injected and abstracted where change is likely? |
| **Simplicity** | Is it the simplest solution that works? Over-engineering (unneeded abstractions, generic repositories over EF) also hurts maintainability |
| **Duplication** | Are business rules defined once (rounding, overdue definition, permission checks)? |
| **Testability and tests** | Can the logic be tested without a database or UI? Do tests exist for critical paths? |
| **Consistency** | Does it follow the conventions of the codebase (structure, error handling, logging, naming)? |
| **Error handling and observability** | Are failures handled deliberately and logged with context? Can production problems be diagnosed? |
| **Explicit business rules** | Are rules visible in the domain (`loan.Approve()`) rather than hidden in SQL triggers, UI scripts, and magic numbers (`status == 7`)? |
| **Size and complexity** | Method length, cyclomatic/cognitive complexity, deep nesting |
| **Documentation where needed** | Comments explain *why* (regulatory rule, workaround), not *what*; ADRs for important decisions |

**Practical signals:** how long it takes a new developer to make a safe change; how often changes in one area cause regressions elsewhere (shotgun surgery); merge conflicts in the same large files; and fear of touching certain modules. Tools such as SonarQube metrics, code coverage of changed code, and Git hotspot analysis (Part 4, Q134) support the judgement, but they don't replace it.

**Senior nuance:** maintainability is **contextual**. A one-off data fix script can be simple. A core interest calculation used for 10 years deserves careful design and exhaustive tests.

---

### 298. How do you handle disagreements about technical implementation?

**Principles:** focus on the **problem and the goals**, not on winning; use **evidence**; decide in a **reasonable time**; and **commit** once decided.

**My approach**
1. **Understand the other view fully.** Restate it ("So your concern is that a message queue adds operational overhead we can't support yet?"). Many disagreements are really about different assumptions or priorities.
2. **Agree on criteria:** correctness, data integrity, performance, delivery time, team skills, maintainability, cost, risk. In a banking system, data integrity and auditability usually rank highest.
3. **Compare options against the criteria**, with evidence where possible: a quick prototype or spike, a benchmark, a query plan, documentation, or experience from production incidents.
4. **Look for a combined solution or an incremental path** ("start with an outbox table and a background worker; introduce a broker when volume requires it").
5. **If still unresolved, escalate constructively** to the tech lead or architect with a short written summary of options and trade-offs. Record the decision (an ADR) so it isn't re-argued later.
6. **Disagree and commit:** once decided, support the decision fully, and revisit only if new evidence appears.

**Example (generic, adapt to a real case):**
> "A colleague wanted to calculate the repayment schedule in JavaScript for faster UI response. My concern was precision (JavaScript numbers are doubles) and having two implementations of a financial calculation. We agreed to keep the official calculation on the server with `decimal`, and added a lightweight API call for the preview, debounced, so the UI stayed responsive. The criteria we agreed on, correctness and a single source of truth, made the decision straightforward."

**What interviewers look for:** respect, listening, evidence-based reasoning, and the ability to move forward, including accepting that you were wrong when the evidence says so.

---

### 299. How do you estimate development tasks?

**1. Understand the work before estimating**
- Clarify requirements, acceptance criteria, and edge cases with the business analyst or product owner. Many estimation errors come from unclear scope.
- Identify **unknowns and risks**: legacy code you haven't touched, external integrations, data migration, performance requirements, approvals or regulatory review.

**2. Break it down** (Q300) into tasks of about **half a day to two days** each, and estimate each one. Small tasks are easier to estimate accurately.

**3. Include all the work, not just coding**
| Often forgotten | Example |
|---|---|
| Analysis and design | Reading legacy code, data model changes, discussions |
| Database work | Scripts, migrations, indexes, data backfill |
| Tests | Unit and integration tests, test data |
| Code review and rework | Review rounds |
| Integration | External APIs, environments, credentials, firewall requests |
| Deployment | Scripts, configuration, UAT support, release notes |
| Uncertainty buffer | Proportional to risk |

**4. Use comparison and ranges**
- Compare with **similar past work** (actual time, not the original estimate).
- Give **ranges with confidence** for uncertain work ("3–5 days; the main uncertainty is the core banking API behaviour, which I can confirm with a one-day spike").
- Use a **time-boxed spike** for major unknowns, then re-estimate.
- In Scrum teams, use story points and planning poker for relative sizing. Velocity converts points to delivery forecasts.

**5. Communicate and track**
- State **assumptions** explicitly ("assumes the existing approval workflow can be reused").
- **Raise risks early** when actual progress diverges. Don't wait until the deadline.
- Compare estimates with actuals afterwards to improve.

**Senior point:** estimates are **forecasts, not promises**. When pressured to cut an estimate, negotiate **scope** (deliver the essential part first) or **sequence**, rather than silently cutting quality (tests, validation, error handling).

---

### 300. How do you break down a large feature into smaller development tasks?

**Example feature: "Loan restructuring": change the tenure and rate of an active loan with approval, regenerate the schedule, and notify the customer.**

**1. Understand the end-to-end flow and acceptance criteria** with the business: who initiates, which approvals, effect on the schedule and accounting, documents, reports.

**2. Slice vertically where possible:** each slice delivers working, testable value end to end, rather than "all database work, then all API, then all UI".
| Slice | Delivers |
|---|---|
| 1 | Initiate restructuring request (UI form + API + validation + persistence as `Pending`) |
| 2 | Approval workflow (reuse the existing approval matrix; approve/reject/return) |
| 3 | Schedule regeneration from the effective date (calculation + tests) |
| 4 | Accounting/GL entries and integration |
| 5 | Customer notification + sanction letter document |
| 6 | Reports and audit history views |

**3. Within each slice, list technical tasks:** database changes (tables, migration, indexes); domain logic + unit tests (the calculation has many edge cases); API endpoints + validation + authorization; UI (form, grid, Select2 lookups); integration tests; audit logging; deployment/configuration.

**4. Identify dependencies and risks early**
- Dependencies: the GL mapping from the finance team, the document template from legal, test data.
- Risks: spike first (for example, how the existing schedule generator handles mid-tenure changes).
- **Order** so the riskiest and most foundational work comes first, and parallel work is possible for multiple developers.

**5. Make tasks small and verifiable:** about 0.5–2 days each, each with a clear "done" definition (code, tests, review, deployed to test). Use feature flags to merge incomplete work safely.

**6. Plan the release:** decide which slices form the **minimum releasable version** (perhaps slices 1–3 with manual GL entry at first), and which can follow.

**Why it matters:** small slices give early feedback from users, reduce integration risk, make progress visible, and allow better estimates (Q299).

---

### 301. How do you identify technical debt?

**Technical debt** is the future cost created by design or implementation shortcuts (deliberate or accidental) that make change slower or riskier.

**Sources of evidence**
| Signal | Example |
|---|---|
| **Pain during change** | Simple changes take days; developers avoid certain modules; changes cause regressions elsewhere |
| **Hotspots** | Files that are large, complex, **and** frequently changed (Git history + complexity metrics; Part 4, Q134) |
| **Production incidents** | Repeated bugs in the same area; incidents caused by missing transactions, timeouts, or duplicated logic |
| **Code smells** | 2,000-line controllers, duplicated business rules (rounding in three places), magic numbers, business logic in stored procedures *and* C# *and* JavaScript |
| **Outdated platform** | Unsupported frameworks (.NET Framework 4.5.x, old jQuery with known vulnerabilities, EF versions), libraries with CVEs, manual deployments |
| **Missing safety nets** | No automated tests, no CI, no monitoring, no documentation for critical processes |
| **Data issues** | Missing constraints leading to duplicates or orphans, inconsistent statuses |
| **Team feedback** | Developers' "I'm scared to touch this" list; onboarding time for new developers |
| **Tools** | SonarQube debt ratio and code smells, analyzers, dependency vulnerability scans, code coverage |

**Make it visible and actionable**
- Record debt items in the backlog with **impact** (what it slows down, what risk it creates), **cost to fix**, and **interest** (how often it hurts).
- Prioritize by **business impact × frequency**. Debt in rarely touched code may not be worth paying down.
- Distinguish deliberate, tracked debt ("we hard-coded this product rule for the release; ticket #123 to make it configurable") from accidental mess.

**Senior point:** not all debt must be repaid. The goal is to keep it **visible, intentional, and under control**, and to pay it down where it blocks business goals.

---

### 302. How do you convince management to invest time in refactoring?

**Speak in business terms, not code terms.** Management responds to **risk, cost, speed, and customer impact**, not to "the code is messy".

**1. Connect refactoring to business outcomes**
| Technical problem | Business framing |
|---|---|
| 2,000-line controller with no tests | "Changes to loan approval take about twice as long as similar changes elsewhere and caused [N] production incidents this year" |
| Duplicated interest calculation in SQL and C# | "Customers can get different amounts in statements and screens, causing complaints and reconciliation effort" |
| No automated deployment | "Each release needs [X] hours of manual work after hours and carries risk of configuration errors" |
| Unsupported framework | "Security patches are no longer available, which is an audit and compliance risk" |

**2. Bring evidence:** incident counts, time spent on bug fixes in that area, lead time for changes, support tickets, audit findings, performance complaints. Use **real data from your project**.

**3. Propose small, incremental investment, not a rewrite**
- "Refactor as we go": include refactoring of the touched area in each feature estimate (the boy-scout rule).
- Allocate a fixed capacity (for example 10–20% of each sprint) to the prioritized debt list.
- Tie refactoring to **upcoming features**: "The restructuring feature needs changes in the approval module. Spending 3 extra days to extract the approval logic first will make this feature and the next two cheaper and safer."

**4. Reduce perceived risk:** characterization tests first, small reviewed steps, feature flags, no big-bang rewrite, and clear milestones.

**5. Show results and build trust:** after a refactoring, report the outcome (fewer incidents, faster changes, a performance improvement). Successful small investments make the next request easier.

**Model answer:**
> "I don't ask for 'refactoring time' in the abstract. I identify the area that costs the most, show its impact in incidents or delivery time, and propose a small, measurable improvement linked to a feature the business already wants. Then I report the result."

---

### 303. How do you handle urgent production bugs while working on planned features?

**1. Assess severity and impact quickly**
| Severity | Example | Response |
|---|---|---|
| Critical | Repayments not posting, disbursement failures, data corruption, security incident | Stop planned work, act immediately, inform stakeholders |
| High | A branch cannot generate sanction letters; workaround exists | Fix within the day/next release |
| Medium/low | A report column misaligned | Schedule into normal work |

Not every "urgent" request is urgent. Clarify impact (how many users or transactions, any financial or regulatory exposure, a workaround?) with the reporter or support.

**2. For a real production issue**
- **Stabilize first:** mitigate (rollback, feature flag, workaround, data correction with approval) before a perfect fix.
- Investigate with evidence (logs, correlation IDs, data) (Part 7, Q256–Q263).
- Fix on a **hotfix branch** from the production version. Get a review even under pressure (pair review for speed), test, and deploy through the pipeline. Merge the fix back to the main/development branch (or cherry-pick, Part 8 Q287).
- Communicate status at regular intervals.

**3. Protect the planned work transparently**
- **Commit or stash** in-progress feature work cleanly (`git stash` or a WIP commit on the feature branch). Never mix hotfix and feature changes.
- **Tell the team and product owner** that the feature timeline is affected, and by how much. Re-plan rather than silently working nights.
- If interruptions are frequent, propose a structural solution: a rotating **support/on-call role** each sprint, capacity reserved for unplanned work, or root-cause work to reduce recurring incidents.

**4. Follow up:** a root-cause analysis and preventive actions (tests, monitoring, validation) so the same issue doesn't return.

---

### 304. How do you ensure consistency across a large development team?

**Make the right way the easy way, through automation, shared building blocks, and communication.**

| Mechanism | Examples |
|---|---|
| **Automated standards** | `.editorconfig`, Roslyn/.NET analyzers, StyleCop/Sonar rules as build warnings or errors, `dotnet format` in CI, `Directory.Build.props` for common settings (nullable, warnings-as-errors) |
| **Templates and shared libraries** | Project/solution templates, shared packages for logging, exception handling, `Result` types, pagination, auditing, HTTP clients with resilience |
| **Architecture rules** | Documented layering; architecture tests (NetArchTest) in CI (Part 4, Q154) |
| **Code reviews** | Required reviews, CODEOWNERS for critical modules, review checklists |
| **Documentation** | Coding guidelines (short, with examples), ADRs, a "how we do X" wiki (EF queries, API conventions, error codes, logging) |
| **API and data conventions** | OpenAPI standards, naming, versioning, error format (ProblemDetails), database naming and migration rules |
| **Knowledge sharing** | Short tech talks, pairing, demos of patterns, onboarding guides |
| **Reference implementations** | One well-built feature that others copy (the "golden path") |
| **CI/CD gates** | Build, tests, coverage on new code, security scans must pass |

**Balance:** standardize what matters (security, data access patterns, error handling, logging, API contracts), and leave reasonable freedom elsewhere. Review the standards periodically with the team, so they stay owned by the team rather than imposed.

**Legacy context:** in older codebases, apply standards to **new and changed code** first, rather than reformatting everything at once (which creates huge diffs and merge conflicts).

---

### 305. Have you ever disagreed with a technical decision? How did you handle it?

This is a **behavioural question**: answer with a **real** example using STAR. The interviewer wants to see **professional disagreement**: raising concerns with evidence, respecting the decision process, and committing.

**Framework**
1. **Situation:** the decision and why it mattered (keep it neutral; don't criticize people).
2. **Your concern:** the technical risk you saw (data integrity, performance, maintainability, security).
3. **What you did:** gathered evidence, proposed alternatives, discussed openly with the decision-maker, and suggested a test or spike.
4. **Outcome:** decision changed, compromise reached, or you committed to the original decision (all are acceptable answers).
5. **Learning:** for example, "raise concerns early, with data" or "I underestimated the delivery constraint".

**Model answer structure (replace with your real case):**
> "**[Situation]** In LOAMS/XmartCredit, the team planned to [decision, e.g. store a calculated value / add a feature directly in an existing large module / skip a database constraint] to meet a release date.
> **[Concern]** I was concerned that [specific risk, e.g. values could become inconsistent with the source data / duplicate records could be created].
> **[Action]** I [prepared a small example or query showing the risk / estimated the extra effort for the alternative] and discussed it with [the tech lead/manager]. I proposed [alternative or compromise, e.g. adding the constraint now and doing the refactoring in the next sprint].
> **[Result]** [What was decided and what happened, honestly.]
> **[Learning]** [What you took from it.]"

**Avoid:** examples where you were simply "right" and others "wrong", blaming, or stories where you went ahead against the decision without agreement.

---

### 306. How would you mentor a junior developer struggling with debugging?

**Goal:** teach a **repeatable method** and build independence, not solve the bug for them.

**1. Observe first:** ask them to walk me through what they have tried. Often the gap is method (random changes, not reading the error) rather than knowledge.

**2. Teach a systematic debugging process**
1. **Read the error and stack trace completely.** Identify the exact line and the first relevant frame in *our* code.
2. **Reproduce reliably**, with the smallest input that fails.
3. **Form a hypothesis**, then **test it** (breakpoint, log, query) instead of changing code randomly.
4. **Divide and conquer:** frontend vs API vs database (Part 7, Q259). Comment out or isolate parts. Use `git bisect` for regressions.
5. **Fix the root cause**, then add a test for it.

**3. Teach the tools by pairing, with them driving**
- Visual Studio: breakpoints, **conditional breakpoints**, watch/immediate windows, call stack, "break on exception" settings, data tips, the Diagnostic Tools window.
- Browser DevTools: Network (status, payload, timing), Console, Sources breakpoints.
- SQL: running the generated query (EF `ToQueryString()`/logging) in SSMS, execution plans.
- Logs: searching by correlation ID in the log platform.

**4. Use guiding questions instead of answers:** "What does the stack trace tell you?", "What value did you expect here, and what is it?", "How can we check whether the API returned the right data before the UI received it?"

**5. Build habits and confidence**
- A **time box**: try for 30–60 minutes using the method, then ask, with notes on what has been tried. That avoids both stuck-for-days and asking immediately.
- After resolution, a short **retrospective**: what was the cause, which step would have found it fastest?
- Share **bug write-ups** in the team, and gradually give them production-support tasks with backup.
- Acknowledge progress. Debugging confidence grows from small successes.

**Model closing:** "Within a few weeks, the goal is that they come to me with a hypothesis and evidence rather than just 'it doesn't work'."

---

### 307. How would you take ownership of an unfamiliar legacy application?

**Approach: understand → stabilize → improve, safely.**

**Weeks 1–2: understand**
- **Business first:** what the application does, who uses it, critical flows (for example loan application → approval → disbursement → repayment), peak periods (month end), and what "broken" costs.
- **Get it running locally** and in test. Document every setup step, which often reveals undocumented dependencies.
- **Map the architecture:** projects, layers, database (key tables, stored procedures, jobs), integrations, configuration, and deployment process. Draw a simple diagram.
- **Read the code along critical paths**, guided by debugging real requests, not reading files top to bottom.
- **Talk to people:** previous developers, support staff, key users, DBAs. Collect known issues and "don't touch this" areas.
- **Review history:** Git log, past incidents, open bugs, and the support ticket backlog.

**Weeks 2–4: stabilize and create safety nets**
- Ensure **logging, monitoring, and alerts** exist for critical flows.
- Ensure a **repeatable build and deployment** (scripted, ideally in CI) and **backups/rollback** procedures.
- Add **characterization tests** around critical logic before changing it.
- Handle quick wins that reduce risk: obvious performance issues, missing indexes, unhandled exceptions, outdated vulnerable packages (carefully).

**Ongoing: improve incrementally**
- Maintain a prioritized **technical debt list** (Q301), and refactor along with feature work (Q302).
- **Document as you learn:** runbooks for common support tasks, an architecture overview, setup guides, so the team is no longer dependent on a single person.
- Make changes in small, reviewed, tested steps. Avoid a rewrite until you understand why the system is the way it is.

**Mindset:** assume earlier decisions had reasons (constraints, deadlines). Learn them before judging, and respect users who depend on the current behaviour, including its quirks.

If you have done this for real (for example, picking up an existing module of LOAMS/XmartCredit or the ERP), tell it as a short story using this structure.

---

### 308. How do you balance delivery speed with code quality?

**Short answer:** quality is what makes sustained speed possible. I adjust **how much** quality investment based on **risk and lifespan**, but never compromise on correctness, security, or data integrity.

**1. Non-negotiables (especially in financial software)**
- Correct calculations and rounding, transactional integrity, authorization and branch scoping, input validation, audit trails, no sensitive data exposure, and tests for financial logic.

**2. Flexible areas (decide consciously)**
- Elegant abstractions, broad refactoring, full test coverage of trivial code, perfect UI polish. These can be deferred when time is tight.

**3. Practices that give speed *and* quality**
- Small increments and vertical slices (Q300), so value is delivered early with less risk.
- Automation: CI, analyzers, formatting, test suites, deployment pipelines. Quality checks then cost little time.
- Reusable building blocks and conventions (Q304).
- Code review focused on what matters (Q296).

**4. When a shortcut is necessary**
- Make it **explicit and agreed** with the product owner or lead, not hidden.
- **Contain it** (isolate the hack behind an interface or in one place).
- **Record it** as tracked technical debt with a plan to address it (Q301).
- Example: "To meet the regulatory deadline, we generated the report with a stored procedure and manual export, and created a ticket to integrate it properly into the reporting module next sprint."

**5. Consider the lifespan and risk of the code:** a throw-away data migration script needs less structure than the interest accrual engine that will run for a decade.

**Model closing:** "I'd rather deliver a smaller, correct feature on time than a complete but fragile one. In banking, the cost of a bug in production is far higher than a few extra days."

---

## 23. Experience-based HR and technical questions

> **How to use this section:** each answer gives (1) **what the interviewer is assessing**, (2) a **structure**, (3) a **model answer with `[placeholders]`**, and (4) **pitfalls**. Write your final version in your own words, using only facts you can explain in detail. Practise aloud and time yourself.

### 309. Tell me about yourself.

**Assessing:** communication, relevance to the role, and a clear professional identity. Your first 2 minutes set the tone.

**Structure (present → past → future, ~90–120 seconds):**
1. **Present:** current role, domain, core technologies.
2. **Past:** how you got here (key experience and growth).
3. **Strengths with evidence:** 2–3 areas you want the interviewer to ask about.
4. **Future:** why this role is the logical next step.

**Model answer (edit to match your facts):**
> "I'm a .NET developer with about eight years of experience building business and financial applications. I currently work at **Asteroid Venture** on **LOAMS / XmartCredit**, a loan-management system, where I work across **C#, ASP.NET MVC and [ASP.NET Core / .NET Core], Entity Framework, SQL Server, REST APIs and JavaScript/jQuery**. My work involves [e.g. loan and collateral workflows, approval processes, database design and optimization, production support].
>
> Before that I worked at **Crystal Solution** on **ERP development**, where I [e.g. developed modules such as …, translated business requirements into software, maintained existing functionality].
>
> The areas I'm strongest in are **[e.g. complex business workflows in financial software, SQL Server and data-intensive features, and troubleshooting production issues]**. I've also **mentored junior developers** through [code reviews / pairing / onboarding].
>
> I'm now looking for a senior role where I can take broader ownership of design and quality, keep developing in modern .NET and architecture, and contribute to a team building [the company's domain]. That's why this position interested me."

**Pitfalls:** reciting your whole CV chronologically; personal life history; buzzword lists without context; going past 2–3 minutes; mentioning technologies you can't discuss in depth (they will ask).

---

### 310. Walk me through your professional journey from Crystal Solution to Asteroid Venture.

**Assessing:** career logic, growth in responsibility, and the reasons behind your moves.

**Structure:** for each role, cover **context → what you did → what you learned → why you moved on**, with an upward story (scope, complexity, ownership).

**Model answer template:**
> "**Crystal Solution ([years])**: I worked on an ERP system covering [modules: e.g. inventory, accounting, HR/payroll, sales]. My responsibilities were [e.g. developing new modules and reports, maintaining existing features, working with business users to understand requirements]. Technically I worked with [C#, ASP.NET MVC/WebForms, SQL Server, stored procedures, …]. This is where I built my foundation in **business-application development and relational databases**, and learned to translate business processes into software.
>
> **Move to Asteroid Venture ([year])**: I wanted to work on [a more complex domain / financial software / larger-scale systems]. At Asteroid Venture I've worked on **LOAMS / XmartCredit**, a loan-management system. My responsibilities grew from [initial scope] to [current scope, e.g. owning modules, designing database changes, handling production issues, reviewing code and mentoring juniors]. The main things I've learned here are [financial domain rules and data integrity, working with larger databases, production troubleshooting, and modernization of older parts of the application].
>
> Across both roles, the common thread is **building and maintaining business-critical applications end to end**: requirements, database, backend, frontend, and production support."

**Pitfalls:** negativity about previous employers; unexplained gaps or vague responsibilities; inconsistency with your CV dates. Check them before the interview.

---

### 311. What are your primary responsibilities at Asteroid Venture?

**Assessing:** the actual scope of ownership. Is your experience senior-level, and is it accurate?

**Structure:** group responsibilities into **4–5 categories**, each with one concrete example.

**Model answer template (keep only what is true):**
| Category | Your real details |
|---|---|
| **Feature development** | "I design and develop features in LOAMS/XmartCredit such as [e.g. loan application and approval workflows, collateral/property management, valuation, repayment schedules], from database changes to backend and UI." |
| **Database work** | "I design tables and relationships, write and optimize SQL queries and stored procedures, and handle [data fixes / migrations / performance tuning]." |
| **Production support** | "I investigate and resolve production issues: [types of issues], using [logs, SQL analysis, debugging]." |
| **Requirements and collaboration** | "I work with [business analysts / product owners / bank users] to clarify requirements and propose solutions." |
| **Code quality and mentoring** | "I review code, guide junior developers, and [introduce improvements, e.g. reusable components or better practices]." |
| **Maintenance and modernization** | "I maintain and improve older parts of the application, [e.g. refactoring, performance improvements, moving parts to .NET Core]." |

**Delivery tip:** finish with the responsibility you are **most proud of**, which invites a follow-up you are prepared for.

**Pitfalls:** "we did everything" without clarifying your part; claiming architecture ownership you didn't have (say "I contributed to…" where accurate).

---

### 312. Describe the architecture of the financial application you currently work on.

**Assessing:** whether you understand the system beyond your own tickets: layers, data flow, integrations, trade-offs. Expect deep follow-ups.

**Structure (whiteboard-style, 3–4 minutes):**
1. **Purpose and users:** what the system does, who uses it (branch staff, credit officers, approvers, administrators).
2. **High-level components:** presentation, application/business layer, data access, database, integrations, background jobs.
3. **Key modules and domain:** customer, loan/facility, collateral/property, valuation, approvals, repayments, reports.
4. **A request walkthrough:** for example, how an approval flows through the layers.
5. **Cross-cutting concerns:** authentication/authorization, auditing, logging, transactions.
6. **Deployment:** environments, hosting (IIS/servers), database server.
7. **Strengths, limitations, and what you would improve.**

**Template (fill with your system's real details; delete what doesn't apply):**
```
Users (browser) ─► [ASP.NET MVC (.NET Framework) / ASP.NET Core] web application on [IIS]
                    │  Razor views + JavaScript/jQuery [+ DataTables/Select2/…]
                    │  Controllers → [Service layer] → [Repositories / EF DbContext (EDMX or Code First)]
                    │  DI container: [Castle Windsor / built-in DI / none]
                    ├─► SQL Server [version]: [~N] tables; stored procedures for [reports/batch calculations]
                    ├─► Background processing: [SQL Agent jobs / Windows service / Hangfire] for [EOD, reminders]
                    └─► Integrations: [core banking / SMS / email / credit information / document storage] via [REST/SOAP/files]
Modules: [Customer] [Loan application & approval] [Collateral/Property & Valuation] [Disbursement] [Repayment] [Reports] [Admin/Users]
Security: [Forms/cookie auth / Windows auth / JWT], role-based permissions [+ branch-level data restrictions]
Audit: [audit tables / triggers / application-level change log]
```

**Example narrative skeleton:**
> "LOAMS/XmartCredit is a [web-based] loan management system used by [bank/financial institution] staff to manage the loan lifecycle, from application and collateral evaluation through approval, disbursement, and repayment tracking.
> It's built on **[ASP.NET MVC / .NET Core]** with **[Entity Framework version, EDMX or code first]** and **SQL Server**. The UI uses **Razor views with jQuery** [and plugins]. Business logic sits in **[service classes]**, data access through **[EF / repositories / stored procedures for complex reports]**.
> For example, when a credit officer approves a loan: [walk through: controller → validation/authorization → service → status change + audit → database transaction → notification].
> Key design points are [branch-based data access, approval levels, audit trails, decimal handling].
> If I were improving it, I'd [e.g. move business rules out of controllers into services/domain, add automated tests around calculations, introduce CI/CD, migrate remaining modules to .NET Core] because [reason]."

**Pitfalls:** describing only what you'd *like* the architecture to be; disclosing confidential client details (keep it generic: "a commercial bank", no client names, internal hostnames, or security specifics unless they are public); being unable to explain why something was designed that way. If you don't know, say "that predates me; my understanding is …".

---

### 313. What was the most technically challenging feature you developed?

**Assessing:** depth of technical thinking, problem-solving, trade-offs, and ownership.

**Choose a story with:** a real constraint (complex business rules, data volume, concurrency, integration, performance), **decisions with alternatives**, and a clear outcome. **Candidates from the guide's domain** (use only what you actually built): property/collateral matching and duplicate prevention, multi-level approval workflow, latest-valuation and fair-value allocation logic, repayment schedule or interest calculations, a complex report on a large database, or an ERP module with intricate business rules.

**STAR template**
> "**Situation:** In [LOAMS/XmartCredit / the ERP], we needed [feature], because [business reason].
> **Challenge:** It was difficult because [e.g. properties could have multiple owners and valuations, and the same property could secure several loans / the calculation had to match the bank's existing results to the paisa / the query had to run across millions of rows].
> **Action:** I [analysed the requirements with …], designed [data model / algorithm / query], considered [alternative A] but chose [B] because [trade-off]. I handled [edge cases: ties on the same date, concurrent updates, rounding] by [technique]. I tested it with [real data scenarios / comparison with existing outputs].
> **Result:** [Outcome: works in production, reduced errors, users can do X; metrics only if real.]
> **Learning:** [e.g. clarifying edge cases with the business early saved rework]."

**Prepare for follow-ups:** "Show the table design", "How did you handle concurrency?", "What would you change now?", "How did you test it?". Connect to the relevant technical answers (Part 3 SQL challenge, Part 6 collateral questions).

---

### 314. Describe a difficult production issue you resolved.

**Assessing:** calm, systematic troubleshooting under pressure; communication; root-cause thinking; prevention.

**Structure (incident story)**
1. **Impact:** what users saw, business impact, urgency.
2. **Investigation:** evidence gathered (logs, SQL, reproduction), hypotheses tested, dead ends.
3. **Mitigation:** how service was restored quickly.
4. **Root cause and fix.**
5. **Prevention:** tests, monitoring, process change.

**Template**
> "**Impact:** [e.g. branch users reported that the loan list/approval page was timing out during month end / some repayments showed incorrect balances / an error occurred only in production].
> **Investigation:** I started by [checking logs and the exact error / reproducing with the same data / capturing the SQL query]. I found [evidence, e.g. the query was scanning a large table because …, or a deadlock between … / a null value in older records / a configuration difference]. I ruled out [other causes] by [method].
> **Mitigation:** To restore service quickly, we [e.g. added an index / applied a data correction with approval / rolled back the release / temporarily disabled a feature].
> **Root-cause fix:** [code/query/design change] and tested it with [method].
> **Prevention:** [e.g. added validation, a test case, monitoring, a deployment checklist item].
> **Learning:** [e.g. test with production-sized data; log correlation IDs]."

**Good candidate types** (only if real): slow query / SQL timeout, deadlock, data inconsistency, environment-specific failure, calculation discrepancy, intermittent null reference (see Part 7, Q256–Q263 for technical vocabulary).

**Pitfalls:** blaming others; a story with no clear root cause; exaggerating your role in a team effort (be explicit about your part).

---

### 315. Have you significantly contributed to modernizing legacy applications?

**Assessing:** practical modernization experience, risk management, and honesty about scale.

**Answer honestly at the level you actually worked.** Modernization includes many levels; pick what is true:
| Level | Examples |
|---|---|
| Code-level | Refactoring large controllers/services, removing duplication, introducing DI, async, better error handling |
| Data access | Optimizing queries, replacing inline SQL with parameterized queries/EF, adding indexes and constraints, EF6 → EF Core |
| UI | Upgrading jQuery/plugins, server-side paging, replacing WebForms pages with MVC, introducing React for specific modules |
| Platform | Migrating modules from .NET Framework/MVC 5 to ASP.NET Core / .NET |
| Process | Introducing source control practices, code review, automated builds or deployments, tests |

**Template**
> "Yes. [Or: 'I've contributed to modernization at the code and database level, though not a full platform migration.'] In [application], [the problem with the legacy part, e.g. business logic spread across controllers and stored procedures, slow pages, hard-to-change code]. I [specific actions: e.g. extracted logic into services with interfaces, added tests around the calculation, replaced N+1 queries with projections, moved module X to .NET Core APIs]. We did it **incrementally** [behind existing URLs / feature by feature] to avoid disrupting users. As a result, [real outcome].
> If I were leading a full modernization, I'd use a **strangler approach**: [inventory → shared services → migrate one module at a time → automated regression tests] (Part 2, Q84; Part 4, Q135)."

**Pitfalls:** claiming you led a full migration if you contributed to part of it. Interviewers will probe migration details (EDMX, authentication, session, deployment).

---

### 316. What improvements have you introduced to existing applications?

**Assessing:** initiative and impact beyond assigned tickets.

**Prepare 3 examples across different areas**, each in 3–4 sentences: **problem → what you changed → result**.
| Area | Example *types* (choose your real ones) |
|---|---|
| **Performance** | Query optimization and indexing, server-side pagination, removing N+1 queries, caching reference data |
| **Reliability/data integrity** | Transactions around multi-step saves, unique constraints to prevent duplicates, concurrency handling, validation |
| **Maintainability** | Reusable components (grid, lookup, approval helper), refactoring large classes, consistent error handling |
| **User experience** | Faster screens, better validation messages, preventing double submission |
| **Developer process** | Code review practice, coding guidelines, documentation, deployment checklists, scripts for repetitive tasks |
| **Security** | Parameterized queries, authorization checks, removing sensitive data from logs |

**Template**
> "One improvement I'm proud of was [area]. [Problem: e.g. the X screen loaded all records and took Y seconds.] I [action: e.g. implemented server-side paging and optimized the query with a covering index]. [Result: e.g. it became usable for branches with large portfolios / support tickets about it stopped.] I also [second example] and [third example]."

**Pitfalls:** listing only tasks you were assigned; vague claims ("I improved performance") without what and how.

---

### 317. How do you handle complex business requirements?

**Assessing:** analysis, communication with non-technical stakeholders, and turning ambiguity into correct software.

**Approach**
1. **Understand the business goal and context** (why the requirement exists: a regulation, risk control, customer need).
2. **Clarify with concrete examples and edge cases:** "What happens if a property has two owners and one is a minor?", "If two valuations have the same date, which one is used?", "Which rounding rule does finance use?" Use **worked examples with real numbers**, tables, and decision tables.
3. **Identify the rules, states, and actors:** status diagrams (loan lifecycle), approval matrices, data relationships. Draw them and confirm with the business.
4. **Document the agreed understanding:** acceptance criteria and examples (these become test cases), assumptions, and open questions.
5. **Design for change:** configurable rules (tables/parameters) where the business expects variation (products, limits, documents).
6. **Validate early:** a prototype or the first vertical slice shown to users, and test cases verified with the business (especially calculations).
7. **Handle conflicts and gaps:** when stakeholders disagree (branch operations vs risk department), surface it explicitly and let the business owner decide. Don't silently choose.

**Example template**
> "For [feature, e.g. allocating property value across multiple owners and loans], the initial requirement was a single sentence. I prepared [a spreadsheet with example scenarios / a diagram] covering [edge cases], reviewed it with [credit/finance team], and discovered [a missing rule, e.g. how to handle rounding remainders or released collateral]. Those scenarios became our test cases, and [the outcome]."

---

### 318. Have you mentored junior developers?

**Assessing:** leadership readiness, patience, the ability to grow others. This is a key part of seniority.

**Structure:** context (how many, what level) → how you mentored (methods) → a specific example of someone's growth → what you learned about mentoring.

**Template (your guide confirms mentoring juniors; add the real specifics)**
> "Yes. At [company], I've mentored [number] junior developers [formally / as part of the team]. My approach is:
> - **Onboarding:** explaining the domain (loan lifecycle, collateral) and the codebase structure, and getting their environment running.
> - **Code reviews** with explanations, not just corrections (Q296).
> - **Pairing** on debugging and on their first features in complex areas (Q306).
> - Gradually giving them **ownership** of small features, then larger ones, with support.
>
> For example, [junior's role] initially struggled with [e.g. EF queries and performance / debugging production issues]. I [specific actions: e.g. paired on a few issues, showed how to read execution plans, reviewed their queries]. After [time], they were [outcome: e.g. handling support issues independently / delivering features with minimal review comments].
> What I've learned is that [e.g. explaining *why* matters more than giving answers / regular short check-ins work better than long sessions]."

**Pitfalls:** "I answer their questions" (too passive); taking credit for their achievements; a negative description of the junior developer.

---

### 319. What is your strongest technical skill?

**Assessing:** self-awareness and depth. They will test whatever you claim, so pick a skill you can defend in detail.

**Choose one primary skill** (plus one supporting skill) that matches your real experience and the role. Based on your profile, strong candidates are:
- **SQL Server and data-intensive application design** (complex queries, relationships, performance, data integrity), or
- **Building complex business workflows in .NET** (C#, ASP.NET MVC/Core, EF) for financial applications, or
- **Production troubleshooting** across UI, backend, and database.

**Template**
> "My strongest skill is **[e.g. working with SQL Server in data-intensive business applications]**. In LOAMS/XmartCredit I [evidence: designed tables for X, wrote/optimized complex queries such as latest-valuation-per-property, investigated slow queries using execution plans, implemented constraints to prevent duplicates]. I'm comfortable with [window functions, indexing, transactions and locking, troubleshooting timeouts/deadlocks]. Combined with C# and EF, this lets me build features where the database side is efficient and correct, which matters a lot in financial systems."

**Then expect a test question** (for example "write a query for the latest record per group", "explain a covering index", "how would you find a deadlock"). Parts 3 and 7 prepare you for this.

---

### 320. Which area of .NET development do you want to improve?

**Assessing:** honesty, self-awareness, and a learning mindset. Pick a real gap that is **not a core requirement of the role**, and show **concrete steps** you are taking.

**Good choices for your profile** (from your guide's preparation areas): cloud-native and distributed systems (**messaging with RabbitMQ/MassTransit, Docker, CI/CD**), **Clean Architecture/DDD at larger scale**, **automated testing practices**, **distributed caching (Redis)**, or deeper **modern ASP.NET Core** (if most production experience is MVC 5).

**Template**
> "Most of my production experience is with [ASP.NET MVC, EF, SQL Server in monolithic applications]. An area I'm actively improving is **[e.g. distributed systems: messaging, containerization, and CI/CD pipelines]**. I've been [concrete steps: building a sample project with ASP.NET Core, Docker and RabbitMQ using the outbox pattern / studying Clean Architecture and applying parts of it when refactoring / writing integration tests with WebApplicationFactory]. I understand the concepts and trade-offs, such as when a modular monolith is better than microservices, and I'd like to apply them in production in a team that uses them."

**Pitfalls:** fake weaknesses ("I work too hard"); naming a core skill of the job as a weakness (for example C# or SQL for this role); naming a gap with no action plan.

---

### 321. Why do you consider yourself a senior developer?

**Assessing:** your understanding of what seniority means. It is **scope, judgement, and ownership**, not years.

**Structure:** define seniority briefly → give evidence for each dimension from your work → acknowledge growth areas (credibility).

**Template**
> "For me, seniority is less about years and more about **ownership and judgement**. I consider myself senior because:
> - **I own features end to end**: from clarifying requirements with the business, through database design and implementation, to production support. For example, [feature].
> - **I make technical decisions considering trade-offs**: data integrity, performance, maintainability. For example, [a decision you made and why].
> - **I can resolve difficult production problems independently**, such as [brief example].
> - **I improve the codebase and team**, not just my tickets: [improvement] and **mentoring junior developers** through reviews and pairing.
> - **I understand the business domain**: in loan management I know why rules like approval levels, collateral coverage, and audit trails exist, and I design for them.
>
> I'm still growing in [e.g. large-scale distributed architecture], which is part of why I'm looking for this role."

**Pitfalls:** "Because I have 8 years of experience" alone; arrogance; claiming leadership you didn't have.

---

### 322. Why are you looking for a new opportunity?

**Assessing:** motivation, stability, and professionalism (no bad-mouthing).

**Structure:** appreciate the current role → state what you are seeking (growth-oriented, positive) → connect it to this company.

**Template**
> "I've learned a lot at Asteroid Venture, especially [financial domain, complex workflows, production ownership], and I'm grateful for that. After [N] years there, I'm looking for [the next step: e.g. a role with broader responsibility for design and technical decisions / a larger team and engineering practices such as CI/CD and automated testing / working with modern .NET and cloud technologies at scale / a new domain challenge].
> This role appeals to me because [specific reason from the job description or company research: their product, scale, technology stack, team structure, domain]. I believe my experience in [financial applications, SQL Server, .NET] fits what you need, and I can grow in [area]."

**Pitfalls:** criticizing your employer, manager, or colleagues; leading with salary only (it may be a factor, but don't lead with it); sounding as if you are escaping rather than moving toward something. **Research the company** so the "why this role" part is specific.

---

### 323. What would you do if you joined our company and found that the existing codebase was poorly structured?

**Assessing:** maturity, respect for existing work, pragmatism, and change-management skill. The wrong answer is "I'd rewrite it".

**Model answer**
> "First, I'd **understand before judging**. Poor structure usually has reasons: deadlines, changing requirements, team turnover. I'd learn the business flows, talk to the people who built and support it, and understand where the real pain is (Q307).
>
> Second, I'd **deliver within the existing structure**, following current conventions so my changes are consistent and reviewable, while improving the code I touch (the boy-scout rule).
>
> Third, I'd **gather evidence**: which areas cause the most bugs, slow down features, or create risk: hotspots, incidents, performance problems (Q301).
>
> Then I'd **propose incremental improvements** in business terms, prioritized by impact: for example adding tests around critical calculations before refactoring them, extracting business logic from large controllers, fixing data-integrity gaps, setting up CI and coding standards (Q302, Q304). Small, safe, measurable steps, with no big-bang rewrite unless there's a very strong business case.
>
> Throughout, I'd **work with the team**: suggest, explain, and agree on standards together, rather than imposing my preferences as a newcomer."

**Bonus:** mention a time you did this in practice (legacy MVC/EF6 code at your current job), if true.

---

### 324. What would your first 30 days look like as a senior developer?

**Assessing:** onboarding approach, initiative, and realistic expectations: learn, contribute, build relationships.

**Structure: three phases**

**Days 1–10: learn and connect**
- Set up the development environment; build and run the application(s); read the architecture docs and deployment process.
- Understand the **business domain** and key user flows; if possible, sit with users or support staff.
- Meet the team, product owner, QA, DevOps/DBAs; understand roles, ceremonies, and expectations with my manager (what success looks like at 30/60/90 days).
- Pick up a **small bug or task** to learn the codebase, review process, and deployment pipeline end to end.

**Days 11–20: contribute**
- Deliver small-to-medium features or fixes independently, following the team's conventions.
- Participate in **code reviews** (learning the codebase through others' changes, and contributing feedback).
- Shadow or join **production support** to learn how issues are diagnosed in this environment.
- Note observations (documentation gaps, setup pain, risks) **without** immediately pushing changes.

**Days 21–30: add senior-level value**
- Take ownership of a meaningful piece of work (a feature or technical improvement).
- Share observations with my lead: 2–3 **prioritized, evidence-based** improvement suggestions (for example missing tests around critical logic, a slow query, onboarding documentation), and agree on which to pursue.
- Start supporting other developers: pairing, reviews, answering domain or technical questions where I've built knowledge.
- Improve the onboarding documentation based on my own experience (an easy, appreciated win).

**Closing line:** "By the end of the first month, I'd like to be delivering independently, understand the main business flows and architecture, have good working relationships with the team, and have agreed with my manager on the improvements I'll take on next."

---

## Interview delivery tips
- **Prepare a story bank** of 6–8 real stories you can reuse across questions (see the worksheet below). One good story can answer "challenging feature", "production issue", "disagreement", and "improvement" questions from different angles.
- **Be specific and honest.** Replace every `[placeholder]` with facts. Use numbers only if you can back them up ("about 2 seconds instead of more than 20" is fine if you measured it; otherwise say "significantly faster; users stopped reporting it").
- **Show judgement:** trade-offs, alternatives considered, and what you'd do differently. That is what separates senior answers.
- **Keep answers to about 2 minutes**, then stop and let the interviewer probe. Practise aloud and record yourself.
- **Protect confidentiality:** describe client systems generically; don't share client names, internal URLs, credentials, or security details.
- **Prepare questions for the interviewer** (team structure, tech stack and modernization plans, deployment process, how success is measured for this role, biggest technical challenges in the next year).

### Story bank worksheet (fill in before the interview)
| # | Story title | Project | Situation / problem | Your actions (technical) | Result (verifiable) | Questions it answers |
|---|---|---|---|---|---|---|
| 1 | [e.g. Collateral/valuation feature] | LOAMS/XmartCredit | | | | 313, 317, 321 |
| 2 | [e.g. Slow query / timeout fix] | | | | | 314, 316, 319 |
| 3 | [e.g. Production data/calculation issue] | | | | | 314, 303 |
| 4 | [e.g. Refactoring / modernization step] | | | | | 315, 316, 302 |
| 5 | [e.g. Mentoring a junior developer] | | | | | 318, 296, 306 |
| 6 | [e.g. Technical disagreement] | | | | | 298, 305 |
| 7 | [e.g. ERP module from requirements] | Crystal Solution | | | | 310, 317 |
| 8 | [e.g. Taking over unfamiliar code] | | | | | 307, 323 |

---

## Question coverage checklist

**Section 22 – Code quality and team leadership (296–308)**
- [x] 296 – Reviewing code from junior developers
- [x] 297 – Deciding whether code is maintainable
- [x] 298 – Handling technical disagreements
- [x] 299 – Estimating development tasks
- [x] 300 – Breaking down a large feature
- [x] 301 – Identifying technical debt
- [x] 302 – Convincing management to invest in refactoring
- [x] 303 – Urgent production bugs vs planned features
- [x] 304 – Consistency across a large team
- [x] 305 – Disagreeing with a technical decision (behavioural)
- [x] 306 – Mentoring a junior developer struggling with debugging
- [x] 307 – Taking ownership of an unfamiliar legacy application
- [x] 308 – Balancing delivery speed with code quality

**Section 23 – Experience-based HR and technical questions (309–324)**
- [x] 309 – Tell me about yourself
- [x] 310 – Professional journey from Crystal Solution to Asteroid Venture
- [x] 311 – Primary responsibilities at Asteroid Venture
- [x] 312 – Architecture of your current financial application
- [x] 313 – Most technically challenging feature
- [x] 314 – A difficult production issue you resolved
- [x] 315 – Contribution to modernizing legacy applications
- [x] 316 – Improvements introduced to existing applications
- [x] 317 – Handling complex business requirements
- [x] 318 – Mentoring junior developers
- [x] 319 – Strongest technical skill
- [x] 320 – Area of .NET development to improve
- [x] 321 – Why you consider yourself a senior developer
- [x] 322 – Why you are looking for a new opportunity
- [x] 323 – Joining a company with a poorly structured codebase
- [x] 324 – First 30 days as a senior developer

**Total: 29 questions (296–324). No questions omitted.**
