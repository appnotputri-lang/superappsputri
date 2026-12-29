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
} from './formatter';

// ── Agenda → pasal yang diubah (urut, tanpa duplikat) ─────────────────────
function notarisPendirianWording(data: any): string {
  const name = (data.aktaPendirianNotaris || '').trim();
  if (!name) return '............................';
  const title = (data.aktaPendirianNotarisTitle || '').trim();
  const domicile = (data.aktaPendirianNotarisDomicile || '').trim();
  if (/^Notaris\b/i.test(name) || /,\s*Notaris\b/i.test(name)) return name;
  return `${name}${title ? `, ${title}` : ''}${domicile ? `, Notaris di ${domicile}` : ''}`;
}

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


// ── Format mengikuti contoh Akta Perubahan CV (kuasa berdasarkan risalah
// rapat): penghadap = pesero pengurus pertama selaku kuasa, pesero lain
// diwakili, lalu riwayat perseroan, kesepakatan, dan keputusan per agenda.
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function hariTanggal(tanggal?: string): string {
  const d = new Date(tanggal || '');
  if (isNaN(d.getTime())) return '............................';
  return `${HARI[d.getDay()]}, tanggal ${formatAktaDate(tanggal || '')}`;
}

export function jabatanPeseroAkta(p: Pesero, pengurusIndex: number): string {
  if (p.role === 'KOMANDITER') return 'Pesero Pasif/Komanditer';
  if (p.jabatan) return p.jabatan;
  return pengurusIndex === 0 ? 'Direktur Utama' : 'Direktur';
}

function identitasRuns(p: Pesero): { text: string; bold?: boolean }[] {
  const sal = (p.salutation || 'Tuan').trim();
  const nameText = (p.name || '').toUpperCase().trim();
  const addrUnion = typeof p.address === 'object' ? p.address : null;
  const addressObj: Address = typeof p.address === 'string'
    ? { fullAddress: p.address, province: '', city: '', rt: '', rw: '', kelurahan: '', kecamatan: '' }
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
    formatDateStr(p.birthDate || ''),
    dateToWords(p.birthDate || ''),
    true
  );
  return [
    { text: `${sal} ${nameText}`, bold: true },
    { text: `${details};` },
  ];
}

const AGENDA_AKTA: Record<string, string> = {
  nama: 'mengubah nama perseroan',
  kedudukan: 'mengubah tempat kedudukan dan alamat Perseroan',
  kbli: 'maksud dan tujuan serta kegiatan usaha (KBLI)',
  pesero: 'susunan modal, serta susunan dan kedudukan pesero Perseroan',
  pengurus: 'perubahan susunan pengurus perseroan',
  modal: 'perubahan modal perseroan',
  jangkaWaktu: 'perubahan jangka waktu berdirinya perseroan',
};

export function createPerubahanCvOpening(data: PerubahanCVData): Block[] {
  const newProfile = perubahanToCvProfile(data);
  const cleanName = cleanCompanyName(newProfile.namaCV || '').toUpperCase();
  const notarisTempat = data.notarisTempat || data.notaryDomicile || 'Kabupaten Bandung Barat';
  const waktuStr = (data.waktu || '10:30 WIB').replace(':', '.');
  const waktuWords = timeToWords((data.waktu || '10:30 WIB').replace(' WIB', ''));
  return [
    { type: 'p', runs: [{ text: 'PERUBAHAN PERSEROAN KOMANDITER', bold: true }], align: 'center' },
    { type: 'p', runs: [{ text: `CV. ${cleanName}`, bold: true }], align: 'center' },
    { type: 'p', runs: [{ text: `Nomor : ${data.nomorAkta || '............................'}`, bold: true }], align: 'center' },
    { type: 'p', runs: [{ text: '' }], align: 'center' },
    { type: 'p', runs: [{ text: `Pada hari ini, ${hariTanggal(data.tanggal)}.` }] },
    { type: 'p', runs: [{ text: `Pukul ${waktuStr} (${waktuWords} Waktu Indonesia Barat).` }] },
    {
      type: 'p',
      runs: [
        { text: 'Berhadapan dengan saya, ' },
        { text: 'NUKANTINI PUTRI PARINCHA, Sarjana Hukum, Magister Kenotariatan', bold: true },
        { text: `, Notaris di ${notarisTempat}, dengan dihadiri oleh saksi-saksi yang saya, Notaris, kenal dan nama-namanya akan disebutkan pada bagian akhir akta ini :` },
      ],
    },
  ];
}

export function createPerubahanCvPenghadap(data: PerubahanCVData): Block[] {
  const blocks: Block[] = [];
  const newProfile = perubahanToCvProfile(data);
  // Penghadap bawaan adalah peserta rapat (susunan lama), bukan pesero baru.
  const peseros = (data.oldData?.peseros?.length ? data.oldData.peseros : newProfile.peseros) || [];
  const notarisTempat = data.notarisTempat || data.notaryDomicile || 'Kabupaten Bandung Barat';
  const cleanName = cleanCompanyName(newProfile.namaCV || '').toUpperCase();
  let pengurusCounter = 0;
  const jabatanList = peseros.map((p) => jabatanPeseroAkta(p, p.role === 'PENGURUS' ? pengurusCounter++ : -1));
  const ketuaIdx = Math.max(0, peseros.findIndex((p) => p.role === 'PENGURUS'));
  const kuasaManual = data.kuasaMenghadapType === 'MANUAL' && data.kuasaMenghadapManual?.name ? data.kuasaMenghadapManual : undefined;
  const kuasaIdx = kuasaManual ? -1 : peseros.findIndex((p) => p.id && p.id === data.kuasaMenghadapPeseroId);
  const penghadapIdx = kuasaIdx >= 0 ? kuasaIdx : ketuaIdx;
  const ketua = kuasaManual || peseros[penghadapIdx];
  const ketuaNama = (ketua?.name || '').toUpperCase();
  const ketuaSal = (ketua?.salutation || 'Tuan').trim();

  if (ketua) {
    blocks.push({ type: 'p', runs: identitasRuns(ketua) });
    blocks.push({ type: 'list', runs: [{ text: `Untuk sementara berada di ${notarisTempat};` }] });
    blocks.push({
      type: 'list',
      runs: [{
        text: `Dalam hal ini bertindak selaku Kuasa, demikian berdasarkan Risalah Rapat yang ditandatangani di bawah tangan bermeterai cukup tertanggal ${formatAktaDate(data.rapatTanggal || data.tanggal || '')}, demikian sah mewakili untuk dan atas nama serta kepentingan dari:`,
      }],
    });
  }
  let num = 0;
  peseros.forEach((p, idx) => {
    if (idx === penghadapIdx) return;
    num += 1;
    blocks.push({ type: 'numbered', num, indentLeft: 426, runs: identitasRuns(p) } as Block);
    blocks.push({ type: 'list', indentLeft: 426, runs: [{ text: `Dalam hal ini bertindak selaku ${jabatanList[idx]}.` }] } as Block);
  });

  blocks.push(
    { type: 'p', runs: [{ text: 'Penghadap telah memperkenalkan dirinya kepada saya, Notaris.' }] },
    { type: 'p', runs: [{ text: 'Penghadap dalam kedudukannya tersebut di atas menerangkan terlebih dahulu kepada saya, Notaris :' }] }
  );

  // Riwayat perseroan (sama seperti notulen)
  const riwayat: string[] = [
    `Bahwa pada hari ${hariTanggal(data.rapatTanggal || data.tanggal)}, bertempat di Kantor Perseroan, pukul ${(data.rapatWaktu || data.waktu || '10:30 WIB').replace(':', '.')} (${timeToWords((data.rapatWaktu || data.waktu || '10:30 WIB').replace(' WIB', ''))} Waktu Indonesia Barat) telah diadakan Rapat Perseroan Komanditer CV. ${cleanName}, berkedudukan di ${data.oldData?.kotaKedudukan || newProfile.kotaKedudukan || '............................'}, sebagaimana dinyatakan dalam Akta Pendirian tertanggal ${data.aktaPendirianTanggal ? formatAktaDate(data.aktaPendirianTanggal) : '............................'}, Nomor ${data.aktaPendirianNomor || '............................'} dibuat di hadapan ${notarisPendirianWording(data)}`,
  ];
  if (data.pendaftaranPnNomor || data.pendaftaranPnTanggal) {
    riwayat.push(`telah didaftarkan dan dicatat dalam Register di Kepaniteraan Pengadilan Negeri ${data.pendaftaranPnKota || data.oldData?.kotaKedudukan || ''} tertanggal ${data.pendaftaranPnTanggal ? formatAktaDate(data.pendaftaranPnTanggal) : '............................'}, Nomor ${data.pendaftaranPnNomor || '............................'}`);
  }
  if (data.sabhPencatatanNomor) {
    riwayat.push(`dan telah didaftarkan dan dicatat dalam Sistem Administrasi Badan Usaha berdasarkan Surat Keterangan Pencatatan Pendaftaran Nomor ${data.sabhPencatatanNomor}`);
  }
  if (data.aktaPerubahanTerakhirNomor || data.aktaPerubahanTerakhirTanggal) {
    let seg = `telah mengalami perubahan berdasarkan Akta perubahan tanggal ${data.aktaPerubahanTerakhirTanggal ? formatAktaDate(data.aktaPerubahanTerakhirTanggal) : '............................'}, Nomor ${data.aktaPerubahanTerakhirNomor || '............................'} dibuat di hadapan ${data.aktaPerubahanTerakhirNotaris || '............................'}`;
    if (data.sabhPerubahanNomor) {
      seg += ` telah diterima dan terdaftar di Sistem Administrasi Badan Usaha berdasarkan Surat Keterangan Pendaftaran Perubahan Nomor ${data.sabhPerubahanNomor}${data.sabhPerubahanTanggal ? ` tanggal ${formatAktaDate(data.sabhPerubahanTanggal)}` : ''}`;
    }
    riwayat.push(seg);
  }
  blocks.push({ type: 'p', runs: [{ text: `${riwayat.join(' ')} (selanjutnya disebut sebagai “Perseroan”).` }] });
  const ketuaLama = (data.oldData?.peseros || []).find((p) => p.role === 'PENGURUS') || peseros[ketuaIdx];
  blocks.push({ type: 'p', runs: [{ text: `Bahwa ${(ketuaLama?.salutation || 'Tuan').trim()} ${(ketuaLama?.name || '').toUpperCase()} tersebut di atas selaku Pesero Aktif/Direktur Utama Perseroan, bertindak sebagai Ketua Rapat;` }] });
  const dPesero = diffPeseros(data.oldData?.peseros || [], newProfile.peseros || []);
  const namaP = (x: Pesero) => `${x.salutation || 'Tuan'} ${(x.name || '').toUpperCase()}`;
  const peranP = (x: Pesero) => x.role === 'PENGURUS' ? 'Pesero Aktif/Direktur' : 'Pesero Pasif/Komanditer';
  const huruf = (i: number, text: string) => blocks.push({ type: 'list', bullet: `${String.fromCharCode(97 + i)}.`, indentLeft: 426, runs: [{ text }] } as Block);
  const tglRapat = formatAktaDate(data.rapatTanggal || data.tanggal || '');
  if (dPesero.removed.length > 0) {
    blocks.push({ type: 'p', runs: [{ text: `Bahwa berdasarkan keputusan Rapat Persero sebagaimana termuat dalam Risalah Rapat tertanggal ${tglRapat}, para pesero telah menyetujui pengunduran diri:` }] });
    dPesero.removed.forEach((x, i) => huruf(i, `${namaP(x)}, selaku Pesero Pasif/Komanditer Perseroan${i === dPesero.removed.length - 1 ? '.' : '; dan'}`));
    blocks.push({ type: 'p', runs: [{ text: `Bahwa sehubungan dengan pengunduran diri tersebut, para pesero menyatakan bahwa hak-hak ${dPesero.removed.length > 1 ? 'kedua' : ''} pesero yang mengundurkan diri, termasuk hak atas pemasukan modal dan bagian kekayaan Perseroan lainnya, telah diperhitungkan dan diselesaikan sebagaimana mestinya.` }] });
    blocks.push({ type: 'p', runs: [{ text: `Bahwa para pihak menyatakan bahwa antara ${dPesero.removed.map(namaP).join(' dan ')} di satu pihak dengan Perseroan di pihak lain, tidak terdapat lagi tagihan dan/atau tuntutan dalam bentuk apa pun yang berkaitan dengan kedudukan dan keikutsertaan ${dPesero.removed.length > 1 ? 'kedua' : ''} pesero yang mengundurkan diri dalam Perseroan.` }] });
    blocks.push({ type: 'p', runs: [{ text: 'Bahwa sehubungan dengan hal tersebut, para pihak sepakat untuk saling memberikan pelunasan dan pembebasan sepenuhnya (acquit et décharge), dengan tetap memperhatikan tanggung jawab masing-masing pihak berdasarkan ketentuan peraturan perundang-undangan yang berlaku atas kewajiban Perseroan yang timbul sebelum tanggal pengunduran diri.' }] });
  }
  if (dPesero.added.length > 0) {
    blocks.push({ type: 'p', runs: [{ text: `Bahwa selanjutnya para pesero telah menyetujui masuknya ${dPesero.added.map(namaP).join(' dan ')} sebagai pesero baru Perseroan dalam kedudukannya sebagai ${peranP(dPesero.added[0])} Perseroan.` }] });
  }
  if (dPesero.removed.length > 0 || dPesero.added.length > 0) {
    blocks.push({ type: 'p', runs: [{ text: `Bahwa dengan adanya ${dPesero.removed.length ? `pengunduran diri ${dPesero.removed.length > 1 ? 'kedua' : ''} pesero tersebut` : ''}${dPesero.removed.length && dPesero.added.length ? ' dan ' : ''}${dPesero.added.length ? 'masuknya pesero baru' : ''}, susunan pesero dan pengurus Perseroan selanjutnya menjadi:` }] });
    (newProfile.peseros || []).forEach((x, i) => huruf(i, `${namaP(x)}, selaku ${peranP(x)} Perseroan;`));
    blocks.push({ type: 'p', runs: [{ text: 'Bahwa para pesero juga telah menyetujui perubahan pemasukan modal Perseroan, dengan ketentuan sebagai berikut:' }] });
    let hi = 0;
    dPesero.removed.forEach((x) => huruf(hi++, `Pemasukan modal ${namaP(x)} sebesar Rp${formatNumber(x.modalContribution || 0)},- (${terbilang(x.modalContribution || 0)} rupiah) ditarik seluruhnya, sehingga tidak lagi memiliki bagian modal dalam Perseroan;`));
    dPesero.added.forEach((x) => huruf(hi++, `${namaP(x)} menyetorkan pemasukan modal sebesar Rp${formatNumber(x.modalContribution || 0)},- (${terbilang(x.modalContribution || 0)} rupiah);`));
    dPesero.modalChanged.forEach((c) => {
      const selisih = (c.next.modalContribution || 0) - (c.old.modalContribution || 0);
      huruf(hi++, `Pemasukan modal ${namaP(c.next)} yang semula sebesar Rp${formatNumber(c.old.modalContribution || 0)},- (${terbilang(c.old.modalContribution || 0)} rupiah) ${selisih >= 0 ? `ditambah sebesar Rp${formatNumber(selisih)},- (${terbilang(selisih)} rupiah)` : `dikurangi sebesar Rp${formatNumber(-selisih)},- (${terbilang(-selisih)} rupiah)`}, sehingga menjadi Rp${formatNumber(c.next.modalContribution || 0)},- (${terbilang(c.next.modalContribution || 0)} rupiah).`);
    });
    blocks.push({ type: 'p', runs: [{ text: `Dengan demikian, jumlah seluruh pemasukan modal Perseroan ${(data.oldData?.modalTotal || 0) === (newProfile.modalTotal || 0) ? 'tetap ' : ''}sebesar Rp${formatNumber(newProfile.modalTotal || 0)},- (${terbilang(newProfile.modalTotal || 0)} rupiah), dengan susunan sebagai berikut:` }] });
    (newProfile.peseros || []).forEach((x, i) => huruf(i, `${namaP(x)}, sebesar Rp${formatNumber(x.modalContribution || 0)},- (${terbilang(x.modalContribution || 0)} rupiah);`));
    blocks.push({ type: 'p', runs: [{ text: 'Bahwa berdasarkan keputusan Rapat tersebut, para pesero telah menyetujui perubahan Anggaran Dasar Perseroan sebagaimana akan diuraikan dalam akta ini.' }] });
  }
  blocks.push({
    type: 'p',
    runs: [{
      text: `Sehubungan dengan hal-hal yang telah diterangkan tersebut di atas, maka berdasarkan keputusan Rapat Persero sebagaimana termuat dalam Risalah Rapat tertanggal ${tglRapat}, para pesero telah sepakat untuk mengubah Anggaran Dasar Perseroan, sehingga beberapa ketentuan dalam Anggaran Dasar Perseroan selanjutnya diubah dan berbunyi sebagai berikut:`,
    }],
  });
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
    if (d.removed.length > 0) {
      const keluar = d.removed.map((p) => `${p.salutation || 'Tuan'} ${(p.name || '').toUpperCase()}`).join(' dan ');
      const bertahan = (newP.peseros || []).map((p) => `${p.salutation || 'Tuan'} ${(p.name || '').toUpperCase()}`).join(' dan ');
      const peran = (p: Pesero) => p.role === 'PENGURUS' ? 'Pesero Aktif/Direktur' : 'Pesero Pasif/Komanditer';
      pushLine(`1. Pengunduran Diri dan Acquit et Décharge`);
      pushLine(`Menyetujui dan memutuskan bahwa sehubungan dengan pengunduran diri ${keluar}, telah dilakukan perhitungan sebagaimana mestinya. ${d.removed.length > 1 ? 'Keduanya' : 'Yang bersangkutan'} menyatakan telah menerima hak bagian mereka atas modal dan kekayaan perseroan lainnya, sehingga tidak lagi mempunyai sangkut paut dengan perseroan serta dibebaskan dari segala urusan dan tanggung jawab perseroan. Antara ${keluar} di satu pihak dengan ${bertahan} di lain pihak sudah tidak terdapat lagi tagihan dan/atau tuntutan dalam bentuk apa pun, sehingga para pihak saling memberikan pelunasan dan pembebasan sepenuhnya (acquit et décharge). Segala beban serta utang perseroan yang timbul sebelum tanggal pengunduran diri tersebut tetap menjadi tanggung jawab pesero pengurus perseroan.`);
      pushLine(`2. Perubahan Pemasukan Modal`);
      d.removed.forEach((p) => {
        pushLine(`Menyetujui dan memutuskan penarikan seluruh pemasukan modal ${p.salutation || 'Tuan'} ${(p.name || '').toUpperCase()} sebesar Rp${formatNumber(p.modalContribution || 0)},- (${terbilang(p.modalContribution || 0)} rupiah), sehingga bagian modalnya menjadi nihil.`);
      });
      d.added.forEach((p) => {
        pushLine(`Menyetujui dan memutuskan penyetoran pemasukan modal ${p.salutation || 'Tuan'} ${(p.name || '').toUpperCase()} (sebagai ${peran(p)}) sebesar Rp${formatNumber(p.modalContribution || 0)},- (${terbilang(p.modalContribution || 0)} rupiah).`);
      });
      d.modalChanged.forEach((c) => {
        pushLine(`Menyetujui dan memutuskan perubahan pemasukan modal ${c.next.salutation || 'Tuan'} ${(c.next.name || '').toUpperCase()} (${peran(c.next)}) dari Rp${formatNumber(c.old.modalContribution || 0)},- (${terbilang(c.old.modalContribution || 0)} rupiah) menjadi Rp${formatNumber(c.next.modalContribution || 0)},- (${terbilang(c.next.modalContribution || 0)} rupiah).`);
      });
      pushLine(`3. Susunan Modal Setelah Perubahan`);
      pushLine(`Menyetujui dan memutuskan bahwa setelah perubahan tersebut, susunan modal perseroan menjadi sebagai berikut (dengan jumlah modal perseroan ${(oldP?.modalTotal || 0) === (newP.modalTotal || 0) ? 'tetap ' : ''}Rp${formatNumber(newP.modalTotal || 0)},- / ${terbilang(newP.modalTotal || 0)} rupiah):`);
      (newP.peseros || []).forEach((p) => {
        pushLine(`${p.salutation || 'Tuan'} ${(p.name || '').toUpperCase()}: Rp${formatNumber(p.modalContribution || 0)},- (${terbilang(p.modalContribution || 0)} rupiah)`);
      });
    }
  } else if (agenda === 'modal') {
    if ((oldP?.modalTotal || 0) === (newP.modalTotal || 0)) {
      pushLine(`Modal perseroan tetap sebesar Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah), yang diubah adalah komposisi pemasukan masing-masing pesero sebagaimana tercantum dalam Pasal 4 di bawah ini.`);
    } else {
      pushLine(`Modal perseroan diubah dari Rp. ${formatNumber(oldP?.modalTotal || 0)},- (${terbilang(oldP?.modalTotal || 0)} rupiah) menjadi Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah).`);
    }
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

// ── Keputusan per agenda (narasi contoh akta) ─────────────────────────────
function keputusanBlocks(data: PerubahanCVData): Block[] {
  const blocks: Block[] = [];
  const oldP = (data.oldData || {}) as CVProfile;
  const newP = perubahanToCvProfile(data);
  const cleanName = cleanCompanyName(newP.namaCV || '').toUpperCase();
  const p = (text: string, bold = false): Block => ({ type: 'p', runs: [{ text, bold }] });
  let rom = 0;
  const roman = (n: number) => ['I','II','III','IV','V','VI'][n - 1] || String(n);

  if (data.agenda?.nama) {
    blocks.push(p(`Menyetujui dan memutuskan untuk mengubah nama perseroan yang semula CV. ${cleanCompanyName(oldP.namaCV || '').toUpperCase()} menjadi CV. ${cleanName}.`));
  }
  if (data.agenda?.kedudukan) {
    blocks.push(p(`${roman(++rom)}. Pasal ${data.pasalKedudukan || '1'} dari Anggaran Dasar diubah dan untuk selanjutnya harus dibaca sebagai berikut:`));
    blocks.push(p(`Pasal ${data.pasalKedudukan || '1'}`, true));
    blocks.push(p(`Perseroan Komanditer ini bernama CV. ${cleanName} berkedudukan dan berkantor pusat di ${newP.kotaKedudukan || '............................'}, beralamat di ${newP.alamatLengkapCV || '............................'}, dengan cabang-cabang dan/atau perwakilan-perwakilan di tempat-tempat lain yang dianggap perlu oleh para pesero.`));
  }
  if (data.agenda?.kbli) {
    // Pola KBLI sama persis akta RUPS LB: keputusan bernomor, sub 1)
    // bidang bullet huruf besar, sub 2) KBLI bullet tebal + uraian.
    blocks.push(p(`${roman(++rom)}. Pasal ${data.pasalKbli || '2'} dari Anggaran Dasar diubah dan untuk selanjutnya harus dibaca sebagai berikut:`)); blocks.push(p(`Pasal ${data.pasalKbli || '2'}`, true));
    blocks.push({ type: 'sub-numbered', num: '1)', indentLeft: 426, runs: [{ text: 'Maksud dan tujuan Perseroan ialah menjalankan usaha-usaha dalam bidang sebagai berikut:' }] } as Block);
    const bidang: string[] = [];
    for (const item of newP.kbliItems || []) {
      const cat = (item.categoryName || '').trim();
      if (cat && !bidang.some((b) => b.toLowerCase() === cat.toLowerCase())) bidang.push(cat.toUpperCase());
    }
    bidang.forEach((b) => blocks.push({ type: 'list', indentLeft: 709, runs: [{ text: b }] } as Block));
    blocks.push({ type: 'sub-numbered', num: '2)', indentLeft: 426, runs: [{ text: 'Untuk mencapai maksud dan tujuan tersebut di atas, Perseroan dapat melaksanakan kegiatan usaha sebagai berikut:' }] } as Block);
    for (const item of newP.kbliItems || []) {
      const code = item.code || item.id || '';
      const title = (item.name || '').toUpperCase();
      blocks.push({ type: 'list', indentLeft: 709, runs: [{ text: `${code} - ${title};`, bold: true }] } as Block);
      const uraian = (item.uraian || item.description || '').trim();
      if (uraian && uraian.toUpperCase() !== title) {
        const norm = uraian.replace(/\s+-(?=[a-z])/g, '\n- ');
        for (const line of norm.split(/\n+/)) {
          const t = line.trim();
          if (!t) continue;
          if (t.startsWith('-')) blocks.push({ type: 'list', indentLeft: 709, runs: [{ text: t.replace(/^-+\s*/, '') }] } as Block);
          else blocks.push({ type: 'p', indentLeft: 709, runs: [{ text: t }] } as Block);
        }
      }
    }
  }
  if (data.agenda?.pesero || data.agenda?.pengurus || data.agenda?.modal) {
    const d = diffPeseros(oldP.peseros || [], newP.peseros || []);
    const peran = (x: Pesero) => x.role === 'PENGURUS' ? 'Pesero Aktif/Direktur' : 'Pesero Pasif/Komanditer';
    const nama = (x: Pesero) => `${x.salutation || 'Tuan'} ${(x.name || '').toUpperCase()}`;
    if (d.removed.length > 0) {
      const keluar = d.removed.map(nama).join(' dan ');
      const bertahan = (newP.peseros || []).map(nama).join(' dan ');
      blocks.push(p(`${roman(++rom)}. Pasal ${data.pasalPeseroKeluar || '3'} ayat (2), ayat (3), dan ayat (4) dari Anggaran Dasar diubah dan untuk selanjutnya harus dibaca sebagai berikut:`));
      blocks.push(p(`Pasal ${data.pasalPeseroKeluar || '3'}`, true));
      blocks.push({ type: 'numbered', num: 2, indentLeft: 426, runs: [{ text: 'Masing-masing pesero sewaktu-waktu berhak keluar dari Perseroan sesudah memberitahukan kepada pesero lainnya dengan surat tercatat sedikit-dikitnya 3 (tiga) bulan sebelumnya. Dalam hal demikian, maka buku-buku Perseroan harus dengan segera ditutup dan selambat-lambatnya dalam 3 (tiga) bulan harus dibuat neraca dan perhitungan laba rugi guna menetapkan bagian mereka dalam modal Perseroan serta keuntungan/kerugian atas mana pesero yang hendak keluar berhak, kecuali apabila seluruh pesero menyetujui penyelesaian dengan cara lain.' }] } as Block);
      blocks.push({ type: 'numbered', num: 3, indentLeft: 426, runs: [{ text: 'Bagian pesero yang keluar itu harus dibayarkan kepadanya dalam waktu 3 (tiga) bulan setelah neraca dan perhitungan laba rugi tersebut disetujui oleh pesero-pesero, tanpa membayar bunga, kecuali apabila seluruh pesero menyepakati cara dan waktu penyelesaian yang lain.' }] } as Block);
      blocks.push({ type: 'numbered', num: 4, indentLeft: 426, runs: [{ text: 'Apabila semua pesero mufakat untuk menyelesaikannya dengan cara lain, maka buku-buku Perseroan tidak perlu ditutup pada waktu pesero yang dimaksud hendak keluar dari Perseroan.' }] } as Block);
      blocks.push(p(`${roman(++rom)}. Pasal ${data.pasalModal || '4'} ayat (2) dari Anggaran Dasar diubah dan untuk selanjutnya harus dibaca sebagai berikut:`));
      blocks.push(p(`Pasal ${data.pasalModal || '4'} ayat (2)`, true));
      blocks.push({ type: 'numbered', num: 2, indentLeft: 426, runs: [{ text: 'Adapun mengenai bagian dari masing-masing pesero terhadap modal Perseroan ini dengan susunan sebagai berikut:' }] } as Block);
      (newP.peseros || []).forEach((x, i) => blocks.push({ type: 'list', bullet: `${String.fromCharCode(97 + i)}.`, indentLeft: 426, runs: [{ text: `${nama(x)}, sejumlah Rp${formatNumber(x.modalContribution || 0)},- (${terbilang(x.modalContribution || 0)} rupiah);` }] } as Block));
      blocks.push(p(`${roman(++rom)}. Pasal ${data.pasalSusunan || '5'} ayat (1) dari Anggaran Dasar diubah dan untuk selanjutnya harus dibaca sebagai berikut:`)); blocks.push(p(`Pasal ${data.pasalSusunan || '5'} ayat (1)`, true));
      const aktif = (newP.peseros || []).filter((x) => x.role === 'PENGURUS');
      const pasif = (newP.peseros || []).filter((x) => x.role !== 'PENGURUS');
      blocks.push({ type: 'numbered', num: 1, indentLeft: 426, runs: [{ text: `Pesero ${aktif.map(nama).join(' dan ')} tersebut adalah Pesero Aktif yang bertanggung jawab penuh yang memasukkan selain daripada bagiannya dalam modal tersebut juga memberikan tenaga, pikiran, kepandaian, waktu serta relasi-relasinya dalam Perseroan ini, sedang pesero lainnya yaitu ${pasif.map(nama).join(' dan ')} menjadi Pesero Pasif/Komanditer yang bertanggung jawab hanya sampai dengan bagian dalam modal Perseroan yang ditulis kredit atas namanya dalam buku-buku Perseroan.` }] } as Block);
    } else {
      const segs: string[] = [];
      if (d.added.length) segs.push(`pesero yang masuk : ${d.added.map(nama).join('; ')}`);
      blocks.push(p(`Menyetujui dan memutuskan perubahan susunan pesero dan pengurus perseroan${segs.length ? `, yaitu ${segs.join(', dan ')}` : ''}, sehingga susunan pesero perseroan menjadi sebagai berikut :`));
      let counter = 0;
      for (const pesero of newP.peseros || []) {
        const jabatan = jabatanPeseroAkta(pesero, pesero.role === 'PENGURUS' ? counter++ : -1);
        blocks.push({ type: 'list', runs: [{ text: `${nama(pesero)} selaku ${jabatan}${pesero.role === 'PENGURUS' ? ' Perseroan' : ''};` }] });
      }
      if (data.agenda?.modal) {
        blocks.push(p((oldP.modalTotal || 0) === (newP.modalTotal || 0)
          ? `Menyetujui dan memutuskan modal perseroan tetap sebesar Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah), yang diubah adalah komposisi pemasukan masing-masing pesero.`
          : `Menyetujui dan memutuskan untuk mengubah modal perseroan yang semula sebesar Rp. ${formatNumber(oldP.modalTotal || 0)},- (${terbilang(oldP.modalTotal || 0)} rupiah) menjadi sebesar Rp. ${formatNumber(newP.modalTotal || 0)},- (${terbilang(newP.modalTotal || 0)} rupiah).`));
      }
    }
  }
  if (data.agenda?.jangkaWaktu) {
    blocks.push(p(`Menyetujui dan memutuskan untuk mengubah jangka waktu berdirinya perseroan yang semula ${oldP.duration || 'tidak terbatas'} menjadi ${newP.duration || 'tidak terbatas'}.`));
  }
  return blocks;
}

// ── ASSEMBLER ────────────────────────────────────────────────────────────
export function buildPerubahanCVBlocks(data: PerubahanCVData): Block[] {
  const blocks: Block[] = [];
  const newP = perubahanToCvProfile(data);
  const cleanName = cleanCompanyName(newP.namaCV || '').toUpperCase();

  blocks.push(...createPerubahanCvOpening(data));
  blocks.push(...createPerubahanCvPenghadap(data));
  blocks.push(...keputusanBlocks(data));

  blocks.push({
    type: 'p',
    runs: [{
      text: `Anggaran Dasar Perseroan Komanditer CV. ${cleanName} tersebut tetap berlaku sebagaimana terurai dalam Akta Pendirian tertanggal ${data.aktaPendirianTanggal ? formatAktaDate(data.aktaPendirianTanggal) : '............................'}, Nomor ${data.aktaPendirianNomor || '............................'} dibuat di hadapan ${notarisPendirianWording(data)}, sepanjang tidak diubah dengan akta ini.`,
    }],
  });
  blocks.push({
    type: 'p',
    runs: [{
      text: `Dari segala sesuatu yang berkaitan dengan Akta Perubahan ini dan segala akibatnya, penghadap bertanggung jawab atas kebenaran dan keaslian data, dokumen dan keterangan yang disampaikan kepada saya, Notaris sehingga apabila di kemudian hari dibuktikan adalah tidak benar atau palsu, Notaris dibebaskan dari segala tuntutan maupun gugat dalam bentuk apapun, dan penghadap dalam tindakannya tersebut di atas memilih domisili yang tetap dan umum di Pengadilan Negeri ${data.oldData?.kotaKedudukan || newP.kotaKedudukan || '............................'}.`,
    }],
  });
  const penutup = createCvPenutup(newP);
  // Blok tanda tangan notaris: Minuta menjorok, Diberikan lebih menjorok,
  // Notaris di ... dan nama di kanan dengan ruang tanda tangan.
  for (const b of penutup) {
    const text = (b as any).runs?.map((r: any) => r.text).join('') || '';
    if (text.startsWith('Minuta Akta')) (b as any).indentLeft = 567;
    if (text.startsWith('Diberikan sebagai salinan')) (b as any).indentLeft = 1134;
    if (text.startsWith('Notaris di ')) { (b as any).align = 'right-center'; (b as any).indentLeft = 2835; }
    if (text.includes('NUKANTINI PUTRI PARINCHA')) { (b as any).align = 'right-center'; (b as any).indentLeft = 2835; }
  }
  const nameIdx = penutup.findIndex((b) => ((b as any).runs?.map((r: any) => r.text).join('') || '').includes('NUKANTINI PUTRI PARINCHA'));
  if (nameIdx > 0) penutup.splice(nameIdx, 0, { type: 'p', runs: [{ text: '' }], align: 'center' }, { type: 'p', runs: [{ text: '' }], align: 'center' }, { type: 'p', runs: [{ text: '' }], align: 'center' });
  blocks.push(...penutup);
  return blocks;
}

export function perubahanCvTitle(data: PerubahanCVData): string {
  const cleanName = cleanCompanyName(data.namaCV || data.oldData?.namaCV || '').toUpperCase();
  return `Akta_Perubahan_CV_${cleanName.replace(/\s+/g, '_') || 'CV'}.docx`;
}
