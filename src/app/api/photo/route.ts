import { NextRequest, NextResponse } from "next/server";
import { employeePhotoMap } from "@/lib/excel-data";

// ブラウザはDriveの画像を直接読み込んでExcelに埋め込めない（CORS）ため中継する。
// URLは受け取らず社員IDから引くので、任意の宛先へは接続できない。
export async function GET(req: NextRequest) {
  const url = employeePhotoMap.get(req.nextUrl.searchParams.get("id") ?? "");
  if (!url) return new NextResponse(null, { status: 404 });

  const res = await fetch(url.replace(/sz=w\d+/, "sz=w300"));
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return new NextResponse(null, { status: 502 });

  return new NextResponse(await res.arrayBuffer(), {
    headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600" },
  });
}
