import * as SQLite from 'expo-sqlite';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('stickify.db');
      await initSchema(db);
      return db;
    })();
  }
  return dbPromise;
}

async function initSchema(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS packs (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT 'Stickify',
      tray_image_path TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stickers (
      id TEXT PRIMARY KEY NOT NULL,
      file_path TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      emojis TEXT NOT NULL DEFAULT '[]',
      pack_id TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (pack_id) REFERENCES packs(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_stickers_pack_id ON stickers(pack_id);
    CREATE INDEX IF NOT EXISTS idx_stickers_created_at ON stickers(created_at DESC);
  `);
}
