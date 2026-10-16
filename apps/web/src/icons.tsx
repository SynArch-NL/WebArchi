// The icon of a class as Archi shows it, from the images that scripts/generate-icons.mjs copies
// from Archi (MIT, THIRD_PARTY_NOTICES.md), at 16 px with the @2x image for dense screens.

import { CLASS_ICONS } from './generated/icons.ts';

const ICONS_URL = `${import.meta.env.BASE_URL}icons/`;

export function iconUrl(type: string): string | undefined {
  const icon = CLASS_ICONS[type];
  return icon === undefined ? undefined : `${ICONS_URL}${icon.file}`;
}

/** The start of a menu or palette icon that is an image, such as a specialization's. */
export const IMAGE_ICON = 'image:';

/**
 * The icon of a menu or palette entry: the image after {@link IMAGE_ICON}, fitted into 16 pixels
 * without growing, as Archi fits a specialization's image (ArchiLabelProvider
 * getImageDescriptorForSpecialization); or else the icon of a class.
 */
export function MenuIcon({ icon, className }: { icon: string; className?: string }) {
  if (icon.startsWith(IMAGE_ICON)) {
    return (
      <img
        className={className}
        src={icon.slice(IMAGE_ICON.length)}
        width={16}
        height={16}
        style={{ objectFit: 'scale-down' }}
        alt=""
        draggable={false}
        data-specialization-icon=""
      />
    );
  }
  return <ClassIcon type={icon} {...(className === undefined ? {} : { className })} />;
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
