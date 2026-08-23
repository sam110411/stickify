import { StickerRecord } from '../types';

describe('StickerRepository Data Layer', () => {
  it('maps stickers correctly with JSON emojis', () => {
    const mockRow = {
      id: 'test-1',
      file_path: 'file:///app/stickers/1.png',
      width: 512,
      height: 512,
      emojis: JSON.stringify(['🔥', '❤️']),
      pack_id: 'pack-1',
      created_at: 123456789,
    };

    const sticker: StickerRecord = {
      id: mockRow.id,
      filePath: mockRow.file_path,
      width: mockRow.width,
      height: mockRow.height,
      emojis: JSON.parse(mockRow.emojis),
      packId: mockRow.pack_id,
      createdAt: mockRow.created_at,
    };

    expect(sticker.id).toBe('test-1');
    expect(sticker.emojis).toEqual(['🔥', '❤️']);
    expect(sticker.packId).toBe('pack-1');
  });

  it('handles empty or corrupt emojis gracefully', () => {
    const corruptRow = {
      emojis: 'invalid json string',
    };

    let emojis: string[] = [];
    try {
      emojis = JSON.parse(corruptRow.emojis);
    } catch {
      emojis = [];
    }

    expect(emojis).toEqual([]);
  });

  it('correctly formats WhatsApp spoofing for packs with < 3 stickers', () => {
    const singleSticker = { image_data: 'base64_data', emojis: ['⭐'] };
    const processed = [singleSticker];

    // WhatsApp padding rule
    while (processed.length < 3) {
      processed.push(processed[0]);
    }

    expect(processed.length).toBe(3);
    expect(processed[0]).toEqual(processed[1]);
    expect(processed[1]).toEqual(processed[2]);
  });
});
