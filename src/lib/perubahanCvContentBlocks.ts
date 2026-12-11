// Blok isi Akta Perubahan CV — dibangun dari blok-blok Akta Pendirian CV
// yang sama (cvContentBlocks): tiap pasal yang diubah ditampilkan dua kali,
// "Semula" (data lama) lalu "Diubah sehingga berbunyi" (data baru).
// Dokumen dirakit sebagai blok lalu dirender ke DOCX oleh
// generatePerubahanCVDocx (pustaka `docx`, tanpa template biner).
import {
  CVProfile,
  PerubahanCVData,
  PerubahanCVAgendaKey,
  PERUBAHAN_CV_AGENDA_KEYS,
  PERUBAHAN_CV_AGENDA_PASAL,
  Pesero,
  KbliItem,
  Address,
} from '../../types';
import {
  Block,
  createCvPasal1,
  createCvPasal2,
  createCvPasal3,
  createCvPasal4,
  createCvPasal5,
  createCvPasal6,
  createCvPenutup,
} from './cvContentBlocks';
import {
  formatNumber,
  terbilang,
  formatAktaDate,
  dateToWords,
  formatDateStr,
  timeToWords,
  cleanCompanyName,
  formatPersonDetails,
  toTitleCase,
} from './formatter';

// ── Agenda → pasal yang diubah (urut, tanpa duplikat) ─────────────────────
export function getChangedPasals(data: PerubahanCVData): number[] {
  const set = new Set<number>();
  for (const key of PERUBAHAN_CV_AGENDA_KEYS) {
    if (data.agenda?.[key]) {
      for (const p of PERUBAHAN_CV_AGENDA_PASAL[key]) set.add(p);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function hasAnyAgenda(data: PerubahanCVData): boolean {
  return PERUBAHAN_CV_AGENDA_KEYS.some((k) => Boolean(data.agenda?.[k]));
}

// ── Diff pesero (lama vs baru) ────────────────────────────────────────────
export interface PeseroDiff {
  added: Pesero[];
  removed: Pesero[];
  roleChanged: { old: Pesero; next: Pesero }[];
  modalChanged: { old: Pesero; next: Pesero }[];
}

export function diffPeseros(oldList: Pesero[], newList: Pesero[]): PeseroDiff {
  const byKey = (p: Pesero) => (p.nik || '').trim() || `${(p.salutation || '').toUpperCase()} ${(p.name || '').toUpperCase().trim()}`;
  const oldMap = new Map<string, Pesero>();
  for (const p of oldList || []) oldMap.set(byKey(p), p);
  const newMap = new Map<string, Pesero>();
  for (const p of newList || []) newMap.set(byKey(p), p);

  const added: Pesero[] = [];
  const removed: Pesero[] = [];
  const roleChanged: PeseroDiff['roleChanged'] = [];
  const modalChanged: PeseroDiff['modalChanged'] = [];

  for (const [k, p] of newMap) {
    const o = oldMap.get(k);
    if (!o) added.push(p);
    else {
      if ((o.role || '') !== (p.role || '')) roleChanged.push({ old: o, next: p });
      if (Number(o.modalContribution || 0) !== Number(p.modalContribution || 0)) modalChanged.push({ old: o, next: p });
    }
  }
  for (const [k, p] of oldMap) {
    if (!newMap.has(k)) removed.push(p);
  }
  return { added, removed, roleChanged, modalChanged };
}

export interface KbliDiff {
  added: KbliItem[];
  removed: KbliItem[];
}

export function diffKblis(oldList: KbliItem[], newList: KbliItem[]): KbliDiff {
  const oldCodes = new Set((oldList || []).map((k) => k.code));
  const newCodes = new Set((newList || []).map((k) => k.code));
  return {
    added: (newList || []).filter((k) => !oldCodes.has(k.code)),
    removed: (oldList || []).filter((k) => !newCodes.has(k.code)),
  };
}

// ── 1. PEMBUKAAN (varian perubahan) ──────────────────────────────────────
export function createPerubahanCvOpening(data: PerubahanCVData): Block[] {
  const newProfile = perubahanToCvProfile(data);
  const cleanName = cleanCompanyName(newProfile.namaCV || '').toUpperCase();
  const titleName = `"CV. ${cleanName}”`;

  const hDate = new Date(data.tanggal || new Date());
  const isDateValid = !isNaN(hDate.getTime());
  const hari = isDateValid
    ? ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][hDate.getDay()]
    : '............................';
  const tglHuruf = data.tanggal ? formatAktaDate(data.tanggal) : '............................';

  const notarisTempat = data.notarisTempat || data.notaryDomicile || 'Kabupaten Bandung Barat';
  const notarisNama = data.notaryName || 'R.A. NUKANTINI PUTRI PARINCHA, SH., M.Kn.';

  const waktuStr = data.waktu || '10:30 WIB';
  const waktuWords = timeToWords(waktuStr.replace(' WIB', ''));

  return [
    { type: 'p', runs: [{ text: 'PERUBAHAN ANGGARAN DASAR PERSEROAN KOMANDITER', bold: true }], align: 'center' },
    { type: 'cv-name', text: titleName },
    { type: 'p', runs: [{ text: `Nomor : ${data.nomorAkta || '............................'}`, bold: true }], align: 'center' },
    { type: 'br' },
    {
      type: 'p',
      runs: [
        {
          text: `Pada hari ini, ${hari}, tanggal ${tglHuruf}. Pukul ${waktuStr} (${waktuWords} Waktu Indonesia Bagian Barat). Berhadapan dengan saya, ${notarisNama}, Notaris di ${notarisTempat}, dengan dihadiri oleh saksi-saksi yang saya, Notaris kenal dan akan disebut pada bagian akhir akta ini :`,
        },
      ],
    },
  ];
}

// ── 2. PENGHADAP + PENDAHULUAN (rujukan akta pendirian asal) ─────────────
export function createPerubahanCvPenghadap(data: PerubahanCVData): Block[] {
  const blocks: Block[] = [];
  const newProfile = perubahanToCvProfile(data);
  const peseros = newProfile.peseros || [];
  const notarisTempat = data.notarisTempat || data.notaryDomicile || 'Kabupaten Bandung Barat';

  peseros.forEach((p, idx) => {
    const tglLahirHuruf = dateToWords(p.birthDate || '');
    const tglLahirAngka = formatDateStr(p.birthDate || '');
    const sal = (p.salutation || 'Tuan').trim();
    const nameText = (p.name || '').toUpperCase().trim();

    const addrUnion = typeof p.address === 'object' ? p.address : null;
    const addressObj: Address = typeof p.address === 'string'
      ? {
          fullAddress: p.address,
          province: '',
          city: '',
          rt: '',
          rw: '',
          kelurahan: '',
          kecamatan: '',
        }
      : {
          fullAddress: addrUnion?.fullAddress || '',
          province: addrUnion?.province || '',
          city: addrUnion?.city || '',
          rt: addrUnion?.rt || '',
          rw: addrUnion?.rw || '',
          kelurahan: addrUnion?.kelurahan || '',
          kecamatan: addrUnion?.kecamatan || '',
        };

    const details = formatPersonDetails(
      {
        birthCity: p.birthCity,
        birthDate: p.birthDate,
        nationalityType: p.nationalityType || 'WNI',
        nationality: p.nationality || 'Indonesia',
        occupation: p.occupation,
        address: addressObj,
        nik: p.nik,
      },
      tglLahirAngka,
      tglLahirHuruf,
      true
    );

    blocks.push({
      type: 'numbered',
      num: idx + 1,
      runs: [
        { text: `${sal} ${nameText}`, bold: true },
        { text: `${details};` },
      ],
    });
  });

  blocks.push(
    {
      type: 'p',
      runs: [{ text: `Keduanya berada di ${notarisTempat};` }],
    },
    {
      type: 'p',
      runs: [{ text: 'Para penghadap telah memperkenalkan diri kepada saya, Notaris.' }],
    },
    {
      type: 'p',
      runs: [
        {
          text: 'Para penghadap menerangkan terlebih dahulu :',
        },
      ],
    },
    {
      type: 'list',
      runs: [
        {
          text: `bahwa Perseroan Komanditer "CV. ${cleanCompanyName(data.oldData?.namaCV || newProfile.namaCV || '').toUpperCase()}” didirikan berdasarkan akta nomor ${data.aktaPendirianNomor || '............................'} tanggal ${data.aktaPendirianTanggal ? formatAktaDate(data.aktaPendirianTanggal) : '............................'} dibuat di hadapan ${data.aktaPendirianNotaris || 'Notaris'};`,
        },
      ],
    },
    {
      type: 'list',
      runs: [
        {
          text: 'bahwa para penghadap bermaksud mengubah anggaran dasar perseroan tersebut;',
        },
      ],
    },
    {
      type: 'p',
      runs: [
        {
          text: 'Selanjutnya para penghadap sepakat dan setuju untuk mengubah anggaran dasar perseroan sebagaimana diuraikan di bawah ini :',
        },
      ],
    }
  );

  return blocks;
}

// ── Ringkasan perubahan per agenda (sebelum pasal lama/baru) ─────────────
function agendaSummaryBlocks(data: PerubahanCVData, agenda: PerubahanCVAgendaKey): Block[] {
  const blocks: Block[] = [];
  const oldP = data.oldData as CVProfile;
  const newP = perubahanToCvProfile(data);

  const pushLine = (text: string) =>
    blocks.push({ type: 'list', runs: [{ text }] });

  if (agenda === 'nama') {
    pushLine(`Nama perseroan diubah dari "CV. ${cleanCompanyName(oldP?.namaCV || '').toUpperCase()}” menjadi "CV. ${cleanCompanyName(newP.namaCV || '').toUpperCase()}”.`);
  } else if (agenda === 'kedudukan') {
    pushLine(`Tempat kedudukan diubah dari ${oldP?.kotaKedudukan || '-'}, ${oldP?.alamatLengkapCV || '-'} menjadi ${newP.kotaKedudukan || '-'}, ${newP.alamatLengkapCV || '-'}.`);
  } else if (agenda === 'kbli') {
    const d = diffKblis(oldP?.kbliItems || [], newP.kbliItems || []);
    if (d.added.length > 0) {
      pushLine(`Kegiatan usaha yang ditambahkan: ${d.added.map((k) => `${k.code} - ${(k.name || '').toUpperCase()}`).join('; ')}.`);
    }
    if (d.removed.length > 0) {
      pushLine(`Kegiatan usaha yang dihapus: ${d.removed.map((k) => `${k.code} - ${(k.name || '').toUpperCase()}`).join('; ')}.`);
    }
    if (d.added.length === 0 && d.removed.length === 0) {
      pushLine('Maksud dan tujuan (KBLI) diubah sebagaimana tercantum dalam Pasal 3 di bawah ini.');
    }
  } else if (agenda === 'pesero' || agenda === 'pengurus') {
    const d = diffPeseros(oldP?.peseros || [], newP.peseros || []);
    if (d.added.length > 0) {
      pushLine(`Pesero yang masuk: ${d.added.map((p) => `${p.salutation || 'Tuan'} ${(p.name || '').toUpperCase()} (${p.role === 'PENGURUS' ? 'Pesero Pengurus' : 'Pesero Komanditer'})`).join('; ')}.`);
    }
    if (d.removed.length > 0) {
      pushLine(`Pesero yang keluar: ${d.removed.map((p) => `${p.salutation || 'Tuan'} ${(p.name || '').toUpperCase()} (${p.role === 'PENGURUS' ? 'Pesero Pengurus' : 'Pesero Komanditer'})`).join('; ')}.`);
    }
    if (d.roleChanged.length > 0) {
      pushLine(`Perubahan peran: ${d.roleChanged.map((c) => `${c.old.salutation || 'Tuan'} ${(c.old.name || '').toUpperCase()} dari ${c.old.role === 'PENGURUS' ? 'Pesero Pengurus' : 'Pesero Komanditer'} menjadi ${c.next.role === 'PENGURUS' ? 'Pesero Pengurus' : 'Pesero Komanditer'}`).join('; ')}.`);
    }
    if (d.added.length === 0 && d.removed.length === 0 && d.roleChanged.length === 0) {
      pushLine('Susunan pesero diubah sebagaimana tercantum dalam Pasal 5 di bawah ini.');
    }
  } else if (agenda === 'modal') {
    pushLine(`Modal perseroan diubah dari Rp. ${formatNumber(oldP?.modalTotal || 0)},- (${terbilang(oldP?.modalTotal || 0)} rupiah) menjadi Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah).`);
  } else if (agenda === 'jangkaWaktu') {
    pushLine(`Jangka waktu berdirinya perseroan diubah dari ${oldP?.duration || 'tidak terbatas'} menjadi ${newP.duration || 'tidak terbatas'}.`);
  }

  return blocks;
}

// ── Pasal 4 modal 0 (cermin perilaku generator template pendirian CV) ────
// Modal 0 = modal tidak ditentukan besarnya: Pasal 4 hanya berisi 3 butir
// generik bernomor, tanpa rincian nominal, tanpa outro, tanpa butir 4/5.
const MODAL_0_BULLETS = [
  'Modal perseroan tidak ditentukan besarnya dan sewaktu-waktu akan ternyata dari buku-buku perseroan dari buku-buku mana ternyata pula jumlah bagian masing-masing persero dalam modal perseroan.',
  'Tiap-tiap pemasukan berupa uang atau barang dalam perseroan oleh para persero akan dilakukan atas pemufakatan para persero bersama dan untuk tiap-tiap pemasukan akan diberi suatu tanda penerimaan yang sah yang ditandatangani oleh para persero.',
  'Selain modal yang dinyatakan dalam buku-buku perseroan (para) persero pengurus juga akan mencurahkan tenaga, fikiran dan keahlian masing-masing untuk kepentingan dan kemajuan perseroan.',
];

export function isZeroModal(data: CVProfile): boolean {
  const sum = (data.peseros || []).reduce((s, p) => s + (p.modalContribution || 0), 0);
  const mv = data.modalTotal != null ? data.modalTotal : sum;
  return mv === 0;
}

export function createCvPasal4Modal0(): Block[] {
  const blocks: Block[] = [
    { type: 'divider', text: 'M O D A L' },
    { type: 'pasal-divider', text: 'PASAL 4' },
  ];
  MODAL_0_BULLETS.forEach((text, i) => {
    blocks.push({ type: 'numbered', num: i + 1, runs: [{ text }] });
  });
  return blocks;
}

// ── Pasal lama/baru untuk satu nomor pasal ────────────────────────────────
function pasalOldNewBlocks(
  pasal: number,
  oldP: CVProfile,
  newP: CVProfile
): Block[] {
  const builders: Record<number, (d: CVProfile) => Block[]> = {
    1: createCvPasal1,
    2: createCvPasal2,
    3: createCvPasal3,
    4: (d: CVProfile) => (isZeroModal(d) ? createCvPasal4Modal0() : createCvPasal4(d)),
    5: createCvPasal5,
    6: createCvPasal6,
  };
  const build = builders[pasal];
  if (!build) return [];
  return [
    { type: 'p', runs: [{ text: `Semula Pasal ${pasal} berbunyi sebagai berikut :`, bold: true }] },
    ...build(oldP),
    { type: 'p', runs: [{ text: `Diubah sehingga Pasal ${pasal} berbunyi sebagai berikut :`, bold: true }] },
    ...build(newP),
  ];
}

// ── Bentuk CVProfile (baru) dari data perubahan ──────────────────────────
export function perubahanToCvProfile(data: PerubahanCVData): CVProfile {
  return {
    id: data.id,
    updatedAt: data.updatedAt,
    selectedProfileId: data.selectedProfileId,
    nomorUrut: undefined,
    jobType: 'perubahan_cv',
    namaCV: data.namaCV || data.oldData?.namaCV || '',
    kotaKedudukan: data.kotaKedudukan || '',
    alamatLengkapCV: data.alamatLengkapCV || '',
    modalTotal: Number(data.modalTotal || 0),
    peseros: data.peseros || [],
    nomorAkta: data.nomorAkta,
    tanggal: data.tanggal,
    waktu: data.waktu,
    notarisTempat: data.notarisTempat,
    notaryName: data.notaryName,
    notaryTitle: data.notaryTitle,
    notaryDomicile: data.notaryDomicile,
    duration: data.duration || 'tidak terbatas',
    kbliItems: data.kbliItems || [],
    mainActivityDescription: data.mainActivityDescription,
    TutupBukuTanggal: data.TutupBukuTanggal,
    saksi1Nama: data.saksi1Nama,
    saksi1Lahir: data.saksi1Lahir,
    saksi1Alamat: data.saksi1Alamat,
    saksi1NIK: data.saksi1NIK,
    saksi2Nama: data.saksi2Nama,
    saksi2Lahir: data.saksi2Lahir,
    saksi2Alamat: data.saksi2Alamat,
    saksi2NIK: data.saksi2NIK,
    documentStatus: data.documentStatus,
  } as CVProfile;
}

// ── ASSEMBLER ────────────────────────────────────────────────────────────
export function buildPerubahanCVBlocks(data: PerubahanCVData): Block[] {
  const blocks: Block[] = [];
  const oldP = (data.oldData || {}) as CVProfile;
  const newP = perubahanToCvProfile(data);

  blocks.push(...createPerubahanCvOpening(data));
  blocks.push(...createPerubahanCvPenghadap(data));

  // Agenda yang diubah, diurutkan mengikuti nomor pasal.
  const agendaByPasal: { pasal: number; agendas: PerubahanCVAgendaKey[] }[] = [];
  const seenPasal = new Set<number>();
  for (const key of PERUBAHAN_CV_AGENDA_KEYS) {
    if (!data.agenda?.[key]) continue;
    for (const p of PERUBAHAN_CV_AGENDA_PASAL[key]) {
      if (!seenPasal.has(p)) {
        seenPasal.add(p);
        agendaByPasal.push({ pasal: p, agendas: [key] });
      } else {
        agendaByPasal.find((a) => a.pasal === p)?.agendas.push(key);
      }
    }
  }
  agendaByPasal.sort((a, b) => a.pasal - b.pasal);
  const summarizedAgendas = new Set<string>();

  for (const { pasal, agendas } of agendaByPasal) {
    // Ringkasan perubahan tiap agenda hanya muncul sekali, di pasal
    // pertamanya. Agenda pesero & pengurus berbagi satu ringkasan yang sama
    // (diff pesero), jadi keduanya dihitung sebagai satu kunci 'pesero'.
    for (const agenda of agendas) {
      const summaryKey = agenda === 'pengurus' ? 'pesero' : agenda;
      if (!summarizedAgendas.has(summaryKey)) {
        summarizedAgendas.add(summaryKey);
        blocks.push(...agendaSummaryBlocks(data, agenda));
      }
    }
    blocks.push(...pasalOldNewBlocks(pasal, oldP, newP));
  }

  // Penutup: pasal lain tetap berlaku + penutup baku (saksi, tanda tangan).
  blocks.push(
    {
      type: 'p',
      runs: [
        {
          text: 'Pasal-pasal lain dalam anggaran dasar perseroan yang tidak diubah dengan akta ini tetap berlaku dan mempunyai kekuatan hukum yang sama seperti semula.',
        },
      ],
    },
    { type: 'br' }
  );
  blocks.push(...createCvPenutup(newP));

  return blocks;
}

export function perubahanCvTitle(data: PerubahanCVData): string {
  const cleanName = cleanCompanyName(data.namaCV || data.oldData?.namaCV || '').toUpperCase();
  return `Akta_Perubahan_CV_${cleanName.replace(/\s+/g, '_') || 'CV'}.docx`;
}
