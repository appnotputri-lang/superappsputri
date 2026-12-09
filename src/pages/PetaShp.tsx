// Peta Lokasi Usaha — gambar batas usaha (polygon) di peta lalu unduh
// Shapefile ZIP (.shp/.shx/.dbf/.prj/.cpg, WGS 84 / EPSG:4326) untuk
// diunggah manual di OSS lewat pilihan Polygon. Cara kerja mengikuti
// tool DPB UNPAD: cari lokasi (opsional) -> gambar polygon -> unduh ZIP.
// Peta: Leaflet + Leaflet.draw (allowIntersection: false, min 3 titik).
// Export: @mapbox/shp-write (write) + JSZip (tambah .prj WGS84 + .cpg UTF-8).
// Luas memakai @turf/area (m2), centroid memakai @turf/centroid.
// Redeploy trigger 2026-12-09: menu belum live (bundle produksi masih lama).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-draw';
import 'leaflet-draw/dist/leaflet.draw.css';
import area from '@turf/area';
import centroid from '@turf/centroid';
import shpwrite from '@mapbox/shp-write';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { jsPDF } from 'jspdf';
import { toPng } from 'html-to-image';
import {
  MapPin,
  Search,
  LocateFixed,
  Download,
  Printer,
  Layers,
  Info,
  X,
} from 'lucide-react';

const WGS84_PRJ =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.017453292519943295]]';
const SHP_BASENAME = 'tapak-proyek';
const DEFAULT_CENTER: [number, number] = [-6.9, 107.6]; // Bandung
const DEFAULT_ZOOM = 12;

type NominatimAddress = {
  road?: string;
  house_number?: string;
  village?: string;
  suburb?: string;
  neighbourhood?: string;
  town?: string;
  municipality?: string;
  city_district?: string;
  city?: string;
  county?: string;
  state?: string;
  postcode?: string;
};

type NominatimItem = {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: NominatimAddress;
};

type Stats = {
  count: number;
  totalArea: number;
  centroid: [number, number] | null; // [lat, lng]
};

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('id-ID');
}

// Petakan komponen alamat Nominatim ke jenjang alamat Indonesia.
// Catatan: tidak semua jenjang selalu ada di data OpenStreetMap —
// kecamatan sering kosong; field di panel bisa diisi manual.
function pickAddress(a?: NominatimAddress): {
  jalan: string;
  kelurahan: string;
  kecamatan: string;
  kota: string;
  provinsi: string;
  kodePos: string;
} | null {
  if (!a) return null;
  const jalan = [a.road, a.house_number ? `No. ${a.house_number}` : ''].filter(Boolean).join(' ');
  return {
    jalan,
    kelurahan: a.village || a.suburb || a.neighbourhood || '',
    kecamatan: a.town || a.municipality || a.city_district || '',
    kota: a.city || a.county || '',
    provinsi: a.state || '',
    kodePos: a.postcode || '',
  };
}

function composeAlamatText(a: {
  jalan: string;
  kelurahan: string;
  kecamatan: string;
  kota: string;
  provinsi: string;
  kodePos: string;
}): string {
  const parts = [a.jalan, a.kelurahan, a.kecamatan, a.kota].filter(Boolean);
  const prov = [a.provinsi, a.kodePos].filter(Boolean).join(' ');
  if (prov) parts.push(prov);
  return parts.join(', ');
}

// KETERANGAN di file SHP = catatan user + alamat otomatis (bila ada).
function composeKeterangan(keterangan: string, alamatText: string): string {
  const k = keterangan.trim();
  if (k && alamatText) return `${k} — ${alamatText}`;
  return k || alamatText;
}

// "lat, lon" -> koordinat (untuk reverse-geocode yang lebih akurat).
function parseKoordinat(q: string): { lat: number; lon: number } | null {
  const m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const lat = parseFloat(m[1]);
  const lon = parseFloat(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

function ringToGeoJsonCoords(latlngs: L.LatLng[]): number[][] {
  const ring = latlngs.map((ll) => [ll.lng, ll.lat]);
  if (ring.length > 0) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push([...first]);
  }
  return ring;
}

function buildFeatures(
  layers: L.Polygon[],
  attrs: { pemrakarsa: string; kegiatan: string; provinsi: string; keterangan: string; layer: string },
  tahun: number,
) {
  return layers.map((layer) => {
    const latlngs = (layer.getLatLngs() as L.LatLng[][])[0] || [];
    const coords = ringToGeoJsonCoords(latlngs);
    const feature: any = {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [coords] },
      properties: {
        PEMRAKARSA: attrs.pemrakarsa || '',
        KEGIATAN: attrs.kegiatan || '',
        PROVINSI: attrs.provinsi || '',
        KETERANGAN: attrs.keterangan || '',
        TAHUN: tahun,
        LAYER: attrs.layer || 'Tapak Proyek',
        AREA: 0,
      },
    };
    feature.properties.AREA = Math.round(area(feature));
    return feature;
  });
}

function writeShapefile(props: any[], geoms: number[][][][]): Promise<{ shp: DataView; shx: DataView; dbf: DataView }> {
  return new Promise((resolve, reject) => {
    (shpwrite as any).write(props, 'POLYGON', geoms, (err: any, files: any) => {
      if (err) reject(err);
      else resolve(files);
    });
  });
}

export function PetaShp({ companyData }: { companyData?: any }) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const drawnRef = useRef<L.FeatureGroup | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const prefilledRef = useRef(false);

  const [pemrakarsa, setPemrakarsa] = useState('');
  const [kegiatan, setKegiatan] = useState('');
  const [provinsi, setProvinsi] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [layerName, setLayerName] = useState('Tapak Proyek');
  const [stats, setStats] = useState<Stats>({ count: 0, totalArea: 0, centroid: null });
  const [polygons, setPolygons] = useState<L.Polygon[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<NominatimItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [notice, setNotice] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState('');
  const [printing, setPrinting] = useState(false);

  // Alamat lokasi otomatis (terisi saat memilih hasil cari / Lokasi Saya).
  const [alamatJalan, setAlamatJalan] = useState('');
  const [kelurahan, setKelurahan] = useState('');
  const [kecamatan, setKecamatan] = useState('');
  const [kota, setKota] = useState('');
  const [kodePos, setKodePos] = useState('');

  const alamatText = useMemo(
    () => composeAlamatText({ jalan: alamatJalan, kelurahan, kecamatan, kota, provinsi, kodePos }),
    [alamatJalan, kelurahan, kecamatan, kota, provinsi, kodePos],
  );
  // KETERANGAN di file SHP = catatan user + alamat otomatis (bila ada).
  const keteranganGabungan = useMemo(
    () => composeKeterangan(keterangan, alamatText),
    [keterangan, alamatText],
  );

  const applyAddress = (addr?: NominatimAddress) => {
    const p = pickAddress(addr);
    if (!p) return;
    setAlamatJalan(p.jalan);
    setKelurahan(p.kelurahan);
    setKecamatan(p.kecamatan);
    setKota(p.kota);
    setProvinsi(p.provinsi);
    setKodePos(p.kodePos);
  };

  const tahun = new Date().getFullYear();

  // Prefill dari data perusahaan yang sedang dibuka di app (bila ada).
  useEffect(() => {
    if (prefilledRef.current || !companyData) return;
    prefilledRef.current = true;
    if (companyData.companyName) setPemrakarsa(String(companyData.companyName));
    const firstKbli = Array.isArray(companyData.kbliItems) ? companyData.kbliItems[0] : null;
    if (firstKbli?.name) setKegiatan(String(firstKbli.name));
    if (companyData.provinsi) setProvinsi(String(companyData.provinsi));
  }, [companyData]);

  const recomputeStats = useCallback(() => {
    const group = drawnRef.current;
    if (!group) return;
    const layers = group.getLayers().filter((l): l is L.Polygon => (l as L.Polygon).getLatLngs !== undefined);
    setPolygons(layers);
    if (layers.length === 0) {
      setStats({ count: 0, totalArea: 0, centroid: null });
      return;
    }
    const features = buildFeatures(
      layers,
      { pemrakarsa, kegiatan, provinsi, keterangan: keteranganGabungan, layer: layerName },
      tahun,
    );
    const totalArea = features.reduce((s, f) => s + (f.properties.AREA || 0), 0);
    const c = centroid(features[0]);
    const [lng, lat] = c.geometry.coordinates as [number, number];
    setStats({ count: layers.length, totalArea, centroid: [lat, lng] });
  }, [pemrakarsa, kegiatan, provinsi, keteranganGabungan, layerName, tahun]);

  // Inisialisasi peta (sekali).
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
      // Maks. zoom 20 (tile di atas 19 diperbesar dari zoom 19) supaya
      // polygon kecil (belasan m²) masih bisa digambar dengan presisi.
      maxZoom: 20,
    });
    mapRef.current = map;

    const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 20,
      maxNativeZoom: 19,
      crossOrigin: true,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    });
    const esri = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 20,
        maxNativeZoom: 19,
        crossOrigin: true,
        attribution: 'Esri, Maxar, Earthstar Geographics',
      },
    );
    osm.addTo(map);
    L.control.layers({ 'Peta (OSM)': osm, 'Satelit (Esri)': esri }).addTo(map);

    const drawnItems = new L.FeatureGroup();
    map.addLayer(drawnItems);
    drawnRef.current = drawnItems;

    const drawControl = new L.Control.Draw({
      position: 'topleft',
      draw: {
        polygon: {
          allowIntersection: false,
          showArea: true,
          shapeOptions: { color: '#0f766e', weight: 3, fillOpacity: 0.15 },
        },
        marker: false,
        circle: false,
        circlemarker: false,
        rectangle: false,
        polyline: false,
      },
      edit: {
        featureGroup: drawnItems,
        // JANGAN pakai `edit: true` — Leaflet.draw melakukan
        // `options.edit.selectedPathOptions = ...` sehingga boolean `true`
        // melempar "Cannot create property 'selectedPathOptions' on boolean 'true'".
        // Objek kosong aman: Leaflet.draw mengisi selectedPathOptions default.
        edit: {},
        remove: true,
      },
    });
    map.addControl(drawControl);

    const onChange = () => recomputeStats();
    map.on('draw:created', (e: any) => {
      drawnItems.addLayer(e.layer);
      onChange();
    });
    map.on('draw:edited', onChange);
    map.on('draw:deleted', onChange);

    const t = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      window.clearTimeout(t);
      map.remove();
      mapRef.current = null;
      drawnRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hitung ulang saat atribut berubah (AREA tidak berubah, tapi centroid/label ikut).
  useEffect(() => {
    recomputeStats();
  }, [recomputeStats]);

  // Pencarian lokasi (Nominatim, min 3 karakter, debounce 500ms).
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    const t = window.setTimeout(() => {
      // Koordinat "lat, lon" langsung reverse-geocode (lebih akurat + dapat alamat).
      const koord = parseKoordinat(q);
      const url = koord
        ? `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${koord.lat}&lon=${koord.lon}&addressdetails=1&accept-language=id`
        : `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=id&addressdetails=1&accept-language=id&q=${encodeURIComponent(q)}`;
      fetch(url, { headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : []))
        .then((data: any) => {
          const items: NominatimItem[] = Array.isArray(data)
            ? data
            : data && data.place_id
              ? [data as NominatimItem]
              : [];
          setSearchResults(items);
          setShowResults(true);
        })
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, 500);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  const flyToLatLng = (lat: number, lng: number, zoom = 16) => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo([lat, lng], zoom, { duration: 1 });
    if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
    markerRef.current = L.circleMarker([lat, lng], {
      radius: 8,
      color: '#0f766e',
      weight: 3,
      fillColor: '#14b8a6',
      fillOpacity: 0.8,
    }).addTo(map);
  };

  const handleSelectResult = (item: NominatimItem) => {
    const lat = parseFloat(item.lat);
    const lng = parseFloat(item.lon);
    if (Number.isFinite(lat) && Number.isFinite(lng)) flyToLatLng(lat, lng, 16);
    setSearchQuery(item.display_name.split(',').slice(0, 2).join(','));
    setShowResults(false);
    setNotice('');
    applyAddress(item.address);
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setNotice('Browser tidak mendukung geolocation.');
      return;
    }
    setNotice('Mencari lokasi Anda…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        flyToLatLng(latitude, longitude, 16);
        setNotice('');
        fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&addressdetails=1&accept-language=id`,
          { headers: { Accept: 'application/json' } },
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((item: any) => {
            if (item?.address) applyAddress(item.address);
            if (item?.display_name) setSearchQuery(String(item.display_name).split(',').slice(0, 2).join(','));
          })
          .catch(() => {});
      },
      () => setNotice('Tidak bisa mengambil lokasi. Pastikan izin lokasi di browser diaktifkan.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleClearAll = () => {
    drawnRef.current?.clearLayers();
    recomputeStats();
    setExportMsg('');
  };

  const handleExport = async () => {
    if (stats.count === 0) return;
    setExporting(true);
    setExportMsg('');
    try {
      const layers = drawnRef.current
        ? drawnRef.current.getLayers().filter((l): l is L.Polygon => (l as L.Polygon).getLatLngs !== undefined)
        : [];
      if (layers.length === 0) throw new Error('Belum ada polygon yang digambar.');
      const features = buildFeatures(
        layers,
        { pemrakarsa, kegiatan, provinsi, keterangan: keteranganGabungan, layer: layerName },
        tahun,
      );
      const props = features.map((f) => f.properties);
      const geoms = features.map((f) => f.geometry.coordinates);
      const files = await writeShapefile(props, geoms);
      const toU8 = (dv: DataView) => new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
      const zip = new JSZip();
      zip.file(`${SHP_BASENAME}.shp`, toU8(files.shp), { binary: true });
      zip.file(`${SHP_BASENAME}.shx`, toU8(files.shx), { binary: true });
      zip.file(`${SHP_BASENAME}.dbf`, toU8(files.dbf), { binary: true });
      zip.file(`${SHP_BASENAME}.prj`, WGS84_PRJ);
      zip.file(`${SHP_BASENAME}.cpg`, 'UTF-8');
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      saveAs(blob, `${SHP_BASENAME}.zip`);
      setExportMsg(
        `Berhasil mengunduh ${SHP_BASENAME}.zip (${layers.length} polygon). Unggah file ini di OSS lewat pilihan Polygon.`,
      );
    } catch (e: any) {
      setExportMsg(`Gagal membuat ZIP: ${e?.message || 'error tidak diketahui'}`);
    } finally {
      setExporting(false);
    }
  };

  const handlePrintPdf = async () => {
    setPrinting(true);
    try {
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();
      let y = 16;
      doc.setFontSize(16);
      doc.text('Ringkasan Peta Lokasi Usaha', 14, y);
      y += 8;
      doc.setFontSize(10);
      doc.text(`Tanggal: ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`, 14, y);
      y += 8;
      // Coba sertakan gambar peta; bila gagal, lanjut tanpa gambar.
      try {
        if (mapElRef.current) {
          const dataUrl = await toPng(mapElRef.current, { cacheBust: true, pixelRatio: 1 });
          const imgW = pageW - 28;
          const imgH = (imgW * mapElRef.current.clientHeight) / Math.max(1, mapElRef.current.clientWidth);
          if (y + imgH > 270) {
            doc.addPage();
            y = 16;
          }
          doc.addImage(dataUrl, 'PNG', 14, y, imgW, Math.min(imgH, 120));
          y += Math.min(imgH, 120) + 8;
        }
      } catch {
        // lanjut tanpa gambar peta
      }
      const lines: Array<[string, string]> = [
        ['Pemrakarsa', pemrakarsa || '-'],
        ['Kegiatan', kegiatan || '-'],
        ['Provinsi', provinsi || '-'],
        ['Alamat', alamatText || '-'],
        ['Keterangan', keteranganGabungan || '-'],
        ['Layer', layerName],
        ['Tahun', String(tahun)],
        ['Jumlah polygon', String(stats.count)],
        ['Total luas', `${fmtNum(stats.totalArea)} m² (${(stats.totalArea / 10000).toLocaleString('id-ID', { maximumFractionDigits: 2 })} ha)`],
        ['Centroid', stats.centroid ? `${stats.centroid[0].toFixed(6)}, ${stats.centroid[1].toFixed(6)}` : '-'],
      ];
      doc.setFontSize(11);
      lines.forEach(([label, value]) => {
        if (y > 275) {
          doc.addPage();
          y = 16;
        }
        doc.setFont('helvetica', 'bold');
        doc.text(`${label}:`, 14, y);
        doc.setFont('helvetica', 'normal');
        doc.text(doc.splitTextToSize(value, pageW - 60), 58, y);
        y += 7;
      });
      polygons.forEach((layer, idx) => {
        const latlngs = (layer.getLatLngs() as L.LatLng[][])[0] || [];
        if (y > 260) {
          doc.addPage();
          y = 16;
        }
        y += 4;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.text(`Polygon ${idx + 1} — ${latlngs.length} titik`, 14, y);
        y += 7;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        latlngs.forEach((ll) => {
          if (y > 280) {
            doc.addPage();
            y = 16;
          }
          doc.text(`  ${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}`, 14, y);
          y += 5;
        });
      });
      doc.save('ringkasan-peta-lokasi-usaha.pdf');
    } finally {
      setPrinting(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600';

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white">
            <MapPin size={20} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Peta Lokasi Usaha (SHP)</h1>
            <p className="mt-1 text-sm text-slate-600">
              Gambar batas lokasi usaha di peta, lalu unduh Shapefile ZIP (.shp, .shx, .dbf, .prj, .cpg — WGS 84 /
              EPSG:4326) untuk diunggah manual di OSS lewat pilihan Polygon. Pemeriksaan tata ruang dilakukan di OSS.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Peta */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
          <div className="relative mb-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setShowResults(true);
                  }}
                  onFocus={() => searchResults.length > 0 && setShowResults(true)}
                  placeholder="Cari lokasi (min. 3 karakter)… contoh: Bandung Barat"
                  className={`${inputCls} pl-9 pr-8`}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults([]);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                    aria-label="Hapus pencarian"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={handleLocateMe}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-teal-600 px-3 py-2 text-sm font-medium text-teal-700 hover:bg-teal-50"
              >
                <LocateFixed size={16} />
                Lokasi Saya
              </button>
            </div>
            {showResults && searchResults.length > 0 && (
              <ul className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                {searchResults.map((item) => (
                  <li key={item.place_id}>
                    <button
                      type="button"
                      onClick={() => handleSelectResult(item)}
                      className="block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-teal-50"
                    >
                      {item.display_name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {searching && <p className="mt-1 text-xs text-slate-500">Mencari…</p>}
            {notice && <p className="mt-1 text-xs text-amber-700">{notice}</p>}
          </div>

          <div ref={mapElRef} className="z-0 h-[520px] w-full overflow-hidden rounded-xl border border-slate-200" />
          <p className="mt-2 text-xs text-slate-500">
            Langkah 2 — klik ikon polygon di kiri atas peta, tandai sudut-sudut area (min. 3 titik), lalu klik Finish.
            Garis yang berpotongan ditolak. Titik bisa diedit dan polygon bisa dihapus lewat toolbar yang sama.
          </p>

          <div className="mt-3 grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">Jumlah Polygon</p>
              <p className="text-lg font-bold text-slate-900">{stats.count}</p>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">Total Luas</p>
              <p className="text-lg font-bold text-slate-900">{fmtNum(stats.totalArea)} m²</p>
              <p className="text-xs text-slate-500">
                {(stats.totalArea / 10000).toLocaleString('id-ID', { maximumFractionDigits: 2 })} ha
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">Centroid (polygon 1)</p>
              <p className="text-sm font-bold text-slate-900">
                {stats.centroid ? `${stats.centroid[0].toFixed(6)}, ${stats.centroid[1].toFixed(6)}` : '—'}
              </p>
            </div>
          </div>
        </div>

        {/* Atribut + unduh */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">Atribut SHP (DBF)</h2>
            <p className="mt-1 text-xs text-slate-500">
              Atribut ini tersimpan di file .dbf (nama field maks. 10 karakter). Pemrakarsa dan Kegiatan terisi awal
              dari data perusahaan yang sedang dibuka, masih bisa diubah. Alamat terisi otomatis saat memilih hasil
              cari atau Lokasi Saya.
            </p>
            <div className="mt-3 space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">PEMRAKARSA</span>
                <input value={pemrakarsa} onChange={(e) => setPemrakarsa(e.target.value)} placeholder="Nama perusahaan / pemrakarsa" className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">KEGIATAN</span>
                <input value={kegiatan} onChange={(e) => setKegiatan(e.target.value)} placeholder="Kegiatan usaha (KBLI)" className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">PROVINSI</span>
                <input value={provinsi} onChange={(e) => setProvinsi(e.target.value)} placeholder="Provinsi lokasi usaha" className={inputCls} />
              </label>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs font-bold text-slate-700">Alamat Lokasi (otomatis)</p>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                  Terisi saat memilih hasil cari atau Lokasi Saya. Bisa diubah manual; kecamatan kadang kosong bila
                  datanya tidak ada di OpenStreetMap.
                </p>
                <div className="mt-2 space-y-3">
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-slate-600">ALAMAT (JALAN)</span>
                    <input value={alamatJalan} onChange={(e) => setAlamatJalan(e.target.value)} placeholder="Jalan / alamat" className={inputCls} />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-600">KELURAHAN</span>
                      <input value={kelurahan} onChange={(e) => setKelurahan(e.target.value)} placeholder="Kelurahan / desa" className={inputCls} />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-600">KECAMATAN</span>
                      <input value={kecamatan} onChange={(e) => setKecamatan(e.target.value)} placeholder="Kecamatan" className={inputCls} />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-600">KOTA / KABUPATEN</span>
                      <input value={kota} onChange={(e) => setKota(e.target.value)} placeholder="Kota / kabupaten" className={inputCls} />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-600">KODE POS</span>
                      <input value={kodePos} onChange={(e) => setKodePos(e.target.value)} placeholder="Kode pos" className={inputCls} />
                    </label>
                  </div>
                </div>
              </div>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">KETERANGAN</span>
                <input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} placeholder="Keterangan (opsional)" className={inputCls} />
                {alamatText && (
                  <span className="mt-1 block text-[11px] leading-snug text-slate-500">
                    KETERANGAN di file SHP: {keteranganGabungan}
                  </span>
                )}
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">LAYER</span>
                <input value={layerName} onChange={(e) => setLayerName(e.target.value)} className={inputCls} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600">TAHUN</span>
                  <input value={tahun} readOnly className={`${inputCls} bg-slate-50 text-slate-500`} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600">AREA (m²)</span>
                  <input value={fmtNum(stats.totalArea)} readOnly className={`${inputCls} bg-slate-50 text-slate-500`} />
                </label>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <button
              type="button"
              onClick={handleExport}
              disabled={stats.count === 0 || exporting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <Download size={16} />
              {exporting ? 'Membuat ZIP…' : 'Unduh SHP ZIP'}
            </button>
            {stats.count === 0 && (
              <p className="mt-2 text-xs text-amber-700">Gambar minimal 1 polygon dulu untuk mengunduh.</p>
            )}
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={printing}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer size={16} />
              {printing ? 'Membuat PDF…' : 'Print PDF (Ringkasan Peta)'}
            </button>
            {stats.count > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="mt-2 w-full rounded-lg px-4 py-2 text-sm text-red-600 hover:bg-red-50"
              >
                Hapus Semua Polygon
              </button>
            )}
            {exportMsg && (
              <p className={`mt-3 text-xs ${exportMsg.startsWith('Gagal') ? 'text-red-600' : 'text-teal-700'}`}>{exportMsg}</p>
            )}
            <div className="mt-3 flex gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <Info size={14} className="mt-0.5 shrink-0 text-slate-400" />
              <p>
                File ZIP berisi {SHP_BASENAME}.shp, .shx, .dbf, .prj, .cpg (WGS 84 / EPSG:4326). Unggah di OSS lewat
                pilihan Polygon. Untuk penapisan lingkungan, sesuaikan atribut dengan template OSS untuk layer yang
                dipilih.
              </p>
            </div>
            <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
              <Layers size={14} />
              Basemap: Peta (OSM) / Satelit (Esri) — ganti lewat kontrol layer di kanan atas peta.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
