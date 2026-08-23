import * as FileSystem from 'expo-file-system/legacy';

const BASE_DIR = `${FileSystem.documentDirectory}stickify/`;
const STICKERS_DIR = `${BASE_DIR}stickers/`;
const TRAYS_DIR = `${BASE_DIR}trays/`;

async function ensureDir(dir: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
}

export async function persistStickerFile(tempUri: string, stickerId: string): Promise<string> {
  await ensureDir(STICKERS_DIR);
  const targetPath = `${STICKERS_DIR}${stickerId}.png`;
  
  if (tempUri === targetPath) {
    return targetPath;
  }

  await FileSystem.copyAsync({
    from: tempUri,
    to: targetPath,
  });

  return targetPath;
}

export async function persistTrayImage(tempUri: string, packId: string): Promise<string> {
  await ensureDir(TRAYS_DIR);
  const targetPath = `${TRAYS_DIR}${packId}.png`;

  if (tempUri === targetPath) {
    return targetPath;
  }

  await FileSystem.copyAsync({
    from: tempUri,
    to: targetPath,
  });

  return targetPath;
}

export async function deleteStickerFile(filePath: string): Promise<void> {
  try {
    const info = await FileSystem.getInfoAsync(filePath);
    if (info.exists) {
      await FileSystem.deleteAsync(filePath, { idempotent: true });
    }
  } catch (error) {
    console.warn('[StorageService] Failed to delete file:', filePath, error);
  }
}
