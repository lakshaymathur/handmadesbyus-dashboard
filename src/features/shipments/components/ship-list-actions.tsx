"use client";

import { Check, Copy, Download } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Copy or download the ready-to-ship list (§3.5), with the text shown below so it can
 * also be selected by hand.
 *
 * Render it with `key={text}`, so "Copied" never refers to an older list.
 *
 * Copy uses the Clipboard API where the page is a secure context (https, localhost).
 * Phones on the LAN open the dev server over plain http, where that API doesn't exist,
 * so it falls back to selecting the text box and `execCommand("copy")`.
 */
export function ShipListActions({
  text,
  filename,
}: {
  text: string;
  filename: string;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const shown = useRef<HTMLDetailsElement>(null);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);

  async function copy() {
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      // Permission refused: try the fallback below.
    }
    if (!ok && box.current) {
      // A collapsed <details> hides the box, and hidden text can't be selected.
      if (shown.current) shown.current.open = true;
      box.current.focus();
      box.current.select();
      // Deprecated, but the only copy that works outside a secure context.
      ok = document.execCommand("copy");
    }
    setCopied(ok ? "yes" : "failed");
  }

  function download() {
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    // In the page while clicked, and the URL kept a moment after: some browsers
    // (Safari/iOS) start reading the blob only after click() returns.
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Button type="button" className="h-11 flex-1" onClick={copy}>
          {copied === "yes" ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied === "yes" ? "Copied" : "Copy list"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-11 flex-1"
          onClick={download}
        >
          <Download aria-hidden />
          Download .txt
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {copied === "failed" &&
          "Couldn't copy automatically. The text below is selected: copy it from there."}
      </p>
      <details ref={shown}>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground">
          Show the list
        </summary>
        <textarea
          ref={box}
          readOnly
          value={text}
          aria-label="Ready-to-ship list"
          rows={Math.min(20, text.split("\n").length)}
          className="w-full rounded-lg border bg-muted/40 p-3 font-mono text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
      </details>
    </div>
  );
}
