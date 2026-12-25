import type { NextConfig } from "next";
import { parseServerEnvironment } from "./src/lib/config/schema";

parseServerEnvironment({
  NODE_ENV: process.env.NODE_ENV,
  API_INTERNAL_URL: process.env.API_INTERNAL_URL,
  PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN,
  REQUEST_NOTICE: process.env.REQUEST_NOTICE,
});
// Image uploads go through Server Actions: 10 MiB per image plus multipart overhead (the API allows 11 MiB per request).
const nextConfig: NextConfig = {
  output: "standalone",
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  // These addresses carry a credential, so no other site may receive them. "no-referrer" would make browsers send
  // "Origin: null" with plain form posts, which Next.js and our own Origin check refuse (WEB-ADR-0007).
  headers: async () => [{ source: "/:locale/requests/:path*", headers: [{ key: "Referrer-Policy", value: "same-origin" }] }],
};
export default nextConfig;
