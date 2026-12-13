import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { webManifest } from '../pwa.config.ts';

const publicFile = (name: string) => new URL(`../public/${name}`, import.meta.url);
const documentFile = (name: string) => new URL(`../../../docs/assets/${name}`, import.meta.url);

function pngHeader(url: URL) {
  const data = readFileSync(url);
  return {
    bytes: data.length,
    signature: data.subarray(0, 8).toString('hex'),
    width: data.readUInt32BE(16),
    height: data.readUInt32BE(20),
    colorType: data.readUInt8(25),
  };
}

describe('brand assets', () => {
  it('ships the manifest icons declared by the PWA manifest', () => {
    const icons = webManifest.icons ?? [];
    expect(icons.map(icon => [icon.src, icon.sizes, icon.type, icon.purpose])).toEqual([
      ['/icon-192.png', '192x192', 'image/png', 'any'],
      ['/icon-512.png', '512x512', 'image/png', 'any'],
      ['/icon-maskable-512.png', '512x512', 'image/png', 'maskable'],
    ]);
    for (const icon of icons) {
      const file = (icon.src ?? '').replace(/^\//, '');
      const png = pngHeader(publicFile(file));
      const [width, height] = (icon.sizes ?? '').split('x').map(Number);
      expect(png.signature, file).toBe('89504e470d0a1a0a');
      expect([png.width, png.height], file).toEqual([width, height]);
      expect(png.bytes, file).toBeGreaterThan(1_000);
    }
  });

  it('keeps a maskable icon with a full-bleed background and an opaque Apple icon', () => {
    const maskable = pngHeader(publicFile('icon-maskable-512.png'));
    const apple = pngHeader(publicFile('apple-touch-icon.png'));
    expect([maskable.width, maskable.height]).toEqual([512, 512]);
    expect(maskable.colorType).toBe(6);
    expect([apple.width, apple.height, apple.colorType]).toEqual([180, 180, 2]);
    const maskablePng = readFileSync(publicFile('icon-maskable-512.png'));
    expect(maskablePng.equals(readFileSync(publicFile('icon-512.png')))).toBe(false);
  });

  it('links the SVG favicon, Apple touch icon and manifest metadata', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('<link rel="icon" type="image/svg+xml" href="/icon.svg"/>');
    expect(html).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"/>');
    expect(html).toContain('<meta name="theme-color" content="#f7f8f7"/>');
    expect(webManifest).toMatchObject({ start_url: '/', scope: '/', display: 'standalone', theme_color: '#f7f8f7', background_color: '#f7f8f7' });
    expect(webManifest.name?.length ?? 0).toBeGreaterThan(0);
    expect(webManifest.short_name?.length ?? 0).toBeGreaterThan(0);
    expect(webManifest.description?.length ?? 0).toBeGreaterThan(0);
  });

  it('keeps the README logo identical to the favicon source', () => {
    expect(readFileSync(documentFile('logo.svg'), 'utf8')).toBe(readFileSync(publicFile('icon.svg'), 'utf8'));
  });
});
