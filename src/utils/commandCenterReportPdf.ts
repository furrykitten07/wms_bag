/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from "jspdf";

export interface CommandCenterReportData {
  generatedBy: string;
  generatedAtWib: string;
  supabasePing: { ok: boolean; latencyMs: number };
  bridgePing: { ok: boolean; configured: boolean; latencyMs: number };
  maintenanceActive: boolean;
  maintenanceScheduleText?: string;
  onlineUsersCount: number;
  totalUsersCount: number;
  kpis: Array<{ label: string; value: string; note: string }>;
  sessions: Array<{
    name: string;
    role: string;
    statusLabel: string;
    activeMenu: string;
    lastSeenWib: string;
    loginsToday: number;
  }>;
  pendingReceivings: Array<{
    poNumber: string;
    date: string;
    itemCount: number;
  }>;
  lowStockParts: Array<{
    partName: string;
    stock: number;
    unit: string;
  }>;
  recentLogs: Array<{
    timeWib: string;
    category: string;
    action: string;
    operator: string;
    summary: string;
  }>;
}

export function downloadCommandCenterReportPdf(data: CommandCenterReportData): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 15;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 17;
  let y = 14;

  const ensureSpace = (need: number) => {
    if (y + need > bottomLimit) {
      doc.addPage();
      y = 16;
    }
  };

  const drawSection = (title: string) => {
    ensureSpace(16);
    y += 2;
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(marginX, y, contentWidth, 8, 1.5, 1.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.4);
    doc.setTextColor(255, 255, 255);
    doc.text(title, marginX + 3.5, y + 5.4);
    y += 10.8;
  };

  const drawTable = (headers: string[], widths: number[], rows: string[][]) => {
    ensureSpace(16);
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.rect(marginX, y, contentWidth, 6.8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(15, 23, 42);
    let cx = marginX;
    headers.forEach((h, i) => {
      doc.text(h, cx + 1.8, y + 4.7);
      cx += widths[i];
    });
    y += 6.8;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.4);
    rows.forEach((r, rIdx) => {
      const cellLines = r.map((c, cIdx) => doc.splitTextToSize(c || "-", widths[cIdx] - 3));
      const maxLines = Math.max(...cellLines.map((l) => l.length), 1);
      const rh = maxLines * 3.7 + 3.4;
      ensureSpace(rh + 2);

      if (rIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, rh, "F");
      }
      doc.setDrawColor(203, 213, 225);
      doc.rect(marginX, y, contentWidth, rh, "S");

      let rx = marginX;
      doc.setTextColor(30, 41, 59);
      cellLines.forEach((cl, cIdx) => {
        doc.text(cl, rx + 1.6, y + 4.4);
        rx += widths[cIdx];
      });
      y += rh;
    });
    y += 3.5;
  };

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(marginX, y, contentWidth, 28, 2.5, 2.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(56, 189, 248);
  doc.text("PT. PELAYARAN BAHTERA ADHIGUNA  |  MEMBER OF PLN ENERGI PRIMER INDONESIA", marginX + 4.5, y + 6.8);
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text("LAPORAN EKSEKUTIF COMMAND CENTER WMS", marginX + 4.5, y + 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Dicetak oleh: ${data.generatedBy}  |  Waktu: ${data.generatedAtWib} WIB`,
    marginX + 4.5,
    y + 22.5
  );
  y += 33;

  // 1. Server Health & Latency
  drawSection("1. KESEHATAN SERVER, LATENSI PING & STATUS SISTEM");
  const healthRows = [
    [
      "Database Supabase",
      data.supabasePing.ok ? "TERHUBUNG" : "TERPUTUS / LOKAL",
      `${data.supabasePing.latencyMs} ms`,
      data.supabasePing.latencyMs < 300 ? "Cepat" : data.supabasePing.latencyMs <= 800 ? "Sedang" : "Lambat"
    ],
    [
      "BRIDGE API Proxy (Vercel)",
      data.bridgePing.configured ? "API KEY AKTIF" : "CEK VERCEL ENV",
      `${data.bridgePing.latencyMs} ms`,
      data.bridgePing.ok ? "Responsif" : "Perlu Dicek"
    ],
    [
      "Mode Maintenance",
      data.maintenanceActive ? "SEDANG AKTIF" : "NONAKTIF (NORMAL)",
      "-",
      data.maintenanceScheduleText || "Tidak ada jadwal aktif"
    ],
    [
      "Kehadiran Pengguna Online",
      `${data.onlineUsersCount} dari ${data.totalUsersCount} akun`,
      "Heartbeat 2m",
      "Online presisi dalam 3 menit terakhir"
    ]
  ];
  drawTable(["Komponen", "Status", "Latensi", "Keterangan"], [46, 40, 26, 68], healthRows);

  // 2. KPI 8 Modul
  drawSection("2. RINGKASAN KPI SELURUH MODUL WMS");
  drawTable(
    ["Modul", "Total / Angka Utama", "Sorotan Operasional"],
    [54, 42, 84],
    data.kpis.map((k) => [k.label, k.value, k.note])
  );

  // 3. User Sessions
  drawSection("3. STATUS SESI LOGIN, LOGOUT & KEHADIRAN ONLINE PENGGUNA");
  drawTable(
    ["Nama Akun", "Status", "Menu Aktif", "Terakhir (WIB)", "Login"],
    [46, 30, 38, 48, 18],
    data.sessions.map((s) => [
      `${s.name}\n(${s.role})`,
      s.statusLabel,
      s.activeMenu || "-",
      s.lastSeenWib,
      `${s.loginsToday}x`
    ])
  );

  // 4. Antrean Operasional
  drawSection("4. RADAR ANTREAN PERHATIAN OPERASIONAL");
  const alertRows: string[][] = [];
  data.pendingReceivings.slice(0, 6).forEach((r) => {
    alertRows.push(["Receiving Pending", r.poNumber, `${r.itemCount} item | Tgl ${r.date} (Menunggu cek fisik & foto)`]);
  });
  data.lowStockParts.slice(0, 6).forEach((p) => {
    alertRows.push(["Stok Kritis", p.partName, `Sisa ${p.stock} ${p.unit} (Di bawah batas minimum)`]);
  });
  if (alertRows.length === 0) {
    alertRows.push(["Aman", "-", "Tidak ada antrean Receiving Pending maupun stok kritis."]);
  }
  drawTable(["Kategori", "Nomor / Nama Item", "Keterangan"], [34, 62, 84], alertRows);

  // 5. Recent 20 Audit Logs
  drawSection("5. 20 CATATAN LOG AKTIVITAS TERBARU (WIB)");
  const logRows =
    data.recentLogs.length > 0
      ? data.recentLogs.slice(0, 20).map((l) => [l.timeWib, l.category, l.action, l.operator, l.summary])
      : [["-", "-", "-", "-", "Belum ada catatan audit log."]];
  drawTable(["Waktu (WIB)", "Kategori", "Aksi", "Operator", "Ringkasan"], [34, 22, 32, 30, 62], logRows);

  // Footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Laporan Command Center Super Admin  |  WMS PT. Pelayaran Bahtera Adhiguna`,
      marginX,
      pageHeight - 7.5
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - marginX, pageHeight - 7.5, {
      align: "right"
    });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`LAPORAN_COMMAND_CENTER_WMS_PT_BAG_${stamp}.pdf`);
}
