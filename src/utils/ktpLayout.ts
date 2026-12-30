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
  let best: { left: number; right: number; pitch: number; row: Span; digits: Span[] } | undefined;
  let bestError = Infinity;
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
      // The regency heading can also contain 16 nearly aligned letters.
      // Prefer the most regular spacing across all rows of the card.
      const errors = digits.map((g, j) => Math.abs(g.start - left - j * pitch) / pitch);
      if (Math.max(...errors) > 0.34) continue;
      const error = errors.reduce((sum, e) => sum + e * e, 0);
      if (error < bestError) {
        bestError = error;
        best = { left, right, pitch, row, digits };
      }
    }
  }
  return best;
}

// Check distinctive strokes and gaps in the printed block font. Leave
// uncertain shapes to OCR. Each box is relative to one segmented glyph.
function blockDigit(image: ImageData, col: Span, row: Span) {
  const ink = (x: number, y: number) => image.data[(y * image.width + x) * 4] < 128;
  const w = col.end - col.start;
  let top = row.end, bottom = row.start;
  for (let y = row.start; y < row.end; y++) {
    let count = 0;
    for (let x = col.start; x < col.end; x++) if (ink(x, y)) count++;
    if (count >= w * 0.12) {
      top = Math.min(top, y);
      bottom = y + 1;
    }
  }
  const h = bottom - top;
  if (w < 8 || h < 16 || h < w || h > 2.4 * w) return;
  function coverage(x1: number, y1: number, x2: number, y2: number) {
    let count = 0, area = 0;
    for (let y = Math.floor(y1 * h); y < y2 * h; y++) {
      for (let x = Math.floor(x1 * w); x < x2 * w; x++) {
        if (ink(col.start + x, top + y)) count++;
        area++;
      }
    }
    return count / area;
  }
  // 1 has a central stem, blank sides above its foot and a wide base.
  if (coverage(0.32, 0.18, 0.61, 0.8) > 0.39 &&
      coverage(0, 0.24, 0.25, 0.8) < 0.12 &&
      coverage(0.7, 0.12, 1, 0.45) < 0.12 &&
      coverage(0.15, 0.9, 0.85, 0.98) > 0.65) return '1';
  // 4 is open on top and at the lower left, with a solid crossbar.
  if (coverage(0.33, 0.05, 0.65, 0.35) < 0.1 &&
      coverage(0, 0.66, 0.43, 0.97) < 0.1 &&
      coverage(0.03, 0.15, 0.2, 0.48) > 0.5 &&
      coverage(0.7, 0.2, 0.94, 0.92) > 0.45 &&
      coverage(0.2, 0.47, 0.8, 0.58) > 0.58) return '4';
  // 6 has a bare upper stem and a closed lower loop.
  if (coverage(0.45, 0, 0.95, 0.43) < 0.08 &&
    coverage(0.06, 0.08, 0.24, 0.82) > 0.75 &&
    coverage(0.3, 0.53, 0.75, 0.63) > 0.7 &&
    coverage(0.4, 0.7, 0.6, 0.79) < 0.25 &&
    coverage(0.76, 0.66, 0.94, 0.85) > 0.65 &&
    coverage(0.25, 0.87, 0.75, 0.96) > 0.7) return '6';
}

// On photographs with prominent blue security lines, the green channel
// merges whole rows. Average vertically over the thinner blue-channel lines.
function suppressStripes(image: ImageData) {
  const { width, height, data } = image;
  const blue = new Uint8Array(width * height);
  for (let i = 0; i < blue.length; i++) blue[i] = data[4 * i + 2];
  const radius = Math.max(1, Math.round(width / 600));
  for (let i = radius * width; i < blue.length - radius * width; i++) {
    let sum = 0;
    for (let j = -radius; j <= radius; j++) sum += blue[i + j * width];
    const value = 128 + (sum / (2 * radius + 1) - 162) * 4;
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = value;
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
  let image = ctx.getImageData(0, 0, width, height);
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
  let bounds = width > height ? locateNumber(image) : undefined;
  const retry = !bounds && width > height;
  if (retry) {
    const filtered = ctx.getImageData(0, 0, width, height);
    suppressStripes(filtered);
    bounds = locateNumber(filtered);
    if (bounds) image = filtered;
  }
  ctx.putImageData(image, 0, 0);
  if (!bounds) return { canvas };

  const { left, right, row, pitch } = bounds;
  const { start: top, end: bottom } = row;
  const shapes = bounds.digits.map(col => blockDigit(image, col, row));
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
  const header = () => crop(0, 0, width, top - pad);
  // Preserve the whole value column including wrapped names and addresses.
  const start = retry ? left - pad : left;
  const values = crop(start, bottom + pad, right - start + pad, height - bottom - pad);
  return { canvas, number, values, shapes, header };
}
