// Loader bersama untuk picker KBLI di draf akta (Pendirian PT, Pendirian CV,
// modal KBLI RUPS LB): data KBLI 2025 baru (1.559 kode, uraian lebih lengkap)
// dari public/data/kbli-2025/05_kelompok.json, dipetakan ke bentuk KbliItem
// yang dipakai picker lama. Bila fetch gagal, fallback ke KBLI_DATA lama
// (1.538 kode) supaya picker tetap berfungsi.
import { KBLI_DATA } from '../../utils/kbliData';
import type { KbliItem } from '../../types';

// Peta kode lama -> kategori (huruf + nama) dari data lama; dipakai untuk
// mengisi categoryLetter/categoryName item baru.
const CATEGORY_BY_CODE = new Map<string, { letter: string; name: string }>();
const CATEGORY_NAME_BY_LETTER = new Map<string, string>();
// Peta golongan (2 digit pertama kode) -> huruf kategori, diturunkan dari
// data lama itu sendiri. Penting: data lama memakai struktur kategori KBLI
// 2025 (J = penerbitan/penyiaran, K = telekomunikasi/TI, L = keuangan, dst.),
// BUKAN struktur KBLI 2020 (J = informasi & komunikasi, K = keuangan).
// Setiap golongan di data lama memetakan ke tepat satu huruf.
const LETTER_BY_DIVISION = new Map<string, string>();
for (const item of KBLI_DATA as KbliItem[]) {
  if (item.code && item.categoryLetter) {
    CATEGORY_BY_CODE.set(item.code, {
      letter: item.categoryLetter.toUpperCase(),
      name: item.categoryName || '',
    });
    const div = item.code.slice(0, 2);
    if (!LETTER_BY_DIVISION.has(div)) LETTER_BY_DIVISION.set(div, item.categoryLetter.toUpperCase());
  }
  if (item.categoryLetter && item.categoryName) {
    CATEGORY_NAME_BY_LETTER.set(item.categoryLetter.toUpperCase(), item.categoryName);
  }
}

// Golongan (2 digit pertama kode) -> huruf kategori.
// Utama: peta yang diturunkan dari data lama (struktur KBLI 2025).
// Cadangan: rentang baku KBLI 2020, hanya untuk golongan yang tidak ada di
// data lama sama sekali. Diverifikasi: aturan ini mereproduksi
// categoryLetter semua 1.538 kode lama.
export function deriveCategoryLetter(code: string): string {
  const fromData = LETTER_BY_DIVISION.get(code.slice(0, 2));
  if (fromData) return fromData;
  const div = parseInt(code.slice(0, 2), 10);
  if (Number.isNaN(div)) return '';
  if (div >= 1 && div <= 3) return 'A';
  if (div >= 5 && div <= 9) return 'B';
  if (div >= 10 && div <= 33) return 'C';
  if (div === 35) return 'D';
  if (div >= 36 && div <= 39) return 'E';
  if (div >= 41 && div <= 43) return 'F';
  if (div >= 45 && div <= 47) return 'G';
  if (div >= 49 && div <= 53) return 'H';
  if (div >= 55 && div <= 56) return 'I';
  if (div >= 58 && div <= 63) return 'J';
  if (div >= 64 && div <= 66) return 'K';
  if (div === 68) return 'L';
  if (div >= 69 && div <= 75) return 'M';
  if (div >= 77 && div <= 82) return 'N';
  if (div === 84) return 'O';
  if (div === 85) return 'P';
  if (div >= 86 && div <= 88) return 'Q';
  if (div >= 90 && div <= 93) return 'R';
  if (div >= 94 && div <= 96) return 'S';
  if (div >= 97 && div <= 98) return 'T';
  if (div === 99) return 'U';
  return '';
}

export function mapKbli2025ToPickerItems(raw: any[]): KbliItem[] {
  if (!Array.isArray(raw)) return [...KBLI_DATA] as KbliItem[];
  const items: KbliItem[] = [];
  const seen = new Set<string>();
  for (const k of raw) {
    const code = String(k?.code || '').trim();
    if (!/^\d{5}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    const known = CATEGORY_BY_CODE.get(code);
    const letter = known?.letter || deriveCategoryLetter(code);
    const name = known?.name || (letter ? CATEGORY_NAME_BY_LETTER.get(letter) || '' : '');
    items.push({
      id: `kbli-${code}`,
      code,
      name: String(k?.title || ''),
      description: String(k?.description || ''),
      categoryLetter: letter,
      categoryName: name,
      uraian: String(k?.description || ''),
    });
  }
  items.sort((a, b) => a.code.localeCompare(b.code));
  return items.length > 0 ? items : ([...KBLI_DATA] as KbliItem[]);
}

let kbli2025PickerPromise: Promise<KbliItem[]> | null = null;

export function loadKbli2025PickerItems(): Promise<KbliItem[]> {
  if (!kbli2025PickerPromise) {
    kbli2025PickerPromise = fetch('/data/kbli-2025/05_kelompok.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((arr) => mapKbli2025ToPickerItems(arr))
      .catch(() => [...KBLI_DATA] as KbliItem[]);
  }
  return kbli2025PickerPromise;
}
