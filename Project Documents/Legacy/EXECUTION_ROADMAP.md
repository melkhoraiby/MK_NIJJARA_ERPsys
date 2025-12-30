# 🚀 NIJJARA ERP - EXECUTION ROADMAP (CLIENT PRIORITIES)

**Start Date**: December 27, 2025  
**Target**: December 31, 2025  
**Strategy**: Copy working patterns + Schema-first approach

---

## 📋 **EXECUTION ORDER** (Per Client Priority)

### **TIER 1: Login & Access** (4 hours)
- [ ] 1.1.1 Fix password eye-icon overlap (CSS only)
- [ ] 1.1.2 Fix login card sizing (CSS only)
- [ ] 1.2.1 Forgot password recovery (Backend + Frontend)
- [ ] 1.2.2 Create-new-user from login (Frontend flow)

### **TIER 2: Financial Allocation** (16 hours)
- [ ] 2.1.1 Revenue transaction form (Copy Direct Expenses pattern)
- [ ] 2.1.2 Revenue status logic (Copy Invoice pattern)
- [ ] 2.2.1 Periodical expenses capture (New form)
- [ ] 2.2.2 One-time deferred expenses (New logic + FIN_IndirectDeferred)
- [ ] 2.3.1 Overlap calculation engine (Math function)
- [ ] 2.3.2 Write to FIN_Allocations (Triggers)
- [ ] 2.3.3 Allocation lifecycle statuses (Status management)

### **TIER 3: HR Core** (12 hours)
- [ ] 3.1.1 Grace logic implementation (sys_applyGrace)
- [ ] 3.1.2 Violation auto-generation (From attendance)
- [ ] 3.1.3 Occurrence indexing (Tiered tracking)
- [ ] 3.2.1 Payroll advice generation (HR artifact)
- [ ] 3.2.2 Handover status to Finance (Workflow)

### **TIER 4: Payroll Engine** (16 hours)
- [ ] 4.1.1 Payroll runs generation (FIN_PayrollRuns/Lines)
- [ ] 4.1.2 Rate application (OT rates, deduction tiers)
- [ ] 4.1.3 Breakdown JSON persistence (Audit trail)
- [ ] 4.2.1 Payment execution logic (Disbursement)

### **TIER 5: Project Analytics** (8 hours)
- [ ] 5.1.1 Profitability aggregator (Sum all costs)
- [ ] 5.1.2 Project 360° visualization (Dashboard)
- [ ] 5.2.1 Custody engine (Balance checks)
- [ ] 5.2.2 Advance settlements (Auto-deduction)

### **TIER 6: System Hardening** (4 hours)
- [ ] 6.1 Audit logs viewer (System activity UI)
- [ ] 6.2 Role enforcement (Backend blocking)

---

## ⏱ **TIME BUDGET** (60 hours total over 4 days = Achievable!)

| Tier | Hours | Days |
|------|-------|------|
| Tier 1 | 4h | 0.5 day |
| Tier 2 | 16h | 2 days |
| Tier 3 | 12h | 1.5 days |
| Tier 4 | 16h | 2 days |
| Tier 5 | 8h | 1 day |
| Tier 6 | 4h | 0.5 day |
| **TOTAL** | **60h** | **7.5 days** |

⚠️ **We need to work in parallel and be VERY efficient to hit 4 days!**

---

## 🎯 **STARTING NOW: TIER 1.1 - Login UI Fixes**

**Reference**: Current login code in index.html (lines ~1-500)  
**Schema**: Not applicable (CSS only)  
**Pattern**: Direct CSS fixes

### Task 1.1.1: Fix Password Eye-Icon Overlap
**File**: index.html  
**Action**: Adjust padding on password input field

### Task 1.1.2: Fix Login Card Sizing  
**File**: index.html  
**Action**: Adjust max-height and padding on login card

---

**Should I start with Tier 1.1 (Login UI Fixes) immediately?** 

Type "GO" and I'll begin! 🚀
