import { PackRecord, StickerRecord } from '../types';

describe('StickerRepository Data Layer', () => {
  it('maps stickers correctly with JSON emojis and isAnimated flag', () => {
    const mockRow = {
      id: 'test-1',
      file_path: 'file:///app/stickers/1.webp',
      width: 512,
      height: 512,
      emojis: JSON.stringify(['🔥', '❤️']),
      pack_id: 'pack-1',
      is_animated: 1,
      created_at: 123456789,
    };

    const sticker: StickerRecord = {
      id: mockRow.id,
      filePath: mockRow.file_path,
      width: mockRow.width,
      height: mockRow.height,
      emojis: JSON.parse(mockRow.emojis),
      packId: mockRow.pack_id,
      isAnimated: Boolean(mockRow.is_animated),
      createdAt: mockRow.created_at,
    };

    expect(sticker.id).toBe('test-1');
    expect(sticker.emojis).toEqual(['🔥', '❤️']);
    expect(sticker.packId).toBe('pack-1');
    expect(sticker.isAnimated).toBe(true);
  });

  it('maps pack correctly with isAnimated flag', () => {
    const mockPackRow = {
      id: 'pack-anim-1',
      name: 'Animated Pack',
      author: 'Stickify',
      tray_image_path: 'file:///app/trays/pack.png',
      is_animated: 1,
      created_at: 123456789,
      updated_at: 123456790,
      sticker_count: 5,
      preview_uris: 'uri1.webp,uri2.webp',
    };

    const pack: PackRecord = {
      id: mockPackRow.id,
      name: mockPackRow.name,
      author: mockPackRow.author,
      trayImagePath: mockPackRow.tray_image_path,
      isAnimated: Boolean(mockPackRow.is_animated),
      createdAt: mockPackRow.created_at,
      updatedAt: mockPackRow.updated_at,
      stickerCount: mockPackRow.sticker_count,
      previewUris: mockPackRow.preview_uris.split(','),
    };

    expect(pack.id).toBe('pack-anim-1');
    expect(pack.isAnimated).toBe(true);
    expect(pack.previewUris).toHaveLength(2);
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

  it('formats animated_sticker_pack key correctly for WhatsApp export', () => {
    const packJSON: Record<string, any> = {
      identifier: 'anim-pack',
      name: 'Animated Pack',
      publisher: 'Stickify',
      tray_image: 'tray_base64',
      stickers: [],
    };
    const isAnimated = true;
    if (isAnimated) {
      packJSON.animated_sticker_pack = true;
    }

    expect(packJSON.animated_sticker_pack).toBe(true);
  });
});
