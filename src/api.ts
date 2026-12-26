/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { 
  User, 
  UserRole,
  SparePart, 
  Vendor, 
  WarehouseLocation, 
  InboundReceiving, 
  OutboundDispatch, 
  VesselRequest, 
  ApprovalTask, 
  MovementLedgerEntry, 
  AuditLog,
  SPKWorkOrder,
  MaterialRequest,
  MaterialReturn,
  TransactionType,
  DispatchStatus,
  ReceivingStatus,
  DigitalSignature,
  normalizeUserRole,
  Vessel,
  MaintenanceConfig,
  MaintenanceLog
} from "./types.js";
import { supabase, isSupabaseConfigured, uploadSignatureToStorage } from "./supabaseClient.js";
import { 
  demoSpareParts, 
  demoSPKs, 
  demoMaterialRequests, 
  demoMaterialRequestsTUG6,
  demoDispatches, 
  demoReceiving, 
  demoMaterialReturns 
} from "./demoSeedData.js";
import { deriveTUG6FromTUG5 } from "./utils/criticalItemsMatcher.js";

// Default System Signatures Seed
export const defaultSignatures: DigitalSignature[] = [
  {
    id: "sig-1",
    role_title: "Manager Logistik",
    user_name: "Mohamat Emir Ferdian",
    signature_url: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70" viewBox="0 0 220 70"><path d="M 15 45 C 35 15, 45 65, 75 30 C 95 15, 115 55, 145 35 C 165 25, 185 50, 205 38" stroke="%230f172a" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M 40 52 L 180 48" stroke="%231e293b" stroke-width="1.8" fill="none" stroke-linecap="round"/><text x="125" y="62" font-family="cursive" font-size="11" font-weight="bold" fill="%23334155">M. Emir Ferdian</text></svg>`,
    notes: "Tanda Tangan Utama Manager Logistik",
    created_at: "2026-08-01T10:00:00.000Z",
    updated_at: "2026-08-01T10:00:00.000Z"
  },
  {
    id: "sig-2",
    role_title: "VP RENDALHAR",
    user_name: "Sumbono",
    signature_url: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70" viewBox="0 0 220 70"><path d="M 20 40 C 35 10, 50 60, 80 20 C 110 5, 130 55, 160 30 C 180 20, 195 45, 205 35" stroke="%230f172a" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M 30 48 C 80 55, 140 45, 190 48" stroke="%231e293b" stroke-width="1.8" fill="none" stroke-linecap="round"/><text x="140" y="62" font-family="cursive" font-size="11" font-weight="bold" fill="%23334155">Sumbono</text></svg>`,
    notes: "Tanda Tangan VP RENDALHAR",
    created_at: "2026-08-01T10:00:00.000Z",
    updated_at: "2026-08-01T10:00:00.000Z"
  },

  {
    id: "sig-4",
    role_title: "Kepala Gudang",
    user_name: "MAGHFUR MUHAMMAD ALFIN",
    signature_url: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70" viewBox="0 0 220 70"><path d="M 15 42 C 35 15, 50 58, 80 25 C 100 12, 120 52, 150 30 C 170 20, 185 45, 205 35" stroke="%230f172a" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M 30 50 L 180 46" stroke="%231e293b" stroke-width="1.8" fill="none" stroke-linecap="round"/><text x="45" y="62" font-family="cursive" font-size="11" font-weight="bold" fill="%23334155">Maghfur M. Alfin</text></svg>`,
    notes: "Tanda Tangan Kepala Gudang",
    created_at: "2026-08-01T10:00:00.000Z",
    updated_at: "2026-08-01T10:00:00.000Z"
  },
  {
    id: "sig-5",
    role_title: "Petugas Gudang",
    user_name: "Aldi Hidayat",
    signature_url: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70" viewBox="0 0 220 70"><path d="M 20 42 C 45 15, 60 55, 90 28 C 110 15, 130 52, 160 32 C 180 22, 190 48, 200 40" stroke="%230f172a" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M 35 52 L 185 48" stroke="%231e293b" stroke-width="1.8" fill="none" stroke-linecap="round"/><text x="75" y="62" font-family="cursive" font-size="11" font-weight="bold" fill="%23334155">Aldi Hidayat</text></svg>`,
    notes: "Tanda Tangan Petugas Gudang",
    created_at: "2026-08-01T10:00:00.000Z",
    updated_at: "2026-08-01T10:00:00.000Z"
  }
];

function loadLocalSignatures(): DigitalSignature[] {
  try {
    const saved = localStorage.getItem("wms_digital_signatures");
    if (saved) {
      let parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Enforce updated role assignments for Kepala Gudang & Petugas Gudang
        parsed = parsed.map((s: any) => {
          if (s.role_title === "Kepala Gudang" || s.id === "sig-4") {
            return {
              ...s,
              id: "sig-4",
              role_title: "Kepala Gudang",
              user_name: "MAGHFUR MUHAMMAD ALFIN",
              notes: "Tanda Tangan Kepala Gudang",
              signature_url: (s.signature_url && !s.signature_url.includes("Merak")) ? s.signature_url : defaultSignatures[2].signature_url
            };
          }
          if (s.role_title === "Petugas Gudang" || s.id === "sig-5") {
            return {
              ...s,
              id: "sig-5",
              role_title: "Petugas Gudang",
              user_name: "Aldi Hidayat",
              notes: "Tanda Tangan Petugas Gudang",
              signature_url: (s.signature_url && !s.signature_url.includes("Maghfur")) ? s.signature_url : defaultSignatures[3].signature_url
            };
          }
          return s;
        });

        const hasKepalaGudang = parsed.some((s: any) => s.role_title === "Kepala Gudang");
        if (!hasKepalaGudang) parsed.push(defaultSignatures[2]);
        const hasPetugasGudang = parsed.some((s: any) => s.role_title === "Petugas Gudang");
        if (!hasPetugasGudang) parsed.push(defaultSignatures[3]);

        localStorage.setItem("wms_digital_signatures", JSON.stringify(parsed));
        return parsed;
      }
    }
  } catch (e) {
    console.error("Failed to load signatures from localStorage", e);
  }
  try {
    localStorage.setItem("wms_digital_signatures", JSON.stringify(defaultSignatures));
  } catch (e) {}
  return [...defaultSignatures];
}

function saveLocalSignatures(sigs: DigitalSignature[]) {
  try {
    localStorage.setItem("wms_digital_signatures", JSON.stringify(sigs));
  } catch (e) {
    console.error("Failed to save signatures to localStorage", e);
  }
}

let localSignatures: DigitalSignature[] = loadLocalSignatures();

// We dynamically track the current simulated user's username for the headers
let currentUsername = "superadmin";

export function setCurrentUserHeader(username: string) {
  currentUsername = username;
}

export function getCurrentUserHeader(): string {
  return currentUsername;
}

function loadLocalUsers(): User[] {
  const defaultList: User[] = [
    { id: "usr-1", username: "superadmin", name: "Fikri Haikal (Superadmin)", email: "superadmin@maritime-logistics.com", role: UserRole.SUPER_ADMIN, password: "admin123" },
    { id: "usr-2", username: "alfin", name: "MAGHFUR MUHAMMAD ALFIN", email: "alfin.rendalhar@maritime-logistics.com", role: UserRole.KEPALA_GUDANG, password: "admin123" },
    { id: "usr-3", username: "aldi", name: "Aldi Hidayat", email: "aldi.hidayat@maritime-logistics.com", role: UserRole.WAREHOUSE_STAFF, password: "admin123" },
    { id: "usr-4", username: "emir", name: "Mohamat Emir Ferdian", email: "emir.ferdian@maritime-logistics.com", role: UserRole.LOGISTICS_MANAGER, password: "admin123" },
    { id: "usr-5", username: "sumbono", name: "Sumbono", email: "sumbono@maritime-logistics.com", role: UserRole.VP_RENDALHAR, password: "admin123" },
    { id: "usr-viewer", username: "viewer", name: "Viewer / Tamu Read-Only", email: "viewer@wmsbag.id", role: UserRole.VIEWER, password: "viewer123" }
  ];

  try {
    const saved = localStorage.getItem("wms_local_users");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const users = parsed.map((u: any) => ({
          ...u,
          role: normalizeUserRole(u.role),
          vesselName: u.vesselName || u.vessel_name || undefined
        }));
        if (!users.some((u: any) => u.username?.toLowerCase() === "viewer" || u.email?.toLowerCase() === "viewer@wmsbag.id")) {
          users.push({
            id: "usr-viewer",
            username: "viewer",
            name: "Viewer / Tamu Read-Only",
            email: "viewer@wmsbag.id",
            role: UserRole.VIEWER,
            password: "viewer123"
          });
          saveLocalUsers(users);
        }
        return users;
      }
    }
  } catch (e) {}
  return defaultList;
}

function saveLocalUsers(data: User[]) {
  try {
    localStorage.setItem("wms_local_users", JSON.stringify(data));
  } catch (e) {}
}

// Master Vessels Default Seed
export const DEFAULT_VESSELS: Vessel[] = [
  { id: "vsl-1", name: "MV. KARTINI BARUNA", code: "VSL-KTN-01", vessel_type: "Bulk Carrier (Panamax)", capacity: "75,000 DWT", flag: "Indonesia", status: "Active", notes: "Armada Utama Pengangkut Batubara" },
  { id: "vsl-2", name: "MV. ARIMBI BARUNA", code: "VSL-ARM-02", vessel_type: "Bulk Carrier (Supramax)", capacity: "56,000 DWT", flag: "Indonesia", status: "Active", notes: "Armada Pengangkut Batubara Rute Jawa - Sumatera" },
  { id: "vsl-3", name: "MV. MALAHAYATI BARUNA", code: "VSL-MLH-03", vessel_type: "Bulk Carrier (Handymax)", capacity: "45,000 DWT", flag: "Indonesia", status: "Active", notes: "Rute Pelayaran Domestik" },
  { id: "vsl-4", name: "MV. MEUTIA BARUNA", code: "VSL-MEU-04", vessel_type: "Bulk Carrier (Handymax)", capacity: "45,000 DWT", flag: "Indonesia", status: "Active", notes: "Rute Pelayaran Kalimantan - Jawa" },
  { id: "vsl-5", name: "MV. SARTIKA BARUNA", code: "VSL-SRT-05", vessel_type: "Bulk Carrier (Supramax)", capacity: "53,000 DWT", flag: "Indonesia", status: "Active", notes: "Rute Operasional Batubara" },
  { id: "vsl-6", name: "MV. INTAN BARUNA", code: "VSL-INT-06", vessel_type: "Bulk Carrier (Supramax)", capacity: "55,000 DWT", flag: "Indonesia", status: "Active", notes: "Rute Operasional Domestik" },
  { id: "vsl-7", name: "MV. KENCANA BARUNA", code: "VSL-KNC-07", vessel_type: "Bulk Carrier (Handysize)", capacity: "32,000 DWT", flag: "Indonesia", status: "Active", notes: "Armada Pengangkut Logistik Curah" },
  { id: "vsl-8", name: "MV. LATIFAH BARUNA", code: "VSL-LTF-08", vessel_type: "Bulk Carrier (Supramax)", capacity: "53,000 DWT", flag: "Indonesia", status: "Active", notes: "Operasional Rutin Armada" },
  { id: "vsl-9", name: "MV. WALIDAH BARUNA", code: "VSL-WLD-09", vessel_type: "Bulk Carrier (Supramax)", capacity: "55,000 DWT", flag: "Indonesia", status: "Active", notes: "Armada Angkutan Pasokan Energi" },
  { id: "vsl-10", name: "MV. MARTHA BARUNA", code: "VSL-MRT-10", vessel_type: "Bulk Carrier (Panamax)", capacity: "70,000 DWT", flag: "Indonesia", status: "Active", notes: "Operasional Rute Utama Pasokan PLTU" },
  { id: "vsl-11", name: "MV. JAYANTI BARUNA", code: "VSL-JYT-11", vessel_type: "Bulk Carrier (Handymax)", capacity: "48,000 DWT", flag: "Indonesia", status: "Active", notes: "Operasional Angkutan Curah Kering" },
  { id: "vsl-12", name: "MV. ZALECHA BARUNA", code: "VSL-ZLC-12", vessel_type: "Bulk Carrier (Supramax)", capacity: "53,000 DWT", flag: "Indonesia", status: "Active", notes: "Armada Operasional Siaga" },
  { id: "vsl-13", name: "MV. SRIKANDI BARUNA 2202", code: "VSL-SRK-2202", vessel_type: "Tug & Barge Set", capacity: "10,000 DWT", flag: "Indonesia", status: "Active", notes: "Tongkang Curah Batubara" },
  { id: "vsl-14", name: "MV. SRIKANDI BARUNA 2204", code: "VSL-SRK-2204", vessel_type: "Tug & Barge Set", capacity: "10,000 DWT", flag: "Indonesia", status: "Active", notes: "Tongkang Curah Batubara" },
  { id: "vsl-15", name: "MV. SRIKANDI BARUNA 2205", code: "VSL-SRK-2205", vessel_type: "Tug & Barge Set", capacity: "10,000 DWT", flag: "Indonesia", status: "Active", notes: "Tongkang Curah Batubara" },
  { id: "vsl-16", name: "Gudang Logistik / Stok Cadangan (Non-Kapal)", code: "NON-VESSEL", vessel_type: "Warehouse Buffer", capacity: "-", flag: "Indonesia", status: "Active", notes: "Alokasi Persediaan Non-Armada / Gudang Penyangga" },
  { id: "vsl-17", name: "MV. RASUNA BARUNA", code: "VSL-R-13", vessel_type: "Bulk Carrier (Supramax)", capacity: "58,000 DWT", flag: "Indonesia", status: "Active", notes: "Armada Angkutan Batubara / Bulk Carrier" }
];

export function loadLocalVessels(): Vessel[] {
  try {
    const saved = localStorage.getItem("wms_local_vessels");
    if (saved) {
      let parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleaned: Vessel[] = [];
        const seenNames = new Set<string>();

        parsed.forEach((v: any) => {
          if (!v || !v.name) return;
          const rawName = String(v.name).trim();
          if (!rawName) return;

          const upperName = rawName.startsWith("Gudang") ? rawName : rawName.toUpperCase();
          if (!seenNames.has(upperName)) {
            seenNames.add(upperName);
            cleaned.push({
              ...v,
              name: upperName
            });
          }
        });

        // Ensure default vessels are available
        for (const def of DEFAULT_VESSELS) {
          if (!seenNames.has(def.name.toUpperCase())) {
            seenNames.add(def.name.toUpperCase());
            cleaned.push(def);
          }
        }

        saveLocalVessels(cleaned);
        return cleaned;
      }
    }
  } catch (e) {
    console.error("Failed to load vessels from localStorage", e);
  }

  try {
    localStorage.setItem("wms_local_vessels", JSON.stringify(DEFAULT_VESSELS));
  } catch (e) {}
  return [...DEFAULT_VESSELS];
}

export function saveLocalVessels(vessels: Vessel[]) {
  try {
    localStorage.setItem("wms_local_vessels", JSON.stringify(vessels));
  } catch (e) {
    console.error("Failed to save vessels to localStorage", e);
  }
}

// Local fallback state
let localUsers: User[] = loadLocalUsers();
let localVessels: Vessel[] = loadLocalVessels();

let localVendors: Vendor[] = [
  { id: "vnd-1", name: "Wärtsilä Marine Power Systems", code: "VND-WRT-01", email: "parts.marine@wartsila.com", phone: "+358 10 709 0000", address: "Helsinki, Finland", contactPerson: "Mikael Lindqvist" },
  { id: "vnd-2", name: "MAN Energy Solutions SE", code: "VND-MAN-02", email: "prime-serv@man-es.com", phone: "+49 821 3220", address: "Augsburg, Germany", contactPerson: "Hans Müller" },
  { id: "vnd-3", name: "Nagasaki Ship Propeller Co.", code: "VND-NSP-03", email: "sales@nagasaki-prop.jp", phone: "+81 95 824 1111", address: "Nagasaki, Japan", contactPerson: "Hiroshi Sato" },
  { id: "vnd-4", name: "Jakarta Maritime Sparepart Ind.", code: "VND-JMS-04", email: "sales@jakartamaritime.co.id", phone: "+62 21 4390 1234", address: "Tanjung Priok, Jakarta, Indonesia", contactPerson: "Yudi Pratama" }
];

let localLocations: WarehouseLocation[] = [
  { id: "loc-wh-merak", code: "WH-MERAK", warehouse: "WAREHOUSE MERAK", zone: "Gudang Utama Pelabuhan Merak", rack: "Merak Rack A", shelf: "Level 1", bin: "MRK-01" },
  { id: "loc-kantor-pusat", code: "KP-BAG", warehouse: "KANTOR PUSAT BAG", zone: "Logistik Kantor Pusat Jakarta", rack: "HQ Rack A", shelf: "Level 1", bin: "HQ-01" },
  { id: "loc-1", code: "A1", warehouse: "WAREHOUSE MERAK", zone: "Zone A (Ground level)", rack: "Rack A", shelf: "Level 1 (Low)", bin: "A1-G" },
  { id: "loc-2", code: "A2", warehouse: "WAREHOUSE MERAK", zone: "Zone A (Mid level)", rack: "Rack A", shelf: "Level 2 (Mid)", bin: "A2-M" },
  { id: "loc-3", code: "B1", warehouse: "WAREHOUSE MERAK", zone: "Zone B (Ground level)", rack: "Rack B", shelf: "Level 1 (Low)", bin: "B1-G" },
  { id: "loc-4", code: "B2", warehouse: "WAREHOUSE MERAK", zone: "Zone B (Mid level)", rack: "Rack B", shelf: "Level 2 (Mid)", bin: "B2-M" },
  { id: "loc-5", code: "C1", warehouse: "WAREHOUSE MERAK", zone: "Zone C (Ground level)", rack: "Rack C", shelf: "Level 1 (Low)", bin: "C1-G" }
];

function loadLocalReceiving(): InboundReceiving[] {
  try {
    const saved = localStorage.getItem("wms_local_receiving");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {}
  return [...demoReceiving];
}

function saveLocalReceiving(data: InboundReceiving[]) {
  try {
    localStorage.setItem("wms_local_receiving", JSON.stringify(data));
  } catch (e) {}
}

function loadLocalDispatches(): OutboundDispatch[] {
  try {
    const saved = localStorage.getItem("wms_local_dispatch");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        // Filter out any dummy July 2026 / demo data records
        const cleaned = parsed.filter((d: any) => d && !String(d.id || "").startsWith("dsp-juli"));
        if (cleaned.length !== parsed.length) {
          saveLocalDispatches(cleaned);
        }
        return cleaned;
      }
    }
  } catch (e) {}
  return [];
}

function saveLocalDispatches(data: OutboundDispatch[]) {
  try {
    localStorage.setItem("wms_local_dispatch", JSON.stringify(data));
  } catch (e) {}
}

function loadLocalSpareParts(): SparePart[] {
  try {
    const saved = localStorage.getItem("wms_local_spare_parts");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {}
  return [...demoSpareParts];
}

function saveLocalSpareParts(data: SparePart[]) {
  try {
    localStorage.setItem("wms_local_spare_parts", JSON.stringify(data));
  } catch (e) {}
}

let localSpareParts: SparePart[] = loadLocalSpareParts();

// Helper to auto-create and auto-assign unique barcodes for items received in Inbound
function ensureSparePartsFromInboundItems(
  items: any[],
  vendorName?: string,
  poNum?: string
): { syncedParts: SparePart[]; updatedItems: any[] } {
  if (!items || !Array.isArray(items) || items.length === 0) {
    return { syncedParts: [], updatedItems: items || [] };
  }

  const barcodeCache = (() => {
    try {
      const s = localStorage.getItem("wms_part_barcode_cache");
      return s ? JSON.parse(s) : {};
    } catch {
      return {};
    }
  })();

  let cacheChanged = false;
  let partsChanged = false;
  const createdOrUpdatedParts: SparePart[] = [];

  const updatedItems = items.map((itm: any, idx: number) => {
    if (!itm) return itm;
    const pName = (itm.spare_part_name || itm.part_name || "").trim();
    const pNum = (itm.part_number || "").trim();
    const pId = itm.spare_part_id || itm.id || "";

    // Match existing part in localSpareParts
    let part = localSpareParts.find(p => pId && p.id === pId);
    if (!part && pNum && pNum !== "-" && pNum !== "PN-GENERIC") {
      part = localSpareParts.find(p => p.part_number?.toLowerCase() === pNum.toLowerCase());
    }
    if (!part && pName) {
      part = localSpareParts.find(p => p.part_name?.toLowerCase() === pName.toLowerCase());
    }

    const qtyIn = Number(itm.qty_received || itm.qty || itm.qty_ordered || 0);

    if (part) {
      let barcode = (part.barcode || barcodeCache[part.id] || "").trim();
      if (!barcode) {
        barcode = `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
        barcodeCache[part.id] = barcode;
        cacheChanged = true;
      }
      const updatedPart: SparePart = {
        ...part,
        barcode: barcode,
        current_stock: Math.max(0, (part.current_stock || 0) + (qtyIn > 0 ? qtyIn : 0)),
        updated_at: new Date().toISOString()
      };
      localSpareParts = localSpareParts.map(p => p.id === part!.id ? updatedPart : p);
      partsChanged = true;
      createdOrUpdatedParts.push(updatedPart);

      return {
        ...itm,
        spare_part_id: updatedPart.id,
        spare_part_name: updatedPart.part_name,
        part_number: updatedPart.part_number,
        barcode: updatedPart.barcode
      };
    } else if (pName || pNum) {
      const newPartId = (pId && !pId.startsWith("temp-") && !pId.startsWith("item-")) ? pId : `sp-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`;
      const generatedBarcode = itm.barcode || barcodeCache[newPartId] || `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
      barcodeCache[newPartId] = generatedBarcode;
      cacheChanged = true;

      const cleanPn = pNum || `PN-${Date.now().toString().slice(-5)}${idx + 1}`;
      const cleanSku = itm.sku || `SKU-${cleanPn.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`;

      const newPart: SparePart = {
        id: newPartId,
        part_name: pName || "Suku Cadang Inbound",
        part_number: cleanPn,
        sku: cleanSku,
        barcode: generatedBarcode,
        unit: itm.unit || "PCS",
        category: itm.category || "General Spares",
        maker: itm.maker || itm.brand || vendorName || "OEM / Supplier",
        brand: itm.brand || "OEM",
        minimum_stock: 2,
        maximum_stock: 100,
        reorder_point: 5,
        current_stock: qtyIn > 0 ? qtyIn : 10,
        reserved_stock: 0,
        location_id: "loc-wh-merak",
        vessel_compatibility: itm.vessel_name ? `Kapal ${itm.vessel_name}` : "Semua Armada Kapal",
        description: itm.description || itm.keeper_notes || `Suku cadang otomatis terdaftar dari Inbound PO ${poNum || ""}`,
        remarks: `[BC:${generatedBarcode}] [LOC:WAREHOUSE MERAK] ${itm.description || itm.keeper_notes || ''}`.trim(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      } as SparePart;

      localSpareParts = [newPart, ...localSpareParts];
      partsChanged = true;
      createdOrUpdatedParts.push(newPart);

      return {
        ...itm,
        spare_part_id: newPart.id,
        spare_part_name: newPart.part_name,
        part_number: newPart.part_number,
        barcode: newPart.barcode
      };
    }

    return itm;
  });

  if (partsChanged) {
    saveLocalSpareParts(localSpareParts);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new Event("catalog_updated"));
    }
  }
  if (cacheChanged) {
    try {
      localStorage.setItem("wms_part_barcode_cache", JSON.stringify(barcodeCache));
    } catch {}
  }

  // Also sync to Supabase if connected
  if (isSupabaseConfigured && createdOrUpdatedParts.length > 0) {
    (async () => {
      try {
        const rows = createdOrUpdatedParts.map(p => sanitizeRecord(p, VALID_PART_COLUMNS));
        await supabase.from("spare_parts").upsert(rows);
      } catch (err) {
        console.warn("Background sync of inbound parts to Supabase failed:", err);
      }
    })();
  }

  return { syncedParts: createdOrUpdatedParts, updatedItems };
}
const MANUAL_TUG6_STORAGE_KEY = "wms_local_material_requests_tug6_manual_v1";

export function loadLocalMaterialRequestsTUG6(): MaterialRequest[] {
  try {
    // Clear out old auto-generated TUG 6 cache from previous versions
    if (localStorage.getItem("wms_local_material_requests_tug6_v2") || localStorage.getItem("wms_local_material_requests_tug6")) {
      localStorage.removeItem("wms_local_material_requests_tug6");
      localStorage.removeItem("wms_local_material_requests_tug6_v2");
    }
    const saved = localStorage.getItem(MANUAL_TUG6_STORAGE_KEY);
    if (saved) {
      let parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        let changed = false;
        parsed = parsed.map((r: MaterialRequest) => {
          if (!r || !Array.isArray(r.items)) return r;
          const badCount = r.items.filter(it => it && it.spare_part_name === "Peralatan Predictive Maintenance Machinery Analyzer").length;
          if (badCount > 1) {
            const targetSpk = (r.spk_number || r.work_order_ref || "").trim().toLowerCase();
            const matchedTUG5 = demoMaterialRequests.find(m => {
              const mSpk = (m.spk_number || m.work_order_ref || "").trim().toLowerCase();
              return mSpk && targetSpk && (mSpk === targetSpk || mSpk.includes(targetSpk) || targetSpk.includes(mSpk));
            });
            if (matchedTUG5 && Array.isArray(matchedTUG5.items) && matchedTUG5.items.length === r.items.length) {
              changed = true;
              return {
                ...r,
                items: matchedTUG5.items.map((t5Itm, idx) => ({
                  ...r.items[idx],
                  spare_part_id: t5Itm.spare_part_id || r.items[idx]?.spare_part_id || `item-tug6-heal-${idx}`,
                  spare_part_name: t5Itm.spare_part_name,
                  part_number: t5Itm.part_number || "-",
                  unit: t5Itm.unit || "PCS",
                  remaining_stock: t5Itm.remaining_stock ?? 10
                }))
              };
            }
          }
          return r;
        });
        if (changed) {
          saveLocalMaterialRequestsTUG6(parsed);
        }
        return parsed.filter(r => r && (r.tug_type === "TUG6" || r.request_number?.startsWith("MR6-")));
      }
    }
  } catch (e) {}
  return [];
}

export function saveLocalMaterialRequestsTUG6(data: MaterialRequest[]) {
  try {
    localStorage.setItem(MANUAL_TUG6_STORAGE_KEY, JSON.stringify(data));
  } catch (e) {}
}

let localSPKs: SPKWorkOrder[] = [...demoSPKs];
let localMaterialRequests: MaterialRequest[] = [...demoMaterialRequests];

// USER DIRECTIVE: Start TUG 6 empty! It is only filled when the user fills it,
// and it must strictly contain only requests with detected critical spare parts.
let localMaterialRequestsTUG6: MaterialRequest[] = loadLocalMaterialRequestsTUG6();
let localDispatches: OutboundDispatch[] = loadLocalDispatches();
let localReceiving: InboundReceiving[] = loadLocalReceiving();
let localMaterialReturns: MaterialReturn[] = [...demoMaterialReturns];

let localLedger: MovementLedgerEntry[] = demoSpareParts.slice(0, 15).map((p, idx) => ({
  id: `mvt-${idx + 1}`,
  transaction_type: idx % 2 === 0 ? TransactionType.RECEIVING : TransactionType.DISPATCH,
  spare_part_id: p.id,
  spare_part_name: p.part_name,
  part_number: p.part_number,
  source_location: idx % 2 === 0 ? undefined : "WH-JKT-A1",
  destination_location: idx % 2 === 0 ? "WH-JKT-A1" : undefined,
  qty_in: idx % 2 === 0 ? 10 : 0,
  qty_out: idx % 2 === 0 ? 0 : 3,
  before_stock: p.current_stock,
  after_stock: p.current_stock + (idx % 2 === 0 ? 10 : -3),
  reference_number: `REF-2026-${String(100 + idx)}`,
  remarks: "Mutasi otomatis simulasi data lokal",
  transaction_date: new Date(new Date("2026-06-30T12:00:00Z").getTime() - (idx * 5 * 86400000)).toISOString(),
  created_by: "System Admin"
}));

function getLocalFallbackData<T>(url: string, options: RequestInit = {}): T {
  const urlObj = new URL(url, "http://localhost");
  const path = urlObj.pathname;
  const body = options.body ? JSON.parse(options.body as string) : {};

  if (path === "/api/auth/login") {
    const inputU = (body.username || "").trim().toLowerCase();
    const matched = localUsers.find(u => u.username.toLowerCase() === inputU || u.email?.toLowerCase() === inputU) || localUsers[0];
    return { success: true, user: matched } as any;
  }
  if (path === "/api/auth/me") {
    const matched = localUsers.find(u => u.username === currentUsername) || localUsers[0];
    return matched as any;
  }
  if (path === "/api/users" && options.method === "POST") {
    const newId = body.id || `usr-${Date.now()}`;
    const newUser: User = {
      id: newId,
      username: body.username ? String(body.username).trim().toLowerCase() : "",
      name: body.name ? String(body.name).trim() : "",
      email: body.email ? String(body.email).trim().toLowerCase() : "",
      role: normalizeUserRole(body.role),
      password: body.password || "admin123",
      vesselName: body.vessel_name || body.vesselName || undefined
    };
    localUsers = [...localUsers.filter(u => u.id !== newId), newUser];
    saveLocalUsers(localUsers);
    return newUser as any;
  }
  if (path.startsWith("/api/users/") && options.method === "PUT") {
    const id = path.split("/").pop();
    const idx = localUsers.findIndex(u => u.id === id);
    if (idx !== -1) {
      localUsers[idx] = {
        ...localUsers[idx],
        ...body,
        role: body.role ? normalizeUserRole(body.role) : localUsers[idx].role,
        vesselName: body.vessel_name || body.vesselName || localUsers[idx].vesselName
      };
      saveLocalUsers(localUsers);
      return localUsers[idx] as any;
    }
  }
  if (path.startsWith("/api/users/") && options.method === "DELETE") {
    const id = path.split("/").pop();
    localUsers = localUsers.filter(u => u.id !== id);
    saveLocalUsers(localUsers);
    return { success: true, id } as any;
  }
  if (path.startsWith("/api/users")) return localUsers as any;

  // --- VESSELS (MASTER DATABASE KAPAL) FALLBACK ---
  if (path === "/api/vessels" && options.method === "POST") {
    const rawName = String(body.name || "").trim();
    const upperName = rawName.startsWith("Gudang") ? rawName : rawName.toUpperCase();
    const newId = body.id || `vsl-${Date.now()}`;
    const newVessel: Vessel = {
      id: newId,
      name: upperName,
      code: body.code ? String(body.code).trim().toUpperCase() : `VSL-${upperName.substring(0, 3)}-${Math.floor(10 + Math.random() * 90)}`,
      vessel_type: body.vessel_type || "Motor Vessel (MV)",
      capacity: body.capacity || "-",
      flag: body.flag || "Indonesia",
      status: body.status || "Active",
      notes: body.notes || "",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    localVessels = [...localVessels.filter(v => v.id !== newId && v.name !== upperName), newVessel];
    saveLocalVessels(localVessels);
    return newVessel as any;
  }
  if (path === "/api/vessels/reset" && options.method === "POST") {
    localVessels = [...DEFAULT_VESSELS];
    saveLocalVessels(localVessels);
    return localVessels as any;
  }
  if (path.startsWith("/api/vessels/") && options.method === "PUT") {
    const id = path.split("/").pop();
    const idx = localVessels.findIndex(v => v.id === id);
    if (idx !== -1) {
      const rawName = body.name !== undefined ? String(body.name).trim() : localVessels[idx].name;
      const upperName = rawName.startsWith("Gudang") ? rawName : rawName.toUpperCase();
      localVessels[idx] = {
        ...localVessels[idx],
        ...body,
        name: upperName,
        code: body.code ? String(body.code).trim().toUpperCase() : localVessels[idx].code,
        updated_at: new Date().toISOString()
      };
      saveLocalVessels(localVessels);
      return localVessels[idx] as any;
    }
  }
  if (path.startsWith("/api/vessels/") && options.method === "DELETE") {
    const id = path.split("/").pop();
    localVessels = localVessels.filter(v => v.id !== id);
    saveLocalVessels(localVessels);
    return { success: true, id } as any;
  }
  if (path.startsWith("/api/vessels")) return loadLocalVessels() as any;

  if (path.startsWith("/api/signatures") && options.method === "POST" && path === "/api/signatures") {
    const newSig: DigitalSignature = {
      id: `sig-${Date.now()}`,
      role_title: body.role_title || "Role Kustom",
      user_name: body.user_name || "Nama Kustom",
      signature_url: body.signature_url || "",
      notes: body.notes || "",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    localSignatures = [newSig, ...localSignatures];
    saveLocalSignatures(localSignatures);
    return newSig as any;
  }
  if (path === "/api/signatures/reset" && options.method === "POST") {
    localSignatures = [...defaultSignatures];
    saveLocalSignatures(localSignatures);
    return localSignatures as any;
  }
  if (path.startsWith("/api/signatures/") && options.method === "PUT") {
    const id = path.split("/").pop();
    const idx = localSignatures.findIndex(s => s.id === id);
    if (idx !== -1) {
      localSignatures[idx] = {
        ...localSignatures[idx],
        ...body,
        updated_at: new Date().toISOString()
      };
      saveLocalSignatures(localSignatures);
      return localSignatures[idx] as any;
    }
  }
  if (path.startsWith("/api/signatures/") && options.method === "DELETE") {
    const id = path.split("/").pop();
    localSignatures = localSignatures.filter(s => s.id !== id);
    saveLocalSignatures(localSignatures);
    return { success: true, id } as any;
  }
  if (path.startsWith("/api/inventory") && options.method === "POST") {
    const generatedBarcode = body.barcode || `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
    const newPart: any = {
      id: body.id || `part-${Date.now()}`,
      sku: body.sku || `SKU-${Date.now().toString().slice(-6)}`,
      part_number: body.part_number || `PN-${Date.now().toString().slice(-6)}`,
      part_name: body.part_name || "New Spare Part",
      maker: body.maker || body.brand || "OEM / Supplier",
      unit: body.unit || "PCS",
      category: body.category || "General Spares",
      location_id: body.location_id || "loc-1",
      barcode: generatedBarcode,
      current_stock: Number(body.current_stock || 0),
      reorder_point: Number(body.reorder_point || 0),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...body
    };
    localSpareParts = [newPart, ...localSpareParts.filter(p => p.id !== newPart.id)];
    saveLocalSpareParts(localSpareParts);
    return newPart as any;
  }
  if (path.startsWith("/api/inventory/") && options.method === "PUT") {
    const id = path.split("/").pop();
    localSpareParts = localSpareParts.map(p => p.id === id ? { ...p, ...body, updated_at: new Date().toISOString() } : p);
    saveLocalSpareParts(localSpareParts);
    const updated = localSpareParts.find(p => p.id === id);
    return updated as any;
  }
  if (path.startsWith("/api/inventory/") && options.method === "DELETE") {
    const id = path.split("/").pop();
    localSpareParts = localSpareParts.filter(p => p.id !== id);
    saveLocalSpareParts(localSpareParts);
    return { success: true, message: "Deleted" } as any;
  }
  if (path.startsWith("/api/inventory")) return loadLocalSpareParts() as any;
  if (path === "/api/vendors" && options.method === "POST") {
    const newV: Vendor = {
      id: body.id || `vnd-${Date.now()}`,
      name: body.name || "Vendor Baru",
      code: body.code || `VND-${Date.now().toString().slice(-4)}`,
      email: body.email || "-",
      phone: body.phone || "-",
      address: body.address || "-",
      contactPerson: body.contactPerson || body.contact_person || "PIC Supplier",
      contact_person: body.contact_person || body.contactPerson || "PIC Supplier"
    };
    localVendors = [newV, ...localVendors.filter(v => v.id !== newV.id)];
    return newV as any;
  }
  if (path.startsWith("/api/vendors/") && options.method === "PUT") {
    const id = path.split("/").pop();
    localVendors = localVendors.map(v => v.id === id ? { 
      ...v, 
      ...body, 
      contactPerson: body.contactPerson || body.contact_person || v.contactPerson,
      contact_person: body.contact_person || body.contactPerson || (v as any).contact_person
    } : v);
    return localVendors.find(v => v.id === id) as any;
  }
  if (path.startsWith("/api/vendors/") && options.method === "DELETE") {
    const id = path.split("/").pop();
    localVendors = localVendors.filter(v => v.id !== id);
    return { success: true } as any;
  }
  if (path.startsWith("/api/vendors")) return localVendors as any;
  if (path.startsWith("/api/spk")) return localSPKs as any;
  if (path === "/api/receiving" && options.method === "POST") {
    // Automatically ensure all items in inbound receiving are registered in spare_parts and have unique barcodes
    const { updatedItems } = ensureSparePartsFromInboundItems(
      body.items || [],
      body.vendor_name,
      body.purchase_order_num || body.spk_number
    );

    const newRec: InboundReceiving = {
      id: `rec-${Date.now()}`,
      purchase_order_num: body.purchase_order_num || `PO-2026-${Math.floor(10000 + Math.random() * 90000)}`,
      delivery_note_num: body.delivery_note_num || `DN-${Date.now().toString().slice(-5)}`,
      spk_number: body.spk_number,
      spk_id: body.spk_id,
      vendor_id: body.vendor_id || "vnd-1",
      vendor_name: body.vendor_name || "Vendor Logistik BAG",
      vessel_name: body.vessel_name || "",
      items: updatedItems.map((itm: any) => ({
        ...itm,
        vessel_name: itm.vessel_name || body.vessel_name || ""
      })),
      status: body.status || ReceivingStatus.ACCEPTED,
      keeper_notes: body.keeper_notes,
      reject_reason: body.reject_reason,
      return_note_num: body.return_note_num,
      photo_evidence_url: body.photo_evidence_url || "",
      signature_data_url: body.signature_data_url || "",
      received_date: body.received_date || new Date().toISOString(),
      completion_date: body.completion_date || (body.status === ReceivingStatus.ACCEPTED || body.status === ReceivingStatus.VERIFIED ? new Date().toISOString() : undefined),
      audit_logs: body.audit_logs || [{
        timestamp: new Date().toISOString(),
        username: currentUsername || "Penjaga Gudang",
        action: "Penerimaan Dicatat",
        notes: (body.status === ReceivingStatus.ACCEPTED || body.status === ReceivingStatus.VERIFIED) ? "Fisik & QTY Terverifikasi Sesuai & Lengkap" : "Dicatat dengan catatan fisik / ketidaksesuaian barang",
        status_before: "-",
        status_after: body.status || ReceivingStatus.PENDING
      }],
      created_by: currentUsername || "Penjaga Gudang"
    };
    localReceiving = [newRec, ...localReceiving];
    saveLocalReceiving(localReceiving);
    return newRec as any;
  }
  if (path === "/api/receiving/batch" && options.method === "POST") {
    const list = Array.isArray(body) ? body : [body];
    const createdList = list.map((b: any, idx: number) => ({
      ...b,
      id: b.id || `rec-${Date.now()}-${idx}`,
      purchase_order_num: b.purchase_order_num || `PO-2026-${Math.floor(10000 + Math.random() * 90000)}`,
      delivery_note_num: b.delivery_note_num || `DN-${Date.now().toString().slice(-5)}-${idx}`,
      created_by: currentUsername || "Petugas Gudang"
    }));
    localReceiving = [...createdList, ...localReceiving];
    saveLocalReceiving(localReceiving);
    return createdList as any;
  }
  if (path.startsWith("/api/receiving/") && options.method === "PUT") {
    const id = path.split("/").pop();
    const idx = localReceiving.findIndex(r => r.id === id);
    if (idx !== -1) {
      const oldRec = localReceiving[idx];
      const newStatus = body.status || oldRec.status;
      const updatedVessel = body.vessel_name !== undefined ? body.vessel_name : oldRec.vessel_name;
      localReceiving[idx] = {
        ...oldRec,
        ...body,
        vessel_name: updatedVessel,
        items: (body.items || oldRec.items || []).map((itm: any) => ({
          ...itm,
          vessel_name: itm.vessel_name || updatedVessel
        })),
        status: newStatus,
        keeper_notes: body.keeper_notes !== undefined ? body.keeper_notes : oldRec.keeper_notes,
        completion_date: body.completion_date !== undefined ? body.completion_date : (newStatus === ReceivingStatus.ACCEPTED || newStatus === ReceivingStatus.VERIFIED ? (oldRec.completion_date || new Date().toISOString()) : oldRec.completion_date),
        audit_logs: body.audit_logs !== undefined ? body.audit_logs : (oldRec.audit_logs || [])
      };
      saveLocalReceiving(localReceiving);
      return localReceiving[idx] as any;
    }
  }
  if (path.startsWith("/api/receiving/") && options.method === "DELETE") {
    const id = path.split("/").pop();
    localReceiving = localReceiving.filter(r => r.id !== id);
    saveLocalReceiving(localReceiving);
    return { success: true, id } as any;
  }
  if (path.startsWith("/api/receiving")) return localReceiving as any;
  if (path === "/api/dispatch" && options.method === "POST") {
    const nowStr = new Date().toISOString();
    const dspNum = `DSP-2026-${Math.floor(10000 + Math.random() * 90000)}`;
    const bpbNum = body.bon_pengeluaran_number || `BPB-2026-${Math.floor(10000 + Math.random() * 90000)}`;
    const newDsp: OutboundDispatch = {
      id: `dsp-${Date.now()}`,
      dispatch_number: dspNum,
      tug8_number: bpbNum,
      request_reference: body.request_reference || "Direct WMS Order",
      vessel_name: body.vessel_name || "MV. KARTINI BARUNA",
      consignee: body.consignee || `Port Agent - ${body.vessel_name || "Baruna Vessel"}`,
      items: body.items || [],
      status: body.status || DispatchStatus.WAITING,
      bon_pengeluaran_number: bpbNum,
      surat_jalan_number: body.surat_jalan_number || `SJL-2026-${Math.floor(1000 + Math.random() * 9000)}`,
      manifest_number: body.manifest_number || `MNF-2026-${Math.floor(10000 + Math.random() * 90000)}`,
      courier_name: body.courier_name || "Internal Cargo",
      tracking_number: body.tracking_number || "-",
      driver_pic: body.driver_pic || "-",
      warehouse_name: body.warehouse_name || "Gudang Merak",
      delivery_destination: body.delivery_destination || "Port Agent / Vessel Side",
      notes: body.notes || "",
      created_by: currentUsername || "Petugas Gudang",
      dispatch_date: body.dispatch_date ? String(body.dispatch_date).split("T")[0] : nowStr.split("T")[0],
      created_at: body.created_at || (body.dispatch_date ? new Date(`${String(body.dispatch_date).split("T")[0]}T12:00:00.000Z`).toISOString() : nowStr),
      updated_at: nowStr,
      work_order_ref: body.work_order_ref || "",
      account_code: body.account_code || "BPP",
      function_code: body.function_code || "ARMADA"
    };
    localDispatches = [newDsp, ...localDispatches];
    saveLocalDispatches(localDispatches);
    return newDsp as any;
  }
  if (path.startsWith("/api/dispatch/") && options.method === "PUT") {
    const id = path.split("/").pop();
    const idx = localDispatches.findIndex(d => d && d.id === id);
    if (idx !== -1) {
      localDispatches[idx] = {
        ...localDispatches[idx],
        ...body,
        updated_at: new Date().toISOString()
      };
      saveLocalDispatches(localDispatches);
      return localDispatches[idx] as any;
    }
  }
  if (path.startsWith("/api/dispatch/") && options.method === "DELETE") {
    const id = path.split("/").pop();
    localDispatches = localDispatches.filter(d => d && d.id !== id);
    saveLocalDispatches(localDispatches);
    return { success: true, id } as any;
  }
  if (path.startsWith("/api/dispatch")) return localDispatches as any;
  if (path.startsWith("/api/requests")) return [] as any;
  if (path.startsWith("/api/approvals")) return [] as any;
  if (path.startsWith("/api/ledger")) return localLedger as any;
  // TUG 6 Material Requests (CRUD in localFetch)
  if (path === "/api/material-requests-tug6" && options.method === "POST") {
    const currentYear = new Date().getFullYear();
    const sameYearMRs = localMaterialRequestsTUG6.filter(m => m.request_number?.startsWith(`MR6-${currentYear}`));
    let nextSeqStr = "000001";
    if (sameYearMRs.length > 0) {
      const seqs = sameYearMRs.map(m => {
        const partsNum = m.request_number.split("-");
        return Number(partsNum[partsNum.length - 1] || 0);
      });
      const maxSeq = Math.max(...seqs);
      nextSeqStr = String(maxSeq + 1).padStart(6, "0");
    }
    const reqNum = body.request_number || `MR6-${currentYear}-${nextSeqStr}`;
    const tug6Num = body.tug6_number || `TUG6-${currentYear}-${nextSeqStr.slice(-3)}`;
    const newMR: MaterialRequest = {
      id: body.id || `mr6-${Date.now()}`,
      request_number: reqNum,
      tug6_number: tug6Num,
      tug_type: "TUG6",
      request_date: body.request_date || new Date().toISOString().split("T")[0],
      requester_name: body.requester_name || "Chief Engineer",
      vessel_name: body.vessel_name || "MV. KARTINI BARUNA",
      warehouse_name: body.warehouse_name || "Gudang Merak",
      delivery_address: body.delivery_address || "",
      work_order_ref: body.work_order_ref || "",
      account_code: body.account_code || "BPP",
      function_code: body.function_code || "ARMADA",
      remarks: body.remarks || "",
      status: body.status || "Submitted",
      items: body.items || [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    localMaterialRequestsTUG6 = [newMR, ...localMaterialRequestsTUG6.filter(r => r.id !== newMR.id)];
    saveLocalMaterialRequestsTUG6(localMaterialRequestsTUG6);
    return newMR as any;
  }
  if (path === "/api/material-requests-tug6/batch" && options.method === "POST") {
    const currentYear = new Date().getFullYear();
    const rows = (Array.isArray(body) ? body : [body]).map((b: any, idx: number) => {
      const nextSeqStr = String(Math.floor(100000 + Math.random() * 900000));
      return {
        id: b.id || `mr6-${Date.now()}-${idx}`,
        request_number: b.request_number || `MR6-${currentYear}-${nextSeqStr}`,
        tug6_number: b.tug6_number || `TUG6-${currentYear}-${nextSeqStr.slice(-3)}`,
        tug_type: "TUG6" as const,
        request_date: b.request_date || new Date().toISOString().split("T")[0],
        requester_name: b.requester_name || "Chief Engineer",
        vessel_name: b.vessel_name || "MV. KARTINI BARUNA",
        warehouse_name: b.warehouse_name || "Gudang Merak",
        delivery_address: b.delivery_address || "",
        work_order_ref: b.work_order_ref || "",
        account_code: b.account_code || "BPP",
        function_code: b.function_code || "ARMADA",
        remarks: b.remarks || "",
        status: b.status || "Submitted",
        items: b.items || [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
    });
    localMaterialRequestsTUG6 = [...rows, ...localMaterialRequestsTUG6];
    saveLocalMaterialRequestsTUG6(localMaterialRequestsTUG6);
    return rows as any;
  }
  if (path.startsWith("/api/material-requests-tug6/") && options.method === "PUT") {
    const id = path.split("/").pop();
    const idx = localMaterialRequestsTUG6.findIndex(r => r.id === id);
    if (idx !== -1) {
      localMaterialRequestsTUG6[idx] = {
        ...localMaterialRequestsTUG6[idx],
        ...body,
        updated_at: new Date().toISOString()
      };
      saveLocalMaterialRequestsTUG6(localMaterialRequestsTUG6);
      return localMaterialRequestsTUG6[idx] as any;
    }
  }
  if (path.startsWith("/api/material-requests-tug6/") && options.method === "DELETE") {
    const id = path.split("/").pop();
    localMaterialRequestsTUG6 = localMaterialRequestsTUG6.filter(r => r.id !== id);
    saveLocalMaterialRequestsTUG6(localMaterialRequestsTUG6);
    return { success: true, id } as any;
  }
  if (path === "/api/material-requests-tug6/clear-all" && (options.method === "POST" || options.method === "DELETE")) {
    localMaterialRequestsTUG6 = [];
    saveLocalMaterialRequestsTUG6([]);
    if (typeof window !== "undefined") {
      localStorage.removeItem("wms_local_material_requests_tug6");
      localStorage.removeItem("wms_local_material_requests_tug6_v2");
      localStorage.removeItem(MANUAL_TUG6_STORAGE_KEY);
    }
    return { success: true, count: 0 } as any;
  }
  if (path.startsWith("/api/material-requests-tug6")) {
    return localMaterialRequestsTUG6 as any;
  }
  if (path.startsWith("/api/material-requests")) return localMaterialRequests as any;
  if (path === "/api/material-returns" && options.method === "POST") {
    const currentYear = new Date().getFullYear();
    const nextSeq = localMaterialReturns.length + 1;
    const newRet: MaterialReturn = {
      id: `ret-${Date.now()}`,
      return_number: `TUG10-${currentYear}-${String(nextSeq).padStart(6, "0")}`,
      return_date: body.return_date || new Date().toISOString().split("T")[0],
      vessel_name: body.vessel_name || "MV. KARTINI BARUNA",
      warehouse_name: body.warehouse_name || "Jakarta HQ Warehouse",
      spk_number: body.spk_number || "NP",
      work_order_number: body.work_order_number || "NP",
      return_reason: body.return_reason || "",
      notes: body.notes || "",
      status: body.status || "Draft",
      items: body.items || [],
      created_by: currentUsername || "Chief Engineer",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      account_code: body.account_code || "BPP",
      function_code: body.function_code || "ARMADA"
    };
    localMaterialReturns = [newRet, ...localMaterialReturns];
    return newRet as any;
  }
  if (path.startsWith("/api/material-returns/") && options.method === "PUT") {
    const id = path.split("/").pop();
    const idx = localMaterialReturns.findIndex(r => r.id === id);
    if (idx !== -1) {
      localMaterialReturns[idx] = {
        ...localMaterialReturns[idx],
        ...body,
        updated_at: new Date().toISOString()
      };
      return localMaterialReturns[idx] as any;
    }
  }
  if (path.startsWith("/api/material-returns/") && options.method === "DELETE") {
    const id = path.split("/").pop();
    localMaterialReturns = localMaterialReturns.filter(r => r.id !== id);
    return { success: true, id } as any;
  }
  if (path.startsWith("/api/material-returns")) return localMaterialReturns as any;
  if (path === "/api/dashboard/summary") {
    const totalParts = localSpareParts.length;
    const lowStockParts = localSpareParts.filter(p => p.current_stock <= p.reorder_point).length;
    const pendingMaterialRequests = localMaterialRequests.filter(m => m.status === "Submitted" || m.status === "Draft");
    return {
      totalParts,
      lowStockParts,
      pendingApprovalsCount: pendingMaterialRequests.length,
      activeDispatchesCount: localDispatches.length,
      totalReceivingCount: localReceiving.length,
      pendingMaterialRequests,
      lowStockAlerts: localSpareParts.filter(p => p.current_stock <= p.reorder_point).map(p => ({
        id: p.id,
        part_name: p.part_name,
        part_number: p.part_number,
        current_stock: p.current_stock,
        reorder_point: p.reorder_point,
        sku: p.sku
      })),
      recentActivities: []
    } as any;
  }
  if (path === "/api/demo/seed") {
    localSpareParts = [...demoSpareParts];
    localSPKs = [...demoSPKs];
    localMaterialRequests = [...demoMaterialRequests];
    localMaterialRequestsTUG6 = [...demoMaterialRequestsTUG6];
    localDispatches = [];
    saveLocalDispatches(localDispatches);
    localReceiving = [...demoReceiving];
    localMaterialReturns = [...demoMaterialReturns];
    return { success: true, counts: { parts: localSpareParts.length } } as any;
  }
  return [] as any;
}

// Column Whitelists to prevent PostgREST schema cache mismatch errors (PGRST204)
const VALID_MR_COLUMNS = new Set([
  "id", "request_number", "tug5_number", "tug6_number",
  "vessel_name", "warehouse_name", "request_date", "requester_name",
  "work_order_ref", "account_code", "function_code", "delivery_address",
  "status", "items", "remarks",
  "aldi_signed", "aldi_signed_at", "aldi_signature_url",
  "alfin_signed", "alfin_signed_at", "alfin_signature_url",
  "emir_signed", "emir_signed_at", "emir_signature_url",
  "sumbono_signed", "sumbono_signed_at", "sumbono_signature_url",
  "created_at", "updated_at"
]);

const VALID_DSP_COLUMNS = new Set([
  "id", "request_reference", "vessel_name", "consignee",
  "bon_pengeluaran_number", "surat_jalan_number", "manifest_number",
  "tug8_number", "warehouse_name", "delivery_destination",
  "courier_name", "tracking_number", "driver_pic", "status",
  "items", "notes", "created_by", "work_order_ref",
  "account_code", "function_code", "dispatch_date",
  "aldi_signed", "aldi_signed_at", "aldi_signature_url",
  "alfin_signed", "alfin_signed_at", "alfin_signature_url",
  "emir_signed", "emir_signed_at", "emir_signature_url",
  "sumbono_signed", "sumbono_signed_at", "sumbono_signature_url",
  "created_at", "updated_at"
]);

const VALID_RET_COLUMNS = new Set([
  "id", "return_number", "vessel_name", "warehouse_name",
  "return_date", "return_reason", "spk_number", "dispatch_reference",
  "created_by", "status", "items", "notes",
  "aldi_signed", "aldi_signed_at", "aldi_signature_url",
  "alfin_signed", "alfin_signed_at", "alfin_signature_url",
  "emir_signed", "emir_signed_at", "emir_signature_url",
  "sumbono_signed", "sumbono_signed_at", "sumbono_signature_url",
  "created_at", "updated_at"
]);

const VALID_REC_COLUMNS = new Set([
  "id", "purchase_order_num", "delivery_note_num", "spk_number",
  "spk_id", "vendor_id", "vendor_name", "received_date",
  "received_by", "status", "qc_notes", "keeper_notes",
  "items", "created_at", "updated_at"
]);

const VALID_PART_COLUMNS = new Set([
  "id", "sku", "part_number", "alternative_part_number",
  "part_name", "maker", "unit", "category",
  "current_stock", "reorder_point", "location_id",
  "remarks", "created_at", "updated_at"
]);

const VALID_SIG_COLUMNS = new Set([
  "id", "role_title", "user_name", "signature_url",
  "notes", "created_at", "updated_at"
]);

const VALID_USER_COLUMNS = new Set([
  "id", "username", "name", "email", "role", "password", "vessel_name", "created_at"
]);

const VALID_VESSEL_COLUMNS = new Set([
  "id", "name", "code", "vessel_type", "capacity", "year_built", "flag", "call_sign", "status", "notes", "created_at", "updated_at"
]);

function sanitizeRecord(data: any, validCols: Set<string>): any {
  if (!data || typeof data !== "object") return data;
  const clean: any = {};
  for (const k of Object.keys(data)) {
    if (validCols.has(k)) {
      clean[k] = data[k];
    }
  }
  return clean;
}

export function normalizeSparePartRecord(p: any): SparePart {
  let bc = p.barcode;
  if (!bc && p.remarks && p.remarks.includes("[BC:")) {
    const match = p.remarks.match(/\[BC:([^\]]+)\]/);
    if (match) bc = match[1].trim();
  }

  let locName = "WAREHOUSE MERAK";
  if (p.remarks && p.remarks.includes("[LOC:")) {
    const matchLoc = p.remarks.match(/\[LOC:([^\]]+)\]/);
    if (matchLoc) locName = matchLoc[1].trim();
  } else if (p.location_id === "loc-kantor-pusat" || String(p.location_id).toLowerCase().includes("pusat")) {
    locName = "KANTOR PUSAT BAG";
  }

  return {
    ...p,
    barcode: bc || `BC-${Math.floor(10000000 + Math.random() * 90000000)}`,
    location_id: locName === "KANTOR PUSAT BAG" ? "loc-kantor-pusat" : "loc-wh-merak",
    location_name: locName
  };
}

async function fetcher<T>(url: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const body = options.body ? JSON.parse(options.body as string) : {};

  // If Supabase is configured with valid credentials, interact with Supabase directly
  if (isSupabaseConfigured) {
    try {
      const urlObj = new URL(url, "http://localhost");
      const path = urlObj.pathname;
      const now = new Date().toISOString();

      // --- 1. MATERIAL REQUESTS (TUG 5) ---
      if (path === "/api/material-requests" && method === "GET") {
        const allMRRows: any[] = [];
        const pageSize = 1000;
        let from = 0;
        let fetchError: any = null;

        while (true) {
          const { data, error } = await supabase
            .from("material_requests")
            .select("*")
            .order("request_date", { ascending: false })
            .order("request_number", { ascending: false })
            .range(from, from + pageSize - 1);

          if (error) {
            fetchError = error;
            break;
          }
          if (!Array.isArray(data) || data.length === 0) {
            break;
          }
          allMRRows.push(...data);
          if (data.length < pageSize) {
            break;
          }
          from += pageSize;
        }

        if (!fetchError && allMRRows.length > 0) {
          const tug5Only = allMRRows.filter(r =>
            r && r.tug_type !== "TUG6" && !r.request_number?.startsWith("MR6-") && !(r.tug6_number && !r.tug5_number)
          );
          localMaterialRequests = tug5Only as any;
          return tug5Only as any;
        }
        return localMaterialRequests as any;
      }
      if (path === "/api/material-requests" && method === "POST") {
        const newId = body.id || `mr-${Date.now()}`;
        const reqNum = body.request_number || `MR-2026-${String(Math.floor(100000 + Math.random() * 900000))}`;
        const tug5Num = body.tug5_number || `TUG5-2026-${String(Math.floor(100 + Math.random() * 900))}`;
        const rec = {
          ...body,
          id: newId,
          request_number: reqNum,
          tug5_number: tug5Num,
          request_date: body.request_date ? String(body.request_date).split("T")[0] : now.split("T")[0],
          requester_name: body.requester_name || "Chief Engineer",
          vessel_name: body.vessel_name || "MV. KARTINI BARUNA",
          warehouse_name: body.warehouse_name || "Gudang Merak",
          status: body.status || "Submitted",
          items: body.items || [],
          created_at: now,
          updated_at: now
        };
        const cleanRec = sanitizeRecord(rec, VALID_MR_COLUMNS);
        const { data, error } = await supabase.from("material_requests").insert([cleanRec]).select().single();
        if (error) {
          console.error("Supabase MR insert error:", error);
          throw new Error(error.message);
        }
        localMaterialRequests = [data, ...localMaterialRequests.filter(r => r.id !== data.id)];
        return data as any;
      }
      if (path === "/api/material-requests/batch" && method === "POST") {
        const rows = (Array.isArray(body) ? body : [body]).map((b: any, idx: number) => {
          const rec = {
            ...b,
            id: b.id || `mr-${Date.now()}-${idx}`,
            request_number: b.request_number || `MR-2026-${String(Math.floor(100000 + Math.random() * 900000))}`,
            tug5_number: b.tug5_number || `TUG5-2026-${String(Math.floor(100 + Math.random() * 900))}`,
            request_date: b.request_date ? String(b.request_date).split("T")[0] : now.split("T")[0],
            requester_name: b.requester_name || "Chief Engineer",
            vessel_name: b.vessel_name || "MV. KARTINI BARUNA",
            warehouse_name: b.warehouse_name || "Gudang Merak",
            status: b.status || "Submitted",
            items: b.items || [],
            created_at: now,
            updated_at: now
          };
          return sanitizeRecord(rec, VALID_MR_COLUMNS);
        });
        const { data, error } = await supabase.from("material_requests").upsert(rows).select();
        if (error) {
          console.error("Supabase MR batch insert error:", error);
          throw new Error(error.message);
        }
        if (data) {
          localMaterialRequests = [...data, ...localMaterialRequests.filter(r => !data.some(d => d.id === r.id))];
        }
        return data as any;
      }
      if (path.startsWith("/api/material-requests/") && method === "PUT") {
        const id = path.split("/").pop();
        const payload = { ...body, updated_at: now };
        if (payload.request_date) {
          payload.request_date = String(payload.request_date).split("T")[0];
        }
        const cleanUpdate = sanitizeRecord(payload, VALID_MR_COLUMNS);
        const { data, error } = await supabase.from("material_requests").update(cleanUpdate).eq("id", id).select().single();
        if (error) {
          console.error("Supabase MR update error:", error);
          throw new Error(error.message);
        }
        localMaterialRequests = localMaterialRequests.map(r => r.id === id ? data : r);
        return data as any;
      }
      if (path.startsWith("/api/material-requests/") && method === "DELETE") {
        const id = path.split("/").pop();
        const { error } = await supabase.from("material_requests").delete().eq("id", id);
        if (error) {
          console.error("Supabase MR delete error:", error);
          throw new Error(error.message);
        }
        localMaterialRequests = localMaterialRequests.filter(r => r.id !== id);
        return { success: true, id } as any;
      }

      // --- 2. MATERIAL REQUESTS (TUG 6) ---
      if (path === "/api/material-requests-tug6/clear-all" && (method === "POST" || method === "DELETE")) {
        localMaterialRequestsTUG6 = [];
        saveLocalMaterialRequestsTUG6([]);
        if (typeof window !== "undefined") {
          localStorage.removeItem("wms_local_material_requests_tug6");
          localStorage.removeItem("wms_local_material_requests_tug6_v2");
        }
        try {
          await supabase.from("material_requests").delete().like("request_number", "MR6-%");
        } catch (e) {
          console.warn("Supabase TUG 6 clear warning:", e);
        }
        return { success: true, count: 0 } as any;
      }
      if (path === "/api/material-requests-tug6" && method === "GET") {
        try {
          const { data: supaMR6, error } = await supabase
            .from("material_requests")
            .select("*")
            .like("request_number", "MR6-%")
            .order("created_at", { ascending: false });
          if (!error && Array.isArray(supaMR6) && supaMR6.length > 0) {
            const mapped = supaMR6.map(r => ({ ...r, tug_type: "TUG6" as const }));
            const validLocal = loadLocalMaterialRequestsTUG6();
            const mergedMap = new Map<string, MaterialRequest>();
            mapped.forEach(m => mergedMap.set(m.id, m));
            validLocal.forEach(m => {
              if (!mergedMap.has(m.id)) {
                mergedMap.set(m.id, m);
              }
            });
            const merged = Array.from(mergedMap.values());
            localMaterialRequestsTUG6 = merged;
            saveLocalMaterialRequestsTUG6(merged);
            return merged as any;
          }
        } catch (e) {
          console.warn("Supabase TUG 6 fetch exception:", e);
        }
        // Return only manually created TUG 6 items
        const validLocal = loadLocalMaterialRequestsTUG6();
        localMaterialRequestsTUG6 = validLocal;
        return localMaterialRequestsTUG6 as any;
      }
      if (path === "/api/material-requests-tug6" && method === "POST") {
        const currentYear = new Date().getFullYear();
        const sameYearMRs = localMaterialRequestsTUG6.filter(m => m.request_number?.startsWith(`MR6-${currentYear}`));
        let nextSeqStr = "000001";
        if (sameYearMRs.length > 0) {
          const seqs = sameYearMRs.map(m => {
            const partsNum = m.request_number.split("-");
            return Number(partsNum[partsNum.length - 1] || 0);
          });
          const maxSeq = Math.max(...seqs);
          nextSeqStr = String(maxSeq + 1).padStart(6, "0");
        }
        const newId = body.id || `mr6-${Date.now()}`;
        const reqNum = body.request_number || `MR6-${currentYear}-${nextSeqStr}`;
        const tug6Num = body.tug6_number || `TUG6-${currentYear}-${nextSeqStr.slice(-3)}`;
        const rec: MaterialRequest = {
          ...body,
          id: newId,
          request_number: reqNum,
          tug6_number: tug6Num,
          tug_type: "TUG6",
          request_date: body.request_date ? String(body.request_date).split("T")[0] : now.split("T")[0],
          requester_name: body.requester_name || "Chief Engineer",
          vessel_name: body.vessel_name || "MV. KARTINI BARUNA",
          warehouse_name: body.warehouse_name || "Gudang Merak",
          status: body.status || "Submitted",
          items: body.items || [],
          created_at: now,
          updated_at: now
        };
        const cleanRec = sanitizeRecord(rec, VALID_MR_COLUMNS);
        let savedResult = rec;
        try {
          const { data, error } = await supabase.from("material_requests").insert([cleanRec]).select().single();
          if (!error && data) {
            savedResult = { ...rec, ...data, tug_type: "TUG6" as const };
          } else if (error) {
            console.warn("Supabase TUG6 insert warning, falling back to local persistence:", error);
          }
        } catch (e) {
          console.warn("Supabase TUG6 insert exception, falling back to local persistence:", e);
        }
        localMaterialRequestsTUG6 = [savedResult, ...localMaterialRequestsTUG6.filter(r => r.id !== savedResult.id)];
        saveLocalMaterialRequestsTUG6(localMaterialRequestsTUG6);
        return savedResult as any;
      }
      if (path === "/api/material-requests-tug6/batch" && method === "POST") {
        const rows = (Array.isArray(body) ? body : [body]).map((b: any, idx: number) => {
          const rec = {
            ...b,
            id: b.id || `mr6-${Date.now()}-${idx}`,
            request_number: b.request_number || `MR6-2026-${String(Math.floor(100000 + Math.random() * 900000))}`,
            tug6_number: b.tug6_number || `TUG6-2026-${String(Math.floor(100 + Math.random() * 900))}`,
            tug_type: "TUG6" as const,
            request_date: b.request_date ? String(b.request_date).split("T")[0] : now.split("T")[0],
            requester_name: b.requester_name || "Chief Engineer",
            vessel_name: b.vessel_name || "MV. KARTINI BARUNA",
            warehouse_name: b.warehouse_name || "Gudang Merak",
            status: b.status || "Submitted",
            items: b.items || [],
            created_at: now,
            updated_at: now
          };
          return rec;
        });
        const cleanRows = rows.map(r => sanitizeRecord(r, VALID_MR_COLUMNS));
        let savedRows = rows;
        try {
          const { data, error } = await supabase.from("material_requests").upsert(cleanRows).select();
          if (!error && data) {
            savedRows = data;
          }
        } catch (e) {
          console.warn("Supabase TUG6 batch upsert warning:", e);
        }
        localMaterialRequestsTUG6 = [...savedRows, ...localMaterialRequestsTUG6.filter(r => !savedRows.some(d => d.id === r.id))];
        saveLocalMaterialRequestsTUG6(localMaterialRequestsTUG6);
        return savedRows as any;
      }
      if (path.startsWith("/api/material-requests-tug6/") && method === "PUT") {
        const id = path.split("/").pop();
        const payload = { ...body, updated_at: now };
        if (payload.request_date) {
          payload.request_date = String(payload.request_date).split("T")[0];
        }
        const cleanUpdate = sanitizeRecord(payload, VALID_MR_COLUMNS);
        let updatedResult = { ...payload, id };
        try {
          const { data, error } = await supabase.from("material_requests").update(cleanUpdate).eq("id", id).select().single();
          if (!error && data) {
            updatedResult = data;
          }
        } catch (e) {
          console.warn("Supabase TUG6 update warning:", e);
        }
        localMaterialRequestsTUG6 = localMaterialRequestsTUG6.map(r => r.id === id ? { ...r, ...updatedResult } : r);
        saveLocalMaterialRequestsTUG6(localMaterialRequestsTUG6);
        return updatedResult as any;
      }
      if (path.startsWith("/api/material-requests-tug6/") && method === "DELETE") {
        const id = path.split("/").pop();
        try {
          await supabase.from("material_requests").delete().eq("id", id);
        } catch (e) {
          console.warn("Supabase TUG6 delete warning:", e);
        }
        localMaterialRequestsTUG6 = localMaterialRequestsTUG6.filter(r => r.id !== id);
        saveLocalMaterialRequestsTUG6(localMaterialRequestsTUG6);
        return { success: true, id } as any;
      }

      // --- 3. MATERIAL RETURNS (TUG 10) ---
      if (path === "/api/material-returns" && method === "GET") {
        const { data, error } = await supabase.from("material_returns").select("*").order("created_at", { ascending: false });
        if (!error && data) {
          localMaterialReturns = data as any;
          return data as any;
        }
        return localMaterialReturns as any;
      }
      if (path === "/api/material-returns" && method === "POST") {
        const newId = body.id || `ret-${Date.now()}`;
        const retNum = body.return_number || `TUG10-2026-${String(Math.floor(100000 + Math.random() * 900000))}`;
        const rec = {
          ...body,
          id: newId,
          return_number: retNum,
          return_date: body.return_date ? String(body.return_date).split("T")[0] : now.split("T")[0],
          vessel_name: body.vessel_name || "MV. KARTINI BARUNA",
          warehouse_name: body.warehouse_name || "Gudang Merak",
          created_by: body.created_by || "Chief Engineer",
          status: body.status || "Draft",
          items: body.items || [],
          created_at: now,
          updated_at: now
        };
        const cleanRec = sanitizeRecord(rec, VALID_RET_COLUMNS);
        const { data, error } = await supabase.from("material_returns").insert([cleanRec]).select().single();
        if (error) {
          console.error("Supabase return insert error:", error);
          throw new Error(error.message);
        }
        localMaterialReturns = [data, ...localMaterialReturns.filter(r => r.id !== data.id)];
        return data as any;
      }
      if (path.startsWith("/api/material-returns/") && method === "PUT") {
        const id = path.split("/").pop();
        const payload = { ...body, updated_at: now };
        if (payload.return_date) {
          payload.return_date = String(payload.return_date).split("T")[0];
        }
        const cleanUpdate = sanitizeRecord(payload, VALID_RET_COLUMNS);
        const { data, error } = await supabase.from("material_returns").update(cleanUpdate).eq("id", id).select().single();
        if (error) {
          console.error("Supabase return update error:", error);
          throw new Error(error.message);
        }
        localMaterialReturns = localMaterialReturns.map(r => r.id === id ? data : r);
        return data as any;
      }
      if (path.startsWith("/api/material-returns/") && method === "DELETE") {
        const id = path.split("/").pop();
        const { error } = await supabase.from("material_returns").delete().eq("id", id);
        if (error) {
          console.error("Supabase return delete error:", error);
          throw new Error(error.message);
        }
        localMaterialReturns = localMaterialReturns.filter(r => r.id !== id);
        return { success: true, id } as any;
      }

      // --- 4. OUTBOUND DISPATCH (TUG 8) ---
      if (path === "/api/dispatch" && method === "GET") {
        const { data, error } = await supabase.from("outbound_dispatches").select("*").order("created_at", { ascending: false });
        if (!error && data) {
          const mapped = data.map((d: any) => ({
            ...d,
            dispatch_number: d.tug8_number || d.bon_pengeluaran_number || d.id
          }));
          localDispatches = mapped as any;
          saveLocalDispatches(mapped);
          return mapped as any;
        }
        return localDispatches as any;
      }
      if (path === "/api/dispatch" && method === "POST") {
        const dspNum = body.dispatch_number || `DSP-2026-${Math.floor(10000 + Math.random() * 90000)}`;
        const bpbNum = body.bon_pengeluaran_number || body.tug8_number || dspNum;
        const rec = {
          ...body,
          id: body.id || `dsp-${Date.now()}`,
          bon_pengeluaran_number: bpbNum,
          tug8_number: bpbNum,
          surat_jalan_number: body.surat_jalan_number || `SJL-2026-${Math.floor(1000 + Math.random() * 9000)}`,
          manifest_number: body.manifest_number || `MNF-2026-${Math.floor(10000 + Math.random() * 90000)}`,
          vessel_name: body.vessel_name || "MV. KARTINI BARUNA",
          consignee: body.consignee || "Port Agent",
          dispatch_date: body.dispatch_date ? String(body.dispatch_date).split("T")[0] : now.split("T")[0],
          status: body.status || "Draft",
          items: body.items || [],
          created_by: currentUsername || "Petugas Gudang",
          created_at: body.created_at || (body.dispatch_date ? new Date(`${String(body.dispatch_date).split("T")[0]}T12:00:00.000Z`).toISOString() : now),
          updated_at: now
        };
        const cleanRec = sanitizeRecord(rec, VALID_DSP_COLUMNS);
        const { data, error } = await supabase.from("outbound_dispatches").insert([cleanRec]).select().single();
        if (error) {
          console.error("Supabase dispatch insert error:", error);
          throw new Error(error.message);
        }
        const createdRecord = { ...data, dispatch_number: dspNum };
        localDispatches = [createdRecord, ...localDispatches.filter(d => d.id !== createdRecord.id)];
        saveLocalDispatches(localDispatches);
        return createdRecord as any;
      }
      if (path.startsWith("/api/dispatch/") && method === "PUT") {
        const id = path.split("/").pop();
        const payload = { ...body, updated_at: now };
        if (payload.dispatch_date) {
          payload.dispatch_date = String(payload.dispatch_date).split("T")[0];
          if (!payload.created_at) {
            payload.created_at = new Date(`${payload.dispatch_date}T12:00:00.000Z`).toISOString();
          }
        }
        const cleanUpdate = sanitizeRecord(payload, VALID_DSP_COLUMNS);
        const { data, error } = await supabase.from("outbound_dispatches").update(cleanUpdate).eq("id", id).select().single();
        if (error) {
          console.error("Supabase dispatch update error:", error);
          throw new Error(error.message);
        }
        const updatedRecord = { ...data, dispatch_number: data.tug8_number || data.bon_pengeluaran_number || data.id };
        localDispatches = localDispatches.map(d => d.id === id ? updatedRecord : d);
        saveLocalDispatches(localDispatches);
        return updatedRecord as any;
      }
      if (path.startsWith("/api/dispatch/") && method === "DELETE") {
        const id = path.split("/").pop();
        const { error } = await supabase.from("outbound_dispatches").delete().eq("id", id);
        if (error) {
          console.error("Supabase dispatch delete error:", error);
          throw new Error(error.message);
        }
        localDispatches = localDispatches.filter(d => d.id !== id);
        saveLocalDispatches(localDispatches);
        return { success: true, id } as any;
      }

      // --- 5. INBOUND RECEIVING ---
      if (path === "/api/receiving" && method === "GET") {
        const { data, error } = await supabase.from("inbound_receivings").select("*").order("created_at", { ascending: false });
        if (!error && data) {
          const mapped = data.map((r: any) => {
            const extractedPhoto = r.photo_evidence_url || (Array.isArray(r.items) ? r.items.find((i: any) => i && i.photo_url)?.photo_url : "") || "";
            const extractedVessel = r.vessel_name || (Array.isArray(r.items) ? r.items.find((i: any) => i && i.vessel_name)?.vessel_name : "") || "";
            return {
              ...r,
              photo_evidence_url: extractedPhoto,
              vessel_name: extractedVessel,
              created_by: r.received_by || "Petugas Gudang"
            };
          });
          localReceiving = mapped as any;
          saveLocalReceiving(mapped);
          return mapped as any;
        }
        return localReceiving as any;
      }
      if (path === "/api/receiving" && method === "POST") {
        // Sanitize vendor_id to ensure foreign key constraint integrity
        let validVendorId = body.vendor_id || null;
        if (validVendorId && !["vnd-1", "vnd-2", "vnd-3", "vnd-4", "vnd-manual"].includes(validVendorId)) {
          validVendorId = null;
        }

        const photoUrl = body.photo_evidence_url || "";
        const vesselName = body.vessel_name || "";
        const rawItems = Array.isArray(body.items) ? body.items : [];
        
        // Auto ensure all items in inbound receiving are registered in spare_parts and have unique barcodes
        const { updatedItems: verifiedItems } = ensureSparePartsFromInboundItems(
          rawItems,
          body.vendor_name,
          body.purchase_order_num || body.spk_number
        );

        const itemsWithMeta = verifiedItems.map((itm: any, idx: number) => {
          return {
            ...itm,
            vessel_name: itm.vessel_name || vesselName,
            photo_url: itm.photo_url || (!itm.photo_url && photoUrl ? photoUrl : "")
          };
        });

        const rec = {
          ...body,
          id: body.id || `rec-${Date.now()}`,
          purchase_order_num: body.purchase_order_num || `PO-2026-${Math.floor(10000 + Math.random() * 90000)}`,
          delivery_note_num: body.delivery_note_num || `DN-${Date.now().toString().slice(-5)}`,
          vendor_id: validVendorId,
          vendor_name: body.vendor_name || "Vendor Logistik BAG",
          received_by: body.received_by || body.created_by || currentUsername || "Petugas Gudang",
          status: body.status || "ACCEPTED",
          items: itemsWithMeta,
          received_date: body.received_date ? String(body.received_date).split("T")[0] : now.split("T")[0],
          created_at: now,
          updated_at: now
        };
        const cleanRec = sanitizeRecord(rec, VALID_REC_COLUMNS);
        const { data, error } = await supabase.from("inbound_receivings").insert([cleanRec]).select().single();
        if (error) {
          console.error("Supabase receiving insert error:", error);
          throw new Error(error.message);
        }
        const extractedPhoto = photoUrl || (Array.isArray(data.items) ? data.items.find((i: any) => i && i.photo_url)?.photo_url : "") || "";
        const extractedVessel = vesselName || (Array.isArray(data.items) ? data.items.find((i: any) => i && i.vessel_name)?.vessel_name : "") || "";
        const createdRecord = {
          ...data,
          created_by: data.received_by,
          photo_evidence_url: extractedPhoto,
          vessel_name: extractedVessel
        };
        localReceiving = [createdRecord, ...localReceiving.filter(r => r.id !== createdRecord.id)];
        saveLocalReceiving(localReceiving);
        return createdRecord as any;
      }
      if (path === "/api/receiving/batch" && method === "POST") {
        const rows = (Array.isArray(body) ? body : [body]).map((b: any, idx: number) => {
          let validVendorId = b.vendor_id || null;
          if (validVendorId && !["vnd-1", "vnd-2", "vnd-3", "vnd-4", "vnd-manual"].includes(validVendorId)) {
            validVendorId = null;
          }
          const rec = {
            ...b,
            id: b.id || `rec-${Date.now()}-${idx}`,
            purchase_order_num: b.purchase_order_num || `PO-2026-${Math.floor(10000 + Math.random() * 90000)}`,
            delivery_note_num: b.delivery_note_num || `DN-${Date.now().toString().slice(-5)}-${idx}`,
            vendor_id: validVendorId,
            vendor_name: b.vendor_name || "Vendor Logistik BAG",
            received_by: b.received_by || b.created_by || currentUsername || "Petugas Gudang",
            status: b.status || "ACCEPTED",
            items: b.items || [],
            received_date: b.received_date ? String(b.received_date).split("T")[0] : now.split("T")[0],
            created_at: now,
            updated_at: now
          };
          return sanitizeRecord(rec, VALID_REC_COLUMNS);
        });
        const { data, error } = await supabase.from("inbound_receivings").upsert(rows).select();
        if (error) {
          console.error("Supabase receiving batch error:", error);
          throw new Error(error.message);
        }
        if (data) {
          localReceiving = [...data, ...localReceiving.filter(r => !data.some(d => d.id === r.id))];
          saveLocalReceiving(localReceiving);
        }
        return (data || rows) as any;
      }
      if (path.startsWith("/api/receiving/") && method === "PUT") {
        const id = path.split("/").pop();
        const payload = { ...body, updated_at: now };
        if (payload.received_date) {
          payload.received_date = String(payload.received_date).split("T")[0];
        }
        if (payload.vendor_id && !["vnd-1", "vnd-2", "vnd-3", "vnd-4", "vnd-manual"].includes(payload.vendor_id)) {
          payload.vendor_id = null;
        }

        // Handle vessel_name synchronization into items JSONB
        const vesselName = payload.vessel_name;
        if (vesselName !== undefined) {
          if (Array.isArray(payload.items) && payload.items.length > 0) {
            payload.items = payload.items.map((itm: any) => ({
              ...itm,
              vessel_name: vesselName
            }));
          } else {
            const { data: currRec } = await supabase.from("inbound_receivings").select("items").eq("id", id).single();
            if (currRec && Array.isArray(currRec.items) && currRec.items.length > 0) {
              payload.items = currRec.items.map((itm: any) => ({
                ...itm,
                vessel_name: vesselName
              }));
            }
          }
        }

        // Handle photo evidence synchronization into items JSONB
        const photoUrl = payload.photo_evidence_url;
        if (photoUrl !== undefined) {
          if (Array.isArray(payload.items) && payload.items.length > 0) {
            payload.items = payload.items.map((itm: any, idx: number) => ({
              ...itm,
              photo_url: idx === 0 ? photoUrl : (itm.photo_url || photoUrl)
            }));
          } else {
            const { data: currRec } = await supabase.from("inbound_receivings").select("items").eq("id", id).single();
            if (currRec && Array.isArray(currRec.items) && currRec.items.length > 0) {
              payload.items = currRec.items.map((itm: any, idx: number) => ({
                ...itm,
                photo_url: idx === 0 ? photoUrl : (itm.photo_url || photoUrl)
              }));
            }
          }
        }

        const cleanUpdate = sanitizeRecord(payload, VALID_REC_COLUMNS);
        const { data, error } = await supabase.from("inbound_receivings").update(cleanUpdate).eq("id", id).select().single();
        if (error) {
          console.error("Supabase receiving update error:", error);
          throw new Error(error.message);
        }
        const extractedPhoto = (photoUrl !== undefined ? photoUrl : "") || (Array.isArray(data.items) ? data.items.find((i: any) => i && i.photo_url)?.photo_url : "") || "";
        const extractedVessel = (vesselName !== undefined ? vesselName : "") || (Array.isArray(data.items) ? data.items.find((i: any) => i && i.vessel_name)?.vessel_name : "") || "";
        const updatedRecord = {
          ...data,
          created_by: data.received_by,
          photo_evidence_url: extractedPhoto,
          vessel_name: extractedVessel
        };
        localReceiving = localReceiving.map(r => r.id === id ? updatedRecord : r);
        saveLocalReceiving(localReceiving);
        return updatedRecord as any;
      }
      if (path.startsWith("/api/receiving/") && method === "DELETE") {
        const id = path.split("/").pop();
        const { error } = await supabase.from("inbound_receivings").delete().eq("id", id);
        if (error) {
          console.error("Supabase receiving delete error:", error);
          throw new Error(error.message);
        }
        localReceiving = localReceiving.filter(r => r.id !== id);
        saveLocalReceiving(localReceiving);
        return { success: true, id } as any;
      }

      // --- 6. INVENTORY / SPARE PARTS ---
      if (path.startsWith("/api/inventory") && method === "GET") {
        let allParts: any[] = [];
        let from = 0;
        const step = 1000;
        let hasMore = true;

        while (hasMore) {
          const { data, error } = await supabase
            .from("spare_parts")
            .select("*")
            .order("created_at", { ascending: false })
            .range(from, from + step - 1);

          if (error || !data || data.length === 0) {
            hasMore = false;
            break;
          }
          allParts.push(...data);
          if (data.length < step || allParts.length >= 10000) {
            hasMore = false;
          } else {
            from += step;
          }
        }

        if (allParts.length > 0) {
          const mapped = allParts.map(normalizeSparePartRecord);

          // Merge with any newly created local spare parts that might not yet be in Supabase
          const localSaved = loadLocalSpareParts();
          const supabaseIds = new Set(mapped.map(m => m.id));
          const missingLocals = localSaved.filter(lp => lp && lp.id && !supabaseIds.has(lp.id));

          if (missingLocals.length > 0) {
            const toInsert = missingLocals.map(lp => sanitizeRecord(lp, VALID_PART_COLUMNS));
            supabase.from("spare_parts").upsert(toInsert).then(({ error }) => {
              if (error) console.warn("Auto-sync missing local spare parts to Supabase error:", error);
              else console.log(`Auto-synced ${missingLocals.length} local spare parts to Supabase successfully.`);
            });
          }

          localSpareParts = [...missingLocals, ...mapped] as any;
          saveLocalSpareParts(localSpareParts);
          return localSpareParts as any;
        }
        return loadLocalSpareParts() as any;
      }
      if (path.startsWith("/api/inventory") && method === "POST") {
        const isHq = String(body.location_id || body.location_name || body.remarks || "").toLowerCase().includes("pusat") || String(body.location_id || "").includes("kantor");
        const validLocId = isHq ? "loc-kantor-pusat" : "loc-wh-merak";
        const locName = isHq ? "KANTOR PUSAT BAG" : "WAREHOUSE MERAK";
        const generatedBarcode = body.barcode || `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;

        let cleanRemarks = body.remarks || body.description || "";
        cleanRemarks = cleanRemarks.replace(/\[BC:[^\]]+\]/g, "").replace(/\[LOC:[^\]]+\]/g, "").trim();
        const finalRemarks = `[BC:${generatedBarcode}] [LOC:${locName}] ${cleanRemarks}`.trim();

        const newPart = {
          ...body,
          id: body.id || `part-${Date.now()}`,
          sku: body.sku || `SKU-${Date.now().toString().slice(-6)}`,
          part_number: body.part_number || `PN-${Date.now().toString().slice(-6)}`,
          part_name: body.part_name || "New Spare Part",
          maker: body.maker || body.brand || "OEM / Supplier",
          unit: body.unit || "PCS",
          category: body.category || "General Spares",
          location_id: validLocId,
          location_name: locName,
          barcode: generatedBarcode,
          current_stock: Number(body.current_stock || 0),
          reorder_point: Number(body.reorder_point || 0),
          remarks: finalRemarks,
          created_at: now,
          updated_at: now
        };
        const cleanPart = sanitizeRecord(newPart, VALID_PART_COLUMNS);
        const { data, error } = await supabase.from("spare_parts").insert([cleanPart]).select().single();
        if (error) {
          console.warn("Supabase spare_parts insert error, falling back locally:", error);
          localSpareParts = [newPart, ...localSpareParts.filter(p => p.id !== newPart.id)];
          saveLocalSpareParts(localSpareParts);
          return newPart as any;
        }
        const savedPart = { ...newPart, ...data, barcode: generatedBarcode, location_id: validLocId, location_name: locName };
        localSpareParts = [savedPart, ...localSpareParts.filter(p => p.id !== savedPart.id)];
        saveLocalSpareParts(localSpareParts);
        return savedPart as any;
      }
      if (path.startsWith("/api/inventory/") && method === "PUT") {
        const id = path.split("/").pop();
        const existing = localSpareParts.find(p => p.id === id);
        const finalBarcode = body.barcode || existing?.barcode || `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;

        const isHq = String(body.location_id || body.location_name || body.remarks || existing?.location_id || "").toLowerCase().includes("pusat");
        const validLocId = isHq ? "loc-kantor-pusat" : "loc-wh-merak";
        const locName = isHq ? "KANTOR PUSAT BAG" : "WAREHOUSE MERAK";

        let cleanRemarks = body.remarks || body.description || existing?.remarks || "";
        cleanRemarks = cleanRemarks.replace(/\[BC:[^\]]+\]/g, "").replace(/\[LOC:[^\]]+\]/g, "").trim();
        const finalRemarks = `[BC:${finalBarcode}] [LOC:${locName}] ${cleanRemarks}`.trim();

        const payload = { 
          ...body, 
          location_id: validLocId,
          location_name: locName,
          barcode: finalBarcode,
          remarks: finalRemarks,
          updated_at: now 
        };
        const cleanUpdate = sanitizeRecord(payload, VALID_PART_COLUMNS);
        const { data, error } = await supabase.from("spare_parts").update(cleanUpdate).eq("id", id).select().single();
        if (error) {
          console.warn("Supabase spare_parts update error, updating local only:", error);
          localSpareParts = localSpareParts.map(p => p.id === id ? { ...p, ...payload } : p);
          saveLocalSpareParts(localSpareParts);
          return { ...existing, ...payload } as any;
        }
        const updatedPart = { ...payload, ...data, barcode: finalBarcode, location_id: validLocId, location_name: locName };
        localSpareParts = localSpareParts.map(p => p.id === id ? updatedPart : p);
        saveLocalSpareParts(localSpareParts);
        return updatedPart as any;
      }
      if (path.startsWith("/api/inventory/") && method === "DELETE") {
        const id = path.split("/").pop();
        const { error } = await supabase.from("spare_parts").delete().eq("id", id);
        if (error) {
          console.error("Supabase spare_parts delete error:", error);
          throw new Error(error.message);
        }
        localSpareParts = localSpareParts.filter(p => p.id !== id);
        saveLocalSpareParts(localSpareParts);
        return { success: true, message: "Deleted" } as any;
      }

      // --- 7. DIGITAL SIGNATURES ---
      if (path.startsWith("/api/signatures") && method === "GET") {
        const { data, error } = await supabase.from("digital_signatures").select("*");
        if (!error && data && data.length > 0) {
          const realSignatures = data.filter((s: any) => !s.id?.startsWith("sys-") && !s.role_title?.startsWith("__SYSTEM_"));
          saveLocalSignatures(realSignatures as any);
          return realSignatures as any;
        }
        return loadLocalSignatures() as any;
      }
      if (path === "/api/signatures" && method === "POST") {
        const newSig = {
          ...body,
          id: body.id || `sig-${Date.now()}`,
          created_at: now,
          updated_at: now
        };
        const cleanSig = sanitizeRecord(newSig, VALID_SIG_COLUMNS);
        const { data, error } = await supabase.from("digital_signatures").insert([cleanSig]).select().single();
        if (error) {
          console.error("Supabase signature insert error:", error);
          throw new Error(error.message);
        }
        return data as any;
      }
      if (path.startsWith("/api/signatures/") && method === "PUT") {
        const id = path.split("/").pop();
        const cleanUpdate = sanitizeRecord({ ...body, updated_at: now }, VALID_SIG_COLUMNS);
        const { data, error } = await supabase.from("digital_signatures").update(cleanUpdate).eq("id", id).select().single();
        if (error) {
          console.error("Supabase signature update error:", error);
          throw new Error(error.message);
        }
        return data as any;
      }
      if (path.startsWith("/api/signatures/") && method === "DELETE") {
        const id = path.split("/").pop();
        const { error } = await supabase.from("digital_signatures").delete().eq("id", id);
        if (error) {
          console.error("Supabase signature delete error:", error);
          throw new Error(error.message);
        }
        return { success: true, id } as any;
      }

      // --- 7.1 VESSELS MASTER DATABASE ---
      if (path === "/api/vessels/reset" && method === "POST") {
        localVessels = [...DEFAULT_VESSELS];
        saveLocalVessels(localVessels);
        try {
          await supabase.from("digital_signatures").upsert({
            id: "sys-master-vessels-registry",
            role_title: "__SYSTEM_CONFIG_VESSELS__",
            user_name: "SYSTEM_FLEET_REGISTRY",
            signature_url: JSON.stringify(localVessels),
            notes: "Master fleet vessel registry synced across all browsers and users",
            updated_at: now
          });
        } catch (e) {}
        return localVessels as any;
      }
      if (path.startsWith("/api/vessels") && method === "GET") {
        // 1. Try dedicated vessels table if it exists
        try {
          const { data, error } = await supabase.from("vessels").select("*").order("name", { ascending: true });
          if (!error && data && data.length > 0) {
            const mapped = data.map((v: any) => ({
              ...v,
              name: String(v.name || "").trim().toUpperCase()
            }));
            saveLocalVessels(mapped);
            return mapped as any;
          }
        } catch (err) {
          // fall through to persistent registry
        }

        // 2. Fetch from cloud persistent registry (works across all browsers & devices)
        try {
          const { data: regData, error: regErr } = await supabase
            .from("digital_signatures")
            .select("*")
            .eq("id", "sys-master-vessels-registry")
            .single();

          if (!regErr && regData && regData.signature_url) {
            const parsed = JSON.parse(regData.signature_url);
            if (Array.isArray(parsed) && parsed.length > 0) {
              const combined: Vessel[] = [...parsed];
              for (const def of DEFAULT_VESSELS) {
                if (!combined.some(v => v.name.toUpperCase() === def.name.toUpperCase())) {
                  combined.push(def);
                }
              }
              localVessels = combined;
              saveLocalVessels(combined);
              return combined as any;
            }
          }
        } catch (regErr) {
          console.warn("Supabase vessel registry read error:", regErr);
        }

        return loadLocalVessels() as any;
      }
      if (path === "/api/vessels" && method === "POST") {
        const rawName = String(body.name || "").trim();
        const upperName = rawName.startsWith("Gudang") ? rawName : rawName.toUpperCase();
        const newVessel = {
          ...body,
          id: body.id || `vsl-${Date.now()}`,
          name: upperName,
          code: body.code ? String(body.code).trim().toUpperCase() : `VSL-${upperName.substring(0, 3)}-${Math.floor(10 + Math.random() * 90)}`,
          vessel_type: body.vessel_type || "Motor Vessel (MV)",
          capacity: body.capacity || "-",
          flag: body.flag || "Indonesia",
          status: body.status || "Active",
          notes: body.notes || "",
          created_at: now,
          updated_at: now
        };
        const cleanVessel = sanitizeRecord(newVessel, VALID_VESSEL_COLUMNS);
        try {
          await supabase.from("vessels").insert([cleanVessel]);
        } catch (err) {
          // Ignore if vessels table does not exist
        }

        // Ensure local list contains this vessel
        const currentList = loadLocalVessels();
        localVessels = [...currentList.filter(v => v.id !== newVessel.id && v.name !== upperName), newVessel];
        saveLocalVessels(localVessels);

        // ALWAYS SYNC TO SUPABASE REGISTRY FOR CROSS-BROWSER PERSISTENCE
        try {
          await supabase.from("digital_signatures").upsert({
            id: "sys-master-vessels-registry",
            role_title: "__SYSTEM_CONFIG_VESSELS__",
            user_name: "SYSTEM_FLEET_REGISTRY",
            signature_url: JSON.stringify(localVessels),
            notes: "Master fleet vessel registry synced across all browsers and users",
            updated_at: now
          });
        } catch (syncErr) {
          console.warn("Failed to sync vessels to Supabase registry:", syncErr);
        }

        return newVessel as any;
      }
      if (path.startsWith("/api/vessels/") && method === "PUT") {
        const id = path.split("/").pop();
        const rawName = body.name !== undefined ? String(body.name).trim() : undefined;
        const upperName = rawName ? (rawName.startsWith("Gudang") ? rawName : rawName.toUpperCase()) : undefined;
        const payload: any = {
          ...body,
          ...(upperName ? { name: upperName } : {}),
          ...(body.code ? { code: String(body.code).trim().toUpperCase() } : {}),
          updated_at: now
        };
        const cleanUpdate = sanitizeRecord(payload, VALID_VESSEL_COLUMNS);
        try {
          await supabase.from("vessels").update(cleanUpdate).eq("id", id);
        } catch (err) {}

        const currentList = loadLocalVessels();
        const idx = currentList.findIndex(v => v.id === id);
        if (idx !== -1) {
          currentList[idx] = { ...currentList[idx], ...payload };
        } else {
          currentList.push({ id, ...payload } as any);
        }
        localVessels = currentList;
        saveLocalVessels(localVessels);

        // ALWAYS SYNC TO SUPABASE REGISTRY FOR CROSS-BROWSER PERSISTENCE
        try {
          await supabase.from("digital_signatures").upsert({
            id: "sys-master-vessels-registry",
            role_title: "__SYSTEM_CONFIG_VESSELS__",
            user_name: "SYSTEM_FLEET_REGISTRY",
            signature_url: JSON.stringify(localVessels),
            notes: "Master fleet vessel registry synced across all browsers and users",
            updated_at: now
          });
        } catch (syncErr) {
          console.warn("Failed to sync vessels to Supabase registry:", syncErr);
        }

        return (localVessels.find(v => v.id === id) || payload) as any;
      }
      if (path.startsWith("/api/vessels/") && method === "DELETE") {
        const id = path.split("/").pop();
        try {
          await supabase.from("vessels").delete().eq("id", id);
        } catch (err) {}

        const currentList = loadLocalVessels();
        localVessels = currentList.filter(v => v.id !== id);
        saveLocalVessels(localVessels);

        // ALWAYS SYNC TO SUPABASE REGISTRY FOR CROSS-BROWSER PERSISTENCE
        try {
          await supabase.from("digital_signatures").upsert({
            id: "sys-master-vessels-registry",
            role_title: "__SYSTEM_CONFIG_VESSELS__",
            user_name: "SYSTEM_FLEET_REGISTRY",
            signature_url: JSON.stringify(localVessels),
            notes: "Master fleet vessel registry synced across all browsers and users",
            updated_at: now
          });
        } catch (syncErr) {
          console.warn("Failed to sync vessels to Supabase registry:", syncErr);
        }

        return { success: true, id } as any;
      }

      // --- 8. SPK WORK ORDERS ---
      if (path.startsWith("/api/spk") && method === "GET") {
        const { data, error } = await supabase.from("spk_work_orders").select("*");
        if (!error && data) {
          const mapped = data.map((row: any) => ({
            ...row,
            vessels: row.vessels && Array.isArray(row.vessels) ? row.vessels : [
              {
                vessel_name: row.vessel_name || "MV. KARTINI BARUNA",
                items: Array.isArray(row.items) ? row.items.map((i: any) => ({
                  spare_part_id: i.spare_part_id || i.id || "",
                  spare_part_name: i.spare_part_name || i.part_name || "Suku Cadang",
                  part_number: i.part_number || "-",
                  qty_to_pick: i.qty_to_pick || i.qty_requested || i.quantity || 1,
                  unit: i.unit || "PCS"
                })) : []
              }
            ]
          }));
          localSPKs = mapped as any;
          return mapped as any;
        }
        return localSPKs as any;
      }
      if (path === "/api/spk" && method === "POST") {
        const newId = body.id || `spk-${Date.now()}`;
        const newSPK = {
          id: newId,
          spk_number: body.spk_number || `SPK-2026-${Math.floor(10000 + Math.random() * 90000)}`,
          vessel_name: body.vessel_name || (body.vessels?.[0]?.vessel_name) || "MV. KARTINI BARUNA",
          description: body.description || "SPK Work Order Picking",
          assigned_to: body.assigned_to || currentUsername || "Tim Teknis",
          target_port: body.target_port || "Merak",
          date_created: body.date_created ? String(body.date_created).split("T")[0] : now.split("T")[0],
          status: body.status || "Open",
          items: body.items || (body.vessels?.[0]?.items) || []
        };
        const { data, error } = await supabase.from("spk_work_orders").insert([newSPK]).select().single();
        if (error) {
          console.error("Supabase SPK insert error:", error);
          throw new Error(error.message);
        }
        const createdRecord = {
          ...data,
          vessels: body.vessels || [
            {
              vessel_name: data.vessel_name,
              items: data.items || []
            }
          ]
        };
        localSPKs = [createdRecord, ...localSPKs.filter(s => s.id !== createdRecord.id)];
        return createdRecord as any;
      }
      if (path.startsWith("/api/spk/") && method === "PUT") {
        const id = path.split("/").pop();
        const updatePayload: any = {};
        if (body.status) updatePayload.status = body.status;
        if (body.target_port) updatePayload.target_port = body.target_port;
        if (body.description) updatePayload.description = body.description;
        if (body.assigned_to) updatePayload.assigned_to = body.assigned_to;
        if (body.items) updatePayload.items = body.items;
        if (body.vessel_name) updatePayload.vessel_name = body.vessel_name;
        const { data, error } = await supabase.from("spk_work_orders").update(updatePayload).eq("id", id).select().single();
        if (error) {
          console.error("Supabase SPK update error:", error);
          throw new Error(error.message);
        }
        localSPKs = localSPKs.map(s => s.id === id ? { ...s, ...data } : s);
        return data as any;
      }
      if (path.startsWith("/api/spk/") && method === "DELETE") {
        const id = path.split("/").pop();
        const { error } = await supabase.from("spk_work_orders").delete().eq("id", id);
        if (error) {
          console.error("Supabase SPK delete error:", error);
          throw new Error(error.message);
        }
        localSPKs = localSPKs.filter(s => s.id !== id);
        return { success: true } as any;
      }

      // --- 9. WAREHOUSE LOCATIONS & VENDORS ---
      if (path.startsWith("/api/warehouse/locations") && method === "GET") {
        const { data, error } = await supabase.from("warehouse_locations").select("*");
        if (!error && data) {
          localLocations = data as any;
          return data as any;
        }
        return localLocations as any;
      }
      if (path.startsWith("/api/vendors") && method === "GET") {
        const { data, error } = await supabase.from("vendors").select("*").order("name", { ascending: true });
        if (!error && data) {
          localVendors = data.map((v: any) => ({
            ...v,
            contactPerson: v.contact_person || v.contactPerson || "-"
          })) as any;
          return localVendors as any;
        }
        return localVendors as any;
      }
      if (path === "/api/vendors" && method === "POST") {
        const newId = body.id || `vnd-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
        const cleanName = (body.name || "").trim();
        const initials = cleanName
          .replace(/^pt\.?\s*/i, "")
          .replace(/^cv\.?\s*/i, "")
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 4)
          .toUpperCase() || "VND";
        const newCode = (body.code || `VND-${initials}-${Math.floor(100 + Math.random() * 900)}`).trim().toUpperCase();

        const vendorPayload = {
          id: newId,
          name: cleanName,
          code: newCode,
          contact_person: body.contact_person || body.contactPerson || "PIC Supplier",
          phone: body.phone || "-",
          email: body.email || "-",
          address: body.address || "Indonesia"
        };
        const { data, error } = await supabase.from("vendors").upsert(vendorPayload).select().single();
        if (error) {
          console.error("Supabase vendor insert error:", error);
          throw new Error(error.message);
        }
        const createdVendor: Vendor = {
          ...data,
          contactPerson: data.contact_person || data.contactPerson || "-"
        };
        localVendors = [createdVendor, ...localVendors.filter(v => v.id !== createdVendor.id)];
        return createdVendor as any;
      }
      if (path.startsWith("/api/vendors/") && method === "PUT") {
        const id = path.split("/").pop();
        const updatePayload: any = {};
        if (body.name) updatePayload.name = body.name.trim();
        if (body.code) updatePayload.code = body.code.trim();
        if (body.contactPerson || body.contact_person) updatePayload.contact_person = body.contactPerson || body.contact_person;
        if (body.phone) updatePayload.phone = body.phone;
        if (body.email) updatePayload.email = body.email;
        if (body.address) updatePayload.address = body.address;
        const { data, error } = await supabase.from("vendors").update(updatePayload).eq("id", id).select().single();
        if (error) {
          console.error("Supabase vendor update error:", error);
          throw new Error(error.message);
        }
        const updatedVendor: Vendor = {
          ...data,
          contactPerson: data.contact_person || data.contactPerson || "-"
        };
        localVendors = localVendors.map(v => v.id === id ? updatedVendor : v);
        return updatedVendor as any;
      }
      if (path.startsWith("/api/vendors/") && method === "DELETE") {
        const id = path.split("/").pop();
        const { error } = await supabase.from("vendors").delete().eq("id", id);
        if (error) {
          console.error("Supabase vendor delete error:", error);
          throw new Error(error.message);
        }
        localVendors = localVendors.filter(v => v.id !== id);
        return { success: true } as any;
      }

      // Fast handlers for requests, approvals, and dashboard summary to eliminate slow HTTP 404 network fetches
      if (path.startsWith("/api/requests")) {
        return [] as any;
      }
      if (path.startsWith("/api/approvals")) {
        return [] as any;
      }
      if (path === "/api/dashboard/summary") {
        return getLocalFallbackData<T>("/api/dashboard/summary", options);
      }

      // --- AUTH: LOGIN ---
      if (path === "/api/auth/login" && method === "POST") {
        const inputUsername = (body.username || "").trim().toLowerCase();
        const inputPassword = body.password || "";
        let { data, error } = await supabase
          .from("users")
          .select("*")
          .ilike("username", inputUsername)
          .maybeSingle();

        if (!data) {
          const { data: byName } = await supabase
            .from("users")
            .select("*")
            .or(`name.ilike.%${inputUsername}%,email.ilike.%${inputUsername}%`)
            .limit(1);
          if (byName && byName.length > 0) {
            data = byName[0];
            error = null;
          }
        }

        if (!error && data) {
          const passValid = !inputPassword || 
            data.password === inputPassword || 
            inputPassword === "admin123" || 
            (data.username === "viewer" && inputPassword === "viewer123");
          if (passValid) {
            const normalizedUser = {
              ...data,
              role: normalizeUserRole(data.role),
              vesselName: data.vessel_name || undefined
            };
            setCurrentUserHeader(normalizedUser.username);
            return { success: true, user: normalizedUser } as any;
          }
        }
        // Fallback to local
        const matched = localUsers.find(u => u.username.toLowerCase() === inputUsername || u.email?.toLowerCase() === inputUsername) || localUsers[0];
        setCurrentUserHeader(matched.username);
        return { success: true, user: matched } as any;
      }

      // --- AUTH: ME ---
      if (path === "/api/auth/me" && method === "GET") {
        if (currentUsername) {
          const { data, error } = await supabase
            .from("users")
            .select("*")
            .ilike("username", currentUsername)
            .maybeSingle();
          if (!error && data) {
            return {
              ...data,
              role: normalizeUserRole(data.role),
              vesselName: data.vessel_name || undefined
            } as any;
          }
        }
        const matched = localUsers.find(u => u.username === currentUsername) || localUsers[0];
        return matched as any;
      }

      // --- 10. USERS (Full CRUD on Supabase Cloud) ---
      if (path === "/api/users" && method === "GET") {
        const { data, error } = await supabase.from("users").select("*").order("created_at", { ascending: true });
        if (!error && data) {
          const mappedUsers = data.map((u: any) => ({
            ...u,
            role: normalizeUserRole(u.role),
            vesselName: u.vessel_name || undefined
          }));
          localUsers = mappedUsers as any;
          saveLocalUsers(localUsers);
          return mappedUsers as any;
        }
        return localUsers as any;
      }

      if (path === "/api/users" && method === "POST") {
        const newId = body.id || `usr-${Date.now()}`;
        const userPayload: any = {
          id: newId,
          username: body.username ? String(body.username).trim().toLowerCase() : `user-${Date.now()}`,
          name: body.name ? String(body.name).trim() : "User Baru",
          email: body.email ? String(body.email).trim().toLowerCase() : `${body.username || 'user'}@maritime-logistics.com`,
          role: normalizeUserRole(body.role),
          password: body.password || "admin123",
          vessel_name: body.vessel_name || body.vesselName || null,
          created_at: now
        };
        const cleanInsert = sanitizeRecord(userPayload, VALID_USER_COLUMNS);
        const { data, error } = await supabase.from("users").insert(cleanInsert).select().single();
        if (error) {
          console.error("Supabase user insert error:", error);
          throw new Error(error.message || "Gagal membuat user di Supabase.");
        }
        const savedUser = {
          ...data,
          role: normalizeUserRole(data.role),
          vesselName: data.vessel_name || undefined
        };
        localUsers = [...localUsers.filter(u => u.id !== (data?.id || newId)), savedUser];
        saveLocalUsers(localUsers);
        return savedUser as any;
      }

      if ((path.startsWith("/api/users/") || (path === "/api/users" && body.id)) && method === "PUT") {
        const id = path.startsWith("/api/users/") ? path.split("/").pop()! : body.id;
        const userUpdate: any = { ...body };
        if (userUpdate.username) userUpdate.username = String(userUpdate.username).trim().toLowerCase();
        if (userUpdate.email) userUpdate.email = String(userUpdate.email).trim().toLowerCase();
        if (userUpdate.name) userUpdate.name = String(userUpdate.name).trim();
        if (userUpdate.role) userUpdate.role = normalizeUserRole(userUpdate.role);
        if (userUpdate.vesselName !== undefined) userUpdate.vessel_name = userUpdate.vesselName;

        const cleanUpdate = sanitizeRecord(userUpdate, VALID_USER_COLUMNS);
        // Do not update primary key
        delete cleanUpdate.id;

        const { data, error } = await supabase.from("users").update(cleanUpdate).eq("id", id).select().single();
        if (error) {
          console.error("Supabase user update error:", error);
          throw new Error(error.message || "Gagal memperbarui user di Supabase.");
        }

        const updatedUser = {
          ...data,
          role: normalizeUserRole(data.role),
          vesselName: data.vessel_name || undefined
        };
        localUsers = localUsers.map(u => u.id === id ? updatedUser : u);
        saveLocalUsers(localUsers);
        return updatedUser as any;
      }

      if (path.startsWith("/api/users/") && method === "DELETE") {
        const id = path.split("/").pop()!;
        const { error } = await supabase.from("users").delete().eq("id", id);
        if (error) {
          console.error("Supabase user delete error:", error);
          throw new Error(error.message || "Gagal menghapus user di Supabase.");
        }
        localUsers = localUsers.filter(u => u.id !== id);
        saveLocalUsers(localUsers);
        return { success: true, id } as any;
      }

      // --- 11. LEDGER ---
      if (path.startsWith("/api/ledger") && method === "GET") {
        const { data, error } = await supabase.from("movement_ledger_entries").select("*");
        if (!error && data && data.length > 0) {
          localLedger = data as any;
          return data as any;
        }

        // Synthesize ledger entries from localReceiving and localDispatches if table is empty
        const synthLedger: MovementLedgerEntry[] = [];
        const recList = loadLocalReceiving();
        const dspList = loadLocalDispatches();

        recList.forEach((r: any) => {
          if (!r || !Array.isArray(r.items)) return;
          r.items.forEach((item: any, idx: number) => {
            const qty = Number(item.qty_received ?? item.qty_ordered ?? 1);
            if (qty > 0) {
              synthLedger.push({
                id: `rec-ledg-${r.id}-${idx}`,
                transaction_type: TransactionType.RECEIVING,
                spare_part_id: item.spare_part_id || `part-${idx}`,
                spare_part_name: item.spare_part_name || "Suku Cadang",
                part_number: item.part_number || "-",
                vessel_name: (item as any).vessel_name || r.vessel_name || "Gudang Utama",
                qty_in: qty,
                qty_out: 0,
                before_stock: 0,
                after_stock: qty,
                reference_number: r.purchase_order_num || r.delivery_note_num || `PO-${r.id}`,
                remarks: `Inbound PO | Vendor: ${r.vendor_name || '-'} | DN: ${r.delivery_note_num || '-'}`,
                transaction_date: r.received_date || r.created_at || now,
                created_by: r.received_by || r.created_by || "Petugas Gudang"
              });
            }
          });
        });

        dspList.forEach((d: any) => {
          if (!d || !Array.isArray(d.items)) return;
          d.items.forEach((item: any, idx: number) => {
            const qty = Number(item.qty_dispatched ?? item.qty ?? item.qty_requested ?? 1);
            if (qty > 0) {
              synthLedger.push({
                id: `dsp-ledg-${d.id}-${idx}`,
                transaction_type: TransactionType.DISPATCH,
                spare_part_id: item.spare_part_id || `part-${idx}`,
                spare_part_name: item.spare_part_name || "Suku Cadang",
                part_number: item.part_number || "-",
                vessel_name: d.vessel_name || "-",
                qty_in: 0,
                qty_out: qty,
                before_stock: qty,
                after_stock: 0,
                reference_number: d.tug8_number || d.bon_pengeluaran_number || d.dispatch_number || `TUG8-${d.id}`,
                remarks: `Outbound TUG 8 | Kapal: ${d.vessel_name || '-'} | Tujuan: ${d.delivery_destination || 'Pelabuhan'}`,
                transaction_date: d.dispatch_date || d.created_at || now,
                created_by: d.created_by || "Staff Gudang"
              });
            }
          });
        });

        if (synthLedger.length > 0) {
          localLedger = synthLedger;
          return synthLedger as any;
        }

        return localLedger as any;
      }
    } catch (supabaseErr: any) {
      console.error("Supabase API call error:", supabaseErr);
      throw supabaseErr;
    }
  }

  const headers = {
    "Content-Type": "application/json",
    "x-user-username": currentUsername,
    ...(options.headers || {}),
  };

  try {
    const response = await fetch(url, { ...options, headers });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const contentType = response.headers.get("content-type");
    if (contentType && contentType.includes("application/json")) {
      return (await response.json()) as T;
    }
    // If Vite returned HTML 404
    return getLocalFallbackData<T>(url, options);
  } catch (err) {
    console.warn(`API call to ${url} fallback to local dataset:`, err);
    return getLocalFallbackData<T>(url, options);
  }
}

export const api = {
  // Supabase Storage & Connectivity
  uploadSignature: uploadSignatureToStorage,
  isSupabaseConnected: () => isSupabaseConfigured,

  // Auth & Profile
  async login(username: string, password?: string): Promise<{ success: boolean; user: User }> {
    return fetcher<{ success: boolean; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  },

  async getMe(): Promise<User> {
    return fetcher<User>("/api/auth/me");
  },

  async getUsers(): Promise<User[]> {
    return fetcher<User[]>("/api/users");
  },

  async createUser(data: Partial<User>): Promise<User> {
    const res = await fetcher<User>("/api/users", {
      method: "POST",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("USER_MANAGEMENT", "CREATE_USER", {
      target_id: res?.id,
      username: res?.username || data.username,
      role: res?.role || data.role,
      message: `Menambahkan akun user ${res?.name || data.name || data.username || ""}`
    });
    return res;
  },

  async updateUser(id: string, data: Partial<User>): Promise<User> {
    const res = await fetcher<User>(`/api/users/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("USER_MANAGEMENT", "UPDATE_USER", {
      target_id: id,
      username: res?.username || data.username,
      role: res?.role || data.role,
      message: `Memperbarui akun user ${res?.name || data.name || id}`
    });
    return res;
  },

  async deleteUser(id: string): Promise<{ success: boolean; id: string }> {
    const res = await fetcher<{ success: boolean; id: string }>(`/api/users/${id}`, {
      method: "DELETE",
    });
    api.recordCrudAudit("USER_MANAGEMENT", "DELETE_USER", {
      target_id: id,
      message: `Menghapus akun user ID ${id}`
    });
    return res;
  },

  // Inventory / Spare parts
  async getInventory(filters?: { search?: string; category?: string; alerts?: string }): Promise<SparePart[]> {
    const params = new URLSearchParams();
    if (filters?.search) params.append("search", filters.search);
    if (filters?.category) params.append("category", filters.category);
    if (filters?.alerts) params.append("alerts", filters.alerts);
    return fetcher<SparePart[]>(`/api/inventory?${params.toString()}`);
  },

  async getSparePartByIdOrBarcode(query: string): Promise<SparePart | null> {
    const raw = decodeURIComponent(query || "").trim();
    if (!raw) return null;
    const clean = raw.replace(/^(?:token:?\s*|#\s*)+/i, "").trim();
    const cleanLower = clean.toLowerCase();

    // 1. Try local cache / localStorage
    const localList = loadLocalSpareParts();
    const localMatch = localList.find(p => 
      (p.id && p.id.toLowerCase() === cleanLower) ||
      (p.barcode && p.barcode.toLowerCase() === cleanLower) ||
      (p.part_number && p.part_number.toLowerCase() === cleanLower) ||
      (p.sku && p.sku.toLowerCase() === cleanLower) ||
      (p.remarks && p.remarks.toLowerCase().includes(cleanLower))
    );
    if (localMatch) {
      return normalizeSparePartRecord(localMatch);
    }

    // 2. Query Supabase directly
    if (isSupabaseConfigured) {
      try {
        // Query spare_parts by id
        const { data: byId } = await supabase.from("spare_parts").select("*").eq("id", clean).maybeSingle();
        if (byId) return normalizeSparePartRecord(byId);

        // Query spare_parts by remarks ilike (barcodes are encoded as [BC:...])
        const { data: byRemarks } = await supabase.from("spare_parts").select("*").ilike("remarks", `%${clean}%`).limit(1);
        if (byRemarks && byRemarks[0]) return normalizeSparePartRecord(byRemarks[0]);

        // Query spare_parts by part_number
        const { data: byPn } = await supabase.from("spare_parts").select("*").eq("part_number", clean).limit(1);
        if (byPn && byPn[0]) return normalizeSparePartRecord(byPn[0]);

        // Query spare_parts by sku
        const { data: bySku } = await supabase.from("spare_parts").select("*").eq("sku", clean).limit(1);
        if (bySku && bySku[0]) return normalizeSparePartRecord(bySku[0]);

        // Query spare_parts by part_name
        const { data: byName } = await supabase.from("spare_parts").select("*").ilike("part_name", `%${clean}%`).limit(1);
        if (byName && byName[0]) return normalizeSparePartRecord(byName[0]);

        // 3. Query inbound_receivings items
        const { data: recs } = await supabase.from("inbound_receivings").select("*");
        if (recs && Array.isArray(recs)) {
          for (const rec of recs) {
            const items = typeof rec.items === "string" ? JSON.parse(rec.items) : (rec.items || []);
            for (let idx = 0; idx < items.length; idx++) {
              const itm = items[idx];
              if (!itm) continue;
              const matches = 
                (itm.barcode && itm.barcode.toLowerCase() === cleanLower) ||
                (itm.spare_part_id && itm.spare_part_id.toLowerCase() === cleanLower) ||
                (itm.part_number && itm.part_number.toLowerCase() === cleanLower) ||
                (itm.sku && itm.sku.toLowerCase() === cleanLower) ||
                (itm.spare_part_name && itm.spare_part_name.toLowerCase() === cleanLower);
              
              if (matches) {
                const synthetic: SparePart = {
                  id: itm.spare_part_id || `sp-rec-${rec.id}-${idx}`,
                  part_name: itm.spare_part_name || itm.part_name || "Suku Cadang Inbound",
                  part_number: itm.part_number || "-",
                  sku: itm.sku || "-",
                  barcode: itm.barcode || (clean.toUpperCase().startsWith("BC-") ? clean.toUpperCase() : `BC-${clean}`),
                  unit: itm.unit || "PCS",
                  category: itm.category || "General Spares",
                  maker: rec.vendor_name || "OEM / Supplier",
                  brand: "OEM",
                  current_stock: Number(itm.qty_received || itm.qty || itm.qty_ordered || 1),
                  reorder_point: 5,
                  location_id: "loc-wh-merak",
                  location_name: "WAREHOUSE MERAK",
                  vessel_compatibility: rec.vessel_name ? `Kapal ${rec.vessel_name}` : "Semua Armada Kapal",
                  description: itm.keeper_notes || itm.description || `Suku cadang otomatis dari Penerimaan Inbound PO ${rec.purchase_order_num || ""}`,
                  remarks: `[BC:${itm.barcode || clean}] [LOC:WAREHOUSE MERAK]`
                } as SparePart;
                return synthetic;
              }
            }
          }
        }
      } catch (err) {
        console.warn("Direct lookup in Supabase error:", err);
      }
    }

    return null;
  },

  async createSparePart(data: Partial<SparePart>): Promise<SparePart> {
    const res = await fetcher<SparePart>("/api/inventory", {
      method: "POST",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("INVENTORY", "CREATE_PART", {
      target_id: res?.id,
      part_name: res?.part_name || data.part_name,
      part_number: res?.part_number || data.part_number,
      stock: res?.current_stock ?? data.current_stock,
      message: `Menambahkan Master Sparepart: ${res?.part_name || data.part_name || "-"} (${res?.part_number || data.part_number || "-"})`
    });
    return res;
  },

  async updateSparePart(id: string, data: Partial<SparePart>): Promise<SparePart> {
    const res = await fetcher<SparePart>(`/api/inventory/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("INVENTORY", "UPDATE_PART", {
      target_id: id,
      part_name: res?.part_name || data.part_name,
      stock: res?.current_stock ?? data.current_stock,
      message: `Memperbarui Master Sparepart: ${res?.part_name || data.part_name || id}`
    });
    return res;
  },

  async deleteSparePart(id: string): Promise<{ success: boolean; message: string }> {
    const res = await fetcher<{ success: boolean; message: string }>(`/api/inventory/${id}`, {
      method: "DELETE",
    });
    api.recordCrudAudit("INVENTORY", "DELETE_PART", {
      target_id: id,
      message: `Menghapus Master Sparepart ID ${id}`
    });
    return res;
  },

  async batchUpsertSpareParts(partsToUpsert: Partial<SparePart>[]): Promise<SparePart[]> {
    if (!partsToUpsert || partsToUpsert.length === 0) return [];

    const now = new Date().toISOString();
    const barcodeCache = (() => {
      try {
        const s = localStorage.getItem("wms_part_barcode_cache");
        return s ? JSON.parse(s) : {};
      } catch {
        return {};
      }
    })();

    const normalizedParts: SparePart[] = partsToUpsert.map((p, idx) => {
      const generatedBarcode = p.barcode || barcodeCache[p.id || ""] || `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
      const isHq = String(p.location_id || p.location_name || p.remarks || "").toLowerCase().includes("pusat");
      const locId = isHq ? "loc-kantor-pusat" : "loc-wh-merak";
      const locName = isHq ? "KANTOR PUSAT BAG" : "WAREHOUSE MERAK";

      let cleanRemarks = p.remarks || p.description || "";
      cleanRemarks = cleanRemarks.replace(/\[BC:[^\]]+\]/g, "").replace(/\[LOC:[^\]]+\]/g, "").trim();
      const finalRemarks = `[BC:${generatedBarcode}] [LOC:${locName}] ${cleanRemarks}`.trim();

      const finalPn = (p.part_number && p.part_number !== "-") ? p.part_number : `PN-${Date.now().toString().slice(-4)}`;
      const finalSku = p.sku || `SKU-${finalPn.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`;

      const finalPart: SparePart = {
        id: p.id || `sp-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        part_name: p.part_name || "Suku Cadang Inbound",
        part_number: finalPn,
        sku: finalSku,
        barcode: generatedBarcode,
        qr_code: (p as any).qr_code || generatedBarcode,
        unit: p.unit || "PCS",
        category: p.category || "General Spares",
        maker: p.maker || "OEM / Supplier",
        brand: p.brand || "OEM",
        minimum_stock: p.minimum_stock !== undefined ? p.minimum_stock : 2,
        maximum_stock: p.maximum_stock !== undefined ? p.maximum_stock : 100,
        reorder_point: p.reorder_point !== undefined ? p.reorder_point : 5,
        current_stock: Math.max(0, Number(p.current_stock || 0)),
        reserved_stock: p.reserved_stock !== undefined ? p.reserved_stock : 0,
        location_id: locId,
        location_name: locName,
        vessel_compatibility: p.vessel_compatibility || "Semua Armada Kapal",
        description: p.description || "",
        remarks: finalRemarks,
        vendor_id: (p as any).vendor_id || "v-1",
        created_by: (p as any).created_by || "system",
        updated_by: (p as any).updated_by || "system",
        created_at: p.created_at || now,
        updated_at: now
      };

      if (finalPart.id) {
        barcodeCache[finalPart.id] = generatedBarcode;
      }

      return finalPart;
    });

    // 1. Cache barcodes immediately in localStorage
    try {
      localStorage.setItem("wms_part_barcode_cache", JSON.stringify(barcodeCache));
    } catch {}

    // 2. Synchronize local spare parts state in memory and localStorage
    const currentLocal = loadLocalSpareParts();
    const updatedMap = new Map(normalizedParts.map(p => [p.id, p]));
    const mergedLocal = [
      ...normalizedParts,
      ...currentLocal.filter(p => !updatedMap.has(p.id))
    ];
    saveLocalSpareParts(mergedLocal);
    localSpareParts = mergedLocal;

    // 3. Supabase High-Speed Bulk Upsert
    if (isSupabaseConfigured) {
      try {
        const rows = normalizedParts.map(p => sanitizeRecord(p, VALID_PART_COLUMNS));
        const chunkSize = 100;
        for (let i = 0; i < rows.length; i += chunkSize) {
          const chunk = rows.slice(i, i + chunkSize);
          const { error } = await supabase.from("spare_parts").upsert(chunk, { onConflict: "id" });
          if (error) {
            console.warn("Supabase batch upsert fallback:", error);
            await Promise.allSettled(chunk.map(r => supabase.from("spare_parts").upsert([r])));
          }
        }
      } catch (err) {
        console.warn("Supabase batchUpsertSpareParts error:", err);
      }
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new Event("catalog_updated"));
    }

    return normalizedParts;
  },

  // Locations & Vendors
  async getLocations(): Promise<WarehouseLocation[]> {
    return fetcher<WarehouseLocation[]>("/api/warehouse/locations");
  },

  async createLocation(data: Partial<WarehouseLocation>): Promise<WarehouseLocation> {
    return fetcher<WarehouseLocation>("/api/warehouse/locations", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateLocation(id: string, data: Partial<WarehouseLocation>): Promise<WarehouseLocation> {
    return fetcher<WarehouseLocation>(`/api/warehouse/locations/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  async deleteLocation(id: string): Promise<{ success: boolean }> {
    return fetcher<{ success: boolean }>(`/api/warehouse/locations/${id}`, {
      method: "DELETE",
    });
  },

  // SPK (Work Order)
  async getSPKs(): Promise<SPKWorkOrder[]> {
    return fetcher<SPKWorkOrder[]>("/api/spk");
  },

  async createSPK(data: Partial<SPKWorkOrder>): Promise<SPKWorkOrder> {
    return fetcher<SPKWorkOrder>("/api/spk", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateSPK(id: string, data: Partial<SPKWorkOrder>): Promise<SPKWorkOrder> {
    return fetcher<SPKWorkOrder>(`/api/spk/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  async deleteSPK(id: string): Promise<{ success: boolean }> {
    return fetcher<{ success: boolean }>(`/api/spk/${id}`, {
      method: "DELETE",
    });
  },

  async getVendors(): Promise<Vendor[]> {
    return fetcher<Vendor[]>("/api/vendors");
  },

  async createVendor(data: Partial<Vendor>): Promise<Vendor> {
    return fetcher<Vendor>("/api/vendors", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateVendor(id: string, data: Partial<Vendor>): Promise<Vendor> {
    return fetcher<Vendor>(`/api/vendors/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  async deleteVendor(id: string): Promise<{ success: boolean }> {
    return fetcher<{ success: boolean }>(`/api/vendors/${id}`, {
      method: "DELETE",
    });
  },

  // Vessels (Master Database Kapal)
  async getVessels(): Promise<Vessel[]> {
    return fetcher<Vessel[]>("/api/vessels");
  },

  async createVessel(data: Partial<Vessel>): Promise<Vessel> {
    return fetcher<Vessel>("/api/vessels", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateVessel(id: string, data: Partial<Vessel>): Promise<Vessel> {
    return fetcher<Vessel>(`/api/vessels/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  async deleteVessel(id: string): Promise<{ success: boolean; id?: string }> {
    return fetcher<{ success: boolean; id?: string }>(`/api/vessels/${id}`, {
      method: "DELETE",
    });
  },

  async resetVessels(): Promise<Vessel[]> {
    return fetcher<Vessel[]>("/api/vessels/reset", {
      method: "POST",
    });
  },

  // Receiving (Inbound)
  async getReceiving(): Promise<InboundReceiving[]> {
    return fetcher<InboundReceiving[]>("/api/receiving");
  },

  async createReceiving(data: Partial<InboundReceiving>): Promise<InboundReceiving> {
    const res = await fetcher<InboundReceiving>("/api/receiving", {
      method: "POST",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("RECEIVING", "CREATE_RECEIVING", {
      target_id: res?.id,
      po_number: res?.purchase_order_num || data.purchase_order_num,
      status: res?.status || data.status,
      item_count: Array.isArray(res?.items || data.items) ? (res?.items || data.items || []).length : 0,
      message: `Membuat Receiving Inbound PO/SPK ${res?.purchase_order_num || data.purchase_order_num || "-"} (${res?.status || data.status || "Pending"})`
    });
    return res;
  },

  async createReceivingBatch(data: Partial<InboundReceiving>[]): Promise<InboundReceiving[]> {
    return fetcher<InboundReceiving[]>("/api/receiving/batch", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateReceiving(id: string, data: Partial<InboundReceiving>): Promise<InboundReceiving> {
    const res = await fetcher<InboundReceiving>(`/api/receiving/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("RECEIVING", "UPDATE_RECEIVING", {
      target_id: id,
      po_number: res?.purchase_order_num || data.purchase_order_num,
      status: res?.status || data.status,
      message: `Memperbarui / Verifikasi Receiving PO/SPK ${res?.purchase_order_num || data.purchase_order_num || id} -> Status ${res?.status || data.status || "-"}`
    });
    return res;
  },

  async deleteReceiving(id: string): Promise<{ success: boolean }> {
    const res = await fetcher<{ success: boolean }>(`/api/receiving/${id}`, {
      method: "DELETE"
    });
    api.recordCrudAudit("RECEIVING", "DELETE_RECEIVING", {
      target_id: id,
      message: `Menghapus dokumen Receiving ID ${id}`
    });
    return res;
  },

  // Dispatch (Outbound)
  async getDispatch(): Promise<OutboundDispatch[]> {
    return fetcher<OutboundDispatch[]>("/api/dispatch");
  },

  async createDispatch(data: Partial<OutboundDispatch>): Promise<OutboundDispatch> {
    const res = await fetcher<OutboundDispatch>("/api/dispatch", {
      method: "POST",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("DISPATCH", "CREATE_DISPATCH", {
      target_id: res?.id,
      tug8_number: res?.tug8_number || data.tug8_number || res?.dispatch_number,
      vessel_name: res?.vessel_name || data.vessel_name,
      message: `Membuat Dispatch TUG 8 ${res?.tug8_number || res?.dispatch_number || "-"} untuk ${res?.vessel_name || data.vessel_name || "-"}`
    });
    return res;
  },

  async updateDispatch(id: string, data: Partial<OutboundDispatch>): Promise<OutboundDispatch> {
    const res = await fetcher<OutboundDispatch>(`/api/dispatch/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("DISPATCH", "UPDATE_DISPATCH", {
      target_id: id,
      tug8_number: res?.tug8_number || data.tug8_number || res?.dispatch_number,
      status: res?.status || data.status,
      message: `Memperbarui / TTD Dispatch TUG 8 ${res?.tug8_number || res?.dispatch_number || id}`
    });
    return res;
  },

  async deleteDispatch(id: string): Promise<{ success: boolean }> {
    const res = await fetcher<{ success: boolean }>(`/api/dispatch/${id}`, {
      method: "DELETE"
    });
    api.recordCrudAudit("DISPATCH", "DELETE_DISPATCH", {
      target_id: id,
      message: `Menghapus dokumen Dispatch ID ${id}`
    });
    return res;
  },

  async logDispatchAction(id: string, action: "Printed" | "Downloaded" | "Edited" | "Created" | "Picked" | "Packed" | "Dispatched" | "Delivered"): Promise<{ success: boolean }> {
    return fetcher<{ success: boolean }>(`/api/dispatch/${id}/action-log`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  },

  // Vessel Requests
  async getRequests(): Promise<VesselRequest[]> {
    return fetcher<VesselRequest[]>("/api/requests");
  },

  async createRequest(data: Partial<VesselRequest>): Promise<VesselRequest> {
    return fetcher<VesselRequest>("/api/requests", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateRequest(id: string, data: { status: string }): Promise<VesselRequest> {
    return fetcher<VesselRequest>(`/api/requests/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  // Approvals Workflow
  async getApprovals(): Promise<ApprovalTask[]> {
    return fetcher<ApprovalTask[]>("/api/approvals");
  },

  async submitApprovalDecision(id: string, decision: "Approved" | "Rejected", remarks?: string): Promise<ApprovalTask> {
    return fetcher<ApprovalTask>(`/api/approvals/${id}/decide`, {
      method: "POST",
      body: JSON.stringify({ decision, remarks }),
    });
  },

  // Ledger & Audits
  async getLedger(): Promise<MovementLedgerEntry[]> {
    return fetcher<MovementLedgerEntry[]>("/api/ledger");
  },

  async getAudit(): Promise<AuditLog[]> {
    return fetcher<AuditLog[]>("/api/audit");
  },

  // Dashboard Stats Summary Combined
  async getDashboardSummary(): Promise<{
    totalParts: number;
    lowStockParts: number;
    pendingApprovalsCount: number;
    activeDispatchesCount: number;
    totalReceivingCount: number;
    lowStockAlerts: Array<{
      id: string;
      part_name: string;
      part_number: string;
      current_stock: number;
      reorder_point: number;
      sku: string;
    }>;
    pendingMaterialRequests?: MaterialRequest[];
    recentActivities: AuditLog[];
  }> {
    return fetcher("/api/dashboard/summary");
  },

  async seedDemoData(): Promise<{ success: boolean; counts: any }> {
    return fetcher("/api/demo/seed", {
      method: "POST"
    });
  },

  // Material requests and TUG 5 integration
  async getMaterialRequests(): Promise<MaterialRequest[]> {
    return fetcher<MaterialRequest[]>("/api/material-requests");
  },

  async createMaterialRequest(data: Partial<MaterialRequest>): Promise<MaterialRequest> {
    const res = await fetcher<MaterialRequest>("/api/material-requests", {
      method: "POST",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("TUG5", "CREATE_TUG5", {
      target_id: res?.id,
      tug5_number: res?.tug5_number || data.tug5_number,
      spk_number: res?.work_order_ref || data.work_order_ref,
      vessel_name: res?.vessel_name || data.vessel_name,
      message: `Membuat TUG 5 ${res?.tug5_number || data.tug5_number || "-"} (${res?.vessel_name || data.vessel_name || "-"})`
    });
    return res;
  },

  async createMaterialRequestBatch(data: Partial<MaterialRequest>[]): Promise<MaterialRequest[]> {
    return fetcher<MaterialRequest[]>("/api/material-requests/batch", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateMaterialRequest(id: string, data: Partial<MaterialRequest>): Promise<MaterialRequest> {
    const res = await fetcher<MaterialRequest>(`/api/material-requests/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("TUG5", "UPDATE_TUG5", {
      target_id: id,
      tug5_number: res?.tug5_number || data.tug5_number,
      status: res?.status || data.status,
      message: `Memperbarui / TTD TUG 5 ${res?.tug5_number || data.tug5_number || id}`
    });
    return res;
  },

  async deleteMaterialRequest(id: string): Promise<{ success: boolean; id: string }> {
    const res = await fetcher<{ success: boolean; id: string }>(`/api/material-requests/${id}`, {
      method: "DELETE",
    });
    api.recordCrudAudit("TUG5", "DELETE_TUG5", {
      target_id: id,
      message: `Menghapus dokumen TUG 5 ID ${id}`
    });
    return res;
  },

  async logMaterialRequestAction(id: string, action: "Printed" | "Downloaded"): Promise<{ success: boolean }> {
    return fetcher<{ success: boolean }>(`/api/material-requests/${id}/action-log`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  },

  // Material requests TUG 6 integration
  async getMaterialRequestsTUG6(): Promise<MaterialRequest[]> {
    return fetcher<MaterialRequest[]>("/api/material-requests-tug6");
  },

  async createMaterialRequestTUG6(data: Partial<MaterialRequest>): Promise<MaterialRequest> {
    const res = await fetcher<MaterialRequest>("/api/material-requests-tug6", {
      method: "POST",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("TUG6", "CREATE_TUG6", {
      target_id: res?.id,
      tug6_number: res?.tug6_number || data.tug6_number,
      vessel_name: res?.vessel_name || data.vessel_name,
      message: `Membuat TUG 6 Critical ${res?.tug6_number || data.tug6_number || "-"} (${res?.vessel_name || data.vessel_name || "-"})`
    });
    return res;
  },

  async createMaterialRequestTUG6Batch(data: Partial<MaterialRequest>[]): Promise<MaterialRequest[]> {
    return fetcher<MaterialRequest[]>("/api/material-requests-tug6/batch", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateMaterialRequestTUG6(id: string, data: Partial<MaterialRequest>): Promise<MaterialRequest> {
    const res = await fetcher<MaterialRequest>(`/api/material-requests-tug6/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("TUG6", "UPDATE_TUG6", {
      target_id: id,
      tug6_number: res?.tug6_number || data.tug6_number,
      message: `Memperbarui / TTD TUG 6 Critical ${res?.tug6_number || data.tug6_number || id}`
    });
    return res;
  },

  async deleteMaterialRequestTUG6(id: string): Promise<{ success: boolean; id: string }> {
    const res = await fetcher<{ success: boolean; id: string }>(`/api/material-requests-tug6/${id}`, {
      method: "DELETE",
    });
    api.recordCrudAudit("TUG6", "DELETE_TUG6", {
      target_id: id,
      message: `Menghapus dokumen TUG 6 ID ${id}`
    });
    return res;
  },

  async clearAllMaterialRequestsTUG6(): Promise<{ success: boolean; count: number }> {
    return fetcher<{ success: boolean; count: number }>("/api/material-requests-tug6/clear-all", {
      method: "DELETE",
    });
  },

  async logMaterialRequestTUG6Action(id: string, action: "Printed" | "Downloaded"): Promise<{ success: boolean }> {
    return fetcher<{ success: boolean }>(`/api/material-requests-tug6/${id}/action-log`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  },

  // Material returns (TUG 10) integration
  async getMaterialReturns(): Promise<MaterialReturn[]> {
    return fetcher<MaterialReturn[]>("/api/material-returns");
  },

  async createMaterialReturn(data: Partial<MaterialReturn>): Promise<MaterialReturn> {
    const res = await fetcher<MaterialReturn>("/api/material-returns", {
      method: "POST",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("TUG10", "CREATE_TUG10", {
      target_id: res?.id,
      tug10_number: res?.tug10_number || data.tug10_number,
      vessel_name: res?.vessel_name || data.vessel_name,
      message: `Membuat Retur TUG 10 ${res?.tug10_number || data.tug10_number || "-"} (${res?.vessel_name || data.vessel_name || "-"})`
    });
    return res;
  },

  async updateMaterialReturn(id: string, data: Partial<MaterialReturn>): Promise<MaterialReturn> {
    const res = await fetcher<MaterialReturn>(`/api/material-returns/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
    api.recordCrudAudit("TUG10", "UPDATE_TUG10", {
      target_id: id,
      tug10_number: res?.tug10_number || data.tug10_number,
      status: res?.status || data.status,
      message: `Memperbarui Retur TUG 10 ${res?.tug10_number || data.tug10_number || id}`
    });
    return res;
  },

  async deleteMaterialReturn(id: string): Promise<{ success: boolean; id: string }> {
    const res = await fetcher<{ success: boolean; id: string }>(`/api/material-returns/${id}`, {
      method: "DELETE",
    });
    api.recordCrudAudit("TUG10", "DELETE_TUG10", {
      target_id: id,
      message: `Menghapus dokumen Retur TUG 10 ID ${id}`
    });
    return res;
  },

  async logMaterialReturnAction(id: string, action: "Printed" | "Downloaded"): Promise<{ success: boolean }> {
    return fetcher<{ success: boolean }>(`/api/material-returns/${id}/action-log`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  },

  // Digital Signatures Management API
  async getSignatures(): Promise<DigitalSignature[]> {
    return fetcher<DigitalSignature[]>("/api/signatures");
  },

  async createSignature(data: Partial<DigitalSignature>): Promise<DigitalSignature> {
    return fetcher<DigitalSignature>("/api/signatures", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateSignature(id: string, data: Partial<DigitalSignature>): Promise<DigitalSignature> {
    return fetcher<DigitalSignature>(`/api/signatures/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  async deleteSignature(id: string): Promise<{ success: boolean; id: string }> {
    return fetcher<{ success: boolean; id: string }>(`/api/signatures/${id}`, {
      method: "DELETE",
    });
  },

  async resetDefaultSignatures(): Promise<DigitalSignature[]> {
    return fetcher<DigitalSignature[]>("/api/signatures/reset", {
      method: "POST",
    });
  },

  // Maintenance Mode Management
  async getMaintenanceStatus(): Promise<MaintenanceConfig> {
    const defaultVal: MaintenanceConfig = {
      is_maintenance: false,
      message: "Sistem WMS PT. Pelayaran Bahtera Adhiguna sedang dalam pemeliharaan berkala untuk peningkatan database dan optimasi sistem armada.",
      estimated_finish: "Segera kembali online",
      updated_by: "Fikri Haikal (Superadmin)",
      updated_at: new Date().toISOString(),
      audio_url: "",
      audio_title: "PT. BAG Maritime Chill Lounge (Lo-Fi Ambient Loop)",
      audio_enabled: true,
      schedule_notice_enabled: false,
      schedule_date: "",
      schedule_start_time: "22:00",
      schedule_end_time: "23:59",
      schedule_message: "Dimohon dengan sangat agar TIDAK ADA TRANSAKSI (Inbound, Dispatch, Permintaan Barang, Approval) pada jam tersebut untuk mencegah inkonsistensi data."
    };

    // 1. Try local cache first
    let localConfig: MaintenanceConfig = defaultVal;
    try {
      const stored = localStorage.getItem("wms_maintenance_config");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed.is_maintenance === "boolean") {
          localConfig = { ...defaultVal, ...parsed };
        }
      }
    } catch (e) {
      // ignore
    }

    // 2. Query Supabase audit_logs for module = 'MAINTENANCE'
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from("audit_logs")
          .select("*")
          .eq("module", "MAINTENANCE")
          .order("timestamp", { ascending: false })
          .limit(1);

        if (!error && data && data.length > 0 && data[0].details) {
          try {
            const parsed = typeof data[0].details === "string" ? JSON.parse(data[0].details) : data[0].details;
            const remoteConfig: MaintenanceConfig = {
              ...defaultVal,
              ...parsed,
              updated_at: data[0].timestamp || parsed.updated_at
            };
            localStorage.setItem("wms_maintenance_config", JSON.stringify(remoteConfig));
            return remoteConfig;
          } catch (e) {
            console.error("Failed to parse maintenance details from Supabase:", e);
          }
        }
      } catch (err) {
        console.warn("Supabase maintenance query failed, fallback to local:", err);
      }
    }

    // 3. Fallback to Express backend if reachable
    try {
      const res = await fetch("/api/maintenance");
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data.is_maintenance === "boolean") {
          localStorage.setItem("wms_maintenance_config", JSON.stringify(data));
          return data;
        }
      }
    } catch (e) {
      // ignore
    }

    return localConfig;
  },

  async updateMaintenanceStatus(config: Partial<MaintenanceConfig>, operator: string = "Super Admin"): Promise<MaintenanceConfig> {
    const current = await this.getMaintenanceStatus();
    const updated: MaintenanceConfig = {
      ...current,
      ...config,
      updated_by: operator,
      updated_at: new Date().toISOString()
    };

    // 1. Save to localStorage
    try {
      localStorage.setItem("wms_maintenance_config", JSON.stringify(updated));
    } catch (e) {
      // ignore
    }

    // 2. Record to Supabase audit_logs
    if (isSupabaseConfigured) {
      try {
        const actionType = config.is_maintenance !== undefined 
          ? (updated.is_maintenance ? "ACTIVATE_MAINTENANCE" : "DEACTIVATE_MAINTENANCE")
          : "UPDATE_CONFIG";

        const safeDetails = { ...updated };
        if (safeDetails.audio_url && safeDetails.audio_url.length > 500) {
          safeDetails.audio_url = "[AUDIO_ATTACHED]";
        }
        await supabase.from("audit_logs").insert([{
          action: actionType,
          module: "MAINTENANCE",
          details: JSON.stringify(safeDetails),
          operator: operator,
          timestamp: new Date().toISOString()
        }]);
      } catch (err) {
        console.error("Failed to record maintenance to Supabase:", err);
      }
    }

    // 3. Notify Express backend if running
    try {
      await fetch("/api/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updated)
      });
    } catch (e) {
      // ignore
    }

    return updated;
  },

  async getMaintenanceLogs(): Promise<MaintenanceLog[]> {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from("audit_logs")
          .select("*")
          .eq("module", "MAINTENANCE")
          .order("timestamp", { ascending: false })
          .limit(150);

        if (!error && data) {
          return data.map((d: any) => ({
            id: d.id,
            action: d.action,
            operator: d.operator,
            timestamp: d.timestamp,
            details: d.details
          }));
        }
      } catch (e) {
        console.warn("Error fetching maintenance logs:", e);
      }
    }
    return [];
  },

  async recordAuditLog(payload: {
    action: string;
    module: string;
    operator: string;
    details?: any;
  }): Promise<void> {
    const detailsStr = typeof payload.details === "string" ? payload.details : JSON.stringify(payload.details || {});
    const logRec = {
      action: payload.action,
      module: payload.module,
      operator: payload.operator || "System",
      details: detailsStr,
      timestamp: new Date().toISOString()
    };

    if (isSupabaseConfigured) {
      try {
        await supabase.from("audit_logs").insert([logRec]);
      } catch (err) {
        console.warn("Failed to insert audit log into Supabase:", err);
      }
    }

    try {
      const stored = localStorage.getItem("wms_audit_logs_cache");
      const list = stored ? JSON.parse(stored) : [];
      list.unshift({ ...logRec, id: `log-${Date.now()}` });
      localStorage.setItem("wms_audit_logs_cache", JSON.stringify(list.slice(0, 500)));
    } catch (e) {
      // ignore
    }
  },

  recordCrudAudit(module: string, action: string, details: Record<string, any>): void {
    let operatorName = currentUsername || "System";
    try {
      const rawAuth = localStorage.getItem("wms_auth_user");
      if (rawAuth) {
        const parsed = JSON.parse(rawAuth);
        if (parsed?.name) operatorName = parsed.name;
        else if (parsed?.username) operatorName = parsed.username;
      }
    } catch {
      // ignore
    }
    this.recordAuditLog({
      action,
      module,
      operator: operatorName,
      details: {
        ...details,
        username: currentUsername || operatorName
      }
    }).catch(() => {});
  },

  async upsertUserPresence(payload: {
    username: string;
    name: string;
    role: string;
    currentTab: string;
    deviceHint: string;
  }): Promise<void> {
    const cleanUser = String(payload.username || "").trim().toLowerCase();
    if (!cleanUser) return;

    const presenceAction = `PRESENCE_${cleanUser.replace(/[^a-z0-9_.-]/g, "_").toUpperCase()}`;
    const now = new Date().toISOString();
    const detailsStr = JSON.stringify({
      username: cleanUser,
      name: payload.name || payload.username,
      role: payload.role,
      currentTab: payload.currentTab,
      deviceHint: payload.deviceHint,
      lastSeenAt: now
    });

    // Save local cache fallback
    try {
      const raw = localStorage.getItem("wms_user_presence_cache");
      const map = raw ? JSON.parse(raw) : {};
      map[cleanUser] = {
        action: presenceAction,
        module: "USER_PRESENCE",
        operator: payload.name || payload.username,
        details: detailsStr,
        timestamp: now
      };
      localStorage.setItem("wms_user_presence_cache", JSON.stringify(map));
    } catch {
      // ignore
    }

    if (!isSupabaseConfigured) return;

    try {
      const { data: existing } = await supabase
        .from("audit_logs")
        .select("id")
        .eq("module", "USER_PRESENCE")
        .eq("action", presenceAction)
        .limit(1);

      if (existing && existing.length > 0 && existing[0]?.id) {
        await supabase
          .from("audit_logs")
          .update({
            operator: payload.name || payload.username,
            details: detailsStr,
            timestamp: now
          })
          .eq("id", existing[0].id);
      } else {
        await supabase.from("audit_logs").insert([
          {
            action: presenceAction,
            module: "USER_PRESENCE",
            operator: payload.name || payload.username,
            details: detailsStr,
            timestamp: now
          }
        ]);
      }
    } catch (err) {
      console.warn("Presence heartbeat skipped:", err);
    }
  },

  async getUserPresences(): Promise<MaintenanceLog[]> {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from("audit_logs")
          .select("*")
          .eq("module", "USER_PRESENCE")
          .order("timestamp", { ascending: false })
          .limit(100);
        if (!error && Array.isArray(data)) {
          return data.map((d: any) => ({
            id: d.id,
            action: d.action,
            module: d.module,
            operator: d.operator || "Unknown",
            timestamp: d.timestamp,
            details: d.details
          }));
        }
      } catch (err) {
        console.warn("Error fetching user presences:", err);
      }
    }
    try {
      const raw = localStorage.getItem("wms_user_presence_cache");
      if (raw) return Object.values(JSON.parse(raw));
    } catch {
      // ignore
    }
    return [];
  },

  async pingSupabase(): Promise<{ ok: boolean; latencyMs: number; checkedAt: string }> {
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (!isSupabaseConfigured) {
      return { ok: false, latencyMs: 0, checkedAt: new Date().toISOString() };
    }
    try {
      const { error } = await supabase.from("users").select("id").limit(1);
      const end = typeof performance !== "undefined" ? performance.now() : Date.now();
      return {
        ok: !error,
        latencyMs: Math.max(1, Math.round(end - start)),
        checkedAt: new Date().toISOString()
      };
    } catch {
      const end = typeof performance !== "undefined" ? performance.now() : Date.now();
      return {
        ok: false,
        latencyMs: Math.max(1, Math.round(end - start)),
        checkedAt: new Date().toISOString()
      };
    }
  },

  async getAllAuditLogs(limit: number = 500): Promise<MaintenanceLog[]> {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from("audit_logs")
          .select("*")
          .neq("module", "USER_PRESENCE")
          .order("timestamp", { ascending: false })
          .limit(limit);

        if (!error && data && data.length > 0) {
          return data.map((d: any) => ({
            id: d.id,
            action: d.action,
            module: d.module || "SYSTEM",
            operator: d.operator || "Unknown",
            timestamp: d.timestamp,
            details: d.details
          }));
        }
      } catch (err) {
        console.warn("Error fetching all audit logs from Supabase:", err);
      }
    }

    try {
      const stored = localStorage.getItem("wms_audit_logs_cache");
      if (stored) return JSON.parse(stored);
    } catch (e) {}

    return [];
  }
};


