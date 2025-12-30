
---

##  BUG FIXES (2025-12-26)

**Issues Fixed**:
1.  Add User button now calls openAddUserFlow() instead of opening employee form
2.  Role dropdown in user table now loads actual roles from SYS_Roles instead of showing "???? ???????..."

**Technical Details**:
- Added if (entityKey === 'SYS_Users') check in enderEntityTabs() to wire correct button handler
- Created loadRolesIntoDropdowns() and populateRoleDropdowns() functions to fetch and populate role dropdowns
- Roles are cached in olesData array for performance

**Status**:  Deployed and ready for testing
