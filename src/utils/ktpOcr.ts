import { prepareKtp } from './ktpLayout';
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
  regions: { provinces: string[]; cities: string[]; districts: string[]; villages: string[] };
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

type Read = KtpOcrFields & { numbers: string[] };

const digits = (text: string) => text.toUpperCase().replace(/O/g, '0').replace(/[IL|]/g, '1');

function parseNumbers(line = '') {
  // Never concatenate fragments across lines or truncate an overlong number.
  const runs = line.toUpperCase().match(/[0-9OIL|][0-9OIL| .-]{14,}[0-9OIL|]/g) || [];
  return runs.map(run => digits(run).replace(/[ .-]/g, '')).filter(run => /^\d{16}$/.test(run));
}

function parseBirth(line = '') {
  const match = line.match(/^(.*?)([0-9OIL|]{1,2}\s*[./-]\s*[0-9OIL|]{1,2}\s*[./-]\s*[0-9OIL|]{4})(?!\d)/);
  if (!match) return {};
  const [day, month, year] = digits(match[2]).split(/[./-]/).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || date.getTime() > Date.now() || date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return {};
  const city = match[1].split(':').pop()!.replace(/^[^A-Z]+|[^A-Z]+$/g, '').trim();
  return {
    birthDate: date.toISOString().slice(0, 10),
    birthCity: /^[A-Z][A-Z .'’-]{1,38}$/.test(city) && !/\b(?:TGL|LAHIR|TEMPAT|NAMA)\b/.test(city) ? city : undefined,
  };
}

function cleanName(text = '') {
  const name = text.replace(/^[^A-Z]+|[,\s.]+$/g, '').replace(/\s*,\s*/g, ', ').trim();
  if (!/^[A-Z][A-Z ,.'’-]{1,89}$/.test(name) || /(?:\s[.]\s|--|[.]{2}|\b(?:NIK|NAMA|TGL|TEMPAT|LAHIR|JENIS|ALAMAT|KELAMIN|DARAH)\b)/.test(name)) return;
  const words = name.split(',')[0].split(/\s+/);
  if (words.length > 10 || words.filter(w => w.length <= 2).length >= 4) return;
  return name;
}

function cleanLocation(text = '') {
  const value = text.replace(/^[^A-Z]+/, '').split(/[—―_|]|\b(?:AGAMA|ISLAM|KRISTEN|KATOLIK|HINDU|BUDDHA|KONGHUCU|STATUS|PERKAWINAN|KAWIN|CERAI|PEKERJAAN|WNI|KEWARGANEGARAAN|BERLAKU|NIK|NAMA)\b/)[0]
    .replace(/^[^A-Z]+|[.,:;\s]+$/g, '').trim();
  return /^[A-Z][A-Z0-9 .'’-]{1,48}$/.test(value) ? value : undefined;
}

function parseRtRw(line = '') {
  const pair = digits(line.replace(/\|/g, '/')).match(/(?:^|\s)(\d{1,3})\s*\/\s*(\d{1,3})(?!\d)/);
  return pair ? { rt: pair[1], rw: pair[2] } : undefined;
}

const occupations = [
  'PELAJAR/MAHASISWA', 'KARYAWAN SWASTA', 'KARYAWAN BUMN', 'WIRASWASTA',
  'PEGAWAI NEGERI SIPIL', 'PNS', 'PETANI', 'BURUH', 'PEDAGANG', 'GURU',
  'DOKTER', 'SOPIR', 'TNI', 'POLRI', 'IBU RUMAH TANGGA', 'IRT',
  'PENSIUNAN', 'BELUM/TIDAK BEKERJA', 'BELUM BEKERJA', 'TIDAK BEKERJA',
];

function parseOccupation(text = '') {
  const value = text.replace(/\s*\/\s*/g, '/').replace(/^[^A-Z]+|[^A-Z)]+$/g, '');
  if (/^PELAJAR[ /]+MAHASISWA\b/.test(value)) return 'PELAJAR/MAHASISWA';
  return occupations.find(job => value === job || value.startsWith(job + ' ')) ||
    (/^[A-Z][A-Z /().-]{1,39}$/.test(value) && value.split(' ').length <= 4 ? value : undefined);
}

function parseSalutation(gender = '', marital = ''): Read['salutation'] {
  if (/LAKI[- ]?LAKI/.test(gender)) return 'Tuan';
  if (/PEREMPUAN/.test(gender)) return /BELUM\s*KAWIN/.test(marital) ? 'Nona' : 'Nyonya';
}

const linesOf = (raw: string) => raw.toUpperCase().split(/[\r\n]+/)
  .map(line => line.replace(/\s+/g, ' ').replace(/^[\s:;="'“”‘’|]+|[\s"'“”‘’|]+$/g, '')).filter(Boolean);

function parseKtpText(raw: string): Read {
  // Keep the original line boundaries. Sparse OCR may put the label and its
  // value on separate lines, but a missing value must never consume a label.
  const labels = {
    province: /^PR[O0]V[I1]NS[I1]\b/,
    city: /^(?:KABUPATEN|KAB|KOTA)\b/,
    nik: /^N[I1L|]K\b/,
    name: /^NAMA\b/,
    birth: /^(?:TEMPAT\s*[/|.,-]?\s*)?(?:TGL|TANGGAL|TGI|TCL)\s*LAH[I1L]R\b/,
    gender: /^JEN[I1]S\s*KELAM[I1]N\b/,
    street: /^ALAMAT\b/,
    rt: /^RT\s*[/|.-]?\s*RW\b/,
    village: /^(?:KE[L1I]?\s*[./|F-]?\s*[DO]ESA|KELURAHAN|DESA|KEL)\b/,
    district: /^(?:KECAMATAN|KEC)\b/,
    religion: /^AGAMA\b/,
    marital: /^STATUS(?:\s*PERKAWINAN)?\b/,
    job: /^PEKERJAAN\b/,
    citizenship: /^KEWARGANEGARAAN\b/,
    expiry: /^BERLAKU\b/,
  };
  type Key = keyof typeof labels;
  const parts: Partial<Record<Key, string>> = {};
  const lines = linesOf(raw);
  let key: Key | undefined;
  let cityPrefix = '';
  for (const line of lines) {
    const label = (Object.keys(labels) as Key[]).find(k => labels[k].test(line));
    if (label) {
      // A second city near the signature may be split across lines.
      if (label === 'city' && parts.city) {
        key = undefined;
        continue;
      }
      key = label;
      if (key === 'city') cityPrefix = line.startsWith('KOTA') ? 'Kota ' : 'Kabupaten ';
      parts[key] = line.replace(labels[key], '').replace(/^[\s.:;="'“”‘’|-]+/, '');
    } else if (key && !parts[key]) {
      parts[key] = line;
    } else if (key === 'name' && (parts.name?.endsWith(',') || /^[A-Z.]{1,5}(?:\s+[A-Z.]{1,5})?$/.test(line))) {
      parts.name += ' ' + line;
      key = undefined;
    } else {
      key = undefined;
    }
  }

  const rt = parseRtRw(parts.rt) || lines.filter(line => /^[0-9OIL]{3}\s*[/|]\s*[0-9OIL]{3}$/.test(line))
    .map(parseRtRw).find(Boolean);
  // Sparse layout can separate the place and date from the birth label.
  // Exclude the card's issue and expiry dates below the address.
  const end = lines.findIndex(line => labels.gender.test(line) || labels.street.test(line) || labels.rt.test(line));
  const birth = parseBirth(parts.birth);
  const datedRow = !birth.birthDate && end > 0
    ? lines.slice(0, end).map(parseBirth).find(row => row.birthDate && row.birthCity)
    : undefined;
  const city = cleanLocation(parts.city);
  const street = parts.street?.replace(/^[^A-Z0-9]+/, '').split(/\b(?:RT\s*[/|]?\s*RW|KEL\/DESA|KECAMATAN|AGAMA)\b|[—―_|]/)[0].replace(/[:\s]+$/, '');
  return {
    numbers: parseNumbers(parts.nik),
    name: cleanName(parts.name),
    ...(datedRow || birth),
    occupation: parseOccupation(parts.job) || lines.find(line => occupations.includes(line)),
    salutation: parseSalutation(parts.gender || lines.find(line => /\b(?:PEREMPUAN|LAKI[- ]?LAKI)\b/.test(line)), parts.marital),
    address: {
      ...rt,
      fullAddress: street && street.length <= 100 && /[A-Z]{2}/.test(street) ? street : undefined,
      province: cleanLocation(parts.province),
      city: city ? cityPrefix + city : undefined,
      kelurahan: cleanLocation(parts.village?.split(/\bKECAMATAN\b/)[0]),
      kecamatan: cleanLocation(parts.district),
    },
  };
}

// Anchor the value column at a real birth date and RT/RW. Either the name or
// the street can wrap. Do not infer a location from a fixed height on the page.
function parseColumn(raw: string): Read {
  const lines = linesOf(raw);
  const birth = lines.findIndex(line => parseBirth(line).birthDate);
  const rt = lines.findIndex(line => parseRtRw(line));
  // RT/RW anchors the village independently of the name and birth rows.
  // These candidates still have to match the district's list in the form.
  // A missing village row can shift the district into its place.
  const kecamatan = rt >= 0 ? cleanLocation(lines[rt + 2]) : undefined;
  const kelurahan = kecamatan ? cleanLocation(lines[rt + 1]) : undefined;
  if (birth < 1 || birth > 3 || rt < birth + 3 || rt > birth + 5) {
    return { numbers: [], address: { kelurahan } };
  }
  const status = lines.find(line => /\b(?:KAWIN|CERAI)\b/.test(line));
  // A wrapped street occupies both rows between gender and RT/RW.
  const street = lines.slice(birth + 2, rt);
  const wrapped = street.length === 2 && street.every(line =>
    /^[A-Z0-9][A-Z0-9.,'’ /()-]+$/.test(line) && !/\b(?:KELAMIN|DARAH|RT|RW|AGAMA)\b/.test(line)
  ) ? street.join(' ').replace(/\s*-\s*/g, '-') : undefined;
  return {
    numbers: [],
    name: cleanName(lines.slice(0, birth).join(' ')),
    ...parseBirth(lines[birth]),
    salutation: parseSalutation(lines[birth + 1], status),
    occupation: lines.slice(rt + 3).map(parseOccupation).find(job => occupations.includes(job)),
    address: {
      ...parseRtRw(lines[rt]),
      fullAddress: wrapped && wrapped.length <= 100 ? wrapped : undefined,
      kelurahan,
      kecamatan,
    },
  };
}

function uniqueBest(values: (string | undefined)[]) {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) || 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  if (ranked.length > 1 && ranked[0][1] === ranked[1][1]) return;
  return ranked[0]?.[0];
}

function mergeReads(cardReads: Read[], numberReads: string[], shapes?: string[], column?: Read) {
  const reads = column ? [...cardReads, column] : cardReads;
  // Vote only among complete 16-digit readings. Birth data is independent.
  const numbers = [...reads.flatMap(r => r.numbers), ...numberReads];
  const nik = uniqueBest(numbers.map(n =>
    n.replace(/\d/g, (digit, index) => {
      const shape = shapes?.[index];
      if (shape === '6' && digit === '5') return shape;
      if (shape === '1' && /[235]/.test(digit)) return shape;
      if (shape === '4' && /[589]/.test(digit)) return shape;
      return digit;
    })
  ));
  const birthDate = uniqueBest(reads.map(r => r.birthDate));
  const names = reads.map(r => r.name).filter(Boolean);
  const columnName = column?.name;
  const baseName = uniqueBest(names.map(n => n.split(',')[0])) ||
    (columnName && cardReads.some(r => r.name?.startsWith(columnName + ' ')) ? columnName : undefined);
  const name = baseName && (uniqueBest(names.filter(n => n.startsWith(baseName + ', '))) || baseName);
  const fields: KtpOcrFields = {
    nik, name, birthDate,
    birthCity: uniqueBest(reads.filter(r => r.birthDate === birthDate).map(r => r.birthCity)),
    salutation: uniqueBest(reads.map(r => r.salutation)) as Read['salutation'],
    occupation: uniqueBest(reads.map(r => r.occupation)),
  };
  const address: KtpOcrFields['address'] = {};
  const street = column?.address?.fullAddress || uniqueBest(cardReads.map(r => r.address?.fullAddress));
  if (street) address.fullAddress = street;
  const rtRw = uniqueBest(reads.map(r => r.address?.rt && r.address.rt + '/' + r.address.rw));
  if (rtRw) [address.rt, address.rw] = rtRw.split('/');
  fields.address = address;
  // Keep unverified region text out of the form and persisted data.
  const regions = {
    provinces: reads.map(r => r.address?.province).filter(Boolean),
    cities: reads.map(r => r.address?.city).filter(Boolean),
    districts: reads.map(r => r.address?.kecamatan).filter(Boolean),
    villages: reads.map(r => r.address?.kelurahan).filter(Boolean),
  };
  return { fields, regions };
}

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
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(4, 3600 / Math.max(size.width, size.height)) });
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
    const recognizeCard = async (source: File) => {
      const bitmap = await createImageBitmap(source);
      let prepared: ReturnType<typeof prepareKtp>;
      try {
        prepared = prepareKtp(bitmap);
      } finally {
        bitmap.close();
      }
      const reads: Read[] = [];
      const scan = async (input: File | HTMLCanvasElement, mode: string) => {
        await worker.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: '' });
        reads.push(parseKtpText((await worker.recognize(input)).data.text));
      };
      await scan(source, '6');
      await scan(source, '11');
      if (prepared) await scan(prepared.canvas, '6');
      const score = Math.max(...reads.map(r =>
        (r.numbers.length ? 5 : 0) + (r.name ? 4 : 0) +
        (r.birthDate ? 3 : 0) + (r.birthCity ? 2 : 0) + (r.occupation ? 1 : 0) +
        (r.address?.rt ? 1 : 0) + (r.address?.province ? 1 : 0) + (r.address?.city ? 1 : 0)
      ));
      return { reads, score, number: prepared?.number, values: prepared?.values,
        shapes: prepared?.shapes, header: prepared?.header };
    };

    let best = await recognizeCard(image);
    let bestImage = image;
    let bestRotation: KtpOcrResult['rotation'] = 0;
    for (const degrees of [90, 270, 180] as const) {
      if (best.score >= 9) break;
      const rotated = await rotateImage(image, degrees);
      const candidate = await recognizeCard(rotated);
      if (candidate.score > best.score) {
        best = candidate;
        bestImage = rotated;
        bestRotation = degrees;
      }
    }

    const numberReads: string[] = [];
    let column: Read | undefined;
    if (best.values && best.number) {
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      if (best.header && !best.reads.some(r => r.address?.province && r.address?.city)) {
        const header = (await worker.recognize(best.header())).data.text;
        const { province, city } = parseKtpText(header).address;
        best.reads.push({ numbers: [], address: { province, city } });
      }
      column = parseColumn((await worker.recognize(best.values)).data.text);
      for (const mode of ['7', '13']) {
        await worker.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: '0123456789' });
        numberReads.push(...parseNumbers((await worker.recognize(best.number)).data.text));
      }
    }

    const { fields, regions } = mergeReads(best.reads, numberReads, best.shapes, column);
    return { fields, regions, imageFile: bestImage, rotation: bestRotation, convertedFromPdf, cropped: cropResult.cropped };
  } finally {
    await worker.terminate();
  }
};
