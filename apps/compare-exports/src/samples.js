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
  ];

  return { SAMPLES };
});
