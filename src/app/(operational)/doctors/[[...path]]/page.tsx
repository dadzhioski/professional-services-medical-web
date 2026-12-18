import { notFound, redirect } from "next/navigation";
import { defaultLocale } from "@/lib/i18n";

export default async function BareEntry({ params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  // Bare /doctors is the directory and /doctors/<slug> a public profile, with one page below it: the request form.
  if (path.length > 2 || (path.length === 2 && path[1] !== "request")) notFound();
  redirect(`/${defaultLocale}/doctors${path.length ? "/" + path.map(encodeURIComponent).join("/") : ""}`);
}
