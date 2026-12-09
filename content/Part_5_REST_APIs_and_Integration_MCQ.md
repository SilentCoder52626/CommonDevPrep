# Part 5 – REST APIs and Integration: Interview multiple-choice questions

### Q165

**Question:** A legacy loan API exposes `POST /api/GetLoanById`, `POST /api/DeleteLoan` and always returns `200 OK` with `{ "success": false }` on errors. A team migrates it to `GET /api/v1/loans/{id}`, `DELETE /api/v1/loans/{id}` and proper `404`/`409` status codes, but adds no hypermedia links. Where does the new API sit on the Richardson Maturity Model?

- [ ] Level 0, because it still uses JSON over a single HTTP transport
- [ ] Level 1, because resources exist but status codes are not a REST concern
- [x] Level 2, because it uses resources plus HTTP verbs and status codes
- [ ] Level 3, because resource URIs and verbs together make it fully RESTful

**Explanation:** Resources plus correct verbs and status codes is Level 2, where most production "REST" APIs sit. Level 3 needs hypermedia (HATEOAS), which this API does not have.

### Q166

**Question:** A client loads a loan, changes only `TenureMonths`, and sends `PUT /api/v1/loans/4521` with a body that contains just `{ "tenureMonths": 36 }`. The server implements `PUT` correctly as a full replace. What is the result?

- [ ] Only `TenureMonths` changes, because missing JSON properties are ignored on update
- [x] Fields missing from the body are reset to empty or default values
- [ ] The server must reply `405 Method Not Allowed`, because partial bodies need `PATCH`
- [ ] The request becomes non-idempotent, because the body is incomplete

**Explanation:** `PUT` replaces the whole resource, so omitted fields are overwritten with defaults, which silently destroys data. Partial updates belong to `PATCH`; `PUT` stays idempotent whatever the body contains.

### Q167

**Question:** Which of these requests is **NOT** idempotent?

- [ ] `DELETE /loans/5`, sent twice, where the second call returns `404`
- [ ] `PATCH /loans/5` with body `{ "status": "Closed" }`
- [ ] `PUT /loans/5` with the full loan representation
- [x] `PATCH /accounts/5` with body `{ "op": "increment", "value": 100 }`

**Explanation:** A relative change accumulates, so each repeat changes the state again. Idempotency is about server state, not the response, so a second `DELETE` returning `404` is still idempotent, and setting an absolute status value is idempotent too.

### Q168

**Question:** A branch officer with a valid, unexpired JWT calls `POST /loans/4521/approval` for a loan above their approval limit. Which status code fits best?

- [ ] `401 Unauthorized`, because the officer lacks the approval permission
- [ ] `400 Bad Request`, because the request breaks a business rule
- [ ] `409 Conflict`, because the loan amount conflicts with the user's limit
- [x] `403 Forbidden`, because the caller is authenticated but not allowed

**Explanation:** `401` means "we don't know who you are" (missing, invalid or expired credentials); `403` means "we know who you are, but you can't do this". `409` is for conflicts with the resource's current state, such as approving a loan that is already closed.

### Q169

**Question:** A partner bank consumes `GET /api/v1/loans/{id}`. Which change to the response can be made **without** releasing a new major version?

- [x] Adding a new optional `branchName` field to the response body
- [ ] Renaming `principal` to `principalAmount` to match the new naming standard
- [ ] Changing `amount` from a number to an `{ amount, currency }` object
- [ ] Returning `422` instead of `400` for the same validation failures

**Explanation:** Adding optional fields is non-breaking, as long as clients ignore unknown fields. Renaming fields, changing types and changing status codes all break existing clients and need a new version.

### Q170

**Question:** A loan API validates JWTs correctly and requires the `loan.read` permission on `GET /loans/{id}`. A tester logged in as a customer changes the URL from `/loans/4521` to `/loans/4522` and sees another customer's loan. What is missing?

- [ ] Rate limiting on the endpoint, so loan IDs cannot be enumerated quickly
- [x] A resource-based check that this user may access this loan
- [ ] A shorter JWT lifetime, so stolen tokens expire sooner
- [ ] Switching to GUID loan IDs, so other loan IDs cannot be guessed

**Explanation:** This is Broken Object Level Authorization (BOLA/IDOR), the top OWASP API risk. The fix is checking ownership (customer, branch) for each object. Unguessable IDs and rate limits only make the attack harder; they do not authorize access.

### Q171

**Question:** Which statement about JWT bearer tokens versus API keys is accurate?

- [ ] A JWT is encrypted by default, so customer PII can be stored safely in its claims
- [ ] An API key is easier to validate, because the server checks it without a lookup
- [x] A JWT is hard to revoke before expiry, so it is usually kept short-lived
- [ ] An API key identifies the end user, so it can replace user login for partners

**Explanation:** A JWT is validated locally from its signature, so it cannot easily be revoked before it expires; short lifetimes, deny lists or introspection make up for this. A JWT is signed, not encrypted. An API key needs a lookup in a store, and it identifies an application, not a user.

### Q172

**Question:** An ASP.NET Core controller is decorated with `[ApiController]`, and `CreateLoanRequest` has `[Range(6, 360)]` on `TenureMonths`. A client posts `TenureMonths = 500`. What happens?

- [x] A `400` with `ValidationProblemDetails` is returned before the action runs
- [ ] The action runs, and the code must check `ModelState.IsValid` to reject it
- [ ] Model binding sets `TenureMonths` to `0` and the action runs with that value
- [ ] An exception is thrown, and the exception middleware turns it into a `500`

**Explanation:** `[ApiController]` adds an automatic filter that returns `400` with `ValidationProblemDetails` when model state is invalid. Checking `ModelState.IsValid` by hand is the MVC (non-`[ApiController]`) pattern.

### Q173

**Question:** The loan API runs on 4 instances behind a load balancer. Each uses ASP.NET Core's built-in rate limiter with a policy of 100 requests per minute per client. Roughly how many requests per minute can one client get through?

- [ ] 100, because the limiter's counters are shared between the instances
- [ ] 25, because the load balancer divides the configured limit across the instances
- [ ] 100, but only when the load balancer uses sticky sessions
- [x] Up to 400, because each instance keeps its own separate counters

**Explanation:** The built-in limiter is in-memory and per instance, so the effective limit multiplies by the instance count. A global limit needs an API gateway or a distributed store such as Redis.

### Q174

**Question:** Your loan system calls the core banking system to credit a borrower's account for a disbursement, and the call times out after 30 seconds. What is the correct next step?

- [ ] Mark the disbursement as failed, because a timeout means the bank did not process it
- [ ] Retry the same request immediately, because the timeout was probably transient
- [x] Mark it as pending confirmation and run a status enquiry using the transaction reference
- [ ] Reverse the disbursement in the loan ledger and ask the branch to resubmit it

**Explanation:** A timeout does not mean the operation failed: the credit may have gone through. Blindly retrying a non-idempotent posting risks a double credit, so record an unknown state and confirm it with the bank using your unique reference.

### Q175

**Question:** Polly retry with exponential backoff is configured with `UseJitter = true`. What does the jitter achieve?

- [ ] It shortens later delays, so the total retry time stays within the budget
- [x] It spreads clients' retries apart, so they do not hit the service together
- [ ] It retries only on errors that the server marks as transient with headers
- [ ] It doubles the delay after each attempt instead of using a fixed delay

**Explanation:** Jitter adds randomness so that many clients failing at the same moment do not retry in sync (a "thundering herd" or retry storm). The doubling itself comes from the exponential backoff type, not from jitter.

### Q176

**Question:** A repayment endpoint requires an `Idempotency-Key` header. A client retries with the same key but a different amount in the body. What should the server do?

- [ ] Process it as a new repayment, because the request body is different
- [ ] Replay the original stored response, because the key was already used
- [ ] Overwrite the stored repayment with the new amount, because the latest request wins
- [x] Reject it with an error such as `422`, because the payload no longer matches

**Explanation:** The server stores a hash of the request with the key. The same key with a different payload is a client bug and must be rejected; replaying the old response would hide that the new amount was never posted.

### Q177

**Question:** A loan list endpoint sorts by `DisbursedDate` and pages with `Skip`/`Take`. Many loans share the same disbursement date, and users report that some loans appear on two pages while others never appear at all. What is the fix?

- [x] Add a unique tie-breaker such as `ThenBy(l => l.Id)` after the main sort
- [ ] Load all matching loans into memory, then page the sorted list in C#
- [ ] Wrap the count query and the page query in one serializable transaction
- [ ] Replace `Skip`/`Take` with `Take` alone and filter out IDs already shown

**Explanation:** When the sort key is not unique, the database may return tied rows in a different order on each query, so rows move between pages. A unique tie-breaker makes the order deterministic. Paging in memory loads the whole table, and a transaction does not fix an ambiguous order.

### Q178

**Question:** A legacy ASP.NET MVC 5 app on IIS must accept 50 MB valuation reports. The team sets `<httpRuntime maxRequestLength="51200">` and `<requestLimits maxAllowedContentLength="51200">`. What happens when a user uploads a 2 MB file?

- [ ] It succeeds, because both settings are in KB and allow 50 MB
- [x] IIS rejects it, because `maxAllowedContentLength` is in bytes, so the cap is about 50 KB
- [ ] ASP.NET rejects it, because `maxRequestLength` is in bytes, so the cap is about 50 KB
- [ ] It fails at 4 MB, because MVC 5 ignores both settings and uses its default

**Explanation:** `maxRequestLength` is in kilobytes (51200 = 50 MB), but `maxAllowedContentLength` is in bytes, so IIS request filtering blocks anything over about 50 KB before ASP.NET sees it. Mismatched units between the two settings are a classic production bug.

### Q179

**Question:** A team's API returns `200 OK` with `{ "success": false, "message": "Loan not found" }` for every error. Which problem does this cause?

- [ ] Clients cannot parse the body, because JSON errors need `application/problem+json`
- [ ] It breaks REST statelessness, because the error is stored in the response body
- [ ] It forces HTTPS to be disabled, because proxies cannot inspect error bodies
- [x] Monitoring, retries and caching treat the failures as successes

**Explanation:** Infrastructure and tooling (dashboards, retry policies, caches, gateways) rely on the status code, so a `200` that hides an error confuses all of them. An envelope is acceptable if correct status codes are still used.

### Q180

**Question:** A repayment service must log enough to troubleshoot production issues. Which approach is safest by default?

- [ ] Log the full request and response bodies at Information level, then delete the logs after 30 days
- [ ] Log every request header, because headers carry no customer data, only metadata
- [x] Log method, route template, status, duration and correlation ID, and log bodies only when redacted
- [ ] Log the full URL with query string, because route values are never sensitive

**Explanation:** Metadata is enough for most troubleshooting; bodies are logged only by exception and with redaction. Headers include `Authorization` and cookies, and query strings can carry tokens or PII.

### Q181

**Question:** An approval handler runs `var score = await bureauClient.GetScoreAsync(customerId, ct);` and uses the score before saving. How is the communication with the credit bureau best described?

- [ ] Asynchronous communication, because `await` frees the thread during the call
- [ ] Asynchronous communication, because the call goes over the network to another system
- [x] Synchronous communication that is non-blocking at the thread level
- [ ] Synchronous and blocking, because `await` holds the thread until the response arrives

**Explanation:** The business flow waits for the bureau's response, so it is synchronous (request/response) communication. `async/await` only frees the thread while waiting; asynchronous communication means decoupling through a broker or queue.

### Q182

**Question:** In RabbitMQ, a `topic` exchange has queues bound with `loan.*.branch12` and `loan.#`. A message is published with routing key `loan.approved.branch12`. Which queues receive it?

- [x] Both queues, because each pattern matches the routing key
- [ ] Only `loan.#`, because `*` matches zero or more words
- [ ] Only `loan.*.branch12`, because the more specific binding wins
- [ ] Neither queue, because topic exchanges need an exact key match

**Explanation:** `*` matches exactly one word and `#` matches zero or more words, so both patterns match and each queue gets a copy. Exact matching is what a direct exchange does.

### Q183

**Question:** Which message is a **command** rather than an event?

- [ ] `LoanDisbursed`, sent to the accounting and notification services
- [x] `GenerateSanctionLetter`, sent to the document service queue
- [ ] `RepaymentPosted`, published to every interested service
- [ ] `CollateralValued`, published after a valuation is completed

**Explanation:** A command is an imperative "do this" with exactly one intended receiver, sent to a queue. Events have past-tense names, describe something that already happened, and can have zero to many subscribers.

### Q184

**Question:** A team uses MassTransit with the EF Core outbox (`UseBusOutbox`). In an application service they call `publishEndpoint.Publish(new LoanApproved(...))` and then `db.SaveChangesAsync()`. What does the outbox guarantee?

- [ ] The message is sent to RabbitMQ at once and rolled back if `SaveChanges` fails
- [ ] The consumer processes the message exactly once, so it need not be idempotent
- [ ] The message is held in memory until the broker confirms it was received
- [x] The message is stored with the business change and delivered reliably afterwards

**Explanation:** The outbox writes the message in the same transaction as the business data, and a delivery service sends it afterwards, so there is no dual write. Delivery is still at least once, so consumers must remain idempotent.

### Q185

**Question:** `LoanApproved` must trigger schedule generation, an SMS and a GL entry, while `GenerateSanctionLetter` must be handled once by any one of three document workers. Which design fits?

- [ ] Put both messages on one shared queue and let all five consumers compete for each one
- [ ] Publish both messages to a topic, so every service receives its own copy of each
- [x] Publish the event to a topic with a subscription per service; send the command to a queue
- [ ] Send both messages to a queue and set prefetch to 1, so each consumer sees each message

**Explanation:** A topic delivers a copy to every subscription (pub/sub), which fits an event with several reactions. A queue with competing consumers gives each message to exactly one worker, which fits a command. Prefetch only limits unacknowledged messages; it does not copy messages.

### Q186

**Question:** A RabbitMQ consumer posts a repayment, commits the database transaction, and then the process crashes before it sends the ack (manual acknowledgement mode). What happens next?

- [x] It is redelivered, so the repayment posts twice unless the consumer is idempotent
- [ ] The message is lost, because RabbitMQ removed it when it delivered it to the consumer
- [ ] RabbitMQ detects that the commit succeeded and discards the unacknowledged message
- [ ] The message goes straight to the dead-letter exchange because the consumer crashed

**Explanation:** With manual ack, unacknowledged messages on a closed channel are requeued, so work that already committed runs again; this is why consumers must be idempotent. Messages are lost on a crash only with `autoAck: true`, and the broker knows nothing about your database.

### Q187

**Question:** A `DisburseLoan` message has been dead-lettered because the customer's branch code was missing from reference data. Operations has fixed the reference data. What is the right next step?

- [ ] Delete the message, because dead-lettered messages are already marked as failed and cannot be processed
- [x] Replay it to the main queue through a controlled, audited tool, with an idempotent consumer
- [ ] Leave it in the DLQ, because the broker retries dead-lettered messages on its own after a while
- [ ] Publish a new `DisburseLoan` with a new MessageId, so the old message is not treated as a duplicate

**Explanation:** A DLQ keeps messages so they can be inspected, fixed and replayed; replay may repeat partially done work, so the consumer must be idempotent. A new MessageId would defeat duplicate detection, and brokers do not retry dead-lettered messages automatically.

### Q188

**Question:** A consumer checks an `InboxMessage` table for the MessageId, posts the repayment with `SaveChanges`, and then inserts the inbox row with a second `SaveChanges` in a separate transaction. What is the risk?

- [x] A crash between the saves lets a redelivered message post the repayment again
- [ ] None, because the primary key on `InboxMessage` still rejects the redelivered message
- [ ] The broker's at-least-once delivery prevents redelivery once the repayment is saved
- [ ] The inbox insert fails every time, because the MessageId was already read in the check

**Explanation:** The deduplication record and the business change must commit in the same transaction. In separate transactions, a crash between them leaves no inbox row, so the redelivered message passes the check and duplicates the repayment.

### Q189

**Question:** A loan service approves a loan with `SaveChanges()` and then calls `bus.Publish(new LoanApproved(...))`. Occasionally the broker is unreachable right after the commit. Which pattern fixes this, and what does it require of consumers?

- [ ] Publish inside the database transaction, so the rollback also cancels the message
- [ ] A two-phase commit between SQL Server and RabbitMQ, so consumers need no changes
- [x] An outbox row written in the same transaction and relayed later, with idempotent consumers
- [ ] Retry the publish in a `catch` block, so consumers receive each message exactly once

**Explanation:** The transactional outbox removes the dual write: the message is committed with the business change and a relay publishes it, possibly more than once, so consumers must be idempotent. A message that was already published cannot be "unpublished" by a rollback, and in-process retries are lost if the process crashes.

### Q190

**Question:** In a loan system that uses messaging between services, which piece of data most clearly **needs** strong consistency rather than eventual consistency?

- [ ] The customer portal's read model of outstanding balance after a repayment
- [x] The loan's installments and balance updated by a posted repayment
- [ ] The GL entry created by an accounting consumer after a loan is approved
- [ ] The nightly data warehouse used for portfolio reports

**Explanation:** Changes within one aggregate and one service's database (installments and balance together) should use an ACID transaction. Read models, cross-service accounting and reporting can lag behind if intermediate states are explicit and reconciliation catches divergence.

### Q191

**Question:** In a disbursement workflow, the customer's account was credited by the core banking system, but the next step (posting GL entries) fails because the accounting service is down. What should the workflow do?

- [x] Keep retrying the GL posting with backoff, and escalate to manual review if retries run out
- [ ] Reverse the customer credit, because the workflow must leave all systems unchanged on failure
- [ ] Roll back the distributed transaction, so the credit and the GL entry are cancelled together
- [ ] Mark the loan `Disbursed` and skip the GL entry, since the customer already has the money

**Explanation:** The money transfer is the pivot step; steps after it are retriable and should be driven to completion rather than compensated. There is no distributed transaction to roll back, and silently skipping the GL entry breaks the books.

### Q192

**Question:** A disbursement flow has seven steps across four systems, and the business wants a single place to answer "where is disbursement 881 stuck?". Which saga style fits best, and what is its main risk?

- [ ] Choreography, with the risk that services become coupled to the orchestrator's commands
- [ ] Choreography, with the risk that the central coordinator becomes a single point of failure
- [ ] Orchestration, with the risk of cyclic dependencies and "event spaghetti" between services
- [x] Orchestration, with the risk that the orchestrator absorbs other services' business logic

**Explanation:** An orchestrator keeps the whole flow and its state in one place, which suits complex banking workflows. Its typical risk is becoming a "god service"; event spaghetti and cyclic dependencies are the risks of choreography, which has no central coordinator.

### Q193

**Question:** The Loan Management System needs a customer's current KYC status during loan approval, and it must also learn about KYC changes made later by another team's application. Which integration fits best?

- [ ] Read the KYC application's tables directly through a shared SQL Server database login
- [x] Call a REST endpoint for current status; consume `CustomerKycUpdated` events for changes
- [ ] Reference the KYC application's EF Core entity assembly so both apps share one model
- [ ] Poll the KYC REST API every second for all customers, so the LMS never needs events

**Explanation:** REST suits queries where the caller needs an answer now, and events suit state changes, which together decouple the two applications. A shared database or shared entity assemblies couple schemas and deployments, and polling everything is wasteful and still stale.

### Q194

**Question:** The LMS sends a disbursement with `TransactionRef = DSB-2026-00881` to the core banking system, and the call times out. An enquiry by `TransactionRef` later returns "not found", and no processing is in flight. What is the safe action?

- [x] Resend the disbursement using the same `TransactionRef`
- [ ] Resend the disbursement using a new `TransactionRef`
- [ ] Mark the loan disbursed, because the timeout came after sending
- [ ] Post a reversal for `DSB-2026-00881` before sending again

**Explanation:** Once the bank confirms that the transaction does not exist, it is safe to resend, and reusing the same reference keeps the bank's duplicate check effective if the first request turns up late. A new reference could create a second payment, and there is nothing to reverse.
