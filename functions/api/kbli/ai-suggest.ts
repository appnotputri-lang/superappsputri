import { createJsonResponse, createErrorResponse, handleOptions } from '../../../src/runtime';

// AI Saran KBLI via Gemini API (tier gratis, Google AI Studio).
// Arsitektur: client TIDAK pernah memegang API key. Client hanya mengirim
// deskripsi usaha + daftar kandidat (maks 40 kode, sudah disaring dari
// kbli_2025.json di browser). Function ini yang memanggil Gemini, lalu
// memvalidasi jawaban ke daftar kandidat supaya AI tidak bisa mengarang
// kode di luar KBLI 2025.
// Key disimpan sebagai secret Cloudflare Pages: GEMINI_API_KEY.
// Model default: gemini-flash-latest (alias yang mengikuti model Flash
// terbaru; 2.0/2.5 sudah tidak gratis untuk proyek baru sejak 2026).
// Fallback: gemini-flash-lite-latest bila model utama 404/429.
// Batas gratis bervariasi per proyek dan tampil di AI Studio
// (aistudio.google.com/rate-limit); kuota habis -> 429 dari Google.
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const PRIMARY_MODEL = 'gemini-flash-latest';
const FALLBACK_MODEL = 'gemini-flash-lite-latest';
const MAX_CANDIDATES = 40;
const MAX_SARAN = 5;

interface AiCandidate {
  kode: string;
  judul: string;
  uraian: string;
}

function buildAiPrompt(deskripsi: string, candidates: AiCandidate[]): string {
  const daftar = candidates
    .map((c) => `- ${c.kode} | ${c.judul} | ${c.uraian}`)
    .join('\n');
  return [
    'Kamu adalah ahli KBLI 2025 Indonesia (Klasifikasi Baku Lapangan Usaha Indonesia).',
    'Tugas: dari DAFTAR KANDIDAT di bawah, pilih MAKSIMAL 5 kode KBLI yang paling sesuai dengan deskripsi kegiatan usaha pengguna.',
    'Aturan WAJIB:',
    '1. Hanya boleh memilih kode yang ADA di daftar kandidat. Jangan mengarang kode baru.',
    '2. Urutkan dari yang paling sesuai.',
    '3. Beri alasan singkat (maksimal 1 kalimat) untuk setiap kode, dalam Bahasa Indonesia.',
    '4. Jawab HANYA dengan JSON valid, tanpa teks lain, dengan bentuk persis seperti ini:',
    '{"saran": [{"kode": "01234", "alasan": "..."}]}',
    '',
    `Deskripsi kegiatan usaha: ${deskripsi}`,
    '',
    'DAFTAR KANDIDAT:',
    daftar,
  ].join('\n');
}

function parseSaranResponse(text: string, candidates: AiCandidate[]) {
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const raw = Array.isArray(parsed?.saran) ? parsed.saran : [];
  const allowed = new Set(candidates.map((c) => c.kode));
  const seen = new Set<string>();
  const out: { kode: string; alasan: string }[] = [];
  for (const item of raw) {
    const kode = String(item?.kode || '').trim();
    if (!/^\d{5}$/.test(kode) || !allowed.has(kode) || seen.has(kode)) continue;
    seen.add(kode);
    out.push({ kode, alasan: String(item?.alasan || '').slice(0, 200) });
    if (out.length >= MAX_SARAN) break;
  }
  return out;
}

async function callGemini(apiKey: string, model: string, prompt: string, timeoutMs: number) {
  const res = await fetch(`${GEMINI_BASE}/${model}:generateContent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
        maxOutputTokens: 1024,
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return res;
}

async function askGemini(apiKey: string, prompt: string) {
  const model = (process as any)?.env?.GEMINI_MODEL || PRIMARY_MODEL;
  let res = await callGemini(apiKey, model, prompt, 20000);
  if ((res.status === 404 || res.status === 429) && model !== FALLBACK_MODEL) {
    res = await callGemini(apiKey, FALLBACK_MODEL, prompt, 20000);
  }
  return res;
}

export const onRequestPost = async (context: any) => {
  const { request, env } = context;
  const apiKey = env?.GEMINI_API_KEY as string | undefined;
  if (!apiKey) {
    return createErrorResponse(
      'API key Gemini belum dipasang. Tambahkan secret GEMINI_API_KEY di pengaturan Cloudflare Pages.',
      503,
    );
  }

  let body: any = null;
  try {
    body = await request.json();
  } catch {
    return createErrorResponse('Body harus JSON.', 400);
  }
  const deskripsi = String(body?.deskripsi || '').trim();
  const candidates = Array.isArray(body?.candidates) ? body.candidates : [];
  if (deskripsi.length < 3 || deskripsi.length > 500) {
    return createErrorResponse('Deskripsi kegiatan usaha harus 3-500 karakter.', 400);
  }
  if (candidates.length < 1 || candidates.length > MAX_CANDIDATES) {
    return createErrorResponse(`Kandidat harus 1-${MAX_CANDIDATES} kode.`, 400);
  }
  for (const c of candidates) {
    if (!/^\d{5}$/.test(String(c?.kode || '')) || typeof c?.judul !== 'string') {
      return createErrorResponse('Format kandidat tidak valid (kode harus 5 digit).', 400);
    }
  }
  const cleanCandidates: AiCandidate[] = candidates.map((c: any) => ({
    kode: String(c.kode),
    judul: String(c.judul).slice(0, 120),
    uraian: String(c.uraian || '').slice(0, 200),
  }));

  try {
    const prompt = buildAiPrompt(deskripsi, cleanCandidates);
    const res = await askGemini(apiKey, prompt);
    if (res.status === 429) {
      return createErrorResponse(
        'Kuota gratis Gemini habis untuk hari ini. Coba lagi besok, atau ganti model di GEMINI_MODEL.',
        429,
      );
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[CF KBLI AI] Gemini HTTP', res.status, detail.slice(0, 300));
      return createErrorResponse(`Gemini HTTP ${res.status}`, 502);
    }
    const data: any = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('') || '';
    if (!text) {
      return createErrorResponse('Gemini tidak mengembalikan jawaban.', 502);
    }
    const saran = parseSaranResponse(text, cleanCandidates);
    if (saran === null) {
      return createErrorResponse('Jawaban Gemini bukan JSON yang valid.', 502);
    }
    return createJsonResponse({ success: true, saran, source: 'gemini' });
  } catch (error: any) {
    console.error('[CF KBLI AI] Error:', error);
    return createErrorResponse(error?.message || 'Gagal memanggil Gemini', 502);
  }
};

export const onRequestOptions = async () => {
  return handleOptions();
};
