// Generator Surat Pernyataan Persetujuan sebagai Pemilik Manfaat (Pendirian PT)
// — dibangun dari kode dengan pustaka `docx`, mengikuti format surat
// pernyataan PT yang sudah ada (Arial 11pt) + kriteria dasar Perpres 13/2018
// (teks dasar diambil dari modul Surat BO yang sudah ada).
// Satu surat per pemilik manfaat; pemilik manfaat ditentukan otomatis dari
// data form: pemegang saham dengan saham lebih dari 25% dari total saham
// yang telah ditempatkan. Isi diambil dari data form Pendirian PT.
import { Document, Packer, Paragraph, TextRun, AlignmentType } from "docx";
import { saveAs } from "file-saver";
import { DASAR_BO_OPTIONS } from "../components/surat-bo/constants";
import {
  PendirianPtSuratData,
  SURAT_FONT,
  SURAT_FONT_SIZE,
  SURAT_LINE,
  SURAT_MARGIN,
  totalShares,
  sharePercent,
  formatBirthPlaceDate,
  formatShareholderAddress,
  ptDisplayName,
  cleanPtName,
  titlePara,
  bodyPara,
  bodyRunsPara,
  identityRow,
  materaiPara,
  formatNumber,
  terbilang,
  formatDateRupst,
} from "./pernyataanPtHelpers";
import type { Shareholder } from "../../types";

function formatPercent(pct: number): string {
  const rounded = Math.round(pct * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "");
}

/** Nama pemegang saham untuk nama file: huruf besar, spasi (tanpa underscore). */
function personDisplay(name: string): string {
  return (name || "PEMEGANG SAHAM")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim() || "PEMEGANG SAHAM";
}

/** "Kota Bandung" -> "Bandung", "Kabupaten Bandung Barat" -> "Bandung Barat". */
function signingPlace(kotaKedudukan?: string): string {
  const kota = (kotaKedudukan || "").trim();
  const stripped = kota.replace(/^(kota|kabupaten)\s+/i, "").trim();
  return stripped || "................";
}

/** Kriteria bernomor "1.  ..." dengan hanging indent — baris lanjutan sejajar
 *  dengan teks, seperti contoh surat user. */
function numberedDasarPara(num: number, text: string): Paragraph {
  return new Paragraph({
    children: [
      new TextRun({ text: `${num}.  `, font: SURAT_FONT, size: SURAT_FONT_SIZE }),
      new TextRun({ text, font: SURAT_FONT, size: SURAT_FONT_SIZE }),
    ],
    alignment: AlignmentType.JUSTIFIED,
    indent: { left: 360, hanging: 360 },
    spacing: { before: 0, after: 120, line: SURAT_LINE },
  });
}

export async function generatePernyataanPemilikManfaatDocx(
  data: PendirianPtSuratData,
  shareholder: Shareholder,
  returnBlob?: boolean
): Promise<{ filename: string; blob: Blob } | void> {
  if (!data) {
    throw new Error("Data pendirian PT tidak boleh kosong");
  }
  if (!shareholder) {
    throw new Error("Pemilik manfaat belum dipilih — surat pernyataan pemilik manfaat tidak bisa dibuat.");
  }
  const total = totalShares(data);
  const pct = sharePercent(shareholder, total);
  if (pct <= 25) {
    throw new Error(
      `${shareholder.name || "Pemegang saham"} hanya memiliki ${formatPercent(pct)}% saham, bukan pemilik manfaat (harus lebih dari 25%).`
    );
  }

  const pctText = formatPercent(pct);
  const pctWords = Number.isInteger(pct) ? terbilang(pct) : "";
  const dasar123 = DASAR_BO_OPTIONS.filter((o) => ["dasar_1", "dasar_2", "dasar_3"].includes(o.id));

  const children: Paragraph[] = [];
  children.push(titlePara("SURAT PERNYATAAN PERSETUJUAN SEBAGAI PEMILIK MANFAAT"));
  children.push(bodyPara("Saya yang bertanda tangan di bawah ini :"));

  children.push(identityRow("Nama", shareholder.name || "................"));
  children.push(identityRow("Tempat/Tgl Lahir", formatBirthPlaceDate(shareholder)));
  children.push(identityRow("Alamat", formatShareholderAddress(shareholder)));
  children.push(identityRow("NIK", shareholder.nik || "................"));
  // NPWP disamakan dengan NIK (NIK berlaku sebagai NPWP orang pribadi).
  children.push(identityRow("NPWP", shareholder.nik || shareholder.npwp || "................"));

  children.push(
    bodyRunsPara(
      [
        { text: "Dengan ini menyatakan bahwa saya adalah Pemilik Manfaat dari " },
        { text: ptDisplayName(data.namaPt), bold: true },
        { text: ", dengan rincian kepemilikan saham sebagai berikut:" },
      ],
      { justified: true }
    )
  );

  children.push(
    identityRow("Jumlah Saham", `${formatNumber(shareholder.sharesOwned || 0)} Lembar Saham`)
  );
  children.push(
    identityRow(
      "Persentase Saham",
      `${pctText}%${pctWords ? ` (${pctWords} persen)` : ""} dari seluruh saham yang telah ditempatkan dalam Perseroan`
    )
  );

  children.push(
    bodyRunsPara(
      [{ text: "Sebagai Pemilik Manfaat, saya memenuhi kriteria sebagai berikut:" }],
      { justified: true }
    )
  );
  for (let i = 0; i < dasar123.length; i++) {
    children.push(numberedDasarPara(i + 1, dasar123[i].text));
  }

  children.push(
    bodyRunsPara(
      [
        {
          text: "Sehubungan dengan hal tersebut, saya menyatakan persetujuan saya untuk ditetapkan sebagai Pemilik Manfaat ",
        },
        { text: ptDisplayName(data.namaPt), bold: true },
        {
          text: " dan dilaporkan sebagai Pemilik Manfaat pada Kementerian Hukum melalui sistem Administrasi Hukum Umum (bo.ahu.go.id), serta bersedia memberikan data dan informasi yang diperlukan sehubungan dengan penetapan tersebut.",
        },
      ],
      { justified: true }
    )
  );

  children.push(
    bodyRunsPara(
      [
        {
          text: "Surat pernyataan ini saya buat dalam keadaan sadar dan sehat, tanpa adanya tekanan maupun paksaan dari pihak manapun, untuk dipergunakan sebagaimana mestinya.",
        },
      ],
      { justified: true }
    )
  );

  // Titimangsa seperti contoh: "Bandung, 09 Desember 2026" (tanpa awalan
  // "Ditandatangani di ... , pada tanggal ...").
  children.push(
    bodyPara(
      `${signingPlace(data.kotaKedudukan)}, ${data.tanggal ? formatDateRupst(data.tanggal) : "................"}`
    )
  );
  children.push(materaiPara("Materai 10.000"));
  // Ruang tanda tangan di atas nama (seperti contoh).
  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: `(${(shareholder.name || "................").toUpperCase()})`,
          font: SURAT_FONT,
          size: SURAT_FONT_SIZE,
          bold: true,
        }),
      ],
      spacing: { before: 1440, after: 120, line: SURAT_LINE },
    })
  );

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: SURAT_MARGIN,
              right: SURAT_MARGIN,
              bottom: SURAT_MARGIN,
              left: SURAT_MARGIN,
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const filename = `SURAT PERNYATAAN PEMILIK MANFAAT ${personDisplay(shareholder.name || "")} PT ${cleanPtName(data.namaPt)}.docx`;

  if (returnBlob) {
    return { filename, blob };
  }
  saveAs(blob, filename);
}
