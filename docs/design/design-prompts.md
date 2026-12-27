# Railway Express Tickets — Step-by-Step Design Prompts

A sequential prompt playbook for designing and building the UI in `client/`.
Run the steps in order. Each prompt is self-contained and ends with a "Done when"
gate; do not start the next step until the gate passes.

- **Scope:** visual design and frontend implementation only. No backend features.
- **Mode:** static design pass. Use typed fixtures; do not call the API yet.
- **Source of truth:** `docs/ui-ux.md` for routes and screens, `docs/api-specification.md`
  for data shapes, `docs/business-rules.md` for states and rules.
- **Stack:** Next.js 15 App Router, TypeScript, Tailwind CSS 4, shadcn `base-nova`
  with Base UI. No Radix, no `tailwind.config.*`.

---

## How to use this file

1. Paste the **Shared context** block at the start of a fresh agent session.
2. Paste **one step prompt** at a time.
3. Review the output against that step's "Done when" list.
4. Commit the step before moving on, so visual regressions are easy to isolate.

| Step | Output | Route(s) |
|---|---|---|
| 0 | Scope and data contracts confirmed | — |
| 1 | Art direction, tokens, type scale | `globals.css` |
| 2 | App shell, header, footer, admin frame | layout files |
| 3 | Home | `/` |
| 4 | Search results | `/search` |
| 5 | Journey detail | `/trains/[scheduleId]` |
| 6 | Seat selection | `/trains/[scheduleId]/seats` |
| 7 | Checkout | `/checkout` |
| 8 | Payment handoff | `/checkout/payment` |
| 9 | Payment returns | `/payment/{success,fail,cancel}` |
| 10 | Confirmation and e-ticket | `/bookings/[id]/confirmation` |
| 11 | My bookings and detail | `/bookings`, `/bookings/[id]` |
| 12 | Auth and profile | `/login`, `/register`, `/profile` |
| 13 | Admin dashboard and catalog | `/admin/**` |
| 14 | Admin operations | `/admin/{bookings,payments,reports,users,audit}` |
| 15 | Operator validation | `/operator/validate` |
| 16 | States and feedback | shared components |
| 17 | Responsive and accessibility pass | all routes |
| 18 | Design QA and handoff | — |

---

## Shared context

Paste this before every step.

```text
You are the design lead and frontend engineer for Railway Express Tickets, a
Bangladesh intercity railway booking app. The repo is a two-project setup:
client/ is Next.js 15 App Router + TypeScript + Tailwind CSS 4 + shadcn/ui
(base-nova, Base UI, not Radix); server/ is Express and is out of scope.

Read before writing code:
- docs/ui-ux.md — approved routes, components, responsive and state rules
- docs/PRD.md — roles (passenger, admin, operator) and MVP scope
- docs/business-rules.md — booking, hold, cancellation, payment rules
- docs/workflows.md — passenger and admin flows
- docs/api-specification.md — envelopes, error codes, decimal-string money
- AGENTS.md — repo conventions

Hard constraints:
- Do not invent API endpoints or backend behavior. Design against the documented
  contracts. If a field is unclear, use a typed placeholder and leave TODO(api).
- Do not fetch from components. Keep data access behind client/src/services/*.
- For this design pass, use typed fixtures in the owning feature folder. No
  network calls, no auth guards, no server actions.
- Money is a decimal string in the API. Display it as BDT (৳) and never recompute
  a total by summing floats in the UI. Use integer paisa only if a comparison is
  genuinely needed.
- All client routes live under the existing route groups: (public), (auth),
  (booking), (dashboard). Route groups do not change URLs. Payment returns are
  top-level /payment/{success,fail,cancel}.
- Use shadcn components from client/src/components/ui. Add new ones with the
  project's base-nova setup; do not hand-roll Radix primitives.
- Tailwind CSS 4: theme tokens live in client/src/app/globals.css. Do not create
  tailwind.config.*.
- Every screen must work at 360 px, 768 px, and 1280 px, with visible keyboard
  focus and prefers-reduced-motion respected.
- No lorem ipsum in the final output. Write real, plain copy for a booking tool.

Report what you changed, the files touched, and any open questions. Do not
silently change approved routes or requirements.
```

---

## Step 0 — Confirm scope and data contracts

```text
Before designing anything, produce a one-page design brief in
docs/design/00-brief.md that confirms:

1. The three roles and the jobs each one hires the app to do.
2. The end-to-end passenger flow, in order, with the route for each screen.
3. The admin flow, grouped as Catalog, Operations, Insight, and Access.
4. The Operator flow.
5. The data each screen needs, mapped to the documented API shapes. List any
   field that is not yet specified as an open question.
6. The five states every data screen must handle: loading, empty, error, partial,
   and success.
7. What is explicitly out of scope for this design pass.

Do not write UI code in this step. Do not invent endpoints. End with a short
list of decisions that need approval before Step 1.
```

**Done when:** `docs/design/00-brief.md` exists, routes match `docs/ui-ux.md`,
and open questions are listed rather than guessed.

---

## Step 1 — Art direction, tokens, and type scale

```text
Establish the visual identity for Railway Express Tickets and write it into
docs/design/01-art-direction.md plus the theme tokens in
client/src/app/globals.css.

Recommended direction — use it unless you can justify a stronger one in the doc:
"Printed timetable." The product is a working booking tool, so the design borrows
from railway timetables and ticket stock rather than travel-magazine imagery:
tabular numerals, hairline rules that separate real data, a route line that
carries the journey through the flow, and ticket-stub cut lines used only where
something is actually detachable (the e-ticket).

Palette (convert to oklch and expose as shadcn tokens):
- paper / background   #F3F5F0
- ink / foreground     #121A16
- rail green / primary #14563C
- signal amber / accent #C97B12
- alert red / destructive #A93B32
- rule / border        #CDD6CB

Type:
- Display: "Instrument Serif" for page and section titles only.
- UI/body: "Archivo" for everything else.
- Data: "IBM Plex Mono" for times, PNR, fares, seat numbers, and table numerics.
- Use next/font. Set --font-heading, --font-sans, and a data font token.
- Define a type scale with clear steps; body line length under 80 characters.

Layout:
- Left-aligned, max-w-7xl content, 12-column desktop grid.
- The booking flow uses a sticky "journey rail" on desktop: origin, destination,
  date, and current step. On mobile it collapses to a one-line route strip.
- One memorable structural device only: the journey rail. Keep the rest quiet.

Motion:
- One orchestrated page-load reveal on the home page only.
- State motion for seat selection, hold countdown, and payment status.
- No scroll-triggered animations, no hover lift on every card.

Avoid the generated-page defaults: warm cream + terracotta, near-black + acid
green, SaaS card grids with one radius and one shadow, all-caps eyebrow labels,
and decorative gradient washes.

Deliverables:
- docs/design/01-art-direction.md with palette, type roles, layout rules, motion
  rules, and three "do not" examples.
- Updated light and dark tokens in globals.css. Keep existing token names.
- A /design-preview page (temporary, not linked) showing type scale, colors,
  buttons, inputs, badges, and a sample timetable row.

Done when the preview renders in both themes, contrast passes WCAG AA for text,
and no component hardcodes a hex value.
```

**Done when:** tokens are in `globals.css`, the art-direction doc exists, and
the preview page renders at all three breakpoints.

---

## Step 2 — App shell and navigation

```text
Build the shared shell.

Public shell (client/src/components/layout):
- Header: wordmark, primary nav (Search, My bookings when signed in), theme
  toggle if the theme supports it, and an account menu. On mobile, collapse nav
  into a sheet.
- Footer: support, terms, and a short service note. Keep it low-contrast and
  quiet.
- A skip link to main content.
- Active-route styling must be visible without relying on color alone.

Admin shell:
- Fixed sidebar at >=1024 px; sheet drawer below.
- Groups: Dashboard; Catalog (Stations, Trains, Routes, Schedules); Operations
  (Bookings, Payments); Insight (Reports); Access (Users, Audit).
- Compact top bar with page title, breadcrumbs, and account menu.
- Sidebar items use icons plus labels; the current item has a rail-green edge
  marker, not a filled pill.

Operator shell:
- Minimal header with wordmark and sign-out. No passenger navigation.

Rules:
- Do not put page content in the root layout; each route group owns its shell.
- Use the journey rail component only inside the booking flow, not in admin.
- Keep the header sticky only on the booking flow; let marketing pages scroll.

Deliverables:
- client/src/components/layout/public-header.tsx
- client/src/components/layout/public-footer.tsx
- client/src/components/layout/admin-sidebar.tsx
- client/src/components/layout/admin-topbar.tsx
- client/src/components/layout/route-strip.tsx
- Shell layouts for (public), (booking), (dashboard), admin, and operator.

Done when keyboard tab order is logical, the mobile drawer traps focus, and the
shells render with placeholder children at 360/768/1280 px.
```

---

## Step 3 — Home page

```text
Design the home page at client/src/app/(public)/page.tsx.

Job: get a passenger into a valid search in under ten seconds.

Structure:
1. A compact hero built around the search widget, not around a slogan. The
   headline names the service plainly; the widget is the visual anchor.
2. Search widget: origin, destination, date, class, passengers. Swap control,
   validation, and a clear primary action. Use station names and codes.
3. A "Today's departures" strip using the timetable row component: route, times,
   duration, fare from, and availability. This is real product content, not
   decoration.
4. Popular routes as a short list with fare and duration, not as image cards.
5. A three-step explanation of how booking works: choose a train, hold seats,
   pay and get the ticket. Only number these because they are a real sequence.
6. A quiet trust strip: sandbox payments, e-ticket delivery, cancellation policy.

Copy:
- Sentence case, active voice, no exclamation marks.
- The CTA says what happens: "Search trains".
- Empty or invalid search shows inline guidance, not a toast.

Responsive:
- Mobile: widget stacks, date and class become full-width controls, primary
  action is a sticky bottom button after the first scroll.
- Desktop: widget spans the content width above the results strip.

Use fixtures typed from the documented schedule shape. Do not fetch.

Done when the page has one clear primary action, the first viewport contains the
search widget, and the page reads well with images disabled.
```

---

## Step 4 — Search results

```text
Design client/src/app/(booking)/search/page.tsx.

Job: compare trains quickly and choose one.

Structure:
- A compact search summary bar that can be edited in place.
- Filters: departure window, class, availability, and fare range. Mobile uses a
  sheet; desktop uses a left column.
- Results as timetable rows, not identical cards. Each row shows departure and
  arrival times in the data face, duration, train name and number, route, classes
  with fares, and seats left. The selected or recommended row gets a rail-green
  edge marker.
- Sort control: departure, duration, fare.
- Result count and active filters as removable chips.
- Pagination or "load more" with a clear end state.

States:
- Loading: skeleton rows that preserve the timetable rhythm.
- Empty: explain no trains for this date, offer adjacent dates and a reset.
- Error: inline banner with retry, filters preserved.
- Sold out: show the row with a disabled action and an alternate class link.

Rules:
- Do not hide the fare behind a click.
- Do not use a grid of equal cards; the timetable row is the identity.
- Keep the journey rail visible on desktop.

Done when a passenger can compare three trains without opening a detail page and
every filter is keyboard operable.
```

---

## Step 5 — Journey detail

```text
Design client/src/app/(public)/trains/[scheduleId]/page.tsx.

Job: confirm the journey and move to seat selection with confidence.

Structure:
- Journey header: train name and number, origin to destination, date, duration.
- A vertical stop timeline with arrival, departure, distance, and platform when
  available. The origin and destination stops are emphasized; intermediate stops
  stay quiet.
- Fare table by class: class name, fare, availability, and a select action.
- Coach summary: coach labels and seat counts, not a full seat map here.
- A sticky summary panel on desktop with date, passengers, selected class, fare,
  and "Select seats". On mobile it becomes a bottom bar.
- Policy notes: hold duration, cancellation window, and e-ticket delivery.

States:
- Schedule cancelled: replace actions with a clear notice and a search link.
- Class sold out for the segment: show the fare but disable selection.
- Unknown schedule: use the not-found pattern, not a blank page.

Rules:
- Segment-aware availability must be described in plain language, e.g. "Seats
  available for Dhaka to Chattogram", not just "available".
- Do not show a seat map on this page.

Done when the page answers "what am I buying, when does it leave, and what does
it cost" above the fold on desktop and within two scrolls on mobile.
```

---

## Step 6 — Seat selection

```text
Design client/src/app/(public)/trains/[scheduleId]/seats/page.tsx.

Job: choose seats for the whole segment without ambiguity or double-booking.

Structure:
- Coach tabs with class, coach label, and available count.
- Seat map: a real grid with aisle, door, and luggage cues. Seat states:
  available, selected, held by someone else, sold, and unavailable for this
  segment. Use color plus icon plus text in the legend; never color alone.
- Seat detail popover: seat number, class, fare, and segment availability.
- Selection summary: passengers, seats chosen, fare per seat, total as a
  decimal-string display, and a hold countdown once seats are held.
- Primary action: "Hold seats and continue". Disabled until the selection count
  matches the passenger count.
- A "change class" path that preserves the journey.

Interaction:
- Full keyboard support: arrow keys move between seats, Space toggles, Enter
  opens details. Announce selection changes with aria-live.
- Seat race: when a seat is taken, keep the rest of the selection, mark the lost
  seat, and show an inline alert with a refresh action.
- Countdown warns at two minutes and at expiry; expiry returns the seats to
  available and disables continue.

Rules:
- Do not compute the total by summing floats; display the server-provided fare
  strings.
- Do not use a canvas for the seat map; use semantic buttons in a grid.
- Mobile: horizontal coach tabs, pinch-free seat grid, summary in a sticky sheet.

Done when a keyboard-only user can select two seats, hear the selection count,
and reach the checkout CTA.
```

---

## Step 7 — Checkout and passenger details

```text
Design client/src/app/(booking)/checkout/page.tsx.

Job: collect accurate passenger details and confirm the fare before payment.

Structure:
- Two-column desktop layout: forms on the left, sticky fare summary on the right.
  Mobile stacks with the summary collapsible above the CTA.
- Passenger forms: one block per seat, with name, age, gender, and ID type/number
  as documented. Mark optional fields clearly.
- Contact block: email and phone, with a note that the e-ticket goes to the email.
- Fare summary: base fare per passenger, fees, discount, total, all as decimal
  strings. Show the PNR only after the booking is created, not here.
- Terms checkbox with a link to the cancellation policy.
- Primary action: "Continue to payment". Secondary: "Back to seats".
- Hold countdown remains visible.

States:
- Validation: field-level messages, summary link at the top, focus moves to the
  first invalid field.
- Hold expired: block submission and offer "Select seats again".
- Fare changed: show a diff and require acknowledgement.

Rules:
- Do not prefill passenger names from the account unless the API contract allows
  it; if it does, make the source visible and editable.
- Do not offer a coupon field unless the documented API supports coupons; if it
  does, show applied and rejected states.
- Do not ask for payment details on this page.

Done when the form can be completed with the keyboard, errors are announced, and
the total matches the summary without client-side arithmetic.
```

---

## Step 8 — Payment handoff

```text
Design client/src/app/(booking)/checkout/payment/page.tsx.

Job: hand off to SSLCommerz Hosted Checkout without implying the payment is done.

Structure:
- A focused, low-distraction page: booking reference, amount, and a short
  explanation of what happens next.
- Primary action: "Pay with SSLCommerz". It opens the hosted checkout; there is
  no inline card form.
- Pending state after handoff: "Waiting for payment confirmation" with the
  booking reference, a spinner that respects reduced motion, and a note that the
  page will update automatically.
- Secondary action: "Return to booking" and a support link.
- A visible hold countdown, because the hold can expire during payment.

Rules:
- Never show a success state from this page. Success is only shown after the
  server confirms via the return page or reconciliation.
- Do not display or request card data.
- Do not trust URL parameters for amount or status.
- If the hold has expired, replace the pay action with an explanation and a
  search link.

Done when the page cannot be mistaken for a receipt and the pending state is
announced to screen readers.
```

---

## Step 9 — Payment return pages

```text
Design client/src/app/payment/{success,fail,cancel}/page.tsx as one shared
component with three variants.

Job: reconcile the payment and tell the passenger the truth.

Rules:
- The URL is untrusted. On mount, require auth, then call the documented
  reconcile endpoint once and render from the server response.
- Show a neutral "Checking your payment" state while reconciling. Never flash
  "Payment successful" before the server confirms.
- Success: show PNR, route, date, seats, amount, and links to the e-ticket and
  My bookings.
- Fail: explain what happened in plain language, keep the booking reference,
  and offer "Try payment again" when the hold is still valid.
- Cancel: confirm that no charge was made and that seats are held until the
  countdown ends, with a retry action.
- Session missing: show "Sign in to view this booking" with a sign-in link that
  returns to the same page.
- Expired hold or paid-after-expiry: explain the refund path; never confirm.

Structure:
- One status panel, a booking summary, and one primary next action.
- Use the route strip, not a celebratory full-screen illustration.
- Keep confetti and similar effects out of all three variants.

Done when each variant renders correctly with a mocked server response, and no
variant can show success from URL data alone.
```

---

## Step 10 — Confirmation and e-ticket

```text
Design client/src/app/(dashboard)/bookings/[id]/confirmation/page.tsx.

Job: give the passenger a durable record they can show or download.

Structure:
- Confirmation header: PNR in the data face, booking status, and journey summary.
- Ticket stub: a detachable-looking panel with a cut line used structurally. It
  contains train, route, date, departure, coach, seats, passengers, and fare.
- QR placeholder that clearly says it is a placeholder until ticketing lands.
- Actions: "Download e-ticket" (PDF), "Add to calendar" only if supported, and
  "My bookings".
- A short "What happens next" note: arrive early, carry ID, cancellation window.

Rules:
- The ticket must remain readable in black and white.
- Do not put the full PNR in the page title or analytics events.
- Print stylesheet: hide navigation, keep the ticket on one page.

Done when the ticket prints legibly on A4 and the PNR is the most prominent
element after the page title.
```

---

## Step 11 — My bookings and booking detail

```text
Design client/src/app/(dashboard)/bookings/page.tsx and
client/src/app/(dashboard)/bookings/[id]/page.tsx.

List page:
- Tabs or filters for upcoming, completed, cancelled, and expired.
- Each booking as a timetable-style row: route, date, PNR, status badge, amount,
  and one primary action (view, pay, or download).
- Empty state: explain there are no bookings and link to search.
- Cancelled bookings show the refund status, not just "cancelled".

Detail page:
- Journey summary, passenger and seat table, payment summary, and status history.
- Actions depend on state: pay while held, cancel while allowed, download when
  confirmed, retry when payment failed.
- Cancellation dialog: show the refund estimate and policy before confirming.
- Destructive actions use the alert color and require explicit confirmation.

Rules:
- Status is communicated with text plus icon, not color alone.
- Do not show a cancel action that the business rules forbid.
- Keep amounts as decimal strings.

Done when every booking state has a clear primary action and no dead ends.
```

---

## Step 12 — Auth and profile

```text
Design client/src/app/(auth)/login/page.tsx,
client/src/app/(auth)/register/page.tsx, and
client/src/app/(dashboard)/profile/page.tsx.

Auth:
- A calm, single-column form with the product wordmark and a short value
  statement. No split-screen stock photo.
- Login: email, password, show/hide, submit, and a link to register.
- Register: name, email, password, confirm, and terms. Role is never selectable;
  new accounts are passengers.
- Errors: field-level for validation, form-level for invalid credentials. Never
  reveal whether an email exists.
- Loading disables double submit and announces progress.
- After success, return to the page the user came from, or `/dashboard` when
  no safe destination was requested. The navbar shows the signed-in user's
  initials, name, and role.

Profile:
- Name, email, password change, and session/sign-out.
- Email change requires verification; show the pending state.
- Password change shows strength guidance and a success toast.
- Keep the page compact; no dashboard cards for single fields.

Done when both auth pages pass keyboard and screen-reader checks and the
register form cannot submit a role.
```

---

## Step 13 — Admin dashboard and catalog

```text
Design the admin area under client/src/app/admin/.

Dashboard (/admin):
- KPI row: revenue, bookings, occupancy, cancellations. Each KPI shows a value,
  a label, and a comparison period. No decorative gradients.
- Revenue chart with a readable axis and a table fallback.
- Recent bookings table with status and amount.
- Today's departures with occupancy bars.

Catalog:
- /admin/stations, /admin/trains, /admin/trains/[id]/coaches, /admin/routes,
  /admin/schedules.
- One DataTable pattern: search, filters, sortable columns, pagination, row
  actions, and a create dialog. Destructive actions use a confirm dialog.
- Route editor: ordered stops with sequence, distance, and arrival/departure
  offsets. Validate at least two stops and strictly ascending sequence.
- Schedule editor: date, train, route, fares per class, and publish/cancel.
- Coach/seat layout editor: grid configuration with a live preview and seat
  class labels.

Rules:
- Dense but calm: smaller type, clear row rhythm, no oversized cards.
- Use the data face for IDs, times, and money.
- Every table has an empty state that explains what to create first.
- Admin mutations are visually distinct from passenger actions; never reuse the
  passenger booking CTA style for destructive catalog actions.

Done when an admin can create a station, a route with three stops, and a
published schedule without leaving the keyboard.
```

---

## Step 14 — Admin operations

```text
Design /admin/bookings, /admin/payments, /admin/reports, /admin/users, and
/admin/audit.

Bookings:
- Filter by status, PNR, schedule, and date. Detail drawer with passengers,
  seats, payment, and status history. Cancel with a reason and refund preview.

Payments:
- List with transaction id, booking, amount, status, and risk flag. Detail shows
  the validation result and refund action. Refunds require a reason and confirm.

Reports:
- Date range, revenue, occupancy, and cancellations. Export CSV. Charts must
  have a table equivalent.

Users:
- Role change with a confirmation that explains the effect. Never allow a user
  to demote themselves accidentally. Show last sign-in and status.

Audit:
- Read-only table filtered by actor, action, and date. Each row shows the
  before/after summary in a detail panel.

Rules:
- These screens are for repeated daily use: prioritize scanability over
  decoration.
- Status colors follow the same semantic tokens as the passenger side.
- Do not expose secrets, full payment payloads, or internal stack traces.

Done when each table has loading, empty, error, and filtered-empty states.
```

---

## Step 15 — Operator validation

```text
Design client/src/app/operator/validate/page.tsx.

Job: validate a ticket in seconds, often on a phone in poor light.

Structure:
- A single large input for PNR or QR scan, with a clear "Validate" action.
- Camera scan entry point with a manual fallback.
- Result panel: valid, already used, cancelled, wrong train, or not found. Each
  result states the passenger name, route, date, coach, and seats when valid.
- Recent validations for the current session, kept short.
- Large touch targets and high contrast; this is a field tool.

Rules:
- Do not show payment details.
- Do not allow editing catalog or bookings from this role.
- Offline or network failure must say so plainly and offer retry.

Done when the page is usable one-handed at 360 px and the result is announced to
screen readers.
```

---

## Step 16 — States, feedback, and motion

```text
Create the shared state and feedback components in
client/src/components/shared and client/src/components/features.

Components:
- EmptyState: icon, one-sentence explanation, one action.
- ErrorState: what happened, what to do, retry.
- LoadingState: skeletons that match the final layout rhythm.
- StatusBadge: text plus icon for held, confirmed, cancelled, expired, failed,
  refunded.
- CountdownTimer: visible and announced; warns at two minutes and at expiry.
- ConfirmDialog: title, consequence, confirm label that repeats the action.
- Toast policy: only for minor confirmations; never for payment success.

Motion:
- Respect prefers-reduced-motion.
- Use motion to show change: seat selected, hold started, payment confirmed.
- Do not animate every section on scroll.
- Keep durations short and consistent.

Copy:
- Errors explain the cause and the next action, without apologizing.
- Empty states invite the next step.
- Buttons keep the same verb through the flow.

Done when every async screen can render all five states with fixtures and no
layout shift between them.
```

---

## Step 17 — Responsive and accessibility pass

```text
Audit every route at 360, 768, 1024, and 1280 px.

Responsive:
- No horizontal scroll.
- Sticky CTAs do not cover form fields or the footer.
- Tables switch to a readable stacked pattern or a deliberate horizontal scroll
  with a visible cue.
- Seat map remains usable without pinch zoom.
- Admin sidebar becomes a sheet below 1024 px.

Accessibility:
- One h1 per page; headings in order.
- Visible focus ring on every interactive element.
- Seat map and charts have text equivalents.
- Color is never the only signal.
- Forms have labels, descriptions, and error associations.
- Dialogs and sheets trap focus and restore it on close.
- Live regions announce hold expiry, payment status, and seat changes.
- Contrast meets WCAG AA in both themes.
- prefers-reduced-motion disables non-essential motion.

Deliverable: docs/design/02-accessibility-audit.md with a route-by-route table of
issues found and fixed, plus any accepted exceptions.

Done when the audit table has no open blocker and keyboard-only navigation can
complete the full booking flow.
```

---

## Step 18 — Design QA and handoff

```text
Run the final design review and write docs/design/03-handoff.md.

Review:
1. Walk the passenger flow end to end with fixtures: home, search, journey,
   seats, checkout, payment, return, confirmation, bookings, cancel.
2. Walk the admin flow: create catalog, publish a schedule, inspect a booking,
   refund a payment, change a role, read the audit log.
3. Walk the Operator flow.
4. Capture screenshots at 360, 768, and 1280 px for each key screen.
5. Check copy consistency: one name per action, sentence case, no filler.
6. Check that no screen invents an endpoint or trusts URL data.
7. Check that no component hardcodes color, spacing, or radius outside tokens.
8. Check dark mode and print styles.

Handoff doc:
- Screen inventory with route, purpose, and owner component.
- Token and typography reference.
- Component inventory with props and states.
- Fixtures used and where they must be replaced by services.
- Known gaps and the task IDs that will close them.
- Screenshot index.

Done when the doc is complete, the build and lint pass, and the remaining work
is expressed as tasks rather than vague notes.
```

---

## Appendix A — Prompt sequence checklist

- [ ] Step 0 brief approved
- [ ] Step 1 tokens and preview approved
- [ ] Step 2 shells render at three breakpoints
- [ ] Step 3 home
- [ ] Step 4 search results
- [ ] Step 5 journey detail
- [ ] Step 6 seat selection with keyboard support
- [ ] Step 7 checkout
- [ ] Step 8 payment handoff
- [ ] Step 9 payment returns
- [ ] Step 10 confirmation and print
- [ ] Step 11 bookings
- [ ] Step 12 auth and profile
- [ ] Step 13 admin dashboard and catalog
- [ ] Step 14 admin operations
- [ ] Step 15 Operator
- [ ] Step 16 states
- [ ] Step 17 accessibility audit
- [ ] Step 18 handoff

## Appendix B — Design review rubric

Score each screen 1–5. Anything below 4 blocks handoff.

| Criterion | What good looks like |
|---|---|
| Job clarity | The primary action is obvious in the first viewport. |
| Identity | The timetable system is visible without being decorative. |
| Hierarchy | Type scale, rules, and spacing guide the eye in one pass. |
| Data honesty | Money, availability, and status come from the contract. |
| States | Loading, empty, error, partial, and success are designed. |
| Accessibility | Keyboard, screen reader, contrast, and reduced motion pass. |
| Responsiveness | No dead zones at 360, 768, or 1280 px. |
| Copy | Plain, specific, consistent, and free of filler. |
| Restraint | One memorable device; everything else is quiet. |
