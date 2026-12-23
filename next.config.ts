import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  reactStrictMode: true,
  agentRules: false,
  outputFileTracingIncludes: {
    "/kpi/sortergarden/utfyllnad/tolka": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    "/api/kpi/settlement-pdf-row": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    "/api/kpi/stena-pdf-worker": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    "/api/kpi/workshop-stock-import": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
  },
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "@napi-rs/canvas"],
};
export default nextConfig;
