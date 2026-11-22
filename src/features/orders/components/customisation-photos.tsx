"use client";

import { X } from "lucide-react";
import { AddPhotosButton } from "@/components/add-photos-button";
import { FormMessage } from "@/components/form-field";
import { validateThenRun } from "@/lib/client-action";
import { useActionButton } from "@/lib/use-action-button";
import { deleteCustomisationPhoto, uploadCustomisationPhoto } from "../actions";
import {
  customisationPhotoIdSchema,
  MAX_CUSTOMISATION_PHOTOS,
  uploadCustomisationPhotoSchema,
} from "../schema";

/**
 * Photos for one customisation of an order item (§2.5), e.g. a sticker's design: small
 * thumbnails that open full size, a delete on each, and "Add photos" while under 3.
 */
export function CustomisationPhotos({
  customisationId,
  label,
  photos,
}: {
  customisationId: string;
  /** What the photos are of, for alt text: "Sticker “Happy Birthday”". */
  label: string;
  photos: { id: string; url: string }[];
}) {
  const remove = useActionButton(customisationPhotoIdSchema);
  return (
    <div className="flex flex-col gap-2">
      {photos.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {photos.map((photo, index) => (
            <li key={photo.id} className="relative">
              <a
                href={photo.url}
                target="_blank"
                rel="noopener"
                className="block size-20 overflow-hidden rounded-lg border bg-muted"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- photos come from /api/order-photos, which needs the session cookie; the image optimiser fetches without it */}
                <img
                  src={photo.url}
                  alt={`${label}, photo ${index + 1} (opens full size)`}
                  className="size-full object-cover"
                />
              </a>
              <button
                type="button"
                aria-label={`Delete ${label} photo ${index + 1}`}
                disabled={remove.pending}
                onClick={() => {
                  if (window.confirm("Delete this photo?")) {
                    remove.run(deleteCustomisationPhoto, { id: photo.id });
                  }
                }}
                // 44px tap target around a small visible circle.
                className="absolute -top-3 -right-3 flex size-11 items-center justify-center disabled:opacity-50"
              >
                <span className="flex size-6 items-center justify-center rounded-full border bg-background shadow-sm">
                  <X className="size-3.5" aria-hidden />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <AddPhotosButton
        id={`${customisationId}-photos`}
        count={photos.length}
        max={MAX_CUSTOMISATION_PHOTOS}
        forWhat={`for ${label}`}
        disabled={remove.pending}
        upload={(photo) =>
          validateThenRun(
            uploadCustomisationPhotoSchema,
            { customisationId, photo },
            uploadCustomisationPhoto,
          )
        }
      />
      <FormMessage message={remove.message} />
    </div>
  );
}
