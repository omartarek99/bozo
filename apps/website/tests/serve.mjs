// Build a real static project Pages site with a recorded GitHub response, including for JS-free visitors.
import { build, preview } from 'astro';
import '../scripts/sync-sprites.mjs';

process.env.PUBLIC_BOZO_REPOSITORY = 'bozo-fixture/bozo';
process.env.BOZO_SITE_URL = 'https://bozo-fixture.github.io/bozo/';
const nativeFetch = globalThis.fetch;
globalThis.fetch = (url, options) => {
  if (String(url) !== 'https://api.github.com/repos/bozo-fixture/bozo/releases/latest') return nativeFetch(url, options);
  return Promise.resolve(Response.json({
    tag_name: 'v1.0.0', published_at: '2026-06-10T12:00:00Z',
    assets: [{
      name: 'Bozo_1.0.0_x64-setup.exe', size: 3145728,
      browser_download_url: 'https://github.com/bozo-fixture/bozo/releases/download/v1.0.0/Bozo_1.0.0_x64-setup.exe',
    }],
  }));
};
const options = { outDir: './.astro/playwright-site', server: { host: '127.0.0.1', port: 4178 } };
await build(options);
const server = await preview(options);
await server.closed();
