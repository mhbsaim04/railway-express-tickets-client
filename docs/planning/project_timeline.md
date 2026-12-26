# Project Timeline — Railway Express Tickets

Status: planning estimate, not a commitment. It is based on `docs/planning/dependency_map.md` and `docs/planning/milestones.md`. No start date has been agreed, so the schedule uses **relative project weeks**: Week 0 is the kickoff of MS-01, not a calendar date.

> **Re-baseline note (2026-12-04):** the bottom-up task roll-up in `docs/planning/task_breakdown.md` §10 estimates **121.5 person-days**. At 30 productive hours per week that is about **24.3 weeks of direct work**, or about **28 weeks** with a 10% milestone buffer and the 1.5-week integration buffer. The 22-week table below is the original top-down target; it is retained for comparison and must be re-baselined before it is used as a commitment. See the change log.

---

## 1. Assumptions

These are explicit and editable. Change them before treating the schedule as a commitment.

| Assumption | Baseline value | Why it matters |
|---|---|---|
| Start date | Unknown; **Week 0 at MS-01 kickoff** | No arbitrary deadline is assumed |
| Team | 1 full-stack developer | The baseline is a solo schedule |
| Weekly availability | 30 productive hours per week (5 days × 6 focused hours) | Estimates are in person-weeks at this capacity |
| Week definition | 5 working days | “Week 1.5” means 1 week + 2.5 days |
| Estimate basis | Build + test + a 10% milestone buffer | Testing is ~26% of the total; it is not deferred to the end |
| Environment | Local single-node Mongo replica set; Vercel preview/staging; SSLCommerz sandbox | Matches `docs/architecture.md` §8 |
| Scope | PRD MVP only: search, seats, booking, sandbox payment, e-ticket, cancellation, admin, Operator | Deferred features are excluded |
| Calendar overhead | No holidays, no on-call, no unrelated work | If availability is lower, scale the duration (§7) |
| Review latency | Same-week review; no external approval queue | A slow review adds calendar time, not effort |

> If the real start date or weekly availability is known, convert Week 0 to that date and apply the capacity factor in §7. Do not treat W22 as a promised ship date.

---

## 2. Timeline summary

Durations are in project weeks. Start/end are relative; `W1.5` means one and a half weeks after kickoff.

| Milestone | Build | Test | Buffer | Total | Start | End | Depends on | Confidence |
|---|---:|---:|---:|---:|---|---|---|---|
| MS-01 Requirements and Architecture Approval | 0.50 | 0.25 | 0.25 | **1.00** | W0.0 | W1.0 | — | High |
| MS-02 Project Foundation | 1.00 | 0.30 | 0.20 | **1.50** | W1.0 | W2.5 | MS-01 | High |
| MS-03 Authentication | 1.30 | 0.50 | 0.20 | **2.00** | W2.5 | W4.5 | MS-02 | Medium |
| MS-04 Railway Data and Search | 2.40 | 0.80 | 0.30 | **3.50** | W4.5 | W8.0 | MS-03 | Medium |
| MS-05 Booking and Seat Allocation | 1.70 | 0.60 | 0.20 | **2.50** | W8.0 | W10.5 | MS-04 | Medium |
| MS-06 SSLCommerz Payment Integration | 2.30 | 0.90 | 0.30 | **3.50** | W10.5 | W14.0 | MS-05 | Low–Medium |
| MS-07 Complete Customer Booking Journey | 1.30 | 0.50 | 0.20 | **2.00** | W14.0 | W16.0 | MS-06 | Medium |
| MS-08 Admin Functionality | 1.70 | 0.60 | 0.20 | **2.50** | W16.0 | W18.5 | MS-06, MS-07 | Medium |
| MS-09 QA and Deployment Readiness | 0.80 | 0.90 | 0.30 | **2.00** | W18.5 | W20.5 | MS-07, MS-08 | Medium |
| Integration buffer | — | — | 1.50 | **1.50** | W20.5 | W22.0 | MS-09 | — |
| **Total** | **13.00** | **5.35** | **3.65** | **22.00** | **W0.0** | **W22.0** | | |

Totals: build 13.0 weeks, test 5.35 weeks (~26%), milestone buffers 2.15 weeks, final integration buffer 1.5 weeks.

---

## 3. Milestone dependencies

| Milestone | Hard predecessors | Can overlap with | What the overlap requires |
|---|---|---|---|
| MS-01 | — | — | — |
| MS-02 | MS-01 | — | — |
| MS-03 | MS-02 | MS-04 data layer | Catalog schema/service work can start once MS-02 is stable; admin HTTP waits for MS-03 |
| MS-04 | MS-03 | MS-03 frontend polish | Search UI can be built against the contract while auth pages are finalized |
| MS-05 | MS-04 | MS-04 search UI polish | Seat UI can start once availability endpoints are stable |
| MS-06 | MS-05 | MS-07 confirmation UI | Confirmation/bookings UI can start against mocks while payments are integrated |
| MS-07 | MS-06 | MS-08 backend | Admin backend work that does not need tickets/outbox can start after MS-06 |
| MS-08 | MS-06, MS-07 | MS-07 late tasks | Admin UI/Operator waits for tickets/outbox; backend admin work can start earlier |
| MS-09 | MS-07, MS-08 | — | Requires both customer and admin journeys |

The dependency graph, not the table order, is authoritative: `docs/planning/dependency_map.md` §5–§7.

---

## 4. Critical path

The baseline solo critical path is:

```text
MS-01 → MS-02 → MS-03 → MS-04 → MS-05 → MS-06 → MS-07 → MS-09
```

Why these milestones and not others:

- **MS-01 → MS-02** is unavoidable: every stateful module needs validated configuration, a Mongo transaction path, and indexes.
- **MS-03 is on the path** because booking, checkout, and admin endpoints require an authenticated identity and role.
- **MS-04 is on the path** because a booking needs a schedule, fares, seats, and seeded `seat_inventory`.
- **MS-05 → MS-06** is the payment spine: hold → payment record → session → IPN → finalize.
- **MS-07 is on the path to AC1** because a paid booking is not the acceptance criterion; an e-ticket and a completed journey are.
- **MS-08 is not on the solo critical path to AC1.** It is required for MVP acceptance (AC6/AC7) and for AC9 sign-off, so it sits before MS-09 on the solo plan.
- **MS-09 is the release gate**, not a “nice to have.”

With a second developer, the path can shorten at the `MS-06 → MS-07 / MS-08` fork; see §5.

---

## 5. Parallel work and capacity scenarios

### 5.1 Parallel streams on the baseline

| Stream | Milestones | What can run concurrently | Limitation |
|---|---|---|---|
| Backend foundation | MS-02 | Client scaffold, CI, doc review | One developer cannot fully parallelize |
| Auth + catalog | MS-03, MS-04 | Auth backend and catalog data layer | Admin HTTP routes need auth |
| Product UI | MS-04–MS-07 | Search, seat, confirmation screens can be built against the contract | Integration waits for endpoints |
| Payments | MS-06 | Checkout and IPN are siblings after payment records | Finalize joins them |
| Customer + admin | MS-07, MS-08 | Admin backend can start after MS-06 | Admin UI/Operator waits for tickets |

### 5.2 Two-developer scenario (illustrative)

If a second developer is available and can own the admin stream:

| Change | Effect |
|---|---|
| MS-08 backend starts at W14, in parallel with MS-07 | Admin backend finishes around W16.5 |
| MS-08 UI/Operator starts at W16, after tickets exist | MS-08 finishes around W18.0 |
| MS-09 starts at W18.0 instead of W18.5 | About **0.5–1.0 week** saved |
| MS-04 frontend runs alongside MS-03 backend | About **0.5–1.0 week** saved earlier |
| Illustrative total | **~19–20 weeks** instead of 22 |

This is not a promise. The saving depends on clean handoffs, a stable API contract, and the second developer not blocking on reviews.

---

## 6. Testing and buffer allocation

| Milestone | Build | Test | Buffer | Test share | What the test time covers |
|---|---:|---:|---:|---:|---|
| MS-01 | 0.50 | 0.25 | 0.25 | 25% | Traceability, doc checks, approval |
| MS-02 | 1.00 | 0.30 | 0.20 | 20% | Env, transactions, indexes, helpers |
| MS-03 | 1.30 | 0.50 | 0.20 | 25% | Auth endpoints, JWT, RBAC, cookies |
| MS-04 | 2.40 | 0.80 | 0.30 | 23% | Catalog, schedules, seed, search, availability |
| MS-05 | 1.70 | 0.60 | 0.20 | 24% | Concurrency, PNR, idempotency, expiry |
| MS-06 | 2.30 | 0.90 | 0.30 | 26% | IPN, validation, finalize, sandbox |
| MS-07 | 1.30 | 0.50 | 0.20 | 25% | Tickets, cancellation, return, E2E |
| MS-08 | 1.70 | 0.60 | 0.20 | 24% | Admin authz, refunds, reports, audit |
| MS-09 | 0.80 | 0.90 | 0.30 | 45% | Regression, security, accessibility, deploy |
| Integration buffer | — | — | 1.50 | — | Cross-milestone defects, environment surprises |

Rules:

- Do not “borrow” the MS-09 test budget to finish MS-05 or MS-06.
- A milestone buffer is spent inside that milestone; unused buffer does not automatically roll forward.
- The final 1.5-week integration buffer is for cross-stream defects and deployment surprises, not new scope.
- If a milestone consumes its buffer, the next dependent milestone moves; the test share is not reduced.

---

## 7. Capacity scaling

The estimate assumes 30 productive hours per week. Scaling is approximate because dependencies add fixed waiting time.

| Capacity | Approximate total | Notes |
|---|---:|---|
| 40 h/week | 17–18 weeks | Diminishing returns; review and test time do not compress linearly |
| 30 h/week (baseline) | 22 weeks | The plan in §2 |
| 25 h/week | 26 weeks | ~1.2× the baseline |
| 20 h/week | 31–33 weeks | ~1.5× the baseline |
| 2 developers, ~60 h/week combined | 19–20 weeks | Only with the split in §5.2 |

Formula for a rough update: `adjusted duration ≈ baseline duration × (30 / actual weekly hours)`, then add the fixed integration buffer. Do not scale the 1.5-week integration buffer by the same factor.

---

## 8. Major risks affecting the timeline

| ID | Risk | Likelihood | Impact | Affected milestones | Mitigation / contingency |
|---|---|---|---|---|---|
| TR-01 | SSLCommerz sandbox behaviour differs (duplicate `tran_id`, refund API, validation response shape) | High | High | MS-06, MS-07 | Verify in MS-01/MS-06; keep 1–2 weeks of contingency; stub validation for local tests |
| TR-02 | Local/Atlas Mongo transaction or connectivity problems | Medium | High | MS-02, MS-05, MS-06 | Single-node replica set documented; Atlas region close to functions; early transaction test |
| TR-03 | Auth cookie/Next rewrite/JWKS cold-start issues | Medium | High | MS-03, MS-07 | Verify in preview early; session fallback; public “sign in to view” return page |
| TR-04 | Concurrency defects found late | Medium | High | MS-05, MS-09 | Build the concurrency suite with the feature, not after; seven-case gate |
| TR-05 | Refund API access or identifiers unavailable | Medium | High | MS-06, MS-08 | Verify sandbox access in MS-01; keep refunds queued and retryable; admin override path |
| TR-06 | Vercel Cron cannot meet the sweep cadence | Medium | Medium | MS-05 | Lazy expiry is authoritative; choose Pro 1/min or an external scheduler; +0.5 week |
| TR-07 | PDF library too large or unsupported on Vercel | Low | Medium | MS-07 | Pure-JS PDF library; bundle-size check in MS-02/MS-07 |
| TR-08 | Role-model and Docker/AC9 conflicts surface late | Medium | Medium | MS-01, MS-08, MS-09 | Resolve in MS-01; record an approved amendment if needed; +0.5 week |
| TR-09 | Developer availability drops below 30 h/week | High | High | All | Use §7 scaling; protect the critical path; defer P2 polish |
| TR-10 | Scope creep (waitlist, multi-leg, dynamic pricing, partial refunds) | Medium | High | All | MVP boundary from PRD §5; new scope goes to a post-MVP list |
| TR-11 | Review/approval latency | Medium | Medium | MS-01, MS-08, MS-09 | Same-week review expectation; pre-read the docs; timebox sign-off |
| TR-12 | Email provider integration adds work | Low | Low | MS-07 | Use a log/sandbox adapter for MVP; real provider is a separate task |
| TR-13 | Payment validation API outage during test windows | Medium | Medium | MS-06 | Mock the validation API for deterministic tests; retry against sandbox |
| TR-14 | Data seeding or inventory repair defects | Medium | Medium | MS-04, MS-05 | Publish/repair counts as a gate; idempotent seed script; repair endpoint |

---

## 9. How to keep this timeline editable

1. **Change durations, not IDs.** Update the `Build`, `Test`, `Buffer`, and `Total` cells; keep the milestone IDs stable.
2. **Cascade start/end.** When a milestone’s end moves by `Δ`, move every dependent milestone by the same `Δ` unless the dependency table says the work can overlap.
3. **Keep the test share.** If build time grows, test time grows with it; do not absorb testing into the buffer.
4. **Protect the integration buffer.** Spend it only on cross-stream defects, environment setup, or deployment surprises.
5. **Record every change.** Use the log below; a date change without a scope/decision note is not a plan change.

### Change log

| Date | Change | Reason | Owner |
|---|---|---|---|
| 2026-12-04 | Initial baseline: 22 weeks at 30 h/week, 1 developer | Planning stage 04 | — |
| 2026-12-04 | Added re-baseline note: bottom-up task roll-up is 121.5 person-days, about 28 weeks with buffers; the 22-week table is retained as the top-down target | Task breakdown roll-up (`task_breakdown.md` §10) | — |
| | | | |

### Conversion to calendar dates

When a start date is agreed:

```text
calendar date = kickoff date + (relative week × 7 days)
working-day adjustments apply to the actual team calendar
```

Keep the relative table as the source of truth; calendar dates are a derived view.
