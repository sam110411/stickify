import { requireNativeModule } from 'expo-modules-core';

export { VISION_ERROR_CODES, extractNativeMessage, parseVisionErrorCode } from './vision-errors';
export type { VisionErrorCode } from './vision-errors';

export type RemoveBackgroundResult = {
  uri: string;
  width: number;
  height: number;
};

export type RenderStickerOptions = {
  uri: string;
  size?: number;
  translationX?: number;
  translationYDown?: number;
  scale?: number;
  rotationRadians?: number;
  outlineWidth?: number;
  outlineColorHex?: string;
  glowRadius?: number;
  glowColorHex?: string;
  glowOpacity?: number;
  shadowOpacity?: number;
  shadowBlur?: number;
};

export type CropRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type WhatsAppExportOptions = {
  identifier: string;
  name: string;
  publisher?: string;
  trayImageUri?: string;
  stickerUris: string[];
  stickerEmojis?: string[][];
  animated?: boolean;
};

export type VideoConvertOptions = {
  videoUri: string;
  startTime?: number;
  duration?: number;
  fps?: number;
  encoderEngine?: 'libwebp' | 'sdwebimage';
};

export type VideoConvertResult = {
  uri: string;
  trayUri: string;
  width: number;
  height: number;
  duration: number;
  frameCount: number;
  size: number;
  isAnimated: boolean;
  fps?: number;
  quality?: number;
  sourceFps?: number;
  encoderEngine?: string;
};

type NativeStickerVisionModule = {
  removeBackground(
    uri: string,
    maxDimension?: number | null,
    requestId?: string | null
  ): Promise<RemoveBackgroundResult>;
  cancel(requestId: string): Promise<boolean>;
  renderSticker(options: RenderStickerOptions): Promise<RemoveBackgroundResult>;
  cropImage(
    uri: string,
    x: number,
    y: number,
    width: number,
    height: number
  ): Promise<RemoveBackgroundResult>;
  getVideoDuration(videoUri: string): Promise<number>;
  trimVideo(videoUri: string, maxDuration?: number | null): Promise<string>;
  convertVideoToAnimatedWebP(options: VideoConvertOptions): Promise<VideoConvertResult>;
  exportToWhatsApp(options: WhatsAppExportOptions): Promise<boolean>;
};

let cachedNativeModule: NativeStickerVisionModule | null | undefined;

/**
 * Returns the native module or null when it is not compiled into this build.
 * Callers must degrade gracefully instead of crashing.
 */
export function getNativeVision(): NativeStickerVisionModule | null {
  if (cachedNativeModule === undefined) {
    try {
      cachedNativeModule = requireNativeModule<NativeStickerVisionModule>('StickerVision');
    } catch {
      cachedNativeModule = null;
    }
  }
  return cachedNativeModule;
}

export function isBackgroundRemovalAvailable(): boolean {
  return getNativeVision() !== null;
}

/**
 * On-device background removal via Apple Vision (foreground-instance mask).
 * The source image is only read locally; results are transparent PNGs in the
 * app cache directory.
 */
export const StickerVision = {
  removeBackground(
    uri: string,
    options?: { maxDimension?: number; requestId?: string }
  ): Promise<RemoveBackgroundResult> {
    const native = getNativeVision();
    if (!native) {
      return Promise.reject(new Error('UNSUPPORTED_OS'));
    }
    return native.removeBackground(uri, options?.maxDimension ?? null, options?.requestId ?? null);
  },
  cancel(requestId: string): Promise<boolean> {
    const native = getNativeVision();
    if (!native) {
      return Promise.resolve(false);
    }
    return native.cancel(requestId);
  },
  renderSticker(options: RenderStickerOptions): Promise<RemoveBackgroundResult> {
    const native = getNativeVision();
    if (!native) {
      return Promise.reject(new Error('UNSUPPORTED_OS'));
    }
    return native.renderSticker(options);
  },
  cropImage(uri: string, rect: CropRect): Promise<RemoveBackgroundResult> {
    const native = getNativeVision();
    if (!native) {
      return Promise.reject(new Error('UNSUPPORTED_OS'));
    }
    return native.cropImage(uri, rect.x, rect.y, rect.width, rect.height);
  },
  getVideoDuration(videoUri: string): Promise<number> {
    const native = getNativeVision();
    if (!native) {
      return Promise.resolve(0);
    }
    return native.getVideoDuration(videoUri);
  },
  trimVideo(videoUri: string, maxDuration: number = 5.0): Promise<string> {
    const native = getNativeVision();
    if (!native) {
      return Promise.reject(new Error('UNSUPPORTED_OS'));
    }
    return native.trimVideo(videoUri, maxDuration);
  },
  convertVideoToAnimatedWebP(options: VideoConvertOptions): Promise<VideoConvertResult> {
    const native = getNativeVision();
    if (!native) {
      return Promise.reject(new Error('UNSUPPORTED_OS'));
    }
    return native.convertVideoToAnimatedWebP({
      videoUri: options.videoUri,
      startTime: options.startTime ?? 0.0,
      duration: options.duration ?? 5.0,
      fps: options.fps ?? 30,
      encoderEngine: options.encoderEngine ?? 'libwebp',
    });
  },
  exportToWhatsApp(options: WhatsAppExportOptions): Promise<boolean> {
    const native = getNativeVision();
    if (!native) {
      return Promise.reject(new Error('UNSUPPORTED_OS'));
    }
    return native.exportToWhatsApp(options);
  },
};
