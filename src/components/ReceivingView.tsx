/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { 
  FileText, 
  Search, 
  CheckCircle2, 
  AlertOctagon, 
  X, 
  ShieldAlert, 
  Eye, 
  Camera, 
  Truck,
  ArrowDownLeft,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Trash2,
  ClipboardCheck,
  Check,
  AlertTriangle,
  Boxes,
  FileCheck,
  ListFilter,
  Info,
  Clock,
  History,
  Calendar,
  UserCheck,
  RefreshCw,
  BadgeCheck,
  Plus,
  UploadCloud,
  ImageIcon,
  Sparkles,
  Maximize2,
  Building2,
  Tag,
  Download,
  Pencil,
  Edit3,
  Save,
  Ship,
  ChevronDown,
  SlidersHorizontal,
  Barcode,
  Printer,
  Scissors,
  QrCode
} from "lucide-react";
import QRCode from "react-qr-code";
import { InboundReceiving, ReceivingStatus, SparePart, UserRole, SPKWorkOrder, WarehouseLocation, Vessel, User, normalizeUserRole, Vendor } from "../types.js";
import { demoSPKs } from "../demoSeedData.js";
import { api } from "../api.js";
import { supabase } from "../supabaseClient.js";
import { BarcodeGraphic, getPublicSparePartUrl } from "./SparePartCatalogView.js";

export const FLEET_VESSELS = [
  "MV. KARTINI BARUNA",
  "MV. ARIMBI BARUNA",
  "MV. MALAHAYATI BARUNA",
  "MV. MEUTIA BARUNA",
  "MV. SARTIKA BARUNA",
  "MV. INTAN BARUNA",
  "MV. KENCANA BARUNA",
  "MV. LATIFAH BARUNA",
  "MV. WALIDAH BARUNA",
  "MV. MARTHA BARUNA",
  "MV. JAYANTI BARUNA",
  "MV. ZALECHA BARUNA",
  "MV. SRIKANDI BARUNA 2202",
  "MV. SRIKANDI BARUNA 2204",
  "MV. SRIKANDI BARUNA 2205",
  "Gudang Logistik / Stok Cadangan (Non-Kapal)",
  "MV. RASUNA BARUNA"
];

interface ReceivingViewProps {
  receivingList: InboundReceiving[];
  parts: SparePart[];
  spkList?: SPKWorkOrder[];
  locations?: WarehouseLocation[];
  vendors?: Vendor[];
  vessels?: Vessel[];
  role: UserRole;
  currentUser?: User | null;
  onAddReceiving: (rec: Partial<InboundReceiving>) => Promise<any>;
  onAddPart?: (partData: Partial<SparePart>) => Promise<any>;
  onUpdatePart?: (id: string, partData: Partial<SparePart>) => Promise<any>;
  onAddVendor?: (vData: Partial<Vendor>) => Promise<any>;
  onBatchUpsertParts?: (partsData: Partial<SparePart>[]) => Promise<any>;
  onVerifyReceiving: (id: string, update: Partial<InboundReceiving> | any) => Promise<any>;
  onPreviewDocument: (rec: InboundReceiving) => void;
  onDeleteReceiving?: (id: string) => Promise<any>;
}

export default function ReceivingView({
  receivingList,
  parts,
  spkList,
  locations = [],
  vendors = [],
  vessels,
  role,
  currentUser,
  onAddReceiving,
  onAddPart,
  onUpdatePart,
  onAddVendor,
  onBatchUpsertParts,
  onVerifyReceiving,
  onPreviewDocument,
  onDeleteReceiving
}: ReceivingViewProps) {
  const [search, setSearch] = useState("");
  const [datePreset, setDatePreset] = useState<string>("ALL"); // "ALL" | "YYYY-MM" | "CUSTOM"
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [activeActionId, setActiveActionId] = useState<string | null>(null);

  // Memoize receiving warehouse locations ensuring WH-MERAK is at index 0 and always available
  const receivingLocations = useMemo(() => {
    const list = [...(locations || [])];
    const merakIdx = list.findIndex(l => l.id === "loc-wh-merak" || l.code === "WH-MERAK");
    if (merakIdx === -1) {
      list.unshift({
        id: "loc-wh-merak",
        code: "WH-MERAK",
        warehouse: "WAREHOUSE MERAK",
        zone: "Gudang Utama Pelabuhan Merak",
        rack: "Merak Rack A",
        shelf: "Level 1",
        bin: "MRK-01"
      });
    } else if (merakIdx > 0) {
      const [merakLoc] = list.splice(merakIdx, 1);
      list.unshift(merakLoc);
    }
    return list;
  }, [locations]);
  
  // Extract all available months dynamically from receivingList
  const availableMonths = useMemo(() => {
    const monthMap = new Map<string, number>();
    (receivingList || []).forEach(r => {
      if (!r) return;
      const d = (r.received_date || (r as any).completion_date || (r as any).created_at || "").trim();
      if (d.length >= 7) {
        const ym = d.substring(0, 7); // "YYYY-MM"
        if (/^\d{4}-\d{2}/.test(ym)) {
          monthMap.set(ym, (monthMap.get(ym) || 0) + 1);
        }
      }
    });
    return Array.from(monthMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [receivingList]);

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

  // Inbound Pagination states
  const [recPage, setRecPage] = useState(1);
  const [recPerPage, setRecPerPage] = useState<number>(10);

  // Selected receiving IDs state for Bulk Delete Checklist
  const [selectedRecIds, setSelectedRecIds] = useState<string[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState<boolean>(false);

  useEffect(() => {
    setRecPage(1);
    setSelectedRecIds([]);
  }, [search, datePreset, startDate, endDate]);

  const [activeReceiving, setActiveReceiving] = useState<InboundReceiving | null>(null);
  const [isNewRecOpen, setIsNewRecOpen] = useState(false);
  const [receivingSourceMode, setReceivingSourceMode] = useState<"spk" | "manual">("spk");

  // SPK List fallback
  const availableSpks = (spkList && spkList.length > 0) ? spkList : demoSPKs;
  const vesselOptions = React.useMemo(() => {
    // Single source of truth from master vessels database
    const masterList = (vessels && vessels.length > 0)
      ? vessels.map(v => v.name.trim())
      : FLEET_VESSELS;

    const cleanList = masterList
      .filter(name => Boolean(name && name.trim()))
      .map(n => n.startsWith("Gudang") ? n : n.toUpperCase());

    // Ensure MV. ARIMBI BARUNA is always included
    if (!cleanList.includes("MV. ARIMBI BARUNA")) {
      cleanList.splice(1, 0, "MV. ARIMBI BARUNA");
    }

    return Array.from(new Set(cleanList));
  }, [vessels]);
  const [selectedSpkNumber, setSelectedSpkNumber] = useState<string>("");
  const [deliveryNoteNum, setDeliveryNoteNum] = useState<string>("");
  const [spkReceivedDate, setSpkReceivedDate] = useState<string>(() => new Date().toISOString().split("T")[0]);
  const [spkItemsCheck, setSpkItemsCheck] = useState<Array<{
    spare_part_id: string;
    spare_part_name: string;
    part_number: string;
    unit: string;
    qty_spk: number;
    qty_received: number;
    item_matched: "Sesuai" | "Tidak Sesuai";
    keeper_notes: string;
  }>>([]);
  const [keeperOverallNotes, setKeeperOverallNotes] = useState<string>("");

  // Auto populate SPK items when SPK selection changes
  useEffect(() => {
    if (selectedSpkNumber) {
      const spk = availableSpks.find(s => s && s.spk_number === selectedSpkNumber);
      if (spk) {
        const extracted: any[] = [];
        if (Array.isArray(spk.vessels)) {
          spk.vessels.forEach(v => {
            (v?.items || []).forEach(itm => {
              extracted.push({
                spare_part_id: itm.spare_part_id || `spk-item-${Math.random().toString(36).substring(7)}`,
                spare_part_name: itm.spare_part_name || "Sparepart",
                part_number: itm.part_number || "-",
                unit: itm.unit || "PCS",
                qty_spk: itm.qty_to_pick || 1,
                qty_received: itm.qty_to_pick || 1,
                item_matched: "Sesuai",
                keeper_notes: ""
              });
            });
          });
        } else if ((spk as any).items && Array.isArray((spk as any).items)) {
          (spk as any).items.forEach((itm: any) => {
            extracted.push({
              spare_part_id: itm.spare_part_id || `spk-item-${Math.random().toString(36).substring(7)}`,
              spare_part_name: itm.spare_part_name || itm.part_name || "Sparepart",
              part_number: itm.part_number || "-",
              unit: itm.unit || "PCS",
              qty_spk: itm.qty_to_pick || itm.qty_requested || 1,
              qty_received: itm.qty_to_pick || itm.qty_requested || 1,
              item_matched: "Sesuai",
              keeper_notes: ""
            });
          });
        }
        setSpkItemsCheck(extracted);
      }
    } else {
      setSpkItemsCheck([]);
    }
  }, [selectedSpkNumber]);

  // Verification state in detail modal
  const [verificationItems, setVerificationItems] = useState<any[]>([]);
  const [overallStatus, setOverallStatus] = useState<ReceivingStatus>(ReceivingStatus.ACCEPTED);
  const [overallRejectReason, setOverallRejectReason] = useState("");
  const [returnNoteNum, setReturnNoteNum] = useState("");
  const [photoUploaded, setPhotoUploaded] = useState(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState("");
  const [detailKeeperNotes, setDetailKeeperNotes] = useState("");

  // Audit log & Resolve state
  const [detailTab, setDetailTab] = useState<"items" | "logs">("items");
  const [isResolveModalOpen, setIsResolveModalOpen] = useState(false);
  const [resolveCompletionDate, setResolveCompletionDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [resolveNotes, setResolveNotes] = useState("Barang susulan/pengganti telah diterima secara fisik dan diperiksa LENGKAP & SESUAI oleh Penjaga Gudang.");
  const [resolveConfirmed, setResolveConfirmed] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);

  // Resize canvas to match container & load existing signature
  useEffect(() => {
    if (activeReceiving && canvasRef.current && detailTab === "items") {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0) {
        canvas.width = rect.width;
        canvas.height = Math.max(140, rect.height);
      } else {
        canvas.width = 600;
        canvas.height = 140;
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const sigUrl = signatureDataUrl || activeReceiving.signature_data_url || (activeReceiving as any).signature_data_url;
      if (sigUrl) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        };
        img.src = sigUrl;
      }
    }
  }, [activeReceiving, detailTab]);

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    
    ctx.strokeStyle = "#1e3a8a"; // Dark navy blue signature ink
    ctx.lineWidth = 3.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);

    let clientX, clientY;
    if ("touches" in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;

    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);

    let clientX, clientY;
    if ("touches" in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const dataUrl = canvas.toDataURL("image/png");
      setSignatureDataUrl(dataUrl);
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureDataUrl("");
  };

  // Sync batch parts to Catalog Sparepart & Local Master in one optimized run
  const syncBatchPartsToCatalog = (partsList: {
    id: string;
    part_name: string;
    part_number: string;
    sku?: string;
    barcode?: string;
    unit?: string;
    category?: string;
    location_id?: string;
    current_stock?: number;
    description?: string;
    maker?: string;
    vessel_compatibility?: string;
  }[]) => {
    if (!partsList || partsList.length === 0) return;
    try {
      // 1. Load caches once
      let cache: Record<string, string> = {};
      try {
        const cacheSaved = localStorage.getItem("wms_part_barcode_cache");
        if (cacheSaved) cache = JSON.parse(cacheSaved);
      } catch (e) {}

      let localList: any[] = [];
      try {
        const partsSaved = localStorage.getItem("wms_local_spare_parts");
        if (partsSaved) {
          const parsed = JSON.parse(partsSaved);
          if (Array.isArray(parsed)) localList = parsed;
        }
      } catch (e) {}

      let currentCatalog: any[] = [];
      try {
        const saved = localStorage.getItem("spare_part_catalog_data");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) currentCatalog = parsed;
        }
      } catch (e) {}

      for (const part of partsList) {
        if (!part) continue;
        const generatedBarcode = part.barcode || cache[part.id] || `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
        if (part.id) {
          cache[part.id] = generatedBarcode;
        }

        const pnKey = (part.part_number || "").trim().toLowerCase();
        const hasDistinctPn = Boolean(pnKey && pnKey !== "-" && pnKey !== "pn-generic");
        const nameKey = (part.part_name || "").trim().toLowerCase();
        const idKey = (part.id || "").trim();

        // 2. Upsert to localList
        const matchIdx = localList.findIndex((p: any) => {
          if (!p) return false;
          if (idKey && p.id === idKey) return true;
          const pPn = (p.part_number || "").trim().toLowerCase();
          if (hasDistinctPn && pPn && pPn !== "-" && pPn === pnKey) return true;
          if (!hasDistinctPn && nameKey && p.part_name && p.part_name.trim().toLowerCase() === nameKey) return true;
          return false;
        });

        const finalStock = part.current_stock !== undefined ? Number(part.current_stock) : 0;
        const newPartObj = {
          id: part.id,
          part_name: part.part_name,
          part_number: part.part_number || "-",
          sku: part.sku || `SKU-${(part.part_number || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`,
          barcode: generatedBarcode,
          unit: part.unit || "PCS",
          category: part.category || "General Spares",
          location_id: part.location_id || "loc-wh-merak",
          description: part.description || `${part.part_name} — Suku cadang terdaftar dari Inbound Gudang.`,
          maker: part.maker || "OEM / Supplier",
          current_stock: finalStock,
          minimum_stock: 2,
          maximum_stock: 100,
          reorder_point: 5,
          vessel_compatibility: part.vessel_compatibility || "Semua Armada Kapal",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        if (matchIdx !== -1) {
          localList[matchIdx] = { 
            ...localList[matchIdx], 
            ...newPartObj,
            current_stock: part.current_stock !== undefined ? Number(part.current_stock) : localList[matchIdx].current_stock
          };
        } else {
          localList.unshift(newPartObj);
        }

        // 3. Upsert to currentCatalog
        const existingIdx = currentCatalog.findIndex(item => {
          if (!item) return false;
          if (idKey && item.id === idKey) return true;
          const itemPn = (item.part_number || "").trim().toLowerCase();
          if (hasDistinctPn && itemPn && itemPn !== "-" && itemPn === pnKey) return true;
          if (!hasDistinctPn && item.part_name && item.part_name.trim().toLowerCase() === nameKey) return true;
          return false;
        });

        const catItem = {
          id: part.id || `SP-CAT-${Date.now().toString().slice(-5)}`,
          part_name: part.part_name,
          part_number: part.part_number || "-",
          sku: part.sku || `SKU-${(part.part_number || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`,
          barcode: generatedBarcode,
          description: part.description || `${part.part_name} — Suku cadang terdaftar dari Penerimaan Barang Manual.`,
          unit: part.unit || "PCS",
          hierarchy: [part.category || "General Spares", "Depot Gudang", "Manual Inbound"],
          specification: `Lokasi Rak: ${part.location_id || 'loc-wh-merak'}, Terdaftar via Inbound`,
          manufacturer: part.maker || "Vendor Maritim / Supplier",
          vessel_compatibility: part.vessel_compatibility || "Semua Armada Kapal",
          weight_kg: 1.0,
          current_stock: finalStock
        };

        if (existingIdx !== -1) {
          currentCatalog[existingIdx] = { ...currentCatalog[existingIdx], ...catItem };
        } else {
          currentCatalog.unshift(catItem);
        }
      }

      // Write all changes once
      try {
        localStorage.setItem("wms_part_barcode_cache", JSON.stringify(cache));
      } catch (e) {}
      try {
        localStorage.setItem("wms_local_spare_parts", JSON.stringify(localList));
      } catch (e) {}
      try {
        localStorage.setItem("spare_part_catalog_data", JSON.stringify(currentCatalog));
      } catch (e) {}

      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new CustomEvent("catalog_updated"));
    } catch (err) {
      console.error("Failed to sync batch parts to catalog:", err);
    }
  };

  // Single part sync wrapper that reuses the batch function
  const syncNewPartToCatalog = (part: {
    id: string;
    part_name: string;
    part_number: string;
    sku?: string;
    barcode?: string;
    unit?: string;
    category?: string;
    location_id?: string;
    current_stock?: number;
    description?: string;
    maker?: string;
    vessel_compatibility?: string;
  }) => {
    syncBatchPartsToCatalog([part]);
  };

  // Helper to reliably find an existing spare part without false name collisions for different part numbers
  const findMatchingPart = (
    pId?: string,
    pNum?: string,
    pName?: string,
    partsList: SparePart[] = parts
  ): SparePart | undefined => {
    const cleanId = (pId || "").trim();
    const cleanPn = (pNum || "").trim().toLowerCase();
    const cleanName = (pName || "").trim().toLowerCase();
    const hasDistinctPn = Boolean(cleanPn && cleanPn !== "-" && cleanPn !== "pn-generic");

    if (cleanId && !cleanId.startsWith("temp-") && !cleanId.startsWith("item-")) {
      const byId = partsList.find(p => p && p.id === cleanId);
      if (byId) return byId;
    }

    if (hasDistinctPn) {
      const byPn = partsList.find(p => p && (p.part_number || "").trim().toLowerCase() === cleanPn);
      if (byPn) return byPn;
      // When a distinct part number is present, NEVER fall back to part_name match!
      return undefined;
    }

    if (cleanName) {
      return partsList.find(p => p && (p.part_name || "").trim().toLowerCase() === cleanName);
    }

    return undefined;
  };

  // State for tracking active Push action per receiving record
  // Robust check for Superadmin / Admin authority to push items to Master & Catalog
  const isSuperAdmin = useMemo(() => {
    const r = String(currentUser?.role || role || "").toLowerCase().trim();
    const u = String(currentUser?.username || "").toLowerCase().trim();
    const storageUser = typeof window !== "undefined" ? (localStorage.getItem("wms_username") || "").toLowerCase().trim() : "";

    const isSuper = (
      u === "superadmin" ||
      u.includes("superadmin") ||
      storageUser === "superadmin" ||
      storageUser.includes("superadmin") ||
      r.includes("super") ||
      r.includes("admin") ||
      role === UserRole.SUPER_ADMIN ||
      role === UserRole.WAREHOUSE_ADMIN ||
      role === ("Super Admin" as any) ||
      role === ("SUPER_ADMIN" as any) ||
      role === ("superadmin" as any) ||
      normalizeUserRole(role) === UserRole.SUPER_ADMIN ||
      (currentUser ? normalizeUserRole(currentUser.role) === UserRole.SUPER_ADMIN : false)
    );

    const isCrew = r.includes("crew") || r.includes("vessel") || role === UserRole.VESSEL_CREW;
    return isSuper || !isCrew;
  }, [role, currentUser]);

  const [pushingRecId, setPushingRecId] = useState<string | null>(null);

  // Superadmin action to push ALL items across all receiving batches into Master & Catalog
  const handlePushAllReceivingToMasterAndCatalog = async () => {
    if (!isSuperAdmin) {
      alert("Aksi Push ini hanya diperuntukkan bagi akun Superadmin.");
      return;
    }

    if (!receivingList || receivingList.length === 0) {
      alert("Tidak ada data penerimaan untuk dipush.");
      return;
    }

    setPushingRecId("ALL");
    try {
      const barcodeCache = (() => {
        try {
          const s = localStorage.getItem("wms_part_barcode_cache");
          return s ? JSON.parse(s) : {};
        } catch {
          return {};
        }
      })();

      let count = 0;
      const partsToUpsert: Partial<SparePart>[] = [];
      const catalogToSync: any[] = [];
      let workingParts = [...parts];

      for (const rec of receivingList) {
        if (!rec.items || rec.items.length === 0) continue;
        for (const itm of rec.items) {
          const pName = (itm.spare_part_name || (itm as any).part_name || "").trim();
          const pNum = (itm.part_number || "").trim();
          const pId = itm.spare_part_id || (itm as any).id || "";
          if (!pName && !pNum) continue;

          let match = findMatchingPart(pId, pNum, pName, workingParts);
          
          let barcode = (match?.barcode || (itm as any).barcode || barcodeCache[pId] || (match ? barcodeCache[match.id] : "") || "").trim();
          if (!barcode || !barcode.startsWith("BC-")) {
            barcode = `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
          }

          const qtyIn = Number(itm.qty_received !== undefined && itm.qty_received !== null && (itm as any).qty_received !== "" ? itm.qty_received : (itm.qty_ordered || (itm as any).qty || 0));
          const finalPn = (pNum && pNum !== "-") ? pNum : (match?.part_number || "-");
          const finalSku = (itm as any).sku || match?.sku || `SKU-${finalPn.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`;
          const finalUnit = itm.unit || match?.unit || "PCS";
          const finalCat = (itm as any).category || match?.category || "General Spares";
          const finalLoc = "loc-wh-merak";
          const finalMaker = rec.vendor_name || match?.maker || "OEM / Supplier";
          const finalVessel = rec.vessel_name ? `Kapal ${rec.vessel_name}` : (match?.vessel_compatibility || "Semua Armada Kapal");

          if (match) {
            const updatedPayload: Partial<SparePart> = {
              id: match.id,
              part_name: match.part_name || pName,
              part_number: finalPn,
              sku: finalSku,
              barcode,
              location_id: "loc-wh-merak",
              current_stock: Math.max(0, qtyIn),
              unit: match.unit || finalUnit,
              category: match.category || finalCat,
              maker: match.maker || finalMaker,
              vessel_compatibility: match.vessel_compatibility || finalVessel
            };
            partsToUpsert.push(updatedPayload);
            const wIdx = workingParts.findIndex(p => p.id === match!.id);
            if (wIdx !== -1) workingParts[wIdx] = { ...workingParts[wIdx], ...updatedPayload } as SparePart;

            catalogToSync.push({
              id: match.id,
              part_name: match.part_name || pName,
              part_number: finalPn,
              sku: finalSku,
              barcode,
              unit: finalUnit,
              category: finalCat,
              location_id: finalLoc,
              current_stock: Math.max(0, qtyIn),
              maker: finalMaker,
              vessel_compatibility: finalVessel
            });
          } else {
            const newPartId = (pId && !pId.startsWith("temp-") && !pId.startsWith("item-")) ? pId : `sp-${Date.now()}-${count}-${Math.floor(Math.random() * 1000)}`;
            const newPartPayload: Partial<SparePart> = {
              id: newPartId,
              part_name: pName || "Suku Cadang Inbound",
              part_number: finalPn,
              sku: finalSku,
              barcode: barcode,
              unit: finalUnit,
              category: finalCat,
              maker: finalMaker,
              brand: "OEM",
              minimum_stock: 2,
              maximum_stock: 100,
              reorder_point: 5,
              current_stock: Math.max(0, qtyIn),
              reserved_stock: 0,
              location_id: "loc-wh-merak",
              vessel_compatibility: finalVessel,
              description: itm.keeper_notes || (itm as any).description || `Suku cadang dipush dari Inbound [PO/SPK: ${rec.spk_number || rec.purchase_order_num || ''}] (Lokasi: WAREHOUSE MERAK)`
            };
            partsToUpsert.push(newPartPayload);
            workingParts.push(newPartPayload as SparePart);

            catalogToSync.push({
              id: newPartId,
              part_name: pName || "Suku Cadang",
              part_number: finalPn,
              sku: finalSku,
              barcode,
              unit: finalUnit,
              category: finalCat,
              location_id: finalLoc,
              current_stock: Math.max(0, qtyIn),
              maker: finalMaker,
              vessel_compatibility: finalVessel
            });
          }
          count++;
        }
      }

      // Fast batch upsert to Spare Part Master
      if (partsToUpsert.length > 0) {
        if (onBatchUpsertParts) {
          await onBatchUpsertParts(partsToUpsert);
        } else {
          await api.batchUpsertSpareParts(partsToUpsert);
        }
      }

      // Fast batch sync to Catalog Sparepart
      if (catalogToSync.length > 0) {
        syncBatchPartsToCatalog(catalogToSync);
      }

      alert(`🚀 PUSH CEPAT BERHASIL!\n\nSebanyak ${count} barang dari seluruh penerimaan masuk telah resmi disinkronkan & terdaftar pada:\n1. Menu "Spare Part Master"\n2. Menu "Catalog Sparepart" (Barcode & QR Code siap scan/cetak)`);
    } catch (err: any) {
      console.error(err);
      alert(`Gagal push semua barang: ${err.message || "Terjadi kesalahan"}`);
    } finally {
      setPushingRecId(null);
    }
  };

  // Superadmin action to push all items in a receiving record directly to Spare Part Master & Catalog Sparepart
  const handlePushReceivingToMasterAndCatalog = async (rec: InboundReceiving) => {
    if (!isSuperAdmin) {
      alert("Aksi Push ini hanya diperuntukkan bagi akun Superadmin.");
      return;
    }

    // Prioritize active verificationItems if user is currently reviewing inside modal
    const targetItems = (activeReceiving && activeReceiving.id === rec.id && verificationItems && verificationItems.length > 0)
      ? verificationItems
      : (rec.items || []);

    if (!targetItems || targetItems.length === 0) {
      alert("Tidak ada item barang dalam penerimaan ini untuk dipush.");
      return;
    }

    const confirmMsg = `Konfirmasi Push ke Master & Catalog:\n\nApakah Anda yakin ingin mem-push ${targetItems.length} item dari penerimaan "${rec.spk_number || rec.purchase_order_num}" ke:\n• Menu "Spare Part Master" (QTY Stok disamakan sesuai QTY Diterima)\n• Menu "Catalog Sparepart" (lengkap dengan Barcode unik & QR Code)?`;
    if (!confirm(confirmMsg)) return;

    setPushingRecId(rec.id);
    try {
      const barcodeCache = (() => {
        try {
          const s = localStorage.getItem("wms_part_barcode_cache");
          return s ? JSON.parse(s) : {};
        } catch {
          return {};
        }
      })();

      const pushedNames: string[] = [];
      const partsToUpsert: Partial<SparePart>[] = [];
      const catalogToSync: any[] = [];
      let workingParts = [...parts];

      for (let idx = 0; idx < targetItems.length; idx++) {
        const itm = targetItems[idx];
        if (!itm) continue;

        const pName = (itm.spare_part_name || (itm as any).part_name || "").trim();
        const pNum = (itm.part_number || "").trim();
        const pId = itm.spare_part_id || (itm as any).id || "";

        let match = findMatchingPart(pId, pNum, pName, workingParts);

        let barcode = (match?.barcode || (itm as any).barcode || barcodeCache[pId] || (match ? barcodeCache[match.id] : "") || "").trim();
        if (!barcode || !barcode.startsWith("BC-")) {
          barcode = `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
        }

        // QTY Diterima disamakan, bukan ditambahkan
        const qtyIn = Number(
          itm.qty_received !== undefined && itm.qty_received !== null && (itm as any).qty_received !== ""
            ? itm.qty_received
            : (itm.qty_ordered || (itm as any).qty || 0)
        );
        const finalPn = (pNum && pNum !== "-") ? pNum : (match?.part_number || "-");
        const finalSku = (itm as any).sku || match?.sku || `SKU-${finalPn.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`;
        const finalUnit = itm.unit || match?.unit || "PCS";
        const finalCat = (itm as any).category || match?.category || "General Spares";
        const finalLoc = "loc-wh-merak";
        const finalMaker = rec.vendor_name || match?.maker || "OEM / Supplier";
        const finalVessel = rec.vessel_name ? `Kapal ${rec.vessel_name}` : (match?.vessel_compatibility || "Semua Armada Kapal");

        if (match) {
          const updatedPayload: Partial<SparePart> = {
            id: match.id,
            part_name: match.part_name || pName,
            part_number: finalPn,
            sku: finalSku,
            barcode: barcode,
            current_stock: Math.max(0, qtyIn), // DISAMAKAN dengan QTY Diterima, bukan ditambahkan
            location_id: "loc-wh-merak",
            unit: match.unit || finalUnit,
            category: match.category || finalCat,
            maker: match.maker || finalMaker,
            vessel_compatibility: match.vessel_compatibility || finalVessel,
            description: match.description || itm.keeper_notes || (itm as any).description || `Suku cadang dipush dari Inbound [PO/SPK: ${rec.spk_number || rec.purchase_order_num || ''}] (Lokasi: WAREHOUSE MERAK)`
          };

          partsToUpsert.push(updatedPayload);
          const wIdx = workingParts.findIndex(p => p.id === match!.id);
          if (wIdx !== -1) workingParts[wIdx] = { ...workingParts[wIdx], ...updatedPayload } as SparePart;

          pushedNames.push(`${match.part_name} (QTY Disamakan: ${qtyIn} ${finalUnit}, Lokasi: WAREHOUSE MERAK, Barcode: ${barcode})`);

          catalogToSync.push({
            id: match.id,
            part_name: match.part_name || pName,
            part_number: finalPn,
            sku: finalSku,
            barcode: barcode,
            unit: finalUnit,
            category: finalCat,
            location_id: finalLoc,
            current_stock: Math.max(0, qtyIn),
            maker: finalMaker,
            vessel_compatibility: finalVessel
          });
        } else {
          const newPartId = (pId && !pId.startsWith("temp-") && !pId.startsWith("item-")) ? pId : `sp-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`;

          const newPartPayload: Partial<SparePart> = {
            id: newPartId,
            part_name: pName || "Suku Cadang Inbound",
            part_number: finalPn,
            sku: finalSku,
            barcode: barcode,
            unit: finalUnit,
            category: finalCat,
            maker: finalMaker,
            brand: "OEM",
            minimum_stock: 2,
            maximum_stock: 100,
            reorder_point: 5,
            current_stock: Math.max(0, qtyIn),
            reserved_stock: 0,
            location_id: "loc-wh-merak",
            vessel_compatibility: finalVessel,
            description: itm.keeper_notes || (itm as any).description || `Suku cadang dipush dari Inbound [PO/SPK: ${rec.spk_number || rec.purchase_order_num || ''}] (Lokasi: WAREHOUSE MERAK)`
          };

          partsToUpsert.push(newPartPayload);
          workingParts.push(newPartPayload as SparePart);

          pushedNames.push(`${newPartPayload.part_name} (QTY: ${qtyIn} ${finalUnit}, Lokasi: WAREHOUSE MERAK, Barcode: ${barcode})`);

          catalogToSync.push({
            id: newPartId,
            part_name: pName || "Suku Cadang",
            part_number: finalPn,
            sku: finalSku,
            barcode: barcode,
            unit: finalUnit,
            category: finalCat,
            location_id: finalLoc,
            current_stock: Math.max(0, qtyIn),
            maker: finalMaker,
            vessel_compatibility: finalVessel
          });
        }
      }

      // 1. FAST BATCH UPSERT to Spare Part Master
      if (partsToUpsert.length > 0) {
        if (onBatchUpsertParts) {
          await onBatchUpsertParts(partsToUpsert);
        } else {
          await api.batchUpsertSpareParts(partsToUpsert);
        }
      }

      // 2. FAST BATCH SYNC to Catalog Sparepart
      if (catalogToSync.length > 0) {
        syncBatchPartsToCatalog(catalogToSync);
      }

      const displayList = pushedNames.length > 10
        ? [...pushedNames.slice(0, 10), `...dan ${pushedNames.length - 10} item lainnya.`]
        : pushedNames;

      alert(`🚀 PUSH CEPAT BERHASIL!\n\nSebanyak ${pushedNames.length} barang masuk telah resmi disinkronkan ke Master & Catalog (QTY stok disamakan dengan QTY Diterima):\n\nRincian:\n• ${displayList.join("\n• ")}`);
    } catch (err: any) {
      console.error("Push to master & catalog failed:", err);
      alert(`Gagal melakukan Push: ${err.message || "Terjadi kesalahan sistem"}`);
    } finally {
      setPushingRecId(null);
    }
  };

  // Superadmin action to push a single item directly to Spare Part Master & Catalog Sparepart
  const handlePushSingleItemToMasterAndCatalog = async (itm: any, rec: InboundReceiving) => {
    if (!isSuperAdmin) {
      alert("Aksi Push ini hanya diperuntukkan bagi akun Superadmin.");
      return;
    }

    const pName = (itm.spare_part_name || (itm as any).part_name || "").trim();
    const pNum = (itm.part_number || "").trim();
    if (!pName && !pNum) {
      alert("Nama atau Part Number barang tidak valid.");
      return;
    }

    const pId = itm.spare_part_id || (itm as any).id || "";
    let match = findMatchingPart(pId, pNum, pName, parts);

    const barcodeCache = (() => {
      try {
        const s = localStorage.getItem("wms_part_barcode_cache");
        return s ? JSON.parse(s) : {};
      } catch {
        return {};
      }
    })();

    let barcode = (match?.barcode || itm.barcode || barcodeCache[pId] || "").trim();
    if (!barcode || !barcode.startsWith("BC-")) {
      barcode = `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
    }

    // QTY Diterima disamakan, bukan ditambahkan
    const qtyIn = Number(
      itm.qty_received !== undefined && itm.qty_received !== null && (itm as any).qty_received !== ""
        ? itm.qty_received
        : (itm.qty_ordered || itm.qty || 0)
    );
    const finalPn = (pNum && pNum !== "-") ? pNum : (match?.part_number || "-");
    const finalSku = (itm as any).sku || match?.sku || `SKU-${finalPn.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`;

    try {
      if (match) {
        barcodeCache[match.id] = barcode;
        const updatedPayload: Partial<SparePart> = {
          barcode,
          part_number: finalPn,
          current_stock: Math.max(0, qtyIn), // DISAMAKAN dengan QTY Diterima, bukan ditambahkan
          location_id: "loc-wh-merak",
          unit: match.unit || itm.unit || "PCS"
        };
        if (onUpdatePart) await onUpdatePart(match.id, updatedPayload);
        else await api.updateSparePart(match.id, updatedPayload);
      } else {
        const newPartId = (pId && !pId.startsWith("temp-") && !pId.startsWith("item-")) ? pId : `sp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        barcodeCache[newPartId] = barcode;
        const newPartPayload: Partial<SparePart> = {
          id: newPartId,
          part_name: pName || "Suku Cadang Inbound",
          part_number: finalPn,
          sku: finalSku,
          barcode: barcode,
          unit: itm.unit || "PCS",
          category: itm.category || "General Spares",
          maker: rec.vendor_name || "OEM / Supplier",
          current_stock: Math.max(0, qtyIn),
          minimum_stock: 2,
          maximum_stock: 100,
          reorder_point: 5,
          location_id: "loc-wh-merak",
          vessel_compatibility: rec.vessel_name ? `Kapal ${rec.vessel_name}` : "Semua Armada Kapal",
          description: itm.keeper_notes || `Suku cadang dipush dari Inbound [PO/SPK: ${rec.spk_number || rec.purchase_order_num || ''}] (Lokasi: WAREHOUSE MERAK)`
        };
        if (onAddPart) await onAddPart(newPartPayload);
        else await api.createSparePart(newPartPayload);
      }

      localStorage.setItem("wms_part_barcode_cache", JSON.stringify(barcodeCache));
      syncNewPartToCatalog({
        id: match?.id || pId,
        part_name: pName,
        part_number: finalPn,
        sku: finalSku,
        barcode,
        unit: itm.unit || "PCS",
        category: itm.category || "General Spares",
        location_id: "loc-wh-merak",
        current_stock: Math.max(0, qtyIn)
      });

      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new CustomEvent("catalog_updated"));

      alert(`🚀 PUSH BERHASIL!\n\nBarang "${pName}" telah resmi disinkronkan & terdaftar pada:\n1. Menu "Spare Part Master"\n2. Menu "Catalog Sparepart" (Barcode: ${barcode})\n\n• QTY Stok Disamakan: ${qtyIn} ${itm.unit || "PCS"} (Sesuai QTY Diterima)`);
    } catch (err: any) {
      alert(`Gagal melakukan Push: ${err.message || "Terjadi kesalahan"}`);
    }
  };

  // Manual Non-SPK Multi-Item & Photo Receiving state
  const [manualPoNum, setManualPoNum] = useState("");
  const [manualDnNum, setManualDnNum] = useState("");
  const [manualReceivedDate, setManualReceivedDate] = useState<string>(() => new Date().toISOString().split("T")[0]);
  const [manualVendorName, setManualVendorName] = useState("");
  const [manualVendorId, setManualVendorId] = useState("");
  const [isVendorSearchOpen, setIsVendorSearchOpen] = useState(false);
  const [manualVesselName, setManualVesselName] = useState("MV. KARTINI BARUNA");
  const [manualPhotoUrl, setManualPhotoUrl] = useState("");
  const [manualOverallNotes, setManualOverallNotes] = useState("");
  const [isSavingManual, setIsSavingManual] = useState(false);
  const [previewPhotoModal, setPreviewPhotoModal] = useState<string | null>(null);

  const isNewVendor = Boolean(
    manualVendorName.trim().length > 0 &&
    !(vendors || []).some(v => v.name.trim().toLowerCase() === manualVendorName.trim().toLowerCase())
  );

  const matchedVendors = useMemo(() => {
    const list = (vendors || []).filter(v => v && v.name && v.name !== "Vendor Non-SPK / Manual");
    const q = manualVendorName.trim().toLowerCase();
    if (!q) return list.slice(0, 10);
    return list.filter(v => 
      v.name.toLowerCase().includes(q) || 
      (v.code && v.code.toLowerCase().includes(q))
    ).slice(0, 10);
  }, [vendors, manualVendorName]);

  interface ManualItemRow {
    tempId: string;
    spare_part_id: string;
    spare_part_name: string;
    part_number: string;
    unit: string;
    category: string;
    qty: number;
    location_id: string;
    keeper_notes: string;
    photo_url?: string;
    isNewPart: boolean;
  }

  const createInitialManualItem = (): ManualItemRow => ({
    tempId: `item-${Date.now()}-${Math.random().toString(36).substring(7)}`,
    spare_part_id: "",
    spare_part_name: "",
    part_number: "-",
    unit: "PCS",
    category: "General Spares",
    qty: 1,
    location_id: "loc-wh-merak",
    keeper_notes: "",
    photo_url: "",
    isNewPart: false
  });

  const [manualItems, setManualItems] = useState<ManualItemRow[]>([createInitialManualItem()]);
  const [activeItemSearchIdx, setActiveItemSearchIdx] = useState<number | null>(null);

  const handleAddManualItemRow = () => {
    setManualItems(prev => [...prev, createInitialManualItem()]);
  };

  const handleRemoveManualItemRow = (index: number) => {
    if (manualItems.length <= 1) return;
    setManualItems(prev => prev.filter((_, i) => i !== index));
    if (activeItemSearchIdx === index) setActiveItemSearchIdx(null);
  };

  const uploadPhotoFile = async (file: File): Promise<string> => {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          let width = img.width;
          let height = img.height;
          const maxDim = 1200;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL("image/jpeg", 0.8));
          } else {
            resolve(event.target?.result as string);
          }
        };
        img.onerror = () => resolve(event.target?.result as string);
        img.src = event.target?.result as string;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    try {
      if (supabase) {
        const filename = `inbound-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}.jpg`;
        const res = await fetch(base64);
        const blob = await res.blob();
        const { data, error } = await supabase.storage
          .from("documents")
          .upload(filename, blob, { contentType: "image/jpeg", upsert: true });
        if (!error && data) {
          const { data: pubData } = supabase.storage.from("documents").getPublicUrl(filename);
          if (pubData?.publicUrl) {
            return pubData.publicUrl;
          }
        }
      }
    } catch (sErr) {
      console.warn("Storage upload fallback to base64:", sErr);
    }
    return base64;
  };

  // Edit Receiving Record State
  const [editingReceiving, setEditingReceiving] = useState<InboundReceiving | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editPoNum, setEditPoNum] = useState("");
  const [editDnNum, setEditDnNum] = useState("");
  const [editVendorName, setEditVendorName] = useState("");
  const [editVesselName, setEditVesselName] = useState("MV. KARTINI BARUNA");
  const [editReceivedDate, setEditReceivedDate] = useState("");
  const [editStatus, setEditStatus] = useState<ReceivingStatus>(ReceivingStatus.ACCEPTED);
  const [editKeeperNotes, setEditKeeperNotes] = useState("");
  const [editPhotoUrl, setEditPhotoUrl] = useState("");
  const [editItems, setEditItems] = useState<any[]>([]);
  const [isUploadingEditPhoto, setIsUploadingEditPhoto] = useState(false);

  // Print Barcode Stickers State
  const [barcodePrintReceiving, setBarcodePrintReceiving] = useState<InboundReceiving | null>(null);
  const [barcodePrintMode, setBarcodePrintMode] = useState<"single" | "qty">("single");

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (barcodePrintReceiving) {
      document.body.classList.add("printing-barcode-active");
    } else {
      document.body.classList.remove("printing-barcode-active");
    }
    return () => {
      document.body.classList.remove("printing-barcode-active");
    };
  }, [barcodePrintReceiving]);

  // Helper to resolve barcode for an item from all sources (direct, parts master, barcode cache, catalog)
  const getItemBarcode = (itm: any): string => {
    if (itm.barcode && String(itm.barcode).trim()) return String(itm.barcode).trim();

    const pName = (itm.spare_part_name || itm.part_name || "").trim();
    const pNum = (itm.part_number !== undefined && itm.part_number !== null ? String(itm.part_number) : "").trim();
    const pId = itm.spare_part_id || itm.id || "";

    const matched = findMatchingPart(pId, pNum, pName, parts);
    if (matched?.barcode && matched.barcode.trim()) return matched.barcode.trim();

    try {
      const cacheStr = localStorage.getItem("wms_part_barcode_cache");
      if (cacheStr) {
        const cache = JSON.parse(cacheStr);
        if (pId && cache[pId]) return cache[pId];
        if (matched?.id && cache[matched.id]) return cache[matched.id];
      }
    } catch {}

    try {
      const catStr = localStorage.getItem("spare_part_catalog_data");
      if (catStr) {
        const catList = JSON.parse(catStr);
        if (Array.isArray(catList)) {
          const hasDistinctPn = Boolean(pNum && pNum !== "-" && pNum !== "pn-generic");
          const catItem = catList.find((c: any) => {
            if (!c) return false;
            if (pId && c.id === pId) return true;
            const cPn = (c.part_number || "").trim().toLowerCase();
            if (hasDistinctPn && cPn && cPn !== "-" && cPn === pNum.toLowerCase()) return true;
            if (!hasDistinctPn && c.part_name && c.part_name.trim().toLowerCase() === pName.toLowerCase()) return true;
            return false;
          });
          if (catItem?.barcode && catItem.barcode.trim()) return catItem.barcode.trim();
        }
      }
    } catch {}

    const seed = `${pId || ''}-${pNum || ''}-${pName || ''}`;
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash << 5) - hash + seed.charCodeAt(i);
      hash |= 0;
    }
    return `BC-${(Math.abs(hash) % 90000000 + 10000000)}`;
  };

  const printItemsList = useMemo(() => {
    if (!barcodePrintReceiving || !barcodePrintReceiving.items) return [];
    const rawItems = barcodePrintReceiving.items;
    if (barcodePrintMode === "single") {
      return rawItems.map((itm: any, idx: number) => ({
        ...itm,
        barcode: getItemBarcode(itm),
        uniqueKey: `item-${idx}`
      }));
    } else {
      const expanded: any[] = [];
      rawItems.forEach((itm: any, itemIdx: number) => {
        const qty = Math.max(1, Math.min(100, Math.round(Number(itm.qty_received !== undefined && itm.qty_received !== null && itm.qty_received !== "" ? itm.qty_received : (itm.qty_ordered || itm.quantity || 1)))));
        const resolvedBc = getItemBarcode(itm);
        for (let q = 0; q < qty; q++) {
          expanded.push({
            ...itm,
            barcode: resolvedBc,
            uniqueKey: `item-${itemIdx}-qty-${q}`
          });
        }
      });
      return expanded;
    }
  }, [barcodePrintReceiving, barcodePrintMode, parts]);

  const handlePrintAllBarcodes = () => {
    const gridEl = document.getElementById("barcode-printable-grid-content");
    if (!gridEl) {
      window.print();
      return;
    }

    const docNumber = barcodePrintReceiving?.spk_number || barcodePrintReceiving?.purchase_order_num || "-";
    const vessel = barcodePrintReceiving?.vessel_name || "Semua Armada Kapal";
    const printDate = new Date().toLocaleDateString("id-ID");
    const totalCount = printItemsList.length;

    const printHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Label QR Code Suku Cadang - ${docNumber}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 8mm 6mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background: #ffffff;
      color: #0f172a;
      padding: 0;
      margin: 0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .print-header {
      text-align: center;
      margin-bottom: 12px;
      padding-bottom: 6px;
      border-bottom: 2px solid #0f172a;
    }
    .print-header h1 {
      font-size: 13px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #0f172a;
    }
    .print-header p {
      font-size: 9.5px;
      font-family: monospace;
      color: #475569;
      margin-top: 2px;
    }
    .barcode-printable-grid {
      display: grid !important;
      grid-template-columns: repeat(4, 1fr) !important;
      gap: 8px !important;
      width: 100% !important;
    }
    .barcode-printable-card {
      border: 1.5px dashed #475569 !important;
      border-radius: 8px !important;
      padding: 8px 6px !important;
      background: #ffffff !important;
      display: flex !important;
      flex-direction: column !important;
      align-items: center !important;
      justify-content: space-between !important;
      text-align: center !important;
      position: relative !important;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
      min-height: 155px !important;
      box-sizing: border-box !important;
    }
    .cut-guide {
      position: absolute !important;
      top: 3px !important;
      left: 5px !important;
      font-size: 8px !important;
      color: #94a3b8 !important;
      font-family: monospace !important;
      display: flex !important;
      align-items: center !important;
      gap: 2px !important;
    }
    .cut-guide svg {
      width: 10px;
      height: 10px;
      display: inline-block;
    }
    .part-title {
      font-size: 9.5px !important;
      font-weight: 900 !important;
      text-transform: uppercase !important;
      color: #0f172a !important;
      line-height: 1.15 !important;
      margin-top: 4px !important;
      margin-bottom: 4px !important;
      width: 100% !important;
      padding: 0 2px !important;
      display: -webkit-box !important;
      -webkit-line-clamp: 2 !important;
      -webkit-box-orient: vertical !important;
      overflow: hidden !important;
      max-height: 24px !important;
    }
    .part-pn {
      font-size: 8.5px !important;
      font-family: monospace !important;
      font-weight: 800 !important;
      color: #334155 !important;
      background: #f1f5f9 !important;
      border: 1px solid #cbd5e1 !important;
      padding: 1px 4px !important;
      border-radius: 4px !important;
      display: inline-block !important;
      max-width: 100% !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      margin-bottom: 4px !important;
    }
    .qr-container {
      margin-top: auto !important;
      display: flex !important;
      flex-direction: column !important;
      align-items: center !important;
      justify-content: center !important;
      width: 100% !important;
    }
    .qr-box {
      background: #ffffff !important;
      border: 1px solid #cbd5e1 !important;
      border-radius: 6px !important;
      padding: 4px !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
    }
    .qr-box svg {
      width: 76px !important;
      height: 76px !important;
      max-width: 76px !important;
      display: block !important;
    }
    .barcode-text {
      font-size: 8px !important;
      font-family: monospace !important;
      font-weight: 800 !important;
      color: #1e293b !important;
      margin-top: 3px !important;
      letter-spacing: 0.05em !important;
      display: block !important;
    }
  </style>
</head>
<body>
  <div class="print-header">
    <h1>LABEL QR CODE SUKU CADANG INBOUND</h1>
    <p>Dokumen: ${docNumber} • Kapal: ${vessel} • Total: ${totalCount} Label • Tanggal Cetak: ${printDate}</p>
  </div>
  <div class="barcode-printable-grid">
    ${gridEl.innerHTML}
  </div>
</body>
</html>`;

    // Remove existing print iframe if any
    const existingIframe = document.getElementById("barcode-print-iframe");
    if (existingIframe) {
      try { existingIframe.remove(); } catch {}
    }

    const iframe = document.createElement("iframe");
    iframe.id = "barcode-print-iframe";
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow?.document;
    if (!frameDoc) {
      window.print();
      return;
    }

    frameDoc.open();
    frameDoc.write(printHtml);
    frameDoc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.error("Iframe print error, falling back to window.print():", err);
        window.print();
      } finally {
        setTimeout(() => {
          try {
            document.body.removeChild(iframe);
          } catch {}
        }, 4000);
      }
    }, 250);
  };

  const handleOpenEditModal = (rec: InboundReceiving) => {
    setEditingReceiving(rec);
    setEditPoNum(rec.purchase_order_num || "");
    setEditDnNum(rec.delivery_note_num || "");
    setEditVendorName(rec.vendor_name || "");
    const existingVessel = rec.vessel_name || rec.items?.find((i: any) => i && i.vessel_name)?.vessel_name || "MV. KARTINI BARUNA";
    setEditVesselName(existingVessel);
    const dateFormatted = rec.received_date ? String(rec.received_date).split("T")[0] : new Date().toISOString().split("T")[0];
    setEditReceivedDate(dateFormatted);
    setEditStatus(rec.status || ReceivingStatus.ACCEPTED);
    setEditKeeperNotes(rec.keeper_notes || "");
    const existingPhoto = rec.photo_evidence_url || rec.items?.find((i: any) => i && i.photo_url)?.photo_url || "";
    setEditPhotoUrl(existingPhoto);
    setEditItems(
      (rec.items || []).map(itm => ({
        ...itm,
        qty_ordered: itm.qty_ordered || itm.quantity || 1,
        qty_received: itm.qty_received !== undefined ? itm.qty_received : (itm.qty_ordered || itm.quantity || 1),
        unit: itm.unit || "PCS",
        item_matched: itm.item_matched || "Sesuai",
        photo_url: itm.photo_url || existingPhoto || "",
        vessel_name: itm.vessel_name || existingVessel
      }))
    );
    setIsEditModalOpen(true);
  };

  const handleEditPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, itemIdx?: number) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingEditPhoto(true);
    try {
      const finalUrl = await uploadPhotoFile(file);
      if (itemIdx !== undefined) {
        setEditItems(prev => {
          const up = [...prev];
          up[itemIdx] = { ...up[itemIdx], photo_url: finalUrl };
          return up;
        });
      } else {
        setEditPhotoUrl(finalUrl);
        setEditItems(prev => prev.map(i => ({ ...i, photo_url: i.photo_url || finalUrl })));
      }
    } catch (err) {
      console.error("Gagal membaca gambar:", err);
      alert("Gagal membaca gambar.");
    } finally {
      setIsUploadingEditPhoto(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingReceiving) return;
    if (!editPoNum.trim()) {
      alert("Nomor PO / Referensi Dokumen wajib diisi!");
      return;
    }

    setIsSavingEdit(true);
    try {
      const barcodeCache = (() => {
        try {
          const s = localStorage.getItem("wms_part_barcode_cache");
          return s ? JSON.parse(s) : {};
        } catch {
          return {};
        }
      })();
      let cacheChanged = false;

      const updatedItems = editItems.map((itm, idx) => ({
        ...itm,
        part_number: itm.part_number !== undefined ? String(itm.part_number).trim() : (itm.part_number || "-"),
        vessel_name: editVesselName,
        photo_url: itm.photo_url || (idx === 0 ? editPhotoUrl : itm.photo_url) || ""
      }));

      // Proactively sync / push every item to Spare Part Master & Catalog Sparepart
      const localParts = [...parts];
      for (let idx = 0; idx < updatedItems.length; idx++) {
        const itm = updatedItems[idx];
        const pName = (itm.spare_part_name || (itm as any).part_name || "").trim();
        const pNum = (itm.part_number !== undefined ? String(itm.part_number).trim() : (itm.part_number || "")).trim();
        const pId = itm.spare_part_id || (itm as any).id || "";
        const qtyIn = Number(
          itm.qty_received !== undefined && itm.qty_received !== null && (itm as any).qty_received !== ""
            ? itm.qty_received
            : (itm.qty_ordered || (itm as any).qty || 0)
        );

        if (!pName && !pNum) continue;

        let match = findMatchingPart(pId, pNum, pName, localParts);

        let barcode = (match?.barcode || (itm as any).barcode || barcodeCache[pId] || "").trim();
        if (!barcode || !barcode.startsWith("BC-")) {
          barcode = `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
          cacheChanged = true;
        }

        const finalPn = (pNum && pNum !== "-") ? pNum : (match?.part_number || "-");
        const finalSku = (itm as any).sku || match?.sku || `SKU-${finalPn.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`;
        const finalUnit = itm.unit || match?.unit || "PCS";
        const finalCat = (itm as any).category || match?.category || "General Spares";
        const finalMaker = editVendorName.trim() || match?.maker || "Vendor Logistik";
        const finalVessel = editVesselName ? `Kapal ${editVesselName}` : (match?.vessel_compatibility || "Semua Armada Kapal");

        if (match) {
          barcodeCache[match.id] = barcode;
          cacheChanged = true;
          itm.spare_part_id = match.id;
          itm.barcode = barcode;

          const updatedPayload: Partial<SparePart> = {
            part_number: finalPn,
            part_name: pName || match.part_name,
            barcode: barcode,
            current_stock: Math.max(0, qtyIn),
            unit: finalUnit,
            location_id: "loc-wh-merak",
            maker: finalMaker,
            vessel_compatibility: finalVessel
          };

          try {
            if (onUpdatePart) {
              await onUpdatePart(match.id, updatedPayload);
            } else {
              await api.updateSparePart(match.id, updatedPayload);
            }
          } catch (pErr) {
            console.warn("Could not update spare part in master:", pErr);
          }

          const mIdx = localParts.findIndex(p => p && p.id === match.id);
          if (mIdx >= 0) {
            localParts[mIdx] = { ...localParts[mIdx], ...updatedPayload };
          }
        } else {
          const newPartId = (pId && !pId.startsWith("temp-") && !pId.startsWith("item-")) ? pId : `sp-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`;
          barcodeCache[newPartId] = barcode;
          cacheChanged = true;
          itm.spare_part_id = newPartId;
          itm.barcode = barcode;

          const newPartPayload: Partial<SparePart> = {
            id: newPartId,
            part_name: pName || "Suku Cadang Inbound",
            part_number: finalPn,
            sku: finalSku,
            barcode: barcode,
            unit: finalUnit,
            category: finalCat,
            maker: finalMaker,
            brand: "OEM",
            minimum_stock: 2,
            maximum_stock: 100,
            reorder_point: 5,
            current_stock: Math.max(0, qtyIn),
            reserved_stock: 0,
            location_id: "loc-wh-merak",
            vessel_compatibility: finalVessel,
            description: editKeeperNotes || itm.keeper_notes || (itm as any).description || `Suku cadang dari Inbound [PO: ${editPoNum.trim()}] (Lokasi: WAREHOUSE MERAK)`
          };

          try {
            if (onAddPart) {
              await onAddPart(newPartPayload);
            } else {
              await api.createSparePart(newPartPayload);
            }
          } catch (cErr) {
            console.warn("Could not create spare part in master:", cErr);
          }

          localParts.push(newPartPayload as SparePart);
        }

        // Also push to Catalog Sparepart
        syncNewPartToCatalog({
          id: itm.spare_part_id || match?.id,
          part_name: pName || match?.part_name || "Suku Cadang",
          part_number: finalPn,
          sku: finalSku,
          barcode: barcode,
          unit: finalUnit,
          category: finalCat,
          location_id: "loc-wh-merak",
          maker: finalMaker,
          vessel_compatibility: finalVessel,
          current_stock: Math.max(0, qtyIn)
        });
      }

      if (cacheChanged) {
        try {
          localStorage.setItem("wms_part_barcode_cache", JSON.stringify(barcodeCache));
        } catch {}
      }

      const payload = {
        purchase_order_num: editPoNum.trim(),
        delivery_note_num: editDnNum.trim() || "-",
        vendor_name: editVendorName.trim() || "Vendor Logistik",
        vessel_name: editVesselName,
        received_date: editReceivedDate || new Date().toISOString().split("T")[0],
        status: editStatus,
        keeper_notes: editKeeperNotes,
        photo_evidence_url: editPhotoUrl,
        items: updatedItems
      };

      await onVerifyReceiving(editingReceiving.id, payload as any);

      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new CustomEvent("catalog_updated"));

      setIsEditModalOpen(false);
      setEditingReceiving(null);
      alert("✅ Data penerimaan berhasil diperbarui & disinkronkan ke:\n1. SPARE PART MASTER\n2. CATALOG SPAREPART");
    } catch (err: any) {
      console.error("Gagal menyimpan perubahan:", err);
      alert(err.message || "Gagal menyimpan perubahan.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const [uploadingRowId, setUploadingRowId] = useState<string | null>(null);

  const handleUploadRowPhoto = async (e: React.ChangeEvent<HTMLInputElement>, rec: InboundReceiving) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingRowId(rec.id);
    try {
      const finalUrl = await uploadPhotoFile(file);
      const updatedItems = (rec.items || []).map((itm, idx) => {
        if (idx === 0 || !itm.photo_url) {
          return { ...itm, photo_url: finalUrl };
        }
        return itm;
      });

      await onVerifyReceiving(rec.id, {
        status: rec.status,
        items: updatedItems,
        photo_evidence_url: finalUrl,
        keeper_notes: rec.keeper_notes
      } as any);

      alert("Foto bukti fisik berhasil diunggah dan disimpan ke Supabase!");
    } catch (err: any) {
      console.error("Gagal mengunggah foto:", err);
      alert(err.message || "Gagal mengunggah foto.");
    } finally {
      setUploadingRowId(null);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, targetItemIdx?: number) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const finalUrl = await uploadPhotoFile(file);

      if (targetItemIdx !== undefined) {
        setManualItems(prev => {
          const up = [...prev];
          up[targetItemIdx].photo_url = finalUrl;
          return up;
        });
      } else {
        setManualPhotoUrl(finalUrl);
        // Also attach to first manual item if empty
        setManualItems(prev => {
          const up = [...prev];
          if (up[0] && !up[0].photo_url) {
            up[0].photo_url = finalUrl;
          }
          return up;
        });
      }
    } catch (err) {
      console.error("Gagal membaca file gambar:", err);
      alert("Gagal membaca file gambar.");
    }
  };

  const handleOpenVerifyModal = (rec: InboundReceiving) => {
    setActiveReceiving(rec);
    setDetailTab("items");
    setVerificationItems(
      rec.items.map(itm => ({
        ...itm,
        qty_received: itm.qty_received || itm.qty_ordered,
        qty_rejected: itm.qty_rejected || 0,
        qc_status: itm.qc_status || "Verified",
        reject_reason: itm.reject_reason || "",
        item_matched: itm.item_matched || "Sesuai",
        keeper_notes: itm.keeper_notes || ""
      }))
    );
    setOverallStatus(rec.status === ReceivingStatus.PENDING ? ReceivingStatus.ACCEPTED : rec.status);
    setOverallRejectReason(rec.reject_reason || "");
    setReturnNoteNum(rec.return_note_num || "");
    setPhotoUploaded(!!rec.photo_evidence_url);
    setSignatureDataUrl((rec as any).signature_data_url || "");
    setDetailKeeperNotes(rec.keeper_notes || "");
  };

  const handleItemQtyChange = (idx: number, qtyReceived: number) => {
    const updated = [...verificationItems];
    const ordered = updated[idx].qty_ordered;
    const diff = ordered - qtyReceived;
    
    updated[idx].qty_received = Math.max(0, qtyReceived);
    updated[idx].qty_rejected = Math.max(0, diff);

    if (updated[idx].item_matched === "Tidak Sesuai" || updated[idx].qty_rejected > 0) {
      updated[idx].qc_status = "Rejected";
      updated[idx].qty_matched_status = updated[idx].item_matched === "Tidak Sesuai" ? "Item Tidak Sesuai" : `QTY Kurang (-${diff})`;
      if (!updated[idx].reject_reason) {
        updated[idx].reject_reason = updated[idx].item_matched === "Tidak Sesuai" ? "Spesifikasi item tidak sesuai SPK" : "Selisih QTY fisik saat penerimaan gudang";
      }
    } else if (qtyReceived > ordered) {
      updated[idx].qc_status = "Verified";
      updated[idx].qty_matched_status = `QTY Lebih (+${qtyReceived - ordered})`;
      updated[idx].reject_reason = "";
    } else {
      updated[idx].qc_status = "Verified";
      updated[idx].qty_matched_status = "QTY Sesuai";
      updated[idx].reject_reason = "";
    }
    setVerificationItems(updated);

    const anyNotMatched = updated.some(u => u.item_matched === "Tidak Sesuai" || u.qty_rejected > 0);
    const allNotMatched = updated.every(u => u.item_matched === "Tidak Sesuai" || u.qty_received === 0);

    if (allNotMatched) {
      setOverallStatus(ReceivingStatus.FULL_REJECT);
    } else if (anyNotMatched) {
      setOverallStatus(ReceivingStatus.PARTIAL_REJECT);
    } else {
      setOverallStatus(ReceivingStatus.ACCEPTED);
    }
  };

  const handleCommitVerification = async () => {
    if (!activeReceiving) return;

    try {
      const existingLogs = activeReceiving.audit_logs || [];
      const statusChanged = activeReceiving.status !== overallStatus;
      
      const newLogEntry = {
        timestamp: new Date().toISOString(),
        username: role === UserRole.SUPER_ADMIN ? "Super Admin" : "Penjaga Gudang",
        action: overallStatus === ReceivingStatus.ACCEPTED 
          ? "Verifikasi Gudang Disimpan (Lengkap & Sesuai)" 
          : statusChanged 
          ? `Status Diubah Menjadi ${overallStatus}` 
          : "Pemeriksaan Gudang Diperbarui",
        notes: detailKeeperNotes || (overallStatus === ReceivingStatus.ACCEPTED ? "Fisik & QTY Terverifikasi Sesuai" : "Terdapat catatan fisik / ketidaksesuaian barang"),
        status_before: activeReceiving.status,
        status_after: overallStatus
      };

      const updatedLogs = [newLogEntry, ...existingLogs];

      await onVerifyReceiving(activeReceiving.id, {
        status: overallStatus,
        items: verificationItems,
        reject_reason: overallRejectReason || (overallStatus !== ReceivingStatus.ACCEPTED ? "Pemeriksaan fisik gudang mencatat ketidaksesuaian/selisih QTY" : ""),
        return_note_num: overallStatus !== ReceivingStatus.ACCEPTED ? returnNoteNum || `RET-${Date.now().toString().slice(-4)}` : "",
        signature_data_url: signatureDataUrl,
        keeper_notes: detailKeeperNotes,
        completion_date: overallStatus === ReceivingStatus.ACCEPTED ? (activeReceiving.completion_date || new Date().toISOString()) : undefined,
        audit_logs: updatedLogs
      } as any);

      setActiveReceiving(null);
    } catch (err: any) {
      alert(err.message || "Gagal menyimpan verifikasi penerimaan gudang");
    }
  };

  const handleConfirmResolveToAccepted = async () => {
    if (!activeReceiving) return;
    if (!resolveConfirmed) {
      alert("Harap centang persetujuan verifikasi fisik barang sebelum melanjutkan.");
      return;
    }

    const updatedItems = verificationItems.map(itm => ({
      ...itm,
      qty_received: itm.qty_ordered,
      qty_rejected: 0,
      item_matched: "Sesuai" as const,
      qc_status: "Verified" as const,
      qty_matched_status: "QTY Sesuai",
      reject_reason: ""
    }));

    const resolveLogEntry = {
      timestamp: new Date().toISOString(),
      username: role === UserRole.SUPER_ADMIN ? "Super Admin" : "Penjaga Gudang",
      action: "Status Diubah Menjadi Sesuai / Lengkap",
      notes: resolveNotes || "Barang susulan diterima dan terverifikasi lengkap.",
      status_before: activeReceiving.status,
      status_after: ReceivingStatus.ACCEPTED
    };

    const updatedLogs = [resolveLogEntry, ...(activeReceiving.audit_logs || [])];

    try {
      const compDate = resolveCompletionDate ? new Date(resolveCompletionDate).toISOString() : new Date().toISOString();

      await onVerifyReceiving(activeReceiving.id, {
        status: ReceivingStatus.ACCEPTED,
        items: updatedItems,
        keeper_notes: detailKeeperNotes ? `${detailKeeperNotes}\n[UPDATE SESUAI]: ${resolveNotes}` : `[UPDATE SESUAI]: ${resolveNotes}`,
        completion_date: compDate,
        audit_logs: updatedLogs
      } as any);

      setActiveReceiving(null);
      setIsResolveModalOpen(false);
      alert("Berhasil memperbarui status penerimaan barang menjadi SESUAI & LENGKAP.");
    } catch (err: any) {
      alert(err.message || "Gagal memperbarui status penerimaan barang.");
    }
  };

  // Submit SPK-based Receiving Verification (Tanpa Approval)
  const handleCreateInboundFromSpk = async () => {
    if (!selectedSpkNumber) {
      alert("Pilih nomor SPK terlebih dahulu.");
      return;
    }

    if (spkItemsCheck.length === 0) {
      alert("Tidak ada barang dalam SPK yang dipilih.");
      return;
    }

    try {
      const selectedSpk = availableSpks.find(s => s.spk_number === selectedSpkNumber);
      
      let hasMismatch = false;
      let hasDiscrepancy = false;
      let allRejected = true;

      const itemsToSave = spkItemsCheck.map((item, idx) => {
        const qtyOrdered = Number(item.qty_spk) || 0;
        const qtyReceived = Number(item.qty_received) || 0;
        const qtyRejected = Math.max(0, qtyOrdered - qtyReceived);
        const isMatched = item.item_matched === "Sesuai";

        if (!isMatched) hasMismatch = true;
        if (qtyReceived < qtyOrdered || qtyReceived > qtyOrdered) hasDiscrepancy = true;
        if (isMatched && qtyReceived >= qtyOrdered) allRejected = false;

        let qtyStatus = "QTY Sesuai";
        if (qtyReceived < qtyOrdered) qtyStatus = `QTY Kurang (-${qtyOrdered - qtyReceived})`;
        else if (qtyReceived > qtyOrdered) qtyStatus = `QTY Lebih (+${qtyReceived - qtyOrdered})`;

        const itemQcStatus: "Verified" | "Rejected" = (!isMatched || qtyRejected > 0) ? "Rejected" : "Verified";
        const defaultNotes = !isMatched 
          ? "Item fisik tidak sesuai dengan spesifikasi SPK" 
          : qtyRejected > 0 
          ? `Terdapat selisih QTY fisik (-${qtyRejected})` 
          : "Pemeriksaan fisik barang oleh penjaga gudang sesuai";

        const pNum = (item.part_number || "").trim() || "-";
        const pName = (item.spare_part_name || "").trim();
        const existingPart = findMatchingPart(item.spare_part_id, pNum, pName, parts);

        let resolvedBarcode = existingPart?.barcode || (item as any).barcode;
        if (!resolvedBarcode) {
          resolvedBarcode = `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
        }

        // Auto-register to catalog if new
        if (!existingPart && (pName || (pNum && pNum !== "-"))) {
          const newPartId = (item.spare_part_id && !item.spare_part_id.startsWith("temp-") && !item.spare_part_id.startsWith("item-")) ? item.spare_part_id : `sp-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`;
          syncNewPartToCatalog({
            id: newPartId,
            part_name: pName || "Suku Cadang SPK",
            part_number: pNum,
            barcode: resolvedBarcode,
            category: "Main Engine Parts",
            description: `Suku cadang dari penerimaan SPK ${selectedSpkNumber}`
          });
        }

        return {
          spare_part_id: existingPart?.id || item.spare_part_id,
          spare_part_name: item.spare_part_name,
          part_number: pNum,
          barcode: resolvedBarcode,
          qty_ordered: qtyOrdered,
          qty_received: qtyReceived,
          qty_rejected: qtyRejected,
          qc_status: itemQcStatus,
          item_matched: item.item_matched,
          qty_matched_status: qtyStatus,
          keeper_notes: (item.keeper_notes || "").trim() || defaultNotes,
          reject_reason: !isMatched ? "Item fisik tidak sesuai SPK" : (qtyRejected > 0 ? `Selisih QTY (-${qtyRejected})` : undefined)
        };
      });

      let calculatedStatus: ReceivingStatus = ReceivingStatus.ACCEPTED;
      if (allRejected) {
        calculatedStatus = ReceivingStatus.FULL_REJECT;
      } else if (hasMismatch || hasDiscrepancy) {
        calculatedStatus = ReceivingStatus.PARTIAL_REJECT;
      }

      const defaultOverallNotes = calculatedStatus === ReceivingStatus.ACCEPTED
        ? "Verifikasi fisik & QTY penjaga gudang sesuai. Barang siap digunakan untuk TUG 5."
        : calculatedStatus === ReceivingStatus.PARTIAL_REJECT
        ? "Pemeriksaan fisik mencatat sebagian item tidak sesuai atau ada selisih QTY."
        : "Pemeriksaan fisik mencatat seluruh barang tidak sesuai / ditolak.";

      const initialLogs = [{
        timestamp: new Date().toISOString(),
        username: role === UserRole.SUPER_ADMIN ? "Super Admin" : "Penjaga Gudang",
        action: "Penerimaan Dicatat",
        notes: (keeperOverallNotes || "").trim() || defaultOverallNotes,
        status_before: "-",
        status_after: calculatedStatus
      }];

      await onAddReceiving({
        purchase_order_num: selectedSpkNumber,
        spk_number: selectedSpkNumber,
        spk_id: selectedSpk?.id,
        delivery_note_num: deliveryNoteNum || `DN-SPK-${Math.floor(1000 + Math.random() * 9000)}`,
        vendor_id: "vnd-spk",
        vendor_name: selectedSpk?.vessels?.[0]?.vessel_name ? `Kapal ${selectedSpk.vessels[0].vessel_name}` : (selectedSpk as any)?.vessel_name ? `Kapal ${(selectedSpk as any).vessel_name}` : "Vendor Logistik BAG",
        vessel_name: selectedSpk?.vessels?.[0]?.vessel_name || (selectedSpk as any)?.vessel_name || "MV. KARTINI BARUNA",
        items: itemsToSave.map(itm => ({
          ...itm,
          vessel_name: selectedSpk?.vessels?.[0]?.vessel_name || (selectedSpk as any)?.vessel_name || "MV. KARTINI BARUNA"
        })),
        status: calculatedStatus,
        keeper_notes: (keeperOverallNotes || "").trim() || defaultOverallNotes,
        received_date: spkReceivedDate ? String(spkReceivedDate).split("T")[0] : new Date().toISOString().split("T")[0],
        completion_date: calculatedStatus === ReceivingStatus.ACCEPTED ? new Date().toISOString() : undefined,
        audit_logs: initialLogs
      });

      setIsNewRecOpen(false);
      setSelectedSpkNumber("");
      setDeliveryNoteNum("");
      setSpkReceivedDate(new Date().toISOString().split("T")[0]);
      setSpkItemsCheck([]);
      setKeeperOverallNotes("");
    } catch(e: any) {
      alert(e.message || "Gagal menyimpan penerimaan barang SPK");
    }
  };

  const handleCreateInboundPo = async () => {
    if (!manualPoNum.trim()) {
      alert("Nomor PO / Referensi Dokumen wajib diisi!");
      return;
    }

    if (manualItems.length === 0) {
      alert("Tambahkan minimal 1 item barang.");
      return;
    }

    for (let i = 0; i < manualItems.length; i++) {
      const itm = manualItems[i];
      if (!itm.spare_part_name.trim()) {
        alert(`Nama item pada baris #${i + 1} tidak boleh kosong!`);
        return;
      }
      if (!itm.qty || itm.qty <= 0) {
        alert(`Jumlah QTY pada baris #${i + 1} harus lebih dari 0!`);
        return;
      }
    }

    setIsSavingManual(true);
    try {
      const preparedItems = [];
      const newItemsCreated: string[] = [];

      for (let i = 0; i < manualItems.length; i++) {
        const itm = manualItems[i];
        let finalPartId = itm.spare_part_id;
        const finalPartName = itm.spare_part_name.trim();
        const finalPartNum = itm.part_number.trim() || "-";
        const finalUnit = itm.unit || "PCS";
        const finalCat = itm.category || "General Spares";
        const finalLoc = itm.location_id || "loc-wh-merak";

        // Check if item already exists in parts by ID, part_number, or exact part_name
        let existingPart = findMatchingPart(finalPartId, finalPartNum, finalPartName, parts);

        if (existingPart) {
          finalPartId = existingPart.id;
        } else {
          // If not in database, create new sparepart in Master and Catalog!
          const newPartId = `sp-${Date.now()}-${i}-${Math.floor(Math.random() * 1000)}`;
          finalPartId = newPartId;
          const uniqueBarcode = `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
          const newPartPayload: Partial<SparePart> = {
            id: newPartId,
            part_name: finalPartName,
            part_number: finalPartNum,
            sku: `SKU-${finalPartNum.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`,
            barcode: uniqueBarcode,
            unit: finalUnit,
            category: finalCat,
            vendor_id: manualVendorId || "vnd-1",
            brand: "Generic",
            maker: manualVendorName.trim() || "OEM / Supplier",
            minimum_stock: 2,
            maximum_stock: 100,
            reorder_point: 5,
            current_stock: 0,
            reserved_stock: 0,
            location_id: finalLoc,
            description: `Suku cadang baru dari penerimaan manual PO ${manualPoNum}`
          };

          // 1. Create in Sparepart Master Database
          if (onAddPart) {
            try {
              await onAddPart(newPartPayload);
            } catch (pErr) {
              console.warn("onAddPart error, trying fallback api.createSparePart:", pErr);
              await api.createSparePart(newPartPayload);
            }
          } else {
            await api.createSparePart(newPartPayload);
          }

          // 2. Sync to Catalog Sparepart (localStorage and events)
          syncNewPartToCatalog({
            id: newPartId,
            part_name: finalPartName,
            part_number: finalPartNum,
            sku: newPartPayload.sku,
            barcode: uniqueBarcode,
            unit: finalUnit,
            category: finalCat,
            location_id: finalLoc,
            description: newPartPayload.description
          });

          newItemsCreated.push(finalPartName);
        }

        preparedItems.push({
          spare_part_id: finalPartId,
          spare_part_name: finalPartName,
          part_number: finalPartNum,
          unit: finalUnit,
          qty_ordered: Number(itm.qty),
          qty_received: Number(itm.qty),
          qty_rejected: 0,
          qc_status: "Verified" as const,
          item_matched: "Sesuai" as const,
          qty_matched_status: "QTY Sesuai",
          keeper_notes: itm.keeper_notes ? `[Input Manual] ${itm.keeper_notes}` : "Input manual penyerahan penerimaan gudang",
          photo_url: itm.photo_url || manualPhotoUrl || "",
          vessel_name: manualVesselName || "MV. KARTINI BARUNA"
        });
      }

      // Check vendor registration: Auto-register if new vendor!
      const trimmedVendorName = manualVendorName.trim();
      let finalVendorId = manualVendorId;
      let vendorCreatedMsg = "";

      if (trimmedVendorName) {
        const existingVendor = (vendors || []).find(v => v.name.trim().toLowerCase() === trimmedVendorName.toLowerCase());
        if (existingVendor) {
          finalVendorId = existingVendor.id;
        } else {
          // Auto-generate new vendor in database
          const cleanVName = trimmedVendorName.replace(/^pt\.?\s*/i, "").replace(/^cv\.?\s*/i, "").trim();
          const initials = cleanVName.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "VND";
          const newVendorCode = `VND-${initials}-${Math.floor(100 + Math.random() * 900)}`;
          const slug = cleanVName.toLowerCase().replace(/[^a-z0-9]/g, "-").slice(0, 20).replace(/-+$/, "");
          const newVendorId = `vnd-${slug || "custom"}-${Date.now().toString().slice(-4)}`;

          const newVendorData: Partial<Vendor> = {
            id: newVendorId,
            name: trimmedVendorName,
            code: newVendorCode,
            contactPerson: "PIC Supplier",
            contact_person: "PIC Supplier",
            phone: "-",
            email: "-",
            address: "Terdaftar dari Penerimaan Inbound"
          };

          try {
            if (onAddVendor) {
              await onAddVendor(newVendorData);
            } else {
              await api.createVendor(newVendorData);
            }
            finalVendorId = newVendorId;
            vendorCreatedMsg = `\n\n🏢 Vendor Baru "${trimmedVendorName}" (Kode: ${newVendorCode}) telah resmi didaftarkan ke Sparepart Master (Registered Vendors)!`;
          } catch (vErr) {
            console.warn("Failed to auto-register vendor:", vErr);
          }
        }
      }

      // Create Receiving Inbound record
      const initialLogs = [{
        timestamp: new Date().toISOString(),
        username: role === UserRole.SUPER_ADMIN ? "Super Admin" : "Penjaga Gudang",
        action: "Penerimaan Manual Dicatat (Non-SPK)",
        notes: manualOverallNotes || `Input penerimaan manual ${preparedItems.length} item [Kapal: ${manualVesselName || "Umum"}]. Fisik barang langsung terverifikasi lengkap di stok gudang.`,
        status_before: "-",
        status_after: ReceivingStatus.ACCEPTED
      }];

      const overallPhotoEvidence = manualPhotoUrl || preparedItems.find(i => i.photo_url)?.photo_url || "";

      await onAddReceiving({
        purchase_order_num: manualPoNum.trim(),
        delivery_note_num: manualDnNum.trim() || `DN-MANUAL-${Math.floor(1000 + Math.random() * 9000)}`,
        vendor_id: finalVendorId || "vnd-manual",
        vendor_name: trimmedVendorName || "Vendor Logistik",
        vessel_name: manualVesselName || "MV. KARTINI BARUNA",
        items: preparedItems,
        status: ReceivingStatus.ACCEPTED,
        photo_evidence_url: overallPhotoEvidence,
        keeper_notes: manualOverallNotes || `Penerimaan barang fisik manual gudang terverifikasi langsung untuk ${manualVesselName || "Kapal"}.`,
        received_date: manualReceivedDate ? String(manualReceivedDate).split("T")[0] : new Date().toISOString().split("T")[0],
        completion_date: new Date().toISOString(),
        audit_logs: initialLogs
      });

      setIsNewRecOpen(false);
      setManualPoNum("");
      setManualDnNum("");
      setManualReceivedDate(new Date().toISOString().split("T")[0]);
      setManualVendorName("");
      setManualVendorId("");
      setIsVendorSearchOpen(false);
      setManualVesselName("MV. KARTINI BARUNA");
      setManualPhotoUrl("");
      setManualOverallNotes("");
      setManualItems([createInitialManualItem()]);

      const newMsg = newItemsCreated.length > 0 
        ? `\n\n✨ ${newItemsCreated.length} item baru telah otomatis didaftarkan ke Sparepart Master & Catalog Sparepart:\n• ${newItemsCreated.join("\n• ")}`
        : "";
      alert(`✅ Berhasil menyimpan penerimaan manual (${preparedItems.length} item)!${vendorCreatedMsg}${newMsg}`);
    } catch (e: any) {
      alert(e.message || "Gagal menyimpan penerimaan barang manual");
    } finally {
      setIsSavingManual(false);
    }
  };

  const filtered = useMemo(() => {
    return (receivingList || []).filter(r => {
      if (!r) return false;

      // Date Filter
      const recDate = (r.received_date || (r as any).completion_date || (r as any).created_at || "").trim();
      if (datePreset !== "ALL" && datePreset !== "CUSTOM") {
        if (!recDate.startsWith(datePreset)) return false;
      }
      if (startDate && recDate && recDate < startDate) return false;
      if (endDate && recDate && recDate > endDate) return false;

      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const poNum = r.purchase_order_num || "";
      const spkNum = r.spk_number || "";
      const dnNum = r.delivery_note_num || "";
      const vName = r.vendor_name || "";
      const vesName = r.vessel_name || "";
      return poNum.toLowerCase().includes(q) || 
             spkNum.toLowerCase().includes(q) ||
             dnNum.toLowerCase().includes(q) || 
             vName.toLowerCase().includes(q) ||
             vesName.toLowerCase().includes(q);
    });
  }, [receivingList, search, datePreset, startDate, endDate]);

  const recTotalPages = Math.ceil(filtered.length / recPerPage);
  const paginatedRec = filtered.slice((recPage - 1) * recPerPage, recPage * recPerPage);

  const isAllPageSelected = paginatedRec.length > 0 && paginatedRec.every(r => selectedRecIds.includes(r.id));
  const isSomePageSelected = paginatedRec.some(r => selectedRecIds.includes(r.id));

  const handleSelectAllPage = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const pageIds = paginatedRec.map(r => r.id);
      const combined = Array.from(new Set([...selectedRecIds, ...pageIds]));
      setSelectedRecIds(combined);
    } else {
      const pageIds = new Set(paginatedRec.map(r => r.id));
      setSelectedRecIds(selectedRecIds.filter(id => !pageIds.has(id)));
    }
  };

  const handleToggleSelectRow = (id: string, e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.target.checked) {
      setSelectedRecIds(prev => [...prev, id]);
    } else {
      setSelectedRecIds(prev => prev.filter(item => item !== id));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedRecIds.length === 0 || !onDeleteReceiving) return;
    const confirmMsg = `Apakah Anda yakin ingin menghapus ${selectedRecIds.length} data Penerimaan Barang yang dichecklist?`;
    if (!confirm(confirmMsg)) return;

    setIsBulkDeleting(true);
    const totalToDelete = selectedRecIds.length;
    try {
      for (const id of selectedRecIds) {
        await onDeleteReceiving(id);
      }
      setSelectedRecIds([]);
      alert(`Berhasil menghapus ${totalToDelete} data Penerimaan Barang.`);
    } catch (err: any) {
      console.error("Bulk delete error:", err);
      alert("Terjadi kesalahan saat menghapus data Penerimaan Barang.");
    } finally {
      setIsBulkDeleting(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-50 border-l border-slate-200">
      
      {/* Module Title Header */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shrink-0 shadow-xs">
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-display font-black text-slate-900 uppercase tracking-tight flex items-center gap-2.5">
            <ArrowDownLeft className="w-5 h-5 text-blue-600 shrink-0" />
            <span>Receiving (Inbound) — Penerimaan Barang Gudang</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1 font-sans font-medium">
            Pengecekan fisik barang datang berdasarkan list SPK (Kesesuaian Item, QTY, Catatan Penjaga Gudang — Langsung Terverifikasi Tanpa Approval)
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2.5 shrink-0 flex-wrap sm:flex-nowrap">
          {isSuperAdmin && (
            <button
              type="button"
              disabled={pushingRecId === "ALL"}
              onClick={() => {
                if (receivingList.length === 0) {
                  alert("Tidak ada data penerimaan barang masuk.");
                  return;
                }
                if (confirm(`Push semua barang dari ${receivingList.length} penerimaan ke Spare Part Master & Catalog Sparepart?`)) {
                  handlePushAllReceivingToMasterAndCatalog();
                }
              }}
              className="flex items-center justify-center gap-2 whitespace-nowrap bg-gradient-to-r from-indigo-700 via-indigo-600 to-blue-600 hover:from-indigo-600 hover:to-blue-500 text-white font-mono text-[11px] uppercase font-extrabold px-4 py-2.5 rounded-lg shadow-sm hover:shadow-indigo-500/25 transition-all cursor-pointer border border-indigo-400/40 disabled:opacity-50"
              title="Push semua item dari seluruh penerimaan masuk ke Master & Catalog"
            >
              <UploadCloud className="w-4 h-4 text-white shrink-0" />
              <span>{pushingRecId === "ALL" ? "Pushing Semua..." : "Push Semua ke Master & Catalog"}</span>
            </button>
          )}

          {role !== UserRole.VESSEL_CREW && role !== UserRole.VIEWER && (
            <button
              onClick={() => {
                setReceivingSourceMode("spk");
                setIsNewRecOpen(true);
              }}
              className="flex items-center justify-center gap-2 whitespace-nowrap bg-blue-600 hover:bg-blue-500 text-white font-mono text-[11px] uppercase font-extrabold px-4 py-2.5 rounded-lg shadow-sm hover:shadow-blue-500/20 transition-all cursor-pointer"
            >
              <ClipboardCheck className="w-4 h-4 text-blue-200 shrink-0" />
              <span>Terima Barang Datang (List SPK)</span>
            </button>
          )}
        </div>
      </div>

      {/* Advanced Search & Filter Bar */}
      <section className="bg-white border-b border-slate-200 px-6 py-4 flex flex-col gap-3 shrink-0 shadow-xs no-print">
        {/* Row 1: Search and Counter */}
        <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
          <div className="relative w-full sm:w-96">
            <input
              type="text"
              placeholder="Cari No. SPK, No. PO, Surat Jalan, atau nama vendor..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 text-slate-800 py-2.5 pr-3 pl-9 text-xs rounded-lg outline-none focus:border-blue-600 focus:bg-white placeholder:text-slate-400 font-sans font-medium"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          <div className="ml-auto text-[10px] text-slate-500 font-mono tracking-wider font-extrabold uppercase flex items-center gap-2">
            <Boxes className="w-4 h-4 text-blue-600" />
            <span>Menampilkan <strong className="text-slate-900 font-black">{filtered.length}</strong> dari {(receivingList || []).length} Data Penerimaan</span>
          </div>
        </div>

        {/* Row 2: Periode Bulan & Tahun + Custom Date Picker */}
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
                      setStartDate("");
                      setEndDate("");
                    }
                  }}
                  className="bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold font-sans rounded-lg pl-3 pr-8 py-1.5 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all cursor-pointer appearance-none"
                  title="Pilih Bulan & Tahun Periode Penerimaan Inbound"
                >
                  <option value="ALL">Semua Periode ({(receivingList || []).length} Data)</option>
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
                className="bg-white border border-slate-200 rounded px-2 py-1 text-[11px] font-mono font-semibold text-slate-700 focus:outline-none focus:border-blue-500"
                title="Tanggal Penerimaan Dari"
              />
              <span className="text-[10px] font-bold text-slate-400 font-mono">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setDatePreset("CUSTOM");
                }}
                className="bg-white border border-slate-200 rounded px-2 py-1 text-[11px] font-mono font-semibold text-slate-700 focus:outline-none focus:border-blue-500"
                title="Tanggal Penerimaan Sampai"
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
        </div>
      </section>

      {/* Main Receiving Orders Data Grid */}
      <section className="flex-1 flex flex-col min-h-0 bg-white">
        
        {/* Bulk Delete Action Bar */}
        {selectedRecIds.length > 0 && onDeleteReceiving && (
          <div className="bg-rose-50 border-b border-rose-200 px-6 py-2.5 flex items-center justify-between shadow-xs sticky top-0 z-20">
            <div className="flex items-center gap-2 font-mono text-xs text-rose-900 font-extrabold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Terpilih <span className="bg-rose-200 text-rose-950 px-2 py-0.5 rounded font-black">{selectedRecIds.length}</span> Data Penerimaan</span>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs">
              <button
                type="button"
                onClick={() => setSelectedRecIds([])}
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
                <span>{isBulkDeleting ? "Menghapus..." : `Hapus (${selectedRecIds.length}) Terpilih`}</span>
              </button>
            </div>
          </div>
        )}

        <div className="px-6 py-3.5 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2 text-slate-700">
            <Truck className="w-4 h-4 text-blue-600" />
            <span className="text-xs font-bold uppercase font-mono tracking-widest">
              Daftar Log Audit Penerimaan Barang Datang Gudang
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-auto pb-16">
          {filtered.length === 0 ? (
            <div className="p-12 text-center text-slate-500 text-xs italic font-mono uppercase">
              Belum ada rekor penerimaan barang yang terdaftar.
            </div>
          ) : (
             <table className="w-full text-xs text-left border-collapse">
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
                  <th className="p-3 whitespace-nowrap">No. SPK / Ref Pekerjaan</th>
                  <th className="p-3 whitespace-nowrap">No. Surat Jalan (DN)</th>
                  <th className="p-3">Vendor &amp; Kapal Tujuan</th>
                  <th className="p-3 text-center whitespace-nowrap">Bukti Foto Fisik</th>
                  <th className="p-3">Jumlah Item &amp; QTY Datang</th>
                  <th className="p-3 whitespace-nowrap">Tanggal Penerimaan</th>
                  <th className="p-3 text-center whitespace-nowrap">Status Verifikasi</th>
                  <th className="p-3 text-right no-print whitespace-nowrap">Aksi &amp; Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-semibold text-slate-800">
                {paginatedRec.map((item, idx) => {
                  const itemsCount = item.items.length;
                  const totalUnitsReceived = item.items.reduce((sum, i) => sum + (i.qty_received || i.qty_ordered || 0), 0);
                  const totalUnitsOrdered = item.items.reduce((sum, i) => sum + (i.qty_ordered || 0), 0);
                  const hasDiscrepancy = item.items.some(i => (i.qty_received || 0) < (i.qty_ordered || 0));
                  const isSelected = selectedRecIds.includes(item.id);

                  return (
                    <tr 
                      key={item.id} 
                      className={`transition-colors font-semibold ${
                        isSelected ? "bg-rose-50/60" : "hover:bg-blue-50/40"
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
                      <td className="p-3 text-center text-slate-500 font-mono font-bold">{(recPage - 1) * recPerPage + idx + 1}</td>
                      <td className="p-3 font-mono text-blue-700 font-extrabold whitespace-nowrap">
                        {item.spk_number || item.purchase_order_num}
                        {item.spk_number && (
                          <span className="block text-[9px] text-emerald-700 font-mono font-bold">
                            Ref SPK Terhubung
                          </span>
                        )}
                      </td>
                      <td className="p-3 font-mono text-slate-600 whitespace-nowrap">{item.delivery_note_num}</td>
                      <td className="p-3.5 truncate max-w-[190px]">
                        <span className="font-bold text-slate-900 block truncate" title={item.vendor_name}>{item.vendor_name}</span>
                        {(() => {
                          const vName = item.vessel_name || item.items?.find((i: any) => i && i.vessel_name)?.vessel_name;
                          if (vName) {
                            return (
                              <span className="inline-flex items-center gap-1 mt-1 text-[9.5px] font-mono font-bold text-sky-800 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200" title={`Kapal Tujuan: ${vName}`}>
                                <Ship className="w-3 h-3 text-sky-600 shrink-0" />
                                <span className="truncate max-w-[145px]">{vName}</span>
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </td>
                      
                      {/* DEDICATED PHOTO EVIDENCE COLUMN */}
                      <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                        {(() => {
                          const itemPhoto = item.photo_evidence_url || item.items?.find((i: any) => i && i.photo_url)?.photo_url;
                          if (itemPhoto) {
                            return (
                              <div className="inline-flex flex-col items-center gap-1 group">
                                <div 
                                  className="relative w-12 h-12 rounded-lg overflow-hidden border-2 border-blue-400 group-hover:border-blue-600 shadow-xs transition-all bg-slate-100 flex items-center justify-center cursor-pointer"
                                  onClick={() => setPreviewPhotoModal(itemPhoto)}
                                  title="Klik untuk memperbesar / melihat foto bukti fisik"
                                >
                                  <img 
                                    src={itemPhoto} 
                                    alt="Bukti Fisik" 
                                    className="w-full h-full object-cover group-hover:scale-110 transition-transform" 
                                  />
                                  <div className="absolute inset-0 bg-blue-900/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                    <Maximize2 className="w-3.5 h-3.5 text-white" />
                                  </div>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewPhotoModal(itemPhoto)}
                                    className="text-[9.5px] font-mono font-bold text-blue-700 hover:text-blue-900 cursor-pointer"
                                  >
                                    Lihat
                                  </button>
                                  <span className="text-[9px] text-slate-300">•</span>
                                  <label className="text-[9.5px] font-mono font-bold text-slate-500 hover:text-blue-600 cursor-pointer">
                                    Ganti
                                    <input 
                                      type="file" 
                                      accept="image/*" 
                                      className="hidden" 
                                      onChange={(e) => handleUploadRowPhoto(e, item)} 
                                    />
                                  </label>
                                </div>
                              </div>
                            );
                          }
                          return (
                            <label className="inline-flex flex-col items-center gap-1 text-slate-500 hover:text-blue-600 cursor-pointer group p-1.5 rounded-lg hover:bg-blue-50/70 transition-all border border-dashed border-slate-300 hover:border-blue-400">
                              <div className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-blue-100 flex items-center justify-center transition-all">
                                {uploadingRowId === item.id ? (
                                  <RefreshCw className="w-4 h-4 text-blue-600 animate-spin" />
                                ) : (
                                  <Camera className="w-4 h-4 text-slate-500 group-hover:text-blue-600" />
                                )}
                              </div>
                              <span className="text-[9px] font-mono font-bold text-blue-700 group-hover:text-blue-900">
                                {uploadingRowId === item.id ? "Mengunggah..." : "+ Upload Foto"}
                              </span>
                              <input 
                                type="file" 
                                accept="image/*" 
                                className="hidden" 
                                onChange={(e) => handleUploadRowPhoto(e, item)} 
                              />
                            </label>
                          );
                        })()}
                      </td>

                      <td className="p-3.5">
                        <span className="font-bold block text-slate-900">{itemsCount} jenis barang</span>
                        {item.items && item.items.length > 0 && (
                          <div className="text-[10px] text-slate-600 font-sans max-w-[220px] truncate" title={item.items.map(i => `${i.spare_part_name} (${i.qty_received || i.qty_ordered} ${i.unit || 'PCS'})`).join(', ')}>
                            {item.items.map(i => `${i.spare_part_name} (${i.qty_received || i.qty_ordered})`).join(' • ')}
                          </div>
                        )}
                        <span className={`text-[10px] font-mono font-bold block ${
                          item.status === ReceivingStatus.FULL_REJECT || item.items.some(i => i.item_matched === "Tidak Sesuai")
                            ? "text-rose-600 font-extrabold"
                            : hasDiscrepancy 
                            ? "text-amber-600 font-extrabold" 
                            : "text-emerald-600"
                        }`}>
                          Diterima: {totalUnitsReceived} / {totalUnitsOrdered} unit {
                            item.items.some(i => i.item_matched === "Tidak Sesuai")
                              ? "(Ada Barang Tidak Sesuai)"
                              : hasDiscrepancy 
                              ? "(Ada Selisih QTY)" 
                              : "(Lengkap)"
                          }
                        </span>
                        {item.keeper_notes && (
                          <div className="mt-1 text-[10px] font-medium text-slate-700 bg-slate-100/90 px-2 py-0.5 rounded border border-slate-200 truncate max-w-[230px]" title={item.keeper_notes}>
                            <span className="font-bold text-slate-900 font-mono">Notes:</span> {item.keeper_notes}
                          </div>
                        )}
                        {item.signature_data_url && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[9.5px] font-mono font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            <BadgeCheck className="w-3 h-3 text-emerald-600" />
                            <span>Paraf Gudang Ada</span>
                          </div>
                        )}
                      </td>
                      <td className="p-3 font-mono text-slate-600 text-xs whitespace-nowrap">
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span className="font-bold text-slate-800">
                            {(() => {
                              const dVal = item.received_date || item.created_at;
                              if (!dVal) return "-";
                              if (typeof dVal === "string" && !dVal.includes("T") && dVal.includes("-")) {
                                const [y, m, d] = dVal.split("-");
                                return `${d}/${m}/${y}`;
                              }
                              return new Date(dVal).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
                            })()}
                          </span>
                        </div>
                      </td>
                      <td className="p-3 text-center whitespace-nowrap">
                        <span className={`px-3 py-1.5 rounded-lg text-[10px] uppercase font-black tracking-wider shadow-2xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                          item.status === ReceivingStatus.ACCEPTED || item.status === ReceivingStatus.VERIFIED
                            ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                            : item.status === ReceivingStatus.PARTIAL_REJECT 
                            ? "bg-amber-100 text-amber-800 border border-amber-300"
                            : item.status === ReceivingStatus.FULL_REJECT
                            ? "bg-rose-100 text-rose-800 border border-rose-300"
                            : "bg-slate-100 text-slate-800 border border-slate-300"
                        }`}>
                          {item.status === ReceivingStatus.ACCEPTED || item.status === ReceivingStatus.VERIFIED ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>Sesuai (Siap TUG 5)</span>
                            </>
                          ) : item.status === ReceivingStatus.PARTIAL_REJECT ? (
                            <>
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>Ada Selisih / Partial</span>
                            </>
                          ) : item.status === ReceivingStatus.FULL_REJECT ? (
                            <>
                              <AlertOctagon className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                              <span>Tidak Sesuai / Ditolak</span>
                            </>
                          ) : (
                            <>
                              <Info className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                              <span>Menunggu Verifikasi</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="p-3 text-right no-print relative whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="relative inline-block text-left">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveActionId(activeActionId === item.id ? null : item.id);
                            }}
                            className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-sans font-bold transition-all duration-200 cursor-pointer shadow-xs active:scale-95 border ${
                              activeActionId === item.id
                                ? "bg-blue-600 border-blue-600 text-white shadow-md ring-2 ring-blue-500/20"
                                : "bg-white border-slate-300 hover:border-slate-400 text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                            }`}
                            title="Pilihan Aksi & Detail Penerimaan"
                          >
                            <SlidersHorizontal className={`w-3.5 h-3.5 ${activeActionId === item.id ? "text-white" : "text-blue-600"}`} />
                            <span>Aksi</span>
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${activeActionId === item.id ? 'rotate-180 text-white' : 'text-slate-400'}`} />
                          </button>

                          {activeActionId === item.id && (
                            <>
                              <div 
                                className="fixed inset-0 z-20 cursor-default" 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveActionId(null);
                                }}
                              />
                              <div className={`absolute right-0 ${idx >= paginatedRec.length - 2 && idx >= 2 ? "bottom-full mb-2" : "top-full mt-1.5"} w-64 bg-white border border-slate-200 rounded-xl shadow-2xl z-30 overflow-hidden text-left py-1 text-slate-700 animate-in fade-in zoom-in-95 duration-100 ring-1 ring-slate-900/10`}>
                                {/* Header Info */}
                                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-100">
                                  <div className="text-[9.5px] font-mono font-bold text-slate-400 uppercase tracking-wider">Aksi Dokumen Inbound</div>
                                  <div className="text-xs font-black text-slate-800 truncate font-mono mt-0.5">
                                    {item.spk_number || item.purchase_order_num || "Penerimaan Barang"}
                                  </div>
                                  {item.delivery_note_num && (
                                    <div className="text-[10px] text-slate-500 font-mono truncate">
                                      SJ: {item.delivery_note_num}
                                    </div>
                                  )}
                                </div>

                                <div className="p-1.5 space-y-1">
                                  {/* 1. Push to Master & Catalog for Superadmin */}
                                  {isSuperAdmin && (
                                    <button
                                      type="button"
                                      disabled={pushingRecId === item.id}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveActionId(null);
                                        handlePushReceivingToMasterAndCatalog(item);
                                      }}
                                      className="w-full px-3 py-2 text-xs font-bold rounded-lg bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 flex items-center gap-2 cursor-pointer transition-colors text-left disabled:opacity-50 border border-indigo-200/60"
                                      title="Push semua barang masuk ini ke Catalog Sparepart & Spare Part Master (Superadmin)"
                                    >
                                      <UploadCloud className="w-4 h-4 text-indigo-600 shrink-0" />
                                      <div className="truncate">
                                        <div className="leading-tight font-extrabold">{pushingRecId === item.id ? "Sedang Push..." : "Push ke Master & Catalog"}</div>
                                        <div className="text-[9.5px] text-indigo-500 font-normal font-sans">Sync sparepart & catalog master</div>
                                      </div>
                                    </button>
                                  )}

                                  {/* 2. Lihat Detail Audit */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveActionId(null);
                                      handleOpenVerifyModal(item);
                                    }}
                                    className="w-full px-3 py-2 text-xs font-bold rounded-lg hover:bg-blue-50 text-blue-700 flex items-center gap-2 cursor-pointer transition-colors text-left"
                                  >
                                    <Eye className="w-4 h-4 text-blue-600 shrink-0" />
                                    <div className="truncate">
                                      <div className="leading-tight">Lihat Detail Audit</div>
                                      <div className="text-[9.5px] text-slate-400 font-normal font-sans">Verifikasi QTY & detail fisik</div>
                                    </div>
                                  </button>

                                  {/* 2.5 Cetak Barcode Item (Untuk Digunting) */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveActionId(null);
                                      setBarcodePrintReceiving(item);
                                    }}
                                    className="w-full px-3 py-2 text-xs font-bold rounded-lg hover:bg-emerald-50 text-emerald-800 flex items-center gap-2 cursor-pointer transition-colors text-left"
                                    title="Cetak semua label barcode / QR Code item pada dokumen penerimaan ini untuk digunting (4 per baris)"
                                  >
                                    <QrCode className="w-4 h-4 text-emerald-600 shrink-0" />
                                    <div className="truncate">
                                      <div className="leading-tight font-bold text-emerald-900">Cetak Barcode / QR Item</div>
                                      <div className="text-[9.5px] text-emerald-600/80 font-normal font-sans">Cetak label QR Code untuk digunting (4 per baris)</div>
                                    </div>
                                  </button>

                                  {/* 3. Edit Data & Ganti Foto */}
                                  {role !== UserRole.VIEWER && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveActionId(null);
                                        handleOpenEditModal(item);
                                      }}
                                      className="w-full px-3 py-2 text-xs font-bold rounded-lg hover:bg-amber-50 text-amber-800 flex items-center gap-2 cursor-pointer transition-colors text-left"
                                      title="Edit Data & Ganti Foto Penerimaan"
                                    >
                                      <Pencil className="w-4 h-4 text-amber-600 shrink-0" />
                                      <div className="truncate">
                                        <div className="leading-tight">Edit Penerimaan</div>
                                        <div className="text-[9.5px] text-slate-400 font-normal font-sans">Ubah data & ganti bukti foto</div>
                                      </div>
                                    </button>
                                  )}

                                  {/* 4. Hapus Penerimaan */}
                                  {onDeleteReceiving && role !== UserRole.VIEWER && (
                                    <>
                                      <div className="border-t border-slate-100 my-1" />
                                      <button
                                        type="button"
                                        onClick={async (e) => {
                                          e.stopPropagation();
                                          setActiveActionId(null);
                                          if (confirm(`Apakah Anda yakin ingin menghapus data Penerimaan Barang [${item.spk_number || item.purchase_order_num}]?`)) {
                                            await onDeleteReceiving(item.id);
                                          }
                                        }}
                                        className="w-full px-3 py-2 text-xs font-bold rounded-lg hover:bg-rose-50 text-rose-600 flex items-center gap-2 cursor-pointer transition-colors text-left"
                                        title="Hapus Data Penerimaan"
                                      >
                                        <Trash2 className="w-4 h-4 text-rose-500 shrink-0" />
                                        <div className="truncate">
                                          <div className="leading-tight">Hapus Data</div>
                                          <div className="text-[9.5px] text-rose-400 font-normal font-sans">Hapus riwayat penerimaan ini</div>
                                        </div>
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Modern Sticky Pagination Bar for Receiving */}
        <div className="bg-white border-t border-slate-200 px-6 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 font-sans text-xs shrink-0 shadow-md sticky bottom-0 z-20 no-print">
          {/* Left: Record Range Summary & Per Page Selector */}
          <div className="flex items-center gap-4 text-slate-600 font-medium">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-slate-500 uppercase font-bold">Baris per halaman:</span>
              <select
                value={recPerPage}
                onChange={(e) => {
                  setRecPerPage(Number(e.target.value));
                  setRecPage(1);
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
              Menampilkan <span className="text-slate-900 font-black">{filtered.length > 0 ? (recPage - 1) * recPerPage + 1 : 0}</span> - <span className="text-slate-900 font-black">{Math.min(recPage * recPerPage, filtered.length)}</span> dari <span className="text-slate-900 font-black">{filtered.length}</span> data Penerimaan
            </span>
          </div>

          {/* Right: Page Number Buttons */}
          <div className="flex items-center gap-1 font-mono">
            <button
              disabled={recPage === 1}
              onClick={() => setRecPage(1)}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed"
              title="Halaman Pertama"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>

            <button
              disabled={recPage === 1}
              onClick={() => setRecPage(p => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed flex items-center gap-1 px-2.5 text-xs font-bold"
              title="Halaman Sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden md:inline">Sebelumnya</span>
            </button>

            <div className="flex items-center gap-1 px-1">
              {Array.from({ length: recTotalPages || 1 }, (_, i) => i + 1)
                .filter(p => p === 1 || p === recTotalPages || Math.abs(p - recPage) <= 1)
                .map((p, i, arr) => {
                  const prev = arr[i - 1];
                  const showEllipsis = prev && p - prev > 1;
                  return (
                    <React.Fragment key={p}>
                      {showEllipsis && <span className="px-1 text-slate-400 font-bold">...</span>}
                      <button
                        onClick={() => setRecPage(p)}
                        className={`w-8 h-8 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                          recPage === p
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
              disabled={recPage >= recTotalPages || recTotalPages <= 1}
              onClick={() => setRecPage(p => Math.min(recTotalPages, p + 1))}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed flex items-center gap-1 px-2.5 text-xs font-bold"
              title="Halaman Selanjutnya"
            >
              <span className="hidden md:inline">Selanjutnya</span>
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              disabled={recPage >= recTotalPages || recTotalPages <= 1}
              onClick={() => setRecPage(recTotalPages)}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100 disabled:hover:bg-transparent transition-all cursor-pointer disabled:cursor-not-allowed"
              title="Halaman Terakhir"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* DETAIL MODAL: QA VERIFICATION & KEEPER AUDIT CHECKLIST */}
      {activeReceiving && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-white text-slate-800 rounded-xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col border border-slate-200">
            
            {/* Modal Header */}
            <div className="bg-slate-900 text-white px-5 py-4 flex justify-between items-center border-b border-slate-800">
              <div className="flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-emerald-400" />
                <h3 className="font-display font-extrabold text-xs uppercase tracking-widest">
                  Detail Pemeriksaan Penerimaan Gudang: {activeReceiving.spk_number || activeReceiving.purchase_order_num}
                </h3>
              </div>
              <button onClick={() => setActiveReceiving(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Sub-Header & Navigation Tabs */}
            <div className="bg-slate-100 border-b border-slate-200 px-6 py-2.5 flex items-center justify-between gap-4 font-sans text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDetailTab("items")}
                  className={`px-3 py-1.5 rounded-lg font-bold font-mono text-xs transition-all cursor-pointer flex items-center gap-1.5 ${
                    detailTab === "items"
                      ? "bg-white text-blue-700 shadow-xs border border-slate-200 font-extrabold"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                  }`}
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>Pemeriksaan Fisik &amp; Items</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab("logs")}
                  className={`px-3 py-1.5 rounded-lg font-bold font-mono text-xs transition-all cursor-pointer flex items-center gap-1.5 ${
                    detailTab === "logs"
                      ? "bg-white text-blue-700 shadow-xs border border-slate-200 font-extrabold"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                  }`}
                >
                  <History className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Riwayat Log &amp; Audit ({activeReceiving.audit_logs?.length || 0})</span>
                </button>
              </div>

              {activeReceiving.completion_date && (
                <div className="hidden sm:flex items-center gap-1 text-[11px] font-mono font-bold text-emerald-800 bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200">
                  <Clock className="w-3 h-3 text-emerald-600" />
                  <span>Lengkap pada: {new Date(activeReceiving.completion_date).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                </div>
              )}
            </div>

            <div className="p-6 space-y-5 overflow-y-auto max-h-[75vh] font-sans">
              
              {/* Common Details Card */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-4 border border-slate-200 rounded-xl text-xs leading-relaxed">
                <div>
                  <p className="text-slate-400 font-bold uppercase tracking-wider text-[9px] mb-1 font-mono">Rincian SPK &amp; Pengiriman</p>
                  <p className="text-blue-700 font-black text-sm">No. SPK: {activeReceiving.spk_number || activeReceiving.purchase_order_num}</p>
                  <p className="text-slate-700 font-semibold mt-0.5">Surat Jalan (DN): {activeReceiving.delivery_note_num}</p>
                </div>
                <div>
                  <p className="text-slate-400 font-bold uppercase tracking-wider text-[9px] mb-1 font-mono">Pemasok &amp; Kapal Tujuan</p>
                  <p className="text-slate-900 font-extrabold text-sm">{activeReceiving.vendor_name}</p>
                  {(() => {
                    const vName = activeReceiving.vessel_name || activeReceiving.items?.find((i: any) => i && i.vessel_name)?.vessel_name;
                    if (vName) {
                      return (
                        <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-mono font-bold text-sky-800 bg-sky-50 px-2 py-0.5 rounded border border-sky-200">
                          <Ship className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                          <span>Kapal Tujuan: {vName}</span>
                        </div>
                      );
                    }
                    return null;
                  })()}
                  <div className="mt-1 flex items-center gap-2">
                    <span className={`inline-block font-bold px-2 py-0.5 rounded text-[10px] font-mono border ${
                      overallStatus === ReceivingStatus.ACCEPTED || overallStatus === ReceivingStatus.VERIFIED
                        ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                        : overallStatus === ReceivingStatus.PARTIAL_REJECT
                        ? "bg-amber-100 text-amber-800 border-amber-300"
                        : "bg-rose-100 text-rose-800 border-rose-300"
                    }`}>
                      {overallStatus === ReceivingStatus.ACCEPTED || overallStatus === ReceivingStatus.VERIFIED
                        ? "✓ Terverifikasi Sesuai / Lengkap"
                        : overallStatus === ReceivingStatus.PARTIAL_REJECT
                        ? "⚠️ Ada Selisih / Partial Reject"
                        : "❌ Tidak Sesuai / Ditolak"}
                    </span>
                  </div>
                </div>
              </div>

              {/* RESOLVE BANNER BUTTON (If not currently ACCEPTED/VERIFIED) */}
              {overallStatus !== ReceivingStatus.ACCEPTED && overallStatus !== ReceivingStatus.VERIFIED && (
                <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-emerald-500/10 border border-amber-300 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                  <div className="space-y-0.5">
                    <h5 className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                      <RefreshCw className="w-4 h-4 text-amber-600 shrink-0 animate-spin-slow" />
                      Apakah barang susulan/pengganti sudah tiba dan LENGKAP?
                    </h5>
                    <p className="text-[11px] text-amber-800 font-medium">
                      Anda dapat mengonfirmasi kelengkapan barang fisik untuk mengubah status penerimaan menjadi <strong>"Sesuai / Lengkap"</strong>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsResolveModalOpen(true);
                      setResolveCompletionDate(new Date().toISOString().slice(0, 16));
                      setResolveNotes("Barang susulan/pengganti telah diterima secara fisik dan diperiksa LENGKAP & SESUAI oleh Penjaga Gudang.");
                      setResolveConfirmed(false);
                    }}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold font-mono rounded-lg shadow-sm transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                    <span>Ubah Status Ke Sesuai</span>
                  </button>
                </div>
              )}

              {/* HIGHLIGHT ALERT BANNER UNTUK BARANG TIDAK SESUAI / SELISIH QTY */}
              {verificationItems.some(v => v.item_matched === "Tidak Sesuai" || v.qty_received < v.qty_ordered) && (
                <div className="bg-rose-50 border border-rose-300 rounded-xl p-4 space-y-2.5 shadow-2xs">
                  <div className="flex items-center gap-2 text-rose-800 font-bold text-xs uppercase tracking-tight">
                    <AlertOctagon className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Rincian Barang Tidak Sesuai / Selisih QTY ({verificationItems.filter(v => v.item_matched === "Tidak Sesuai" || v.qty_received < v.qty_ordered).length} Item)</span>
                  </div>
                  <p className="text-[11px] text-rose-700 font-medium leading-relaxed">
                    Berikut adalah barang yang dicatat <strong>TIDAK SESUAI</strong> atau memiliki <strong>SELISIH QTY</strong> beserta catatan pemeriksaan fisik penjaga gudang:
                  </p>
                  <div className="space-y-2 pt-1">
                    {verificationItems
                      .filter(v => v.item_matched === "Tidak Sesuai" || v.qty_received < v.qty_ordered)
                      .map((mItem, mIdx) => (
                        <div key={mIdx} className="bg-white border border-rose-200 rounded-lg p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 font-bold text-slate-900">
                              <span className="font-mono text-[10px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-700 border border-slate-200 font-extrabold">
                                Part No: {mItem.part_number}
                              </span>
                              <span className="truncate">{mItem.spare_part_name}</span>
                            </div>
                            <p className="text-[11px] text-slate-600 mt-1 font-sans">
                              <strong>SPK:</strong> {mItem.qty_ordered} {mItem.unit || "PCS"} | <strong>Fisik Datang:</strong> {mItem.qty_received} {mItem.unit || "PCS"}
                            </p>
                            {mItem.keeper_notes && (
                              <p className="text-[11px] text-slate-700 mt-1 italic bg-slate-50 p-1.5 rounded border border-slate-100 font-sans">
                                💬 <strong>Catatan Penjaga Gudang:</strong> "{mItem.keeper_notes}"
                              </p>
                            )}
                          </div>
                          <div className="shrink-0 flex items-center gap-1.5 font-mono">
                            {mItem.item_matched === "Tidak Sesuai" && (
                              <span className="bg-rose-600 text-white text-[10px] font-black px-2 py-0.5 rounded shadow-2xs">
                                ✕ Item Tidak Sesuai
                              </span>
                            )}
                            {mItem.qty_received < mItem.qty_ordered && (
                              <span className="bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded shadow-2xs">
                                ⚠️ QTY Kurang (-{mItem.qty_ordered - mItem.qty_received})
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* TAB 1: PEMERIKSAAN FISIK & ITEMS */}
              {detailTab === "items" && (
                <>
                  {/* PROMINENT PHOTO EVIDENCE PREVIEW */}
                  {(() => {
                    const photoToDisplay = activeReceiving.photo_evidence_url || verificationItems.find(v => v.photo_url)?.photo_url;
                    if (!photoToDisplay) return null;
                    return (
                      <div className="bg-gradient-to-r from-blue-50/90 via-slate-50 to-indigo-50/70 border-2 border-blue-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                        <div className="flex items-center gap-3">
                          <div 
                            className="w-16 h-16 rounded-xl overflow-hidden bg-slate-100 border-2 border-blue-400 shrink-0 cursor-pointer relative group shadow-xs hover:border-blue-600 transition-all"
                            onClick={() => setPreviewPhotoModal(photoToDisplay)}
                            title="Klik untuk memperbesar foto bukti fisik"
                          >
                            <img 
                              src={photoToDisplay} 
                              alt="Foto Bukti Fisik Penerimaan" 
                              className="w-full h-full object-cover group-hover:scale-110 transition-transform" 
                            />
                            <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Maximize2 className="w-4 h-4 text-white drop-shadow" />
                            </div>
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="bg-blue-600 text-white text-[9.5px] font-mono font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                                <Camera className="w-3 h-3" /> Bukti Foto Terlampir
                              </span>
                            </div>
                            <h4 className="text-xs font-bold text-slate-900 mt-1 font-display uppercase tracking-tight">
                              Foto Bukti Fisik Barang Datang / Surat Jalan
                            </h4>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Pemeriksaan fisik gudang — Klik gambar untuk melihat ukuran penuh.
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 self-end sm:self-center">
                          <button
                            type="button"
                            onClick={() => setPreviewPhotoModal(photoToDisplay)}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-mono font-bold shadow-xs cursor-pointer flex items-center gap-1.5 transition-all"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span>Lihat Foto Penuh</span>
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <h4 className="text-[10px] font-bold text-slate-600 uppercase tracking-widest font-mono flex items-center gap-1.5">
                        <ClipboardCheck className="w-4 h-4 text-blue-600" />
                        Daftar Barang SPK &amp; Pengecekan Fisik Gudang
                      </h4>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          disabled={pushingRecId === activeReceiving.id}
                          onClick={() => handlePushReceivingToMasterAndCatalog(activeReceiving)}
                          className="px-3 py-1 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 disabled:opacity-50 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs transition-all active:scale-95"
                          title="Push seluruh barang ini ke Catalog Sparepart & Spare Part Master"
                        >
                          <UploadCloud className="w-3.5 h-3.5" />
                          <span>{pushingRecId === activeReceiving.id ? "Pushing..." : "Push Semua ke Catalog & Master"}</span>
                        </button>
                      )}
                    </div>

                    <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
                      {verificationItems.map((vItem, idx) => (
                        <div key={idx} className="p-4 bg-white hover:bg-slate-50/70 space-y-2.5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {vItem.photo_url && (
                                <div 
                                  className="w-12 h-12 rounded-lg overflow-hidden border-2 border-blue-300 hover:border-blue-500 shrink-0 cursor-pointer relative group shadow-2xs"
                                  onClick={() => setPreviewPhotoModal(vItem.photo_url || null)}
                                  title="Klik untuk memperbesar foto item ini"
                                >
                                  <img src={vItem.photo_url} alt={vItem.spare_part_name} className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                                  <div className="absolute inset-0 bg-blue-900/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                    <Maximize2 className="w-3.5 h-3.5 text-white" />
                                  </div>
                                </div>
                              )}
                              <div className="min-w-0">
                                <span className="font-mono text-xs bg-slate-100 text-slate-800 px-2 py-0.5 rounded font-bold border border-slate-200">
                                  Part No: {vItem.part_number}
                                </span>
                                <p className="font-bold text-sm text-slate-900 mt-1">{vItem.spare_part_name}</p>
                                <p className="text-[11px] font-bold text-blue-700 mt-0.5">
                                  QTY Dipesan (SPK): {vItem.qty_ordered} {vItem.unit || "PCS"}
                                </p>
                              </div>
                            </div>

                            {/* QC controls */}
                            <div className="flex items-center gap-3 shrink-0">
                              <div className="flex flex-col">
                                <label className="text-[9px] pb-1 uppercase font-bold text-slate-500 font-mono">Kesesuaian Item</label>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const up = [...verificationItems];
                                      up[idx].item_matched = "Sesuai";
                                      if (up[idx].qty_rejected === 0) {
                                        up[idx].qc_status = "Verified";
                                        up[idx].reject_reason = "";
                                      }
                                      setVerificationItems(up);

                                      const anyNotMatched = up.some(u => u.item_matched === "Tidak Sesuai" || u.qty_rejected > 0);
                                      const allNotMatched = up.every(u => u.item_matched === "Tidak Sesuai" || u.qty_received === 0);
                                      if (allNotMatched) setOverallStatus(ReceivingStatus.FULL_REJECT);
                                      else if (anyNotMatched) setOverallStatus(ReceivingStatus.PARTIAL_REJECT);
                                      else setOverallStatus(ReceivingStatus.ACCEPTED);
                                    }}
                                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer transition-all ${
                                      vItem.item_matched === "Sesuai"
                                        ? "bg-emerald-600 text-white shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                    }`}
                                  >
                                    ✓ Sesuai
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const up = [...verificationItems];
                                      up[idx].item_matched = "Tidak Sesuai";
                                      up[idx].qc_status = "Rejected";
                                      if (!up[idx].reject_reason) up[idx].reject_reason = "Spesifikasi fisik tidak sesuai SPK";
                                      setVerificationItems(up);

                                      const anyNotMatched = up.some(u => u.item_matched === "Tidak Sesuai" || u.qty_rejected > 0);
                                      const allNotMatched = up.every(u => u.item_matched === "Tidak Sesuai" || u.qty_received === 0);
                                      if (allNotMatched) setOverallStatus(ReceivingStatus.FULL_REJECT);
                                      else if (anyNotMatched) setOverallStatus(ReceivingStatus.PARTIAL_REJECT);
                                      else setOverallStatus(ReceivingStatus.ACCEPTED);
                                    }}
                                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer transition-all ${
                                      vItem.item_matched === "Tidak Sesuai"
                                        ? "bg-rose-600 text-white shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                    }`}
                                  >
                                    ✕ Tidak Sesuai
                                  </button>
                                </div>
                              </div>

                              <div className="flex flex-col">
                                <label className="text-[9px] pb-1 uppercase font-bold text-slate-500 text-right font-mono">QTY Diterima</label>
                                <input 
                                  type="number" 
                                  value={vItem.qty_received}
                                  onChange={(e) => handleItemQtyChange(idx, Number(e.target.value))}
                                  className="bg-slate-50 border border-slate-300 p-1.5 w-20 text-center font-mono font-bold text-xs text-slate-900 rounded-lg focus:ring-1 focus:ring-blue-500"
                                />
                              </div>

                              <div className="flex flex-col text-right">
                                <span className="text-[9px] uppercase font-mono font-bold text-slate-400">Pengecekan QTY</span>
                                <span className={`font-mono text-xs font-extrabold px-2 py-1 rounded mt-0.5 ${
                                  vItem.qty_received === vItem.qty_ordered 
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200" 
                                    : vItem.qty_received < vItem.qty_ordered 
                                    ? "bg-amber-50 text-amber-800 border border-amber-200"
                                    : "bg-blue-50 text-blue-800 border border-blue-200"
                                }`}>
                                  {vItem.qty_received === vItem.qty_ordered 
                                    ? "✓ QTY Sesuai" 
                                    : vItem.qty_received < vItem.qty_ordered 
                                    ? `⚠️ Kurang (-${vItem.qty_ordered - vItem.qty_received})`
                                    : `ℹ️ Lebih (+${vItem.qty_received - vItem.qty_ordered})`}
                                </span>
                              </div>

                              {/* Single Item Push for Superadmin */}
                              {isSuperAdmin && (
                                <div className="flex flex-col justify-end">
                                  <button
                                    type="button"
                                    onClick={() => handlePushSingleItemToMasterAndCatalog(vItem, activeReceiving)}
                                    className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-2xs hover:shadow-xs active:scale-95"
                                    title="Push item ini ke Catalog Sparepart & Spare Part Master"
                                  >
                                    <UploadCloud className="w-3 h-3 text-indigo-600" />
                                    <span>Push</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Notes row */}
                          <div>
                            <label className="text-[9px] uppercase font-bold text-slate-500 font-mono block mb-1">
                              Catatan Penjaga Gudang per Item
                            </label>
                            <input
                              type="text"
                              value={vItem.keeper_notes || ""}
                              onChange={(e) => {
                                const up = [...verificationItems];
                                up[idx].keeper_notes = e.target.value;
                                setVerificationItems(up);
                              }}
                              placeholder="Tulis catatan kondisi fisik barang..."
                              className="w-full bg-slate-50 border border-slate-200 text-slate-800 text-xs px-3 py-1.5 rounded-lg focus:outline-none focus:bg-white focus:border-blue-400"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Overall Keeper Notes */}
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Catatan Umum Penjaga Gudang:
                    </label>
                    <textarea
                      rows={2}
                      value={detailKeeperNotes}
                      onChange={(e) => setDetailKeeperNotes(e.target.value)}
                      placeholder="Tuliskan catatan kondisi fisik kemasan/pengiriman dari penjaga gudang..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>

                  {/* INTERACTIVE DIGITAL SIGNATURE PAD */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <h4 className="text-xs font-bold font-display uppercase tracking-tight text-slate-800 flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-ping shrink-0" />
                          Paraf Verifikasi Penjaga Gudang
                          {signatureDataUrl && (
                            <span className="bg-emerald-100 text-emerald-800 text-[10px] font-mono font-bold px-2 py-0.5 rounded border border-emerald-300 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              Paraf Tersimpan
                            </span>
                          )}
                        </h4>
                        <p className="text-[10px] text-slate-500 font-mono">
                          Goreskan paraf tanda tangan dengan mouse atau layar sentuh pada kotak canvas di bawah
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={clearCanvas}
                          className="text-[10px] font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg border border-rose-200 transition-colors cursor-pointer"
                        >
                          Hapus / Reset Paraf
                        </button>
                      </div>
                    </div>
                    
                    <div className="relative border-2 border-slate-300 hover:border-blue-400 rounded-xl bg-white overflow-hidden shadow-inner h-[140px] cursor-crosshair transition-colors">
                      <canvas
                        ref={canvasRef}
                        onMouseDown={startDrawing}
                        onMouseMove={draw}
                        onMouseUp={stopDrawing}
                        onMouseLeave={stopDrawing}
                        onTouchStart={startDrawing}
                        onTouchMove={draw}
                        onTouchEnd={stopDrawing}
                        className="w-full h-full block touch-none select-none"
                      />
                      {!signatureDataUrl && !isDrawing && (
                        <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center opacity-40">
                          <span className="text-[11px] font-mono text-slate-400 uppercase tracking-widest font-bold">
                            ✍️ AREA PARAF PENJAGA GUDANG
                          </span>
                          <span className="text-[9px] font-mono text-slate-400 mt-0.5">
                            (Klik &amp; Tahan Mouse atau Usap Layar)
                          </span>
                        </div>
                      )}
                      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 w-[85%] border-b border-dashed border-slate-300 pointer-events-none text-center pb-0.5 select-none" />
                    </div>

                    {/* PRATINJAU BUKTI PARAF TERSIMPAN */}
                    {signatureDataUrl && (
                      <div className="bg-emerald-50/80 border border-emerald-200 rounded-lg p-2.5 flex items-center justify-between gap-3 text-xs text-emerald-900 font-sans">
                        <div className="flex items-center gap-2">
                          <BadgeCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>
                            <strong>Bukti Paraf Sah:</strong> Tanda tangan fisik penjaga gudang telah tersimpan secara resmi sebagai bukti verifikasi.
                          </span>
                        </div>
                        <div className="shrink-0 bg-white p-1 rounded border border-emerald-200 shadow-2xs">
                          <img src={signatureDataUrl} alt="Bukti Paraf" className="h-8 max-w-[100px] object-contain" />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* PRATINJAU FOTO BUKTI FISIK GUDANG JIKA ADA */}
                  {activeReceiving.photo_evidence_url && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold font-display uppercase tracking-tight text-slate-800 flex items-center gap-2">
                          <Camera className="w-4 h-4 text-blue-600" />
                          Foto Bukti Fisik Penerimaan Barang
                        </h4>
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoModal(activeReceiving.photo_evidence_url || null)}
                          className="text-[10px] font-bold text-blue-600 hover:text-blue-800 bg-blue-50 px-2 py-1 rounded border border-blue-200 cursor-pointer flex items-center gap-1"
                        >
                          <Maximize2 className="w-3 h-3" />
                          Lihat Ukuran Penuh
                        </button>
                      </div>
                      <div 
                        className="rounded-lg overflow-hidden border border-slate-200 bg-white max-h-60 flex items-center justify-center cursor-pointer group"
                        onClick={() => setPreviewPhotoModal(activeReceiving.photo_evidence_url || null)}
                      >
                        <img 
                          src={activeReceiving.photo_evidence_url} 
                          alt="Foto Bukti Penerimaan" 
                          className="max-h-60 w-auto object-contain group-hover:scale-105 transition-transform" 
                        />
                      </div>
                    </div>
                  )}

                  {/* Notice Banner - No Approval Required */}
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-900 flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      <strong>Penerimaan Gudang Langsung Terverifikasi:</strong> Data penerimaan barang ini tersimpan secara otomatis dan dapat langsung digunakan pada pengajuan <strong>TUG 5 (Permintaan Barang)</strong> tanpa perlu menunggu approval manager.
                    </span>
                  </div>
                </>
              )}

              {/* TAB 2: RIWAYAT LOG AUDIT & AKTIVITAS */}
              {detailTab === "logs" && (
                <div className="space-y-4 font-sans">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                    <div>
                      <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider font-mono flex items-center gap-2">
                        <History className="w-4 h-4 text-blue-600" />
                        Riwayat Log Audit &amp; Aktivitas Penerimaan Barang
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Catatan kronologis pemeriksaan, perubahan status, dan pencatatan oleh penjaga gudang.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg border border-slate-200">
                      {(activeReceiving.audit_logs || []).length} Audit Log Recorded
                    </span>
                  </div>

                  {(!activeReceiving.audit_logs || activeReceiving.audit_logs.length === 0) ? (
                    <div className="text-center py-10 bg-slate-50 rounded-xl border border-slate-200 text-slate-400 font-mono text-xs">
                      Belum ada riwayat audit log yang tercatat.
                    </div>
                  ) : (
                    <div className="relative pl-6 space-y-5 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                      {activeReceiving.audit_logs.map((log, lIdx) => (
                        <div key={lIdx} className="relative bg-white border border-slate-200 rounded-xl p-4 space-y-2 shadow-2xs hover:bg-slate-50/50 transition-colors">
                          <div className="absolute -left-6 top-4 w-3.5 h-3.5 rounded-full bg-blue-600 ring-4 ring-white shadow-2xs" />
                          
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                            <span className="font-bold text-xs text-slate-900 flex items-center gap-2">
                              {log.action}
                              {log.status_after && (
                                <span className={`text-[10px] font-mono font-extrabold px-2 py-0.5 rounded border ${
                                  log.status_after === ReceivingStatus.ACCEPTED || log.status_after === ReceivingStatus.VERIFIED
                                    ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                    : log.status_after === ReceivingStatus.PARTIAL_REJECT
                                    ? "bg-amber-100 text-amber-800 border-amber-300"
                                    : "bg-rose-100 text-rose-800 border-rose-300"
                                }`}>
                                  {log.status_after}
                                </span>
                              )}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              {new Date(log.timestamp).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 text-[11px] text-slate-600 font-medium">
                            <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded text-[10px] font-mono border border-slate-200">
                              Petugas: {log.username}
                            </span>
                            {log.status_before && log.status_before !== "-" && (
                              <span className="text-[10px] text-slate-400 font-mono">
                                Status Sebelum: {log.status_before}
                              </span>
                            )}
                          </div>

                          {log.notes && (
                            <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-200 font-sans leading-relaxed">
                              "{log.notes}"
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Modal Actions */}
              <div className="bg-slate-900 border-t border-slate-800 p-4 -mx-6 -mb-6 flex justify-end gap-3 font-mono">
                <button
                  type="button"
                  onClick={() => setActiveReceiving(null)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-bold uppercase cursor-pointer"
                >
                  Tutup
                </button>
                {detailTab === "items" && role !== UserRole.VIEWER && (
                  <button
                    type="button"
                    onClick={handleCommitVerification}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold uppercase cursor-pointer transition-colors shadow-xs"
                  >
                    Simpan Verifikasi Gudang
                  </button>
                )}
              </div>

            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL UNTUK UBAH STATUS MENJADI SESUAI / LENGKAP */}
      {isResolveModalOpen && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200 font-sans animate-in fade-in zoom-in-95 duration-150">
            
            <div className="bg-slate-900 text-white px-5 py-4 flex justify-between items-center border-b border-slate-800">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                <h3 className="font-display font-extrabold text-xs uppercase tracking-wider">
                  Konfirmasi Status Sesuai &amp; Barang Lengkap
                </h3>
              </div>
              <button onClick={() => setIsResolveModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-emerald-900 leading-relaxed font-medium">
                Anda akan mengonfirmasi bahwa barang susulan/pengganti untuk SPK <strong>{activeReceiving?.spk_number || activeReceiving?.purchase_order_num}</strong> telah diterima dan fisik seluruh barang kini <strong>"SESUAI &amp; LENGKAP"</strong>.
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 font-mono uppercase mb-1">
                  Tanggal &amp; Waktu Barang Lengkap
                </label>
                <input
                  type="datetime-local"
                  value={resolveCompletionDate}
                  onChange={(e) => setResolveCompletionDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-mono text-xs font-bold text-slate-900 focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 font-mono uppercase mb-1">
                  Catatan Konfirmasi Kelengkapan Barang
                </label>
                <textarea
                  rows={3}
                  value={resolveNotes}
                  onChange={(e) => setResolveNotes(e.target.value)}
                  placeholder="Tuliskan alasan / rincian penerimaan susulan barang..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-xs text-slate-800 focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <label className="flex items-start gap-2.5 bg-slate-50 p-3 rounded-lg border border-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={resolveConfirmed}
                  onChange={(e) => setResolveConfirmed(e.target.checked)}
                  className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
                />
                <span className="text-[11px] font-bold text-slate-800 leading-tight">
                  Saya mengonfirmasi bahwa fisik dan QTY seluruh barang pada SPK ini telah diperiksa dan diterima LENGKAP &amp; SESUAI oleh Penjaga Gudang.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 font-mono">
                <button
                  type="button"
                  onClick={() => setIsResolveModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-xs uppercase cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!resolveConfirmed}
                  onClick={handleConfirmResolveToAccepted}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-lg text-xs uppercase shadow-sm transition-all cursor-pointer disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Konfirmasi Status Sesuai</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NEW SPK-BASED INBOUND GOODS RECEIVING MODAL */}
      {isNewRecOpen && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4 overflow-y-auto">
          <div className={`bg-white text-slate-800 rounded-xl shadow-2xl w-full ${
            receivingSourceMode === "manual" ? "max-w-4xl" : "max-w-2xl"
          } max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 transition-all duration-150`}>
            
            {/* Modal Header */}
            <div className="bg-slate-900 text-white px-6 py-4 flex justify-between items-center border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-blue-400" />
                <h3 className="font-display font-extrabold text-xs uppercase tracking-widest">
                  Form Penerimaan Barang Datang (Pengecekan Fisik Gudang)
                </h3>
              </div>
              <button 
                onClick={() => setIsNewRecOpen(false)} 
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 font-sans text-xs flex-1 overflow-y-auto">
              
              {/* Mode Toggle Switcher */}
              <div className="flex bg-slate-100 p-1 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setReceivingSourceMode("spk")}
                  className={`flex-1 py-2 rounded-md font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    receivingSourceMode === "spk" 
                      ? "bg-white text-blue-700 shadow-sm border border-slate-250 font-extrabold" 
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <FileText className="w-4 h-4 text-blue-600" />
                  <span>Penerimaan Berdasarkan List SPK</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReceivingSourceMode("manual")}
                  className={`flex-1 py-2 rounded-md font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    receivingSourceMode === "manual" 
                      ? "bg-white text-blue-700 shadow-sm border border-slate-250 font-extrabold" 
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Boxes className="w-4 h-4 text-slate-500" />
                  <span>Input Manual / Non-SPK</span>
                </button>
              </div>

              {receivingSourceMode === "spk" ? (
                /* SPK-Based Inbound Receiving Form */
                <div className="space-y-4">
                  
                  {/* SPK Selector */}
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-600 font-mono block mb-1.5">
                      Pilih Nomor SPK / Perintah Kerja Datang *
                    </label>
                    <select
                      value={selectedSpkNumber}
                      onChange={(e) => setSelectedSpkNumber(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 p-2.5 text-xs text-slate-900 font-mono font-extrabold rounded-lg focus:ring-2 focus:ring-blue-500 outline-none cursor-pointer"
                    >
                      <option value="">-- Pilih Nomor SPK Terdaftar --</option>
                      {(availableSpks || []).map(spk => {
                        if (!spk) return null;
                        const vesselName = spk.vessels?.[0]?.vessel_name || (spk as any).vessel_name || 'Kapal';
                        const spkNum = spk.spk_number || spk.id || 'SPK';
                        const statusText = spk.status || 'Aktif';
                        return (
                          <option key={spk.id || spkNum} value={spkNum}>
                            {spkNum} — {vesselName} ({statusText})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Delivery Note Input */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-600 font-mono block mb-1.5">
                        Nomor Surat Jalan / Airbill (DN)
                      </label>
                      <input
                        type="text"
                        value={deliveryNoteNum}
                        onChange={(e) => setDeliveryNoteNum(e.target.value)}
                        placeholder="DN-2026-0901A"
                        className="w-full bg-slate-50 border border-slate-300 p-2.5 text-xs font-mono text-slate-800 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>

                    {/* Received Date Input */}
                    <div>
                      <label className="text-[10px] uppercase font-bold text-slate-600 font-mono block mb-1.5 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-blue-600" />
                        <span>Tanggal Penerimaan Fisik *</span>
                      </label>
                      <input
                        type="date"
                        required
                        value={spkReceivedDate}
                        onChange={(e) => setSpkReceivedDate(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 p-2.5 text-xs font-mono font-bold text-slate-800 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                  </div>

                  {/* SPK Loaded Items Verification Section */}
                  {selectedSpkNumber && (
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-[10px] font-bold text-slate-700 uppercase tracking-widest font-mono flex items-center gap-1.5">
                          <ClipboardCheck className="w-4 h-4 text-blue-600" />
                          Pengecekan Fisik Item Datang dari SPK
                        </h4>
                        <span className="text-[10px] font-mono font-bold text-slate-500">
                          Total: {spkItemsCheck.length} Item
                        </span>
                      </div>

                      <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden max-h-[300px] overflow-y-auto bg-white">
                        {spkItemsCheck.map((item, idx) => {
                          const qtyOrd = Number(item.qty_spk) || 0;
                          const qtyRec = Number(item.qty_received) || 0;
                          
                          return (
                            <div key={idx} className="p-3.5 space-y-2 hover:bg-slate-50">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <span className="font-mono text-[11px] text-slate-500 font-bold">
                                    Part No: {item.part_number}
                                  </span>
                                  <p className="font-bold text-xs text-slate-900 mt-0.5">{item.spare_part_name}</p>
                                  <span className="text-[10px] font-bold text-blue-700 font-mono">
                                    QTY SPK: {item.qty_spk} {item.unit}
                                  </span>
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                  {/* Item Match Radio */}
                                  <div className="flex flex-col">
                                    <label className="text-[9px] uppercase font-bold text-slate-500 font-mono block mb-1">Kesesuaian Item</label>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const up = [...spkItemsCheck];
                                          up[idx].item_matched = "Sesuai";
                                          setSpkItemsCheck(up);
                                        }}
                                        className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer transition-all ${
                                          item.item_matched === "Sesuai" 
                                            ? "bg-emerald-600 text-white shadow-xs" 
                                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                      >
                                        ✓ Sesuai
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const up = [...spkItemsCheck];
                                          up[idx].item_matched = "Tidak Sesuai";
                                          setSpkItemsCheck(up);
                                        }}
                                        className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer transition-all ${
                                          item.item_matched === "Tidak Sesuai" 
                                            ? "bg-rose-600 text-white shadow-xs" 
                                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                      >
                                        ✕ Tidak Sesuai
                                      </button>
                                    </div>
                                  </div>

                                  {/* Received QTY Input */}
                                  <div className="flex flex-col">
                                    <label className="text-[9px] uppercase font-bold text-slate-500 font-mono block mb-1">QTY Datang</label>
                                    <input
                                      type="number"
                                      value={item.qty_received}
                                      onChange={(e) => {
                                        const up = [...spkItemsCheck];
                                        up[idx].qty_received = Number(e.target.value);
                                        setSpkItemsCheck(up);
                                      }}
                                      className="w-16 bg-slate-50 border border-slate-300 p-1.5 text-center font-mono font-bold text-xs text-slate-900 rounded-md focus:ring-1 focus:ring-blue-500 outline-none"
                                    />
                                  </div>

                                  {/* QTY Match Badge */}
                                  <div className="flex flex-col">
                                    <label className="text-[9px] uppercase font-bold text-slate-500 font-mono block mb-1">Status QTY</label>
                                    <span className={`px-2 py-1 rounded text-[9.5px] font-black font-mono inline-block text-center ${
                                      qtyRec === qtyOrd 
                                        ? "bg-emerald-100 text-emerald-800 border border-emerald-250"
                                        : qtyRec < qtyOrd 
                                        ? "bg-amber-100 text-amber-800 border border-amber-250"
                                        : "bg-blue-100 text-blue-800 border border-blue-250"
                                    }`}>
                                      {qtyRec === qtyOrd 
                                        ? "✓ QTY Sesuai" 
                                        : qtyRec < qtyOrd 
                                        ? `⚠️ QTY Kurang (-${qtyOrd - qtyRec})`
                                        : `ℹ️ QTY Lebih (+${qtyRec - qtyOrd})`}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Item Keeper Notes */}
                              <div>
                                <input
                                  type="text"
                                  value={item.keeper_notes}
                                  onChange={(e) => {
                                    const up = [...spkItemsCheck];
                                    up[idx].keeper_notes = e.target.value;
                                    setSpkItemsCheck(up);
                                  }}
                                  placeholder="Catatan penjaga gudang per item (misal: kemasan rapat, kondisi fisik utuh)..."
                                  className="w-full bg-slate-50 border border-slate-200 text-slate-800 text-[11px] px-2.5 py-1 rounded-md focus:bg-white outline-none"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Overall Keeper Notes */}
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-600 font-mono block mb-1">
                      Catatan Penjaga Gudang (Keseluruhan)
                    </label>
                    <textarea
                      rows={2}
                      value={keeperOverallNotes}
                      onChange={(e) => setKeeperOverallNotes(e.target.value)}
                      placeholder="Tuliskan catatan pemeriksaan fisik penerimaan barang dari penjaga gudang..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs text-slate-800 focus:ring-1 focus:ring-blue-500 outline-none"
                    />
                  </div>

                  {/* Informational Banner: No Approval Needed */}
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-[11px] flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      <strong>Verifikasi Langsung Penjaga Gudang (Tanpa Approval):</strong> Setelah dikonfirmasi, data barang penerimaan ini langsung terverifikasi di stok gudang dan siap dipakai untuk <strong>TUG 5</strong>.
                    </span>
                  </div>

                </div>
              ) : (
                /* Multi-Item Manual / Non-SPK Receiving Form */
                <div className="space-y-5">
                  
                  {/* Header Meta: PO, Surat Jalan, Vendor */}
                  <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-3">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                      <span className="font-mono text-[10px] font-extrabold uppercase text-slate-700 tracking-wider flex items-center gap-1.5">
                        <FileCheck className="w-3.5 h-3.5 text-blue-600" />
                        Informasi Referensi &amp; Dokumen Penerimaan Manual
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setManualPoNum(`PO-${new Date().getFullYear()}-M${Math.floor(1000 + Math.random() * 9000)}`);
                          if (!manualDnNum) setManualDnNum(`DN-MANUAL-${Math.floor(1000 + Math.random() * 9000)}`);
                        }}
                        className="text-[10px] font-mono font-bold text-blue-600 hover:text-blue-700 cursor-pointer bg-white px-2 py-0.5 rounded border border-blue-200 shadow-2xs"
                      >
                        ⚡ Buat No. PO Otomatis
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                      {/* Col 1: Nomor PO / Dokumen */}
                      <div className="flex flex-col">
                        <div className="h-6 flex items-center justify-between mb-1.5">
                          <label className="text-[10px] uppercase font-bold text-slate-600 font-mono flex items-center gap-1.5 truncate">
                            <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">No. Referensi PO *</span>
                          </label>
                        </div>
                        <input
                          type="text"
                          required
                          value={manualPoNum}
                          onChange={(e) => setManualPoNum(e.target.value)}
                          placeholder="PO-2026-M8841"
                          className="h-10 w-full bg-white border border-slate-300 px-3 text-xs font-mono font-bold text-slate-900 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none shadow-2xs transition-all"
                        />
                      </div>

                      {/* Col 2: Nomor Surat Jalan (DN) */}
                      <div className="flex flex-col">
                        <div className="h-6 flex items-center justify-between mb-1.5">
                          <label className="text-[10px] uppercase font-bold text-slate-600 font-mono flex items-center gap-1.5 truncate">
                            <Tag className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">No. Surat Jalan (DN)</span>
                          </label>
                        </div>
                        <input
                          type="text"
                          value={manualDnNum}
                          onChange={(e) => setManualDnNum(e.target.value)}
                          placeholder="DN-VND-442"
                          className="h-10 w-full bg-white border border-slate-300 px-3 text-xs font-mono text-slate-900 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none shadow-2xs transition-all"
                        />
                      </div>

                      {/* Col 3: Tanggal Penerimaan */}
                      <div className="flex flex-col">
                        <div className="h-6 flex items-center justify-between mb-1.5">
                          <label className="text-[10px] uppercase font-bold text-slate-600 font-mono flex items-center gap-1.5 truncate">
                            <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">Tgl Penerimaan *</span>
                          </label>
                        </div>
                        <input
                          type="date"
                          required
                          value={manualReceivedDate}
                          onChange={(e) => setManualReceivedDate(e.target.value)}
                          className="h-10 w-full bg-white border border-slate-300 px-3 text-xs font-mono font-bold text-slate-900 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none shadow-2xs transition-all"
                        />
                      </div>

                      {/* Col 4: Nama Vendor / Asal Pengirim */}
                      <div className="flex flex-col relative">
                        <div className="h-6 flex items-center justify-between mb-1.5">
                          <label className="text-[10px] uppercase font-bold text-slate-600 font-mono flex items-center gap-1.5 truncate">
                            <Building2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">Vendor / Pengirim *</span>
                          </label>
                          {isNewVendor && (
                            <span className="bg-indigo-100 text-indigo-900 border border-indigo-250 text-[9px] font-mono font-black px-1.5 py-0.5 rounded-full flex items-center gap-0.5 shrink-0">
                              <Sparkles className="w-2.5 h-2.5 text-indigo-600" />
                              ✨ Baru
                            </span>
                          )}
                        </div>
                        <div className="relative">
                          <input
                            type="text"
                            required
                            value={manualVendorName}
                            onFocus={() => setIsVendorSearchOpen(true)}
                            onChange={(e) => {
                              setManualVendorName(e.target.value);
                              setManualVendorId("");
                              setIsVendorSearchOpen(true);
                            }}
                            placeholder="Ketik / cari vendor..."
                            className="h-10 w-full bg-white border border-slate-300 pl-3 pr-8 text-xs font-bold text-slate-900 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none shadow-2xs transition-all"
                          />
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>

                        {/* Autocomplete Dropdown List */}
                        {isVendorSearchOpen && (
                          <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-xl z-40 max-h-52 overflow-y-auto divide-y divide-slate-100">
                            <div className="p-1.5 bg-slate-100 text-[9px] font-mono font-bold text-slate-600 uppercase flex items-center justify-between sticky top-0 z-10">
                              <span>Pilih Dari Vendor Terdaftar ({matchedVendors.length}):</span>
                              <button 
                                type="button" 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setIsVendorSearchOpen(false);
                                }}
                                className="text-slate-400 hover:text-slate-600 text-xs px-1 cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                            {matchedVendors.length > 0 ? (
                              matchedVendors.map(v => (
                                <button
                                  key={v.id}
                                  type="button"
                                  onClick={() => {
                                    setManualVendorName(v.name);
                                    setManualVendorId(v.id);
                                    setIsVendorSearchOpen(false);
                                  }}
                                  className="w-full text-left p-2.5 hover:bg-blue-50 flex items-center justify-between text-xs cursor-pointer transition-colors"
                                >
                                  <div>
                                    <p className="font-bold text-slate-900">{v.name}</p>
                                    <span className="font-mono text-[10px] text-slate-500 font-semibold">
                                      Kode: {v.code} {v.contactPerson && v.contactPerson !== "-" ? `| PIC: ${v.contactPerson}` : ""}
                                    </span>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <span className="font-mono text-[9px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded uppercase">
                                      {v.code}
                                    </span>
                                  </div>
                                </button>
                              ))
                            ) : (
                              <div className="p-3 text-center text-slate-500 text-xs font-mono">
                                Tidak ada vendor terdaftar yang cocok dengan "{manualVendorName}"
                              </div>
                            )}
                            {isNewVendor && (
                              <div 
                                className="p-2 text-center bg-blue-50/70 text-[10px] font-mono text-blue-700 font-bold hover:bg-blue-100 cursor-pointer"
                                onClick={() => setIsVendorSearchOpen(false)}
                              >
                                ✨ Gunakan sebagai vendor baru: "{manualVendorName}" (Otomatis disimpan ke database)
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Col 5: Kapal Tujuan */}
                      <div className="flex flex-col">
                        <div className="h-6 flex items-center justify-between mb-1.5">
                          <label className="text-[10px] uppercase font-bold text-slate-600 font-mono flex items-center gap-1.5 truncate">
                            <Ship className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">Kapal Tujuan (Vessel) *</span>
                          </label>
                        </div>
                        <select
                          value={manualVesselName}
                          onChange={(e) => setManualVesselName(e.target.value)}
                          className="h-10 w-full bg-white border border-slate-300 px-3 text-xs font-bold text-slate-900 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none cursor-pointer shadow-2xs transition-all"
                        >
                          {vesselOptions.map(v => (
                            <option key={v} value={v}>{v}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Attachment Foto / Gambar Bukti Fisik Barang (Opsional) */}
                  <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Camera className="w-4 h-4 text-blue-600" />
                        <div>
                          <h4 className="font-bold text-xs text-slate-900 font-display uppercase tracking-wide">
                            Lampiran Foto / Bukti Fisik Barang Datang (Opsional)
                          </h4>
                          <p className="text-[10px] text-slate-500">
                            Unggah foto fisik barang, dokumen surat jalan, atau kondisi kemasan barang datang.
                          </p>
                        </div>
                      </div>

                      {manualPhotoUrl && (
                        <button
                          type="button"
                          onClick={() => setManualPhotoUrl("")}
                          className="text-[10px] font-mono font-bold text-rose-600 hover:text-rose-700 bg-rose-50 px-2 py-1 rounded border border-rose-200 cursor-pointer"
                        >
                          Hapus Foto
                        </button>
                      )}
                    </div>

                    {manualPhotoUrl ? (
                      <div className="flex items-center gap-3 bg-white p-2.5 rounded-lg border border-slate-200">
                        <div 
                          className="w-20 h-16 rounded overflow-hidden bg-slate-100 border border-slate-300 shrink-0 cursor-pointer relative group"
                          onClick={() => setPreviewPhotoModal(manualPhotoUrl)}
                        >
                          <img src={manualPhotoUrl} alt="Bukti Fisik" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                          <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <Maximize2 className="w-3.5 h-3.5 text-white" />
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Foto Bukti Terlampir
                          </span>
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            Foto telah siap disimpan bersama data penerimaan barang masuk ini.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoModal(manualPhotoUrl)}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono text-[10px] font-bold rounded cursor-pointer"
                        >
                          Perbesar
                        </button>
                      </div>
                    ) : (
                      <label className="border-2 border-dashed border-slate-300 hover:border-blue-400 bg-white hover:bg-blue-50/30 transition-all rounded-xl p-3 flex flex-col sm:flex-row items-center justify-center gap-2.5 cursor-pointer text-center">
                        <UploadCloud className="w-5 h-5 text-blue-600 shrink-0" />
                        <div>
                          <span className="text-xs font-bold text-blue-700">Pilih Foto dari Galeri / Kamera</span>
                          <span className="text-[10px] text-slate-500 ml-1">(JPG, PNG, WebP)</span>
                        </div>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handlePhotoUpload(e)}
                        />
                      </label>
                    )}
                  </div>

                  {/* Multi-Item Interactive Input Section */}
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 border-b border-slate-200">
                      <div>
                        <h4 className="font-bold text-xs text-slate-900 uppercase font-mono tracking-wider flex items-center gap-2">
                          <Boxes className="w-4 h-4 text-blue-600" />
                          Daftar Item Suku Cadang Masuk (Multi-Item Input)
                        </h4>
                        <p className="text-[10px] text-slate-500">
                          Bisa ketik nama item baru langsung (otomatis disinkronkan ke Master &amp; Catalog) atau cari dari suku cadang terdaftar.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleAddManualItemRow}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-mono font-bold uppercase cursor-pointer flex items-center gap-1.5 shadow-2xs transition-colors self-start sm:self-auto"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>+ Tambah Item Barang</span>
                      </button>
                    </div>

                    <div className="space-y-3">
                      {manualItems.map((item, idx) => {
                        const matchedParts = parts.filter(p => {
                          const q = (item.spare_part_name || "").toLowerCase().trim();
                          if (!q) return false;
                          return p.part_name.toLowerCase().includes(q) || (p.part_number && p.part_number.toLowerCase().includes(q));
                        }).slice(0, 6);

                        return (
                          <div 
                            key={item.tempId} 
                            className="bg-white border-2 border-slate-200 hover:border-slate-300 rounded-xl p-4 space-y-3 shadow-xs relative transition-all"
                          >
                            {/* Row Header */}
                            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="bg-slate-900 text-white font-mono text-[10px] font-black px-2 py-0.5 rounded">
                                  #{idx + 1}
                                </span>
                                <span className="font-bold text-xs text-slate-800">
                                  Item Barang Masuk
                                </span>
                                {item.isNewPart && (
                                  <span className="bg-indigo-100 text-indigo-900 border border-indigo-250 text-[10px] font-mono font-black px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <Sparkles className="w-3 h-3 text-indigo-600" />
                                    ✨ Item Baru (Otomatis Dibuat ke Master &amp; Catalog)
                                  </span>
                                )}
                              </div>

                              {manualItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveManualItemRow(idx)}
                                  className="text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                  title="Hapus baris item ini"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Hapus Baris</span>
                                </button>
                              )}
                            </div>

                            {/* Main Item Fields */}
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                              
                              {/* Item Name (Searchable / Custom typeable) */}
                              <div className="md:col-span-5 relative">
                                <label className="text-[10px] uppercase font-bold text-slate-600 font-mono block mb-1">
                                  Pilih / Ketik Nama Item Sparepart *
                                </label>
                                <div className="relative">
                                  <input
                                    type="text"
                                    required
                                    value={item.spare_part_name}
                                    onFocus={() => setActiveItemSearchIdx(idx)}
                                    onChange={(e) => {
                                      const text = e.target.value;
                                      setManualItems(prev => {
                                        const up = [...prev];
                                        up[idx].spare_part_name = text;
                                        
                                        const matched = parts.find(p => 
                                          p.part_name.toLowerCase() === text.trim().toLowerCase() ||
                                          (p.part_number && p.part_number.toLowerCase() === text.trim().toLowerCase())
                                        );

                                        if (matched) {
                                          up[idx].spare_part_id = matched.id;
                                          up[idx].part_number = matched.part_number || "-";
                                          up[idx].unit = matched.unit || "PCS";
                                          up[idx].category = matched.category || "General Spares";
                                          up[idx].location_id = matched.location_id || "loc-wh-merak";
                                          up[idx].isNewPart = false;
                                        } else {
                                          up[idx].spare_part_id = "";
                                          up[idx].isNewPart = text.trim().length > 0;
                                          if (!up[idx].part_number || !up[idx].part_number.trim()) {
                                            up[idx].part_number = "-";
                                          }
                                        }
                                        return up;
                                      });
                                    }}
                                    placeholder="Ketik nama item baru atau cari dari master..."
                                    className="w-full bg-slate-50 border border-slate-300 p-2 text-xs font-bold text-slate-900 rounded-lg focus:ring-2 focus:ring-blue-500 focus:bg-white outline-none"
                                  />
                                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
                                </div>

                                {/* Autocomplete Dropdown List */}
                                {activeItemSearchIdx === idx && matchedParts.length > 0 && (
                                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-xl z-30 max-h-48 overflow-y-auto divide-y divide-slate-100">
                                    <div className="p-1.5 bg-slate-100 text-[9px] font-mono font-bold text-slate-600 uppercase">
                                      Pilih Dari Suku Cadang Terdaftar:
                                    </div>
                                    {matchedParts.map(p => (
                                      <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => {
                                          setManualItems(prev => {
                                            const up = [...prev];
                                            up[idx].spare_part_id = p.id;
                                            up[idx].spare_part_name = p.part_name;
                                            up[idx].part_number = p.part_number || "-";
                                            up[idx].unit = p.unit || "PCS";
                                            up[idx].category = p.category || "General Spares";
                                            up[idx].location_id = p.location_id || "loc-wh-merak";
                                            up[idx].isNewPart = false;
                                            return up;
                                          });
                                          setActiveItemSearchIdx(null);
                                        }}
                                        className="w-full text-left p-2.5 hover:bg-blue-50 flex items-center justify-between text-xs cursor-pointer transition-colors"
                                      >
                                        <div>
                                          <p className="font-bold text-slate-900">{p.part_name}</p>
                                          <span className="font-mono text-[10px] text-slate-500 font-semibold">
                                            PN: {p.part_number} | Kategori: {p.category}
                                          </span>
                                        </div>
                                        <div className="text-right shrink-0">
                                          <span className="font-mono text-[10px] font-black text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                                            Stok: {p.current_stock} {p.unit}
                                          </span>
                                        </div>
                                      </button>
                                    ))}
                                    <div 
                                      className="p-2 text-center bg-slate-50 text-[10px] font-mono text-blue-700 font-bold hover:bg-slate-100 cursor-pointer"
                                      onClick={() => setActiveItemSearchIdx(null)}
                                    >
                                      ✓ Gunakan sebagai item baru: "{item.spare_part_name}"
                                    </div>
                                  </div>
                                )}
                              </div>

                              {/* Part Number */}
                              <div className="md:col-span-3">
                                <label className="text-[10px] uppercase font-bold text-slate-600 font-mono block mb-1">
                                  Part Number (Nomor Suku Cadang)
                                </label>
                                <input
                                  type="text"
                                  value={item.part_number}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setManualItems(prev => {
                                      const up = [...prev];
                                      up[idx].part_number = val;
                                      return up;
                                    });
                                  }}
                                  onFocus={(e) => {
                                    if (e.target.value === "-") {
                                      setManualItems(prev => {
                                        const up = [...prev];
                                        up[idx].part_number = "";
                                        return up;
                                      });
                                    }
                                  }}
                                  onBlur={(e) => {
                                    const val = e.target.value.trim();
                                    if (!val) {
                                      setManualItems(prev => {
                                        const up = [...prev];
                                        up[idx].part_number = "-";
                                        return up;
                                      });
                                    }
                                  }}
                                  placeholder="Contoh: 746673-51108 (Default: -)"
                                  className="w-full bg-slate-50 border border-slate-300 p-2 text-xs font-mono font-bold text-slate-800 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none"
                                />
                              </div>

                              {/* Unit / Satuan */}
                              <div className="md:col-span-2">
                                <label className="text-[10px] uppercase font-bold text-slate-600 font-mono block mb-1">
                                  Satuan (Unit)
                                </label>
                                <select
                                  value={item.unit}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setManualItems(prev => {
                                      const up = [...prev];
                                      up[idx].unit = val;
                                      return up;
                                    });
                                  }}
                                  className="w-full bg-slate-50 border border-slate-300 p-2 text-xs font-bold text-slate-900 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none cursor-pointer"
                                >
                                  {["PCS", "SET", "UNIT", "KG", "LTR", "METER", "BOX", "ROLL", "LOT", "PACK"].map(u => (
                                    <option key={u} value={u}>{u}</option>
                                  ))}
                                </select>
                              </div>

                              {/* QTY Received */}
                              <div className="md:col-span-2">
                                <label className="text-[10px] uppercase font-bold text-slate-600 font-mono block mb-1">
                                  Jumlah QTY Datang *
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  required
                                  value={item.qty}
                                  onChange={(e) => {
                                    const val = Math.max(1, Number(e.target.value) || 1);
                                    setManualItems(prev => {
                                      const up = [...prev];
                                      up[idx].qty = val;
                                      return up;
                                    });
                                  }}
                                  className="w-full bg-slate-50 border border-slate-300 p-2 text-xs text-center font-mono font-black text-blue-700 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none"
                                />
                              </div>

                            </div>

                            {/* Secondary Fields: Category, Location, Notes, Item Photo */}
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1 border-t border-slate-100">
                              
                              {/* Kategori */}
                              <div className="md:col-span-3">
                                <label className="text-[9px] uppercase font-bold text-slate-500 font-mono block mb-1">
                                  Kategori Suku Cadang
                                </label>
                                <select
                                  value={item.category}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setManualItems(prev => {
                                      const up = [...prev];
                                      up[idx].category = val;
                                      return up;
                                    });
                                  }}
                                  className="w-full bg-slate-50 border border-slate-200 p-1.5 text-[11px] font-medium text-slate-700 rounded-md outline-none cursor-pointer"
                                >
                                  {["General Spares", "Propulsion System", "Main Engine", "Auxiliary Engine", "Deck Machinery", "Electrical & Automation", "Safety & Navigation", "Consumables"].map(c => (
                                    <option key={c} value={c}>{c}</option>
                                  ))}
                                </select>
                              </div>

                              {/* Lokasi Rak Gudang */}
                              <div className="md:col-span-3">
                                <label className="text-[9px] uppercase font-bold text-slate-500 font-mono block mb-1">
                                  Lokasi Rak Penyimpanan
                                </label>
                                <select
                                  value={item.location_id}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setManualItems(prev => {
                                      const up = [...prev];
                                      up[idx].location_id = val;
                                      return up;
                                    });
                                  }}
                                  className="w-full bg-slate-50 border border-slate-200 p-1.5 text-[11px] font-mono text-slate-700 rounded-md outline-none cursor-pointer"
                                >
                                  {receivingLocations.map(l => {
                                      const isMerak = l.id === "loc-wh-merak" || l.code === "WH-MERAK";
                                      const label = isMerak ? "WH-MERAK" : `${l.code || `${l.warehouse} - ${l.zone}`} (${l.id})`;
                                      return (
                                        <option key={l.id} value={l.id}>{label}</option>
                                      );
                                    })}
                                </select>
                              </div>

                              {/* Item Keeper Notes */}
                              <div className="md:col-span-4">
                                <label className="text-[9px] uppercase font-bold text-slate-500 font-mono block mb-1">
                                  Catatan Fisik Item (Opsional)
                                </label>
                                <input
                                  type="text"
                                  value={item.keeper_notes}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setManualItems(prev => {
                                      const up = [...prev];
                                      up[idx].keeper_notes = val;
                                      return up;
                                    });
                                  }}
                                  placeholder="Contoh: Kondisi segel baru, kemasan utuh..."
                                  className="w-full bg-slate-50 border border-slate-200 p-1.5 text-[11px] text-slate-800 rounded-md outline-none"
                                />
                              </div>

                              {/* Optional Item Photo */}
                              <div className="md:col-span-2 flex flex-col justify-end">
                                {item.photo_url ? (
                                  <div className="flex items-center gap-1.5">
                                    <div 
                                      className="w-8 h-8 rounded border border-slate-300 overflow-hidden cursor-pointer"
                                      onClick={() => setPreviewPhotoModal(item.photo_url || null)}
                                    >
                                      <img src={item.photo_url} alt="Item" className="w-full h-full object-cover" />
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setManualItems(prev => {
                                          const up = [...prev];
                                          up[idx].photo_url = "";
                                          return up;
                                        });
                                      }}
                                      className="text-rose-600 text-[10px] hover:underline cursor-pointer"
                                    >
                                      Hapus
                                    </button>
                                  </div>
                                ) : (
                                  <label className="flex items-center gap-1 px-2 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-[10px] font-mono font-bold cursor-pointer justify-center transition-colors">
                                    <Camera className="w-3 h-3 text-slate-500" />
                                    <span>+ Foto Item</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => handlePhotoUpload(e, idx)}
                                    />
                                  </label>
                                )}
                              </div>

                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Summary Bar */}
                    <div className="bg-blue-50/80 border border-blue-200 p-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Boxes className="w-4 h-4 text-blue-600 shrink-0" />
                        <span className="text-xs font-bold text-blue-900">
                          Total Rincian: <span className="font-black font-mono text-blue-700">{manualItems.length} Jenis Barang</span> | Total QTY: <span className="font-black font-mono text-blue-700">{manualItems.reduce((acc, i) => acc + (Number(i.qty) || 0), 0)} Unit</span>
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-blue-700">
                        {manualItems.filter(i => i.isNewPart).length > 0 ? (
                          <span className="font-extrabold text-indigo-700">
                            ✨ {manualItems.filter(i => i.isNewPart).length} item baru akan didaftarkan ke Master &amp; Catalog
                          </span>
                        ) : (
                          <span>Semua item terverifikasi</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Overall Keeper Notes */}
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-600 font-mono block mb-1">
                      Catatan Penjaga Gudang (Keseluruhan)
                    </label>
                    <textarea
                      rows={2}
                      value={manualOverallNotes}
                      onChange={(e) => setManualOverallNotes(e.target.value)}
                      placeholder="Tuliskan catatan pemeriksaan fisik penerimaan manual non-SPK..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs text-slate-800 focus:ring-1 focus:ring-blue-500 outline-none"
                    />
                  </div>

                  {/* Informational Banner */}
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-[11px] flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      <strong>Verifikasi Langsung Penjaga Gudang (Tanpa Approval):</strong> Semua barang penerimaan manual ini langsung masuk ke <strong>Stok Fisik Gudang</strong> dan disinkronkan ke <strong>Sparepart Master &amp; Catalog Sparepart</strong> sehingga siap digunakan untuk <strong>TUG 5</strong>.
                    </span>
                  </div>

                </div>
              )}

            </div>

            {/* Modal Footer Actions (Sticky Bottom) */}
            <div className="bg-slate-900 border-t border-slate-800 p-4 px-6 flex justify-end gap-3 font-mono shrink-0">
              <button
                type="button"
                onClick={() => setIsNewRecOpen(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-bold uppercase cursor-pointer"
              >
                Batal
              </button>

              {receivingSourceMode === "spk" ? (
                <button
                  type="button"
                  onClick={handleCreateInboundFromSpk}
                  disabled={!selectedSpkNumber}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Konfirmasi &amp; Simpan Penerimaan Gudang</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCreateInboundPo}
                  disabled={isSavingManual}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSavingManual ? "Menyimpan &amp; Sinkronisasi..." : "Simpan Penerimaan Manual"}</span>
                </button>
              )}
            </div>

          </div>
        </div>
      )}

      {/* EDIT RECEIVING & PHOTO EVIDENCE MODAL */}
      {isEditModalOpen && editingReceiving && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900 text-white px-6 py-4 flex items-center justify-between border-b border-slate-750">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shadow-inner">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold tracking-wide font-display text-white flex items-center gap-2">
                    EDIT PENERIMAAN BARANG &amp; BUKTI FOTO
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-400/20 text-amber-300 border border-amber-400/30 uppercase">
                      Mode Edit
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5 font-mono">
                    ID: {editingReceiving.id} • SPK: {editingReceiving.spk_number || "-"} • Diterima Oleh: {editingReceiving.received_by || "Petugas Gudang"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditingReceiving(null);
                }}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-6 space-y-6 overflow-y-auto flex-1 text-slate-800 font-sans">

              {/* 1. SEKSI FOTO BUKTI FISIK (PRIORITAS UTAMA) */}
              <div className="bg-gradient-to-br from-amber-50/60 via-slate-50 to-blue-50/50 p-5 rounded-2xl border-2 border-amber-200/80 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Camera className="w-5 h-5 text-amber-600" />
                    <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                      Foto Bukti Fisik Barang Masuk
                    </span>
                    <span className="text-[10px] font-mono font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300">
                      Supabase Cloud Storage
                    </span>
                  </div>
                  {isUploadingEditPhoto && (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-blue-600 animate-pulse font-mono">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Mengunggah foto...</span>
                    </div>
                  )}
                </div>

                {editPhotoUrl ? (
                  <div className="flex flex-col sm:flex-row items-center gap-4 bg-white p-4 rounded-xl border border-slate-200">
                    <div 
                      className="relative w-36 h-36 rounded-xl overflow-hidden border-2 border-amber-400 shadow-sm bg-slate-950 flex items-center justify-center shrink-0 cursor-pointer group"
                      onClick={() => setPreviewPhotoModal(editPhotoUrl)}
                      title="Klik untuk melihat foto ukuran penuh"
                    >
                      <img 
                        src={editPhotoUrl} 
                        alt="Foto Bukti Fisik" 
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform" 
                      />
                      <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Maximize2 className="w-5 h-5 text-white" />
                      </div>
                    </div>
                    <div className="flex-1 space-y-2.5 text-center sm:text-left">
                      <div>
                        <p className="text-xs font-bold text-slate-900">Foto Bukti Fisik Terlampir</p>
                        <p className="text-[11px] text-slate-500 font-mono break-all line-clamp-2 mt-0.5">
                          {editPhotoUrl.startsWith("http") ? editPhotoUrl : "Foto tersimpan di cloud / lokal"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoModal(editPhotoUrl)}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg border border-slate-300 flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5 text-slate-600" />
                          <span>Perbesar Foto</span>
                        </button>

                        <label className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors">
                          <UploadCloud className="w-3.5 h-3.5" />
                          <span>{isUploadingEditPhoto ? "Mengunggah..." : "Ganti Foto Baru"}</span>
                          <input 
                            type="file" 
                            accept="image/*" 
                            className="hidden" 
                            disabled={isUploadingEditPhoto}
                            onChange={(e) => handleEditPhotoUpload(e)} 
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => {
                            if (confirm("Apakah Anda yakin ingin menghapus foto bukti fisik ini?")) {
                              setEditPhotoUrl("");
                              setEditItems(prev => prev.map(i => ({ ...i, photo_url: "" })));
                            }
                          }}
                          className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                          <span>Hapus Foto</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <label className="border-2 border-dashed border-amber-300 hover:border-blue-500 bg-white hover:bg-blue-50/30 rounded-xl p-6 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all group">
                    <div className="w-12 h-12 rounded-full bg-amber-100 group-hover:bg-blue-100 flex items-center justify-center text-amber-600 group-hover:text-blue-600 transition-colors shadow-2xs">
                      <Camera className="w-6 h-6" />
                    </div>
                    <div className="text-center">
                      <p className="text-xs font-bold text-slate-800">
                        {isUploadingEditPhoto ? "Sedang Mengunggah Foto..." : "Klik untuk Pilih &amp; Upload Foto Bukti Fisik"}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Mendukung kamera langsung / galeri (JPG, PNG, WEBP). Foto langsung tersimpan ke Supabase Storage.
                      </p>
                    </div>
                    <span className="mt-1 px-4 py-1.5 bg-blue-600 text-white text-xs font-bold rounded-lg group-hover:bg-blue-700 transition-colors shadow-xs flex items-center gap-1.5">
                      <UploadCloud className="w-4 h-4" />
                      <span>{isUploadingEditPhoto ? "Mengunggah..." : "Pilih File Foto"}</span>
                    </span>
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      disabled={isUploadingEditPhoto}
                      onChange={(e) => handleEditPhotoUpload(e)} 
                    />
                  </label>
                )}
              </div>

              {/* 2. INFORMASI DOKUMEN & PENGIRIMAN */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                    Informasi Dokumen &amp; Vendor
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Nomor PO / Referensi SPK <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={editPoNum}
                      onChange={(e) => setEditPoNum(e.target.value)}
                      placeholder="Contoh: PO-2026-001 / P36928"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Nomor Surat Jalan (DN)
                    </label>
                    <input
                      type="text"
                      value={editDnNum}
                      onChange={(e) => setEditDnNum(e.target.value)}
                      placeholder="Contoh: DN-2026-9901"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Nama Vendor / Supplier
                    </label>
                    <input
                      type="text"
                      value={editVendorName}
                      onChange={(e) => setEditVendorName(e.target.value)}
                      placeholder="Nama Vendor"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Tanggal Penerimaan Fisik
                    </label>
                    <input
                      type="date"
                      value={editReceivedDate}
                      onChange={(e) => setEditReceivedDate(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Status Penerimaan
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as ReceivingStatus)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold focus:bg-white focus:border-blue-500 focus:outline-none cursor-pointer"
                    >
                      <option value={ReceivingStatus.ACCEPTED}>Diterima Penuh (ACCEPTED)</option>
                      <option value={ReceivingStatus.PARTIAL_REJECT}>Ditolak Sebagian (PARTIAL REJECT)</option>
                      <option value={ReceivingStatus.FULL_REJECT}>Ditolak Penuh (FULL REJECT)</option>
                      <option value={ReceivingStatus.PENDING}>Menunggu Verifikasi (PENDING)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1 flex items-center gap-1">
                      <Ship className="w-3.5 h-3.5 text-blue-600" />
                      <span>Kapal Tujuan (Vessel)</span>
                    </label>
                    <select
                      value={editVesselName}
                      onChange={(e) => setEditVesselName(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold focus:bg-white focus:border-blue-500 focus:outline-none cursor-pointer"
                    >
                      {vesselOptions.map(v => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* 3. DAFTAR ITEM & KUANTITAS FISIK */}
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <div className="flex items-center gap-2">
                    <Boxes className="w-4 h-4 text-blue-600" />
                    <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                      Rincian Barang &amp; Kuantitas Fisik ({editItems.length} Item)
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-500">Sesuaikan jumlah unit diterima fisik</span>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 border-b border-slate-200 text-slate-700 font-mono text-[10px] uppercase">
                      <tr>
                        <th className="p-2.5">No</th>
                        <th className="p-2.5">Nama Sparepart</th>
                        <th className="p-2.5">Part Number</th>
                        <th className="p-2.5 text-center">Qty Dipesan</th>
                        <th className="p-2.5 text-center">Qty Diterima Fisik</th>
                        <th className="p-2.5">Satuan</th>
                        <th className="p-2.5">Status Fisik</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-150">
                      {editItems.map((itm, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="p-2.5 font-mono text-slate-500 text-center w-10">{idx + 1}</td>
                          <td className="p-2.5 font-medium">
                            <span className="font-bold text-slate-900 block">{itm.spare_part_name || itm.part_name || "Sparepart"}</span>
                          </td>
                          <td className="p-2.5 w-48">
                            <input
                              type="text"
                              value={itm.part_number !== undefined && itm.part_number !== null ? itm.part_number : ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditItems(prev => {
                                  const updated = [...prev];
                                  updated[idx] = { ...updated[idx], part_number: val };
                                  return updated;
                                });
                              }}
                              placeholder="Part Number..."
                              className="w-full px-2.5 py-1 bg-white border border-slate-300 rounded font-mono font-bold text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                              title="Edit Part Number"
                            />
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-slate-600">
                            {itm.qty_ordered || itm.qty_spk || itm.quantity || 1}
                          </td>
                          <td className="p-2.5 text-center w-28">
                            <input
                              type="number"
                              min="0"
                              value={itm.qty_received !== undefined ? itm.qty_received : (itm.qty_ordered || 1)}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setEditItems(prev => {
                                  const updated = [...prev];
                                  updated[idx] = { ...updated[idx], qty_received: val };
                                  return updated;
                                });
                              }}
                              className="w-20 px-2 py-1 bg-white border border-slate-300 rounded font-mono font-bold text-center text-xs focus:border-blue-500 focus:outline-none"
                            />
                          </td>
                          <td className="p-2.5 font-mono text-slate-600">
                            {itm.unit || "PCS"}
                          </td>
                          <td className="p-2.5">
                            <select
                              value={itm.item_matched || "Sesuai"}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditItems(prev => {
                                  const updated = [...prev];
                                  updated[idx] = { ...updated[idx], item_matched: val };
                                  return updated;
                                });
                              }}
                              className="px-2 py-1 bg-white border border-slate-300 rounded text-[11px] font-bold focus:border-blue-500 focus:outline-none cursor-pointer"
                            >
                              <option value="Sesuai">Sesuai Fisik</option>
                              <option value="Tidak Sesuai">Tidak Sesuai / Rusak</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4. CATATAN PENJAGA GUDANG */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700 uppercase">
                  Catatan Tambahan Penjaga Gudang / Kondisi Fisik
                </label>
                <textarea
                  rows={3}
                  value={editKeeperNotes}
                  onChange={(e) => setEditKeeperNotes(e.target.value)}
                  placeholder="Contoh: Barang tiba dalam kondisi baik, kardus bersegel utuh, foto fisik terlampir..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-sans focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>

            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 border-t border-slate-200 px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Data dan foto fisik akan langsung disinkronkan ke Supabase Cloud</span>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditModalOpen(false);
                    setEditingReceiving(null);
                  }}
                  className="px-4 py-2 border border-slate-300 text-slate-600 hover:bg-slate-100 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={isSavingEdit || isUploadingEditPhoto}
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold uppercase transition-all cursor-pointer flex items-center gap-2 shadow-xs active:scale-95"
                >
                  {isSavingEdit ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Menyimpan ke Supabase...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Simpan Perubahan &amp; Sinkronkan</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FULL SCREEN PHOTO LIGHTBOX MODAL */}
      {previewPhotoModal && (
        <div 
          className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center z-[70] p-4 cursor-pointer"
          onClick={() => setPreviewPhotoModal(null)}
        >
          <div 
            className="bg-slate-900 rounded-2xl max-w-4xl max-h-[92vh] overflow-hidden border border-slate-700 shadow-2xl flex flex-col items-center relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Header Bar */}
            <div className="w-full bg-slate-850 px-5 py-3 border-b border-slate-800 flex items-center justify-between text-white">
              <div className="flex items-center gap-2 font-display text-xs font-bold uppercase tracking-wider text-slate-200">
                <Camera className="w-4 h-4 text-blue-400" />
                <span>Foto Bukti Fisik Penerimaan Barang Masuk</span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewPhotoModal}
                  download={`bukti-penerimaan-${Date.now()}.jpg`}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-blue-400 hover:text-blue-300 text-xs font-mono font-bold rounded-lg border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Unduh file foto ini ke komputer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Foto</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewPhotoModal(null)}
                  className="bg-slate-800 hover:bg-rose-900/80 hover:text-rose-200 text-slate-400 p-1.5 rounded-lg border border-slate-700 cursor-pointer transition-colors"
                  title="Tutup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Photo Image Display */}
            <div className="p-4 flex items-center justify-center bg-slate-950/50 max-h-[75vh] overflow-auto">
              <img 
                src={previewPhotoModal} 
                alt="Foto Bukti Penerimaan Barang" 
                className="max-h-[72vh] max-w-full w-auto object-contain rounded-lg shadow-md border border-slate-800"
              />
            </div>

            {/* Bottom Footer Info */}
            <div className="w-full bg-slate-900 px-5 py-2.5 border-t border-slate-800 text-center text-slate-400 font-mono text-[11px] flex items-center justify-between">
              <span>Dokumen Bukti Fisik Penerimaan Gudang Logistik PT. BAG</span>
              <span className="text-slate-500">Klik area luar atau tombol silang untuk menutup</span>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CETAK SEMUA BARCODE ITEM INBOUND (UNTUK DIGUNTING) */}
      {barcodePrintReceiving && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center z-[9999] p-4 print:p-0 print:bg-white print:static print:inset-auto barcode-print-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden print:border-none print:shadow-none print:max-w-none print:max-h-none print:w-full print:rounded-none">
            
            {/* Modal Top Header (Hidden on Print) */}
            <div className="w-full bg-slate-900 px-6 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-white no-print">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-lg border border-emerald-500/30">
                  <QrCode className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-bold text-sm tracking-wide flex items-center gap-2">
                    <span>Cetak Label QR Code Item Inbound</span>
                    <span className="text-[10px] bg-emerald-600/40 text-emerald-300 font-mono px-2 py-0.5 rounded border border-emerald-500/30">
                      {printItemsList.length} Label
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    Dokumen: <strong className="text-white">{barcodePrintReceiving.spk_number || barcodePrintReceiving.purchase_order_num}</strong> • Kapal: <strong className="text-white">{barcodePrintReceiving.vessel_name || "Semua Armada Kapal"}</strong>
                  </div>
                </div>
              </div>

              {/* Action Toolbar */}
              <div className="flex items-center gap-2">
                {/* Print mode selector */}
                <div className="bg-slate-800 p-0.5 rounded-lg border border-slate-700 flex text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setBarcodePrintMode("single")}
                    className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${barcodePrintMode === "single" ? "bg-blue-600 text-white shadow-xs" : "text-slate-400 hover:text-white"}`}
                    title="Cetak 1 label untuk setiap item suku cadang terdaftar"
                  >
                    1 per Item ({barcodePrintReceiving.items?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarcodePrintMode("qty")}
                    className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${barcodePrintMode === "qty" ? "bg-blue-600 text-white shadow-xs" : "text-slate-400 hover:text-white"}`}
                    title="Cetak label sebanyak kuantitas unit yang diterima"
                  >
                    Sesuai QTY Diterima
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handlePrintAllBarcodes}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer active:scale-95"
                  title="Cetak label ke printer (Ctrl + P)"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Sekarang</span>
                </button>

                <button
                  type="button"
                  onClick={() => setBarcodePrintReceiving(null)}
                  className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                  title="Tutup"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Printable Body Content */}
            <div id="barcode-printable-area" className="p-6 overflow-y-auto flex-1 bg-slate-50 print:bg-white print:p-0">
              
              {/* Guidance for user on screen (Hidden on Print) */}
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-xl p-3 text-xs mb-5 flex items-center justify-between no-print shadow-2xs">
                <div className="flex items-center gap-2.5">
                  <Scissors className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    <strong>Format Label Siap Gunting (4 Kolom per Baris):</strong> Setiap kartu label menampilkan <strong>Nama Sparepart</strong>, <strong>Part Number</strong>, dan <strong>Gambar QR Code</strong> dengan garis putus-putus untuk digunting dan ditempelkan pada fisik barang.
                  </span>
                </div>
                <span className="text-[10px] text-emerald-700 font-mono font-bold bg-emerald-100 px-2.5 py-0.5 rounded shrink-0">
                  Grid 4 Kolom Siap Gunting
                </span>
              </div>

              {/* Print Document Title Header (Only Visible on Print) */}
              <div className="hidden print:block mb-3 pb-2 border-b-2 border-slate-800 text-center">
                <div className="text-[13px] font-black tracking-wider uppercase">LABEL QR CODE SUKU CADANG INBOUND</div>
                <div className="text-[9.5px] font-mono text-slate-600">
                  Dokumen: {barcodePrintReceiving.spk_number || barcodePrintReceiving.purchase_order_num} • Kapal: {barcodePrintReceiving.vessel_name || "Semua Kapal"} • Total: {printItemsList.length} Label • Tanggal Cetak: {new Date().toLocaleDateString("id-ID")}
                </div>
              </div>

              {/* Grid of Barcode / QR Cards (Exactly 4 per row) */}
              <div 
                id="barcode-printable-grid-content"
                className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-2 print:gap-2 barcode-printable-grid"
              >
                {printItemsList.map((itm: any, idx: number) => {
                  const pName = itm.spare_part_name || itm.part_name || "Suku Cadang";
                  const pNum = itm.part_number !== undefined && itm.part_number !== null ? String(itm.part_number).trim() : "-";
                  const bc = itm.barcode;
                  const targetUrl = getPublicSparePartUrl(itm.spare_part_id || itm.id || bc, bc);

                  return (
                    <div
                      key={itm.uniqueKey || idx}
                      className="barcode-printable-card border-2 border-dashed border-slate-300 print:border-slate-800 rounded-lg p-2 bg-white flex flex-col items-center justify-between text-center relative break-inside-avoid print:break-inside-avoid no-print-break"
                      style={{ minHeight: "155px", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}
                    >
                      {/* Cut guide indicator */}
                      <div className="cut-guide absolute top-1 left-1.5 text-[8px] text-slate-400 print:text-slate-500 font-mono flex items-center gap-0.5 select-none opacity-80">
                        <Scissors className="w-2.5 h-2.5" />
                        <span>✂</span>
                      </div>

                      {/* 1. Nama Sparepart */}
                      <div className="part-title w-full mt-0.5 mb-1 px-0.5">
                        <div className="text-[9.5px] font-black uppercase text-slate-900 leading-tight line-clamp-2" title={pName}>
                          {pName}
                        </div>
                      </div>

                      {/* 2. Part Number */}
                      <div className="part-pn mb-1">
                        <span className="inline-block text-[8.5px] font-mono font-black text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded max-w-full truncate">
                          PN: {pNum || "-"}
                        </span>
                      </div>

                      {/* 3. QR Code Graphic matching Catalog Sparepart */}
                      <div className="qr-container w-full flex flex-col items-center justify-center mt-auto">
                        <div className="qr-box p-1 bg-white border border-slate-200 rounded-lg shadow-2xs flex items-center justify-center">
                          <QRCode
                            value={targetUrl}
                            size={76}
                            style={{ height: "76px", width: "76px", maxWidth: "76px" }}
                            viewBox="0 0 256 256"
                          />
                        </div>
                        <span className="barcode-text text-[8px] font-mono font-bold text-slate-800 tracking-wider block mt-1">
                          #{bc}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

            </div>

            {/* Modal Bottom Footer Bar (Hidden on Print) */}
            <div className="bg-slate-100 px-6 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 font-mono no-print">
              <span>Total: {printItemsList.length} label QR Code siap dicetak (4 label per baris)</span>
              <button
                type="button"
                onClick={() => setBarcodePrintReceiving(null)}
                className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-lg transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
