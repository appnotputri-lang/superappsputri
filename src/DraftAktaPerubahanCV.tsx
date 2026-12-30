import React, { useState, useMemo, useEffect } from 'react';
import {
  CVProfile,
  Pesero,
  KbliItem,
  PerubahanCVData,
  PerubahanCVAgendaKey,
  PERUBAHAN_CV_AGENDA_KEYS,
  PERUBAHAN_CV_AGENDA_LABELS,
  PERUBAHAN_CV_AGENDA_PASAL,
  emptyPerubahanCVAgenda,
} from '../types';
import { KBLI_DATA } from '../utils/kbliData';
import { loadKbli2025PickerItems } from './lib/kbli2025Picker';
import {
  ChevronDown, ChevronRight, Search,
  Trash2, Plus, Save,
  RefreshCw, Loader2, AlertCircle
} from 'lucide-react';
import { searchShareholderByNIKClient } from './lib/firebase';
import { KbliPickerModal } from './components/modals/KbliPickerModal';
import { KbliCodeListInput } from './components/KbliCodeListInput';
import { formatInputNumber, parseFormattedNumber, formatCurrency } from '../utils/formatters';
import { mapCompanyProfileToCV } from './domain/company/mappers/companyProfileToCV';

const AhuSection = ({ title, children, isOpen = true }: { title: string; children: React.ReactNode; isOpen?: boolean }) => {
  const [open, setOpen] = useState(isOpen);
  return (
    <div className="bg-white border border-slate-200 rounded-sm mb-4 shadow-sm">
      <div
        onClick={() => setOpen(!open)}
        className="bg-[#f5f5f5] px-4 py-2 flex justify-between items-center cursor-pointer border-b border-slate-200 group"
      >
        <h3 className="text-[14px] font-bold text-slate-700 uppercase tracking-tight flex items-center gap-2">
          <span className="w-1.5 h-4 bg-[#3b5998]"></span>
          {title}
        </h3>
        {open ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
      </div>
      {open && <div className="p-5">{children}</div>}
    </div>
  );
};

const AhuLabel = ({ label, required = false }: { label: string; required?: boolean }) => (
  <label className="block text-[12px] font-bold text-slate-600 mb-1 uppercase tracking-tight">
    {label} {required && <span className="text-red-500">*</span>}
  </label>
);

const AhuInput = ({ className = "", ...props }: React.InputHTMLAttributes<HTMLInputElement>) => (
  <input
    {...props}
    className={`w-full border border-[#ccc] rounded-sm px-3 py-1.5 text-[13px] outline-none focus:border-[#66afe9] focus:shadow-[inset_0_1px_1px_rgba(0,0,0,.075),0_0_8px_rgba(102,175,233,.6)] transition-all bg-white text-slate-800 ${className}`}
  />
);

const AhuSelect = ({ children, className = "", ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <select
    {...props}
    className={`w-full border border-[#ccc] rounded-sm px-3 py-1.5 text-[13px] outline-none focus:border-[#66afe9] focus:shadow-[inset_0_1px_1px_rgba(0,0,0,.075),0_0_8px_rgba(102,175,233,.6)] transition-all bg-white text-slate-800 appearance-none ${className}`}
  >
    {children}
  </select>
);

// Kotak data lama (read-only) di tiap seksi agenda.
const OldDataBox = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="bg-slate-50 border border-slate-200 rounded-sm p-3 mb-4">
    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">{title}</div>
    <div className="text-[13px] text-slate-700 space-y-1">{children}</div>
  </div>
);

export function validatePerubahanCV(data: PerubahanCVData): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  const agenda = data.agenda || emptyPerubahanCVAgenda();

  if (!PERUBAHAN_CV_AGENDA_KEYS.some((k) => agenda[k])) {
    errors.push('Pilih minimal 1 agenda perubahan.');
  }
  if (!data.aktaPendirianNomor || !String(data.aktaPendirianNomor).trim()) {
    errors.push('Nomor akta pendirian asal belum diisi (diperlukan sebagai rujukan di pembukaan akta perubahan).');
  }
  if (!data.aktaPendirianTanggal) {
    errors.push('Tanggal akta pendirian asal belum diisi.');
  }
  if (!data.tanggal) {
    errors.push('Tanggal akta perubahan belum diisi.');
  }

  if (!data.namaCV || !data.namaCV.trim()) {
    errors.push('Nama CV belum terisi.');
  }
  if (agenda.nama && (!data.namaCV || !data.namaCV.trim())) {
    errors.push('Nama CV baru belum diisi.');
  }
  if (agenda.kedudukan) {
    if (!data.kotaKedudukan || !data.kotaKedudukan.trim()) errors.push('Kota/Kabupaten kedudukan baru belum diisi.');
    if (!data.alamatLengkapCV || !data.alamatLengkapCV.trim()) errors.push('Alamat lengkap baru belum diisi.');
  }
  if (agenda.kbli && (!data.kbliItems || data.kbliItems.length < 1)) {
    errors.push('Minimal harus memilih 1 KBLI baru.');
  }
  if (agenda.pesero || agenda.pengurus) {
    const peseros = data.peseros || [];
    if (peseros.length < 2) errors.push('Jumlah Pesero minimal 2 orang (1 Pengurus dan 1 Komanditer).');
    if (peseros.filter((p) => p.role === 'PENGURUS').length < 1) errors.push('Minimal harus terdapat 1 Pesero Pengurus.');
    if (peseros.filter((p) => p.role === 'KOMANDITER').length < 1) errors.push('Minimal harus terdapat 1 Pesero Komanditer.');
    peseros.forEach((p, idx) => {
      if (!p.name || !p.name.trim()) errors.push(`Pesero #${idx + 1} belum mengisi Nama Lengkap.`);
    });
  }
  if (agenda.modal && !Number.isFinite(Number(data.modalTotal))) {
    errors.push('Modal total baru belum diisi dengan benar.');
  }
  if (agenda.jangkaWaktu && (!data.duration || !String(data.duration).trim())) {
    errors.push('Jangka waktu berdirinya yang baru belum diisi.');
  }

  return { isValid: errors.length === 0, errors };
}

export interface DraftAktaPerubahanCVProps {
  initialData?: PerubahanCVData | any | null;
  activeProjectContext?: string | null;
  projectName?: string | null;
  onSave?: (data: PerubahanCVData) => void;
  onCancel?: () => void;
  onDelete?: (id: string) => void;
  isSaving?: boolean;
  isSyncing?: boolean;
  onSync?: (data: PerubahanCVData) => void;
  onChange?: (data: PerubahanCVData) => void;
  autoSaveIndicator?: React.ReactNode;
}

export default function DraftAktaPerubahanCV({
  initialData,
  projectName,
  onSave,
  onCancel,
  onDelete,
  isSaving = false,
  isSyncing = false,
  onSync,
  onChange,
  autoSaveIndicator
}: DraftAktaPerubahanCVProps) {
  const [data, setData] = useState<PerubahanCVData>(() => {
    // Nama CV dari judul proyek sebagai cadangan terakhir (draft lama yang
    // tersimpan dengan nama kosong karena preset proyek bentuknya PT).
    const namaDariProyek = (projectName || '')
      .split(/\s[—-]\s/)
      .pop()
      ?.replace(/^(CV\.?|PT\.?)\s*/i, '')
      .trim()
      .toUpperCase() || '';
    if (initialData && (initialData as any).jobType === 'perubahan_cv' && (initialData as any).oldData) {
      const d = initialData as PerubahanCVData;
      const namaCV = d.namaCV || d.oldData?.namaCV || namaDariProyek;
      return {
        ...d,
        namaCV,
        agenda: { ...emptyPerubahanCVAgenda(), ...(d.agenda || {}) },
        oldData: { ...d.oldData, namaCV: d.oldData?.namaCV || namaCV },
        peseros: d.peseros || [],
        kbliItems: d.kbliItems || [],
      };
    }
    const oldData = mapCompanyProfileToCV(initialData || {});
    if (!oldData.namaCV && namaDariProyek) oldData.namaCV = namaDariProyek;
    return {
      ...oldData,
      jobType: 'perubahan_cv',
      agenda: emptyPerubahanCVAgenda(),
      oldData,
      // Rujukan akta pendirian asal hanya dari field riwayat pendirian,
      // BUKAN nomorAkta/tanggal preset (itu nomor/tanggal akta perubahan).
      aktaPendirianNomor: (initialData as any)?.establishmentDeedNumber || '',
      aktaPendirianTanggal: (initialData as any)?.establishmentDeedDate || '',
      aktaPendirianNotaris: (initialData as any)?.establishmentNotary || '',
      nomorAkta: '',
      tanggal: new Date().toISOString().split('T')[0],
      waktu: '10:30 WIB',
      documentStatus: 'DRAFTING',
    } as PerubahanCVData;
  });

  const [showValidationAlert, setShowValidationAlert] = useState(false);
  const [editingPeseroId, setEditingPeseroId] = useState<string | null>(null);

  // Sync state changes upward if onChange provided
  useEffect(() => {
    if (onChange) {
      onChange(data);
    }
  }, [data]);

  const validation = useMemo(() => validatePerubahanCV(data), [data]);
  const agenda = data.agenda || emptyPerubahanCVAgenda();
  const oldData: CVProfile = data.oldData || ({} as CVProfile);

  const pengurusCount = useMemo(() => (data.peseros || []).filter(p => p.role === 'PENGURUS').length, [data.peseros]);
  const komanditerCount = useMemo(() => (data.peseros || []).filter(p => p.role === 'KOMANDITER').length, [data.peseros]);

  // Update bidang baru + otomatis centang agenda terkait.
  const updateNew = (patch: Partial<PerubahanCVData>, agendaKey?: PerubahanCVAgendaKey) => {
    setData(prev => ({
      ...prev,
      ...patch,
      agenda: agendaKey ? { ...prev.agenda, [agendaKey]: true } : prev.agenda,
    }));
  };

  const toggleAgenda = (key: PerubahanCVAgendaKey) => {
    setData(prev => ({
      ...prev,
      agenda: { ...prev.agenda, [key]: !prev.agenda?.[key] },
    }));
  };

  // KBLI Search (data baru 1.559 kode, fallback data lama selama fetch).
  const [kbliPickerItems, setKbliPickerItems] = useState<KbliItem[]>(KBLI_DATA);
  useEffect(() => {
    let alive = true;
    loadKbli2025PickerItems().then((items) => {
      if (alive) setKbliPickerItems(items);
    });
    return () => {
      alive = false;
    };
  }, []);
  const handleAddKbliBatch = (items: KbliItem[]) => {
    const fresh = items.filter(item => !(data.kbliItems || []).some(k => k.code === item.code));
    if (fresh.length === 0) return;
    updateNew({ kbliItems: [...(data.kbliItems || []), ...fresh] }, 'kbli');
  };

  const handleRemoveKbli = (code: string) => {
    updateNew({ kbliItems: (data.kbliItems || []).filter(k => k.code !== code) }, 'kbli');
  };

  // Pesero Handlers (data baru)
  const handleAddPesero = () => {
    const newPesero: Pesero = {
      id: crypto.randomUUID(),
      salutation: 'Tuan',
      name: '',
      nik: '',
      role: (data.peseros || []).filter(p => p.role === 'KOMANDITER').length === 0 ? 'KOMANDITER' : 'PENGURUS',
      modalContribution: 0,
      birthCity: '',
      birthDate: '',
      nationality: 'WNI',
      nationalityType: 'WNI',
      occupation: '',
      address: ''
    };
    updateNew({ peseros: [...(data.peseros || []), newPesero] }, 'pesero');
    setEditingPeseroId(newPesero.id || null);
  };

  const handleUpdatePesero = (id: string, updates: Partial<Pesero>, agendaKey: PerubahanCVAgendaKey = 'pesero') => {
    setData(prev => ({
      ...prev,
      peseros: (prev.peseros || []).map(p => p.id === id ? { ...p, ...updates } : p),
      agenda: { ...prev.agenda, [agendaKey]: true },
    }));
  };

  const handleRemovePesero = (id: string) => {
    if ((data.peseros || []).length <= 2) {
      alert('CV wajib memiliki minimal 2 Pesero.');
      return;
    }
    updateNew({ peseros: (data.peseros || []).filter(p => p.id !== id) }, 'pesero');
    if (editingPeseroId === id) setEditingPeseroId(null);
  };

  const handleSearchNik = async (peseroId: string, nik: string) => {
    if (!nik || nik.trim().length !== 16) return;
    try {
      const found = await searchShareholderByNIKClient(nik.trim());
      if (found) {
        let addrStr = '';
        if (typeof found.address === 'string') {
          addrStr = found.address;
        } else if (found.address && typeof found.address === 'object') {
          const a = found.address;
          addrStr = `${a.fullAddress || ''} RT ${a.rt || '000'} RW ${a.rw || '000'}, Kel. ${a.kelurahan || ''}, Kec. ${a.kecamatan || ''}, ${a.city || ''}, ${a.province || ''}`;
        }
        handleUpdatePesero(peseroId, {
          personId: found.personId,
          name: (found.name || '').toUpperCase(),
          salutation: found.salutation || 'Tuan',
          birthCity: found.birthCity || '',
          birthDate: found.birthDate || '',
          nationality: found.nationality || 'WNI',
          nationalityType: found.nationalityType || 'WNI',
          occupation: found.occupation || '',
          address: addrStr
        });
        alert(found.personId ? '✅ Data Pesero terhubung dari Master Database Orang!' : '✅ Data Pesero berhasil ditemukan dari database!');
      } else {
        alert('Data NIK tidak ditemukan di database.');
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleSaveData = () => {
    if (!validation.isValid) {
      setShowValidationAlert(true);
      alert(`Gagal menyimpan. Terdapat ${validation.errors.length} kesalahan validasi.`);
      return;
    }
    setShowValidationAlert(false);
    if (onSave) onSave(data);
  };

  const handleSyncAction = () => {
    if (!validation.isValid) {
      setShowValidationAlert(true);
      alert(`Gagal sinkronisasi. Terdapat ${validation.errors.length} kesalahan validasi.`);
      return;
    }
    setShowValidationAlert(false);
    if (onSync) onSync(data);
  };

  const checkedCount = PERUBAHAN_CV_AGENDA_KEYS.filter((k) => agenda[k]).length;

  return (
    <div className="bg-[#e9eef2] min-h-[100dvh] p-4 sm:p-6 font-sans">
      <div className="w-[94%] xl:w-[92%] max-w-none mx-auto space-y-4">

        {/* Top Header & Actions Bar */}
        <div className="bg-white border border-slate-200 rounded-sm p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="bg-teal-600 text-white text-[10px] font-bold px-2 py-0.5 rounded tracking-wider uppercase">
                DRAFT AKTA PERUBAHAN CV
              </span>
              {projectName && (
                <span className="bg-slate-100 text-slate-700 text-[11px] font-semibold px-2.5 py-0.5 rounded border border-slate-200">
                  Proyek: {projectName}
                </span>
              )}
            </div>
            <h1 className="text-lg font-bold text-slate-800 mt-1 uppercase tracking-tight">
              DRAFT AKTA PERUBAHAN CV {data.namaCV ? `- CV. ${data.namaCV.toUpperCase()}` : ''}
            </h1>
            <p className="text-[12px] text-slate-500 mt-0.5">
              {checkedCount === 0
                ? 'Pilih agenda perubahan di bawah ini, lalu isi data barunya. Data lama diambil dari profil klien / akta pendirian.'
                : `${checkedCount} agenda dipilih: ${PERUBAHAN_CV_AGENDA_KEYS.filter((k) => agenda[k]).map((k) => PERUBAHAN_CV_AGENDA_LABELS[k]).join(', ')}.`}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {autoSaveIndicator}

            {onDelete && data.id && (
              <button
                type="button"
                onClick={() => onDelete(data.id as string)}
                className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 text-[12px] font-bold rounded-sm border border-red-200 transition-colors flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus
              </button>
            )}

            {onSave && (
              <button
                type="button"
                onClick={handleSaveData}
                disabled={isSaving}
                className="px-4 py-1.5 bg-[#3b5998] hover:bg-[#2d4373] text-white text-[12px] font-bold rounded-sm transition-colors flex items-center gap-1.5 shadow-xs disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Simpan Data
              </button>
            )}
          </div>
        </div>

        {/* Validation Status Banner */}
        {(!validation.isValid || showValidationAlert) && (
          <div className="bg-amber-50 border border-amber-300 rounded-sm p-4 text-slate-800 shadow-xs">
            <div className="flex items-center gap-2 font-bold text-amber-900 text-[13px] mb-1">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>PERHATIAN: Syarat Validasi Akta Perubahan CV Belum Terpenuhi ({validation.errors.length} Catatan)</span>
            </div>
            <ul className="list-disc pl-5 text-[12px] text-amber-800 space-y-0.5">
              {validation.errors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 0. AGENDA PERUBAHAN */}
        <AhuSection title="0. Agenda Perubahan">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {PERUBAHAN_CV_AGENDA_KEYS.map((key) => (
              <label key={key} className={`flex items-start gap-3 p-3 border rounded-sm cursor-pointer transition-colors ${agenda[key] ? 'border-blue-400 bg-blue-50/50' : 'border-slate-200 hover:bg-slate-50'}`}>
                <input
                  type="checkbox"
                  checked={Boolean(agenda[key])}
                  onChange={() => toggleAgenda(key)}
                  className="w-4 h-4 mt-0.5 rounded border-slate-300 text-[#3b5998] focus:ring-[#3b5998]"
                />
                <span>
                  <span className="block text-[13px] font-bold text-slate-800">{PERUBAHAN_CV_AGENDA_LABELS[key]}</span>
                  <span className="block text-[11px] text-slate-500">
                    Mengubah {PERUBAHAN_CV_AGENDA_PASAL[key].map((p) => `Pasal ${p}`).join(' & ')} anggaran dasar
                  </span>
                </span>
              </label>
            ))}
          </div>
        </AhuSection>

        {/* 1. AKTA PENDIRIAN ASAL */}
        <AhuSection title="1. Akta Pendirian Asal (Rujukan)">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <AhuLabel label="Nomor Akta Pendirian" required />
              <AhuInput
                value={data.aktaPendirianNomor || ''}
                onChange={(e) => updateNew({ aktaPendirianNomor: e.target.value })}
                placeholder="Contoh: 02"
              />
            </div>
            <div>
              <AhuLabel label="Tanggal Akta Pendirian" required />
              <AhuInput
                type="date"
                value={data.aktaPendirianTanggal || ''}
                onChange={(e) => updateNew({ aktaPendirianTanggal: e.target.value })}
              />
            </div>
            <div>
              <AhuLabel label="Notaris Akta Pendirian" />
              <AhuInput
                value={data.aktaPendirianNotaris || ''}
                onChange={(e) => updateNew({ aktaPendirianNotaris: e.target.value })}
                placeholder="Nama notaris pembuat akta pendirian"
              />
            </div>
            <div>
              <AhuLabel label="Gelar Notaris Akta Pendirian" />
              <AhuInput
                value={data.aktaPendirianNotarisTitle || ''}
                onChange={(e) => updateNew({ aktaPendirianNotarisTitle: e.target.value })}
                placeholder="Contoh: Sarjana Hukum, Magister Kenotariatan"
              />
            </div>
            <div>
              <AhuLabel label="Kedudukan Notaris Akta Pendirian" />
              <AhuInput
                value={data.aktaPendirianNotarisDomicile || ''}
                onChange={(e) => updateNew({ aktaPendirianNotarisDomicile: e.target.value })}
                placeholder="Contoh: Kabupaten Subang"
              />
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Akta pendirian asal disebut di pembukaan akta perubahan. Bila CV ini didirikan di kantor ini, nomor dan tanggalnya biasanya sudah terisi dari data proyek.
          </p>
          <p className="mt-4 mb-2 text-[12px] font-bold text-slate-700">
            Riwayat Perseroan (untuk Notulen Rapat)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <AhuLabel label="Pengadilan Negeri (Kota)" />
              <AhuInput
                value={data.pendaftaranPnKota || ''}
                onChange={(e) => updateNew({ pendaftaranPnKota: e.target.value })}
                placeholder="Contoh: Kota Tangerang"
              />
            </div>
            <div>
              <AhuLabel label="Tanggal Pendaftaran PN" />
              <AhuInput
                type="date"
                value={data.pendaftaranPnTanggal || ''}
                onChange={(e) => updateNew({ pendaftaranPnTanggal: e.target.value })}
              />
            </div>
            <div>
              <AhuLabel label="Nomor Pendaftaran PN" />
              <AhuInput
                value={data.pendaftaranPnNomor || ''}
                onChange={(e) => updateNew({ pendaftaranPnNomor: e.target.value })}
                placeholder="Contoh: HT.01.04.1089/2014/PN.TNG"
              />
            </div>
            <div>
              <AhuLabel label="No. Surat Keterangan Pencatatan Pendaftaran SABH" />
              <AhuInput
                value={data.sabhPencatatanNomor || ''}
                onChange={(e) => updateNew({ sabhPencatatanNomor: e.target.value })}
                placeholder="Contoh: AHU-0058103-AH.01.15 Tahun 2020"
              />
            </div>
            <div>
              <AhuLabel label="Nomor Akta Perubahan Terakhir" />
              <AhuInput
                value={data.aktaPerubahanTerakhirNomor || ''}
                onChange={(e) => updateNew({ aktaPerubahanTerakhirNomor: e.target.value })}
                placeholder="Contoh: 04"
              />
            </div>
            <div>
              <AhuLabel label="Tanggal Akta Perubahan Terakhir" />
              <AhuInput
                type="date"
                value={data.aktaPerubahanTerakhirTanggal || ''}
                onChange={(e) => updateNew({ aktaPerubahanTerakhirTanggal: e.target.value })}
              />
            </div>
            <div>
              <AhuLabel label="Notaris Akta Perubahan Terakhir" />
              <AhuInput
                value={data.aktaPerubahanTerakhirNotaris || ''}
                onChange={(e) => updateNew({ aktaPerubahanTerakhirNotaris: e.target.value })}
                placeholder="Contoh: ABDUL AZIZ, SH, Notaris di Jakarta"
              />
            </div>
            <div>
              <AhuLabel label="No. Surat Keterangan Pendaftaran Perubahan SABH" />
              <AhuInput
                value={data.sabhPerubahanNomor || ''}
                onChange={(e) => updateNew({ sabhPerubahanNomor: e.target.value })}
                placeholder="Contoh: AHU-0038708-AH.01.16 Tahun 2020"
              />
            </div>
            <div>
              <AhuLabel label="Tanggal SABH Perubahan" />
              <AhuInput
                type="date"
                value={data.sabhPerubahanTanggal || ''}
                onChange={(e) => updateNew({ sabhPerubahanTanggal: e.target.value })}
              />
            </div>
            <div>
              <AhuLabel label="Tanggal Rapat" />
              <AhuInput
                type="date"
                value={data.rapatTanggal || ''}
                onChange={(e) => updateNew({ rapatTanggal: e.target.value })}
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(data.garisDraft)}
                  onChange={(e) => updateNew({ garisDraft: e.target.checked })}
                  className="h-4 w-4 accent-blue-600"
                />
                Garis draft akta (pinggir, atas, bawah)
              </label>
            </div>
            <div>
              <AhuLabel label="Jam Rapat" />
              <AhuInput
                type="time"
                value={(data.rapatWaktu || '').replace(' WIB', '')}
                onChange={(e) => updateNew({ rapatWaktu: e.target.value ? `${e.target.value} WIB` : '' })}
              />
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Riwayat ini disebut di bagian I. Rapat pada Notulen Rapat CV yang dibuat otomatis saat simpan. Kolom yang dikosongkan tidak akan disebut di notulen.
          </p>
        </AhuSection>

        {/* 2. INFORMASI AKTA PERUBAHAN */}
        <AhuSection title="2. Informasi Akta Perubahan">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <AhuLabel label="Nomor Akta Perubahan" />
              <AhuInput
                value={data.nomorAkta || ''}
                onChange={(e) => updateNew({ nomorAkta: e.target.value })}
                placeholder="Contoh: 15"
              />
              {onSync && (
                <button
                  type="button"
                  onClick={handleSyncAction}
                  disabled={isSyncing || !data.nomorAkta?.trim()}
                  className="mt-2 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-[12px] font-bold rounded-sm transition-colors flex items-center gap-1.5 disabled:opacity-50"
                  title={data.nomorAkta?.trim() ? 'Simpan data ke Buku Akta' : 'Isi Nomor Akta terlebih dahulu'}
                >
                  {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Simpan ke Buku Akta
                </button>
              )}
            </div>
            <div>
              <AhuLabel label="Tanggal Akta" required />
              <AhuInput
                type="date"
                value={data.tanggal || ''}
                onChange={(e) => updateNew({ tanggal: e.target.value })}
              />
            </div>
            <div>
              <AhuLabel label="Waktu / Jam" />
              <AhuInput
                value={data.waktu || ''}
                onChange={(e) => updateNew({ waktu: e.target.value })}
                placeholder="10:30 WIB"
              />
            </div>
            <div>
              <AhuLabel label="Nama CV (tanpa awalan CV)" required />
              <AhuInput
                value={data.namaCV || ''}
                onChange={(e) => updateNew({ namaCV: e.target.value.toUpperCase() })}
                placeholder="Contoh: AGUNG JAYA SEJAHTERA"
              />
            </div>
          </div>
        </AhuSection>

        {/* 3. NAMA CV */}
        {agenda.nama && (
          <AhuSection title="3. Perubahan Nama CV — Pasal 1">
            <OldDataBox title="Nama CV Lama">
              <div className="font-bold">CV. {(oldData.namaCV || '').toUpperCase() || '-'}</div>
            </OldDataBox>
            <div>
              <AhuLabel label="Nama CV Baru (tanpa awalan CV)" required />
              <AhuInput
                value={data.namaCV || ''}
                onChange={(e) => updateNew({ namaCV: e.target.value.toUpperCase() }, 'nama')}
                placeholder="Contoh: GEPREK BENSU"
              />
            </div>
          </AhuSection>
        )}

        {/* 4. KEDUDUKAN & ALAMAT */}
        {agenda.kedudukan && (
          <AhuSection title="4. Perubahan Tempat Kedudukan & Alamat — Pasal 1">
            <OldDataBox title="Kedudukan & Alamat Lama">
              <div><span className="font-semibold">Kedudukan:</span> {oldData.kotaKedudukan || '-'}</div>
              <div><span className="font-semibold">Alamat:</span> {oldData.alamatLengkapCV || '-'}</div>
            </OldDataBox>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <AhuLabel label="Kota / Kabupaten Kedudukan Baru" required />
                <AhuInput
                  value={data.kotaKedudukan || ''}
                  onChange={(e) => updateNew({ kotaKedudukan: e.target.value }, 'kedudukan')}
                  placeholder="Contoh: Kota Bandung"
                />
              </div>
              <div>
                <AhuLabel label="Alamat Lengkap Baru" required />
                <AhuInput
                  value={data.alamatLengkapCV || ''}
                  onChange={(e) => updateNew({ alamatLengkapCV: e.target.value }, 'kedudukan')}
                  placeholder="Jalan, nomor, RT/RW, kelurahan, kecamatan"
                />
              </div>
            </div>
          </AhuSection>
        )}

        {/* 5. KBLI */}
        {agenda.kbli && (
          <AhuSection title="5. Perubahan Maksud & Tujuan (KBLI) — Pasal 3">
            <OldDataBox title="KBLI Lama">
              {(oldData.kbliItems || []).length === 0 ? (
                <div className="italic text-slate-400">Belum ada KBLI tercatat.</div>
              ) : (
                <ul className="list-disc pl-5 space-y-0.5">
                  {(oldData.kbliItems || []).map((k) => (
                    <li key={k.code}><span className="font-mono font-bold">{k.code}</span> — {(k.name || '').toUpperCase()}</li>
                  ))}
                </ul>
              )}
            </OldDataBox>
            <div>
              <KbliPickerModal
                title="TAMBAH DATA KBLI (PERUBAHAN CV)"
                pickerItems={kbliPickerItems}
                selectedCodes={(data.kbliItems || []).map(k => k.code)}
                onAdd={handleAddKbliBatch}
              />
                <KbliCodeListInput items={data.kbliItems || []} onChange={(items) => updateNew({ kbliItems: items }, 'kbli')} />
              <p className="mt-2 text-[11px] text-slate-500">Klik Tambah Data untuk mencari dan memilih KBLI baru.</p>
            </div>
            <div className="mt-4">
              <div className="text-[12px] font-bold text-slate-600 mb-2 uppercase">
                Daftar KBLI Baru ({(data.kbliItems || []).length})
                <span className="text-[11px] text-red-500 font-bold"> * Minimal 1 KBLI</span>
              </div>
              {(data.kbliItems || []).length === 0 ? (
                <div className="text-center py-6 text-slate-400 italic text-[13px] border border-dashed border-slate-300 rounded-sm">
                  Belum ada KBLI baru. Klik tombol Tambah Data di atas untuk menambahkan KBLI.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-sm overflow-hidden">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="bg-[#fcfcfc] border-b border-slate-200">
                        <th className="px-3 py-2 font-bold text-slate-700 w-24">Kode</th>
                        <th className="px-3 py-2 font-bold text-slate-700">Judul KBLI</th>
                        <th className="px-3 py-2 font-bold text-slate-700 w-16 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {(data.kbliItems || []).map((k) => (
                        <tr key={k.code}>
                          <td className="px-3 py-2 font-mono font-semibold">{k.code}</td>
                          <td className="px-3 py-2 font-bold text-slate-800">{k.name}</td>
                          <td className="px-3 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveKbli(k.code)}
                              className="p-1 hover:bg-red-50 text-slate-400 hover:text-red-500 rounded"
                              title="Hapus KBLI"
                            >
                              <Trash2 className="w-4 h-4 mx-auto" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </AhuSection>
        )}

        {/* 6. PESERO & PENGURUS */}
        {(agenda.pesero || agenda.pengurus) && (
          <AhuSection title="6. Pesero & Susunan Pengurus — Pasal 5 & 6">
            <OldDataBox title="Susunan Pesero Lama">
              {(oldData.peseros || []).length === 0 ? (
                <div className="italic text-slate-400">Belum ada data pesero lama.</div>
              ) : (
                <ul className="list-disc pl-5 space-y-0.5">
                  {(oldData.peseros || []).map((p) => (
                    <li key={p.id}>
                      <span className="font-bold">{p.salutation} {(p.name || '').toUpperCase()}</span>
                      {' '}— {p.role === 'PENGURUS' ? 'Pesero Pengurus' : 'Pesero Komanditer'}
                      {' '}({formatCurrency(p.modalContribution || 0)})
                    </li>
                  ))}
                </ul>
              )}
            </OldDataBox>

            <div className="flex flex-wrap items-center justify-between bg-slate-50 border border-slate-200 p-3 rounded-sm gap-2 mb-3">
              <div className="flex items-center gap-3 text-[12px]">
                <span className="font-bold text-slate-800">Status Pesero Baru:</span>
                <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${pengurusCount >= 1 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                  Pengurus: {pengurusCount} (Min 1)
                </span>
                <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${komanditerCount >= 1 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                  Komanditer: {komanditerCount} (Min 1)
                </span>
                <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${(data.peseros || []).length >= 2 ? 'bg-blue-100 text-blue-800' : 'bg-red-100 text-red-800'}`}>
                  Total Pesero: {(data.peseros || []).length} (Min 2)
                </span>
              </div>
              <button
                type="button"
                onClick={handleAddPesero}
                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[12px] rounded-sm flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Tambah Pesero Baru
              </button>
            </div>

            <div className="space-y-3">
              {(data.peseros || []).map((pesero, idx) => {
                const isExpanded = editingPeseroId === pesero.id;
                return (
                  <div key={pesero.id || idx} className="border border-slate-300 rounded-sm bg-white overflow-hidden shadow-xs">
                    <div
                      onClick={() => setEditingPeseroId(isExpanded ? null : (pesero.id || null))}
                      className="bg-slate-100 px-4 py-2.5 flex items-center justify-between cursor-pointer border-b border-slate-200 hover:bg-slate-200 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-6 h-6 rounded-full bg-slate-800 text-white font-bold text-[11px] flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <div>
                          <span className="font-bold text-[13px] text-slate-800 uppercase mr-2">
                            {pesero.salutation} {pesero.name || 'NAMA PESERO'}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${pesero.role === 'PENGURUS' ? 'bg-blue-100 text-blue-800' : 'bg-purple-100 text-purple-800'}`}>
                            {pesero.role === 'PENGURUS' ? 'PENGURUS (Komplementer / Direktur)' : 'KOMANDITER (Pesero Pasif)'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-[12px] font-semibold text-slate-600">
                          Setoran: {formatCurrency(pesero.modalContribution || 0)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemovePesero(pesero.id || '');
                          }}
                          className="text-red-500 hover:text-red-700 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        {isExpanded ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="p-4 bg-white grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-slate-200">
                        <div>
                          <AhuLabel label="Sebutan" />
                          <AhuSelect
                            value={pesero.salutation || 'Tuan'}
                            onChange={(e) => handleUpdatePesero(pesero.id || '', { salutation: e.target.value as any })}
                          >
                            <option value="Tuan">Tuan</option>
                            <option value="Nyonya">Nyonya</option>
                            <option value="Nona">Nona</option>
                          </AhuSelect>
                        </div>
                        <div className="md:col-span-2">
                          <AhuLabel label="Nama Lengkap" required />
                          <AhuInput
                            value={pesero.name || ''}
                            onChange={(e) => handleUpdatePesero(pesero.id || '', { name: e.target.value.toUpperCase() })}
                            placeholder="Nama lengkap pesero"
                          />
                        </div>
                        <div>
                          <AhuLabel label="Tempat Lahir" />
                          <AhuInput
                            value={pesero.birthCity || ''}
                            onChange={(e) => handleUpdatePesero(pesero.id || '', { birthCity: e.target.value })}
                          />
                        </div>
                        <div>
                          <AhuLabel label="Tanggal Lahir" />
                          <AhuInput
                            type="date"
                            value={pesero.birthDate || ''}
                            onChange={(e) => handleUpdatePesero(pesero.id || '', { birthDate: e.target.value })}
                          />
                        </div>
                        <div>
                          <AhuLabel label="NIK" />
                          <div className="flex gap-2">
                            <AhuInput
                              value={pesero.nik || ''}
                              onChange={(e) => handleUpdatePesero(pesero.id || '', { nik: e.target.value })}
                              placeholder="16 digit NIK"
                            />
                            <button
                              type="button"
                              onClick={() => handleSearchNik(pesero.id || '', pesero.nik || '')}
                              className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold rounded-sm shrink-0"
                              title="Cari NIK di Database Client"
                            >
                              Cari NIK
                            </button>
                          </div>
                        </div>
                        <div>
                          <AhuLabel label="Pekerjaan" />
                          <AhuInput
                            value={pesero.occupation || ''}
                            onChange={(e) => handleUpdatePesero(pesero.id || '', { occupation: e.target.value })}
                          />
                        </div>
                        <div>
                          <AhuLabel label="Jabatan" required />
                          <AhuSelect
                            value={pesero.jabatan || (pesero.role === 'KOMANDITER' ? 'Persero Komanditer' : 'Direktur')}
                            onChange={(e) => {
                              const jabatan = e.target.value as any;
                              handleUpdatePesero(pesero.id || '', {
                                jabatan,
                                role: jabatan === 'Persero Komanditer' ? 'KOMANDITER' : 'PENGURUS',
                              }, 'pengurus');
                            }}
                          >
                            <option value="Direktur Utama">Direktur Utama</option>
                            <option value="Direktur">Direktur</option>
                            <option value="Wakil Direktur">Wakil Direktur</option>
                            <option value="Persero Komanditer">Persero Komanditer</option>
                          </AhuSelect>
                        </div>
                        <div>
                          <AhuLabel label="Setoran Modal (Rp)" />
                          <AhuInput
                            value={formatInputNumber(pesero.modalContribution || 0)}
                            onChange={(e) => handleUpdatePesero(pesero.id || '', { modalContribution: parseFormattedNumber(e.target.value) })}
                            inputMode="numeric"
                          />
                        </div>
                        <div className="md:col-span-3">
                          <AhuLabel label="Alamat Lengkap" />
                          <AhuInput
                            value={typeof pesero.address === 'string' ? pesero.address : (pesero.address?.fullAddress || '')}
                            onChange={(e) => handleUpdatePesero(pesero.id || '', { address: e.target.value })}
                            placeholder="Jalan, nomor, RT/RW, kelurahan, kecamatan, kota"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </AhuSection>
        )}

        {/* 7. MODAL */}
        {agenda.modal && (
          <AhuSection title="7. Perubahan Modal Perseroan — Pasal 4">
            <OldDataBox title="Modal Lama">
              <div>Rp. {formatCurrency(oldData.modalTotal || 0)}</div>
            </OldDataBox>
            <div>
              <AhuLabel label="Modal Total Baru (Rp)" required />
              <AhuInput
                value={formatInputNumber(data.modalTotal || 0)}
                onChange={(e) => updateNew({ modalTotal: parseFormattedNumber(e.target.value) }, 'modal')}
                inputMode="numeric"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Setoran tiap pesero diatur di seksi Pesero (agenda Pesero / Pengurus). Total setoran pesero sebaiknya sama dengan modal total.
              </p>
            </div>
          </AhuSection>
        )}

        {/* 8. JANGKA WAKTU */}
        {agenda.jangkaWaktu && (
          <AhuSection title="8. Perubahan Jangka Waktu Berdirinya — Pasal 2">
            <OldDataBox title="Jangka Waktu Lama">
              <div>{oldData.duration || 'tidak terbatas'}</div>
            </OldDataBox>
            <div>
              <AhuLabel label="Jangka Waktu Baru" required />
              <AhuInput
                value={data.duration || ''}
                onChange={(e) => updateNew({ duration: e.target.value }, 'jangkaWaktu')}
                placeholder="Contoh: tidak terbatas"
              />
            </div>
          </AhuSection>
        )}

        {/* PEMETAAN PASAL */}
        <AhuSection title="Pemetaan Pasal Anggaran Dasar">
          <p className="text-xs text-slate-500 mb-3">Nomor pasal mengikuti Anggaran Dasar akta pendirian klien. Akta dan notulen membaca dari sini.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {([
              ['pasalKedudukan', 'Pasal Nama & Kedudukan', 'Contoh: 1'],
              ['pasalKbli', 'Pasal Maksud Tujuan / KBLI', 'Contoh: 2'],
              ['pasalPeseroKeluar', 'Pasal Pesero Keluar', 'Contoh: 3'],
              ['pasalModal', 'Pasal Modal', 'Contoh: 4'],
              ['pasalSusunan', 'Pasal Susunan Pesero & Pengurus', 'Contoh: 5'],
            ] as const).map(([field, label, ph]) => (
              <div key={field}>
                <AhuLabel label={label} />
                <AhuInput value={(data as any)[field] || ''} onChange={(e) => updateNew({ [field]: e.target.value } as any)} placeholder={ph} />
              </div>
            ))}
          </div>
        </AhuSection>

        {/* 10. PESERTA RAPAT UNDANGAN */}
        <AhuSection title="10. Peserta Rapat Undangan">
          <p className="text-xs text-slate-500 mb-3">Centang pesero yang turut hadir dalam Rapat sebagai undangan (misalnya pesero baru yang belum menjadi pesero saat Rapat). Undangan tampil di Peserta Rapat dan Daftar Hadir notulen.</p>
          <div className="space-y-2">
            {(data.peseros || []).map((p) => {
              const checked = (data.undanganPeseroIds || []).includes(p.id);
              return (
                <label key={p.id} className="flex items-center gap-2 text-sm text-slate-800 font-semibold cursor-pointer select-none">
                  <input type="checkbox" checked={checked} className="w-4 h-4" onChange={(e) => updateNew({ undanganPeseroIds: e.target.checked ? [...(data.undanganPeseroIds || []), p.id] : (data.undanganPeseroIds || []).filter((id) => id !== p.id) })} />
                  <span>{p.salutation} {(p.name || '').toUpperCase()} - hadir sebagai undangan</span>
                </label>
              );
            })}
          </div>
        </AhuSection>

        {/* 9. KUASA MENGHADAP */}
        <AhuSection title="9. Kuasa Menghadap">
          <div className="space-y-4">
            <div>
              <AhuLabel label="Pemberian Kuasa Menghadap" required />
              <div className="flex flex-wrap gap-4 mt-1">
                <label className="flex items-center gap-2 text-sm text-slate-800 font-semibold cursor-pointer select-none">
                  <input type="radio" checked={data.kuasaMenghadapType !== 'MANUAL'} onChange={() => updateNew({ kuasaMenghadapType: 'EXISTING' })} className="w-4 h-4" />
                  <span>Pilih dari Para Pesero</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-800 font-semibold cursor-pointer select-none">
                  <input type="radio" checked={data.kuasaMenghadapType === 'MANUAL'} onChange={() => updateNew({ kuasaMenghadapType: 'MANUAL', kuasaMenghadapManual: data.kuasaMenghadapManual?.name ? data.kuasaMenghadapManual : { id: 'kuasa-manual', salutation: 'Tuan', name: '', birthCity: '', birthDate: '', occupation: '', address: { fullAddress: '' }, nik: '', role: 'PENGURUS', modalContribution: 0 } })} className="w-4 h-4" />
                  <span>Input Manual (Kuasa Khusus)</span>
                </label>
              </div>
            </div>
            {data.kuasaMenghadapType !== 'MANUAL' ? (
              <div>
                <AhuLabel label="Pilih Penerima Kuasa (Pesero Pengurus / Komanditer)" />
                <AhuSelect value={data.kuasaMenghadapPeseroId || ''} onChange={(e) => updateNew({ kuasaMenghadapPeseroId: e.target.value, kuasaMenghadapType: 'EXISTING' })}>
                  <option value="">-- Pesero Pengurus Pertama (bawaan) --</option>
                  {(data.peseros || []).map((p) => (
                    <option key={p.id} value={p.id}>{p.salutation} {(p.name || '').toUpperCase()} - {p.role === 'PENGURUS' ? 'Pesero Pengurus' : 'Pesero Komanditer'}</option>
                  ))}
                </AhuSelect>
                <p className="text-xs text-slate-500 mt-2">Penerima kuasa dipilih dari jajaran pesero untuk menghadap Notaris dan menjadi penghadap Akta Perubahan CV.</p>
              </div>
            ) : (
              <div className="p-4 border border-slate-200 rounded-sm bg-slate-50 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Data Kuasa (Input Manual)</h4>
                  <span className="text-[11px] text-slate-500">Penerima kuasa khusus di luar pesero</span>
                </div>
                {(['salutation','name','birthCity','birthDate','occupation','nik'] as const).map((f) => (
                  <div key={f}>
                    <AhuLabel label={{salutation:'Sapaan',name:'Nama Lengkap',birthCity:'Tempat Lahir',birthDate:'Tanggal Lahir',occupation:'Pekerjaan',nik:'NIK'}[f]} />
                    {f === 'salutation' ? (
                      <AhuSelect value={data.kuasaMenghadapManual?.salutation || 'Tuan'} onChange={(e) => updateNew({ kuasaMenghadapManual: { ...(data.kuasaMenghadapManual as Pesero), salutation: e.target.value as Pesero['salutation'] } })}>
                        <option value="Tuan">Tuan</option><option value="Nyonya">Nyonya</option><option value="Nona">Nona</option>
                      </AhuSelect>
                    ) : (
                      <AhuInput type={f === 'birthDate' ? 'date' : 'text'} value={(data.kuasaMenghadapManual as any)?.[f] || ''} onChange={(e) => updateNew({ kuasaMenghadapManual: { ...(data.kuasaMenghadapManual as Pesero), [f]: e.target.value } })} />
                    )}
                  </div>
                ))}
                <div>
                  <AhuLabel label="Alamat Lengkap" />
                  <AhuInput value={typeof data.kuasaMenghadapManual?.address === 'string' ? data.kuasaMenghadapManual.address : data.kuasaMenghadapManual?.address?.fullAddress || ''} onChange={(e) => updateNew({ kuasaMenghadapManual: { ...(data.kuasaMenghadapManual as Pesero), address: { fullAddress: e.target.value } } })} />
                </div>
              </div>
            )}
          </div>
        </AhuSection>

      </div>
    </div>
  );
}
