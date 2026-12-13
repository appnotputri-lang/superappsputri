import React, { useState, useEffect } from "react";
import { PageContainer, PageHeader } from "./ui/PageLayout";
import { MobileHeader } from "./ui/MobileHeader";
import {
  Search,
  Info,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Plus,
  FileDown,
  Trash2,
  Loader2,
  Save,
  History,
  ArrowLeft,
  Edit,
  LayoutGrid,
  BarChart2,
  CheckCircle2,
  RefreshCw,
  GitMerge,
  Layers,
  GitFork,
  ClipboardList,
} from "lucide-react";
import mappingData from "../../KBLI_2020_vs_2025.json";
import kbli2025Data from "../../kbli_2025.json";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType,
  HeadingLevel,
  PageBreak,
} from "docx";
import { saveAs } from "file-saver";
import { auth, cleanUndefined } from "../lib/firebase";
import { KbliService } from "../services/KbliService";

interface KBLIEntry {
  kode: string;
  judul: string;
  uraian?: string;
}

interface KBLIMappingItem {
  kbli_2020: KBLIEntry;
  kbli_2025: KBLIEntry;
  jenis_perubahan: string;
}

interface ScopeItem {
  id: string;
  ruangLingkup: string;
  tingkatResiko: string;
  izin: string;
}

interface DpbScopeData {
  ruangLingkup: string;
  skalaUsaha: string;
  tingkatRisiko: string;
  izin: string;
}

interface SelectedMappingItem extends KBLIMappingItem {
  id: string;
  scopes: ScopeItem[];
  dpbScopes?: DpbScopeData[];
  catatan?: string;
}

export interface KbliCategoryCounts {
  countTidakBerubah: number;
  countRecoding: number;
  countGabung: number;
  countLebur: number;
  countPecah: number;
  totalKbli: number;
}

export function computeKbliCategoryCounts(mappings: SelectedMappingItem[]): KbliCategoryCounts {
  let countTidakBerubah = 0;
  let countRecoding = 0;
  let countGabung = 0;
  let countLebur = 0;
  let countPecah = 0;

  mappings.forEach((m) => {
    const p = (m.jenis_perubahan || "").toLowerCase().trim();
    if (p.includes("tidak berubah") || p.includes("tetap") || p.includes("sama")) {
      countTidakBerubah++;
    } else if (p.includes("pecah")) {
      countPecah++;
    } else if (p.includes("gabung")) {
      countGabung++;
    } else if (p.includes("lebur") || p.includes("dilebur")) {
      countLebur++;
    } else if (p.includes("recoding") || p.includes("pindah")) {
      countRecoding++;
    } else {
      // Default fallback if unmapped
      countRecoding++;
    }
  });

  const totalKbli = mappings.length;

  // Requirement 5 Assertion
  const sumCategories = countTidakBerubah + countRecoding + countGabung + countLebur + countPecah;
  console.assert(
    sumCategories === totalKbli,
    `[KBLI Mapping Validation] Sum of categories (${sumCategories}) does not match Total KBLI (${totalKbli})`
  );

  return {
    countTidakBerubah,
    countRecoding,
    countGabung,
    countLebur,
    countPecah,
    totalKbli,
  };
}

// ---- Kesimpulan berbasis data (PDF + DOCX) ----
// Halaman kesimpulan dihitung dari pemetaan yang dipilih dalam laporan ini
// (bukan teks statis): jumlah per kategori — sama persis dengan kotak
// Ringkasan Pemetaan — ditambah kode yang dihapus/pecah/berisiko Tinggi dan
// profil risiko pada skala usaha yang dipilih. Risiko per kode diambil
// dari m.scopes (sudah dihitung untuk skala yang dipilih, sumber yang sama
// dengan tabel ruang lingkup di dokumen ini) dan diambil yang tertinggi di
// antara ruang lingkupnya, supaya angka kesimpulan konsisten dengan tabel.
const RISK_RANK: Record<string, number> = {
  rendah: 0,
  "menengah rendah": 1,
  "menengah tinggi": 2,
  tinggi: 3,
};

export function normalizeRiskLabel(raw: string): string {
  const t = (raw || "").toLowerCase();
  if (t.includes("menengah rendah")) return "Menengah Rendah";
  if (t.includes("menengah tinggi")) return "Menengah Tinggi";
  if (t.includes("tinggi")) return "Tinggi";
  if (t.includes("rendah")) return "Rendah";
  return "";
}

export interface ConclusionCodeItem {
  kode2020: string;
  judul2020: string;
  kode2025: string;
  judul2025: string;
  jenis: string;
}

export interface ConclusionRiskItem {
  kode: string;
  judul: string;
  risiko: string;
}

export interface MappingConclusion {
  total: number;
  counts: KbliCategoryCounts;
  tidakBerubah: ConclusionCodeItem[];
  recoding: ConclusionCodeItem[];
  gabung: ConclusionCodeItem[];
  lebur: ConclusionCodeItem[];
  pecah: ConclusionCodeItem[];
  dihapus: ConclusionCodeItem[];
  riskCounts: Record<string, number>;
  riskUnknown: ConclusionRiskItem[];
  riskTinggi: ConclusionRiskItem[];
  kode2025Unik: number;
}

// Normalisasi kode 2025 (logika tukar kode/judul yang sama seperti di
// export): kembalikan "" bila tidak ada padanan (Hapus Kode / DIHAPUS).
function normKode2025(e?: KBLIEntry | null): { kode: string; judul: string } {
  let kode = (e?.kode || "").trim();
  let judul = (e?.judul || "").trim();
  const kIsTitle = kode.length > 7 || (kode && !/^\d+$/.test(kode));
  const jIsCode = judul && /^\d+$/.test(judul) && judul.length <= 7;
  if (kIsTitle && jIsCode) {
    const t = kode;
    kode = judul;
    judul = t;
  }
  if (kode === "DIHAPUS") kode = "";
  return { kode, judul };
}

export function buildMappingConclusion(mappings: SelectedMappingItem[]): MappingConclusion {
  const counts = computeKbliCategoryCounts(mappings);
  const tidakBerubah: ConclusionCodeItem[] = [];
  const recoding: ConclusionCodeItem[] = [];
  const gabung: ConclusionCodeItem[] = [];
  const lebur: ConclusionCodeItem[] = [];
  const pecah: ConclusionCodeItem[] = [];
  const dihapus: ConclusionCodeItem[] = [];
  const riskMap = new Map<string, { kode: string; judul: string; rank: number; risiko: string }>();

  mappings.forEach((m) => {
    const { kode: k25, judul: j25 } = normKode2025(m.kbli_2025);
    const item: ConclusionCodeItem = {
      kode2020: m.kbli_2020?.kode || "",
      judul2020: m.kbli_2020?.judul || "",
      kode2025: k25,
      judul2025: j25,
      jenis: m.jenis_perubahan || "",
    };
    // Kategori mengikuti urutan yang sama seperti computeKbliCategoryCounts
    // supaya jumlahnya sama dengan kotak Ringkasan Pemetaan.
    const p = (m.jenis_perubahan || "").toLowerCase().trim();
    if (p.includes("tidak berubah") || p.includes("tetap") || p.includes("sama")) {
      tidakBerubah.push(item);
    } else if (p.includes("pecah")) {
      pecah.push(item);
    } else if (p.includes("gabung")) {
      gabung.push(item);
    } else if (p.includes("lebur") || p.includes("dilebur")) {
      lebur.push(item);
    } else {
      recoding.push(item);
    }
    if (!k25) dihapus.push(item);
    if (k25) {
      let best = -1;
      let bestLabel = "";
      (m.scopes || []).forEach((s) => {
        const lab = normalizeRiskLabel(s.tingkatResiko || "");
        const r = lab ? RISK_RANK[lab.toLowerCase()] : -1;
        if (r > best) {
          best = r;
          bestLabel = lab;
        }
      });
      const prev = riskMap.get(k25);
      if (!prev || best > prev.rank) {
        riskMap.set(k25, { kode: k25, judul: j25 || prev?.judul || "", rank: best, risiko: bestLabel });
      } else if (prev && !prev.judul && j25) {
        prev.judul = j25;
      }
    }
  });

  const byKode = (a: ConclusionCodeItem, b: ConclusionCodeItem) =>
    a.kode2020.localeCompare(b.kode2020);
  [tidakBerubah, recoding, gabung, lebur, pecah, dihapus].forEach((l) => l.sort(byKode));

  const riskCounts: Record<string, number> = {
    Rendah: 0,
    "Menengah Rendah": 0,
    "Menengah Tinggi": 0,
    Tinggi: 0,
  };
  const riskUnknown: ConclusionRiskItem[] = [];
  const riskTinggi: ConclusionRiskItem[] = [];
  riskMap.forEach((v) => {
    if (v.rank < 0) {
      riskUnknown.push({ kode: v.kode, judul: v.judul, risiko: "" });
    } else {
      riskCounts[v.risiko] = (riskCounts[v.risiko] || 0) + 1;
      if (v.risiko === "Tinggi") riskTinggi.push({ kode: v.kode, judul: v.judul, risiko: v.risiko });
    }
  });
  const byRiskKode = (a: ConclusionRiskItem, b: ConclusionRiskItem) => a.kode.localeCompare(b.kode);
  riskUnknown.sort(byRiskKode);
  riskTinggi.sort(byRiskKode);

  return {
    total: counts.totalKbli,
    counts,
    tidakBerubah,
    recoding,
    gabung,
    lebur,
    pecah,
    dihapus,
    riskCounts,
    riskUnknown,
    riskTinggi,
    kode2025Unik: riskMap.size,
  };
}

export type ConclusionBlock =
  | { kind: "subhead"; text: string }
  | { kind: "para"; text: string }
  | { kind: "bullets"; items: string[] }
  | { kind: "numbered"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][]; note?: string };

const CONCLUSION_TABLE_MAX_ROWS = 10;

function conclusionCodeList(items: ConclusionCodeItem[], max = 5): string {
  const codes = items.map((i) => i.kode2020).filter(Boolean);
  if (codes.length === 0) return "";
  if (codes.length <= max) return codes.join(", ");
  return codes.slice(0, max).join(", ") + `, dan ${codes.length - max} kode lainnya`;
}

function conclusionRiskCodeList(items: ConclusionRiskItem[], max = 5): string {
  const codes = items.map((i) => i.kode).filter(Boolean);
  if (codes.length === 0) return "";
  if (codes.length <= max) return codes.join(", ");
  return codes.slice(0, max).join(", ") + `, dan ${codes.length - max} kode lainnya`;
}

// Susun isi halaman kesimpulan dari data laporan. Dipakai PDF (id/en) dan
// DOCX (en). Paragraf generik yang lama dipersingkat menjadi bagian Catatan
// di akhir; substansinya yang dulu generik kini digantikan temuan + daftar
// kode + rekomendasi yang merujuk ke kode tersebut.
export function getConclusionBlocks(
  c: MappingConclusion,
  opts: { isEn: boolean; scaleLabel: string },
): ConclusionBlock[] {
  const { isEn, scaleLabel } = opts;
  const blocks: ConclusionBlock[] = [];
  const t = c.total;
  const pct = (n: number) => (t > 0 ? Math.round((n / t) * 100) : 0);
  const { countTidakBerubah, countRecoding, countGabung, countLebur, countPecah } = c.counts;

  blocks.push({ kind: "subhead", text: isEn ? "Key Findings" : "Temuan Utama" });
  if (t === 0) {
    blocks.push({
      kind: "para",
      text: isEn
        ? "No KBLI codes were analysed in this report."
        : "Tidak ada kode KBLI yang dianalisis dalam laporan ini.",
    });
  } else {
    let main = isEn
      ? `Of the ${t} KBLI 2020 code${t === 1 ? "" : "s"} of the Company analysed in this report, ${countTidakBerubah} code${countTidakBerubah === 1 ? "" : "s"} (${pct(countTidakBerubah)}%) remain${countTidakBerubah === 1 ? "s" : ""} unchanged, ${countRecoding} recoded or moved to a different code, ${countGabung} merged into another code, ${countPecah} split into several codes, and ${countLebur} with expanded or merged scope.`
      : `Dari ${t} kode KBLI 2020 Perseroan yang dianalisis dalam laporan ini, ${countTidakBerubah} kode tidak mengalami perubahan (${pct(countTidakBerubah)}%), ${countRecoding} kode mengalami recoding/pindah kode, ${countGabung} kode gabung, ${countPecah} kode pecah, dan ${countLebur} kode lebur cakupan.`;
    if (c.dihapus.length > 0) {
      main += isEn
        ? ` Of these, ${c.dihapus.length} code${c.dihapus.length === 1 ? "" : "s"} no longer ha${c.dihapus.length === 1 ? "s" : "ve"} a counterpart in KBLI 2025 (deleted codes) and therefore cannot be retained.`
        : ` Di antaranya, ${c.dihapus.length} kode tidak lagi memiliki padanan pada KBLI 2025 (Hapus Kode) sehingga tidak dapat dipertahankan.`;
    }
    blocks.push({ kind: "para", text: main });
  }

  if (c.dihapus.length > 0) {
    blocks.push({ kind: "subhead", text: isEn ? "Deleted Codes — Must Be Replaced" : "Kode yang Dihapus — Wajib Diganti" });
    const rows = c.dihapus.slice(0, CONCLUSION_TABLE_MAX_ROWS).map((i) => [i.kode2020, i.judul2020, i.jenis || "-"]);
    blocks.push({
      kind: "table",
      head: isEn ? ["KBLI 2020", "Business Activity", "Change Type"] : ["KBLI 2020", "Judul Kegiatan", "Jenis Perubahan"],
      rows,
      note:
        c.dihapus.length > CONCLUSION_TABLE_MAX_ROWS
          ? isEn
            ? `and ${c.dihapus.length - CONCLUSION_TABLE_MAX_ROWS} more code(s) — see the mapping table.`
            : `dan ${c.dihapus.length - CONCLUSION_TABLE_MAX_ROWS} kode lainnya — lihat tabel pemetaan.`
          : undefined,
    });
    blocks.push({
      kind: "para",
      text: isEn
        ? "A deleted code can no longer be used as the basis for business activities on the NIB/AHU. The Company must choose the most suitable replacement KBLI 2025 code before filing any amendment."
        : "Kode yang dihapus tidak dapat lagi digunakan sebagai dasar kegiatan usaha pada NIB/AHU; Perseroan wajib memilih kode KBLI 2025 pengganti yang paling sesuai sebelum mengajukan perubahan apa pun.",
    });
  }

  if (c.pecah.length > 0) {
    blocks.push({ kind: "subhead", text: isEn ? "Split Codes — A Choice Is Required" : "Kode yang Pecah — Perlu Dipilih" });
    const rows = c.pecah.slice(0, CONCLUSION_TABLE_MAX_ROWS).map((i) => [i.kode2020, i.kode2025 || "-", i.judul2025 || "-"]);
    blocks.push({
      kind: "table",
      head: isEn ? ["KBLI 2020", "Becomes KBLI 2025", "KBLI 2025 Title"] : ["KBLI 2020", "Menjadi KBLI 2025", "Judul KBLI 2025"],
      rows,
      note:
        c.pecah.length > CONCLUSION_TABLE_MAX_ROWS
          ? isEn
            ? `and ${c.pecah.length - CONCLUSION_TABLE_MAX_ROWS} more code(s) — see the mapping table.`
            : `dan ${c.pecah.length - CONCLUSION_TABLE_MAX_ROWS} kode lainnya — lihat tabel pemetaan.`
          : undefined,
    });
    blocks.push({
      kind: "para",
      text: isEn
        ? "Each split code above produces more than one KBLI 2025 code. The Company should select the code that best matches the business activity actually carried out, because each code may carry a different scope, risk level, and licensing requirement."
        : "Setiap kode pecah di atas menghasilkan lebih dari satu kode KBLI 2025; Perseroan perlu memilih kode yang paling sesuai dengan kegiatan usaha yang sebenarnya dijalankan, karena masing-masing kode dapat memiliki ruang lingkup, tingkat risiko, dan perizinan yang berbeda.",
    });
  }

  if (c.kode2025Unik > 0) {
    blocks.push({
      kind: "subhead",
      text: isEn ? `Risk Profile (Business Scale: ${scaleLabel})` : `Profil Risiko (Skala Usaha: ${scaleLabel})`,
    });
    const r = c.riskCounts;
    let riskPara = isEn
      ? `At the ${scaleLabel} business scale, of the ${c.kode2025Unik} KBLI 2025 code${c.kode2025Unik === 1 ? "" : "s"} in this report (highest risk level across each code's business scopes): ${r["Rendah"] || 0} Low, ${r["Menengah Rendah"] || 0} Medium Low, ${r["Menengah Tinggi"] || 0} Medium High, and ${r["Tinggi"] || 0} High.`
      : `Pada skala usaha ${scaleLabel}, dari ${c.kode2025Unik} kode KBLI 2025 dalam laporan ini (tingkat risiko tertinggi di antara ruang lingkup masing-masing kode): ${r["Rendah"] || 0} kode berisiko Rendah, ${r["Menengah Rendah"] || 0} Menengah Rendah, ${r["Menengah Tinggi"] || 0} Menengah Tinggi, dan ${r["Tinggi"] || 0} Tinggi.`;
    if (c.riskUnknown.length > 0) {
      riskPara += isEn
        ? ` Risk data is not yet available for ${c.riskUnknown.length} code${c.riskUnknown.length === 1 ? "" : "s"}.`
        : ` Data risiko belum tersedia untuk ${c.riskUnknown.length} kode.`;
    }
    blocks.push({ kind: "para", text: riskPara });
    if (c.riskTinggi.length > 0) {
      blocks.push({
        kind: "para",
        text: isEn
          ? `High-risk codes (${conclusionRiskCodeList(c.riskTinggi)}) require a Permit (NIB & Permit); a Standard Certificate alone is not sufficient.`
          : `Kode berisiko Tinggi (${conclusionRiskCodeList(c.riskTinggi)}) memerlukan Izin (NIB & Izin) — Sertifikat Standar saja tidak cukup.`,
      });
    }
  }

  blocks.push({ kind: "subhead", text: isEn ? "Recommendations" : "Rekomendasi" });
  const recs: string[] = [];
  if (t > 0 && c.counts.countTidakBerubah === t) {
    recs.push(
      isEn
        ? "No code changes are required. The Company only needs to ensure that the data on OSS and in the AHU remains aligned with the business activities actually carried out."
        : "Tidak diperlukan penyesuaian kode; Perseroan cukup memastikan data pada OSS dan AHU tetap sesuai dengan kegiatan usaha yang dijalankan.",
    );
  } else {
    if (c.dihapus.length > 0) {
      recs.push(
        isEn
          ? `Replace the ${c.dihapus.length} deleted code${c.dihapus.length === 1 ? "" : "s"} (${conclusionCodeList(c.dihapus)}) with the most suitable KBLI 2025 code${c.dihapus.length === 1 ? "" : "s"} before filing any amendment on the NIB/AHU.`
          : `Ganti ${c.dihapus.length} kode yang dihapus (${conclusionCodeList(c.dihapus)}) dengan kode KBLI 2025 yang paling sesuai sebelum mengajukan perubahan apa pun pada NIB/AHU.`,
      );
    }
    if (c.pecah.length > 0) {
      recs.push(
        isEn
          ? `For each split code (${conclusionCodeList(c.pecah)}), determine one KBLI 2025 code based on the actual business activity; codes that are not selected do not need to be listed.`
          : `Tentukan satu kode KBLI 2025 untuk setiap kode pecah (${conclusionCodeList(c.pecah)}) berdasarkan kegiatan usaha aktual; kode yang tidak dipilih tidak perlu dicantumkan.`,
      );
    }
    if (c.riskTinggi.length > 0) {
      recs.push(
        isEn
          ? `For the ${c.riskTinggi.length} high-risk code${c.riskTinggi.length === 1 ? "" : "s"} (${conclusionRiskCodeList(c.riskTinggi)}), prepare to fulfil the Permit requirement (NIB & Permit).`
          : `Untuk ${c.riskTinggi.length} kode berisiko Tinggi (${conclusionRiskCodeList(c.riskTinggi)}), siapkan pemenuhan Izin (NIB & Izin).`,
      );
    }
    recs.push(
      isEn
        ? "For codes already registered and active on the NIB, first carry out the KBLI conversion or adjustment on the OSS system in accordance with the applicable mechanism."
        : "Untuk kode yang sudah terdaftar dan aktif pada NIB, lakukan terlebih dahulu proses konversi atau penyesuaian KBLI pada sistem OSS sesuai mekanisme yang berlaku.",
    );
    recs.push(
      isEn
        ? "Adjust the Articles of Association using the most suitable KBLI 2025, especially where there are material changes in code, business scope, or classification."
        : "Sesuaikan Anggaran Dasar dengan KBLI 2025 yang paling sesuai, terutama apabila terdapat perubahan kode, ruang lingkup usaha, atau klasifikasi kegiatan usaha yang material.",
    );
  }
  blocks.push({ kind: "numbered", items: recs });

  blocks.push({ kind: "subhead", text: isEn ? "Notes" : "Catatan" });
  blocks.push({
    kind: "para",
    text: isEn
      ? "Any KBLI 2020 codes listed in the Deed of Establishment, Deed of Amendments, or AHU data that are not included in this report can be considered unchanged or still usable under the provisions of KBLI 2025 at the time this report was prepared. Nevertheless, the Company is still advised to verify data on the OSS system to ensure compliance with actual business activities."
      : "Kode KBLI 2020 yang tercantum dalam Akta Pendirian, Akta Perubahan, maupun data Administrasi Hukum Umum (AHU), namun tidak tercantum dalam laporan ini, dapat dianggap tidak mengalami perubahan atau masih tetap dapat digunakan berdasarkan ketentuan KBLI 2025 yang berlaku pada saat laporan ini disusun. Meskipun demikian, Perseroan tetap disarankan untuk melakukan verifikasi kembali terhadap data yang tercantum pada sistem OSS guna memastikan kesesuaian dengan kegiatan usaha yang dijalankan.",
  });
  blocks.push({
    kind: "para",
    text: isEn
      ? "All information, analysis, and recommendations in this document are the result of tracking and mapping based on available data on the Risk-Based OSS system, KBLI 2025 references, and accessible information at the time of writing. If there are future changes in regulations, OSS systems, risk levels, business scopes, licensing requirements, or other policies, the analysis may be adjusted."
      : "Seluruh informasi, analisis, dan rekomendasi yang tercantum dalam dokumen ini merupakan hasil penelusuran dan pemetaan berdasarkan data yang tersedia pada sistem OSS Berbasis Risiko, referensi KBLI 2025, serta informasi yang dapat diakses pada saat laporan ini disusun. Apabila di kemudian hari terdapat perubahan regulasi, perubahan sistem OSS, perubahan tingkat risiko, perubahan ruang lingkup usaha, perubahan persyaratan perizinan, atau kebijakan lain dari instansi yang berwenang, maka hasil analisis dalam dokumen ini dapat mengalami penyesuaian.",
  });
  blocks.push({
    kind: "para",
    text: isEn
      ? "To obtain more complete, accurate, and up-to-date information, the Company is advised to consult directly with the Ministry of Investment and Downstream/BKPM, the OSS Call Center, or the relevant sector supervisory agency."
      : "Untuk memperoleh informasi yang lebih lengkap, akurat, dan mutakhir, Perseroan disarankan untuk melakukan konsultasi langsung dengan Kementerian Investasi dan Hilirisasi/BKPM, Call Center OSS, atau instansi pembina sektor terkait sesuai bidang usaha yang dijalankan.",
  });
  blocks.push({
    kind: "para",
    text: isEn
      ? "This report is informative and recommendatory, compiled as a reference for the Company's KBLI adjustment process. This document does not constitute a decision, approval, determination, or official opinion of the Ministry of Investment and Downstream/BKPM, OSS, or any other authorized government agency."
      : "Laporan ini bersifat informatif dan rekomendatif serta disusun sebagai bahan pertimbangan dalam proses penyesuaian KBLI Perseroan. Dokumen ini tidak merupakan keputusan, persetujuan, penetapan, maupun pendapat resmi dari Kementerian Investasi dan Hilirisasi/BKPM, OSS, atau instansi pemerintah lainnya yang berwenang.",
  });

  return blocks;
}


const RISK_LEVELS = [
  { value: "Rendah", label: "Rendah", permit: "NIB" },
  {
    value: "Menengah Rendah",
    label: "Menengah Rendah",
    permit: "NIB & Sertifikat Standar Self Declare",
  },
  {
    value: "Menengah Tinggi",
    label: "Menengah Tinggi",
    permit: "NIB & Sertifikat Standar Pemenuhan",
  },
  { value: "Tinggi", label: "Tinggi", permit: "NIB & Izin" },
];

const getAutoIzin = (tingkatRisiko: string) => {
  const norm = (tingkatRisiko || "").toLowerCase().trim();
  if (norm === "rendah") return "NIB";
  if (norm === "menengah rendah") return "NIB & Sertifikat Standar Self Declare";
  if (norm === "menengah tinggi")
    return "NIB & Sertifikat Standar Pemenuhan";
  if (norm === "tinggi") return "NIB & Izin";
  return "-";
};

// ---- Data KBLI 2025 baru (1.559 kode) + blegal + DPB lokal ----
// Semua dimuat dari /data/kbli-2025/ (sudah ter-bundle di public/),
// sekali per sesi halaman, dengan cache module-level. Pola yang sama
// dipakai menu KBLI 2025 (Kbli2025.tsx) dan Saran KBLI
// (KBLISuggestions.tsx). Bila salah satu file gagal dimuat, fitur
// terkait jatuh kembali ke data lama / nilai default — menu tetap jalan.
// Data lama (kbli_2025.json, 1.541 kode) dipertahankan sebagai fallback
// karena 18 kode baru (mis. 53200 Kurir, 96210 Pangkas Rambut) hanya ada
// di data baru, dan 0 kode lama yang hilang (rekonsiliasi 2026-12-09).
interface BlegalRecord {
  kode: string;
  judul: string;
  uraian: string;
  padanan: string;
  jenisPerubahan: string;
  skalaRisiko: Record<string, string[]>;
  perizinan: string[];
  jangkaWaktu: string[];
}

let kbli2025BaruPromise: Promise<KBLIEntry[] | null> | null = null;
function loadKbli2025Baru(): Promise<KBLIEntry[] | null> {
  if (!kbli2025BaruPromise) {
    kbli2025BaruPromise = fetch("/data/kbli-2025/05_kelompok.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((arr) => {
        if (!Array.isArray(arr)) return null;
        const out: KBLIEntry[] = arr
          .map((k: any) => ({
            kode: String(k.code || ""),
            judul: String(k.title || ""),
            uraian: String(k.description || ""),
          }))
          .filter((k: KBLIEntry) => /^\d{5}$/.test(k.kode));
        return out.length > 0 ? out : null;
      })
      .catch(() => null);
  }
  return kbli2025BaruPromise;
}

let blegalPromise: Promise<Map<string, BlegalRecord> | null> | null = null;
function loadBlegal(): Promise<Map<string, BlegalRecord> | null> {
  if (!blegalPromise) {
    blegalPromise = fetch("/data/kbli-2025/blegal-kbli.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((arr) => {
        if (!Array.isArray(arr)) return null;
        return new Map<string, BlegalRecord>(
          arr.map((b: any) => [String(b.kode), b as BlegalRecord]),
        );
      })
      .catch(() => null);
  }
  return blegalPromise;
}

// DPB lokal — pengganti endpoint dpb.unpad.ac.id yang sudah mati
// (wp-json/dpb/v1/kbli2025-detail tidak lagi ada). Data bulk-save
// 1.559 kode yang sama dipakai Saran KBLI.
let dpbLocalPromise: Promise<Record<string, any> | null> | null = null;
function loadDpbLocalData(): Promise<Record<string, any> | null> {
  if (!dpbLocalPromise) {
    dpbLocalPromise = fetch("/data/kbli-2025/dpb-ruang-lingkup.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return dpbLocalPromise;
}

async function loadDpbScopesLocal(kode: string): Promise<DpbScopeData[] | null> {
  const local = await loadDpbLocalData().catch(() => null);
  const d = local?.[kode];
  if (!d || !Array.isArray(d.ruangLingkup)) return null;
  const out: DpbScopeData[] = [];
  for (const s of d.ruangLingkup) {
    const ket = Array.isArray(s.ketentuan) ? s.ketentuan : [];
    if (ket.length === 0) {
      out.push({ ruangLingkup: s.nama, skalaUsaha: "Semua", tingkatRisiko: "", izin: "" });
    } else {
      for (const k of ket) {
        out.push({
          ruangLingkup: s.nama,
          skalaUsaha: k.skala || "Semua",
          tingkatRisiko: k.tingkatRisiko || "",
          izin: k.perizinan || "",
        });
      }
    }
  }
  return out.length > 0 ? out : null;
}

// Isi ruang lingkup yang kosong/tersimpan sebagai teks cadangan dari
// data DPB lokal, sesuai skala usaha record.
async function fillScopesFromDpb(
  scopesMap: Map<string, any[]>,
  skala: string,
): Promise<void> {
  for (const [kode, list] of scopesMap.entries()) {
    const real = list.filter(
      (s) => s?.ruangLingkup && s.ruangLingkup !== "Belum tersedia data baru dari OSS",
    );
    if (real.length > 0) {
      scopesMap.set(kode, real);
      continue;
    }
    const dpb = await loadDpbScopesLocal(kode).catch(() => null);
    if (!dpb || dpb.length === 0) continue;
    const names = Array.from(new Set(dpb.map((d) => d.ruangLingkup)));
    scopesMap.set(
      kode,
      names.map((nama) => {
        const m =
          dpb.find(
            (d) =>
              d.ruangLingkup === nama &&
              d.skalaUsaha.toLowerCase() === skala.toLowerCase(),
          ) || dpb.find((d) => d.ruangLingkup === nama);
        return {
          ruangLingkup: nama,
          tingkatResiko: m?.tingkatRisiko || "Rendah",
          izin: m?.izin && m.izin !== "-" ? m.izin : "NIB",
        };
      }),
    );
  }
}

// Daftar KBLI 2025 lama (fallback bila data baru gagal dimuat).
const kbli2025Lama: KBLIEntry[] = (((kbli2025Data as any).data || []) as KBLIEntry[]);

const findKbli2025 = (kode: string, list?: KBLIEntry[] | null): KBLIEntry | undefined =>
  (list && list.length > 0 ? list : kbli2025Lama).find((k) => k.kode === kode);

const getKbli2025Judul = (kode: string, list?: KBLIEntry[] | null): string => {
  return findKbli2025(kode, list)?.judul || "";
};

const getKbli2025Uraian = (kode: string, list?: KBLIEntry[] | null): string => {
  return findKbli2025(kode, list)?.uraian || "";
};

const expandKblis = (items: KBLIMappingItem[], list?: KBLIEntry[] | null): KBLIMappingItem[] => {
  const expanded: KBLIMappingItem[] = [];
  const base = list && list.length > 0 ? list : kbli2025Lama;
  for (const item of items) {
    if (!item) continue;
    if (Array.isArray(item.kbli_2025)) {
      (item.kbli_2025 as any[]).forEach((subK25: any) => {
        expanded.push(...expandKblis([{
          ...item,
          kbli_2025: subK25,
        }], list));
      });
      continue;
    }
    const targetKode = item.kbli_2025?.kode || "";
    if (targetKode && (targetKode.includes(",") || targetKode.includes(";"))) {
      const parts = targetKode
        .split(/[,;]+/)
        .map((k) => k.trim())
        .filter(Boolean);
      parts.forEach((part) => {
        const matchKbli = findKbli2025(part, list);
        if (matchKbli) {
          expanded.push({
            kbli_2020: item.kbli_2020,
            kbli_2025: {
              kode: matchKbli.kode,
              judul: matchKbli.judul,
              uraian: matchKbli.uraian,
            },
            jenis_perubahan: item.jenis_perubahan,
          });
        } else {
          expanded.push({
            kbli_2020: item.kbli_2020,
            kbli_2025: {
              kode: part,
              judul: getKbli2025Judul(part, list) || "Dihapus/Dialihkan",
              uraian: getKbli2025Uraian(part, list),
            },
            jenis_perubahan: item.jenis_perubahan,
          });
        }
      });
    } else if (targetKode && targetKode.length === 4) {
      // Cari KBLI 5 digit di data KBLI 2025 baru yang diawali dengan targetKode
      const match5Digits = base.filter(
        (k: any) =>
          k.kode && k.kode.startsWith(targetKode) && k.kode.length === 5,
      );
      if (match5Digits.length > 0) {
        match5Digits.forEach((matchKbli: any) => {
          expanded.push({
            kbli_2020: item.kbli_2020,
            kbli_2025: {
              kode: matchKbli.kode,
              judul: matchKbli.judul,
              uraian: matchKbli.uraian,
            },
            jenis_perubahan: item.jenis_perubahan,
          });
        });
      } else {
        expanded.push({
          ...item,
          kbli_2025: {
            ...item.kbli_2025,
            judul: item.kbli_2025?.judul || getKbli2025Judul(targetKode, list),
            uraian: getKbli2025Uraian(targetKode, list),
          },
        });
      }
    } else if (targetKode) {
      expanded.push({
        ...item,
        kbli_2025: {
          ...item.kbli_2025,
          judul: item.kbli_2025?.judul || getKbli2025Judul(targetKode, list),
          uraian: getKbli2025Uraian(targetKode, list),
        },
      });
    } else {
      expanded.push(item);
    }
  }
  return expanded;
};

const translateBusinessScale = (scale: string, isEn: boolean) => {
  if (!isEn) return scale || "-";
  const norm = (scale || "").toLowerCase().trim();
  if (norm === "mikro") return "Micro";
  if (norm === "kecil") return "Small";
  if (norm === "menengah") return "Medium";
  if (norm === "besar") return "Large";
  return scale || "-";
};

const translateRiskLevel = (risk: string, isEn: boolean) => {
  if (!isEn) return risk || "-";
  const norm = (risk || "").toLowerCase().trim();
  if (norm === "rendah") return "Low";
  if (norm === "menengah rendah") return "Medium Low";
  if (norm === "menengah tinggi") return "Medium High";
  if (norm === "tinggi") return "High";
  return risk || "-";
};

const translateIzinValue = (izin: string, isEn: boolean) => {
  if (!isEn) return izin || "-";
  const norm = (izin || "").toLowerCase().trim();
  if (norm === "nib") return "NIB";
  if (norm === "sertifikat standar") return "Standard Certificate";
  if (norm === "izin") return "License";
  if (norm === "sertifikat standar dan izin")
    return "Standard Certificate and License";

  let translated = izin || "-";
  translated = translated.replace(
    /sertifikat standar/gi,
    "Standard Certificate",
  );
  translated = translated.replace(/izin/gi, "License");
  translated = translated.replace(/menengah tinggi/gi, "Medium-High");
  translated = translated.replace(/menengah rendah/gi, "Medium-Low");
  translated = translated.replace(/tinggi/gi, "High");
  translated = translated.replace(/rendah/gi, "Low");
  return translated;
};

const getEnAutoIzin = (tingkatRisiko: string) => {
  const norm = (tingkatRisiko || "").toLowerCase().trim();
  if (norm === "rendah") return "NIB";
  if (norm === "menengah rendah") return "NIB & STANDARD CERTIFICATE (SELF-DECLARE)";
  if (norm === "menengah tinggi") return "NIB & STANDARD CERTIFICATE (COMMITMENT)";
  if (norm === "tinggi") return "NIB & LICENSE";
  return "-";
};

const KBLIMapping: React.FC = () => {
  const [namaPT, setNamaPT] = useState("");
  const [kelompokUsaha, setKelompokUsaha] = useState("Mikro");
  const [pdfLang, setPdfLang] = useState<"id" | "en">("id");
  const [searchTerm, setSearchTerm] = useState("");
  const [results, setResults] = useState<KBLIMappingItem[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedMappings, setSelectedMappings] = useState<
    SelectedMappingItem[]
  >([]);
  const [isLoadingDetails, setIsLoadingDetails] = useState<string | null>(null);
  const [dpbCache, setDpbCache] = useState<Record<string, DpbScopeData[]>>({});
  const [blegalByCode, setBlegalByCode] = useState<Map<string, BlegalRecord> | null>(null);

  const [isSavingRecord, setIsSavingRecord] = useState(false);
  const [savedRecords, setSavedRecords] = useState<any[]>([]);
  const [isLoadingRecords, setIsLoadingRecords] = useState(true);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "form">("list");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [listSearch, setListSearch] = useState("");

  const loadMappingRecords = async () => {
    setIsLoadingRecords(true);
    try {
      const records = await KbliService.fetchMappingRecords();
      setSavedRecords(records);
    } catch (e) {
      console.error("Error loading mapping records from D1:", e);
    } finally {
      setIsLoadingRecords(false);
    }
  };

  useEffect(() => {
    loadMappingRecords();
    loadBlegal().then((m) => {
      if (m) setBlegalByCode(m);
    });
  }, []);

  const handleSaveToFirestore = async () => {
    if (!namaPT.trim() || selectedMappings.length === 0) {
      alert("Harap masukkan Nama dan pilih minimal 1 KBLI terlebih dahulu.");
      return;
    }
    setIsSavingRecord(true);
    const recordId = editingId || `mapping-${namaPT
      .toUpperCase()
      .trim()
      .replace(/[^A-Z0-9_-]/g, "_")}-${Date.now().toString(36)}`;
    const rawPayload = {
      id: recordId,
      nama: namaPT.toUpperCase().trim(),
      type: "mapping",
      kelompokUsaha: kelompokUsaha,
      selectedItems: selectedMappings,
      updatedAt: new Date().toISOString(),
      userId: auth.currentUser?.uid || null,
    };

    const payload = cleanUndefined(rawPayload);

    try {
      await KbliService.saveMappingRecord(payload, Boolean(editingId));
      alert("Data Pemetaan KBLI berhasil disimpan ke database D1!");
      setNamaPT("");
      setKelompokUsaha("Mikro");
      setSelectedMappings([]);
      setEditingId(null);
      setViewMode("list");
      await loadMappingRecords();
    } catch (error: any) {
      console.error("Error saving mapping:", error);
      alert(`Gagal menyimpan ke database D1: ${error?.message || 'Terjadi kesalahan sistem'}`);
      setNamaPT("");
      setKelompokUsaha("Mikro");
      setSelectedMappings([]);
      setEditingId(null);
      setViewMode("list");
      await loadMappingRecords();
    } finally {
      setIsSavingRecord(false);
    }
  };

  const handleDeleteRecord = async (recordId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Apakah Anda yakin ingin menghapus riwayat pemetaan ini dari database D1?"))
      return;

    try {
      await KbliService.deleteMappingRecord(recordId);
      alert("Riwayat pemetaan KBLI berhasil dihapus dari database D1.");
      await loadMappingRecords();
    } catch (error: any) {
      console.error("Error deleting record:", error);
      alert(`Gagal menghapus riwayat dari database D1: ${error?.message || 'Terjadi kesalahan sistem'}`);
      await loadMappingRecords();
    }
  };

  const handleLoadRecord = (record: any) => {
    setNamaPT(record.nama || "");
    setKelompokUsaha(record.kelompokUsaha || "Mikro");
    setSelectedMappings(record.selectedItems || []);
    setEditingId(record.id || null);
    setShowHistoryModal(false);
    setViewMode("form");
  };

  const parseScaleProperty = (
    propertyValue: string | undefined,
    scale: string,
    defaultValue: string,
  ) => {
    if (!propertyValue) return defaultValue;
    const val = propertyValue.trim();
    const lVal = val.toLowerCase();

    const scaleKeywords: Record<string, string[]> = {
      Mikro: ["mikro", "micro"],
      Kecil: ["kecil", "small"],
      Menengah: ["menengah", "medium"],
      Besar: ["besar", "large"],
    };

    const currentKws = scaleKeywords[scale] || [];

    const segments = val.split(/[;|\n]/);

    if (segments.length > 1) {
      for (const segment of segments) {
        const lSegment = segment.toLowerCase();
        if (currentKws.some((kw) => lSegment.includes(kw))) {
          const parts = segment.split(/[:|-]/);
          return parts.length > 1
            ? parts.slice(1).join(":").trim()
            : segment.trim();
        }
      }
    }

    let earliestPos = -1;
    for (const kw of currentKws) {
      const pos = lVal.indexOf(kw);
      if (pos !== -1 && (earliestPos === -1 || pos < earliestPos))
        earliestPos = pos;
    }

    if (earliestPos !== -1) {
      const afterScale = val.substring(earliestPos);
      const nextSeparator = afterScale.search(/[;|\n]/);
      const relevantPart =
        nextSeparator !== -1
          ? afterScale.substring(0, nextSeparator)
          : afterScale;
      const parts = relevantPart.split(/[:|-]/);
      return parts.length > 1
        ? parts.slice(1).join(":").trim()
        : relevantPart.trim();
    }

    return val;
  };

  const calculateRisk = (tingkatRisiko: string | undefined, scale: string) => {
    const rawMatch = parseScaleProperty(
      tingkatRisiko,
      scale,
      "Rendah",
    ).toLowerCase();

    if (rawMatch.includes("menengah rendah")) return "Menengah Rendah";
    if (rawMatch.includes("menengah tinggi")) return "Menengah Tinggi";
    if (rawMatch.includes("tinggi")) return "Tinggi";
    if (rawMatch.includes("rendah")) return "Rendah";

    if (scale === "Menengah" || scale === "Besar") return "Menengah Tinggi";
    return "Rendah";
  };

  const calculateScopeData = (
    ruangLingkup: string,
    skalaUsaha: string,
    kbliKode: string,
  ) => {
    const dpb = dpbCache[kbliKode];
    if (dpb && dpb.length > 0) {
      let match = dpb.find(
        (d) =>
          d.ruangLingkup === ruangLingkup &&
          d.skalaUsaha.toLowerCase() === skalaUsaha.toLowerCase(),
      );

      if (!match) {
        match = dpb.find(
          (d) =>
            d.ruangLingkup === ruangLingkup &&
            (d.skalaUsaha.toLowerCase().includes("seluruh") ||
              d.skalaUsaha.toLowerCase().includes("semua")),
        );
      }

      if (!match) {
        match = dpb.find((d) => d.ruangLingkup === ruangLingkup);
      }

      if (match) {
        return {
          tingkatResiko: match.tingkatRisiko,
          izin: getAutoIzin(match.tingkatRisiko),
        };
      }
    }
    const defaultRisk = calculateRisk("", skalaUsaha);
    return { tingkatResiko: defaultRisk, izin: getAutoIzin(defaultRisk) };
  };

  // Risiko & perizinan per kode KBLI 2025 dari data blegal, mengikuti
  // skala usaha yang dipilih (Mikro/Kecil/Menengah/Besar).
  const getBlegalRisiko = (kode: string): string => {
    const arr = blegalByCode?.get(kode)?.skalaRisiko?.[kelompokUsaha.toLowerCase()] || [];
    return arr.length > 0 ? arr.join(", ") : "-";
  };

  const getBlegalPerizinan = (kode: string): string => {
    const arr = blegalByCode?.get(kode)?.perizinan || [];
    return arr.length > 0 ? arr.join(", ") : "-";
  };

  useEffect(() => {
    setSelectedMappings((prev) =>
      prev.map((m) => {
        if (!m.kbli_2025?.kode) return m;
        const currentScopes = m.scopes || [];
        return {
          ...m,
          scopes: currentScopes.map((s) => {
            const autoData = calculateScopeData(
              s.ruangLingkup,
              kelompokUsaha,
              m.kbli_2025?.kode || "",
            );
            return {
              ...s,
              tingkatResiko: autoData.tingkatResiko,
              izin: autoData.izin,
            };
          }),
        };
      }),
    );
  }, [kelompokUsaha, dpbCache]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const sTerm = searchTerm.trim().toLowerCase();
    if (!sTerm) {
      setResults([]);
      setHasSearched(false);
      return;
    }

    try {
      // Data KBLI 2025 baru (1.559 kode); bila gagal dimuat, pakai data lama.
      const kbli2025Baru = await loadKbli2025Baru();
      const kbli2025List: KBLIEntry[] =
        kbli2025Baru && kbli2025Baru.length > 0 ? kbli2025Baru : kbli2025Lama;

      const allData = ((mappingData as any).data || []) as KBLIMappingItem[];
      const filtered = allData.filter((item) => {
        if (!item) return false;
        const k20Kode = (item.kbli_2020?.kode || "").toLowerCase();
        const k20Judul = (item.kbli_2020?.judul || "").toLowerCase();

        const check25 = (entry?: any): boolean => {
          if (!entry) return false;
          if (Array.isArray(entry)) {
            return entry.some(
              (e) =>
                (e?.kode || "").toLowerCase().includes(sTerm) ||
                (e?.judul || "").toLowerCase().includes(sTerm)
            );
          }
          return (
            (entry.kode || "").toLowerCase().includes(sTerm) ||
            (entry.judul || "").toLowerCase().includes(sTerm)
          );
        };

        return (
          k20Kode.includes(sTerm) ||
          k20Judul.includes(sTerm) ||
          check25(item.kbli_2025)
        );
      });

      const matchingKodes = new Set(
        filtered.map((item) => item.kbli_2020?.kode).filter(Boolean)
      );
      const fullGroupedResults = expandKblis(
        allData.filter((item) => item.kbli_2020?.kode && matchingKodes.has(item.kbli_2020.kode)),
        kbli2025List,
      );

      // Cari juga di daftar KBLI 2025 baru (kode baru yang tidak ada di
      // file pemetaan, mis. 53200 Kurir, tetap ketemu di sini).
      const matching2025 = kbli2025List.filter(
        (k) =>
          (k.kode || "").toLowerCase() === sTerm ||
          (k.kode || "").toLowerCase().includes(sTerm) ||
          (k.judul || "").toLowerCase().includes(sTerm),
      );

      const syntheticItems: KBLIMappingItem[] = [];
      matching2025.forEach((k) => {
        // Check if this code is already represented in fullGroupedResults as kbli_2020.kode
        const alreadyHas = fullGroupedResults.some(
          (item) => item.kbli_2020?.kode === k.kode,
        );
        if (!alreadyHas) {
          syntheticItems.push({
            kbli_2020: {
              kode: k.kode,
              judul: k.judul,
              uraian: k.uraian,
            },
            kbli_2025: {
              kode: k.kode,
              judul: k.judul,
              uraian: k.uraian,
            },
            jenis_perubahan: "KBLI tidak berubah",
          });
        }
      });

      const finalResults = [...fullGroupedResults, ...syntheticItems];
      setResults(finalResults);
      setHasSearched(true);
    } catch (err) {
      console.error("Error during KBLI search:", err);
      setResults([]);
      setHasSearched(true);
    }
  };

  const addMappingGroup = async (kode2020: string) => {
    const allData = ((mappingData as any).data || []) as KBLIMappingItem[];
    let group = allData.filter((item) => item.kbli_2020?.kode === kode2020);
    if (group.length === 0) {
      group = results.filter((item) => item.kbli_2020?.kode === kode2020);
    }
    const kbli2025Baru = await loadKbli2025Baru();
    const expandedGroup = expandKblis(group, kbli2025Baru);

    const newItemsToProcess = expandedGroup.filter(
      (item) =>
        !selectedMappings.some(
          (m) =>
            m.kbli_2020.kode === item.kbli_2020.kode &&
            m.kbli_2025?.kode === item.kbli_2025?.kode,
        ),
    );

    if (newItemsToProcess.length === 0) return;

    setIsLoadingDetails(kode2020);

    const tempCache = { ...dpbCache };
    const processedItems: SelectedMappingItem[] = [];

    for (const item of newItemsToProcess) {
      const targetKode = item.kbli_2025?.kode;
      let availableDpb: DpbScopeData[] | undefined = undefined;

      if (targetKode) {
        try {
          if (tempCache[targetKode]) {
            availableDpb = tempCache[targetKode];
          } else {
            // Ruang lingkup dari data DPB lokal (bulk-save 1.559 kode) —
            // endpoint dpb.unpad.ac.id sudah mati, jangan dipakai lagi.
            const localScopes = await loadDpbScopesLocal(targetKode);
            if (localScopes) {
              tempCache[targetKode] = localScopes;
              availableDpb = localScopes;
            }
          }
        } catch (error) {
          console.warn(`Error loading KBLI ${targetKode} details:`, error);
        }
      }

      let newScopes: ScopeItem[] = [];

      if (availableDpb && availableDpb.length > 0) {
        const uniqueScopes = Array.from(
          new Set<string>(availableDpb.map((s) => s.ruangLingkup)),
        );
        newScopes = uniqueScopes.map((scopeName) => {
          const match = availableDpb!.find(
            (d) =>
              d.ruangLingkup === scopeName &&
              d.skalaUsaha.toLowerCase() === kelompokUsaha.toLowerCase(),
          );
          const defaultMatch =
            match || availableDpb!.find((d) => d.ruangLingkup === scopeName);

          const riskLevel = RISK_LEVELS.find(
            (r) => r.value === calculateRisk("", kelompokUsaha),
          );

          return {
            id: Math.random().toString(36).substr(2, 9),
            ruangLingkup: scopeName,
            tingkatResiko: defaultMatch
              ? defaultMatch.tingkatRisiko
              : calculateRisk("", kelompokUsaha),
            izin: defaultMatch ? defaultMatch.izin : riskLevel?.permit || "NIB",
          };
        });
      } else {
        newScopes = [
          {
            id: Math.random().toString(36).substr(2, 9),
            ruangLingkup: "Belum tersedia data baru dari OSS",
            tingkatResiko: "Rendah",
            izin: "NIB",
          },
        ];
      }

      processedItems.push({
        ...item,
        id: Math.random().toString(36).substr(2, 9),
        scopes: newScopes,
        dpbScopes: availableDpb,
      });
    }

    setDpbCache(tempCache);
    setSelectedMappings((prev) => [...prev, ...processedItems]);
    setIsLoadingDetails(null);
    setSearchTerm("");
    setResults([]);
    setHasSearched(false);
  };

  const removeMappingGroup = (kode2020: string) => {
    setSelectedMappings(
      selectedMappings.filter((m) => m.kbli_2020.kode !== kode2020),
    );
  };

  const updateScope = (
    mappingId: string,
    scopeId: string,
    field: keyof ScopeItem,
    value: string,
  ) => {
    setSelectedMappings((prev) =>
      prev.map((m) => {
        if (m.id === mappingId) {
          const currentScopes = m.scopes || [];
          return {
            ...m,
            scopes: currentScopes.map((s) => {
              if (s.id === scopeId) {
                if (field === "tingkatResiko") {
                  const riskLevel = RISK_LEVELS.find((r) => r.value === value);
                  return {
                    ...s,
                    [field]: value,
                    izin: riskLevel?.permit || "",
                  };
                }
                if (field === "ruangLingkup") {
                  const autoData = m.kbli_2025?.kode
                    ? calculateScopeData(value, kelompokUsaha, m.kbli_2025.kode || "")
                    : { tingkatResiko: "Rendah", izin: "NIB" };
                  return {
                    ...s,
                    [field]: value,
                    tingkatResiko: autoData.tingkatResiko,
                    izin: autoData.izin,
                  };
                }
                return { ...s, [field]: value };
              }
              return s;
            }),
          };
        }
        return m;
      }),
    );
  };

  const updateMappingScopes = (mappingId: string, count: number) => {
    const num = count || 1;
    setSelectedMappings((prev) =>
      prev.map((m) => {
        if (m.id === mappingId) {
          const currentScopes = m.scopes || [];
          if (num > currentScopes.length) {
            const newScopes = [...currentScopes];
            for (let i = currentScopes.length; i < num; i++) {
              newScopes.push({
                id: Math.random().toString(36).substr(2, 9),
                ruangLingkup: "",
                tingkatResiko: "Rendah",
                izin: "NIB",
              });
            }
            return { ...m, scopes: newScopes };
          } else if (num < currentScopes.length && num >= 1) {
            return { ...m, scopes: currentScopes.slice(0, num) };
          }
        }
        return m;
      }),
    );
  };

  const addMappingScope = (mappingId: string) => {
    setSelectedMappings((prev) =>
      prev.map((m) => {
        if (m.id === mappingId) {
          const currentScopes = m.scopes || [];
          return {
            ...m,
            scopes: [
              ...currentScopes,
              {
                id: Math.random().toString(36).substr(2, 9),
                ruangLingkup: "",
                tingkatResiko: "Rendah",
                izin: "NIB",
              },
            ],
          };
        }
        return m;
      }),
    );
  };

  const removeMappingScope = (mappingId: string, scopeId: string) => {
    setSelectedMappings((prev) =>
      prev.map((m) => {
        if (m.id === mappingId) {
          const currentScopes = m.scopes || [];
          const newScopes = currentScopes.filter((s) => s.id !== scopeId);
          return {
            ...m,
            scopes: newScopes.length > 0 ? newScopes : [
              {
                id: Math.random().toString(36).substr(2, 9),
                ruangLingkup: "",
                tingkatResiko: "Rendah",
                izin: "NIB",
              }
            ],
          };
        }
        return m;
      }),
    );
  };

  const updateMappingCatatan = (mappingId: string, value: string) => {
    setSelectedMappings((prev) =>
      prev.map((m) => {
        if (m.id === mappingId) {
          return { ...m, catatan: value };
        }
        return m;
      }),
    );
  };

  const handlePrintDocx = async (customRecord?: any) => {
    const activeNamaPT = (customRecord ? (customRecord.nama || "") : namaPT).trim() || "PT KAIYE TECHNOLOGY INDONESIA";
    const activeKelompokUsaha = customRecord ? (customRecord.kelompokUsaha || "Mikro") : kelompokUsaha;
    const activeSelectedMappings = customRecord ? (customRecord.selectedItems || []) : selectedMappings;

    const run = (text: string, options: { bold?: boolean; size?: number; color?: string; italic?: boolean } = {}) => {
      return new TextRun({
        text,
        font: "Arial",
        bold: options.bold,
        size: (options.size || 10) * 2,
        color: options.color || "334155",
        italics: options.italic,
      });
    };

    const para = (children: (TextRun | any)[], options: { alignment?: any; spaceBefore?: number; spaceAfter?: number; fillColor?: string } = {}) => {
      return new Paragraph({
        children,
        alignment: options.alignment || AlignmentType.LEFT,
        shading: options.fillColor ? { fill: options.fillColor } : undefined,
        spacing: {
          before: options.spaceBefore !== undefined ? options.spaceBefore : 100,
          after: options.spaceAfter !== undefined ? options.spaceAfter : 100,
        },
      });
    };

    const cell = (paragraphs: Paragraph[], options: { widthPercent?: number; fillColor?: string; colSpan?: number; rowSpan?: number } = {}) => {
      return new TableCell({
        children: paragraphs,
        columnSpan: options.colSpan,
        rowSpan: options.rowSpan,
        width: options.widthPercent ? { size: options.widthPercent, type: WidthType.PERCENTAGE } : undefined,
        shading: options.fillColor ? { fill: options.fillColor } : undefined,
        margins: {
          top: 100,
          bottom: 100,
          left: 150,
          right: 150,
        },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: "E2E8F0" },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: "E2E8F0" },
          left: { style: BorderStyle.SINGLE, size: 4, color: "E2E8F0" },
          right: { style: BorderStyle.SINGLE, size: 4, color: "E2E8F0" },
        },
      });
    };

    const {
      countTidakBerubah,
      countRecoding,
      countGabung,
      countLebur,
      countPecah,
      totalKbli,
    } = computeKbliCategoryCounts(activeSelectedMappings);

    const elements: any[] = [];

    const letterheadTable = new Table({
      rows: [
        new TableRow({
          children: [
            new TableCell({
              children: [
                para([run("NUKANTINI PUTRI PARINCHA, SH., M.Kn", { bold: true, size: 12, color: "0F3057" })]),
                para([run("NOTARIS/PPAT", { bold: true, size: 10, color: "0F3057" })], { spaceBefore: 50 }),
                para([run("SK MENTERI HUKUM DAN HAK ASASI MANUSIA REPUBLIK INDONESIA", { size: 7.5 })], { spaceBefore: 50 }),
                para([run("NO. C-309.HT 03.01-Th. 2007, Tanggal 23 Agustus 2007", { size: 7.5 })], { spaceBefore: 0 }),
                para([run("SK. KEPALA BADAN PERTANAHAN NASIONAL REPUBLIK INDONESIA", { size: 7.5 })], { spaceBefore: 50 }),
                para([run("NO. 1 - XVII - PPAT - 2009, Tanggal 12 Februari 2009", { size: 7.5 })], { spaceBefore: 0 }),
              ],
              width: { size: 60, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.NONE, size: 0, color: "auto" },
                bottom: { style: BorderStyle.NONE, size: 0, color: "auto" },
                left: { style: BorderStyle.NONE, size: 0, color: "auto" },
                right: { style: BorderStyle.NONE, size: 0, color: "auto" },
              },
            }),
            new TableCell({
              children: [
                para([run("Office:", { bold: true, size: 8.5 })]),
                para([run("Komp. PPR-ITB Kav. F-5 Dago Giri,", { size: 8.5 })], { spaceBefore: 0 }),
                para([run("Lembang, Kab. Bandung Barat", { size: 8.5 })], { spaceBefore: 0 }),
                para([run("HP: 08112007061", { size: 8.5 })], { spaceBefore: 100 }),
              ],
              width: { size: 40, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.NONE, size: 0, color: "auto" },
                bottom: { style: BorderStyle.NONE, size: 0, color: "auto" },
                left: { style: BorderStyle.NONE, size: 0, color: "auto" },
                right: { style: BorderStyle.NONE, size: 0, color: "auto" },
              },
            }),
          ]
        }),
        new TableRow({
          children: [
            new TableCell({
              children: [],
              columnSpan: 2,
              borders: {
                top: { style: BorderStyle.SINGLE, size: 16, color: "0F3057" },
                bottom: { style: BorderStyle.NONE, size: 0, color: "auto" },
                left: { style: BorderStyle.NONE, size: 0, color: "auto" },
                right: { style: BorderStyle.NONE, size: 0, color: "auto" },
              },
            })
          ]
        })
      ],
      width: { size: 100, type: WidthType.PERCENTAGE },
    });

    elements.push(letterheadTable);
    elements.push(para([], { spaceBefore: 200 }));

    elements.push(para([run("ADJUSTMENT RECOMMENDATION", { bold: true, size: 14, color: "0F3057" })], { alignment: AlignmentType.CENTER, spaceBefore: 200 }));
    elements.push(para([run("KBLI 2020 TO KBLI 2025", { bold: true, size: 18, color: "0F3057" })], { alignment: AlignmentType.CENTER, spaceBefore: 50, spaceAfter: 200 }));

    const companyTable = new Table({
      rows: [
        new TableRow({
          children: [
            cell([para([run("Company Name:", { bold: true, size: 9.5, color: "0F3057" })])], { widthPercent: 30, fillColor: "F8FAFC" }),
            cell([para([run(activeNamaPT, { bold: true, size: 9.5, color: "0F766E" })])], { widthPercent: 70, fillColor: "F8FAFC" }),
          ]
        }),
        new TableRow({
          children: [
            cell([para([run("Business Scale:", { bold: true, size: 9.5, color: "0F3057" })])], { widthPercent: 30, fillColor: "F8FAFC" }),
            cell([para([run(translateBusinessScale(activeKelompokUsaha, true), { bold: true, size: 9.5, color: "0F766E" })])], { widthPercent: 70, fillColor: "F8FAFC" }),
          ]
        }),
      ],
      width: { size: 100, type: WidthType.PERCENTAGE },
    });
    elements.push(companyTable);
    elements.push(para([], { spaceAfter: 200 }));

    elements.push(para([run("MAPPING SUMMARY", { bold: true, size: 12, color: "0F3057" })], { spaceBefore: 200, spaceAfter: 100 }));
    
    const statsTable = new Table({
      rows: [
        new TableRow({
          children: [
            cell([
              para([run(countTidakBerubah.toString(), { bold: true, size: 14, color: "10B981" })], { alignment: AlignmentType.CENTER }),
              para([run("Unchanged KBLI", { size: 8, bold: true, color: "10B981" })], { alignment: AlignmentType.CENTER })
            ], { fillColor: "ECFDF5" }),
            cell([
              para([run(countRecoding.toString(), { bold: true, size: 14, color: "0084FF" })], { alignment: AlignmentType.CENTER }),
              para([run("Recoding / Move Code", { size: 8, bold: true, color: "0084FF" })], { alignment: AlignmentType.CENTER })
            ], { fillColor: "F0F9FF" }),
            cell([
              para([run(countGabung.toString(), { bold: true, size: 14, color: "22C55E" })], { alignment: AlignmentType.CENTER }),
              para([run("Merge Code", { size: 8, bold: true, color: "22C55E" })], { alignment: AlignmentType.CENTER })
            ], { fillColor: "F0FDF4" }),
            cell([
              para([run(countLebur.toString(), { bold: true, size: 14, color: "F59E0B" })], { alignment: AlignmentType.CENTER }),
              para([run("Merge Scope", { size: 8, bold: true, color: "F59E0B" })], { alignment: AlignmentType.CENTER })
            ], { fillColor: "FFF7ED" }),
            cell([
              para([run(countPecah.toString(), { bold: true, size: 14, color: "EF4444" })], { alignment: AlignmentType.CENTER }),
              para([run("Split Code", { size: 8, bold: true, color: "EF4444" })], { alignment: AlignmentType.CENTER })
            ], { fillColor: "FEF2F2" }),
            cell([
              para([run(totalKbli.toString(), { bold: true, size: 14, color: "64748B" })], { alignment: AlignmentType.CENTER }),
              para([run("Total Active KBLI", { size: 8, bold: true, color: "64748B" })], { alignment: AlignmentType.CENTER })
            ], { fillColor: "F1F5F9" }),
          ]
        })
      ],
      width: { size: 100, type: WidthType.PERCENTAGE },
    });
    elements.push(statsTable);
    elements.push(para([], { spaceAfter: 200 }));

    const summaryRows: TableRow[] = [];
    summaryRows.push(new TableRow({
      children: [
        cell([para([run("KBLI 2020", { bold: true, size: 9, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
        cell([para([run("KBLI 2020 Name", { bold: true, size: 9, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
        cell([para([run("KBLI 2025", { bold: true, size: 9, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
        cell([para([run("KBLI 2025 Name", { bold: true, size: 9, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
        cell([para([run("Change Type", { bold: true, size: 9, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
        cell([para([run("Mapping Explanation", { bold: true, size: 9, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
      ]
    }));

    activeSelectedMappings.forEach((item) => {
      const kbli2020 = item.kbli_2020;
      let jp = item.jenis_perubahan || "Recoding";
      let keterangan = "-";
      
      const jpLower = jp.toLowerCase();
      if (jpLower.includes("pecah")) keterangan = "One old code split into multiple new codes.";
      else if (jpLower.includes("gabung")) keterangan = "Two or more old codes merged into one new KBLI 2025 code.";
      else if (jpLower.includes("lebur")) keterangan = "Scope expanded or merged into a single new code.";
      else if (jpLower.includes("recoding") || jpLower.includes("pindah")) keterangan = "Code changes due to adjustments in KBLI structure.";
      else if (jpLower.includes("tidak berubah")) keterangan = "No changes to the KBLI code and title.";
      
      let k25Kode = item.kbli_2025?.kode || "-";
      let k25Judul = item.kbli_2025?.judul || "-";
      if (k25Kode.length > 7) {
         k25Judul = k25Kode;
         k25Kode = item.kbli_2025?.judul || "-";
      }

      let jpColor = "0E766E";
      if (jpLower.includes("pecah")) jpColor = "EF4444";
      else if (jpLower.includes("tidak berubah")) jpColor = "10B981";
      else if (jpLower.includes("gabung")) jpColor = "22C55E";
      else if (jpLower.includes("lebur")) jpColor = "F59E0B";

      summaryRows.push(new TableRow({
        children: [
          cell([para([run(kbli2020.kode, { bold: true, size: 8.5, color: "0F3057" })], { alignment: AlignmentType.CENTER })]),
          cell([para([run(kbli2020.judul, { size: 8.5, color: "0F3057" })])]),
          cell([para([run(k25Kode, { bold: true, size: 8.5, color: "0F766E" })], { alignment: AlignmentType.CENTER })]),
          cell([para([run(k25Judul, { size: 8.5, color: "0F766E" })])]),
          cell([para([run(jp, { bold: true, size: 8.5, color: jpColor })], { alignment: AlignmentType.CENTER })]),
          cell([para([run(keterangan, { size: 8.5 })])]),
        ]
      }));
    });

    elements.push(new Table({
      rows: summaryRows,
      width: { size: 100, type: WidthType.PERCENTAGE }
    }));
    elements.push(para([], { spaceAfter: 200 }));

    const kbli2025List: { kode: string; judul: string; uraian: string }[] = [];
    const seenCodes = new Set<string>();

    activeSelectedMappings.forEach(m => {
      const kbli2025 = m.kbli_2025;
      if (kbli2025) {
        let tKode = (kbli2025.kode || "").trim();
        let tJudul = (kbli2025.judul || "").trim();
        let tUraian = (kbli2025.uraian || "").trim();
        
        const kIsTitle = tKode.length > 7 || (tKode && !/^\d+$/.test(tKode));
        const jIsCode = tJudul && /^\d+$/.test(tJudul) && tJudul.length <= 7;
        if (kIsTitle && jIsCode) {
          const temp = tKode;
          tKode = tJudul;
          tJudul = temp;
        }

        if (tKode && tKode !== "DIHAPUS") {
          if (!seenCodes.has(tKode)) {
            seenCodes.add(tKode);
            kbli2025List.push({
              kode: tKode,
              judul: tJudul,
              uraian: tUraian
            });
          }
        }
      }
    });

    kbli2025List.sort((a, b) => a.kode.localeCompare(b.kode));

    if (kbli2025List.length > 0) {
      elements.push(new Paragraph({ children: [new PageBreak()] }));
      elements.push(letterheadTable);
      elements.push(para([], { spaceBefore: 200 }));

      elements.push(para([run("DETAILS OF KBLI 2025 IN SUMMARY", { bold: true, size: 12, color: "0F3057" })], { spaceBefore: 200, spaceAfter: 100 }));

      const detailRows: TableRow[] = [];
      detailRows.push(new TableRow({
        children: [
          cell([para([run("KBLI CODE", { bold: true, size: 9, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
          cell([para([run("KBLI TITLE", { bold: true, size: 9, color: "FFFFFF" })])], { fillColor: "0F3057" }),
          cell([para([run("KBLI DESCRIPTION", { bold: true, size: 9, color: "FFFFFF" })])], { fillColor: "0F3057" }),
        ]
      }));

      kbli2025List.forEach(item => {
        detailRows.push(new TableRow({
          children: [
            cell([para([run(item.kode, { bold: true, size: 8.5, color: "0F766E" })], { alignment: AlignmentType.CENTER })]),
            cell([para([run(item.judul, { bold: true, size: 8.5, color: "0F3057" })])]),
            cell([para([run(item.uraian || "-", { size: 8.5 })], { alignment: AlignmentType.LEFT })]),
          ]
        }));
      });

      elements.push(new Table({
        rows: detailRows,
        width: { size: 100, type: WidthType.PERCENTAGE }
      }));
      elements.push(para([], { spaceAfter: 200 }));

      const kbli2025ScopesMap = new Map<string, any[]>();
      activeSelectedMappings.forEach(m => {
        const kbli2025 = m.kbli_2025;
        if (kbli2025) {
          let tKode = (kbli2025.kode || "").trim();
          const tJudul = (kbli2025.judul || "").trim();
          
          const kIsTitle = tKode.length > 7 || (tKode && !/^\d+$/.test(tKode));
          const jIsCode = tJudul && /^\d+$/.test(tJudul) && tJudul.length <= 7;
          if (kIsTitle && jIsCode) {
            tKode = tJudul;
          }

          if (tKode && tKode !== "DIHAPUS") {
            const currentScopes = m.scopes || [];
            if (!kbli2025ScopesMap.has(tKode)) {
              kbli2025ScopesMap.set(tKode, []);
            }
            const list = kbli2025ScopesMap.get(tKode)!;
            currentScopes.forEach(s => {
              if (s && s.ruangLingkup && s.ruangLingkup.trim() !== "") {
                if (!list.some(existing => existing.ruangLingkup === s.ruangLingkup)) {
                  list.push(s);
                }
              }
            });
          }
        }
      });

      await fillScopesFromDpb(kbli2025ScopesMap, activeKelompokUsaha);
      elements.push(new Paragraph({ children: [new PageBreak()] }));
      elements.push(letterheadTable);
      elements.push(para([], { spaceBefore: 200 }));

      elements.push(para([run("SCOPE OF KBLI 2025 IN SUMMARY", { bold: true, size: 12, color: "0F3057" })], { spaceBefore: 200, spaceAfter: 100 }));

      kbli2025List.forEach((item, idx) => {
        elements.push(para([run(`${idx + 1}. KBLI ${item.kode}: ${item.judul.toUpperCase()}`, { bold: true, size: 10, color: "0F3057" })], { spaceBefore: 150, spaceAfter: 50 }));

        const scopes = kbli2025ScopesMap.get(item.kode) || [];
        const scopeRows: TableRow[] = [];

        scopeRows.push(new TableRow({
          children: [
            cell([para([run("No", { bold: true, size: 8.5, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
            cell([para([run("Business Scope", { bold: true, size: 8.5, color: "FFFFFF" })])], { fillColor: "0F3057" }),
            cell([para([run("Risk Level", { bold: true, size: 8.5, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
            cell([para([run("Permit", { bold: true, size: 8.5, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
            cell([para([run("Type of Permit", { bold: true, size: 8.5, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" }),
          ]
        }));

        if (scopes.length === 0) {
          scopeRows.push(new TableRow({
            children: [
              cell([para([run("1", { size: 8.5 })], { alignment: AlignmentType.CENTER })]),
              cell([para([run("New data from OSS not yet available", { size: 8.5, italic: true })])]),
              cell([para([run("N/A", { size: 8.5 })], { alignment: AlignmentType.CENTER })]),
              cell([para([run("N/A", { size: 8.5 })], { alignment: AlignmentType.CENTER })]),
              cell([para([run("N/A", { size: 8.5 })], { alignment: AlignmentType.CENTER })]),
            ]
          }));
        } else {
          scopes.forEach((s, sIdx) => {
            let displayRisiko = translateRiskLevel(s.tingkatResiko || "-", true);
            let displayIzin = "-";
            let displayJenisIzin = "-";

            const izinText = s.izin || "";
            if (izinText === "NIB") {
              displayIzin = "NIB";
              displayJenisIzin = "-";
            } else if (izinText.toLowerCase().includes("sertifikat standar")) {
              displayIzin = "Standard Certificate";
              if (izinText.toLowerCase().includes("self declare")) {
                displayJenisIzin = "Standard Certificate (Self Declared)";
              } else {
                displayJenisIzin = "Standard Certificate (Verified)";
              }
            } else if (izinText.toLowerCase().includes("izin")) {
              displayIzin = "Permit";
              displayJenisIzin = "Business / Operational Permit";
            } else if (izinText) {
              displayIzin = izinText;
              displayJenisIzin = "-";
            } else if (s.tingkatResiko) {
              displayIzin = translateIzinValue(getAutoIzin(s.tingkatResiko), true);
              displayJenisIzin = "-";
            }

            scopeRows.push(new TableRow({
              children: [
                cell([para([run((sIdx + 1).toString(), { size: 8.5 })], { alignment: AlignmentType.CENTER })]),
                cell([para([run(s.ruangLingkup || "-", { size: 8.5 })])]),
                cell([para([run(displayRisiko, { size: 8.5, bold: true, color: displayRisiko.includes("High") ? "EF4444" : "0F766E" })], { alignment: AlignmentType.CENTER })]),
                cell([para([run(displayIzin, { size: 8.5 })], { alignment: AlignmentType.CENTER })]),
                cell([para([run(displayJenisIzin, { size: 8.5 })], { alignment: AlignmentType.CENTER })]),
              ]
            }));
          });
        }

        elements.push(new Table({
          rows: scopeRows,
          width: { size: 100, type: WidthType.PERCENTAGE }
        }));
      });
      elements.push(para([], { spaceAfter: 200 }));
    }

    elements.push(new Paragraph({ children: [new PageBreak()] }));
    elements.push(letterheadTable);
    elements.push(para([], { spaceBefore: 200 }));

    const conclusionHeaderTable = new Table({
      rows: [
        new TableRow({
          children: [
            cell([para([run("CONCLUSION OF ANALYSIS AND RECOMMENDATIONS", { bold: true, size: 10, color: "FFFFFF" })])], { fillColor: "0F3057" })
          ]
        })
      ],
      width: { size: 100, type: WidthType.PERCENTAGE }
    });
    elements.push(conclusionHeaderTable);
    elements.push(para([], { spaceBefore: 150 }));

    // Kesimpulan berbasis data: temuan, daftar kode, profil risiko, dan
    // rekomendasi dihitung dari pemetaan dalam laporan ini.
    const conclusionData = buildMappingConclusion(activeSelectedMappings);
    const conclusionBlocks = getConclusionBlocks(conclusionData, {
      isEn: true,
      scaleLabel: translateBusinessScale(activeKelompokUsaha, true),
    });
    conclusionBlocks.forEach((block) => {
      if (block.kind === "subhead") {
        elements.push(para([run(block.text, { bold: true, size: 10, color: "0F3057" })], { spaceBefore: 200, spaceAfter: 60 }));
      } else if (block.kind === "para") {
        elements.push(para([run(block.text, { size: 8.5 })], { alignment: AlignmentType.BOTH, spaceAfter: 80 }));
      } else if (block.kind === "bullets") {
        block.items.forEach((item) => {
          elements.push(para([run(`•  ${item}`, { size: 8.5 })], { spaceAfter: 60 }));
        });
      } else if (block.kind === "numbered") {
        block.items.forEach((item, idx) => {
          elements.push(para([run(`${idx + 1}.  ${item}`, { size: 8.5 })], { spaceAfter: 60 }));
        });
      } else if (block.kind === "table") {
        const cRows: TableRow[] = [];
        cRows.push(new TableRow({
          children: block.head.map((h) =>
            cell([para([run(h, { bold: true, size: 8.5, color: "FFFFFF" })], { alignment: AlignmentType.CENTER })], { fillColor: "0F3057" })),
        }));
        block.rows.forEach((r) => {
          cRows.push(new TableRow({
            children: r.map((v, ci) =>
              cell([para([run(v, { bold: ci === 0, size: 8.5, color: ci === 0 ? "0F3057" : "334155" })], { alignment: ci === 0 ? AlignmentType.CENTER : AlignmentType.LEFT })])),
          }));
        });
        elements.push(new Table({ rows: cRows, width: { size: 100, type: WidthType.PERCENTAGE } }));
        elements.push(para([], { spaceAfter: 100 }));
        if (block.note) {
          elements.push(para([run(block.note, { size: 8, italic: true, color: "64748B" })], { spaceAfter: 80 }));
        }
      }
    });

    elements.push(para([], { spaceBefore: 200 }));
    const disclaimerTable = new Table({
      rows: [
        new TableRow({
          children: [
            new TableCell({
              children: [
                para([run("Notes: Data compiled based on oss.go.id, if there are discrepancies in the future due to new regulations, it is not the responsibility of the Notary Office.", { size: 8, italic: true, color: "64748B" })]),
                para([run("Notaris/PPAT: Nukantini Putri Parincha, SH., M.Kn. — Komp. PPR-ITB Kav. F-5 Dago Giri, Lembang, Kab. Bandung Barat", { size: 7.5, color: "7C8BA1" })], { spaceBefore: 50 }),
              ],
              borders: {
                top: { style: BorderStyle.SINGLE, size: 8, color: "CBD5E1" },
                bottom: { style: BorderStyle.NONE, size: 0, color: "auto" },
                left: { style: BorderStyle.NONE, size: 0, color: "auto" },
                right: { style: BorderStyle.NONE, size: 0, color: "auto" },
              },
              width: { size: 100, type: WidthType.PERCENTAGE }
            })
          ]
        })
      ],
      width: { size: 100, type: WidthType.PERCENTAGE }
    });
    elements.push(disclaimerTable);

    const doc = new Document({
      sections: [
        {
          properties: {
            page: {
              margin: { top: 1100, right: 1100, bottom: 1100, left: 1100 },
            }
          },
          children: elements,
        }
      ]
    });

    const blob = await Packer.toBlob(doc);
    const cleanPT = activeNamaPT.trim();
    saveAs(blob, `KBLI Migration ${cleanPT}.docx`);
  };

  const handlePrint = async (lang: "id" | "en" = "id", customRecord?: any) => {
    const isEn = lang === "en";
    if (isEn) {
      handlePrintDocx(customRecord);
      return;
    }
    const activeNamaPT = customRecord ? (customRecord.nama || "") : namaPT;
    const activeKelompokUsaha = customRecord ? (customRecord.kelompokUsaha || "Mikro") : kelompokUsaha;
    const activeSelectedMappings = customRecord ? (customRecord.selectedItems || []) : selectedMappings;
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.width;
    const pageHeight = doc.internal.pageSize.height;

    let currentY = 0;

    const addLetterhead = (isFirstPage: boolean = false) => {
      if (isFirstPage) {
        doc.setTextColor(15, 48, 87); // Dark Blue Header
        doc.setFont("helvetica", "bold");
        doc.setFontSize(16);
        doc.text(isEn ? "ADJUSTMENT RECOMMENDATION" : "REKOMENDASI PENYESUAIAN", 14, 15);
        doc.setFontSize(26);
        doc.text(isEn ? "KBLI 2020 TO KBLI 2025" : "KBLI 2020 KE KBLI 2025", 14, 25);
        
        doc.setDrawColor(15, 48, 87);
        doc.setLineWidth(0.8);
        doc.line(14, 29, pageWidth - 14, 29);
        doc.setLineWidth(0.3);
        doc.line(14, 30, pageWidth - 14, 30);

        // Left Info
        doc.setTextColor(15, 48, 87);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text("NUKANTINI PUTRI PARINCHA, SH., M.Kn", 14, 36);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.text("NOTARIS/PPAT", 14, 40);

        doc.setTextColor(0, 0, 0);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.text("SK MENTERI HUKUM DAN HAK ASASI MANUSIA REPUBLIK INDONESIA", 14, 45);
        doc.text("NO. C-309.HT 03.01-Th. 2007, Tanggal 23 Agustus 2007", 14, 49);
        doc.text("SK. KEPALA BADAN PERTANAHAN NASIONAL REPUBLIK INDONESIA", 14, 53);
        doc.text("NO. 1 - XVII - PPAT - 2009, Tanggal 12 Februari 2009", 14, 57);

        // Right Info
        doc.setFontSize(9);
        doc.text("Kantor", pageWidth / 2 + 15, 36);
        doc.text(":", pageWidth / 2 + 30, 36);
        const address = doc.splitTextToSize("Komp. PPR-ITB Kav. F-5 Dago Giri, Lembang, Kab. Bandung Barat", 60);
        doc.text(address, pageWidth / 2 + 32, 36);

        doc.text("HP", pageWidth / 2 + 15, 46);
        doc.text(":", pageWidth / 2 + 30, 46);
        doc.text("08112007061", pageWidth / 2 + 32, 46);

        currentY = 65;
        
        // Company Box
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(14, currentY, pageWidth - 28, 20, 2, 2, "FD");
        
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.setTextColor(15, 48, 87);
        doc.text("Nama", 20, currentY + 8);
        doc.text(":", 42, currentY + 8);
        doc.setTextColor(15, 118, 110);
        doc.text(activeNamaPT || "-", 46, currentY + 8);
        
        doc.setTextColor(15, 48, 87);
        doc.text("Skala Usaha", 20, currentY + 15);
        doc.text(":", 42, currentY + 15);
        doc.setTextColor(15, 118, 110);
        doc.text(translateBusinessScale(activeKelompokUsaha, isEn), 46, currentY + 15);

        currentY += 25;
      } else {
        doc.setLineWidth(0.3);
        doc.setDrawColor(180, 180, 180);
        doc.line(14, 12, pageWidth - 14, 12);

        doc.setFont("helvetica", "italic");
        doc.setFontSize(8);
        doc.setTextColor(100, 100, 100);
        doc.text("NOTARIS/PPAT NUKANTINI PUTRI PARINCHA, SH., M.Kn", 14, 9);

        currentY = 20;
      }
    };

    const addFooter = () => {
      const pageCount = (doc as any).internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8.5);
        doc.setTextColor(100);
        doc.setFont("helvetica", "italic");

        doc.setDrawColor(180, 180, 180);
        doc.setLineWidth(0.5);
        doc.line(14, pageHeight - 21, pageWidth - 14, pageHeight - 21);

        const disclaimer = isEn
          ? "Notes: Data compiled based on oss.go.id, if there are discrepancies in the future due to new regulations, it is not the responsibility of the Notary Office."
          : "Catatan: Data disusun berdasarkan data oss.go.id. Apabila ada perbedaan di kemudian hari dikarenakan ada peraturan baru, bukan menjadi tanggung jawab Kantor Notaris.";

        const splitDisclaimer = doc.splitTextToSize(disclaimer, pageWidth - 28);
        doc.text(splitDisclaimer, 14, pageHeight - 16);

        const runningContact = "Notaris/PPAT: Nukantini Putri Parincha, SH., M.Kn. — Komp. PPR-ITB Kav. F-5 Dago Giri, Lembang, Kab. Bandung Barat";
        doc.setFontSize(7.5);
        doc.setTextColor(120, 120, 120);
        doc.setFont("helvetica", "normal");
        doc.text(runningContact, 14, pageHeight - 8);
        
        doc.setFont("helvetica", "bold");
        doc.text("Hal " + i + " dari " + pageCount, pageWidth - 14, pageHeight - 8, { align: "right" });
      }
    };

    addLetterhead(true);

    // --- RINGKASAN PEMETAAN ---
    doc.setFillColor(15, 48, 87);
    doc.roundedRect(14, currentY, 60, 8, 0, 0, "F");
    doc.setDrawColor(15, 48, 87);
    doc.line(74, currentY + 8, pageWidth - 14, currentY + 8);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text(isEn ? "MAPPING SUMMARY" : "RINGKASAN PEMETAAN", 18, currentY + 5.5);
    currentY += 12;

    const {
      countTidakBerubah,
      countRecoding,
      countGabung,
      countLebur,
      countPecah,
      totalKbli,
    } = computeKbliCategoryCounts(activeSelectedMappings);

    // Draw Stats Boxes (6 boxes with custom vector icons)
    const gap = 3.5;
    const boxW = (pageWidth - 28 - (gap * 5)) / 6;
    const boxH = 22;

    const drawStatBoxOutline = (
      x: number,
      y: number,
      w: number,
      h: number,
      value: string,
      title1: string,
      title2: string,
      borderColor: number[],
      iconType: "check" | "sync" | "chain" | "venn" | "fork" | "clipboard"
    ) => {
      let fillColor = [248, 250, 252];
      if (iconType === "check") fillColor = [236, 253, 245];
      else if (iconType === "sync") fillColor = [240, 249, 255];
      else if (iconType === "chain") fillColor = [240, 253, 244];
      else if (iconType === "venn") fillColor = [255, 247, 237];
      else if (iconType === "fork") fillColor = [254, 242, 242];
      else if (iconType === "clipboard") fillColor = [241, 245, 249];

      // Draw background and border
      doc.setFillColor(fillColor[0], fillColor[1], fillColor[2]);
      doc.setDrawColor(borderColor[0], borderColor[1], borderColor[2]);
      doc.setLineWidth(0.4);
      doc.roundedRect(x, y, w, h, 2, 2, "FD");

      const centerX = x + 4.5;
      const centerY = y + h / 2;

      // Draw custom high-fidelity vector icons
      if (iconType === "check") {
        doc.setDrawColor(16, 185, 129);
        doc.setLineWidth(0.9);
        doc.ellipse(centerX, centerY, 2.4, 2.4, "S");
        doc.line(centerX - 1.2, centerY, centerX - 0.3, centerY + 0.8);
        doc.line(centerX - 0.3, centerY + 0.8, centerX + 1.2, centerY - 0.8);
      }
      else if (iconType === "sync") {
        doc.setDrawColor(14, 165, 233);
        doc.setLineWidth(0.8);
        doc.ellipse(centerX, centerY, 2.4, 2.4, "S");
        
        doc.setFillColor(fillColor[0], fillColor[1], fillColor[2]);
        doc.rect(centerX - 1.0, centerY - 3.2, 2.0, 1.2, "F");
        doc.rect(centerX - 1.0, centerY + 2.0, 2.0, 1.2, "F");
        
        doc.setFillColor(14, 165, 233);
        doc.triangle(centerX + 0.2, centerY - 3.2, centerX + 1.8, centerY - 2.4, centerX + 0.2, centerY - 1.4, "F");
        doc.triangle(centerX - 0.2, centerY + 3.2, centerX - 1.8, centerY + 2.4, centerX - 0.2, centerY + 1.4, "F");
      }
      else if (iconType === "chain") {
        doc.setDrawColor(21, 128, 61);
        doc.setLineWidth(1.0);
        doc.ellipse(centerX - 1.0, centerY + 0.8, 1.6, 1.6, "S");
        doc.ellipse(centerX + 1.0, centerY - 0.8, 1.6, 1.6, "S");
      }
      else if (iconType === "venn") {
        doc.setDrawColor(234, 88, 12);
        doc.setLineWidth(1.0);
        doc.ellipse(centerX - 1.0, centerY, 2.0, 2.0, "S");
        doc.ellipse(centerX + 1.0, centerY, 2.0, 2.0, "S");
      }
      else if (iconType === "fork") {
        doc.setDrawColor(185, 28, 28);
        doc.setLineWidth(0.8);
        doc.line(centerX - 2.2, centerY, centerX + 1.6, centerY - 2.2);
        doc.line(centerX - 2.2, centerY, centerX + 1.6, centerY + 2.2);
        
        doc.setFillColor(185, 28, 28);
        doc.ellipse(centerX - 2.2, centerY, 0.7, 0.7, "FD");
        doc.ellipse(centerX + 1.6, centerY - 2.2, 0.7, 0.7, "FD");
        doc.ellipse(centerX + 1.6, centerY + 2.2, 0.7, 0.7, "FD");
      }
      else if (iconType === "clipboard") {
        doc.setDrawColor(15, 48, 87);
        doc.setLineWidth(0.6);
        doc.rect(centerX - 2.4, centerY - 3.2, 4.8, 6.4, "S");
        
        doc.setFillColor(15, 48, 87);
        doc.rect(centerX - 0.9, centerY - 3.9, 1.8, 1.0, "FD");
        
        doc.line(centerX - 0.5, centerY - 1.0, centerX + 1.3, centerY - 1.0);
        doc.line(centerX - 0.5, centerY + 0.8, centerX + 1.3, centerY + 0.8);
        doc.line(centerX - 0.5, centerY + 2.6, centerX + 1.3, centerY + 2.6);
        
        doc.ellipse(centerX - 1.3, centerY - 1.0, 0.25, 0.25, "FD");
        doc.ellipse(centerX - 1.3, centerY + 0.8, 0.25, 0.25, "FD");
        doc.ellipse(centerX - 1.3, centerY + 2.6, 0.25, 0.25, "FD");
      }

      // Draw texts (right-aligned to leave space for the icons)
      if (iconType === "clipboard") {
        doc.setTextColor(15, 48, 87);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(5.8);
        doc.text(isEn ? "Total Active KBLI" : "Total KBLI Aktif", x + w - 1.8, y + 8, { align: "right" });

        doc.setFontSize(15);
        doc.text(value, x + w - 1.8, y + 17, { align: "right" });
      } else {
        doc.setTextColor(15, 48, 87);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(15);
        doc.text(value, x + w - 1.8, y + 9, { align: "right" });

        doc.setTextColor(15, 48, 87);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(5.5);
        if (title2) {
          doc.text(title1, x + w - 1.8, y + 14, { align: "right" });
          doc.text(title2, x + w - 1.8, y + 18, { align: "right" });
        } else {
          doc.text(title1, x + w - 1.8, y + 16, { align: "right" });
        }
      }
    };

    drawStatBoxOutline(14 + (boxW + gap) * 0, currentY, boxW, boxH, countTidakBerubah.toString(), isEn ? "Unchanged" : "KBLI Tidak", isEn ? "KBLI" : "Berubah", [16, 185, 129], "check");
    drawStatBoxOutline(14 + (boxW + gap) * 1, currentY, boxW, boxH, countRecoding.toString(), isEn ? "Recoding /" : "Recoding /", isEn ? "Move Code" : "Pindah Kode", [14, 165, 233], "sync");
    drawStatBoxOutline(14 + (boxW + gap) * 2, currentY, boxW, boxH, countGabung.toString(), isEn ? "Merge" : "Gabung", isEn ? "Code" : "Kode", [34, 197, 94], "chain");
    drawStatBoxOutline(14 + (boxW + gap) * 3, currentY, boxW, boxH, countLebur.toString(), isEn ? "Merge" : "Lebur", isEn ? "Scope" : "Cakupan", [245, 158, 11], "venn");
    drawStatBoxOutline(14 + (boxW + gap) * 4, currentY, boxW, boxH, countPecah.toString(), isEn ? "Split" : "Pecah", isEn ? "Code" : "Kode", [239, 68, 68], "fork");
    drawStatBoxOutline(14 + (boxW + gap) * 5, currentY, boxW, boxH, totalKbli.toString(), isEn ? "Total Active" : "Total KBLI", isEn ? "KBLI" : "Aktif", [100, 116, 139], "clipboard");
    
    currentY += 28;

    // --- SUMMARY TABLE ---
    // group items by KBLI 2020
    const summaryRows: any[] = [];
    const groupedSummary: { [key: string]: SelectedMappingItem[] } = {};
    activeSelectedMappings.forEach((s) => {
      const g = s.kbli_2020.kode;
      if (!groupedSummary[g]) groupedSummary[g] = [];
      groupedSummary[g].push(s);
    });

    Object.values(groupedSummary).forEach((items) => {
      const kbli2020 = items[0].kbli_2020;
      items.forEach((item, idx) => {
        let jp = item.jenis_perubahan || "Recoding";
        let keterangan = "-";
        
        const jpLower = jp.toLowerCase();
        if (jpLower.includes("pecah")) keterangan = "Satu kode lama dipecah menjadi beberapa kode baru.";
        else if (jpLower.includes("gabung")) keterangan = "Dua atau lebih kode lama menjadi satu kode baru pada KBLI 2025.";
        else if (jpLower.includes("lebur")) keterangan = "Ruang lingkup diperluas/peleburan cakupan menjadi satu kode baru.";
        else if (jpLower.includes("recoding") || jpLower.includes("pindah")) keterangan = "Perubahan kode akibat penyesuaian struktur KBLI.";
        else if (jpLower.includes("tidak berubah")) keterangan = "Tidak ada perubahan pada kode dan judul KBLI.";
        
        let k25Kode = item.kbli_2025?.kode || "-";
        let k25Judul = item.kbli_2025?.judul || "-";
        if (k25Kode.length > 7) {
           k25Judul = k25Kode;
           k25Kode = item.kbli_2025?.judul || "-";
        }
        
        if (idx === 0) {
          summaryRows.push([
            { content: kbli2020.kode, rowSpan: items.length, styles: { fontStyle: "bold", valign: "middle", halign: "center", textColor: [15, 48, 87] } },
            { content: kbli2020.judul, rowSpan: items.length, styles: { valign: "middle", textColor: [15, 48, 87] } },
            { content: k25Kode, styles: { fontStyle: "bold", textColor: [15, 118, 110] } },
            { content: k25Judul, styles: { textColor: [15, 118, 110] } },
            { content: jp, styles: { fontStyle: "bold", textColor: jpLower.includes("pecah") ? [239,68,68] : jpLower.includes("tidak berubah") ? [16,185,129] : jpLower.includes("gabung") ? [34,197,94] : jpLower.includes("lebur") ? [245,158,11] : [14,165,233] } },
            { content: keterangan, styles: { halign: "left" } },
            { content: item.catatan || "-", styles: { halign: "left" } }
          ]);
        } else {
          summaryRows.push([
            { content: k25Kode, styles: { fontStyle: "bold", textColor: [15, 118, 110] } },
            { content: k25Judul, styles: { textColor: [15, 118, 110] } },
            { content: jp, styles: { fontStyle: "bold", textColor: jpLower.includes("pecah") ? [239,68,68] : jpLower.includes("tidak berubah") ? [16,185,129] : jpLower.includes("gabung") ? [34,197,94] : jpLower.includes("lebur") ? [245,158,11] : [14,165,233] } },
            { content: keterangan, styles: { halign: "left" } },
            { content: item.catatan || "-", styles: { halign: "left" } }
          ]);
        }
      });
    });

    autoTable(doc, {
      startY: currentY,
      head: [[
        { content: isEn ? "KBLI\n2020" : "KBLI\n2020", styles: { halign: "center" } }, 
        { content: isEn ? "KBLI 2020 Name" : "Nama KBLI 2020", styles: { halign: "left" } }, 
        { content: isEn ? "KBLI\n2025" : "KBLI\n2025", styles: { halign: "center" } }, 
        { content: isEn ? "KBLI 2025 Name" : "Nama KBLI 2025", styles: { halign: "left" } }, 
        { content: isEn ? "Change\nType" : "Jenis\nPerubahan", styles: { halign: "center" } }, 
        { content: isEn ? "Mapping Explanation" : "Keterangan Pemetaan", styles: { halign: "left" } },
        { content: isEn ? "Notes" : "Catatan", styles: { halign: "left" } }
      ]],
      body: summaryRows,
      theme: "grid",
      headStyles: { fillColor: [15, 48, 87], textColor: [255, 255, 255], fontStyle: "bold", fontSize: 9 },
      styles: { fontSize: 8.5, textColor: [15, 48, 87], valign: "middle", cellPadding: 3, lineColor: [226, 232, 240] },
      columnStyles: {
        0: { cellWidth: 15, halign: "center" },
        1: { cellWidth: 35, halign: "left" },
        2: { cellWidth: 15, halign: "center" },
        3: { cellWidth: 35, halign: "left" },
        4: { cellWidth: 20, halign: "center" },
        5: { cellWidth: 35, halign: "left" },
        6: { cellWidth: "auto", halign: "left" }
      },
      margin: { top: 22, right: 14, bottom: 25, left: 14 },
    });
    
    // @ts-ignore
    currentY = doc.lastAutoTable.finalY + 12;

    // --- BAGIAN DETAIL PEMETAAN ---
    const kbli2025List: { kode: string; judul: string; uraian: string }[] = [];
    const seenCodes = new Set<string>();

    activeSelectedMappings.forEach(m => {
      const kbli2025 = m.kbli_2025;
      if (kbli2025) {
        let tKode = (kbli2025.kode || "").trim();
        let tJudul = (kbli2025.judul || "").trim();
        let tUraian = (kbli2025.uraian || "").trim();
        
        // Handle swap if code/title are reversed
        const kIsTitle = tKode.length > 7 || (tKode && !/^\d+$/.test(tKode));
        const jIsCode = tJudul && /^\d+$/.test(tJudul) && tJudul.length <= 7;
        if (kIsTitle && jIsCode) {
          const temp = tKode;
          tKode = tJudul;
          tJudul = temp;
        }

        if (tKode && tKode !== "DIHAPUS") {
          if (!seenCodes.has(tKode)) {
            seenCodes.add(tKode);
            kbli2025List.push({
              kode: tKode,
              judul: tJudul,
              uraian: tUraian
            });
          }
        }
      }
    });

    // Urutkan daftar KBLI 2025 agar rapi
    kbli2025List.sort((a, b) => a.kode.localeCompare(b.kode));

    if (kbli2025List.length > 0) {
      doc.addPage();
      addLetterhead(false);
      currentY = 20;

      doc.setFillColor(15, 48, 87);
      doc.rect(14, currentY, pageWidth - 28, 8, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text(isEn ? "DETAILS OF KBLI 2025 IN SUMMARY" : "RINCIAN KBLI 2025 YANG ADA DALAM RINGKASAN", 18, currentY + 5.5);
      currentY += 14;

      const kbli2025Rows = kbli2025List.map((item) => [
        item.kode,
        item.judul,
        item.uraian || "-"
      ]);

      autoTable(doc, {
        startY: currentY,
        head: [[
          { content: "KODE KBLI", styles: { halign: "center" as const } }, 
          { content: "JUDUL KBLI", styles: { halign: "left" as const } }, 
          { content: "URAIAN KBLI", styles: { halign: "left" as const } }
        ]],
        body: kbli2025Rows,
        theme: "grid",
        headStyles: { fillColor: [15, 48, 87], textColor: [255, 255, 255], fontStyle: "bold", fontSize: 9 },
        styles: { fontSize: 8.5, textColor: [0, 0, 0], valign: "top", cellPadding: 4, lineColor: [226, 232, 240] },
        columnStyles: {
          0: { cellWidth: 25, halign: "center", fontStyle: "bold", textColor: [15, 118, 110] },
          1: { cellWidth: 50, fontStyle: "bold" },
          2: { cellWidth: "auto", halign: "left" }
        },
        margin: { top: 22, right: 14, bottom: 25, left: 14 },
      });

      // @ts-ignore
      currentY = doc.lastAutoTable.finalY + 12;

      // Group or find unique scopes per KBLI 2025
      const kbli2025ScopesMap = new Map<string, any[]>();

      activeSelectedMappings.forEach(m => {
        const kbli2025 = m.kbli_2025;
        if (kbli2025) {
          let tKode = (kbli2025.kode || "").trim();
          const tJudul = (kbli2025.judul || "").trim();
          
          // Handle swap if code/title are reversed
          const kIsTitle = tKode.length > 7 || (tKode && !/^\d+$/.test(tKode));
          const jIsCode = tJudul && /^\d+$/.test(tJudul) && tJudul.length <= 7;
          if (kIsTitle && jIsCode) {
            tKode = tJudul;
          }

          if (tKode && tKode !== "DIHAPUS") {
            const currentScopes = m.scopes || [];
            if (!kbli2025ScopesMap.has(tKode)) {
              kbli2025ScopesMap.set(tKode, []);
            }
            const list = kbli2025ScopesMap.get(tKode)!;
            currentScopes.forEach(s => {
              if (s && s.ruangLingkup && s.ruangLingkup.trim() !== "") {
                if (!list.some(existing => existing.ruangLingkup === s.ruangLingkup)) {
                  list.push(s);
                }
              }
            });
          }
        }
      });

      await fillScopesFromDpb(kbli2025ScopesMap, activeKelompokUsaha);

      // --- HALAMAN RUANG LINGKUP KBLI 2025 ---
      doc.addPage();
      addLetterhead(false);
      currentY = 20;

      doc.setFillColor(15, 48, 87);
      doc.rect(14, currentY, pageWidth - 28, 8, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text(isEn ? "SCOPE OF KBLI 2025 IN SUMMARY" : "RUANG LINGKUP KBLI 2025 YANG ADA DALAM RINGKASAN", 18, currentY + 5.5);
      currentY += 14;

      kbli2025List.forEach((item, index) => {
        if (currentY > pageHeight - 50) {
          doc.addPage();
          addLetterhead(false);
          currentY = 20;
        }

        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 48, 87);
        doc.text(`${index + 1}. KBLI ${item.kode}: ${item.judul.toUpperCase()}`, 14, currentY);
        currentY += 5;

        const scopes = kbli2025ScopesMap.get(item.kode) || [];
        const tableRows: any[] = [];

        if (scopes.length === 0) {
          tableRows.push([
            1,
            "Belum tersedia data baru dari OSS",
            "N/A",
            "N/A",
            "N/A"
          ]);
        } else {
          scopes.forEach((s, sIdx) => {
            let displayRisiko = s.tingkatResiko || "-";
            let displayIzin = "-";
            let displayJenisIzin = "-";

            const izinText = s.izin || "";
            if (izinText === "NIB") {
              displayIzin = "NIB";
              displayJenisIzin = "-";
            } else if (izinText.toLowerCase().includes("sertifikat standar")) {
              displayIzin = "Sertifikat Standar";
              if (izinText.toLowerCase().includes("self declare")) {
                displayJenisIzin = "Sertifikat Standar (Self Declare)";
              } else {
                displayJenisIzin = "Sertifikat Standar (Verifikasi)";
              }
            } else if (izinText.toLowerCase().includes("izin")) {
              displayIzin = "Izin";
              displayJenisIzin = "Izin Usaha / Operasional";
            } else if (izinText) {
              displayIzin = izinText;
              displayJenisIzin = "-";
            } else if (s.tingkatResiko) {
              displayIzin = getAutoIzin(s.tingkatResiko);
              displayJenisIzin = "-";
            }

            tableRows.push([
              sIdx + 1,
              s.ruangLingkup,
              displayRisiko,
              displayIzin,
              displayJenisIzin
            ]);
          });
        }

        autoTable(doc, {
          startY: currentY,
          head: [[
            { content: "No", styles: { halign: "center" as const } },
            { content: isEn ? "Business Scope" : "Ruang Lingkup Usaha", styles: { halign: "left" as const } },
            { content: isEn ? "Risk Level" : "Tingkat Risiko", styles: { halign: "center" as const } },
            { content: isEn ? "Permit" : "Izin", styles: { halign: "center" as const } },
            { content: isEn ? "Type of Permit" : "Jenis Izin", styles: { halign: "center" as const } }
          ]],
          body: tableRows,
          theme: "grid",
          headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: "bold", fontSize: 9 },
          styles: { fontSize: 8.5, textColor: [0, 0, 0], valign: "middle", cellPadding: 4, lineColor: [226, 232, 240] },
          columnStyles: {
            0: { cellWidth: 12, halign: "center" },
            1: { cellWidth: 85, halign: "left" },
            2: { cellWidth: 28, halign: "center" },
            3: { cellWidth: 27, halign: "center" },
            4: { cellWidth: "auto", halign: "center" }
          },
          margin: { top: 22, right: 14, bottom: 25, left: 14 },
          willDrawCell: (data) => {
            if (data.section === "body" && data.column.index === 2) {
              const text = data.cell.text[0] || "";
              if (text.includes("Menengah Rendah")) {
                data.cell.styles.textColor = [202, 138, 4]; // Yellow/Amber
              } else if (text.includes("Menengah Tinggi")) {
                data.cell.styles.textColor = [234, 88, 12]; // Orange
              } else if (text.includes("Tinggi")) {
                data.cell.styles.textColor = [220, 38, 38]; // Red
              } else if (text.includes("Rendah")) {
                data.cell.styles.textColor = [22, 163, 74]; // Green
              } else {
                data.cell.styles.textColor = [100, 116, 139];
              }
            }
          }
        });

        // @ts-ignore
        currentY = doc.lastAutoTable.finalY + 7;

        // Add Catatan KBLI if exists
        const mappingNotes = activeSelectedMappings
          .filter((m) => {
            const mKode = m.kbli_2025?.kode || "";
            const mJudul = m.kbli_2025?.judul || "";
            // Handle reverse logic same as in kbli2025List generation
            const kIsTitle = mKode.length > 7 || (mKode && !/^\d+$/.test(mKode));
            const jIsCode = mJudul && /^\d+$/.test(mJudul) && mJudul.length <= 7;
            const finalMKode = kIsTitle && jIsCode ? mJudul : mKode;
            return finalMKode === item.kode;
          })
          .map((m) => m.catatan)
          .filter(Boolean);

        if (mappingNotes.length > 0) {
          const uniqueNotes = Array.from(new Set(mappingNotes));
          uniqueNotes.forEach((note) => {
            if (currentY > pageHeight - 30) {
              doc.addPage();
              addLetterhead(false);
              currentY = 25;
            }
            doc.setFont("helvetica", "bold");
            doc.setFontSize(9);
            doc.setTextColor(50, 50, 50);
            doc.text(isEn ? "Notes / Regulations:" : "Catatan KBLI / Regulasi:", 14, currentY);
            currentY += 5;
            doc.setFont("helvetica", "italic");
            doc.setFontSize(8.5);
            doc.setTextColor(80, 80, 80);
            const splitCatatan = doc.splitTextToSize(String(note), pageWidth - 28);
            doc.text(splitCatatan, 14, currentY);
            currentY += splitCatatan.length * 4 + 10;
          });
        } else {
          currentY += 5;
        }
      });
    }

    // --- HALAMAN KESIMPULAN & REKOMENDASI ---
    doc.addPage();
    addLetterhead(false);
    currentY = 20;

    doc.setFillColor(15, 48, 87);
    doc.rect(14, currentY, pageWidth - 28, 8, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text(
      isEn
        ? "CONCLUSION OF ANALYSIS AND RECOMMENDATIONS"
        : "KESIMPULAN HASIL ANALISIS DAN REKOMENDASI",
      18,
      currentY + 5.5
    );
    currentY += 15;

    // Kesimpulan berbasis data: temuan, daftar kode, profil risiko, dan
    // rekomendasi dihitung dari pemetaan dalam laporan ini.
    const conclusionData = buildMappingConclusion(activeSelectedMappings);
    const conclusionBlocks = getConclusionBlocks(conclusionData, {
      isEn,
      scaleLabel: translateBusinessScale(activeKelompokUsaha, isEn),
    });

    const ensureConclusionSpace = (needed: number) => {
      if (currentY + needed > pageHeight - 25) {
        doc.addPage();
        addLetterhead(false);
        currentY = 20;
      }
    };
    const drawConclusionPara = (
      text: string,
      opts: {
        size?: number;
        color?: [number, number, number];
        align?: "justify" | "left";
        prefix?: string;
      } = {},
    ) => {
      const fontSize = opts.size ?? 8.5;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(fontSize);
      doc.setTextColor(...(opts.color ?? [51, 65, 85]));
      const full = (opts.prefix || "") + text;
      const paraLines = doc.splitTextToSize(full, pageWidth - 28);
      const paragraphHeight = paraLines.length * 4.2;
      ensureConclusionSpace(paragraphHeight + 2);
      doc.text(full, 14, currentY, { align: opts.align ?? "justify", maxWidth: pageWidth - 28 });
      currentY += paragraphHeight + 4;
    };

    conclusionBlocks.forEach((block) => {
      if (block.kind === "subhead") {
        currentY += 3;
        ensureConclusionSpace(10);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.setTextColor(15, 48, 87);
        doc.text(block.text, 14, currentY);
        currentY += 7;
      } else if (block.kind === "para") {
        drawConclusionPara(block.text);
      } else if (block.kind === "bullets") {
        block.items.forEach((item) => drawConclusionPara(item, { align: "left", prefix: "\u2022  " }));
      } else if (block.kind === "numbered") {
        block.items.forEach((item, idx) => drawConclusionPara(item, { align: "left", prefix: `${idx + 1}.  ` }));
      } else if (block.kind === "table") {
        autoTable(doc, {
          startY: currentY,
          head: [block.head],
          body: block.rows,
          styles: { fontSize: 8.5, textColor: [51, 65, 85], cellPadding: 2 },
          headStyles: { fillColor: [15, 48, 87], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" },
          columnStyles: { 0: { halign: "center", cellWidth: 24 } },
          margin: { top: 22, right: 14, bottom: 25, left: 14 },
        });
        // @ts-ignore
        currentY = doc.lastAutoTable.finalY + 4;
        if (block.note) {
          drawConclusionPara(block.note, { size: 8, color: [100, 116, 139], align: "left" });
        }
        currentY += 2;
      }
    });

    addFooter();
    const cleanPT = (activeNamaPT || "PT KAIYE TECHNOLOGY INDONESIA").trim();
    const filename = isEn
      ? `KBLI Migration ${cleanPT}.pdf`
      : `Migrasi KBLI ${cleanPT}.pdf`;
    doc.save(filename);
  };
  return (
    <PageContainer>
      <MobileHeader
        title="Pemetaan KBLI"
        onOpenSidebar={() => {
          if (typeof window !== 'undefined') {
            const btn = document.querySelector('button[aria-label="Toggle sidebar"]') as HTMLButtonElement;
            if (btn) btn.click();
          }
        }}
        onAdd={viewMode === "list" ? () => {
          setNamaPT("");
          setKelompokUsaha("Mikro");
          setSelectedMappings([]);
          setEditingId(null);
          setViewMode("form");
        } : undefined}
        addTooltip="Tambah Pemetaan KBLI"
      />

      {viewMode === "list" ? (
        <div className="space-y-6">
          {/* List Mode Header */}
          <div className="hidden md:block">
            <PageHeader
              icon={<LayoutGrid className="w-5 h-5 text-white" />}
              title="Daftar Pemetaan KBLI 2020 - 2025"
              description="Kelola pemetaan klasifikasi KBLI untuk klien PT secara terstruktur."
              actions={
                <button
                  onClick={() => {
                    setNamaPT("");
                    setKelompokUsaha("Mikro");
                    setSelectedMappings([]);
                    setEditingId(null);
                    setViewMode("form");
                  }}
                  className="px-4 py-2 bg-[#0c2444] hover:bg-[#16365f] text-white text-xs sm:text-[13px] font-bold rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 uppercase tracking-wide shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Pemetaan KBLI
                </button>
              }
            />
          </div>

          {/* Search Table Block */}
          <div className="bg-white border border-slate-200 rounded-sm p-6 shadow-sm space-y-4 animate-in fade-in slide-in-from-top-4 duration-300">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pb-2 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Tabel Data Klien PT</h2>
              
              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  placeholder="Cari nama klien / PT..."
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 border border-slate-250 rounded-md text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 outline-none placeholder:text-slate-400"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div className="w-full bg-white border border-slate-100 rounded-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-[600px] w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-[#fcfcfc] border-b border-slate-200 text-slate-500 text-xs uppercase font-bold">
                      <th className="px-4 py-3 text-center w-12 border-r border-slate-200">No</th>
                      <th className="px-4 py-3 border-r border-slate-200">Nama Klien / PT</th>
                      <th className="px-4 py-3 border-r border-slate-200 w-32">Skala Usaha</th>
                      <th className="px-4 py-3 border-r border-slate-200 text-center w-36">KBLI Terpilih</th>
                      <th className="px-4 py-3 border-r border-slate-200 text-center w-40">Terakhir Diubah</th>
                      <th className="px-4 py-3 text-center w-[200px]">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(() => {
                      const filtered = savedRecords.filter(rec => 
                        !listSearch.trim() || rec.nama?.toLowerCase().includes(listSearch.toLowerCase())
                      );
                      
                      if (filtered.length === 0) {
                        return (
                          <tr>
                            <td colSpan={6} className="text-center py-12 text-slate-400 italic font-medium">
                              {isLoadingRecords
                                ? "Memuat data pemetaan KBLI..."
                                : listSearch.trim() ? "Data klien tidak ditemukan untuk pencarian ini." : "Belum ada data pemetaan KBLI. Silakan klik tombol \"Tambah Pemetaan KBLI\" untuk memulai."}
                            </td>
                          </tr>
                        );
                      }

                      return filtered.map((rec, idx) => {
                        return (
                          <tr key={rec.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="px-4 py-3.5 text-center border-r border-slate-200 text-slate-500 font-bold font-mono text-[12px]">{idx + 1}</td>
                            <td className="px-4 py-3.5 border-r border-slate-200 font-bold text-[#0c2444] uppercase tracking-wide">{rec.nama}</td>
                            <td className="px-4 py-3.5 border-r border-slate-200">
                              <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                                rec.kelompokUsaha === "Mikro" 
                                  ? "bg-sky-50 text-sky-700 border border-sky-105"
                                  : rec.kelompokUsaha === "Kecil"
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-100"
                                    : rec.kelompokUsaha === "Menengah"
                                      ? "bg-amber-50 text-amber-700 border border-amber-100"
                                      : "bg-rose-50 text-rose-700 border border-rose-100"
                              }`}>
                                {rec.kelompokUsaha}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 border-r border-slate-200 text-center text-slate-605 font-bold font-mono">
                              {rec.selectedItems?.length || 0} KBLI
                            </td>
                            <td className="px-4 py-3.5 border-r border-slate-200 text-center text-slate-400 font-mono text-[11px]">
                              {rec.updatedAt ? new Date(rec.updatedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "–"}
                            </td>
                            <td className="px-4 py-3.5 text-center whitespace-nowrap">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => handleLoadRecord(rec)}
                                  className="p-1 px-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-md text-xs font-bold transition-all border border-indigo-100 flex items-center gap-1 cursor-pointer"
                                  title="Edit Pemetaan KBLI"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                  Edit
                                </button>
                                <button
                                  onClick={() => handlePrint("id", rec)}
                                  className="p-1 px-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-md text-xs font-bold transition-all border border-slate-200 flex items-center gap-1 cursor-pointer"
                                  title="Cetak PDF (ID)"
                                >
                                  <FileDown className="w-3.5 h-3.5" />
                                  ID
                                </button>
                                <button
                                  onClick={() => handlePrint("en", rec)}
                                  className="p-1 px-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-md text-xs font-bold transition-all border border-slate-200 flex items-center gap-1 cursor-pointer"
                                  title="Download DOCX (EN)"
                                >
                                  <FileDown className="w-3.5 h-3.5" />
                                  EN
                                </button>
                                <button
                                  onClick={(e) => handleDeleteRecord(rec.id, e)}
                                  className="p-1.5 bg-red-50 hover:bg-red-105 text-red-650 rounded-md transition-all border border-red-100 flex items-center cursor-pointer"
                                  title="Hapus Data"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Back Navigation Bar inside Form Mode */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between bg-white border border-slate-200 rounded-sm p-4 shadow-sm gap-3">
            <button
              onClick={() => setViewMode("list")}
              className="px-4 py-2 bg-slate-105 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-sm border border-slate-200 shadow-sm transition-all flex items-center justify-center gap-1.5 uppercase shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Kembali ke Daftar Klien
            </button>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest bg-slate-50 px-2 py-1 rounded border">Form Mode</span>
              {editingId && (
                <span className="text-[10px] font-bold text-amber-600 uppercase tracking-widest bg-amber-50 px-2 py-1 rounded border border-amber-200">Sedang Mengedit</span>
              )}
            </div>
          </div>

          <div className="bg-white p-6 sm:p-8 rounded-sm shadow-sm border border-slate-200">
        <div className="text-center mb-8">
          <div className="bg-indigo-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
            <BookOpen className="w-8 h-8 text-indigo-600" />
          </div>
          <h1 className="text-2xl font-bold text-slate-800 uppercase tracking-tight mb-2">
            Pemetaan KBLI 2020 - 2025
          </h1>
          <p className="text-slate-500 max-w-md mx-auto">
            Cek perubahan kode dan ruang lingkup KBLI 2020 ke KBLI 2025 serta
            tambahkan ke daftar Anda.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4 text-center mb-8">
          <div className="flex items-center gap-2 bg-white px-4 py-2 border border-slate-200 rounded-lg shadow-sm">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">
              Nama:
            </span>
            <input
              type="text"
              placeholder="MASUKKAN NAMA"
              className="text-sm font-bold text-slate-700 outline-none border-b border-transparent focus:border-indigo-500 uppercase min-w-[200px]"
              value={namaPT}
              onChange={(e) => setNamaPT(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2 bg-white px-4 py-2 border border-slate-200 rounded-lg shadow-sm">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">
              Skala:
            </span>
            <select
              className="text-sm font-bold text-slate-700 outline-none bg-transparent cursor-pointer"
              value={kelompokUsaha}
              onChange={(e) => setKelompokUsaha(e.target.value)}
            >
              <option value="Mikro">Mikro</option>
              <option value="Kecil">Kecil</option>
              <option value="Menengah">Menengah</option>
              <option value="Besar">Besar</option>
            </select>
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleSaveToFirestore}
              disabled={
                isSavingRecord ||
                !namaPT.trim() ||
                selectedMappings.length === 0
              }
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold transition-all border border-emerald-750 shadow-sm uppercase shrink-0"
            >
              {isSavingRecord ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              Simpan
            </button>
            <button
              onClick={() => setShowHistoryModal(true)}
              className="flex items-center gap-1.5 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-all border border-slate-200 shadow-sm uppercase shrink-0"
            >
              <History className="w-3.5 h-3.5" />
              Riwayat ({savedRecords.length})
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSearch}
          className="max-w-2xl mx-auto relative group mb-4"
        >
          <div className="relative flex items-center">
            <div className="absolute left-5 text-slate-400 group-focus-within:text-indigo-500 transition-colors">
              <Search className="w-5 h-5" />
            </div>
            <input
              type="text"
              placeholder="Masukkan kode KBLI 2020 atau 2025..."
              className="w-full pl-14 pr-32 py-4 shadow-xl shadow-slate-200/50 border border-slate-200 rounded-full text-lg focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 outline-none transition-all font-medium"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <button
              type="submit"
              className="absolute right-2 px-6 py-2.5 bg-indigo-600 text-white font-bold text-sm rounded-full hover:bg-indigo-700 hover:shadow-lg hover:-translate-y-0.5 transition-all outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 uppercase tracking-wide"
            >
              Cari KBLI
            </button>
          </div>
        </form>

        {hasSearched && (
          <div className="max-w-2xl mx-auto mt-4 space-y-4">
            <h3 className="text-[13px] font-bold text-slate-600 uppercase tracking-wider">
              {results.length > 0
                ? `Ditemukan ${results.length} hasil Pemetaan`
                : "Hasil Pencarian"}
            </h3>

            {results.length > 0 ? (
              <div className="grid gap-4 max-h-96 overflow-y-auto p-1">
                {(
                  Object.values(
                    results.reduce(
                      (acc, curr) => {
                        const key = curr.kbli_2020.kode;
                        if (!acc[key]) acc[key] = [];
                        acc[key].push(curr);
                        return acc;
                      },
                      {} as Record<string, KBLIMappingItem[]>,
                    ),
                  ) as KBLIMappingItem[][]
                ).map((items, idx) => (
                  <div
                    key={idx}
                    className="bg-white border border-slate-200 rounded-sm overflow-hidden shadow-sm hover:border-indigo-200 transition-all flex items-center justify-between p-4 group"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <span className={`text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded border flex items-center gap-1.5 ${
                          items[0].jenis_perubahan === "KBLI tidak berubah"
                            ? "text-emerald-600 bg-emerald-50 border-emerald-100"
                            : "text-blue-600 bg-blue-50 border-blue-100"
                        }`}>
                          <Info className="w-3 h-3" />{" "}
                          {items[0].jenis_perubahan}
                        </span>
                      </div>
                      <div className="flex flex-col md:flex-row items-start md:items-center gap-2 md:gap-4">
                        <div className="flex-1 border-l-2 border-slate-200 pl-2">
                          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter">
                            KBLI 2020
                          </div>
                          <div className="font-bold text-[14px] text-slate-800">
                            {items[0].kbli_2020.kode}
                          </div>
                          <div className="text-[12px] text-slate-600 leading-tight">
                            {items[0].kbli_2020.judul}
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-slate-300 hidden md:block shrink-0" />
                        <div className="flex-1 border-l-2 border-emerald-200 pl-2 space-y-2">
                          <div className="text-[10px] font-bold text-emerald-500 uppercase tracking-tighter">
                            KBLI 2025
                          </div>
                          {items.map((sub, i) => (
                            <div
                              key={i}
                              className="bg-emerald-50/50 p-2 rounded border border-emerald-100/50"
                            >
                              <div className="font-bold text-[14px] text-emerald-800">
                                {sub.kbli_2025?.kode || "-"}
                              </div>
                              <div className="text-[12px] text-emerald-700 leading-tight">
                                {sub.kbli_2025?.judul || "Dihapus/Dialihkan"}
                              </div>
                              {sub.kbli_2025?.uraian && (
                                <div className="text-[11px] text-slate-500 line-clamp-2 hover:line-clamp-none cursor-pointer leading-snug border-t border-emerald-100/30 pt-1 mt-1 font-normal italic">
                                  {sub.kbli_2025.uraian}
                                </div>
                              )}
                              {sub.kbli_2025?.kode && blegalByCode?.has(sub.kbli_2025.kode) && (
                                <div className="text-[11px] text-slate-500 leading-snug border-t border-emerald-100/30 pt-1 mt-1">
                                  Risiko ({kelompokUsaha}): {getBlegalRisiko(sub.kbli_2025.kode)} • Izin: {getBlegalPerizinan(sub.kbli_2025.kode)}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => addMappingGroup(items[0].kbli_2020.kode)}
                      disabled={isLoadingDetails !== null}
                      className="ml-4 p-3 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white disabled:bg-slate-100 disabled:text-slate-400 rounded-full transition-all shrink-0 self-start mt-2 border border-transparent flex items-center justify-center"
                      title="Tambah ke Daftar"
                    >
                      {isLoadingDetails === items[0].kbli_2020.kode ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <Plus className="w-5 h-5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="bg-orange-50 border border-orange-200 p-8 rounded-sm text-center">
                <AlertTriangle className="w-6 h-6 text-orange-400 mx-auto mb-2" />
                <h4 className="text-[14px] font-bold text-orange-800">
                  KBLI tidak berubah
                </h4>
                <p className="text-[12px] text-orange-700">
                  Kode KBLI yang Anda cari tidak ditemukan dalam daftar
                  perubahan (kemungkinan tetap sama).
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {selectedMappings.length > 0 && (
        <div className="space-y-6">
          {/* Ringkasan Pemetaan KBLI Summary Cards */}
          {(() => {
            const counts = computeKbliCategoryCounts(selectedMappings);
            return (
              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
                  <h3 className="text-xs font-bold text-slate-700 tracking-wider uppercase flex items-center gap-2">
                    <BarChart2 className="w-4 h-4 text-indigo-600" />
                    Ringkasan Pemetaan KBLI
                  </h3>
                  <span className="text-xs font-semibold text-slate-500">
                    Total: <strong className="text-slate-800 font-bold">{counts.totalKbli}</strong> KBLI
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                  {/* 1. KBLI Tidak Berubah */}
                  <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-lg p-3 flex flex-col justify-between shadow-2xs">
                    <div className="flex items-center justify-between text-emerald-700 mb-1">
                      <span className="text-[11px] font-bold">Tidak Berubah</span>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    </div>
                    <div className="text-xl font-black text-emerald-900">{counts.countTidakBerubah}</div>
                  </div>

                  {/* 2. Recoding / Pindah Kode */}
                  <div className="bg-sky-50/80 border border-sky-200/80 rounded-lg p-3 flex flex-col justify-between shadow-2xs">
                    <div className="flex items-center justify-between text-sky-700 mb-1">
                      <span className="text-[11px] font-bold">Recoding / Pindah</span>
                      <RefreshCw className="w-4 h-4 text-sky-600" />
                    </div>
                    <div className="text-xl font-black text-sky-900">{counts.countRecoding}</div>
                  </div>

                  {/* 3. Gabung Kode */}
                  <div className="bg-green-50/80 border border-green-200/80 rounded-lg p-3 flex flex-col justify-between shadow-2xs">
                    <div className="flex items-center justify-between text-green-700 mb-1">
                      <span className="text-[11px] font-bold">Gabung Kode</span>
                      <GitMerge className="w-4 h-4 text-green-600" />
                    </div>
                    <div className="text-xl font-black text-green-900">{counts.countGabung}</div>
                  </div>

                  {/* 4. Lebur Cakupan */}
                  <div className="bg-amber-50/80 border border-amber-200/80 rounded-lg p-3 flex flex-col justify-between shadow-2xs">
                    <div className="flex items-center justify-between text-amber-700 mb-1">
                      <span className="text-[11px] font-bold">Lebur Cakupan</span>
                      <Layers className="w-4 h-4 text-amber-600" />
                    </div>
                    <div className="text-xl font-black text-amber-900">{counts.countLebur}</div>
                  </div>

                  {/* 5. Pecah Kode */}
                  <div className="bg-rose-50/80 border border-rose-200/80 rounded-lg p-3 flex flex-col justify-between shadow-2xs">
                    <div className="flex items-center justify-between text-rose-700 mb-1">
                      <span className="text-[11px] font-bold">Pecah Kode</span>
                      <GitFork className="w-4 h-4 text-rose-600" />
                    </div>
                    <div className="text-xl font-black text-rose-900">{counts.countPecah}</div>
                  </div>

                  {/* 6. Total KBLI Aktif */}
                  <div className="bg-slate-100 border border-slate-300/80 rounded-lg p-3 flex flex-col justify-between shadow-2xs">
                    <div className="flex items-center justify-between text-slate-700 mb-1">
                      <span className="text-[11px] font-bold">Total KBLI</span>
                      <ClipboardList className="w-4 h-4 text-slate-600" />
                    </div>
                    <div className="text-xl font-black text-slate-900">{counts.totalKbli}</div>
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="flex items-center justify-between py-2 border-b border-slate-100">
            <h2 className="text-lg font-bold text-slate-800">
              Daftar Pemetaan Terpilih
            </h2>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <select
                  value={pdfLang}
                  onChange={(e) => setPdfLang(e.target.value as "id" | "en")}
                  className="px-2 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-600 focus:outline-none cursor-pointer hover:border-slate-300 transition-colors shadow-sm"
                >
                  <option value="id">Bahasa Indonesia (PDF)</option>
                  <option value="en">English (DOCX)</option>
                </select>
                <button
                  onClick={() => handlePrint(pdfLang)}
                  className="flex items-center gap-2 px-4 py-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-sm font-bold transition-all border border-indigo-100 shadow-sm"
                >
                  <FileDown className="w-4 h-4" />
                  {pdfLang === "id" ? "Cetak PDF" : "Download DOCX"}
                </button>
              </div>
              <span className="bg-slate-100 px-2 py-1 rounded text-xs font-bold text-slate-500">
                {selectedMappings.length} KBLI
              </span>
            </div>
          </div>

          <div className="grid gap-4">
            {(
              Object.values(
                selectedMappings.reduce(
                  (acc, curr) => {
                    const key = curr.kbli_2020.kode;
                    if (!acc[key]) acc[key] = [];
                    acc[key].push(curr);
                    return acc;
                  },
                  {} as Record<string, SelectedMappingItem[]>,
                ),
              ) as SelectedMappingItem[][]
            ).map((items, idx) => (
              <div
                key={idx}
                className="bg-white border border-slate-200 rounded-sm shadow-sm overflow-hidden animate-in slide-in-from-top-2 duration-300"
              >
                {/* Header: KBLI 2020 */}
                <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter">
                      KBLI 2020
                    </span>
                    <span className="text-[15px] font-bold text-slate-800">
                      {items[0].kbli_2020.kode}{" "}
                      <span className="font-normal text-slate-600 ml-1">
                        {items[0].kbli_2020.judul}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className={`px-3 py-1 rounded text-[11px] font-bold text-center whitespace-nowrap hidden md:block border shadow-sm ${
                      items[0].jenis_perubahan === "KBLI tidak berubah"
                        ? "text-emerald-600 bg-emerald-50 border-emerald-100"
                        : "text-indigo-600 bg-indigo-50 border-indigo-100"
                    }`}>
                      {items[0].jenis_perubahan}
                    </div>
                    <button
                      onClick={() =>
                        removeMappingGroup(items[0].kbli_2020.kode)
                      }
                      className="p-2 hover:bg-red-50 text-slate-400 hover:text-red-500 rounded transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Body: list of KBLI 2025 */}
                <div className="p-4 space-y-4">
                  <div className="text-[11px] font-bold text-emerald-500 uppercase tracking-tighter ml-1">
                    Pemetaan KBLI 2025:
                  </div>
                  {items.map((sub, i) => (
                    <div
                      key={i}
                      className="border border-emerald-100 rounded-sm overflow-hidden shadow-sm"
                    >
                      <div className="px-4 py-3 bg-emerald-50/50 flex flex-col md:flex-row items-start md:items-center justify-between border-b border-emerald-100 gap-3">
                        <div className="font-bold text-[14px] text-emerald-800">
                          {sub.kbli_2025?.kode || "-"}{" "}
                          <span className="font-normal text-emerald-600 ml-1 text-[13px]">
                            {sub.kbli_2025?.judul || "Dihapus/Dialihkan"}
                          </span>
                        </div>
                        {sub.kbli_2025?.kode && (
                          <div className="flex items-center gap-2 bg-white px-3 py-1.5 border border-emerald-200 rounded-sm shrink-0 shadow-sm">
                            <span className="text-[11px] font-bold text-emerald-600 uppercase">
                              Jumlah Ruang Lingkup
                            </span>
                            <div className="w-8 text-center text-[13px] font-bold text-emerald-800">
                              {sub.scopes?.length || 0}
                            </div>
                          </div>
                        )}
                      </div>

                      {sub.kbli_2025?.kode && blegalByCode?.has(sub.kbli_2025.kode) && (
                        <div className="px-4 py-2.5 bg-white border-b border-emerald-100 flex flex-wrap gap-x-6 gap-y-1 text-[12px]">
                          <span className="text-slate-600">
                            <span className="font-bold text-slate-700">Tingkat Risiko ({kelompokUsaha}): </span>
                            {getBlegalRisiko(sub.kbli_2025.kode)}
                          </span>
                          <span className="text-slate-600">
                            <span className="font-bold text-slate-700">Perizinan Berusaha: </span>
                            {getBlegalPerizinan(sub.kbli_2025.kode)}
                          </span>
                        </div>
                      )}

                      {sub.kbli_2025?.uraian && (
                        <div className="px-4 py-3 bg-slate-50 border-b border-emerald-100/30 text-[12px] text-slate-600 leading-relaxed border-t border-slate-100">
                          <span className="font-bold text-slate-700 block mb-0.5 tracking-tight text-[11px] uppercase">
                            Uraian KBLI 2025:
                          </span>
                          <p className="font-normal text-slate-500">
                            {sub.kbli_2025.uraian}
                          </p>
                        </div>
                      )}

                      {/* Scopes Table for this KBLI 2025 */}
                      {sub.kbli_2025?.kode && (
                        <div className="overflow-x-auto bg-white">
                          <div className="flex justify-end p-2 border-b border-slate-100 bg-slate-50/50">
                            <button
                              onClick={() => addMappingScope(sub.id)}
                              className="px-3 py-1.5 bg-[#0c2444] text-white hover:bg-[#16365f] rounded-sm text-[11px] font-bold tracking-wider flex items-center gap-1.5 transition-colors uppercase"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Tambah Ruang Lingkup
                            </button>
                          </div>
                          <table className="w-full text-left border-collapse min-w-[700px]">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-100">
                                <th className="px-4 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-12 text-center border-r border-slate-100">
                                  No
                                </th>
                                <th className="px-4 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-r border-slate-100">
                                  Ruang Lingkup Usaha
                                </th>
                                <th className="px-4 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-40 border-r border-slate-100">
                                  Tingkat Risiko
                                </th>
                                <th className="px-4 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-56 text-center border-r border-slate-100">
                                  Izin / Perizinan Berusaha
                                </th>
                                <th className="px-3 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-16 text-center">
                                  Hapus
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                              {sub.scopes?.map((scope, index) => {
                                const isFailedScope =
                                  !scope?.ruangLingkup ||
                                  scope.ruangLingkup.includes("Gagal membaca") ||
                                  scope.ruangLingkup.includes("Belum tersedia") ||
                                  scope.ruangLingkup === "-";
                                return (
                                  <tr
                                    key={scope.id}
                                    className="group hover:bg-slate-50/50 transition-colors"
                                  >
                                    <td className="px-4 py-3 align-top text-center border-r border-slate-100">
                                      <span className="text-[13px] font-medium text-slate-400">
                                        {index + 1}
                                      </span>
                                    </td>
                                    <td className="px-4 py-3 align-top border-r border-slate-100">
                                      <textarea
                                        placeholder="Input manual ruang lingkup..."
                                        className="w-full px-3 py-2 border border-slate-200/50 rounded-sm text-[13px] focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all resize-none h-14 group-hover:border-slate-300/50 shadow-sm"
                                        value={scope.ruangLingkup}
                                        onChange={(e) =>
                                          updateScope(
                                            sub.id,
                                            scope.id,
                                            "ruangLingkup",
                                            e.target.value,
                                          )
                                        }
                                      />
                                    </td>
                                    <td className="px-4 py-3 align-top border-r border-slate-100">
                                      {isFailedScope ? (
                                        <div className="px-3 py-2 bg-slate-50 border border-slate-200/50 rounded-sm text-[13px] text-slate-400 min-h-[36px] flex items-center leading-relaxed font-medium">
                                          N/A
                                        </div>
                                      ) : (
                                        <select
                                          className="w-full px-2 py-2 border border-slate-200/50 rounded-sm text-[13px] focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all bg-white group-hover:border-slate-300/50 shadow-sm"
                                          value={scope.tingkatResiko}
                                          onChange={(e) =>
                                            updateScope(
                                              sub.id,
                                              scope.id,
                                              "tingkatResiko",
                                              e.target.value,
                                            )
                                          }
                                        >
                                          {RISK_LEVELS.map((level) => (
                                            <option
                                              key={level.value}
                                              value={level.value}
                                            >
                                              {level.label}
                                            </option>
                                          ))}
                                        </select>
                                      )}
                                    </td>
                                    <td className="px-4 py-3 align-top border-r border-slate-100">
                                      {isFailedScope ? (
                                        <div className="px-3 py-2 bg-slate-50 border border-slate-100 rounded-sm text-[12px] text-slate-600 min-h-[36px] flex items-center leading-relaxed">
                                          N/A
                                        </div>
                                      ) : (
                                        <input
                                          type="text"
                                          className="w-full px-3 py-2 border border-slate-200/50 rounded-sm text-[13px] focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all bg-white group-hover:border-slate-300/50 shadow-sm"
                                          value={scope.izin}
                                          onChange={(e) =>
                                            updateScope(
                                              sub.id,
                                              scope.id,
                                              "izin",
                                              e.target.value,
                                            )
                                          }
                                        />
                                      )}
                                    </td>
                                    <td className="px-3 py-3 align-top text-center">
                                      <button
                                        onClick={() => removeMappingScope(sub.id, scope.id)}
                                        className="p-1.5 hover:bg-red-50 text-slate-400 hover:text-red-500 rounded transition-all cursor-pointer"
                                        title="Hapus"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          {/* Notes Section for each KBLI 2025 */}
                          <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 flex flex-col gap-2">
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                              Catatan Tambahan untuk KBLI 2025 Ini
                            </label>
                            <textarea
                              placeholder="Tambahkan catatan khusus..."
                              className="w-full px-3 py-2 border border-slate-200 rounded-sm text-[13px] focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all resize-none min-h-[44px] shadow-sm bg-white"
                              value={sub.catatan || ""}
                              onChange={(e) =>
                                updateMappingCatatan(sub.id, e.target.value)
                              }
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
        </>
      )}

      <div className="bg-blue-50/50 border border-blue-100 p-4 rounded-sm flex gap-3 items-start max-w-5xl mx-auto">
        <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
        <div className="text-[12px] text-blue-800 leading-relaxed">
          <p className="font-bold mb-1 uppercase tracking-tight">
            Catatan Penting:
          </p>
          Layanan ini membantu Anda mengidentifikasi perubahan struktur kode
          pada transisi KBLI 2020 ke KBLI 2025. Pastikan selalu melakukan
          verifikasi ulang pada sistem OSS RBA saat penginputan data.
        </div>
      </div>

      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-lg rounded-xl shadow-xl overflow-hidden animate-in zoom-in-95 duration-200 border border-slate-200">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <History className="w-4 h-4 text-indigo-600" />
                Riwayat Pemetaan Tersimpan
              </h3>
              <button
                onClick={() => setShowHistoryModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-lg"
              >
                &times;
              </button>
            </div>
            <div className="p-6 max-h-96 overflow-y-auto space-y-3">
              {savedRecords.length === 0 ? (
                <div className="text-center py-8 text-slate-400 italic text-sm">
                  Belum ada riwayat pemetaan yang disimpan.
                </div>
              ) : (
                savedRecords.map((rec) => (
                  <div
                    key={rec.id}
                    onClick={() => handleLoadRecord(rec)}
                    className="p-4 bg-slate-50/50 hover:bg-indigo-50/40 border border-slate-100 hover:border-indigo-200 rounded-lg cursor-pointer transition-all flex items-center justify-between group"
                  >
                    <div>
                      <div className="font-bold text-sm text-slate-800 uppercase mb-0.5">
                        {rec.nama}
                      </div>
                      <div className="flex gap-3 text-xs text-slate-500">
                        <span>
                          Skala:{" "}
                          <strong className="text-slate-700">
                            {rec.kelompokUsaha}
                          </strong>
                        </span>
                        <span>•</span>
                        <span>{rec.selectedItems?.length || 0} KBLI</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1 font-mono">
                        Disimpan:{" "}
                        {new Date(rec.updatedAt).toLocaleString("id-ID")}
                      </div>
                    </div>
                    <button
                      onClick={(e) => handleDeleteRecord(rec.id, e)}
                      className="p-2 text-slate-350 hover:text-red-500 hover:bg-red-50 rounded-full transition-all opacity-0 group-hover:opacity-100"
                      title="Hapus Riwayat"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setShowHistoryModal(false)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-lg uppercase tracking-wide transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  );
};

export default KBLIMapping;
