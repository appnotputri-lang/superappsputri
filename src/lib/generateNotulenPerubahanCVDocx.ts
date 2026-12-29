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
  if (p.role === "KOMANDITER") return "Pesero Pasif/Komanditer";
  return pengurusIndex === 0 ? "Direktur Utama" : "Direktur";
}

function alamatPesero(p: Pesero): string {
  if (typeof p.address === "string") return p.address;
  const a = p.address || ({} as any);
  const parts: string[] = [];
  if (a.fullAddress) parts.push(a.fullAddress);
  if (a.rt && a.rw) parts.push(`RT ${a.rt}/RW ${a.rw}`);
  else if (a.rt) parts.push(`RT ${a.rt}`);
  else if (a.rw) parts.push(`RW ${a.rw}`);
  if (a.kelurahan) parts.push(a.kelurahan);
  if (a.kecamatan) parts.push(a.kecamatan);
  if (a.city) parts.push(a.city);
  if (a.province) parts.push(a.province);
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
  kedudukan: "Perubahan tempat kedudukan dan alamat perseroan;",
  kbli: "Perubahan maksud dan tujuan serta kegiatan usaha (KBLI);",
  pesero: "Perubahan susunan pesero, pengurus, dan modal perseroan;",
  pengurus: "Pengunduran diri, dan perubahan pemasukan modal perseroan;",
  modal: "Pemberian kuasa untuk menyatakan keputusan Rapat dalam akta Notaris.",
  jangkaWaktu: "Perubahan jangka waktu berdirinya perseroan",
};

function notarisPendirianWording(data: any): string {
  const name = (data.aktaPendirianNotaris || '').trim();
  if (!name) return '............................';
  const title = (data.aktaPendirianNotarisTitle || '').trim();
  const domicile = (data.aktaPendirianNotarisDomicile || '').trim();
  if (/^Notaris\b/i.test(name) || /,\s*Notaris\b/i.test(name)) return name;
  return `${name}${title ? `, ${title}` : ''}${domicile ? `, Notaris di ${domicile}` : ''}`;
}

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
  // Rapat dihadiri pengurus/pesero lama; pesero masuk baru muncul di keputusan.
  const peserta = (oldP.peseros && oldP.peseros.length ? oldP.peseros : peseros) as typeof peseros;
  let pengurusCounter = 0;
  const jabatanList = peserta.map((p) => jabatanPesero(p, p.role === "PENGURUS" ? pengurusCounter++ : -1));
  const ketuaIdx = Math.max(0, peserta.findIndex((p) => p.role === "PENGURUS"));
  const ketua = peserta[ketuaIdx];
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
    `Rapat Persero CV. ${namaLama} (selanjutnya disebut sebagai "Rapat"), perseroan komanditer yang berkedudukan di ${oldP.kotaKedudukan || newP.kotaKedudukan || "............................"}, sebagaimana dinyatakan dalam Akta Pendirian tertanggal ${tglPanjang(data.aktaPendirianTanggal)}, Nomor ${data.aktaPendirianNomor || "............................"} yang dibuat di hadapan ${notarisPendirianWording(data)}`
  );
  if (data.pendaftaranPnNomor || data.pendaftaranPnTanggal) {
    riwayat.push(
      `telah didaftarkan dan dicatat dalam Register di Kepaniteraan Pengadilan Negeri ${data.pendaftaranPnKota || oldP.kotaKedudukan || ""} tertanggal ${tglPanjang(data.pendaftaranPnTanggal)}, Nomor ${data.pendaftaranPnNomor || "............................"}`
    );
  }
  if (data.sabhPencatatanNomor) {
    riwayat.push(
      `dan telah didaftarkan serta dicatat dalam Sistem Administrasi Badan Usaha berdasarkan Surat Keterangan Pencatatan Pendaftaran Nomor ${data.sabhPencatatanNomor}`
    );
  }
  if (data.aktaPerubahanTerakhirNomor || data.aktaPerubahanTerakhirTanggal) {
    let seg = `telah mengalami perubahan berdasarkan Akta perubahan tanggal ${tglPanjang(data.aktaPerubahanTerakhirTanggal)}, No. ${data.aktaPerubahanTerakhirNomor || "............................"} dibuat di hadapan ${data.aktaPerubahanTerakhirNotaris || "............................"}`;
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
  peserta.forEach((p, idx) => {
    const peran = p.role === "PENGURUS" ? `Pesero Aktif / ${jabatanList[idx]} Perseroan` : "Pesero Pasif / Komanditer";
    children.push(para(
      [...identitasPesero(p).slice(0, -1), { text: ` ${identitasPesero(p).slice(-1)[0].text.replace(/;$/, "")}, dalam hal ini hadir selaku ${peran}${idx === peserta.length - 1 ? "." : ";"}` }],
      { numbering: "peserta" }
    ));
  });
  const undangan = (newP.peseros || []).filter((p: any) => (data.undanganPeseroIds || []).includes(p.id));
  if (undangan.length > 0) {
    children.push(para([{ text: "Turut hadir sebagai undangan:" }]));
    undangan.forEach((p: any, idx: number) => {
      children.push(para(
        [...identitasPesero(p).slice(0, -1), { text: ` ${identitasPesero(p).slice(-1)[0].text.replace(/;$/, "")}, dalam hal ini hadir sebagai undangan${idx === undangan.length - 1 ? "." : ";"}` }],
        { numbering: "undangan" }
      ));
    });
  }
  children.push(blank());

  // ── III. KETUA RAPAT ──
  children.push(heading("III", "KETUA RAPAT"));
  children.push(para([
    { text: `${ketuaSal} ` },
    { text: ketuaNama, bold: true },
    { text: " tersebut di atas bertindak sebagai Ketua Rapat." },
  ], {}));
  children.push(blank());

  // ── IV. AGENDA RAPAT ──
  children.push(heading("IV", "AGENDA RAPAT"));
  children.push(para([{ text: "Rapat ini diadakan dengan agenda sebagai berikut:" }], {}));
  const agendaItems: string[] = [];
  if (data.agenda?.nama) agendaItems.push(AGENDA_NOTULEN.nama);
  if (data.agenda?.kedudukan) agendaItems.push(AGENDA_NOTULEN.kedudukan);
  if (data.agenda?.kbli) agendaItems.push(AGENDA_NOTULEN.kbli);
  if (data.agenda?.pesero) {
    agendaItems.push(AGENDA_NOTULEN.pesero);
  } else if (data.agenda?.pengurus) agendaItems.push(AGENDA_NOTULEN.pengurus);
  if (data.agenda?.modal && !data.agenda?.pesero) agendaItems.push("Perubahan modal perseroan;");
  if (data.agenda?.jangkaWaktu) agendaItems.push(AGENDA_NOTULEN.jangkaWaktu);
  agendaItems.push(AGENDA_NOTULEN.modal);
  agendaItems.forEach((item) => children.push(para([{ text: item }], { numbering: "agenda" })));
  children.push(blank());

  // ── V. JALANNYA RAPAT ──
  children.push(heading("V", "JALANNYA RAPAT"));
  children.push(para([{
    text: `Ketua Rapat menyatakan bahwa dalam Rapat ini telah hadir seluruh pesero Perseroan, yaitu sebanyak ${peserta.length} (${terbilang(peserta.length)}) orang pesero. Oleh karena itu, Ketua Rapat menyatakan Rapat ini sah dan berhak mengambil keputusan yang sah serta mengikat Perseroan mengenai hal-hal yang dibicarakan dalam Rapat.`,
  }], { after: 120 }));

  // ── VI. KEPUTUSAN-KEPUTUSAN ──
  children.push(heading("VI", "KEPUTUSAN-KEPUTUSAN"));
  children.push(para([{
    text: "Oleh karena agenda Rapat telah diketahui dan dipahami sepenuhnya oleh para hadirin, maka setelah memberikan penjelasan-penjelasan yang diperlukan sehubungan dengan Rapat ini, Ketua Rapat mengusulkan kepada Rapat untuk mengambil keputusan-keputusan. Selanjutnya, Rapat dengan suara bulat memutuskan dan menetapkan hal-hal sebagai berikut:",
  }], {}));

  const keputusan = (runs: Run[], kuasa = false) => {
    children.push(para(runs, { numbering: "keputusan" }));
  };
  // Judul keputusan bernomor sendiri, isi di paragraf bawahnya.
  const keputusanJudul = (judul: string, isi: Run[]) => {
    children.push(para([{ text: judul }], { numbering: "keputusan" }));
    children.push(para(isi, { left: 426 }));
  };

  if (data.agenda?.nama) {
    keputusan([{
      text: `Menyetujui dan memutuskan untuk mengubah nama perseroan yang semula CV. ${namaLama} menjadi CV. ${namaBaru}.`,
    }]);
  }

  if (data.agenda?.kedudukan) {
    // Narasi sama persis akta: semula : / alamat lama / Menjadi : / alamat baru.
    keputusanJudul("Perubahan Tempat Kedudukan dan Alamat Perseroan", [{ text: `Menyetujui dan memutuskan untuk mengubah tempat kedudukan dan alamat Perseroan (Pasal ${data.pasalKedudukan || '1'} Anggaran Dasar), yang semula berkedudukan di ${oldP.kotaKedudukan || ""} beralamat di ${oldP.alamatLengkapCV || ""}, ${oldP.kotaKedudukan || ""}, menjadi berkedudukan di ${newP.kotaKedudukan || ""} dengan alamat:` }]);
    children.push(para([{ text: `${newP.alamatLengkapCV || "............................"}.` }], { left: 426 }));
  }

  if (data.agenda?.kbli) {
    keputusanJudul("Perubahan Maksud dan Tujuan serta Kegiatan Usaha", [{ text: "Menyetujui dan memutuskan untuk mengubah ketentuan Pasal ${data.pasalKbli || '2'} Anggaran Dasar Perseroan mengenai Maksud dan Tujuan serta Kegiatan Usaha, sehingga selanjutnya menjadi berbunyi sebagai berikut :" }]);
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
    children.push(para([{ text: "Untuk mencapai maksud dan tujuan tersebut di atas, Perseroan dapat melaksanakan kegiatan usaha sebagai berikut :" }], { numbering: "kbli-sub" }));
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
    const d = diffPeseros(oldP.peseros || [], peseros);
    const nama = (x: any) => `${x.salutation || "Tuan"} ${(x.name || "").toUpperCase()}`;
    const peran = (x: any) => x.role === "PENGURUS" ? "Pesero Aktif/Direktur Utama" : "Pesero Pasif/Komanditer";
    const isiPara = (runs: Run[]) => children.push(para(runs, { left: 426 }));
    const keluar = d.removed.map(nama).join(" dan ");
    const masuk = d.added.map(nama).join(" dan ");
    const bertahanMasuk = peseros.filter((x: any) => !d.added.some((a: any) => a.id === x.id)).map(nama).join(" dan ");
    children.push(para([{ text: "PERUBAHAN SUSUNAN PESERO, PENGURUS, DAN MODAL PERSEROAN", bold: true }], { numbering: "keputusan" }));
    if (d.removed.length > 0) {
      isiPara([{ text: `Rapat menyetujui pengunduran diri ${keluar}, masing-masing selaku Pesero Pasif/Komanditer Perseroan. Sehubungan dengan pengunduran diri tersebut, para pesero menyatakan bahwa hak-hak ${d.removed.length > 1 ? "kedua" : ""} pesero yang mengundurkan diri, termasuk hak atas pemasukan modal dan bagian kekayaan Perseroan lainnya, telah diperhitungkan dan diselesaikan sebagaimana mestinya.` }]);
      isiPara([{ text: `Para pihak menyatakan bahwa antara ${keluar} di satu pihak dengan Perseroan di pihak lain, tidak terdapat lagi tagihan dan/atau tuntutan dalam bentuk apa pun yang berkaitan dengan kedudukan dan keikutsertaan ${d.removed.length > 1 ? "kedua" : ""} pesero yang mengundurkan diri dalam Perseroan. Sehubungan dengan hal tersebut, para pihak sepakat untuk saling memberikan pelunasan dan pembebasan sepenuhnya (acquit et décharge), dengan tetap memperhatikan tanggung jawab masing-masing pihak berdasarkan ketentuan peraturan perundang-undangan yang berlaku atas kewajiban Perseroan yang timbul sebelum tanggal pengunduran diri.` }]);
    }
    isiPara([{ text: `Selanjutnya, ${d.added.length ? `rapat menyetujui masuknya ${masuk} sebagai pesero baru Perseroan dalam kedudukannya sebagai ${peran(d.added[0])}. Dengan adanya ${d.removed.length ? "pengunduran diri tersebut dan masuknya pesero baru, " : ""}rapat menyetujui` : "rapat menyetujui"} perubahan susunan pesero dan pengurus Perseroan menjadi sebagai berikut:` }]);
    peseros.forEach((x) => {
      children.push(para([{ text: `${nama(x)}, selaku ${peran(x)} Perseroan;` }], { numbering: "huruf-susunan" }));
    });
    isiPara([{ text: "Selanjutnya, rapat menyetujui perubahan pemasukan modal Perseroan dengan rincian sebagai berikut:" }]);
    d.removed.forEach((x) => {
      children.push(para([{ text: `Pemasukan modal ${nama(x)} sebesar Rp${formatNumber(x.modalContribution || 0)},- (${terbilang(x.modalContribution || 0)} rupiah) ditarik seluruhnya, sehingga tidak lagi memiliki bagian modal dalam Perseroan;` }], { numbering: "huruf-pemasukan" }));
    });
    d.added.forEach((x) => {
      children.push(para([{ text: `${nama(x)} menyetorkan pemasukan modal sebesar Rp${formatNumber(x.modalContribution || 0)},- (${terbilang(x.modalContribution || 0)} rupiah);` }], { numbering: "huruf-pemasukan" }));
    });
    d.modalChanged.forEach((c) => {
      const selisih = (c.next.modalContribution || 0) - (c.old.modalContribution || 0);
      children.push(para([{ text: `Pemasukan modal ${nama(c.next)} yang semula sebesar Rp${formatNumber(c.old.modalContribution || 0)},- (${terbilang(c.old.modalContribution || 0)} rupiah) ${selisih >= 0 ? `ditambah sebesar Rp${formatNumber(selisih)},- (${terbilang(selisih)} rupiah)` : `dikurangi sebesar Rp${formatNumber(-selisih)},- (${terbilang(-selisih)} rupiah)`}, sehingga menjadi Rp${formatNumber(c.next.modalContribution || 0)},- (${terbilang(c.next.modalContribution || 0)} rupiah).` }], { numbering: "huruf-pemasukan" }));
    });
    isiPara([{ text: `Dengan demikian, jumlah seluruh pemasukan modal Perseroan ${(oldP.modalTotal || 0) === (newP.modalTotal || 0) ? "tetap " : ""}sebesar Rp${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah), dengan rincian sebagai berikut:` }]);
    peseros.forEach((x) => {
      children.push(para([{ text: `${nama(x)}, sebesar Rp${formatNumber(x.modalContribution || 0)},- (${terbilang(x.modalContribution || 0)} rupiah);` }], { numbering: "huruf-modal" }));
    });
    isiPara([{ text: `Atas keputusan tersebut, rapat menyetujui penyesuaian ketentuan Pasal ${data.pasalPeseroKeluar || '3'} ayat (2), ayat (3), dan ayat (4), Pasal ${data.pasalModal || '4'} ayat (2), serta Pasal ${data.pasalSusunan || '5'} ayat (1) Anggaran Dasar Perseroan.` }]);
  }

  if (data.agenda?.modal && !(data.agenda?.pesero || data.agenda?.pengurus)) {
    keputusan([{
      text: (oldP.modalTotal || 0) === (newP.modalTotal || 0)
        ? `Menyetujui dan memutuskan modal perseroan tetap sebesar Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah), yang diubah adalah komposisi pemasukan masing-masing pesero.`
        : `Menyetujui dan memutuskan untuk mengubah modal perseroan yang semula sebesar Rp. ${formatNumber(oldP.modalTotal || 0)},- (${terbilang(oldP.modalTotal || 0)} rupiah) menjadi sebesar Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah).`,
    }]);
  }

  if (data.agenda?.jangkaWaktu) {
    keputusan([{
      text: `Menyetujui dan memutuskan untuk mengubah jangka waktu berdirinya perseroan yang semula ${oldP.duration || "tidak terbatas"} menjadi ${newP.duration || "tidak terbatas"}.`,
    }]);
  }

  // Kuasa
  keputusanJudul("Pemberian Kuasa", [
    { text: `Memberikan kuasa dengan hak substitusi kepada ${ketuaSal} ` },
    { text: ketuaNama, bold: true },
    { text: " untuk melakukan segala tindakan yang diperlukan sehubungan dengan keputusan Rapat di atas, termasuk memberikan keterangan-keterangan, membuat, meminta dibuatkan, dan menandatangani segala surat serta akta di hadapan Notaris, serta umumnya menjalankan segala tindakan yang dianggap perlu dan berguna, tidak ada tindakan yang dikecualikan." },
  ]);
  children.push(blank());

  // ── VII. PENUTUP ──
  children.push(heading("VII", "PENUTUP"));
  children.push(para([{
    text: `Akhirnya, oleh karena sudah tidak ada hal-hal lain yang perlu dibicarakan lagi, maka Ketua Rapat menutup Rapat ini pada jam ${jamTambahSatu(data.rapatWaktu || data.waktu)} WIB.`,
  }], {}));
  children.push(blank());
  children.push(para([{ text: "KETUA RAPAT,", bold: true }]));
  children.push(blank());
  children.push(para([{ text: "Meterai Rp.10.000,- + cap perusahaan", color: "FF0000" }]));
  children.push(blank());
  children.push(para([{ text: ketuaNama, bold: true, underline: true }]));
  children.push(para([{ text: ketuaJabatan, bold: true }]));
  children.push(blank());
  children.push(para([{ text: "TANDA TANGAN PESERTA RAPAT :", bold: true }]));
  children.push(blank());
  children.push(blank());
  peserta.forEach((p, idx) => {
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
      ...[...peserta, ...undangan].map((p, idx) =>
        new TableRow({
          height: { value: 1080, rule: HeightRule.ATLEAST },
          children: [
            cell(`${idx + 1}.`, false, false, 0),
            cell((p.name || "").toUpperCase(), true, false, 1),
            cell(idx < peserta.length ? jabatanList[idx] : "Undangan", false, true, 2),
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
    style: { paragraph: { indent: { left, hanging } }, run: { font: FONT, size: SIZE } },
  });
  const doc = new Document({
    styles: {
      default: {
        document: { run: { font: FONT, size: SIZE } },
      },
    },
    numbering: {
      config: [
        { reference: "peserta", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 426, 426)] },
        { reference: "undangan", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 426, 426)] },
        { reference: "peserta-sub", levels: [numLevel(LevelFormat.BULLET, "-", 709, 283)] },
        { reference: "agenda", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 426, 426)] },
        { reference: "keputusan", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 426, 426)] },
        { reference: "susunan", levels: [numLevel(LevelFormat.BULLET, "-", 709, 283)] },
        { reference: "bidang", levels: [numLevel(LevelFormat.BULLET, "-", 1134, 283)] },
        { reference: "kbli-sub", levels: [numLevel(LevelFormat.DECIMAL, "%1)", 851, 426)] },
        { reference: "kbli", levels: [numLevel(LevelFormat.BULLET, "-", 1134, 283)] },
        { reference: "tanda-tangan", levels: [numLevel(LevelFormat.DECIMAL, "%1.", 426, 426)] },
        { reference: "huruf-susunan", levels: [numLevel(LevelFormat.LOWER_LETTER, "%1.", 852, 426)] },
        { reference: "huruf-pemasukan", levels: [numLevel(LevelFormat.LOWER_LETTER, "%1.", 852, 426)] },
        { reference: "huruf-modal", levels: [numLevel(LevelFormat.LOWER_LETTER, "%1.", 852, 426)] },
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
