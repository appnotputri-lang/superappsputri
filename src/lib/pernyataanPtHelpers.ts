// Pembantu bersama untuk Surat Pernyataan Pendirian PT (Setor Saham & Alamat).
// Format mengikuti contoh surat yang dipakai user (Arial 12pt, spasi 1,5,
// judul tebal rata tengah, baris identitas "Label : Nilai" dengan tab, isi
// rata kiri-kanan, "Materai 10.000", tanda tangan "(NAMA)").
import { Paragraph, TextRun, AlignmentType, TabStopType } from "docx";
import {
  formatNumber,
  formatMoney,
  terbilang,
  terbilangRupiah,
  formatDateRupst,
  formatFullAddressData,
  cleanCompanyName,
} from "./formatter";
import type { Shareholder } from "../../types";

export const SURAT_FONT = "Arial";
export const SURAT_FONT_SIZE = 24; // 12pt
export const SURAT_LINE = 360; // spasi 1,5 (360/240)
export const SURAT_MARGIN = 1440; // 1 inci
export const IDENTITY_TAB = 2600;

export interface PendirianPtSuratData {
  namaPt?: string;
  kotaKedudukan?: string;
  alamatLengkapPT?: string;
  modalDasar?: number;
  nilaiPerLembar?: number;
  modalDisetorPersen?: number;
  shareholders?: Shareholder[];
  tanggal?: string;
}

export function cleanPtName(namaPt?: string): string {
  const cleaned = cleanCompanyName(namaPt || "");
  return (cleaned || "PT BARU").toUpperCase();
}

export function ptDisplayName(namaPt?: string): string {
  return `PT. ${cleanPtName(namaPt)}`;
}

export function ptFilenameSlug(namaPt?: string): string {
  return cleanPtName(namaPt)
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "PT_BARU";
}

export function getShareholders(data: PendirianPtSuratData): Shareholder[] {
  return Array.isArray(data?.shareholders) ? data.shareholders : [];
}

export function shareholderShareValue(p: Shareholder, nilaiPerLembar: number): number {
  return (p.sharesOwned || 0) * (nilaiPerLembar || 0);
}

/** Total modal disetor = jumlah nilai saham seluruh pemegang saham. */
export function modalDisetorTotal(data: PendirianPtSuratData): number {
  const nominal = data?.nilaiPerLembar || 0;
  return getShareholders(data).reduce((s, p) => s + shareholderShareValue(p, nominal), 0);
}

/** Direktur pertama (isManagement + jabatan mengandung "Direktur"); fallback: pemegang saham pertama yang punya jabatan, lalu pemegang saham pertama. */
export function getDirektur(data: PendirianPtSuratData): Shareholder | null {
  const list = getShareholders(data);
  if (list.length === 0) return null;
  const dir = list.find(
    (p) => p.isManagement && String(p.managementPosition || "").toLowerCase().includes("direktur")
  );
  if (dir) return dir;
  return list.find((p) => !!p.managementPosition) || list[0];
}

/** Total seluruh saham yang telah ditempatkan. */
export function totalShares(data: PendirianPtSuratData): number {
  return getShareholders(data).reduce((s, p) => s + (p.sharesOwned || 0), 0);
}

export function sharePercent(p: Shareholder, total: number): number {
  if (!total || total <= 0) return 0;
  return ((p.sharesOwned || 0) / total) * 100;
}

/** Pemilik manfaat otomatis (Perpres 13/2018): pemegang saham dengan saham
 *  lebih dari 25% dari total saham yang telah ditempatkan. */
export function getBeneficialOwners(data: PendirianPtSuratData): Shareholder[] {
  const total = totalShares(data);
  return getShareholders(data).filter((p) => sharePercent(p, total) > 25);
}

export function formatBirthPlaceDate(p: Shareholder): string {
  const tempat = (p.birthCity || "").trim();
  const tgl = p.birthDate ? formatDateRupst(p.birthDate) : "";
  if (tempat && tgl) return `${tempat}, ${tgl}`;
  return tempat || tgl || "................";
}

export function formatShareholderAddress(p: Shareholder): string {
  return formatFullAddressData(p.address);
}

export function titlePara(text: string, opts?: { underline?: boolean }): Paragraph {
  return new Paragraph({
    children: [
      new TextRun({
        text,
        font: SURAT_FONT,
        size: SURAT_FONT_SIZE,
        bold: true,
        underline: opts?.underline ? {} : undefined,
      }),
    ],
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 240, line: SURAT_LINE },
  });
}

export function bodyPara(
  text: string,
  opts?: { bold?: boolean; justified?: boolean; centered?: boolean }
): Paragraph {
  return new Paragraph({
    children: [
      new TextRun({ text, font: SURAT_FONT, size: SURAT_FONT_SIZE, bold: !!opts?.bold }),
    ],
    alignment: opts?.centered
      ? AlignmentType.CENTER
      : opts?.justified
        ? AlignmentType.JUSTIFIED
        : AlignmentType.LEFT,
    spacing: { before: 0, after: 120, line: SURAT_LINE },
  });
}

export function bodyRunsPara(
  runs: { text: string; bold?: boolean }[],
  opts?: { justified?: boolean }
): Paragraph {
  return new Paragraph({
    children: runs.map(
      (r) => new TextRun({ text: r.text, font: SURAT_FONT, size: SURAT_FONT_SIZE, bold: !!r.bold })
    ),
    alignment: opts?.justified ? AlignmentType.JUSTIFIED : AlignmentType.LEFT,
    spacing: { before: 0, after: 120, line: SURAT_LINE },
  });
}

/** Baris identitas "Label : Nilai" — label dijajarkan dengan tab, baris lanjutan sejajar kolom nilai. */
export function identityRow(label: string, value: string): Paragraph {
  return new Paragraph({
    children: [
      new TextRun({ text: label, font: SURAT_FONT, size: SURAT_FONT_SIZE }),
      new TextRun({ text: "\t", font: SURAT_FONT, size: SURAT_FONT_SIZE }),
      new TextRun({ text: ": ", font: SURAT_FONT, size: SURAT_FONT_SIZE }),
      new TextRun({
        text: value || "................",
        font: SURAT_FONT,
        size: SURAT_FONT_SIZE,
      }),
    ],
    tabStops: [{ type: TabStopType.LEFT, position: IDENTITY_TAB }],
    indent: { left: IDENTITY_TAB, hanging: IDENTITY_TAB },
    spacing: { before: 0, after: 0, line: SURAT_LINE },
  });
}

export function materaiPara(text: string): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text, font: SURAT_FONT, size: 16 })], // 8pt
    spacing: { before: 0, after: 120, line: SURAT_LINE },
  });
}

export function signaturePara(names: string[]): Paragraph {
  const runs: { text: string; bold: boolean }[] = [];
  names.forEach((n, i) => {
    if (i > 0) runs.push({ text: "    ", bold: false });
    runs.push({ text: `(${n.toUpperCase()})`, bold: true });
  });
  return bodyRunsPara(runs);
}

export function signingLine(kotaKedudukan?: string, tanggal?: string): string {
  const kota = (kotaKedudukan || "").trim() || "................";
  const tgl = tanggal ? formatDateRupst(tanggal) : "................";
  return `Ditandatangani di ${kota}, pada tanggal ${tgl}`;
}

export { formatNumber, formatMoney, terbilang, terbilangRupiah, formatDateRupst };
