/*
 * Sample files for trying the tool. Every name, email address, product and
 * amount here is made up. Each sample is a pair of exports of the same data,
 * one from an old system (Before) and one from a new system (After).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CompareExports = Object.assign(root.CompareExports || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Dates relative to today, so the sample never looks old: n months back
  // on a given day of the month (most days are above 12, so it's clear the
  // old system writes the month first), and n days back.
  const pad = (n) => String(n).padStart(2, "0");
  function monthsAgo(n, day) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() - n, day);
  }
  function daysAgo(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d;
  }
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const us = (d) => `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;

  // The HR migration: the old system writes US dates, thousands separators,
  // whole numbers and empty cells; the new one writes ISO dates, plain
  // amounts with two decimals and NULL. Each rule hides one kind of
  // difference, and three real changes are left when they're all on.
  const HR = [
    // id, first, last, email, department, job title, hired, FTE, salary, manager
    ["E-1001", "Amara", "Okafor", "amara.okafor@example.com", "Finance", "Head of finance", monthsAgo(98, 14), "1", "98,000", ""],
    ["E-1002", "Ben", "Hughes", "ben.hughes@example.com", "Finance", "Payroll officer", monthsAgo(77, 3), "1", "46,500", "E-1001"],
    ["E-1003", "Chloe", "Martin", "chloe.martin@example.com", "Finance", "Accounts assistant", monthsAgo(41, 22), "0.6", "31,200", "E-1001"],
    ["E-1004", "Dev", "Patel", "dev.patel@example.com", "People", "HR adviser", monthsAgo(64, 17), "1", "42,000", "E-1006"],
    ["E-1005", "Elena", "Rossi", "elena.rossi@example.com", "Warehouse", "Stock controller", monthsAgo(29, 9), "1", "35,750", "E-1009"],
    ["E-1006", "Femi", "Adeyemi", "femi.adeyemi@example.com", "People", "Head of people", monthsAgo(120, 25), "1", "91,000", ""],
    ["E-1007", "Grace", "Lee", "grace.lee@example.com", "Sales", "Account manager", monthsAgo(52, 13), "1", "48,000", "E-1010"],
    ["E-1008", "Hassan", "Ali", "hassan.ali@example.com", "Warehouse", "Picker", monthsAgo(14, 28), "0.5", "24,600", "E-1009"],
    ["E-1009", "Ines", "Moreau", "ines.moreau@example.com", "Warehouse", "Warehouse manager", monthsAgo(88, 19), "1", "61,500", ""],
    ["E-1010", "Jonas", "Berg", "jonas.berg@example.com", "Sales", "Sales manager", monthsAgo(70, 27), "1", "72,000", ""],
    ["E-1011", "Kofi", "Mensah", "kofi.mensah@example.com", "Sales", "Sales assistant", monthsAgo(7, 16), "0.8", "27,300", "E-1010"],
    ["E-1012", "Lina", "Haddad", "lina.haddad@example.com", "Finance", "Credit controller", monthsAgo(33, 24), "1", "38,900", "E-1001"],
  ];
  const HR_LEFT = "E-1007"; // left before the move, so not migrated
  const HR_NEW = ["E-1013", "Maya", "Novak", "maya.novak@example.com", "People", "HR assistant", daysAgo(2), "1", "29,500", "E-1006"];
  const HR_BEFORE_HEAD = "Employee ID,First name,Last name,Email,Department,Job title,Hire date,FTE,Annual salary,Manager ID,Status";
  const HR_AFTER_HEAD = "employee_id;first_name;last_name;email;department;job_title;hire_date;fte;annual_salary;manager_id;status;cost_centre";

  function hrBefore() {
    return HR.map((r) => {
      const row = r.slice();
      if (r[0] === "E-1003") row[2] = "Martin "; // a trailing space
      row[6] = us(r[6]);
      return [...row.map(csvCell), r[0] === HR_LEFT ? "Left" : "Active"].join(",");
    });
  }

  function hrAfter() {
    const changes = {
      "E-1002": { 5: "Senior payroll officer" }, // promoted after the extract: a real change
      "E-1005": { 3: "Elena.Rossi@example.com" }, // letter case only
      "E-1008": { 4: "Logistics" }, // department renamed: a real change
      "E-1011": { 8: "2,730" }, // a typing mistake: a real change
    };
    return HR.filter((r) => r[0] !== HR_LEFT).concat([HR_NEW]).map((r) => {
      const row = r.slice();
      Object.assign(row, changes[r[0]] || {});
      row[6] = iso(r[6]);
      row[7] = Number(r[7]).toFixed(2);
      row[8] = `${String(row[8]).replace(/,/g, "")}.00`;
      row[9] = r[9] || "NULL";
      return [...row, "Active", `CC-${r[4] === "Finance" ? 100 : r[4] === "People" ? 200 : r[4] === "Sales" ? 300 : 400}`].join(";");
    });
  }

  function csvCell(v) {
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  const SAMPLES = [
    {
      // Shows the most at once: renamed headers, an extra column, quoted
      // values, real changes, a number format change and a trailing space.
      id: "customers",
      label: "Customer list",
      before: {
        name: "customers-old-system.csv",
        // Windows line endings, as an older system on Windows would write them.
        text: [
          "Customer ID,Name,Email,City,Credit Limit,Status,Joined",
          "C-1001,Ana Lopez,ana.lopez@example.com,Riverton,5000,Active,2021-03-14",
          "C-1002,Ben Carter,ben.carter@example.com,Lakeview,2500,Active,2021-06-02",
          'C-1003,"Chen, Wei",wei.chen@example.com,Hillcrest,7500,Active,2022-01-19',
          "C-1004,Dana Fox,dana.fox@example.com,Riverton,1000,On hold,2022-04-08",
          "C-1005,Eli Moreno,eli.moreno@example.com,Maple Grove,12000,Active,2022-09-30",
          "C-1006,Farah Haddad,farah.h@example.com,Lakeview,3000,Active,2023-02-11",
          'C-1007,"Grace ""Gigi"" Kim",grace.kim@example.com,Brookside,4500,Active,2023-05-23',
          "C-1008,Hugo Silva ,hugo.silva@example.com,Hillcrest,2000,Active,2023-08-07",
          "C-1009,Ivy Turner,ivy.turner@example.com,Riverton,6000,Active,2023-11-15",
          "C-1010,Jon Becker,jon.becker@example.com,Maple Grove,1500,Closed,2024-01-09",
          "C-1011,Kara Singh,kara.singh@example.com,Brookside,8000,Active,2024-03-27",
          "C-1012,Leo Martin,leo.martin@example.com,Lakeview,2500,Active,2024-06-18",
        ].join("\r\n") + "\r\n",
      },
      after: {
        name: "customers-new-system.csv",
        text: [
          "customer_id,name,email,city,credit_limit,status,joined,source",
          "C-1001,Ana Lopez,ana.lopez@example.com,Riverton,5000,Active,2021-03-14,Migrated",
          "C-1002,Ben Carter,ben.carter@example.com,Lakeview,2500,Active,2021-06-02,Migrated",
          'C-1003,"Chen, Wei",wei.chen@example.com,Hillcrest,7500,Active,2022-01-19,Migrated',
          "C-1004,Dana Fox,dana.fox@example.com,Riverton,1000,Active,2022-04-08,Migrated",
          'C-1005,Eli Moreno,eli.moreno@example.com,Maple Grove,"12,000.00",Active,2022-09-30,Migrated',
          "C-1006,Farah Haddad,farah.haddad@example.com,Lakeview,3000,Active,2023-02-11,Migrated",
          'C-1007,"Grace ""Gigi"" Kim",grace.kim@example.com,Brookside,4500,Active,2023-05-23,Migrated',
          "C-1008,Hugo Silva,hugo.silva@example.com,Hillcrest,2000,Active,2023-08-07,Migrated",
          "C-1009,Ivy Turner,ivy.turner@example.com,Riverton,600,Active,2023-11-15,Migrated",
          "C-1011,Kara Singh,kara.singh@example.com,Brookside,8000,Active,2024-03-27,Migrated",
          "C-1012,Leo Martin,leo.martin@example.com,Lakeview,2500,Active,2024-06-18,Migrated",
          "C-1013,Mia Novak,mia.novak@example.com,Riverton,3500,Active,2026-11-30,New",
          "C-1014,Noor Aziz,noor.aziz@example.com,Maple Grove,2000,Active,2026-12-01,New",
        ].join("\n") + "\n",
      },
    },
    {
      // A comma-separated file against tab-separated text, the way it arrives
      // when copied out of a spreadsheet.
      id: "prices",
      label: "Product price list",
      before: {
        name: "prices-old-shop.csv",
        text: [
          "SKU,Product,Category,Price,In stock",
          'SKU-100,"Desk lamp, brass",Lighting,39.90,Yes',
          "SKU-101,Floor lamp,Lighting,89.00,Yes",
          'SKU-102,"Bookshelf, 5 shelves",Furniture,"1,249.00",No',
          "SKU-103,Reading chair,Furniture,349.50,Yes",
          "SKU-104,Wall clock,Decor,24.00,Yes",
          "SKU-105,Throw blanket,Textiles,45.00,Yes",
          "SKU-106,Cushion cover,Textiles,12.50,No",
          "SKU-107,Picture frame,Decor,18.75,Yes",
        ].join("\n") + "\n",
      },
      after: {
        name: "prices-new-shop.tsv",
        text: [
          "sku\tproduct\tcategory\tprice\tin_stock",
          "SKU-100\tDesk lamp, brass\tLighting\t39.9\tYes",
          "SKU-101\tFloor lamp\tLighting\t95.00\tYes",
          "SKU-102\tBookshelf, 5 shelves\tFurniture\t1249.00\tNo",
          "SKU-103\tReading chair\tFurniture\t349.50\tyes",
          "SKU-104\tWall clock\tDecor\t24.00\tYes",
          "SKU-106\tCushion cover\tTextiles\t12.50\tYes",
          "SKU-107\tPicture frame\tDecor\t18.75\tYes",
          "SKU-108\tTable runner\tTextiles\t22.00\tYes",
        ].join("\r\n") + "\r\n",
      },
    },
    {
      // One invoice was loaded twice into the new system. Dates are also
      // written differently, which the date rule can hide.
      id: "duplicate-key",
      label: "Invoices with a duplicate key",
      before: {
        name: "invoices-old.txt",
        text: [
          "Invoice No|Customer|Amount|Due date|Paid",
          "INV-2041|Ana Lopez|120.00|03/04/2026|Yes",
          "INV-2042|Ben Carter|89.50|03/11/2026|Yes",
          "INV-2043|Chen Wei|240.00|03/18/2026|No",
          "INV-2044|Dana Fox|56.25|03/25/2026|No",
          "INV-2045|Eli Moreno|1200.00|04/01/2026|No",
          "INV-2046|Farah Haddad|310.00|04/08/2026|No",
          "INV-2047|Grace Kim|75.00|04/15/2026|No",
        ].join("\n") + "\n",
      },
      after: {
        name: "invoices-new.csv",
        text: [
          "invoice_no,customer,amount,due_date,paid",
          "INV-2041,Ana Lopez,120.00,2026-03-04,Yes",
          "INV-2042,Ben Carter,89.50,2026-03-11,Yes",
          "INV-2043,Chen Wei,240.00,2026-03-18,No",
          "INV-2044,Dana Fox,56.25,2026-03-25,No",
          "INV-2044,Dana Fox,56.25,2026-03-25,No",
          "INV-2045,Eli Moreno,1200.00,2026-04-01,No",
          "INV-2046,Farah Haddad,301.00,2026-04-08,No",
          "INV-2047,Grace Kim,75.00,2026-04-15,No",
        ].join("\n") + "\n",
      },
    },
    {
      // An HR system migration check. Every matching rule has something to
      // hide: dates written two ways, thousands separators, 1 against 1.00,
      // an empty manager against NULL, a trailing space and a capital letter.
      id: "hr-migration",
      label: "HR system migration (employees)",
      before: {
        name: "employees-old-hr-system.csv",
        text: [HR_BEFORE_HEAD, ...hrBefore()].join("\r\n") + "\r\n",
      },
      after: {
        name: "employees-new-hr-system.csv",
        text: [HR_AFTER_HEAD, ...hrAfter()].join("\n") + "\n",
      },
    },
  ];

  return { SAMPLES };
});
