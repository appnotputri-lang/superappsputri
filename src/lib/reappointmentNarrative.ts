// Narasi keputusan pengangkatan kembali pengurus: menjelaskan siapa
// diangkat kembali, siapa diberhentikan dan diganti siapa, sehingga
// susunan kepengurusan baru jelas. Tanpa pilihan khusus (selection
// kosong / semua tetap), narasi lama dipertahankan.
export interface ReappointmentRow {
  name: string;
  position: string;
  selected: boolean;
  newName?: string;
  newPosition?: string;
  newBiodata?: string;
}

const up = (s?: string) => (s || "").trim().toUpperCase();
const title = (s?: string) =>
  (s || "")
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

export function reappointmentIntro(
  selection: ReappointmentRow[] | undefined,
  oldExpiredDateStr: string,
): string {
  const base = `Menyetujui dan memutuskan untuk menerima kinerja pengurus perseroan yang telah habis masa jabatannya pada tanggal ${oldExpiredDateStr} serta membebaskan semua tanggung jawab selama kinerja dalam perseroan (acquit et de change)`;
  const rows = selection || [];
  const replaced = rows.filter(
    (r) => r.selected && r.newName && up(r.newName) !== up(r.name),
  );
  const dismissed = rows.filter((r) => !r.selected);
  const kept = rows.filter(
    (r) => r.selected && (!r.newName || up(r.newName) === up(r.name)),
  );
  if (rows.length === 0 || (replaced.length === 0 && dismissed.length === 0)) {
    return `${base}, dan mengangkat kembali pengurus yaitu:`;
  }
  const parts: string[] = [];
  kept.forEach((r) =>
    parts.push(
      `mengangkat kembali ${up(r.name)} selaku ${title(r.newPosition || r.position)}`,
    ),
  );
  replaced.forEach((r) =>
    parts.push(
      `memberhentikan ${up(r.name)} selaku ${title(r.position)} dan mengangkat Tuan ${up(r.newName)}${r.newBiodata ? `, ${r.newBiodata.trim()}` : ""} sebagai ${title(r.newPosition || r.position)} menggantikannya`,
    ),
  );
  dismissed.forEach((r) =>
    parts.push(`memberhentikan ${up(r.name)} selaku ${title(r.position)}`),
  );
  return `${base}, serta memutuskan untuk ${parts.join(", dan ")}, sehingga susunan kepengurusan perseroan yang baru adalah sebagai berikut:`;
}
