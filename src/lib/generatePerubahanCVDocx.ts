// Generator Akta Perubahan CV — dibangun sepenuhnya dari kode dengan
// pustaka `docx` (pola yang sama seperti generatePendirianDocx untuk PT),
// tanpa template biner. Blok isi berasal dari perubahanCvContentBlocks.
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  LeaderType,
  TabStopType,
  Footer,
  PageNumber,
  LevelFormat,
} from "docx";
import { saveAs } from "file-saver";
import JSZip from "jszip";
import {
  buildPerubahanCVBlocks,
  hasAnyAgenda,
  perubahanCvTitle,
} from "./perubahanCvContentBlocks";
import { PerubahanCVData } from "../../types";
import { Block } from "./cvContentBlocks";
import { FormatToken, parseTextRuns } from "./notaryWrapper";

const FONT = "Century Gothic";
const FONT_SIZE = 20; // 10pt
const TAB_LINE_END = 9020; // lebar isi A4 (11906 - margin kiri 2268 - kanan 618), sama TAB_KANAN akta RUPS LB
const HYPHEN_TAB = {
  type: TabStopType.RIGHT,
  position: TAB_LINE_END,
  leader: LeaderType.HYPHEN,
};

function makeTextRun(token: FormatToken): TextRun {
  return new TextRun({
    text: token.text || "",
    font: FONT,
    size: FONT_SIZE,
    bold: !!token.bold,
    italics: !!token.italic,
    underline: token.underline ? {} : undefined,
  });
}

function makeWrappedRuns(tokens: FormatToken[], maxWidth: number, withLeader = true): TextRun[] {
  const lines = parseTextRuns(tokens, maxWidth);
  const children: TextRun[] = [];
  lines.forEach((line, index) => {
    line.forEach((token) => children.push(makeTextRun(token)));
    if (withLeader) children.push(new TextRun({ text: "\t", font: FONT, size: FONT_SIZE }));
    if (index < lines.length - 1) children.push(new TextRun({ break: 1, font: FONT, size: FONT_SIZE }));
  });
  return children;
}

function getBlockLineWidth(block: Block): number {
  if (block.type === "sub-numbered") return 37.1;
  if (block.type === "list") return 39.3;
  return 41.5;
}

function blockTokens(block: Block): FormatToken[] {
  const tokens: FormatToken[] = [];
  if (block.type === "pesero-modal") {
    const b = block as any;
    return [{ text: `${b.name} : ${b.rpText} (${b.amountText} rupiah)` }];
  }
  if ("runs" in block && (block as any).runs) {
    for (const r of (block as any).runs) {
      tokens.push({ text: r.text || "", bold: !!r.bold });
    }
  }
  return tokens;
}

function blockIndent(block: Block): { left: number; hanging: number } | undefined {
  if ((block as any).indentLeft) return { left: (block as any).indentLeft, hanging: block.type === "list" ? 283 : 426 };
  if (block.type === "numbered" || block.type === "saksi") return { left: 709, hanging: 426 };
  if (block.type === "sub-numbered") return { left: 709, hanging: 283 };
  if (block.type === "list" || block.type === "pesero-modal") return { left: 426, hanging: 426 };
  return undefined;
}

export async function generatePerubahanCVDocx(
  data: PerubahanCVData,
  returnBlob?: boolean
): Promise<{ filename: string; blob: Blob } | void> {
  if (!data) {
    throw new Error("Data perubahan CV tidak boleh kosong");
  }
  if (!hasAnyAgenda(data)) {
    throw new Error("Pilih minimal 1 agenda perubahan terlebih dahulu.");
  }
  if (!data.oldData) {
    throw new Error("Data lama CV (sebelum perubahan) belum diisi.");
  }

  const blocks = buildPerubahanCVBlocks(data);
  const docChildren: Paragraph[] = [];
  const numberingConfig: any[] = [];
  let numberingSeq = 0;
  const numberingFor = (block: Block): string | undefined => {
    const indent = blockIndent(block);
    if (!indent || !["numbered", "saksi", "sub-numbered", "list", "pesero-modal"].includes(block.type)) return undefined;
    const reference = `akta-cv-${numberingSeq++}`;
    const bulletHuruf = block.type === "list" && /^[a-z]\.$/.test((block as any).bullet || "");
    const isBullet = (block.type === "list" && !bulletHuruf) || block.type === "pesero-modal";
    const start = bulletHuruf ? (block as any).bullet.charCodeAt(0) - 96 : parseInt(String((block as any).num || "1"), 10) || 1;
    numberingConfig.push({
      reference,
      levels: [{
        level: 0,
        format: isBullet ? LevelFormat.BULLET : bulletHuruf ? LevelFormat.LOWER_LETTER : LevelFormat.DECIMAL,
        text: isBullet ? "-" : block.type === "sub-numbered" ? "%1)" : "%1.",
        start,
        alignment: AlignmentType.LEFT,
        style: {
          paragraph: { indent: { left: indent.left, hanging: indent.hanging } },
          run: { font: FONT, size: FONT_SIZE, bold: true },
        },
      }],
    });
    return reference;
  };

  for (const block of blocks) {
    if (block.type === "br") {
      docChildren.push(
        new Paragraph({
          children: [new TextRun({ text: "\t", font: FONT, size: FONT_SIZE })],
          tabStops: [HYPHEN_TAB],
          spacing: { before: 0, after: 0, line: 480 },
        })
      );
      continue;
    }

    if (block.type === "divider" || block.type === "pasal-divider") {
      const text = block.type === "pasal-divider" ? block.text : block.text.toUpperCase();
      docChildren.push(
        new Paragraph({
          children: [
            new TextRun({ text: "\t", font: FONT, size: FONT_SIZE }),
            new TextRun({ text, font: FONT, size: FONT_SIZE, bold: true }),
            new TextRun({ text: "\t", font: FONT, size: FONT_SIZE }),
          ],
          tabStops: [
            { type: TabStopType.CENTER, position: TAB_LINE_END / 2, leader: LeaderType.HYPHEN },
            HYPHEN_TAB,
          ],
          alignment: AlignmentType.LEFT,
          spacing: { before: 0, after: 0, line: 480 },
        })
      );
      continue;
    }

    if (block.type === "cv-name") {
      docChildren.push(
        new Paragraph({
          children: [
            new TextRun({ text: "\t", font: FONT, size: FONT_SIZE }),
            new TextRun({ text: block.text.toUpperCase(), font: FONT, size: FONT_SIZE, bold: true }),
            new TextRun({ text: "\t", font: FONT, size: FONT_SIZE }),
          ],
          tabStops: [
            { type: TabStopType.CENTER, position: TAB_LINE_END / 2, leader: LeaderType.HYPHEN },
            HYPHEN_TAB,
          ],
          alignment: AlignmentType.LEFT,
          spacing: { before: 0, after: 0, line: 480 },
        })
      );
      continue;
    }

    const tokens = blockTokens(block);
    const isCentered = block.type === "p" && ((block as any).align === "center" || (block as any).align === "right-center");
    const indent = blockIndent(block);

    // Blok bernomor/strip dipecah per baris: baris pertama hanging,
    // baris lanjutan indent penuh — garis pinggir mengikuti pola itu.
    if (indent && !isCentered) {
      const numberingRef = numberingFor(block);
      const lines = parseTextRuns(tokens, getBlockLineWidth(block));
      lines.forEach((line, li) => {
        const children: TextRun[] = line.map((token) => makeTextRun(token));
        children.push(new TextRun({ text: "\t", font: FONT, size: FONT_SIZE }));
        docChildren.push(
          new Paragraph({
            children,
            tabStops: [HYPHEN_TAB],
            alignment: AlignmentType.LEFT,
            spacing: { before: 0, after: 0, line: 480 },
            numbering: li === 0 && numberingRef ? { reference: numberingRef, level: 0 } : undefined,
            indent: li === 0 ? { left: indent.left, hanging: indent.hanging } : { left: ["numbered", "saksi", "sub-numbered"].includes(block.type) ? indent.left : indent.left - indent.hanging },
          })
        );
      });
      continue;
    }

    const textRuns = makeWrappedRuns(tokens, getBlockLineWidth(block), !isCentered);
    docChildren.push(
      new Paragraph({
        children: textRuns,
        tabStops: isCentered ? [] : [HYPHEN_TAB],
        alignment: isCentered ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { before: 0, after: 0, line: 480 },
        indent: (block as any).indentLeft ? { left: (block as any).indentLeft } : undefined,
      })
    );
  }

  const doc = new Document({
    styles: {
      default: {
        document: { run: { font: FONT, size: FONT_SIZE } },
      },
    },
    numbering: { config: numberingConfig },
    sections: [
      {
        properties: {
          page: {
            // Ukuran halaman A4 + margin sama seperti Akta RUPS LB
            size: { width: 11906, height: 16838 },
            margin: {
              top: 1418,
              right: 618,
              bottom: 1418,
              left: 2268,
              // jarak header/footer tidak diatur, ikut default yang sama
              // seperti renderer akta RUPS LB
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                // spasi footer sama seperti akta RUPS LB (default style line 480)
                spacing: { before: 0, after: 0, line: 480 },
                children: [
                  new TextRun({ children: ["- ", PageNumber.CURRENT, " -"], font: FONT, size: FONT_SIZE }),
                ],
              }),
            ],
          }),
        },
        children: docChildren,
      },
    ],
  });

  let blob = await Packer.toBlob(doc);

  // Opsi garis draft: garis pinggir kiri di semua paragraf, garis atas di
  // paragraf pertama, garis bawah penutup di paragraf terakhir (biru).
  if (data.garisDraft) {
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const docFile = zip.file("word/document.xml");
    if (docFile) {
      let xml = await docFile.async("string");
      const line = (edge: string) =>
        `<w:${edge} w:val="single" w:sz="12" w:space="4" w:color="00B0F0"/>`;
      const paras = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [];
      const topIdx = Math.max(0, paras.findIndex((para) => para.replace(/<[^>]+>/g, "").includes("Pada hari ini")));
      // Garis atas/bawah contoh adalah coretan pendek manual di ujung garis
      // pinggir; dibuat otomatis sebagai shape garis melayang (anchor).
      // Coretan atas/bawah persis contoh Akta RUPS LB: v:line #00b0f0
      // 1.5pt, panjang ~28.8pt, miring 8.35pt; atas flip:y.
      const tick = (id: number, flip: boolean, from: string, to: string) =>
        `<w:r><w:pict><v:line xmlns:v="urn:schemas-microsoft-com:vml" id="Straight Connector ${id}" ` +
        `style="position:absolute;${flip ? "flip:y;" : ""}z-index:${251659264 + id * 2048};visibility:visible;` +
        `mso-wrap-style:square;mso-width-percent:0;mso-height-percent:0;mso-wrap-distance-left:9pt;` +
        `mso-wrap-distance-top:0;mso-wrap-distance-right:9pt;mso-wrap-distance-bottom:0;` +
        `mso-position-horizontal:absolute;mso-position-horizontal-relative:text;` +
        `mso-position-vertical:absolute;mso-position-vertical-relative:text;` +
        `mso-width-relative:margin;mso-height-relative:margin" ` +
        `from="${from}" to="${to}" strokecolor="#00b0f0" strokeweight="1.5pt"/></w:pict></w:r>`;
      const endIdx = paras.findIndex((para) => para.replace(/<[^>]+>/g, "").includes("Diberikan sebagai salinan"));
      const LINES_PER_PAGE = 29;
      let pageCapacity = LINES_PER_PAGE - Math.max(0, topIdx - 1);
      const pageBottom = new Set<number>();
      const pageTop = new Set<number>();
      let lineCount = 0;
      paras.forEach((para, i) => {
        if (i < topIdx - 1) return;
        const lines = (para.match(/<w:br\/>/g) || []).length + 1;
        if (lineCount > 0 && lineCount + lines > pageCapacity) {
          pageBottom.add(i - 1);
          pageTop.add(i);
          lineCount = lines;
          pageCapacity = LINES_PER_PAGE;
        } else {
          lineCount += lines;
        }
      });
      paras.forEach((para, i) => {
        const edges = i >= topIdx - 1 && (endIdx < 0 || i <= endIdx) ? line("left") : "";
        const pBdr = edges ? `<w:pBdr>${edges}</w:pBdr>` : "";
        // pBdr harus sebelum tabs/spacing/ind/jc agar dibaca Word
        const next = para.includes("<w:pPr>")
          ? para.replace(/<w:(tabs|spacing|ind|jc|textAlignment|rPr)[ >]/, (m) => `${pBdr}${m}`)
          : para.replace(/<w:p(\s[^>]*)?>/, (m) => `${m}<w:pPr>${pBdr}</w:pPr>`);
        let withTick = next;
        const addTick = (t: string) =>
          withTick.replace(/(<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:pPr>)/, `$1${t}`);
        if (i === topIdx - 1) withTick = addTick(tick(8, true, "-10.9pt,17.6pt", "15pt,25.95pt"));
        if (pageBottom.has(i)) withTick = addTick(tick(20 + i, false, "-10.9pt,41.5pt", "17.9pt,49.85pt"));
        if (pageTop.has(i)) withTick = addTick(tick(40 + i, true, "-10.9pt,2pt", "17.9pt,10.35pt"));
        if (i === endIdx) withTick = addTick(tick(1, false, "-10.9pt,17.55pt", "17.9pt,25.9pt"));
        xml = xml.replace(para, withTick);
      });
      zip.file("word/document.xml", xml);
      blob = await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    }
  }
  const filename = perubahanCvTitle(data);

  if (returnBlob) {
    return { filename, blob };
  }
  saveAs(blob, filename);
}
