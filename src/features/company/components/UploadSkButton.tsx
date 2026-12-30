import React from 'react';
import { Upload } from 'lucide-react';
import { readSkPdf } from '../../../lib/skParser';

// Tombol Upload SK pendirian di atas form klien, dekat Preview.
// Mengisi form dari SK: akta, notaris, SK, nama PT, kedudukan, NPWP, modal, pengurus/pemegang saham.
export const UploadSkButton: React.FC<{ data: any; updateData: (fields: any) => void }> = ({ data, updateData }) => {
  const isSaya = (name?: string) => !!name && name.toUpperCase().includes('NUKANTINI PUTRI PARINCHA');
  const notaryFields = (r: any) => isSaya(r.notaryName)
    ? { notary: 'Nukantini Putri Parincha', notaryTitle: 'Sarjana Hukum, Magister Kenotariatan', notaryDomicile: 'Kabupaten Bandung Barat' }
    : { notary: r.notaryName, notaryTitle: r.notaryTitle, notaryDomicile: r.notaryDomicile };
  const capitalFields = (r: any) => {
    const person = (r.people || []).find((x: any) => x.shares > 0 && x.total > 0);
    const price = person ? Math.round(person.total / person.shares) : 0;
    return {
      ...(r.capitalBase ? { originalCapitalBase: r.capitalBase, targetCapitalBase: r.capitalBase } : {}),
      ...(r.capitalIssued && !data.originalCapitalPaid ? { originalCapitalPaid: r.capitalIssued, targetCapitalPaid: r.capitalIssued } : {}),
      ...(price > 0 && !data.originalSharePrice ? { originalSharePrice: price } : {}),
      ...(price > 0 && r.capitalBase ? { originalAuthorizedShares: Math.floor(r.capitalBase / price) } : {}),
      ...(price > 0 && r.capitalIssued ? { originalTotalShares: Math.floor(r.capitalIssued / price) } : {}),
    };
  };
  const peopleFields = (r: any) => {
    if (!r.people?.length || (data.shareholders || []).length > 0) return {};
    return { shareholders: r.people.map((x: any) => ({
      id: crypto.randomUUID(),
      name: x.name,
      sharesOwned: x.shares,
      isManagement: !!x.position,
      managementPosition: x.position || '',
      shareClassification: '',
    })) };
  };

  return (
    <label className="inline-flex items-center gap-1.5 rounded-md border border-teal-300 bg-teal-50 px-4 py-2 text-[13px] font-bold text-teal-800 hover:bg-teal-100 cursor-pointer uppercase shadow-sm">
      <Upload size={14} /> Upload SK
      <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const r = await readSkPdf(file);
          updateData({
            ...(r.deedNumber ? { establishmentDeedNumber: r.deedNumber } : {}),
            ...(r.deedDate ? { establishmentDeedDate: r.deedDate } : {}),
            ...(r.notaryName ? { establishmentNotary: notaryFields(r).notary, establishmentNotaryTitle: notaryFields(r).notaryTitle, establishmentNotaryDomicile: notaryFields(r).notaryDomicile } : {}),
            ...(r.skNumber ? { establishmentSkNumber: r.skNumber } : {}),
            ...(r.skDate ? { establishmentSkDate: r.skDate } : {}),
            ...(r.companyName && !data.companyName ? { companyName: r.companyName } : {}),
            ...(r.domicile && !data.domicile ? { domicile: r.domicile } : {}),
            ...(r.npwp && !data.npwp ? { npwp: r.npwp } : {}),
            ...capitalFields(r),
            ...peopleFields(r),
          });
        } catch { /* SK tidak terbaca, isi manual */ }
        e.target.value = '';
      }} />
    </label>
  );
};
