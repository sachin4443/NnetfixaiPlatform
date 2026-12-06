# User guide — Employees and the Import center

## 1. Employees

Menu: **People → Employees**.

![Employee directory](../screenshots/employees/01-employee-directory.png)

- The cards at the top show the totals: all employees, active, on leave or notice period, and joined this month.
- **Search** looks in Employee ID, name, email, mobile and PAN. Filters: company, department, status and employment type.
- **Excel** and **PDF** download exactly the filtered list.
  - Excel needs the **Export** right on *Employee records*.
  - PDF needs **Print** or **Export**.
  - Salary, bank and masked Aadhaar columns appear only for users who also have **View** on *Employee salary & bank*.

### Add or edit an employee

Click **New employee** (needs **Add**). To change a record, open the employee and click **Edit** (needs **Edit**).

![New employee](../screenshots/employees/02-new-employee-form.png)

- **Required:** company, Employee ID and full name. Every employee belongs to one company of your organisation.
- **Checked on save:**
  - format of email, mobile, PAN, IFSC, PIN and Aadhaar (12 digits);
  - real calendar dates;
  - leaving date is not before joining date;
  - no duplicate Employee ID or email;
  - the reporting manager does not create a loop.
- Mistakes are shown under each field:

![Validation](../screenshots/employees/03-form-validation.png)

**Salary, bank & Aadhaar**
- Only users with **Edit** on *Employee salary & bank* see and change this section.
- Account number and Aadhaar are stored encrypted and always shown masked (for example XXXX XXXX 0123).
- To keep the saved number, leave the field blank.

### Profile, documents, team, history

Click an employee to open the profile.

![Profile](../screenshots/employees/04-employee-profile.png)

**Showing a full number**
- The eye icon shows a full account number or Aadhaar number.
- It needs **Edit** on *Employee salary & bank*.
- Every time it is used, it is written to the employee's history.

**Documents**
- Choose the document type and an optional expiry date, then click **Upload**.
- Allowed file types: PDF, JPG, PNG, WEBP, Word, Excel or text, up to 15 MB.
- A file whose content does not match its type is refused.
- Files are kept in your organisation's own folder.

![Documents](../screenshots/employees/05-employee-documents.png)

**Team** lists the employee's direct reports.

**History** shows who created the record, what changed (salary changes appear only as "changed"), uploads, deletions and every time a full number was shown.

![History](../screenshots/employees/06-employee-history.png)

**Delete** needs the **Delete** right.
- An employee who still has people reporting to them cannot be deleted. Move those people to another manager first.
- The employee's history is kept after the delete.

### Departments & designations

Use the **Departments & designations** tab to add, edit, deactivate or delete these entries.
- A department or designation that employees still use cannot be deleted. Mark it inactive instead.

![Masters](../screenshots/employees/07-departments-designations.png)

## 2. Import center (Excel)

Menu: **Data & integrations → Import center**. You see only the types you hold the **Import** right for:
- *Employee records* covers Employees, Departments and Designations.
- *Organisation records* covers Companies.

![Choose type](../screenshots/employees/08-import-choose-type.png)

1. **Select the type**, then **Download template**.
   - The template has a *Data* sheet (required columns are marked \*) and an *Instructions* sheet with the allowed values.
   - Your own files also work, with any column order and header names.
2. **Upload** the file: .xlsx, .xls or .csv, up to 5,000 rows. Then click **Upload & validate**.

   ![Upload](../screenshots/employees/09-import-upload.png)

3. **Columns.** Headers are matched automatically.
   - If a required column is not found, you choose which column of your file holds it.
   - You can also click **Change column mapping** at any time.
4. **Preview.** Every row is checked, and each row lists its own reasons. Nothing has been saved yet.
   - **Required fields:** must be filled in.
   - **Formats:** email, PAN, IFSC, Aadhaar and dates.
   - **GSTIN:** state code and check digit, and the GSTIN must contain the PAN.
   - **Duplicates:** inside the file, and against records already saved.
   - **References:** the company, department, designation and reporting manager must exist.
   - **Plan limit:** the number of companies your plan allows.
   - **Rights:** salary, bank and Aadhaar columns need the *Employee salary & bank* Edit right.

   ![Preview](../screenshots/employees/10-import-preview-errors.png)

   - **Error rows (Excel)** downloads the rows with problems and their reasons, so you can fix them and upload again.
5. **Confirm.** Choose one option:
   - **Import the valid rows** skips rows with errors.
   - **All or nothing** imports only when every row is valid. Otherwise everything is rolled back and nothing is saved.

   The rows are checked again at this moment, because data may have changed since the preview. The import runs in one database transaction. A reporting manager can be another row of the same file.
6. **Summary** shows the counts: imported and not imported.

![Summary](../screenshots/employees/11-import-summary.png)

**Import history** lists every upload: who uploaded it, when, the mode, the counts and the status. An error file is available for each one that had errors.
- An import runs only once.
- A validation older than 24 hours must be uploaded again.

![History](../screenshots/employees/12-import-history.png)

Aadhaar and bank numbers inside an uploaded file are kept encrypted until the import runs. After it runs they are removed from the stored copy.

## 3. Rights at a glance

| What | Right needed |
|---|---|
| See employees | View — Employee records |
| Add / edit / delete employees, departments, designations, documents | Add / Edit / Delete — Employee records |
| Excel export / PDF | Export / Print (or Export) — Employee records |
| See salary, bank, masked Aadhaar | View — Employee salary & bank |
| Change them, show full numbers | Edit — Employee salary & bank |
| Import employees, departments, designations | Import — Employee records |
| Import companies | Import — Organisation records |

The administrator sets these per role or per user in **Administration → User rights**.
