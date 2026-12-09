import { SidebarTabId } from '../../types';

export const TAB_ACCENTS: Record<SidebarTabId, {
  iconColor: string;      // Active icon colors
  textColor: string;      // Active text classes
  bgColor: string;        // Active background color (soft theme tints)
  hoverBg: string;        // Soft hover borders/backgrounds
  indicatorBg: string;    // Accent border colors
}> = {
  deposit_note: {
    iconColor: 'text-amber-600',
    textColor: 'text-amber-900',
    bgColor: 'bg-amber-50/70',
    hoverBg: 'hover:bg-amber-50/40 hover:text-amber-950',
    indicatorBg: 'bg-amber-600'
  },
  laporan_ppat: {
    iconColor: 'text-emerald-600',
    textColor: 'text-emerald-900',
    bgColor: 'bg-emerald-50/70',
    hoverBg: 'hover:bg-emerald-50/40 hover:text-emerald-950',
    indicatorBg: 'bg-emerald-600'
  },
  ppat_deeds: {
    iconColor: 'text-teal-600',
    textColor: 'text-teal-900',
    bgColor: 'bg-teal-50/70',
    hoverBg: 'hover:bg-teal-50/40 hover:text-teal-950',
    indicatorBg: 'bg-teal-600'
  },
  kalkulator_ppat: {
    iconColor: 'text-emerald-600',
    textColor: 'text-emerald-900',
    bgColor: 'bg-emerald-50/70',
    hoverBg: 'hover:bg-emerald-50/40 hover:text-emerald-950',
    indicatorBg: 'bg-emerald-600'
  },
  projects: {
    iconColor: 'text-emerald-600',
    textColor: 'text-emerald-900',
    bgColor: 'bg-emerald-50/70',
    hoverBg: 'hover:bg-emerald-50/40 hover:text-emerald-950',
    indicatorBg: 'bg-emerald-600'
  },
  project_detail: {
    iconColor: 'text-emerald-600',
    textColor: 'text-emerald-900',
    bgColor: 'bg-emerald-50/70',
    hoverBg: 'hover:bg-emerald-50/40 hover:text-emerald-950',
    indicatorBg: 'bg-emerald-600'
  },
  beranda: {
    iconColor: 'text-blue-600',
    textColor: 'text-blue-900',
    bgColor: 'bg-blue-50/70',
    hoverBg: 'hover:bg-blue-50/40 hover:text-blue-950',
    indicatorBg: 'bg-blue-600'
  },
  agenda: {
    iconColor: 'text-sky-600',
    textColor: 'text-sky-900',
    bgColor: 'bg-sky-50/70',
    hoverBg: 'hover:bg-sky-50/40 hover:text-sky-950',
    indicatorBg: 'bg-sky-600'
  },
  company_profile: {
    iconColor: 'text-indigo-600',
    textColor: 'text-indigo-900',
    bgColor: 'bg-indigo-50/70',
    hoverBg: 'hover:bg-indigo-50/40 hover:text-indigo-950',
    indicatorBg: 'bg-indigo-600'
  },
  data_terpusat: {
    iconColor: 'text-blue-700',
    textColor: 'text-blue-950',
    bgColor: 'bg-blue-50/80',
    hoverBg: 'hover:bg-blue-50/50 hover:text-blue-950',
    indicatorBg: 'bg-blue-700'
  },
  cv_profile: {
    iconColor: 'text-teal-600',
    textColor: 'text-teal-900',
    bgColor: 'bg-teal-50/70',
    hoverBg: 'hover:bg-teal-50/40 hover:text-teal-950',
    indicatorBg: 'bg-teal-600'
  },
  notulen: {
    iconColor: 'text-orange-600',
    textColor: 'text-orange-900',
    bgColor: 'bg-orange-50/70',
    hoverBg: 'hover:bg-orange-50/40 hover:text-orange-950',
    indicatorBg: 'bg-orange-600'
  },
  rupst: {
    iconColor: 'text-green-600',
    textColor: 'text-green-900',
    bgColor: 'bg-green-50/70',
    hoverBg: 'hover:bg-green-50/40 hover:text-green-950',
    indicatorBg: 'bg-green-600'
  },
  pendirian: {
    iconColor: 'text-pink-600',
    textColor: 'text-pink-900',
    bgColor: 'bg-pink-50/70',
    hoverBg: 'hover:bg-pink-50/40 hover:text-pink-950',
    indicatorBg: 'bg-pink-600'
  },
  ppat: {
    iconColor: 'text-amber-600',
    textColor: 'text-amber-900',
    bgColor: 'bg-amber-50/70',
    hoverBg: 'hover:bg-amber-50/40 hover:text-amber-950',
    indicatorBg: 'bg-amber-600'
  },
  kbli_mapping: {
    iconColor: 'text-blue-900',
    textColor: 'text-blue-950',
    bgColor: 'bg-blue-100/55',
    hoverBg: 'hover:bg-blue-100/30 hover:text-blue-950',
    indicatorBg: 'bg-blue-900'
  },
  saran_kbli: {
    iconColor: 'text-lime-600',
    textColor: 'text-lime-900',
    bgColor: 'bg-lime-50/60',
    hoverBg: 'hover:bg-lime-50/35 hover:text-lime-950',
    indicatorBg: 'bg-lime-600'
  },
  perbaikan: {
    iconColor: 'text-red-600',
    textColor: 'text-red-900',
    bgColor: 'bg-red-50/70',
    hoverBg: 'hover:bg-red-50/40 hover:text-red-950',
    indicatorBg: 'bg-red-600'
  },
  panduan: {
    iconColor: 'text-amber-600',
    textColor: 'text-amber-900',
    bgColor: 'bg-amber-50/70',
    hoverBg: 'hover:bg-amber-50/40 hover:text-amber-950',
    indicatorBg: 'bg-amber-600'
  },
  import_kbli: {
    iconColor: 'text-emerald-600',
    textColor: 'text-emerald-900',
    bgColor: 'bg-emerald-50/70',
    hoverBg: 'hover:bg-emerald-50/40 hover:text-emerald-950',
    indicatorBg: 'bg-emerald-600'
  },
  kbli_2025: {
    iconColor: 'text-teal-600',
    textColor: 'text-teal-900',
    bgColor: 'bg-teal-50/70',
    hoverBg: 'hover:bg-teal-50/40 hover:text-teal-950',
    indicatorBg: 'bg-teal-600'
  },
  peta_shp: {
    iconColor: 'text-cyan-700',
    textColor: 'text-cyan-900',
    bgColor: 'bg-cyan-50/70',
    hoverBg: 'hover:bg-cyan-50/40 hover:text-cyan-950',
    indicatorBg: 'bg-cyan-600'
  },
  draft_akta_rups: {
    iconColor: 'text-slate-600',
    textColor: 'text-slate-905',
    bgColor: 'bg-slate-100',
    hoverBg: 'hover:bg-slate-100 hover:text-slate-905',
    indicatorBg: 'bg-slate-500'
  },
  laporan: {
    iconColor: 'text-fuchsia-600',
    textColor: 'text-fuchsia-900',
    bgColor: 'bg-fuchsia-50/70',
    hoverBg: 'hover:bg-fuchsia-50/40 hover:text-fuchsia-950',
    indicatorBg: 'bg-fuchsia-600'
  },
  whatsapp_settings: {
    iconColor: 'text-rose-600',
    textColor: 'text-rose-900',
    bgColor: 'bg-rose-50/70',
    hoverBg: 'hover:bg-rose-50/40 hover:text-rose-950',
    indicatorBg: 'bg-rose-600'
  },
  settings: {
    iconColor: 'text-teal-600',
    textColor: 'text-teal-900',
    bgColor: 'bg-teal-50/70',
    hoverBg: 'hover:bg-teal-50/40 hover:text-teal-950',
    indicatorBg: 'bg-teal-600'
  },
  user_management: {
    iconColor: 'text-violet-600',
    textColor: 'text-violet-900',
    bgColor: 'bg-violet-50/70',
    hoverBg: 'hover:bg-violet-50/40 hover:text-violet-950',
    indicatorBg: 'bg-violet-600'
  },
  notary_reports: {
    iconColor: 'text-sky-600',
    textColor: 'text-sky-900',
    bgColor: 'bg-sky-50/70',
    hoverBg: 'hover:bg-sky-50/40 hover:text-sky-950',
    indicatorBg: 'bg-sky-600'
  },
  invoice: {
    iconColor: 'text-emerald-600',
    textColor: 'text-emerald-900',
    bgColor: 'bg-emerald-50/70',
    hoverBg: 'hover:bg-emerald-50/40 hover:text-emerald-950',
    indicatorBg: 'bg-emerald-600'
  },
  financial_report: {
    iconColor: 'text-emerald-600',
    textColor: 'text-emerald-900',
    bgColor: 'bg-emerald-50/70',
    hoverBg: 'hover:bg-emerald-50/40 hover:text-emerald-950',
    indicatorBg: 'bg-emerald-600'
  },
  products: {
    iconColor: 'text-indigo-600',
    textColor: 'text-indigo-900',
    bgColor: 'bg-indigo-50/70',
    hoverBg: 'hover:bg-indigo-50/40 hover:text-indigo-950',
    indicatorBg: 'bg-indigo-600'
  },
  quotation: {
    iconColor: 'text-sky-600',
    textColor: 'text-sky-900',
    bgColor: 'bg-sky-50/70',
    hoverBg: 'hover:bg-sky-50/40 hover:text-sky-950',
    indicatorBg: 'bg-sky-600'
  },
  deeds: {
    iconColor: 'text-blue-600',
    textColor: 'text-blue-900',
    bgColor: 'bg-blue-50/70',
    hoverBg: 'hover:bg-blue-50/40 hover:text-blue-950',
    indicatorBg: 'bg-blue-600'
  },
  private_deeds: {
    iconColor: 'text-indigo-600',
    textColor: 'text-indigo-900',
    bgColor: 'bg-indigo-50/70',
    hoverBg: 'hover:bg-indigo-50/40 hover:text-indigo-950',
    indicatorBg: 'bg-indigo-600'
  },
  protest_cheque: {
    iconColor: 'text-amber-600',
    textColor: 'text-amber-900',
    bgColor: 'bg-amber-50/70',
    hoverBg: 'hover:bg-amber-50/40 hover:text-amber-950',
    indicatorBg: 'bg-amber-600'
  },
  outgoing_mail: {
    iconColor: 'text-cyan-600',
    textColor: 'text-cyan-900',
    bgColor: 'bg-cyan-50/70',
    hoverBg: 'hover:bg-cyan-50/40 hover:text-cyan-950',
    indicatorBg: 'bg-cyan-600'
  },
  incoming_mail: {
    iconColor: 'text-teal-600',
    textColor: 'text-teal-900',
    bgColor: 'bg-teal-50/70',
    hoverBg: 'hover:bg-teal-50/40 hover:text-teal-950',
    indicatorBg: 'bg-teal-600'
  },
  stamp_settings: {
    iconColor: 'text-indigo-600',
    textColor: 'text-indigo-900',
    bgColor: 'bg-indigo-50/70',
    hoverBg: 'hover:bg-indigo-50/40 hover:text-indigo-950',
    indicatorBg: 'bg-indigo-600'
  },
  delivery: {
    iconColor: 'text-orange-600',
    textColor: 'text-orange-900',
    bgColor: 'bg-orange-50/70',
    hoverBg: 'hover:bg-orange-50/40 hover:text-orange-950',
    indicatorBg: 'bg-orange-600'
  },
  receipt: {
    iconColor: 'text-emerald-600',
    textColor: 'text-emerald-900',
    bgColor: 'bg-emerald-50/70',
    hoverBg: 'hover:bg-emerald-50/40 hover:text-emerald-950',
    indicatorBg: 'bg-emerald-600'
  },
  surat_bo: {
    iconColor: 'text-blue-700',
    textColor: 'text-blue-950',
    bgColor: 'bg-blue-50/70',
    hoverBg: 'hover:bg-blue-50/40 hover:text-blue-950',
    indicatorBg: 'bg-blue-700'
  },
  webinar_dashboard: {
    iconColor: 'text-amber-600',
    textColor: 'text-amber-950',
    bgColor: 'bg-amber-50/80',
    hoverBg: 'hover:bg-amber-50/40 hover:text-amber-950',
    indicatorBg: 'bg-amber-600'
  },
  webinar_participants: {
    iconColor: 'text-indigo-600',
    textColor: 'text-indigo-950',
    bgColor: 'bg-indigo-50/80',
    hoverBg: 'hover:bg-indigo-50/40 hover:text-indigo-950',
    indicatorBg: 'bg-indigo-600'
  },
  webinar_settings: {
    iconColor: 'text-slate-600',
    textColor: 'text-slate-900',
    bgColor: 'bg-slate-100',
    hoverBg: 'hover:bg-slate-50 hover:text-slate-950',
    indicatorBg: 'bg-slate-700'
  },
  formulir: {
    iconColor: 'text-blue-600',
    textColor: 'text-blue-900',
    bgColor: 'bg-blue-50/70',
    hoverBg: 'hover:bg-blue-50/40 hover:text-blue-950',
    indicatorBg: 'bg-blue-600'
  }
};

export const TAB_TO_PATH: Record<string, string> = {
  'beranda': '/',
  'agenda': '/agenda',
  'company_profile': '/profile',
  'data_terpusat': '/data-terpusat',
  'cv_profile': '/profile-cv',
  'notulen': '/rupslb',
  'pendirian': '/pendirian',
  'rupst': '/rupst',
  'perbaikan': '/perbaikan',
  'draft_akta_rups': '/draft-akta',
  'panduan': '/panduan',
  'sirkuler_laporan': '/sirkuler',
  'rupst_public': '/rupst-public',
  'kbli_mapping': '/kbli-mapping',
  'saran_kbli': '/saran-kbli',
  'import_kbli': '/import-kbli',
  'kbli_2025': '/kbli-2025',
  'peta_shp': '/peta-shp',
  'laporan': '/laporan',
  'whatsapp_settings': '/whatsapp-gateway',
  'settings': '/settings',
  'projects': '/projects',
  'project_detail': '/projects-detail',
  'user_management': '/user-management',
  'notary_reports': '/notary-reports',
  'invoice': '/invoice',
  'financial_report': '/laporan-keuangan',
  'products': '/products',
  'quotation': '/quotation',
  'deeds': '/deeds',
  'private_deeds': '/private-deeds',
  'protest_cheque': '/protest-cheque',
  'outgoing_mail': '/surat-keluar',
  'incoming_mail': '/surat-masuk',
  'stamp_settings': '/stamp-settings',
  'delivery': '/surat-jalan',
  'receipt': '/tanda-terima',
  'deposit_note': '/deposit_note',
  'laporan_ppat': '/laporan-ppat',
  'ppat_deeds': '/daftar-akta-ppat',
  'kalkulator_ppat': '/kalkulator-ppat',
  'ppat': '/ppat',
  'surat_bo': '/surat-bo',
  'webinar_dashboard': '/webinar-dashboard',
  'webinar_participants': '/webinar-peserta',
  'webinar_settings': '/webinar-pengaturan',
  'formulir': '/formulir'
};

export const PATH_TO_TAB: Record<string, SidebarTabId> = {
  ...Object.fromEntries(
    Object.entries(TAB_TO_PATH).map(([tab, path]) => [path, tab as SidebarTabId])
  ),
  '/webinar-dashboard': 'webinar_dashboard',
  '/webinar/dashboard': 'webinar_dashboard',
  '/webinar-peserta': 'webinar_participants',
  '/webinar/peserta': 'webinar_participants',
  '/webinar-participants': 'webinar_participants',
  '/webinar-pengaturan': 'webinar_settings',
  '/webinar/pengaturan': 'webinar_settings',
  '/webinar-settings': 'webinar_settings',
  '/kalkulator-ppat': 'kalkulator_ppat',
  '/kalkulator_ppat': 'kalkulator_ppat',
  '/ppat-calculator': 'kalkulator_ppat',
  '/hitung-biaya-ppat': 'kalkulator_ppat',
  '/daftar-akta-ppat': 'ppat_deeds',
  '/ppat-deeds': 'ppat_deeds',
  '/buku-akta-ppat': 'ppat_deeds',
  '/laporan-ppat': 'laporan_ppat',
  '/laporan_ppat': 'laporan_ppat',
  '/ppat-report': 'laporan_ppat',
  '/ppat': 'ppat',
  '/clients': 'company_profile',
  '/profile': 'company_profile',
  '/profile-cv': 'company_profile',
  '/data-terpusat': 'data_terpusat',
  '/data_terpusat': 'data_terpusat',
  '/people': 'data_terpusat',
  '/invoices': 'invoice',
  '/invoice': 'invoice',
  '/laporan-keuangan': 'financial_report',
  '/financial-report': 'financial_report',
  '/quotations': 'quotation',
  '/quotation': 'quotation',
  '/incoming-mails': 'incoming_mail',
  '/surat-masuk': 'incoming_mail',
  '/outgoing-mails': 'outgoing_mail',
  '/surat-keluar': 'outgoing_mail',
  '/general-documents': 'delivery',
  '/surat-jalan': 'delivery',
  '/tanda-terima': 'receipt',
  '/receipt': 'receipt',
  '/deposit_note': 'deposit_note',
  '/deposit-notes': 'deposit_note',
  '/deposit_notes': 'deposit_note',
  '/surat-bo': 'surat_bo',
  '/surat_bo': 'surat_bo'
};

export const RESERVED_PATHS = new Set([
  ...Object.values(TAB_TO_PATH),
  '/webinar', '/webinar-dashboard', '/webinar-peserta', '/webinar-pengaturan',
  '/clients', '/profile', '/profile-cv',
  '/projects', '/projects-detail',
  '/invoices', '/invoice',
  '/quotations', '/quotation',
  '/deeds',
  '/private-deeds',
  '/incoming-mails', '/surat-masuk',
  '/outgoing-mails', '/surat-keluar',
  '/general-documents', '/surat-jalan',
  '/daftar-akta-ppat', '/ppat-deeds', '/buku-akta-ppat',
  '/kalkulator-ppat', '/ppat-calculator',
  '/tanda-terima', '/receipt',
  '/deposit_note', '/deposit-notes', '/deposit_notes',
  '/surat-bo', '/surat_bo',
  '/products',
  '/rupslb', '/pendirian', '/rupst', '/perbaikan', '/draft-akta', '/panduan',
  '/sirkuler', '/rupst-public', '/kbli-mapping', '/saran-kbli', '/import-kbli',
  '/laporan', '/whatsapp-gateway', '/user-management', '/notary-reports',
  '/protest-cheque', '/stamp-settings', '/doc', '/q', '/invoice/public', '/form'
]);

export function isReservedPath(pathname: string): boolean {
  const firstSegment = '/' + pathname.split('/').filter(Boolean)[0];
  return RESERVED_PATHS.has(firstSegment) || RESERVED_PATHS.has(pathname);
}

export function resolveSidebarTab(pathname: string): SidebarTabId | undefined {
  if (!pathname) return undefined;

  let cleanPath = pathname;
  if (cleanPath.includes('#/')) {
    cleanPath = cleanPath.substring(cleanPath.indexOf('#/') + 1).split('?')[0];
  } else {
    cleanPath = cleanPath.split('?')[0];
  }

  // 1. Exact match
  if (PATH_TO_TAB[cleanPath]) {
    return PATH_TO_TAB[cleanPath];
  }

  // 2. Dynamic route prefix match (e.g., /invoices/inv_123/edit -> /invoices)
  const parts = cleanPath.split('/').filter(Boolean);
  if (parts.length > 0) {
    const firstSegment = '/' + parts[0];
    if (PATH_TO_TAB[firstSegment]) {
      return PATH_TO_TAB[firstSegment];
    }
  }

  return undefined;
}
