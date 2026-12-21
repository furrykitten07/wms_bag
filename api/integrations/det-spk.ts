import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  "https://dribyqyzaacwwwlmyzpu.supabase.co";
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRyaWJ5cXl6YWFjd3d3bG15enB1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAyMzMwNzUsImV4cCI6MjEwNTgwOTA3NX0.V2j_cWhUM9Aq-CEDY1xb8EBsikByY-TmN-k-eHioVgo";

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const DEFAULT_API_KEY = "BAG-WMS-BRIDGE-2026-K9X4M2P8";

const KAPAL_CODE_MAP: Record<string, string> = {
  "0": "Bahtera Adhiguna",
  "1": "Kartini Baruna",
  "2": "Malahayati Baruna",
  "3": "Rasuna Baruna",
  "4": "Adhiguna Tarahan",
  "5": "Sartika Baruna",
  "6": "Intan Baruna",
  "7": "Arimbi Baruna",
  "8": "Srikandi Baruna 2001",
  "9": "Baruna Power 3001",
  "10": "Srikandi Baruna 2002",
  "11": "Baruna Power 3003",
  "12": "Srikandi Baruna 2401",
  "13": "Baruna Power 3301",
  "14": "Srikandi Baruna 2402",
  "15": "Baruna Power 3302",
  "16": "Martha Baruna",
  "17": "Meutia Baruna",
  "18": "Bahtera Adhiguna",
  "20": "Latifah Baruna",
  "21": "Srikandi Baruna 2201",
  "22": "Baruna Power 3004",
  "23": "Srikandi Baruna 2202",
  "24": "Baruna Power 3005",
  "25": "Srikandi Baruna 2203",
  "26": "Baruna Power 3006",
  "27": "Srikandi Baruna 2204",
  "28": "Baruna Power 3303",
  "29": "Srikandi Baruna 2205",
  "30": "Baruna Power 3304",
  "31": "Kencana Baruna",
  "32": "Zalecha Baruna",
  "33": "Jayanti Baruna",
  "34": "Srikandi Baruna 2003",
  "35": "Baruna Power 3007",
  "36": "Srikandi Baruna 2004",
  "37": "Baruna Power 3008",
  "38": "Srikandi Baruna 2206",
  "39": "Baruna Power 3305",
  "42": "Srikandi Baruna 2207",
  "43": "Baruna Power 3306",
  "44": "Walidah Baruna"
};

interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  if (["nan", "none", "null", "undefined"].includes(s.toLowerCase())) return "";
  return s.replace(/\s+/g, " ");
}

function parseRowNo(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return Math.floor(val);
  const n = parseInt(cleanStr(val).replace(/[^0-9]/g, ""), 10);
  return Number.isFinite(n) ? n : 0;
}

function parseValidDate(raw: unknown): string | null {
  const s = cleanStr(raw);
  if (!s || s === "0000-00-00") return null;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) {
    return `${slash[3]}-${slash[1].padStart(2, "0")}-${slash[2].padStart(2, "0")}`;
  }
  return null;
}

async function loadBridgeConfig() {
  const fallback = {
    is_enabled: true,
    api_key: DEFAULT_API_KEY,
    auto_sync_to_tug5: false,
    last_synced_no: 44469,
    target_system_name: "Ship Management System (SMS)",
    default_warehouse: "Gudang Merak"
  };

  try {
    const { data, error } = await supabase
      .from("audit_logs")
      .select("details")
      .eq("module", "API_BRIDGE_CONFIG")
      .order("timestamp", { ascending: false })
      .limit(1);

    if (!error && Array.isArray(data) && data.length > 0 && data[0].details) {
      return { ...fallback, ...JSON.parse(data[0].details) };
    }
  } catch {
    // fallback
  }
  return fallback;
}

async function fetchExistingTug5Meta() {
  const existingSpks = new Set<string>();
  let maxSeq = 836;
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("material_requests")
      .select("request_number, tug5_number, work_order_ref")
      .range(from, from + pageSize - 1);

    if (error || !Array.isArray(data) || data.length === 0) break;

    for (const row of data) {
      const reqNum = String(row.request_number || "");
      if (reqNum.startsWith("MR6-")) continue;

      const spk = cleanStr(row.work_order_ref).toUpperCase();
      if (spk) existingSpks.add(spk);

      const m1 = reqNum.match(/^MR-\d{4}-(\d+)$/);
      if (m1 && Number(m1[1]) < 90000) maxSeq = Math.max(maxSeq, Number(m1[1]));

      const m2 = String(row.tug5_number || "").match(/^TUG5-\d{4}-(\d+)$/);
      if (m2 && Number(m2[1]) < 90000) maxSeq = Math.max(maxSeq, Number(m2[1]));
    }

    if (data.length < pageSize) break;
    from += pageSize;
  }

  return { existingSpks, maxSeq };
}

function extractApiKey(req: VercelReq): string {
  const direct = req.headers["x-api-key"] || req.headers["X-API-KEY"];
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  const auth = req.headers["authorization"] || req.headers["Authorization"];
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-API-KEY, Authorization");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  const config = await loadBridgeConfig();
  const providedKey = extractApiKey(req);

  if (!config.is_enabled) {
    res.status(503).json({
      ok: false,
      error: "API Bridge sedang dinonaktifkan oleh Super Admin WMS."
    });
    return;
  }

  if (!providedKey || providedKey !== config.api_key) {
    res.status(401).json({
      ok: false,
      error: "API Key tidak valid. Sertakan header X-API-KEY yang sesuai."
    });
    return;
  }

  // GET: Return watermark & bridge status so external website only sends new rows (no > last_synced_no)
  if (req.method === "GET") {
    const { existingSpks } = await fetchExistingTug5Meta();
    res.status(200).json({
      ok: true,
      bridge_enabled: config.is_enabled,
      auto_sync_to_tug5: Boolean(config.auto_sync_to_tug5),
      last_synced_no: Number(config.last_synced_no || 0),
      existing_tug5_spk_count: existingSpks.size,
      hint: "Kirim hanya baris dengan nilai no > last_synced_no via HTTP POST ke endpoint ini."
    });
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Gunakan metode GET atau POST." });
    return;
  }

  try {
    let bodyObj: unknown = req.body;
    if (typeof bodyObj === "string") {
      bodyObj = JSON.parse(bodyObj);
    }

    const rawRows: Record<string, unknown>[] = Array.isArray(bodyObj)
      ? bodyObj
      : bodyObj && typeof bodyObj === "object"
      ? ((bodyObj as Record<string, unknown>).rows ||
          (bodyObj as Record<string, unknown>).data ||
          (bodyObj as Record<string, unknown>).items ||
          []) as Record<string, unknown>[]
      : [];

    if (!Array.isArray(rawRows) || rawRows.length === 0) {
      res.status(400).json({
        ok: false,
        error: "Payload kosong. Kirim array JSON atau objek { source, rows: [...] } dengan kolom det_spk."
      });
      return;
    }

    const source =
      bodyObj && typeof bodyObj === "object" && "source" in bodyObj
        ? cleanStr((bodyObj as Record<string, unknown>).source) || config.target_system_name
        : config.target_system_name;

    const ignoreWatermark =
      bodyObj && typeof bodyObj === "object" && Boolean((bodyObj as Record<string, unknown>).ignore_watermark);

    const { existingSpks, maxSeq } = await fetchExistingTug5Meta();
    const watermarkNo = Number(config.last_synced_no || 0);

    let skippedByWatermark = 0;
    let maxRowNo = watermarkNo;
    const grouped = new Map<string, Record<string, unknown>[]>();

    for (const row of rawRows) {
      if (!row || typeof row !== "object") continue;
      const rNo = parseRowNo(row.no);
      if (rNo > maxRowNo) maxRowNo = rNo;

      if (!ignoreWatermark && watermarkNo > 0 && rNo > 0 && rNo <= watermarkNo) {
        skippedByWatermark += 1;
        continue;
      }

      const spk = cleanStr(row.no_spk || row.spk_number || row.work_order_ref);
      if (!spk) continue;
      if (!grouped.has(spk)) grouped.set(spk, []);
      grouped.get(spk)!.push(row);
    }

    const todayIso = new Date().toISOString().split("T")[0];
    const spkPreviews = [];
    let idxCounter = 0;

    for (const [spkNum, groupRows] of grouped.entries()) {
      idxCounter += 1;
      const isDuplicate = existingSpks.has(spkNum.toUpperCase());

      let vesselName = "Kartini Baruna";
      for (const r of groupRows) {
        const exp = cleanStr(r.kapal_name || r.nama_kapal || r.vessel_name);
        if (exp) {
          vesselName = exp;
          break;
        }
        const kCode = cleanStr(r.kapal);
        if (kCode && KAPAL_CODE_MAP[kCode]) {
          vesselName = KAPAL_CODE_MAP[kCode];
          break;
        }
        if (kCode && !/^\d+$/.test(kCode)) {
          vesselName = kCode;
          break;
        }
      }

      let reqDate: string | null = null;
      for (const r of groupRows) {
        const spkObj = r.spk && typeof r.spk === "object" ? (r.spk as Record<string, unknown>) : null;
        reqDate =
          parseValidDate(spkObj?.date_spk) ||
          parseValidDate(r.request_date) ||
          parseValidDate(r.tanggal) ||
          parseValidDate(r.received) ||
          parseValidDate(r.sts_date) ||
          parseValidDate(r.sta_date) ||
          parseValidDate(r.os_date);
        if (reqDate) break;
      }

      let minNo = Number.MAX_SAFE_INTEGER;
      let maxNo = 0;
      const items = groupRows.map((r, i) => {
        const rn = parseRowNo(r.no);
        if (rn > 0) {
          if (rn < minNo) minNo = rn;
          if (rn > maxNo) maxNo = rn;
        }
        const uraian =
          cleanStr(r.uraian_spk || r.spare_part_name || r.part_name) ||
          "Suku Cadang Perbaikan";
        let pno = cleanStr(r.part_no || r.part_number);
        if (!pno || ["--", "-"].includes(pno)) pno = "-";
        const q = parseFloat(cleanStr(r.jumlah ?? r.requested_qty ?? r.qty).replace(",", "."));
        const qty = Number.isFinite(q) && q > 0 ? (Number.isInteger(q) ? Math.round(q) : q) : 1;
        const unit = cleanStr(r.satuan || r.unit) || "pcs";
        const p = parseFloat(cleanStr(r.harga_satuan ?? r.unit_price).replace(",", "."));

        return {
          spare_part_id: `sp-api-${Date.now()}-${idxCounter}-${i + 1}`,
          spare_part_name: uraian,
          part_number: pno,
          unit,
          avg_monthly_usage: 1,
          remaining_stock: 10,
          requested_qty: qty,
          unit_price: Number.isFinite(p) && p > 0 ? p : 0,
          notes: `Sinkronisasi API SPK ${spkNum}`,
          item_status: "Pending"
        };
      });

      spkPreviews.push({
        spk_number: spkNum,
        vessel_name: vesselName,
        request_date: reqDate || todayIso,
        min_row_no: minNo === Number.MAX_SAFE_INTEGER ? 0 : minNo,
        max_row_no: maxNo,
        item_count: items.length,
        is_duplicate: isDuplicate,
        duplicate_reason: isDuplicate ? "Nomor SPK sudah terdaftar di TUG 5" : undefined,
        items
      });
    }

    const newSpks = spkPreviews.filter((s) => !s.is_duplicate);
    const dupSpks = spkPreviews.filter((s) => s.is_duplicate);
    const nowIso = new Date().toISOString();
    const batchId = `bridge-batch-${Date.now()}`;

    let syncedNowCount = 0;

    if (config.auto_sync_to_tug5 && newSpks.length > 0) {
      const year = new Date().getFullYear();
      const rowsToInsert = newSpks.map((spk, i) => {
        const seqNum = maxSeq + i + 1;
        const firstUraian = spk.items[0]?.spare_part_name?.slice(0, 50) || "Material Kapal";
        return {
          id: `mr-bridge-${Date.now()}-${i + 1}`,
          request_number: `MR-${year}-${String(seqNum).padStart(6, "0")}`,
          tug5_number: `TUG5-${year}-${seqNum}`,
          tug6_number: `TUG6-${year}-${seqNum}`,
          vessel_name: spk.vessel_name,
          warehouse_name: config.default_warehouse || "Gudang Merak",
          request_date: spk.request_date,
          requester_name: `Chief Engineer ${spk.vessel_name}`,
          work_order_ref: spk.spk_number,
          account_code: "BPP",
          function_code: "ARMADA",
          delivery_address: `Pelabuhan Merak, Cilegon, Banten, SPK ${spk.spk_number}`,
          status: "Submitted",
          items: spk.items,
          remarks: `Permintaan Material TUG 5 via API Bridge untuk SPK ${spk.spk_number} - ${firstUraian}`,
          aldi_signed: false,
          alfin_signed: false,
          emir_signed: false,
          sumbono_signed: false,
          created_at: `${spk.request_date}T08:30:00.000Z`,
          updated_at: nowIso
        };
      });

      const { error: upsertErr } = await supabase
        .from("material_requests")
        .upsert(rowsToInsert, { onConflict: "id" });

      if (upsertErr) {
        throw new Error(`Supabase upsert gagal: ${upsertErr.message}`);
      }
      syncedNowCount = rowsToInsert.length;

      if (maxRowNo > watermarkNo) {
        await supabase.from("audit_logs").insert([
          {
            action: "UPDATE_WATERMARK",
            module: "API_BRIDGE_CONFIG",
            details: JSON.stringify({ ...config, last_synced_no: maxRowNo, updated_at: nowIso }),
            operator: `Webhook (${source})`,
            timestamp: nowIso
          }
        ]);
      }
    }

    const batchPayload = {
      id: batchId,
      received_at: nowIso,
      source,
      mode: "WEBHOOK_PUSH",
      status: syncedNowCount > 0 || newSpks.length === 0 ? "SYNCED" : "PENDING_REVIEW",
      total_raw_rows: rawRows.length,
      skipped_by_watermark_rows: skippedByWatermark,
      max_row_no: maxRowNo,
      new_spk_count: newSpks.length,
      duplicate_spk_count: dupSpks.length,
      synced_spk_count: syncedNowCount,
      synced_at: syncedNowCount > 0 ? nowIso : undefined,
      synced_by: syncedNowCount > 0 ? "Auto-Sync Webhook" : undefined,
      spks: spkPreviews
    };

    await supabase.from("audit_logs").insert([
      {
        action: batchPayload.status === "SYNCED" ? "WEBHOOK_SYNCED" : "WEBHOOK_STAGED",
        module: "API_BRIDGE_INBOX",
        details: JSON.stringify(batchPayload),
        operator: source,
        timestamp: nowIso
      },
      {
        action: "POST /api/integrations/det-spk",
        module: "API_BRIDGE_LOG",
        details: JSON.stringify({
          id: `log-${Date.now()}`,
          timestamp: nowIso,
          action: "POST /api/integrations/det-spk",
          source,
          status: newSpks.length > 0 ? "SUCCESS" : "SKIPPED",
          http_status: 201,
          received_rows: rawRows.length,
          new_spks: newSpks.length,
          duplicate_spks: dupSpks.length,
          max_no: maxRowNo,
          message:
            syncedNowCount > 0
              ? `Auto-sync ${syncedNowCount} SPK baru ke TUG 5 (${dupSpks.length} duplikat dilewati).`
              : `${newSpks.length} SPK baru masuk Kotak Masuk review (${dupSpks.length} duplikat, ${skippedByWatermark} baris lama dilewati).`,
          operator: source
        }),
        operator: source,
        timestamp: nowIso
      }
    ]);

    res.status(201).json({
      ok: true,
      batch_id: batchId,
      mode: config.auto_sync_to_tug5 ? "AUTO_SYNCED" : "STAGED_FOR_REVIEW",
      received_rows: rawRows.length,
      skipped_by_watermark_rows: skippedByWatermark,
      new_spks: newSpks.length,
      duplicate_spks_skipped: dupSpks.length,
      synced_to_tug5_now: syncedNowCount,
      last_synced_no: maxRowNo
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan server.";
    res.status(500).json({ ok: false, error: message });
  }
}
