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
  FlaskConical,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Trash2,
  Database,
  ArrowRight,
  Lock
} from "lucide-react";
import { MaterialRequest, User } from "../types.js";
import { supabase, isSupabaseConfigured } from "../supabaseClient.js";
import {
  ApiBridgeConfig,
  ApiBridgeInboxBatch,
  ApiBridgeLogEntry,
  DEFAULT_API_BRIDGE_CONFIG,
  KAPAL_CODE_MAP,
  buildMaterialRequestsFromStagedSpks,
  getMaxTug5SeqNumber,
  normalizeIncomingPayloadToRows,
  stageDetSpkRowsForTug5
} from "../utils/apiBridgeMapper.js";

interface ApiBridgeAdminViewProps {
  currentUser: User;
  materialRequests: MaterialRequest[];
  onRefresh: () => Promise<void> | void;
}

const LOCAL_CONFIG_KEY = "wms_api_bridge_config_v1";
const LOCAL_INBOX_KEY = "wms_api_bridge_inbox_v1";
const LOCAL_LOGS_KEY = "wms_api_bridge_logs_v1";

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

function buildSamplePayload(watermarkNo: number) {
  const next1 = Math.max(44470, watermarkNo + 1);
  const today = new Date().toISOString().split("T")[0];
  return {
    source: "Ship Management System (SMS)",
    rows: [
      {
        no: next1,
        no_spk: "P40201",
        kapal: "7",
        uraian_spk: "FUEL INJECTOR NOZZLE MAIN ENGINE",
        part_no: "W32-FIN-8840",
        jumlah: 4,
        satuan: "pcs",
        harga_satuan: 2450000,
        received: today
      },
      {
        no: next1 + 1,
        no_spk: "P40201",
        kapal: "7",
        uraian_spk: "O-RING VITON KIT INJECTOR",
        part_no: "W32-ORK-220",
        jumlah: 4,
        satuan: "set",
        harga_satuan: 385000,
        received: today
      },
      {
        no: next1 + 2,
        no_spk: "P40205",
        kapal: "16",
        uraian_spk: "BEARING SKF 6310-2Z/C3",
        part_no: "SKF-6310-2ZC3",
        jumlah: 6,
        satuan: "pcs",
        harga_satuan: 315000,
        received: today
      },
      {
        no: next1 + 3,
        no_spk: "P40040",
        kapal: "16",
        uraian_spk: "BEARING 6208-ZZ (CONTOH DUPLIKAT SPK NOVEMBER)",
        part_no: "-",
        jumlah: 5,
        satuan: "pcs",
        harga_satuan: 113000,
        received: today
      }
    ]
  };
}

export default function ApiBridgeAdminView({
  currentUser,
  materialRequests,
  onRefresh
}: ApiBridgeAdminViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<
    "config" | "inbox" | "simulator" | "logs"
  >("config");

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

  // Pull API test state
  const [pullBusy, setPullBusy] = useState<boolean>(false);
  const [pullTestResult, setPullTestResult] = useState<string | null>(null);

  // Inbox selection & sync state
  const [selectedSpksByBatch, setSelectedSpksByBatch] = useState<
    Record<string, Record<string, boolean>>
  >({});
  const [expandedSpkKey, setExpandedSpkKey] = useState<string | null>(null);
  const [syncingBatchId, setSyncingBatchId] = useState<string | null>(null);
  const [inboxFilter, setInboxFilter] = useState<"ALL" | "PENDING" | "SYNCED">("ALL");

  // Simulator state
  const [simJsonText, setSimJsonText] = useState<string>(() =>
    JSON.stringify(buildSamplePayload(44469), null, 2)
  );
  const [simBusy, setSimBusy] = useState<boolean>(false);

  const originUrl =
    typeof window !== "undefined" ? window.location.origin : "https://your-wms.vercel.app";
  const webhookUrl = `${originUrl}/api/integrations/det-spk`;

  // Live case-insensitive set of all existing TUG 5 SPK numbers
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
    }, 6000);
  };

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    });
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
      // ignore local parse errors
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
          // Deduplicate inbox batches by batch.id (latest status record wins!)
          const batchMap = new Map<string, ApiBridgeInboxBatch>();
          for (const row of inboxRes.data) {
            if (!row.details) continue;
            try {
              const parsed = JSON.parse(row.details) as ApiBridgeInboxBatch;
              if (parsed?.id && !batchMap.has(parsed.id)) {
                batchMap.set(parsed.id, parsed);
              }
            } catch {
              // ignore malformed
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
    setInboxBatches(resolvedInbox);
    setLogs(resolvedLogs);

    // Pre-select all non-duplicate SPKs for pending batches
    const initialSelections: Record<string, Record<string, boolean>> = {};
    for (const batch of resolvedInbox) {
      const sel: Record<string, boolean> = {};
      for (const spk of batch.spks || []) {
        const liveDup =
          spk.is_duplicate || existingTug5SpkSet.has(spk.spk_number.trim().toUpperCase());
        sel[spk.spk_number] = !liveDup;
      }
      initialSelections[batch.id] = sel;
    }
    setSelectedSpksByBatch(initialSelections);
    setLoading(false);
  };

  useEffect(() => {
    loadAllBridgeState();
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

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await persistConfig(config, "SAVE_BRIDGE_CONFIG");
      showToast(
        "success",
        "Konfigurasi Jembatan API & API Key berhasil disimpan dan aktif untuk endpoint Vercel."
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Gagal menyimpan konfigurasi API Bridge."
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handlePullExternalApi = async (stageIntoInbox: boolean) => {
    if (!config.pull_endpoint_url.trim()) {
      showToast("error", "Isi URL Pull API eksternal terlebih dahulu.");
      return;
    }
    setPullBusy(true);
    setPullTestResult(null);
    try {
      const urlWithWatermark = config.pull_endpoint_url
        .replace("{last_no}", String(config.last_synced_no))
        .trim();

      const res = await fetch("/api/integrations/pull-proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: urlWithWatermark,
          authType: config.pull_auth_type,
          authHeader: config.pull_auth_header,
          authValue: config.pull_auth_value
        })
      });
      const json = await res.json();

      if (!res.ok || !json.ok) {
        const errMsg = json.error || `HTTP ${json.http_status || res.status}`;
        setPullTestResult(`Gagal terhubung: ${errMsg}`);
        await appendBridgeLog({
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: stageIntoInbox ? "PULL_API_SYNC" : "PULL_API_TEST",
          source: config.target_system_name,
          status: "ERROR",
          http_status: json.http_status || res.status,
          received_rows: 0,
          new_spks: 0,
          duplicate_spks: 0,
          max_no: config.last_synced_no,
          message: errMsg,
          operator: currentUser.name || currentUser.username
        });
        showToast("error", `Uji Pull API gagal: ${errMsg}`);
        return;
      }

      const rows = normalizeIncomingPayloadToRows(json.data);
      setPullTestResult(
        `Terhubung (HTTP ${json.http_status}, ${json.elapsed_ms} ms) — terdeteksi ${rows.length} baris data.`
      );

      if (stageIntoInbox) {
        if (rows.length === 0) {
          showToast("info", "Endpoint merespons sukses, tetapi tidak ada baris det_spk baru.");
          return;
        }
        const batch = stageDetSpkRowsForTug5(
          rows,
          existingTug5SpkSet,
          config.last_synced_no,
          {
            source: config.target_system_name,
            mode: "PULL_API"
          }
        );
        await persistInboxBatch(batch, "PULL_STAGED");
        await appendBridgeLog({
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: "PULL_API_STAGED",
          source: config.target_system_name,
          status: batch.new_spk_count > 0 ? "SUCCESS" : "SKIPPED",
          http_status: json.http_status,
          received_rows: batch.total_raw_rows,
          new_spks: batch.new_spk_count,
          duplicate_spks: batch.duplicate_spk_count,
          max_no: batch.max_row_no,
          message: `Pull API menarik ${batch.total_raw_rows} baris (${batch.new_spk_count} SPK baru, ${batch.duplicate_spk_count} duplikat, ${batch.skipped_by_watermark_rows} baris lama dilewati).`,
          operator: currentUser.name || currentUser.username
        });

        const sel: Record<string, boolean> = {};
        batch.spks.forEach((s) => {
          sel[s.spk_number] = !s.is_duplicate;
        });
        setSelectedSpksByBatch((prev) => ({ ...prev, [batch.id]: sel }));
        setActiveSubTab("inbox");
        showToast(
          "success",
          `Berhasil menarik ${batch.new_spk_count} SPK baru ke Kotak Masuk (${batch.duplicate_spk_count} duplikat otomatis disaring).`
        );
      } else {
        showToast("success", `Koneksi berhasil (${json.elapsed_ms} ms).`);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Server proxy Pull API belum aktif di lokal (akan aktif penuh setelah deploy Vercel).";
      setPullTestResult(`Error: ${msg}`);
      showToast("error", msg);
    } finally {
      setPullBusy(false);
    }
  };

  const handleRunSimulator = async (hitLiveWebhook: boolean) => {
    setSimBusy(true);
    try {
      const parsed = JSON.parse(simJsonText);
      const rawRows = normalizeIncomingPayloadToRows(parsed);
      if (rawRows.length === 0) {
        showToast("error", "Payload JSON harus berisi array baris det_spk atau objek { rows: [...] }.");
        return;
      }

      if (hitLiveWebhook) {
        const res = await fetch("/api/integrations/det-spk", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-API-KEY": config.api_key
          },
          body: JSON.stringify(parsed)
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        await loadAllBridgeState();
        if (json.synced_to_tug5_now > 0) {
          await onRefresh();
        }
        setActiveSubTab("inbox");
        showToast(
          "success",
          `Webhook live merespons HTTP 201: ${json.new_spks} SPK baru diterima, ${json.duplicate_spks_skipped} duplikat dilewati.`
        );
      } else {
        const batch = stageDetSpkRowsForTug5(
          rawRows,
          existingTug5SpkSet,
          config.last_synced_no,
          {
            source:
              typeof parsed === "object" && parsed && "source" in parsed
                ? String(parsed.source)
                : "Simulator Super Admin",
            mode: "SIMULATOR"
          }
        );
        await persistInboxBatch(batch, "SIMULATOR_STAGED");
        await appendBridgeLog({
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: "SIMULATOR_TEST",
          source: batch.source,
          status: batch.new_spk_count > 0 ? "SUCCESS" : "SKIPPED",
          http_status: 201,
          received_rows: batch.total_raw_rows,
          new_spks: batch.new_spk_count,
          duplicate_spks: batch.duplicate_spk_count,
          max_no: batch.max_row_no,
          message: `Uji simulasi: ${batch.new_spk_count} SPK baru siap review, ${batch.duplicate_spk_count} SPK duplikat disaring.`,
          operator: currentUser.name || currentUser.username
        });

        const sel: Record<string, boolean> = {};
        batch.spks.forEach((s) => {
          sel[s.spk_number] = !s.is_duplicate;
        });
        setSelectedSpksByBatch((prev) => ({ ...prev, [batch.id]: sel }));
        setActiveSubTab("inbox");
        showToast(
          "success",
          `Simulasi masuk Kotak Masuk: ${batch.new_spk_count} SPK baru, ${batch.duplicate_spk_count} SPK duplikat otomatis ditandai.`
        );
      }
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Format JSON tidak valid atau endpoint gagal dihubungi."
      );
    } finally {
      setSimBusy(false);
    }
  };

  const handleSyncBatchToTug5 = async (batch: ApiBridgeInboxBatch) => {
    const selectionMap = selectedSpksByBatch[batch.id] || {};
    const chosenSpks = batch.spks.filter((spk) => {
      const liveDup = existingTug5SpkSet.has(spk.spk_number.trim().toUpperCase());
      return !liveDup && selectionMap[spk.spk_number];
    });

    if (chosenSpks.length === 0) {
      showToast("info", "Tidak ada SPK baru yang dipilih untuk disinkronkan ke TUG 5.");
      return;
    }

    setSyncingBatchId(batch.id);
    try {
      const maxSeq = getMaxTug5SeqNumber(materialRequests);
      const newMRs = buildMaterialRequestsFromStagedSpks(
        chosenSpks,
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

        const batchSize = 25;
        for (let i = 0; i < sanitizedRows.length; i += batchSize) {
          const chunk = sanitizedRows.slice(i, i + batchSize);
          const { error } = await supabase
            .from("material_requests")
            .upsert(chunk, { onConflict: "id" });
          if (error) throw new Error(`Gagal simpan ke Supabase: ${error.message}`);
        }
      }

      const nowIso = new Date().toISOString();
      const updatedBatch: ApiBridgeInboxBatch = {
        ...batch,
        status: "SYNCED",
        synced_spk_count: chosenSpks.length,
        synced_at: nowIso,
        synced_by: currentUser.name || currentUser.username
      };

      await persistInboxBatch(updatedBatch, "BATCH_SYNCED_TO_TUG5");

      if (batch.max_row_no > config.last_synced_no) {
        await persistConfig(
          { ...config, last_synced_no: batch.max_row_no },
          "UPDATE_WATERMARK"
        );
      }

      await appendBridgeLog({
        id: `log-${Date.now()}`,
        timestamp: nowIso,
        action: "SYNC_INBOX_TO_TUG5",
        source: batch.source,
        status: "SUCCESS",
        http_status: 200,
        received_rows: chosenSpks.reduce((acc, s) => acc + s.item_count, 0),
        new_spks: chosenSpks.length,
        duplicate_spks: batch.spks.length - chosenSpks.length,
        max_no: Math.max(config.last_synced_no, batch.max_row_no),
        message: `Super Admin menyinkronkan ${chosenSpks.length} SPK baru ke tabel TUG 5 (${newMRs[0]?.tug5_number} s.d. ${newMRs[newMRs.length - 1]?.tug5_number}).`,
        operator: currentUser.name || currentUser.username
      });

      await onRefresh();
      showToast(
        "success",
        `${chosenSpks.length} SPK baru berhasil masuk ke menu Permintaan Barang (TUG 5) dan patokan nomor urut diperbarui ke #${Math.max(config.last_synced_no, batch.max_row_no)}.`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Gagal menyinkronkan data ke TUG 5."
      );
    } finally {
      setSyncingBatchId(null);
    }
  };

  const handleDismissBatch = async (batch: ApiBridgeInboxBatch) => {
    const updated: ApiBridgeInboxBatch = { ...batch, status: "DISMISSED" };
    await persistInboxBatch(updated, "BATCH_DISMISSED");
    showToast("info", `Batch ${batch.id} ditandai selesai/diabaikan.`);
  };

  const pendingInboxCount = inboxBatches.filter((b) => b.status === "PENDING_REVIEW").length;

  const filteredInbox = inboxBatches.filter((b) => {
    if (inboxFilter === "PENDING") return b.status === "PENDING_REVIEW";
    if (inboxFilter === "SYNCED") return b.status === "SYNCED";
    return b.status !== "DISMISSED";
  });

  const sampleCurlSnippet = `curl -X POST "${webhookUrl}" \\
  -H "Content-Type: application/json" \\
  -H "X-API-KEY: ${config.api_key}" \\
  -d '${JSON.stringify(
    {
      source: config.target_system_name,
      rows: [
        {
          no: config.last_synced_no + 1,
          no_spk: "P40201",
          kapal: "7",
          uraian_spk: "FUEL INJECTOR NOZZLE MAIN ENGINE",
          part_no: "W32-FIN-8840",
          jumlah: 4,
          satuan: "pcs",
          harga_satuan: 2450000,
          received: new Date().toISOString().split("T")[0]
        }
      ]
    },
    null,
    2
  )}'`;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-6 space-y-5">
      {/* Executive Header */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 shadow-lg border border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-black uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                <ShieldCheck className="w-3 h-3" />
                Khusus Super Admin
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                  config.is_enabled
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                    : "bg-rose-500/20 text-rose-300 border border-rose-400/30"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    config.is_enabled ? "bg-emerald-400 animate-pulse" : "bg-rose-400"
                  }`}
                />
                {config.is_enabled ? "Endpoint Aktif" : "Endpoint Nonaktif"}
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2.5">
              <Link2 className="w-5 h-5 text-sky-400" />
              <span>Jembatan API Eksternal ke TUG 5 (Permintaan Barang)</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Terima tembakan data otomatis berformat tabel{" "}
              <code className="px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-xs">
                det_spk
              </code>{" "}
              dari website lain, saring data lama &amp; SPK duplikat secara otomatis, lalu
              sinkronkan SPK baru langsung ke TUG 5.
            </p>
          </div>

          <button
            type="button"
            onClick={loadAllBridgeState}
            disabled={loading}
            className="self-start lg:self-center inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono font-bold text-slate-100 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${loading ? "animate-spin" : ""}`} />
            <span>Segarkan Status</span>
          </button>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5">
            <div className="text-[10px] font-mono uppercase text-slate-400">
              Patokan Nomor Terakhir (no)
            </div>
            <div className="text-lg font-black font-mono text-amber-300 mt-0.5">
              #{config.last_synced_no.toLocaleString("id-ID")}
            </div>
            <div className="text-[11px] text-slate-400">
              Baris lama ≤ batas ini otomatis dilewati
            </div>
          </div>

          <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5">
            <div className="text-[10px] font-mono uppercase text-slate-400">
              SPK Unik di TUG 5 Saat Ini
            </div>
            <div className="text-lg font-black font-mono text-sky-300 mt-0.5">
              {existingTug5SpkSet.size.toLocaleString("id-ID")} SPK
            </div>
            <div className="text-[11px] text-slate-400">
              Basis filter anti duplikasi aktif
            </div>
          </div>

          <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5">
            <div className="text-[10px] font-mono uppercase text-slate-400">
              Menunggu Review Masuk
            </div>
            <div className="text-lg font-black font-mono text-emerald-300 mt-0.5">
              {pendingInboxCount} Batch
            </div>
            <div className="text-[11px] text-slate-400">
              Mode:{" "}
              {config.auto_sync_to_tug5 ? "Auto-Sync Langsung" : "Review Kotak Masuk"}
            </div>
          </div>

          <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5">
            <div className="text-[10px] font-mono uppercase text-slate-400">
              Total Log Tembakan API
            </div>
            <div className="text-lg font-black font-mono text-indigo-300 mt-0.5">
              {logs.length} Aktivitas
            </div>
            <div className="text-[11px] text-slate-400">
              Tercatat otomatis di audit Supabase
            </div>
          </div>
        </div>
      </div>

      {/* Status Toast Banner */}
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

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-1.5 rounded-xl border border-slate-200 shadow-xs">
        {(
          [
            { id: "config", label: "Konfigurasi & Endpoint", icon: Settings },
            {
              id: "inbox",
              label: `Kotak Masuk TUG 5${pendingInboxCount > 0 ? ` (${pendingInboxCount})` : ""}`,
              icon: Inbox
            },
            { id: "simulator", label: "Simulator & Format det_spk", icon: FlaskConical },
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
      {/* TAB 1: KONFIGURASI, WEBHOOK ENDPOINT & PULL API                       */}
      {/* ===================================================================== */}
      {activeSubTab === "config" && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* Left: Bridge Config Form */}
          <form
            onSubmit={handleSaveConfig}
            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-indigo-600" />
                  <span>Pengaturan Jembatan &amp; Keamanan</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Kontrol aktif/nonaktif endpoint, kunci API rahasia, dan batas nomor urut.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">
                    Aktifkan Jembatan API
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Terima tembakan HTTP POST
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={config.is_enabled}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, is_enabled: e.target.checked }))
                  }
                  className="w-4 h-4 accent-indigo-600"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">
                    Auto-Sync ke TUG 5
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {config.auto_sync_to_tug5
                      ? "Langsung simpan SPK baru"
                      : "Tampung di Kotak Masuk dulu"}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={config.auto_sync_to_tug5}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, auto_sync_to_tug5: e.target.checked }))
                  }
                  className="w-4 h-4 accent-emerald-600"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                API Key Rahasia (Header: X-API-KEY)
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type={showKey ? "text" : "password"}
                    value={config.api_key}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, api_key: e.target.value }))
                    }
                    className="w-full pl-3 pr-10 py-2 rounded-lg border border-slate-300 text-xs font-mono bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    title="Lihat / Sembunyikan API Key"
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => copyText("api-key", config.api_key)}
                  className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === "api-key" ? (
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Nama Website Sumber
                </label>
                <input
                  type="text"
                  value={config.target_system_name}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, target_system_name: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Patokan Nomor Baris Terakhir (last_synced_no)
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
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Gudang Default Dokumen TUG 5 Masuk
              </label>
              <input
                type="text"
                value={config.default_warehouse}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, default_warehouse: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                Terakhir diperbarui: {new Date(config.updated_at).toLocaleString("id-ID")}
              </span>
              <button
                type="submit"
                disabled={savingConfig}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{savingConfig ? "Menyimpan..." : "Simpan Konfigurasi"}</span>
              </button>
            </div>
          </form>

          {/* Right: Webhook Instructions & Pull API */}
          <div className="space-y-5">
            {/* Inbound Webhook Info */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5">
              <div>
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Send className="w-4 h-4 text-sky-600" />
                  <span>Endpoint Penerima (Diberikan ke Website Sebelah)</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Website sebelah cukup menembak HTTP POST JSON ke URL ini, atau cek nomor
                  terakhir lewat HTTP GET.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2 bg-slate-900 text-slate-100 rounded-xl px-3 py-2.5 text-xs font-mono">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-black text-[10px]">
                    POST / GET
                  </span>
                  <span className="truncate flex-1">{webhookUrl}</span>
                  <button
                    type="button"
                    onClick={() => copyText("webhook-url", webhookUrl)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    {copiedId === "webhook-url" ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>Salin</span>
                  </button>
                </div>

                <div className="relative">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] font-bold text-slate-600">
                      Contoh Perintah Tembak (cURL) untuk Programmer Website Sebelah:
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText("curl-cmd", sampleCurlSnippet)}
                      className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedId === "curl-cmd" ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>Salin Contoh cURL</span>
                    </button>
                  </div>
                  <pre className="bg-slate-950 text-sky-200 rounded-xl p-3 text-[11px] font-mono overflow-x-auto max-h-48">
                    {sampleCurlSnippet}
                  </pre>
                </div>
              </div>
            </div>

            {/* Optional Pull API Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div>
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Download className="w-4 h-4 text-emerald-600" />
                  <span>Mode Tarik Data (Opsional Jika Website Sebelah Sediakan GET API)</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Diteruskan lewat proxy serverless Vercel agar aman dari blokir CORS. Anda
                  bisa sisipkan{" "}
                  <code className="px-1 bg-slate-100 rounded font-mono">{"{last_no}"}</code>{" "}
                  di URL.
                </p>
              </div>

              <input
                type="url"
                placeholder="https://api-website-sebelah.com/det-spk?after_no={last_no}"
                value={config.pull_endpoint_url}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, pull_endpoint_url: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={config.pull_auth_type}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      pull_auth_type: e.target.value as ApiBridgeConfig["pull_auth_type"]
                    }))
                  }
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                >
                  <option value="NONE">Tanpa Auth</option>
                  <option value="API_KEY">Header API Key</option>
                  <option value="BEARER">Bearer Token</option>
                  <option value="BASIC">Basic Auth</option>
                </select>
                <input
                  type="text"
                  placeholder="Nama Header (X-API-KEY)"
                  value={config.pull_auth_header}
                  disabled={config.pull_auth_type !== "API_KEY"}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, pull_auth_header: e.target.value }))
                  }
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-mono disabled:bg-slate-100"
                />
                <input
                  type="password"
                  placeholder="Nilai Token / Key"
                  value={config.pull_auth_value}
                  disabled={config.pull_auth_type === "NONE"}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, pull_auth_value: e.target.value }))
                  }
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-mono disabled:bg-slate-100"
                />
              </div>

              {pullTestResult && (
                <div className="text-xs font-mono px-3 py-2 rounded-lg bg-slate-100 text-slate-700 border border-slate-200">
                  {pullTestResult}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={pullBusy}
                  onClick={() => handlePullExternalApi(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  {pullBusy ? "Menghubungi..." : "Uji Koneksi"}
                </button>
                <button
                  type="button"
                  disabled={pullBusy}
                  onClick={() => handlePullExternalApi(true)}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tarik Data ke Kotak Masuk</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: KOTAK MASUK SINKRONISASI TUG 5 (STAGING INBOX)                 */}
      {/* ===================================================================== */}
      {activeSubTab === "inbox" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                Kotak Masuk Sinkronisasi TUG 5
              </h2>
              <p className="text-xs text-slate-500">
                SPK yang sudah ada di TUG 5 otomatis ditandai duplikat dan tidak akan
                menggandakan data lama.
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
                Belum ada data di Kotak Masuk
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Data yang ditembak website sebelah ke endpoint{" "}
                <code className="font-mono bg-slate-100 px-1 rounded">
                  /api/integrations/det-spk
                </code>{" "}
                akan muncul di sini. Anda juga bisa mencoba langsung lewat tab{" "}
                <strong>Simulator &amp; Format det_spk</strong>.
              </p>
              <button
                type="button"
                onClick={() => setActiveSubTab("simulator")}
                className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                <span>Buka Simulator Uji Tembak</span>
              </button>
            </div>
          ) : (
            filteredInbox.map((batch) => {
              const selMap = selectedSpksByBatch[batch.id] || {};
              const readyCount = batch.spks.filter((spk) => {
                const liveDup = existingTug5SpkSet.has(
                  spk.spk_number.trim().toUpperCase()
                );
                return !liveDup && selMap[spk.spk_number];
              }).length;

              return (
                <div
                  key={batch.id}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                >
                  <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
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
                          {batch.status === "SYNCED"
                            ? "Sudah Disinkronkan"
                            : "Menunggu Review"}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-mono font-bold">
                          {batch.mode}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Diterima {new Date(batch.received_at).toLocaleString("id-ID")} |{" "}
                        {batch.total_raw_rows} baris masuk |{" "}
                        {batch.skipped_by_watermark_rows} baris lama dilewati | Max no #
                        {batch.max_row_no}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {batch.status === "PENDING_REVIEW" && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDismissBatch(batch)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-rose-50 hover:text-rose-700 text-xs font-bold text-slate-600 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Abaikan</span>
                          </button>
                          <button
                            type="button"
                            disabled={syncingBatchId === batch.id || readyCount === 0}
                            onClick={() => handleSyncBatchToTug5(batch)}
                            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Database className="w-3.5 h-3.5" />
                            <span>
                              {syncingBatchId === batch.id
                                ? "Menyinkronkan..."
                                : `Sinkronkan ${readyCount} SPK Baru ke TUG 5`}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {batch.spks.map((spk) => {
                      const liveDup = existingTug5SpkSet.has(
                        spk.spk_number.trim().toUpperCase()
                      );
                      const rowKey = `${batch.id}::${spk.spk_number}`;
                      const isExpanded = expandedSpkKey === rowKey;

                      return (
                        <div key={rowKey} className="p-3.5 hover:bg-slate-50/70">
                          <div className="flex flex-wrap items-center justify-between gap-3">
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
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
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
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              {liveDup ? (
                                <span className="px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-mono font-bold">
                                  SUDAH ADA DI TUG 5 (DILEWATI)
                                </span>
                              ) : (
                                <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-mono font-bold">
                                  SPK BARU SIAP SINKRON
                                </span>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSpkKey(isExpanded ? null : rowKey)
                                }
                                className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"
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
                            <div className="mt-3 ml-7 overflow-x-auto rounded-lg border border-slate-200">
                              <table className="w-full text-left text-[11px]">
                                <thead className="bg-slate-100 text-slate-600 font-mono uppercase">
                                  <tr>
                                    <th className="px-3 py-1.5">Uraian Barang</th>
                                    <th className="px-3 py-1.5">Part No</th>
                                    <th className="px-3 py-1.5 text-right">Qty</th>
                                    <th className="px-3 py-1.5">Satuan</th>
                                    <th className="px-3 py-1.5 text-right">Harga Satuan</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 bg-white">
                                  {spk.items.map((it, idx) => (
                                    <tr key={idx}>
                                      <td className="px-3 py-1.5 font-medium text-slate-800">
                                        {it.spare_part_name}
                                      </td>
                                      <td className="px-3 py-1.5 font-mono text-slate-500">
                                        {it.part_number}
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono font-bold">
                                        {it.requested_qty}
                                      </td>
                                      <td className="px-3 py-1.5 font-mono text-slate-600">
                                        {it.unit}
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono text-slate-600">
                                        Rp {(it.unit_price || 0).toLocaleString("id-ID")}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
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
      {/* TAB 3: SIMULATOR UJI TEMBAK & PANDUAN KOLOM DET_SPK                   */}
      {/* ===================================================================== */}
      {activeSubTab === "simulator" && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-slate-900">
                  Simulator Tembak Data det_spk
                </h2>
                <p className="text-xs text-slate-500">
                  Uji filter anti-duplikasi dan pemetaan kapal langsung dengan payload
                  contoh (termasuk contoh SPK duplikat P40040).
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setSimJsonText(
                    JSON.stringify(buildSamplePayload(config.last_synced_no), null, 2)
                  )
                }
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer shrink-0"
              >
                Reset Contoh
              </button>
            </div>

            <textarea
              rows={16}
              value={simJsonText}
              onChange={(e) => setSimJsonText(e.target.value)}
              className="w-full p-3 rounded-xl bg-slate-950 text-emerald-300 font-mono text-[11.5px] border border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={simBusy}
                onClick={() => handleRunSimulator(false)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Inbox className="w-3.5 h-3.5" />
                <span>{simBusy ? "Memproses..." : "Uji Masuk ke Kotak Masuk"}</span>
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={() => handleRunSimulator(true)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-sky-300 border border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Uji Tembak Webhook Live Vercel</span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {/* Field Mapping Spec */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h2 className="text-sm font-black text-slate-900">
                Standar Kolom API (Sama Persis dengan det_spk)
              </h2>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-600 font-mono text-[10px] uppercase">
                    <tr>
                      <th className="px-3 py-2">Kolom det_spk</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Masuk ke TUG 5</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11.5px]">
                    {[
                      ["no", "Wajib", "Patokan urut terakhir (hindari kirim ulang lama)"],
                      ["no_spk", "Wajib", "work_order_ref + kunci anti duplikasi"],
                      ["kapal / nama_kapal", "Wajib", "vessel_name (otomatis peta kode 0-44)"],
                      ["uraian_spk", "Wajib", "items[].spare_part_name"],
                      ["part_no", "Opsional", "items[].part_number (kosong jadi '-')"],
                      ["jumlah", "Wajib", "items[].requested_qty"],
                      ["satuan", "Wajib", "items[].unit (pcs, set, ltr, lot)"],
                      ["harga_satuan", "Opsional", "items[].unit_price"],
                      ["received / sts_date", "Opsional", "request_date (YYYY-MM-DD)"]
                    ].map(([col, req, dest]) => (
                      <tr key={col}>
                        <td className="px-3 py-1.5 font-mono font-bold text-slate-900">
                          {col}
                        </td>
                        <td className="px-3 py-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              req === "Wajib"
                                ? "bg-rose-100 text-rose-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {req}
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-slate-600 flex items-center gap-1">
                          <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{dest}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Compact Vessel Code Reference */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-2.5">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
                Referensi Pemetaan Otomatis Kode Kapal (clean_daftarkapal)
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-1 text-[11px]">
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
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: RIWAYAT LOG SINKRONISASI                                       */}
      {/* ===================================================================== */}
      {activeSubTab === "logs" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                Riwayat Log Tembakan &amp; Sinkronisasi API
              </h2>
              <p className="text-xs text-slate-500">
                Menampilkan 50 aktivitas terakhir yang tercatat di Supabase.
              </p>
            </div>
          </div>

          {logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada aktivitas log API Bridge.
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
    </div>
  );
}
