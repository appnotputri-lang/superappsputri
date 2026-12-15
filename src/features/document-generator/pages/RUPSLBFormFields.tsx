// @ts-nocheck
import React from 'react';
import { jsx, jsxs, Fragment } from 'react/jsx-runtime';
import { 
  RefreshCw, Loader2, Eye, Trash2, Search, Plus, TrendingUp, 
  MapPin, UserPlus, History, FileText, Calendar, ChevronDown, ArrowRightLeft, BookOpen 
} from 'lucide-react';
import { AhuSection, AhuLabel, AhuInput, AhuSelect, AhuMasaJabatanSelector } from '../../../../App';
import { MeetingFormShell } from '../../../components/MeetingFormShell';
import { DomicileSelector } from '@/components/AddressFields';
import ShareholderEditor from '../../../components/editors/ShareholderEditor';
import DraftAktaRUPS from '../../../DraftAktaRUPS';
import DraftAktaApp from '../../../DraftAktaApp';
import { CompanyService } from '../../../services/CompanyService';
import { formatInputNumber, parseFormattedNumber } from '../../../../utils/formatters';
import { sanitizeCompanyData } from '../../../domain/company/initialCompanyData';


// Pilihan pengurus yang diangkat kembali: centang siapa saja, dan
// sekalian bisa ganti nama/jabatan. Kosong = semua pengurus diangkat.
function ReappointmentPicker({ data, updateData }: any) {
  const managers: any[] = [];
  const seen = new Set<string>();
  const push = (name: string, position: string) => {
    const key = (name || '').trim().toUpperCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    managers.push({ name: (name || '').trim(), position: position || 'Pengurus' });
  };
  (data.oldManagementItems || []).forEach((om: any) => push(om.name, om.position));
  (data.shareholders || []).filter((sh: any) => sh.isManagement).forEach((sh: any) => push(sh.name, sh.managementPosition));
  const sel: any[] = data.reappointmentSelection || [];
  const rowFor = (m: any) =>
    sel.find((x: any) => (x.name || '').trim().toUpperCase() === m.name.toUpperCase()) ||
    { name: m.name, position: m.position, selected: true, newName: '', newPosition: '' };
  const save = (rows: any[]) => updateData({ reappointmentSelection: rows });
  const patch = (m: any, changes: any) =>
    save(managers.map((mm: any) => (mm.name === m.name ? { ...rowFor(mm), ...changes } : rowFor(mm))));
  // Pengganti dipilih dari Daftar Para Pihak (semua orang diinput di sana);
  // biodatanya diambil otomatis dari data pihak tersebut.
  const parties: any[] = [];
  const seenParty = new Set<string>();
  [...(data.shareholders || []), ...(data.finalShareholders || [])].forEach((sh: any) => {
    const key = (sh.name || '').trim().toUpperCase();
    if (!key || seenParty.has(key)) return;
    seenParty.add(key);
    parties.push(sh);
  });
  const biodataOf = (sh: any) => {
    const a = sh.address || {};
    const addr = [a.city, a.street, a.rt ? `Rukun Tetangga ${a.rt}` : '', a.rw ? `Rukun Warga ${a.rw}` : '', a.village ? `Kelurahan ${a.village}` : '', a.district ? `Kecamatan ${a.district}` : ''].filter(Boolean).join(', ');
    return [
      sh.birthCity ? `lahir di ${sh.birthCity}` : '',
      sh.birthDate ? `pada tanggal ${sh.birthDate}` : '',
      'Warga Negara Indonesia',
      sh.occupation || '',
      addr ? `bertempat tinggal di ${addr}` : '',
      sh.nik ? `pemegang Kartu Tanda Penduduk Nomor ${sh.nik}` : '',
    ].filter(Boolean).join(', ');
  };
  if (managers.length === 0) return null;
  return (
    <div className="space-y-2 pb-4 border-b border-slate-100">
      <p className="text-[12px] font-bold text-slate-700 uppercase">Pengurus yang Diangkat Kembali</p>
      <p className="text-[11px] text-slate-400">Centang siapa saja yang diangkat. Pengganti dipilih dari Daftar Para Pihak (input orangnya di sana dulu); kosongkan bila tetap.</p>
      {managers.map((m: any) => {
        const r = rowFor(m);
        return (
          <div key={m.name} className="grid grid-cols-1 md:grid-cols-4 gap-2 items-center">
            <label className="flex items-center gap-2 text-[12px] font-medium">
              <input type="checkbox" checked={!!r.selected} onChange={(e: any) => patch(m, { selected: e.target.checked })} />
              <span>{m.name} — {m.position}</span>
            </label>
            <select className="border border-slate-300 rounded p-1.5 text-[12px] bg-white" value={r.newName || ''} disabled={!r.selected} onChange={(e: any) => { const sh = parties.find((x: any) => (x.name || '').trim().toUpperCase() === e.target.value.toUpperCase()); patch(m, { newName: e.target.value, newBiodata: sh ? biodataOf(sh) : '' }); }}>
              <option value="">Tetap (tidak diganti)</option>
              {r.newName && !parties.some((x: any) => (x.name || '').trim().toUpperCase() === r.newName.toUpperCase()) && <option value={r.newName}>{r.newName}</option>}
              {parties.filter((x: any) => (x.name || '').trim().toUpperCase() !== m.name.toUpperCase()).map((x: any) => <option key={x.name} value={x.name}>{x.name}</option>)}
            </select>
            <select className="border border-slate-300 rounded p-1.5 text-[12px] bg-white" value={r.newPosition || ''} disabled={!r.selected} onChange={(e: any) => patch(m, { newPosition: e.target.value })}>
              <option value="">Jabatan tetap ({m.position})</option>
              <option value="DIREKTUR UTAMA">DIREKTUR UTAMA</option>
              <option value="DIREKTUR">DIREKTUR</option>
              <option value="KOMISARIS UTAMA">KOMISARIS UTAMA</option>
              <option value="KOMISARIS">KOMISARIS</option>
            </select>
            <input className="border border-slate-300 rounded p-1.5 text-[12px] md:col-span-4" placeholder="Biodata pengganti: lahir di ..., pada tanggal ..., Warga Negara Indonesia, pekerjaan, bertempat tinggal di ..., pemegang KTP Nomor ..." value={r.newBiodata || ''} disabled={!r.selected || !r.newName} onChange={(e: any) => patch(m, { newBiodata: e.target.value })} />
          </div>
        );
      })}
    </div>
  );
}

export interface RUPSLBFormFieldsProps {
  user: any;
  userProfile: any;
  projects: any[];
  profiles: any[];
  editingProjectId: string | null;
  setEditingProjectId: (id: string | null) => void;
  activeProjectContext: string | null;
  setActiveProjectContext: (id: string | null) => void;
  setSelectedProjectId: (id: string | null) => void;
  setActiveSidebarTab: (tab: any) => void;
  data: any;
  setData: (d: any) => void;
  updateData: (d: any) => void;
  resetData: () => void;
  mergedData: any;
  isSaving: boolean;
  setIsSaving: (s: boolean) => void;
  isSyncing: boolean;
  handleManualSync: (type: string, data: any) => Promise<boolean>;
  recordNotification: (title: string, desc: string, type: string) => void;
  isRupsPreview: boolean;
  setIsRupsPreview: (v: boolean) => void;
  handleExportWord: () => Promise<void>;
  draftAktaRef: any;
  isAddKbliModalOpen: boolean;
  setIsAddKbliModalOpen: (o: boolean) => void;
  kbliModalSearchTerm: string;
  setKbliModalSearchTerm: (t: string) => void;
  kbliModalSearchResults: any[];
  setKbliModalSearchResults: (r: any[]) => void;
  kbliCurrentPage: number;
  setKbliCurrentPage: (p: number) => void;
  kbliCheckedKblis: string[];
  setKbliCheckedKblis: (k: string[]) => void;
  performKbliModalSearch: () => void;
  AutoSaveIndicatorComponent: React.ComponentType;
  openShareholderEditor: (type: any, sh?: any, dismissalId?: string) => void;
  deleteShareholder: (id: string, mode: any) => void;
  rupstProjects: any[];
  pendirianProjects: any[];
  handleFetchLatestNumbers: () => Promise<void>;
  isFetchingNumbers: boolean;
  handleOpenPullClientModal: () => void;
  isPullingClient: boolean;
  updateAddress: (type: 'oldAddress' | 'newAddress', updates: any) => void;
  toggleResolution: (key: any) => void;
  updateManualRep: (updates: any) => void;
  calculateFinalShareholders: (currentData: any) => any[];
}

export const RUPSLBFormFields: React.FC<RUPSLBFormFieldsProps> = (props) => {
  const t = { jsx, jsxs, Fragment };
  const K = React;

  // Component mappings
  const Bs = AhuSection;
  const Ln = AhuLabel;
  const tt = AhuInput;
  const Vh = AhuSelect;
  const WAe = MeetingFormShell;
  const iHe = DomicileSelector;
  const dU = ShareholderEditor;
  const uQe = DraftAktaRUPS;
  const $Ae = DraftAktaApp;
  const lie = AhuMasaJabatanSelector;
  const Mr = CompanyService;

  // Icon mappings
  const Ht = RefreshCw;
  const Rt = Loader2;
  const Co = Eye;
  const dt = Trash2;
  const hr = Search;
  const st = Plus;
  const e7 = TrendingUp;
  const Sg = MapPin;
  const qP = UserPlus;
  const ly = History;
  const oi = FileText;
  const cu = Calendar;
  const Ws = ChevronDown;
  const RL = ArrowRightLeft;
  const Bo = BookOpen;

  // Scope variables
  const {
    user: n,
    userProfile: e,
    projects: a,
    profiles: i,
    editingProjectId: r,
    setEditingProjectId: s,
    activeProjectContext: o,
    setActiveProjectContext: l,
    setSelectedProjectId: u,
    setActiveSidebarTab: d,
    data: cRaw,
    setData: p,
    updateData: m,
    resetData: g,
    mergedData: ARaw,
    isSaving: k,
    setIsSaving: x,
    isSyncing: f,
    handleManualSync: y,
    recordNotification: w,
    isRupsPreview: j,
    setIsRupsPreview: I,
    handleExportWord: T,
    draftAktaRef: U,
    isAddKbliModalOpen: W,
    setIsAddKbliModalOpen: Z,
    AutoSaveIndicatorComponent: de,
    openShareholderEditor: ee,
    deleteShareholder: z,
    rupstProjects: q,
    pendirianProjects: oe,
    handleFetchLatestNumbers: fe,
    isFetchingNumbers: Te,
    handleOpenPullClientModal,
    isPullingClient,
    updateAddress: ba,
    toggleResolution: De,
    updateManualRep: Qe,
    calculateFinalShareholders: L8
  } = props;

  const c = sanitizeCompanyData(cRaw);
  const A = sanitizeCompanyData(ARaw || cRaw);

  const Pn = formatInputNumber;
  const xr = parseFormattedNumber;
  const ze = handleOpenPullClientModal;
  const Ie = isPullingClient;

  let oa: any, Ne: any, Se: any, Re: any, ua: any, ia: any, xa: any, ja: any, Ba: any, Ja: any, ve: any, Fe: any, Va: any, Ua: any, Ta: any, ma: any;

  return t.jsxs("fieldset", {
disabled:j,className:"space-y-4",children:[t.jsx(Bs,{title:"DATA PERSEROAN",children:t.jsxs("div",{className:"space-y-3.5",children:[t.jsx("p",{className:"text-[11px] text-slate-400 italic mb-1",children:"Data perseroan bersumber dari profil master (hanya informasi / tidak dapat diubah di sini)."}),t.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-4 items-center",children:[t.jsx("div",{className:"sm:col-span-4 lg:col-span-3",children:t.jsx(Ln,{label:"Nama Perseroan"})}),t.jsx("div",{className:"sm:col-span-8 lg:col-span-9",children:t.jsx(tt,{value:c.companyName||"",readOnly:!0,tabIndex:-1,className:"h-10 !bg-slate-50 !border-slate-200 text-slate-700 font-medium cursor-not-allowed select-text focus:!border-slate-200 focus:!shadow-none"})})]}),t.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-4 items-center",children:[t.jsx("div",{className:"sm:col-span-4 lg:col-span-3",children:t.jsx(Ln,{label:"Kedudukan (Kab/Kota)"})}),t.jsx("div",{className:"sm:col-span-8 lg:col-span-9",children:t.jsx(tt,{value:c.domicile||"",readOnly:!0,tabIndex:-1,className:"h-10 !bg-slate-50 !border-slate-200 text-slate-700 font-medium cursor-not-allowed select-text focus:!border-slate-200 focus:!shadow-none"})})]}),t.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-4 items-center",children:[t.jsx("div",{className:"sm:col-span-4 lg:col-span-3",children:t.jsx(Ln,{label:"Harga per Lembar"})}),t.jsx("div",{className:"sm:col-span-8 lg:col-span-9",children:t.jsxs("div",{className:"relative",children:[t.jsx("span",{className:"absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-semibold select-none",children:"Rp."}),t.jsx(tt,{className:"pl-10 h-10 !bg-slate-50 !border-slate-200 text-slate-700 font-medium cursor-not-allowed select-text focus:!border-slate-200 focus:!shadow-none",value:c.originalSharePrice===0?"0":Pn(c.originalSharePrice),readOnly:!0,tabIndex:-1})]})})]}),t.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-4 items-center",children:[t.jsx("div",{className:"sm:col-span-4 lg:col-span-3",children:t.jsx(Ln,{label:"Modal Dasar (Rp)"})}),t.jsx("div",{className:"sm:col-span-8 lg:col-span-9",children:t.jsxs("div",{className:"flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4",children:[t.jsx("div",{className:"flex-1",children:t.jsxs("div",{className:"relative",children:[t.jsx("span",{className:"absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-semibold select-none",children:"Rp."}),t.jsx(tt,{className:"pl-10 h-10 !bg-slate-50 !border-slate-200 text-slate-700 font-medium cursor-not-allowed select-text focus:!border-slate-200 focus:!shadow-none",value:Pn(c.targetCapitalBase||c.originalCapitalBase||0),readOnly:!0,tabIndex:-1})]})}),t.jsxs("div",{className:"h-10 px-3.5 bg-slate-100 border border-slate-200 rounded text-[13px] font-bold text-slate-700 flex items-center justify-end sm:min-w-[200px] shrink-0",children:[Pn(c.originalAuthorizedShares)," Lembar"]})]})})]}),t.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-4 items-center",children:[t.jsx("div",{className:"sm:col-span-4 lg:col-span-3",children:t.jsx(Ln,{label:"Modal Ditempatkan & Disetor (Rp)"})}),t.jsx("div",{className:"sm:col-span-8 lg:col-span-9",children:t.jsxs("div",{className:"flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4",children:[t.jsx("div",{className:"flex-1",children:t.jsxs("div",{className:"relative",children:[t.jsx("span",{className:"absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-semibold select-none",children:"Rp."}),t.jsx(tt,{className:"pl-10 h-10 !bg-slate-50 !border-slate-200 text-slate-700 font-medium cursor-not-allowed select-text focus:!border-slate-200 focus:!shadow-none",value:Pn(c.targetCapitalPaid||c.originalCapitalPaid||0),readOnly:!0,tabIndex:-1})]})}),t.jsxs("div",{className:"h-10 px-3.5 bg-slate-100 border border-slate-200 rounded text-[13px] font-bold text-slate-700 flex items-center justify-end sm:min-w-[200px] shrink-0",children:[Pn(c.originalTotalShares)," Lembar"]})]})})]})]})}),t.jsx(Bs,{title:"JENIS DOKUMEN",children:t.jsxs("div",{className:"space-y-4",children:[t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2 items-center",children:[t.jsx(Ln,{label:"Jenis Notulen"}),t.jsx("div",{className:"md:col-span-3",children:t.jsxs("div",{className:"flex gap-4 items-center h-[34px]",children:[t.jsxs("label",{className:"flex items-center gap-2 text-[13px] text-slate-700 cursor-pointer font-normal",children:[t.jsx("input",{type:"radio",name:"documentType",value:"CIRCULAR",checked:c.documentType==="CIRCULAR",onChange:()=>m({documentType:"CIRCULAR",jobType:"sirkuler_rupslb"}),className:"w-4 h-4 text-[#3b5998] focus:ring-[#3b5998] border-[#ccc]"}),t.jsx("span",{children:"Sirkuler (Keputusan di Luar RUPS)"})]}),t.jsxs("label",{className:"flex items-center gap-2 text-[13px] text-slate-700 cursor-pointer font-normal",children:[t.jsx("input",{type:"radio",name:"documentType",value:"MINUTES",checked:c.documentType==="MINUTES",onChange:()=>m({documentType:"MINUTES",jobType:"rups_lb"}),className:"w-4 h-4 text-[#3b5998] focus:ring-[#3b5998] border-[#ccc]"}),t.jsx("span",{children:"PKR LB"})]})]})})]}),c.documentType==="MINUTES"&&t.jsxs(t.Fragment,{children:[t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2 items-center",children:[t.jsx(Ln,{label:"Nomor Surat Undangan"}),t.jsx("div",{className:"md:col-span-3",children:t.jsx(tt,{value:c.invitationNumber||"",onChange:me=>m({invitationNumber:me.target.value}),placeholder:"Nomor surat undangan..."})})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2 items-center",children:[t.jsx(Ln,{label:"Tanggal Surat Undangan"}),t.jsx("div",{className:"md:col-span-3",children:t.jsx(tt,{type:"date",value:c.invitationDate||"",onChange:me=>m({invitationDate:me.target.value})})})]})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2 items-center",children:[t.jsx(Ln,{label:"Tanggal Rapat / Penandatanganan"}),t.jsx("div",{className:"md:col-span-3",children:t.jsx(tt,{type:"date",value:c.signingDate||"",onChange:me=>m({signingDate:me.target.value})})})]}),c.documentType==="MINUTES"&&t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-3 gap-4 mb-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Waktu Rapat (Mulai)"}),t.jsx(tt,{type:"time",value:c.meetingStartTime||"",onChange:me=>m({meetingStartTime:me.target.value})})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Waktu Selesai Rapat",required:!0}),t.jsx(tt,{type:"time",value:c.meetingEndTime||c.rupstMeetingEndTime||"",onChange:me=>m({meetingEndTime:me.target.value,rupstMeetingEndTime:me.target.value})})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Tempat Penandatanganan / Penyelenggaraan",required:!0}),t.jsx(tt,{value:c.signingPlace||"",onChange:me=>m({signingPlace:me.target.value}),placeholder:"Contoh: Jakarta"})]})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2 items-start mt-4 pt-4 border-t border-slate-200",children:[t.jsx(Ln,{label:"Opsi Draft Akta"}),t.jsx("div",{className:"md:col-span-3 space-y-3",children:t.jsxs("div",{className:"mt-2 p-4 bg-slate-50 border border-slate-200 rounded-sm space-y-3",children:[t.jsx("div",{className:"border-b border-slate-200 pb-1.5 mb-2",children:t.jsx("span",{className:"text-[12px] font-bold text-[#3b5998] uppercase tracking-wider",children:"📝 DRAF AKTA NOTARIS"})}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Nomor Akta"}),t.jsxs("div",{className:"flex gap-2",children:[t.jsx(tt,{value:c.draftAktaRupsNumber||"",onChange:me=>m({draftAktaRupsNumber:me.target.value}),placeholder:"Contoh: 12"}),t.jsx("button",{type:"button",onClick:fe,disabled:Te,className:"p-2 bg-[#3b5998] hover:bg-[#2d4373] text-white rounded-sm transition-all disabled:opacity-50",title:"Ambil Nomor Terakhir",children:Te?t.jsx(Rt,{size:16,className:"animate-spin"}):t.jsx(Ht,{size:16})})]}),t.jsxs("button",{type:"button",onClick:async()=>{const res=await y("RUPSLB",c);if(res&&(typeof res==="boolean"?res:res.success)){const finalOrder=(res as any).orderNumber||c.draftAktaRupsOrderNumber;const finalDeed=(res as any).deedNumber||c.draftAktaRupsNumber;if(finalOrder){m({draftAktaRupsOrderNumber:finalOrder});}alert(`Nomor Akta ${finalDeed||c.draftAktaRupsNumber||""} berhasil disimpan ke Buku Akta!${finalOrder?`\nNomor Urut Akta: ${finalOrder}`:""}`);}},disabled:f,className:"mt-2 w-full py-1.5 px-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-xs rounded shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50",title:"Simpan nomor akta ini ke Buku Daftar Akta",children:[f?t.jsx(Rt,{size:14,className:"animate-spin"}):t.jsx(Bo,{size:14}),t.jsx("span",{children:"Simpan ke Buku Akta"})]})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Nomor Urut Akta"}),t.jsx(tt,{value:c.draftAktaRupsOrderNumber||"",onChange:me=>m({draftAktaRupsOrderNumber:me.target.value}),placeholder:"Contoh: 001"})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Tanggal Akta"}),t.jsx(tt,{type:"date",value:c.draftAktaRupsDate||"",onChange:me=>m({draftAktaRupsDate:me.target.value})})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Jam Akta"}),t.jsx(tt,{type:"time",value:c.draftAktaRupsTime||"",onChange:me=>m({draftAktaRupsTime:me.target.value})})]})]})]})})]})]})}),t.jsx(Bs,{title:"AGENDA PERUBAHAN",children:t.jsx("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4",children:[{id:"companyNameChange",label:"Perubahan Nama PT"},{id:"domicile",label:"Perubahan Tempat Kedudukan"},{id:"address",label:"Perubahan Alamat Lengkap"},{id:"kbli",label:"Perubahan Maksud & Tujuan (KBLI)"},{id:"capitalBase",label:"Peningkatan Modal Dasar"},{id:"capitalPaid",label:"Peningkatan Modal Ditempatkan/Disetor"},{id:"capitalBaseDecrease",label:"Penurunan Modal Dasar"},{id:"capitalPaidDecrease",label:"Penurunan Modal Ditempatkan/Disetor"},{id:"management",label:"Perubahan Susunan Pengurus"},{id:"reappointment",label:"Pengangkatan Kembali Pengurus"},{id:"shareholders",label:"Peralihan Saham / Perubahan Pemegang Saham"}].map(me=>t.jsxs("label",{className:"flex items-center gap-3 p-3 border border-slate-200 rounded-sm hover:bg-slate-50 cursor-pointer transition-colors group",children:[t.jsx("input",{type:"checkbox",className:"w-4 h-4 rounded border-slate-300 text-[#3b5998] focus:ring-[#3b5998]",checked:c.resolutions[me.id],onChange:()=>De(me.id)}),t.jsx("span",{className:"text-[13px] font-medium text-slate-700 group-hover:text-slate-900",children:me.label})]},me.id))})}),(c.documentType==="MINUTES"||c.documentType==="CIRCULAR")&&t.jsx(Bs,{title:c.documentType==="CIRCULAR"?"DAFTAR PARA PIHAK (SIRKULER)":"DATA KEHADIRAN & PIMPINAN RAPAT",children:t.jsx(WAe,{meetingType:"luar_biasa",isCircular:c.documentType==="CIRCULAR",onAddParticipant:()=>ee("lama",{id:crypto.randomUUID(),isOtherParty:!0,sharesOwned:0,isPresent:!0}),openShareholderEditor:ee,deleteShareholder:z})}),c.documentType==="MINUTES"&&t.jsx(Bs,{title:"DETAIL RAPAT",children:t.jsxs("div",{className:"space-y-4",children:[t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2 items-center",children:[t.jsx(Ln,{label:"Ketentuan Anggaran Dasar Pimpinan rapat"}),t.jsxs("div",{className:"md:col-span-3 flex gap-4",children:[t.jsxs("div",{className:"flex-1",children:[t.jsx(Ln,{label:"Nomor Pasal"}),t.jsx(tt,{value:c.rupstAdArticle||"",onChange:me=>m({rupstAdArticle:me.target.value}),placeholder:"Contoh: 21"})]}),t.jsxs("div",{className:"flex-1",children:[t.jsx(Ln,{label:"Nomor Ayat"}),t.jsx(tt,{value:c.rupstAdParagraph||"",onChange:me=>m({rupstAdParagraph:me.target.value}),placeholder:"Contoh: 1"})]})]})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2 items-center",children:[t.jsx(Ln,{label:"Ketentuan Kuorum AD"}),t.jsxs("div",{className:"md:col-span-3 flex gap-4",children:[t.jsxs("div",{className:"flex-1",children:[t.jsx(Ln,{label:"Pasal Kuorum"}),t.jsx(tt,{value:c.rupstQuorumArticle||"",onChange:me=>m({rupstQuorumArticle:me.target.value}),placeholder:"Contoh: 22"})]}),t.jsxs("div",{className:"flex-1",children:[t.jsx(Ln,{label:"Ayat Kuorum"}),t.jsx(tt,{value:c.rupstQuorumParagraph||"",onChange:me=>m({rupstQuorumParagraph:me.target.value}),placeholder:"Contoh: 1"})]})]})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2",children:[t.jsx(Ln,{label:"Agenda Rapat"}),t.jsx("div",{className:"md:col-span-3",children:t.jsx("textarea",{value:c.meetingAgenda||"",onChange:me=>m({meetingAgenda:me.target.value}),className:"w-full border border-[#ccc] rounded-sm px-3 py-2 text-[13px] outline-none focus:border-[#66afe9] shadow-[inset_0_1px_1px_rgba(0,0,0,0.075)]",rows:3,placeholder:"Contoh: 1. Persetujuan perubahan anggaran dasar..."})})]})]})}),(c.resolutions.domicile||c.resolutions.address)&&t.jsx(Bs,{title:"DOMISILI PERSEROAN",children:t.jsxs("div",{className:"space-y-6",children:[t.jsxs("div",{className:"bg-slate-50 p-4 rounded-sm border border-dashed border-slate-300",children:[t.jsxs("h4",{className:"text-[12px] font-bold text-slate-500 uppercase mb-3 flex items-center gap-2",children:[t.jsx(ly,{className:"w-3 h-3"})," Kedudukan & Alamat Lama"]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Kedudukan Lama"}),t.jsx(tt,{value:A.domicile||"",readOnly:!0,className:"bg-slate-100 font-bold"})]}),t.jsxs("div",{className:"md:col-span-1",children:[t.jsx(Ln,{label:"Alamat Lama"}),t.jsx(tt,{placeholder:"Contoh: Jl. Sudirman No. 123",value:((ia=c.oldAddress)==null?void 0:ia.fullAddress)||"",onChange:me=>ba("oldAddress",{fullAddress:me.target.value})})]})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4 mt-4",children:[t.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-2 gap-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"RT"}),t.jsx(tt,{value:((xa=c.oldAddress)==null?void 0:xa.rt)||"",onChange:me=>ba("oldAddress",{rt:me.target.value})})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"RW"}),t.jsx(tt,{value:((ja=c.oldAddress)==null?void 0:ja.rw)||"",onChange:me=>ba("oldAddress",{rw:me.target.value})})]})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Kecamatan"}),t.jsx(tt,{value:((Ba=c.oldAddress)==null?void 0:Ba.kecamatan)||"",onChange:me=>ba("oldAddress",{kecamatan:me.target.value})})]})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4 mt-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Kelurahan"}),t.jsx(tt,{value:((Ja=c.oldAddress)==null?void 0:Ja.kelurahan)||"",onChange:me=>ba("oldAddress",{kelurahan:me.target.value})})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Kode Pos"}),t.jsx(tt,{value:((ve=c.oldAddress)==null?void 0:ve.postalCode)||"",onChange:me=>ba("oldAddress",{postalCode:me.target.value})})]})]})]}),t.jsxs("div",{className:"space-y-4 pt-2",children:[t.jsxs("h4",{className:"text-[12px] font-bold text-blue-600 uppercase mb-1 flex items-center gap-2",children:[t.jsx(Sg,{className:"w-3 h-3"})," Kedudukan & Alamat Baru"]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Kedudukan Baru"}),t.jsx(iHe,{label:"Pilih Kedudukan Baru",value:((Fe=c.newAddress)==null?void 0:Fe.city)||"",onChange:me=>ba("newAddress",{city:me})})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Alamat Baru"}),t.jsx(tt,{value:c.newAddress.fullAddress||"",onChange:me=>ba("newAddress",{fullAddress:me.target.value})})]})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-4",children:[t.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-2 gap-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"RT"}),t.jsx(tt,{value:c.newAddress.rt||"",onChange:me=>ba("newAddress",{rt:me.target.value})})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"RW"}),t.jsx(tt,{value:c.newAddress.rw||"",onChange:me=>ba("newAddress",{rw:me.target.value})})]})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Kecamatan"}),t.jsx(tt,{value:c.newAddress.kecamatan||"",onChange:me=>ba("newAddress",{kecamatan:me.target.value})})]})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Kelurahan"}),t.jsx(tt,{value:c.newAddress.kelurahan||"",onChange:me=>ba("newAddress",{kelurahan:me.target.value})})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Kode Pos"}),t.jsx(tt,{value:c.newAddress.postalCode||"",onChange:me=>ba("newAddress",{postalCode:me.target.value})})]})]})]})]})}),c.resolutions.kbli&&t.jsx(Bs,{title:"Maksud dan Tujuan",children:t.jsxs("div",{className:"space-y-4",children:[t.jsx("div",{className:"mb-2",children:t.jsxs("button",{type:"button",onClick:()=>Z(!0),className:"px-4 py-2 bg-[#0c2444] hover:bg-[#16365f] text-white text-[13px] font-bold rounded-sm transition-all focus:outline-none flex items-center gap-1.5",children:[t.jsx(st,{className:"w-4 h-4"}),"Tambah Data"]})}),t.jsx("div",{className:"w-full bg-white border border-slate-200 rounded-sm overflow-hidden shadow-sm",children:t.jsx("div",{className:"overflow-x-auto",children:t.jsxs("table",{className:"min-w-[600px] w-full text-left border-collapse text-[13px]",children:[t.jsx("thead",{children:t.jsxs("tr",{className:"bg-[#fcfcfc] border-b border-slate-200",children:[t.jsx("th",{className:"px-4 py-2.5 font-bold text-slate-700 text-center w-12 border-r border-slate-200",children:"No"}),t.jsx("th",{className:"px-4 py-2.5 font-bold text-slate-700 text-center w-24 border-r border-slate-200",children:"Kode KBLI"}),t.jsx("th",{className:"px-4 py-2.5 font-bold text-slate-700 text-left w-64 border-r border-slate-200",children:"Judul KBLI"}),t.jsx("th",{className:"px-4 py-2.5 font-bold text-slate-700 text-left border-r border-slate-200",children:"Uraian KBLI"}),t.jsx("th",{className:"px-4 py-2.5 font-bold text-slate-700 text-center w-20",children:"Aksi"})]})}),t.jsxs("tbody",{className:"divide-y divide-slate-200",children:[c.kbliItems.map((me,we)=>t.jsxs("tr",{className:"hover:bg-slate-50/40",children:[t.jsx("td",{className:"px-4 py-3 text-center border-r border-slate-200 text-slate-600 align-top",children:we+1}),t.jsx("td",{className:"px-4 py-3 text-center border-r border-slate-200 font-mono text-slate-800 font-semibold align-top",children:me.code}),t.jsx("td",{className:"px-4 py-3 border-r border-slate-200 font-bold text-slate-800 align-top",children:me.name}),t.jsx("td",{className:"px-4 py-3 border-r border-slate-200 text-slate-600 leading-relaxed align-top",children:t.jsx("textarea",{value:me.description||"",onChange:Se=>{m({kbliItems:c.kbliItems.map(Re=>Re.id===me.id?{...Re,description:Se.target.value}:Re)})},className:"w-full text-xs p-2 border border-slate-200 rounded focus:border-[#3b5998] outline-none resize-y min-h-[90px]",placeholder:"Edit uraian kegiatan jika diperlukan..."})}),t.jsx("td",{className:"px-4 py-3 text-center align-top whitespace-nowrap",children:t.jsx("button",{onClick:()=>m({kbliItems:c.kbliItems.filter(Se=>Se.id!==me.id)}),className:"p-1.5 hover:bg-red-50 text-slate-400 hover:text-red-500 rounded transition-all",title:"Hapus KBLI",children:t.jsx(dt,{className:"w-4 h-4 mx-auto"})})})]},me.id)),c.kbliItems.length===0&&t.jsx("tr",{children:t.jsx("td",{colSpan:5,className:"text-center py-10 text-slate-400 italic",children:'Belum ada data KBLI terpilih. Silakan klik tombol "Tambah Data" di atas.'})})]})]})})})]})}),c.resolutions.management&&(()=>{
  const me=[];
  const SeMgmt=new Set();
  const addMgmt=(rawItem,fallbackPos="DIREKTUR")=>{
    if(!rawItem||!rawItem.name)return;
    const trimmedName=String(rawItem.name).trim();
    if(!trimmedName)return;
    const key=trimmedName.toUpperCase();
    if(SeMgmt.has(key))return;
    const pos=String(rawItem.position||rawItem.managementPosition||rawItem.jabatan||fallbackPos||"DIREKTUR").trim();
    SeMgmt.add(key);
    me.push({
      name:trimmedName,
      position:pos.toUpperCase(),
      salutation:rawItem.salutation||"Tuan"
    });
  };

  (c.oldManagementItems||[]).forEach(item=>{
    if(item&&item.name)addMgmt(item,item.position||"DIREKTUR");
  });
  (c.managementItems||[]).forEach(item=>{
    if(item&&item.name)addMgmt(item,item.position||"DIREKTUR");
  });
  (c.shareholders||[]).forEach(sh=>{
    if(!sh||!sh.name)return;
    const pos=String(sh.managementPosition||sh.position||sh.jabatan||'').trim();
    const isMgmt=Boolean(sh.isManagement)||/direktur|direksi|komisaris/i.test(pos);
    if(isMgmt){
      addMgmt(sh,pos||"DIREKTUR");
    }
  });
  (c.directors||[]).forEach(d=>addMgmt(d,d.position||"DIREKTUR"));
  (c.commissioners||[]).forEach(com=>addMgmt(com,com.position||"KOMISARIS"));

  const we=[];
  const Se=new Set();
  (c.shareholders||[]).forEach(Re=>{
    var ua;
    Re.name&&!Se.has(Re.name.toUpperCase().trim())&&(
      Se.add(Re.name.toUpperCase().trim()),
      we.push({name:Re.name,nik:Re.nik||"",salutation:Re.salutation||"Tuan"})
    );
    Re.isProxy&&((ua=Re.proxyData)!=null&&ua.name)&&!Se.has(Re.proxyData.name.toUpperCase().trim())&&(
      Se.add(Re.proxyData.name.toUpperCase().trim()),
      we.push({name:Re.proxyData.name,nik:Re.proxyData.nik||"",salutation:Re.proxyData.salutation||"Tuan"})
    );
  });
  (c.oldManagementItems||[]).forEach(Re=>{
    if(Re&&Re.name&&!Se.has(Re.name.toUpperCase().trim())){
      Se.add(Re.name.toUpperCase().trim());
      we.push({name:Re.name,nik:Re.nik||"",salutation:Re.salutation||"Tuan"});
    }
  });
  (c.guests||[]).forEach(Re=>{
    Re.name&&!Se.has(Re.name.toUpperCase().trim())&&(
      Se.add(Re.name.toUpperCase().trim()),
      we.push({name:Re.name,nik:Re.nik||"",salutation:Re.salutation||"Tuan"})
    );
  });

  return t.jsx(Bs,{
    title:"DATA PERUBAHAN PENGURUS (DIREKSI & KOMISARIS)",
    children:t.jsxs("div",{
      className:"space-y-8",
      children:[
        t.jsxs("div",{
          className:"space-y-4",
          children:[
            t.jsxs("div",{
              className:"flex justify-between items-center mb-4 border-b border-slate-100 pb-2",
              children:[
                t.jsxs("div",{
                  children:[
                    t.jsxs("h4",{
                      className:"text-[13px] font-bold text-red-700 uppercase flex items-center gap-1.5",
                      children:[t.jsx(dt,{className:"w-4 h-4"})," 1. DAFTAR PENGURUS YANG DIBERHENTIKAN"]
                    }),
                    t.jsx("p",{
                      className:"text-[11px] text-slate-500 mt-1",
                      children:"Pilih nama pengurus lama yang diberhentikan atau mengundurkan diri."
                    })
                  ]
                }),
                t.jsxs("button",{
                  type:"button",
                  onClick:()=>{
                    const ua={
                      id:Math.random().toString(36).substring(2),
                      salutation:"Tuan",
                      name:"",
                      position:"DIREKTUR",
                      reason:"DIBERHENTIKAN_DENGAN_HORMAT",
                      resignationDate:""
                    };
                    m({managementDismissals:[...c.managementDismissals||[],ua]});
                  },
                  className:"text-[11px] bg-red-600 text-white px-3 py-1.5 rounded hover:bg-black transition-colors font-bold shadow-sm uppercase flex items-center gap-1.5",
                  children:[t.jsx(st,{className:"w-3.5 h-3.5"})," Tambah Pemberhentian"]
                })
              ]
            }),
            (c.managementDismissals||[]).length===0
              ? t.jsx("div",{
                  className:"text-center py-6 border border-dashed border-slate-200 rounded text-slate-400 text-[11px] bg-slate-50/50",
                  children:"Klik tombol di atas untuk menambah daftar pengurus yang diberhentikan."
                })
              : t.jsx("div",{
                  className:"grid grid-cols-1 gap-3",
                  children:(c.managementDismissals||[]).map((Re,ua)=>
                    t.jsxs("div",{
                      className:"p-3 border border-slate-200 rounded bg-white relative grid grid-cols-1 md:grid-cols-12 gap-3 items-end",
                      children:[
                        t.jsxs("div",{className:"md:col-span-1 text-[10px] font-bold text-slate-400",children:["#",ua+1]}),
                        t.jsxs("div",{
                          className:"md:col-span-4",
                          children:[
                            t.jsx(Ln,{label:"Pilih Pengurus (Direksi / Komisaris)"}),
                            t.jsxs("select",{
                              className:"w-full text-[12px] border border-slate-300 rounded p-1.5 bg-white font-medium focus:border-red-500 focus:outline-none",
                              value:Re.name,
                              onChange:ma=>{
                                const Ta=ma.target.value;
                                const Ua=me.find(gn=>gn.name===Ta);
                                m({
                                  managementDismissals:(c.managementDismissals||[]).map(gn=>
                                    gn.id===Re.id
                                      ? {
                                          ...gn,
                                          name:Ta,
                                          salutation:Ua?Ua.salutation:(gn.salutation||"Tuan"),
                                          position:Ua?Ua.position:(gn.position||"DIREKTUR")
                                        }
                                      : gn
                                  )
                                });
                              },
                              children:[
                                t.jsx("option",{value:"",children:"-- Pilih Nama --"}),
                                me.map((ma,Ta)=>
                                  t.jsxs("option",{
                                    value:ma.name,
                                    children:[ma.salutation," ",ma.name," (",ma.position,")"]
                                  },"mgmt-" + Ta)
                                ),
                                Re.name&&!me.some(gn=>gn.name===Re.name)
                                  ? t.jsx("option",{
                                      value:Re.name,
                                      children:(Re.salutation||"Tuan") + " " + Re.name + " (" + (Re.position||"DIREKTUR") + ")"
                                    })
                                  : null
                              ]
                            })
                          ]
                        }),
                        t.jsxs("div",{
                          className:"md:col-span-3",
                          children:[
                            t.jsx(Ln,{label:"Jabatan Saat Ini"}),
                            t.jsx("input",{
                              type:"text",
                              className:"w-full text-[12px] border border-slate-300 rounded p-1.5 bg-slate-50 font-medium uppercase",
                              value:Re.position,
                              onChange:ma=>{
                                m({
                                  managementDismissals:(c.managementDismissals||[]).map(Ta=>
                                    Ta.id===Re.id?{...Ta,position:ma.target.value}:Ta
                                  )
                                });
                              }
                            })
                          ]
                        }),
                        t.jsxs("div",{
                          className:"md:col-span-3",
                          children:[
                            t.jsx(Ln,{label:"Alasan"}),
                            t.jsxs("select",{
                              className:"w-full text-[12px] border border-slate-300 rounded p-1.5 bg-white font-medium",
                              value:Re.reason,
                              onChange:ma=>{
                                m({
                                  managementDismissals:(c.managementDismissals||[]).map(Ta=>
                                    Ta.id===Re.id?{...Ta,reason:ma.target.value}:Ta
                                  )
                                });
                              },
                              children:[
                                t.jsx("option",{value:"DIBERHENTIKAN_DENGAN_HORMAT",children:"Diberhentikan Hormat"}),
                                t.jsx("option",{value:"MENGUNDURKAN_DIRI",children:"Mengundurkan Diri"})
                              ]
                            })
                          ]
                        }),
                        t.jsx("div",{
                          className:"md:col-span-1 flex justify-end",
                          children:t.jsx("button",{
                            type:"button",
                            onClick:()=>{
                              m({managementDismissals:(c.managementDismissals||[]).filter(ma=>ma.id!==Re.id)});
                            },
                            className:"text-red-400 hover:text-red-600 p-1.5",
                            children:t.jsx(dt,{className:"w-4 h-4"})
                          })
                        })
                      ]
                    },Re.id)
                  )
                })
          ]
        }),
        t.jsxs("div",{
          className:"space-y-4",
          children:[
            t.jsxs("div",{
              className:"flex justify-between items-center mb-4 border-b border-slate-100 pb-2",
              children:[
                t.jsxs("div",{
                  children:[
                    t.jsxs("h4",{
                      className:"text-[13px] font-bold text-emerald-700 uppercase flex items-center gap-1.5",
                      children:[t.jsx(qP,{className:"w-4 h-4"})," 2. DAFTAR PENGURUS YANG DIANGKAT"]
                    }),
                    t.jsx("p",{
                      className:"text-[11px] text-slate-500 mt-1",
                      children:"Pilih nama pengurus baru yang diangkat (biasanya dari para pihak yang hadir)."
                    })
                  ]
                }),
                t.jsxs("button",{
                  type:"button",
                  onClick:()=>{
                    const ua={
                      id:Math.random().toString(36).substring(2),
                      salutation:"Tuan",
                      name:"",
                      position:"DIREKTUR"
                    };
                    m({managementAppointments:[...c.managementAppointments||[],ua]});
                  },
                  className:"text-[11px] bg-emerald-600 text-white px-3 py-1.5 rounded hover:bg-black transition-colors font-bold shadow-sm uppercase flex items-center gap-1.5",
                  children:[t.jsx(st,{className:"w-3.5 h-3.5"})," Tambah Pengangkatan"]
                })
              ]
            }),
            (c.managementAppointments||[]).length===0
              ? t.jsx("div",{
                  className:"text-center py-6 border border-dashed border-slate-200 rounded text-slate-400 text-[11px] bg-slate-50/50",
                  children:"Klik tombol di atas untuk menambah daftar pengurus yang diangkat."
                })
              : t.jsx("div",{
                  className:"grid grid-cols-1 gap-3",
                  children:(c.managementAppointments||[]).map((Re,ua)=>
                    t.jsxs("div",{
                      className:"p-3 border border-slate-200 rounded bg-white relative grid grid-cols-1 md:grid-cols-12 gap-3 items-end",
                      children:[
                        t.jsxs("div",{className:"md:col-span-1 text-[10px] font-bold text-slate-400",children:["#",ua+1]}),
                        t.jsxs("div",{
                          className:"md:col-span-5",
                          children:[
                            t.jsx(Ln,{label:"Pilih dari Para Pihak"}),
                            t.jsxs("select",{
                              className:"w-full text-[12px] border border-slate-300 rounded p-1.5 bg-white font-medium focus:border-emerald-500 focus:outline-none",
                              value:Re.name,
                              onChange:ma=>{
                                const Ta=ma.target.value;
                                const Ua=we.find(Va=>Va.name===Ta);
                                m({
                                  managementAppointments:(c.managementAppointments||[]).map(Va=>
                                    Va.id===Re.id
                                      ? {
                                          ...Va,
                                          name:Ta,
                                          salutation:Ua?Ua.salutation:"Tuan",
                                          nik:Ua?Ua.nik:""
                                        }
                                      : Va
                                  )
                                });
                              },
                              children:[
                                t.jsx("option",{value:"",children:"-- Pilih Nama --"}),
                                we.map((ma,Ta)=>
                                  t.jsxs("option",{
                                    value:ma.name,
                                    children:[ma.salutation," ",ma.name]
                                  },"app-" + Ta)
                                )
                              ]
                            })
                          ]
                        }),
                        t.jsxs("div",{
                          className:"md:col-span-5",
                          children:[
                            t.jsx(Ln,{label:"Jabatan Baru"}),
                            t.jsxs("select",{
                              className:"w-full text-[12px] border border-slate-300 rounded p-1.5 bg-white font-medium",
                              value:Re.position,
                              onChange:ma=>{
                                m({
                                  managementAppointments:(c.managementAppointments||[]).map(Ta=>
                                    Ta.id===Re.id?{...Ta,position:ma.target.value}:Ta
                                  )
                                });
                              },
                              children:[
                                t.jsx("option",{value:"DIREKTUR",children:"DIREKTUR"}),
                                t.jsx("option",{value:"DIREKTUR UTAMA",children:"DIREKTUR UTAMA"}),
                                t.jsx("option",{value:"KOMISARIS",children:"KOMISARIS"}),
                                t.jsx("option",{value:"KOMISARIS UTAMA",children:"KOMISARIS UTAMA"})
                              ]
                            })
                          ]
                        }),
                        t.jsx("div",{
                          className:"md:col-span-1 flex justify-end",
                          children:t.jsx("button",{
                            type:"button",
                            onClick:()=>{
                              m({managementAppointments:(c.managementAppointments||[]).filter(ma=>ma.id!==Re.id)});
                            },
                            className:"text-red-400 hover:text-red-600 p-1.5",
                            children:t.jsx(dt,{className:"w-4 h-4"})
                          })
                        })
                      ]
                    },Re.id)
                  )
                })
          ]
        }),
        t.jsx("div",{
          className:"pt-4 border-t border-slate-100",
          children:t.jsx(lie,{data:c,updateData:m})
        })
      ]
    })
  });
})(),c.resolutions.reappointment&&t.jsx(Bs,{title:"Pengangkatan Kembali Pengurus",children:t.jsxs("div",{className:"space-y-4",children:[t.jsx(ReappointmentPicker,{data:c,updateData:m}),t.jsx("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4 pb-4 border-b border-slate-100",children:t.jsxs("div",{children:[t.jsx(Ln,{label:"Tanggal Berakhir Masa Jabatan Sebelumnya"}),t.jsx(tt,{type:"date",value:c.reappointmentOldExpiredDate||"",onChange:me=>m({reappointmentOldExpiredDate:me.target.value}),className:"mt-1"}),t.jsx("p",{className:"text-[11px] text-slate-400 mt-1",children:"Kosongkan untuk default otomatis (e.g. 16 November 2025 atau sesuai tanggal RUPSLB)."})]})}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4 pb-4 border-b border-slate-100",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Tanggal Mulai Masa Jabatan Baru"}),t.jsx(tt,{type:"date",value:c.reappointmentStartDate||"",onChange:me=>m({reappointmentStartDate:me.target.value}),className:"mt-1"}),t.jsx("p",{className:"text-[11px] text-slate-400 mt-1",children:"Kosongkan untuk default otomatis sesuai tanggal berakhir sebelumnya."})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Tanggal Berakhir Masa Jabatan Baru"}),t.jsx(tt,{type:"date",value:c.reappointmentEndDate||"",onChange:me=>m({reappointmentEndDate:me.target.value}),className:"mt-1"}),t.jsx("p",{className:"text-[11px] text-slate-400 mt-1",children:"Kosongkan untuk default otomatis 5 tahun berikutnya."})]})]}),t.jsx(lie,{data:c,updateData:m})]})}),c.resolutions.companyNameChange&&t.jsx(Bs,{title:"PERUBAHAN NAMA PT",children:t.jsxs("div",{className:"space-y-3",children:[t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2 items-center",children:[t.jsx(Ln,{label:"Nama PT Baru"}),t.jsx("div",{className:"md:col-span-3",children:t.jsx(tt,{value:c.targetCompanyName||"",onChange:me=>m({targetCompanyName:me.target.value})})})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-2 items-center",children:[t.jsx(Ln,{label:"Singkatan PT Baru"}),t.jsx("div",{className:"md:col-span-3",children:t.jsx(tt,{value:c.targetCompanyShortName||"",onChange:me=>m({targetCompanyShortName:me.target.value})})})]})]})}),(c.resolutions.capitalBase||c.resolutions.capitalBaseDecrease)&&t.jsx(Bs,{title:"MODAL DASAR *",children:t.jsxs("div",{className:"space-y-4",children:[t.jsx("div",{className:"border border-slate-200 overflow-x-auto rounded-sm",children:t.jsxs("table",{className:"min-w-[600px] w-full text-left text-[12px]",children:[t.jsx("thead",{className:"bg-[#f9f9f9] border-b border-slate-200 font-bold uppercase",children:t.jsxs("tr",{children:[t.jsx("th",{className:"p-3 border-r border-slate-200",children:"Klasifikasi Saham"}),t.jsx("th",{className:"p-3 border-r border-slate-200",children:"Harga Per Lembar"}),t.jsx("th",{className:"p-3 border-r border-slate-200",children:"Jumlah Lembar Saham"}),t.jsx("th",{className:"p-3",children:"Total"})]})}),t.jsx("tbody",{children:t.jsxs("tr",{className:"border-b border-slate-200",children:[t.jsx("td",{className:"p-3 border-r border-slate-200",children:"Tanpa Klasifikasi"}),t.jsx("td",{className:"p-1 border-r border-slate-200",children:t.jsx(tt,{value:c.originalSharePrice===0?"":Pn(c.originalSharePrice),onChange:me=>{const we=xr(me.target.value),Re=(c.originalSharePrice>0?c.targetCapitalBase/c.originalSharePrice:0)*we;m({originalSharePrice:we,targetCapitalBase:Re})}})}),t.jsx("td",{className:"p-1 border-r border-slate-200",children:t.jsx(tt,{value:c.originalSharePrice>0?Pn(c.targetCapitalBase/c.originalSharePrice):"",onChange:me=>{const Se=xr(me.target.value)*c.originalSharePrice;m({targetCapitalBase:Se})}})}),t.jsxs("td",{className:"p-3",children:["Rp. ",Pn(c.targetCapitalBase)]})]})})]})}),t.jsxs("div",{className:"italic font-bold text-slate-700 text-[13px]",children:["Total modal dasar Rp. ",Pn(c.targetCapitalBase)]})]})}),(c.resolutions.capitalPaid||c.resolutions.capitalPaidDecrease)&&t.jsx(Bs,{title:"MODAL DITEMPATKAN DAN DISETOR *",children:t.jsxs("div",{className:"space-y-4",children:[t.jsx("div",{className:"border border-slate-200 overflow-x-auto rounded-sm",children:t.jsxs("table",{className:"min-w-[600px] w-full text-left text-[12px]",children:[t.jsx("thead",{className:"bg-[#f9f9f9] border-b border-slate-200 font-bold uppercase",children:t.jsxs("tr",{children:[t.jsx("th",{className:"p-3 border-r border-slate-200",children:"Klasifikasi Saham"}),t.jsx("th",{className:"p-3 border-r border-slate-200",children:"Harga Per Lembar"}),t.jsx("th",{className:"p-3 border-r border-slate-200",children:"Jumlah Lembar Saham"}),t.jsx("th",{className:"p-3",children:"Total"})]})}),t.jsx("tbody",{children:t.jsxs("tr",{className:"border-b border-slate-200",children:[t.jsx("td",{className:"p-3 border-r border-slate-200",children:"Tanpa Klasifikasi"}),t.jsxs("td",{className:"p-3 border-r border-slate-200",children:["Rp. ",Pn(c.originalSharePrice)]}),t.jsx("td",{className:"p-3 border-r border-slate-200",children:t.jsx(tt,{value:c.originalSharePrice>0?Pn(c.targetCapitalPaid/c.originalSharePrice):"",onChange:me=>{const we=xr(me.target.value);m({targetCapitalPaid:we*c.originalSharePrice})}})}),t.jsx("td",{className:"p-3",children:t.jsx(tt,{value:c.targetCapitalPaid===0?"":Pn(c.targetCapitalPaid),onChange:me=>m({targetCapitalPaid:xr(me.target.value)})})})]})})]})}),t.jsxs("div",{className:"italic font-bold text-slate-700 text-[13px]",children:["Total modal ditempatkan Rp. ",Pn(c.targetCapitalPaid)]})]})}),c.resolutions.shareholders&&(()=>{const me=[],we=new Set;return c.shareholders.forEach(Se=>{var Re;Se.name&&!we.has(Se.name.toUpperCase().trim())&&(we.add(Se.name.toUpperCase().trim()),me.push({name:Se.name,nik:Se.nik||"",salutation:Se.salutation||"Tuan"})),Se.isProxy&&((Re=Se.proxyData)!=null&&Re.name)&&!we.has(Se.proxyData.name.toUpperCase().trim())&&(we.add(Se.proxyData.name.toUpperCase().trim()),me.push({name:Se.proxyData.name,nik:Se.proxyData.nik||"",salutation:Se.proxyData.salutation||"Tuan"}))}),(c.guests||[]).forEach(Se=>{Se.name&&!we.has(Se.name.toUpperCase().trim())&&(we.add(Se.name.toUpperCase().trim()),me.push({name:Se.name,nik:Se.nik||"",salutation:Se.salutation||"Tuan"}))}),t.jsx(Bs,{title:"DATA PERALIHAN SAHAM (PILIH NAMA)",children:t.jsxs("div",{className:"space-y-4",children:[t.jsxs("div",{className:"flex justify-between items-center mb-4 text-wrap gap-4",children:[t.jsxs("div",{children:[t.jsxs("h4",{className:"text-[13px] font-bold text-[#3b5998] uppercase flex items-center gap-1.5",children:[t.jsx(RL,{className:"w-4 h-4 text-[#3b5998]"})," Form Peralihan / Pemindahan Hak Atas Saham"]}),t.jsx("p",{className:"text-[11px] text-slate-500 mt-1",children:"Pilih nama pemegang saham yang mengalihkan (From), penerima pengalihan (To), jumlah lembar saham, dan jenis pengalihan (AJB atau Hibah)."})]}),t.jsxs("button",{type:"button",onClick:()=>{const Re={id:Math.random().toString(36).substring(2),fromName:"",transferType:"AJB",toName:"",sharesTransferred:0,toType:"EXISTING",toSalutation:"Tuan",toNik:""};m({shareTransfersNew:[...c.shareTransfersNew||[],Re]})},className:"text-[11px] bg-[#3b5998] text-white px-3 py-1.5 rounded hover:bg-slate-900 transition-colors font-bold shadow-sm uppercase shrink-0 flex items-center gap-1.5 mb-1 cursor-pointer select-none",children:[t.jsx(st,{className:"w-3.5 h-3.5"})," Tambah Form Peralihan"]})]}),(c.shareTransfersNew||[]).length===0?t.jsx("div",{className:"text-center py-8 border border-dashed border-slate-200 rounded text-slate-500 text-[12px] bg-slate-50",children:'Belum ada data pengalihan saham secara dinamis. Silakan klik "Tambah Form Peralihan" untuk menampilkan form peralihan saham.'}):t.jsx("div",{className:"space-y-6",children:(c.shareTransfersNew||[]).map((Se,Re)=>t.jsxs("div",{className:"p-4 border border-slate-200 rounded bg-[#fcfcfc] shadow-xs relative space-y-4",children:[t.jsx("button",{type:"button",onClick:()=>{m({shareTransfersNew:(c.shareTransfersNew||[]).filter(ua=>ua.id!==Se.id)})},className:"absolute top-3 right-3 text-red-500 hover:text-red-700 p-1 cursor-pointer z-10",title:"Hapus",children:t.jsx(dt,{className:"w-4 h-4"})}),t.jsx("div",{className:"text-[12px] font-bold text-[#3b5998] border-b border-slate-200 pb-1 flex items-center gap-1.5 mb-3",children:t.jsxs("span",{children:["PERALIHAN SAHAM #",Re+1]})}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Peralihan Saham Dari (Pilih Nama Pemilik Saham Lama)",required:!0}),t.jsxs("select",{className:"w-full text-[12px] border border-slate-300 rounded p-1.5 bg-white font-medium focus:border-indigo-500 focus:outline-none uppercase",value:Se.fromName||"",onChange:ua=>{const ma=ua.target.value;m({shareTransfersNew:(c.shareTransfersNew||[]).map(Ta=>Ta.id===Se.id?{...Ta,fromName:ma}:Ta)})},children:[t.jsx("option",{value:"",children:"-- PILIH PEMILIK SAHAM LAMA --"}),(c.shareholders||[]).map((ua,ma)=>{var Ta;return t.jsx("option",{value:ua.name,children:(Ta=ua.name)==null?void 0:Ta.toUpperCase()},ua.id?`sh-from-${ua.id}-${ma}`:`sh-from-idx-${ma}`)})]})]}),t.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-2 gap-2",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Hubungan AJB / Hibah",required:!0}),t.jsxs("select",{className:"w-full text-[12px] border border-slate-300 rounded p-1.5 bg-white font-medium focus:border-indigo-500 focus:outline-none",value:Se.transferType,onChange:ua=>{m({shareTransfersNew:(c.shareTransfersNew||[]).map(ma=>ma.id===Se.id?{...ma,transferType:ua.target.value}:ma)})},children:[t.jsx("option",{value:"AJB",children:"AJB (Akta Jual Beli)"}),t.jsx("option",{value:"HIBAH",children:"Hibah"})]})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Jumlah Saham (Lembar)",required:!0}),t.jsx(tt,{type:"text",placeholder:"Jumlah saham...",value:Se.sharesTransferred===0?"":Pn(Se.sharesTransferred),onChange:ua=>{const ma=xr(ua.target.value);m({shareTransfersNew:(c.shareTransfersNew||[]).map(Ta=>Ta.id===Se.id?{...Ta,sharesTransferred:ma}:Ta)})}})]})]})]}),t.jsxs("div",{className:"p-4 bg-blue-50/50 rounded border border-blue-100/50 space-y-4 mt-2",children:[t.jsx("div",{className:"text-[12px] font-bold text-slate-700 uppercase flex flex-col md:flex-row md:items-center justify-between gap-2 pb-2 border-b border-blue-100/50",children:t.jsxs("span",{className:"flex items-center gap-1",children:[t.jsx(RL,{className:"w-3.5 h-3.5 text-blue-600"})," Peralihan Saham Kepada"]})}),t.jsx("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4",children:t.jsxs("div",{children:[t.jsx(Ln,{label:"Pilih Penerima dari Para Pihak",required:!0}),t.jsxs("select",{className:"w-full text-[12px] border border-slate-300 rounded p-1.5 bg-white font-medium focus:border-indigo-500 focus:outline-none uppercase",value:Se.toName||"",onChange:ua=>{const ma=ua.target.value,Ta=me.find(Ua=>Ua.name===ma);m({shareTransfersNew:(c.shareTransfersNew||[]).map(Ua=>Ua.id===Se.id?{...Ua,toName:ma,toSalutation:Ta?Ta.salutation:"Tuan",toNik:Ta?Ta.nik:""}:Ua)})},children:[t.jsx("option",{value:"",children:"-- PILIH ORANG DARI PARA PIHAK --"}),me.map((ua,ma)=>{var Ta;return t.jsx("option",{value:ua.name,children:(Ta=ua.name)==null?void 0:Ta.toUpperCase()},`${ua.name}-${ma}`)})]})]})})]})]},Se.id))})]})})})(),c.resolutions.capitalPaid&&(()=>{const me=[],we=new Set;return c.shareholders.forEach(Se=>{var Re;Se.name&&!we.has(Se.name.toUpperCase().trim())&&(we.add(Se.name.toUpperCase().trim()),me.push({name:Se.name,nik:Se.nik||"",salutation:Se.salutation||"Tuan"})),Se.isProxy&&((Re=Se.proxyData)!=null&&Re.name)&&!we.has(Se.proxyData.name.toUpperCase().trim())&&(we.add(Se.proxyData.name.toUpperCase().trim()),me.push({name:Se.proxyData.name,nik:Se.proxyData.nik||"",salutation:Se.proxyData.salutation||"Tuan"}))}),(c.guests||[]).forEach(Se=>{Se.name&&!we.has(Se.name.toUpperCase().trim())&&(we.add(Se.name.toUpperCase().trim()),me.push({name:Se.name,nik:Se.nik||"",salutation:Se.salutation||"Tuan"}))}),t.jsx(Bs,{title:"DATA PENINGKATAN MODAL / PENGAMBILAN SAHAM BARU",children:t.jsxs("div",{className:"space-y-4",children:[t.jsxs("div",{className:"flex justify-between items-center mb-4",children:[t.jsxs("div",{children:[t.jsxs("h4",{className:"text-[13px] font-bold text-[#3b5998] uppercase flex items-center gap-1.5",children:[t.jsx(e7,{className:"w-4 h-4 text-[#3b5998]"})," Form Pengambilan Saham Yang Diambil Oleh Siapa"]}),t.jsx("p",{className:"text-[11px] text-slate-500 mt-1",children:"Pilih nama pemegang saham yang mengambil/menyerap bagian modal peningkatan saham baru serta jumlah saham yang diambil."})]}),t.jsxs("button",{type:"button",onClick:()=>{const Re={id:Math.random().toString(36).substring(2),subscriberName:"",sharesCount:0};m({capitalSubscriptionsNew:[...c.capitalSubscriptionsNew||[],Re]})},className:"text-[11px] bg-[#3b5998] text-white px-3 py-1.5 rounded hover:bg-slate-900 transition-colors font-bold shadow-sm uppercase flex items-center gap-1.5",children:[t.jsx(st,{className:"w-3.5 h-3.5"})," Tambah Pengambil Saham"]})]}),(c.capitalSubscriptionsNew||[]).length===0?t.jsx("div",{className:"text-center py-8 border border-dashed border-slate-200 rounded text-slate-500 text-[12px] bg-slate-50",children:'Belum ada data pengambilan saham baru. Silakan klik "Tambah Pengambil Saham" untuk menampilkan form peningkatan modal.'}):t.jsx("div",{className:"space-y-4",children:(c.capitalSubscriptionsNew||[]).map((Se,Re)=>t.jsxs("div",{className:"p-4 border border-slate-200 rounded bg-[#fcfcfc] shadow-xs relative space-y-4",children:[t.jsx("button",{type:"button",onClick:()=>{m({capitalSubscriptionsNew:(c.capitalSubscriptionsNew||[]).filter(ua=>ua.id!==Se.id)})},className:"absolute top-3 right-3 text-red-500 hover:text-red-700 p-1",title:"Hapus",children:t.jsx(dt,{className:"w-4 h-4"})}),t.jsx("div",{className:"text-[12px] font-bold text-[#3b5998] border-b border-slate-200 pb-1 flex items-center gap-1.5",children:t.jsxs("span",{children:["PENGAMBILAN SAHAM BARU #",Re+1]})}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4",children:[t.jsxs("div",{children:[t.jsx(Ln,{label:"Saham Diambil Oleh (Pilih dari Para Pihak)",required:!0}),t.jsxs("select",{className:"w-full text-[12px] border border-slate-300 rounded p-1.5 bg-white font-medium focus:border-indigo-500 focus:outline-none uppercase",value:Se.subscriberName||"",onChange:ua=>{m({capitalSubscriptionsNew:(c.capitalSubscriptionsNew||[]).map(ma=>ma.id===Se.id?{...ma,subscriberName:ua.target.value}:ma)})},children:[t.jsx("option",{value:"",children:"-- PILIH ORANG DARI PARA PIHAK --"}),me.map((ua,ma)=>{var Ta;return t.jsxs("option",{value:ua.name,children:[ua.salutation||"Tuan"," ",(Ta=ua.name)==null?void 0:Ta.toUpperCase()," ",ua.nik?`(NIK: ${ua.nik})`:""]},`${ua.name}-${ma}`)})]})]}),t.jsxs("div",{children:[t.jsx(Ln,{label:"Jumlah Saham Diambil (Lembar)",required:!0}),t.jsx(tt,{type:"text",placeholder:"Masukkan jumlah saham...",value:Se.sharesCount===0?"":Pn(Se.sharesCount),onChange:ua=>{const ma=xr(ua.target.value);m({capitalSubscriptionsNew:(c.capitalSubscriptionsNew||[]).map(Ta=>Ta.id===Se.id?{...Ta,sharesCount:ma}:Ta)})}})]})]})]},Se.id))})]})})})(),(()=>{const me=c.resolutions.capitalBase||c.resolutions.capitalPaid||c.resolutions.capitalBaseDecrease||c.resolutions.capitalPaidDecrease,we=c.resolutions.shareholders;if(!me&&!we)return null;let Se="Data calon Pemegang saham/Direksi/Komisaris *";me&&!we?Se="PEMEGANG SAHAM SETELAH PERUBAHAN MODAL *":me&&we&&(Se="Data calon Pemegang saham/Direksi/Komisaris / SETELAH PERUBAHAN MODAL *");const Re=()=>{const ua=L8(c);m({finalShareholders:ua})};return t.jsx(Bs,{title:Se,children:t.jsxs("div",{className:"space-y-4",children:[t.jsxs("div",{className:"flex justify-between items-center gap-2 flex-wrap bg-slate-50 p-3 rounded border border-slate-200",children:[t.jsxs("p",{className:"text-[12px] text-slate-600",children:[t.jsx("strong",{children:"Petunjuk:"})," Sinkronkan susunan pemegang saham baru secara otomatis dari data Peningkatan Modal & Peralihan Saham di atas."]}),t.jsxs("div",{className:"flex gap-2",children:[t.jsxs("button",{type:"button",onClick:Re,className:"bg-blue-600 text-white px-3 py-1.5 rounded-sm text-[12px] font-bold shadow hover:bg-blue-700 transition-colors flex items-center gap-1.5",children:[t.jsx(Ht,{className:"w-4 h-4"})," Kalkulasi Otomatis"]}),t.jsxs("button",{type:"button",onClick:()=>ee("baru"),className:"bg-[#222d32] text-white px-3 py-1.5 rounded-sm text-[12px] font-bold shadow hover:bg-black transition-colors flex items-center gap-1",children:[t.jsx(st,{className:"w-4 h-4"})," Tambah Data"]})]})]}),t.jsx("div",{className:"border border-slate-200 overflow-x-auto rounded-sm",children:t.jsxs("table",{className:"min-w-[600px] w-full text-left text-[11px]",children:[t.jsx("thead",{className:"bg-[#f9f9f9] border-b border-slate-200 font-bold uppercase",children:t.jsxs("tr",{children:[t.jsx("th",{className:"p-2.5 border-r border-slate-200",children:"Nama"}),t.jsx("th",{className:"p-2.5 border-r border-slate-200 text-center",children:"Jumlah Lembar Saham"}),t.jsx("th",{className:"p-2.5 border-r border-slate-200 text-right",children:"Nominal (Rupiah)"}),t.jsx("th",{className:"p-2.5 text-center",children:"Aksi"})]})}),t.jsxs("tbody",{children:[(c.finalShareholders||[]).map(ua=>t.jsxs("tr",{className:"border-b border-slate-200 last:border-0 hover:bg-slate-50 transition-colors text-[10px]",children:[t.jsx("td",{className:"p-2.5 border-r border-slate-200 font-bold uppercase",children:ua.name}),t.jsx("td",{className:"p-2.5 border-r border-slate-200 text-center font-mono",children:Pn(ua.sharesOwned)}),t.jsxs("td",{className:"p-2.5 border-r border-slate-200 text-right font-mono font-semibold",children:["Rp. ",Pn(ua.sharesOwned*(c.originalSharePrice||1e6))]}),t.jsxs("td",{className:"p-2.5 text-center text-blue-600 flex items-center justify-center gap-2",children:[t.jsxs("button",{onClick:()=>ee("baru",ua),className:"hover:underline flex items-center gap-0.5",children:[t.jsx(Co,{className:"w-3 h-3"})," Edit"]}),t.jsx("span",{className:"text-slate-300",children:"|"}),t.jsxs("button",{onClick:()=>z(ua.id,"baru"),className:"hover:underline text-red-500 flex items-center gap-0.5",children:[t.jsx(dt,{className:"w-3 h-3"})," Hapus"]})]})]},ua.id)),(!c.finalShareholders||c.finalShareholders.length===0)&&t.jsx("tr",{children:t.jsx("td",{colSpan:4,className:"p-4 text-center text-slate-400 italic",children:"Belum ada data pengurus/pemegang saham baru. Gunakan tombol Kalkulasi Otomatis di atas."})})]})]})})]})})})(),t.jsx(Bs,{title:"Kuasa",children:t.jsx("div",{className:"space-y-6",children:t.jsxs("div",{children:[t.jsx(Ln,{label:"Pemberian Kuasa Notaril",required:!0}),t.jsxs("div",{className:"flex gap-4 mt-2",children:[t.jsxs("label",{className:"flex items-center gap-2 text-[13px] cursor-pointer",children:[t.jsx("input",{type:"radio",checked:c.representativeType==="EXISTING",onChange:()=>m({representativeType:"EXISTING"})}),t.jsx("span",{children:"Dari Pemegang Saham"})]}),t.jsxs("label",{className:"flex items-center gap-2 text-[13px] cursor-pointer",children:[t.jsx("input",{type:"radio",checked:c.representativeType==="MANUAL",onChange:()=>m({representativeType:"MANUAL"})}),t.jsx("span",{children:"Input Manual"})]})]}),c.representativeType==="EXISTING"?t.jsxs("div",{className:"mt-3",children:[t.jsx(Ln,{label:"Pilih Pemegang Saham"}),t.jsxs(Vh,{value:c.authorizedRepresentativeId||"",onChange:me=>m({authorizedRepresentativeId:me.target.value}),children:[t.jsx("option",{value:"",children:"-- Pilih --"}),[...c.shareholders,...c.finalShareholders.filter(me=>!c.shareholders.some(we=>we.id===me.id))].map(me=>t.jsx("option",{value:me.id,children:me.name},me.id?`rep-${me.id}`:`rep-${me.name||""}`))]})]}):t.jsxs("div",{className:"mt-4 p-4 border border-slate-200 rounded bg-slate-50",children:[t.jsx("h4",{className:"text-[12px] font-bold text-slate-500 uppercase mb-3",children:"Data Kuasa (Manual)"}),t.jsx(dU,{shareholder:c.manualRepresentative,onChange:me=>Qe(me),hideManagement:!0,hideFinancials:!0,totalSharesAllowed:0,otherAllocated:0})]})]})})}),t.jsxs("div",{className:"space-y-6 pb-12",children:[A.resolutions.shareholders&&t.jsx(Bs,{title:"DRAFT AKTA PERALIHAN SAHAM (JUAL BELI / HIBAH)",isOpen:!0,children:t.jsxs("div",{className:"space-y-4",children:[t.jsxs("p",{className:"text-[13px] text-slate-600 mb-4 font-normal",children:["Terdapat agenda ",t.jsx("strong",{children:"Peralihan Saham"}),". Silakan lengkapi data Draft Akta Peralihan di bawah ini."]}),t.jsx($Ae,{ref:U,companyData:A,onUpdateShareTransfer:(me,we)=>{const Re=(A.shareTransfersNew&&A.shareTransfersNew.length>0?A.shareTransfersNew:A.shareTransfers||[]).map(ua=>ua.id===me?{...ua,...we}:ua);m({shareTransfersNew:Re,shareTransfers:Re})}})]})})]})]});
};

export default RUPSLBFormFields;
