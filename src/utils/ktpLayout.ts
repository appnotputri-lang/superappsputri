// Find the printed number by its sixteen evenly spaced glyphs. The white
// margin of a scanned page is not a reliable origin for individual fields.
type Span = { start: number; end: number };

function runs(counts: Uint32Array, min: number): Span[] {
  const spans: Span[] = [];
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] < min) continue;
    const start = i;
    while (i < counts.length && counts[i] >= min) i++;
    spans.push({ start, end: i });
  }
  return spans;
}

function locateNumber(image: ImageData) {
  const { width, height, data } = image;
  const startX = Math.floor(width * 0.16);
  const endX = Math.floor(width * 0.78);
  const rows = new Uint32Array(Math.floor(height * 0.42));
  for (let y = Math.floor(height * 0.09); y < rows.length; y++) {
    for (let x = Math.floor(width * 0.34); x < width * 0.57; x++) {
      if (data[4 * (y * width + x)] < 128) rows[y]++;
    }
  }
  for (const row of runs(rows, width * 0.013)) {
    const h = row.end - row.start;
    if (h < height * 0.024 || h > height * 0.08) continue;
    const cols = new Uint32Array(width);
    for (let y = row.start; y < row.end; y++) {
      for (let x = startX; x < endX; x++) {
        if (data[4 * (y * width + x)] < 128) cols[x]++;
      }
    }
    const glyphs = runs(cols, h * 0.09).filter(s => s.end - s.start > width * 0.005);
    for (let i = 0; i + 16 <= glyphs.length; i++) {
      const digits = glyphs.slice(i, i + 16);
      const left = digits[0].start;
      const right = digits[15].end;
      const pitch = (digits[15].start - left) / 15;
      if (pitch < width * 0.017 || pitch > width * 0.034) continue;
      if (digits.every((g, j) => Math.abs(g.start - left - j * pitch) < pitch * 0.34)) {
        return { left, right, pitch, top: row.start, bottom: row.end };
      }
    }
  }
}

// Only the local OCR copy is enhanced. The preview and Drive copy keep color.
export function prepareKtp(bitmap: ImageBitmap) {
  const scale = Math.min(4, 2400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  const width = canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  const height = canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);
  const pixels = image.data;
  // Use the green channel to suppress the blue security pattern. Estimate
  // the paper brightness from the printed half, away from the portrait.
  const histogram = new Uint32Array(256);
  let samples = 0;
  for (let y = Math.floor(height / 4); y < height * 0.8; y += 3) {
    for (let x = Math.floor(width / 5); x < width * 0.6; x += 3) {
      histogram[pixels[4 * (y * width + x) + 1]]++;
      samples++;
    }
  }
  let background = 0;
  let remaining = samples * 0.7;
  while (background < 255 && (remaining -= histogram[background]) > 0) background++;
  const threshold = Math.max(65, background * 0.68);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 128 + (pixels[i + 1] - threshold) * 2.6;
  }
  ctx.putImageData(image, 0, 0);
  const bounds = width > height ? locateNumber(image) : undefined;
  if (!bounds) return { canvas };

  const { left, right, top, bottom, pitch } = bounds;
  function crop(x: number, y: number, w: number, h: number) {
    const area = document.createElement('canvas');
    area.width = Math.ceil(w) + 32;
    area.height = Math.ceil(h) + 32;
    const context = area.getContext('2d')!;
    context.fillStyle = 'white';
    context.fillRect(0, 0, area.width, area.height);
    context.drawImage(canvas, x, y, w, h, 16, 16, w, h);
    return area;
  }
  const pad = Math.ceil(pitch * 0.35);
  const number = crop(left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad);
  // Preserve the whole value column including wrapped names and addresses.
  // Parse it only when date and RT/RW anchors can be recognized.
  const values = crop(left, bottom + pad, right - left + pad, height - bottom - pad);
  return { canvas, number, values };
}
