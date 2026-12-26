/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from "react";
import { 
  FileText, 
  PlusCircle, 
  Trash2, 
  Save, 
  Send, 
  CheckCircle, 
  XCircle, 
  Clock, 
  Printer, 
  Download, 
  Eye, 
  Search, 
  Filter, 
  ChevronRight, 
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  User, 
  Anchor, 
  MapPin, 
  FileSpreadsheet, 
  History, 
  AlertTriangle,
  ArrowLeft,
  X,
  ChevronDown,
  Edit3,
  Archive,
  ShieldCheck,
  CheckCircle2,
  AlertOctagon,
  ShieldAlert,
  Sparkles,
  ExternalLink,
  Plus,
  Package,
  SlidersHorizontal,
  Check,
  Calendar,
  ArrowUpDown
} from "lucide-react";
import { 
  User as UserType, 
  UserRole, 
  SparePart, 
  MaterialRequest, 
  MaterialRequestItem, 
  MaterialRequestStatus,
  SPKWorkOrder,
  DigitalSignature,
  Vessel,
  CriticalSparePart
} from "../types.js";
import { FLEET_VESSELS } from "./ReceivingView.js";
import BatchPrintZipModal from "./BatchPrintZipModal.js";
import { createEmptyTUGReportRequest } from "../utils/zipDocumentGenerator.js";
import {
  checkIsCriticalPart,
  matchCriticalPartsForSPK,
  SPKCriticalComparisonItem,
  findMatchingSparePart,
  isRealPartNumber
} from "../utils/criticalSpareParts.js";

const ALDI_SIGNATURE_URL = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70" viewBox="0 0 220 70"><path d="M 20 42 C 45 15, 60 55, 90 28 C 110 15, 130 52, 160 32 C 180 22, 190 48, 200 40" stroke="%230f2b5c" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M 35 52 L 185 48" stroke="%231e293b" stroke-width="1.8" fill="none" stroke-linecap="round"/><text x="75" y="62" font-family="cursive" font-size="11" font-weight="bold" fill="%230f2b5c">Aldi Hidayat</text></svg>`;
const ALFIN_SIGNATURE_URL = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70" viewBox="0 0 220 70"><path d="M 15 42 C 35 15, 50 58, 80 25 C 100 12, 120 52, 150 30 C 170 20, 185 45, 205 35" stroke="%230f2b5c" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M 30 50 L 180 46" stroke="%231e293b" stroke-width="1.8" fill="none" stroke-linecap="round"/><text x="45" y="62" font-family="cursive" font-size="11" font-weight="bold" fill="%230f2b5c">Maghfur M. Alfin</text></svg>`;

interface MaterialRequestTUG6ViewProps {
  requests: MaterialRequest[];
  parts: SparePart[];
  currentUser: UserType;
  onCreateRequest: (request: Partial<MaterialRequest>) => Promise<void>;
  onCreateRequestBatch: (requests: Partial<MaterialRequest>[]) => Promise<void>;
  onUpdateRequest: (id: string, request: Partial<MaterialRequest>) => Promise<void>;
  onDeleteRequest: (id: string) => Promise<void>;
  onLogMRAction: (id: string, action: "Printed" | "Downloaded") => Promise<void>;
  onPreviewTUG6: (request: MaterialRequest) => void;
  onClearAllRequests?: () => Promise<void> | void;
  spkList?: SPKWorkOrder[];
  autoOpenMRId?: string | null;
  onClearAutoOpenMRId?: () => void;
  signatures?: DigitalSignature[];
  vessels?: Vessel[];
  criticalParts?: CriticalSparePart[];
  tug5Requests?: MaterialRequest[];
}

export default function MaterialRequestTUG6View({
  requests = [],
  parts = [],
  currentUser,
  onCreateRequest,
  onCreateRequestBatch,
  onUpdateRequest,
  onDeleteRequest,
  onLogMRAction,
  onPreviewTUG6,
  onClearAllRequests,
  spkList = [],
  autoOpenMRId,
  onClearAutoOpenMRId,
  signatures = [],
  vessels = [],
  criticalParts = [],
  tug5Requests = []
}: MaterialRequestTUG6ViewProps) {
  const [selectedMRId, setSelectedMRId] = useState<string | null>(null);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState<boolean>(false);
  const [isBatchZipModalOpen, setIsBatchZipModalOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("All");

  // Date filter & sorting states
  const [datePreset, setDatePreset] = useState<string>("ALL"); // "ALL" | "YYYY-MM" | "CUSTOM"
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");

  // Self-heal any requests that were corrupted with "Peralatan Predictive Maintenance Machinery Analyzer"
  useEffect(() => {
    if (!requests || requests.length === 0 || !tug5Requests || tug5Requests.length === 0) return;

    requests.forEach(r => {
      if (!r || !Array.isArray(r.items) || r.items.length === 0) return;
      const badItems = r.items.filter(it => it && it.spare_part_name === "Peralatan Predictive Maintenance Machinery Analyzer");
      if (badItems.length > 1) {
        const targetSpk = (r.spk_number || r.work_order_ref || "").trim().toLowerCase();
        const matchedTUG5 = tug5Requests.find(m => {
          const mSpk = (m.spk_number || m.work_order_ref || "").trim().toLowerCase();
          return mSpk && targetSpk && (mSpk === targetSpk || mSpk.includes(targetSpk) || targetSpk.includes(mSpk));
        });

        if (matchedTUG5 && Array.isArray(matchedTUG5.items) && matchedTUG5.items.length === r.items.length) {
          const healedItems = matchedTUG5.items.map((t5Itm, idx) => {
            const isCrit = Boolean(
              checkIsCriticalPart(t5Itm, criticalParts || []).isCritical ||
              (t5Itm.spare_part_name || "").toUpperCase().includes("PISTON CROWN")
            );
            return {
              ...r.items[idx],
              spare_part_id: t5Itm.spare_part_id || r.items[idx]?.spare_part_id || `item-tug6-heal-${idx}`,
              spare_part_name: t5Itm.spare_part_name,
              part_number: t5Itm.part_number || "-",
              unit: t5Itm.unit || "PCS",
              remaining_stock: t5Itm.remaining_stock ?? 10,
              requested_qty: t5Itm.requested_qty || r.items[idx]?.requested_qty || 1,
              is_critical: isCrit,
              notes: isCrit
                ? (t5Itm.notes?.includes("[ITEM CRITICAL]") ? t5Itm.notes : `[ITEM CRITICAL] ${t5Itm.notes || "Suku cadang kritis armada kapal"}`)
                : (t5Itm.notes || "")
            };
          });

          onUpdateRequest(r.id, { items: healedItems });
        }
      }
    });
  }, [requests, tug5Requests, criticalParts, onUpdateRequest]);

  // Extract all available months dynamically from TUG 6 requests
  const availableMonths = useMemo(() => {
    const monthMap = new Map<string, number>();
    (requests || []).forEach(r => {
      if (!r) return;
      const d = (r.request_date || r.created_at || "").trim();
      if (d.length >= 7) {
        const ym = d.substring(0, 7); // "YYYY-MM"
        if (/^\d{4}-\d{2}/.test(ym)) {
          monthMap.set(ym, (monthMap.get(ym) || 0) + 1);
        }
      }
    });
    // Sort descending by ym (newest month first, e.g., 2026-10, 2026-09)
    return Array.from(monthMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [requests]);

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

  React.useEffect(() => {
    if (autoOpenMRId) {
      const target = (requests || []).find(
        r => r && (r.id === autoOpenMRId || r.request_number === autoOpenMRId || r.tug6_number === autoOpenMRId || r.tug5_number === autoOpenMRId)
      );
      if (target) {
        setSelectedMRId(target.id);
        setIsDetailsOpen(true);
        if (onClearAutoOpenMRId) {
          onClearAutoOpenMRId();
        }
      }
    }
  }, [autoOpenMRId, requests]);

  // TUG 6 (Material Requests) Pagination states
  const [tugPage, setTugPage] = useState(1);
  const [tugPerPage, setTugPerPage] = useState<number>(10);

  // Selected request IDs state for Bulk Delete Checklist
  const [selectedMRIds, setSelectedMRIds] = useState<string[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState<boolean>(false);

  // Critical Items Modal State
  const [isCriticalModalOpen, setIsCriticalModalOpen] = useState(false);
  const [selectedSPKForCritical, setSelectedSPKForCritical] = useState<string>("");
  const [isSPKPickerOpen, setIsSPKPickerOpen] = useState(false);
  const [spkSearchQuery, setSpkSearchQuery] = useState("");
  const [criticalSearchQuery, setCriticalSearchQuery] = useState("");
  const [criticalFilterTab, setCriticalFilterTab] = useState<"all" | "critical" | "unfulfilled" | "partial" | "fulfilled">("all");

  // Available SPKs from TUG 6, TUG 5, and spkList
  const availableSPKList = useMemo(() => {
    const map = new Map<string, { spk: string; vessel: string; port?: string; hasCritical: boolean; criticalCount: number }>();

    // Scan TUG 6
    (requests || []).forEach(r => {
      if (!r) return;
      const spk = (r.spk_number || r.work_order_ref || "").trim();
      if (!spk) return;
      let critCount = 0;
      (r.items || []).forEach(item => {
        if (!item) return;
        if (checkIsCriticalPart(item, criticalParts || []).isCritical) critCount++;
      });

      if (!map.has(spk)) {
        map.set(spk, { spk, vessel: r.vessel_name || "-", port: r.destination_port, hasCritical: critCount > 0, criticalCount: critCount });
      } else {
        const item = map.get(spk)!;
        item.criticalCount += critCount;
        if (critCount > 0) item.hasCritical = true;
      }
    });

    // Scan TUG 5
    (tug5Requests || []).forEach(r => {
      if (!r) return;
      const spk = (r.spk_number || r.work_order_ref || "").trim();
      if (!spk) return;
      let critCount = 0;
      (r.items || []).forEach(item => {
        if (!item) return;
        if (checkIsCriticalPart(item, criticalParts || []).isCritical) critCount++;
      });

      if (!map.has(spk)) {
        map.set(spk, { spk, vessel: r.vessel_name || "-", port: r.destination_port, hasCritical: critCount > 0, criticalCount: critCount });
      } else {
        const item = map.get(spk)!;
        item.criticalCount += critCount;
        if (critCount > 0) item.hasCritical = true;
      }
    });

    // Scan spkList
    (spkList || []).forEach(s => {
      if (!s) return;
      const spk = (s.spk_number || "").trim();
      if (!spk) return;
      if (!map.has(spk)) {
        let critCount = 0;
        (s.vessels || []).forEach(v => {
          if (!v) return;
          (v.items || []).forEach(it => {
            if (!it) return;
            if (checkIsCriticalPart({ spare_part_name: it.spare_part_name, part_number: it.part_number }, criticalParts || []).isCritical) {
              critCount++;
            }
          });
        });
        map.set(spk, { spk, vessel: s.vessel_name || s.vessels?.[0]?.vessel_name || "-", port: s.target_port, hasCritical: critCount > 0, criticalCount: critCount });
      }
    });

    const arr = Array.from(map.values());
    // Filter HANYA SPK yang memuat suku cadang critical (criticalCount > 0)
    const criticalOnly = arr.filter(s => s.hasCritical && s.criticalCount > 0);
    // Sort: SPK dengan jumlah item critical terbanyak di posisi teratas
    criticalOnly.sort((a, b) => b.criticalCount - a.criticalCount);
    return criticalOnly;
  }, [requests, tug5Requests, spkList, criticalParts]);

  // Total Critical in all TUG 6 documents
  const totalCriticalInTUG6Count = useMemo(() => {
    let count = 0;
    (requests || []).forEach(r => {
      if (!r) return;
      (r.items || []).forEach(item => {
        if (!item) return;
        if (checkIsCriticalPart(item, criticalParts || []).isCritical) count++;
      });
    });
    return count;
  }, [requests, criticalParts]);

  // Helper to count critical items in a single TUG 6 request
  const getRequestCriticalCount = (mr: MaterialRequest): number => {
    if (!mr) return 0;
    let count = 0;
    (mr.items || []).forEach(item => {
      if (!item) return;
      if (checkIsCriticalPart(item, criticalParts || []).isCritical) count++;
    });
    return count;
  };

  // Compare & Match items for currently selected SPK
  const matchedSPKCriticalItems = useMemo(() => {
    if (!selectedSPKForCritical) return [];
    return matchCriticalPartsForSPK(
      selectedSPKForCritical,
      tug5Requests || [],
      requests || [],
      criticalParts || []
    );
  }, [selectedSPKForCritical, tug5Requests, requests, criticalParts]);

  // Filtered comparison items in modal
  const filteredSPKCriticalItems = useMemo(() => {
    return matchedSPKCriticalItems.filter(item => {
      const q = criticalSearchQuery.toLowerCase();
      const matchSearch =
        item.part_name.toLowerCase().includes(q) ||
        item.part_number.toLowerCase().includes(q) ||
        (item.critical_info?.category && item.critical_info.category.toLowerCase().includes(q)) ||
        (item.critical_info?.equipment && item.critical_info.equipment.toLowerCase().includes(q));

      if (!matchSearch) return false;

      if (criticalFilterTab === "all") return true;
      if (criticalFilterTab === "critical") return item.is_critical;
      if (criticalFilterTab === "unfulfilled") return item.fulfillment_status === "UNFULFILLED";
      if (criticalFilterTab === "partial") return item.fulfillment_status === "PARTIAL";
      if (criticalFilterTab === "fulfilled") return item.fulfillment_status === "FULFILLED";
      return true;
    });
  }, [matchedSPKCriticalItems, criticalSearchQuery, criticalFilterTab]);

  // Filter available SPKs dynamically by spkSearchQuery for the picker
  const filteredAvailableSPKs = useMemo(() => {
    const q = spkSearchQuery.toLowerCase().trim();
    if (!q) return availableSPKList;
    return availableSPKList.filter(s =>
      s.spk.toLowerCase().includes(q) ||
      s.vessel.toLowerCase().includes(q) ||
      (s.port && s.port.toLowerCase().includes(q))
    );
  }, [availableSPKList, spkSearchQuery]);

  // Selected SPK Details
  const selectedSPKMeta = useMemo(() => {
    return availableSPKList.find(s => s.spk === selectedSPKForCritical) || null;
  }, [availableSPKList, selectedSPKForCritical]);

  // Automatically pre-select first SPK when opening Critical Modal
  React.useEffect(() => {
    if (isCriticalModalOpen && availableSPKList.length > 0) {
      if (!selectedSPKForCritical || !availableSPKList.some(s => s.spk === selectedSPKForCritical)) {
        setSelectedSPKForCritical(availableSPKList[0].spk);
      }
    }
  }, [isCriticalModalOpen, availableSPKList, selectedSPKForCritical]);

  React.useEffect(() => {
    setTugPage(1);
    setSelectedMRIds([]);
  }, [searchQuery, statusFilter]);

  // Create form state
  const [requestDate, setRequestDate] = useState<string>(new Date().toISOString().split("T")[0]);
  const [vesselName, setVesselName] = useState<string>(currentUser?.vesselName || "MV. KARTINI BARUNA");
  const [warehouseName, setWarehouseName] = useState<string>("Gudang Merak");
  const [deliveryAddress, setDeliveryAddress] = useState<string>("");
  const [workOrderRef, setWorkOrderRef] = useState<string>("");
  const [accountCode, setAccountCode] = useState<string>("BPP");
  const [functionCode, setFunctionCode] = useState<string>("ARMADA");
  const [remarks, setRemarks] = useState<string>("");
  const [formItems, setFormItems] = useState<Partial<MaterialRequestItem>[]>([]);

  const vesselOptions = useMemo(() => {
    const fromProps = (vessels && vessels.length > 0) ? vessels.map(v => v.name.trim()) : [];
    const list = [...fromProps, ...FLEET_VESSELS]
      .filter(n => Boolean(n && n.trim()))
      .map(n => n.startsWith("Gudang") ? n : n.toUpperCase());
    return Array.from(new Set(list));
  }, [vessels]);

  // Selected item selector lists
  const [selectedPartId, setSelectedPartId] = useState<string>("");
  const [itemQty, setItemQty] = useState<number>(1);
  const [itemUsage, setItemUsage] = useState<number>(1);
  const [itemNotes, setItemNotes] = useState<string>("");

  const activeMR = (requests || []).find(r => r && r.id === selectedMRId) || null;

  const uLower = (currentUser?.username || "").toLowerCase();
  const rLower = (currentUser?.role || "").toLowerCase();

  const isAldiRole = uLower.includes("aldi") || rLower.includes("petugas") || rLower.includes("staff") || rLower.includes("gudang") || uLower.includes("superadmin") || rLower.includes("super");
  const isAlfinRole = uLower.includes("alfin") || rLower.includes("kepala") || uLower.includes("superadmin") || rLower.includes("super");
  const isEmirRole = uLower.includes("emir") || rLower.includes("manager") || rLower.includes("logistik") || uLower.includes("superadmin") || rLower.includes("super");
  const isSumbonoRole = uLower.includes("sumbono") || rLower.includes("vp") || rLower.includes("rendalhar") || uLower.includes("superadmin") || rLower.includes("super");

  const resetForm = () => {
    setRequestDate(new Date().toISOString().split("T")[0]);
    setVesselName(currentUser?.vesselName || "MV. KARTINI BARUNA");
    setWarehouseName("Gudang Merak");
    setDeliveryAddress("");
    setWorkOrderRef("");
    setAccountCode("BPP");
    setFunctionCode("ARMADA");
    setRemarks("");
    setFormItems([]);
    setSelectedPartId("");
    setItemQty(1);
    setItemUsage(1);
    setItemNotes("");
  };

  const [isSyncing, setIsSyncing] = useState(false);
  const [showSyncConfirmation, setShowSyncConfirmation] = useState(false);
  const [pendingSyncList, setPendingSyncList] = useState<SPKWorkOrder[]>([]);
  const [selectedSyncIds, setSelectedSyncIds] = useState<string[]>([]);

  const handleSyncSPK = () => {
    const unmatchedSPKs = (spkList || []).filter(spk => {
      return !(requests || []).some(req => req && req.work_order_ref === spk.spk_number);
    });

    if (unmatchedSPKs.length === 0) {
      alert(`Seluruh daftar SPK (${spkList.length} SPK) sudah tersinkronisasi sempurna dengan TUG 6 (Permintaan Barang) di sistem!`);
      return;
    }

    setPendingSyncList(unmatchedSPKs);
    setSelectedSyncIds(unmatchedSPKs.map(s => s.id));
    setShowSyncConfirmation(true);
  };

  const executeBatchSync = async () => {
    if (isSyncing) return;
    const toSync = pendingSyncList.filter(spk => selectedSyncIds.includes(spk.id));
    if (toSync.length === 0) {
      alert("Harap pilih setidaknya satu SPK yang ingin disinkronkan!");
      return;
    }

    setIsSyncing(true);
    try {
      const payloads: Partial<MaterialRequest>[] = toSync.map(spk => {
        const allItems: any[] = [];
        
        spk.vessels.forEach(vessel => {
          vessel.items.forEach(itm => {
            const isCrit = checkIsCriticalPart({ spare_part_name: itm.spare_part_name, part_number: itm.part_number }, criticalParts || []).isCritical;
            const matchedPart = findMatchingSparePart(parts, itm);
            const finalName = itm.spare_part_name || (itm as any).part_name || matchedPart?.part_name || "Suku Cadang";
            const finalPn = (itm.part_number && itm.part_number !== "-" && itm.part_number !== "(-)")
              ? itm.part_number
              : (matchedPart?.part_number && matchedPart.part_number !== "-" ? matchedPart.part_number : (itm.part_number || "-"));
            const finalUnit = itm.unit || matchedPart?.unit || "PCS";
            allItems.push({
              spare_part_id: matchedPart?.id || itm.spare_part_id,
              spare_part_name: finalName,
              part_number: finalPn,
              unit: finalUnit,
              avg_monthly_usage: 1,
              remaining_stock: matchedPart?.current_stock || 0,
              requested_qty: itm.qty_to_pick,
              is_critical: isCrit,
              notes: isCrit 
                ? `[ITEM CRITICAL] Sinkronisasi Otomatis SPK TUG 6 - Kapal: ${vessel.vessel_name}`
                : `Sinkronisasi Otomatis SPK TUG 6 - Kapal: ${vessel.vessel_name}`
            });
          });
        });

        const primaryVessel = spk.vessels[0]?.vessel_name || "MV. KARTINI BARUNA";
        const cargoAddress = `Pelabuhan Target: ${spk.target_port || "Pelabuhan Merak Mas, Cilegon"}`;

        return {
          request_date: new Date(spk.created_at).toISOString().split("T")[0],
          requester_name: spk.created_by || "Crew User",
          vessel_name: primaryVessel,
          warehouse_name: "Gudang Merak",
          delivery_address: cargoAddress,
          work_order_ref: spk.spk_number,
          account_code: "BPP",
          function_code: "ARMADA",
          remarks: `SINKRONISASI OTOMATIS REGISTER SPK TUG 6: ${spk.spk_number}`,
          status: "Draft" as const,
          items: allItems,
          tug_type: "TUG6"
        };
      });

      await onCreateRequestBatch(payloads);
      setShowSyncConfirmation(false);
      setPendingSyncList([]);
      setSelectedSyncIds([]);
      alert(`Sinkronisasi sukses! ${payloads.length} dokumen TUG 6 (Permintaan Barang) telah disinkronkan dengan status DRAFT. Harap setujui dengan akun Staff Gudang.`);
    } catch (err: any) {
      console.error(err);
      alert("Gagal melakukan sinkronisasi otomatis: " + err.message);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCreateTUG6FromCriticalModal = () => {
    if (!selectedSPKForCritical) {
      alert("Harap pilih Nomor SPK terlebih dahulu.");
      return;
    }

    const cleanTargetSPK = selectedSPKForCritical.trim().toLowerCase();

    // 1. Find all TUG 5 documents for this SPK
    const matchedTUG5Docs = (tug5Requests || []).filter(r => {
      const rSPK = (r.spk_number || r.work_order_ref || "").trim().toLowerCase();
      const rRemarks = (r.remarks || "").toLowerCase();
      return rSPK === cleanTargetSPK || (cleanTargetSPK.length >= 6 && (rSPK.includes(cleanTargetSPK) || rRemarks.includes(cleanTargetSPK)));
    });

    // 2. Find matching SPK in spkList (if any)
    const matchedSPKObj = (spkList || []).find(s => {
      const sNum = (s.spk_number || "").trim().toLowerCase();
      return sNum === cleanTargetSPK || (cleanTargetSPK.length >= 6 && sNum.includes(cleanTargetSPK));
    });

    // Gather all items from TUG 5 (or fallback to SPK)
    let rawItems: any[] = [];
    let detectedVessel = "";
    let detectedAddress = "";
    let detectedAccountCode = "BPP";
    let detectedFunctionCode = "ARMADA";
    let detectedRemarks = "";

    if (matchedTUG5Docs.length > 0) {
      const primaryDoc = matchedTUG5Docs[0];
      detectedVessel = primaryDoc.vessel_name || "";
      detectedAddress = primaryDoc.delivery_address || "";
      detectedAccountCode = primaryDoc.account_code || "BPP";
      detectedFunctionCode = primaryDoc.function_code || "ARMADA";
      detectedRemarks = primaryDoc.remarks || "";

      // Collect all items across matched TUG 5 documents for this SPK
      matchedTUG5Docs.forEach(doc => {
        (doc.items || []).forEach(it => {
          rawItems.push({
            spare_part_id: it.spare_part_id,
            spare_part_name: it.spare_part_name,
            part_number: it.part_number,
            unit: it.unit || "PCS",
            avg_monthly_usage: it.avg_monthly_usage ?? 1,
            remaining_stock: it.remaining_stock ?? 0,
            requested_qty: Number(it.requested_qty) || 1,
            notes: it.notes || "",
            item_status: "Pending"
          });
        });
      });
    } else if (matchedSPKObj) {
      detectedVessel = matchedSPKObj.vessel_name || matchedSPKObj.vessels?.[0]?.vessel_name || "";
      detectedAddress = `Pelabuhan Target: ${matchedSPKObj.target_port || "Pelabuhan Merak Mas, Cilegon"}`;
      detectedRemarks = `Pembuatan Form TUG 6 Dari SPK: ${matchedSPKObj.spk_number}`;

      (matchedSPKObj.vessels || []).forEach(v => {
        (v.items || []).forEach(it => {
          rawItems.push({
            spare_part_id: it.spare_part_id,
            spare_part_name: it.spare_part_name,
            part_number: it.part_number,
            unit: it.unit || "PCS",
            avg_monthly_usage: 1,
            remaining_stock: 0,
            requested_qty: Number(it.qty_to_pick) || 1,
            notes: `SPK ${matchedSPKObj.spk_number} (${v.vessel_name})`,
            item_status: "Pending"
          });
        });
      });
    }

    if (rawItems.length === 0) {
      alert(`Tidak ditemukan data suku cadang untuk SPK ${selectedSPKForCritical} pada dokumen TUG 5 maupun SPK.`);
      return;
    }

    // Include ALL items from the SPK, tagging items that match Critical Spare Parts master
    const finalFormItems: Partial<MaterialRequestItem>[] = rawItems.map((item, idx) => {
      const matchedPart = findMatchingSparePart(parts, item);
      
      const checkCrit = checkIsCriticalPart(item, criticalParts);
      let itemNotes = item.notes ? item.notes.trim() : "";
      
      if (checkCrit.isCritical) {
        if (!itemNotes.toUpperCase().includes("[ITEM CRITICAL]")) {
          const critTag = `[ITEM CRITICAL]`;
          itemNotes = itemNotes ? `${critTag} ${itemNotes}` : `${critTag} Suku cadang kritis armada kapal`;
        }
      }

      // CRITICAL: Always preserve item.spare_part_name from TUG 5 / SPK!
      // Never overwrite with matchedPart.part_name unless item name is missing.
      const finalName = item.spare_part_name || item.part_name || matchedPart?.part_name || "Suku Cadang";
      const finalPn = (item.part_number && item.part_number !== "-" && item.part_number !== "(-)")
        ? item.part_number
        : (matchedPart?.part_number && matchedPart.part_number !== "-" ? matchedPart.part_number : (item.part_number || "-"));
      const finalUnit = item.unit || matchedPart?.unit || "PCS";
      const finalStock = item.remaining_stock ?? matchedPart?.current_stock ?? 0;

      return {
        spare_part_id: matchedPart?.id || item.spare_part_id || `item-tug6-${Date.now()}-${idx}`,
        spare_part_name: finalName,
        part_number: finalPn,
        unit: finalUnit,
        avg_monthly_usage: item.avg_monthly_usage ?? 1,
        remaining_stock: finalStock,
        requested_qty: Number(item.requested_qty) || 1,
        notes: itemNotes,
        is_critical: checkCrit.isCritical,
        item_status: "Pending"
      };
    });

    const criticalCount = finalFormItems.filter(i => i.is_critical).length;

    // Populate TUG 6 Create Form fields
    resetForm();
    setRequestDate(new Date().toISOString().split("T")[0]);
    if (detectedVessel) {
      setVesselName(detectedVessel);
    } else if (selectedSPKMeta?.vessel) {
      setVesselName(selectedSPKMeta.vessel);
    }
    setWarehouseName("Gudang Merak");
    setDeliveryAddress(detectedAddress || (selectedSPKMeta?.port ? `Pelabuhan: ${selectedSPKMeta.port}` : ""));
    setWorkOrderRef(selectedSPKForCritical);
    setAccountCode(detectedAccountCode || "BPP");
    setFunctionCode(detectedFunctionCode || "ARMADA");
    setRemarks(
      detectedRemarks 
        ? `${detectedRemarks} (TUG 6 - SPK ${selectedSPKForCritical}${criticalCount > 0 ? ` [${criticalCount} Item Critical]` : ""})`
        : `Permintaan Pengeluaran Barang TUG 6 untuk SPK ${selectedSPKForCritical}${criticalCount > 0 ? ` (Memuat ${criticalCount} Item Critical)` : ""}`
    );
    setFormItems(finalFormItems);

    // Close Critical Modal & Open TUG 6 Create Modal
    setIsCriticalModalOpen(false);
    setIsCreating(true);
    setIsEditing(false);
  };

  const handleStartCreate = () => {
    resetForm();
    setIsCreating(true);
    setIsEditing(false);
  };

  const handleStartEdit = (mr: MaterialRequest) => {
    setRequestDate(mr.request_date);
    setVesselName(mr.vessel_name);
    setWarehouseName(mr.warehouse_name || "Gudang Merak");
    setDeliveryAddress(mr.delivery_address || "");
    setWorkOrderRef(mr.work_order_ref || "");
    setAccountCode(mr.account_code || "BPP");
    setFunctionCode(mr.function_code || "ARMADA");
    setRemarks(mr.remarks || "");
    setFormItems(mr.items.map(itm => ({ ...itm })));
    setIsCreating(false);
    setIsEditing(true);
  };

  const handleAddFormItem = () => {
    if (!selectedPartId) return;
    const part = parts.find(p => p.id === selectedPartId);
    if (!part) return;

    if (formItems.some(itm => itm.spare_part_id === part.id)) {
      alert("Part ini sudah dimasukkan ke daftar!");
      return;
    }

    // Check if matches Critical Spare Parts master
    const checkCrit = checkIsCriticalPart(
      { spare_part_name: part.part_name, part_number: part.part_number },
      criticalParts
    );
    const isCrit = checkCrit.isCritical;

    const newItem: Partial<MaterialRequestItem> = {
      spare_part_id: part.id,
      spare_part_name: part.part_name,
      part_number: part.part_number,
      unit: part.unit,
      avg_monthly_usage: itemUsage,
      remaining_stock: part.current_stock,
      requested_qty: itemQty,
      is_critical: isCrit,
      notes: isCrit 
        ? (itemNotes ? `[ITEM CRITICAL] ${itemNotes}` : `[ITEM CRITICAL] Suku cadang kritis`)
        : itemNotes
    };

    setFormItems([...formItems, newItem]);
    setSelectedPartId("");
    setItemQty(1);
    setItemUsage(1);
    setItemNotes("");
  };

  const handleRemoveFormItem = (idx: number) => {
    setFormItems(formItems.filter((_, i) => i !== idx));
  };

  const handleUpdateFormItemStatus = (idx: number, status: "Arrived" | "Pending" | "Returned") => {
    const updated = [...formItems];
    updated[idx].item_status = status;
    if (status === "Pending") {
      updated[idx].notes = "Barang belum datang";
    } else if (status === "Returned") {
      updated[idx].notes = "Barang diretur";
    } else {
      updated[idx].notes = "";
    }
    setFormItems(updated);
  };

  const handleUpdateFormItemNotes = (idx: number, notesText: string) => {
    const updated = [...formItems];
    updated[idx].notes = notesText;
    setFormItems(updated);
  };

  const handleSaveRequest = async (status: MaterialRequestStatus) => {
    if (formItems.length === 0) {
      alert("Harap masukkan setidaknya 1 item suku cadang yang diminta.");
      return;
    }

    const currentYear = new Date().getFullYear();
    const sameYearMRs = (requests || []).filter(m => m && m.request_number?.startsWith(`MR6-${currentYear}`));
    let nextSeqStr = "000001";
    if (sameYearMRs.length > 0) {
      const seqs = sameYearMRs.map(m => {
        const partsNum = (m.request_number || "").split("-");
        return Number(partsNum[partsNum.length - 1] || 0);
      });
      const maxSeq = Math.max(...seqs);
      nextSeqStr = String(maxSeq + 1).padStart(6, "0");
    }

    const generatedReqNum = activeMR?.request_number || `MR6-${currentYear}-${nextSeqStr}`;
    const generatedTug6Num = activeMR?.tug6_number || `TUG6-${currentYear}-${nextSeqStr.slice(-3)}`;

    // Enrich items with accurate is_critical flag
    const enrichedFormItems = formItems.map(itm => {
      const isCrit = Boolean(
        checkIsCriticalPart(itm, criticalParts).isCritical || 
        itm.is_critical || 
        (itm.notes && itm.notes.toUpperCase().includes("CRITICAL"))
      );
      return {
        ...itm,
        is_critical: isCrit
      };
    });

    const reqData = {
      request_number: generatedReqNum,
      tug6_number: generatedTug6Num,
      request_date: requestDate,
      requester_name: currentUser?.name || "Petugas Logistik",
      vessel_name: vesselName,
      warehouse_name: warehouseName,
      delivery_address: deliveryAddress,
      work_order_ref: workOrderRef,
      account_code: accountCode,
      function_code: functionCode,
      remarks,
      status,
      items: enrichedFormItems as MaterialRequestItem[],
      tug_type: "TUG6" as const
    };

    try {
      if (isCreating) {
        await onCreateRequest(reqData);
      } else if (isEditing && activeMR) {
        await onUpdateRequest(activeMR.id, reqData);
      }
      setIsCreating(false);
      setIsEditing(false);
      setIsDetailsOpen(false);
      resetForm();
    } catch (err: any) {
      alert("Error saving: " + err.message);
    }
  };

  const handleApprove = async () => {
    if (!activeMR) return;
    if (confirm(`Approve Material Request ${activeMR.request_number} & generate TUG 6?`)) {
      await onUpdateRequest(activeMR.id, { status: "Approved" });
      setIsDetailsOpen(false);
    }
  };

  const handleMarkProcessed = async () => {
    if (!activeMR) return;
    if (confirm(`Tandai request ${activeMR.request_number} ini telah diproses (Dispatched / Dikirim)?`)) {
      await onUpdateRequest(activeMR.id, { status: "Processed" });
      setIsDetailsOpen(false);
    }
  };

  const handleViewDetails = (mr: MaterialRequest) => {
    setSelectedMRId(mr.id);
    setIsDetailsOpen(true);
  };

  const handleEditClick = (mr: MaterialRequest) => {
    setSelectedMRId(mr.id);
    setRequestDate(mr.request_date || new Date().toISOString().split("T")[0]);
    setVesselName(mr.vessel_name || currentUser.vesselName || "MV. KARTINI BARUNA");
    setWarehouseName(mr.warehouse_name || "Gudang Merak");
    setDeliveryAddress(mr.delivery_address || "");
    setWorkOrderRef(mr.work_order_ref || "");
    setAccountCode(mr.account_code || "BPP");
    setFunctionCode(mr.function_code || "ARMADA");
    setRemarks(mr.remarks || "");
    setFormItems(mr.items || []);
    setIsEditing(true);
    setIsCreating(false);
  };

  const handleSubmitClick = async (mr: MaterialRequest) => {
    if (currentUser.role === UserRole.WAREHOUSE_ADMIN || currentUser.role === UserRole.SUPER_ADMIN) {
      if (confirm(`Approve Draft TUG 6 ${mr.request_number} (Status -> Submitted)?`)) {
        await onUpdateRequest(mr.id, { status: "Submitted" });
      }
    } else {
      alert(`Permintaan TUG 6 ${mr.request_number} telah diajukan ke Staff Gudang untuk diverifikasi!`);
    }
  };

  // Filter & sort requests
  const filteredRequests = useMemo(() => {
    return (requests || []).filter(mr => {
      if (!mr) return false;

      // 1. Status Filter
      if (statusFilter !== "All" && mr.status !== statusFilter) {
        return false;
      }

      // 2. Date Filter
      const reqDate = (mr.request_date || mr.created_at || "").trim();
      if (datePreset !== "ALL" && datePreset !== "CUSTOM") {
        if (!reqDate.startsWith(datePreset)) return false;
      }
      if (startDate && reqDate && reqDate < startDate) return false;
      if (endDate && reqDate && reqDate > endDate) return false;

      // 3. Search Query Filter
      const q = searchQuery.toLowerCase().trim();
      if (!q) return true;

      const reqNum = mr.request_number || "";
      const vesName = mr.vessel_name || "";

      const matchesHeader = 
        reqNum.toLowerCase().includes(q) ||
        (mr.tug5_number && mr.tug5_number.toLowerCase().includes(q)) ||
        (mr.tug6_number && mr.tug6_number.toLowerCase().includes(q)) ||
        (mr.tug_number && mr.tug_number.toLowerCase().includes(q)) ||
        (mr.spk_number && mr.spk_number.toLowerCase().includes(q)) ||
        (mr.spk_id && mr.spk_id.toLowerCase().includes(q)) ||
        vesName.toLowerCase().includes(q) ||
        (mr.requester_name && mr.requester_name.toLowerCase().includes(q)) ||
        (mr.requested_by && mr.requested_by.toLowerCase().includes(q)) ||
        (mr.created_by && mr.created_by.toLowerCase().includes(q)) ||
        (mr.work_order_ref && mr.work_order_ref.toLowerCase().includes(q)) ||
        (mr.remarks && mr.remarks.toLowerCase().includes(q)) ||
        (mr.notes && mr.notes.toLowerCase().includes(q));

      const matchesItems = mr.items && mr.items.some(item => 
        (item.spare_part_name && item.spare_part_name.toLowerCase().includes(q)) ||
        (item.part_number && item.part_number.toLowerCase().includes(q)) ||
        (item.notes && item.notes.toLowerCase().includes(q))
      );

      return matchesHeader || matchesItems;
    }).sort((a, b) => {
      const dateA = (a.request_date || a.created_at || "").trim();
      const dateB = (b.request_date || b.created_at || "").trim();
      if (sortOrder === "asc") {
        return dateA.localeCompare(dateB);
      }
      return dateB.localeCompare(dateA);
    });
  }, [requests, searchQuery, statusFilter, datePreset, startDate, endDate, sortOrder]);

  const unmatchedCount = (spkList || []).filter(spk => !(requests || []).some(req => req && req.work_order_ref === spk.spk_number)).length;

  // Computed TUG 6 pagination values
  const tugTotalPages = Math.ceil(filteredRequests.length / tugPerPage);
  const paginatedRequests = filteredRequests.slice((tugPage - 1) * tugPerPage, tugPage * tugPerPage);

  const isAllPageSelected = paginatedRequests.length > 0 && paginatedRequests.every(r => selectedMRIds.includes(r.id));
  const isSomePageSelected = paginatedRequests.some(r => selectedMRIds.includes(r.id));

  const handleSelectAllPage = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const pageIds = paginatedRequests.map(r => r.id);
      const combined = Array.from(new Set([...selectedMRIds, ...pageIds]));
      setSelectedMRIds(combined);
    } else {
      const pageIds = new Set(paginatedRequests.map(r => r.id));
      setSelectedMRIds(selectedMRIds.filter(id => !pageIds.has(id)));
    }
  };

  const handleToggleSelectRow = (id: string, e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.target.checked) {
      setSelectedMRIds(prev => [...prev, id]);
    } else {
      setSelectedMRIds(prev => prev.filter(item => item !== id));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedMRIds.length === 0) return;
    const confirmMsg = `Apakah Anda yakin ingin menghapus ${selectedMRIds.length} dokumen TUG 6 yang dichecklist?`;
    if (!confirm(confirmMsg)) return;

    setIsBulkDeleting(true);
    const totalToDelete = selectedMRIds.length;
    try {
      for (const id of selectedMRIds) {
        await onDeleteRequest(id);
      }
      if (selectedMRId && selectedMRIds.includes(selectedMRId)) {
        setSelectedMRId(null);
      }
      setSelectedMRIds([]);
      alert(`Berhasil menghapus ${totalToDelete} dokumen TUG 6.`);
    } catch (err: any) {
      console.error("Bulk delete error:", err);
      alert("Terjadi kesalahan saat menghapus dokumen TUG 6.");
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const renderApprovalStatus = (mr: MaterialRequest) => {
    const signedCount = (mr.aldi_signed ? 1 : 0) + (mr.alfin_signed ? 1 : 0) + (mr.emir_signed ? 1 : 0) + (mr.sumbono_signed ? 1 : 0);
    const isFullyApproved = signedCount === 4;

    return (
      <div className="flex flex-col items-center gap-1.5 min-w-[150px]">
        {/* Status Pill Badge */}
        {isFullyApproved ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Disetujui Penuh (4/4)</span>
          </span>
        ) : signedCount > 0 ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200 shadow-2xs">
            <Clock className="w-3 h-3 text-blue-500 animate-spin-slow" />
            <span>Disetujui ({signedCount}/4)</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200">
            <Clock className="w-3 h-3 text-amber-500" />
            <span>Menunggu TTD (0/4)</span>
          </span>
        )}

        {/* Mini 4-Role Signer Chips */}
        <div className="flex items-center gap-1">
          <button 
            type="button"
            onClick={async (e) => {
              e.stopPropagation();
              const now = new Date().toISOString();
              if (mr.aldi_signed) {
                await onUpdateRequest(mr.id, {
                  aldi_signed: false,
                  aldi_signed_at: undefined,
                  aldi_signature_url: undefined
                });
              } else {
                await onUpdateRequest(mr.id, {
                  aldi_signed: true,
                  aldi_signed_at: now,
                  aldi_signature_url: ALDI_SIGNATURE_URL,
                  status: mr.status === "Draft" ? "Submitted" : mr.status
                });
              }
            }}
            title={mr.aldi_signed ? "Petugas Gudang (Aldi Hidayat): Sudah TTD (Klik untuk BATALKAN APPROVE / TIDAK DIAPPROVE)" : "Petugas Gudang (Aldi Hidayat): Belum TTD (Klik untuk TTD/APPROVE)"} 
            className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold border transition-all cursor-pointer hover:scale-105 active:scale-95 ${
              mr.aldi_signed ? "bg-teal-50 hover:bg-teal-100 text-teal-700 border-teal-300 font-extrabold shadow-2xs" : "bg-slate-50 hover:bg-slate-100 text-slate-400 border-slate-200 line-through opacity-70"
            }`}
          >
            {mr.aldi_signed ? "✓ Aldi" : "Aldi"}
          </button>
          <span 
            title={mr.alfin_signed ? "Kepala Gudang (Alfin): Sudah TTD" : "Kepala Gudang (Alfin): Belum TTD"} 
            className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold border transition-colors ${
              mr.alfin_signed ? "bg-emerald-50 text-emerald-700 border-emerald-300 font-extrabold" : "bg-slate-50 text-slate-400 border-slate-200 line-through opacity-70"
            }`}
          >
            {mr.alfin_signed ? "✓ Alfin" : "Alfin"}
          </span>
          <span 
            title={mr.emir_signed ? "Manager Logistik (Emir): Sudah TTD" : "Manager Logistik (Emir): Belum TTD"} 
            className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold border transition-colors ${
              mr.emir_signed ? "bg-amber-50 text-amber-800 border-amber-300 font-extrabold" : "bg-slate-50 text-slate-400 border-slate-200 line-through opacity-70"
            }`}
          >
            {mr.emir_signed ? "✓ Emir" : "Emir"}
          </span>
          <span 
            title={mr.sumbono_signed ? "VP Rendalhar (Sumbono): Sudah TTD" : "VP Rendalhar (Sumbono): Belum TTD"} 
            className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold border transition-colors ${
              mr.sumbono_signed ? "bg-indigo-50 text-indigo-700 border-indigo-300 font-extrabold" : "bg-slate-50 text-slate-400 border-slate-200 line-through opacity-70"
            }`}
          >
            {mr.sumbono_signed ? "✓ Sumbono" : "Sumbono"}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-50 border-l border-slate-200">
      
      {/* 1. VIEW HEADER */}
      <div className="bg-white border-b border-slate-200 px-6 py-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shrink-0 shadow-xs">
        <div>
          <h1 className="text-base font-display font-black text-slate-900 uppercase tracking-tight flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
            Daftar Permintaan Barang-Barang (Sparepart)
          </h1>
          <p className="text-xs text-slate-500 mt-1 font-sans font-medium">
            Sistem pengajuan logistik kapal PT. Pelayaran Bahtera Adhiguna. Ajukan, setujui, dan unduh form cetak TUG 6 resmi.
          </p>
        </div>
        
        <div className="flex flex-col sm:flex-row gap-2.5 shrink-0 flex-wrap items-center">
          <button
            type="button"
            onClick={() => {
              const initial = availableSPKList.find(s => s.hasCritical)?.spk || availableSPKList[0]?.spk || "";
              setSelectedSPKForCritical(initial);
              setIsCriticalModalOpen(true);
            }}
            className="px-4 py-3 bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-500 hover:to-rose-600 text-white font-bold text-xs uppercase rounded-lg flex items-center justify-center gap-2 transition-all shadow-xs cursor-pointer hover:scale-[1.01]"
          >
            <AlertOctagon className="w-4 h-4 text-rose-200" />
            <span>Cek Item Critical (SPK &amp; TUG 5)</span>
            {totalCriticalInTUG6Count > 0 && (
              <span className="bg-white text-rose-700 px-1.5 py-0.5 rounded-full text-[9px] font-black leading-none ml-1">
                {totalCriticalInTUG6Count}
              </span>
            )}
          </button>

          <button
            onClick={() => setIsBatchZipModalOpen(true)}
            className="px-4 py-3 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 font-bold text-xs uppercase rounded-lg flex items-center justify-center gap-2 transition-all shadow-xs cursor-pointer"
          >
            <Archive className="w-4 h-4 text-indigo-600" />
            <span>Export ZIP Batch TUG 6</span>
          </button>

          {currentUser.role !== UserRole.VIEWER && (
            <button
              onClick={handleSyncSPK}
              disabled={isSyncing}
            className={`px-4 py-3 font-bold text-xs uppercase rounded-lg flex items-center justify-center gap-2 transition-all shadow-sm border cursor-pointer text-center relative ${
              isSyncing
                ? "bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed"
                : unmatchedCount > 0
                ? "bg-blue-600 hover:bg-blue-500 border-blue-600 text-white animate-pulse-subtle"
                : "bg-white hover:bg-slate-50 border-slate-250 text-slate-700"
            }`}
          >
            <span>⚡ Sinkronisasi Register SPK</span>
            {unmatchedCount > 0 && (
              <span className="bg-red-500 text-white text-[9px] px-1.5 py-0.5 rounded-full font-bold ml-1">
                {unmatchedCount} BARU
              </span>
            )}
            </button>
          )}

          {onClearAllRequests && (requests || []).length > 0 && currentUser.role !== UserRole.VIEWER && (
            <button
              type="button"
              onClick={onClearAllRequests}
              className="px-3.5 py-3 bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 font-bold text-xs uppercase rounded-lg flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
              title="Kosongkan seluruh data TUG 6 saat ini"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-500" />
              <span>Kosongkan Data</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. SEARCH & FILTER PANEL */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 flex flex-col gap-3 shrink-0 shadow-xs">
        {/* Row 1: Search and Status Filter */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
          <div className="relative w-full md:w-80">
            <input
              type="text"
              placeholder="Cari nomor request TUG 6, kapal, WO..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 border border-slate-250 text-slate-800 p-2.5 pl-9 text-xs rounded-lg outline-none focus:border-indigo-600 focus:bg-white placeholder:text-slate-450 font-sans font-medium"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-bold">
            <span className="text-slate-450 uppercase tracking-wider flex items-center gap-1.5 mr-1 text-[10px] font-extrabold">
              <Filter className="w-3.5 h-3.5 text-slate-400" /> STATUS FILTER TUG 6:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {["All", "Draft", "Submitted", "Approved", "Rejected", "Processed"].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg border uppercase transition-all duration-150 cursor-pointer text-[10px] font-black ${
                    statusFilter === st 
                      ? "bg-slate-900 border-slate-900 text-white shadow-xs" 
                      : "bg-white border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Row 2: Date Filter & Sorting Panel */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
          {/* Left: Quick Month & Year Dropdown + Date Range Picker */}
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
                  className="bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold font-sans rounded-lg pl-3 pr-8 py-1.5 shadow-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-all cursor-pointer appearance-none"
                  title="Pilih Bulan & Tahun Periode Permintaan TUG 6"
                >
                  <option value="ALL">Semua Periode ({(requests || []).length} Data)</option>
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
                className="bg-white border border-slate-200 rounded px-2 py-1 text-[11px] font-mono font-semibold text-slate-700 focus:outline-none focus:border-emerald-500"
                title="Tanggal Pengajuan Dari"
              />
              <span className="text-[10px] font-bold text-slate-400 font-mono">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setDatePreset("CUSTOM");
                }}
                className="bg-white border border-slate-200 rounded px-2 py-1 text-[11px] font-mono font-semibold text-slate-700 focus:outline-none focus:border-emerald-500"
                title="Tanggal Pengajuan Sampai"
              />
            </div>

            {/* Reset Button */}
            {(datePreset !== "ALL" || startDate || endDate) && (
              <button
                type="button"
                onClick={() => { setDatePreset("ALL"); setStartDate(""); setEndDate(""); }}
                className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-[10px] font-bold cursor-pointer transition-all flex items-center gap-1"
                title="Reset Filter Tanggal"
              >
                <X className="w-3 h-3" />
                <span>Reset Tanggal</span>
              </button>
            )}
          </div>

          {/* Right: Sort Order Toggle & Result Counter */}
          <div className="flex items-center gap-2.5 shrink-0 self-end xl:self-center">
            <span className="text-slate-400 text-[10px] font-mono">
              Menampilkan <strong className="text-slate-800 font-black">{filteredRequests.length}</strong> dari {(requests || []).length} dokumen
            </span>

            <button
              type="button"
              onClick={() => setSortOrder(prev => prev === "desc" ? "asc" : "desc")}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-250 text-slate-800 rounded-lg text-[10px] font-mono font-bold cursor-pointer transition-all flex items-center gap-1.5 shadow-2xs"
              title="Klik untuk mengubah arah urutan tanggal pengajuan"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-600" />
              <span className="text-[10px]">{sortOrder === "desc" ? "Terbaru" : "Terlama"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 3. CORE FLAT TABLE DISPLAY */}
      <div className="flex-1 flex flex-col min-h-0 bg-white">
        
        {/* Bulk Delete Action Bar */}
        {selectedMRIds.length > 0 && (
          <div className="bg-rose-50 border-b border-rose-200 px-6 py-2.5 flex items-center justify-between shadow-xs sticky top-0 z-20">
            <div className="flex items-center gap-2 font-mono text-xs text-rose-900 font-extrabold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Terpilih <span className="bg-rose-200 text-rose-950 px-2 py-0.5 rounded font-black">{selectedMRIds.length}</span> Dokumen TUG 6</span>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs">
              <button
                type="button"
                onClick={() => setSelectedMRIds([])}
                className="px-3 py-1 bg-white border border-rose-200 text-slate-700 hover:bg-slate-50 text-[11px] font-bold rounded-lg cursor-pointer transition-colors"
              >
                Batal Pilih
              </button>
              {currentUser.role !== UserRole.VIEWER && (
                <button
                  type="button"
                  disabled={isBulkDeleting}
                  onClick={handleBulkDelete}
                  className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 disabled:opacity-50 text-white text-[11px] font-mono font-black uppercase rounded-lg shadow-xs cursor-pointer flex items-center gap-1.5 transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isBulkDeleting ? "Menghapus..." : `Hapus (${selectedMRIds.length}) Terpilih`}</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse min-w-[1200px]">
            <thead>
              <tr className="bg-slate-50 text-slate-700 text-[10px] font-mono uppercase tracking-wider border-b border-slate-200 sticky top-0 z-10">
                <th className="py-3.5 px-3 font-black w-10 text-center bg-slate-50">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 cursor-pointer accent-indigo-600"
                    checked={isAllPageSelected}
                    ref={input => {
                      if (input) input.indeterminate = !isAllPageSelected && isSomePageSelected;
                    }}
                    onChange={handleSelectAllPage}
                    title="Pilih Semua di Halaman Ini"
                  />
                </th>
                <th className="py-3.5 px-2.5 font-black w-11 text-center">NO</th>
                <th className="py-3.5 px-3.5 font-semibold whitespace-nowrap">No. Request (TUG 6)</th>
                <th className="py-3.5 px-3.5 font-semibold whitespace-nowrap">Tanggal Pengajuan</th>
                <th className="py-3.5 px-3.5 font-semibold">Kapal Penerima</th>
                <th className="py-3.5 px-3.5 font-semibold">Pemohon</th>
                <th className="py-3.5 px-3 font-semibold text-center whitespace-nowrap">Kuantitas Item</th>
                <th className="py-3.5 px-3.5 font-semibold whitespace-nowrap">Work Order No.</th>
                <th className="py-3.5 px-3.5 font-semibold whitespace-nowrap">Status Approval</th>
                <th className="py-3.5 px-3.5 font-semibold text-right no-print w-32 whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-16 text-center text-slate-400 font-mono text-[11px]">
                    <div className="flex flex-col items-center justify-center gap-3 max-w-md mx-auto">
                      <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-1">
                        <Package className="w-7 h-7" />
                      </div>
                      <span className="text-slate-700 font-bold text-sm font-sans">
                        Belum Ada Dokumen Permintaan Barang (TUG 6)
                      </span>
                      <p className="text-slate-500 text-xs font-sans leading-relaxed">
                        Data TUG 6 saat ini telah dikosongkan.
                      </p>
                      <div className="flex items-center gap-2.5 mt-2">
                        <button
                          type="button"
                          onClick={() => onPreviewTUG6(createEmptyTUGReportRequest("tug6"))}
                          className="px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-sans font-bold rounded-xl shadow-xs flex items-center gap-2 transition-all cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Cetak Dokumen Kosong / Nihil</span>
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedRequests.map((mr, idx) => {
                  let dateStr = "-";
                  try {
                    if (mr.request_date) {
                      const d = new Date(mr.request_date);
                      if (!isNaN(d.getTime())) {
                        dateStr = d.toLocaleDateString("id-ID", { 
                          day: "numeric", 
                          month: "long", 
                          year: "numeric" 
                        });
                      }
                    }
                  } catch (e) {
                    dateStr = mr.request_date || "-";
                  }
                  const isSelected = selectedMRIds.includes(mr.id);
                  return (
                    <tr 
                      key={mr.id} 
                      className={`transition-colors ${
                        isSelected ? "bg-rose-50/60" : "hover:bg-slate-50/70"
                      }`}
                    >
                      <td className="py-4 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 cursor-pointer accent-indigo-600"
                          checked={isSelected}
                          onChange={(e) => handleToggleSelectRow(mr.id, e)}
                        />
                      </td>
                      <td className="py-4 px-2.5 text-center font-mono text-slate-400 font-bold">{(tugPage - 1) * tugPerPage + idx + 1}</td>
                      <td 
                        onClick={() => handleViewDetails(mr)}
                        className="py-4 px-3.5 font-mono font-black text-indigo-600 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        {mr.request_number}
                      </td>
                      <td className="py-4 px-3.5 text-slate-650 font-medium whitespace-nowrap">{dateStr}</td>
                      <td className="py-4 px-3.5 text-slate-900 font-bold font-sans min-w-[130px]">{mr.vessel_name}</td>
                      <td className="py-4 px-3.5 text-slate-700 font-semibold min-w-[125px]">{mr.requester_name}</td>
                      <td className="py-4 px-3 text-center font-mono font-bold whitespace-nowrap">
                        {(() => {
                          const critCount = getRequestCriticalCount(mr);
                          const totalItems = (mr.items || []).length;
                          if (critCount > 0) {
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedSPKForCritical(mr.spk_number || mr.work_order_ref || "");
                                  setIsCriticalModalOpen(true);
                                }}
                                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 bg-rose-100 hover:bg-rose-200 text-rose-800 border border-rose-300 px-3 py-1 rounded-full text-[10.5px] font-black font-mono transition-colors shadow-2xs cursor-pointer"
                                title="Klik untuk membuka analisis item critical untuk SPK ini"
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse shrink-0"></span>
                                <span>{critCount} Critical</span>
                                <span className="text-rose-400 font-normal">/ {totalItems}</span>
                              </button>
                            );
                          }
                          return (
                            <span className="inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 bg-slate-100 text-slate-600 border border-slate-200 px-3 py-1 rounded-full text-[10.5px] font-mono">
                              {totalItems} Item
                            </span>
                          );
                        })()}
                      </td>
                      <td className="py-4 px-3.5 font-mono text-rose-600 font-bold text-[11px] whitespace-nowrap">{mr.work_order_ref || "-"}</td>
                      <td className="py-4 px-3.5">{renderApprovalStatus(mr)}</td>
                      <td className="py-4 px-3.5 text-right no-print relative whitespace-nowrap">
                        <div className="flex items-center justify-end">
                          <div className="relative inline-block text-left">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveActionId(activeActionId === mr.id ? null : mr.id);
                              }}
                              className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-sans font-bold transition-all duration-200 cursor-pointer shadow-xs active:scale-95 border ${
                                activeActionId === mr.id
                                  ? "bg-blue-600 border-blue-600 text-white shadow-md ring-2 ring-blue-500/20"
                                  : "bg-white border-slate-300 hover:border-slate-400 text-slate-800 hover:bg-slate-50 hover:shadow"
                              }`}
                            >
                              <SlidersHorizontal className={`w-3.5 h-3.5 ${activeActionId === mr.id ? "text-white" : "text-blue-600"}`} />
                              <span>Actions</span>
                              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${activeActionId === mr.id ? 'rotate-180 text-white' : 'text-slate-400'}`} />
                            </button>

                            {activeActionId === mr.id && (
                              <>
                                <div 
                                  className="fixed inset-0 z-10" 
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveActionId(null);
                                  }}
                                />
                                <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 overflow-hidden text-left p-1.5 animate-in fade-in zoom-in-95 duration-150 ring-1 ring-black/5 divide-y divide-slate-100 text-slate-700">
                                  
                                  {/* Header Info */}
                                  <div className="px-3.5 py-2.5 bg-slate-50/80 rounded-xl mb-1">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider">TUG 6 Document</span>
                                      <span className="text-[9px] font-mono font-extrabold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 border border-blue-200">{mr.status}</span>
                                    </div>
                                    <div className="font-mono text-xs font-black text-slate-800 truncate mt-0.5">{mr.request_number}</div>
                                    <div className="text-[10.5px] text-slate-500 font-medium truncate">{mr.vessel_name}</div>
                                  </div>

                                  {/* SECTION 1: PERSETUJUAN & TTD DIGITAL (4 ROLES) */}
                                  <div className="py-1.5 space-y-1">
                                    <div className="px-2 py-1 text-[9px] font-mono font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                                      <span>Approval & Tanda Tangan</span>
                                    </div>

                                    {/* 1. ALDI HIDAYAT (PETUGAS GUDANG) */}
                                    {mr.aldi_signed ? (
                                      <div className="px-2.5 py-1.5 bg-emerald-50/80 border border-emerald-200/80 rounded-lg flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                          <div>
                                            <div className="text-[11px] font-bold text-emerald-900 leading-tight">Aldi Hidayat</div>
                                            <div className="text-[9px] text-emerald-700 font-mono">Petugas Gudang &bull; Signed</div>
                                          </div>
                                        </div>
                                        <div className="flex items-center gap-1">
                                          <span className="text-[9px] font-mono font-bold text-emerald-600 bg-emerald-100 px-1.5 py-0.5 rounded">✓ ACC</span>
                                          <button
                                            type="button"
                                            onClick={async (e) => {
                                              e.stopPropagation();
                                              setActiveActionId(null);
                                              await onUpdateRequest(mr.id, {
                                                aldi_signed: false,
                                                aldi_signed_at: undefined,
                                                aldi_signature_url: undefined
                                              });
                                            }}
                                            className="text-[9px] font-sans font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-100 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 cursor-pointer transition-colors shadow-2xs ml-1"
                                            title="Batalkan Approve / Jadikan Tidak Di-approve untuk Aldi"
                                          >
                                            Batal
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={async (e) => {
                                          e.stopPropagation();
                                          setActiveActionId(null);
                                          const now = new Date().toISOString();
                                          await onUpdateRequest(mr.id, {
                                            aldi_signed: true,
                                            aldi_signed_at: now,
                                            aldi_signature_url: ALDI_SIGNATURE_URL,
                                            status: mr.status === "Draft" ? "Submitted" : mr.status
                                          });
                                        }}
                                        className="w-full px-2.5 py-2 text-xs font-bold bg-teal-50 hover:bg-teal-100 text-teal-800 rounded-lg border border-teal-200 flex items-center justify-between cursor-pointer transition-colors text-left"
                                        title="Beri Tanda Tangan Digital Petugas Gudang (Aldi Hidayat)"
                                      >
                                        <div className="flex items-center gap-2">
                                          <CheckCircle className="w-3.5 h-3.5 text-teal-600" />
                                          <span>✓ TTD Petugas Gudang (Aldi)</span>
                                        </div>
                                        <span className="text-[9px] font-mono bg-teal-200 text-teal-900 px-1.5 py-0.5 rounded font-black">ACC</span>
                                      </button>
                                    )}

                                    {/* 2. MAGHFUR MUHAMMAD ALFIN (KEPALA GUDANG) */}
                                    {mr.alfin_signed ? (
                                      <div className="px-2.5 py-1.5 bg-emerald-50/80 border border-emerald-200/80 rounded-lg flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                          <div>
                                            <div className="text-[11px] font-bold text-emerald-900 leading-tight">M. Alfin</div>
                                            <div className="text-[9px] text-emerald-700 font-mono">Kepala Gudang &bull; Signed</div>
                                          </div>
                                        </div>
                                        <span className="text-[9px] font-mono font-bold text-emerald-600 bg-emerald-100 px-1.5 py-0.5 rounded">✓ ACC</span>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={async (e) => {
                                          e.stopPropagation();
                                          setActiveActionId(null);
                                          const now = new Date().toISOString();
                                          await onUpdateRequest(mr.id, {
                                            alfin_signed: true,
                                            alfin_signed_at: now,
                                            alfin_signature_url: ALFIN_SIGNATURE_URL,
                                            status: mr.status === "Draft" ? "Submitted" : mr.status
                                          });
                                        }}
                                        className="w-full px-2.5 py-2 text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg border border-emerald-200 flex items-center justify-between cursor-pointer transition-colors text-left"
                                        title="Beri Tanda Tangan Digital Kepala Gudang (Maghfur Muhammad Alfin)"
                                      >
                                        <div className="flex items-center gap-2">
                                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                                          <span>✓ TTD Kepala Gudang (Alfin)</span>
                                        </div>
                                        <span className="text-[9px] font-mono bg-emerald-200 text-emerald-900 px-1.5 py-0.5 rounded font-black">ACC</span>
                                      </button>
                                    )}

                                    {/* 3. MOHAMAT EMIR FERDIAN (MANAGER LOGISTIK) */}
                                    {mr.emir_signed ? (
                                      <div className="px-2.5 py-1.5 bg-emerald-50/80 border border-emerald-200/80 rounded-lg flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                          <div>
                                            <div className="text-[11px] font-bold text-emerald-900 leading-tight">Emir Ferdian</div>
                                            <div className="text-[9px] text-emerald-700 font-mono">Manager Logistik &bull; Signed</div>
                                          </div>
                                        </div>
                                        <span className="text-[9px] font-mono font-bold text-emerald-600 bg-emerald-100 px-1.5 py-0.5 rounded">✓ ACC</span>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={async (e) => {
                                          e.stopPropagation();
                                          setActiveActionId(null);
                                          const now = new Date().toISOString();
                                          await onUpdateRequest(mr.id, {
                                            emir_signed: true,
                                            emir_signed_at: now,
                                            emir_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=EmirFerdian"
                                          });
                                        }}
                                        className="w-full px-2.5 py-2 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 rounded-lg border border-amber-200 flex items-center justify-between cursor-pointer transition-colors text-left"
                                        title="Beri Tanda Tangan Digital Manager Logistik (Mohamat Emir Ferdian)"
                                      >
                                        <div className="flex items-center gap-2">
                                          <CheckCircle className="w-3.5 h-3.5 text-amber-600" />
                                          <span>✓ TTD Level 2 (Emir)</span>
                                        </div>
                                        <span className="text-[9px] font-mono bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded font-black">ACC</span>
                                      </button>
                                    )}

                                    {/* 4. SUMBONO (VP RENDALHAR) */}
                                    {mr.sumbono_signed ? (
                                      <div className="px-2.5 py-1.5 bg-emerald-50/80 border border-emerald-200/80 rounded-lg flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                          <div>
                                            <div className="text-[11px] font-bold text-emerald-900 leading-tight">Sumbono</div>
                                            <div className="text-[9px] text-emerald-700 font-mono">VP Rendalhar &bull; Signed</div>
                                          </div>
                                        </div>
                                        <span className="text-[9px] font-mono font-bold text-emerald-600 bg-emerald-100 px-1.5 py-0.5 rounded">✓ ACC</span>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={async (e) => {
                                          e.stopPropagation();
                                          setActiveActionId(null);
                                          const now = new Date().toISOString();
                                          await onUpdateRequest(mr.id, {
                                            sumbono_signed: true,
                                            sumbono_signed_at: now,
                                            sumbono_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=Sumbono",
                                            status: "Approved"
                                          });
                                        }}
                                        className="w-full px-2.5 py-2 text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 rounded-lg border border-indigo-200 flex items-center justify-between cursor-pointer transition-colors text-left"
                                        title="Sahkan & Tanda Tangan Digital VP Rendalhar (Sumbono)"
                                      >
                                        <div className="flex items-center gap-2">
                                          <CheckCircle className="w-3.5 h-3.5 text-indigo-600" />
                                          <span>✓ Sahkan & TTD (Sumbono)</span>
                                        </div>
                                        <span className="text-[9px] font-mono bg-indigo-200 text-indigo-900 px-1.5 py-0.5 rounded font-black">ACC</span>
                                      </button>
                                    )}
                                  </div>

                                  {/* SECTION 2: AKSI DOKUMEN & CETAK */}
                                  <div className="py-1.5 space-y-0.5">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveActionId(null);
                                        handleViewDetails(mr);
                                      }}
                                      className="w-full px-2.5 py-2 text-xs font-semibold hover:bg-slate-100 text-slate-800 rounded-lg flex items-center gap-2.5 cursor-pointer transition-colors text-left"
                                    >
                                      <Eye className="w-4 h-4 text-blue-500 shrink-0" />
                                      <span>Detail / View Lengkap</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveActionId(null);
                                        onPreviewTUG6(mr);
                                      }}
                                      className="w-full px-2.5 py-2 text-xs font-bold hover:bg-indigo-50 text-indigo-800 rounded-lg flex items-center gap-2.5 cursor-pointer transition-colors text-left"
                                    >
                                      <Printer className="w-4 h-4 text-indigo-600 shrink-0" />
                                      <span>Cetak TUG 6 (PDF)</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveActionId(null);
                                        setSelectedSPKForCritical(mr.spk_number || mr.work_order_ref || "");
                                        setIsCriticalModalOpen(true);
                                      }}
                                      className="w-full px-2.5 py-2 text-xs font-bold hover:bg-rose-50 text-rose-800 rounded-lg flex items-center gap-2.5 cursor-pointer transition-colors text-left"
                                    >
                                      <AlertOctagon className="w-4 h-4 text-rose-600 shrink-0" />
                                      <span>Cek Item Critical (SPK &amp; TUG 5)</span>
                                    </button>

                                    {["Draft", "Rejected"].includes(mr.status) && currentUser.role !== UserRole.VIEWER && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setActiveActionId(null);
                                          handleEditClick(mr);
                                        }}
                                        className="w-full px-2.5 py-2 text-xs font-semibold hover:bg-amber-50 text-amber-800 rounded-lg flex items-center gap-2.5 cursor-pointer transition-colors text-left"
                                      >
                                        <Edit3 className="w-4 h-4 text-amber-600 shrink-0" />
                                        <span>Edit Permintaan TUG 6</span>
                                      </button>
                                    )}
                                  </div>

                                  {/* SECTION 3: HAPUS */}
                                  {currentUser.role !== UserRole.VIEWER && (
                                    <div className="pt-1">
                                      <button
                                        type="button"
                                        onClick={async (e) => {
                                          e.stopPropagation();
                                          setActiveActionId(null);
                                          if (confirm(`Apakah Anda yakin ingin menghapus Permintaan Barang (TUG 6) dengan nomor ${mr.request_number} ini?`)) {
                                            await onDeleteRequest(mr.id);
                                          }
                                        }}
                                        className="w-full px-2.5 py-2 text-xs font-bold hover:bg-rose-50 text-rose-600 rounded-lg flex items-center gap-2.5 cursor-pointer transition-colors text-left"
                                      >
                                        <Trash2 className="w-4 h-4 text-rose-500 shrink-0" />
                                        <span>Hapus TUG 6</span>
                                      </button>
                                    </div>
                                  )}

                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Modern Sticky Pagination Bar for TUG 6 */}
        <div id="tug6-pagination-bar" className="bg-white border-t border-slate-200 px-6 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 font-sans text-xs shrink-0 shadow-md sticky bottom-0 z-20 no-print">
          {/* Left: Record Range Summary & Per Page Selector */}
          <div className="flex items-center gap-4 text-slate-600 font-medium">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-slate-500 uppercase font-bold">Baris per halaman:</span>
              <select
                value={tugPerPage}
                onChange={(e) => {
                  setTugPerPage(Number(e.target.value));
                  setTugPage(1);
                }}
                className="bg-slate-50 border border-slate-250 text-slate-800 text-xs font-bold font-mono rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
            <span className="text-slate-300">|</span>
            <span className="text-[11px] font-mono text-slate-600 font-bold">
              Menampilkan <span className="text-slate-900 font-black">{filteredRequests.length > 0 ? (tugPage - 1) * tugPerPage + 1 : 0}</span> - <span className="text-slate-900 font-black">{Math.min(tugPage * tugPerPage, filteredRequests.length)}</span> dari <span className="text-slate-900 font-black">{filteredRequests.length}</span> data TUG 6
            </span>
          </div>

          {/* Right: Page Number Buttons */}
          <div className="flex items-center gap-1 font-mono">
            <button
              disabled={tugPage === 1}
              onClick={() => setTugPage(1)}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed"
              title="Halaman Pertama"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>

            <button
              disabled={tugPage === 1}
              onClick={() => setTugPage(p => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed flex items-center gap-1 px-2.5 text-xs font-bold"
              title="Halaman Sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden md:inline">Sebelumnya</span>
            </button>

            <div className="flex items-center gap-1 px-1">
              {Array.from({ length: tugTotalPages || 1 }, (_, i) => i + 1)
                .filter(p => p === 1 || p === tugTotalPages || Math.abs(p - tugPage) <= 1)
                .map((p, i, arr) => {
                  const prev = arr[i - 1];
                  const showEllipsis = prev && p - prev > 1;
                  return (
                    <React.Fragment key={p}>
                      {showEllipsis && <span className="px-1 text-slate-400 font-bold">...</span>}
                      <button
                        onClick={() => setTugPage(p)}
                        className={`w-8 h-8 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                          tugPage === p
                            ? "bg-slate-900 text-white shadow-xs font-black"
                            : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {p}
                      </button>
                    </React.Fragment>
                  );
                })}
            </div>

            <button
              disabled={tugPage >= tugTotalPages || tugTotalPages <= 1}
              onClick={() => setTugPage(p => Math.min(tugTotalPages, p + 1))}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed flex items-center gap-1 px-2.5 text-xs font-bold"
              title="Halaman Selanjutnya"
            >
              <span className="hidden md:inline">Selanjutnya</span>
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              disabled={tugPage >= tugTotalPages || tugTotalPages <= 1}
              onClick={() => setTugPage(tugTotalPages)}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed"
              title="Halaman Terakhir"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 4. MODAL POPUP: VIEW DETAILS DIALOG */}
      {/* ========================================================= */}
      {isDetailsOpen && activeMR && (
        <div className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="bg-white border border-slate-205 rounded-xl shadow-2xl max-w-4xl w-full font-sans overflow-hidden my-8 flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-205 bg-slate-50 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-indigo-50 p-2 rounded-lg border border-indigo-100">
                  <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
                </div>
                <div>
                  <h3 className="text-sm font-black font-display text-slate-950 tracking-wider uppercase flex items-center gap-2">
                    {activeMR.request_number}
                    {renderApprovalStatus(activeMR)}
                  </h3>
                  <p className="text-[10px] text-slate-500 font-mono">
                    Diajukan: {activeMR.created_at ? new Date(activeMR.created_at).toLocaleString("id-ID") : "-"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  type="button"
                  onClick={() => {
                    setSelectedSPKForCritical(activeMR.spk_number || activeMR.work_order_ref || "");
                    setIsCriticalModalOpen(true);
                  }}
                  className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold border border-rose-200 rounded-lg text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Cek perbandingan spare part critical SPK ini antara TUG 5 dan TUG 6"
                >
                  <AlertOctagon className="w-3.5 h-3.5 text-rose-600" />
                  <span>Cek Item Critical SPK Ini</span>
                </button>
                <button 
                  onClick={() => setIsDetailsOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              
              {/* Timeline Flow */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <h4 className="text-[9px] font-black font-mono uppercase tracking-widest text-slate-400 mb-3 text-center">
                  TUG 6 MATERIAL REQUEST LIFECYCLE STATE LOG
                </h4>
                <div className="flex items-center justify-between max-w-2xl mx-auto">
                  <div className="flex flex-col items-center">
                    <div className="w-7 h-7 rounded-full border bg-emerald-50 border-emerald-550 text-emerald-600 text-xs font-mono font-bold flex items-center justify-center">1</div>
                    <span className="text-[9px] font-mono font-semibold mt-1 text-slate-500">Draft</span>
                  </div>
                  <div className={`flex-1 h-0.5 ${["Submitted", "Approved", "Processed", "Rejected"].includes(activeMR.status) ? "bg-emerald-500" : "bg-slate-200"}`}></div>
                  
                  <div className="flex flex-col items-center">
                    <div className={`w-7 h-7 rounded-full border text-xs font-mono font-bold flex items-center justify-center ${
                      activeMR.status === "Submitted"
                        ? "bg-blue-600 border-blue-600 text-white shadow"
                        : ["Approved", "Processed"].includes(activeMR.status)
                          ? "bg-emerald-50 border-emerald-500 text-emerald-600"
                          : "bg-white border-slate-200 text-slate-300"
                    }`}>2</div>
                    <span className="text-[9px] font-mono font-semibold mt-1 text-slate-500">Submitted</span>
                  </div>
                  <div className={`flex-1 h-0.5 ${["Approved", "Processed"].includes(activeMR.status) ? "bg-emerald-500" : "bg-slate-200"}`}></div>
                  
                  <div className="flex flex-col items-center">
                    <div className={`w-7 h-7 rounded-full border text-xs font-mono font-bold flex items-center justify-center ${
                      activeMR.status === "Approved"
                        ? "bg-emerald-600 border-emerald-600 text-white shadow"
                        : activeMR.status === "Processed"
                          ? "bg-emerald-50 border-emerald-500 text-emerald-600"
                          : activeMR.status === "Rejected"
                            ? "bg-rose-100 border-rose-500 text-rose-600 font-bold"
                            : "bg-white border-slate-200 text-slate-300"
                    }`}>{activeMR.status === "Rejected" ? "X" : "3"}</div>
                    <span className="text-[9px] font-mono font-semibold mt-1 text-slate-500">
                      {activeMR.status === "Rejected" ? "Rejected" : "Approved"}
                    </span>
                  </div>
                  <div className={`flex-1 h-0.5 ${activeMR.status === "Processed" ? "bg-emerald-500" : "bg-slate-200"}`}></div>
                  
                  <div className="flex flex-col items-center">
                    <div className={`w-7 h-7 rounded-full border text-xs font-mono font-bold flex items-center justify-center ${
                      activeMR.status === "Processed"
                        ? "bg-amber-500 border-amber-500 text-slate-900 shadow font-black"
                        : "bg-white border-slate-200 text-slate-300"
                    }`}>4</div>
                    <span className="text-[9px] font-mono font-semibold mt-1 text-slate-500">Processed</span>
                  </div>
                </div>
              </div>

              {/* 3-Level Approval & Signature Stepper */}
              <div className="bg-slate-900 text-white rounded-xl p-4 border border-slate-800 space-y-3">
                <div className="flex justify-between items-center border-b border-slate-800 pb-2.5">
                  <span className="text-xs font-black font-display uppercase tracking-wider text-slate-200 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    Status Persetujuan Berjenjang & Tanda Tangan Digital (4-Tahap TTD)
                  </span>
                  <span className="text-[10px] font-mono bg-slate-800 text-slate-300 px-2 py-0.5 rounded border border-slate-700 font-bold uppercase">
                    Document Status: {activeMR.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                  
                  {/* TAHAP 1: ALDI HIDAYAT (PETUGAS GUDANG) */}
                  <div className={`p-3.5 rounded-xl border flex flex-col justify-between ${activeMR.aldi_signed ? 'bg-teal-950/40 border-teal-500/40 text-teal-100' : 'bg-slate-800/80 border-slate-700 text-slate-300'}`}>
                    <div>
                      <div className="flex justify-between items-center text-[10px] font-mono text-slate-400">
                        <span>TAHAP 1: PETUGAS GUDANG</span>
                        {activeMR.aldi_signed ? (
                          <span className="bg-teal-500/20 text-teal-300 px-2 py-0.5 rounded border border-teal-500/40 font-bold">✓ SIGNED</span>
                        ) : (
                          <span className="bg-amber-500/20 text-amber-400 px-2 py-0.5 rounded border border-amber-500/40 font-bold">⏳ PENDING</span>
                        )}
                      </div>
                      <div className="font-bold text-xs text-white mt-1.5">Aldi Hidayat</div>
                      <div className="text-[10px] text-teal-300 font-mono">Petugas Gudang</div>
                    </div>

                    {activeMR.aldi_signed ? (
                      <div className="mt-3 pt-2 border-t border-teal-500/30 flex items-center justify-between gap-2">
                        <div className="text-[9.5px] font-mono text-teal-300">
                          ✓ TTD: {activeMR.aldi_signed_at ? new Date(activeMR.aldi_signed_at).toLocaleString("id-ID") : "Terverifikasi"}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await onUpdateRequest(activeMR.id, {
                              aldi_signed: false,
                              aldi_signed_at: undefined,
                              aldi_signature_url: undefined
                            });
                          }}
                          className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded text-[9.5px] font-sans cursor-pointer transition-colors shadow-2xs shrink-0"
                          title="Batalkan Tanda Tangan / Jadikan Tidak Di-approve"
                        >
                          Batal Approve
                        </button>
                      </div>
                    ) : isAldiRole ? (
                      <button
                        onClick={async () => {
                          const now = new Date().toISOString();
                          await onUpdateRequest(activeMR.id, {
                            aldi_signed: true,
                            aldi_signed_at: now,
                            aldi_signature_url: ALDI_SIGNATURE_URL,
                            status: activeMR.status === "Draft" ? "Submitted" : activeMR.status
                          });
                        }}
                        className="mt-3 w-full py-2 bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Setujui & TTD (Aldi)
                      </button>
                    ) : (
                      <div className="mt-3 text-[9.5px] text-slate-400 font-mono italic">
                        🔒 Memerlukan login <strong>aldi</strong> (Petugas Gudang)
                      </div>
                    )}
                  </div>
                  
                  {/* TAHAP 2: ALFIN */}
                  <div className={`p-3.5 rounded-xl border flex flex-col justify-between ${activeMR.alfin_signed ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100' : 'bg-slate-800/80 border-slate-700 text-slate-300'}`}>
                    <div>
                      <div className="flex justify-between items-center text-[10px] font-mono text-slate-400">
                        <span>TAHAP 2: KEPALA GUDANG</span>
                        {activeMR.alfin_signed ? (
                          <span className="bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded border border-emerald-500/40 font-bold">✓ SIGNED</span>
                        ) : (
                          <span className="bg-amber-500/20 text-amber-400 px-2 py-0.5 rounded border border-amber-500/40 font-bold">⏳ PENDING</span>
                        )}
                      </div>
                      <div className="font-bold text-xs text-white mt-1.5">Maghfur Muhammad Alfin</div>
                      <div className="text-[10px] text-slate-400">Kepala Gudang</div>
                    </div>

                    {activeMR.alfin_signed ? (
                      <div className="mt-3 pt-2 border-t border-emerald-500/30 text-[9.5px] font-mono text-emerald-300">
                        ✓ TTD Digital dibubuhkan: {activeMR.alfin_signed_at ? new Date(activeMR.alfin_signed_at).toLocaleString("id-ID") : "Terverifikasi"}
                      </div>
                    ) : isAlfinRole ? (
                      <button
                        onClick={async () => {
                          const now = new Date().toISOString();
                          await onUpdateRequest(activeMR.id, {
                            alfin_signed: true,
                            alfin_signed_at: now,
                            alfin_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=MaghfurAlfin",
                            status: activeMR.status === "Draft" ? "Submitted" : activeMR.status
                          });
                        }}
                        className="mt-3 w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Setujui & TTD (Kepala Gudang)
                      </button>
                    ) : (
                      <div className="mt-3 text-[9.5px] text-slate-400 font-mono italic">
                        🔒 Memerlukan login akun <strong>alfin</strong> (Kepala Gudang)
                      </div>
                    )}
                  </div>

                  {/* TAHAP 3: EMIR */}
                  <div className={`p-3.5 rounded-xl border flex flex-col justify-between ${activeMR.emir_signed ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100' : 'bg-slate-800/80 border-slate-700 text-slate-300'}`}>
                    <div>
                      <div className="flex justify-between items-center text-[10px] font-mono text-slate-400">
                        <span>TAHAP 3: MANAGER LOGISTIK</span>
                        {activeMR.emir_signed ? (
                          <span className="bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded border border-emerald-500/40 font-bold">✓ SIGNED</span>
                        ) : (
                          <span className="bg-amber-500/20 text-amber-400 px-2 py-0.5 rounded border border-amber-500/40 font-bold">⏳ PENDING</span>
                        )}
                      </div>
                      <div className="font-bold text-xs text-white mt-1.5">Mohamat Emir Ferdian</div>
                      <div className="text-[10px] text-slate-400">Manager Logistik</div>
                    </div>

                    {activeMR.emir_signed ? (
                      <div className="mt-3 pt-2 border-t border-emerald-500/30 text-[9.5px] font-mono text-emerald-300">
                        ✓ TTD Digital dibubuhkan: {activeMR.emir_signed_at ? new Date(activeMR.emir_signed_at).toLocaleString("id-ID") : "Terverifikasi"}
                      </div>
                    ) : isEmirRole ? (
                      <button
                        onClick={async () => {
                          const now = new Date().toISOString();
                          await onUpdateRequest(activeMR.id, {
                            emir_signed: true,
                            emir_signed_at: now,
                            emir_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=EmirFerdian"
                          });
                        }}
                        className="mt-3 w-full py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Setujui & TTD (Emir)
                      </button>
                    ) : (
                      <div className="mt-3 text-[9.5px] text-slate-400 font-mono italic">
                        🔒 Memerlukan login <strong>emir</strong>
                      </div>
                    )}
                  </div>

                  {/* TAHAP 4: SUMBONO */}
                  <div className={`p-3.5 rounded-xl border flex flex-col justify-between ${activeMR.sumbono_signed ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100' : 'bg-slate-800/80 border-slate-700 text-slate-300'}`}>
                    <div>
                      <div className="flex justify-between items-center text-[10px] font-mono text-slate-400">
                        <span>TAHAP 4: VP RENDALHAR</span>
                        {activeMR.sumbono_signed ? (
                          <span className="bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded border border-emerald-500/40 font-bold">✓ SIGNED</span>
                        ) : (
                          <span className="bg-amber-500/20 text-amber-400 px-2 py-0.5 rounded border border-amber-500/40 font-bold">⏳ PENDING</span>
                        )}
                      </div>
                      <div className="font-bold text-xs text-white mt-1.5">Sumbono</div>
                      <div className="text-[10px] text-slate-400">VP Rendalhar</div>
                    </div>

                    {activeMR.sumbono_signed ? (
                      <div className="mt-3 pt-2 border-t border-emerald-500/30 text-[9.5px] font-mono text-emerald-300">
                        ✓ TTD Digital dibubuhkan: {activeMR.sumbono_signed_at ? new Date(activeMR.sumbono_signed_at).toLocaleString("id-ID") : "Disahkan"}
                      </div>
                    ) : isSumbonoRole ? (
                      <button
                        onClick={async () => {
                          const now = new Date().toISOString();
                          await onUpdateRequest(activeMR.id, {
                            sumbono_signed: true,
                            sumbono_signed_at: now,
                            sumbono_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=Sumbono",
                            status: "Approved"
                          });
                        }}
                        className="mt-3 w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Sahkan & TTD (Sumbono)
                      </button>
                    ) : (
                      <div className="mt-3 text-[9.5px] text-slate-400 font-mono italic">
                        🔒 Memerlukan login <strong>sumbono</strong>
                      </div>
                    )}
                  </div>

                </div>
              </div>

              {/* Informational Bento Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 leading-relaxed text-xs">
                
                {/* Panel 1 */}
                <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-2.5">
                  <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1 flex items-center gap-1">
                    <Anchor className="w-3.5 h-3.5 text-slate-400" />
                    Informasi Kapal & Pemohon
                  </h4>
                  <div className="flex justify-between border-b border-slate-100 pb-1 font-mono text-[11px]">
                    <span className="text-slate-400">Request Number:</span>
                    <span className="text-indigo-700 font-bold">{activeMR.request_number}</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1 font-mono text-[11px]">
                    <span className="text-slate-400">Tanggal TUG 6:</span>
                    <span className="text-slate-800 font-semibold">{activeMR.request_date ? new Date(activeMR.request_date).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "-"}</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1">
                    <span className="text-slate-400">Kepala Bagian / Pemohon:</span>
                    <span className="text-slate-800 font-bold">{activeMR.requester_name}</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1">
                    <span className="text-slate-400">Nama Kapal:</span>
                    <span className="text-blue-700 font-bold">{activeMR.vessel_name}</span>
                  </div>
                  <div className="flex justify-between pb-1">
                    <span className="text-slate-400">🏢 Depo Gudang:</span>
                    <span className="text-slate-800 font-semibold">{activeMR.warehouse_name}</span>
                  </div>
                </div>

                {/* Panel 2 */}
                <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-2.5">
                  <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    Dokumen & Referensi Akuntansi
                  </h4>
                  <div className="flex justify-between border-b border-slate-100 pb-1 font-mono text-[11px]">
                    <span className="text-slate-400">No. Perintah Kerja:</span>
                    <span className="text-slate-800 font-black text-rose-600">{activeMR.work_order_ref || "TIADA"}</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1 font-mono text-[11px]">
                    <span className="text-slate-400">Kode Akun ERP:</span>
                    <span className="text-indigo-700 font-extrabold">{activeMR.account_code || "TIADA"}</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1 font-mono text-[11px]">
                    <span className="text-slate-400">Kode Fungsi Layanan:</span>
                    <span className="text-emerald-700 font-extrabold">{activeMR.function_code || "TIADA"}</span>
                  </div>
                  <div className="pt-0.5">
                    <span className="text-slate-400 block mb-1">Alamat Distribusi Fisik:</span>
                    <span className="text-slate-700 block bg-white p-2 rounded border border-slate-200 italic leading-tight text-[11px]">
                      {activeMR.delivery_address || "Pelabuhan Merak Mas, Cilegon, Banten"}
                    </span>
                  </div>
                </div>

              </div>

              {/* Remarks/Reject Reason Log */}
              {activeMR.remarks && (
                <div className="bg-amber-50/50 border border-amber-200 p-4 rounded-xl text-xs flex items-start gap-2.5 text-slate-700">
                  <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                  <div>
                    <strong>Pemberitahuan & Approval Ledger Remark:</strong>
                    <p className="whitespace-pre-wrap mt-1 leading-relaxed font-sans">{activeMR.remarks}</p>
                  </div>
                </div>
              )}

              {/* Items List inside Modal */}
              {(() => {
                const items = activeMR.items || [];
                const critItems = items.filter(itm => checkIsCriticalPart(itm, criticalParts).isCritical);
                const critCount = critItems.length;
                const totalCount = items.length;

                return (
                  <div className="space-y-2">
                    <div className={`p-3 rounded-xl flex items-center justify-between gap-3 text-xs border ${
                      critCount > 0 ? "bg-rose-50/70 border-rose-200/80" : "bg-slate-50 border-slate-200"
                    }`}>
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${critCount > 0 ? "bg-rose-500 animate-pulse" : "bg-emerald-500"}`}></span>
                        <span className={`font-bold ${critCount > 0 ? "text-rose-900" : "text-slate-800"}`}>
                          {critCount > 0 
                            ? `Status Material: Memuat ${critCount} Suku Cadang Critical dari total ${totalCount} item (Sesuai Master Critical FIKRI.xlsx)` 
                            : `Seluruh ${totalCount} item suku cadang merupakan suku cadang standar / reguler`}
                        </span>
                      </div>
                      <span className={`font-mono font-bold text-[10px] px-2.5 py-0.5 rounded-full ${
                        critCount > 0 ? "bg-rose-200/80 text-rose-900 border border-rose-300" : "bg-slate-200 text-slate-700"
                      }`}>
                        {critCount} DARI {totalCount} ITEM CRITICAL
                      </span>
                    </div>

                    <h4 className="text-[10px] font-black font-mono uppercase tracking-widest text-slate-500 flex items-center justify-between">
                      <span>RINCIAN DAFTAR MATERIAL SUKU CADANG (TUG 6)</span>
                      <span className="bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full font-bold text-indigo-800 text-[9.5px]">
                        Total {totalCount} Item ({critCount} Critical)
                      </span>
                    </h4>

                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 text-slate-700 text-[10px] font-mono uppercase tracking-wider border-b border-slate-200">
                            <th className="py-2.5 px-4 font-black w-12 text-center">No</th>
                            <th className="py-2.5 px-3 font-semibold">Nama Suku Cadang Kapal</th>
                            <th className="py-2.5 px-3 font-semibold">Part Number / SKU</th>
                            <th className="py-2.5 px-3 w-20 text-center font-semibold">Satuan</th>
                            <th className="py-2.5 px-3 w-32 text-center font-semibold text-slate-500">Rata2 Pemakaian</th>
                            <th className="py-2.5 px-3 w-32 text-center font-semibold text-slate-500">Sisa Stok Sedia</th>
                            <th className="py-2.5 px-3 w-32 text-center font-bold text-blue-800 bg-blue-50/30">Requested Qty</th>
                            <th className="py-2.5 px-3 w-36 text-center font-semibold">Status Barang</th>
                            <th className="py-2.5 px-3 font-semibold">Keterangan / Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs text-slate-800">
                          {items.map((itm, idx) => {
                            const isCrit = checkIsCriticalPart(itm, criticalParts).isCritical;
                            return (
                              <tr key={idx} className={isCrit ? "bg-rose-50/30 hover:bg-rose-50/50" : "hover:bg-slate-50/50"}>
                                <td className="py-2.5 px-4 text-center font-mono text-slate-400 font-bold">{idx + 1}</td>
                                <td className="py-2.5 px-3 text-slate-900 font-bold">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span>{itm.spare_part_name}</span>
                                    {isCrit && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[8.5px] font-black bg-rose-100 text-rose-700 border border-rose-200 shadow-2xs">
                                        🔴 ITEM CRITICAL
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 font-mono text-slate-650 font-bold">{itm.part_number}</td>
                                <td className="py-2.5 px-3 text-center uppercase font-mono">{itm.unit}</td>
                                <td className="py-2.5 px-3 text-center font-mono">{itm.avg_monthly_usage !== undefined ? itm.avg_monthly_usage : 1}</td>
                                <td className="py-2.5 px-3 text-center font-mono">{itm.remaining_stock !== undefined ? itm.remaining_stock : 0}</td>
                                <td className="py-2.5 px-3 text-center font-mono font-black text-blue-850 bg-blue-50/10 text-xs">{itm.requested_qty}</td>
                                <td className="py-2.5 px-3 text-center">
                                  <span className={`px-2 py-0.5 rounded-full font-bold text-[9px] uppercase border inline-block ${
                                    itm.item_status === "Pending"
                                      ? "bg-amber-50 text-amber-700 border-amber-200"
                                      : itm.item_status === "Returned"
                                        ? "bg-rose-50 text-rose-700 border-rose-200"
                                        : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  }`}>
                                    {itm.item_status === "Pending" ? "Belum Datang" : itm.item_status === "Returned" ? "Diretur" : "Sudah Datang"}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3">
                                  <span className={`inline-block px-2 py-1 rounded text-[11px] font-medium leading-snug ${
                                    isCrit 
                                      ? "bg-rose-50 text-rose-900 border border-rose-200 font-semibold" 
                                      : "bg-slate-50 text-slate-700 border border-slate-200"
                                  }`}>
                                    {itm.notes || "-"}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

            </div>

            {/* Modal Bottom Actions Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-205 flex flex-col sm:flex-row justify-between items-center gap-3 shrink-0">
              
              {/* Left Action group: View/Print TUG 6 */}
              <div>
                <button
                  onClick={() => {
                    onPreviewTUG6(activeMR);
                  }}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-850 text-white font-mono font-bold text-xs uppercase rounded-lg flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                >
                  <Eye className="w-4 h-4 text-indigo-400" />
                  Preview & Cetak TUG 6
                </button>
              </div>

              {/* Right Action operational modifiers */}
              <div className="flex gap-2">
                
                {/* Edit for draft and rejected */}
                {["Draft", "Rejected"].includes(activeMR.status) && currentUser.role !== UserRole.VIEWER && (
                  <button
                    onClick={() => {
                      setIsDetailsOpen(false);
                      handleStartEdit(activeMR);
                    }}
                    className="px-4 py-2 border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-bold text-xs uppercase rounded-lg transition-colors cursor-pointer"
                  >
                    Edit Permintaan TUG 6
                  </button>
                )}

                {/* Direct Approval for Draft / Submitted */}
                {["Draft", "Submitted"].includes(activeMR.status) && 
                 [UserRole.SUPER_ADMIN, UserRole.WAREHOUSE_ADMIN, UserRole.SUPERINTENDENT].includes(currentUser.role) && (
                  <button
                    onClick={handleApprove}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                  >
                    <CheckCircle className="w-3.5 h-3.5" />
                    Approve TUG 6
                  </button>
                )}

                {/* Submit for Crew (Draft only) */}
                {activeMR.status === "Draft" && currentUser.role === UserRole.VESSEL_CREW && (
                  <button
                    onClick={async () => {
                      if (confirm(`Submit Material Request TUG 6 ${activeMR.request_number}?`)) {
                        await onUpdateRequest(activeMR.id, { status: "Submitted" });
                        setIsDetailsOpen(false);
                      }
                    }}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Submit TUG 6
                  </button>
                )}

                {/* Dispatch Flow for warehouse */}
                {activeMR.status === "Approved" && (currentUser.role === UserRole.WAREHOUSE_ADMIN || currentUser.role === UserRole.SUPER_ADMIN) && (
                  <button
                    onClick={handleMarkProcessed}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-900 border border-amber-400 font-bold text-xs uppercase rounded-lg transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <CheckCircle className="w-3.5 h-3.5 text-slate-900" />
                    Selesaikan Pengiriman
                  </button>
                )}

                <button
                  onClick={() => setIsDetailsOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase rounded-lg transition-colors"
                >
                  Tutup Dialog
                </button>
              </div>

            </div>

          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 5. MODAL POPUP: CREATE / EDIT TRANSACTION FORM */}
      {/* ========================================================= */}
      {(isCreating || isEditing) && (
        <div className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto no-print animate-fade-in">
          <div className="bg-white border border-slate-200/90 rounded-2xl shadow-2xl max-w-5xl w-full font-sans overflow-hidden my-4 sm:my-8 flex flex-col max-h-[92vh]">
            
            {/* Modal Form Header */}
            <div className="px-6 py-4.5 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-indigo-50/30 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-600/10 text-indigo-600 flex items-center justify-center font-bold shadow-2xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-2">
                    <span>{isCreating ? "Isi Data Permintaan Barang Baru (TUG 6)" : `Edit Dokumen TUG 6 — ${activeMR?.request_number}`}</span>
                    <span className="text-[10px] font-semibold uppercase tracking-wider bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">
                      TUG 6 Requisition
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Formulir permintaan pengeluaran material & suku cadang logistik kapal
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsCreating(false);
                  setIsEditing(false);
                  resetForm();
                }}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
                title="Tutup Form"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              
              {/* Form Segment 1: Header metadata */}
              <div className="bg-slate-50/70 border border-slate-200/80 p-5 rounded-2xl space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200/80 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-xs font-bold shadow-xs">
                      1
                    </span>
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      Informasi Dokumen & Pemohon
                    </h4>
                  </div>
                  <span className="text-[11px] text-slate-400 font-medium">Data Header Requisition</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Col 1 */}
                  <div className="space-y-3.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                        Chief Engineer / Pemohon
                      </label>
                      <input
                        type="text"
                        disabled
                        value={currentUser.name}
                        className="w-full bg-slate-100/90 border border-slate-200 rounded-xl text-xs px-3.5 py-2.5 font-semibold text-slate-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                        Tanggal Permintaan
                      </label>
                      <input
                        type="date"
                        value={requestDate}
                        onChange={(e) => setRequestDate(e.target.value)}
                        className="w-full bg-white border border-slate-250 rounded-xl text-xs px-3.5 py-2.5 text-slate-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                      />
                    </div>
                  </div>

                  {/* Col 2 */}
                  <div className="space-y-3.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                        Depo Logistik (Gudang)
                      </label>
                      <input
                        type="text"
                        value={warehouseName}
                        onChange={(e) => setWarehouseName(e.target.value)}
                        placeholder="Contoh: Gudang Merak"
                        className="w-full bg-white border border-slate-250 rounded-xl text-xs px-3.5 py-2.5 font-medium text-slate-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all placeholder:text-slate-400"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                        Nama Kapal (Vessel Destination) <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={vesselName}
                        onChange={(e) => setVesselName(e.target.value)}
                        className="w-full bg-white border border-slate-250 rounded-xl text-xs px-3.5 py-2.5 font-semibold text-slate-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all cursor-pointer"
                      >
                        {vesselOptions.map(v => (
                          <option key={v} value={v}>{v}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Col 3 */}
                  <div className="space-y-3.5 bg-indigo-50/50 p-3.5 rounded-xl border border-indigo-100/80">
                    <div>
                      <label className="text-xs font-semibold text-indigo-950 flex items-center justify-between mb-1.5">
                        <span>Work Order (SPK WMS)</span>
                        <span className="text-[10px] text-indigo-600 font-normal">Opsional</span>
                      </label>
                      <select
                        value={workOrderRef}
                        onChange={(e) => {
                          const val = e.target.value;
                          setWorkOrderRef(val);
                          const matchedSPK = spkList.find(s => s.spk_number === val);
                          if (matchedSPK) {
                            if (matchedSPK.vessels.length > 0) {
                              setVesselName(matchedSPK.vessels[0].vessel_name);
                            }
                            if (matchedSPK.target_port) {
                              setDeliveryAddress(`Pelabuhan Target: ${matchedSPK.target_port}`);
                            }
                          }
                        }}
                        className="w-full bg-white border border-indigo-200 rounded-xl text-xs px-3 py-2 text-indigo-900 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 shadow-2xs cursor-pointer"
                      >
                        <option value="">-- Hubungkan dengan SPK WMS --</option>
                        {spkList.map(s => (
                          <option key={s.id} value={s.spk_number}>
                            {s.spk_number} &bull; {s.target_port} ({s.status})
                          </option>
                        ))}
                      </select>

                      {(() => {
                        const matchedSPK = spkList.find(s => s.spk_number === workOrderRef);
                        if (!matchedSPK) return null;
                        return (
                          <div className="mt-2.5 p-2.5 bg-white border border-indigo-200/90 rounded-xl shadow-xs text-center space-y-1.5">
                            <span className="text-[10px] font-bold text-indigo-800 block uppercase tracking-tight">
                              ✓ Terdeteksi SPK Aktif!
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const matchedItems = matchedSPK.vessels.flatMap(v =>
                                  v.items.map(it => {
                                    const matchedPart = findMatchingSparePart(parts, it);
                                    const checkCrit = checkIsCriticalPart({ spare_part_name: it.spare_part_name, part_number: it.part_number }, criticalParts);
                                    const isCrit = checkCrit.isCritical;
                                    const finalName = it.spare_part_name || (it as any).part_name || matchedPart?.part_name || "Suku Cadang";
                                    const finalPn = (it.part_number && it.part_number !== "-" && it.part_number !== "(-)")
                                      ? it.part_number
                                      : (matchedPart?.part_number && matchedPart.part_number !== "-" ? matchedPart.part_number : (it.part_number || "-"));
                                    const finalUnit = it.unit || matchedPart?.unit || "PCS";
                                    return {
                                      spare_part_id: matchedPart?.id || it.spare_part_id,
                                      spare_part_name: finalName,
                                      part_number: finalPn,
                                      unit: finalUnit,
                                      avg_monthly_usage: 1,
                                      remaining_stock: matchedPart?.current_stock || 0,
                                      requested_qty: it.qty_to_pick,
                                      is_critical: isCrit,
                                      notes: isCrit
                                        ? `[ITEM CRITICAL] Diimpor dari SPK (TUG 6): ${matchedSPK.spk_number} (${v.vessel_name})`
                                        : `Diimpor dari SPK: ${matchedSPK.spk_number} (${v.vessel_name})`
                                    };
                                  })
                                );

                                if (matchedItems.length === 0) {
                                  alert(`Tidak ditemukan suku cadang pada SPK ${matchedSPK.spk_number}.`);
                                  return;
                                }

                                const critCount = matchedItems.filter(i => i.is_critical).length;
                                if (confirm(`Muat ${matchedItems.length} suku cadang (${critCount} item critical terdeteksi) dari SPK ${matchedSPK.spk_number} ke dalam Form TUG 6?`)) {
                                  setFormItems(matchedItems);
                                }
                              }}
                              className="w-full py-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>Muat Seluruh Item Dari SPK</span>
                            </button>
                            <span className="text-[9px] text-slate-500 block leading-tight">
                              Kapal dalam SPK: {matchedSPK.vessels.map(v => v.vessel_name).join(", ")}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-semibold text-slate-700 block mb-1">Kode Akun</label>
                        <input
                          type="text"
                          value={accountCode}
                          onChange={(e) => setAccountCode(e.target.value)}
                          placeholder="e.g. BPP"
                          className="w-full bg-white border border-slate-200 rounded-lg text-xs px-2.5 py-1.5 font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-slate-700 block mb-1">Fungsi</label>
                        <input
                          type="text"
                          value={functionCode}
                          onChange={(e) => setFunctionCode(e.target.value)}
                          placeholder="e.g. ARMADA"
                          className="w-full bg-white border border-slate-200 rounded-lg text-xs px-2.5 py-1.5 font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  </div>

                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-200/80">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      Alamat Pengantaran Logistik
                    </label>
                    <textarea
                      rows={2}
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Masukkan dermaga, pelabuhan, agen logistik, dsb..."
                      className="w-full bg-white border border-slate-250 p-3 text-xs rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all font-sans placeholder:text-slate-400"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      Catatan Tambahan / Urgensi Operasional
                    </label>
                    <textarea
                      rows={2}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Catatan tambahan TUG 6, instruksi loading cargo dsb..."
                      className="w-full bg-white border border-slate-250 p-3 text-xs rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all font-sans placeholder:text-slate-400"
                    />
                  </div>
                </div>
              </div>

              {/* Form Segment 2: Items Table representation */}
              <div className="space-y-3">
                <div className="flex items-center justify-between pb-1">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-xs font-bold shadow-xs">
                      2
                    </span>
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      Daftar Grid Item Suku Cadang TUG 6
                    </h4>
                  </div>
                  <span className="text-xs font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-3 py-1 rounded-full">
                    Total: <span className="text-indigo-600 font-bold">{formItems.length}</span> item
                  </span>
                </div>

                <div className="border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs bg-white">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[980px]">
                      <thead>
                        <tr className="bg-slate-50/80 text-slate-600 text-[11px] font-semibold border-b border-slate-200">
                          <th className="py-3 px-3 w-12 text-center text-slate-400">No</th>
                          <th className="py-3 px-3.5 min-w-[170px]">Nama Barang</th>
                          <th className="py-3 px-3 min-w-[120px]">No. Part / SKU</th>
                          <th className="py-3 px-3 w-20 text-center">Satuan</th>
                          <th className="py-3 px-3 w-24 text-center text-slate-500">Rerata/Bln</th>
                          <th className="py-3 px-3 w-24 text-center text-slate-500">Stok Depo</th>
                          <th className="py-3 px-3 w-28 text-center font-bold text-indigo-900 bg-indigo-50/60 border-x border-indigo-100">Kebutuhan</th>
                          <th className="py-3 px-3 min-w-[150px] text-center">Status Kedatangan</th>
                          <th className="py-3 px-3 min-w-[220px]">Keterangan Khusus</th>
                          <th className="py-3 px-3 w-16 text-center text-slate-400">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {formItems.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="py-12 px-4 text-center">
                              <div className="max-w-sm mx-auto flex flex-col items-center">
                                <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                                  <Package className="w-6 h-6" />
                                </div>
                                <p className="text-xs font-semibold text-slate-600">Belum ada suku cadang ditambahkan</p>
                                <p className="text-[11px] text-slate-400 mt-0.5">Suku cadang otomatis terisi sesuai dengan SPK WMS yang dipilih.</p>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          formItems.map((itm, idx) => {
                            const isItemCrit = checkIsCriticalPart(itm, criticalParts).isCritical;
                            return (
                              <tr key={idx} className={isItemCrit ? "bg-rose-50/30 hover:bg-rose-50/60 transition-colors" : "hover:bg-slate-50/60 transition-colors"}>
                                <td className="py-3 px-3 text-center text-slate-400 font-semibold">{idx + 1}</td>
                                <td className="py-3 px-3.5 text-slate-900 font-bold">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span>{itm.spare_part_name}</span>
                                    {isItemCrit && (
                                      <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-rose-100 text-rose-700 border border-rose-250 shadow-2xs">
                                        CRITICAL
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 px-3">
                                  <span className="font-mono text-xs text-slate-600 bg-slate-100/80 px-2 py-0.5 rounded-md inline-block">
                                    {itm.part_number}
                                  </span>
                                </td>
                                <td className="py-3 px-3 text-center uppercase font-medium text-slate-600">{itm.unit}</td>
                                <td className="py-3 px-3 text-center font-medium text-slate-600">{itm.avg_monthly_usage}</td>
                                <td className="py-3 px-3 text-center font-semibold text-slate-700">{itm.remaining_stock}</td>
                                <td className="py-3 px-3 text-center border-x border-indigo-50/80 bg-indigo-50/30">
                                  <span className="inline-block bg-indigo-100/80 text-indigo-700 font-bold px-3 py-1 rounded-lg text-xs">
                                    {itm.requested_qty}
                                  </span>
                                </td>
                                <td className="py-3 px-3 text-center">
                                  <select
                                    value={itm.item_status || "Arrived"}
                                    onChange={(e) => handleUpdateFormItemStatus(idx, e.target.value as any)}
                                    className={`text-xs font-semibold rounded-lg px-2.5 py-1.5 focus:outline-none transition-all border cursor-pointer ${
                                      itm.item_status === "Pending"
                                        ? "bg-amber-50 text-amber-800 border-amber-200/90 focus:ring-2 focus:ring-amber-500/20"
                                        : itm.item_status === "Returned"
                                          ? "bg-rose-50 text-rose-800 border-rose-200/90 focus:ring-2 focus:ring-rose-500/20"
                                          : "bg-emerald-50 text-emerald-800 border-emerald-200/90 focus:ring-2 focus:ring-emerald-500/20"
                                    }`}
                                  >
                                    <option value="Arrived">Sudah Datang</option>
                                    <option value="Pending">Belum Datang</option>
                                    <option value="Returned">Diretur</option>
                                  </select>
                                </td>
                                <td className="py-3 px-3">
                                  <input
                                    type="text"
                                    value={itm.notes || ""}
                                    onChange={(e) => handleUpdateFormItemNotes(idx, e.target.value)}
                                    placeholder="Tulis catatan (opsional)..."
                                    className={`w-full rounded-xl px-3 py-1.5 text-xs outline-none transition-all ${
                                      isItemCrit 
                                        ? "bg-rose-50 border border-rose-300 text-rose-950 font-medium focus:ring-2 focus:ring-rose-500/20" 
                                        : "bg-white border border-slate-200 hover:border-slate-300 text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 shadow-2xs"
                                    }`}
                                  />
                                </td>
                                <td className="py-3 px-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveFormItem(idx)}
                                    className="p-1.5 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                                    title="Hapus baris item"
                                  >
                                    <Trash2 className="w-4 h-4 ml-auto mr-auto" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

            </div>

            {/* Modal Form Bottom Footer Panel */}
            <div className="p-4 sm:px-6 bg-slate-50/80 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <span className="text-xs text-slate-500 hidden sm:inline">
                Pastikan data kebutuhan logistik kapal telah dicek sebelum disimpan.
              </span>
              <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreating(false);
                    setIsEditing(false);
                    resetForm();
                  }}
                  className="px-4 py-2.5 bg-white border border-slate-250 text-slate-700 text-xs font-semibold rounded-xl hover:bg-slate-100 hover:text-slate-900 transition-all cursor-pointer shadow-2xs"
                >
                  Batalkan
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveRequest("Draft")}
                  className="px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl transition-all shadow-2xs hover:shadow-xs cursor-pointer flex items-center gap-2"
                >
                  <Save className="w-4 h-4 text-slate-500" />
                  Simpan Draft TUG 6
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveRequest("Submitted")}
                  className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white text-xs font-bold rounded-xl transition-all shadow-md shadow-indigo-200 hover:shadow-lg hover:shadow-indigo-300 cursor-pointer flex items-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  Submit Permintaan TUG 6
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 7. MODAL POPUP: SPK AUTOMATIC BATCH SYNCHRONIZATION MODAL */}
      {/* ========================================================= */}
      {showSyncConfirmation && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print animate-fade-in">
          <div className="bg-white border border-slate-300 rounded-xl shadow-2xl max-w-md w-full font-sans overflow-hidden animate-zoom-in">
            <div className="p-4 border-b border-indigo-100 bg-indigo-50/50 flex justify-between items-center">
              <div className="flex items-center gap-2 text-indigo-800 font-black font-display uppercase tracking-wider text-xs">
                <span>⚡ Sinkronisasi Register SPK (TUG 6)</span>
              </div>
              <button 
                onClick={() => {
                  if (!isSyncing) setShowSyncConfirmation(false);
                }} 
                className="text-slate-400 hover:text-slate-600 disabled:opacity-50"
                disabled={isSyncing}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="p-3 bg-indigo-50/60 border border-indigo-105 rounded-lg flex items-start gap-2.5">
                <span className="text-xl">✨</span>
                <div className="text-xs text-indigo-900 leading-relaxed font-semibold">
                  Sistem mendeteksi <span className="font-extrabold text-indigo-700">{pendingSyncList.length} Surat Perintah Kerja (SPK)</span> eksternal baru dari WMS yang belum memiliki form TUG 6 (Permintaan Barang) di modul ini.
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5 no-print">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Pilih SPK yang akan disinkronisasi ({selectedSyncIds.length} terpilih):</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isSyncing}
                      onClick={() => setSelectedSyncIds(pendingSyncList.map(s => s.id))}
                      className="text-[10px] text-indigo-600 hover:text-indigo-800 font-bold disabled:opacity-50"
                    >
                      Pilih Semua
                    </button>
                    <span className="text-slate-300 text-[10px]">|</span>
                    <button
                      type="button"
                      disabled={isSyncing}
                      onClick={() => setSelectedSyncIds([])}
                      className="text-[10px] text-slate-500 hover:text-slate-700 font-bold disabled:opacity-50"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg max-h-[180px] overflow-y-auto divide-y divide-slate-100 bg-slate-50/50">
                  {pendingSyncList.map((spk) => {
                    const totalParts = spk.vessels.reduce((acc, v) => acc + v.items.length, 0);
                    const isChecked = selectedSyncIds.includes(spk.id);
                    return (
                      <div 
                        key={spk.id} 
                        onClick={() => {
                          if (isSyncing) return;
                          if (isChecked) {
                            setSelectedSyncIds(selectedSyncIds.filter(id => id !== spk.id));
                          } else {
                            setSelectedSyncIds([...selectedSyncIds, spk.id]);
                          }
                        }}
                        className={`p-3 flex items-center gap-3 text-xs hover:bg-slate-100 cursor-pointer transition-colors ${
                          isChecked ? "bg-indigo-50/30" : ""
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          disabled={isSyncing}
                          className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:opacity-50"
                        />
                        <div className="flex-1">
                          <div className="font-mono font-bold text-slate-800">{spk.spk_number}</div>
                          <div className="text-[10px] text-slate-500 font-semibold">{spk.target_port}</div>
                        </div>
                        <div className="text-right">
                          <span className="inline-block bg-indigo-100 text-indigo-800 font-bold text-[9px] px-1.5 py-0.5 rounded-full uppercase">
                            {totalParts} Suku Cadang
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-2.5 rounded border border-slate-200/80 font-semibold">
                Suku cadang, detail kapal, pelabuhan target, dan operator akan terpetakan secara otomatis dan tersimpan dalam status <span className="text-indigo-700 font-extrabold">DRAFT</span> TUG 6.
              </div>
            </div>
            <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 text-xs">
              <button
                disabled={isSyncing}
                onClick={() => setShowSyncConfirmation(false)}
                className="px-4 py-2 border border-slate-300 font-bold text-slate-700 rounded-lg hover:bg-slate-100 disabled:opacity-50"
              >
                Batalkan
              </button>
              <button
                disabled={isSyncing}
                onClick={executeBatchSync}
                className={`px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-sm cursor-pointer ${
                  isSyncing ? "opacity-70 cursor-not-allowed" : ""
                }`}
              >
                {isSyncing ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                    <span>Mensinkronkan...</span>
                  </>
                ) : (
                  <span>Ya, Sinkronkan TUG 6 Sekarang!</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Print ZIP Modal for TUG 6 */}
      <BatchPrintZipModal
        isOpen={isBatchZipModalOpen}
        type="tug6"
        requests={requests}
        signatures={signatures}
        onClose={() => setIsBatchZipModalOpen(false)}
        onPrintEmptyReport={(emptyReq) => onPreviewTUG6(emptyReq)}
      />

      {/* ========================================================= */}
      {/* 5. MODAL: CEK & FILTER ITEM CRITICAL TUG 6 (CROSS-CHECK TUG 5 BERDASARKAN SPK) */}
      {/* ========================================================= */}
      {isCriticalModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto no-print animate-in fade-in duration-200">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-6xl w-full font-sans overflow-hidden my-4 flex flex-col max-h-[92vh]">
            
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-200 bg-gradient-to-r from-rose-900 via-rose-800 to-slate-900 text-white flex justify-between items-start shrink-0">
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 bg-rose-500/20 border border-rose-400/30 rounded-xl text-rose-300 shrink-0">
                  <AlertOctagon className="w-6 h-6 text-rose-300 animate-pulse" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-rose-500/30 text-rose-200 border border-rose-400/40">
                      CRITICAL MONITORING
                    </span>
                    <span className="text-xs text-rose-200 font-mono">
                      CROSS-CHECK TUG 5 &bull; REALISASI TUG 6
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-white/10 text-rose-200 border border-white/20">
                      Acuan: Master Critical Spare Parts ({criticalParts.length} Item)
                    </span>
                  </div>
                  <h2 className="text-lg font-black font-display tracking-tight text-white mt-1">
                    Pusat Analisis &amp; Filter Item Critical TUG 6
                  </h2>
                  <p className="text-xs text-rose-100/90 font-medium mt-0.5">
                    Memfilter suku cadang dari dokumen <strong className="text-white">TUG 5</strong> yang terdaftar dalam Master Database <strong className="text-white font-mono">Critical Spare Parts TUG 6</strong> dan membandingkan realisasi pengeluarannya di form <strong className="text-white">TUG 6</strong> berdasarkan nomor SPK.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCriticalModalOpen(false)}
                className="p-1.5 text-rose-200 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Sub-Header: Searchable SPK Selector & Meta Banner */}
            <div className="p-4 bg-slate-50/90 border-b border-slate-200 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shrink-0">
              <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                
                {/* Modern Custom Searchable SPK Combobox */}
                <div className="relative w-full sm:w-96">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] font-mono font-bold text-slate-500 uppercase tracking-wider">
                      NOMOR SPK BER-ITEM CRITICAL:
                    </label>
                    <span className="text-[10px] font-mono font-bold text-rose-600 bg-rose-50 border border-rose-200/80 px-2 py-0.5 rounded-full">
                      {availableSPKList.length} SPK Ditemukan
                    </span>
                  </div>

                  {/* Trigger Button */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsSPKPickerOpen(!isSPKPickerOpen);
                      setSpkSearchQuery("");
                    }}
                    className={`w-full p-2.5 bg-white border rounded-xl font-mono text-xs text-left flex items-center justify-between gap-2 transition-all shadow-2xs cursor-pointer ${
                      isSPKPickerOpen 
                        ? "border-rose-500 ring-2 ring-rose-500/20 shadow-md" 
                        : "border-slate-300 hover:border-slate-400"
                    }`}
                  >
                    {selectedSPKMeta ? (
                      <div className="flex items-center gap-2 truncate min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-600 shrink-0 animate-pulse"></span>
                        <div className="truncate min-w-0">
                          <span className="font-bold text-slate-900 block truncate leading-tight">
                            {selectedSPKMeta.spk}
                          </span>
                          <span className="text-[10px] font-sans text-slate-500 flex items-center gap-1.5 truncate">
                            <span className="font-semibold text-slate-700">{selectedSPKMeta.vessel}</span>
                            <span className="text-rose-600 font-bold bg-rose-50 px-1.5 py-0.2 rounded font-mono text-[9.5px]">
                              {selectedSPKMeta.criticalCount} Critical
                            </span>
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-slate-400 font-sans text-xs">
                        <Search className="w-4 h-4 text-slate-400" />
                        <span>Pilih nomor SPK critical...</span>
                      </div>
                    )}
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0 ${isSPKPickerOpen ? "rotate-180 text-rose-600" : ""}`} />
                  </button>

                  {/* Floating Searchable Popover Menu */}
                  {isSPKPickerOpen && (
                    <>
                      {/* Click-outside backdrop */}
                      <div 
                        className="fixed inset-0 z-30" 
                        onClick={() => setIsSPKPickerOpen(false)}
                      />

                      <div className="absolute left-0 top-full mt-1.5 w-full sm:w-[440px] bg-white border border-slate-200 rounded-2xl shadow-2xl z-40 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                        {/* Search Bar inside Popover */}
                        <div className="p-3 border-b border-slate-100 bg-slate-50/80">
                          <div className="relative">
                            <input
                              type="text"
                              autoFocus
                              placeholder="Cari no. SPK, nama kapal, atau target port..."
                              value={spkSearchQuery}
                              onChange={(e) => setSpkSearchQuery(e.target.value)}
                              className="w-full bg-white border border-slate-300 text-slate-800 py-2 pl-8.5 pr-8 text-xs rounded-xl outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500 font-sans shadow-2xs"
                            />
                            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
                            {spkSearchQuery && (
                              <button
                                type="button"
                                onClick={() => setSpkSearchQuery("")}
                                className="p-1 text-slate-400 hover:text-slate-600 absolute right-2 top-2 rounded-md hover:bg-slate-100"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="flex items-center justify-between mt-2 px-1 text-[10px] font-mono text-slate-400">
                            <span>SPK DENGAN SPAREPART CRITICAL</span>
                            <span>{filteredAvailableSPKs.length} dari {availableSPKList.length}</span>
                          </div>
                        </div>

                        {/* SPK List Items */}
                        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 p-1">
                          {filteredAvailableSPKs.length === 0 ? (
                            <div className="p-6 text-center text-slate-400 text-xs font-sans">
                              <AlertOctagon className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                              <span>Tidak ada SPK critical yang cocok.</span>
                            </div>
                          ) : (
                            filteredAvailableSPKs.map((s) => {
                              const isSelected = s.spk === selectedSPKForCritical;
                              return (
                                <button
                                  key={s.spk}
                                  type="button"
                                  onClick={() => {
                                    setSelectedSPKForCritical(s.spk);
                                    setIsSPKPickerOpen(false);
                                  }}
                                  className={`w-full p-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                    isSelected 
                                      ? "bg-rose-50/80 text-rose-950 font-bold border border-rose-200" 
                                      : "hover:bg-slate-50 text-slate-700"
                                  }`}
                                >
                                  <div className="flex items-start gap-2.5 min-w-0">
                                    <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0 mt-1.5 animate-pulse"></span>
                                    <div className="min-w-0">
                                      <span className="font-mono text-xs font-bold text-slate-900 block truncate">
                                        {s.spk}
                                      </span>
                                      <div className="flex items-center gap-2 text-[10.5px] text-slate-500 font-sans mt-0.5">
                                        <span className="flex items-center gap-1 font-semibold text-slate-700 truncate">
                                          <Anchor className="w-3 h-3 text-blue-600 shrink-0" />
                                          <span className="truncate">{s.vessel}</span>
                                        </span>
                                        {s.port && (
                                          <span className="text-slate-400 flex items-center gap-0.5 truncate">
                                            &bull; {s.port}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-100 text-rose-800 border border-rose-300/80">
                                      {s.criticalCount} Critical
                                    </span>
                                    {isSelected && (
                                      <Check className="w-4 h-4 text-rose-600" />
                                    )}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {selectedSPKMeta && (
                  <div className="flex items-center gap-2 pt-1 sm:pt-5 text-xs flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-250 text-slate-700 font-semibold shadow-2xs">
                      <Anchor className="w-3.5 h-3.5 text-blue-600" />
                      <span>{selectedSPKMeta.vessel}</span>
                    </span>
                    {selectedSPKMeta.port && (
                      <span className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-slate-250 text-slate-650 font-medium shadow-2xs">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{selectedSPKMeta.port}</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleCreateTUG6FromCriticalModal}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-indigo-600 hover:from-rose-500 hover:to-indigo-500 text-white font-bold text-xs shadow-xs hover:shadow transition-all cursor-pointer active:scale-95 whitespace-nowrap"
                      title="Ambil seluruh suku cadang dari SPK ini ke Form TUG 6"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-rose-200" />
                      <span>Buat Form TUG 6 Dari SPK Ini</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Search inside modal */}
              <div className="relative w-full md:w-64 pt-0 sm:pt-5">
                <input
                  type="text"
                  placeholder="Cari part number / nama item..."
                  value={criticalSearchQuery}
                  onChange={(e) => setCriticalSearchQuery(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-slate-800 p-2.5 pl-8.5 text-xs rounded-xl outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500 font-medium shadow-2xs"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-8" />
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-100/50">
              
              {!selectedSPKForCritical ? (
                <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-12 text-center text-slate-500">
                  <AlertOctagon className="w-12 h-12 text-rose-300 mx-auto mb-3" />
                  <h3 className="text-base font-bold text-slate-800">Silakan Pilih Nomor SPK</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                    Pilih salah satu nomor SPK dari dropdown di atas untuk melihat analisis perbandingan suku cadang critical yang diminta pada TUG 5 terhadap bukti pengeluaran TUG 6.
                  </p>
                </div>
              ) : matchedSPKCriticalItems.length === 0 ? (
                <div className="bg-white border border-slate-250 rounded-2xl p-10 text-center text-slate-600 shadow-2xs space-y-3">
                  <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto border border-emerald-200/80 shadow-2xs">
                    <CheckCircle2 className="w-7 h-7 text-emerald-600" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Tidak Ditemukan Item Critical pada SPK Ini
                    </h3>
                    <p className="text-xs text-slate-500 max-w-lg mx-auto mt-1.5 leading-relaxed font-sans">
                      Seluruh suku cadang yang diminta pada dokumen TUG 5 untuk SPK <strong className="text-slate-800 font-mono font-bold">{selectedSPKForCritical}</strong> merupakan suku cadang reguler (tidak terdaftar dalam <strong>Master Database Critical Spare Parts TUG 6</strong>).
                    </p>
                    <div className="mt-4 flex items-center justify-center gap-3 flex-wrap">
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-250 text-slate-600 text-[11px] font-mono">
                        <span>Database Master Acuan:</span>
                        <strong className="text-slate-900">{criticalParts.length} Item Kritis Terdaftar</strong>
                      </div>
                      <button
                        type="button"
                        onClick={handleCreateTUG6FromCriticalModal}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs transition-all cursor-pointer active:scale-95"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Tetap Buat Form TUG 6 (Reguler)</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* KPI Summary Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                      <div className="text-[10px] font-mono font-bold uppercase text-slate-400">Total Item SPK</div>
                      <div className="text-2xl font-black font-display text-slate-900 mt-1">
                        {matchedSPKCriticalItems.length}
                      </div>
                      <div className="text-[10px] text-rose-600 font-bold mt-0.5">
                        {matchedSPKCriticalItems.filter(i => i.is_critical).length} Item Critical
                      </div>
                    </div>

                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                      <div className="text-[10px] font-mono font-bold uppercase text-slate-400">Terpenuhi Lengkap</div>
                      <div className="text-2xl font-black font-display text-emerald-600 mt-1">
                        {matchedSPKCriticalItems.filter(i => i.fulfillment_status === "FULFILLED").length}
                      </div>
                      <div className="text-[10px] text-emerald-600 font-medium mt-0.5">Qty TUG 6 &ge; Qty TUG 5</div>
                    </div>

                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                      <div className="text-[10px] font-mono font-bold uppercase text-slate-400">Sebagian / Selisih</div>
                      <div className="text-2xl font-black font-display text-amber-600 mt-1">
                        {matchedSPKCriticalItems.filter(i => i.fulfillment_status === "PARTIAL").length}
                      </div>
                      <div className="text-[10px] text-amber-600 font-medium mt-0.5">Qty TUG 6 &lt; Qty TUG 5</div>
                    </div>

                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                      <div className="text-[10px] font-mono font-bold uppercase text-slate-400">Belum Keluar di TUG 6</div>
                      <div className="text-2xl font-black font-display text-rose-600 mt-1">
                        {matchedSPKCriticalItems.filter(i => i.fulfillment_status === "UNFULFILLED").length}
                      </div>
                      <div className="text-[10px] text-rose-600 font-medium mt-0.5">Ada di TUG 5, nihil TUG 6</div>
                    </div>
                  </div>

                  {/* Filter Pills */}
                  <div className="flex items-center justify-between gap-2 flex-wrap bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-mono font-bold text-slate-400 uppercase mr-1 flex items-center gap-1">
                        <Filter className="w-3 h-3 text-slate-400" /> Filter:
                      </span>
                      {[
                        { id: "all", label: "Semua Item SPK", count: matchedSPKCriticalItems.length },
                        { id: "critical", label: "Item Critical Saja", count: matchedSPKCriticalItems.filter(i => i.is_critical).length },
                        { id: "unfulfilled", label: "❌ Belum Keluar di TUG 6", count: matchedSPKCriticalItems.filter(i => i.fulfillment_status === "UNFULFILLED").length },
                        { id: "partial", label: "⚠️ Sebagian / Selisih", count: matchedSPKCriticalItems.filter(i => i.fulfillment_status === "PARTIAL").length },
                        { id: "fulfilled", label: "✅ Lengkap di TUG 6", count: matchedSPKCriticalItems.filter(i => i.fulfillment_status === "FULFILLED").length }
                      ].map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setCriticalFilterTab(tab.id as any)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            criticalFilterTab === tab.id
                              ? "bg-rose-600 text-white shadow-xs"
                              : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                          }`}
                        >
                          {tab.label} ({tab.count})
                        </button>
                      ))}
                    </div>

                    <div className="text-[11px] font-mono font-bold text-slate-500">
                      Menampilkan <span className="text-slate-900 font-black">{filteredSPKCriticalItems.length}</span> item
                    </div>
                  </div>

                  {/* Comparison Table */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-900 text-white font-mono text-[10px] uppercase tracking-wider">
                            <th className="py-3 px-3 text-center w-12 font-black">NO</th>
                            <th className="py-3 px-4 font-black">SUKU CADANG &amp; PART NUMBER</th>
                            <th className="py-3 px-3 font-semibold">KATEGORI &amp; MESIN</th>
                            <th className="py-3 px-3 text-center font-semibold bg-blue-950/60 border-l border-blue-900">
                              PERMINTAAN TUG 5
                            </th>
                            <th className="py-3 px-3 text-center font-semibold bg-rose-950/60 border-l border-rose-900">
                              REALISASI TUG 6
                            </th>
                            <th className="py-3 px-3 text-center font-semibold">SATUAN</th>
                            <th className="py-3 px-4 text-center font-semibold">STATUS PEMENUHAN</th>
                            <th className="py-3 px-4 font-semibold">ALASAN KRITIS / CATATAN</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700 font-sans">
                          {filteredSPKCriticalItems.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="py-12 text-center text-slate-400 font-mono text-xs">
                                <div className="flex flex-col items-center justify-center gap-1.5">
                                  <AlertOctagon className="w-6 h-6 text-slate-300" />
                                  <span>Tidak ada item critical yang sesuai dengan filter ini pada SPK {selectedSPKForCritical}.</span>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            filteredSPKCriticalItems.map((item, idx) => {
                              return (
                                <tr key={`${item.part_name}-${item.part_number}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                                  <td className="py-3 px-3 text-center font-mono font-bold text-slate-400">
                                    {idx + 1}
                                  </td>
                                  
                                  {/* Suku Cadang & Part Number */}
                                  <td className="py-3 px-4">
                                    <div className="font-bold text-slate-900 leading-snug">
                                      {item.part_name}
                                    </div>
                                    <div className="flex items-center gap-2 mt-0.5">
                                      <span className="font-mono text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded font-bold">
                                        P/N: {item.part_number || "-"}
                                      </span>
                                      {item.is_critical ? (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9px] font-black uppercase font-mono bg-rose-100 text-rose-700 border border-rose-200">
                                          <AlertOctagon className="w-2.5 h-2.5 text-rose-600" />
                                          CRITICAL
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold uppercase font-mono bg-slate-100 text-slate-600 border border-slate-200">
                                          REGULER
                                        </span>
                                      )}
                                    </div>
                                  </td>

                                  {/* Kategori & Mesin */}
                                  <td className="py-3 px-3">
                                    <div className="font-semibold text-slate-800 text-[11px]">
                                      {item.critical_info?.category || (item.is_critical ? "General Critical" : "Reguler")}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-mono">
                                      {item.critical_info?.equipment || "-"}
                                    </div>
                                  </td>

                                  {/* Permintaan TUG 5 */}
                                  <td className="py-3 px-3 text-center bg-blue-50/40 border-l border-blue-100">
                                    <div className="font-mono text-sm font-black text-blue-900">
                                      {item.tug5_qty}
                                    </div>
                                    <div className="text-[9.5px] font-mono text-blue-700 truncate max-w-[120px]" title={item.tug5_request_numbers?.join(", ")}>
                                      {item.tug5_request_numbers?.join(", ") || "Tidak Ada"}
                                    </div>
                                    {item.tug5_status && (
                                      <span className="inline-block mt-0.5 px-1 py-0.2 rounded text-[8.5px] font-mono font-bold bg-blue-100 text-blue-800">
                                        {item.tug5_status}
                                      </span>
                                    )}
                                  </td>

                                  {/* Realisasi TUG 6 */}
                                  <td className="py-3 px-3 text-center bg-rose-50/30 border-l border-rose-100">
                                    <div className={`font-mono text-sm font-black ${item.tug6_qty > 0 ? "text-emerald-700" : "text-rose-600"}`}>
                                      {item.tug6_qty}
                                    </div>
                                    <div className="text-[9.5px] font-mono text-slate-600 truncate max-w-[120px]" title={item.tug6_request_numbers?.join(", ")}>
                                      {item.tug6_request_numbers?.join(", ") || "Belum Dikeluarkan"}
                                    </div>
                                    {item.tug6_status && (
                                      <span className="inline-block mt-0.5 px-1 py-0.2 rounded text-[8.5px] font-mono font-bold bg-slate-200 text-slate-800">
                                        {item.tug6_status}
                                      </span>
                                    )}
                                  </td>

                                  {/* Satuan */}
                                  <td className="py-3 px-3 text-center font-mono font-bold text-slate-600">
                                    {item.unit || "PCS"}
                                  </td>

                                  {/* Status Pemenuhan */}
                                  <td className="py-3 px-4 text-center">
                                    {item.fulfillment_status === "FULFILLED" ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                        <span>Lengkap (100%)</span>
                                      </span>
                                    ) : item.fulfillment_status === "PARTIAL" ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs">
                                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                                        <span>Kurang ({item.tug5_qty - item.tug6_qty})</span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-300 shadow-2xs animate-pulse-subtle">
                                        <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                        <span>Belum Keluar TUG 6</span>
                                      </span>
                                    )}
                                  </td>

                                  {/* Alasan Kritis / Justifikasi */}
                                  <td className="py-3 px-4 text-slate-600 text-[11px] leading-relaxed max-w-xs">
                                    {item.is_critical 
                                      ? (item.critical_info?.notes || item.match_reason || "Komponen vital operasional kapal & sistem armada maritim.")
                                      : (item.match_reason || "Suku cadang reguler SPK")}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-white border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <div className="text-[11px] text-slate-500 font-mono flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span>Database Sinkron &bull; Data Terfilter Otomatis dari TUG 5 &amp; TUG 6</span>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
                {selectedSPKForCritical && (
                  <button
                    type="button"
                    onClick={handleCreateTUG6FromCriticalModal}
                    className="px-4 py-2 bg-gradient-to-r from-rose-600 via-rose-500 to-indigo-600 hover:from-rose-500 hover:to-indigo-500 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer active:scale-95"
                    title="Ambil seluruh suku cadang dari SPK ini ke Form TUG 6 (item critical otomatis ditandai [ITEM CRITICAL] pada kolom keterangan)"
                  >
                    <FileText className="w-4 h-4 text-rose-100" />
                    <span>Buat Form TUG 6 Dari SPK Ini</span>
                  </button>
                )}

                {selectedSPKForCritical && filteredSPKCriticalItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const headers = ["No", "Suku Cadang", "Part Number", "Kategori", "Mesin", "Qty TUG 5", "No TUG 5", "Qty TUG 6", "No TUG 6", "Satuan", "Status Pemenuhan", "Alasan Kritis"];
                      const rows = filteredSPKCriticalItems.map((item, idx) => [
                        idx + 1,
                        `"${item.part_name.replace(/"/g, '""')}"`,
                        `"${item.part_number.replace(/"/g, '""')}"`,
                        `"${(item.critical_info?.category || (item.is_critical ? "General Critical" : "Reguler")).replace(/"/g, '""')}"`,
                        `"${(item.critical_info?.equipment || "-").replace(/"/g, '""')}"`,
                        item.tug5_qty,
                        `"${(item.tug5_request_numbers || []).join("; ")}"`,
                        item.tug6_qty,
                        `"${(item.tug6_request_numbers || []).join("; ")}"`,
                        `"${item.unit}"`,
                        `"${item.fulfillment_status}"`,
                        `"${((item.critical_info?.notes || item.match_reason || "") as string).replace(/"/g, '""')}"`
                      ]);
                      const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
                      const encodedUri = encodeURI(csvContent);
                      const link = document.createElement("a");
                      link.setAttribute("href", encodedUri);
                      link.setAttribute("download", `Laporan_Critical_SPK_${selectedSPKForCritical.replace(/[^a-zA-Z0-9_-]/g, "_")}.csv`);
                      document.body.appendChild(link);
                      link.click();
                      document.body.removeChild(link);
                    }}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-600" />
                    <span>Export CSV Critical</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsCriticalModalOpen(false)}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
