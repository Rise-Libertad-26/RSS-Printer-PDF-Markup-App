import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "mammoth", "sharp"],
  outputFileTracingIncludes: {
    "/api/bridge/download": ["./bridge/**/*"],
  },
};

export default nextConfig;
