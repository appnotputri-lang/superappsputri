// Peta Lokasi Usaha — gambar batas usaha (polygon) di peta lalu unduh
// Shapefile ZIP (.shp/.shx/.dbf/.prj/.cpg, WGS 84 / EPSG:4326) untuk
// diunggah manual di OSS lewat pilihan Polygon. Cara kerja mengikuti
// tool DPB UNPAD: cari lokasi (opsional) -> gambar polygon -> unduh ZIP.
// Peta: Leaflet + Leaflet.draw (allowIntersection: false, min 3 titik).
// Export: @mapbox/shp-write (write) + JSZip (tambah .prj WGS84 + .cpg UTF-8).
// Luas memakai @turf/area (m2), centroid memakai @turf/centroid.
// Redeploy trigger 2026-12-09: menu belum live (bundle produksi masih lama).
import React, { useCallback, useEffect, useRef, useState } from 'react';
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

type NominatimItem = {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
};

type Stats = {
  count: number;
  totalArea: number;
  centroid: [number, number] | null; // [lat, lng]
};

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('id-ID');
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
      { pemrakarsa, kegiatan, provinsi, keterangan, layer: layerName },
      tahun,
    );
    const totalArea = features.reduce((s, f) => s + (f.properties.AREA || 0), 0);
    const c = centroid(features[0]);
    const [lng, lat] = c.geometry.coordinates as [number, number];
    setStats({ count: layers.length, totalArea, centroid: [lat, lng] });
  }, [pemrakarsa, kegiatan, provinsi, keterangan, layerName, tahun]);

  // Inisialisasi peta (sekali).
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
    });
    mapRef.current = map;

    const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      crossOrigin: true,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    });
    const esri = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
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
      fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=id&accept-language=id&q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' } },
      )
        .then((r) => (r.ok ? r.json() : []))
        .then((items: NominatimItem[]) => {
          setSearchResults(Array.isArray(items) ? items : []);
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
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setNotice('Browser tidak mendukung geolocation.');
      return;
    }
    setNotice('Mencari lokasi Anda…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        flyToLatLng(pos.coords.latitude, pos.coords.longitude, 16);
        setNotice('');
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
        { pemrakarsa, kegiatan, provinsi, keterangan, layer: layerName },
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
        ['Keterangan', keterangan || '-'],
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
              dari data perusahaan yang sedang dibuka, masih bisa diubah.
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
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">KETERANGAN</span>
                <input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} placeholder="Keterangan (opsional)" className={inputCls} />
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
