/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { 
  FileText, 
  Search, 
  MapPin, 
  Eye, 
  Box, 
  Boxes,
  CheckSquare, 
  Truck, 
  UserCheck, 
  Calendar, 
  ArrowRightCircle, 
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Anchor,
  X,
  Printer,
  FileDown,
  Warehouse,
  ClipboardList,
  Clock,
  CheckCircle2,
  AlertTriangle,
  History,
  TrendingUp,
  SlidersHorizontal,
  ChevronDown,
  Trash2,
  ShieldCheck,
  CheckCircle,
  Layers,
  PackageCheck,
  Edit3,
  Plus,
  Sparkles
} from "lucide-react";
import { OutboundDispatch, DispatchStatus, UserRole, SparePart, MaterialRequest, SPKWorkOrder, MaterialReturn, InboundReceiving, ReceivingStatus, Vessel } from "../types.js";
import { FLEET_VESSELS } from "./ReceivingView.js";
import { calculatePartNameSimilarity } from "../utils/sparePartMatcher.js";

interface DispatchViewProps {
  dispatchList: OutboundDispatch[];
  parts: SparePart[];
  role: UserRole;
  onUpdateDispatch: (id: string, update: Partial<OutboundDispatch>) => Promise<any>;
  onCreateDispatch: (data: Partial<OutboundDispatch>) => Promise<any>;
  onPreviewDocument: (type: "bon" | "surat_jalan" | "manifest", data: OutboundDispatch) => void;
  requests?: MaterialRequest[];
  requestsTUG6?: MaterialRequest[];
  onPreviewTUG5?: (req: MaterialRequest) => void;
  onPreviewTUG6?: (req: MaterialRequest) => void;
  spkList?: SPKWorkOrder[];
  onUpdateSPK?: (id: string, spkData: Partial<SPKWorkOrder>) => Promise<any>;
  materialReturns?: MaterialReturn[];
  onUpdateReturn?: (id: string, update: Partial<MaterialReturn>) => Promise<any>;
  onDeleteDispatch?: (id: string) => Promise<any>;
  receivingList?: InboundReceiving[];
  vessels?: Vessel[];
  targetSearch?: string | null;
  targetDispatchId?: string | null;
  onClearTargetSearch?: () => void;
}

const ALDI_SIGNATURE_URL = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70" viewBox="0 0 220 70"><path d="M 20 42 C 45 15, 60 55, 90 28 C 110 15, 130 52, 160 32 C 180 22, 190 48, 200 40" stroke="%230f2b5c" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M 35 52 L 185 48" stroke="%231e293b" stroke-width="1.8" fill="none" stroke-linecap="round"/><text x="75" y="62" font-family="cursive" font-size="11" font-weight="bold" fill="%230f2b5c">Aldi Hidayat</text></svg>`;
const ALFIN_SIGNATURE_URL = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70" viewBox="0 0 220 70"><path d="M 15 42 C 35 15, 50 58, 80 25 C 100 12, 120 52, 150 30 C 170 20, 185 45, 205 35" stroke="%230f2b5c" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M 30 50 L 180 46" stroke="%231e293b" stroke-width="1.8" fill="none" stroke-linecap="round"/><text x="45" y="62" font-family="cursive" font-size="11" font-weight="bold" fill="%230f2b5c">Maghfur M. Alfin</text></svg>`;

/**
 * Robust matcher for spare parts across documents (TUG 5, Inbound, TUG 8 Dispatch).
 * Crucially handles generic/empty part numbers (e.g. "-") by comparing part names,
 * preventing unrelated items with part_number="-" from incorrectly matching each other.
 */
export const matchSparePartItem = (a: any, b: any): boolean => {
  if (!a || !b) return false;

  // 1. By ID (only if valid non-empty and not dummy/generated ID)
  const aId = (a.spare_part_id || a.id || "").toString().trim();
  const bId = (b.spare_part_id || b.id || "").toString().trim();
  const isDummyId = (id: string) => 
    !id || id === "-" || id.startsWith("temp-") || id.startsWith("item-") || id === "undefined" || id === "null";

  if (!isDummyId(aId) && !isDummyId(bId)) {
    if (aId === bId) return true;
    return false;
  }

  // 2. By Part Number - ONLY if both have valid, meaningful part numbers (not "-", not empty, not "pn-generic", etc.)
  const cleanPn = (pn: any) => (pn || "").toString().trim().toLowerCase();
  const aPn = cleanPn(a.part_number);
  const bPn = cleanPn(b.part_number);
  const invalidPns = ["", "-", "--", "---", "none", "null", "undefined", "n/a", "na", "pn-generic", "generic", "0"];
  const aHasRealPn = Boolean(aPn && !invalidPns.includes(aPn));
  const bHasRealPn = Boolean(bPn && !invalidPns.includes(bPn));

  if (aHasRealPn && bHasRealPn) {
    return aPn === bPn;
  }

  // 3. By Part Name (clean, lowercase, normalized whitespace)
  const cleanName = (val: any) => 
    (val || "").toString().trim().toLowerCase().replace(/\s+/g, " ");
  const aName = cleanName(a.spare_part_name || a.part_name);
  const bName = cleanName(b.spare_part_name || b.part_name);

  if (aName && bName) {
    if (aName === bName) return true;
    return calculatePartNameSimilarity(aName, bName) >= 0.65;
  }

  return false;
};

export const getPartMatchKey = (itm: any): string => {
  if (!itm) return "unknown";
  const pn = (itm.part_number || "").toString().trim().toLowerCase();
  const invalidPns = ["", "-", "--", "---", "none", "null", "undefined", "n/a", "na", "pn-generic", "generic", "0"];
  if (pn && !invalidPns.includes(pn)) {
    return `pn:${pn}`;
  }
  const id = (itm.spare_part_id || itm.id || "").toString().trim();
  const isDummyId = !id || id === "-" || id.startsWith("temp-") || id.startsWith("item-") || id === "undefined" || id === "null";
  if (!isDummyId) {
    return `id:${id}`;
  }
  const name = (itm.spare_part_name || itm.part_name || "").toString().trim().toLowerCase().replace(/\s+/g, " ");
  if (name) {
    return `name:${name}`;
  }
  return `fallback:${Math.random()}`;
};

export default function DispatchView({
  dispatchList,
  parts,
  role,
  onUpdateDispatch,
  onCreateDispatch,
  onPreviewDocument,
  requests = [],
  requestsTUG6 = [],
  onPreviewTUG5,
  onPreviewTUG6,
  spkList = [],
  onUpdateSPK,
  materialReturns = [],
  onUpdateReturn,
  onDeleteDispatch,
  receivingList = [],
  vessels = [],
  targetSearch,
  targetDispatchId,
  onClearTargetSearch
}: DispatchViewProps) {
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [actionMenuCoords, setActionMenuCoords] = useState<{
    top?: number;
    bottom?: number;
    right: number;
    maxHeight: number;
    openUpwards: boolean;
  } | null>(null);

  // Automatically close floating action menu on window scroll, table scroll, or resize
  useEffect(() => {
    if (!activeActionId) return;
    const handleClose = () => {
      setActiveActionId(null);
      setActionMenuCoords(null);
    };
    window.addEventListener("scroll", handleClose, true);
    window.addEventListener("resize", handleClose);
    return () => {
      window.removeEventListener("scroll", handleClose, true);
      window.removeEventListener("resize", handleClose);
    };
  }, [activeActionId]);

  // Handle opening action menu with viewport boundary detection
  const handleToggleActionMenu = (item: OutboundDispatch, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (activeActionId === item.id) {
      setActiveActionId(null);
      setActionMenuCoords(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const windowHeight = window.innerHeight;
    const spaceBelow = windowHeight - rect.bottom;
    const spaceAbove = rect.top;
    
    // Check if opening downwards would be cramped (less than 420px below button)
    // and if opening upwards offers more vertical space
    const openUpwards = spaceBelow < 420 && spaceAbove > spaceBelow;
    const right = Math.max(16, window.innerWidth - rect.right);
    
    if (openUpwards) {
      setActionMenuCoords({
        bottom: windowHeight - rect.top + 8,
        right,
        maxHeight: Math.min(520, spaceAbove - 20),
        openUpwards: true
      });
    } else {
      setActionMenuCoords({
        top: rect.bottom + 8,
        right,
        maxHeight: Math.min(520, spaceBelow - 20),
        openUpwards: false
      });
    }
    setActiveActionId(item.id);
  };

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [vesselFilter, setVesselFilter] = useState("All");

  const isAldiRole = role === UserRole.WAREHOUSE_STAFF || role === UserRole.SUPER_ADMIN;
  const isAlfinRole = role === UserRole.KEPALA_GUDANG || role === UserRole.SUPER_ADMIN;
  const isEmirRole = role === UserRole.LOGISTICS_MANAGER || role === UserRole.SUPER_ADMIN;
  const isSumbonoRole = role === UserRole.VP_RENDALHAR || role === UserRole.SUPER_ADMIN;

  // Date/Time Filter states for Outbound Dispatch (TUG 8)
  const [datePreset, setDatePreset] = useState<string>("ALL"); // "ALL" | "YYYY-MM" | "CUSTOM"
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");

  // Extract all available months dynamically from dispatchList and requests
  const availableMonths = useMemo(() => {
    const monthMap = new Map<string, number>();
    (dispatchList || []).forEach(d => {
      if (!d) return;
      const dateVal = ((d as any).dispatch_date || (d.created_at ? d.created_at.split("T")[0] : "") || d.created_at || "").trim();
      if (dateVal.length >= 7) {
        const ym = dateVal.substring(0, 7);
        if (/^\d{4}-\d{2}/.test(ym)) {
          monthMap.set(ym, (monthMap.get(ym) || 0) + 1);
        }
      }
    });
    (requests || []).forEach(r => {
      if (!r) return;
      const dateVal = (r.request_date || (r.created_at ? r.created_at.split("T")[0] : "") || "").trim();
      if (dateVal.length >= 7) {
        const ym = dateVal.substring(0, 7);
        if (/^\d{4}-\d{2}/.test(ym) && !monthMap.has(ym)) {
          monthMap.set(ym, 0);
        }
      }
    });
    return Array.from(monthMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [dispatchList, requests]);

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

  // Outbound Pagination states
  const [dspPage, setDspPage] = useState(1);
  const [dspPerPage, setDspPerPage] = useState<number>(10);

  // Selected dispatch IDs state for Bulk Delete Checklist
  const [selectedDspIds, setSelectedDspIds] = useState<string[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState<boolean>(false);

  const [highlightedDispatchId, setHighlightedDispatchId] = useState<string | null>(null);

  // Handle incoming focus navigation from other menus (e.g. Stock On Warehouse)
  React.useEffect(() => {
    if (targetSearch || targetDispatchId) {
      if (targetSearch) {
        setSearch(targetSearch);
      }
      setDatePreset("ALL");
      setStatusFilter("All");
      setVesselFilter("All");
      setDspPage(1);

      if (targetDispatchId) {
        setHighlightedDispatchId(targetDispatchId);
      } else if (targetSearch) {
        const s = targetSearch.toLowerCase().trim();
        const matched = (dispatchList || []).find(d => {
          if (!d) return false;
          const dId = (d.id || "").toLowerCase();
          const tug8 = (d.tug8_number || "").toLowerCase();
          const dspNum = (d.dispatch_number || "").toLowerCase();
          const bonNum = (d.bon_pengeluaran_number || "").toLowerCase();
          const sjNum = (d.surat_jalan_number || "").toLowerCase();
          const woRef = (d.work_order_ref || "").toLowerCase();
          const spkNum = (d.spk_number || "").toLowerCase();
          const notes = (d.notes || "").toLowerCase();
          return (
            dId === s ||
            tug8 === s ||
            dspNum === s ||
            bonNum === s ||
            sjNum === s ||
            woRef === s ||
            spkNum === s ||
            notes.includes(s)
          );
        });
        if (matched) {
          setHighlightedDispatchId(matched.id);
        }
      }

      if (onClearTargetSearch) {
        onClearTargetSearch();
      }
    }
  }, [targetSearch, targetDispatchId, dispatchList, onClearTargetSearch]);

  React.useEffect(() => {
    setDspPage(1);
    setSelectedDspIds([]);
  }, [search, statusFilter, vesselFilter, datePreset, dateFrom, dateTo]);

  const [selectedDispatch, setSelectedDispatch] = useState<OutboundDispatch | null>(null);

  // Editable parameters during transit updates
  const [courierName, setCourierName] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [driverPic, setDriverPic] = useState("");
  const [warehouseName, setWarehouseName] = useState("Gudang Merak");
  const [deliveryDestination, setDeliveryDestination] = useState("");
  const [notes, setNotes] = useState("");
  const [dispatchStatusFlg, setDispatchStatusFlg] = useState<DispatchStatus | string>(DispatchStatus.DRAFT);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // States for Create Dispatch Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [dispatchSource, setDispatchSource] = useState<"tug5" | "tug10">("tug5");
  const [selectedTug5Id, setSelectedTug5Id] = useState("");
  const [tug5SearchQuery, setTug5SearchQuery] = useState("");
  const [isTug5DropdownOpen, setIsTug5DropdownOpen] = useState(false);
  const tug5SearchRef = useRef<HTMLDivElement>(null);

  // Close TUG 5 and TUG 10 suggestion dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (tug5SearchRef.current && !tug5SearchRef.current.contains(event.target as Node)) {
        setIsTug5DropdownOpen(false);
      }
      if (tug10SearchRef.current && !tug10SearchRef.current.contains(event.target as Node)) {
        setIsTug10DropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Filter requests based on query typed by user (nomor TUG 5, nama kapal, SPK, nama barang, status)
  const filteredTug5Requests = useMemo(() => {
    if (!requests) return [];
    const q = tug5SearchQuery.trim().toLowerCase();

    return requests.filter(r => {
      if (!r) return false;
      if (!q) return true;
      const matchNumber = (r.request_number || "").toLowerCase().includes(q);
      const matchVessel = (r.vessel_name || "").toLowerCase().includes(q);
      const matchWO = (r.work_order_ref || "").toLowerCase().includes(q);
      const matchDept = (r.department || "").toLowerCase().includes(q);
      const matchStatus = (r.status || "").toLowerCase().includes(q);
      const matchItem = (r.items || []).some(itm => 
        (itm.spare_part_name || "").toLowerCase().includes(q) ||
        (itm.part_number || "").toLowerCase().includes(q)
      );
      return matchNumber || matchVessel || matchWO || matchDept || matchStatus || matchItem;
    }).sort((a, b) => {
      const aActive = ["Approved", "Processed", "Submitted"].includes(a.status) ? 0 : 1;
      const bActive = ["Approved", "Processed", "Submitted"].includes(b.status) ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return (b.created_at || "").localeCompare(a.created_at || "");
    });
  }, [requests, tug5SearchQuery]);

  const [selectedTug10Id, setSelectedTug10Id] = useState("");
  const [tug10SearchQuery, setTug10SearchQuery] = useState("");
  const [isTug10DropdownOpen, setIsTug10DropdownOpen] = useState(false);
  const tug10SearchRef = useRef<HTMLDivElement>(null);

  // Filter materialReturns based on query typed by user (nomor TUG 10, nama kapal, SPK, nama barang, status)
  const filteredTug10Returns = useMemo(() => {
    if (!materialReturns) return [];
    const q = tug10SearchQuery.trim().toLowerCase();

    return materialReturns.filter(r => {
      if (!r) return false;
      if (!q) return true;
      const matchNumber = (r.return_number || "").toLowerCase().includes(q);
      const matchVessel = (r.vessel_name || "").toLowerCase().includes(q);
      const matchSPK = (r.spk_number || (r as any).work_order_number || "").toLowerCase().includes(q);
      const matchStatus = (r.status || "").toLowerCase().includes(q);
      const matchItem = (r.items || []).some(itm => 
        ((itm as any).spare_part_name || itm.part_name || "").toLowerCase().includes(q) ||
        (itm.part_number || "").toLowerCase().includes(q)
      );
      return matchNumber || matchVessel || matchSPK || matchStatus || matchItem;
    }).sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  }, [materialReturns, tug10SearchQuery]);
  const [targetVesselName, setTargetVesselName] = useState("");
  const [partialDetailModalItem, setPartialDetailModalItem] = useState<OutboundDispatch | null>(null);

  const vesselOptions = useMemo(() => {
    const fromProps = (vessels && vessels.length > 0) ? vessels.map(v => v.name.trim()) : [];
    const list = [...fromProps, ...FLEET_VESSELS]
      .filter(n => Boolean(n && n.trim()))
      .map(n => n.startsWith("Gudang") ? n : n.toUpperCase());
    return Array.from(new Set(list));
  }, [vessels]);
  const [cName, setCName] = useState("Internal Cargo");
  const [tNumber, setTNumber] = useState("");
  const [dPic, setDPic] = useState("");
  const [notesText, setNotesText] = useState("");
  const [wName, setWName] = useState("GUDANG UTAMA");
  const [dDest, setDDest] = useState("Port Agent / Vessel Side");
  const [dispatchDate, setDispatchDate] = useState<string>(() => new Date().toISOString().split("T")[0]);
  const [editDispatchDate, setEditDispatchDate] = useState<string>("");
  const [editVesselName, setEditVesselName] = useState<string>("");
  const [editTug8Number, setEditTug8Number] = useState<string>("");
  const [editSuratJalanNumber, setEditSuratJalanNumber] = useState<string>("");
  const [editItems, setEditItems] = useState<any[]>([]);
  const [showAddItemForm, setShowAddItemForm] = useState<boolean>(false);
  const [selectedAddPartId, setSelectedAddPartId] = useState<string>("");
  const [customPartName, setCustomPartName] = useState<string>("");
  const [customPartNumber, setCustomPartNumber] = useState<string>("");
  const [customPartQty, setCustomPartQty] = useState<number>(1);
  const [customPartUnit, setCustomPartUnit] = useState<string>("PCS");
  const [customPartPrice, setCustomPartPrice] = useState<number>(0);

  const [dispatchItems, setDispatchItems] = useState<any[]>([]);
  const [tableTabFilter, setTableTabFilter] = useState<"shortage" | "selected" | "complete" | "all">("shortage");
  const [tableSearchQuery, setTableSearchQuery] = useState("");

  // Helper to match dispatches strictly belonging to a specific TUG 10 return document
  const isSameTug10Dispatch = (d: OutboundDispatch, retNumber?: string, tug10Number?: string): boolean => {
    if (!d) return false;
    const retClean = (retNumber || "").trim().toLowerCase();
    const tug10Clean = (tug10Number || "").trim().toLowerCase();
    const dReq = (d.request_reference || "").trim().toLowerCase();
    const dNotes = (d.notes || "").toLowerCase();

    if (retClean && retClean !== "-" && retClean !== "manual") {
      if (dReq === retClean) return true;
      if (dNotes.includes(`via tug 10 [${retClean}]`) || dNotes.includes(`tug 10: ${retClean}`)) return true;
    }
    if (tug10Clean && tug10Clean !== "-" && tug10Clean !== "manual") {
      if (dReq === tug10Clean) return true;
      if (dNotes.includes(`via tug 10 [${tug10Clean}]`) || dNotes.includes(`tug 10: ${tug10Clean}`)) return true;
    }
    return false;
  };

  // Detailed multi-shipment fulfillment breakdown per part & per phase
  const getDetailedFulfillmentForDispatch = (dsp: OutboundDispatch) => {
    const reqRef = dsp.request_reference;
    const rawWoRef = (dsp.work_order_ref || dsp.spk_number || "").trim();
    const woRef = rawWoRef && !["manual", "-", "np", "null", "undefined"].includes(rawWoRef.toLowerCase()) ? rawWoRef : "";

    const targetReturn = materialReturns?.find(r =>
      Boolean(r) && reqRef && (
        r.return_number === reqRef ||
        r.tug10_number === reqRef ||
        isSameTug10Dispatch(dsp, r.return_number, r.tug10_number)
      )
    );

    const relatedDispatches = (
      targetReturn
        ? (dispatchList || []).filter(d => isSameTug10Dispatch(d, targetReturn.return_number, targetReturn.tug10_number))
        : (dispatchList || []).filter(d =>
            Boolean(d) && (
              (reqRef && d.request_reference === reqRef) ||
              (woRef && (d.work_order_ref === woRef || d.spk_number === woRef))
            )
          )
    ).sort((a, b) => {
      const timeA = new Date(a.created_at || a.dispatch_date || 0).getTime();
      const timeB = new Date(b.created_at || b.dispatch_date || 0).getTime();
      if (timeA !== timeB) return timeA - timeB;
      return (a.id || "").localeCompare(b.id || "");
    });

    const targetMR = targetReturn
      ? undefined
      : requests?.find(r =>
          Boolean(r) && (
            (reqRef && r.request_number === reqRef) ||
            (woRef && r.work_order_ref === woRef)
          )
        );

    type PartDetail = {
      id: string;
      part_name: string;
      part_number: string;
      unit: string;
      qty_requested: number;
      phases: { [phaseIndex: number]: number };
      total_dispatched: number;
      remaining_qty: number;
      is_complete: boolean;
    };

    const partsMap = new Map<string, PartDetail>();

    // 1. Initialize from targetReturn (TUG 10) or targetMR (TUG 5) items
    if (targetReturn && targetReturn.items) {
      targetReturn.items.forEach(itm => {
        const key = getPartMatchKey(itm);
        if (!key) return;
        const retQty = Number(itm.qty_returned ?? itm.qty_returnable ?? itm.requested_qty ?? 1);
        partsMap.set(key, {
          id: itm.spare_part_id || key,
          part_name: itm.spare_part_name || (itm as any).part_name || itm.part_number || "Suku Cadang",
          part_number: itm.part_number || "-",
          unit: itm.unit || "PCS",
          qty_requested: retQty,
          phases: {},
          total_dispatched: 0,
          remaining_qty: retQty,
          is_complete: false
        });
      });
    } else if (targetMR && targetMR.items) {
      targetMR.items.forEach(itm => {
        const key = getPartMatchKey(itm);
        if (!key) return;
        partsMap.set(key, {
          id: itm.spare_part_id || key,
          part_name: itm.spare_part_name || (itm as any).part_name || itm.part_number || "Suku Cadang",
          part_number: itm.part_number || "-",
          unit: itm.unit || "PCS",
          qty_requested: itm.requested_qty || 1,
          phases: {},
          total_dispatched: 0,
          remaining_qty: itm.requested_qty || 1,
          is_complete: false
        });
      });
    }

    // 2. Add any parts from dispatches that might not be in targetMR / targetReturn
    relatedDispatches.forEach(d => {
      (d.items || []).forEach(itm => {
        const key = getPartMatchKey(itm);
        if (!key) return;
        if (!partsMap.has(key)) {
          partsMap.set(key, {
            id: itm.spare_part_id || key,
            part_name: itm.spare_part_name || (itm as any).part_name || itm.part_number || "Suku Cadang",
            part_number: itm.part_number || "-",
            unit: itm.unit || "PCS",
            qty_requested: itm.qty_requested || itm.qty_dispatched || 1,
            phases: {},
            total_dispatched: 0,
            remaining_qty: itm.qty_requested || itm.qty_dispatched || 1,
            is_complete: false
          });
        }
      });
    });

    // 3. Populate per-phase dispatched quantities
    relatedDispatches.forEach((d, phaseIdx) => {
      (d.items || []).forEach(di => {
        for (const [, partData] of partsMap.entries()) {
          if (matchSparePartItem(di, partData)) {
            const qtyInThisPhase = Number(di.qty_dispatched || 0);
            partData.phases[phaseIdx] = (partData.phases[phaseIdx] || 0) + qtyInThisPhase;
            break;
          }
        }
      });
    });

    // 4. Calculate totals
    const partsList: PartDetail[] = Array.from(partsMap.values()).map(p => {
      const totalDispatched = Object.values(p.phases).reduce((a, b) => a + b, 0);
      const remaining = Math.max(0, p.qty_requested - totalDispatched);
      return {
        ...p,
        total_dispatched: totalDispatched,
        remaining_qty: remaining,
        is_complete: remaining === 0
      };
    });

    const totalRequested = partsList.reduce((sum, p) => sum + p.qty_requested, 0);
    const totalDispatched = partsList.reduce((sum, p) => sum + p.total_dispatched, 0);
    const totalRemaining = partsList.reduce((sum, p) => sum + p.remaining_qty, 0);
    const incompletePartsCount = partsList.filter(p => !p.is_complete).length;
    const allComplete = incompletePartsCount === 0;

    return {
      relatedDispatches,
      targetMR,
      targetReturn,
      partsList,
      totalRequested,
      totalDispatched,
      totalRemaining,
      incompletePartsCount,
      allComplete,
      nextPhaseNumber: relatedDispatches.length + 1
    };
  };

  // Open followup dispatch form automatically prefilled with remaining parts & next phase
  const handleOpenFollowupDispatch = (dsp: OutboundDispatch) => {
    const fulfillment = getDetailedFulfillmentForDispatch(dsp);
    const targetRet = fulfillment.targetReturn || materialReturns?.find(r =>
      Boolean(r) && dsp.request_reference && (
        r.return_number === dsp.request_reference ||
        r.tug10_number === dsp.request_reference
      )
    );

    if (targetRet) {
      setDispatchSource("tug10");
      setSelectedTug10Id(targetRet.id);
      setTug10SearchQuery(`[${targetRet.return_number}] - Dari Kapal: ${targetRet.vessel_name}`);
      setIsTug10DropdownOpen(false);
      setTargetVesselName(dsp.vessel_name || "");
      setIsCreateModalOpen(true);
      return;
    }

    const targetReq = fulfillment.targetMR || requests?.find(r => 
      Boolean(r) && (
        (dsp.request_reference && r.request_number === dsp.request_reference) ||
        (dsp.work_order_ref && r.work_order_ref === dsp.work_order_ref)
      )
    );

    if (targetReq) {
      setDispatchSource("tug5");
      setSelectedTug5Id(targetReq.id);
      setTug5SearchQuery(`[${targetReq.request_number}] - ${targetReq.vessel_name}`);
      setIsTug5DropdownOpen(false);
      setIsCreateModalOpen(true);
    } else {
      setDispatchSource("tug5");
      setTug5SearchQuery(dsp.request_reference || dsp.work_order_ref || "");
      setIsCreateModalOpen(true);
    }
  };

  // Helper to calculate multi-shipment status and history for an SPK / TUG 5 / TUG 10
  const getMultiShipmentHistoryForSPK = (spkRef?: string, tug5Ref?: string) => {
    const cleanSpkRef = (spkRef || "").trim();
    const validSpkRef = cleanSpkRef && !["manual", "-", "np", "null", "undefined"].includes(cleanSpkRef.toLowerCase()) ? cleanSpkRef : "";

    const matchedReturn = tug5Ref
      ? materialReturns?.find(r => Boolean(r) && (r.return_number === tug5Ref || r.tug10_number === tug5Ref))
      : undefined;

    if (!validSpkRef && !tug5Ref && !matchedReturn) {
      return { count: 0, dispatches: [] as OutboundDispatch[], totalRequested: 0, totalDispatched: 0, isAllComplete: false, hasPartial: false };
    }

    const matches = matchedReturn
      ? (dispatchList || []).filter(d => isSameTug10Dispatch(d, matchedReturn.return_number, matchedReturn.tug10_number))
      : (dispatchList || []).filter(d =>
          Boolean(d) && (
            (validSpkRef && (d.work_order_ref === validSpkRef || d.spk_number === validSpkRef)) ||
            (tug5Ref && d.request_reference === tug5Ref)
          )
        );

    matches.sort((a, b) => {
      const timeA = new Date(a.created_at || a.dispatch_date || 0).getTime();
      const timeB = new Date(b.created_at || b.dispatch_date || 0).getTime();
      if (timeA !== timeB) return timeA - timeB;
      return (a.id || "").localeCompare(b.id || "");
    });

    let totalRequested = 0;
    let totalDispatched = 0;

    matches.forEach(d => {
      if (!d || !d.items) return;
      d.items.forEach(i => {
        if (!i) return;
        totalRequested += (i.qty_requested || i.requested_qty || 0);
        totalDispatched += (i.qty_dispatched || 0);
      });
    });

    const hasPartial = matches.some(d => Boolean(d) && (d.is_partial || d.status === "DISPATCHED_PARTIAL"));
    const isAllComplete = matches.length > 0 && !hasPartial;

    return {
      count: matches.length,
      dispatches: matches,
      totalRequested,
      totalDispatched,
      isAllComplete,
      hasPartial
    };
  };

  // Helper to accurately resolve phase number and total phases for any dispatch
  const getDispatchPhaseInfo = (dsp: OutboundDispatch) => {
    const multiHist = getMultiShipmentHistoryForSPK(dsp.work_order_ref || dsp.spk_number, dsp.request_reference);
    const matchIndex = multiHist.dispatches.findIndex(d => d.id === dsp.id);

    // Extract phase from notes text if annotated (e.g. [PENGIRIMAN PARSIAL TAHAP 1] or [PENGIRIMAN SUSULAN LENGKAP TAHAP 2])
    const notesPhaseMatch = (dsp.notes || "").match(/TAHAP\s+(\d+)/i);
    const notesPhase = notesPhaseMatch ? parseInt(notesPhaseMatch[1], 10) : undefined;

    const calculatedPhase = notesPhase || dsp.shipment_phase || (matchIndex >= 0 ? matchIndex + 1 : 1);
    const totalPhases = Math.max(multiHist.count, calculatedPhase);

    return {
      phase: calculatedPhase,
      totalPhases,
      isMultiPhase: totalPhases > 1,
      multiHist
    };
  };

  React.useEffect(() => {
    if (dispatchSource === "tug5" && selectedTug5Id && requests) {
      const selectedMR = requests.find(r => Boolean(r) && r.id === selectedTug5Id);
      if (selectedMR) {
        setWName(selectedMR.warehouse_name || "GUDANG UTAMA");
        setDDest(selectedMR.delivery_address || "Port Agent / Vessel Side");
        setNotesText(selectedMR.remarks || "");

        // Cross reference with Inbound Receiving data to check actual received QTY vs SPK QTY
        const matchedInbound = (receivingList || []).find(r => 
          Boolean(r) && (
            (r.spk_number && selectedMR.work_order_ref && r.spk_number === selectedMR.work_order_ref) ||
            (r.spk_id && selectedMR.work_order_ref && r.spk_id === selectedMR.work_order_ref) ||
            (r.spk_number && selectedMR.request_number && r.spk_number === selectedMR.request_number)
          )
        );

        // Find existing dispatches for this SPK / TUG 5 reference
        const prevDispatches = (dispatchList || []).filter(d => 
          Boolean(d) && (
            (selectedMR.work_order_ref && (d.work_order_ref === selectedMR.work_order_ref || d.spk_number === selectedMR.work_order_ref)) ||
            (d.request_reference === selectedMR.request_number)
          )
        );

        const items = (selectedMR.items || []).map(itm => {
          if (!itm) return null;
          const totalReq = itm.requested_qty || 1;

          // Look up Inbound Receiving item matching this spare part
          const matchedInboundItems = matchedInbound && matchedInbound.items 
            ? matchedInbound.items.filter(i => Boolean(i) && matchSparePartItem(i, itm)) 
            : [];
          const maxInboundQty = matchedInboundItems.length > 0 
            ? matchedInboundItems.reduce((acc, i) => acc + (i.qty_received ?? totalReq), 0) 
            : totalReq;
          const inboundNotes = matchedInboundItems.map(i => i.keeper_notes || i.reject_reason).filter(Boolean).join("; ");

          // Calculate previously dispatched quantity across earlier batches
          const previouslyDispatched = prevDispatches.reduce((sum, d) => {
            if (!d || !d.items) return sum;
            const itemDispatchedSum = d.items
              .filter(di => Boolean(di) && matchSparePartItem(di, itm))
              .reduce((subSum, di) => subSum + (Number(di.qty_dispatched) || 0), 0);
            return sum + itemDispatchedSum;
          }, 0);

          // Default initial dispatch quantity for this phase capped by maxInboundQty received in warehouse
          const availableInboundToDispatch = Math.max(0, maxInboundQty - previouslyDispatched);
          const remainingToDispatch = Math.max(0, Math.min(totalReq - previouslyDispatched, availableInboundToDispatch));

          return {
            spare_part_id: itm.spare_part_id || "",
            spare_part_name: itm.spare_part_name || (itm as any).part_name || "",
            part_number: itm.part_number || "-",
            qty_requested: totalReq,
            qty_approved: totalReq,
            qty_inbound_received: maxInboundQty,
            inbound_notes: inboundNotes,
            previously_dispatched: previouslyDispatched,
            qty_dispatched: remainingToDispatch,
            qty_remaining: Math.max(0, totalReq - previouslyDispatched - remainingToDispatch),
            unit: itm.unit || "PCS",
            unit_price: (itm as any).unit_price !== undefined ? Number((itm as any).unit_price) : 0,
            notes: itm.notes || ""
          };
        }).filter(Boolean);
        setDispatchItems(items);
        const hasAnyShortage = items.some(i => ((i?.qty_requested || 0) - (i?.previously_dispatched || 0)) > 0);
        setTableTabFilter(hasAnyShortage ? "shortage" : "all");
        setTableSearchQuery("");
      }
    } else if (!selectedTug5Id && dispatchSource === "tug5") {
      setDispatchItems([]);
      setTableSearchQuery("");
    }
  }, [selectedTug5Id, dispatchSource, requests, dispatchList, receivingList]);

  React.useEffect(() => {
    if (dispatchSource === "tug10" && selectedTug10Id && materialReturns) {
      const selectedReturn = materialReturns.find(r => Boolean(r) && r.id === selectedTug10Id);
      if (selectedReturn) {
        setWName(selectedReturn.warehouse_name || "GUDANG PENURUNAN");
        setDDest("Target Vessel Side");
        setNotesText(`[TRANSFER ANTAR KAPAL] Penurunan barang dari kapal ${selectedReturn.vessel_name} via TUG 10 [${selectedReturn.return_number}]. ` + (selectedReturn.notes || ""));

        // Find existing dispatches strictly matching this TUG 10 return document
        const prevDispatches = (dispatchList || []).filter(d =>
          isSameTug10Dispatch(d, selectedReturn.return_number, selectedReturn.tug10_number)
        );

        const items = (selectedReturn.items || []).map(itm => {
          if (!itm) return null;
          const totalRet = Number(itm.qty_returned ?? itm.qty_returnable ?? itm.requested_qty ?? 1);

          // Sum previously dispatched quantities across earlier batches
          const previouslyDispatched = prevDispatches.reduce((sum, d) => {
            if (!d || !d.items) return sum;
            const itemDispatchedSum = d.items
              .filter(di => Boolean(di) && matchSparePartItem(di, itm))
              .reduce((subSum, di) => subSum + (Number(di.qty_dispatched) || 0), 0);
            return sum + itemDispatchedSum;
          }, 0);

          const remainingToDispatch = Math.max(0, totalRet - previouslyDispatched);

          return {
            spare_part_id: itm.spare_part_id || "",
            spare_part_name: itm.spare_part_name || itm.part_name || "",
            part_number: itm.part_number || "-",
            qty_requested: totalRet,
            qty_approved: totalRet,
            previously_dispatched: previouslyDispatched,
            qty_dispatched: remainingToDispatch,
            qty_remaining: 0,
            unit: itm.unit || "PCS",
            unit_price: (itm as any).unit_price !== undefined ? Number((itm as any).unit_price) : 0,
            notes: `[TRANSFER DARI KAPAL ${(selectedReturn.vessel_name || "").toUpperCase()}] ` + (itm.notes || "")
          };
        }).filter(Boolean);
        setDispatchItems(items);
        const hasAnyShortage = items.some(i => ((i?.qty_requested || 0) - (i?.previously_dispatched || 0)) > 0);
        setTableTabFilter(hasAnyShortage ? "shortage" : "all");
        setTableSearchQuery("");
      }
    } else if (!selectedTug10Id && dispatchSource === "tug10") {
      setDispatchItems([]);
      setTableSearchQuery("");
    }
  }, [selectedTug10Id, dispatchSource, materialReturns, dispatchList]);

  const handleCreateDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      if (dispatchSource === "tug5") {
        if (!selectedTug5Id) {
          alert("Silakan pilih dokumen Permintaan Barang (TUG 5) terlebih dahulu.");
          setIsLoading(false);
          return;
        }
        const selectedMR = requests.find(r => Boolean(r) && r.id === selectedTug5Id);
        if (!selectedMR) {
          alert("Dokumen TUG 5 tidak ditemukan.");
          setIsLoading(false);
          return;
        }

        const totalQtyDispatchedInThisBatch = dispatchItems.reduce((acc, i) => acc + (Number(i.qty_dispatched) || 0), 0);
        if (totalQtyDispatchedInThisBatch <= 0) {
          alert("Perhatian: Belum ada suku cadang yang ditentukan untuk dikirim pada tahap ini (Total QTY Kirim = 0).\n\nSilakan centang checkbox [Kirim?] atau tentukan jumlah pada kolom QTY Kirim untuk suku cadang yang akan dikirim.");
          setIsLoading(false);
          return;
        }

        const prevDispatches = (dispatchList || []).filter(d => 
          Boolean(d) && (
            (selectedMR.work_order_ref && (d.work_order_ref === selectedMR.work_order_ref || d.spk_number === selectedMR.work_order_ref)) ||
            (d.request_reference === selectedMR.request_number)
          )
        );

        const currentPhase = prevDispatches.length + 1;

        const matchedInbound = (receivingList || []).find(r => 
          Boolean(r) && (
            (r.spk_number && selectedMR.work_order_ref && r.spk_number === selectedMR.work_order_ref) ||
            (r.spk_id && selectedMR.work_order_ref && r.spk_id === selectedMR.work_order_ref) ||
            (r.spk_number && selectedMR.request_number && r.spk_number === selectedMR.request_number)
          )
        );

        const isInboundPartial = matchedInbound ? (
          matchedInbound.status === ReceivingStatus.PARTIAL_REJECT || 
          matchedInbound.status === ReceivingStatus.FULL_REJECT || 
          (matchedInbound.status as string) === "PARTIAL_REJECT" || 
          (matchedInbound.status as string) === "FULL_REJECT" || 
          matchedInbound.items.some(i => {
            const targetQty = i.qty_spk ?? i.qty_ordered ?? 0;
            const st = i.status || i.qc_status;
            return i.qty_received < targetQty || st === "PARTIAL" || st === "REJECTED" || st === "Rejected";
          })
        ) : false;

        const inboundIncompleteList = matchedInbound ? matchedInbound.items
          .filter(i => {
            const targetQty = i.qty_spk ?? i.qty_ordered ?? 0;
            const st = i.status || i.qc_status;
            return i.qty_received < targetQty || st === "REJECTED" || st === "Rejected" || st === "PARTIAL" || Boolean(i.keeper_notes);
          })
          .map(i => {
            const targetQty = i.qty_spk ?? i.qty_ordered ?? 0;
            const name = i.part_name || i.spare_part_name || i.part_number;
            return `[INBOUND PARSIAL] ${name}: SPK ${targetQty} → Diterima Inbound ${i.qty_received} (Kurang ${targetQty - i.qty_received}${i.keeper_notes ? ` - ${i.keeper_notes}` : ""})`;
          }) : [];

        // Check if any item remains unfulfilled after this phase
        const isPartialDispatch = dispatchItems.some(i => {
          const prev = i.previously_dispatched || 0;
          const current = i.qty_dispatched || 0;
          const req = i.qty_requested || 0;
          return (prev + current) < req;
        });

        const isPartial = isPartialDispatch || isInboundPartial;

        // Summary of incomplete items
        const incItems = dispatchItems
          .filter(i => {
            const prev = i.previously_dispatched || 0;
            const current = i.qty_dispatched || 0;
            const req = i.qty_requested || 0;
            return (prev + current) < req;
          })
          .map(i => {
            const prev = i.previously_dispatched || 0;
            const current = i.qty_dispatched || 0;
            const req = i.qty_requested || 0;
            const sisa = req - (prev + current);
            return `[OUTBOUND TAHAP ${currentPhase}] ${i.spare_part_name}: SPK ${req} ${i.unit} → Terkirim Kumulatif (${prev + current}), Sisa ${sisa} ${i.unit}`;
          });

        const allIncompletes = Array.from(new Set([...inboundIncompleteList, ...incItems]));
        const incompleteSummary = allIncompletes.join(" | ");

        const phaseNotes = isPartial 
          ? `[PENGIRIMAN PARSIAL TAHAP ${currentPhase}] ` + notesText 
          : (currentPhase > 1 ? `[PENGIRIMAN SUSULAN LENGKAP TAHAP ${currentPhase}] ` : "") + notesText;

        const customDateIso = dispatchDate 
          ? new Date(`${dispatchDate}T12:00:00.000Z`).toISOString() 
          : new Date().toISOString();

        const payload: Partial<OutboundDispatch> = {
          dispatch_date: dispatchDate || new Date().toISOString().split("T")[0],
          created_at: customDateIso,
          request_reference: selectedMR.request_number,
          vessel_name: selectedMR.vessel_name,
          warehouse_name: wName,
          delivery_destination: dDest,
          notes: phaseNotes,
          courier_name: cName,
          tracking_number: tNumber,
          driver_pic: dPic,
          work_order_ref: selectedMR.work_order_ref || "",
          account_code: selectedMR.account_code || "BPP",
          function_code: selectedMR.function_code || "ARMADA",
          items: dispatchItems.map(i => ({
            ...i,
            qty_remaining: Math.max(0, (i.qty_requested || 0) - (i.previously_dispatched || 0) - (i.qty_dispatched || 0))
          })),
          is_partial: isPartial,
          shipment_phase: currentPhase,
          incomplete_items_summary: incompleteSummary,
          status: isPartial ? "DISPATCHED_PARTIAL" : DispatchStatus.DISPATCHED,
          dispatch_logs: [
            {
              timestamp: customDateIso,
              action: `PENGIRIMAN TAHAP ${currentPhase}`,
              user: role || "Petugas Gudang",
              notes: isPartial 
                ? `Outbound Dispatch Tahap ${currentPhase} (Parsial). Terdapat barang yang belum lengkap dikirim.`
                : `Outbound Dispatch Tahap ${currentPhase} (Lengkap & Terverifikasi).`,
              phase: currentPhase,
              dispatched_items_summary: dispatchItems.map(i => `${i.spare_part_name} (${i.qty_dispatched} ${i.unit})`).join(", ")
            }
          ]
        };

        const createdDisp = await onCreateDispatch(payload);

        // Automatically update the corresponding SPK status
        if (selectedMR.work_order_ref && spkList && onUpdateSPK) {
          const matchedSPK = spkList.find(s => s.spk_number === selectedMR.work_order_ref);
          if (matchedSPK) {
            const newSpkStatus = isPartial ? "Incomplete" : "Dispatched";
            await onUpdateSPK(matchedSPK.id, { status: newSpkStatus });
          }
        }

        setIsCreateModalOpen(false);
        // Reset state values
        setSelectedTug5Id("");
        setDispatchItems([]);
        setCName("Internal Cargo");
        setTNumber("");
        setDPic("");
        setNotesText("");
        setWName("GUDANG UTAMA");
        setDDest("Port Agent / Vessel Side");
        setDispatchDate(new Date().toISOString().split("T")[0]);

        let successMsg = `Pengiriman Tahap ${currentPhase} (TUG 8) berhasil diterbitkan!`;
        if (selectedMR.work_order_ref) {
          successMsg += isPartial 
            ? `\n\n⚠️ Pengiriman ini dikategorikan PARSIAL (Tahap ${currentPhase}). SPK ${selectedMR.work_order_ref} berstatus INCOMPLETE untuk menunggu pengiriman susulan Tahap ${currentPhase + 1}.`
            : `\n\n✓ Seluruh kargo telah lengkap 100% terkirim! Status SPK ${selectedMR.work_order_ref} di-update menjadi DISPATCHED.`;
        }
        alert(successMsg);
      } else {
        // dispatchSource === "tug10"
        if (!selectedTug10Id) {
          alert("Silakan pilih dokumen Bon Pengembalian (TUG 10) terlebih dahulu.");
          setIsLoading(false);
          return;
        }
        const selectedReturn = materialReturns.find(r => r.id === selectedTug10Id);
        if (!selectedReturn) {
          alert("Dokumen TUG 10 tidak ditemukan.");
          setIsLoading(false);
          return;
        }

        const totalQtyDispatchedInThisBatch = dispatchItems.reduce((acc, i) => acc + (Number(i.qty_dispatched) || 0), 0);
        if (totalQtyDispatchedInThisBatch <= 0) {
          alert("Perhatian: Belum ada suku cadang yang ditentukan untuk dikirim pada tahap ini (Total QTY Kirim = 0).\n\nSilakan centang checkbox [Kirim?] atau tentukan jumlah pada kolom QTY Kirim untuk suku cadang yang akan dikirim.");
          setIsLoading(false);
          return;
        }

        const prevDispatches = (dispatchList || []).filter(d =>
          isSameTug10Dispatch(d, selectedReturn.return_number, selectedReturn.tug10_number)
        );
        const currentPhase = prevDispatches.length + 1;

        // Check if any item remains unfulfilled after this phase
        const isPartial = dispatchItems.some(i => {
          const prev = i.previously_dispatched || 0;
          const current = i.qty_dispatched || 0;
          const req = i.qty_requested || 0;
          return (prev + current) < req;
        });

        const incItems = dispatchItems
          .filter(i => {
            const prev = i.previously_dispatched || 0;
            const current = i.qty_dispatched || 0;
            const req = i.qty_requested || 0;
            return (prev + current) < req;
          })
          .map(i => {
            const prev = i.previously_dispatched || 0;
            const current = i.qty_dispatched || 0;
            const req = i.qty_requested || 0;
            const sisa = req - (prev + current);
            return `[OUTBOUND TUG 10 TAHAP ${currentPhase}] ${i.spare_part_name}: TUG 10 ${req} ${i.unit} → Terkirim Kumulatif (${prev + current}), Sisa ${sisa} ${i.unit}`;
          });

        const incompleteSummary = incItems.join(" | ");

        const ensuredTug10Notes = (notesText || "").includes(`via TUG 10 [${selectedReturn.return_number}]`)
          ? notesText
          : `[TRANSFER ANTAR KAPAL] Penurunan barang dari kapal ${selectedReturn.vessel_name} via TUG 10 [${selectedReturn.return_number}]. ${notesText || ""}`;

        const phaseNotes = isPartial
          ? `[PENGIRIMAN PARSIAL TAHAP ${currentPhase}] ` + ensuredTug10Notes
          : (currentPhase > 1 ? `[PENGIRIMAN SUSULAN LENGKAP TAHAP ${currentPhase}] ` : "") + ensuredTug10Notes;

        const vTarget = targetVesselName.trim() || `Kapal Penerima (ex-${selectedReturn.vessel_name})`;

        const customDateIso = dispatchDate 
          ? new Date(`${dispatchDate}T12:00:00.000Z`).toISOString() 
          : new Date().toISOString();

        const payload: Partial<OutboundDispatch> = {
          dispatch_date: dispatchDate || new Date().toISOString().split("T")[0],
          created_at: customDateIso,
          request_reference: selectedReturn.return_number,
          vessel_name: vTarget,
          warehouse_name: wName || selectedReturn.warehouse_name || "GUDANG PENURUNAN",
          delivery_destination: dDest || "Target Vessel Side",
          notes: phaseNotes,
          courier_name: cName || "Internal Cargo",
          tracking_number: tNumber || "-",
          driver_pic: dPic || "-",
          work_order_ref: selectedReturn.work_order_number || selectedReturn.spk_number || "",
          account_code: selectedReturn.account_code || "BPP",
          function_code: selectedReturn.function_code || "ARMADA",
          items: dispatchItems.map(i => ({
            ...i,
            qty_remaining: Math.max(0, (i.qty_requested || 0) - (i.previously_dispatched || 0) - (i.qty_dispatched || 0))
          })),
          is_partial: isPartial,
          shipment_phase: currentPhase,
          incomplete_items_summary: incompleteSummary,
          status: isPartial ? "DISPATCHED_PARTIAL" : DispatchStatus.DISPATCHED,
          dispatch_logs: [
            {
              timestamp: customDateIso,
              action: `PENGIRIMAN TUG 10 TAHAP ${currentPhase}`,
              user: role || "Petugas Gudang",
              notes: isPartial
                ? `Outbound Dispatch TUG 10 Tahap ${currentPhase} (Parsial). Masih terdapat sisa barang yang belum dikirim.`
                : `Outbound Dispatch TUG 10 Tahap ${currentPhase} (Lengkap & Terverifikasi).`,
              phase: currentPhase,
              dispatched_items_summary: dispatchItems
                .filter(i => (Number(i.qty_dispatched) || 0) > 0)
                .map(i => `${i.spare_part_name} (${i.qty_dispatched} ${i.unit})`)
                .join(", ")
            }
          ]
        };

        const createdDisp = await onCreateDispatch(payload);

        // Update the TUG 10 return document status (Completed only if 100% dispatched)
        if (onUpdateReturn) {
          const dispNum = createdDisp?.dispatch_number || "DSP-V2V";
          if (!isPartial) {
            await onUpdateReturn(selectedReturn.id, {
              status: "Completed",
              dispatch_reference: dispNum,
              notes: (selectedReturn.notes || "") + `\n[SINKRONISASI] Ditransfer lengkap ke kapal ${vTarget} dengan TUG 8: ${dispNum}`
            });
          } else {
            await onUpdateReturn(selectedReturn.id, {
              status: selectedReturn.status === "Draft" ? "Submitted" : selectedReturn.status,
              dispatch_reference: dispNum,
              notes: (selectedReturn.notes || "") + `\n[SINKRONISASI PARSIAL TAHAP ${currentPhase}] Sebagian barang ditransfer ke kapal ${vTarget} dengan TUG 8: ${dispNum}`
            });
          }
        }

        setIsCreateModalOpen(false);
        // Reset state values
        setSelectedTug10Id("");
        setDispatchItems([]);
        setTargetVesselName("");
        setDispatchSource("tug5");
        setCName("Internal Cargo");
        setTNumber("");
        setDPic("");
        setNotesText("");
        setWName("GUDANG UTAMA");
        setDDest("Port Agent / Vessel Side");
        setDispatchDate(new Date().toISOString().split("T")[0]);

        const tug10SuccessMsg = isPartial
          ? `Pengiriman Parsial Tahap ${currentPhase} dari TUG 10 berhasil diterbitkan!\n\n⚠️ Masih ada sisa suku cadang pada TUG 10 (${selectedReturn.return_number}) untuk pengiriman susulan Tahap ${currentPhase + 1}. Dokumen TUG 10 belum ditandai Completed sampai seluruh sisa selesai dikirim.`
          : `Transfer Antar Kapal Lengkap 100% Berhasil (Tahap ${currentPhase})!\n\nDokumen Pengiriman TUG 8 telah terbit untuk kapal ${vTarget} dan terhubung dengan TUG 10 (${selectedReturn.return_number}). Status dokumen TUG 10 otomatis diubah menjadi COMPLETED.`;
        alert(tug10SuccessMsg);
      }
    } catch (err: any) {
      alert("Gagal membuat pengiriman: " + err.message);
    } finally {
      setIsLoading(false);
    }
  };

  // Parse location coordinates realistically for any spare part
  const getShelfCoordinates = (p: SparePart) => {
    const zones = ["Zone A (Heavy Mechanical)", "Zone B (Consumables)", "Zone C (Pipes & Fittings)", "Zone D (Auxiliary Spares)"];
    const textHash = p.sku || p.part_number || "A";
    const zoneIdx = Math.abs(textHash.charCodeAt(0) % zones.length);
    const rackNum = String(Math.abs((textHash.charCodeAt(1) || 1) % 5) + 1).padStart(2, "0");
    const lvlNum = String(Math.abs((textHash.charCodeAt(2) || 2) % 4) + 1).padStart(2, "0");
    const binNum = String(Math.abs((textHash.charCodeAt(3) || 3) % 20) + 1).padStart(2, "0");
    
    return {
      zone: zones[zoneIdx],
      rack: rackNum,
      level: lvlNum,
      bin: binNum,
      locationCode: `${zones[zoneIdx].split(" ")[1].substring(0, 1)}-R${rackNum}-L${lvlNum}-B${binNum}`
    };
  };

  const handleOpenUpdateModal = (dsp: OutboundDispatch) => {
    setSelectedDispatch(dsp);
    setCourierName(dsp.courier_name || "");
    setTrackingNumber(dsp.tracking_number || "");
    setDriverPic(dsp.driver_pic || "");
    setWarehouseName(dsp.warehouse_name || "Gudang Merak");
    setDeliveryDestination(dsp.delivery_destination || "");
    setNotes(dsp.notes || "");
    setDispatchStatusFlg(dsp.status);
    const dVal = (dsp as any).dispatch_date || (dsp.created_at ? dsp.created_at.split("T")[0] : "");
    setEditDispatchDate(dVal ? dVal.split("T")[0] : new Date().toISOString().split("T")[0]);
    setEditVesselName(dsp.vessel_name || "");
    setEditTug8Number(dsp.tug8_number || dsp.bon_pengeluaran_number || "");
    setEditSuratJalanNumber(dsp.surat_jalan_number || "");
    setEditItems(
      (dsp.items || []).map((itm, i) => ({
        ...itm,
        spare_part_id: itm.spare_part_id || `item-${Date.now()}-${i}`,
        spare_part_name: itm.spare_part_name || "Suku Cadang",
        part_number: itm.part_number || "-",
        qty_requested: itm.qty_requested !== undefined ? Number(itm.qty_requested) : (Number(itm.qty_dispatched) || 1),
        qty_dispatched: itm.qty_dispatched !== undefined ? Number(itm.qty_dispatched) : (Number(itm.qty_requested) || 1),
        unit_price: itm.unit_price !== undefined ? Number(itm.unit_price) : 0,
        unit: itm.unit || "PCS"
      }))
    );
    setShowAddItemForm(false);
    setSelectedAddPartId("");
    setCustomPartName("");
    setCustomPartNumber("");
    setCustomPartQty(1);
    setCustomPartUnit("PCS");
    setCustomPartPrice(0);
    setErrorMessage(null);
  };

  const handleAddEditItem = () => {
    let name = customPartName.trim();
    let num = customPartNumber.trim();
    let unit = customPartUnit.trim() || "PCS";
    let price = customPartPrice;
    let partId = selectedAddPartId;

    if (selectedAddPartId) {
      const p = parts.find(part => part.id === selectedAddPartId);
      if (p) {
        name = name || p.part_name;
        num = num || p.part_number;
        unit = unit || p.unit || "PCS";
        price = price || p.unit_price || 0;
      }
    }

    if (!name) {
      alert("Harap masukkan nama suku cadang atau pilih dari katalog.");
      return;
    }

    const newItem = {
      spare_part_id: partId || `custom-${Date.now()}`,
      spare_part_name: name,
      part_number: num || "-",
      qty_requested: Number(customPartQty) || 1,
      qty_dispatched: Number(customPartQty) || 1,
      unit: unit,
      unit_price: Number(price) || 0
    };

    setEditItems(prev => [...prev, newItem]);
    setSelectedAddPartId("");
    setCustomPartName("");
    setCustomPartNumber("");
    setCustomPartQty(1);
    setCustomPartUnit("PCS");
    setCustomPartPrice(0);
    setShowAddItemForm(false);
  };

  const handleCommitDispatchUpdate = async () => {
    if (!selectedDispatch) return;
    if (!editVesselName.trim()) {
      setErrorMessage("Nama kapal tujuan tidak boleh kosong.");
      return;
    }
    if (editItems.length === 0) {
      setErrorMessage("Daftar barang tidak boleh kosong. Minimal harus ada 1 suku cadang.");
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const isPartialCalc = editItems.some(i => (Number(i.qty_dispatched) || 0) < (Number(i.qty_requested) || Number(i.qty_dispatched) || 0));
      const incompleteSummary = editItems
        .filter(i => (Number(i.qty_dispatched) || 0) < (Number(i.qty_requested) || 0))
        .map(i => `${i.spare_part_name} (${i.part_number}): Terkirim ${i.qty_dispatched || 0}/${i.qty_requested} ${i.unit}`)
        .join("; ");

      const sanitizedItems = editItems.map(itm => ({
        ...itm,
        qty_dispatched: Number(itm.qty_dispatched) || 0,
        qty_requested: Number(itm.qty_requested) !== undefined ? Number(itm.qty_requested) : (Number(itm.qty_dispatched) || 0),
        unit_price: Number(itm.unit_price) || 0
      }));

      const updatePayload: Partial<OutboundDispatch> = {
        status: dispatchStatusFlg,
        courier_name: courierName,
        tracking_number: trackingNumber,
        driver_pic: driverPic,
        warehouse_name: warehouseName,
        delivery_destination: deliveryDestination,
        notes: notes,
        vessel_name: editVesselName,
        tug8_number: editTug8Number || selectedDispatch.tug8_number,
        bon_pengeluaran_number: editTug8Number || selectedDispatch.bon_pengeluaran_number,
        surat_jalan_number: editSuratJalanNumber || selectedDispatch.surat_jalan_number,
        items: sanitizedItems,
        is_partial: isPartialCalc,
        incomplete_items_summary: isPartialCalc ? incompleteSummary : undefined,
        dispatch_date: editDispatchDate || undefined,
        created_at: editDispatchDate ? new Date(`${editDispatchDate}T12:00:00.000Z`).toISOString() : selectedDispatch.created_at
      };

      await onUpdateDispatch(selectedDispatch.id, updatePayload);
      setSelectedDispatch(null);
    } catch (err: any) {
      setErrorMessage(err.message || "Gagal memperbarui status dan data pengiriman.");
    } finally {
      setIsLoading(false);
    }
  };

  // Helper to match item dates against current datePreset / date filters
  const isDateInFilter = (dateStr?: string) => {
    if (!dateStr) return true;
    if (datePreset !== "ALL" && datePreset !== "CUSTOM") {
      if (!dateStr.startsWith(datePreset)) return false;
    }
    if (dateFrom && dateStr < dateFrom) return false;
    if (dateTo && dateStr > dateTo) return false;
    return true;
  };

  // Filtered TUG 5 requests
  const filteredTug5List = React.useMemo(() => {
    return (requests || []).filter(r => {
      if (!r) return false;
      const vName = r.vessel_name || "";
      const reqNum = r.request_number || "";
      const tug5Num = r.tug5_number || "";
      const woRef = r.work_order_ref || "";
      const dateVal = r.request_date || (r.created_at ? r.created_at.split("T")[0] : "");
      const matchesSearch = search === "" || 
        reqNum.toLowerCase().includes(search.toLowerCase()) || 
        tug5Num.toLowerCase().includes(search.toLowerCase()) || 
        vName.toLowerCase().includes(search.toLowerCase()) || 
        woRef.toLowerCase().includes(search.toLowerCase());
      const matchesVessel = vesselFilter === "All" || vName === vesselFilter;
      return matchesSearch && matchesVessel && isDateInFilter(dateVal);
    });
  }, [requests, search, vesselFilter, datePreset, dateFrom, dateTo]);

  // Filtered TUG 6 requests
  const filteredTug6List = React.useMemo(() => {
    const rawList = (requestsTUG6 && requestsTUG6.length > 0) ? requestsTUG6 : (requests || []).filter(r => r && (r as any).tug_type === "TUG6");
    return rawList.filter(r => {
      if (!r) return false;
      const vName = r.vessel_name || "";
      const reqNum = r.request_number || "";
      const tug6Num = r.tug6_number || "";
      const tug5Num = r.tug5_number || "";
      const woRef = r.work_order_ref || "";
      const dateVal = r.request_date || (r.created_at ? r.created_at.split("T")[0] : "");
      const matchesSearch = search === "" || 
        reqNum.toLowerCase().includes(search.toLowerCase()) || 
        tug6Num.toLowerCase().includes(search.toLowerCase()) || 
        tug5Num.toLowerCase().includes(search.toLowerCase()) || 
        vName.toLowerCase().includes(search.toLowerCase()) || 
        woRef.toLowerCase().includes(search.toLowerCase());
      const matchesVessel = vesselFilter === "All" || vName === vesselFilter;
      return matchesSearch && matchesVessel && isDateInFilter(dateVal);
    });
  }, [requestsTUG6, requests, search, vesselFilter, datePreset, dateFrom, dateTo]);

  // Extract unique lists of vessels for filters
  const uniqueVessels = Array.from(new Set((dispatchList || []).filter(d => d && d.vessel_name).map(d => d.vessel_name))).filter(Boolean);

  // Filtering dispatches
  const filtered = (dispatchList || []).filter(d => {
    if (!d) return false;
    const vName = d.vessel_name || "";
    const dispNum = d.dispatch_number || "";
    const tug8Num = d.tug8_number || "";
    const reqRef = d.request_reference || "";
    const woRef = d.work_order_ref || "";
    const spkNum = d.spk_number || "";
    const bonNum = d.bon_pengeluaran_number || "";
    const sjNum = d.surat_jalan_number || "";
    const notes = d.notes || "";
    const courier = d.courier_name || d.driver_name || d.transporter_name || "";
    const sLower = search.toLowerCase().trim();

    const matchesSearch = 
      !sLower ||
      (d.id && d.id.toLowerCase() === sLower) ||
      vName.toLowerCase().includes(sLower) || 
      dispNum.toLowerCase().includes(sLower) || 
      tug8Num.toLowerCase().includes(sLower) || 
      reqRef.toLowerCase().includes(sLower) ||
      woRef.toLowerCase().includes(sLower) ||
      spkNum.toLowerCase().includes(sLower) ||
      bonNum.toLowerCase().includes(sLower) ||
      sjNum.toLowerCase().includes(sLower) ||
      notes.toLowerCase().includes(sLower) ||
      courier.toLowerCase().includes(sLower) ||
      (d.items && d.items.some(i => 
        (i.part_number && i.part_number.toLowerCase().includes(sLower)) ||
        (i.spare_part_name && i.spare_part_name.toLowerCase().includes(sLower))
      ));

    const matchesStatus = 
      statusFilter === "All" || 
      d.status === statusFilter || 
      (statusFilter === "DISPATCHED_PARTIAL" && (d.is_partial || d.status === "DISPATCHED_PARTIAL"));
    const matchesVessel = vesselFilter === "All" || vName === vesselFilter;

    // Time filter evaluation
    const dDate = (d as any).dispatch_date || (d.created_at ? d.created_at.split("T")[0] : "") || d.created_at || "";
    const matchesTime = isDateInFilter(dDate);

    return matchesSearch && matchesStatus && matchesVessel && matchesTime;
  });

  const handlePrintFilteredTUG5 = () => {
    let filterLabel = "Semua TUG 5";
    if (datePreset !== "ALL" && datePreset !== "CUSTOM") filterLabel = `Periode ${formatMonthName(datePreset)}`;
    else if (dateFrom || dateTo) filterLabel = `Kustom (${dateFrom || "Awal"} s/d ${dateTo || "Akhir"})`;

    if (filteredTug5List.length === 0) {
      const emptyDoc: MaterialRequest = {
        id: `tug5-empty-${Date.now()}`,
        request_number: "MR-2026-NIHIL",
        tug5_number: "TUG5-2026-NIHIL",
        vessel_name: "-",
        request_date: dateFrom || new Date().toISOString().split("T")[0],
        requester_name: "-",
        warehouse_name: "Gudang Merak",
        delivery_address: "Pelabuhan Merak, Cilegon, Banten",
        work_order_ref: "WO-REF",
        account_code: "BPP",
        function_code: "ARMADA",
        remarks: `Dokumen Rekapitulasi TUG 5 (${filterLabel} - NIHIL)`,
        status: "Approved",
        items: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      if (onPreviewTUG5) onPreviewTUG5(emptyDoc);
      else onPreviewDocument("tug5" as any, emptyDoc as any);
    } else if (filteredTug5List.length === 1) {
      if (onPreviewTUG5) onPreviewTUG5(filteredTug5List[0]);
      else onPreviewDocument("tug5" as any, filteredTug5List[0] as any);
    } else {
      const combinedItems: any[] = [];
      filteredTug5List.forEach(req => {
        if (req.items) {
          req.items.forEach(itm => {
            combinedItems.push({
              ...itm,
              notes: `${itm.notes || ""} (${req.tug5_number || req.request_number} - ${req.vessel_name})`
            });
          });
        }
      });

      const vessels = Array.from(new Set(filteredTug5List.map(r => r.vessel_name).filter(Boolean)));
      const combinedDoc: MaterialRequest = {
        ...filteredTug5List[0],
        request_number: `REKAP-TUG5-${filteredTug5List.length}-FORM`,
        tug5_number: `TUG5-REKAP-${filteredTug5List.length}`,
        vessel_name: vessels.length > 0 ? (vessels.length > 3 ? `${vessels.slice(0, 3).join(", ")} (+${vessels.length - 3} Kapal)` : vessels.join(" / ")) : "-",
        items: combinedItems,
        remarks: `Dokumen Rekapitulasi TUG 5 (${filterLabel}) • Total ${filteredTug5List.length} Form TUG 5`
      };
      if (onPreviewTUG5) onPreviewTUG5(combinedDoc);
      else onPreviewDocument("tug5" as any, combinedDoc as any);
    }
  };

  const handlePrintFilteredTUG6 = () => {
    let filterLabel = "Semua TUG 6";
    if (datePreset !== "ALL" && datePreset !== "CUSTOM") filterLabel = `Periode ${formatMonthName(datePreset)}`;
    else if (dateFrom || dateTo) filterLabel = `Kustom (${dateFrom || "Awal"} s/d ${dateTo || "Akhir"})`;

    if (filteredTug6List.length === 0) {
      const emptyDoc: MaterialRequest = {
        id: `tug6-empty-${Date.now()}`,
        request_number: "MR6-2026-NIHIL",
        tug6_number: "TUG6-2026-NIHIL",
        tug5_number: "TUG6-2026-NIHIL",
        vessel_name: "-",
        request_date: dateFrom || new Date().toISOString().split("T")[0],
        requester_name: "-",
        warehouse_name: "Gudang Merak",
        delivery_address: "Pelabuhan Merak, Cilegon, Banten",
        work_order_ref: "WO-REF",
        account_code: "BPP",
        function_code: "ARMADA",
        remarks: `Dokumen Rekapitulasi TUG 6 (${filterLabel} - NIHIL)`,
        status: "Approved",
        items: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      if (onPreviewTUG6) onPreviewTUG6(emptyDoc);
      else onPreviewDocument("tug6" as any, emptyDoc as any);
    } else if (filteredTug6List.length === 1) {
      if (onPreviewTUG6) onPreviewTUG6(filteredTug6List[0]);
      else onPreviewDocument("tug6" as any, filteredTug6List[0] as any);
    } else {
      const combinedItems: any[] = [];
      filteredTug6List.forEach(req => {
        if (req.items) {
          req.items.forEach(itm => {
            combinedItems.push({
              ...itm,
              notes: `${itm.notes || ""} (${req.tug6_number || req.tug5_number || req.request_number} - ${req.vessel_name})`
            });
          });
        }
      });

      const vessels = Array.from(new Set(filteredTug6List.map(r => r.vessel_name).filter(Boolean)));
      const combinedDoc: MaterialRequest = {
        ...filteredTug6List[0],
        request_number: `REKAP-TUG6-${filteredTug6List.length}-FORM`,
        tug6_number: `TUG6-REKAP-${filteredTug6List.length}`,
        tug5_number: `TUG6-REKAP-${filteredTug6List.length}`,
        vessel_name: vessels.length > 0 ? (vessels.length > 3 ? `${vessels.slice(0, 3).join(", ")} (+${vessels.length - 3} Kapal)` : vessels.join(" / ")) : "-",
        items: combinedItems,
        remarks: `Dokumen Rekapitulasi TUG 6 (${filterLabel}) • Total ${filteredTug6List.length} Form TUG 6`
      };
      if (onPreviewTUG6) onPreviewTUG6(combinedDoc);
      else onPreviewDocument("tug6" as any, combinedDoc as any);
    }
  };

  const handlePrintFilteredTUG8 = () => {
    if (filtered.length === 0) {
      const periodLabel = (datePreset !== "ALL" && datePreset !== "CUSTOM") 
        ? formatMonthName(datePreset) 
        : (dateFrom || dateTo) 
          ? `Kustom (${dateFrom || "Awal"} s/d ${dateTo || "Akhir"})` 
          : "Periode Terpilih";
      const emptyDoc: OutboundDispatch = {
        id: `empty-tug8-${Date.now()}`,
        dispatch_number: (datePreset !== "ALL" && datePreset !== "CUSTOM") ? `TUG8-${datePreset}-NIHIL` : "TUG8-2026-NIHIL",
        tug8_number: (datePreset !== "ALL" && datePreset !== "CUSTOM") ? `BPB-${datePreset}-NIHIL` : "BPB-2026-NIHIL",
        request_reference: "MANUAL",
        vessel_name: "-",
        warehouse_name: "GUDANG MERAK CENTRAL",
        delivery_destination: "Port Agent / Vessel Side",
        courier_name: "INTERNAL CARGO TRANSIT",
        tracking_number: "-",
        driver_pic: "-",
        work_order_ref: "WO-MECH-99",
        account_code: "BPP",
        function_code: "ARMADA",
        status: DispatchStatus.COMPLETED,
        notes: `Dokumen Rekapitulasi TUG 8 (${periodLabel} - NIHIL)`,
        items: [],
        created_by: "Staff Dispatch",
        created_at: (datePreset !== "ALL" && datePreset !== "CUSTOM") ? `${datePreset}-01` : new Date().toISOString()
      };
      onPreviewDocument("bon", emptyDoc);
    } else if (filtered.length === 1) {
      onPreviewDocument("bon", filtered[0]);
    } else {
      const combinedItems: any[] = [];
      filtered.forEach(dsp => {
        if (dsp.items) {
          dsp.items.forEach(itm => {
            combinedItems.push({
              ...itm,
              notes: `${itm.notes || ""} (${dsp.dispatch_number || dsp.tug8_number || "TUG8"} - ${dsp.vessel_name})`
            });
          });
        }
      });
      const vessels = Array.from(new Set(filtered.filter(d => d && d.vessel_name).map(d => d.vessel_name))).filter(Boolean);
      const combinedDoc: OutboundDispatch = {
        ...filtered[0],
        dispatch_number: `REKAP-TUG8-${filtered.length}-ITEMS`,
        tug8_number: `BPB-REKAP-${filtered.length}`,
        vessel_name: vessels.length > 0 ? (vessels.length > 3 ? `${vessels.slice(0, 3).join(", ")} (+${vessels.length - 3} Kapal)` : vessels.join(" / ")) : "-",
        items: combinedItems,
        notes: `Rekapitulasi gabungan ${filtered.length} dokumen TUG 8`
      };
      onPreviewDocument("bon", combinedDoc);
    }
  };

  const dspTotalPages = Math.ceil(filtered.length / dspPerPage) || 1;
  const paginatedDsp = filtered.slice((dspPage - 1) * dspPerPage, dspPage * dspPerPage);

  // Ensure the page containing the highlighted dispatch is currently displayed
  React.useEffect(() => {
    if (highlightedDispatchId && filtered.length > 0) {
      const idx = filtered.findIndex(d => d.id === highlightedDispatchId);
      if (idx !== -1) {
        const targetPage = Math.floor(idx / dspPerPage) + 1;
        if (targetPage !== dspPage) {
          setDspPage(targetPage);
        }
      }
    }
  }, [highlightedDispatchId, filtered, dspPerPage, dspPage]);

  // Smooth scroll to the highlighted dispatch row
  React.useEffect(() => {
    if (highlightedDispatchId) {
      const timer = setTimeout(() => {
        const el = document.getElementById(`dispatch-row-${highlightedDispatchId}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [highlightedDispatchId, paginatedDsp]);

  const activeDispatchItem = useMemo(() => {
    if (!activeActionId) return null;
    return dispatchList.find(d => d.id === activeActionId) || null;
  }, [activeActionId, dispatchList]);

  const isAllPageSelected = paginatedDsp.length > 0 && paginatedDsp.every(d => selectedDspIds.includes(d.id));
  const isSomePageSelected = paginatedDsp.some(d => selectedDspIds.includes(d.id));

  const handleSelectAllPage = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const pageIds = paginatedDsp.map(r => r.id);
      const combined = Array.from(new Set([...selectedDspIds, ...pageIds]));
      setSelectedDspIds(combined);
    } else {
      const pageIds = new Set(paginatedDsp.map(r => r.id));
      setSelectedDspIds(selectedDspIds.filter(id => !pageIds.has(id)));
    }
  };

  const handleToggleSelectRow = (id: string, e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.target.checked) {
      setSelectedDspIds(prev => [...prev, id]);
    } else {
      setSelectedDspIds(prev => prev.filter(item => item !== id));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedDspIds.length === 0 || !onDeleteDispatch) return;
    const confirmMsg = `Apakah Anda yakin ingin menghapus ${selectedDspIds.length} dokumen TUG 8 yang dichecklist?`;
    if (!window.confirm(confirmMsg)) return;

    setIsBulkDeleting(true);
    const totalToDelete = selectedDspIds.length;
    try {
      for (const id of selectedDspIds) {
        await onDeleteDispatch(id);
      }
      setSelectedDspIds([]);
      alert(`Berhasil menghapus ${totalToDelete} dokumen TUG 8.`);
    } catch (err: any) {
      console.error("Bulk delete error:", err);
      alert("Terjadi kesalahan saat menghapus dokumen TUG 8: " + (err?.message || err));
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const safeDispatchList = (dispatchList || []).filter(Boolean);

  const statsActiveCount = safeDispatchList.filter(d => d.status !== DispatchStatus.DELIVERED && d.status !== DispatchStatus.COMPLETED && d.status !== "Completed" as any).length;
  const statsDraftCount = safeDispatchList.filter(d => d.status === DispatchStatus.DRAFT).length;
  const statsTransitCount = safeDispatchList.filter(d => d.status === DispatchStatus.DISPATCHED).length;
  const statsArchiveCount = safeDispatchList.filter(d => d.status === DispatchStatus.DELIVERED || d.status === DispatchStatus.COMPLETED || d.status === "Completed" as any).length;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-50 border-l border-slate-200">
      
      {/* Upper Brand / Title Area */}
      <div className="bg-white border-b border-slate-200 px-6 py-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shrink-0 shadow-xs no-print">
        <div>
          <h1 className="text-base font-display font-black text-slate-900 uppercase tracking-tight flex items-center gap-2.5">
            <Truck className="w-5 h-5 text-blue-600" /> Dispatch & Outbound Logistics (TUG 8)
          </h1>
          <p className="text-xs text-slate-500 mt-1 font-sans font-medium">
            Manage Picking, Packaging, Stock Allocations, and Bon Pengeluaran issue slips
          </p>
        </div>

        {/* Operational Flow Stats & Action Button */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-white border border-slate-200 shadow-xs rounded px-2.5 py-1 text-center select-none font-mono">
              <span className="text-[9px] text-slate-450 block uppercase font-black">Drafts</span>
              <span className="text-xs font-black text-slate-700">{statsDraftCount}</span>
            </div>
            <div className="bg-white border border-slate-200 shadow-xs rounded px-2.5 py-1 text-center select-none font-mono">
              <span className="text-[9px] text-blue-500 block uppercase font-black">In Progress</span>
              <span className="text-xs font-black text-blue-600">{statsActiveCount}</span>
            </div>
            <div className="bg-white border border-slate-200 shadow-xs rounded px-2.5 py-1 text-center select-none font-mono">
              <span className="text-[9px] text-orange-500 block uppercase font-black">On Transit</span>
              <span className="text-xs font-black text-orange-600">{statsTransitCount}</span>
            </div>
            <div className="bg-white border border-slate-200 shadow-xs rounded px-2.5 py-1 text-center select-none font-mono">
              <span className="text-[9px] text-green-500 block uppercase font-black">Delivered</span>
              <span className="text-xs font-black text-green-600">{statsArchiveCount}</span>
            </div>
          </div>

          {role !== UserRole.VIEWER && (
            <button
              onClick={() => {
                setDispatchSource("tug5");
                setSelectedTug5Id("");
                setSelectedTug10Id("");
                setTug5SearchQuery("");
                setTug10SearchQuery("");
                setIsTug5DropdownOpen(false);
                setIsTug10DropdownOpen(false);
                setIsCreateModalOpen(true);
              }}
              className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white font-mono text-xs uppercase font-extrabold px-5 py-3 rounded-lg shadow-md hover:shadow-blue-500/20 transition-all cursor-pointer font-sans"
            >
              <Truck className="w-4 h-4" /> Tambah Dispatch (TUG 8)
            </button>
          )}
        </div>
      </div>

      {/* Searching & Analytical Filters */}
      <section className="bg-white border-b border-slate-200 px-6 py-4 flex flex-col gap-3 shrink-0 shadow-xs no-print">
        
        {/* Row 1: Keyword, Status, Vessel & Cetak Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Keyword */}
          <div className="relative w-full sm:w-80">
            <input
              type="text"
              placeholder="Cari kapal, no. TUG 8, PO/SPK, dispatch..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-50 border border-slate-250 text-slate-800 p-2.5 pl-9 pr-8 text-xs rounded-lg outline-none focus:border-blue-600 focus:bg-white placeholder:text-slate-450 font-sans font-medium"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setHighlightedDispatchId(null);
                }}
                className="absolute right-2.5 top-3 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer rounded-full hover:bg-slate-200 transition-colors"
                title="Hapus pencarian"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Controls: Status, Vessel, Print */}
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] font-bold">
            {/* Status Filter */}
            <div className="flex items-center gap-1.5 text-slate-600">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <span>Status:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg p-2 text-[11px] font-bold text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
              >
                <option value="All">Semua Status</option>
                <option value="DISPATCHED_PARTIAL">⚠️ Dispatched Parsial</option>
                <option value={DispatchStatus.DRAFT}>Draft</option>
                <option value={DispatchStatus.PICKING}>Picking</option>
                <option value={DispatchStatus.PACKED}>Packed</option>
                <option value={DispatchStatus.READY_TO_DISPATCH}>Ready To Dispatch</option>
                <option value={DispatchStatus.DISPATCHED}>Dispatched</option>
                <option value={DispatchStatus.DELIVERED}>Delivered</option>
                <option value={DispatchStatus.COMPLETED}>Completed</option>
              </select>
            </div>

            {/* Vessel Filter */}
            <div className="flex items-center gap-1.5 text-slate-600">
              <Anchor className="w-3.5 h-3.5 text-slate-400" />
              <span>Vessel:</span>
              <select
                value={vesselFilter}
                onChange={(e) => setVesselFilter(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg p-2 text-[11px] font-bold text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
              >
                <option value="All">Semua Kapal</option>
                {uniqueVessels.map(v => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </div>

            {/* Print Buttons Area */}
            <div className="flex items-center gap-1.5 ml-1 shrink-0">
              {/* Cetak TUG 5 Button */}
              <button
                type="button"
                onClick={handlePrintFilteredTUG5}
                className="bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white font-mono font-bold text-xs uppercase px-3 py-1.5 rounded-lg shadow-xs hover:shadow transition-all cursor-pointer flex items-center gap-1.5"
                title="Cetak Dokumen TUG 5 Sesuai Rentang Waktu / Filter"
              >
                <Printer className="w-3.5 h-3.5 text-white" />
                <span>Cetak TUG 5 ({filteredTug5List.length})</span>
              </button>

              {/* Cetak TUG 6 Button */}
              <button
                type="button"
                onClick={handlePrintFilteredTUG6}
                className="bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-mono font-bold text-xs uppercase px-3 py-1.5 rounded-lg shadow-xs hover:shadow transition-all cursor-pointer flex items-center gap-1.5"
                title="Cetak Dokumen TUG 6 Sesuai Rentang Waktu / Filter"
              >
                <Printer className="w-3.5 h-3.5 text-white" />
                <span>Cetak TUG 6 ({filteredTug6List.length})</span>
              </button>

              {/* Cetak TUG 8 Button */}
              <button
                type="button"
                onClick={handlePrintFilteredTUG8}
                className="bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-mono font-bold text-xs uppercase px-3 py-1.5 rounded-lg shadow-xs hover:shadow transition-all cursor-pointer flex items-center gap-1.5"
                title="Cetak Dokumen TUG 8 Sesuai Rentang Waktu / Filter"
              >
                <Printer className="w-3.5 h-3.5 text-white" />
                <span>Cetak TUG 8 ({filtered.length})</span>
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Periode Bulan & Tahun + Custom Date Picker + Counter */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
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
                      setDateFrom("");
                      setDateTo("");
                    }
                  }}
                  className="bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold font-sans rounded-lg pl-3 pr-8 py-1.5 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all cursor-pointer appearance-none"
                  title="Pilih Bulan & Tahun Periode Dispatch Outbound"
                >
                  <option value="ALL">Semua Periode ({(dispatchList || []).length} Data)</option>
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
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setDatePreset("CUSTOM");
                }}
                className="bg-white border border-slate-200 rounded px-2 py-1 text-[11px] font-mono font-semibold text-slate-700 focus:outline-none focus:border-blue-500"
                title="Tanggal Dispatch Dari"
              />
              <span className="text-[10px] font-bold text-slate-400 font-mono">s/d</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setDatePreset("CUSTOM");
                }}
                className="bg-white border border-slate-200 rounded px-2 py-1 text-[11px] font-mono font-semibold text-slate-700 focus:outline-none focus:border-blue-500"
                title="Tanggal Dispatch Sampai"
              />
            </div>

            {/* Reset Button */}
            {(datePreset !== "ALL" || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => { setDatePreset("ALL"); setDateFrom(""); setDateTo(""); }}
                className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-[10px] font-bold cursor-pointer transition-all flex items-center gap-1"
                title="Reset Filter Tanggal"
              >
                <X className="w-3 h-3" />
                <span>Reset Tanggal</span>
              </button>
            )}
          </div>

          {/* Menampilkan Counter */}
          <div className="ml-auto text-[10px] text-slate-500 font-mono tracking-wider font-extrabold uppercase flex items-center gap-2">
            <Boxes className="w-4 h-4 text-blue-600" />
            <span>Menampilkan <strong className="text-slate-900 font-black">{filtered.length}</strong> dari {(dispatchList || []).length} Data Outbound</span>
          </div>
        </div>
      </section>

      {/* Main Table Segment */}
      <section className="flex-1 flex flex-col min-h-0 bg-white">
        
        {/* Bulk Delete Action Bar */}
        {selectedDspIds.length > 0 && onDeleteDispatch && (
          <div className="bg-rose-50 border-b border-rose-200 px-6 py-2.5 flex items-center justify-between shadow-xs sticky top-0 z-20">
            <div className="flex items-center gap-2 font-mono text-xs text-rose-900 font-extrabold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Terpilih <span className="bg-rose-200 text-rose-950 px-2 py-0.5 rounded font-black">{selectedDspIds.length}</span> Dokumen TUG 8</span>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs">
              <button
                type="button"
                onClick={() => setSelectedDspIds([])}
                className="px-3 py-1 bg-white border border-rose-200 text-slate-700 hover:bg-slate-50 text-[11px] font-bold rounded-lg cursor-pointer transition-colors"
              >
                Batal Pilih
              </button>
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={handleBulkDelete}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 disabled:opacity-50 text-white text-[11px] font-mono font-black uppercase rounded-lg shadow-xs cursor-pointer flex items-center gap-1.5 transition-all"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isBulkDeleting ? "Menghapus..." : `Hapus (${selectedDspIds.length}) Terpilih`}</span>
              </button>
            </div>
          </div>
        )}

        <div className="px-6 py-3.5 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2 text-slate-700">
            <Box className="w-4 h-4 text-blue-500" />
            <span className="text-xs font-bold uppercase font-mono tracking-widest text-slate-705">
              Antrean Pengiriman Dispatch (TUG 8)
            </span>
          </div>
          <span className="text-[10px] bg-slate-200 px-2 py-0.5 rounded font-mono font-bold text-slate-600">
            Total Enrols: {filtered.length}
          </span>
        </div>

        <div className="flex-1 overflow-auto pb-48">
          {highlightedDispatchId && (
            <div className="mx-6 my-3 p-3 bg-amber-50/95 border border-amber-300 rounded-xl flex items-center justify-between gap-3 text-xs text-amber-900 shadow-xs animate-in fade-in slide-in-from-top-2 duration-300">
              <div className="flex items-center gap-2 font-medium">
                <span className="flex h-2.5 w-2.5 relative">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
                </span>
                <span>
                  Fokus Dokumen Pengiriman: Menampilkan & menyorot dokumen TUG 8 yang dipilih dari <strong>Stock On Warehouse</strong>.
                </span>
              </div>
              <button 
                type="button"
                onClick={() => {
                  setHighlightedDispatchId(null);
                  setSearch("");
                }}
                className="px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg text-amber-800 font-bold text-[11px] cursor-pointer transition-colors shadow-2xs shrink-0"
              >
                Reset & Tampilkan Semua
              </button>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="p-16 text-center">
              <ClipboardList className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-xs text-slate-500 italic font-mono uppercase">
                Tidak ada data pengiriman dispatch yang cocok dengan kriteria.
              </p>
            </div>
          ) : (
            <table className="w-full text-xs text-left border-collapse min-w-[900px]">
              <thead className="bg-slate-50 text-[10px] font-mono font-extrabold text-slate-600 uppercase border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th className="p-3.5 w-10 text-center bg-slate-50">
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
                  <th className="p-3 w-10 text-center bg-slate-50">NO</th>
                  <th className="p-3">Detail</th>
                  <th className="p-3 whitespace-nowrap">No. TUG 8 (Spare Part Note)</th>
                  <th className="p-3 whitespace-nowrap">No. Dispatch/Carrier</th>
                  <th className="p-3">Fisik Suku Cadang</th>
                  <th className="p-3 whitespace-nowrap">Alokasi Driver / PIC</th>
                  <th className="p-3 text-center whitespace-nowrap">Metode Kurir</th>
                  <th className="p-3 text-center whitespace-nowrap">Status</th>
                  <th className="p-3 text-right no-print whitespace-nowrap">Dokumen TUG 8 / Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {paginatedDsp.map((item, idx) => {
                  const dispatchedItems = item.items.filter(i => {
                    const q = i.qty_dispatched !== undefined && i.qty_dispatched !== null ? Number(i.qty_dispatched) : (Number(i.qty_requested) || 0);
                    return q > 0;
                  });
                  const itemsCount = dispatchedItems.length > 0 ? dispatchedItems.length : item.items.length;
                  const partsSummary = (dispatchedItems.length > 0 ? dispatchedItems : item.items).map(i => {
                    const qty = i.qty_dispatched !== undefined && i.qty_dispatched !== null ? Number(i.qty_dispatched) : (Number(i.qty_requested) || 1);
                    const pNum = i.part_number && i.part_number !== "-" ? i.part_number : (i.spare_part_name || "Item");
                    return `${qty}x ${pNum}`;
                  }).join(", ");
                  const isSelected = selectedDspIds.includes(item.id);
                  const isHighlighted = item.id === highlightedDispatchId;

                  return (
                    <tr 
                      key={item.id} 
                      id={`dispatch-row-${item.id}`}
                      className={`transition-all duration-300 font-semibold ${
                        isHighlighted 
                          ? "bg-amber-100/75 ring-2 ring-amber-500 ring-inset shadow-md" 
                          : isSelected 
                            ? "bg-rose-50/60" 
                            : "hover:bg-blue-50/30"
                      }`}
                    >
                      <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 cursor-pointer accent-indigo-600"
                          checked={isSelected}
                          onChange={(e) => handleToggleSelectRow(item.id, e)}
                        />
                      </td>
                      {/* NO */}
                      <td className="p-3.5 text-center text-slate-500 font-mono font-bold">{(dspPage - 1) * dspPerPage + idx + 1}</td>
                      
                      {/* Shipping particulars */}
                      <td className="p-3.5">
                        <div className="font-extrabold text-slate-900 text-xs">
                          {item.vessel_name}
                        </div>
                        <div className="text-[10px] text-slate-450 mt-1 flex flex-col gap-0.5">
                          <span className="font-mono text-[9px] uppercase">Ref TUG 5: <span className="font-bold text-blue-800">{item.request_reference}</span></span>
                          {item.work_order_ref && <span className="font-mono text-[9px] uppercase">WO: <span className="font-bold text-rose-700">{item.work_order_ref}</span></span>}
                          {(() => {
                            const pInfo = getDispatchPhaseInfo(item);
                            if (pInfo.isMultiPhase) {
                              return (
                                <span className="bg-purple-100 text-purple-900 border border-purple-300 px-1.5 py-0.5 rounded text-[8.5px] font-black w-fit mt-0.5 flex items-center gap-1 shadow-2xs">
                                  📦 Shipment Multi-Tahap ({pInfo.phase} dari {pInfo.totalPhases})
                                </span>
                              );
                            }
                            return null;
                          })()}
                          <span className="font-sans italic">Dest: {item.delivery_destination || "Sesuai alamat TUG 5"}</span>
                        </div>
                      </td>

                      {/* TUG 8 Number */}
                      <td className="p-3 whitespace-nowrap">
                        <span className="font-mono text-xs font-black text-rose-800 bg-rose-50 border border-rose-200 rounded-md px-2.5 py-0.5 inline-block whitespace-nowrap">
                          {item.tug8_number || item.bon_pengeluaran_number || "AWAITING"}
                        </span>
                        {isHighlighted && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase font-mono bg-amber-500 text-white shadow-2xs mt-1 animate-pulse whitespace-nowrap">
                            <Sparkles className="w-2.5 h-2.5 shrink-0" /> Terpilih dari SOW
                          </span>
                        )}
                        <span className="text-[9.5px] text-slate-400 font-mono mt-1 block whitespace-nowrap">Tgl. Terbit: {item.dispatch_date ? new Date(item.dispatch_date).toLocaleDateString("id-ID") : "-"}</span>
                      </td>

                      {/* Dispatch No */}
                      <td className="p-3 font-mono text-xs whitespace-nowrap">
                        <span className="font-bold text-slate-700 block whitespace-nowrap">{item.dispatch_number || "DSP-PENDING"}</span>
                        <span className="text-[10px] text-slate-400 font-normal block whitespace-nowrap mt-0.5">SJL: {item.surat_jalan_number || "Awaiting"}</span>
                      </td>

                      {/* Spare parts count & summary */}
                      <td className="p-3 max-w-[210px]">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5 whitespace-nowrap">
                          <Box className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{itemsCount} Item Suku Cadang</span>
                        </div>
                        <p className="text-[10px] text-slate-500 mt-1 font-mono tracking-tight leading-snug truncate animate-none" title={partsSummary}>
                          {partsSummary}
                        </p>
                      </td>

                      {/* Driver PIC */}
                      <td className="p-3 font-sans whitespace-nowrap">
                        <div className="font-bold text-slate-800 flex items-center gap-1.5 whitespace-nowrap">
                          <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{item.driver_pic || <span className="text-slate-400 font-normal italic">Belum dialokasi</span>}</span>
                        </div>
                        <span className="font-mono text-[9.5px] text-slate-400 mt-0.5 block uppercase whitespace-nowrap">Asal: {item.warehouse_name || "Gudang Utama"}</span>
                      </td>

                      {/* Transporter */}
                      <td className="p-3 text-center font-mono whitespace-nowrap">
                        <span className="font-bold text-slate-800 text-[11px] block whitespace-nowrap">{item.courier_name || "Self Pick-Up"}</span>
                        <span className="text-[9.5px] text-slate-400 font-normal block whitespace-nowrap mt-0.5">{item.tracking_number || "Tanpa resi"}</span>
                      </td>

                      {/* Status */}
                      <td className="p-3 text-center whitespace-nowrap">
                        {(() => {
                          const pInfo = getDispatchPhaseInfo(item);
                          const isPartialDisp = item.is_partial || item.status === "DISPATCHED_PARTIAL";
                          const phaseLabel = pInfo.isMultiPhase ? ` (Tahap ${pInfo.phase})` : "";
                          
                          if (isPartialDisp) {
                            return (
                              <div className="flex flex-col items-center gap-1">
                                <span className="bg-amber-100 text-amber-900 border border-amber-300 px-3 py-1.5 rounded-lg text-[9.5px] font-black uppercase tracking-wider shadow-2xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap" title={item.incomplete_items_summary}>
                                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                  ⚠️ Dispatched Parsial{phaseLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPartialDetailModalItem(item);
                                  }}
                                  className="text-[9.5px] font-bold text-amber-800 hover:text-amber-950 bg-amber-50 hover:bg-amber-100 border border-amber-300/80 px-2 py-0.5 rounded-full cursor-pointer flex items-center gap-1 transition-colors shadow-2xs"
                                  title="Lihat riwayat berapa QTY yang dikirim di setiap tahap dan sisa suku cadang yang belum terkirim"
                                >
                                  <Eye className="w-3 h-3 text-amber-700" />
                                  <span>Lihat Sisa &amp; Riwayat</span>
                                </button>
                              </div>
                            );
                          }

                          if (item.status === DispatchStatus.DISPATCHED || item.status === DispatchStatus.COMPLETED || item.status === DispatchStatus.DELIVERED) {
                            return (
                              <div className="flex flex-col items-center gap-1">
                                <span className="bg-emerald-100 text-emerald-900 border border-emerald-300 px-3 py-1.5 rounded-lg text-[9.5px] font-black uppercase tracking-wider shadow-2xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                                  <CheckCircle className="w-3 h-3 text-emerald-600 shrink-0" />
                                  ✓ Dispatched Lengkap{phaseLabel}
                                </span>
                                {pInfo.isMultiPhase && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPartialDetailModalItem(item);
                                    }}
                                    className="text-[9px] font-bold text-purple-700 hover:text-purple-900 bg-purple-50 hover:bg-purple-100 border border-purple-200 px-1.5 py-0.5 rounded-full cursor-pointer flex items-center gap-1 transition-colors"
                                  >
                                    <History className="w-2.5 h-2.5" />
                                    <span>Riwayat {pInfo.phase} Tahap</span>
                                  </button>
                                )}
                              </div>
                            );
                          }

                          return (
                            <span className={`px-3 py-1.5 rounded-lg text-[9.5px] font-black uppercase tracking-wider shadow-2xs inline-flex items-center justify-center whitespace-nowrap border ${
                              item.status === DispatchStatus.DRAFT ? "bg-slate-100 text-slate-700 border-slate-200"
                              : item.status === DispatchStatus.PICKING ? "bg-amber-100 text-amber-800 border-amber-300 font-black"
                              : item.status === DispatchStatus.PACKED ? "bg-indigo-100 text-indigo-800 border-indigo-300"
                              : item.status === DispatchStatus.READY_TO_DISPATCH || item.status === "Ready To Dispatch" as any ? "bg-blue-100 text-blue-800 border-blue-300 animate-pulse"
                              : "bg-emerald-100 text-emerald-800 border-emerald-300"
                            }`}>
                              {item.status}
                            </span>
                          );
                        })()}
                      </td>

                      {/* Actions */}
                      <td className="p-3.5 text-right no-print relative">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Quick Followup Dispatch Button directly in row */}
                          {(item.is_partial || item.status === "DISPATCHED_PARTIAL") && (() => {
                            const pInfo = getDispatchPhaseInfo(item);
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenFollowupDispatch(item);
                                }}
                                className="px-2.5 py-1.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-bold text-[10.5px] rounded-xl shadow-xs hover:shadow transition-all flex items-center gap-1 cursor-pointer active:scale-95 shrink-0"
                                title="Kirim pengiriman susulan berikutnya untuk sisa barang yang belum terkirim"
                              >
                                <Truck className="w-3.5 h-3.5" />
                                <span>Kirim Susulan (Tahap {pInfo.phase + 1})</span>
                              </button>
                            );
                          })()}

                          <div className="relative inline-block text-left">
                            <button
                              type="button"
                              onClick={(e) => handleToggleActionMenu(item, e)}
                              className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-sans font-bold transition-all duration-200 cursor-pointer shadow-xs active:scale-95 border ${
                                activeActionId === item.id
                                  ? "bg-blue-600 border-blue-600 text-white shadow-md ring-2 ring-blue-500/20"
                                  : "bg-white border-slate-300 hover:border-slate-400 text-slate-800 hover:bg-slate-50 hover:shadow"
                              }`}
                            >
                              <SlidersHorizontal className={`w-3.5 h-3.5 ${activeActionId === item.id ? "text-white" : "text-blue-600"}`} />
                              <span>Actions</span>
                              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${activeActionId === item.id ? 'rotate-180 text-white' : 'text-slate-400'}`} />
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <div className="h-12" />
        </div>

        {/* Modern Pagination Bar for Dispatch TUG 8 */}
        <div className="bg-white border-t border-slate-200 px-6 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 font-sans text-xs shrink-0 shadow-sm z-20 no-print">
          {/* Left: Record Range Summary & Per Page Selector */}
          <div className="flex items-center gap-4 text-slate-600 font-medium">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-slate-500 uppercase font-bold">Baris per halaman:</span>
              <select
                value={dspPerPage}
                onChange={(e) => {
                  setDspPerPage(Number(e.target.value));
                  setDspPage(1);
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
              Menampilkan <span className="text-slate-900 font-black">{filtered.length > 0 ? (dspPage - 1) * dspPerPage + 1 : 0}</span> - <span className="text-slate-900 font-black">{Math.min(dspPage * dspPerPage, filtered.length)}</span> dari <span className="text-slate-900 font-black">{filtered.length}</span> data TUG 8
            </span>
          </div>

          {/* Right: Page Number Buttons */}
          <div className="flex items-center gap-1 font-mono">
            <button
              disabled={dspPage === 1}
              onClick={() => setDspPage(1)}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed"
              title="Halaman Pertama"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>

            <button
              disabled={dspPage === 1}
              onClick={() => setDspPage(p => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed flex items-center gap-1 px-2.5 text-xs font-bold"
              title="Halaman Sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden md:inline">Sebelumnya</span>
            </button>

            <div className="flex items-center gap-1 px-1">
              {Array.from({ length: dspTotalPages || 1 }, (_, i) => i + 1)
                .filter(p => p === 1 || p === dspTotalPages || Math.abs(p - dspPage) <= 1)
                .map((p, i, arr) => {
                  const prev = arr[i - 1];
                  const showEllipsis = prev && p - prev > 1;
                  return (
                    <React.Fragment key={p}>
                      {showEllipsis && <span className="px-1 text-slate-400 font-bold">...</span>}
                      <button
                        onClick={() => setDspPage(p)}
                        className={`w-8 h-8 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                          dspPage === p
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
              disabled={dspPage >= dspTotalPages || dspTotalPages <= 1}
              onClick={() => setDspPage(p => Math.min(dspTotalPages, p + 1))}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed flex items-center gap-1 px-2.5 text-xs font-bold"
              title="Halaman Selanjutnya"
            >
              <span className="hidden md:inline">Selanjutnya</span>
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              disabled={dspPage >= dspTotalPages || dspTotalPages <= 1}
              onClick={() => setDspPage(dspTotalPages)}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed"
              title="Halaman Terakhir"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* CORE CONTROLLER & PICKING COMPONENT MODAL */}
      {selectedDispatch && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-white text-slate-850 rounded-lg shadow-2xl w-full max-w-5xl overflow-hidden border border-slate-200 flex flex-col my-8">
            
            {/* Modal Title bar */}
            <div className="bg-slate-900 text-white px-5 py-4 flex justify-between items-center border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-600/30 text-blue-400 rounded-lg border border-blue-500/30">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-black text-xs uppercase tracking-widest flex items-center gap-2">
                    <span>Edit Data Pengiriman & Outbound Dispatch (TUG 8)</span>
                    <span className="text-[10px] bg-blue-500/20 text-blue-300 font-mono px-2 py-0.5 rounded border border-blue-400/30">
                      Ref: {selectedDispatch.dispatch_number || selectedDispatch.tug8_number || selectedDispatch.id}
                    </span>
                  </h3>
                  <p className="text-[10.5px] text-slate-400 font-mono mt-0.5">
                    Koreksi kesalahan pengiriman: kapal tujuan, kuantitas suku cadang, no dokumen, driver, dan tanggal transaksi.
                  </p>
                </div>
              </div>
              <button onClick={() => setSelectedDispatch(null)} className="text-slate-400 hover:text-white cursor-pointer p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Main Modal Body (Split Side-by-Side: Form and Pick Verification Layout) */}
            <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 overflow-y-auto max-h-[75vh]">
              
              {/* Left Side: Header parameters and routing states (5 Cols) */}
              <div className="lg:col-span-5 space-y-4">
                <h4 className="text-xs uppercase font-mono font-bold tracking-widest text-slate-800 pb-2 border-b border-slate-100 flex items-center gap-1">
                  <ClipboardList className="w-4 h-4 text-slate-400" /> 1. Parameter Formulir
                </h4>

                {errorMessage && (
                  <div className="bg-red-50 border border-red-200 text-red-800 text-[11px] p-3 rounded flex items-start gap-2 select-none font-sans">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">Gagal Menyimpan:</span> {errorMessage}
                    </div>
                  </div>
                )}

                {/* General Card Information Info Box */}
                <div className="bg-slate-50 border border-slate-200 p-4 rounded-md space-y-2.5 text-slate-700">
                  {/* Vessel selection / edit */}
                  <div className="border-b border-slate-200 pb-2">
                    <label className="font-mono text-[9.5px] font-bold text-slate-500 uppercase flex items-center justify-between mb-1">
                      <span className="flex items-center gap-1">
                        <Anchor className="w-3.5 h-3.5 text-blue-600" /> Kapal Tujuan (Vessel)
                      </span>
                      {role !== UserRole.VESSEL_CREW && (
                        <span className="text-[9px] text-blue-600 font-bold bg-blue-100/60 px-1.5 py-0.5 rounded">Dapat Diedit</span>
                      )}
                    </label>
                    {role !== UserRole.VESSEL_CREW ? (
                      <div className="flex gap-2 items-center">
                        <select
                          value={editVesselName}
                          onChange={(e) => setEditVesselName(e.target.value)}
                          className="flex-1 bg-white border border-slate-300 p-1.5 rounded text-xs font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                        >
                          {vesselOptions.map(v => (
                            <option key={v} value={v}>{v}</option>
                          ))}
                          {!vesselOptions.includes(editVesselName) && editVesselName && (
                            <option value={editVesselName}>{editVesselName}</option>
                          )}
                        </select>
                        <input
                          type="text"
                          placeholder="Nama kapal..."
                          value={editVesselName}
                          onChange={(e) => setEditVesselName(e.target.value)}
                          className="w-36 bg-white border border-slate-300 p-1.5 rounded text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                    ) : (
                      <div className="font-bold text-slate-900 text-xs">⚓ {selectedDispatch.vessel_name}</div>
                    )}
                  </div>

                  {/* No. TUG 8 & No. Surat Jalan */}
                  <div className="grid grid-cols-2 gap-2 border-b border-slate-200 pb-2">
                    <div>
                      <span className="font-mono text-[9px] font-bold text-slate-500 uppercase block mb-1">No. TUG 8</span>
                      {role !== UserRole.VESSEL_CREW ? (
                        <input
                          type="text"
                          value={editTug8Number}
                          onChange={(e) => setEditTug8Number(e.target.value)}
                          className="w-full bg-white border border-slate-300 p-1.5 rounded text-xs font-mono font-bold text-rose-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      ) : (
                        <span className="font-mono font-bold text-rose-800 text-xs">{selectedDispatch.tug8_number || "AWAITING"}</span>
                      )}
                    </div>
                    <div>
                      <span className="font-mono text-[9px] font-bold text-slate-500 uppercase block mb-1">No. Surat Jalan</span>
                      {role !== UserRole.VESSEL_CREW ? (
                        <input
                          type="text"
                          value={editSuratJalanNumber}
                          onChange={(e) => setEditSuratJalanNumber(e.target.value)}
                          placeholder="SJL-..."
                          className="w-full bg-white border border-slate-300 p-1.5 rounded text-xs font-mono font-bold text-emerald-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      ) : (
                        <span className="font-mono font-bold text-emerald-800 text-xs">{selectedDispatch.surat_jalan_number || "-"}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Material Request Ref:</span>
                    <span className="font-mono font-bold text-blue-700">{selectedDispatch.request_reference || "-"}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Coordinated By:</span>
                    <span className="font-semibold text-slate-800">{selectedDispatch.created_by || "Petugas Gudang"}</span>
                  </div>
                </div>

                {/* Partial Dispatch Status Warning Box */}
                {(selectedDispatch.is_partial || selectedDispatch.incomplete_items_summary) && (() => {
                  const pInfo = getDispatchPhaseInfo(selectedDispatch);
                  return (
                    <div className="bg-amber-50 border-2 border-amber-300 p-3.5 rounded-lg space-y-2 text-xs text-amber-900">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 font-bold text-amber-950">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>⚠️ DISPATCH PARSIAL - BARANG BELUM LENGKAP</span>
                        </div>
                        {pInfo.isMultiPhase && (
                          <span className="bg-amber-200 text-amber-950 font-mono text-[10px] font-black px-2 py-0.5 rounded">
                            Tahap ke-{pInfo.phase} (dari {pInfo.totalPhases})
                          </span>
                        )}
                      </div>
                      {selectedDispatch.incomplete_items_summary && (
                        <div className="bg-white/90 p-2.5 rounded border border-amber-200 text-[11px] font-mono text-amber-950 leading-relaxed">
                          <span className="font-bold block text-[9.5px] text-amber-700 uppercase">Catatan & Summary Barang Belum Lengkap:</span>
                          {selectedDispatch.incomplete_items_summary}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 4-Tahap Approval Stepper */}
                <div className="bg-slate-900 text-white rounded-xl p-4 border border-slate-800 space-y-3">
                  <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                    <span className="text-xs font-black font-display uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      Approval TUG 8 & TTD Digital (4 Tahap)
                    </span>
                  </div>

                  <div className="space-y-2 pt-1">
                    {/* TAHAP 1: ALDI HIDAYAT (PETUGAS GUDANG) */}
                    <div className={`p-2.5 rounded-lg border text-xs flex items-center justify-between ${selectedDispatch.aldi_signed ? 'bg-teal-950/40 border-teal-500/40 text-teal-100' : 'bg-slate-800/80 border-slate-700 text-slate-300'}`}>
                      <div>
                        <div className="font-bold">Tahap 1: Aldi Hidayat (Petugas Gudang)</div>
                        <div className="text-[9.5px] text-teal-300 font-mono">
                          {selectedDispatch.aldi_signed ? `✓ Signed: ${selectedDispatch.aldi_signed_at ? new Date(selectedDispatch.aldi_signed_at).toLocaleDateString("id-ID") : "Terverifikasi"}` : "⏳ Pending Approval"}
                        </div>
                      </div>
                      {!selectedDispatch.aldi_signed && isAldiRole && (
                        <button
                          type="button"
                          onClick={async () => {
                            const now = new Date().toISOString();
                            if (onUpdateDispatch) {
                              await onUpdateDispatch(selectedDispatch.id, {
                                aldi_signed: true,
                                aldi_signed_at: now,
                                aldi_signature_url: ALDI_SIGNATURE_URL
                              });
                            }
                          }}
                          className="px-2.5 py-1 bg-teal-600 hover:bg-teal-500 text-white font-bold text-[10px] uppercase rounded cursor-pointer"
                        >
                          TTD Petugas Gudang
                        </button>
                      )}
                    </div>

                    {/* TAHAP 2: ALFIN */}
                    <div className={`p-2.5 rounded-lg border text-xs flex items-center justify-between ${selectedDispatch.alfin_signed ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100' : 'bg-slate-800/80 border-slate-700 text-slate-300'}`}>
                      <div>
                        <div className="font-bold">L1: Maghfur Alfin (Kepala Gudang)</div>
                        <div className="text-[9.5px] text-slate-400 font-mono">
                          {selectedDispatch.alfin_signed ? `✓ Signed: ${selectedDispatch.alfin_signed_at ? new Date(selectedDispatch.alfin_signed_at).toLocaleDateString("id-ID") : "Terverifikasi"}` : "⏳ Pending Approval"}
                        </div>
                      </div>
                      {!selectedDispatch.alfin_signed && isAlfinRole && (
                        <button
                          type="button"
                          onClick={async () => {
                            const now = new Date().toISOString();
                            if (onUpdateDispatch) {
                              await onUpdateDispatch(selectedDispatch.id, {
                                alfin_signed: true,
                                alfin_signed_at: now,
                                alfin_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=MaghfurAlfin"
                              });
                            }
                          }}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] uppercase rounded cursor-pointer"
                        >
                          TTD Kepala Gudang
                        </button>
                      )}
                    </div>

                    {/* LEVEL 2: EMIR */}
                    <div className={`p-2.5 rounded-lg border text-xs flex items-center justify-between ${selectedDispatch.emir_signed ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100' : 'bg-slate-800/80 border-slate-700 text-slate-300'}`}>
                      <div>
                        <div className="font-bold">L2: Mohamat Emir (Manager)</div>
                        <div className="text-[9.5px] text-slate-400 font-mono">
                          {selectedDispatch.emir_signed ? `✓ Signed: ${selectedDispatch.emir_signed_at ? new Date(selectedDispatch.emir_signed_at).toLocaleDateString("id-ID") : "Terverifikasi"}` : "⏳ Pending Approval"}
                        </div>
                      </div>
                      {!selectedDispatch.emir_signed && isEmirRole && (
                        <button
                          type="button"
                          onClick={async () => {
                            const now = new Date().toISOString();
                            if (onUpdateDispatch) {
                              await onUpdateDispatch(selectedDispatch.id, {
                                emir_signed: true,
                                emir_signed_at: now,
                                emir_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=EmirFerdian"
                              });
                            }
                          }}
                          className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white font-bold text-[10px] uppercase rounded cursor-pointer"
                        >
                          TTD Emir
                        </button>
                      )}
                    </div>

                    {/* LEVEL 3: SUMBONO */}
                    <div className={`p-2.5 rounded-lg border text-xs flex items-center justify-between ${selectedDispatch.sumbono_signed ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100' : 'bg-slate-800/80 border-slate-700 text-slate-300'}`}>
                      <div>
                        <div className="font-bold">L3: Sumbono (VP Rendalhar)</div>
                        <div className="text-[9.5px] text-slate-400 font-mono">
                          {selectedDispatch.sumbono_signed ? `✓ Signed: ${selectedDispatch.sumbono_signed_at ? new Date(selectedDispatch.sumbono_signed_at).toLocaleDateString("id-ID") : "Disahkan"}` : "⏳ Pending Approval"}
                        </div>
                      </div>
                      {!selectedDispatch.sumbono_signed && isSumbonoRole && (
                        <button
                          type="button"
                          onClick={async () => {
                            const now = new Date().toISOString();
                            if (onUpdateDispatch) {
                              await onUpdateDispatch(selectedDispatch.id, {
                                sumbono_signed: true,
                                sumbono_signed_at: now,
                                sumbono_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=Sumbono",
                                status: DispatchStatus.DELIVERED
                              });
                            }
                          }}
                          className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[10px] uppercase rounded cursor-pointer"
                        >
                          TTD Sumbono
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {role === UserRole.VESSEL_CREW ? (
                  // Read-Only view for crew
                  <div className="space-y-3 font-medium text-slate-805">
                    <div className="bg-slate-50 p-3 rounded space-y-2">
                      <p className="font-bold font-mono text-[9px] uppercase text-slate-400">Status & Driver Logs</p>
                      <div><strong>Current Status:</strong> {selectedDispatch.status}</div>
                      <div><strong>Transporter:</strong> {selectedDispatch.courier_name || "Internal Dispatch"}</div>
                      <div><strong>Driver / PIC Allocated:</strong> {selectedDispatch.driver_pic || "N/A"}</div>
                      <div><strong>Cargo Tracker No:</strong> {selectedDispatch.tracking_number || "None"}</div>
                      <div><strong>Depot Dispatching Warehouse:</strong> {selectedDispatch.warehouse_name || "Gudang Utama"}</div>
                      <div><strong>Notes/Remarks:</strong> {selectedDispatch.notes || "-"}</div>
                    </div>
                  </div>
                ) : (
                  // Full inputs for coordinators
                  <div className="space-y-3">
                    
                    {/* Status Select */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-500 font-mono block mb-1">
                        Outbound State Transitions
                      </label>
                      <select
                        value={dispatchStatusFlg}
                        disabled={isLoading}
                        onChange={(e) => setDispatchStatusFlg(e.target.value as DispatchStatus)}
                        className="w-full bg-slate-50 border border-slate-250 p-2.5 rounded text-xs font-bold font-mono tracking-tight text-slate-800 cursor-pointer"
                      >
                        <option value={DispatchStatus.DRAFT}>Draft (Surat Perintah Keluar Baru)</option>
                        <option value={DispatchStatus.PICKING}>Picking (Pengambilan Suku Cadang dari Rak)</option>
                        <option value={DispatchStatus.PACKED}>Packed (Pengemasan & Seal Logistik Cargo)</option>
                        <option value={DispatchStatus.READY_TO_DISPATCH}>Ready To Dispatch (Kesiapan Muat Transporter)</option>
                        <option value={DispatchStatus.DISPATCHED}>Dispatched (Kargo Berangkat - Potong Stok Gudang)</option>
                        <option value={DispatchStatus.DELIVERED}>Delivered (Telah Diterima Onboard & TTD)</option>
                        <option value={DispatchStatus.COMPLETED}>Completed (Tutup Kasus Pengeluaran)</option>
                      </select>
                      {dispatchStatusFlg === DispatchStatus.DISPATCHED && (
                        <p className="text-[9.5px] text-amber-600 font-mono font-bold mt-1 leading-relaxed border-l-2 border-amber-500 pl-2 italic">
                          ⚠️ Status DISPATCHED secara resmi memotong Stok Fisik suku cadang pada WMS dan mencatat histori Kartu Stok (Ledger / Mutasi). Sisa kuota akan dicadangkan.
                        </p>
                      )}
                    </div>

                    {/* Tanggal Transaksi / Pengiriman TUG 8 */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-500 font-mono block mb-1 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-blue-600" />
                        Tanggal Transaksi Pengiriman (TUG 8)
                      </label>
                      <input
                        type="date"
                        value={editDispatchDate}
                        disabled={isLoading}
                        onChange={(e) => setEditDispatchDate(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-250 p-2 text-xs rounded font-mono font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                      />
                      <span className="text-[9px] text-slate-400 font-mono mt-0.5 block">
                        Menyesuaikan tanggal pada Laporan Keluar Masuk &amp; Mutasi Stok
                      </span>
                    </div>

                    {/* Warehouse Name input */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-500 font-mono block mb-1">
                        Asal Depot / Gudang WMS
                      </label>
                      <select
                        value={warehouseName}
                        disabled={isLoading}
                        onChange={(e) => setWarehouseName(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-250 p-2 text-xs rounded font-semibold text-slate-800"
                      >
                        <option value="Gudang Merak">Gudang Merak</option>
                        <option value="Tanjung Priok Supply Depot">Tanjung Priok Supply Depot</option>
                        <option value="Surabaya Surabaya Transit Hub">Surabaya Transit Hub</option>
                        <option value="Batam Free Trade Storehouse">Batam Free Trade Storehouse</option>
                      </select>
                    </div>

                    {/* Delivery Destination */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-500 font-mono block mb-1">
                        Alamat / Dermaga Tujuan (Delivery Destination)
                      </label>
                      <input
                        type="text"
                        value={deliveryDestination}
                        disabled={isLoading}
                        onChange={(e) => setDeliveryDestination(e.target.value)}
                        placeholder="e.g. Dermaga 115 Terminal Tanjung Priok"
                        className="w-full bg-slate-50 border border-slate-250 p-2 text-xs rounded font-semibold text-slate-800"
                      />
                    </div>

                    {/* Courier Name */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-500 font-mono block mb-1">
                        Kurir Logistik / Transporter
                      </label>
                      <input
                        type="text"
                        value={courierName}
                        disabled={isLoading}
                        onChange={(e) => setCourierName(e.target.value)}
                        placeholder="e.g. PT Pelayaran Bahtera Adhiguna Launch, DHL, JNE"
                        className="w-full bg-slate-50 border border-slate-250 p-2 text-xs rounded font-semibold text-slate-800"
                      />
                    </div>

                    {/* Tracking Number */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-500 font-mono block mb-1">
                        Nomor Seri Resi Transit (Tracking No.)
                      </label>
                      <input
                        type="text"
                        value={trackingNumber}
                        disabled={isLoading}
                        onChange={(e) => setTrackingNumber(e.target.value)}
                        placeholder="e.g. BPB-TRACE-59114"
                        className="w-full bg-slate-50 border border-slate-250 p-2 text-xs rounded font-mono font-bold text-slate-800"
                      />
                    </div>

                    {/* Driver PIC */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-500 font-mono block mb-1">
                        Driver / Kurir PIC (Penerima Tugas)
                      </label>
                      <input
                        type="text"
                        value={driverPic}
                        disabled={isLoading}
                        onChange={(e) => setDriverPic(e.target.value)}
                        placeholder="e.g. Bambang Triyono (Driver Mobil Box)"
                        className="w-full bg-slate-50 border border-slate-250 p-2 text-xs rounded font-semibold text-slate-800"
                      />
                    </div>

                    {/* Notes / Special remarks */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-500 font-mono block mb-1">
                        Catatan Operasional / Surat Pengantar
                      </label>
                      <textarea
                        value={notes}
                        disabled={isLoading}
                        onChange={(e) => setNotes(e.target.value)}
                        rows={3}
                        placeholder="Keterangan tambatan kapal atau instruksi penyimpanan spesifik suku cadang..."
                        className="w-full bg-slate-50 border border-slate-250 p-2 text-xs rounded font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                  </div>
                )}
              </div>

              {/* Right Side: Interactive WMS Picking Sheet with real coordinates & stock checking (7 Cols) */}
              <div className="lg:col-span-7 space-y-4">
                <div className="flex justify-between items-center pb-2 border-b border-slate-100 shrink-0">
                  <div>
                    <h4 className="text-xs uppercase font-mono font-bold tracking-widest text-slate-800 flex items-center gap-1.5">
                      <CheckSquare className="w-4 h-4 text-orange-500" /> 2. Rincian Suku Cadang yang Dikirim (Editable)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Koreksi kuantitas kirim (QTY), harga satuan, atau hapus &amp; tambah item suku cadang bila ada salah pengiriman.
                    </p>
                  </div>
                  {role !== UserRole.VESSEL_CREW && (
                    <button
                      type="button"
                      onClick={() => setShowAddItemForm(!showAddItemForm)}
                      className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-mono text-[10.5px] font-bold uppercase rounded-md flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{showAddItemForm ? "Tutup Form" : "+ Tambah Item"}</span>
                    </button>
                  )}
                </div>

                {/* FORM TAMBAH ITEM BARU JIKA ADA YANG KURANG / SALAH */}
                {showAddItemForm && (
                  <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-3.5 space-y-3">
                    <div className="flex items-center justify-between border-b border-blue-200/60 pb-1.5">
                      <span className="font-mono text-xs font-bold text-blue-900 uppercase flex items-center gap-1">
                        <Plus className="w-3.5 h-3.5 text-blue-600" /> Tambah Suku Cadang ke Pengiriman TUG 8
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddItemForm(false)}
                        className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] font-mono uppercase font-bold text-slate-600 block mb-1">
                          Pilih dari Stok Gudang:
                        </label>
                        <select
                          value={selectedAddPartId}
                          onChange={(e) => {
                            const pId = e.target.value;
                            setSelectedAddPartId(pId);
                            const found = parts.find(p => p.id === pId);
                            if (found) {
                              setCustomPartName(found.part_name);
                              setCustomPartNumber(found.part_number);
                              setCustomPartUnit(found.unit || "PCS");
                              setCustomPartPrice(found.unit_price || 0);
                            }
                          }}
                          className="w-full bg-white border border-slate-300 p-1.5 rounded text-xs font-semibold text-slate-800"
                        >
                          <option value="">-- Pilih Suku Cadang (Opsional) --</option>
                          {parts.map(p => (
                            <option key={p.id} value={p.id}>
                              {p.part_name} ({p.part_number}) - Stok: {p.current_stock} {p.unit}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] font-mono uppercase font-bold text-slate-600 block mb-1">
                          Nama Suku Cadang:
                        </label>
                        <input
                          type="text"
                          value={customPartName}
                          onChange={(e) => setCustomPartName(e.target.value)}
                          placeholder="e.g. CYLINDER LINER"
                          className="w-full bg-white border border-slate-300 p-1.5 rounded text-xs font-bold text-slate-800"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                      <div>
                        <label className="text-[10px] font-mono uppercase font-bold text-slate-600 block mb-1">
                          Part Number:
                        </label>
                        <input
                          type="text"
                          value={customPartNumber}
                          onChange={(e) => setCustomPartNumber(e.target.value)}
                          placeholder="e.g. 101.002.04"
                          className="w-full bg-white border border-slate-300 p-1.5 rounded text-xs font-mono font-bold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-mono uppercase font-bold text-slate-600 block mb-1">
                          QTY Dikirim:
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={customPartQty}
                          onChange={(e) => setCustomPartQty(Math.max(1, parseInt(e.target.value) || 1))}
                          className="w-full bg-white border border-slate-300 p-1.5 rounded text-xs font-mono font-bold text-rose-700 text-center"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-mono uppercase font-bold text-slate-600 block mb-1">
                          Satuan:
                        </label>
                        <input
                          type="text"
                          value={customPartUnit}
                          onChange={(e) => setCustomPartUnit(e.target.value)}
                          placeholder="PCS / SET"
                          className="w-full bg-white border border-slate-300 p-1.5 rounded text-xs font-mono font-bold text-slate-800 uppercase"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-mono uppercase font-bold text-slate-600 block mb-1">
                          Harga Satuan (IDR):
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={customPartPrice}
                          onChange={(e) => setCustomPartPrice(Math.max(0, parseInt(e.target.value) || 0))}
                          className="w-full bg-white border border-slate-300 p-1.5 rounded text-xs font-mono font-bold text-slate-800 text-right"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleAddEditItem}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-mono text-xs font-bold rounded cursor-pointer transition-colors shadow-xs"
                      >
                        ✓ Masukkan ke Pengiriman
                      </button>
                    </div>
                  </div>
                )}

                {/* Grid Item Cards of Suku Cadang (EDITABLE) */}
                <div className="space-y-3">
                  {editItems.map((itm, idx) => {
                    const actualPart = parts.find(p => matchSparePartItem(p, itm));
                    const coords = actualPart ? getShelfCoordinates(actualPart) : {
                      zone: "Zone A (General)",
                      rack: "01",
                      level: "01",
                      bin: "02",
                      locationCode: "A-R01-L01-B02"
                    };

                    const currentStock = actualPart ? actualPart.current_stock : 0;
                    const stockIsLow = currentStock < (Number(itm.qty_dispatched) || 0);

                    return (
                      <div 
                        key={itm.spare_part_id || idx} 
                        className={`border rounded-lg p-3.5 font-sans relative transition-all shadow-2xs hover:shadow-xs bg-white ${
                          stockIsLow ? "border-amber-300 bg-amber-50/20" : "border-slate-200"
                        }`}
                      >
                        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                          
                          {/* Part Details (Editable name/part number if coordinator) */}
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[9px] uppercase tracking-wider bg-slate-100 text-slate-600 font-bold px-1.5 py-0.5 rounded">
                                ITEM #{idx + 1}
                              </span>
                              <span className="text-[10px] font-mono text-blue-700 font-bold bg-blue-50 px-2 py-0.5 rounded">
                                {coords.locationCode} ({coords.zone})
                              </span>
                            </div>

                            {role !== UserRole.VESSEL_CREW ? (
                              <input
                                type="text"
                                value={itm.spare_part_name}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditItems(prev => prev.map((it, i) => i === idx ? { ...it, spare_part_name: val } : it));
                                }}
                                className="w-full font-extrabold text-slate-900 text-sm mt-1 bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 focus:border-blue-500 rounded px-2 py-1 outline-none"
                              />
                            ) : (
                              <h5 className="font-extrabold text-slate-900 text-sm mt-1">{itm.spare_part_name}</h5>
                            )}

                            <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-slate-600 font-mono">
                              <div className="flex items-center gap-1">
                                <span className="text-slate-400 text-[10px] uppercase font-bold">Part No:</span>
                                {role !== UserRole.VESSEL_CREW ? (
                                  <input
                                    type="text"
                                    value={itm.part_number}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setEditItems(prev => prev.map((it, i) => i === idx ? { ...it, part_number: val } : it));
                                    }}
                                    className="bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 focus:border-blue-500 rounded px-1.5 py-0.5 text-xs font-mono font-bold text-slate-700 w-32 outline-none"
                                  />
                                ) : (
                                  <span className="font-bold">{itm.part_number}</span>
                                )}
                              </div>

                              <div className="flex items-center gap-1">
                                <span className="text-slate-400 text-[10px] uppercase font-bold">Satuan:</span>
                                {role !== UserRole.VESSEL_CREW ? (
                                  <input
                                    type="text"
                                    value={itm.unit || "PCS"}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setEditItems(prev => prev.map((it, i) => i === idx ? { ...it, unit: val } : it));
                                    }}
                                    className="bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 focus:border-blue-500 rounded px-1.5 py-0.5 text-xs font-mono font-bold text-slate-700 w-16 uppercase outline-none"
                                  />
                                ) : (
                                  <span className="font-bold">{itm.unit || "PCS"}</span>
                                )}
                              </div>
                            </div>
                            
                            {/* Material Layout Coordinate */}
                            <div className="mt-2.5 bg-blue-50/50 border border-blue-100 rounded-md p-2 flex items-center gap-3 text-xs font-mono select-none">
                              <div>
                                <span className="text-[8px] text-slate-400 block uppercase font-bold">Rak Gudang</span>
                                <span className="font-bold text-blue-800 text-[10.5px] flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-blue-500 shrink-0" />
                                  {coords.locationCode}
                                </span>
                              </div>
                              <div className="border-l border-blue-200 pl-2.5 text-[9.5px] text-slate-500">
                                <div>Zona: {coords.zone}</div>
                                <div>R:{coords.rack} · L:{coords.level} · B:{coords.bin}</div>
                              </div>
                            </div>
                          </div>

                          {/* Inventory Volumes & Editable Controls */}
                          <div className="text-right flex md:flex-col justify-between items-center md:items-end gap-2.5 self-stretch shrink-0 md:border-l border-slate-150 md:pl-4 min-w-[140px]">
                            
                            {/* Stock Available */}
                            <div className="font-mono text-xs">
                              <span className="text-[8px] text-slate-400 block uppercase font-bold tracking-wider leading-none">Stok Fisik</span>
                              <span className={`text-sm font-black ${stockIsLow ? "text-amber-700" : "text-slate-800"}`}>{currentStock}</span>
                              <span className="text-[9px] text-slate-400 font-medium ml-1">tersedia</span>
                            </div>

                            {/* Picking quantity (EDITABLE) */}
                            <div className="font-mono text-xs bg-rose-50/80 p-2 border border-rose-200 rounded-lg text-center w-full">
                              <span className="text-[8px] text-rose-800 block uppercase font-bold leading-none mb-1">
                                QTY Dikirim (TUG 8)
                              </span>
                              {role !== UserRole.VESSEL_CREW ? (
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditItems(prev => prev.map((it, i) => i === idx ? { ...it, qty_dispatched: Math.max(0, (Number(it.qty_dispatched) || 0) - 1) } : it));
                                    }}
                                    className="w-5 h-5 rounded bg-white hover:bg-rose-100 text-rose-800 font-bold border border-rose-300 flex items-center justify-center cursor-pointer text-xs"
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    min="0"
                                    value={itm.qty_dispatched !== undefined ? itm.qty_dispatched : 0}
                                    onChange={(e) => {
                                      const val = Math.max(0, parseInt(e.target.value) || 0);
                                      setEditItems(prev => prev.map((it, i) => i === idx ? { ...it, qty_dispatched: val } : it));
                                    }}
                                    className="w-12 text-center font-black text-sm text-rose-700 bg-white border border-rose-300 rounded py-0.5 focus:outline-none focus:ring-1 focus:ring-rose-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditItems(prev => prev.map((it, i) => i === idx ? { ...it, qty_dispatched: (Number(it.qty_dispatched) || 0) + 1 } : it));
                                    }}
                                    className="w-5 h-5 rounded bg-white hover:bg-rose-100 text-rose-800 font-bold border border-rose-300 flex items-center justify-center cursor-pointer text-xs"
                                  >
                                    +
                                  </button>
                                </div>
                              ) : (
                                <span className="text-sm font-black text-rose-700">{itm.qty_dispatched}</span>
                              )}
                              <span className="font-sans text-[8px] text-slate-500 block uppercase font-normal mt-1">
                                Permintaan: {itm.qty_requested || itm.qty_dispatched}
                              </span>
                            </div>

                            {/* Unit Price Editable Input */}
                            <div className="font-mono text-xs bg-slate-50 p-1.5 border border-slate-200 rounded text-center w-full">
                              <span className="text-[8px] text-slate-400 block uppercase font-bold leading-none mb-1">Harga Stn (IDR)</span>
                              <div className="relative">
                                <span className="absolute left-1.5 top-0.5 text-[9px] text-slate-400 font-bold">Rp</span>
                                <input
                                  type="number"
                                  min="0"
                                  disabled={role === UserRole.VESSEL_CREW}
                                  value={itm.unit_price !== undefined ? itm.unit_price : 0}
                                  onChange={(e) => {
                                    const val = Math.max(0, parseInt(e.target.value) || 0);
                                    setEditItems(prev => prev.map((it, i) => i === idx ? { ...it, unit_price: val } : it));
                                  }}
                                  className="w-full bg-white border border-slate-250 rounded px-1 pl-5 py-0.5 text-xs font-bold text-slate-800 text-right focus:outline-none focus:border-blue-500 disabled:bg-slate-100"
                                />
                              </div>
                            </div>

                            {/* Delete Item Button if Coordinator */}
                            {role !== UserRole.VESSEL_CREW && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (editItems.length <= 1) {
                                    alert("Pengiriman minimal harus memiliki 1 suku cadang.");
                                    return;
                                  }
                                  if (window.confirm(`Hapus item '${itm.spare_part_name}' dari pengiriman TUG 8 ini?`)) {
                                    setEditItems(prev => prev.filter((_, i) => i !== idx));
                                  }
                                }}
                                className="text-[10px] text-rose-600 hover:text-rose-800 hover:bg-rose-50 px-2 py-0.5 rounded flex items-center gap-1 font-mono cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3 h-3" /> Hapus Item
                              </button>
                            )}

                          </div>
                        </div>

                      </div>
                    );
                  })}
                </div>

                {/* Timeline History of transition */}
                <div className="mt-6 pt-4 border-t border-slate-200">
                  <h5 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5 mb-3">
                    <History className="w-4 h-4 text-violet-500" /> Catatan Histori Logistik Kargo (Live Tracker)
                  </h5>

                  <div className="relative border-l border-slate-200 ml-3 pl-5 space-y-4 font-sans text-[11px] leading-relaxed select-none">
                    
                    {/* Step Delivered */}
                    {selectedDispatch.status === DispatchStatus.DELIVERED && (
                      <div className="relative">
                        <span className="absolute -left-[25px] top-0.5 bg-green-500 text-white rounded-full p-0.5 flex items-center justify-center">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </span>
                        <div>
                          <strong className="text-slate-900 block font-bold text-xs uppercase">Cargo Delivered</strong>
                          <p className="text-slate-505">Spares successfully loaded and confirmed signed off onboard target vessel by ship officers.</p>
                          <span className="text-[9.5px] text-slate-400 font-mono bg-slate-50 px-1 py-0.5 rounded">Action: Completed Signoff</span>
                        </div>
                      </div>
                    )}

                    {/* Step Dispatched */}
                    {["Dispatched", "Delivered", "Completed"].includes(selectedDispatch.status) && (
                      <div className="relative">
                        <span className="absolute -left-[25px] top-0.5 bg-orange-500 text-white rounded-full p-0.5 flex items-center justify-center">
                          <Truck className="w-3.5 h-3.5" />
                        </span>
                        <div>
                          <strong className="text-slate-900 block font-bold text-xs uppercase">Released (Dispatched)</strong>
                          <p className="text-slate-505">Transporter loaded with the sealed consignments and officially cleared depot gate. Warehouse physical stock deducted.</p>
                          <span className="text-[9.5px] text-slate-400 font-mono bg-slate-50 px-1 py-0.5 rounded">Carrier: {selectedDispatch.courier_name} (Resi: {selectedDispatch.tracking_number || "Tanpa Resi"})</span>
                        </div>
                      </div>
                    )}

                    {/* Step Picking / Packed */}
                    {["Picking", "Packed", "Ready To Dispatch", "Dispatched", "Delivered", "Completed"].includes(selectedDispatch.status) && (
                      <div className="relative">
                        <span className="absolute -left-[25px] top-0.5 bg-blue-500 text-white rounded-full p-0.5 flex items-center justify-center">
                          <Box className="w-3.5 h-3.5" />
                        </span>
                        <div>
                          <strong className="text-slate-900 block font-bold text-xs uppercase">Prepared (Picked & Packed)</strong>
                          <p className="text-slate-505">Items localized on designated WMS coordinates and carefully packaged in sealed shipping crates.</p>
                          <span className="text-[9.5px] text-slate-400 font-mono bg-slate-50 px-1 py-0.5">Assigned Warehouse: {selectedDispatch.warehouse_name || "Headquarters"}</span>
                        </div>
                      </div>
                    )}

                    {/* Step Created Draft */}
                    <div className="relative">
                      <span className="absolute -left-[25px] top-0.5 bg-slate-700 text-white rounded-full p-0.5 flex items-center justify-center">
                        <Clock className="w-3.5 h-3.5" />
                      </span>
                      <div>
                        <strong className="text-slate-900 block font-bold text-xs uppercase">Outbound Transaction Initiated (Draft)</strong>
                        <p className="text-slate-505">Automatically generated in Draft upon Material Request (TUG 5) approval. Connected to requirements seamlessly.</p>
                        <span className="text-[9.5px] text-slate-400 font-mono bg-slate-50 px-1 py-0.5">Initiator: {selectedDispatch.created_by}</span>
                      </div>
                    </div>

                  </div>
                </div>

                {/* PANEL LOG MULTI-PENGIRIMAN SPK (TUG 8 LEDGER) */}
                {(() => {
                  const multiHist = getMultiShipmentHistoryForSPK(selectedDispatch.work_order_ref || selectedDispatch.spk_number, selectedDispatch.request_reference);
                  if (multiHist.count === 0) return null;

                  const percentComplete = multiHist.totalRequested > 0 ? Math.min(100, Math.round((multiHist.totalDispatched / multiHist.totalRequested) * 100)) : 100;

                  return (
                    <div className="mt-6 bg-slate-900 text-white rounded-xl p-4 border border-slate-800 space-y-3.5 shadow-md">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-slate-800 pb-2.5 gap-2">
                        <div className="flex items-center gap-2">
                          <Truck className="w-4 h-4 text-orange-400 shrink-0" />
                          <h4 className="text-xs font-black font-display uppercase tracking-wider text-slate-100">
                            RIWAYAT LOG MULTI-PENGIRIMAN SPK (TUG 8 MULTI-DISPATCH LEDGER)
                          </h4>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="bg-blue-500/20 text-blue-300 border border-blue-500/40 px-2.5 py-0.5 rounded-full text-[10px] font-bold">
                            Total {multiHist.count}x Pengiriman
                          </span>
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${multiHist.isAllComplete ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-amber-500/20 text-amber-300 border-amber-500/40'}`}>
                            {multiHist.isAllComplete ? '✓ SPK 100% TERKIRIM LENGKAP' : '⚠️ SPK MASIH PARSIAL'}
                          </span>
                        </div>
                      </div>

                      {/* Progress Bar Multi-Pengiriman */}
                      <div className="space-y-1 bg-slate-800/80 p-3 rounded-lg border border-slate-700/80 font-mono text-[11px]">
                        <div className="flex justify-between items-center text-[10px] text-slate-300">
                          <span>Progres Pengiriman Kumulatif SPK:</span>
                          <span className="font-bold text-amber-300">{multiHist.totalDispatched} dari {multiHist.totalRequested} Item ({percentComplete}%)</span>
                        </div>
                        <div className="w-full bg-slate-700 rounded-full h-2 overflow-hidden">
                          <div className={`h-full transition-all duration-500 ${percentComplete === 100 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${percentComplete}%` }}></div>
                        </div>
                      </div>

                      {/* List Dispatches in Timeline */}
                      <div className="space-y-2">
                        <h5 className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5 text-blue-400" />
                          DAFTAR PHASES & LOG SURAT JALAN / TUG 8 UNTUK SPK #{selectedDispatch.work_order_ref || selectedDispatch.request_reference}:
                        </h5>

                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {multiHist.dispatches.map((dsp, idx) => {
                            const phaseNum = getDispatchPhaseInfo(dsp).phase || (idx + 1);
                            const isThisCurrent = dsp.id === selectedDispatch.id;

                            return (
                              <div 
                                key={dsp.id} 
                                className={`p-3 rounded-lg border text-[11px] font-sans transition-all ${
                                  isThisCurrent 
                                    ? "bg-slate-800 border-blue-500 ring-1 ring-blue-500/40" 
                                    : "bg-slate-800/50 border-slate-700"
                                }`}
                              >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 border-b border-slate-700 pb-1.5 mb-1.5">
                                  <div className="flex items-center gap-2">
                                    <span className="bg-blue-600 text-white font-mono font-extrabold px-2 py-0.5 rounded text-[10px]">
                                      TAHAP {phaseNum}
                                    </span>
                                    <span className="font-mono font-bold text-rose-400 text-[11px]">
                                      {dsp.tug8_number || dsp.dispatch_number || "TUG 8"}
                                    </span>
                                    {isThisCurrent && (
                                      <span className="bg-emerald-500/20 text-emerald-400 text-[9px] px-1.5 py-0.2 rounded font-bold border border-emerald-500/30">
                                        Dokumen Ini
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
                                    <span>📅 {dsp.dispatch_date ? new Date(dsp.dispatch_date).toLocaleDateString("id-ID") : "-"}</span>
                                    <span>&bull; Driver: <strong className="text-slate-200">{dsp.driver_pic || dsp.courier_name || "Internal"}</strong></span>
                                  </div>
                                </div>

                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10.5px]">
                                  <div className="text-slate-300">
                                    <span className="text-slate-400">Barang Dikirim: </span>
                                    <strong className="text-white">
                                      {dsp.items
                                        .filter(i => (i.qty_dispatched !== undefined ? Number(i.qty_dispatched) : (Number(i.qty_requested) || 0)) > 0)
                                        .map(i => `${i.qty_dispatched !== undefined ? i.qty_dispatched : i.qty_requested} ${i.unit || 'PCS'} ${i.spare_part_name}`)
                                        .join(", ") || "Tidak ada barang dikirim"}
                                    </strong>
                                  </div>
                                  <div>
                                    {dsp.is_partial || dsp.status === "DISPATCHED_PARTIAL" ? (
                                      <span className="bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded text-[9.5px] font-bold">
                                        ⚠️ Pengiriman Parsial
                                      </span>
                                    ) : (
                                      <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded text-[9.5px] font-bold">
                                        ✓ Pengiriman Lengkap
                                      </span>
                                    )}
                                  </div>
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

            {/* Modal Bottom toolbar (Action buttons) */}
            <div className="bg-slate-900 border-t border-slate-800 px-6 py-4 flex flex-col sm:flex-row justify-between items-center gap-4 shrink-0 no-print font-mono">
              
              {/* Left side printer bypass */}
              <div className="flex gap-2.5 items-center w-full sm:w-auto">
                <button
                  onClick={() => {
                    onPreviewDocument("bon", selectedDispatch);
                    setSelectedDispatch(null);
                  }}
                  className="w-full sm:w-auto px-4 py-2 bg-rose-700 hover:bg-rose-600 font-mono font-bold text-[10.5px] uppercase rounded-md text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Printer className="w-4 h-4 text-rose-300" /> Preview & Cetak TUG 8
                </button>
                <button
                  onClick={() => {
                    onPreviewDocument("surat_jalan", selectedDispatch);
                    setSelectedDispatch(null);
                  }}
                  className="w-full sm:w-auto px-4 py-2 bg-slate-800 hover:bg-slate-700 font-mono font-bold text-[10.5px] uppercase rounded-md text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Printer className="w-4 h-4 text-emerald-400" /> Preview Surat Jalan
                </button>
              </div>

              {/* Right side Commit buttons */}
              <div className="flex justify-end gap-3 w-full sm:w-auto shrink-0">
                {role !== UserRole.VESSEL_CREW && role !== UserRole.VIEWER && onDeleteDispatch && (
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={async () => {
                      const docName = selectedDispatch.tug8_number || selectedDispatch.bon_pengeluaran_number || selectedDispatch.id;
                      if (window.confirm(`Apakah Anda yakin ingin menghapus data dokumen TUG 8 [${docName}]?`)) {
                        try {
                          await onDeleteDispatch(selectedDispatch.id);
                          setSelectedDispatch(null);
                          alert(`Data TUG 8 [${docName}] berhasil dihapus.`);
                        } catch (err: any) {
                          alert(`Gagal menghapus data: ${err?.message || err}`);
                        }
                      }
                    }}
                    className="w-full sm:w-auto px-4 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold uppercase rounded-md text-xs cursor-pointer transition-colors text-center flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" /> Hapus Data TUG 8
                  </button>
                )}
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => setSelectedDispatch(null)}
                  className="w-full sm:w-auto px-4 py-2.5 bg-slate-800 hover:bg-slate-751 text-slate-300 font-bold uppercase rounded-md text-xs cursor-pointer transition-colors text-center"
                >
                  Close Detail Panel
                </button>
                
                {role !== UserRole.VESSEL_CREW && role !== UserRole.VIEWER && (
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={handleCommitDispatchUpdate}
                    className="w-full sm:w-auto px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 text-white font-bold uppercase rounded-md text-xs transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isLoading ? "Menyimpan Perubahan..." : "Simpan Perubahan Pengiriman (TUG 8)"}
                  </button>
                )}
              </div>

            </div>

          </div>
        </div>
      )}

      {/* 4. CREATE DISPATCH MODAL (TUG 8 CREATION & TUG 5 INTEGRATION) */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fade-in no-print">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            
            {/* Modal Header */}
            <div className="bg-slate-900 px-6 py-4 flex items-center justify-between text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-blue-500/15 rounded text-blue-400">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black font-sans uppercase tracking-wider">
                    Tambah Dispatch / Pengiriman Baru (TUG 8)
                  </h3>
                  <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                    Membuat dokumen pengiriman TUG 8 terintegrasi data Permintaan Barang TUG 5
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleCreateDispatchSubmit} className="flex-1 flex flex-col overflow-hidden">
              <div className="p-6 overflow-y-auto space-y-6">
                
                {/* SOURCE SELECTOR TABS */}
                <div className="grid grid-cols-2 gap-4 bg-slate-100 p-1.5 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setDispatchSource("tug5");
                      setSelectedTug10Id("");
                    }}
                    className={`py-2.5 text-xs font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer text-center ${
                      dispatchSource === "tug5"
                        ? "bg-white text-blue-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    📦 Sumber TUG 5 (Permintaan Kapal)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDispatchSource("tug10");
                      setSelectedTug5Id("");
                      setTug5SearchQuery("");
                      setIsTug5DropdownOpen(false);
                      setIsTug10DropdownOpen(false);
                    }}
                    className={`py-2.5 text-xs font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer text-center ${
                      dispatchSource === "tug10"
                        ? "bg-white text-emerald-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    🔄 Sumber TUG 10 (Transfer Antar Kapal)
                  </button>
                </div>

                {/* Section 1 (TUG 5): Integrasi Permintaan Barang TUG 5 */}
                {dispatchSource === "tug5" && (
                  <div className="bg-blue-50/50 border border-blue-150 p-4.5 rounded-xl space-y-4">
                    <div className="flex items-center gap-2 text-blue-900 border-b border-blue-100 pb-2">
                      <ClipboardList className="w-4 h-4 text-blue-600" />
                      <span className="text-xs font-black font-mono uppercase tracking-wider">
                        1. Pilih Permintaan Barang (TUG 5)
                      </span>
                    </div>

                    <div className="relative" ref={tug5SearchRef}>
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                        Cari &amp; Ketik Dokumen TUG 5 (Permintaan Barang)
                      </label>
                      <div className="relative flex items-center">
                        <Search className="w-4 h-4 text-blue-500 absolute left-3 pointer-events-none" />
                        <input
                          type="text"
                          value={tug5SearchQuery}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTug5SearchQuery(val);
                            setIsTug5DropdownOpen(true);

                            // Jika user mengetik nomor yang cocok persis
                            const exactMatch = (requests || []).find(r => 
                              r.request_number?.toLowerCase() === val.trim().toLowerCase()
                            );
                            if (exactMatch) {
                              setSelectedTug5Id(exactMatch.id);
                            }
                          }}
                          onFocus={() => setIsTug5DropdownOpen(true)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              if (filteredTug5Requests.length > 0) {
                                const first = filteredTug5Requests[0];
                                setSelectedTug5Id(first.id);
                                setTug5SearchQuery(`[${first.request_number}] - ${first.vessel_name}`);
                                setIsTug5DropdownOpen(false);
                              }
                            } else if (e.key === "Escape") {
                              setIsTug5DropdownOpen(false);
                            }
                          }}
                          placeholder="Ketik Nomor TUG 5 (cth: REQ-...), Nama Kapal (cth: KARTINI), No. SPK, atau Nama Suku Cadang..."
                          className="w-full bg-white border border-slate-300 rounded-lg text-xs pl-9 pr-9 py-2.5 font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 shadow-2xs transition-all"
                        />
                        {tug5SearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setTug5SearchQuery("");
                              setSelectedTug5Id("");
                              setIsTug5DropdownOpen(true);
                            }}
                            className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
                            title="Hapus / Cari Ulang"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <span className="text-[9.5px] text-slate-400 block mt-1.5">
                        💡 Anda dapat mengetik nomor TUG 5, nama kapal, atau nama suku cadang. Data pengiriman dan daftar barang akan otomatis muncul di bawah.
                      </span>

                      {/* Floating Autocomplete Suggestion Dropdown */}
                      {isTug5DropdownOpen && (
                        <div className="absolute z-50 left-0 right-0 mt-1 max-h-72 overflow-y-auto bg-white border border-blue-200 rounded-xl shadow-xl divide-y divide-slate-100">
                          <div className="p-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[10px] font-mono text-slate-500">
                            <span>Hasil Pencarian: {filteredTug5Requests.length} Dokumen TUG 5</span>
                            <span>Tekan ESC untuk tutup</span>
                          </div>
                          {filteredTug5Requests.length === 0 ? (
                            <div className="p-4 text-center text-xs text-slate-500">
                              Tidak ada dokumen TUG 5 yang cocok dengan &quot;<span className="font-bold text-slate-700">{tug5SearchQuery}</span>&quot;.<br />
                              <span className="text-[10px] text-slate-400">Silakan periksa nomor TUG 5 atau nama kapal yang Anda ketik.</span>
                            </div>
                          ) : (
                            filteredTug5Requests.map((r) => {
                              const isSelected = r.id === selectedTug5Id;
                              const isApprovedOrActive = ["Approved", "Processed", "Submitted"].includes(r.status);
                              const previewItems = (r.items || []).slice(0, 3).map(i => i.spare_part_name || i.part_number).join(", ");
                              const moreCount = (r.items || []).length > 3 ? `+${(r.items || []).length - 3} lainnya` : "";

                              return (
                                <div
                                  key={r.id}
                                  onClick={() => {
                                    setSelectedTug5Id(r.id);
                                    setTug5SearchQuery(`[${r.request_number}] - ${r.vessel_name}`);
                                    setIsTug5DropdownOpen(false);
                                  }}
                                  className={`p-3 cursor-pointer transition-colors ${
                                    isSelected 
                                      ? "bg-blue-100/70 border-l-4 border-blue-600" 
                                      : "hover:bg-blue-50/70 border-l-4 border-transparent"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                      <span className="font-mono font-bold text-xs bg-blue-100 text-blue-900 px-2 py-0.5 rounded border border-blue-200 shrink-0">
                                        {r.request_number}
                                      </span>
                                      <span className="font-bold text-xs text-slate-900 truncate">
                                        {r.vessel_name}
                                      </span>
                                      {r.work_order_ref && (
                                        <span className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                                          SPK: {r.work_order_ref}
                                        </span>
                                      )}
                                    </div>
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 uppercase font-mono ${
                                      isApprovedOrActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"
                                    }`}>
                                      {r.status}
                                    </span>
                                  </div>

                                  <div className="mt-1 flex items-center justify-between text-[10.5px] text-slate-500">
                                    <span className="truncate max-w-[80%] text-slate-600">
                                      {previewItems ? `Barang: ${previewItems} ${moreCount}` : "Tidak ada detail barang"}
                                    </span>
                                    <span className="font-mono text-[10px] text-blue-700 font-bold shrink-0">
                                      {(r.items || []).length} item
                                    </span>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}

                      {/* Selected Confirmation Banner */}
                      {selectedTug5Id && (() => {
                        const selMR = requests?.find(r => r.id === selectedTug5Id);
                        if (!selMR) return null;
                        return (
                          <div className="mt-2.5 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 p-2.5 rounded-lg flex items-center justify-between text-xs animate-in fade-in-50">
                            <div className="flex items-center gap-2 min-w-0">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              <div className="min-w-0">
                                <span className="font-bold text-slate-900">Dokumen TUG 5 Terpilih: </span>
                                <span className="font-mono font-black text-blue-900">[{selMR.request_number}]</span>
                                <span className="text-slate-700 font-medium"> &bull; Kapal {selMR.vessel_name}</span>
                                {selMR.work_order_ref && (
                                  <span className="text-slate-500 font-mono text-[10.5px]"> &bull; SPK: {selMR.work_order_ref}</span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedTug5Id("");
                                setTug5SearchQuery("");
                                setIsTug5DropdownOpen(true);
                              }}
                              className="text-[11px] font-bold text-blue-600 hover:text-blue-800 underline cursor-pointer ml-2 shrink-0"
                            >
                              Ganti Dokumen
                            </button>
                          </div>
                        );
                      })()}
                    </div>

                      {selectedTug5Id && (() => {
                        const selMR = requests.find(r => Boolean(r) && r.id === selectedTug5Id);
                        if (!selMR) return null;

                        const matchedInbound = (receivingList || []).find(r => 
                          Boolean(r) && (
                            (r.spk_number && selMR.work_order_ref && r.spk_number === selMR.work_order_ref) ||
                            (r.spk_id && selMR.work_order_ref && r.spk_id === selMR.work_order_ref) ||
                            (r.spk_number && selMR.request_number && r.spk_number === selMR.request_number)
                          )
                        );

                        const isInboundPartial = matchedInbound ? (
                          matchedInbound.status === ReceivingStatus.PARTIAL_REJECT || 
                          matchedInbound.status === ReceivingStatus.FULL_REJECT || 
                          (matchedInbound.status as string) === "PARTIAL_REJECT" || 
                          (matchedInbound.status as string) === "FULL_REJECT" || 
                          matchedInbound.items.some(i => {
                            const targetQty = i.qty_spk ?? i.qty_ordered ?? 0;
                            const st = i.status || i.qc_status;
                            return i.qty_received < targetQty || st === "PARTIAL" || st === "REJECTED" || st === "Rejected";
                          })
                        ) : false;

                        const inboundIncompleteList = matchedInbound ? matchedInbound.items
                          .filter(i => {
                            const targetQty = i.qty_spk ?? i.qty_ordered ?? 0;
                            const st = i.status || i.qc_status;
                            return i.qty_received < targetQty || st === "REJECTED" || st === "Rejected" || st === "PARTIAL" || Boolean(i.keeper_notes);
                          })
                          .map(i => {
                            const targetQty = i.qty_spk ?? i.qty_ordered ?? 0;
                            const name = i.part_name || i.spare_part_name || i.part_number;
                            const selisih = Math.max(0, targetQty - i.qty_received);
                            return {
                              part_name: name,
                              part_number: i.part_number,
                              qty_target: targetQty,
                              qty_received: i.qty_received,
                              qty_shortage: selisih,
                              notes: i.keeper_notes || i.reject_reason || "Barang belum diterima lengkap saat Inbound Receiving"
                            };
                          }) : [];

                        const prevDispatches = (dispatchList || []).filter(d => 
                          Boolean(d) && (
                            (selMR.work_order_ref && (d.work_order_ref === selMR.work_order_ref || d.spk_number === selMR.work_order_ref)) ||
                            (d.request_reference === selMR.request_number)
                          )
                        );

                      const currentPhase = prevDispatches.length + 1;
                      const isPartialThisBatch = dispatchItems.some(i => ((i.previously_dispatched || 0) + (i.qty_dispatched || 0)) < (i.qty_requested || 0)) || isInboundPartial;

                      return (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-white p-3.5 rounded-lg border border-blue-100/70 text-xs">
                            <div>
                              <span className="text-slate-400 font-mono text-[10px] block uppercase">Kapal Penerima</span>
                              <span className="font-bold text-slate-900">{selMR.vessel_name}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-mono text-[10px] block uppercase">No. Work Order / SPK</span>
                              <span className="font-bold text-slate-900">{selMR.work_order_ref || "NP"}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-mono text-[10px] block uppercase">Tahap Pengiriman</span>
                              <span className="font-bold text-blue-700 font-mono">Tahap ke-{currentPhase} {prevDispatches.length > 0 ? `(Susulan)` : `(Awal)`}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-mono text-[10px] block uppercase">Status Pengiriman</span>
                              <span className={`font-black uppercase text-[10.5px] ${isPartialThisBatch ? 'text-amber-700' : 'text-emerald-700'}`}>
                                {isPartialThisBatch ? "⚠️ PARSIAL (BELUM LENGKAP)" : "✓ LENGKAP (100%)"}
                              </span>
                            </div>
                          </div>

                          {/* INBOUND RECEIVING PARTIAL WARNING BANNER */}
                          {isInboundPartial && (
                            <div className="bg-amber-50/90 border-2 border-amber-300 rounded-xl p-3.5 space-y-2.5 shadow-xs">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
                                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 animate-bounce" />
                                  <span>⚠️ PERHATIAN: DATA INBOUND RECEIVING PARSIAL / BELUM LENGKAP</span>
                                </div>
                                <span className="bg-amber-200 text-amber-950 font-mono text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase">
                                  Status Inbound: {matchedInbound?.status || "PARTIAL_REJECT"}
                                </span>
                              </div>

                              <p className="text-[11px] text-amber-800 leading-relaxed">
                                Dokumen TUG 5 / SPK ini tercatat memiliki suku cadang yang <strong>belum lengkap diterima saat Inbound Receiving di Gudang</strong>. QTY pengiriman default telah disesuaikan dengan fisik barang yang diterima.
                              </p>

                              {matchedInbound?.keeper_notes && (
                                <div className="bg-white/80 p-2 rounded border border-amber-200 text-[11px] text-amber-950 font-mono">
                                  <span className="font-bold block text-[9.5px] text-amber-700 uppercase">Catatan Petugas Receiving:</span>
                                  "{matchedInbound.keeper_notes}"
                                </div>
                              )}

                              {inboundIncompleteList.length > 0 && (
                                <div className="space-y-1 pt-1 border-t border-amber-200/60">
                                  <span className="text-[10px] font-bold text-amber-900 uppercase block font-mono">Rincian Barang Belum Masuk Gudang (Kurang/Reject):</span>
                                  <div className="grid grid-cols-1 gap-1 max-h-32 overflow-y-auto pr-1">
                                    {inboundIncompleteList.map((inc, idx) => (
                                      <div key={idx} className="bg-white p-2 rounded border border-amber-200 text-xs flex items-center justify-between">
                                        <div>
                                          <span className="font-bold text-slate-900">{inc.part_name}</span> <span className="font-mono text-slate-400 text-[10px]">({inc.part_number})</span>
                                          <div className="text-amber-800 text-[11px] font-mono mt-0.5">
                                            Target SPK: <strong>{inc.qty_target}</strong> &bull; Diterima Inbound: <strong>{inc.qty_received}</strong> (Kurang: <strong className="text-rose-700">{inc.qty_shortage}</strong>)
                                          </div>
                                        </div>
                                        {inc.notes && (
                                          <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded font-mono italic max-w-[180px] truncate" title={inc.notes}>
                                            {inc.notes}
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {prevDispatches.length > 0 && (
                            <div className="bg-blue-100/70 border border-blue-200 p-2.5 rounded-lg text-xs font-mono flex items-center justify-between text-blue-900">
                              <span className="font-bold flex items-center gap-1.5">
                                <History className="w-4 h-4 text-blue-600 shrink-0" />
                                Terdeteksi {prevDispatches.length}x Pengiriman Sebelumnya Untuk SPK #{selMR.work_order_ref || selMR.request_number}
                              </span>
                              <span className="text-[10px] bg-blue-200 px-2 py-0.5 rounded font-black">
                                Pengiriman Tahap ke-{currentPhase}
                              </span>
                            </div>
                          )}

                          {/* Interactive Item Table with UX Filters, Search, and Partial Dispatch Controls */}
                          <div className="bg-white p-3.5 rounded-xl border border-slate-250 shadow-xs space-y-3.5">
                            {/* Top Control Bar: Title & Batch Preset Buttons */}
                            <div className="flex items-center justify-between flex-wrap gap-2.5 bg-slate-50/80 p-2.5 rounded-lg border border-slate-200">
                              <div>
                                <span className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5 font-mono">
                                  <PackageCheck className="w-4 h-4 text-blue-600" />
                                  Atur Suku Cadang Dikirim ({dispatchItems.length} Item)
                                </span>
                                <span className="text-[10px] font-mono text-slate-500">
                                  Pilih suku cadang dan tentukan QTY yang dikirim untuk {currentPhase > 1 ? `Tahap ke-${currentPhase} (Susulan)` : 'tahap ini'}.
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDispatchItems(prevItems => prevItems.map(item => {
                                      const prev = item.previously_dispatched || 0;
                                      const req = item.qty_requested || 0;
                                      const inboundQty = (item as any).qty_inbound_received !== undefined ? (item as any).qty_inbound_received : req;
                                      const availableInbound = Math.max(0, inboundQty - prev);
                                      const maxRemaining = Math.max(0, Math.min(req - prev, availableInbound));
                                      return { ...item, qty_dispatched: maxRemaining };
                                    }));
                                  }}
                                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[10.5px] font-bold cursor-pointer transition-colors shadow-xs flex items-center gap-1"
                                  title="Isi otomatis semua barang dengan sisa QTY yang belum terkirim"
                                >
                                  ⚡ Kirim Semua Sisa
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDispatchItems(prevItems => prevItems.map(item => ({ ...item, qty_dispatched: 0 })));
                                    setTableTabFilter("shortage");
                                  }}
                                  className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-[10.5px] font-bold cursor-pointer transition-colors shadow-2xs flex items-center gap-1"
                                  title="Kosongkan QTY semua barang menjadi 0 agar Anda dapat memilih dan mencentang barang tertentu saja"
                                >
                                  📦 Mode Parsial (Nolkan &amp; Pilih Sendiri)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDispatchItems(prevItems => prevItems.map(item => ({ ...item, qty_dispatched: 0 })));
                                  }}
                                  className="px-2.5 py-1.5 bg-slate-200/80 hover:bg-slate-300 text-slate-700 rounded-lg text-[10.5px] font-bold cursor-pointer transition-colors"
                                  title="Nolkan semua nilai QTY kirim"
                                >
                                  ✕ Nolkan Semua (0)
                                </button>
                              </div>
                            </div>

                            {/* Summary KPI Badges (Interactive clickable filters) */}
                            {(() => {
                              const shortageCount = dispatchItems.filter(i => {
                                const req = i.qty_requested || 0;
                                const prev = i.previously_dispatched || 0;
                                return (req - prev) > 0;
                              }).length;
                              const selectedCount = dispatchItems.filter(i => (i.qty_dispatched || 0) > 0).length;
                              const selectedQtyTotal = dispatchItems.reduce((acc, i) => acc + (Number(i.qty_dispatched) || 0), 0);
                              const completeCount = dispatchItems.filter(i => (i.previously_dispatched || 0) >= (i.qty_requested || 0)).length;

                              return (
                                <>
                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                                    <div 
                                      onClick={() => setTableTabFilter("all")}
                                      className={`border rounded-xl p-2.5 flex flex-col cursor-pointer transition-all ${
                                        tableTabFilter === "all" ? "bg-slate-100 border-slate-400 ring-2 ring-slate-400/30" : "bg-slate-50 border-slate-200 hover:bg-slate-100/70"
                                      }`}
                                    >
                                      <span className="text-[9.5px] uppercase text-slate-500 font-bold">Total Suku Cadang</span>
                                      <span className="text-base font-black text-slate-800">{dispatchItems.length} Item</span>
                                    </div>
                                    <div 
                                      onClick={() => setTableTabFilter("shortage")}
                                      className={`border rounded-xl p-2.5 flex flex-col cursor-pointer transition-all ${
                                        tableTabFilter === "shortage" ? "bg-amber-100/70 border-amber-400 ring-2 ring-amber-400/40" : "bg-amber-50/70 border-amber-200 hover:bg-amber-100/40"
                                      }`}
                                    >
                                      <span className="text-[9.5px] uppercase text-amber-700 font-bold flex items-center justify-between">
                                        Perlu Dikirim / Ada Sisa
                                        {shortageCount > 0 && <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>}
                                      </span>
                                      <span className="text-base font-black text-amber-900">{shortageCount} Item</span>
                                    </div>
                                    <div 
                                      onClick={() => setTableTabFilter("selected")}
                                      className={`border rounded-xl p-2.5 flex flex-col cursor-pointer transition-all ${
                                        tableTabFilter === "selected" ? "bg-blue-100/80 border-blue-400 ring-2 ring-blue-400/40" : "bg-blue-50/70 border-blue-200 hover:bg-blue-100/40"
                                      }`}
                                    >
                                      <span className="text-[9.5px] uppercase text-blue-700 font-bold">Dikirim Tahap Ini</span>
                                      <span className="text-base font-black text-blue-900">
                                        {selectedCount} Item ({selectedQtyTotal} Qty)
                                      </span>
                                    </div>
                                    <div 
                                      onClick={() => setTableTabFilter("complete")}
                                      className={`border rounded-xl p-2.5 flex flex-col cursor-pointer transition-all ${
                                        tableTabFilter === "complete" ? "bg-emerald-100/80 border-emerald-400 ring-2 ring-emerald-400/40" : "bg-emerald-50/70 border-emerald-200 hover:bg-emerald-100/40"
                                      }`}
                                    >
                                      <span className="text-[9.5px] uppercase text-emerald-700 font-bold">Sudah Selesai (100%)</span>
                                      <span className="text-base font-black text-emerald-900">{completeCount} Item</span>
                                    </div>
                                  </div>

                                  {/* Filter Tabs & Search Bar */}
                                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1 border-t border-slate-150">
                                    {/* Tabs */}
                                    <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                                      <button
                                        type="button"
                                        onClick={() => setTableTabFilter("shortage")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                                          tableTabFilter === "shortage"
                                            ? "bg-amber-600 text-white shadow-xs font-black"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                        }`}
                                      >
                                        <span>⚠️ Perlu Dikirim / Sisa</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                                          tableTabFilter === "shortage" ? "bg-amber-800 text-white" : "bg-amber-100 text-amber-900"
                                        }`}>
                                          {shortageCount}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setTableTabFilter("selected")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                                          tableTabFilter === "selected"
                                            ? "bg-blue-600 text-white shadow-xs font-black"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                        }`}
                                      >
                                        <span>📦 Terpilih ({selectedCount})</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setTableTabFilter("complete")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                                          tableTabFilter === "complete"
                                            ? "bg-emerald-600 text-white shadow-xs font-black"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                        }`}
                                      >
                                        <span>✓ Sudah Selesai ({completeCount})</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setTableTabFilter("all")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                                          tableTabFilter === "all"
                                            ? "bg-slate-800 text-white shadow-xs font-black"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                        }`}
                                      >
                                        <span>📋 Semua ({dispatchItems.length})</span>
                                      </button>
                                    </div>

                                    {/* Live Table Search */}
                                    <div className="relative min-w-[220px]">
                                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                      <input
                                        type="text"
                                        value={tableSearchQuery}
                                        onChange={(e) => setTableSearchQuery(e.target.value)}
                                        placeholder="Cari suku cadang / part number..."
                                        className="w-full bg-slate-50 border border-slate-250 rounded-lg text-xs pl-8 pr-7 py-1.5 font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white"
                                      />
                                      {tableSearchQuery && (
                                        <button
                                          type="button"
                                          onClick={() => setTableSearchQuery("")}
                                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </>
                              );
                            })()}

                            {/* Table with Sticky Header */}
                            {(() => {
                              const itemsWithOrig = dispatchItems.map((itm, index) => ({ itm, originalIndex: index }));
                              const filteredList = itemsWithOrig.filter(({ itm }) => {
                                const req = itm.qty_requested || 0;
                                const prev = itm.previously_dispatched || 0;
                                const curr = itm.qty_dispatched || 0;
                                const hasShortage = (req - prev) > 0;
                                const isFinished = prev >= req;
                                const isSelected = curr > 0;

                                if (tableTabFilter === "shortage") {
                                  if (!hasShortage && !isSelected) return false;
                                } else if (tableTabFilter === "selected") {
                                  if (!isSelected) return false;
                                } else if (tableTabFilter === "complete") {
                                  if (!isFinished) return false;
                                }

                                if (tableSearchQuery.trim()) {
                                  const q = tableSearchQuery.toLowerCase();
                                  const name = (itm.spare_part_name || "").toLowerCase();
                                  const pn = (itm.part_number || "").toLowerCase();
                                  return name.includes(q) || pn.includes(q);
                                }

                                return true;
                              }).sort((a, b) => {
                                // 1. Items currently dispatched (> 0) on top
                                const aCurr = a.itm.qty_dispatched || 0;
                                const bCurr = b.itm.qty_dispatched || 0;
                                if (aCurr > 0 && bCurr === 0) return -1;
                                if (bCurr > 0 && aCurr === 0) return 1;

                                // 2. Items with remaining shortage on top
                                const aRem = (a.itm.qty_requested || 0) - (a.itm.previously_dispatched || 0);
                                const bRem = (b.itm.qty_requested || 0) - (b.itm.previously_dispatched || 0);
                                if (aRem > 0 && bRem <= 0) return -1;
                                if (bRem > 0 && aRem <= 0) return 1;

                                return a.originalIndex - b.originalIndex;
                              });

                              return (
                                <div className="overflow-x-auto max-h-[460px] overflow-y-auto border border-slate-200 rounded-xl shadow-inner">
                                  <table className="w-full text-left text-[11px] border-collapse relative">
                                    <thead className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs border-b-2 border-slate-300 shadow-xs">
                                      <tr className="text-slate-700 font-mono text-[10px] uppercase tracking-wider">
                                        <th className="p-2.5 text-center w-12 font-black">Kirim?</th>
                                        <th className="p-2.5 font-black">Suku Cadang / Part No.</th>
                                        <th className="p-2.5 text-center w-14 font-black">Satuan</th>
                                        <th className="p-2.5 text-center w-20 font-black text-slate-700">Target SPK</th>
                                        <th className="p-2.5 text-center w-24 font-black text-amber-900 bg-amber-100/50">Diterima Inbound</th>
                                        <th className="p-2.5 text-center w-28 font-black text-slate-800 bg-slate-200/60">Pernah Dikirim (Tahap Lalu)</th>
                                        <th className="p-2.5 text-center w-36 font-black text-blue-900 bg-blue-100/60">QTY Kirim (Tahap Ini)</th>
                                        <th className="p-2.5 text-center w-24 font-black text-rose-900 bg-rose-50/50">Sisa Belum Kirim</th>
                                        <th className="p-2.5 text-center w-28 font-black">Status Item</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-slate-800 font-sans">
                                      {filteredList.length === 0 ? (
                                        <tr>
                                          <td colSpan={9} className="p-8 text-center text-slate-500 font-medium">
                                            <div className="flex flex-col items-center justify-center gap-1.5">
                                              <ClipboardList className="w-8 h-8 text-slate-300" />
                                              <span>Tidak ada suku cadang pada kategori filter ini.</span>
                                              {tableSearchQuery && (
                                                <button
                                                  type="button"
                                                  onClick={() => setTableSearchQuery("")}
                                                  className="text-xs text-blue-600 underline font-bold mt-1 cursor-pointer"
                                                >
                                                  Hapus Pencarian &quot;{tableSearchQuery}&quot;
                                                </button>
                                              )}
                                            </div>
                                          </td>
                                        </tr>
                                      ) : (
                                        filteredList.map(({ itm, originalIndex }) => {
                                          const prev = itm.previously_dispatched || 0;
                                          const req = itm.qty_requested || 0;
                                          const curr = itm.qty_dispatched || 0;
                                          const inboundQty = (itm as any).qty_inbound_received !== undefined ? (itm as any).qty_inbound_received : req;
                                          const maxAvailable = Math.max(0, req - prev);
                                          const remaining = Math.max(0, req - prev - curr);
                                          const isAlreadyFinished = prev >= req;
                                          const isItemCompleteAfterThis = (prev + curr) >= req;
                                          const isInboundShort = inboundQty < req;
                                          const isSelectedForDispatch = curr > 0;

                                          return (
                                            <tr 
                                              key={originalIndex} 
                                              className={`transition-colors ${
                                                isSelectedForDispatch
                                                  ? "bg-blue-50/50 hover:bg-blue-50/70"
                                                  : isAlreadyFinished 
                                                    ? "bg-slate-50/60 text-slate-500 hover:bg-slate-100/50 opacity-75" 
                                                    : remaining === 0 
                                                      ? "bg-emerald-50/20 hover:bg-emerald-50/40" 
                                                      : "hover:bg-slate-50/80"
                                              }`}
                                            >
                                              {/* Checkbox Kirim Toggle */}
                                              <td className="p-2.5 text-center">
                                                {isAlreadyFinished ? (
                                                  <span className="text-emerald-600 text-xs font-bold" title="Barang ini sudah terkirim 100%">✓</span>
                                                ) : (
                                                  <input
                                                    type="checkbox"
                                                    checked={isSelectedForDispatch}
                                                    onChange={(e) => {
                                                      const willBeChecked = e.target.checked;
                                                      setDispatchItems(prevItems => prevItems.map((item, i) => {
                                                        if (i !== originalIndex) return item;
                                                        return {
                                                          ...item,
                                                          qty_dispatched: willBeChecked ? maxAvailable : 0
                                                        };
                                                      }));
                                                    }}
                                                    className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                                                    title={isSelectedForDispatch ? "Hilangkan centang untuk membatalkan pengiriman barang ini" : "Centang untuk mengirim barang ini"}
                                                  />
                                                )}
                                              </td>

                                              {/* Suku Cadang & Part No */}
                                              <td className="p-2.5">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                  <span className={`font-bold ${isSelectedForDispatch ? 'text-blue-950 font-black' : isAlreadyFinished ? 'text-slate-600' : 'text-slate-900'}`}>
                                                    {itm.spare_part_name}
                                                  </span>
                                                  {isAlreadyFinished && (
                                                    <span className="text-[9px] bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded font-bold uppercase font-mono">
                                                      100% Selesai
                                                    </span>
                                                  )}
                                                  {isSelectedForDispatch && (
                                                    <span className="text-[9px] bg-blue-100 text-blue-800 border border-blue-200 px-1.5 py-0.2 rounded font-bold uppercase font-mono">
                                                      Kirim {curr} {itm.unit}
                                                    </span>
                                                  )}
                                                </div>
                                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                                  {itm.part_number && itm.part_number !== "-" ? itm.part_number : "-"}
                                                </div>
                                                {itm.inbound_notes && (
                                                  <div className="text-[9.5px] text-amber-700 italic font-mono mt-0.5">
                                                    Catatan Inbound: {itm.inbound_notes}
                                                  </div>
                                                )}
                                              </td>

                                              <td className="p-2.5 text-center font-mono font-bold text-slate-600">{itm.unit}</td>
                                              <td className="p-2.5 text-center font-mono font-bold text-slate-800">{req}</td>

                                              {/* Diterima Inbound */}
                                              <td className="p-2.5 text-center font-mono font-bold bg-amber-50/30">
                                                <span className={isInboundShort ? "text-amber-900 font-black" : "text-slate-800"}>
                                                  {inboundQty}
                                                </span>
                                                {isInboundShort && (
                                                  <span className="text-[9px] text-rose-600 block font-normal font-sans">
                                                    Kurang {req - inboundQty}
                                                  </span>
                                                )}
                                              </td>

                                              {/* Pernah Dikirim (Tahap Lalu) */}
                                              <td className="p-2.5 text-center font-mono font-bold text-slate-600 bg-slate-50/60">
                                                {prev > 0 ? (
                                                  <div className="inline-flex flex-col items-center">
                                                    <span className="text-blue-800 bg-blue-100 border border-blue-200 px-2 py-0.5 rounded font-black text-xs">
                                                      {prev} {itm.unit}
                                                    </span>
                                                    <span className="text-[8.5px] text-slate-500 font-sans mt-0.5">
                                                      (Tahap Lalu)
                                                    </span>
                                                  </div>
                                                ) : (
                                                  <span className="text-slate-400 font-medium">0</span>
                                                )}
                                              </td>

                                              {/* QTY Kirim Tahap Ini */}
                                              <td className="p-2.5 text-center bg-blue-50/30">
                                                {isAlreadyFinished ? (
                                                  <div className="flex items-center justify-center gap-1">
                                                    <span className="text-xs font-mono font-bold text-slate-400">0</span>
                                                    <span className="text-[9px] text-emerald-700 font-bold bg-emerald-100 px-1.5 py-0.5 rounded font-mono">
                                                      Lengkap
                                                    </span>
                                                  </div>
                                                ) : (
                                                  <div className="flex items-center justify-center gap-1">
                                                    <input
                                                      type="number"
                                                      min="0"
                                                      max={maxAvailable}
                                                      value={itm.qty_dispatched}
                                                      onChange={(e) => {
                                                        const rawVal = parseInt(e.target.value);
                                                        const parsedVal = isNaN(rawVal) ? 0 : rawVal;
                                                        const clampedVal = Math.min(maxAvailable, Math.max(0, parsedVal));
                                                        setDispatchItems(prevItems => prevItems.map((item, i) => i === originalIndex ? { ...item, qty_dispatched: clampedVal } : item));
                                                      }}
                                                      className={`w-16 bg-white border rounded p-1 text-center font-mono font-black text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs ${
                                                        curr > 0 ? "border-blue-500 text-blue-900 bg-blue-50/50 ring-1 ring-blue-400" : "border-slate-300 text-slate-400"
                                                      }`}
                                                    />
                                                    <div className="flex flex-col gap-0.5">
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          setDispatchItems(prevItems => prevItems.map((item, i) => i === originalIndex ? { ...item, qty_dispatched: maxAvailable } : item));
                                                        }}
                                                        className="px-1.5 py-0.2 bg-blue-100 hover:bg-blue-200 text-blue-800 rounded text-[8.5px] font-bold cursor-pointer font-mono"
                                                        title={`Isi maksimal sisa (${maxAvailable})`}
                                                      >
                                                        Max
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          setDispatchItems(prevItems => prevItems.map((item, i) => i === originalIndex ? { ...item, qty_dispatched: 0 } : item));
                                                        }}
                                                        className="px-1.5 py-0.2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded text-[8.5px] font-bold cursor-pointer font-mono"
                                                        title="Nolkan QTY kirim"
                                                      >
                                                        0
                                                      </button>
                                                    </div>
                                                  </div>
                                                )}
                                                {!isAlreadyFinished && (
                                                  <span className="text-[9px] text-slate-400 font-mono block mt-0.5">
                                                    Maks sisa: <strong className="text-slate-700">{maxAvailable}</strong>
                                                  </span>
                                                )}
                                              </td>

                                              {/* Sisa Belum Kirim */}
                                              <td className="p-2.5 text-center font-mono font-bold bg-rose-50/20">
                                                {remaining > 0 ? (
                                                  <span className="text-rose-700 bg-rose-100/80 px-2 py-0.5 rounded font-black text-xs">
                                                    {remaining}
                                                  </span>
                                                ) : (
                                                  <span className="text-emerald-700 font-black text-xs">0</span>
                                                )}
                                              </td>

                                              {/* Status Item */}
                                              <td className="p-2.5 text-center">
                                                {isAlreadyFinished ? (
                                                  <span className="bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded text-[9.5px] font-bold font-mono">
                                                    ✓ Sudah Dikirim
                                                  </span>
                                                ) : isItemCompleteAfterThis ? (
                                                  <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded text-[9.5px] font-bold font-mono">
                                                    ✓ Lengkap
                                                  </span>
                                                ) : (
                                                  <span className="bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded text-[9.5px] font-bold font-mono">
                                                    ⚠️ Parsial ({remaining} {itm.unit})
                                                  </span>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                              );
                            })()}

                            {/* Live Dispatched Items Summary Banner */}
                            {(() => {
                              const selectedItems = dispatchItems
                                .map((itm, originalIndex) => ({ itm, originalIndex }))
                                .filter(({ itm }) => (itm.qty_dispatched || 0) > 0);
                              const totalQty = selectedItems.reduce((acc, { itm }) => acc + (Number(itm.qty_dispatched) || 0), 0);

                              if (selectedItems.length > 0) {
                                return (
                                  <div className="bg-blue-50/90 border border-blue-200 rounded-xl p-3 shadow-2xs space-y-2">
                                    <div className="flex items-center justify-between">
                                      <span className="text-xs font-black text-blue-950 flex items-center gap-1.5 font-mono">
                                        <PackageCheck className="w-4 h-4 text-blue-600" />
                                        RINGKASAN SUKU CADANG DIKIRIM PADA TAHAP INI ({selectedItems.length} Jenis &bull; Total {totalQty} Unit):
                                      </span>
                                      <span className="text-[10px] font-mono font-bold bg-blue-200 text-blue-900 px-2 py-0.5 rounded">
                                        Siap Terbit TUG 8
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-1">
                                      {selectedItems.map(({ itm, originalIndex }) => (
                                        <span 
                                          key={originalIndex} 
                                          className="inline-flex items-center gap-1.5 text-[11px] bg-white border border-blue-300 text-blue-950 font-bold px-2.5 py-1 rounded-lg shadow-2xs"
                                        >
                                          <span>{itm.spare_part_name}</span>
                                          <span className="bg-blue-600 text-white font-mono text-[10px] px-1.5 py-0.2 rounded-full font-black">
                                            {itm.qty_dispatched} {itm.unit}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setDispatchItems(prev => prev.map((item, i) => i === originalIndex ? { ...item, qty_dispatched: 0 } : item));
                                            }}
                                            className="text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-full w-4 h-4 flex items-center justify-center cursor-pointer transition-colors"
                                            title="Batalkan pengiriman barang ini"
                                          >
                                            ×
                                          </button>
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex items-center gap-2.5 text-xs text-amber-900">
                                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                  <div>
                                    <span className="font-bold block text-amber-950">Belum ada suku cadang yang dipilih untuk dikirim pada tahap ini.</span>
                                    Silakan centang checkbox <strong>[Kirim?]</strong> atau isi nilai pada kolom <strong>QTY Kirim</strong> di tabel atas.
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Section 1 (TUG 10): Integrasi Penurunan Barang TUG 10 */}
                {dispatchSource === "tug10" && (
                  <div className="bg-emerald-50/50 border border-emerald-150 p-4.5 rounded-xl space-y-4 animate-fade-in">
                    <div className="flex items-center gap-2 text-emerald-900 border-b border-emerald-100 pb-2">
                      <ClipboardList className="w-4 h-4 text-emerald-600" />
                      <span className="text-xs font-black font-mono uppercase tracking-wider">
                        1. Pilih Bon Pengembalian / Penurunan (TUG 10)
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="relative" ref={tug10SearchRef}>
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                          Cari &amp; Ketik Dokumen TUG 10 (Penurunan Suku Cadang)
                        </label>
                        <div className="relative flex items-center">
                          <Search className="w-4 h-4 text-emerald-600 absolute left-3 pointer-events-none" />
                          <input
                            type="text"
                            value={tug10SearchQuery}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTug10SearchQuery(val);
                              setIsTug10DropdownOpen(true);

                              // Cocokkan jika user mengetik nomor yang cocok persis
                              const exactMatch = (materialReturns || []).find(r => 
                                r.return_number?.toLowerCase() === val.trim().toLowerCase()
                              );
                              if (exactMatch) {
                                setSelectedTug10Id(exactMatch.id);
                              }
                            }}
                            onFocus={() => setIsTug10DropdownOpen(true)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                if (filteredTug10Returns.length > 0) {
                                  const first = filteredTug10Returns[0];
                                  setSelectedTug10Id(first.id);
                                  setTug10SearchQuery(`[${first.return_number}] - Dari Kapal: ${first.vessel_name}`);
                                  setIsTug10DropdownOpen(false);
                                }
                              } else if (e.key === "Escape") {
                                setIsTug10DropdownOpen(false);
                              }
                            }}
                            placeholder="Ketik Nomor TUG 10 (cth: RET-...), Nama Kapal Asal, No. SPK, atau Suku Cadang..."
                            className="w-full bg-white border border-slate-300 rounded-lg text-xs pl-9 pr-9 py-2.5 font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 shadow-2xs transition-all"
                          />
                          {tug10SearchQuery && (
                            <button
                              type="button"
                              onClick={() => {
                                setTug10SearchQuery("");
                                setSelectedTug10Id("");
                                setIsTug10DropdownOpen(true);
                              }}
                              className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
                              title="Hapus / Cari Ulang"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        <span className="text-[9.5px] text-slate-400 block mt-1.5">
                          💡 Ketik nomor TUG 10, nama kapal asal, atau nama suku cadang. Data transfer akan otomatis muncul dan terintegrasi lengkap saat dokumen dipilih.
                        </span>

                        {/* Floating Autocomplete Suggestion Dropdown for TUG 10 */}
                        {isTug10DropdownOpen && (
                          <div className="absolute z-50 left-0 right-0 mt-1 max-h-72 overflow-y-auto bg-white border border-emerald-200 rounded-xl shadow-xl divide-y divide-slate-100">
                            <div className="p-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[10px] font-mono text-slate-500">
                              <span>Hasil Pencarian: {filteredTug10Returns.length} Dokumen TUG 10</span>
                              <span>Tekan ESC untuk tutup</span>
                            </div>
                            {filteredTug10Returns.length === 0 ? (
                              <div className="p-4 text-center text-xs text-slate-500">
                                Tidak ada dokumen TUG 10 yang cocok dengan &quot;<span className="font-bold text-slate-700">{tug10SearchQuery}</span>&quot;.<br />
                                <span className="text-[10px] text-slate-400">Silakan periksa nomor TUG 10 atau nama kapal asal yang Anda ketik.</span>
                              </div>
                            ) : (
                              filteredTug10Returns.map((r) => {
                                const isSelected = r.id === selectedTug10Id;
                                const isManual = !r.spk_number || r.spk_number === "MANUAL";
                                const modeLabel = isManual ? "MANUAL" : `SPK: ${r.spk_number}`;
                                const previewItems = (r.items || []).slice(0, 3).map(i => (i as any).spare_part_name || i.part_name || i.part_number).join(", ");
                                const moreCount = (r.items || []).length > 3 ? `+${(r.items || []).length - 3} lainnya` : "";

                                return (
                                  <div
                                    key={r.id}
                                    onClick={() => {
                                      setSelectedTug10Id(r.id);
                                      setTug10SearchQuery(`[${r.return_number}] - Dari Kapal: ${r.vessel_name}`);
                                      setIsTug10DropdownOpen(false);
                                    }}
                                    className={`p-3 cursor-pointer transition-colors ${
                                      isSelected 
                                        ? "bg-emerald-100/70 border-l-4 border-emerald-600" 
                                        : "hover:bg-emerald-50/70 border-l-4 border-transparent"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                        <span className="font-mono font-bold text-xs bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded border border-emerald-200 shrink-0">
                                          {r.return_number}
                                        </span>
                                        <span className="font-bold text-xs text-slate-900 truncate">
                                          ⚓ {r.vessel_name}
                                        </span>
                                        <span className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                                          {modeLabel}
                                        </span>
                                      </div>
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 uppercase font-mono bg-emerald-100 text-emerald-800">
                                        {r.status || "Approved"}
                                      </span>
                                    </div>

                                    <div className="mt-1 flex items-center justify-between text-[10.5px] text-slate-500">
                                      <span className="truncate max-w-[80%] text-slate-600">
                                        {previewItems ? `Barang: ${previewItems} ${moreCount}` : "Tidak ada detail barang"}
                                      </span>
                                      <span className="font-mono text-[10px] text-emerald-700 font-bold shrink-0">
                                        {(r.items || []).length} item
                                      </span>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}

                        {/* Selected Confirmation Banner for TUG 10 */}
                        {selectedTug10Id && (() => {
                          const selReturn = materialReturns?.find(r => r.id === selectedTug10Id);
                          if (!selReturn) return null;
                          return (
                            <div className="mt-2.5 bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 p-2.5 rounded-lg flex items-center justify-between text-xs animate-in fade-in-50">
                              <div className="flex items-center gap-2 min-w-0">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <div className="min-w-0">
                                  <span className="font-bold text-slate-900">Dokumen TUG 10 Terpilih: </span>
                                  <span className="font-mono font-black text-emerald-900">[{selReturn.return_number}]</span>
                                  <span className="text-slate-700 font-medium"> &bull; Asal Kapal {selReturn.vessel_name}</span>
                                  {selReturn.spk_number && selReturn.spk_number !== "MANUAL" && (
                                    <span className="text-slate-500 font-mono text-[10.5px]"> &bull; SPK: {selReturn.spk_number}</span>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTug10Id("");
                                  setTug10SearchQuery("");
                                  setIsTug10DropdownOpen(true);
                                }}
                                className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 underline cursor-pointer ml-2 shrink-0"
                              >
                                Ganti Dokumen
                              </button>
                            </div>
                          );
                        })()}
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                          Kapal Tujuan Transfer (Vessel Destination)
                        </label>
                        <select
                          value={targetVesselName}
                          onChange={(e) => setTargetVesselName(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-lg text-xs px-3 py-2.5 font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                        >
                          <option value="">-- Pilih Kapal Tujuan dari Master Database (Otomatis jika kosong) --</option>
                          {vesselOptions.map((v) => (
                            <option key={v} value={v}>{v}</option>
                          ))}
                        </select>
                        <span className="text-[9.5px] text-slate-400 block mt-1.5">
                          Nama kapal penerima transfer baru (otomatis terisi jika dikosongkan).
                        </span>
                      </div>
                    </div>

                    {selectedTug10Id && (() => {
                      const selReturn = materialReturns.find(r => r.id === selectedTug10Id);
                      if (!selReturn) return null;

                      const prevDispatches = (dispatchList || []).filter(d =>
                        isSameTug10Dispatch(d, selReturn.return_number, selReturn.tug10_number)
                      );
                      const currentPhase = prevDispatches.length + 1;

                      return (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-white p-3.5 rounded-lg border border-emerald-100/70 text-xs">
                            <div>
                              <span className="text-slate-400 font-mono text-[10px] block uppercase">Kapal Asal (Penurunan)</span>
                              <span className="font-bold text-slate-900">⚓ {selReturn.vessel_name}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-mono text-[10px] block uppercase">No. Work Order / SPK</span>
                              <span className="font-bold text-slate-900">{selReturn.work_order_number || selReturn.spk_number || "NP"}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-mono text-[10px] block uppercase">Kode Akun</span>
                              <span className="font-bold text-slate-900">{selReturn.account_code || "BPP"}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-mono text-[10px] block uppercase">Kode Fungsi</span>
                              <span className="font-bold text-slate-900">{selReturn.function_code || "ARMADA"}</span>
                            </div>
                          </div>

                          {prevDispatches.length > 0 && (
                            <div className="bg-emerald-100/70 border border-emerald-200 p-2.5 rounded-lg text-xs font-mono flex items-center justify-between text-emerald-950">
                              <span className="font-bold flex items-center gap-1.5">
                                <History className="w-4 h-4 text-emerald-700 shrink-0" />
                                Terdeteksi {prevDispatches.length}x Pengiriman Sebelumnya Untuk TUG 10 #{selReturn.return_number}
                              </span>
                              <span className="text-[10px] bg-emerald-200 px-2 py-0.5 rounded font-black">
                                Pengiriman Tahap ke-{currentPhase}
                              </span>
                            </div>
                          )}

                          {/* Interactive Item Table with UX Filters, Search, and Partial Dispatch Controls */}
                          <div className="bg-white p-3.5 rounded-xl border border-emerald-200 shadow-xs space-y-3.5">
                            {/* Top Control Bar: Title & Batch Preset Buttons */}
                            <div className="flex items-center justify-between flex-wrap gap-2.5 bg-slate-50/80 p-2.5 rounded-lg border border-slate-200">
                              <div>
                                <span className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5 font-mono">
                                  <PackageCheck className="w-4 h-4 text-emerald-600" />
                                  Atur Suku Cadang Dikirim ({dispatchItems.length} Item)
                                </span>
                                <span className="text-[10px] font-mono text-slate-500">
                                  Pilih suku cadang dan tentukan QTY yang dikirim untuk {currentPhase > 1 ? `Tahap ke-${currentPhase} (Susulan)` : "tahap ini"}.
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDispatchItems(prevItems => prevItems.map(item => {
                                      const prev = item.previously_dispatched || 0;
                                      const req = item.qty_requested || 0;
                                      const maxRemaining = Math.max(0, req - prev);
                                      return { ...item, qty_dispatched: maxRemaining };
                                    }));
                                  }}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10.5px] font-bold cursor-pointer transition-colors shadow-xs flex items-center gap-1"
                                  title="Isi otomatis semua barang dengan sisa QTY TUG 10 yang belum terkirim"
                                >
                                  ⚡ Kirim Semua Sisa
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDispatchItems(prevItems => prevItems.map(item => ({ ...item, qty_dispatched: 0 })));
                                    setTableTabFilter("shortage");
                                  }}
                                  className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-[10.5px] font-bold cursor-pointer transition-colors shadow-2xs flex items-center gap-1"
                                  title="Kosongkan QTY semua barang menjadi 0 agar Anda dapat memilih dan mencentang barang tertentu saja"
                                >
                                  📦 Mode Parsial (Nolkan &amp; Pilih Sendiri)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDispatchItems(prevItems => prevItems.map(item => ({ ...item, qty_dispatched: 0 })));
                                  }}
                                  className="px-2.5 py-1.5 bg-slate-200/80 hover:bg-slate-300 text-slate-700 rounded-lg text-[10.5px] font-bold cursor-pointer transition-colors"
                                  title="Nolkan semua nilai QTY kirim"
                                >
                                  ✕ Nolkan Semua (0)
                                </button>
                              </div>
                            </div>

                            {/* Summary KPI Badges (Interactive clickable filters) */}
                            {(() => {
                              const shortageCount = dispatchItems.filter(i => {
                                const req = i.qty_requested || 0;
                                const prev = i.previously_dispatched || 0;
                                return (req - prev) > 0;
                              }).length;
                              const selectedCount = dispatchItems.filter(i => (i.qty_dispatched || 0) > 0).length;
                              const selectedQtyTotal = dispatchItems.reduce((acc, i) => acc + (Number(i.qty_dispatched) || 0), 0);
                              const completeCount = dispatchItems.filter(i => (i.previously_dispatched || 0) >= (i.qty_requested || 0)).length;

                              return (
                                <>
                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                                    <div
                                      onClick={() => setTableTabFilter("all")}
                                      className={`border rounded-xl p-2.5 flex flex-col cursor-pointer transition-all ${
                                        tableTabFilter === "all" ? "bg-slate-100 border-slate-400 ring-2 ring-slate-400/30" : "bg-slate-50 border-slate-200 hover:bg-slate-100/70"
                                      }`}
                                    >
                                      <span className="text-[9.5px] uppercase text-slate-500 font-bold">Total Suku Cadang</span>
                                      <span className="text-base font-black text-slate-800">{dispatchItems.length} Item</span>
                                    </div>
                                    <div
                                      onClick={() => setTableTabFilter("shortage")}
                                      className={`border rounded-xl p-2.5 flex flex-col cursor-pointer transition-all ${
                                        tableTabFilter === "shortage" ? "bg-amber-100/70 border-amber-400 ring-2 ring-amber-400/40" : "bg-amber-50/70 border-amber-200 hover:bg-amber-100/40"
                                      }`}
                                    >
                                      <span className="text-[9.5px] uppercase text-amber-700 font-bold flex items-center justify-between">
                                        Perlu Dikirim / Ada Sisa
                                        {shortageCount > 0 && <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>}
                                      </span>
                                      <span className="text-base font-black text-amber-900">{shortageCount} Item</span>
                                    </div>
                                    <div
                                      onClick={() => setTableTabFilter("selected")}
                                      className={`border rounded-xl p-2.5 flex flex-col cursor-pointer transition-all ${
                                        tableTabFilter === "selected" ? "bg-emerald-100/80 border-emerald-400 ring-2 ring-emerald-400/40" : "bg-emerald-50/70 border-emerald-200 hover:bg-emerald-100/40"
                                      }`}
                                    >
                                      <span className="text-[9.5px] uppercase text-emerald-700 font-bold">Dikirim Tahap Ini</span>
                                      <span className="text-base font-black text-emerald-900">
                                        {selectedCount} Item ({selectedQtyTotal} Qty)
                                      </span>
                                    </div>
                                    <div
                                      onClick={() => setTableTabFilter("complete")}
                                      className={`border rounded-xl p-2.5 flex flex-col cursor-pointer transition-all ${
                                        tableTabFilter === "complete" ? "bg-teal-100/80 border-teal-400 ring-2 ring-teal-400/40" : "bg-teal-50/70 border-teal-200 hover:bg-teal-100/40"
                                      }`}
                                    >
                                      <span className="text-[9.5px] uppercase text-teal-700 font-bold">Sudah Selesai (100%)</span>
                                      <span className="text-base font-black text-teal-900">{completeCount} Item</span>
                                    </div>
                                  </div>

                                  {/* Filter Tabs & Search Bar */}
                                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1 border-t border-slate-150">
                                    <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                                      <button
                                        type="button"
                                        onClick={() => setTableTabFilter("shortage")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                                          tableTabFilter === "shortage"
                                            ? "bg-amber-600 text-white shadow-xs font-black"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                        }`}
                                      >
                                        <span>⚠️ Perlu Dikirim / Sisa</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                                          tableTabFilter === "shortage" ? "bg-amber-800 text-white" : "bg-amber-100 text-amber-900"
                                        }`}>
                                          {shortageCount}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setTableTabFilter("selected")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                                          tableTabFilter === "selected"
                                            ? "bg-emerald-600 text-white shadow-xs font-black"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                        }`}
                                      >
                                        <span>📦 Terpilih ({selectedCount})</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setTableTabFilter("complete")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                                          tableTabFilter === "complete"
                                            ? "bg-teal-600 text-white shadow-xs font-black"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                        }`}
                                      >
                                        <span>✓ Sudah Selesai ({completeCount})</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setTableTabFilter("all")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                                          tableTabFilter === "all"
                                            ? "bg-slate-800 text-white shadow-xs font-black"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                        }`}
                                      >
                                        <span>📋 Semua ({dispatchItems.length})</span>
                                      </button>
                                    </div>

                                    <div className="relative min-w-[220px]">
                                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                      <input
                                        type="text"
                                        value={tableSearchQuery}
                                        onChange={(e) => setTableSearchQuery(e.target.value)}
                                        placeholder="Cari suku cadang / part number..."
                                        className="w-full bg-slate-50 border border-slate-250 rounded-lg text-xs pl-8 pr-7 py-1.5 font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:bg-white"
                                      />
                                      {tableSearchQuery && (
                                        <button
                                          type="button"
                                          onClick={() => setTableSearchQuery("")}
                                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </>
                              );
                            })()}

                            {/* Table with Sticky Header */}
                            {(() => {
                              const itemsWithOrig = dispatchItems.map((itm, index) => ({ itm, originalIndex: index }));
                              const filteredList = itemsWithOrig.filter(({ itm }) => {
                                const req = itm.qty_requested || 0;
                                const prev = itm.previously_dispatched || 0;
                                const curr = itm.qty_dispatched || 0;
                                const hasShortage = (req - prev) > 0;
                                const isFinished = prev >= req;
                                const isSelected = curr > 0;

                                if (tableTabFilter === "shortage") {
                                  if (!hasShortage && !isSelected) return false;
                                } else if (tableTabFilter === "selected") {
                                  if (!isSelected) return false;
                                } else if (tableTabFilter === "complete") {
                                  if (!isFinished) return false;
                                }

                                if (tableSearchQuery.trim()) {
                                  const q = tableSearchQuery.toLowerCase();
                                  const name = (itm.spare_part_name || "").toLowerCase();
                                  const pn = (itm.part_number || "").toLowerCase();
                                  return name.includes(q) || pn.includes(q);
                                }

                                return true;
                              }).sort((a, b) => {
                                const aCurr = a.itm.qty_dispatched || 0;
                                const bCurr = b.itm.qty_dispatched || 0;
                                if (aCurr > 0 && bCurr === 0) return -1;
                                if (bCurr > 0 && aCurr === 0) return 1;

                                const aRem = (a.itm.qty_requested || 0) - (a.itm.previously_dispatched || 0);
                                const bRem = (b.itm.qty_requested || 0) - (b.itm.previously_dispatched || 0);
                                if (aRem > 0 && bRem <= 0) return -1;
                                if (bRem > 0 && aRem <= 0) return 1;

                                return a.originalIndex - b.originalIndex;
                              });

                              return (
                                <div className="overflow-x-auto max-h-[460px] overflow-y-auto border border-slate-200 rounded-xl shadow-inner">
                                  <table className="w-full text-left text-[11px] border-collapse relative">
                                    <thead className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs border-b-2 border-slate-300 shadow-xs">
                                      <tr className="text-slate-700 font-mono text-[10px] uppercase tracking-wider">
                                        <th className="p-2.5 text-center w-12 font-black">Kirim?</th>
                                        <th className="p-2.5 font-black">Suku Cadang / Part No.</th>
                                        <th className="p-2.5 text-center w-14 font-black">Satuan</th>
                                        <th className="p-2.5 text-center w-20 font-black text-slate-700">Target TUG 10</th>
                                        <th className="p-2.5 text-center w-28 font-black text-slate-800 bg-slate-200/60">Pernah Dikirim (Tahap Lalu)</th>
                                        <th className="p-2.5 text-center w-36 font-black text-emerald-900 bg-emerald-100/60">QTY Kirim (Tahap Ini)</th>
                                        <th className="p-2.5 text-center w-24 font-black text-rose-900 bg-rose-50/50">Sisa Belum Kirim</th>
                                        <th className="p-2.5 text-right w-32 font-black text-slate-700">Harga Stn (IDR)</th>
                                        <th className="p-2.5 text-center w-28 font-black">Status Item</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-slate-800 font-sans">
                                      {filteredList.length === 0 ? (
                                        <tr>
                                          <td colSpan={9} className="p-8 text-center text-slate-500 font-medium">
                                            <div className="flex flex-col items-center justify-center gap-1.5">
                                              <ClipboardList className="w-8 h-8 text-slate-300" />
                                              <span>Tidak ada suku cadang pada kategori filter ini.</span>
                                              {tableSearchQuery && (
                                                <button
                                                  type="button"
                                                  onClick={() => setTableSearchQuery("")}
                                                  className="text-xs text-emerald-600 underline font-bold mt-1 cursor-pointer"
                                                >
                                                  Hapus Pencarian &quot;{tableSearchQuery}&quot;
                                                </button>
                                              )}
                                            </div>
                                          </td>
                                        </tr>
                                      ) : (
                                        filteredList.map(({ itm, originalIndex }) => {
                                          const prev = itm.previously_dispatched || 0;
                                          const req = itm.qty_requested || 0;
                                          const curr = itm.qty_dispatched || 0;
                                          const maxAvailable = Math.max(0, req - prev);
                                          const remaining = Math.max(0, req - prev - curr);
                                          const isAlreadyFinished = prev >= req;
                                          const isItemCompleteAfterThis = (prev + curr) >= req;
                                          const isSelectedForDispatch = curr > 0;

                                          return (
                                            <tr
                                              key={originalIndex}
                                              className={`transition-colors ${
                                                isSelectedForDispatch
                                                  ? "bg-emerald-50/50 hover:bg-emerald-50/70"
                                                  : isAlreadyFinished
                                                    ? "bg-slate-50/60 text-slate-500 hover:bg-slate-100/50 opacity-75"
                                                    : remaining === 0
                                                      ? "bg-emerald-50/20 hover:bg-emerald-50/40"
                                                      : "hover:bg-slate-50/80"
                                              }`}
                                            >
                                              {/* Checkbox Kirim Toggle */}
                                              <td className="p-2.5 text-center">
                                                {isAlreadyFinished ? (
                                                  <span className="text-emerald-600 text-xs font-bold" title="Barang ini sudah terkirim 100%">✓</span>
                                                ) : (
                                                  <input
                                                    type="checkbox"
                                                    checked={isSelectedForDispatch}
                                                    onChange={(e) => {
                                                      const willBeChecked = e.target.checked;
                                                      setDispatchItems(prevItems => prevItems.map((item, i) => {
                                                        if (i !== originalIndex) return item;
                                                        return {
                                                          ...item,
                                                          qty_dispatched: willBeChecked ? maxAvailable : 0
                                                        };
                                                      }));
                                                    }}
                                                    className="w-4 h-4 rounded text-emerald-600 border-slate-300 focus:ring-emerald-500 cursor-pointer"
                                                    title={isSelectedForDispatch ? "Hilangkan centang untuk membatalkan pengiriman barang ini" : "Centang untuk mengirim barang ini"}
                                                  />
                                                )}
                                              </td>

                                              {/* Suku Cadang & Part No */}
                                              <td className="p-2.5">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                  <span className={`font-bold ${isSelectedForDispatch ? "text-emerald-950 font-black" : isAlreadyFinished ? "text-slate-600" : "text-slate-900"}`}>
                                                    {itm.spare_part_name}
                                                  </span>
                                                  {isAlreadyFinished && (
                                                    <span className="text-[9px] bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded font-bold uppercase font-mono">
                                                      100% Selesai
                                                    </span>
                                                  )}
                                                  {isSelectedForDispatch && (
                                                    <span className="text-[9px] bg-emerald-100 text-emerald-800 border border-emerald-200 px-1.5 py-0.2 rounded font-bold uppercase font-mono">
                                                      Kirim {curr} {itm.unit}
                                                    </span>
                                                  )}
                                                </div>
                                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                                  {itm.part_number && itm.part_number !== "-" ? itm.part_number : "-"}
                                                </div>
                                              </td>

                                              <td className="p-2.5 text-center font-mono font-bold text-slate-600">{itm.unit}</td>
                                              <td className="p-2.5 text-center font-mono font-bold text-slate-800">{req}</td>

                                              {/* Pernah Dikirim (Tahap Lalu) */}
                                              <td className="p-2.5 text-center font-mono font-bold text-slate-600 bg-slate-50/60">
                                                {prev > 0 ? (
                                                  <div className="inline-flex flex-col items-center">
                                                    <span className="text-emerald-800 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded font-black text-xs">
                                                      {prev} {itm.unit}
                                                    </span>
                                                    <span className="text-[8.5px] text-slate-500 font-sans mt-0.5">
                                                      (Tahap Lalu)
                                                    </span>
                                                  </div>
                                                ) : (
                                                  <span className="text-slate-400 font-medium">0</span>
                                                )}
                                              </td>

                                              {/* QTY Kirim Tahap Ini */}
                                              <td className="p-2.5 text-center bg-emerald-50/30">
                                                {isAlreadyFinished ? (
                                                  <div className="flex items-center justify-center gap-1">
                                                    <span className="text-xs font-mono font-bold text-slate-400">0</span>
                                                    <span className="text-[9px] text-emerald-700 font-bold bg-emerald-100 px-1.5 py-0.5 rounded font-mono">
                                                      Lengkap
                                                    </span>
                                                  </div>
                                                ) : (
                                                  <div className="flex items-center justify-center gap-1">
                                                    <input
                                                      type="number"
                                                      min="0"
                                                      max={maxAvailable}
                                                      value={itm.qty_dispatched}
                                                      onChange={(e) => {
                                                        const rawVal = parseInt(e.target.value);
                                                        const parsedVal = isNaN(rawVal) ? 0 : rawVal;
                                                        const clampedVal = Math.min(maxAvailable, Math.max(0, parsedVal));
                                                        setDispatchItems(prevItems => prevItems.map((item, i) => i === originalIndex ? { ...item, qty_dispatched: clampedVal } : item));
                                                      }}
                                                      className={`w-16 bg-white border rounded p-1 text-center font-mono font-black text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-2xs ${
                                                        curr > 0 ? "border-emerald-500 text-emerald-900 bg-emerald-50/50 ring-1 ring-emerald-400" : "border-slate-300 text-slate-400"
                                                      }`}
                                                    />
                                                    <div className="flex flex-col gap-0.5">
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          setDispatchItems(prevItems => prevItems.map((item, i) => i === originalIndex ? { ...item, qty_dispatched: maxAvailable } : item));
                                                        }}
                                                        className="px-1.5 py-0.2 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded text-[8.5px] font-bold cursor-pointer font-mono"
                                                        title={`Isi maksimal sisa (${maxAvailable})`}
                                                      >
                                                        Max
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          setDispatchItems(prevItems => prevItems.map((item, i) => i === originalIndex ? { ...item, qty_dispatched: 0 } : item));
                                                        }}
                                                        className="px-1.5 py-0.2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded text-[8.5px] font-bold cursor-pointer font-mono"
                                                        title="Nolkan QTY kirim"
                                                      >
                                                        0
                                                      </button>
                                                    </div>
                                                  </div>
                                                )}
                                                {!isAlreadyFinished && (
                                                  <span className="text-[9px] text-slate-400 font-mono block mt-0.5">
                                                    Maks sisa: <strong className="text-slate-700">{maxAvailable}</strong>
                                                  </span>
                                                )}
                                              </td>

                                              {/* Sisa Belum Kirim */}
                                              <td className="p-2.5 text-center font-mono font-bold bg-rose-50/20">
                                                {remaining > 0 ? (
                                                  <span className="text-rose-700 bg-rose-100/80 px-2 py-0.5 rounded font-black text-xs">
                                                    {remaining}
                                                  </span>
                                                ) : (
                                                  <span className="text-emerald-700 font-black text-xs">0</span>
                                                )}
                                              </td>

                                              {/* Harga Satuan */}
                                              <td className="p-2.5">
                                                <div className="relative">
                                                  <span className="absolute left-1.5 top-1.5 text-[10px] text-slate-400 font-bold">Rp</span>
                                                  <input
                                                    type="number"
                                                    min="0"
                                                    value={itm.unit_price ?? 0}
                                                    onChange={(e) => {
                                                      const val = Math.max(0, parseInt(e.target.value) || 0);
                                                      setDispatchItems(prev => prev.map((item, i) => i === originalIndex ? { ...item, unit_price: val } : item));
                                                    }}
                                                    className="w-full bg-slate-50 border border-slate-200 rounded p-1 pl-6 text-xs font-bold font-mono text-right text-slate-800 focus:outline-none focus:border-emerald-500"
                                                  />
                                                </div>
                                              </td>

                                              {/* Status Item */}
                                              <td className="p-2.5 text-center">
                                                {isAlreadyFinished ? (
                                                  <span className="bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded text-[9.5px] font-bold font-mono">
                                                    ✓ Sudah Dikirim
                                                  </span>
                                                ) : isItemCompleteAfterThis ? (
                                                  <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded text-[9.5px] font-bold font-mono">
                                                    ✓ Lengkap
                                                  </span>
                                                ) : (
                                                  <span className="bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded text-[9.5px] font-bold font-mono">
                                                    ⚠️ Parsial ({remaining} {itm.unit})
                                                  </span>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                              );
                            })()}

                            {/* Live Dispatched Items Summary Banner */}
                            {(() => {
                              const selectedItems = dispatchItems
                                .map((itm, originalIndex) => ({ itm, originalIndex }))
                                .filter(({ itm }) => (itm.qty_dispatched || 0) > 0);
                              const totalQty = selectedItems.reduce((acc, { itm }) => acc + (Number(itm.qty_dispatched) || 0), 0);

                              if (selectedItems.length > 0) {
                                return (
                                  <div className="bg-emerald-50/90 border border-emerald-200 rounded-xl p-3 shadow-2xs space-y-2">
                                    <div className="flex items-center justify-between">
                                      <span className="text-xs font-black text-emerald-950 flex items-center gap-1.5 font-mono">
                                        <PackageCheck className="w-4 h-4 text-emerald-600" />
                                        RINGKASAN SUKU CADANG DIKIRIM PADA TAHAP INI ({selectedItems.length} Jenis &bull; Total {totalQty} Unit):
                                      </span>
                                      <span className="text-[10px] font-mono font-bold bg-emerald-200 text-emerald-900 px-2 py-0.5 rounded">
                                        Siap Terbit TUG 8
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-1">
                                      {selectedItems.map(({ itm, originalIndex }) => (
                                        <span
                                          key={originalIndex}
                                          className="inline-flex items-center gap-1.5 text-[11px] bg-white border border-emerald-300 text-emerald-950 font-bold px-2.5 py-1 rounded-lg shadow-2xs"
                                        >
                                          <span>{itm.spare_part_name}</span>
                                          <span className="bg-emerald-600 text-white font-mono text-[10px] px-1.5 py-0.2 rounded-full font-black">
                                            {itm.qty_dispatched} {itm.unit}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setDispatchItems(prev => prev.map((item, i) => i === originalIndex ? { ...item, qty_dispatched: 0 } : item));
                                            }}
                                            className="text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-full w-4 h-4 flex items-center justify-center cursor-pointer transition-colors"
                                            title="Batalkan pengiriman barang ini"
                                          >
                                            ×
                                          </button>
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex items-center gap-2.5 text-xs text-amber-900">
                                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                  <div>
                                    <span className="font-bold block text-amber-950">Belum ada suku cadang yang dipilih untuk dikirim pada tahap ini.</span>
                                    Silakan centang checkbox <strong>[Kirim?]</strong> atau isi nilai pada kolom <strong>QTY Kirim</strong> di tabel atas.
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Section 2: Detail Transporter & Expedisi */}
                <div className="border border-slate-200 p-4.5 rounded-xl space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-2 text-slate-800">
                      <Truck className="w-4 h-4 text-blue-600" />
                      <span className="text-xs font-black font-mono uppercase tracking-wider">
                        2. Informasi Pengiriman & Transporter
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded font-mono font-bold">
                      Opsional / Tidak Wajib
                    </span>
                  </div>

                  {/* Tanggal Transaksi / Pengiriman TUG 8 */}
                  <div className="bg-gradient-to-r from-blue-50/90 via-indigo-50/60 to-slate-50 border border-blue-200 p-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                    <div className="space-y-0.5">
                      <label className="text-xs font-black text-blue-950 uppercase tracking-wide flex items-center gap-1.5 font-sans">
                        <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
                        Tanggal Transaksi Pengiriman (TUG 8)
                        <span className="text-rose-500 font-bold">*</span>
                      </label>
                      <p className="text-[10px] text-slate-500 leading-tight">
                        Tentukan tanggal resmi keluar barang. Tanggal ini akan otomatis tercatat dan menyesuaikan pada <strong>Laporan Keluar Masuk</strong>, Kartu Mutasi Stok, serta Dokumen Surat Jalan.
                      </p>
                    </div>
                    <div className="shrink-0 w-full sm:w-56">
                      <input
                        type="date"
                        required
                        value={dispatchDate}
                        onChange={(e) => setDispatchDate(e.target.value)}
                        className="w-full bg-white border border-blue-300 rounded-lg text-xs px-3 py-2 font-mono font-bold text-slate-900 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="text-[10px] font-bold text-slate-550 uppercase block mb-1">
                        Nama Gudang Pengirim (Opsional)
                      </label>
                      <input
                        type="text"
                        value={wName}
                        onChange={(e) => setWName(e.target.value)}
                        placeholder="GUDANG UTAMA"
                        className="w-full bg-slate-50 border border-slate-250 rounded-md text-xs px-3 py-2 font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-550 uppercase block mb-1">
                        Alamat / Pelabuhan Tujuan (Opsional)
                      </label>
                      <input
                        type="text"
                        value={dDest}
                        onChange={(e) => setDDest(e.target.value)}
                        placeholder="Port Agent / Vessel Side"
                        className="w-full bg-slate-50 border border-slate-250 rounded-md text-xs px-3 py-2 font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-550 uppercase block mb-1">
                        Ekspedisi / Courier Name (Opsional)
                      </label>
                      <input
                        type="text"
                        value={cName}
                        onChange={(e) => setCName(e.target.value)}
                        placeholder="Internal Cargo / JNE / Vendor"
                        className="w-full bg-slate-50 border border-slate-250 rounded-md text-xs px-3 py-2 font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold text-slate-550 uppercase block mb-1">
                        No. Kendaraan / No. Resi Tracking (Opsional)
                      </label>
                      <input
                        type="text"
                        value={tNumber}
                        onChange={(e) => setTNumber(e.target.value)}
                        placeholder="B 9482 TQA"
                        className="w-full bg-slate-50 border border-slate-250 rounded-md text-xs px-3 py-2 font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-550 uppercase block mb-1">
                        Driver / PIC Transporter (Opsional)
                      </label>
                      <input
                        type="text"
                        value={dPic}
                        onChange={(e) => setDPic(e.target.value)}
                        placeholder="Ahmad Subarjo"
                        className="w-full bg-slate-50 border border-slate-250 rounded-md text-xs px-3 py-2 font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-550 uppercase block mb-1">
                      Catatan / Keterangan Tambahan (Opsional)
                    </label>
                    <textarea
                      value={notesText}
                      onChange={(e) => setNotesText(e.target.value)}
                      placeholder="Catatan pengiriman kargo, instruksi bongkar muat..."
                      rows={2}
                      className="w-full bg-slate-50 border border-slate-250 rounded-md text-xs px-3 py-2 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Section 3: Ringkasan Suku Cadang yang Akan Dikirim */}
                {dispatchSource === "tug5" && selectedTug5Id && (() => {
                  const selMR = requests.find(r => r.id === selectedTug5Id);
                  if (!selMR || !selMR.items || selMR.items.length === 0) return null;
                  
                  const hasIncompleteItems = selMR.items.some(
                    itm => itm.item_status === "Pending" || itm.item_status === "Returned"
                  );

                  return (
                    <div className="border border-slate-200 p-4.5 rounded-xl space-y-3">
                      <div className="flex items-center justify-between text-slate-800 border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-2">
                          <Box className="w-4 h-4 text-blue-600" />
                          <span className="text-xs font-black font-mono uppercase tracking-wider">
                            3. Ringkasan Material / Suku Cadang ({selMR.items.length} Item)
                          </span>
                        </div>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                          hasIncompleteItems 
                            ? "bg-amber-100 text-amber-800" 
                            : "bg-blue-100 text-blue-800"
                        }`}>
                          {hasIncompleteItems ? "Parsial (Incomplete)" : "Sinkron (Lengkap)"}
                        </span>
                      </div>

                      {hasIncompleteItems && (
                        <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 text-xs flex gap-2.5 leading-relaxed">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-bold block text-amber-900">Perhatian: Kargo Belum Lengkap!</span>
                            Beberapa item ditandai sebagai <span className="font-bold">Belum Datang</span> atau <span className="font-bold">Diretur</span> pada TUG 5. Hanya item "Sudah Datang" yang dikirimkan. Sisa barang akan ditinggal, dan status SPK <span className="font-mono font-bold text-slate-900">{selMR.work_order_ref || "NP"}</span> otomatis berubah menjadi <span className="bg-rose-100 text-rose-800 font-mono font-black px-1.5 py-0.5 rounded">INCOMPLETE</span>.
                          </div>
                        </div>
                      )}

                      <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                        {dispatchItems
                          .map((itm, idx) => ({ itm, idx }))
                          .sort((a, b) => (b.itm.qty_dispatched || 0) - (a.itm.qty_dispatched || 0))
                          .map(({ itm, idx }) => {
                          const isSent = (itm.qty_dispatched || 0) > 0;
                          return (
                            <div key={idx} className={`py-2.5 px-2 rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs transition-colors ${
                              isSent ? "bg-blue-50/40 hover:bg-blue-50/70" : "opacity-60 hover:opacity-100"
                            }`}>
                              <div className="flex-1">
                                <div className="flex items-center gap-2">
                                  <strong className={`block font-bold ${isSent ? "text-slate-900" : "text-slate-400 line-through font-medium"}`}>
                                    {itm.spare_part_name}
                                  </strong>
                                  {isSent ? (
                                    <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.2 rounded font-bold text-[9px] uppercase font-mono">
                                      Siap Dikirim ({itm.qty_dispatched} {itm.unit || "PCS"})
                                    </span>
                                  ) : (
                                    <span className="bg-slate-100 text-slate-600 border border-slate-200 px-1.5 py-0.2 rounded font-bold text-[9px] uppercase font-mono">
                                      Tidak Dikirim
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <span className="text-slate-400 font-mono text-[10px]">Part No: {itm.part_number} &bull; Unit: {itm.unit || "PCS"}</span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-4 text-right">
                                <div className="font-mono text-center bg-white border border-slate-200 p-1.5 rounded min-w-[90px] shadow-2xs">
                                  <span className="text-slate-400 text-[8px] block uppercase font-bold leading-none mb-1">QTY Kirim</span>
                                  <strong className={`font-extrabold text-xs ${isSent ? "text-blue-700" : "text-slate-450"}`}>
                                    {itm.qty_dispatched} / {itm.qty_requested} {itm.unit || "PCS"}
                                  </strong>
                                </div>

                                {/* INPUT HARGA SATUAN (HARGA STN) */}
                                <div className="w-36 text-left">
                                  <label className="text-[9px] text-slate-400 uppercase font-bold block mb-0.5">Harga Stn (IDR)</label>
                                  <div className="relative">
                                    <span className="absolute left-1.5 top-1.5 text-[10px] text-slate-400 font-bold font-sans">Rp</span>
                                    <input
                                      type="number"
                                      min="0"
                                      value={itm.unit_price}
                                      onChange={(e) => {
                                        const val = Math.max(0, parseInt(e.target.value) || 0);
                                        setDispatchItems(prev => prev.map((item, i) => i === idx ? { ...item, unit_price: val } : item));
                                      }}
                                      className="w-full bg-white border border-slate-250 rounded p-1 pl-6 text-xs font-bold font-mono text-right text-slate-800 focus:outline-none focus:border-blue-500"
                                    />
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

              </div>

              {/* Modal Footer */}
              <div className="bg-slate-50 border-t border-slate-200 px-6 py-4 flex justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 border border-slate-250 hover:bg-slate-100 text-slate-700 font-bold uppercase rounded text-xs cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    isLoading || 
                    (dispatchSource === "tug5" && (!selectedTug5Id || dispatchItems.every(i => (i.qty_dispatched || 0) === 0))) || 
                    (dispatchSource === "tug10" && (!selectedTug10Id || dispatchItems.every(i => (i.qty_dispatched || 0) === 0)))
                  }
                  className={`px-5 py-2.5 rounded-lg text-white text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer shadow-md ${
                    isLoading || 
                    (dispatchSource === "tug5" && (!selectedTug5Id || dispatchItems.every(i => (i.qty_dispatched || 0) === 0))) || 
                    (dispatchSource === "tug10" && (!selectedTug10Id || dispatchItems.every(i => (i.qty_dispatched || 0) === 0)))
                      ? "bg-slate-300 border-slate-300 cursor-not-allowed text-slate-500 shadow-none"
                      : dispatchSource === "tug10"
                        ? "bg-emerald-600 hover:bg-emerald-500 border border-emerald-700"
                        : "bg-blue-600 hover:bg-blue-500 border border-blue-700"
                  }`}
                >
                  {isLoading ? "Memproses..." : dispatchSource === "tug10" ? "Proses Transfer Antar Kapal" : "Simpan & Kirim Cargo"}
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

      {/* POPUP MODAL: RINCIAN PENGIRIMAN PARSIAL & PELACAKAN SISA SUKU CADANG */}
      {partialDetailModalItem && (() => {
        const fulfillment = getDetailedFulfillmentForDispatch(partialDetailModalItem);
        const { relatedDispatches, partsList, totalRequested, totalDispatched, totalRemaining, incompletePartsCount, allComplete, nextPhaseNumber } = fulfillment;
        const percentComplete = totalRequested > 0 ? Math.round((totalDispatched / totalRequested) * 100) : 100;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
            <div className="bg-white w-full max-w-5xl max-h-[92vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-200">
              
              {/* Modal Header */}
              <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 text-white px-6 py-4.5 flex items-center justify-between shrink-0 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
                    <Truck className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-black uppercase tracking-wider font-mono">
                        Pelacakan Pengiriman Parsial &amp; Sisa Suku Cadang (TUG 8)
                      </h3>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black font-mono uppercase ${
                        allComplete ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40" : "bg-amber-500/20 text-amber-300 border border-amber-400/40"
                      }`}>
                        {allComplete ? "✓ Lengkap 100%" : `⚠️ Parsial (${incompletePartsCount} Barang Masih Kurang)`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Ref Dokumen TUG 5: <span className="font-mono font-bold text-amber-300">[{partialDetailModalItem.request_reference || "N/A"}]</span> &bull; Kapal: <strong className="text-white">{partialDetailModalItem.vessel_name}</strong> {partialDetailModalItem.work_order_ref ? `• SPK: ${partialDetailModalItem.work_order_ref}` : ""}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPartialDetailModalItem(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-slate-50/50">

                {/* Summary KPI Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="text-[10px] font-mono uppercase text-slate-400 block font-bold">Total Target Diminta (SPK)</span>
                    <span className="text-lg font-black text-slate-900 font-mono mt-0.5 block">{totalRequested} <span className="text-xs font-normal text-slate-500">Unit</span></span>
                    <span className="text-[10px] text-slate-500 mt-0.5 block">{partsList.length} jenis suku cadang</span>
                  </div>
                  <div className="bg-white p-3.5 rounded-xl border border-blue-200 shadow-2xs bg-blue-50/20">
                    <span className="text-[10px] font-mono uppercase text-blue-700 block font-bold">Sudah Terkirim (Kumulatif)</span>
                    <span className="text-lg font-black text-blue-800 font-mono mt-0.5 block">{totalDispatched} <span className="text-xs font-normal text-blue-600">Unit</span></span>
                    <span className="text-[10px] text-blue-600 font-bold mt-0.5 block">{percentComplete}% terpenuhi</span>
                  </div>
                  <div className={`p-3.5 rounded-xl border shadow-2xs ${totalRemaining > 0 ? "bg-rose-50/50 border-rose-200" : "bg-emerald-50/50 border-emerald-200"}`}>
                    <span className={`text-[10px] font-mono uppercase block font-bold ${totalRemaining > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                      Sisa Belum Terkirim
                    </span>
                    <span className={`text-lg font-black font-mono mt-0.5 block ${totalRemaining > 0 ? "text-rose-800" : "text-emerald-800"}`}>
                      {totalRemaining} <span className="text-xs font-normal text-slate-500">Unit</span>
                    </span>
                    <span className={`text-[10px] font-bold mt-0.5 block ${totalRemaining > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                      {totalRemaining > 0 ? `⚠️ ${incompletePartsCount} jenis suku cadang kurang` : "✓ Semua item lengkap"}
                    </span>
                  </div>
                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="text-[10px] font-mono uppercase text-slate-400 block font-bold">Tahapan Pengiriman</span>
                    <span className="text-lg font-black text-purple-800 font-mono mt-0.5 block">{relatedDispatches.length}x <span className="text-xs font-normal text-slate-500">Pengiriman</span></span>
                    <span className="text-[10px] text-purple-700 font-bold mt-0.5 block">{allComplete ? "Selesai Penuh" : `Siap Tahap ${nextPhaseNumber}`}</span>
                  </div>
                </div>

                {/* Riwayat Pengiriman Tiap Tahap (Tahap 1, Tahap 2, dst) */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <History className="w-4 h-4 text-purple-600" />
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 font-mono">
                        Riwayat Pengiriman Bertahap ({relatedDispatches.length} Tahap)
                      </h4>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">
                      Total Terkirim: <strong className="text-slate-900">{totalDispatched}</strong> dari <strong className="text-slate-900">{totalRequested}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {relatedDispatches.map((d, idx) => {
                      const phaseNum = getDispatchPhaseInfo(d).phase || (idx + 1);
                      const isCurrent = d.id === partialDetailModalItem.id;
                      const qtyInThis = (d.items || []).reduce((sum, item) => sum + (item.qty_dispatched || 0), 0);
                      const dDate = d.dispatch_date ? new Date(d.dispatch_date).toLocaleDateString("id-ID") : "-";

                      return (
                        <div 
                          key={d.id}
                          className={`p-3 rounded-xl border transition-all ${
                            isCurrent 
                              ? "bg-amber-50/70 border-amber-300 ring-1 ring-amber-300" 
                              : "bg-slate-50/60 border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 mb-1.5">
                            <span className="font-mono font-black text-xs px-2 py-0.5 rounded bg-purple-100 text-purple-900 border border-purple-200">
                              Tahap {phaseNum}
                            </span>
                            <span className={`text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded ${
                              d.is_partial || d.status === "DISPATCHED_PARTIAL" 
                                ? "bg-amber-100 text-amber-800" 
                                : "bg-emerald-100 text-emerald-800"
                            }`}>
                              {d.is_partial || d.status === "DISPATCHED_PARTIAL" ? "Parsial" : "Lengkap"}
                            </span>
                          </div>
                          <div className="text-xs font-mono font-black text-slate-900 truncate">
                            {d.tug8_number || d.bon_pengeluaran_number || d.dispatch_number || d.id}
                          </div>
                          <div className="text-[10.5px] text-slate-500 mt-1 flex flex-col gap-0.5">
                            <span>Tgl: <strong className="text-slate-700">{dDate}</strong></span>
                            <span>Kurir: <strong className="text-slate-700">{d.courier_name || "Internal Cargo"}</strong> {d.driver_pic ? `(${d.driver_pic})` : ""}</span>
                            <span className="text-blue-800 font-bold font-mono mt-0.5">
                              Dikirim: {qtyInThis} Unit ({d.items?.length || 0} item)
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Tabel Rincian Tiap Suku Cadang & Pelacakan Sisa */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
                  <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <Box className="w-4 h-4 text-blue-600" />
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 font-mono">
                        Rincian Suku Cadang: Kirim Tahap demi Tahap &amp; Sisa yang Belum Terkirim
                      </h4>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-[10.5px] text-slate-500">
                        Keterangan: <span className="text-rose-600 font-bold">Warna Merah</span> = Suku cadang masih kurang / belum dikirim
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto max-h-96 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-100/80 text-[10px] font-mono font-extrabold text-slate-600 uppercase border-b border-slate-200 sticky top-0 z-10">
                        <tr>
                          <th className="p-2.5 text-center w-10">No</th>
                          <th className="p-2.5">Suku Cadang / Part Number</th>
                          <th className="p-2.5 text-center w-16">Unit</th>
                          <th className="p-2.5 text-center w-24 bg-slate-200/50">Target SPK</th>
                          {relatedDispatches.map((d, idx) => (
                            <th key={d.id} className="p-2.5 text-center w-24 text-purple-900 bg-purple-50/80 border-l border-purple-100">
                              Tahap {getDispatchPhaseInfo(d).phase || (idx + 1)}
                            </th>
                          ))}
                          <th className="p-2.5 text-center w-28 text-blue-900 bg-blue-50/80 border-l border-blue-100">Total Terkirim</th>
                          <th className="p-2.5 text-center w-28 text-rose-900 bg-rose-50/80 border-l border-rose-100">SISA BELUM KIRIM</th>
                          <th className="p-2.5 text-center w-28">Status Item</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-800">
                        {partsList.map((part, pIdx) => {
                          const hasRemaining = part.remaining_qty > 0;

                          return (
                            <tr 
                              key={pIdx} 
                              className={`hover:bg-slate-50/80 transition-colors ${
                                hasRemaining ? "bg-amber-50/20" : ""
                              }`}
                            >
                              <td className="p-2.5 text-center font-mono text-slate-400 font-bold">{pIdx + 1}</td>
                              <td className="p-2.5">
                                <div className="font-bold text-slate-900">{part.part_name}</div>
                                <div className="text-[10px] text-slate-400 font-mono">{part.part_number}</div>
                              </td>
                              <td className="p-2.5 text-center font-mono font-bold text-slate-500">{part.unit}</td>
                              <td className="p-2.5 text-center font-mono font-black bg-slate-50">{part.qty_requested}</td>
                              {relatedDispatches.map((d, phaseIdx) => {
                                const sentInPhase = part.phases[phaseIdx] || 0;
                                return (
                                  <td key={d.id} className="p-2.5 text-center font-mono font-bold border-l border-slate-100 text-purple-900">
                                    {sentInPhase > 0 ? (
                                      <span className="bg-purple-100 text-purple-900 px-1.5 py-0.5 rounded font-black">{sentInPhase}</span>
                                    ) : (
                                      <span className="text-slate-300">-</span>
                                    )}
                                  </td>
                                );
                              })}
                              <td className="p-2.5 text-center font-mono font-black text-blue-800 bg-blue-50/30 border-l border-blue-100">
                                {part.total_dispatched}
                              </td>
                              <td className="p-2.5 text-center font-mono font-black border-l border-rose-100 bg-rose-50/30">
                                {hasRemaining ? (
                                  <span className="bg-rose-100 text-rose-800 px-2 py-0.5 rounded border border-rose-200 font-black">
                                    Kurang {part.remaining_qty}
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-bold">0</span>
                                )}
                              </td>
                              <td className="p-2.5 text-center">
                                {part.is_complete ? (
                                  <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded text-[9.5px] font-bold">✓ Lengkap</span>
                                ) : (
                                  <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded text-[9.5px] font-bold">⚠️ Kurang</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

              </div>

              {/* Modal Footer */}
              <div className="bg-slate-50 border-t border-slate-200 px-6 py-4 flex items-center justify-between shrink-0">
                <div>
                  {!allComplete ? (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Masih ada <strong>{incompletePartsCount} jenis suku cadang</strong> (total sisa: <strong>{totalRemaining} unit</strong>) yang belum dikirim.</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                      <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Seluruh suku cadang telah 100% lengkap dikirim via {relatedDispatches.length} tahapan pengiriman.</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPartialDetailModalItem(null)}
                    className="px-4 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold uppercase rounded-lg text-xs cursor-pointer transition-colors"
                  >
                    Tutup
                  </button>

                  {!allComplete && (
                    <button
                      type="button"
                      onClick={() => {
                        const itemToFollowup = partialDetailModalItem;
                        setPartialDetailModalItem(null);
                        handleOpenFollowupDispatch(itemToFollowup);
                      }}
                      className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-bold uppercase text-xs rounded-lg shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer active:scale-95"
                    >
                      <Truck className="w-4 h-4" />
                      <span>Kirim Susulan Sekarang (Tahap ke-{nextPhaseNumber})</span>
                    </button>
                  )}
                </div>
              </div>

            </div>
          </div>
        );
      })()}

      {/* Portal Actions Menu for Outbound Dispatch (TUG 8) */}
      {activeActionId && actionMenuCoords && activeDispatchItem && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[9999] pointer-events-auto">
          {/* Transparent Backdrop to close on click outside */}
          <div 
            className="fixed inset-0 z-10 bg-transparent" 
            onClick={(e) => {
              e.stopPropagation();
              setActiveActionId(null);
              setActionMenuCoords(null);
            }}
          />
          
          {/* Floating Action Menu Container */}
          <div 
            style={{
              position: "fixed",
              right: `${actionMenuCoords.right}px`,
              top: actionMenuCoords.top !== undefined ? `${actionMenuCoords.top}px` : undefined,
              bottom: actionMenuCoords.bottom !== undefined ? `${actionMenuCoords.bottom}px` : undefined,
              maxHeight: `${actionMenuCoords.maxHeight}px`,
              width: "340px"
            }}
            className={`z-20 overflow-y-auto overscroll-contain bg-white border border-slate-200 rounded-2xl shadow-2xl text-left p-2 animate-in fade-in ${
              actionMenuCoords.openUpwards ? "slide-in-from-bottom-2" : "slide-in-from-top-2"
            } duration-150 ring-1 ring-slate-900/15 text-slate-700 divide-y divide-slate-100 scrollbar-thin`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Info */}
            <div className="p-2.5 bg-gradient-to-r from-slate-900 to-slate-800 rounded-xl text-white mb-1.5 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9.5px] font-mono font-bold text-slate-400 uppercase tracking-wider">TUG 8 Dispatch</span>
                <span className="text-[9px] font-mono font-extrabold px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-400/30 truncate max-w-[120px]">
                  {activeDispatchItem.status}
                </span>
              </div>
              <div className="font-mono text-xs font-black text-rose-300 truncate mt-1">
                {activeDispatchItem.tug8_number || activeDispatchItem.bon_pengeluaran_number || activeDispatchItem.id}
              </div>
              <div className="text-[11px] text-slate-300 font-bold truncate mt-0.5 flex items-center gap-1">
                <span>⚓</span> {activeDispatchItem.vessel_name}
              </div>
            </div>

            {/* SECTION 1: PERSETUJUAN & TTD DIGITAL (2x2 Grid) */}
            <div className="py-1.5 space-y-1">
              <div className="px-1 text-[9px] font-mono font-black uppercase tracking-widest text-slate-400 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  Approval 4 Tahap
                </span>
                <span className="text-[8.5px] text-slate-400 font-mono">Aldi/Alfin/Emir/Sumbono</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {/* 1. ALDI HIDAYAT (PETUGAS GUDANG) */}
                {activeDispatchItem.aldi_signed ? (
                  <div className="px-2 py-1.5 bg-emerald-50 border border-emerald-200/80 rounded-lg flex items-center justify-between text-[10.5px]">
                    <div className="truncate">
                      <div className="font-bold text-emerald-950 truncate leading-none">Aldi H.</div>
                      <div className="text-[8.5px] text-emerald-700 font-mono mt-0.5">Petugas Gudang</div>
                    </div>
                    <span className="text-[8.5px] font-mono font-black text-emerald-700 bg-emerald-100 px-1 py-0.5 rounded shrink-0">✓ ACC</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const dspId = activeDispatchItem.id;
                      setActiveActionId(null);
                      setActionMenuCoords(null);
                      const now = new Date().toISOString();
                      if (onUpdateDispatch) {
                        await onUpdateDispatch(dspId, {
                          aldi_signed: true,
                          aldi_signed_at: now,
                          aldi_signature_url: ALDI_SIGNATURE_URL
                        });
                      }
                    }}
                    className="px-2 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 rounded-lg flex items-center justify-between text-[10.5px] font-bold cursor-pointer transition-colors text-left"
                    title="Beri Tanda Tangan Digital Petugas Gudang (Aldi Hidayat)"
                  >
                    <div className="truncate">
                      <div className="font-bold truncate leading-none">Aldi H.</div>
                      <div className="text-[8.5px] text-teal-700 font-mono mt-0.5">Petugas Gudang</div>
                    </div>
                    <span className="text-[8.5px] font-mono bg-teal-200 text-teal-900 px-1.5 py-0.5 rounded font-black shrink-0">TTD</span>
                  </button>
                )}

                {/* 2. MAGHFUR MUHAMMAD ALFIN (KEPALA GUDANG) */}
                {activeDispatchItem.alfin_signed ? (
                  <div className="px-2 py-1.5 bg-emerald-50 border border-emerald-200/80 rounded-lg flex items-center justify-between text-[10.5px]">
                    <div className="truncate">
                      <div className="font-bold text-emerald-950 truncate leading-none">M. Alfin</div>
                      <div className="text-[8.5px] text-emerald-700 font-mono mt-0.5">Kepala Gudang</div>
                    </div>
                    <span className="text-[8.5px] font-mono font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded shrink-0">✓ ACC</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const dspId = activeDispatchItem.id;
                      setActiveActionId(null);
                      setActionMenuCoords(null);
                      const now = new Date().toISOString();
                      if (onUpdateDispatch) {
                        await onUpdateDispatch(dspId, {
                          alfin_signed: true,
                          alfin_signed_at: now,
                          alfin_signature_url: ALFIN_SIGNATURE_URL
                        });
                      }
                    }}
                    className="px-2 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 rounded-lg flex items-center justify-between text-[10.5px] font-bold cursor-pointer transition-colors text-left"
                    title="Beri Tanda Tangan Digital Kepala Gudang (Maghfur Muhammad Alfin)"
                  >
                    <div className="truncate">
                      <div className="font-bold truncate leading-none">M. Alfin</div>
                      <div className="text-[8.5px] text-emerald-700 font-mono mt-0.5">Kepala Gudang</div>
                    </div>
                    <span className="text-[8.5px] font-mono bg-emerald-200 text-emerald-900 px-1.5 py-0.5 rounded font-black shrink-0">TTD</span>
                  </button>
                )}

                {/* 3. MOHAMAT EMIR FERDIAN (MANAGER LOGISTIK) */}
                {activeDispatchItem.emir_signed ? (
                  <div className="px-2 py-1.5 bg-emerald-50 border border-emerald-200/80 rounded-lg flex items-center justify-between text-[10.5px]">
                    <div className="truncate">
                      <div className="font-bold text-emerald-950 truncate leading-none">Emir F.</div>
                      <div className="text-[8.5px] text-emerald-700 font-mono mt-0.5">Manager Logistik</div>
                    </div>
                    <span className="text-[8.5px] font-mono font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded shrink-0">✓ ACC</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const dspId = activeDispatchItem.id;
                      setActiveActionId(null);
                      setActionMenuCoords(null);
                      const now = new Date().toISOString();
                      if (onUpdateDispatch) {
                        await onUpdateDispatch(dspId, {
                          emir_signed: true,
                          emir_signed_at: now,
                          emir_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=EmirFerdian"
                        });
                      }
                    }}
                    className="px-2 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg flex items-center justify-between text-[10.5px] font-bold cursor-pointer transition-colors text-left"
                    title="Beri Tanda Tangan Digital Manager Logistik (Mohamat Emir Ferdian)"
                  >
                    <div className="truncate">
                      <div className="font-bold truncate leading-none">Emir F.</div>
                      <div className="text-[8.5px] text-amber-700 font-mono mt-0.5">Manager Logistik</div>
                    </div>
                    <span className="text-[8.5px] font-mono bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded font-black shrink-0">TTD</span>
                  </button>
                )}

                {/* 4. SUMBONO (VP RENDALHAR) */}
                {activeDispatchItem.sumbono_signed ? (
                  <div className="px-2 py-1.5 bg-emerald-50 border border-emerald-200/80 rounded-lg flex items-center justify-between text-[10.5px]">
                    <div className="truncate">
                      <div className="font-bold text-emerald-950 truncate leading-none">Sumbono</div>
                      <div className="text-[8.5px] text-emerald-700 font-mono mt-0.5">VP Rendalhar</div>
                    </div>
                    <span className="text-[8.5px] font-mono font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded shrink-0">✓ ACC</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const dspId = activeDispatchItem.id;
                      setActiveActionId(null);
                      setActionMenuCoords(null);
                      const now = new Date().toISOString();
                      if (onUpdateDispatch) {
                        await onUpdateDispatch(dspId, {
                          sumbono_signed: true,
                          sumbono_signed_at: now,
                          sumbono_signature_url: "https://api.dicebear.com/7.x/initials/svg?seed=Sumbono",
                          status: DispatchStatus.DELIVERED
                        });
                      }
                    }}
                    className="px-2 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-lg flex items-center justify-between text-[10.5px] font-bold cursor-pointer transition-colors text-left"
                    title="Beri Tanda Tangan Digital VP Rendalhar (Sumbono)"
                  >
                    <div className="truncate">
                      <div className="font-bold truncate leading-none">Sumbono</div>
                      <div className="text-[8.5px] text-indigo-700 font-mono mt-0.5">VP Rendalhar</div>
                    </div>
                    <span className="text-[8.5px] font-mono bg-indigo-200 text-indigo-900 px-1.5 py-0.5 rounded font-black shrink-0">TTD</span>
                  </button>
                )}
              </div>
            </div>

            {/* SECTION 2: DOKUMEN & OPERASIONAL */}
            <div className="py-1.5 space-y-0.5">
              <div className="px-2 py-1 text-[9px] font-mono font-black uppercase tracking-widest text-slate-400">
                Operasional
              </div>

              {/* Quick Actions for Partial Multi-Shipment */}
              {(activeDispatchItem.is_partial || activeDispatchItem.status === "DISPATCHED_PARTIAL") && (() => {
                const pInfo = getDispatchPhaseInfo(activeDispatchItem);
                return (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const target = activeDispatchItem;
                      setActiveActionId(null);
                      setActionMenuCoords(null);
                      handleOpenFollowupDispatch(target);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 rounded-lg border border-amber-200 flex items-center gap-2 cursor-pointer transition-colors text-left"
                  >
                    <Truck className="w-3.5 h-3.5 text-amber-600" />
                    <span>Kirim Susulan (Tahap {pInfo.phase + 1})</span>
                  </button>
                );
              })()}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const target = activeDispatchItem;
                  setActiveActionId(null);
                  setActionMenuCoords(null);
                  setPartialDetailModalItem(target);
                }}
                className="w-full px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 text-slate-800 rounded-lg flex items-center gap-2 cursor-pointer transition-colors text-left"
              >
                <History className="w-3.5 h-3.5 text-purple-600" />
                <span>Rincian Parsial &amp; Sisa Barang</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const target = activeDispatchItem;
                  setActiveActionId(null);
                  setActionMenuCoords(null);
                  handleOpenUpdateModal(target);
                }}
                className="w-full px-2.5 py-2 text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 rounded-lg border border-blue-200/80 flex items-center gap-2 cursor-pointer transition-colors text-left shadow-2xs"
              >
                {role !== UserRole.VESSEL_CREW && role !== UserRole.VIEWER ? (
                  <>
                    <Edit3 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <div className="flex flex-col">
                      <span>Edit Data Pengiriman (TUG 8)</span>
                      <span className="text-[9px] font-normal text-blue-600/80">Koreksi barang, qty, kapal, driver &amp; tanggal</span>
                    </div>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                    <span>Lihat Detail Dispatch</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const target = activeDispatchItem;
                  setActiveActionId(null);
                  setActionMenuCoords(null);
                  onPreviewDocument("bon", target);
                }}
                className="w-full px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 text-rose-700 rounded-lg flex items-center gap-2 cursor-pointer transition-colors text-left"
              >
                <Printer className="w-3.5 h-3.5 text-rose-500" />
                <span>Cetak TUG 8 Note (PDF)</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const target = activeDispatchItem;
                  setActiveActionId(null);
                  setActionMenuCoords(null);
                  onPreviewDocument("surat_jalan", target);
                }}
                className="w-full px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 text-emerald-700 flex items-center gap-2 cursor-pointer transition-colors text-left"
              >
                <Printer className="w-3.5 h-3.5 text-emerald-500" />
                <span>Cetak Surat Jalan (PDF)</span>
              </button>
            </div>

            {/* SECTION 3: HAPUS DATA */}
            {onDeleteDispatch && role !== UserRole.VIEWER && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const target = activeDispatchItem;
                    setActiveActionId(null);
                    setActionMenuCoords(null);
                    const docName = target.tug8_number || target.bon_pengeluaran_number || target.id;
                    if (window.confirm(`Apakah Anda yakin ingin menghapus data Pengeluaran Barang TUG 8 [${docName}]?`)) {
                      try {
                        await onDeleteDispatch(target.id);
                        alert(`Data TUG 8 [${docName}] berhasil dihapus.`);
                      } catch (err: any) {
                        alert(`Gagal menghapus data: ${err?.message || err}`);
                      }
                    }
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-medium hover:bg-rose-50 text-rose-600 rounded-lg flex items-center gap-2 cursor-pointer transition-colors text-left"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                  <span>Hapus Data TUG 8</span>
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
