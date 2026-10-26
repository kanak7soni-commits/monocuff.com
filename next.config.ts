import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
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
  experimental: {
    // Server Actions carry form posts such as checkout; keep the default body limit explicit.
    serverActions: { bodySizeLimit: '1mb' },
  },
}

export default nextConfig
