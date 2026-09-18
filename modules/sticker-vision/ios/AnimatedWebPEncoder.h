//
//  AnimatedWebPEncoder.h
//  StickerVision
//
//  Direct Google libwebp animation encoding and decoding interface.
//

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface AnimatedWebPFrame : NSObject

@property (nonatomic, strong) NSData *rgbaData;
@property (nonatomic, assign) NSInteger timestampMs;
@property (nonatomic, assign) NSInteger durationMs;

- (instancetype)initWithRGBAData:(NSData *)rgbaData
                     timestampMs:(NSInteger)timestampMs
                      durationMs:(NSInteger)durationMs;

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

/// Encode an array of frames to animated WebP with specific quality and libwebp settings.
+ (nullable NSData *)encodeFrames:(NSArray<AnimatedWebPFrame *> *)frames
                            width:(int)width
                           height:(int)height
                   endTimestampMs:(int)endTimestampMs
                          quality:(float)quality
                           method:(int)method
                             pass:(int)pass
                      threadLevel:(int)threadLevel
                            error:(NSError * _Nullable *)error;

/// Optimize quality across 0...100 (testing Q100 first, then 7-8 binary search steps and boundary sweep) to hit <= maxBytes.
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
                                                            error:(NSError * _Nullable *)error;

/// Calculate perceptual SSIM (Structural Similarity Index) between two 512x512 RGBA frames.
+ (float)calculateSSIMBetween:(NSData *)dataA
                          and:(NSData *)dataB
                        width:(int)width
                       height:(int)height;

@end

NS_ASSUME_NONNULL_END
