# Part 9 – Senior Developer and Leadership Questions: Interview multiple-choice questions

### Q296

**Question:** A junior developer's PR for repayment posting has 25 issues: two real bugs (no transaction around the multi-step save, a missing branch authorization check) plus many naming and formatting nits. What is the strongest review approach?

- [ ] Leave all 25 comments with equal weight so the developer learns every standard at once
- [x] Mark the two bugs as blocking, pair on the design gap, leave style to tooling
- [ ] Rewrite the method yourself and push it to their branch so the release is not delayed
- [ ] Approve it now and raise the missing transaction later in the next team retrospective meeting

**Explanation:** Reviews should be prioritized (correctness, data integrity, security first), severity-labelled, and switched to pairing when there are many comments or a design misunderstanding; style belongs to `.editorconfig`/analyzers. Equal-weight comments bury the real bugs, and rewriting the code teaches nothing.

### Q297

**Question:** A colleague argues the loan module is maintainable because it has 85% code coverage and a generic repository over EF for every entity. Which observation is the strongest counter-signal?

- [ ] The project uses dependency injection everywhere, so coupling between classes is likely to be too high
- [ ] Comments explain why a regulatory rounding rule exists, not what the code does
- [ ] Methods are short and well named, so the business logic must be spread far too thinly to follow
- [x] Simple changes take days and break unrelated screens

**Explanation:** Maintainability means another developer can understand, change and verify code safely and quickly; slow changes, regressions elsewhere (shotgun surgery) and fear of touching a module are the practical signals. Metrics like coverage support judgement but do not replace it, and "why" comments are a good sign, not a bad one.

### Q298

**Question:** You and a colleague disagree: they want a message broker for loan notifications now; you think it adds operational overhead the team cannot yet support. After discussion you still disagree. What is the strongest next step?

- [x] Compare options against agreed criteria and evidence, then escalate in writing
- [ ] Implement your preferred approach on your own branch so working code settles the argument
- [ ] Defer to the colleague to keep the peace, and note privately that you expect it to fail
- [ ] Ask the whole team to vote on it right away so the decision is democratic and fast

**Explanation:** The answer recommends agreeing on criteria, gathering evidence (spike, benchmark), looking for an incremental path (outbox plus worker, broker later), escalating constructively with options documented in an ADR, then disagree-and-commit. Going ahead alone or giving in silently both skip the evidence-based decision process.

### Q299

**Question:** A product owner asks for an estimate for integrating with a core banking API you have never used. Which response is strongest?

- [ ] "Two days" — a single figure is clearer for planning, and I can work late if it slips
- [ ] "I can't estimate until the integration is finished, since the API is unknown"
- [x] "Three to five days; a one-day spike on the API will narrow the range"
- [ ] "Ten days" — doubling a gut estimate covers unknowns without needing to explain them

**Explanation:** Uncertain work should get a range with stated assumptions and a time-boxed spike to reduce the main unknown, then a re-estimate. A single optimistic number hides risk, and an unexplained padded number gives the business no information about what drives the uncertainty.

### Q300

**Question:** You are breaking down a "loan restructuring" feature (request, approval, schedule regeneration, GL entries, notification). Which plan best follows the answer's guidance?

- [x] End-to-end vertical slices, riskiest first, with a minimum releasable set
- [ ] All database tables first, then all APIs, then all UI, so each layer is finished properly
- [ ] One large task per developer by module, merged together in the final week of the release
- [ ] Start with notifications and reports because they are easiest and show quick visible progress

**Explanation:** Vertical slices deliver testable value early, reduce integration risk and allow better estimates; ordering puts the riskiest, most foundational work (e.g. schedule regeneration spike) first. Horizontal layering and late big-bang merges defer feedback and integration risk to the end.

### Q301

**Question:** You must pick one technical-debt item to pay down first. Which is the best candidate?

- [ ] A messy 3,000-line reporting class that nobody has changed in four years
- [ ] Inconsistent naming across the codebase that a full reformat could fix in one PR
- [x] A complex, often-changed approval module with repeated incidents
- [ ] An old but stable utility library that a newer, more elegant package could replace

**Explanation:** Debt is prioritized by business impact × frequency: hotspots that are complex **and** often changed, with incidents attached, carry the most "interest". Debt in rarely touched code may not be worth paying down, and a bulk reformat creates huge diffs for little value.

### Q302

**Question:** You want time to refactor the loan approval controller. Which pitch to management is most likely to succeed?

- [ ] "The code is messy and violates SOLID; we need two sprints to clean it up properly"
- [ ] "We should rewrite the approval module in .NET 9 so it follows modern practices"
- [ ] "Developers are unhappy with this code, and morale will suffer if we don't fix it"
- [x] "It caused several incidents this year; 3 days first makes restructuring safer"

**Explanation:** Management responds to risk, cost and speed, so frame refactoring with evidence and tie a small, incremental investment to a feature the business already wants, then report the result. Code-quality language and rewrite proposals sound abstract and risky.

### Q303

**Question:** Midway through a feature, support reports that repayments are not posting in production. What is the strongest course of action?

- [ ] Add the fix to your feature branch so it goes out with the next planned release
- [x] Stash the feature, mitigate, hotfix from production, merge back, inform the PO
- [ ] Hotfix straight on the production server to save time, then document it afterwards
- [ ] Finish the feature first since it is planned work, then investigate the posting issue

**Explanation:** Repayments not posting is critical: stabilize first, fix on a hotfix branch from the production version with a (pair) review and the pipeline, merge back, and re-plan the feature transparently. Mixing hotfix and feature changes or bypassing the pipeline adds risk.

### Q304

**Question:** A 30-developer team keeps producing inconsistent error handling and EF query patterns. Which measure addresses the cause most effectively?

- [ ] A detailed 60-page coding standards document that every developer must sign off on
- [ ] Reformatting the entire legacy codebase in one PR so everything looks consistent
- [x] Shared libraries, CI analyzers and a reference feature to copy
- [ ] Having the most senior developer personally review and approve every pull request

**Explanation:** The answer's principle is "make the right way the easy way": automation (analyzers, `dotnet format`, CI gates), shared libraries and golden-path examples. Long documents are rarely read, a single reviewer becomes a bottleneck, and reformatting legacy code wholesale creates huge diffs and merge conflicts.

### Q305

**Question:** Asked "Tell me about a time you disagreed with a technical decision", which answer outline is strongest?

- [ ] A case where you were right and the team was wrong, showing how your idea saved the project
- [ ] A case where you quietly implemented your own approach because the deadline left no time to debate
- [ ] A general statement that you always respect decisions and therefore rarely disagree with anyone
- [x] A real case: the risk, your evidence, how you raised it, the outcome, the lesson

**Explanation:** This is a behavioural STAR question: interviewers want professional disagreement with evidence, respect for the process and commitment, with any outcome acceptable. Stories of being simply "right", acting against a decision, or avoiding the example all fail the assessment.

### Q306

**Question:** A junior developer has been stuck for a day on a `NullReferenceException` in the collateral screen and has been changing code at random. As their mentor, what is the strongest first move?

- [x] Ask what they tried, then guide them through the stack trace while they drive
- [ ] Take the keyboard, find the bug quickly, and explain the fix afterwards so no more time is lost
- [ ] Send them a link to a debugging course and ask them to come back once they have completed it
- [ ] Tell them to keep trying alone until it is solved, because struggling is how debugging is learned

**Explanation:** The goal is a repeatable method and independence: observe first (the gap is usually method), then use guiding questions and pairing with them at the keyboard, plus a 30–60 minute time box before asking. Solving it for them fixes one bug but teaches nothing.

### Q307

**Question:** You inherit an undocumented legacy loan application. In your first two weeks, which plan is strongest?

- [ ] Start a rewrite in .NET 9 immediately, since the old design will only slow future changes
- [x] Learn the key business flows, run it locally, map it, and talk to support staff
- [ ] Refactor the largest controllers first so that the code becomes readable for later work
- [ ] Upgrade every NuGet package to its latest version to remove known vulnerabilities at once

**Explanation:** The approach is understand → stabilize → improve: business flows, local setup, an architecture map, reading critical paths and talking to people come before changes. Refactoring or mass upgrades without characterization tests and understanding risks breaking behaviour users rely on.

### Q308

**Question:** Facing a regulatory report deadline, the team cannot build it properly into the reporting module in time. Which shortcut is handled best?

- [ ] Skip the tests for the report's calculations this time and add them if users report problems
- [ ] Hard-code the values in the controller quietly and fix it once the deadline pressure eases
- [ ] Delay the regulatory report until it can be delivered with the full, ideal architecture
- [x] Use a contained stored procedure and manual export, agreed with the PO and tracked as debt

**Explanation:** Shortcuts are acceptable when explicit, agreed, contained and recorded as tracked debt, while correctness and tests for financial logic stay non-negotiable. Hidden hacks and skipped calculation tests break exactly those rules; missing a regulatory deadline is not a quality win.

### Q309

**Question:** Which opening for "Tell me about yourself" in a senior .NET interview is strongest?

- [ ] A chronological walk through every job since university, with the stack used in each one
- [ ] A list of 15 technologies and frameworks, to show breadth before the interviewer asks anything
- [x] Current role, how you got there, strengths with evidence, and why this role
- [ ] A personal background story first, then a short mention of the current job near the end

**Explanation:** The model structure is present → past → strengths with evidence → future, in about 90–120 seconds, naming areas you want to be asked about. Reciting the whole CV, buzzword lists and personal history are the listed pitfalls, and any technology you name will be probed.

### Q310

**Question:** Describing your move from an ERP company to a loan-management product company, which explanation is strongest?

- [ ] "The ERP company had poor management and outdated technology, so I had to leave."
- [x] "I'd built my foundation there and wanted a more complex domain; my scope then grew here."
- [ ] "A recruiter contacted me with a better offer, and the salary was the main reason to move."
- [ ] "I don't really remember the details; it was a long time ago and things simply changed."

**Explanation:** The interviewer is checking career logic and growth: each move should show context, learning and an upward step in scope, with no negativity. Criticizing a previous employer or leading with salary are listed pitfalls, and vagueness suggests an unexplained story.

### Q311

**Question:** Asked "What are your primary responsibilities?", which answer best shows accurate senior-level scope?

- [x] A few categories with one example each, saying "I contributed to" where shared
- [ ] "We built the whole loan system", without separating your part from the team's work
- [ ] "I designed the entire architecture", even though the main structure predates you
- [ ] A long list of every ticket type you have worked on, in roughly chronological order

**Explanation:** Group responsibilities into a few categories (features, database, production support, collaboration, mentoring) with one concrete example each, and be precise about ownership. "We did everything" hides your role, and claiming architecture ownership you did not have collapses under follow-up questions.

### Q312

**Question:** Asked to describe the architecture of your current financial application, which answer is strongest?

- [ ] The architecture you would ideally like it to have, since that shows your design knowledge
- [ ] A detailed list of the client bank's name, server hostnames and security settings for realism
- [ ] Only the module you work on, since the rest of the system is outside your responsibility
- [x] Layers, modules, a request walkthrough, cross-cutting concerns, and what you would improve

**Explanation:** The interviewer tests whether you understand the system beyond your tickets: components, a request flowing through the layers, auth/audit/transactions, deployment and honest limitations. Describing an idealized design, disclosing confidential details, or knowing only your corner are the listed pitfalls.

### Q313

**Question:** Choosing a story for "the most technically challenging feature you developed", which story is strongest?

- [ ] One where the team used a technology you only read about, described with confident detail
- [x] A real feature with a hard constraint, the options weighed, edge cases, outcome
- [ ] A feature that was large in lines of code, since size shows how much work was involved
- [ ] A feature that failed, told without explaining your decisions so you avoid any blame

**Explanation:** A good story has a real constraint (rules, data volume, concurrency), decisions between alternatives, handled edge cases and a clear result, and you must be ready for "show the table design" and "how did you test it?" follow-ups. Size is not difficulty, and borrowed stories fall apart under probing.

### Q314

**Question:** Telling the story of a difficult production issue (month-end timeouts on the approval page), which outline is strongest?

- [ ] The impact, then praise for how quickly you personally found the bug, omitting the team's role
- [ ] The final fix in technical detail, since the investigation steps are not what interviewers want
- [x] Impact, evidence and hypotheses tested, mitigation, root cause and fix, then prevention
- [ ] What the DBA and the previous developer did wrong to cause the issue in the first place

**Explanation:** The incident structure is impact → investigation (evidence, ruled-out causes) → mitigation → root-cause fix → prevention, showing calm systematic troubleshooting. Skipping the investigation hides your method, and blaming others or exaggerating your part are listed pitfalls.

### Q315

**Question:** You refactored controllers, optimized EF queries and moved one small module to ASP.NET Core, but did not lead a full migration. Asked "Have you significantly contributed to modernizing legacy applications?", what is the best answer?

- [x] State your real level of work with specifics, then how you'd run a full migration
- [ ] Say you led the platform migration, since you were involved in part of it and know the concepts
- [ ] Say no, since you did not lead a full platform migration and anything less does not count
- [ ] Talk about modernization trends in general terms, without tying them to your own projects

**Explanation:** Answer honestly at the level you worked (code, data access, one module) with concrete actions and outcomes, then show you understand an incremental strangler approach for a full migration. Overclaiming fails under probing on EDMX, auth and deployment details, and saying "no" undersells real modernization work.

### Q316

**Question:** Asked "What improvements have you introduced to existing applications?", which answer is strongest?

- [ ] "I improved performance and code quality across the whole application over several years."
- [ ] "I completed every ticket assigned to me on time, including several large new features."
- [x] "The loan list loaded all rows; I added paging and an index, and complaints stopped."
- [ ] "I made the application about 300% faster overall", without having measured the change.

**Explanation:** Each example should be problem → what you changed → result, ideally beyond assigned tickets, with numbers only if you measured them. Vague claims, assigned work presented as initiative, and invented metrics are the listed pitfalls.

### Q317

**Question:** A requirement says only "allocate property value across owners and loans". What is the strongest first step?

- [ ] Implement the simplest interpretation quickly and let UAT reveal whatever is missing later
- [ ] Ask the business to write a complete formal specification before any discussion takes place
- [ ] Choose the rounding and tie-break rules yourself, since the business won't know the details
- [x] Work through concrete scenarios and edge cases with the business and turn them into tests

**Explanation:** Complex requirements are clarified with worked examples, edge cases (ties, rounding remainders, released collateral) and decision tables, confirmed with the business; the agreed examples become acceptance tests. Silently choosing business rules yourself or discovering gaps in UAT creates expensive rework.

### Q318

**Question:** Asked "Have you mentored junior developers?", which answer best shows leadership readiness?

- [x] Your methods (reviews that explain, pairing, growing ownership) and one junior's growth
- [ ] "Yes, they come to me whenever they have questions, and I always answer them quickly."
- [ ] "Yes; the junior was quite weak at first, and I basically fixed most of their code myself."
- [ ] "Yes; the module the junior delivered last year was really my work, as I directed all of it."

**Explanation:** A strong answer gives context, concrete methods and a specific example of someone's growth, plus what you learned about mentoring. Passively answering questions, describing the junior negatively, or taking credit for their achievements are the listed pitfalls.

### Q319

**Question:** Asked "What is your strongest technical skill?", which choice is wisest for a candidate with deep SQL Server experience on a loan system?

- [ ] Kubernetes, because it is in demand, even though you have only followed tutorials on it
- [x] SQL Server in data-intensive apps, backed by real queries you tuned and can explain
- [ ] "Everything in .NET", since claiming a single skill might suggest gaps in other areas
- [ ] Soft skills such as communication, to avoid a technical follow-up you may not handle

**Explanation:** Interviewers will test whatever you claim, so pick a skill you can defend in depth with evidence, and expect a test question such as latest-record-per-group or covering indexes. Claiming a buzzword you have not used, or everything at once, fails at the first follow-up.

### Q320

**Question:** For a senior .NET role whose core needs are C#, ASP.NET Core and SQL Server, which answer to "Which area do you want to improve?" is strongest?

- [ ] "I'm a perfectionist and work too hard, so I'd like to improve my work-life balance."
- [ ] "SQL Server; I still find joins and indexing difficult and avoid them where possible."
- [ ] "Probably cloud technologies at some point, though I haven't really looked into it yet."
- [x] "Messaging and CI/CD; I'm building a sample with Docker and RabbitMQ using an outbox."

**Explanation:** Pick a real gap that is not a core requirement of the role and show concrete steps you are taking. A fake weakness, a core skill of the job (SQL for this role), and a gap with no action plan are the three listed pitfalls.

### Q321

**Question:** Asked "Why do you consider yourself a senior developer?", which answer is strongest?

- [ ] "Because I have eight years of experience, which is well past the usual senior threshold."
- [ ] "Because I know more than most people on my team and I usually win our technical debates."
- [x] "I own features end to end and weigh trade-offs, with examples; I'm still growing in X."
- [ ] "Because I have led the architecture of every system I've worked on at both companies."

**Explanation:** Seniority is scope, judgement and ownership, not years; back each dimension (end-to-end ownership, trade-off decisions, production problem solving, mentoring, domain knowledge) with evidence and acknowledge a growth area for credibility. Years alone, arrogance and overclaimed leadership are the listed pitfalls.

### Q322

**Question:** Asked "Why are you looking for a new opportunity?", which answer is strongest?

- [ ] "My manager doesn't value my work, and the codebase there is honestly a complete mess."
- [x] "I've learned a lot there; I now want broader design ownership, which this role offers."
- [ ] "Mainly the salary; this position pays significantly more than my current employer does."
- [ ] "I just want to get out of my current job as soon as possible; any good offer will do."

**Explanation:** Appreciate the current role, describe what you are moving toward, and connect it specifically to this company. Bad-mouthing the employer, leading with salary, and sounding as if you are escaping rather than moving toward something are listed pitfalls.

### Q323

**Question:** You join a company and find the loan codebase poorly structured. What should you say you would do?

- [x] Understand why first, follow conventions, gather evidence, propose small steps
- [ ] Propose a full rewrite in your first month, since structural problems only grow with time
- [ ] Introduce your own preferred architecture in new code right away to show a better approach
- [ ] Avoid raising any concerns at all, since a newcomer should never question existing work

**Explanation:** The model answer is understand before judging, deliver within existing conventions while improving touched code, gather evidence on hotspots, then propose prioritized incremental improvements in business terms with the team. "I'd rewrite it" is explicitly the wrong answer, and imposing a newcomer's own patterns creates inconsistency.

### Q324

**Question:** Which plan for your first 30 days as a senior developer is strongest?

- [ ] Spend the full month reading documentation and code before touching any task, to avoid mistakes
- [ ] Present a full list of everything wrong with the codebase to your manager in the first week
- [x] Learn and ship a small fix early, then own real work and agree evidence-based improvements
- [ ] Take ownership of the largest open feature on day one to demonstrate your senior capability

**Explanation:** The three phases are learn and connect (environment, domain, a small task end to end), contribute (features, reviews, support), then add senior value (own meaningful work, propose two or three prioritized improvements agreed with the lead). Criticizing everything in week one or only reading for a month both miss that balance.
