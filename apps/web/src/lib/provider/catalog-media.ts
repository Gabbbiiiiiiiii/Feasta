export const CATALOG_IMAGE_LIMIT = 30;
export const CATALOG_IMAGE_BASIC_LIMIT = 8;
export const CATALOG_IMAGE_BYTES = 5 * 1024 * 1024;
export const CATALOG_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type CatalogImageDraft = {
  id: string;
  title: string;
  url: string;
  file?: File;
};

export function validateCatalogFiles(
  files: readonly File[],
  existingCount: number,
  maximumImages = CATALOG_IMAGE_LIMIT,
): void {
  if (existingCount + files.length > maximumImages) {
    throw new Error(`Choose at most ${maximumImages} images.`);
  }
  for (const file of files) {
    if (!CATALOG_IMAGE_TYPES.includes(file.type)) throw new Error("Use JPEG, PNG, or WebP images.");
    if (file.size === 0 || file.size > CATALOG_IMAGE_BYTES) throw new Error("Each image must be between 1 byte and 5 MB.");
  }
}

export function packageImageDrafts(
  imageUrls?: readonly string[],
  imageUrl?: string,
  maximumImages = CATALOG_IMAGE_LIMIT,
): CatalogImageDraft[] {
  return (imageUrls?.length ? imageUrls : imageUrl ? [imageUrl] : []).slice(0, maximumImages)
    .map((url, index) => ({id: `existing-${index}`, title: "", url}));
}
