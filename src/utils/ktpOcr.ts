import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface KtpOcrFields {
  nik?: string;
  name?: string;
  birthCity?: string;
  birthDate?: string;
  salutation?: 'Tuan' | 'Nyonya' | 'Nona';
  occupation?: string;
  nikDateMismatch?: boolean;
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

export interface KtpOcrResult {
  fields: KtpOcrFields;
  imageFile: File;
  rotation: 0 | 90 | 180 | 270;
  convertedFromPdf: boolean;
  cropped: boolean;
}

type OcrWorker = {
  recognize: (image: File | HTMLCanvasElement) => Promise<{ data: { text: string } }>;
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
  const normalizedNikText = nikText.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
  const nikDigits = normalizedNikText.replace(/\D/g, '');
  const nikCandidates = new Set<string>();
  for (const run of nikDigits.match(/\d{16,}/g) || []) {
    for (let start = 0; start <= run.length - 16; start += 1) nikCandidates.add(run.slice(start, start + 16));
  }

  const name = captureField('NAMA\\b', [
    'TEMPAT\\s*[/|]?\\s*(?:TGL|TANGGAL)\\s*LAHIR', 'JENIS\\s*KELAMIN', 'GOL\\.?\\s*DARAH',
    'ALAMAT\\b', 'RT\\s*[/|]?\\s*RW\\b', 'AGAMA\\b', 'STATUS\\s*PERKAWINAN', 'PEKERJAAN\\b',
  ]);
  const afterNik = text.slice(Math.max(0, text.search(/\bNIK\b/i)));
  const afterNikNumber = afterNik.replace(/^.*?\d{16}/, '');
  const fallbackName = afterNikNumber.match(/^\s*(?:NAMA\s*[:.]?\s*)?([A-Z][A-Z ,.'-]{1,90}?)(?=\s+(?:TEMPAT|JENIS\s*KELAMIN|GOL\.?\s*DARAH|ALAMAT|RT\s*[/|]?\s*RW)\b|$)/)?.[1]?.trim();
  // OCR can append separators or nearby labels to a name. Keep the readable
  // name and its academic suffix while dropping obvious field bleed.
  const cleanName = (value: string) => value
    .split(/(?:—|–|―|_{2,}|-{2,}|#|IGILAHIR|TEMPAT\s*[/|]?\s*(?:TGL|TANGGAL)?\s*LAHIR|TEMPAT|TGL\s*LAHIR|JENIS\s*KELAMIN|ALAMAT)/i)[0]
    .replace(/[\s'“”‘’`]+$/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[^A-Z]+|[^A-Z,.' -]+$/g, '')
    .trim();
  const nameCandidate = cleanName(name || fallbackName || '');
  const resolvedName = nameCandidate.length >= 4 && nameCandidate.length <= 90 &&
    /^[A-Z][A-Z ,.'’-]*$/.test(nameCandidate) && nameCandidate.split(/\s+/).length <= 10
      ? nameCandidate
      : '';
  const birthValue = captureField('TEMPAT\\s*[/|]?\\s*(?:TGL|TANGGAL)\\s*LAHIR', [
    'JENIS\\s*KELAMIN', 'GOL\\.?\\s*DARAH', 'ALAMAT\\b', 'RT\\s*[/|]?\\s*RW\\b',
    'AGAMA\\b', 'STATUS\\s*PERKAWINAN', 'PEKERJAAN\\b',
  ]);
  const birthMatch = birthValue.match(/^(.*?)\s*,?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/);
  let birthDate: string | undefined;
  if (birthMatch) {
    const [, , dateText] = birthMatch;
    const [day, month, year] = dateText.split(/[./-]/).map(Number);
    const parsedDate = new Date(Date.UTC(year, month - 1, day));
    const validCalendarDate = parsedDate.getUTCFullYear() === year && parsedDate.getUTCMonth() === month - 1 && parsedDate.getUTCDate() === day;
    if (year >= 1900 && year <= new Date().getFullYear() && validCalendarDate) {
      birthDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const validNikCandidate = (candidate: string) => {
    const encodedDay = Number(candidate.slice(6, 8));
    const day = encodedDay > 40 ? encodedDay - 40 : encodedDay;
    const month = Number(candidate.slice(8, 10));
    if (day < 1 || day > 31 || month < 1 || month > 12) return false;
    if (!birthDate) return true;
    const [actualYear, actualMonth, actualDay] = birthDate.split('-').map(Number);
    return day === actualDay && month === actualMonth && Number(candidate.slice(10, 12)) === actualYear % 100;
  };
  const structurallyValidNik = [...nikCandidates].filter(validNikCandidate);
  const nik = structurallyValidNik[0];
  const nikDateMismatch = Boolean(birthDate && nikCandidates.size && !structurallyValidNik.length);

  const trailingIdentityStops = ['AGAMA\\b', 'STATUS\\s*PERKAWINAN', 'PEKERJAAN\\b', 'KEWARGANEGARAAN\\b', 'BERLAKU\\s*HINGGA', 'SEUMUR\\s*HIDUP'];
  const addressStops = ['RT\\s*[/|]?\\s*RW\\b', 'KEL\\s*[/|]?\\s*DESA\\b', 'KELURAHAN\\b', 'DESA\\b', 'KECAMATAN\\b', 'KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'PROVINSI\\b', ...trailingIdentityStops];
  const rawAddressLine = captureField('ALAMAT\\b', [...addressStops, 'NIK\\b', 'NAMA\\b', 'TEMPAT\\s*[/|]?\\s*(?:TGL|TANGGAL)\\s*LAHIR', 'JENIS\\s*KELAMIN', 'PEKERJAAN\\b']);
  const addressCandidate = rawAddressLine.split(/(?:—|–|―|_{2,})/)[0].replace(/^[\s"'“”‘’`]+|[\s"'“”‘’`]+$/g, '').trim();
  const addressLine = /\b(?:JL\.?|JALAN|GANG|GG\.?|KAMPUNG|KP\.?|DUSUN|DSN\.?|BLOK|PERUM|KOMP(?:LEK)?)\b/i.test(addressCandidate)
    ? addressCandidate.replace(/\s+/g, ' ').trim()
    : '';
  const rtRwText = captureField('RT\\s*[/|]?\\s*RW\\b', ['KEL\\s*[/|]?\\s*DESA\\b', 'KELURAHAN\\b', 'DESA\\b', 'KECAMATAN\\b', 'KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'PROVINSI\\b', ...trailingIdentityStops]);
  const rtRw = rtRwText.match(/(\d{1,3})\s*[/|]\s*(\d{1,3})/);
  const kelurahan = captureField('(?:KEL\\s*[/|]?\\s*DESA|KELURAHAN|DESA)\\b', ['KECAMATAN\\b', 'KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'PROVINSI\\b', ...trailingIdentityStops]);
  const kecamatan = captureField('KECAMATAN\\b', ['KEL\\s*[/|]?\\s*DESA\\b', 'KELURAHAN\\b', 'DESA\\b', 'KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'PROVINSI\\b', ...trailingIdentityStops]);
  const cityLabel = text.match(/(?:^|\\s)(KABUPATEN|KAB\\.?|KOTA)\\s+([A-Z][A-Z .'-]*?)(?=\\s+(?:PROVINSI|AGAMA|STATUS\\s*PERKAWINAN|PEKERJAAN|NIK|NAMA|TEMPAT|JENIS\\s*KELAMIN|ALAMAT)\\b|$)/);
  const cityValue = captureField('(?:KABUPATEN|KAB\\.?|KOTA)\\b', ['PROVINSI\\b', 'AGAMA\\b', 'STATUS\\s*PERKAWINAN', 'PEKERJAAN\\b', 'NIK\\b', 'NAMA\\b', 'TEMPAT\\s*[/|]?\\s*(?:TGL|TANGGAL)\\s*LAHIR', 'JENIS\\s*KELAMIN', 'ALAMAT\\b']);
  const city = cityValue ? `${cityLabel?.[1]?.startsWith('KOTA') ? 'Kota' : 'Kabupaten'} ${cityValue.replace(/\s+/g, ' ').trim()}` : '';
  const province = captureField('PROVINSI\\b', ['KABUPATEN\\b', 'KAB\\.?\\b', 'KOTA\\b', 'NIK\\b', 'NAMA\\b']);
  const gender = captureField('JENIS\\s*KELAMIN', ['GOL\\.?\\s*DARAH', 'ALAMAT\\b', 'RT\\s*[/|]?\\s*RW\\b', 'AGAMA\\b']);
  const maritalStatus = captureField('STATUS\\s*PERKAWINAN', ['PEKERJAAN\\b', 'KEWARGANEGARAAN\\b', 'BERLAKU\\s*HINGGA']);
  const occupationText = captureField('PEKERJAAN\\b', ['KEWARGANEGARAAN\\b', 'BERLAKU\\s*HINGGA', 'SEUMUR\\s*HIDUP']);
  const occupationCandidate = occupationText
    .split(/(?:—|–|―|_{2,}|-{2,})/)
    .map(value => value.replace(/^[^A-Z]+|[^A-Z/(). -]+$/g, '').trim())
    .find(value => value.length >= 2 && /^[A-Z][A-Z /().-]*$/.test(value));
  const occupationAliases = [
    'PELAJAR/MAHASISWA', 'KARYAWAN SWASTA', 'KARYAWAN BUMN', 'WIRASWASTA',
    'PEGAWAI NEGERI SIPIL', 'PNS', 'PETANI', 'BURUH', 'PEDAGANG', 'GURU',
    'DOKTER', 'SOPIR', 'TNI', 'POLRI', 'IBU RUMAH TANGGA', 'IRT',
    'PENSIUNAN', 'BELUM/TIDAK BEKERJA', 'BELUM BEKERJA', 'TIDAK BEKERJA',
  ];
  const occupation = occupationAliases.find(value => occupationCandidate?.startsWith(value))
    || (occupationCandidate && occupationCandidate.length <= 40 && occupationCandidate.split(/\s+/).length <= 4 ? occupationCandidate : '');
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
    ...(nikDateMismatch ? { nikDateMismatch: true } : {}),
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
  input: File,
  onProgress?: (progress: number) => void
): Promise<KtpOcrResult> => {
  const convertedFromPdf = input.type === 'application/pdf' || input.name.toLowerCase().endsWith('.pdf');
  if (!convertedFromPdf && !input.type.startsWith('image/')) throw new Error('Pilih foto KTP atau file PDF.');
  if (input.size > 15 * 1024 * 1024) throw new Error('Ukuran file KTP maksimal 15 MB.');

  let image = input;
  if (convertedFromPdf) {
    const pdf = await pdfjsLib.getDocument({ data: await input.arrayBuffer() }).promise;
    try {
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Browser tidak dapat mengolah halaman PDF.');
      await page.render({ canvasContext: context, viewport }).promise;
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('PDF gagal diubah menjadi JPG.')), 'image/jpeg', 0.92));
      image = new File([blob], input.name.replace(/\.pdf$/i, '') + '.jpg', { type: 'image/jpeg' });
    } finally {
      await pdf.destroy();
    }
  }
  if (image.size > 15 * 1024 * 1024) throw new Error('Hasil JPG lebih dari 15 MB. Gunakan file KTP yang lebih kecil.');

  const rotateImage = async (source: File, degrees: 90 | 180 | 270): Promise<File> => {
    const bitmap = await createImageBitmap(source);
    const sideways = degrees === 90 || degrees === 270;
    const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
    const sourceWidth = Math.round(bitmap.width * scale);
    const sourceHeight = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = sideways ? sourceHeight : sourceWidth;
    canvas.height = sideways ? sourceWidth : sourceHeight;
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); throw new Error('Browser tidak dapat memutar foto KTP.'); }
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(degrees * Math.PI / 180);
    context.drawImage(bitmap, -sourceWidth / 2, -sourceHeight / 2, sourceWidth, sourceHeight);
    bitmap.close();
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Foto KTP gagal diproses.')), 'image/jpeg', 0.92));
    return new File([blob], source.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  };

  const cropKtpObject = async (source: File): Promise<{ file: File; cropped: boolean }> => {
    const bitmap = await createImageBitmap(source);
    const sourceWidth = bitmap.width, sourceHeight = bitmap.height;
    const sampleScale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
    const sample = document.createElement('canvas');
    sample.width = Math.max(1, Math.round(bitmap.width * sampleScale));
    sample.height = Math.max(1, Math.round(bitmap.height * sampleScale));
    const sampleContext = sample.getContext('2d', { willReadFrequently: true });
    if (!sampleContext) { bitmap.close(); return { file: source, cropped: false }; }
    sampleContext.drawImage(bitmap, 0, 0, sample.width, sample.height);
    const pixels = sampleContext.getImageData(0, 0, sample.width, sample.height).data;
    let minX = sample.width, minY = sample.height, maxX = -1, maxY = -1, matching = 0;
    for (let y = 0; y < sample.height; y += 1) {
      for (let x = 0; x < sample.width; x += 1) {
        const index = (y * sample.width + x) * 4;
        const red = pixels[index], green = pixels[index + 1], blue = pixels[index + 2];
        // Indonesian KTP cards have a broad cyan/blue security background.
        // Ignore neutral page/paper pixels so a PDF page can be tightly cropped.
        if (blue >= 95 && green >= 85 && blue > red * 1.12 && green > red * 1.08 && blue >= green * 0.82) {
          matching += 1;
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
    }
    bitmap.close();
    const boxWidth = maxX - minX + 1, boxHeight = maxY - minY + 1;
    const ratio = boxWidth / Math.max(1, boxHeight);
    const boxArea = boxWidth * boxHeight;
    if (matching < sample.width * sample.height * 0.002 || boxArea < sample.width * sample.height * 0.004 || ratio < 0.38 || ratio > 2.65) {
      return { file: source, cropped: false };
    }
    const padX = Math.round(boxWidth * 0.07), padY = Math.round(boxHeight * 0.07);
    const x1 = Math.max(0, minX - padX), y1 = Math.max(0, minY - padY);
    const x2 = Math.min(sample.width, maxX + padX + 1), y2 = Math.min(sample.height, maxY + padY + 1);
    const cropX = Math.round(x1 / sampleScale), cropY = Math.round(y1 / sampleScale);
    const cropWidth = Math.min(sourceWidth - cropX, Math.round((x2 - x1) / sampleScale));
    const cropHeight = Math.min(sourceHeight - cropY, Math.round((y2 - y1) / sampleScale));
    const cropBitmap = await createImageBitmap(source);
    const canvas = document.createElement('canvas');
    canvas.width = cropWidth; canvas.height = cropHeight;
    const context = canvas.getContext('2d');
    if (!context) { cropBitmap.close(); return { file: source, cropped: false }; }
    context.drawImage(cropBitmap, cropX, cropY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
    cropBitmap.close();
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Area KTP gagal dipotong.')), 'image/jpeg', 0.94));
    return { file: new File([blob], source.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }), cropped: true };
  };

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
    const cropResult = await cropKtpObject(image);
    image = cropResult.file;
    const score = (fields: KtpOcrFields) => (fields.nik ? 5 : 0) + (fields.name ? 4 : 0) + (fields.birthDate ? 3 : 0) + (fields.birthCity ? 2 : 0) + (fields.occupation ? 1 : 0) + (fields.address?.rt ? 1 : 0);
    const recognizeBest = async (source: File) => {
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      let primary = parseKtpText((await worker.recognize(source)).data.text || '');
      await worker.setParameters({ tessedit_pageseg_mode: '11' });
      const alternate = parseKtpText((await worker.recognize(source)).data.text || '');
      if (score(alternate) > score(primary)) primary = alternate;

      // A larger grayscale pass helps Tesseract distinguish compact KTP print
      // without sending the image to a remote OCR service.
      const bitmap = await createImageBitmap(source);
      const scale = Math.min(2.5, 2400 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (context) {
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        for (let index = 0; index < image.data.length; index += 4) {
          const luminance = image.data[index] * 0.299 + image.data[index + 1] * 0.587 + image.data[index + 2] * 0.114;
          const contrasted = Math.max(0, Math.min(255, (luminance - 128) * 1.35 + 128));
          image.data[index] = contrasted;
          image.data[index + 1] = contrasted;
          image.data[index + 2] = contrasted;
        }
        context.putImageData(image, 0, 0);
        await worker.setParameters({ tessedit_pageseg_mode: '6' });
        const enhanced = parseKtpText((await worker.recognize(canvas)).data.text || '');
        if (score(enhanced) > score(primary)) primary = enhanced;
      }
      bitmap.close();
      return primary;
    };

    let fields = await recognizeBest(image);
    let bestImage = image;
    let bestRotation: KtpOcrResult['rotation'] = 0;
    // Retry rotated variants only when the upright pass did not find enough
    // reliable identity fields. This keeps normal photos fast while handling
    // sideways or upside-down KTP photos automatically.
    if (score(fields) < 9) {
      for (const degrees of [90, 270, 180] as const) {
        const rotated = await rotateImage(image, degrees);
        const rotatedFields = await recognizeBest(rotated);
        if (score(rotatedFields) > score(fields)) {
          fields = rotatedFields;
          bestImage = rotated;
          bestRotation = degrees;
        }
        if (score(fields) >= 9) break;
      }
    }

    // KTP text uses a stable layout. Read value-only strips individually after
    // rotation/cropping so neighboring labels and city names cannot bleed into
    // the name, NIK, or address fields. The whole-card pass remains the fallback
    // for older or unusually composed scans.
    const cardBitmap = await createImageBitmap(bestImage);
    const regionText: Record<string, string> = {};
    if (cardBitmap.width > cardBitmap.height) {
      const cardRegions = {
        nik: [0.22, 0.18, 0.56, 0.105],
        name: [0.25, 0.265, 0.56, 0.075],
        birthDate: [0.39, 0.345, 0.38, 0.07],
        village: [0.27, 0.552, 0.50, 0.045],
        district: [0.27, 0.595, 0.50, 0.045],
      } as const;
      for (const [field, [x, y, width, height]] of Object.entries(cardRegions)) {
        const numericField = field === 'nik';
        await worker.setParameters({
          tessedit_pageseg_mode: '7',
          tessedit_char_whitelist: numericField
            ? '0123456789OoIl|'
            : field === 'birthDate'
              ? '0123456789OoIl|./-'
              : 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz .\'-/',
        });
        const canvas = document.createElement('canvas');
        const cropWidth = Math.max(1, Math.round(cardBitmap.width * width));
        const cropHeight = Math.max(1, Math.round(cardBitmap.height * height));
        canvas.width = cropWidth * 3;
        canvas.height = cropHeight * 3;
        const context = canvas.getContext('2d');
        if (!context) continue;
        context.drawImage(
          cardBitmap,
          Math.round(cardBitmap.width * x), Math.round(cardBitmap.height * y), cropWidth, cropHeight,
          0, 0, canvas.width, canvas.height
        );
        regionText[field] = (await worker.recognize(canvas)).data.text || '';
        if (numericField) {
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
          for (let index = 0; index < pixels.data.length; index += 4) {
            const luminance = pixels.data[index] * 0.299 + pixels.data[index + 1] * 0.587 + pixels.data[index + 2] * 0.114;
            const ink = luminance < 165 ? 0 : 255;
            pixels.data[index] = ink;
            pixels.data[index + 1] = ink;
            pixels.data[index + 2] = ink;
          }
          context.putImageData(pixels, 0, 0);
          await worker.setParameters({ tessedit_pageseg_mode: '13', tessedit_char_whitelist: '0123456789OoIl|' });
          regionText.nikBinary = (await worker.recognize(canvas)).data.text || '';
        }
      }
    }
    cardBitmap.close();
    // Keep fixed strips limited to numeric and geographic rows. Full-card OCR
    // remains the source for names and other fields whose lines can shift.
    const zoneDateText = (regionText.birthDate || '').replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
    const numericReads = [regionText.nik, regionText.nikBinary].map(value =>
      parseKtpText(`NIK ${value || ''} TEMPAT/TGL LAHIR X, ${zoneDateText}`)
    );
    const numericFields = numericReads.find(value => value.nik && !value.nikDateMismatch)
      || numericReads.find(value => value.nikDateMismatch)
      || numericReads[0];
    const nameFields = parseKtpText(`NAMA ${regionText.name || ''} TEMPAT/TGL LAHIR X, 01/01/2000`);
    const cleanLocation = (raw: string | undefined) => {
      const value = (raw || '')
        .toUpperCase()
        .replace(/(?:KEL\s*[/|]?\s*DESA|KELURAHAN|DESA|KECAMATAN)\s*[:.]?/g, ' ')
        .split(/\b(?:AGAMA|STATUS|PERKAWINAN|PEKERJAAN|KEWARGANEGARAAN|BERLAKU|SEUMUR)\b/)[0]
        .replace(/[^A-Z .'-]/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/\s+[A-Z]{1,2}$/, '')
        .trim();
      const banned = /\b(?:ISLAM|KRISTEN|KATOLIK|HINDU|BUDDHA|KONGHUCU|STATUS|PERKAWINAN|CERAI|HIDUP|PEKERJAAN|WIRASWASTA|WNI)\b/;
      return value.length >= 2 && value.length <= 40 && value.split(' ').length <= 4 && !banned.test(value) ? value : '';
    };
    const village = cleanLocation(regionText.village) || cleanLocation(fields.address?.kelurahan);
    const district = cleanLocation(regionText.district) || cleanLocation(fields.address?.kecamatan);
    fields = {
      ...fields,
      name: nameFields.name || fields.name,
      nik: numericFields.nikDateMismatch ? undefined : (numericFields.nik || fields.nik),
      nikDateMismatch: numericFields.nik ? false : Boolean(numericFields.nikDateMismatch || fields.nikDateMismatch),
      birthDate: numericFields.birthDate || fields.birthDate,
      address: {
        ...fields.address,
        ...(village ? { kelurahan: village } : {}),
        ...(district ? { kecamatan: district } : {}),
      },
    };
    if (!fields.nik && !fields.name) throw new Error('NIK/nama belum terbaca dengan cukup yakin. Coba foto lebih terang dan lurus, lalu periksa atau isi data secara manual.');
    return { fields, imageFile: bestImage, rotation: bestRotation, convertedFromPdf, cropped: cropResult.cropped };
  } finally {
    await worker.terminate();
  }
};
