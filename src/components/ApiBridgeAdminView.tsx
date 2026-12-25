/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  Link2,
  ShieldCheck,
  Key,
  Copy,
  Check,
  RefreshCw,
  Send,
  Download,
  Inbox,
  History,
  Settings,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Trash2,
  Database,
  Lock,
  Filter,
  Search,
  SlidersHorizontal,
  Server,
  Sparkles,
  Wrench,
  Calendar,
  Clock,
  X,
  Ship,
  Building2,
  FileText,
  BookOpen,
  Truck,
  ArrowRight,
  PackageCheck
} from "lucide-react";
import { InboundReceiving, MaterialRequest, User } from "../types.js";
import { supabase, isSupabaseConfigured } from "../supabaseClient.js";
import {
  ApiBridgeConfig,
  ApiBridgeInboxBatch,
  ApiBridgeLogEntry,
  DEFAULT_API_BRIDGE_CONFIG,
  DetSpkRawRow,
  KAPAL_CODE_MAP,
  ReceivingInboundItemInput,
  SpkReceivingProgress,
  StagedSpkPreview,
  buildInboundReceivingPayloadFromStagedSpk,
  buildMaterialRequestsFromStagedSpks,
  computeSpkReceivingProgress,
  getMaxTug5SeqNumber,
  normalizeIncomingPayloadToRows,
  stageDetSpkRowsForTug5
} from "../utils/apiBridgeMapper.js";
import {
  BRIDGE_API_MANUAL_FILENAME,
  downloadBridgeApiManualPdf
} from "../utils/bridgeApiManualPdf.js";

interface ApiBridgeAdminViewProps {
  currentUser: User;
  materialRequests: MaterialRequest[];
  receivingList: InboundReceiving[];
  onAddReceiving: (rec: Partial<InboundReceiving>) => Promise<any>;
  onNavigateTab?: (tab: string) => void;
  onRefresh: () => Promise<void> | void;
}

const LOCAL_CONFIG_KEY = "wms_api_bridge_config_v1";
const LOCAL_INBOX_KEY = "wms_api_bridge_inbox_v1";
const LOCAL_LOGS_KEY = "wms_api_bridge_logs_v1";

const MONTH_OPTIONS = [
  { value: "ALL", label: "Semua Bulan (1 Tahun)" },
  { value: "01", label: "Januari" },
  { value: "02", label: "Februari" },
  { value: "03", label: "Maret" },
  { value: "04", label: "April" },
  { value: "05", label: "Mei" },
  { value: "06", label: "Juni" },
  { value: "07", label: "Juli" },
  { value: "08", label: "Agustus" },
  { value: "09", label: "September" },
  { value: "10", label: "Oktober" },
  { value: "11", label: "November" },
  { value: "12", label: "Desember" }
];

const YEAR_OPTIONS = ["2026", "2025", "2024", "ALL"];

const VALID_MR_COLUMNS = new Set([
  "id",
  "request_number",
  "tug5_number",
  "tug6_number",
  "vessel_name",
  "warehouse_name",
  "request_date",
  "requester_name",
  "work_order_ref",
  "account_code",
  "function_code",
  "delivery_address",
  "status",
  "items",
  "remarks",
  "aldi_signed",
  "aldi_signed_at",
  "aldi_signature_url",
  "alfin_signed",
  "alfin_signed_at",
  "alfin_signature_url",
  "emir_signed",
  "emir_signed_at",
  "emir_signature_url",
  "sumbono_signed",
  "sumbono_signed_at",
  "sumbono_signature_url",
  "created_at",
  "updated_at"
]);

function generateRandomApiKey(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 16; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `BAG-WMS-${new Date().getFullYear()}-${suffix}`;
}

function getDaysInMonth(yearStr: string, monthStr: string): number {
  const y = Number(yearStr);
  const m = Number(monthStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return 31;
  return new Date(y, m, 0).getDate();
}

function computeDateRangeFromSelectors(
  year: string,
  month: string,
  day: string
): { from: string; to: string; label: string } {
  if (year === "ALL") {
    return { from: "", to: "", label: "Semua Tahun & Tanggal" };
  }
  if (month === "ALL") {
    return {
      from: `${year}-01-01`,
      to: `${year}-12-31`,
      label: `Sepanjang Tahun ${year}`
    };
  }
  const monthLabel =
    MONTH_OPTIONS.find((m) => m.value === month)?.label || month;
  const maxDay = getDaysInMonth(year, month);
  if (day !== "ALL") {
    const dNum = Math.max(1, Math.min(maxDay, Number(day) || 1));
    const dPad = String(dNum).padStart(2, "0");
    const exact = `${year}-${month}-${dPad}`;
    return {
      from: exact,
      to: exact,
      label: `Tanggal ${dNum} ${monthLabel} ${year}`
    };
  }
  return {
    from: `${year}-${month}-01`,
    to: `${year}-${month}-${String(maxDay).padStart(2, "0")}`,
    label: `Bulan ${monthLabel} ${year}`
  };
}

async function fetchLiveSupabaseTug5State(): Promise<{
  existingSpks: Set<string>;
  maxSeq: number;
}> {
  const existingSpks = new Set<string>();
  let maxSeq = 836;
  if (!isSupabaseConfigured) {
    return { existingSpks, maxSeq };
  }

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

      const spk = String(row.work_order_ref || "").trim().toUpperCase();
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

async function fetchLiveSupabaseReceivings(
  fallback: InboundReceiving[]
): Promise<InboundReceiving[]> {
  if (!isSupabaseConfigured) return fallback || [];
  try {
    const { data, error } = await supabase
      .from("inbound_receivings")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(2000);
    if (!error && Array.isArray(data)) {
      return data as InboundReceiving[];
    }
  } catch {
    // fallback to current state
  }
  return fallback || [];
}

export default function ApiBridgeAdminView({
  currentUser,
  materialRequests,
  receivingList,
  onAddReceiving,
  onNavigateTab,
  onRefresh
}: ApiBridgeAdminViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<
    "pull" | "inbox" | "config" | "logs"
  >("pull");

  const [config, setConfig] = useState<ApiBridgeConfig>(DEFAULT_API_BRIDGE_CONFIG);
  const [inboxBatches, setInboxBatches] = useState<ApiBridgeInboxBatch[]>([]);
  const [logs, setLogs] = useState<ApiBridgeLogEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [savingConfig, setSavingConfig] = useState<boolean>(false);
  const [showKey, setShowKey] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const [envStatus, setEnvStatus] = useState<{
    checked: boolean;
    configured: boolean;
    baseHost: string;
    baseUrl: string;
  }>({
    checked: false,
    configured: false,
    baseHost: "sertifikasibag.com",
    baseUrl: "https://sertifikasibag.com/logistik_home/api/det_spk.php"
  });

  // STEP 1: Year / Month / Day selector + Latest + after_no modes
  const nowDate = useMemo(() => new Date(), []);
  const [pullMode, setPullMode] = useState<"CALENDAR" | "LATEST" | "AFTER_NO">("CALENDAR");
  const [selectedYear, setSelectedYear] = useState<string>(String(nowDate.getFullYear()));
  const [selectedMonth, setSelectedMonth] = useState<string>(
    String(nowDate.getMonth() + 1).padStart(2, "0")
  );
  const [selectedDay, setSelectedDay] = useState<string>("ALL");
  const [dateFieldType, setDateFieldType] = useState<"SPK" | "RECEIVED">("SPK");
  const [latestRowLimit, setLatestRowLimit] = useState<number>(200);
  const [filterKapal, setFilterKapal] = useState<string>("");
  const [filterNoSpk, setFilterNoSpk] = useState<string>("");
  const [filterQuery, setFilterQuery] = useState<string>("");
  const [filterReceivedOnly, setFilterReceivedOnly] = useState<boolean>(false);
  const [filterAfterNo, setFilterAfterNo] = useState<number>(44469);

  const activeCalendarRange = useMemo(
    () => computeDateRangeFromSelectors(selectedYear, selectedMonth, selectedDay),
    [selectedYear, selectedMonth, selectedDay]
  );

  const dayOptionsForMonth = useMemo(() => {
    if (selectedYear === "ALL" || selectedMonth === "ALL") return [];
    const maxDay = getDaysInMonth(selectedYear, selectedMonth);
    return Array.from({ length: maxDay }, (_, i) => String(i + 1).padStart(2, "0"));
  }, [selectedYear, selectedMonth]);

  // STEP 2 & 3: Preview, Expand All, View Detail Modal, Selective Curation
  const [pullLoading, setPullLoading] = useState<boolean>(false);
  const [pullSummary, setPullSummary] = useState<{
    sourceMode: "CALENDAR" | "LATEST" | "AFTER_NO";
    periodLabel: string;
    totalRows: number;
    pagesFetched: number;
    elapsedMs: number;
    hasMore: boolean;
    lastNo: number;
    fetchedAt: string;
  } | null>(null);
  const [previewSpks, setPreviewSpks] = useState<StagedSpkPreview[]>([]);
  const [previewFilterTab, setPreviewFilterTab] = useState<"ALL" | "NEW" | "RECEIVING" | "DUP">("ALL");
  const [previewSearch, setPreviewSearch] = useState<string>("");
  const [selectedPreviewSpks, setSelectedPreviewSpks] = useState<Record<string, boolean>>({});
  const [excludedItemKeys, setExcludedItemKeys] = useState<Record<string, boolean>>({});
  const [receivingQtyOverrides, setReceivingQtyOverrides] = useState<Record<string, number>>({});
  const [deliveryNotesBySpk, setDeliveryNotesBySpk] = useState<Record<string, string>>({});
  const [expandedSpkSet, setExpandedSpkSet] = useState<Record<string, boolean>>({});
  const [viewModalSpkNumber, setViewModalSpkNumber] = useState<string | null>(null);
  const [publishingSelected, setPublishingSelected] = useState<boolean>(false);
  const [publishingReceiving, setPublishingReceiving] = useState<boolean>(false);
  const [isManualModalOpen, setIsManualModalOpen] = useState<boolean>(false);
  const [lastCreatedReceivingBanner, setLastCreatedReceivingBanner] = useState<{
    count: number;
    spks: string[];
    totalQty: number;
  } | null>(null);

  // Webhook Inbox state
  const [selectedSpksByBatch, setSelectedSpksByBatch] = useState<
    Record<string, Record<string, boolean>>
  >({});
  const [expandedInboxSpkKey, setExpandedInboxSpkKey] = useState<string | null>(null);
  const [syncingBatchId, setSyncingBatchId] = useState<string | null>(null);
  const [inboxFilter, setInboxFilter] = useState<"ALL" | "PENDING" | "SYNCED">("ALL");

  const originUrl =
    typeof window !== "undefined" ? window.location.origin : "https://your-wms.vercel.app";
  const webhookUrl = `${originUrl}/api/integrations/det-spk`;

  const existingTug5SpkSet = useMemo(() => {
    const set = new Set<string>();
    for (const mr of materialRequests || []) {
      const reqNum = String(mr.request_number || "");
      if (reqNum.startsWith("MR6-")) continue;
      const w = String(mr.work_order_ref || mr.spk_number || "").trim().toUpperCase();
      if (w) set.add(w);
    }
    return set;
  }, [materialRequests]);

  const showToast = (type: "success" | "error" | "info", text: string) => {
    setStatusBanner({ type, text });
    window.setTimeout(() => {
      setStatusBanner((prev) => (prev?.text === text ? null : prev));
    }, 7500);
  };

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    });
  };

  const checkServerEnvStatus = async () => {
    try {
      const res = await fetch("/api/integrations/pull-proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CHECK_ENV_STATUS" })
      });
      if (!res.ok) throw new Error("Proxy belum aktif di lokal");
      const json = await res.json();
      setEnvStatus({
        checked: true,
        configured: Boolean(json.env_configured),
        baseHost: json.base_host || "sertifikasibag.com",
        baseUrl: json.base_url || "https://sertifikasibag.com/logistik_home/api/det_spk.php"
      });
    } catch {
      setEnvStatus((prev) => ({ ...prev, checked: true, configured: false }));
    }
  };

  const loadAllBridgeState = async () => {
    setLoading(true);
    let resolvedConfig = DEFAULT_API_BRIDGE_CONFIG;
    let resolvedInbox: ApiBridgeInboxBatch[] = [];
    let resolvedLogs: ApiBridgeLogEntry[] = [];

    try {
      const lc = localStorage.getItem(LOCAL_CONFIG_KEY);
      if (lc) resolvedConfig = { ...DEFAULT_API_BRIDGE_CONFIG, ...JSON.parse(lc) };
      const li = localStorage.getItem(LOCAL_INBOX_KEY);
      if (li) resolvedInbox = JSON.parse(li);
      const ll = localStorage.getItem(LOCAL_LOGS_KEY);
      if (ll) resolvedLogs = JSON.parse(ll);
    } catch {
      // ignore
    }

    if (isSupabaseConfigured) {
      try {
        const [cfgRes, inboxRes, logRes] = await Promise.all([
          supabase
            .from("audit_logs")
            .select("details, timestamp")
            .eq("module", "API_BRIDGE_CONFIG")
            .order("timestamp", { ascending: false })
            .limit(1),
          supabase
            .from("audit_logs")
            .select("id, action, details, timestamp")
            .eq("module", "API_BRIDGE_INBOX")
            .order("timestamp", { ascending: false })
            .limit(40),
          supabase
            .from("audit_logs")
            .select("id, details, timestamp")
            .eq("module", "API_BRIDGE_LOG")
            .order("timestamp", { ascending: false })
            .limit(50)
        ]);

        if (!cfgRes.error && cfgRes.data && cfgRes.data.length > 0 && cfgRes.data[0].details) {
          resolvedConfig = {
            ...DEFAULT_API_BRIDGE_CONFIG,
            ...JSON.parse(cfgRes.data[0].details)
          };
          localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(resolvedConfig));
        }

        if (!inboxRes.error && Array.isArray(inboxRes.data)) {
          const batchMap = new Map<string, ApiBridgeInboxBatch>();
          for (const row of inboxRes.data) {
            if (!row.details) continue;
            try {
              const parsed = JSON.parse(row.details) as ApiBridgeInboxBatch;
              if (parsed?.id && !batchMap.has(parsed.id)) {
                batchMap.set(parsed.id, parsed);
              }
            } catch {
              // ignore
            }
          }
          resolvedInbox = Array.from(batchMap.values()).sort((a, b) =>
            b.received_at.localeCompare(a.received_at)
          );
          localStorage.setItem(LOCAL_INBOX_KEY, JSON.stringify(resolvedInbox));
        }

        if (!logRes.error && Array.isArray(logRes.data)) {
          const parsedLogs: ApiBridgeLogEntry[] = [];
          for (const row of logRes.data) {
            if (!row.details) continue;
            try {
              parsedLogs.push(JSON.parse(row.details) as ApiBridgeLogEntry);
            } catch {
              // ignore
            }
          }
          resolvedLogs = parsedLogs;
          localStorage.setItem(LOCAL_LOGS_KEY, JSON.stringify(resolvedLogs));
        }
      } catch (err) {
        console.warn("Supabase API Bridge read fallback:", err);
      }
    }

    setConfig(resolvedConfig);
    setFilterAfterNo(resolvedConfig.last_synced_no || 44469);
    setInboxBatches(resolvedInbox);
    setLogs(resolvedLogs);

    const initInboxSel: Record<string, Record<string, boolean>> = {};
    for (const batch of resolvedInbox) {
      initInboxSel[batch.id] = {};
    }
    setSelectedSpksByBatch(initInboxSel);
    setLoading(false);
  };

  useEffect(() => {
    loadAllBridgeState();
    checkServerEnvStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persistConfig = async (nextConfig: ApiBridgeConfig, actionLabel = "UPDATE_CONFIG") => {
    const stamped: ApiBridgeConfig = {
      ...nextConfig,
      updated_by: currentUser.name || currentUser.username,
      updated_at: new Date().toISOString()
    };
    setConfig(stamped);
    try {
      localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(stamped));
    } catch {
      // ignore
    }
    if (isSupabaseConfigured) {
      const { error } = await supabase.from("audit_logs").insert([
        {
          action: actionLabel,
          module: "API_BRIDGE_CONFIG",
          details: JSON.stringify(stamped),
          operator: currentUser.name || currentUser.username,
          timestamp: stamped.updated_at
        }
      ]);
      if (error) throw new Error(error.message);
    }
  };

  const persistInboxBatch = async (batch: ApiBridgeInboxBatch, actionLabel: string) => {
    setInboxBatches((prev) => {
      const rest = prev.filter((b) => b.id !== batch.id);
      const next = [batch, ...rest].sort((a, b) =>
        b.received_at.localeCompare(a.received_at)
      );
      try {
        localStorage.setItem(LOCAL_INBOX_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    if (isSupabaseConfigured) {
      await supabase.from("audit_logs").insert([
        {
          action: actionLabel,
          module: "API_BRIDGE_INBOX",
          details: JSON.stringify(batch),
          operator: currentUser.name || currentUser.username,
          timestamp: new Date().toISOString()
        }
      ]);
    }
  };

  const appendBridgeLog = async (entry: ApiBridgeLogEntry) => {
    setLogs((prev) => {
      const next = [entry, ...prev].slice(0, 60);
      try {
        localStorage.setItem(LOCAL_LOGS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    if (isSupabaseConfigured) {
      await supabase.from("audit_logs").insert([
        {
          action: entry.action,
          module: "API_BRIDGE_LOG",
          details: JSON.stringify(entry),
          operator: entry.operator,
          timestamp: entry.timestamp
        }
      ]);
    }
  };

  // ===========================================================================
  // STEP 1: PULL PREVIEW FROM det_spk.php (CALENDAR / LATEST / AFTER_NO)
  // ===========================================================================
  const handlePullPreview = async (overrideMode?: "CALENDAR" | "LATEST" | "AFTER_NO") => {
    const activeMode = overrideMode || pullMode;
    setPullLoading(true);
    try {
      const filters: Record<string, unknown> = {};
      let periodLabel = "";

      if (activeMode === "LATEST") {
        filters.per_page = latestRowLimit;
        filters.max_pages = 1;
        filters.sort = "no_desc";
        periodLabel = `${latestRowLimit} Baris Terbaru det_spk`;
      } else if (activeMode === "AFTER_NO") {
        filters.after_no = Math.max(0, Number(filterAfterNo) || 0);
        filters.per_page = 500;
        filters.max_pages = 6;
        filters.sort = "no_asc";
        periodLabel = `Data Baru setelah no #${filters.after_no}`;
      } else {
        filters.per_page = 500;
        filters.max_pages = 6;
        filters.sort = "no_asc";
        periodLabel = activeCalendarRange.label;

        if (activeCalendarRange.from && activeCalendarRange.to) {
          if (dateFieldType === "SPK") {
            filters.spk_date_from = activeCalendarRange.from;
            filters.spk_date_to = activeCalendarRange.to;
          } else {
            filters.date_from = activeCalendarRange.from;
            filters.date_to = activeCalendarRange.to;
          }
        }
        if (filterKapal.trim()) filters.kapal = filterKapal.trim();
        if (filterNoSpk.trim()) {
          filters.no_spk = filterNoSpk.trim();
          filters.match = "partial";
        }
        if (filterQuery.trim()) filters.q = filterQuery.trim();
        if (filterReceivedOnly) filters.received_only = true;
      }

      const res = await fetch("/api/integrations/pull-proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "SERVER_ENV_SMS",
          filters
        })
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${json.http_status || res.status}`);
      }

      const rows: DetSpkRawRow[] = normalizeIncomingPayloadToRows(json.data);
      const liveState = await fetchLiveSupabaseTug5State();
      const mergedExisting = new Set<string>([
        ...existingTug5SpkSet,
        ...liveState.existingSpks
      ]);

      const staged = stageDetSpkRowsForTug5(rows, mergedExisting, config.last_synced_no, {
        ignoreWatermark: activeMode !== "AFTER_NO",
        source: envStatus.baseHost || "sertifikasibag.com",
        mode: "PULL_API"
      });

      setPreviewSpks(staged.spks);
      setSelectedPreviewSpks({});
      setExcludedItemKeys({});
      setReceivingQtyOverrides({});
      setDeliveryNotesBySpk({});
      setExpandedSpkSet({});
      setViewModalSpkNumber(null);
      setPreviewFilterTab("ALL");
      setPullSummary({
        sourceMode: activeMode,
        periodLabel,
        totalRows: Number(json.total_rows || rows.length),
        pagesFetched: Number(json.pages_fetched || 1),
        elapsedMs: Number(json.elapsed_ms || 0),
        hasMore: Boolean(json.has_more),
        lastNo: Number(json.last_no || staged.max_row_no || config.last_synced_no),
        fetchedAt: new Date().toISOString()
      });

      await appendBridgeLog({
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: `PREVIEW_${activeMode}`,
        source: envStatus.baseHost || "sertifikasibag.com",
        status: staged.new_spk_count > 0 ? "SUCCESS" : "SKIPPED",
        http_status: Number(json.http_status || 200),
        received_rows: rows.length,
        new_spks: staged.new_spk_count,
        duplicate_spks: staged.duplicate_spk_count,
        max_no: Number(json.last_no || staged.max_row_no || config.last_synced_no),
        message: `Pratinjau (${periodLabel}): ${rows.length} baris, ${staged.new_spk_count} SPK baru siap dipilah, ${staged.duplicate_spk_count} duplikat terkunci.`,
        operator: currentUser.name || currentUser.username
      });

      if (rows.length === 0) {
        showToast(
          "info",
          `Tidak ditemukan data det_spk pada periode "${periodLabel}". Coba ganti bulan atau gunakan tab Lihat Data Terbaru.`
        );
      } else {
        showToast(
          "success",
          `Pratinjau "${periodLabel}" berhasil dimuat: ${staged.new_spk_count} SPK baru untuk dipilah dan ${staged.duplicate_spk_count} duplikat otomatis terkunci.`
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal menarik data dari API det_spk.php.";
      showToast("error", msg);
      await appendBridgeLog({
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: "PREVIEW_PULL_ERROR",
        source: envStatus.baseHost || "sertifikasibag.com",
        status: "ERROR",
        http_status: 500,
        received_rows: 0,
        new_spks: 0,
        duplicate_spks: 0,
        max_no: config.last_synced_no,
        message: msg,
        operator: currentUser.name || currentUser.username
      });
    } finally {
      setPullLoading(false);
    }
  };

  type AnnotatedSpkPreview = StagedSpkPreview & {
    receiving_progress: SpkReceivingProgress;
    is_fully_locked: boolean;
  };

  const annotatedPreviewSpks: AnnotatedSpkPreview[] = useMemo(() => {
    return previewSpks.map((spk) => {
      const liveDup =
        spk.is_duplicate || existingTug5SpkSet.has(spk.spk_number.trim().toUpperCase());
      const receivingProgress = computeSpkReceivingProgress(spk, receivingList || []);
      const isFullyLocked = liveDup && receivingProgress.status === "COMPLETE";
      return {
        ...spk,
        is_duplicate: liveDup,
        receiving_progress: receivingProgress,
        is_fully_locked: isFullyLocked
      };
    });
  }, [previewSpks, existingTug5SpkSet, receivingList]);

  const getEffectiveReceivingQty = (
    spk: AnnotatedSpkPreview,
    itemIndex: number
  ): number => {
    const prog = spk.receiving_progress.item_progress[itemIndex];
    if (!prog || prog.is_complete || prog.qty_remaining <= 0) return 0;
    const itemKey = `${spk.spk_number}::${itemIndex}`;
    if (excludedItemKeys[itemKey]) return 0;
    if (receivingQtyOverrides[itemKey] !== undefined) {
      const raw = Number(receivingQtyOverrides[itemKey]);
      if (!Number.isFinite(raw) || raw <= 0) return 0;
      return Math.min(prog.qty_remaining, raw);
    }
    return prog.qty_remaining;
  };

  const filteredPreviewSpks = useMemo(() => {
    const q = previewSearch.trim().toLowerCase();
    return annotatedPreviewSpks.filter((spk) => {
      if (previewFilterTab === "NEW" && spk.is_duplicate) return false;
      if (previewFilterTab === "RECEIVING" && spk.receiving_progress.status === "COMPLETE") {
        return false;
      }
      if (previewFilterTab === "DUP" && !spk.is_fully_locked) return false;
      if (!q) return true;
      const inHeader =
        spk.spk_number.toLowerCase().includes(q) ||
        spk.vessel_name.toLowerCase().includes(q) ||
        (spk.title_spk || "").toLowerCase().includes(q) ||
        (spk.vendor_name || "").toLowerCase().includes(q);
      if (inHeader) return true;
      return spk.items.some(
        (it) =>
          it.spare_part_name.toLowerCase().includes(q) ||
          it.part_number.toLowerCase().includes(q)
      );
    });
  }, [annotatedPreviewSpks, previewFilterTab, previewSearch]);

  const previewCounts = useMemo(() => {
    let newSpks = 0;
    let readyReceivingSpks = 0;
    let partialReceivingSpks = 0;
    let fullyDoneSpks = 0;
    let selectedSpksCount = 0;
    let selectedItemsCount = 0;
    let selectedReceivingSpksCount = 0;
    let selectedReceivingItemsCount = 0;
    let selectedReceivingTotalQty = 0;

    for (const spk of annotatedPreviewSpks) {
      if (!spk.is_duplicate) newSpks += 1;
      if (spk.receiving_progress.status !== "COMPLETE") {
        readyReceivingSpks += 1;
        if (spk.receiving_progress.status === "PARTIAL") partialReceivingSpks += 1;
      }
      if (spk.is_fully_locked) fullyDoneSpks += 1;

      if (selectedPreviewSpks[spk.spk_number]) {
        if (!spk.is_duplicate) {
          const activeItems = spk.items.filter(
            (_, idx) => !excludedItemKeys[`${spk.spk_number}::${idx}`]
          );
          if (activeItems.length > 0) {
            selectedSpksCount += 1;
            selectedItemsCount += activeItems.length;
          }
        }
        if (spk.receiving_progress.status !== "COMPLETE") {
          let spkQtyNow = 0;
          let spkItemNow = 0;
          spk.items.forEach((_, idx) => {
            const q = getEffectiveReceivingQty(spk, idx);
            if (q > 0) {
              spkQtyNow += q;
              spkItemNow += 1;
            }
          });
          if (spkItemNow > 0 && spkQtyNow > 0) {
            selectedReceivingSpksCount += 1;
            selectedReceivingItemsCount += spkItemNow;
            selectedReceivingTotalQty += spkQtyNow;
          }
        }
      }
    }
    return {
      newSpks,
      readyReceivingSpks,
      partialReceivingSpks,
      dupSpks: fullyDoneSpks,
      selectedSpksCount,
      selectedItemsCount,
      selectedReceivingSpksCount,
      selectedReceivingItemsCount,
      selectedReceivingTotalQty
    };
  }, [annotatedPreviewSpks, selectedPreviewSpks, excludedItemKeys, receivingQtyOverrides]);

  const pendingReceivingTotal = useMemo(
    () =>
      (receivingList || []).filter(
        (r) => String(r?.status || "").trim().toLowerCase() === "pending"
      ).length,
    [receivingList]
  );

  const allVisibleExpanded =
    filteredPreviewSpks.length > 0 &&
    filteredPreviewSpks.every((s) => Boolean(expandedSpkSet[s.spk_number]));

  const handleToggleExpandAll = () => {
    if (allVisibleExpanded) {
      setExpandedSpkSet({});
    } else {
      const next: Record<string, boolean> = {};
      for (const s of filteredPreviewSpks) next[s.spk_number] = true;
      setExpandedSpkSet(next);
    }
  };

  const handleSelectVisibleNewSpks = () => {
    const next = { ...selectedPreviewSpks };
    for (const spk of filteredPreviewSpks) {
      if (!spk.is_duplicate) next[spk.spk_number] = true;
    }
    setSelectedPreviewSpks(next);
  };

  const handleSelectVisibleReceivingSpks = () => {
    const next = { ...selectedPreviewSpks };
    for (const spk of filteredPreviewSpks) {
      if (spk.receiving_progress.status !== "COMPLETE") {
        next[spk.spk_number] = true;
      }
    }
    setSelectedPreviewSpks(next);
  };

  const handleClearPreviewSelection = () => {
    setSelectedPreviewSpks({});
  };

  const handleUncheckAllServiceItems = () => {
    const next = { ...excludedItemKeys };
    let count = 0;
    for (const spk of annotatedPreviewSpks) {
      if (spk.is_fully_locked) continue;
      spk.items.forEach((it, idx) => {
        if (it.is_service_item) {
          next[`${spk.spk_number}::${idx}`] = true;
          count += 1;
        }
      });
    }
    setExcludedItemKeys(next);
    showToast(
      "info",
      count > 0
        ? `${count} baris jasa otomatis dilepas centangnya agar hanya barang fisik gudang yang diproses.`
        : "Tidak ditemukan baris jasa pada pratinjau saat ini."
    );
  };

  const modalSpk = useMemo(() => {
    if (!viewModalSpkNumber) return null;
    return annotatedPreviewSpks.find((s) => s.spk_number === viewModalSpkNumber) || null;
  }, [viewModalSpkNumber, annotatedPreviewSpks]);

  // ===========================================================================
  // STEP 4: PUBLISH ONLY CURATED SPKs TO TUG 5 (2-LAYER ANTI DUPLICATE CHECK!)
  // ===========================================================================
  const handlePublishSelectedPreviewToTug5 = async () => {
    const candidateSpks: StagedSpkPreview[] = [];
    for (const spk of annotatedPreviewSpks) {
      if (spk.is_duplicate || !selectedPreviewSpks[spk.spk_number]) continue;
      const keptItems = spk.items.filter(
        (_, idx) => !excludedItemKeys[`${spk.spk_number}::${idx}`]
      );
      if (keptItems.length > 0) {
        candidateSpks.push({
          ...spk,
          item_count: keptItems.length,
          items: keptItems
        });
      }
    }

    if (candidateSpks.length === 0) {
      showToast("info", "Pilih minimal 1 SPK baru beserta itemnya terlebih dahulu.");
      return;
    }

    setPublishingSelected(true);
    try {
      const liveState = await fetchLiveSupabaseTug5State();
      const liveExisting = new Set<string>([
        ...existingTug5SpkSet,
        ...liveState.existingSpks
      ]);

      const safeToInsert: StagedSpkPreview[] = [];
      const blockedLateDups: string[] = [];

      for (const spk of candidateSpks) {
        if (liveExisting.has(spk.spk_number.trim().toUpperCase())) {
          blockedLateDups.push(spk.spk_number);
        } else {
          safeToInsert.push(spk);
        }
      }

      if (safeToInsert.length === 0) {
        showToast(
          "info",
          `Semua SPK yang dipilih (${blockedLateDups.join(", ")}) ternyata sudah ada di TUG 5 Supabase sehingga tidak ada yang digandakan.`
        );
        await onRefresh();
        return;
      }

      const maxSeq = Math.max(
        getMaxTug5SeqNumber(materialRequests),
        liveState.maxSeq
      );
      const newMRs = buildMaterialRequestsFromStagedSpks(
        safeToInsert,
        maxSeq,
        config.default_warehouse || "Gudang Merak"
      );

      if (isSupabaseConfigured) {
        const sanitizedRows = newMRs.map((rec) => {
          const clean: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(rec)) {
            if (VALID_MR_COLUMNS.has(k)) clean[k] = v;
          }
          return clean;
        });

        for (let i = 0; i < sanitizedRows.length; i += 25) {
          const chunk = sanitizedRows.slice(i, i + 25);
          const { error } = await supabase
            .from("material_requests")
            .upsert(chunk, { onConflict: "id" });
          if (error) throw new Error(`Supabase gagal menyimpan: ${error.message}`);
        }
      }

      const insertedSet = new Set(
        safeToInsert.map((s) => s.spk_number.trim().toUpperCase())
      );
      const remainingUnselectedNew = annotatedPreviewSpks.filter(
        (s) => !s.is_duplicate && !insertedSet.has(s.spk_number.trim().toUpperCase())
      ).length;

      let nextWatermark = config.last_synced_no;
      if (
        pullSummary?.sourceMode === "AFTER_NO" &&
        remainingUnselectedNew === 0 &&
        pullSummary.lastNo > config.last_synced_no
      ) {
        nextWatermark = pullSummary.lastNo;
        await persistConfig(
          { ...config, last_synced_no: nextWatermark },
          "UPDATE_WATERMARK"
        );
        setFilterAfterNo(nextWatermark);
      }

      const totalInsertedItems = safeToInsert.reduce((acc, s) => acc + s.item_count, 0);
      await appendBridgeLog({
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: "CURATED_SYNC_TO_TUG5",
        source: envStatus.baseHost || "sertifikasibag.com",
        status: "SUCCESS",
        http_status: 200,
        received_rows: totalInsertedItems,
        new_spks: safeToInsert.length,
        duplicate_spks: blockedLateDups.length,
        max_no: nextWatermark,
        message: `${currentUser.name || currentUser.username} menerbitkan ${safeToInsert.length} SPK terpilih (${totalInsertedItems} item) ke TUG 5: ${newMRs[0]?.tug5_number} s.d. ${newMRs[newMRs.length - 1]?.tug5_number}.`,
        operator: currentUser.name || currentUser.username
      });

      setPreviewSpks((prev) =>
        prev.map((spk) =>
          insertedSet.has(spk.spk_number.trim().toUpperCase())
            ? {
                ...spk,
                is_duplicate: true,
                duplicate_reason: "Baru saja diterbitkan ke TUG 5"
              }
            : spk
        )
      );
      setSelectedPreviewSpks((prev) => {
        const next = { ...prev };
        for (const spk of safeToInsert) delete next[spk.spk_number];
        return next;
      });

      await onRefresh();
      showToast(
        "success",
        `${safeToInsert.length} SPK terpilih (${totalInsertedItems} item) berhasil masuk ke Permintaan Barang TUG 5 (${newMRs[0]?.tug5_number} s.d. ${newMRs[newMRs.length - 1]?.tug5_number}).`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Gagal menerbitkan SPK terpilih ke TUG 5."
      );
    } finally {
      setPublishingSelected(false);
    }
  };

  // ===========================================================================
  // STEP 4B: SEND SELECTED SPKs TO RECEIVING INBOUND (STATUS PENDING + PARTIAL)
  // ===========================================================================
  const handleSendSpksToReceiving = async (targetSpkNumbers?: string[]) => {
    const targets = targetSpkNumbers
      ? annotatedPreviewSpks.filter((s) => targetSpkNumbers.includes(s.spk_number))
      : annotatedPreviewSpks.filter((s) => Boolean(selectedPreviewSpks[s.spk_number]));

    if (targets.length === 0) {
      showToast(
        "info",
        "Pilih minimal 1 SPK yang belum lengkap di Receiving terlebih dahulu."
      );
      return;
    }

    setPublishingReceiving(true);
    try {
      // 2-layer live verification against Supabase inbound_receivings before creating
      const liveReceivings = await fetchLiveSupabaseReceivings(receivingList || []);
      const operatorName = currentUser.name || currentUser.username || "Petugas Gudang";

      const createdSpks: string[] = [];
      const skippedCompleteSpks: string[] = [];
      let totalCreatedItems = 0;
      let totalCreatedQty = 0;

      for (const spk of targets) {
        const liveProgress = computeSpkReceivingProgress(spk, liveReceivings);
        if (liveProgress.status === "COMPLETE") {
          skippedCompleteSpks.push(spk.spk_number);
          continue;
        }

        const inboundItems: ReceivingInboundItemInput[] = [];
        let batchQtyTotal = 0;

        spk.items.forEach((item, idx) => {
          const itemKey = `${spk.spk_number}::${idx}`;
          const liveItemProg = liveProgress.item_progress[idx];
          if (!liveItemProg || liveItemProg.is_complete || liveItemProg.qty_remaining <= 0) {
            return;
          }
          if (excludedItemKeys[itemKey]) return;

          const desiredQty =
            receivingQtyOverrides[itemKey] !== undefined
              ? Math.max(0, Number(receivingQtyOverrides[itemKey]) || 0)
              : liveItemProg.qty_remaining;
          const safeQtyNow = Math.min(liveItemProg.qty_remaining, desiredQty);

          if (safeQtyNow > 0) {
            inboundItems.push({ itemIndex: idx, item, qtyNow: safeQtyNow });
            batchQtyTotal += safeQtyNow;
          }
        });

        if (inboundItems.length === 0 || batchQtyTotal <= 0) {
          continue;
        }

        const isPartialBatch = batchQtyTotal < liveProgress.total_remaining_qty;
        const payload = buildInboundReceivingPayloadFromStagedSpk(spk, inboundItems, {
          operatorName,
          batchNumber: liveProgress.next_batch_number,
          isPartialBatch,
          customDeliveryNote: deliveryNotesBySpk[spk.spk_number]
        });

        await onAddReceiving(payload);
        createdSpks.push(`${spk.spk_number} (Tahap ${liveProgress.next_batch_number})`);
        totalCreatedItems += inboundItems.length;
        totalCreatedQty += batchQtyTotal;
      }

      if (createdSpks.length === 0) {
        showToast(
          "info",
          skippedCompleteSpks.length > 0
            ? `SPK (${skippedCompleteSpks.join(", ")}) sudah lengkap 100% di Receiving sehingga tidak digandakan.`
            : "Tidak ada item dengan Qty Datang Kali Ini > 0 yang dipilih."
        );
        return;
      }

      await appendBridgeLog({
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: "BRIDGE_TO_RECEIVING_PENDING",
        source: envStatus.baseHost || "sertifikasibag.com",
        status: "SUCCESS",
        http_status: 200,
        received_rows: totalCreatedItems,
        new_spks: createdSpks.length,
        duplicate_spks: skippedCompleteSpks.length,
        max_no: config.last_synced_no,
        message: `${operatorName} memasukkan ${createdSpks.length} dokumen Receiving (Status Pending, ${totalCreatedItems} item, total ${totalCreatedQty} qty): ${createdSpks.join(", ")}.`,
        operator: operatorName
      });

      // Clear overrides for submitted SPKs so next partial batch starts fresh from live remaining qty
      const submittedKeys = new Set(targets.map((s) => s.spk_number));
      setReceivingQtyOverrides((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) {
          const spkPart = k.split("::")[0];
          if (submittedKeys.has(spkPart)) delete next[k];
        }
        return next;
      });
      setDeliveryNotesBySpk((prev) => {
        const next = { ...prev };
        for (const s of submittedKeys) delete next[s];
        return next;
      });
      if (!targetSpkNumbers) {
        setSelectedPreviewSpks({});
      } else {
        setViewModalSpkNumber(null);
      }

      setLastCreatedReceivingBanner({
        count: createdSpks.length,
        spks: createdSpks,
        totalQty: totalCreatedQty
      });

      await onRefresh();
      showToast(
        "success",
        `${createdSpks.length} dokumen berhasil masuk ke Receiving Inbound berstatus Pending (${totalCreatedItems} item, ${totalCreatedQty} qty). Silakan cek fisik & unggah foto bukti di menu Receiving.`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error
          ? err.message
          : "Gagal memasukkan SPK terpilih ke Receiving Inbound."
      );
    } finally {
      setPublishingReceiving(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await persistConfig(config, "SAVE_BRIDGE_CONFIG");
      setFilterAfterNo(config.last_synced_no);
      showToast("success", "Konfigurasi Jembatan API berhasil disimpan.");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Gagal menyimpan konfigurasi.");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSyncInboxBatchToTug5 = async (batch: ApiBridgeInboxBatch) => {
    const selectionMap = selectedSpksByBatch[batch.id] || {};
    const chosenSpks = batch.spks.filter((spk) => {
      const liveDup = existingTug5SpkSet.has(spk.spk_number.trim().toUpperCase());
      return !liveDup && selectionMap[spk.spk_number];
    });
    if (chosenSpks.length === 0) {
      showToast("info", "Centang minimal 1 SPK baru di batch ini terlebih dahulu.");
      return;
    }

    setSyncingBatchId(batch.id);
    try {
      const liveState = await fetchLiveSupabaseTug5State();
      const liveExisting = new Set<string>([
        ...existingTug5SpkSet,
        ...liveState.existingSpks
      ]);
      const safeToInsert = chosenSpks.filter(
        (s) => !liveExisting.has(s.spk_number.trim().toUpperCase())
      );
      if (safeToInsert.length === 0) {
        showToast("info", "SPK yang dipilih ternyata sudah ada di TUG 5.");
        return;
      }

      const maxSeq = Math.max(
        getMaxTug5SeqNumber(materialRequests),
        liveState.maxSeq
      );
      const newMRs = buildMaterialRequestsFromStagedSpks(
        safeToInsert,
        maxSeq,
        config.default_warehouse || "Gudang Merak"
      );

      if (isSupabaseConfigured) {
        const sanitizedRows = newMRs.map((rec) => {
          const clean: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(rec)) {
            if (VALID_MR_COLUMNS.has(k)) clean[k] = v;
          }
          return clean;
        });
        for (let i = 0; i < sanitizedRows.length; i += 25) {
          const { error } = await supabase
            .from("material_requests")
            .upsert(sanitizedRows.slice(i, i + 25), { onConflict: "id" });
          if (error) throw new Error(error.message);
        }
      }

      const nowIso = new Date().toISOString();
      await persistInboxBatch(
        {
          ...batch,
          status: "SYNCED",
          synced_spk_count: safeToInsert.length,
          synced_at: nowIso,
          synced_by: currentUser.name || currentUser.username
        },
        "BATCH_SYNCED_TO_TUG5"
      );
      await appendBridgeLog({
        id: `log-${Date.now()}`,
        timestamp: nowIso,
        action: "SYNC_WEBHOOK_INBOX",
        source: batch.source,
        status: "SUCCESS",
        http_status: 200,
        received_rows: safeToInsert.reduce((a, s) => a + s.item_count, 0),
        new_spks: safeToInsert.length,
        duplicate_spks: chosenSpks.length - safeToInsert.length,
        max_no: Math.max(config.last_synced_no, batch.max_row_no),
        message: `Menyinkronkan ${safeToInsert.length} SPK dari Kotak Masuk Webhook ke TUG 5.`,
        operator: currentUser.name || currentUser.username
      });
      await onRefresh();
      showToast("success", `${safeToInsert.length} SPK baru berhasil masuk ke TUG 5.`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Gagal sinkronisasi.");
    } finally {
      setSyncingBatchId(null);
    }
  };

  const pendingInboxCount = inboxBatches.filter((b) => b.status === "PENDING_REVIEW").length;
  const filteredInbox = inboxBatches.filter((b) => {
    if (inboxFilter === "PENDING") return b.status === "PENDING_REVIEW";
    if (inboxFilter === "SYNCED") return b.status === "SYNCED";
    return b.status !== "DISMISSED";
  });

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-6 space-y-5">
      {/* Executive Header */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 shadow-lg border border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-black uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                <ShieldCheck className="w-3 h-3" />
                Super Admin &amp; Aldi Hidayat
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                  envStatus.configured
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                    : "bg-amber-500/20 text-amber-300 border border-amber-400/30"
                }`}
              >
                <Server className="w-3 h-3" />
                {envStatus.configured
                  ? `Terhubung Aman via Server Vercel (${envStatus.baseHost})`
                  : "Menunggu DET_SPK_API_KEY di Vercel Env"}
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2.5">
              <Link2 className="w-5 h-5 text-sky-400" />
              <span>BRIDGE API (TUG 5 &amp; Receiving Inbound)</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Tarik pratinjau SPK dari{" "}
              <code className="px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-xs">
                {envStatus.baseHost}/logistik_home/api/det_spk.php
              </code>
              , periksa detail barang di View Isi, lalu kirim pilihan Anda ke TUG 5 atau langsung ke
              Receiving Inbound berstatus Pending (mendukung kedatangan penuh maupun parsial bertahap).
            </p>
          </div>

          <div className="self-start lg:self-center flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsManualModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-mono font-bold text-sky-200 cursor-pointer transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-sky-300" />
              <span>Manual Book PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                loadAllBridgeState();
                checkServerEnvStatus();
              }}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono font-bold text-slate-100 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${loading ? "animate-spin" : ""}`} />
              <span>Segarkan</span>
            </button>
          </div>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5">
            <div className="text-[10px] font-mono uppercase text-slate-400">
              SPK Unik di TUG 5 Saat Ini
            </div>
            <div className="text-lg font-black font-mono text-sky-300 mt-0.5">
              {existingTug5SpkSet.size.toLocaleString("id-ID")} SPK
            </div>
            <div className="text-[11px] text-slate-400">Otomatis terkunci anti duplikat</div>
          </div>

          <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5">
            <div className="text-[10px] font-mono uppercase text-slate-400">
              Dokumen Receiving Inbound
            </div>
            <div className="text-lg font-black font-mono text-amber-300 mt-0.5">
              {(receivingList || []).length.toLocaleString("id-ID")} Dokumen
            </div>
            <div className="text-[11px] text-slate-400">
              {pendingReceivingTotal} menunggu cek fisik &amp; foto (Pending)
            </div>
          </div>

          <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5">
            <div className="text-[10px] font-mono uppercase text-slate-400">
              SPK Dipilih di Pratinjau
            </div>
            <div className="text-lg font-black font-mono text-emerald-300 mt-0.5">
              {previewCounts.selectedSpksCount} TUG 5 | {previewCounts.selectedReceivingSpksCount} Inbound
            </div>
            <div className="text-[11px] text-slate-400">
              {previewCounts.readyReceivingSpks} SPK siap masuk Receiving ({previewCounts.partialReceivingSpks} parsial)
            </div>
          </div>

          <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5">
            <div className="text-[10px] font-mono uppercase text-slate-400">
              Log Aktivitas BRIDGE API
            </div>
            <div className="text-lg font-black font-mono text-indigo-300 mt-0.5">
              {logs.length} Catatan
            </div>
            <div className="text-[11px] text-slate-400">Patokan after_no #{config.last_synced_no.toLocaleString("id-ID")}</div>
          </div>
        </div>
      </div>

      {/* Shortcut Banner after sending to Receiving Pending */}
      {lastCreatedReceivingBanner && (
        <div className="bg-sky-50 border border-sky-300 rounded-2xl p-4 text-sky-950 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-2.5 text-xs">
            <PackageCheck className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-black text-sky-900">
                {lastCreatedReceivingBanner.count} Dokumen Receiving Berstatus Pending Siap Diverifikasi ({lastCreatedReceivingBanner.totalQty} Qty)
              </div>
              <div className="text-sky-800 mt-0.5">
                {lastCreatedReceivingBanner.spks.join(" | ")} — lanjutkan cek fisik barang &amp; unggah foto bukti di menu Receiving (Inbound).
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab("receiving")}
                className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <span>Buka Menu Receiving</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setLastCreatedReceivingBanner(null)}
              className="p-1.5 rounded-lg text-sky-700 hover:bg-sky-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Vercel Env Setup Banner if DET_SPK_API_KEY not yet set */}
      {envStatus.checked && !envStatus.configured && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-amber-950 space-y-2 shadow-xs">
          <div className="flex items-start gap-2.5">
            <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1.5 text-xs">
              <div className="font-black text-sm text-amber-900">
                Pasang 1 Kali di Vercel Environment Variables Sebelum Tarik Data:
              </div>
              <p className="leading-relaxed">
                Buka <strong>Vercel Dashboard → Project Settings → Environment Variables</strong>,
                tambahkan <strong>DET_SPK_API_KEY</strong> dengan nilai kunci API dari teman Anda,
                lalu klik <strong>Redeploy</strong>. Setelah itu tombol pratinjau akan langsung aktif
                tanpa pernah menaruh kunci di kode browser.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="inline-flex items-center gap-2 bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 font-mono text-[11px]">
                  <span className="font-black text-amber-900">DET_SPK_API_KEY</span>
                  <button
                    type="button"
                    onClick={() => copyText("env-key", "DET_SPK_API_KEY")}
                    className="px-1.5 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold cursor-pointer flex items-center gap-1"
                  >
                    {copiedId === "env-key" ? (
                      <Check className="w-3 h-3 text-emerald-700" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>Salin Nama</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Status Banner */}
      {statusBanner && (
        <div
          className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border text-xs sm:text-sm font-medium shadow-xs ${
            statusBanner.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : statusBanner.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-900"
              : "bg-sky-50 border-sky-200 text-sky-900"
          }`}
        >
          {statusBanner.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Sub Navigation Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-1.5 rounded-xl border border-slate-200 shadow-xs">
        {(
          [
            { id: "pull", label: "Tarik & Pilah det_spk (Utama)", icon: SlidersHorizontal },
            {
              id: "inbox",
              label: `Kotak Masuk Webhook${pendingInboxCount > 0 ? ` (${pendingInboxCount})` : ""}`,
              icon: Inbox
            },
            { id: "config", label: "Pengaturan & Referensi Kapal", icon: Settings },
            { id: "logs", label: "Riwayat Log API", icon: History }
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                active
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? "text-sky-400" : "text-slate-400"}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: TARIK PRATINJAU (TAHUN / BULAN / TANGGAL) & VIEW ISI SPK       */}
      {/* ===================================================================== */}
      {activeSubTab === "pull" && (
        <div className="space-y-5">
          {/* STEP 1: Filter Bar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-indigo-600" />
                  <span>Langkah 1: Pilih Tahun, Bulan, Tanggal atau Data Terbaru</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Klik <strong>Lihat Pratinjau</strong> untuk menampilkan daftar SPK beserta isinya dari website teman Anda. Belum ada data yang masuk ke TUG 5 sebelum Anda pilih.
                </p>
              </div>

              <div className="inline-flex flex-wrap bg-slate-100 p-1 rounded-xl text-xs font-bold self-start gap-1">
                <button
                  type="button"
                  onClick={() => setPullMode("CALENDAR")}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer transition-all flex items-center gap-1.5 ${
                    pullMode === "CALENDAR"
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Tahun / Bulan / Tanggal</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPullMode("LATEST")}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer transition-all flex items-center gap-1.5 ${
                    pullMode === "LATEST"
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Data Terbaru</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPullMode("AFTER_NO")}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer transition-all flex items-center gap-1.5 ${
                    pullMode === "AFTER_NO"
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>Sejak after_no</span>
                </button>
              </div>
            </div>

            {pullMode === "CALENDAR" && (
              <div className="space-y-3">
                {/* Row 1: Year / Month / Day / Date Basis */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Pilih Tahun</label>
                    <select
                      value={selectedYear}
                      onChange={(e) => {
                        setSelectedYear(e.target.value);
                        if (e.target.value === "ALL") {
                          setSelectedMonth("ALL");
                          setSelectedDay("ALL");
                        }
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {YEAR_OPTIONS.map((y) => (
                        <option key={y} value={y}>
                          {y === "ALL" ? "Semua Tahun" : `Tahun ${y}`}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Pilih Bulan</label>
                    <select
                      value={selectedMonth}
                      disabled={selectedYear === "ALL"}
                      onChange={(e) => {
                        setSelectedMonth(e.target.value);
                        setSelectedDay("ALL");
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {MONTH_OPTIONS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">
                      Pilih Tanggal (Opsional)
                    </label>
                    <select
                      value={selectedDay}
                      disabled={selectedYear === "ALL" || selectedMonth === "ALL"}
                      onChange={(e) => setSelectedDay(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="ALL">Semua Tanggal (1 Bulan Penuh)</option>
                      {dayOptionsForMonth.map((d) => (
                        <option key={d} value={d}>
                          Tanggal {Number(d)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">
                      Berdasarkan Tanggal
                    </label>
                    <select
                      value={dateFieldType}
                      onChange={(e) =>
                        setDateFieldType(e.target.value as "SPK" | "RECEIVED")
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="SPK">Tanggal SPK (date_spk)</option>
                      <option value="RECEIVED">Tanggal Terima (received)</option>
                    </select>
                  </div>
                </div>

                {/* Row 2: Optional Vessel / SPK / Free Query */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">
                      Filter Kapal (Opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="misal: Martha, Arimbi, atau 16"
                      value={filterKapal}
                      onChange={(e) => setFilterKapal(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">
                      Cari Nomor SPK (Opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="misal: P40 atau 0048.SPBJ"
                      value={filterNoSpk}
                      onChange={(e) => setFilterNoSpk(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">
                      Cari Nama Barang / Part No (Opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="misal: BEARING, FILTER, JOTUN"
                      value={filterQuery}
                      onChange={(e) => setFilterQuery(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>
            )}

            {pullMode === "LATEST" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    Jumlah Baris Terbaru yang Ditampilkan
                  </label>
                  <select
                    value={latestRowLimit}
                    onChange={(e) => setLatestRowLimit(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
                  >
                    <option value={100}>100 Baris det_spk Terbaru</option>
                    <option value={200}>200 Baris det_spk Terbaru (Disarankan)</option>
                    <option value={350}>350 Baris det_spk Terbaru</option>
                    <option value={500}>500 Baris det_spk Terbaru</option>
                  </select>
                </div>
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3">
                  Cocok untuk langsung mengintip SPK paling baru yang diinput di website teman Anda tanpa harus memilih tanggal terlebih dahulu.
                </p>
              </div>
            )}

            {pullMode === "AFTER_NO" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    Ambil Semua Baris Baru Setelah Nomor Urut (after_no)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={filterAfterNo}
                    onChange={(e) => setFilterAfterNo(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                  Otomatis menarik urut dari lama ke baru (<code className="font-mono">sort=no_asc</code>) hingga 3.000 baris penuh tanpa memotong SPK di batas halaman.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-3">
                {pullMode === "CALENDAR" && (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-bold">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Periode: {activeCalendarRange.label}</span>
                    </span>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={filterReceivedOnly}
                        onChange={(e) => setFilterReceivedOnly(e.target.checked)}
                        className="w-4 h-4 accent-indigo-600"
                      />
                      <span>Hanya yang sudah diterima</span>
                    </label>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {pullMode === "CALENDAR" && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedYear(String(nowDate.getFullYear()));
                      setSelectedMonth(String(nowDate.getMonth() + 1).padStart(2, "0"));
                      setSelectedDay("ALL");
                      setFilterKapal("");
                      setFilterNoSpk("");
                      setFilterQuery("");
                      setFilterReceivedOnly(false);
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 cursor-pointer"
                  >
                    Reset Filter
                  </button>
                )}
                <button
                  type="button"
                  disabled={pullLoading}
                  onClick={() => handlePullPreview()}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-xs transition-colors"
                >
                  <Download className={`w-4 h-4 ${pullLoading ? "animate-bounce" : ""}`} />
                  <span>
                    {pullLoading ? "Memuat Pratinjau det_spk..." : "Lihat Pratinjau det_spk"}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* STEP 2 & 3: Preview Table + View Modal + Expand All + Selective Curation */}
          {pullSummary && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-emerald-600" />
                      <span>
                        Langkah 2 &amp; 3: Lihat Isi &amp; Pilah SPK ({pullSummary.periodLabel})
                      </span>
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Ditemukan {pullSummary.totalRows.toLocaleString("id-ID")} baris ({pullSummary.pagesFetched} halaman, {pullSummary.elapsedMs} ms) |{" "}
                      <strong className="text-emerald-700">{previewCounts.newSpks} Baru TUG 5</strong> |{" "}
                      <strong className="text-sky-700">{previewCounts.readyReceivingSpks} Siap Receiving</strong>
                      {previewCounts.partialReceivingSpks > 0 && (
                        <span className="text-amber-700 font-bold">
                          {" "}({previewCounts.partialReceivingSpks} Parsial)
                        </span>
                      )} |{" "}
                      <strong className="text-slate-600">{previewCounts.dupSpks} Selesai Semua</strong>
                      {pullSummary.hasMore && (
                        <span className="ml-2 text-amber-700 font-bold">
                          (Masih ada data lanjutan — pilih bulan/tanggal lebih sempit bila perlu)
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 bg-slate-200/70 p-1 rounded-xl text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setPreviewFilterTab("ALL")}
                      className={`px-3 py-1 rounded-lg cursor-pointer ${
                        previewFilterTab === "ALL"
                          ? "bg-slate-900 text-white shadow-xs"
                          : "text-slate-700 hover:bg-white/70"
                      }`}
                    >
                      Semua ({annotatedPreviewSpks.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilterTab("RECEIVING")}
                      className={`px-3 py-1 rounded-lg cursor-pointer ${
                        previewFilterTab === "RECEIVING"
                          ? "bg-sky-600 text-white shadow-xs"
                          : "text-slate-700 hover:bg-white/70"
                      }`}
                    >
                      Siap Receiving ({previewCounts.readyReceivingSpks})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilterTab("NEW")}
                      className={`px-3 py-1 rounded-lg cursor-pointer ${
                        previewFilterTab === "NEW"
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "text-slate-700 hover:bg-white/70"
                      }`}
                    >
                      Baru TUG 5 ({previewCounts.newSpks})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilterTab("DUP")}
                      className={`px-3 py-1 rounded-lg cursor-pointer ${
                        previewFilterTab === "DUP"
                          ? "bg-slate-600 text-white shadow-xs"
                          : "text-slate-700 hover:bg-white/70"
                      }`}
                    >
                      Selesai ({previewCounts.dupSpks})
                    </button>
                  </div>
                </div>

                {/* Search + Bulk Actions */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Cari SPK, kapal, vendor, atau nama barang di pratinjau..."
                      value={previewSearch}
                      onChange={(e) => setPreviewSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleToggleExpandAll}
                      className="px-3 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-bold text-indigo-800 cursor-pointer"
                    >
                      {allVisibleExpanded ? "Tutup Semua Isi" : "Buka Semua Isi"}
                    </button>
                    <button
                      type="button"
                      onClick={handleSelectVisibleReceivingSpks}
                      className="px-3 py-1.5 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-[11px] font-bold text-sky-800 cursor-pointer"
                    >
                      Pilih Siap Receiving
                    </button>
                    <button
                      type="button"
                      onClick={handleSelectVisibleNewSpks}
                      className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800 cursor-pointer"
                    >
                      Pilih Baru TUG 5
                    </button>
                    <button
                      type="button"
                      onClick={handleClearPreviewSelection}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      Kosongkan Pilihan
                    </button>
                    <button
                      type="button"
                      onClick={handleUncheckAllServiceItems}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-bold text-amber-900 flex items-center gap-1 cursor-pointer"
                    >
                      <Wrench className="w-3 h-3" />
                      <span>Lepas Baris Jasa</span>
                    </button>
                  </div>
                </div>
              </div>

              {filteredPreviewSpks.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {previewFilterTab === "NEW"
                    ? "Semua SPK pada periode ini sudah terdaftar di TUG 5. Gunakan tab Siap Receiving atau Semua jika ingin memasukkan barang ke Receiving."
                    : previewFilterTab === "RECEIVING"
                    ? "Semua SPK pada periode ini sudah lengkap 100% di Receiving Inbound."
                    : "Tidak ada SPK yang cocok dengan pencarian Anda."}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                  {filteredPreviewSpks.map((spk) => {
                    const isChecked = !spk.is_fully_locked && Boolean(selectedPreviewSpks[spk.spk_number]);
                    const isExpanded = Boolean(expandedSpkSet[spk.spk_number]);
                    const keptItemCount = spk.items.filter(
                      (_, idx) => !excludedItemKeys[`${spk.spk_number}::${idx}`]
                    ).length;
                    const recProg = spk.receiving_progress;

                    return (
                      <div
                        key={spk.spk_number}
                        className={`p-3.5 transition-colors ${
                          spk.is_fully_locked
                            ? "bg-slate-50/70 opacity-75"
                            : isChecked
                            ? "bg-emerald-50/50"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-3 flex-1 min-w-[260px]">
                            <input
                              type="checkbox"
                              disabled={spk.is_fully_locked}
                              checked={isChecked}
                              onChange={(e) =>
                                setSelectedPreviewSpks((prev) => ({
                                  ...prev,
                                  [spk.spk_number]: e.target.checked
                                }))
                              }
                              className="w-4 h-4 mt-0.5 accent-emerald-600 cursor-pointer disabled:cursor-not-allowed"
                            />
                            <div className="space-y-1 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-black font-mono text-slate-900">
                                  {spk.spk_number}
                                </span>
                                <span className="text-xs font-bold text-blue-700">
                                  {spk.vessel_name}
                                </span>
                                <span className="text-[11px] font-mono text-slate-500">
                                  {spk.request_date}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono font-bold">
                                  {keptItemCount}/{spk.item_count} item
                                </span>
                                {spk.total_value > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200/70 text-[10px] font-mono font-bold">
                                    Rp {Math.round(spk.total_value).toLocaleString("id-ID")}
                                  </span>
                                )}
                                {spk.service_item_count > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-mono font-bold">
                                    {spk.service_item_count} baris jasa
                                  </span>
                                )}
                              </div>
                              {(spk.title_spk || spk.vendor_name) && (
                                <div className="text-[11px] text-slate-500">
                                  {spk.title_spk && <span>{spk.title_spk}</span>}
                                  {spk.title_spk && spk.vendor_name && <span> | </span>}
                                  {spk.vendor_name && (
                                    <span className="font-semibold text-slate-600">
                                      Vendor: {spk.vendor_name}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {/* Independent TUG 5 Badge */}
                            {spk.is_duplicate ? (
                              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-mono font-bold">
                                ADA DI TUG 5
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-mono font-bold">
                                BARU TUG 5
                              </span>
                            )}

                            {/* Independent Receiving Inbound Badge */}
                            {recProg.status === "COMPLETE" ? (
                              <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[10px] font-mono font-bold">
                                LENGKAP DI RECEIVING ({recProg.total_received_qty}/{recProg.total_spk_qty})
                              </span>
                            ) : recProg.status === "PARTIAL" ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-mono font-bold">
                                PARSIAL RECEIVING ({recProg.total_received_qty}/{recProg.total_spk_qty}, SISA {recProg.total_remaining_qty})
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-mono font-bold">
                                BELUM DI RECEIVING
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => setViewModalSpkNumber(spk.spk_number)}
                              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View Isi</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSpkSet((prev) => ({
                                  ...prev,
                                  [spk.spk_number]: !prev[spk.spk_number]
                                }))
                              }
                              className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-600 flex items-center gap-1 cursor-pointer"
                            >
                              <span>{isExpanded ? "Tutup" : "Rincian"}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Inline Item Table */}
                        {isExpanded && (
                          <div className="mt-3 ml-7 overflow-x-auto rounded-xl border border-slate-200">
                            <table className="w-full text-left text-[11px]">
                              <thead className="bg-slate-100 text-slate-600 font-mono uppercase">
                                <tr>
                                  <th className="px-2.5 py-1.5 w-8 text-center">Ambil</th>
                                  <th className="px-3 py-1.5">Uraian Barang</th>
                                  <th className="px-3 py-1.5">Part No</th>
                                  <th className="px-3 py-1.5 text-right">Qty SPK</th>
                                  <th className="px-3 py-1.5 text-right">Sudah Masuk</th>
                                  <th className="px-3 py-1.5 text-right">Datang Kali Ini</th>
                                  <th className="px-3 py-1.5">Satuan</th>
                                  <th className="px-3 py-1.5">Tgl Terima / GR</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 bg-white">
                                {spk.items.map((it, idx) => {
                                  const itemKey = `${spk.spk_number}::${idx}`;
                                  const itemIncluded = !excludedItemKeys[itemKey];
                                  const itProg = recProg.item_progress[idx];
                                  const qtyNowVal = getEffectiveReceivingQty(spk, idx);
                                  return (
                                    <tr
                                      key={idx}
                                      className={!itemIncluded ? "bg-slate-50 opacity-50 line-through" : ""}
                                    >
                                      <td className="px-2.5 py-1.5 text-center">
                                        <input
                                          type="checkbox"
                                          disabled={spk.is_fully_locked}
                                          checked={itemIncluded}
                                          onChange={(e) =>
                                            setExcludedItemKeys((prev) => ({
                                              ...prev,
                                              [itemKey]: !e.target.checked
                                            }))
                                          }
                                          className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer"
                                        />
                                      </td>
                                      <td className="px-3 py-1.5 font-medium text-slate-800">
                                        <span>{it.spare_part_name}</span>
                                        {it.is_service_item && (
                                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-mono text-[9px] font-bold">
                                            JASA
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-3 py-1.5 font-mono text-slate-500">
                                        {it.part_number}
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono font-bold">
                                        {it.requested_qty}
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono">
                                        <span
                                          className={
                                            itProg?.is_complete
                                              ? "text-teal-700 font-bold"
                                              : itProg?.qty_already_received > 0
                                              ? "text-amber-700 font-bold"
                                              : "text-slate-400"
                                          }
                                        >
                                          {itProg?.qty_already_received ?? 0}
                                        </span>
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono">
                                        {itProg?.is_complete ? (
                                          <span className="px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 text-[9px] font-bold">
                                            LENGKAP
                                          </span>
                                        ) : (
                                          <input
                                            type="number"
                                            min={0}
                                            max={itProg?.qty_remaining ?? it.requested_qty}
                                            disabled={!itemIncluded}
                                            value={qtyNowVal}
                                            onChange={(e) => {
                                              const maxRem = itProg?.qty_remaining ?? it.requested_qty;
                                              const parsed = Math.max(
                                                0,
                                                Math.min(maxRem, Number(e.target.value) || 0)
                                              );
                                              setReceivingQtyOverrides((prev) => ({
                                                ...prev,
                                                [itemKey]: parsed
                                              }));
                                            }}
                                            className="w-16 px-1.5 py-0.5 text-right rounded border border-sky-300 bg-sky-50/60 font-mono font-bold text-sky-900 focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-40"
                                          />
                                        )}
                                      </td>
                                      <td className="px-3 py-1.5 font-mono text-slate-600">
                                        {it.unit}
                                      </td>
                                      <td className="px-3 py-1.5 font-mono text-[10px] text-slate-500">
                                        {it.received_date || "-"}
                                        {it.receipt ? ` (${it.receipt})` : ""}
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
                  })}
                </div>
              )}

              {/* STEP 4: Sticky Dual-Destination Publish Action Bar */}
              <div className="p-4 bg-slate-900 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-black font-mono text-sky-300">
                    Langkah 4: Pilih Tujuan Data Terpilih (TUG 5 atau Receiving Inbound)
                  </div>
                  <div className="text-[11px] text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span>
                      Siap ke TUG 5: <strong className="text-emerald-300">{previewCounts.selectedSpksCount} SPK</strong> ({previewCounts.selectedItemsCount} item)
                    </span>
                    <span>|</span>
                    <span>
                      Siap ke Receiving Pending: <strong className="text-sky-300">{previewCounts.selectedReceivingSpksCount} SPK</strong> ({previewCounts.selectedReceivingItemsCount} item, {previewCounts.selectedReceivingTotalQty} qty)
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      publishingReceiving ||
                      publishingSelected ||
                      previewCounts.selectedReceivingSpksCount === 0
                    }
                    onClick={() => handleSendSpksToReceiving()}
                    className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 text-xs font-black flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
                  >
                    <Truck className="w-4 h-4" />
                    <span>
                      {publishingReceiving
                        ? "Menyimpan Receiving Pending..."
                        : `Masukkan ke Receiving Pending (${previewCounts.selectedReceivingSpksCount} SPK)`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      publishingSelected ||
                      publishingReceiving ||
                      previewCounts.selectedSpksCount === 0
                    }
                    onClick={handlePublishSelectedPreviewToTug5}
                    className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 text-xs font-black flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
                  >
                    <Database className="w-4 h-4" />
                    <span>
                      {publishingSelected
                        ? "Menyimpan ke TUG 5..."
                        : `Masukkan ke TUG 5 (${previewCounts.selectedSpksCount} SPK)`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: KOTAK MASUK WEBHOOK                                            */}
      {/* ===================================================================== */}
      {activeSubTab === "inbox" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                Kotak Masuk Webhook (Jalur POST Opsional)
              </h2>
              <p className="text-xs text-slate-500">
                Menampung kiriman apabila ada sistem lain yang menembak HTTP POST ke{" "}
                <code className="font-mono bg-slate-100 px-1 rounded">/api/integrations/det-spk</code>.
              </p>
            </div>
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg text-xs font-bold">
              {(
                [
                  { id: "ALL", label: "Semua" },
                  { id: "PENDING", label: "Menunggu Review" },
                  { id: "SYNCED", label: "Sudah Masuk TUG 5" }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setInboxFilter(f.id)}
                  className={`px-3 py-1 rounded-md cursor-pointer ${
                    inboxFilter === f.id
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredInbox.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-2">
              <Inbox className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-700">
                Belum ada kiriman di Kotak Masuk Webhook
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Untuk melihat dan menarik data langsung dari API <code className="font-mono">det_spk.php</code>, gunakan tab utama <strong>Tarik &amp; Pilah det_spk</strong>.
              </p>
            </div>
          ) : (
            filteredInbox.map((batch) => {
              const selMap = selectedSpksByBatch[batch.id] || {};
              const readyCount = batch.spks.filter((spk) => {
                const liveDup = existingTug5SpkSet.has(spk.spk_number.trim().toUpperCase());
                return !liveDup && selMap[spk.spk_number];
              }).length;

              return (
                <div
                  key={batch.id}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                >
                  <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-black font-mono text-slate-900">
                          {batch.source}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                            batch.status === "SYNCED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {batch.status === "SYNCED" ? "Sudah Disinkronkan" : "Menunggu Review"}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {new Date(batch.received_at).toLocaleString("id-ID")} |{" "}
                        {batch.total_raw_rows} baris | Max no #{batch.max_row_no}
                      </div>
                    </div>

                    {batch.status === "PENDING_REVIEW" && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await persistInboxBatch(
                              { ...batch, status: "DISMISSED" },
                              "BATCH_DISMISSED"
                            );
                            showToast("info", "Batch webhook diabaikan.");
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-rose-50 hover:text-rose-700 text-xs font-bold text-slate-600 flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Abaikan</span>
                        </button>
                        <button
                          type="button"
                          disabled={syncingBatchId === batch.id || readyCount === 0}
                          onClick={() => handleSyncInboxBatchToTug5(batch)}
                          className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span>
                            {syncingBatchId === batch.id
                              ? "Menyimpan..."
                              : `Sinkronkan ${readyCount} SPK Terpilih`}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100">
                    {batch.spks.map((spk) => {
                      const liveDup = existingTug5SpkSet.has(
                        spk.spk_number.trim().toUpperCase()
                      );
                      const rowKey = `${batch.id}::${spk.spk_number}`;
                      const isExpanded = expandedInboxSpkKey === rowKey;
                      return (
                        <div key={rowKey} className="p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                disabled={liveDup || batch.status === "SYNCED"}
                                checked={!liveDup && Boolean(selMap[spk.spk_number])}
                                onChange={(e) =>
                                  setSelectedSpksByBatch((prev) => ({
                                    ...prev,
                                    [batch.id]: {
                                      ...(prev[batch.id] || {}),
                                      [spk.spk_number]: e.target.checked
                                    }
                                  }))
                                }
                                className="w-4 h-4 accent-emerald-600"
                              />
                              <span className="text-xs font-black font-mono text-slate-900">
                                {spk.spk_number}
                              </span>
                              <span className="text-xs font-semibold text-blue-700">
                                {spk.vessel_name}
                              </span>
                              <span className="text-[11px] font-mono text-slate-500">
                                {spk.request_date}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono font-bold">
                                {spk.item_count} item
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                                  liveDup
                                    ? "bg-slate-200 text-slate-700"
                                    : "bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                {liveDup ? "SUDAH ADA DI TUG 5" : "SPK BARU"}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedInboxSpkKey(isExpanded ? null : rowKey)
                                }
                                className="p-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-4 h-4" />
                                ) : (
                                  <ChevronDown className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="mt-2 ml-7 text-[11px] text-slate-600 space-y-1">
                              {spk.items.map((it, idx) => (
                                <div key={idx}>
                                  {idx + 1}. {it.spare_part_name} ({it.requested_qty} {it.unit})
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: PENGATURAN & REFERENSI KODE KAPAL                              */}
      {/* ===================================================================== */}
      {activeSubTab === "config" && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <form
            onSubmit={handleSaveConfig}
            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
          >
            <div>
              <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Lock className="w-4 h-4 text-indigo-600" />
                <span>Pengaturan Jembatan &amp; Patokan Nomor Urut</span>
              </h2>
              <p className="text-xs text-slate-500">
                Atur gudang default TUG 5, patokan after_no, dan kunci webhook penerima.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Patokan Nomor Urut Terakhir (last_synced_no)
                </label>
                <input
                  type="number"
                  min={0}
                  value={config.last_synced_no}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      last_synced_no: Math.max(0, Number(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Gudang Default TUG 5
                </label>
                <input
                  type="text"
                  value={config.default_warehouse}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, default_warehouse: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                API Key Webhook Penerima WMS (Header: X-API-KEY)
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type={showKey ? "text" : "password"}
                    value={config.api_key}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, api_key: e.target.value }))
                    }
                    className="w-full pl-3 pr-10 py-2 rounded-lg border border-slate-300 text-xs font-mono bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => copyText("wh-key", config.api_key)}
                  className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === "wh-key" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Salin</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({ ...prev, api_key: generateRandomApiKey() }))
                  }
                  className="px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-800 flex items-center gap-1 cursor-pointer"
                >
                  <Key className="w-3.5 h-3.5" />
                  <span>Acak</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50">
              <div>
                <span className="text-xs font-bold text-slate-800 block">
                  Endpoint Webhook Penerima WMS
                </span>
                <span className="text-[11px] font-mono text-slate-500">{webhookUrl}</span>
              </div>
              <button
                type="button"
                onClick={() => copyText("wh-url", webhookUrl)}
                className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer flex items-center gap-1"
              >
                <Send className="w-3 h-3 text-sky-600" />
                <span>{copiedId === "wh-url" ? "Tersalin" : "Salin URL"}</span>
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                disabled={savingConfig}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{savingConfig ? "Menyimpan..." : "Simpan Pengaturan"}</span>
              </button>
            </div>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                Pemetaan Otomatis Field det_spk.php &amp; Kode Kapal
              </h2>
              <p className="text-xs text-slate-500">
                Prioritas nama kapal membaca <code className="font-mono">kapal_name</code> dari API, dengan cadangan tabel kode 0 sampai 44 di bawah. Tanggal TUG 5 membaca <code className="font-mono">spk.date_spk</code> terlebih dahulu.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-64 overflow-y-auto pr-1 text-[11px]">
              {Object.entries(KAPAL_CODE_MAP).map(([code, name]) => (
                <div
                  key={code}
                  className="px-2 py-1 rounded bg-slate-50 border border-slate-200 flex items-center gap-1.5"
                >
                  <span className="font-mono font-black text-indigo-700 w-5">{code}</span>
                  <span className="truncate text-slate-700">{name}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: RIWAYAT LOG API                                                */}
      {/* ===================================================================== */}
      {activeSubTab === "logs" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200">
            <h2 className="text-sm font-black text-slate-900">
              Riwayat Log Pratinjau &amp; Sinkronisasi TUG 5
            </h2>
            <p className="text-xs text-slate-500">
              Menampilkan 50 catatan aktivitas terbaru yang tersimpan di Supabase.
            </p>
          </div>
          {logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada catatan aktivitas API Bridge.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-mono text-[10px] uppercase border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Waktu</th>
                    <th className="px-4 py-2.5">Aksi / Sumber</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Baris</th>
                    <th className="px-4 py-2.5 text-right">SPK Baru</th>
                    <th className="px-4 py-2.5 text-right">Duplikat</th>
                    <th className="px-4 py-2.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.map((log, idx) => (
                    <tr key={log.id || idx} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleString("id-ID")}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-bold text-slate-800">{log.action}</div>
                        <div className="text-[11px] text-slate-500">{log.source}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                            log.status === "SUCCESS"
                              ? "bg-emerald-100 text-emerald-800"
                              : log.status === "ERROR"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">{log.received_rows}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-700">
                        {log.new_spks}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-500">
                        {log.duplicate_spks}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 max-w-md">{log.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL VIEW DETAIL ISI SPK (ATUR PARSIAL RECEIVING & PILIH TUG 5)      */}
      {/* ===================================================================== */}
      {modalSpk && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setViewModalSpkNumber(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="bg-slate-900 text-white px-5 py-4 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono font-black px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/30">
                    VIEW ISI SPK &amp; ATUR PARSIAL
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${
                      modalSpk.is_duplicate
                        ? "bg-slate-700 text-slate-300"
                        : "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                    }`}
                  >
                    {modalSpk.is_duplicate ? "SUDAH DI TUG 5" : "BARU TUG 5"}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${
                      modalSpk.receiving_progress.status === "COMPLETE"
                        ? "bg-teal-500/20 text-teal-300 border border-teal-400/30"
                        : modalSpk.receiving_progress.status === "PARTIAL"
                        ? "bg-amber-500/20 text-amber-300 border border-amber-400/30"
                        : "bg-sky-500/20 text-sky-300 border border-sky-400/30"
                    }`}
                  >
                    {modalSpk.receiving_progress.status === "COMPLETE"
                      ? `LENGKAP DI RECEIVING (${modalSpk.receiving_progress.total_received_qty}/${modalSpk.receiving_progress.total_spk_qty})`
                      : modalSpk.receiving_progress.status === "PARTIAL"
                      ? `PARSIAL RECEIVING - TAHAP ${modalSpk.receiving_progress.next_batch_number} (SISA ${modalSpk.receiving_progress.total_remaining_qty})`
                      : "BELUM DI RECEIVING (TAHAP 1)"}
                  </span>
                </div>
                <h3 className="text-base font-black font-mono flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-400" />
                  <span>{modalSpk.spk_number}</span>
                </h3>
                {modalSpk.title_spk && (
                  <p className="text-xs text-slate-300">{modalSpk.title_spk}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setViewModalSpkNumber(null)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* SPK Metadata Summary + Optional Surat Jalan Fisik */}
            <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white rounded-xl border border-slate-200 p-2.5">
                  <div className="text-[10px] font-mono uppercase text-slate-400 flex items-center gap-1">
                    <Ship className="w-3 h-3 text-blue-600" />
                    <span>Kapal</span>
                  </div>
                  <div className="font-bold text-slate-900 mt-0.5">{modalSpk.vessel_name}</div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-2.5">
                  <div className="text-[10px] font-mono uppercase text-slate-400 flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-indigo-600" />
                    <span>Tanggal SPK</span>
                  </div>
                  <div className="font-mono font-bold text-slate-900 mt-0.5">
                    {modalSpk.request_date}
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-2.5">
                  <div className="text-[10px] font-mono uppercase text-slate-400 flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-emerald-600" />
                    <span>Vendor / Rekanan</span>
                  </div>
                  <div className="font-bold text-slate-900 mt-0.5 truncate">
                    {modalSpk.vendor_name || "-"}
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-2.5">
                  <div className="text-[10px] font-mono uppercase text-slate-400">
                    Total Estimasi Nilai
                  </div>
                  <div className="font-mono font-black text-sky-700 mt-0.5">
                    Rp {Math.round(modalSpk.total_value || 0).toLocaleString("id-ID")}
                  </div>
                </div>
              </div>

              {modalSpk.receiving_progress.status !== "COMPLETE" && (
                <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="text-[11px] text-sky-900">
                    <strong>Mode Receiving Pending (Tahap {modalSpk.receiving_progress.next_batch_number}):</strong>{" "}
                    Jika barang datang parsial, lepas centang item yang belum tiba atau ubah kolom{" "}
                    <strong>Datang Kali Ini</strong>. Sisanya otomatis tersimpan untuk kedatangan tahap berikutnya.
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="text-[11px] font-bold text-sky-900 whitespace-nowrap">
                      No. Surat Jalan:
                    </label>
                    <input
                      type="text"
                      placeholder={
                        modalSpk.receipt_numbers?.[0] || "Opsional (auto jika kosong)"
                      }
                      value={deliveryNotesBySpk[modalSpk.spk_number] || ""}
                      onChange={(e) =>
                        setDeliveryNotesBySpk((prev) => ({
                          ...prev,
                          [modalSpk.spk_number]: e.target.value
                        }))
                      }
                      className="w-48 px-2.5 py-1 rounded-lg border border-sky-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Modal Item Table */}
            <div className="flex-1 overflow-y-auto p-4">
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-600 font-mono text-[10px] uppercase">
                    <tr>
                      <th className="px-3 py-2 text-center w-10">Ambil</th>
                      <th className="px-3 py-2">No</th>
                      <th className="px-3 py-2">Uraian Barang / Suku Cadang</th>
                      <th className="px-3 py-2">Part No</th>
                      <th className="px-3 py-2 text-right">Qty SPK</th>
                      <th className="px-3 py-2 text-right">Sudah Masuk</th>
                      <th className="px-3 py-2 text-right">Datang Kali Ini</th>
                      <th className="px-3 py-2">Satuan</th>
                      <th className="px-3 py-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {modalSpk.items.map((it, idx) => {
                      const itemKey = `${modalSpk.spk_number}::${idx}`;
                      const included = !excludedItemKeys[itemKey];
                      const itProg = modalSpk.receiving_progress.item_progress[idx];
                      const qtyNowVal = getEffectiveReceivingQty(modalSpk, idx);
                      return (
                        <tr
                          key={idx}
                          className={!included ? "bg-slate-50 opacity-50 line-through" : ""}
                        >
                          <td className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              disabled={modalSpk.is_fully_locked}
                              checked={included}
                              onChange={(e) =>
                                setExcludedItemKeys((prev) => ({
                                  ...prev,
                                  [itemKey]: !e.target.checked
                                }))
                              }
                              className="w-4 h-4 accent-emerald-600 cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-400">
                            {it.row_no || idx + 1}
                          </td>
                          <td className="px-3 py-2 font-semibold text-slate-800">
                            <span>{it.spare_part_name}</span>
                            {it.is_service_item && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-mono text-[9px] font-bold">
                                JASA
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                            {it.part_number}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold">
                            {it.requested_qty}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            <span
                              className={
                                itProg?.is_complete
                                  ? "text-teal-700 font-bold"
                                  : itProg?.qty_already_received > 0
                                  ? "text-amber-700 font-bold"
                                  : "text-slate-400"
                              }
                            >
                              {itProg?.qty_already_received ?? 0}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {itProg?.is_complete ? (
                              <span className="px-2 py-0.5 rounded bg-teal-100 text-teal-800 text-[10px] font-bold">
                                LENGKAP
                              </span>
                            ) : (
                              <input
                                type="number"
                                min={0}
                                max={itProg?.qty_remaining ?? it.requested_qty}
                                disabled={!included}
                                value={qtyNowVal}
                                onChange={(e) => {
                                  const maxRem = itProg?.qty_remaining ?? it.requested_qty;
                                  const parsed = Math.max(
                                    0,
                                    Math.min(maxRem, Number(e.target.value) || 0)
                                  );
                                  setReceivingQtyOverrides((prev) => ({
                                    ...prev,
                                    [itemKey]: parsed
                                  }));
                                }}
                                className="w-20 px-2 py-1 text-right rounded-lg border border-sky-300 bg-sky-50/70 font-mono font-bold text-sky-900 focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-40"
                              />
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600">{it.unit}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">
                            Rp {Math.round(it.subtotal || 0).toLocaleString("id-ID")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600">
                {modalSpk.receipt_numbers && modalSpk.receipt_numbers.length > 0 && (
                  <span>
                    GR / Receipt API:{" "}
                    <strong className="font-mono">{modalSpk.receipt_numbers.join(", ")}</strong>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewModalSpkNumber(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Tutup
                </button>
                {!modalSpk.is_fully_locked && (
                  <button
                    type="button"
                    onClick={() => {
                      const alreadySelected = Boolean(
                        selectedPreviewSpks[modalSpk.spk_number]
                      );
                      setSelectedPreviewSpks((prev) => ({
                        ...prev,
                        [modalSpk.spk_number]: !alreadySelected
                      }));
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border ${
                      selectedPreviewSpks[modalSpk.spk_number]
                        ? "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300"
                        : "bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300"
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {selectedPreviewSpks[modalSpk.spk_number]
                        ? "Batalkan Centang SPK"
                        : "Centang SPK di Daftar"}
                    </span>
                  </button>
                )}
                {modalSpk.receiving_progress.status !== "COMPLETE" && (
                  <button
                    type="button"
                    disabled={publishingReceiving}
                    onClick={() => handleSendSpksToReceiving([modalSpk.spk_number])}
                    className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:bg-slate-400 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Truck className="w-4 h-4" />
                    <span>
                      {publishingReceiving
                        ? "Menyimpan..."
                        : `Masukkan ke Receiving Pending (Tahap ${modalSpk.receiving_progress.next_batch_number})`}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL MANUAL BOOK BRIDGE API + DOWNLOAD PDF LANGSUNG                  */}
      {/* ===================================================================== */}
      {isManualModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsManualModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-sky-300 font-bold">
                  Panduan Resmi Operasional Gudang PT. BAG
                </div>
                <h3 className="text-base font-black flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-sky-400" />
                  <span>Manual Book BRIDGE API (TUG 5 &amp; Receiving Parsial)</span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsManualModalOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs text-slate-700 leading-relaxed">
              <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-950">
                <div className="font-black text-sky-900 mb-1">
                  Ringkasan Fungsi BRIDGE API
                </div>
                <p>
                  BRIDGE API adalah jalan pintas menarik data Detail SPK tanpa ketik manual. Dari
                  satu pratinjau SPK, Anda memiliki 2 tujuan: menerbitkan ke <strong>TUG 5</strong>{" "}
                  atau memasukkan ke <strong>Receiving Inbound berstatus Pending</strong> untuk cek
                  fisik dan unggah foto bukti. Form input manual di menu Receiving tetap tersedia.
                </p>
              </div>

              <div className="space-y-2">
                <h4 className="font-black text-slate-900 text-sm">
                  1. Arti Lencana Status Ganda pada Kartu SPK
                </h4>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong>BARU TUG 5</strong> vs <strong>ADA DI TUG 5</strong>: menandakan apakah
                    SPK sudah diterbitkan ke Permintaan Barang TUG 5. SPK yang sudah ada di TUG 5
                    tetap bisa dimasukkan ke Receiving jika barangnya belum lengkap diterima.
                  </li>
                  <li>
                    <strong>BELUM DI RECEIVING</strong>: belum pernah masuk Receiving, siap untuk
                    kedatangan Tahap 1.
                  </li>
                  <li>
                    <strong>PARSIAL RECEIVING</strong>: sebagian barang sudah masuk Receiving,
                    sistem otomatis menghitung sisa qty untuk Tahap 2 dan seterusnya.
                  </li>
                  <li>
                    <strong>LENGKAP DI RECEIVING</strong>: 100% qty SPK sudah masuk Receiving dan
                    otomatis terkunci anti duplikat.
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <h4 className="font-black text-slate-900 text-sm">
                  2. Panduan Kedatangan Parsial Bertahap (Tahap 1 &amp; Tahap 2)
                </h4>
                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                  <p>
                    <strong>Contoh:</strong> 1 SPK berisi O-Ring 100 PCS, Filter Oli 20 PCS, dan
                    Bearing 10 PCS.
                  </p>
                  <p>
                    <strong>Tahap 1 (Hari Ini):</strong> Vendor datang membawa 60 O-Ring dan 20
                    Filter Oli. Buka <strong>View Isi</strong>, lepas centang Bearing, ubah kolom{" "}
                    <strong>Datang Kali Ini</strong> pada O-Ring dari 100 menjadi 60, lalu klik{" "}
                    <strong>Masukkan ke Receiving Pending (Tahap 1)</strong>. Buka menu Receiving,
                    cek fisik, unggah foto bukti hari ini, lalu Verifikasi.
                  </p>
                  <p>
                    <strong>Tahap 2 (Minggu Depan):</strong> Saat sisa 40 O-Ring dan 10 Bearing
                    tiba, buka SPK yang sama di BRIDGE API. Kartu otomatis bertanda{" "}
                    <strong>PARSIAL RECEIVING (80/130, SISA 50)</strong>. Di <strong>View Isi</strong>,
                    Filter Oli sudah otomatis terkunci <strong>LENGKAP</strong>, sedangkan O-Ring
                    terisi otomatis 40 dan Bearing 10. Klik{" "}
                    <strong>Masukkan ke Receiving Pending (Tahap 2)</strong>, lalu verifikasi &amp;
                    unggah foto bukti Tahap 2 di menu Receiving.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <h4 className="font-black text-slate-900 text-sm">
                  3. Integrasi Otomatis ke Proses Bisnis WMS
                </h4>
                <p>
                  Begitu masuk ke Receiving, item baru otomatis terdaftar di Spare Part Master
                  lengkap dengan barcode unik. Pada Stock on Warehouse, dokumen Tahap 1 dan Tahap 2
                  untuk nomor SPK yang sama otomatis tergabung utuh tanpa duplikat, siap diteruskan
                  ke TUG 5, TUG 6, dan Dispatch TUG 8 ke kapal.
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-slate-500">
                File: {BRIDGE_API_MANUAL_FILENAME}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsManualModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => downloadBridgeApiManualPdf()}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh Manual Book (.PDF)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
