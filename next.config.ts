import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';
import type { NextConfig } from 'next';

const enableCloudflareDevProxy = process.env.NODE_ENV === 'development'
  && (process.env.GG_FUND_AUTH_USE_D1 === '1' || Boolean(process.env.NEXT_DEV_WRANGLER_ENV));

if (enableCloudflareDevProxy) {
  initOpenNextCloudflareForDev();
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typedRoutes: true,
  allowedDevOrigins: ['127.0.0.1'],
};

export default nextConfig;
