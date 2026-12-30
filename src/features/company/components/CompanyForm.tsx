import React, { useState } from 'react';
import { UploadSkButton } from './UploadSkButton';
import { CompanyFormProps } from '../types/company.types';
import { OperationType } from '../../../../src/lib/firebase';
import {
  GeneralInformationSection,
  CompanyIdentitySection,
  LegalInformationSection,
  ContactSection,
  PicSection,
  StatusSection,
  CapitalSection,
  AddressSection,
  ShareholderSection,
} from '../sections';

// Shared UI helper components used across form sections
export const AhuSection = ({ title, children, isOpen = true }: { title: string, children: React.ReactNode, isOpen?: boolean }) => {
  const [open, setOpen] = useState(isOpen);
  return (
    <div className="bg-white border border-slate-200 rounded-sm mb-4 shadow-sm w-full max-w-full min-w-0 overflow-hidden">
      <div 
        onClick={() => setOpen(!open)}
        className="bg-[#f5f5f5] px-3 sm:px-4 py-2 flex justify-between items-center cursor-pointer border-b border-slate-200 group min-w-0"
      >
        <span className="text-[12px] font-bold text-[#333] uppercase truncate pr-2">{title}</span>
        <span className="text-slate-400 group-hover:text-slate-600 text-xs shrink-0">
          {open ? '▲' : '▼'}
        </span>
      </div>
      {open && (
        <div className="p-3 sm:p-4 bg-white w-full max-w-full min-w-0">
          {children}
        </div>
      )}
    </div>
  );
};

export const AhuLabel = ({ label, required }: { label: string, required?: boolean }) => {
  return (
    <label className="text-[11px] font-bold text-slate-600 block uppercase">
      {label} {required && <span className="text-red-500">*</span>}
    </label>
  );
};

export const AhuInput = ({ className = '', ...props }: React.InputHTMLAttributes<HTMLInputElement>) => {
  return (
    <input 
      {...props} 
      className={`w-full text-[12px] border border-slate-300 rounded-sm p-1.5 font-medium focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none transition-all ${className}`} 
    />
  );
};

export const AhuSelect = ({ className = '', children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) => {
  return (
    <select 
      {...props} 
      className={`w-full text-[12px] border border-slate-300 rounded-sm p-1.5 bg-white font-medium focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none transition-all ${className}`}
    >
      {children}
    </select>
  );
};

export const CompanyForm: React.FC<CompanyFormProps> = ({
  data,
  isProfilePreview,
  setIsProfilePreview,
  updateData,
  resetData,
  isSaving,
  setIsSaving,
  saveCompany,
  editingProfileId,
  setEditingProfileId,
  user,
  recordNotification,
  handleFirestoreError,
  isAddKbliModalOpen,
  setIsAddKbliModalOpen,
  openShareholderEditor,
  deleteShareholder,
  openProfile,
  editProfile,
  createProfile,
  backToList,
}) => {
  return (
    <div className="bg-slate-50 p-2 sm:p-4 border border-slate-200 rounded-sm w-full max-w-full min-w-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 mb-6">
        <div className="flex gap-2">
          <button 
            onClick={() => {
              resetData();
              if (backToList) backToList();
              else setEditingProfileId(null);
            }} 
            className="px-4 py-2 bg-slate-200 text-slate-700 rounded-md text-[13px] font-bold transition-all hover:bg-slate-300 uppercase shadow-sm cursor-pointer"
          >
            Kembali
          </button>
          {!isProfilePreview && (
            <button 
              onClick={() => {
                if (openProfile && (editingProfileId || data.id) && editingProfileId !== 'new') {
                  openProfile(editingProfileId || data.id);
                } else {
                  setIsProfilePreview(true);
                }
              }} 
              className="px-4 py-2 bg-[#222d32] text-white rounded-md text-[13px] font-bold transition-all hover:bg-black uppercase shadow-sm cursor-pointer"
            >
              Preview
            </button>
          )}
          <UploadSkButton data={data} updateData={updateData} />
        </div>
        <button 
          disabled={isSaving}
          onClick={async () => {
            setIsSaving(true);
            try {
                const profileData = {
                  ...data,
                  updatedAt: new Date().toISOString(),
                  updatedBy: user?.email || 'System'
                };
                
                const isCvCompany = data.clientType === 'CV' || data.companyType === 'CV';
                const saveResult = await saveCompany(data.id, profileData, isCvCompany);
                recordNotification(
                  'Profil Perusahaan Diperbarui', 
                  `Profil ${data.companyName} telah berhasil diperbarui.`, 
                  'info'
                );
                
                const warnings: string[] = [];
                if (saveResult && saveResult.d1Synced === false) {
                  warnings.push('sinkronisasi direktori sedang bermasalah');
                }
                if (saveResult && saveResult.driveSynced === false) {
                  warnings.push('folder Google Drive gagal disiapkan/diganti namanya (profil tetap tersimpan, coba simpan lagi)');
                }
                if (warnings.length > 0) {
                  alert(`Profil berhasil disimpan, namun ${warnings.join(' dan ')}.`);
                } else {
                  alert('Profil berhasil disimpan.');
                }
                if (openProfile && data.id) {
                  openProfile(data.id);
                } else if (backToList) {
                  backToList();
                } else {
                  setEditingProfileId(null);
                }
            } catch (e: any) {
                if (e instanceof Error && e.message.startsWith('KLIEN_NAME_EXISTS:')) {
                  const dupName = e.message.split('KLIEN_NAME_EXISTS:')[1];
                  alert(`Gagal menyimpan: Klien dengan nama "${dupName}" sudah ada!`);
                } else {
                  handleFirestoreError(e, OperationType.WRITE, `profiles/${data.id}`);
                }
            } finally {
                setIsSaving(false);
            }
          }} 
          className="px-5 py-2 bg-[#40bdae] text-white rounded-md text-[13px] font-bold transition-all hover:bg-[#349c8f] shadow-sm uppercase disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isSaving ? 'MENYIMPAN...' : 'SIMPAN PROFIL'}
        </button>
      </div>
      
      <fieldset disabled={isProfilePreview} className="space-y-4 w-full max-w-full min-w-0">
        {/* 1. GENERAL INFORMATION */}
        <GeneralInformationSection data={data} updateData={updateData} />

        {/* 2. COMPANY IDENTITY */}
        <CompanyIdentitySection data={data} updateData={updateData} />

        {/* 3. COMPANY STATUS */}
        <StatusSection data={data} updateData={updateData} />

        {/* 4. DATA DOMISILI & ALAMAT PERSEROAN */}
        <AddressSection data={data} updateData={updateData} />

        {/* 5. COMPANY CONTACT */}
        <ContactSection data={data} updateData={updateData} />

        {/* 6. PIC SECTION */}
        <PicSection data={data} updateData={updateData} />

        {/* 7. LEGAL INFORMATION */}
        <LegalInformationSection 
          data={data} 
          updateData={updateData} 
          setIsAddKbliModalOpen={setIsAddKbliModalOpen} 
        />

        {/* 8. CAPITAL SECTION */}
        <CapitalSection data={data} updateData={updateData} />

        {/* 9. PENGURUS & PEMEGANG SAHAM SECTION */}
        <ShareholderSection 
          data={data} 
          updateData={updateData} 
          openShareholderEditor={openShareholderEditor} 
          deleteShareholder={deleteShareholder} 
        />
      </fieldset>
    </div>
  );
};

export default CompanyForm;
