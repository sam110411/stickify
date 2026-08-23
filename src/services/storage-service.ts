import * as FileSystem from 'expo-file-system/legacy';

function getStickersDir(): string {
  const docDir = FileSystem.documentDirectory || '';
  return `${docDir}stickify/stickers/`;
}

function getTraysDir(): string {
  const docDir = FileSystem.documentDirectory || '';
  return `${docDir}stickify/trays/`;
}

async function ensureDir(dir: string): Promise<void> {
  if (!dir) return;
  try {
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    }
  } catch (err) {
    console.warn('[StorageService] ensureDir failed for', dir, err);
  }
}

export async function persistStickerFile(tempUri: string, stickerId: string): Promise<string> {
  const stickersDir = getStickersDir();
  if (!stickersDir) return tempUri;

  await ensureDir(stickersDir);
  const targetPath = `${stickersDir}${stickerId}.png`;

  if (tempUri === targetPath) {
    return targetPath;
  }

  try {
    await FileSystem.copyAsync({
      from: tempUri,
      to: targetPath,
    });
    return targetPath;
  } catch (err) {
    console.warn('[StorageService] copyAsync failed, falling back to tempUri:', err);
    return tempUri;
  }
}

export async function persistTrayImage(tempUri: string, packId: string): Promise<string> {
  const traysDir = getTraysDir();
  if (!traysDir) return tempUri;

  await ensureDir(traysDir);
  const targetPath = `${traysDir}${packId}.png`;

  if (tempUri === targetPath) {
    return targetPath;
  }

  try {
    await FileSystem.copyAsync({
      from: tempUri,
      to: targetPath,
    });
    return targetPath;
  } catch (err) {
    console.warn('[StorageService] persistTrayImage failed:', err);
    return tempUri;
  }
}

export async function deleteStickerFile(filePath: string): Promise<void> {
  try {
    if (filePath && filePath.startsWith('file://')) {
      const info = await FileSystem.getInfoAsync(filePath);
      if (info.exists) {
        await FileSystem.deleteAsync(filePath, { idempotent: true });
      }
    }
  } catch (error) {
    console.warn('[StorageService] Failed to delete file:', filePath, error);
  }
}
