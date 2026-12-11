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

interface Run { text: string; bold?: boolean; underline?: boolean }

function para(runs: Run[], opts?: { align?: (typeof AlignmentType)[keyof typeof AlignmentType]; indentLeft?: number; hanging?: number; after?: number }): Paragraph {
  return new Paragraph({
    children: runs.map(
      (r) => new TextRun({ text: r.text, font: FONT, size: SIZE, bold: !!r.bold, underline: r.underline ? {} : undefined })
    ),
    alignment: opts?.align ?? AlignmentType.JUSTIFIED,
    spacing: { ...SPACING, after: opts?.after ?? 0 },
    indent: opts?.indentLeft || opts?.hanging
      ? { left: opts?.indentLeft || 0, hanging: opts?.hanging || 0 }
      : undefined,
  });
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
  children.push(para([{ text: "Notulen", bold: true, underline: true }], { align: AlignmentType.CENTER }));
  children.push(blank());
  children.push(para([{ text: `CV. ${namaBaru}`, bold: true }], { align: AlignmentType.CENTER }));
  children.push(para([{ text: "-----------------------------------------------------------------------------------------------------------", bold: true }], { align: AlignmentType.CENTER }));
  children.push(blank());

  // ── I. RAPAT ──
  children.push(para([{ text: "I. " }, { text: "RAPAT", bold: true, underline: true }]));
  children.push(blank());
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
  children.push(para([{ text: riwayat.join(", ") }]));
  children.push(blank());

  // ── II. PESERTA RAPAT ──
  children.push(para([{ text: "II. " }, { text: "PESERTA RAPAT", bold: true, underline: true }]));
  children.push(blank());
  children.push(para([{ text: "Bahwa dalam rapat telah hadir dan/atau mewakili antara lain :" }]));
  children.push(blank());
  peseros.forEach((p, idx) => {
    children.push(para([{ text: `${idx + 1}. ` }, ...identitasPesero(p)], { indentLeft: 720, hanging: 360 }));
    children.push(blank());
    children.push(para([{ text: "-   Dalam hal ini hadir selaku :" }], { indentLeft: 720 }));
    children.push(blank());
    children.push(para([{ text: `-   a. ${jabatanList[idx]}${p.role === "PENGURUS" ? " Perseroan" : ""}${idx === peseros.length - 1 ? "." : ";"}` }], { indentLeft: 720 }));
    children.push(blank());
  });

  // ── III. KETUA RAPAT ──
  children.push(para([{ text: "III. " }, { text: "KETUA RAPAT", bold: true, underline: true }]));
  children.push(blank());
  children.push(para([
    { text: `${ketuaSal} ` },
    { text: ketuaNama, bold: true },
    { text: " tersebut diatas, bertindak sebagai ketua rapat." },
  ]));
  children.push(blank());

  // ── IV. AGENDA RAPAT ──
  children.push(para([{ text: "IV. " }, { text: "AGENDA RAPAT", bold: true, underline: true }]));
  children.push(blank());
  children.push(para([{ text: "Rapat ini diadakan dengan agenda rapat sebagai berikut :" }]));
  children.push(blank());
  for (const key of PERUBAHAN_CV_AGENDA_KEYS) {
    if (data.agenda?.[key]) {
      children.push(para([{ text: `-   ${AGENDA_NOTULEN[key]}` }], { indentLeft: 720, hanging: 360 }));
    }
  }
  children.push(blank());

  // ── V. KEPUTUSAN-KEPUTUSAN ──
  children.push(para([{ text: "V. " }, { text: "KEPUTUSAN-KEPUTUSAN", bold: true, underline: true }]));
  children.push(blank());
  children.push(para([{
    text: "Oleh karena agenda rapat telah diketahui dan dipahami sepenuhnya oleh para hadirin, maka setelah memberikan penjelasan-penjelasan yang diperlukan sehubungan dengan rapat ini, ketua rapat langsung saja mengusulkan kepada rapat untuk mengambil keputusan-keputusan dan selanjutnya, Rapat dengan suara bulat memutuskan dan menetapkan sebagai berikut :",
  }]));
  children.push(blank());

  let nomor = 0;
  const keputusan = (runs: Run[]) => {
    nomor += 1;
    children.push(para([{ text: `${nomor}. ` }, ...runs], { indentLeft: 720, hanging: 360 }));
    children.push(blank());
  };

  if (data.agenda?.nama) {
    keputusan([{
      text: `Menyetujui dan memutuskan untuk merubah nama perseroan yang semula CV. ${namaLama} menjadi CV. ${namaBaru}.`,
    }]);
  }

  if (data.agenda?.kedudukan) {
    keputusan([{ text: "Menyetujui dan memutuskan untuk merubah alamat perseroan yang semula :" }]);
    children.push(para([{ text: `${oldP.alamatLengkapCV || "............................"}${oldP.kotaKedudukan ? `, ${oldP.kotaKedudukan}` : ""}.` }], { indentLeft: 720 }));
    children.push(blank());
    children.push(para([{ text: "Menjadi :", bold: true }], { indentLeft: 720 }));
    children.push(blank());
    children.push(para([{ text: `${newP.alamatLengkapCV || "............................"}${newP.kotaKedudukan ? `, ${newP.kotaKedudukan}` : ""}` }], { indentLeft: 720 }));
    children.push(blank());
  }

  if (data.agenda?.kbli) {
    keputusan([{ text: "Menyetujui dan memutuskan untuk merubah maksud dan tujuan serta kegiatan usaha, menjadi sebagai berikut :" }]);
    children.push(para([{ text: "1. Maksud dan tujuan Perseroan ialah berusaha dalam bidang :" }], { indentLeft: 720, hanging: 360 }));
    children.push(blank());
    const bidang: string[] = [];
    for (const item of newP.kbliItems || []) {
      const cat = (item.categoryName || "").trim();
      if (cat && !bidang.some((b) => b.toLowerCase() === cat.toLowerCase())) bidang.push(toTitleCase(cat));
    }
    if (bidang.length === 0 && newP.mainActivityDescription) bidang.push(newP.mainActivityDescription);
    for (const b of bidang) {
      children.push(para([{ text: `-   ${b}` }], { indentLeft: 1080, hanging: 360 }));
    }
    children.push(blank());
    children.push(para([{ text: "2. Untuk mencapai maksud dan tujuan tersebut di atas Perseroan dapat melaksanakan kegiatan usaha sebagai berikut :" }], { indentLeft: 720, hanging: 360 }));
    children.push(blank());
    for (const item of newP.kbliItems || []) {
      const code = item.code || item.id || "";
      const title = (item.name || item.description || "").toUpperCase();
      children.push(para([{ text: `-   ${code} - ${title};`, bold: true }], { indentLeft: 1080, hanging: 360 }));
      children.push(blank());
      const uraian = (item.uraian || item.description || "").trim();
      if (uraian && uraian.toUpperCase() !== title) {
        children.push(para([{ text: uraian }], { indentLeft: 1080 }));
        children.push(blank());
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
  ]);

  // ── VII. PENUTUP ──
  children.push(para([{ text: "VII. " }, { text: "PENUTUP", bold: true, underline: true }]));
  children.push(blank());
  children.push(para([{
    text: `Akhirnya, oleh karena sudah tidak ada hal-hal lain yang perlu dibicarakan lagi, maka Ketua Rapat menutup Rapat ini pada jam ${jamTambahSatu(data.waktu)} WIB.`,
  }]));
  children.push(blank());
  children.push(blank());
  children.push(para([{ text: "KETUA RAPAT,", bold: true }]));
  children.push(blank());
  children.push(para([{ text: "Meterai Rp.10.000,-" }]));
  children.push(para([{ text: "Dan cap perusahaan" }]));
  children.push(blank());
  children.push(blank());
  children.push(blank());
  children.push(para([{ text: ketuaNama, bold: true, underline: true }]));
  children.push(para([{ text: ketuaJabatan, bold: true }]));
  children.push(blank());
  children.push(para([{ text: "TANDA TANGAN PESERTA RAPAT :", bold: true, underline: true }]));
  children.push(blank());
  let sigNo = 0;
  peseros.forEach((p, idx) => {
    if (idx === ketuaIdx) return;
    sigNo += 1;
    children.push(para([
      { text: `${sigNo}. ` },
      { text: `${(p.name || "").toUpperCase()}  `, bold: true },
      { text: "………………………….." },
    ], { indentLeft: 720, hanging: 360 }));
    children.push(blank());
  });

  // ── DAFTAR HADIR ──
  children.push(blank());
  children.push(para([{ text: "DAFTAR HADIR", bold: true, underline: true }], { align: AlignmentType.CENTER }));
  children.push(blank());
  children.push(para([{ text: `CV. ${namaBaru}`, bold: true }], { align: AlignmentType.CENTER }));
  children.push(blank());
  children.push(para([{ text: `TANGGAL ${tglPanjang(data.tanggal).toUpperCase()}`, bold: true }], { align: AlignmentType.CENTER }));
  children.push(blank());

  const cell = (text: string, bold = false, center = false) =>
    new TableCell({
      children: [para([{ text, bold }], { align: center ? AlignmentType.CENTER : AlignmentType.LEFT })],
    });
  const border = { style: BorderStyle.SINGLE, size: 6, color: "000000" };
  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
    rows: [
      new TableRow({
        children: [cell("NO", true, true), cell("NAMA", true, true), cell("KEDUDUKAN", true, true), cell("TANDATANGAN", true, true)],
      }),
      ...peseros.map((p, idx) =>
        new TableRow({
          children: [
            cell(`${idx + 1}.`, false, true),
            cell((p.name || "").toUpperCase(), true),
            cell(jabatanList[idx]),
            cell(""),
          ],
        })
      ),
    ],
  });
  children.push(table);

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1276, right: 630, bottom: 993, left: 1800 },
          },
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
