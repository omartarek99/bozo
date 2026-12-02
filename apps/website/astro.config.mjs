// @ts-check
import { defineConfig } from 'astro/config';

// Pages supplies its actual URL, including the project subdirectory or custom domain.
const address = process.env.BOZO_SITE_URL ? new URL(process.env.BOZO_SITE_URL) : undefined;
export default defineConfig({
  site: address?.origin,
  base: address?.pathname ?? '/',
  trailingSlash: 'always',
  output: 'static',
  build: { inlineStylesheets: 'auto' },
  vite: { build: { target: 'es2022' } },
});
