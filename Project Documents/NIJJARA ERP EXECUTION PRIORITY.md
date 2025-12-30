# 📂 NIJJARA ERP: PHASE 2 EXECUTION PRIORITY

╔════════════════════════════════════════════════════════════════════════╗
║ 📅 **Target:** Immediate Development Cycle                             ║
║ 📌 **Focus:** UI Fixes ➔ Financial Allocations ➔ HR Core ➔ Payroll   ║
╚════════════════════════════════════════════════════════════════════════╝

---

## 1] 🛠 PRIORITY TIER 1: IMMEDIATE FIXES & ACCESS CONTROL

**Rationale:** Stabilize the entry point and fix visual glitches before adding heavy logic.

### 1.1] 🔐 Login UI & Experience Fixes

*(Addressing specific UI bugs)*

> **Goal:** Ensure a polished "A+ Grade" look immediately upon entry.

* **1.1.1** ➤ **Fix Password Eye-Icon Overlap:** Adjust CSS padding/z-index to prevent the eye icon from overlapping Arabic placeholder text.
* **1.1.2** ➤ **Fix Login Card Sizing:** Adjust vertical height constraints to prevent the card from appearing larger than intended on standard viewports.

### 1.2] 👤 User Access Features

*(Addressing missing entry flows)*

> **Goal:** Allow user recovery and onboarding without direct DB intervention.

* **1.2.1** ➤ **Forgot Password Recovery:** Implement backend logic to verify identity and allow password reset.
* **1.2.2** ➤ **Create-New-User Entry:** Add a "Register" flow on the login page to create new system users (linked to potential/existing Employee records).

---

## 2] 💰 PRIORITY TIER 2: FINANCIAL ALLOCATION ARCHITECTURE

**Rationale:** You explicitly prioritized Indirect Expenses and Project Revenues. These are critical for the "Project Profitability" calculation and are independent of HR.

### 2.1] 🏗 Project Revenue Recording

> **Goal:** Capture the "Cash In" side of the equation.

* **2.1.1** ➤ **Revenue Transaction Form:** Create entry screens for Inbound Transactions linked to `PRJ_Projects`.
* **2.1.2** ➤ **Status Logic:** Implement Issued vs. Paid status updates based on `FIN_Invoices` logic.

### 2.2] 📉 Indirect Expense Capture (The "Overhead" Pool)

> **Goal:** Capture "Cash Out" that isn't directly material (Rent, Salaries, Assets).

* **2.2.1** ➤ **Periodical Expenses:** Implement logic to capture expenses with a start/end date (Rent, Utilities).
* **2.2.2** ➤ **One-Time (Deferred) Expenses:** Implement the "Virtual Period" logic to split large assets (e.g., Machinery) into monthly portions.

### 2.3] 🧮 The Allocation Engine (Moving Money to Projects)

> **Goal:** The core mathematical engine that distributes overhead to projects based on time overlap.

* **2.3.1** ➤ **Overlap Calculation:** Implement `fin_calcProjectOverlapDays` to find which projects were active during an expense window.
* **2.3.2** ➤ **Writing Allocations:** Create the trigger to write rows to `FIN_Allocations` upon expense approval.
* **2.3.3** ➤ **Lifecycle Statuses:** Ensure allocations are marked `POSTED` or `PLANNED` correctly.

---

## 3] 👥 PRIORITY TIER 3: HR CORE & PAYROLL HANDOFF

**Rationale:** Establishing the "Time & Compliance" facts. This is the prerequisite for the Finance Payroll Engine.

### 3.1] ⏱ Attendance Engine & Derivations

> **Goal:** Transform raw punches into "Effective Minutes" (Late, Early, OT).

* **3.1.1** ➤ **Grace Logic:** Implement `sys_applyGrace` to handle lateness and early leave buffers.
* **3.1.2** ➤ **Violation Triggers:** Auto-generate `HRM_Violations` records when effective minutes > 0.
* **3.1.3** ➤ **Occurrence Indexing:** Logic to track if this is the 1st, 2nd, or 3rd violation in a month for tiered penalties.

### 3.2] 📄 HR Payroll Advice (The Artifact)

> **Goal:** The official output document from HR to Finance.

* **3.2.1** ➤ **Advice Generation:** Aggregating attendance, approved OT, and confirmed violations into a "Payment Request" dataset.
* **3.2.2** ➤ **Handover Status:** Marking the advice as "Submitted to Finance" (Read-only for HR, actionable for Finance).

---

## 4] 💵 PRIORITY TIER 4: FINANCE PAYROLL ENGINE (Best Practice Follow-up)

**Rationale:** Once HR sends the "Advice" (Tier 3), Finance must process it to actually deduct money and book costs.

### 4.1] ⚙ Payroll Computation (The "Money" Logic)

> **Goal:** Converting HR minutes into Currency.

* **4.1.1** ➤ **Payroll Run Generation:** Create `FIN_PayrollRuns` and `FIN_PayrollLines`.
* **4.1.2** ➤ **Rate Application:** Apply OT Rates (Weekday/Weekend) and Deduction Tiers (based on occurrence index).
* **4.1.3** ➤ **Breakdown JSON:** Persist the exact math used for every line item for audit purposes.

### 4.2] 🏦 Disbursement & Booking

* **4.2.1** ➤ **Payment Execution:** logic to mark the Payroll Run as "PAID" and reduce Company Cash/Bank balance.

---

## 5] 📊 PRIORITY TIER 5: PROJECT ANALYTICS & OPERATIONS

**Rationale:** Now that Revenue, Direct Cost, Indirect Allocation, and Labor Costs are built, we can finally show the "Truth" of the project.

### 5.1] 📈 Project 360° Profitability Dashboard

* **5.1.1** ➤ **Aggregator:** Sum `Revenue` - (`Direct Materials` + `Allocated Indirect` + `Allocated Labor`).
* **5.1.2** ➤ **Visualization:** Display the Net Profit and Margin % per project.

### 5.2] 👛 Treasury Operations (Custody & Advances)

* **5.2.1** ➤ **Custody Engine:** Non-negative balance checks and transfer logic.
* **5.2.2** ➤ **Advance Settlements:** Auto-deduct loan repayments from the Payroll Engine flow.

---

## 6] 🛡 PRIORITY TIER 6: SYSTEM HARDENING

**Rationale:** Final administrative controls.

* **6.1** ➤ **Audit Logs:** Full viewer for system activity.
* **6.2** ➤ **Role Enforcement:** Strict backend blocking based on assigned roles.

---
