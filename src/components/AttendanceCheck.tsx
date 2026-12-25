import Link from "next/link";
import { CalendarRange } from "lucide-react";
import { MiniAvatar } from "@/components/Avatar";
import { ExcelExportButton } from "@/components/ExcelExportButton";
import { employeePhotoMap, excelEmployees } from "@/lib/excel-data";
import { employmentTypeLabel } from "@/lib/labels";
import { allAttendance, latestOvertimePrintDate, type AttendanceCell } from "@/lib/overtime-data";
import { cn } from "@/lib/utils";
import type { EmployeeSummary } from "@/lib/types";

const DAYS = 5;
const SHORT_HOURS = 7;
const WEEKDAY_JA = ["日", "月", "火", "水", "木", "金", "土"];

type Kind = "holiday" | "normal" | "absent" | "leave" | "missing" | "short";

const KIND_STYLE: Record<Kind, string> = {
  holiday: "bg-slate-100 text-slate-400",
  normal: "text-slate-500",
  absent: "bg-red-100 text-red-700",
  leave: "bg-sky-100 text-sky-700",
  missing: "bg-orange-100 text-orange-700",
  short: "bg-yellow-100 text-yellow-800",
};

function judge(c: AttendanceCell): { kind: Kind; label: string } {
  const holiday = c.k.startsWith("休日");
  if (!c.i && !c.o) {
    if (holiday) return { kind: "holiday", label: "休日" };
    const leave = ["有休", "特休", "振休"].find((w) => c.k.includes(w));
    if (leave) return { kind: "leave", label: leave };
    return { kind: "absent", label: c.k.includes("欠勤") ? "欠勤" : "打刻なし" };
  }
  if (!c.i) return { kind: "missing", label: "出勤なし" };
  if (!c.o) return { kind: "missing", label: "退勤なし" };
  if (!holiday && c.w <= SHORT_HOURS) return { kind: "short", label: `${SHORT_HOURS}h以内` };
  return { kind: "normal", label: "" };
}

const MARK_STYLE: Record<string, string> = {
  退職: "bg-slate-200 text-slate-700 border-slate-300",
  退職予定: "bg-red-100 text-red-700 border-red-200",
  一時帰国: "bg-amber-100 text-amber-700 border-amber-200",
  一時帰国予定: "bg-sky-100 text-sky-700 border-sky-200",
  育児休暇中: "bg-pink-100 text-pink-700 border-pink-200",
};

const retiredMarkByCode = new Map(excelEmployees.map((e) => [e.employee_code, e.retired_mark]));

// 休日を挟んでも途切れないものとして、直近から遡った連続休み日数を数える
function absenceStreak(days: Record<string, AttendanceCell>, lastDate: string): number {
  let count = 0;
  for (const d of Object.keys(days).filter((d) => d <= lastDate).sort().reverse()) {
    const { kind } = judge(days[d]);
    if (kind === "holiday") continue;
    if (kind !== "absent" && kind !== "leave") break;
    count++;
  }
  return count;
}

export function AttendanceCheck({ employees, statuses }: { employees: EmployeeSummary[]; statuses: string[] }) {
  const printDay = latestOvertimePrintDate
    ? latestOvertimePrintDate.slice(0, 10).replace(/\//g, "-")
    : new Date().toISOString().slice(0, 10);

  const dateSet = new Set<string>();
  for (const days of Object.values(allAttendance)) {
    for (const d of Object.keys(days)) if (d < printDay) dateSet.add(d);
  }
  const dates = [...dateSet].sort().slice(-DAYS);
  const lastDate = dates[dates.length - 1] ?? "";

  const rows = employees
    .map((e) => {
      const days = e.employee_code
        .split("\n")
        .map((c) => allAttendance[c.trim()])
        .find(Boolean);
      if (!days) return null;
      const cells = dates.map((d) => (days[d] ? { ...days[d], ...judge(days[d]) } : null));
      const issues = cells.filter((c) => c && c.kind !== "normal" && c.kind !== "holiday").length;
      if (issues === 0) return null;
      // 状況が選択されていれば、いずれかに該当する人だけに絞る
      if (statuses.length > 0 && !cells.some((c) => c && statuses.includes(c.label))) return null;
      return { e, cells, issues, streak: absenceStreak(days, lastDate) };
    })
    .filter((r) => r !== null)
    .sort((a, b) => b.streak - a.streak || b.issues - a.issues || a.e.employee_code.localeCompare(b.e.employee_code));

  const weekday = (d: string) => WEEKDAY_JA[new Date(`${d}T00:00:00Z`).getUTCDay()];

  const exportHeaders = [
    "社員番号", "氏名", "勤務地", "雇用形態", "退職区分",
    ...dates.map((d) => `${Number(d.slice(5, 7))}/${d.slice(8, 10)}(${weekday(d)})`),
    "連続休み(日)",
  ];
  const exportRows = rows.map(({ e, cells, streak }) => [
    e.employee_code,
    e.display_name,
    e.organization_name ?? "",
    employmentTypeLabel(e.employment_type),
    retiredMarkByCode.get(e.employee_code) ?? "",
    ...cells.map((c) => {
      if (!c) return "";
      const time = c.i || c.o ? `${c.i || "--:--"}〜${c.o || "--:--"}` : "";
      return [c.label, time].filter(Boolean).join(" ");
    }),
    streak >= 2 ? streak : "",
  ]);

  return (
    <div className="card">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-bold flex items-center gap-2">
            <CalendarRange size={18} /> 勤怠管理
            {dates.length > 0 && <span className="text-sm text-slate-500 font-normal">{rows.length}名</span>}
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            出勤・退勤の打刻漏れ、休日以外の休み、実働{SHORT_HOURS}時間以内の方をチェック
          </p>
        </div>
        <div className="flex items-start gap-4 shrink-0">
          {rows.length > 0 && (
            <ExcelExportButton
              headers={exportHeaders}
              photoIds={rows.map(({ e }) => e.id)}
              rows={exportRows}
              filename={`勤怠チェック_${lastDate}${statuses.length ? `_${statuses.join("・")}` : ""}.xlsx`}
              sheetName="勤怠チェック"
            />
          )}
          {latestOvertimePrintDate && (
            <div className="text-right">
              <div className="text-xs text-slate-500">残業取込</div>
              <div className="font-bold text-sm">{latestOvertimePrintDate}</div>
            </div>
          )}
        </div>
      </div>

      {dates.length === 0 ? (
        <div className="mt-4 text-sm text-slate-500 py-8 text-center">
          出退勤データがありません。管理設定の「残業時間更新」で勤務個人表PDFを取り込んでください。
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-4 text-sm text-slate-500 py-8 text-center">該当する方はいません</div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500 border-b">
                <th className="py-2 px-2 text-left">氏名</th>
                <th className="py-2 px-1 text-center w-28">退職区分</th>
                {dates.map((d) => {
                  const dow = WEEKDAY_JA.indexOf(weekday(d));
                  return (
                    <th key={d} className="py-2 px-1 text-center w-28">
                      <div className="font-mono text-sm font-bold text-slate-800">
                        {Number(d.slice(5, 7))}/{d.slice(8, 10)}
                      </div>
                      <div className={dow === 0 ? "text-red-500" : dow === 6 ? "text-sky-600" : ""}>
                        {WEEKDAY_JA[dow]}
                      </div>
                    </th>
                  );
                })}
                <th className="py-2 px-2 text-center">連続休み</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ e, cells, streak }) => {
                const mark = retiredMarkByCode.get(e.employee_code);
                return (
                <tr key={e.id} className="border-b last:border-0 hover:bg-slate-50">
                  <td className="py-2 px-2">
                    <div className="flex items-center gap-2">
                      <MiniAvatar name={e.display_name} nationality={e.nationality} photoUrl={employeePhotoMap.get(e.id)} size={26} />
                      <div className="min-w-0">
                        <Link href={`/employees/${e.id}`} className="font-medium hover:text-brand-600 block truncate">
                          {e.display_name}
                        </Link>
                        <div className="text-[10px] text-slate-400 whitespace-nowrap">
                          {e.employee_code} ・ {e.organization_name ?? "—"} ・ {employmentTypeLabel(e.employment_type)}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="p-1 text-center align-middle">
                    {mark ? (
                      <div className={cn("rounded px-1 py-1 text-xs leading-tight font-bold", MARK_STYLE[mark] ?? MARK_STYLE["退職"])}>
                        {mark}
                      </div>
                    ) : (
                      <span className="text-slate-300">-</span>
                    )}
                  </td>
                  {cells.map((c, i) => (
                    <td key={dates[i]} className="p-1 text-center align-middle">
                      {c ? (
                        <div className={cn("rounded px-1 py-1 text-xs leading-tight", KIND_STYLE[c.kind])} title={c.k}>
                          {c.label && <div className="font-bold">{c.label}</div>}
                          {(c.i || c.o) && (
                            <div className="font-mono">
                              {c.i || "--:--"}〜{c.o || "--:--"}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </td>
                  ))}
                  <td className="py-2 px-2 text-center">
                    {streak >= 2 ? (
                      <span className="badge bg-red-100 text-red-700 border border-red-200">{streak}日</span>
                    ) : (
                      <span className="text-slate-300">-</span>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
