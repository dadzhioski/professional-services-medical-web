import type { CityResponse, CountryResponse, SpecialtyResponse } from "@dadzhioski/professional-services-api-client";
import type { ReactNode } from "react";
import { ChevronIcon } from "@/components/site-shell";
import { translator, type Locale } from "@/lib/i18n";
import { referenceLabel } from "@/lib/i18n/reference";
import { directoryHref } from "./query";
import { publicLinkClass } from "./results";

// One segment of the search bar. The label sits over the native select, so the whole segment opens the list.
function Segment({ id, name, label, value, className, labelClass, children }: {
  id: string; name: string; label: string; value?: string; className: string; labelClass: string; children: ReactNode;
}) {
  return <div className={`relative min-w-0 ${className}`}>
    <label htmlFor={id} className={`pointer-events-none absolute left-6 top-3 text-sm font-semibold ${labelClass}`}>{label}</label>
    <select id={id} name={name} defaultValue={value ?? ""}
      className="h-18 w-full cursor-pointer appearance-none truncate rounded-[inherit] bg-transparent pb-2 pl-6 pr-12 pt-8 text-text hover:bg-tint focus-visible:-outline-offset-4!">
      {children}
    </select>
    <ChevronIcon className="pointer-events-none absolute right-6 top-1/2 size-4 -translate-y-1/2 text-control" />
  </div>;
}

// A plain GET form: it works without JavaScript and submitting it always returns to the first page.
// One pill with two segments and a round search button; the parts stack on narrow screens.
export function DirectoryFilters({ locale, specialties, cities, countries, specialtyId, cityId }: {
  locale: Locale; specialties: SpecialtyResponse[]; cities: CityResponse[]; countries?: CountryResponse[];
  specialtyId?: string; cityId?: string;
}) {
  const t = translator(locale);
  const countryCodes = [...new Set(cities.map(city => city.countryCode!))];
  const countryLabel = (code: string) => referenceLabel(countries?.find(country => country.code === code)?.labels, code, locale);
  return <form method="get" action={directoryHref(locale)} aria-labelledby="directory-filters" className="mx-auto max-w-[68rem] space-y-3">
    <h2 id="directory-filters" className="sr-only">{t("directory.filters")}</h2>
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-2">
      <div className="grid min-w-0 flex-1 rounded-card border border-control bg-surface shadow-search md:grid-cols-[2fr_1fr] md:rounded-pill">
        <Segment id="directory-specialty" name="specialty" label={t("directory.searchWhat")} value={specialtyId} labelClass="text-primary"
          className="rounded-t-card border-b border-border md:rounded-l-pill md:rounded-r-none md:border-b-0 md:border-r">
          <option value="">{t("directory.anySpecialty")}</option>
          {specialties.map(specialty => <option key={specialty.id} value={specialty.id}>
            {referenceLabel(specialty.labels, specialty.code!, locale)}</option>)}
        </Segment>
        <Segment id="directory-city" name="city" label={t("directory.searchWhere")} value={cityId} labelClass="text-ink"
          className="rounded-b-card md:rounded-l-none md:rounded-r-pill">
          <option value="">{t("directory.anyCity")}</option>
          {countryCodes.map(code => <optgroup key={code} label={countryLabel(code)}>
            {cities.filter(city => city.countryCode === code).map(city => <option key={city.id} value={city.id}>
              {referenceLabel(city.labels, city.code!, locale)}</option>)}
          </optgroup>)}
        </Segment>
      </div>
      <button type="submit" className="flex min-h-14 shrink-0 items-center justify-center gap-2 rounded-pill bg-primary px-6 font-semibold text-white shadow-button transition-colors hover:bg-primary-strong md:size-18 md:px-0">
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
          className="size-6 shrink-0"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
        <span className="md:sr-only">{t("directory.apply")}</span>
      </button>
    </div>
    {(specialtyId || cityId) && <p className="text-center"><a className={publicLinkClass} href={directoryHref(locale)}>{t("directory.reset")}</a></p>}
  </form>;
}
