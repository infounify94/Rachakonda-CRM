import { formatIstDateInput, startOfIstDay } from "./date-ist";

export function istWeek(offset = 0, now = new Date()) {
  const today = startOfIstDay(now);
  const weekday = new Date(formatIstDateInput(today)).getUTCDay();
  const start = today.getTime() - ((weekday + 6) % 7 + 7 * offset) * 86400000;
  const days = Array.from({length:7}, (_, i) => formatIstDateInput(new Date(start + i * 86400000)));
  return { days, from: new Date(start), until: new Date(start + 7 * 86400000) };
}

export function csvCell(value: string | number) {
  const text = String(value);
  return '"' + (/^\s*[=+@-]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
}

export type WeeklyRow = {
  id:string; name:string; role:string; calls:number; connected:number; rate:number;
  seconds:number; average:number; students:number; pending:number; interested:number;
  parents:number; booked:number; attended:number; admissions:number; conversion:number;
  revenue:number; target:number; met:number; eod:number;
};
export type WeeklyData = {
  canExport?:boolean;
  days:{date:string; calls:number; connected:number; interested:number; admissions:number}[];
  teams:{id:string;name:string}[];
  rows: WeeklyRow[];
};
