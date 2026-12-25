type Cell = string | number | null;

const PHOTO_PX = 200;

// 縦長の写真がセル内で歪まないよう、正方形に切り抜く（顔が上寄りのため上基準）
async function loadSquarePhoto(id: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/photo?id=${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    const side = Math.min(bmp.width, bmp.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PHOTO_PX;
    canvas
      .getContext("2d")!
      .drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 4, side, side, 0, 0, PHOTO_PX, PHOTO_PX);
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  }
}

export async function downloadExcelWithPhotos({
  headers,
  rows,
  photoIds,
  filename,
  sheetName,
}: {
  headers: string[];
  rows: Cell[][];
  photoIds: string[];
  filename: string;
  sheetName: string;
}) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 1 }] });

  const PHOTO_COL = 1; // 順位の右隣
  const withPhoto = <T,>(row: T[], photo: T) => [...row.slice(0, PHOTO_COL), photo, ...row.slice(PHOTO_COL)];

  ws.addRow(withPhoto(headers, "写真"));
  rows.forEach((r) => ws.addRow(withPhoto<Cell>(r, "")));
  ws.columns.forEach((col, i) => {
    let width = 10;
    col.eachCell!((cell) => {
      // 全角は2文字分
      const len = [...String(cell.value ?? "")].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0);
      width = Math.max(width, Math.min(len + 2, 50));
    });
    col.width = i === PHOTO_COL ? 10 : width;
    col.alignment = { vertical: "middle" };
  });
  ws.getRow(1).font = { bold: true };

  const photos: (string | null)[] = [];
  for (let i = 0; i < photoIds.length; i += 8) {
    photos.push(...(await Promise.all(photoIds.slice(i, i + 8).map(loadSquarePhoto))));
  }

  photos.forEach((base64, i) => {
    ws.getRow(i + 2).height = 54;
    if (!base64) return;
    // twoCell: 列幅・行の高さを変えると画像も一緒に拡大縮小する
    ws.addImage(wb.addImage({ base64, extension: "jpeg" }), {
      tl: { col: PHOTO_COL, row: i + 1 },
      br: { col: PHOTO_COL + 1, row: i + 2 },
      editAs: "twoCell",
    } as never);
  });

  const blob = new Blob([await wb.xlsx.writeBuffer()], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
