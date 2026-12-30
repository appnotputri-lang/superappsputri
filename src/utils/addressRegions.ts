import { toTitleCase } from '../../utils/formatters';

export type RegionOption = { id: string; name: string };
export type RegionLevel = 'provinsi' | 'kabupaten' | 'kecamatan' | 'kelurahan';
const cache = new Map<string, Promise<RegionOption[]>>();

// The selector and OCR share the same static lists. Only a parent ID from
// a previously loaded list may be included in a request.
export function loadRegions(level: RegionLevel, parentId = ''): Promise<RegionOption[]> {
  if (level !== 'provinsi' && !/^\d+$/.test(parentId)) return Promise.resolve([]);
  const path = parentId ? level + '/' + parentId : level;
  const cached = cache.get(path);
  if (cached) return cached;
  const pending = fetch('https://ibnux.github.io/data-indonesia/' + path + '.json', {
    signal: AbortSignal.timeout(8000),
  }).then(async response => {
    if (!response.ok) throw new Error('Daftar wilayah tidak tersedia.');
    const items: { id: string; nama: string }[] = await response.json();
    const options = items.map(item => ({ id: String(item.id), name: toTitleCase(item.nama.trim()) }));
    if (level === 'kelurahan') {
      if (parentId === '3174010' && !options.some(v => v.name.toUpperCase() === 'SRENGSENG')) {
        options.push({ id: '3174010002', name: 'Srengseng' });
      }
      options.sort((a, b) => a.name.localeCompare(b.name));
    }
    return options;
  }).catch(error => {
    cache.delete(path);
    throw error;
  });
  cache.set(path, pending);
  return pending;
}

const normalized = (value: string) => value.toUpperCase().replace(/^KAB\.?\s+/, 'KABUPATEN ').replace(/[^A-Z0-9]/g, '');

export function findRegion(options: RegionOption[], value = '') {
  const key = normalized(value);
  return key ? options.find(option => normalized(option.name) === key) : undefined;
}

function matchReadings(options: RegionOption[], readings: string[]) {
  const exact = readings.map(value => findRegion(options, value)).filter(Boolean);
  if (exact.length) return new Set(exact).size === 1 ? exact[0] : undefined;
  // Accept a short stray OCR fragment only if the remaining complete
  // place name identifies exactly one option in the selected parent.
  const matches = options.filter(option => readings.some(value => {
    const trimmed = value.replace(/\s+(?:[A-Z]{1,2}|\d)$/, '');
    return trimmed.length >= 5 && normalized(trimmed) === normalized(option.name);
  }));
  return matches.length === 1 ? matches[0] : undefined;
}

export async function resolveKtpRegions(readings: {
  provinces: string[]; cities: string[]; districts: string[]; villages: string[];
}) {
  const result: Partial<Record<'province' | 'city' | 'kecamatan' | 'kelurahan', string>> = {};
  if (!readings.provinces.length) return result;
  try {
    const p = matchReadings(await loadRegions('provinsi'), readings.provinces);
    if (!p) return result;
    result.province = p.name;
    if (!readings.cities.length) return result;
    const r = matchReadings(await loadRegions('kabupaten', p.id), readings.cities);
    if (!r) return result;
    result.city = r.name;
    if (!readings.districts.length) return result;
    const d = matchReadings(await loadRegions('kecamatan', r.id), readings.districts);
    if (!d) return result;
    result.kecamatan = d.name;
    if (!readings.villages.length) return result;
    const v = matchReadings(await loadRegions('kelurahan', d.id), readings.villages);
    if (v) result.kelurahan = v.name;
  } catch {
    // Keep verified parents when the next list is unavailable.
  }
  return result;
}
