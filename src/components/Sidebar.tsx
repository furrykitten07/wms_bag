/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { 
  BarChart2, 
  Layers, 
  BookOpen,
  MapPin, 
  Users, 
  TrendingUp, 
  Download, 
  FolderCheck, 
  Briefcase, 
  Truck, 
  FileText, 
  Bell, 
  UsersRound,
  ShieldCheck,
  FileSignature,
  Ship,
  Wrench,
  Activity,
  AlertOctagon,
  Warehouse,
  Eye,
  Box,
  Link2,
  Radar
} from "lucide-react";
import { UserRole, User } from "../types.js";
import { canAccessApiBridge } from "../utils/apiBridgeMapper.js";

interface SidebarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  currentUser: User;
  counts: {
    pendingApprovals: number;
    lowStock: number;
    activeDispatches: number;
  };
  isMaintenanceActive?: boolean;
}

export default function Sidebar({ 
  currentTab, 
  setCurrentTab, 
  currentUser, 
  counts,
  isMaintenanceActive
}: SidebarProps) {
  const isViewer = currentUser?.role === UserRole.VIEWER || currentUser?.username?.toLowerCase() === "viewer";
  const isSuperAdmin =
    currentUser?.role === UserRole.SUPER_ADMIN ||
    currentUser?.username?.toLowerCase() === "superadmin";
  const hasApiBridgeAccess = canAccessApiBridge(currentUser);
  return (
    <nav className="w-72 bg-slate-100 border-r border-slate-200 flex flex-col shrink-0 text-slate-750 font-sans selection:bg-blue-100 select-none">
      
      {/* Operations Navigation Blocks */}
      <div className="p-4 flex flex-col gap-1 overflow-y-auto flex-1">
        <div className="text-[10px] font-bold text-slate-400 uppercase px-2 mb-2 tracking-widest font-display">
          Operations
        </div>

        <button
          onClick={() => setCurrentTab("dashboard")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "dashboard" 
              ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <BarChart2 className={`w-4 h-4 ${currentTab === "dashboard" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
            <span>HQ Dashboard</span>
          </div>
        </button>

        <button
          onClick={() => setCurrentTab("master-parts")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "master-parts" 
              ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Layers className={`w-4 h-4 ${currentTab === "master-parts" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
            <span>Spare Part Master</span>
          </div>
          {counts.lowStock > 0 && (
            <span className="bg-red-100 text-red-700 px-1.5 py-0.5 rounded text-[9px] font-black leading-none font-mono">
              {counts.lowStock}
            </span>
          )}
        </button>

        <button
          onClick={() => setCurrentTab("sparepart-catalog")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "sparepart-catalog" 
              ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <BookOpen className={`w-4 h-4 ${currentTab === "sparepart-catalog" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
            <span>Catalog Sparepart</span>
          </div>
          <span className="bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded text-[9px] font-black leading-none font-mono">
            NEW
          </span>
        </button>

        <button
          onClick={() => setCurrentTab("stock-on-warehouse")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "stock-on-warehouse" 
              ? "bg-white text-emerald-700 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Warehouse className={`w-4 h-4 ${currentTab === "stock-on-warehouse" ? "text-emerald-600" : "text-slate-400"} shrink-0`} />
            <span>Stock On Warehouse</span>
          </div>
          <span className="bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded text-[9px] font-black leading-none font-mono">
            LIVE
          </span>
        </button>

        <button
          onClick={() => setCurrentTab("ledger")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "ledger" 
              ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <TrendingUp className={`w-4 h-4 ${currentTab === "ledger" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
            <span>Stock Ledger Trail</span>
          </div>
        </button>

        {/* LOGISTICS FLOW SECTION */}
        <div className="text-[10px] font-bold text-slate-400 uppercase px-2 mt-4 mb-2 tracking-widest font-display">
          Logistics Flow
        </div>

        <button
          onClick={() => setCurrentTab("material-requests")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "material-requests" 
              ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <FileText className={`w-4 h-4 ${currentTab === "material-requests" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
            <span className="truncate">Permintaan Barang</span>
          </div>
          <span className={`px-2 py-0.5 rounded text-[8px] font-mono font-bold uppercase shrink-0 tracking-wider ${
            currentTab === "material-requests" 
              ? "bg-blue-100 text-blue-800 border border-blue-200/40" 
              : "bg-slate-200 text-slate-500"
          }`}>
            TUG 5
          </span>
        </button>

        <button
          onClick={() => setCurrentTab("material-requests-tug6")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "material-requests-tug6" 
              ? "bg-white text-indigo-600 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <FileText className={`w-4 h-4 ${currentTab === "material-requests-tug6" ? "text-indigo-500" : "text-slate-400"} shrink-0`} />
            <span className="truncate">Permintaan Barang</span>
          </div>
          <span className={`px-2 py-0.5 rounded text-[8px] font-mono font-bold uppercase shrink-0 tracking-wider ${
            currentTab === "material-requests-tug6" 
              ? "bg-indigo-100 text-indigo-800 border border-indigo-200/40" 
              : "bg-slate-200 text-slate-500"
          }`}>
            TUG 6
          </span>
        </button>

        <button
          onClick={() => setCurrentTab("receiving")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "receiving" 
              ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Briefcase className={`w-4 h-4 ${currentTab === "receiving" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
            <span>Receiving (Inbound)</span>
          </div>
        </button>

        <button
          onClick={() => setCurrentTab("dispatch")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "dispatch" 
              ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Truck className={`w-4 h-4 ${currentTab === "dispatch" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
            <span>Dispatch (Outbound)</span>
          </div>
          {counts.activeDispatches > 0 && (
            <span className="bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded text-[9px] font-black leading-none font-mono">
              {counts.activeDispatches}
            </span>
          )}
        </button>

        {!isViewer && (
          <button
            onClick={() => setCurrentTab("material-returns")}
            className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
              currentTab === "material-returns" 
                ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
                : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <FileText className={`w-4 h-4 ${currentTab === "material-returns" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
              <span className="truncate">Pengembalian Barang</span>
            </div>
            <span className={`px-2 py-0.5 rounded text-[8px] font-mono font-bold uppercase shrink-0 tracking-wider ${
              currentTab === "material-returns" 
                ? "bg-blue-100 text-blue-800 border border-blue-200/40" 
                : "bg-slate-200 text-slate-500"
            }`}>
              TUG 10
            </span>
          </button>
        )}

        {/* REQUISITION & DOCUMENTS */}
        <div className="text-[10px] font-bold text-slate-400 uppercase px-2 mt-4 mb-2 tracking-widest font-display">
          Documents &amp; Reports
        </div>

        {!isViewer && (
          <button
            onClick={() => setCurrentTab("spk-orders")}
            className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
              currentTab === "spk-orders" 
                ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
                : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <FileText className={`w-4 h-4 ${currentTab === "spk-orders" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
              <span>SPK</span>
            </div>
          </button>
        )}

        <button
          onClick={() => setCurrentTab("reports")}
          className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
            currentTab === "reports" 
              ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
              : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Download className={`w-4 h-4 ${currentTab === "reports" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
            <span>Laporan Keluar Masuk</span>
          </div>
        </button>

        {/* ADMINISTRATION (DATABASE USER & ROLE, DIGITAL SIGNATURES) */}
        {!isViewer && (
          <>
            <div className="text-[10px] font-bold text-slate-400 uppercase px-2 mt-4 mb-2 tracking-widest font-display">
              Administration
            </div>

            <button
              onClick={() => setCurrentTab("vessels-management")}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
                currentTab === "vessels-management" 
                  ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
                  : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Ship className={`w-4 h-4 ${currentTab === "vessels-management" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
                <span>Database Kapal</span>
              </div>
            </button>

            <button
              onClick={() => setCurrentTab("users-management")}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
                currentTab === "users-management" 
                  ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
                  : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <UsersRound className={`w-4 h-4 ${currentTab === "users-management" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
                <span>Database User & Role</span>
              </div>
            </button>

            <button
              onClick={() => setCurrentTab("signature-management")}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
                currentTab === "signature-management" 
                  ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
                  : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <FileSignature className={`w-4 h-4 ${currentTab === "signature-management" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
                <span>Tanda Tangan Digital</span>
              </div>
            </button>
          </>
        )}

        {/* Viewer Mode Card */}
        {isViewer && (
          <div className="mx-1 mt-6 p-3 bg-amber-50/90 border border-amber-200/80 rounded-xl text-amber-900 text-[11px] leading-relaxed shadow-xs">
            <div className="flex items-center gap-1.5 font-bold text-[10px] uppercase font-mono tracking-wider text-amber-900 mb-1">
              <Eye className="w-3.5 h-3.5 text-amber-700" />
              <span>Akses: Viewer / Read-Only</span>
            </div>
            <p className="text-[10px] text-amber-800">
              Hak akses khusus melihat sistem dan mengunduh laporan (TUG 5, TUG 6, Inbound, Outbound, Master, dan Laporan Keluar Masuk).
            </p>
          </div>
        )}

        {/* Akses BRIDGE API: Super Admin & Aldi Hidayat */}
        {hasApiBridgeAccess && (
          <button
            onClick={() => setCurrentTab("api-bridge")}
            className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 cursor-pointer ${
              currentTab === "api-bridge"
                ? "bg-indigo-600 text-white border border-indigo-700 shadow-xs font-bold"
                : "text-indigo-800 bg-indigo-50/70 hover:bg-indigo-100/80 border border-indigo-200/70"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Link2 className={`w-4 h-4 ${currentTab === "api-bridge" ? "text-white" : "text-indigo-600"} shrink-0`} />
              <span>BRIDGE API</span>
            </div>
            <span className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-black uppercase ${
              currentTab === "api-bridge"
                ? "bg-white/20 text-white"
                : "bg-indigo-600 text-white"
            }`}>
              API
            </span>
          </button>
        )}

        {/* Khusus Role Super Admin: Command Center, Simulasi 3D, Critical Spare Parts, Login & Activity Logs & Mode Maintenance */}
        {isSuperAdmin && (
          <>
            <button
              onClick={() => setCurrentTab("command-center")}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 cursor-pointer ${
                currentTab === "command-center"
                  ? "bg-slate-900 text-emerald-300 border border-slate-800 shadow-xs font-bold"
                  : "text-slate-800 bg-emerald-50/80 hover:bg-emerald-100/80 border border-emerald-200/80"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Radar className={`w-4 h-4 ${currentTab === "command-center" ? "text-emerald-400" : "text-emerald-600"} shrink-0`} />
                <span>Command Center</span>
              </div>
              <span className="bg-emerald-600 text-white px-1.5 py-0.5 rounded text-[8.5px] font-mono font-black uppercase">
                ALL
              </span>
            </button>

            <button
              onClick={() => setCurrentTab("delivery-3d")}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 cursor-pointer ${
                currentTab === "delivery-3d"
                  ? "bg-slate-900 text-sky-300 border border-slate-800 shadow-xs font-bold"
                  : "text-slate-700 bg-sky-50/70 hover:bg-sky-100/80 border border-sky-200/70"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Box className={`w-4 h-4 ${currentTab === "delivery-3d" ? "text-sky-400" : "text-sky-600"} shrink-0`} />
                <span>Simulasi Pengiriman 3D</span>
              </div>
              <span className="bg-sky-600 text-white px-1.5 py-0.5 rounded text-[8.5px] font-mono font-black uppercase">
                3D SIM
              </span>
            </button>

            <button
              onClick={() => setCurrentTab("critical-spareparts")}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
                currentTab === "critical-spareparts" 
                  ? "bg-white text-rose-600 border border-slate-200 shadow-xs font-bold" 
                  : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <AlertOctagon className={`w-4 h-4 ${currentTab === "critical-spareparts" ? "text-rose-500" : "text-slate-400"} shrink-0`} />
                <span>Critical Spare Parts TUG 6</span>
              </div>
              <span className="bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold uppercase">
                CRITICAL
              </span>
            </button>

            <button
              onClick={() => setCurrentTab("login-logs")}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
                currentTab === "login-logs" 
                  ? "bg-white text-blue-600 border border-slate-200 shadow-xs font-bold" 
                  : "text-slate-650 hover:bg-slate-200/70 hover:text-slate-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Activity className={`w-4 h-4 ${currentTab === "login-logs" ? "text-blue-500" : "text-slate-400"} shrink-0`} />
                <span>Login &amp; Logs Audit</span>
              </div>
              <span className="bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold uppercase">
                AUDIT
              </span>
            </button>

            <button
              onClick={() => setCurrentTab("maintenance")}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold tracking-tight transition-all duration-150 ${
                currentTab === "maintenance" 
                  ? "bg-amber-500 text-white shadow-xs font-bold" 
                  : isMaintenanceActive
                  ? "text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 font-bold"
                  : "text-amber-800 bg-amber-50/60 hover:bg-amber-100/70 border border-amber-200/60"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Wrench className={`w-4 h-4 ${currentTab === "maintenance" ? "text-white" : isMaintenanceActive ? "text-rose-600 animate-pulse" : "text-amber-600"} shrink-0`} />
                <span>Mode Maintenance</span>
              </div>
              {isMaintenanceActive ? (
                <span className="bg-rose-600 text-white px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase font-mono animate-pulse">
                  AKTIF
                </span>
              ) : (
                <span className="bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded text-[8.5px] font-bold uppercase font-mono">
                  OFF
                </span>
              )}
            </button>
          </>
        )}
      </div>
    </nav>
  );
}
