"use client";

import { ImagePlus } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { FormMessage } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import type { ClientResult } from "@/lib/client-action";
import { MAX_PHOTO_BYTES } from "@/lib/photos";
import { shrinkPhoto } from "@/lib/shrink-photo";
import type { FormMessageState } from "@/lib/use-action-form";
import { cn } from "@/lib/utils";

/**
 * "Add photos": picks up to `room` photos, shrinks each in the browser (lib/shrink-photo)
 * and uploads them one at a time with `upload`, showing progress and any problems.
 * Used for product photos (§2.2) and customisation photos (§2.5).
 */
export function AddPhotosButton({
  id,
  count,
  max,
  upload,
  forWhat,
  fullNote,
  onPendingChange,
  disabled = false,
  className,
}: {
  /** The file input's id (unique on the page). */
  id: string;
  /** Photos there already. */
  count: number;
  max: number;
  /** Uploads one shrunk photo (e.g. validateThenRun with the action). */
  upload: (photo: File) => Promise<ClientResult>;
  /** Read out after "Add photos" when a page has several: "for Sticker “Happy Birthday”". */
  forWhat?: string;
  /** Shown instead of the button once there are `max` photos. */
  fullNote?: string;
  /** Told when uploading starts and stops, so other photo buttons can wait. */
  onPendingChange?: (pending: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<string | null>(null);
  const [message, setMessage] = useState<FormMessageState>(null);
  const room = max - count;

  useEffect(() => {
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);

  function uploadAll(files: File[]) {
    setMessage(null);
    startTransition(async () => {
      const chosen = files.slice(0, room);
      const problems: string[] = [];
      if (files.length > room) {
        problems.push(
          `Only ${room} more photo${room === 1 ? "" : "s"} fit, so the rest were skipped.`,
        );
      }
      for (const [index, file] of chosen.entries()) {
        setStatus(`Uploading ${index + 1} of ${chosen.length}…`);
        let photo: File;
        try {
          photo = await shrinkPhoto(file, MAX_PHOTO_BYTES);
        } catch {
          problems.push(
            `Couldn't read “${file.name}” as a photo. Use JPEG, PNG or WebP.`,
          );
          continue;
        }
        const result = await upload(photo);
        if (result && !result.ok) problems.push(result.error);
      }
      setStatus(null);
      if (problems.length > 0) {
        setMessage({ ok: false, text: problems.join(" ") });
      }
      if (input.current) input.current.value = "";
    });
  }

  // Stays mounted when full: the last upload's problems ("the rest were skipped") still
  // need showing after it filled the last slot.
  if (room <= 0) {
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        {fullNote && (
          <p className="text-sm text-muted-foreground">{fullNote}</p>
        )}
        <FormMessage message={message} />
      </div>
    );
  }
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <input
        ref={input}
        type="file"
        // No HEIC: iPhones convert to JPEG for this list, and Chrome can't read HEIC.
        accept="image/jpeg,image/png,image/webp"
        aria-label={forWhat ? `Add photos ${forWhat}` : "Add photos"}
        multiple={room > 1}
        className="sr-only"
        // The button below is the control; the input only opens the picker.
        tabIndex={-1}
        id={id}
        onChange={(e) => uploadAll([...(e.target.files ?? [])])}
        disabled={disabled || pending}
      />
      <Button
        type="button"
        variant="outline"
        className="h-11 sm:w-fit"
        disabled={disabled || pending}
        onClick={() => input.current?.click()}
      >
        <ImagePlus aria-hidden />
        {status ??
          (count === 0 ? "Add photos" : `Add photos (${count} of ${max})`)}
        {forWhat && <span className="sr-only"> {forWhat}</span>}
      </Button>
      <FormMessage message={message} />
    </div>
  );
}
