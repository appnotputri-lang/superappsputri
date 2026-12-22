// Peta Lokasi Usaha — gambar batas usaha (polygon) di peta lalu unduh
// Shapefile ZIP (.shp/.shx/.dbf/.prj/.cpg, WGS 84 / EPSG:4326) untuk
// diunggah manual di OSS lewat pilihan Polygon. Cara kerja mengikuti
// tool DPB UNPAD: cari lokasi (opsional) -> gambar polygon -> unduh ZIP.
// Peta: Leaflet + Leaflet.draw (allowIntersection: false, min 3 titik).
// Export: @mapbox/shp-write (write) + JSZip (tambah .prj WGS84 + .cpg UTF-8).
// Luas memakai @turf/area (m2), centroid memakai @turf/centroid.
// Print PDF A3 via jsPDF + html-to-image (gaya QGIS: peta putih + polygon
// merah arsir silang + grid DMS, kompas + skala di atas peta, kolom kanan,
// inset peta jalan, tabel DMS hal. 2).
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
  Upload,
  Printer,
  Layers,
  Info,
  X,
} from 'lucide-react';

// ---- Upload polygon: Shapefile ZIP (.shp) / GeoJSON ----
// Ring hasil parse = daftar [lat, lng] (ring luar saja; lubang diabaikan
// karena export SHP app ini juga hanya menulis ring luar).
type LatLngRing = Array<[number, number]>;

function ringFromLngLat(coords: any[]): LatLngRing | null {
  if (!Array.isArray(coords) || coords.length < 3) return null;
  const ring: LatLngRing = [];
  for (const c of coords) {
    if (!Array.isArray(c) || c.length < 2) return null;
    const lng = Number(c[0]);
    const lat = Number(c[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    ring.push([lat, lng]);
  }
  // Buang titik penutup yang sama dengan titik awal.
  if (ring.length > 1) {
    const [fLat, fLng] = ring[0];
    const [lLat, lLng] = ring[ring.length - 1];
    if (fLat === lLat && fLng === lLng) ring.pop();
  }
  return ring.length >= 3 ? ring : null;
}

function ringsFromGeoJsonGeometry(geom: any, out: LatLngRing[]) {
  if (!geom || typeof geom !== 'object') return;
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
    const ring = ringFromLngLat(geom.coordinates[0] || []);
    if (ring) out.push(ring);
  } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    for (const poly of geom.coordinates) {
      const ring = ringFromLngLat((poly && poly[0]) || []);
      if (ring) out.push(ring);
    }
  } else if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
    for (const g of geom.geometries) ringsFromGeoJsonGeometry(g, out);
  }
}

function parseGeoJsonRings(text: string): LatLngRing[] {
  const data = JSON.parse(text);
  const out: LatLngRing[] = [];
  if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) {
    for (const f of data.features) ringsFromGeoJsonGeometry(f?.geometry, out);
  } else if (data?.type === 'Feature') {
    ringsFromGeoJsonGeometry(data.geometry, out);
  } else {
    ringsFromGeoJsonGeometry(data, out);
  }
  return out;
}

// Parser .shp minimal untuk shape Polygon (5), PolygonZ (15), PolygonM (25).
function parseShpRings(buffer: ArrayBuffer): LatLngRing[] {
  const dv = new DataView(buffer);
  if (buffer.byteLength < 100 || dv.getInt32(0, false) !== 9994) {
    throw new Error('File .shp tidak valid.');
  }
  const rings: LatLngRing[] = [];
  let offset = 100;
  while (offset + 8 <= buffer.byteLength) {
    const contentWords = dv.getInt32(offset + 4, false);
    const contentStart = offset + 8;
    const contentBytes = contentWords * 2;
    if (contentBytes < 4 || contentStart + contentBytes > buffer.byteLength) break;
    const shapeType = dv.getInt32(contentStart, true);
    if (shapeType === 5 || shapeType === 15 || shapeType === 25) {
      // bbox 4 double, lalu numParts + numPoints (int32 LE).
      const numParts = dv.getInt32(contentStart + 36, true);
      const numPoints = dv.getInt32(contentStart + 40, true);
      const partsStart = contentStart + 44;
      const pointsStart = partsStart + numParts * 4;
      const partStarts: number[] = [];
      for (let i = 0; i < numParts; i++) partStarts.push(dv.getInt32(partsStart + i * 4, true));
      const points: Array<[number, number]> = [];
      for (let i = 0; i < numPoints; i++) {
        const x = dv.getFloat64(pointsStart + i * 16, true);
        const y = dv.getFloat64(pointsStart + i * 16 + 8, true);
        points.push([y, x]); // [lat, lng]
      }
      // Ring pertama tiap record = ring luar; ring berikutnya lubang/bagian
      // lain. Bagian terpisah yang tidak di dalam ring pertama ikut diambil.
      const recordRings: LatLngRing[] = [];
      for (let i = 0; i < numParts; i++) {
        const start = partStarts[i];
        const end = i + 1 < numParts ? partStarts[i + 1] : numPoints;
        let ring = points.slice(start, end);
        if (ring.length > 1) {
          const [fLat, fLng] = ring[0];
          const [lLat, lLng] = ring[ring.length - 1];
          if (fLat === lLat && fLng === lLng) ring = ring.slice(0, -1);
        }
        if (ring.length >= 3) recordRings.push(ring);
      }
      recordRings.forEach((ring, idx) => {
        if (idx === 0) {
          rings.push(ring);
          return;
        }
        // Lewati lubang (titik pertamanya di dalam ring luar pertama).
        const outer = recordRings[0];
        const [py, px] = ring[0];
        let inside = false;
        for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
          const [yi, xi] = outer[i];
          const [yj, xj] = outer[j];
          if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (!inside) rings.push(ring);
      });
    }
    offset = contentStart + contentBytes;
  }
  return rings;
}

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

// ---------- PDF A3 (Peta Lokasi Usaha, gaya QGIS) ----------
// A3 landscape (420 x 297 mm): peta putih + polygon merah arsir silang +
// grid DMS (derajat, seperti "107°3'43\"E / 6°47'53\"S"), kompas + skala di
// kiri atas peta, kolom kanan (judul RIK, KETERANGAN, alamat, inset peta
// jalan), tabel koordinat (DMS) di halaman 2.
const A3_W = 420;
const A3_H = 297;

function toDMS(value: number, isLat: boolean): string {
  const hemi = isLat ? (value >= 0 ? 'LU' : 'LS') : value >= 0 ? 'BT' : 'BB';
  const a = Math.abs(value);
  const d = Math.floor(a);
  const mFloat = (a - d) * 60;
  const m = Math.floor(mFloat);
  const s = (mFloat - m) * 60;
  return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(2).padStart(5, '0')}" ${hemi}`;
}

// Label grid DMS ala QGIS ("107°3'43\"E", "6°47'53\"S") — tanpa nol depan.
function fmtDmsLabel(dec: number, isLat: boolean): string {
  const hemi = isLat ? (dec >= 0 ? 'N' : 'S') : dec >= 0 ? 'E' : 'W';
  const a = Math.abs(dec);
  let d = Math.floor(a);
  let m = Math.floor((a - d) * 60);
  let s = Math.round(((a - d) * 60 - m) * 60);
  if (s === 60) {
    s = 0;
    m += 1;
  }
  if (m === 60) {
    m = 0;
    d += 1;
  }
  return `${d}°${m}'${s}"${hemi}`;
}

function niceDmsStep(spanSec: number): number {
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300];
  for (const s of steps) if (spanSec / s <= 6) return s;
  return 300;
}

function niceScaleDenom(raw: number): number {
  const cands = [100, 200, 250, 500, 600, 750, 1000, 1250, 1500, 2000, 2500, 5000, 10000, 20000, 50000];
  let best = cands[0];
  for (const d of cands) if (Math.abs(d - raw) < Math.abs(best - raw)) best = d;
  return best;
}

// Batang skala (4 segmen): pilih jarak total supaya panjang di kertas 40-50 mm
// (tidak lebih dari 52 mm supaya muat di kotak putih kompas).
function pickScaleBarDist(metersPerMm: number): { dist: number; mm: number } {
  if (!metersPerMm || !Number.isFinite(metersPerMm) || metersPerMm <= 0) return { dist: 0, mm: 0 };
  const cands = [5, 10, 20, 40, 50, 100, 200, 500];
  for (const d of cands) {
    const mm = d / metersPerMm;
    if (mm >= 40 && mm <= 50) return { dist: d, mm };
  }
  const score = (mm: number) => (mm > 52 ? 1000 + mm : Math.abs(mm - 45));
  let best = cands[0];
  for (const d of cands) {
    if (score(d / metersPerMm) < score(best / metersPerMm)) best = d;
  }
  return { dist: best, mm: best / metersPerMm };
}

// Jalan dari Overpass API (data OpenStreetMap) — digambar merah di PDF seperti QGIS.
// Semua jalan kendaraan (bernama maupun tidak) diambil; yang bernama dilabeli.
// Instance dicoba berurutan (Kumi dulu, lalu overpass-api.de, lalu NCHC);
// bila semua gagal, PDF tetap jadi tanpa jalan.
type RoadLine = { name: string | null; hw: string; pts: Array<[number, number]> }; // [lat, lng]

const OVERPASS_URLS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.nchc.org.tw/api/interpreter',
];
const ROAD_HIGHWAYS = new Set([
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'living_street',
  'service',
  'road',
]);

// Setengah lebar jalan di PDF (mm) — dua garis digambar di kiri/kanan as jalan
// seperti casing jalan di QGIS (bukan lebar asli dalam meter supaya tidak
// menutupi peta; jalan besar sedikit lebih lebar dari jalan kecil).
function roadHalfGap(hw: string): number {
  if (hw === 'motorway' || hw === 'trunk' || hw === 'primary') return 1.5;
  if (hw === 'secondary' || hw === 'tertiary') return 1.25;
  if (hw === 'living_street' || hw === 'service') return 0.75;
  return 1; // unclassified, residential, road
}

// Geser polyline tegak lurus sebesar offset (mm, koordinat PDF).
// Titik ujung pakai normal satu segmen; titik tengah pakai miter (dibatasi
// supaya tidak runcing di belokan tajam).
function offsetPolyline(pts: Array<[number, number]>, offset: number): Array<[number, number]> {
  const n = pts.length;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (i === 0 || i === n - 1) {
      const a = i === 0 ? pts[0] : pts[n - 2];
      const b = i === 0 ? pts[1] : pts[n - 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      out.push([p[0] + (-dy / len) * offset, p[1] + (dx / len) * offset]);
      continue;
    }
    let nx = 0;
    let ny = 0;
    for (const [a, b] of [
      [pts[i - 1], p],
      [p, pts[i + 1]],
    ] as Array<Array<[number, number]>>) {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      nx += -dy / len;
      ny += dx / len;
    }
    const sl = Math.hypot(nx, ny) || 1;
    const cosHalf = Math.max(0.5, sl / 2);
    const scale = offset / cosHalf;
    out.push([p[0] + (nx / sl) * scale, p[1] + (ny / sl) * scale]);
  }
  return out;
}

// Ambil jalan bernama dari Overpass (paralel ke semua instance, yang pertama
// berhasil dipakai). Bila semua gagal, fallback ke OSM API (map call).
// Mengembalikan null bila tidak ada sumber yang merespons sama sekali.
async function fetchRoadsOverpass(b: { west: number; east: number; south: number; north: number }): Promise<RoadLine[] | null> {
  const query = `[out:json][timeout:25];(way["highway"](${b.south},${b.west},${b.north},${b.east}););out geom;`;
  const attempts = OVERPASS_URLS.map(async (base): Promise<RoadLine[]> => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(`${base}?data=${encodeURIComponent(query)}`, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json || (json as any).error || !Array.isArray((json as any).elements)) throw new Error('bad json');
      const roads: RoadLine[] = [];
      for (const el of (json as any).elements) {
        const tags = el.tags || {};
        if (!ROAD_HIGHWAYS.has(tags.highway)) continue;
        const geom = el.geometry || [];
        if (geom.length < 2) continue;
        roads.push({
          name: tags.name ? String(tags.name) : null,
          hw: String(tags.highway),
          pts: geom.map((g: any) => [g.lat, g.lon] as [number, number]),
        });
      }
      return roads;
    } finally {
      window.clearTimeout(timer);
    }
  });
  try {
    return await Promise.any(attempts);
  } catch {
    return null;
  }
}

// Parser XML OSM API (map call) -> jalan bernama. Regex disengaja supaya bisa
// diuji di Node; format XML OSM API stabil (node/way/tag).
function parseOsmXml(xml: string): RoadLine[] {
  const nodes = new Map<string, [number, number]>();
  const nodeRe = /<node\b[^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = nodeRe.exec(xml)) !== null) {
    const el = m[0];
    const id = /id="(\d+)"/.exec(el);
    const lat = /lat="(-?[\d.]+)"/.exec(el);
    const lon = /lon="(-?[\d.]+)"/.exec(el);
    if (id && lat && lon) nodes.set(id[1], [parseFloat(lat[1]), parseFloat(lon[1])]);
  }
  const roads: RoadLine[] = [];
  const wayRe = /<way\b[^>]*>([\s\S]*?)<\/way>/g;
  while ((m = wayRe.exec(xml)) !== null) {
    const body = m[1];
    const hw = /<tag k="highway" v="([^"]+)"\s*\/>/.exec(body);
    const nm = /<tag k="name" v="([^"]+)"\s*\/>/.exec(body);
    if (!hw || !ROAD_HIGHWAYS.has(hw[1])) continue;
    const pts: Array<[number, number]> = [];
    const ndRe = /<nd ref="(\d+)"\s*\/>/g;
    let nd: RegExpExecArray | null;
    while ((nd = ndRe.exec(body)) !== null) {
      const pt = nodes.get(nd[1]);
      if (pt) pts.push(pt);
    }
    if (pts.length >= 2) roads.push({ name: nm ? nm[1] : null, hw: hw[1], pts });
  }
  return roads;
}

async function fetchRoadsOsmApi(b: { west: number; east: number; south: number; north: number }): Promise<RoadLine[] | null> {
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 15000);
    const res = await fetch(
      `https://api.openstreetmap.org/api/0.6/map?bbox=${b.west},${b.south},${b.east},${b.north}`,
      { signal: ctrl.signal },
    );
    window.clearTimeout(timer);
    if (!res.ok) return null;
    return parseOsmXml(await res.text());
  } catch {
    return null;
  }
}

async function fetchRoads(b: { west: number; east: number; south: number; north: number }): Promise<{
  roads: RoadLine[];
  source: 'overpass' | 'osm' | null;
}> {
  const over = await fetchRoadsOverpass(b);
  if (over !== null) return { roads: over, source: 'overpass' };
  const osm = await fetchRoadsOsmApi(b);
  if (osm !== null) return { roads: osm, source: 'osm' };
  return { roads: [], source: null };
}

// Inset peta provinsi (data GADM v4.1, disederhanakan, satu file per
// provinsi di public/data/provinsi/ + index.json) — dipakai bila lokasi
// di dalam salah satu dari 34 provinsi; di luar itu inset tetap peta jalan.
type ProvinceKab = { n: string; t: string; c: [number, number] | null; p: Array<Array<Array<[number, number]>>> };
type ProvinceData = { province: string; bbox: [number, number, number, number]; kab: ProvinceKab[] };
type ProvinceIndexEntry = { slug: string; name: string; bbox: [number, number, number, number] };

function pointInRing(x: number, y: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function findKabAt(lng: number, lat: number, data: ProvinceData): ProvinceKab | null {
  for (const kab of data.kab) {
    for (const poly of kab.p) {
      if (poly.length > 0 && pointInRing(lng, lat, poly[0])) return kab;
    }
  }
  return null;
}

let provinceIndexCache: ProvinceIndexEntry[] | null = null;
let provinceIndexPromise: Promise<ProvinceIndexEntry[] | null> | null = null;
async function loadProvinceIndex(): Promise<ProvinceIndexEntry[] | null> {
  if (provinceIndexCache) return provinceIndexCache;
  if (!provinceIndexPromise) {
    provinceIndexPromise = fetch('/data/provinsi/index.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j)) {
          provinceIndexCache = j as ProvinceIndexEntry[];
          return provinceIndexCache;
        }
        return null;
      })
      .catch(() => null);
  }
  return provinceIndexPromise;
}

const provinceCache = new Map<string, ProvinceData>();
const provincePromises = new Map<string, Promise<ProvinceData | null>>();
async function loadProvinceData(slug: string): Promise<ProvinceData | null> {
  const cached = provinceCache.get(slug);
  if (cached) return cached;
  let p = provincePromises.get(slug);
  if (!p) {
    p = fetch(`/data/provinsi/${slug}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && Array.isArray(j.kab) && Array.isArray(j.bbox)) {
          provinceCache.set(slug, j as ProvinceData);
          return provinceCache.get(slug) || null;
        }
        return null;
      })
      .catch(() => null);
    provincePromises.set(slug, p);
  }
  return p;
}

// Cari provinsi yang memuat titik: saring bbox dulu, lalu point-in-polygon.
// Kandidat bbox diurutkan dari luas terkecil supaya provinsi kecil yang
// dikelilingi provinsi besar (mis. DKI Jakarta di dalam Jawa Barat)
// diperiksa dulu.
async function findProvinceAt(lng: number, lat: number): Promise<{ data: ProvinceData; kab: ProvinceKab } | null> {
  const index = await loadProvinceIndex().catch(() => null);
  if (!index) return null;
  const cands = index
    .filter((e) => lng >= e.bbox[0] && lng <= e.bbox[2] && lat >= e.bbox[1] && lat <= e.bbox[3])
    .map((e) => ({ e, area: (e.bbox[2] - e.bbox[0]) * (e.bbox[3] - e.bbox[1]) }))
    .sort((a, b) => a.area - b.area);
  for (const { e } of cands) {
    const data = await loadProvinceData(e.slug).catch(() => null);
    if (!data) continue;
    const kab = findKabAt(lng, lat, data);
    if (kab) return { data, kab };
  }
  return null;
}

// Gambar inset provinsi: batas kabupaten abu-abu, yang disorot kuning +
// garis merah + nama, titik lokasi merah + kotak "Lokasi Usaha".
function drawProvinceInset(
  doc: jsPDF,
  data: ProvinceData,
  highlight: string,
  centroid: [number, number] | null, // [lat, lng]
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const [minX, minY, maxX, maxY] = data.bbox;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('PROVINSI ' + data.province.toUpperCase(), x + w / 2, y + 5, { align: 'center' });
  const mapY = y + 8;
  const mapH = h - 8;
  const s = Math.min(w / (maxX - minX), mapH / (maxY - minY));
  const mw = (maxX - minX) * s;
  const mh = (maxY - minY) * s;
  const ox = x + (w - mw) / 2;
  const oy = mapY + (mapH - mh) / 2;
  const proj = (lng: number, lat: number): [number, number] => [ox + (lng - minX) * s, oy + (maxY - lat) * s];
  const hi = data.kab.find((k) => k.n === highlight) || null;
  const drawRing = (ring: Array<[number, number]>, style: 'F' | 'S'): void => {
    const pts = ring.map(([lng, lat]) => proj(lng, lat));
    if (pts.length < 2) return;
    const rel: Array<[number, number]> = [];
    for (let i = 1; i < pts.length; i++) rel.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
    doc.lines(rel, pts[0][0], pts[0][1], [1, 1], style, true);
  };
  // Isi kabupaten yang disorot (kuning); lubang enclave dikembalikan putih.
  if (hi) {
    doc.setFillColor(255, 248, 200);
    for (const poly of hi.p) {
      if (poly.length === 0) continue;
      drawRing(poly[0], 'F');
      doc.setFillColor(255, 255, 255);
      for (let r = 1; r < poly.length; r++) drawRing(poly[r], 'F');
      doc.setFillColor(255, 248, 200);
    }
  }
  // Garis batas semua kabupaten (yang disorot merah tebal).
  for (const kab of data.kab) {
    const isHi = kab.n === highlight;
    doc.setDrawColor(isHi ? 220 : 100, isHi ? 38 : 116, isHi ? 38 : 139);
    doc.setLineWidth(isHi ? 0.6 : 0.3);
    for (const poly of kab.p) for (const ring of poly) drawRing(ring, 'S');
  }
  // Nama kabupaten yang disorot (di titik label ibu kota).
  if (hi && hi.c) {
    const [lx, ly] = proj(hi.c[0], hi.c[1]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(15, 23, 42);
    doc.text(hi.n.toUpperCase(), lx, ly, { align: 'center' });
  }
  // Titik lokasi + kotak "Lokasi Usaha" + garis penunjuk.
  if (centroid) {
    const [clat, clng] = centroid;
    const [cx, cy] = proj(clng, clat);
    if (cx >= x && cx <= x + w && cy >= mapY && cy <= mapY + mapH) {
      doc.setDrawColor(220, 38, 38);
      doc.setLineWidth(0.5);
      doc.circle(cx, cy, 2.5, 'S');
      doc.setFillColor(220, 38, 38);
      doc.circle(cx, cy, 1.2, 'F');
      const cw = 32;
      const ch = 8;
      const bx2 = x + w - cw - 3;
      const by2 = y + h - ch - 3;
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.4);
      doc.setFillColor(255, 255, 255);
      doc.rect(bx2, by2, cw, ch, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text('Lokasi Usaha', bx2 + cw / 2, by2 + 5.5, { align: 'center' });
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.3);
      doc.line(bx2 + 4, by2, cx, cy);
    }
  }
}

// Potong segmen garis ke persegi bingkai (Liang-Barsky); null bila di luar.
function clipSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): Array<[number, number]> | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - rx, rx + rw - x1, y1 - ry, ry + rh - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
  }
  return [
    [x1 + dx * t0, y1 + dy * t0],
    [x1 + dx * t1, y1 + dy * t1],
  ];
}

// Arsir silang merah di dalam polygon (garis diagonal 45° dua arah, dipotong
// tepat di tepi polygon lewat hitung perpotongan garis-sisi).
function hatchPolygon(doc: jsPDF, pts: Array<[number, number]>, spacing: number): void {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(0.25);
  for (const dir of [1, -1]) {
    const cMin = dir === 1 ? minX - maxY : minX + minY;
    const cMax = dir === 1 ? maxX - minY : maxX + maxY;
    for (let c = Math.ceil(cMin / spacing) * spacing; c <= cMax; c += spacing) {
      const hits: Array<[number, number]> = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        const f1 = dir === 1 ? x1 - y1 - c : x1 + y1 - c;
        const f2 = dir === 1 ? x2 - y2 - c : x2 + y2 - c;
        if ((f1 < 0 && f2 >= 0) || (f1 >= 0 && f2 < 0)) {
          const t = f1 / (f1 - f2);
          hits.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
        }
      }
      hits.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i + 1 < hits.length; i += 2) {
        doc.line(hits[i][0], hits[i][1], hits[i + 1][0], hits[i + 1][1]);
      }
    }
  }
}

type A3PdfInput = {
  mapDataUrl: string | null;
  imgW: number;
  imgH: number;
  insetDataUrl: string | null;
  insetImgW: number;
  insetImgH: number;
  bounds: { west: number; east: number; south: number; north: number }; // derajat (lng/lat)
  insetBounds: { west: number; east: number; south: number; north: number }; // derajat (lng/lat)
  zoom: number;
  centerLat: number;
  pemrakarsa: string;
  alamat: string;
  totalArea: number;
  centroid: [number, number] | null;
  polygons: Array<Array<[number, number]>>; // [lat, lng]
  roads: RoadLine[];
  provinceInset: { data: ProvinceData; highlight: string } | null;
};

function buildA3Pdf(doc: jsPDF, d: A3PdfInput): void {
  const M = 10;

  // ----- Peta (halaman 1, kiri, hampir setinggi halaman) -----
  const mapX0 = 16; // ruang label grid kiri
  const mapY0 = 16; // ruang label grid atas
  const mapMaxW = 268;
  const mapMaxH = 252; // sampai y ~268
  let frameW = mapMaxW;
  let frameH = mapMaxH;
  if (d.mapDataUrl && d.imgW > 0 && d.imgH > 0) {
    const scale = Math.min(mapMaxW / d.imgW, mapMaxH / d.imgH);
    frameW = d.imgW * scale;
    frameH = d.imgH * scale;
  } else {
    // Peta putih: bingkai tetap persegi supaya proyeksi tidak melar
    // (wadah peta di layar juga persegi).
    frameW = Math.min(mapMaxW, mapMaxH);
    frameH = frameW;
  }
  const frameX = mapX0 + (mapMaxW - frameW) / 2;
  const frameY = mapY0 + (mapMaxH - frameH) / 2;

  if (d.mapDataUrl) {
    doc.addImage(d.mapDataUrl, 'PNG', frameX, frameY, frameW, frameH);
  } else {
    // Peta utama sengaja putih (ala QGIS): jalan + polygon yang membawa peta.
    doc.setFillColor(255, 255, 255);
    doc.rect(frameX, frameY, frameW, frameH, 'F');
  }

  // Proyeksi derajat -> posisi PDF (dipakai polygon utama + inset).
  // x linier terhadap bujur (persis), y linier terhadap lintang (galat <0,1 mm
  // pada rentang kecil seperti ini).
  const toPdfIn = (
    lat: number,
    lng: number,
    b: { west: number; east: number; south: number; north: number },
    fx: number,
    fy: number,
    fw: number,
    fh: number,
  ): [number, number] => [
    fx + ((lng - b.west) / (b.east - b.west)) * fw,
    fy + ((b.north - lat) / (b.north - b.south)) * fh,
  ];
  const drawPolygonRed = (
    ring: Array<[number, number]>,
    b: { west: number; east: number; south: number; north: number },
    fx: number,
    fy: number,
    fw: number,
    fh: number,
    lineW: number,
    hatch: boolean,
  ): void => {
    if (ring.length < 3) return;
    const pts = ring.map(([lat, lng]) => toPdfIn(lat, lng, b, fx, fy, fw, fh));
    if (hatch) hatchPolygon(doc, pts, 2.5);
    const [x0, y0] = pts[0];
    const rel: Array<[number, number]> = [];
    for (let i = 1; i < pts.length; i++) rel.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
    doc.setDrawColor(220, 38, 38);
    doc.setLineWidth(lineW);
    doc.lines(rel, x0, y0, [1, 1], 'S', true);
  };

  // Jalan merah (Overpass) di atas peta, di bawah polygon — tiap jalan dua garis
  // (kiri/kanan as jalan) seperti casing jalan di QGIS; semua jalan kendaraan
  // digambar, hanya yang bernama yang dilabeli.
  if (d.roads.length > 0) {
    doc.setDrawColor(220, 38, 38);
    doc.setLineWidth(0.4);
    for (const road of d.roads) {
      const pts = road.pts.map(([lat, lng]) => toPdfIn(lat, lng, d.bounds, frameX, frameY, frameW, frameH));
      const gap = roadHalfGap(road.hw);
      for (const side of [offsetPolyline(pts, gap), offsetPolyline(pts, -gap)]) {
        for (let i = 0; i + 1 < side.length; i++) {
          const seg = clipSegment(side[i][0], side[i][1], side[i + 1][0], side[i + 1][1], frameX, frameY, frameW, frameH);
          if (seg) doc.line(seg[0][0], seg[0][1], seg[1][0], seg[1][1]);
        }
      }
    }
    // Label nama jalan: satu per nama, di segmen terpanjang yang muat.
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    const byName = new Map<string, { len: number; mx: number; my: number; angle: number }>();
    for (const road of d.roads) {
      if (!road.name) continue;
      const pts = road.pts.map(([lat, lng]) => toPdfIn(lat, lng, d.bounds, frameX, frameY, frameW, frameH));
      for (let i = 0; i + 1 < pts.length; i++) {
        const seg = clipSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], frameX, frameY, frameW, frameH);
        if (!seg) continue;
        const dx = seg[1][0] - seg[0][0];
        const dy = seg[1][1] - seg[0][1];
        const len = Math.hypot(dx, dy);
        let angle = (-Math.atan2(dy, dx) * 180) / Math.PI;
        if (angle > 90) angle -= 180;
        if (angle < -90) angle += 180;
        const cur = byName.get(road.name);
        if (!cur || len > cur.len) {
          byName.set(road.name, { len, mx: (seg[0][0] + seg[1][0]) / 2, my: (seg[0][1] + seg[1][1]) / 2, angle });
        }
      }
    }
    for (const [name, s] of byName) {
      if (s.len < 12) continue;
      if (doc.getTextWidth(name) > s.len * 1.2) continue;
      doc.text(name, s.mx, s.my + 2.5, { align: 'center', angle: s.angle });
    }
  }

  // Polygon merah arsir silang di atas peta + label nama perusahaan di tengah polygon pertama.
  for (const ring of d.polygons) {
    drawPolygonRed(ring, d.bounds, frameX, frameY, frameW, frameH, 0.8, true);
  }
  // Nama perusahaan TIDAK ditulis di atas polygon (sesuai permintaan user) —
  // nama tetap ada di kotak judul kanan (RIK + nama perusahaan).

  // Bingkai + grid DMS (label biru di keempat tepi, seperti QGIS).
  const stepX = niceDmsStep((d.bounds.east - d.bounds.west) * 3600);
  const stepY = niceDmsStep((d.bounds.north - d.bounds.south) * 3600);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(30, 130, 200);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.rect(frameX, frameY, frameW, frameH, 'S');
  doc.setLineWidth(0.4);
  for (let k = Math.ceil((d.bounds.west * 3600) / stepX); (k * stepX) / 3600 <= d.bounds.east; k++) {
    const lng = (k * stepX) / 3600;
    const x = frameX + ((lng - d.bounds.west) / (d.bounds.east - d.bounds.west)) * frameW;
    doc.line(x, frameY - 2, x, frameY);
    doc.line(x, frameY + frameH, x, frameY + frameH + 2);
    doc.text(fmtDmsLabel(lng, false), x, frameY - 3.5, { align: 'center' });
    doc.text(fmtDmsLabel(lng, false), x, frameY + frameH + 6, { align: 'center' });
  }
  for (let k = Math.ceil((d.bounds.south * 3600) / stepY); (k * stepY) / 3600 <= d.bounds.north; k++) {
    const lat = (k * stepY) / 3600;
    const y = frameY + ((d.bounds.north - lat) / (d.bounds.north - d.bounds.south)) * frameH;
    doc.line(frameX - 2, y, frameX, y);
    doc.line(frameX + frameW, y, frameX + frameW + 2, y);
    doc.text(fmtDmsLabel(lat, true), frameX - 2.5, y + 1.2, { align: 'right' });
    const label = fmtDmsLabel(lat, true);
    const w = doc.getTextWidth(label);
    doc.text(label, frameX + frameW + 4.5, y + w / 2, { angle: 90 });
  }

  // Kompas + skala di kiri atas peta (seperti contoh QGIS). Skala dihitung dari
  // lebar bingkai dalam meter (rentang bujur x cos lintang) supaya tetap jalan
  // walau peta utama putih tanpa gambar.
  const metersPerMm =
    ((d.bounds.east - d.bounds.west) * 111319.49 * Math.cos((d.centerLat * Math.PI) / 180)) / Math.max(1, frameW);
  if (metersPerMm > 0) {
    const bx = frameX + 6;
    const by = frameY + 6;
    const bw = 58;
    const bh = 60;
    // Tanpa latar putih (langsung di atas peta, seperti contoh QGIS) — batang
    // skala tetap terlihat karena segmen putihnya berbingkai hitam.
    // Bintang kompas (N hitam, E/S/W putih, diagonal abu-abu).
    const ccx = bx + 16;
    const ccy = by + 16;
    const R = 10;
    const triAt = (angleDeg: number, len: number, halfW: number): void => {
      const dx = Math.sin((angleDeg * Math.PI) / 180);
      const dy = -Math.cos((angleDeg * Math.PI) / 180);
      const px = -dy;
      const py = dx;
      doc.triangle(ccx + dx * len, ccy + dy * len, ccx + px * halfW, ccy + py * halfW, ccx - px * halfW, ccy - py * halfW, 'F');
    };
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.5);
    doc.setFillColor(255, 255, 255);
    doc.circle(ccx, ccy, R + 1.5, 'FD');
    for (const a of [0, 90, 180, 270]) {
      if (a === 0) {
        doc.setFillColor(15, 23, 42);
        triAt(a, R, 2.2);
      } else {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.4);
        // Segitiga putih berbingkai: gambar isi lalu garis tepi manual.
        const dx = Math.sin((a * Math.PI) / 180);
        const dy = -Math.cos((a * Math.PI) / 180);
        const px = -dy;
        const py = dx;
        doc.triangle(ccx + dx * R, ccy + dy * R, ccx + px * 2.2, ccy + py * 2.2, ccx - px * 2.2, ccy - py * 2.2, 'FD');
      }
    }
    doc.setFillColor(150, 150, 150);
    for (const a of [45, 135, 225, 315]) triAt(a, R * 0.6, 1.4);
    doc.setFillColor(15, 23, 42);
    doc.circle(ccx, ccy, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('N', ccx, ccy - R - 4.5, { align: 'center' });
    doc.text('E', ccx + R + 3, ccy + 3, { align: 'left' });
    doc.text('S', ccx, ccy + R + 7, { align: 'center' });
    doc.text('W', ccx - R - 3, ccy + 3, { align: 'right' });
    // Skala numerik + batang skala 4 segmen.
    const denom = niceScaleDenom(metersPerMm * 1000);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`SKALA 1:${denom}`, bx + bw / 2, by + 38, { align: 'center' });
    const bar = pickScaleBarDist(metersPerMm);
    const barX = bx + (bw - bar.mm) / 2;
    const barY = by + 42;
    const segW = bar.mm / 4;
    for (let i = 0; i < 4; i++) {
      if (i % 2 === 0) {
        doc.setFillColor(15, 23, 42);
        doc.rect(barX + i * segW, barY, segW, 3.5, 'F');
      } else {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.4);
        doc.rect(barX + i * segW, barY, segW, 3.5, 'FD');
      }
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(15, 23, 42);
    for (let i = 0; i <= 4; i++) {
      const v = (bar.dist / 4) * i;
      doc.text(v === 0 ? '0' : v.toLocaleString('id-ID'), barX + i * segW, barY + 8, { align: 'center' });
    }
    doc.setFontSize(7.5);
    doc.text('Meters', bx + bw / 2, by + 56, { align: 'center' });
  }

  // ----- Kolom kanan -----
  const px = 292;
  const pw = A3_W - M - px; // 118
  let py = 16;

  // Kotak judul ("RIK" + nama perusahaan, seperti contoh QGIS).
  const titleTop = py;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.rect(px, titleTop, pw, 24, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('RIK', px + pw / 2, titleTop + 8, { align: 'center' });
  doc.setFontSize(13);
  const nameLines = doc.splitTextToSize(d.pemrakarsa || 'Lokasi Usaha', pw - 10);
  doc.text(nameLines, px + pw / 2, titleTop + 16, { align: 'center' });
  py = titleTop + 24 + 4;

  // Kotak KETERANGAN: legenda arsir + total luas.
  const ketTop = py;
  let ky = ketTop + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('KETERANGAN :', px + 4, ky);
  ky += 9;
  // Swatch arsir silang.
  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(0.7);
  doc.rect(px + 4, ky - 4, 10, 6, 'S');
  doc.setLineWidth(0.25);
  doc.line(px + 4, ky + 2, px + 10, ky - 4);
  doc.line(px + 4, ky - 1, px + 7, ky - 4);
  doc.line(px + 7, ky + 2, px + 14, ky - 4);
  doc.line(px + 14, ky + 2, px + 8, ky - 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const luasTxt =
    d.totalArea > 0 ? `Lokasi Usaha (Total Luas = ${Math.round(d.totalArea).toLocaleString('id-ID')} m²)` : 'Lokasi Usaha';
  doc.text(luasTxt, px + 18, ky);
  ky += 9;
  // Legenda Jalan (dua garis merah).
  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(0.4);
  doc.line(px + 4, ky - 3.5, px + 14, ky - 3.5);
  doc.line(px + 4, ky - 0.5, px + 14, ky - 0.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Jalan', px + 18, ky);
  ky += 6;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.rect(px, ketTop, pw, ky - ketTop, 'S');
  py = ky + 4;

  // Kotak alamat.
  const addrTop = py;
  const addrLines = doc.splitTextToSize(d.alamat || '-', pw - 8);
  const addrH = 6 + addrLines.length * 4.5 + 4;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.rect(px, addrTop, pw, addrH, 'S');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(addrLines, px + 4, addrTop + 6);
  py = addrTop + addrH + 4;

  // Inset peta jalan (isi sisa kolom sampai bawah).
  // Bawah kotak disamakan dengan bawah bingkai peta besar (frameY + frameH),
  // bukan sampai margin bawah halaman, supaya tidak meluber ke bawah.
  const insTop = py;
  const insH = Math.max(0, frameY + frameH - insTop);
  const insX = px + 3;
  const insY = insTop + 3;
  const insW = pw - 6;
  const insH2 = insH - 6;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.rect(px, insTop, pw, insH, 'S');
  if (d.provinceInset) {
    // Inset provinsi Jawa Barat (kabupaten disorot) menggantikan inset jalan.
    drawProvinceInset(doc, d.provinceInset.data, d.provinceInset.highlight, d.centroid, insX, insY, insW, insH2);
  } else if (d.insetDataUrl && d.insetImgW > 0 && d.insetImgH > 0) {
    const s = Math.min(insW / d.insetImgW, insH2 / d.insetImgH);
    const iw = d.insetImgW * s;
    const ih = d.insetImgH * s;
    const ix = insX + (insW - iw) / 2;
    const iy = insY + (insH2 - ih) / 2;
    doc.addImage(d.insetDataUrl, 'PNG', ix, iy, iw, ih);
    for (const ring of d.polygons) {
      drawPolygonRed(ring, d.insetBounds, ix, iy, iw, ih, 0.5, false);
    }
    if (d.centroid) {
      const [clat, clng] = d.centroid;
      const [cx, cy] = toPdfIn(clat, clng, d.insetBounds, ix, iy, iw, ih);
      if (cx >= ix && cx <= ix + iw && cy >= iy && cy <= iy + ih) {
        doc.setDrawColor(220, 38, 38);
        doc.setLineWidth(0.5);
        doc.circle(cx, cy, 2.5, 'S');
        doc.setFillColor(220, 38, 38);
        doc.circle(cx, cy, 1.2, 'F');
      }
    }
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Inset tidak dapat dimuat', px + pw / 2, insTop + insH / 2, { align: 'center' });
  }

  // ----- Tabel koordinat (halaman 2) -----
  doc.addPage('a3', 'landscape');
  const cols: Array<{ title: string; w: number }> = [
    { title: 'No', w: 12 },
    { title: 'Polygon', w: 30 },
    { title: 'Lintang (DMS)', w: 78 },
    { title: 'Bujur (DMS)', w: 78 },
    { title: 'Lintang (desimal)', w: 101 },
    { title: 'Bujur (desimal)', w: 101 },
  ];
  const rows: string[][] = [];
  d.polygons.forEach((ring, pi) => {
    ring.forEach(([lat, lng]) => {
      rows.push([
        String(rows.length + 1),
        `Polygon ${pi + 1}`,
        toDMS(lat, true),
        toDMS(lng, false),
        lat.toFixed(6),
        lng.toFixed(6),
      ]);
    });
  });
  const tableTitle = (y: number, lanjutan: boolean): void => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(lanjutan ? 'TABEL KOORDINAT TITIK POLYGON (lanjutan)' : 'TABEL KOORDINAT TITIK POLYGON', M, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Lintang/bujur dalam derajat-menit-detik (DMS) dan desimal — datum WGS 84.', M, y + 5);
  };
  const drawTableHeader = (y: number): number => {
    let x = M;
    doc.setFillColor(13, 148, 136);
    doc.rect(M, y, A3_W - 2 * M, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    for (const c of cols) {
      doc.text(c.title, x + 2, y + 5);
      x += c.w;
    }
    return y + 7;
  };
  const drawRow = (y: number, row: string[], stripe: boolean): number => {
    if (stripe) {
      doc.setFillColor(241, 245, 249);
      doc.rect(M, y, A3_W - 2 * M, 6, 'F');
    }
    let x = M;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    row.forEach((cell, ci) => {
      doc.text(cell, x + 2, y + 4.2);
      x += cols[ci].w;
    });
    return y + 6;
  };
  let ty = 16;
  tableTitle(ty, false);
  ty += 9;
  ty = drawTableHeader(ty);
  let ri = 0;
  while (ri < rows.length) {
    if (ty + 6 > A3_H - M) {
      doc.addPage('a3', 'landscape');
      ty = 16;
      tableTitle(ty, true);
      ty += 9;
      ty = drawTableHeader(ty);
    }
    ty = drawRow(ty, rows[ri], ri % 2 === 1);
    ri++;
  }
  if (rows.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada polygon.', M, ty + 5);
  }

}

export function PetaShp({ companyData }: { companyData?: any }) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const drawnRef = useRef<L.FeatureGroup | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const basemapsRef = useRef<{
    osm: L.TileLayer | null;
    esri: L.TileLayer | null;
    light: L.TileLayer | null;
    active: string;
  }>({ osm: null, esri: null, light: null, active: 'Peta (OSM)' });
  const prefilledRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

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
  const [roadStatus, setRoadStatus] = useState('');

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
    // Basemap terang (putih, jalan abu-abu) — Esri Light Gray Canvas, gratis
    // tanpa API key. Data tile-nya hanya sampai zoom 16 (di atas itu tile
    // diperbesar dari zoom 16), jadi maxNativeZoom: 16.
    const light = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 20,
        maxNativeZoom: 16,
        crossOrigin: true,
        attribution: 'Esri, HERE, Garmin, FAO, NOAA, USGS',
      },
    );
    // Citra satelit Google — lebih baru dari Esri di banyak lokasi.
    const googleSat = L.tileLayer(
      'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
      {
        maxZoom: 20,
        maxNativeZoom: 20,
        crossOrigin: true,
        attribution: 'Google',
      },
    );
    osm.addTo(map);
    basemapsRef.current = { osm, esri, light, active: 'Peta (OSM)' };
    map.on('baselayerchange', (e: any) => {
      basemapsRef.current.active = e.name;
    });
    L.control.layers({ 'Peta (OSM)': osm, 'Satelit (Google)': googleSat, 'Satelit (Esri)': esri, 'Peta Terang (Esri)': light }).addTo(map);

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
      if (koord) flyToLatLng(koord.lat, koord.lon, 19);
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

  const handleUploadPolygon = async (file: File) => {
    setUploading(true);
    setNotice('');
    try {
      const name = file.name.toLowerCase();
      let rings: LatLngRing[] = [];
      if (name.endsWith('.zip')) {
        const zip = await JSZip.loadAsync(file);
        const shpEntry = Object.values(zip.files).find(
          (f: any) => !f.dir && f.name.toLowerCase().endsWith('.shp'),
        ) as any;
        if (!shpEntry) throw new Error('Di dalam ZIP tidak ada file .shp.');
        rings = parseShpRings(await shpEntry.async('arraybuffer'));
      } else if (name.endsWith('.geojson') || name.endsWith('.json')) {
        rings = parseGeoJsonRings(await file.text());
      } else {
        throw new Error('Format tidak didukung. Pakai Shapefile ZIP atau GeoJSON.');
      }
      if (rings.length === 0) throw new Error('Tidak ada polygon ditemukan di file itu.');
      const bad = rings.some((ring) =>
        ring.some(([lat, lng]) => Math.abs(lat) > 90 || Math.abs(lng) > 180),
      );
      if (bad) {
        throw new Error(
          'Koordinat di luar rentang lat/lng — file kemungkinan proyeksi UTM/meter, bukan WGS 84. Konversi dulu ke WGS 84 (EPSG:4326).',
        );
      }
      const group = drawnRef.current;
      const map = mapRef.current;
      if (!group || !map) throw new Error('Peta belum siap, coba lagi.');
      const bounds = L.latLngBounds([]);
      for (const ring of rings) {
        const layer = L.polygon(ring, { color: '#0f766e', weight: 3, fillOpacity: 0.15 });
        group.addLayer(layer);
        bounds.extend(layer.getBounds());
      }
      if (bounds.isValid()) map.fitBounds(bounds.pad(0.15), { maxZoom: 19 });
      recomputeStats();
      setNotice(`Berhasil upload ${rings.length} polygon dari ${file.name}. Polygon ditambahkan ke peta, masih bisa diedit/dihapus.`);
    } catch (e: any) {
      setNotice(`Gagal upload polygon: ${e?.message || 'error tidak diketahui'}`);
    } finally {
      setUploading(false);
    }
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
    const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
    const waitMoveEnd = (m: L.Map, timeoutMs: number) =>
      new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        m.once('moveend', finish);
        window.setTimeout(finish, timeoutMs);
      });
    const boundsDeg = (m: L.Map) => {
      const b = m.getBounds();
      return { west: b.getWest(), east: b.getEast(), south: b.getSouth(), north: b.getNorth() };
    };
    const fallbackBounds = () => ({
      west: DEFAULT_CENTER[1] - 0.05,
      east: DEFAULT_CENTER[1] + 0.05,
      south: DEFAULT_CENTER[0] - 0.05,
      north: DEFAULT_CENTER[0] + 0.05,
    });
    try {
      const map = mapRef.current;
      const mapEl = mapElRef.current;
      const polyRings: Array<Array<[number, number]>> = polygons.map((layer) => {
        const latlngs = (layer.getLatLngs() as L.LatLng[][])[0] || [];
        const pts: Array<[number, number]> = latlngs.map((ll) => [ll.lat, ll.lng] as [number, number]);
        // Buang titik penutup yang sama dengan titik awal (untuk tabel).
        if (pts.length > 1) {
          const f = pts[0];
          const l = pts[pts.length - 1];
          if (f[0] === l[0] && f[1] === l[1]) pts.pop();
        }
        return pts;
      });
      let mapDataUrl: string | null = null;
      let insetDataUrl: string | null = null;
      let imgW = 0;
      let imgH = 0;
      let insetImgW = 0;
      let insetImgH = 0;
      let bounds = fallbackBounds();
      let insetBounds = bounds;
      let zoom = DEFAULT_ZOOM;
      let centerLat = DEFAULT_CENTER[0];
      let roads: RoadLine[] = [];
      let provinceInset: { data: ProvinceData; highlight: string } | null = null;
      if (map && mapEl) {
        const origCenter = map.getCenter();
        const origZoom = map.getZoom();
        const bm = basemapsRef.current;
        const prevActive = bm.active;
        const prevHeight = mapEl.style.height;
        const controlsEl = mapEl.querySelector('.leaflet-control-container') as HTMLElement | null;
        const drawn = drawnRef.current;
        const marker = markerRef.current;
        // Batas gabungan semua polygon (untuk auto-fit).
        let polyBounds: L.LatLngBounds | null = null;
        for (const ring of polyRings) {
          if (ring.length < 3) continue;
          const b = L.latLngBounds(ring.map(([lat, lng]) => L.latLng(lat, lng)));
          polyBounds = polyBounds ? polyBounds.extend(b) : b;
        }
        try {
          // Sembunyikan UI + polygon/marker (PDF gambar ulang polygon merah).
          if (controlsEl) controlsEl.style.display = 'none';
          if (drawn) map.removeLayer(drawn);
          if (marker) map.removeLayer(marker);
          // Basemap terang (Esri Light Gray) khusus tangkapan PDF.
          if (bm.light && prevActive !== 'Peta Terang (Esri)') {
            if (bm.osm && map.hasLayer(bm.osm)) map.removeLayer(bm.osm);
            if (bm.esri && map.hasLayer(bm.esri)) map.removeLayer(bm.esri);
            bm.light.addTo(map);
            await sleep(1200);
          }
          // Peta dibuat persegi supaya mengisi bingkai A3 (hampir setinggi halaman).
          mapEl.style.height = `${mapEl.clientWidth}px`;
          map.invalidateSize();
          await sleep(900);
          // Auto-fit ke polygon (maks. zoom 19) supaya polygon mengisi bingkai
          // seperti contoh QGIS; bila tanpa polygon, pakai tampilan sekarang.
          if (polyBounds) {
            map.fitBounds(polyBounds, { padding: [60, 60], maxZoom: 19, animate: false });
            await waitMoveEnd(map, 1500);
            await sleep(1000);
          }
          const fitCenter = map.getCenter();
          zoom = map.getZoom();
          centerLat = fitCenter.lat;
          imgW = mapEl.clientWidth;
          imgH = mapEl.clientHeight;
          bounds = boundsDeg(map);
          // Peta utama tidak ditangkap lagi (sengaja putih, ala QGIS) — yang
          // ditangkap hanya inset. mapDataUrl tetap null.
          // Jalan merah dari Overpass/OSM (bila gagal, PDF tetap jadi tanpa jalan).
          const { roads: fetchedRoads, source: roadSource } = await fetchRoads(bounds).catch(() => ({
            roads: [] as RoadLine[],
            source: null as 'overpass' | 'osm' | null,
          }));
          roads = fetchedRoads;
          setRoadStatus(
            roadSource === null
              ? 'Jalan tidak dapat dimuat — server peta (Overpass/OSM) tidak merespons. PDF tetap dibuat tanpa jalan merah.'
              : roads.length === 0
                ? 'Tidak ada jalan bernama di area peta ini (data OpenStreetMap).'
                : `Jalan dimuat: ${roads.length} jalan (${roadSource === 'overpass' ? 'Overpass' : 'OSM API'}).`,
          );
          // Inset peta provinsi bila lokasi di dalam salah satu dari 34
          // provinsi (gantikan inset jalan); di luar itu / data gagal,
          // tetap inset jalan.
          const found = stats.centroid ? await findProvinceAt(stats.centroid[1], stats.centroid[0]).catch(() => null) : null;
          if (found) provinceInset = { data: found.data, highlight: found.kab.n };
          if (!provinceInset) {
            // Inset jalan: zoom out 4 tingkat dari posisi polygon.
            const insetZoom = Math.max(10, zoom - 4);
            map.setView(fitCenter, insetZoom, { animate: false });
            await waitMoveEnd(map, 1500);
            await sleep(1000);
            insetImgW = mapEl.clientWidth;
            insetImgH = mapEl.clientHeight;
            insetBounds = boundsDeg(map);
            insetDataUrl = await toPng(mapEl, { cacheBust: true, pixelRatio: 1 }).catch(() => null);
          }
        } finally {
          // Kembalikan semua seperti semula.
          map.setView(origCenter, origZoom, { animate: false });
          if (bm.light && prevActive !== 'Peta Terang (Esri)') {
            if (map.hasLayer(bm.light)) map.removeLayer(bm.light);
            if (prevActive === 'Peta (OSM)' && bm.osm) bm.osm.addTo(map);
            if (prevActive === 'Satelit (Esri)' && bm.esri) bm.esri.addTo(map);
          }
          mapEl.style.height = prevHeight;
          map.invalidateSize();
          if (controlsEl) controlsEl.style.display = '';
          if (drawn) map.addLayer(drawn);
          if (marker) map.addLayer(marker);
        }
      }
      const doc = new jsPDF({ unit: 'mm', format: 'a3', orientation: 'landscape' });
      buildA3Pdf(doc, {
        mapDataUrl,
        imgW,
        imgH,
        insetDataUrl,
        insetImgW,
        insetImgH,
        bounds,
        insetBounds,
        zoom,
        centerLat,
        pemrakarsa,
        alamat: alamatText,
        totalArea: stats.totalArea,
        centroid: stats.centroid,
        polygons: polyRings,
        roads,
        provinceInset,
      });
      doc.save('peta-lokasi-usaha-a3.pdf');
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
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-teal-600 px-3 py-2 text-sm font-medium text-teal-700 hover:bg-teal-50 disabled:opacity-60"
              >
                <Upload size={16} />
                {uploading ? 'Mengupload…' : 'Upload Polygon'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.geojson,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleUploadPolygon(f);
                }}
              />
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
            Langkah 2 — klik ikon polygon di kiri atas peta, tandai sudut-sudut area (min. 3 titik), lalu klik Finish. Atau klik Upload Polygon untuk memasukkan Shapefile ZIP / GeoJSON (WGS 84) yang sudah ada.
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
              {printing ? 'Membuat PDF…' : 'Unduh PDF A3 (Peta Lokasi Usaha)'}
            </button>
            {roadStatus && <p className="mt-2 text-xs text-slate-500">{roadStatus}</p>}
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
