/** Đường dẫn trong `reviews/` (docs/03 mục 12), tương đối từ thư mục project, kiểu POSIX. Vòng NN có ít nhất hai chữ số. */

export const roundDirName = (round: number) => `round-${String(round).padStart(2, '0')}`;
export const roundRel = (round: number) => `reviews/${roundDirName(round)}/round.json`;
/** Tên file giữ nguyên mã frame, kể cả `@`: `S07@het-gio.json`. */
export const reviewFrameRel = (round: number, frame: string) => `reviews/${roundDirName(round)}/frames/${frame}.json`;
export const reviewSnapshotsRel = (round: number) => `reviews/${roundDirName(round)}/snapshots`;
export const reviewSnapshotRel = (round: number, frame: string, version: string, theme: string) => `${reviewSnapshotsRel(round)}/${frame}/${version}/${theme}@2x.png`;

/** Số vòng của thư mục `round-NN`; tên khác thì `undefined`. */
export const roundOfDirName = (name: string): number | undefined => {
  const match = /^round-(\d+)$/.exec(name);
  return match ? Number(match[1]) : undefined;
};

/** Số vòng của một đường dẫn trong `reviews/round-NN/`. */
export const roundOfRel = (rel: string): number | undefined => {
  const [first, second] = rel.split('/');
  return first === 'reviews' && second ? roundOfDirName(second) : undefined;
};
