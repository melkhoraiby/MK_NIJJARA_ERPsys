const SHEET_ID = '18mQwnqfCktsNoLn-d8Dbz4zInXfjFEzsdbaUi7fGi9s';
const DATA_TAB_NAME = 'HRM_Employees';
const DROPDOWN_TAB_NAME = 'ENG_Dropdowns';
const LOG_TAB_NAME = 'DBUG';
const DRIVE_ROOT_FOLDER = 'ERP_Documents';

/* =========================================================================
   1.0 STANDARD SERVING
   ========================================================================= */

function doGet() {
  logInfo('SYSTEM', 'PAGE_LOAD', 'doGet', '', '', 'Serving index.html');
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('نظام نجارة ERP')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* =========================================================================
   2.0 CONFIGURATION & SCHEMA (5-Row Schema)
   ========================================================================= */

function getFormConfiguration() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    logDebug(actor, 'FUNC_START', 'getFormConfiguration', '', '', 'Begin 5-row schema fetch');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(DATA_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${DATA_TAB_NAME} not found`);

    const lastCol = sheet.getLastColumn();
    if (lastCol < 1) return { uniqueTabs: [], fields: [], dropdowns: {}, nextId: 'EMP-001', visibleColumns: [] };

    // 5-Row Schema:
    // Row 1: Keys, Row 2: Labels (Arabic), Row 3: Tabs, Row 4: Type+Rules, Row 5: Visibility
    const schemaRange = sheet.getRange(1, 1, 5, lastCol).getValues();
    const keys = schemaRange[0];
    const labels = schemaRange[1];
    const tabs = schemaRange[2];
    const typeRules = schemaRange[3];
    const visibility = schemaRange[4];

    const fields = [];
    const tabsSet = new Set();
    const dropdownKeysToFetch = new Set();
    const visibleColumns = [];
    let needsAutoId = false;

    for (let c = 0; c < lastCol; c++) {
      const key = keys[c];
      if (!key) continue;

      // Skip ALL system auto-fill columns from form (but still process for database)
      const systemFields = ['EMP_Crt_At', 'EMP_Crt_By', 'EMP_Upd_At', 'EMP_Upd_By',
                           'Created_At', 'Created_By', 'Updated_At', 'Updated_By'];
      if (systemFields.includes(key)) continue;

      const rawType = String(typeRules[c] || 'String');
      const vis = String(visibility[c] || 'SHOW').toUpperCase();
      const tabName = tabs[c] || 'عام';
      const label = labels[c] || key;

      // Parse Type Rules
      const parsed = parseTypeRules(rawType);

      // Check for AutoG.EMP (Auto-Generate Employee ID)
      if (rawType.startsWith('AutoG.EMP')) {
        needsAutoId = true;
      }

      // Collect dropdown keys
      if (parsed.baseType.startsWith('Dropdown|')) {
        dropdownKeysToFetch.add(parsed.baseType.split('|')[1]);
      }

      // Track visible columns for grid
      if (vis === 'SHOW') {
        visibleColumns.push({ key: key, label: label });
      }

      tabsSet.add(tabName);

      fields.push({
        key: key,
        label: label,
        tab: tabName,
        type: parsed.baseType,
        isLocked: parsed.isLocked,
        isRequired: parsed.isRequired,
        visibility: vis
      });
    }

    // Fetch Dropdowns
    const dropdowns = {};
    if (dropdownKeysToFetch.size > 0) {
      const ddSheet = ss.getSheetByName(DROPDOWN_TAB_NAME);
      if (ddSheet) {
        const ddData = ddSheet.getDataRange().getValues();
        for (let r = 1; r < ddData.length; r++) {
          const dKey = ddData[r][0];
          const dVal = ddData[r][2];
          if (dropdownKeysToFetch.has(dKey)) {
            if (!dropdowns[dKey]) dropdowns[dKey] = [];
            if (dVal) dropdowns[dKey].push(dVal);
          }
        }
      }
    }

    // Calculate nextId if needed
    let nextId = 'EMP-001';
    if (needsAutoId) {
      nextId = calculateNextId_(sheet);
    }

    logDebug(actor, 'FUNC_END', 'getFormConfiguration', '', '', 
      `Loaded ${fields.length} fields, ${visibleColumns.length} visible, nextId: ${nextId}`);

    return {
      uniqueTabs: Array.from(tabsSet),
      fields: fields,
      dropdowns: dropdowns,
      nextId: nextId,
      visibleColumns: visibleColumns
    };

  } catch (e) {
    logError(actor, 'SYSTEM_ERR', 'getFormConfiguration', '', '', e.message);
    throw e;
  }
}

/**
 * Parse Row 4 Type Rules
 * Format: [Prefix].[Subtype]_[Suffix] or [Type]_[Suffix] or [Type]
 * Prefix: AutoG, AutoP, AutoC
 * Suffix: _T (required), _F (optional)
 */
function parseTypeRules(rawType) {
  let baseType = rawType;
  let isLocked = false;
  let isRequired = false;

  // Check for Auto prefix (makes it locked)
  if (rawType.startsWith('AutoG') || rawType.startsWith('AutoP') || rawType.startsWith('AutoC')) {
    isLocked = true;
    // Extract the part after the dot if exists, or use String as base
    const dotIndex = rawType.indexOf('.');
    if (dotIndex > -1) {
      // e.g., AutoG.EMP_T -> base is the auto type handler
      baseType = 'Auto';
    } else {
      baseType = 'String';
    }
  }

  // Check for _T (required) or _F (optional) suffix
  if (rawType.endsWith('_T')) {
    isRequired = true;
    if (!isLocked) {
      baseType = rawType.slice(0, -2); // Remove _T
    }
  } else if (rawType.endsWith('_F')) {
    isRequired = false;
    if (!isLocked) {
      baseType = rawType.slice(0, -2); // Remove _F
    }
  }

  // Clean up base type
  if (baseType === 'Auto') baseType = 'String';

  return { baseType, isLocked, isRequired };
}

/**
 * Calculate next EMP_ID
 */
function calculateNextId_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 6) return 'EMP-001'; // Data starts at row 6 now (5 header rows)

  const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
  let maxNum = 0;

  idColumn.forEach(id => {
    if (id && typeof id === 'string') {
      const match = id.match(/EMP-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  });

  return 'EMP-' + String(maxNum + 1).padStart(3, '0');
}
/**
 * AutoC.GenMaterialId_T
 * Generates Material_ID in the pattern: CAT-SUB-### (e.g., RAW-WNP-001)
 *
 * Strategy:
 * 1) Use formData.Category_Code & formData.Subcategory_Code if provided.
 * 2) Else infer codes from existing PRJ_Materials rows (Category/Subcategory -> codes).
 * 3) Find max sequence for (CAT,SUB), then +1, pad to 3 digits.
 *
 * Expected columns in PRJ_Materials:
 * - Material_ID (col key: Material_ID)
 * - Category, Category_Code
 * - Subcategory, Subcategory_Code
 */
function GenMaterialId_(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheetName = 'PRJ_Materials';
  const sh = ss.getSheetByName(sheetName);
  if (!sh) throw new Error(`Sheet ${sheetName} not found`);

  console.log(`[GenMaterialId_] actor=${actor} START`);

  // Data starts at row 6 (5-row rule)
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow < 6) {
    const cat0 = String(formData.Category_Code || '').trim().toUpperCase();
    const sub0 = String(formData.Subcategory_Code || '').trim().toUpperCase();
    if (!cat0 || !sub0) throw new Error('Category_Code/Subcategory_Code are required for first material.');
    return `${cat0}-${sub0}-001`;
  }

  const keys = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const idx = (k) => keys.indexOf(k);

  const iMatId = idx('Material_ID');
  const iCat = idx('Category');
  const iCatCode = idx('Category_Code');
  const iSub = idx('Subcategory');
  const iSubCode = idx('Subcategory_Code');

  if (iMatId === -1) throw new Error('Material_ID column not found.');
  if (iCat === -1 || iCatCode === -1 || iSub === -1 || iSubCode === -1) {
    throw new Error('Category/Category_Code/Subcategory/Subcategory_Code columns are required.');
  }

  const data = sh.getRange(6, 1, lastRow - 5, lastCol).getValues();

  // Step 1: get codes from form or infer
  let catCode = String(formData.Category_Code || '').trim().toUpperCase();
  let subCode = String(formData.Subcategory_Code || '').trim().toUpperCase();

  const catLabel = String(formData.Category || '').trim();
  const subLabel = String(formData.Subcategory || '').trim();

  console.log(`[GenMaterialId_] input catCode=${catCode} subCode=${subCode} catLabel=${catLabel} subLabel=${subLabel}`);

  // Step 2: infer missing codes from existing rows
  if (!catCode && catLabel) {
    for (const row of data) {
      const rCat = String(row[iCat] || '').trim();
      const rCatCode = String(row[iCatCode] || '').trim().toUpperCase();
      if (rCat && rCat === catLabel && rCatCode) {
        catCode = rCatCode;
        break;
      }
    }
  }

  if (!subCode && subLabel) {
    for (const row of data) {
      const rSub = String(row[iSub] || '').trim();
      const rSubCode = String(row[iSubCode] || '').trim().toUpperCase();
      if (rSub && rSub === subLabel && rSubCode) {
        subCode = rSubCode;
        break;
      }
    }
  }

  if (!catCode || !subCode) {
    throw new Error('Cannot generate Material_ID: missing Category_Code/Subcategory_Code (provide them, or ensure mappings exist in PRJ_Materials).');
  }

  // Step 3: find next sequence for CAT-SUB
  let maxSeq = 0;
  const re = new RegExp(`^${catCode}-${subCode}-(\\d{3})$`, 'i');

  for (const row of data) {
    const id = String(row[iMatId] || '').trim();
    const m = id.match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxSeq) maxSeq = n;
    }
  }

  const next = maxSeq + 1;
  const newId = `${catCode}-${subCode}-${String(next).padStart(3, '0')}`;

  console.log(`[GenMaterialId_] result=${newId} END`);
  return newId;
}

/* =========================================================================
   3.0 DATA WRITING WITH ATTACHMENTS
   ========================================================================= */

function processSmartSave(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();
  const startTime = new Date();

  try {
    lock.waitLock(15000);
    logInfo(actor, 'FUNC_START', 'processSmartSave', '', '', 'Processing save with attachments');
    
    // ✅ DBUG_System: Track request start
    logSystemDebug_({
      debugId: `SESSION-${Date.now()}`,
      actorUsername: actor,
      buttonClicked: 'إضافة موظف (Save)',
      clickTS: startTime,
      frontendRequest: 'Create new employee',
      frontendFnTriggered: 'submitEmployeeForm() → processSmartSave',
      frontendExpectedData: 'HRM_Employees (All columns)',
      frontendKey: formData.EMP_Name_AR || 'New Employee',
      frontendToBackend: 'google.script.run.processSmartSave(formData)',
      backendFnTriggered: 'processSmartSave',
      backendDataFound: 'HRM_Employees (Row to be created)',
      processSuccessFailure: 'In Progress...',
      breakPoint: 'None'
    });

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(DATA_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${DATA_TAB_NAME} not found`);

    // Recalculate ID inside lock
    const actualNextId = calculateNextId_(sheet);
    logDebug(actor, 'ID_GEN', 'processSmartSave', actualNextId, '', 'Generated ID inside lock');

    // Handle Attachments - Save to SYS_Documents table
    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_('HRM_Employees', actualNextId, formData._attachments, actor);
      logInfo(actor, 'ATTACHMENTS', 'processSmartSave', actualNextId, '', 
        `Saved ${formData._attachments.length} files to SYS_Documents`);
    }

    // Get headers
    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];

    // Build row
    const newRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key) => {
      if (key === 'EMP_ID') {
        newRow.push(actualNextId);
      } else if (key === 'EMP_Crt_At' || key === 'Created_At') {
        newRow.push(timestamp);
      } else if (key === 'EMP_Crt_By' || key === 'Created_By') {
        newRow.push(actor);
      } else if (key === 'EMP_Upd_At' || key === 'Updated_At') {
        newRow.push(''); // Will be set on update
      } else if (key === 'EMP_Upd_By' || key === 'Updated_By') {
        newRow.push(''); // Will be set on update
      } else {
        newRow.push(formData[key] || '');
      }
    });

    sheet.appendRow(newRow);
    logInfo(actor, 'FUNC_END', 'processSmartSave', actualNextId, '', 'Row appended successfully');

    // ✅ AUDIT LOG: Employee Created
    logAudit_(
      'CREATE',                    // actionType
      'HRM',                       // moduleKey
      'Employees',                 // resourceKey
      'Employee',                  // targetType
      actualNextId,                // targetId
      'SUCCESS',                   // resultStatus
      'INFO',                      // severity
      actor,                       // actor
      `Created employee: ${formData.EMP_Name_AR || formData.EMP_Name_EN || actualNextId}`, // notes
      '',                          // diffJSON (no before state)
      JSON.stringify({attachmentCount: formData._attachments ? formData._attachments.length : 0}) // metaJSON
    );

    // ✅ DBUG_System: Success
    const duration = Date.now() - startTime.getTime();
    logSystemDebug_({
      debugId: `SESSION-${Date.now()}`,
      actorUsername: actor,
      buttonClicked: 'إضافة موظف (Save)',
      backendFnTriggered: 'processSmartSave',
      backendResponseToFrontend: `{success: true, id: '${actualNextId}'}`,
      finalReceivedData: `Employee ${actualNextId} created successfully`,
      processSuccessFailure: 'Full Success',
      breakPoint: 'None',
      totalProcessDuration: `${duration}ms`
    });

    return { success: true, message: 'تمت إضافة الموظف بنجاح', id: actualNextId };

  } catch (e) {
    logError(actor, 'SAVE_ERR', 'processSmartSave', '', '', e.message);
    
    // ✅ DBUG_System: Failure
    const duration = Date.now() - startTime.getTime();
    logSystemDebug_({
      debugId: `SESSION-${Date.now()}`,
      actorUsername: actor,
      buttonClicked: 'إضافة موظف (Save)',
      backendFnTriggered: 'processSmartSave',
      backendResponseToFrontend: `{success: false, error: '${e.message}'}`,
      finalReceivedData: `Error: ${e.message}`,
      processSuccessFailure: 'Backend Failed',
      breakPoint: `processSmartSave: ${e.message}`,
      totalProcessDuration: `${duration}ms`
    });
    
    // ✅ AUDIT LOG: Create Failed
    logAudit_(
      'CREATE',
      'HRM',
      'Employees',
      'Employee',
      '',
      'FAILURE',
      'ERROR',
      actor,
      `Failed to create employee: ${e.message}`,
      '',
      ''
    );
    
    throw e;
  } finally {
    lock.releaseLock();
  }
}

/* =============================================================================
   🏗️ PROJECTS MODULE - CLIENTS SUBMODULE
   ============================================================================= */

const CLIENTS_TAB_NAME = 'PRJ_Clients';

function getClientFormConfiguration() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    logDebug(actor, 'FUNC_START', 'getClientFormConfiguration', '', '', 'Begin 5-row schema fetch');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(CLIENTS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${CLIENTS_TAB_NAME} not found`);

    const lastCol = sheet.getLastColumn();
    if (lastCol < 1) return { uniqueTabs: [], fields: [], dropdowns: {}, nextId: 'CLI-001', visibleColumns: [] };

    // 5-Row Schema
    const schemaRange = sheet.getRange(1, 1, 5, lastCol).getValues();
    const keys = schemaRange[0];
    const labels = schemaRange[1];
    const tabs = schemaRange[2];
    const typeRules = schemaRange[3];
    const visibility = schemaRange[4];

    const fields = [];
    const tabsSet = new Set();
    const dropdownKeysToFetch = new Set();
    const visibleColumns = [];
    let needsAutoId = false;

    for (let c = 0; c < lastCol; c++) {
      const key = keys[c];
      if (!key) continue;

      // Skip system auto-fill columns
      const systemFields = ['Created_At', 'Created_By', 'Updated_At', 'Updated_By'];
      if (systemFields.includes(key)) continue;

      const rawType = String(typeRules[c] || 'String');
      const vis = String(visibility[c] || 'SHOW').toUpperCase();
      const tabName = tabs[c] || 'عام';
      const label = labels[c] || key;

      const parsed = parseTypeRules(rawType);

      if (rawType.startsWith('AutoG.CLI')) {
        needsAutoId = true;
      }

      if (parsed.baseType.startsWith('Dropdown|')) {
        dropdownKeysToFetch.add(parsed.baseType.split('|')[1]);
      }

      if (vis === 'SHOW') {
        visibleColumns.push({ key: key, label: label });
      }

      tabsSet.add(tabName);

      fields.push({
        key: key,
        label: label,
        tab: tabName,
        type: parsed.baseType,
        isLocked: parsed.isLocked,
        isRequired: parsed.isRequired,
        visibility: vis
      });
    }

    const dropdowns = {};
    if (dropdownKeysToFetch.size > 0) {
      const ddSheet = ss.getSheetByName(DROPDOWN_TAB_NAME);
      if (ddSheet) {
        const ddData = ddSheet.getDataRange().getValues();
        for (let r = 1; r < ddData.length; r++) {
          const dKey = ddData[r][0];
          const dVal = ddData[r][2];
          if (dropdownKeysToFetch.has(dKey)) {
            if (!dropdowns[dKey]) dropdowns[dKey] = [];
            if (dVal) dropdowns[dKey].push(dVal);
          }
        }
      }
    }

    let nextId = 'CLI-001';
    if (needsAutoId) {
      nextId = calculateNextClientId_(sheet);
    }

    return {
      uniqueTabs: Array.from(tabsSet),
      fields: fields,
      dropdowns: dropdowns,
      nextId: nextId,
      visibleColumns: visibleColumns
    };

  } catch (e) {
    logError(actor, 'SYSTEM_ERR', 'getClientFormConfiguration', '', '', e.message);
    throw e;
  }
}

function calculateNextClientId_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 6) return 'CLI-001';

  const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
  let maxNum = 0;

  idColumn.forEach(id => {
    if (id && typeof id === 'string') {
      const match = id.match(/CLI-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  });

  return 'CLI-' + String(maxNum + 1).padStart(3, '0');
}

function getClientData() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(CLIENTS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${CLIENTS_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();

    if (lastCol < 1) return { headers: {}, data: [], visibleKeys: [] };

    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, lastCol).getValues()[0];
    const visibility = sheet.getRange(5, 1, 1, lastCol).getValues()[0];

    const headers = {};
    const visibleKeys = [];
    
    keys.forEach((key, idx) => {
      if (key && String(visibility[idx]).toUpperCase() === 'SHOW') {
        headers[key] = labels[idx] || key;
        visibleKeys.push(key);
      }
    });

    const clients = [];
    if (lastRow >= 6) {
      const numDataRows = lastRow - 5;
      const dataRange = sheet.getRange(6, 1, numDataRows, lastCol).getValues();

      dataRange.forEach(row => {
        const cli = {};
        keys.forEach((key, colIdx) => {
          if (key) {
            let val = row[colIdx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            cli[key] = (val !== null && val !== undefined) ? val : '';
          }
        });
        if (cli['CLI_ID']) clients.push(cli);
      });
    }

    return {
      headers: headers,
      data: clients,
      visibleKeys: visibleKeys
    };

  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getClientData', '', '', e.message);
    throw e;
  }
}

function getClientById(cliId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(CLIENTS_TAB_NAME);
    const keys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, sheet.getLastColumn()).getValues()[0];
    const lastRow = sheet.getLastRow();
    
    if (lastRow < 6) return null;
    
    const data = sheet.getRange(6, 1, lastRow - 5, sheet.getLastColumn()).getValues();
    
    for (let r = 0; r < data.length; r++) {
      if (String(data[r][0]) === String(cliId)) {
        const cli = {};
        keys.forEach((key, idx) => {
          if (key) {
            let val = data[r][idx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            cli[key] = val;
            cli[`_label_${key}`] = labels[idx] || key;
          }
        });
        
        logAudit_('VIEW', 'PRJ', 'Clients', 'Client', cliId, 'SUCCESS', 'INFO', actor, `Viewed client: ${cli.CLI_Name_AR || cli.CLI_Name_EN || cliId}`, '', '');
        return cli;
      }
    }
    return null;
  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getClientById', cliId, '', e.message);
    throw e;
  }
}

function processClientSave(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(CLIENTS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${CLIENTS_TAB_NAME} not found`);

    const actualNextId = calculateNextClientId_(sheet);

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_('PRJ_Clients', actualNextId, formData._attachments, actor);
    }

    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const newRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key) => {
      if (key === 'CLI_ID') {
        newRow.push(actualNextId);
      } else if (key === 'Created_At') {
        newRow.push(timestamp);
      } else if (key === 'Created_By') {
        newRow.push(actor);
      } else if (key === 'Updated_At' || key === 'Updated_By') {
        newRow.push('');
      } else {
        newRow.push(formData[key] || '');
      }
    });

    sheet.appendRow(newRow);

    logAudit_('CREATE', 'PRJ', 'Clients', 'Client', actualNextId, 'SUCCESS', 'INFO', actor, `Created client: ${formData.CLI_Name_AR || formData.CLI_Name_EN || actualNextId}`, '', '');

    return { success: true, message: 'تم إضافة العميل بنجاح', id: actualNextId };

  } catch (e) {
    logError(actor, 'SAVE_ERR', 'processClientSave', '', '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function processClientUpdate(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const cliId = formData.CLI_ID;
    if (!cliId) throw new Error('CLI_ID is required');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(CLIENTS_TAB_NAME);
    const lastRow = sheet.getLastRow();
    
    if (lastRow < 6) throw new Error('لا توجد بيانات');

    const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    let targetRowIndex = -1;
    for (let i = 0; i < idColumn.length; i++) {
      if (String(idColumn[i]) === String(cliId)) { targetRowIndex = i; break; }
    }

    if (targetRowIndex === -1) throw new Error('العميل غير موجود');

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_('PRJ_Clients', cliId, formData._attachments, actor);
    }

    const actualRow = targetRowIndex + 6;
    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const systemColumns = ['CLI_ID', 'Created_At', 'Created_By'];
    const existingRow = sheet.getRange(actualRow, 1, 1, sheet.getLastColumn()).getValues()[0];
    const updatedRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key, idx) => {
      if (systemColumns.includes(key)) {
        updatedRow.push(existingRow[idx]);
      } else if (key === 'Updated_At') {
        updatedRow.push(timestamp);
      } else if (key === 'Updated_By') {
        updatedRow.push(actor);
      } else {
        updatedRow.push(formData[key] !== undefined ? formData[key] : existingRow[idx]);
      }
    });

    sheet.getRange(actualRow, 1, 1, updatedRow.length).setValues([updatedRow]);

    logAudit_('UPDATE', 'PRJ', 'Clients', 'Client', cliId, 'SUCCESS', 'INFO', actor, `Updated client: ${formData.CLI_Name_AR || formData.CLI_Name_EN || cliId}`, '', '');

    return { success: true, message: 'تم تحديث بيانات العميل بنجاح', id: cliId };

  } catch (e) {
    logError(actor, 'UPDATE_ERR', 'processClientUpdate', formData.CLI_ID || '', '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function deleteClient(cliId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();
  
  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(CLIENTS_TAB_NAME);
    const lastRow = sheet.getLastRow();
    
    if (lastRow < 6) throw new Error('لا توجد بيانات');
    
    const ids = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    const rowIndex = ids.indexOf(cliId);
    
    if (rowIndex === -1) throw new Error('العميل غير موجود');
    
    sheet.deleteRow(rowIndex + 6);
    
    logAudit_('DELETE', 'PRJ', 'Clients', 'Client', cliId, 'SUCCESS', 'WARNING', actor, `Deleted client: ${cliId}`, '', '');
    
    return { success: true, message: 'تم حذف العميل بنجاح' };
    
  } catch (e) {
    logError(actor, 'DELETE_ERR', 'deleteClient', cliId, '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function getClientAttachments(cliId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const docsSheet = ss.getSheetByName('SYS_Documents');
    if (!docsSheet || docsSheet.getLastRow() < 6) return { success: true, attachments: [] };
    
    const data = docsSheet.getRange(6, 1, docsSheet.getLastRow() - 5, 12).getValues();
    const attachments = [];
    
    data.forEach((row) => {
      const [docId, entityName, entityId, docTypeId, fileType, fileUrl, fileName, fileSizeKb, createdAt, createdBy] = row;
      if (String(entityName).toUpperCase() === 'PRJ_CLIENTS' && String(entityId) === String(cliId)) {
        let createdAtStr = createdAt;
        if (createdAt instanceof Date) {
          createdAtStr = Utilities.formatDate(createdAt, Session.getScriptTimeZone(), 'yyyy-MM-dd');
        }
        attachments.push({
          docId: String(docId),
          fileName: String(fileName),
          fileUrl: String(fileUrl),
          fileType: String(fileType),
          fileSizeKb: Number(fileSizeKb),
          createdAt: String(createdAtStr)
        });
      }
    });
    
    return { success: true, attachments: attachments };
  } catch (e) {
    return { success: true, attachments: [], error: e.message };
  }
}

/* =============================================================================
   🏗️ PROJECTS MODULE - PROJECTS SUBMODULE
   ============================================================================= */

const PROJECTS_TAB_NAME = 'PRJ_Projects';

function getProjectFormConfiguration() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    logDebug(actor, 'FUNC_START', 'getProjectFormConfiguration', '', '', 'Begin 5-row schema fetch');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(PROJECTS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${PROJECTS_TAB_NAME} not found`);

    const lastCol = sheet.getLastColumn();
    if (lastCol < 1) return { uniqueTabs: [], fields: [], dropdowns: {}, nextId: 'PRJ-001', visibleColumns: [] };

    // 5-Row Schema
    const schemaRange = sheet.getRange(1, 1, 5, lastCol).getValues();
    const keys = schemaRange[0];
    const labels = schemaRange[1];
    const tabs = schemaRange[2];
    const typeRules = schemaRange[3];
    const visibility = schemaRange[4];

    const fields = [];
    const tabsSet = new Set();
    const dropdownKeysToFetch = new Set();
    const visibleColumns = [];
    let needsAutoId = false;

    for (let c = 0; c < lastCol; c++) {
      const key = keys[c];
      if (!key) continue;

      // Skip system auto-fill columns
      const systemFields = ['Created_At', 'Created_By', 'Updated_At', 'Updated_By'];
      if (systemFields.includes(key)) continue;

      const rawType = String(typeRules[c] || 'String');
      const vis = String(visibility[c] || 'SHOW').toUpperCase();
      const tabName = tabs[c] || 'عام';
      const label = labels[c] || key;

      const parsed = parseTypeRules(rawType);

      if (rawType.startsWith('AutoG.PRJ')) {
        needsAutoId = true;
      }

      if (parsed.baseType.startsWith('Dropdown|')) {
        dropdownKeysToFetch.add(parsed.baseType.split('|')[1]);
      }

      if (vis === 'SHOW') {
        visibleColumns.push({ key: key, label: label });
      }

      tabsSet.add(tabName);

      fields.push({
        key: key,
        label: label,
        tab: tabName,
        type: parsed.baseType,
        isLocked: parsed.isLocked,
        isRequired: parsed.isRequired,
        visibility: vis
      });
    }

    const dropdowns = {};
    
    // Fetch Standard Dropdowns
    if (dropdownKeysToFetch.size > 0) {
      const ddSheet = ss.getSheetByName(DROPDOWN_TAB_NAME);
      if (ddSheet) {
        const ddData = ddSheet.getDataRange().getValues();
        for (let r = 1; r < ddData.length; r++) {
          const dKey = ddData[r][0];
          const dVal = ddData[r][2];
          if (dropdownKeysToFetch.has(dKey)) {
            if (!dropdowns[dKey]) dropdowns[dKey] = [];
            if (dVal) dropdowns[dKey].push(dVal);
          }
        }
      }
      
      // Fetch Dynamic Clients (Robust Check)
      let needsClients = false;
      dropdownKeysToFetch.forEach(k => {
        if (k.includes('CLIENTS') || k.includes('PRJ_Clients')) needsClients = true;
      });

      if (needsClients) {
         const clientList = fetchClientDropdown_();
         dropdowns['DYNAMIC_CLIENTS'] = clientList;
         dropdowns['DYNAMIC_PRJ_Clients.CLI_Name_AR_F'] = clientList;
         // Also populate any specific requested keys that look like client keys
         dropdownKeysToFetch.forEach(k => {
           if (k.includes('PRJ_Clients')) dropdowns[k] = clientList;
         });
      }
    }

    let nextId = 'PRJ-001';
    if (needsAutoId) {
      nextId = calculateNextProjectId_(sheet);
    }

    return {
      uniqueTabs: Array.from(tabsSet),
      fields: fields,
      dropdowns: dropdowns,
      nextId: nextId,
      visibleColumns: visibleColumns
    };

  } catch (e) {
    logError(actor, 'SYSTEM_ERR', 'getProjectFormConfiguration', '', '', e.message);
    throw e;
  }
}

function fetchClientDropdown_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName('PRJ_Clients');
  if (!sheet || sheet.getLastRow() < 6) return [];
  
  const data = sheet.getRange(6, 1, sheet.getLastRow() - 5, sheet.getLastColumn()).getValues();
  const keys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const idIdx = keys.indexOf('CLI_ID');
  const nameArIdx = keys.indexOf('CLI_Name_AR');
  const nameEnIdx = keys.indexOf('CLI_Name_EN');
  
  if (idIdx === -1) return [];

  return data.map(row => {
    const id = row[idIdx];
    const name = row[nameArIdx] || row[nameEnIdx] || id;
    return `${id} | ${name}`;
  }).filter(val => val && !val.startsWith('|'));
}

function calculateNextProjectId_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 6) return 'PRJ-001';

  const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
  let maxNum = 0;

  idColumn.forEach(id => {
    if (id && typeof id === 'string') {
      const match = id.match(/PRJ-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  });

  return 'PRJ-' + String(maxNum + 1).padStart(3, '0');
}

function getProjectData() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(PROJECTS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${PROJECTS_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();

    if (lastCol < 1) return { headers: {}, data: [], visibleKeys: [] };

    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, lastCol).getValues()[0];
    const visibility = sheet.getRange(5, 1, 1, lastCol).getValues()[0];

    const headers = {};
    const visibleKeys = [];
    
    keys.forEach((key, idx) => {
      if (key && String(visibility[idx]).toUpperCase() === 'SHOW') {
        headers[key] = labels[idx] || key;
        visibleKeys.push(key);
      }
    });

    const projects = [];
    if (lastRow >= 6) {
      const numDataRows = lastRow - 5;
      const dataRange = sheet.getRange(6, 1, numDataRows, lastCol).getValues();

      // --- PRE-FETCH CLIENTS FOR LOOKUP ---
      const clientSheet = ss.getSheetByName('PRJ_Clients');
      const clientMap = {};
      if (clientSheet && clientSheet.getLastRow() >= 6) {
         const cData = clientSheet.getDataRange().getValues(); // Get all to be safe
         // Find indices
         const cHeaders = cData[0]; // Row 1
         const idxId = cHeaders.indexOf('CLI_ID');
         const idxNameAr = cHeaders.indexOf('CLI_Name_AR');
         
         if (idxId !== -1 && idxNameAr !== -1) {
           for (let r = 5; r < cData.length; r++) { // Start from Row 6 (index 5)
              const cRow = cData[r];
              const cId = String(cRow[idxId]);
              const cName = String(cRow[idxNameAr]);
              if (cId) clientMap[cId] = cName;
           }
         }
      }
      // ------------------------------------

      dataRange.forEach(row => {
        const prj = {};
        keys.forEach((key, colIdx) => {
          if (key) {
            let val = row[colIdx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            prj[key] = (val !== null && val !== undefined) ? val : '';
          }
        });
        if (prj['PRJ_ID']) {
           // Inject Client Name AR into the project object for Frontend to use
           if (prj['CLI_ID'] && clientMap[prj['CLI_ID']]) {
              prj['CLI_Name_AR'] = clientMap[prj['CLI_ID']];
           }
           projects.push(prj);
        }
      });
    }

    return {
      headers: headers,
      data: projects,
      visibleKeys: visibleKeys
    };

  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getProjectData', '', '', e.message);
    throw e;
  }
}

function getProjectById(prjId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(PROJECTS_TAB_NAME);
    const keys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, sheet.getLastColumn()).getValues()[0];
    const lastRow = sheet.getLastRow();
    
    if (lastRow < 6) return null;
    
    const data = sheet.getRange(6, 1, lastRow - 5, sheet.getLastColumn()).getValues();
    
    for (let r = 0; r < data.length; r++) {
      if (String(data[r][0]) === String(prjId)) {
        const prj = {};
        keys.forEach((key, idx) => {
          if (key) {
            let val = data[r][idx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            prj[key] = val;
            prj[`_label_${key}`] = labels[idx] || key;
          }
        });
        
        logAudit_('VIEW', 'PRJ', 'Projects', 'Project', prjId, 'SUCCESS', 'INFO', actor, `Viewed project: ${prj.PRJ_Name_AR || prjId}`, '', '');
        return prj;
      }
    }
    return null;
  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getProjectById', prjId, '', e.message);
    throw e;
  }
}

function processProjectSave(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(PROJECTS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${PROJECTS_TAB_NAME} not found`);

    const actualNextId = calculateNextProjectId_(sheet);

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_(PROJECTS_TAB_NAME, actualNextId, formData._attachments, actor);
    }

    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const newRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key) => {
      if (key === 'PRJ_ID') {
        newRow.push(actualNextId);
      } else if (key === 'Created_At') {
        newRow.push(timestamp);
      } else if (key === 'Created_By') {
        newRow.push(actor);
      } else if (key === 'Updated_At' || key === 'Updated_By') {
        newRow.push('');
      } else {
        newRow.push(formData[key] || '');
      }
    });

    sheet.appendRow(newRow);

    logAudit_('CREATE', 'PRJ', 'Projects', 'Project', actualNextId, 'SUCCESS', 'INFO', actor, `Created project: ${formData.PRJ_Name_AR || actualNextId}`, '', '');

    const invSync = fin_createOrUpdateInvoiceFromProject_(actualNextId, actor, 'CREATE_ONLY');

    return { success: true, message: 'تم إضافة المشروع بنجاح', id: actualNextId, invoiceId: invSync ? invSync.invId : '' };

  } catch (e) {
    logError(actor, 'SAVE_ERR', 'processProjectSave', '', '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function processProjectUpdate(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const prjId = formData.PRJ_ID;
    if (!prjId) throw new Error('PRJ_ID is required');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(PROJECTS_TAB_NAME);
    const lastRow = sheet.getLastRow();
    
    if (lastRow < 6) throw new Error('لا توجد بيانات');

    const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    let targetRowIndex = -1;
    for (let i = 0; i < idColumn.length; i++) {
      if (String(idColumn[i]) === String(prjId)) { targetRowIndex = i; break; }
    }

    if (targetRowIndex === -1) throw new Error('المشروع غير موجود');

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_(PROJECTS_TAB_NAME, prjId, formData._attachments, actor);
    }

    const actualRow = targetRowIndex + 6;
    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const systemColumns = ['PRJ_ID', 'Created_At', 'Created_By'];
    const existingRow = sheet.getRange(actualRow, 1, 1, sheet.getLastColumn()).getValues()[0];
    const updatedRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key, idx) => {
      if (systemColumns.includes(key)) {
        updatedRow.push(existingRow[idx]);
      } else if (key === 'Updated_At') {
        updatedRow.push(timestamp);
      } else if (key === 'Updated_By') {
        updatedRow.push(actor);
      } else {
        updatedRow.push(formData[key] !== undefined ? formData[key] : existingRow[idx]);
      }
    });

    sheet.getRange(actualRow, 1, 1, updatedRow.length).setValues([updatedRow]);

    logAudit_('UPDATE', 'PRJ', 'Projects', 'Project', prjId, 'SUCCESS', 'INFO', actor, `Updated project: ${formData.PRJ_Name_AR || prjId}`, '', '');

    const invSync = fin_createOrUpdateInvoiceFromProject_(prjId, actor, 'SYNC');

    return { success: true, message: 'تم تحديث بيانات المشروع بنجاح', id: prjId, invoiceId: invSync ? invSync.invId : '' };

  } catch (e) {
    logError(actor, 'UPDATE_ERR', 'processProjectUpdate', formData.PRJ_ID || '', '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function deleteProject(prjId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();
  
  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(PROJECTS_TAB_NAME);
    const lastRow = sheet.getLastRow();
    
    if (lastRow < 6) throw new Error('لا توجد بيانات');
    
    const ids = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    const rowIndex = ids.indexOf(prjId);
    
    if (rowIndex === -1) throw new Error('المشروع غير موجود');
    
    sheet.deleteRow(rowIndex + 6);
    
    logAudit_('DELETE', 'PRJ', 'Projects', 'Project', prjId, 'SUCCESS', 'WARNING', actor, `Deleted project: ${prjId}`, '', '');
    
    return { success: true, message: 'تم حذف المشروع بنجاح' };
    
  } catch (e) {
    logError(actor, 'DELETE_ERR', 'deleteProject', prjId, '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function getProjectAttachments(prjId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const docsSheet = ss.getSheetByName('SYS_Documents');
    if (!docsSheet || docsSheet.getLastRow() < 6) return { success: true, attachments: [] };
    
    const data = docsSheet.getRange(6, 1, docsSheet.getLastRow() - 5, 12).getValues();
    const attachments = [];
    
    data.forEach((row) => {
      const [docId, entityName, entityId, docTypeId, fileType, fileUrl, fileName, fileSizeKb, createdAt, createdBy] = row;
      if (String(entityName).toUpperCase() === PROJECTS_TAB_NAME.toUpperCase() && String(entityId) === String(prjId)) {
        let createdAtStr = createdAt;
        if (createdAt instanceof Date) {
          createdAtStr = Utilities.formatDate(createdAt, Session.getScriptTimeZone(), 'yyyy-MM-dd');
        }
        attachments.push({
          docId: String(docId),
          fileName: String(fileName),
          fileUrl: String(fileUrl),
          fileType: String(fileType),
          fileSizeKb: Number(fileSizeKb),
          createdAt: String(createdAtStr)
        });
      }
    });
    
    return { success: true, attachments: attachments };
  } catch (e) {
    return { success: true, attachments: [], error: e.message };
  }
}

/* =============================================================================
   PRJ MODULE - MATERIALS SUBMODULE
   ============================================================================= */
// START PRJ_MATERIALS MODULE
const MATERIALS_TAB_NAME = 'PRJ_Materials';

function getMaterialFormConfiguration() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    logDebug(actor, 'FUNC_START', 'getMaterialFormConfiguration', '', '', 'Begin 5-row schema fetch (materials)');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(MATERIALS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${MATERIALS_TAB_NAME} not found`);

    const lastCol = sheet.getLastColumn();
    if (lastCol < 1) {
      return { uniqueTabs: [], fields: [], dropdowns: {}, dropdownCodeMap: {}, nextId: '', visibleColumns: [] };
    }

    const schemaRange = sheet.getRange(1, 1, 5, lastCol).getValues();
    const keys = schemaRange[0];
    const labels = schemaRange[1];
    const tabs = schemaRange[2];
    const typeRules = schemaRange[3];
    const visibility = schemaRange[4];

    const fields = [];
    const tabsSet = new Set();
    const dropdownKeysToFetch = new Set();
    const visibleColumns = [];

    for (let c = 0; c < lastCol; c++) {
      const key = keys[c];
      if (!key) continue;

      const systemFields = ['Created_At', 'Created_By', 'Updated_At', 'Updated_By'];
      if (systemFields.includes(key)) continue;

      const rawType = String(typeRules[c] || 'String');
      const vis = String(visibility[c] || 'SHOW').toUpperCase();
      const tabName = tabs[c] || 'عام';
      const label = labels[c] || key;

      const parsed = parseTypeRules(rawType);

      if (parsed.baseType.startsWith('Dropdown|')) {
        dropdownKeysToFetch.add(parsed.baseType.split('|')[1]);
      }

      if (vis === 'SHOW') {
        visibleColumns.push({ key: key, label: label });
      }

      tabsSet.add(tabName);

      fields.push({
        key: key,
        label: label,
        tab: tabName,
        type: parsed.baseType,
        isLocked: parsed.isLocked,
        isRequired: parsed.isRequired,
        visibility: vis
      });
    }

    const dropdowns = {};
    const dropdownCodeMap = {};
    if (dropdownKeysToFetch.size > 0) {
      const ddSheet = ss.getSheetByName(DROPDOWN_TAB_NAME);
      if (ddSheet) {
        const ddData = ddSheet.getDataRange().getValues();
        for (let r = 1; r < ddData.length; r++) {
          const dKey = ddData[r][0];
          const dLabel = ddData[r][2];
          const dCode = ddData[r][3];
          if (dropdownKeysToFetch.has(dKey)) {
            if (!dropdowns[dKey]) dropdowns[dKey] = [];
            if (!dropdownCodeMap[dKey]) dropdownCodeMap[dKey] = {};
            if (dLabel) {
              dropdowns[dKey].push(dLabel);
              if (dCode) dropdownCodeMap[dKey][dLabel] = dCode;
            }
          }
        }
      }
    }

    return {
      uniqueTabs: Array.from(tabsSet),
      fields: fields,
      dropdowns: dropdowns,
      dropdownCodeMap: dropdownCodeMap,
      nextId: '',
      visibleColumns: visibleColumns
    };

  } catch (e) {
    logError(actor, 'SYSTEM_ERR', 'getMaterialFormConfiguration', '', '', e.message);
    throw e;
  }
}

function getMaterialData() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(MATERIALS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${MATERIALS_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();

    if (lastCol < 1) return { headers: {}, data: [], visibleKeys: [] };

    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, lastCol).getValues()[0];
    const visibility = sheet.getRange(5, 1, 1, lastCol).getValues()[0];

    const headers = {};
    const visibleKeys = [];

    keys.forEach((key, idx) => {
      if (key && String(visibility[idx]).toUpperCase() === 'SHOW') {
        headers[key] = labels[idx] || key;
        visibleKeys.push(key);
      }
    });

    const materials = [];
    if (lastRow >= 6) {
      const numDataRows = lastRow - 5;
      const dataRange = sheet.getRange(6, 1, numDataRows, lastCol).getValues();

      dataRange.forEach(row => {
        const mat = {};
        keys.forEach((key, colIdx) => {
          if (key) {
            let val = row[colIdx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            mat[key] = (val !== null && val !== undefined) ? val : '';
          }
        });
        if (mat['Material_ID']) materials.push(mat);
      });
    }

    return {
      headers: headers,
      data: materials,
      visibleKeys: visibleKeys
    };

  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getMaterialData', '', '', e.message);
    throw e;
  }
}

function getMaterialById(materialId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(MATERIALS_TAB_NAME);
    const keys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, sheet.getLastColumn()).getValues()[0];
    const lastRow = sheet.getLastRow();

    if (lastRow < 6) return null;

    const data = sheet.getRange(6, 1, lastRow - 5, sheet.getLastColumn()).getValues();

    for (let r = 0; r < data.length; r++) {
      if (String(data[r][0]) === String(materialId)) {
        const mat = {};
        keys.forEach((key, idx) => {
          if (key) {
            let val = data[r][idx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            mat[key] = val;
            mat[`_label_${key}`] = labels[idx] || key;
          }
        });

        logAudit_('VIEW', 'PRJ', 'Materials', 'Material', materialId, 'SUCCESS', 'INFO', actor, `Viewed material: ${mat.Name_AR || materialId}`, '', '');
        return mat;
      }
    }
    return null;
  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getMaterialById', materialId, '', e.message);
    throw e;
  }
}

function processMaterialSave(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(MATERIALS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${MATERIALS_TAB_NAME} not found`);

    const actualNextId = GenMaterialId_(formData);

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_(MATERIALS_TAB_NAME, actualNextId, formData._attachments, actor);
    }

    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const newRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key) => {
      if (key === 'Material_ID') {
        newRow.push(actualNextId);
      } else if (key === 'Created_At') {
        newRow.push(timestamp);
      } else if (key === 'Created_By') {
        newRow.push(actor);
      } else if (key === 'Updated_At' || key === 'Updated_By') {
        newRow.push('');
      } else if (key === 'Active' && formData[key] === undefined) {
        newRow.push(true);
      } else {
        newRow.push(formData[key] !== undefined ? formData[key] : '');
      }
    });

    sheet.appendRow(newRow);

    logAudit_('CREATE', 'PRJ', 'Materials', 'Material', actualNextId, 'SUCCESS', 'INFO', actor, `Created material: ${formData.Name_AR || formData.Name_EN || actualNextId}`, '', JSON.stringify({attachmentCount: formData._attachments ? formData._attachments.length : 0}));

    return { success: true, message: 'Material created successfully', id: actualNextId };

  } catch (e) {
    logError(actor, 'SAVE_ERR', 'processMaterialSave', '', '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function processMaterialUpdate(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const matId = formData.Material_ID;
    if (!matId) throw new Error('Material_ID is required');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(MATERIALS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${MATERIALS_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    if (lastRow < 6) throw new Error('No data rows found for update');

    const keys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    let targetRowIndex = -1;
    for (let i = 0; i < idColumn.length; i++) {
      if (String(idColumn[i]) === String(matId)) { targetRowIndex = i; break; }
    }

    if (targetRowIndex === -1) throw new Error('Material not found');

    const actualRow = targetRowIndex + 6;
    const existingRow = sheet.getRange(actualRow, 1, 1, sheet.getLastColumn()).getValues()[0];

    const idx = (k) => keys.indexOf(k);
    const iCat = idx('Category');
    const iCatCode = idx('Category_Code');
    const iSub = idx('Subcategory');
    const iSubCode = idx('Subcategory_Code');

    const newCategory = formData.Category !== undefined ? formData.Category : existingRow[iCat];
    const newCategoryCode = formData.Category_Code !== undefined ? formData.Category_Code : existingRow[iCatCode];
    const newSub = formData.Subcategory !== undefined ? formData.Subcategory : existingRow[iSub];
    const newSubCode = formData.Subcategory_Code !== undefined ? formData.Subcategory_Code : existingRow[iSubCode];

    const catChanged = String(newCategory || '').trim() !== String(existingRow[iCat] || '').trim();
    const subChanged = String(newSub || '').trim() !== String(existingRow[iSub] || '').trim();
    const catCodeChanged = String(newCategoryCode || '').trim().toUpperCase() !== String(existingRow[iCatCode] || '').trim().toUpperCase();
    const subCodeChanged = String(newSubCode || '').trim().toUpperCase() !== String(existingRow[iSubCode] || '').trim().toUpperCase();

    let finalId = matId;
    if (catChanged || subChanged || catCodeChanged || subCodeChanged) {
      const regenInput = Object.assign({}, formData, {
        Category: newCategory,
        Category_Code: newCategoryCode,
        Subcategory: newSub,
        Subcategory_Code: newSubCode
      });
      finalId = GenMaterialId_(regenInput);
    }

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_(MATERIALS_TAB_NAME, finalId, formData._attachments, actor);
    }

    const updatedRow = [];
    const timestamp = new Date();
    const systemColumns = ['Material_ID', 'Created_At', 'Created_By'];

    keys.forEach((key, idx2) => {
      if (key === 'Material_ID') {
        updatedRow.push(finalId);
      } else if (systemColumns.includes(key)) {
        updatedRow.push(existingRow[idx2]);
      } else if (key === 'Updated_At') {
        updatedRow.push(timestamp);
      } else if (key === 'Updated_By') {
        updatedRow.push(actor);
      } else {
        updatedRow.push(formData[key] !== undefined ? formData[key] : existingRow[idx2]);
      }
    });

    sheet.getRange(actualRow, 1, 1, updatedRow.length).setValues([updatedRow]);

    if (finalId !== matId) {
      rebindDocuments_(MATERIALS_TAB_NAME, matId, finalId, actor);
    }

    logAudit_('UPDATE', 'PRJ', 'Materials', 'Material', finalId, 'SUCCESS', 'INFO', actor, `Updated material: ${formData.Name_AR || finalId}`, '', JSON.stringify({idChanged: finalId !== matId}));

    return { success: true, message: 'Material updated successfully', id: finalId };

  } catch (e) {
    logError(actor, 'UPDATE_ERR', 'processMaterialUpdate', formData.Material_ID || '', '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function deleteMaterial(materialId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(MATERIALS_TAB_NAME);
    const lastRow = sheet.getLastRow();

    if (lastRow < 6) throw new Error('No material rows found');

    const ids = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    const rowIndex = ids.indexOf(materialId);

    if (rowIndex === -1) throw new Error('Material not found');

    sheet.deleteRow(rowIndex + 6);

    logAudit_('DELETE', 'PRJ', 'Materials', 'Material', materialId, 'SUCCESS', 'WARNING', actor, `Deleted material: ${materialId}`, '', '');

    return { success: true, message: 'Material deleted successfully' };

  } catch (e) {
    logError(actor, 'DELETE_ERR', 'deleteMaterial', materialId, '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function getMaterialAttachments(materialId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const docsSheet = ss.getSheetByName('SYS_Documents');
    if (!docsSheet || docsSheet.getLastRow() < 6) return { success: true, attachments: [] };

    const data = docsSheet.getRange(6, 1, docsSheet.getLastRow() - 5, 12).getValues();
    const attachments = [];

    data.forEach((row) => {
      const [docId, entityName, entityId, docTypeId, fileType, fileUrl, fileName, fileSizeKb, createdAt, createdBy] = row;
      if (String(entityName).toUpperCase() === MATERIALS_TAB_NAME.toUpperCase() && String(entityId) === String(materialId)) {
        let createdAtStr = createdAt;
        if (createdAt instanceof Date) {
          createdAtStr = Utilities.formatDate(createdAt, Session.getScriptTimeZone(), 'yyyy-MM-dd');
        }
        attachments.push({
          docId: String(docId),
          fileName: String(fileName),
          fileUrl: String(fileUrl),
          fileType: String(fileType),
          fileSizeKb: Number(fileSizeKb),
          createdAt: String(createdAtStr)
        });
      }
    });

    return { success: true, attachments: attachments };
  } catch (e) {
    return { success: true, attachments: [], error: e.message };
  }
}

function rebindDocuments_(entityName, oldId, newId, actor) {
  if (!oldId || !newId || oldId === newId) return;
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const docsSheet = ss.getSheetByName('SYS_Documents');
    if (!docsSheet || docsSheet.getLastRow() < 6) return;

    const lastRow = docsSheet.getLastRow();
    const data = docsSheet.getRange(6, 1, lastRow - 5, 3).getValues();
    const updates = [];
    for (let r = 0; r < data.length; r++) {
      const [docId, entityNameCell, entityId] = data[r];
      if (String(entityNameCell).toUpperCase() === String(entityName).toUpperCase() && String(entityId) === String(oldId)) {
        updates.push({ row: r + 6, docId: docId });
      }
    }

    updates.forEach(u => {
      docsSheet.getRange(u.row, 3).setValue(newId);
      logAudit_('UPDATE', 'SYS', 'Documents', 'Document', u.docId, 'SUCCESS', 'INFO', actor, `Rebound document to ${entityName}/${newId}`, '', '');
    });
  } catch (e) {
    logError(actor || 'SYS', 'DOC_REBIND_ERR', 'rebindDocuments', oldId, '', e.message);
  }
}
// END PRJ_MATERIALS MODULE

/* =============================================================================
   FIN MODULE - DIRECT EXPENSES (SHOPPING CART)
   ============================================================================= */
// START FIN_DIRECTEXPENSES MODULE
const DIRECT_EXPENSES_TAB_NAME = 'FIN_DirectExpenses';
const DIRECT_EXPENSE_LINES_TAB_NAME = 'FIN_DirectExpenseLines';
const DEFAULT_VAT_RATE = 0.14;
const VAT_MODE_INCLUSIVE = '\u0634\u0627\u0645\u0644 \u0627\u0644\u0636\u0631\u064A\u0628\u0629';
const VAT_MODE_EXCLUSIVE = '\u063A\u064A\u0631 \u0634\u0627\u0645\u0644 \u0627\u0644\u0636\u0631\u064A\u0628\u0629';

function getDirectExpenseConfig() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(DIRECT_EXPENSES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${DIRECT_EXPENSES_TAB_NAME} not found`);

    const lastCol = sheet.getLastColumn();
    if (lastCol < 1) {
      return { uniqueTabs: [], fields: [], dropdowns: {}, lineDropdowns: {}, nextId: 'DEXP-001', visibleColumns: [] };
    }

    const schemaRange = sheet.getRange(1, 1, 5, lastCol).getValues();
    const keys = schemaRange[0];
    const labels = schemaRange[1];
    const tabs = schemaRange[2];
    const typeRules = schemaRange[3];
    const visibility = schemaRange[4];

    const fields = [];
    const tabsSet = new Set();
    const dropdownKeysToFetch = new Set();
    const visibleColumns = [];

    for (let c = 0; c < lastCol; c++) {
      const key = keys[c];
      if (!key) continue;

      const systemFields = ['Created_At', 'Created_By', 'Updated_At', 'Updated_By'];
      if (systemFields.includes(key)) continue;

      const rawType = String(typeRules[c] || 'String');
      const vis = String(visibility[c] || 'SHOW').toUpperCase();
      const tabName = tabs[c] || 'O1OU.';
      const label = labels[c] || key;

      const parsed = parseTypeRules(rawType);

      if (parsed.baseType.startsWith('Dropdown|')) {
        dropdownKeysToFetch.add(parsed.baseType.split('|')[1]);
      }

      if (vis === 'SHOW') {
        visibleColumns.push({ key: key, label: label });
      }

      tabsSet.add(tabName);

      fields.push({
        key: key,
        label: label,
        tab: tabName,
        type: parsed.baseType,
        isLocked: parsed.isLocked,
        isRequired: parsed.isRequired,
        visibility: vis
      });
    }

    const dropdowns = {};
    const lineDropdowns = { MAT_UNIT: [], VAT_RATE: [], MAT_CATEGORY: [], MAT_SUBCATEGORY: [] };
    const ddSheet = ss.getSheetByName(DROPDOWN_TAB_NAME);

    if (ddSheet) {
      const ddData = ddSheet.getDataRange().getValues();
      for (let r = 1; r < ddData.length; r++) {
        const dKey = ddData[r][0];
        const dVal = ddData[r][2];
        if (dropdownKeysToFetch.has(dKey)) {
          if (!dropdowns[dKey]) dropdowns[dKey] = [];
          if (dVal) dropdowns[dKey].push(dVal);
        }
        if (dKey === 'MAT_UNIT' && dVal) lineDropdowns.MAT_UNIT.push(dVal);
        if (dKey === 'VAT_RATE' && dVal) lineDropdowns.VAT_RATE.push(dVal);
        if (dKey === 'MAT_CATEGORY' && dVal) lineDropdowns.MAT_CATEGORY.push(dVal);
        if (dKey === 'MAT_SUBCATEGORY' && dVal) lineDropdowns.MAT_SUBCATEGORY.push(dVal);
      }
    }

    const nextId = calculateNextDirectExpenseId_(sheet);

    return {
      uniqueTabs: Array.from(tabsSet),
      fields: fields,
      dropdowns: dropdowns,
      lineDropdowns: lineDropdowns,
      nextId: nextId,
      visibleColumns: visibleColumns
    };

  } catch (e) {
    logError(actor, 'SYSTEM_ERR', 'getDirectExpenseConfig', '', '', e.message);
    throw e;
  }
}

function getDirectExpenses() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(DIRECT_EXPENSES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${DIRECT_EXPENSES_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();

    if (lastCol < 1) return { headers: {}, data: [], visibleKeys: [] };

    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, lastCol).getValues()[0];
    const visibility = sheet.getRange(5, 1, 1, lastCol).getValues()[0];

    const headers = {};
    const visibleKeys = [];

    keys.forEach((key, idx) => {
      if (key && String(visibility[idx]).toUpperCase() === 'SHOW') {
        headers[key] = labels[idx] || key;
        visibleKeys.push(key);
      }
    });

    const expenses = [];
    if (lastRow >= 6) {
      const dataRange = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
      dataRange.forEach(row => {
        const exp = {};
        keys.forEach((key, idx) => {
          if (key) {
            let val = row[idx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            exp[key] = (val !== null && val !== undefined) ? val : '';
          }
        });
        if (exp['Expense_ID']) expenses.push(exp);
      });
    }

    return {
      headers: headers,
      data: expenses,
      visibleKeys: visibleKeys
    };

  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getDirectExpenses', '', '', e.message);
    throw e;
  }
}

function getDirectExpenseDetails(expenseId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const headerSheet = ss.getSheetByName(DIRECT_EXPENSES_TAB_NAME);
    const linesSheet = ss.getSheetByName(DIRECT_EXPENSE_LINES_TAB_NAME);
    if (!headerSheet || !linesSheet) throw new Error('Direct expense sheets not found');

    const keys = headerSheet.getRange(1, 1, 1, headerSheet.getLastColumn()).getValues()[0];
    const labels = headerSheet.getRange(2, 1, 1, headerSheet.getLastColumn()).getValues()[0];
    const lastRow = headerSheet.getLastRow();
    let header = null;

    if (lastRow >= 6) {
      const data = headerSheet.getRange(6, 1, lastRow - 5, headerSheet.getLastColumn()).getValues();
      for (let r = 0; r < data.length; r++) {
        if (String(data[r][0]) === String(expenseId)) {
          header = {};
          keys.forEach((key, idx) => {
            if (key) {
              let val = data[r][idx];
              if (val instanceof Date) {
                val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
              }
              header[key] = val;
              header[`_label_${key}`] = labels[idx] || key;
            }
          });
          break;
        }
      }
    }

    if (!header) return null;

    const lineKeys = linesSheet.getRange(1, 1, 1, linesSheet.getLastColumn()).getValues()[0];
    const expenseIdx = lineKeys.indexOf('Expense_ID');
    const lines = [];

    if (expenseIdx === -1) throw new Error('Expense_ID column missing in lines sheet');

    const linesLastRow = linesSheet.getLastRow();
    if (linesLastRow >= 6) {
      const dataLines = linesSheet.getRange(6, 1, linesLastRow - 5, linesSheet.getLastColumn()).getValues();
      dataLines.forEach(row => {
        if (String(row[expenseIdx]) === String(expenseId)) {
          const ln = {};
          lineKeys.forEach((key, idx) => {
            if (key) {
              let val = row[idx];
              if (val instanceof Date) {
                val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
              }
              ln[key] = val;
            }
          });
          lines.push(ln);
        }
      });
    }

    const attachments = getAttachmentsForEntity_(DIRECT_EXPENSES_TAB_NAME, expenseId);

    logAudit_('VIEW', 'FIN', 'DirectExpenses', 'DirectExpense', expenseId, 'SUCCESS', 'INFO', actor, `Viewed direct expense: ${expenseId}`, '', '');
    return { header: header, lines: lines, attachments: attachments };
  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getDirectExpenseDetails', expenseId, '', e.message);
    throw e;
  }
}

function getMaterialsForDirectExpenses(filters) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const f = filters || {};

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(MATERIALS_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${MATERIALS_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < 6 || lastCol < 1) return { materials: [] };

    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const data = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
    const idx = (k) => keys.indexOf(k);

    const iMat = idx('Material_ID');
    const iNameAr = idx('Name_AR');
    const iNameEn = idx('Name_EN');
    const iCat = idx('Category');
    const iCatCode = idx('Category_Code');
    const iSub = idx('Subcategory');
    const iSubCode = idx('Subcategory_Code');
    const iUnit = idx('Default_Unit');
    const iPrice = idx('Default_Price');
    const iVat = idx('VAT_Rate');
    const iActive = idx('Active');

    const searchTerm = String(f.search || '').toLowerCase();
    const categoryFilter = f.category ? String(f.category).trim() : '';
    const subcategoryFilter = f.subcategory ? String(f.subcategory).trim() : '';

    const materials = [];

    data.forEach(row => {
      const activeVal = row[iActive];
      if (activeVal === false || String(activeVal).toLowerCase() === 'false') return;

      const m = {
        Material_ID: row[iMat],
        Name_AR: row[iNameAr],
        Name_EN: row[iNameEn],
        Category: row[iCat],
        Category_Code: row[iCatCode],
        Subcategory: row[iSub],
        Subcategory_Code: row[iSubCode],
        Default_Unit: row[iUnit],
        Default_Price: Number(row[iPrice] || 0),
        VAT_Rate: Number(row[iVat] || DEFAULT_VAT_RATE)
      };

      if (categoryFilter && String(m.Category).trim() !== categoryFilter) return;
      if (subcategoryFilter && String(m.Subcategory).trim() !== subcategoryFilter) return;

      if (searchTerm) {
        const blob = `${m.Material_ID || ''} ${m.Name_AR || ''} ${m.Name_EN || ''} ${m.Category || ''} ${m.Subcategory || ''}`.toLowerCase();
        if (!blob.includes(searchTerm)) return;
      }

      materials.push(m);
    });

    return { materials: materials };
  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getMaterialsForDirectExpenses', '', '', e.message);
    throw e;
  }
}

function processDirectExpenseSave(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const headerSheet = ss.getSheetByName(DIRECT_EXPENSES_TAB_NAME);
    const linesSheet = ss.getSheetByName(DIRECT_EXPENSE_LINES_TAB_NAME);
    if (!headerSheet || !linesSheet) throw new Error('Direct expense sheets not found');

    const isUpdate = !!formData.Expense_ID;
    let expenseId = formData.Expense_ID;

    if (isUpdate) {
      // Ensure exists
      const lastRow = headerSheet.getLastRow();
      if (lastRow < 6) throw new Error('No direct expenses to update');
      const idColumn = headerSheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
      if (!idColumn.includes(expenseId)) throw new Error('Expense_ID not found');
    } else {
      expenseId = calculateNextDirectExpenseId_(headerSheet);
    }

    const prjId = formData.PRJ_ID;
    const projectInfo = validateProjectExists_(prjId);
    const prjName = formData.PRJ_Name_AR || (projectInfo ? projectInfo.name : '');
    const prjSearch = formData.PRJ_Search || `${prjId || ''} | ${prjName || ''}`.trim();

    const expenseDate = formData.Expense_Date ? new Date(formData.Expense_Date) : new Date();
    const paymentType = formData.DEXP_Payment_Type;
    const paymentStatus = formData.DEXP_Payment_Status;
    const vatMode = formData.VAT_Mode || VAT_MODE_EXCLUSIVE;

    if (!paymentType) throw new Error('Payment type is required');
    if (!paymentStatus) throw new Error('Payment status is required');

    const rawLines = Array.isArray(formData.cartLines) ? formData.cartLines : [];
    if (rawLines.length === 0) throw new Error('Cart is empty');

    const normalizedLines = normalizeDirectExpenseLines_(rawLines, vatMode);
    const totals = sumDirectExpenseTotals_(normalizedLines, vatMode);

    // Validate frontend totals if provided
    const tol = 0.01;
    if (formData.SubTotal !== undefined && Math.abs(Number(formData.SubTotal) - totals.subTotal) > tol) {
      throw new Error('SubTotal mismatch');
    }
    if (formData.VAT_Total !== undefined && Math.abs(Number(formData.VAT_Total) - totals.vatTotal) > tol) {
      throw new Error('VAT total mismatch');
    }
    if (formData.GrandTotal !== undefined && Math.abs(Number(formData.GrandTotal) - totals.grandTotal) > tol) {
      throw new Error('Grand total mismatch');
    }

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_(DIRECT_EXPENSES_TAB_NAME, expenseId, formData._attachments, actor);
    }

    const headerKeys = headerSheet.getRange(1, 1, 1, headerSheet.getLastColumn()).getValues()[0];
    const timestamp = new Date();

    if (isUpdate) {
      const idColumn = headerSheet.getRange(6, 1, headerSheet.getLastRow() - 5, 1).getValues().flat();
      const targetRowIndex = idColumn.indexOf(expenseId);
      const actualRow = targetRowIndex + 6;
      const existingRow = headerSheet.getRange(actualRow, 1, 1, headerSheet.getLastColumn()).getValues()[0];
      const updatedRow = [];

      headerKeys.forEach((key, idx) => {
        if (key === 'Expense_ID') {
          updatedRow.push(expenseId);
        } else if (key === 'Created_At' || key === 'Created_By') {
          updatedRow.push(existingRow[idx]);
        } else if (key === 'Updated_At') {
          updatedRow.push(timestamp);
        } else if (key === 'Updated_By') {
          updatedRow.push(actor);
        } else if (key === 'PRJ_Search') {
          updatedRow.push(prjSearch);
        } else if (key === 'PRJ_ID') {
          updatedRow.push(prjId);
        } else if (key === 'PRJ_Name_AR') {
          updatedRow.push(prjName);
        } else if (key === 'Expense_Date') {
          updatedRow.push(expenseDate);
        } else if (key === 'Category_ID') {
          updatedRow.push(formData.Category_ID !== undefined ? formData.Category_ID : existingRow[idx]);
        } else if (key === 'SubCategory_ID') {
          updatedRow.push(formData.SubCategory_ID !== undefined ? formData.SubCategory_ID : existingRow[idx]);
        } else if (key === 'DEXP_Payment_Type') {
          updatedRow.push(paymentType);
        } else if (key === 'DEXP_Payment_Status') {
          updatedRow.push(paymentStatus);
        } else if (key === 'Paid_By_Emp_ID') {
          updatedRow.push(formData.Paid_By_Emp_ID !== undefined ? formData.Paid_By_Emp_ID : existingRow[idx]);
        } else if (key === 'Processed_By_Emp_ID') {
          updatedRow.push(formData.Processed_By_Emp_ID !== undefined ? formData.Processed_By_Emp_ID : existingRow[idx]);
        } else if (key === 'VAT_Mode') {
          updatedRow.push(vatMode);
        } else if (key === 'SubTotal') {
          updatedRow.push(totals.subTotal);
        } else if (key === 'VAT_Total') {
          updatedRow.push(totals.vatTotal);
        } else if (key === 'GrandTotal') {
          updatedRow.push(totals.grandTotal);
        } else if (key === 'Status_ID' || key === 'Linked_TXN_ID') {
          // Preserve these - only updated via posting
          updatedRow.push(existingRow[idx]);
        } else if (key === 'Notes') {
          updatedRow.push(formData.Notes || '');
        } else {
          updatedRow.push(formData[key] !== undefined ? formData[key] : existingRow[idx]);
        }
      });

      headerSheet.getRange(actualRow, 1, 1, updatedRow.length).setValues([updatedRow]);

      // Remove old lines for this expense
      const lineKeys = linesSheet.getRange(1, 1, 1, linesSheet.getLastColumn()).getValues()[0];
      const expenseIdx = lineKeys.indexOf('Expense_ID');
      if (expenseIdx === -1) throw new Error('Expense_ID column missing in lines sheet');
      const expenseCol = expenseIdx + 1; // 1-based
      for (let r = linesSheet.getLastRow(); r >= 6; r--) {
        const val = linesSheet.getRange(r, expenseCol).getValue();
        if (String(val) === String(expenseId)) {
          linesSheet.deleteRow(r);
        }
      }

      // Insert fresh lines
      normalizedLines.forEach(line => {
        const lineId = calculateNextDirectExpenseLineId_(linesSheet);
        const newLineRow = [];
        const lineHeader = linesSheet.getRange(1, 1, 1, linesSheet.getLastColumn()).getValues()[0];

        lineHeader.forEach((key) => {
          if (key === 'Line_ID') {
            newLineRow.push(lineId);
          } else if (key === 'Expense_ID') {
            newLineRow.push(expenseId);
          } else if (key === 'Material_Search') {
            newLineRow.push(line.Material_Search || '');
          } else if (key === 'Material_ID') {
            newLineRow.push(line.Material_ID || '');
          } else if (key === 'Name_AR') {
            newLineRow.push(line.Name_AR || '');
          } else if (key === 'Default_Unit') {
            newLineRow.push(line.Default_Unit || '');
          } else if (key === 'Unit_Price') {
            newLineRow.push(line.Unit_Price);
          } else if (key === 'VAT_Rate') {
            newLineRow.push(line.VAT_Rate);
          } else if (key === 'Qty') {
            newLineRow.push(line.Qty);
          } else if (key === 'Line_SubTotal') {
            newLineRow.push(line.Line_SubTotal);
          } else if (key === 'Line_VAT') {
            newLineRow.push(line.Line_VAT);
          } else if (key === 'Line_Total') {
            newLineRow.push(line.Line_Total);
          } else if (key === 'Created_At') {
            newLineRow.push(timestamp);
          } else if (key === 'Created_By') {
            newLineRow.push(actor);
          } else {
            newLineRow.push('');
          }
        });

        linesSheet.appendRow(newLineRow);
      });

      logAudit_('UPDATE', 'FIN', 'DirectExpenses', 'DirectExpense', expenseId, 'SUCCESS', 'INFO', actor, `Updated direct expense: ${expenseId}`, '', JSON.stringify({ grandTotal: totals.grandTotal, lines: normalizedLines.length }));
      return { success: true, message: 'Direct expense updated successfully', id: expenseId, totals: totals };
    }

    // Create flow
    const newRow = [];
    headerKeys.forEach((key) => {
      if (key === 'Expense_ID') {
        newRow.push(expenseId);
      } else if (key === 'PRJ_Search') {
        newRow.push(prjSearch);
      } else if (key === 'PRJ_ID') {
        newRow.push(prjId);
      } else if (key === 'PRJ_Name_AR') {
        newRow.push(prjName);
      } else if (key === 'Expense_Date') {
        newRow.push(expenseDate);
      } else if (key === 'Category_ID') {
        newRow.push(formData.Category_ID || '');
      } else if (key === 'SubCategory_ID') {
        newRow.push(formData.SubCategory_ID || '');
      } else if (key === 'DEXP_Payment_Type') {
        newRow.push(paymentType);
      } else if (key === 'DEXP_Payment_Status') {
        newRow.push(paymentStatus);
      } else if (key === 'Paid_By_Emp_ID') {
        newRow.push(formData.Paid_By_Emp_ID || '');
      } else if (key === 'Processed_By_Emp_ID') {
        newRow.push(formData.Processed_By_Emp_ID || '');
      } else if (key === 'VAT_Mode') {
        newRow.push(vatMode);
      } else if (key === 'SubTotal') {
        newRow.push(totals.subTotal);
      } else if (key === 'VAT_Total') {
        newRow.push(totals.vatTotal);
      } else if (key === 'GrandTotal') {
        newRow.push(totals.grandTotal);
      } else if (key === 'Status_ID') {
        newRow.push('DRAFT'); // New expenses start as DRAFT
      } else if (key === 'Linked_TXN_ID') {
        newRow.push(''); // Empty until posted
      } else if (key === 'Notes') {
        newRow.push(formData.Notes || '');
      } else if (key === 'Created_At') {
        newRow.push(timestamp);
      } else if (key === 'Created_By') {
        newRow.push(actor);
      } else if (key === 'Updated_At' || key === 'Updated_By') {
        newRow.push('');
      } else {
        newRow.push(formData[key] !== undefined ? formData[key] : '');
      }
    });


    headerSheet.appendRow(newRow);

    // Insert lines
    const lineHeader = linesSheet.getRange(1, 1, 1, linesSheet.getLastColumn()).getValues()[0];
    normalizedLines.forEach(line => {
      const lineId = calculateNextDirectExpenseLineId_(linesSheet);
      const newLineRow = [];

      lineHeader.forEach((key) => {
        if (key === 'Line_ID') {
          newLineRow.push(lineId);
        } else if (key === 'Expense_ID') {
          newLineRow.push(expenseId);
        } else if (key === 'Material_Search') {
          newLineRow.push(line.Material_Search || '');
        } else if (key === 'Material_ID') {
          newLineRow.push(line.Material_ID || '');
        } else if (key === 'Name_AR') {
          newLineRow.push(line.Name_AR || '');
        } else if (key === 'Default_Unit') {
          newLineRow.push(line.Default_Unit || '');
        } else if (key === 'Unit_Price') {
          newLineRow.push(line.Unit_Price);
        } else if (key === 'VAT_Rate') {
          newLineRow.push(line.VAT_Rate);
        } else if (key === 'Qty') {
          newLineRow.push(line.Qty);
        } else if (key === 'Line_SubTotal') {
          newLineRow.push(line.Line_SubTotal);
        } else if (key === 'Line_VAT') {
          newLineRow.push(line.Line_VAT);
        } else if (key === 'Line_Total') {
          newLineRow.push(line.Line_Total);
        } else if (key === 'Created_At') {
          newLineRow.push(timestamp);
        } else if (key === 'Created_By') {
          newLineRow.push(actor);
        } else {
          newLineRow.push('');
        }
      });

      linesSheet.appendRow(newLineRow);
    });

    logAudit_('CREATE', 'FIN', 'DirectExpenses', 'DirectExpense', expenseId, 'SUCCESS', 'INFO', actor, `Created direct expense: ${expenseId}`, '', JSON.stringify({ grandTotal: totals.grandTotal, lines: normalizedLines.length }));
    return { success: true, message: 'Direct expense saved successfully', id: expenseId, totals: totals };
  } catch (e) {
    logError(actor, 'SAVE_ERR', 'processDirectExpenseSave', formData.Expense_ID || '', '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function deleteDirectExpense(expenseId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const headerSheet = ss.getSheetByName(DIRECT_EXPENSES_TAB_NAME);
    const linesSheet = ss.getSheetByName(DIRECT_EXPENSE_LINES_TAB_NAME);
    if (!headerSheet || !linesSheet) throw new Error('Direct expense sheets not found');

    const lastRow = headerSheet.getLastRow();
    if (lastRow < 6) throw new Error('No expenses found');

    const ids = headerSheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    const rowIndex = ids.indexOf(expenseId);
    if (rowIndex === -1) throw new Error('Expense not found');

    headerSheet.deleteRow(rowIndex + 6);

    const lineKeys = linesSheet.getRange(1, 1, 1, linesSheet.getLastColumn()).getValues()[0];
    const expenseIdx = lineKeys.indexOf('Expense_ID');
    if (expenseIdx === -1) throw new Error('Expense_ID column missing in lines sheet');
    const expenseCol = expenseIdx + 1;
    for (let r = linesSheet.getLastRow(); r >= 6; r--) {
      const val = linesSheet.getRange(r, expenseCol).getValue();
      if (String(val) === String(expenseId)) {
        linesSheet.deleteRow(r);
      }
    }

    logAudit_('DELETE', 'FIN', 'DirectExpenses', 'DirectExpense', expenseId, 'SUCCESS', 'WARNING', actor, `Deleted direct expense: ${expenseId}`, '', '');
    return { success: true, message: 'Direct expense deleted successfully' };
  } catch (e) {
    logError(actor, 'DELETE_ERR', 'deleteDirectExpense', expenseId, '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function calculateNextDirectExpenseId_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 6) return 'DEXP-001';

  const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
  let maxNum = 0;

  idColumn.forEach(id => {
    if (id && typeof id === 'string') {
      const match = id.match(/DEXP-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  });

  return 'DEXP-' + String(maxNum + 1).padStart(3, '0');
}

function calculateNextDirectExpenseLineId_(linesSheet) {
  const lastRow = linesSheet.getLastRow();
  if (lastRow < 6) return 'DEXL-001';

  const idColumn = linesSheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
  let maxNum = 0;

  idColumn.forEach(id => {
    if (id && typeof id === 'string') {
      const match = id.match(/DEXL-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  });

  return 'DEXL-' + String(maxNum + 1).padStart(3, '0');
}

function normalizeDirectExpenseLines_(rawLines, vatMode) {
  const mode = vatMode || VAT_MODE_EXCLUSIVE;
  const normalized = [];

  rawLines.forEach((ln, idx) => {
    const qty = Number(ln.Qty !== undefined ? ln.Qty : ln.qty || 0);
    const unitPrice = Number(ln.Unit_Price !== undefined ? ln.Unit_Price : ln.unitPrice || ln.price || 0);
    const vatRate = ln.VAT_Rate !== undefined ? Number(ln.VAT_Rate) : DEFAULT_VAT_RATE;
    const name = ln.Name_AR || ln.Description_AR || ln.desc || '';
    const unit = ln.Default_Unit || ln.Unit || '';
    const isManual = ln.isManual === true || ln.manual === true;
    const materialId = isManual ? '' : (ln.Material_ID || '');
    const materialSearch = isManual ? (ln.Material_Search || name || 'Manual Line') : (ln.Material_Search || `${materialId} | ${name}`);

    if (!name) throw new Error(`Line ${idx + 1}: Description is required`);
    if (!unit) throw new Error(`Line ${idx + 1}: Unit is required`);
    if (!(qty > 0)) throw new Error(`Line ${idx + 1}: Quantity must be greater than zero`);
    if (isNaN(unitPrice)) throw new Error(`Line ${idx + 1}: Unit price is required`);

    const lineSubTotal = qty * unitPrice;
    const lineVAT = lineSubTotal * vatRate;
    const lineTotal = mode === VAT_MODE_INCLUSIVE ? lineSubTotal + lineVAT : lineSubTotal;

    normalized.push({
      isManual: isManual,
      Material_ID: materialId,
      Material_Search: materialSearch,
      Name_AR: name,
      Default_Unit: unit,
      Unit_Price: Number(unitPrice),
      VAT_Rate: Number(vatRate),
      Qty: Number(qty),
      Line_SubTotal: Math.round(lineSubTotal * 100) / 100,
      Line_VAT: Math.round(lineVAT * 100) / 100,
      Line_Total: Math.round(lineTotal * 100) / 100
    });
  });

  return normalized;
}

function sumDirectExpenseTotals_(lines, vatMode) {
  const mode = vatMode || VAT_MODE_EXCLUSIVE;
  const subTotal = lines.reduce((sum, l) => sum + Number(l.Line_SubTotal || 0), 0);
  const vatTotal = lines.reduce((sum, l) => sum + Number(l.Line_VAT || 0), 0);
  const grandTotal = mode === VAT_MODE_INCLUSIVE ? subTotal + vatTotal : subTotal;

  const round = (n) => Math.round(n * 100) / 100;
  return {
    subTotal: round(subTotal),
    vatTotal: round(vatTotal),
    grandTotal: round(grandTotal)
  };
}

function validateProjectExists_(prjId) {
  if (!prjId) throw new Error('PRJ_ID is required');

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName(PROJECTS_TAB_NAME);
  if (!sheet || sheet.getLastRow() < 6) throw new Error('Project not found');

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  const data = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
  const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const idIdx = keys.indexOf('PRJ_ID');
  const nameIdx = keys.indexOf('PRJ_Name_AR');
  const nameEnIdx = keys.indexOf('PRJ_Name_EN');

  for (let i = 0; i < data.length; i++) {
    if (String(data[i][idIdx]) === String(prjId)) {
      return { id: prjId, name: data[i][nameIdx] || data[i][nameEnIdx] || '' };
    }
  }

  throw new Error('Project not found');
}

function getAttachmentsForEntity_(entityName, entityId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const docsSheet = ss.getSheetByName('SYS_Documents');
    if (!docsSheet || docsSheet.getLastRow() < 6) return [];

    const data = docsSheet.getRange(6, 1, docsSheet.getLastRow() - 5, 12).getValues();
    const attachments = [];

    data.forEach((row) => {
      const [docId, entName, entId, docTypeId, fileType, fileUrl, fileName, fileSizeKb, createdAt, createdBy] = row;
      if (String(entName).toUpperCase() === String(entityName).toUpperCase() && String(entId) === String(entityId)) {
        let createdAtStr = createdAt;
        if (createdAt instanceof Date) {
          createdAtStr = Utilities.formatDate(createdAt, Session.getScriptTimeZone(), 'yyyy-MM-dd');
        }
        attachments.push({
          docId: String(docId),
          fileName: String(fileName),
          fileUrl: String(fileUrl),
          fileType: String(fileType),
          fileSizeKb: Number(fileSizeKb),
          createdAt: String(createdAtStr)
        });
      }
    });

    return attachments;
  } catch (e) {
    return [];
  }
}
// END FIN_DIRECTEXPENSES MODULE


const INVOICES_TAB_NAME = 'FIN_Invoices';
const INVOICE_PAYMENTS_TAB_NAME = 'FIN_InvoicePayments';

function fin_normalizeInvoiceId_(value) {
  return String(value || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[‐‑‒–—―]/g, '-')
    .trim()
    .toUpperCase();
}

function fin_extractLookupId_(value) {
  if (!value) return '';
  const str = String(value);
  if (str.includes('|')) return str.split('|')[0].trim();
  return str.trim();
}

function fin_formatDate_(value) {
  if (!value) return '';
  if (value instanceof Date) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(value);
}

function calculateNextInvoiceId_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 6) return 'INV-001';
  const keys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(v => String(v || ''));
  const idIdx = keys.indexOf('INV_ID');
  if (idIdx === -1) return 'INV-001';
  const idColumn = sheet.getRange(6, idIdx + 1, lastRow - 5, 1).getValues().flat();
  let maxNum = 0;
  idColumn.forEach(id => {
    const s = String(id || '');
    const m = s.match(/INV-(\d+)/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  return 'INV-' + String(maxNum + 1).padStart(3, '0');
}

function calculateNextInvoicePaymentId_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 6) return 'PAY-001';
  const keys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(v => String(v || ''));
  const idIdx = keys.indexOf('PAY_ID');
  if (idIdx === -1) return 'PAY-001';
  const idColumn = sheet.getRange(6, idIdx + 1, lastRow - 5, 1).getValues().flat();
  let maxNum = 0;
  idColumn.forEach(id => {
    const s = String(id || '');
    const m = s.match(/PAY-(\d+)/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  return 'PAY-' + String(maxNum + 1).padStart(3, '0');
}

function fin_getProjectInvoiceSnapshot_(prjId) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const prjSheet = ss.getSheetByName(PROJECTS_TAB_NAME);
  if (!prjSheet) return null;

  const lastRow = prjSheet.getLastRow();
  const lastCol = prjSheet.getLastColumn();
  if (lastRow < 6 || lastCol < 1) return null;

  const keys = prjSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
  const data = prjSheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
  const idx = (k) => keys.indexOf(k);

  const iId = idx('PRJ_ID');
  const iNameAr = idx('PRJ_Name_AR');
  const iNameEn = idx('PRJ_Name_EN');
  const iCli = idx('CLI_ID');
  const iBudget = idx('PRJ_Budget');
  const iStart = idx('PRJ_Start_Date');
  const iEnd = idx('PRJ_End_Date');
  const iStatus = idx('PRJ_Status');

  if (iId === -1) return null;

  for (let r = 0; r < data.length; r++) {
    const row = data[r];
    if (String(row[iId]) === String(prjId)) {
      const cliId = iCli !== -1 ? String(row[iCli] || '') : '';
      const cliNameAr = cliId ? fin_getClientNameArById_(cliId) : '';
      const prjName = (iNameAr !== -1 ? row[iNameAr] : '') || (iNameEn !== -1 ? row[iNameEn] : '') || prjId;
      const budget = iBudget !== -1 ? Number(row[iBudget] || 0) : 0;

      return {
        PRJ_ID: prjId,
        PRJ_Name: String(prjName || ''),
        CLI_ID: cliId,
        CLI_Name_AR: cliNameAr,
        PRJ_Budget: isNaN(budget) ? 0 : budget,
        PRJ_Start_Date: iStart !== -1 ? row[iStart] : '',
        PRJ_End_Date: iEnd !== -1 ? row[iEnd] : '',
        PRJ_Status: iStatus !== -1 ? row[iStatus] : ''
      };
    }
  }

  return null;
}

function fin_getClientNameArById_(cliId) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName('PRJ_Clients');
  if (!sheet) return '';

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 6 || lastCol < 1) return '';

  const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
  const data = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();

  const iId = keys.indexOf('CLI_ID');
  const iNameAr = keys.indexOf('CLI_Name_AR');
  const iNameEn = keys.indexOf('CLI_Name_EN');
  if (iId === -1) return '';

  for (let r = 0; r < data.length; r++) {
    if (String(data[r][iId]) === String(cliId)) {
      return String(data[r][iNameAr] || data[r][iNameEn] || '');
    }
  }
  return '';
}

function fin_findInvoiceRowByProjectId_(invoicesSheet, prjId) {
  const lastRow = invoicesSheet.getLastRow();
  const lastCol = invoicesSheet.getLastColumn();
  if (lastRow < 6 || lastCol < 1) return null;

  const keys = invoicesSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
  const iPrj = keys.indexOf('PRJ_ID');
  const iInv = keys.indexOf('INV_ID');
  if (iPrj === -1 || iInv === -1) return null;

  const targetId = fin_extractLookupId_(prjId);
  if (!targetId) return null;

  const data = invoicesSheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
  for (let r = 0; r < data.length; r++) {
    if (String(data[r][iPrj] || '').trim() === targetId) {
      return { rowNumber: r + 6, keys: keys, values: data[r], invId: String(data[r][iInv] || '') };
    }
  }
  return null;
}

function fin_createOrUpdateInvoiceFromProject_(prjId, actor, mode) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const invSheet = ss.getSheetByName(INVOICES_TAB_NAME);
  if (!invSheet) throw new Error(`${INVOICES_TAB_NAME} sheet not found`);

  const prjKey = fin_extractLookupId_(prjId);
  if (!prjKey) throw new Error('Project ID is required');

  const prj = fin_getProjectInvoiceSnapshot_(prjKey);
  if (!prj) throw new Error('Project not found for invoice sync');

  const now = new Date();
  const keys = invSheet.getRange(1, 1, 1, invSheet.getLastColumn()).getValues()[0].map(v => String(v || ''));
  const idx = (k) => keys.indexOf(k);

  const iInvId = idx('INV_ID');
  const iCliId = idx('CLI_ID');
  const iCliSearch = idx('CLI_Search');
  const iPrjId = idx('PRJ_ID');
  const iPrjSearch = idx('PRJ_Search');
  const iIssue = idx('Issue_Date');
  const iDue = idx('Due_Date');
  const iTotal = idx('Total_Amount');
  const iPaid = idx('Total_Paid');
  const iBal = idx('Balance_Amount');
  const iStatus = idx('INV_Status');
  const iCreatedAt = idx('Created_At');
  const iCreatedBy = idx('Created_By');
  const iUpdatedAt = idx('Updated_At');
  const iUpdatedBy = idx('Updated_By');

  if (iInvId === -1 || iCliId === -1 || iPrjId === -1) {
    throw new Error('Invoice sheet missing required columns (INV_ID, CLI_ID, PRJ_ID)');
  }

  const cliNameAr = prj.CLI_ID ? fin_getClientNameArById_(prj.CLI_ID) : '';
  const cliSearch = prj.CLI_ID ? `${prj.CLI_ID} | ${cliNameAr || prj.CLI_ID}` : '';
  const prjSearch = `${prj.PRJ_ID} | ${prj.PRJ_Name || prj.PRJ_ID}`;
  const budget = Number(prj.PRJ_Budget || 0);
  const totalAmount = isNaN(budget) ? 0 : budget;

  const existing = fin_findInvoiceRowByProjectId_(invSheet, prjKey);
  if (!existing) {
    const newInvId = calculateNextInvoiceId_(invSheet);
    const newRow = new Array(keys.length).fill('');

    if (iInvId !== -1) newRow[iInvId] = newInvId;
    if (iCliId !== -1) newRow[iCliId] = prj.CLI_ID || '';
    if (iCliSearch !== -1) newRow[iCliSearch] = cliSearch;
    if (iPrjId !== -1) newRow[iPrjId] = prj.PRJ_ID || '';
    if (iPrjSearch !== -1) newRow[iPrjSearch] = prjSearch;
    if (iIssue !== -1) newRow[iIssue] = now;
    if (iDue !== -1) newRow[iDue] = '';
    if (iTotal !== -1) newRow[iTotal] = totalAmount;
    if (iPaid !== -1) newRow[iPaid] = 0;
    if (iBal !== -1) newRow[iBal] = totalAmount;
    if (iStatus !== -1) newRow[iStatus] = 'مسودة';
    if (iCreatedAt !== -1) newRow[iCreatedAt] = now;
    if (iCreatedBy !== -1) newRow[iCreatedBy] = actor;
    if (iUpdatedAt !== -1) newRow[iUpdatedAt] = '';
    if (iUpdatedBy !== -1) newRow[iUpdatedBy] = '';

    invSheet.appendRow(newRow);

    logAudit_('CREATE', 'FIN', 'Invoices', 'Invoice', newInvId, 'SUCCESS', 'INFO', actor, `Auto-created invoice for project: ${prjKey}`, '', JSON.stringify({ prjId: prjKey, totalAmount: totalAmount }));
    return { invId: newInvId, created: true };
  }

  if (mode === 'CREATE_ONLY') {
    return { invId: existing.invId, created: false };
  }

  const iPaidExisting = existing.keys.indexOf('Total_Paid');
  const iStatusExisting = existing.keys.indexOf('INV_Status');
  const iTotalExisting = existing.keys.indexOf('Total_Amount');
  const iBalExisting = existing.keys.indexOf('Balance_Amount');

  const paid = iPaidExisting !== -1 ? Number(existing.values[iPaidExisting] || 0) : 0;
  const statusVal = iStatusExisting !== -1 ? String(existing.values[iStatusExisting] || '') : '';
  const canAutoUpdateAmounts = (paid === 0) && (statusVal === '' || statusVal === 'مسودة' || statusVal === 'صادرة');

  if (canAutoUpdateAmounts) {
    if (iTotalExisting !== -1) invSheet.getRange(existing.rowNumber, iTotalExisting + 1).setValue(totalAmount);
    if (iBalExisting !== -1) invSheet.getRange(existing.rowNumber, iBalExisting + 1).setValue(totalAmount);
  }

  if (iCliId !== -1) invSheet.getRange(existing.rowNumber, iCliId + 1).setValue(prj.CLI_ID || '');
  if (iCliSearch !== -1) invSheet.getRange(existing.rowNumber, iCliSearch + 1).setValue(cliSearch);
  if (iPrjId !== -1) invSheet.getRange(existing.rowNumber, iPrjId + 1).setValue(prj.PRJ_ID || '');
  if (iPrjSearch !== -1) invSheet.getRange(existing.rowNumber, iPrjSearch + 1).setValue(prjSearch);
  if (iUpdatedAt !== -1) invSheet.getRange(existing.rowNumber, iUpdatedAt + 1).setValue(now);
  if (iUpdatedBy !== -1) invSheet.getRange(existing.rowNumber, iUpdatedBy + 1).setValue(actor);

  logAudit_('UPDATE', 'FIN', 'Invoices', 'Invoice', existing.invId, 'SUCCESS', 'INFO', actor, `Synced invoice from project: ${prjKey}`, '', JSON.stringify({ prjId: prjKey, autoUpdatedAmounts: canAutoUpdateAmounts }));
  return { invId: existing.invId, created: false };
}

function fin_requireSessionUser_(sessionId) {
  const sessId = String(sessionId || '').trim();
  if (!sessId) throw new Error('Session is required');

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sessSheet = ss.getSheetByName('SYS_Sessions');
  const usersSheet = ss.getSheetByName('SYS_Users');
  const rolesSheet = ss.getSheetByName('SYS_Roles');

  if (!sessSheet || !usersSheet || !rolesSheet) throw new Error('Security tables missing');

  const sessLastRow = sessSheet.getLastRow();
  const sessLastCol = sessSheet.getLastColumn();
  if (sessLastRow < 6 || sessLastCol < 1) throw new Error('Session not found');

  const sKeys = sessSheet.getRange(1, 1, 1, sessLastCol).getValues()[0].map(v => String(v || ''));
  const iSessId = sKeys.indexOf('SESS_ID');
  const iUsrId = sKeys.indexOf('USR_ID');
  const iStatus = sKeys.indexOf('Session_Status');
  if (iSessId === -1 || iUsrId === -1 || iStatus === -1) throw new Error('Session schema invalid');

  const sData = sessSheet.getRange(6, 1, sessLastRow - 5, sessLastCol).getValues();
  let usrId = '';
  for (let r = 0; r < sData.length; r++) {
    if (String(sData[r][iSessId]) === sessId) {
      const status = String(sData[r][iStatus] || '');
      if (status !== 'ACTIVE') throw new Error('Session is not active');
      usrId = String(sData[r][iUsrId] || '');
      break;
    }
  }
  if (!usrId) throw new Error('Session not found');

  const uLastRow = usersSheet.getLastRow();
  const uLastCol = usersSheet.getLastColumn();
  if (uLastRow < 6 || uLastCol < 1) throw new Error('User not found');

  const uKeys = usersSheet.getRange(1, 1, 1, uLastCol).getValues()[0].map(v => String(v || ''));
  const iuId = uKeys.indexOf('USR_ID');
  const iuUsername = uKeys.indexOf('USR_Username');
  const iuRole = uKeys.indexOf('ROLE_ID');
  const iuEmp = uKeys.indexOf('EMP_Name_AR');
  const iuStatus = uKeys.indexOf('USR_Status');
  if (iuId === -1) throw new Error('User schema invalid');

  const uData = usersSheet.getRange(6, 1, uLastRow - 5, uLastCol).getValues();
  let username = '';
  let roleId = '';
  let empName = '';
  for (let r = 0; r < uData.length; r++) {
    if (String(uData[r][iuId]) === usrId) {
      const status = iuStatus !== -1 ? String(uData[r][iuStatus] || '') : 'ACTIVE';
      if (status !== 'ACTIVE') throw new Error('User is not active');
      username = iuUsername !== -1 ? String(uData[r][iuUsername] || '') : '';
      roleId = iuRole !== -1 ? String(uData[r][iuRole] || '') : '';
      empName = iuEmp !== -1 ? String(uData[r][iuEmp] || '') : '';
      break;
    }
  }
  if (!roleId) throw new Error('User role not assigned');

  const rLastRow = rolesSheet.getLastRow();
  const rLastCol = rolesSheet.getLastColumn();
  if (rLastRow < 6 || rLastCol < 1) throw new Error('Role not found');

  const rKeys = rolesSheet.getRange(1, 1, 1, rLastCol).getValues()[0].map(v => String(v || ''));
  const irId = rKeys.indexOf('ROLE_ID');
  const irCat = rKeys.indexOf('ROLE_Category');
  const irActive = rKeys.indexOf('ROLE_IsActive');
  if (irId === -1) throw new Error('Role schema invalid');

  const rData = rolesSheet.getRange(6, 1, rLastRow - 5, rLastCol).getValues();
  let roleCategory = '';
  let roleIsActive = true;
  for (let r = 0; r < rData.length; r++) {
    if (String(rData[r][irId]) === roleId) {
      roleCategory = irCat !== -1 ? String(rData[r][irCat] || '') : '';
      roleIsActive = irActive !== -1 ? (rData[r][irActive] === true || String(rData[r][irActive]).toLowerCase() === 'true') : true;
      break;
    }
  }
  if (!roleIsActive) throw new Error('Role is inactive');

  return { usrId, username, roleId, roleCategory, empName, sessionId: sessId };
}

function fin_requireInvoiceRead_(sessionUser) {
  const cat = String(sessionUser.roleCategory || '');
  if (cat === 'ADMIN' || cat === 'SYS' || cat === 'FIN' || cat === 'GEN' || cat === 'PRJ' || cat === 'HRM') return;
  throw new Error('Access denied');
}

function fin_requireInvoiceWrite_(sessionUser) {
  const cat = String(sessionUser.roleCategory || '');
  if (cat === 'ADMIN' || cat === 'SYS' || cat === 'FIN') return;
  throw new Error('Access denied');
}

function getInvoiceFormConfiguration(sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceRead_(sessionUser);

  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName(INVOICES_TAB_NAME);
  if (!sheet) throw new Error(`Sheet ${INVOICES_TAB_NAME} not found`);

  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return { uniqueTabs: [], fields: [], dropdowns: {}, nextId: 'INV-001', visibleColumns: [], projectLookup: [] };

  const schemaRange = sheet.getRange(1, 1, 5, lastCol).getValues();
  const keys = schemaRange[0];
  const labels = schemaRange[1];
  const tabs = schemaRange[2];
  const typeRules = schemaRange[3];
  const visibility = schemaRange[4];

  const fields = [];
  const tabsSet = new Set();
  const dropdownKeysToFetch = new Set();
  const visibleColumns = [];
  let needsAutoId = false;

  for (let c = 0; c < lastCol; c++) {
    const key = keys[c];
    if (!key) continue;

    const systemFields = ['Created_At', 'Created_By', 'Updated_At', 'Updated_By'];
    if (systemFields.includes(key)) continue;

    const rawType = String(typeRules[c] || 'String');
    const vis = String(visibility[c] || 'SHOW').toUpperCase();
    const tabName = tabs[c] || 'عام';
    const label = labels[c] || key;

    const parsed = parseTypeRules(rawType);

    if (rawType.startsWith('AutoG.INV')) needsAutoId = true;

    if (parsed.baseType.startsWith('Dropdown|')) {
      dropdownKeysToFetch.add(parsed.baseType.split('|')[1]);
    }

    if (vis === 'SHOW') {
      visibleColumns.push({ key: key, label: label });
    }

    tabsSet.add(tabName);

    let outType = parsed.baseType;
    if (rawType.startsWith('Search|PRJ_Projects')) outType = 'Dropdown|DYNAMIC_PRJ_Projects';
    if (rawType.startsWith('Search|PRJ_Clients')) outType = 'Dropdown|DYNAMIC_CLIENTS';

    fields.push({
      key: key,
      label: label,
      tab: tabName,
      type: outType,
      isLocked: parsed.isLocked,
      isRequired: parsed.isRequired,
      visibility: vis
    });
  }

  const paySheet = ss.getSheetByName(INVOICE_PAYMENTS_TAB_NAME);
  if (paySheet) {
    const payLastCol = paySheet.getLastColumn();
    if (payLastCol > 0) {
      const payTypes = paySheet.getRange(4, 1, 1, payLastCol).getValues()[0];
      payTypes.forEach(raw => {
        const parsedPay = parseTypeRules(String(raw || ''));
        if (parsedPay.baseType && parsedPay.baseType.startsWith('Dropdown|')) {
          dropdownKeysToFetch.add(parsedPay.baseType.split('|')[1]);
        }
      });
    }
  }

  const dropdowns = {};
  if (dropdownKeysToFetch.size > 0) {
    const ddSheet = ss.getSheetByName(DROPDOWN_TAB_NAME);
    if (ddSheet) {
      const ddData = ddSheet.getDataRange().getValues();
      for (let r = 1; r < ddData.length; r++) {
        const dKey = ddData[r][0];
        const dVal = ddData[r][2];
        if (dropdownKeysToFetch.has(dKey)) {
          if (!dropdowns[dKey]) dropdowns[dKey] = [];
          if (dVal) dropdowns[dKey].push(dVal);
        }
      }
    }
  }

  const clientList = fetchClientDropdown_();
  dropdowns['DYNAMIC_CLIENTS'] = clientList;
  dropdowns['DYNAMIC_PRJ_Clients.CLI_Name_AR_F'] = clientList;

  const projectLookup = fin_getProjectsLookupForInvoices_();
  dropdowns['DYNAMIC_PRJ_Projects'] = projectLookup.map(p => `${p.PRJ_ID} | ${p.PRJ_Name_AR || p.PRJ_Name_EN || p.PRJ_ID}`);

  let nextId = 'INV-001';
  if (needsAutoId) nextId = calculateNextInvoiceId_(sheet);

  logDebug(actor, 'FUNC_END', 'getInvoiceFormConfiguration', '', '', `Loaded ${fields.length} fields, nextId: ${nextId}`);

  return { uniqueTabs: Array.from(tabsSet), fields, dropdowns, nextId, visibleColumns, projectLookup };
}

function fin_getProjectsLookupForInvoices_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const prjSheet = ss.getSheetByName(PROJECTS_TAB_NAME);
  if (!prjSheet) return [];

  const lastRow = prjSheet.getLastRow();
  const lastCol = prjSheet.getLastColumn();
  if (lastRow < 6 || lastCol < 1) return [];

  const keys = prjSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
  const data = prjSheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
  const idx = (k) => keys.indexOf(k);

  const iId = idx('PRJ_ID');
  const iNameAr = idx('PRJ_Name_AR');
  const iNameEn = idx('PRJ_Name_EN');
  const iCli = idx('CLI_ID');
  const iBudget = idx('PRJ_Budget');
  if (iId === -1) return [];

  const invMap = {};
  const invSheet = ss.getSheetByName(INVOICES_TAB_NAME);
  if (invSheet) {
    const invLastRow = invSheet.getLastRow();
    const invLastCol = invSheet.getLastColumn();
    if (invLastRow >= 6 && invLastCol > 0) {
      const invKeys = invSheet.getRange(1, 1, 1, invLastCol).getValues()[0].map(v => String(v || ''));
      const iInv = invKeys.indexOf('INV_ID');
      const iPrj = invKeys.indexOf('PRJ_ID');
      if (iInv !== -1 && iPrj !== -1) {
        const invData = invSheet.getRange(6, 1, invLastRow - 5, invLastCol).getValues();
        invData.forEach(row => {
          const prjId = String(row[iPrj] || '').trim();
          const invId = String(row[iInv] || '').trim();
          if (prjId && invId && !invMap[prjId]) invMap[prjId] = invId;
        });
      }
    }
  }

  const out = [];
  data.forEach(row => {
    const prjId = String(row[iId] || '');
    if (!prjId) return;
    const cliId = iCli !== -1 ? String(row[iCli] || '') : '';
    const cliNameAr = cliId ? fin_getClientNameArById_(cliId) : '';
    const rawBudget = iBudget !== -1 ? row[iBudget] : 0;
    const budgetNum = typeof rawBudget === 'string'
      ? Number(String(rawBudget).replace(/[^\d.-]/g, ''))
      : Number(rawBudget || 0);
    const budget = isNaN(budgetNum) ? 0 : budgetNum;
    out.push({
      PRJ_ID: prjId,
      PRJ_Name_AR: String(row[iNameAr] || ''),
      PRJ_Name_EN: String(row[iNameEn] || ''),
      CLI_ID: cliId,
      CLI_Name_AR: cliNameAr,
      PRJ_Budget: budget,
      INV_ID: invMap[prjId] || ''
    });
  });

  return out;
}

function getInvoiceData(sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceRead_(sessionUser);

  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName(INVOICES_TAB_NAME);
  if (!sheet) throw new Error(`Sheet ${INVOICES_TAB_NAME} not found`);

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return { headers: {}, data: [], visibleKeys: [] };

  const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const labels = sheet.getRange(2, 1, 1, lastCol).getValues()[0];
  const visibility = sheet.getRange(5, 1, 1, lastCol).getValues()[0];

  const headers = {};
  const visibleKeys = [];
  keys.forEach((key, idx) => {
    if (key && String(visibility[idx]).toUpperCase() === 'SHOW') {
      headers[key] = labels[idx] || key;
      visibleKeys.push(key);
    }
  });

  if (!headers['CLI_Name_AR']) headers['CLI_Name_AR'] = 'اسم العميل';
  if (!visibleKeys.includes('CLI_Name_AR')) {
    const cliIdx = visibleKeys.indexOf('CLI_ID');
    const insertAt = cliIdx !== -1 ? cliIdx + 1 : visibleKeys.length;
    visibleKeys.splice(insertAt, 0, 'CLI_Name_AR');
  }

  const invoices = [];
  if (lastRow >= 6) {
    const dataRange = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
    const cliIdIdx = keys.indexOf('CLI_ID');
    const cliNameCache = {};

    dataRange.forEach(row => {
      const inv = {};
      keys.forEach((key, colIdx) => {
        if (key) {
          let val = row[colIdx];
          if (val instanceof Date) val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
          inv[key] = (val !== null && val !== undefined) ? val : '';
        }
      });

      if (inv['INV_ID']) {
        const cliId = cliIdIdx !== -1 ? String(row[cliIdIdx] || '') : '';
        if (cliId) {
          if (!cliNameCache[cliId]) cliNameCache[cliId] = fin_getClientNameArById_(cliId);
          inv['CLI_Name_AR'] = cliNameCache[cliId] || '';
        }
        invoices.push(inv);
      }
    });
  }

  logDebug(actor, 'FUNC_END', 'getInvoiceData', '', '', `Fetched ${invoices.length} invoices`);
  return { headers, data: invoices, visibleKeys };
}

function fin_applyInvoiceFilters_(invoices, filters) {
  const list = Array.isArray(invoices) ? invoices : [];
  if (!filters) return list;

  const search = String(filters.search || '').toLowerCase();
  const dateFrom = filters.dateFrom ? new Date(filters.dateFrom) : null;
  const dateTo = filters.dateTo ? new Date(filters.dateTo) : null;
  const hasFrom = dateFrom instanceof Date && !isNaN(dateFrom);
  const hasTo = dateTo instanceof Date && !isNaN(dateTo);
  const client = String(filters.client || '').trim();
  const status = String(filters.status || '').trim();

  return list.filter(inv => {
    if (client) {
      const cliId = String(inv.CLI_ID || '').trim();
      const cliName = String(inv.CLI_Name_AR || '').trim();
      if (client !== cliId && client !== cliName) return false;
    }
    if (status) {
      if (String(inv.INV_Status || '').trim() !== status) return false;
    }
    if (hasFrom || hasTo) {
      const issue = inv.Issue_Date ? new Date(inv.Issue_Date) : null;
      const due = inv.Due_Date ? new Date(inv.Due_Date) : null;
      const compareDate = (issue instanceof Date && !isNaN(issue)) ? issue : ((due instanceof Date && !isNaN(due)) ? due : null);
      if (compareDate) {
        if (hasFrom && compareDate < dateFrom) return false;
        if (hasTo && compareDate > dateTo) return false;
      }
    }
    if (search) {
      const haystack = Object.keys(inv).map(k => String(inv[k] || '').toLowerCase()).join(' ');
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}

function exportInvoicesCsv(filters, sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceRead_(sessionUser);
  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';

  const data = getInvoiceData(sessionId);
  const headers = data.headers || {};
  const visibleKeys = data.visibleKeys || [];
  let rows = fin_applyInvoiceFilters_(data.data || [], filters);

  if (filters && filters.sortKey) {
    const key = filters.sortKey;
    const asc = filters.sortAsc !== false;
    rows = rows.sort((a, b) => {
      const va = String(a[key] || '').toLowerCase();
      const vb = String(b[key] || '').toLowerCase();
      return asc ? va.localeCompare(vb, 'ar') : vb.localeCompare(va, 'ar');
    });
  }

  const headerRow = visibleKeys.map(k => `"${String(headers[k] || k).replace(/"/g, '""')}"`).join(',');
  const bodyRows = rows.map(inv => visibleKeys.map(k => {
    let v = inv[k];
    if (v instanceof Date) v = Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    return `"${String(v !== undefined && v !== null ? v : '').replace(/"/g, '""')}"`;
  }).join(','));

  const csv = [headerRow].concat(bodyRows).join('\r\n');
  const blob = Utilities.newBlob(csv, 'text/csv', 'Invoices.csv');

  logAudit_('EXPORT', 'FIN', 'Invoices', 'Invoice', '', 'SUCCESS', 'INFO', actor, 'Exported invoices CSV', '', JSON.stringify({ rows: rows.length }));
  return { filename: 'Invoices.csv', mime: 'text/csv', content: Utilities.base64Encode(blob.getBytes()) };
}

function exportInvoicesPdf(filters, sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceRead_(sessionUser);
  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';

  const data = getInvoiceData(sessionId);
  const headers = data.headers || {};
  const visibleKeys = data.visibleKeys || [];
  let rows = fin_applyInvoiceFilters_(data.data || [], filters);

  if (filters && filters.sortKey) {
    const key = filters.sortKey;
    const asc = filters.sortAsc !== false;
    rows = rows.sort((a, b) => {
      const va = String(a[key] || '').toLowerCase();
      const vb = String(b[key] || '').toLowerCase();
      return asc ? va.localeCompare(vb, 'ar') : vb.localeCompare(va, 'ar');
    });
  }

  const tableHead = visibleKeys.map(k => `<th style="padding:6px 8px;border-bottom:1px solid #ddd;text-align:right;">${headers[k] || k}</th>`).join('');
  const tableBody = rows.map(inv => {
    const cells = visibleKeys.map(k => {
      let v = inv[k];
      if (v instanceof Date) v = Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      return `<td style="padding:6px 8px;border-bottom:1px solid #eee;">${v !== undefined && v !== null ? v : ''}</td>`;
    }).join('');
    return `<tr>${cells}</tr>`;
  }).join('');

  const html = `
    <html>
      <head>
        <meta charset="UTF-8">
        <style>
          body { font-family: Arial, sans-serif; direction: rtl; }
          h1 { font-size: 16px; margin-bottom: 12px; }
          table { width: 100%; border-collapse: collapse; }
          th { background: #f2f2f2; }
        </style>
      </head>
      <body>
        <h1>تقرير الفواتير</h1>
        <table>
          <thead><tr>${tableHead}</tr></thead>
          <tbody>${tableBody}</tbody>
        </table>
      </body>
    </html>`;

  const pdfBlob = Utilities.newBlob(html, 'text/html', 'Invoices.html').getAs('application/pdf').setName('Invoices.pdf');
  logAudit_('EXPORT', 'FIN', 'Invoices', 'Invoice', '', 'SUCCESS', 'INFO', actor, 'Exported invoices PDF', '', JSON.stringify({ rows: rows.length }));
  return { filename: 'Invoices.pdf', mime: 'application/pdf', content: Utilities.base64Encode(pdfBlob.getBytes()) };
}

function getInvoiceById(invId, sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceRead_(sessionUser);

  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName(INVOICES_TAB_NAME);
  if (!sheet) throw new Error(`Sheet ${INVOICES_TAB_NAME} not found`);

  const targetId = fin_normalizeInvoiceId_(invId);
  if (!targetId) return null;

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 6 || lastCol < 1) return null;

  const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const labels = sheet.getRange(2, 1, 1, lastCol).getValues()[0];

  const iInv = keys.indexOf('INV_ID');
  if (iInv === -1) throw new Error('INV_ID column missing');

  const data = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
  for (let r = 0; r < data.length; r++) {
    if (fin_normalizeInvoiceId_(data[r][iInv]) === targetId) {
      const inv = {};
      keys.forEach((key, idx) => {
        if (key) {
          let val = data[r][idx];
          if (val instanceof Date) val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
          inv[key] = val;
          inv[`_label_${key}`] = labels[idx] || key;
        }
      });

      const prjSnapshot = inv.PRJ_ID ? fin_getProjectInvoiceSnapshot_(inv.PRJ_ID) : null;
      const attachments = getAttachmentsForEntity_(INVOICES_TAB_NAME, invId);
      const payments = getInvoicePayments(invId, sessionId);

      const payload = {
        invoice: inv,
        project: prjSnapshot,
        payments: payments.payments || [],
        attachments: attachments
      };

      logAudit_('VIEW', 'FIN', 'Invoices', 'Invoice', invId, 'SUCCESS', 'INFO', actor, `Viewed invoice: ${invId}`, '', '');
      return JSON.parse(JSON.stringify(payload));
    }
  }

  return null;
}

function processInvoiceSave(formData, sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceWrite_(sessionUser);

  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(INVOICES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${INVOICES_TAB_NAME} not found`);

    const lastCol = sheet.getLastColumn();
    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
    const idx = (k) => keys.indexOf(k);

    const iInv = idx('INV_ID');
    if (iInv === -1) throw new Error('INV_ID column missing');

  const invIdInput = String(formData.INV_ID || '').trim();
  const forcedMode = String(formData._mode || '').trim().toUpperCase();
  let isUpdate = false;
  if (forcedMode === 'UPDATE') {
    isUpdate = true;
  } else if (forcedMode === 'CREATE') {
    isUpdate = false;
  } else if (invIdInput) {
    const lastRow = sheet.getLastRow();
    if (lastRow >= 6) {
      const iInvCheck = idx('INV_ID');
      if (iInvCheck !== -1) {
        const ids = sheet.getRange(6, iInvCheck + 1, lastRow - 5, 1).getValues();
        isUpdate = ids.some(row => String(row[0] || '').trim() === invIdInput);
      }
    }
  }

    const now = new Date();

    if (isUpdate) {
      return processInvoiceUpdate_(sheet, keys, formData, actor, now);
    }

    const invId = calculateNextInvoiceId_(sheet);

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_(INVOICES_TAB_NAME, invId, formData._attachments, actor);
    }

    const prjId = String(formData.PRJ_ID || '').trim();
    const prjSnap = prjId ? fin_getProjectInvoiceSnapshot_(prjId) : null;
    const cliId = String(formData.CLI_ID || (prjSnap ? prjSnap.CLI_ID : '') || '').trim();

    const totalAmount = prjSnap && prjSnap.PRJ_Budget ? Number(prjSnap.PRJ_Budget) : Number(formData.Total_Amount || 0);
    const safeTotal = isNaN(totalAmount) ? 0 : Math.max(0, totalAmount);

    const issueDate = formData.Issue_Date ? new Date(formData.Issue_Date) : now;
    const dueDate = formData.Due_Date ? new Date(formData.Due_Date) : '';

    const cliNameAr = cliId ? fin_getClientNameArById_(cliId) : '';
    const cliSearch = cliId ? `${cliId} | ${cliNameAr || cliId}` : '';
    const prjSearch = prjId ? `${prjId} | ${(prjSnap && prjSnap.PRJ_Name) ? prjSnap.PRJ_Name : prjId}` : '';

    const newRow = new Array(keys.length).fill('');

    keys.forEach((key, c) => {
      if (!key) return;
      if (key === 'INV_ID') newRow[c] = invId;
      else if (key === 'CLI_ID') newRow[c] = cliId;
      else if (key === 'CLI_Search') newRow[c] = cliSearch;
      else if (key === 'PRJ_ID') newRow[c] = prjId;
      else if (key === 'PRJ_Search') newRow[c] = prjSearch;
      else if (key === 'Issue_Date') newRow[c] = issueDate;
      else if (key === 'Due_Date') newRow[c] = dueDate;
      else if (key === 'Total_Amount') newRow[c] = safeTotal;
      else if (key === 'Total_Paid') newRow[c] = 0;
      else if (key === 'Balance_Amount') newRow[c] = safeTotal;
      else if (key === 'INV_Status') newRow[c] = formData.INV_Status || (safeTotal > 0 ? 'صادرة' : 'مسودة');
      else if (key === 'Notes') newRow[c] = formData.Notes || '';
      else if (key === 'Created_At') newRow[c] = now;
      else if (key === 'Created_By') newRow[c] = actor;
      else if (key === 'Updated_At' || key === 'Updated_By') newRow[c] = '';
      else newRow[c] = formData[key] !== undefined ? formData[key] : '';
    });

    sheet.appendRow(newRow);

    logAudit_('CREATE', 'FIN', 'Invoices', 'Invoice', invId, 'SUCCESS', 'INFO', actor, `Created invoice: ${invId}`, '', JSON.stringify({ total: safeTotal, prjId: prjId, cliId: cliId }));

    return { success: true, message: 'تم إنشاء الفاتورة بنجاح', id: invId };
  } catch (e) {
    logError(actor, 'SAVE_ERR', 'processInvoiceSave', String(formData && formData.INV_ID || ''), '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function fin_buildInvoicePdfHtml_(invoice, project) {
  const invId = String(invoice.INV_ID || '');
  const issueDate = fin_formatDate_(invoice.Issue_Date || '');
  const dueDate = fin_formatDate_(invoice.Due_Date || '');
  const projectName = project ? String(project.PRJ_Name_AR || project.PRJ_Name_EN || project.PRJ_Name || '') : '';
  const projectId = project ? String(project.PRJ_ID || '') : String(invoice.PRJ_ID || '');
  const clientName = project ? String(project.CLI_Name_AR || '') : '';
  const clientId = project ? String(project.CLI_ID || '') : String(invoice.CLI_ID || '');
  const total = Number(invoice.Total_Amount || 0);
  const totalDisplay = isNaN(total) ? '' : total.toLocaleString('en-US') + ' ج.م';
  const notes = String(invoice.Notes || '');

  return `
    <html>
      <head>
        <meta charset="UTF-8">
        <style>
          body { font-family: Arial, sans-serif; direction: rtl; color: #111; }
          .wrap { padding: 24px; }
          h1 { font-size: 18px; margin: 0 0 12px; }
          table { width: 100%; border-collapse: collapse; margin-top: 12px; }
          td, th { border: 1px solid #ddd; padding: 8px; font-size: 12px; }
          th { background: #f2f2f2; text-align: right; }
          .meta { margin-top: 8px; font-size: 12px; }
          .meta div { margin-bottom: 4px; }
          .total { margin-top: 12px; font-size: 14px; font-weight: 700; }
        </style>
      </head>
      <body>
        <div class="wrap">
          <h1>فاتورة</h1>
          <div class="meta">
            <div>كود الفاتورة: ${invId}</div>
            <div>تاريخ الإصدار: ${issueDate}</div>
            <div>تاريخ الاستحقاق: ${dueDate}</div>
          </div>
          <table>
            <tr><th>كود المشروع</th><td>${projectId}</td></tr>
            <tr><th>اسم المشروع</th><td>${projectName}</td></tr>
            <tr><th>كود العميل</th><td>${clientId}</td></tr>
            <tr><th>اسم العميل</th><td>${clientName}</td></tr>
          </table>
          <div class="total">الإجمالي: ${totalDisplay}</div>
          ${notes ? `<div class="meta">ملاحظات: ${notes}</div>` : ''}
        </div>
      </body>
    </html>`;
}

function saveGeneratedDocument_(entityName, entityId, blob, actor, docType) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const docsSheet = ss.getSheetByName('SYS_Documents');
  if (!docsSheet) throw new Error('SYS_Documents sheet not found');

  while (docsSheet.getLastRow() < 5) {
    docsSheet.appendRow(new Array(12).fill(''));
  }

  let rootFolder;
  const rootFolders = DriveApp.getFoldersByName(DRIVE_ROOT_FOLDER);
  if (rootFolders.hasNext()) rootFolder = rootFolders.next();
  else rootFolder = DriveApp.createFolder(DRIVE_ROOT_FOLDER);

  let entityFolder;
  const entityFolders = rootFolder.getFoldersByName(entityId);
  if (entityFolders.hasNext()) entityFolder = entityFolders.next();
  else entityFolder = rootFolder.createFolder(entityId);

  const file = entityFolder.createFile(blob);
  const fileUrl = file.getUrl();
  const fileSizeKb = Math.round(file.getSize() / 1024);
  const docId = generateNextDocId_(docsSheet);
  const timestamp = new Date();

  docsSheet.appendRow([
    docId,
    entityName,
    entityId,
    docType || '',
    blob.getContentType() || 'application/octet-stream',
    fileUrl,
    blob.getName(),
    fileSizeKb,
    timestamp,
    actor,
    '',
    ''
  ]);

  logAudit_(
    'CREATE',
    entityName.startsWith('HRM') ? 'HRM' : entityName.startsWith('FIN') ? 'FIN' : entityName.startsWith('PRJ') ? 'PRJ' : 'SYS',
    'Documents',
    'Document',
    docId,
    'SUCCESS',
    'INFO',
    actor,
    `Generated: ${blob.getName()} for ${entityName}/${entityId}`,
    '',
    JSON.stringify({ fileSize: fileSizeKb, mimeType: blob.getContentType(), parentEntity: entityName, parentId: entityId })
  );

  return { docId, fileUrl };
}

function issueInvoiceForProject(formData, sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceWrite_(sessionUser);
  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';

  const prjId = fin_extractLookupId_(formData.PRJ_ID || formData.PRJ_Search || '');
  if (!prjId) throw new Error('PRJ_ID is required');

  const syncRes = fin_createOrUpdateInvoiceFromProject_(prjId, actor, 'SYNC');
  const invId = syncRes && syncRes.invId ? syncRes.invId : '';
  if (!invId) throw new Error('Invoice not found for project');

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const invSheet = ss.getSheetByName(INVOICES_TAB_NAME);
  if (!invSheet) throw new Error(`Sheet ${INVOICES_TAB_NAME} not found`);

  const invMeta = fin_getInvoiceRow_(invSheet, invId);
  if (!invMeta) throw new Error('Invoice not found');

  const keys = invMeta.keys;
  const idx = (k) => keys.indexOf(k);
  const row = invMeta.rowNumber;
  const issueDate = formData.Issue_Date ? new Date(formData.Issue_Date) : new Date();
  const dueDate = formData.Due_Date ? new Date(formData.Due_Date) : '';
  const notes = formData.Notes || '';

  const iIssue = idx('Issue_Date');
  if (iIssue !== -1) invSheet.getRange(row, iIssue + 1).setValue(issueDate);
  const iDue = idx('Due_Date');
  if (iDue !== -1) invSheet.getRange(row, iDue + 1).setValue(dueDate);
  const iNotes = idx('Notes');
  if (iNotes !== -1) invSheet.getRange(row, iNotes + 1).setValue(notes);

  const iStatus = idx('INV_Status');
  if (iStatus !== -1) {
    const statusVal = String(invMeta.invoice.INV_Status || '');
    if (statusVal !== 'ملغاة') invSheet.getRange(row, iStatus + 1).setValue('صادرة');
  }
  const iUpdatedAt = idx('Updated_At');
  if (iUpdatedAt !== -1) invSheet.getRange(row, iUpdatedAt + 1).setValue(new Date());
  const iUpdatedBy = idx('Updated_By');
  if (iUpdatedBy !== -1) invSheet.getRange(row, iUpdatedBy + 1).setValue(actor);

  const payload = getInvoiceById(invId, sessionId);
  if (!payload || !payload.invoice) throw new Error('Invoice payload not found');

  const html = fin_buildInvoicePdfHtml_(payload.invoice, payload.project || null);
  const pdfBlob = Utilities.newBlob(html, 'text/html', `Invoice_${invId}.html`)
    .getAs('application/pdf')
    .setName(`Invoice_${invId}.pdf`);

  saveGeneratedDocument_(INVOICES_TAB_NAME, invId, pdfBlob, actor, 'INVOICE_PDF');

  return {
    filename: pdfBlob.getName(),
    mime: 'application/pdf',
    content: Utilities.base64Encode(pdfBlob.getBytes()),
    invId: invId
  };
}

function processInvoiceUpdate_(sheet, keys, formData, actor, now) {
  const invId = String(formData.INV_ID || '').trim();
  if (!invId) throw new Error('INV_ID is required');

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 6) throw new Error('No invoices found');

  const iInv = keys.indexOf('INV_ID');
  const targetId = fin_normalizeInvoiceId_(invId);
  if (!targetId) return null;

  const data = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
  let targetRow = -1;
  for (let r = 0; r < data.length; r++) {
    if (fin_normalizeInvoiceId_(data[r][iInv]) === targetId) {
      targetRow = r + 6;
      break;
    }
  }
  if (targetRow === -1) throw new Error('Invoice not found');

  const existing = sheet.getRange(targetRow, 1, 1, lastCol).getValues()[0];
  const systemCols = ['INV_ID', 'Created_At', 'Created_By'];

  const iStatus = keys.indexOf('INV_Status');
  const statusVal = iStatus !== -1 ? String(existing[iStatus] || '') : '';
  if (statusVal === 'ملغاة') throw new Error('Cannot update a cancelled invoice');

  if (formData._attachments && formData._attachments.length > 0) {
    saveToDocuments_(INVOICES_TAB_NAME, invId, formData._attachments, actor);
  }

  const iTotal = keys.indexOf('Total_Amount');
  const iPaid = keys.indexOf('Total_Paid');
  const paid = iPaid !== -1 ? Number(existing[iPaid] || 0) : 0;

  const allowAmountEdit = paid === 0;

  const updatedRow = [];
  keys.forEach((key, idx) => {
    if (!key) {
      updatedRow.push(existing[idx]);
      return;
    }
    if (systemCols.includes(key)) {
      updatedRow.push(existing[idx]);
      return;
    }
    if (key === 'Updated_At') {
      updatedRow.push(now);
      return;
    }
    if (key === 'Updated_By') {
      updatedRow.push(actor);
      return;
    }
    if (key === 'Total_Amount' || key === 'Balance_Amount' || key === 'Total_Paid') {
      updatedRow.push(existing[idx]);
      return;
    }
    if (key === 'INV_Status') {
      updatedRow.push(formData.INV_Status !== undefined ? formData.INV_Status : existing[idx]);
      return;
    }
    updatedRow.push(formData[key] !== undefined ? formData[key] : existing[idx]);
  });

  if (allowAmountEdit && formData.Total_Amount !== undefined) {
    const newTotal = Math.max(0, Number(formData.Total_Amount || 0));
    const newBalance = Math.max(0, newTotal - paid);
    if (iTotal !== -1) updatedRow[iTotal] = isNaN(newTotal) ? 0 : newTotal;
    const iBal = keys.indexOf('Balance_Amount');
    if (iBal !== -1) updatedRow[iBal] = isNaN(newBalance) ? 0 : newBalance;
  }

  sheet.getRange(targetRow, 1, 1, updatedRow.length).setValues([updatedRow]);

  logAudit_('UPDATE', 'FIN', 'Invoices', 'Invoice', invId, 'SUCCESS', 'INFO', actor, `Updated invoice: ${invId}`, '', '');
  return { success: true, message: 'تم تحديث الفاتورة بنجاح', id: invId };
}

function deleteInvoice(invId, sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceWrite_(sessionUser);

  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(INVOICES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${INVOICES_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < 6) throw new Error('لا توجد بيانات');

    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
    const iInv = keys.indexOf('INV_ID');
    if (iInv === -1) throw new Error('INV_ID column missing');

    const ids = sheet.getRange(6, iInv + 1, lastRow - 5, 1).getValues()
      .flat()
      .map(v => fin_normalizeInvoiceId_(v));
    const rowIndex = ids.indexOf(fin_normalizeInvoiceId_(invId));
    if (rowIndex === -1) throw new Error('الفاتورة غير موجودة');

    const payRes = getInvoicePayments(invId, sessionId);
    if (payRes && payRes.payments && payRes.payments.length > 0) throw new Error('لا يمكن حذف فاتورة بها مدفوعات');

    sheet.deleteRow(rowIndex + 6);
    logAudit_('DELETE', 'FIN', 'Invoices', 'Invoice', invId, 'SUCCESS', 'WARNING', actor, `Deleted invoice: ${invId}`, '', '');
    return { success: true, message: 'تم حذف الفاتورة بنجاح' };
  } catch (e) {
    logError(actor, 'DELETE_ERR', 'deleteInvoice', invId, '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function getInvoicePayments(invId, sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceRead_(sessionUser);

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName(INVOICE_PAYMENTS_TAB_NAME);
  if (!sheet) return { success: true, payments: [] };

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 6 || lastCol < 1) return { success: true, payments: [] };

  const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
  const iInv = keys.indexOf('INV_ID');
  if (iInv === -1) return { success: true, payments: [] };

  const targetId = fin_normalizeInvoiceId_(invId);
  if (!targetId) return { success: true, payments: [] };

  const data = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
  const payments = [];
  data.forEach(row => {
    if (fin_normalizeInvoiceId_(row[iInv]) === targetId) {
      const p = {};
      keys.forEach((k, idx) => {
        if (!k) return;
        let val = row[idx];
        if (val instanceof Date) val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
        p[k] = (val !== null && val !== undefined) ? val : '';
      });
      payments.push(p);
    }
  });

  payments.sort((a, b) => new Date(b.Pay_Date || 0) - new Date(a.Pay_Date || 0));

  return { success: true, payments };
}

function addInvoicePayment(formData, sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceWrite_(sessionUser);

  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);

    const invId = String(formData.INV_ID || '').trim();
    if (!invId) throw new Error('INV_ID is required');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const invSheet = ss.getSheetByName(INVOICES_TAB_NAME);
    const paySheet = ss.getSheetByName(INVOICE_PAYMENTS_TAB_NAME);
    if (!invSheet || !paySheet) throw new Error('Invoice tables not found');

    const invMeta = fin_getInvoiceRow_(invSheet, invId);
    if (!invMeta) throw new Error('Invoice not found');

    if (String(invMeta.invoice.INV_Status || '') === 'ملغاة') throw new Error('Cannot add payment to cancelled invoice');

    const amount = Number(formData.Amount || 0);
    if (!(amount > 0)) throw new Error('Payment amount must be greater than zero');

    const balance = Number(invMeta.invoice.Balance_Amount || 0);
    if (amount - balance > 0.00001) throw new Error('Payment exceeds invoice balance');

    const payId = calculateNextInvoicePaymentId_(paySheet);
    const payDate = formData.Pay_Date ? new Date(formData.Pay_Date) : new Date();
    const payMethod = String(formData.Pay_Method || '').trim();
    const payStatus = String(formData.PAY_Status || '').trim();
    if (!payMethod) throw new Error('Pay_Method is required');
    if (!payStatus) throw new Error('PAY_Status is required');

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_(INVOICE_PAYMENTS_TAB_NAME, payId, formData._attachments, actor);
    }

    const pKeys = paySheet.getRange(1, 1, 1, paySheet.getLastColumn()).getValues()[0].map(v => String(v || ''));
    const now = new Date();
    const newRow = new Array(pKeys.length).fill('');
    pKeys.forEach((k, idx) => {
      if (!k) return;
      if (k === 'PAY_ID') newRow[idx] = payId;
      else if (k === 'INV_ID') newRow[idx] = invId;
      else if (k === 'Pay_Date') newRow[idx] = payDate;
      else if (k === 'Amount') newRow[idx] = amount;
      else if (k === 'Pay_Method') newRow[idx] = payMethod;
      else if (k === 'PAY_Status') newRow[idx] = payStatus;
      else if (k === 'Notes') newRow[idx] = formData.Notes || '';
      else if (k === 'Created_At') newRow[idx] = now;
      else if (k === 'Created_By') newRow[idx] = actor;
      else if (k === 'Updated_At' || k === 'Updated_By') newRow[idx] = '';
      else newRow[idx] = formData[k] !== undefined ? formData[k] : '';
    });

    paySheet.appendRow(newRow);

    const recalc = fin_recalculateInvoiceFromPayments_(invSheet, paySheet, invId, actor);

    logAudit_('CREATE', 'FIN', 'InvoicePayments', 'Payment', payId, 'SUCCESS', 'INFO', actor, `Added payment ${payId} to invoice ${invId}`, '', JSON.stringify({ invId, amount }));

    return { success: true, message: 'تم تسجيل الدفعة بنجاح', id: payId, invoice: recalc };
  } catch (e) {
    logError(actor, 'PAYMENT_ERR', 'addInvoicePayment', String(formData && formData.INV_ID || ''), '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function fin_getInvoiceRow_(invSheet, invId) {
  const lastRow = invSheet.getLastRow();
  const lastCol = invSheet.getLastColumn();
  if (lastRow < 6 || lastCol < 1) return null;

  const keys = invSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
  const iInv = keys.indexOf('INV_ID');
  if (iInv === -1) return null;

  const targetId = fin_normalizeInvoiceId_(invId);
  if (!targetId) return null;

  const data = invSheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
  for (let r = 0; r < data.length; r++) {
    if (fin_normalizeInvoiceId_(data[r][iInv]) === targetId) {
      const invoice = {};
      keys.forEach((k, idx) => { if (k) invoice[k] = data[r][idx]; });
      return { rowNumber: r + 6, keys, values: data[r], invoice };
    }
  }
  return null;
}

function fin_recalculateInvoiceFromPayments_(invSheet, paySheet, invId, actor) {
  const invMeta = fin_getInvoiceRow_(invSheet, invId);
  if (!invMeta) throw new Error('Invoice not found');

  const keys = invMeta.keys;
  const idx = (k) => keys.indexOf(k);
  const iTotal = idx('Total_Amount');
  const iPaid = idx('Total_Paid');
  const iBal = idx('Balance_Amount');
  const iStatus = idx('INV_Status');
  const iUpdatedAt = idx('Updated_At');
  const iUpdatedBy = idx('Updated_By');

  const total = iTotal !== -1 ? Number(invMeta.invoice.Total_Amount || 0) : 0;
  const pLastRow = paySheet.getLastRow();
  const pLastCol = paySheet.getLastColumn();
  if (pLastRow < 6 || pLastCol < 1) throw new Error('Payments sheet empty');

  const pKeys = paySheet.getRange(1, 1, 1, pLastCol).getValues()[0].map(v => String(v || ''));
  const iInv = pKeys.indexOf('INV_ID');
  const iAmt = pKeys.indexOf('Amount');
  const iStat = pKeys.indexOf('PAY_Status');
  if (iInv === -1 || iAmt === -1) throw new Error('Payments schema invalid');

  const pData = paySheet.getRange(6, 1, pLastRow - 5, pLastCol).getValues();
  let paid = 0;
  pData.forEach(row => {
    if (String(row[iInv] || '') !== String(invId)) return;
    const st = iStat !== -1 ? String(row[iStat] || '') : '';
    if (st && st !== 'مدفوع') return;
    paid += Number(row[iAmt] || 0);
  });

  if (isNaN(paid)) paid = 0;
  paid = Math.round(paid * 100) / 100;

  let balance = Math.max(0, Number(total || 0) - paid);
  balance = Math.round(balance * 100) / 100;

  let status = String(invMeta.invoice.INV_Status || '');
  if (status !== 'ملغاة') {
    if (Number(total || 0) === 0 && paid === 0) status = 'مسودة';
    else if (balance <= 0 && Number(total || 0) > 0) status = 'مدفوعة';
    else if (paid > 0) status = 'مدفوعة جزئياً';
    else status = status || 'صادرة';
  }

  const row = invMeta.rowNumber;
  if (iPaid !== -1) invSheet.getRange(row, iPaid + 1).setValue(paid);
  if (iBal !== -1) invSheet.getRange(row, iBal + 1).setValue(balance);
  if (iStatus !== -1) invSheet.getRange(row, iStatus + 1).setValue(status);
  if (iUpdatedAt !== -1) invSheet.getRange(row, iUpdatedAt + 1).setValue(new Date());
  if (iUpdatedBy !== -1) invSheet.getRange(row, iUpdatedBy + 1).setValue(actor);

  return { INV_ID: invId, Total_Amount: total, Total_Paid: paid, Balance_Amount: balance, INV_Status: status };
}

function deleteInvoicePayment(payId, sessionId) {
  const sessionUser = fin_requireSessionUser_(sessionId);
  fin_requireInvoiceWrite_(sessionUser);

  const actor = sessionUser.username || sessionUser.usrId || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const paySheet = ss.getSheetByName(INVOICE_PAYMENTS_TAB_NAME);
    const invSheet = ss.getSheetByName(INVOICES_TAB_NAME);
    if (!paySheet || !invSheet) throw new Error('Invoice tables not found');

    const lastRow = paySheet.getLastRow();
    const lastCol = paySheet.getLastColumn();
    if (lastRow < 6 || lastCol < 1) throw new Error('No payments found');

    const keys = paySheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
    const iPay = keys.indexOf('PAY_ID');
    const iInv = keys.indexOf('INV_ID');
    if (iPay === -1 || iInv === -1) throw new Error('Payments schema invalid');

    const data = paySheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
    let rowNumber = -1;
    let invId = '';
    for (let r = 0; r < data.length; r++) {
      if (String(data[r][iPay]) === String(payId)) {
        rowNumber = r + 6;
        invId = String(data[r][iInv] || '');
        break;
      }
    }
    if (rowNumber === -1) throw new Error('Payment not found');
    if (!invId) throw new Error('Payment has no invoice link');

    paySheet.deleteRow(rowNumber);

    const recalc = fin_recalculateInvoiceFromPayments_(invSheet, paySheet, invId, actor);

    logAudit_('DELETE', 'FIN', 'InvoicePayments', 'Payment', payId, 'SUCCESS', 'WARNING', actor, `Deleted payment ${payId} from invoice ${invId}`, '', '');

    return { success: true, message: 'تم حذف الدفعة بنجاح', invoice: recalc };
  } catch (e) {
    logError(actor, 'DELETE_ERR', 'deleteInvoicePayment', String(payId || ''), '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Process employee data UPDATE (edit existing record)
 */
function processUpdate(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const empId = formData.EMP_ID;
    logInfo(actor, 'FUNC_START', 'processUpdate', empId, '', 'Processing update');

    if (!empId) throw new Error('EMP_ID is required for update');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(DATA_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${DATA_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    if (lastRow < 6) throw new Error('لا توجد بيانات للتحديث');

    const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    let targetRowIndex = -1;
    for (let i = 0; i < idColumn.length; i++) {
      if (String(idColumn[i]) === String(empId)) { targetRowIndex = i; break; }
    }

    if (targetRowIndex === -1) throw new Error('الموظف غير موجود');

    // Handle Attachments - Save to SYS_Documents if new files
    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_('HRM_Employees', empId, formData._attachments, actor);
      logInfo(actor, 'ATTACHMENTS', 'processUpdate', empId, '', 
        `Added ${formData._attachments.length} files to SYS_Documents`);
    }

    const actualRow = targetRowIndex + 6;
    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const systemColumns = ['EMP_ID', 'EMP_Crt_At', 'EMP_Crt_By', 'Created_At', 'Created_By'];
    const existingRow = sheet.getRange(actualRow, 1, 1, sheet.getLastColumn()).getValues()[0];
    const updatedRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key, idx) => {
      if (systemColumns.includes(key)) {
        updatedRow.push(existingRow[idx]);
      } else if (key === 'EMP_Upd_At' || key === 'Updated_At') {
        updatedRow.push(timestamp);
      } else if (key === 'EMP_Upd_By' || key === 'Updated_By') {
        updatedRow.push(actor);
      } else {
        updatedRow.push(formData[key] !== undefined ? formData[key] : existingRow[idx]);
      }
    });

    sheet.getRange(actualRow, 1, 1, updatedRow.length).setValues([updatedRow]);
    logInfo(actor, 'FUNC_END', 'processUpdate', empId, '', 'Updated successfully');

    // ✅ AUDIT LOG: Employee Updated with Diff (ONLY ACTUAL CHANGES)
    const diffObj = {};
    headerKeys.forEach((key, idx) => {
      if (formData[key] !== undefined) {
        // Normalize values for comparison (handle type mismatches)
        const before = String(existingRow[idx] || '').trim();
        const after = String(formData[key] || '').trim();
        
        // Only log if VALUES actually changed (not just types)
        if (before !== after) {
          diffObj[key] = {before: existingRow[idx], after: formData[key]};
        }
      }
    });
    
    logAudit_(
      'UPDATE',
      'HRM',
      'Employees',
      'Employee',
      empId,
      'SUCCESS',
      'INFO',
      actor,
      `Updated employee: ${formData.EMP_Name_AR || formData.EMP_Name_EN || empId}`,
      JSON.stringify(diffObj),  // Diff tracking
      JSON.stringify({fieldsChanged: Object.keys(diffObj).length, newAttachments: formData._attachments ? formData._attachments.length : 0})
    );

    return { success: true, message: 'تم تحديث بيانات الموظف بنجاح', id: empId };

  } catch (e) {
    logError(actor, 'UPDATE_ERR', 'processUpdate', formData.EMP_ID || '', '', e.message);
    
    // ✅ AUDIT LOG: Update Failed
    logAudit_(
      'UPDATE',
      'HRM',
      'Employees',
      'Employee',
      formData.EMP_ID || '',
      'FAILURE',
      'ERROR',
      actor,
      `Failed to update employee: ${e.message}`,
      '',
      ''
    );
    
    throw e;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Save attachments to SYS_Documents table
 */
function saveToDocuments_(entityName, entityId, attachments, actor) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const docsSheet = ss.getSheetByName('SYS_Documents');
    
    if (!docsSheet) {
      throw new Error('SYS_Documents sheet not found');
    }

    // CRITICAL: Ensure sheet has 5 header rows before appending data
    const currentLastRow = docsSheet.getLastRow();
    if (currentLastRow < 5) {
      logInfo(actor, 'SHEET_FIX', 'saveToDocuments', entityId, '', 
        `Sheet only has ${currentLastRow} rows. Adding placeholder rows to reach Row 5.`);
      
      // Add empty rows until we have 5 rows
      while (docsSheet.getLastRow() < 5) {
        const emptyRow = new Array(12).fill(''); // 12 columns
        docsSheet.appendRow(emptyRow);
      }
    }

    // Get or create root folder
    let rootFolder;
    const rootFolders = DriveApp.getFoldersByName(DRIVE_ROOT_FOLDER);
    if (rootFolders.hasNext()) {
      rootFolder = rootFolders.next();
    } else {
      rootFolder = DriveApp.createFolder(DRIVE_ROOT_FOLDER);
    }

    // Create entity subfolder
    let entityFolder;
    const entityFolders = rootFolder.getFoldersByName(entityId);
    if (entityFolders.hasNext()) {
      entityFolder = entityFolders.next();
    } else {
      entityFolder = rootFolder.createFolder(entityId);
    }

    const timestamp = new Date();
    
    // Save each file
    attachments.forEach((att, idx) => {
      if (att.data && att.name) {
        try {
          // Decode Base64 and create file
          const decoded = Utilities.base64Decode(att.data);
          const blob = Utilities.newBlob(decoded, att.mimeType || 'application/octet-stream', att.name);
          
          // Add label to filename if provided
          const fileName = att.label ? `${att.label}_${att.name}` : att.name;
          blob.setName(fileName);

          const file = entityFolder.createFile(blob);
          const fileUrl = file.getUrl();
          const fileSizeKb = Math.round(file.getSize() / 1024);
          
          // Generate next Doc_ID
          const docId = generateNextDocId_(docsSheet);
          
          // Prepare row data: Doc_ID, Entity_Name, Entity_ID, Doc_Type_ID, File_Type, File_URL, File_Name, File_Size_kb, Created_At, Created_By, Updated_At, Updated_By
          const newDocRow = [
            docId,                    // Doc_ID
            entityName,               // Entity_Name
            entityId,                 // Entity_ID
            att.docType || '',        // Doc_Type_ID (from frontend if categorized)
            att.mimeType || 'application/octet-stream', // File_Type
            fileUrl,                  // File_URL
            fileName,                 // File_Name
            fileSizeKb,              // File_Size_kb
            timestamp,                // Created_At
            actor,                    // Created_By
            '',                       // Updated_At
            ''                        // Updated_By
          ];
          
          // Now appendRow will add to Row 6+ (since we ensured 5 header rows exist)
          docsSheet.appendRow(newDocRow);
          
          logDebug(actor, 'DOC_SAVE', 'saveToDocuments', docId, '', 
            `File: ${fileName}, Size: ${fileSizeKb}KB, Entity: ${entityName}/${entityId}, Row: ${docsSheet.getLastRow()}`);
          
          // ✅ AUDIT LOG: Document Uploaded
          logAudit_(
            'CREATE',
            entityName.startsWith('HRM') ? 'HRM' : entityName.startsWith('FIN') ? 'FIN' : entityName.startsWith('PRJ') ? 'PRJ' : 'SYS',
            'Documents',
            'Document',
            docId,
            'SUCCESS',
            'INFO',
            actor,
            `Uploaded: ${fileName} for ${entityName}/${entityId}`,
            '',
            JSON.stringify({fileSize: fileSizeKb, mimeType: att.mimeType, parentEntity: entityName, parentId: entityId})
          );
            
        } catch (fileErr) {
          logError(actor, 'FILE_SAVE_ERR', 'saveToDocuments', entityId, '', 
            `Error saving ${att.name}: ${fileErr.message}`);
        }
      }
    });

  } catch (e) {
    logError(actor, 'DOCS_SAVE_ERR', 'saveToDocuments', entityId, '', e.message);
    throw e;
  }
}

/**
 * Generate next Doc_ID
 */
function generateNextDocId_(docsSheet) {
  const lastRow = docsSheet.getLastRow();
  
  if (lastRow < 6) {
    return 'DOC-001';
  }
  
  const idsColumn = docsSheet.getRange(6, 1, lastRow - 5, 1).getValues();
  let maxNum = 0;
  
  idsColumn.forEach(row => {
    const id = String(row[0]);
    if (id && id.startsWith('DOC-')) {
      const num = parseInt(id.replace('DOC-', ''), 10);
      if (!isNaN(num) && num > maxNum) {
        maxNum = num;
      }
    }
  });
  
  const nextNum = maxNum + 1;
  return 'DOC-' + String(nextNum).padStart(3, '0');
}

/**
 * Get employee attachments from SYS_Documents
 */
function getEmployeeAttachments(empId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const docsSheet = ss.getSheetByName('SYS_Documents');
    
    // If sheet doesn't exist, return empty
    if (!docsSheet) {
      return { success: true, attachments: [] };
    }
    
    const lastRow = docsSheet.getLastRow();
    
    // If no data rows (only headers), return empty
    if (lastRow < 6) {
      return { success: true, attachments: [] };
    }
    
    // Get all data
    const rowCount = lastRow - 5;
    const data = docsSheet.getRange(6, 1, rowCount, 12).getValues();
    const attachments = [];
    
    // Filter by entity
    data.forEach((row, idx) => {
      try {
        const [docId, entityName, entityId, docTypeId, fileType, fileUrl, fileName, fileSizeKb, createdAt, createdBy, updatedAt, updatedBy] = row;
        
        // Match by entity (case-insensitive)
        const entityNameUpper = String(entityName || '').trim().toUpperCase();
        const entityIdTrim = String(entityId || '').trim();
        const empIdTrim = String(empId || '').trim();
        
        if (entityNameUpper === 'HRM_EMPLOYEES' && entityIdTrim === empIdTrim) {
          // Convert Date objects to strings (or they can't be serialized)
          let createdAtStr = createdAt;
          if (createdAt instanceof Date) {
            createdAtStr = Utilities.formatDate(createdAt, Session.getScriptTimeZone(), 'yyyy-MM-dd');
          }
          
          attachments.push({
            docId: String(docId || ''),
            fileName: String(fileName || 'Unnamed'),
            fileUrl: String(fileUrl || ''),
            fileType: String(fileType || 'application/octet-stream'),
            fileSizeKb: Number(fileSizeKb) || 0,
            docType: String(docTypeId || ''),
            createdAt: String(createdAtStr || ''),
            createdBy: String(createdBy || '')
          });
        }
      } catch (rowErr) {
        // Skip bad rows silently
      }
    });
    
    return { success: true, attachments: attachments };
    
  } catch (e) {
    // Return empty on error (fail gracefully)
    return { success: true, attachments: [], error: e.message };
  }
}

/* =========================================================================
   4.0 DATA RETRIEVAL (VISIBILITY FILTER + MOBILE FIX)
   ========================================================================= */

function getEmployeeData() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    logDebug(actor, 'FUNC_START', 'getEmployeeData', '', '', 'Fetching with visibility filter');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(DATA_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${DATA_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();

    if (lastCol < 1) return { headers: {}, data: [], visibleKeys: [] };

    // Read 5-row schema
    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, lastCol).getValues()[0];
    const visibility = sheet.getRange(5, 1, 1, lastCol).getValues()[0];

    // Build headers for SHOW columns only
    const headers = {};
    const visibleKeys = [];
    
    keys.forEach((key, idx) => {
      if (key && String(visibility[idx]).toUpperCase() === 'SHOW') {
        headers[key] = labels[idx] || key;
        visibleKeys.push(key);
      }
    });

    // Fetch data (starts at row 6 with 5 header rows)
    const employees = [];
    if (lastRow >= 6) {
      const numDataRows = lastRow - 5;
      const dataRange = sheet.getRange(6, 1, numDataRows, lastCol).getValues();

      dataRange.forEach(row => {
        const emp = {};

        keys.forEach((key, colIdx) => {
          if (key) {
            let val = row[colIdx];

            // Format dates
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }

            // Mobile Fix: Force string, prepend 0 if 10 digits
            if (key.toLowerCase().includes('mob') || key.toLowerCase().includes('phone')) {
              val = String(val || '');
              if (val.length === 10 && !val.startsWith('0')) {
                val = '0' + val;
              } else if (val.length === 9) {
                val = '0' + val;
              }
            }

            emp[key] = (val !== null && val !== undefined) ? val : '';
          }
        });

        if (emp['EMP_ID']) {
          employees.push(emp);
        }
      });
    }

    logDebug(actor, 'FUNC_END', 'getEmployeeData', '', '', 
      `Returning ${employees.length} employees, ${visibleKeys.length} visible columns`);

    return {
      headers: headers,
      data: employees,
      visibleKeys: visibleKeys
    };

  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getEmployeeData', '', '', e.message);
    throw e;
  }
}

/**
 * Fetch attachments for an employee from Drive
 */
/* =========================================================================
   5.0 CRUD OPERATIONS
   ========================================================================= */

function getEmployeeById(empId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  
  try {
    console.log(`[Backend] getEmployeeById called for: ${empId}`);
    
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(DATA_TAB_NAME);
    
    const keys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, sheet.getLastColumn()).getValues()[0];
    const lastRow = sheet.getLastRow();
    
    if (lastRow < 6) {
      console.log('[Backend] No data rows found');
      return null;
    }
    
    const data = sheet.getRange(6, 1, lastRow - 5, sheet.getLastColumn()).getValues();
    
    // FIXED: Use strict string comparison for ID lookup
    for (let r = 0; r < data.length; r++) {
      if (String(data[r][0]) === String(empId)) {
        console.log(`[Backend] Employee found at row ${r + 6}`);
        const emp = {};
        keys.forEach((key, idx) => {
          if (key) {
            let val = data[r][idx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            emp[key] = val;
            emp[`_label_${key}`] = labels[idx] || key;
          }
        });
        
        // ✅ AUDIT LOG: View Employee Profile
        logAudit_(
          'VIEW',
          'HRM',
          'Employees',
          'Employee',
          empId,
          'SUCCESS',
          'INFO',
          actor,
          `Viewed employee profile: ${emp.EMP_Name_AR || emp.EMP_Name_EN || empId}`,
          '',
          JSON.stringify({viewMode: 'profile', fieldsReturned: Object.keys(emp).length})
        );
        
        console.log(`[Backend] Returning employee data with ${Object.keys(emp).length} fields`);
        return emp;
      }
    }
    
    console.log('[Backend] Employee not found');
    
    // ✅ AUDIT LOG: View Failed (Not Found)
    logAudit_(
      'VIEW',
      'HRM',
      'Employees',
      'Employee',
      empId,
      'FAILURE',
      'WARNING',
      actor,
      `Attempted to view non-existent employee: ${empId}`,
      '',
      ''
    );
    
    return null;
  } catch (e) {
    console.error('[Backend] getEmployeeById error:', e.message);
    logError(actor, 'FETCH_ERR', 'getEmployeeById', empId, '', e.message);
    
    // ✅ AUDIT LOG: View Error
    logAudit_(
      'VIEW',
      'HRM',
      'Employees',
      'Employee',
      empId,
      'FAILURE',
      'ERROR',
      actor,
      `Error viewing employee: ${e.message}`,
      '',
      ''
    );
    
    throw e;
  }
}

function deleteEmployee(empId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();
  
  try {
    lock.waitLock(10000);
    logInfo(actor, 'DELETE_START', 'deleteEmployee', empId, '', 'Attempting delete');
    
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(DATA_TAB_NAME);
    const lastRow = sheet.getLastRow();
    
    if (lastRow < 6) throw new Error('لا توجد بيانات');
    
    const ids = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    const rowIndex = ids.indexOf(empId);
    
    if (rowIndex === -1) throw new Error('الموظف غير موجود');
    
    // Capture employee data before deleting for audit
    const empRow = sheet.getRange(rowIndex + 6, 1, 1, sheet.getLastColumn()).getValues()[0];
    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const empData = {};
    headerKeys.forEach((key, idx) => {
      empData[key] = empRow[idx];
    });
    
    sheet.deleteRow(rowIndex + 6); // +6 because data starts at row 6
    
    logInfo(actor, 'DELETE_END', 'deleteEmployee', empId, '', 'Deleted successfully');
    
    // ✅ AUDIT LOG: Employee Deleted
    logAudit_(
      'DELETE',
      'HRM',
      'Employees',
      'Employee',
      empId,
      'SUCCESS',
      'WARNING',  // Deletions are WARNING severity
      actor,
      `Deleted employee: ${empData.EMP_Name_AR || empData.EMP_Name_EN || empId}`,
      JSON.stringify(empData),  // Store full row data before deletion
      ''
    );
    
    return { success: true, message: 'تم حذف السجل بنجاح' };
    
  } catch (e) {
    logError(actor, 'DELETE_ERR', 'deleteEmployee', empId, '', e.message);
    
    // ✅ AUDIT LOG: Delete Failed
    logAudit_(
      'DELETE',
      'HRM',
      'Employees',
      'Employee',
      empId,
      'FAILURE',
      'ERROR',
      actor,
      `Failed to delete employee: ${e.message}`,
      '',
      ''
    );
    
    throw e;
  } finally {
    lock.releaseLock();
  }
}

/* =========================================================================
   LOGGING & AUDIT SYSTEM
   ========================================================================= */

/**
 * Log to SYS_AuditLogs (Business Audit) - Follows 5-ROW RULE
 * AUD_ID, Event_At, Actor_USR_ID, Actor_Username, Action_Type, Module_Key, Resource_Key, 
 * Target_Type, Target_ID, Result_Status, Severity, Request_ID, Diff_JSON, Meta_JSON, 
 * IP_Address, Device_Info, Notes, Created_At, Created_By
 */
function logAudit_(actionType, moduleKey, resourceKey, targetType, targetId, resultStatus, severity, actor, notes, diffJSON, metaJSON) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const auditSheet = ss.getSheetByName('SYS_AuditLogs');
    
    if (!auditSheet) {
      console.warn('SYS_AuditLogs sheet not found - audit skipped');
      return;
    }

    // Ensure 5 header rows exist
    while (auditSheet.getLastRow() < 5) {
      auditSheet.appendRow(new Array(19).fill(''));
    }

    const timestamp = new Date();
    const audId = generateNextAuditId_(auditSheet);
    
    // Try to get user ID from actor email (search SYS_Users)
    let actorUsrId = '';
    let actorUsername = actor;
    // TODO: Lookup actor in SYS_Users when that tab is implemented
    
    const auditRow = [
      audId,                              // AUD_ID
      timestamp,                          // Event_At
      actorUsrId,                         // Actor_USR_ID
      actorUsername,                      // Actor_Username
      actionType,                         // Action_Type (CREATE, UPDATE, DELETE, VIEW, etc.)
      moduleKey,                          // Module_Key (HRM, FIN, PRJ, SYS)
      resourceKey,                        // Resource_Key (Employees, Projects, etc.)
      targetType,                         // Target_Type (Employee, Document, etc.)
      targetId,                           // Target_ID (EMP-001, DOC-001, etc.)
      resultStatus,                       // Result_Status (SUCCESS, FAILURE, PARTIAL)
      severity,                           // Severity (INFO, WARNING, ERROR)
      '',                                 // Request_ID (for tracking)
      diffJSON || '',                     // Diff_JSON (before/after changes)
      metaJSON || '',                     // Meta_JSON (additional context)
      '',                                 // IP_Address (TODO: Get from client)
      '',                                 // Device_Info (TODO: Get from client)
      notes || '',                        // Notes
      timestamp,                          // Created_At
      actor                               // Created_By
    ];

    auditSheet.appendRow(auditRow);
    
  } catch (e) {
    console.error('Audit logging failed:', e.message);
  }
}

/**
 * Generate next AUD_ID
 */
function generateNextAuditId_(auditSheet) {
  const lastRow = auditSheet.getLastRow();
  if (lastRow < 6) return 'AUD-00001';
  
  const idsColumn = auditSheet.getRange(6, 1, lastRow - 5, 1).getValues();
  let maxNum = 0;
  
  idsColumn.forEach(row => {
    const id = String(row[0]);
    if (id && id.startsWith('AUD-')) {
      const num = parseInt(id.replace('AUD-', ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    }
  });
  
  return 'AUD-' + String(maxNum + 1).padStart(5, '0');
}

/**
 * Log to DBUG_System (Developer Debug) - Follows 2-ROW RULE (Data starts Row 3)
 * DBUG_ID, DBUG_TS, Actor_USR_ID, Actor_Username, Button_Clicked, Click_TS, 
 * Frontend_Request, Frontend_FN_Triggered, Frontend_Expected_Data, Frontend_Key, 
 * Frontend_TO_Backend, Backend_FN_Triggered, Backend_Data_Found, Backend_Response_to_Frontend, 
 * Final_Received_Data, Process_Success_Failure, Break_Point, Total_Process_Duration
 */
function logSystemDebug_(debugData) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const debugSheet = ss.getSheetByName('DBUG_System');
    
    if (!debugSheet) {
      console.warn('DBUG_System sheet not found - debug skipped');
      return;
    }

    // Ensure 2 header rows exist (Row 1 = Headers, Row 2 = Descriptions)
    while (debugSheet.getLastRow() < 2) {
      debugSheet.appendRow(new Array(18).fill(''));
    }

    const timestamp = new Date();
    
    const debugRow = [
      debugData.debugId || '',                    // DBUG_ID
      timestamp,                                   // DBUG_TS
      debugData.actorUsrId || '',                 // Actor_USR_ID
      debugData.actorUsername || '',              // Actor_Username
      debugData.buttonClicked || '',              // Button_Clicked
      debugData.clickTS || timestamp,             // Click_TS
      debugData.frontendRequest || '',            // Frontend_Request
      debugData.frontendFnTriggered || '',        // Frontend_FN_Triggered
      debugData.frontendExpectedData || '',       // Frontend_Expected_Data
      debugData.frontendKey || '',                // Frontend_Key
      debugData.frontendToBackend || '',          // Frontend_TO_Backend
      debugData.backendFnTriggered || '',         // Backend_FN_Triggered
      debugData.backendDataFound || '',           // Backend_Data_Found
      debugData.backendResponseToFrontend || '',  // Backend_Response_to_Frontend
      debugData.finalReceivedData || '',          // Final_Received_Data
      debugData.processSuccessFailure || '',      // Process_Success_Failure
      debugData.breakPoint || 'None',             // Break_Point
      debugData.totalProcessDuration || ''        // Total_Process_Duration
    ];

    // Data starts from Row 3 (not Row 6)
    debugSheet.appendRow(debugRow);
    
  } catch (e) {
    console.error('System debug logging failed:', e.message);
  }
}

/**
 * Legacy debug logging (DBUG sheet) - Keep for backward compatibility
 */
function logDebug(actor, action, component, id, session, message) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    let logSheet = ss.getSheetByName(LOG_TAB_NAME);
    if (!logSheet) {
      logSheet = ss.getSheetByName('DBUG_AppLog');
    }
    if (!logSheet) return;

    const timestamp = new Date();
    logSheet.appendRow([
      timestamp,
      'DEBUG',
      actor || '',
      action || '',
      component || '',
      id || '',
      session || '',
      message || ''
    ]);
  } catch (e) {
    console.error('Debug log error:', e);
  }
}

function logInfo(actor, action, component, id, session, message) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    let logSheet = ss.getSheetByName(LOG_TAB_NAME);
    if (!logSheet) {
      logSheet = ss.getSheetByName('DBUG_AppLog');
    }
    if (!logSheet) return;

    const timestamp = new Date();
    logSheet.appendRow([
      timestamp,
      'INFO',
      actor || '',
      action || '',
      component || '',
      id || '',
      session || '',
      message || ''
    ]);
  } catch (e) {
    console.error('Info log error:', e);
  }
}

function logError(actor, action, component, id, session, message) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    let logSheet = ss.getSheetByName(LOG_TAB_NAME);
    if (!logSheet) {
      logSheet = ss.getSheetByName('DBUG_AppLog');
    }
    if (!logSheet) return;

    const timestamp = new Date();
    logSheet.appendRow([
      timestamp,
      'ERROR',
      actor || '',
      action || '',
      component || '',
      id || '',
      session || '',
      message || ''
    ]);
  } catch (e) {
    console.error('Error log error:', e);
  }
}

function logFromClient(logData) {
  const level = logData.level || 'INFO';
  
  if (level === 'ERROR') {
    logError(
      logData.actor || 'CLIENT',
      logData.action || 'UNKNOWN',
      logData.component || 'UI',
      logData.id || '',
      logData.session || '',
      logData.message || ''
    );
  } else if (level === 'DEBUG') {
    logDebug(
      logData.actor || 'CLIENT',
      logData.action || 'UNKNOWN',
      logData.component || 'UI',
      logData.id || '',
      logData.session || '',
      logData.message || ''
    );
  } else {
    logInfo(
      logData.actor || 'CLIENT',
      logData.action || 'UNKNOWN',
      logData.component || 'UI',
      logData.id || '',
      logData.session || '',
      logData.message || ''
    );
  }
}

// =============================================================================
// 8.0 AUDIT LOGGING SYSTEM (SYS_AuditLogs) - SCHEMA COMPLIANT
// =============================================================================

/**
 * Log to SYS_AuditLogs with EXACT schema compliance
 * Schema: AUD_ID, Event_At, Actor_USR_ID, Actor_Username, Action_Type, Module_Key, 
 *         Resource_Key, Target_Type, Target_ID, Result_Status, Severity, Request_ID, 
 *         Diff_JSON, Meta_JSON, IP_Address, Device_Info, Notes, Created_At, Created_By
 */
function logAudit_(actionType, module, resource, targetType, targetId, resultStatus, severity, actor, notes, diffJson, metaJson) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const auditSheet = ss.getSheetByName('SYS_AuditLogs');
    
    if (!auditSheet) {
      console.error('[logAudit_] SYS_AuditLogs sheet not found!');
      return;
    }
    
    // Get actor information
    const actorEmail = actor || Session.getActiveUser().getEmail() || 'SYSTEM';
    let actorUsrId = '';
    let actorUsername = '';
    
    // Lookup USR_ID and username from email
    try {
      const usersSheet = ss.getSheetByName('SYS_Users');
      if (usersSheet) {
        const keys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
        const lastRow = usersSheet.getLastRow();
        
        if (lastRow >= 6) {
          const data = usersSheet.getRange(6, 1, lastRow - 5, usersSheet.getLastColumn()).getValues();
          
          for (let r = 0; r < data.length; r++) {
            const user = {};
            keys.forEach((key, idx) => { user[key] = data[r][idx]; });
            
            // Match by email, username, or USR_ID
            if (user.USR_Email === actorEmail || user.USR_Username === actorEmail || user.USR_ID === actorEmail) {
              actorUsrId = user.USR_ID || '';
              actorUsername = user.USR_Username || '';
              break;
            }
          }
        }
      }
    } catch (e) {
      console.error('[logAudit_] Failed to lookup actor:', e.message);
    }
    
    // Generate AUD_ID
    const lastRow = auditSheet.getLastRow();
    let nextNum = 1;
    
    if (lastRow >= 6) {
      try {
        const lastIdCell = auditSheet.getRange(lastRow, 1).getValue();
        if (lastIdCell && typeof lastIdCell === 'string' && lastIdCell.startsWith('AUD-')) {
          const numPart = parseInt(lastIdCell.split('-')[1]);
          if (!isNaN(numPart)) {
            nextNum = numPart + 1;
          }
        }
      } catch (e) {
        console.error('[logAudit_] Failed to parse last AUD_ID:', e.message);
      }
    }
    
    const audId = `AUD-${String(nextNum).padStart(5, '0')}`;
    const now = new Date();
    const sessionId = Session.getTemporaryActiveUserKey() || '';
    
    // EXACT SCHEMA MATCH (19 columns)
    auditSheet.appendRow([
      audId,                  // 1. AUD_ID
      now,                    // 2. Event_At
      actorUsrId,             // 3. Actor_USR_ID
      actorUsername,          // 4. Actor_Username
      actionType || '',       // 5. Action_Type
      module || '',           // 6. Module_Key
      resource || '',         // 7. Resource_Key
      targetType || '',       // 8. Target_Type
      targetId || '',         // 9. Target_ID
      resultStatus || 'SUCCESS', // 10. Result_Status
      severity || 'INFO',     // 11. Severity
      sessionId,              // 12. Request_ID
      diffJson || '',         // 13. Diff_JSON
      metaJson || '',         // 14. Meta_JSON
      '',                     // 15. IP_Address (not available in Apps Script)
      '',                     // 16. Device_Info (not available in Apps Script)
      notes || '',            // 17. Notes
      now,                    // 18. Created_At
      actorEmail              // 19. Created_By
    ]);
    
    console.log(`[Audit-${audId}] ${actionType} | ${module}.${resource} | ${targetType}:${targetId} | ${resultStatus}`);
    
  } catch (e) {
    console.error('[logAudit_] Error:', e.message);
    console.error('[logAudit_] Stack:', e.stack);
  }
}

/**
 * DEPRECATED: Old logAudit function - use logAudit_() instead
 * Kept for backwards compatibility during transition
 */
function logAudit(actorId, actorUsername, actorEmail, actionType, module, entity, recordId, details, changes) {
  // Convert old signature to new logAudit_ signature
  logAudit_(
    actionType,           // actionType
    module,               // module
    entity,               // resource
    'Record',             // targetType (default)
    recordId,             // targetId
    'SUCCESS',            // resultStatus (default)
    'INFO',               // severity (default)
    actorEmail || actorId, // actor
    details,              // notes
    '',                   // diffJson
    changes || ''         // metaJson
  );
}

/**
 * Get current actor information from session
 */
function getActorInfo() {
  try {
    const email = Session.getActiveUser().getEmail() || 'SYSTEM';
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    
    if (!usersSheet) {
      return { actorId: 'SYSTEM', actorUsername: 'SYSTEM', actorEmail: email };
    }
    
    const keys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const lastRow = usersSheet.getLastRow();
    
    if (lastRow < 6) {
      return { actorId: 'SYSTEM', actorUsername: 'SYSTEM', actorEmail: email };
    }
    
    const data = usersSheet.getRange(6, 1, lastRow - 5, usersSheet.getLastColumn()).getValues();
    
    for (let r = 0; r < data.length; r++) {
      const user = {};
      keys.forEach((key, idx) => { user[key] = data[r][idx]; });
      
      if (user.USR_Email === email) {
        return {
          actorId: user.USR_ID,
          actorUsername: user.USR_Username,
          actorEmail: user.USR_Email
        };
      }
    }
    
    return { actorId: email, actorUsername: email, actorEmail: email };
    
  } catch (e) {
    console.error('[getActorInfo] Error:', e.message);
    return { actorId: 'SYSTEM', actorUsername: 'SYSTEM', actorEmail: 'SYSTEM' };
  }
}

/* =============================================================================
   🔐 AUTHENTICATION MODULE - To be added to Code.js
   ============================================================================= */

// =============================================================================
// PASSWORD UTILITIES
// =============================================================================

function generateSalt_() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let salt = '';
  for (let i = 0; i < 16; i++) {
    salt += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return salt;
}

function hashPassword_(password, salt) {
  const combined = password + salt;
  const hash = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    combined,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64Encode(hash);
}

function verifyPassword_(password, storedHash, salt) {
  const computedHash = hashPassword_(password, salt);
  return computedHash === storedHash;
}

// =============================================================================
// USERNAME GENERATION
// =============================================================================

function generateUsername_(empNameEN) {
  if (!empNameEN) return '';
  const parts = empNameEN.trim().toLowerCase().split(' ');
  if (parts.length < 2) return parts[0].substring(0, 8);
  const firstName = parts[0];
  const lastName = parts[parts.length - 1];
  return (firstName.substring(0, 3) + '.' + lastName).replace(/[^a-z.]/g, '');
}

// =============================================================================
// AUTHENTICATION CORE
// =============================================================================

function authenticate_(username, password) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    const keys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const lastRow = usersSheet.getLastRow();
    
    if (lastRow < 6) {
      return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
    }
    
    const data = usersSheet.getRange(6, 1, lastRow - 5, usersSheet.getLastColumn()).getValues();
    const usernameCol = keys.indexOf('USR_Username');
    
    let user = null;
    for (let r = 0; r < data.length; r++) {
      if (String(data[r][usernameCol]).toLowerCase() === String(username).toLowerCase()) {
        user = {};
        keys.forEach((key, idx) => {
          user[key] = data[r][idx];
        });
        break;
      }
    }
    
    if (!user) {
      return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
    }
    
    if (user.USR_Status !== 'ACTIVE') {
      return { success: false, error: 'الحساب غير نشط. يرجى التواصل مع المسؤول' };
    }
    
    const isValid = verifyPassword_(password, user.USR_PasswordHash, user.USR_PasswordSalt);
    
    if (!isValid) {
      return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
    }
    
    // Create session
    const sessId = createSession_(user.USR_ID, '', '');
    
    logAudit_('LOGIN', 'SYS', 'Authentication', 'User', user.USR_ID, 'SUCCESS', 'INFO', username, `Successful login: ${username}`, '', '');
    
    return {
      success: true,
      user: {
        usrId: user.USR_ID,
        username: user.USR_Username,
        roleId: user.ROLE_ID,
        empName: user.EMP_Name_AR,
        forcePwdChange: user.USR_ForcePwdChange || false
      },
      sessionId: sessId
    };
    
  } catch (e) {
    console.error('[authenticate_] Error:', e.message);
    return { success: false, error: 'حدث خطأ في النظام' };
  }
}

// =============================================================================
// SESSION MANAGEMENT
// =============================================================================

function createSession_(usrId, ipAddress, deviceInfo) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sessSheet = ss.getSheetByName('SYS_Sessions');
    const lastRow = sessSheet.getLastRow();
    let nextNum = 1;
    
    if (lastRow >= 6) {
      const ids = sessSheet.getRange(6, 1, lastRow - 5, 1).getValues();
      ids.forEach(row => {
        const id = String(row[0]);
        if (id.startsWith('SESS-')) {
          const num = parseInt(id.replace('SESS-', ''));
          if (!isNaN(num) && num >= nextNum) nextNum = num + 1;
        }
      });
    }
    
    const sessId = 'SESS-' + String(nextNum).padStart(5, '0');
    const now = new Date();
    
    sessSheet.appendRow([
      sessId, usrId, '', 'ACTIVE', now, now, '', ipAddress, deviceInfo, '', 'PASSWORD', '', '', now, 'SYSTEM', '', ''
    ]);
    
    return sessId;
  } catch (e) {
    console.error('[createSession_] Error:', e.message);
    return 'SESS-ERROR';
  }
}

function endSession_(sessionId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sessSheet = ss.getSheetByName('SYS_Sessions');
    const keys = sessSheet.getRange(1, 1, 1, sessSheet.getLastColumn()).getValues()[0];
    const lastRow = sessSheet.getLastRow();
    
    if (lastRow < 6) return { success: false };
    
    const data = sessSheet.getRange(6, 1, lastRow - 5, sessSheet.getLastColumn()).getValues();
    const statusCol = keys.indexOf('Session_Status');
    const logoutCol = keys.indexOf('Logout_At');
    
    for (let r = 0; r < data.length; r++) {
      if (String(data[r][0]) === String(sessionId)) {
        const rowNum = r + 6;
        sessSheet.getRange(rowNum, statusCol + 1).setValue('CLOSED');
        sessSheet.getRange(rowNum, logoutCol + 1).setValue(new Date());
        
        logAudit_('LOGOUT', 'SYS', 'Authentication', 'Session', sessionId, 'SUCCESS', 'INFO', data[r][keys.indexOf('USR_Username')], 'User logged out', '', '');
        
        return { success: true };
      }
    }
    
    return { success: false };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// =============================================================================
// PUBLIC API (Frontend-accessible wrappers)
// =============================================================================

function authenticate(username, password) {
  return authenticate_(username, password);
}

function endSession(sessionId) {
  return endSession_(sessionId);
}

/* =============================================================================
   👥 USER MANAGEMENT MODULE
   ============================================================================= */

// =============================================================================
// USER DATA RETRIEVAL
// =============================================================================

function getUserData() {
  const actor = Session.getActiveUser().getEmail() || 'SYSTEM';
  
  try {
    logDebug(actor, 'FUNC_START', 'getUserData', '', '', 'Fetching users with visibility filter');
    
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    const empsSheet = ss.getSheetByName('HRM_Employees');
    const rolesSheet = ss.getSheetByName('SYS_Roles');
    
    if (!usersSheet) throw new Error('SYS_Users sheet not found');
    
    const lastRow = usersSheet.getLastRow();
    const lastCol = usersSheet.getLastColumn();
    
    if (lastCol < 1) return { headers: {}, data: [], visibleKeys: [] };
    
    // Read 5-row schema from SYS_Users
    const keys = usersSheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const labels = usersSheet.getRange(2, 1, 1, lastCol).getValues()[0];
    const visibility = usersSheet.getRange(5, 1, 1, lastCol).getValues()[0];
    
    // Build headers for SHOW columns only
    const headers = {};
    const visibleKeys = [];
    
    keys.forEach((key, idx) => {
      if (key && String(visibility[idx]).toUpperCase() === 'SHOW') {
        headers[key] = labels[idx] || key;
        visibleKeys.push(key);
      }
    });
    
    // Create employee lookup for joins
    const empKeys = empsSheet.getRange(1, 1, 1, empsSheet.getLastColumn()).getValues()[0];
    const empData = empsSheet.getRange(6, 1, empsSheet.getLastRow() - 5, empsSheet.getLastColumn()).getValues();
    const empLookup = {};
    empData.forEach(row => {
      const empObj = {};
      empKeys.forEach((key, idx) => { empObj[key] = row[idx]; });
      if (empObj.EMP_ID) empLookup[empObj.EMP_ID] = empObj;
    });
    
    // Create role lookup for joins
    const roleKeys = rolesSheet.getRange(1, 1, 1, rolesSheet.getLastColumn()).getValues()[0];
    const roleData = rolesSheet.getRange(6, 1, rolesSheet.getLastRow() - 5, rolesSheet.getLastColumn()).getValues();
    const roleLookup = {};
    roleData.forEach(row => {
      const roleObj = {};
      roleKeys.forEach((key, idx) => { roleObj[key] = row[idx]; });
      if (roleObj.ROLE_ID) roleLookup[roleObj.ROLE_ID] = roleObj;
    });
    
    // Fetch user data (starts at row 6)
    const users = [];
    if (lastRow >= 6) {
      const numDataRows = lastRow - 5;
      const dataRange = usersSheet.getRange(6, 1, numDataRows, lastCol).getValues();
      
      dataRange.forEach(row => {
        const user = {};
        
        keys.forEach((key, colIdx) => {
          if (key) {
            let val = row[colIdx];
            
            // Format dates
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            
            user[key] = (val !== null && val !== undefined) ? val : '';
          }
        });
        
        // Join employee data
        const emp = empLookup[user.EMP_ID] || {};
        user.EMP_Name_AR = emp.EMP_Name_AR || '';
        user.EMP_Name_EN = emp.EMP_Name_EN || '';
        
        // Join role data
        const role = roleLookup[user.ROLE_ID] || {};
        user.ROLE_Name_AR = role.ROLE_Name_AR || '';
        user.ROLE_Name_EN = role.ROLE_Name_EN || '';
        
        if (user.USR_ID) {
          users.push(user);
        }
      });
    }
    
    logDebug(actor, 'FUNC_END', 'getUserData', '', '', `Fetched ${users.length} users with ${visibleKeys.length} visible columns`);
    
    return {
      headers: headers,
      data: users,
      visibleKeys: visibleKeys
    };
    
  } catch (e) {
    console.error('[getUserData] Error:', e.message);
    logDebug(actor, 'FUNC_ERROR', 'getUserData', '', '', e.message);
    return { headers: {}, data: [], visibleKeys: [] };
  }
}

function getUserById(usrId) {
  try {
    const result = getUserData();
    return result.data.find(u => u.USR_ID === usrId) || null;
  } catch (e) {
    console.error('[getUserById] Error:', e.message);
    return null;
  }
}

// =============================================================================
// USER CREATION
// =============================================================================

function createUser(empId, email, roleId, forcePwdChange, status) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    const empsSheet = ss.getSheetByName('HRM_Employees');
    
    // Validate employee exists
    const empKeys = empsSheet.getRange(1, 1, 1, empsSheet.getLastColumn()).getValues()[0];
    const empData = empsSheet.getRange(6, 1, empsSheet.getLastRow() - 5, empsSheet.getLastColumn()).getValues();
    
    let employee = null;
    for (let r = 0; r < empData.length; r++) {
      const empObj = {};
      empKeys.forEach((key, idx) => { empObj[key] = empData[r][idx]; });
      if (empObj.EMP_ID === empId) {
        employee = empObj;
        break;
      }
    }
    
    if (!employee) {
      return { success: false, error: 'الموظف غير موجود' };
    }
    
    // Check if employee already has a user account
    const existingUsers = getUserData();
    if (existingUsers.find(u => u.EMP_ID === empId)) {
      return { success: false, error: 'الموظف لديه حساب بالفعل' };
    }
    
    // Check email uniqueness
    if (existingUsers.find(u => String(u.USR_Email).toLowerCase() === String(email).toLowerCase())) {
      return { success: false, error: 'البريد الإلكتروني مستخدم بالفعل' };
    }
    
    // Generate username
    const username = generateUsername_(employee.EMP_Name_EN);
    
    // Check username uniqueness (shouldn't happen but just in case)
    if (existingUsers.find(u => String(u.USR_Username).toLowerCase() === String(username).toLowerCase())) {
      return { success: false, error: 'اسم المستخدم موجود بالفعل' };
    }
    
    // Generate temporary password
    const tempPassword = generateTempPassword_();
    const salt = generateSalt_();
    const hash = hashPassword_(tempPassword, salt);
    
    // Generate USR_ID
    const lastRow = usersSheet.getLastRow();
    let nextNum = 1;
    if (lastRow >= 6) {
      const ids = usersSheet.getRange(6, 1, lastRow - 5, 1).getValues();
      ids.forEach(row => {
        const id = String(row[0]);
        if (id.startsWith('USR-')) {
          const num = parseInt(id.replace('USR-', ''), 10);
          if (!isNaN(num) && num >= nextNum) nextNum = num + 1;
        }
      });
    }
    const usrId = 'USR-' + String(nextNum).padStart(5, '0');
    
    // Insert new user
    const now = new Date();
    const actor = Session.getActiveUser().getEmail() || 'SYSTEM';
    
    usersSheet.appendRow([
      usrId,
      empId,
      email,
      roleId,
      username,
      hash,
      salt,
      status || 'ACTIVE',
      forcePwdChange ? 'TRUE' : 'FALSE',
      '', // Last_Login_At
      '', // Last_Pwd_Change_At
      now, // Created_At
      actor, // Created_By
      '', // Updated_At
      '', // Updated_By
      '', // Notes
      '' // Custom fields
    ]);
    
    // Log audit
    logAudit_('CREATE', 'SYS', 'Users', 'User', usrId, 'SUCCESS', 'INFO', actor, `User created: ${username}`, '', '');
    
    return {
      success: true,
      usrId: usrId,
      username: username,
      tempPassword: tempPassword,
      message: 'تم إنشاء المستخدم بنجاح'
    };
    
  } catch (e) {
    console.error('[createUser] Error:', e.message);
    return { success: false, error: 'حدث خطأ في النظام: ' + e.message };
  }
}

function generateTempPassword_() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let pwd = '';
  for (let i = 0; i < 8; i++) {
    pwd += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pwd;
}

// =============================================================================
// USER UPDATE
// =============================================================================

function updateUser(usrId, email, roleId, status) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    const historySheet = ss.getSheetByName('SYS_UserRole_History');
    
    const keys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const data = usersSheet.getRange(6, 1, usersSheet.getLastRow() - 5, usersSheet.getLastColumn()).getValues();
    
    let targetRow = -1;
    let oldUser = null;
    
    for (let r = 0; r < data.length; r++) {
      const user = {};
      keys.forEach((key, idx) => { user[key] = data[r][idx]; });
      if (user.USR_ID === usrId) {
        targetRow = r + 6; // +6 for schema rows
        oldUser = user;
        break;
      }
    }
    
    if (!oldUser) {
      return { success: false, error: 'المستخدم غير موجود' };
    }
    
    // Check email uniqueness (exclude current user)
    const allUsers = getUserData();
    const emailConflict = allUsers.find(u => 
      u.USR_ID !== usrId && 
      String(u.USR_Email).toLowerCase() === String(email).toLowerCase()
    );
    
    if (emailConflict) {
      return { success: false, error: 'البريد الإلكتروني مستخدم بالفعل' };
    }
    
    // Update user
    const emailCol = keys.indexOf('USR_Email') + 1;
    const roleCol = keys.indexOf('ROLE_ID') + 1;
    const statusCol = keys.indexOf('USR_Status') + 1;
    const updatedAtCol = keys.indexOf('Updated_At') + 1;
    const updatedByCol = keys.indexOf('Updated_By') + 1;
    
    const now = new Date();
    const actor = Session.getActiveUser().getEmail() || 'SYSTEM';
    
    usersSheet.getRange(targetRow, emailCol).setValue(email);
    usersSheet.getRange(targetRow, roleCol).setValue(roleId);
    usersSheet.getRange(targetRow, statusCol).setValue(status);
    usersSheet.getRange(targetRow, updatedAtCol).setValue(now);
    usersSheet.getRange(targetRow, updatedByCol).setValue(actor);
    
    // Log role change to history if changed
    if (roleId !== oldUser.ROLE_ID && historySheet) {
      historySheet.appendRow([
        'URH-' + new Date().getTime(),
        usrId,
        oldUser.ROLE_ID,
        roleId,
        now,
        actor,
        'Role changed via User Management'
      ]);
    }
    
    // If deactivating, end all sessions
    if (status === 'INACTIVE' && oldUser.USR_Status === 'ACTIVE') {
      endAllUserSessions_(usrId);
    }
    
    // Log audit
    logAudit_('UPDATE', 'SYS', 'Users', 'User', usrId, 'SUCCESS', 'INFO', actor, `User updated: ${oldUser.USR_Username}`, '', '');
    
    return { success: true, message: 'تم تحديث المستخدم بنجاح' };
    
  } catch (e) {
    console.error('[updateUser] Error:', e.message);
    return { success: false, error: 'حدث خطأ في النظام: ' + e.message };
  }
}

// =============================================================================
// PASSWORD RESET
// =============================================================================

function resetUserPassword(usrId, forcePwdChange) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    
    const keys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const data = usersSheet.getRange(6, 1, usersSheet.getLastRow() - 5, usersSheet.getLastColumn()).getValues();
    
    let targetRow = -1;
    let username = '';
    const foundIds = [];
    
    for (let r = 0; r < data.length; r++) {
      const user = {};
      keys.forEach((key, idx) => { user[key] = data[r][idx]; });
      
      foundIds.push(user.USR_ID);
      
      const sheetId = String(user.USR_ID).trim();
      const searchId = String(usrId).trim();
      
      if (sheetId === searchId) {
        targetRow = r + 6;
        username = user.USR_Username;
        break;
      }
    }
    
    if (targetRow === -1) {
      return { 
        success: false, 
        error: `مستخدم غير موجود. البحث عن: "${usrId}". موجود في الشيت: ${foundIds.join(', ')}`
      };
    }
    
    // Generate new password
    const newPassword = generateTempPassword_();
    const salt = generateSalt_();
    const hash = hashPassword_(newPassword, salt);
    
    // Find columns (check if they exist)
    const hashCol = keys.indexOf('USR_PasswordHash') + 1;
    const saltCol = keys.indexOf('USR_PasswordSalt') + 1;
    const forceCol = keys.indexOf('USR_ForcePwdChange') + 1;
    const pwdChangeCol = keys.indexOf('Last_Pwd_Change_At') + 1;
    const updatedAtCol = keys.indexOf('Updated_At') + 1;
    const updatedByCol = keys.indexOf('Updated_By') + 1;
    
    const now = new Date();
    const actor = Session.getActiveUser().getEmail() || 'SYSTEM';
    
    // Update password columns (only if they exist)
    if (hashCol > 0) usersSheet.getRange(targetRow, hashCol).setValue(hash);
    if (saltCol > 0) usersSheet.getRange(targetRow, saltCol).setValue(salt);
    if (forceCol > 0) usersSheet.getRange(targetRow, forceCol).setValue(forcePwdChange ? 'TRUE' : 'FALSE');
    if (pwdChangeCol > 0) usersSheet.getRange(targetRow, pwdChangeCol).setValue(now);
    if (updatedAtCol > 0) usersSheet.getRange(targetRow, updatedAtCol).setValue(now);
    if (updatedByCol > 0) usersSheet.getRange(targetRow, updatedByCol).setValue(actor);
    
    // End all active sessions
    endAllUserSessions_(usrId);
    
    // Send password email
    const emailCol = keys.indexOf('USR_Email') + 1;
    if (emailCol > 0) {
      const email = usersSheet.getRange(targetRow, emailCol).getValue();
      if (email) {
        try {
          MailApp.sendEmail({
            to: email,
            subject: 'نظام نجارة ERP - إعادة تعيين كلمة المرور',
            body: `مرحباً ${username},\n\nتم إعادة تعيين كلمة المرور الخاصة بك.\n\nاسم المستخدم: ${username}\nكلمة المرور الجديدة: ${newPassword}\n\nيرجى تسجيل الدخول وتغيير كلمة المرور فوراً.\n\nمع تحيات,\nفريق نظام نجارة ERP`
          });
        } catch (emailError) {
          console.error('[resetUserPassword] Email send failed:', emailError.message);
        }
      }
    }
    
    // Log audit
    logAudit_('PWD_RESET', 'SYS', 'Users', 'User', usrId, 'SUCCESS', 'INFO', actor, `Password reset for user: ${username}`, '', '');
    
    return {
      success: true,
      tempPassword: newPassword,
      username: username,
      message: `تم إعادة تعيين كلمة المرور وإرسالها للبريد الإلكتروني`
    };
    
  } catch (e) {
    console.error('[resetUserPassword] Error:', e.message);
    return { success: false, error: 'حدث خطأ في النظام: ' + e.message };
  }
}

// =============================================================================
// FORGOT PASSWORD RECOVERY (PUBLIC - FROM LOGIN PAGE)
// =============================================================================

/**
 * 1.2.1 Forgot Password Recovery
 * Handles request from Login Page -> Finds User by Email -> Triggers Reset
 * @param {string} email - User's email address
 * @returns {Object} {success, message}
 */
function requestPasswordReset(email) {
  const actor = 'SYSTEM_RECOVERY';
  
  try {
    console.log('[requestPasswordReset] Request for email:', email);
    
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    
    if (!usersSheet) {
      throw new Error('SYS_Users sheet not found');
    }
    
    const keys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const lastRow = usersSheet.getLastRow();
    
    if (lastRow < 6) {
      // No users exist - return generic message for security
      console.log('[requestPasswordReset] No users in sheet');
      return { 
        success: false, 
        message: 'إذا كان البريد الإلكتروني مسجلاً، فسيتم إرسال التعليمات إليه.' 
      };
    }
    
    const data = usersSheet.getRange(6, 1, lastRow - 5, usersSheet.getLastColumn()).getValues();
    
    // Find USR_Email column
    const emailColIndex = keys.indexOf('USR_Email');
    const usrIdColIndex = keys.indexOf('USR_ID');
    
    if (emailColIndex === -1 || usrIdColIndex === -1) {
      throw new Error('Required columns not found in schema');
    }
    
    // Search for user by email (case-insensitive)
    let foundUserId = null;
    const searchEmail = String(email).trim().toLowerCase();
    
    for (let r = 0; r < data.length; r++) {
      const rowEmail = String(data[r][emailColIndex] || '').trim().toLowerCase();
      
      if (rowEmail === searchEmail) {
        foundUserId = data[r][usrIdColIndex];
        console.log('[requestPassword Reset] Found user:', foundUserId);
        break;
      }
    }
    
    if (!foundUserId) {
      // Security: Generic message to prevent email enumeration
      console.log('[requestPasswordReset] Email not found:', email);
      return { 
        success: false, 
        message: 'إذا كان البريد الإلكتروني مسجلاً، فسيتم إرسال التعليمات إليه.' 
      };
    }

    // Reuse existing Admin Reset Logic with forcePwdChange = true
    console.log('[requestPasswordReset] Calling resetUserPassword for:', foundUserId);
    const result = resetUserPassword(foundUserId, true);

    if (result.success) {
      // Log audit
      logAudit_('PWD_RECOVERY', 'SYS', 'Users', 'User', foundUserId, 'SUCCESS', 'INFO', actor, `Password recovery request from login page for email: ${email}`, '', '');
      
      return { 
        success: true, 
        message: 'تم إرسال كلمة المرور الجديدة إلى بريدك الإلكتروني.' 
      };
    } else {
      throw new Error(result.error || 'Reset failed');
    }

  } catch (e) {
    console.error('[requestPasswordReset] Error:', e.message);
    logAudit_('PWD_RECOVERY', 'SYS', 'Users', 'Unknown', '', 'FAILURE', 'ERROR', actor, `Password recovery failed: ${e.message}`, '', '');
    
    return { 
      success: false, 
      message: 'حدث خطأ أثناء المعالجة. يرجى المحاولة لاحقاً.' 
    };
  }
}

// =============================================================================
// SELF-REGISTRATION FROM LOGIN PAGE (TIER 1.2.2)
// =============================================================================

/**
 * 1.2.2 Self-Registration (Login Page)
 * Validates Email against HRM -> Creates SYS_User -> Sends Credentials
 * @param {string} email - User's work email
 * @returns {Object} {success, message}
 */
function registerNewUser(email) {
  const actor = 'SYSTEM_REGISTRATION';
  
  try {
    console.log('[registerNewUser] Request for email:', email);
    
    const ss = SpreadsheetApp.openById(SHEET_ID);
    
    // ====================================================================
    // 1. CHECK FOR EXISTING USER (Avoid Duplicates)
    // ====================================================================
    const usersSheet = ss.getSheetByName('SYS_Users');
    if (!usersSheet) throw new Error('SYS_Users sheet not found');
    
    const usersKeys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const emailColIdx = usersKeys.indexOf('USR_Email');
    
    if (emailColIdx === -1) throw new Error('USR_Email column not found in schema');
    
    const usersLastRow = usersSheet.getLastRow();
    if (usersLastRow >= 6) {
      const usersData = usersSheet.getRange(6, 1, usersLastRow - 5, usersSheet.getLastColumn()).getValues();
      const userExists = usersData.some(row => 
        String(row[emailColIdx] || '').trim().toLowerCase() === String(email).trim().toLowerCase()
      );
      
      if (userExists) {
        console.log('[registerNewUser] Email already registered');
        return { 
          success: false, 
          message: 'هذا البريد الإلكتروني مسجل بالفعل. يرجى استخدام "نسيت كلمة المرور".' 
        };
      }
    }

    // ====================================================================
    // 2. VALIDATE AGAINST HR RECORDS
    // ====================================================================
    const hrmSheet = ss.getSheetByName('HRM_Employees');
    if (!hrmSheet) throw new Error('HRM_Employees sheet not found');
    
    const hrmKeys = hrmSheet.getRange(1, 1, 1, hrmSheet.getLastColumn()).getValues()[0];
    const hrmLastRow = hrmSheet.getLastRow();
    
    if (hrmLastRow < 6) {
      return { 
        success: false, 
        message: 'لا توجد سجلات موظفين في النظام.' 
      };
    }
    
    const hrmData = hrmSheet.getRange(6, 1, hrmLastRow - 5, hrmSheet.getLastColumn()).getValues();
    
    // Find column indices
    const hrmEmailIdx = hrmKeys.indexOf('EMP_Email');
    const empIdIdx = hrmKeys.indexOf('EMP_ID');
    const empNameEnIdx = hrmKeys.indexOf('EMP_Name_EN');
    const empNameArIdx = hrmKeys.indexOf('EMP_Name_AR');
    const empMobIdx = hrmKeys.indexOf('EMP_Mob_Main');
    
    if (hrmEmailIdx === -1) throw new Error('EMP_Email column not found in HRM schema');
    
    let employee = null;
    const searchEmail = String(email).trim().toLowerCase();
    
    for (let r = 0; r < hrmData.length; r++) {
      const rowEmail = String(hrmData[r][hrmEmailIdx] || '').trim().toLowerCase();
      if (rowEmail === searchEmail) {
        employee = {
          EMP_ID: hrmData[r][empIdIdx],
          EMP_Name_EN: hrmData[r][empNameEnIdx],
          EMP_Name_AR: hrmData[r][empNameArIdx],
          EMP_Email: hrmData[r][hrmEmailIdx],
          EMP_Mob_Main: hrmData[r][empMobIdx]
        };
        console.log('[registerNewUser] Found employee:', employee.EMP_ID);
        break;
      }
    }

    if (!employee) {
      console.log('[registerNewUser] Email not found in HR records');
      return { 
        success: false, 
        message: 'عفواً، هذا البريد غير مسجل في ملفات الموظفين (HR). يرجى مراجعة الإدارة.' 
      };
    }

    // ====================================================================
    // 3. GENERATE USER DATA
    // ====================================================================
    
    // Generate USR_ID
    const newUsrId = calculateNextUserId_(usersSheet);
    
    // Auto-generate Username (Email prefix)
    const username = String(email).split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '');
    
    // Generate Temporary Password
    const tempPassword = 'Pass@' + Math.random().toString(36).slice(-6);
    const salt = generateSalt_();
    const hash = hashPassword_(tempPassword, salt);
    
    const now = new Date();

    // ====================================================================
    // 4. CONSTRUCT ROW (25 Columns matching SYS_Users schema)
    // ====================================================================
    const newRow = [
      newUsrId,                        // 0: USR_ID
      employee.EMP_ID,                 // 1: EMP_ID
      employee.EMP_Name_AR,            // 2: EMP_Search_Display
      employee.EMP_Name_AR,            // 3: EMP_Name_AR
      employee.EMP_Name_EN,            // 4: EMP_Name_EN
      username,                        // 5: USR_Username
      hash,                            // 6: USR_PasswordHash
      salt,                            // 7: USR_PasswordSalt
      employee.EMP_Email,              // 8: USR_Email
      employee.EMP_Mob_Main || '',     // 9: USR_Mob_Main
      '',                              // 10: ROLE_ID (EMPTY = No Permissions)
      'ACTIVE',                        // 11: USR_Status
      'TRUE',                          // 12: USR_ForcePwdChange
      'TRUE',                          // 13: USR_EmailVerified
      '',                              // 14: USR_LastLoginAt
      '',                              // 15: USR_LastLoginIP
      '',                              // 16: USR_LastDevice
      0,                               // 17: USR_FailedLoginCnt
      '',                              // 18: USR_LockUntil
      '',                              // 19: USR_Reset_LastAt
      '',                              // 20: USR_Notes
      now,                             // 21: Created_At
      actor,                           // 22: Created_By
      '',                              // 23: Updated_At
      ''                               // 24: Updated_By
    ];

    // Append to SYS_Users
    usersSheet.appendRow(newRow);
    
    console.log('[registerNewUser] User created:', newUsrId);

    // ====================================================================
    // 5. SEND WELCOME EMAIL
    // ====================================================================
    try {
      MailApp.sendEmail({
        to: employee.EMP_Email,
        subject: 'تفعيل حساب نظام نجارة (Nijjara ERP)',
        body: `مرحباً ${employee.EMP_Name_AR},\n\nتم إنشاء حسابك بنجاح في نظام نجارة.\n\nبيانات الدخول:\n---------------------------\nاسم المستخدم: ${username}\nكلمة المرور المؤقتة: ${tempPassword}\n---------------------------\n\nيُرجى تسجيل الدخول وتغيير كلمة المرور فوراً.\n\nملاحظة: لن تظهر لك أي قوائم حتى يقوم المشرف بتحديد صلاحيات (دور) لك.\n\nمع تحيات,\nفريق نظام نجارة ERP`
      });
      console.log('[registerNewUser] Welcome email sent');
    } catch (emailError) {
      console.error('[registerNewUser] Email send failed:', emailError.message);
    }

    // Log audit
    logAudit_('SELF_REGISTER', 'SYS', 'Users', 'User', newUsrId, 'SUCCESS', 'INFO', actor, `Self-registration from login page: ${email} -> ${newUsrId}`, '', '');

    return { 
      success: true, 
      message: 'تم إنشاء الحساب بنجاح! راجع بريدك الإلكتروني للحصول على كلمة المرور.' 
    };

  } catch (e) {
    console.error('[registerNewUser] Error:', e.message);
    logAudit_('SELF_REGISTER', 'SYS', 'Users', 'Unknown', '', 'FAILURE', 'ERROR', actor, `Registration failed: ${e.message}`, '', '');
    
    return { 
      success: false, 
      message: 'حدث خطأ فني: ' + e.message 
    };
  }
}

// =============================================================================
// CHANGE OWN PASSWORD (FOR FORCE PASSWORD CHANGE)
// =============================================================================

function changeOwnPassword(usrId, currentPassword, newPassword) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    
    const keys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const lastRow = usersSheet.getLastRow();
    const data = usersSheet.getRange(6, 1, lastRow - 5, usersSheet.getLastColumn()).getValues();
    
    let targetRow = -1;
    let currentHash = '';
    let currentSalt = '';
    
    // Find user
    for (let r = 0; r < data.length; r++) {
      const user = {};
      keys.forEach((key, idx) => { user[key] = data[r][idx]; });
      
      const sheetId = String(user.USR_ID).trim();
      const searchId = String(usrId).trim();
      
      if (sheetId === searchId) {
        targetRow = r + 6;
        currentHash = user.USR_PasswordHash;
        currentSalt = user.USR_PasswordSalt;
        break;
      }
    }
    
    if (targetRow === -1) {
      return { success: false, error: 'المستخدم غير موجود' };
    }
    
    // Verify current password
    const inputHash = hashPassword_(currentPassword, currentSalt);
    if (inputHash !== currentHash) {
      return { success: false, error: 'كلمة المرور الحالية غير صحيحة' };
    }
    
    // Generate new hash
    const newSalt = generateSalt_();
    const newHash = hashPassword_(newPassword, newSalt);
    
    // Update password
    const hashCol = keys.indexOf('USR_PasswordHash') + 1;
    const saltCol = keys.indexOf('USR_PasswordSalt') + 1;
    const forceCol = keys.indexOf('USR_ForcePwdChange') + 1;
    const pwdChangeCol = keys.indexOf('Last_Pwd_Change_At') + 1;
    const updatedAtCol = keys.indexOf('Updated_At') + 1;
    const updatedByCol = keys.indexOf('Updated_By') + 1;
    
    const now = new Date();
    const actor = Session.getActiveUser().getEmail() || 'SYSTEM';
    
    if (hashCol > 0) usersSheet.getRange(targetRow, hashCol).setValue(newHash);
    if (saltCol > 0) usersSheet.getRange(targetRow, saltCol).setValue(newSalt);
    if (forceCol > 0) usersSheet.getRange(targetRow, forceCol).setValue('FALSE');
    if (pwdChangeCol > 0) usersSheet.getRange(targetRow, pwdChangeCol).setValue(now);
    if (updatedAtCol > 0) usersSheet.getRange(targetRow, updatedAtCol).setValue(now);
    if (updatedByCol > 0) usersSheet.getRange(targetRow, updatedByCol).setValue(actor);
    
    // Log
    logInfo(usrId, 'PWD_CHANGE', 'changeOwnPassword', usrId, '', 'User changed own password');
    
    return { success: true, message: 'تم تغيير كلمة المرور بنجاح' };
    
  } catch (e) {
    console.error('[changeOwnPassword] Error:', e.message);
    return { success: false, error: 'حدث خطأ في النظام: ' + e.message };
  }
}

// =============================================================================
// STATUS TOGGLE
// =============================================================================

function toggleUserStatus(usrId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    
    const keys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const lastRow = usersSheet.getLastRow();
    
    const data = usersSheet.getRange(6, 1, lastRow - 5, usersSheet.getLastColumn()).getValues();
    
    let targetRow = -1;
    let currentStatus = '';
    let username = '';
    const foundIds = []; // Collect all IDs to debug
    
    for (let r = 0; r < data.length; r++) {
      const user = {};
      keys.forEach((key, idx) => { user[key] = data[r][idx]; });
      
      foundIds.push(user.USR_ID); // Track all IDs found
      
      // Try both exact match and trimmed match
      const sheetId = String(user.USR_ID).trim();
      const searchId = String(usrId).trim();
      
      if (sheetId === searchId) {
        targetRow = r + 6;
        currentStatus = user.USR_Status;
        username = user.USR_Username;
        break;
      }
    }
    
    if (targetRow === -1) {
      return { 
        success: false, 
        error: `مستخدم غير موجود. البحث عن: "${usrId}". موجود في الشيت: ${foundIds.join(', ')}`
      };
    }
    
    // Toggle status
    const newStatus = (currentStatus === 'ACTIVE') ? 'INACTIVE' : 'ACTIVE';
    
    const statusCol = keys.indexOf('USR_Status') + 1;
    const updatedAtCol = keys.indexOf('Updated_At') + 1;
    const updatedByCol = keys.indexOf('Updated_By') + 1;
    
    const now = new Date();
    const actor = Session.getActiveUser().getEmail() || 'SYSTEM';
    
    usersSheet.getRange(targetRow, statusCol).setValue(newStatus);
    usersSheet.getRange(targetRow, updatedAtCol).setValue(now);
    usersSheet.getRange(targetRow, updatedByCol).setValue(actor);
    
    // If deactivating, end all sessions
    if (newStatus === 'INACTIVE') {
      endAllUserSessions_(usrId);
    }
    
    // Log audit with full actor details
    const actorInfo = getActorInfo();
    const action = newStatus === 'ACTIVE' ? 'ACTIVATE_USER' : 'DEACTIVATE_USER';
    const changes = { oldStatus: currentStatus, newStatus: newStatus };
    logAudit(
      actorInfo.actorId,
      actorInfo.actorUsername,
      actorInfo.actorEmail,
      action,
      'SYS',
      'Users',
      usrId,
      `Changed user ${username} status from ${currentStatus} to ${newStatus}`,
      changes
    );
    
    return {
      success: true,
      newStatus: newStatus,
      message: newStatus === 'ACTIVE' ? 'تم تفعيل المستخدم' : 'تم إلغاء تفعيل المستخدم'
    };
    
  } catch (e) {
    console.error('[toggleUserStatus] Error:', e.message);
    return { success: false, error: 'حدث خطأ في النظام: ' + e.message };
  }
}

function endAllUserSessions_(usrId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sessSheet = ss.getSheetByName('SYS_Sessions');
    if (!sessSheet) return;
    
    const keys = sessSheet.getRange(1, 1, 1, sessSheet.getLastColumn()).getValues()[0];
    const lastRow = sessSheet.getLastRow();
    if (lastRow < 6) return;
    
    const data = sessSheet.getRange(6, 1, lastRow - 5, sessSheet.getLastColumn()).getValues();
    
    const usrIdCol = keys.indexOf('USR_ID');
    const statusCol = keys.indexOf('Session_Status');
    const logoutCol = keys.indexOf('Logout_At');
    
    for (let r = 0; r < data.length; r++) {
      if (data[r][usrIdCol] === usrId && data[r][statusCol] === 'ACTIVE') {
        const rowNum = r + 6;
        sessSheet.getRange(rowNum, statusCol + 1).setValue('ENDED_BY_ADMIN');
        sessSheet.getRange(rowNum, logoutCol + 1).setValue(new Date());
      }
    }
  } catch (e) {
    console.error('[endAllUserSessions_] Error:', e.message);
  }
}

// =============================================================================
// HELPER FUNCTIONS
// =============================================================================

function getAvailableEmployees() {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const empsSheet = ss.getSheetByName('HRM_Employees');
    const usersSheet = ss.getSheetByName('SYS_Users');
    
    const empKeys = empsSheet.getRange(1, 1, 1, empsSheet.getLastColumn()).getValues()[0];
    const empData = empsSheet.getRange(6, 1, empsSheet.getLastRow() - 5, empsSheet.getLastColumn()).getValues();
    
    // Get existing user employee IDs
    const userKeys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const userData = usersSheet.getRange(6, 1, usersSheet.getLastRow() - 5, usersSheet.getLastColumn()).getValues();
    const empIdCol = userKeys.indexOf('EMP_ID');
    const usedEmpIds = userData.map(row => row[empIdCol]);
    
    // Filter available employees
    const available = [];
    empData.forEach(row => {
      const emp = {};
      empKeys.forEach((key, idx) => { emp[key] = row[idx]; });
      
      if (!usedEmpIds.includes(emp.EMP_ID)) {
        available.push({
          EMP_ID: emp.EMP_ID,
          EMP_Name_AR: emp.EMP_Name_AR,
          EMP_Name_EN: emp.EMP_Name_EN,
          Job_Title: emp.Job_Title,
          USR_Email: emp.EMP_Email,
          USR_Mob_Main: emp.EMP_Mob_Main,
        });
      }
    });
    
    return available;
    
  } catch (e) {
    console.error('[getAvailableEmployees] Error:', e.message);
    return [];
  }
}

function getRoles() {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const rolesSheet = ss.getSheetByName('SYS_Roles');
    
    const keys = rolesSheet.getRange(1, 1, 1, rolesSheet.getLastColumn()).getValues()[0];
    const lastRow = rolesSheet.getLastRow();
    
    console.log('[getRoles] Last row:', lastRow);
    
    if (lastRow < 6) {
      console.log('[getRoles] No data rows');
      return [];
    }
    
    const data = rolesSheet.getRange(6, 1, lastRow - 5, rolesSheet.getLastColumn()).getValues();
    console.log('[getRoles] Data rows:', data.length);
    
    const roles = [];
    data.forEach(row => {
      const role = {};
      keys.forEach((key, idx) => { role[key] = row[idx]; });
      
      // Check if ROLE_ID exists (not empty)
      if (role.ROLE_ID) {
        roles.push({
          ROLE_ID: role.ROLE_ID,
          ROLE_Name_AR: role.ROLE_Name_AR || '',
          ROLE_Name_EN: role.ROLE_Name_EN || ''
        });
      }
    });
    
    console.log('[getRoles] Returning', roles.length, 'roles');
    return roles;
    
  } catch (e) {
    console.error('[getRoles] Error:', e.message);
    return [];
  }
}

// =============================================================================
// USER 360 VIEW FUNCTIONS
// =============================================================================

function getUserSessions(usrId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sessSheet = ss.getSheetByName('SYS_Sessions');
    
    if (!sessSheet) {
      console.error('[getUserSessions] SYS_Sessions sheet not found');
      return [];
    }
    
    const keys = sessSheet.getRange(1, 1, 1, sessSheet.getLastColumn()).getValues()[0];
    const lastRow = sessSheet.getLastRow();
    
    if (lastRow < 6) return [];
    
    const data = sessSheet.getRange(6, 1, lastRow - 5, sessSheet.getLastColumn()).getValues();
    
    console.log('[getUserSessions] Looking for USR_ID:', usrId);
    console.log('[getUserSessions] Total rows:', data.length);
    
    const sessions = [];
    data.forEach(row => {
      const session = {};
      keys.forEach((key, idx) => { session[key] = row[idx]; });
      
      console.log('[getUserSessions] Checking session USR_ID:', session.USR_ID, 'against', usrId);
      
      // Filter by user ID (with trimming for safety)
      const sessionUsrId = String(session.USR_ID || '').trim();
      const searchUsrId = String(usrId || '').trim();
      
      if (sessionUsrId === searchUsrId) {
        // CRITICAL FIX: Convert Date objects to strings for Apps Script serialization
        if (session.Login_At instanceof Date) session.Login_At = session.Login_At.toISOString();
        if (session.Last_Seen_At instanceof Date) session.Last_Seen_At = session.Last_Seen_At.toISOString();
        if (session.Logout_At instanceof Date) session.Logout_At = session.Logout_At.toISOString();
        if (session.Created_At instanceof Date) session.Created_At = session.Created_At.toISOString();
        
        sessions.push(session);
        console.log('[getUserSessions] MATCH FOUND!');
      }
    });
    
    console.log('[getUserSessions] Returning', sessions.length, 'sessions');
    
    // Add debug info for frontend
    if (sessions.length === 0) {
      console.log('[getUserSessions] DEBUG: No matches found');
      console.log('[getUserSessions] DEBUG: Total rows scanned:', data.length);
      console.log('[getUserSessions] DEBUG: Looking for USR_ID:', usrId);
      console.log('[getUserSessions] DEBUG: First row USR_ID:', data[0] ? String(data[0][keys.indexOf('USR_ID')]).trim() : 'NO DATA');
    }
    
    // Sort by login time (newest first)
    sessions.sort((a, b) => {
      const dateA = new Date(a.Login_At || 0);  // ← FIXED: was SESS_LoginAt
      const dateB = new Date(b.Login_At || 0);  // ← FIXED: was SESS_LoginAt
      return dateB - dateA;
    });
    
    return sessions;
    
  } catch (e) {
    console.error('[getUserSessions] Error:', e.message);
    return [];
  }
}

function getUserAuditLogs(usrId) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const auditSheet = ss.getSheetByName('SYS_AuditLogs');
    
    if (!auditSheet) {
      console.error('[getUserAuditLogs] SYS_AuditLogs sheet not found');
      return [];
    }
    
    const keys = auditSheet.getRange(1, 1, 1, auditSheet.getLastColumn()).getValues()[0];
    const lastRow = auditSheet.getLastRow();
    
    if (lastRow < 2) return [];
    
    const data = auditSheet.getRange(2, 1, lastRow - 1, auditSheet.getLastColumn()).getValues();
    
    console.log('[getUserAuditLogs] Looking for Actor_USR_ID:', usrId);
    console.log('[getUserAuditLogs] Total rows:', data.length);
    
    const logs = [];
    data.forEach(row => {
      const log = {};
      keys.forEach((key, idx) => { log[key] = row[idx]; });
      
      console.log('[getUserAuditLogs] Checking log Actor_USR_ID:', log.Actor_USR_ID, 'against', usrId);
      
      // Filter by actor USR_ID (with trimming for safety)
      const logUsrId = String(log.Actor_USR_ID || '').trim();
      const searchUsrId = String(usrId || '').trim();
      
      if (logUsrId === searchUsrId) {
        // CRITICAL FIX: Convert Date objects to strings for Apps Script serialization
        if (log.Event_At instanceof Date) log.Event_At = log.Event_At.toISOString();
        if (log.Created_At instanceof Date) log.Created_At = log.Created_At.toISOString();
        
        logs.push(log);
        console.log('[getUserAuditLogs] MATCH FOUND!');
      }
    });
    
    console.log('[getUserAuditLogs] Returning', logs.length, 'logs');
    
    // Sort by timestamp (newest first)
    logs.sort((a, b) => {
      const dateA = new Date(a.Event_At || 0);  // ← FIXED: was LOG_Timestamp
      const dateB = new Date(b.Event_At || 0);  // ← FIXED: was LOG_Timestamp
      return dateB - dateA;
    });
    
    return logs;
    
  } catch (e) {
    console.error('[getUserAuditLogs] Error:', e.message);
    return [];
  }
}
// =============================================================================
// USER MANAGEMENT FUNCTIONS - TO BE ADDED TO Code.js (After line 2227)
// =============================================================================

/**
 * Get Form Configuration for SYS_Users (5-Row Schema)
 * COPIED from getFormConfiguration() but adapted for SYS_Users
 */
function getUserFormConfiguration() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    logDebug(actor, 'FUNC_START', 'getUserFormConfiguration', '', '', 'Begin 5-row schema fetch for SYS_Users');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('SYS_Users');
    if (!sheet) throw new Error('SYS_Users sheet not found');

    const lastCol = sheet.getLastColumn();
    if (lastCol < 1) return { uniqueTabs: [], fields: [], dropdowns: {}, nextId: 'USR-001', visibleColumns: [] };

    // 5-Row Schema
    const schemaRange = sheet.getRange(1, 1, 5, lastCol).getValues();
    const keys = schemaRange[0];
    const labels = schemaRange[1];
    const tabs = schemaRange[2];
    const typeRules = schemaRange[3];
    const visibility = schemaRange[4];

    const fields = [];
    const tabsSet = new Set();
    const dropdownKeysToFetch = new Set();
    const visibleColumns = [];
    let needsAutoId = false;

    for (let c = 0; c < lastCol; c++) {
      const key = keys[c];
      if (!key) continue;

      // Skip system auto-fill columns
      const systemFields = ['Created_At', 'Created_By', 'Updated_At', 'Updated_By', 
                           'Last_Login_At', 'Last_Pwd_Change_At', 'USR_PasswordHash', 'USR_PasswordSalt'];
      if (systemFields.includes(key)) continue;

      const rawType = String(typeRules[c] || 'String');
      const vis = String(visibility[c] || 'SHOW').toUpperCase();
      const tabName = tabs[c] || 'عام';
      const label = labels[c] || key;

      const parsed = parseTypeRules(rawType);

      // Check for AutoG.USR (Auto-Generate User ID)
      if (rawType.startsWith('AutoG.USR')) {
        needsAutoId = true;
      }

      // Collect dropdown keys
      if (parsed.baseType.startsWith('Dropdown|')) {
        dropdownKeysToFetch.add(parsed.baseType.split('|')[1]);
      }

      // Track visible columns for grid
      if (vis === 'SHOW') {
        visibleColumns.push({ key: key, label: label });
      }

      tabsSet.add(tabName);

      fields.push({
        key: key,
        label: label,
        tab: tabName,
        type: parsed.baseType,
        isLocked: parsed.isLocked,
        isRequired: parsed.isRequired,
        visibility: vis
      });
    }

    // Fetch Dropdowns
    const dropdowns = {};
    if (dropdownKeysToFetch.size > 0) {
      const ddSheet = ss.getSheetByName(DROPDOWN_TAB_NAME);
      if (ddSheet) {
        const ddData = ddSheet.getDataRange().getValues();
        for (let r = 1; r < ddData.length; r++) {
          const dKey = ddData[r][0];
          const dVal = ddData[r][2];
          if (dropdownKeysToFetch.has(dKey)) {
            if (!dropdowns[dKey]) dropdowns[dKey] = [];
            if (dVal) dropdowns[dKey].push(dVal);
          }
        }
      }
    }

    // Calculate nextId
    let nextId = 'USR-001';
    if (needsAutoId) {
      nextId = calculateNextUserId_(sheet);
    }

    logDebug(actor, 'FUNC_END', 'getUserFormConfiguration', '', '', 
      `Loaded ${fields.length} fields, nextId: ${nextId}`);

    return {
      uniqueTabs: Array.from(tabsSet),
      fields: fields,
      dropdowns: dropdowns,
      nextId: nextId,
      visibleColumns: visibleColumns
    };

  } catch (e) {
    logError(actor, 'SYSTEM_ERR', 'getUserFormConfiguration', '', '', e.message);
    throw e;
  }
}

/**
 * Calculate next USR_ID
 */
function calculateNextUserId_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 6) return 'USR-001';

  const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
  let maxNum = 0;

  idColumn.forEach(id => {
    if (id && typeof id === 'string') {
      const match = id.match(/USR-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  });

  return 'USR-' + String(maxNum + 1).padStart(3, '0');
}

/**
 * Get User By ID
 * COPIED from getEmployeeById() but adapted for SYS_Users
 */
function getUserById(usrId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  
  try {
    console.log(`[Backend] getUserById called for: ${usrId}`);
    
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('SYS_Users');
    if (!sheet) throw new Error('SYS_Users sheet not found');
    
    const keys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, sheet.getLastColumn()).getValues()[0];
    const lastRow = sheet.getLastRow();
    
    if (lastRow < 6) {
      console.log('[Backend] No data rows found');
      return null;
    }
    
    const data = sheet.getRange(6, 1, lastRow - 5, sheet.getLastColumn()).getValues();
    
    for (let r = 0; r < data.length; r++) {
      if (String(data[r][0]) === String(usrId)) {
        console.log(`[Backend] User found at row ${r + 6}`);
        const user = {};
        keys.forEach((key, idx) => {
          if (key) {
            let val = data[r][idx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            user[key] = val;
            user[`_label_${key}`] = labels[idx] || key;
          }
        });
        
        // Log audit
        logAudit_(
          'VIEW',
          'SYS',
          'Users',
          'User',
          usrId,
          'SUCCESS',
          'INFO',
          actor,
          `Viewed user: ${user.USR_Username || usrId}`,
          '',
          ''
        );
        
        return user;
      }
    }
    
    console.log('[Backend] User not found');
    return null;
    
  } catch (e) {
    console.error('[getUserById] Error:', e.message);
    return null;
  }
}

/**
 * Create System User from Employee Data
 * formData contains: EMP_ID, ROLE_ID, USR_ForcePwdChange
 */
function createSystemUser(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    logInfo(actor, 'FUNC_START', 'createSystemUser', '', '', 'Creating system user from employee');

    // Validate required fields
    if (!formData.EMP_ID) throw new Error('EMP_ID is required');
    if (!formData.ROLE_ID) throw new Error('ROLE_ID is required');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const usersSheet = ss.getSheetByName('SYS_Users');
    const empsSheet = ss.getSheetByName('HRM_Employees');
    
    if (!usersSheet) throw new Error('SYS_Users sheet not found');
    if (!empsSheet) throw new Error('HRM_Employees sheet not found');

    // Fetch employee data
    const empKeys = empsSheet.getRange(1, 1, 1, empsSheet.getLastColumn()).getValues()[0];
    const empData = empsSheet.getRange(6, 1, empsSheet.getLastRow() - 5, empsSheet.getLastColumn()).getValues();
    
    let employee = null;
    for (let r = 0; r < empData.length; r++) {
      if (String(empData[r][0]) === String(formData.EMP_ID)) {
        employee = {};
        empKeys.forEach((key, idx) => { employee[key] = empData[r][idx]; });
        break;
      }
    }
    
    if (!employee) throw new Error('Employee not found');

    // Generate USR_ID
    const actualNextId = calculateNextUserId_(usersSheet);
    
    // Auto-generate username (from email or emp name)
    let username = formData.USR_Username;
    if (!username) {
      const email = employee.USR_Email || employee.Email || '';
      username = email.split('@')[0] || employee.EMP_Name_EN?.toLowerCase().replace(/\s+/g, '.') || actualNextId;
    }

    // Generate temporary password
    const tempPassword = 'Pass@' + Math.random().toString(36).slice(-6);
    const salt = generateSalt_();
    const hashedPassword = hashPassword_(tempPassword, salt);

    // Build user row
    const headerKeys = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
    const newRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key) => {
      if (key === 'USR_ID') {
        newRow.push(actualNextId);
      } else if (key === 'EMP_ID') {
        newRow.push(formData.EMP_ID);
      } else if (key === 'USR_Username') {
        newRow.push(username);
      } else if (key === 'USR_PasswordHash') {
        newRow.push(hashedPassword);
      } else if (key === 'USR_PasswordSalt') {
        newRow.push(salt);
      } else if (key === 'ROLE_ID') {
        newRow.push(formData.ROLE_ID);
      } else if (key === 'USR_Status') {
        newRow.push('ACTIVE');
      } else if (key === 'USR_ForcePwdChange') {
        newRow.push(formData.USR_ForcePwdChange === true || formData.USR_ForcePwdChange === 'TRUE' ? 'TRUE' : 'FALSE');
      } else if (key === 'USR_Email') {
        newRow.push(employee.USR_Email || employee.Email || '');
      } else if (key === 'Created_At') {
        newRow.push(timestamp);
      } else if (key === 'Created_By') {
        newRow.push(actor);
      } else if (key === 'Updated_At' || key === 'Updated_By') {
        newRow.push('');
      } else {
        newRow.push('');
      }
    });

    usersSheet.appendRow(newRow);
    logInfo(actor, 'FUNC_END', 'createSystemUser', actualNextId, '', 'User created successfully');

    // Send password email
    const empEmail = employee.USR_Email || employee.Email || '';
    if (empEmail) {
      try {
        MailApp.sendEmail({
          to: empEmail,
          subject: 'نظام نجارة ERP - حساب جديد',
          body: `مرحباً,\n\nتم إنشاء حساب لك في نظام نجارة ERP.\n\nاسم المستخدم: ${username}\nكلمة المرور المؤقتة: ${tempPassword}\n\nيرجى تسجيل الدخول وتغيير كلمة المرور فوراً.\n\nرابط النظام: ${ScriptApp.getService().getUrl()}\n\nمع تحيات,\nفريق نظام نجارة ERP`
        });
      } catch (emailError) {
        console.error('[createSystemUser] Email send failed:', emailError.message);
      }
    }

    // Audit log
    logAudit_(
      'CREATE',
      'SYS',
      'Users',
      'User',
      actualNextId,
      'SUCCESS',
      'INFO',
      actor,
      `Created user: ${username} from employee ${formData.EMP_ID}`,
      '',
      JSON.stringify({empId: formData.EMP_ID, role: formData.ROLE_ID})
    );

    return { 
      success: true, 
      message: empEmail ? 'تم إنشاء المستخدم وإرسال البيانات للبريد الإلكتروني' : 'تم إنشاء المستخدم بنجاح',
      id: actualNextId,
      username: username,
      tempPassword: tempPassword  // IMPORTANT: Return to show admin
    };

  } catch (e) {
    logError(actor, 'CREATE_USER_ERR', 'createSystemUser', '', '', e.message);
    
    logAudit_(
      'CREATE',
      'SYS',
      'Users',
      'User',
      '',
      'FAILURE',
      'ERROR',
      actor,
      `Failed to create user: ${e.message}`,
      '',
      ''
    );
    
    throw e;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Update User (Only safe fields: Role, Force Password Change)
 */
function updateUser(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const usrId = formData.USR_ID;
    logInfo(actor, 'FUNC_START', 'updateUser', usrId, '', 'Processing user update');

    if (!usrId) throw new Error('USR_ID is required for update');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('SYS_Users');
    if (!sheet) throw new Error('SYS_Users sheet not found');

    const lastRow = sheet.getLastRow();
    if (lastRow < 6) throw new Error('لا توجد بيانات للتحديث');

    const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    let targetRowIndex = -1;
    for (let i = 0; i < idColumn.length; i++) {
      if (String(idColumn[i]) === String(usrId)) { targetRowIndex = i; break; }
    }

    if (targetRowIndex === -1) throw new Error('المستخدم غير موجود');

    const actualRow = targetRowIndex + 6;
    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const existingRow = sheet.getRange(actualRow, 1, 1, sheet.getLastColumn()).getValues()[0];
    const updatedRow = [];
    const timestamp = new Date();

    // Only allow updating specific fields
    const allowedFields = ['ROLE_ID', 'USR_ForcePwdChange', 'USR_Status'];
    const systemColumns = ['USR_ID', 'EMP_ID', 'USR_Username', 'USR_PasswordHash', 'USR_PasswordSalt', 
                          'Created_At', 'Created_By', 'Last_Login_At', 'Last_Pwd_Change_At'];

    headerKeys.forEach((key, idx) => {
      if (systemColumns.includes(key)) {
        updatedRow.push(existingRow[idx]);
      } else if (key === 'Updated_At') {
        updatedRow.push(timestamp);
      } else if (key === 'Updated_By') {
        updatedRow.push(actor);
      } else if (allowedFields.includes(key) && formData[key] !== undefined) {
        updatedRow.push(formData[key]);
      } else {
        updatedRow.push(existingRow[idx]);
      }
    });

    sheet.getRange(actualRow, 1, 1, updatedRow.length).setValues([updatedRow]);
    logInfo(actor, 'FUNC_END', 'updateUser', usrId, '', 'Updated successfully');

    // Audit log with diff
    const diffObj = {};
    headerKeys.forEach((key, idx) => {
      if (allowedFields.includes(key) && formData[key] !== undefined) {
        const before = String(existingRow[idx] || '').trim();
        const after = String(formData[key] || '').trim();
        if (before !== after) {
          diffObj[key] = {before: existingRow[idx], after: formData[key]};
        }
      }
    });
    
    logAudit_(
      'UPDATE',
      'SYS',
      'Users',
      'User',
      usrId,
      'SUCCESS',
      'INFO',
      actor,
      `Updated user: ${formData.USR_Username || usrId}`,
      JSON.stringify(diffObj),
      JSON.stringify({fieldsChanged: Object.keys(diffObj).length})
    );

    return { success: true, message: 'تم تحديث بيانات المستخدم بنجاح', id: usrId };

  } catch (e) {
    logError(actor, 'UPDATE_USER_ERR', 'updateUser', formData.USR_ID || '', '', e.message);
    
    logAudit_(
      'UPDATE',
      'SYS',
      'Users',
      'User',
      formData.USR_ID || '',
      'FAILURE',
      'ERROR',
      actor,
      `Failed to update user: ${e.message}`,
      '',
      ''
    );
    
    throw e;
  } finally {
    lock.releaseLock();
  }
}

const INDIRECT_EXPENSES_TAB_NAME = 'FIN_IndirectExpenses';

function getIndirectExpenseFormConfiguration() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    logDebug(actor, 'FUNC_START', 'getIndirectExpenseFormConfiguration', '', '', 'Begin 5-row schema fetch');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(INDIRECT_EXPENSES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${INDIRECT_EXPENSES_TAB_NAME} not found`);

    const lastCol = sheet.getLastColumn();
    if (lastCol < 1) return { uniqueTabs: [], fields: [], dropdowns: {}, nextId: 'IEXP-001', visibleColumns: [] };

    const schemaRange = sheet.getRange(1, 1, 5, lastCol).getValues();
    const keys = schemaRange[0];
    const labels = schemaRange[1];
    const tabs = schemaRange[2];
    const typeRules = schemaRange[3];
    const visibility = schemaRange[4];

    const fields = [];
    const tabsSet = new Set();
    const dropdownKeysToFetch = new Set();
    const dynamicKeysToFetch = new Set();
    const visibleColumns = [];
    let needsAutoId = false;

    for (let c = 0; c < lastCol; c++) {
      const key = keys[c];
      if (!key) continue;

      const systemFields = ['Created_At', 'Created_By', 'Updated_At', 'Updated_By'];
      if (systemFields.includes(key)) continue;

      const rawType = String(typeRules[c] || 'String');
      const vis = String(visibility[c] || 'SHOW').toUpperCase();
      const tabName = tabs[c] || 'عام';
      const label = labels[c] || key;

      const parsed = parseTypeRules(rawType);

      if (rawType.startsWith('AutoG.IEXP')) {
        needsAutoId = true;
      }

      if (parsed.baseType.startsWith('Dropdown|')) {
        dropdownKeysToFetch.add(parsed.baseType.split('|')[1]);
      }

      if (parsed.baseType.startsWith('DynamicDD|')) {
        dynamicKeysToFetch.add(parsed.baseType.split('|')[1]);
      }

      if (vis === 'SHOW') {
        visibleColumns.push({ key: key, label: label });
      }

      tabsSet.add(tabName);

      fields.push({
        key: key,
        label: label,
        tab: tabName,
        type: parsed.baseType,
        isLocked: parsed.isLocked,
        isRequired: parsed.isRequired,
        visibility: vis
      });
    }

    const dropdowns = {};

    if (dropdownKeysToFetch.size > 0) {
      const ddSheet = ss.getSheetByName(DROPDOWN_TAB_NAME);
      if (ddSheet) {
        const ddData = ddSheet.getDataRange().getValues();
        for (let r = 1; r < ddData.length; r++) {
          const dKey = ddData[r][0];
          const dVal = ddData[r][2];
          if (dropdownKeysToFetch.has(dKey)) {
            if (!dropdowns[dKey]) dropdowns[dKey] = [];
            if (dVal) dropdowns[dKey].push(dVal);
          }
        }
      }
    }

    if (dropdownKeysToFetch.has('VAT_MODE') && (!dropdowns.VAT_MODE || dropdowns.VAT_MODE.length === 0)) {
      dropdowns.VAT_MODE = [VAT_MODE_EXCLUSIVE, VAT_MODE_INCLUSIVE];
    }

    if (dynamicKeysToFetch.size > 0) {
      dynamicKeysToFetch.forEach(ref => {
        dropdowns[ref] = fetchDynamicDropdownValues_(ss, ref);
      });
    }

    let nextId = 'IEXP-001';
    if (needsAutoId) {
      nextId = calculateNextIndirectExpenseId_(sheet);
    }

    return {
      uniqueTabs: Array.from(tabsSet),
      fields: fields,
      dropdowns: dropdowns,
      nextId: nextId,
      visibleColumns: visibleColumns
    };
  } catch (e) {
    logError(actor, 'SYSTEM_ERR', 'getIndirectExpenseFormConfiguration', '', '', e.message);
    throw e;
  }
}

function fetchDynamicDropdownValues_(ss, ref) {
  const parts = String(ref || '').split('.');
  if (parts.length < 2) return [];
  const tabName = parts[0];
  const colKey = parts.slice(1).join('.');

  const sheet = ss.getSheetByName(tabName);
  if (!sheet) return [];

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 6 || lastCol < 1) return [];

  const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const colIdx = keys.indexOf(colKey);
  if (colIdx === -1) return [];

  const values = sheet.getRange(6, colIdx + 1, lastRow - 5, 1).getValues().flat();
  const seen = new Set();
  const out = [];
  values.forEach(v => {
    const s = String(v || '').trim();
    if (!s) return;
    if (seen.has(s)) return;
    seen.add(s);
    out.push(s);
  });
  return out;
}

function calculateNextIndirectExpenseId_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 6) return 'IEXP-001';

  const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
  let maxNum = 0;

  idColumn.forEach(id => {
    if (id && typeof id === 'string') {
      const match = id.match(/IEXP-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  });

  return 'IEXP-' + String(maxNum + 1).padStart(3, '0');
}

function getIndirectExpenseData() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(INDIRECT_EXPENSES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${INDIRECT_EXPENSES_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastCol < 1) return { headers: {}, data: [], visibleKeys: [] };

    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, lastCol).getValues()[0];
    const visibility = sheet.getRange(5, 1, 1, lastCol).getValues()[0];

    const headers = {};
    const visibleKeys = [];

    keys.forEach((key, idx) => {
      if (key && String(visibility[idx]).toUpperCase() === 'SHOW') {
        headers[key] = labels[idx] || key;
        visibleKeys.push(key);
      }
    });

    const expenses = [];
    if (lastRow >= 6) {
      const dataRange = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
      dataRange.forEach(row => {
        const exp = {};
        keys.forEach((key, idx) => {
          if (key) {
            let val = row[idx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            exp[key] = (val !== null && val !== undefined) ? val : '';
          }
        });
        if (exp.Indirect_Exp_ID) expenses.push(exp);
      });
    }

    return { headers: headers, data: expenses, visibleKeys: visibleKeys };
  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getIndirectExpenseData', '', '', e.message);
    throw e;
  }
}

function getIndirectExpenseById(expId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(INDIRECT_EXPENSES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${INDIRECT_EXPENSES_TAB_NAME} not found`);

    const lastCol = sheet.getLastColumn();
    const keys = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const labels = sheet.getRange(2, 1, 1, lastCol).getValues()[0];
    const lastRow = sheet.getLastRow();
    if (lastRow < 6) return null;

    const data = sheet.getRange(6, 1, lastRow - 5, lastCol).getValues();
    for (let r = 0; r < data.length; r++) {
      if (String(data[r][0]) === String(expId)) {
        const exp = {};
        keys.forEach((key, idx) => {
          if (key) {
            let val = data[r][idx];
            if (val instanceof Date) {
              val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
            }
            exp[key] = val;
            exp[`_label_${key}`] = labels[idx] || key;
          }
        });

        logAudit_('VIEW', 'FIN', 'IndirectExpenses', 'IndirectExpense', expId, 'SUCCESS', 'INFO', actor, `Viewed indirect expense: ${expId}`, '', '');
        return exp;
      }
    }
    return null;
  } catch (e) {
    logError(actor, 'FETCH_ERR', 'getIndirectExpenseById', expId, '', e.message);
    throw e;
  }
}

function processIndirectExpenseSave(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(INDIRECT_EXPENSES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${INDIRECT_EXPENSES_TAB_NAME} not found`);

    const actualNextId = calculateNextIndirectExpenseId_(sheet);

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_(INDIRECT_EXPENSES_TAB_NAME, actualNextId, formData._attachments, actor);
    }

    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const newRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key) => {
      if (key === 'Indirect_Exp_ID') newRow.push(actualNextId);
      else if (key === 'Created_At') newRow.push(timestamp);
      else if (key === 'Created_By') newRow.push(actor);
      else if (key === 'Updated_At' || key === 'Updated_By') newRow.push('');
      else newRow.push(formData[key] !== undefined ? formData[key] : '');
    });

    sheet.appendRow(newRow);

    logAudit_('CREATE', 'FIN', 'IndirectExpenses', 'IndirectExpense', actualNextId, 'SUCCESS', 'INFO', actor, `Created indirect expense: ${actualNextId}`, '', '');

    return { success: true, message: 'تم إنشاء المصروف غير المباشر بنجاح', id: actualNextId };
  } catch (e) {
    logError(actor, 'SAVE_ERR', 'processIndirectExpenseSave', '', '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function processIndirectExpenseUpdate(formData) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000);
    const expId = formData.Indirect_Exp_ID;
    if (!expId) throw new Error('Indirect_Exp_ID is required');

    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(INDIRECT_EXPENSES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${INDIRECT_EXPENSES_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    if (lastRow < 6) throw new Error('لا توجد بيانات');

    const idColumn = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    let targetRowIndex = -1;
    for (let i = 0; i < idColumn.length; i++) {
      if (String(idColumn[i]) === String(expId)) { targetRowIndex = i; break; }
    }
    if (targetRowIndex === -1) throw new Error('المصروف غير موجود');

    if (formData._attachments && formData._attachments.length > 0) {
      saveToDocuments_(INDIRECT_EXPENSES_TAB_NAME, expId, formData._attachments, actor);
    }

    const actualRow = targetRowIndex + 6;
    const headerKeys = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const systemColumns = ['Indirect_Exp_ID', 'Created_At', 'Created_By'];
    const existingRow = sheet.getRange(actualRow, 1, 1, sheet.getLastColumn()).getValues()[0];
    const updatedRow = [];
    const timestamp = new Date();

    headerKeys.forEach((key, idx) => {
      if (systemColumns.includes(key)) {
        updatedRow.push(existingRow[idx]);
      } else if (key === 'Updated_At') {
        updatedRow.push(timestamp);
      } else if (key === 'Updated_By') {
        updatedRow.push(actor);
      } else {
        updatedRow.push(formData[key] !== undefined ? formData[key] : existingRow[idx]);
      }
    });

    sheet.getRange(actualRow, 1, 1, updatedRow.length).setValues([updatedRow]);

    logAudit_('UPDATE', 'FIN', 'IndirectExpenses', 'IndirectExpense', expId, 'SUCCESS', 'INFO', actor, `Updated indirect expense: ${expId}`, '', '');

    return { success: true, message: 'تم تحديث بيانات المصروف غير المباشر بنجاح', id: expId };
  } catch (e) {
    logError(actor, 'UPDATE_ERR', 'processIndirectExpenseUpdate', formData.Indirect_Exp_ID || '', '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function deleteIndirectExpense(expId) {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(INDIRECT_EXPENSES_TAB_NAME);
    if (!sheet) throw new Error(`Sheet ${INDIRECT_EXPENSES_TAB_NAME} not found`);

    const lastRow = sheet.getLastRow();
    if (lastRow < 6) throw new Error('لا توجد بيانات');

    const ids = sheet.getRange(6, 1, lastRow - 5, 1).getValues().flat();
    const rowIndex = ids.indexOf(expId);
    if (rowIndex === -1) throw new Error('المصروف غير موجود');

    sheet.deleteRow(rowIndex + 6);

    logAudit_('DELETE', 'FIN', 'IndirectExpenses', 'IndirectExpense', expId, 'SUCCESS', 'WARNING', actor, `Deleted indirect expense: ${expId}`, '', '');

    return { success: true, message: 'تم حذف المصروف غير المباشر بنجاح' };
  } catch (e) {
    logError(actor, 'DELETE_ERR', 'deleteIndirectExpense', expId, '', e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function getIndirectExpenseAttachments(expId) {
  try {
    return { success: true, attachments: getAttachmentsForEntity_(INDIRECT_EXPENSES_TAB_NAME, expId) };
  } catch (e) {
    return { success: true, attachments: [], error: e.message };
  }
}

// =============================================================================
// DIRECT EXPENSE POSTING
// =============================================================================

/**
 * Post a direct expense - creates FIN_Transaction record
 * @param {string} expenseId - Direct expense ID
 * @returns {Object} {success, txnId, message}
 */
function fin_direct_postExpense(expenseId) {
  const actor = Session.getActiveUser().getEmail() || 'SYSTEM';
  const lock = LockService.getScriptLock();
  
  try {
    lock.waitLock(15000);
    logInfo(actor, 'FIN_START', 'fin_direct_postExpense', expenseId, '', 'Posting direct expense');
    
    const ss = SpreadsheetApp.openById(SHEET_ID);
    
    // Get direct expense data
    const expSheet = ss.getSheetByName(FIN_DIRECT_EXP_TAB);
    const expKeys = expSheet.getRange(1, 1, 1, expSheet.getLastColumn()).getValues()[0];
    const expData = expSheet.getRange(6, 1, expSheet.getLastRow() - 5, expSheet.getLastColumn()).getValues();
    
    const expIdIdx = expKeys.indexOf('Expense_ID');
    const prjIdIdx = expKeys.indexOf('PRJ_ID');
    const dateIdx = expKeys.indexOf('Expense_Date');
    const grandTotalIdx = expKeys.indexOf('GrandTotal');
    const statusIdx = expKeys.indexOf('Status_ID');
    const linkedTxnIdx = expKeys.indexOf('Linked_TXN_ID');
    const categoryIdx = expKeys.indexOf('Category_ID');
    const subCategoryIdx = expKeys.indexOf('SubCategory_ID');
    const payMethodIdx = expKeys.indexOf('DEXP_Payment_Type');
    const payStatusIdx = expKeys.indexOf('DEXP_Payment_Status');
    
    let expRow = null;
    let expRowNum = -1;
    
    for (let r = 0; r < expData.length; r++) {
      if (String(expData[r][expIdIdx]).trim() === String(expenseId).trim()) {
        expRow = expData[r];
        expRowNum = r + 6;
        break;
      }
    }
    
    if (!expRow) throw new Error(`Direct expense ${expenseId} not found`);
    
    // Check if already posted
    if (expRow[statusIdx] === 'POSTED') {
      return { success: false, message: 'المصروف مرحل بالفعل' };
    }
    
    // Create transaction
    const txnPayload = {
      TXN_Date: expRow[dateIdx],
      TXN_Type_ID: 'EXPENSE',
      Amount: expRow[grandTotalIdx],
      Direction_ID: 'OUT',
      Exp_Class_ID: 'DIRECT',
      PRJ_ID: expRow[prjIdIdx],
      Category_ID: categoryIdx !== -1 ? expRow[categoryIdx] : '',
      SubCategory_ID: subCategoryIdx !== -1 ? expRow[subCategoryIdx] : '',
      Pay_Method_ID: expRow[payMethodIdx],
      Pay_Status_ID: expRow[payStatusIdx],
      Status_ID: 'POSTED',
      Alloc_Status_ID: 'COMPLETE',  // Direct expenses are fully allocated to their project
      Linked_Doc_Type: 'FIN_DirectExpenses',
      Linked_Doc_ID: expenseId,
      Notes: `Direct expense: ${expenseId}`
    };
    
    const txnResult = fin_txn_create(txnPayload);
    
    if (!txnResult.success) {
      throw new Error(txnResult.message);
    }
    
    // Update direct expense record
    if (statusIdx !== -1) expSheet.getRange(expRowNum, statusIdx + 1).setValue('POSTED');
    if (linkedTxnIdx !== -1) expSheet.getRange(expRowNum, linkedTxnIdx + 1).setValue(txnResult.txnId);
    
    // Update timestamps
    const updatedAtIdx = expKeys.indexOf('Updated_At');
    const updatedByIdx = expKeys.indexOf('Updated_By');
    if (updatedAtIdx !== -1) expSheet.getRange(expRowNum, updatedAtIdx + 1).setValue(new Date());
    if (updatedByIdx !== -1) expSheet.getRange(expRowNum, updatedByIdx + 1).setValue(actor);
    
    logInfo(actor, 'FIN_SUCCESS', 'fin_direct_postExpense', expenseId, '', `Created TXN: ${txnResult.txnId}`);
    logAudit_('POST_DIRECT', 'FIN', 'DirectExpenses', 'Expense', expenseId, 'SUCCESS', 'INFO', actor, `Posted direct expense, TXN: ${txnResult.txnId}`, '', '');
    
    return { success: true, txnId: txnResult.txnId, message: 'تم ترحيل المصروف بنجاح' };
    
  } catch (e) {
    logError(actor, 'FIN_POST_DIRECT_ERR', 'fin_direct_postExpense', expenseId, '', e.message);
    return { success: false, message: 'خطأ في الترحيل: ' + e.message };
  } finally {
    lock.releaseLock();
  }
}
