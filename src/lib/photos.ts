import { z } from "zod";
import { IMAGE_EXTENSIONS, type ImageType } from "./image-type";

// Rules shared by every uploaded photo (product photos §2.2, customisation photos §2.5).
// Safe on client and server: forms validate with the same schema the actions use.

/**
 * Photos are shrunk in the browser first (usually 0.2–0.6 MB, re-encoded smaller if
 * needed to fit); this is the server's hard cap. Keep next.config's bodySizeLimit just
 * above it: that limit applies to every server action, before anyone is signed in.
 */
export const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;

/** An uploaded photo file: not empty, at most `MAX_PHOTO_BYTES`. */
export function photoFileField() {
  return z
    .file("Choose a photo")
    .min(1, "That photo is empty")
    .max(MAX_PHOTO_BYTES, "That photo is too large (1.5 MB at most)");
}

/**
 * The type a stored photo is served as: from the extension its key was given at upload
 * (itself from the file's bytes), never whatever the storage service reports.
 */
export function imageTypeFromKey(key: string): ImageType | null {
  const extension = key.split(".").pop();
  return (
    (Object.keys(IMAGE_EXTENSIONS) as ImageType[]).find(
      (t) => IMAGE_EXTENSIONS[t] === extension,
    ) ?? null
  );
}
