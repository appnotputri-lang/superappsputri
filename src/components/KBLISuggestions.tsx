import React, { useState, useEffect } from 'react';
import { PageContainer, PageHeader } from './ui/PageLayout';
import { MobileHeader } from './ui/MobileHeader';
import { Search, Plus, Trash2, Info, LayoutGrid, Printer, FileDown, Loader2, Save, History, Eye, ArrowLeft, Edit, Sparkles } from 'lucide-react';
import kbli2025Data from '../../kbli_2025.json';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth, cleanUndefined } from '../lib/firebase';
import { KbliService } from '../services/KbliService';

interface RuangLingkupSkala {
  risiko: string;
  perizinan: string;
}

interface RuangLingkupSkalaGroup {
  mikro: RuangLingkupSkala;
  kecil: RuangLingkupSkala;
  menengah: RuangLingkupSkala;
  besar: RuangLingkupSkala;
}

interface RuangLingkup {
  deskripsi: string;
  skala: RuangLingkupSkalaGroup;
}

interface DpbScopeData {
  ruangLingkup: string;
  skalaUsaha: string;
  tingkatRisiko: string;
  izin: string;
}

interface KbliItem {
  kode: string;
  judul: string;
  uraian: string;
  ruangLingkup?: RuangLingkup[];
}

interface SelectedKbli extends KbliItem {
  catatan?: string;
  scopes: any[];
}

const RISK_LEVELS = [
  { value: 'Rendah', label: 'Rendah', permit: 'NIB' },
  { value: 'Menengah Rendah', label: 'Menengah Rendah', permit: 'NIB & Sertifikat Standar Self Declare' },
  { value: 'Menengah Tinggi', label: 'Menengah Tinggi', permit: 'NIB & Sertifikat Standar Pemenuhan' },
  { value: 'Tinggi', label: 'Tinggi', permit: 'NIB & Izin' }
];

const getAutoIzin = (tingkatRisiko: string) => {
  const norm = (tingkatRisiko || '').toLowerCase().trim();
  if (norm === 'rendah') return 'NIB';
  if (norm === 'menengah rendah') return 'NIB & Sertifikat Standar Self Declare';
  if (norm === 'menengah tinggi') return 'NIB & Sertifikat Standar Pemenuhan';
  if (norm === 'tinggi') return 'NIB & Izin';
  return '-';
};

const translateBusinessScale = (scale: string, isEn: boolean) => {
  if (!isEn) return scale || '-';
  const norm = (scale || '').toLowerCase().trim();
  if (norm === 'mikro') return 'Micro';
  if (norm === 'kecil') return 'Small';
  if (norm === 'menengah') return 'Medium';
  if (norm === 'besar') return 'Large';
  return scale || '-';
};

const translateRiskLevel = (risk: string, isEn: boolean) => {
  if (!isEn) return risk || '-';
  const norm = (risk || '').toLowerCase().trim();
  if (norm === 'rendah') return 'Low';
  if (norm === 'menengah rendah') return 'Medium Low';
  if (norm === 'menengah tinggi') return 'Medium High';
  if (norm === 'tinggi') return 'High';
  return risk || '-';
};

const translateIzinValue = (izin: string, isEn: boolean) => {
  if (!isEn) return izin || '-';
  const norm = (izin || '').toLowerCase().trim();
  if (norm === 'nib') return 'NIB';
  if (norm === 'sertifikat standar') return 'Standard Certificate';
  if (norm === 'izin') return 'License';
  if (norm === 'sertifikat standar dan izin') return 'Standard Certificate and License';
  
  let translated = izin || '-';
  translated = translated.replace(/sertifikat standar/gi, 'Standard Certificate');
  translated = translated.replace(/izin/gi, 'License');
  translated = translated.replace(/menengah tinggi/gi, 'Medium-High');
  translated = translated.replace(/menengah rendah/gi, 'Medium-Low');
  translated = translated.replace(/tinggi/gi, 'High');
  translated = translated.replace(/rendah/gi, 'Low');
  return translated;
};

const getEnAutoIzin = (tingkatRisiko: string) => {
  const norm = (tingkatRisiko || '').toLowerCase().trim();
  if (norm === 'rendah') return 'NIB';
  if (norm === 'menengah rendah') return 'NIB & STANDARD CERTIFICATE (SELF-DECLARE)';
  if (norm === 'menengah tinggi') return 'NIB & STANDARD CERTIFICATE (COMMITMENT)';
  if (norm === 'tinggi') return 'NIB & LICENSE';
  return '-';
};

// ---- Data DPB lokal (bulk-save 1.559 kode, 2026-12-09) ----
// Menggantikan endpoint mati dpb/v1 di addKbli. Dipetakan ke bentuk
// DpbScopeData yang dipakai calculateScopeData / getDpbScopeOptions /
// useEffect pengisi otomatis (bentuk lama dari parse HTML, {deskripsi,
// skala}, TIDAK cocok dengan pembaca itu — itu sebabnya auto-isi tidak
// pernah jalan). Scope tanpa tabel ketentuan tetap dimunculkan dengan
// satu baris skalaUsaha 'Semua' supaya namanya tidak hilang.
let dpbLocalPromise: Promise<Record<string, any> | null> | null = null;
function loadDpbLocalData(): Promise<Record<string, any> | null> {
  if (!dpbLocalPromise) {
    dpbLocalPromise = fetch('/data/kbli-2025/dpb-ruang-lingkup.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return dpbLocalPromise;
}

async function loadDpbScopesLocal(kode: string): Promise<DpbScopeData[] | null> {
  const local = await loadDpbLocalData().catch(() => null);
  const d = local?.[kode];
  if (!d || !Array.isArray(d.ruangLingkup)) return null;
  const out: DpbScopeData[] = [];
  for (const s of d.ruangLingkup) {
    const ket = Array.isArray(s.ketentuan) ? s.ketentuan : [];
    if (ket.length === 0) {
      out.push({ ruangLingkup: s.nama, skalaUsaha: 'Semua', tingkatRisiko: '', izin: '' });
    } else {
      for (const k of ket) {
        out.push({
          ruangLingkup: s.nama,
          skalaUsaha: k.skala || 'Semua',
          tingkatRisiko: k.tingkatRisiko || '',
          izin: k.perizinan || '',
        });
      }
    }
  }
  return out.length > 0 ? out : null;
}

const KBLISuggestions: React.FC = () => {
  const [viewMode, setViewMode] = useState<'list' | 'form'>('list');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [listSearch, setListSearch] = useState('');

  const [namaPT, setNamaPT] = useState('');
  const [kelompokUsaha, setKelompokUsaha] = useState('Mikro');
  const [pdfLang, setPdfLang] = useState<'id' | 'en'>('id');
  const [kbliSearch, setKbliSearch] = useState('');
  const [selectedKblis, setSelectedKblis] = useState<SelectedKbli[]>([]);

  // ---- AI Saran KBLI (Cloudflare Workers AI, via Pages Function /api/kbli/ai-suggest) ----
  const [aiDeskripsi, setAiDeskripsi] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiSaran, setAiSaran] = useState<{ kode: string; judul: string; uraian: string; alasan: string }[]>([]);
  const [kbliResults, setKbliResults] = useState<KbliItem[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [isLoadingDetails, setIsLoadingDetails] = useState<string | null>(null);
  const [dpbCache, setDpbCache] = useState<Record<string, DpbScopeData[]>>({});

  // states for "TAMBAH DATA" modal according to screenshot requirements
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [viewingKbliKode, setViewingKbliKode] = useState<string | null>(null);
  const [searchCheckedKblis, setSearchCheckedKblis] = useState<string[]>([]);
  const [modalSearchTerm, setModalSearchTerm] = useState('');
  const [modalSearchResults, setModalSearchResults] = useState<KbliItem[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [isAddingBatch, setIsAddingBatch] = useState(false);

  const [isSavingRecord, setIsSavingRecord] = useState(false);
  const [savedRecords, setSavedRecords] = useState<any[]>([]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  // Selama daftar masih dimuat (API D1 lambat, ~20 detik), tampilkan status
  // memuat — jangan tampilkan pesan "Belum ada data" sebelum fetch selesai.
  const [isLoadingRecords, setIsLoadingRecords] = useState(true);

  const loadSuggestionRecords = async () => {
    setIsLoadingRecords(true);
    try {
      const records = await KbliService.fetchSuggestionRecords();
      setSavedRecords(records);
    } catch (e) {
      console.error('Error loading suggestion records from D1:', e);
    } finally {
      setIsLoadingRecords(false);
    }
  };

  useEffect(() => {
    loadSuggestionRecords();
  }, []);

  const handleSaveToFirestore = async () => {
    if (!namaPT.trim() || selectedKblis.length === 0) {
      alert('Harap masukkan Nama dan pilih minimal 1 KBLI terlebih dahulu.');
      return;
    }
    setIsSavingRecord(true);
    const recordId = editingId || `suggestion-${namaPT.toUpperCase().trim().replace(/[^A-Z0-9_-]/g, '_')}-${Date.now().toString(36)}`;
    const rawPayload = {
      id: recordId,
      nama: namaPT.toUpperCase().trim(),
      type: 'suggestion',
      kelompokUsaha: kelompokUsaha,
      selectedItems: selectedKblis,
      updatedAt: new Date().toISOString(),
      userId: auth.currentUser?.uid || null
    };

    const payload = cleanUndefined(rawPayload);

    try {
      await KbliService.saveSuggestionRecord(payload, Boolean(editingId));
      alert('Data Saran KBLI berhasil disimpan ke database D1!');
      setNamaPT('');
      setKelompokUsaha('Mikro');
      setSelectedKblis([]);
      setEditingId(null);
      setViewMode('list');
      await loadSuggestionRecords();
    } catch (error: any) {
      console.error('Error saving suggestion to D1:', error);
      alert(`Gagal menyimpan ke database D1: ${error?.message || 'Terjadi kesalahan sistem'}`);
      setNamaPT('');
      setKelompokUsaha('Mikro');
      setSelectedKblis([]);
      setEditingId(null);
      setViewMode('list');
      await loadSuggestionRecords();
    } finally {
      setIsSavingRecord(false);
    }
  };

  const handleDeleteRecord = async (recordId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Apakah Anda yakin ingin menghapus riwayat saran ini dari database D1?')) return;
    
    try {
      await KbliService.deleteSuggestionRecord(recordId);
      alert('Riwayat saran KBLI berhasil dihapus dari database D1.');
      await loadSuggestionRecords();
    } catch (error: any) {
      console.error('Error deleting record from D1:', error);
      alert(`Gagal menghapus riwayat dari database D1: ${error?.message || 'Terjadi kesalahan sistem'}`);
      await loadSuggestionRecords();
    }
  };

  const handleLoadRecord = (record: any) => {
    setNamaPT(record.nama || '');
    setKelompokUsaha(record.kelompokUsaha || 'Mikro');
    setSelectedKblis(record.selectedItems || []);
    setEditingId(record.id || null);
    setShowHistoryModal(false);
    setViewMode('form');
  };

  const getDpbScopeOptions = (kbliKode: string): string[] => {
    const scopes = dpbCache[kbliKode] || [];
    const unique = Array.from(new Set<string>(scopes.map(s => s.ruangLingkup)));
    return unique;
  };

  const calculateScopeData = (ruangLingkup: string, skalaUsaha: string, kbliKode: string) => {
    const dpb = dpbCache[kbliKode];
    if (dpb && dpb.length > 0) {
      let match = dpb.find(d => 
        d.ruangLingkup === ruangLingkup && 
        d.skalaUsaha.toLowerCase() === skalaUsaha.toLowerCase()
      );
      
      // Fallback: If specific scale not found, look for "Seluruh" or "Semua"
      if (!match) {
         match = dpb.find(d => d.ruangLingkup === ruangLingkup && 
            (d.skalaUsaha.toLowerCase().includes('seluruh') || d.skalaUsaha.toLowerCase().includes('semua'))
         );
      }

      // Fallback: Try any scope match if risk is just globally applied
      if (!match) {
         match = dpb.find(d => d.ruangLingkup === ruangLingkup);
      }

      if (match && match.tingkatRisiko) {
        return { tingkatResiko: match.tingkatRisiko, izin: getAutoIzin(match.tingkatRisiko) };
      }
    }
    // Fallback logic
    const defaultRisk = calculateRisk('', skalaUsaha);
    return { tingkatResiko: defaultRisk, izin: getAutoIzin(defaultRisk) };
  };

  const parseScaleProperty = (propertyValue: string | undefined, scale: string, defaultValue: string) => {
    if (!propertyValue) return defaultValue;
    const val = propertyValue.trim();
    const lVal = val.toLowerCase();
    
    const scaleKeywords: Record<string, string[]> = {
      'Mikro': ['mikro', 'micro'],
      'Kecil': ['kecil', 'small'],
      'Menengah': ['menengah', 'medium'],
      'Besar': ['besar', 'large']
    };

    const currentKws = scaleKeywords[scale] || [];
    
    // Split by common separators (semicolons, newlines)
    const segments = val.split(/[;|\n]/);
    
    if (segments.length > 1) {
      for (const segment of segments) {
        const lSegment = segment.toLowerCase();
        if (currentKws.some(kw => lSegment.includes(kw))) {
           // Found relevant segment, extract value after colon or dash
           const parts = segment.split(/[:|-]/);
           return parts.length > 1 ? parts.slice(1).join(':').trim() : segment.trim();
        }
      }
    }

    // Fallback search for scale keyword
    let earliestPos = -1;
    for (const kw of currentKws) {
      const pos = lVal.indexOf(kw);
      if (pos !== -1 && (earliestPos === -1 || pos < earliestPos)) earliestPos = pos;
    }

    if (earliestPos !== -1) {
       const afterScale = val.substring(earliestPos);
       const nextSeparator = afterScale.search(/[;|\n]/);
       const relevantPart = nextSeparator !== -1 ? afterScale.substring(0, nextSeparator) : afterScale;
       const parts = relevantPart.split(/[:|-]/);
       return parts.length > 1 ? parts.slice(1).join(':').trim() : relevantPart.trim();
    }

    return val;
  };

  const calculateRisk = (tingkatRisiko: string | undefined, scale: string) => {
    const rawMatch = parseScaleProperty(tingkatRisiko, scale, 'Rendah').toLowerCase();
    
    if (rawMatch.includes('menengah rendah')) return 'Menengah Rendah';
    if (rawMatch.includes('menengah tinggi')) return 'Menengah Tinggi';
    if (rawMatch.includes('tinggi')) return 'Tinggi';
    if (rawMatch.includes('rendah')) return 'Rendah';

    if (scale === 'Menengah' || scale === 'Besar') return 'Menengah Tinggi';
    return 'Rendah';
  };

  const calculateScope = (ruangLingkup: string | undefined, scale: string) => {
    return parseScaleProperty(ruangLingkup, scale, '');
  };

  useEffect(() => {
    setSelectedKblis(prev => prev.map(kbli => {
      const currentScopes = kbli.scopes || [];
      const dpb = dpbCache[kbli.kode];
      if (!dpb || dpb.length === 0) return kbli;

      return {
        ...kbli,
        scopes: currentScopes.map((s) => {
          if (s?.ruangLingkup && dpb.some(d => d.ruangLingkup.toLowerCase() === s.ruangLingkup.toLowerCase())) {
            const autoData = calculateScopeData(s.ruangLingkup, kelompokUsaha, kbli.kode);
            return {
              ...s,
              tingkatResiko: autoData.tingkatResiko || s.tingkatResiko,
              izin: autoData.izin || s.izin
            };
          }
          return s;
        })
      };
    }));
  }, [kelompokUsaha, dpbCache]);

  const performSearch = () => {
    if (!kbliSearch.trim()) {
      setKbliResults([]);
      setHasSearched(false);
      return;
    }

    const searchStr = kbliSearch.toLowerCase().trim();
    const keywords = searchStr.split(/\s+/).filter(k => k.length > 0);

    const filtered = (kbli2025Data.data as KbliItem[]).filter(item => {
      const kodeMatch = item.kode.includes(searchStr);
      const judul = item.judul.toLowerCase();
      const uraian = item.uraian.toLowerCase();

      // If it's a numeric search, check if code starts with it
      if (/^\d+$/.test(searchStr)) {
        return item.kode.startsWith(searchStr);
      }

      // Check if all search keywords appear in either the title or description
      const keywordMatch = keywords.every(kw => 
        judul.includes(kw) || uraian.includes(kw)
      );

      return kodeMatch || keywordMatch;
    }).slice(0, 100); // Increased slice for better visibility

    setKbliResults(filtered);
    setHasSearched(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      performSearch();
    }
  };

  // ---- AI Saran KBLI ----
  // Saring kandidat di browser dari kbli_2025.json (kata kunci deskripsi vs
  // judul/uraian, maks 40) lalu kirim ke Pages Function; Workers AI hanya
  // boleh memilih dari kandidat itu, dan jawabannya divalidasi server ke
  // daftar kandidat supaya tidak mengarang kode.
  const AI_STOPWORDS = new Set(['yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'pada', 'adalah', 'saya', 'mau', 'ingin', 'usaha', 'bisnis', 'perusahaan', 'buat', 'membuat', 'jasa', 'akan', 'dalam', 'atau', 'sebagai', 'ini', 'itu', 'ada', 'punya', 'kegiatan', 'bergerak', 'bidang', 'kami', 'kita']);

  const buildAiCandidates = (deskripsi: string) => {
    const words = deskripsi.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
      .filter((w) => w.length >= 3 && !AI_STOPWORDS.has(w));
    const unique = Array.from(new Set(words));
    if (unique.length === 0) return [];
    const items = kbli2025Data.data as KbliItem[];
    // Bobot IDF sederhana: kata yang jarang muncul di korpus (misal "kopi")
    // jauh lebih berharga daripada kata umum (misal "jualan"/"jalan" yang
    // muncul di ratusan uraian). Tanpa ini, pencocokan substring membuat
    // "AGEN PENJUALAN TIKET" mengalahkan "KEDAI KOPI" untuk "jualan kopi".
    const idf = new Map<string, number>();
    for (const w of unique) {
      let df = 0;
      for (const it of items) {
        if (it.judul.toLowerCase().includes(w) || (it.uraian || '').toLowerCase().includes(w)) df++;
      }
      // IDF dibatasi 4,5 supaya satu kata langka yang kebetulan muncul di
      // uraian (misal "pinggir") tidak mengalahkan kata kunci utama.
      idf.set(w, Math.min(4.5, Math.log(1 + items.length / Math.max(1, df))));
    }
    return items
      .map((item) => {
        const judul = item.judul.toLowerCase();
        const uraian = (item.uraian || '').toLowerCase();
        let score = 0;
        for (const w of unique) {
          const wgt = idf.get(w) || 0;
          if (judul.includes(w)) score += 3 * wgt;
          else if (uraian.includes(w)) score += 1 * wgt;
          if (item.kode.includes(w)) score += 5;
        }
        return { item, score };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 40)
      .map((s) => ({ kode: s.item.kode, judul: s.item.judul, uraian: (s.item.uraian || '').slice(0, 200) }));
  };

  const askAi = async () => {
    const deskripsi = aiDeskripsi.trim();
    if (deskripsi.length < 3) {
      setAiError('Tulis dulu kegiatan usahanya, minimal 3 karakter.');
      return;
    }
    const candidates = buildAiCandidates(deskripsi);
    if (candidates.length === 0) {
      setAiError('Tidak ada kandidat KBLI yang cocok dengan kata-kata itu. Coba tulis dengan kata lain, misal "jualan kopi" atau "jasa antar barang".');
      setAiSaran([]);
      return;
    }
    setAiLoading(true);
    setAiError('');
    setAiSaran([]);
    try {
      const res = await fetch('/api/kbli/ai-suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deskripsi, candidates }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.message || `Gagal (${res.status})`);
      const byKode = new Map((kbli2025Data.data as KbliItem[]).map((i) => [i.kode, i]));
      const saran = (data.saran || [])
        .map((s: any) => {
          const item = byKode.get(s.kode);
          return item ? { kode: item.kode, judul: item.judul, uraian: item.uraian || '', alasan: s.alasan || '' } : null;
        })
        .filter(Boolean);
      setAiSaran(saran as any[]);
      if (saran.length === 0) setAiError('AI tidak menemukan kode yang cocok dari kandidat. Coba deskripsi yang lebih spesifik.');
    } catch (e: any) {
      setAiError(e?.message || 'Gagal bertanya ke AI.');
    } finally {
      setAiLoading(false);
    }
  };

  const addKbli = async (item: KbliItem) => {
    // Check inside state functional update to prevent safe concurrency race condition
    setIsLoadingDetails(item.kode);
    let enrichedData = { ...item };
    let currentFetchedScopes: any[] | undefined = undefined;
    
    try {
      if (dpbCache[item.kode]) {
        console.log(`[Cache Hit] KBLI ${item.kode}`);
        // We already have it in dpbCache[item.kode]
      } else {
        // Data DPB lokal (bulk-save) — ganti endpoint mati dpb/v1.
        // Bentuknya DpbScopeData, sesuai yang dibaca calculateScopeData /
        // getDpbScopeOptions / useEffect pengisi otomatis.
        const scopes = await loadDpbScopesLocal(item.kode);
        if (scopes && scopes.length > 0) {
          currentFetchedScopes = scopes;
          setDpbCache((prev) => ({ ...prev, [item.kode]: scopes }));
        }
      }
    } catch (error) {
      console.warn(`Silent ignore: Error fetching KBLI ${item.kode} details from API:`, error);
    } finally {
      setIsLoadingDetails(null);
    }

    console.log(`[Status Aktif] Skala Usaha (Kelompok Usaha): ${kelompokUsaha}`);

    const availableDpb = currentFetchedScopes || dpbCache[item.kode];
    let newRuangLingkup: RuangLingkup[] = [];

    if (availableDpb && availableDpb.length > 0) {
       if ('deskripsi' in availableDpb[0]) {
         newRuangLingkup = availableDpb as any[];
       } else {
         const uniqueDomains = Array.from(new Set<string>(availableDpb.map((s: any) => s.ruangLingkup)));
         
         newRuangLingkup = uniqueDomains.map(deskripsi => {
           const getScopeForScale = (scale: string) => {
             const match = availableDpb.find((d: any) => d.ruangLingkup === deskripsi && d.skalaUsaha.toLowerCase() === scale.toLowerCase());
             if (match) return { risiko: match.tingkatRisiko || 'Rendah', perizinan: match.izin || 'NIB' };
             return { risiko: 'Rendah', perizinan: 'NIB' };
           };
           
           return {
             deskripsi,
             skala: {
               mikro: getScopeForScale('Mikro'),
               kecil: getScopeForScale('Kecil'),
               menengah: getScopeForScale('Menengah'),
               besar: getScopeForScale('Besar')
             }
           };
         });
       }
    } else {
       newRuangLingkup = [{ 
          deskripsi: "Belum tersedia data baru dari OSS", 
          skala: {
             mikro: { risiko: 'Rendah', perizinan: 'NIB' },
             kecil: { risiko: 'Rendah', perizinan: 'NIB' },
             menengah: { risiko: 'Rendah', perizinan: 'NIB' },
             besar: { risiko: 'Rendah', perizinan: 'NIB' }
          }
       }];
    }

    const initialScopes = newRuangLingkup.map(rl => {
      const s = rl.skala[kelompokUsaha.toLowerCase() as keyof RuangLingkupSkalaGroup] || { risiko: 'Rendah', perizinan: 'NIB' };
      return {
        ruangLingkup: rl.deskripsi,
        tingkatResiko: s.risiko,
        izin: s.perizinan
      };
    });

    setSelectedKblis(prev => {
      if (prev.find(k => k.kode === item.kode)) return prev;
      return [...prev, { 
        ...enrichedData, 
        ruangLingkup: newRuangLingkup,
        scopes: initialScopes
      }];
    });

    setKbliSearch('');
    setKbliResults([]);
    setHasSearched(false);
  };

  const itemsPerPage = 10;
  const totalPages = Math.ceil(modalSearchResults.length / itemsPerPage);

  const paginatedResults = modalSearchResults.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const handleToggleChecked = (kode: string) => {
    setSearchCheckedKblis(prev => {
      if (prev.includes(kode)) {
        return prev.filter(k => k !== kode);
      } else {
        return [...prev, kode];
      }
    });
  };

  const handleToggleAllOnPage = () => {
    const pageKodes = paginatedResults.map(item => item.kode);
    const allChecked = pageKodes.length > 0 && pageKodes.every(kode => searchCheckedKblis.includes(kode));

    if (allChecked) {
      setSearchCheckedKblis(prev => prev.filter(kode => !pageKodes.includes(kode)));
    } else {
      setSearchCheckedKblis(prev => {
        const filtered = prev.filter(kode => !pageKodes.includes(kode));
        return [...filtered, ...pageKodes];
      });
    }
  };

  const getPageNumbers = () => {
    const pages: number[] = [];
    const maxVisible = 10;
    
    // Window the page buttons around the current page
    let start = Math.max(1, currentPage - Math.floor(maxVisible / 2));
    let end = start + maxVisible - 1;
    
    if (end > totalPages) {
      end = totalPages;
      start = Math.max(1, end - maxVisible + 1);
    }
    
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  };

  const performModalSearch = () => {
    setCurrentPage(1);
    if (!modalSearchTerm.trim()) {
      const sorted = [...kbli2025Data.data as KbliItem[]].sort((a, b) => a.kode.localeCompare(b.kode));
      setModalSearchResults(sorted);
      return;
    }

    const searchStr = modalSearchTerm.toLowerCase().trim();
    const keywords = searchStr.split(/\s+/).filter(k => k.length > 0);

    const filtered = (kbli2025Data.data as KbliItem[]).filter(item => {
      const kodeMatch = item.kode.includes(searchStr);
      const judul = item.judul.toLowerCase();
      const uraian = item.uraian.toLowerCase();

      if (/^\d+$/.test(searchStr)) {
        return item.kode.startsWith(searchStr);
      }

      return kodeMatch || keywords.every(kw => judul.includes(kw) || uraian.includes(kw));
    });

    const sortedFiltered = [...filtered].sort((a, b) => a.kode.localeCompare(b.kode));
    setModalSearchResults(sortedFiltered);
  };

  const handleModalKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      performModalSearch();
    }
  };

  const addKbliBatch = async (kodes: string[]) => {
    setIsAddingBatch(true);
    const itemsToAdd = (kbli2025Data.data as KbliItem[]).filter(item => 
      kodes.includes(item.kode) && !selectedKblis.some(k => k.kode === item.kode)
    );

    if (itemsToAdd.length === 0) {
      setIsAddModalOpen(false);
      setIsAddingBatch(false);
      return;
    }

    try {
      const results = await Promise.all(itemsToAdd.map(async (item) => {
        let enrichedData = { ...item };
        let currentFetchedScopes: DpbScopeData[] | undefined = undefined;

        try {
          if (dpbCache[item.kode]) {
            currentFetchedScopes = dpbCache[item.kode];
          } else {
            // Data DPB lokal (bulk-save) — ganti endpoint mati dpb/v1.
            const scopes = await loadDpbScopesLocal(item.kode);
            if (scopes && scopes.length > 0) {
              currentFetchedScopes = scopes;
              setDpbCache((prev) => ({ ...prev, [item.kode]: scopes }));
            }
          }
        } catch (err) {
          console.warn(`Error detail for ${item.kode}:`, err);
        }

        const availableDpb = currentFetchedScopes || dpbCache[item.kode];
        let newRuangLingkup: RuangLingkup[] = [];

        if (availableDpb && availableDpb.length > 0) {
          const uniqueDomains = Array.from(new Set<string>(availableDpb.map(s => s.ruangLingkup)));
          
          newRuangLingkup = uniqueDomains.map(deskripsi => {
            const getScopeForScale = (scale: string) => {
              const match = availableDpb.find(d => d.ruangLingkup === deskripsi && d.skalaUsaha.toLowerCase() === scale.toLowerCase());
              if (match) return { risiko: match.tingkatRisiko || 'Rendah', perizinan: match.izin || 'NIB' };
              return { risiko: 'Rendah', perizinan: 'NIB' };
            };
            
            return {
              deskripsi,
              skala: {
                mikro: getScopeForScale('Mikro'),
                kecil: getScopeForScale('Kecil'),
                menengah: getScopeForScale('Menengah'),
                besar: getScopeForScale('Besar')
              }
            };
          });
        } else {
          newRuangLingkup = [{ 
             deskripsi: "Belum tersedia data baru dari OSS", 
             skala: {
                mikro: { risiko: 'Rendah', perizinan: 'NIB' },
                kecil: { risiko: 'Rendah', perizinan: 'NIB' },
                menengah: { risiko: 'Rendah', perizinan: 'NIB' },
                besar: { risiko: 'Rendah', perizinan: 'NIB' }
             }
          }];
        }

        const initialScopes = newRuangLingkup.map(rl => {
          const s = rl.skala[kelompokUsaha.toLowerCase() as keyof RuangLingkupSkalaGroup] || { risiko: 'Rendah', perizinan: 'NIB' };
          return {
            ruangLingkup: rl.deskripsi,
            tingkatResiko: s.risiko,
            izin: s.perizinan
          };
        });

        return {
          ...enrichedData,
          ruangLingkup: newRuangLingkup,
          scopes: initialScopes
        };
      }));

      setSelectedKblis(prev => {
        const uniqueNew = results.filter(item => !prev.some(k => k.kode === item.kode));
        return [...prev, ...uniqueNew];
      });

    } catch (err) {
      console.error("Error batch adding:", err);
    } finally {
      setIsAddingBatch(false);
      setIsAddModalOpen(false);
      setSearchCheckedKblis([]);
    }
  };

  useEffect(() => {
    if (isAddModalOpen) {
      setModalSearchTerm('');
      const sorted = [...kbli2025Data.data as KbliItem[]].sort((a, b) => a.kode.localeCompare(b.kode));
      setModalSearchResults(sorted);
      setSearchCheckedKblis([]);
      setCurrentPage(1);
    }
  }, [isAddModalOpen]);

  const removeKbli = (kode: string) => {
    setSelectedKblis(selectedKblis.filter(k => k.kode !== kode));
  };

  const updateKbliScopeField = (kbliKode: string, scopeIndex: number, field: string, value: string) => {
    setSelectedKblis(prev => prev.map(kbli => {
      if (kbli.kode === kbliKode) {
        const newScopes = [...(kbli.scopes || [])];
        let updatedScope = { ...newScopes[scopeIndex], [field]: value };
        
        if (field === "tingkatResiko") {
          updatedScope.izin = getAutoIzin(value);
        } else if (field === "ruangLingkup") {
          const dpb = dpbCache[kbliKode];
          if (dpb && dpb.length > 0) {
            const match = dpb.find(d => d.ruangLingkup.toLowerCase() === value.toLowerCase().trim());
            if (match) {
              const autoData = calculateScopeData(value, kelompokUsaha, kbli.kode);
              updatedScope.tingkatResiko = autoData.tingkatResiko;
              updatedScope.izin = autoData.izin;
            }
          }
        }

        newScopes[scopeIndex] = updatedScope;
        return { ...kbli, scopes: newScopes };
      }
      return kbli;
    }));
  };

  const addKbliScope = (kbliKode: string) => {
    setSelectedKblis(prev => prev.map(kbli => {
      if (kbli.kode === kbliKode) {
        return { 
          ...kbli, 
          scopes: [...(kbli.scopes || []), { ruangLingkup: "", tingkatResiko: "Rendah", izin: "NIB" }] 
        };
      }
      return kbli;
    }));
  };

  const removeKbliScope = (kbliKode: string, scopeIndex: number) => {
    setSelectedKblis(prev => prev.map(kbli => {
      if (kbli.kode === kbliKode) {
        const newScopes = (kbli.scopes || []).filter((_, idx) => idx !== scopeIndex);
        return { ...kbli, scopes: newScopes.length ? newScopes : [{ ruangLingkup: "", tingkatResiko: "Rendah", izin: "NIB" }] };
      }
      return kbli;
    }));
  };

  const updateKbliCatatan = (kbliKode: string, value: string) => {
    setSelectedKblis(prev => prev.map(kbli => {
      if (kbli.kode === kbliKode) {
        return { ...kbli, catatan: value };
      }
      return kbli;
    }));
  };

  const handlePrint = (lang: 'id' | 'en' = 'id', customRecord?: any) => {
    const isEn = lang === 'en';
    const activeNamaPT = customRecord ? (customRecord.nama || '') : namaPT;
    const activeKelompokUsaha = customRecord ? (customRecord.kelompokUsaha || 'Mikro') : kelompokUsaha;
    const activeSelectedKblis = customRecord ? (customRecord.selectedItems || []) : selectedKblis;

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.width;
    const pageHeight = doc.internal.pageSize.height;
    
    let currentY = 0;

    const addLetterhead = (isFirstPage: boolean = false) => {
       if (isFirstPage) {
          doc.setTextColor(0, 0, 0);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(14);
          doc.text('NOTARIS/PPAT', 14, 15);
          
          doc.setLineWidth(0.5);
          doc.setDrawColor(0, 0, 0);
          doc.line(14, 17, pageWidth - 14, 17);
          
          doc.setFontSize(11);
          doc.text('NUKANTINI PUTRI PARINCHA, SH., M.Kn', 14, 22);
          
          doc.setFontSize(8.5);
          doc.text('SK MENTERI HUKUM DAN HAK ASASI MANUSIA REPUBLIK INDONESIA', 14, 26.5);
          doc.text('NO. C-309.HT 03.01-Th. 2007, Tanggal 23 Agustus 2007', 14, 30.5);
          doc.text('SK. KEPALA BADAN PERTANAHAN NASIONAL REPUBLIK INDONESIA', 14, 34.5);
          doc.text('NO. 1 - XVI I- PPAT - 2009, Tanggal 12 Februari 2009', 14, 38.5);
          
          doc.setFont('helvetica', 'normal');
          doc.text('Kantor', 14, 43.5);
          doc.text(':', 32, 43.5);
          doc.text('Komp. PPR-ITB Kav. F-5 Dago Giri, Lembang, Kab. Bandung Barat', 34, 43.5);
          
          doc.text('Telp/Fax', 14, 47.5);
          doc.text(':', 32, 47.5);
          doc.text('08112007061', 34, 47.5);
          
          // Double lines under letterhead
          doc.setDrawColor(0, 0, 0);
          doc.setLineWidth(1.0);
          doc.line(14, 51, pageWidth - 14, 51);
          doc.setLineWidth(0.3);
          doc.line(14, 52, pageWidth - 14, 52);
          
          currentY = 60;
       } else {
          // Minimal header running line for pages after page 1
          doc.setLineWidth(0.3);
          doc.setDrawColor(180, 180, 180);
          doc.line(14, 12, pageWidth - 14, 12);
          
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(8);
          doc.setTextColor(100, 100, 100);
          doc.text('NOTARIS/PPAT NUKANTINI PUTRI PARINCHA, SH., M.Kn', 14, 9);
          
          currentY = 20;
       }
    };

    const addFooter = () => {
       const pageCount = doc.getNumberOfPages();
       for (let i = 1; i <= pageCount; i++) {
         doc.setPage(i);
         doc.setFontSize(8.5);
         doc.setTextColor(100);
         doc.setFont('helvetica', 'italic');
         
         doc.setDrawColor(180, 180, 180);
         doc.setLineWidth(0.5);
         doc.line(14, pageHeight - 20, pageWidth - 14, pageHeight - 20);
         
         let runningTitle = '';
         if (i === 1) {
           runningTitle = isEn
             ? '* Summary of Recommended KBLI (Indonesia Standard Industrial Classification)'
             : '* Ringkasan Saran KBLI (Klasifikasi Baku Lapangan Usaha Indonesia)';
         } else {
           runningTitle = isEn
             ? `* Detailed Recommended KBLI 2025 (Indonesia Standard Industrial Classification) Page ${i - 1}`
             : `* Saran KBLI (Klasifikasi Baku Lapangan Usaha Indonesia) Halaman ${i - 1}`;
         }
         
         doc.text(runningTitle, 14, pageHeight - 15);
         
         const disclaimer = isEn
           ? 'Notes: Data compiled based on oss.go.id, if there are discrepancies in the future due to new regulations, it is not the responsibility of the Notary Office.'
           : 'Catatan: Data di susun berdasarkan data oss.go.id, apabila ada perbedaan di kemudian hari dikarenakan ada pertaturan baru,  bukan menjadi tanggung jawab Kantor Notaris';
         
         const splitDisclaimer = doc.splitTextToSize(disclaimer, pageWidth - 28);
         doc.text(splitDisclaimer, 14, pageHeight - 11);
       }
    };

    // Full letterhead on page 1
    addLetterhead(true);

    // Title Page 1: Ringkasan Daftar Saran KBLI
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text(isEn ? 'SUMMARY OF RECOMMENDED KBLI LIST' : 'RINGKASAN DAFTAR SARAN KBLI', pageWidth / 2, currentY, { align: 'center' });
    currentY += 5;
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(isEn ? 'Indonesia Standard Industrial Classification' : 'Klasifikasi Baku Lapangan Usaha Indonesia', pageWidth / 2, currentY, { align: 'center' });
    currentY += 8;

    // Nama & Skala Usaha Block (Plain text layout with perfect alignment)
    autoTable(doc, {
      startY: currentY,
      theme: 'plain',
      body: [
        [
          { content: isEn ? 'Name' : 'Nama', styles: { fontStyle: 'normal', cellWidth: 30 } },
          { content: `: ${activeNamaPT || '–'}`, styles: { fontStyle: 'bold' } }
        ],
        [
          { content: isEn ? 'Business Scale' : 'Skala Usaha', styles: { fontStyle: 'normal', cellWidth: 30 } },
          { content: `: ${translateBusinessScale(activeKelompokUsaha, isEn)}`, styles: { fontStyle: 'bold' } }
        ]
      ],
      styles: { fontSize: 11, textColor: [0, 0, 0], minCellHeight: 6, cellPadding: 1 },
      margin: { left: 14, right: 14, top: 20, bottom: 25 },
    });
    
    // @ts-ignore
    currentY = doc.lastAutoTable.finalY + 10;

    // Summary table listing all selected KBLIs with No KBLI, Nama Kelompok, and Uraian
    const summaryHeaders = [isEn 
      ? [
          { content: 'No. KBLI', styles: { halign: 'center' as const } }, 
          { content: 'Group Name', styles: { halign: 'left' as const } }, 
          { content: 'Description', styles: { halign: 'left' as const } },
          { content: 'Notes', styles: { halign: 'left' as const } }
        ] 
      : [
          { content: 'No. KBLI', styles: { halign: 'center' as const } }, 
          { content: 'Nama Kelompok', styles: { halign: 'left' as const } }, 
          { content: 'Uraian', styles: { halign: 'left' as const } },
          { content: 'Catatan', styles: { halign: 'left' as const } }
        ]
    ];

    const summaryBody = activeSelectedKblis.map((kbli) => [
      kbli.kode,
      kbli.judul.toUpperCase(),
      kbli.uraian || '-',
      kbli.catatan || '-'
    ]);

    autoTable(doc, {
      startY: currentY,
      head: summaryHeaders,
      body: summaryBody,
      theme: 'grid',
      headStyles: { 
        fillColor: [225, 228, 232], 
        textColor: [0, 0, 0], 
        fontStyle: 'bold', 
        valign: 'middle',
        lineColor: [150, 150, 150],
        lineWidth: 0.2
      },
      styles: { 
        fontSize: 9, 
        cellPadding: 4, 
        lineColor: [150, 150, 150], 
        lineWidth: 0.2, 
        textColor: [0, 0, 0] 
      },
      columnStyles: {
        0: { cellWidth: 18, halign: 'center', fontStyle: 'bold', valign: 'top' },
        1: { cellWidth: 40, fontStyle: 'bold', valign: 'top' },
        2: { cellWidth: 60, halign: 'left', valign: 'top' },
        3: { cellWidth: 'auto', halign: 'left', valign: 'top' },
      },
      alternateRowStyles: { fillColor: [255, 255, 255] },
      margin: { left: 14, right: 14, bottom: 25, top: 20 },
    });

    // Create Page Break for Page 2 (Details section)
    doc.addPage();
    addLetterhead(true);

    // Page 2 Title: Rincian Saran KBLI 2025
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text(isEn ? 'DETAILS OF RECOMMENDED KBLI 2025' : 'RINCIAN SARAN KBLI 2025', pageWidth / 2, currentY, { align: 'center' });
    currentY += 5;
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(isEn ? 'Indonesia Standard Industrial Classification' : 'Klasifikasi Baku Lapangan Usaha Indonesia', pageWidth / 2, currentY, { align: 'center' });
    currentY += 8;

    // Nama & Skala Usaha Block on Page 2
    autoTable(doc, {
      startY: currentY,
      theme: 'plain',
      body: [
        [
          { content: isEn ? 'Name' : 'Nama', styles: { fontStyle: 'normal', cellWidth: 30 } },
          { content: `: ${activeNamaPT || '–'}`, styles: { fontStyle: 'bold' } }
        ],
        [
          { content: isEn ? 'Business Scale' : 'Skala Usaha', styles: { fontStyle: 'normal', cellWidth: 30 } },
          { content: `: ${translateBusinessScale(activeKelompokUsaha, isEn)}`, styles: { fontStyle: 'bold' } }
        ]
      ],
      styles: { fontSize: 11, textColor: [0, 0, 0], minCellHeight: 6, cellPadding: 1 },
      margin: { left: 14, right: 14, top: 20, bottom: 25 },
    });

    // @ts-ignore
    currentY = doc.lastAutoTable.finalY + 10;

    activeSelectedKblis.forEach((kbli, kbliIndex) => {
      if (currentY > pageHeight - 65) {
        doc.addPage();
        addLetterhead(false);
      }

      // Plain Bold Text: KBLI Header (Wrapped to prevent overflow)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(0, 0, 0);
      const headerText = `${kbliIndex + 1}. KBLI ${kbli.kode}: ${kbli.judul.toUpperCase()}`;
      const splitHeader = doc.splitTextToSize(headerText, pageWidth - 28);
      doc.text(splitHeader, 14, currentY);
      currentY += (splitHeader.length * 5) + 3;

      const rawScopes = (kbli.scopes && kbli.scopes.length > 0)
        ? kbli.scopes
        : [{
            ruangLingkup: kbli.uraian ? (kbli.uraian.length > 120 ? kbli.uraian.substring(0, 120) + '...' : kbli.uraian) : '-',
            tingkatResiko: 'Rendah',
            izin: 'NIB'
          }];

      const body = rawScopes.map((s, index) => {
        const rawRuangLingkup = (s?.ruangLingkup || '').trim();
        const displayRuangLingkup = rawRuangLingkup || '-';

        const rawRisiko = (s?.tingkatResiko || '').trim();
        const displayRisiko = rawRisiko ? translateRiskLevel(rawRisiko, isEn) : (isEn ? 'Low' : 'Rendah');

        const autoIzin = isEn ? getEnAutoIzin(rawRisiko || 'Rendah') : getAutoIzin(rawRisiko || 'Rendah');
        const rawIzin = (s?.izin || '').trim();

        let displayIzin = autoIzin;
        let displayJenisIzin = rawIzin ? translateIzinValue(rawIzin, isEn) : autoIzin;

        if (rawIzin) {
          const normIzin = rawIzin.toLowerCase();
          if (normIzin === 'nib') {
            displayIzin = 'NIB';
            displayJenisIzin = isEn ? 'Standard NIB' : 'NIB Standar';
          } else if (normIzin.includes('sertifikat standar')) {
            displayIzin = isEn ? 'Standard Certificate' : 'Sertifikat Standar';
            displayJenisIzin = translateIzinValue(rawIzin, isEn);
          } else if (normIzin.includes('izin')) {
            displayIzin = isEn ? 'License' : 'Izin';
            displayJenisIzin = translateIzinValue(rawIzin, isEn);
          } else {
            displayIzin = isEn ? (getEnAutoIzin(rawRisiko) || 'Permit') : (getAutoIzin(rawRisiko) || 'Perizinan');
            displayJenisIzin = translateIzinValue(rawIzin, isEn);
          }
        }

        return [
          index + 1,
          displayRuangLingkup,
          displayRisiko,
          displayIzin,
          displayJenisIzin
        ];
      });

      autoTable(doc, {
        startY: currentY,
        head: [isEn ? 
          [
            { content: 'No', styles: { halign: 'center' as const } },
            { content: 'Business Scope', styles: { halign: 'left' as const } },
            { content: 'Risk Level', styles: { halign: 'center' as const } },
            { content: 'License', styles: { halign: 'center' as const } },
            { content: 'License Type', styles: { halign: 'center' as const } }
          ] : [
            { content: 'No', styles: { halign: 'center' as const } },
            { content: 'Ruang Lingkup Usaha', styles: { halign: 'left' as const } },
            { content: 'Tingkat Risiko', styles: { halign: 'center' as const } },
            { content: 'Izin', styles: { halign: 'center' as const } },
            { content: 'Jenis Izin', styles: { halign: 'center' as const } }
          ]
        ],
        body: body,
        theme: 'grid',
        headStyles: { 
          fillColor: [225, 228, 232], 
          textColor: [0, 0, 0], 
          fontStyle: 'bold', 
          valign: 'middle',
          lineColor: [150, 150, 150],
          lineWidth: 0.2
        },
        styles: { 
          fontSize: 9, 
          cellPadding: 4, 
          lineColor: [150, 150, 150], 
          lineWidth: 0.2, 
          textColor: [0, 0, 0] 
        },
        columnStyles: {
          0: { cellWidth: 12, halign: 'center' },
          1: { cellWidth: 80, halign: 'left' },
          2: { cellWidth: 30, halign: 'center' },
          3: { cellWidth: 30, halign: 'center' },
          4: { cellWidth: 30, halign: 'center' },
        },
        alternateRowStyles: { fillColor: [255, 255, 255] },
        margin: { left: 14, right: 14, bottom: 25, top: 20 },
      });

      // @ts-ignore
      currentY = doc.lastAutoTable.finalY + 7;

      // Add Catatan KBLI if exists
      if (kbli.catatan) {
        if (currentY > pageHeight - 30) {
          doc.addPage();
          addLetterhead(false);
          currentY = 25;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(50, 50, 50);
        doc.text(isEn ? 'Notes / Regulations:' : 'Catatan KBLI / Regulasi:', 14, currentY);
        currentY += 5;
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8.5);
        doc.setTextColor(80, 80, 80);
        const splitCatatan = doc.splitTextToSize(kbli.catatan, pageWidth - 28);
        doc.text(splitCatatan, 14, currentY);
        currentY += (splitCatatan.length * 4) + 10;
      } else {
        currentY += 5;
      }
    });
    
    addFooter();

    const filename = isEn 
      ? `KBLI_Suggestions_${activeNamaPT.replace(/\s+/g, '_') || 'Saran'}.pdf`
      : `Saran_KBLI_${activeNamaPT.replace(/\s+/g, '_') || 'Saran'}.pdf`;
    doc.save(filename);
  };

  return (
    <PageContainer>
      <MobileHeader
        title="Saran KBLI"
        onOpenSidebar={() => {
          if (typeof window !== 'undefined') {
            const btn = document.querySelector('button[aria-label="Toggle sidebar"]') as HTMLButtonElement;
            if (btn) btn.click();
          }
        }}
        onAdd={viewMode === 'list' ? () => {
          setNamaPT('');
          setKelompokUsaha('Mikro');
          setSelectedKblis([]);
          setEditingId(null);
          setViewMode('form');
        } : undefined}
        addTooltip="Tambah Saran KBLI"
      />

      {viewMode === 'list' ? (
        <div className="space-y-6">
          {/* List Mode Header */}
          <div className="hidden md:block">
            <PageHeader
              icon={<LayoutGrid className="w-5 h-5 text-white" />}
              title="Daftar Saran KBLI 2025"
              description="Kelola saran klasifikasi KBLI untuk klien PT secara terstruktur."
              actions={
                <button
                  onClick={() => {
                    setNamaPT('');
                    setKelompokUsaha('Mikro');
                    setSelectedKblis([]);
                    setEditingId(null);
                    setViewMode('form');
                  }}
                  className="px-4 py-2 bg-[#0c2444] hover:bg-[#16365f] text-white text-xs sm:text-[13px] font-bold rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 uppercase tracking-wide shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Saran KBLI
                </button>
              }
            />
          </div>

          {/* Search Table Block */}
          <div className="bg-white border border-slate-200 rounded-sm p-6 shadow-sm space-y-4 animate-in fade-in slide-in-from-top-4 duration-300">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pb-2 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Tabel Data Klien PT</h2>
              
              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  placeholder="Cari nama klien / PT..."
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 border border-slate-250 rounded-md text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 outline-none placeholder:text-slate-400"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div className="w-full bg-white border border-slate-100 rounded-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-[600px] w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-[#fcfcfc] border-b border-slate-200 text-slate-500 text-xs uppercase font-bold">
                      <th className="px-4 py-3 text-center w-12 border-r border-slate-200">No</th>
                      <th className="px-4 py-3 border-r border-slate-200">Nama Klien / PT</th>
                      <th className="px-4 py-3 border-r border-slate-200 w-32">Skala Usaha</th>
                      <th className="px-4 py-3 border-r border-slate-200 text-center w-36">KBLI Terpilih</th>
                      <th className="px-4 py-3 border-r border-slate-200 text-center w-40">Terakhir Diubah</th>
                      <th className="px-4 py-3 text-center w-[200px]">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(() => {
                      const filtered = savedRecords.filter(rec => 
                        !listSearch.trim() || rec.nama?.toLowerCase().includes(listSearch.toLowerCase())
                      );
                      
                      if (filtered.length === 0) {
                        return (
                          <tr>
                            <td colSpan={6} className="text-center py-12 text-slate-400 italic font-medium">
                              {isLoadingRecords ? (
                                <span className="inline-flex items-center gap-2">
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  Memuat daftar saran KBLI...
                                </span>
                              ) : listSearch.trim() ? (
                                'Data klien tidak ditemukan untuk pencarian ini.'
                              ) : (
                                'Belum ada data saran KBLI. Silakan klik tombol "Tambah Saran KBLI" untuk memulai.'
                              )}
                            </td>
                          </tr>
                        );
                      }

                      return filtered.map((rec, idx) => {
                        return (
                          <tr key={rec.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="px-4 py-3.5 text-center border-r border-slate-200 text-slate-500 font-bold font-mono text-[12px]">{idx + 1}</td>
                            <td className="px-4 py-3.5 border-r border-slate-200 font-bold text-[#0c2444] uppercase tracking-wide">{rec.nama}</td>
                            <td className="px-4 py-3.5 border-r border-slate-200">
                              <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                                rec.kelompokUsaha === 'Mikro' 
                                  ? 'bg-sky-50 text-sky-700 border border-sky-105'
                                  : rec.kelompokUsaha === 'Kecil'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                                    : rec.kelompokUsaha === 'Menengah'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-100'
                                      : 'bg-rose-50 text-rose-700 border border-rose-100'
                              }`}>
                                {rec.kelompokUsaha}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 border-r border-slate-200 text-center text-slate-605 font-bold font-mono">
                              {rec.selectedItems?.length || 0} KBLI
                            </td>
                            <td className="px-4 py-3.5 border-r border-slate-200 text-center text-slate-400 font-mono text-[11px]">
                              {rec.updatedAt ? new Date(rec.updatedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '–'}
                            </td>
                            <td className="px-4 py-3.5 text-center whitespace-nowrap">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => handleLoadRecord(rec)}
                                  className="p-1 px-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-md text-xs font-bold transition-all border border-indigo-100 flex items-center gap-1 cursor-pointer"
                                  title="Edit Saran KBLI"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                  Edit
                                </button>
                                <button
                                  onClick={() => handlePrint('id', rec)}
                                  className="p-1 px-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-md text-xs font-bold transition-all border border-slate-200 flex items-center gap-1 cursor-pointer"
                                  title="Cetak PDF (ID)"
                                >
                                  <FileDown className="w-3.5 h-3.5" />
                                  ID
                                </button>
                                <button
                                  onClick={() => handlePrint('en', rec)}
                                  className="p-1 px-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-md text-xs font-bold transition-all border border-slate-200 flex items-center gap-1 cursor-pointer"
                                  title="Cetak PDF (EN)"
                                >
                                  <FileDown className="w-3.5 h-3.5" />
                                  EN
                                </button>
                                <button
                                  onClick={(e) => handleDeleteRecord(rec.id, e)}
                                  className="p-1.5 bg-red-50 hover:bg-red-105 text-red-650 rounded-md transition-all border border-red-100 flex items-center cursor-pointer"
                                  title="Hapus Data"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Back Navigation Bar inside Form Mode */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between bg-white border border-slate-200 rounded-sm p-4 shadow-sm gap-3">
            <button
              onClick={() => setViewMode('list')}
              className="px-4 py-2 bg-slate-105 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-sm border border-slate-200 shadow-sm transition-all flex items-center justify-center gap-1.5 uppercase shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Kembali ke Daftar Klien
            </button>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest bg-slate-50 px-2 py-1 rounded border">Form Mode</span>
              {editingId && (
                <span className="text-[10px] font-bold text-amber-600 uppercase tracking-widest bg-amber-50 px-2 py-1 rounded border border-amber-200">Sedang Mengedit</span>
              )}
            </div>
          </div>

          {/* compact configurations header */}
          <div className="text-center py-6 space-y-4">
            <div className="flex flex-col items-center gap-2">
              <div className="bg-indigo-600 p-2.5 rounded-2xl shadow-md shadow-indigo-150">
                <LayoutGrid className="w-7 h-7 text-white" />
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight font-sans">Saran KBLI 2025</h1>
              <p className="text-slate-500 text-sm max-w-md mx-auto">Tentukan klasifikasi lapangan usaha PT Anda dengan mudah.</p>
            </div>

            {/* PT Configs bar */}
            <div className="flex flex-wrap justify-center gap-4 pt-2">
              <div className="flex items-center gap-2 bg-white px-4 py-2 border border-slate-200 rounded-lg shadow-sm">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Nama PT:</span>
                <input
                  type="text"
                  placeholder="MASUKKAN NAMA"
                  className="text-sm font-bold text-slate-700 outline-none border-b border-transparent focus:border-indigo-500 uppercase min-w-[200px]"
                  value={namaPT}
                  onChange={(e) => setNamaPT(e.target.value)}
                />
              </div>
              <div className="flex items-center gap-2 bg-white px-4 py-2 border border-slate-200 rounded-lg shadow-sm">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Skala:</span>
                <select
                  className="text-sm font-bold text-slate-700 outline-none bg-transparent cursor-pointer"
                  value={kelompokUsaha}
                  onChange={(e) => setKelompokUsaha(e.target.value)}
                >
                  <option value="Mikro">Mikro</option>
                  <option value="Kecil">Kecil</option>
                  <option value="Menengah">Menengah</option>
                  <option value="Besar">Besar</option>
                </select>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleSaveToFirestore}
                  disabled={isSavingRecord || !namaPT.trim() || selectedKblis.length === 0}
                  className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold transition-all border border-emerald-755 shadow-sm uppercase shrink-0 cursor-pointer"
                >
                  {isSavingRecord ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Simpan
                </button>
              </div>
            </div>
          </div>

          {/* Main Selected List Card based on Screenshot 1 */}
          <div className="bg-white border border-slate-200 rounded-sm p-6 shadow-sm">
            {/* Tab-like Pill Header */}
            <div className="flex items-center mb-6">
              <div className="bg-white border border-slate-300 rounded-full px-5 py-1 text-[13px] font-bold text-slate-700 shadow-sm">
                Maksud dan Tujuan
              </div>
            </div>

            {/* Tambah KBLI Button and Actions */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={() => setIsAddModalOpen(true)}
                className="px-4 py-2 bg-[#0c2444] hover:bg-[#16365f] text-white text-[13px] font-bold rounded-sm transition-all focus:outline-none flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Tambah Data
              </button>

              {selectedKblis.length > 0 && (
                <div className="flex items-center gap-2">
                  <select 
                    value={pdfLang} 
                    onChange={(e) => setPdfLang(e.target.value as 'id' | 'en')}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-sm text-xs font-bold text-slate-600 focus:outline-none cursor-pointer hover:border-slate-300 transition-colors shadow-sm h-9"
                  >
                    <option value="id">Bahasa Indonesia</option>
                    <option value="en">English (PDF)</option>
                  </select>
                  <button 
                    onClick={() => handlePrint(pdfLang)}
                    className="flex items-center gap-2 px-4 py-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-sm text-xs font-bold transition-all border border-indigo-100 shadow-sm h-9 cursor-pointer"
                  >
                    <FileDown className="w-4 h-4" />
                    Cetak PDF
                  </button>
                </div>
              )}
            </div>

            {/* AI Saran KBLI (Cloudflare Workers AI, gratis) */}
            <div className="mb-4 bg-violet-50/60 border border-violet-200 rounded-sm p-4">
              <div className="flex items-center gap-2 mb-2">
                <Sparkles className="w-4 h-4 text-violet-600" />
                <span className="text-[13px] font-bold text-violet-900">Tanya AI — Saran KBLI</span>
                <span className="text-[11px] text-violet-500">(AI Cloudflare, gratis — hanya memilih dari daftar KBLI 2025)</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  rows={2}
                  placeholder='Jelaskan kegiatan usahanya, misal: "warung kopi di pinggir jalan" atau "jasa antar paket antar kota"'
                  className="flex-1 px-3 py-2 border border-violet-200 rounded-sm text-[13px] text-slate-700 outline-none focus:ring-1 focus:ring-violet-400 resize-none"
                  value={aiDeskripsi}
                  onChange={(e) => setAiDeskripsi(e.target.value)}
                />
                <button
                  onClick={askAi}
                  disabled={aiLoading || !aiDeskripsi.trim()}
                  className="px-4 py-2 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[13px] font-bold rounded-sm transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {aiLoading ? 'AI berpikir...' : 'Tanya AI'}
                </button>
              </div>
              {aiError && (
                <p className="mt-2 text-[12px] text-red-600">{aiError}</p>
              )}
              {aiSaran.length > 0 && (
                <div className="mt-3 space-y-2">
                  {aiSaran.map((s) => {
                    const sudahDipilih = selectedKblis.some((k) => k.kode === s.kode);
                    return (
                      <div key={s.kode} className="bg-white border border-violet-100 rounded-sm px-3 py-2 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-slate-800">
                            <span className="font-mono">{s.kode}</span> — {s.judul}
                          </p>
                          {s.alasan && (
                            <p className="text-[12px] text-slate-500 leading-relaxed">{s.alasan}</p>
                          )}
                        </div>
                        <button
                          onClick={() => addKbliBatch([s.kode])}
                          disabled={sudahDipilih || isAddingBatch}
                          className="px-3 py-1.5 bg-[#0c2444] hover:bg-[#16365f] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-sm transition-all flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {sudahDipilih ? 'Sudah dipilih' : 'Tambah'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Selected KBLIs List Table */}
            <div className="w-full bg-white border border-slate-200 rounded-sm overflow-hidden mb-2">
              <div className="overflow-x-auto">
                <table className="min-w-[600px] w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-[#fcfcfc] border-b border-slate-200">
                      <th className="px-4 py-2.5 font-bold text-slate-700 text-center w-12 border-r border-slate-200">No</th>
                      <th className="px-4 py-2.5 font-bold text-slate-700 text-center w-24 border-r border-slate-200">Kode KBLI</th>
                      <th className="px-4 py-2.5 font-bold text-slate-700 text-left w-64 border-r border-slate-200">Judul KBLI</th>
                      <th className="px-4 py-2.5 font-bold text-slate-700 text-left border-r border-slate-200">Uraian KBLI</th>
                      <th className="px-4 py-2.5 font-bold text-slate-700 text-center w-24">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {selectedKblis.map((kbli, idx) => (
                      <tr key={kbli.kode} className="hover:bg-slate-50/40">
                        <td className="px-4 py-3 text-center border-r border-slate-200 text-slate-600 align-top">{idx + 1}</td>
                        <td className="px-4 py-3 text-center border-r border-slate-200 font-mono text-slate-800 font-semibold align-top">{kbli.kode}</td>
                        <td className="px-4 py-3 border-r border-slate-200 font-bold text-slate-800 align-top">{kbli.judul}</td>
                        <td className="px-4 py-3 border-r border-slate-200 text-slate-600 text-[12px] leading-relaxed text-justify align-top">{kbli.uraian}</td>
                        <td className="px-4 py-3 text-center align-top whitespace-nowrap">
                          <button 
                            onClick={() => setViewingKbliKode(kbli.kode)}
                            className="p-1.5 hover:bg-teal-50 text-slate-400 hover:text-[#0c2444] rounded transition-all mr-1.5 cursor-pointer"
                            title="Lihat Rincian Ruang Lingkup"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button 
                            onClick={() => removeKbli(kbli.kode)}
                            className="p-1.5 hover:bg-red-50 text-slate-400 hover:text-red-500 rounded transition-all cursor-pointer"
                            title="Hapus KBLI"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {selectedKblis.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-center py-10 text-slate-400 italic">
                          Belum ada data KBLI terpilih. Silakan klik tombol "Tambah Data" di atas.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Verification footer notice */}
          <div className="bg-amber-50 border border-amber-100 p-4 rounded-sm flex gap-3 items-start shadow-sm mt-6">
            <Info className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <div className="text-[12px] text-amber-800 leading-relaxed font-sans">
              <p className="font-bold mb-1 uppercase tracking-tight">Catatan Verifikasi:</p>
              Simulasi ini mengacu pada aturan **OSS RBA**. Pastikan Ruang Lingkup yang diketik sesuai dengan kegiatan usaha yang akan dijalankan. Penentuan tingkat resiko ditetapkan secara sistem oleh OSS berdasarkan KBLI dan parameter skala usaha.
            </div>
          </div>
        </>
      )}

      {/* "TAMBAH DATA" Modal based on Screenshot 2 */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-4xl rounded-sm shadow-2xl border border-slate-200 flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="bg-[#0c2444] px-5 py-3 flex justify-between items-center text-white rounded-t-sm">
              <h3 className="text-sm font-bold tracking-wider">TAMBAH DATA</h3>
              <button 
                onClick={() => setIsAddModalOpen(false)}
                className="text-white hover:text-slate-200 text-2xl font-semibold focus:outline-none transition-colors"
              >
                &times;
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1">
              {/* Center Banner text */}
              <div className="text-center space-y-1 py-1">
                <h4 className="text-[18px] font-bold text-slate-800 uppercase tracking-widest leading-none">MAKSUD DAN TUJUAN</h4>
                <p className="text-[14px] font-bold text-slate-500 tracking-wide leading-none pt-1">(KBLI 2025)</p>
                <div className="border-b border-slate-350 w-full pt-3"></div>
              </div>

              {/* Search Bar */}
              <div className="max-w-md mx-auto">
                <div className="flex items-center border border-slate-300 rounded-md overflow-hidden shadow-sm focus-within:ring-2 focus-within:ring-[#0c2444]/30 focus-within:border-[#0c2444] transition-all">
                  <input
                    type="text"
                    placeholder="Cari..."
                    className="w-full px-3 py-2 text-[14px] font-medium text-slate-700 outline-none"
                    value={modalSearchTerm}
                    onChange={(e) => setModalSearchTerm(e.target.value)}
                    onKeyDown={handleModalKeyDown}
                  />
                  <button 
                    onClick={performModalSearch}
                    className="p-2.5 bg-slate-50 hover:bg-slate-100 border-l border-slate-300 text-slate-600 transition-colors focus:outline-none flex items-center justify-center shrink-0"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Loader during Batch Adds */}
              {isAddingBatch ? (
                <div className="p-16 flex flex-col items-center justify-center space-y-3">
                  <Loader2 className="w-8 h-8 text-[#0c2444] animate-spin" />
                  <p className="text-sm font-bold text-slate-600">Mengambil detail ruang lingkup KBLI dari DPB OSS...</p>
                </div>
              ) : (
                <>
                  {/* Results Table */}
                  <div className="border border-slate-200 rounded-sm overflow-hidden shadow-sm bg-white">
                    <div className="max-h-[550px] overflow-y-auto overflow-x-auto">
                      <table className="min-w-[600px] w-full text-left border-collapse text-[12px]">
                        <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 z-10">
                          <tr>
                            <th className="px-4 py-2 text-center w-12 border-r border-slate-200">
                              <input
                                type="checkbox"
                                className="w-4 h-4 text-[#0c2444] border-slate-300 rounded focus:ring-[#0c2444] cursor-pointer"
                                checked={paginatedResults.length > 0 && paginatedResults.every(r => searchCheckedKblis.includes(r.kode))}
                                onChange={handleToggleAllOnPage}
                              />
                            </th>
                            <th className="px-4 py-2 font-bold text-slate-700 text-center w-24 border-r border-slate-200">Kode KBLI</th>
                            <th className="px-4 py-2 font-bold text-slate-700 text-left w-52 border-r border-slate-200">Judul KBLI</th>
                            <th className="px-4 py-2 font-bold text-slate-700 text-left">Uraian KBLI</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {paginatedResults.map((item: any, index: number) => {
                            const itemKode = item.kode || item.code || item.id || `kbli-item-${index}`;
                            const isChecked = searchCheckedKblis.includes(itemKode) || searchCheckedKblis.includes(item.kode) || searchCheckedKblis.includes(item.code);
                            const judul = item.judul || item.name || item.title || '';
                            const uraian = item.uraian || item.description || '';
                            return (
                              <tr 
                                key={itemKode} 
                                onClick={() => handleToggleChecked(item.kode || item.code || itemKode)}
                                className={`hover:bg-slate-50 cursor-pointer transition-colors ${
                                  isChecked ? 'bg-[#0c2444]/5 hover:bg-[#0c2444]/10' : ''
                                }`}
                              >
                                <td className="px-4 py-2 text-center border-r border-slate-200" onClick={(e) => e.stopPropagation()}>
                                  <input
                                    type="checkbox"
                                    className="w-4 h-4 text-[#0c2444] border-slate-300 rounded focus:ring-[#0c2444] cursor-pointer"
                                    checked={isChecked}
                                    onChange={() => handleToggleChecked(item.kode || item.code || itemKode)}
                                  />
                                </td>
                                <td className="px-4 py-2 text-center border-r border-slate-200 font-mono font-bold text-slate-700">{item.kode || item.code || itemKode}</td>
                                <td className="px-4 py-2 border-r border-slate-200 font-bold text-slate-800">{judul}</td>
                                <td className="px-4 py-2 text-slate-600 leading-relaxed text-justify">{uraian}</td>
                              </tr>
                            );
                          })}
                          {paginatedResults.length === 0 && (
                            <tr key="empty-kbli-sug-row">
                              <td colSpan={4} className="text-center py-10 text-slate-400 italic">
                                Hasil pencarian tidak ditemukan. Silakan masukkan kata kunci lain.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Pagination according to Screenshot 2 */}
                  {totalPages > 1 && (
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
                      <span className="font-bold">Pergi ke halaman:</span>
                      <div className="flex flex-wrap items-center gap-1">
                        {getPageNumbers().map(pageNum => (
                          <button
                            key={pageNum}
                            onClick={() => setCurrentPage(pageNum)}
                            className={`px-2.5 py-1 border rounded-sm font-bold transition-all ${
                              currentPage === pageNum 
                                ? 'bg-[#0c2444] border-[#0c2444] text-white' 
                                : 'bg-white border-slate-200 text-[#0c2444] hover:bg-slate-50'
                            }`}
                          >
                            {pageNum}
                          </button>
                        ))}
                        {currentPage < totalPages && (
                          <button
                            onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                            className="px-2.5 py-1 border border-slate-200 bg-white rounded-sm text-[#0c2444] font-bold hover:bg-slate-50 transition-all"
                          >
                            Berikut &gt;
                          </button>
                        )}
                        <button
                          onClick={() => setCurrentPage(totalPages)}
                          className="px-2.5 py-1 border border-slate-200 bg-white rounded-sm text-[#0c2444] font-bold hover:bg-slate-50 transition-all"
                        >
                          Terakhir &gt;&gt;
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="px-5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-[12px] font-bold rounded shadow-sm hover:shadow transition-all uppercase"
              >
                BATAL
              </button>
              <button
                type="button"
                disabled={searchCheckedKblis.length === 0 || isAddingBatch}
                onClick={() => addKbliBatch(searchCheckedKblis)}
                className="px-5 py-1.5 bg-[#0c2444] hover:bg-[#16365f] disabled:opacity-50 disabled:cursor-not-allowed text-white text-[12px] font-bold rounded shadow-sm hover:shadow transition-all uppercase"
              >
                TAMBAH
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saved Records History Modal */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-350">
          <div className="bg-white w-full max-w-lg rounded-xl shadow-xl overflow-hidden animate-in zoom-in-95 duration-200 border border-slate-200">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                  <History className="w-4 h-4 text-[#0c2444]" />
                  Riwayat Saran Tersimpan
                </h3>
                <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-200">
                  Cloudflare D1
                </span>
              </div>
              <button 
                onClick={() => setShowHistoryModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-lg"
              >
                &times;
              </button>
            </div>
            <div className="p-6 max-h-96 overflow-y-auto space-y-3">
              {isLoadingRecords ? (
                <div className="text-center py-8 text-slate-400 text-sm">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Memuat riwayat saran...
                  </span>
                </div>
              ) : savedRecords.length === 0 ? (
                <div className="text-center py-8 text-slate-400 italic text-sm">
                  Belum ada riwayat saran yang tersimpan di database D1.
                </div>
              ) : (
                savedRecords.map(rec => (
                   <div 
                     key={rec.id}
                     onClick={() => handleLoadRecord(rec)}
                     className="p-4 bg-slate-50/50 hover:bg-slate-100 border border-slate-100 hover:border-slate-300 rounded-lg cursor-pointer transition-all flex items-center justify-between group"
                   >
                     <div>
                       <div className="font-bold text-sm text-slate-800 uppercase mb-0.5">{rec.nama}</div>
                       <div className="flex gap-3 text-xs text-slate-500">
                         <span>Skala: <strong className="text-slate-700">{rec.kelompokUsaha}</strong></span>
                         <span>•</span>
                         <span>{rec.selectedItems?.length || 0} KBLI</span>
                       </div>
                       <div className="text-[10px] text-emerald-700 mt-1 font-mono flex items-center gap-1">
                         <span>Database D1 • {new Date(rec.updatedAt).toLocaleString('id-ID')}</span>
                       </div>
                     </div>
                     <button
                       onClick={(e) => handleDeleteRecord(rec.id, e)}
                       className="p-2 text-slate-450 hover:text-red-500 hover:bg-red-50 rounded-full transition-all opacity-0 group-hover:opacity-100"
                       title="Hapus Riwayat"
                     >
                       <Trash2 className="w-4 h-4" />
                     </button>
                   </div>
                ))
              )}
            </div>
            <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setShowHistoryModal(false)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-lg uppercase tracking-wide transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scope Details Modal (Eye Button) */}
      {viewingKbliKode && (() => {
        const kbli = selectedKblis.find(k => k.kode === viewingKbliKode);
        if (!kbli) return null;
        
        return (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-250">
            <div className="bg-white w-full max-w-5xl rounded-sm shadow-2xl border border-slate-200 flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200">
              {/* Modal Header */}
              <div className="bg-[#0c2444] px-5 py-3 flex justify-between items-center text-white rounded-t-sm">
                <div className="flex items-center gap-2">
                  <Eye className="w-5 h-5 text-white animate-pulse" />
                  <h3 className="text-sm font-bold tracking-wider">RINCIAN RUANG LINGKUP & DETAIL KBLI</h3>
                </div>
                <button 
                  onClick={() => setViewingKbliKode(null)}
                  className="text-white hover:text-slate-200 text-2xl font-semibold focus:outline-none transition-colors"
                >
                  &times;
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-slate-50/50">
                {/* Title Card */}
                <div className="bg-white border border-slate-200 rounded-sm p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="bg-[#0c2444] text-white font-bold px-3.5 py-1.5 rounded-sm text-base shrink-0 mt-0.5">
                      {kbli.kode}
                    </div>
                    <div>
                      <h4 className="text-[16px] font-bold text-slate-800 leading-snug">{kbli.judul}</h4>
                      <p className="text-[12px] text-slate-500 mt-1 leading-relaxed text-justify max-w-3xl">{kbli.uraian}</p>
                    </div>
                  </div>
                  
                  <div className="bg-indigo-50/40 border border-indigo-100 rounded-sm p-3 flex flex-col items-center shrink-0 min-w-[150px]">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">Jumlah Ruang Lingkup</span>
                    <div className="mt-1 text-lg font-bold text-indigo-600">
                      {kbli.scopes?.length || 0}
                    </div>
                  </div>
                </div>

                {/* Scopes Table of this KBLI */}
                <div className="bg-white border border-slate-200 rounded-sm overflow-hidden shadow-sm">
                  <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-[12px] font-bold text-slate-800 uppercase tracking-wider">
                      Tabel Ruang Lingkup Usaha ({kbli.scopes?.length || 0} Baris)
                    </span>
                    <button
                      onClick={() => addKbliScope(kbli.kode)}
                      className="px-3 py-1.5 bg-[#0c2444] text-white hover:bg-[#16365f] rounded-sm text-[11px] font-bold tracking-wider flex items-center gap-1.5 transition-colors uppercase"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tambah
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-[600px] w-full text-left border-collapse text-[13px]">
                      <thead>
                        <tr className="bg-slate-50/50 border-b border-slate-200">
                          <th className="px-4 py-2.5 font-bold text-slate-600 tracking-wider w-12 text-center border-r border-slate-150">No</th>
                          <th className="px-5 py-2.5 font-bold text-slate-600 tracking-wider border-r border-slate-150">Ruang Lingkup Usaha</th>
                          <th className="px-5 py-2.5 font-bold text-slate-600 tracking-wider w-40 border-r border-slate-150">Tingkat Risiko</th>
                          <th className="px-4 py-2.5 font-bold text-slate-600 tracking-wider w-40 text-center border-r border-slate-150">Izin / Perizinan Berusaha</th>
                          <th className="px-3 py-2.5 font-bold text-slate-600 tracking-wider w-16 text-center">Hapus</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-150">
                        {kbli.scopes?.map((scope, index) => {
                          const risk = scope.tingkatResiko;
                          const perizinan = scope.izin;

                          let riskColor = "bg-slate-100 text-slate-800 border-slate-200";
                          if (risk === "Rendah") riskColor = "bg-emerald-50 text-emerald-800 border-emerald-100";
                          else if (risk === "Menengah Rendah") riskColor = "bg-sky-50 text-sky-800 border-sky-100";
                          else if (risk === "Menengah Tinggi") riskColor = "bg-amber-50 text-amber-800 border-amber-100";
                          else if (risk === "Tinggi") riskColor = "bg-rose-50 text-rose-800 border-rose-100";

                          const isFailedScope = !scope?.ruangLingkup || scope.ruangLingkup.includes("Gagal membaca") || scope.ruangLingkup.includes("Belum tersedia") || scope.ruangLingkup === "-";

                          return (
                            <tr key={index} className="hover:bg-slate-50/30 group">
                              <td className="px-4 py-3 text-center border-r border-slate-150 text-slate-400 font-mono align-top text-xs pt-4">{index + 1}</td>
                              <td className="px-3 py-3 border-r border-slate-150 align-top">
                                <textarea
                                  placeholder="Input manual ruang lingkup..."
                                  className="w-full px-3 py-2 border border-slate-200/50 rounded-sm text-[13px] focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all resize-none h-14 group-hover:border-slate-300/50 shadow-sm"
                                  value={scope.ruangLingkup}
                                  onChange={(e) => updateKbliScopeField(kbli.kode, index, "ruangLingkup", e.target.value)}
                                />
                              </td>
                              <td className="px-3 py-3 border-r border-slate-150 align-top">
                                <select
                                  className="w-full px-2 py-2 border border-slate-200/50 rounded-sm text-[13px] focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all bg-white group-hover:border-slate-300/50 shadow-sm"
                                  value={risk}
                                  onChange={(e) => updateKbliScopeField(kbli.kode, index, "tingkatResiko", e.target.value)}
                                >
                                  {RISK_LEVELS.map(l => (
                                    <option key={l.value} value={l.value}>{l.label}</option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-3 align-top text-center text-xs text-slate-700 border-r border-slate-150">
                                <input
                                  type="text"
                                  className="w-full px-3 py-2 border border-slate-200/50 rounded-sm text-[13px] focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all bg-white group-hover:border-slate-300/50 shadow-sm"
                                  value={perizinan}
                                  onChange={(e) => updateKbliScopeField(kbli.kode, index, "izin", e.target.value)}
                                />
                              </td>
                              <td className="px-3 py-3 align-top text-center">
                                <button
                                  onClick={() => removeKbliScope(kbli.kode, index)}
                                  className="p-1.5 hover:bg-red-50 text-slate-400 hover:text-red-500 rounded transition-all cursor-pointer"
                                  title="Hapus"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Notes Container */}
                <div className="bg-white border border-slate-200 rounded-sm p-5 shadow-sm">
                  <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">Catatan KBLI</label>
                  <textarea
                    placeholder="Tambahkan catatan khusus / tambahan regulasi pelaksana untuk KBLI ini (opsional)..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-sm text-[13px] focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all resize-none min-h-[70px]"
                    value={kbli.catatan || ''}
                    onChange={(e) => updateKbliCatatan(kbli.kode, e.target.value)}
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="bg-slate-50 px-6 py-4 flex justify-end border-t border-slate-200 gap-3">
                <button
                  onClick={() => setViewingKbliKode(null)}
                  className="px-5 py-2.5 bg-[#0c2444] hover:bg-[#16365f] text-white font-bold text-sm rounded-sm transition-all shadow-sm"
                >
                  SIMPAN & TUTUP
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </PageContainer>
  );
};

export default KBLISuggestions;
