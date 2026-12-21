import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  normalizeImportRow,
  parseSpreadsheetBuffer,
  suggestColumnMapping,
} from "../src/server/modules/imports/parse-file";

describe("CSV / TSV / XLSX Import Parser", () => {
  it("strips UTF-8 BOM and maps Indian coaching CSV headers accurately", async () => {
    const csv =
      "\uFEFFStudent Name,Mobile Number,Parent Name,Parent Mobile,Course,District,Mandal,Village/Town,Free/Paid,Notes\n" +
      "Kiran Kumar,9876543210,Suresh Rao,9876543211,EAPCET,Karimnagar,Jagtial,Jagtial Town,Paid,Evening batch\n";
    const res = await parseSpreadsheetBuffer(Buffer.from(csv, "utf8"), "leads.csv");

    expect(res.headers[0]).toBe("Student Name");
    expect(res.rows).toHaveLength(1);

    const mapping = suggestColumnMapping(res.headers);
    expect(mapping.studentName).toBe("Student Name");
    expect(mapping.primaryPhone).toBe("Mobile Number");
    expect(mapping.guardianPhone).toBe("Parent Mobile");
    expect(mapping.district).toBe("District");
    expect(mapping.mandal).toBe("Mandal");
    expect(mapping.coachingType).toBe("Free/Paid");

    const norm = normalizeImportRow(res.rows[0], {
      ...mapping,
      primaryPhone: mapping.primaryPhone!,
    });
    expect(norm.valid).toBe(true);
    expect(norm.primaryPhoneE164).toBe("+919876543210");
    expect(norm.guardianPhoneE164).toBe("+919876543211");
    expect(norm.district).toBe("Karimnagar");
    expect(norm.mandal).toBe("Jagtial");
    expect(norm.coachingType).toBe("PAID");
  });

  it("parses .xlsx numeric phones, richText, and formula cells without scientific notation", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Leads");
    ws.addRow(["Student", "Phone", "Course", "District"]);
    ws.addRow([
      { richText: [{ text: "Swathi " }, { text: "Reddy" }] },
      9848012345,
      { formula: '"POLYCET"', result: "POLYCET" },
      "Warangal",
    ]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const res = await parseSpreadsheetBuffer(buf, "batch.xlsx");
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].Student).toBe("Swathi Reddy");
    expect(res.rows[0].Phone).toBe("9848012345");
    expect(res.rows[0].Course).toBe("POLYCET");
  });

  it("returns undefined primaryPhone when no phone column matches instead of guessing col 0", () => {
    const mapping = suggestColumnMapping(["S.No", "Student Name", "District"]);
    expect(mapping.primaryPhone).toBeUndefined();
  });

  it("gives a helpful error for legacy .xls binary spreadsheets", async () => {
    await expect(parseSpreadsheetBuffer(Buffer.from("dummy"), "old.xls")).rejects.toThrow(/save as \.xlsx/i);
  });
});
