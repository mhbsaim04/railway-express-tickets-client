# UI/UX Plan — Railway Express Tickets

Stack: Next.js 15 App Router, Tailwind CSS, shadcn/ui. Responsive-first (mobile → tablet → desktop). Accessible (WCAG AA target).

## 1. Page List & Routes

### Public / Passenger
| Route | Page | Purpose |
|---|---|---|
| `/` | Home | Hero search widget, promotions, popular routes |
| `/dashboard` | Passenger dashboard | Post-auth landing: greeting, upcoming journeys, account details |
| `/search` | Search results | Trains for origin/destination/date/class |
| `/trains/[scheduleId]` | Journey detail | Route stops, timings, fares, coach summary |
| `/trains/[scheduleId]/seats` | Seat selection | Coach tabs + interactive seat map |
| `/checkout` | Passenger details | Passenger forms, fare summary, coupon |
| `/checkout/payment` | Payment | SSLCommerz redirect / status |
| `/payment/success` | Payment return | Server-verified success state |
| `/payment/fail` | Payment return | Server-verified failure state |
| `/payment/cancel` | Payment return | Server-verified cancellation state |
| `/bookings/[id]/confirmation` | Confirmation | Success, PNR, e-ticket download |
| `/bookings` | My bookings | History, filters, cancel |
| `/bookings/[id]` | Booking detail | Passengers, seats, payment, cancel |
| `/login` | Login | Email/password |
| `/register` | Register | Create account |
| `/profile` | Profile | Name, email, password |

### Admin
| Route | Page | Purpose |
|---|---|---|
| `/admin` | Dashboard | KPIs, recent bookings, revenue chart |
| `/admin/stations` | Stations | CRUD |
| `/admin/trains` | Trains | CRUD |
| `/admin/trains/[id]/coaches` | Coaches | CRUD + seat layout |
| `/admin/routes` | Routes | CRUD + stop ordering |
| `/admin/schedules` | Schedules | CRUD, publish/cancel |
| `/admin/bookings` | Bookings | Search/filter, detail, cancel |
| `/admin/payments` | Payments | List, status, refunds |
| `/admin/reports` | Reports | Revenue, occupancy, cancellations |
| `/admin/users` | Users | Roles |
| `/admin/audit` | Audit log | Filter by actor/action/date |

### Operator
| Route | Page | Purpose |
|---|---|---|
| `/operator/validate` | Validate ticket | PNR/QR lookup, result |

## 2. Navigation Structure

- **Public header:** logo, Search, Dashboard and My Bookings (if logged in), Login/Register, signed-in user chip with initials, name, role, and sign out; mobile shows the initials avatar beside the menu.
- **Passenger sidebar (mobile drawer):** Search, My Bookings, Profile.
- **Admin sidebar (desktop) / sheet (mobile):** Dashboard, Catalog (Stations, Trains, Routes, Schedules), Operations (Bookings, Payments), Reports, Users, Audit.
- **Breadcrumbs** on detail pages.
- **Footer:** links, support, terms.

## 3. Reusable Components (shadcn/ui based)
- `Button`, `Input`, `Select`, `Calendar/DatePicker`, `Tabs`, `Card`, `Badge`, `Dialog`, `Sheet`, `Table`, `Pagination`, `Toast/Sonner`, `Skeleton`, `Alert`, `Form` + `Label`.
- Domain components:
  - `SearchWidget` (origin, destination, date, class, passengers)
  - `TrainResultCard` (times, duration, fare, availability)
  - `SeatMap` + `SeatLegend` + `CoachTabs`
  - `FareSummary`
  - `PassengerForm`
  - `BookingStatusBadge`
  - `CountdownTimer` (hold expiry)
  - `EmptyState`, `ErrorState`, `LoadingState`
  - `DataTable` (admin, sortable/filterable)
  - `StatCard`, `RevenueChart`, `OccupancyBar`

## 4. Responsive Layouts
- Mobile: single column, sticky bottom CTA (Continue/Proceed to pay), collapsible filters.
- Tablet: 2-column search results + map preview.
- Desktop: max-w-7xl container; search sidebar + results; seat map + summary side panel.
- Admin: fixed sidebar ≥1024px; sheet drawer below.

## 5. Booking Flow Screens
1. **Home** → search widget.
2. **Results** → filter/sort, select train.
3. **Journey detail** → stops timeline, fares, "Select seats".
4. **Seat selection** → coach tabs, seat states, selection count, hold timer, CTA.
5. **Checkout** → passenger forms, fare breakdown, coupon, terms.
6. **Payment** → redirect to SSLCommerz; pending state; return handler.
7. **Confirmation** → success, PNR, QR, download PDF, "My bookings".

## 6. States

### Loading
- Skeletons for result cards, seat map, tables.
- Button spinners during submit; disable double-submit.
- Payment pending screen with polling/status.

### Empty
- No trains: message + nearby dates suggestion + reset filters.
- No bookings: illustration + "Search trains" CTA.
- No seats: "Sold out for this segment" + alternate class/date.

### Error
- Field-level validation messages under inputs.
- API error banner with retry.
- Seat race: inline alert "Seats just taken" + refresh map.
- Payment failed: clear reason + retry / change method.

### Success
- Toast for minor actions (profile saved, seat held).
- Full-page confirmation for booking; PNR + e-ticket.
- Admin: toast + optimistic table update.

## 7. Admin Dashboard Screens
- **Dashboard:** KPI cards (revenue, bookings, occupancy, cancellations), revenue line chart, recent bookings table.
- **Catalog tables:** search, filters, pagination, row actions (edit/delete), create dialogs.
- **Schedule editor:** date, train, route, fares per class; publish/cancel.
- **Coach/seat layout editor:** grid config preview.
- **Bookings:** filter by status/PNR/schedule; detail drawer; cancel with reason.
- **Payments:** status, transaction id, amount; refund action.
- **Reports:** date range, export CSV.
- **Users:** role change with confirmation.
- **Audit:** read-only table with filters.

## 8. Accessibility & UX Notes
- Keyboard-navigable seat map; ARIA labels per seat.
- Color + icon for seat states (not color alone).
- Focus rings, skip link, semantic headings.
- Hold countdown announced; expiry warning at 2 minutes.
