/**
 * Normalizes Indian district spelling variants without mutating stored database records.
 * Allows grouping e.g. "RANGAREDDY" + "RANGA REDDY" and "MEDCHAL" + "MEDCHAL MALKAJGIRI".
 */

const DISTRICT_GROUPS: { canonical: string; aliases: string[] }[] = [
  { canonical: "RANGA REDDY", aliases: ["RANGA REDDY", "RANGAREDDY", "R.R. DISTRICT", "RR DISTRICT", "R.R"] },
  {
    canonical: "MEDCHAL MALKAJGIRI",
    aliases: ["MEDCHAL MALKAJGIRI", "MEDCHAL-MALKAJGIRI", "MEDCHAL", "MALKAJGIRI"],
  },
  { canonical: "YADADRI BHUVANAGIRI", aliases: ["YADADRI BHUVANAGIRI", "YADADRI", "BHUVANAGIRI", "YADADRI-BHUVANAGIRI"] },
  { canonical: "JOGULAMBA GADWAL", aliases: ["JOGULAMBA GADWAL", "GADWAL", "JOGULAMBA"] },
  { canonical: "BHADRADRI KOTHAGUDEM", aliases: ["BHADRADRI KOTHAGUDEM", "BHADRADRI", "KOTHAGUDEM"] },
  { canonical: "JAYASHANKAR BHUPALPALLY", aliases: ["JAYASHANKAR BHUPALPALLY", "BHUPALPALLY", "JAYASHANKAR"] },
  { canonical: "KUMURAM BHEEM ASIFABAD", aliases: ["KUMURAM BHEEM ASIFABAD", "KOMARAM BHEEM", "KUMURAM BHEEM", "ASIFABAD"] },
  { canonical: "RAJANNA SIRCILLA", aliases: ["RAJANNA SIRCILLA", "SIRCILLA", "RAJANNA"] },
  { canonical: "MAHABUBNAGAR", aliases: ["MAHABUBNAGAR", "MEHBOOBNAGAR", "MAHABOOBNAGAR"] },
  { canonical: "HANUMAKONDA", aliases: ["HANUMAKONDA", "HANAMKONDA"] },
  { canonical: "WARANGAL", aliases: ["WARANGAL", "WARANGAL RURAL", "WARANGAL URBAN"] },
  { canonical: "PEDDAPALLI", aliases: ["PEDDAPALLI", "PEDDAPALLY"] },
  { canonical: "SIDDIPET", aliases: ["SIDDIPET", "SIDDIPETT"] },
  { canonical: "HYDERABAD", aliases: ["HYDERABAD", "SECUNDERABAD", "HYD"] },
];

const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const g of DISTRICT_GROUPS) {
  for (const a of g.aliases) {
    ALIAS_TO_CANONICAL.set(a.toUpperCase(), g.canonical);
  }
}

export function cleanDistrictText(raw?: string | null): string {
  return String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

export function normalizeDistrictKey(raw?: string | null): string {
  const cleaned = cleanDistrictText(raw);
  if (!cleaned) return "(UNSPECIFIED)";
  return ALIAS_TO_CANONICAL.get(cleaned) ?? cleaned;
}

export function getDistrictMatchTerms(canonicalOrRaw: string): string[] {
  const key = normalizeDistrictKey(canonicalOrRaw);
  const group = DISTRICT_GROUPS.find((g) => g.canonical === key);
  if (group) return Array.from(new Set([group.canonical, ...group.aliases]));
  const cleaned = cleanDistrictText(canonicalOrRaw);
  return cleaned ? [cleaned] : [];
}
