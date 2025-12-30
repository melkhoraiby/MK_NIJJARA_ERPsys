* **## ARCHITECTURAL BREAKDOWN: THE 5-ROW CONFIGURATION ENGINE**

**This 5-row setup is the "Brain" of the **Nijjara** ERP. It transforms a simple Google Sheet into a **Relational Database Management System (RDBMS)** and a **UI Generator**.**

**Instead of writing code for every new field, you simply configure these 5 rows. The Backend (`Code.gs`) reads these rows to understand *how* to behave, and the Frontend (`index.html`) reads them to understand *what* to render.**

**---**

**### Row 1: The Code Key (Variable Name)**

*** **Purpose:** This is the internal variable name used by the Backend logic and the Database.**

*** **Format:** English, No Spaces, **Snake_Case** (e.g., `EMP_ID`, `**Usr_Email**`).**

*** **Rule:** Never change these after the system starts running, or you break the link to the data.**

*** **Example:** `**EMP_Mob_Main**`**

**### Row 2: The UI Label (Display Name)**

*** **Purpose:** This is strictly what the **User Sees** on the screen (Forms, Grids, Buttons).**

*** **Format:** 100% Arabic.**

*** **Flexibility:** You can change this anytime to fix spelling or improve naming without breaking the code.**

*** **Example:** `**رقم الموبايل **الأساسي**`

**### Row 3: The Layout Organizer (Tab Name)**

*** **Purpose:** Controls the **Tabs** inside the "Add/Edit" Modal. It groups related fields together to avoid long scrolling forms.**

*** **Format:** Arabic Group Names.**

*** **Logic:** All columns sharing the same name here will be grouped into one clickable tab in the popup.**

*** **Example:** `**بيانات**الاتصال**` (Contact Info)

**### Row 4: The Logic Controller (Data Type & Rules)**

*** **Purpose:** Defines **Behavior, Validation, and Automation**. This is the most powerful row.**

*** **Syntax:** `[Type]_[Validation]` (e.g., `**String_T**` or `**AutoG.EMP_F**`).**

*** **The Suffix Rule:****

**    * `_T` (True): **Mandatory**. The field gets a red `*`, and the system refuses to save if empty.**

**    * `_F` (False): **Optional**. The field can be left blank.**

**    **The "Smart Types" Family:****

**    * **Standard:** `String`, `Date`, `Number`, `Email`, `Boolean`.**

**    * **Dropdowns:****

**        * `**Dropdown|KEY**`: Static list from `**ENG_Dropdowns**`.**

**        * `**DynamicDD|TAB_NAME**.**Column_Header**`: Dynamic list fetching Arabic labels from another tab (e.g., `**DynamicDD|SYS_Roles.ROLE_Name_AR**`).**

**    * **Search:****

**        * `**Search|TAB_NAME**.(Column_Header1, Column_Header2, ....)`: Creates a "Type-ahead" search bar looking up another tab while specifying the columns where the function should search for the data in (e.g., `**Search|HRM_Employees**.(EMP_ID, **EMP_Name_ENm**EMP_Name_AR**, **EMP_Email**).

**    * **The "Auto" Family (Locked & Automated):****

**        * `**AutoG.PREFIX**`: **Auto-Generate**. Calculates the next ID (e.g., `**AutoG.USR**` -> USR-005).**

**        * `**AutoC.FUNC**`: **Auto-Create**. Calls a specific backend function (e.g., `**AutoC.GenUser**` creates a username).**

**        * `**AutoP.TAB.COL**`: **Auto-Populate**. Looks at a previously selected "Search" field and pulls related data (e.g., `**AutoP.HRM_Employees.EMP_Email**` pulls the email of the selected employee).**

**### Row 5: The Visibility Filter (Grid View)**

*** **Purpose:** Controls what columns appear in the **Main List View** (The Data Grid).**

*** **Values:****

**    * `SHOW`: The column appears in the table.**

**    * `HIDE` (or empty): The column is hidden in the list (but visible inside the detailed form).**

*** **Logic:** Keeps the interface clean. We don't need to see "Home Address" in the main list, but we need to see "Name" and "Mobile".**

**---**

**### VISUALIZATION (Vertical Slice)**

**Here is how a single column (e.g., **Role**) is defined using this architecture:**

**| Row | Content | Meaning |**

**| :--- | :--- | :--- |**

**| **1** | `**Role_ID**` | The Code looks for `**data.Role_ID**`. |**

**| **2** | `**الصلاحية**` | The User sees a label "**الصلاحية**". |**

**| **3** | `**بيانات**النظام**` | It appears inside the "System Data" tab in the form. |

**| **4** | `**DynamicDD|SYS_Roles_T**` | It's a Dropdown fetching from `**SYS_Roles**`, and it is **Mandatory** (`_T`). |**

**| **5** | `SHOW` | It will appear in the main user list. |**
