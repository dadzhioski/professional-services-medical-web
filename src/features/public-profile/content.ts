import type { PublicProfileResponse } from "@dadzhioski/professional-services-api-client";
import type { LocationEntry } from "@/features/professional-profile/presentation";
import { translator, type Locale } from "@/lib/i18n";
import { referenceLabel } from "@/lib/i18n/reference";
import { formatPrice } from "@/lib/price";
import { metaDescription, type PhysicianData } from "@/lib/seo/structured-data";

// Maps only the named public fields; provider-supplied text is passed on as text, never as markup.
export function publicContent(profile: PublicProfileResponse, locale: Locale) {
  const t = translator(locale);
  const specialty = profile.specialty ? referenceLabel(profile.specialty.labels, profile.specialty.code!, locale) : undefined;
  const locations = (profile.locations ?? []).map(location => ({ label: location.label?.trim() || undefined,
    street: location.displayAddress!, country: location.countryCode,
    locality: location.city ? referenceLabel(location.city.labels, location.city.code!, locale) : undefined }));
  const title = specialty ? `${profile.displayName} – ${specialty}` : profile.displayName!;
  return {
    title,
    description: metaDescription(profile.biography?.trim() || `${title}. ${t("publicProfile.descriptionFallback")}`),
    specialties: specialty ? [specialty] : [],
    specialtyId: profile.specialty?.id,
    // Distinct cities of the published locations, for the header line.
    cities: [...new Set(locations.map(location => location.locality).filter((city): city is string => !!city))],
    // The deprecated credential list is always empty from 0.9.0 on and is not read.
    qualifications: { education: profile.education, specialties: profile.specialties, certificates: profile.certificates },
    services: (profile.services ?? []).map(service => ({ name: service.name!, description: service.description?.trim() || undefined,
      price: service.price ? formatPrice(locale, service.price.amount!, service.price.currency!) : undefined })),
    locations: locations.map(({ label, street, locality }): LocationEntry => ({ label, address: street, city: locality })),
    structured: { addresses: locations.map(({ street, locality, country }) => ({ street, locality, country })) } satisfies
      Pick<PhysicianData, "addresses">,
  };
}
