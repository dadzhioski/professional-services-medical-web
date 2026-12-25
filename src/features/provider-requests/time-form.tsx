"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { buttonClass, Field } from "@/components/ui/presentation";
import { SubmitButton } from "@/features/provider-onboarding/submit-button";
import type { TimeError } from "./labels";
import type { TimeFormState } from "./time-fields";

export type TimeFormMessages = { heading: string; note: string; date: string; time: string; outside: string; submit: string;
  pending: string; cancel: string; errors: Record<TimeError, string> };

// Confirm or propose a local date and time. A Server Action through useActionState, so it also works without JavaScript;
// a refused time keeps the entered values and says why. The version on screen travels with the form.
export function TimeForm({ id, action, initial, version, messages: m, cancelHref }: {
  id: string; action: (previous: TimeFormState, form: FormData) => Promise<TimeFormState>; initial: TimeFormState;
  version: number; messages: TimeFormMessages; cancelHref: string;
}) {
  const [state, formAction] = useActionState(action, initial);
  // React resets forms after an action, so each result remounts the fields with the echoed values as defaults.
  const [result, setResult] = useState({ state, key: 0 });
  if (result.state !== state) setResult({ state, key: result.key + 1 });
  const error = state.error && m.errors[state.error];
  // A missing or skipped clock time belongs to the time field; every other problem concerns the day.
  const onTime = state.error === "nonexistent" || (state.error === "required" && !!state.values.date);
  // After a refused time, focus moves to the field that explains it (once per result).
  const focused = useRef(state);
  useEffect(() => {
    if (focused.current === state) return;
    focused.current = state;
    if (state.status === "invalid") document.getElementById(`${id}-${onTime ? "time" : "date"}`)?.focus();
  }, [state, id, onTime]);
  return <section aria-labelledby={id} className="space-y-4 rounded-input border-2 border-primary bg-tint p-4 text-ink">
    <h2 id={id} className="text-xl font-semibold">{m.heading}</h2>
    <p>{m.note}</p>
    <form action={formAction} className="space-y-4" key={result.key}>
      <input type="hidden" name="version" value={version} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-date`} name="date" type="date" label={m.date} required defaultValue={state.values.date}
          error={error && !onTime ? error : undefined} />
        <Field id={`${id}-time`} name="time" type="time" label={m.time} required defaultValue={state.values.time}
          error={error && onTime ? error : undefined} />
      </div>
      {state.outside && <label className="flex min-h-11 items-start gap-3">
        <input type="checkbox" name="outsidePreferences" value="yes" className="mt-0.5 size-5 shrink-0 accent-primary" />
        <span>{m.outside}</span>
      </label>}
      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton label={m.submit} pendingLabel={m.pending} />
        <a className={buttonClass("secondary")} href={cancelHref}>{m.cancel}</a>
      </div>
    </form>
  </section>;
}
