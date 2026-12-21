# Handover for the developer: WAN ADVERTISING HUB

Read `README.md` for the full picture. This page is the short checklist.

## 1. What is in this zip

- React + Vite + TypeScript + Tailwind PWA (`src/`), for Netlify.
- Supabase SQL (`supabase/migrations/0001` to `0012`), database tests (`supabase/tests/`), one Edge Function
  (`supabase/functions/admin-users`).
- Built so far: login, roles and permissions, audit log, HUB navigation, empty `/calculator` page,
  Order Management, Digital Job Board (Office and Workshop TVs), schedule calendar on date pickers,
  **Phase 2** Inventory (`/inventory`) and Material Cost (`/material-cost`, Owner only),
  **Phase 3** Smart Attendance (`/attendance`), leave, installation site check-in and Staff records (`/staff`),
  **Phase 4** Finance (`/finance`, Owner only), job cost on each order, HR records on each staff page,
  and Payroll (`/payroll`, Owner only) with My Payslips (`/payslips`, PDF download) for staff.
- **Not deployed anywhere.** No live system has been touched. The Supabase client code, Edge Function and
  Realtime broadcast have not yet run against a real Supabase project; test them first on staging.

## 2. Run locally

Node 20+ (built with Node 22).

```bash
npm install
npm run dev        # demo mode with MOCK data in the browser, no backend needed
npm test           # unit tests
npm run test:db    # SQL tests on a throwaway local PostgreSQL 15+ (run as a non-root user)
npm run build      # production build to dist/
```

Demo logins (mock only): `owner@demo.test`, `admin@demo.test`, `designer@demo.test`,
`production1@demo.test`, `production2@demo.test`, password `demo1234`.

## 3. Environment variables

Copy `.env.example` to `.env`. Both empty means demo mode.

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon (public) key |

The service role key is used only inside the Edge Function (Supabase sets it there). Never put it in Netlify.

## 4. Supabase setup (staging first, then production; region Singapore)

1. Run `supabase/migrations/*.sql` in number order (0001 → 0012). All later files are additive.
2. `supabase functions deploy admin-users` (Owner creates and deactivates staff accounts).
3. Check Realtime broadcast works on channel `wan-display` (TV live updates).
   Phase 3: schedule the daily location clean-up (Database › Extensions › enable `pg_cron`, then
   `select cron.schedule('purge-locations', '0 3 * * *', 'select public.purge_attendance_locations()');`).
   Note: migration 0007 also sets `search_path = public, extensions` on the three TV pairing functions from
   0003, because Supabase keeps pgcrypto in the `extensions` schema (pairing would fail without it).
   Then, as the Owner in the app: Attendance › Settings › stand in the office › "Use my current location" › Save.
4. Create the first Owner in Supabase Auth, then:
   `insert into profiles (id, email, full_name, role) select id, email, 'Owner name', 'owner' from auth.users where email = '...';`
5. Auth settings: turn off public sign-ups.

## 5. Deploy (only with the Owner's approval)

1. Netlify: connect the repo, set the two env vars. `netlify.toml` already has SPA redirects and security headers.
2. Cloudflare DNS: `hub` CNAME to the Netlify site. Do not change `calculator.wanadvertising.com`.
3. Test on staging with real devices (low-end Android Chrome, iPhone Safari, installed PWA, the TV browsers).

## 6. Business rules already confirmed by the Owner (do not change without approval)

- Selling price and payment: Owner and Admin only. Designer and Production never see them (hard rule, `role_cap`).
- Material Cost and Finance: Owner only. Discount: only an Admin the Owner allows.
- TVs never show price, payment, cost or phone numbers. Customer name hidden on the Workshop TV by default.
- Production steps are chosen per order and never change the order status.
- Schedule calendar colours (warning only, never blocks): Printing yellow 4, red 11; Operating red 5;
  Installation yellow 2, red 3. Hours 9am–6pm, break 1–2pm, Saturday 9am–1pm, Friday closed.
  Public holidays are added by the Owner in Settings › Schedule.
- `/calculator` stays empty. The existing calculator (with Business Card) moves in later unchanged.
  Do not invent pricing formulas.

## 7. Phase rules confirmed by the Owner on 21 Dec 2026 ("ok ikut cadangan")

- Attendance: late = clock in after start + 10 min; absent = working day, no clock in, no approved leave,
  not a public holiday; GPS radius 50 m with accuracy 100 m or better; office QR off by default; GPS
  coordinates deleted after 90 days (distance and result kept); starting/ending the day at a site = manual
  request approved by the Owner. (Overtime: see the payroll rules below.)
- Stock on hand can never go below zero. A usage larger than the balance is refused; an Admin records
  stock received or an adjustment (with a reason) first.
- Finance: revenue counts in the month an order is Completed. Job cost = materials used (at cost when used)
  + other costs the Owner enters on the order. Profit = revenue − job cost.
- Payroll (asked for by the Owner on 21 Dec 2026, simple version): the Owner types every amount, including
  KWSP, PERKESO, EIS and PCB from the accountant or official calculators. The HUB **does not calculate
  statutory contributions and never sends money.** The Owner transfers each salary one by one in PBe (Public
  Bank) using the on-screen transfer list (copy buttons for account number and amount), then presses
  "Done, paid"; staff see their own payslip only after that. (Owner chose one-by-one transfers on 21 Dec 2026;
  bulk upload / ECP Payroll is not used.)
- Overtime (replaces the earlier "shown only" rule): the payroll form suggests OT pay from attendance when the
  Owner presses a button; hourly rate = basic ÷ 26 ÷ 8 (Owner confirmed), Employment Act 1955 multipliers.
  Fridays and public holidays can be chosen on attendance dates (manual request, team view) so OT on off days
  can be recorded. Confirm the multipliers with the accountant.
- Leave types (Owner, 21 Dec 2026): Annual leave (paid), Medical leave (paid), Emergency leave (unpaid),
  Unpaid leave. There is no "Other". The Owner sets annual and medical leave days per person.
- Absent days, emergency leave and unpaid leave: the HUB suggests a deduction of basic ÷ 26 per day, which the Owner can
  change or remove (Owner approved; confirm the ÷ 26 rate with the accountant). Paid leave and lateness
  are never deducted.
- If the company later registers for Public Bank ECP Payroll (bulk payment), a .TXT file in the bank's own
  format must be added; the current "Download list (CSV)" is only a checklist, not a bank upload file.

- Date fields outside Orders: drop-down calendar; Fridays and public holidays cannot be chosen (leave,
  expenses, training, etc.). Attendance dates allow them (overtime on off days).
- Sign-in with a simple ID (Owner, 21 Dec 2026): in Settings › Users the Owner types an ID such as `ali`
  (or a real email). An ID is stored in Supabase Auth as `ali@staff.wanadvertising.com`
  (`src/lib/loginId.ts`); that address never receives mail. There is no email "forgot password": the Owner
  sets a new password in Settings › Users › Edit (Edge Function action `set_password`). Leave Supabase
  Auth "Confirm email" as is; accounts are created already confirmed.
- Profile photos (migration 0010): each person sets or removes their own photo in My Profile (the Owner
  can for anyone on the Staff page). Resized on the phone to a 256 px JPEG and stored in
  `profile_photos` (own or Owner can see; no storage bucket). The audit log records the change, not the image.
- Menu: for everyone except the Owner, "Staff" shows as "My Profile" (their own record, read only).

## 8. Things to test on real phones (attendance)

- Low-end Android Chrome and iPhone Safari, in the browser and as an installed PWA: location prompt, camera
  prompt, live QR scan, denied permissions (the app explains how to allow again), weak GPS indoors.
- Measure the real GPS accuracy inside the office before settling the 50 m radius and 100 m accuracy limit.
- HTTPS is required for location and camera (Netlify gives it).

## 9. Go-live checklist

1. Staging Supabase project (Singapore): run migrations 0001 → 0012, `npm run test:db` must pass locally first.
2. Deploy the `admin-users` Edge Function; turn off public sign-ups; create the Owner (section 4).
3. Netlify: set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (with both set, demo mode and mock data are
   off; a production build without them shows a "not set up" page instead of the demo). `npm run build` → `dist/`. Do not set `VITE_HASH_ROUTER` in production.
4. Enable `pg_cron` and schedule `purge_attendance_locations()` daily.
5. Owner first-day setup in the app: Settings › Users (create staff accounts), Settings › Schedule (public
   holidays for the year), Attendance › Settings (office location while standing in the office), each Staff
   page (start date, IC, bank and account number, annual and medical leave days), Settings › Displays (pair TVs).
6. Test on real phones and TVs (section 8), one full order from New Order to Completed, one clock in/out,
   one leave request, one payslip from draft to paid and the staff member downloading the PDF.
7. Only then point `hub.wanadvertising.com` at Netlify (Cloudflare CNAME). Leave `calculator.wanadvertising.com` alone.
8. Ask the accountant to confirm: KWSP / PERKESO / EIS / PCB figures, the ÷ 26 daily rate and the OT multipliers.

## 10. Open decisions (ask the Owner)

- Operating calendar yellow threshold: set to 3 as a guess (Owner only gave red = 5).
- A7 Admin discount allowance (default none), A9 order number format
  (currently `WAN-YYMM-####`).
- `on_hold` and `cancelled` statuses are a suggestion, not from the brief.
- The permission matrix is still a draft apart from the rules in section 6.
- Optional: add a "Welding" production step (Owner can add it in Settings › Displays).

## Data integrity changes (migration 0011, 21 Dec 2026) — NOT YET DEPLOYED

Owner instruction: do not deploy to Supabase yet. Run 0011 on a staging project first, then production only on the Owner's go-ahead.

- Deadline changes are kept (`order_deadline_changes`, `orders.original_deadline`) and need a reason. `set_order_deadline()` is the only way to change a deadline.
- Assignment history (`order_assignment_history`): removing someone ends their row, nothing is deleted. Non-managers cannot add themselves to a job.
- Delays (`order_delays`) carry stage, cause, person and times, and count in the work record only once the Owner/Admin confirms them.
- Design revisions and cancellations need a reason; production steps record a start time (`order_step_events`); `work_issues` records QC fails, rework, errors, wastage, installation, safety and complaints.
- Job complexity and the reason/cause/category lists are editable by the Owner in Settings > Lists (`lookup_options`). Entries are retired, never deleted.
- `audit_log` is append-only; HR tables now restrict delete; `touch_order` is no longer callable from the browser.
- Tests: `npm test` (one known failure: `phase3` QR test depends on the clock and already failed in v3), `npm run test:db` passes including `a_data_integrity_test.sql`.

### Before go-live
1. Backups: Supabase Free has none. Use Pro (daily, 7 days), plus a weekly off-site `supabase db dump` and a copy of Storage (not in database backups). Do one test restore.
2. Test 0011 on staging with a copy of real data. 3. Turn on MFA for the Owner account.
4. No role-history table is built: roles do not change. Career-level (junior to senior) history belongs to the later Staff Management module.

## Staff Management Stage B (migration 0012, 21 Dec 2026) — NOT YET DEPLOYED

Specification: Owner's "Staff Management, Performance & Career Progression Specification V1.0" (all KPI weights, levels,
salary ranges and increment rates in it are proposals, never defaults). Plan: stage B to E, Owner approved Stage B ("mulakan").
Owner instruction: the developer deploys Supabase, not Claude. Test 0012 on staging first.

- `staff_details` gains `employee_no` (unique, case-insensitive), `employment_status` (probation, confirmed, resigned,
  terminated), `end_date` (required for resigned/terminated) and `supervisor_id`. Changes are in the audit log.
- `staff_schedules`: personal working schedule kept as history (new row per effective date, no edit or delete).
  **It is a record only.** Lateness and absence still use the company hours in Settings › Schedule. Wiring personal
  schedules into those rules would change confirmed business rules, so it needs the Owner's decision.
- `overtime_requests`: staff request (today or up to 31 days back, one open request per day), only the Owner decides and
  may approve fewer minutes. (Superseded by migration 0013 below: approved overtime now feeds the payroll suggestion.)
- UI: Staff list shows employee ID and status and an "Overtime waiting for approval" card (Owner); staff record and My Profile
  show Employment (new fields), Working schedule and Overtime.
- Not in Stage B yet (decide first): employee documents (needs a private storage bucket) and a server-side monthly
  attendance summary (hours and lateness are still worked out in the browser).
- Tests: `npm run test:db` includes `b_staff_management_test.sql`; `npm test` includes `stageb.test.ts`
  (the one known failure is still the clock-dependent QR test in `phase3`).

## Overtime rules (migration 0013, 21 Dec 2026) — NOT YET DEPLOYED

Owner decisions: installations often run at night at the customer's site, so overtime hours come from the Owner's
APPROVED overtime request, not from the office GPS clock-in. Test 0013 on staging first (the developer deploys).

- `request_overtime(date, minutes, reason, user)` replaces the 3-argument version. Only Production & Installation and
  Designer staff can have overtime. Staff ask for themselves; only the Owner can record a request for someone else
  (and may go back more than 31 days). The Owner still approves every request.
- Payroll: the overtime suggestion now comes from approved requests of the month (not attendance extra time). Same rates
  for everyone (basic ÷ 26 ÷ 8; working day 1.5x; Friday and public holiday rates in `src/lib/payroll.ts`). Only added when
  the Owner presses the button, and every line can be changed.
- Lateness still uses the company hours (everyone works the same schedule); personal schedules stay a record only.
- Tests: `stageb.test.ts`, `payroll.test.ts` (demo) and `b_staff_management_test.sql` (needs a database; not yet run).

## Staff Management Stage C1 (migration 0014, 21 Dec 2026) — NOT YET DEPLOYED

Owner decisions: manual assessments are made by the Owner only; staff can see their own skill matrix and the documents the
Owner allows; old 3-level skills map to 0-5 as Learning 1, Can do 3, Can teach 5. Test 0014 on staging first (the developer deploys).

- `get_attendance_summary(from, to)`: monthly attendance worked out on the server with the same day rules as `src/lib/attendance.ts`
  (company hours Sun-Thu 9-6, Sat 9-1, Friday closed, break 1-2; grace from settings; public holidays from Settings > Schedule).
  Owner sees every tracked person; others see only themselves; days after today (and today before closing time) are not counted.
  The working hours are written in both SQL and `src/lib/schedule.ts`: if the business hours change, change both.
  Used on the staff record. Payroll and the attendance pages still use the browser calculation (same rules); move them over later.
- Skill matrix 0-5: `skill_definitions` (Owner adds, renames, retires; starting lists for Admin, Designer and Production & Installation are
  editable, not policy) and `skill_assessments` (every assessment is a new row with level, target, evidence, training needed; never edited
  or deleted). Old `staff_skills` is kept read-only as history and copied into the new tables by the migration.
  "Not assessed" is shown as such, never as level 0.
- Employee documents: private bucket `staff-documents`, table `staff_documents`. Owner uploads (PDF/JPEG/PNG/WebP, 10 MB); the Owner
  chooses whether the employee can see each one; a document is withdrawn with a reason, never deleted.
- Tests: `npm test` (`stagec1.test.ts`) and `npm run test:db` (`c_competency_test.sql`, not yet run: needs PostgreSQL).
- Not in C1: KPIs, performance reviews, training details (trainer, status, certificates), reports and the Owner dashboard (next: C2 and C3).

## Staff Management Stage C2 (migration 0015, 21 Dec 2026) — NOT YET DEPLOYED

Owner decisions: manual KPIs are scored by the Owner only; staff see their own scores. Names, weights and targets are NOT company
policy: the Owner sets them in the app. The starting list (7 KPIs) is seeded with weight 0, so no weighted result exists until the Owner chooses weights.

- Tables `kpi_definitions` (name, department, auto/manual, metric, weight, target %, retire) and `kpi_scores` (manual score 0-100 per month,
  append-only, newest counts). Writes only through `save_kpi_definition` and `score_kpi` (Owner only). Audited.
- Automatic KPIs are worked out in the app (`src/lib/kpi.ts`) from the server attendance summary (0014) and `get_staff_performance`:
  attendance, punctuality, on-time delivery (customer and outside-cause delays are not counted against the person), work quality.
  No data = left out of the result (never zero); the card shows how much of the weight was covered.
- Weighted result = weighted average of KPIs that have a score. Shown as a guide only; salary, bonus and promotion stay Owner decisions.
- Tests: `stagec2.test.ts` and `supabase/tests/c2_kpi_test.sql` (SQL not run yet: needs PostgreSQL).
- Not in C2: monthly/quarterly reviews, reports/PDF, Owner dashboard (C3), career levels (D), compensation (E).

## Staff Management Stage C3 (migration 0016, 21 Dec 2026) — NOT YET DEPLOYED

- `performance_reviews`: monthly or quarterly review (strengths, to improve, goals, comment) written by the Owner only through `save_review`.
  Every save is a new row; the newest per person and period counts; nothing is edited or deleted. The KPI result seen at the time is saved as a snapshot.
  The Owner chooses per review whether the employee can see it. Staff see only their own NEWEST review of a period and only if shared
  (a newer unshared version hides an older shared one). Admin cannot read reviews.
- Owner dashboard ("Staff overview" at the top of Staff): present/late/absent, KPI result, skills below target, last review, for a chosen month.
  A guide, not a ranking; "-" means no data. Loads per person (about 10 staff); if staff grow a lot, move it to one SQL function.
- Printable report per person and month: Staff > person > "Open printable staff report" (browser Print / Save as PDF; print CSS hides the menu). Owner only.
- Tests: `stagec3.test.ts` and `supabase/tests/c3_reviews_test.sql` (SQL not run yet).
- Not built: automatic sending of reviews, Excel export, company-wide reports (not asked). Next: D career levels, E compensation (Owner approval always required).

## Staff Management Stage D (migration 0017, 21 Dec 2026) — NOT YET DEPLOYED

Owner decision: roles never change, only junior-to-senior levels; level history is kept; criteria are configurable and never automatic.

- `career_levels` (department, name, rank, description, optional suggested criteria: months in level, KPI result, average skill) and
  `staff_levels` (history: level, effective date, reason, who recorded it). Starting levels: Junior (1) and Senior (2) per department, no criteria,
  and nobody is placed in a level until the Owner records it. Names, ranks and criteria are edited in the app ("Edit levels").
- Only the Owner records a level (`set_staff_level`): reason required, date not in the future, the level must belong to the person's department
  (or "all"), retired levels cannot be used. History is never edited or deleted. A level change does NOT change role, access or salary.
- Readiness panel (Owner only, `src/lib/career.ts`): compares the person with the criteria of the NEXT level up. Only configured criteria are
  checked; missing data shows "No data", never a pass. With no criteria set it never says "ready". It is a suggestion: nothing changes until the Owner records it.
  KPI is taken over the last 3 months; skill is the average of the newest level of each assessed skill.
- Staff see their own level and history only. Admin sees nothing.
- Tests: `staged.test.ts` and `supabase/tests/d_career_test.sql` (SQL not run yet).
- Not in D: salary bands, increment simulator, bonus, promotion-linked pay (Stage E; always needs explicit Owner approval).

## Staff Management Stage E (migration 0018, 21 Dec 2026) — NOT YET DEPLOYED

Rule: salary, bonus and promotion changes need the Owner's explicit approval, never automatic. Bands, increments and bonuses are typed by the
Owner; NOTHING is seeded or suggested (no band, salary, rate or bonus exists until the Owner enters it).

- `salary_bands` (one reference range per career level, Owner-only read and write), `salary_changes` (salary history: start, increment, promotion,
  adjustment; old amount worked out by the server; effective date may be up to a year ahead = "scheduled"), `bonuses`. All append-only (no edit or
  delete), audited, written only by Owner functions (`save_salary_band`, `record_salary_change`, `record_bonus`) with a required reason.
  Recording is the approval ("Approve and record").
- Staff see only their OWN salary history and bonuses (Owner decision). Admin sees nothing. Bands are Owner only.
- Increment simulator (Staff list, Owner): the Owner types a percentage per person; it shows the new salary, the extra monthly/yearly cost
  (before EPF/SOCSO/EIS) and whether it stays inside the level's band. Nothing is saved from the table. No percentage is suggested.
- It does NOT change payslips. Payroll still uses the basic pay entered on each payslip; the current salary on the staff record is a reference.
  UPDATE (Owner agreed): when you Start a NEW payslip, the basic salary is prefilled from the salary record in force on the LAST day of that month (so a rise that starts mid-month is used for the whole month; adjust by hand if you prorate). A saved draft is not changed; the editor only shows a hint with a "Use it" button. The Owner still confirms the amount.
- Tests: `stagee.test.ts` and `supabase/tests/e_compensation_test.sql` (SQL not run yet).
- Not built: bonus rules/formulas, automatic promotion pay, export of pay history.

