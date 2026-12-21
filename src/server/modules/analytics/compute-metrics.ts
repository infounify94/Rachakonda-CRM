export interface DurationBucket {
  key: "under_30s" | "30s_to_2m" | "2m_to_5m" | "over_5m";
  label: string;
  count: number;
  pct: number;
}

export function buildDurationBuckets(connectedDurations: number[]): DurationBucket[] {
  const total = connectedDurations.length;
  const counts = {
    under_30s: 0,
    "30s_to_2m": 0,
    "2m_to_5m": 0,
    over_5m: 0,
  };

  for (const sec of connectedDurations) {
    if (sec < 30) counts.under_30s += 1;
    else if (sec < 120) counts["30s_to_2m"] += 1;
    else if (sec <= 300) counts["2m_to_5m"] += 1;
    else counts.over_5m += 1;
  }

  const pct = (n: number) => (total > 0 ? Number(((n / total) * 100).toFixed(1)) : 0);

  return [
    { key: "under_30s", label: "< 30s (Quick / Wrong No.)", count: counts.under_30s, pct: pct(counts.under_30s) },
    { key: "30s_to_2m", label: "30s – 2m (Brief Intro)", count: counts["30s_to_2m"], pct: pct(counts["30s_to_2m"]) },
    { key: "2m_to_5m", label: "2m – 5m (Discovery)", count: counts["2m_to_5m"], pct: pct(counts["2m_to_5m"]) },
    { key: "over_5m", label: "> 5m (Deep Counselling)", count: counts.over_5m, pct: pct(counts.over_5m) },
  ];
}

export type BreakAdherenceState = "OK" | "WARNING" | "BREACHED";

export function computeBreakAdherence(
  breakMinutesToday: number,
  allowanceMinutes: number,
): { pctUsed: number; state: BreakAdherenceState } {
  if (allowanceMinutes <= 0) {
    return { pctUsed: breakMinutesToday > 0 ? 100 : 0, state: breakMinutesToday > 0 ? "BREACHED" : "OK" };
  }
  const pctUsed = Math.round((breakMinutesToday / allowanceMinutes) * 100);
  if (pctUsed >= 100) return { pctUsed, state: "BREACHED" };
  if (pctUsed >= 80) return { pctUsed, state: "WARNING" };
  return { pctUsed, state: "OK" };
}

export function computeFirstContactSla(
  leads: { assignedAt: Date | null; firstContactedAt: Date | null }[],
  slaMinutes = 15,
): { evaluated: number; withinSla: number; slaPct: number; slaMinutes: number } {
  const assigned = leads.filter((l) => l.assignedAt !== null);
  if (assigned.length === 0) {
    return { evaluated: 0, withinSla: 0, slaPct: 0, slaMinutes };
  }
  const maxMs = slaMinutes * 60_000;
  let withinSla = 0;
  for (const l of assigned) {
    if (l.firstContactedAt && l.assignedAt) {
      const diff = l.firstContactedAt.getTime() - l.assignedAt.getTime();
      if (diff <= maxMs) withinSla += 1;
    }
  }
  return {
    evaluated: assigned.length,
    withinSla,
    slaPct: Number(((withinSla / assigned.length) * 100).toFixed(1)),
    slaMinutes,
  };
}

export const HEATMAP_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const HEATMAP_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const;

export interface HeatmapRow {
  dayIndex: number; // 0 = Mon ... 6 = Sun
  dayLabel: string;
  cells: Record<number, { attempts: number; connected: number; connectRatePct: number }>;
}

/**
 * Computes a 7x13 (Mon-Sun x 8am-8pm IST) calling connect-rate heatmap.
 */
export function build7x24Heatmap(
  calls: { startedAt: Date; isConnected: boolean }[],
): HeatmapRow[] {
  const rows: HeatmapRow[] = HEATMAP_DAYS.map((dayLabel, dayIndex) => {
    const cells: HeatmapRow["cells"] = {};
    for (const h of HEATMAP_HOURS) {
      cells[h] = { attempts: 0, connected: 0, connectRatePct: 0 };
    }
    return { dayIndex, dayLabel, cells };
  });

  const istFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  });

  const dayMap: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };

  for (const c of calls) {
    const parts = istFormatter.formatToParts(c.startedAt);
    const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
    const hourStr = parts.find((p) => p.type === "hour")?.value ?? "09";
    const dayIdx = dayMap[weekday] ?? 0;
    const hr = Number.parseInt(hourStr, 10);
    if (hr < 8 || hr > 20) continue;

    const cell = rows[dayIdx].cells[hr];
    cell.attempts += 1;
    if (c.isConnected) cell.connected += 1;
    cell.connectRatePct =
      cell.attempts > 0 ? Number(((cell.connected / cell.attempts) * 100).toFixed(1)) : 0;
  }

  return rows;
}

export interface DailyCallTrendPoint {
  dateIso: string;
  label: string;
  attempts: number;
  connected: number;
  connectRatePct: number;
  talkMinutes: number;
}

export function buildDayWiseCallingTrend(
  calls: { startedAt: Date; isConnected: boolean; connectedDurationSeconds: number }[],
  now = new Date(),
  days = 14,
): DailyCallTrendPoint[] {
  const bucketCount = Math.min(Math.max(days, 1), 30);
  const istDateFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const labelFmt = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  });

  const dayMap = new Map<string, DailyCallTrendPoint>();
  for (let i = bucketCount - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000);
    const iso = istDateFmt.format(d);
    dayMap.set(iso, {
      dateIso: iso,
      label: labelFmt.format(d),
      attempts: 0,
      connected: 0,
      connectRatePct: 0,
      talkMinutes: 0,
    });
  }

  for (const c of calls) {
    const iso = istDateFmt.format(c.startedAt);
    const point = dayMap.get(iso);
    if (!point) continue;
    point.attempts += 1;
    if (c.isConnected) {
      point.connected += 1;
      point.talkMinutes += c.connectedDurationSeconds / 60;
    }
  }

  return Array.from(dayMap.values()).map((p) => ({
    ...p,
    talkMinutes: Math.round(p.talkMinutes),
    connectRatePct: p.attempts > 0 ? Number(((p.connected / p.attempts) * 100).toFixed(1)) : 0,
  }));
}

export interface HourlyConnectPoint {
  hour: number;
  label: string;
  attempts: number;
  connected: number;
  connectRatePct: number;
}

export function buildHourlyConnectRate(
  calls: { startedAt: Date; isConnected: boolean }[],
): HourlyConnectPoint[] {
  const map = new Map<number, { attempts: number; connected: number }>();
  for (const h of HEATMAP_HOURS) {
    map.set(h, { attempts: 0, connected: 0 });
  }

  const istHourFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hour12: false,
  });

  for (const c of calls) {
    const hr = Number.parseInt(istHourFmt.format(c.startedAt), 10);
    const entry = map.get(hr);
    if (!entry) continue;
    entry.attempts += 1;
    if (c.isConnected) entry.connected += 1;
  }

  return HEATMAP_HOURS.map((h) => {
    const entry = map.get(h)!;
    const label = h > 12 ? `${h - 12}p` : h === 12 ? "12p" : `${h}a`;
    return {
      hour: h,
      label,
      attempts: entry.attempts,
      connected: entry.connected,
      connectRatePct:
        entry.attempts > 0 ? Number(((entry.connected / entry.attempts) * 100).toFixed(1)) : 0,
    };
  });
}

export interface RepeatCallBucket {
  bucket: "1st Attempt" | "2nd Attempt" | "3rd+ Attempt";
  attempts: number;
  connected: number;
  interested: number;
  connectRatePct: number;
  interestRatePct: number;
}

export function buildRepeatCallAnalysis(
  calls: { leadId: string; startedAt: Date; isConnected: boolean; isInterested: boolean }[],
): RepeatCallBucket[] {
  const byLead = new Map<string, typeof calls>();
  for (const c of calls) {
    const arr = byLead.get(c.leadId) ?? [];
    arr.push(c);
    byLead.set(c.leadId, arr);
  }

  const stats: Record<RepeatCallBucket["bucket"], { attempts: number; connected: number; interested: number }> = {
    "1st Attempt": { attempts: 0, connected: 0, interested: 0 },
    "2nd Attempt": { attempts: 0, connected: 0, interested: 0 },
    "3rd+ Attempt": { attempts: 0, connected: 0, interested: 0 },
  };

  for (const list of byLead.values()) {
    list.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    list.forEach((c, idx) => {
      const key: RepeatCallBucket["bucket"] =
        idx === 0 ? "1st Attempt" : idx === 1 ? "2nd Attempt" : "3rd+ Attempt";
      stats[key].attempts += 1;
      if (c.isConnected) stats[key].connected += 1;
      if (c.isInterested) stats[key].interested += 1;
    });
  }

  return (["1st Attempt", "2nd Attempt", "3rd+ Attempt"] as const).map((bucket) => {
    const s = stats[bucket];
    return {
      bucket,
      attempts: s.attempts,
      connected: s.connected,
      interested: s.interested,
      connectRatePct: s.attempts > 0 ? Number(((s.connected / s.attempts) * 100).toFixed(1)) : 0,
      interestRatePct: s.connected > 0 ? Number(((s.interested / s.connected) * 100).toFixed(1)) : 0,
    };
  });
}

export interface FollowUpAgeingBucket {
  key: "on_time" | "overdue_1_2d" | "overdue_3_7d" | "overdue_7d_plus";
  label: string;
  count: number;
  pct: number;
}

export function buildFollowUpAgeing(
  tasks: { status: string; dueAt: Date }[],
  now = new Date(),
): FollowUpAgeingBucket[] {
  const pending = tasks.filter((t) => t.status === "PENDING");
  const counts = {
    on_time: 0,
    overdue_1_2d: 0,
    overdue_3_7d: 0,
    overdue_7d_plus: 0,
  };

  for (const t of pending) {
    const overdueMs = now.getTime() - t.dueAt.getTime();
    if (overdueMs <= 0) {
      counts.on_time += 1;
    } else {
      const overdueDays = overdueMs / 86_400_000;
      if (overdueDays <= 2) counts.overdue_1_2d += 1;
      else if (overdueDays <= 7) counts.overdue_3_7d += 1;
      else counts.overdue_7d_plus += 1;
    }
  }

  const total = pending.length;
  const pct = (n: number) => (total > 0 ? Number(((n / total) * 100).toFixed(1)) : 0);

  return [
    { key: "on_time", label: "Upcoming / On Time", count: counts.on_time, pct: pct(counts.on_time) },
    { key: "overdue_1_2d", label: "1–2 Days Overdue", count: counts.overdue_1_2d, pct: pct(counts.overdue_1_2d) },
    { key: "overdue_3_7d", label: "3–7 Days Overdue", count: counts.overdue_3_7d, pct: pct(counts.overdue_3_7d) },
    { key: "overdue_7d_plus", label: "> 7 Days Overdue", count: counts.overdue_7d_plus, pct: pct(counts.overdue_7d_plus) },
  ];
}
