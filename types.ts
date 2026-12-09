export type UserRole = 'Super Admin' | 'Admin' | 'Staff';

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  level?: string;
  avatarId?: string;
  avatar_id?: string;
  avatar_gender?: 'MALE' | 'FEMALE';
  avatar_style?: string;
  avatar_variant?: string;
  avatar_image?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Address {
  province: string;
  city: string;
  fullAddress: string; // The specific street/no part
  rt: string;
  rw: string;
  kelurahan: string;
  kecamatan: string;
  postalCode?: string;
  phoneNumber?: string;
  email?: string;
}

export interface Person {
  personId: string;
  nik?: string | null;
  identityStatus?: 'PROVISIONAL' | 'VERIFIED';
  salutation: 'Tuan' | 'Nyonya' | 'Nona' | string;
  sapaan?: 'Tuan' | 'Nyonya' | 'Nona' | string;
  name: string;
  birthCity: string;
  birthPlace?: string;
  birthDate: string;
  nationalityType?: 'WNI' | 'WNA';
  nationality?: string;
  occupation: string;
  address: Address;
  rt?: string;
  rw?: string;
  province?: string;
  regency?: string;
  district?: string;
  village?: string;
  npwp?: string;
  passportNumber?: string;
  hasKitas?: boolean;
  kitasType?: 'KITAS' | 'KITAP' | 'NONE';
  kitasNumber?: string;
  phoneNumber?: string;
  email?: string;
  createdAt?: string;
  updatedAt?: string;
  documents?: PersonIdentityDocument[];
  companyReferences?: Array<{
    companyId: string;
    companyName: string;
    clientType: string;
    role: string;
    sharesOwned?: number;
  }>;
}

export interface PersonIdentityDocument {
  id: string;
  personId: string;
  docType: 'PASSPORT' | 'KTP' | 'KITAS' | 'KITAP' | string;
  docNumber: string;
  issuingCountry?: string;
  issueDate?: string;
  expiryDate?: string;
  isActive: boolean;
  verifiedStatus: 'PROVISIONAL' | 'VERIFIED';
  verifiedByUid?: string;
  verifiedAt?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CompanyPersonRole {
  id: string;
  personId: string;
  companyId: string;
  clientType?: string;
  companyName: string;
  roleCategory: 'SHAREHOLDER' | 'DIRECTOR' | 'COMMISSIONER' | 'PARTNER' | 'FOUNDER' | 'MANAGEMENT';
  positionTitle?: string;
  sourceRecordId?: string;
  updatedAt: string;
}

export interface PeopleMigrationConflict {
  conflictId: string;
  docType: string;
  docNumber?: string;
  conflictType: 'NIK_NAME_MISMATCH' | 'NAME_SPELLING_VARIATION' | 'DUPLICATE_PASSPORT' | 'PROVISIONAL_NEEDS_REVIEW' | string;
  existingPersonId?: string;
  incomingPayload: string;
  incomingSource?: string;
  resolutionStatus: 'PENDING' | 'RESOLVED' | 'REJECTED' | 'IGNORED';
  resolvedByUid?: string;
  resolvedByRole?: string;
  resolutionNotes?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface Shareholder {
  id: string;
  personId?: string;
  salutation: 'Tuan' | 'Nyonya' | 'Nona';
  name: string;
  birthCity: string;
  birthDate: string;
  nationality: string;
  nationalityType?: 'WNI' | 'WNA';
  occupation: string;
  address: Address;
  nik: string;
  passportNumber?: string;
  hasKitas?: boolean;
  kitasType?: 'KITAS' | 'KITAP' | 'NONE';
  kitasNumber?: string;
  sharesOwned: number;
  shareClassification?: string;
  email?: string;
  phoneNumber?: string;
  isExistingParty?: boolean;
  linkedPartyId?: string;
  isManagement?: boolean;
  managementPosition?: string;
  
  // Shareholder Type details
  shareholderType?: 'PERORANGAN' | 'BADAN_HUKUM';
  isForeign?: boolean;
  foreignCountry?: string;
  legalEntityType?: string;
  skNumber?: string;
  skDate?: string;
  skIssuer?: string;
  npwp?: string;
  linkedProfileId?: string;
  establishmentDeedNumber?: string;
  establishmentDeedDate?: string;
  establishmentNotary?: string;
  establishmentNotaryTitle?: string;
  establishmentNotaryDomicile?: string;
  establishmentSkNumber?: string;
  establishmentSkDate?: string;
  amendmentDeeds?: AmendmentDeed[];
  representativePosition?: string;
  representativeId?: string;
  representativeName?: string;
  
  // Acquisition details
  isAcquisition?: boolean;
  acquisitionType?: 'AJB' | 'HIBAH';
  acquisitionSourceId?: string;
  acquisitionShares?: number;

  isNewDeposit?: boolean;
  newDepositShares?: number;
  isPresent?: boolean;

  // Underage & Guardian details
  isUnderage?: boolean;
  guardianName?: string;
  guardianNik?: string;
  guardianSalutation?: 'Tuan' | 'Nyonya' | 'Nona';
  guardianRelationship?: 'AYAH KANDUNG' | 'IBU KANDUNG' | 'WALI' | string;
  guardianAddress?: Address;
  guardianBirthCity?: string;
  guardianBirthDate?: string;
  guardianNationalityType?: 'WNI' | 'WNA';
  guardianNationality?: string;
  guardianOccupation?: string;
  guardianPassportNumber?: string;
  guardianKitasNumber?: string;
  guardianKitasType?: 'KITAS' | 'KITAP' | 'NONE';

  // Proxy / Kuasa fields (for RUPS LB)
  isProxy?: boolean;       // true = pemegang saham dikuasakan ke orang lain
  proxyData?: {
    salutation: 'Tuan' | 'Nyonya' | 'Nona';
    name: string;
    position?: string;
    nik: string;
    birthCity: string;
    birthDate: string;
    occupation: string;
    address: {
      fullAddress: string;
      rt: string;
      rw: string;
      kelurahan: string;
      kecamatan: string;
      city: string;
      province: string;
      postalCode?: string;
    };
    proxyDeedDate: string;  // Tanggal Akta/Surat Kuasa
    representationType?: 'KUASA' | 'DIREKTUR_PT_LAIN';
    nationalityType?: 'WNI' | 'WNA';
    isForeign?: boolean;
    nationality?: string;
    passportNumber?: string;
    kitasNumber?: string;
    kitasType?: 'NONE' | 'KITAS' | 'KITAP';
    hasKitas?: boolean;
  };
}

export interface Guest {
  id: string;
  name: string;
  position?: string;
  salutation?: 'Tuan' | 'Nyonya' | 'Nona';
  birthCity?: string;
  birthDate?: string;
  nationalityType?: 'WNI' | 'WNA';
  nationality?: string;
  occupation?: string;
  address?: Address;
  nik?: string;
  passportNumber?: string;
  hasKitas?: boolean;
  kitasType?: 'KITAS' | 'KITAP' | 'NONE';
  kitasNumber?: string;
}

export interface RuangLingkupSkala {
  risiko: string;
  perizinan: string;
}

export interface RuangLingkupSkalaGroup {
  mikro: RuangLingkupSkala;
  kecil: RuangLingkupSkala;
  menengah: RuangLingkupSkala;
  besar: RuangLingkupSkala;
}

export interface RuangLingkup {
  deskripsi: string;
  skala: RuangLingkupSkalaGroup;
}

export interface KbliItem {
  id: string;
  code: string;
  name: string;
  description?: string;
  categoryLetter?: string;
  categoryName?: string;
  // New fields
  uraian?: string;
  ruangLingkup?: RuangLingkup[];
}

export interface ManagementItem {
  id: string;
  personId?: string;
  name: string;
  position: string;
  salutation?: 'Tuan' | 'Nyonya' | 'Nona';
  birthCity?: string;
  birthDate?: string;
  nationalityType?: 'WNI' | 'WNA';
  nationality?: string;
  occupation?: string;
  address?: Address;
  nik?: string;
  passportNumber?: string;
  kitasNumber?: string;
  isPresent?: boolean;
}

export interface ResolutionFlags {
  domicile: boolean;
  address: boolean;
  capitalBase: boolean;
  capitalPaid: boolean;
  capitalBaseDecrease: boolean;
  capitalPaidDecrease: boolean;
  reappointment: boolean;
  kbli: boolean;
  management: boolean;
  shareholders: boolean;
  companyNameChange: boolean;
}

export type DocumentType = 'CIRCULAR' | 'MINUTES';
export type ManagementChangeType = 'ALL_DISMISSED' | 'PARTIAL_CHANGE' | 'REAPPOINTMENT';

export interface ShareTransfer {
  id: string;
  type?: 'Jual Beli' | 'Hibah' | string;
  transferType?: 'AJB' | 'HIBAH' | string;
  fromShareholderId?: string;
  toShareholderId?: string;
  fromName?: string;
  toName?: string;
  sharesTransferred: number;
  shares?: number;
  toType?: 'EXISTING' | 'PRESENT' | 'NEW';
  toSalutation?: 'Tuan' | 'Nyonya' | 'Nona' | string;
  toNik?: string;
  toDetail?: Shareholder;
}

export interface SkSpDocument {
  id: string;
  type: 'SK' | 'SK_PENDIRIAN' | 'SK_PERUBAHAN' | 'SP' | 'SP_DATA_PERSEROAN' | 'SP_ANGGARAN_DASAR';
  number: string;
  date: string;
}

export interface AmendmentDeed {
  id: string;
  number: string;
  date: string;
  notary: string;
  notaryTitle?: string;
  notaryDomicile: string;
  skNumber: string; // Keep for legacy if needed, but skSpDocuments is preferred
  skDate: string;
  skSpDocuments: SkSpDocument[];
}

export interface CompanyRevision {
  revisionId: string;
  changedAt: string; // ISO String
  changedBy: string;
  projectCauseId?: string;
  reason: string;
  changes: {
    field: string;
    before: any;
    after: any;
  }[];
  deedNumber?: string;
  skNumber?: string;
  ahuNumber?: string;
}

export interface CompanyProfile extends Partial<CompanyData> {
  id: string;
  isArchived?: boolean;
  phoneNumber?: string;
  versionHistory?: CompanyRevision[];
  clientType?: 'PT' | 'CV' | 'YAYASAN' | 'PERKUMPULAN' | 'PERSEKUTUAN_FIRMA' | 'PERSEKUTUAN_PERDATA' | 'KOPERASI' | 'PMA' | 'PERORANGAN' | 'LAINNYA';
  createdAt?: string;
}

export interface CompanyData {
  id?: string;
  dontPullFromClient?: boolean;
  updatedAt?: string;
  documentType: DocumentType;
  companyName: string;
  clientType?: 'PT' | 'CV' | 'YAYASAN' | 'PERKUMPULAN' | 'PERSEKUTUAN_FIRMA' | 'PERSEKUTUAN_PERDATA' | 'KOPERASI' | 'PMA' | 'PERORANGAN' | 'LAINNYA';
  companyShortName?: string;
  targetCompanyName?: string;
  targetCompanyShortName?: string;
  companyType?: string;
  npwp?: string;
  email?: string;
  phoneNumber?: string;
  duration?: string;
  status?: string;

  oldDomicile: string;
  kedudukanPT?: string;
  domicile: string;
  domicileStyle?: 'KABUPATEN' | 'KOTA';
  oldAddress: Address;
  newAddress: Address;
  oldFullAddress: string; // Combined string for doc
  fullAddress: string;    // Combined string for doc
  kbliItems: KbliItem[];
  
  managementChangeType: ManagementChangeType;
  oldManagementItems: ManagementItem[];
  newManagementItems: ManagementItem[];
  managementEffectiveUntil: string;
  managementEffectiveUntilType?: 'AD' | 'MANUAL';
  managementEffectiveDate?: string;
  reappointmentOldExpiredDate?: string;
  reappointmentStartDate?: string;
  reappointmentEndDate?: string;
  
  originalTotalShares: number; // Paid-up share count
  originalAuthorizedShares: number; // New: Total base share count
  originalSharePrice: number;
  originalCapitalBase: number; // Total Authorized IDR
  originalCapitalPaid: number; // Total Paid-up IDR
  
  targetCapitalBase: number;
  targetCapitalPaid: number;
  capitalArticleNumber: string; // e.g. "4"
  domicileArticleNumber: string; // e.g. "1"
  
  representativeType: 'EXISTING' | 'MANUAL';
  authorizedRepresentativeId: string;
  manualRepresentative?: Shareholder;
  
  signingPlace: string;
  signingDate: string;
  
  aktaStartTime: string;
  meetingStartTime: string;
  meetingEndTime: string;
  meetingChair: string;
  meetingChairPosition?: string;
  invitationNumber?: string;
  invitationDate?: string;
  meetingAgenda: string;
  
  // Akta Pendirian
  establishmentDeedNumber: string;
  establishmentDeedDate: string;
  establishmentNotary: string;
  establishmentNotaryTitle?: string;
  establishmentNotaryDomicile: string;
  establishmentSkNumber: string;
  establishmentSkDate: string;

  // PIC Information
  picTitle?: 'Bapak' | 'Ibu' | string;
  picName?: string;
  picPhone?: string;
  picEmail?: string;
  picAddress?: string;

  // Akta Perubahan (legacy - to be replaced by amendmentDeeds)
  latestAmendmentDeedNumber: string;
  latestAmendmentDeedDate: string;
  latestAmendmentNotary: string;
  latestAmendmentSkNumber: string;
  latestAmendmentSkDate: string;

  // Multiple Amendment Deeds
  amendmentDeeds: AmendmentDeed[];

  shareholders: Shareholder[];
  guests: Guest[];
  selectedProfileId?: string;
  shareTransfers: ShareTransfer[]; // <--- NEW!
  finalShareholders: Shareholder[]; // Structure after change
  resolutions: ResolutionFlags;

  createDraftAktaRups?: boolean;
  draftAktaRupsNumber?: string;
  draftAktaRupsOrderNumber?: string;
  nomorUrut?: string;
  nomorAkta?: string;
  draftAktaRupsDate?: string;
  draftAktaRupsTime?: string;
  
  notarySelectionType?: 'saya' | 'manual';
  notaryName?: string;
  notaryTitle?: string;
  notaryDomicile?: string;
  notaryNumber?: string;
  notaryDate?: string;
  isReplacementNotary?: boolean;
  beneficialOwnerConsent?: boolean;
  
  documentStatus?: 'DRAFTING' | 'DRAFT NOTULEN DI KIRIM' | 'DRAFT AKTA DIKIRIM' | 'SUDAH CETAK AKTA' | 'SUDAH INPUT AHU' | 'SELESAI';

  // RUPST Extra Fields
  rupslbStatus?: 'Draft' | 'Final';
  rupstStatus?: 'Draft' | 'Final';
  rupstStreet?: string;
  rupstRt?: string;
  rupstRw?: string;
  rupstKelurahan?: string;
  rupstKecamatan?: string;
  rupstFiscalYear?: string;
  rupstNetProfit?: number;
  rupstDividendAmount?: number;
  rupstRetainedProfit?: number;
  rupstShowRetainedProfit?: boolean;
  rupstFinancialReportNumber?: string;
  rupstFinancialReportDate?: string;
  rupstFinancialReportSignatoryName?: string;
  rupstFinancialReportSignatoryPosition?: string;
  rupstStatementNeraca?: boolean;
  rupstStatementLabaRugi?: boolean;
  rupstStatementPerubahanEkuitas?: boolean;
  rupstStatementArusKas?: boolean;
  rupstStatementCatatan?: boolean;
  rupstStatementNamaAnggota?: boolean;
  rupstStatementGaji?: boolean;
  rupstNotulenNumber?: string;
  rupstMeetingEndTime?: string;
  rupstInvitationNumber?: string;
  rupstInvitationDate?: string;
  rupstAdArticle?: string;
  rupstAdParagraph?: string;
  rupstQuorumArticle?: string;
  rupstQuorumParagraph?: string;
  rupstAlasanAuditA?: boolean;
  rupstAlasanAuditB?: boolean;
  rupstAlasanAuditC?: boolean;
  rupstAlasanAuditD?: boolean;
  rupstAlasanAuditE?: boolean;
  rupstAlasanAuditF?: boolean;
  rupstIsAudited?: boolean;
  rupstNonAuditedUseKAP?: boolean;
  rupstQuestionA?: 'ya' | 'tidak';
  rupstQuestionB?: 'ya' | 'tidak';
  rupstQuestionC?: 'ya' | 'tidak';
  rupstQuestionD?: 'ya' | 'tidak';
  rupstQuestionE?: 'ya' | 'tidak';
  rupstQuestionF?: 'ya' | 'tidak';
  rupstKapName?: string;
  rupstKapLicenseNumber?: string;
  rupstKapExpiryDate?: string;
  rupstAuditReportNumber?: string;
  rupstAuditReportDate?: string;

  // Sirkuler Laporan Tahunan Extra Fields
  slHari?: string;
  slTanggalHuruf?: string;
  slAlasanAuditA?: boolean;
  slAlasanAuditB?: boolean;
  slAlasanAuditC?: boolean;
  slAlasanAuditD?: boolean;
  slAlasanAuditE?: boolean;
  slAlasanAuditF?: boolean;
  slLaporanNomor?: string;
  slLaporanTanggalHuruf?: string;
  slTahunBukuAkhirHuruf?: string;

  // Saksi
  saksi1Nama?: string;
  saksi1Lahir?: string;
  saksi1Alamat?: string;
  saksi1NIK?: string;
  saksi2Nama?: string;
  saksi2Lahir?: string;
  saksi2Alamat?: string;
  saksi2NIK?: string;

  managementDismissals?: ManagementDismissal[];
  managementAppointments?: ManagementAppointment[];
  shareTransfersNew?: ShareTransferItem[];
  capitalSubscriptionsNew?: CapitalSubscriptionItem[];
  rupstDividends?: RupstDividendDistribution[];
  rupstDividendPaymentDate?: string;
  rupstType?: 'sirkuler' | 'rapat';
  totalShares?: number;
  rupstReceiptNumber?: string;
  rupstReceiptDate?: string;
  fiscalYear?: number;
}

export interface RupstDividendDistribution {
  id: string;
  shareholderName: string;
  percentage: number;
  amount: number;
  paymentDate?: string;
}

export interface ManagementDismissal {
  id: string;
  salutation: 'Tuan' | 'Nyonya' | 'Nona';
  name: string;
  position: string;
  reason: 'DIBERHENTIKAN_DENGAN_HORMAT' | 'MENGUNDURKAN_DIRI';
  resignationDate?: string;
  replacementType?: 'PRESENT' | 'MANUAL';
  replacedByName?: string;
  replacedByPosition?: string;
  replacedBySalutation?: 'Tuan' | 'Nyonya' | 'Nona';
  replacedByNik?: string;
  replacedByDetail?: Shareholder;
}

export interface ManagementAppointment {
  id: string;
  salutation: 'Tuan' | 'Nyonya' | 'Nona';
  name: string;
  position: string;
  nik?: string;
  detail?: Shareholder;
}

export interface ShareTransferItem extends ShareTransfer {
  fromName: string;
  transferType: 'AJB' | 'HIBAH';
  toName: string;
  sharesTransferred: number;
  toType?: 'EXISTING' | 'PRESENT' | 'NEW';
  toSalutation?: 'Tuan' | 'Nyonya' | 'Nona' | string;
  toNik?: string;
  toDetail?: Shareholder;
}

export interface CapitalSubscriptionItem {
  id: string;
  subscriberName: string;
  sharesCount: number;
}

// --- NOTARY & INVOICE TYPES ---

export interface DeedGrantor {
  id?: string;
  name: string;
  birthCity?: string;
  birthDate?: string;
  nik?: string;
  address?: string;
  occupation?: string;
}

export interface DeedAppearer {
  id?: string;
  name: string;
  role?: 'Self' | 'Proxy' | 'Both' | 'SelfAndProxy';
  grantors?: DeedGrantor[];
  bertindakSebagai?: string;
  birthCity?: string;
  birthDate?: string;
  nik?: string;
  address?: string;
  occupation?: string;
  position?: string;
}

export interface Deed {
  id: string;
  orderNumber?: string;
  clientId?: string;
  clientName?: string;
  deedNumber?: string;
  number?: string;
  deedDate?: string;
  date?: string;
  deedTitle?: string;
  title?: string;
  category?: string;
  jobName?: string;
  grantors?: DeedGrantor[];
  appearers?: DeedAppearer[];
  picName?: string;
  notes?: string;
  createdAt?: number | string;
  updatedAt?: string;
}

export type PrivateDeedType = 'Legalisasi' | 'Waarmerking' | 'LEGALISASI' | 'WAARMERKING';

export interface PrivateDeed {
  id: string;
  number: string;
  registrationDate: string; // YYYY-MM-DD
  type: PrivateDeedType | string;
  description: string;
  parties: string[];
  picName?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProtestCheque {
  id: string;
  number: string;
  protestDate: string; // YYYY-MM-DD
  bankName: string;
  chequeNumber: string;
  amount: number;
  applicantName: string;
  drawerName: string;
  reason?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PaymentRecord {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  method?: string;
  refNumber?: string;
  notes?: string;
  recordedBy?: string;
}

export interface InvoiceItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  isTaxed?: boolean;
  taxRate?: number;
  discount?: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  clientName: string;
  clientType?: string;
  clientId?: string;
  clientSource?: 'local' | 'superapps';
  clientEmail?: string;
  clientPhone?: string;
  clientAddress?: string;
  issueDate: string; // YYYY-MM-DD
  dueDate?: string;  // YYYY-MM-DD
  status: 'UNPAID' | 'PAID' | 'DRAFT' | 'CANCELLED';
  items: InvoiceItem[];
  subtotal: number;
  taxAmount: number;
  taxRate?: number;
  discount?: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  currency?: string;
  projectId?: string;
  projectTitle?: string;
  projectIds?: string[];
  projectTitles?: string[];
  language?: 'id' | 'en';
  notes?: string;
  terms?: string;
  bankDetails?: {
    bankName: string;
    accountNumber: string;
    accountHolder: string;
    npwp?: string;
    swiftCode?: string;
  };
  paymentHistory?: PaymentRecord[];
  publicToken?: string;
  legacyPublicUrl?: string;
  thumbnailBase64?: string;
  previewImage?: string;
  quotationId?: string;
  quotationNumber?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Quotation {
  id: string;
  quotationNumber: string;
  date: string; // YYYY-MM-DD
  validUntil?: string; // YYYY-MM-DD
  clientId: string;
  clientName: string;
  clientAddress: string;
  clientPhone?: string;
  clientEmail?: string;
  clientSource?: 'local' | 'superapps';
  items: InvoiceItem[];
  subtotal: number;
  taxAmount?: number;
  taxRate?: number;
  discount?: number;
  totalAmount: number;
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED';
  notes?: string;
  jobTitle?: string;
  publicToken?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  projectId?: string;
  projectTitle?: string;
  projectIds?: string[];
  projectTitles?: string[];
  formatType?: 'standard' | 'letter';
  subject?: string;
  recipientHonorific?: string;
  sectionATitle?: string;
  sectionBTitle?: string;
  closingNote?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface OutgoingMail {
  id: string;
  mailNumber: string;
  date: string; // YYYY-MM-DD
  recipient: string;
  subject: string;
  attachmentCount?: number;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface IncomingMail {
  id: string;
  date: string; // YYYY-MM-DD
  mailNumber: string; // Nomor surat dari pengirim
  sender: string; // Surat Dari
  subject: string; // Perihal
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

// ==========================================
// GENERAL DOCUMENTS (SURAT JALAN & TANDA TERIMA) TYPES
// ==========================================

export type GeneralDocType = 'RECEIPT' | 'DELIVERY';

export interface GeneralDocumentItem {
  description: string;
  type: 'Asli' | 'Copy';
}

export interface GeneralDocumentData {
  id: string;
  docType: GeneralDocType;
  referenceNo: string;
  date: string;
  clientId: string;
  clientName: string;
  clientSource?: 'local' | 'superapps';
  clientPic?: string;
  clientAddress?: string;
  clientContact?: string;
  items: GeneralDocumentItem[];
  officerName: string;
  destination?: string;
  deliveryMethod?: string;
  trackingNumber?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  publicToken?: string;
}

export interface DepositNoteItem {
  id: string;
  depositNoteId?: string;
  description: string;
  amount: number;
  sortOrder?: number;
  createdAt?: string;
}

export interface DepositNote {
  id: string;
  depositNumber: string;
  date: string;
  clientId?: string;
  clientName: string;
  clientAddress?: string;
  recipientName?: string;
  paymentMethod?: string;
  totalAmount: number;
  hideQr?: boolean;
  notes?: string;
  items: DepositNoteItem[];
  createdAt?: string;
  updatedAt?: string;
}

export * from './src/types/agenda';

export type SidebarTabId = 'beranda' | 'agenda' | 'company_profile' | 'cv_profile' | 'data_terpusat' | 'notulen' | 'pendirian' | 'rupst' | 'perbaikan' | 'draft_akta_rups' | 'panduan' | 'kbli_mapping' | 'saran_kbli' | 'import_kbli' | 'kbli_2025' | 'peta_shp' | 'laporan' | 'whatsapp_settings' | 'projects' | 'project_detail' | 'user_management' | 'notary_reports' | 'laporan_ppat' | 'ppat_deeds' | 'kalkulator_ppat' | 'invoice' | 'financial_report' | 'quotation' | 'deeds' | 'private_deeds' | 'protest_cheque' | 'outgoing_mail' | 'incoming_mail' | 'stamp_settings' | 'delivery' | 'receipt' | 'products' | 'settings' | 'deposit_note' | 'ppat' | 'surat_bo' | 'webinar_dashboard' | 'webinar_participants' | 'webinar_settings' | 'formulir';

// ==========================================
// WEBINAR MODULE TYPES
// ==========================================

export type WebinarLeadStatus = 'baru' | 'dihubungi' | 'follow_up' | 'prospek' | 'klien' | 'tidak_dilanjutkan';

export interface WebinarParticipant {
  id: string;
  webinarId: string;
  name: string;
  whatsapp: string;
  email?: string;
  company?: string;
  position?: string;
  city?: string;
  attendance: string; // 'Ya, mengikuti' | 'Tidak'
  duration?: string;   // 'Sampai selesai' | 'Lebih dari 1 jam' | 'Kurang dari 1 jam'
  companyNeed?: string; // 'Belum ada kebutuhan' | 'Ada kebutuhan dalam waktu dekat' | 'Sedang mencari solusi' | 'Ingin konsultasi terlebih dahulu'
  topics?: string[];   // Array of strings
  followUp?: string;   // 'Ya, silakan hubungi saya' | 'Tidak untuk saat ini'
  preferredContactTime?: string; // 'Pagi' | 'Siang' | 'Sore' | 'Bebas'
  leadStatus: WebinarLeadStatus;
  notes?: string;
  ipAddress?: string;
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebinarSettings {
  id: string;
  title: string;
  subtitle: string;
  eventTitle: string;
  speaker: string;
  dateTime: string;
  description: string;
  materialUrl: string;
  isActive: boolean;
  slug: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface WebinarPublicInfo {
  title: string;
  subtitle: string;
  eventTitle: string;
  speaker: string;
  dateTime: string;
  description: string;
  isActive: boolean;
  slug: string;
}

export interface WebinarStats {
  total: number;
  hadir: number;
  tidakHadir: number;
  leads: number;
  dihubungi: number;
  prospek: number;
  klien: number;
  tidakDilanjutkan: number;
  byNeed: Record<string, number>;
  byTopic: Record<string, number>;
  byContactTime: Record<string, number>;
}

// ==========================================
// PENDIRIAN CV (PERSEKUTUAN KOMANDITER) TYPES
// ==========================================

export interface Pesero {
  id: string;
  personId?: string;
  salutation: 'Tuan' | 'Nyonya' | 'Nona';
  name: string;
  birthCity: string;
  birthDate: string;
  nationality?: string;
  nationalityType?: 'WNI' | 'WNA';
  occupation: string;
  address: {
    fullAddress: string;
    rt?: string;
    rw?: string;
    kelurahan?: string;
    kecamatan?: string;
    city?: string;
    province?: string;
  } | string;
  nik: string;
  role: 'PENGURUS' | 'KOMANDITER';   // Pengurus = Komplementer/Direktur, Komanditer = Pesero Pasif
  modalContribution: number;         // Nilai modal yang disetorkan pesero
}

export interface CVProfile {
  id?: string;
  updatedAt?: string;
  selectedProfileId?: string;
  nomorUrut?: string;
  jobType?: string;
  namaCV: string;                    // Nama CV (misal: "DWIJAYA TRIBAROKAH")
  kotaKedudukan: string;             // Kota/Kabupaten kedudukan CV
  alamatLengkapCV: string;          // Alamat lengkap kantor CV
  modalTotal: number;                // Total modal perseroan
  peseros: Pesero[];                 // Daftar pesero
  nomorAkta?: string;                // Nomor akta pendirian
  tanggal?: string;                  // Tanggal akta
  waktu?: string;                    // Waktu/jam penandatanganan akta
  notarisTempat?: string;            // Domicile / tempat kedudukan notaris
  notaryName?: string;
  notaryTitle?: string;
  notaryDomicile?: string;
  duration?: string;                 // Masa berdiri ("tidak terbatas")
  kbliItems: KbliItem[];
  mainActivityDescription?: string;
  TutupBukuTanggal?: string;          // Tanggal tutup buku (misal: "31 Desember")
  
  // Data Saksi
  saksi1Nama?: string;
  saksi1Lahir?: string;
  saksi1Alamat?: string;
  saksi1NIK?: string;
  saksi2Nama?: string;
  saksi2Lahir?: string;
  saksi2Alamat?: string;
  saksi2NIK?: string;
  
  documentStatus?: 'DRAFTING' | 'SUDAH CETAK AKTA' | 'SELESAI';
}

// ── PERUBAHAN CV ──────────────────────────────────────────────────────────
// Agenda perubahan anggaran dasar CV (masing-masing memetakan ke pasal
// anggaran dasar: nama/kedudukan → Pasal 1, jangka waktu → Pasal 2,
// KBLI → Pasal 3, modal → Pasal 4, pesero/pengurus → Pasal 5 (+ Pasal 6)).
export type PerubahanCVAgendaKey =
  | 'nama'
  | 'kedudukan'
  | 'kbli'
  | 'pesero'
  | 'pengurus'
  | 'modal'
  | 'jangkaWaktu';

export type PerubahanCVAgenda = Record<PerubahanCVAgendaKey, boolean>;

export const PERUBAHAN_CV_AGENDA_KEYS: PerubahanCVAgendaKey[] = [
  'nama',
  'kedudukan',
  'kbli',
  'pesero',
  'pengurus',
  'modal',
  'jangkaWaktu',
];

export const PERUBAHAN_CV_AGENDA_LABELS: Record<PerubahanCVAgendaKey, string> = {
  nama: 'Perubahan Nama CV',
  kedudukan: 'Perubahan Tempat Kedudukan & Alamat',
  kbli: 'Perubahan Maksud & Tujuan (KBLI)',
  pesero: 'Pesero Masuk / Keluar',
  pengurus: 'Perubahan Susunan Pengurus',
  modal: 'Perubahan Modal Perseroan',
  jangkaWaktu: 'Perubahan Jangka Waktu Berdirinya',
};

// Pasal anggaran dasar CV yang diubah tiap agenda.
export const PERUBAHAN_CV_AGENDA_PASAL: Record<PerubahanCVAgendaKey, number[]> = {
  nama: [1],
  kedudukan: [1],
  kbli: [3],
  pesero: [5],
  pengurus: [5, 6],
  modal: [4],
  jangkaWaktu: [2],
};

export function emptyPerubahanCVAgenda(): PerubahanCVAgenda {
  return {
    nama: false,
    kedudukan: false,
    kbli: false,
    pesero: false,
    pengurus: false,
    modal: false,
    jangkaWaktu: false,
  };
}

// Draft Akta Perubahan CV. Disimpan di koleksi 'pendirian_projects' seperti
// draft pendirian CV (satu jalur save/generate/Drive), dibedakan oleh
// jobType === 'perubahan_cv'. Bidang CVProfile (namaCV, kotaKedudukan,
// alamatLengkapCV, modalTotal, duration, kbliItems, peseros, nomorAkta,
// tanggal, waktu, notaris, saksi, ...) di tingkat atas adalah DATA BARU;
// oldData adalah keadaan CV sebelum perubahan.
export interface PerubahanCVData {
  id?: string;
  jobType: 'perubahan_cv';
  updatedAt?: string;
  createdAt?: string;
  selectedProfileId?: string;
  projectId?: string;
  // Rujukan akta pendirian asal (disebut di pembukaan akta perubahan).
  aktaPendirianNomor?: string;
  aktaPendirianTanggal?: string;
  aktaPendirianNotaris?: string;
  // Agenda yang diubah.
  agenda: PerubahanCVAgenda;
  // Keadaan CV sebelum perubahan.
  oldData: CVProfile;
  // Data baru — bidang CVProfile di tingkat atas (namaCV, kotaKedudukan,
  // alamatLengkapCV, modalTotal, duration, kbliItems, peseros, ...).
  namaCV: string;
  kotaKedudukan: string;
  alamatLengkapCV: string;
  modalTotal: number;
  duration?: string;
  kbliItems: KbliItem[];
  peseros: Pesero[];
  mainActivityDescription?: string;
  nomorAkta?: string;
  tanggal?: string;
  waktu?: string;
  notarisTempat?: string;
  notaryName?: string;
  notaryTitle?: string;
  notaryDomicile?: string;
  TutupBukuTanggal?: string;
  saksi1Nama?: string;
  saksi1Lahir?: string;
  saksi1Alamat?: string;
  saksi1NIK?: string;
  saksi2Nama?: string;
  saksi2Lahir?: string;
  saksi2Alamat?: string;
  saksi2NIK?: string;
  documentStatus?: 'DRAFTING' | 'SUDAH CETAK AKTA' | 'SELESAI';
  driveFileId?: string | null;
  driveFolderId?: string | null;
  driveFileUrl?: string | null;
  driveFiles?: any;
  driveSyncStatus?: string;
}

export interface Product {
  id: string;
  name: string;
  unitPrice?: number;
  description?: string;
  isTaxed?: boolean;
  category?: string;
  createdAt?: string;
  updatedAt?: string;
}

