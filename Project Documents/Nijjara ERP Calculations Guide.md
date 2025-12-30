# Nijjara ERP Phase 2: Simplified Calculation & Logic Blueprint

## 1] 📄 Document Brief

This document is the **Calculation Engine Blueprint** for Nijjara ERP. It defines how the ERP transforms raw inputs (user entries + approved records) into deterministic, auditable outputs across modules.

It covers:

* **Business Logic:** Why the ERP calculates this.
* **Mathematics:** The formulas and rules (including grace).
* **Programming Logic:** The functions needed to execute it consistently.
* **Schema Requirements:** The Google Sheets tabs + required headers to support the calculations.

**Core Philosophy:**

* **System** defines shared constants and resolution rules (settings/policies).
* **HR** produces **time & compliance facts** (attendance, OT minutes, violations).
* **Finance** produces **money & authoritative balances** (payroll, invoices, advances, custody, allocations).
* **Projects** aggregates finance outputs into **performance metrics**.

---

## 2] ⚙️ MODULE: SYSTEM (Global Standards)

### 2.1 Sub-Module: Standardization, Units & Grace Controls

Global rules ensuring consistency across all calculations.

#### ➢ Required Calc. from Business Perspective

* Ensure **monetary amounts** are stored with fixed precision (2 decimals).
* Ensure **time** is measured in a single unit (Minutes).
* Ensure **grace logic** is standardized (grace always expressed as minutes and applied consistently).
* Ensure approvals/locking rules are respected when consuming facts for payable outputs.

#### ➢ Required Calc. from Mathematical Perspective

* `Money_Round(x) = ROUND(x, 2)`
* `Hours_Derived = Minutes_Integer / 60`
* `Apply_Grace(raw_minutes, grace_minutes) = MAX(0, raw_minutes - grace_minutes)`
* Payroll Period:
  * `period_month = YYYY-MM`
  * `period_start = first_day(period_month)`
  * `period_end = last_day(period_month)`

#### ➢ Required Calc. from Programming Perspective

* **Function:** `sys_normalizeCurrency(amount)` → rounds to 2 decimals.
* **Function:** `sys_calcDurationMinutes(start_at, end_at)` → integer minutes difference.
* **Function:** `sys_applyGrace(raw_minutes, grace_minutes)` → clamps after subtraction.
* **Function:** `sys_getSetting(setting_key)` → resolves numeric/system values.
* **Function:** `sys_isApproved(record)` and `sys_isLocked(payrun)` → gating for payable flows.

#### ➢ Required Preparations (ERP Schema)

* **Tab:** `SYS_Settings`
* **Headers:** `setting_id` | `setting_key` | `setting_value` | `setting_unit` | `status_id`
* **Expected Keys (examples):**
  * `CURRENCY_PRECISION` (2)
  * `TIME_UNIT` (MINUTES)
  * `LATE_GRACE_MINUTES`
  * `EARLY_LEAVE_GRACE_MINUTES`
  * `OT_GRACE_MINUTES`
  * `OT_ROUNDING_RULE_ID`
  * `MONTHLY_DEDUCTION_CAP`
  * `OT_RATE_WEEKDAY` | `OT_RATE_WEEKEND` | `OT_RATE_HOLIDAY`

---

## 3] 👥 MODULE: HR (Time & Compliance)

### 3.1 Sub-Module: Attendance (Grace-Aware Time Derivations)

Processing daily punch logs into normalized, grace-adjusted compliance facts.

#### ➢ Required Calc. from Business Perspective

* Identify late arrival and early leaving relative to shift expectations.
* Apply grace so minor deviations do not produce payable penalties.
* Produce clean “effective minutes” that downstream modules can consume deterministically.

#### ➢ Required Calc. from Mathematical Perspective

Raw minutes:

* `Raw_Late_Minutes = MAX(0, Actual_CheckIn - Shift_Start)`
* `Raw_Early_Minutes = MAX(0, Shift_End - Actual_CheckOut)`

Grace-adjusted minutes:

* `Eff_Late_Minutes = MAX(0, Raw_Late_Minutes - Late_Grace_Minutes)`
* `Eff_Early_Minutes = MAX(0, Raw_Early_Minutes - EarlyLeave_Grace_Minutes)`

#### ➢ Required Calc. from Programming Perspective

* **Function:** `hr_calcAttendanceMinutes(att_row, shift_config)`:
  * computes raw minutes
  * applies grace using `sys_applyGrace`
  * stores both raw and effective values
* **Function:** `hr_resolveShiftExpectedTimes(emp_id, date)`:
  * returns expected start/end times (from settings/policy)

#### ➢ Required Preparations (ERP Schema)

* **Tab:** `HRM_Attendance`
* **Headers:**
  * `att_id` | `emp_id` | `att_date`
  * `check_in_at` | `check_out_at`
  * `raw_minutes_late` | `raw_minutes_early_leave`
  * `eff_minutes_late` | `eff_minutes_early_leave`

---

### 3.2 Sub-Module: Violations (Persisted Compliance Facts)

Generating auditable violation records from effective attendance deviations.

#### ➢ Required Calc. from Business Perspective

* If effective late/early minutes are above zero, create violations.
* Track repeated occurrences within the payroll month to support tiered penalties.
* Snapshot which rule applies at confirmation time to prevent ambiguity if policies change later.

#### ➢ Required Calc. from Mathematical Perspective

Violation triggers:

* `Late_Violation = (Eff_Late_Minutes > 0)`
* `Early_Violation = (Eff_Early_Minutes > 0)`

Unauthorized absence trigger:

* Working day exists, but:
  * no attendance record, and
  * no approved leave covering that day

Occurrence Index (monthly):

* For each `emp_id`, `vio_type_id`, `period_month`:
  * `occurrence_index = rank(vio_date asc, vio_id asc)`

Rule snapshot mapping (example contract):

* Late → `PAY:DED_RULE:LATE_TIERED`
* Early Leave → `PAY:DED_RULE:EARLY_LEAVE_TIERED`
* Unauthorized Absence → `PAY:DED_RULE:ABSENCE_UNAUTHORIZED_DAILY`

#### ➢ Required Calc. from Programming Perspective

* **Function:** `hr_processDailyAttendance(date)`:
  * evaluates all employees
  * ensures attendance record exists when applicable
  * generates violations from effective minutes
* **Function:** `hr_generateViolation(emp_id, type_id, date, qty_minutes, source_att_id)`:
  * writes persisted facts
* **Function:** `hr_snapshotOccurrenceIndex(emp_id, vio_type_id, period_month)`:
  * ranks and stores occurrence_index
* **Function:** `hr_confirmViolation(vio_id)`:
  * locks `rule_id` snapshot
  * locks occurrence_index immutability for confirmed state

#### ➢ Required Preparations (ERP Schema)

* **Tab:** `HRM_Violations`
* **Headers:**
  * `vio_id` | `emp_id` | `vio_date` | `vio_type_id`
  * `qty_minutes` | `source_att_id`
  * `occurrence_index` | `rule_id`
  * `severity_id` | `status_id`

---

### 3.3 Sub-Module: Overtime (Timekeeping Only, Grace-Aware)

Capturing overtime minutes from approved requests without any money logic.

#### ➢ Required Calc. from Business Perspective

* Convert OT start/end range into raw minutes.
* Apply OT grace to ignore negligible overtime.
* Store effective minutes to be used by Finance for payable rounding and rate application.

#### ➢ Required Calc. from Mathematical Perspective

Raw OT:

* `OT_Raw_Minutes = ROUND_TO_MINUTE(End - Start)`

Grace-adjusted OT:

* `OT_Eff_Minutes = MAX(0, OT_Raw_Minutes - OT_Grace_Minutes)`

(OT payable rounding occurs in Finance, not HR.)

#### ➢ Required Calc. from Programming Perspective

* **Function:** `hr_calcOTRawMinutes(start_at, end_at)` → validates end > start, returns rounded minutes.
* **Function:** `hr_applyOTGrace(raw_minutes)` → uses `sys_applyGrace(raw, OT_GRACE_MINUTES)`.

#### ➢ Required Preparations (ERP Schema)

* **Tab:** `HRM_LeaveOvertime`
* **Headers:**
  * `lot_id` | `emp_id`
  * `record_type_id` (OT/LEAVE)
  * `type_id` (weekday/weekend/holiday for OT classification)
  * `start_at` | `end_at`
  * `raw_qty_minutes` | `eff_qty_minutes`
  * `status_id`

---

## 4] 💵 MODULE: FINANCE (Money & Treasury)

### 4.1 Sub-Module: Payroll Engine (Authoritative Money Output)

Converts approved HR facts into payable amounts.

#### ➢ Required Calc. from Business Perspective

* Compute gross earnings and total deductions with strict approval gates.
* Apply monthly deduction caps.
* Generate immutable payroll lines once the payroll run is locked.
* Maintain audit traceability for every component used in the payroll result.

#### ➢ Required Calc. from Mathematical Perspective

Basic salary:

* `Basic_Salary = HRM_Employees.basic_salary`

OT payable minutes (rounding applied to HR effective OT minutes):

* `OT_Payable_Minutes = CEILING(OT_Eff_Minutes / Step) * Step`
  * Step derived from `OT_ROUNDING_RULE_ID` (15, 30, 60 mins)

OT payable hours:

* `OT_Payable_Hours = OT_Payable_Minutes / 60`

OT amount per OT record:

* `OT_Record_Amount = OT_Payable_Hours * OT_Rate`
  * Rate by OT type:
    * weekday → `OT_RATE_WEEKDAY`
    * weekend → `OT_RATE_WEEKEND`
    * holiday → `OT_RATE_HOLIDAY`

OT total:

* `OT_Amount = SUM(OT_Record_Amount)`

Deduction per violation (tiered):

* `Deduction(vio) = FIXED_AMOUNT` OR `Basic_Salary * (PERCENT / 100)`
* Tier selected using `occurrence_index`

Monthly deduction cap:

* `Deduction_Amount = MIN(SUM(Deduction(vio)), MONTHLY_DEDUCTION_CAP)`

Advance settlement:

* `Monthly_Due = monthly_settlement_amount OR (adv_amount / settlement_period_months)`
* `Settlement = MIN(Monthly_Due, balance_amount)`
* `Advance_Settlement_Amount = SUM(Settlement)`

Net Pay:

* `Net_Pay = Basic_Salary + OT_Amount + Bonus_Amount - Deduction_Amount - Advance_Settlement_Amount`

#### ➢ Required Calc. from Programming Perspective

* **Function:** `fin_generatePayrollRun(period_month)`:
  * loads approved HR facts for month
  * generates payroll lines for each employee
* **Function:** `fin_calcOTPayableMinutes(eff_minutes, rounding_rule_id)`:
  * ceiling rounding by step
* **Function:** `fin_calcOTAmount(ot_records, rates)`:
  * sums OT record amounts
* **Function:** `fin_calcDeductionForViolation(vio, policy_json, basic_salary)`:
  * resolves tier by occurrence_index
* **Function:** `fin_applyMonthlyDeductionCap(sum_ded, cap)`:
  * returns capped total
* **Function:** `fin_applyAdvanceSettlements(period_month)`:
  * computes and updates balances on payroll approval
* **Function:** `fin_buildPayrollBreakdownJSON(line_inputs)`:
  * persists audit contract snapshot

Approval gates (must be enforced before inclusion):

* OT included only if OT status is approved
* Violations included only if violation status is confirmed

#### ➢ Required Preparations (ERP Schema)

* **Tab:** `HRM_Employees`

  * `emp_id` | `basic_salary` | (other HR fields)
* **Tab:** `FIN_PayrollRuns`

  * `run_id` | `period_month` | `status_id` | `created_at`
* **Tab:** `FIN_PayrollLines`

  * `line_id` | `run_id` | `emp_id`
  * `basic_salary` | `ot_amount` | `bonus_amount`
  * `deduction_amount` | `advance_settlement_amount`
  * `net_pay` | `breakdown_json`
* **Tab:** `FIN_Policies` (deduction rules JSON)

  * `policy_id` | `group_id` | `value_json` | `status_id`

---

### 4.2 Sub-Module: Advances (Employee Debt)

Tracks balances and payroll-driven settlement math.

#### ➢ Required Calc. from Business Perspective

* Maintain advance balance accurately.
* Apply monthly settlement during payroll approval.
* Ensure advances remain isolated from custody operations.

#### ➢ Required Calc. from Mathematical Perspective

Balance:

* `balance_amount = adv_amount - total_settled`

Settlement update on payroll approval:

* `total_settled += settlement`
* `balance_amount = adv_amount - total_settled`
* If `balance_amount <= 0` then status becomes settled.

#### ➢ Required Calc. from Programming Perspective

* **Function:** `fin_calcAdvanceBalance(adv_amount, total_settled)`
* **Function:** `fin_settleAdvanceOnPayroll(adv_id, settlement_amount)`

#### ➢ Required Preparations (ERP Schema)

* **Tab:** `FIN_Advances`
  * `adv_id` | `emp_id`
  * `adv_amount` | `total_settled` | `balance_amount`
  * `monthly_settlement_amount` | `settlement_period_months`
  * `status_id`

---

### 4.3 Sub-Module: Invoice Balances (Receivables)

Computes payment totals, remaining balances, and derived status.

#### ➢ Required Calc. from Business Perspective

* Track how much was paid on each invoice.
* Automatically reflect payment progress via balance-derived status.

#### ➢ Required Calc. from Mathematical Perspective

* `total_paid = SUM(payments.amount where invoice_id matches)`
* `balance_amount = total_amount - total_paid`

Status rules:

* If `balance_amount <= 0` and `total_amount > 0` → PAID
* Else if `total_paid > 0` and `balance_amount > 0` → PARTIAL
* Else if `total_paid = 0` and not VOID → ISSUED (or DRAFT until issued action)

#### ➢ Required Calc. from Programming Perspective

* **Function:** `fin_recalcInvoiceTotals(invoice_id)`
* **Function:** `fin_autoUpdateInvoiceStatus(invoice_id)`

#### ➢ Required Preparations (ERP Schema)

* **Tab:** `FIN_Invoices`

  * `invoice_id` | `total_amount` | `total_paid` | `balance_amount` | `status_id`
* **Tab:** `FIN_InvoicePayments`

  * `payment_id` | `invoice_id` | `amount` | `pay_date` | `status_id`

---

### 4.4 Sub-Module: Custody (Cash Wallet / Operational Cash)

Manages employee-held cash with strict non-negative enforcement.

#### ➢ Required Calc. from Business Perspective

* Maintain current custody balance for every custody account.
* Prevent transactions that would lead to negative balance.
* Support custody expense payments linked to finance transactions.
* Support two-party custody transfers (sender/receiver) with atomic postings.

#### ➢ Required Calc. from Mathematical Perspective

Account balance:

* `Current_Balance = SUM(In) - SUM(Out)`
* Adjustment entries:
  * allowed signed amount (positive increases, negative decreases)

Non-negative constraint:

* If `(Current_Balance - Outgoing_Amount) < 0` then reject.

Custody expense deduction (when finance transaction is posted via custody method):

* `bal_after = bal_before - amount`
* Must satisfy `bal_after >= 0`.

Transfer acceptance:

* Two ledger rows written atomically (TRANSFER_OUT, TRANSFER_IN).

#### ➢ Required Calc. from Programming Perspective

* **Function:** `fin_calcCustodyBalance(acct_id)`
* **Function:** `fin_validateNonNegativeBalance(acct_id, outgoing_amount)`
* **Function:** `fin_postCustodyExpenseFromTxn(txn_id)`
* **Function:** `fin_acceptCustodyTransfer(cust_trf_id)` (atomic double-entry)

#### ➢ Required Preparations (ERP Schema)

* **Tab:** `FIN_CustodyAccounts`

  * `acct_id` | `emp_id` | `current_balance` (calc/readonly) | `status_id`
* **Tab:** `FIN_CustodyLedger`

  * `entry_id` | `acct_id`
  * `txn_type_id` | `txn_date`
  * `amount` | `bal_before` | `bal_after`
  * `ref_type` | `ref_id`
* **Tab:** `FIN_CustodyTransfers`

  * `cust_trf_id` | `sender_emp_id` | `receiver_emp_id`
  * `amount` | `status_id` | `requested_at` | `accepted_at`

---

---

### 4.5 Sub-Module: Indirect Expense Allocation (Periodical & Once)

This sub-module converts indirect expenses into **posted project-level cost lines** that can be consumed by Projects profitability.

Key simplification rule used by Nijjara ERP:

* **Every indirect expense is allocated over a benefit time window**
* Allocation is performed using **time overlap (project-days)** as the default weighting
* One-time expenses are first converted into  **virtual periodic portions** , then allocated exactly like periodic expenses

---

#### 4.5.1 Allocation Method: TIME-BASED (Periodical Indirect Expenses)

Examples: Rent, monthly salaries (admin), utilities, security, subscriptions.

##### ➢ Required Calc. from Business Perspective

* Periodical indirect expenses are recorded with a  **defined coverage window** :
  * `period_start` and `period_end`
* The expense is allocated only to projects that were **active during the same period**
* Allocation must be:
  * deterministic (same inputs = same outputs)
  * auditable (allocation lines preserved)
  * gated (only posted/approved expenses produce posted allocations)

Default allocation base:

* **Project-days** inside the expense period (fair and simple)
* System may later support alternative bases (project value, labor hours), but the default is days

##### ➢ Required Calc. from Mathematical Perspective

Define:

* Expense amount: `E`
* Period window: `[P_start, P_end]`
* For each project `j`, its activity window: `[J_start, J_end]`

Overlap days for project `j`:

* `Overlap_Start = MAX(P_start, J_start)`
* `Overlap_End   = MIN(P_end, J_end)`
* `d_j = MAX(0, DAYS(Overlap_End - Overlap_Start) + 1)`

  (inclusive day count; if you use exclusive end dates, remove `+1` consistently everywhere)

Total project-days:

* `S = Σ d_j` over all eligible projects (where `d_j > 0`)

Allocation ratio and amount:

* `ratio_j = IF(S > 0, d_j / S, 0)`
* `alloc_j = Money_Round(E * ratio_j)`

Rounding reconciliation (must be deterministic):

* Let `A = Σ alloc_j`
* `diff = Money_Round(E - A)`
* Apply `diff` to a deterministic “winner” row (e.g., project with largest `d_j`, tie-break by `prj_id` ascending)

Result:

* `Σ alloc_j = E` always

##### ➢ Required Calc. from Programming Perspective

* **Function:** `fin_allocPeriodicalIndirectExpense(txn_id)`
  * loads expense transaction (`FIN_Transactions`)
  * validates `status_id = POSTED` (or approved per policy)
  * resolves `period_start`, `period_end`, `amount`
  * selects eligible projects with overlap > 0
  * computes `d_j`, `S`, `ratio_j`, `alloc_j` + reconciliation diff
  * writes allocation lines into `FIN_Allocations` with `alloc_status_id = POSTED`
  * ensures idempotency (re-run does not duplicate lines)
* **Function:** `fin_calcProjectOverlapDays(prj_row, period_start, period_end)`
  * returns `d_j` (integer days)
* **Function:** `fin_reconcileRoundedAllocations(lines, target_total_amount)`
  * applies deterministic rounding fix to guarantee exact total
* **Function:** `fin_isTxnEligibleForAllocation(txn_row)`
  * confirms:
    * `exp_class_id = INDIRECT`
    * `alloc_method_id = PERIODICAL`
    * `status_id` is eligible (POSTED/APPROVED)

##### ➢ Required Preparations (ERP Schema)

* **Tab:** `FIN_Transactions` (source)
  * **Headers (minimum for this sub-module):**
    * `txn_id` | `amount` | `direction_id`
    * `exp_class_id` (DIRECT/INDIRECT)
    * `alloc_method_id` (PERIODICAL/ONCE_DEFERRED)
    * `period_start` | `period_end`
    * `status_id`
    * (optional) `alloc_batch_id` | `notes`
* **Tab:** `PRJ_Projects` (eligibility window)
  * **Headers (minimum):**
    * `prj_id` | `start_date` | `end_date` | `status_id`
* **Tab:** `FIN_Allocations` (output)
  * **Headers (minimum):**
    * `alloc_id` | `source_txn_id` | `prj_id`
    * `period_start` | `period_end`
    * `ratio` | `alloc_amount`
    * `alloc_basis_qty` (days) | `alloc_basis_total` (total days)
    * `alloc_status_id` | `created_at`

---

#### 4.5.2 Allocation Method: ONCE (Deferred / Virtual Period Allocation)

Examples: Vehicle purchase, equipment purchase, major repair/overhaul, infrastructure upgrades.

This method is intentionally simplified:

* The “one-time” expense is converted to **period portions** (monthly by default)
* Each period portion is allocated using the same logic as 4.5.1

##### ➢ Required Calc. from Business Perspective

* One-time expenses must NOT be loaded fully onto:
  * the project that happened to exist at payment time, or
  * past projects that did not benefit
* Instead, they are stored as a **remaining balance** in a “factory overhead pool”
* Each period (month):
  * a fixed portion of the remaining balance is released
  * that portion is allocated to projects active during that period
* At the end of the benefit duration:
  * remaining balance reaches zero
  * total allocated equals original expense amount (auditable)

User inputs required (simple and practical):

* `benefit_start` (date the asset/repair becomes usable)
* `benefit_months` (estimated benefit duration)

  Optionally:
* `benefit_end` (if user prefers explicit end date)

##### ➢ Required Calc. from Mathematical Perspective

Define:

* Total amount: `E`
* Benefit start: `B_start`
* Benefit duration months: `M`
* Benefit end: `B_end = ADD_MONTHS(B_start, M) - 1 day` (if using inclusive end)

Monthly portion:

* `portion = Money_Round(E / M)`

Remainder handling:

* `portion_last = Money_Round(E - portion*(M-1))`

  (ensures total equals E exactly)

For each month k (1..M):

* `month_start_k = first_day(B_start shifted by k-1 months)`
* `month_end_k   = last_day(month_start_k)`
* If k = 1, clamp start to `B_start` (if mid-month start)
* If k = M, clamp end to `B_end` (if mid-month end)

Portion amount for that month:

* `E_k = portion` for k < M
* `E_k = portion_last` for k = M

Then allocate `E_k` across projects using the exact method in 4.5.1:

* compute overlap days `d_j` within `[month_start_k, month_end_k]`
* ratios and allocations sum to `E_k`

Remaining balance tracking:

* `remaining_before_1 = E`
* `remaining_after_k = Money_Round(remaining_before_k - E_k)`
* At end: `remaining_after_M = 0`

##### ➢ Required Calc. from Programming Perspective

* **Function:** `fin_registerDeferredIndirectExpense(txn_id, benefit_start, benefit_months)`
  * validates txn is posted/approved and classified as indirect once
  * creates a deferred plan record (schedule header)
  * sets remaining balance = amount
  * stores schedule parameters for later period execution
* **Function:** `fin_generateDeferredSchedule(schedule_id)`
  * expands months 1..M into schedule rows:
    * month window
    * planned portion amount (`E_k`)
  * ensures deterministic last-month remainder logic
* **Function:** `fin_postDeferredMonth(schedule_id, period_month)`
  * loads schedule row for that month
  * if already posted -> no-op (idempotent)
  * allocates `E_k` to projects (calls `fin_allocPeriodicalPortion(...)`)
  * writes `FIN_Allocations` lines referencing:
    * `source_txn_id`
    * `schedule_id`
    * `period_month`
  * updates remaining balance and marks month as posted
* **Function:** `fin_allocPeriodicalPortion(source_txn_id, schedule_id, period_start, period_end, portion_amount)`
  * same math as 4.5.1, but allocation amount is `portion_amount`
* **Policy Gate (recommended, simple):**
  * Deferred allocations are executed during `fin_closePeriod(period_month)` to ensure stable monthly results.

##### ➢ Required Preparations (ERP Schema)

* **Tab:** `FIN_Transactions` (source)
  * Must support:
    * `alloc_method_id = ONCE_DEFERRED`
    * `benefit_start` (or store on schedule header)
    * `benefit_months` (or store on schedule header)
* **Tab:** `FIN_IndirectDeferred` (schedule header; new)
  * **Headers:**
    * `sched_id` | `source_txn_id`
    * `benefit_start` | `benefit_months` | `benefit_end`
    * `total_amount`
    * `monthly_portion` | `last_portion`
    * `remaining_amount`
    * `status_id` (ACTIVE/CLOSED)
    * `created_at`
* **Tab:** `FIN_IndirectDeferredMonths` (schedule rows; new)
  * **Headers:**
    * `row_id` | `sched_id` | `period_month`
    * `period_start` | `period_end`
    * `portion_amount`
    * `posted_at` | `status_id` (PLANNED/POSTED)
* **Tab:** `FIN_Allocations` (output; reused)
  * Add (recommended) references for audit:
    * `sched_id` | `period_month`
  * Full minimum set (as in 4.5.1):
    * `alloc_id` | `source_txn_id` | `prj_id`
    * `period_start` | `period_end`
    * `ratio` | `alloc_amount`
    * `alloc_basis_qty` | `alloc_basis_total`
    * `alloc_status_id` | `created_at`
    * (optional) `sched_id` | `period_month`
* **Tab:** `FIN_PeriodClose` (optional but recommended; reused concept)
  * **Headers:**
    * `period_month` | `is_closed` | `closed_at` | `closed_by`

## 5] 🏗️ MODULE: PROJECTS (Performance)

### 5.1 Sub-Module: Project Costing & Profitability

Aggregates finance records into project performance metrics.

#### ➢ Required Calc. from Business Perspective

* Compute project revenue from posted inbound transactions.
* Compute direct costs from posted direct outbound transactions.
* Include allocated indirect costs when available (from Finance allocations).
* Produce profit and variance vs planned baseline.

#### ➢ Required Calc. from Mathematical Perspective

Revenue:

* `Revenue = SUM(FIN_Transactions.amount where project_id and direction=IN and status=POSTED)`

Direct Cost:

* `Direct_Cost = SUM(FIN_Transactions.amount where project_id and direction=OUT and expense_class=DIRECT and status=POSTED)`

Indirect Cost (allocated):

* `Indirect_Cost = SUM(FIN_Allocations.alloc_amount where project_id and alloc_status=POSTED)`

Totals:

* `Total_Cost = Direct_Cost + Indirect_Cost`
* `Profit = Revenue - Total_Cost`

Planned vs Actual variance:

* `Planned_Cost = SUM(PRJ_ProjectPlans.est_total where prj_id)`
* `Actual_Cost = Total_Cost`
* `Variance_Amount = Actual_Cost - Planned_Cost`
* `Variance_% = IF(Planned_Cost > 0, Variance_Amount / Planned_Cost, NULL)`

#### ➢ Required Calc. from Programming Perspective

* **Function:** `prj_calcRevenue(prj_id)`
* **Function:** `prj_calcDirectCost(prj_id)`
* **Function:** `prj_calcIndirectCost(prj_id)`
* **Function:** `prj_calcProfitability(prj_id)`
* **Function:** `prj_calcVariance(prj_id)`

#### ➢ Required Preparations (ERP Schema)

* **Tab:** `PRJ_Projects`

  * `prj_id` | `start_date` | `end_date` | `budget_total`
  * (optional cached metrics) `total_revenue` | `total_direct_cost` | `total_indirect_cost` | `net_profit`
* **Tab:** `PRJ_ProjectPlans`

  * `plan_id` | `prj_id` | `est_total` | `status_id`
* **Tab:** `FIN_Transactions`

  * `txn_id` | `project_id` | `amount`
  * `direction_id` | `exp_class_id` | `pay_method_id`
  * `period_start` | `period_end` | `status_id`
* **Tab:** `FIN_Allocations` (when used)

  * `alloc_id` | `source_txn_id` | `prj_id`
  * `ratio` | `alloc_amount` | `alloc_status_id`

---

## 6] 🔗 RELATIONSHIPS & DATA FLOW

This section connects the modules and clarifies which module produces which type of fact.

### A. SYSTEM ➔ HR (Grace & Standards Injection)

* **Source:** `SYS_Settings`
* **Destination:** HR calculation functions
* **Logic:** HR reads grace minutes and time standards from SYS to compute effective minutes and compliant facts.

### B. HR ➔ FINANCE (Payroll Inputs Pipeline)

* **Source:** HR time/compliance facts:
  * `HRM_LeaveOvertime` (effective OT minutes, approved)
  * `HRM_Violations` (confirmed, tier-ready via occurrence index)
* **Destination:** `FIN_PayrollLines`
* **Logic:** Finance consumes approved HR records only, applies rates/caps, and produces money outputs.

### C. FINANCE ➔ PROJECTS (Costing & Performance Pipeline)

* **Source:** Finance authoritative records:
  * `FIN_Transactions` (revenue and direct cost)
  * `FIN_Allocations` (indirect allocated cost when posted)
* **Destination:** `PRJ_Projects` dashboards/aggregations
* **Logic:** Projects is an aggregation layer that sums posted finance facts into project KPIs.

### D. FINANCE ➔ FINANCE (Custody ↔ Transactions Consistency Loop)

* **Source:** `FIN_Transactions` posted with pay_method = CUSTODY
* **Destination:** `FIN_CustodyLedger`
* **Logic:** Posting a custody-paid expense must atomically reduce custody balance and preserve a ledger reference to the finance transaction.
