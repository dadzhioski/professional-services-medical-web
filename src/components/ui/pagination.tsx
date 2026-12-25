import { linkClass } from "./presentation";

// Plain links, so paging works without JavaScript. `page` is 1-based; `href` builds each page's address.
export function Pagination({ label, page, totalPages, href, labels }: {
  label: string; page: number; totalPages: number; href: (page: number) => string;
  labels: { previous: string; next: string; page: string; of: string };
}) {
  const pageLinkClass = `${linkClass} min-h-11`;
  return <nav aria-label={label}>
    <ul className="flex flex-wrap items-center gap-x-6 gap-y-2">
      {page > 1 && <li><a className={pageLinkClass} rel="prev" href={href(page - 1)}>{labels.previous}</a></li>}
      <li><a className={pageLinkClass} aria-current="page" href={href(page)}>{`${labels.page} ${page} ${labels.of} ${totalPages}`}</a></li>
      {page < totalPages && <li><a className={pageLinkClass} rel="next" href={href(page + 1)}>{labels.next}</a></li>}
    </ul>
  </nav>;
}
