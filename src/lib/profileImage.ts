export const MAX_PROFILE_PHOTO_BYTES = 1024 * 1024;
export const PROFILE_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export function isProfilePhotoMimeType(value: string): value is typeof PROFILE_PHOTO_MIME_TYPES[number] {
  return PROFILE_PHOTO_MIME_TYPES.includes(value as typeof PROFILE_PHOTO_MIME_TYPES[number]);
}

export function isProfilePhotoSizeAllowed(size: number) {
  return size > 0 && size <= MAX_PROFILE_PHOTO_BYTES;
}
