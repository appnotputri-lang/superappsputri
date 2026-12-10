import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { KbliModal } from './KbliModal';
import type { KbliItem } from '../../types';

interface KbliPickerModalProps {
  /** Judul di header modal, mis. "TAMBAH DATA KBLI (PENDIRIAN PT)". */
  title: string;
  /** Daftar KBLI 2025 (1.559 kode) yang sudah dimuat form. */
  pickerItems: KbliItem[];
  /** Kode KBLI yang sudah ada di form — tidak ditambahkan dua kali. */
  selectedCodes: string[];
  /** Dipanggil dengan item terpilih (sudah ber-id baru) untuk ditambahkan ke form. */
  onAdd: (items: KbliItem[]) => void;
}

const PAGE_SIZE = 10;

const getPageNumbers = (total: number, current: number): number[] => {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 3) return [1, 2, 3, 4, 5];
  if (current >= total - 2) return [total - 4, total - 3, total - 2, total - 1, total];
  return [current - 2, current - 1, current, current + 1, current + 2];
};

/**
 * Tombol "Tambah Data" + modal KBLI yang sama dengan RUPS LB
 * (search, tabel centang, pagination, TAMBAH TERPILIH).
 * State modal (search, hasil, centang, halaman) tinggal di sini.
 */
export const KbliPickerModal: React.FC<KbliPickerModalProps> = ({
  title,
  pickerItems,
  selectedCodes,
  onAdd,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<KbliItem[]>([]);
  const [checkedCodes, setCheckedCodes] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);

  const search = (term: string) => {
    // onSearch dipanggil tanpa argumen oleh tombol kaca pembesar di modal,
    // jadi selalu pakai teks di kotak search — jangan pernah simpan objek event.
    const q = typeof term === 'string' ? term : searchTerm;
    setSearchTerm(q);
    if (!q.trim()) {
      setResults([]);
      return;
    }
    const query = q.toLowerCase().trim();
    setResults(
      pickerItems.filter((k: any) =>
        (k.code || k.kode || '').toLowerCase().includes(query) ||
        (k.name || k.judul || k.title || '').toLowerCase().includes(query)
      )
    );
    setCurrentPage(1);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') search(searchTerm);
  };

  const totalPages = Math.ceil(results.length / PAGE_SIZE);
  const paginatedResults = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return results.slice(start, start + PAGE_SIZE);
  }, [results, currentPage]);
  const pageNumbers = useMemo(
    () => getPageNumbers(totalPages, currentPage),
    [totalPages, currentPage]
  );

  const toggleKbli = (code: string) => {
    setCheckedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const toggleAllOnPage = () => {
    const pageCodes = paginatedResults.map((k: any) => k.code || k.kode);
    const allChecked =
      pageCodes.length > 0 && pageCodes.every((c) => checkedCodes.includes(c));
    setCheckedCodes((prev) =>
      allChecked
        ? prev.filter((c) => !pageCodes.includes(c))
        : [...new Set([...prev, ...pageCodes])]
    );
  };

  const handleAddBatch = () => {
    if (checkedCodes.length === 0) {
      alert('Pilih setidaknya satu KBLI untuk ditambahkan.');
      return;
    }
    const itemsToAdd: KbliItem[] = pickerItems
      .filter((k: any) => checkedCodes.includes(k.code || k.kode))
      .map((k: any) => ({
        id: crypto.randomUUID(),
        code: k.code || k.kode || '',
        name: k.name || k.judul || k.title || '',
        description: k.description || k.uraian || '',
        categoryLetter: k.categoryLetter || '',
        categoryName: k.categoryName || '',
        uraian: k.uraian || k.description || '',
      }));
    const unique = itemsToAdd.filter((k) => !selectedCodes.includes(k.code));
    if (unique.length > 0) onAdd(unique);
    setCheckedCodes([]);
    setIsOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="px-4 py-2 bg-[#0c2444] hover:bg-[#16365f] text-white text-[13px] font-bold rounded-sm transition-all focus:outline-none flex items-center gap-1.5"
      >
        <Plus className="w-4 h-4" /> Tambah Data
      </button>
      <KbliModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={title}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        onKeyDown={handleKeyDown}
        onSearch={() => search(searchTerm)}
        paginatedResults={paginatedResults}
        checkedKblis={checkedCodes}
        onToggleAllOnPage={toggleAllOnPage}
        onToggleKbli={toggleKbli}
        totalPages={totalPages}
        pageNumbers={pageNumbers}
        currentPage={currentPage}
        setCurrentPage={setCurrentPage}
        onAddBatch={handleAddBatch}
      />
    </>
  );
};
