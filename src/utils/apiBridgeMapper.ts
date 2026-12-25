/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  InboundReceiving,
  MaterialRequest,
  MaterialRequestItem,
  ReceivingStatus,
  User,
  UserRole
} from "../types.js";

export function canAccessApiBridge(user: User | null | undefined): boolean {
  if (!user) return false;
  const username = (user.username || "").trim().toLowerCase();
  const name = (user.name || "").trim().toLowerCase();
  const email = (user.email || "").trim().toLowerCase();

  if (user.role === UserRole.SUPER_ADMIN || username === "superadmin") {
    return true;
  }

  return (
    username === "aldi" ||
    username === "aldi.hidayat" ||
    username === "aldihidayat" ||
    name.includes("aldi hidayat") ||
    email === "aldi.hidayat@maritime-logistics.com"
  );
}

export interface DetSpkParentInfo {
  uid?: string;
  title_spk?: string;
  vendor_name?: string;
  date_spk?: string;
  del_time?: string;
  [key: string]: unknown;
}

export interface DetSpkRawRow {
  no?: string | number;
  no_spk?: string;
  spk_number?: string;
  work_order_ref?: string;
  kapal?: string | number;
  kapal_name?: string;
  nama_kapal?: string;
  vessel_name?: string;
  uraian_spk?: string;
  part_name?: string;
  spare_part_name?: string;
  part_no?: string;
  part_number?: string;
  jumlah?: string | number;
  qty?: string | number;
  requested_qty?: string | number;
  satuan?: string;
  unit?: string;
  harga_satuan?: string | number;
  unit_price?: string | number;
  subtotal?: string | number;
  received?: string;
  os_date?: string;
  sta_date?: string;
  sts_date?: string;
  request_date?: string;
  tanggal?: string;
  jasa?: string | number | boolean;
  status?: string;
  remarks?: string;
  notes?: string;
  spk?: DetSpkParentInfo | null;
}

export interface ApiBridgeConfig {
  is_enabled: boolean;
  api_key: string;
  auto_sync_to_tug5: boolean;
  last_synced_no: number;
  target_system_name: string;
  pull_endpoint_url: string;
  pull_auth_type: "NONE" | "API_KEY" | "BEARER" | "BASIC";
  pull_auth_header: string;
  pull_auth_value: string;
  default_warehouse: string;
  updated_by: string;
  updated_at: string;
}

export interface StagedSpkItemPreview extends MaterialRequestItem {
  row_no?: number;
  is_service_item?: boolean;
  receipt?: string;
  received_date?: string;
  subtotal?: number;
  row_status?: string;
}

export interface StagedSpkPreview {
  spk_number: string;
  vessel_name: string;
  request_date: string;
  title_spk?: string;
  vendor_name?: string;
  del_time?: string;
  receipt_numbers?: string[];
  total_value: number;
  max_row_no: number;
  min_row_no: number;
  item_count: number;
  service_item_count: number;
  is_duplicate: boolean;
  duplicate_reason?: string;
  items: StagedSpkItemPreview[];
}

export interface ApiBridgeInboxBatch {
  id: string;
  received_at: string;
  source: string;
  mode: "WEBHOOK_PUSH" | "PULL_API" | "SIMULATOR";
  status: "PENDING_REVIEW" | "SYNCED" | "DISMISSED";
  total_raw_rows: number;
  skipped_by_watermark_rows: number;
  max_row_no: number;
  new_spk_count: number;
  duplicate_spk_count: number;
  synced_spk_count?: number;
  synced_at?: string;
  synced_by?: string;
  spks: StagedSpkPreview[];
}

export interface ApiBridgeLogEntry {
  id: string;
  timestamp: string;
  action: string;
  source: string;
  status: "SUCCESS" | "SKIPPED" | "ERROR";
  http_status?: number;
  received_rows: number;
  new_spks: number;
  duplicate_spks: number;
  max_no: number;
  message: string;
  operator: string;
}

// Verified vessel mapping from data/clean_daftarkapal.csv
export const KAPAL_CODE_MAP: Record<string, string> = {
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

export const DEFAULT_API_BRIDGE_CONFIG: ApiBridgeConfig = {
  is_enabled: true,
  api_key: "BAG-WMS-BRIDGE-2026-K9X4M2P8",
  auto_sync_to_tug5: false,
  last_synced_no: 44469,
  target_system_name: "SMS Logistik (sertifikasibag.com)",
  pull_endpoint_url: "https://sertifikasibag.com/logistik_home/api/det_spk.php",
  pull_auth_type: "API_KEY",
  pull_auth_header: "X-API-Key",
  pull_auth_value: "",
  default_warehouse: "Gudang Merak",
  updated_by: "Super Admin",
  updated_at: new Date().toISOString()
};

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  if (["nan", "none", "null", "undefined"].includes(s.toLowerCase())) return "";
  return s.replace(/\s+/g, " ");
}

function parseRowNo(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return Math.floor(val);
  const cleaned = cleanStr(val).replace(/[^0-9]/g, "");
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : 0;
}

function parseValidDate(raw: unknown): string | null {
  const s = cleanStr(raw);
  if (!s || s === "0000-00-00") return null;

  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 2020 && y <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
  }

  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const m = Math.max(1, Math.min(12, Number(slashMatch[1])));
    const d = Math.max(1, Math.min(31, Number(slashMatch[2])));
    const y = Number(slashMatch[3]);
    if (y >= 2020 && y <= 2035) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  return null;
}

function detectServiceItem(row: DetSpkRawRow, uraian: string): boolean {
  const jasaVal = cleanStr(row.jasa).toLowerCase();
  if (jasaVal && !["0", "false", "no", "tidak", "barang", "-"].includes(jasaVal)) {
    return true;
  }
  const u = uraian.toUpperCase();
  return (
    u.startsWith("JASA ") ||
    u.startsWith("JASA,") ||
    u.startsWith("ONGKOS ") ||
    u.startsWith("BIAYA ") ||
    u.startsWith("SEWA ") ||
    u.startsWith("MOBILISASI") ||
    u.includes("SERVICE BOAT") ||
    u.includes("HOTWORK PERMIT") ||
    u.includes("MAN POWER")
  );
}

export function resolveVesselNameFromDetSpk(
  spkNum: string,
  rows: DetSpkRawRow[]
): string {
  for (const r of rows) {
    const explicit = cleanStr(r.kapal_name || r.nama_kapal || r.vessel_name);
    if (explicit) return explicit;
    const code = cleanStr(r.kapal);
    if (code && KAPAL_CODE_MAP[code]) return KAPAL_CODE_MAP[code];
    if (code && !/^\d+$/.test(code)) return code;
  }

  const spkUpper = spkNum.toUpperCase();
  const codeFallbacks: Record<string, string> = {
    "2201": "Srikandi Baruna 2201",
    "2202": "Srikandi Baruna 2202",
    "2206": "Srikandi Baruna 2206",
    "2207": "Srikandi Baruna 2207",
    "2001": "Srikandi Baruna 2001",
    "2002": "Srikandi Baruna 2002",
    "2003": "Srikandi Baruna 2003",
    "2004": "Srikandi Baruna 2004",
    "3001": "Baruna Power 3001",
    "3004": "Baruna Power 3004",
    "3005": "Baruna Power 3005",
    "3301": "Baruna Power 3301",
    "3302": "Baruna Power 3302"
  };
  for (const [code, name] of Object.entries(codeFallbacks)) {
    if (spkUpper.includes(code)) return name;
  }
  return "Kartini Baruna";
}

export function normalizeIncomingPayloadToRows(payload: unknown): DetSpkRawRow[] {
  if (Array.isArray(payload)) {
    return payload.filter((r) => r && typeof r === "object") as DetSpkRawRow[];
  }
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    const candidate = obj.rows || obj.data || obj.items || obj.records;
    if (Array.isArray(candidate)) {
      return candidate.filter((r) => r && typeof r === "object") as DetSpkRawRow[];
    }
    if (obj.no_spk || obj.spk_number || obj.work_order_ref) {
      return [obj as DetSpkRawRow];
    }
  }
  return [];
}

export function stageDetSpkRowsForTug5(
  rawRows: DetSpkRawRow[],
  existingTug5SpkSet: Set<string>,
  watermarkNo: number,
  options: { ignoreWatermark?: boolean; source: string; mode: ApiBridgeInboxBatch["mode"] }
): ApiBridgeInboxBatch {
  let skippedByWatermark = 0;
  let maxRowNo = watermarkNo;

  const grouped = new Map<string, DetSpkRawRow[]>();

  for (const row of rawRows) {
    const rowNo = parseRowNo(row.no);
    if (rowNo > maxRowNo) maxRowNo = rowNo;

    if (!options.ignoreWatermark && watermarkNo > 0 && rowNo > 0 && rowNo <= watermarkNo) {
      skippedByWatermark += 1;
      continue;
    }

    const spk = cleanStr(row.no_spk || row.spk_number || row.work_order_ref);
    if (!spk) continue;

    if (!grouped.has(spk)) grouped.set(spk, []);
    grouped.get(spk)!.push(row);
  }

  const todayIso = new Date().toISOString().split("T")[0];
  const stagedSpks: StagedSpkPreview[] = [];

  let spkCounter = 0;
  for (const [spkNum, groupRows] of grouped.entries()) {
    spkCounter += 1;
    const normalizedSpk = spkNum.trim().toUpperCase();
    const isDuplicate = existingTug5SpkSet.has(normalizedSpk);
    const vesselName = resolveVesselNameFromDetSpk(spkNum, groupRows);

    let titleSpk = "";
    let vendorName = "";
    let delTime = "";
    let resolvedDate: string | null = null;
    const receiptSet = new Set<string>();

    for (const r of groupRows) {
      if (!titleSpk && r.spk?.title_spk) titleSpk = cleanStr(r.spk.title_spk);
      if (!vendorName && r.spk?.vendor_name) vendorName = cleanStr(r.spk.vendor_name);
      if (!delTime && r.spk?.del_time) delTime = cleanStr(r.spk.del_time);
      const rec = cleanStr((r as Record<string, unknown>).receipt);
      if (rec) receiptSet.add(rec);
      if (!resolvedDate) {
        resolvedDate =
          parseValidDate(r.spk?.date_spk) ||
          parseValidDate(r.request_date) ||
          parseValidDate(r.tanggal) ||
          parseValidDate(r.received) ||
          parseValidDate(r.sts_date) ||
          parseValidDate(r.sta_date) ||
          parseValidDate(r.os_date);
      }
    }
    const finalDate = resolvedDate || todayIso;

    let minNo = Number.MAX_SAFE_INTEGER;
    let maxNo = 0;
    let serviceCount = 0;
    let totalValue = 0;

    const items: StagedSpkItemPreview[] = groupRows.map((row, idx) => {
      const rNo = parseRowNo(row.no);
      if (rNo > 0) {
        if (rNo < minNo) minNo = rNo;
        if (rNo > maxNo) maxNo = rNo;
      }

      const uraian =
        cleanStr(row.uraian_spk || row.spare_part_name || row.part_name) ||
        "Suku Cadang Perbaikan";
      let pno = cleanStr(row.part_no || row.part_number);
      if (!pno || ["--", "-"].includes(pno)) pno = "-";

      const rawQty = cleanStr(row.jumlah ?? row.requested_qty ?? row.qty).replace(",", ".");
      let qty = parseFloat(rawQty);
      if (!Number.isFinite(qty) || qty <= 0) qty = 1;
      if (Number.isInteger(qty)) qty = Math.round(qty);

      const unit = cleanStr(row.satuan || row.unit) || "pcs";
      const rawPrice = cleanStr(row.harga_satuan ?? row.unit_price).replace(",", ".");
      const parsedPrice = parseFloat(rawPrice);
      const safePrice = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 0;

      const rawSub = cleanStr(row.subtotal).replace(",", ".");
      const parsedSub = parseFloat(rawSub);
      const safeSub =
        Number.isFinite(parsedSub) && parsedSub > 0 ? parsedSub : safePrice * qty;
      totalValue += safeSub;

      const isService = detectServiceItem(row, uraian);
      if (isService) serviceCount += 1;

      const rowReceipt = cleanStr((row as Record<string, unknown>).receipt);
      const rowReceivedDate = parseValidDate(row.received) || undefined;
      const rowStatus = cleanStr(row.status) || undefined;

      return {
        spare_part_id: `sp-api-${Date.now()}-${spkCounter}-${idx + 1}`,
        spare_part_name: uraian,
        part_number: pno,
        unit,
        avg_monthly_usage: 1,
        remaining_stock: 10,
        requested_qty: qty,
        unit_price: safePrice,
        notes: cleanStr(row.notes) || `Permintaan SPK ${spkNum}`,
        item_status: "Pending",
        row_no: rNo || undefined,
        is_service_item: isService,
        receipt: rowReceipt || undefined,
        received_date: rowReceivedDate,
        subtotal: safeSub,
        row_status: rowStatus
      };
    });

    stagedSpks.push({
      spk_number: spkNum,
      vessel_name: vesselName,
      request_date: finalDate,
      title_spk: titleSpk || undefined,
      vendor_name: vendorName || undefined,
      del_time: delTime || undefined,
      receipt_numbers: receiptSet.size > 0 ? Array.from(receiptSet) : undefined,
      total_value: totalValue,
      min_row_no: minNo === Number.MAX_SAFE_INTEGER ? 0 : minNo,
      max_row_no: maxNo,
      item_count: items.length,
      service_item_count: serviceCount,
      is_duplicate: isDuplicate,
      duplicate_reason: isDuplicate
        ? "Nomor SPK sudah terdaftar di TUG 5"
        : undefined,
      items
    });
  }

  const newSpkCount = stagedSpks.filter((s) => !s.is_duplicate).length;
  const duplicateSpkCount = stagedSpks.filter((s) => s.is_duplicate).length;

  return {
    id: `bridge-batch-${Date.now()}`,
    received_at: new Date().toISOString(),
    source: options.source,
    mode: options.mode,
    status: newSpkCount > 0 ? "PENDING_REVIEW" : "SYNCED",
    total_raw_rows: rawRows.length,
    skipped_by_watermark_rows: skippedByWatermark,
    max_row_no: maxRowNo,
    new_spk_count: newSpkCount,
    duplicate_spk_count: duplicateSpkCount,
    spks: stagedSpks
  };
}

export function buildMaterialRequestsFromStagedSpks(
  selectedSpks: StagedSpkPreview[],
  currentMaxSeq: number,
  warehouseName = "Gudang Merak"
): MaterialRequest[] {
  const year = new Date().getFullYear();
  const stamp = Date.now();
  return selectedSpks.map((spk, index) => {
    const seqNum = currentMaxSeq + index + 1;
    const summaryLabel =
      spk.title_spk?.slice(0, 70) ||
      spk.items[0]?.spare_part_name?.slice(0, 55) ||
      "Material Kapal";
    const vendorSuffix = spk.vendor_name ? ` | Vendor: ${spk.vendor_name}` : "";

    const cleanItems: MaterialRequestItem[] = spk.items.map(
      ({
        row_no: _rn,
        is_service_item: _is,
        receipt: _rc,
        received_date: _rd,
        subtotal: _sb,
        row_status: _rs,
        ...rest
      }) => rest
    );

    return {
      id: `mr-bridge-${stamp}-${index + 1}`,
      request_number: `MR-${year}-${String(seqNum).padStart(6, "0")}`,
      tug5_number: `TUG5-${year}-${seqNum}`,
      tug6_number: `TUG6-${year}-${seqNum}`,
      vessel_name: spk.vessel_name,
      request_date: spk.request_date,
      requester_name: `Chief Engineer ${spk.vessel_name}`,
      warehouse_name: warehouseName,
      delivery_address: `Pelabuhan Merak, Cilegon, Banten, SPK ${spk.spk_number}`,
      work_order_ref: spk.spk_number,
      spk_number: spk.spk_number,
      account_code: "BPP",
      function_code: "ARMADA",
      urgency: "Normal",
      department: "Engine Room",
      remarks: `Permintaan Material TUG 5 SPK ${spk.spk_number} - ${summaryLabel}${vendorSuffix}`,
      status: "Submitted",
      alfin_signed: false,
      emir_signed: false,
      sumbono_signed: false,
      aldi_signed: false,
      items: cleanItems,
      created_at: `${spk.request_date}T08:30:00.000Z`,
      updated_at: new Date().toISOString()
    };
  });
}

export function getMaxTug5SeqNumber(
  requests: Array<{ request_number?: string; tug5_number?: string }>
): number {
  let maxSeq = 836;
  for (const r of requests) {
    const reqNum = String(r.request_number || "");
    if (reqNum.startsWith("MR6-")) continue;
    const m1 = reqNum.match(/^MR-\d{4}-(\d+)$/);
    if (m1) {
      const n = Number(m1[1]);
      if (n < 90000) maxSeq = Math.max(maxSeq, n);
    }
    const t5 = String(r.tug5_number || "");
    const m2 = t5.match(/^TUG5-\d{4}-(\d+)$/);
    if (m2) {
      const n = Number(m2[1]);
      if (n < 90000) maxSeq = Math.max(maxSeq, n);
    }
  }
  return maxSeq;
}

export type ReceivingProgressStatus = "NOT_RECEIVED" | "PARTIAL" | "COMPLETE";

export interface ReceivingItemProgress {
  qty_spk: number;
  qty_already_received: number;
  qty_remaining: number;
  is_complete: boolean;
}

export interface SpkReceivingProgress {
  status: ReceivingProgressStatus;
  total_spk_qty: number;
  total_received_qty: number;
  total_remaining_qty: number;
  receiving_doc_count: number;
  pending_doc_count: number;
  next_batch_number: number;
  item_progress: ReceivingItemProgress[];
}

function normMatchText(val: unknown): string {
  return String(val ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function isUsablePartNumber(pn: unknown): boolean {
  const s = normMatchText(pn);
  return Boolean(s && s !== "-" && s !== "pn-generic" && s !== "null" && s !== "n/a");
}

export function computeSpkReceivingProgress(
  spk: StagedSpkPreview,
  receivingList: InboundReceiving[]
): SpkReceivingProgress {
  const spkUpper = spk.spk_number.trim().toUpperCase();

  const matchedDocs = (receivingList || []).filter((rec) => {
    if (!rec) return false;
    const statusNorm = normMatchText(rec.status);
    if (statusNorm.includes("full reject") || statusNorm === "rejected") {
      return false;
    }
    const recSpk = String(rec.spk_number || "").trim().toUpperCase();
    const recPo = String(rec.purchase_order_num || "").trim().toUpperCase();
    return recSpk === spkUpper || recPo === spkUpper;
  });

  const pendingDocCount = matchedDocs.filter(
    (d) => normMatchText(d.status) === "pending"
  ).length;

  // Pool all received items from matched docs so each incoming item row is attributed accurately
  type PoolEntry = {
    bridgeItemKey: string;
    partNumber: string;
    partName: string;
    qty: number;
    consumed: boolean;
  };
  const receivedPool: PoolEntry[] = [];

  for (const doc of matchedDocs) {
    const docItems = Array.isArray(doc.items) ? doc.items : [];
    for (const it of docItems) {
      if (!it) continue;
      const qtyVal = Number(
        it.qty_received ?? it.qty_ordered ?? it.qty ?? it.quantity ?? 0
      );
      if (qtyVal <= 0) continue;
      receivedPool.push({
        bridgeItemKey: String((it as Record<string, unknown>).bridge_item_key || "").trim(),
        partNumber: normMatchText(it.part_number),
        partName: normMatchText(it.spare_part_name || it.part_name),
        qty: qtyVal,
        consumed: false
      });
    }
  }

  let totalSpkQty = 0;
  let totalReceivedQty = 0;
  let totalRemainingQty = 0;

  const itemProgress: ReceivingItemProgress[] = spk.items.map((spkItem, idx) => {
    const qtySpk = Math.max(0, Number(spkItem.requested_qty) || 0);
    const expectedKey = `${spk.spk_number}::${idx}`;
    const spkPn = normMatchText(spkItem.part_number);
    const spkName = normMatchText(spkItem.spare_part_name);
    const hasPn = isUsablePartNumber(spkItem.part_number);

    let already = 0;
    for (const entry of receivedPool) {
      if (entry.consumed) continue;
      const keyMatch = Boolean(entry.bridgeItemKey && entry.bridgeItemKey === expectedKey);
      const pnMatch = Boolean(!entry.bridgeItemKey && hasPn && entry.partNumber === spkPn);
      const nameMatch = Boolean(!entry.bridgeItemKey && !hasPn && spkName && entry.partName === spkName);
      const fallbackNameMatch = Boolean(
        !entry.bridgeItemKey && hasPn && spkName && entry.partName === spkName
      );

      if (keyMatch || pnMatch || nameMatch || fallbackNameMatch) {
        already += entry.qty;
        entry.consumed = true;
      }
    }

    const cappedReceived = Math.min(qtySpk, already);
    const remaining = Math.max(0, qtySpk - already);
    totalSpkQty += qtySpk;
    totalReceivedQty += cappedReceived;
    totalRemainingQty += remaining;

    return {
      qty_spk: qtySpk,
      qty_already_received: already,
      qty_remaining: remaining,
      is_complete: qtySpk > 0 ? remaining <= 0 : already > 0
    };
  });

  let status: ReceivingProgressStatus = "NOT_RECEIVED";
  if (totalReceivedQty > 0 && totalRemainingQty <= 0) {
    status = "COMPLETE";
  } else if (totalReceivedQty > 0 && totalRemainingQty > 0) {
    status = "PARTIAL";
  }

  return {
    status,
    total_spk_qty: totalSpkQty,
    total_received_qty: totalReceivedQty,
    total_remaining_qty: totalRemainingQty,
    receiving_doc_count: matchedDocs.length,
    pending_doc_count: pendingDocCount,
    next_batch_number: matchedDocs.length + 1,
    item_progress: itemProgress
  };
}

export interface ReceivingInboundItemInput {
  itemIndex: number;
  item: StagedSpkItemPreview;
  qtyNow: number;
}

export function buildInboundReceivingPayloadFromStagedSpk(
  spk: StagedSpkPreview,
  selectedItems: ReceivingInboundItemInput[],
  options: {
    operatorName: string;
    batchNumber: number;
    isPartialBatch: boolean;
    customDeliveryNote?: string;
    receivedDate?: string;
  }
): Partial<InboundReceiving> {
  const today = options.receivedDate || new Date().toISOString().split("T")[0];
  const compactDate = today.replace(/-/g, "");
  const stamp = Date.now();
  const baseReceipt =
    options.customDeliveryNote?.trim() ||
    (spk.receipt_numbers && spk.receipt_numbers[0]) ||
    `DN-API-${compactDate}-${String(stamp).slice(-4)}`;
  const deliveryNote =
    options.batchNumber > 1 && !options.customDeliveryNote?.trim()
      ? `${baseReceipt}-T${options.batchNumber}`
      : baseReceipt;

  const batchLabel = options.isPartialBatch
    ? `Tahap ${options.batchNumber} (Parsial)`
    : options.batchNumber > 1
    ? `Tahap ${options.batchNumber} (Pelunasan)`
    : "Tahap 1 (Penuh)";

  const recItems = selectedItems
    .filter((entry) => entry.qtyNow > 0)
    .map((entry, idx) => {
      const { item, itemIndex, qtyNow } = entry;
      const isItemPartial = qtyNow < item.requested_qty;
      return {
        spare_part_id: `temp-bridge-${stamp}-${idx + 1}`,
        spare_part_name: item.spare_part_name,
        part_name: item.spare_part_name,
        part_number: item.part_number,
        unit: item.unit || "PCS",
        // qty_ordered reflects this delivery note batch so physical QC verifies against actual batch arrival
        // while qty_spk preserves full original SPK order quantity for traceability
        qty_ordered: qtyNow,
        qty_spk: item.requested_qty,
        qty_received: qtyNow,
        qty_rejected: 0,
        qc_status: "Pending" as const,
        item_matched: "Sesuai",
        vessel_name: spk.vessel_name,
        keeper_notes: isItemPartial
          ? `BRIDGE API ${batchLabel}: ${qtyNow} dari ${item.requested_qty} ${item.unit} SPK`
          : `BRIDGE API ${batchLabel}`,
        description: `Diimpor dari BRIDGE API SPK ${spk.spk_number}`,
        bridge_item_key: `${spk.spk_number}::${itemIndex}`
      };
    });

  return {
    purchase_order_num: spk.spk_number,
    spk_number: spk.spk_number,
    delivery_note_num: deliveryNote,
    vendor_id: "vnd-manual",
    vendor_name: spk.vendor_name || "Vendor Logistik BAG",
    vessel_name: spk.vessel_name,
    received_date: today,
    status: ReceivingStatus.PENDING,
    received_by: options.operatorName,
    created_by: options.operatorName,
    keeper_notes: `Diimpor via BRIDGE API (${batchLabel}) | SPK: ${spk.spk_number} | Status Pending: wajib cek fisik barang & unggah foto bukti di menu Receiving.`,
    items: recItems as InboundReceiving["items"]
  };
}
