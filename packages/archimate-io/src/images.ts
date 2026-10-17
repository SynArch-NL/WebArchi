// The images of a model as the archive needs them: their paths in Archi's format and adding image
// bytes as Archi does. The rules live in `core` (images.ts), which the web app shares.

export {
  IMAGES_FOLDER,
  addImage,
  createImagePath,
  fileNameExtension,
  imageFormat,
  imagePathsOf,
  isImageName,
} from '@webarchi/core';
