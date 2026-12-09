import React, { useEffect, useMemo, useState } from 'react';
import { Search, Database, Copy, Check, ChevronLeft, ChevronRight, Loader2, AlertTriangle, BookOpen, X } from 'lucide-react';

interface KbliLevelItem {
  code: string;
  title: string;
  description?: string;
  kategori_code?: string;
  golongan_pokok_code?: string;
  golongan_code?: string;
}

interface BlegalRecord {
  kode: string;
  padanan?: string;
  jenisPerubahan?: string;
  skalaRisiko?: Record<string, string[]>;
  perizinan?: string[];
  jangkaWaktu?: string[];
}

interface KelompokView {
  code: string;
  title: string;
  description: string;
  kategoriLetter: string;
  kategoriName: string;
  golonganPokokCode: string;
  golonganPokokTitle: string;
  golonganCode: string;
  golonganTitle: string;
  subgolonganCode: string;
  subgolonganTitle: string;
  padanan: string[];
  jenisPerubahan: string;
  skalaRisiko: Record<string, string[]>;
  perizinan: string[];
  jangkaWaktu: string[];
  haystack: string;
}

const DATA_BASE = '/data/kbli-2025';
const PAGE_SIZE = 20;
const SKALA_USAHA = ['mikro', 'kecil', 'menengah', 'besar'] as const;
const RISIKO_LEVELS = ['Rendah', 'Menengah Rendah', 'Menengah Tinggi', 'Tinggi'];
const PERIZINAN_OPTIONS = ['NIB', 'Izin', 'Sertifikat Standar'];
// Kata pengisi yang sering diketik pengguna tapi tidak ada di data.
const SEARCH_FILLERS = new Set(['kbli', 'kode']);

function jenisBadgeClass(jenis: string): string {
  if (jenis.startsWith('Hapus')) return 'bg-red-50 text-red-700 border-red-200';
  if (jenis === 'Tetap') return 'bg-slate-50 text-slate-600 border-slate-200';
  if (jenis.includes('Recoding')) return 'bg-amber-50 text-amber-700 border-amber-200';
  if (jenis.startsWith('Gabung')) return 'bg-blue-50 text-blue-700 border-blue-200';
  if (jenis.startsWith('Pecah')) return 'bg-violet-50 text-violet-700 border-violet-200';
  if (jenis.startsWith('Kode/Cakupan Baru')) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

// Pecah kata kunci jadi kata-kata (buang kata pengisi seperti "kbli").
// Tiap kata harus muncul di salah satu field item (AND antar kata),
// jadi urutan kata bebas — "rambut pangkas" tetap ketemu.
function parseSearchQuery(term: string): { words: string[]; phrase: string } {
  const phrase = term.toLowerCase().trim().replace(/\s+/g, ' ');
  const words = phrase.split(' ').filter((w) => w && !SEARCH_FILLERS.has(w));
  return { words, phrase: words.join(' ') };
}

// Skor relevansi: kode persis > awalan kode > frasa di judul > semua kata di judul > field lain.
function searchScore(it: { code: string; title: string }, words: string[], phrase: string): number {
  if (words.length === 0) return 0;
  if (words.length === 1 && it.code === words[0]) return 100;
  if (words.length === 1 && it.code.startsWith(words[0])) return 80;
  const title = it.title.toLowerCase();
  if (phrase && title.includes(phrase)) return 60;
  if (words.every((w) => title.includes(w))) return 50;
  return 10;
}

function pageList(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [...new Set([1, total, current - 1, current, current + 1])]
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  for (let i = 0; i < pages.length; i++) {
    if (i > 0 && pages[i] - pages[i - 1] > 1) out.push('…');
    out.push(pages[i]);
  }
  return out;
}

async function fetchJson<T>(file: string): Promise<T> {
  const res = await fetch(`${DATA_BASE}/${file}`);
  if (!res.ok) throw new Error(`Gagal memuat ${file} (HTTP ${res.status})`);
  return res.json() as Promise<T>;
}

export const Kbli2025: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<KelompokView[]>([]);
  const [categories, setCategories] = useState<KbliLevelItem[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [jenisFilter, setJenisFilter] = useState('');
  const [risikoFilter, setRisikoFilter] = useState('');
  const [perizinanFilter, setPerizinanFilter] = useState('');
  const [blegalWarning, setBlegalWarning] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [kategori, golPokok, golongan, subgolongan, kelompok] = await Promise.all([
          fetchJson<KbliLevelItem[]>('01_kategori.json'),
          fetchJson<KbliLevelItem[]>('02_golongan_pokok.json'),
          fetchJson<KbliLevelItem[]>('03_golongan.json'),
          fetchJson<KbliLevelItem[]>('04_subgolongan.json'),
          fetchJson<KbliLevelItem[]>('05_kelompok.json'),
        ]);
        if (cancelled) return;
        // Data tambahan (padanan 2020, jenis perubahan, risiko, perizinan)
        // dimuat terpisah: kalau gagal, menu tetap jalan dengan data dasar.
        let blegalByCode = new Map<string, BlegalRecord>();
        try {
          const blegal = await fetchJson<BlegalRecord[]>('blegal-kbli.json');
          blegalByCode = new Map(blegal.map((b) => [b.kode, b]));
        } catch {
          if (!cancelled) setBlegalWarning(true);
        }
        if (cancelled) return;
        const kategoriByCode = new Map(kategori.map((k) => [k.code, k]));
        const golPokokByCode = new Map(golPokok.map((k) => [k.code, k]));
        const golonganByCode = new Map(golongan.map((k) => [k.code, k]));
        const subgolByCode = new Map(subgolongan.map((k) => [k.code, k]));
        const views: KelompokView[] = kelompok.map((k) => {
          const gp = golPokokByCode.get(k.code.slice(0, 2));
          const kat = gp?.kategori_code ? kategoriByCode.get(gp.kategori_code) : undefined;
          const gol = golonganByCode.get(k.code.slice(0, 3));
          const sub = subgolByCode.get(k.code.slice(0, 4));
          const b = blegalByCode.get(k.code);
          const padananList = (b?.padanan || '').split('\n').map((s) => s.trim()).filter(Boolean);
          const view: KelompokView = {
            code: k.code,
            title: k.title,
            description: k.description || '',
            kategoriLetter: kat?.code || '',
            kategoriName: kat?.title || '',
            golonganPokokCode: gp?.code || '',
            golonganPokokTitle: gp?.title || '',
            golonganCode: gol?.code || '',
            golonganTitle: gol?.title || '',
            subgolonganCode: sub?.code || '',
            subgolonganTitle: sub?.title || '',
            padanan: padananList,
            jenisPerubahan: b?.jenisPerubahan || '',
            skalaRisiko: b?.skalaRisiko || {},
            perizinan: b?.perizinan || [],
            jangkaWaktu: b?.jangkaWaktu || [],
            haystack: '',
          };
          // Semua teks yang bisa dicari (kode, judul, uraian, hierarki,
          // padanan 2020, jenis perubahan, perizinan, jangka waktu).
          view.haystack = [
            view.code, view.title, view.description,
            view.kategoriName, view.golonganPokokTitle, view.golonganTitle, view.subgolonganTitle,
            padananList.join(' '), view.jenisPerubahan,
            view.perizinan.join(' '), view.jangkaWaktu.join(' '),
          ].join(' ').toLowerCase();
          return view;
        });
        setCategories(kategori);
        setItems(views);
        setLoading(false);
      } catch (e: any) {
        if (cancelled) return;
        setError(e?.message || 'Gagal memuat data KBLI 2025.');
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const { words, phrase } = parseSearchQuery(searchTerm);
    const list = items.filter((it) => {
      if (categoryFilter && it.kategoriLetter !== categoryFilter) return false;
      if (jenisFilter && it.jenisPerubahan !== jenisFilter) return false;
      if (risikoFilter && !Object.values(it.skalaRisiko).some((arr) => (arr || []).includes(risikoFilter))) return false;
      if (perizinanFilter && !it.perizinan.some((p) => p === perizinanFilter || p.startsWith(perizinanFilter))) return false;
      if (words.length === 0) return true;
      return words.every((w) => it.haystack.includes(w));
    });
    if (words.length === 0) return list;
    // Urutkan berdasarkan relevansi: kode persis/awalan dulu, lalu judul, lalu field lain.
    return list
      .map((it) => ({ it, score: searchScore(it, words, phrase) }))
      .sort((a, b) => b.score - a.score || a.it.code.localeCompare(b.it.code))
      .map(({ it }) => it);
  }, [items, searchTerm, categoryFilter, jenisFilter, risikoFilter, perizinanFilter]);

  const jenisOptions = useMemo(
    () => [...new Set(items.map((it) => it.jenisPerubahan).filter((j) => j))].sort(),
    [items]
  );

  const hasActiveFilter = Boolean(searchTerm.trim() || categoryFilter || jenisFilter || risikoFilter || perizinanFilter);

  const handleResetFilters = () => {
    setSearchTerm('');
    setCategoryFilter('');
    setJenisFilter('');
    setRisikoFilter('');
    setPerizinanFilter('');
    setCurrentPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(currentPage, totalPages);
  const paginated = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const handleSearch = (value: string) => {
    setSearchTerm(value);
    setCurrentPage(1);
  };

  const handleCategory = (value: string) => {
    setCategoryFilter(value);
    setCurrentPage(1);
  };

  const handleJenis = (value: string) => {
    setJenisFilter(value);
    setCurrentPage(1);
  };

  const handleRisiko = (value: string) => {
    setRisikoFilter(value);
    setCurrentPage(1);
  };

  const handlePerizinan = (value: string) => {
    setPerizinanFilter(value);
    setCurrentPage(1);
  };

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((c) => (c === code ? null : c)), 1500);
    } catch {
      // Clipboard tidak tersedia (mis. konteks non-HTTPS): abaikan diam-diam.
    }
  };

  if (loading) {
    return (
      <div className="w-[94%] xl:w-[92%] max-w-none mx-auto space-y-6 px-2 sm:px-4 py-4 pb-12">
        <div className="bg-white border border-slate-200/90 rounded-xl p-8 shadow-xs flex items-center justify-center gap-3 text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span className="text-sm font-medium">Memuat data KBLI 2025…</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-[94%] xl:w-[92%] max-w-none mx-auto space-y-6 px-2 sm:px-4 py-4 pb-12">
        <div className="bg-white border border-red-200 rounded-xl p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-800">Data KBLI 2025 tidak bisa dimuat</h3>
              <p className="text-xs text-slate-500 mt-1">{error}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-4 py-2 rounded-lg cursor-pointer"
              >
                Muat Ulang Halaman
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-[94%] xl:w-[92%] max-w-none mx-auto space-y-6 px-2 sm:px-4 py-4 pb-12">
      {/* Header */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-5 shadow-xs">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center shrink-0">
            <Database className="w-6 h-6 text-teal-600" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">KBLI 2025</h1>
            <p className="text-xs text-slate-500 font-normal mt-0.5">
              Direktori Klasifikasi Baku Lapangan Usaha Indonesia 2025 — cari kode kelompok usaha
              (5 digit) beserta uraian, padanan KBLI 2020, jenis perubahan, tingkat risiko,
              dan perizinan berusaha.
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                {items.length.toLocaleString('id-ID')} Kelompok
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-50 text-slate-600 border border-slate-200">
                {categories.length} Kategori
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-50 text-slate-600 border border-slate-200">
                {filtered.length.toLocaleString('id-ID')} hasil tampil
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Pencarian */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Cari kode, judul, uraian, padanan 2020, perizinan… contoh: 46100, 96111, pangkas rambut, SIUPMSE"
              className="w-full border border-slate-200 rounded-lg pl-9 pr-3 py-2.5 text-sm bg-white focus:border-teal-600 focus:outline-none"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => handleCategory(e.target.value)}
            className="border border-slate-200 rounded-lg px-3 py-2.5 text-sm bg-white focus:border-teal-600 focus:outline-none cursor-pointer"
          >
            <option value="">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>
          <select
            value={jenisFilter}
            onChange={(e) => handleJenis(e.target.value)}
            className="border border-slate-200 rounded-lg px-3 py-2.5 text-sm bg-white focus:border-teal-600 focus:outline-none cursor-pointer"
            title="Filter berdasarkan jenis perubahan dari KBLI 2020"
          >
            <option value="">Semua Jenis Perubahan</option>
            {jenisOptions.map((j) => (
              <option key={j} value={j}>
                {j === '-' ? 'Tanpa keterangan (-)' : j}
              </option>
            ))}
          </select>
          <select
            value={risikoFilter}
            onChange={(e) => handleRisiko(e.target.value)}
            className="border border-slate-200 rounded-lg px-3 py-2.5 text-sm bg-white focus:border-teal-600 focus:outline-none cursor-pointer"
            title="Filter berdasarkan tingkat risiko (di salah satu skala usaha)"
          >
            <option value="">Semua Tingkat Risiko</option>
            {RISIKO_LEVELS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <select
            value={perizinanFilter}
            onChange={(e) => handlePerizinan(e.target.value)}
            className="border border-slate-200 rounded-lg px-3 py-2.5 text-sm bg-white focus:border-teal-600 focus:outline-none cursor-pointer"
            title="Filter berdasarkan perizinan berusaha yang dibutuhkan"
          >
            <option value="">Semua Perizinan</option>
            {PERIZINAN_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg px-3 py-2.5 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" /> Reset
            </button>
          )}
        </div>
        {blegalWarning && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Data tambahan (padanan KBLI 2020, jenis perubahan, risiko, perizinan) tidak bisa
            dimuat — menampilkan data dasar KBLI 2025 saja.
          </p>
        )}
      </div>

      {/* Hasil */}
      {paginated.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-xl p-8 shadow-xs text-center">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700 mt-3">Tidak ada hasil</p>
          <p className="text-xs text-slate-500 mt-1">
            Coba kata kunci lain atau ubah filter kategori.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {paginated.map((it) => {
            const expanded = expandedCode === it.code;
            return (
              <div key={it.code} className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-teal-700 bg-teal-50 border border-teal-200 rounded-md px-2 py-0.5">
                        {it.code}
                      </span>
                      {it.kategoriLetter && (
                        <span className="text-[11px] font-semibold text-slate-500 bg-slate-50 border border-slate-200 rounded-full px-2 py-0.5">
                          {it.kategoriLetter} — {it.kategoriName}
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-slate-800 tracking-tight mt-2">{it.title}</h3>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {it.golonganPokokCode} {it.golonganPokokTitle}
                      {it.golonganTitle ? ` › ${it.golonganCode} ${it.golonganTitle}` : ''}
                      {it.subgolonganTitle ? ` › ${it.subgolonganCode} ${it.subgolonganTitle}` : ''}
                    </p>
                    {it.description && (
                      <p className={`text-xs text-slate-500 mt-2 leading-relaxed ${expanded ? '' : 'line-clamp-2'}`}>
                        {it.description}
                      </p>
                    )}
                    {it.description && it.description.length > 180 && (
                      <button
                        type="button"
                        onClick={() => setExpandedCode(expanded ? null : it.code)}
                        className="text-xs font-semibold text-teal-700 hover:text-teal-800 mt-1 cursor-pointer"
                      >
                        {expanded ? 'Tutup uraian' : 'Lihat uraian lengkap'}
                      </button>
                    )}
                    {(it.jenisPerubahan || it.padanan.length > 0 || it.perizinan.length > 0 || it.jangkaWaktu.length > 0 || Object.keys(it.skalaRisiko).length > 0) && (
                      <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {it.jenisPerubahan && it.jenisPerubahan !== '-' && (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${jenisBadgeClass(it.jenisPerubahan)}`}>
                              {it.jenisPerubahan}
                            </span>
                          )}
                          {it.perizinan.map((p) => (
                            <span key={p} className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                              {p}
                            </span>
                          ))}
                          {it.jangkaWaktu.length > 0 && (
                            <span className="text-[11px] text-slate-500">
                              Jangka waktu: {it.jangkaWaktu.join(', ')}
                            </span>
                          )}
                        </div>
                        {it.padanan.length > 0 && (
                          <p className="text-[11px] text-slate-500 leading-relaxed">
                            <span className="font-semibold text-slate-600">Padanan KBLI 2020: </span>
                            {it.padanan.map((p) => (
                              <span key={p} className="block">
                                {p}
                              </span>
                            ))}
                          </p>
                        )}
                        {Object.keys(it.skalaRisiko).length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {SKALA_USAHA.map((skala) => (
                              <div key={skala} className="bg-slate-50 border border-slate-100 rounded-lg px-2 py-1.5">
                                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                                  {skala === 'menengah' ? 'Menengah' : skala.charAt(0).toUpperCase() + skala.slice(1)}
                                </p>
                                <p className="text-[11px] font-semibold text-slate-600 leading-snug">
                                  {(it.skalaRisiko[skala] || []).join(', ') || '—'}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(it.code)}
                    title="Salin kode KBLI"
                    className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer"
                  >
                    {copiedCode === it.code ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-teal-600" /> Disalin
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Salin Kode
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200/90 rounded-xl px-4 py-3 shadow-xs">
          <span className="text-xs text-slate-500">
            Halaman {page} dari {totalPages.toLocaleString('id-ID')} — {filtered.length.toLocaleString('id-ID')} hasil
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setCurrentPage(page - 1)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-1.5 disabled:opacity-40 cursor-pointer disabled:cursor-default"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Sebelumnya
            </button>
            {pageList(page, totalPages).map((p, i) =>
              p === '…' ? (
                <span key={`gap-${i}`} className="text-xs text-slate-400 px-1">
                  …
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => setCurrentPage(p)}
                  className={`min-w-7 h-7 px-2 text-xs font-bold rounded-lg border cursor-pointer ${
                    p === page
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {p}
                </button>
              )
            )}
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setCurrentPage(page + 1)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-1.5 disabled:opacity-40 cursor-pointer disabled:cursor-default"
            >
              Berikutnya <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Sumber data */}
      <p className="text-[11px] text-slate-400 text-center leading-relaxed">
        Sumber data: KBLI 2025, Badan Pusat Statistik (publikasi 24 Desember 2025),
        via github.com/tiomultazem/kbli-2025. Data tambahan (padanan KBLI 2020, jenis
        perubahan, tingkat risiko, perizinan, jangka waktu) via github.com/brofatkur/blegal-kbli.
        Data diekstrak otomatis dari dokumen resmi BPS.
      </p>
    </div>
  );
};
