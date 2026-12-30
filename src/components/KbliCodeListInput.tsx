import React, { useState } from 'react';

// Tulis daftar kode KBLI saja, sistem mencarikan judul + uraian dari data KBLI 2025 lokal.
// Kode tidak ditemukan dilaporkan, tidak dimasukkan diam-diam. Kode yang sudah ada tidak didobel.
export const KbliCodeListInput: React.FC<{
  items: any[];
  onChange: (items: any[]) => void;
}> = ({ items, onChange }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const apply = async () => {
    const codes = Array.from(new Set((text.match(/\d{5}/g) || [])));
    if (!codes.length) return;
    setBusy(true);
    try {
      const res = await fetch('/data/kbli-2025/05_kelompok.json');
      const all: { code: string; title: string; description: string }[] = await res.json();
      const byCode = new Map(all.map((k) => [k.code, k]));
      const existing = new Set((items || []).map((k: any) => k.code));
      const added: any[] = [];
      const missing: string[] = [];
      for (const code of codes) {
        if (existing.has(code)) continue;
        const found = byCode.get(code);
        if (!found) { missing.push(code); continue; }
        added.push({ id: crypto.randomUUID(), code: found.code, name: found.title, description: found.description });
      }
      if (added.length) onChange([...(items || []), ...added]);
      if (missing.length) alert(`Kode KBLI tidak ditemukan di KBLI 2025, tidak dimasukkan:\n${missing.join(', ')}`);
      setText('');
    } catch {
      alert('Data KBLI gagal dimuat, coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col sm:flex-row gap-2">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } }}
        placeholder="Tulis daftar kode KBLI, contoh: 47711, 47712, 95291"
        className="flex-1 border border-slate-300 rounded-sm px-3 py-2 text-[13px] outline-none focus:border-[#3b5998]"
      />
      <button
        type="button"
        disabled={busy}
        onClick={apply}
        className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-bold rounded-sm uppercase disabled:opacity-50"
      >
        {busy ? 'Mencari...' : 'Cari KBLI'}
      </button>
    </div>
  );
};
