import { requireNativeModule } from 'expo-modules-core';

export { VISION_ERROR_CODES, extractNativeMessage, parseVisionErrorCode } from './vision-errors';
export type { VisionErrorCode } from './vision-errors';

export type RemoveBackgroundResult = {
  uri: string;
  width: number;
  height: number;
};

type NativeStickerVisionModule = {
  removeBackground(
    uri: string,
    maxDimension?: number | null,
    requestId?: string | null
  ): Promise<RemoveBackgroundResult>;
  cancel(requestId: string): Promise<boolean>;
};

const Native = requireNativeModule<NativeStickerVisionModule>('StickerVision');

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
    return Native.removeBackground(uri, options?.maxDimension ?? null, options?.requestId ?? null);
  },
  cancel(requestId: string): Promise<boolean> {
    return Native.cancel(requestId);
  },
};
