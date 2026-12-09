import { createJsonResponse, createErrorResponse, handleOptions } from '../../../src/runtime';

// Proxy server-side untuk halaman detail KBLI DPB.
// Latar: API kustom DPB (wp-json/dpb/v1/kbli2025-detail) sudah dihapus DPB
// (cek daftar route wp-json 2026-12-09: namespace dpb/v1 tidak ada), dan
// halaman kbli2025/<kode>/ bukan page WordPress biasa (wp/v2/pages kosong
// untuk slug maupun search 46100). Satu-satunya sumber ruang lingkup yang
// tersisa adalah HTML halaman DPB itu sendiri, yang tidak bisa di-fetch
// langsung dari browser (CORS + proteksi Cloudflare DPB). Function ini
// mengambil HTML-nya dari server (Pages Function), lalu client mem-parse
// markup .dpb-oss-* dengan parser yang sudah ada.
const DPB_PAGE_BASE = 'https://dpb.unpad.ac.id/kbli2025/';
const CHALLENGE_MARKERS = [
  'Just a moment',
  'cf-challenge',
  'cf-turnstile',
  'challenge-platform',
  'Attention Required',
];

function looksLikeChallenge(html: string): boolean {
  return CHALLENGE_MARKERS.some((m) => html.includes(m));
}

export const onRequestGet = async (context: any) => {
  const { request } = context;
  const url = new URL(request.url);
  const kode = (url.searchParams.get('kode') || '').trim();
  if (!/^\d{5}$/.test(kode)) {
    return createErrorResponse('Parameter kode harus 5 digit.', 400);
  }

  try {
    const res = await fetch(`${DPB_PAGE_BASE}${kode}/`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return createErrorResponse(`DPB HTTP ${res.status}`, 502);
    }
    const html = await res.text();
    if (looksLikeChallenge(html)) {
      return createErrorResponse('DPB menolak akses server (Cloudflare).', 502);
    }
    if (!html.includes('dpb-oss-section')) {
      return createErrorResponse('Halaman DPB tidak berisi data ruang lingkup.', 502);
    }
    return createJsonResponse({ success: true, html, source: 'dpb-page' });
  } catch (error: any) {
    console.error('[CF KBLI DPB Detail] Error:', error);
    return createErrorResponse(error?.message || 'Gagal mengambil halaman DPB', 502);
  }
};

export const onRequestOptions = async () => {
  return handleOptions();
};
