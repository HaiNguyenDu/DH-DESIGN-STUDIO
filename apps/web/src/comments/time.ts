const pad = (value: number) => String(value).padStart(2, '0');

/** `14:31, 29/10/2026` theo giờ máy: tooltip của thời gian tương đối. */
export function formatFull(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}, ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}
