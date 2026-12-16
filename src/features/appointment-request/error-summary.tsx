"use client";

import { useEffect, useRef } from "react";

// Takes focus when it appears, so no alert role is added to avoid a second announcement.
export function ErrorSummary({ title, message, items }: { title: string; message: string; items: readonly { id: string; text: string }[] }) {
  const summary = useRef<HTMLElement>(null);
  useEffect(() => summary.current?.focus(), []);
  return <section ref={summary} tabIndex={-1} aria-labelledby="request-problem"
    className="space-y-3 rounded-input border-2 border-danger bg-danger-tint p-4 text-ink">
    <h2 id="request-problem" className="text-lg font-semibold">{title}</h2>
    <p>{message}</p>
    {items.length > 0 && <ul className="list-disc pl-5">
      {items.map(({ id, text }) => <li key={id}><a href={`#${id}`}
        className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4"
        // Fragment navigation alone does not move focus into the field in every browser.
        onClick={event => { event.preventDefault(); document.getElementById(id)?.focus(); }}>{text}</a></li>)}
    </ul>}
  </section>;
}
