/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
    outputFileTracingIncludes: {
      "/api/reports/stack-card/pdf": ["./public/fonts/Kalam-Regular.ttf"],
      "/api/stack-cards/[id]/pdf": ["./public/fonts/Kalam-Regular.ttf"]
    }
  }
};

export default nextConfig;
