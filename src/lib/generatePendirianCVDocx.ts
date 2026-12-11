import JSZip from "jszip";
import { saveAs } from "file-saver";
import { CVProfile, Address } from "../../types";
import {
  formatNumber,
  terbilang,
  formatDateStr,
  dateToWords,
  formatAktaDate,
  timeToWords,
  formatPersonDetails,
  toTitleCase,
} from "./formatter";
import { mapCompanyProfileToCV } from "../domain/company/mappers/companyProfileToCV";

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

// -------------------------------------------------------------------------------------
// OOXML DOM HELPER FUNCTIONS (ZERO-REMOVAL / PURE XML PRESERVATION)
// -------------------------------------------------------------------------------------
function getElements(parent: Element | Document | null, localName: string): Element[] {
  if (!parent) return [];
  if (parent.getElementsByTagNameNS) {
    const res = parent.getElementsByTagNameNS(W_NS, localName);
    if (res && res.length > 0) return Array.from(res) as Element[];
  }
  const list = (parent as Element).getElementsByTagName
    ? (parent as Element).getElementsByTagName(`w:${localName}`)
    : [];
  return Array.from(list) as Element[];
}

function getDirectChildElements(parent: Element | null, localName: string): Element[] {
  if (!parent || !parent.childNodes) return [];
  const res: Element[] = [];
  for (let i = 0; i < parent.childNodes.length; i++) {
    const node = parent.childNodes[i] as Element;
    if (node.nodeType === 1) {
      const name = node.localName || node.nodeName.replace(/^w:/, "");
      if (name === localName) {
        res.push(node);
      }
    }
  }
  return res;
}

function getSingleElement(parent: Element | Document | null, localName: string): Element | null {
  const list = getElements(parent, localName);
  return list.length > 0 ? list[0] : null;
}

function getTextContent(element: Element | null): string {
  if (!element) return "";
  return element.textContent ? element.textContent.replace(/\s+/g, " ").trim() : "";
}

// -------------------------------------------------------------------------------------
// HELPER FUNCTIONS FOR PERSON FORMATTING (ZERO DUPLICATION)
// -------------------------------------------------------------------------------------
function cleanCompanyName(name: string): string {
  if (!name) return "";
  let n = name.trim();
  n = n.replace(/^["“”']+|["“”']+$/g, "").trim();
  n = n.replace(/^(\s*CV\.?\s*|\s*PT\.?\s*)/i, "").trim();
  n = n.replace(/^[\.\,\-\s]+/, "").trim();
  return n;
}

function cleanPersonNameUpper(name: string): string {
  if (!name) return "";
  let n = name.trim().toUpperCase();
  n = n.replace(/^(TUAN|NYONYA|NONA|SDR|SDRI|BPK|IBU)\.?\s+/i, "").trim();
  return n;
}

/**
 * Tulis teks ke sebuah <w:t> dengan xml:space="preserve" supaya spasi di
 * ujung teks (mis. "Tuan ") tidak dihapus Word saat dokumen dibuka.
 * Tanpa ini "Pesero Tuan" bisa tampil menempel jadi "PeseroTuan".
 */
function setRunText(t: Element, text: string): void {
  t.textContent = text;
  t.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
}

function isBoldRun(r: Element): boolean {
  const rPr = getSingleElement(r, "rPr");
  if (!rPr) return false;
  return getElements(rPr, "b").length > 0;
}

/**
 * Susun ulang run nama pengurus di Pasal 5 / Pasal 6:
 * prefix (tidak bold) + sapaan tiap pesero (tidak bold) + nama tiap pesero
 * (BOLD), dipisah koma antar pesero bila lebih dari satu.
 * Run setelah keepFromIdx (kelanjutan kalimat template) dibiarkan apa adanya.
 * Semua <w:t> baru diberi xml:space="preserve" supaya spasi tidak hilang.
 */
function setPengurusNameRuns(
  p: Element,
  prefixText: string,
  pengurus: { salutation: string; nameUpper: string }[],
  keepFromIdx: number,
  commaAfterName: string
): void {
  const runs = getDirectChildElements(p, "r");
  if (runs.length === 0) return;

  // Struktur template tak terduga: tulis gabungan ke run pertama saja.
  if (runs.length <= keepFromIdx) {
    const t0 = getSingleElement(runs[0], "t");
    if (t0) {
      setRunText(
        t0,
        `${prefixText}${pengurus
          .map((person) => `${person.salutation} ${person.nameUpper}`)
          .join(", ")}`
      );
    }
    runs.slice(1).forEach((r) => {
      const t = getSingleElement(r, "t");
      if (t && getElements(r, "tab").length === 0) t.textContent = "";
    });
    return;
  }

  const nonBoldExemplar = runs[0];
  const boldExemplar = runs.find((r) => isBoldRun(r)) || runs[0];
  const suffixRuns = runs.slice(keepFromIdx);

  const buildRun = (exemplar: Element, text: string): Element => {
    const clone = exemplar.cloneNode(true) as Element;
    const t = getSingleElement(clone, "t");
    if (t) setRunText(t, text);
    return clone;
  };

  const newRuns: Element[] = [buildRun(nonBoldExemplar, prefixText)];
  pengurus.forEach((person, i) => {
    newRuns.push(buildRun(nonBoldExemplar, `${person.salutation} `));
    newRuns.push(buildRun(boldExemplar, person.nameUpper));
    if (i < pengurus.length - 1) {
      newRuns.push(buildRun(boldExemplar, ", "));
    }
  });
  if (commaAfterName) {
    newRuns.push(buildRun(boldExemplar, commaAfterName));
  }

  const anchor = suffixRuns.length > 0 ? suffixRuns[0] : null;
  for (const nr of newRuns) {
    if (anchor) p.insertBefore(nr, anchor);
    else p.appendChild(nr);
  }
  for (let i = 0; i < keepFromIdx && i < runs.length; i++) {
    if (runs[i].parentNode === p) p.removeChild(runs[i]);
  }
}

/**
 * Isi satu paragraf dengan satu baris bullet penuh + tab leader di akhir.
 * Run pertama diisi teks (dengan xml:space preserve), run lain dikosongkan
 * kecuali run berisi <w:tab> yang dipertahankan supaya garis pemimpin tetap muncul.
 */
function setBulletParagraph(p: Element, text: string): void {
  const runs = getDirectChildElements(p, "r");
  let wrote = false;
  runs.forEach((r) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    const isTab = getElements(r, "tab").length > 0;
    if (isTab) {
      t.textContent = "";
    } else if (!wrote) {
      setRunText(t, text);
      wrote = true;
    } else {
      t.textContent = "";
    }
  });
}

/**
 * Hapus penomoran otomatis (<w:numPr>) dari paragraf, supaya kloningan
 * paragraf bernomor tidak ikut menampilkan "1. ", "2. ", dst. Dipakai untuk
 * butir generik Pasal 4 modal 0 yang memakai tanda "-" sebagai penanda.
 */
function removeNumbering(p: Element): void {
  const pPr = getSingleElement(p, "pPr");
  if (!pPr) return;
  const numPr = getSingleElement(pPr, "numPr");
  if (numPr) pPr.removeChild(numPr);
}

/**
 * Tambah run tab di awal paragraf, seperti paragraf lanjutan template
 * (mis. P_61 "waktu harus ternyata..."): tab di awal melompat ke posisi
 * indent kiri sehingga teks baris lanjutan sejajar dengan teks setelah
 * nomor, bukan dengan nomornya. Tanpa ini, baris lanjutan (yang numPr-nya
 * dihapus) mulai dari posisi gantung di kiri dan tidak sejajar dengan
 * baris pertama. Run tab dikloning dari run tab yang sudah ada di paragraf.
 */
function addLeadingTabRun(p: Element): void {
  const runs = getDirectChildElements(p, "r");
  if (runs.length === 0) return;
  const tabRun = runs.find((r) => getElements(r, "tab").length > 0);
  if (!tabRun) return;
  const clone = tabRun.cloneNode(true) as Element;
  p.insertBefore(clone, runs[0]);
}

/**
 * Hapus satu tab stop dari <w:tabs> paragraf (mis. stop 4536 di tengah baris)
 * supaya tab di akhir paragraf melompat ke stop paling kanan (9639) dan
 * garis pemimpin (leader) terisi sampai tepi kanan seperti paragraf lain.
 */
function removeTabStopAt(p: Element, pos: string): void {
  const pPr = getSingleElement(p, "pPr");
  if (!pPr) return;
  const tabs = getSingleElement(pPr, "tabs");
  if (!tabs) return;
  const tabEls = getDirectChildElements(tabs, "tab");
  for (const tab of tabEls) {
    const tabPos = tab.getAttributeNS(W_NS, "pos") || tab.getAttribute("w:pos");
    if (tabPos === pos) {
      tabs.removeChild(tab);
    }
  }
}

// -------------------------------------------------------------------------------------
// SEMANTIC TEXT-SLOT REPLACEMENT ENGINE (RUN-LEVEL PRESERVATION)
// -------------------------------------------------------------------------------------

/**
 * Slot Replacement: Header CV Title (P_1)
 * Preserves quotes (r0, r3) and "CV. " prefix (r1), only updates company name in r2.
 */
function setCVTitleSlots(p: Element, cleanNameUpper: string): void {
  const runs = getDirectChildElements(p, "r");
  for (const r of runs) {
    const t = getSingleElement(r, "t");
    if (!t) continue;
    const txt = t.textContent || "";
    if (
      txt.includes("DWIJAYA") ||
      txt.includes("TRIBAROKAH") ||
      (!txt.includes("CV.") && !txt.includes('"') && !txt.includes("”") && txt.trim().length > 1)
    ) {
      t.textContent = cleanNameUpper;
    }
  }
}

/**
 * Slot Replacement: Nomor Akta (P_2)
 * Preserves "Nomor : " label runs and only updates numeric akta slot.
 */
function setAktaNomorSlots(p: Element, nomorAktaStr: string): void {
  const runs = getDirectChildElements(p, "r");
  for (const r of runs) {
    const t = getSingleElement(r, "t");
    if (!t) continue;
    const txt = t.textContent || "";
    if (/\d+/.test(txt) || txt === "02") {
      t.textContent = nomorAktaStr;
    }
  }
}

/**
 * Slot Replacement: Hari & Tanggal Preamble (P_4)
 * Places Day in r2, Words Date in r4, Numeric Date in r10; clears redundant template word fragments.
 * Output: "Pada hari ini, [Hari], tanggal [Words Date] ([Numeric Date])."
 */
function setPreambleDateSlots(
  p: Element,
  hariStr: string,
  tglHurufStr: string,
  tglAngkaStr: string
): void {
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = "Pada hari ini, ";
    } else if (idx === 1) {
      t.textContent = "";
    } else if (idx === 2) {
      t.textContent = hariStr;
    } else if (idx === 3) {
      t.textContent = ", tanggal ";
    } else if (idx === 4) {
      t.textContent = tglHurufStr;
    } else if (idx >= 5 && idx <= 8) {
      t.textContent = "";
    } else if (idx === 9) {
      t.textContent = " (";
    } else if (idx === 10) {
      t.textContent = tglAngkaStr;
    } else if (idx === 11) {
      t.textContent = ").";
    }
  });
}

/**
 * Slot Replacement: Waktu Preamble (P_5)
 * Places Numeric Time in r1, Words Time in r5; preserves intro and timezone outro with trailing tab.
 * Output: "Pukul 10:00 WIB (sepuluh Waktu Indonesia Bagian Barat)."
 */
function setPreambleTimeSlots(
  p: Element,
  waktuNumStr: string,
  waktuWordsStr: string
): void {
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = "Pukul ";
    } else if (idx === 1) {
      t.textContent = `${waktuNumStr} WIB (`;
    } else if (idx >= 2 && idx <= 4) {
      t.textContent = "";
    } else if (idx === 5) {
      t.textContent = `${waktuWordsStr} `;
    } else if (idx >= 6 && idx <= 9) {
      t.textContent = "";
    } else if (idx === 10) {
      t.textContent = "Waktu Indonesia Bagian ";
    } else if (idx === 11) {
      t.textContent = "";
    } else if (idx === 12) {
      t.textContent = "Barat).";
    }
  });
}

/**
 * Slot Replacement: Penghadap Komparisi (P_10 exemplar)
 * Preserves salutation (r0), bold uppercase name (r1), bold comma (r3),
 * normal birth/occupation/address details (r4), and trailing tab stop (r11).
 * Output: "1. Tuan RENDY, lahir di ...;[trailing tab]"
 */
function setPenghadapSlots(
  p: Element,
  salutation: string,
  nameUpper: string,
  detailsText: string,
  appendSemicolon: boolean = true
): void {
  // Strip leading comma from detailsText if present to prevent double commas like "Tuan RENDY, , lahir..."
  const cleanDetails = detailsText.replace(/^,\s*/, "").replace(/;+\s*$/, "");

  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = salutation ? `${salutation} ` : "Tuan ";
    } else if (idx === 1) {
      t.textContent = nameUpper;
    } else if (idx === 2) {
      t.textContent = "";
    } else if (idx === 3) {
      t.textContent = ", ";
    } else if (idx === 4) {
      t.textContent = cleanDetails
        ? cleanDetails + (appendSemicolon ? ";" : "")
        : appendSemicolon
          ? ";"
          : "";
    } else if (idx >= 5 && idx <= 10) {
      t.textContent = "";
    }
  });
}

/**
 * Isi paragraf lanjutan penghadap dengan satu baris teks biasa (tanpa
 * sapaan/nama/nomor). Tulis ke run details (idx 4), kosongkan run lain,
 * pertahankan run tab di akhir.
 */
function setPenghadapContinuationSlots(p: Element, text: string): void {
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 4) {
      setRunText(t, text);
    } else {
      t.textContent = "";
    }
  });
}

/**
 * Slot Replacement: Domicile Status (P_20 exemplar)
 */
function setDomicileSlots(p: Element, domisiliText: string): void {
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = domisiliText;
    } else if (idx > 0) {
      const isTab = r.getElementsByTagNameNS(W_NS, "tab").length > 0 || r.getElementsByTagName("w:tab").length > 0;
      if (!isTab) {
        t.textContent = "";
      }
    }
  });
}

/**
 * Slot Replacement: Pasal 1 Nama CV (P_30)
 */
function setPasal1NameSlots(p: Element, cleanNameUpper: string): void {
  const runs = getDirectChildElements(p, "r");
  for (const r of runs) {
    const t = getSingleElement(r, "t");
    if (!t) continue;
    const txt = t.textContent || "";
    if (
      txt.includes("DWIJAYA") ||
      txt.includes("TRIBAROKAH") ||
      (!txt.includes("CV.") && !txt.includes('"') && !txt.includes("”") && txt.trim().length > 1)
    ) {
      t.textContent = cleanNameUpper;
    }
  }
  // Hapus spasi setelah tanda kutip buka (" CV. ..." -> "CV. ...").
  const textRuns = runs.filter((r) => getSingleElement(r, "t"));
  for (let i = 0; i < textRuns.length - 1; i++) {
    const t = getSingleElement(textRuns[i], "t");
    if (t && (t.textContent || "").includes('"')) {
      const nextT = getSingleElement(textRuns[i + 1], "t");
      if (nextT && (nextT.textContent || "").trim() === "" && (nextT.textContent || "").length > 0) {
        nextT.textContent = "";
      }
      break;
    }
  }
}

/**
 * Slot Replacement: Pasal 1 Kedudukan & Alamat (P_31)
 * Menulis satu baris alamat (sudah dipecah sebaris oleh pemanggil).
 * Hapus stop tab 2835 supaya garis pemimpin tab di akhir baris
 * sampai ke tepi kanan (9639), bukan berhenti di tengah baris.
 */
function setPasal1KedudukanSlots(p: Element, fullText: string): void {
  // Hapus stop 2835 supaya garis pemimpin tab sampai ke tepi kanan (9639).
  removeTabStopAt(p, "2835");
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = fullText;
    } else if (idx >= 1 && idx <= 5) {
      t.textContent = "";
    }
  });
}

/**
 * Slot Replacement: Pasal 2 Jangka Waktu (P_39)
 * Menulis satu baris ayat 1 (sudah dipecah sebaris oleh pemanggil).
 */
function setPasal2DurationSlots(p: Element, fullText: string): void {
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = fullText;
    } else if (idx >= 1 && idx <= 2) {
      t.textContent = "";
    }
  });
}

/**
 * Slot Replacement: Pasal 3 Main KBLI Category (P_49)
 */
function setPasal3MainCategorySlots(p: Element, mainActivity: string): void {
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = mainActivity;
    } else if (idx >= 1) {
      const isTab = r.getElementsByTagNameNS(W_NS, "tab").length > 0 || r.getElementsByTagName("w:tab").length > 0;
      if (!isTab) {
        t.textContent = "";
      }
    }
  });
}

/**
 * Slot Replacement: Pasal 3 KBLI Title (P_53 exemplar)
 * Preserves bold code (r0), bold uppercase title (r1), semicolon (r2), and bold tab (r3).
 */
function setKbliTitleSlots(p: Element, codeStr: string, titleStr: string): void {
  // Hapus stop 4536 supaya garis pemimpin tab sampai ke tepi kanan (9639).
  removeTabStopAt(p, "4536");
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = codeStr ? `${codeStr} - ` : "";
    } else if (idx === 1) {
      t.textContent = titleStr;
    } else if (idx === 2) {
      t.textContent = ";";
    }
  });
}

/**
 * Pecah teks akta menjadi potongan sebaris, supaya tiap baris berakhir
 * dengan garis pemimpin tab sampai tepi kanan — seperti template, yang
 * uraian contohnya dipecah jadi 3 paragraf, masing-masing satu baris
 * (79 dan 86 karakter, font Century Gothic 10pt).
 * Potongan diputus di batas kata, maks ~76 karakter per baris (konservatif
 * supaya tidak meluber ke baris kedua tanpa garis).
 * Dipakai untuk uraian KBLI (Pasal 3) dan alamat kedudukan (Pasal 1).
 */
const DEED_LINE_MAX_CHARS = 76;
function splitTextIntoLines(desc: string, maxLen: number = DEED_LINE_MAX_CHARS): string[] {
  const words = desc.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxLen && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [desc];
}

/**
 * Slot Replacement: Pasal 3 KBLI Description (P_54 exemplar)
 * Preserves normal font description run and tab stop.
 */
function setKbliDescSlots(p: Element, descStr: string): void {
  // Hapus stop 4536 supaya garis pemimpin tab sampai ke tepi kanan (9639).
  removeTabStopAt(p, "4536");
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = "";
    } else if (idx === 1) {
      t.textContent = descStr;
    }
  });
}

/**
 * Slot Replacement: Pasal 4 Total Capital (P_60)
 * Preserves prefix (r0..4), "Rp. " (r5), bold amount (r6), terbilang (r9), and suffix (r11).
 * Output: "Modal perseroan ini berjumlah Rp. [TotalCapitalFormatted],- ([TotalCapitalWords] rupiah), dimana setiap"
 */
function setPasal4TotalCapitalSlots(
  p: Element,
  totalCapitalFormatted: string,
  totalCapitalWords: string
): void {
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 5) {
      t.textContent = "Rp. ";
    } else if (idx === 6) {
      t.textContent = totalCapitalFormatted;
    } else if (idx === 7) {
      t.textContent = "";
    } else if (idx === 8) {
      t.textContent = ",- (";
    } else if (idx === 9) {
      t.textContent = `${totalCapitalWords} rupiah), `;
    } else if (idx === 10) {
      t.textContent = "";
    } else if (idx === 11) {
      t.textContent = "dimana setiap";
    }
  });
}

/**
 * Slot Replacement: Pasal 4 Modal Pesero Item (P_67 exemplar)
 * Preserves exact run structure: Name (r0), tab (r1), colon (r2), bold amount (r3), terbilang (r4), trailing tab (r5).
 */
function setModalPeseroSlots(
  p: Element,
  nameTitleCase: string,
  amountFormatted: string,
  terbilangText: string
): void {
  const runs = getDirectChildElements(p, "r");
  if (runs.length >= 6) {
    runs.forEach((r, idx) => {
      const t = getSingleElement(r, "t");
      if (!t) return;
      if (idx === 0) {
        t.textContent = nameTitleCase;
      } else if (idx === 2) {
        t.textContent = ": ";
      } else if (idx === 3) {
        t.textContent = `Rp. ${amountFormatted},- `;
      } else if (idx === 4) {
        t.textContent = `(${terbilangText} rupiah);`;
      } else if (idx >= 5 && idx < runs.length - 1) {
        t.textContent = "";
      }
    });
  } else {
    // Fallback for non-standard runs
    runs.forEach((r, idx) => {
      const t = getSingleElement(r, "t");
      if (!t) return;
      if (idx === 0) {
        t.textContent = nameTitleCase;
      } else if (idx === 1) {
        t.textContent = `: Rp. ${amountFormatted},- (${terbilangText} rupiah);`;
      }
    });
  }
}

/**
 * Slot Replacement: Pasal 5 Pesero Pengurus (P_83)
 * Output: "Pesero Tuan RENDY, tersebut bertindak dalam perseroan ini sebagai Pesero "
 * Sapaan ("Tuan") TIDAK bold, hanya nama ("RENDY") yang bold.
 */
function setPasal5PengurusSlots(
  p: Element,
  pengurus: { salutation: string; nameUpper: string }[]
): void {
  // Koma "," saja: spasi sesudahnya sudah ada di run lanjutan template.
  setPengurusNameRuns(p, "Pesero ", pengurus, 5, ",");
}

/**
 * Slot Replacement: Pasal 5 Komanditer Item (P_86 exemplar)
 * Preserves salutation (r0), bold name (r1), suffix (r3), and tab (r4).
 * Output: "Tuan/Nyonya [NAME] tersebut di atas;[trailing tab]"
 */
function setKomanditerSlots(p: Element, salutation: string, nameUpper: string): void {
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = salutation ? `${salutation} ` : "Tuan ";
    } else if (idx === 1) {
      t.textContent = nameUpper;
    } else if (idx === 2) {
      t.textContent = " ";
    } else if (idx === 3) {
      t.textContent = "tersebut di atas;";
    } else if (idx >= 5) {
      t.textContent = "";
    }
  });
}

/**
 * Slot Replacement: Pasal 6 Pengurusan / Direktur (P_94)
 * Output: "Perseroan ini diurus dan dipimpin oleh Tuan RENDY, pesero pengurus dengan"
 * Sapaan ("Tuan") TIDAK bold, hanya nama ("RENDY") yang bold.
 */
function setPasal6DirekturSlots(
  p: Element,
  pengurus: { salutation: string; nameUpper: string }[]
): void {
  // Koma + spasi ", ": run lanjutan template ("pesero pengurus") tidak diawali spasi.
  setPengurusNameRuns(p, "Perseroan ini diurus dan dipimpin oleh ", pengurus, 7, ", ");
}

/**
 * Slot Replacement: Pasal 8 Tahun Buku Pertama Kali Ditutup (P_130)
 * Output: "tanggal [closingDateNumeric] ([closingDateWords]);"
 */
function setPasal8TutupBukuSlots(
  p: Element,
  closingDateNumeric: string,
  closingDateWords: string
): void {
  const runs = getDirectChildElements(p, "r");
  runs.forEach((r, idx) => {
    const t = getSingleElement(r, "t");
    if (!t) return;
    if (idx === 0) {
      t.textContent = "tanggal ";
    } else if (idx === 1) {
      t.textContent = `${closingDateNumeric} `;
    } else if (idx >= 2 && idx <= 3) {
      t.textContent = "";
    } else if (idx === 4) {
      t.textContent = `(${closingDateWords});`;
    } else if (idx >= 5 && idx <= 9) {
      t.textContent = "";
    }
  });
}

// -------------------------------------------------------------------------------------
// TEMPLATE-DRIVEN CV DEED GENERATOR (SINGLE SOURCE OF TRUTH MASTER TEMPLATE)
// -------------------------------------------------------------------------------------
async function loadTemplateBuffer(filename: string): Promise<ArrayBuffer> {
  try {
    const response = await fetch(`/${filename}`);
    if (response.ok) {
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("text/html")) {
        const buf = await response.arrayBuffer();
        if (buf.byteLength > 4) {
          const view = new Uint8Array(buf);
          if (view[0] === 0x50 && view[1] === 0x4B) {
            return buf;
          }
        }
      }
    }
  } catch (e) {
    // fallback
  }

  try {
    const fs = await import("fs");
    const path = await import("path");
    const filePath = path.join(process.cwd(), "public", filename);
    if (fs.existsSync(filePath)) {
      const nodeBuf = fs.readFileSync(filePath);
      return nodeBuf.buffer.slice(nodeBuf.byteOffset, nodeBuf.byteOffset + nodeBuf.byteLength);
    }
  } catch (e) {
    // fallback
  }

  throw new Error(`Gagal memuat template master ${filename}`);
}

export const generatePendirianCVDocx = async (
  inputData: any,
  returnBlob: boolean = false
): Promise<{ filename: string; blob: Blob } | void> => {
  if (!inputData) {
    throw new Error("Data pendirian CV tidak boleh kosong");
  }

  // 1. Map input profile to CVProfile
  const data: CVProfile = mapCompanyProfileToCV(inputData);
  const cleanName = cleanCompanyName(data.namaCV || "").toUpperCase();
  const cvTitleFormatted = `"CV. ${cleanName}”`;

  // 2. Load master template buffer (robust browser/node fallback)
  const arrayBuffer = await loadTemplateBuffer("template_pendirian_cv.docx");

  // 3. Load OOXML as ZIP and parse word/document.xml
  const zip = await JSZip.loadAsync(arrayBuffer);
  const docXmlFile = zip.file("word/document.xml");
  if (!docXmlFile) {
    throw new Error("Template tidak valid: word/document.xml tidak ditemukan");
  }
  const originalXml = await docXmlFile.async("text");

  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(originalXml, "text/xml");

  const parseError = xmlDoc.getElementsByTagName("parsererror");
  if (parseError.length > 0) {
    throw new Error("Gagal mengurai XML template: " + parseError[0].textContent);
  }

  const body = getSingleElement(xmlDoc, "body");
  if (!body) {
    throw new Error("Template tidak valid: <w:body> tidak ditemukan");
  }

  const paragraphs = getElements(body, "p");
  if (paragraphs.length === 0) {
    throw new Error("Template tidak memiliki paragraf");
  }

  // Helper to find paragraph index by content pattern
  const findPIndex = (
    predicate: (text: string, p: Element) => boolean,
    startFrom: number = 0
  ): number => {
    for (let i = startFrom; i < paragraphs.length; i++) {
      if (predicate(getTextContent(paragraphs[i]), paragraphs[i])) {
        return i;
      }
    }
    return -1;
  };

  // -----------------------------------------------------------------------------------
  // 1. DATA CV / HEADER & PREAMBLE (SEMANTIC TEXT-SLOT REPLACEMENT)
  // -----------------------------------------------------------------------------------
  // P_0: PENDIRIAN PERSEROAN KOMANDITER (Static from template)

  // P_1: CV Title Header (Slot replacement)
  const idxTitle = findPIndex((t) => t.includes("CV.") || t.includes('"'));
  if (idxTitle !== -1) {
    setCVTitleSlots(paragraphs[idxTitle], cleanName);
  }

  // P_2: Nomor Akta (Slot replacement)
  const idxNomor = findPIndex((t) => t.startsWith("Nomor :") || t.startsWith("Nomor:"));
  if (idxNomor !== -1) {
    const nomorAktaStr = data.nomorAkta || "02";
    setAktaNomorSlots(paragraphs[idxNomor], nomorAktaStr);
  }

  // P_4: Hari & Tanggal Preamble (Slot replacement)
  const idxDate = findPIndex((t) => t.startsWith("Pada hari ini"));
  if (idxDate !== -1) {
    const hDate = new Date(data.tanggal || new Date());
    const isDateValid = !isNaN(hDate.getTime());
    const hari = isDateValid
      ? ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"][hDate.getDay()]
      : "............................";
    const tglHuruf = data.tanggal ? dateToWords(data.tanggal) : "............................";
    const tglAngka = data.tanggal ? formatDateStr(data.tanggal) : "............................";

    setPreambleDateSlots(paragraphs[idxDate], hari, tglHuruf, tglAngka);
  }

  // P_5: Waktu Preamble (Slot replacement)
  const idxTime = findPIndex((t) => t.startsWith("Pukul"));
  if (idxTime !== -1) {
    const rawTime = data.waktu || "10:00";
    const cleanTime = rawTime.replace(/WIB/i, "").trim() || "10:00";
    const waktuWords = timeToWords(cleanTime);
    setPreambleTimeSlots(paragraphs[idxTime], cleanTime, waktuWords);
  }

  // P_6..P_9: NAMA NOTARIS — hapus "Raden Ajeng" dan duplikat
  // "Sarjana Hukum, Notaris di Kabupaten Bandung Barat" dari template,
  // sehingga menjadi "NUKANTINI PUTRI PARINCHA, Sarjana Hukum,
  // Magister Kenotariatan, Notaris di Kabupaten Bandung Barat,".
  // Diubah di kode (bukan edit file template biner) supaya ikut commit.
  const idxBerhadapan = findPIndex((t) => t.includes("Berhadapan dengan saya"));
  if (idxBerhadapan !== -1) {
    // Paragraf "Berhadapan dengan saya, Raden Ajeng ..." — hapus run
    // "Raden Ajeng" (idx 1) dan spasi setelahnya (idx 2).
    const runsBerhadapan = getDirectChildElements(paragraphs[idxBerhadapan], "r");
    [1, 2].forEach((idx) => {
      const t = runsBerhadapan[idx] ? getSingleElement(runsBerhadapan[idx], "t") : null;
      if (t) t.textContent = "";
    });
    // Paragraf berikutnya "Magister Kenotariatan, Notaris di ...,
    // Sarjana Hukum, Notaris" — hapus spasi (idx 4), "Sarjana Hukum"
    // (idx 5) dan ", Notaris" (idx 6) di akhir.
    const pMagister = paragraphs[idxBerhadapan + 1];
    if (pMagister && getTextContent(pMagister).includes("Magister Kenotariatan")) {
      const runsMagister = getDirectChildElements(pMagister, "r");
      [4, 5, 6].forEach((idx) => {
        const t = runsMagister[idx] ? getSingleElement(runsMagister[idx], "t") : null;
        if (t) t.textContent = "";
      });
    }
    // Paragraf berikutnya "di Kabupaten Bandung Barat, dengan dihadiri ..."
    // — hapus "di " (idx 0) dan "Kabupaten Bandung Barat" (idx 1), dan
    // buang koma di awal run idx 2.
    const pDihadiri = paragraphs[idxBerhadapan + 2];
    if (pDihadiri && getTextContent(pDihadiri).includes("dengan dihadiri oleh saksi-saksi")) {
      const runsDihadiri = getDirectChildElements(pDihadiri, "r");
      [0, 1].forEach((idx) => {
        const t = runsDihadiri[idx] ? getSingleElement(runsDihadiri[idx], "t") : null;
        if (t) t.textContent = "";
      });
      const t2 = runsDihadiri[2] ? getSingleElement(runsDihadiri[2], "t") : null;
      if (t2) setRunText(t2, "dengan dihadiri oleh saksi-saksi yang saya, Notaris kenal");
    }
  }

  // -----------------------------------------------------------------------------------
  // 2. DYNAMIC PENGHADAP BLOCK (KOMPARISI - CLONED FROM TEMPLATE BLOCK)
  // -----------------------------------------------------------------------------------
  const idxPenghadapIntro = findPIndex((t) =>
    t.includes("dan akan disebut pada bagian akhir akta ini")
  );
  const idxPenghadapEnd = findPIndex(
    (t) => t.includes("Para penghadap telah memperkenalkan diri"),
    idxPenghadapIntro !== -1 ? idxPenghadapIntro : 0
  );

  if (idxPenghadapIntro !== -1 && idxPenghadapEnd !== -1 && idxPenghadapEnd > idxPenghadapIntro) {
    // Exemplar paragraph structures from template
    const penghadapStartP = paragraphs[idxPenghadapIntro + 1];
    const penghadapExemplar = penghadapStartP.cloneNode(true) as Element;

    // Domicile paragraph exemplar (the one immediately preceding idxPenghadapEnd)
    const domisiliOriginalP = paragraphs[idxPenghadapEnd - 1];
    const domisiliExemplar = domisiliOriginalP.cloneNode(true) as Element;

    const notarisTempat =
      data.notarisTempat || data.notaryDomicile || "Kabupaten Bandung Barat";
    const peseros = data.peseros || [];

    const newPenghadapNodes: Element[] = [];

    // Clone and mutate PENGHADAP_BLOCK for each pesero
    peseros.forEach((p) => {
      const tglLahirHuruf = dateToWords(p.birthDate || "");
      const tglLahirAngka = formatDateStr(p.birthDate || "");
      const sal = (p.salutation || "Tuan").trim();
      const nameText = cleanPersonNameUpper(p.name || "");

      const addrUnion = typeof p.address === "object" ? p.address : null;
      const addressObj: Address =
        typeof p.address === "string"
          ? {
              fullAddress: p.address,
              province: "",
              city: "",
              rt: "",
              rw: "",
              kelurahan: "",
              kecamatan: "",
            }
          : {
              fullAddress: addrUnion?.fullAddress || "",
              province: addrUnion?.province || "",
              city: addrUnion?.city || "",
              rt: addrUnion?.rt || "",
              rw: addrUnion?.rw || "",
              kelurahan: addrUnion?.kelurahan || "",
              kecamatan: addrUnion?.kecamatan || "",
            };

      const details = formatPersonDetails(
        {
          birthCity: p.birthCity,
          birthDate: p.birthDate,
          nationalityType: p.nationalityType || "WNI",
          nationality: p.nationality || "Indonesia",
          occupation: p.occupation,
          address: addressObj,
          nik: p.nik,
        },
        tglLahirAngka,
        tglLahirHuruf,
        false
      );

      // Satu paragraf per baris (seperti template: tiap penghadap dipecah
      // jadi beberapa baris), supaya tiap baris berakhir garis pemimpin tab
      // sampai tepi kanan. Sebelumnya seluruh detail ditulis ke SATU paragraf
      // sehingga baris yang meluber jadi tanpa garis.
      const cleanDetails = details.replace(/^,\s*/, "").replace(/;+\s*$/, "");
      const prefix = `${sal} ${nameText}, `;
      const fullText = cleanDetails ? `${prefix}${cleanDetails};` : `${prefix};`;
      const lines = splitTextIntoLines(fullText);
      lines.forEach((line, li) => {
        const pNode = penghadapExemplar.cloneNode(true) as Element;
        if (li === 0) {
          // Baris pertama: sapaan + nama BOLD + koma + awal detail.
          const detailsPortion = line.slice(prefix.length);
          setPenghadapSlots(pNode, sal, nameText, detailsPortion, lines.length === 1);
        } else {
          // Baris lanjutan: teks biasa tanpa nomor, sejajar dengan teks
          // setelah nomor.
          removeNumbering(pNode);
          setPenghadapContinuationSlots(pNode, line);
          addLeadingTabRun(pNode);
        }
        newPenghadapNodes.push(pNode);
      });
    });

    // Domicile status paragraph
    const domisiliNode = domisiliExemplar.cloneNode(true) as Element;
    let domisiliText = `Untuk sementara berada di ${notarisTempat};`;
    if (peseros.length === 2) {
      domisiliText = `Keduanya berada di ${notarisTempat};`;
    } else if (peseros.length === 3) {
      domisiliText = `Ketiganya berada di ${notarisTempat};`;
    } else if (peseros.length >= 4) {
      domisiliText = `Para penghadap berada di ${notarisTempat};`;
    }
    setDomicileSlots(domisiliNode, domisiliText);
    newPenghadapNodes.push(domisiliNode);

    // Replace old range in body: remove template's original sample paragraphs
    const anchorNode = paragraphs[idxPenghadapEnd];
    for (let i = idxPenghadapIntro + 1; i < idxPenghadapEnd; i++) {
      if (paragraphs[i].parentNode) {
        paragraphs[i].parentNode?.removeChild(paragraphs[i]);
      }
    }
    for (const newNode of newPenghadapNodes) {
      body.insertBefore(newNode, anchorNode);
    }
  }

  // Refresh paragraph list for next sections
  const currentPs = getElements(body, "p");

  // -----------------------------------------------------------------------------------
  // 3. PASAL 1: NAMA DAN TEMPAT KEDUDUKAN (SEMANTIC TEXT-SLOT REPLACEMENT)
  // -----------------------------------------------------------------------------------
  const idxPasal1 = currentPs.findIndex((p) => getTextContent(p).includes("PASAL 1"));
  if (idxPasal1 !== -1) {
    const idxCvNamePasal1 = currentPs.findIndex(
      (p, i) =>
        i > idxPasal1 &&
        i < idxPasal1 + 8 &&
        (getTextContent(p).includes("CV.") || getTextContent(p).includes('"'))
    );
    if (idxCvNamePasal1 !== -1) {
      setPasal1NameSlots(currentPs[idxCvNamePasal1], cleanName);
    }

    const idxKedudukan = currentPs.findIndex(
      (p, i) =>
        i > idxPasal1 && i < idxPasal1 + 8 && getTextContent(p).includes("berkedudukan di")
    );
    if (idxKedudukan !== -1) {
      // Kosong = titik-titik terlihat, BUKAN alamat/kota contoh: akta tidak
      // boleh diam-diam berisi alamat yang salah.
      const kotaKedudukan = data.kotaKedudukan || "................";
      const alamatCV = data.alamatLengkapCV || "................";
      // Satu paragraf per baris (seperti template: alamat contoh dipecah
      // jadi 2 baris), supaya tiap baris berakhir garis pemimpin tab sampai
      // tepi kanan. Tanpa spasi di dalam tanda kutip "Perseroan".
      const fullAddress = `(selanjutnya disebut "Perseroan"), berkedudukan di ${kotaKedudukan}, ${alamatCV};`;
      const kedudukanPara = currentPs[idxKedudukan];
      const addressLines = splitTextIntoLines(fullAddress);
      const newNodes: Element[] = [];
      for (const line of addressLines) {
        const node = kedudukanPara.cloneNode(true) as Element;
        setPasal1KedudukanSlots(node, line);
        newNodes.push(node);
      }

      // Remove template's 2nd continuation line if present so old sample address does not leak
      const nextP = currentPs[idxKedudukan + 1];
      let removeUpTo = idxKedudukan + 1;
      if (
        nextP &&
        !getTextContent(nextP).includes("PASAL 2") &&
        (getTextContent(nextP).includes("Nomor 28") ||
          getTextContent(nextP).includes("Kelurahan Kebon") ||
          getTextContent(nextP).includes("Bojong Loa"))
      ) {
        removeUpTo = idxKedudukan + 2;
      }
      const anchor = currentPs[removeUpTo] || null;
      for (let i = idxKedudukan; i < removeUpTo; i++) {
        if (currentPs[i].parentNode) {
          currentPs[i].parentNode.removeChild(currentPs[i]);
        }
      }
      for (const node of newNodes) {
        if (anchor) body.insertBefore(node, anchor);
        else body.appendChild(node);
      }
    }
  }

  // -----------------------------------------------------------------------------------
  // 4. PASAL 2: JANGKA WAKTU BERDIRINYA (SEMANTIC TEXT-SLOT REPLACEMENT)
  // -----------------------------------------------------------------------------------
  const idxPasal2 = currentPs.findIndex((p) => getTextContent(p).includes("PASAL 2"));
  if (idxPasal2 !== -1) {
    const idxDuration = currentPs.findIndex(
      (p, i) => i > idxPasal2 && i < idxPasal2 + 6 && getTextContent(p).includes("jangka waktu")
    );
    if (idxDuration !== -1) {
      const durationText = data.duration || "tidak terbatas";
      const fullDuration = `Perseroan didirikan untuk jangka waktu ${durationText} dan dimulai pada tanggal ditandatanganinya akta ini.`;
      // Satu paragraf per baris (seperti template: ayat 1 dipecah jadi 2 baris),
      // supaya tiap baris berakhir garis pemimpin tab sampai tepi kanan.
      // Sebelumnya seluruh kalimat ditulis ke SATU paragraf (baris pertama
      // yang meluber jadi tanpa garis) dan baris lanjutan template
      // ("ditandatanganinya akta ini.") tertinggal sehingga muncul dobel.
      const durationPara = currentPs[idxDuration];
      const durationLines = splitTextIntoLines(fullDuration);
      const newNodes: Element[] = [];
      durationLines.forEach((line, li) => {
        const node = durationPara.cloneNode(true) as Element;
        setPasal2DurationSlots(node, line);
        if (li > 0) {
          removeNumbering(node); // baris lanjutan tanpa nomor "2."
          addLeadingTabRun(node); // sejajar dengan teks setelah nomor
        }
        newNodes.push(node);
      });
      // Hapus juga baris lanjutan template ("ditandatanganinya akta ini.")
      // supaya tidak muncul dobel.
      const nextP = currentPs[idxDuration + 1];
      let removeUpTo = idxDuration + 1;
      if (nextP && getTextContent(nextP).includes("ditandatanganinya akta ini")) {
        removeUpTo = idxDuration + 2;
      }
      const anchor = currentPs[removeUpTo] || null;
      for (let i = idxDuration; i < removeUpTo; i++) {
        if (currentPs[i].parentNode) {
          currentPs[i].parentNode.removeChild(currentPs[i]);
        }
      }
      for (const node of newNodes) {
        if (anchor) body.insertBefore(node, anchor);
        else body.appendChild(node);
      }
    }
  }

  // -----------------------------------------------------------------------------------
  // 5. DYNAMIC KBLI BLOCK (PASAL 3 - CLONED FROM TEMPLATE BLOCK)
  // -----------------------------------------------------------------------------------
  const idxPasal3 = currentPs.findIndex((p) => getTextContent(p).includes("PASAL 3"));
  const idxPasal4 = currentPs.findIndex(
    (p, i) => i > idxPasal3 && getTextContent(p).includes("PASAL 4")
  );

  if (idxPasal3 !== -1 && idxPasal4 !== -1) {
    // 1. Update KBLI main activity category header
    const idxMainCategory = currentPs.findIndex(
      (p, i) =>
        i > idxPasal3 &&
        i < idxPasal4 &&
        (getTextContent(p).includes("Perdagangan") ||
          getTextContent(p).includes(" - ") ||
          p.getElementsByTagNameNS(W_NS, "numPr").length > 0) &&
        !getTextContent(p).includes("kegiatan usaha sebagai berikut") &&
        !getTextContent(p).includes("Maksud dan tujuan")
    );

    if (idxMainCategory !== -1) {
      const mainActivity =
        data.mainActivityDescription ||
        "G - Perdagangan Besar Dan Eceran; Reparasi Dan Perawatan Mobil Dan Sepeda Motor";
      setPasal3MainCategorySlots(currentPs[idxMainCategory], mainActivity);

      // Clean template 2nd line fragment (" Motor") if present
      const nextP = currentPs[idxMainCategory + 1];
      if (
        nextP &&
        !getTextContent(nextP).includes("kegiatan usaha") &&
        !getTextContent(nextP).includes("Maksud dan tujuan") &&
        getTextContent(nextP).trim() === "Motor"
      ) {
        if (nextP.parentNode) {
          nextP.parentNode.removeChild(nextP);
        }
      }
    }

    // 2. Identify KBLI template exemplars
    const idxKbliActivityHeader = currentPs.findIndex(
      (p, i) =>
        i > idxPasal3 &&
        i < idxPasal4 &&
        getTextContent(p).includes("kegiatan usaha sebagai berikut")
    );

    const idxModalHeader = currentPs.findIndex(
      (p, i) =>
        i > idxPasal3 &&
        i <= idxPasal4 &&
        (getTextContent(p).includes("M O D A L") || getTextContent(p).includes("MODAL"))
    );

    if (idxKbliActivityHeader !== -1 && idxModalHeader !== -1) {
      const kbliStartIdx = idxKbliActivityHeader + 1;
      const kbliEndIdx = idxModalHeader;

      // Exemplars directly from master template (P_53 for title, P_54 for desc)
      const kbliTitleExemplar = currentPs[kbliStartIdx].cloneNode(true) as Element;
      const kbliDescExemplar =
        kbliStartIdx + 1 < kbliEndIdx
          ? (currentPs[kbliStartIdx + 1].cloneNode(true) as Element)
          : (kbliTitleExemplar.cloneNode(true) as Element);

      // Cloned empty separator from template (paragraph immediately preceding M O D A L)
      const templateSeparator =
        kbliEndIdx > kbliStartIdx + 1
          ? (currentPs[kbliEndIdx - 1].cloneNode(true) as Element)
          : (currentPs[kbliStartIdx].cloneNode(true) as Element);

      const kbliItems = data.kbliItems || [];
      const newKbliNodes: Element[] = [];

      if (kbliItems.length === 0) {
        const titleNode = kbliTitleExemplar.cloneNode(true) as Element;
        setKbliTitleSlots(titleNode, "46411", "PERDAGANGAN BESAR TEKSTIL");
        newKbliNodes.push(titleNode);

        for (const chunk of splitTextIntoLines(
          "Mencakup usaha perdagangan besar hasil industri tekstil, seperti bermacam-macam tekstil/kain, kain batik dan lain-lain. Termasuk barang linen rumah tangga (bahan kain untuk keperluan rumah tangga) dan lain-lain."
        )) {
          const descNode = kbliDescExemplar.cloneNode(true) as Element;
          setKbliDescSlots(descNode, chunk);
          newKbliNodes.push(descNode);
        }
      } else {
        kbliItems.forEach((item) => {
          const codeStr = item.code || item.id || "";
          const titleStr = (item.name || item.description || "").toUpperCase();
          const descStr = item.description || item.uraian || "";

          const titleNode = kbliTitleExemplar.cloneNode(true) as Element;
          setKbliTitleSlots(titleNode, codeStr, titleStr);
          newKbliNodes.push(titleNode);

          if (descStr) {
            // Satu paragraf per baris: tiap baris uraian berakhir dengan
            // garis pemimpin tab sampai tepi kanan (lihat splitTextIntoLines).
            for (const chunk of splitTextIntoLines(descStr)) {
              const descNode = kbliDescExemplar.cloneNode(true) as Element;
              setKbliDescSlots(descNode, chunk);
              newKbliNodes.push(descNode);
            }
          }
        });
      }

      // Append cloned template empty separator before M O D A L header
      newKbliNodes.push(templateSeparator);

      // Remove old KBLI paragraphs and insert new ones
      const anchorModal = currentPs[idxModalHeader];
      for (let i = kbliStartIdx; i < kbliEndIdx; i++) {
        if (currentPs[i].parentNode) {
          currentPs[i].parentNode?.removeChild(currentPs[i]);
        }
      }
      for (const node of newKbliNodes) {
        body.insertBefore(node, anchorModal);
      }
    }
  }

  // Refresh paragraph list for Modal & Pesero sections
  const psAfterKbli = getElements(body, "p");

  // -----------------------------------------------------------------------------------
  // 6. DYNAMIC MODAL PESERO BLOCK (PASAL 4 - CLONED FROM TEMPLATE BLOCK)
  // -----------------------------------------------------------------------------------
  const idxPasal4Updated = psAfterKbli.findIndex((p) => getTextContent(p).includes("PASAL 4"));
  const idxPasal5 = psAfterKbli.findIndex(
    (p, i) => i > idxPasal4Updated && getTextContent(p).toUpperCase().includes("PASAL 5")
  );

  if (idxPasal4Updated !== -1 && idxPasal5 !== -1) {
    const peseros = data.peseros || [];
    const calculatedSum = peseros.reduce((sum, p) => sum + (p.modalContribution || 0), 0);
    const totalCapital = data.modalTotal || calculatedSum || 100000000;
    const totalCapitalWords = terbilang(totalCapital);
    const totalCapitalFormatted = formatNumber(totalCapital);
    // Modal 0 = modal tidak ditentukan besarnya (tanpa rincian nominal).
    const modalTotalValue = data.modalTotal != null ? data.modalTotal : calculatedSum;
    const isZeroModal = modalTotalValue === 0;

    const idxTotalModal = psAfterKbli.findIndex(
      (p, i) =>
        i > idxPasal4Updated &&
        i < idxPasal5 &&
        getTextContent(p).includes("Modal perseroan ini berjumlah")
    );

    // Identify modal list items
    const idxModalListIntro = psAfterKbli.findIndex(
      (p, i) =>
        i > idxPasal4Updated &&
        i < idxPasal5 &&
        (getTextContent(p).includes("berikut :") || getTextContent(p).includes("susunan sebagai"))
    );

    // Find the outro where the modal list ends
    const idxModalListOutro = psAfterKbli.findIndex(
      (p, i) =>
        i > (idxModalListIntro !== -1 ? idxModalListIntro : idxPasal4Updated) &&
        i < idxPasal5 &&
        getTextContent(p).includes("Para pesero masing-masing dicatat")
    );

    if (isZeroModal && idxTotalModal !== -1 && idxModalListOutro !== -1) {
      // Modal 0: isi Pasal 4 CUKUP 3 butir generik "modal tidak ditentukan
      // besarnya" — tanpa outro, tanpa butir 4 (Penambahan modal) dan 5
      // (Selama perseroan). Judul Pasal 5 ("PESERO PENGURUS...") terletak
      // SEBELUM paragraf "PASAL 5", jadi batas hapus adalah judul itu.
      // Butir memakai NUMBERING (1. 2. 3., tanpa tanda "-") dan tiap butir
      // dipecah sebaris supaya tiap baris berakhir garis pemimpin tab sampai
      // tepi kanan — seperti contoh akta.
      const idxPasal5Title = psAfterKbli.findIndex(
        (p, i) =>
          i > idxModalListOutro &&
          i < idxPasal5 &&
          getTextContent(p).includes("PESERO PENGURUS")
      );
      const endIdx = idxPasal5Title !== -1 ? idxPasal5Title : idxModalListOutro;
      const totalPara = psAfterKbli[idxTotalModal];
      const genericBullets = [
        "Modal perseroan tidak ditentukan besarnya dan sewaktu-waktu akan ternyata dari buku-buku perseroan dari buku-buku mana ternyata pula jumlah bagian masing-masing persero dalam modal perseroan.",
        "Tiap-tiap pemasukan berupa uang atau barang dalam perseroan oleh para persero akan dilakukan atas pemufakatan para persero bersama dan untuk tiap-tiap pemasukan akan diberi suatu tanda penerimaan yang sah yang ditandatangani oleh para persero.",
        "Selain modal yang dinyatakan dalam buku-buku perseroan (para) persero pengurus juga akan mencurahkan tenaga, fikiran dan keahlian masing-masing untuk kepentingan dan kemajuan perseroan.",
      ];
      const newNodes: Element[] = [];
      genericBullets.forEach((text) => {
        const lines = splitTextIntoLines(text);
        lines.forEach((line, li) => {
          const node = totalPara.cloneNode(true) as Element;
          setBulletParagraph(node, line);
          if (li > 0) {
            removeNumbering(node); // baris lanjutan tanpa nomor
            addLeadingTabRun(node); // sejajar dengan teks setelah nomor
          }
          newNodes.push(node);
        });
      });
      const anchorNode = psAfterKbli[endIdx];
      for (let i = idxTotalModal; i < endIdx; i++) {
        if (psAfterKbli[i].parentNode) {
          psAfterKbli[i].parentNode?.removeChild(psAfterKbli[i]);
        }
      }
      for (const node of newNodes) {
        body.insertBefore(node, anchorNode);
      }
    } else {
      // 1. Update total capital paragraph in Pasal 4
      if (idxTotalModal !== -1) {
        setPasal4TotalCapitalSlots(
          psAfterKbli[idxTotalModal],
          totalCapitalFormatted,
          totalCapitalWords
        );
      }

      if (idxModalListIntro !== -1 && idxModalListOutro !== -1) {
        let modalStartIdx = idxModalListIntro + 1;
        if (getTextContent(psAfterKbli[modalStartIdx]).includes("berikut :")) {
          modalStartIdx += 1;
        }

        // Use the cleaner 6-run structure exemplar (P_67 if available, otherwise P_66)
        const modalExemplar =
          modalStartIdx + 1 < idxModalListOutro
            ? (psAfterKbli[modalStartIdx + 1].cloneNode(true) as Element)
            : (psAfterKbli[modalStartIdx].cloneNode(true) as Element);

        const newModalNodes: Element[] = [];
        peseros.forEach((p) => {
          const mNode = modalExemplar.cloneNode(true) as Element;
          const amount = p.modalContribution || 0;
          const amountFormatted = formatNumber(amount);
          const amountWords = terbilang(amount);
          const nameFormatted = toTitleCase(cleanPersonNameUpper(p.name));

          setModalPeseroSlots(mNode, nameFormatted, amountFormatted, amountWords);
          newModalNodes.push(mNode);
        });

        const anchorOutro = psAfterKbli[idxModalListOutro];
        for (let i = modalStartIdx; i < idxModalListOutro; i++) {
          if (psAfterKbli[i].parentNode) {
            psAfterKbli[i].parentNode?.removeChild(psAfterKbli[i]);
          }
        }
        for (const node of newModalNodes) {
          body.insertBefore(node, anchorOutro);
        }
      }
    }
  }

  // Refresh paragraph list for Pasal 5 & 6
  const psAfterModal = getElements(body, "p");

  // -----------------------------------------------------------------------------------
  // 7. DYNAMIC PESERO PENGURUS & KOMANDITER BLOCK (PASAL 5)
  // -----------------------------------------------------------------------------------
  const idxPasal5Updated = psAfterModal.findIndex((p) =>
    getTextContent(p).toUpperCase().includes("PASAL 5")
  );
  const idxPasal6 = psAfterModal.findIndex(
    (p, i) => i > idxPasal5Updated && getTextContent(p).toUpperCase().includes("PASAL 6")
  );

  if (idxPasal5Updated !== -1 && idxPasal6 !== -1) {
    const peseros = data.peseros || [];
    const pengurusList = peseros.filter((p) => (p.role || "").toUpperCase() === "PENGURUS");
    const komanditerList = peseros.filter((p) => (p.role || "").toUpperCase() === "KOMANDITER");

    const effectivePengurus =
      pengurusList.length > 0 ? pengurusList : peseros.length > 0 ? [peseros[0]] : [];
    const effectiveKomanditer =
      komanditerList.length > 0
        ? komanditerList
        : peseros.length > 1
        ? peseros.slice(1)
        : peseros.length > 0
        ? [peseros[0]]
        : [];

    // Sapaan + nama dipisah supaya "Tuan" tidak bold dan hanya nama yang bold.
    const pengurusNameList =
      effectivePengurus
        .map((p) => ({
          salutation: (p.salutation || "Tuan").trim(),
          nameUpper: cleanPersonNameUpper(p.name || ""),
        }))
        .filter((p) => p.nameUpper.length > 0);
    const pengurusForSlots =
      pengurusNameList.length > 0
        ? pengurusNameList
        : [{ salutation: "Tuan", nameUpper: "DIREKTUR" }];

    // 1. Update Pesero Pengurus paragraph in Pasal 5
    const idxPeseroPengurus = psAfterModal.findIndex(
      (p, i) =>
        i > idxPasal5Updated &&
        i < idxPasal6 &&
        (getTextContent(p).includes("Pesero Tuan") ||
          getTextContent(p).includes("tersebut bertindak dalam perseroan") ||
          getTextContent(p).includes("HEDY BUDIMAN"))
    );
    if (idxPeseroPengurus !== -1) {
      setPasal5PengurusSlots(psAfterModal[idxPeseroPengurus], pengurusForSlots);
    }

    // 2. Update Pesero Komanditer list in Pasal 5
    const idxKomanditerIntro = psAfterModal.findIndex(
      (p, i) =>
        i > idxPasal5Updated &&
        i < idxPasal6 &&
        (getTextContent(p).includes("pesero lainnya, yaitu") || getTextContent(p).includes("yaitu :"))
    );

    const idxKomanditerOutro = psAfterModal.findIndex(
      (p, i) =>
        i > (idxKomanditerIntro !== -1 ? idxKomanditerIntro : idxPasal5Updated) &&
        i < idxPasal6 &&
        getTextContent(p).includes("sebagai Pesero Komanditer")
    );

    if (
      idxKomanditerIntro !== -1 &&
      idxKomanditerOutro !== -1 &&
      idxKomanditerOutro > idxKomanditerIntro
    ) {
      const komanditerStartIdx = idxKomanditerIntro + 1;
      const komanditerExemplar = psAfterModal[komanditerStartIdx].cloneNode(true) as Element;

      const newKomanditerNodes: Element[] = [];
      effectiveKomanditer.forEach((k) => {
        const kNode = komanditerExemplar.cloneNode(true) as Element;
        const sal = (k.salutation || "Tuan").trim();
        const nameUpper = cleanPersonNameUpper(k.name || "");
        setKomanditerSlots(kNode, sal, nameUpper);
        newKomanditerNodes.push(kNode);
      });

      const anchorKomanditerOutro = psAfterModal[idxKomanditerOutro];
      for (let i = komanditerStartIdx; i < idxKomanditerOutro; i++) {
        if (psAfterModal[i].parentNode) {
          psAfterModal[i].parentNode?.removeChild(psAfterModal[i]);
        }
      }
      for (const node of newKomanditerNodes) {
        body.insertBefore(node, anchorKomanditerOutro);
      }
    }
  }

  // Refresh paragraph list for Pasal 6
  const psAfterPasal5 = getElements(body, "p");

  // -----------------------------------------------------------------------------------
  // 8. PASAL 6: PENGURUSAN PERSEROAN (SEMANTIC TEXT-SLOT REPLACEMENT)
  // -----------------------------------------------------------------------------------
  const idxPasal6Updated = psAfterPasal5.findIndex((p) =>
    getTextContent(p).toUpperCase().includes("PASAL 6")
  );
  if (idxPasal6Updated !== -1) {
    const idxDirektur = psAfterPasal5.findIndex(
      (p, i) =>
        i > idxPasal6Updated &&
        i < idxPasal6Updated + 5 &&
        getTextContent(p).includes("Perseroan ini diurus dan dipimpin oleh")
    );

    if (idxDirektur !== -1) {
      const peseros = data.peseros || [];
      const pengurusList = peseros.filter((p) => (p.role || "").toUpperCase() === "PENGURUS");
      const effectivePengurus =
        pengurusList.length > 0 ? pengurusList : peseros.length > 0 ? [peseros[0]] : [];

      // Sapaan + nama dipisah supaya "Tuan" tidak bold dan hanya nama yang bold.
      const pengurusNameList =
        effectivePengurus
          .map((p) => ({
            salutation: (p.salutation || "Tuan").trim(),
            nameUpper: cleanPersonNameUpper(p.name || ""),
          }))
          .filter((p) => p.nameUpper.length > 0);
      const pengurusForSlots =
        pengurusNameList.length > 0
          ? pengurusNameList
          : [{ salutation: "Tuan", nameUpper: "DIREKTUR" }];

      setPasal6DirekturSlots(psAfterPasal5[idxDirektur], pengurusForSlots);
    }
  }

  // -----------------------------------------------------------------------------------
  // 8.5. PASAL 8: TAHUN BUKU PERTAMA KALI DITUTUP (SEMANTIC TEXT-SLOT REPLACEMENT)
  // -----------------------------------------------------------------------------------
  const psAfterPasal6 = getElements(body, "p");
  const idxPasal8 = psAfterPasal6.findIndex((p) =>
    getTextContent(p).toUpperCase().includes("PASAL 8")
  );
  if (idxPasal8 !== -1) {
    const idxTutupBuku = psAfterPasal6.findIndex(
      (p, i) =>
        i > idxPasal8 &&
        i < idxPasal8 + 15 &&
        (getTextContent(p).includes("31-12-2022") ||
          (getTextContent(p).includes("tanggal 31-12") && getTextContent(p).includes("Desember")) ||
          (getTextContent(p).startsWith("tanggal") && getTextContent(p).includes("Desember")))
    );

    if (idxTutupBuku !== -1) {
      const signingYear = data.tanggal
        ? new Date(data.tanggal).getFullYear()
        : new Date().getFullYear();
      const validYear = isNaN(signingYear) ? new Date().getFullYear() : signingYear;
      const closingDateNumeric = `31-12-${validYear}`;
      const closingDateWords = `tigapuluh satu Desember ${terbilang(validYear).replace(
        /\s+/g,
        " "
      )}`;

      setPasal8TutupBukuSlots(
        psAfterPasal6[idxTutupBuku],
        closingDateNumeric,
        closingDateWords
      );
    }
  }

  // -----------------------------------------------------------------------------------
  // 9. STATIC CONTENT PRESERVATION (PASAL 7 - 14, SAKSI, NOTARIS, SIGNATURES)
  // All remaining sections are 100% untouched and preserved directly from master template.
  // -----------------------------------------------------------------------------------

  // -----------------------------------------------------------------------------------
  // 9.5. ARBITER (PASAL 7): HAPUS PARAGRAF KOSONG TEMPLATE DI TENGAH KALIMAT
  // Template punya satu paragraf kosong antara "...arbiter yang akan" dan
  // "memutuskan perselisihan..." sehingga muncul enter di tengah kalimat.
  // Dihapus di sini (bukan dengan mengedit file template biner) supaya
  // perbaikan ikut dalam commit kode.
  // -----------------------------------------------------------------------------------
  const arbiterPs = getElements(body, "p");
  for (let i = 1; i < arbiterPs.length; i++) {
    const prevText = getTextContent(arbiterPs[i - 1]);
    const nextText = i + 1 < arbiterPs.length ? getTextContent(arbiterPs[i + 1]) : "";
    if (
      getTextContent(arbiterPs[i]) === "" &&
      prevText.includes("arbiter yang akan") &&
      nextText.includes("memutuskan perselisihan")
    ) {
      if (arbiterPs[i].parentNode) {
        arbiterPs[i].parentNode.removeChild(arbiterPs[i]);
      }
      break;
    }
  }

  // -----------------------------------------------------------------------------------
  // 9.6. PASAL 6 AYAT 4: HAPUS PARAGRAF KOSONG TEMPLATE DI BAWAH AYAT 4
  // Template punya satu paragraf kosong antara akhir ayat 4 ("...ongkos
  // perseroan.") dan awal ayat 5 ("Persero pengurus tidak boleh mengikat...")
  // sehingga muncul ruang kosong yang tidak berguna sebelum ayat 5.
  // Dihapus di sini (bukan dengan mengedit file template biner) supaya
  // perbaikan ikut dalam commit kode.
  // -----------------------------------------------------------------------------------
  const pasal6Ps = getElements(body, "p");
  for (let i = 1; i < pasal6Ps.length; i++) {
    const prevText = getTextContent(pasal6Ps[i - 1]);
    const nextText = i + 1 < pasal6Ps.length ? getTextContent(pasal6Ps[i + 1]) : "";
    if (
      getTextContent(pasal6Ps[i]) === "" &&
      prevText.includes("ongkos perseroan") &&
      nextText.includes("tidak boleh mengikat diri sebagai Borg")
    ) {
      if (pasal6Ps[i].parentNode) {
        pasal6Ps[i].parentNode.removeChild(pasal6Ps[i]);
      }
      break;
    }
  }

  // -----------------------------------------------------------------------------------
  // 9.7. PASAL 10: HAPUS PARAGRAF KOSONG TEMPLATE DI BAWAH JUDUL PASAL 10
  // Template punya satu paragraf kosong antara judul "Pasal 10" dan ayat 1
  // ("Bilamana salah seorang pesero meninggal dunia...") sehingga muncul
  // enter kosong sebelum ayat 1. Dihapus di sini (bukan dengan mengedit
  // file template biner) supaya perbaikan ikut dalam commit kode.
  // -----------------------------------------------------------------------------------
  const pasal10Ps = getElements(body, "p");
  for (let i = 1; i < pasal10Ps.length; i++) {
    const prevText = getTextContent(pasal10Ps[i - 1]);
    const nextText = i + 1 < pasal10Ps.length ? getTextContent(pasal10Ps[i + 1]) : "";
    if (
      getTextContent(pasal10Ps[i]) === "" &&
      prevText.includes("Pasal 10") &&
      nextText.includes("Bilamana salah seorang pesero meninggal dunia")
    ) {
      if (pasal10Ps[i].parentNode) {
        pasal10Ps[i].parentNode.removeChild(pasal10Ps[i]);
      }
      break;
    }
  }

  // -----------------------------------------------------------------------------------
  // 9.8. PASAL 11 AYAT 1: HAPUS PARAGRAF SPASI TEMPLATE DI BAWAH AYAT 1
  // Template punya satu paragraf berisi satu spasi antara akhir ayat 1
  // ("...sebagian, kecuali dengan persetujuan para pesero lainnya;") dan
  // awal ayat 2 ("Demikian pula mengenai penerimaan persero baru...")
  // sehingga muncul baris kosong sebelum ayat 2. Dihapus di sini (bukan
  // dengan mengedit file template biner) supaya perbaikan ikut dalam commit kode.
  // -----------------------------------------------------------------------------------
  const pasal11Ps = getElements(body, "p");
  for (let i = 1; i < pasal11Ps.length; i++) {
    const prevText = getTextContent(pasal11Ps[i - 1]);
    const nextText = i + 1 < pasal11Ps.length ? getTextContent(pasal11Ps[i + 1]) : "";
    if (
      getTextContent(pasal11Ps[i]).trim() === "" &&
      prevText.includes("sebagian, kecuali dengan persetujuan para pesero lainnya") &&
      nextText.includes("Demikian pula mengenai penerimaan persero baru")
    ) {
      if (pasal11Ps[i].parentNode) {
        pasal11Ps[i].parentNode.removeChild(pasal11Ps[i]);
      }
      break;
    }
  }

  // -----------------------------------------------------------------------------------
  // 9.9. PENUTUP (DEMIKIAN AKTA INI): HAPUS ENTER KOSONG DI BAGIAN PENUTUP
  // Template punya dua paragraf kosong berurutan antara
  // "Untuk sementara berada di Kabupaten Bandung Barat;" dan
  // "Keduanya pegawai Kantor Notaris, sebagai saksi-saksi." sehingga muncul
  // celah kosong di tengah teks penutup, plus dua paragraf kosong di akhir
  // dokumen setelah nama Notaris. Dihapus di sini (bukan dengan mengedit
  // file template biner) supaya perbaikan ikut dalam commit kode.
  // CATATAN: tiga paragraf kosong antara "Notaris di Kabupaten Bandung
  // Barat ;" dan nama Notaris SENGAJA dipertahankan sebagai ruang tanda
  // tangan Notaris.
  // -----------------------------------------------------------------------------------
  // 1. Hapus paragraf kosong sebelum "Keduanya pegawai Kantor Notaris"
  const penutupPs = getElements(body, "p");
  const idxKeduanya = penutupPs.findIndex((p) =>
    getTextContent(p).includes("Keduanya pegawai Kantor Notaris")
  );
  if (idxKeduanya !== -1) {
    for (let i = idxKeduanya - 1; i >= 0; i--) {
      if (getTextContent(penutupPs[i]).trim() === "") {
        if (penutupPs[i].parentNode) penutupPs[i].parentNode.removeChild(penutupPs[i]);
      } else {
        break;
      }
    }
  }
  // 2. Hapus paragraf kosong di akhir dokumen (setelah paragraf berisi terakhir)
  const penutupPs2 = getElements(body, "p");
  let lastNonEmpty = -1;
  penutupPs2.forEach((p, i) => {
    if (getTextContent(p).trim() !== "") lastNonEmpty = i;
  });
  for (let i = penutupPs2.length - 1; i > lastNonEmpty; i--) {
    if (penutupPs2[i].parentNode) penutupPs2[i].parentNode.removeChild(penutupPs2[i]);
  }

  // -----------------------------------------------------------------------------------
  // 10. PRE-OUTPUT XML VALIDATION AUDIT
  // -----------------------------------------------------------------------------------
  const finalPs = getElements(body, "p");
  if (finalPs.length < 50) {
    throw new Error("Validasi XML gagal: jumlah paragraf terlalu sedikit");
  }

  // Verify Saksi & Notaris preservation
  const hasSaksiNendi = finalPs.some((p) => getTextContent(p).includes("Nendi Suhendi"));
  const hasNotarisNukantini = finalPs.some((p) =>
    getTextContent(p).includes("NUKANTINI PUTRI PARINCHA")
  );
  if (!hasSaksiNendi || !hasNotarisNukantini) {
    throw new Error(
      "Validasi XML gagal: data Saksi atau Notaris statis template tidak boleh hilang"
    );
  }

  // 11. Serialize and output DOCX
  const serializer = new XMLSerializer();
  let finalXml = serializer.serializeToString(xmlDoc);
  if (!finalXml.startsWith("<?xml")) {
    finalXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + finalXml;
  }

  zip.file("word/document.xml", finalXml);

  const blob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });

  const safeName = `CV_${cleanName}`.replace(/\s+/g, "_");
  const fileName = `Akta_Pendirian_${safeName}.docx`;

  if (returnBlob) {
    return { filename: fileName, blob };
  }

  saveAs(blob, fileName);
};
