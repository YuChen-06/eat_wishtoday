import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { normalizeImage } from './image-processing.js';

async function image(width: number, height: number, format: 'png' | 'jpeg') {
  const pipeline = sharp({ create: { width, height, channels: 3, background: '#327a45' } });
  return format === 'png' ? pipeline.png().toBuffer() : pipeline.jpeg().toBuffer();
}

describe('image normalization limits', () => {
  it('rejects an image wider than 10,000 pixels', async () => {
    const png = await image(10_001, 1, 'png');
    await expect(normalizeImage(png, 'image/png')).rejects.toMatchObject({ statusCode: 415, code: 'unsupported_image' });
  });

  it('rejects bytes whose detected format differs from the declared MIME type', async () => {
    const png = await image(8, 8, 'png');
    await expect(normalizeImage(png, 'image/jpeg')).rejects.toMatchObject({ statusCode: 415, code: 'unsupported_image' });
  });

  it('normalizes a large JPEG to a bounded WebP with a thumbnail', async () => {
    const jpeg = await image(2400, 1800, 'jpeg');
    const normalized = await normalizeImage(jpeg, 'image/jpeg');
    expect(normalized.info.format).toBe('webp');
    expect(normalized.info.width).toBe(1600);
    expect(normalized.info.height).toBe(1200);
    const thumbnail = await sharp(normalized.thumbnail).metadata();
    expect(thumbnail.format).toBe('webp');
    expect(thumbnail.width).toBe(480);
  });
});
