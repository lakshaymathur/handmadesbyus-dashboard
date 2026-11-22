import { ActionError } from "./auth/action";
import { IMAGE_EXTENSIONS, sniffImageType } from "./image-type";
import { imageTypeFromKey } from "./photos";
import { getStorage, newKey } from "./storage";

// Storing and serving uploaded photos (product and customisation photos). Server-only:
// it uses the storage secret.

/**
 * Checks the file really is a JPEG, PNG or WebP (by its bytes) and stores it under
 * `folder`, typed as found. Returns the new key. The caller records it in the database
 * and calls `deleteStoredPhoto(key)` if that fails.
 */
export async function storeUploadedPhoto(
  photo: File,
  folder: string,
): Promise<string> {
  const bytes = new Uint8Array(await photo.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type) {
    throw new ActionError(
      "That isn't a photo we can use. Use JPEG, PNG or WebP.",
      { photo: ["Use a JPEG, PNG or WebP photo"] },
    );
  }
  const key = newKey(folder, `photo.${IMAGE_EXTENSIONS[type]}`);
  await getStorage().put(key, bytes, type);
  return key;
}

/**
 * Deletes a stored photo once the database no longer points at it. Failures are logged
 * only: the row is already gone, so the worst case is an orphaned file.
 */
export async function deleteStoredPhoto(key: string): Promise<void> {
  try {
    await getStorage().delete(key);
  } catch (error) {
    console.error(
      "Couldn't delete a stored photo (left orphaned):",
      key,
      error,
    );
  }
}

/**
 * Streams a stored photo to a signed-in user (the caller has checked the session and
 * found the key). Photos go through the app rather than signed storage URLs, so they're
 * as private as the rest of the app and work wherever the app does.
 */
export async function photoResponse(key: string): Promise<Response> {
  const notFound = new Response("Not found", { status: 404 });
  const type = imageTypeFromKey(key);
  if (!type) return notFound;
  const file = await getStorage().get(key);
  if (!file) return notFound;
  return new Response(file.body, {
    headers: {
      "Content-Type": type,
      ...(file.size === null ? {} : { "Content-Length": String(file.size) }),
      // A photo id's bytes never change (a new photo gets a new id), so the browser may
      // keep it; "private" keeps shared caches and proxies from storing it.
      "Cache-Control": "private, max-age=86400, immutable",
      "X-Content-Type-Options": "nosniff",
      // If anything ever got past the upload checks, it still can't run as a page.
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
