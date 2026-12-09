import { createJsonResponse, createErrorResponse, handleOptions } from '../../../src/runtime';

// AI Saran KBLI via Cloudflare Workers AI (tanpa API key).
// Binding: Workers AI dengan nama variabel `AI` (dashboard Cloudflare
// Pages: Settings → Functions → Bindings → tambah Workers AI, nama
// variabel AI, lalu redeploy). Tanpa binding, function ini 503.
// Model: Qwen3 30B-A3B (FP8). Dipilih karena MoE dengan hanya 3B
// parameter aktif per token — biaya neuron dekat model 3B, tapi kualitas
// mengikuti model jauh lebih besar, dan Qwen3 kuat di multilingual +
// instruction-following + output terstruktur.
// Riwayat model yang sudah mati (jangan dipakai lagi):
// - `@cf/meta/llama-3.1-8b-instruct` — deprecated 2026-05-30 (error 5028)
// - `@cf/meta/llama-3.1-8b-instruct-fp8` — deprecated 2026-11-20 (error 5028)
// Model bisa diganti tanpa ubah kode lewat env `CF_AI_MODEL` di dashboard
// Pages (cek katalog terbaru: developers.cloudflare.com/workers-ai/models/).
// Tier gratis: 10.000 neuron/hari (kira-kira 200-an pertanyaan kecil
// per hari, tergantung panjang prompt).
// Arsitektur: client TIDAK pernah memegang key. Client hanya mengirim
// deskripsi usaha + daftar kandidat (maks 40 kode, sudah disaring dari
// kbli_2025.json di browser). Function ini yang memanggil model, lalu
// memvalidasi jawaban ke daftar kandidat supaya AI tidak bisa mengarang
// kode di luar KBLI 2025.
const DEFAULT_MODEL = '@cf/qwen/qwen3-30b-a3b-fp8';
const MAX_CANDIDATES = 40;
const MAX_SARAN = 5;

interface AiCandidate {
  kode: string;
  judul: string;
  uraian: string;
}

function buildMessages(deskripsi: string, candidates: AiCandidate[]) {
  const daftar = candidates
    .map((c) => `- ${c.kode} | ${c.judul} | ${c.uraian}`)
    .join('\n');
  return [
    {
      role: 'system',
      content:
        'Kamu adalah ahli KBLI 2025 Indonesia (Klasifikasi Baku Lapangan Usaha Indonesia). ' +
        'Dari DAFTAR KANDIDAT yang diberikan, pilih MAKSIMAL 5 kode KBLI yang paling sesuai dengan deskripsi kegiatan usaha pengguna. ' +
        'Hanya boleh memilih kode yang ADA di daftar kandidat. Jangan mengarang kode baru. ' +
        'Urutkan dari yang paling sesuai. Beri alasan singkat (maksimal 1 kalimat, Bahasa Indonesia) untuk setiap kode.',
    },
    {
      role: 'user',
      content: `Deskripsi kegiatan usaha: ${deskripsi}\n\nDAFTAR KANDIDAT:\n${daftar}`,
    },
  ];
}

const SARAN_SCHEMA = {
  type: 'json_schema',
  json_schema: {
    name: 'SaranKbli',
    schema: {
      type: 'object',
      properties: {
        saran: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kode: { type: 'string' },
              alasan: { type: 'string' },
            },
            required: ['kode', 'alasan'],
          },
        },
      },
      required: ['saran'],
    },
  },
};

function parseSaranResponse(text: string, candidates: AiCandidate[]) {
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Model tanpa JSON mode kadang membungkus jawaban dengan prose — ambil
    // blok { ... } pertama sebagai cadangan.
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    } else {
      return null;
    }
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

export const onRequestPost = async (context: any) => {
  const { request, env } = context;
  if (!env?.AI || typeof env.AI.run !== 'function') {
    return createErrorResponse(
      'Binding Workers AI belum dipasang. Di dashboard Cloudflare Pages: Settings → Functions → Bindings → tambah Workers AI dengan nama variabel AI, lalu redeploy.',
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
    const model = String(env?.CF_AI_MODEL || DEFAULT_MODEL);
    const baseInputs = {
      messages: buildMessages(deskripsi, cleanCandidates),
      temperature: 0.2,
      max_tokens: 1024,
    };
    let result: any;
    try {
      result = await env.AI.run(model, { ...baseInputs, response_format: SARAN_SCHEMA });
    } catch (schemaErr: any) {
      // Model tidak dukung response_format json_schema — coba lagi tanpa
      // itu (prompt sudah memerintahkan JSON saja; parseSaranResponse
      // punya cadangan ekstraksi blok JSON).
      if (!/response_format|json_schema/i.test(String(schemaErr?.message || ''))) throw schemaErr;
      result = await env.AI.run(model, baseInputs);
    }
    const text = String(result?.response || '');
    if (!text) {
      return createErrorResponse('Workers AI tidak mengembalikan jawaban.', 502);
    }
    const saran = parseSaranResponse(text, cleanCandidates);
    if (saran === null) {
      return createErrorResponse('Jawaban Workers AI bukan JSON yang valid.', 502);
    }
    return createJsonResponse({ success: true, saran, source: 'workers-ai' });
  } catch (error: any) {
    const msg = String(error?.message || '');
    console.error('[CF KBLI AI] Error:', msg.slice(0, 300));
    if (/429|exceed|quota|limit/i.test(msg)) {
      return createErrorResponse(
        'Kuota gratis Workers AI (10.000 neuron/hari) habis. Coba lagi besok.',
        429,
      );
    }
    return createErrorResponse(msg || 'Gagal memanggil Workers AI', 502);
  }
};

export const onRequestOptions = async () => {
  return handleOptions();
};
