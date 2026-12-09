# Data KBLI 2025

Sumber: Database KBLI 2025 (Klasifikasi Baku Lapangan Usaha Indonesia),
hasil ekstraksi dokumen resmi BPS (publikasi 24 Desember 2025) oleh
https://github.com/tiomultazem/kbli-2025 (© 2026 Gilang Wahyu Prasetyo,
BPS Kabupaten Tabalong).

File-file JSON di folder ini adalah salinan ASLI dari repo tersebut
(tidak diubah). Aplikasi hanya membaca dan memetakan field-nya di kode
(`title` -> `name`, kategori diturunkan dari kode) — dataset-nya sendiri
tidak diedit, sesuai ketentuan lisensi repo sumber.

Diunduh: 2026-12-09.
Isi: 22 kategori, 87 golongan pokok, 257 golongan, 519 subgolongan,
1.559 kelompok (kode 5 digit).

## Data tambahan (blegal-kbli.json)

Sumber: https://github.com/brofatkur/blegal-kbli — aplikasi pencarian
KBLI 2025 (data dibangun dari CSV `KBLI-2025-Lengkap.csv`). File ini
adalah salinan dari `public/data/kbli.json` repo tersebut, dengan SATU
perubahan teknis: field internal `tokens` (indeks pencarian aplikasi
itu, ~787 KB) dihapus karena tidak dipakai menu ini — isi 8 field data
lainnya tidak diubah sama sekali.

Dipakai untuk kolom tambahan di menu KBLI 2025: padanan KBLI 2020,
jenis perubahan, tingkat risiko per skala usaha, perizinan berusaha,
dan jangka waktu penerbitan.

Catatan: repo blegal tidak mencantumkan lisensi di halamannya dan asal
CSV-nya tidak dijelaskan sedetail repo tiomultazem; perlakukan data
tambahannya sebagai referensi, sama seperti data utama.
