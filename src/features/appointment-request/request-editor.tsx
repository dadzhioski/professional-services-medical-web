"use client";

import { useActionState, useState } from "react";
import type { Locale } from "@/lib/i18n";
import { honeypotField, type RequestEditorState, type RequestFormMessages, type RequestOption } from "./fields";
import { RequestForm } from "./request-form";

// Works without JavaScript: the server then renders the returned state itself.
export function RequestEditor({ action, initial, honeypotLabel, ...form }: {
  action: (previous: RequestEditorState, form: FormData) => Promise<RequestEditorState>; initial: RequestEditorState; honeypotLabel: string;
  locale: Locale; messages: RequestFormMessages; services: readonly RequestOption[]; locations: readonly RequestOption[];
  earliestDate?: string; privacyHref: string; limits: { name: number; email: number; phone: number };
}) {
  const [state, formAction] = useActionState(action, initial);
  // Each result remounts the form, so the echoed values become the new defaults and the summary takes focus.
  const [result, setResult] = useState({ state, key: 0 });
  if (result.state !== state) setResult({ state, key: result.key + 1 });
  return <RequestForm key={result.key} {...form} action={formAction} state={state.form} consentStatement={state.notice.consentStatement}>
    <input type="hidden" name="submissionKey" value={state.key} />
    <input type="hidden" name="startedAt" value={state.startedAt} />
    <input type="hidden" name="noticeVersion" value={state.notice.version} />
    {/* Only automated senders fill this in; people and assistive technology never reach it. */}
    <div aria-hidden="true" className="sr-only"><label>{honeypotLabel}
      <input type="text" name={honeypotField} tabIndex={-1} autoComplete="off" defaultValue="" /></label></div>
  </RequestForm>;
}
