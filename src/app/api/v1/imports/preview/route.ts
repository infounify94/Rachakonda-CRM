import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import {
  normalizeImportRow,
  parseSpreadsheetBuffer,
  suggestColumnMapping,
  type ColumnMapping,
} from "@/server/modules/imports/parse-file";

const MAX_IMPORT_BYTES = 30 * 1024 * 1024; // 30 MB

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:import" });
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const mappingRaw = formData.get("mapping");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "MISSING_FILE", message: "Please upload a CSV, TSV, or XLSX file" },
        { status: 400 },
      );
    }
    if (file.size === 0) {
      return NextResponse.json(
        { error: "EMPTY_FILE", message: "The uploaded file is empty." },
        { status: 400 },
      );
    }
    if (file.size > MAX_IMPORT_BYTES) {
      return NextResponse.json(
        { error: "FILE_TOO_LARGE", message: "Maximum upload size is 30 MB. Split very large files into smaller batches." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const { headers, rows } = await parseSpreadsheetBuffer(buffer, file.name);
    if (headers.length === 0 || rows.length === 0) {
      return NextResponse.json(
        {
          error: "NO_DATA_ROWS",
          message: "No headers or data rows found. Ensure Row 1 contains column names and data starts on Row 2.",
        },
        { status: 400 },
      );
    }

    const suggested = suggestColumnMapping(headers);
    let mapping: ColumnMapping = {
      ...suggested,
      primaryPhone: suggested.primaryPhone ?? "",
    };
    if (mappingRaw) {
      try {
        const parsedMap = JSON.parse(String(mappingRaw)) as Partial<ColumnMapping>;
        mapping = {
          ...parsedMap,
          primaryPhone: parsedMap.primaryPhone ?? "",
        };
      } catch {
        return NextResponse.json(
          { error: "INVALID_MAPPING", message: "Invalid column mapping JSON" },
          { status: 400 },
        );
      }
    }

    const needsMapping = !mapping.primaryPhone || !headers.includes(mapping.primaryPhone);

    const normalized = rows.map((row, idx) => ({
      rowIndex: idx + 2,
      ...normalizeImportRow(row, mapping),
    }));

    const validPhones = Array.from(
      new Set(
        normalized
          .map((r) => r.primaryPhoneE164)
          .filter((p): p is string => Boolean(p)),
      ),
    );

    const existingMap = new Map<string,{leadCode:string}>();
    for (let offset = 0; offset < validPhones.length; offset += 1000) {
      const matches = await prisma.lead.findMany({
        where: { primaryPhoneE164: { in: validPhones.slice(offset, offset + 1000) } },
        select: { primaryPhoneE164: true, leadCode: true },
      });
      for (const lead of matches) existingMap.set(lead.primaryPhoneE164, lead);
    }

    const seenInFile = new Set<string>();
    const previewRows = normalized.slice(0, 50).map((r) => {
      let status: "NEW" | "MERGE_EXISTING" | "DUPLICATE_IN_FILE" | "INVALID" = "NEW";
      if (!r.valid || !r.primaryPhoneE164) {
        status = "INVALID";
      } else if (seenInFile.has(r.primaryPhoneE164)) {
        status = "DUPLICATE_IN_FILE";
      } else if (existingMap.has(r.primaryPhoneE164)) {
        status = "MERGE_EXISTING";
      }
      if (r.primaryPhoneE164) seenInFile.add(r.primaryPhoneE164);

      return {
        ...r,
        status,
        existingLeadCode: r.primaryPhoneE164 ? existingMap.get(r.primaryPhoneE164)?.leadCode ?? null : null,
      };
    });

    const fullSeen = new Set<string>();
    let insertCount = 0;
    let mergeCount = 0;
    let invalidCount = 0;
    let duplicateInFileCount = 0;
    for (const r of normalized) {
      if (!r.valid || !r.primaryPhoneE164) {
        invalidCount++;
      } else if (fullSeen.has(r.primaryPhoneE164)) {
        duplicateInFileCount++;
      } else if (existingMap.has(r.primaryPhoneE164)) {
        mergeCount++;
        fullSeen.add(r.primaryPhoneE164);
      } else {
        insertCount++;
        fullSeen.add(r.primaryPhoneE164);
      }
    }

    const mappedHeaders = new Set(Object.values(mapping).filter(Boolean) as string[]);
    const extraColumns = headers.filter((h) => !mappedHeaders.has(h));

    return NextResponse.json({
      fileName: file.name,
      headers,
      extraColumns,
      mapping,
      needsMapping,
      counts: {
        totalRows: rows.length,
        insertCount,
        mergeCount,
        duplicateInFileCount,
        invalidCount,
      },
      previewRows,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: "PARSE_ERROR",
        message: error instanceof Error ? error.message : "Failed to parse spreadsheet",
      },
      { status: 400 },
    );
  }
}
