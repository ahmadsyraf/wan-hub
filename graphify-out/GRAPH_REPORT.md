# Graph Report - hub.wanadvertising.com  (2026-12-21)

## Corpus Check
- 132 files · ~129,332 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .toml 1, .css 1)

## Summary
- 1549 nodes · 5332 edges · 59 communities (41 shown, 18 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 13 edges (avg confidence: 0.81)
- Token cost: 73,511 input · 0 output

## Community Hubs (Navigation)
- Demo API Core
- Payroll Data Layer
- Attendance API
- Shared UI Components
- Job Board Display Mapping
- Phase 1 Core Schema
- Auth and Avatar Photos
- Supabase API Adapter
- Order Events SQL
- Orders and Users API
- Package Dependencies
- Date Picker and Formatting
- Attendance Time Helpers
- Finance and HR Contract
- App Shell and Permissions
- Job Board Schema
- Demo Database Seed
- Staff Attendance Schema
- Data API Interface
- Schedule DateTime Picker
- Handover and Business Rules
- Inventory API
- Finance HR Schema
- Data Integrity API
- Competency Data Layer
- Inventory Schema
- Competency Documents Schema
- KPI Computation
- Profiles and Phase 1 Tests
- Staff Management API
- Finance Calculations
- App TS Config
- Staff Mgmt Tests
- Staff Management Schema
- Node TS Config
- KPI Data Layer
- Competency API
- Payroll Schema
- Inventory Page
- Data Integrity Tests
- Lint Config
- Brand Icons
- Supabase Edge Function
- Lookup Lists
- Schedule Tests
- Staff Mgmt SQL Tests
- KPI SQL Tests
- Competency SQL Tests
- Root TS Config
- Test Runner Script

## God Nodes (most connected - your core abstractions)
1. `ErrorBox()` - 91 edges
2. `Button()` - 89 edges
3. `DemoApi` - 89 edges
4. `ApiError` - 83 edges
5. `Card()` - 78 edges
6. `SupabaseApi` - 74 edges
7. `useAction()` - 71 edges
8. `useAsync()` - 69 edges
9. `Input()` - 68 edges
10. `DataApi` - 66 edges

## Surprising Connections (you probably didn't know these)
- `owner()` --calls--> `ApiError`  [EXTRACTED]
  src/data/demo-attendance.ts → src/data/contract.ts
- `ownerOnly()` --calls--> `ApiError`  [EXTRACTED]
  src/data/demo-competency.ts → src/data/contract.ts
- `owner()` --calls--> `ApiError`  [EXTRACTED]
  src/data/demo-finance.ts → src/data/contract.ts
- `owner()` --calls--> `ApiError`  [EXTRACTED]
  src/data/demo-payroll.ts → src/data/contract.ts
- `check()` --calls--> `ApiError`  [EXTRACTED]
  src/data/supabase-attendance.ts → src/data/contract.ts

## Import Cycles
- 2-file cycle: `src/data/demo.ts -> src/data/seed.ts -> src/data/demo.ts`

## Hyperedges (group relationships)
- **Owner-only financial modules** — readme_finance, readme_material_cost, readme_payroll_payslips [EXTRACTED 0.95]
- **Staff Management migrations 0012-0015 (not deployed)** — handover_migration_0012_staff_management_b, handover_migration_0013_overtime, handover_migration_0014_skills_documents, handover_migration_0015_kpi [EXTRACTED 0.95]
- **Wan Hub app icon set sharing one brand mark** — public_favicon_icon, public_icons_apple_touch_icon_icon, public_icons_icon_192_icon, public_icons_icon_512_icon, public_icons_maskable_512_icon [INFERRED 0.85]

## Communities (59 total, 18 thin omitted)

### Community 0 - "Demo API Core"
Cohesion: 0.10
Nodes (20): ApiError, buildDisplayFeed(), clone(), DemoApi, finance(), lookupActive(), requireMaterialCost(), ownerOnly() (+12 more)

### Community 1 - "Payroll Data Layer"
Cohesion: 0.06
Nodes (58): demoPayroll, owner(), PayrollTables, seedPayroll(), check(), NUMS, supabasePayroll, isUnpaidLeave() (+50 more)

### Community 2 - "Attendance API"
Cohesion: 0.05
Nodes (43): AttendanceApi, clone(), demoAttendance, MOCK_OFFICE, now(), owner(), seedAttendance(), StoredLeave (+35 more)

### Community 3 - "Shared UI Components"
Cohesion: 0.16
Nodes (61): Button(), cx(), ErrorBox(), Field(), Input(), Modal(), Select(), Textarea() (+53 more)

### Community 4 - "Job Board Display Mapping"
Cohesion: 0.08
Nodes (61): approvalStatus(), awaitingSince(), designStarted(), designStatus(), enteredDesignAt(), INSTALL_LABELS, installationDoneAt(), installationSchedule() (+53 more)

### Community 5 - "Phase 1 Core Schema"
Cohesion: 0.06
Nodes (53): audit_customers, audit_log_created_idx, audit_order_assignments, audit_order_items, audit_order_pricing, audit_orders, audit_profiles, audit_role_permissions (+45 more)

### Community 6 - "Auth and Avatar Photos"
Cohesion: 0.10
Nodes (41): react, react-router-dom, Ctx, useAuth(), useMe(), Avatar(), listeners, PhotoEditor() (+33 more)

### Community 7 - "Supabase API Adapter"
Cohesion: 0.06
Nodes (4): check(), SupabaseApi, checkLoginId(), toLoginEmail()

### Community 8 - "Order Events SQL"
Cohesion: 0.06
Nodes (37): order_events_order_idx, public.add_order_note(), public.order_events, display_bump_events, public.start_design(), public.order_completed_at(), audit_lookup_options, audit_order_assignment_history (+29 more)

### Community 9 - "Orders and Users API"
Cohesion: 0.06
Nodes (36): AuthState, OrderPatch, SessionUser, supabaseIntegrity, NavItem, Level, Module, Role (+28 more)

### Community 10 - "Package Dependencies"
Cohesion: 0.05
Nodes (51): dependencies, @fontsource/poppins@^5.3.1, jspdf@^4.2.1, jsqr@^1.4.0, qrcode@^1.5.4, react@^19.3.1, react-dom@^19.3.1, react-router-dom@^7.18.8 (+43 more)

### Community 11 - "Date Picker and Formatting"
Cohesion: 0.13
Nodes (42): DatePicker(), fmtPickerDay(), iso(), klToday(), monthTitle(), shiftMonth(), WEEKDAYS, Empty() (+34 more)

### Community 12 - "Attendance Time Helpers"
Cohesion: 0.14
Nodes (44): QrScanner(), scheduleSettings(), addDays(), daysBetween(), explainPunchError(), hoursText(), klDay(), klTime() (+36 more)

### Community 13 - "Finance and HR Contract"
Cohesion: 0.08
Nodes (24): FinanceApi, HrApi, CompetencyTables, BANK_BLANK, demoFinance, FinanceTables, now(), owner() (+16 more)

### Community 14 - "App Shell and Permissions"
Cohesion: 0.14
Nodes (39): App(), Guard(), RequireAuth(), AuthProvider(), Card(), PageHeader(), Spinner(), minLevelFor() (+31 more)

### Community 15 - "Job Board Schema"
Cohesion: 0.09
Nodes (34): audit_installation, public.installation_details, audit_display_devices, audit_display_settings, audit_order_production_steps, audit_production_steps, display_bump_install, display_bump_orders (+26 more)

### Community 16 - "Demo Database Seed"
Cohesion: 0.09
Nodes (33): OrderFilter, AttendanceTables, DEFAULT_DISPLAY_SETTINGS, DEFAULT_PRODUCTION_STEPS, __demo, DemoDb, DemoFile, DemoUser (+25 more)

### Community 17 - "Staff Attendance Schema"
Cohesion: 0.09
Nodes (30): attendance_punches_day_idx, attendance_punches_one_per_day, attendance_punches_user_day_idx, attendance_requests_status_idx, audit_attendance_requests, audit_attendance_settings, audit_leave_requests, leave_requests_user_idx (+22 more)

### Community 18 - "Data API Interface"
Cohesion: 0.07
Nodes (7): DataApi, ScheduleSettings, Customer, DisplayFeed, DisplayName, DisplaySettings, ProductionStep

### Community 19 - "Schedule DateTime Picker"
Cohesion: 0.12
Nodes (28): addDays(), CELL, DOT, fmtDay(), fmtTime(), iso(), klToday(), ScheduleDateTime() (+20 more)

### Community 20 - "Handover and Business Rules"
Cohesion: 0.08
Nodes (29): Attendance, leave and payroll rules (21 Dec 2026), Go-live checklist, Migration 0011 data integrity, Migration 0012 Staff Management Stage B, Migration 0013 overtime rules, Migration 0014 Stage C1 skills and documents, Migration 0015 Stage C2 KPIs, Open decisions for the Owner (+21 more)

### Community 21 - "Inventory API"
Cohesion: 0.13
Nodes (16): InventoryApi, demoInventory, InventoryTables, MovementRow, supabaseInventory, applyMovement(), Material, MaterialCategory (+8 more)

### Community 22 - "Finance HR Schema"
Cohesion: 0.12
Nodes (24): audit_expenses, audit_leave_entitlements, audit_order_costs, audit_staff_details, audit_staff_skills, audit_staff_training, expenses_date_idx, order_costs_order_idx (+16 more)

### Community 23 - "Data Integrity API"
Cohesion: 0.10
Nodes (16): IntegrityApi, clone(), demoIntegrity, IntegrityTables, now(), StepEvent, uid(), upgradeIntegrity() (+8 more)

### Community 24 - "Competency Data Layer"
Cohesion: 0.10
Nodes (19): demoCompetency, DemoDocument, ownerOnly(), uid(), upgradeCompetency(), check(), supabaseCompetency, COMPETENCY_LEVELS (+11 more)

### Community 25 - "Inventory Schema"
Cohesion: 0.16
Nodes (21): audit_material_costs, audit_material_price_rules, audit_materials, audit_stock_movements, material_costs_material_idx, materials_code_idx, public.add_material_cost(), public.get_material_cost_overview() (+13 more)

### Community 26 - "Competency Documents Schema"
Cohesion: 0.16
Nodes (20): audit_skill_assessments, audit_skill_definitions, audit_staff_documents, public.add_staff_document(), public.assess_skill(), public.save_skill_definition(), public.set_staff_document_visibility(), public.skill_assessments (+12 more)

### Community 27 - "KPI Computation"
Cohesion: 0.13
Nodes (14): MonthSummary, PerformanceRow, AUTO_METRICS, AutoMetric, autoValue(), clamp(), computeKpis(), DEFAULT_KPIS (+6 more)

### Community 28 - "Profiles and Phase 1 Tests"
Cohesion: 0.11
Nodes (12): public.current_profile(), public.is_owner(), public.list_staff_names(), public.perm_rank(), public.profiles, pg_temp.act_as(), pg_temp.check(), kv (+4 more)

### Community 29 - "Staff Management API"
Cohesion: 0.13
Nodes (8): StaffMgmtApi, demoStaffMgmt, StaffMgmtTables, upgradeStaffMgmt(), supabaseStaffMgmt, OvertimeRequest, OvertimeStatus, StaffSchedule

### Community 30 - "Finance Calculations"
Cohesion: 0.17
Nodes (19): attr(), completedAt(), EMPLOYMENT_STATUS, EMPLOYMENT_TYPES, EmploymentStatus, EmploymentType, EXPENSE_CATEGORIES, ExpenseCategory (+11 more)

### Community 31 - "App TS Config"
Cohesion: 0.10
Nodes (19): compilerOptions, allowArbitraryExtensions, allowImportingTsExtensions, erasableSyntaxOnly, jsx, lib, module, moduleDetection (+11 more)

### Community 32 - "Staff Mgmt Tests"
Cohesion: 0.20
Nodes (10): vitest, daysText(), OVERTIME_STATUS_LABELS, scheduleOn(), WEEKDAYS, Api, freshApi(), login() (+2 more)

### Community 33 - "Staff Management Schema"
Cohesion: 0.18
Nodes (12): audit_overtime_requests, audit_staff_schedules, public.cancel_overtime(), public.decide_overtime(), public.overtime_requests, public.request_overtime(), public.set_staff_schedule(), public.staff_details_guard() (+4 more)

### Community 34 - "Node TS Config"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, lib, module, moduleDetection, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 35 - "KPI Data Layer"
Cohesion: 0.20
Nodes (9): KpiApi, demoKpi, KpiTables, uid(), upgradeKpi(), supabaseKpi, SkillDepartment, KpiDefinition (+1 more)

### Community 37 - "Payroll Schema"
Cohesion: 0.36
Nodes (7): audit_payslips, public.delete_payslip(), public.mark_payslips_paid(), public.pay_lines_total(), public.payslips, public.reopen_payslip(), public.save_payslip()

### Community 38 - "Inventory Page"
Cohesion: 0.54
Nodes (7): isLowStock(), MATERIAL_CATEGORIES, MOVEMENT_LABELS, InventoryPage(), MaterialDetail(), MovementList(), qtyText()

### Community 40 - "Lint Config"
Cohesion: 0.33
Nodes (5): plugins, rules, react/only-export-components, react/rules-of-hooks, $schema

### Community 41 - "Brand Icons"
Cohesion: 0.40
Nodes (6): favicon.svg: bold W on yellow (#FFCC08) rounded square over #1c1c1c, apple-touch-icon.png: Wan Hub app icon, icon-192.png: Wan Hub app icon 192px, icon-512.png: W with HUB label on yellow rounded square, dark background, maskable-512.png: same mark with extra safe-zone padding for maskable PWA icon, Wan Hub brand mark (white W on yellow rounded square, dark background)

### Community 43 - "Lookup Lists"
Cohesion: 0.40
Nodes (4): DEFAULT_LOOKUPS, keyFromLabel(), Row, rows

## Knowledge Gaps
- **10 isolated node(s):** `Data layer contract (src/data/contract.ts)`, `Digital Job Board (TV displays)`, `/calculator empty placeholder`, `DatePicker (blocks Fridays and holidays)`, `Migration 0011 data integrity` (+5 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 326 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `DemoApi` connect `Demo API Core` to `Payroll Data Layer`, `Attendance API`, `KPI Data Layer`, `Competency API`, `Auth and Avatar Photos`, `Attendance Time Helpers`, `Finance and HR Contract`, `Demo Database Seed`, `Data API Interface`, `Inventory API`, `Data Integrity API`, `Competency Data Layer`, `Staff Management API`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._
- **What connects `Data layer contract (src/data/contract.ts)`, `Digital Job Board (TV displays)`, `/calculator empty placeholder` to the rest of the system?**
  _10 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Demo API Core` be split into smaller, more focused modules?**
  _Cohesion score 0.0983694199411922 - nodes in this community are weakly interconnected._
- **Why does `SupabaseApi` connect `Supabase API Adapter` to `Payroll Data Layer`, `Attendance API`, `KPI Data Layer`, `Competency API`, `Auth and Avatar Photos`, `Orders and Users API`, `Finance and HR Contract`, `Data API Interface`, `Inventory API`, `Data Integrity API`, `Competency Data Layer`, `Staff Management API`?**
  _High betweenness centrality (0.029) - this node is a cross-community bridge._
- **Should `Payroll Data Layer` be split into smaller, more focused modules?**
  _Cohesion score 0.060764587525150904 - nodes in this community are weakly interconnected._
- **Why does `DataApi` connect `Data API Interface` to `Demo API Core`, `Payroll Data Layer`, `Attendance API`, `KPI Data Layer`, `Competency API`, `Auth and Avatar Photos`, `Supabase API Adapter`, `Orders and Users API`, `Finance and HR Contract`, `Demo Database Seed`, `Inventory API`, `Data Integrity API`, `Staff Management API`?**
  _High betweenness centrality (0.029) - this node is a cross-community bridge._
- **Should `Attendance API` be split into smaller, more focused modules?**
  _Cohesion score 0.054244306418219465 - nodes in this community are weakly interconnected._