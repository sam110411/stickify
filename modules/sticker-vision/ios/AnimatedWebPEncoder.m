//
//  AnimatedWebPEncoder.m
//  StickerVision
//
//  Direct Google libwebp animation encoding and decoding implementation.
//

#import "AnimatedWebPEncoder.h"

#if __has_include(<webp/encode.h>)
#import <webp/encode.h>
#import <webp/mux.h>
#import <webp/demux.h>
#elif __has_include(<libwebp/encode.h>)
#import <libwebp/encode.h>
#import <libwebp/mux.h>
#import <libwebp/demux.h>
#elif __has_include("webp/encode.h")
#import "webp/encode.h"
#import "webp/mux.h"
#import "webp/demux.h"
#else
#import "encode.h"
#import "mux.h"
#import "demux.h"
#endif

@implementation AnimatedWebPFrame

- (instancetype)initWithRGBAData:(NSData *)rgbaData
                     timestampMs:(NSInteger)timestampMs {
    self = [super init];
    if (self) {
        _rgbaData = rgbaData;
        _timestampMs = timestampMs;
    }
    return self;
}

@end

@implementation AnimatedWebPEncodeResult
@end

@implementation AnimatedWebPEncoder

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
                            error:(NSError * _Nullable *)error {
    if (frames.count == 0 || width <= 0 || height <= 0) {
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:1
                                     userInfo:@{NSLocalizedDescriptionKey: @"Invalid frames or dimensions for WebP encoding"}];
        }
        return nil;
    }

    WebPAnimEncoderOptions anim_config;
    if (!WebPAnimEncoderOptionsInit(&anim_config)) {
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:2
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPAnimEncoderOptionsInit failed"}];
        }
        return nil;
    }

    anim_config.minimize_size = minimizeSize ? 1 : 0;
    anim_config.allow_mixed = 1;
    anim_config.verbose = 0;
    anim_config.anim_params.loop_count = 0;       // Infinite loop for stickers
    anim_config.anim_params.bgcolor = 0x00000000; // Transparent background

    WebPAnimEncoder *enc = WebPAnimEncoderNew(width, height, &anim_config);
    if (!enc) {
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:3
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPAnimEncoderNew failed to allocate encoder"}];
        }
        return nil;
    }

    WebPConfig config;
    if (!WebPConfigInit(&config)) {
        WebPAnimEncoderDelete(enc);
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:4
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPConfigInit failed"}];
        }
        return nil;
    }

    WebPPreset webpPreset = WEBP_PRESET_DEFAULT;
    switch (preset) {
        case AnimatedWebPPresetPicture: webpPreset = WEBP_PRESET_PICTURE; break;
        case AnimatedWebPPresetPhoto:   webpPreset = WEBP_PRESET_PHOTO; break;
        case AnimatedWebPPresetDrawing: webpPreset = WEBP_PRESET_DRAWING; break;
        case AnimatedWebPPresetIcon:    webpPreset = WEBP_PRESET_ICON; break;
        case AnimatedWebPPresetText:    webpPreset = WEBP_PRESET_TEXT; break;
        default:                        webpPreset = WEBP_PRESET_DEFAULT; break;
    }

    float clampedQuality = fminf(100.0f, fmaxf(0.0f, quality));
    if (!WebPConfigPreset(&config, webpPreset, clampedQuality)) {
        WebPAnimEncoderDelete(enc);
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:5
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPConfigPreset failed"}];
        }
        return nil;
    }

    config.method = method;                             // Compression effort (3 for search, 5 for final)
    config.pass = pass;                                 // RD-analysis passes (1)
    config.thread_level = threadLevel;                 // Multi-threaded encoding (1)
    config.use_sharp_yuv = sharpYUV ? 1 : 0;           // Sharp RGB->YUV conversion (0 for search, 1 for final)
    config.autofilter = 1;                              // Auto adjust filtering strength
    config.alpha_compression = 1;                       // Lossless alpha compression
    config.alpha_filtering = (method >= 5) ? 2 : 1;     // Fast alpha filtering for search, best for final
    config.alpha_quality = 100;                         // Full alpha fidelity

    if (!WebPValidateConfig(&config)) {
        WebPAnimEncoderDelete(enc);
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:6
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPValidateConfig failed - configuration parameters are invalid"}];
        }
        return nil;
    }

    const int expectedStride = width * 4;
    const NSUInteger expectedLength = (NSUInteger)expectedStride * (NSUInteger)height;

    for (AnimatedWebPFrame *frame in frames) {
        @autoreleasepool {
            if (frame.rgbaData.length < expectedLength) {
                WebPAnimEncoderDelete(enc);
                if (error) {
                    *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                                 code:7
                                             userInfo:@{NSLocalizedDescriptionKey: @"Frame buffer length is smaller than width*height*4"}];
                }
                return nil;
            }

            WebPPicture pic;
            if (!WebPPictureInit(&pic)) {
                WebPAnimEncoderDelete(enc);
                if (error) {
                    *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                                 code:8
                                             userInfo:@{NSLocalizedDescriptionKey: @"WebPPictureInit failed"}];
                }
                return nil;
            }

            pic.use_argb = 1;
            pic.width = width;
            pic.height = height;

            if (!WebPPictureImportRGBA(&pic, (const uint8_t *)frame.rgbaData.bytes, expectedStride)) {
                WebPPictureFree(&pic);
                WebPAnimEncoderDelete(enc);
                if (error) {
                    *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                                 code:9
                                             userInfo:@{NSLocalizedDescriptionKey: @"WebPPictureImportRGBA failed"}];
                }
                return nil;
            }

            if (!WebPAnimEncoderAdd(enc, &pic, (int)frame.timestampMs, &config)) {
                WebPPictureFree(&pic);
                WebPAnimEncoderDelete(enc);
                if (error) {
                    *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                                 code:10
                                             userInfo:@{NSLocalizedDescriptionKey: @"WebPAnimEncoderAdd failed to add frame"}];
                }
                return nil;
            }

            WebPPictureFree(&pic);
        }
    }

    // Terminating frame with NULL picture and exact total duration timestamp
    if (!WebPAnimEncoderAdd(enc, NULL, endTimestampMs, NULL)) {
        WebPAnimEncoderDelete(enc);
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:11
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPAnimEncoderAdd failed to terminate animation"}];
        }
        return nil;
    }

    WebPData webp_data;
    WebPDataInit(&webp_data);
    if (!WebPAnimEncoderAssemble(enc, &webp_data)) {
        WebPAnimEncoderDelete(enc);
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:12
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPAnimEncoderAssemble failed to assemble WebP binary"}];
        }
        return nil;
    }

    NSData *resultData = [NSData dataWithBytes:webp_data.bytes length:webp_data.size];
    WebPDataClear(&webp_data);
    WebPAnimEncoderDelete(enc);

    return resultData;
}

+ (nullable NSData *)encodeFrames:(NSArray<AnimatedWebPFrame *> *)frames
                            width:(int)width
                           height:(int)height
                   endTimestampMs:(int)endTimestampMs
                          quality:(float)quality
                           method:(int)method
                             pass:(int)pass
                           preset:(AnimatedWebPPreset)preset
                      threadLevel:(int)threadLevel
                            error:(NSError * _Nullable *)error {
    return [self encodeFrames:frames
                        width:width
                       height:height
               endTimestampMs:endTimestampMs
                      quality:quality
                       method:method
                         pass:pass
                       preset:preset
                 minimizeSize:NO
                     sharpYUV:YES
                  threadLevel:threadLevel
                        error:error];
}

+ (nullable NSData *)encodeFrames:(NSArray<AnimatedWebPFrame *> *)frames
                            width:(int)width
                           height:(int)height
                   endTimestampMs:(int)endTimestampMs
                          quality:(float)quality
                            error:(NSError * _Nullable *)error {
    return [self encodeFrames:frames
                        width:width
                       height:height
               endTimestampMs:endTimestampMs
                      quality:quality
                       method:5
                         pass:1
                       preset:AnimatedWebPPresetPicture
                 minimizeSize:NO
                     sharpYUV:YES
                  threadLevel:1
                        error:error];
}

+ (nullable AnimatedWebPEncodeResult *)searchBestQualityWithFrames:(NSArray<AnimatedWebPFrame *> *)frames
                                                             width:(int)width
                                                            height:(int)height
                                                    endTimestampMs:(int)endTimestampMs
                                                          maxBytes:(NSUInteger)maxBytes
                                                        minQuality:(float)minQuality
                                                            method:(int)method
                                                              pass:(int)pass
                                                            preset:(AnimatedWebPPreset)preset
                                                             error:(NSError * _Nullable *)error {
    if (frames.count == 0) {
        return nil;
    }

    // Step 1: Test Q100 first; if it fits, use it immediately
    NSData *q100Data = [self encodeFrames:frames
                                    width:width
                                   height:height
                           endTimestampMs:endTimestampMs
                                  quality:100.0f
                                   method:method
                                     pass:pass
                                   preset:preset
                              threadLevel:1
                                    error:error];
    if (q100Data && q100Data.length <= maxBytes) {
        AnimatedWebPEncodeResult *res = [[AnimatedWebPEncodeResult alloc] init];
        res.data = q100Data;
        res.quality = 100.0f;
        res.size = q100Data.length;
        res.frameCount = frames.count;
        res.iterations = 1;
        return res;
    }

    // Step 2: Binary search from minQuality...100
    float low = fmaxf(0.0f, minQuality);
    float high = 100.0f;
    NSData *bestData = nil;
    float bestQuality = low;
    int totalIterations = 1;

    for (int iter = 0; iter < 7; iter++) {
        float mid = (low + high) / 2.0f;
        totalIterations++;

        NSData *midData = [self encodeFrames:frames
                                       width:width
                                      height:height
                              endTimestampMs:endTimestampMs
                                     quality:mid
                                      method:method
                                        pass:pass
                                      preset:preset
                                 threadLevel:1
                                       error:nil];
        if (!midData) {
            break;
        }

        if (midData.length <= maxBytes) {
            bestData = midData;
            bestQuality = mid;
            low = mid; // Fits within budget; push for higher quality
        } else {
            high = mid; // Exceeds budget; decrease quality
        }
    }

    // Step 3: Local boundary sweep around the discovered upper threshold
    if (bestData != nil && bestQuality < 99.0f) {
        float sweepStep = (high - bestQuality) * 0.5f;
        if (sweepStep >= 0.3f) {
            float sweepQ = bestQuality + sweepStep;
            totalIterations++;
            NSData *sweepData = [self encodeFrames:frames
                                             width:width
                                            height:height
                                    endTimestampMs:endTimestampMs
                                           quality:sweepQ
                                            method:method
                                              pass:pass
                                            preset:preset
                                       threadLevel:1
                                             error:nil];
            if (sweepData && sweepData.length <= maxBytes) {
                bestData = sweepData;
                bestQuality = sweepQ;
            }
        }
    }

    if (!bestData) {
        return nil;
    }

    AnimatedWebPEncodeResult *res = [[AnimatedWebPEncodeResult alloc] init];
    res.data = bestData;
    res.quality = bestQuality;
    res.size = bestData.length;
    res.frameCount = frames.count;
    res.iterations = totalIterations;
    return res;
}

+ (nullable AnimatedWebPEncodeResult *)searchBestQualityWithFrames:(NSArray<AnimatedWebPFrame *> *)frames
                                                             width:(int)width
                                                            height:(int)height
                                                    endTimestampMs:(int)endTimestampMs
                                                          maxBytes:(NSUInteger)maxBytes
                                                        minQuality:(float)minQuality
                                                             error:(NSError * _Nullable *)error {
    return [self searchBestQualityWithFrames:frames
                                       width:width
                                      height:height
                              endTimestampMs:endTimestampMs
                                    maxBytes:maxBytes
                                  minQuality:minQuality
                                      method:5
                                        pass:1
                                      preset:AnimatedWebPPresetPicture
                                       error:error];
}

+ (nullable AnimatedWebPEncodeResult *)searchBestQualityWithFrames:(NSArray<AnimatedWebPFrame *> *)frames
                                                             width:(int)width
                                                            height:(int)height
                                                    endTimestampMs:(int)endTimestampMs
                                                          maxBytes:(NSUInteger)maxBytes
                                                             error:(NSError * _Nullable *)error {
    return [self searchBestQualityWithFrames:frames
                                       width:width
                                      height:height
                              endTimestampMs:endTimestampMs
                                    maxBytes:maxBytes
                                  minQuality:0.0f
                                      method:5
                                        pass:1
                                      preset:AnimatedWebPPresetPicture
                                       error:error];
}

+ (nullable NSArray<AnimatedWebPFrame *> *)decodeAnimatedWebPData:(NSData *)webpData
                                                            width:(int * _Nullable)outWidth
                                                           height:(int * _Nullable)outHeight
                                                   totalDurationMs:(int * _Nullable)outTotalDurationMs
                                                            error:(NSError * _Nullable *)error {
    if (webpData.length == 0) {
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:20
                                     userInfo:@{NSLocalizedDescriptionKey: @"Empty WebP data provided"}];
        }
        return nil;
    }

    WebPData webp_data;
    webp_data.bytes = (const uint8_t *)webpData.bytes;
    webp_data.size = webpData.length;

    WebPAnimDecoderOptions dec_options;
    if (!WebPAnimDecoderOptionsInit(&dec_options)) {
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:21
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPAnimDecoderOptionsInit failed"}];
        }
        return nil;
    }
    dec_options.color_mode = MODE_RGBA;

    WebPAnimDecoder *dec = WebPAnimDecoderNew(&webp_data, &dec_options);
    if (!dec) {
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:22
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPAnimDecoderNew failed"}];
        }
        return nil;
    }

    WebPAnimInfo anim_info;
    if (!WebPAnimDecoderGetInfo(dec, &anim_info)) {
        WebPAnimDecoderDelete(dec);
        if (error) {
            *error = [NSError errorWithDomain:@"AnimatedWebPEncoder"
                                         code:23
                                     userInfo:@{NSLocalizedDescriptionKey: @"WebPAnimDecoderGetInfo failed"}];
        }
        return nil;
    }

    if (outWidth) *outWidth = anim_info.canvas_width;
    if (outHeight) *outHeight = anim_info.canvas_height;

    NSMutableArray<AnimatedWebPFrame *> *frames = [NSMutableArray arrayWithCapacity:anim_info.frame_count];
    int prev_returned_timestamp = 0;
    int accumulated_start_timestamp = 0;
    const NSUInteger frameBytes = (NSUInteger)anim_info.canvas_width * (NSUInteger)anim_info.canvas_height * 4;

    while (WebPAnimDecoderHasMoreFrames(dec)) {
        uint8_t *buf = NULL;
        int returned_timestamp = 0;
        if (!WebPAnimDecoderGetNext(dec, &buf, &returned_timestamp)) {
            break;
        }

        // Reconstruct frame duration: returnedTimestamp - previousReturnedTimestamp
        int duration = returned_timestamp - prev_returned_timestamp;
        if (duration <= 0) {
            duration = 40; // 25 FPS fallback
        }
        prev_returned_timestamp = returned_timestamp;

        NSData *frameData = [NSData dataWithBytes:buf length:frameBytes];
        AnimatedWebPFrame *frame = [[AnimatedWebPFrame alloc] initWithRGBAData:frameData
                                                                   timestampMs:accumulated_start_timestamp];
        [frames addObject:frame];
        accumulated_start_timestamp += duration;
    }

    if (outTotalDurationMs) {
        *outTotalDurationMs = accumulated_start_timestamp;
    }

    WebPAnimDecoderDelete(dec);
    return frames;
}

+ (float)calculateSSIMBetween:(NSData *)dataA
                          and:(NSData *)dataB
                        width:(int)width
                       height:(int)height {
    if (width <= 0 || height <= 0 || dataA.length != dataB.length) {
        return 0.0f;
    }

    const NSUInteger totalPixels = (NSUInteger)width * (NSUInteger)height;
    if (dataA.length < totalPixels * 4) {
        return 0.0f;
    }

    const uint8_t *ptrA = (const uint8_t *)dataA.bytes;
    const uint8_t *ptrB = (const uint8_t *)dataB.bytes;

    double sumA = 0.0;
    double sumB = 0.0;

    // Convert RGBA to luminance Y = 0.299R + 0.587G + 0.114B
    for (NSUInteger i = 0; i < totalPixels; i++) {
        NSUInteger offset = i * 4;
        double yA = 0.299 * ptrA[offset] + 0.587 * ptrA[offset + 1] + 0.114 * ptrA[offset + 2];
        double yB = 0.299 * ptrB[offset] + 0.587 * ptrB[offset + 1] + 0.114 * ptrB[offset + 2];
        sumA += yA;
        sumB += yB;
    }

    double meanA = sumA / (double)totalPixels;
    double meanB = sumB / (double)totalPixels;

    double varA = 0.0;
    double varB = 0.0;
    double covAB = 0.0;

    for (NSUInteger i = 0; i < totalPixels; i++) {
        NSUInteger offset = i * 4;
        double yA = 0.299 * ptrA[offset] + 0.587 * ptrA[offset + 1] + 0.114 * ptrA[offset + 2];
        double yB = 0.299 * ptrB[offset] + 0.587 * ptrB[offset + 1] + 0.114 * ptrB[offset + 2];
        double diffA = yA - meanA;
        double diffB = yB - meanB;
        varA += diffA * diffA;
        varB += diffB * diffB;
        covAB += diffA * diffB;
    }

    varA /= (double)(totalPixels - 1);
    varB /= (double)(totalPixels - 1);
    covAB /= (double)(totalPixels - 1);

    const double c1 = 6.5025;   // (0.01 * 255)^2
    const double c2 = 58.5225;  // (0.03 * 255)^2

    double numerator = (2.0 * meanA * meanB + c1) * (2.0 * covAB + c2);
    double denominator = (meanA * meanA + meanB * meanB + c1) * (varA + varB + c2);

    if (denominator <= 0.0) {
        return 0.0f;
    }

    double ssim = numerator / denominator;
    return (float)fmin(1.0, fmax(0.0, ssim));
}

@end
