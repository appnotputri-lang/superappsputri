import { CVProfile, Pesero, KbliItem } from '../../../../types';

export function mapCompanyProfileToCV(profile: any, prev?: Partial<CVProfile>): CVProfile {
  if (!profile) return (prev as CVProfile) || ({} as CVProfile);

  // Preset proyek bentuknya PT (namaPt/alamatLengkapPT/shareholders), jadi
  // nama CV juga diambil dari namaPt dengan awalan PT/CV dibuang.
  const namaCV = (profile.namaCV || profile.companyName || profile.namaPt || prev?.namaCV || '')
    .replace(/^(CV\.?|PT\.?)\s*/i, '')
    .toUpperCase()
    .trim();
  const kotaKedudukan = profile.kotaKedudukan || profile.domicile || profile.addressDetail?.city || prev?.kotaKedudukan || '';
  const alamatLengkapCV = profile.alamatLengkapCV || profile.alamatLengkapPT || profile.fullAddress || profile.addressDetail?.fullAddress || prev?.alamatLengkapCV || '';
  // Pakai ?? (bukan ||) supaya modal 0 yang sengaja diisi tetap 0 dan tidak
  // diubah jadi default 100jt; default hanya bila tidak diisi sama sekali.
  const rawModalTotal =
    profile.modalTotal ?? profile.totalCapital ?? profile.originalCapitalPaid ?? prev?.modalTotal ?? 100000000;
  const modalTotal = Number.isFinite(Number(rawModalTotal)) ? Number(rawModalTotal) : 100000000;

  const rawPeseros = (profile.peseros !== undefined ? profile.peseros : (profile.peseroList !== undefined ? profile.peseroList : (profile.shareholders !== undefined ? profile.shareholders : prev?.peseros))) || [];
  const peseros: Pesero[] = rawPeseros.map((s: any) => {
    const pos = String(s.managementPosition || s.jabatan || '').toUpperCase();
    const isKomanditer = (s.role === 'KOMANDITER') || pos.includes('KOMANDITER') || pos.includes('KOMISARIS') || (!s.isManagement && !s.role);
    const role: 'PENGURUS' | 'KOMANDITER' = isKomanditer ? 'KOMANDITER' : 'PENGURUS';
    const jabatan: Pesero['jabatan'] = isKomanditer
      ? 'Persero Komanditer'
      : pos.includes('UTAMA')
        ? 'Direktur Utama'
        : pos.includes('WAKIL')
          ? 'Wakil Direktur'
          : pos.includes('DIREKTUR')
            ? 'Direktur'
            : undefined;
    
    let addr = s.address || '';
    if (typeof s.address === 'object' && s.address !== null) {
      addr = {
        fullAddress: s.address.fullAddress || '',
        rt: s.address.rt || '',
        rw: s.address.rw || '',
        kelurahan: s.address.kelurahan || '',
        kecamatan: s.address.kecamatan || '',
        city: s.address.city || '',
        province: s.address.province || '',
      };
    }

    return {
      id: s.id || crypto.randomUUID(),
      salutation: s.salutation || 'Tuan',
      name: (s.name || '').toUpperCase().trim(),
      birthCity: s.birthCity || '',
      birthDate: s.birthDate || '',
      nationality: s.nationality || 'WNI',
      nationalityType: s.nationalityType || 'WNI',
      occupation: s.occupation || '',
      address: addr,
      nik: s.nik || '',
      role,
      jabatan,
      modalContribution: Number(s.modalContribution || s.capitalAmount || s.sharesOwned || 0),
    };
  });

  const rawKblis = (profile.kbliItems !== undefined ? profile.kbliItems : prev?.kbliItems) || [];
  const mappedKblis: KbliItem[] = rawKblis.map((k: any) => ({
    id: k.id || crypto.randomUUID(),
    code: k.code || k.kode || '',
    name: k.name || k.judul || k.title || '',
    description: k.description || k.uraian || '',
    categoryLetter: k.categoryLetter || '',
    categoryName: k.categoryName || '',
    uraian: k.uraian || k.description || '',
  }));

  return {
    id: profile.id || prev?.id,
    updatedAt: profile.updatedAt || prev?.updatedAt || new Date().toISOString(),
    namaCV,
    kotaKedudukan,
    alamatLengkapCV,
    modalTotal,
    peseros,
    nomorAkta: prev?.nomorAkta || profile.nomorAkta || '02',
    tanggal: prev?.tanggal || profile.tanggal || profile.signingDate || new Date().toISOString().split('T')[0],
    waktu: prev?.waktu || profile.waktu || profile.aktaStartTime || '10:30 WIB',
    notarisTempat: prev?.notarisTempat || profile.notarisTempat || profile.notaryDomicile || profile.signingPlace || 'Kabupaten Bandung Barat',
    notaryName: prev?.notaryName || profile.notaryName || 'R.A. NUKANTINI PUTRI PARINCHA, SH., M.Kn.',
    notaryTitle: prev?.notaryTitle || profile.notaryTitle || 'Notaris di Kabupaten Bandung Barat',
    notaryDomicile: prev?.notaryDomicile || profile.notaryDomicile || 'Kabupaten Bandung Barat',
    duration: profile.duration || prev?.duration || 'tidak terbatas',
    kbliItems: mappedKblis,
    mainActivityDescription: profile.mainActivityDescription || prev?.mainActivityDescription,
    TutupBukuTanggal: prev?.TutupBukuTanggal || profile.TutupBukuTanggal || '31 Desember',
    saksi1Nama: prev?.saksi1Nama || profile.saksi1Nama || 'Nendi Suhendi',
    saksi1Lahir: prev?.saksi1Lahir || profile.saksi1Lahir || 'Bandung, 15 Juli 1991',
    saksi1Alamat: prev?.saksi1Alamat || profile.saksi1Alamat || 'Jalan Sukaresmi Nomor 12, Rukun Tetangga 005, Rukun Warga 005, Kecamatan Lembang, Desa Mekarwangi',
    saksi1NIK: prev?.saksi1NIK || profile.saksi1NIK || '3217011507910016',
    saksi2Nama: prev?.saksi2Nama || profile.saksi2Nama || 'Siti Nur Azizah',
    saksi2Lahir: prev?.saksi2Lahir || profile.saksi2Lahir || 'Bandung, 17 Desember 1999',
    saksi2Alamat: prev?.saksi2Alamat || profile.saksi2Alamat || 'Jalan Lembah Pakar Timur II Kampung Sekebuluh, Rukun Tetangga 001, Rukun Warga 004, Kecamatan Cimenyan, Desa Ciburial',
    saksi2NIK: prev?.saksi2NIK || profile.saksi2NIK || '3204065712990001',
    documentStatus: prev?.documentStatus || profile.documentStatus || 'DRAFTING',
  };
}
