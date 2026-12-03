import { AttendanceCheck } from "@/components/AttendanceCheck";
import { getEmployees } from "@/lib/data";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { AttendanceSearchForm } from "@/components/AttendanceSearchForm";
import { attendanceHref, matchesSearch, selectedStatuses, type AttendanceSearchParams } from "@/lib/attendance-search";
import { Clock } from "lucide-react";

export const dynamic = "force-dynamic";

const SITE_TABS = [
  { key: "", label: "すべて" },
  { key: "小栗工場", label: "小栗工場" },
  { key: "協同本社", label: "協同本社" },
  { key: "津吉", label: "津吉" },
  { key: "西条工場", label: "西条工場" },
  { key: "西条ファーム", label: "西条ファーム" },
] as const;

const SITE_TO_ORG: Record<string, string> = {
  津吉: "津吉工場",
  小栗工場: "本社（小栗）",
  西条工場: "西条工場",
  西条ファーム: "西条ファーム",
  協同本社: "協同本社",
};

export default async function AttendanceManagementPage({
  searchParams,
}: {
  searchParams: Promise<AttendanceSearchParams>;
}) {
  const params = await searchParams;
  const employees = await getEmployees();

  const targets = employees.filter(
    (e) =>
      e.status === "active" &&
      matchesSearch(e, params) &&
      (!params.site || e.organization_name === SITE_TO_ORG[params.site])
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Clock size={22} /> 勤怠管理
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          出勤・退勤の打刻漏れや、休みが続いている方のチェック。
        </p>
      </div>

      {/* 工場タブ */}
      <div className="flex gap-1 border-b border-slate-200">
        {SITE_TABS.map((tab) => {
          const href = attendanceHref("/attendance/management", params, { site: tab.key });
          const active = (params.site ?? "") === tab.key;
          return (
            <Link
              key={tab.key}
              href={href}
              className={cn(
                "px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
                active
                  ? "border-brand-600 text-brand-600"
                  : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      <AttendanceSearchForm base="/attendance/management" params={params} showStatuses />

      <AttendanceCheck employees={targets} statuses={selectedStatuses(params.st)} />
    </div>
  );
}
