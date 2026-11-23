// The specializations of a model as the menus, the palette, and the touch shell's picker offer
// them: each with its class, and its image as its icon when it has one (Archi's
// ArchiLabelProvider.getImageDescriptorForSpecialization).

import { canHaveProfileImage } from '@webarchi/core';

import { imageUrl } from '../api/queries.ts';
import { IMAGE_ICON } from '../icons.tsx';

/** A specialization of the model, as New ▸ offers it. */
export interface MenuProfile {
  readonly id: string;
  readonly name: string;
  readonly conceptType: string;
  /** Where the browser finds its image, which is its icon; none without one. */
  readonly imageUrl?: string;
}

/** The specializations of a model as the menus and the palette offer them, with their images. */
export function menuProfiles(
  modelId: string,
  profiles:
    | readonly {
        readonly id: string;
        readonly name: string;
        readonly conceptType: string;
        readonly imagePath?: string;
      }[]
    | undefined,
): MenuProfile[] {
  return (profiles ?? []).map(({ id, name, conceptType, imagePath }) => ({
    id,
    name,
    conceptType,
    ...(imagePath === undefined || !canHaveProfileImage(conceptType)
      ? {}
      : { imageUrl: imageUrl(modelId, imagePath) }),
  }));
}

/** The icon of a specialization: its image, or the icon of its class. */
export function profileIcon(profile: MenuProfile): string {
  return profile.imageUrl === undefined ? profile.conceptType : `${IMAGE_ICON}${profile.imageUrl}`;
}
