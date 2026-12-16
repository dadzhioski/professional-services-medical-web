import { errorTextClass } from "@/components/ui/presentation";

// The statement is owner-supplied legal copy. The box is never ticked for the visitor; only their own choice is echoed back.
export function ConsentControl({ id, statement, requiredLabel, privacyHref, privacyLabel, checked, error }: {
  id: string; statement: string; requiredLabel: string; privacyHref: string; privacyLabel: string; checked: boolean; error?: string;
}) {
  return <div className="min-w-0 space-y-1">
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 [overflow-wrap:anywhere]">
      <input id={id} name="consent" type="checkbox" value="yes" defaultChecked={checked} required aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined} className="mt-0.5 size-5 shrink-0 accent-primary" />
      <span className="min-w-0">{statement} ({requiredLabel})</span>
    </label>
    <a href={privacyHref} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4 hover:text-primary-strong">{privacyLabel}</a>
    {error && <p id={`${id}-error`} className={errorTextClass}>{error}</p>}
  </div>;
}
