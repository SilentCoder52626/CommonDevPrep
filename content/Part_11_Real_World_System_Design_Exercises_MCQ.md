# Part 11 – Real-World System Design Exercises: Interview multiple-choice questions

### Exercise 1

**Question:** In a modular-monolith loan system, two officers at the same moment pledge the same property (eligible value NPR 10,000,000) to different facilities, each for NPR 6,000,000. Each request checks "allocated + new ≤ eligible" before saving. Which design reliably prevents the property from being over-pledged?

- [ ] A `CHECK` constraint on `FacilityCollateral` that compares the property's allocation total with its value
- [x] Each allocation touches the `Property` root (`rowversion`), so the second save conflicts and re-checks
- [ ] Running the availability check in the browser before submit, so officers see the remaining value
- [ ] A nightly reconciliation job that finds over-pledged properties and deletes the newest allocation

**Explanation:** Both checks pass against the same old total, so the invariant needs concurrency control on the aggregate root (or `UPDLOCK` on the property row) inside the transaction. A row-level `CHECK` cannot see sums across rows, and reconciliation is a safety net that should raise an alert, not silently delete financial records.

### Exercise 2

**Question:** A large ASP.NET MVC 5 + EF6 EDMX loan application must move to ASP.NET Core while users keep working and new features continue. Which approach is the strongest?

- [ ] Freeze features and rewrite the whole system on ASP.NET Core and React, then switch over in one weekend
- [ ] Upgrade the existing project in place in a single release, converting EDMX to EF Core for all modules at once
- [x] Put an ASP.NET Core app with YARP in front, then migrate and route one vertical slice at a time
- [ ] Build the new system on a separate database and sync data nightly until every user has moved over

**Explanation:** The strangler-fig approach keeps URLs, authentication and the shared database unchanged, and lets each slice be cut over (and rolled back) through proxy routing. Big-bang rewrites and one-shot upgrades risk losing hidden business rules and freezing delivery, and a second database with nightly sync creates consistency problems.

### Exercise 3

**Question:** A customer-facing loan API routes read queries to a readable secondary replica to reduce load on the primary. A customer makes a repayment and is immediately sent to the "my loan" page, which still shows the old balance. What is the best fix?

- [x] Read from the primary right after the customer's own write, and keep replicas for other reads
- [ ] Turn on sticky sessions at the load balancer, so the customer stays on the same API instance
- [ ] Cache the balance in Redis for 60 seconds, so every instance returns the same value
- [ ] Remove the replicas and scale up the primary, because replicas cannot serve customer data

**Explanation:** Replica lag is an acceptable trade-off for statements and history, but a user's own recent write needs read-your-writes, for example by reading from the primary. Sticky sessions do not affect database lag, and a cache can make the stale value last longer.

### Exercise 4

**Question:** One request creates a customer, document metadata, a loan, collateral and a loan facility. All five are rows in the same SQL Server database, written inside one transaction. Step 5 (the facility insert) fails on a constraint violation. What is the state, and what should the design do?

- [ ] Steps 1–4 are committed, so a saga must run compensations in reverse order
- [ ] Steps 1–4 are committed, so the client should retry only step 5 with the same key
- [ ] Nothing is committed, but the files must be deleted inside the same database transaction
- [x] Nothing is committed, so return an error and let the client fix and resubmit the request

**Explanation:** With one local ACID transaction, the rollback undoes steps 1–4 automatically, so no compensation is needed; sagas are only for steps in separate systems. Uploaded files are not part of the database transaction; they are staged beforehand and cleaned up by a job if their metadata never commits.
