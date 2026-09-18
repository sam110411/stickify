export type StickerRecord = {
  id: string;
  filePath: string;
  width: number;
  height: number;
  emojis: string[];
  packId: string | null;
  createdAt: number;
  isAnimated?: boolean;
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
  isAnimated?: boolean;
};

export type CreateStickerInput = {
  id?: string;
  filePath: string;
  width: number;
  height: number;
  emojis?: string[];
  packId?: string | null;
  isAnimated?: boolean;
};

export type CreatePackInput = {
  id?: string;
  name: string;
  author?: string;
  trayImagePath?: string | null;
  isAnimated?: boolean;
};

export type UpdatePackInput = {
  name?: string;
  author?: string;
  trayImagePath?: string | null;
  isAnimated?: boolean;
};
