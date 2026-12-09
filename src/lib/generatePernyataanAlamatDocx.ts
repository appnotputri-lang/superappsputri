// Generator Surat Pernyataan Alamat Perseroan (Pendirian PT) — dibangun dari
// kode dengan pustaka `docx`, mengikuti contoh surat yang dipakai user.
// Ditandatangani Direktur; isi diambil dari data form Pendirian PT:
// direktur, alamat kantor, nama PT, kota kedudukan, tanggal akta.
import { Document, Packer, Paragraph } from "docx";
import { saveAs } from "file-saver";
import {
  PendirianPtSuratData,
  SURAT_MARGIN,
  getShareholders,
  getDirektur,
  formatBirthPlaceDate,
  formatShareholderAddress,
  ptDisplayName,
  ptFilenameSlug,
  titlePara,
  bodyPara,
  bodyRunsPara,
  identityRow,
  materaiPara,
  signaturePara,
  signingLine,
} from "./pernyataanPtHelpers";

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

  const children: Paragraph[] = [];
  children.push(titlePara("SURAT PERNYATAAN ALAMAT PERSEROAN"));
  children.push(bodyPara("Saya yang bertanda tangan di bawah ini :"));

  children.push(identityRow("Nama", direktur.name || "................"));
  children.push(identityRow("Tempat/Tgl Lahir", formatBirthPlaceDate(direktur)));
  children.push(identityRow("Alamat", formatShareholderAddress(direktur)));
  children.push(identityRow("NIK", direktur.nik || "................"));
  children.push(identityRow("Jabatan", direktur.managementPosition || "Direktur"));

  children.push(bodyPara("Dengan ini menyatakan, bahwa alamat kantor kami adalah :"));
  children.push(
    bodyPara(ptDisplayName(data.namaPt), { bold: true, centered: true })
  );
  children.push(bodyRunsPara([{ text: alamatKantor }], { justified: true }));

  children.push(
    bodyRunsPara(
      [
        {
          text: "Surat pernyataan ini kami buat dalam keadaan sehat dan sadar, tanpa ada paksaan maupun tekanan dari pihak manapun, untuk dipergunakan sebagaimana mestinya.",
        },
      ],
      { justified: true }
    )
  );

  children.push(bodyPara(signingLine(data.kotaKedudukan, data.tanggal)));
  children.push(materaiPara("Materai 10.000"));
  children.push(signaturePara([direktur.name || "................"]));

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
  const filename = `Surat_Pernyataan_Alamat_${ptFilenameSlug(data.namaPt)}.docx`;

  if (returnBlob) {
    return { filename, blob };
  }
  saveAs(blob, filename);
}
