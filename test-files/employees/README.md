# Employee & masters — sample import files (SAMPLE data)

Sab data **synthetic** hai (naam, PAN, GSTIN, bank — sab "SAMPLE"). Asli data mat daalna Git me.

Import **isi order me** kariye — har file pichli file ke masters use karti hai.

| # | File | Import center → type | Kya add hoga | Expected result |
|---|------|----------------------|--------------|-----------------|
| 1 | `1-companies.xlsx` | Companies | 3 companies: SMPL-MUM, SMPL-BLR, SMPL-DEL (valid GSTIN / PAN) | 3 imported, 0 failed |
| 2 | `2-departments.xlsx` | Departments | 8 departments: FIN, HR, LEG, TAX, IT, OPS, SAL, ADM | 8 imported |
| 3 | `3-designations.xlsx` | Designations | 10 designations (level 1–10): CEO … TRN | 10 imported |
| 4 | `4-employees-20.xlsx` | Employees | 20 employees SMP001–SMP020 — company, department, designation, reporting manager, joining date, CTC, bank, PAN, address, emergency contact | 20 imported |
| 5 | `5-users-and-roles.xlsx` | Users & roles | 8 portal users with roles (Super Administrator, Administrator, CEO / Platform Owner, Finance Team, Legal Team) | 8 imported, status "Pending" |

## Steps

1. Organisation admin se login → **Import center**.
2. Type chuniye → file upload → **Check file** (validate). Errors row-wise dikhenge.
3. **Import valid rows** dabaiye.
4. Companies ke baad, **Company groups** me group bana kar companies group me daaliye
   (jaise SMPL-MUM + SMPL-BLR → "West", SMPL-DEL → "North").
5. **Employees → New employee**: pehle **Group**, phir us group ki **Company** aayegi.
6. Users import ke baad **User rights** me har user ka role / rights dekh sakte hain; invitation
   wahi se bhejiye.

## Rights

- Companies: "Organisation records" par **Import** right.
- Departments / Designations / Employees: "Employee records" par **Import** right.
- Users & roles: "User directory" par **Import** right (organisation admin ke paas default hota hai).

Verified: naye organisation (Root se banaya) me paanchon files 0 errors ke saath import hui (3 + 8 + 10 + 20 + 8).
