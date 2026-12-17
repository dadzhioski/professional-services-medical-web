import type { ReactNode } from "react";
import { cardClass, Choice, ChoiceGroup, Field, Heading, legendClass, Notice, SelectField } from "@/components/ui/presentation";
import { SubmitButton } from "@/features/provider-onboarding/submit-button";
import type { Locale } from "@/lib/i18n";
import { ConsentControl } from "./consent-control";
import { ErrorSummary } from "./error-summary";
import { fieldId, periods, requestFields, slots, type RequestField, type RequestFormMessages, type RequestFormState, type RequestOption } from "./fields";

// Has no hooks, so it renders on the server or inside a client wrapper. Uncontrolled fields keep their first defaults:
// a wrapper that receives a new state must remount the form (change its key), which also moves focus to the error summary.
export function RequestForm({ locale, action, state, messages: m, services, locations, earliestDate, consentStatement, privacyHref, limits = {}, children }: {
  locale: Locale; action: string | ((form: FormData) => void | Promise<void>); state: RequestFormState; messages: RequestFormMessages;
  services: readonly RequestOption[]; locations: readonly RequestOption[]; earliestDate?: string;
  consentStatement: string; privacyHref: string; limits?: Partial<Record<"name" | "email" | "phone", number>>;
  // Hidden fields of the submitting route.
  children?: ReactNode;
}) {
  const { values, errors, status } = state;
  const error = (field: RequestField) => { const code = errors[field]; return code && m[`request.error.${code}`]; };
  const required = (label: string) => `${label} (${m["request.required"]})`;
  const optional = (label: string) => `${label} (${m["request.optional"]})`;
  const problems = requestFields.flatMap(field => {
    const text = error(field);
    // The three date rows share their messages, so the summary names the row.
    const row = /^(?:date|period)([0-2])$/.exec(field)?.[1] as "0" | "1" | "2" | undefined;
    return text ? [{ id: fieldId(field), text: row ? `${m[`request.slot${row}`]}: ${text}` : text }] : [];
  });
  const location = values.location || (locations.length === 1 ? locations[0].value : "");
  const choices = (field: "service" | "location", options: readonly RequestOption[], selected: string) =>
    <ChoiceGroup id={`${fieldId(field)}-group`} legend={required(m[`request.${field}`])} error={error(field)} required>
      {/* The first option carries the field id, so an error link lands on the group. */}
      {options.map((option, index) => <Choice key={option.value} id={index ? `${fieldId(field)}-${index}` : fieldId(field)} name={field}
        value={option.value} defaultChecked={option.value === selected} required label={option.label} detail={option.detail} />)}
    </ChoiceGroup>;
  return <div className={`min-w-0 max-w-3xl space-y-6 p-6 sm:p-8 ${cardClass}`}>
    <Heading>{m["request.heading"]}</Heading>
    <Notice>{m["request.notice"]}</Notice>
    {status !== "idle" && <ErrorSummary title={m["request.problem"]} items={problems}
      message={`${m[`request.failure.${status}`]} ${m["request.keptInput"]}`} />}
    {/* The server validates, so visitors see translated errors instead of the browser's own. */}
    <form action={action} method={typeof action === "string" ? "post" : undefined} noValidate className="space-y-8">
      {children}
      {choices("service", services, values.service)}
      {choices("location", locations, location)}
      <fieldset aria-describedby="request-when-hint" className="min-w-0 space-y-4">
        <legend className={legendClass}>{m["request.when"]}</legend>
        <p id="request-when-hint" className="text-sm text-muted">{m["request.whenHint"]}</p>
        {slots.map(slot => <fieldset key={slot} className="min-w-0 rounded-input border border-border p-4">
          <legend className="px-1 font-semibold text-ink">{(slot === 0 ? required : optional)(m[`request.slot${slot}`])}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={fieldId(`date${slot}`)} name={`date${slot}`} type="date" label={m["request.date"]} min={earliestDate}
              defaultValue={values[`date${slot}`]} required={slot === 0} error={error(`date${slot}`)} />
            <SelectField id={fieldId(`period${slot}`)} name={`period${slot}`} label={m["request.period"]}
              defaultValue={values[`period${slot}`]} required={slot === 0} error={error(`period${slot}`)}>
              <option value="">{m["request.periodChoose"]}</option>
              {periods.map(period => <option key={period} value={period}>{m[`request.period.${period}`]}</option>)}
            </SelectField>
          </div>
        </fieldset>)}
      </fieldset>
      <fieldset className="min-w-0 space-y-4">
        <legend className={legendClass}>{m["request.contact"]}</legend>
        <Field id={fieldId("name")} name="name" type="text" label={required(m["request.name"])} autoComplete="name"
          maxLength={limits.name} defaultValue={values.name} required error={error("name")} />
        <Field id={fieldId("email")} name="email" type="email" inputMode="email" label={required(m["request.email"])} autoComplete="email"
          hint={locale === "sq" ? `${m["request.emailHint"]} ${m["request.emailsInMacedonian"]}` : m["request.emailHint"]}
          maxLength={limits.email} defaultValue={values.email} required error={error("email")} />
        <Field id={fieldId("phone")} name="phone" type="tel" inputMode="tel" label={optional(m["request.phone"])} autoComplete="tel"
          maxLength={limits.phone} defaultValue={values.phone} error={error("phone")} />
      </fieldset>
      <ConsentControl id={fieldId("consent")} statement={consentStatement} requiredLabel={m["request.required"]} privacyHref={privacyHref}
        privacyLabel={m["request.privacyLink"]} checked={values.consent} error={error("consent")} />
      <SubmitButton label={m["request.submit"]} pendingLabel={m["request.submitting"]} />
    </form>
  </div>;
}
