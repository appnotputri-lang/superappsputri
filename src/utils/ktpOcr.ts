export interface KtpOcrFields {
  nik?: string;
  name?: string;
  birthCity?: string;
  birthDate?: string;
  salutation?: 'Tuan' | 'Nyonya' | 'Nona';
  occupation?: string;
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

const parseKtpText = (rawText: string): KtpOcrFields => {
  const text = rawText.replace(/\s+/g, ' ').trim().toUpperCase();
  const captureField = (label: string, stops: string[]) => {
    const stopLabels = stops.join('|');
    const match = text.match(new RegExp(`(?:^|\\s)(?:${label})\\s*[:.]?\\s*([\\s\\S]*?)(?=\\s+(?:${stopLabels})\\s*[:.]?|$)`, 'i'));
    return (match?.[1] || '').replace(/^[:.\-\s]+|[:.\-\s]+$/g, '').trim();
  };

  const nikText = captureField('NIK\\b', ['NAMA\\b', 'TEMPAT\\s*[/|]?\\s*(?:TGL|TANGGAL)\\s*LAHIR', 'JENIS\\s*KELAMIN', 'ALAMAT\\b']);
  const nik = nikText.replace(/\D/g, '').match(/\d{16}/)?.[0]
    || text.match(/\b\d{16}\b/)?.[0];

  const name = captureField('NAMA\\b', [
    'TEMPAT\\s*[/|]?\\s*(?:TGL|TANGGAL)\\s*LAHIR', 'JENIS\\s*KELAMIN', 'GOL\\.?\\s*DARAH',
    'ALAMAT\\b', 'RT\\s*[/|]?\\s*RW\\b', 'AGAMA\\b', 'STATUS\\s*PERKAWINAN', 'PEKERJAAN\\b',
  ]);
  const afterNik = text.slice(Math.max(0, text.search(/\bNIK\b/i)));
  const afterNikNumber = afterNik.replace(/^.*?\d{16}/, '');
  const fallbackName = afterNikNumber.match(/^\s*(?:NAMA\s*[:.]?\s*)?([A-Z][A-Z .'-]{1,70}?)(?=\s+(?:TEMPAT|JENIS\s*KELAMIN|GOL\.?\s*DARAH|ALAMAT|RT\s*[/|]?\s*RW)\b|$)/)?.[1]?.trim();
  // OCR often interprets the dashed separators and nearby labels as part of
  // the person's name. Keep only the first clean name segment and refuse
  // values containing digits or OCR control characters.
  const cleanName = (value: string) => value
    .split(/(?:—|–|―|_{2,}|-{2,}|#|IGILAHIR|TEMPAT\s*LAHIR|TGL\s*LAHIR)/i)[0]
    .replace(/\s+/g, ' ')
    .replace(/^[^A-Z]+|[^A-Z.' -]+$/g, '')
    .trim();
  const nameCandidate = cleanName(name || fallbackName || '');
  const resolvedName = nameCandidate.length >= 2 && nameCandidate.length <= 70 &&
    /^[A-Z][A-Z .'’-]*$/.test(nameCandidate) && nameCandidate.split(/\s+/).length <= 8
      ? nameCandidate
      : '';
  const birthValue = captureField('TEMPAT\\s*[/|]?\\s*(?:TGL|TANGGAL)\\s*LAHIR', [
    'JENIS\\s*KELAMIN', 'GOL\\.?\\s*DARAH', 'ALAMAT\\b', 'RT\\s*[/|]?\\s*RW\\b',
    'AGAMA\\b', 'STATUS\\s*PERKAWINAN', 'PEKERJAAN\\b',
  ]);
  const birthMatch = birthValue.match(/^(.*?)\s*,?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*$/);
  let birthDate: string | undefined;
  if (birthMatch) {
    const [, , dateText] = birthMatch;
    const [day, month, year] = dateText.split(/[./-]/).map(Number);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      birthDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const addressStops = ['RT\\s*[/|]?\\s*RW\\b', 'KEL\\s*[/|]?\\s*DESA\\b', 'KELURAHAN\\b', 'DESA\\b', 'KECAMATAN\\b', 'KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'PROVINSI\\b', 'AGAMA\\b'];
  const rawAddressLine = captureField('ALAMAT\\b', addressStops);
  const addressCandidate = rawAddressLine.split(/(?:—|–|―|_{2,})/)[0].trim();
  const addressLine = /\b(?:JL\.?|JALAN|GANG|GG\.?|KAMPUNG|KP\.?|DUSUN|DSN\.?|BLOK|PERUM|KOMP(?:LEK)?)\b/i.test(addressCandidate)
    ? addressCandidate.replace(/\s+/g, ' ').trim()
    : '';
  const rtRwText = captureField('RT\\s*[/|]?\\s*RW\\b', ['KEL\\s*[/|]?\\s*DESA\\b', 'KELURAHAN\\b', 'DESA\\b', 'KECAMATAN\\b', 'KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'PROVINSI\\b', 'AGAMA\\b']);
  const rtRw = rtRwText.match(/(\d{1,3})\s*[/|]\s*(\d{1,3})/);
  const kelurahan = captureField('(?:KEL\\s*[/|]?\\s*DESA|KELURAHAN|DESA)\\b', ['KECAMATAN\\b', 'KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'PROVINSI\\b', 'AGAMA\\b']);
  const kecamatan = captureField('KECAMATAN\\b', ['KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'PROVINSI\\b', 'AGAMA\\b']);
  const city = captureField('(?:KABUPATEN|KAB\\.?|KOTA)\\b', ['PROVINSI\\b', 'AGAMA\\b', 'STATUS\\s*PERKAWINAN', 'PEKERJAAN\\b']);
  const province = captureField('PROVINSI\\b', ['KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'NIK\\b', 'NAMA\\b']);
  const gender = captureField('JENIS\\s*KELAMIN', ['GOL\\.?\\s*DARAH', 'ALAMAT\\b', 'RT\\s*[/|]?\\s*RW\\b', 'AGAMA\\b']);
  const maritalStatus = captureField('STATUS\\s*PERKAWINAN', ['PEKERJAAN\\b', 'KEWARGANEGARAAN\\b', 'BERLAKU\\s*HINGGA']);
  const occupationText = captureField('PEKERJAAN\\b', ['KEWARGANEGARAAN\\b', 'BERLAKU\\s*HINGGA', 'SEUMUR\\s*HIDUP']);
  const occupationCandidate = occupationText
    .split(/(?:—|–|―|_{2,}|-{2,})/)
    .map(value => value.replace(/^[^A-Z]+|[^A-Z/(). -]+$/g, '').trim())
    .find(value => value.length >= 2 && /^[A-Z][A-Z /().-]*$/.test(value));
  const occupation = occupationCandidate && occupationCandidate.length <= 60 ? occupationCandidate : '';
  const salutation = /LAKI[- ]LAKI/.test(gender)
    ? 'Tuan'
    : /PEREMPUAN/.test(gender)
      ? (/BELUM\s*KAWIN/.test(maritalStatus) ? 'Nona' : 'Nyonya')
      : undefined;

  return {
    ...(nik ? { nik } : {}),
    ...(resolvedName ? { name: resolvedName } : {}),
    ...(birthMatch?.[1]?.trim() ? { birthCity: birthMatch[1].trim() } : {}),
    ...(birthDate ? { birthDate } : {}),
    ...(salutation ? { salutation } : {}),
    ...(occupation ? { occupation } : {}),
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
    let recognizedText = result.data.text || '';
    let fields = parseKtpText(recognizedText);
    if (!fields.name || !fields.birthDate || !fields.birthCity) {
      await worker.setParameters({ tessedit_pageseg_mode: '11' });
      const alternateLayout = await worker.recognize(image);
      const alternateFields = parseKtpText(alternateLayout.data.text || '');
      fields = {
        ...alternateFields,
        ...fields,
        name: fields.name || alternateFields.name,
        birthCity: fields.birthCity || alternateFields.birthCity,
        birthDate: fields.birthDate || alternateFields.birthDate,
        address: { ...alternateFields.address, ...fields.address },
      };
    }
    if (!fields.nik && !fields.name) throw new Error('NIK/nama belum terbaca dengan cukup yakin. Coba foto lebih terang dan lurus, lalu periksa atau isi data secara manual.');
    return fields;
  } finally {
    await worker.terminate();
  }
};
