import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Lets several development servers run side by side (one build folder each).
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    formats: ['image/avif', 'image/webp'],
    qualities: [60, 75, 90],
    deviceSizes: [390, 640, 828, 1080, 1280, 1440, 1920, 2560],
    imageSizes: [48, 64, 96, 128, 256, 384],
  },
}

export default nextConfig
