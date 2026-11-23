"use client";

import { useState } from "react";
import { AddPhotosButton } from "@/components/add-photos-button";
import { FormMessage } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { validateThenRun } from "@/lib/client-action";
import { useActionButton } from "@/lib/use-action-button";
import {
  deleteProductPhoto,
  makeMainPhoto,
  uploadProductPhoto,
} from "../actions";
import type { ProductPhoto } from "../queries";
import { MAX_PHOTOS, photoIdSchema, uploadPhotoSchema } from "../schema";

/** A product's photos (§2.2): add up to 5, choose the main one, delete. */
export function PhotoManager({
  productId,
  productName,
  photos,
}: {
  productId: string;
  productName: string;
  photos: ProductPhoto[];
}) {
  const buttons = useActionButton(photoIdSchema);
  const [uploading, setUploading] = useState(false);
  const busy = buttons.pending || uploading;

  return (
    <div className="flex flex-col gap-3">
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo, index) => (
            <li key={photo.id} className="flex flex-col gap-2">
              <div className="relative aspect-square overflow-hidden rounded-lg border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- photos come from /api/photos, which needs the session cookie; the image optimiser fetches without it */}
                <img
                  src={photo.url}
                  alt={
                    index === 0
                      ? `${productName}, main photo`
                      : `${productName}, photo ${index + 1}`
                  }
                  className="size-full object-cover"
                />
                {index === 0 && (
                  <span className="absolute top-2 left-2 rounded bg-background/90 px-2 py-0.5 text-xs font-medium">
                    Main
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {index > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 flex-1"
                    disabled={busy}
                    onClick={() => buttons.run(makeMainPhoto, { id: photo.id })}
                  >
                    Make main
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 flex-1 text-destructive"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Delete this photo?")) {
                      buttons.run(deleteProductPhoto, { id: photo.id });
                    }
                  }}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AddPhotosButton
        id={`${productId}-photos`}
        count={photos.length}
        max={MAX_PHOTOS}
        disabled={buttons.pending}
        onPendingChange={setUploading}
        fullNote={`${MAX_PHOTOS} photos, the most a product can have. Delete one to add another.`}
        upload={(photo) =>
          validateThenRun(
            uploadPhotoSchema,
            { productId, photo },
            uploadProductPhoto,
          )
        }
      />
      <FormMessage message={buttons.message} />
    </div>
  );
}
