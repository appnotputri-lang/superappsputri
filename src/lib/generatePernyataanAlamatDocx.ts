// Generator Surat Pernyataan Alamat Perseroan (Pendirian PT) — dibangun dari
// kode dengan pustaka `docx`, mengikuti contoh surat yang dipakai user
// (screenshot contoh 2026-12-10 malam).
// Ditandatangani Direktur Utama; isi diambil dari data form Pendirian PT:
// direktur, alamat kantor, nama PT, kota kedudukan, tanggal akta.
// "Luas Tempat Usaha" tidak ada sumber datanya di form Pendirian, jadi
// dibiarkan berupa titik-titik untuk diisi tangan.
import { Document, Packer, Paragraph, TextRun } from "docx";
import { saveAs } from "file-saver";
import {
  PendirianPtSuratData,
  SURAT_FONT,
  SURAT_FONT_SIZE,
  SURAT_MARGIN,
  getShareholders,
  getDirektur,
  formatShareholderAddress,
  ptDisplayName,
  cleanPtName,
  titlePara,
  bodyPara,
  bodyRunsPara,
  identityRow,
  formatDateRupst,
} from "./pernyataanPtHelpers";

/** Tempat titimangsa: buang awalan "Kota "/"Kabupaten " seperti surat BO. */
function signingPlace(kotaKedudukan?: string): string {
  const kota = (kotaKedudukan || "").trim();
  const stripped = kota.replace(/^(kota|kabupaten)\s+/i, "").trim();
  return stripped || "................";
}

export async function generatePernyataanAlamatDocx(
  data: PendirianPtSuratData,
  returnBlob?: boolean
): Promise<{ filename: string; blob: Blob } | void> {
  if (!data) {
    throw new Error("Data pendirian PT tidak boleh kosong");
  }
  const shareholders = getShareholders(data);
  if (shareholders.length === 0) {
    throw new Error("Data pemegang saham belum diisi — surat pernyataan alamat tidak bisa dibuat.");
  }
  const direktur = getDirektur(data);
  if (!direktur) {
    throw new Error("Direktur belum diisi pada susunan pengurus — surat pernyataan alamat tidak bisa dibuat.");
  }
  const alamatKantor = (data.alamatLengkapPT || "").trim();
  if (!alamatKantor) {
    throw new Error("Alamat kantor perusahaan belum diisi — surat pernyataan alamat tidak bisa dibuat.");
  }

  const jabatan = (direktur.managementPosition || "").trim() || "Direktur Utama";
  const namaPt = ptDisplayName(data.namaPt);
  const tanggal = data.tanggal ? formatDateRupst(data.tanggal) : "................";

  const children: Paragraph[] = [];
  children.push(titlePara("SURAT PERNYATAAN", { underline: true }));
  children.push(bodyPara("Surat Pernyataan ini dibuat dan ditandatangani oleh Saya:"));

  children.push(identityRow("Nama", direktur.name || "................"));
  children.push(identityRow("Alamat", formatShareholderAddress(direktur)));
  children.push(identityRow("Jabatan", jabatan));
  children.push(identityRow("Perusahaan", namaPt));
  children.push(identityRow("No. KTP", direktur.nik || "................"));

  children.push(
    bodyRunsPara(
      [{ text: `Dalam hal ini bertindak untuk dan atas nama ${namaPt} sebagai ${jabatan}.` }],
      { justified: true }
    )
  );

  children.push(
    bodyRunsPara(
      [{ text: `Dengan ini menyatakan bahwa ${namaPt} berdomisili di alamat sebagai berikut:` }],
      { justified: true }
    )
  );

  children.push(identityRow("Alamat", alamatKantor));
  children.push(identityRow("Luas Tempat Usaha", "................"));

  children.push(
    bodyRunsPara(
      [
        {
          text: "Demikian Surat Pernyataan ini dibuat dengan sebenarnya, dan apabila di kemudian hari Surat Pernyataan ini terbukti tidak benar maka saya bersedia untuk mempertanggungjawabkannya secara hukum sesuai dengan peraturan perundang-undangan yang berlaku.",
        },
      ],
      { justified: true }
    )
  );

  // Titimangsa seperti contoh: "Bandung, 09 Desember 2026".
  children.push(bodyPara(`${signingPlace(data.kotaKedudukan)}, ${tanggal}`));
  // Ruang tanda tangan di atas nama (seperti surat BO).
  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: `(${(direktur.name || "................").toUpperCase()})`,
          font: SURAT_FONT,
          size: SURAT_FONT_SIZE,
          bold: true,
        }),
      ],
      spacing: { before: 1440, after: 120, line: 276 },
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
  const filename = `SURAT PERNYATAAN ALAMAT PT ${cleanPtName(data.namaPt)}.docx`;

  if (returnBlob) {
    return { filename, blob };
  }
  saveAs(blob, filename);
}
