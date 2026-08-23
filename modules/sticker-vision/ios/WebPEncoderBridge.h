#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>

NS_ASSUME_NONNULL_BEGIN

@interface WebPEncoderBridge : NSObject

+ (nullable NSData *)encodeCGImage:(CGImageRef)image
                           quality:(float)quality
                       targetWidth:(int)width
                      targetHeight:(int)height;

+ (nullable NSData *)encodeTrayPNG:(CGImageRef)image;

@end

NS_ASSUME_NONNULL_END
