import Link from "next/link";
import { Search } from "lucide-react";
import {
  ATTENDANCE_STATUSES,
  attendanceHref,
  selectedStatuses,
  type AttendanceSearchParams,
} from "@/lib/attendance-search";

export function AttendanceSearchForm({
  base,
  params,
  showStatuses = false,
}: {
  base: string;
  params: AttendanceSearchParams;
  showStatuses?: boolean;
}) {
  const checked = selectedStatuses(params.st);
  // 検索条件を変えたときに入力欄の初期値も作り直す
  const key = attendanceHref(base, params);

  return (
    <form key={key} action={base} className="card space-y-3">
      <input type="hidden" name="site" value={params.site ?? ""} />
      {params.order === "asc" && <input type="hidden" name="order" value="asc" />}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px] relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            name="q"
            defaultValue={params.q ?? ""}
            placeholder="氏名 / 社員番号 / 母国語氏名で検索"
            className="w-full border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
          />
        </div>
        <label className="flex items-center gap-2">
          <span className="text-xs text-slate-500 whitespace-nowrap">国籍</span>
          <select name="nat" defaultValue={params.nat ?? ""} className="border border-slate-300 rounded-lg pl-3 pr-8 py-2 text-sm bg-white">
            <option value="">すべて</option>
            <option value="JP">🇯🇵 日本</option>
            <option value="ID">🇮🇩 インドネシア</option>
            <option value="VN">🇻🇳 ベトナム</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="text-xs text-slate-500 whitespace-nowrap">雇用形態</span>
          <select name="type" defaultValue={params.type ?? ""} className="border border-slate-300 rounded-lg pl-3 pr-8 py-2 text-sm bg-white">
            <option value="">すべて</option>
            <option value="regular">正社員</option>
            <option value="part_time">パート</option>
            <option value="technical_intern">技能実習</option>
            <option value="specified_skill">特定技能</option>
          </select>
        </label>
        <button className="btn-primary" type="submit">
          検索
        </button>
        <Link
          href={attendanceHref(base, { site: params.site })}
          className="text-xs text-slate-500 hover:text-brand-600 hover:underline"
        >
          クリア
        </Link>
      </div>
      {showStatuses && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="text-xs text-slate-500">勤怠状況（複数選択可）</span>
          {ATTENDANCE_STATUSES.map((s) => (
            <label key={s} className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" name="st" value={s} defaultChecked={checked.includes(s)} />
              {s}
            </label>
          ))}
        </div>
      )}
    </form>
  );
}
