export type VisionErrorCode =
  | 'UNSUPPORTED_OS'
  | 'INVALID_INPUT'
  | 'DECODE_FAILED'
  | 'NO_SUBJECT_FOUND'
  | 'ENCODE_FAILED'
  | 'CANCELED';

export const VISION_ERROR_CODES: VisionErrorCode[] = [
  'UNSUPPORTED_OS',
  'INVALID_INPUT',
  'DECODE_FAILED',
  'NO_SUBJECT_FOUND',
  'ENCODE_FAILED',
  'CANCELED',
];

/** Extracts our machine-readable code from a native error message. */
export function parseVisionErrorCode(message: string): VisionErrorCode | null {
  for (const code of VISION_ERROR_CODES) {
    if (message.includes(code)) {
      return code;
    }
  }
  return null;
}

/** Normalizes thrown values from the native bridge into message strings. */
export function extractNativeMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}
