# AUDIT LOGGING SYSTEM FIX

## Current Problems:
1. logAudit function signature doesn't match schema
2. Missing fields: AUD_ID, Result_Status, Severity, Request_ID, Target_Type, IP_Address, Device_Info
3. Field names don't match schema
4. Rows 126-127 in CSV show completely wrong format

## Schema (SYS_AuditLogs.csv Row 1):
```
AUD_ID, Event_At, Actor_USR_ID, Actor_Username, Action_Type, Module_Key, Resource_Key, Target_Type, Target_ID, Result_Status, Severity, Request_ID, Diff_JSON, Meta_JSON, IP_Address, Device_Info, Notes, Created_At, Created_By
```

## New logAudit_ Function (with underscore for internal use):
```javascript
function logAudit_(actionType, module, resource, targetType, targetId, resultStatus, severity, actor, notes, diffJson, metaJson) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const auditSheet = ss.getSheetByName('SYS_AuditLogs');
    
    if (!auditSheet) {
      console.error('[logAudit_] SYS_AuditLogs sheet not found!');
      return;
    }
    
    // Get actor info if not provided
    const actorInfo = actor || Session.getActiveUser().getEmail() || 'SYSTEM';
    
    // Get USR_ID from email
    let actorUsrId = '';
    let actorUsername = '';
    try {
      const usersSheet = ss.getSheetByName('SYS_Users');
      if (usersSheet) {
        const keys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
        const data = usersSheet.getRange(6, 1, usersSheet.getLastRow() - 5, usersSheet.getLastColumn()).getValues();
        
        for (let r = 0; r < data.length; r++) {
          const user = {};
          keys.forEach((key, idx) => { user[key] = data[r][idx]; });
          
          if (user.USR_Email === actorInfo || user.USR_Username === actorInfo || user.USR_ID === actorInfo) {
            actorUsrId = user.USR_ID;
            actorUsername = user.USR_Username;
            break;
          }
        }
      }
    } catch (e) {
      console.error('[logAudit_] Failed to get actor info:', e.message);
    }
    
    // Generate audit ID
    const lastRow = auditSheet.getLastRow();
    let nextNum = 1;
    if (lastRow >= 6) {
      const lastIdRange = auditSheet.getRange(lastRow, 1);
      const lastId = lastIdRange.getValue();
      if (lastId && typeof lastId === 'string' && lastId.startsWith('AUD-')) {
        nextNum = parseInt(lastId.split('-')[1]) + 1;
      }
    }
    const audId = `AUD-${String(nextNum).padStart(5, '0')}`;
    
    const now = new Date();
    const sessionId = Session.getTemporaryActiveUserKey() || '';
    
    // Match schema EXACTLY
    auditSheet.appendRow([
      audId,                  // AUD_ID
      now,                    // Event_At
      actorUsrId,             // Actor_USR_ID
      actorUsername,          // Actor_Username
      actionType,             // Action_Type
      module,                 // Module_Key
      resource,               // Resource_Key
      targetType,             // Target_Type
      targetId,               // Target_ID
      resultStatus,           // Result_Status
      severity,               // Severity
      sessionId,              // Request_ID (using session as request ID)
      diffJson || '',         // Diff_JSON
      metaJson || '',         // Meta_JSON
      '',                     // IP_Address (not available in Apps Script)
      '',                     // Device_Info (not available in Apps Script)
      notes || '',            // Notes
      now,                    // Created_At
      actorInfo               // Created_By
    ]);
    
    console.log(`[Audit] ${actionType} | ${module}.${resource} | ${targetType}:${targetId} | ${resultStatus}`);
    
  } catch (e) {
    console.error('[logAudit_] Error:', e.message);
  }
}
```

## Usage Examples:
```javascript
// Login success
logAudit_('LOGIN', 'SYS', 'Authentication', 'User', 'USR-00001', 'SUCCESS', 'INFO', 'mkhoraiby', 'Successful login: mkhoraiby', '', '');

// Create user
logAudit_('CREATE', 'SYS', 'Users', 'User', actualNextId, 'SUCCESS', 'INFO', actor, `Created user: ${username} from employee ${formData.EMP_ID}`, '', JSON.stringify({empId: formData.EMP_ID, role: formData.ROLE_ID}));

// Password reset
logAudit_('PWD_RESET', 'SYS', 'Users', 'User', usrId, 'SUCCESS', 'INFO', actor, `Password reset for user: ${username}`, '', '');
```

## Action Plan:
1. ✅ Fix getUserAuditLogs date serialization
2. ✅ Fix Event_At field name in sort
3. ⏳ Replace logAudit() with proper logAudit_()
4. ⏳ Update all callers to use new signature
5. ⏳ Test in production
