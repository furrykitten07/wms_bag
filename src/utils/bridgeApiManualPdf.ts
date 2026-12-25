/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from "jspdf";

export const BRIDGE_API_MANUAL_FILENAME =
  "MANUAL_BOOK_BRIDGE_API_WMS_PT_BAG.pdf";

export function createBridgeApiManualPdfDoc(): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4"
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210
  const pageHeight = doc.internal.pageSize.getHeight(); // 297
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 18;

  let y = 16;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 18;
    }
  };

  const drawSectionHeading = (numLabel: string, title: string) => {
    ensureSpace(16);
    y += 3;
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(marginX, y, contentWidth, 9, 1.8, 1.8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(255, 255, 255);
    doc.text(`${numLabel}  ${title}`, marginX + 3.5, y + 6.1);
    y += 12.5;
  };

  const drawSubHeading = (title: string) => {
    ensureSpace(22);
    y += 1.2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.8);
    doc.setTextColor(30, 58, 138);
    doc.text(title, marginX, y);
    y += 5.4;
  };

  const drawParagraph = (text: string, indentMm = 0) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.2);
    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(text, contentWidth - indentMm);
    const lineHeight = 4.6;
    ensureSpace(lines.length * lineHeight + 2);
    doc.text(lines, marginX + indentMm, y);
    y += lines.length * lineHeight + 2.2;
  };

  const drawBullet = (label: string, body: string) => {
    doc.setFontSize(9.1);
    const sep = label.endsWith("?") ? " " : ": ";
    const bulletText = label ? `${label}${sep}${body}` : body;
    const lines = doc.splitTextToSize(bulletText, contentWidth - 6);
    const lineHeight = 4.5;
    ensureSpace(lines.length * lineHeight + 2);

    doc.setFillColor(37, 99, 235);
    doc.circle(marginX + 2, y - 1.3, 0.9, "F");

    if (label) {
      // Draw full wrapped lines cleanly, bolding only single-line prefix if short
      doc.setFont("helvetica", "normal");
      doc.setTextColor(30, 41, 59);
      doc.text(lines, marginX + 5.5, y);
    } else {
      doc.setFont("helvetica", "normal");
      doc.setTextColor(30, 41, 59);
      doc.text(lines, marginX + 5.5, y);
    }
    y += lines.length * lineHeight + 1.8;
  };

  const drawCalloutBox = (
    title: string,
    linesText: string[],
    theme: "info" | "amber" | "green"
  ) => {
    const wrapped: string[] = [];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    for (const ln of linesText) {
      const split = doc.splitTextToSize(ln, contentWidth - 8);
      wrapped.push(...split);
    }
    const boxHeight = 9 + wrapped.length * 4.4 + 3;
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
    doc.setFontSize(9.2);
    if (theme === "amber") doc.setTextColor(146, 64, 14);
    else if (theme === "green") doc.setTextColor(6, 95, 70);
    else doc.setTextColor(30, 64, 175);
    doc.text(title, marginX + 4, y + 6);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    doc.setTextColor(30, 41, 59);
    doc.text(wrapped, marginX + 4, y + 11.2);
    y += boxHeight + 3.5;
  };

  const drawSimpleTable = (
    headers: string[],
    colWidths: number[],
    rows: string[][]
  ) => {
    const rowPadding = 2.2;
    const headerHeight = 7.5;
    ensureSpace(headerHeight + 14);

    // Header
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.rect(marginX, y, contentWidth, headerHeight, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    let cx = marginX;
    headers.forEach((h, i) => {
      doc.text(h, cx + 2, y + 5.1);
      cx += colWidths[i];
    });
    y += headerHeight;

    // Rows
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.1);
    rows.forEach((row, rIdx) => {
      const cellLines = row.map((cell, cIdx) =>
        doc.splitTextToSize(cell, colWidths[cIdx] - 3.5)
      );
      const maxLines = Math.max(...cellLines.map((cl) => cl.length), 1);
      const rowHeight = maxLines * 4.1 + rowPadding * 2;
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
        doc.text(cl, rx + 1.8, y + rowPadding + 3.2);
        rx += colWidths[cIdx];
      });
      y += rowHeight;
    });
    y += 4;
  };

  // =========================================================================
  // COVER HEADER BANNER
  // =========================================================================
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(marginX, y, contentWidth, 34, 3, 3, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(56, 189, 248);
  doc.text(
    "PT. PELAYARAN BAHTERA ADHIGUNA  |  MEMBER OF PLN ENERGI PRIMER INDONESIA",
    marginX + 5,
    y + 7.5
  );

  doc.setFontSize(15.5);
  doc.setTextColor(255, 255, 255);
  doc.text("MANUAL BOOK MODUL BRIDGE API", marginX + 5, y + 16.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    "Panduan Operasional Tarik Data SPK ke TUG 5 & Receiving Inbound (Penuh dan Parsial Bertahap)",
    marginX + 5,
    y + 23.2
  );

  doc.setFontSize(8.2);
  doc.setTextColor(148, 163, 184);
  doc.text(
    "Aplikasi: Warehouse Management System (WMS)  |  Hak Akses: Super Admin & Aldi Hidayat  |  Versi 2.0",
    marginX + 5,
    y + 29.8
  );

  y += 40;

  // =========================================================================
  // BAB 1: PENGENALAN & HAK AKSES
  // =========================================================================
  drawSectionHeading("BAB 1.", "PENGENALAN BRIDGE API & HAK AKSES");
  drawParagraph(
    "Modul BRIDGE API berfungsi sebagai jalan pintas terintegrasi untuk menarik data Detail SPK (det_spk) secara langsung dari server sertifikasibag.com ke dalam aplikasi WMS PT. Pelayaran Bahtera Adhiguna tanpa perlu mengetik ulang nomor SPK, vendor, kapal, maupun daftar suku cadang secara manual."
  );
  drawParagraph(
    "Data SPK yang ditarik melalui BRIDGE API hanya tampil sebagai pratinjau terlebih dahulu. Tidak ada data yang otomatis masuk ke database WMS sebelum petugas memeriksa isinya dan menekan salah satu tombol tujuan:"
  );
  drawBullet(
    "Jalur A - Masuk ke TUG 5 (Permintaan Barang)",
    "Menerbitkan dokumen TUG 5 baru dengan pengecekan anti duplikat dua lapis ke tabel material_requests Supabase."
  );
  drawBullet(
    "Jalur B - Masuk ke Receiving Inbound (Status Pending)",
    "Membuat dokumen penerimaan gudang baru berstatus Pending agar petugas gudang tetap melakukan pengecekan fisik, mengunggah foto bukti barang datang, lalu klik Verifikasi di menu Receiving."
  );
  drawCalloutBox(
    "CATATAN HAK AKSES & KEAMANAN",
    [
      "1. Menu BRIDGE API pada sidebar hanya tampil dan dapat dibuka oleh akun Super Admin dan akun Aldi Hidayat.",
      "2. Kunci API (DET_SPK_API_KEY) disimpan aman di server Vercel Environment Variables dan tidak pernah terekspos ke browser.",
      "3. Form input manual pada menu Receiving Inbound tetap aktif dan dapat digunakan kapan saja untuk barang non-API."
    ],
    "info"
  );

  // =========================================================================
  // BAB 2: CARA MENARIK & MEMFILTER DATA SPK
  // =========================================================================
  drawSectionHeading("BAB 2.", "LANGKAH 1 - MENARIK & MEMFILTER DATA SPK");
  drawParagraph(
    "Pada tab utama Tarik & Pilah SMS, tersedia tiga mode pencarian pratinjau untuk menemukan SPK yang dibutuhkan:"
  );
  drawBullet(
    "Mode Tahun / Bulan / Tanggal",
    "Pilih Tahun, Bulan, dan Tanggal (opsional) beserta acuan Tanggal SPK atau Tanggal Terima. Anda juga bisa mempersempit pencarian menggunakan filter Kapal, Nomor SPK, atau kata kunci nama barang/Part No."
  );
  drawBullet(
    "Mode Data Terbaru",
    "Menampilkan 100 hingga 500 baris det_spk paling baru tanpa perlu mengisi tanggal. Cocok untuk langsung memeriksa SPK terbaru yang baru saja diterbitkan."
  );
  drawBullet(
    "Mode Sejak after_no",
    "Menarik seluruh baris baru secara berurutan setelah nomor urut terakhir untuk sinkronisasi berkala tanpa memotong SPK di batas halaman."
  );
  drawParagraph(
    "Setelah memilih filter, klik tombol Lihat Pratinjau det_spk. Seluruh baris API otomatis dikelompokkan per nomor SPK beserta nama kapal, vendor, nomor GR/receipt, dan total estimasi nilainya."
  );

  // =========================================================================
  // BAB 3: MEMBACA LENCANA STATUS & VIEW ISI SPK
  // =========================================================================
  drawSectionHeading("BAB 3.", "LANGKAH 2 & 3 - STATUS GANDA & VIEW ISI SPK");
  drawParagraph(
    "Setiap kartu SPK di pratinjau BRIDGE API menampilkan dua lencana status yang berdiri sendiri, yaitu status di TUG 5 dan status di Receiving Inbound:"
  );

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
        "SUDAH DI TUG 5",
        "Nomor SPK sudah ada di TUG 5. Terkunci untuk TUG 5 agar tidak duplikat, tetapi MASIH BISA dipilih untuk masuk ke Receiving jika belum lengkap diterima."
      ],
      [
        "Status Receiving",
        "BELUM DI RECEIVING",
        "Belum ada dokumen Receiving untuk SPK ini. Siap dimasukkan ke Receiving Tahap 1."
      ],
      [
        "Status Receiving",
        "PARSIAL DI RECEIVING",
        "Sebagian barang/qty sudah pernah masuk Receiving. Masih ada sisa qty yang bisa ditarik untuk kedatangan Tahap 2, Tahap 3, dan seterusnya."
      ],
      [
        "Status Receiving",
        "LENGKAP DI RECEIVING",
        "Seluruh qty SPK sudah masuk Receiving (100%). Terkunci untuk Receiving agar tidak terjadi stok ganda."
      ]
    ]
  );

  drawSubHeading("Tombol Bantu di Langkah 2 & 3");
  drawBullet(
    "View Isi",
    "Membuka jendela detail lengkap satu SPK berisi info kapal, tanggal, vendor, nomor GR, serta tabel item lengkap dengan kolom Qty SPK, Sudah Masuk, dan kotak edit Qty Datang Kali Ini."
  );
  drawBullet(
    "Buka Semua Isi / Tutup Semua Isi",
    "Membuka atau menutup rincian tabel item pada seluruh kartu SPK yang tampil sekaligus."
  );
  drawBullet(
    "Pilih Siap Receiving / Pilih Semua Baru TUG 5",
    "Memilih cepat seluruh SPK yang memenuhi syarat sesuai tujuan yang sedang dikerjakan."
  );
  drawBullet(
    "Lepas Baris Jasa",
    "Melepas centang otomatis untuk baris pekerjaan jasa/instalasi agar hanya material atau suku cadang fisik yang masuk ke TUG 5 maupun Receiving."
  );

  // =========================================================================
  // BAB 4: JALUR A (TUG 5) & JALUR B (RECEIVING PENUH)
  // =========================================================================
  drawSectionHeading("BAB 4.", "ALUR KIRIM KE TUG 5 & RECEIVING PENUH");

  drawSubHeading("4.1 Menerbitkan SPK ke TUG 5");
  drawBullet("1", "Centang satu atau beberapa SPK yang berstatus BARU TUG 5.");
  drawBullet(
    "2",
    "Buka View Isi atau Rincian untuk melepas centang baris yang tidak diperlukan (misalnya baris jasa)."
  );
  drawBullet(
    "3",
    "Klik tombol hijau Masukkan ke TUG 5 pada bilah aksi bawah. Sistem otomatis menjalankan pengecekan anti duplikat langsung ke database Supabase sebelum menyimpan."
  );

  drawSubHeading("4.2 Memasukkan Barang Datang ke Receiving (Kedatangan Penuh 100%)");
  drawBullet(
    "1",
    "Saat barang fisik tiba lengkap 100% di gudang, cari nomor SPK di menu BRIDGE API."
  );
  drawBullet(
    "2",
    "Klik View Isi untuk memastikan daftar barang dan qty sudah cocok dengan surat jalan fisik, lalu masukkan Nomor Surat Jalan fisik bila diperlukan."
  );
  drawBullet(
    "3",
    "Klik tombol biru Masukkan ke Receiving (Pending) langsung dari modal View Isi atau dari bilah aksi bawah."
  );
  drawBullet(
    "4",
    "Sistem otomatis membuat dokumen Receiving Tahap 1 berstatus Pending, sekaligus mendaftarkan item baru ke Spare Part Master beserta barcode uniknya."
  );
  drawBullet(
    "5",
    "Buka menu Receiving (Inbound), klik dokumen Pending tersebut, lakukan pengecekan fisik, unggah foto bukti kedatangan barang, lalu klik Simpan Verifikasi agar status berubah menjadi Accepted dan sah secara audit."
  );

  // =========================================================================
  // BAB 5: PANDUAN KHUSUS KEDATANGAN PARSIAL BERTAHAP
  // =========================================================================
  drawSectionHeading(
    "BAB 5.",
    "PANDUAN KHUSUS KEDATANGAN PARSIAL BERTAHAP"
  );
  drawParagraph(
    "Di operasional gudang, satu nomor SPK sering kali dikirim oleh vendor dalam beberapa kali pengiriman (Tahap 1, Tahap 2, dst.). Modul BRIDGE API menghitung otomatis berapa qty yang sudah masuk ke Receiving dan berapa sisa yang belum datang, sehingga petugas tidak pernah perlu mengetik manual ulang."
  );

  drawSubHeading("Contoh Studi Kasus Nyata");
  drawParagraph(
    "Misalkan SPK nomor 0125.SPBJ/BA.301/2026 untuk MV. MARTHA BARUNA memiliki 3 jenis barang: O-Ring Seal (100 PCS), Filter Oli Mesin (20 PCS), dan Bearing 6308 (10 PCS)."
  );

  drawSubHeading("Tahap 1 - Kedatangan Pertama Hari Ini (Sebagian Barang Tiba)");
  drawParagraph(
    "Hari ini kurir vendor datang membawa 60 PCS O-Ring Seal dan 20 PCS Filter Oli Mesin. Sedangkan 40 PCS O-Ring dan 10 PCS Bearing belum dikirim."
  );
  drawSimpleTable(
    ["Nama Barang", "Qty SPK", "Sudah Masuk", "Aksi Petugas di View Isi", "Hasil Tahap 1"],
    [42, 18, 22, 54, 42],
    [
      ["O-Ring Seal", "100 PCS", "0", "Tetap dicentang, ubah Qty Datang Kali Ini menjadi 60", "Masuk 60 PCS (Pending)"],
      ["Filter Oli Mesin", "20 PCS", "0", "Tetap dicentang, biarkan Qty Datang Kali Ini = 20", "Masuk 20 PCS (Pending)"],
      ["Bearing 6308", "10 PCS", "0", "Lepas centang (atau ubah Qty Datang menjadi 0)", "Tidak masuk Tahap 1"]
    ]
  );
  drawBullet(
    "Langkah di BRIDGE API",
    "Isi Nomor Surat Jalan Tahap 1 (opsional), lalu klik Masukkan ke Receiving (Pending). Terbentuk 1 dokumen Receiving Tahap 1 khusus 60 O-Ring dan 20 Filter Oli."
  );
  drawBullet(
    "Langkah di Menu Receiving",
    "Petugas buka dokumen Pending Tahap 1, periksa fisik 60 O-Ring dan 20 Filter Oli, unggah foto bukti kedatangan hari ini, lalu klik Verifikasi. Status berubah Accepted (Sesuai Surat Jalan Tahap 1) tanpa dianggap Partial Reject."
  );

  drawSubHeading("Tahap 2 - Kedatangan Susulan Minggu Depan (Pelunasan Sisa)");
  drawParagraph(
    "Satu minggu kemudian vendor mengirim sisa barang: 40 PCS O-Ring Seal dan 10 PCS Bearing 6308. Petugas membuka lagi menu BRIDGE API dan mencari nomor SPK yang sama."
  );
  drawSimpleTable(
    ["Nama Barang", "Qty SPK", "Sudah Masuk", "Otomatis Terisi di BRIDGE API", "Hasil Tahap 2"],
    [42, 18, 22, 54, 42],
    [
      ["O-Ring Seal", "100 PCS", "60", "Otomatis tampil Sisa 40 (terisi otomatis 40)", "Masuk 40 PCS (Pending)"],
      ["Filter Oli Mesin", "20 PCS", "20", "Otomatis bertanda LENGKAP & terkunci (0)", "Tidak masuk lagi"],
      ["Bearing 6308", "10 PCS", "0", "Otomatis tampil Sisa 10 (terisi otomatis 10)", "Masuk 10 PCS (Pending)"]
    ]
  );
  drawBullet(
    "Status Otomatis di Kartu SPK",
    "Sebelum Tahap 2 ditarik, kartu SPK otomatis menampilkan lencana PARSIAL DI RECEIVING (80/130 masuk, Sisa 50). Setelah Tahap 2 dimasukkan, kartu langsung berubah menjadi LENGKAP DI RECEIVING (130/130) dan terkunci anti duplikat."
  );
  drawBullet(
    "Hasil di Stock on Warehouse",
    "Menu Stock on Warehouse secara otomatis menggabungkan Receiving Tahap 1 (60 + 20) dan Receiving Tahap 2 (40 + 10) di bawah satu nomor SPK yang sama menjadi total utuh 130 PCS, lengkap dengan riwayat kedua surat jalan dan foto bukti masing-masing."
  );

  drawCalloutBox(
    "TIPS PENTING SAAT PARSIAL",
    [
      "1. Anda tidak perlu menunggu Tahap 1 selesai diverifikasi untuk melihat sisa, karena dokumen berstatus Pending pun sudah langsung dihitung sebagai Sudah Masuk agar tidak sengaja ditarik ganda.",
      "2. Apabila barang datang dalam 3 tahap atau lebih, ulangi pola yang sama; BRIDGE API otomatis memberi penomoran Tahap 1, Tahap 2, Tahap 3, dan seterusnya.",
      "3. Jika saat pengecekan fisik Tahap 1 ternyata seluruh pengiriman ditolak (Full Reject), dokumen Full Reject otomatis tidak mengurangi jatah sisa sehingga SPK bisa ditarik ulang saat barang pengganti tiba."
    ],
    "green"
  );

  // =========================================================================
  // BAB 6: PROSES LANJUTAN & TANYA JAWAB (FAQ)
  // =========================================================================
  drawSectionHeading("BAB 6.", "PROSES BISNIS LANJUTAN & TANYA JAWAB (FAQ)");

  drawSubHeading("Alur Lengkap Setelah Masuk ke Receiving");
  drawParagraph(
    "BRIDGE API (Tarik SPK) -> Receiving Inbound (Pending -> Cek Fisik + Foto Bukti -> Accepted) -> Stock on Warehouse (Otomatis Tercatat & Terakumulasi per SPK) -> TUG 5 & TUG 6 -> Dispatch TUG 8 ke Kapal Armada."
  );

  drawSubHeading("Pertanyaan yang Sering Diajukan");
  drawBullet(
    "T: Bagaimana jika saya salah memasukkan angka qty saat klik Masukkan ke Receiving?",
    "J: Karena dokumen masuk dengan status Pending, Anda cukup membuka menu Receiving, lalu mengedit qty pada dokumen Pending tersebut atau menghapus dokumen Pending-nya jika salah SPK, kemudian menarik ulang dari BRIDGE API."
  );
  drawBullet(
    "T: SPK ini sudah pernah saya terbitkan ke TUG 5 minggu lalu. Apakah sekarang barangnya masih bisa saya masukkan ke Receiving lewat BRIDGE API?",
    "J: Bisa. Status TUG 5 dan status Receiving bekerja terpisah. Gunakan tab filter Siap Receiving atau Semua pada Langkah 2, centang SPK tersebut, lalu klik Masukkan ke Receiving (Pending)."
  );
  drawBullet(
    "T: Bagaimana jika barang yang datang ternyata rusak saat dicek fisik di gudang?",
    "J: Saat membuka verifikasi pada dokumen Pending di menu Receiving, kurangi Qty Diterima atau tandai item Tidak Sesuai dan catat alasannya di kolom keterangan beserta foto bukti kerusakan agar terdokumentasi resmi."
  );
  drawBullet(
    "T: Di mana saya bisa melihat riwayat siapa yang menarik data dari BRIDGE API?",
    "J: Buka tab Riwayat Log API di halaman BRIDGE API. Seluruh aktivitas tarik pratinjau, penerbitan ke TUG 5, maupun pengiriman ke Receiving Pending tercatat otomatis beserta nama operator, waktu, jumlah item, dan statusnya."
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
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Manual Book BRIDGE API  |  WMS PT. Pelayaran Bahtera Adhiguna  |  ${printDate}`,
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
