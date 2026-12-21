# Graph Report - wan-hub  (2026-12-21)

## Corpus Check
- 116 files · ~113,717 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: .example 1, (none) 1, .toml 1)

## Summary
- 1492 nodes · 5024 edges · 53 communities (39 shown, 14 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 13 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- DemoApi
- Payroll.tsx
- DisplayPage.tsx
- OrderDetail.tsx
- finance.ts
- contract.ts
- 0001_phase1_core.sql
- Staff.tsx
- App.tsx
- SupabaseApi
- demo-inventory.ts
- package.json
- demo.ts
- 0011_data_integrity.sql
- demo-attendance.ts
- 0007_staff_attendance.sql
- DataApi
- 0003_job_board.sql
- Attendance.tsx
- attendance.ts
- Pill()
- demo-integrity.ts
- 0012_staff_management_b.sql
- ScheduleDateTime.tsx
- 0006_inventory_material_cost.sql
- public.profiles
- public.order_events
- Settings.tsx
- public
- 0008_finance_hr.sql
- demo-staffmgmt.ts
- compilerOptions
- Finance.tsx
- Phase Rules (21 Dec 2026)
- AttendanceAdmin.tsx
- compilerOptions
- ui.tsx
- a_data_integrity_test.sql
- .oxlintrc.json
- index.ts
- 3_schedule_test.sql
- seedAttendance()
- Where Business Rules Live (TS and SQL)
- tsconfig.json
- Open Decisions
- run.sh

## God Nodes (most connected - your core abstractions)
1. `DemoApi` - 85 edges
2. `Button()` - 81 edges
3. `ErrorBox()` - 81 edges
4. `ApiError` - 75 edges
5. `Card()` - 72 edges
6. `SupabaseApi` - 70 edges
7. `DataApi` - 64 edges
8. `useAction()` - 63 edges
9. `useAsync()` - 61 edges
10. `Input()` - 60 edges

## Surprising Connections (you probably didn't know these)
- `AuthState` --references--> `SessionUser`  [EXTRACTED]
  src/auth/AuthContext.tsx → src/data/contract.ts
- `owner()` --calls--> `ApiError`  [EXTRACTED]
  src/data/demo-payroll.ts → src/data/contract.ts
- `check()` --calls--> `ApiError`  [EXTRACTED]
  src/data/supabase-inventory.ts → src/data/contract.ts
- `check()` --calls--> `ApiError`  [EXTRACTED]
  src/data/supabase-payroll.ts → src/data/contract.ts
- `Home()` --indirect_call--> `isLowStock()`  [INFERRED]
  src/pages/Home.tsx → src/lib/inventory.ts

## Import Cycles
- 2-file cycle: `src/data/demo.ts -> src/data/seed.ts -> src/data/demo.ts`

## Hyperedges (group relationships)
- **Go-live deployment steps** — handover_supabase_setup, handover_netlify_deploy, handover_phone_testing, handover_backups [INFERRED 0.85]
- **Attendance, leave and HR feed Payroll** — readme_attendance_staff, readme_finance_hr, readme_payroll [INFERRED 0.85]

## Communities (53 total, 14 thin omitted)

### Community 0 - "DemoApi"
Cohesion: 0.09
Nodes (20): ApiError, owner(), buildDisplayFeed(), clone(), DemoApi, finance(), owner(), lookupActive() (+12 more)

### Community 1 - "Payroll.tsx"
Cohesion: 0.05
Nodes (57): demoPayroll, owner(), PayrollTables, slip(), check(), NUMS, supabasePayroll, isUnpaidLeave() (+49 more)

### Community 2 - "DisplayPage.tsx"
Cohesion: 0.07
Nodes (64): Digital Job Board (TV Displays), Schedule Calendar, approvalStatus(), awaitingSince(), designStarted(), designStatus(), enteredDesignAt(), INSTALL_LABELS (+56 more)

### Community 3 - "OrderDetail.tsx"
Cohesion: 0.12
Nodes (58): Button(), ErrorBox(), Input(), Select(), Textarea(), Toggle(), durationText(), formatDateTime() (+50 more)

### Community 4 - "finance.ts"
Cohesion: 0.05
Nodes (40): FinanceApi, HrApi, BANK_BLANK, demoFinance, FinanceTables, now(), scope(), e() (+32 more)

### Community 5 - "contract.ts"
Cohesion: 0.06
Nodes (38): OrderPatch, SessionUser, supabaseIntegrity, checkLoginId(), NavItem, Level, Module, MODULES (+30 more)

### Community 6 - "0001_phase1_core.sql"
Cohesion: 0.06
Nodes (47): audit_customers, audit_order_assignments, audit_order_pricing, audit_orders, audit_profiles, audit_role_permissions, audit_user_permissions, customers_name_idx (+39 more)

### Community 7 - "Staff.tsx"
Cohesion: 0.09
Nodes (40): react, react-router-dom, AuthState, Ctx, useAuth(), Avatar(), listeners, PhotoEditor() (+32 more)

### Community 8 - "App.tsx"
Cohesion: 0.13
Nodes (44): App(), Guard(), RequireAuth(), AuthProvider(), useMe(), OrderRow(), Card(), Empty() (+36 more)

### Community 9 - "SupabaseApi"
Cohesion: 0.07
Nodes (4): names(), check(), SupabaseApi, toLoginEmail()

### Community 10 - "demo-inventory.ts"
Cohesion: 0.07
Nodes (30): vitest@^5.1.2, vitest, InventoryApi, demoInventory, InventoryTables, check(), MovementRow, supabaseInventory (+22 more)

### Community 11 - "package.json"
Cohesion: 0.05
Nodes (48): dependencies, @fontsource/poppins@^5.3.1, jspdf@^4.2.1, jsqr@^1.4.0, qrcode@^1.5.4, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8 (+40 more)

### Community 12 - "demo.ts"
Cohesion: 0.09
Nodes (36): OrderFilter, DEFAULT_DISPLAY_SETTINGS, DEFAULT_PRODUCTION_STEPS, __demo, DemoDb, DemoFile, DemoUser, seedFinance() (+28 more)

### Community 13 - "0011_data_integrity.sql"
Cohesion: 0.08
Nodes (29): audit_lookup_options, audit_order_assignment_history, audit_order_deadline_changes, audit_order_delays, audit_order_step_events, audit_work_issues, order_deadline_changes_order_idx, order_step_events_actor_idx (+21 more)

### Community 14 - "demo-attendance.ts"
Cohesion: 0.08
Nodes (18): AttendanceApi, AttendanceTables, demoAttendance, StoredLeave, StoredRequest, StoredSite, supabaseAttendance, AttendanceRequest (+10 more)

### Community 15 - "0007_staff_attendance.sql"
Cohesion: 0.08
Nodes (30): attendance_punches_day_idx, attendance_punches_one_per_day, attendance_punches_user_day_idx, attendance_requests_status_idx, audit_attendance_requests, audit_attendance_settings, audit_leave_requests, leave_requests_user_idx (+22 more)

### Community 16 - "DataApi"
Cohesion: 0.06
Nodes (7): DataApi, ScheduleSettings, Customer, DisplayFeed, DisplayName, DisplaySettings, ProductionStep

### Community 17 - "0003_job_board.sql"
Cohesion: 0.12
Nodes (27): audit_display_devices, audit_display_settings, audit_order_production_steps, audit_production_steps, display_bump_settings, display_bump_step_list, display_bump_steps, display_settings_touch (+19 more)

### Community 18 - "Attendance.tsx"
Cohesion: 0.17
Nodes (29): DAY_STATUS_LABELS, DAY_STATUS_TONE, explainPunchError(), hoursText(), klDay(), klTime(), METHOD_LABELS, GeoError (+21 more)

### Community 19 - "attendance.ts"
Cohesion: 0.11
Nodes (25): jsqr, qrcode, QrScanner(), MOCK_OFFICE, checkLocation(), DayRow, dayRow(), DaySchedule (+17 more)

### Community 20 - "Pill()"
Cohesion: 0.16
Nodes (21): Modal(), Pill(), formatDate(), formatRM(), categoryLabel(), periodLabel(), InventoryPage(), MaterialDetail() (+13 more)

### Community 21 - "demo-integrity.ts"
Cohesion: 0.10
Nodes (16): IntegrityApi, clone(), demoIntegrity, IntegrityTables, now(), StepEvent, uid(), upgradeIntegrity() (+8 more)

### Community 22 - "0012_staff_management_b.sql"
Cohesion: 0.13
Nodes (21): audit_staff_details, public.staff_details, audit_payslips, public.delete_payslip(), public.mark_payslips_paid(), public.pay_lines_total(), public.payslips, public.reopen_payslip() (+13 more)

### Community 23 - "ScheduleDateTime.tsx"
Cohesion: 0.12
Nodes (24): addDays(), CELL, DOT, fmtDay(), fmtTime(), iso(), klToday(), ScheduleDateTime() (+16 more)

### Community 24 - "0006_inventory_material_cost.sql"
Cohesion: 0.16
Nodes (20): audit_material_costs, audit_material_price_rules, audit_materials, audit_stock_movements, material_costs_material_idx, materials_code_idx, public.add_material_cost(), public.get_material_cost_overview() (+12 more)

### Community 25 - "public.profiles"
Cohesion: 0.10
Nodes (14): public.current_profile(), public.is_owner(), public.list_staff_names(), public.profiles, pg_temp.act_as(), pg_temp.check(), kv, pg_temp.act_as() (+6 more)

### Community 26 - "public.order_events"
Cohesion: 0.10
Nodes (16): audit_order_items, order_events_order_idx, order_items_order_idx, public.add_order_note(), public.create_order(), public.order_events, public.order_items, public.record_order_delay() (+8 more)

### Community 27 - "Settings.tsx"
Cohesion: 0.18
Nodes (17): Field(), effectivePermissions(), levelRank(), LEVELS, minLevel(), MODULE_INFO, ModuleInfo, ROLE_LABELS (+9 more)

### Community 28 - "public"
Cohesion: 0.12
Nodes (13): audit_installation, audit_log_created_idx, public.audit_log, public.installation_details, display_bump_install, audit_schedule_settings, public.get_schedule_load(), public.schedule_settings (+5 more)

### Community 29 - "0008_finance_hr.sql"
Cohesion: 0.16
Nodes (19): audit_expenses, audit_leave_entitlements, audit_order_costs, audit_staff_skills, audit_staff_training, expenses_date_idx, order_costs_order_idx, public.add_order_cost() (+11 more)

### Community 30 - "demo-staffmgmt.ts"
Cohesion: 0.13
Nodes (8): StaffMgmtApi, demoStaffMgmt, StaffMgmtTables, upgradeStaffMgmt(), supabaseStaffMgmt, OvertimeRequest, OvertimeStatus, StaffSchedule

### Community 31 - "compilerOptions"
Cohesion: 0.10
Nodes (19): compilerOptions, allowArbitraryExtensions, allowImportingTsExtensions, erasableSyntaxOnly, jsx, lib, module, moduleDetection (+11 more)

### Community 32 - "Finance.tsx"
Cohesion: 0.21
Nodes (14): DatePicker(), fmtPickerDay(), iso(), klToday(), monthTitle(), shiftMonth(), WEEKDAYS, expenseLabel() (+6 more)

### Community 33 - "Phase Rules (21 Dec 2026)"
Cohesion: 0.13
Nodes (16): Backups and MFA Before Go-live, Data Integrity Changes (migration 0011), HANDOVER.md Developer Checklist, Go-live Checklist, Netlify and Cloudflare Deployment, Real Phone Attendance Testing, Staff Management Stage B (migration 0012), Supabase Setup (migrations 0001-0012, Edge Function, pg_cron) (+8 more)

### Community 34 - "AttendanceAdmin.tsx"
Cohesion: 0.20
Nodes (14): scheduleSettings(), addDays(), daysBetween(), leaveWorkingDays(), summarise(), toCsv(), trackedFrom(), download() (+6 more)

### Community 35 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, lib, module, moduleDetection, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 36 - "ui.tsx"
Cohesion: 0.21
Nodes (9): BeforeInstallPromptEvent, InstallPrompt(), isIOS(), isStandalone(), cx(), StatusBadge(), statusColors, Variant (+1 more)

### Community 38 - ".oxlintrc.json"
Cohesion: 0.33
Nodes (5): plugins, rules, react/only-export-components, react/rules-of-hooks, $schema

### Community 41 - "seedAttendance()"
Cohesion: 0.50
Nodes (3): clone(), now(), seedAttendance()

## Knowledge Gaps
- **7 isolated node(s):** `Netlify and Cloudflare Deployment`, `Open Decisions`, `Backups and MFA Before Go-live`, `Demo Mode vs Supabase Mode`, `Inventory and Material Cost (Phase 2)` (+2 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 342 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **14 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `SupabaseApi` connect `SupabaseApi` to `Payroll.tsx`, `finance.ts`, `contract.ts`, `Staff.tsx`, `demo-inventory.ts`, `demo-attendance.ts`, `DataApi`, `demo-integrity.ts`, `demo-staffmgmt.ts`?**
  _High betweenness centrality (0.040) - this node is a cross-community bridge._
- **What connects `Netlify and Cloudflare Deployment`, `Open Decisions`, `Backups and MFA Before Go-live` to the rest of the system?**
  _7 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `DemoApi` be split into smaller, more focused modules?**
  _Cohesion score 0.09397344228804903 - nodes in this community are weakly interconnected._
- **Why does `DemoApi` connect `DemoApi` to `Payroll.tsx`, `finance.ts`, `Staff.tsx`, `demo-inventory.ts`, `demo.ts`, `demo-attendance.ts`, `DataApi`, `Attendance.tsx`, `demo-integrity.ts`, `demo-staffmgmt.ts`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._
- **Should `Payroll.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05150905432595573 - nodes in this community are weakly interconnected._
- **Why does `DataApi` connect `DataApi` to `DemoApi`, `Payroll.tsx`, `finance.ts`, `contract.ts`, `Staff.tsx`, `SupabaseApi`, `demo-inventory.ts`, `demo.ts`, `demo-attendance.ts`, `demo-integrity.ts`, `demo-staffmgmt.ts`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Should `DisplayPage.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06749482401656315 - nodes in this community are weakly interconnected._