// Generator Surat Pernyataan Setor Saham (Pendirian PT) — dibangun dari kode
// dengan pustaka `docx`, mengikuti contoh surat yang dipakai user.
// Isi diambil dari data form Pendirian PT: pemegang saham, jumlah lembar,
// nilai nominal per lembar, nama PT, kota kedudukan, tanggal akta.
import { Document, Packer, Paragraph } from "docx";
import { saveAs } from "file-saver";
import {
  PendirianPtSuratData,
  SURAT_MARGIN,
  getShareholders,
  shareholderShareValue,
  modalDisetorTotal,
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
  formatNumber,
  terbilang,
} from "./pernyataanPtHelpers";

export async function generatePernyataanSetorSahamDocx(
  data: PendirianPtSuratData,
  returnBlob?: boolean
): Promise<{ filename: string; blob: Blob } | void> {
  if (!data) {
    throw new Error("Data pendirian PT tidak boleh kosong");
  }
  const shareholders = getShareholders(data);
  if (shareholders.length === 0) {
    throw new Error("Data pemegang saham belum diisi — surat pernyataan setor saham tidak bisa dibuat.");
  }
  const nominal = data.nilaiPerLembar || 0;
  const total = modalDisetorTotal(data);
  if (total <= 0) {
    throw new Error("Jumlah saham / nilai nominal saham belum diisi — surat pernyataan setor saham tidak bisa dibuat.");
  }

  const children: Paragraph[] = [];
  children.push(titlePara("SURAT PERNYATAAN"));
  children.push(
    bodyPara(
      shareholders.length === 1
        ? "Saya yang bertanda tangan di bawah ini :"
        : "Kami yang bertanda tangan di bawah ini :"
    )
  );

  for (const p of shareholders) {
    children.push(identityRow("Nama", p.name || "................"));
    children.push(identityRow("Tempat/Tgl Lahir", formatBirthPlaceDate(p)));
    children.push(identityRow("Alamat", formatShareholderAddress(p)));
    children.push(identityRow("NIK", p.nik || "................"));
  }

  children.push(
    bodyRunsPara(
      [
        { text: "Dengan ini menyatakan bahwa Modal Perseroan sebesar " },
        { text: `Rp. ${formatNumber(total)},-`, bold: true },
        { text: ` (${terbilang(total)} rupiah) telah disetorkan ke dalam Kas Perseroan Terbatas ` },
        { text: ptDisplayName(data.namaPt), bold: true },
        {
          text: `, Perseroan berkedudukan di ${(data.kotaKedudukan || "").trim() || "................"} dan telah disetorkan secara penuh ke dalam kas perusahaan dan segera akan disetor ke dalam Rekening Perusahaan, setelah rekening perusahaan berhasil diterbitkan oleh bank.`,
        },
      ],
      { justified: true }
    )
  );

  children.push(bodyRunsPara([{ text: "Dengan rincian sebagai berikut:" }], { justified: true }));

  for (const p of shareholders) {
    const value = shareholderShareValue(p, nominal);
    children.push(identityRow("Nama", p.name || "................"));
    children.push(identityRow("Saham", `${formatNumber(p.sharesOwned || 0)} Lembar Saham`));
    children.push(identityRow("Nilai Saham", `Rp. ${formatNumber(value)},-`));
  }

  children.push(
    bodyRunsPara(
      [
        {
          text: "Surat pernyataan ini dibuat dalam keadaan sadar, tanpa paksaan maupun tekanan dari pihak manapun, untuk dipergunakan sebagaimana mestinya.",
        },
      ],
      { justified: true }
    )
  );

  children.push(bodyPara(signingLine(data.kotaKedudukan, data.tanggal)));
  children.push(materaiPara("-materai 10.000-"));
  children.push(signaturePara(shareholders.map((p) => p.name || "................")));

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
  const filename = `Surat_Pernyataan_Setor_Saham_${ptFilenameSlug(data.namaPt)}.docx`;

  if (returnBlob) {
    return { filename, blob };
  }
  saveAs(blob, filename);
}
