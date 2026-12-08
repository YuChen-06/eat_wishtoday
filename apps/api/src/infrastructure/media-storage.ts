import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type MediaStorage = {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
};

function localPath(key: string) {
  if (!/^[0-9a-f-]{36}(?:-thumb)?\.webp$/.test(key)) throw new Error('Invalid media storage key');
  return path.join(process.env.MEDIA_LOCAL_DIR ?? path.resolve('.local/media'), key);
}

export function createMediaStorage(): MediaStorage {
  if (process.env.NODE_ENV === 'production') {
    const unavailable = async (): Promise<never> => { throw Object.assign(new Error('Production media storage is not configured'), { statusCode: 503, code: 'media_storage_unavailable' }); };
    return { put: unavailable, get: unavailable, remove: unavailable };
  }
  return {
    async put(key, bytes) {
      const target = localPath(key);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes, { flag: 'wx' });
    },
    async get(key) {
      try { return await readFile(localPath(key)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
    },
    async remove(key) {
      try { await unlink(localPath(key)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    },
  };
}
