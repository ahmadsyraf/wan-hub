# WAN ADVERTISING HUB (Phases 1 to 4 + Payroll)

Internal business hub for WAN ADVERTISING (Print & Signs): sign-in, roles and permissions, audit log, Orders,
Digital Job Board (TVs), Inventory and Material Cost, Smart Attendance and leave, Staff records, Finance and
Payroll (payslips). The `/calculator` page is still empty on purpose. Start with `HANDOVER.md` (go-live checklist).

Spec: *WAN ADVERTISING HUB Master Development Prompt* and the approved architecture plan.

**Status:** built and tested locally. Not deployed. No live system touched.

## Stack

React + Vite + TypeScript + Tailwind, PWA (vite-plugin-pwa). Netlify hosting. Supabase Auth, Postgres with
Row Level Security, private Storage and Realtime. All screens talk to one data layer (`src/data/contract.ts`),
so the backend can be replaced later without touching screens.

| Mode | When | Data |
|---|---|---|
| Demo | `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` not set | MOCK data in the browser only. Not secure. Red banner on every page. |
| Supabase | both variables set | Real database. Permissions enforced by RLS and database functions. |

## Run

```bash
npm install
npm run dev            # demo mode at http://localhost:5173
npm test               # unit tests (permissions, workflow, demo backend)
npm run test:db        # database tests on a throwaway local PostgreSQL 15+ (needs initdb, run as non-root)
npm run build          # production build (dist/), with PWA service worker
npm run build:preview  # demo build with hash routes and no service worker (dist-preview/)
```

Demo accounts (mock): `owner@demo.test`, `admin@demo.test`, `designer@demo.test`, `production1@demo.test`,
`production2@demo.test`, password `demo1234`.

## Go-live steps (need the Owner's approval)

1. Create two Supabase projects (staging, production) in Singapore. Run `supabase/migrations/*.sql` in order.
2. Deploy the Edge Function: `supabase functions deploy admin-users`. Check Realtime broadcast is enabled for the `wan-display` channel.
3. Create the first Owner in Supabase Auth (dashboard), then in SQL:
   `insert into profiles (id, email, full_name, role) select id, email, 'Owner name', 'owner' from auth.users where email = '...';`
4. In Supabase Auth settings: turn off public sign-ups.
5. Netlify: connect the GitHub repo, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. `netlify.toml` sets
   SPA redirects and security headers.
6. Cloudflare DNS: `hub` CNAME to the Netlify site. `calculator.wanadvertising.com` is not changed.
7. Test on staging with real phones (low-end Android Chrome, iPhone Safari, installed PWA) before production.

The Supabase client code (`src/data/supabase.ts`) and the Edge Function have not yet run against a real
Supabase project; the SQL itself is tested (`supabase/tests/*_test.sql`).

## Where the business rules live

| Rule | Code | Database |
|---|---|---|
| Draft permission matrix (Owner can change in Settings) | `src/lib/permissions.ts` | `role_permissions`, `user_permissions` |
| Confirmed rules that settings cannot override | `roleCap()` | `role_cap()` |
| Order statuses and allowed changes | `src/lib/workflow.ts` | `order_transitions`, `change_order_status()` |
| Order number `WAN-YYMM-####` (A9, still open) | `nextOrderNo()` | `set_order_no()` |

Keep the TypeScript and SQL copies in step when a rule changes.

Confirmed rules enforced regardless of settings: Material Cost and Finance are Owner only; selling price and
payment are Owner and Admin only (Designer and Production never receive them, Owner decision 21 Dec 2026);
Production never receives customer contact details; only the Owner (or an Admin the Owner allows)
can give discounts; non-owners cannot edit calculator formulas, costs or margins.

## Digital Job Board (TV displays)

Two read-only TV pages fed live from Order Management, laid out as schedule tables: `/display/office`
(Order Schedule plus Production & Installation Schedule) and `/display/workshop` (Production Schedule with the
current step, plus Installation Schedule). No separate data entry: the TVs only show
what staff already update in HUB.

- **Access:** Owner adds a screen in Settings › Displays and gets a one-time 6-digit code (10 minutes). The TV
  swaps it for its own device token, stored only as a hash. Revoke or disable at any time. The token can only call
  `get_display_feed`, `display_feed_version` and `pair_display_device`; no staff login is kept on the TV.
- **Data:** `build_display_feed()` builds the payload from a fixed list of fields. Prices, payment, costs, customer
  phone, site contact and staff contacts are never included. Customer name is off on the Workshop TV by default.
- **Live:** a data-free broadcast on channel `wan-display` (via `realtime.send`) triggers a refresh; the TV also
  polls a version number every 30 s, reconnects with back-off, keeps last data with an "outdated" banner after
  60 s offline, and reloads itself once at 3 am.
- **Section mapping:** `src/lib/displayMapping.ts`. No new order statuses. "Start design" (D1) is a timeline
  entry; production steps (D2) never change the order status.
- **Owner settings:** enable/disable, visible sections, page rotation, completed jobs, installation days ahead,
  customer name, production step list, preview.

## Schedule calendar (date pickers)

Deadline and Installation date use a calendar where each day is green (free), yellow (busy) or red (full).
Colours warn only; staff can still pick a full day. Counting (`get_schedule_load`, mirrored in `src/lib/schedule.ts`):

- **Printing:** open orders due that day with a Printing step not done yet. Default yellow 4, red 11.
- **Operating:** open orders due that day with any other step not done yet. Default yellow 3 (a guess), red 5.
- **Installation:** installations scheduled that day. Default yellow 2, red 3.

Times are every 30 minutes, 9am to 6pm with the 1pm to 2pm break skipped; Saturday 9am to 1pm; Friday closed
(`WORK_HOURS` in `src/lib/schedule.ts`). The Owner sets thresholds and public holidays in Settings › Schedule.
An order with no production steps chosen yet does not count towards Printing or Operating.

## Inventory and Material Cost (Phase 2, migration 0006)

- **Inventory** (`/inventory`, module `inventory`): materials in four categories (Boards Material, Finishing Items,
  Printing Items, Hardware Items), quantity on hand, low-stock alert level, and a movement log (received, used,
  adjusted) with staff, time and optional order. View = see stock; Limited (Production default) = also record
  usage, optionally on an order they can see; Manage (Admin default) = add/edit materials, stock received,
  adjustments (reason required). Stock never goes below zero (Owner confirmed). All changes go through
  `record_stock_movement()` / `save_material()`; the browser cannot write the tables directly.
- **Material Cost** (`/material-cost`, Owner only by `role_cap`): supplier price history per material
  (`material_costs`, never edited, newest effective date wins), a reference selling rule (fixed price or markup %)
  with margin, and stock value. These tables are readable only by the Owner, so staff recording stock never receive a cost.
- **Job cost snapshot:** each usage stores the unit cost on that day in `stock_movement_costs` (Owner only), so
  later price changes never alter past jobs. Usage is shown on the order page as "Materials used" (quantities only).
- Selling rules are reference only: they do not change order prices or the calculator.

## Staff and Smart Attendance (Phase 3, migration 0007)

- **Clock in / out** (`/attendance`, every staff member): the phone's location is read once, only when the
  button is pressed (no background tracking). `clock_punch()` on the server checks the account, the 50 m office
  geofence, GPS accuracy (100 m or better), the office QR if the Owner requires it, and the day's state (one
  clock-in and one clock-out per day), then stamps the server time. Success is shown only after the server
  confirms. Failures (permission denied, weak GPS, outside the area, no network, wrong QR) show a clear message
  with **Try again** and **Send manual request**. Offline punches are never accepted.
- **Office QR** (optional): an opaque random token (`WANHUB-ATT:…`), generated, replaced, revoked and printed
  (poster) by the Owner. Scanned with the live camera (`getUserMedia` + jsQR); no gallery or file upload; the
  camera stops after a scan. Not fraud-proof: a QR can be photographed and location can be spoofed.
- **Manual requests and corrections:** staff request a missed or failed punch with a reason; the Owner approves
  or rejects. Owner corrections void the original (kept, with reason) and add a new record.
- **Leave:** staff apply for Annual (paid), Medical (paid), Emergency (unpaid) or Unpaid leave; the Owner approves. Counted in working days. Emergency and unpaid leave days go into the suggested salary deduction.
- **Installation site check-in:** assigned installation staff check in/out at the job's site location (set on the
  order's Installation card, radius 50 m). Kept apart from daily attendance, so hours are never counted twice.
- **Owner:** Team today (present, late, absent, on leave, not yet in, times, method, distance, verification),
  Requests, Monthly report with CSV export, Settings (office point, radius, accuracy, QR, grace, retention).
- **Rules** (Owner confirmed): late after start + 10 min; absent = working day with no clock-in, no approved
  leave, not a holiday; extra time shown only. Worked out in `src/lib/attendance.ts` from the stored punches;
  hours from `WORK_HOURS` in `src/lib/schedule.ts`. Days before an account was created are not counted.
- **Privacy:** staff see only their own records (RLS). Coordinates are removed after 90 days
  (`purge_attendance_locations()`, schedule it daily); punches are not copied into the audit log for that reason.
- **Staff** (`/staff`): Owner sees the directory with today's status and each person's record; other staff see
  only their own record.
- **Demo mode:** the demo office is a made-up point, so the demo offers a "location to use" picker and a
  "pretend I scanned" button. These exist only in demo mode.

## Finance and advanced HR (Phase 4, migration 0008)

- **Finance** (`/finance`, Owner only, enforced by RLS and `role_cap`): revenue, job cost, gross profit,
  expenses and net by month; job profitability list (jobs with usage that has no cost price are flagged);
  expenses (add, edit, delete); outstanding balances on orders.
- **Rules** (Owner confirmed): revenue counts in the month the order became Completed; job cost = materials used
  at their cost snapshot + other job costs the Owner adds on the order's "Job cost" card. Worked out on the
  server by `get_job_profitability()` and `get_finance_summary()` and the same way in `src/lib/finance.ts` for demo.
- Salaries are not added to Finance automatically: the Owner adds the month's staff cost as an expense.
- **HR on each staff page:** employment details (start date, type, emergency contact), leave balance per year
  (the Owner types each person's entitlement; there is no default), skills and training, and a work record
  (jobs completed, on time, late because of the customer shown apart, steps done). Staff see their own record
  read-only; only the Owner can change it.

## Payroll and payslips (migration 0009)

- **Owner** (`/payroll`): pick a month, press Start for each person (copies last month's figures), type basic,
  allowances, overtime, other deductions, and KWSP / PERKESO / EIS (employee and employer) and PCB. Gross,
  deductions and net are worked out on the server (`save_payslip()`); the attendance summary is shown beside each
  person. **Absent days and unpaid leave:** the HUB adds a suggested deduction line, basic ÷ 26 × (absent days +
  unpaid leave days) (`attendanceDeduction()` in `src/lib/payroll.ts`; approved by the Owner on 21 Dec 2026, to be
  confirmed with the accountant). Paid leave and lateness are never deducted. The Owner can change or remove the
  line; once edited it is kept as typed. It is not copied to the next month. **Overtime:** the form shows overtime
  from attendance (extra time on working days, hours worked on Fridays and public holidays). Pressing "Add overtime
  suggestion" adds lines at Employment Act rates with hourly rate = basic ÷ 26 ÷ 8 (Owner confirmed 21 Dec 2026):
  working day 1.5×; Friday ½ day (up to 4 h) or 1 day, 2× after 8 h; public holiday 2 days, 3× after 8 h
  (`overtimeLines()` in `src/lib/payroll.ts`). Nothing is added unless the Owner presses the button. Then transfer each
  salary one by one in PBe using the transfer list (copy buttons for account number and amount) and press
  **Done, paid** (a paid payslip is locked; **Reopen** to fix a mistake).
- **The HUB never calculates statutory contributions and never sends money.** Rates change; they come from the
  accountant or the official KWSP / PERKESO / LHDN calculators.
- **Staff** (`/payslips`): see and download (PDF, made on the phone with jsPDF) their own payslips once paid.
  RLS: Owner reads all; a staff member reads only their own rows with status `paid`. Admin sees nothing.
- **Bank details** (IC, bank, account number) are on the staff page's Employment card. Owner edits; staff read
  their own. People without bank details are named on screen.
- **Transfer list:** `bankFileRows()` / `bankFileCsv()` in `src/lib/payroll.ts`. Public Bank to Public Bank =
  same-bank transfer; other banks = IBG/DuitNow. The CSV is a checklist only, not a bank upload file (the Owner
  chose one-by-one transfers; Public Bank's bulk ECP Payroll would need the bank's own .TXT format).

## Date fields

Every date field outside Orders uses `src/components/DatePicker.tsx`: a plain drop-down calendar where Fridays and
public holidays (Settings › Schedule › closed days) cannot be chosen (`blockedReason()` in `src/lib/schedule.ts`).
Orders keep `ScheduleDateTime` with the busy-day colours. Month pickers (reports, payroll) stay as they are.

## Calculator

`/calculator` is intentionally empty (placeholder with a link to the current calculator). The developer will
move the existing calculator in later, unchanged, including Business Card. No pricing formula exists in this code.
Until then, selling prices are typed by hand on each order and stored with a snapshot.

## Open items

A7 Admin discount allowance (default: none), A9 order number
format. `on_hold` and `cancelled` statuses are a suggestion, not from the brief.
