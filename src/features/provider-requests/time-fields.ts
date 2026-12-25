import type { TimeError } from "./labels";

// The confirm and propose forms. Values are echoed so a refused time stays in the form.
export type TimeValues = { date: string; time: string };
// `outside` shows the "agreed with the visitor" checkbox, which appears only after the API refused a day the visitor did
// not choose (owner, 2026-12-21).
export type TimeFormState = { status: "idle" | "invalid"; values: TimeValues; error?: TimeError; outside: boolean };

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
// Some browsers add seconds to a time input's value; the API takes minutes.
const timePattern = /^(\d{2}:\d{2})(?::00)?$/;

// A local date-time without an offset, in the request's time zone, as the API expects. Undefined when incomplete.
export function localDateTime({ date, time }: TimeValues): string | undefined {
  const minutes = timePattern.exec(time)?.[1];
  return datePattern.test(date) && minutes ? `${date}T${minutes}` : undefined;
}
