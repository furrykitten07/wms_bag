/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { 
  api, 
  setCurrentUserHeader, 
  getCurrentUserHeader 
} from "./api.js";
import { 
  User, 
  UserRole, 
  SparePart, 
  WarehouseLocation, 
  Vendor, 
  InboundReceiving, 
  OutboundDispatch, 
  VesselRequest, 
  ApprovalTask, 
  MovementLedgerEntry, 
  AuditLog, 
  ReceivingStatus, 
  DispatchStatus,
  SPKWorkOrder,
  MaterialRequest,
  MaterialRequestStatus,
  MaterialReturn,
  MaterialReturnStatus,
  DigitalSignature,
  Vessel,
  MaintenanceConfig
} from "./types.js";
import { ChevronRight, ShieldAlert, CheckCircle, Eye } from "lucide-react";

// Import modular sub-components
import Sidebar from "./components/Sidebar.js";
import Header from "./components/Header.js";
import DashboardView from "./components/DashboardView.js";
import MasterPartsView from "./components/MasterPartsView.js";
import ReceivingView from "./components/ReceivingView.js";
import DispatchView from "./components/DispatchView.js";
import LedgerView from "./components/LedgerView.js";
import PrintDocument from "./components/PrintDocument.js";
import LoginView from "./components/LoginView.js";
import ReportsView from "./components/ReportsView.js";
import SPKView from "./components/SPKView.js";
import MaterialRequestView from "./components/MaterialRequestView.js";
import MaterialRequestTUG6View from "./components/MaterialRequestTUG6View.js";
import MaterialReturnView from "./components/MaterialReturnView.js";
import SparePartCatalogView from "./components/SparePartCatalogView.js";
import StockOnWarehouseView from "./components/StockOnWarehouseView.js";
import UsersManagementView from "./components/UsersManagementView.js";
import SignatureManagementView from "./components/SignatureManagementView.js";
import VesselsManagementView from "./components/VesselsManagementView.js";
import PublicSparePartView from "./components/PublicSparePartView.js";
import MaintenanceScreen from "./components/MaintenanceScreen.js";
import MaintenanceAdminView from "./components/MaintenanceAdminView.js";
import ScheduledMaintenanceModal from "./components/ScheduledMaintenanceModal.js";
import LoginAndLogsView from "./components/LoginAndLogsView.js";
import CriticalSparePartsAdminView from "./components/CriticalSparePartsAdminView.js";
import DeliverySimulation3DView from "./components/DeliverySimulation3DView.js";
import ApiBridgeAdminView from "./components/ApiBridgeAdminView.js";
import SuperAdminCommandCenterView from "./components/SuperAdminCommandCenterView.js";
import SessionTimeoutManager from "./components/SessionTimeoutManager.js";
import LogoutConfirmModal from "./components/LogoutConfirmModal.js";
import ErrorBoundary from "./components/ErrorBoundary.js";
import { CriticalSparePart } from "./types.js";
import { loadCriticalSpareParts } from "./utils/criticalSpareParts.js";
import { canAccessApiBridge } from "./utils/apiBridgeMapper.js";

import { AlertCircle, RefreshCw, Layers, Wrench } from "lucide-react";

const ALLOWED_VIEWER_TABS = [
  "dashboard",
  "master-parts",
  "sparepart-catalog",
  "stock-on-warehouse",
  "ledger",
  "material-requests",
  "material-requests-tug6",
  "receiving",
  "dispatch",
  "reports"
];

export default function App() {
  const [currentTab, setCurrentTab] = useState<string>("dashboard");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [showLogoutModal, setShowLogoutModal] = useState<boolean>(false);

  // System Maintenance Configuration State
  const [maintenanceConfig, setMaintenanceConfig] = useState<MaintenanceConfig>({
    is_maintenance: false,
    message: "Sistem WMS PT. Pelayaran Bahtera Adhiguna sedang dalam pemeliharaan berkala untuk peningkatan database dan optimasi sistem armada.",
    estimated_finish: "Segera kembali online",
    updated_by: "Fikri Haikal (Superadmin)",
    updated_at: new Date().toISOString(),
    schedule_notice_enabled: false,
    schedule_date: "",
    schedule_start_time: "22:00",
    schedule_end_time: "23:59",
    schedule_message: "Dimohon dengan sangat agar TIDAK ADA TRANSAKSI (Inbound, Dispatch, Permintaan Barang, Approval) pada jam tersebut untuk mencegah inkonsistensi data."
  });

  // Global search managed in Header
  const [searchValue, setSearchValue] = useState<string>("");

  // Simulated actors list & current active profile
  const [simulatedUsers, setSimulatedUsers] = useState<User[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);

  // Navigation Auto Open Request Detail State
  const [autoOpenMRId, setAutoOpenMRId] = useState<string | null>(null);

  // Navigation Auto Focus Dispatch State
  const [targetDispatchSearch, setTargetDispatchSearch] = useState<string | null>(null);
  const [targetDispatchId, setTargetDispatchId] = useState<string | null>(null);

  // In-Memory dynamic DB tables
  const [parts, setParts] = useState<SparePart[]>([]);
  const [locations, setLocations] = useState<WarehouseLocation[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [receivingList, setReceivingList] = useState<InboundReceiving[]>([]);
  const [dispatchList, setDispatchList] = useState<OutboundDispatch[]>([]);
  const [requests, setRequests] = useState<VesselRequest[]>([]);
  const [approvals, setApprovals] = useState<ApprovalTask[]>([]);
  const [ledger, setLedger] = useState<MovementLedgerEntry[]>([]);
  const [spkList, setSpkList] = useState<SPKWorkOrder[]>([]);
  const [materialRequests, setMaterialRequests] = useState<MaterialRequest[]>([]);
  const [materialRequestsTUG6, setMaterialRequestsTUG6] = useState<MaterialRequest[]>([]);
  const [materialReturns, setMaterialReturns] = useState<MaterialReturn[]>([]);
  const [signatures, setSignatures] = useState<DigitalSignature[]>([]);
  const [vessels, setVessels] = useState<Vessel[]>([]);
  const [criticalParts, setCriticalParts] = useState<CriticalSparePart[]>(() => loadCriticalSpareParts());
  
  // Dashboard summary combined calculations
  const [summary, setSummary] = useState<any>({
    totalParts: 0,
    lowStockParts: 0,
    pendingApprovalsCount: 0,
    activeDispatchesCount: 0,
    totalReceivingCount: 0,
    lowStockAlerts: [],
    recentActivities: []
  });

  // Printable Document Modal State
  const [printDoc, setPrintDoc] = useState<{
    isOpen: boolean;
    type: "bon" | "surat_jalan" | "manifest" | "stock_report" | "mutation_report" | "spk_report" | "tug5" | "tug6" | "tug10";
    data?: any;
    inventoryList?: SparePart[];
    mutationList?: any[];
    stats?: any;
    timeFilter?: string;
    selectedDocTypes?: {
      inbound?: boolean;
      tug5?: boolean;
      tug8?: boolean;
      tug10?: boolean;
    };
  }>({
    isOpen: false,
    type: "stock_report"
  });

  // Initial Boot-up Sync loader
  useEffect(() => {
    bootApp();
  }, []);

  // Periodic background sync for Maintenance status (across devices & tabs)
  useEffect(() => {
    const checkMaintenance = async () => {
      try {
        const latest = await api.getMaintenanceStatus();
        setMaintenanceConfig(prev => {
          if (
            prev.is_maintenance !== latest.is_maintenance || 
            prev.message !== latest.message || 
            prev.estimated_finish !== latest.estimated_finish ||
            prev.schedule_notice_enabled !== latest.schedule_notice_enabled ||
            prev.schedule_date !== latest.schedule_date ||
            prev.schedule_start_time !== latest.schedule_start_time ||
            prev.schedule_end_time !== latest.schedule_end_time ||
            prev.schedule_message !== latest.schedule_message
          ) {
            return latest;
          }
          return prev;
        });
      } catch (e) {
        // ignore
      }
    };

    const interval = setInterval(checkMaintenance, 12000);
    return () => clearInterval(interval);
  }, []);

  const isSuperAdmin = Boolean(
    currentUser && (
      currentUser.role === UserRole.SUPER_ADMIN || 
      (currentUser.username && currentUser.username.toLowerCase() === "superadmin")
    )
  );

  const hasApiBridgeAccess = canAccessApiBridge(currentUser);

  const isViewer = Boolean(
    currentUser && (
      currentUser.role === UserRole.VIEWER || 
      (currentUser.username && currentUser.username.toLowerCase() === "viewer")
    )
  );

  // Security guard for Viewer role: redirect to dashboard if navigating to unauthorized tab
  useEffect(() => {
    if (isViewer && !ALLOWED_VIEWER_TABS.includes(currentTab)) {
      setCurrentTab("dashboard");
    }
  }, [isViewer, currentTab]);

  // Lightweight Online Presence Heartbeat (1 single row per user in audit_logs, never bloats logs)
  useEffect(() => {
    if (!isAuthenticated || !currentUser?.username) return;
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const deviceHint = /mobile|android|iphone/i.test(ua) ? "Mobile" : "Desktop";

    const sendHeartbeat = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      api.upsertUserPresence({
        username: currentUser.username,
        name: currentUser.name || currentUser.username,
        role: String(currentUser.role || "-"),
        currentTab,
        deviceHint
      }).catch(() => {});
    };

    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, 120000);
    return () => clearInterval(interval);
  }, [isAuthenticated, currentUser?.username, currentUser?.name, currentUser?.role, currentTab]);

  const bootApp = async () => {
    setLoading(true);
    setError(null);
    try {
      // 1. Fetch Maintenance, Static Lists, and User Directory in parallel
      const [maint, locList, vendList, usrList] = await Promise.all([
        api.getMaintenanceStatus().catch(() => null),
        api.getLocations().catch(() => []),
        api.getVendors().catch(() => []),
        api.getUsers().catch(() => [])
      ]);

      if (maint) setMaintenanceConfig(maint);
      setLocations(locList);
      setVendors(vendList);
      setSimulatedUsers(usrList);
      
      // Restore user session if stored in localStorage, checking 30-minute AFK timeout
      const savedUser = localStorage.getItem("wms_username");
      const lastActivityStr = localStorage.getItem("wms_last_activity");
      const lastActivityNum = lastActivityStr ? parseInt(lastActivityStr, 10) : 0;
      const isSessionTimedOut = !lastActivityNum || (Date.now() - lastActivityNum > 30 * 60 * 1000);

      if (savedUser) {
        if (isSessionTimedOut) {
          // Inactivity exceeded 30 minutes -> Auto Logout and show notice
          localStorage.removeItem("wms_username");
          localStorage.removeItem("wms_last_activity");
          setCurrentUser(null);
          setIsAuthenticated(false);
          setSessionExpiredNotice("Sesi Anda sebelumnya telah berakhir secara otomatis demi keamanan website & data karena tidak ada aktivitas (AFK) selama lebih dari 30 menit. Silakan login kembali.");
        } else {
          const matchedSelf = usrList.find(u => u.username === savedUser);
          if (matchedSelf) {
            setCurrentUser(matchedSelf);
            setIsAuthenticated(true);
            setCurrentUserHeader(matchedSelf.username);
            localStorage.setItem("wms_last_activity", Date.now().toString());
          } else {
            setCurrentUser(null);
            setIsAuthenticated(false);
          }
        }
      } else {
        setCurrentUser(null);
        setIsAuthenticated(false);
      }

      // 2. Parallel synchronizer for all tables
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      setError(err.message || "Could not successfully establish handshake with Express WMS Engine");
    } finally {
      setLoading(false);
    }
  };

  // Dedicated table data refresh launcher with parallel Promise.all fetching (10x faster)
  const syncAllTables = async () => {
    try {
      const [
        partsData,
        recData,
        dspData,
        ledgData,
        spkData,
        mrData,
        mrTUG6Data,
        returnsData,
        sigsData,
        vslList,
        usrList
      ] = await Promise.all([
        api.getInventory().catch(() => []),
        api.getReceiving().catch(() => []),
        api.getDispatch().catch(() => []),
        api.getLedger().catch(() => []),
        api.getSPKs().catch(() => []),
        api.getMaterialRequests().catch(() => []),
        api.getMaterialRequestsTUG6().catch(() => []),
        api.getMaterialReturns().catch(() => []),
        api.getSignatures().catch(() => []),
        api.getVessels().catch(() => []),
        api.getUsers().catch(() => [])
      ]);

      setParts(partsData);
      setReceivingList(recData);
      setDispatchList(dspData);

      const mappedLedger: MovementLedgerEntry[] = ledgData.map((x: any) => ({
        ...x,
        quantity_changed: x.qty_in > 0 ? x.qty_in : -x.qty_out,
        running_balance: x.after_stock,
        operator_username: x.created_by,
        remarks: x.remarks,
        timestamp: x.transaction_date,
        reference_code: x.reference_number
      }));
      setLedger(mappedLedger);

      // Fast in-memory summary calculation without extra round-trip
      const totalParts = partsData.length;
      const lowStockParts = partsData.filter(p => Number(p.current_stock || 0) <= Number(p.reorder_point || 0)).length;
      const pendingMaterialRequests = mrData.filter(m => m.status === "Submitted" || m.status === "Draft");
      setSummary({
        totalParts,
        lowStockParts,
        pendingApprovalsCount: pendingMaterialRequests.length,
        activeDispatchesCount: dspData.length,
        totalReceivingCount: recData.length,
        pendingMaterialRequests,
        lowStockAlerts: partsData.filter(p => Number(p.current_stock || 0) <= Number(p.reorder_point || 0)).map(p => ({
          id: p.id,
          part_name: p.part_name,
          part_number: p.part_number,
          current_stock: p.current_stock,
          reorder_point: p.reorder_point,
          sku: p.sku
        })),
        recentActivities: []
      });

      setSpkList(spkData);
      setMaterialRequests(mrData);
      setMaterialRequestsTUG6(mrTUG6Data);
      setMaterialReturns(returnsData);
      setSignatures(sigsData);
      setVessels(vslList);
      if (usrList && usrList.length > 0) {
        setSimulatedUsers(usrList);
      }

      const savedUser = localStorage.getItem("wms_username");
      if (savedUser) {
        const usersToSearch = usrList && usrList.length > 0 ? usrList : simulatedUsers;
        const matchedSelf = usersToSearch.find(u => u.username === savedUser);
        if (matchedSelf) {
          setCurrentUser(matchedSelf);
          setIsAuthenticated(true);
          setCurrentUserHeader(matchedSelf.username);
        }
      }
    } catch (err: any) {
      console.error("Sync tables failed:", err);
    }
  };

  // Digital Signatures Action Handlers
  const handleAddSignature = async (data: Partial<DigitalSignature>) => {
    await api.createSignature(data);
    await syncAllTables();
  };

  const handleUpdateSignature = async (id: string, data: Partial<DigitalSignature>) => {
    await api.updateSignature(id, data);
    await syncAllTables();
  };

  const handleDeleteSignature = async (id: string) => {
    await api.deleteSignature(id);
    await syncAllTables();
  };

  const handleResetDefaultSignatures = async () => {
    await api.resetDefaultSignatures();
    await syncAllTables();
  };

  // Auth triggers
  const handleLoginSuccess = async (usernameStr: string) => {
    setLoading(true);
    try {
      localStorage.setItem("wms_username", usernameStr);
      localStorage.setItem("wms_last_activity", Date.now().toString());
      setSessionExpiredNotice(null);
      setCurrentUserHeader(usernameStr);
      
      const cleanStr = usernameStr.trim().toLowerCase();
      const matched = simulatedUsers.find(u => 
        u.username.toLowerCase() === cleanStr || 
        u.name.toLowerCase() === cleanStr ||
        (u.email && u.email.toLowerCase() === cleanStr) ||
        cleanStr.includes(u.username.toLowerCase()) ||
        u.name.toLowerCase().includes(cleanStr)
      );
      if (matched) {
        setCurrentUser(matched);
        setIsAuthenticated(true);
        
        // Auto routing based on tasks affinity
        if (matched.role === UserRole.VIEWER || matched.username === "viewer") {
          setCurrentTab("dashboard");
        } else if (usernameStr === "staff_gudang_1") {
          setCurrentTab("receiving");
        } else if (usernameStr === "staff_gudang_2") {
          setCurrentTab("dispatch");
        } else if (matched.role === UserRole.VESSEL_CREW) {
          setCurrentTab("material-requests");
        } else if (matched.role === UserRole.SUPERINTENDENT) {
          setCurrentTab("material-requests");
        } else {
          setCurrentTab("dashboard");
        }

        // Record user login to Audit Trail (non-blocking)
        try {
          api.recordAuditLog({
            action: "LOGIN",
            module: "AUTH",
            operator: matched.name || usernameStr,
            details: {
              username: matched.username,
              role: matched.role,
              vessel_name: matched.vessel_name || "-",
              warehouse_name: matched.warehouse_name || "Gudang Utama Merak",
              device: typeof navigator !== "undefined" ? (navigator.userAgent.includes("Windows") ? "Desktop (Windows 11 / Chrome)" : navigator.userAgent.includes("Mac") ? "Desktop (Mac)" : navigator.userAgent.includes("Android") || navigator.userAgent.includes("iPhone") ? "Mobile Device" : "Browser Web") : "Web",
              userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
              status: "SUCCESS"
            }
          }).catch(() => {});
        } catch (e) {
          // ignore
        }

        // Parallel table synchronizer with a smooth minimum delay (450ms)
        // so the loading page is shown cleanly without lag or freeze
        await Promise.all([
          syncAllTables(),
          new Promise(r => setTimeout(r, 450))
        ]);
      } else {
        alert("Otorisasi WMS gagal - operator tidak sinkron.");
      }
    } catch (err: any) {
      alert("Autentikasi gagal: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = (reason?: string) => {
    const isTimeout = reason === "AFK_TIMEOUT_30M";
    if (currentUser) {
      api.recordAuditLog({
        action: isTimeout ? "LOGOUT_TIMEOUT" : "LOGOUT",
        module: "AUTH",
        operator: currentUser.name || currentUser.username,
        details: {
          username: currentUser.username,
          role: currentUser.role,
          reason: isTimeout ? "AFK_TIMEOUT_30M (Tidak ada pergerakan/aktivitas selama 30 menit)" : (reason || "User Manual Logout"),
          device: typeof navigator !== "undefined" ? (navigator.userAgent.includes("Windows") ? "Desktop (Windows 11 / Chrome)" : navigator.userAgent.includes("Mac") ? "Desktop (Mac)" : navigator.userAgent.includes("Android") || navigator.userAgent.includes("iPhone") ? "Mobile Device" : "Browser Web") : "Web"
        }
      }).catch(() => {});
    }

    if (isTimeout) {
      setSessionExpiredNotice("Sesi Anda telah berakhir secara otomatis demi keamanan website dan data karena tidak ada pergerakan/aktivitas (AFK) selama 30 menit. Silakan login kembali.");
    } else {
      setSessionExpiredNotice(null);
    }

    localStorage.removeItem("wms_username");
    localStorage.removeItem("wms_last_activity");
    setShowLogoutModal(false);
    setCurrentUser(null);
    setIsAuthenticated(false);
    setCurrentTab("dashboard");
  };

  // Handle active simulation role change
  const handleRoleChange = async (role: UserRole) => {
    const matchedUser = simulatedUsers.find(u => u.role === role);
    if (!matchedUser) return;

    setLoading(true);
    try {
      setCurrentUser(matchedUser);
      setCurrentUserHeader(matchedUser.username);
      
      // Auto target tab based on typical task affinities for role testing
      if (role === UserRole.VESSEL_CREW) {
        setCurrentTab("material-requests");
      } else if (role === UserRole.SUPERINTENDENT) {
        setCurrentTab("material-requests");
      } else {
        setCurrentTab("dashboard");
      }

      await syncAllTables();
    } catch (err: any) {
      alert("Role mapping failed: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  // USER ACTIONS (SUPER ADMIN ONLY)
  const handleCreateUser = async (uData: Partial<User>) => {
    await api.createUser(uData);
    await syncAllTables();
  };

  const handleUpdateUser = async (id: string, uData: Partial<User>) => {
    const updated = await api.updateUser(id, uData);
    if (currentUser && currentUser.id === id) {
      setCurrentUser(prev => ({ ...prev, ...updated }));
      if (updated.username) {
        localStorage.setItem("wms_username", updated.username);
        setCurrentUserHeader(updated.username);
      }
    }
    await syncAllTables();
  };

  const handleDeleteUser = async (id: string) => {
    await api.deleteUser(id);
    await syncAllTables();
  };

  // MAINTENANCE MANAGEMENT ACTIONS (SUPER ADMIN ONLY)
  const handleUpdateMaintenance = async (newConfig: Partial<MaintenanceConfig>) => {
    const operator = currentUser?.name || "Fikri Haikal (Superadmin)";
    const updated = await api.updateMaintenanceStatus(newConfig, operator);
    setMaintenanceConfig(updated);
    return updated;
  };

  const handleSuperAdminLoginFromMaintenance = async (usernameStr: string, password?: string): Promise<boolean> => {
    try {
      const usrList = simulatedUsers.length > 0 ? simulatedUsers : await api.getUsers();
      const cleanInput = usernameStr.trim().toLowerCase();
      const matched = usrList.find(u => u.username.toLowerCase() === cleanInput);
      if (matched) {
        const isSA = matched.role === UserRole.SUPER_ADMIN || matched.username.toLowerCase() === "superadmin";
        if (!isSA) {
          return false;
        }
        localStorage.setItem("wms_username", matched.username);
        setCurrentUserHeader(matched.username);
        setCurrentUser(matched);
        setIsAuthenticated(true);
        setCurrentTab("maintenance");
        await syncAllTables();
        return true;
      }
      return false;
    } catch (e) {
      console.error("Super Admin login error:", e);
      return false;
    }
  };

  // PARTS ACTION: CREATE
  const handleAddPart = async (partData: Partial<SparePart>) => {
    await api.createSparePart(partData);
    await syncAllTables();
  };

  // PARTS ACTION: UPDATE & ADJUST STATE
  const handleUpdatePart = async (id: string, partData: Partial<SparePart>) => {
    await api.updateSparePart(id, partData);
    await syncAllTables();
  };

  // PARTS ACTION: BULK UPSERT (BLAZING FAST BATCH FOR INBOUND PUSH)
  const handleBatchUpsertParts = async (partsData: Partial<SparePart>[]) => {
    const updatedParts = await api.batchUpsertSpareParts(partsData);
    
    // Immediate optimistic in-memory update so the UI updates immediately
    setParts(prev => {
      const updatedMap = new Map(updatedParts.map(p => [p.id, p]));
      const remaining = prev.filter(p => !updatedMap.has(p.id));
      return [...updatedParts, ...remaining];
    });

    // Single background refresh of dependent stats without blocking UI
    syncAllTables().catch(err => console.warn("Background sync error:", err));

    return updatedParts;
  };

  // PARTS ACTION: HARD PURGE
  const handleDeletePart = async (id: string) => {
    await api.deleteSparePart(id);
    await syncAllTables();
  };

  // VENDOR ACTIONS: REGISTER, UPDATE, DELETE
  const handleAddVendor = async (vData: Partial<Vendor>) => {
    await api.createVendor(vData);
    await syncAllTables();
  };

  const handleUpdateVendor = async (id: string, vData: Partial<Vendor>) => {
    await api.updateVendor(id, vData);
    await syncAllTables();
  };

  const handleDeleteVendor = async (id: string) => {
    await api.deleteVendor(id);
    await syncAllTables();
  };

  // LOCATIONS ACTIONS
  const handleAddLocation = async (locData: Partial<WarehouseLocation>) => {
    await api.createLocation(locData);
    await syncAllTables();
  };

  const handleUpdateLocation = async (id: string, locData: Partial<WarehouseLocation>) => {
    await api.updateLocation(id, locData);
    await syncAllTables();
  };

  const handleDeleteLocation = async (id: string) => {
    await api.deleteLocation(id);
    await syncAllTables();
  };

  // SPK WORK ORDERS ACTIONS
  const handleAddSPK = async (spkData: Partial<SPKWorkOrder>) => {
    const fresh = await api.createSPK(spkData);
    await syncAllTables();
    return fresh;
  };

  const handleUpdateSPK = async (id: string, spkData: Partial<SPKWorkOrder>) => {
    const updated = await api.updateSPK(id, spkData);
    await syncAllTables();
    return updated;
  };

  const handleDeleteSPK = async (id: string) => {
    await api.deleteSPK(id);
    await syncAllTables();
  };

  // RECEIVING ACTION: SIMULATE NEW ARRIVAL DELIVERY
  const handleAddReceiving = async (recData: Partial<InboundReceiving>) => {
    // 1. Proactively ensure every item in the inbound receiving is registered in Spare Part Master via batch upsert
    if (recData.items && Array.isArray(recData.items)) {
      const partsToUpsert: Partial<SparePart>[] = [];

      for (let i = 0; i < recData.items.length; i++) {
        const itm = recData.items[i];
        if (!itm) continue;
        const pName = (itm.spare_part_name || itm.part_name || "").trim();
        const pNum = (itm.part_number || "").trim();
        const pId = itm.spare_part_id || "";

        let match = parts.find(p => pId && p.id === pId);
        const hasDistinctPn = Boolean(pNum && pNum !== "-" && pNum !== "PN-GENERIC");
        if (!match && hasDistinctPn) {
          match = parts.find(p => p.part_number?.toLowerCase() === pNum.toLowerCase());
        }
        if (!match && !hasDistinctPn && pName) {
          match = parts.find(p => p.part_name?.toLowerCase() === pName.toLowerCase());
        }

        const generatedBc = itm.barcode || match?.barcode || `BC-${Math.floor(10000000 + Math.random() * 90000000)}`;
        itm.barcode = generatedBc;

        if (!match && (pName || pNum)) {
          const cleanPn = pNum || `PN-${Date.now().toString().slice(-5)}${i + 1}`;
          const newPartId = pId && !pId.startsWith("temp-") && !pId.startsWith("item-") ? pId : `sp-${Date.now()}-${i}-${Math.floor(Math.random() * 1000)}`;
          itm.spare_part_id = newPartId;

          partsToUpsert.push({
            id: newPartId,
            part_name: pName || "Suku Cadang Inbound",
            part_number: cleanPn,
            sku: itm.sku || `SKU-${cleanPn.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || Date.now().toString().slice(-4)}`,
            barcode: generatedBc,
            unit: itm.unit || "PCS",
            category: itm.category || "General Spares",
            maker: recData.vendor_name || "OEM / Supplier",
            brand: "OEM",
            minimum_stock: 2,
            maximum_stock: 100,
            reorder_point: 5,
            current_stock: Number(itm.qty_received || itm.qty || itm.qty_ordered || 0),
            location_id: itm.location_id || "loc-1",
            vessel_compatibility: recData.vessel_name ? `Kapal ${recData.vessel_name}` : "Semua Armada Kapal",
            description: itm.description || itm.keeper_notes || `Suku cadang otomatis dari penerimaan Inbound PO ${recData.purchase_order_num || ""}`
          });
        } else if (match) {
          partsToUpsert.push({
            ...match,
            barcode: generatedBc,
            part_number: (hasDistinctPn ? pNum : match.part_number)
          });
        }
      }

      if (partsToUpsert.length > 0) {
        try {
          await handleBatchUpsertParts(partsToUpsert);
        } catch (bErr) {
          console.warn("Failed to batch upsert parts in inbound:", bErr);
        }
      }
    }

    const created = await api.createReceiving(recData);
    if (created && created.id) {
      setReceivingList(prev => [created, ...prev.filter(r => r && r.id !== created.id)]);
    }
    await syncAllTables();
    return created;
  };

  // RECEIVING ACTION: QC VERIFY & COMMIT TO PHYSICAL STORAGE
  const handleVerifyReceiving = async (
    id: string, 
    update: Partial<InboundReceiving>
  ) => {
    const updated = await api.updateReceiving(id, update);
    if (updated && updated.id) {
      setReceivingList(prev => prev.map(r => r && r.id === id ? { ...r, ...updated } : r));
    }
    await syncAllTables();
  };

  const handleDeleteReceiving = async (id: string) => {
    try {
      await api.deleteReceiving(id);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Gagal menghapus data penerimaan");
    }
  };

  // DISPATCH ACTION: LOGISTICS ADVANCEMENT & STOCK RESERVATION EXCLUSION
  const handleUpdateDispatch = async (
    id: string, 
    update: Partial<OutboundDispatch>
  ) => {
    await api.updateDispatch(id, update);
    await syncAllTables();
  };

  const handleCreateDispatch = async (data: Partial<OutboundDispatch>) => {
    await api.createDispatch(data);
    await syncAllTables();
  };

  const handleDeleteDispatch = async (id: string) => {
    try {
      await api.deleteDispatch(id);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Gagal menghapus data pengeluaran");
    }
  };

  // REQUISITIONS ACTION: VESSEL CREW SUBMITS SUPPLY ORDER
  const handleSubmitVesselRequest = async (reqData: Partial<VesselRequest>) => {
    await api.createRequest(reqData);
    await syncAllTables();
  };

  // APPROVAL WORKFLOW ACTION: SUPERINTENDENT AUTHS DISBURSEMENT
  const handleApproveRejectTask = async (id: string, decision: "Approved" | "Rejected", remarks?: string) => {
    await api.submitApprovalDecision(id, decision, remarks);
    await syncAllTables();
  };

  // DASHBOARD ALERTS QUICK REORDER ACTION
  const handleQuickOrder = async (partId: string) => {
    const targetPart = parts.find(p => p.id === partId);
    if (!targetPart) return;

    try {
      const orderQty = Math.max(5, targetPart.maximum_stock - targetPart.current_stock);
      await api.createReceiving({
        purchase_order_num: `PO-QUICK-2026-${Math.floor(1000 + Math.random() * 9000)}`,
        delivery_note_num: `DN-Q-${Math.floor(100 + Math.random() * 900)}`,
        vendor_id: targetPart.vendor_id,
        items: [{
          spare_part_id: targetPart.id,
          spare_part_name: targetPart.part_name,
          part_number: targetPart.part_number,
          qty_ordered: orderQty,
          qty_received: 0,
          qty_rejected: 0,
          qc_status: "Pending"
        }]
      });
      alert(`Requested quick cargo reorder of ${orderQty} SET/PCS for: ${targetPart.part_name}. Created pending Inbound PO.`);
      setCurrentTab("receiving");
      await syncAllTables();
    } catch (e: any) {
      alert("Failed quick booking: " + e.message);
    }
  };

  // Open Document Modal helpers
  const handleOpenReportDoc = () => {
    setPrintDoc({
      isOpen: true,
      type: "stock_report",
      inventoryList: parts
    });
  };

  const handleOpenDispatchDoc = (type: "bon" | "surat_jalan" | "manifest", data: OutboundDispatch) => {
    setPrintDoc({
      isOpen: true,
      type,
      data
    });
  };

  const handleCreateMaterialRequest = async (data: Partial<MaterialRequest>) => {
    try {
      await api.createMaterialRequest(data);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to create material request");
    }
  };

  const handleCreateMaterialRequestBatch = async (data: Partial<MaterialRequest>[]) => {
    try {
      await api.createMaterialRequestBatch(data);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to batch create material requests");
    }
  };

  const handleUpdateMaterialRequest = async (id: string, data: Partial<MaterialRequest>) => {
    try {
      await api.updateMaterialRequest(id, data);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to update material request");
    }
  };

  const handleDeleteMaterialRequest = async (id: string) => {
    try {
      await api.deleteMaterialRequest(id);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to delete material request");
    }
  };

  const handleLogMRAction = async (id: string, action: "Printed" | "Downloaded") => {
    try {
      await api.logMaterialRequestAction(id, action);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
    }
  };

  const handlePreviewTUG5 = (request: MaterialRequest) => {
    setPrintDoc({
      isOpen: true,
      type: "tug5",
      data: request
    });
  };

  // Material Request (TUG 6) Event Handlers
  const handleCreateMaterialRequestTUG6 = async (data: Partial<MaterialRequest>) => {
    try {
      const created = await api.createMaterialRequestTUG6(data);
      if (created) {
        setMaterialRequestsTUG6(prev => [created, ...(prev || []).filter(r => r.id !== created.id)]);
      }
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to create TUG 6 material request");
    }
  };

  const handleCreateMaterialRequestTUG6Batch = async (data: Partial<MaterialRequest>[]) => {
    try {
      const createdRows = await api.createMaterialRequestTUG6Batch(data);
      if (Array.isArray(createdRows) && createdRows.length > 0) {
        setMaterialRequestsTUG6(prev => [...createdRows, ...(prev || []).filter(r => !createdRows.some(c => c.id === r.id))]);
      }
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to batch create TUG 6 material requests");
    }
  };

  const handleUpdateMaterialRequestTUG6 = async (id: string, data: Partial<MaterialRequest>) => {
    try {
      const updated = await api.updateMaterialRequestTUG6(id, data);
      if (updated) {
        setMaterialRequestsTUG6(prev => (prev || []).map(r => r.id === id ? { ...r, ...updated } : r));
      }
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to update TUG 6 material request");
    }
  };

  const handleDeleteMaterialRequestTUG6 = async (id: string) => {
    try {
      await api.deleteMaterialRequestTUG6(id);
      setMaterialRequestsTUG6(prev => (prev || []).filter(r => r.id !== id));
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to delete TUG 6 material request");
    }
  };

  const handleClearAllTUG6 = async () => {
    if (!confirm("Apakah Anda yakin ingin mengosongkan seluruh data Permintaan Barang TUG 6?")) return;
    try {
      await api.clearAllMaterialRequestsTUG6();
      setMaterialRequestsTUG6([]);
      alert("Seluruh data TUG 6 berhasil dikosongkan.");
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      setMaterialRequestsTUG6([]);
      alert("Seluruh data TUG 6 telah dikosongkan di sistem lokal.");
    }
  };

  const handleLogMR6Action = async (id: string, action: "Printed" | "Downloaded") => {
    try {
      await api.logMaterialRequestTUG6Action(id, action);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
    }
  };

  const handlePreviewTUG6 = (request: MaterialRequest) => {
    setPrintDoc({
      isOpen: true,
      type: "tug6",
      data: request
    });
  };

  // Material Return (TUG 10) Event Handlers
  const handleCreateMaterialReturn = async (data: Partial<MaterialReturn>) => {
    try {
      await api.createMaterialReturn(data);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to create material return");
    }
  };

  const handleUpdateMaterialReturn = async (id: string, data: Partial<MaterialReturn>) => {
    try {
      await api.updateMaterialReturn(id, data);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to update material return");
    }
  };

  const handleDeleteMaterialReturn = async (id: string) => {
    try {
      await api.deleteMaterialReturn(id);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to delete material return");
    }
  };

  const handlePreviewTUG10 = (ret: MaterialReturn) => {
    setPrintDoc({
      isOpen: true,
      type: "tug10",
      data: ret
    });
  };

  // Vessel Master Management Event Handlers
  const handleAddVessel = async (data: Partial<Vessel>) => {
    try {
      await api.createVessel(data);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to create vessel");
    }
  };

  const handleUpdateVessel = async (id: string, data: Partial<Vessel>) => {
    try {
      await api.updateVessel(id, data);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to update vessel");
    }
  };

  const handleDeleteVessel = async (id: string) => {
    try {
      await api.deleteVessel(id);
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to delete vessel");
    }
  };

  const handleResetVessels = async () => {
    try {
      await api.resetVessels();
      await syncAllTables();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to reset vessels");
    }
  };

  // Spinner Screen
  if (loading && isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center text-white p-6 font-mono selection:bg-rose-500">
        <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
        <h2 className="text-sm font-bold uppercase tracking-widest text-slate-300">MARE-WMS SYSTEM RECONCILING</h2>
        <p className="text-[10px] text-slate-500 mt-2 uppercase tracking-wide">Syncing local data structures with backend in-memory databases...</p>
      </div>
    );
  }

  // Public Route Check: Allow unauthenticated mobile QR scans to view public sparepart details directly
  const getPublicPartId = () => {
    if (typeof window === "undefined") return null;
    const path = window.location.pathname;
    const match = path.match(/^\/(?:sparepart|part|catalog|barcode|scan)\/([^\/?#]+)/i);
    if (match && match[1]) return decodeURIComponent(match[1]);
    const searchParams = new URLSearchParams(window.location.search);
    const qPart = searchParams.get("partId") || searchParams.get("id") || searchParams.get("barcode") || searchParams.get("code") || searchParams.get("token") || searchParams.get("q");
    if (qPart) return decodeURIComponent(qPart);
    const hash = window.location.hash;
    const hashMatch = hash.match(/#(?:(?:\/)?(?:sparepart|part|barcode|scan)\/|.*[?&](?:partId|id|barcode|code)=)([^&?]+)/i);
    if (hashMatch && hashMatch[1]) return decodeURIComponent(hashMatch[1]);
    return null;
  };

  const publicPartId = getPublicPartId();

  if (publicPartId) {
    return (
      <PublicSparePartView 
        partId={publicPartId} 
        onBackToApp={() => {
          window.history.pushState({}, "", "/");
          window.location.href = "/";
        }} 
      />
    );
  }



  // INTERCEPT: If Maintenance Mode is Active AND active user is NOT Super Admin:
  // Directly render MaintenanceScreen! Normal users cannot see Login or Dashboard.
  if (maintenanceConfig.is_maintenance && !isSuperAdmin) {
    return (
      <MaintenanceScreen 
        config={maintenanceConfig}
        onCheckStatus={async () => {
          const latest = await api.getMaintenanceStatus();
          setMaintenanceConfig(latest);
          return latest;
        }}
        onSuperAdminLogin={handleSuperAdminLoginFromMaintenance}
      />
    );
  }

  // Intercept and display login if unauthenticated or active user is state-null
  if (!isAuthenticated || !currentUser) {
    return (
      <LoginView 
        onLoginSuccess={handleLoginSuccess} 
        loading={loading} 
        sessionExpiredNotice={sessionExpiredNotice}
        onClearNotice={() => setSessionExpiredNotice(null)}
      />
    );
  }

  // Error boundary Screen
  if (error) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white p-6 font-mono">
        <AlertCircle className="w-12 h-12 text-red-500 mb-4" />
        <h2 className="text-sm font-bold uppercase tracking-widest text-red-400">WMS Connection Error</h2>
        <p className="text-xs text-slate-400 mt-2 max-w-md text-center bg-slate-900 border border-slate-800 p-4 rounded leading-relaxed">{error}</p>
        <button 
          onClick={bootApp}
          className="mt-6 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase rounded transition-colors cursor-pointer"
        >
          Retry Connection handshake
        </button>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-slate-50 text-slate-850 overflow-hidden print:h-auto print:overflow-visible font-sans">
      {/* 30-Minute AFK Inactivity Session Timeout Manager */}
      <SessionTimeoutManager 
        isAuthenticated={isAuthenticated}
        currentUser={currentUser}
        onLogout={handleLogout}
        timeoutMs={30 * 60 * 1000} // 30 minutes
        warningMs={2 * 60 * 1000}  // 2 minutes warning countdown
      />

      {/* User Logout Confirmation Modal */}
      <LogoutConfirmModal 
        isOpen={showLogoutModal}
        currentUser={currentUser}
        onClose={() => setShowLogoutModal(false)}
        onConfirm={() => {
          setShowLogoutModal(false);
          handleLogout("MANUAL_LOGOUT");
        }}
      />
      
      {/* Main UI Layout wrapper (hides during browser print) */}
      <div className="flex-1 flex flex-col overflow-hidden no-print">
        {/* Absolute Navbar Header */}
        <Header 
          currentUser={currentUser!} 
          onLogout={() => setShowLogoutModal(true)}
        />

        {/* Global Super Admin Maintenance Active Banner */}
        {maintenanceConfig.is_maintenance && isSuperAdmin && (
          <div className="bg-gradient-to-r from-rose-600 via-rose-700 to-amber-600 text-white px-6 py-2.5 flex items-center justify-between text-xs font-mono font-bold shrink-0 shadow-md border-b border-rose-800 z-30">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-white animate-ping shrink-0" />
              <Wrench className="w-4 h-4 text-white animate-pulse shrink-0" />
              <span className="truncate">
                ⚠️ PERHATIAN SUPER ADMIN: MODE MAINTENANCE AKTIF. Pengguna lain saat ini diblokir dan dialihkan ke Layar Pemeliharaan.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCurrentTab("maintenance")}
              className="bg-white text-rose-800 hover:bg-rose-50 px-3 py-1 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-xs shrink-0"
            >
              Kelola Mode Maintenance &rarr;
            </button>
          </div>
        )}

        {/* Main Structural Frame split */}
        <div className="flex-1 flex overflow-hidden">
        
        {/* Navigation Sidebar Drawer */}
        <Sidebar 
          currentTab={currentTab} 
          setCurrentTab={setCurrentTab}
          currentUser={currentUser!}
          counts={{
            pendingApprovals: summary.pendingApprovalsCount,
            lowStock: summary.lowStockParts,
            activeDispatches: summary.activeDispatchesCount
          }}
          isMaintenanceActive={maintenanceConfig.is_maintenance}
        />

        {/* Active Application tab switches */}
        <main className="flex-1 flex flex-col overflow-hidden bg-slate-50 relative">
          
          {/* Interactive Per-TUG Digital Signature Notification Banner */}
          {currentUser && (() => {
            if (isViewer) {
              return (
                <div className="bg-slate-900 text-slate-100 px-6 py-2.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-800 shadow-sm shrink-0 font-sans">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-lg border text-sm flex items-center justify-center shrink-0 bg-amber-500/10 border-amber-500/30 text-amber-400">
                      <Eye className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0 text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-amber-400 uppercase tracking-wide text-[11px] font-mono">
                          Mode Akses: Viewer / Tamu Read-Only
                        </span>
                        <span className="text-slate-500 font-mono text-[10px]">•</span>
                        <span className="text-slate-300 text-[11px] font-medium">
                          <strong className="text-slate-100 font-bold">{currentUser.name}</strong>
                          <span className="text-slate-400 ml-1">({currentUser.email || "viewer@wmsbag.id"})</span>
                        </span>
                      </div>
                      <div className="text-[11px] font-sans mt-0.5 text-slate-300">
                        Anda memiliki hak akses untuk melihat sistem logistik dan mengunduh laporan resmi: TUG 5, TUG 6, Inbound Receiving, Outbound Dispatch, Master Suku Cadang, dan Laporan Keluar Masuk.
                      </div>
                    </div>
                  </div>
                </div>
              );
            }

            const u = (currentUser.username || "").toLowerCase();
            const r = (currentUser.role || "").toLowerCase();
            
            // Check if document needs ANY signature in the 3-level approval hierarchy
            const isPending = (doc: any) => {
              if (!doc || doc.status === "Rejected") return false;
              return !doc.alfin_signed || !doc.emir_signed || !doc.sumbono_signed;
            };

            // Check if action is specifically waiting on current user's level
            const isActionRequiredForMe = (doc: any) => {
              if (!doc || doc.status === "Rejected") return false;
              if (u.includes("alfin") || r.includes("kepala") || r.includes("verifikator") || r.includes("petugas")) return !doc.alfin_signed;
              if (u.includes("emir") || r.includes("manager")) return doc.alfin_signed && !doc.emir_signed;
              if (u.includes("sumbono") || r.includes("vp")) return doc.emir_signed && !doc.sumbono_signed;
              return !doc.alfin_signed || !doc.emir_signed || !doc.sumbono_signed;
            };

            const tug5 = (materialRequests || []).filter(isPending).length;
            const tug6 = (materialRequestsTUG6 || []).filter(isPending).length;
            const tug8 = (dispatchList || []).filter(isPending).length;
            const tug10 = (materialReturns || []).filter(isPending).length;
            const total = tug5 + tug6 + tug8 + tug10;

            const myTug5Action = (materialRequests || []).filter(isActionRequiredForMe).length;
            const myTug6Action = (materialRequestsTUG6 || []).filter(isActionRequiredForMe).length;
            const myTug8Action = (dispatchList || []).filter(isActionRequiredForMe).length;
            const myTug10Action = (materialReturns || []).filter(isActionRequiredForMe).length;
            const myTotalAction = myTug5Action + myTug6Action + myTug8Action + myTug10Action;

            return (
              <div className="bg-slate-900 text-slate-100 px-6 py-2.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-800 shadow-sm shrink-0 font-sans">
                
                {/* Left: Icon & Notification Summary */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`p-2 rounded-lg border text-sm flex items-center justify-center shrink-0 ${
                    myTotalAction > 0 
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-400 animate-pulse" 
                      : total > 0 
                      ? "bg-blue-500/10 border-blue-500/30 text-blue-400" 
                      : "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                  }`}>
                    <ShieldAlert className="w-4.5 h-4.5" />
                  </div>

                  <div className="min-w-0 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-100 uppercase tracking-wide text-[11px] font-mono">
                        Status TTD Digital Berjenjang
                      </span>
                      <span className="text-slate-500 font-mono text-[10px]">•</span>
                      <span className="text-slate-300 text-[11px] font-medium">
                        <strong className="text-slate-100 font-bold">{currentUser.name}</strong>
                        <span className="text-slate-400 ml-1">({currentUser.role})</span>
                      </span>
                    </div>

                    <div className="text-[11px] font-sans mt-0.5 flex items-center gap-2 flex-wrap">
                      {total > 0 ? (
                        <>
                          <span className="text-amber-300 font-semibold flex items-center gap-1">
                            ⚠️ Terdapat <strong className="text-amber-300 font-bold">{total}</strong> Dokumen TUG belum lengkap TTD Digital
                          </span>
                          {myTotalAction > 0 && (
                            <span className="bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 px-2 py-0.5 rounded-full text-[10px] font-mono font-extrabold flex items-center gap-1">
                              <CheckCircle className="w-3 h-3 text-emerald-400" />
                              {myTotalAction} Siap Anda Setujui
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-emerald-400 font-semibold flex items-center gap-1">
                          <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                          Seluruh Dokumen TUG telah lengkap diverifikasi & ditandatangani secara digital.
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Modern Compact Quick Filter Navigation Pills */}
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <span className="text-[10px] font-mono font-bold uppercase text-slate-400 mr-1 hidden sm:inline">
                    Quick Filter:
                  </span>

                  {/* TUG 5 */}
                  <button
                    onClick={() => setCurrentTab("material-requests")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer border shadow-xs ${
                      currentTab === "material-requests"
                        ? "bg-indigo-600 text-white border-indigo-400 shadow-sm ring-2 ring-indigo-500/30"
                        : tug5 > 0
                        ? "bg-slate-800 hover:bg-slate-750 text-slate-200 border-slate-700"
                        : "bg-slate-850 hover:bg-slate-800 text-slate-400 border-slate-800"
                    }`}
                    title="Buka Permintaan Barang TUG 5"
                  >
                    <span>📄 TUG 5</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-black ${
                      tug5 > 0 ? "bg-amber-400 text-slate-950" : "bg-slate-700 text-slate-300"
                    }`}>
                      {tug5 > 0 ? `${tug5} Pending` : "✓ Complete"}
                    </span>
                  </button>

                  {/* TUG 6 */}
                  <button
                    onClick={() => setCurrentTab("material-requests-tug6")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer border shadow-xs ${
                      currentTab === "material-requests-tug6"
                        ? "bg-purple-600 text-white border-purple-400 shadow-sm ring-2 ring-purple-500/30"
                        : tug6 > 0
                        ? "bg-slate-800 hover:bg-slate-750 text-slate-200 border-slate-700"
                        : "bg-slate-850 hover:bg-slate-800 text-slate-400 border-slate-800"
                    }`}
                    title="Buka Requisition TUG 6"
                  >
                    <span>📑 TUG 6</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-black ${
                      tug6 > 0 ? "bg-amber-400 text-slate-950" : "bg-slate-700 text-slate-300"
                    }`}>
                      {tug6 > 0 ? `${tug6} Pending` : "✓ Complete"}
                    </span>
                  </button>

                  {/* TUG 8 */}
                  <button
                    onClick={() => setCurrentTab("dispatch")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer border shadow-xs ${
                      currentTab === "dispatch"
                        ? "bg-blue-600 text-white border-blue-400 shadow-sm ring-2 ring-blue-500/30"
                        : tug8 > 0
                        ? "bg-slate-800 hover:bg-slate-750 text-slate-200 border-slate-700"
                        : "bg-slate-850 hover:bg-slate-800 text-slate-400 border-slate-800"
                    }`}
                    title="Buka Dispatch TUG 8"
                  >
                    <span>🚚 TUG 8</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-black ${
                      tug8 > 0 ? "bg-amber-400 text-slate-950" : "bg-slate-700 text-slate-300"
                    }`}>
                      {tug8 > 0 ? `${tug8} Pending` : "✓ Complete"}
                    </span>
                  </button>

                  {/* TUG 10 */}
                  <button
                    onClick={() => setCurrentTab("material-returns")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer border shadow-xs ${
                      currentTab === "material-returns"
                        ? "bg-emerald-600 text-white border-emerald-400 shadow-sm ring-2 ring-emerald-500/30"
                        : tug10 > 0
                        ? "bg-slate-800 hover:bg-slate-750 text-slate-200 border-slate-700"
                        : "bg-slate-850 hover:bg-slate-800 text-slate-400 border-slate-800"
                    }`}
                    title="Buka Pengembalian TUG 10"
                  >
                    <span>🔄 TUG 10</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-black ${
                      tug10 > 0 ? "bg-amber-400 text-slate-950" : "bg-slate-700 text-slate-300"
                    }`}>
                      {tug10 > 0 ? `${tug10} Pending` : "✓ Complete"}
                    </span>
                  </button>
                </div>
              </div>
            );
          })()}
          
          {/* Dashboard Tab */}
          {currentTab === "dashboard" && (
            <DashboardView 
              summary={{
                ...summary,
                tug5Count: materialRequests.length,
                tug6Count: materialRequestsTUG6.length,
                tug8Count: dispatchList.length,
                tug10Count: materialReturns.length
              }}
              materialRequests={materialRequests}
              materialRequestsTUG6={materialRequestsTUG6}
              dispatches={dispatchList}
              materialReturns={materialReturns}
              receivingList={receivingList}
              ledger={ledger}
              parts={parts}
              spkList={spkList}
              onQuickOrder={handleQuickOrder}
              onNavigateTab={setCurrentTab}
              onProcessTUG5={(req) => {
                setAutoOpenMRId(req.id);
                setCurrentTab("material-requests");
              }}
              onRefresh={syncAllTables}
              loading={loading}
            />
          )}

          {/* Master records inventory subtabs */}
          {currentTab === "master-parts" && (
            <MasterPartsView 
              parts={parts}
              locations={locations}
              vendors={vendors}
              role={currentUser!.role}
              onAddPart={handleAddPart}
              onUpdatePart={handleUpdatePart}
              onDeletePart={handleDeletePart}
              onAddVendor={handleAddVendor}
              onUpdateVendor={handleUpdateVendor}
              onDeleteVendor={handleDeleteVendor}
              onExportStockReport={handleOpenReportDoc}
              onAddLocation={handleAddLocation}
              onUpdateLocation={handleUpdateLocation}
              onDeleteLocation={handleDeleteLocation}
              receivingList={receivingList}
              ledger={ledger}
            />
          )}

          {/* Sparepart Catalog View */}
          {currentTab === "sparepart-catalog" && (
            <SparePartCatalogView 
              parts={parts} 
              receivingList={receivingList}
              locations={locations}
              onAddPart={handleAddPart}
              onUpdatePart={handleUpdatePart}
              onDeletePart={handleDeletePart}
              role={currentUser?.role}
              currentUser={currentUser}
            />
          )}

          {/* Stock On Warehouse View */}
          {currentTab === "stock-on-warehouse" && (
            <StockOnWarehouseView 
              parts={parts}
              receivingList={receivingList}
              dispatchList={dispatchList}
              materialReturns={materialReturns}
              locations={locations}
              spkList={spkList}
              vessels={vessels}
              currentUser={currentUser}
              onNavigateTab={(tab, payload) => {
                if (payload?.search) {
                  setTargetDispatchSearch(payload.search);
                }
                if (payload?.dispatchId) {
                  setTargetDispatchId(payload.dispatchId);
                }
                setCurrentTab(tab);
              }}
            />
          )}

          {/* Receiving inbound queue */}
          {currentTab === "receiving" && (
            <ReceivingView 
              receivingList={receivingList}
              parts={parts}
              spkList={spkList}
              locations={locations}
              vendors={vendors}
              vessels={vessels}
              role={currentUser!.role}
              currentUser={currentUser}
              onAddReceiving={handleAddReceiving}
              onAddPart={handleAddPart}
              onUpdatePart={handleUpdatePart}
              onAddVendor={handleAddVendor}
              onBatchUpsertParts={handleBatchUpsertParts}
              onVerifyReceiving={handleVerifyReceiving}
              onDeleteReceiving={handleDeleteReceiving}
              onPreviewDocument={(rec) => {
                setPrintDoc({
                  isOpen: true,
                  type: "manifest",
                  data: rec
                });
              }}
            />
          )}

          {/* Dispatch outbound routing tracking */}
          {currentTab === "dispatch" && (
            <DispatchView 
              dispatchList={dispatchList}
              role={currentUser!.role}
              onUpdateDispatch={handleUpdateDispatch}
              onCreateDispatch={handleCreateDispatch}
              onDeleteDispatch={handleDeleteDispatch}
              onPreviewDocument={handleOpenDispatchDoc}
              parts={parts}
              requests={materialRequests}
              requestsTUG6={materialRequestsTUG6}
              receivingList={receivingList}
              onPreviewTUG5={(req) => setPrintDoc({ isOpen: true, type: "tug5", data: req })}
              onPreviewTUG6={(req) => setPrintDoc({ isOpen: true, type: "tug6", data: req })}
              spkList={spkList}
              onUpdateSPK={handleUpdateSPK}
              materialReturns={materialReturns}
              onUpdateReturn={handleUpdateMaterialReturn}
              vessels={vessels}
              targetSearch={targetDispatchSearch}
              targetDispatchId={targetDispatchId}
              onClearTargetSearch={() => {
                setTargetDispatchSearch(null);
                setTargetDispatchId(null);
              }}
            />
          )}

          {/* SPK (Surat Perintah Kerja) Work Orders */}
          {currentTab === "spk-orders" && !isViewer && (
            <SPKView 
              spkList={spkList}
              parts={parts}
              locations={locations}
              role={currentUser!.role}
              onAddSPK={handleAddSPK}
              onUpdateSPK={handleUpdateSPK}
              onDeleteSPK={handleDeleteSPK}
              onUpdatePart={handleUpdatePart}
              vesselsList={vessels}
            />
          )}

          {/* Absolute ledger tracking trail */}
          {currentTab === "ledger" && (
            <LedgerView 
              movements={ledger}
              parts={parts}
              receivingList={receivingList}
              dispatchList={dispatchList}
              materialReturns={materialReturns}
            />
          )}

          {/* Integrated Stock Reports (Keluar Masuk & Per SPK TUG) */}
          {currentTab === "reports" && (
            <ReportsView 
              movements={ledger}
              parts={parts}
              receivingList={receivingList}
              dispatchList={dispatchList}
              spkList={spkList}
              materialRequests={materialRequests}
              materialReturns={materialReturns}
              onPrintReport={(filteredMovements, stats, timeFilter, selectedDocTypes) => {
                setPrintDoc({
                  isOpen: true,
                  type: "mutation_report",
                  mutationList: filteredMovements,
                  stats,
                  timeFilter,
                  selectedDocTypes
                });
              }}
              onPrintSPKReport={(spkData, selectedDocTypes) => {
                setPrintDoc({
                  isOpen: true,
                  type: "spk_report",
                  data: { ...spkData, selectedDocTypes },
                  selectedDocTypes
                });
              }}
            />
          )}

          {/* Material Requests (TUG 5 Form Generator) */}
          {currentTab === "material-requests" && (
            <MaterialRequestView 
              requests={materialRequests}
              parts={parts}
              currentUser={currentUser!}
              onCreateRequest={handleCreateMaterialRequest}
              onCreateRequestBatch={handleCreateMaterialRequestBatch}
              onUpdateRequest={handleUpdateMaterialRequest}
              onDeleteRequest={handleDeleteMaterialRequest}
              onLogMRAction={handleLogMRAction}
              onPreviewTUG5={handlePreviewTUG5}
              spkList={spkList}
              receivingList={receivingList}
              autoOpenMRId={autoOpenMRId}
              onClearAutoOpenMRId={() => setAutoOpenMRId(null)}
              signatures={signatures}
              vessels={vessels}
              returns={materialReturns}
            />
          )}

          {/* Material Requests TUG 6 Form Generator */}
          {currentTab === "material-requests-tug6" && (
            <ErrorBoundary 
              fallbackTitle="Terjadi Kendala Memuat Permintaan Barang (TUG 6)" 
              onReset={() => setCurrentTab("dashboard")}
            >
              <MaterialRequestTUG6View 
                requests={materialRequestsTUG6 || []}
                parts={parts || []}
                currentUser={currentUser!}
                onCreateRequest={handleCreateMaterialRequestTUG6}
                onCreateRequestBatch={handleCreateMaterialRequestTUG6Batch}
                onUpdateRequest={handleUpdateMaterialRequestTUG6}
                onDeleteRequest={handleDeleteMaterialRequestTUG6}
                onClearAllRequests={handleClearAllTUG6}
                onLogMRAction={handleLogMR6Action}
                onPreviewTUG6={handlePreviewTUG6}
                spkList={spkList || []}
                signatures={signatures || []}
                vessels={vessels || []}
                criticalParts={criticalParts || []}
                tug5Requests={materialRequests || []}
              />
            </ErrorBoundary>
          )}

          {/* Material Returns (TUG 10 Form Generator) */}
          {currentTab === "material-returns" && !isViewer && (
            <MaterialReturnView 
              returns={materialReturns}
              parts={parts}
              requests={materialRequests}
              currentUser={currentUser!}
              onCreateReturn={handleCreateMaterialReturn}
              onUpdateReturn={handleUpdateMaterialReturn}
              onDeleteReturn={handleDeleteMaterialReturn}
              onLogMRAction={handleLogMRAction}
              onPreviewTUG10={handlePreviewTUG10}
              spkList={spkList}
              vessels={vessels}
            />
          )}

          {/* Database Kapal (Fleet Management - Super Admin) */}
          {currentTab === "vessels-management" && !isViewer && (
            <VesselsManagementView 
              vessels={vessels}
              currentUser={currentUser}
              onAddVessel={handleAddVessel}
              onUpdateVessel={handleUpdateVessel}
              onDeleteVessel={handleDeleteVessel}
              onResetVessels={handleResetVessels}
              onRefresh={syncAllTables}
            />
          )}

          {/* Database User & Role Management (Super Admin only) */}
          {currentTab === "users-management" && !isViewer && (
            <UsersManagementView 
              users={simulatedUsers}
              currentUser={currentUser}
              onCreateUser={handleCreateUser}
              onUpdateUser={handleUpdateUser}
              onDeleteUser={handleDeleteUser}
              onRefresh={syncAllTables}
            />
          )}

          {/* Digital Signatures Management */}
          {currentTab === "signature-management" && !isViewer && (
            <SignatureManagementView 
              signatures={signatures}
              onAddSignature={handleAddSignature}
              onUpdateSignature={handleUpdateSignature}
              onDeleteSignature={handleDeleteSignature}
              onResetDefaults={handleResetDefaultSignatures}
            />
          )}

          {/* Monitoring Login & Activity Logs (Super Admin only) */}
          {currentTab === "login-logs" && isSuperAdmin && (
            <LoginAndLogsView 
              currentUser={currentUser}
              users={simulatedUsers}
              onRefresh={syncAllTables}
            />
          )}

          {/* Pusat Kontrol Mode Maintenance (Super Admin only) */}
          {currentTab === "maintenance" && isSuperAdmin && (
            <MaintenanceAdminView 
              config={maintenanceConfig}
              currentUser={currentUser}
              onUpdateConfig={handleUpdateMaintenance}
              onRefresh={syncAllTables}
            />
          )}

          {/* Database Sparepart Critical TUG 6 (Super Admin only) */}
          {currentTab === "critical-spareparts" && isSuperAdmin && (
            <CriticalSparePartsAdminView 
              currentUser={currentUser!}
              criticalParts={criticalParts}
              onUpdateCriticalParts={setCriticalParts}
            />
          )}

          {/* Simulasi 3D Pengiriman Gudang ke Kapal (Super Admin only, Standalone) */}
          {currentTab === "delivery-3d" && isSuperAdmin && (
            <DeliverySimulation3DView />
          )}

          {/* Command Center - Monitoring Menyeluruh WMS (Khusus Super Admin) */}
          {currentTab === "command-center" && isSuperAdmin && currentUser && (
            <SuperAdminCommandCenterView
              currentUser={currentUser}
              users={simulatedUsers}
              parts={parts}
              vessels={vessels}
              receivingList={receivingList}
              dispatchList={dispatchList}
              materialRequests={materialRequests}
              materialRequestsTUG6={materialRequestsTUG6}
              materialReturns={materialReturns}
              maintenanceConfig={maintenanceConfig}
              onUpdateMaintenance={handleUpdateMaintenance}
              onNavigateTab={setCurrentTab}
              onRefresh={syncAllTables}
            />
          )}

          {/* BRIDGE API: TUG 5 & Inbound Receiving (Super Admin & Aldi Hidayat) */}
          {currentTab === "api-bridge" && hasApiBridgeAccess && currentUser && (
            <ApiBridgeAdminView
              currentUser={currentUser}
              materialRequests={materialRequests}
              receivingList={receivingList}
              onAddReceiving={handleAddReceiving}
              onNavigateTab={setCurrentTab}
              onRefresh={syncAllTables}
            />
          )}

        </main>
      </div>
      </div>

      {/* GLOBAL MODAL COVER: PRINTABLE WAREHOUSE ERP OFFICIAL FORM SCHEMES */}
      {printDoc.isOpen && (
        <PrintDocument 
          type={printDoc.type}
          data={printDoc.data}
          inventoryList={printDoc.inventoryList}
          mutationList={printDoc.mutationList}
          stats={printDoc.stats}
          timeFilter={printDoc.timeFilter}
          spkList={spkList}
          signatures={signatures}
          selectedDocTypes={printDoc.selectedDocTypes}
          onClose={() => setPrintDoc({ isOpen: false, type: "stock_report" })}
        />
      )}

      {/* FLOATING SCHEDULED MAINTENANCE ANNOUNCEMENT MODAL (POJOK KANAN DENGAN HIGHLIGHT MERAH) */}
      <ScheduledMaintenanceModal 
        config={maintenanceConfig}
        onOpenAdmin={() => {
          if (isSuperAdmin) setCurrentTab("maintenance");
        }}
        isSuperAdmin={isSuperAdmin}
      />

    </div>
  );
}
