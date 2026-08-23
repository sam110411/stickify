#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>

NS_ASSUME_NONNULL_BEGIN

@interface WebPEncoderBridge : NSObject

+ (nullable NSData *)encodeCGImage:(CGImageRef)image
                           quality:(float)quality
                       targetWidth:(int)width
                      targetHeight:(int)height NS_SWIFT_NAME(encode(image:quality:targetWidth:targetHeight:));

+ (nullable NSData *)encodeTrayPNG:(CGImageRef)image NS_SWIFT_NAME(encodeTrayPNG(image:));

@end

NS_ASSUME_NONNULL_END
