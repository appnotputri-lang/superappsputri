// Label versi aplikasi yang sedang berjalan, ditampilkan di bawah sidebar.
// Waktu build = waktu deploy Cloudflare Pages, jadi user bisa memastikan
// bundle yang terbuka sudah yang terbaru (bukan cache lama).
export function formatBuildLabel(buildTimeIso: string, commitSha: string): string {
  const d = new Date(buildTimeIso);
  if (Number.isNaN(d.getTime())) return commitSha ? `Versi ${commitSha}` : 'Versi -';
  const waktu = d.toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `Versi ${waktu} WIB${commitSha ? ` · ${commitSha}` : ''}`;
}

export const BUILD_LABEL = formatBuildLabel(
  typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '',
  typeof __COMMIT_SHA__ !== 'undefined' ? __COMMIT_SHA__ : ''
);
