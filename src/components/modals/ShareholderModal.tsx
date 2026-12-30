import React from 'react';
import { Modal } from '../../../components/Modal';
import ShareholderEditor from "../editors/ShareholderEditor";
import { Loader2, Image as ImageIcon, Maximize2, Minus, Plus, RotateCw, ScanLine, ShieldCheck, X } from 'lucide-react';
import { getApiUrl, getAuthHeaders } from '../../lib/api';

interface ShareholderModalProps {
  editingShareholder: any | null;
  setEditingShareholder: (sh: any | null) => void;
  editMode: 'lama' | 'baru' | 'pengganti' | 'pengganti_saham' | null;
  setEditMode: (mode: any) => void;
  data: any;
  currentTargetSharesPaid: number;
  saveShareholder: (s: any) => void;
  profiles?: any[];
  excludeCompanyIdOrName?: string;
  globalSharePrice?: number;
}

export const ShareholderModal: React.FC<ShareholderModalProps> = ({
  editingShareholder,
  setEditingShareholder,
  editMode,
  setEditMode,
  data,
  currentTargetSharesPaid,
  saveShareholder,
  profiles,
  excludeCompanyIdOrName,
  globalSharePrice
}) => {
  const [isSaving, setIsSaving] = React.useState(false);
  const [readingKtp, setReadingKtp] = React.useState(false);
  const [ktpFile, setKtpFile] = React.useState<File | null>(null);
  const [zoom, setZoom] = React.useState(100);
  const [rotation, setRotation] = React.useState(0);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const [previewUrl, setPreviewUrl] = React.useState('');
  const ktpRereadRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    if (!ktpFile) { setPreviewUrl(''); return; }
    const url = URL.createObjectURL(ktpFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [ktpFile]);

  React.useEffect(() => {
    setKtpFile(null);
    setZoom(100);
    setRotation(0);
  }, [editingShareholder?.id]);

  const uploadKtp = async (file: File) => {
    if (file.size > 15 * 1024 * 1024) throw new Error('Ukuran foto KTP maksimal 15 MB.');
    if (file.type && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Foto KTP harus berformat JPG, PNG, atau WebP.');
    }
    const clientId = data?.selectedProfileId || data?.id;
    const companyName = data?.companyName || data?.name;
    if (!clientId || !companyName) throw new Error('Profil klien belum memiliki ID atau nama untuk menentukan folder Google Drive.');
    const headers = await getAuthHeaders();
    const folderResponse = await fetch(getApiUrl('/api/v2/drive/ensure-client-folder'), {
      method: 'POST', headers,
      body: JSON.stringify({ clientId, companyName, clientType: data?.clientType || data?.companyType || 'PT' })
    });
    const folderData = await folderResponse.json();
    if (!folderResponse.ok || !folderData?.folderId) throw new Error(folderData?.error || 'Folder klien di Google Drive gagal disiapkan.');

    const subfolderResponse = await fetch(getApiUrl('/api/v2/drive/ensure-folder'), {
      method: 'POST', headers,
      body: JSON.stringify({ parentId: folderData.folderId, name: 'IDENTITAS PEMEGANG SAHAM' })
    });
    const subfolderData = await subfolderResponse.json();
    if (!subfolderResponse.ok || !subfolderData?.folder?.id) throw new Error(subfolderData?.error || 'Folder identitas gagal disiapkan.');

    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Foto KTP gagal dibaca.'));
      reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
      reader.readAsDataURL(file);
    });
    const safeName = (editingShareholder?.name || 'PEMEGANG SAHAM').replace(/[^a-z0-9 -]/gi, '').trim().replace(/\s+/g, '_');
    const extension = file.name.match(/\.[a-z0-9]+$/i)?.[0] || '.jpg';
    const fileName = `KTP_${safeName}_${Date.now()}${extension}`;
    const uploadResponse = await fetch(getApiUrl('/api/v2/drive/upload-file'), {
      method: 'POST', headers,
      body: JSON.stringify({ fileName, mimeType: file.type || 'image/jpeg', parentFolderId: subfolderData.folder.id, base64 })
    });
    const uploadData = await uploadResponse.json();
    if (!uploadResponse.ok || !uploadData?.file?.id) throw new Error(uploadData?.error || 'Foto KTP gagal diunggah ke Google Drive.');
    return { ktpDriveFileId: uploadData.file.id, ktpDriveFileName: fileName, ktpDriveWebViewLink: uploadData.file.webViewLink };
  };

  const handleSave = async () => {
    if (!editingShareholder || isSaving || readingKtp) return;
    setIsSaving(true);
    try {
      const savedShareholder = ktpFile
        ? { ...editingShareholder, ...(await uploadKtp(ktpFile)) }
        : editingShareholder;
      await saveShareholder(savedShareholder);
    } catch (err) {
      console.error('Error saving shareholder:', err);
      alert(err instanceof Error ? err.message : 'Data pemegang saham gagal disimpan.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(editingShareholder)}
      onClose={() => { if (!isSaving) { setEditingShareholder(null); setEditMode(null); } }}
      title={editingShareholder?.isOtherParty ? "Formulir Lengkap Pihak Lain" : editMode === 'pengganti' ? "Formulir Lengkap Pengganti / Pengurus Baru" : editMode === 'pengganti_saham' ? "Formulir Lengkap Penerima Peralihan Saham Baru" : (data?.clientType === 'CV' || data?.companyType === 'CV') ? "Tambah Pesero Pengurus & Komanditer" : "Tambah Pemegang Saham, Komisaris dan Direksi"}
      maxWidth="max-w-[min(1500px,96vw)]"
      headerColor="bg-white text-slate-800 border-b border-slate-200"
      footer={
        <div className="flex justify-end gap-3">
          <button 
            type="button" 
            disabled={isSaving} 
            onClick={() => { setEditingShareholder(null); setEditMode(null); }} 
            className="px-6 py-2.5 border border-slate-300 bg-white text-slate-700 rounded-lg font-bold text-xs sm:text-sm hover:bg-slate-50 transition-all cursor-pointer disabled:opacity-50"
          >
            BATAL
          </button>
          <button 
            type="button" 
            disabled={isSaving || readingKtp}
            onClick={handleSave} 
            className="px-7 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-bold text-xs sm:text-sm transition-all shadow-sm cursor-pointer disabled:opacity-50 flex items-center gap-2"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isSaving ? "MENYIMPAN DATA..." : "SIMPAN DATA"}</span>
          </button>
        </div>
      }
    >
      {editingShareholder && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(380px,0.92fr)]">
        <div className="min-w-0">
        <ShareholderEditor 
          shareholder={editingShareholder}
          onChange={(updates: any) => {
            setEditingShareholder((prev: any) => ({
              ...(prev || editingShareholder),
              ...updates
            }));
          }}
          globalSharePrice={globalSharePrice !== undefined ? globalSharePrice : (data?.originalSharePrice || data?.nilaiPerLembar || 0)}
          totalSharesAllowed={editMode === 'lama' ? data.originalTotalShares : (data.resolutions?.capitalPaid || data.resolutions?.capitalPaidDecrease ? currentTargetSharesPaid : data.originalTotalShares)}
          otherAllocated={(editMode === 'lama' ? (data.shareholders || []) : (data.finalShareholders || []))
            .filter((s: any) => s.id !== editingShareholder.id)
            .reduce((sum: number, s: any) => {
              let shares = s.sharesOwned;
              if (editMode === 'baru' && editingShareholder.isAcquisition && (editingShareholder.acquisitionSourceId === s.id || (s.linkedPartyId && editingShareholder.acquisitionSourceId === s.linkedPartyId))) {
                shares = Math.max(0, shares - (editingShareholder.acquisitionShares || 0));
              }
              return sum + shares;
            }, 0)
          }
          existingData={editMode === 'lama' ? [] : [
            ...(data.shareholders || []),
            ...(data.oldManagementItems || []).filter((m: any) => !(data.shareholders || []).some((s: any) => (s.name || '').toUpperCase() === (m.name || '').toUpperCase()))
          ]}
          oldSharesOwned={(data.shareholders || []).find((s: any) => (s.name || '').trim().toUpperCase() === (editingShareholder.name || '').trim().toUpperCase())?.sharesOwned || 0}
          isOld={editMode === 'lama' || editMode === 'pengganti' || editMode === 'pengganti_saham'}
          hasTransferAgenda={(editMode === 'pengganti' || editMode === 'pengganti_saham') ? false : data.resolutions?.shareholders}
          hasManagementAgenda={(editMode === 'pengganti' || editMode === 'pengganti_saham') ? true : data.resolutions?.management}
          hasCapitalChange={(editMode === 'pengganti' || editMode === 'pengganti_saham') ? false : (data.resolutions?.capitalBase || data.resolutions?.capitalPaid || data.resolutions?.capitalBaseDecrease || data.resolutions?.capitalPaidDecrease)}
          hideFinancials={Boolean(editingShareholder?.isOtherParty) || editMode === 'pengganti' || editMode === 'pengganti_saham' || editMode === 'baru'}
          hideManagement={Boolean(editingShareholder?.isOtherParty) || editMode === 'baru'}
          availableParties={(editMode === 'pengganti' || editMode === 'pengganti_saham' || editMode === 'baru') ? data.shareholders : undefined}
          profiles={profiles}
          isCv={data?.clientType === 'CV' || data?.companyType === 'CV'}
          excludeCompanyIdOrName={excludeCompanyIdOrName || data?.selectedProfileId || data?.id || data?.companyName}
          onKtpFileSelected={setKtpFile}
          onReadingKtp={setReadingKtp}
          onChooseKtp={() => document.getElementById('shareholder-ktp-input')?.click()}
          selectedKtpFile={ktpFile}
          ktpRereadRef={ktpRereadRef}
        />
        </div>
        {!editingShareholder.isOtherParty && !editingShareholder.isForeign && editingShareholder.shareholderType !== 'BADAN_HUKUM' && (
          <aside className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:sticky xl:top-0 xl:self-start">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-800"><ImageIcon className="h-5 w-5 text-blue-700" /> Preview KTP</h3>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${ktpFile || editingShareholder.ktpDriveFileId ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                {readingKtp ? 'Membaca KTP…' : ktpFile ? 'Foto dipilih' : editingShareholder.ktpDriveFileId ? 'Tersimpan di Drive' : 'Belum ada foto'}
              </span>
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-2 border-y border-slate-100 py-2">
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50">
                <button type="button" onClick={() => setZoom(v => Math.max(50, v - 10))} className="rounded-l-lg p-2 hover:bg-white" aria-label="Perkecil"><Minus size={15}/></button>
                <span className="min-w-12 text-center text-xs font-semibold">{zoom}%</span>
                <button type="button" onClick={() => setZoom(v => Math.min(200, v + 10))} className="rounded-r-lg p-2 hover:bg-white" aria-label="Perbesar"><Plus size={15}/></button>
              </div>
              <button type="button" onClick={() => setRotation(v => (v + 90) % 360)} className="rounded-lg border border-slate-200 p-2 hover:bg-slate-50" title="Putar"><RotateCw size={15}/></button>
              <button type="button" onClick={() => setIsFullscreen(true)} className="rounded-lg border border-slate-200 p-2 hover:bg-slate-50" title="Layar penuh"><Maximize2 size={15}/></button>
              <button type="button" onClick={() => document.getElementById('shareholder-ktp-input')?.click()} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"><ImageIcon size={14}/> Ganti Foto</button>
              <button type="button" onClick={() => ktpRereadRef.current ? ktpRereadRef.current() : document.getElementById('shareholder-ktp-input')?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100"><ScanLine size={14}/> Baca Ulang OCR</button>
            </div>
            <div className="flex min-h-[300px] items-center justify-center overflow-auto rounded-xl border border-blue-100 bg-gradient-to-br from-sky-100 via-blue-50 to-cyan-100 p-3 sm:min-h-[420px]">
              {previewUrl ? <img src={previewUrl} alt="Pratinjau foto KTP" className="max-h-[520px] max-w-full rounded-lg object-contain shadow-sm transition-transform" style={{ transform: `scale(${zoom / 100}) rotate(${rotation}deg)` }} /> : editingShareholder.ktpDriveWebViewLink ? <a href={editingShareholder.ktpDriveWebViewLink} target="_blank" rel="noreferrer" className="rounded-xl border border-blue-200 bg-white px-5 py-4 text-center text-sm font-semibold text-blue-800 hover:bg-blue-50">Buka KTP tersimpan di Google Drive<br/><span className="mt-1 block text-xs font-normal text-slate-500">{editingShareholder.ktpDriveFileName || 'Lihat file'}</span></a> : <div className="max-w-sm text-center text-blue-900"><ImageIcon className="mx-auto mb-3 h-10 w-10 text-blue-500"/><p className="font-bold">Pratinjau KTP muncul di sini</p><p className="mt-1 text-xs text-blue-800/75">Pilih foto KTP untuk membaca data dan memeriksa hasilnya sebelum disimpan.</p></div>}
            </div>
            <div className="mt-3 flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-600"><ShieldCheck size={15}/> OCR diproses lokal · foto disimpan privat di Google Drive saat Simpan Data</div>
          </aside>
        )}
        {isFullscreen && previewUrl && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/90 p-6" onClick={() => setIsFullscreen(false)}><button type="button" className="absolute right-5 top-5 rounded-full bg-white p-3 text-slate-800" onClick={() => setIsFullscreen(false)} aria-label="Tutup pratinjau"><X/></button><img src={previewUrl} alt="KTP layar penuh" className="max-h-full max-w-full object-contain" style={{ transform: `rotate(${rotation}deg)` }} /></div>}
        </div>
      )}
    </Modal>
  );
};
