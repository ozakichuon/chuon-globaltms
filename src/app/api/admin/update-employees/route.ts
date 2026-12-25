import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { getCredentials, getRole, canUpdateData } from "@/lib/credentials-store";
import { commitFilesToGitHub } from "@/lib/github-commit";
import fs from "fs";
import path from "path";
import https from "https";

const SHEET_ID = "1yGxl2P1PCVTXQC0s-QhSEbJ1HkbUfFpcbWaNclalDcI";

function fetchGviz(sheetName: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(sheetName)}`;
    https.get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const data = Buffer.concat(chunks).toString("utf8");
        const json = JSON.parse(data.replace(/^[^(]+\(/, "").replace(/\);\s*$/, ""));
        resolve(json.table);
      });
    }).on("error", reject);
  });
}

const KANRI_GID = "1010236679";

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); rows.push(row); row = []; cur = "";
    } else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

// gvizは型の合わないセル（日付列の複数行など）を空で返すため、文字で欲しい列はシート書き出しのCSVから列名で取得する
// 取得できないまま保存すると備考などが消えるので、失敗時は取込を中止する
async function fetchSheetTextByCode(): Promise<Record<string, Record<string, string>>> {
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${KANRI_GID}`);
  if (!res.ok) throw new Error(`管理表の書き出しに失敗しました (${res.status})`);
  const rows = parseCsv((await res.text()).replace(/^\uFEFF/, ""));
  const header = (rows[0] ?? []).map((h) => h.replace(/\s/g, ""));
  const iCode = header.indexOf("社員コード");
  if (iCode < 0) throw new Error("管理表の書き出しに社員コード列がありません");
  const map: Record<string, Record<string, string>> = {};
  for (const r of rows.slice(1)) {
    const code = (r[iCode] ?? "").trim();
    if (code) map[code] = Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()]));
  }
  return map;
}

function v(cell: any) { return cell ? (cell.v !== undefined && cell.v !== null ? cell.v : "") : ""; }
function s(cell: any) { return cell ? (cell.f || String(cell.v ?? "")) : ""; }
function imgUrl(p: string | null, driveMap: Record<string, string>): string | null {
  if (!p) return null;
  // Google Drive URLからFILE_IDを直接抽出してサムネイルURL生成
  const m1 = p.match(/\/d\/([a-zA-Z0-9_-]{25,})/);
  if (m1) return `https://drive.google.com/thumbnail?id=${m1[1]}&sz=w800`;
  const m2 = p.match(/[?&]id=([a-zA-Z0-9_-]{25,})/);
  if (m2) return `https://drive.google.com/thumbnail?id=${m2[1]}&sz=w800`;
  // ファイル名でmap検索（既存の動作）
  const filename = p.split("/").pop() ?? "";
  return driveMap[filename] ?? null;
}

function toVisaStatus(jp: string) {
  if (!jp) return "other";
  if (jp.includes("技能実習1号")) return "technical_intern_1";
  if (jp.includes("技能実習2号")) return "technical_intern_2";
  if (jp.includes("技能実習3号")) return "technical_intern_3";
  if (jp.includes("特定技能2号")) return "specified_skill_2";
  if (jp.includes("特定技能1号") || jp.includes("特定技能")) return "specified_skill_1";
  if (jp.includes("技術") || jp.includes("人文")) return "engineer_humanities";
  if (jp.includes("永住")) return "permanent";
  if (jp.includes("定住")) return "long_term";
  if (jp.includes("配偶者")) return "spouse";
  if (jp.includes("日本")) return "japanese";
  return "other";
}

function toGender(jp: string) {
  if (jp === "男") return "male";
  if (jp === "女") return "female";
  return null;
}

const DORM_MAP = [
  { id: "025736f7-85cb-427e-8699-f58a9f2b4f54", name: "アトム", keyword: "アトムスカイマンション" },
  { id: "5a232eb8-ad12-4afc-8918-0bb0a954941e", name: "ビレッジハウス松山上野", keyword: "ビレッジハウス松山上野" },
  { id: "55b291e2-adb1-49e2-bc5e-292e22ea5f12", name: "コーポ津吉", keyword: "コーポ津吉" },
  { id: "8da6f587-e92b-4bd8-8f00-c016165be252", name: "東温市牛渕（個別）", keyword: "東温市牛渕" },
  { id: "49bedc9c-8210-4fa6-990a-6632fc805eff", name: "EARLS COURT東温Ⅱ", keyword: "EARLS" },
  { id: "9a822ea9-aa8b-470b-a0f5-98eec649ba15", name: "シティハイム", keyword: "シティハイム" },
  { id: "3ab65e8c-d558-4360-afb1-c3117a7a29f6", name: "中野町", keyword: "中野町" },
  { id: "2544426f-6562-43e5-9784-e8afd065171f", name: "HAPPINESS", keyword: "HAPPINESS" },
];

function parseAddress(addr: string) {
  if (!addr) return null;
  const a = addr.trim().replace(/\s+/g, " ");
  const dorm = DORM_MAP.find((d) => a.includes(d.keyword));
  if (!dorm) return null;
  let room = "";
  if (dorm.keyword === "アトムスカイマンション") { const m = a.match(/アトムスカイマンション(\S+)/); room = m ? m[1] : ""; }
  else if (dorm.keyword === "ビレッジハウス松山上野") { const m = a.match(/ビレッジハウス松山上野(\S+)/); room = m ? m[1] : ""; }
  else if (dorm.keyword === "コーポ津吉") { const m = a.match(/コーポ津吉(\S+)/); room = m ? m[1] : ""; }
  else if (dorm.keyword === "東温市牛渕") { room = a.replace(/^.*東温市牛渕/, "東温市牛渕"); }
  else if (dorm.keyword === "EARLS") { const m = a.match(/(\d+)号/); room = m ? m[1] : a.replace(/.*COURT東温[ⅡII]+\s*/, ""); }
  else if (dorm.keyword === "シティハイム") { const m = a.match(/シティハイム(\S+)/); room = m ? m[1] : ""; }
  else if (dorm.keyword === "中野町") { room = a; }
  else if (dorm.keyword === "HAPPINESS") { const m = a.match(/HAPPINESS\s*(F棟\S+)/i); room = m ? m[1] : a.replace(/.*HAPPINESS\s*/i, ""); }
  return { dormitory_id: dorm.id, dormitory_name: dorm.name, room_no: room || null };
}

function stableId(base: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < base.length; i++) { h ^= base.charCodeAt(i); h = (h * 0x01000193) >>> 0; }
  const hex = h.toString(16).padStart(8, "0");
  return `${hex.slice(0,8)}-${hex.slice(0,4)}-5${hex.slice(1,4)}-${((parseInt(hex.slice(0,2), 16) & 0x3f) | 0x80).toString(16)}${hex.slice(2,6)}-${hex}${hex.slice(0,4)}`;
}


export async function POST(req: Request) {
  const authHeader = req.headers.get("authorization");
  const isCron = authHeader === `Bearer ${process.env.CRON_SECRET}` && !!process.env.CRON_SECRET;
  if (!isCron) {
    const userId = await getSessionUserId();
    if (!canUpdateData(getRole(userId, getCredentials()))) {
      return NextResponse.json({ error: "権限がありません" }, { status: 403 });
    }
  }

  try {
    const [empTable, photoTable, imgMapTable, tickTable, textByCode] = await Promise.all([
      fetchGviz("管理表"),
      fetchGviz("photo_map"),
      fetchGviz("support_img_map"),
      fetchGviz("履歴"),
      fetchSheetTextByCode(),
    ]);

    // support_img_map
    const supportImgMap: Record<string, string> = {};
    for (const row of imgMapTable.rows) {
      const c = row.c;
      const filename = c && c[0] ? String(c[0].v ?? "").trim() : "";
      const url = c && c[1] ? String(c[1].v ?? "").trim() : "";
      if (filename && url) supportImgMap[filename] = url;
    }

    // photo_map
    const photoMapByFilename: Record<string, string> = {};
    for (const row of photoTable.rows) {
      const c = row.c;
      if (!c || !c[0] || !c[0].v) continue;
      const filename = String(c[0].v).trim();
      const url = c[2] ? String(c[2].v) : null;
      if (filename && url) photoMapByFilename[filename] = url;
    }

    let existingPhotoMap: Record<string, string> = {};
    try {
      const existing = JSON.parse(fs.readFileSync(path.join(process.cwd(), "src/lib/data/employees.json"), "utf-8"));
      for (const e of existing) { if (e.photo_url) existingPhotoMap[e.employee_code] = e.photo_url; }
    } catch {}

    // employees
    const employees: any[] = [];
    for (const row of empTable.rows) {
      const c = row.c;
      if (!c || !c[4] || !c[4].v) continue;
      const code = String(v(c[4])).trim();
      const text = textByCode[code] ?? {};
      const retireStatus = s(c[35]);
      const visaTypeJp = s(c[16]);
      const photoPath = s(c[5]);
      const filename = photoPath ? photoPath.split("/").pop() : "";
      const photoUrl = (filename && photoMapByFilename[filename]) ? photoMapByFilename[filename] : (existingPhotoMap[code] || null);
      employees.push({
        id: code, employee_code: code, display_name: s(c[7]), furigana: s(c[6]) || null,
        nickname: s(c[8]) || null, nationality: s(c[3]), nationality_jp: s(c[3]) || null,
        gender: toGender(s(c[9])), birth_date: s(c[10]) || null, marital_status: null,
        support_agency: null, hired_at: s(c[14]) || null, expected_return: null,
        visa_type_jp: visaTypeJp || null, visa_status: toVisaStatus(visaTypeJp),
        address_jp: s(c[17]) || null, room_type: s(c[18]) || null, rent_burden: null,
        residence_card_no: s(c[23]) || null, residence_card_expires_at: s(c[21]) || null,
        employment_insurance_no: null, jlpt_level: s(c[29]) || null, department_head: null,
        temporary_retirement_date: s(c[31]) || null,
        temporary_return_from: text["一時帰国From"] || s(c[32]) || null,
        temporary_return_to: text["一時帰国To"] || s(c[33]) || null,
        rejoined: s(c[34]) || null,
        retired: retireStatus.trim() === "退職", retired_mark: retireStatus || null,
        retired_at: s(c[36]) || null, return_cost: null, ss1_insurance: text["特定1号保険加入"] || null,
        ss1_entry_date: null, ss1_insurance_period: null, salary_account: null, note: text["備考"] || null,
        jlpt_exam: text["日本語検定"] || null, exam_qualification: text["試験資格"] || null,
        bike_arrival_date: text["自転車渡日"] || null, bike_no: text["自転車No-防犯"] || null,
        bike_collected_date: text["自転車回収日"] || null, bicycle_insurance: text["自転車保険加入"] || null,
        photo_path: null, photo_url: photoUrl,
        section: s(c[0]), workplace: s(c[2]), residence_card_procedure: s(c[24]),
        doc_residence_card: imgUrl(s(c[46]) || null, supportImgMap),
        doc_passport: imgUrl(s(c[47]) || null, supportImgMap),
        doc_insurance_policy: imgUrl(s(c[48]) || null, supportImgMap),
        doc_bankbook: imgUrl(s(c[49]) || null, supportImgMap),
        doc_health_insurance: imgUrl(s(c[50]) || null, supportImgMap),
        doc_jlpt_pass: imgUrl(s(c[51]) || null, supportImgMap),
        doc_ss2_pass: imgUrl(s(c[52]) || null, supportImgMap),
        doc_license: imgUrl(s(c[53]) || null, supportImgMap),
        doc_other1_photo: imgUrl(s(c[54]) || null, supportImgMap),
        doc_other2_photo: imgUrl(s(c[55]) || null, supportImgMap),
        doc_other1_file: imgUrl(s(c[56]) || null, supportImgMap),
        doc_other2_file: imgUrl(s(c[57]) || null, supportImgMap),
      });
    }

    // dormitory_assignments
    const genderByCode: Record<string, string> = {};
    for (const e of employees) { if (e.gender) genderByCode[e.employee_code] = e.gender; }
    const assignments: any[] = [];
    for (const row of empTable.rows) {
      const c = row.c;
      if (!c || !c[4] || !c[4].v) continue;
      const code = String(v(c[4])).trim();
      if (s(c[35]).trim() === "退職") continue;
      const addr = s(c[17]);
      if (!addr) continue;
      const parsed = parseAddress(addr);
      if (!parsed) continue;
      const photoPath = s(c[5]);
      const filename = photoPath ? photoPath.split("/").pop() : "";
      const photoUrl = (filename && photoMapByFilename[filename]) ? photoMapByFilename[filename] : (existingPhotoMap[code] || null);
      const roomId = stableId(parsed.dormitory_id + ":" + (parsed.room_no || ""));
      const assignId = stableId(code + ":" + parsed.dormitory_id + ":" + (parsed.room_no || ""));
      assignments.push({
        id: assignId, dormitory_id: parsed.dormitory_id, dormitory_name: parsed.dormitory_name,
        room_id: roomId, room_no: parsed.room_no, resident_name: s(c[6]) || s(c[7]),
        employee_id: assignId, employee_code: code, photo_url: photoUrl, rent_burden: null,
        workplace: s(c[2]) || null, nationality: s(c[3]) || null, visa_type: s(c[16]) || null,
        gender: genderByCode[code] === "male" ? "男" : genderByCode[code] === "female" ? "女" : null,
      });
    }

    // tickets
    const tickets: any[] = [];
    for (const row of tickTable.rows) {
      const c = row.c;
      if (!c || !c[0] || !c[0].v) continue;
      const empCode = s(c[4]);
      const responses: any[] = [];
      for (let i = 0; i < 5; i++) {
        const base = 11 + i * 6;
        const date = s(c[base]), time = s(c[base + 1]), responder = s(c[base + 2]);
        const img1 = s(c[base + 3]), img2 = s(c[base + 4]), note = s(c[base + 5]);
        if (date || responder || note) responses.push({
          date: date || null, time: time || null, responder: responder || null,
          img1: img1 || null, img1_url: imgUrl(img1, supportImgMap),
          img2: img2 || null, img2_url: imgUrl(img2, supportImgMap),
          note: note || null,
        });
      }
      const ri1 = s(c[8]) || null;
      const ri2 = s(c[9]) || null;
      tickets.push({
        id: String(v(c[0])), seq: v(c[0]), date: s(c[1]) || null, time: s(c[2]) || null,
        recorder: s(c[3]) || null, target_employee_code: empCode || null,
        target_employee_id: empCode || null, place: s(c[5]) || null, kind: s(c[6]) || null,
        status: s(c[7]) || null,
        reg_img1: ri1, reg_img1_url: imgUrl(ri1, supportImgMap),
        reg_img2: ri2, reg_img2_url: imgUrl(ri2, supportImgMap),
        request_note: s(c[10]) || null, responses, overall_note: s(c[41]) || null,
      });
    }

    // 管理表にフィルターが掛かっていると表示行だけが返り、退職者などが消えるため上書きを中止する
    try {
      const existingCount = JSON.parse(fs.readFileSync(path.join(process.cwd(), "src/lib/data/employees.json"), "utf-8")).length;
      if (existingCount >= 50 && employees.length < existingCount * 0.9) {
        return NextResponse.json(
          { error: `管理表の行数が${existingCount}件→${employees.length}件に大幅減少したため更新を中止しました。スプレッドシートのフィルターを解除してください` },
          { status: 409 }
        );
      }
    } catch {}

    const now = new Date().toISOString();
    if (process.env.VERCEL) {
      await commitFilesToGitHub([
        { filePath: "src/lib/data/employees.json", content: JSON.stringify(employees, null, 2) },
        { filePath: "src/lib/data/dormitory_assignments.json", content: JSON.stringify(assignments, null, 2) },
        { filePath: "src/lib/data/support_tickets.json", content: JSON.stringify(tickets, null, 2) },
      ], `chore: 管理情報自動更新 ${now}`);
    } else {
      fs.writeFileSync(path.join(process.cwd(), "src/lib/data/employees.json"), JSON.stringify(employees, null, 2), "utf-8");
      fs.writeFileSync(path.join(process.cwd(), "src/lib/data/dormitory_assignments.json"), JSON.stringify(assignments, null, 2), "utf-8");
      fs.writeFileSync(path.join(process.cwd(), "src/lib/data/support_tickets.json"), JSON.stringify(tickets, null, 2), "utf-8");
    }

    return NextResponse.json({
      ok: true,
      employees: employees.length,
      assignments: assignments.length,
      tickets: tickets.length,
      vercel: !!process.env.VERCEL,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "不明なエラー" }, { status: 500 });
  }
}
