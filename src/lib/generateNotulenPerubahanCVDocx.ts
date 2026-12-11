// Generator Notulen Rapat CV untuk menu Perubahan CV — mengikuti contoh
// Notulen_Rapat_CV_AGUNG_JAYA.docx: Bookman Old Style 11pt, spasi 1,5,
// rata kanan-kiri, struktur I. Rapat s.d. VII. Penutup + Daftar Hadir.
// Dibuat otomatis saat simpan, bersama Akta Perubahan CV.
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  Header,
  LevelFormat,
  HeightRule,
} from "docx";
import { saveAs } from "file-saver";
import { PerubahanCVData, Pesero, PERUBAHAN_CV_AGENDA_KEYS } from "../../types";
import { perubahanToCvProfile, diffPeseros, hasAnyAgenda } from "./perubahanCvContentBlocks";
import { cleanCompanyName, formatNumber, terbilang, toTitleCase } from "./formatter";

const FONT = "Bookman Old Style";
const SIZE = 22; // 11pt
const SPACING = { before: 0, after: 0, line: 360 };

const BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

function tglPanjang(dateStr?: string): string {
  if (!dateStr) return "............................";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return `${String(d.getDate()).padStart(2, "0")} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
}

function hariNama(dateStr?: string): string {
  if (!dateStr) return "............................";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "............................";
  return HARI[d.getDay()];
}

// "10:30 WIB" / "10.30" -> "10.30"
function jamTitik(waktu?: string): string {
  const m = (waktu || "").match(/(\d{1,2})[:.](\d{2})/);
  if (!m) return "10.00";
  return `${m[1].padStart(2, "0")}.${m[2]}`;
}

function jamTambahSatu(waktu?: string): string {
  const m = (waktu || "").match(/(\d{1,2})[:.](\d{2})/);
  if (!m) return "11.00";
  const h = (parseInt(m[1], 10) + 1) % 24;
  return `${String(h).padStart(2, "0")}.${m[2]}`;
}

interface Run { text: string; bold?: boolean; underline?: boolean; size?: number; font?: string }

interface ParaOpts {
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  left?: number;
  right?: number;
  hanging?: number;
  after?: number;
  numbering?: string;
}

// Format mengikuti contoh Notulen_Rapat_CV_AGUNG_JAYA.docx persis:
// Bookman Old Style 11pt, spasi 1,5 (line 360), rata kanan-kiri,
// indent kanan 454 di hampir semua paragraf.
function para(runs: Run[], opts?: ParaOpts): Paragraph {
  return new Paragraph({
    children: runs.map(
      (r) => new TextRun({ text: r.text, font: r.font || FONT, size: r.size || SIZE, bold: !!r.bold, underline: r.underline ? {} : undefined })
    ),
    alignment: opts?.align ?? AlignmentType.JUSTIFIED,
    spacing: { before: 0, after: opts?.after ?? 0, line: 360 },
    indent: {
      left: opts?.left ?? 0,
      right: opts?.right ?? 454,
      hanging: opts?.hanging ?? 0,
    },
    numbering: opts?.numbering ? { reference: opts.numbering, level: 0 } : undefined,
  });
}

function heading(roman: string, title: string): Paragraph {
  return para(
    [{ text: `${roman}.\t` }, { text: title, bold: true }],
    { left: 567, hanging: 283 }
  );
}

function blank(): Paragraph {
  return para([{ text: "" }]);
}

function jabatanPesero(p: Pesero, pengurusIndex: number): string {
  if (p.role === "KOMANDITER") return "Persero Komanditer";
  return pengurusIndex === 0 ? "Direktur Utama" : "Direktur";
}

function alamatPesero(p: Pesero): string {
  if (typeof p.address === "string") return p.address;
  const a = p.address || ({} as any);
  const parts: string[] = [];
  if (a.city) parts.push(a.city);
  if (a.fullAddress) parts.push(a.fullAddress);
  if (a.rt) parts.push(`RT ${a.rt}`);
  if (a.rw) parts.push(`RW ${a.rw}`);
  if (a.kelurahan) parts.push(`Kelurahan ${a.kelurahan}`);
  if (a.kecamatan) parts.push(`Kecamatan ${a.kecamatan}`);
  return parts.join(", ");
}

function identitasPesero(p: Pesero): Run[] {
  const sal = (p.salutation || "Tuan").trim();
  const nama = (p.name || "").toUpperCase().trim();
  const wn = p.nationalityType === "WNA" ? `Warga Negara ${p.nationality || "Asing"}` : "Warga Negara Indonesia";
  const segs = [
    p.birthCity ? `lahir di ${p.birthCity}` : "",
    p.birthDate ? `pada tanggal ${tglPanjang(p.birthDate)}` : "",
    wn,
    p.occupation || "",
    alamatPesero(p) ? `bertempat tinggal di ${alamatPesero(p)}` : "",
    p.nik ? `pemegang Kartu Tanda Penduduk Nomor ${p.nik}` : "",
  ].filter(Boolean);
  return [
    { text: `${sal} ` },
    { text: `${nama},`, bold: true },
    { text: ` ${segs.join(", ")};` },
  ];
}

// Uraian KBLI di contoh dipecah: paragraf pembuka, lalu butir "-..." satu
// per paragraf (tanpa spasi sesudah tanda hubung), lalu "Kelompok ini
// tidak mencakup" dan butir-butirnya.
function splitUraian(uraian: string): string[] {
  const byLine = uraian.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  for (const line of byLine) {
    if (line.startsWith("-")) { out.push(line); continue; }
    const parts = line.split(/\s+-\s+/);
    parts.forEach((part, i) => {
      const t = part.trim();
      if (!t) return;
      out.push(i === 0 ? t : `-${t}`);
    });
  }
  return out;
}

const AGENDA_NOTULEN: Record<string, string> = {
  nama: "Merubah nama perseroan",
  kedudukan: "Merubah Alamat perseroan",
  kbli: "Perubahan maksud dan tujuan serta kegiatan usaha.",
  pesero: "Perubahan susunan pesero (pesero masuk / keluar)",
  pengurus: "Perubahan susunan pengurus",
  modal: "Perubahan modal perseroan",
  jangkaWaktu: "Perubahan jangka waktu berdirinya perseroan",
};

export function notulenPerubahanCvTitle(data: PerubahanCVData): string {
  const cleanName = cleanCompanyName(data.namaCV || data.oldData?.namaCV || "").toUpperCase();
  return `Notulen_Rapat_CV_${cleanName.replace(/\s+/g, "_") || "CV"}.docx`;
}

export async function generateNotulenPerubahanCVDocx(
  data: PerubahanCVData,
  returnBlob?: boolean
): Promise<{ filename: string; blob: Blob } | void> {
  if (!data) throw new Error("Data perubahan CV tidak boleh kosong");
  if (!hasAnyAgenda(data)) throw new Error("Pilih minimal 1 agenda perubahan terlebih dahulu.");

  const newP = perubahanToCvProfile(data);
  const oldP: any = data.oldData || {};
  const namaBaru = cleanCompanyName(newP.namaCV || "").toUpperCase();
  const namaLama = cleanCompanyName(oldP.namaCV || newP.namaCV || "").toUpperCase();
  const peseros = newP.peseros || [];
  let pengurusCounter = 0;
  const jabatanList = peseros.map((p) => jabatanPesero(p, p.role === "PENGURUS" ? pengurusCounter++ : -1));
  const ketuaIdx = Math.max(0, peseros.findIndex((p) => p.role === "PENGURUS"));
  const ketua = peseros[ketuaIdx];
  const ketuaNama = (ketua?.name || "").toUpperCase();
  const ketuaSal = (ketua?.salutation || "Tuan").trim();
  const ketuaJabatan = jabatanList[ketuaIdx] || "Direktur";

  const children: (Paragraph | Table)[] = [];

  // ── Judul ──
  children.push(para([{ text: "Notulen ", size: 24, font: "Times New Roman" }], { align: AlignmentType.CENTER }));
  children.push(para([{ text: `CV. ${namaBaru} `, bold: true }], { align: AlignmentType.CENTER }));
  children.push(para([{ text: "-".repeat(107), bold: true }], { align: AlignmentType.CENTER }));

  // ── I. RAPAT ──
  children.push(heading("I", "RAPAT"));
  const riwayat: string[] = [];
  riwayat.push(
    `Rapat CV. ${namaLama} (selanjutnya disebut sebagai “Rapat”) Perseroan yang berkedudukan di ${oldP.kotaKedudukan || newP.kotaKedudukan || "............................"}, sebagaimana dinyatakan dalam Akta Pendirian tertanggal ${tglPanjang(data.aktaPendirianTanggal)}, Nomor ${data.aktaPendirianNomor || "............................"} dibuat dihadapan ${data.aktaPendirianNotaris || "............................"}`
  );
  if (data.pendaftaranPnNomor || data.pendaftaranPnTanggal) {
    riwayat.push(
      `telah didaftarkan dan dicatat dalam Register di Kepaniteraan Pengadilan Negeri ${data.pendaftaranPnKota || oldP.kotaKedudukan || ""} tertanggal ${tglPanjang(data.pendaftaranPnTanggal)}, Nomor ${data.pendaftaranPnNomor || "............................"}`
    );
  }
  if (data.sabhPencatatanNomor) {
    riwayat.push(
      `dan telah didaftarkan dan dicatat dalam Sistem Administrasi Badan Usaha berdasarkan Surat Keterangan Pencatatan Pendaftaran No. ${data.sabhPencatatanNomor}`
    );
  }
  if (data.aktaPerubahanTerakhirNomor || data.aktaPerubahanTerakhirTanggal) {
    let seg = `telah mengalami perubahan berdasarkan Akta perubahan tanggal ${tglPanjang(data.aktaPerubahanTerakhirTanggal)}, No. ${data.aktaPerubahanTerakhirNomor || "............................"} dibuat dihadapan ${data.aktaPerubahanTerakhirNotaris || "............................"}`;
    if (data.sabhPerubahanNomor) {
      seg += ` telah diterima dan terdaftar di Sistem Administrasi Badan Usaha berdasarkan Surat Keterangan Pendaftaran Perubahan No. ${data.sabhPerubahanNomor}${data.sabhPerubahanTanggal ? ` tanggal ${tglPanjang(data.sabhPerubahanTanggal)}` : ""}`;
    }
    riwayat.push(seg);
  }
  riwayat.push(
    `diadakan pada hari ${hariNama(data.tanggal)}, tanggal ${tglPanjang(data.tanggal)}, bertempat di Kantor Perseroan, pukul ${jamTitik(data.waktu)} WIB.`
  );
  const riwayatText = riwayat.join(", ");
  const rapatMark = "“Rapat”";
  const rapatIdx = riwayatText.indexOf(rapatMark);
  children.push(para(
    rapatIdx >= 0
      ? [
          { text: riwayatText.slice(0, rapatIdx) },
          { text: rapatMark, bold: true },
          { text: riwayatText.slice(rapatIdx + rapatMark.length) },
        ]
      : [{ text: riwayatText }],
    { left: 567 }
  ));
  children.push(blank());

  // ── II. PESERTA RAPAT ──
  children.push(heading("II", "PESERTA RAPAT"));
  children.push(para([{ text: "Bahwa dalam rapat telah hadir dan/atau mewakili antara lain :" }]));
  peseros.forEach((p, idx) => {
    children.push(para(identitasPesero(p), { left: 851, right: 738, hanging: 284, numbering: "peserta" }));
    children.push(para([{ text: "Dalam hal ini hadir selaku :" }], { left: 1134, right: 738, hanging: 283, numbering: "peserta-sub" }));
    children.push(para(
      [{ text: `${jabatanList[idx]}${p.role === "PENGURUS" ? " Perseroan" : ""}${idx === peseros.length - 1 ? "." : ";"}` }],
      { left: 1134, right: 738, hanging: 283, numbering: `jabatan-${idx}` }
    ));
  });
  children.push(blank());

  // ── III. KETUA RAPAT ──
  children.push(heading("III", "KETUA RAPAT"));
  children.push(para([
    { text: `${ketuaSal} ` },
    { text: ketuaNama, bold: true },
    { text: " tersebut diatas, bertindak sebagai ketua rapat." },
  ], { left: 567, hanging: 567 }));
  children.push(blank());

  // ── IV. AGENDA RAPAT ──
  children.push(heading("IV", "AGENDA RAPAT"));
  children.push(para([{ text: "Rapat ini diadakan dengan agenda rapat sebagai berikut :" }], { left: 567, hanging: 567 }));
  for (const key of PERUBAHAN_CV_AGENDA_KEYS) {
    if (data.agenda?.[key]) {
      children.push(para([{ text: AGENDA_NOTULEN[key] }], { numbering: "agenda" }));
    }
  }
  children.push(blank());

  // ── V. KEPUTUSAN-KEPUTUSAN ──
  children.push(heading("V", "KEPUTUSAN-KEPUTUSAN"));
  children.push(para([{
    text: "Oleh karena agenda rapat telah diketahui dan dipahami sepenuhnya oleh para hadirin, maka setelah memberikan penjelasan-penjelasan yang diperlukan sehubungan dengan rapat ini, ketua rapat langsung saja mengusulkan kepada rapat untuk mengambil keputusan-keputusan dan selanjutnya, Rapat dengan suara bulat memutuskan dan menetapkan sebagai berikut :",
  }], { left: 630 }));

  const keputusan = (runs: Run[], kuasa = false) => {
    children.push(para(runs, kuasa
      ? { left: 851, hanging: 270, numbering: "keputusan" }
      : { hanging: 270, numbering: "keputusan" }));
  };

  if (data.agenda?.nama) {
    keputusan([{
      text: `Menyetujui dan memutuskan untuk merubah nama perseroan yang semula CV. ${namaLama} menjadi CV. ${namaBaru}.`,
    }]);
  }

  if (data.agenda?.kedudukan) {
    keputusan([{ text: "Menyetujui dan memutuskan untuk merubah alamat perseroan yang semula :" }]);
    children.push(para([{ text: `${oldP.alamatLengkapCV || "............................"}${oldP.kotaKedudukan ? `, ${oldP.kotaKedudukan}` : ""}.` }], { left: 900 }));
    children.push(para([{ text: "Menjadi :", bold: true }], { left: 900 }));
    children.push(para([{ text: `${newP.alamatLengkapCV || "............................"}${newP.kotaKedudukan ? `, ${newP.kotaKedudukan}` : ""}` }], { left: 900 }));
  }

  if (data.agenda?.kbli) {
    keputusan([{ text: "Menyetujui dan memutuskan untuk merubah maksud dan tujuan serta kegiatan usaha, menjadi sebagai berikut :" }]);
    children.push(para([{ text: "1.Maksud dan tujuan Perseroan ialah berusaha dalam bidang :" }], { left: 1134, hanging: 283 }));
    const bidang: string[] = [];
    for (const item of newP.kbliItems || []) {
      const cat = (item.categoryName || "").trim();
      if (cat && !bidang.some((b) => b.toLowerCase() === cat.toLowerCase())) bidang.push(toTitleCase(cat));
    }
    if (bidang.length === 0 && newP.mainActivityDescription) bidang.push(newP.mainActivityDescription);
    for (const b of bidang) {
      children.push(para([{ text: b }], { left: 1418, right: 0, hanging: 284, numbering: "bidang" }));
    }
    children.push(para([{ text: "2.Untuk mencapai maksud dan tujuan tersebut di atas Perseroan dapat melaksanakan" }], { left: 1134, hanging: 283 }));
    children.push(para([{ text: "kegiatan usaha sebagai berikut :" }], { left: 1134 }));
    let kbliFirst = true;
    for (const item of newP.kbliItems || []) {
      const code = item.code || item.id || "";
      const title = (item.name || item.description || "").toUpperCase();
      children.push(para([{ text: `${code} - ${title};`, bold: true }], { left: 1418, right: 0, after: kbliFirst ? 0 : 60, numbering: "kbli" }));
      kbliFirst = false;
      const uraian = (item.uraian || item.description || "").trim();
      if (uraian && uraian.toUpperCase() !== title) {
        for (const seg of splitUraian(uraian)) {
          if (seg.startsWith("-")) {
            children.push(para([{ text: seg }], { left: 1701, right: 0, hanging: 283 }));
          } else {
            children.push(para([{ text: seg }], { left: 1418, right: 0 }));
          }
        }
      }
    }
  }

  if (data.agenda?.pesero) {
    const d = diffPeseros(oldP.peseros || [], peseros);
    const segs: string[] = [];
    if (d.added.length > 0) {
      segs.push(`pesero yang masuk : ${d.added.map((p) => `${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()} (${p.role === "PENGURUS" ? "Pesero Pengurus" : "Persero Komanditer"})`).join("; ")}`);
    }
    if (d.removed.length > 0) {
      segs.push(`pesero yang keluar : ${d.removed.map((p) => `${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()} (${p.role === "PENGURUS" ? "Pesero Pengurus" : "Persero Komanditer"})`).join("; ")}`);
    }
    keputusan([{
      text: `Menyetujui dan memutuskan perubahan susunan pesero perseroan${segs.length ? `, yaitu ${segs.join(", dan ")}` : ""}, sehingga susunan pesero perseroan menjadi sebagaimana tercantum dalam daftar peserta rapat di atas.`,
    }]);
  }

  if (data.agenda?.pengurus) {
    const pengurus = peseros
      .map((p, i) => ({ p, jabatan: jabatanList[i] }))
      .filter((x) => x.p.role === "PENGURUS");
    keputusan([{
      text: `Menyetujui dan memutuskan perubahan susunan pengurus perseroan, sehingga susunan pengurus perseroan menjadi : ${pengurus.map((x) => `${x.p.salutation || "Tuan"} ${(x.p.name || "").toUpperCase()} selaku ${x.jabatan}`).join("; ")}.`,
    }]);
  }

  if (data.agenda?.modal) {
    keputusan([{
      text: `Menyetujui dan memutuskan untuk merubah modal perseroan yang semula sebesar Rp. ${formatNumber(oldP.modalTotal || 0)},- (${terbilang(oldP.modalTotal || 0)} rupiah) menjadi sebesar Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah).`,
    }]);
  }

  if (data.agenda?.jangkaWaktu) {
    keputusan([{
      text: `Menyetujui dan memutuskan untuk merubah jangka waktu berdirinya perseroan yang semula ${oldP.duration || "tidak terbatas"} menjadi ${newP.duration || "tidak terbatas"}.`,
    }]);
  }

  // Kuasa
  keputusan([
    { text: `Untuk memberikan kuasa dengan hak substitusi kepada ${ketuaSal} ` },
    { text: ketuaNama, bold: true },
    { text: ", untuk melakukan tindakan-tindakan yang diperlukan sehubungan dengan keputusan Rapat di atas, termasuk memberi keterangan-keterangan, membuat, minta dibuatkan dan menandatangani segala surat dan akta dihadapan Notaris dan umumnya menjalankan segala tindakan yang dianggap perlu dan berguna, tidak ada tindakan yang dikecualikan." },
  ], true);
  children.push(blank());

  // ── VII. PENUTUP ──
  children.push(heading("VII", "PENUTUP"));
  children.push(para([{
    text: `Akhirnya, oleh karena sudah tidak ada hal-hal lain yang perlu dibicarakan lagi, maka Ketua Rapat menutup Rapat ini pada jam ${jamTambahSatu(data.waktu)} WIB.`,
  }], { left: 567, hanging: 567 }));
  children.push(blank());
  children.push(para([{ text: "KETUA RAPAT,", bold: true }]));
  children.push(blank());
  children.push(para([{ text: "Meterai Rp.10.000,-", size: 14 }]));
  children.push(para([{ text: "Dan cap perusahaan", size: 14 }]));
  children.push(blank());
  children.push(para([{ text: `${ketuaNama} `, bold: true }]));
  children.push(para([{ text: ketuaJabatan, bold: true }]));
  children.push(blank());
  children.push(para([{ text: "TANDA TANGAN PESERTA RAPAT :", bold: true, size: 20 }]));
  children.push(blank());
  children.push(blank());
  peseros.forEach((p, idx) => {
    if (idx === ketuaIdx) return;
    children.push(para([
      { text: `${(p.name || "").toUpperCase()} `, bold: true, size: 20 },
      { text: "…………………………..", bold: true },
    ], { left: 450, hanging: 450, numbering: "tanda-tangan" }));
    children.push(blank());
    children.push(blank());
    children.push(blank());
  });

  // ── DAFTAR HADIR ──
  children.push(para([{ text: "DAFTAR HADIR", bold: true }], { align: AlignmentType.CENTER, right: 0 }));
  children.push(para([{ text: `CV. ${namaBaru}`, bold: true }], { align: AlignmentType.CENTER, right: 0 }));
  children.push(para([{ text: `TANGGAL ${tglPanjang(data.tanggal).toUpperCase()}`, bold: true }], { align: AlignmentType.CENTER, right: 0 }));
  children.push(blank());
  children.push(blank());

  const colWidths = [534, 3534, 2561, 3289];
  const cell = (text: string, bold = false, center = false, col = 0) =>
    new TableCell({
      width: { size: colWidths[col], type: WidthType.DXA },
      children: [para([{ text, bold }], { align: center ? AlignmentType.CENTER : AlignmentType.LEFT, right: 0 })],
    });
  const border = { style: BorderStyle.SINGLE, size: 6, color: "000000" };
  const table = new Table({
    width: { size: 9918, type: WidthType.DXA },
    columnWidths: colWidths,
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
    rows: [
      new TableRow({
        height: { value: 720, rule: HeightRule.ATLEAST },
        children: [cell("NO", true, false, 0), cell("NAMA", true, false, 1), cell("KEDUDUKAN", true, false, 2), cell("TANDATANGAN", true, false, 3)],
      }),
      ...peseros.map((p, idx) =>
        new TableRow({
          height: { value: 1080, rule: HeightRule.ATLEAST },
          children: [
            cell(`${idx + 1}.`, false, false, 0),
            cell((p.name || "").toUpperCase(), true, false, 1),
            cell(jabatanList[idx], false, true, 2),
            cell("", false, false, 3),
          ],
        })
      ),
    ],
  });
  children.push(table);

  const numLevel = (format: any, text: string, left: number, hanging: number) => ({
    level: 0,
    format,
    text,
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left, hanging } } },
  });
  const doc = new Document({
    numbering: {
      config: [
        { reference: "peserta", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 851, 284)] },
        { reference: "peserta-sub", levels: [numLevel(LevelFormat.BULLET, "-", 1134, 283)] },
        ...peseros.map((_, idx) => ({
          reference: `jabatan-${idx}`,
          levels: [numLevel(LevelFormat.LOWER_LETTER, "%1.", 1134, 283)],
        })),
        { reference: "agenda", levels: [numLevel(LevelFormat.BULLET, "-", 927, 360)] },
        { reference: "keputusan", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 900, 360)] },
        { reference: "bidang", levels: [numLevel(LevelFormat.BULLET, "-", 1418, 284)] },
        { reference: "kbli", levels: [numLevel(LevelFormat.BULLET, "-", 1418, 283)] },
        { reference: "tanda-tangan", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 450, 450)] },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 12240, height: 15840 },
            margin: { top: 1276, right: 630, bottom: 993, left: 1800, header: 720, footer: 720 },
          },
        },
        headers: {
          default: new Header({
            children: [para([{ text: "KOP SURAT" }], { align: AlignmentType.LEFT, right: 0 })],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const filename = notulenPerubahanCvTitle(data);
  if (returnBlob) return { filename, blob };
  saveAs(blob, filename);
}
