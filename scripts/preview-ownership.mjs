import { basename, resolve } from 'node:path';

export function isOwnedPreview(rootPath, processCwd, command) {
  return processCwd === rootPath && basename(command[0] ?? '') === 'node'
    && command.slice(1).some(argument => resolve(processCwd, argument) === resolve(rootPath, 'scripts/preview.mjs'));
}
