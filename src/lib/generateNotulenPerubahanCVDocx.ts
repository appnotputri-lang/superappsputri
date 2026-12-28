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
  PageBreak,
  TabStopType,
} from "docx";
import { saveAs } from "file-saver";
import { PerubahanCVData, Pesero, PERUBAHAN_CV_AGENDA_KEYS } from "../../types";
import { perubahanToCvProfile, diffPeseros, hasAnyAgenda } from "./perubahanCvContentBlocks";
import { cleanCompanyName, formatNumber, terbilang } from "./formatter";
import { parseKbliDescription } from "./kbliConstants";

const FONT = "Arial";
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

interface Run { text: string; bold?: boolean; underline?: boolean; size?: number; font?: string; color?: string }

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
      (r) => new TextRun({ text: r.text, font: r.font || FONT, size: r.size || SIZE, bold: !!r.bold, color: r.color, underline: r.underline ? {} : undefined })
    ),
    alignment: opts?.align ?? AlignmentType.JUSTIFIED,
    spacing: { before: 0, after: opts?.after ?? 0, line: 360 },
    indent: opts?.numbering
      ? undefined
      : {
          left: opts?.left ?? 0,
          right: opts?.right ?? 0,
          hanging: opts?.hanging ?? 0,
        },
    numbering: opts?.numbering ? { reference: opts.numbering, level: 0 } : undefined,
  });
}

function heading(roman: string, title: string, first = false): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: { before: first ? 0 : 240, after: 0, line: 360 },
    children: [new TextRun({ text: `${roman}. ${title}`, font: FONT, size: SIZE, bold: true })],
  });
}

function blank(): Paragraph {
  return para([{ text: "" }]);
}

function jabatanPesero(p: Pesero, pengurusIndex: number): string {
  if (p.jabatan) return p.jabatan;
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
  const namaBaru = cleanCompanyName(newP.namaCV || oldP.namaCV || "").toUpperCase();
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
  children.push(para([{ text: "NOTULEN", bold: true }], { align: AlignmentType.CENTER }));
  children.push(para([{ text: "RAPAT PERSERO", bold: true }], { align: AlignmentType.CENTER }));
  children.push(para([{ text: `CV. ${namaBaru}`, bold: true, underline: true }], { align: AlignmentType.CENTER }));
  children.push(blank());

  // ── I. RAPAT ──
  children.push(heading("I", "RAPAT", true));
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
    `diadakan pada hari ${hariNama(data.rapatTanggal || data.tanggal)}, tanggal ${tglPanjang(data.rapatTanggal || data.tanggal)}, bertempat di Kantor Perseroan, pukul ${jamTitik(data.rapatWaktu || data.waktu)} WIB.`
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
    {}
  ));
  children.push(blank());

  // ── II. PESERTA RAPAT ──
  children.push(heading("II", "PESERTA RAPAT"));
  children.push(para([{ text: "Rapat tersebut dihadiri oleh:" }]));
  peseros.forEach((p, idx) => {
    children.push(para(identitasPesero(p), { numbering: "peserta" }));
    children.push(para(
      [{ text: `Dalam hal ini hadir selaku ${jabatanList[idx]}${p.role === "PENGURUS" ? " Perseroan" : ""}${idx === peseros.length - 1 ? "." : ";"}` }],
      { numbering: "peserta-sub" }
    ));
  });
  children.push(blank());

  // ── III. KETUA RAPAT ──
  children.push(heading("III", "KETUA RAPAT"));
  children.push(para([
    { text: `${ketuaSal} ` },
    { text: ketuaNama, bold: true },
    { text: " tersebut diatas, bertindak sebagai ketua rapat." },
  ], {}));
  children.push(blank());

  // ── IV. AGENDA RAPAT ──
  children.push(heading("IV", "AGENDA RAPAT"));
  children.push(para([{ text: "Rapat ini diadakan dengan agenda rapat sebagai berikut :" }], {}));
  for (const key of PERUBAHAN_CV_AGENDA_KEYS) {
    if (data.agenda?.[key]) {
      children.push(para([{ text: AGENDA_NOTULEN[key] }], { numbering: "agenda" }));
    }
  }
  children.push(blank());

  // ── V. JALANNYA RAPAT ──
  children.push(heading("V", "JALANNYA RAPAT"));
  children.push(para([{
    text: `Ketua Rapat menyatakan bahwa dalam Rapat ini telah hadir seluruh pesero Perseroan, yaitu sebanyak ${peseros.length} (${terbilang(peseros.length)}) orang pesero.`,
  }], { after: 120 }));
  children.push(para([{
    text: "Oleh karena itu, Ketua Rapat menyatakan Rapat ini sah dan berhak mengambil keputusan yang sah dan mengikat Perseroan mengenai hal-hal yang dibicarakan dalam Rapat.",
  }], { after: 120 }));

  // ── VI. KEPUTUSAN-KEPUTUSAN ──
  children.push(heading("VI", "KEPUTUSAN-KEPUTUSAN"));
  children.push(para([{
    text: "Oleh karena agenda rapat telah diketahui dan dipahami sepenuhnya oleh para hadirin, maka setelah memberikan penjelasan-penjelasan yang diperlukan sehubungan dengan rapat ini, ketua rapat langsung saja mengusulkan kepada rapat untuk mengambil keputusan-keputusan dan selanjutnya, Rapat dengan suara bulat memutuskan dan menetapkan sebagai berikut :",
  }], {}));

  const keputusan = (runs: Run[], kuasa = false) => {
    children.push(para(runs, { numbering: "keputusan" }));
  };

  if (data.agenda?.nama) {
    keputusan([{
      text: `Menyetujui dan memutuskan untuk merubah nama perseroan yang semula CV. ${namaLama} menjadi CV. ${namaBaru}.`,
    }]);
  }

  if (data.agenda?.kedudukan) {
    // Narasi sama persis akta: semula : / alamat lama / Menjadi : / alamat baru.
    keputusan([{ text: "Menyetujui dan memutuskan untuk merubah alamat perseroan yang semula :" }]);
    children.push(para([{ text: `${oldP.alamatLengkapCV || "............................"}${oldP.kotaKedudukan ? `, ${oldP.kotaKedudukan}` : ""}.` }], { left: 426 }));
    children.push(para([{ text: "Menjadi :", bold: true }], { left: 426 }));
    children.push(para([{ text: `${newP.alamatLengkapCV || "............................"}${newP.kotaKedudukan ? `, ${newP.kotaKedudukan}` : ""}.` }], { left: 426 }));
  }

  if (data.agenda?.kbli) {
    keputusan([{ text: "Menyetujui dan memutuskan untuk mengubah ketentuan Pasal 3 Anggaran Dasar Perseroan mengenai Maksud dan Tujuan serta Kegiatan Usaha, sehingga selanjutnya menjadi berbunyi sebagai berikut :" }]);
    children.push(para([{ text: "Maksud dan Tujuan Perseroan adalah berusaha dalam bidang :" }], { numbering: "kbli-sub" }));
    const bidang: string[] = [];
    for (const item of newP.kbliItems || []) {
      const cat = (item.categoryName || "").trim();
      if (cat && !bidang.some((b) => b.toLowerCase() === cat.toLowerCase())) bidang.push(cat.toUpperCase());
    }
    if (bidang.length === 0 && newP.mainActivityDescription) bidang.push(newP.mainActivityDescription.toUpperCase());
    for (const b of bidang) {
      children.push(para([{ text: b }], { numbering: "bidang" }));
    }
    children.push(para([{ text: "Untuk mencapai maksud dan tujuan tersebut diatas, perseroan dapat melaksanakan kegiatan usaha sebagai berikut :" }], { numbering: "kbli-sub" }));
    let kbliFirst = true;
    for (const item of newP.kbliItems || []) {
      const code = item.code || item.id || "";
      const title = (item.name || item.description || "").toUpperCase();
      children.push(para([{ text: `${code} - ${title};`, bold: true }], { after: kbliFirst ? 0 : 60, numbering: "kbli" }));
      kbliFirst = false;
      const uraian = (item.uraian || item.description || "").trim();
      if (uraian && uraian.toUpperCase() !== title) {
        // Data uraian CV menulis butir sebagai "-kegiatan" tanpa spasi/baris
        // baru; normalkan dulu supaya parser RUPS LB memecahnya jadi butir.
        const uraianNorm = uraian.replace(/\s+-(?=[a-z])/g, "\n- ");
        for (const line of parseKbliDescription(uraianNorm)) {
          if (line.isBullet) {
            children.push(new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              spacing: { before: 0, after: 0, line: 360 },
              indent: { left: 1134 + 283, hanging: 283 },
              tabStops: [{ type: TabStopType.LEFT, position: 1134 + 283 }],
              children: [
                new TextRun({ text: "-\t", font: FONT, size: SIZE }),
                new TextRun({ text: line.text, font: FONT, size: SIZE }),
              ],
            }));
          } else {
            children.push(para([{ text: line.text }], { left: 1134 }));
          }
        }
      }
    }
  }

  if (data.agenda?.pesero || data.agenda?.pengurus) {
    // Narasi sama persis akta: satu keputusan gabungan pesero + pengurus,
    // ditutup daftar susunan lengkap selaku jabatan.
    const d = diffPeseros(oldP.peseros || [], peseros);
    const segs: string[] = [];
    if (d.added.length > 0) {
      segs.push(`pesero yang masuk : ${d.added.map((p) => `${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()}`).join("; ")}`);
    }
    if (d.removed.length > 0) {
      segs.push(`pesero yang keluar : ${d.removed.map((p) => `${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()}`).join("; ")}`);
    }
    keputusan([{
      text: `Menyetujui dan memutuskan perubahan susunan pesero dan pengurus perseroan${segs.length ? `, yaitu ${segs.join(", dan ")}` : ""}, sehingga susunan pesero perseroan menjadi sebagai berikut :`,
    }]);
    peseros.forEach((p, idx) => {
      children.push(para(
        [{ text: `${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()} selaku ${jabatanList[idx]}${p.role === "PENGURUS" ? " Perseroan" : ""};` }],
        { numbering: "susunan" }
      ));
    });
    if (d.removed.length > 0) {
      const keluar = d.removed.map((p) => `${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()}`).join(" dan ");
      const bertahan = peseros.map((p) => `${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()}`).join(" dan ");
      const peran = (p: any) => p.role === "PENGURUS" ? "Pesero Aktif/Direktur" : "Pesero Pasif/Komanditer";
      keputusan([{ text: `1. Pengunduran Diri dan Acquit et Décharge` }]);
      keputusan([{
        text: `Menyetujui dan memutuskan bahwa sehubungan dengan pengunduran diri ${keluar}, telah dilakukan perhitungan sebagaimana mestinya. ${d.removed.length > 1 ? "Keduanya" : "Yang bersangkutan"} menyatakan telah menerima hak bagian mereka atas modal dan kekayaan perseroan lainnya, sehingga tidak lagi mempunyai sangkut paut dengan perseroan serta dibebaskan dari segala urusan dan tanggung jawab perseroan. Antara ${keluar} di satu pihak dengan ${bertahan} di lain pihak sudah tidak terdapat lagi tagihan dan/atau tuntutan dalam bentuk apa pun, sehingga para pihak saling memberikan pelunasan dan pembebasan sepenuhnya (acquit et décharge). Segala beban serta utang perseroan yang timbul sebelum tanggal pengunduran diri tersebut tetap menjadi tanggung jawab pesero pengurus perseroan.`,
      }]);
      keputusan([{ text: `2. Perubahan Pemasukan Modal` }]);
      d.removed.forEach((p) => {
        keputusan([{
          text: `Menyetujui dan memutuskan penarikan seluruh pemasukan modal ${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()} (semula ${peran(p)}) sebesar Rp${formatNumber(p.modalContribution || 0)},- (${terbilang(p.modalContribution || 0)} rupiah), sehingga bagian modalnya menjadi nihil.`,
        }]);
      });
      d.added.forEach((p) => {
        keputusan([{
          text: `Menyetujui dan memutuskan penyetoran pemasukan modal ${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()} (sebagai ${peran(p)}) sebesar Rp${formatNumber(p.modalContribution || 0)},- (${terbilang(p.modalContribution || 0)} rupiah).`,
        }]);
      });
      d.modalChanged.forEach((c) => {
        keputusan([{
          text: `Menyetujui dan memutuskan perubahan pemasukan modal ${c.next.salutation || "Tuan"} ${(c.next.name || "").toUpperCase()} (${peran(c.next)}) dari Rp${formatNumber(c.old.modalContribution || 0)},- (${terbilang(c.old.modalContribution || 0)} rupiah) menjadi Rp${formatNumber(c.next.modalContribution || 0)},- (${terbilang(c.next.modalContribution || 0)} rupiah).`,
        }]);
      });
      keputusan([{ text: `3. Susunan Modal Setelah Perubahan` }]);
      keputusan([{
        text: `Menyetujui dan memutuskan bahwa setelah perubahan tersebut, susunan modal perseroan menjadi sebagai berikut (dengan jumlah modal perseroan ${(oldP.modalTotal || 0) === (newP.modalTotal || 0) ? "tetap " : ""}Rp${formatNumber(newP.modalTotal || 0)},- / ${terbilang(newP.modalTotal || 0)} rupiah):`,
      }]);
      peseros.forEach((p) => {
        keputusan([{
          text: `${p.salutation || "Tuan"} ${(p.name || "").toUpperCase()}: Rp${formatNumber(p.modalContribution || 0)},- (${terbilang(p.modalContribution || 0)} rupiah)`,
        }]);
      });
    }
  }

  if (data.agenda?.modal) {
    keputusan([{
      text: (oldP.modalTotal || 0) === (newP.modalTotal || 0)
        ? `Menyetujui dan memutuskan modal perseroan tetap sebesar Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah), yang diubah adalah komposisi pemasukan masing-masing pesero.`
        : `Menyetujui dan memutuskan untuk merubah modal perseroan yang semula sebesar Rp. ${formatNumber(oldP.modalTotal || 0)},- (${terbilang(oldP.modalTotal || 0)} rupiah) menjadi sebesar Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah).`,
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
    text: `Akhirnya, oleh karena sudah tidak ada hal-hal lain yang perlu dibicarakan lagi, maka Ketua Rapat menutup Rapat ini pada jam ${jamTambahSatu(data.rapatWaktu || data.waktu)} WIB.`,
  }], {}));
  children.push(blank());
  children.push(para([{ text: "KETUA RAPAT,", bold: true }]));
  children.push(blank());
  children.push(para([{ text: "Meterai Rp.10.000,- + cap perusahaan", size: 16, color: "FF0000" }]));
  children.push(blank());
  children.push(para([{ text: ketuaNama, bold: true, underline: true }]));
  children.push(para([{ text: ketuaJabatan, bold: true }]));
  children.push(blank());
  children.push(para([{ text: "TANDA TANGAN PESERTA RAPAT :", bold: true }]));
  children.push(blank());
  children.push(blank());
  peseros.forEach((p, idx) => {
    if (idx === ketuaIdx) return;
    children.push(para([
      { text: `${(p.name || "").toUpperCase()} `, bold: true },
      { text: "…………………………..", bold: true },
    ], { numbering: "tanda-tangan" }));
    children.push(blank());
    children.push(blank());
    children.push(blank());
  });

  // ── DAFTAR HADIR (selalu halaman terpisah, seperti RUPS LB) ──
  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(para([{ text: "DAFTAR HADIR", bold: true }], { align: AlignmentType.CENTER, after: 120 }));
  children.push(para([{ text: "RAPAT PERSERO", bold: true }], { align: AlignmentType.CENTER, after: 120 }));
  children.push(para([{ text: `CV. ${namaBaru}`, bold: true }], { align: AlignmentType.CENTER, after: 120 }));
  children.push(para([{ text: `TANGGAL ${tglPanjang(data.rapatTanggal || data.tanggal)}`, bold: true }], { align: AlignmentType.CENTER, after: 480 }));

  const colWidths = [600, 2500, 2500, 2904];
  const cell = (text: string, bold = false, center = false, col = 0) =>
    new TableCell({
      width: { size: colWidths[col], type: WidthType.DXA },
      children: [para([{ text, bold }], { align: center ? AlignmentType.CENTER : AlignmentType.LEFT, right: 0 })],
    });
  const border = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
  const table = new Table({
    width: { size: 8504, type: WidthType.DXA },
    columnWidths: colWidths,
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
    rows: [
      new TableRow({
        height: { value: 720, rule: HeightRule.ATLEAST },
        children: [cell("NO", true, true, 0), cell("NAMA", true, true, 1), cell("KEDUDUKAN", true, true, 2), cell("TANDATANGAN", true, true, 3)],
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
        { reference: "peserta", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 426, 426)] },
        { reference: "peserta-sub", levels: [numLevel(LevelFormat.BULLET, "-", 709, 283)] },
        { reference: "agenda", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 426, 426)] },
        { reference: "keputusan", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 426, 426)] },
        { reference: "susunan", levels: [numLevel(LevelFormat.BULLET, "-", 709, 283)] },
        { reference: "bidang", levels: [numLevel(LevelFormat.BULLET, "-", 1134, 283)] },
        { reference: "kbli-sub", levels: [numLevel(LevelFormat.DECIMAL, "%1)", 851, 426)] },
        { reference: "kbli", levels: [numLevel(LevelFormat.BULLET, "-", 1134, 283)] },
        { reference: "tanda-tangan", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 426, 426)] },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 },
          },
        },
        headers: {
          default: new Header({
            children: [para([{ text: "KOP SURAT CV", bold: true, size: 24, color: "E06666" }], { align: AlignmentType.CENTER, after: 240 })],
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
