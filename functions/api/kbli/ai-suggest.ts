import { createJsonResponse, createErrorResponse, handleOptions } from '../../../src/runtime';

// AI Saran KBLI via Cloudflare Workers AI (tanpa API key).
// Binding: Workers AI dengan nama variabel `AI` (dashboard Cloudflare
// Pages: Settings → Functions → Bindings → tambah Workers AI, nama
// variabel AI, lalu redeploy). Tanpa binding, function ini 503.
//
// PELAJARAN PENTING (Des 2026): Cloudflare mempensiunkan model secara
// MASSAL — 24 model sekaligus pada 20 Nov 2026 (diumumkan 5 Nov 2026 di
// changelog "Planned model deprecations on Workers AI"). Request ke model
// pensiun gagal dengan HTTP 410 + error code 5028 ("... was deprecated
// on ..."). Katalog model di website Cloudflare TETAP mencantumkan model
// yang sudah pensiun tanpa penanda jelas — jadi memilih model hanya dari
// katalog SUDAH MENYESATKAN DUA KALI:
// - `@cf/meta/llama-3.1-8b-instruct` — pensiun 2026-05-30
// - `@cf/meta/llama-3.1-8b-instruct-fp8` — pensiun 2026-11-20
// - `@cf/qwen/qwen3-30b-a3b-fp8` — pensiun 2026-11-20
// - `@cf/meta/llama-3.2-1b/3b-instruct`, `@cf/qwen/qwq-32b`,
//   `@cf/deepseek-ai/deepseek-v4-*`, `@cf/moonshotai/kimi-k2.*`,
//   `@cf/zai-org/glm-5.2`, `glm-5.3-flash` — pensiun 2026-11-20
// Karena itu function ini memakai RANTAI FALLBACK: bila satu model
// mengembalikan 5028/410 (pensiun) atau error lain, otomatis coba model
// berikutnya. Hanya error kuota (429) yang langsung dikembalikan, karena
// kuota neuron habis berlaku untuk semua model. Model bisa dipaksa dari
// env `CF_AI_MODEL` (dicoba pertama, lalu rantai).
// Rantai di bawah HANYA berisi model yang tersedia di Workers FREE plan,
// diurutkan dari yang PALING MURAH neuron-nya (biaya per 1 permintaan,
// hitungan kasar prompt ~4.000 token masuk + ~200 token keluar):
// GLM-4.7 Flash ~29 neuron (~340 req/hari), Gemma 4 26B ~42 (~240/hari),
// GPT-OSS 20B ~78 (~128/hari), Llama 4 Scout ~113 (~88/hari),
// Mistral Small 3.1 ~137 (~73/hari), Qwen3.8 27B ~222 (~45/hari),
// GPT-OSS 120B ~141 (~71/hari), Llama 3.3 70B ~148 (~67/hari).
// Angka ini perkiraan dari tabel harga resmi Cloudflare — bukan jaminan.
// BUKAN "tidak ada yang gratis": sebagian besar model teks Workers AI
// gratis dengan jatah 10.000 neuron/hari. Hanya SEDIKIT model yang
// berbayar (per 6 Des 2026: GLM-5.3, DeepSeek V4.1 Flash, Inkling 2
// Small — error 5035 "not available on the Workers Free plan").
// JANGAN masukkan model berbayar itu, dan JANGAN masukkan model dari
// daftar pensiun 20 Nov 2026 (llama-3.1 fp8, llama-3.2-1b/3b,
// qwen3-30b-a3b-fp8, qwq-32b, deepseek-v4-*, kimi-k2.*, glm-5.2/5.3-flash,
// nemotron-3-120b).
const MODEL_CHAIN = [
  '@cf/zai-org/glm-4.7-flash',
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/openai/gpt-oss-20b',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/qwen/qwen3.8-27b',
  '@cf/openai/gpt-oss-120b',
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
];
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

function isQuotaError(error: any): boolean {
  return /429|exceed|quota|limit/i.test(String(error?.message || ''));
}

function isDeprecatedError(error: any): boolean {
  return /5028|deprecated|410/i.test(String(error?.message || ''));
}

function isPaidPlanError(error: any): boolean {
  return /5035|not available on the Workers Free plan|requires.*paid/i.test(String(error?.message || ''));
}

// Error fatal untuk satu model (tidak ada gunanya coba lagi tanpa schema):
// pensiun, kuota habis, atau butuh paket berbayar.
function isFatalModelError(error: any): boolean {
  return isDeprecatedError(error) || isQuotaError(error) || isPaidPlanError(error);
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

  // Rantai model: env CF_AI_MODEL (bila diisi) dicoba pertama, lalu rantai.
  const models = Array.from(
    new Set([String(env?.CF_AI_MODEL || '').trim(), ...MODEL_CHAIN].filter(Boolean)),
  );
  const messages = buildMessages(deskripsi, cleanCandidates);
  const failures: { model: string; error: string }[] = [];

  for (const model of models) {
    try {
      let result: any;
      try {
        result = await env.AI.run(model, {
          messages,
          response_format: SARAN_SCHEMA,
          temperature: 0.2,
          max_tokens: 1024,
        });
      } catch (schemaErr: any) {
        // Gagal dengan JSON mode: bila error-nya fatal (pensiun/kuota/
        // berbayar), jangan buang waktu coba lagi — langsung ke model
        // berikutnya. Bila bukan fatal (mis. model tidak dukung
        // response_format, apa pun bunyi pesannya), coba lagi tanpa itu
        // (prompt sudah memerintahkan JSON saja; parseSaranResponse
        // punya cadangan ekstraksi blok JSON).
        if (isFatalModelError(schemaErr)) throw schemaErr;
        result = await env.AI.run(model, { messages, temperature: 0.2, max_tokens: 1024 });
      }
      const text = String(result?.response || '');
      if (!text) throw new Error('Model tidak mengembalikan jawaban.');
      const saran = parseSaranResponse(text, cleanCandidates);
      if (saran === null) throw new Error('Jawaban model bukan JSON yang valid.');
      console.log(`[CF KBLI AI] OK via ${model}`);
      return createJsonResponse({ success: true, saran, source: 'workers-ai', model });
    } catch (error: any) {
      const msg = String(error?.message || 'Gagal memanggil model').slice(0, 200);
      failures.push({ model, error: msg });
      if (isQuotaError(error)) {
        return createErrorResponse(
          'Kuota gratis Workers AI (10.000 neuron/hari) habis. Coba lagi besok.',
          429,
        );
      }
      console.warn(`[CF KBLI AI] Model ${model} gagal:`, msg);
      // Model pensiun / berbayar / error lain: lanjut ke model berikutnya.
      continue;
    }
  }

  console.error('[CF KBLI AI] Semua model gagal:', JSON.stringify(failures).slice(0, 500));
  const allPaid = failures.length > 0 && failures.every((f) => isPaidPlanError({ message: f.error }));
  const allDeprecated =
    failures.length > 0 && failures.every((f) => isDeprecatedError({ message: f.error }));
  const summary = allPaid
    ? 'Semua model AI di rantai butuh paket berbayar (Workers Paid). Perbarui MODEL_CHAIN di functions/api/kbli/ai-suggest.ts ke model gratis.'
    : allDeprecated
      ? 'Semua model AI di rantai sudah pensiun. Perbarui MODEL_CHAIN di functions/api/kbli/ai-suggest.ts ke model terbaru dari katalog Cloudflare.'
      : 'Gagal memanggil Workers AI dari semua model di rantai.';
  return createErrorResponse(summary, 502, JSON.stringify(failures));
};

export const onRequestOptions = async () => {
  return handleOptions();
};
