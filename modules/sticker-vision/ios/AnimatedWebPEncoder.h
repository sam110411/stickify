//
//  AnimatedWebPEncoder.h
//  StickerVision
//
//  Direct Google libwebp animation encoding and decoding interface.
//

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef NS_ENUM(NSInteger, AnimatedWebPPreset) {
    AnimatedWebPPresetDefault = 0,
    AnimatedWebPPresetPicture = 1,
    AnimatedWebPPresetPhoto = 2,
    AnimatedWebPPresetDrawing = 3,
    AnimatedWebPPresetIcon = 4,
    AnimatedWebPPresetText = 5
};

@interface AnimatedWebPFrame : NSObject

@property (nonatomic, strong) NSData *rgbaData;
@property (nonatomic, assign) NSInteger timestampMs;

- (instancetype)initWithRGBAData:(NSData *)rgbaData
                     timestampMs:(NSInteger)timestampMs;

@end

@interface AnimatedWebPEncodeResult : NSObject

@property (nonatomic, strong) NSData *data;
@property (nonatomic, assign) float quality;
@property (nonatomic, assign) NSUInteger size;
@property (nonatomic, assign) NSUInteger frameCount;
@property (nonatomic, assign) NSInteger iterations;
@property (nonatomic, assign) float ssimScore;

@end

@interface AnimatedWebPEncoder : NSObject

/// Encode an array of frames to animated WebP with specific quality, method, pass, preset, minimizeSize, sharpYUV and thread settings.
+ (nullable NSData *)encodeFrames:(NSArray<AnimatedWebPFrame *> *)frames
                            width:(int)width
                           height:(int)height
                   endTimestampMs:(int)endTimestampMs
                          quality:(float)quality
                           method:(int)method
                             pass:(int)pass
                           preset:(AnimatedWebPPreset)preset
                     minimizeSize:(BOOL)minimizeSize
                         sharpYUV:(BOOL)sharpYUV
                      threadLevel:(int)threadLevel
                            error:(NSError * _Nullable *)error
NS_SWIFT_NAME(encode(_:width:height:endTimestampMs:quality:method:pass:preset:minimizeSize:sharpYUV:threadLevel:));

/// Encode an array of frames to animated WebP with specific quality, method, pass, preset and thread settings (defaults minimizeSize=NO, sharpYUV=YES).
+ (nullable NSData *)encodeFrames:(NSArray<AnimatedWebPFrame *> *)frames
                            width:(int)width
                           height:(int)height
                   endTimestampMs:(int)endTimestampMs
                          quality:(float)quality
                           method:(int)method
                             pass:(int)pass
                           preset:(AnimatedWebPPreset)preset
                      threadLevel:(int)threadLevel
                            error:(NSError * _Nullable *)error
NS_SWIFT_NAME(encode(_:width:height:endTimestampMs:quality:method:pass:preset:threadLevel:));

/// Convenience encodeFrames with default method=5, pass=1, preset=AnimatedWebPPresetPicture, minimizeSize=NO, sharpYUV=YES, threadLevel=1.
+ (nullable NSData *)encodeFrames:(NSArray<AnimatedWebPFrame *> *)frames
                            width:(int)width
                           height:(int)height
                   endTimestampMs:(int)endTimestampMs
                          quality:(float)quality
                            error:(NSError * _Nullable *)error;

/// Optimize quality across minQuality...100 (testing Q100 first, then binary search steps and boundary sweep) to hit <= maxBytes.
+ (nullable AnimatedWebPEncodeResult *)searchBestQualityWithFrames:(NSArray<AnimatedWebPFrame *> *)frames
                                                             width:(int)width
                                                            height:(int)height
                                                    endTimestampMs:(int)endTimestampMs
                                                          maxBytes:(NSUInteger)maxBytes
                                                        minQuality:(float)minQuality
                                                            method:(int)method
                                                              pass:(int)pass
                                                            preset:(AnimatedWebPPreset)preset
                                                             error:(NSError * _Nullable *)error;

/// Convenience searchBestQualityWithFrames using default method=5, pass=1, preset=AnimatedWebPPresetPicture.
+ (nullable AnimatedWebPEncodeResult *)searchBestQualityWithFrames:(NSArray<AnimatedWebPFrame *> *)frames
                                                             width:(int)width
                                                            height:(int)height
                                                    endTimestampMs:(int)endTimestampMs
                                                          maxBytes:(NSUInteger)maxBytes
                                                        minQuality:(float)minQuality
                                                             error:(NSError * _Nullable *)error;

/// Legacy compatibility convenience method (minQuality = 0.0)
+ (nullable AnimatedWebPEncodeResult *)searchBestQualityWithFrames:(NSArray<AnimatedWebPFrame *> *)frames
                                                             width:(int)width
                                                            height:(int)height
                                                    endTimestampMs:(int)endTimestampMs
                                                          maxBytes:(NSUInteger)maxBytes
                                                             error:(NSError * _Nullable *)error;

/// Decode an existing animated WebP data into frames with exact duration reconstruction.
+ (nullable NSArray<AnimatedWebPFrame *> *)decodeAnimatedWebPData:(NSData *)webpData
                                                            width:(int * _Nullable)outWidth
                                                           height:(int * _Nullable)outHeight
                                                   totalDurationMs:(int * _Nullable)outTotalDurationMs
                                                            error:(NSError * _Nullable *)error;

/// Diagnostic calculation of luminance similarity between two 512x512 RGBA frames.
+ (float)calculateSSIMBetween:(NSData *)dataA
                          and:(NSData *)dataB
                        width:(int)width
                       height:(int)height;

@end

NS_ASSUME_NONNULL_END
