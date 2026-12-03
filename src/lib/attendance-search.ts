import type { EmployeeSummary } from "./types";

export type AttendanceSearchParams = {
  site?: string;
  order?: string;
  q?: string;
  nat?: string;
  type?: string;
  st?: string | string[];
};

export const ATTENDANCE_STATUSES = ["欠勤", "打刻なし", "出勤なし", "退勤なし", "7h以内", "有休", "特休", "振休"] as const;

export function selectedStatuses(st: AttendanceSearchParams["st"]): string[] {
  return st === undefined ? [] : Array.isArray(st) ? st : [st];
}

export function hasSearch(p: AttendanceSearchParams): boolean {
  return Boolean(p.q || p.nat || p.type);
}

export function matchesSearch(e: EmployeeSummary, p: AttendanceSearchParams): boolean {
  if (p.q) {
    const q = p.q.toLowerCase();
    const hit = [e.display_name, e.employee_code, e.last_name_native, e.first_name_native].some((v) =>
      (v ?? "").toLowerCase().includes(q)
    );
    if (!hit) return false;
  }
  if (p.nat && e.nationality !== p.nat) return false;
  if (p.type && e.employment_type !== p.type) return false;
  return true;
}

// 工場タブや昇順/降順を切り替えても検索条件を保持する
export function attendanceHref(base: string, p: AttendanceSearchParams, override: Partial<AttendanceSearchParams> = {}): string {
  const m = { ...p, ...override };
  const qs = new URLSearchParams();
  if (m.site) qs.set("site", m.site);
  if (m.order === "asc") qs.set("order", "asc");
  if (m.q) qs.set("q", m.q);
  if (m.nat) qs.set("nat", m.nat);
  if (m.type) qs.set("type", m.type);
  for (const s of selectedStatuses(m.st)) qs.append("st", s);
  const str = qs.toString();
  return str ? `${base}?${str}` : base;
}
