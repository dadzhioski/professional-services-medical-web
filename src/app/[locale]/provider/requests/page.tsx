import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pagination } from "@/components/ui/pagination";
import { Button, Heading, linkClass, Notice, SelectField } from "@/components/ui/presentation";
import { Surface } from "@/components/ui/surface";
import { LoginView } from "@/features/provider-account/login-view";
import { actionLinkClass, ProviderFrame, providerGate } from "@/features/provider-records/page-frame";
import { inboxStateCodes, stateKey } from "@/features/provider-requests/labels";
import { inboxHref, inboxPath, parseInboxQuery, requestPagePath, stateName } from "@/features/provider-requests/query";
import { RequestCard } from "@/features/provider-requests/request-parts";
import { listRequests } from "@/lib/api/provider-requests";
import { isLocale, translator } from "@/lib/i18n";

// Requests are read again on every visit; nothing is cached.
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  // Visitor data never reaches metadata, and the page is never indexed.
  return { title: translator(locale)("inbox.heading"), robots: { index: false, follow: false } };
}

export default async function RequestsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = translator(locale);
  const path = inboxPath(locale);
  const gate = await providerGate(locale);
  if (gate.state !== "authenticated") return <LoginView locale={locale} path={path} state={gate.state} loginHref={gate.loginHref} />;
  const { session, workspace } = gate;
  const query = parseInboxQuery(await searchParams);
  // Newest first, as the API orders them; the list is only read once the API confirms a workspace.
  const list = workspace.state === "ready" ? await listRequests(session, query.state, query.page - 1) : undefined;
  // A session that ended after the gate asks for sign-in, as on the detail page.
  if (list?.state === "signedOut" || list?.state === "expired") {
    return <LoginView locale={locale} path={path} state={list.state} loginHref={gate.loginHref} />;
  }
  const failed = workspace.state !== "ready" && workspace.state !== "notOnboarded" ? workspace.state :
    list && list.state !== "ready" ? list.state : undefined;
  const page = list?.state === "ready" ? list.page : undefined;
  return <ProviderFrame locale={locale} path={path} current="requests">
    <Surface className="space-y-6">
      <Heading>{t("inbox.heading")}</Heading>
      <p>{t("inbox.description")}</p>
      {failed && <Notice role="alert">{t(`account.${failed}`)}</Notice>}
      {workspace.state === "notOnboarded" && <div className="space-y-4">
        <p>{t("workspace.missing")}</p>
        <a className={actionLinkClass} href={`/${locale}/provider/onboarding`}>{t("workspace.start")}</a>
      </div>}
      {workspace.state === "ready" && workspace.context.suspended && <Notice>{t("inbox.suspended")}</Notice>}
      {/* A plain GET form, so filtering works without JavaScript; it always returns to the first page. */}
      {page && <form method="get" action={path} className="flex flex-wrap items-end gap-4">
        <div className="min-w-56"><SelectField id="inbox-state" name="state" label={t("inbox.filter")} defaultValue={query.state ? stateName(query.state) : ""}>
          <option value="">{t("inbox.filter.all")}</option>
          {inboxStateCodes.map(state => <option key={state} value={stateName(state)}>{t(stateKey(state))}</option>)}
        </SelectField></div>
        <Button type="submit" variant="secondary">{t("inbox.filter.apply")}</Button>
      </form>}
    </Surface>
    {page && <Surface>
      <section aria-labelledby="inbox-list" className="space-y-4">
        <h2 id="inbox-list" className="text-xl font-semibold text-ink">
          {query.state ? t(stateKey(query.state)) : t("inbox.filter.all")}{` (${page.totalElements})`}</h2>
        {page.content.length > 0 ? <ul className="space-y-4">
          {page.content.map(request => <li key={request.requestId}>
            <RequestCard locale={locale} request={request} href={requestPagePath(locale, request.requestId)} /></li>)}
        </ul> : page.totalPages > 0 ? <p>{t("directory.beyondEnd")} <a className={linkClass}
          href={inboxHref(locale, { state: query.state, page: page.totalPages })}>{t("directory.lastPage")}</a></p>
          : <p>{t(query.state ? "inbox.noMatch" : "inbox.empty")}</p>}
        {page.totalPages > 1 && query.page <= page.totalPages && <Pagination label={t("directory.pagination")} page={query.page} totalPages={page.totalPages}
          href={target => inboxHref(locale, { state: query.state, page: target })}
          labels={{ previous: t("directory.previous"), next: t("directory.next"), page: t("directory.page"), of: t("directory.of") }} />}
      </section>
    </Surface>}
  </ProviderFrame>;
}
