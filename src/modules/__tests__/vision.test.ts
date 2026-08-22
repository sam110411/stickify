import { VISION_ERROR_CODES, parseVisionErrorCode, extractNativeMessage } from '../vision-errors';

describe('parseVisionErrorCode', () => {
  it.each(VISION_ERROR_CODES)('detects %s', (code) => {
    expect(parseVisionErrorCode(`StickerVision error: ${code} happened`)).toBe(code);
  });

  it('returns null for foreign errors', () => {
    expect(parseVisionErrorCode('Network request failed')).toBeNull();
    expect(parseVisionErrorCode('')).toBeNull();
  });
});

describe('extractNativeMessage', () => {
  it('reads Error.message', () => {
    expect(extractNativeMessage(new Error('NO_SUBJECT_FOUND'))).toBe('NO_SUBJECT_FOUND');
  });

  it('reads message property from plain objects', () => {
    expect(extractNativeMessage({ message: 'DECODE_FAILED' })).toBe('DECODE_FAILED');
  });

  it('stringifies anything else', () => {
    expect(extractNativeMessage(42)).toBe('42');
    expect(extractNativeMessage(null)).toBe('null');
  });
});
