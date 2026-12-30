export interface KtpOcrFields {
  nik?: string;
  name?: string;
  birthCity?: string;
  birthDate?: string;
  address?: {
    fullAddress?: string;
    rt?: string;
    rw?: string;
    kelurahan?: string;
    kecamatan?: string;
    city?: string;
    province?: string;
  };
}

type OcrWorker = {
  recognize: (image: File) => Promise<{ data: { text: string } }>;
  setParameters: (params: Record<string, string>) => Promise<unknown>;
  terminate: () => Promise<unknown>;
};

const fieldValue = (lines: string[], pattern: RegExp): string => {
  const line = lines.find((value) => pattern.test(value));
  if (!line) return '';
  return line.replace(pattern, '').replace(/^\s*[:.\-]?\s*/, '').trim();
};

const parseKtpText = (rawText: string): KtpOcrFields => {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim().toUpperCase())
    .filter(Boolean);

  const nikLine = lines.find((line) => /\bNIK\b/.test(line));
  const nikDigits = nikLine?.replace(/.*?\bNIK\b/i, '').replace(/\D/g, '') || '';
  const nik = nikDigits.length >= 16
    ? nikDigits.slice(0, 16)
    : rawText.replace(/\D/g, '').match(/\d{16}/)?.[0];

  const name = fieldValue(lines, /^NAMA\b\s*/).replace(/\s+(TEMPAT|JENIS KELAMIN|ALAMAT)\b.*$/, '').trim();
  const birthLine = lines.find((line) => /TEMPAT\s*[/|]?\s*(TGL|TANGGAL)\s*LAHIR/.test(line)) || '';
  const birthValue = birthLine.replace(/^.*?(TEMPAT\s*[/|]?\s*(TGL|TANGGAL)\s*LAHIR)\s*[:.]?\s*/i, '').trim();
  const birthMatch = birthValue.match(/^(.*?)\s*,?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*$/);
  let birthDate: string | undefined;
  if (birthMatch) {
    const [, , dateText] = birthMatch;
    const [day, month, year] = dateText.split(/[./-]/).map(Number);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      birthDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const addressLine = fieldValue(lines, /^ALAMAT\b\s*/);
  const rtRw = fieldValue(lines, /^RT\s*[/|]?\s*RW\b\s*/).match(/(\d{1,3})\s*[/|]\s*(\d{1,3})/);
  const kelurahan = fieldValue(lines, /^(KEL\s*[/|]?\s*DESA|KELURAHAN|DESA)\b\s*/);
  const kecamatan = fieldValue(lines, /^KECAMATAN\b\s*/);
  const city = fieldValue(lines, /^(KABUPATEN|KAB\.?|KOTA)\b\s*/);
  const province = fieldValue(lines, /^PROVINSI\b\s*/);

  return {
    ...(nik ? { nik } : {}),
    ...(name ? { name } : {}),
    ...(birthMatch?.[1]?.trim() ? { birthCity: birthMatch[1].trim() } : {}),
    ...(birthDate ? { birthDate } : {}),
    ...(addressLine || rtRw || kelurahan || kecamatan || city || province
      ? {
          address: {
            ...(addressLine ? { fullAddress: addressLine } : {}),
            ...(rtRw ? { rt: rtRw[1], rw: rtRw[2] } : {}),
            ...(kelurahan ? { kelurahan } : {}),
            ...(kecamatan ? { kecamatan } : {}),
            ...(city ? { city } : {}),
            ...(province ? { province } : {}),
          },
        }
      : {}),
  };
};

export const readKtpLocally = async (
  image: File,
  onProgress?: (progress: number) => void
): Promise<KtpOcrFields> => {
  if (!image.type.startsWith('image/')) throw new Error('Pilih foto KTP dalam format gambar.');
  if (image.size > 15 * 1024 * 1024) throw new Error('Ukuran foto KTP maksimal 15 MB.');

  const moduleUrl = '/ocr/tesseract.esm.min.js';
  const tesseractModule = await import(/* @vite-ignore */ moduleUrl) as { default: { createWorker: (...args: any[]) => Promise<OcrWorker> } };
  const worker = await tesseractModule.default.createWorker(
    'ind',
    1,
    {
      workerPath: '/ocr/core/worker.min.js',
      langPath: '/ocr/lang',
      corePath: '/ocr/core',
      workerBlobURL: false,
      gzip: true,
      logger: (message: { status?: string; progress?: number }) => {
        if (message.status === 'recognizing text' && typeof message.progress === 'number') {
          onProgress?.(Math.round(message.progress * 100));
        }
      },
    }
  );

  try {
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
    const result = await worker.recognize(image);
    const fields = parseKtpText(result.data.text || '');
    if (!fields.nik && !fields.name) throw new Error('Tulisan KTP belum terbaca. Coba foto lebih terang, lurus, dan dekat.');
    return fields;
  } finally {
    await worker.terminate();
  }
};
