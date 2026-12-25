"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { downloadExcelWithPhotos } from "@/lib/excel-with-photos";

type Cell = string | number | null;

export function ExcelExportButton({
  headers,
  rows,
  filename,
  sheetName,
  photoIds,
}: {
  headers: string[];
  rows: Cell[][];
  filename: string;
  sheetName: string;
  // 指定すると2列目に顔写真を入れる（rowsと同じ順）
  photoIds?: string[];
}) {
  const [busy, setBusy] = useState(false);

  async function handleClick() {
    if (photoIds) {
      setBusy(true);
      try {
        await downloadExcelWithPhotos({ headers, rows, photoIds, filename, sheetName });
      } catch {
        alert("Excelの作成に失敗しました。もう一度お試しください。");
      } finally {
        setBusy(false);
      }
      return;
    }
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws["!cols"] = headers.map((h) => ({ wch: Math.max(10, h.length * 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, filename);
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-slate-300 text-slate-600 hover:border-emerald-400 hover:text-emerald-700 transition-colors"
    >
      <Download size={13} /> {busy ? "写真を取得中..." : "Excel出力"}
    </button>
  );
}
