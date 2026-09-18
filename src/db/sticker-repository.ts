import { getDatabase } from './database';
import {
  CreatePackInput,
  CreateStickerInput,
  PackRecord,
  StickerRecord,
  UpdatePackInput,
} from './types';
import { deleteStickerFile, persistStickerFile, persistTrayImage } from '../services/storage-service';

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

type StickerDbRow = {
  id: string;
  file_path: string;
  width: number;
  height: number;
  emojis: string;
  pack_id: string | null;
  is_animated?: number;
  created_at: number;
};

type PackDbRow = {
  id: string;
  name: string;
  author: string;
  tray_image_path: string | null;
  is_animated?: number;
  created_at: number;
  updated_at: number;
  sticker_count?: number;
  preview_uris?: string;
};

function mapStickerRow(row: any): StickerRecord {
  let emojis: string[] = [];
  if (row && typeof row.emojis === 'string') {
    try {
      emojis = JSON.parse(row.emojis);
    } catch {
      emojis = [];
    }
  }
  return {
    id: String(row?.id || ''),
    filePath: String(row?.file_path || ''),
    width: Number(row?.width || 512),
    height: Number(row?.height || 512),
    emojis: Array.isArray(emojis) ? emojis : [],
    packId: row?.pack_id ? String(row.pack_id) : null,
    isAnimated: Boolean(row?.is_animated),
    createdAt: Number(row?.created_at || Date.now()),
  };
}

function mapPackRow(row: any): PackRecord {
  let previewUris: string[] = [];
  if (row && typeof row.preview_uris === 'string' && row.preview_uris.length > 0) {
    previewUris = row.preview_uris.split(',').filter(Boolean);
  }
  return {
    id: String(row?.id || ''),
    name: String(row?.name || 'Untitled Pack'),
    author: String(row?.author || 'Stickify'),
    trayImagePath: row?.tray_image_path || null,
    isAnimated: Boolean(row?.is_animated),
    createdAt: Number(row?.created_at || Date.now()),
    updatedAt: Number(row?.updated_at || Date.now()),
    stickerCount: Number(row?.sticker_count || 0),
    previewUris,
  };
}

export const StickerRepository = {
  async saveSticker(input: CreateStickerInput): Promise<StickerRecord> {
    const db = await getDatabase();
    const id = input.id || generateId();
    const isAnimated = input.isAnimated ?? input.filePath.toLowerCase().endsWith('.webp');
    const permanentPath = await persistStickerFile(input.filePath, id);
    const now = Date.now();
    const emojisJson = JSON.stringify(input.emojis || []);

    await db.runAsync(
      `INSERT INTO stickers (id, file_path, width, height, emojis, pack_id, is_animated, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, permanentPath, input.width, input.height, emojisJson, input.packId ?? null, isAnimated ? 1 : 0, now]
    );

    return {
      id,
      filePath: permanentPath,
      width: input.width,
      height: input.height,
      emojis: input.emojis || [],
      packId: input.packId ?? null,
      isAnimated,
      createdAt: now,
    };
  },

  async deleteSticker(id: string): Promise<void> {
    const db = await getDatabase();
    const sticker = await this.getStickerById(id);
    if (sticker) {
      await deleteStickerFile(sticker.filePath);
    }
    await db.runAsync('DELETE FROM stickers WHERE id = ?', [id]);
  },

  async getStickers(packId?: string | null): Promise<StickerRecord[]> {
    const db = await getDatabase();
    let rows: StickerDbRow[];
    if (packId !== undefined) {
      if (packId === null) {
        rows = await db.getAllAsync<StickerDbRow>(
          'SELECT * FROM stickers WHERE pack_id IS NULL ORDER BY created_at DESC'
        );
      } else {
        rows = await db.getAllAsync<StickerDbRow>(
          'SELECT * FROM stickers WHERE pack_id = ? ORDER BY created_at DESC',
          [packId]
        );
      }
    } else {
      rows = await db.getAllAsync<StickerDbRow>(
        'SELECT * FROM stickers ORDER BY created_at DESC'
      );
    }
    return rows.map(mapStickerRow);
  },

  async getRecentStickers(limit: number = 10): Promise<StickerRecord[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<StickerDbRow>(
      'SELECT * FROM stickers ORDER BY created_at DESC LIMIT ?',
      [limit]
    );
    return rows.map(mapStickerRow);
  },

  async getStickerById(id: string): Promise<StickerRecord | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<StickerDbRow>(
      'SELECT * FROM stickers WHERE id = ?',
      [id]
    );
    return row ? mapStickerRow(row) : null;
  },

  async updateStickerEmojis(id: string, emojis: string[]): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      'UPDATE stickers SET emojis = ? WHERE id = ?',
      [JSON.stringify(emojis), id]
    );
  },

  async createPack(input: CreatePackInput): Promise<PackRecord> {
    const db = await getDatabase();
    const id = input.id || generateId();
    const now = Date.now();
    let trayPath = input.trayImagePath || null;
    if (trayPath) {
      trayPath = await persistTrayImage(trayPath, id);
    }
    const isAnimated = Boolean(input.isAnimated);

    await db.runAsync(
      `INSERT INTO packs (id, name, author, tray_image_path, is_animated, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, input.name.trim(), (input.author || 'Stickify').trim(), trayPath, isAnimated ? 1 : 0, now, now]
    );

    return {
      id,
      name: input.name.trim(),
      author: (input.author || 'Stickify').trim(),
      trayImagePath: trayPath,
      isAnimated,
      createdAt: now,
      updatedAt: now,
      stickerCount: 0,
      previewUris: [],
    };
  },

  async getPacks(): Promise<PackRecord[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<PackDbRow>(`
      SELECT 
        p.id,
        p.name,
        p.author,
        p.tray_image_path,
        p.is_animated,
        p.created_at,
        p.updated_at,
        COUNT(s.id) AS sticker_count,
        GROUP_CONCAT(s.file_path) AS preview_uris
      FROM packs p
      LEFT JOIN stickers s ON s.pack_id = p.id
      GROUP BY p.id, p.name, p.author, p.tray_image_path, p.is_animated, p.created_at, p.updated_at
      ORDER BY p.updated_at DESC
    `);
    return Array.isArray(rows) ? rows.map(mapPackRow) : [];
  },

  async getPackById(id: string): Promise<PackRecord | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<PackDbRow>(`
      SELECT 
        p.id,
        p.name,
        p.author,
        p.tray_image_path,
        p.is_animated,
        p.created_at,
        p.updated_at,
        COUNT(s.id) AS sticker_count,
        GROUP_CONCAT(s.file_path) AS preview_uris
      FROM packs p
      LEFT JOIN stickers s ON s.pack_id = p.id
      WHERE p.id = ?
      GROUP BY p.id, p.name, p.author, p.tray_image_path, p.is_animated, p.created_at, p.updated_at
    `, [id]);
    return row ? mapPackRow(row) : null;
  },

  async updatePack(id: string, patch: UpdatePackInput): Promise<void> {
    const db = await getDatabase();
    const now = Date.now();
    const updates: string[] = ['updated_at = ?'];
    const values: any[] = [now];

    if (patch.name !== undefined) {
      updates.push('name = ?');
      values.push(patch.name.trim());
    }
    if (patch.author !== undefined) {
      updates.push('author = ?');
      values.push(patch.author.trim());
    }
    if (patch.trayImagePath !== undefined) {
      let trayPath = patch.trayImagePath;
      if (trayPath) {
        trayPath = await persistTrayImage(trayPath, id);
      }
      updates.push('tray_image_path = ?');
      values.push(trayPath);
    }
    if (patch.isAnimated !== undefined) {
      updates.push('is_animated = ?');
      values.push(patch.isAnimated ? 1 : 0);
    }

    values.push(id);
    await db.runAsync(`UPDATE packs SET ${updates.join(', ')} WHERE id = ?`, values);
  },

  async deletePack(id: string): Promise<void> {
    const db = await getDatabase();
    const pack = await this.getPackById(id);
    if (pack?.trayImagePath) {
      await deleteStickerFile(pack.trayImagePath);
    }
    await db.runAsync('DELETE FROM packs WHERE id = ?', [id]);
  },

  async addStickersToPack(packId: string, stickerIds: string[]): Promise<void> {
    if (stickerIds.length === 0) return;
    const db = await getDatabase();
    const placeholders = stickerIds.map(() => '?').join(',');
    await db.runAsync(
      `UPDATE stickers SET pack_id = ? WHERE id IN (${placeholders})`,
      [packId, ...stickerIds]
    );
    await db.runAsync('UPDATE packs SET updated_at = ? WHERE id = ?', [Date.now(), packId]);
  },

  async removeStickerFromPack(stickerId: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE stickers SET pack_id = NULL WHERE id = ?', [stickerId]);
  },

  async getLibraryStats(): Promise<{ totalStickers: number; totalPacks: number }> {
    const db = await getDatabase();
    const stickerCountRow = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM stickers'
    );
    const packCountRow = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM packs'
    );
    return {
      totalStickers: stickerCountRow?.count ?? 0,
      totalPacks: packCountRow?.count ?? 0,
    };
  },
};
