import { ICON_PATHS, type IconName } from './icon-paths.js';

interface IconProps {
  name: IconName;
  size?: 12 | 16 | 20;
  className?: string;
}

/** Icon của Studio (sprite của mockup). Chỉ trang trí: nhãn cho trình đọc màn hình nằm ở phần tử chứa. */
export function Icon({ name, size = 16, className }: IconProps) {
  const sizeClass = size === 16 ? '' : ` icon--${size}`;
  return <svg className={`icon${sizeClass}${className ? ` ${className}` : ''}`} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }} />;
}
