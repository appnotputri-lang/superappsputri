// Baca SK Pengesahan Pendirian PT (PDF teks AHU) dan petakan ke form klien.
// Struktur SK tetap: Keputusan halaman 1, Lampiran modal + tabel susunan halaman 2.

export interface SkParseResult {
  skNumber?: string;
  skDate?: string; // yyyy-mm-dd
  companyName?: string;
  domicile?: string;
  deedNumber?: string;
  deedDate?: string;
  notaryName?: string;
  notaryTitle?: string;
  notaryDomicile?: string;
  capitalBase?: number;
  npwp?: string;
  capitalIssued?: number;
  people: { name: string; position: string; shares: number; total: number }[];
}

const MONTHS: Record<string, string> = {
  januari: '01', februari: '02', maret: '03', april: '04', mei: '05', juni: '06',
  juli: '07', agustus: '08', september: '09', oktober: '10', november: '11', desember: '12',
};

function toIso(day: string, monthName: string, year: string): string | undefined {
  const m = MONTHS[monthName.toLowerCase()];
  if (!m) return undefined;
  return `${year}-${m}-${day.padStart(2, '0')}`;
}

function money(s: string): number {
  return Number(s.replace(/[^\d]/g, '')) || 0;
}

export function parseSkText(raw: string): SkParseResult {
  const text = raw.replace(/\s+/g, ' ');
  const out: SkParseResult = { people: [] };

  const sk = text.match(/NOMOR\s+(AHU-[\d.]+AH\.\d+\.\d+\.TAHUN\s+\d{4})/i);
  if (sk) out.skNumber = sk[1].replace(/\s+/g, ' ').toUpperCase();
  // SP penerimaan pemberitahuan: Nomor : AHU-AH.01.03-0409831
  if (!out.skNumber) {
    const sp = text.match(/Nomor\s*:?\s*(AHU-AH\.[\d.-]+)/i);
    if (sp) out.skNumber = sp[1].toUpperCase();
  }

  const company = text.match(/PERSEROAN TERBATAS\s+(PT\s+[A-Z][A-Z ]+?)\s+Menimbang/i)
    || text.match(/Perubahan Data Perseroan\s+(PT\s+[A-Z][A-Z ]+?)\s+Sesuai/i);
  if (company) out.companyName = company[1].trim();

  const deed = text.match(/Akta(?: Notaris)? Nomor\s+(\d+)\s+Tanggal\s+(\d{1,2})\s+(\w+)\s+(\d{4})\s+yang dibuat oleh\s+(?:Notaris\s+)?([A-Z][A-Z. ]+?),\s*([A-Z., ]+?)(?:\s+tentang|,?\s*berkedudukan)/i);
  if (deed) {
    out.deedNumber = deed[1];
    out.deedDate = toIso(deed[2], deed[3], deed[4]);
    out.notaryName = deed[5].trim();
    out.notaryTitle = deed[6].trim();
  }

  const domicile = text.match(/berkedudukan di\s+([A-Z][A-Z ]+?)\s+karena telah sesuai/i)
    || text.match(/dengan NPWP\s+[\d.]+\s+yang berkedudukan di\s+([A-Z][A-Z ]+?)\s+karena/i);
  if (domicile) out.domicile = domicile[1].trim();

  const notaryDom = text.match(/yang berkedudukan di\s+([A-Z][A-Z ]+?)\.\s+KEDUA/i)
    || text.match(/berkedudukan di\s+([A-Z][A-Z ]+?),\s+mengenai/i)
    || text.match(/yang berkedudukan di\s+([A-Z][A-Z ]+?)\.\s+KEDUA/i);
  if (notaryDom) out.notaryDomicile = notaryDom[1].trim();

  const set = text.match(/Ditetapkan di Jakarta,?\s+Tanggal\s+(\d{1,2})\s+(\w+)\s+(\d{4})/i)
    || text.match(/Diterbitkan di Jakarta,?\s+Tanggal\s+(\d{1,2})\s+(\w+)\s+(\d{4})/i);
  if (set) out.skDate = toIso(set[1], set[2], set[3]);

  const npwp = text.match(/NPWP\s*:?\s*([\d.]{15,20})/i);
  if (npwp) out.npwp = npwp[1].replace(/\D/g, '');
  const base = text.match(/Modal Dasar\s*:\s*Rp\.?\s*([\d.]+)/i);
  if (base) out.capitalBase = money(base[1]);
  const issued = text.match(/Modal Ditempatkan\s*:\s*Rp\.?\s*([\d.]+)/i);
  if (issued) out.capitalIssued = money(issued[1]);

  // Tabel lampiran: NAMA | JABATAN | - | lembar Rp total
  const rowRe = /([A-Z][A-Z .,]{2,}?)\s+(KOMISARIS UTAMA|KOMISARIS|DIREKTUR UTAMA|DIREKTUR)\s*-?\s*([\d.]+)\s+Rp\.?\s*([\d.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = rowRe.exec(text)) !== null) {
    const name = m[1].replace(/^.*?(?:Total|Direksi)\s+/i, '').replace(/^.*Rp\.?\s*[\d.]+\s*/i, '').trim();
    if (name.length < 3) continue;
    out.people.push({ name, position: m[2], shares: money(m[3]), total: money(m[4]) });
  }

  return out;
}

export async function readSkPdf(file: File): Promise<SkParseResult> {
  const pdfjsLib = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += ' ' + content.items.map((it: any) => it.str || '').join(' ');
  }
  // Backup hasil scan: teks kosong/sedikit, OCR tiap halaman pakai Tesseract lokal yang sama dengan KTP.
  if (text.replace(/\s/g, '').length < 100) {
    const moduleUrl = '/ocr/tesseract.esm.min.js';
    const tesseractModule = await import(/* @vite-ignore */ moduleUrl) as any;
    const worker = await tesseractModule.default.createWorker('ind', 1, {
      workerPath: '/ocr/core/worker.min.js',
      langPath: '/ocr/lang',
      corePath: '/ocr/core',
      workerBlobURL: false,
      gzip: true,
    });
    try {
      text = '';
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        await page.render({ canvasContext: ctx, viewport } as any).promise;
        const { data } = await worker.recognize(canvas);
        text += ' ' + (data.text || '');
      }
    } finally {
      await worker.terminate();
    }
  }
  return parseSkText(text);
}
