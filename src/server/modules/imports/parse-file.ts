import ExcelJS from "exceljs";
import Papa from "papaparse";
import { normalizeIndianPhone } from "@/lib/phone";
import type { CoachingType } from "@prisma/client";

export interface ParsedSheetData {
  headers: string[];
  rows: Record<string, string>[];
}

export interface ColumnMapping {
  studentName?: string;
  guardianName?: string;
  primaryPhone: string;
  guardianPhone?: string;
  email?: string;
  courseCode?: string;
  examYear?: string;
  city?: string;
  district?: string;
  mandal?: string;
  villageTown?: string;
  schoolCollege?: string;
  preferredCollege?: string;
  educationLevel?: string;
  coachingType?: string;
  preferredLanguage?: string;
  learningMode?: string;
  notes?: string;
}

function stripBom(input: string): string {
  return input.replace(/^\uFEFF/, "");
}

function extractExcelCellText(cellVal: unknown): string {
  if (cellVal === null || cellVal === undefined) return "";
  if (typeof cellVal === "string") return cellVal.trim();
  if (typeof cellVal === "number") {
    if (!Number.isFinite(cellVal)) return "";
    // Avoid scientific notation for 10–12 digit Indian phone numbers (e.g. 9.87654E+09)
    if (Number.isInteger(cellVal) || Math.abs(cellVal) >= 1e7) {
      return Math.round(cellVal).toFixed(0);
    }
    return String(cellVal).trim();
  }
  if (typeof cellVal === "boolean") return cellVal ? "Yes" : "No";
  if (cellVal instanceof Date) {
    return Number.isNaN(cellVal.getTime()) ? "" : cellVal.toISOString().slice(0, 10);
  }
  if (typeof cellVal === "object") {
    const obj = cellVal as Record<string, unknown>;
    if ("richText" in obj && Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => (part && typeof part === "object" && "text" in part ? String(part.text ?? "") : ""))
        .join("")
        .trim();
    }
    if ("result" in obj && obj.result !== undefined && obj.result !== null) {
      return extractExcelCellText(obj.result);
    }
    if ("text" in obj && obj.text !== undefined && obj.text !== null) {
      return extractExcelCellText(obj.text);
    }
    if ("hyperlink" in obj && typeof obj.hyperlink === "string") {
      return obj.hyperlink.replace(/^mailto:/i, "").trim();
    }
  }
  return String(cellVal).trim();
}

function sanitizeHeader(raw: string, fallbackIndex: number): string {
  const cleaned = stripBom(raw).replace(/\s+/g, " ").trim();
  return cleaned || `Column_${fallbackIndex}`;
}

export async function parseSpreadsheetBuffer(
  buffer: Buffer,
  fileName: string,
): Promise<ParsedSheetData> {
  const lower = fileName.trim().toLowerCase();

  if (lower.endsWith(".xls")) {
    throw new Error(
      "Legacy .xls binary format is not supported. Please open it in Excel / Google Sheets and save as .xlsx or .csv, then upload again.",
    );
  }

  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt")) {
    const text = stripBom(buffer.toString("utf8"));
    const delimiter = lower.endsWith(".tsv") ? "\t" : undefined;
    const parsed = Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: "greedy",
      delimiter,
      transformHeader: (h, idx) => sanitizeHeader(h, idx + 1),
    });

    if (parsed.errors.length > 0 && (!parsed.data || parsed.data.length === 0)) {
      throw new Error(`Could not read CSV file: ${parsed.errors[0].message}`);
    }

    const headers = (parsed.meta.fields ?? []).filter((h) => h.length > 0);
    const rows = (parsed.data ?? [])
      .map((row) => {
        const cleaned: Record<string, string> = {};
        let hasValue = false;
        for (const h of headers) {
          const val = row[h] !== undefined && row[h] !== null ? String(row[h]).trim() : "";
          if (val) hasValue = true;
          cleaned[h] = val;
        }
        return hasValue ? cleaned : null;
      })
      .filter((r): r is Record<string, string> => r !== null);

    return { headers, rows };
  }

  if (lower.endsWith(".xlsx")) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const worksheet =
      workbook.worksheets.find((ws) => ws.rowCount > 0 && ws.columnCount > 0) ??
      workbook.worksheets[0];
    if (!worksheet) return { headers: [], rows: [] };

    let headerRowNumber = 0;
    let maxCol = 0;
    const headers: string[] = [];
    const seenHeaders = new Map<string, number>();

    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (headerRowNumber === 0) {
        headerRowNumber = rowNumber;
        maxCol = Math.max(row.cellCount, worksheet.columnCount);
        for (let c = 1; c <= maxCol; c++) {
          const rawHeader = extractExcelCellText(row.getCell(c).value);
          const base = sanitizeHeader(rawHeader, c);
          const seen = seenHeaders.get(base) ?? 0;
          seenHeaders.set(base, seen + 1);
          headers.push(seen > 0 ? `${base}_${seen + 1}` : base);
        }
      }
    });

    if (headerRowNumber === 0 || headers.length === 0) {
      return { headers: [], rows: [] };
    }

    const rows: Record<string, string>[] = [];
    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber <= headerRowNumber) return;
      const record: Record<string, string> = {};
      let hasAnyValue = false;
      for (let c = 1; c <= headers.length; c++) {
        const strVal = extractExcelCellText(row.getCell(c).value);
        if (strVal) hasAnyValue = true;
        record[headers[c - 1]] = strVal;
      }
      if (hasAnyValue) rows.push(record);
    });

    return { headers, rows };
  }

  throw new Error("Unsupported file format. Please upload a .csv, .tsv, or .xlsx file.");
}

export function suggestColumnMapping(headers: string[]): Partial<ColumnMapping> {
  const findMatch = (patterns: RegExp[], exclude?: RegExp) =>
    headers.find((h) => {
      const lower = h.toLowerCase().trim();
      if (exclude && exclude.test(lower)) return false;
      return patterns.some((p) => p.test(lower));
    });

  return {
    studentName: findMatch(
      [
        /student.*name/,
        /name.*student/,
        /^student$/,
        /^s\.?\s*name$/,
        /^name$/,
        /full.?name/,
        /lead.?name/,
        /first.?name/,
        /candidate/,
        /applicant/,
      ],
      /parent|guardian|father|mother|school|college|campaign/,
    ),
    guardianName: findMatch(
      [/parent/, /guardian/, /father/, /mother/],
      /phone|mobile|number|no\.?$|contact|cell|ph/,
    ),
    primaryPhone: findMatch(
      [/mobile/, /phone/, /contact/, /whatsapp/, /\bcell\b/, /\bmob\b/, /\bph\.?\b/, /\btel\b/, /number/],
      /parent|guardian|father|mother|alt|secondary|roll|hall|ticket|serial|s\.?\s*no|id/,
    ),
    guardianPhone: findMatch([
      /parent.*(phone|mobile|no|num|contact)/,
      /guardian.*(phone|mobile|no|num|contact)/,
      /father.*(phone|mobile|no|num|contact)/,
      /alt.*(phone|mobile|no|num|contact)/,
      /secondary/,
    ]),
    email: findMatch([/email/, /e-mail/, /\bmail\b/]),
    courseCode: findMatch([/course/, /exam/, /program/, /stream/, /group/]),
    examYear: findMatch([/exam.*year/, /year/, /attempt/, /target.*year/, /batch/]),
    district: findMatch([/district/, /\bdist\b/]),
    mandal: findMatch([/mandal/, /taluk/, /tehsil/, /block/]),
    villageTown: findMatch([/village/, /town/, /area/, /locality/]),
    city: findMatch([/city/, /location/, /place/]),
    schoolCollege: findMatch([/school/, /inter.*college/, /junior.*college/, /current.*college/], /prefer/),
    preferredCollege: findMatch([/prefer.*college/, /target.*college/]),
    educationLevel: findMatch([/class/, /qualif/, /education/, /ssc|inter/, /study/]),
    coachingType: findMatch([/free.*paid/, /coaching.*type/, /fee.*type/, /scheme/]),
    preferredLanguage: findMatch([/lang/, /medium/]),
    learningMode: findMatch([/mode/, /online.*offline/]),
    notes: findMatch([/note/, /remark/, /comment/, /feedback/]),
  };
}

function normalizeCoachingType(raw: string | null): CoachingType | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower.includes("paid")) return "PAID";
  if (lower.includes("free") || lower.includes("scholar")) return "FREE";
  if (lower.includes("undecided")) return "UNDECIDED";
  return null;
}

export function normalizeImportRow(row: Record<string, string>, mapping: ColumnMapping) {
  const rawPhone = mapping.primaryPhone ? String(row[mapping.primaryPhone] ?? "").trim() : "";
  const phoneRes = normalizeIndianPhone(rawPhone);
  const rawGuardianPhone = mapping.guardianPhone ? String(row[mapping.guardianPhone] ?? "").trim() : "";
  const guardianPhoneRes = rawGuardianPhone ? normalizeIndianPhone(rawGuardianPhone) : null;

  const studentName =
    (mapping.studentName ? String(row[mapping.studentName] ?? "").trim() : "") || "Unnamed Enquiry";
  const examYearRaw = mapping.examYear ? String(row[mapping.examYear] ?? "").trim() : "";
  const examYearMatch = examYearRaw.match(/\b(20\d{2})\b/);
  const examYearNum = examYearMatch ? Number.parseInt(examYearMatch[1], 10) : null;

  const districtVal = mapping.district ? row[mapping.district]?.trim() || null : null;
  const cityVal = mapping.city ? row[mapping.city]?.trim() || null : null;
  const coachingTypeRaw = mapping.coachingType ? row[mapping.coachingType]?.trim() || null : null;

  return {
    valid: phoneRes.valid,
    error: phoneRes.error ?? null,
    primaryPhoneE164: phoneRes.e164,
    rawPhone,
    studentName: studentName.slice(0, 160),
    guardianName: mapping.guardianName ? row[mapping.guardianName]?.trim().slice(0, 160) || null : null,
    guardianPhoneE164: guardianPhoneRes?.valid ? guardianPhoneRes.e164 : null,
    email: mapping.email ? row[mapping.email]?.trim().toLowerCase().slice(0, 180) || null : null,
    courseRaw: mapping.courseCode ? row[mapping.courseCode]?.trim() || null : null,
    examYear: examYearNum && examYearNum >= 2024 && examYearNum <= 2035 ? examYearNum : null,
    city: (cityVal ?? districtVal)?.slice(0, 100) || null,
    district: districtVal?.slice(0, 100) || null,
    mandal: mapping.mandal ? row[mapping.mandal]?.trim().slice(0, 100) || null : null,
    villageTown: mapping.villageTown ? row[mapping.villageTown]?.trim().slice(0, 120) || null : null,
    schoolCollege: mapping.schoolCollege ? row[mapping.schoolCollege]?.trim().slice(0, 160) || null : null,
    preferredCollege: mapping.preferredCollege ? row[mapping.preferredCollege]?.trim().slice(0, 160) || null : null,
    educationLevel: mapping.educationLevel ? row[mapping.educationLevel]?.trim().slice(0, 80) || null : null,
    coachingType: normalizeCoachingType(coachingTypeRaw) ?? "FREE",
    preferredLanguage:
      (mapping.preferredLanguage ? row[mapping.preferredLanguage]?.trim().slice(0, 40) : "") || "Telugu",
    notes: mapping.notes ? row[mapping.notes]?.trim() || null : null,
  };
}
