import { CompanyData, Shareholder, AmendmentDeed } from "../../types";
import { formatKbliCategory, parseKbliDescription } from "./kbliConstants";
import { FormatToken } from "./notaryWrapper";
import { getPhysicallyPresentShareholders } from "./meetingAttendanceHelper";
import { createRupsOpening, createRupsClosing } from "./deed/layouts/rups";
import {
  getDayName,
  dateToWords,
  formatDateStr,
  timeToWords,
  formatTimeStr,
  terbilang,
  toTitleCase,
  formatNumber,
  formatAddress,
  formatFullAddressData,
  formatCompanyName,
  formatPersonDetails,
  checkIsBadanHukum,
  cleanDegrees,
  getGroupedAmendmentDeeds,
  formatAktaDate,
  formatDateRupst,
  formatDateSimple,
  expandAbbreviations,
} from "./formatter";
import { 
  Block, 
  getPosRank, 
  checkNotaryWording, 
  buildAmendmentDeedBlocks, 
  addPersonIdentificationBlocks,
  getPersonDetailRuns,
  stripSalutation,
  buildAttendanceBlocks,
  buildChairmanBlocks,
  buildClosingBlocks,
  buildSignatureBlocks
} from "./sections";

export { type Block };

export const generateRupsBlocks = (data: CompanyData): Block[] => {
  const hasCustomDeedDate = !!(data.draftAktaRupsDate || data.notaryDate);
  const effectiveNotaryDate = data.draftAktaRupsDate || data.notaryDate || "";

  let effectiveNotaryNumber = (
    data.draftAktaRupsNumber ||
    data.notaryNumber ||
    ""
  ).trim();
  if (effectiveNotaryNumber === "" || effectiveNotaryNumber === "...") {
    effectiveNotaryNumber = "0";
  }

  const tglAktaHari =
    hasCustomDeedDate && effectiveNotaryDate
      ? getDayName(effectiveNotaryDate) || "Jum'at"
      : "............................";
  const tglAktaHuruf =
    hasCustomDeedDate && effectiveNotaryDate
      ? dateToWords(effectiveNotaryDate)
      : "............................";
  const tglAktaAngka =
    hasCustomDeedDate && effectiveNotaryDate
      ? formatDateStr(effectiveNotaryDate)
      : "............................";

  const hasCustomDeedTime = !!(data.draftAktaRupsTime || data.aktaStartTime);
  const effectiveNotaryTime =
    data.draftAktaRupsTime || data.aktaStartTime || "";

  const jamStr =
    hasCustomDeedTime && effectiveNotaryTime
      ? effectiveNotaryTime.replace(":", ".") + " WIB"
      : "............................ WIB";
  const jamParts = (effectiveNotaryTime || "10:00").split(":");
  const h = parseInt(jamParts[0]) || 0;
  const m = parseInt(jamParts[1]) || 0;
  const jamHuruf =
    hasCustomDeedTime && effectiveNotaryTime
      ? `${terbilang(h)} lewat ${m === 0 ? "nol-nol" : terbilang(m)} menit Waktu Indonesia Barat`
      : "............................";

  let totalShares = data.shareholders.reduce(
    (sum, s) => sum + s.sharesOwned,
    0,
  );

  if (data.resolutions.capitalPaid || data.resolutions.capitalPaidDecrease) {
    if (data.originalSharePrice > 0) {
      totalShares = data.targetCapitalPaid / data.originalSharePrice;
    }
  }

  const totalSharesHuruf = terbilang(totalShares);

  const isCircular = data.documentType === "CIRCULAR";
  const isMinutes = data.documentType === "MINUTES";
  const w = (num: number, tipe: "shares" | "rupiah") => {
    const t = terbilang(num).toLowerCase();
    if (tipe === "shares") {
      return ` (${t})`;
    } else {
      return ` (${t} Rupiah)`;
    }
  };

  // Filter attendees for Minutes
  const validShareholders = (data.shareholders || []).filter((s: any) => s && (s.name || "").trim() !== "");

  const attendingShareholders = isMinutes
    ? getPhysicallyPresentShareholders(validShareholders)
    : validShareholders.filter((s) => (s.sharesOwned || 0) > 0);

  attendingShareholders.sort((a, b) => {
    const rankA = a.isManagement ? getPosRank(a.managementPosition) : 99;
    const rankB = b.isManagement ? getPosRank(b.managementPosition) : 99;
    if (rankA !== rankB) return rankA - rankB;
    return (b.sharesOwned || 0) - (a.sharesOwned || 0);
  });

  const presentShares = attendingShareholders.reduce(
    (sum, s) => sum + (s.sharesOwned || 0),
    0,
  );
  const presentCapPaid = presentShares * data.originalSharePrice;
  const attendancePercentage =
    totalShares > 0 ? (presentShares / totalShares) * 100 : 100;
  const isAllPresent = Math.abs(attendancePercentage - 100) < 0.001;

  // Rep details
  let rep: Shareholder | undefined;
  if (data.representativeType === "MANUAL" && data.manualRepresentative?.name) {
    rep = data.manualRepresentative;
  } else {
    rep =
      data.shareholders.find((s) => s.id === data.authorizedRepresentativeId) ||
      (data.finalShareholders && data.finalShareholders.find(
        (s) => s.id === data.authorizedRepresentativeId,
      )) ||
      data.shareholders.find((s) => s.name === data.meetingChair) ||
      data.shareholders.find((s) => s.isManagement || /direktur|direksi/i.test(s.managementPosition || '')) ||
      data.shareholders[0];
  }

  let repEntity: any = null;
  if (rep && checkIsBadanHukum(rep)) {
    const repWakilName = (
      rep.guardianName || 
      (rep as any).representativeName || 
      (rep as any).wakilName || 
      (rep.isProxy && rep.proxyData?.name) || 
      ""
    ).trim();
    if (repWakilName) {
      repEntity = rep;
      const repSal = rep.guardianSalutation || (rep as any).representativeSalutation || (rep.isProxy && rep.proxyData?.salutation) || "Tuan";
      rep = {
        id: rep.representativeId || (rep as any).guardianId || crypto.randomUUID(),
        name: repWakilName,
        salutation: repSal,
        nik: rep.guardianNik || (rep as any).representativeNik || rep.proxyData?.nik || "",
        birthCity: rep.guardianBirthCity || (rep as any).representativeBirthCity || rep.proxyData?.birthCity || "",
        birthDate: rep.guardianBirthDate || (rep as any).representativeBirthDate || rep.proxyData?.birthDate || "",
        occupation: rep.guardianOccupation || (rep as any).representativeOccupation || rep.proxyData?.occupation || "",
        address: rep.guardianAddress || (rep as any).representativeAddress || rep.proxyData?.address || rep.address,
        nationality: rep.guardianNationality || (rep as any).representativeNationality || "WNI",
        nationalityType: rep.guardianNationalityType || (rep as any).representativeNationalityType || "WNI",
        passportNumber: rep.guardianPassportNumber || (rep as any).representativePassportNumber || "",
        kitasNumber: rep.guardianKitasNumber || (rep as any).representativeKitasNumber || "",
        sharesOwned: 0
      };
    }
  }

  const tglLahirRepHuruf = rep ? dateToWords(rep.birthDate) : "";
  const tglLahirRepAngka = rep ? formatDateStr(rep.birthDate) : "";

  // Helper to keep track of fully described persons
  const fullyDescribedNames = new Set<string>();

  const tglSirkulerHuruf = dateToWords(data.signingDate);
  const tglSirkulerAngka = formatDateStr(data.signingDate);

  const blocks: Block[] = [];

  blocks.push(
    ...createRupsOpening({
      isCircular,
      companyNameFormatted: formatCompanyName(data.companyName, data.clientType),
      effectiveNotaryNumber,
      hasCustomDeedDate,
      effectiveNotaryDate,
      tglAktaHari,
      tglAktaHuruf,
      jamStr,
      jamHuruf,
      notaryName: "NUKANTINI PUTRI PARINCHA, Sarjana Hukum, Magister Kenotariatan",
      notaryDomicile: "Kabupaten Bandung Barat",
      formatAktaDate,
    })
  );

  if (rep) {
    addPersonIdentificationBlocks(blocks, {
      person: rep,
      bullet: "",
      indentTabs: 0,
      suffixRuns: [{ text: ";" }],
      useAktaFormat: true,
      fullyDescribedNames,
      rep
    });

    if (repEntity) {
      const pos = (repEntity as any).representativePosition || "Direktur Utama";
      blocks.push({
        type: "list",
        bullet: "-",
        indentTabs: 0.5,
        runs: [
          {
            text: `Dalam hal ini bertindak dalam jabatannya selaku ${pos} dari dan oleh karena itu untuk dan atas nama ${formatCompanyName(repEntity.name, 'PT')}${formatPersonDetails(repEntity, "", "", true, false, false)};`,
          },
        ],
      });
    }
  } else {
    blocks.push({
      type: "p",
      runs: [
        { text: "Tuan " },
        { text: "..........", bold: true },
        { text: ", lahir di ..., pada tanggal ... (...), Warga Negara Indonesia, ..., bertempat tinggal di ..., ..., Rukun Tetangga ..., Rukun Warga ..., Kelurahan ..., Kecamatan ..., pemegang Kartu Tanda Penduduk Nomor ...;" }
      ]
    });
  }

  const isForeignRep = rep?.nationalityType === "WNA" || rep?.isForeign;
  const repCity = (rep?.address?.city || "").trim().toUpperCase();
  const isNotBandungBarat = !repCity.includes("BANDUNG BARAT") && !repCity.includes("KBB");

  if (isForeignRep || isNotBandungBarat) {
    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Untuk sementara berada di ${toTitleCase(data.notaryDomicile || "Kabupaten Bandung Barat")};`,
        },
      ],
    });
  }

  if (isMinutes) {
    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Dalam hal ini hadir selaku kuasa sebagaimana yang tertera dalam risalah Rapat Perseroan yang akan diuraikan di bawah ini.`,
        },
      ],
    });
  } else {
    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        { text: "Penghadap telah memperkenalkan diri kepada saya, Notaris." },
      ],
    });
  }

  if (!isCircular) {
    blocks.push(
      { type: "p", runs: [{ text: `Penghadap saya, Notaris kenal.` }] },
      {
        type: "p",
        runs: [
          {
            text: `Penghadap dalam kedudukannya tersebut di atas menerangkan terlebih dahulu kepada saya, Notaris :`,
          },
        ],
      },
    );
  }

  const tglPendirianHuruf = dateToWords(data.establishmentDeedDate || "");
  const tglPendirianAngka = formatDateStr(data.establishmentDeedDate || "");
  const tglSKPendirianHuruf = dateToWords(data.establishmentSkDate || "");
  const tglSKPendirianAngka = formatDateStr(data.establishmentSkDate || "");

  const formattedEstDeedDate = isMinutes
    ? `${tglPendirianHuruf} (${tglPendirianAngka})`
    : formatAktaDate(data.establishmentDeedDate || "");
  const formattedEstSkDate = isMinutes
    ? `${tglSKPendirianHuruf} (${tglSKPendirianAngka})`
    : formatAktaDate(data.establishmentSkDate || "");

  const hasAmendments = data.amendmentDeeds && data.amendmentDeeds.length > 0;
  const isSingleAmendment = data.amendmentDeeds && data.amendmentDeeds.length === 1;

  if (isMinutes) {
    const meetingHari = getDayName(data.signingDate);
    const meetingTimeStr = data.meetingStartTime
      ? data.meetingStartTime.replace(":", ".")
      : "13.00";
    const meetingTimeWords = timeToWords(data.meetingStartTime || "13:00");
    const formattedMeetingDate = formatAktaDate(data.signingDate);

    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Bahwa pada hari ${meetingHari}, tanggal ${formattedMeetingDate}, bertempat di ${toTitleCase(data.signingPlace || "Kantor Perseroan")}, pukul ${meetingTimeStr} WIB (${meetingTimeWords} Waktu Indonesia Barat) telah diadakan Rapat Umum Pemegang Saham Luar Biasa Perseroan Terbatas `,
        },
        { text: formatCompanyName(data.companyName, data.clientType), bold: true },
        {
          text: ` (selanjutnya disebut sebagai “Rapat”) Perseroan berkedudukan di ${toTitleCase(data.domicile || data.oldDomicile || data.kedudukanPT || (data as any).kotaKedudukan || (data as any).city || (data as any).kedudukan || data.newAddress?.city || data.oldAddress?.city || "...")}, demikian berdasarkan Akta Pendirian tertanggal ${formattedEstDeedDate}, Nomor ${data.establishmentDeedNumber}, telah mendapat pengesahan dari Menteri Hukum dan Hak Asasi Manusia Republik Indonesia tertanggal ${formattedEstSkDate}, Nomor ${data.establishmentSkNumber}, dibuat di hadapan ${checkNotaryWording(data.establishmentNotary, data.establishmentNotaryTitle, data.establishmentNotaryDomicile, { isAkta: true, currentNotaryName: "NUKANTINI PUTRI PARINCHA" })}${
            hasAmendments
              ? (isSingleAmendment
                  ? " dan telah mengalami perubahan berdasarkan akta sebagai berikut :"
                  : " dan telah mengalami beberapa kali perubahan berdasarkan akta-akta sebagai berikut :")
              : ";"
          }`,
        },
      ],
    });
  } else {
    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Bahwa menurut keterangannya dalam hal ini bertindak berdasarkan kuasa yang diberikan dalam Keputusan Para Pemegang Saham `,
        },
        { text: `"${formatCompanyName(data.companyName, data.clientType)}"`, bold: true },
        {
          text: ` yang ditandatangani terakhir tertanggal ${formatAktaDate(data.signingDate)}, demikian sah mewakili untuk dan atas nama serta kepentingan `,
        },
        { text: formatCompanyName(data.companyName, data.clientType), bold: true },
        {
          text: isCircular 
            ? `, perseroan berkedudukan di ${toTitleCase(data.domicile || data.oldDomicile || data.kedudukanPT || (data as any).kotaKedudukan || (data as any).city || (data as any).kedudukan || data.newAddress?.city || data.oldAddress?.city || "...")}, demikian berdasarkan Akta Pendirian tertanggal ${formatAktaDate(data.establishmentDeedDate || "")} Nomor ${data.establishmentDeedNumber} dibuat dihadapan ${checkNotaryWording(data.establishmentNotary, data.establishmentNotaryTitle, data.establishmentNotaryDomicile, { isAkta: true, currentNotaryName: "NUKANTINI PUTRI PARINCHA" })} dan telah mendapat pengesahan dari Menteri Hukum dan Hak Asasi Manusia Republik Indonesia berdasarkan Surat Keputusan Nomor ${data.establishmentSkNumber} tertanggal ${formatAktaDate(data.establishmentSkDate || "")}${
                hasAmendments
                  ? (isSingleAmendment
                      ? " dan telah mengalami perubahan berdasarkan akta sebagai berikut :"
                      : " dan telah mengalami beberapa kali perubahan berdasarkan akta-akta sebagai berikut :")
                  : ";"
              }`
            : `, perseroan berkedudukan di ${toTitleCase(data.domicile || data.oldDomicile || data.kedudukanPT || (data as any).kotaKedudukan || (data as any).city || (data as any).kedudukan || data.newAddress?.city || data.oldAddress?.city || "...")}, demikian berdasarkan Akta Pendirian tertanggal ${formatAktaDate(data.establishmentDeedDate || "")}, Nomor ${data.establishmentDeedNumber} dibuat dihadapan ${checkNotaryWording(data.establishmentNotary, data.establishmentNotaryTitle, data.establishmentNotaryDomicile, { isAkta: true, currentNotaryName: "NUKANTINI PUTRI PARINCHA" })} dan telah mendapat pengesahan dari Menteri Hukum dan Hak Asasi Manusia Republik Indonesia berdasarkan Surat Keputusan Nomor ${data.establishmentSkNumber} tertanggal ${formatAktaDate(data.establishmentSkDate || "")}${
                hasAmendments
                  ? (isSingleAmendment
                      ? " dan telah mengalami perubahan berdasarkan akta sebagai berikut :"
                      : " dan telah mengalami beberapa kali perubahan berdasarkan akta-akta sebagai berikut :")
                  : ";"
              }`,
        },
      ],
    });
  }

  // Amendment deeds
  if (data.amendmentDeeds && data.amendmentDeeds.length > 0) {
    blocks.push(...buildAmendmentDeedBlocks({
      amendmentDeeds: data.amendmentDeeds,
      useAktaFormat: true,
      indentTabs: 0.5,
      isLastOverall: true,
      currentNotaryName: "NUKANTINI PUTRI PARINCHA",
      isAkta: true
    }));
  }

  if (isCircular) {
    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Bahwa para pemegang saham perseroan telah mengambil keputusan berdasarkan Keputusan Sirkuler Para Pemegang Saham `,
        },
        { text: formatCompanyName(data.companyName, data.clientType), bold: true },
        {
          text: ` sebagai pengganti Keputusan yang diambil pada Rapat Umum Pemegang Saham Luar Biasa yang ditandatangani secara bersama-sama dan/atau dengan cara diedarkan, yang terakhir ditandatangani pada tanggal ${formatAktaDate(data.signingDate)} bermeterai cukup yang aslinya dilekatkan pada minuta akta ini (selanjutnya akan disebut “Keputusan Sirkuler”),yang ditandatangani oleh:`,
        },
      ],
    });

    // Output attending shareholders for circular
    blocks.push(...buildAttendanceBlocks({
      shareholders: validShareholders,
      isMinutes: false,
      isSirkuler: true,
      originalSharePrice: data.originalSharePrice,
      fullyDescribedNames,
      useAktaFormat: true,
      rep
    }));
  } else {
    // MINUTES specific Preamble
    let totalCapPaid = data.originalCapitalPaid;
    if (data.resolutions.capitalPaid || data.resolutions.capitalPaidDecrease) {
      totalCapPaid = data.targetCapitalPaid;
    }

    const formattedMeetingDate = formatAktaDate(data.signingDate);

    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Bahwa sesuai ketentuan Pasal ${data.rupstAdArticle || "21"} ayat ${data.rupstAdParagraph || "1"} Anggaran Dasar Perseroan, pada tanggal ${formattedMeetingDate} seluruh pemegang saham telah menandatangani risalah rapat yang dimuat dalam ”Risalah rapat Pemegang Saham Luar Biasa” yang dibuat di bawah tangan, yang ditandatangani oleh:`,
        },
      ],
    });

    interface RoleOwnShare {
      sharesOwned: number;
      shareholder: Shareholder;
    }

    interface RoleManagement {
      position: string;
    }

    interface RoleRepresentative {
      sharesOwned: number;
      shareholder: Shareholder;
      proxyData: any;
    }

    interface PhysicalAttendee {
      type: "PERSON" | "ENTITY_DIRECT";
      name: string;
      salutation: string;
      sourceObj: any;
      ownShares: RoleOwnShare | null;
      management: RoleManagement | null;
      representations: RoleRepresentative[];
    }

  const configForAttendance = {
    data,
    originalSharePrice: data.originalSharePrice || 0,
    shareholders: validShareholders,
    oldManagementItems: data.oldManagementItems,
    newManagementItems: data.newManagementItems,
    fullyDescribedNames,
    useAktaFormat: true,
    isSirkuler: isCircular,
    isMinutes: true
  };
  blocks.push(...buildAttendanceBlocks(configForAttendance));

  blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Bahwa dari semua saham yang telah dikeluarkan perseroan, yaitu ${formatNumber(totalShares)} lembar saham perseroan atau dengan nominal seluruhnya sebesar Rp. ${formatNumber(totalCapPaid)},- telah hadir dalam rapat ini sebanyak ${formatNumber(presentShares)} lembar saham atau senilai Rp. ${formatNumber(presentCapPaid)},- atau setara dengan ${isAllPresent ? "100%" : `${attendancePercentage.toFixed(2)}%`} dari seluruh saham yang telah dikeluarkan oleh Perseroan.`,
        },
      ],
    });

    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Bahwa menurut Pasal ${data.rupstQuorumArticle || "22"} ayat ${data.rupstQuorumParagraph || "1"} Anggaran Dasar Perseroan mengenai Kuorum, Rapat ini adalah sah sesuai dengan Kuorum dan berhak mengambil keputusan-keputusan yang sah serta mengikat mengenai hal-hal yang dibicarakan;`,
        },
      ],
    });

    const chairIsProxy = data.shareholders.some(
      (sh) =>
        sh.isPresent && sh.isProxy && sh.proxyData?.name === data.meetingChair,
    );
    const chairPerson: any =
      data.shareholders.find(
        (sh) =>
          sh.name === data.meetingChair ||
          sh.proxyData?.name === data.meetingChair,
      ) || data.oldManagementItems.find((m) => m.name === data.meetingChair);
    const chairSalutation = chairIsProxy
      ? chairPerson?.proxyData?.salutation || "Tuan"
      : chairPerson?.salutation || "Tuan";
    let chairName = (data.meetingChair || "...").toUpperCase();
    const chairSalUpper = `${chairSalutation.toUpperCase()} `;
    if (chairName.startsWith(chairSalUpper)) {
      chairName = chairName.substring(chairSalUpper.length);
    }

    let chairPosition = chairIsProxy
      ? "kuasa"
      : `${isMinutes ? "selaku " : "Hadir selaku "}${toTitleCase(chairPerson?.managementPosition || chairPerson?.position || "Direktur")} perseroan,`;

    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Berdasarkan ketentuan Pasal ${data.rupstAdArticle || "21"} ayat (${data.rupstAdParagraph || "1"}) Anggaran Dasar Perseroan, ${chairSalutation} `,
        },
        { text: chairName, bold: true },
        {
          text: `, ${chairIsProxy ? (isMinutes ? "kuasa tersebut di atas, bertindak sebagai ketua rapat." : "penghadap tersebut di atas, Hadir selaku kuasa tersebut di atas, bertindak sebagai ketua rapat.") : `tersebut di atas, ${chairPosition} bertindak sebagai Ketua Rapat.`}`,
        },
      ],
    });
  }

  // GUESTS for Akta (MINUTES)
  if (isMinutes && data.guests && data.guests.length > 0) {
    data.guests.forEach((guest, i) => {
      const hasFullDetails = !!(
        guest.nik ||
        guest.passportNumber ||
        guest.birthDate ||
        (guest.address && guest.address.fullAddress)
      );

      if (hasFullDetails) {
        addPersonIdentificationBlocks(blocks, {
          person: guest,
          bullet: `${attendingShareholders.length + i + 1}.`,
          indentTabs: 0.668,
          suffixRuns: [
            {
              text: guest.position
                ? `, hadir dalam rapat selaku ${toTitleCase(guest.position)};`
                : ";",
            },
          ],
          useAktaFormat: true,
          fullyDescribedNames,
          isSirkuler: isCircular
        });
      } else {
        let cleanName = guest.name.toUpperCase().trim();
        const prefixRegex =
          /^(TUAN|NYONYA|NONA|NY|TN|NY\.|TN\.|NYONYA\.|TUAN\.)\s+/i;
        while (prefixRegex.test(cleanName)) {
          cleanName = cleanName.replace(prefixRegex, "").trim();
        }
        blocks.push({
          type: "list",
          bullet: `${attendingShareholders.length + i + 1}.`,
          indentTabs: 0.668,
          runs: [
            { text: cleanName, bold: true },
            { text: guest.position ? `, ${toTitleCase(guest.position)};` : ";" },
          ],
        });
      }
    });
  }

  if (isCircular) {
    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Bahwa Keputusan Sirkuler mana telah ditandatangani dan mewakili seluruh saham yang telah dikeluarkan dan disetor penuh (“para pemegang saham”) sampai dengan hari ini, yaitu sebanyak ${formatNumber(totalShares)} lembar saham atau 100 % (seratus persen) dari saham dalam Perseroan `,
        },
        { text: formatCompanyName(data.companyName, data.clientType), bold: true },
        {
          text: `, sehingga karenanya Keputusan tersebut adalah sah susunannya dan mengikat.`,
        },
      ],
    });

    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Bahwa Berdasarkan ketentuan dalam Pasal 91 Undang-Undang Republik Indonesia, Nomor 40 Tahun 2007, tentang perseroan terbatas, Juncto pasal 10 ayat 1 anggaran dasar perseroan, Para Pemegang Saham dapat juga mengambil keputusan yang sah tanpa mengadakan Rapat Umum Pemegang Saham, dengan ketentuan semua pemegang saham telah diberitahu secara tertulis dan semua pemegang saham memberikan persetujuan mengenai usul yang diajukan secara tertulis serta secara tertulis menandatangani persetujuan tersebut. Keputusan yang diambil dengan cara demikian mempunyai kekuatan yang sama dengan keputusan yang diambil dengan sah dalam Rapat Umum Pemegang Saham;`,
        },
      ],
    });

    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: `Bahwa para pemegang saham telah menyetujui dan memutuskan untuk memberikan kuasa dengan hak substitusi kepada `,
        },
        { text: `${rep?.salutation || "Tuan"} ` },
        { text: rep?.name.toUpperCase() || "...", bold: true },
        {
          text: `, tersebut diatas untuk melakukan setiap dan seluruh tindakan yang diperlukan sehubungan dengan keputusan-keputusan tersebut di atas, termasuk tetapi tidak terbatas pada menghadap dihadapan pejabat yang berwenang, memberikan keterangan-keterangan, menandatangani dokumen dan akta-akta, dan melakukan pendaftaran serta mengajukan permohonan persetujuan dan/atau menyampaikan pemberitahuan atas keputusan tersebut di atas kepada Menteri Hukum dan Hak Asasi Manusia Republik Indonesia dan instansi lain yang berwenang sesuai dengan peraturan perundang-undangan yang berlaku.`,
        },
      ],
    });

    blocks.push({
      type: "p",
      runs: [
        {
          text: `Sehubungan dengan segala sesuatu yang diuraikan di atas, penghadap bertindak dalam kedudukannya tersebut di atas dengan ini menyatakan bahwa berdasarkan Keputusan Sirkuler para pemegang saham Perseroan dengan suara bulat, antara lain, telah setuju dan memutuskan untuk menyetujui hal-hal sebagai berikut:`,
        },
      ],
    });

    // RESOLUTIONS
    blocks.push({
      type: "p",
      number: 1,
      runs: [
        {
          text: `Pengambilan keputusan para pemegang saham dengan keputusan sirkuler para pemegang saham yang mempunyai kekuatan hukum yang sama dengan suatu keputusan yang diambil dalam Rapat Umum Pemegang Saham (“RUPS”).`,
        },
      ],
    });
  } else {
    // MINUTES ending of preamble
    blocks.push({
      type: "list",
      bullet: "-",
      indentTabs: 0.5,
      runs: [
        {
          text: "Bahwa dalam acara Rapat telah diputuskan dengan suara bulat, sebagaimana tercantum dalam agenda rapat, yaitu mengenai :",
        },
      ],
    });

    const agendaList: string[] = [];
    if (data.resolutions.companyNameChange)
      agendaList.push("Persetujuan Perubahan Nama Perseroan.");
    if (data.resolutions.domicile)
      agendaList.push("Persetujuan Perubahan Tempat Kedudukan Perseroan.");
    if (data.resolutions.address)
      agendaList.push("Persetujuan Perubahan Alamat Lengkap Perseroan.");
    if (data.resolutions.kbli)
      agendaList.push(
        "Persetujuan Perubahan Maksud dan Tujuan (KBLI) Perseroan.",
      );
    if (data.resolutions.capitalBase)
      agendaList.push("Persetujuan Peningkatan Modal Dasar Perseroan.");
    if (data.resolutions.capitalPaid)
      agendaList.push(
        "Persetujuan Peningkatan Modal Ditempatkan dan Disetor Perseroan.",
      );
    if (data.resolutions.capitalBaseDecrease)
      agendaList.push("Persetujuan Penurunan Modal Dasar Perseroan.");
    if (data.resolutions.capitalPaidDecrease)
      agendaList.push(
        "Persetujuan Penurunan Modal Ditempatkan dan Disetor Perseroan.",
      );
    if (data.resolutions.shareholders)
      agendaList.push("Persetujuan Pengalihan Saham.");
    if (data.resolutions.management)
      agendaList.push("Persetujuan Perubahan Susunan Pengurus Perseroan.");
    if (data.resolutions.reappointment)
      agendaList.push(
        "Persetujuan Pengangkatan Kembali Susunan Pengurus Perseroan.",
      );

    agendaList.forEach((agenda) => {
      blocks.push({
        type: "list",
        bullet: "-",
        indentTabs: 0.5,
        runs: [{ text: agenda }],
      });
    });

    blocks.push({
      type: "p",
      runs: [
        {
          text: `Sehubungan dengan apa yang diuraikan di atas, penghadap bertindak dalam kedudukannya sebagaimana tersebut di atas dengan ini menyatakan keputusan acara Rapat yang telah diputuskan dengan suara bulat memutuskan dan menetapkan sebagai berikut:`,
        },
      ],
    });
  }

  let resIdx = isCircular ? 2 : 1;

  // Name and Domicile Changes (Pasal 1)
  if (data.resolutions.companyNameChange || data.resolutions.domicile) {
    const isBoth =
      data.resolutions.companyNameChange && data.resolutions.domicile;
    const isName = data.resolutions.companyNameChange;
    const isDomicile = data.resolutions.domicile;

    const newName = (data.targetCompanyName || data.companyName).toUpperCase();
    const currentDomicile =
      data.domicile ||
      data.oldDomicile ||
      (data as any).kedudukanPT ||
      (data as any).kotaKedudukan ||
      (data as any).city ||
      (data as any).kedudukan ||
      data.oldAddress?.city ||
      data.newAddress?.city ||
      (data as any).address?.city ||
      "";

    const areaNew = data.resolutions.domicile
      ? (data.newAddress?.city || currentDomicile || "..........")
      : (currentDomicile || data.newAddress?.city || "..........");

    let subject = "Nama dan Tempat Kedudukan Perseroan";
    if (isName && !isDomicile) subject = "Nama Perseroan";
    if (!isName && isDomicile) subject = "Tempat Kedudukan Perseroan";

    blocks.push({
      type: "p",
      number: resIdx++,
      runs: [
        {
          text: `Menyetujui dan memutuskan untuk mengubah ketentuan Pasal 1 ayat (1) Anggaran Dasar Perseroan mengenai ${subject}, sehingga selanjutnya menjadi berbunyi sebagai berikut :`,
        },
      ],
    });

    blocks.push({
      type: "divider",
      text: "Pasal 1",
    });

    blocks.push({
      type: "p",
      subNumber: 1,
      runs: [
        { text: `Perseroan ini bernama ` },
        { text: `"${formatCompanyName(newName)}"`, bold: true },
        {
          text: ` (selanjutnya dalam Anggaran Dasar ini cukup disebut dengan “Perseroan”), berkedudukan di `,
        },
        { text: toTitleCase(areaNew), bold: true },
        { text: `.` },
      ],
    });
  }

  // Domicile Change Resolution (if not just Pasal 1 update)
  if (data.resolutions.domicile) {
    blocks.push({
      type: "p",
      number: resIdx++,
      runs: [
        {
          text: `Menyetujui dan memutuskan untuk mengubah tempat kedudukan Perseroan, yang semula berkedudukan di `,
        },
        { text: toTitleCase(data.domicile || data.oldDomicile || data.oldAddress?.city || data.kedudukanPT || "..."), bold: true },
        { text: ` menjadi berkedudukan di ` },
        { text: toTitleCase(data.newAddress?.city || "..."), bold: true },
        { text: `.` },
      ],
    });
  }

  // Address Change Resolution
  if (data.resolutions.address) {
    blocks.push({
      type: "p",
      number: resIdx++,
      runs: [
        {
          text: `Menyetujui dan memutuskan untuk mengubah alamat lengkap Perseroan, yang semula beralamat di `,
        },
        {
          text: formatAddress(formatFullAddressData(data.oldAddress)),
          bold: true,
        },
        { text: ` menjadi beralamat di ` },
        {
          text: formatAddress(formatFullAddressData(data.newAddress)),
          bold: true,
        },
        { text: `.` },
      ],
    });
  }

  // Maksud dan Tujuan
  if (data.resolutions.kbli) {
    blocks.push({
      type: "p",
      number: resIdx++,
      runs: [
        {
          text: `Menyetujui dan memutuskan untuk mengubah ketentuan Pasal 3 ayat (1) dan ayat (2) Anggaran Dasar Perseroan mengenai Maksud dan Tujuan serta Kegiatan Usaha, sehingga selanjutnya menjadi berbunyi sebagai berikut :`,
        },
      ],
    });

    // 1) Maksud dan Tujuan → sesuai CONTOH11.docx: ind left=567, hanging=283 → subNumber, indentTabs=0
    blocks.push({
      type: "p",
      subNumber: 1,
      indentTabs: 0,
      runs: [
        { text: `Maksud dan Tujuan Perseroan adalah berusaha dalam bidang :` },
      ],
    });

    // Kategori KBLI → sesuai CONTOH11.docx: ind left=851, hanging=283 → list bullet '-', indentTabs=3 (else branch)
    const categories = Array.from(
      new Set(
        data.kbliItems.map((k) =>
          formatKbliCategory(k.categoryLetter, k.categoryName),
        ),
      ),
    ).filter(Boolean) as string[];
    categories.forEach((cat) => {
      blocks.push({
        type: "list",
        bullet: "-",
        indentTabs: 1.5,
        runs: [{ text: cat }],
      });
    });

    // 2) Untuk mencapai → sesuai CONTOH11.docx: ind left=567, hanging=284 → subNumber, indentTabs=0
    blocks.push({
      type: "p",
      subNumber: 2,
      indentTabs: 0,
      runs: [
        {
          text: `Untuk mencapai maksud dan tujuan tersebut diatas, perseroan dapat melaksanakan kegiatan usaha sebagai berikut :`,
        },
      ],
    });

    data.kbliItems.forEach((kbli) => {
      // Nama KBLI → sesuai CONTOH11.docx: ind left=851, hanging=284, tab kiri 1560 → indentTabs=3 (else branch → left=851)
      blocks.push({
        type: "list",
        bullet: "-",
        indentTabs: 1.0,
        runs: [{ text: `${kbli.code} - ${kbli.name};`, bold: true }],
      });

      // Deskripsi KBLI: split menjadi paragraph terpisah per baris.
      // Tangani dua format yang mungkin dari sumber data:
      //   1) Newline eksplisit: "teks\n- bullet satu\n- bullet dua"
      //   2) Newline di-collapse jadi spasi: "teks - bullet satu; - bullet dua"
      const parsedLines = parseKbliDescription(kbli.description);
      parsedLines.forEach((line) => {
        if (line.isBullet) {
          blocks.push({
            type: "list",
            bullet: "-",
            indentTabs: 1.5,
            runs: [{ text: line.text }],
          });
        } else {
          blocks.push({
            type: "p",
            indentTabs: 0.668,
            kbliDesc: true,
            runs: [{ text: line.text }],
          });
        }
      });
    });
  }

  // Capital changes
  if (data.resolutions.capitalBase || data.resolutions.capitalBaseDecrease) {
    const isIncrease = data.resolutions.capitalBase;
    const oldBase = data.originalCapitalBase;
    const newBase = data.targetCapitalBase;
    const oldShares = data.originalAuthorizedShares;
    const newShares =
      data.originalSharePrice > 0
        ? data.targetCapitalBase / data.originalSharePrice
        : 0;

    blocks.push({
      type: "p",
      number: resIdx++,
      runs: [
        {
          text: `Menyetujui untuk ${isIncrease ? "meningkatkan" : "menurunkan"} Modal Dasar Perseroan, yang semula sebesar Rp. ${formatNumber(oldBase)},- terbagi atas ${formatNumber(oldShares)} lembar saham, masing-masing saham bernilai nominal Rp. ${formatNumber(data.originalSharePrice)},-, menjadi sebesar Rp. ${formatNumber(newBase)},- terbagi atas ${formatNumber(newShares)} lembar saham, masing-masing saham bernilai nominal Rp. ${formatNumber(data.originalSharePrice)},-.`,
        },
      ],
    });
  }

  if (data.resolutions.capitalPaid || data.resolutions.capitalPaidDecrease) {
    const isIncrease = data.resolutions.capitalPaid;
    const oldPaid = data.originalCapitalPaid;
    const newPaid = data.targetCapitalPaid;
    const oldShares = data.originalTotalShares;
    const newShares =
      data.originalSharePrice > 0
        ? data.targetCapitalPaid / data.originalSharePrice
        : 0;

    blocks.push({
      type: "p",
      number: resIdx++,
      runs: [
        {
          text: `Menyetujui untuk ${isIncrease ? "meningkatkan" : "menurunkan"} Modal Ditempatkan dan Disetor dalam Perseroan, yang semula sebesar Rp. ${formatNumber(oldPaid)},- yang terbagi menjadi sejumlah ${formatNumber(oldShares)} lembar saham, menjadi sebesar Rp. ${formatNumber(newPaid)},- yang terbagi menjadi sejumlah ${formatNumber(newShares)} lembar saham.`,
        },
      ],
    });

    if (isIncrease) {
      const newDeposits =
        data.capitalSubscriptionsNew && data.capitalSubscriptionsNew.length > 0
          ? data.capitalSubscriptionsNew.map((item) => {
              const fs =
                data.finalShareholders?.find(
                  (s) =>
                    s.name?.toUpperCase().trim() ===
                    item.subscriberName?.toUpperCase().trim(),
                ) ||
                data.shareholders?.find(
                  (s) =>
                    s.name?.toUpperCase().trim() ===
                    item.subscriberName?.toUpperCase().trim(),
                );
              return {
                name: item.subscriberName,
                depositedShares: item.sharesCount,
                valueRp: item.sharesCount * (data.originalSharePrice || 0),
                fs,
              };
            })
          : data.finalShareholders
              .map((fs) => {
                const originalFs = data.shareholders.find(
                  (s) => s.id === fs.linkedPartyId || s.name === fs.name,
                );
                const originalShares = originalFs ? originalFs.sharesOwned : 0;

                let sharesFromTransfer = 0;
                let sharesToTransfer = 0;

                if (data.shareTransfers) {
                  data.shareTransfers.forEach((t) => {
                    const shares = Number(t.sharesTransferred || t.shares || 0);
                    if (
                      t.toShareholderId &&
                      (t.toShareholderId === fs.id || (fs.linkedPartyId && t.toShareholderId === fs.linkedPartyId))
                    )
                      sharesFromTransfer += shares;
                    if (
                      t.fromShareholderId &&
                      (t.fromShareholderId === fs.id || (fs.linkedPartyId && t.fromShareholderId === fs.linkedPartyId))
                    )
                      sharesToTransfer += shares;
                  });
                }

                const expectedShares =
                  originalShares + sharesFromTransfer - sharesToTransfer;
                const newlyDepositedShares = fs.sharesOwned - expectedShares;
                const valueRp = newlyDepositedShares * data.originalSharePrice;

                return {
                  name: fs.name,
                  depositedShares: newlyDepositedShares,
                  valueRp,
                  fs,
                };
              })
              .filter((d) => d.depositedShares > 0);

      if (newDeposits.length > 0) {
        blocks.push({
          type: "p",
          indent: true, // left=284 sesuai XML contoh_ke_2.docx
          runs: [
            {
              text: `Bahwa pengeluaran saham-saham baru tersebut di atas, telah diambil bagian dan disetor penuh secara tunai melalui kas Perseroan oleh masing - masing pemegang saham dengan rincian sebagai berikut :`,
            },
          ],
        });

        newDeposits.forEach((d) => {
          const nameKey = stripSalutation(d.name);
          const normNameKey = (nameKey || "")
            .toUpperCase()
            .split(",")[0]
            .replace(/[^A-Z0-9]/g, "");
          const isAlreadyDescribed = fullyDescribedNames.has(nameKey) || (normNameKey && fullyDescribedNames.has(normNameKey));

          let fullName = "";
          const salutation = (d.fs?.salutation || "Tuan").trim();
          const cleanName = nameKey;

          if (isAlreadyDescribed) {
            fullName = `${salutation.toUpperCase()} ${cleanName}, tersebut di atas`;
          } else {
            let detailsText = "";
            if (d.fs) {
              const tglLahirHuruf = d.fs.birthDate
                ? dateToWords(d.fs.birthDate)
                : "";
              const tglLahirAngka = d.fs.birthDate
                ? formatDateStr(d.fs.birthDate)
                : "";
              detailsText = formatPersonDetails(
                d.fs,
                tglLahirAngka,
                tglLahirHuruf,
                true, // selalu format Akta (lihat catatan baris ~259)
                false,
                isCircular
              );
            } else {
              detailsText = `, lahir di Bandung, pada tanggal 15-07-1991 (lima belas Juli seribu sembilan ratus sembilan puluh satu), Warga Negara Indonesia, Wiraswasta, bertempat tinggal di Kabupaten Bandung Barat, Jalan Sukaresmi V Nomor 17, Rukun Tetangga 005, Rukun Warga 005, Kelurahan Mekarwangi, Kecamatan Lembang, pemegang Kartu Tanda Penduduk Nomor ...`;
            }
            fullName = `${salutation.toUpperCase()} ${cleanName}${expandAbbreviations(detailsText)}`;

            fullyDescribedNames.add(nameKey);
            if (normNameKey) {
              fullyDescribedNames.add(normNameKey);
            }
          }

          blocks.push({
            type: "shareholder-list",
            bullet: "-",
            name: fullName,
            sharesText: `sebanyak ${formatNumber(d.depositedShares)}${w(d.depositedShares, "shares")} lembar saham`,
            rpText: `atau senilai Rp. ${formatNumber(d.valueRp)},-${w(d.valueRp, "rupiah")};`,
          });
        });
      }
    }
  }

  // Shareholders change
  if (data.resolutions.shareholders) {
    const activeTransfers = (data.shareTransfers && data.shareTransfers.length > 0)
      ? data.shareTransfers
      : (data.shareTransfersNew || []);

    const totalTransferredShares = activeTransfers.reduce(
      (sum, t) => sum + Number(t.sharesTransferred || t.shares || 0),
      0,
    );

    const transferTypesRaw = activeTransfers.map((t) => {
      const rawType = (t.type || t.transferType || "jual beli").toString().toLowerCase();
      return rawType.includes("hibah") ? "hibah" : "jual beli";
    });

    const hasHibah = transferTypesRaw.some((t) => t.includes("hibah"));
    const hasJualBeli = transferTypesRaw.some((t) => t.includes("jual beli"));

    const transferText =
      hasHibah && hasJualBeli
        ? "hibah dan jual beli"
        : hasHibah
          ? "hibah"
          : "jual beli";

    // Check if transferor(s) transferred all their shares (sisa 0)
    let isEntireTransfer = totalTransferredShares === totalShares;
    if (!isEntireTransfer && activeTransfers.length > 0) {
      // Check if for all transferors, their total transferred shares equal their owned shares
      const transferorSums: Record<string, number> = {};
      activeTransfers.forEach((t) => {
        const key = t.fromShareholderId || t.fromName || 'key';
        transferorSums[key] = (transferorSums[key] || 0) + Number(t.sharesTransferred || t.shares || 0);
      });
      const allFullyTransferred = Object.entries(transferorSums).every(([key, qty]) => {
        const sh = data.shareholders.find(s => s.id === key || s.name === key);
        return sh ? sh.sharesOwned <= qty : false;
      });
      if (allFullyTransferred && Object.keys(transferorSums).length > 0) {
        isEntireTransfer = true;
      }
    }

    const sahamText = isEntireTransfer ? "seluruh saham" : "sebagian saham";

    blocks.push({
      type: "p",
      number: resIdx++,
      runs: [
        {
          text: `Menyetujui pengalihan ${sahamText} secara ${transferText} dengan rincian sebagai berikut :`,
        },
      ],
    });

    activeTransfers.forEach((t) => {
      let from: any = null;
      if (t.fromShareholderId) {
        from = data.shareholders.find((s) => s.id === t.fromShareholderId || (s.linkedPartyId && s.linkedPartyId === t.fromShareholderId));
      }
      if (!from && t.fromName) {
        from = data.shareholders.find((s) => s.name && s.name.trim().toUpperCase() === t.fromName.trim().toUpperCase());
      }
      if (!from) {
        from = {
          name: t.fromName || "PEMILIK SAHAM",
          salutation: "Tuan",
          nationality: "Indonesia"
        } as any;
      }

      let to: any = null;
      if (t.toShareholderId) {
        to = data.shareholders.find((s) => s.id === t.toShareholderId || (s.linkedPartyId && s.linkedPartyId === t.toShareholderId)) ||
             data.finalShareholders.find((s) => s.id === t.toShareholderId || (s.linkedPartyId && s.linkedPartyId === t.toShareholderId));
      }
      if (!to && t.toName) {
        to = data.shareholders.find((s) => s.name && s.name.trim().toUpperCase() === t.toName.trim().toUpperCase()) ||
             data.finalShareholders.find((s) => s.name && s.name.trim().toUpperCase() === t.toName.trim().toUpperCase());
      }
      if (!to && t.toDetail) {
        to = t.toDetail;
      }
      if (!to) {
        to = {
          name: t.toName || "PENERIMA SAHAM",
          salutation: t.toSalutation || "Tuan",
          nik: t.toNik || "",
          nationality: "Indonesia"
        } as any;
      }

      const sharesCount = Number(t.sharesTransferred || t.shares || 0);
      const sharePrice = data.originalSharePrice || 0;
      const valRp = sharesCount * sharePrice;

      const rawItemType = (t.type || t.transferType || "").toString().toLowerCase();
      const isHibahSingle = rawItemType.includes("hibah");
      const itemMethodText = isHibahSingle ? "secara hibah" : "secara jual beli";

      blocks.push({
        type: "list",
        bullet: "-",
        indentTabs: 1.0,
        runs: [
          ...getPersonDetailRuns({ person: from, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }),
          {
            text: ` mengalihkan ${itemMethodText} sebanyak ${formatNumber(sharesCount)}${w(sharesCount, "shares")} lembar saham perseroan atau senilai Rp ${formatNumber(valRp)},-${w(valRp, "rupiah")} kepada `,
          },
          ...getPersonDetailRuns({ person: to, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }),
          { text: `.` },
        ],
      });
    });
  }

  // Final shareholders list (print if either shareholders or capital structure changes)
  if (
    data.resolutions.shareholders ||
    data.resolutions.capitalPaid ||
    data.resolutions.capitalPaidDecrease ||
    data.resolutions.capitalBase ||
    data.resolutions.capitalBaseDecrease
  ) {
    if (!data.resolutions.shareholders) {
      blocks.push({
        type: "p",
        number: resIdx++,
        runs: [
          {
            text: `Sehingga merubah susunan pemegang saham perseroan menjadi sebagai berikut :`,
          },
        ],
      });
    } else {
      blocks.push({
        type: "p",
        indent: true,
        runs: [
          {
            text: `Sehingga merubah susunan pemegang saham perseroan menjadi sebagai berikut :`,
          },
        ],
      });
    }

    data.finalShareholders.forEach((fs) => {
      if (fs.sharesOwned === 0) return;
      const fsTotal = fs.sharesOwned * data.originalSharePrice;
      const fsNameUpper = (fs.name || "").toUpperCase().trim();
      const fsSalUpper = (fs.salutation || "").toUpperCase().trim();
      const isBadanHukum =
        (fs.nationalityType as any) === "BADAN_HUKUM" ||
        fsSalUpper === "PT" ||
        fsSalUpper === "PERSEROAN TERBATAS" ||
        fsSalUpper === "BADAN HUKUM" ||
        fsSalUpper === "CV" ||
        fsSalUpper === "YAYASAN" ||
        fsNameUpper.startsWith("PT ") ||
        fsNameUpper.startsWith("PT.") ||
        fsNameUpper.startsWith("PERSEROAN TERBATAS") ||
        fsNameUpper.startsWith("CV ") ||
        fsNameUpper.startsWith("YAYASAN");

      blocks.push({
        type: "shareholder-list",
        bullet: "-",
        salutation: isBadanHukum ? "" : fs.salutation || "Tuan",
        name: fs.name.toUpperCase(),
        sharesText: `: ${formatNumber(fs.sharesOwned)}${w(fs.sharesOwned, "shares")} lembar saham`,
        rpText: `atau senilai Rp. ${formatNumber(fsTotal)},-${w(fsTotal, "rupiah")};`,
      });
    });
  }

  // Management change
  if (data.resolutions.management || data.resolutions.reappointment) {
    const isReappointment = data.resolutions.reappointment;

    const deduplicateManagers = <T extends { name?: string; position?: string; [key: string]: any }>(managers: T[]): T[] => {
      const map = new Map<string, T>();
      for (const m of managers) {
        if (!m || !m.name) continue;
        const clean = stripSalutation(m.name).trim().toUpperCase();
        if (!clean) continue;
        if (!map.has(clean)) {
          map.set(clean, m);
        } else {
          const existing = map.get(clean)!;
          const existingPos = (existing.position || "").trim().toUpperCase();
          const newPos = (m.position || "").trim().toUpperCase();
          if ((!existingPos || existingPos === "PENGURUS") && newPos && newPos !== "PENGURUS") {
            map.set(clean, { ...existing, ...m, position: m.position });
          } else {
            map.set(clean, { ...m, ...existing });
          }
        }
      }
      return Array.from(map.values());
    };

    const oldManagers = deduplicateManagers([
      ...(data.oldManagementItems || []).map((om) => ({
        ...om,
        position: om.position || "Pengurus",
      })),
      ...data.shareholders
        .filter((s) => s.isManagement)
        .map((s) => ({ ...s, position: s.managementPosition || "Pengurus" })),
    ]);

    let newManagers = deduplicateManagers([
      ...(data.newManagementItems || []),
      ...(data.finalShareholders && data.finalShareholders.length > 0
        ? data.finalShareholders
        : data.shareholders
      )
        .filter((s) => s.isManagement)
        .map((s) => ({ ...s, position: s.managementPosition || "Pengurus" })),
    ]);

    if (isReappointment) {
      let oldExpiredDateStr = "16 Juni 2026";
      if (data.reappointmentOldExpiredDate) {
        oldExpiredDateStr = formatAktaDate(data.reappointmentOldExpiredDate);
      } else if (data.signingDate) {
        oldExpiredDateStr = formatAktaDate(data.signingDate);
      }

      let startDateStr = oldExpiredDateStr;
      if (data.reappointmentStartDate) {
        startDateStr = formatAktaDate(data.reappointmentStartDate);
      }

      let endDateStr = "16 Juni 2031";
      if (data.reappointmentEndDate) {
        endDateStr = formatAktaDate(data.reappointmentEndDate);
      } else {
        const baseDate =
          data.reappointmentStartDate ||
          data.reappointmentOldExpiredDate ||
          data.signingDate;
        if (baseDate) {
          const d = new Date(baseDate);
          if (!isNaN(d.getTime())) {
            d.setFullYear(d.getFullYear() + 5);
            const mm = String(d.getMonth() + 1).padStart(2, "0");
            const dd = String(d.getDate()).padStart(2, "0");
            const targetDate = `${d.getFullYear()}-${mm}-${dd}`;
            endDateStr = formatAktaDate(targetDate);
          }
        }
      }

      blocks.push({
        type: "p",
        number: resIdx++,
        runs: [
          {
            text: `Menyetujui dan memutuskan untuk menerima kinerja pengurus perseroan yang telah habis masa jabatannya pada tanggal ${oldExpiredDateStr} serta membebaskan semua tanggung jawab selama kinerja dalam perseroan (acquit et de change), dan mengangkat kembali pengurus yaitu:`,
          },
        ],
      });

      const reappSel = (data as any).reappointmentSelection as any[] | undefined;
      const finalReappointed = deduplicateManagers(
        reappSel && reappSel.length > 0
          ? reappSel
              .filter((x) => x.selected)
              .map((x) => ({
                name: (x.newName || x.name || "").trim(),
                position: (x.newPosition || x.position || "Pengurus").trim(),
              }))
              .filter((x) => x.name)
          : newManagers,
      );
      finalReappointed.sort(
        (a, b) => getPosRank(a.position) - getPosRank(b.position),
      );

      finalReappointed.forEach((m) => {
        blocks.push({
          type: "management-list",
          position: m.position,
          name: m.name.toUpperCase(),
        });
      });

      blocks.push({
        type: "p",
        indentTabs: 0.334,
        runs: [
          {
            text: `Susunan pengurus perseroan tersebut berlaku mulai tanggal ${startDateStr} sampai dengan ${endDateStr}.`,
          },
        ],
      });
    } else {
      const changeType = data.managementChangeType || "ALL_DISMISSED";
      let managersToDismiss = [];
      let managersToAppoint = [];

      // Priority: use explicit lists if populated
      const hasExplicitDismissals =
        data.managementDismissals && data.managementDismissals.length > 0;
      const hasExplicitAppointments =
        data.managementAppointments && data.managementAppointments.length > 0;

      if (hasExplicitDismissals || hasExplicitAppointments) {
        const candidatePeople = [
          ...(data.shareholders || []),
          ...(data.oldManagementItems || []),
          ...((data as any).managementItems || []),
          ...(data.finalShareholders || []),
          ...((data as any).presentAttendees || []),
        ];

        const findPerson = (item: { nik?: string; name?: string }) => {
          if (!item) return null;
          if (item.nik && String(item.nik).trim()) {
            const cleanNik = String(item.nik).trim();
            const matchByNik = candidatePeople.find(
              (s) => s && s.nik && String(s.nik).trim() === cleanNik
            );
            if (matchByNik) return matchByNik;
          }
          if (item.name && String(item.name).trim()) {
            const cleanName = stripSalutation(String(item.name)).trim().toUpperCase();
            const matchByName = candidatePeople.find(
              (s) => s && s.name && stripSalutation(String(s.name)).trim().toUpperCase() === cleanName
            );
            if (matchByName) return matchByName;
          }
          return null;
        };

        if (hasExplicitDismissals) {
          managersToDismiss = deduplicateManagers(
            data.managementDismissals
              .filter((d) => d && d.name && String(d.name).trim() !== "")
              .map((d) => {
                const person = findPerson(d);
                return {
                  ...person,
                  name: d.name,
                  salutation: person?.salutation || d.salutation || 'Tuan',
                  position: d.position,
                };
              })
          );
        }
        if (hasExplicitAppointments) {
          managersToAppoint = deduplicateManagers(
            data.managementAppointments
              .filter((a) => a && a.name && String(a.name).trim() !== "")
              .map((a) => {
                const person = findPerson(a);
                return {
                  ...person,
                  name: a.name,
                  salutation: person?.salutation || a.salutation || 'Tuan',
                  position: a.position,
                };
              })
          );
        }

        // If they used explicit lists, the NEW composition is:
        // (Old Managers - Dismissed - Appointed) + Appointed
        const dismissedNames = new Set(
          (data.managementDismissals || []).map((d) =>
            stripSalutation(d.name || "").toUpperCase().trim(),
          ),
        );
        const appointedNames = new Set(
          (data.managementAppointments || []).map((a) =>
            stripSalutation(a.name || "").toUpperCase().trim(),
          ),
        );
        newManagers = deduplicateManagers([
          ...oldManagers.filter(
            (om) => !dismissedNames.has(stripSalutation(om.name || "").toUpperCase().trim()) &&
                    !appointedNames.has(stripSalutation(om.name || "").toUpperCase().trim()),
          ),
          ...managersToAppoint,
        ]);
      } else if (changeType === "PARTIAL_CHANGE") {
        // Logic from user: only dismiss those who leave or change position
        managersToDismiss = deduplicateManagers(oldManagers.filter(
          (om) =>
            !newManagers.some(
              (nm) =>
                stripSalutation(nm.name || "").toUpperCase().trim() === stripSalutation(om.name || "").toUpperCase().trim() &&
                nm.position.toUpperCase().trim() ===
                  om.position.toUpperCase().trim(),
            ),
        ));
        managersToAppoint = deduplicateManagers(newManagers.filter(
          (nm) =>
            !oldManagers.some(
              (om) =>
                stripSalutation(om.name || "").toUpperCase().trim() === stripSalutation(nm.name || "").toUpperCase().trim() &&
                om.position.toUpperCase().trim() ===
                  nm.position.toUpperCase().trim(),
            ),
        ));
      } else {
        // ALL_DISMISSED
        managersToDismiss = oldManagers;
        managersToAppoint = newManagers;
      }

      managersToDismiss.sort(
        (a, b) => getPosRank(a.position) - getPosRank(b.position),
      );
      managersToAppoint.sort(
        (a, b) => getPosRank(a.position) - getPosRank(b.position),
      );

      // MANAGEMENT CHANGE BLOCKS
      if (managersToDismiss.length > 0 || managersToAppoint.length > 0) {
        let dismissalHasList = false;

        // DISMISSAL BLOCK
        if (managersToDismiss.length > 0) {
          const dismissedDirectors = managersToDismiss.filter((m) =>
            /direktur/i.test(m.position),
          );
          const dismissedCommissioners = managersToDismiss.filter((m) =>
            /komisaris/i.test(m.position),
          );

          if (
            dismissedDirectors.length > 0 &&
            dismissedCommissioners.length === 0
          ) {
            if (dismissedDirectors.length === 1) {
              const m = dismissedDirectors[0];
              blocks.push({
                type: "p",
                number: resIdx++,
                runs: [
                  { text: `Memberhentikan dengan hormat ` },
                  ...getPersonDetailRuns({ person: m, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }),
                  { text: `, dari jabatannya selaku Direktur Perseroan.` },
                ],
              });
            } else {
              dismissalHasList = true;
              blocks.push({
                type: "p",
                number: resIdx++,
                runs: [
                  {
                    text: `Memberhentikan dengan hormat anggota Direksi Perseroan, yaitu:`,
                  },
                ],
              });
              dismissedDirectors.forEach((m, idx) => {
                blocks.push({
                  type: "list",
                  bullet: `${idx + 1}.`,
                  indentTabs: 0.8,
                  runs: [...getPersonDetailRuns({ person: m, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }), { text: `;` }],
                });
              });
            }
          } else if (
            dismissedDirectors.length === 0 &&
            dismissedCommissioners.length > 0
          ) {
            if (dismissedCommissioners.length === 1) {
              const m = dismissedCommissioners[0];
              blocks.push({
                type: "p",
                number: resIdx++,
                runs: [
                  { text: `Memberhentikan dengan hormat ` },
                  ...getPersonDetailRuns({ person: m, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }),
                  { text: `, dari jabatannya selaku Komisaris Perseroan.` },
                ],
              });
            } else {
              dismissalHasList = true;
              blocks.push({
                type: "p",
                number: resIdx++,
                runs: [
                  {
                    text: `Memberhentikan dengan hormat anggota Dewan Komisaris Perseroan, yaitu:`,
                  },
                ],
              });
              dismissedCommissioners.forEach((m, idx) => {
                blocks.push({
                  type: "list",
                  bullet: `${idx + 1}.`,
                  indentTabs: 0.8,
                  runs: [...getPersonDetailRuns({ person: m, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }), { text: `;` }],
                });
              });
            }
          } else {
            // Both directors and commissioners dismissed
            dismissalHasList = true;
            blocks.push({
              type: "p",
              number: resIdx++,
              runs: [
                {
                  text: `Memberhentikan dengan hormat seluruh anggota Direksi dan Dewan Komisaris Perseroan, yaitu:`,
                },
              ],
            });

            if (dismissedDirectors.length > 0) {
              blocks.push({
                type: "p",
                indentTabs: 0.85,
                indentLeft: 720,
                runs: [{ text: `Direksi:` }],
              });
              dismissedDirectors.forEach((m) => {
                blocks.push({
                  type: "list",
                  bullet: `-`,
                  indentTabs: 0.8,
                  runs: [...getPersonDetailRuns({ person: m, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }), { text: `;` }],
                });
              });
            }
            if (dismissedCommissioners.length > 0) {
              blocks.push({
                type: "p",
                indentTabs: 0.85,
                indentLeft: 720,
                runs: [{ text: `Dewan Komisaris:` }],
              });
              dismissedCommissioners.forEach((m) => {
                blocks.push({
                  type: "list",
                  bullet: `-`,
                  indentTabs: 0.8,
                  runs: [...getPersonDetailRuns({ person: m, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }), { text: `;` }],
                });
              });
            }
          }

          blocks.push({
            type: "p",
            indentTabs: 0.85,
            indentLeft: 720,
            runs: [
              {
                text: `dengan ucapan terima kasih atas jasa-jasa dan pengabdian yang telah diberikan selama masa jabatannya dalam Perseroan, serta memberikan pelunasan dan pembebasan tanggung jawab sepenuhnya (acquit et de charge) atas tindakan pengurusan dan pengawasan yang telah dijalankan, sepanjang tindakan-tindakan tersebut tercermin dalam buku-buku serta laporan tahunan Perseroan.`,
              },
            ],
          });
        }

        // APPOINTMENT BLOCK
        if (managersToAppoint.length > 0) {
          const appointedDirectors = managersToAppoint.filter((m) =>
            /direktur/i.test(m.position),
          );
          const appointedCommissioners = managersToAppoint.filter((m) =>
            /komisaris/i.test(m.position),
          );

          if (
            appointedDirectors.length > 0 &&
            appointedCommissioners.length === 0
          ) {
            if (appointedDirectors.length === 1) {
              blocks.push({
                type: "p",
                number: managersToDismiss.length === 0 ? resIdx++ : undefined,
                indentTabs: managersToDismiss.length > 0 ? 0.85 : undefined,
                indentLeft: managersToDismiss.length > 0 ? 720 : undefined,
                runs: [
                  { text: `Mengangkat ` },
                  ...getPersonDetailRuns({ person: appointedDirectors[0], fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }),
                  {
                    text: `, sebagai ${appointedDirectors[0].position.toUpperCase()} Perseroan.`,
                  },
                ],
              });
            } else {
              blocks.push({
                type: "p",
                number: managersToDismiss.length === 0 ? resIdx++ : undefined,
                indentTabs: managersToDismiss.length > 0 ? 0.85 : undefined,
                indentLeft: managersToDismiss.length > 0 ? 720 : undefined,
                runs: [
                  {
                    text: `Mengangkat anggota Direksi Perseroan, dengan rincian sebagai berikut:`,
                  },
                ],
              });
              appointedDirectors.forEach((m, idx) => {
                blocks.push({
                  type: "list",
                  bullet: `${idx + 1}.`,
                  indentTabs: 0.8,
                  runs: [
                    ...getPersonDetailRuns({ person: m, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }),
                    { text: ` selaku ${m.position.toUpperCase()};` },
                  ],
                });
              });
            }
          } else if (
            appointedDirectors.length === 0 &&
            appointedCommissioners.length > 0
          ) {
            if (appointedCommissioners.length === 1) {
              blocks.push({
                type: "p",
                number: managersToDismiss.length === 0 ? resIdx++ : undefined,
                indentTabs: managersToDismiss.length > 0 ? 0.85 : undefined,
                indentLeft: managersToDismiss.length > 0 ? 720 : undefined,
                runs: [
                  { text: `Mengangkat ` },
                  ...getPersonDetailRuns({ person: appointedCommissioners[0], fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }),
                  {
                    text: `, sebagai ${appointedCommissioners[0].position.toUpperCase()} Perseroan.`,
                  },
                ],
              });
            } else {
              blocks.push({
                type: "p",
                number: managersToDismiss.length === 0 ? resIdx++ : undefined,
                indentTabs: managersToDismiss.length > 0 ? 0.85 : undefined,
                indentLeft: managersToDismiss.length > 0 ? 720 : undefined,
                runs: [
                  {
                    text: `Mengangkat anggota Dewan Komisaris Perseroan, dengan rincian sebagai berikut:`,
                  },
                ],
              });
              appointedCommissioners.forEach((m, idx) => {
                blocks.push({
                  type: "list",
                  bullet: `${idx + 1}.`,
                  indentTabs: 0.8,
                  runs: [
                    ...getPersonDetailRuns({ person: m, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }),
                    { text: ` selaku ${m.position.toUpperCase()};` },
                  ],
                });
              });
            }
          } else {
            blocks.push({
              type: "p",
              number: managersToDismiss.length === 0 ? resIdx++ : undefined,
              indentTabs: managersToDismiss.length > 0 ? 0.85 : undefined,
              indentLeft: managersToDismiss.length > 0 ? 720 : undefined,
              runs: [
                {
                  text: `Selanjutnya mengangkat Direksi dan Dewan Komisaris Perseroan, dengan rincian sebagai berikut :`,
                },
              ],
            });

            managersToAppoint.forEach((m, idx) => {
              blocks.push({
                type: "list",
                bullet: `${idx + 1}.`,
                indentTabs: 0.8,
                runs: [
                  ...getPersonDetailRuns({ person: m, fullyDescribedNames, isSirkuler: isCircular, useAktaFormat: true }),
                  { text: ` selaku ${m.position.toUpperCase()};` },
                ],
              });
            });
          }
        }

        // OUTPUT FINAL COMPOSITION
        blocks.push({
          type: "p",
          indentTabs: 0.85,
          indentLeft: 720,
          runs: [
            {
              text: `Sehingga susunan anggota Direksi dan Dewan Komisaris Perseroan menjadi sebagai berikut :`,
            },
          ],
        });

        const finalManagers = deduplicateManagers(newManagers);
        finalManagers.sort(
          (a, b) => getPosRank(a.position) - getPosRank(b.position),
        );

        finalManagers.forEach((m) => {
          blocks.push({
            type: "management-list",
            position: m.position.toUpperCase(),
            name: m.name.toUpperCase(),
          });
        });

        blocks.push({
          type: "p",
          indentTabs: 0.85, // → left=720 dxa
          indentLeft: 720,
          runs: [
            {
              text: `Masa jabatan anggota Direksi dan Dewan Komisaris tersebut di atas berlaku efektif terhitung sejak tanggal Keputusan ini ditetapkan, ${data.managementEffectiveUntil || "untuk jangka waktu sebagaimana yang ditentukan dalam Anggaran Dasar Perseroan"}, dengan tidak mengurangi hak Rapat Umum Pemegang Saham untuk memberhentikan sewaktu-waktu sesuai dengan ketentuan peraturan perundang-undangan yang berlaku.`,
            },
          ],
        });
      }
    }
  }

  blocks.push({
    type: "p",
    runs: [
      {
        text: `Penghadap menyatakan dengan ini menjamin akan kebenaran, keaslian dan kelengkapan identitas pihak-pihak yang namanya tersebut dalam akta ini dan seluruh dokumen yang menjadi dasar akta ini tanpa ada yang dikecualikan yang disampaikan kepada saya, Notaris, sehingga apabila dikemudian hari sejak ditandatanganinya akta ini timbul sengketa dengan nama dan dalam bentuk apapun yang disebabkan karena akta ini, maka pihak yang membuat keterangan dengan ini berjanji mengikatkan dirinya untuk bertanggung jawab dan bersedia menanggung resiko yang timbul dan dengan ini penghadap menyatakan dengan tegas membebaskan saya, Notaris, dan para saksi dari turut bertanggung jawab dan memikul baik sebagian maupun seluruhnya akibat hukum yang timbul karena sengketa tersebut.`,
      },
    ],
  });

  blocks.push({
    type: "p",
    runs: [
      {
        text: `Selanjutnya penghadap juga menyatakan telah mengerti, memahami dan menyetujui isi akta ini.`,
      },
    ],
  });

  if (isMinutes) {
    const effectiveMeetingEndTime = data.meetingEndTime || data.rupstMeetingEndTime;
    const meetingEndTimeStr = effectiveMeetingEndTime
      ? effectiveMeetingEndTime.replace(":", ".")
      : "14.00";
    const meetingEndTimeWords = timeToWords(effectiveMeetingEndTime || "14:00");

    blocks.push({
      type: "p",
      runs: [
        {
          text: `Rapat ditutup pada pukul ${meetingEndTimeStr} WIB (${meetingEndTimeWords} Waktu Indonesia Barat) oleh Ketua Rapat, setelah semua agenda rapat dibahas dan menghasilkan keputusan sebagaimana telah diputuskan peserta rapat yang hadir.`,
        },
      ],
    });
  }

  blocks.push(
    {
      type: "p",
      runs: [
        {
          text: `Dari segala sesuatu yang diuraikan tersebut di atas, maka saya, Notaris membuat Akta Pernyataan Keputusan ${isCircular ? "Para Pemegang Saham" : "Rapat"} ini untuk dapat dipergunakan sebagaimana mestinya.`,
        },
      ],
    }
  );

  const rawNotaryName = data.notaryName || "NUKANTINI PUTRI PARINCHA, SH., M.Kn";
  const ttdNotaryName = rawNotaryName
    .toUpperCase()
    .replace(/SARJANA HUKUM/gi, "SH.")
    .replace(/S\.H\./g, "SH.")
    .replace(/MAGISTER KENOTARIATAN/gi, "M.Kn")
    .replace(/M\.KN\./g, "M.Kn")
    .replace(/M\.KN/g, "M.Kn")
    .trim();
  const notarisTempat = toTitleCase(data.notaryDomicile || "Kabupaten Bandung Barat");

  blocks.push(
    ...createRupsClosing({
      notarisTempat: notarisTempat,
      saksi1Nama: expandAbbreviations(data.saksi1Nama || "Nendi Suhendi"),
      saksi1Text: expandAbbreviations(
        data.saksi1Lahir && data.saksi1Alamat && data.saksi1NIK
          ? `, lahir di ${toTitleCase(data.saksi1Lahir)}, Warga Negara Indonesia, bertempat tinggal di ${formatAddress(toTitleCase(data.saksi1Alamat.replace(/Sukaresmi Nomor 12/gi, "Sukaresmi Nomor 17")))}, pemegang Kartu Tanda Penduduk Nomor ${data.saksi1NIK}`
          : ", lahir di Bandung, Pada Tanggal Limabelas Juli Seribu Sembilan Ratus Sembilan Puluh Satu (15-07-1991), Warga Negara Indonesia, bertempat tinggal di Jalan Sukaresmi Nomor 17, Rukun Tetangga 005, Rukun Warga 005, Kecamatan Lembang, Desa Mekarwangi, pemegang Kartu Tanda Penduduk Nomor 3217011507910016"
      ),
      saksi2Nama: expandAbbreviations(data.saksi2Nama || "Siti Nur Azizah"),
      saksi2Text: expandAbbreviations(
        data.saksi2Lahir && data.saksi2Alamat && data.saksi2NIK
          ? `, lahir di ${toTitleCase(data.saksi2Lahir)}, Warga Negara Indonesia, bertempat tinggal di ${formatAddress(toTitleCase(data.saksi2Alamat))}, pemegang Kartu Tanda Penduduk Nomor ${data.saksi2NIK}`
          : ", lahir di Bandung, Pada Tanggal Tujuh Belas Desember Seribu Sembilan Ratus Sembilan Puluh Sembilan (17-12-1999), Warga Negara Indonesia, bertempat tinggal di Kabupaten Bandung, Jalan Lembah Pakar Timur II Kampung Sekebuluh Rukun Tetangga 001, Rukun Warga 004, Desa Ciburial, Kecamatan Cimenyan, pemegang Kartu Tanda Penduduk Nomor 3204065712990001"
      ),
      notaryName: ttdNotaryName,
    })
  );

  return blocks;
};