import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const repo = 'https://github.com/bozo-fixture/bozo';
const api = 'https://api.github.com/repos/bozo-fixture/bozo/releases/latest';
const name = 'Bozo_Setup_1.1.0_x64.exe';
const installer = `${repo}/releases/download/v1.1.0/${name}`;
const release = {
  tag_name: 'v1.1.0', published_at: '2026-06-12T23:00:00Z',
  assets: ['Bozo_1.1.0_arm64-setup.exe', name + '.sig', 'latest.json', name].map(file => ({
    name: file, size: 3670016, browser_download_url: installer.replace(name, file),
  })),
};

test.beforeEach(async ({ page }) => {
  await page.route(api, route => route.fulfill({ json: release }));
});

test('refreshes every Windows download link and keeps the platform notice', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgentData', { value: { platform: 'macOS' } });
    Object.defineProperty(navigator, 'userAgent', { value: 'Browser on Macintosh' });
  });
  await page.goto('./');
  for (const link of await page.locator('[data-download]').all()) await expect(link).toHaveAttribute('href', installer);
  await expect(page.locator('[data-release-summary]')).toHaveText('v1.1.0 · 3.5 MB · 12 Jun 2026');
  await expect(page.getByText(/Windows only for now/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Watch the repository' })).toHaveAttribute('href', repo);
});

for (const situation of ['offline', 'no Windows installer']) {
  test('links to Releases when ' + situation, async ({ page }) => {
    await page.route(api, route => situation === 'offline'
      ? route.abort() : route.fulfill({ json: { ...release, assets: release.assets.slice(0, 3) } }));
    await page.goto('./');
    for (const link of await page.getByRole('link', { name: 'Download for Windows' }).all()) await expect(link).toHaveAttribute('href', repo + '/releases');
  });
}

test('ships the build-time download, metadata and working assets without JavaScript', async ({ browser, request }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto('http://127.0.0.1:4178/bozo/');
  await expect(page.locator('[data-release-summary]')).toHaveText('v1.0.0 · 3.0 MB · 10 Jun 2026');
  for (const link of await page.getByRole('link', { name: 'Download for Windows' }).all()) await expect(link).toHaveAttribute('href', /v1\.0\.0\/Bozo_1\.0\.0_x64-setup\.exe$/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://bozo-fixture.github.io/bozo/');
  await expect(page.locator('[property="og:image"]')).toHaveAttribute('content', 'https://bozo-fixture.github.io/bozo/og.png');
  for (const file of ['favicon.png', 'og.png', 'bozo-wave.png', 'sprites/bozo-sheet.png']) {
    const response = await request.get(file);
    expect(response.ok()).toBe(true);
    expect(response.headers()['content-type']).toContain('image/png');
  }
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Privacy');
  await page.close();
});

test('renders the sandbox from the atlas and its controls work from the keyboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  const moves = page.getByRole('group', { name: 'Moves' });
  const faces = page.getByRole('group', { name: 'Faces' });
  await expect(moves.getByRole('button')).toHaveCount(17);
  await expect(faces.getByRole('button')).toHaveCount(13);
  const toy = page.locator('[data-toy]');
  const pixels = () => toy.evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL());
  const idle = await pixels();
  await moves.getByRole('button', { name: 'jump', exact: true }).press('Enter');
  await faces.getByRole('button', { name: 'angry', exact: true }).press('Space');
  await expect(faces.getByRole('button', { name: 'angry' })).toHaveAttribute('aria-pressed', 'true');
  expect(await pixels()).not.toEqual(idle);
  await expect(page.getByRole('button', { name: 'Scanlines' })).toBeDisabled();
  const tune = page.locator('[data-chiptune]');
  await tune.click();
  await expect(tune).toHaveAttribute('aria-pressed', 'true');
  await tune.click();
  await expect(tune).toHaveAttribute('aria-pressed', 'false');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const crt = page.getByRole('button', { name: 'Scanlines' });
  await crt.click();
  await page.reload();
  await expect(crt).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('keeps the download usable when sprite loading fails', async ({ page }) => {
  await page.route('**/sprites/bozo-anims.json', route => route.abort());
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./');
  await expect(page.locator('[data-sprite-error]')).toBeVisible();
  await expect(page.locator('[data-chiptune]')).toBeDisabled();
  for (const link of await page.getByRole('link', { name: 'Download for Windows' }).all()) await expect(link).toHaveAttribute('href', installer);
  expect(errors).toEqual([]);
});

for (const width of [360, 1920]) {
  test('fits ' + width + 'px and passes axe', async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./');
    await expect(page.getByRole('group', { name: 'Faces' }).getByRole('button', { name: 'happy', exact: true })).toBeAttached();
    // §6.2 section 6, and §6.1's nav link to it. Every answer is open: five short ones fit their screen.
    await expect(page.locator('a[href="#faq"]')).toHaveCount(1);
    await expect(page.locator('#faq .faq__item')).toHaveCount(5);
    await expect(page.locator('#faq h3', { hasText: 'protected my PC' })).toBeVisible();
    await expect(page.getByText(/compare its SHA-256 checksum/i)).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      // the sprite canvases only: the hero's glass effect is a WebGL canvas sized to its window
      scales: Array.from(document.querySelectorAll('canvas[data-sprite], canvas[data-toy]'), canvas => canvas.getBoundingClientRect().width / 48),
    }));
    expect(dimensions.width).toBeLessThanOrEqual(width);
    expect(dimensions.scales.every(Number.isInteger)).toBe(true);
    const audit = await new AxeBuilder({ page }).analyze();
    expect(audit.violations.map(v => v.id + ': ' + v.nodes.map(n => n.target).join(', '))).toEqual([]);
  });
}
