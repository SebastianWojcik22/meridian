import type { NextConfig } from "next";

/**
 * Next.js proxy do Python backend (FastAPI na porcie 8000)
 *
 * rewrites() – gdy frontend robi request do /python-api/*,
 * Next.js transparentnie przekierowuje go do http://localhost:8000/*
 *
 * Dzięki temu frontend nie wie o istnieniu osobnego serwera Python –
 * wszystko wygląda jak jeden serwis. W produkcji zamieniamy localhost
 * na adres Railway/Render gdzie deploy'ujemy Python backend.
 */
const nextConfig: NextConfig = {
  async rewrites() {
    const pythonBackend = process.env.PYTHON_BACKEND_URL || "http://localhost:8000";
    return [
      {
        source:      "/python-api/:path*",
        destination: `${pythonBackend}/:path*`,
      },
    ];
  },
};

export default nextConfig;
