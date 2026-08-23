export type StickerRecord = {
  id: string;
  filePath: string;
  width: number;
  height: number;
  emojis: string[];
  packId: string | null;
  createdAt: number;
};

export type PackRecord = {
  id: string;
  name: string;
  author: string;
  trayImagePath: string | null;
  createdAt: number;
  updatedAt: number;
  stickerCount?: number;
  previewUris?: string[];
};

export type CreateStickerInput = {
  id?: string;
  filePath: string;
  width: number;
  height: number;
  emojis?: string[];
  packId?: string | null;
};

export type CreatePackInput = {
  id?: string;
  name: string;
  author?: string;
  trayImagePath?: string | null;
};

export type UpdatePackInput = {
  name?: string;
  author?: string;
  trayImagePath?: string | null;
};
