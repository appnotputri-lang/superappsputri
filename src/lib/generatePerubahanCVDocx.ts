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
} from "docx";
import { saveAs } from "file-saver";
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
const TAB_LINE_END = 8364;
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
  if (block.type === "numbered" || block.type === "saksi") {
    tokens.push({ text: `${(block as any).num}.  `, bold: true });
  } else if (block.type === "sub-numbered") {
    tokens.push({ text: `${(block as any).num} `, bold: true });
  } else if (block.type === "list") {
    const bullet = (block as any).bullet;
    tokens.push({ text: bullet ? `${bullet}  ` : `-   `, bold: true });
  } else if (block.type === "pesero-modal") {
    const b = block as any;
    return [
      { text: `-   `, bold: true },
      { text: `${b.name} : ${b.rpText} (${b.amountText} rupiah)` },
    ];
  }
  if ("runs" in block && (block as any).runs) {
    for (const r of (block as any).runs) {
      tokens.push({ text: r.text || "", bold: !!r.bold });
    }
  }
  return tokens;
}

function blockIndent(block: Block): { left: number; hanging: number } | undefined {
  if (block.type === "numbered" || block.type === "saksi") return { left: 425, hanging: 425 };
  if (block.type === "sub-numbered") return { left: 709, hanging: 283 };
  if (block.type === "list" || block.type === "pesero-modal") return { left: 425, hanging: 283 };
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
    const textRuns = makeWrappedRuns(tokens, getBlockLineWidth(block), !isCentered);
    const indent = blockIndent(block);

    docChildren.push(
      new Paragraph({
        children: textRuns,
        tabStops: isCentered ? [] : [HYPHEN_TAB],
        alignment: isCentered ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { before: 0, after: 0, line: 480 },
        indent: indent
          ? { left: indent.left, hanging: indent.hanging }
          : (block as any).indentLeft
            ? { left: (block as any).indentLeft }
            : undefined,
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            // Margin sama seperti contoh Akta RUPS LB
            margin: {
              top: 1418,
              right: 618,
              bottom: 1418,
              left: 2268,
              header: 708,
              footer: 708,
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: "- ", font: FONT, size: FONT_SIZE }),
                  new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: FONT_SIZE }),
                  new TextRun({ text: " -", font: FONT, size: FONT_SIZE }),
                ],
              }),
            ],
          }),
        },
        children: docChildren,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const filename = perubahanCvTitle(data);

  if (returnBlob) {
    return { filename, blob };
  }
  saveAs(blob, filename);
}
