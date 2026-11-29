/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from "react";
import { 
  TrendingUp, 
  Search, 
  ArrowUpRight, 
  ArrowDownLeft, 
  Clock, 
  History,
  FileSpreadsheet,
  AlertCircle,
  Calendar,
  ChevronDown,
  Boxes,
  RefreshCw,
  Ship,
  Package,
  CheckCircle2,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  PieChart,
  LineChart,
  Sparkles,
  Flame,
  Activity
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { 
  MovementLedgerEntry, 
  SparePart, 
  InboundReceiving, 
  OutboundDispatch, 
  MaterialReturn, 
  TransactionType 
} from "../types.js";

// Helper Fritsch-Carlson monotone cubic spline untuk kurva grafik ledger SVG yang halus tanpa overshoot
function createLedgerMonotoneSpline(
  points: Array<{ x: number; y: number }>,
  closeBottom = false,
  bottomY = 205,
  minY = 20
): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;

  const n = points.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1].x - points[i].x);
    dy.push(points[i + 1].y - points[i].y);
    m.push(dx[i] === 0 ? 0 : dy[i] / dx[i]);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        tangents[i] = t * a * m[i];
        tangents[i + 1] = t * b * m[i];
      }
    }
  }

  let d = `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const segDx = dx[i] / 3;
    const cp1x = p1.x + segDx;
    const cp1y = Math.min(bottomY, Math.max(minY, p1.y + segDx * tangents[i]));
    const cp2x = p2.x - segDx;
    const cp2y = Math.min(bottomY, Math.max(minY, p2.y - segDx * tangents[i + 1]));
    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }

  if (closeBottom) {
    d += ` L ${points[n - 1].x.toFixed(1)},${bottomY} L ${points[0].x.toFixed(1)},${bottomY} Z`;
  }
  return d;
}

interface LedgerViewProps {
  movements: MovementLedgerEntry[];
  parts: SparePart[];
  receivingList?: InboundReceiving[];
  dispatchList?: OutboundDispatch[];
  materialReturns?: MaterialReturn[];
}

export default function LedgerView({ 
  movements, 
  parts, 
  receivingList = [], 
  dispatchList = [], 
  materialReturns = [] 
}: LedgerViewProps) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "in" | "out">("all");
  const [datePreset, setDatePreset] = useState<string>("ALL"); // "ALL" | "YYYY-MM" | "CUSTOM"
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Pagination states
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(25);

  // Motion Interactive Chart states
  const [chartPeriod, setChartPeriod] = useState<"DAILY" | "WEEKLY" | "MONTHLY">("DAILY");
  const [chartStyle, setChartStyle] = useState<"COMBO" | "LINE" | "PIE">("COMBO");
  const [chartMetric, setChartMetric] = useState<"BOTH" | "IN" | "OUT">("BOTH");
  const [pieMode, setPieMode] = useState<"RATIO" | "SOURCE">("RATIO");
  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);
  const [hoveredPieId, setHoveredPieId] = useState<string | null>(null);
  const [legendFocus, setLegendFocus] = useState<"ALL" | "IN" | "OUT">("ALL");

  // 1. Build a unified, comprehensive array of movements from all transactions (Inbound, Outbound, Returns, Adjustments)
  const allUnifiedMovements = useMemo(() => {
    const list: MovementLedgerEntry[] = [];
    const seenKeys = new Set<string>();

    // A. Explicit / Stored Ledger Movements
    (movements || []).forEach((m, idx) => {
      if (!m) return;
      const key = `${m.transaction_type}_${m.reference_number}_${m.spare_part_id || m.part_number || idx}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        list.push({ ...m });
      }
    });

    // B. Inbound Receiving Transactions (Barang Masuk / Inbound)
    (receivingList || []).forEach((rec) => {
      if (!rec || !Array.isArray(rec.items)) return;
      const recDate = (rec.received_date || (rec as any).completion_date || rec.created_at || new Date().toISOString()).trim();
      const recVessel = rec.vessel_name || (rec.items[0] && (rec.items[0] as any).vessel_name) || "";
      const refCode = rec.purchase_order_num || rec.delivery_note_num || rec.spk_number || `PO-${rec.id}`;

      rec.items.forEach((item, itemIdx) => {
        if (!item) return;
        const qty = Number(item.qty_received ?? item.qty_ordered ?? 1);
        if (qty <= 0) return;

        const partId = item.spare_part_id || `part-${item.part_number || itemIdx}`;
        const key = `INBOUND_${refCode}_${partId}_${itemIdx}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          const matchedPart = parts.find(p => p.id === partId || (p.part_number && p.part_number === item.part_number));
          
          list.push({
            id: `rec-mvt-${rec.id}-${itemIdx}`,
            transaction_type: TransactionType.RECEIVING,
            spare_part_id: matchedPart?.id || partId,
            spare_part_name: item.spare_part_name || matchedPart?.part_name || "Suku Cadang",
            part_number: item.part_number || matchedPart?.part_number || "-",
            vessel_name: (item as any).vessel_name || recVessel || "Gudang Utama",
            qty_in: qty,
            qty_out: 0,
            before_stock: 0,
            after_stock: matchedPart?.current_stock !== undefined ? matchedPart.current_stock : qty,
            reference_number: refCode,
            remarks: `Inbound PO | Vendor: ${rec.vendor_name || '-'} | DN: ${rec.delivery_note_num || '-'}${recVessel ? ` | Kapal: ${recVessel}` : ''} | Status: ${rec.status || 'ACCEPTED'}`,
            transaction_date: recDate,
            created_by: rec.received_by || rec.created_by || "Petugas Gudang"
          });
        }
      });
    });

    // C. Outbound Dispatch Transactions (Barang Keluar / Outbound TUG 8)
    (dispatchList || []).forEach((dsp) => {
      if (!dsp || !Array.isArray(dsp.items)) return;
      const dspDate = (dsp.dispatch_date || dsp.created_at || new Date().toISOString()).trim();
      const refCode = dsp.tug8_number || dsp.bon_pengeluaran_number || dsp.dispatch_number || dsp.surat_jalan_number || `TUG8-${dsp.id}`;

      dsp.items.forEach((item, itemIdx) => {
        if (!item) return;
        const qty = Number(item.qty_dispatched ?? (item as any).qty ?? item.qty_requested ?? 1);
        if (qty <= 0) return;

        const partId = item.spare_part_id || `part-${item.part_number || itemIdx}`;
        const key = `OUTBOUND_${refCode}_${partId}_${itemIdx}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          const matchedPart = parts.find(p => p.id === partId || (p.part_number && p.part_number === item.part_number));
          
          list.push({
            id: `dsp-mvt-${dsp.id}-${itemIdx}`,
            transaction_type: TransactionType.DISPATCH,
            spare_part_id: matchedPart?.id || partId,
            spare_part_name: item.spare_part_name || (item as any).part_name || matchedPart?.part_name || "Suku Cadang",
            part_number: item.part_number || matchedPart?.part_number || "-",
            vessel_name: dsp.vessel_name || "-",
            qty_in: 0,
            qty_out: qty,
            before_stock: qty,
            after_stock: matchedPart?.current_stock !== undefined ? matchedPart.current_stock : 0,
            reference_number: refCode,
            remarks: `Outbound TUG 8 | Kapal: ${dsp.vessel_name || '-'} | Tujuan: ${dsp.delivery_destination || dsp.destination_port || 'Pelabuhan'} | Status: ${dsp.status || 'Completed'}`,
            transaction_date: dspDate,
            created_by: dsp.created_by || "Staff Gudang"
          });
        }
      });
    });

    // D. Material Returns Transactions (TUG 10 / Pengembalian Barang)
    (materialReturns || []).forEach((ret) => {
      if (!ret || !Array.isArray(ret.items)) return;
      const retDate = (ret.return_date || ret.created_at || new Date().toISOString()).trim();
      const refCode = ret.return_number || `TUG10-${ret.id}`;

      ret.items.forEach((item, itemIdx) => {
        if (!item) return;
        const qty = Number(item.qty_returned || 1);
        if (qty <= 0) return;

        const partId = item.spare_part_id || `part-${item.part_number || itemIdx}`;
        const key = `RETURN_${refCode}_${partId}_${itemIdx}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          const matchedPart = parts.find(p => p.id === partId || (p.part_number && p.part_number === item.part_number));
          
          list.push({
            id: `ret-mvt-${ret.id}-${itemIdx}`,
            transaction_type: TransactionType.STOCK_ADJUSTMENT,
            spare_part_id: matchedPart?.id || partId,
            spare_part_name: item.spare_part_name || matchedPart?.part_name || "Suku Cadang Retur",
            part_number: item.part_number || matchedPart?.part_number || "-",
            vessel_name: ret.vessel_name || "-",
            qty_in: qty,
            qty_out: 0,
            before_stock: 0,
            after_stock: matchedPart?.current_stock !== undefined ? matchedPart.current_stock : qty,
            reference_number: refCode,
            remarks: `Pengembalian TUG 10 | Kapal: ${ret.vessel_name || '-'} | Alasan: ${item.return_reason || ret.remarks || 'Sisa Pekerjaan'}`,
            transaction_date: retDate,
            created_by: ret.created_by || "Chief Engineer"
          });
        }
      });
    });

    // Sort descending by transaction_date (most recent first)
    return list.sort((a, b) => new Date(b.transaction_date).getTime() - new Date(a.transaction_date).getTime());
  }, [movements, parts, receivingList, dispatchList, materialReturns]);

  // Extract all available months dynamically from movements list
  const availableMonths = useMemo(() => {
    const monthMap = new Map<string, number>();
    allUnifiedMovements.forEach(m => {
      if (!m) return;
      const d = (m.transaction_date || "").trim();
      if (d.length >= 7) {
        const ym = d.substring(0, 7); // "YYYY-MM"
        if (/^\d{4}-\d{2}/.test(ym)) {
          monthMap.set(ym, (monthMap.get(ym) || 0) + 1);
        }
      }
    });
    return Array.from(monthMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [allUnifiedMovements]);

  const formatMonthName = (ym: string) => {
    try {
      const [year, month] = ym.split("-");
      const monthNames = [
        "Januari", "Februari", "Maret", "April", "Mei", "Juni",
        "Juli", "Agustus", "September", "Oktober", "November", "Desember"
      ];
      const mIdx = parseInt(month, 10) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        return `${monthNames[mIdx]} ${year}`;
      }
      return ym;
    } catch {
      return ym;
    }
  };

  // Filtered movements based on search, type, and date range
  const filteredMovements = useMemo(() => {
    return allUnifiedMovements.filter((m) => {
      // 1. Date Filter
      const txDate = (m.transaction_date || "").trim().split("T")[0];
      if (datePreset !== "ALL" && datePreset !== "CUSTOM") {
        if (!txDate.startsWith(datePreset)) return false;
      }
      if (startDate && txDate && txDate < startDate) return false;
      if (endDate && txDate && txDate > endDate) return false;

      // 2. Type Filter
      const qtyVal = m.qty_in > 0 ? m.qty_in : -m.qty_out;
      const matchesType = 
        typeFilter === "all" || 
        (typeFilter === "in" && qtyVal > 0) ||
        (typeFilter === "out" && qtyVal < 0);
      if (!matchesType) return false;

      // 3. Search Filter
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const prt = parts.find((p) => p.id === m.spare_part_id);
      const prtName = (prt ? prt.part_name : m.spare_part_name || "").toLowerCase();
      const prtNum = (prt ? prt.part_number : m.part_number || "").toLowerCase();
      const refNum = (m.reference_number || "").toLowerCase();
      const creator = (m.created_by || "").toLowerCase();
      const remarks = (m.remarks || "").toLowerCase();
      const vessel = (m.vessel_name || "").toLowerCase();

      return (
        prtName.includes(q) ||
        prtNum.includes(q) ||
        refNum.includes(q) ||
        creator.includes(q) ||
        remarks.includes(q) ||
        vessel.includes(q)
      );
    });
  }, [allUnifiedMovements, parts, search, typeFilter, datePreset, startDate, endDate]);

  // Reset pagination on filter change
  useEffect(() => {
    setCurrentPage(1);
    setHoveredChartIdx(null);
    setHoveredPieId(null);
  }, [search, typeFilter, datePreset, startDate, endDate]);

  useEffect(() => {
    setHoveredChartIdx(null);
    setHoveredPieId(null);
  }, [chartPeriod, chartStyle, chartMetric, pieMode]);

  // Overall Statistics for KPI Cards
  const stats = useMemo(() => {
    let inCount = 0;
    let outCount = 0;
    let inQty = 0;
    let outQty = 0;

    filteredMovements.forEach((m) => {
      if (m.qty_in > 0) {
        inCount++;
        inQty += m.qty_in;
      }
      if (m.qty_out > 0) {
        outCount++;
        outQty += m.qty_out;
      }
    });

    return {
      totalTransactions: filteredMovements.length,
      inCount,
      outCount,
      inQty,
      outQty,
      netDelta: inQty - outQty
    };
  }, [filteredMovements]);

  // Chart Data Aggregation (Harian / Mingguan / Bulanan) from filteredMovements
  const chartData = useMemo(() => {
    const shortMonths = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    const fullMonths = [
      "Januari", "Februari", "Maret", "April", "Mei", "Juni",
      "Juli", "Agustus", "September", "Oktober", "November", "Desember"
    ];

    const buckets = new Map<string, {
      dateKey: string;
      dateLabel: string;
      fullLabel: string;
      inQty: number;
      outQty: number;
      txCount: number;
    }>();

    filteredMovements.forEach((m) => {
      const rawDate = (m.transaction_date || "").trim().split("T")[0].split(" ")[0];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return;

      const [yrStr, moStr, dyStr] = rawDate.split("-");
      const yr = parseInt(yrStr, 10);
      const mo = parseInt(moStr, 10);
      const dy = parseInt(dyStr, 10);
      if (Number.isNaN(yr) || Number.isNaN(mo) || Number.isNaN(dy)) return;

      const dt = new Date(yr, mo - 1, dy);
      if (Number.isNaN(dt.getTime())) return;

      let dateKey = "";
      let dateLabel = "";
      let fullLabel = "";

      if (chartPeriod === "DAILY") {
        dateKey = rawDate;
        dateLabel = `${dy} ${shortMonths[mo - 1] || moStr}`;
        fullLabel = `${dy} ${shortMonths[mo - 1] || moStr} ${yr}`;
      } else if (chartPeriod === "WEEKLY") {
        const day = dt.getDay();
        const diffToMonday = day === 0 ? -6 : 1 - day;
        const mon = new Date(yr, mo - 1, dy + diffToMonday);
        const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);

        const mYr = mon.getFullYear();
        const mMo = String(mon.getMonth() + 1).padStart(2, "0");
        const mDy = String(mon.getDate()).padStart(2, "0");
        dateKey = `${mYr}-${mMo}-${mDy}`;

        const monShort = shortMonths[mon.getMonth()] || mMo;
        const sunShort = shortMonths[sun.getMonth()] || String(sun.getMonth() + 1);
        dateLabel = mon.getMonth() === sun.getMonth()
          ? `${mon.getDate()}–${sun.getDate()} ${monShort}`
          : `${mon.getDate()} ${monShort}–${sun.getDate()} ${sunShort}`;
        fullLabel = `Minggu ${mon.getDate()} ${monShort} – ${sun.getDate()} ${sunShort} ${sun.getFullYear()}`;
      } else {
        dateKey = `${yrStr}-${moStr}`;
        const mIdx = mo - 1;
        dateLabel = `${shortMonths[mIdx] || moStr} ${yrStr.slice(-2)}`;
        fullLabel = `${fullMonths[mIdx] || moStr} ${yrStr}`;
      }

      const existing = buckets.get(dateKey) || {
        dateKey,
        dateLabel,
        fullLabel,
        inQty: 0,
        outQty: 0,
        txCount: 0
      };

      existing.inQty += m.qty_in > 0 ? m.qty_in : 0;
      existing.outQty += m.qty_out > 0 ? m.qty_out : 0;
      existing.txCount += 1;
      buckets.set(dateKey, existing);
    });

    const sorted = Array.from(buckets.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    const maxSlice = chartPeriod === "DAILY" ? 14 : 12;
    return sorted.slice(-maxSlice);
  }, [filteredMovements, chartPeriod]);

  // Dynamic Y-axis Scale based on chartMetric
  const maxChartVal = useMemo(() => {
    let rawMax = 0;
    chartData.forEach((d) => {
      if (chartMetric === "IN") {
        rawMax = Math.max(rawMax, d.inQty);
      } else if (chartMetric === "OUT") {
        rawMax = Math.max(rawMax, d.outQty);
      } else {
        rawMax = Math.max(rawMax, d.inQty, d.outQty);
      }
    });
    return Math.max(10, Math.ceil(rawMax * 1.15));
  }, [chartData, chartMetric]);

  // Chart Period Summary Metrics
  const chartSummary = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let peakVal = 0;
    let peakLabel = "-";

    chartData.forEach((d) => {
      totalIn += d.inQty;
      totalOut += d.outQty;
      const metricVal = chartMetric === "IN" ? d.inQty : chartMetric === "OUT" ? d.outQty : d.inQty + d.outQty;
      if (metricVal >= peakVal && metricVal > 0) {
        peakVal = metricVal;
        peakLabel = d.dateLabel;
      }
    });

    if (peakVal === 0 && chartData.length > 0) {
      peakLabel = chartData[chartData.length - 1].dateLabel;
    }

    return {
      totalIn,
      totalOut,
      netDelta: totalIn - totalOut,
      peakLabel,
      peakVal,
      activeCount: chartData.length
    };
  }, [chartData, chartMetric]);

  // Pie / Donut Chart Slice Data (Proporsi Masuk vs Keluar or Sumber Transaksi)
  const pieSlices = useMemo(() => {
    const rawSlices: Array<{
      id: string;
      label: string;
      shortLabel: string;
      value: number;
      color: string;
      strokeClass: string;
      badgeClass: string;
      barClass: string;
      dotClass: string;
    }> = [];

    if (pieMode === "RATIO") {
      rawSlices.push(
        {
          id: "IN",
          label: "Barang Masuk (Inbound)",
          shortLabel: "Masuk",
          value: chartSummary.totalIn,
          color: "#10b981",
          strokeClass: "stroke-emerald-500",
          badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
          barClass: "bg-gradient-to-r from-emerald-600 to-teal-400",
          dotClass: "bg-emerald-500"
        },
        {
          id: "OUT",
          label: "Barang Keluar (Outbound)",
          shortLabel: "Keluar",
          value: chartSummary.totalOut,
          color: "#f43f5e",
          strokeClass: "stroke-rose-500",
          badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
          barClass: "bg-gradient-to-r from-rose-600 to-pink-400",
          dotClass: "bg-rose-500"
        }
      );
    } else {
      let poIn = 0;
      let tug10In = 0;
      let tug8Out = 0;

      filteredMovements.forEach((m) => {
        if (m.qty_in > 0) {
          const remarksLower = (m.remarks || "").toLowerCase();
          const isReturn =
            m.transaction_type === TransactionType.STOCK_ADJUSTMENT ||
            remarksLower.includes("tug 10") ||
            remarksLower.includes("pengembalian");
          if (isReturn) {
            tug10In += m.qty_in;
          } else {
            poIn += m.qty_in;
          }
        }
        if (m.qty_out > 0) {
          tug8Out += m.qty_out;
        }
      });

      rawSlices.push(
        {
          id: "PO",
          label: "Inbound PO / Receiving",
          shortLabel: "Inbound PO",
          value: poIn,
          color: "#10b981",
          strokeClass: "stroke-emerald-500",
          badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
          barClass: "bg-gradient-to-r from-emerald-600 to-teal-400",
          dotClass: "bg-emerald-500"
        },
        {
          id: "RETURN",
          label: "Pengembalian (TUG 10)",
          shortLabel: "Retur TUG 10",
          value: tug10In,
          color: "#0ea5e9",
          strokeClass: "stroke-sky-500",
          badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
          barClass: "bg-gradient-to-r from-sky-600 to-cyan-400",
          dotClass: "bg-sky-500"
        },
        {
          id: "DISPATCH",
          label: "Outbound Dispatch (TUG 8)",
          shortLabel: "Outbound TUG 8",
          value: tug8Out,
          color: "#f43f5e",
          strokeClass: "stroke-rose-500",
          badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
          barClass: "bg-gradient-to-r from-rose-600 to-pink-400",
          dotClass: "bg-rose-500"
        }
      );
    }

    const total = rawSlices.reduce((sum, s) => sum + s.value, 0);
    const slices = rawSlices.map((s) => ({
      ...s,
      pct: total > 0 ? (s.value / total) * 100 : 0
    }));

    return { slices, total };
  }, [pieMode, chartSummary.totalIn, chartSummary.totalOut, filteredMovements]);

  // Pagination calculation
  const totalPages = Math.max(1, Math.ceil(filteredMovements.length / itemsPerPage));
  const paginatedMovements = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredMovements.slice(start, start + itemsPerPage);
  }, [filteredMovements, currentPage, itemsPerPage]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(text);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  return (
    <div className="flex-1 flex flex-col p-4 sm:p-6 gap-5 overflow-y-auto font-sans bg-slate-50 min-h-0 selection:bg-blue-100">
      
      {/* Module Title Header */}
      <div className="shrink-0 no-print flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
        <div>
          <div className="flex items-center gap-2 text-[10.5px] font-mono uppercase text-slate-400 font-bold mb-0.5">
            <span>Inventory System</span>
            <span>/</span>
            <span className="text-blue-600 font-bold">Audit Trail</span>
          </div>
          <h1 className="text-lg sm:text-xl font-black font-mono tracking-tight text-slate-900 uppercase flex items-center gap-2.5">
            <History className="w-5 h-5 text-blue-600" />
            <span>Dynamic Stock Ledger Trail</span>
          </h1>
          <p className="text-xs text-slate-500 font-sans mt-0.5 max-w-2xl">
            Catatan log audit kriptografis berkelanjutan dari seluruh pergerakan penerimaan fisik barang (Inbound PO), pengeluaran kapal (Outbound TUG 8), serta retur gudang (TUG 10).
          </p>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 shrink-0 no-print">
        {/* Total Transaksi */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Boxes className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold block truncate">
              Total Transaksi
            </span>
            <span className="text-base font-black text-slate-900 font-mono">
              {stats.totalTransactions.toLocaleString()}
            </span>
            <span className="text-[10px] text-slate-400 font-mono block">
              Pergerakan tercatat
            </span>
          </div>
        </div>

        {/* Total Inbound */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
            <ArrowDownLeft className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-mono uppercase text-emerald-700 font-bold block truncate">
              Inbound (Barang Masuk)
            </span>
            <span className="text-base font-black text-emerald-700 font-mono">
              +{stats.inQty.toLocaleString()} <span className="text-xs font-normal text-emerald-600">Unit</span>
            </span>
            <span className="text-[10px] text-emerald-600 font-mono block truncate">
              {stats.inCount}x Penerimaan PO
            </span>
          </div>
        </div>

        {/* Total Outbound */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
            <ArrowUpRight className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-mono uppercase text-rose-700 font-bold block truncate">
              Outbound (Barang Keluar)
            </span>
            <span className="text-base font-black text-rose-700 font-mono">
              -{stats.outQty.toLocaleString()} <span className="text-xs font-normal text-rose-600">Unit</span>
            </span>
            <span className="text-[10px] text-rose-600 font-mono block truncate">
              {stats.outCount}x Dispatch TUG 8
            </span>
          </div>
        </div>

        {/* Net Movement */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-mono uppercase text-blue-700 font-bold block truncate">
              Net Perputaran Stok
            </span>
            <span className={`text-base font-black font-mono ${stats.netDelta >= 0 ? "text-blue-700" : "text-amber-700"}`}>
              {stats.netDelta >= 0 ? `+${stats.netDelta.toLocaleString()}` : stats.netDelta.toLocaleString()} <span className="text-xs font-normal text-slate-500">Unit</span>
            </span>
            <span className="text-[10px] text-slate-400 font-mono block truncate">
              Selisih Inbound vs Outbound
            </span>
          </div>
        </div>
      </div>

      {/* Filter and Period Selection Bar */}
      <section className="bg-white border border-slate-200 p-4 sm:p-5 rounded-2xl shadow-2xs flex flex-col gap-3.5 shrink-0 no-print">
        
        {/* Row 1: Search & Movement Type Pills */}
        <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          
          {/* Search bar */}
          <div className="relative flex-1 max-w-xl">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Cari nama suku cadang, part number, No. PO, No. TUG 8, kapal, atau petugas..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-slate-50 border border-slate-300 rounded-xl text-xs pl-10 pr-4 py-2.5 w-full focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-sans shadow-2xs transition-colors"
            />
          </div>

          {/* Filtering dropdowns / pills */}
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 self-start sm:self-center font-mono text-xs">
            <button
              type="button"
              onClick={() => setTypeFilter("all")}
              className={`px-3 py-1.5 font-bold rounded-lg uppercase transition-all cursor-pointer ${
                typeFilter === "all" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-900"
              }`}
            >
              All Movements ({allUnifiedMovements.length})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter("in")}
              className={`px-3 py-1.5 font-bold rounded-lg uppercase transition-all cursor-pointer flex items-center gap-1.5 ${
                typeFilter === "in" ? "bg-white text-emerald-700 shadow-xs" : "text-slate-500 hover:text-emerald-700"
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600" />
              <span>Inbound (+)</span>
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter("out")}
              className={`px-3 py-1.5 font-bold rounded-lg uppercase transition-all cursor-pointer flex items-center gap-1.5 ${
                typeFilter === "out" ? "bg-white text-rose-700 shadow-xs" : "text-slate-500 hover:text-rose-700"
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5 text-rose-600" />
              <span>Outbound (-)</span>
            </button>
          </div>

        </div>

        {/* Row 2: Periode Bulan & Tahun + Custom Date Picker (Matches Image 2 exactly) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mr-1 text-[10px] font-extrabold font-mono">
                <Calendar className="w-3.5 h-3.5 text-emerald-600" /> PERIODE BULAN & TAHUN:
              </span>

              <div className="relative flex items-center">
                <select
                  value={datePreset}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDatePreset(val);
                    if (val !== "CUSTOM") {
                      setStartDate("");
                      setEndDate("");
                    }
                  }}
                  className="bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold font-sans rounded-lg pl-3 pr-8 py-1.5 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all cursor-pointer appearance-none"
                  title="Pilih Bulan & Tahun Periode Pergerakan Stok"
                >
                  <option value="ALL">Semua Periode ({allUnifiedMovements.length} Data)</option>
                  {availableMonths.map(([ym, count]) => (
                    <option key={ym} value={ym}>
                      {formatMonthName(ym)} ({count} Data)
                    </option>
                  ))}
                  {datePreset === "CUSTOM" && (
                    <option value="CUSTOM">Rentang Tanggal Kustom</option>
                  )}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400">
                  <ChevronDown className="w-3.5 h-3.5" />
                </div>
              </div>
            </div>

            {/* Date Range Inputs */}
            <div className="flex items-center gap-1.5 ml-1 bg-slate-50 p-1 rounded-lg border border-slate-200">
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setDatePreset("CUSTOM");
                }}
                className="bg-white border border-slate-200 rounded px-2 py-1 text-[11px] font-mono font-semibold text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                title="Tanggal Pergerakan Stok Dari"
              />
              <span className="text-[11px] font-mono text-slate-400 font-bold">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setDatePreset("CUSTOM");
                }}
                className="bg-white border border-slate-200 rounded px-2 py-1 text-[11px] font-mono font-semibold text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                title="Tanggal Pergerakan Stok Sampai"
              />
            </div>

            {(datePreset !== "ALL" || startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setDatePreset("ALL");
                  setStartDate("");
                  setEndDate("");
                }}
                className="text-[10.5px] font-mono font-bold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-1 rounded-md transition-colors cursor-pointer"
                title="Reset Filter Tanggal"
              >
                ✕ Reset
              </button>
            )}
          </div>

          {/* Real-time counter pill */}
          <div className="text-[10.5px] text-slate-500 font-mono tracking-wider font-extrabold uppercase flex items-center gap-2">
            <Boxes className="w-3.5 h-3.5 text-blue-600" />
            <span>Menampilkan <strong className="text-slate-900 font-black">{filteredMovements.length}</strong> dari {allUnifiedMovements.length} Transaksi Stok</span>
          </div>
        </div>

      </section>

      {/* Interactive Motion Trend Chart: Barang Masuk vs Keluar */}
      <section className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5 relative shrink-0 no-print">

        {/* Subtle Decorative Ambient Glow */}
        <div className="absolute inset-0 rounded-3xl overflow-hidden pointer-events-none">
          <div className="absolute -top-24 -right-24 w-80 h-80 bg-gradient-to-br from-emerald-100/50 via-blue-100/35 to-rose-100/45 rounded-full blur-3xl" />
        </div>

        {/* Chart Header & Sliding Motion Switchers */}
        <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 to-blue-600 text-white flex items-center justify-center shadow-sm shadow-emerald-500/25 shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-black uppercase tracking-wider text-slate-900 font-mono">
                  Grafik Tren Pergerakan Barang Masuk vs Keluar {chartPeriod === "MONTHLY" ? "Bulanan" : chartPeriod === "WEEKLY" ? "Mingguan" : "Harian"}
                </h2>
                {chartData.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 px-2 py-0.5 rounded-full">
                    <Sparkles className="w-2.5 h-2.5 text-emerald-500" />
                    {chartData.length} {chartPeriod === "MONTHLY" ? "Bulan Aktif" : chartPeriod === "WEEKLY" ? "Minggu Aktif" : "Hari Aktif"}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Diagram garis (Line) tren waktu dan diagram lingkaran (Pie) komposisi Inbound (hijau) vs Outbound (merah rose) sesuai filter audit.
              </p>
            </div>
          </div>

          {/* 3 Motion Sliding Controls: Period, Visual Style, Metric */}
          <div className="flex flex-wrap items-center gap-2 self-start xl:self-auto">
            {/* Period Switcher: Harian / Mingguan / Bulanan */}
            <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl text-xs font-mono font-bold border border-slate-200/60">
              {(["DAILY", "WEEKLY", "MONTHLY"] as const).map((period) => {
                const isActive = chartPeriod === period;
                const label = period === "DAILY" ? "Harian" : period === "WEEKLY" ? "Mingguan" : "Bulanan";
                return (
                  <button
                    key={period}
                    type="button"
                    onClick={() => setChartPeriod(period)}
                    className={`relative px-2.5 py-1 rounded-lg transition-colors cursor-pointer flex items-center ${
                      isActive ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="ledgerChartPeriodPill"
                        className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/80"
                        transition={{ type: "spring", stiffness: 420, damping: 30 }}
                      />
                    )}
                    <span className="relative z-10">{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Style Switcher: Line + Pie / Line / Pie */}
            <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl text-xs font-mono font-bold border border-slate-200/60">
              <button
                type="button"
                onClick={() => setChartStyle("COMBO")}
                className={`relative px-2.5 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  chartStyle === "COMBO" ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
                }`}
                title="Tampilkan Diagram Line dan Pie secara berdampingan"
              >
                {chartStyle === "COMBO" && (
                  <motion.div
                    layoutId="ledgerChartStylePill"
                    className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/80"
                    transition={{ type: "spring", stiffness: 420, damping: 30 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  <span>Line + Pie</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => setChartStyle("LINE")}
                className={`relative px-2.5 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  chartStyle === "LINE" ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
                }`}
                title="Tampilan Fokus Diagram Line"
              >
                {chartStyle === "LINE" && (
                  <motion.div
                    layoutId="ledgerChartStylePill"
                    className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/80"
                    transition={{ type: "spring", stiffness: 420, damping: 30 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <LineChart className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Line</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => setChartStyle("PIE")}
                className={`relative px-2.5 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  chartStyle === "PIE" ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
                }`}
                title="Tampilan Fokus Diagram Pie"
              >
                {chartStyle === "PIE" && (
                  <motion.div
                    layoutId="ledgerChartStylePill"
                    className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/80"
                    transition={{ type: "spring", stiffness: 420, damping: 30 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <PieChart className="w-3.5 h-3.5 text-rose-600" />
                  <span>Pie</span>
                </span>
              </button>
            </div>

            {/* Metric Switcher: Keduanya / Masuk / Keluar */}
            <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl text-xs font-mono font-bold border border-slate-200/60">
              {(["BOTH", "IN", "OUT"] as const).map((metric) => {
                const isActive = chartMetric === metric;
                const label = metric === "BOTH" ? "Keduanya" : metric === "IN" ? "Masuk" : "Keluar";
                return (
                  <button
                    key={metric}
                    type="button"
                    onClick={() => setChartMetric(metric)}
                    className={`relative px-2.5 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                      isActive ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="ledgerChartMetricPill"
                        className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/80"
                        transition={{ type: "spring", stiffness: 420, damping: 30 }}
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1.5">
                      {metric === "IN" && <span className="w-2 h-2 rounded-full bg-emerald-500" />}
                      {metric === "OUT" && <span className="w-2 h-2 rounded-full bg-rose-500" />}
                      <span>{label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="relative z-10 h-52 flex flex-col items-center justify-center text-center p-6 bg-slate-50 border border-dashed border-slate-200 rounded-2xl text-slate-400">
            <AlertCircle className="w-6 h-6 text-slate-300 mb-2" />
            <p className="text-xs font-medium">Belum ada data pergerakan stok untuk filter atau periode yang dipilih.</p>
          </div>
        ) : (
          <div className="relative z-10 space-y-4">

            {/* 4-Card Mini Highlight Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="bg-slate-50/80 border border-slate-200/70 rounded-2xl p-3 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 shadow-2xs">
                  <ArrowDownLeft className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-slate-400 uppercase font-bold truncate">Total Masuk (Grafik)</div>
                  <div className="text-base font-black font-mono text-emerald-700 leading-tight truncate">
                    +{chartSummary.totalIn.toLocaleString("id-ID")} <span className="text-[10px] text-slate-500 font-normal">Unit</span>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50/80 border border-slate-200/70 rounded-2xl p-3 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 shadow-2xs">
                  <ArrowUpRight className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-slate-400 uppercase font-bold truncate">Total Keluar (Grafik)</div>
                  <div className="text-base font-black font-mono text-rose-600 leading-tight truncate">
                    -{chartSummary.totalOut.toLocaleString("id-ID")} <span className="text-[10px] text-slate-500 font-normal">Unit</span>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50/80 border border-slate-200/70 rounded-2xl p-3 flex items-center gap-3">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-2xs ${
                  chartSummary.netDelta >= 0 ? "bg-blue-100 text-blue-700" : "bg-rose-100 text-rose-700"
                }`}>
                  <Activity className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-slate-400 uppercase font-bold truncate">Net Pergerakan</div>
                  <div className={`text-base font-black font-mono leading-tight truncate ${
                    chartSummary.netDelta >= 0 ? "text-blue-700" : "text-rose-700"
                  }`}>
                    {chartSummary.netDelta >= 0 ? "+" : ""}{chartSummary.netDelta.toLocaleString("id-ID")} <span className="text-[10px] text-slate-500 font-normal">Unit</span>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50/80 border border-slate-200/70 rounded-2xl p-3 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 shadow-2xs">
                  <Flame className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-slate-400 uppercase font-bold truncate">Puncak Aktivitas</div>
                  <div className="text-sm sm:text-base font-black font-mono text-slate-800 leading-tight truncate">
                    {chartSummary.peakLabel} <span className="text-[10px] text-amber-600 font-bold">({chartSummary.peakVal.toLocaleString("id-ID")} Unit)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Chart Visualization Stage: Dual Motion Line + Pie */}
            <div className={`pt-1 ${chartStyle === "COMBO" ? "grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch" : "w-full"}`}>

              {/* DIAGRAM GARIS (MOTION LINE CHART) */}
              {(chartStyle === "COMBO" || chartStyle === "LINE") && (() => {
                const width = 1000;
                const height = 260;
                const paddingLeft = 65;
                const paddingRight = 28;
                const paddingTop = 22;
                const paddingBottom = 46;
                const plotWidth = width - paddingLeft - paddingRight;
                const plotHeight = height - paddingTop - paddingBottom;
                const baselineY = paddingTop + plotHeight;
                const stepX = chartData.length > 1 ? plotWidth / (chartData.length - 1) : 0;

                const getPointX = (i: number) =>
                  chartData.length === 1 ? paddingLeft + plotWidth / 2 : paddingLeft + i * stepX;

                const inPoints = chartData.map((d, i) => ({
                  x: getPointX(i),
                  y: paddingTop + plotHeight * (1 - d.inQty / maxChartVal)
                }));

                const outPoints = chartData.map((d, i) => ({
                  x: getPointX(i),
                  y: paddingTop + plotHeight * (1 - d.outQty / maxChartVal)
                }));

                const inLinePath = createLedgerMonotoneSpline(inPoints, false, baselineY, paddingTop);
                const inAreaPath = createLedgerMonotoneSpline(inPoints, true, baselineY, paddingTop);
                const outLinePath = createLedgerMonotoneSpline(outPoints, false, baselineY, paddingTop);
                const outAreaPath = createLedgerMonotoneSpline(outPoints, true, baselineY, paddingTop);

                const hitWidth = chartData.length > 1 ? Math.max(30, stepX) : 80;
                const activeDatum = hoveredChartIdx !== null ? chartData[hoveredChartIdx] : null;
                const activeXPct = hoveredChartIdx !== null
                  ? Math.min(84, Math.max(16, (getPointX(hoveredChartIdx) / width) * 100))
                  : 50;

                return (
                  <div className={`${chartStyle === "COMBO" ? "xl:col-span-8" : "w-full"} bg-slate-50/50 border border-slate-200/70 rounded-2xl p-4 flex flex-col justify-between gap-3`}>
                    {/* Card Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-tr from-emerald-500 to-rose-500" />
                        <h3 className="text-xs font-black uppercase tracking-wider font-mono text-slate-800">
                          Diagram Garis (Tren Pergerakan)
                        </h3>
                      </div>
                      <span className="text-[10px] font-mono font-bold text-slate-500 bg-white border border-slate-200/80 px-2.5 py-0.5 rounded-full">
                        {chartPeriod === "MONTHLY" ? "Agregasi Bulanan" : chartPeriod === "WEEKLY" ? "Agregasi Mingguan" : "Agregasi Harian"} | {chartData.length} Titik
                      </span>
                    </div>

                    {/* Responsive SVG Canvas */}
                    <div className="w-full relative h-64 sm:h-72">
                      {/* Floating HUD Tooltip */}
                      <AnimatePresence>
                        {activeDatum && (
                          <motion.div
                            initial={{ opacity: 0, y: -6, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -6, scale: 0.95 }}
                            transition={{ type: "spring", stiffness: 400, damping: 28 }}
                            style={{ left: `${activeXPct}%` }}
                            className="absolute -top-2 -translate-x-1/2 z-30 pointer-events-none bg-slate-900/95 backdrop-blur-md text-white text-[11px] font-mono px-3.5 py-2 rounded-xl shadow-xl border border-slate-700/80 whitespace-nowrap flex flex-col gap-0.5"
                          >
                            <div className="flex items-center justify-between gap-4 text-slate-200 font-bold text-[10.5px]">
                              <span>📅 {activeDatum.fullLabel}</span>
                              <span className="text-[9.5px] text-slate-400 font-normal">{activeDatum.txCount} transaksi</span>
                            </div>
                            <div className="flex items-center gap-3 text-[10.5px]">
                              <span className="text-emerald-300">
                                Masuk: <strong>+{activeDatum.inQty.toLocaleString("id-ID")}</strong>
                              </span>
                              <span className="text-rose-300">
                                Keluar: <strong>-{activeDatum.outQty.toLocaleString("id-ID")}</strong>
                              </span>
                              <span className={`font-bold ${activeDatum.inQty - activeDatum.outQty >= 0 ? "text-sky-300" : "text-rose-300"}`}>
                                Net: {activeDatum.inQty - activeDatum.outQty >= 0 ? "+" : ""}{(activeDatum.inQty - activeDatum.outQty).toLocaleString("id-ID")}
                              </span>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <svg
                        viewBox={`0 0 ${width} ${height}`}
                        className="w-full h-full overflow-visible"
                        preserveAspectRatio="none"
                      >
                        <defs>
                          <linearGradient id="ledgerInboundGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#10b981" stopOpacity="0.4" />
                            <stop offset="80%" stopColor="#14b8a6" stopOpacity="0.06" />
                            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0" />
                          </linearGradient>
                          <linearGradient id="ledgerOutboundGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.36" />
                            <stop offset="80%" stopColor="#fb7185" stopOpacity="0.06" />
                            <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
                          </linearGradient>
                        </defs>

                        {/* Horizontal Reference Grid Lines */}
                        {[0, 0.5, 1].map((pct, gIdx) => {
                          const y = paddingTop + plotHeight * (1 - pct);
                          return (
                            <g key={`ledger-grid-${gIdx}`}>
                              <line
                                x1={paddingLeft}
                                y1={y}
                                x2={width - paddingRight}
                                y2={y}
                                stroke={pct === 0 ? "#cbd5e1" : "#e2e8f0"}
                                strokeDasharray={pct === 0 ? "none" : "4 4"}
                                strokeWidth={pct === 0 ? "1.5" : "1"}
                              />
                              <text
                                x={paddingLeft - 10}
                                y={y + 3.5}
                                textAnchor="end"
                                className="text-[10px] font-mono fill-slate-400"
                              >
                                {Math.round(maxChartVal * pct).toLocaleString("id-ID")} Unit
                              </text>
                            </g>
                          );
                        })}

                        {/* Active Hover Vertical Cursor Guide Line */}
                        {hoveredChartIdx !== null && chartData[hoveredChartIdx] && (
                          <motion.line
                            animate={{ x1: getPointX(hoveredChartIdx), x2: getPointX(hoveredChartIdx) }}
                            transition={{ type: "spring", stiffness: 380, damping: 32 }}
                            y1={paddingTop}
                            y2={baselineY}
                            stroke="#64748b"
                            strokeWidth="1.5"
                            strokeDasharray="3 3"
                          />
                        )}

                        {/* Inbound Area & Monotone Line */}
                        {(chartMetric === "BOTH" || chartMetric === "IN") && (
                          <g opacity={legendFocus === "OUT" ? 0.2 : 1} className="transition-opacity duration-200">
                            {chartData.length > 1 && (
                              <>
                                <motion.path
                                  key={`ledger-in-area-${chartPeriod}-${chartMetric}-${chartData.length}`}
                                  d={inAreaPath}
                                  fill="url(#ledgerInboundGrad)"
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  transition={{ duration: 0.5 }}
                                />
                                <motion.path
                                  key={`ledger-in-line-${chartPeriod}-${chartMetric}-${chartData.length}`}
                                  d={inLinePath}
                                  fill="none"
                                  stroke="#059669"
                                  strokeWidth="3.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  initial={{ pathLength: 0 }}
                                  animate={{ pathLength: 1 }}
                                  transition={{ duration: 0.85, ease: "easeOut" }}
                                />
                              </>
                            )}
                            {inPoints.map((pt, pIdx) => {
                              const isActive = hoveredChartIdx === pIdx;
                              return (
                                <g key={`ledger-in-pt-${pIdx}`}>
                                  {isActive && (
                                    <motion.circle
                                      cx={pt.x}
                                      cy={pt.y}
                                      fill="#10b981"
                                      initial={{ r: 5, opacity: 0.55 }}
                                      animate={{ r: [5, 14], opacity: [0.55, 0] }}
                                      transition={{ repeat: Infinity, duration: 1.5, ease: "easeOut" }}
                                    />
                                  )}
                                  <motion.circle
                                    cx={pt.x}
                                    cy={pt.y}
                                    r={isActive ? 6 : 4}
                                    className="fill-white stroke-emerald-600"
                                    strokeWidth={isActive ? 3.5 : 2}
                                    transition={{ type: "spring", stiffness: 400, damping: 25 }}
                                  />
                                </g>
                              );
                            })}
                          </g>
                        )}

                        {/* Outbound Area & Monotone Line */}
                        {(chartMetric === "BOTH" || chartMetric === "OUT") && (
                          <g opacity={legendFocus === "IN" ? 0.2 : 1} className="transition-opacity duration-200">
                            {chartData.length > 1 && (
                              <>
                                <motion.path
                                  key={`ledger-out-area-${chartPeriod}-${chartMetric}-${chartData.length}`}
                                  d={outAreaPath}
                                  fill="url(#ledgerOutboundGrad)"
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  transition={{ duration: 0.5 }}
                                />
                                <motion.path
                                  key={`ledger-out-line-${chartPeriod}-${chartMetric}-${chartData.length}`}
                                  d={outLinePath}
                                  fill="none"
                                  stroke="#e11d48"
                                  strokeWidth="3.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  initial={{ pathLength: 0 }}
                                  animate={{ pathLength: 1 }}
                                  transition={{ duration: 0.85, ease: "easeOut", delay: 0.08 }}
                                />
                              </>
                            )}
                            {outPoints.map((pt, pIdx) => {
                              const isActive = hoveredChartIdx === pIdx;
                              return (
                                <g key={`ledger-out-pt-${pIdx}`}>
                                  {isActive && (
                                    <motion.circle
                                      cx={pt.x}
                                      cy={pt.y}
                                      fill="#f43f5e"
                                      initial={{ r: 5, opacity: 0.55 }}
                                      animate={{ r: [5, 14], opacity: [0.55, 0] }}
                                      transition={{ repeat: Infinity, duration: 1.5, ease: "easeOut", delay: 0.2 }}
                                    />
                                  )}
                                  <motion.circle
                                    cx={pt.x}
                                    cy={pt.y}
                                    r={isActive ? 6 : 4}
                                    className="fill-white stroke-rose-600"
                                    strokeWidth={isActive ? 3.5 : 2}
                                    transition={{ type: "spring", stiffness: 400, damping: 25 }}
                                  />
                                </g>
                              );
                            })}
                          </g>
                        )}

                        {/* Interactive Hit Zones */}
                        {chartData.map((_, idx) => (
                          <rect
                            key={`ledger-hit-${idx}`}
                            x={getPointX(idx) - hitWidth / 2}
                            y={paddingTop - 8}
                            width={hitWidth}
                            height={plotHeight + 35}
                            fill="transparent"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredChartIdx(idx)}
                            onMouseLeave={() => setHoveredChartIdx(null)}
                          />
                        ))}

                        {/* X-Axis Period Labels */}
                        {chartData.map((d, i) => (
                          <text
                            key={`ledger-xlab-${i}`}
                            x={getPointX(i)}
                            y={height - 12}
                            textAnchor="middle"
                            className={`text-[10px] font-mono cursor-pointer transition-all ${
                              hoveredChartIdx === i ? "fill-slate-900 font-extrabold" : "fill-slate-500 font-medium"
                            }`}
                            onMouseEnter={() => setHoveredChartIdx(i)}
                            onMouseLeave={() => setHoveredChartIdx(null)}
                          >
                            {d.dateLabel}
                          </text>
                        ))}
                      </svg>
                    </div>

                    {/* Interactive Focus Legend Footer */}
                    <div className="flex flex-wrap items-center justify-center gap-4 pt-3 text-xs font-mono border-t border-slate-200/70">
                      <button
                        type="button"
                        onMouseEnter={() => setLegendFocus("IN")}
                        onMouseLeave={() => setLegendFocus("ALL")}
                        onClick={() => setChartMetric(prev => prev === "IN" ? "BOTH" : "IN")}
                        className={`flex items-center gap-2 cursor-pointer transition-opacity px-2.5 py-1 rounded-xl hover:bg-white ${
                          legendFocus === "OUT" ? "opacity-30" : "opacity-100"
                        }`}
                        title="Sorot untuk fokus atau klik untuk memfilter Barang Masuk"
                      >
                        <span className="w-3 h-3 rounded-full bg-gradient-to-tr from-emerald-600 to-teal-400 shadow-2xs shadow-emerald-500/50" />
                        <span className="text-slate-800 font-bold">
                          Barang Masuk (+) <span className="text-emerald-600">({chartSummary.totalIn.toLocaleString("id-ID")} Unit)</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onMouseEnter={() => setLegendFocus("OUT")}
                        onMouseLeave={() => setLegendFocus("ALL")}
                        onClick={() => setChartMetric(prev => prev === "OUT" ? "BOTH" : "OUT")}
                        className={`flex items-center gap-2 cursor-pointer transition-opacity px-2.5 py-1 rounded-xl hover:bg-white ${
                          legendFocus === "IN" ? "opacity-30" : "opacity-100"
                        }`}
                        title="Sorot untuk fokus atau klik untuk memfilter Barang Keluar"
                      >
                        <span className="w-3 h-3 rounded-full bg-gradient-to-tr from-rose-600 to-pink-400 shadow-2xs shadow-rose-500/50" />
                        <span className="text-slate-800 font-bold">
                          Barang Keluar (-) <span className="text-rose-600">({chartSummary.totalOut.toLocaleString("id-ID")} Unit)</span>
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* DIAGRAM PIE / DONUT (KOMPOSISI PERGERAKAN STOK) */}
              {(chartStyle === "COMBO" || chartStyle === "PIE") && (() => {
                const radius = 76;
                const circumference = 2 * Math.PI * radius;
                const nonZeroSlices = pieSlices.slices.filter((s) => s.value > 0);
                const segmentGap = nonZeroSlices.length > 1 ? 3 : 0;

                let cumulativeOffset = 0;
                const renderedSlices = nonZeroSlices.map((slice) => {
                  const rawLength = pieSlices.total > 0 ? (slice.value / pieSlices.total) * circumference : 0;
                  const visibleLength = Math.max(0, rawLength - segmentGap);
                  const offset = cumulativeOffset;
                  cumulativeOffset += rawLength;
                  return {
                    ...slice,
                    visibleLength,
                    offset
                  };
                });

                const activeSlice = hoveredPieId
                  ? pieSlices.slices.find((s) => s.id === hoveredPieId) || null
                  : null;
                const topSlice = [...pieSlices.slices].sort((a, b) => b.value - a.value)[0];

                return (
                  <div className={`${chartStyle === "COMBO" ? "xl:col-span-4" : "w-full"} bg-slate-50/50 border border-slate-200/70 rounded-2xl p-4 flex flex-col justify-between gap-4`}>
                    {/* Pie Card Header + Mode Toggle */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <PieChart className="w-4 h-4 text-blue-600 shrink-0" />
                        <h3 className="text-xs font-black uppercase tracking-wider font-mono text-slate-800">
                          Diagram Pie (Komposisi)
                        </h3>
                      </div>

                      <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg text-[10.5px] font-mono font-bold border border-slate-200/80">
                        {(["RATIO", "SOURCE"] as const).map((mode) => {
                          const isActive = pieMode === mode;
                          const label = mode === "RATIO" ? "Proporsi" : "Sumber";
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => setPieMode(mode)}
                              className={`relative px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                                isActive ? "text-slate-900" : "text-slate-500 hover:text-slate-800"
                              }`}
                            >
                              {isActive && (
                                <motion.div
                                  layoutId="ledgerPieModePill"
                                  className="absolute inset-0 bg-white rounded-md shadow-2xs border border-slate-200/80"
                                  transition={{ type: "spring", stiffness: 420, damping: 30 }}
                                />
                              )}
                              <span className="relative z-10">{label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Pie Body (Side-by-side when focused PIE mode, stacked when COMBO) */}
                    <div className={chartStyle === "PIE" ? "grid grid-cols-1 md:grid-cols-12 items-center gap-6 py-2" : "flex flex-col gap-4"}>
                      {/* SVG Donut Ring */}
                      <div className={`${chartStyle === "PIE" ? "md:col-span-5" : ""} relative flex items-center justify-center`}>
                        <div className="relative w-44 h-44 sm:w-48 sm:h-48">
                          <svg viewBox="0 0 220 220" className="w-full h-full overflow-visible">
                            {/* Track Ring */}
                            <circle
                              cx="110"
                              cy="110"
                              r={radius}
                              fill="none"
                              stroke="#e2e8f0"
                              strokeWidth="22"
                            />
                            <g transform="rotate(-90 110 110)">
                              {renderedSlices.map((slice, sIdx) => {
                                const isHovered = hoveredPieId === slice.id;
                                return (
                                  <motion.circle
                                    key={`pie-${pieMode}-${slice.id}`}
                                    cx="110"
                                    cy="110"
                                    r={radius}
                                    fill="none"
                                    stroke={slice.color}
                                    strokeLinecap="butt"
                                    className="cursor-pointer"
                                    initial={{
                                      strokeDasharray: `0 ${circumference}`,
                                      strokeDashoffset: -slice.offset,
                                      strokeWidth: 22,
                                      opacity: 0.9
                                    }}
                                    animate={{
                                      strokeDasharray: `${slice.visibleLength} ${circumference}`,
                                      strokeDashoffset: -slice.offset,
                                      strokeWidth: isHovered ? 28 : 22,
                                      opacity: hoveredPieId && !isHovered ? 0.35 : 1
                                    }}
                                    transition={{
                                      strokeDasharray: { type: "spring", stiffness: 130, damping: 20, delay: sIdx * 0.08 },
                                      strokeDashoffset: { type: "spring", stiffness: 130, damping: 20 },
                                      strokeWidth: { type: "spring", stiffness: 360, damping: 24 },
                                      opacity: { duration: 0.2 }
                                    }}
                                    onMouseEnter={() => setHoveredPieId(slice.id)}
                                    onMouseLeave={() => setHoveredPieId(null)}
                                    onClick={() => {
                                      if (pieMode === "RATIO") {
                                        setChartMetric((prev) =>
                                          slice.id === "IN"
                                            ? (prev === "IN" ? "BOTH" : "IN")
                                            : (prev === "OUT" ? "BOTH" : "OUT")
                                        );
                                      }
                                    }}
                                  />
                                );
                              })}
                            </g>
                          </svg>

                          {/* Center Animated Readout */}
                          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-5">
                            <AnimatePresence mode="wait">
                              {activeSlice ? (
                                <motion.div
                                  key={`pie-center-${activeSlice.id}`}
                                  initial={{ opacity: 0, scale: 0.92 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.92 }}
                                  transition={{ duration: 0.16 }}
                                  className="flex flex-col items-center"
                                >
                                  <span className="text-[10px] font-mono font-bold uppercase text-slate-500">
                                    {activeSlice.shortLabel}
                                  </span>
                                  <span className="text-2xl font-black font-mono text-slate-900 leading-tight">
                                    {activeSlice.pct.toFixed(1)}%
                                  </span>
                                  <span className="text-[10px] font-mono font-bold text-slate-600 mt-0.5">
                                    {activeSlice.value.toLocaleString("id-ID")} Unit
                                  </span>
                                </motion.div>
                              ) : (
                                <motion.div
                                  key={`pie-center-total-${pieMode}`}
                                  initial={{ opacity: 0, scale: 0.92 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.92 }}
                                  transition={{ duration: 0.16 }}
                                  className="flex flex-col items-center"
                                >
                                  <span className="text-[9.5px] font-mono font-bold uppercase tracking-wider text-slate-400">
                                    TOTAL UNIT
                                  </span>
                                  <span className="text-xl font-black font-mono text-slate-900 leading-tight">
                                    {pieSlices.total.toLocaleString("id-ID")}
                                  </span>
                                  {topSlice && pieSlices.total > 0 && (
                                    <span className={`mt-1 text-[9.5px] font-mono font-bold px-2 py-0.5 rounded-full border ${topSlice.badgeClass}`}>
                                      {topSlice.shortLabel} {topSlice.pct.toFixed(0)}%
                                    </span>
                                  )}
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>
                      </div>

                      {/* Interactive Breakdown List */}
                      <div className={`${chartStyle === "PIE" ? "md:col-span-7" : ""} flex flex-col gap-2`}>
                        {pieSlices.slices.map((slice) => {
                          const isHovered = hoveredPieId === slice.id;
                          return (
                            <div
                              key={`pie-item-${slice.id}`}
                              onMouseEnter={() => setHoveredPieId(slice.id)}
                              onMouseLeave={() => setHoveredPieId(null)}
                              onClick={() => {
                                if (pieMode === "RATIO") {
                                  setChartMetric((prev) =>
                                    slice.id === "IN"
                                      ? (prev === "IN" ? "BOTH" : "IN")
                                      : (prev === "OUT" ? "BOTH" : "OUT")
                                  );
                                }
                              }}
                              className={`bg-white border rounded-xl px-3 py-2 transition-all cursor-pointer ${
                                isHovered
                                  ? "border-slate-300 shadow-xs scale-[1.01]"
                                  : "border-slate-200/80 hover:border-slate-300"
                              } ${hoveredPieId && !isHovered ? "opacity-55" : "opacity-100"}`}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs font-mono">
                                <span className="flex items-center gap-2 font-bold text-slate-800 min-w-0 truncate">
                                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${slice.dotClass}`} />
                                  <span className="truncate">{slice.label}</span>
                                </span>
                                <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-md border shrink-0 ${slice.badgeClass}`}>
                                  {slice.pct.toFixed(1)}%
                                </span>
                              </div>
                              <div className="mt-1.5 flex items-center justify-between gap-3">
                                <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                  <motion.div
                                    className={`h-full rounded-full ${slice.barClass}`}
                                    initial={{ width: 0 }}
                                    animate={{ width: `${Math.min(100, slice.pct)}%` }}
                                    transition={{ type: "spring", stiffness: 160, damping: 22 }}
                                  />
                                </div>
                                <span className="text-[11px] font-mono font-black text-slate-700 shrink-0">
                                  {slice.value.toLocaleString("id-ID")} Unit
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}

            </div>
          </div>
        )}

      </section>

      {/* Ledger Audit Table Container */}
      <section className="flex-1 bg-white border border-slate-200 rounded-2xl shadow-2xs flex flex-col overflow-hidden min-h-[400px]">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row justify-between sm:items-center gap-2">
          <div className="flex items-center gap-2 text-slate-800">
            <History className="w-4 h-4 text-blue-600" />
            <span className="text-xs font-black uppercase font-mono tracking-wider">
              Immutability check logs (Auditable transactions)
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono text-slate-500">
            <span>Tampilkan:</span>
            <select
              value={itemsPerPage}
              onChange={(e) => {
                setItemsPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <option value={10}>10 baris</option>
              <option value={25}>25 baris</option>
              <option value={50}>50 baris</option>
              <option value={100}>100 baris</option>
            </select>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {filteredMovements.length === 0 ? (
            <div className="p-16 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto shadow-inner">
                <Boxes className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold font-mono text-slate-700 uppercase">
                Tidak ada riwayat pergerakan stok
              </h3>
              <p className="text-xs text-slate-400 font-sans max-w-md mx-auto leading-relaxed">
                {search || datePreset !== "ALL" || startDate || endDate
                  ? "Tidak ditemukan data transaksi yang sesuai dengan filter pencarian dan periode tanggal yang dipilih."
                  : "Belum ada transaksi penerimaan (inbound) atau pengeluaran (outbound) yang terdaftar di sistem."}
              </p>
              {(search || datePreset !== "ALL" || startDate || endDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setDatePreset("ALL");
                    setStartDate("");
                    setEndDate("");
                    setTypeFilter("all");
                  }}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-mono font-bold cursor-pointer"
                >
                  Reset Semua Filter
                </button>
              )}
            </div>
          ) : (
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-100/75 border-b border-slate-200 text-[10.5px] font-mono font-extrabold uppercase text-slate-500 tracking-wider sticky top-0 z-10 backdrop-blur-xs">
                <tr>
                  <th className="px-4 py-3">Waktu (WIB)</th>
                  <th className="px-4 py-3">Suku Cadang & Item</th>
                  <th className="px-3 py-3 text-center">Arah</th>
                  <th className="px-4 py-3 text-right">Delta Qty</th>
                  <th className="px-4 py-3 text-right">Saldo Stok</th>
                  <th className="px-4 py-3">No. Referensi</th>
                  <th className="px-4 py-3">Armada / Kapal</th>
                  <th className="px-4 py-3">Petugas</th>
                  <th className="px-5 py-3">Keterangan / Rincian Transaksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                {paginatedMovements.map((move) => {
                  const correlatedPart = parts.find(p => p.id === move.spare_part_id || (p.part_number && p.part_number === move.part_number));
                  const qtyVal = move.qty_in > 0 ? move.qty_in : -move.qty_out;
                  const isPositive = qtyVal > 0;
                  const partName = correlatedPart ? correlatedPart.part_name : (move.spare_part_name || "Suku Cadang");
                  const partNum = correlatedPart ? correlatedPart.part_number : (move.part_number || "-");
                  const partSku = correlatedPart ? correlatedPart.sku : "-";
                  const partUnit = correlatedPart ? correlatedPart.unit : "PCS";

                  return (
                    <tr key={move.id} className="hover:bg-slate-50/90 transition-colors">
                      
                      {/* Timestamp */}
                      <td className="px-4 py-3 font-mono text-slate-500 text-[11px] whitespace-nowrap">
                        <div className="font-bold text-slate-800">
                          {new Date(move.transaction_date).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {new Date(move.transaction_date).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} WIB
                        </div>
                      </td>

                      {/* Spare Name & Details */}
                      <td className="px-4 py-3 min-w-[200px] max-w-xs">
                        <div className="font-bold text-slate-900 leading-snug">
                          {partName}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                          <span className="text-[9.5px] bg-slate-100 text-slate-600 px-1.5 py-0.5 font-mono rounded font-medium border border-slate-200">
                            PN: {partNum}
                          </span>
                          {partSku !== "-" && (
                            <span className="text-[9.5px] bg-blue-50 text-blue-700 px-1.5 py-0.5 font-mono rounded font-medium border border-blue-200/50">
                              {partSku}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Direction Icon Badge */}
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black font-mono uppercase inline-flex items-center gap-1 border shadow-2xs ${
                          isPositive 
                            ? "bg-emerald-50 text-emerald-700 border-emerald-300" 
                            : "bg-rose-50 text-rose-700 border-rose-300"
                        }`}>
                          {isPositive ? (
                            <>
                              <ArrowDownLeft className="w-3 h-3 text-emerald-600 shrink-0" />
                              INBOUND (+)
                            </>
                          ) : (
                            <>
                              <ArrowUpRight className="w-3 h-3 text-rose-600 shrink-0" />
                              OUTBOUND (-)
                            </>
                          )}
                        </span>
                      </td>

                      {/* Quantity Delta */}
                      <td className={`px-4 py-3 text-right font-mono font-black text-xs whitespace-nowrap ${
                        isPositive ? "text-emerald-700" : "text-rose-600"
                      }`}>
                        {isPositive ? `+${move.qty_in}` : `-${move.qty_out}`} {partUnit}
                      </td>

                      {/* Running Balance */}
                      <td className="px-4 py-3 text-right font-mono text-slate-800 font-bold whitespace-nowrap">
                        <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-xs">
                          {move.after_stock !== undefined ? move.after_stock : (correlatedPart?.current_stock || 0)} {partUnit}
                        </span>
                      </td>

                      {/* Reference Code with Copy button */}
                      <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span 
                            className="text-blue-700 font-bold hover:underline cursor-pointer"
                            onClick={() => copyToClipboard(move.reference_number)}
                            title="Klik untuk salin No. Referensi"
                          >
                            {move.reference_number || "-"}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(move.reference_number)}
                            className="text-slate-400 hover:text-slate-600 cursor-pointer"
                            title="Salin No. Referensi"
                          >
                            {copiedCode === move.reference_number ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      {/* Vessel / Kapal */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-700">
                          <Ship className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="font-bold truncate max-w-[140px]">
                            {move.vessel_name || "Gudang Utama Merak"}
                          </span>
                        </div>
                      </td>

                      {/* Operator */}
                      <td className="px-4 py-3 font-mono text-slate-600 text-[11px] whitespace-nowrap">
                        {move.created_by || "Petugas Gudang"}
                      </td>

                      {/* Remarks */}
                      <td className="px-5 py-3 text-slate-600 text-[11.5px] leading-relaxed max-w-sm">
                        <span className="line-clamp-2" title={move.remarks}>
                          {move.remarks || "—"}
                        </span>
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Footer */}
        {filteredMovements.length > 0 && (
          <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-mono text-slate-600">
            <div>
              Menampilkan {((currentPage - 1) * itemsPerPage) + 1} - {Math.min(currentPage * itemsPerPage, filteredMovements.length)} dari {filteredMovements.length} transaksi
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 cursor-pointer font-bold flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>

              <span className="px-3 py-1 font-bold text-slate-900">
                Halaman {currentPage} dari {totalPages}
              </span>

              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 cursor-pointer font-bold flex items-center gap-1"
              >
                <span>Selanjutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

    </div>
  );
}
