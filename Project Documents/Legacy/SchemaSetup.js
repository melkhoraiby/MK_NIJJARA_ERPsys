/* =========================================================================
   Nijjara ERP - SchemaSetup.js
   -------------------------------------------------------------------------
   هدف الملف:
   - إنشاء/تأكيد كل شيتات الـ ERP المطلوبة
   - Seed كامل لأول 5 صفوف (5-Row Engine)
   - إضافة أي هيدرز ناقصة قبل أعمدة الـ Audit مباشرة
   - ضمان وجود أعمدة Audit في نهاية كل Tab:
     Created_At | Created_By | Updated_At | Updated_By
   - تنسيق الصفوف 1..5 (Cairo + Center + Overflow wrap) + Freeze أول 5 صفوف
   - ترتيب الشيتات حسب المجموعة: SYS -> ENG -> HRM -> PRJ -> FIN -> DBUG
   - عدم لمس أي بيانات موجودة (Row 6+)

   نقطة مهمة:
   - هذا الملف "Standalone": لا يعتمد على Code.js
   - يُستدعى من CSV_Extractor.js عبر: ERP_SCHEMA_setupAll()
   ========================================================================= */

function ERP_SCHEMA_setupAll() {
  const actor = Session.getActiveUser().getEmail() || 'USR-Anonymous';
  const t0 = new Date();

  Logger.log('[ERP_SCHEMA] START - actor=' + actor);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('[ERP_SCHEMA] No active spreadsheet found');

  const spec = ERP_SCHEMA_getMasterSpec_();
  const desiredOrder = ERP_SCHEMA_buildDesiredOrder_(spec);

  // 1) Create / Patch all required tabs
  Object.keys(spec).forEach(tabName => {
    ERP_SCHEMA_ensureTab_(ss, tabName, spec[tabName], actor);
  });

  // 2) Apply formatting to all tabs in spec (safe; only affects header rows)
  Object.keys(spec).forEach(tabName => {
    const sh = ss.getSheetByName(tabName);
    if (sh) ERP_SCHEMA_applyHeaderFormatting_(sh);
  });

  // 3) Reorder sheets by group
  ERP_SCHEMA_reorderSheets_(ss, desiredOrder);

  const ms = new Date().getTime() - t0.getTime();
  Logger.log('[ERP_SCHEMA] DONE in ' + ms + 'ms');
  SpreadsheetApp.getUi().alert('ERP Schema validation/setup completed.\nCheck Logs for details.');
}

/* =========================================================================
   MASTER SPEC
   - Existing tabs in your export are embedded EXACTLY (to preserve conventions)
   - Missing tabs (HRM_Attendance, FIN_PayrollRuns, etc.) are added as full 5-row
   ========================================================================= */

function ERP_SCHEMA_getMasterSpec_() {
  // Universal audit keys (required everywhere)
  const AUDIT = ['Created_At', 'Created_By', 'Updated_At', 'Updated_By'];

  // Helper to build a 5-row tab quickly
  function mk(rows5) {
    return { rows5: rows5 };
  }

  /* -----------------------------------------------------------------------
     2.1 EXISTING TABS (COPIED EXACTLY FROM YOUR CURRENT EXPORT)
     ----------------------------------------------------------------------- */

  const EXISTING = {};

  // PRJ_Materials
  EXISTING['PRJ_Materials'] = mk([
    ['Material_ID','Name_AR','Name_EN','Category','Category_Code','Subcategory','Subcategory_Code','Default_Unit','Default_Price','VAT_Rate','Is_Active','Notes','Created_At','Created_By','Updated_At','Updated_By'],
    ['كود الخامة','اسم الخامة (ع)','اسم الخامة (EN)','التصنيف','كود التصنيف','التصنيف الفرعي','كود الفرعي','الوحدة','السعر','ضريبة القيمة','نشط','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['بيانات أساسية','بيانات أساسية','بيانات أساسية','التصنيفات','التصنيفات','التصنيفات','التصنيفات','التسعير','التسعير','التسعير','الحالة','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.MAT_T','String_T','String','Dropdown|DDL_MAT_CATEGORY_T','String','Dropdown|DDL_MAT_SUBCATEGORY','String','String_T','Number_F','Number_F','Boolean_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','','','','SHOW','','','SHOW','','','','','']
  ]);

  // SYS_PwdResetTokens
  EXISTING['SYS_PwdResetTokens'] = mk([
    ['Token_ID','USR_ID','USR_Email','Token_Hash','Expires_At','Is_Used','Used_At','Request_IP','Request_Device','Notes','Created_At','Created_By','Updated_At','Updated_By','', ''],
    ['رقم التوكن','كود المستخدم','الإيميل','تجزئة التوكن','انتهاء الصلاحية','تم الاستخدام','وقت الاستخدام','IP الطلب','الجهاز','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة','',''],
    ['استعادة كلمة المرور','استعادة كلمة المرور','استعادة كلمة المرور','استعادة كلمة المرور','استعادة كلمة المرور','استعادة كلمة المرور','استعادة كلمة المرور','استعادة كلمة المرور','استعادة كلمة المرور','ملاحظات','النظام','النظام','النظام','النظام','',''],
    ['AutoG.TOKEN_T','Search|SYS_Users.(USR_ID, USR_Username, USR_Email)_T','Email_T','String_T','Date_T','Boolean_F','Date_F','String_F','String_F','String_F','Date_F','String_F','Date_F','String_F','',''],
    ['SHOW','SHOW','SHOW','','SHOW','SHOW','','','','','','','','','','']
  ]);

  // PRJ_Projects
  EXISTING['PRJ_Projects'] = mk([
    ['PRJ_ID','PRJ_Name_AR','PRJ_Name_EN','CLI_ID','PRJ_Type','PRJ_Status','PRJ_Priority','PRJ_Start_Date','PRJ_End_Date','PRJ_Budget','PRJ_Manager_ID','PRJ_Location','PRJ_Progress','PRJ_Description','Created_At','Created_By','Updated_At','Updated_By'],
    ['كود المشروع','اسم المشروع (ع)','اسم المشروع (EN)','العميل','نوع المشروع','حالة المشروع','الأولوية','تاريخ البداية','تاريخ النهاية','الميزانية','مدير المشروع','الموقع','نسبة الإنجاز','وصف المشروع','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['بيانات أساسية','بيانات أساسية','بيانات أساسية','بيانات العميل','تصنيف','الحالة','الحالة','الجدول الزمني','الجدول الزمني','الميزانية','المسؤول','الموقع','التقدم','الوصف','النظام','النظام','النظام','النظام'],
    ['AutoG.PRJ','String_T','String','Dropdown|DYNAMIC_CLIENTS','Dropdown|DDL_PROJECT_TYPE','Dropdown|DDL_PROJECT_STATUS','Dropdown|DDL_PRIORITY','Date_T','Date','Number','Dropdown|DYNAMIC_MANAGERS','String','Number','String','Date','String','Date','String'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','','','','','','','','','','']
  ]);

  // DBUG_System
  EXISTING['DBUG_System'] = mk([
    ['LOG_ID','Log_Level','Log_Code','Function_Name','Entity_ID','Tab_Name','Message','Details_JSON','Actor','Occurred_At','Stack','Created_At','Created_By','Updated_At','Updated_By','','',''],
    ['كود اللوج','مستوى','كود','اسم الدالة','رقم الكيان','التبويب','الرسالة','تفاصيل JSON','المستخدم','وقت الحدث','Stack','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة','','',''],
    ['Debug','Debug','Debug','Debug','Debug','Debug','Debug','Debug','Debug','Debug','Debug','النظام','النظام','النظام','النظام','','',''],
    ['AutoG.LOG_T','Dropdown|DDL_LOG_LEVEL_T','String_T','String_T','String_F','String_F','String_T','String_F','String_F','Date_T','String_F','Date_F','String_F','Date_F','String_F','','',''],
    ['SHOW','SHOW','SHOW','SHOW','','','','','SHOW','SHOW','','','','','','','','']
  ]);

  // FIN_DirectExpenses
  EXISTING['FIN_DirectExpenses'] = mk([
    ['Expense_ID','PRJ_Search','PRJ_ID','PRJ_Name_AR','Expense_Date','DEXP_Payment_Type','DEXP_Payment_Status','VAT_Mode','SubTotal','VAT_Total','GrandTotal','Notes','Created_At','Created_By','Updated_At','Updated_By'],
    ['كود المصروف','بحث المشروع','كود المشروع','اسم المشروع','تاريخ المصروف','نوع الدفع','حالة الدفع','نظام الضريبة','الإجمالي قبل الضريبة','إجمالي الضريبة','الإجمالي النهائي','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['بيانات أساسية','بيانات المشروع','بيانات المشروع','بيانات المشروع','بيانات أساسية','الدفع','الدفع','الضريبة','الإجماليات','الإجماليات','الإجماليات','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.DEXP_T','Search|PRJ_Projects.(PRJ_ID, PRJ_Name_AR, PRJ_Name_EN)_T','AutoP.PRJ_Projects.PRJ_ID_T','AutoP.PRJ_Projects.PRJ_Name_AR_T','Date_T','Dropdown|DDL_PAY_TYPE_T','Dropdown|DDL_PAY_STATUS_T','Dropdown|VAT_MODE_T','Number_F','Number_F','Number_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','SHOW','','SHOW','','','','','']
  ]);

  // PRJ_Clients
  EXISTING['PRJ_Clients'] = mk([
    ['CLI_ID','CLI_Name_AR','CLI_Name_EN','CLI_Mob','CLI_Email','CLI_Address','CLI_Status','Notes','Created_At','Created_By','Updated_At','Updated_By'],
    ['كود العميل','اسم العميل (ع)','اسم العميل (EN)','موبايل','إيميل','العنوان','حالة العميل','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['بيانات أساسية','بيانات أساسية','بيانات أساسية','بيانات الاتصال','بيانات الاتصال','العنوان','الحالة','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.CLI_T','String_T','String','String_F','Email_F','String_F','Dropdown|DDL_CLIENT_STATUS_T','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','','','SHOW','','','','','']
  ]);

  // SYS_Users
  EXISTING['SYS_Users'] = mk([
    ['USR_ID','EMP_ID','EMP_Search_Display','EMP_Name_AR','EMP_Name_EN','USR_Username','USR_PasswordHash','USR_PasswordSalt','USR_Email','USR_Mob_Main','ROLE_ID','USR_Status','USR_ForcePwdChange','USR_EmailVerified','USR_LastLoginAt','USR_LastLoginIP','USR_LastDevice','USR_FailedLoginCnt','USR_LockUntil','USR_Reset_LastAt','USR_Notes','Created_At','Created_By','Updated_At','Updated_By'],
    ['كود المستخدم','كود الموظف','بحث الموظف','اسم الموظف (ع)','اسم الموظف (EN)','اسم الدخول','هاش كلمة المرور','Salt','الإيميل','الموبايل','الدور','الحالة','إجبار تغيير كلمة المرور','تم توثيق الإيميل','آخر دخول','IP آخر دخول','آخر جهاز','عدد محاولات فاشلة','مغلق حتى','آخر إعادة تعيين','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['بيانات الربط','بيانات الربط','بيانات الربط','بيانات الربط','بيانات الربط','بيانات الدخول','بيانات الدخول','بيانات الدخول','بيانات الاتصال','بيانات الاتصال','الصلاحيات','الحالة','الأمان','الأمان','الأمان','الأمان','الأمان','الأمان','الأمان','الأمان','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.USR_T','AutoP.HRM_Employees.EMP_ID_T','Search|HRM_Employees.(EMP_ID, EMP_Name_AR, EMP_Name_EN, EMP_Email, EMP_Mob_Main)_T','AutoP.HRM_Employees.EMP_Name_AR_T','AutoP.HRM_Employees.EMP_Name_EN_T','String_T','String_T','String_T','Email_T','String_F','Dropdown|DYNAMIC_ROLES_T','Dropdown|DDL_USER_STATUS_T','Boolean_F','Boolean_F','Date_F','String_F','String_F','Number_F','Date_F','Date_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','','SHOW','','','SHOW','SHOW','SHOW','SHOW','','','','','','','','','','','','','']
  ]);

  // SYS_Roles
  EXISTING['SYS_Roles'] = mk([
    ['ROLE_ID','ROLE_Name_AR','ROLE_Name_EN','ROLE_Status','ROLE_Desc','ROLE_Sort','Notes','Created_At','Created_By','Updated_At','Updated_By',''],
    ['كود الدور','اسم الدور (ع)','اسم الدور (EN)','حالة الدور','وصف الدور','ترتيب','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة',''],
    ['بيانات أساسية','بيانات أساسية','بيانات أساسية','الحالة','الوصف','الترتيب','ملاحظات','النظام','النظام','النظام','النظام',''],
    ['AutoG.ROLE_T','String_T','String','Dropdown|DDL_ROLE_STATUS_T','String_F','Number_F','String_F','Date_F','String_F','Date_F','String_F',''],
    ['SHOW','SHOW','SHOW','SHOW','','','SHOW','','','','','']
  ]);

  // HRM_Employees
  EXISTING['HRM_Employees'] = mk([
    ['EMP_ID','EMP_Name_EN','EMP_Name_AR','Date_of_Birth','Gender','Nationality','Marital_Status','Military_Status','EMP_Mob_Main','EMP_Mob_Sub','Home_Address','EMP_Email','EmrCont_Name','EmrCont_Relation','EmrCont_Mob','Job_Title','DEPT_Name','Hire_Date','EMP_CONT_Type','Basic_Salary','Allowances','Deducts','EMP_Status','Notes','Created_At','Created_By'],
    ['كود الموظف','اسم الموظف (EN)','اسم الموظف (ع)','تاريخ الميلاد','النوع','الجنسية','الحالة الاجتماعية','الموقف من التجنيد','موبايل أساسي','موبايل إضافي','العنوان','الإيميل','اسم الطوارئ','صلة القرابة','موبايل الطوارئ','المسمى الوظيفي','القسم','تاريخ التعيين','نوع العقد','الراتب الأساسي','البدلات','الخصومات','الحالة','ملاحظات','تاريخ الإنشاء','بواسطة'],
    ['بيانات أساسية','بيانات أساسية','بيانات أساسية','بيانات أساسية','بيانات أساسية','بيانات أساسية','بيانات أساسية','بيانات أساسية','بيانات الاتصال','بيانات الاتصال','بيانات الاتصال','بيانات الاتصال','بيانات الطوارئ','بيانات الطوارئ','بيانات الطوارئ','الوظيفة','الوظيفة','الوظيفة','الوظيفة','الراتب','الراتب','الراتب','الحالة','ملاحظات','النظام','النظام'],
    ['AutoG.EMP_T','String_T','String_T','Date_F','Dropdown|DDL_GENDER_T','Dropdown|DDL_NATIONALITY_T','Dropdown|DDL_MARITAL_STATUS_T','Dropdown|DDL_MILITARY_STATUS_F','String_T','String_F','String_F','Email_F','String_F','String_F','String_F','String_T','String_T','Date_F','Dropdown|DDL_CONTRACT_TYPE_F','Number_F','Number_F','Number_F','Dropdown|DDL_EMP_STATUS_T','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','SHOW','','','','','','','SHOW','SHOW','','SHOW','SHOW','','SHOW','','','','']
  ]);

  // SYS_Sessions
  EXISTING['SYS_Sessions'] = mk([
    ['SESS_ID','USR_ID','USR_Username','Login_At','Last_Seen_At','Expires_At','Is_Active','Device','IP','User_Agent','Notes','Created_At','Created_By','Updated_At','Updated_By','', ''],
    ['كود الجلسة','كود المستخدم','اسم الدخول','وقت الدخول','آخر نشاط','انتهاء الصلاحية','نشطة','الجهاز','IP','User Agent','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة','',''],
    ['الجلسات','الجلسات','الجلسات','الجلسات','الجلسات','الجلسات','الجلسات','الجلسات','الجلسات','الجلسات','ملاحظات','النظام','النظام','النظام','النظام','',''],
    ['AutoG.SESS_T','Search|SYS_Users.(USR_ID, USR_Username, USR_Email)_T','AutoP.SYS_Users.USR_Username_T','Date_T','Date_F','Date_F','Boolean_F','String_F','String_F','String_F','String_F','Date_F','String_F','Date_F','String_F','',''],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','','SHOW','','','', '','','','','','','']
  ]);

  // ENG_Dropdowns
  EXISTING['ENG_Dropdowns'] = mk([
    ['DDL_KEY','DDL_ID','DDL_Value_AR','DDL_Value_Code'],
    ['مفتاح القائمة','رقم','القيمة (ع)','الكود'],
    ['قوائم','قوائم','قوائم','قوائم'],
    ['String_T','String_T','String_T','String_T'],
    ['SHOW','SHOW','SHOW','SHOW']
  ]);

  // FIN_DirectExpenseLines
  EXISTING['FIN_DirectExpenseLines'] = mk([
    ['Line_ID','Expense_ID','Material_Search','Material_ID','Description_AR','Description_EN','Qty','Unit','Unit_Price','VAT_Rate','Line_SubTotal','Line_VAT','Line_Total','Created_At'],
    ['كود السطر','كود المصروف','بحث الخامة','كود الخامة','الوصف (ع)','الوصف (EN)','الكمية','الوحدة','سعر الوحدة','ضريبة','إجمالي قبل الضريبة','الضريبة','الإجمالي','تاريخ الإنشاء'],
    ['بيانات السطر','ربط','بيانات الخامة','بيانات الخامة','وصف','وصف','كميات','كميات','تسعير','تسعير','الإجماليات','الإجماليات','الإجماليات','النظام'],
    ['AutoG.DEXL_T','AutoP.FIN_DirectExpenses.Expense_ID_T','Search|PRJ_Materials.(Material_ID, Name_AR, Name_EN, Category)_T','AutoP.PRJ_Materials.Material_ID_F','String_T','String_F','Number_T','String_T','Number_T','Number_F','Number_F','Number_F','Number_F','Date_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','','SHOW','SHOW','SHOW','','','','','']
  ]);

  // SYS_AuditLogs
  EXISTING['SYS_AuditLogs'] = mk([
    ['AUDIT_ID','Action','Module','SubModule','Entity','Entity_ID','Status','Severity','Actor','Occurred_At','Message','Before_JSON','After_JSON','IP','Device','Notes','Created_At','Created_By','Updated_At'],
    ['كود السجل','الإجراء','الموديول','الجزء','الكيان','رقم الكيان','النتيجة','الخطورة','المستخدم','وقت الحدث','الرسالة','قبل JSON','بعد JSON','IP','الجهاز','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل'],
    ['سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','سجل التدقيق','ملاحظات','النظام','النظام','النظام'],
    ['AutoG.AUD_T','String_T','String_T','String_T','String_T','String_T','String_T','Dropdown|DDL_SEVERITY_T','String_F','Date_T','String_T','String_F','String_F','String_F','String_F','String_F','Date_F','String_F','Date_F'],
    ['SHOW','SHOW','SHOW','','','SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','','','','','','']
  ]);

  // SYS_Documents
  EXISTING['SYS_Documents'] = mk([
    ['DOC_ID','Linked_Tab','Linked_ID','File_Name','File_URL','File_Type','File_Size_KB','Doc_Type','Notes','Created_At','Created_By','Updated_At'],
    ['كود الملف','التبويب المرتبط','رقم الكيان','اسم الملف','الرابط','نوع الملف','الحجم KB','نوع المستند','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل'],
    ['مستندات','مستندات','مستندات','مستندات','مستندات','مستندات','مستندات','تصنيف','ملاحظات','النظام','النظام','النظام'],
    ['AutoG.DOC_T','String_T','String_T','String_T','String_T','String_F','Number_F','Dropdown|DDL_DOC_TYPE_F','String_F','Date_F','String_F','Date_F'],
    ['SHOW','SHOW','SHOW','SHOW','','','SHOW','SHOW','','','','']
  ]);

  // SYS_Role_Permissions
  EXISTING['SYS_Role_Permissions'] = mk([
    ['RP_ID','ROLE_ID','Module','SubModule','Perm_Key','Perm_Label_AR','Perm_Label_EN','Is_Allowed','Notes','Created_At','Created_By','Updated_At','Updated_By'],
    ['كود الصلاحية','كود الدور','الموديول','الجزء','مفتاح','الاسم (ع)','الاسم (EN)','مسموح','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['صلاحيات','صلاحيات','صلاحيات','صلاحيات','صلاحيات','صلاحيات','صلاحيات','صلاحيات','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.RP_T','Search|SYS_Roles.(ROLE_ID, ROLE_Name_AR, ROLE_Name_EN)_T','String_T','String_T','String_T','String_T','String_F','Boolean_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','SHOW','','','','','']
  ]);

  // SYS_UserRole_History
  EXISTING['SYS_UserRole_History'] = mk([
    ['HIST_ID','USR_ID','Old_ROLE_ID','New_ROLE_ID','Changed_At','Changed_By','Reason','Created_At','Created_By','Updated_At'],
    ['كود السجل','كود المستخدم','الدور السابق','الدور الجديد','وقت التغيير','بواسطة','السبب','تاريخ الإنشاء','بواسطة','تاريخ التعديل'],
    ['سجل الأدوار','سجل الأدوار','سجل الأدوار','سجل الأدوار','سجل الأدوار','سجل الأدوار','سجل الأدوار','النظام','النظام','النظام'],
    ['AutoG.HIST_T','Search|SYS_Users.(USR_ID, USR_Username, USR_Email)_T','String_F','String_F','Date_T','String_F','String_F','Date_F','String_F','Date_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','','']
  ]);

  /* -----------------------------------------------------------------------
     2.2 NEW REQUIRED TABS (BASED ON YOUR CALC GUIDE + STATUS REPORT)
     - Payroll Runs / Lines, Advances, Invoices, Custody, Transactions, Allocations
     - HRM Attendance, Requests, Violations
     - SYS_Settings + ENG_Forms/ENG_Views (engine completeness)
     ----------------------------------------------------------------------- */

  const NEW = {};

  // SYS_Settings (Global constants / policies)
  NEW['SYS_Settings'] = mk([
    ['SET_Key','SET_Value','SET_Type','SET_Desc','Notes'].concat(AUDIT),
    ['مفتاح الإعداد','القيمة','نوع القيمة','وصف الإعداد','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['إعدادات النظام','إعدادات النظام','إعدادات النظام','إعدادات النظام','ملاحظات','النظام','النظام','النظام','النظام'],
    ['String_T','String_T','Dropdown|DDL_SETTING_TYPE_T','String_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','','','', '', '', '']
  ]);

  // ENG_Forms (optional engine metadata - safe to include)
  NEW['ENG_Forms'] = mk([
    ['FORM_Key','TAB_Name','FORM_Title_AR','FORM_Title_EN','Is_Active','Form_JSON','Notes'].concat(AUDIT),
    ['مفتاح الفورم','اسم التبويب','عنوان الفورم (ع)','عنوان الفورم (EN)','نشط','إعدادات JSON','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['محرك النماذج','محرك النماذج','محرك النماذج','محرك النماذج','الحالة','محرك النماذج','ملاحظات','النظام','النظام','النظام','النظام'],
    ['String_T','String_T','String_T','String_F','Boolean_F','String_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','','SHOW','','','', '', '', '']
  ]);

  // ENG_Views (optional engine metadata - safe to include)
  NEW['ENG_Views'] = mk([
    ['VIEW_Key','TAB_Name','VIEW_Title_AR','VIEW_Title_EN','Is_Active','Filter_JSON','Columns_JSON','Notes'].concat(AUDIT),
    ['مفتاح العرض','اسم التبويب','عنوان العرض (ع)','عنوان العرض (EN)','نشط','فلتر JSON','أعمدة JSON','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['محرك العروض','محرك العروض','محرك العروض','محرك العروض','الحالة','محرك العروض','محرك العروض','ملاحظات','النظام','النظام','النظام','النظام'],
    ['String_T','String_T','String_T','String_F','Boolean_F','String_F','String_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','','SHOW','','','','', '', '', '']
  ]);

  // HRM_Attendance (required by status report)
  NEW['HRM_Attendance'] = mk([
    ['ATT_ID','EMP_Search_Display','EMP_ID','ATT_Date','CheckIn_Time','CheckOut_Time','Late_Minutes','EarlyLeave_Minutes','Absence_Flag','ATT_Status','Notes'].concat(AUDIT),
    ['كود الحضور','بحث الموظف','كود الموظف','تاريخ اليوم','وقت الدخول','وقت الخروج','دقائق تأخير','دقائق انصراف مبكر','غياب','حالة السجل','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['الحضور','الحضور','الحضور','الحضور','الحضور','الحضور','اشتقاقات','اشتقاقات','اشتقاقات','الحالة','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.ATT_T','Search|HRM_Employees.(EMP_ID, EMP_Name_AR, EMP_Name_EN, EMP_Mob_Main)_T','AutoP.HRM_Employees.EMP_ID_T','Date_T','String_F','String_F','Number_F','Number_F','Boolean_F','Dropdown|DDL_ATT_STATUS_T','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','','SHOW','','','','','']
  ]);

  // HRM_Requests (leave / OT)
  NEW['HRM_Requests'] = mk([
    ['REQ_ID','EMP_Search_Display','EMP_ID','REQ_Type','Start_Date','End_Date','Hours','Reason','REQ_Status','Approved_By','Approved_At','Notes'].concat(AUDIT),
    ['كود الطلب','بحث الموظف','كود الموظف','نوع الطلب','من تاريخ','إلى تاريخ','ساعات','السبب','حالة الطلب','اعتماد بواسطة','وقت الاعتماد','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['الطلبات','الطلبات','الطلبات','الطلبات','الطلبات','الطلبات','تفاصيل','تفاصيل','الحالة','الاعتماد','الاعتماد','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.REQ_T','Search|HRM_Employees.(EMP_ID, EMP_Name_AR, EMP_Name_EN)_T','AutoP.HRM_Employees.EMP_ID_T','Dropdown|DDL_REQ_TYPE_T','Date_T','Date_F','Number_F','String_F','Dropdown|DDL_REQ_STATUS_T','Search|SYS_Users.(USR_ID, USR_Username)_F','Date_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','SHOW','SHOW','','','','','']
  ]);

  // HRM_Violations (deductions facts source)
  NEW['HRM_Violations'] = mk([
    ['VIO_ID','EMP_Search_Display','EMP_ID','VIO_Date','VIO_Type','Severity','Occurrence_Index','Deduction_Mode','Deduction_Value','VIO_Status','Confirmed_By','Confirmed_At','Notes'].concat(AUDIT),
    ['كود المخالفة','بحث الموظف','كود الموظف','تاريخ المخالفة','نوع المخالفة','الخطورة','رقم التكرار','طريقة الخصم','قيمة الخصم','حالة المخالفة','تأكيد بواسطة','وقت التأكيد','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['المخالفات','المخالفات','المخالفات','المخالفات','المخالفات','المخالفات','اشتقاقات','الخصم','الخصم','الحالة','التأكيد','التأكيد','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.VIO_T','Search|HRM_Employees.(EMP_ID, EMP_Name_AR, EMP_Name_EN)_T','AutoP.HRM_Employees.EMP_ID_T','Date_T','Dropdown|DDL_VIO_TYPE_T','Dropdown|DDL_SEVERITY_T','Number_F','Dropdown|DDL_DED_MODE_T','Number_F','Dropdown|DDL_VIO_STATUS_T','Search|SYS_Users.(USR_ID, USR_Username)_F','Date_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','','SHOW','SHOW','','','','','']
  ]);

  // FIN_Policies (deduction rules JSON etc.)
  NEW['FIN_Policies'] = mk([
    ['POL_ID','POL_Group','Value_JSON','POL_Status','Notes'].concat(AUDIT),
    ['كود السياسة','مجموعة السياسة','القيمة JSON','الحالة','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['السياسات','السياسات','السياسات','الحالة','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.POL_T','String_T','String_T','Dropdown|DDL_POLICY_STATUS_T','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','','SHOW','','','','','']
  ]);

  // FIN_PayrollRuns (authoritative runs)  (from calc guide: run_id, period_month, status)
  NEW['FIN_PayrollRuns'] = mk([
    ['Run_ID','Period_Month','RUN_Status','Approved_At','Notes'].concat(AUDIT),
    ['كود المسير','شهر المسير','حالة المسير','وقت الاعتماد','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['المرتبات','المرتبات','الحالة','الاعتماد','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.PRUN_T','String_T','Dropdown|DDL_PAYROLL_RUN_STATUS_T','Date_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','','','', '', '', '']
  ]);

  // FIN_PayrollLines (authoritative per employee line)  (from calc guide: net_pay, breakdown_json)
  NEW['FIN_PayrollLines'] = mk([
    ['Line_ID','Run_ID','EMP_Search_Display','EMP_ID','Basic_Salary','OT_Amount','Bonus_Amount','Deduction_Amount','Advance_Settlement_Amount','Net_Pay','Breakdown_JSON','LINE_Status'].concat(AUDIT),
    ['كود السطر','كود المسير','بحث الموظف','كود الموظف','الراتب الأساسي','أجر الإضافي','مكافآت','إجمالي خصومات','تسوية سلف','صافي المرتب','تفاصيل JSON','حالة السطر','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['المرتبات','ربط','الموظف','الموظف','المدخلات','المدخلات','المدخلات','الخصومات','الخصومات','الناتج','التدقيق','الحالة','النظام','النظام','النظام','النظام'],
    ['AutoG.PRLN_T','Search|FIN_PayrollRuns.(Run_ID, Period_Month)_T','Search|HRM_Employees.(EMP_ID, EMP_Name_AR, EMP_Name_EN)_T','AutoP.HRM_Employees.EMP_ID_T','Number_F','Number_F','Number_F','Number_F','Number_F','Number_F','String_F','Dropdown|DDL_PAYROLL_LINE_STATUS_T','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','','','','','SHOW','','SHOW','','','','']
  ]);

  // FIN_Advances (employee debt)
  NEW['FIN_Advances'] = mk([
    ['ADV_ID','EMP_Search_Display','EMP_ID','Adv_Amount','Total_Settled','Balance_Amount','Monthly_Settlement_Amount','Settlement_Period_Months','ADV_Status','Notes'].concat(AUDIT),
    ['كود السلفة','بحث الموظف','كود الموظف','مبلغ السلفة','إجمالي المسدد','الرصيد','قسط شهري','عدد الشهور','حالة السلفة','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['السلف','السلف','السلف','مبالغ','مبالغ','مبالغ','شروط','شروط','الحالة','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.ADV_T','Search|HRM_Employees.(EMP_ID, EMP_Name_AR, EMP_Name_EN)_T','AutoP.HRM_Employees.EMP_ID_T','Number_T','Number_F','Number_F','Number_F','Number_F','Dropdown|DDL_ADV_STATUS_T','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','','SHOW','','','SHOW','','','','','']
  ]);

  // FIN_Invoices + FIN_InvoicePayments (receivables)
  NEW['FIN_Invoices'] = mk([
    ['INV_ID','CLI_Search','CLI_ID','PRJ_Search','PRJ_ID','Issue_Date','Due_Date','Total_Amount','Total_Paid','Balance_Amount','INV_Status','Notes'].concat(AUDIT),
    ['كود الفاتورة','بحث العميل','كود العميل','بحث المشروع','كود المشروع','تاريخ الإصدار','تاريخ الاستحقاق','الإجمالي','المدفوع','المتبقي','حالة الفاتورة','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['الفواتير','العميل','العميل','المشروع','المشروع','الفواتير','الفواتير','مبالغ','مبالغ','مبالغ','الحالة','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.INV_T','Search|PRJ_Clients.(CLI_ID, CLI_Name_AR, CLI_Name_EN)_T','AutoP.PRJ_Clients.CLI_ID_T','Search|PRJ_Projects.(PRJ_ID, PRJ_Name_AR, PRJ_Name_EN)_F','AutoP.PRJ_Projects.PRJ_ID_F','Date_T','Date_F','Number_T','Number_F','Number_F','Dropdown|DDL_INV_STATUS_T','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','SHOW','SHOW','SHOW','SHOW','','','','','']
  ]);

  NEW['FIN_InvoicePayments'] = mk([
    ['PAY_ID','INV_ID','Pay_Date','Amount','Pay_Method','PAY_Status','Notes'].concat(AUDIT),
    ['كود الدفع','كود الفاتورة','تاريخ الدفع','المبلغ','طريقة الدفع','حالة الدفع','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['مدفوعات الفواتير','ربط','مدفوعات الفواتير','مدفوعات الفواتير','مدفوعات الفواتير','الحالة','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.PAY_T','Search|FIN_Invoices.(INV_ID)_T','Date_T','Number_T','Dropdown|DDL_PAY_METHOD_T','Dropdown|DDL_PAY_STATUS_T','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','','','']
  ]);

  // FIN_Custody (accounts / ledger / transfers)
  NEW['FIN_CustodyAccounts'] = mk([
    ['ACCT_ID','EMP_Search_Display','EMP_ID','Current_Balance','ACCT_Status','Notes'].concat(AUDIT),
    ['كود العهدة','بحث الموظف','كود الموظف','الرصيد الحالي','حالة العهدة','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['العهد','العهد','العهد','أرصدة','الحالة','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.CACC_T','Search|HRM_Employees.(EMP_ID, EMP_Name_AR, EMP_Name_EN)_T','AutoP.HRM_Employees.EMP_ID_T','Number_F','Dropdown|DDL_CUSTODY_STATUS_T','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','','','','','']
  ]);

  NEW['FIN_CustodyLedger'] = mk([
    ['Entry_ID','ACCT_ID','TXN_Type','TXN_Date','Amount','Bal_Before','Bal_After','Ref_Type','Ref_ID','Notes'].concat(AUDIT),
    ['كود القيد','كود العهدة','نوع العملية','تاريخ العملية','المبلغ','رصيد قبل','رصيد بعد','نوع المرجع','رقم المرجع','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['دفتر العهد','ربط','دفتر العهد','دفتر العهد','دفتر العهد','أرصدة','أرصدة','مرجع','مرجع','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.CLED_T','Search|FIN_CustodyAccounts.(ACCT_ID, EMP_ID)_T','Dropdown|DDL_CUSTODY_TXN_TYPE_T','Date_T','Number_T','Number_F','Number_F','String_F','String_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','','SHOW','','','','','','','']
  ]);

  NEW['FIN_CustodyTransfers'] = mk([
    ['CTRF_ID','Sender_EMP_ID','Receiver_EMP_ID','Amount','TRF_Status','Requested_At','Accepted_At','Notes'].concat(AUDIT),
    ['كود التحويل','مرسل','مستلم','المبلغ','حالة التحويل','وقت الطلب','وقت القبول','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['تحويلات العهد','الأطراف','الأطراف','تحويلات العهد','الحالة','تحويلات العهد','تحويلات العهد','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.CTRF_T','Search|HRM_Employees.(EMP_ID, EMP_Name_AR, EMP_Name_EN)_T','Search|HRM_Employees.(EMP_ID, EMP_Name_AR, EMP_Name_EN)_T','Number_T','Dropdown|DDL_TRF_STATUS_T','Date_T','Date_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','','','','']
  ]);

  // FIN_Transactions (source for revenues/expenses + indirect allocation)
  // From calc guide (minimum): txn_id, amount, direction_id, exp_class_id, alloc_method_id,
  // period_start, period_end, status_id (+ optional alloc_batch_id, notes)
  NEW['FIN_Transactions'] = mk([
    ['TXN_ID','TXN_Date','Amount','Direction_ID','Exp_Class_ID','Alloc_Method_ID','PRJ_Search','PRJ_ID','PRJ_Name_AR','Pay_Method','Custody_ACCT_ID','Invoice_ID','Period_Start','Period_End','Benefit_Start','Benefit_Months','Status_ID','Alloc_Batch_ID','Notes'].concat(AUDIT),
    ['كود العملية','تاريخ العملية','المبلغ','اتجاه','تصنيف المصروف','طريقة التوزيع','بحث المشروع','كود المشروع','اسم المشروع','طريقة الدفع','كود العهدة','كود الفاتورة','بداية الفترة','نهاية الفترة','بداية المنفعة','مدة المنفعة (شهور)','الحالة','دفعة توزيع','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['المعاملات','المعاملات','المعاملات','المعاملات','المعاملات','المعاملات','المشروع','المشروع','المشروع','الدفع','العهد','الفواتير','التوزيع','التوزيع','التوزيع','التوزيع','الحالة','التوزيع','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.TXN_T','Date_T','Number_T','Dropdown|DDL_TXN_DIRECTION_T','Dropdown|DDL_EXP_CLASS_T','Dropdown|DDL_ALLOC_METHOD_T','Search|PRJ_Projects.(PRJ_ID, PRJ_Name_AR, PRJ_Name_EN)_F','AutoP.PRJ_Projects.PRJ_ID_F','AutoP.PRJ_Projects.PRJ_Name_AR_F','Dropdown|DDL_PAY_METHOD_F','Search|FIN_CustodyAccounts.(ACCT_ID, EMP_ID)_F','Search|FIN_Invoices.(INV_ID)_F','Date_F','Date_F','Date_F','Number_F','Dropdown|DDL_TXN_STATUS_T','String_F','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','','','','','','SHOW','','','', '', '', '']
  ]);

  // FIN_Allocations (output of indirect allocation)
  // From calc guide (minimum): alloc_id, source_txn_id, prj_id, period_start, period_end,
  // ratio, alloc_amount, alloc_basis_qty, alloc_basis_total, alloc_status_id, created_at
  NEW['FIN_Allocations'] = mk([
    ['ALLOC_ID','Source_TXN_ID','PRJ_Search','PRJ_ID','Period_Start','Period_End','Ratio','Alloc_Amount','Alloc_Basis_Qty','Alloc_Basis_Total','Alloc_Status_ID','Notes'].concat(AUDIT),
    ['كود التوزيع','كود العملية','بحث المشروع','كود المشروع','بداية الفترة','نهاية الفترة','النسبة','مبلغ التوزيع','أساس (كمية)','إجمالي الأساس','حالة التوزيع','ملاحظات','تاريخ الإنشاء','بواسطة','تاريخ التعديل','بواسطة'],
    ['التوزيعات','ربط','المشروع','المشروع','التوزيعات','التوزيعات','التوزيعات','التوزيعات','التوزيعات','التوزيعات','الحالة','ملاحظات','النظام','النظام','النظام','النظام'],
    ['AutoG.ALLOC_T','Search|FIN_Transactions.(TXN_ID, Amount, Period_Start, Period_End)_T','Search|PRJ_Projects.(PRJ_ID, PRJ_Name_AR, PRJ_Name_EN)_T','AutoP.PRJ_Projects.PRJ_ID_T','Date_T','Date_T','Number_F','Number_T','Number_F','Number_F','Dropdown|DDL_ALLOC_STATUS_T','String_F','Date_F','String_F','Date_F','String_F'],
    ['SHOW','SHOW','SHOW','SHOW','SHOW','SHOW','','SHOW','','','SHOW','','','','','']
  ]);

  // Merge and return
  const ALL = {};
  Object.keys(EXISTING).forEach(k => ALL[k] = EXISTING[k]);
  Object.keys(NEW).forEach(k => ALL[k] = NEW[k]);
  return ALL;
}

/* =========================================================================
   TAB ENSURE / PATCH
   ========================================================================= */

function ERP_SCHEMA_ensureTab_(ss, tabName, tabSpec, actor) {
  Logger.log('[ERP_SCHEMA] Ensure tab: ' + tabName);

  let sh = ss.getSheetByName(tabName);
  if (!sh) {
    Logger.log('[ERP_SCHEMA] Creating missing tab: ' + tabName);
    sh = ss.insertSheet(tabName);
    ERP_SCHEMA_seedFiveRows_(sh, tabSpec.rows5);
    ERP_SCHEMA_applyHeaderFormatting_(sh);
    return;
  }

  // Existing tab: ensure 5-row header exists & patch missing cols
  ERP_SCHEMA_patchExistingTab_(sh, tabSpec.rows5, actor);
}

function ERP_SCHEMA_patchExistingTab_(sh, desiredRows5, actor) {
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const existingKeys = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const existingHasAnyHeader = existingKeys.some(v => String(v || '').trim() !== '');

  // If header is empty, seed fully (safe - only rows 1..5)
  if (!existingHasAnyHeader) {
    Logger.log('[ERP_SCHEMA] Header empty -> seeding full 5 rows for: ' + sh.getName());
    ERP_SCHEMA_seedFiveRows_(sh, desiredRows5);
    return;
  }

  // Ensure first 5 rows exist (if sheet shorter, add rows)
  if (sh.getMaxRows() < 5) sh.insertRowsAfter(sh.getMaxRows(), 5 - sh.getMaxRows());

  const desiredKeys = desiredRows5[0].slice(); // row1
  const auditKeys = ['Created_At','Created_By','Updated_At','Updated_By'];

  const currentKeys = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ''));
  const currentKeySet = {};
  currentKeys.forEach(k => { if (k) currentKeySet[k] = true; });

  // Determine audit anchor position (Created_At index in current sheet)
  const createdAtIdx = currentKeys.indexOf('Created_At'); // 0-based
  const auditExists = createdAtIdx !== -1;

  // 1) Ensure audit columns exist (append if missing)
  const missingAudit = auditKeys.filter(k => !currentKeySet[k]);
  if (missingAudit.length > 0) {
    Logger.log('[ERP_SCHEMA] Missing AUDIT columns on ' + sh.getName() + ': ' + missingAudit.join(', '));
    ERP_SCHEMA_appendColumns_(sh, missingAudit, auditExists ? createdAtIdx + 1 : (lastCol + 1), desiredRows5, currentKeys);
  }

  // Refresh keys after audit insert
  const newLastCol = sh.getLastColumn();
  const keysAfterAudit = sh.getRange(1, 1, 1, newLastCol).getValues()[0].map(v => String(v || ''));
  const keysAfterSet = {};
  keysAfterAudit.forEach(k => { if (k) keysAfterSet[k] = true; });

  // If audit exists but not at far right, DO NOT move it (avoid shifting data)
  const idxAudit = keysAfterAudit.indexOf('Created_At');
  if (idxAudit !== -1 && idxAudit < (newLastCol - 4)) {
    Logger.log('[ERP_SCHEMA][WARN] ' + sh.getName() + ': Audit columns not at the far right. Not moving to avoid data shift.');
  }

  // 2) Ensure all desired non-audit keys exist, append missing BEFORE audit if present
  const desiredNonAudit = desiredKeys.filter(k => auditKeys.indexOf(k) === -1);
  const missingNonAudit = desiredNonAudit.filter(k => !keysAfterSet[k]);

  if (missingNonAudit.length > 0) {
    const insertPos = (idxAudit !== -1) ? (idxAudit + 1) : (newLastCol + 1);
    Logger.log('[ERP_SCHEMA] Missing columns on ' + sh.getName() + ': ' + missingNonAudit.join(', ') + ' | insertPos=' + insertPos);
    ERP_SCHEMA_appendColumns_(sh, missingNonAudit, insertPos, desiredRows5, keysAfterAudit);
  }

  // 3) Ensure the top 5-row content exists for ALL columns (for newly added cols, we filled them; for existing, we leave as-is)
  // But we MUST ensure rows 1..5 exist (no overwrite).
  // If some of rows 2..5 are blank across entire row, we can safely seed labels/groups/types/show from desired for existing keys only.
  ERP_SCHEMA_softFillMissingHeaderCells_(sh, desiredRows5);

  // 4) Formatting
  ERP_SCHEMA_applyHeaderFormatting_(sh);

  Logger.log('[ERP_SCHEMA] Patched tab OK: ' + sh.getName() + ' | actor=' + actor);
}

/* =========================================================================
   SAFE HEADER WRITES (NO DATA ROW TOUCH)
   ========================================================================= */

function ERP_SCHEMA_seedFiveRows_(sh, rows5) {
  const cols = rows5[0].length;
  sh.getRange(1, 1, 5, cols).setValues(rows5);
}

function ERP_SCHEMA_appendColumns_(sh, newKeys, insertCol1Based, desiredRows5, currentKeysArray) {
  // Insert columns
  sh.insertColumns(insertCol1Based, newKeys.length);

  // After insertion, set row1..row5 values for ONLY those new columns
  // We use desiredRows5 to fetch row2..row5 definitions for each key if present.
  const afterLastCol = sh.getLastColumn();
  const keysNow = sh.getRange(1, 1, 1, afterLastCol).getValues()[0].map(v => String(v || ''));

  // Build a lookup from desired key -> desired column index
  const desiredKeys = desiredRows5[0].map(v => String(v || ''));
  const desiredIndex = {};
  desiredKeys.forEach((k, idx) => { if (k) desiredIndex[k] = idx; });

  newKeys.forEach((k, i) => {
    const col = insertCol1Based + i;
    const idx = desiredIndex[k];

    // Row1 always key
    sh.getRange(1, col).setValue(k);

    // Row2..Row5 from spec if exists, else blank
    if (idx !== undefined) {
      sh.getRange(2, col).setValue(desiredRows5[1][idx] || '');
      sh.getRange(3, col).setValue(desiredRows5[2][idx] || '');
      sh.getRange(4, col).setValue(desiredRows5[3][idx] || '');
      sh.getRange(5, col).setValue(desiredRows5[4][idx] || '');
    } else {
      sh.getRange(2, col).setValue('');
      sh.getRange(3, col).setValue('');
      sh.getRange(4, col).setValue('String_F');
      sh.getRange(5, col).setValue('');
    }

    // Clear formatting of that column header range before reapply global formatting
    sh.getRange(1, col, 5, 1).clearFormat();
  });
}

function ERP_SCHEMA_softFillMissingHeaderCells_(sh, desiredRows5) {
  const lastCol = sh.getLastColumn();
  const current = sh.getRange(1, 1, 5, lastCol).getValues();

  const desiredKeys = desiredRows5[0].map(v => String(v || ''));
  const desiredIndex = {};
  desiredKeys.forEach((k, idx) => { if (k) desiredIndex[k] = idx; });

  let changed = false;

  for (let c = 0; c < lastCol; c++) {
    const key = String(current[0][c] || '').trim();
    if (!key) continue;

    const idx = desiredIndex[key];
    if (idx === undefined) continue; // don't invent labels for unknown columns

    // rows 2..5: fill only if empty cell
    for (let r = 1; r <= 4; r++) {
      const val = String(current[r][c] || '').trim();
      if (!val) {
        current[r][c] = desiredRows5[r][idx] || '';
        changed = true;
      }
    }
  }

  if (changed) {
    sh.getRange(1, 1, 5, lastCol).setValues(current);
  }
}

/* =========================================================================
   FORMATTING
   ========================================================================= */

function ERP_SCHEMA_applyHeaderFormatting_(sh) {
  const lastCol = Math.max(sh.getLastColumn(), 1);

  // Freeze first 5 rows
  sh.setFrozenRows(5);

  // Apply Cairo + center + overflow wrap
  const rng = sh.getRange(1, 1, 5, lastCol);
  rng.setFontFamily('Cairo');
  rng.setHorizontalAlignment('center');
  rng.setVerticalAlignment('middle');
  rng.setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);

  // Font sizes: English (row1, row4) = 9 | Arabic (row2,row3,row5) = 8
  sh.getRange(1, 1, 1, lastCol).setFontSize(9);
  sh.getRange(2, 1, 1, lastCol).setFontSize(8);
  sh.getRange(3, 1, 1, lastCol).setFontSize(8);
  sh.getRange(4, 1, 1, lastCol).setFontSize(9);
  sh.getRange(5, 1, 1, lastCol).setFontSize(8);

  // Optional: Bold row1 for readability
  sh.getRange(1, 1, 1, lastCol).setFontWeight('bold');
}

/* =========================================================================
   SHEET ORDERING
   ========================================================================= */

function ERP_SCHEMA_buildDesiredOrder_(spec) {
  const groups = ['SYS_', 'ENG_', 'HRM_', 'PRJ_', 'FIN_', 'DBUG_'];

  const names = Object.keys(spec);

  // Place known prefixes in order, then any leftovers at the end alphabetically
  const ordered = [];
  groups.forEach(prefix => {
    names
      .filter(n => n.indexOf(prefix) === 0)
      .sort()
      .forEach(n => ordered.push(n));
  });

  names
    .filter(n => groups.every(p => n.indexOf(p) !== 0))
    .sort()
    .forEach(n => ordered.push(n));

  return ordered;
}

function ERP_SCHEMA_reorderSheets_(ss, desiredOrder) {
  const sheets = ss.getSheets();
  const nameToSheet = {};
  sheets.forEach(s => nameToSheet[s.getName()] = s);

  let pos = 1;
  desiredOrder.forEach(name => {
    const sh = nameToSheet[name];
    if (!sh) return;
    ss.setActiveSheet(sh);
    ss.moveActiveSheet(pos);
    pos++;
  });
}

/* =========================================================================
   END
   ========================================================================= */
