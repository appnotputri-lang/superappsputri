import { CompanyData } from "../../types";
import { buildAmendmentDeedBlocks } from "./sections/history/amendmentDeeds";
import { addPersonIdentificationBlocks } from "./sections/personIdentification";
import {
  formatNumber,
  formatMoney,
  toTitleCase,
  formatPersonDetails,
  formatDateStr,
  checkIsBadanHukum,
  getDayName,
  dateToWords,
  formatDateRupst,
  terbilang,
  terbilangRupiah,
  formatCompanyName,
  formatCompanyEstablishment,
  formatCompanyEstablishmentOnly,
  formatAmendmentDeedSingle,
} from "./formatter";
import { INDENT } from "./docx-renderer/constants/indent";

// Helper for formatting blocks for DOCX
export type Block =
  | { type: "p"; runs: { text: string; bold?: boolean; underline?: boolean; italic?: boolean; color?: string }[]; align?: "center" | "right-center" | "justified"; indentLeft?: number; indentHanging?: number; spaceAfter?: boolean }
  | { type: "list"; bullet: string; runs: { text: string; bold?: boolean; underline?: boolean; italic?: boolean; color?: string }[]; indentLeft: number; indentHanging: number; ref?: string }
  | { type: "numbered"; num: string | number; runs: { text: string; bold?: boolean; underline?: boolean; italic?: boolean; color?: string }[]; indentLeft: number; indentHanging: number; ref?: string }
  | { type: "br" }
  | { type: "pageBreak" }
  | { type: "signatures"; shareholders: { id: string; name: string }[] };

function getDeedSkText(deed: any): string {
  if (deed.skSpDocuments && deed.skSpDocuments.length > 0) {
    const sks = deed.skSpDocuments.filter((d: any) => d.type === "SK" || d.type === "SK_PENDIRIAN" || d.type === "SK_PERUBAHAN");
    const sps = deed.skSpDocuments.filter((d: any) => d.type !== "SK" && d.type !== "SK_PENDIRIAN" && d.type !== "SK_PERUBAHAN");

    const skParts: string[] = [];
    sks.forEach((sk: any) => {
      skParts.push(
        `telah mendapat pengesahan dari Menteri Hukum dan Hak Asasi Manusia Republik Indonesia tertanggal ${formatDateRupst(sk.date)}, Nomor ${sk.number}`
      );
    });

    const spParts: string[] = [];
    if (sps.length > 0) {
      const spDescParts = sps.map((sp: any) => {
        if (sp.type === "SP_DATA_PERSEROAN")
          return `Surat Penerimaan Pemberitahuan Perubahan Data Perseroan Nomor ${sp.number}`;
        if (sp.type === "SP_ANGGARAN_DASAR")
          return `Surat Penerimaan Pemberitahuan Perubahan Anggaran Dasar Nomor ${sp.number}`;
        return `Surat Penerimaan Pemberitahuan Nomor ${sp.number}`;
      });

      const spDates = Array.from(new Set(sps.map((s: any) => s.date)));
      let spDateText = "";
      if (spDates.length === 1) {
        spDateText = ` tertanggal ${formatDateRupst(spDates[0] as string)}`;
      } else {
        spDateText = ` masing-masing tertanggal sebagaimana tercantum dalam surat tersebut`;
      }

      spParts.push(
        `Pemberitahuannya telah diterima dan dicatat dalam Sistem Administrasi Badan Hukum Kementerian Hukum Republik Indonesia berdasarkan ${spDescParts.join(" dan ")}${spDateText}`
      );
    }

    return [...skParts, ...spParts].join(" dan ");
  } else {
    if (!deed.skNumber) return "";
    return `telah mendapat pengesahan berdasarkan Surat Keputusan Nomor ${deed.skNumber} tanggal ${formatDateRupst(deed.skDate)}`;
  }
}

export function generateSirkulerLaporanBlocks(data: CompanyData): Block[] {
  const blocks: Block[] = [];

  const companyNameText = data.companyName || "";
  const finalCompanyName = formatCompanyName(companyNameText, data.clientType) || "PT ............................";
  const rawDomicile = data.domicile || data.oldDomicile || (data as any).kedudukanPT || (data as any).kotaKedudukan || (data as any).city || data.newAddress?.city || data.oldAddress?.city || "";
  const isCityOrRegency = rawDomicile.toLowerCase().startsWith("kota") || rawDomicile.toLowerCase().startsWith("kabupaten");
  const domicile = rawDomicile
    ? (isCityOrRegency ? toTitleCase(rawDomicile) : `Kota ${toTitleCase(rawDomicile)}`)
    : "Kota ............................";

  const rawShareholders = (data.shareholders || []).filter(s => (Number(s.sharesOwned) || 0) > 0);
  const rawFinal = (data.finalShareholders || []).filter(s => (Number(s.sharesOwned) || 0) > 0);
  const fallbackShareholders = rawFinal.length > 0 ? rawFinal : rawShareholders;
  const shareholders = rawShareholders.length > 0 ? rawShareholders : fallbackShareholders;

  const fiscalYear = data.rupstFiscalYear || data.fiscalYear || "2025";
  const resolvedHari = data.slHari || (data.signingDate ? getDayName(data.signingDate) : "..............");
  const resolvedTanggalHuruf = data.slTanggalHuruf || (data.signingDate ? dateToWords(data.signingDate) : "............................");
  const calculatedTotalShares = (shareholders || []).reduce((sum, sh) => sum + (sh.sharesOwned || 0), 0);
  const resolvedTotalShares = data.originalTotalShares || data.totalShares || calculatedTotalShares;
  const resolvedTotalRp = resolvedTotalShares * (data.originalSharePrice || 100000);

  const getSalutationPrefix = (name: string): string => {
    const cleanName = name.trim().toUpperCase();
    const found = [
      ...(data.shareholders || []),
      ...(data.finalShareholders || [])
    ].find(s => s.name.trim().toUpperCase() === cleanName);
    
    if (found && found.salutation) {
      const s = found.salutation;
      if (s === 'Tuan') return 'Tuan ';
      if (s === 'Nyonya') return 'Nyonya ';
      if (s === 'Nona') return 'Nyonya '; 
      if (s === 'Sdr') return 'Tuan ';
      if (s === 'Sdri') return 'Nyonya ';
      return '';
    }
    return '';
  };

  const formatPercentageIndo = (pct: number): string => {
    return pct.toFixed(4).replace(/\.?0+$/, '').replace('.', ',');
  };

  const terbilangPersen = (pct: number): string => {
    const pctStr = pct.toFixed(2).replace(/\.?0+$/, '');
    if (!pctStr.includes('.')) {
      return `${terbilang(pct)} persen`;
    }
    const parts = pctStr.split('.');
    const integerPart = parseInt(parts[0], 10);
    const decimalStr = parts[1];
    const digitWords = ["nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan"];
    const decimalWords = decimalStr.split('').map(d => digitWords[parseInt(d, 10)]).join(' ');
    return `${terbilang(integerPart)} koma ${decimalWords} persen`;
  };

  // Title
  blocks.push(
    { type: "p", align: "center", runs: [{ text: "KEPUTUSAN PARA PEMEGANG SAHAM", bold: true }] },
    { type: "p", align: "center", runs: [{ text: finalCompanyName, bold: true }] },
    { type: "br" }
  );

  const companyEstStr = formatCompanyEstablishmentOnly(data, false, true);
  const hasAmendments = data.amendmentDeeds && data.amendmentDeeds.length > 0;
  const isSingleAmendment = data.amendmentDeeds && data.amendmentDeeds.length === 1;

  blocks.push(
    {
      type: "p", runs: [
        { text: "Kami yang bertandatangan dibawah ini, para Pemegang Saham " },
        { text: finalCompanyName },
        { text: `, berkedudukan di ${domicile}${companyEstStr}${
          hasAmendments
            ? (isSingleAmendment
                ? ", dan telah mengalami perubahan berdasarkan akta sebagai berikut :"
                : ", dan telah mengalami beberapa kali perubahan berdasarkan akta-akta sebagai berikut :")
            : "."
        }` }
      ]
    }
  );

  if (hasAmendments) {
    data.amendmentDeeds!.forEach((deed) => {
      blocks.push({
        type: "list",
        bullet: "-",
        ref: "sirkuler-amendment",
        indentLeft: INDENT.AMENDMENT_LIST,
        indentHanging: INDENT.AMENDMENT_LIST_HANGING,
        runs: [{ text: formatAmendmentDeedSingle(deed, false) }]
      });
    });
  }

  blocks.push(
    {
      type: "p", runs: [
        { text: `untuk selanjutnya disebut ("Perseroan"), terdiri dari:` }
      ]
    }
  );

  interface Representation {
    sharesOwned: number;
    shareholder: any;
    proxyData: any;
  }
  interface PhysicalAttendee {
    type: 'PERSON' | 'ENTITY_DIRECT';
    name: string;
    salutation: string;
    sourceObj: any;
    ownShares: { sharesOwned: number; shareholder: any } | null;
    management: { position: string } | null;
    representations: Representation[];
  }

  const attendees: PhysicalAttendee[] = [];

  shareholders.forEach(sh => {
    if (sh.isProxy && sh.proxyData) {
      const pxName = (sh.proxyData.name || "").trim();
      let att = attendees.find(a => a.name.toUpperCase() === pxName.toUpperCase());
      if (!att) {
        att = {
          type: 'PERSON',
          name: pxName,
          salutation: sh.proxyData.salutation || "Tuan",
          sourceObj: sh.proxyData,
          ownShares: null,
          management: null,
          representations: []
        };
        attendees.push(att);
      }
      att.representations.push({
        sharesOwned: sh.sharesOwned || 0,
        shareholder: sh,
        proxyData: sh.proxyData
      });
    } else {
      const shName = (sh.name || "").trim();
      if (checkIsBadanHukum(sh)) {
        const repName = (
          sh.guardianName || 
          (sh as any).representativeName || 
          (sh as any).wakilName || 
          (sh as any).repName || 
          (sh.isProxy && sh.proxyData?.name) || 
          ""
        ).trim();
        if (repName) {
          const repSalutation = (
            sh.guardianSalutation || 
            (sh as any).representativeSalutation || 
            (sh as any).wakilSalutation || 
            (sh.isProxy && sh.proxyData?.salutation) || 
            "Tuan"
          );
          const repPerson = {
            id: sh.representativeId || (sh as any).guardianId || crypto.randomUUID(),
            name: repName,
            salutation: repSalutation,
            nik: sh.guardianNik || (sh as any).representativeNik || sh.proxyData?.nik || "",
            birthCity: sh.guardianBirthCity || (sh as any).representativeBirthCity || sh.proxyData?.birthCity || "",
            birthDate: sh.guardianBirthDate || (sh as any).representativeBirthDate || sh.proxyData?.birthDate || "",
            occupation: sh.guardianOccupation || (sh as any).representativeOccupation || sh.proxyData?.occupation || "",
            address: sh.guardianAddress || (sh as any).representativeAddress || sh.proxyData?.address,
            nationality: sh.guardianNationality || (sh as any).representativeNationality || "WNI",
            nationalityType: sh.guardianNationalityType || (sh as any).representativeNationalityType || "WNI",
            passportNumber: sh.guardianPassportNumber || (sh as any).representativePassportNumber || "",
            kitasNumber: sh.guardianKitasNumber || (sh as any).representativeKitasNumber || ""
          };

          let att = attendees.find(a => a.name.toUpperCase() === repName.toUpperCase());
          if (!att) {
            att = {
              type: 'PERSON',
              name: repName,
              salutation: repSalutation,
              sourceObj: repPerson,
              ownShares: null,
              management: null,
              representations: []
            };
            attendees.push(att);
          }
          att.representations.push({
            sharesOwned: sh.sharesOwned || 0,
            shareholder: sh,
            proxyData: {
              representationType: (sh as any).representativePosition === 'Kuasa Direksi'
                ? 'KUASA_DIREKSI'
                : (sh.proxyData?.representationType || (sh as any).representationType || 'DIREKTUR_PT_LAIN'),
              position: (sh as any).representativePosition || sh.proxyData?.position || sh.proxyData?.occupation || "Direktur",
              proxyDeedDate: (sh as any).proxyDeedDate || sh.proxyData?.proxyDeedDate || "",
              ...repPerson
            }
          });
        } else {
          attendees.push({
            type: 'ENTITY_DIRECT',
            name: shName,
            salutation: '',
            sourceObj: sh,
            ownShares: (sh.sharesOwned || 0) > 0 ? {
              sharesOwned: sh.sharesOwned || 0,
              shareholder: sh
            } : null,
            management: sh.isManagement ? { position: sh.managementPosition || "Direktur" } : null,
            representations: []
          });
        }
      } else {
        let att = attendees.find(a => a.name.toUpperCase() === shName.toUpperCase());
        if (!att) {
          att = {
            type: 'PERSON',
            name: shName,
            salutation: sh.salutation || "Tuan",
            sourceObj: sh,
            ownShares: (sh.sharesOwned || 0) > 0 ? {
              sharesOwned: sh.sharesOwned || 0,
              shareholder: sh
            } : null,
            management: sh.isManagement ? { position: sh.managementPosition || "Direktur" } : null,
            representations: []
          };
          attendees.push(att);
        } else {
          if ((sh.sharesOwned || 0) > 0) {
            att.ownShares = {
              sharesOwned: sh.sharesOwned || 0,
              shareholder: sh
            };
          }
        }
      }
    }
  });

  attendees.forEach(att => {
    att.management = null;
  });

  const getCleanDisplayName = (name: string): string => {
    let clean = name.toUpperCase().trim();
    const cleanPrefixRegex = /^(TUAN|NYONYA|NONA|NY\.?|TN\.?|IBU|BAPAK|SDR\.?|SDRI\.?|NYONYA|TUAN)\s+/i;
    while (cleanPrefixRegex.test(clean)) {
      clean = clean.replace(cleanPrefixRegex, "").trim();
    }
    return clean;
  };

  const getDisplayNameForDocx = (person: any) => {
    let name = (person.name || "................").toUpperCase();
    while (/^(PT\b\.?|PERSEROAN\s+TERBATAS\b)\s*/i.test(name)) {
      name = name.replace(/^(PT\b\.?|PERSEROAN\s+TERBATAS\b)\s*/i, "").trim();
    }
    return getCleanDisplayName(name);
  };

  const finalAttendees = attendees.filter(att =>
    (att.ownShares && (Number(att.ownShares.sharesOwned) || 0) > 0) ||
    (att.representations && att.representations.some(r => (Number(r.sharesOwned) || 0) > 0))
  );

  finalAttendees.forEach((att, index) => {
    const isBadanHukum = att.type === 'ENTITY_DIRECT';
    
    let details = "";
    if (isBadanHukum) {
      details = formatPersonDetails(att.sourceObj, "", "", false, false, true);
    } else {
      const tglAngka = att.sourceObj.birthDate ? formatDateStr(att.sourceObj.birthDate) : "................";
      details = formatPersonDetails(att.sourceObj, tglAngka, "", false, false, true);
    }

    const displayName = getCleanDisplayName(att.name);

    blocks.push({
      type: "numbered",
      num: `${index + 1}.`,
      ref: "sirkuler-numbered-attendee",
      indentLeft: INDENT.NUMBERED_MAIN,
      indentHanging: INDENT.NUMBERED_MAIN_HANGING,
      runs: [
        { text: isBadanHukum ? "" : `${att.salutation} ` },
        { text: displayName, bold: true },
        { text: details + ";" }
      ]
    });

    const totalSub = (att.ownShares ? 1 : 0) + att.representations.length;

    if (totalSub === 1) {
      if (att.ownShares) {
        const parValue = data.originalSharePrice || 100000;
        const currentShares = att.ownShares.sharesOwned || 0;
        const currentValue = currentShares * parValue;
        blocks.push({
          type: "list",
          bullet: "-",
          ref: "sirkuler-bullet",
          indentLeft: INDENT.BULLET_LEVEL_2,
          indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
          runs: [
            { text: "Selaku pemilik dan pemegang saham sebanyak " },
            { text: formatNumber(currentShares), bold: true },
            { text: " lembar saham atau senilai " },
            { text: `Rp. ${formatNumber(currentValue)},-`, bold: true },
            { text: "." }
          ]
        });
      } else {
        const r = att.representations[0];
        const isDirector = r.proxyData.representationType === 'DIREKTUR_PT_LAIN' || r.proxyData.representationType === 'KUASA_DIREKSI';
        const posName = r.proxyData.position || r.proxyData.occupation || (r.shareholder as any).representativePosition || (r.proxyData.representationType === 'KUASA_DIREKSI' ? 'Kuasa Direksi' : 'Direktur');
        const parValue = data.originalSharePrice || 100000;
        const currentShares = r.sharesOwned || 0;
        const currentValue = currentShares * parValue;

        if (isDirector) {
          const isAsing = r.shareholder.isForeign || r.shareholder.nationalityType === "WNA";
          const isKoperasiOrYayasanOrCV = /^(KOPERASI|YAYASAN|CV\b)/i.test(r.shareholder.name || "");
          
          let entityPrefix = "PT ";
          if (isAsing || isKoperasiOrYayasanOrCV) {
            entityPrefix = "";
          }
          const repName = `${entityPrefix}${getDisplayNameForDocx(r.shareholder)}`;
          const hasDeeds = checkIsBadanHukum(r.shareholder) && r.shareholder.amendmentDeeds && r.shareholder.amendmentDeeds.length > 0;

          if (!hasDeeds) {
            const shDetails = formatPersonDetails(r.shareholder, "", "", false, true, true);
            blocks.push({
              type: "list",
              bullet: "-",
              ref: "sirkuler-bullet",
              indentLeft: INDENT.BULLET_LEVEL_2,
              indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
              runs: [
                { text: `selaku ${posName} dari ` },
                { text: repName, bold: true },
                { text: shDetails },
                { text: ", Selaku pemilik dan pemegang saham sebanyak " },
                { text: formatNumber(currentShares), bold: true },
                { text: " lembar saham atau senilai " },
                { text: `Rp. ${formatNumber(currentValue)},-`, bold: true },
                { text: "." }
              ]
            });
          } else {
            const shDetails = formatPersonDetails({ ...r.shareholder, amendmentDeeds: [] }, "", "", false, true, true);
            const transition = r.shareholder.amendmentDeeds!.length === 1
              ? ", dan telah mengalami perubahan berdasarkan akta sebagai berikut :"
              : ", dan telah mengalami beberapa kali perubahan berdasarkan akta-akta sebagai berikut :";

            blocks.push({
              type: "list",
              bullet: "-",
              ref: "sirkuler-bullet",
              indentLeft: INDENT.BULLET_LEVEL_2,
              indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
              runs: [
                { text: `selaku ${posName} dari ` },
                { text: repName, bold: true },
                { text: shDetails + transition }
              ]
            });

            r.shareholder.amendmentDeeds!.forEach((deed: any, deedIdx: number) => {
              const isLastDeed = deedIdx === r.shareholder.amendmentDeeds!.length - 1;
              const deedText = formatAmendmentDeedSingle(deed, false);
              if (isLastDeed) {
                blocks.push({
                  type: "list",
                  bullet: "-",
                  ref: "sirkuler-bullet",
                  indentLeft: INDENT.BULLET_LEVEL_3,
                  indentHanging: INDENT.BULLET_LEVEL_3_HANGING,
                  runs: [
                    { text: deedText },
                    { text: ", yang dalam hal ini selaku pemilik dan pemegang saham sebanyak " },
                    { text: formatNumber(currentShares), bold: true },
                    { text: " lembar saham atau senilai " },
                    { text: `Rp. ${formatNumber(currentValue)},-`, bold: true },
                    { text: "." }
                  ]
                });
              } else {
                blocks.push({
                  type: "list",
                  bullet: "-",
                  ref: "sirkuler-bullet",
                  indentLeft: INDENT.BULLET_LEVEL_3,
                  indentHanging: INDENT.BULLET_LEVEL_3_HANGING,
                  runs: [{ text: deedText + ";" }]
                });
              }
            });
          }
        } else {
          const proxyDate = r.proxyData.proxyDeedDate ? formatDateRupst(r.proxyData.proxyDeedDate) : "__________";
          const repText = `Selaku kuasa dari ${r.shareholder.salutation || "Tuan"} ${getDisplayNameForDocx(r.shareholder)}${formatPersonDetails(r.shareholder, "", "", false, false, true)} berdasarkan surat kuasa tertanggal ${proxyDate}`;
          blocks.push({
            type: "list",
            bullet: "-",
            ref: "sirkuler-bullet",
            indentLeft: INDENT.BULLET_LEVEL_2,
            indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
            runs: [
              { text: `${repText}, yang dalam hal ini selaku pemilik dan pemegang ` },
              { text: formatNumber(currentShares), bold: true },
              { text: " lembar saham atau senilai " },
              { text: `Rp. ${formatNumber(currentValue)},-`, bold: true },
              { text: "." }
            ]
          });
        }
      }
    } else if (totalSub > 1) {
      if (att.ownShares) {
        const parValue = data.originalSharePrice || 100000;
        const currentShares = att.ownShares.sharesOwned || 0;
        const currentValue = currentShares * parValue;

        blocks.push({
          type: "list",
          bullet: "-",
          ref: "sirkuler-bullet",
          indentLeft: INDENT.BULLET_LEVEL_2,
          indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
          runs: [
            { text: "Selaku pemilik dan pemegang saham sebanyak " },
            { text: formatNumber(currentShares), bold: true },
            { text: " lembar saham atau senilai " },
            { text: `Rp. ${formatNumber(currentValue)},-`, bold: true },
            { text: ";" }
          ]
        });
      }

      att.representations.forEach((r, rIdx) => {
        const isDirector = r.proxyData.representationType === 'DIREKTUR_PT_LAIN' || r.proxyData.representationType === 'KUASA_DIREKSI';
        const posName = r.proxyData.position || r.proxyData.occupation || (r.shareholder as any).representativePosition || (r.proxyData.representationType === 'KUASA_DIREKSI' ? 'Kuasa Direksi' : 'Direktur');
        const parValue = data.originalSharePrice || 100000;
        const currentShares = r.sharesOwned || 0;
        const currentValue = currentShares * parValue;
        const isLastRepresentation = rIdx === att.representations.length - 1;
        const endingPunctuation = isLastRepresentation ? "." : ";";

        if (isDirector) {
          const isAsing = r.shareholder.isForeign || r.shareholder.nationalityType === "WNA";
          const isKoperasiOrYayasanOrCV = /^(KOPERASI|YAYASAN|CV\b)/i.test(r.shareholder.name || "");
          
          let entityPrefix = "PT ";
          if (isAsing || isKoperasiOrYayasanOrCV) {
            entityPrefix = "";
          }
          const repName = `${entityPrefix}${getDisplayNameForDocx(r.shareholder)}`;
          const hasDeeds = checkIsBadanHukum(r.shareholder) && r.shareholder.amendmentDeeds && r.shareholder.amendmentDeeds.length > 0;

          if (!hasDeeds) {
            const shDetails = formatPersonDetails(r.shareholder, "", "", false, true, true);
            blocks.push({
              type: "list",
              bullet: "-",
              ref: "sirkuler-bullet",
              indentLeft: INDENT.BULLET_LEVEL_2,
              indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
              runs: [
                { text: `selaku ${posName} dari ` },
                { text: repName, bold: true },
                { text: shDetails },
                { text: ", Selaku pemilik dan pemegang saham sebanyak " },
                { text: formatNumber(currentShares), bold: true },
                { text: " lembar saham atau senilai " },
                { text: `Rp. ${formatNumber(currentValue)},-`, bold: true },
                { text: endingPunctuation }
              ]
            });
          } else {
            const shDetails = formatPersonDetails({ ...r.shareholder, amendmentDeeds: [] }, "", "", false, true, true);
            const transition = r.shareholder.amendmentDeeds!.length === 1
              ? ", dan telah mengalami perubahan berdasarkan akta sebagai berikut :"
              : ", dan telah mengalami beberapa kali perubahan berdasarkan akta-akta sebagai berikut :";

            blocks.push({
              type: "list",
              bullet: "-",
              ref: "sirkuler-bullet",
              indentLeft: INDENT.BULLET_LEVEL_2,
              indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
              runs: [
                { text: `selaku ${posName} dari ` },
                { text: repName, bold: true },
                { text: shDetails + transition }
              ]
            });

            r.shareholder.amendmentDeeds!.forEach((deed: any, deedIdx: number) => {
              const isLastDeed = deedIdx === r.shareholder.amendmentDeeds!.length - 1;
              const deedText = formatAmendmentDeedSingle(deed, false);
              if (isLastDeed) {
                blocks.push({
                  type: "list",
                  bullet: "-",
                  ref: "sirkuler-bullet",
                  indentLeft: INDENT.BULLET_LEVEL_3,
                  indentHanging: INDENT.BULLET_LEVEL_3_HANGING,
                  runs: [
                    { text: deedText },
                    { text: ", yang dalam hal ini selaku pemilik dan pemegang saham sebanyak " },
                    { text: formatNumber(currentShares), bold: true },
                    { text: " lembar saham atau senilai " },
                    { text: `Rp. ${formatNumber(currentValue)},-`, bold: true },
                    { text: endingPunctuation }
                  ]
                });
              } else {
                blocks.push({
                  type: "list",
                  bullet: "-",
                  ref: "sirkuler-bullet",
                  indentLeft: INDENT.BULLET_LEVEL_3,
                  indentHanging: INDENT.BULLET_LEVEL_3_HANGING,
                  runs: [{ text: deedText + ";" }]
                });
              }
            });
          }
        } else {
          const proxyDate = r.proxyData.proxyDeedDate ? formatDateRupst(r.proxyData.proxyDeedDate) : "__________";
          const repText = `Selaku kuasa dari ${r.shareholder.salutation || "Tuan"} ${getDisplayNameForDocx(r.shareholder)}${formatPersonDetails(r.shareholder, "", "", false, false, true)} berdasarkan surat kuasa tertanggal ${proxyDate}`;
          blocks.push({
            type: "list",
            bullet: "-",
            ref: "sirkuler-bullet",
            indentLeft: INDENT.BULLET_LEVEL_2,
            indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
            runs: [
              { text: `${repText}, yang dalam hal ini selaku pemilik dan pemegang ` },
              { text: formatNumber(currentShares), bold: true },
              { text: " lembar saham atau senilai " },
              { text: `Rp. ${formatNumber(currentValue)},-`, bold: true },
              { text: endingPunctuation }
            ]
          });
        }
      });
    }
  });

  // TOTAL SAHAM
  blocks.push(
    {
      type: "p",
      indentLeft: INDENT.PARAGRAPH_INDENT,
      runs: [
        { text: `Bahwa dari semua saham yang telah dikeluarkan, ditempatkan dan disetor tersebut di atas, yaitu sebanyak ` },
        { text: `${formatNumber(resolvedTotalShares)}`, bold: true },
        { text: ` lembar saham atau senilai ` },
        { text: `Rp. ${formatNumber(resolvedTotalRp)},-`, bold: true },
        { text: `.` }
      ]
    },
    {
      type: "list",
      bullet: "-",
      ref: "sirkuler-bullet",
      indentLeft: INDENT.BULLET_LEVEL_1,
      indentHanging: INDENT.BULLET_LEVEL_1_HANGING,
      runs: [{ text: "Untuk selanjutnya secara bersama-sama disebut sebagai \"Para Pemegang Saham\"" }]
    }
  );

  // STATEMENT
  blocks.push(
    {
      type: "p",
      runs: [
        { text: "DENGAN INI MENYATAKAN", bold: true },
        { text: ", bahwa Para Pemegang Saham telah mengetahui mengenai :" }
      ]
    },
    {
      type: "numbered",
      num: "1.",
      ref: "sirkuler-numbered-statement",
      indentLeft: INDENT.NUMBERED_STATEMENT,
      indentHanging: INDENT.NUMBERED_STATEMENT_HANGING,
      runs: [{ text: `Bahwa sampai saat ini jumlah saham yang telah ditempatkan dan disetor penuh dalam perseroan sebanyak ${formatNumber(resolvedTotalShares)} lembar saham;` }]
    },
    {
      type: "numbered",
      num: "2.",
      ref: "sirkuler-numbered-statement",
      indentLeft: INDENT.NUMBERED_STATEMENT,
      indentHanging: INDENT.NUMBERED_STATEMENT_HANGING,
      runs: [{ text: `Bahwa sesuai dengan ketentuan Pasal 91 Undang-Undang No. 40 Tahun 2007 tentang Perseroan Terbatas, pemegang saham dapat mengambil keputusan yang mengikat di luar Rapat Umum Pemegang Saham dengan syarat semua pemegang saham dengan hak suara menyetujui secara tertulis dengan menandatangani usul yang bersangkutan;` }]
    },
    {
      type: "numbered",
      num: "3.",
      ref: "sirkuler-numbered-statement",
      indentLeft: INDENT.NUMBERED_STATEMENT,
      indentHanging: INDENT.NUMBERED_STATEMENT_HANGING,
      runs: [{ text: `Bahwa maksud dari Keputusan Sirkuler Para Pemegang Saham ini adalah untuk menyetujui hal-hal sebagaimana diuraikan di bawah ini:` }]
    },
    {
      type: "numbered",
      num: "a.",
      ref: "sirkuler-numbered-alpha-statement",
      indentLeft: INDENT.ALPHA_BULLET,
      indentHanging: INDENT.ALPHA_BULLET_HANGING,
      runs: [{ text: `Persetujuan Laporan Tahunan Perseroan Tahun Buku ${fiscalYear};` }]
    },
    {
      type: "numbered",
      num: "b.",
      ref: "sirkuler-numbered-alpha-statement",
      indentLeft: INDENT.ALPHA_BULLET,
      indentHanging: INDENT.ALPHA_BULLET_HANGING,
      runs: [{ text: `Pengesahan Laporan Keuangan Perseroan Tahun Buku ${fiscalYear};` }]
    },
    {
      type: "numbered",
      num: "c.",
      ref: "sirkuler-numbered-alpha-statement",
      indentLeft: INDENT.ALPHA_BULLET,
      indentHanging: INDENT.ALPHA_BULLET_HANGING,
      runs: [{ text: "Penetapan penggunaan laba bersih Perseroan;" }]
    },
    {
      type: "numbered",
      num: "d.",
      ref: "sirkuler-numbered-alpha-statement",
      indentLeft: INDENT.ALPHA_BULLET,
      indentHanging: INDENT.ALPHA_BULLET_HANGING,
      runs: [{ text: "Pemberian pelunasan dan pembebasan tanggung jawab sepenuhnya (acquit et de charge) kepada Direksi dan Komisaris;" }]
    }
  );

  // OLEH KARENA ITU
  blocks.push(
    {
      type: "p",
      runs: [
        { text: "OLEH KARENA ITU", bold: true },
        { text: ", para pemegang saham secara bersama-sama setuju dan memutuskan hal-hal sebagai berikut:" }
      ]
    }
  );

  let currentDecisionIdx = 1;

  // 1. AUDIT STATUS
  if (data.rupstIsAudited === true) {
    const alasanAuditOptions = [];
    if (data.rupstAlasanAuditA !== false) alasanAuditOptions.push("Kegiatan Usaha Perseroan menghimpun dan/atau mengelola dana masyarakat");
    if (data.rupstAlasanAuditB !== false) alasanAuditOptions.push("Perseroan menerbitkan surat pengakuan utang kepada masyarakat");
    if (data.rupstAlasanAuditC !== false) alasanAuditOptions.push("Perseroan merupakan Perseroan Terbuka (Tbk)");
    if (data.rupstAlasanAuditD !== false) alasanAuditOptions.push("Perseroan merupakan Persero");
    if (data.rupstAlasanAuditE !== false) alasanAuditOptions.push("Aset dan/atau jumlah peredaran usaha lebih dari 50 Milyar");
    if (data.rupstAlasanAuditF !== false) alasanAuditOptions.push("diwajibkan oleh peraturan perundang-undangan");

    if (alasanAuditOptions.length === 0) {
      alasanAuditOptions.push("Aset dan/atau jumlah peredaran usaha lebih dari 50 Milyar");
    }

    if (alasanAuditOptions.length === 1) {
      blocks.push({
        type: "numbered",
        num: `${currentDecisionIdx}.`,
        ref: "sirkuler-numbered-decision",
        indentLeft: INDENT.NUMBERED_MAIN,
        indentHanging: INDENT.NUMBERED_MAIN_HANGING,
        runs: [{ text: `Menyetujui Pernyataan Direksi dan Komisaris serta Para Pemegang Saham Perseroan ${finalCompanyName} yang menyatakan bahwa status perseroan ini merupakan PT Tertutup yang Laporan Keuangannya Memenuhi Ketentuan Wajib Audit oleh Akuntan Publik dengan alasan ${alasanAuditOptions[0]}.` }]
      });
    } else {
      blocks.push({
        type: "numbered",
        num: `${currentDecisionIdx}.`,
        ref: "sirkuler-numbered-decision",
        indentLeft: INDENT.NUMBERED_MAIN,
        indentHanging: INDENT.NUMBERED_MAIN_HANGING,
        runs: [{ text: `Menyetujui Pernyataan Direksi dan Komisaris serta Para Pemegang Saham Perseroan ${finalCompanyName} yang menyatakan bahwa status perseroan ini merupakan PT Tertutup yang Laporan Keuangannya Memenuhi Ketentuan Wajib Audit oleh Akuntan Publik dengan alasan :` }]
      });

      alasanAuditOptions.forEach((reason, index) => {
        const isLast = index === alasanAuditOptions.length - 1;
        const isSecondLast = index === alasanAuditOptions.length - 2;
        let suffix = ";";
        if (isLast) suffix = ".";
        else if (isSecondLast) suffix = ", atau";

        blocks.push({
          type: "list",
          bullet: String.fromCharCode(97 + index) + ".",
          ref: "sirkuler-numbered-alpha-decision",
          indentLeft: INDENT.ALPHA_BULLET,
          indentHanging: INDENT.ALPHA_BULLET_HANGING,
          runs: [{ text: `${reason}${suffix}` }]
        });
      });
    }
    currentDecisionIdx++;
  } else if (data.rupstIsAudited === false) {
    const alasanAuditOptions = [];
    if (data.rupstAlasanAuditA !== false) alasanAuditOptions.push("Kegiatan Usaha Perseroan tidak menghimpun dan/atau mengelola dana masyarakat");
    if (data.rupstAlasanAuditB !== false) alasanAuditOptions.push("Perseroan tidak menerbitkan surat pengakuan utang kepada masyarakat");
    if (data.rupstAlasanAuditC !== false) alasanAuditOptions.push("Perseroan tidak merupakan Perseroan Terbuka (Tbk)");
    if (data.rupstAlasanAuditD !== false) alasanAuditOptions.push("Perseroan tidak merupakan Persero");
    if (data.rupstAlasanAuditE !== false) alasanAuditOptions.push("Aset dan/atau jumlah peredaran usaha tidak lebih dari 50 Milyar");
    if (data.rupstAlasanAuditF !== false) alasanAuditOptions.push("Tidak diwajibkan oleh peraturan perundang-undangan");

    if (alasanAuditOptions.length === 0) {
      alasanAuditOptions.push(
        "Kegiatan Usaha Perseroan tidak menghimpun dan/atau mengelola dana masyarakat",
        "Perseroan tidak menerbitkan surat pengakuan utang kepada masyarakat",
        "Perseroan tidak merupakan Perseroan Terbuka (Tbk)",
        "Perseroan tidak merupakan Persero",
        "Aset dan/atau jumlah peredaran usaha tidak lebih dari 50 Milyar",
        "Tidak diwajibkan oleh peraturan perundang-undangan"
      );
    }

    if (alasanAuditOptions.length === 1) {
      const formattedReason = alasanAuditOptions[0] + (data.rupstNonAuditedUseKAP ? ". Namun untuk laporan keuangan yang akurat perseroan memilih dan memutuskan untuk menggunakan Kantor Akuntan Publik." : ".");
      blocks.push({
        type: "numbered",
        num: `${currentDecisionIdx}.`,
        ref: "sirkuler-numbered-decision",
        indentLeft: INDENT.NUMBERED_MAIN,
        indentHanging: INDENT.NUMBERED_MAIN_HANGING,
        runs: [{ text: `Menyetujui Pernyataan Direksi dan Komisaris serta Para Pemegang Saham Perseroan ${finalCompanyName} yang menyatakan bahwa status perseroan ini merupakan PT Tertutup yang Laporan Keuangannya Tidak Memenuhi Ketentuan Wajib Audit oleh Akuntan Publik dengan alasan ${formattedReason}` }]
      });
    } else {
      blocks.push({
        type: "numbered",
        num: `${currentDecisionIdx}.`,
        ref: "sirkuler-numbered-decision",
        indentLeft: INDENT.NUMBERED_MAIN,
        indentHanging: INDENT.NUMBERED_MAIN_HANGING,
        runs: [{ text: `Menyetujui Pernyataan Direksi dan Komisaris serta Para Pemegang Saham Perseroan ${finalCompanyName} yang menyatakan bahwa status perseroan ini merupakan PT Tertutup yang Laporan Keuangannya Tidak Memenuhi Ketentuan Wajib Audit oleh Akuntan Publik dengan alasan :` }]
      });

      alasanAuditOptions.forEach((reason, index) => {
        const isLast = index === alasanAuditOptions.length - 1;
        const isSecondLast = index === alasanAuditOptions.length - 2;
        let suffix = ";";
        if (isLast) suffix = ".";
        else if (isSecondLast) suffix = ", atau";

        blocks.push({
          type: "list",
          bullet: String.fromCharCode(97 + index) + ".",
          ref: "sirkuler-numbered-alpha-decision",
          indentLeft: INDENT.ALPHA_BULLET,
          indentHanging: INDENT.ALPHA_BULLET_HANGING,
          runs: [{ text: `${reason}${suffix}` }]
        });
      });

      if (data.rupstNonAuditedUseKAP) {
        blocks.push({
          type: "p",
          indentLeft: INDENT.PARAGRAPH_INDENT,
          runs: [{ text: "Namun untuk laporan keuangan yang akurat perseroan memilih dan memutuskan untuk menggunakan Kantor Akuntan Publik." }]
        });
      }
    }
    currentDecisionIdx++;
  }

  // 2. LAPORAN TAHUNAN & LAPORAN KEUANGAN (Audited)
  if (data.rupstIsAudited) {
    const kapName = data.rupstKapName || "[NAMA KAP]";
    const kapLicense = data.rupstKapLicenseNumber || "[NOMOR IZIN KAP]";
    const kapExpiryDate = data.rupstKapExpiryDate ? formatDateRupst(data.rupstKapExpiryDate) : "[TANGGAL BERAKHIR IZIN]";
    const auditReportNum = data.rupstAuditReportNumber || "[NOMOR LAPORAN AUDIT]";
    const auditReportDate = data.rupstAuditReportDate ? formatDateRupst(data.rupstAuditReportDate) : "[TANGGAL LAPORAN AUDIT]";
    const kapOpinionText = data.rupstKapOpinion
      ? `, dengan opini ${data.rupstKapOpinion}`
      : "";

    blocks.push({
      type: "numbered",
      num: `${currentDecisionIdx}.`,
      ref: "sirkuler-numbered-decision",
      indentLeft: INDENT.NUMBERED_MAIN,
      indentHanging: INDENT.NUMBERED_MAIN_HANGING,
      runs: [{ text: `Menyetujui Laporan Tahunan Perseroan untuk Tahun Buku ${fiscalYear} dan Mengesahkan Laporan Keuangan Perseroan untuk Tahun Buku yang berakhir pada tanggal 31 Desember ${fiscalYear} yang telah diajukan oleh Direksi dan diaudit oleh Kantor Akuntan Publik ${kapName}, yang telah memperoleh izin usaha dari Menteri Keuangan Republik Indonesia dengan Nomor Izin ${kapLicense} yang berlaku sampai dengan tanggal ${kapExpiryDate}, sebagaimana dimuat dalam laporannya Nomor ${auditReportNum} tanggal ${auditReportDate}${kapOpinionText}. yang terdiri dari:` }]
    });

    const consistOf = [
      "Laporan Keuangan, terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini.",
      "Laporan mengenai Kegiatan Perseroan, terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini.",
      "Laporan Pelaksanaan Tanggung Jawab Sosial dan Lingkungan, terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini.",
      "Rincian Masalah yang timbul selama tahun buku yang mempengaruhi kegiatan usaha perseroan, terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini.",
      "Laporan mengenai tugas pengawasan yang telah dilaksanakan oleh Dewan Komisaris selama tahun buku yang baru lampau, terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini.",
      "Nama Anggota Direksi dan Anggota Dewan Komisaris, terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini.",
      "Gaji dan Tunjangan bagi Anggota Direksi dan Gaji atau Honorarium dan Tunjangan bagi Anggota Dewan Komisaris Perseroan untuk Tahun yang baru lampau, terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini.",
    ];

    consistOf.forEach((item) => {
      blocks.push({
        type: "list",
        bullet: "-",
        ref: "sirkuler-bullet",
        indentLeft: INDENT.BULLET_LEVEL_2,
        indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
        runs: [{ text: item }]
      });
    });

    blocks.push({
      type: "p",
      indentLeft: INDENT.PARAGRAPH_INDENT,
      runs: [{ text: "Direksi dan Komisaris serta Para Pemegang Saham Perseroan menyatakan bertanggung jawab penuh atas Kebenaran Informasi dan Tanda Tangan pada seluruh Lampiran Laporan terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini." }]
    });
    currentDecisionIdx++;
  } else {
    // 2. Laporan Tahunan (Non-Audited)
    blocks.push({
      type: "numbered",
      num: `${currentDecisionIdx}.`,
      ref: "sirkuler-numbered-decision",
      indentLeft: INDENT.NUMBERED_MAIN,
      indentHanging: INDENT.NUMBERED_MAIN_HANGING,
      runs: [{ text: `Menyetujui dan menerima dengan baik Laporan Tahunan Perseroan untuk tahun buku yang berakhir pada tanggal 31 Desember ${fiscalYear}.` }]
    });
    currentDecisionIdx++;

    // 3. Laporan Keuangan (Non-Audited)
    const financialDateStr = data.rupstFinancialReportDate ? formatDateRupst(data.rupstFinancialReportDate) : '............................';
    const financialPos = data.rupstFinancialReportSignatoryPosition || 'Direktur';
    let financialSignatory = (data.rupstFinancialReportSignatoryName ? data.rupstFinancialReportSignatoryName : '............................').toUpperCase();
    const signatorySh = data.shareholders?.find(s => s.name?.toUpperCase() === financialSignatory || s.name === data.rupstFinancialReportSignatoryName);
    const signatorySalutation = signatorySh?.salutation || "Tuan";
    
    const sigSalUpper = `${signatorySalutation.toUpperCase()} `;
    if (financialSignatory.startsWith(sigSalUpper)) {
      financialSignatory = financialSignatory.substring(sigSalUpper.length);
    }

    let baseApprovalText = `Mengesahkan Laporan Keuangan Perseroan untuk tahun buku yang berakhir pada tanggal 31 Desember ${fiscalYear}, sebagaimana dimuat dalam Laporan Keuangan ${finalCompanyName} tanggal ${financialDateStr}, yang ditandatangani oleh ${financialPos} Perseroan ${signatorySalutation} ${financialSignatory}`;
    
    if (data.rupstNonAuditedUseKAP) {
      const kapName = data.rupstKapName || "[NAMA KAP]";
      const kapLicense = data.rupstKapLicenseNumber || "[NOMOR IZIN KAP]";
      const kapExpiryDate = data.rupstKapExpiryDate ? formatDateRupst(data.rupstKapExpiryDate) : "[TANGGAL BERAKHIR IZIN]";
      const auditReportNum = data.rupstAuditReportNumber || "[NOMOR LAPORAN AUDIT]";
      const auditReportDate = data.rupstAuditReportDate ? formatDateRupst(data.rupstAuditReportDate) : "[TANGGAL LAPORAN AUDIT]";
      
      baseApprovalText += ` dan diaudit oleh Kantor Akuntan Publik ${kapName}, yang telah memperoleh izin usaha dari Menteri Keuangan Republik Indonesia dengan Nomor Izin ${kapLicense} yang berlaku sampai dengan tanggal ${kapExpiryDate}, sebagaimana dimuat dalam laporannya Nomor ${auditReportNum} tanggal ${auditReportDate}`;
    }
    
    baseApprovalText += " yang terdiri dari:";

    blocks.push(
      {
        type: "numbered",
        num: `${currentDecisionIdx}.`,
        ref: "sirkuler-numbered-decision",
        indentLeft: INDENT.NUMBERED_MAIN,
        indentHanging: INDENT.NUMBERED_MAIN_HANGING,
        runs: [{ text: baseApprovalText }]
      },
      {
        type: "list",
        bullet: "-",
        ref: "sirkuler-bullet",
        indentLeft: INDENT.BULLET_LEVEL_2,
        indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
        runs: [{ text: "Laporan Keuangan, terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini." }]
      },
      {
        type: "p",
        indentLeft: INDENT.PARAGRAPH_INDENT,
        runs: [{ text: "Direksi dan Komisaris serta Para Pemegang Saham Perseroan menyatakan bertanggung jawab penuh atas Kebenaran Informasi dan Tanda Tangan pada seluruh Lampiran Laporan terlampir dan dilekatkan pada Keputusan Para Pemegang Saham ini." }]
      }
    );
    currentDecisionIdx++;
  }

  // 4. Laba Bersih / Dividen
  const isNetProfitNeg = (data.rupstNetProfit !== undefined) && (data.rupstNetProfit < 0);
  const netProfitAbsVal = Math.abs(data.rupstNetProfit || 0);
  const netProfitAmtStr = `Rp. ${formatMoney(netProfitAbsVal)} (${terbilangRupiah(netProfitAbsVal)})`;
  const prevRetProfitAbsVal = Math.abs(data.rupstRetainedProfit || 0);
  const prevRetProfitAmtStr = `Rp${formatMoney(prevRetProfitAbsVal)} (${terbilangRupiah(prevRetProfitAbsVal)})`;

  if (isNetProfitNeg) {
    const showRetained = data.rupstShowRetainedProfit ?? ((data.rupstRetainedProfit !== undefined) && (data.rupstRetainedProfit !== 0));
    let rugiText = `Menetapkan Perseroan mengalami rugi bersih untuk tahun buku ${fiscalYear} sebesar ${netProfitAmtStr}, dan oleh karenanya memutuskan bahwa tidak terdapat laba bersih yang dapat dibagikan sebagai dividen kepada para pemegang saham untuk Tahun Buku ${fiscalYear}. Seluruh saldo rugi tersebut akan dicatat sebagai akumulasi rugi Perseroan sesuai ketentuan peraturan perundang-undangan yang berlaku.`;
    if (showRetained) {
      const previousRetained = data.rupstRetainedProfit || 0;
      const retainedLabel = previousRetained < 0 ? "rugi" : "laba";
      const totalAkumulasi = (data.rupstNetProfit || 0) + previousRetained;
      const totalLabel = totalAkumulasi < 0 ? "rugi" : "laba";
      const totalAmtStr = `Rp${formatMoney(Math.abs(totalAkumulasi))} (${terbilangRupiah(Math.abs(totalAkumulasi))})`;
      rugiText = `Menetapkan Perseroan mengalami rugi bersih untuk tahun buku ${fiscalYear} sebesar ${netProfitAmtStr}, dengan saldo ${retainedLabel} ditahan tahun-tahun sebelumnya sebesar ${prevRetProfitAmtStr}, dan oleh karenanya memutuskan bahwa tidak terdapat laba bersih yang dapat dibagikan sebagai dividen kepada para pemegang saham untuk Tahun Buku ${fiscalYear}. Rugi bersih tahun berjalan sebesar ${netProfitAmtStr} ditambah saldo ${retainedLabel} ditahan tahun sebelumnya sebesar ${prevRetProfitAmtStr} menjadi sebesar ${totalAmtStr} dicatat sebagai akumulasi ${totalLabel} Perseroan sesuai ketentuan peraturan perundang-undangan yang berlaku.`;
    }
    blocks.push({
      type: "numbered",
      num: `${currentDecisionIdx}.`,
      ref: "sirkuler-numbered-decision",
      indentLeft: INDENT.NUMBERED_MAIN,
      indentHanging: INDENT.NUMBERED_MAIN_HANGING,
      runs: [{ text: rugiText }]
    });
  } else {
    const showRetained = data.rupstShowRetainedProfit ?? ((data.rupstRetainedProfit !== undefined) && (data.rupstRetainedProfit !== 0));
    if ((data.rupstNetProfit || 0) === 0 && !(data.rupstDividendAmount && data.rupstDividendAmount > 0) && !showRetained) {
      blocks.push({
        type: "numbered",
        num: `${currentDecisionIdx}.`,
        ref: "sirkuler-numbered-decision",
        indentLeft: INDENT.NUMBERED_MAIN,
        indentHanging: INDENT.NUMBERED_MAIN_HANGING,
        runs: [{ text: `Menerima dan menyetujui laporan Direksi yang menyatakan bahwa selama Tahun Buku ${fiscalYear} Perseroan tidak melakukan kegiatan operasional, sehingga Perseroan tidak memperoleh pendapatan maupun mencatat laba atau rugi usaha sehingga tidak dilakukan pembagian dividen kepada para pemegang saham maupun penyisihan laba bersih untuk dana cadangan Perseroan, mengingat Perseroan tidak memperoleh laba bersih.` }]
      });
    } else {
    let mainLabaText = "";
    if (showRetained) {
      const retainedLabel = (data.rupstRetainedProfit || 0) < 0 ? "rugi" : "laba";
      mainLabaText = `Menetapkan penggunaan laba Perseroan yang tersedia, yang terdiri dari laba bersih Tahun Buku ${fiscalYear} sebesar ${netProfitAmtStr} dan saldo ${retainedLabel} ditahan tahun-tahun sebelumnya sebesar ${prevRetProfitAmtStr}, dengan penggunaan sebagai berikut:`;
    } else {
      mainLabaText = `Menetapkan penggunaan laba bersih Perseroan Tahun Buku ${fiscalYear} sebesar ${netProfitAmtStr}, dengan penggunaan sebagai berikut:`;
    }

    blocks.push({
      type: "numbered",
      num: `${currentDecisionIdx}.`,
      ref: "sirkuler-numbered-decision",
      indentLeft: INDENT.NUMBERED_MAIN,
      indentHanging: INDENT.NUMBERED_MAIN_HANGING,
      runs: [{ text: mainLabaText }]
    });

    if (data.rupstDividendAmount && data.rupstDividendAmount > 0) {
      const divAmt = data.rupstDividendAmount;
      const subTextA = `Sebesar Rp${formatMoney(divAmt)} (${terbilangRupiah(divAmt)}) dibagikan sebagai dividen tunai kepada para pemegang saham sesuai dengan porsi kepemilikan saham masing-masing, yaitu:`;
      blocks.push({
        type: "list",
        bullet: "-",
        ref: "sirkuler-bullet",
        indentLeft: INDENT.BULLET_LEVEL_2,
        indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
        runs: [{ text: subTextA }]
      });

      if (data.rupstDividends && data.rupstDividends.length > 0) {
        data.rupstDividends.forEach((div, idx) => {
          const salName = div.shareholderName || `Penerima ${idx + 1}`;
          const salPrefix = getSalutationPrefix(salName);
          const formattedName = toTitleCase(salName);
          const fullShareholderDesc = `${salPrefix}${formattedName}`;
          
          const pctFormatted = formatPercentageIndo(div.percentage);
          const pctWords = terbilangPersen(div.percentage);
          const amtFormatted = `Rp${formatMoney(div.amount)}`;
          const amtWords = `${terbilangRupiah(div.amount)}`;
          
          const pd = div.paymentDate ? formatDateRupst(div.paymentDate) : '';
          const divLine = `${fullShareholderDesc}, pemegang ${pctFormatted}% (${pctWords}) saham dalam Perseroan, memperoleh dividen sebesar ${amtFormatted} (${amtWords})${pd ? ` yang telah dibayarkan oleh Perseroan pada tanggal ${pd}` : ''};`;
          
          blocks.push({
            type: "list",
            bullet: "-",
            ref: "sirkuler-bullet",
            indentLeft: INDENT.BULLET_LEVEL_3,
            indentHanging: INDENT.BULLET_LEVEL_3_HANGING,
            runs: [{ text: divLine }]
          });
        });
      }

      let remainderText = "Sisa laba yang tersedia setelah pembagian dividen tersebut ditetapkan sebagai saldo laba ditahan Perseroan.";
      if (showRetained) {
        const netProfit = data.rupstNetProfit || 0;
        const previousRetained = data.rupstRetainedProfit || 0;
        const totalLabaDitahan = netProfit + previousRetained - divAmt;
        const isTotalRetainedNeg = totalLabaDitahan < 0;
        const totalRetainedLabel = isTotalRetainedNeg ? "rugi" : "laba";
        const prevLabel = previousRetained < 0 ? "rugi" : "laba";

        remainderText = `Laba bersih tahun berjalan sebesar ${netProfitAmtStr} ditambah saldo ${prevLabel} ditahan tahun sebelumnya sebesar ${prevRetProfitAmtStr} menjadi sebesar Rp${formatMoney(Math.abs(totalLabaDitahan))} (${terbilangRupiah(Math.abs(totalLabaDitahan))}) ditetapkan sebagai saldo ${totalRetainedLabel} ditahan Perseroan.`;
      }

      blocks.push(
        {
          type: "list",
          bullet: "-",
          ref: "sirkuler-bullet",
          indentLeft: INDENT.BULLET_LEVEL_2,
          indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
          runs: [{ text: remainderText }]
        },
        {
          type: "list",
          bullet: "-",
          ref: "sirkuler-bullet",
          indentLeft: INDENT.BULLET_LEVEL_2,
          indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
          runs: [{ text: "Memberikan persetujuan dan pengesahan atas tindakan Direksi Perseroan yang telah melakukan pembayaran dividen kepada para pemegang saham sebagaimana tersebut di atas." }]
        }
      );
    } else {
      blocks.push({
        type: "list",
        bullet: "-",
        ref: "sirkuler-bullet",
        indentLeft: INDENT.BULLET_LEVEL_2,
        indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
        runs: [{ text: "Perseroan tidak membagikan dividen kepada para pemegang saham;" }]
      });

      let retainedText = "Seluruh laba bersih Perseroan dibukukan sebagai laba ditahan Perseroan.";
      if (showRetained) {
        const netProfit = data.rupstNetProfit || 0;
        const previousRetained = data.rupstRetainedProfit || 0;
        const totalLabaDitahan = netProfit + previousRetained;
        const isTotalRetainedNeg = totalLabaDitahan < 0;
        const totalRetainedLabel = isTotalRetainedNeg ? "rugi" : "laba";
        const prevLabel = previousRetained < 0 ? "rugi" : "laba";

        retainedText = `Laba bersih tahun berjalan sebesar ${netProfitAmtStr} ditambah saldo ${prevLabel} ditahan tahun sebelumnya sebesar ${prevRetProfitAmtStr} menjadi sebesar Rp${formatMoney(Math.abs(totalLabaDitahan))} (${terbilangRupiah(Math.abs(totalLabaDitahan))}) ditetapkan sebagai saldo ${totalRetainedLabel} ditahan Perseroan.`;
      }

      const netProfitVal = data.rupstNetProfit || 0;
      const prevRetainedVal = data.rupstRetainedProfit || 0;
      if (netProfitVal !== 0 || prevRetainedVal !== 0) {
        blocks.push({
          type: "list",
          bullet: "-",
          ref: "sirkuler-bullet",
          indentLeft: INDENT.BULLET_LEVEL_2,
          indentHanging: INDENT.BULLET_LEVEL_2_HANGING,
          runs: [{ text: retainedText }]
        });
      }
    }
    }
  }
  currentDecisionIdx++;

  // 5. Pelunasan
  blocks.push({
    type: "numbered",
    num: `${currentDecisionIdx}.`,
    ref: "sirkuler-numbered-decision",
    indentLeft: INDENT.NUMBERED_MAIN,
    indentHanging: INDENT.NUMBERED_MAIN_HANGING,
    runs: [{ text: `Memberikan pelunasan dan pembebasan tanggung jawab sepenuhnya (acquit et de charge) kepada Direksi dan Komisaris Perseroan atas tindakan pengurusan dan pengawasan yang telah dijalankan selama tahun buku ${fiscalYear}, sejauh tindakan tersebut tercermin dalam Laporan Tahunan dan Laporan Keuangan Perseroan.` }]
  });
  currentDecisionIdx++;

  // 6. Kuasa
  const allCandidates = [
    ...(data.shareholders || []),
    ...(data.oldManagementItems || []),
    ...(data.newManagementItems || [])
  ];

  let repText = "";
  if (data.representativeType === "MANUAL" && data.manualRepresentative?.name) {
    const rep = data.manualRepresentative;
    const repName = (rep.name || "").toUpperCase();
    const salutation = rep.salutation || "Tuan";
    const tglAngka = rep.birthDate ? formatDateRupst(rep.birthDate) : "...";
    const details = formatPersonDetails(rep, tglAngka, "", false, false, true);
    repText = `Memberikan kuasa kepada ${salutation} ${repName}, ${details}, untuk melakukan segala tindakan yang diperlukan sehubungan dengan hasil keputusan ini, termasuk namun tidak terbatas pada pengurusan pelaporan kepada instansi yang berwenang.`;
  } else {
    const foundPerson = allCandidates.find(
      (s: any) =>
        s.id === data.authorizedRepresentativeId ||
        (s.name && s.name.trim().toUpperCase() === (data.authorizedRepresentativeId || "").trim().toUpperCase())
    ) || (data.shareholders || [])[0] || (data.oldManagementItems || [])[0];

    const repName = (foundPerson?.name || "............................").toUpperCase();
    const salutation = foundPerson?.salutation || "Tuan";
    repText = `Memberikan kuasa kepada ${salutation} ${repName} tersebut diatas, untuk melakukan segala tindakan yang diperlukan sehubungan dengan hasil keputusan ini, termasuk namun tidak terbatas pada pengurusan pelaporan kepada instansi yang berwenang.`;
  }

  blocks.push({
    type: "numbered",
    num: `${currentDecisionIdx}.`,
    ref: "sirkuler-numbered-decision",
    indentLeft: INDENT.NUMBERED_MAIN,
    indentHanging: INDENT.NUMBERED_MAIN_HANGING,
    runs: [{ text: repText }]
  });

  blocks.push(
    {
      type: "p",
      runs: [{
        text: "Demikianlah keputusan para pemegang saham di luar rapat ini dibuat berdasarkan ketentuan pasal 91 Undang-Undang nomor 40 tahun 2007 tentang Perseroan Terbatas, mempunyai kekuatan yang sama yang diambil dengan sah dalam RUPS dan ditandatangani dengan sebenar-benarnya pada hari dan tanggal dimaksud pada keputusan diatas."
      }]
    },
    { type: "signatures", shareholders: shareholders }
  );

  return blocks;
}