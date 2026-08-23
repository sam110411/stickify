import * as SQLite from 'expo-sqlite';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) {
    return dbInstance;
  }

  if (!initPromise) {
    initPromise = (async () => {
      try {
        const db = await SQLite.openDatabaseAsync('stickify.db');
        await initSchema(db);
        dbInstance = db;
        return db;
      } catch (err) {
        console.error('[Database] Failed to initialize SQLite database:', err);
        // Reset promise so next call can retry
        initPromise = null;
        throw err;
      }
    })();
  }

  return initPromise;
}

async function initSchema(db: SQLite.SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync(`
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
  } catch (error) {
    console.error('[Database] Schema initialization failed:', error);
  }
}
