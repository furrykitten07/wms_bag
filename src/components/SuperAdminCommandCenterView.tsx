/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Download,
  Eye,
  FileText,
  Layers,
  Link2,
  LogIn,
  LogOut,
  Monitor,
  Package,
  PieChart as PieChartIcon,
  Radar,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Ship,
  Smartphone,
  TrendingUp,
  Truck,
  Users,
  Warehouse,
  Wrench,
  X,
  Gauge,
  Power,
  Trash2,
  Calendar
} from "lucide-react";
import {
  InboundReceiving,
  MaintenanceConfig,
  MaintenanceLog,
  MaterialRequest,
  MaterialReturn,
  OutboundDispatch,
  SparePart,
  User,
  UserRole,
  Vessel
} from "../types.js";
import { api } from "../api.js";
import { isSupabaseConfigured } from "../supabaseClient.js";
import { downloadCommandCenterReportPdf } from "../utils/commandCenterReportPdf.js";

const TAB_LABELS: Record<string, string> = {
  dashboard: "HQ Dashboard",
  "master-parts": "Spare Part Master",
  "sparepart-catalog": "Catalog Sparepart",
  "stock-on-warehouse": "Stock on Warehouse",
  receiving: "Receiving Inbound",
  dispatch: "Dispatch TUG 8",
  "material-requests": "Permintaan TUG 5",
  "material-requests-tug6": "Critical TUG 6",
  "material-returns": "Retur TUG 10",
  "spk-orders": "SPK",
  reports: "Laporan Keluar Masuk",
  "vessels-management": "Database Kapal",
  "users-management": "Database User & Role",
  "signature-management": "Tanda Tangan Digital",
  "api-bridge": "BRIDGE API",
  "command-center": "Command Center",
  "delivery-3d": "Simulasi 3D",
  "critical-spareparts": "Critical Spare Parts",
  "login-logs": "Login & Logs Audit",
  maintenance: "Mode Maintenance"
};

function formatTabLabel(tab?: string): string {
  if (!tab) return "-";
  return TAB_LABELS[tab] || tab;
}

interface SuperAdminCommandCenterViewProps {
  currentUser: User;
  users: User[];
  parts: SparePart[];
  vessels: Vessel[];
  receivingList: InboundReceiving[];
  dispatchList: OutboundDispatch[];
  materialRequests: MaterialRequest[];
  materialRequestsTUG6: MaterialRequest[];
  materialReturns: MaterialReturn[];
  maintenanceConfig: MaintenanceConfig;
  onUpdateMaintenance?: (cfg: Partial<MaintenanceConfig>) => Promise<any> | void;
  onNavigateTab: (tab: string) => void;
  onRefresh: () => Promise<void> | void;
}

type LogCategory = "AUTH" | "BRIDGE" | "MAINTENANCE" | "OPERATIONAL";

interface PieSlice {
  id: string;
  label: string;
  value: number;
  color: string;
}

function formatWibDateTime(input?: string | number | Date): string {
  if (!input) return "-";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return String(input);
  return d.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
}

function toWibDateKey(input?: string | number | Date): string {
  if (!input) return "";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")?.value || "";
  const m = parts.find((p) => p.type === "month")?.value || "";
  const day = parts.find((p) => p.type === "day")?.value || "";
  return y && m && day ? `${y}-${m}-${day}` : "";
}

function parseLogDetails(raw?: string): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed;
    return { message: String(raw) };
  } catch {
    return { message: String(raw) };
  }
}

function classifyLog(log: MaintenanceLog): LogCategory {
  const act = String(log.action || "").toUpperCase();
  const mod = String(log.module || "").toUpperCase();
  if (
    act === "LOGIN" ||
    act === "LOGOUT" ||
    act === "LOGOUT_TIMEOUT" ||
    mod === "AUTH"
  ) {
    return "AUTH";
  }
  if (mod.startsWith("API_BRIDGE") || act.includes("BRIDGE") || act.includes("TUG5") || act.includes("PREVIEW_")) {
    return "BRIDGE";
  }
  if (mod === "MAINTENANCE" || act.includes("MAINTENANCE")) {
    return "MAINTENANCE";
  }
  return "OPERATIONAL";
}

function createSmoothSplinePath(
  points: Array<{ x: number; y: number }>,
  closeBottom = false,
  bottomY = 210
): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    return closeBottom
      ? `M ${points[0].x},${points[0].y} L ${points[0].x},${bottomY} Z`
      : `M ${points[0].x},${points[0].y}`;
  }

  let d = `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(i - 1, 0)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(i + 2, points.length - 1)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.min(bottomY, Math.max(12, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.min(bottomY, Math.max(12, p2.y - (p3.y - p1.y) / 6));

    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }

  if (closeBottom) {
    const last = points[points.length - 1];
    const first = points[0];
    d += ` L ${last.x.toFixed(1)},${bottomY} L ${first.x.toFixed(1)},${bottomY} Z`;
  }
  return d;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad)
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const safeEnd = endAngle - startAngle >= 359.99 ? startAngle + 359.95 : endAngle;
  const startOuter = polarToCartesian(cx, cy, outerR, safeEnd);
  const endOuter = polarToCartesian(cx, cy, outerR, startAngle);
  const startInner = polarToCartesian(cx, cy, innerR, safeEnd);
  const endInner = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = safeEnd - startAngle <= 180 ? "0" : "1";

  return [
    "M",
    startOuter.x.toFixed(2),
    startOuter.y.toFixed(2),
    "A",
    outerR,
    outerR,
    0,
    largeArc,
    0,
    endOuter.x.toFixed(2),
    endOuter.y.toFixed(2),
    "L",
    endInner.x.toFixed(2),
    endInner.y.toFixed(2),
    "A",
    innerR,
    innerR,
    0,
    largeArc,
    1,
    startInner.x.toFixed(2),
    startInner.y.toFixed(2),
    "Z"
  ].join(" ");
}

function InteractivePieCard({
  title,
  subtitle,
  slices,
  centerLabel,
  headerRight
}: {
  title: string;
  subtitle: string;
  slices: PieSlice[];
  centerLabel: string;
  headerRight?: React.ReactNode;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const activeSlices = slices.filter((s) => s.value > 0);
  const total = activeSlices.reduce((acc, s) => acc + s.value, 0);

  let currentAngle = 0;
  const arcs = activeSlices.map((slice) => {
    const sweep = total > 0 ? (slice.value / total) * 360 : 0;
    const startAngle = currentAngle;
    const endAngle = currentAngle + sweep;
    currentAngle = endAngle;
    return {
      ...slice,
      startAngle,
      endAngle,
      percent: total > 0 ? Math.round((slice.value / total) * 1000) / 10 : 0
    };
  });

  const hoveredSlice = arcs.find((a) => a.id === hoveredId) || null;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 flex flex-col justify-between gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <PieChartIcon className="w-4 h-4 text-indigo-600" />
            <span>{title}</span>
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        {headerRight}
      </div>

      {total === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">
          Belum ada data untuk ditampilkan pada grafik pie ini.
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-5">
          {/* Donut SVG */}
          <div className="relative w-44 h-44 shrink-0">
            <svg viewBox="0 0 180 180" className="w-full h-full">
              {arcs.map((arc) => {
                const isHover = hoveredId === arc.id;
                const path = describeDonutArc(
                  90,
                  90,
                  isHover ? 82 : 76,
                  47,
                  arc.startAngle,
                  arc.endAngle
                );
                return (
                  <path
                    key={arc.id}
                    d={path}
                    fill={arc.color}
                    stroke="#ffffff"
                    strokeWidth={2}
                    className="transition-all duration-150 cursor-pointer"
                    opacity={hoveredId && !isHover ? 0.55 : 1}
                    onMouseEnter={() => setHoveredId(arc.id)}
                    onMouseLeave={() => setHoveredId(null)}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-6">
              <span className="text-xl font-black font-mono text-slate-900 leading-none">
                {hoveredSlice
                  ? hoveredSlice.value.toLocaleString("id-ID")
                  : total.toLocaleString("id-ID")}
              </span>
              <span className="text-[10px] font-bold text-slate-500 mt-1 leading-tight">
                {hoveredSlice ? `${hoveredSlice.percent}%` : centerLabel}
              </span>
            </div>
          </div>

          {/* Legend */}
          <div className="flex-1 w-full space-y-2">
            {arcs.map((arc) => {
              const isHover = hoveredId === arc.id;
              return (
                <div
                  key={arc.id}
                  onMouseEnter={() => setHoveredId(arc.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                    isHover
                      ? "bg-slate-50 border-slate-300"
                      : "bg-white border-transparent hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: arc.color }}
                    />
                    <span className="font-semibold text-slate-700 truncate">
                      {arc.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono shrink-0">
                    <span className="font-black text-slate-900">
                      {arc.value.toLocaleString("id-ID")}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 w-11 text-right">
                      {arc.percent}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const PIE_USER_COLORS = [
  "#4f46e5",
  "#0284c7",
  "#10b981",
  "#f59e0b",
  "#e11d48",
  "#64748b"
];

export default function SuperAdminCommandCenterView({
  currentUser,
  users,
  parts,
  vessels,
  receivingList,
  dispatchList,
  materialRequests,
  materialRequestsTUG6,
  materialReturns,
  maintenanceConfig,
  onUpdateMaintenance,
  onNavigateTab,
  onRefresh
}: SuperAdminCommandCenterViewProps) {
  const isSuperAdmin =
    currentUser?.role === UserRole.SUPER_ADMIN ||
    currentUser?.username?.toLowerCase() === "superadmin";

  const [auditLogs, setAuditLogs] = useState<MaintenanceLog[]>([]);
  const [presenceRows, setPresenceRows] = useState<MaintenanceLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState<boolean>(true);
  const [pinging, setPinging] = useState<boolean>(false);
  const [supabasePing, setSupabasePing] = useState<{
    ok: boolean;
    latencyMs: number;
    checkedAt: string;
  }>({ ok: isSupabaseConfigured, latencyMs: 0, checkedAt: "" });
  const [bridgePing, setBridgePing] = useState<{
    ok: boolean;
    configured: boolean | null;
    latencyMs: number;
  }>({ ok: false, configured: null, latencyMs: 0 });
  const [autoRefresh, setAutoRefresh] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");
  const [wibClock, setWibClock] = useState<string>("");
  const [quickNotice, setQuickNotice] = useState<string | null>(null);
  const [showMaintConfirm, setShowMaintConfirm] = useState<boolean>(false);
  const [togglingMaint, setTogglingMaint] = useState<boolean>(false);

  // Curve Chart controls
  const [curveDays, setCurveDays] = useState<7 | 14 | 30>(14);
  const [showAuthLine, setShowAuthLine] = useState<boolean>(true);
  const [showOpsLine, setShowOpsLine] = useState<boolean>(true);
  const [showBridgeLine, setShowBridgeLine] = useState<boolean>(true);
  const [hoveredCurveIdx, setHoveredCurveIdx] = useState<number | null>(null);

  // Pie 2 mode switch
  const [pie2Mode, setPie2Mode] = useState<"CATEGORY" | "USER">("CATEGORY");

  // Unified Log Stream filters
  const [logCategoryFilter, setLogCategoryFilter] = useState<"ALL" | LogCategory>("ALL");
  const [logUserFilter, setLogUserFilter] = useState<string>("ALL");
  const [logSearch, setLogSearch] = useState<string>("");
  const [logPage, setLogPage] = useState<number>(1);
  const [selectedLog, setSelectedLog] = useState<MaintenanceLog | null>(null);
  const [copiedLogId, setCopiedLogId] = useState<boolean>(false);

  const runServerPings = async () => {
    setPinging(true);
    try {
      const sbRes = await api.pingSupabase();
      setSupabasePing(sbRes);
    } catch {
      setSupabasePing({ ok: false, latencyMs: 0, checkedAt: new Date().toISOString() });
    }

    const bStart = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const resp = await fetch("/api/integrations/pull-proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CHECK_ENV_STATUS" })
      });
      const bMs = Math.max(
        1,
        Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - bStart)
      );
      if (resp.ok) {
        const json = await resp.json();
        setBridgePing({
          ok: true,
          configured: Boolean(json?.env_configured),
          latencyMs: bMs
        });
      } else {
        setBridgePing({ ok: false, configured: false, latencyMs: bMs });
      }
    } catch {
      const bMs = Math.max(
        1,
        Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - bStart)
      );
      setBridgePing({ ok: false, configured: false, latencyMs: bMs });
    } finally {
      setPinging(false);
    }
  };

  const loadTelemetry = async (triggerGlobalRefresh = false) => {
    setLoadingLogs(true);
    try {
      if (triggerGlobalRefresh) {
        await onRefresh();
      }
      const [rawLogs, presences] = await Promise.all([
        api.getAllAuditLogs(1000),
        api.getUserPresences()
      ]);
      const maxTime = Date.now() + 30000;
      const cleaned = (rawLogs || [])
        .filter((l) => {
          if (!l || String(l.id || "").startsWith("seed-log")) return false;
          const mod = String(l.module || "").toUpperCase();
          if (
            mod === "API_BRIDGE_CONFIG" ||
            mod === "API_BRIDGE_INBOX" ||
            mod === "USER_PRESENCE"
          ) {
            return false;
          }
          const ts = new Date(l.timestamp).getTime();
          return !Number.isNaN(ts) && ts <= maxTime;
        })
        .sort(
          (a, b) =>
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        );
      setAuditLogs(cleaned);
      setPresenceRows(presences || []);
      setLastSyncedAt(formatWibDateTime(new Date()));
    } catch (err) {
      console.warn("Command Center failed loading logs:", err);
    } finally {
      setLoadingLogs(false);
    }

    runServerPings();
  };

  const handleClearLocalCache = async () => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (
          k.startsWith("wms_local_") ||
          k === "wms_audit_logs_cache" ||
          k === "wms_part_barcode_cache" ||
          k === "wms_user_presence_cache"
        ) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
      await loadTelemetry(true);
      setQuickNotice(
        `Cache lokal dibersihkan (${keysToRemove.length} kunci) dan data disegarkan langsung dari Supabase tanpa logout.`
      );
      setTimeout(() => setQuickNotice(null), 5000);
    } catch {
      setQuickNotice("Gagal membersihkan cache lokal browser.");
    }
  };

  const handleConfirmToggleMaintenance = async () => {
    if (!onUpdateMaintenance) return;
    setTogglingMaint(true);
    try {
      const nextActive = !maintenanceConfig?.is_maintenance;
      await onUpdateMaintenance({
        ...maintenanceConfig,
        is_maintenance: nextActive,
        updated_by: currentUser.name || currentUser.username,
        updated_at: new Date().toISOString()
      });
      setShowMaintConfirm(false);
      setQuickNotice(
        nextActive
          ? "Mode Maintenance berhasil DIAKTIFKAN dari Command Center."
          : "Mode Maintenance berhasil DIMATIKAN. Sistem kembali normal."
      );
      setTimeout(() => setQuickNotice(null), 5000);
      await loadTelemetry(false);
    } finally {
      setTogglingMaint(false);
    }
  };

  useEffect(() => {
    loadTelemetry(false);
  }, []);

  useEffect(() => {
    const tick = () => {
      setWibClock(
        new Date().toLocaleString("id-ID", {
          timeZone: "Asia/Jakarta",
          weekday: "short",
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false
        })
      );
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      loadTelemetry(true);
    }, 30000);
    return () => clearInterval(id);
  }, [autoRefresh]);

  // =========================================================================
  // CROSS-MODULE METRICS & BOTTLENECK RADAR
  // =========================================================================
  const metrics = useMemo(() => {
    const lowStockParts = (parts || []).filter(
      (p) => Number(p.current_stock || 0) <= Number(p.minimum_stock || 2)
    );
    const pendingReceivings = (receivingList || []).filter(
      (r) => String(r?.status || "").trim().toLowerCase() === "pending"
    );
    const verifiedReceivings = (receivingList || []).filter((r) => {
      const st = String(r?.status || "").trim().toLowerCase();
      return st === "accepted" || st === "verified";
    });

    const tug5List = (materialRequests || []).filter(
      (m) => !String(m.request_number || "").startsWith("MR6-")
    );
    const tug5Complete = tug5List.filter(
      (m) => m.aldi_signed && m.alfin_signed && m.emir_signed && m.sumbono_signed
    );
    const tug5Pending = tug5List.filter(
      (m) => !(m.aldi_signed && m.alfin_signed && m.emir_signed && m.sumbono_signed)
    );

    const tug6Pending = (materialRequestsTUG6 || []).filter(
      (m) => !(m.aldi_signed && m.alfin_signed && m.emir_signed && m.sumbono_signed)
    );

    const activeReturns = (materialReturns || []).filter((r) => {
      const st = String(r.status || "").toLowerCase();
      return st === "draft" || st === "submitted";
    });

    const totalInboundQty = (receivingList || []).reduce((acc, rec) => {
      const sum = (rec.items || []).reduce(
        (s, it) => s + Number(it?.qty_received ?? it?.qty_ordered ?? it?.qty ?? 0),
        0
      );
      return acc + sum;
    }, 0);

    const totalOutboundQty = (dispatchList || []).reduce((acc, dsp) => {
      const sum = (dsp.items || []).reduce(
        (s, it) => s + Number(it?.qty_dispatched ?? it?.qty_approved ?? 0),
        0
      );
      return acc + sum;
    }, 0);

    const bridgeLogsCount = auditLogs.filter((l) => classifyLog(l) === "BRIDGE").length;
    const activeVessels = (vessels || []).filter(
      (v) => String(v.status || "").toLowerCase() === "active"
    ).length;

    return {
      lowStockParts,
      pendingReceivings,
      verifiedReceivings,
      tug5List,
      tug5Complete,
      tug5Pending,
      tug6Pending,
      activeReturns,
      totalInboundQty,
      totalOutboundQty,
      estimatedRemainingQty: Math.max(0, totalInboundQty - totalOutboundQty),
      bridgeLogsCount,
      activeVessels
    };
  }, [
    parts,
    receivingList,
    dispatchList,
    materialRequests,
    materialRequestsTUG6,
    materialReturns,
    vessels,
    auditLogs
  ]);

  // =========================================================================
  // USER LOGIN / LOGOUT & LIVE ONLINE PRESENCE TELEMETRY
  // =========================================================================
  const userSessions = useMemo(() => {
    const todayKey = toWibDateKey(new Date());
    const nowMs = Date.now();
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        username: string;
        role: string;
        lastAction: string;
        lastTimestamp: string;
        lastTimeMs: number;
        lastLogoutMs: number;
        presenceTimeMs: number;
        activeMenu: string;
        loginsToday: number;
        totalEvents: number;
        deviceHint: string;
        status: "ONLINE_NOW" | "ACTIVE_30M" | "LOGIN_STALE" | "LOGOUT" | "AFK_TIMEOUT" | "NO_LOG";
      }
    >();

    for (const u of users || []) {
      const k = (u.name || u.username || "").trim().toLowerCase();
      if (!k) continue;
      map.set(k, {
        key: k,
        name: u.name || u.username,
        username: u.username,
        role: String(u.role || "-"),
        lastAction: "-",
        lastTimestamp: "",
        lastTimeMs: 0,
        lastLogoutMs: 0,
        presenceTimeMs: 0,
        activeMenu: "-",
        loginsToday: 0,
        totalEvents: 0,
        deviceHint: "-",
        status: "NO_LOG"
      });
    }

    const resolveUserEntry = (operatorRaw: string, detailsObj: Record<string, any>) => {
      const opLower = (operatorRaw || "").trim().toLowerCase();
      const detUser = String(detailsObj.username || "").trim().toLowerCase();
      for (const entry of map.values()) {
        if (
          entry.key === opLower ||
          entry.username.toLowerCase() === opLower ||
          (detUser && entry.username.toLowerCase() === detUser) ||
          (opLower && entry.name.toLowerCase().includes(opLower))
        ) {
          return entry;
        }
      }
      if (!opLower || opLower === "system" || opLower === "unknown") return null;
      const created = {
        key: opLower,
        name: operatorRaw,
        username: detUser || operatorRaw,
        role: String(detailsObj.role || "-"),
        lastAction: "-",
        lastTimestamp: "",
        lastTimeMs: 0,
        lastLogoutMs: 0,
        presenceTimeMs: 0,
        activeMenu: "-",
        loginsToday: 0,
        totalEvents: 0,
        deviceHint: "-",
        status: "NO_LOG" as const
      };
      map.set(opLower, created);
      return created;
    };

    for (const log of auditLogs) {
      const det = parseLogDetails(log.details);
      const entry = resolveUserEntry(log.operator, det);
      if (!entry) continue;

      entry.totalEvents += 1;
      const act = String(log.action || "").toUpperCase();
      const tsMs = new Date(log.timestamp).getTime();

      if (act === "LOGIN" && toWibDateKey(log.timestamp) === todayKey) {
        entry.loginsToday += 1;
      }

      if (act === "LOGOUT" || act === "LOGOUT_TIMEOUT") {
        if (tsMs > entry.lastLogoutMs) entry.lastLogoutMs = tsMs;
      }

      if (act === "LOGIN" || act === "LOGOUT" || act === "LOGOUT_TIMEOUT") {
        if (tsMs > entry.lastTimeMs) {
          entry.lastTimeMs = tsMs;
          entry.lastTimestamp = log.timestamp;
          entry.lastAction = act;
          const ua = String(det.userAgent || det.device || det.platform || "");
          if (ua) {
            entry.deviceHint = /mobile|android|iphone/i.test(ua) ? "Mobile" : "Desktop";
          }
          if (act === "LOGIN") {
            entry.status = nowMs - tsMs <= 30 * 60 * 1000 ? "ACTIVE_30M" : "LOGIN_STALE";
          } else if (act === "LOGOUT_TIMEOUT") {
            entry.status = "AFK_TIMEOUT";
          } else {
            entry.status = "LOGOUT";
          }
        }
      }
    }

    // Apply live USER_PRESENCE heartbeats (precise Online within 3 minutes + active tab)
    for (const pRow of presenceRows) {
      const det = parseLogDetails(pRow.details);
      const entry = resolveUserEntry(pRow.operator, det);
      if (!entry) continue;
      const pMs = new Date(pRow.timestamp).getTime();
      if (Number.isNaN(pMs) || pMs <= entry.presenceTimeMs) continue;

      entry.presenceTimeMs = pMs;
      if (det.currentTab) entry.activeMenu = formatTabLabel(String(det.currentTab));
      if (det.deviceHint) entry.deviceHint = String(det.deviceHint);
      if (pMs > entry.lastTimeMs) {
        entry.lastTimestamp = pRow.timestamp;
      }

      if (nowMs - pMs <= 3 * 60 * 1000 && pMs >= entry.lastLogoutMs) {
        entry.status = "ONLINE_NOW";
      }
    }

    const statusRank: Record<string, number> = {
      ONLINE_NOW: 0,
      ACTIVE_30M: 1,
      LOGIN_STALE: 2,
      LOGOUT: 3,
      AFK_TIMEOUT: 4,
      NO_LOG: 5
    };

    return Array.from(map.values()).sort((a, b) => {
      const rDiff = statusRank[a.status] - statusRank[b.status];
      if (rDiff !== 0) return rDiff;
      return Math.max(b.lastTimeMs, b.presenceTimeMs) - Math.max(a.lastTimeMs, a.presenceTimeMs);
    });
  }, [users, auditLogs, presenceRows]);

  const onlineNowCount = userSessions.filter((u) => u.status === "ONLINE_NOW").length;
  const activeSessionsCount = userSessions.filter(
    (u) => u.status === "ONLINE_NOW" || u.status === "ACTIVE_30M"
  ).length;

  // =========================================================================
  // CURVE CHART DATA (7 / 14 / 30 DAYS IN WIB)
  // =========================================================================
  const curveSeries = useMemo(() => {
    const days: Array<{
      dateKey: string;
      shortLabel: string;
      authCount: number;
      opsCount: number;
      bridgeCount: number;
    }> = [];

    const now = new Date();
    const indexByDate = new Map<string, number>();

    for (let i = curveDays - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = toWibDateKey(d);
      const label = d.toLocaleDateString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "short"
      });
      indexByDate.set(key, days.length);
      days.push({
        dateKey: key,
        shortLabel: label,
        authCount: 0,
        opsCount: 0,
        bridgeCount: 0
      });
    }

    // Count Auth & Bridge logs per day
    for (const log of auditLogs) {
      const k = toWibDateKey(log.timestamp);
      const idx = indexByDate.get(k);
      if (idx === undefined) continue;
      const cat = classifyLog(log);
      if (cat === "AUTH") days[idx].authCount += 1;
      else if (cat === "BRIDGE") days[idx].bridgeCount += 1;
      else if (cat === "OPERATIONAL") days[idx].opsCount += 1;
    }

    // Count Operational transactions (Receiving, Dispatch, TUG 5) per day
    for (const r of receivingList || []) {
      const k = toWibDateKey(r.received_date || r.created_at);
      const idx = indexByDate.get(k);
      if (idx !== undefined) days[idx].opsCount += 1;
    }
    for (const d of dispatchList || []) {
      const k = toWibDateKey(d.dispatch_date || d.created_at);
      const idx = indexByDate.get(k);
      if (idx !== undefined) days[idx].opsCount += 1;
    }
    for (const m of metrics.tug5List) {
      const k = toWibDateKey(m.request_date || m.created_at);
      const idx = indexByDate.get(k);
      if (idx !== undefined) days[idx].opsCount += 1;
    }

    return days;
  }, [curveDays, auditLogs, receivingList, dispatchList, metrics.tug5List]);

  // SVG Coordinate Geometry for Smooth Curve Chart
  const curveSvg = useMemo(() => {
    const W = 820;
    const H = 240;
    const padL = 38;
    const padR = 18;
    const padT = 18;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const bottomY = H - padB;

    const maxVal = Math.max(
      4,
      ...curveSeries.map((d) =>
        Math.max(
          showAuthLine ? d.authCount : 0,
          showOpsLine ? d.opsCount : 0,
          showBridgeLine ? d.bridgeCount : 0
        )
      )
    );
    const yCeiling = Math.ceil(maxVal * 1.15);

    const xFor = (i: number) =>
      curveSeries.length <= 1
        ? padL + plotW / 2
        : padL + (i / (curveSeries.length - 1)) * plotW;
    const yFor = (val: number) => bottomY - (val / yCeiling) * plotH;

    const authPts = curveSeries.map((d, i) => ({ x: xFor(i), y: yFor(d.authCount) }));
    const opsPts = curveSeries.map((d, i) => ({ x: xFor(i), y: yFor(d.opsCount) }));
    const bridgePts = curveSeries.map((d, i) => ({ x: xFor(i), y: yFor(d.bridgeCount) }));

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      val: Math.round(yCeiling * t),
      y: bottomY - plotH * t
    }));

    return {
      W,
      H,
      padL,
      padR,
      padT,
      bottomY,
      yTicks,
      authPts,
      opsPts,
      bridgePts,
      authPath: createSmoothSplinePath(authPts, false, bottomY),
      authArea: createSmoothSplinePath(authPts, true, bottomY),
      opsPath: createSmoothSplinePath(opsPts, false, bottomY),
      opsArea: createSmoothSplinePath(opsPts, true, bottomY),
      bridgePath: createSmoothSplinePath(bridgePts, false, bottomY),
      bridgeArea: createSmoothSplinePath(bridgePts, true, bottomY)
    };
  }, [curveSeries, showAuthLine, showOpsLine, showBridgeLine]);

  // =========================================================================
  // PIE CHART 1 & PIE CHART 2 DATA
  // =========================================================================
  const pieOperationalSlices: PieSlice[] = useMemo(
    () => [
      {
        id: "rec-ok",
        label: "Receiving Terverifikasi",
        value: metrics.verifiedReceivings.length,
        color: "#10b981"
      },
      {
        id: "rec-pending",
        label: "Receiving Pending (Cek Fisik)",
        value: metrics.pendingReceivings.length,
        color: "#f59e0b"
      },
      {
        id: "tug5-ok",
        label: "TUG 5 Lengkap 4 TTD",
        value: metrics.tug5Complete.length,
        color: "#0284c7"
      },
      {
        id: "tug5-pend",
        label: "TUG 5 Belum Lengkap TTD",
        value: metrics.tug5Pending.length,
        color: "#4f46e5"
      },
      {
        id: "tug6-pend",
        label: "TUG 6 Menunggu TTD",
        value: metrics.tug6Pending.length,
        color: "#e11d48"
      }
    ],
    [metrics]
  );

  const pieLogSlices: PieSlice[] = useMemo(() => {
    if (pie2Mode === "CATEGORY") {
      let auth = 0;
      let bridge = 0;
      let maint = 0;
      let ops = 0;
      for (const l of auditLogs) {
        const c = classifyLog(l);
        if (c === "AUTH") auth += 1;
        else if (c === "BRIDGE") bridge += 1;
        else if (c === "MAINTENANCE") maint += 1;
        else ops += 1;
      }
      return [
        { id: "cat-auth", label: "Login & Logout", value: auth, color: "#4f46e5" },
        { id: "cat-bridge", label: "BRIDGE API", value: bridge, color: "#0284c7" },
        { id: "cat-maint", label: "Mode Maintenance", value: maint, color: "#f59e0b" },
        { id: "cat-ops", label: "Operasional & Sistem", value: ops, color: "#10b981" }
      ];
    }

    const userCounts = new Map<string, number>();
    for (const l of auditLogs) {
      const op = (l.operator || "Unknown").trim();
      userCounts.set(op, (userCounts.get(op) || 0) + 1);
    }
    const sorted = Array.from(userCounts.entries()).sort((a, b) => b[1] - a[1]);
    const top5 = sorted.slice(0, 5);
    const othersSum = sorted.slice(5).reduce((acc, [, v]) => acc + v, 0);
    const slices: PieSlice[] = top5.map(([name, val], idx) => ({
      id: `usr-${idx}`,
      label: name,
      value: val,
      color: PIE_USER_COLORS[idx % PIE_USER_COLORS.length]
    }));
    if (othersSum > 0) {
      slices.push({
        id: "usr-others",
        label: "Pengguna Lainnya",
        value: othersSum,
        color: PIE_USER_COLORS[5]
      });
    }
    return slices;
  }, [auditLogs, pie2Mode]);

  // =========================================================================
  // UNIFIED LOG STREAM FILTERING & CSV EXPORT
  // =========================================================================
  const uniqueLogOperators = useMemo(() => {
    const set = new Set<string>();
    for (const l of auditLogs) {
      if (l.operator) set.add(l.operator);
    }
    return Array.from(set).sort();
  }, [auditLogs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      const cat = classifyLog(log);
      if (logCategoryFilter !== "ALL" && cat !== logCategoryFilter) return false;
      if (logUserFilter !== "ALL" && log.operator !== logUserFilter) return false;
      if (!q) return true;
      return (
        String(log.action || "").toLowerCase().includes(q) ||
        String(log.module || "").toLowerCase().includes(q) ||
        String(log.operator || "").toLowerCase().includes(q) ||
        String(log.details || "").toLowerCase().includes(q)
      );
    });
  }, [auditLogs, logCategoryFilter, logUserFilter, logSearch]);

  const pageSize = 15;
  const totalLogPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const safeLogPage = Math.min(logPage, totalLogPages);
  const pagedLogs = filteredLogs.slice(
    (safeLogPage - 1) * pageSize,
    safeLogPage * pageSize
  );

  const handleExportLogsCsv = () => {
    const headers = ["Timestamp (WIB)", "Kategori", "Aksi", "Modul", "Operator", "Detail"];
    const rows = filteredLogs.map((l) => {
      const det = parseLogDetails(l.details);
      const summaryText = det.message || det.reason || l.details || "";
      return [
        formatWibDateTime(l.timestamp),
        classifyLog(l),
        l.action || "",
        l.module || "",
        l.operator || "",
        String(summaryText).replace(/\r?\n/g, " ")
      ];
    });
    const csv = [
      headers.join(","),
      ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `COMMAND_CENTER_LOGS_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isSuperAdmin) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-50 p-6">
        <div className="bg-white border border-rose-200 rounded-2xl p-6 max-w-md text-center space-y-2 shadow-xs">
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
          <h2 className="text-base font-black text-slate-900">
            Akses Terbatas Khusus Super Admin
          </h2>
          <p className="text-xs text-slate-600">
            Menu Command Center hanya dapat diakses oleh akun Super Admin.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-6 space-y-5 font-sans">
      {/* ================================================================= */}
      {/* 1. EXECUTIVE HEADER & REAL-TIME SYSTEM HEALTH STRIP               */}
      {/* ================================================================= */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 shadow-lg border border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-black uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-400/30">
                <ShieldCheck className="w-3 h-3" />
                Khusus Super Admin
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-800 text-sky-300 border border-slate-700">
                <Clock className="w-3 h-3" />
                <span>{wibClock || "Memuat jam WIB..."} WIB</span>
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2.5">
              <Radar className="w-5 h-5 text-emerald-400" />
              <span>Command Center — Monitoring Menyeluruh WMS</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Pusat kendali tunggal untuk memantau seluruh modul operasional, sesi login dan logout pengguna, antrean tertunda, aktivitas BRIDGE API, serta seluruh riwayat log audit secara terpusat.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-center">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`px-3 py-2 rounded-xl border text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                autoRefresh
                  ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-300"
                  : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  autoRefresh ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
                }`}
              />
              <span>Auto 30d: {autoRefresh ? "ON" : "OFF"}</span>
            </button>
            <button
              type="button"
              onClick={() => loadTelemetry(true)}
              disabled={loadingLogs}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 text-white text-xs font-mono font-bold flex items-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? "animate-spin" : ""}`} />
              <span>Segarkan Semua</span>
            </button>
          </div>
        </div>

        {/* Live Health & Latency Ping Pills */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="bg-slate-800/75 border border-slate-700/80 rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Ping Database Supabase
              </div>
              <div className="text-xs font-black mt-0.5 flex items-center gap-1.5">
                <span className={supabasePing.ok ? "text-emerald-300" : "text-rose-300"}>
                  {supabasePing.ok ? `${supabasePing.latencyMs} ms` : "OFFLINE / LOKAL"}
                </span>
                {supabasePing.ok && supabasePing.latencyMs > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded text-[9px] font-mono ${
                      supabasePing.latencyMs < 300
                        ? "bg-emerald-500/20 text-emerald-300"
                        : supabasePing.latencyMs <= 800
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {supabasePing.latencyMs < 300
                      ? "CEPAT"
                      : supabasePing.latencyMs <= 800
                      ? "SEDANG"
                      : "LAMBAT"}
                  </span>
                )}
              </div>
            </div>
            <Database className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>

          <div className="bg-slate-800/75 border border-slate-700/80 rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Ping BRIDGE API Vercel
              </div>
              <div className="text-xs font-black mt-0.5 flex items-center gap-1.5">
                <span
                  className={
                    bridgePing.configured
                      ? "text-sky-300"
                      : bridgePing.configured === false
                      ? "text-amber-300"
                      : "text-slate-400"
                  }
                >
                  {bridgePing.configured
                    ? `AKTIF (${bridgePing.latencyMs} ms)`
                    : bridgePing.configured === false
                    ? `CEK ENV (${bridgePing.latencyMs} ms)`
                    : "MEMERIKSA..."}
                </span>
              </div>
            </div>
            <Server className="w-4 h-4 text-sky-400 shrink-0" />
          </div>

          <div className="bg-slate-800/75 border border-slate-700/80 rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Mode Maintenance
              </div>
              <div
                className={`text-xs font-black mt-0.5 ${
                  maintenanceConfig?.is_maintenance ? "text-rose-300" : "text-emerald-300"
                }`}
              >
                {maintenanceConfig?.is_maintenance
                  ? "SEDANG AKTIF"
                  : maintenanceConfig?.schedule_notice_enabled
                  ? `TERJADWAL (${maintenanceConfig.schedule_date || "-"})`
                  : "NORMAL (OFF)"}
              </div>
            </div>
            <Wrench
              className={`w-4 h-4 shrink-0 ${
                maintenanceConfig?.is_maintenance ? "text-rose-400 animate-pulse" : "text-slate-400"
              }`}
            />
          </div>

          <div className="bg-slate-800/75 border border-slate-700/80 rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-mono uppercase text-slate-400">
                User Online Sekarang
              </div>
              <div className="text-xs font-black mt-0.5 text-emerald-300">
                {onlineNowCount} Online | {activeSessionsCount} Aktif (&lt;30m)
              </div>
            </div>
            <Users className="w-4 h-4 text-indigo-400 shrink-0" />
          </div>
        </div>

        {/* Super Admin Quick Control Action Bar */}
        <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            <span className="font-mono font-bold text-slate-400 uppercase text-[10px]">
              Kendali Cepat:
            </span>
            {maintenanceConfig?.schedule_notice_enabled && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-200 border border-amber-400/30 font-mono text-[10px]">
                <Calendar className="w-3 h-3" />
                <span>
                  Jadwal Maint: {maintenanceConfig.schedule_date}{" "}
                  {maintenanceConfig.schedule_start_time}-{maintenanceConfig.schedule_end_time}
                </span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={runServerPings}
              disabled={pinging}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-sky-300 flex items-center gap-1.5 cursor-pointer"
            >
              <Gauge className={`w-3.5 h-3.5 ${pinging ? "animate-spin" : ""}`} />
              <span>{pinging ? "Menguji Ping..." : "Uji Ping Server"}</span>
            </button>
            <button
              type="button"
              onClick={handleClearLocalCache}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-amber-400" />
              <span>Segarkan Cache Lokal</span>
            </button>
            {onUpdateMaintenance && (
              <button
                type="button"
                onClick={() => setShowMaintConfirm(true)}
                className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
                  maintenanceConfig?.is_maintenance
                    ? "bg-rose-600 hover:bg-rose-500 border-rose-500 text-white"
                    : "bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/40 text-amber-200"
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span>
                  {maintenanceConfig?.is_maintenance
                    ? "Matikan Maintenance"
                    : "Aktifkan Maintenance"}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                downloadCommandCenterReportPdf({
                  generatedBy: currentUser.name || currentUser.username,
                  generatedAtWib: formatWibDateTime(new Date()),
                  supabasePing,
                  bridgePing: {
                    ok: bridgePing.ok,
                    configured: Boolean(bridgePing.configured),
                    latencyMs: bridgePing.latencyMs
                  },
                  maintenanceActive: Boolean(maintenanceConfig?.is_maintenance),
                  maintenanceScheduleText: maintenanceConfig?.schedule_notice_enabled
                    ? `Terjadwal ${maintenanceConfig.schedule_date || ""} ${maintenanceConfig.schedule_start_time || ""}-${maintenanceConfig.schedule_end_time || ""}`
                    : "Tidak ada jadwal aktif",
                  onlineUsersCount: onlineNowCount,
                  totalUsersCount: (users || []).length,
                  kpis: [
                    {
                      label: "Master Sparepart",
                      value: `${(parts || []).length.toLocaleString("id-ID")} Item`,
                      note: `${metrics.lowStockParts.length} stok kritis/rendah`
                    },
                    {
                      label: "Receiving Inbound",
                      value: `${(receivingList || []).length.toLocaleString("id-ID")} Dokumen`,
                      note: `${metrics.pendingReceivings.length} dokumen berstatus Pending QC`
                    },
                    {
                      label: "Estimasi Stok Gudang",
                      value: `${metrics.estimatedRemainingQty.toLocaleString("id-ID")} Qty`,
                      note: `Masuk ${metrics.totalInboundQty.toLocaleString("id-ID")} | Keluar ${metrics.totalOutboundQty.toLocaleString("id-ID")}`
                    },
                    {
                      label: "TUG 5 Permintaan",
                      value: `${metrics.tug5List.length.toLocaleString("id-ID")} Dokumen`,
                      note: `${metrics.tug5Pending.length} belum lengkap 4 TTD`
                    },
                    {
                      label: "TUG 6 Critical",
                      value: `${(materialRequestsTUG6 || []).length.toLocaleString("id-ID")} Dokumen`,
                      note: `${metrics.tug6Pending.length} menunggu persetujuan`
                    },
                    {
                      label: "Dispatch TUG 8",
                      value: `${(dispatchList || []).length.toLocaleString("id-ID")} Pengiriman`,
                      note: `${metrics.activeVessels} kapal armada aktif`
                    },
                    {
                      label: "Retur TUG 10",
                      value: `${(materialReturns || []).length.toLocaleString("id-ID")} Dokumen`,
                      note: `${metrics.activeReturns.length} aktif diproses`
                    },
                    {
                      label: "BRIDGE API & Audit Log",
                      value: `${auditLogs.length.toLocaleString("id-ID")} Catatan`,
                      note: `${metrics.bridgeLogsCount} aktivitas BRIDGE API`
                    }
                  ],
                  sessions: userSessions.map((u) => ({
                    name: u.name,
                    role: u.role,
                    statusLabel:
                      u.status === "ONLINE_NOW"
                        ? "ONLINE SEKARANG"
                        : u.status === "ACTIVE_30M"
                        ? "AKTIF (<30m)"
                        : u.status === "LOGIN_STALE"
                        ? "LOGIN (>30m)"
                        : u.status === "AFK_TIMEOUT"
                        ? "AFK 30M"
                        : u.status === "LOGOUT"
                        ? "LOGOUT"
                        : "BELUM ADA LOG",
                    activeMenu: u.activeMenu,
                    lastSeenWib: u.lastTimestamp ? formatWibDateTime(u.lastTimestamp) : "-",
                    loginsToday: u.loginsToday
                  })),
                  pendingReceivings: metrics.pendingReceivings.map((r) => ({
                    poNumber: r.purchase_order_num || r.spk_number || r.id,
                    date: r.received_date || "-",
                    itemCount: (r.items || []).length
                  })),
                  lowStockParts: metrics.lowStockParts.map((p) => ({
                    partName: p.part_name,
                    stock: Number(p.current_stock || 0),
                    unit: p.unit || "PCS"
                  })),
                  recentLogs: auditLogs.slice(0, 20).map((l) => {
                    const d = parseLogDetails(l.details);
                    return {
                      timeWib: formatWibDateTime(l.timestamp),
                      category: classifyLog(l),
                      action: l.action || "-",
                      operator: l.operator || "-",
                      summary: d.message || d.reason || String(l.details || "-").slice(0, 100)
                    };
                  })
                })
              }
              className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Laporan PDF</span>
            </button>
          </div>
        </div>
      </div>

      {quickNotice && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl px-4 py-2.5 text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{quickNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setQuickNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* 2. EIGHT CLICKABLE CROSS-MODULE KPI CARDS                         */}
      {/* ================================================================= */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigateTab("master-parts")}
          className="text-left bg-white hover:border-blue-400 rounded-2xl border border-slate-200 p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-slate-500">
            <span>Master Sparepart</span>
            <Layers className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 mt-1.5">
            {(parts || []).length.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] mt-1 flex items-center justify-between">
            <span className="text-rose-600 font-bold">
              {metrics.lowStockParts.length} stok kritis/rendah
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-600 transition-colors" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("receiving")}
          className="text-left bg-white hover:border-amber-400 rounded-2xl border border-slate-200 p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-slate-500">
            <span>Receiving Inbound</span>
            <Truck className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 mt-1.5">
            {(receivingList || []).length.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] mt-1 flex items-center justify-between">
            <span
              className={
                metrics.pendingReceivings.length > 0
                  ? "text-amber-700 font-bold"
                  : "text-emerald-700 font-semibold"
              }
            >
              {metrics.pendingReceivings.length} dokumen Pending QC
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-amber-600 transition-colors" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("stock-on-warehouse")}
          className="text-left bg-white hover:border-emerald-400 rounded-2xl border border-slate-200 p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-slate-500">
            <span>Estimasi Stok Gudang</span>
            <Warehouse className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 mt-1.5">
            {metrics.estimatedRemainingQty.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] mt-1 flex items-center justify-between">
            <span className="text-slate-500 font-medium">
              Masuk {metrics.totalInboundQty.toLocaleString("id-ID")} | Keluar {metrics.totalOutboundQty.toLocaleString("id-ID")}
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-600 transition-colors" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("material-requests")}
          className="text-left bg-white hover:border-indigo-400 rounded-2xl border border-slate-200 p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-slate-500">
            <span>TUG 5 Permintaan</span>
            <FileText className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 mt-1.5">
            {metrics.tug5List.length.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] mt-1 flex items-center justify-between">
            <span className="text-indigo-700 font-bold">
              {metrics.tug5Pending.length} belum lengkap 4 TTD
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-indigo-600 transition-colors" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("material-requests-tug6")}
          className="text-left bg-white hover:border-rose-400 rounded-2xl border border-slate-200 p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-slate-500">
            <span>TUG 6 Critical</span>
            <AlertOctagon className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 mt-1.5">
            {(materialRequestsTUG6 || []).length.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] mt-1 flex items-center justify-between">
            <span className="text-rose-600 font-bold">
              {metrics.tug6Pending.length} menunggu persetujuan
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-rose-600 transition-colors" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("dispatch")}
          className="text-left bg-white hover:border-sky-400 rounded-2xl border border-slate-200 p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-slate-500">
            <span>Dispatch TUG 8</span>
            <Ship className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 mt-1.5">
            {(dispatchList || []).length.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] mt-1 flex items-center justify-between">
            <span className="text-slate-600 font-medium">
              {metrics.activeVessels} kapal armada aktif
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-sky-600 transition-colors" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("material-returns")}
          className="text-left bg-white hover:border-teal-400 rounded-2xl border border-slate-200 p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-slate-500">
            <span>Retur TUG 10</span>
            <Package className="w-4 h-4 text-teal-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 mt-1.5">
            {(materialReturns || []).length.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] mt-1 flex items-center justify-between">
            <span className="text-teal-700 font-semibold">
              {metrics.activeReturns.length} aktif diproses
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-teal-600 transition-colors" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("api-bridge")}
          className="text-left bg-white hover:border-indigo-400 rounded-2xl border border-slate-200 p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-slate-500">
            <span>BRIDGE API &amp; Audit</span>
            <Link2 className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black font-mono text-slate-900 mt-1.5">
            {auditLogs.length.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] mt-1 flex items-center justify-between">
            <span className="text-indigo-700 font-bold">
              {metrics.bridgeLogsCount} log BRIDGE API
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-indigo-600 transition-colors" />
          </div>
        </button>
      </div>

      {/* ================================================================= */}
      {/* 3. GRAFIK KURVA HALUS MULTI-GARIS (SMOOTH SPLINE CURVE)           */}
      {/* ================================================================= */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-indigo-600" />
              <span>Grafik Kurva Tren Aktivitas Harian ({curveDays} Hari Terakhir WIB)</span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Arahkan kursor ke titik kurva untuk melihat rincian harian Login/Logout, Transaksi Operasional, dan BRIDGE API.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Series Toggles */}
            <button
              type="button"
              onClick={() => setShowAuthLine((v) => !v)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                showAuthLine
                  ? "bg-indigo-50 border-indigo-300 text-indigo-800"
                  : "bg-slate-50 border-slate-200 text-slate-400"
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
              <span>Login &amp; Logout</span>
            </button>
            <button
              type="button"
              onClick={() => setShowOpsLine((v) => !v)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                showOpsLine
                  ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                  : "bg-slate-50 border-slate-200 text-slate-400"
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              <span>Operasional</span>
            </button>
            <button
              type="button"
              onClick={() => setShowBridgeLine((v) => !v)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                showBridgeLine
                  ? "bg-sky-50 border-sky-300 text-sky-800"
                  : "bg-slate-50 border-slate-200 text-slate-400"
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
              <span>BRIDGE API</span>
            </button>

            <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px] font-bold">
              {([7, 14, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => {
                    setCurveDays(days);
                    setHoveredCurveIdx(null);
                  }}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    curveDays === days
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {days}H
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Interactive Hover Readout Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          {hoveredCurveIdx !== null && curveSeries[hoveredCurveIdx] ? (
            <>
              <span className="font-mono font-black text-slate-800">
                Tanggal: {curveSeries[hoveredCurveIdx].shortLabel} ({curveSeries[hoveredCurveIdx].dateKey})
              </span>
              <div className="flex flex-wrap items-center gap-4 font-mono">
                <span className="text-indigo-700 font-bold">
                  Login/Logout: {curveSeries[hoveredCurveIdx].authCount}
                </span>
                <span className="text-emerald-700 font-bold">
                  Operasional: {curveSeries[hoveredCurveIdx].opsCount}
                </span>
                <span className="text-sky-700 font-bold">
                  BRIDGE API: {curveSeries[hoveredCurveIdx].bridgeCount}
                </span>
              </div>
            </>
          ) : (
            <span className="text-slate-500 text-[11px]">
              Total {curveDays} hari: Login/Logout{" "}
              <strong className="font-mono text-indigo-700">
                {curveSeries.reduce((a, b) => a + b.authCount, 0)}
              </strong>{" "}
              | Operasional{" "}
              <strong className="font-mono text-emerald-700">
                {curveSeries.reduce((a, b) => a + b.opsCount, 0)}
              </strong>{" "}
              | BRIDGE API{" "}
              <strong className="font-mono text-sky-700">
                {curveSeries.reduce((a, b) => a + b.bridgeCount, 0)}
              </strong>
              {lastSyncedAt && <span className="ml-3 text-slate-400">Update: {lastSyncedAt}</span>}
            </span>
          )}
        </div>

        {/* SVG Smooth Curve */}
        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${curveSvg.W} ${curveSvg.H}`}
            className="w-full min-w-[540px] h-60 select-none"
            onMouseLeave={() => setHoveredCurveIdx(null)}
          >
            <defs>
              <linearGradient id="ccAuthFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="ccOpsFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="ccBridgeFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0284c7" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#0284c7" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {curveSvg.yTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={curveSvg.padL}
                  y1={tick.y}
                  x2={curveSvg.W - curveSvg.padR}
                  y2={tick.y}
                  stroke="#e2e8f0"
                  strokeDasharray={idx === 0 ? undefined : "3 3"}
                  strokeWidth={1}
                />
                <text
                  x={curveSvg.padL - 8}
                  y={tick.y + 3.5}
                  textAnchor="end"
                  fontSize="10"
                  fill="#64748b"
                  fontFamily="monospace"
                >
                  {tick.val}
                </text>
              </g>
            ))}

            {/* Curves & Areas */}
            {showOpsLine && (
              <>
                <path d={curveSvg.opsArea} fill="url(#ccOpsFill)" />
                <path
                  d={curveSvg.opsPath}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth={2.6}
                  strokeLinecap="round"
                />
              </>
            )}
            {showBridgeLine && (
              <>
                <path d={curveSvg.bridgeArea} fill="url(#ccBridgeFill)" />
                <path
                  d={curveSvg.bridgePath}
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />
              </>
            )}
            {showAuthLine && (
              <>
                <path d={curveSvg.authArea} fill="url(#ccAuthFill)" />
                <path
                  d={curveSvg.authPath}
                  fill="none"
                  stroke="#4f46e5"
                  strokeWidth={2.6}
                  strokeLinecap="round"
                />
              </>
            )}

            {/* Hover crosshair & data points */}
            {hoveredCurveIdx !== null && curveSvg.authPts[hoveredCurveIdx] && (
              <line
                x1={curveSvg.authPts[hoveredCurveIdx].x}
                y1={curveSvg.padT}
                x2={curveSvg.authPts[hoveredCurveIdx].x}
                y2={curveSvg.bottomY}
                stroke="#94a3b8"
                strokeDasharray="3 3"
                strokeWidth={1.2}
              />
            )}

            {curveSeries.map((d, i) => {
              const x = curveSvg.authPts[i].x;
              const isHover = hoveredCurveIdx === i;
              const stepLabel = curveDays === 30 ? 4 : curveDays === 14 ? 2 : 1;
              const showLabel = i % stepLabel === 0 || i === curveSeries.length - 1;
              return (
                <g key={d.dateKey}>
                  {showOpsLine && (
                    <circle
                      cx={x}
                      cy={curveSvg.opsPts[i].y}
                      r={isHover ? 5 : 2.8}
                      fill="#10b981"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  )}
                  {showBridgeLine && (
                    <circle
                      cx={x}
                      cy={curveSvg.bridgePts[i].y}
                      r={isHover ? 5 : 2.6}
                      fill="#0284c7"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  )}
                  {showAuthLine && (
                    <circle
                      cx={x}
                      cy={curveSvg.authPts[i].y}
                      r={isHover ? 5.2 : 3}
                      fill="#4f46e5"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  )}
                  {showLabel && (
                    <text
                      x={x}
                      y={curveSvg.H - 8}
                      textAnchor="middle"
                      fontSize="9.5"
                      fill={isHover ? "#0f172a" : "#64748b"}
                      fontWeight={isHover ? "bold" : "normal"}
                      fontFamily="monospace"
                    >
                      {d.shortLabel}
                    </text>
                  )}
                  {/* Wide invisible hover hit column */}
                  <rect
                    x={x - (curveSvg.W / Math.max(curveSeries.length, 1)) / 2}
                    y={curveSvg.padT}
                    width={curveSvg.W / Math.max(curveSeries.length, 1)}
                    height={curveSvg.bottomY - curveSvg.padT}
                    fill="transparent"
                    className="cursor-crosshair"
                    onMouseEnter={() => setHoveredCurveIdx(i)}
                  />
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* ================================================================= */}
      {/* 4. DUA GRAFIK PIE INTERAKTIF (OPERASIONAL + DISTRIBUSI LOG)       */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <InteractivePieCard
          title="Pie Status Operasional & Antrean"
          subtitle="Proporsi dokumen selesai dibanding dokumen menunggu verifikasi atau tanda tangan"
          slices={pieOperationalSlices}
          centerLabel="Dokumen"
        />

        <InteractivePieCard
          title="Pie Distribusi Aktivitas & Audit Log"
          subtitle={
            pie2Mode === "CATEGORY"
              ? "Proporsi catatan log berdasarkan kategori sistem"
              : "Proporsi catatan log berdasarkan akun pengguna paling aktif"
          }
          slices={pieLogSlices}
          centerLabel="Catatan Log"
          headerRight={
            <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setPie2Mode("CATEGORY")}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  pie2Mode === "CATEGORY"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Per Kategori
              </button>
              <button
                type="button"
                onClick={() => setPie2Mode("USER")}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  pie2Mode === "USER"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Per User
              </button>
            </div>
          }
        />
      </div>

      {/* ================================================================= */}
      {/* 5. SESSION MONITOR (LOGIN/LOGOUT) + RADAR ANTREAN OPERASIONAL     */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* User Login/Logout Session Table */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600" />
                <span>Pantauan Sesi Login &amp; Logout Semua Akun</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                Status ONLINE SEKARANG mendeteksi tab aktif tiap 2 menit sekaligus menampilkan menu yang sedang dibuka.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab("login-logs")}
              className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 flex items-center gap-1 cursor-pointer"
            >
              <span>Buka Audit Lengkap</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-mono text-[10px] uppercase border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5">Akun &amp; Role</th>
                  <th className="px-4 py-2.5">Status Sesi</th>
                  <th className="px-4 py-2.5">Menu Dibuka</th>
                  <th className="px-4 py-2.5">Terakhir (WIB)</th>
                  <th className="px-4 py-2.5 text-center">Login</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {userSessions.map((u) => (
                  <tr key={u.key} className="hover:bg-slate-50/80">
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-slate-900">{u.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 flex items-center gap-1.5">
                        <span>@{u.username} | {u.role}</span>
                        {u.deviceHint !== "-" && (
                          <span className="inline-flex items-center gap-0.5 text-slate-400">
                            {u.deviceHint === "Mobile" ? (
                              <Smartphone className="w-3 h-3 text-sky-600" />
                            ) : (
                              <Monitor className="w-3 h-3 text-slate-400" />
                            )}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      {u.status === "ONLINE_NOW" && (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-mono font-black shadow-2xs">
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                          ONLINE SEKARANG
                        </span>
                      )}
                      {u.status === "ACTIVE_30M" && (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-mono font-bold">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          AKTIF (&lt;30m)
                        </span>
                      )}
                      {u.status === "LOGIN_STALE" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-mono font-bold">
                          <LogIn className="w-3 h-3" />
                          LOGIN (&gt;30m)
                        </span>
                      )}
                      {u.status === "LOGOUT" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-mono font-bold">
                          <LogOut className="w-3 h-3" />
                          LOGOUT
                        </span>
                      )}
                      {u.status === "AFK_TIMEOUT" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-mono font-bold">
                          <Clock className="w-3 h-3" />
                          AFK 30M
                        </span>
                      )}
                      {u.status === "NO_LOG" && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-400 text-[10px] font-mono font-bold">
                          BELUM ADA LOG
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[11px] font-semibold text-sky-800 whitespace-nowrap">
                      {u.activeMenu !== "-" ? u.activeMenu : "-"}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {u.lastTimestamp ? formatWibDateTime(u.lastTimestamp) : "-"}
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono font-black text-indigo-700">
                      {u.loginsToday}x
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Action Radar / Pending Bottlenecks */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 text-amber-600" />
              <span>Radar Antrean &amp; Perhatian Operasional</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              Sorotan pekerjaan tertunda lintas modul yang perlu ditindaklanjuti.
            </p>
          </div>

          <div className="p-4 space-y-3 flex-1 overflow-y-auto max-h-[380px]">
            {/* 1. Pending Receiving */}
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/60 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-amber-900">
                  Receiving Pending Cek Fisik &amp; Foto ({metrics.pendingReceivings.length})
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab("receiving")}
                  className="text-[11px] font-bold text-amber-800 hover:underline cursor-pointer"
                >
                  Buka
                </button>
              </div>
              {metrics.pendingReceivings.length === 0 ? (
                <div className="text-[11px] text-emerald-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Semua dokumen Receiving sudah terverifikasi.</span>
                </div>
              ) : (
                <div className="space-y-1">
                  {metrics.pendingReceivings.slice(0, 4).map((r) => (
                    <div
                      key={r.id}
                      className="text-[11px] bg-white/90 px-2.5 py-1.5 rounded-lg border border-amber-200/70 flex items-center justify-between gap-2"
                    >
                      <span className="font-mono font-bold text-slate-800 truncate">
                        {r.purchase_order_num || r.spk_number || r.id}
                      </span>
                      <span className="text-slate-500 shrink-0">
                        {(r.items || []).length} item | {r.received_date}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 2. TUG 5 & TUG 6 Signatures */}
            <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/50 flex items-center justify-between gap-2">
              <div className="text-xs">
                <div className="font-black text-indigo-950">
                  Dokumen TUG 5 &amp; TUG 6 Belum Lengkap 4 TTD
                </div>
                <div className="text-[11px] text-indigo-800 mt-0.5">
                  TUG 5 tertunda: <strong>{metrics.tug5Pending.length}</strong> | TUG 6 tertunda:{" "}
                  <strong>{metrics.tug6Pending.length}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab("material-requests")}
                className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
              >
                Cek TUG 5
              </button>
            </div>

            {/* 3. Low Stock Alerts */}
            <div className="p-3 rounded-xl border border-rose-200 bg-rose-50/50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-rose-900">
                  Sparepart Stok Kritis / Menipis ({metrics.lowStockParts.length})
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab("master-parts")}
                  className="text-[11px] font-bold text-rose-800 hover:underline cursor-pointer"
                >
                  Buka
                </button>
              </div>
              {metrics.lowStockParts.length === 0 ? (
                <div className="text-[11px] text-emerald-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Tidak ada sparepart di bawah batas stok minimum.</span>
                </div>
              ) : (
                <div className="space-y-1">
                  {metrics.lowStockParts.slice(0, 4).map((p) => (
                    <div
                      key={p.id}
                      className="text-[11px] bg-white/90 px-2.5 py-1.5 rounded-lg border border-rose-200/70 flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-slate-800 truncate">
                        {p.part_name}
                      </span>
                      <span className="font-mono font-black text-rose-700 shrink-0">
                        Stok {p.current_stock} {p.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* 6. UNIFIED LIVE ACTIVITY STREAM (ALL LOGS IN 1 FEED + CSV)        */}
      {/* ================================================================= */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-indigo-600" />
                <span>Linimasa Log Terpadu Semua Aktivitas ({filteredLogs.length})</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                Gabungan log Login, Logout, AFK Timeout, BRIDGE API, Mode Maintenance, dan Audit Sistem dalam urutan waktu WIB terbaru.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportLogsCsv}
              className="self-start sm:self-center px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV</span>
            </button>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] font-bold">
              {(
                [
                  { id: "ALL", label: "Semua" },
                  { id: "AUTH", label: "Login & Logout" },
                  { id: "BRIDGE", label: "BRIDGE API" },
                  { id: "MAINTENANCE", label: "Maintenance" },
                  { id: "OPERATIONAL", label: "Operasional" }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setLogCategoryFilter(tab.id);
                    setLogPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                    logCategoryFilter === tab.id
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={logUserFilter}
                onChange={(e) => {
                  setLogUserFilter(e.target.value);
                  setLogPage(1);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                <option value="ALL">Semua User</option>
                {uniqueLogOperators.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  placeholder="Cari aksi, user, atau keterangan..."
                  value={logSearch}
                  onChange={(e) => {
                    setLogSearch(e.target.value);
                    setLogPage(1);
                  }}
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs w-56 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>
        </div>

        {pagedLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Tidak ada catatan log yang cocok dengan filter Anda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-mono text-[10px] uppercase border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5">Waktu (WIB)</th>
                  <th className="px-4 py-2.5">Kategori</th>
                  <th className="px-4 py-2.5">Aksi</th>
                  <th className="px-4 py-2.5">Operator</th>
                  <th className="px-4 py-2.5">Ringkasan Keterangan</th>
                  <th className="px-4 py-2.5 text-center">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedLogs.map((log, idx) => {
                  const cat = classifyLog(log);
                  const det = parseLogDetails(log.details);
                  const summaryText =
                    det.message ||
                    det.reason ||
                    (det.source ? `Sumber: ${det.source}` : "") ||
                    (typeof log.details === "string" ? log.details.slice(0, 120) : "-");
                  const actUpper = String(log.action || "").toUpperCase();

                  return (
                    <tr key={log.id || idx} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {formatWibDateTime(log.timestamp)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                            cat === "AUTH"
                              ? "bg-indigo-100 text-indigo-800"
                              : cat === "BRIDGE"
                              ? "bg-sky-100 text-sky-800"
                              : cat === "MAINTENANCE"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {cat}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono font-bold whitespace-nowrap">
                        <span
                          className={
                            actUpper === "LOGIN" || actUpper.startsWith("CREATE_")
                              ? "text-emerald-700"
                              : actUpper.includes("LOGOUT") || actUpper.startsWith("DELETE_")
                              ? "text-rose-700"
                              : actUpper.startsWith("UPDATE_")
                              ? "text-sky-700"
                              : "text-slate-800"
                          }
                        >
                          {log.action}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                        {log.operator || "-"}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 max-w-md truncate">
                        {summaryText}
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLog(log);
                            setCopiedLogId(false);
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-700 cursor-pointer"
                          title="Lihat detail log lengkap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalLogPages > 1 && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
            <span className="text-slate-500 font-mono">
              Halaman {safeLogPage} dari {totalLogPages} ({filteredLogs.length} log)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeLogPage <= 1}
                onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 font-bold cursor-pointer"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={safeLogPage >= totalLogPages}
                onClick={() => setLogPage((p) => Math.min(totalLogPages, p + 1))}
                className="px-3 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 font-bold cursor-pointer"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* DETAIL LOG MODAL                                                  */}
      {/* ================================================================= */}
      {selectedLog && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedLog(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono uppercase text-sky-300 font-bold">
                  Detail Audit Log — {selectedLog.module || "SYSTEM"}
                </div>
                <h3 className="text-sm font-black font-mono mt-0.5">
                  {selectedLog.action}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Operator</div>
                  <div className="font-bold text-slate-900 mt-0.5">{selectedLog.operator}</div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Waktu (WIB)</div>
                  <div className="font-mono font-bold text-slate-900 mt-0.5">
                    {formatWibDateTime(selectedLog.timestamp)}
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-mono uppercase font-bold text-slate-500">
                    Payload Detail Mentah
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(selectedLog.details || "");
                      setCopiedLogId(true);
                      setTimeout(() => setCopiedLogId(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer"
                  >
                    {copiedLogId ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedLogId ? "Disalin" : "Salin JSON"}</span>
                  </button>
                </div>
                <pre className="p-3.5 rounded-xl bg-slate-950 text-emerald-300 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-words">
                  {(() => {
                    try {
                      return JSON.stringify(JSON.parse(selectedLog.details || "{}"), null, 2);
                    } catch {
                      return selectedLog.details || "-";
                    }
                  })()}
                </pre>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SAFE CONFIRMATION MODAL FOR QUICK MAINTENANCE TOGGLE              */}
      {/* ================================================================= */}
      {showMaintConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !togglingMaint && setShowMaintConfirm(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-black text-sm">
                <Power className="w-4 h-4 text-amber-400" />
                <span>Konfirmasi Kendali Mode Maintenance</span>
              </div>
              <button
                type="button"
                disabled={togglingMaint}
                onClick={() => setShowMaintConfirm(false)}
                className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700 leading-relaxed">
              {maintenanceConfig?.is_maintenance ? (
                <p>
                  Anda akan <strong>MEMATIKAN</strong> Mode Maintenance. Seluruh pengguna WMS akan kembali dapat login dan mengakses aplikasi seperti biasa.
                </p>
              ) : (
                <p>
                  Anda akan <strong>MENGAKTIFKAN</strong> Mode Maintenance sekarang. Pengguna selain Super Admin akan dialihkan ke layar Maintenance sampai Anda mematikannya kembali.
                </p>
              )}
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={togglingMaint}
                onClick={() => setShowMaintConfirm(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={togglingMaint}
                onClick={handleConfirmToggleMaintenance}
                className={`px-4 py-2 rounded-xl text-white text-xs font-black cursor-pointer ${
                  maintenanceConfig?.is_maintenance
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-rose-600 hover:bg-rose-700"
                }`}
              >
                {togglingMaint
                  ? "Memproses..."
                  : maintenanceConfig?.is_maintenance
                  ? "Ya, Matikan Maintenance"
                  : "Ya, Aktifkan Maintenance"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
