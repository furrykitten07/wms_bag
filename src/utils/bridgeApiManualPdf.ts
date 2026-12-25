/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from "jspdf";

export const BRIDGE_API_MANUAL_FILENAME =
  "MANUAL_BOOK_BRIDGE_API_WMS_PT_BAG.pdf";

type RGB = [number, number, number];

export function createBridgeApiManualPdfDoc(): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4"
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210
  const pageHeight = doc.internal.pageSize.getHeight(); // 297
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2; // 178
  const bottomLimit = pageHeight - 18;

  let y = 15;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 17;
    }
  };

  // -------------------------------------------------------------------------
  // LOW-LEVEL VECTOR HELPERS FOR FLOWCHARTS & UI MOCKUPS
  // -------------------------------------------------------------------------
  const drawFlowBox = (
    x: number,
    by: number,
    w: number,
    h: number,
    title: string,
    subtitle: string,
    fill: RGB,
    stroke: RGB,
    titleColor: RGB = [15, 23, 42],
    subColor: RGB = [71, 85, 105]
  ) => {
    doc.setFillColor(fill[0], fill[1], fill[2]);
    doc.setDrawColor(stroke[0], stroke[1], stroke[2]);
    doc.setLineWidth(0.45);
    doc.roundedRect(x, by, w, h, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(titleColor[0], titleColor[1], titleColor[2]);
    const tLines = doc.splitTextToSize(title, w - 4);
    if (subtitle) {
      doc.text(tLines, x + w / 2, by + 4.8, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.9);
      doc.setTextColor(subColor[0], subColor[1], subColor[2]);
      const sLines = doc.splitTextToSize(subtitle, w - 4);
      doc.text(sLines, x + w / 2, by + 4.8 + tLines.length * 3.4, {
        align: "center"
      });
    } else {
      const startY = by + h / 2 - ((tLines.length - 1) * 3.4) / 2 + 1.2;
      doc.text(tLines, x + w / 2, startY, { align: "center" });
    }
  };

  const drawArrowDown = (x: number, y1: number, y2: number, color: RGB = [100, 116, 139]) => {
    doc.setDrawColor(color[0], color[1], color[2]);
    doc.setFillColor(color[0], color[1], color[2]);
    doc.setLineWidth(0.45);
    doc.line(x, y1, x, y2 - 1.5);
    doc.triangle(x, y2, x - 1.3, y2 - 2.2, x + 1.3, y2 - 2.2, "F");
  };

  const drawArrowRight = (x1: number, x2: number, ay: number, color: RGB = [100, 116, 139]) => {
    doc.setDrawColor(color[0], color[1], color[2]);
    doc.setFillColor(color[0], color[1], color[2]);
    doc.setLineWidth(0.45);
    doc.line(x1, ay, x2 - 1.5, ay);
    doc.triangle(x2, ay, x2 - 2.2, ay - 1.3, x2 - 2.2, ay + 1.3, "F");
  };

  const drawArrowLeft = (x1: number, x2: number, ay: number, color: RGB = [100, 116, 139]) => {
    doc.setDrawColor(color[0], color[1], color[2]);
    doc.setFillColor(color[0], color[1], color[2]);
    doc.setLineWidth(0.45);
    doc.line(x1, ay, x2 + 1.5, ay);
    doc.triangle(x2, ay, x2 + 2.2, ay - 1.3, x2 + 2.2, ay + 1.3, "F");
  };

  const drawPin = (x: number, py: number, label: string, fill: RGB = [225, 29, 72]) => {
    doc.setFillColor(fill[0], fill[1], fill[2]);
    doc.circle(x, py, 2.4, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.6);
    doc.setTextColor(255, 255, 255);
    doc.text(label, x, py + 0.9, { align: "center" });
  };

  const drawBadge = (
    x: number,
    by: number,
    text: string,
    fill: RGB,
    textColor: RGB
  ): number => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.3);
    const tw = doc.getTextWidth(text);
    const bw = tw + 4.4;
    doc.setFillColor(fill[0], fill[1], fill[2]);
    doc.roundedRect(x, by, bw, 4.4, 1.8, 1.8, "F");
    doc.setTextColor(textColor[0], textColor[1], textColor[2]);
    doc.text(text, x + bw / 2, by + 3.1, { align: "center" });
    return bw;
  };

  // -------------------------------------------------------------------------
  // TYPOGRAPHY & LAYOUT HELPERS
  // -------------------------------------------------------------------------
  const drawSectionHeading = (numLabel: string, title: string) => {
    ensureSpace(18);
    y += 2.5;
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(marginX, y, contentWidth, 8.8, 1.8, 1.8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.2);
    doc.setTextColor(255, 255, 255);
    doc.text(`${numLabel}  ${title}`, marginX + 3.5, y + 6);
    y += 12;
  };

  const drawSubHeading = (title: string) => {
    ensureSpace(22);
    y += 1;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.6);
    doc.setTextColor(30, 58, 138);
    doc.text(title, marginX, y);
    y += 5.2;
  };

  const drawParagraph = (text: string, indentMm = 0) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(text, contentWidth - indentMm);
    const lineHeight = 4.5;
    ensureSpace(lines.length * lineHeight + 2);
    doc.text(lines, marginX + indentMm, y);
    y += lines.length * lineHeight + 2;
  };

  const drawBullet = (label: string, body: string) => {
    doc.setFontSize(8.9);
    const sep = label.endsWith("?") ? " " : ": ";
    const bulletText = label ? `${label}${sep}${body}` : body;
    const lines = doc.splitTextToSize(bulletText, contentWidth - 6);
    const lineHeight = 4.4;
    ensureSpace(lines.length * lineHeight + 2);

    doc.setFillColor(37, 99, 235);
    doc.circle(marginX + 2, y - 1.3, 0.9, "F");
    doc.setFont("helvetica", "normal");
    doc.setTextColor(30, 41, 59);
    doc.text(lines, marginX + 5.5, y);
    y += lines.length * lineHeight + 1.6;
  };

  const drawCalloutBox = (
    title: string,
    linesText: string[],
    theme: "info" | "amber" | "green"
  ) => {
    const wrapped: string[] = [];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.6);
    for (const ln of linesText) {
      wrapped.push(...doc.splitTextToSize(ln, contentWidth - 8));
    }
    const boxHeight = 9 + wrapped.length * 4.3 + 2.8;
    ensureSpace(boxHeight + 3);

    if (theme === "amber") {
      doc.setFillColor(255, 251, 235);
      doc.setDrawColor(245, 158, 11);
    } else if (theme === "green") {
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(16, 185, 129);
    } else {
      doc.setFillColor(239, 246, 255);
      doc.setDrawColor(59, 130, 246);
    }
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, y, contentWidth, boxHeight, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    if (theme === "amber") doc.setTextColor(146, 64, 14);
    else if (theme === "green") doc.setTextColor(6, 95, 70);
    else doc.setTextColor(30, 64, 175);
    doc.text(title, marginX + 4, y + 5.8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.6);
    doc.setTextColor(30, 41, 59);
    doc.text(wrapped, marginX + 4, y + 10.8);
    y += boxHeight + 3.2;
  };

  const drawSimpleTable = (
    headers: string[],
    colWidths: number[],
    rows: string[][]
  ) => {
    const rowPadding = 2;
    const headerHeight = 7.2;
    ensureSpace(headerHeight + 14);

    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.rect(marginX, y, contentWidth, headerHeight, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    let cx = marginX;
    headers.forEach((h, i) => {
      doc.text(h, cx + 2, y + 4.9);
      cx += colWidths[i];
    });
    y += headerHeight;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.9);
    rows.forEach((row, rIdx) => {
      const cellLines = row.map((cell, cIdx) =>
        doc.splitTextToSize(cell, colWidths[cIdx] - 3.5)
      );
      const maxLines = Math.max(...cellLines.map((cl) => cl.length), 1);
      const rowHeight = maxLines * 4 + rowPadding * 2;
      ensureSpace(rowHeight + 2);

      if (rIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, rowHeight, "F");
      }
      doc.setDrawColor(203, 213, 225);
      doc.rect(marginX, y, contentWidth, rowHeight, "S");

      let rx = marginX;
      doc.setTextColor(30, 41, 59);
      cellLines.forEach((cl, cIdx) => {
        doc.text(cl, rx + 1.8, y + rowPadding + 3);
        rx += colWidths[cIdx];
      });
      y += rowHeight;
    });
    y += 3.5;
  };

  // =========================================================================
  // VISUAL DIAGRAM 1: FLOWCHART ALUR UTAMA BRIDGE API
  // =========================================================================
  const drawMainFlowchart = () => {
    const boxH = 92;
    ensureSpace(boxH + 4);

    // Outer frame
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, y, contentWidth, boxH, 2.5, 2.5, "FD");

    // Frame Title
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      "FLOWCHART 1: ALUR UTAMA BRIDGE API (JALUR TUG 5 & JALUR RECEIVING INBOUND)",
      marginX + contentWidth / 2,
      y + 5.5,
      { align: "center" }
    );

    const topRowY = y + 9.5;
    const stepW = 50;
    const stepH = 14;
    const gap = 8;
    const startX = marginX + (contentWidth - (stepW * 3 + gap * 2)) / 2;

    // Top row: 3 horizontal steps
    drawFlowBox(
      startX,
      topRowY,
      stepW,
      stepH,
      "1. Buka Menu BRIDGE API",
      "Login Super Admin / Aldi",
      [238, 242, 255],
      [99, 102, 241],
      [49, 46, 129]
    );
    drawArrowRight(startX + stepW, startX + stepW + gap, topRowY + stepH / 2);

    drawFlowBox(
      startX + stepW + gap,
      topRowY,
      stepW,
      stepH,
      "2. Tarik Pratinjau det_spk",
      "Pilih Bulan/Tgl atau Terbaru",
      [238, 242, 255],
      [99, 102, 241],
      [49, 46, 129]
    );
    drawArrowRight(
      startX + stepW * 2 + gap,
      startX + stepW * 2 + gap * 2,
      topRowY + stepH / 2
    );

    drawFlowBox(
      startX + stepW * 2 + gap * 2,
      topRowY,
      stepW,
      stepH,
      "3. Klik View Isi & Pilah",
      "Cek barang, lepas baris jasa",
      [254, 249, 195],
      [202, 138, 4],
      [113, 63, 18]
    );

    // Split connector down from step 3 to center junction, then split left (TUG 5) and right (Receiving)
    const midX = marginX + contentWidth / 2;
    const leftBranchX = marginX + 44;
    const rightBranchX = marginX + contentWidth - 44;
    const splitY = topRowY + stepH + 6;

    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.45);
    // From bottom of step 3 (center) down to splitY - 2, left to midX, then split to left & right
    const step3CenterX = startX + stepW * 2 + gap * 2 + stepW / 2;
    doc.line(step3CenterX, topRowY + stepH, step3CenterX, splitY);
    doc.line(leftBranchX, splitY, step3CenterX, splitY);
    drawArrowDown(leftBranchX, splitY, splitY + 6.5, [5, 150, 105]);
    drawArrowDown(rightBranchX, splitY, splitY + 6.5, [2, 132, 199]);

    // Branch Pill Labels
    drawBadge(leftBranchX - 20, splitY - 2.3, "JALUR A: KE TUG 5", [209, 250, 229], [6, 95, 70]);
    drawBadge(
      rightBranchX - 24,
      splitY - 2.3,
      "JALUR B: KE RECEIVING",
      [224, 242, 254],
      [7, 89, 133]
    );

    const b1Y = splitY + 7;
    const branchW = 74;
    const bH = 13.5;

    // LEFT LANE: TUG 5
    drawFlowBox(
      leftBranchX - branchW / 2,
      b1Y,
      branchW,
      bH,
      "Klik Masukkan ke TUG 5",
      "Cek ulang anti duplikat 2 lapis Supabase",
      [236, 253, 245],
      [16, 185, 129],
      [6, 95, 70]
    );
    drawArrowDown(leftBranchX, b1Y + bH, b1Y + bH + 5, [5, 150, 105]);

    drawFlowBox(
      leftBranchX - branchW / 2,
      b1Y + bH + 5,
      branchW,
      bH,
      "Dokumen TUG 5 Terbit",
      "Nomor TUG5-2026-xxx otomatis terbentuk",
      [236, 253, 245],
      [16, 185, 129],
      [6, 95, 70]
    );
    drawArrowDown(leftBranchX, b1Y + bH * 2 + 5, b1Y + bH * 2 + 10, [5, 150, 105]);

    drawFlowBox(
      leftBranchX - branchW / 2,
      b1Y + bH * 2 + 10,
      branchW,
      bH,
      "Proses TTD & Cetak TUG 5",
      "Aldi / Alfin / Emir / Sumbono + TUG 6",
      [209, 250, 229],
      [5, 150, 105],
      [6, 78, 59]
    );

    // RIGHT LANE: RECEIVING INBOUND
    drawFlowBox(
      rightBranchX - branchW / 2,
      b1Y,
      branchW,
      bH,
      "Klik Masukkan ke Receiving Pending",
      "Penuh / Parsial + Auto Barcode Spare Part",
      [240, 249, 255],
      [14, 165, 233],
      [7, 89, 133]
    );
    drawArrowDown(rightBranchX, b1Y + bH, b1Y + bH + 5, [2, 132, 199]);

    drawFlowBox(
      rightBranchX - branchW / 2,
      b1Y + bH + 5,
      branchW,
      bH,
      "Cek Fisik & Unggah Foto di Receiving",
      "Validasi qty aktual lalu klik Verifikasi Accepted",
      [255, 251, 235],
      [245, 158, 11],
      [146, 64, 14]
    );
    drawArrowDown(rightBranchX, b1Y + bH * 2 + 5, b1Y + bH * 2 + 10, [2, 132, 199]);

    drawFlowBox(
      rightBranchX - branchW / 2,
      b1Y + bH * 2 + 10,
      branchW,
      bH,
      "Masuk Stock on Warehouse",
      "Siap disambungkan ke TUG 5 & Dispatch TUG 8",
      [224, 242, 254],
      [2, 132, 199],
      [12, 74, 110]
    );

    // Subtle center divider line
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(midX, b1Y + 2, midX, b1Y + bH * 3 + 8);

    y += boxH + 4;
  };

  // =========================================================================
  // VISUAL DIAGRAM 2: MOCKUP ANTARMUKA KARTU SPK & BILAH AKSI LANGKAH 4
  // =========================================================================
  const drawSpkCardMockup = () => {
    const mockH = 74;
    ensureSpace(mockH + 4);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, y, contentWidth, mockH, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      "GAMBAR 1: ILUSTRASI KARTU SPK & DUA TOMBOL TUJUAN PADA LAYAR BRIDGE API",
      marginX + contentWidth / 2,
      y + 5.5,
      { align: "center" }
    );

    const cardX = marginX + 5;
    const cardW = contentWidth - 10;
    const cardY = y + 9.5;

    // Mock SPK Card
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.roundedRect(cardX, cardY, cardW, 20.5, 2, 2, "FD");

    // Checkbox (Pin 1)
    doc.setFillColor(16, 185, 129);
    doc.roundedRect(cardX + 3.5, cardY + 5, 4.2, 4.2, 0.8, 0.8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    doc.text("v", cardX + 5.6, cardY + 8.1, { align: "center" });
    drawPin(cardX + 2, cardY + 2, "1");

    // SPK Title line
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text("0125.SPBJ/BA.301/2026", cardX + 10.5, cardY + 7.2);
    doc.setTextColor(29, 78, 216);
    doc.text("MV. MARTHA BARUNA", cardX + 49, cardY + 7.2);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text("2026-12-20  |  3/3 item  |  Rp 18.450.000", cardX + 10.5, cardY + 12.2);
    doc.text("Pengadaan Spare Part Engine Room  |  Vendor: PT. Marine Diesel Supply", cardX + 10.5, cardY + 16.8);

    // Status Badges (Pin 2 & 3)
    const b1x = cardX + 86;
    const b1w = drawBadge(b1x, cardY + 3.8, "ADA DI TUG 5", [226, 232, 240], [51, 65, 85]);
    drawPin(b1x + b1w / 2, cardY + 1.2, "2");

    const b2x = b1x + b1w + 2;
    const b2w = drawBadge(
      b2x,
      cardY + 3.8,
      "PARSIAL RECEIVING (80/130, SISA 50)",
      [254, 243, 199],
      [146, 64, 14]
    );
    drawPin(b2x + b2w / 2, cardY + 1.2, "3");

    // View Isi Button (Pin 4)
    const btnVx = cardX + cardW - 22;
    doc.setFillColor(79, 70, 229);
    doc.roundedRect(btnVx, cardY + 11.5, 19, 6.2, 1.4, 1.4, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    doc.text("View Isi", btnVx + 9.5, cardY + 15.6, { align: "center" });
    drawPin(btnVx + 19, cardY + 11, "4");

    // Step 4 Dark Action Bar Mockup (Pin 5)
    const barY = cardY + 23.5;
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(cardX, barY, cardW, 14.5, 2, 2, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(125, 211, 252);
    doc.text("Langkah 4: Pilih Tujuan Data Terpilih", cardX + 4, barY + 5.6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(203, 213, 225);
    doc.text("Siap ke TUG 5: 0 SPK  |  Siap ke Receiving Pending: 1 SPK (2 item, 50 qty)", cardX + 4, barY + 10.8);

    // Blue Receiving Button
    doc.setFillColor(14, 165, 233);
    doc.roundedRect(cardX + cardW - 76, barY + 3.5, 42, 7.6, 1.6, 1.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(15, 23, 42);
    doc.text("Masukkan ke Receiving Pending", cardX + cardW - 55, barY + 8.3, {
      align: "center"
    });

    // Emerald TUG 5 Button
    doc.setFillColor(16, 185, 129);
    doc.roundedRect(cardX + cardW - 32, barY + 3.5, 28, 7.6, 1.6, 1.6, "F");
    doc.setTextColor(15, 23, 42);
    doc.text("Masukkan ke TUG 5", cardX + cardW - 18, barY + 8.3, {
      align: "center"
    });
    drawPin(cardX + cardW - 34, barY + 1.5, "5");

    // Numbered Legend at bottom of frame
    const legY = barY + 18.8;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(30, 41, 59);
    doc.text(
      "[1] Centang SPK    [2] Lencana Status TUG 5    [3] Lencana Status Receiving (Belum / Parsial / Lengkap)",
      cardX + 1,
      legY
    );
    doc.text(
      "[4] Tombol View Isi untuk cek item & ubah qty parsial    [5] Dua tombol tujuan: Receiving Pending (biru) atau TUG 5 (hijau)",
      cardX + 1,
      legY + 4.4
    );

    y += mockH + 4;
  };

  // =========================================================================
  // VISUAL DIAGRAM 3: FLOWCHART KEPUTUSAN PARSIAL BERTAHAP
  // =========================================================================
  const drawPartialDecisionFlowchart = () => {
    const boxH = 92;
    ensureSpace(boxH + 4);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, y, contentWidth, boxH, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      "FLOWCHART 2: ALUR KEPUTUSAN KEDATANGAN PENUH VS PARSIAL BERTAHAP",
      marginX + contentWidth / 2,
      y + 5.5,
      { align: "center" }
    );

    const midX = marginX + contentWidth / 2;
    const topY = y + 9;

    // Start box
    drawFlowBox(
      midX - 38,
      topY,
      76,
      10.5,
      "Barang Fisik Tiba di Gudang -> Buka View Isi SPK",
      "",
      [238, 242, 255],
      [99, 102, 241],
      [49, 46, 129]
    );
    drawArrowDown(midX, topY + 10.5, topY + 15);

    // Decision Diamond
    const dCy = topY + 23.5;
    const dRx = 28;
    const dRy = 8.5;
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.45);
    doc.lines(
      [
        [dRx, dRy],
        [-dRx, dRy],
        [-dRx, -dRy],
        [dRx, -dRy]
      ],
      midX,
      dCy - dRy,
      [1, 1],
      "FD",
      true
    );
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(146, 64, 14);
    doc.text("Apakah Barang Datang", midX, dCy - 1, { align: "center" });
    doc.text("100% Lengkap?", midX, dCy + 2.8, { align: "center" });

    // Left Branch: YA (Penuh)
    const leftX = marginX + 35;
    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(0.45);
    doc.line(midX - dRx, dCy, leftX, dCy);
    drawArrowDown(leftX, dCy, dCy + 11.5, [5, 150, 105]);
    drawBadge(leftX + 8, dCy - 2.3, "YA (LENGKAP)", [209, 250, 229], [6, 95, 70]);

    const colW = 62;
    const c1Y = dCy + 12;
    drawFlowBox(
      leftX - colW / 2,
      c1Y,
      colW,
      13.5,
      "Biarkan Qty Default (100%)",
      "Klik Masukkan ke Receiving Pending",
      [236, 253, 245],
      [16, 185, 129],
      [6, 95, 70]
    );
    drawArrowDown(leftX, c1Y + 13.5, c1Y + 19, [5, 150, 105]);

    drawFlowBox(
      leftX - colW / 2,
      c1Y + 19,
      colW,
      13.5,
      "Cek Fisik & Foto di Receiving",
      "Klik Verifikasi -> Status Accepted",
      [236, 253, 245],
      [16, 185, 129],
      [6, 95, 70]
    );
    drawArrowDown(leftX, c1Y + 32.5, c1Y + 37.5, [5, 150, 105]);

    drawFlowBox(
      leftX - colW / 2,
      c1Y + 37.5,
      colW,
      11.5,
      "SELESAI: LENGKAP DI RECEIVING",
      "SPK terkunci anti duplikat",
      [204, 251, 241],
      [13, 148, 136],
      [17, 94, 89]
    );

    // Right Branch: TIDAK (Parsial)
    const rightX = marginX + contentWidth - 40;
    doc.setDrawColor(2, 132, 199);
    doc.setLineWidth(0.45);
    doc.line(midX + dRx, dCy, rightX, dCy);
    drawArrowDown(rightX, dCy, dCy + 11.5, [2, 132, 199]);
    drawBadge(midX + dRx + 2, dCy - 2.3, "TIDAK (PARSIAL)", [224, 242, 254], [7, 89, 133]);

    const rColW = 68;
    drawFlowBox(
      rightX - rColW / 2,
      c1Y,
      rColW,
      13.5,
      "Uncheck Item Belum Datang & Edit Qty",
      "Ubah kolom Datang Kali Ini -> Kirim Tahap 1",
      [240, 249, 255],
      [14, 165, 233],
      [7, 89, 133]
    );
    drawArrowDown(rightX, c1Y + 13.5, c1Y + 19, [2, 132, 199]);

    drawFlowBox(
      rightX - rColW / 2,
      c1Y + 19,
      rColW,
      13.5,
      "Cek Fisik & Foto Bukti Tahap 1",
      "Verifikasi di Receiving -> Status Accepted",
      [255, 251, 235],
      [245, 158, 11],
      [146, 64, 14]
    );
    drawArrowDown(rightX, c1Y + 32.5, c1Y + 37.5, [2, 132, 199]);

    drawFlowBox(
      rightX - rColW / 2,
      c1Y + 37.5,
      rColW,
      11.5,
      "Status SPK: PARSIAL (Hitung Sisa)",
      "Minggu depan buka lagi untuk Tahap 2/3",
      [254, 243, 199],
      [217, 119, 6],
      [146, 64, 14]
    );

    // Loop back arrow from right bottom to top right indicating repeat until Sisa = 0
    const loopX = marginX + contentWidth - 3.5;
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.45);
    doc.line(rightX + rColW / 2, c1Y + 43.2, loopX, c1Y + 43.2);
    doc.line(loopX, c1Y + 43.2, loopX, topY + 5.2);
    drawArrowLeft(loopX, midX + 38, topY + 5.2, [217, 119, 6]);

    // Label on loop arrow
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.2);
    doc.setTextColor(180, 83, 9);
    doc.text("Ulangi saat sisa tiba", midX + 40, topY + 3.6);

    y += boxH + 4;
  };

  // =========================================================================
  // VISUAL DIAGRAM 4: MOCKUP JENDELA VIEW ISI SPK (PARSIAL TAHAP 2)
  // =========================================================================
  const drawViewModalMockup = () => {
    const mockH = 82;
    ensureSpace(mockH + 4);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, y, contentWidth, mockH, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      "GAMBAR 2: ILUSTRASI JENDELA VIEW ISI SPK SAAT KEDATANGAN PARSIAL TAHAP 2",
      marginX + contentWidth / 2,
      y + 5.5,
      { align: "center" }
    );

    const mx = marginX + 5;
    const mw = contentWidth - 10;
    const my = y + 9;

    // Modal outer container
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.35);
    doc.roundedRect(mx, my, mw, 57, 2, 2, "FD");

    // Modal dark header
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(mx, my, mw, 11.5, 2, 2, "F");
    doc.rect(mx, my + 8, mw, 3.5, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(255, 255, 255);
    doc.text("0125.SPBJ/BA.301/2026  -  MV. MARTHA BARUNA", mx + 3.5, my + 5.2);
    drawBadge(mx + 3.5, my + 6.4, "PARSIAL RECEIVING - TAHAP 2 (SISA 50)", [254, 243, 199], [146, 64, 14]);
    drawPin(mx + 63, my + 8.6, "A");

    // Surat Jalan info strip (Pin B)
    const stripY = my + 13;
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(125, 211, 252);
    doc.roundedRect(mx + 3, stripY, mw - 6, 7.5, 1.4, 1.4, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(12, 74, 110);
    doc.text("Mode Receiving Pending (Tahap 2): ubah angka Datang Kali Ini bila parsial lagi.", mx + 5, stripY + 4.8);
    // Input box SJ
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(56, 189, 248);
    doc.roundedRect(mx + mw - 42, stripY + 1.3, 37, 4.9, 1, 1, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.4);
    doc.setTextColor(15, 23, 42);
    doc.text("SJ-2026-0088-T2", mx + mw - 40, stripY + 4.6);
    drawPin(mx + mw - 4, stripY + 1.5, "B");

    // Mini Item Table inside modal
    const ty = stripY + 9.5;
    const tCols = [10, 56, 20, 24, 34, 18];
    const tHeaders = ["Ambil", "Uraian Barang", "Qty SPK", "Sudah Masuk", "Datang Kali Ini", "Satuan"];
    doc.setFillColor(226, 232, 240);
    doc.rect(mx + 3, ty, mw - 6, 5.8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(51, 65, 85);
    let tx = mx + 3;
    tHeaders.forEach((h, idx) => {
      doc.text(h, tx + 1.5, ty + 4);
      tx += tCols[idx];
    });

    const mockRows = [
      { check: true, name: "O-Ring Seal", spk: "100", done: "60", now: "40", unit: "PCS", complete: false },
      { check: false, name: "Filter Oli Mesin", spk: "20", done: "20", now: "LENGKAP", unit: "PCS", complete: true },
      { check: true, name: "Bearing 6308", spk: "10", done: "0", now: "10", unit: "PCS", complete: false }
    ];

    mockRows.forEach((r, idx) => {
      const ry = ty + 5.8 + idx * 6.5;
      doc.setDrawColor(226, 232, 240);
      doc.setFillColor(r.complete ? 248 : 255, r.complete ? 250 : 255, r.complete ? 252 : 255);
      doc.rect(mx + 3, ry, mw - 6, 6.5, "FD");

      let rx = mx + 3;
      // Checkbox
      doc.setFillColor(r.check ? 16 : 203, r.check ? 185 : 213, r.check ? 129 : 225);
      doc.roundedRect(rx + 3.2, ry + 1.7, 3.1, 3.1, 0.5, 0.5, "F");
      rx += tCols[0];

      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.8);
      doc.setTextColor(30, 41, 59);
      doc.text(r.name, rx + 1.5, ry + 4.3);
      rx += tCols[1];

      doc.setFont("helvetica", "bold");
      doc.text(r.spk, rx + 3, ry + 4.3);
      rx += tCols[2];

      doc.setTextColor(r.complete ? 15 : 180, r.complete ? 118 : 83, r.complete ? 110 : 9);
      doc.text(r.done, rx + 4, ry + 4.3);
      rx += tCols[3];

      if (r.complete) {
        drawBadge(rx + 2, ry + 1.1, "LENGKAP", [204, 251, 241], [17, 94, 89]);
      } else {
        doc.setFillColor(224, 242, 254);
        doc.setDrawColor(56, 189, 248);
        doc.roundedRect(rx + 2, ry + 1.1, 16, 4.4, 0.8, 0.8, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.8);
        doc.setTextColor(12, 74, 110);
        doc.text(r.now, rx + 10, ry + 4.2, { align: "center" });
      }
      rx += tCols[4];

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      doc.text(r.unit, rx + 1.5, ry + 4.3);
    });

    // Pins C & D on the table
    drawPin(mx + 3 + tCols[0] + tCols[1] + tCols[2] + tCols[3] + 21, ty + 8.5, "C");
    drawPin(mx + 3 + tCols[0] + tCols[1] + tCols[2] + tCols[3] + 22, ty + 15.5, "D");

    // Modal Footer (Pin E)
    const fY = my + 48.2;
    doc.setFillColor(248, 250, 252);
    doc.rect(mx + 0.3, fY, mw - 0.6, 8.5, "F");
    doc.setFillColor(2, 132, 199);
    doc.roundedRect(mx + mw - 62, fY + 1.4, 58, 5.8, 1.4, 1.4, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.6);
    doc.setTextColor(255, 255, 255);
    doc.text("Masukkan ke Receiving Pending (Tahap 2)", mx + mw - 33, fY + 5.2, {
      align: "center"
    });
    drawPin(mx + mw - 63, fY + 4.2, "E");

    // Legend
    const legY = my + 61.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.9);
    doc.setTextColor(30, 41, 59);
    doc.text(
      "[A] Tahap & sisa otomatis terdeteksi   [B] Input Nomor Surat Jalan fisik (opsional)   [C] Kotak biru qty datang kali ini (bisa diedit)",
      mx + 1,
      legY
    );
    doc.text(
      "[D] Item sudah terpenuhi di Tahap 1 otomatis bertanda LENGKAP & terkunci   [E] Tombol kirim langsung ke Receiving Pending",
      mx + 1,
      legY + 4.3
    );

    y += mockH + 4;
  };

  // =========================================================================
  // COVER HEADER BANNER
  // =========================================================================
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(marginX, y, contentWidth, 33, 3, 3, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.3);
  doc.setTextColor(56, 189, 248);
  doc.text(
    "PT. PELAYARAN BAHTERA ADHIGUNA  |  MEMBER OF PLN ENERGI PRIMER INDONESIA",
    marginX + 5,
    y + 7.2
  );

  doc.setFontSize(15);
  doc.setTextColor(255, 255, 255);
  doc.text("MANUAL BOOK MODUL BRIDGE API", marginX + 5, y + 16);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.2);
  doc.setTextColor(203, 213, 225);
  doc.text(
    "Panduan Visual & Flowchart Operasional Tarik SPK ke TUG 5 dan Receiving Inbound Parsial",
    marginX + 5,
    y + 22.5
  );

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    "Aplikasi: Warehouse Management System (WMS)  |  Hak Akses: Super Admin & Aldi Hidayat  |  Edisi Visual 2.1",
    marginX + 5,
    y + 28.8
  );

  y += 38;

  // =========================================================================
  // BAB 1: PENGENALAN & FLOWCHART ALUR UTAMA
  // =========================================================================
  drawSectionHeading("BAB 1.", "PENGENALAN BRIDGE API & FLOWCHART UTAMA");
  drawParagraph(
    "Modul BRIDGE API adalah jalan pintas terintegrasi untuk menarik data Detail SPK (det_spk) dari server sertifikasibag.com ke WMS PT. Pelayaran Bahtera Adhiguna tanpa mengetik ulang nomor SPK, vendor, kapal, maupun daftar barang. Semua data ditarik sebagai pratinjau dulu dan baru tersimpan setelah Anda memilih tujuan TUG 5 atau Receiving Inbound."
  );

  drawMainFlowchart();

  drawCalloutBox(
    "CATATAN HAK AKSES & KEAMANAN",
    [
      "1. Menu BRIDGE API pada sidebar hanya tampil untuk akun Super Admin dan akun Aldi Hidayat.",
      "2. Kunci API (DET_SPK_API_KEY) tersimpan aman di server Vercel Environment Variables dan tidak pernah terbuka di browser.",
      "3. Form input manual pada menu Receiving Inbound tetap tersedia untuk penerimaan barang di luar API."
    ],
    "info"
  );

  // =========================================================================
  // BAB 2: CARA MENARIK DATA & MEMBACA KARTU SPK
  // =========================================================================
  drawSectionHeading("BAB 2.", "LANGKAH 1-3: TARIK PRATINJAU & BACA KARTU SPK");
  drawParagraph(
    "Pada tab Tarik & Pilah SMS, pilih salah satu dari tiga mode pencarian: Tahun/Bulan/Tanggal (bisa ditambah filter Kapal, Nomor SPK, atau nama barang), Data Terbaru (100 hingga 500 baris terbaru), atau Sejak after_no. Klik Lihat Pratinjau det_spk untuk memuat daftar kartu SPK."
  );

  drawSpkCardMockup();

  drawSubHeading("Arti Lencana Status Ganda pada Kartu SPK");
  drawSimpleTable(
    ["Jenis Lencana", "Status", "Arti & Tindakan yang Bisa Dilakukan"],
    [34, 44, 100],
    [
      [
        "Status TUG 5",
        "BARU TUG 5",
        "Nomor SPK belum terdaftar di TUG 5. Dapat dicentang dan diterbitkan ke TUG 5."
      ],
      [
        "Status TUG 5",
        "ADA DI TUG 5",
        "SPK sudah ada di TUG 5 sehingga terkunci untuk TUG 5, tetapi MASIH BISA dipilih untuk masuk ke Receiving jika belum lengkap diterima."
      ],
      [
        "Status Receiving",
        "BELUM DI RECEIVING",
        "Belum pernah masuk Receiving. Siap untuk kedatangan barang Tahap 1."
      ],
      [
        "Status Receiving",
        "PARSIAL RECEIVING",
        "Sebagian barang sudah masuk Receiving. Sistem otomatis menampilkan sisa qty untuk Tahap 2, Tahap 3, dst."
      ],
      [
        "Status Receiving",
        "LENGKAP DI RECEIVING",
        "Seluruh qty SPK sudah masuk Receiving (100%) dan terkunci otomatis agar tidak terjadi duplikat stok."
      ]
    ]
  );

  // =========================================================================
  // BAB 3: ALUR KIRIM KE TUG 5 & RECEIVING PENUH
  // =========================================================================
  drawSectionHeading("BAB 3.", "ALUR KIRIM KE TUG 5 & RECEIVING PENUH");
  drawSubHeading("3.1 Menerbitkan SPK ke TUG 5");
  drawBullet("1", "Centang SPK berstatus BARU TUG 5, lalu gunakan View Isi atau Lepas Baris Jasa bila perlu.");
  drawBullet("2", "Klik tombol hijau Masukkan ke TUG 5 pada Langkah 4. Sistem mengecek anti duplikat dua lapis ke Supabase sebelum menerbitkan nomor TUG5-2026-xxx.");

  drawSubHeading("3.2 Memasukkan Barang Datang Penuh (100%) ke Receiving Pending");
  drawBullet("1", "Cari nomor SPK di BRIDGE API saat barang fisik tiba lengkap di gudang, lalu klik View Isi.");
  drawBullet("2", "Isi Nomor Surat Jalan fisik jika diperlukan, lalu klik tombol biru Masukkan ke Receiving Pending.");
  drawBullet("3", "Dokumen masuk ke menu Receiving dengan status Pending sekaligus mendaftarkan item baru ke Master Sparepart lengkap dengan barcode unik.");
  drawBullet("4", "Klik tombol pintas Buka Menu Receiving, lakukan cek fisik, unggah foto bukti kedatangan barang, lalu klik Simpan Verifikasi agar status berubah menjadi Accepted.");

  // =========================================================================
  // BAB 4: FLOWCHART & GAMBAR PANDUAN KEDATANGAN PARSIAL BERTAHAP
  // =========================================================================
  drawSectionHeading("BAB 4.", "FLOWCHART & PANDUAN VISUAL KEDATANGAN PARSIAL");
  drawParagraph(
    "Saat vendor mengirim satu nomor SPK secara bertahap (Tahap 1, Tahap 2, dst.), BRIDGE API otomatis menghitung qty yang sudah masuk Receiving dan menyisakan qty yang belum tiba. Ikuti flowchart keputusan berikut:"
  );

  drawPartialDecisionFlowchart();

  drawSubHeading("Studi Kasus Nyata: SPK 0125.SPBJ/BA.301/2026 (MV. MARTHA BARUNA)");
  drawParagraph(
    "SPK berisi 3 item: O-Ring Seal (100 PCS), Filter Oli Mesin (20 PCS), dan Bearing 6308 (10 PCS). Pada Tahap 1 hari ini baru tiba 60 O-Ring dan 20 Filter Oli. Minggu depan tiba sisanya: 40 O-Ring dan 10 Bearing."
  );

  drawViewModalMockup();

  drawSimpleTable(
    ["Tahap Kedatangan", "Tindakan Petugas di View Isi", "Hasil di Receiving & Stock on Warehouse"],
    [32, 74, 72],
    [
      [
        "Tahap 1\n(Hari Ini)",
        "Lepas centang Bearing 6308. Ubah kolom Datang Kali Ini pada O-Ring dari 100 menjadi 60. Biarkan Filter Oli = 20. Klik Masukkan ke Receiving Pending (Tahap 1).",
        "Terbentuk Receiving Tahap 1 Pending (60 O-Ring + 20 Filter Oli). Cek fisik & unggah foto bukti hari ini -> Verifikasi Accepted."
      ],
      [
        "Tahap 2\n(Minggu Depan)",
        "Buka SPK yang sama di BRIDGE API. Filter Oli otomatis bertanda LENGKAP, O-Ring otomatis terisi 40, Bearing otomatis terisi 10. Klik Masukkan ke Receiving Pending (Tahap 2).",
        "Terbentuk Receiving Tahap 2 Pending (40 O-Ring + 10 Bearing). Verifikasi & foto bukti Tahap 2. Kartu SPK otomatis berubah LENGKAP (130/130) & Stock on Warehouse menggabungkan Tahap 1 + 2 utuh."
      ]
    ]
  );

  drawCalloutBox(
    "TIPS PENTING SAAT OPERASIONAL PARSIAL",
    [
      "1. Dokumen Receiving berstatus Pending sudah langsung dihitung sebagai Sudah Masuk agar tidak sengaja ditarik ganda saat masih antre cek fisik.",
      "2. Apabila pengiriman datang dalam 3 tahap atau lebih, ulangi langkah yang sama; sistem otomatis menomori Tahap 1, Tahap 2, Tahap 3, dst.",
      "3. Jika saat cek fisik seluruh barang ditolak (Full Reject), dokumen Full Reject otomatis tidak mengurangi jatah sisa sehingga SPK bisa ditarik ulang saat barang pengganti tiba."
    ],
    "green"
  );

  // =========================================================================
  // BAB 5: TANYA JAWAB CEPAT (FAQ)
  // =========================================================================
  drawSectionHeading("BAB 5.", "TANYA JAWAB CEPAT (FAQ)");
  drawBullet(
    "T: Bagaimana jika salah ketik qty saat klik Masukkan ke Receiving Pending?",
    "J: Buka menu Receiving, lalu edit qty pada dokumen Pending tersebut atau hapus dokumen Pending-nya jika salah SPK, kemudian tarik ulang dari BRIDGE API."
  );
  drawBullet(
    "T: SPK sudah terbit di TUG 5 minggu lalu, apakah masih bisa dimasukkan ke Receiving?",
    "J: Bisa. Status TUG 5 dan Receiving terpisah. Pilih tab Siap Receiving atau Semua, centang SPK tersebut, lalu klik Masukkan ke Receiving Pending."
  );
  drawBullet(
    "T: Bagaimana jika barang yang datang ternyata rusak saat dicek fisik?",
    "J: Saat verifikasi dokumen Pending di menu Receiving, kurangi Qty Diterima atau tandai item Tidak Sesuai lalu unggah foto kerusakan sebagai bukti audit."
  );
  drawBullet(
    "T: Di mana melihat riwayat siapa saja yang menarik data dari BRIDGE API?",
    "J: Buka tab Riwayat Log API di halaman BRIDGE API. Semua aktivitas tarik pratinjau, TUG 5, dan Receiving Pending tercatat lengkap beserta nama operator dan waktunya."
  );

  // =========================================================================
  // FOOTER WITH PAGE NUMBERS ON EVERY PAGE
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  const printDate = new Date().toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric"
  });

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Manual Book Visual BRIDGE API  |  WMS PT. Pelayaran Bahtera Adhiguna  |  ${printDate}`,
      marginX,
      pageHeight - 8.5
    );
    doc.text(
      `Halaman ${p} dari ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 8.5,
      { align: "right" }
    );
  }

  return doc;
}

export function downloadBridgeApiManualPdf(): void {
  const doc = createBridgeApiManualPdfDoc();
  doc.save(BRIDGE_API_MANUAL_FILENAME);
}
