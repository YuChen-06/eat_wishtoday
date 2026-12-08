import sharp, { type Metadata, type OutputInfo } from 'sharp';

export async function normalizeImage(input: Buffer, mimetype: string): Promise<{ data: Buffer; info: OutputInfo; thumbnail: Buffer }> {
  let decoded: Metadata;
  try { decoded = await sharp(input, { limitInputPixels: 40_000_000, failOn: 'error' }).metadata(); }
  catch { throw Object.assign(new Error('文件不是支持的图片格式'), { statusCode: 415, code: 'unsupported_image' }); }
  const detectedMime = decoded.format === 'jpeg' ? 'image/jpeg' : decoded.format === 'png' ? 'image/png' : decoded.format === 'webp' ? 'image/webp' : null;
  if (!detectedMime || mimetype !== detectedMime || !decoded.width || !decoded.height || decoded.width > 10000 || decoded.height > 10000 || (decoded.pages ?? 1) !== 1) {
    throw Object.assign(new Error('请上传一张不超过 10000×10000 像素的 JPEG、PNG 或 WebP 图片'), { statusCode: 415, code: 'unsupported_image' });
  }
  let normalized: { data: Buffer; info: OutputInfo };
  try { normalized = await sharp(input, { limitInputPixels: 40_000_000, failOn: 'error' }).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true }); }
  catch { throw Object.assign(new Error('图片无法处理'), { statusCode: 422, code: 'invalid_image' }); }
  if (normalized.data.byteLength > 4 * 1024 * 1024) throw Object.assign(new Error('处理后的图片超过 4 MiB'), { statusCode: 413, code: 'image_too_large' });
  const thumbnail = await sharp(normalized.data).resize({ width: 480, withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
  if (thumbnail.byteLength > 1024 * 1024) throw Object.assign(new Error('缩略图超过 1 MiB'), { statusCode: 413, code: 'image_too_large' });
  return { ...normalized, thumbnail };
}
