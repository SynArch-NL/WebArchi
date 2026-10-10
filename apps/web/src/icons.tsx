// The icon of a class as Archi shows it, from the images that scripts/generate-icons.mjs copies
// from Archi (MIT, THIRD_PARTY_NOTICES.md), at 16 px with the @2x image for dense screens.

import { CLASS_ICONS } from './generated/icons.ts';

const ICONS_URL = `${import.meta.env.BASE_URL}icons/`;

export function iconUrl(type: string): string | undefined {
  const icon = CLASS_ICONS[type];
  return icon === undefined ? undefined : `${ICONS_URL}${icon.file}`;
}

/** The icon of a class, decorative: the text next to it names the object. */
export function ClassIcon({ type, className }: { type: string; className?: string }) {
  const icon = CLASS_ICONS[type];
  if (icon === undefined) {
    return <span className={className} style={{ display: 'inline-block', width: 16 }} />;
  }
  const src = `${ICONS_URL}${icon.file}`;
  return (
    <img
      className={className}
      src={src}
      srcSet={icon.hidpi ? `${src} 1x, ${src.replace(/\.png$/, '@2x.png')} 2x` : undefined}
      width={16}
      height={16}
      alt=""
      draggable={false}
      data-class-icon=""
    />
  );
}
