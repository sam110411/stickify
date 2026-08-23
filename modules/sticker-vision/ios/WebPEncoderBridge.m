#import "WebPEncoderBridge.h"
#import <ImageIO/ImageIO.h>
#import <webp/encode.h>

@implementation WebPEncoderBridge

+ (nullable NSData *)encodeCGImage:(CGImageRef)image
                           quality:(float)quality
                       targetWidth:(int)targetW
                      targetHeight:(int)targetH {
  if (!image || targetW <= 0 || targetH <= 0) {
    return nil;
  }

  CGColorSpaceRef colorSpace = CGColorSpaceCreateDeviceRGB();
  size_t bytesPerRow = targetW * 4;
  void *rawData = calloc(targetH, bytesPerRow);
  if (!rawData) {
    CGColorSpaceRelease(colorSpace);
    return nil;
  }

  CGContextRef ctx = CGBitmapContextCreate(
    rawData,
    targetW,
    targetH,
    8,
    bytesPerRow,
    colorSpace,
    kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big
  );
  CGColorSpaceRelease(colorSpace);

  if (!ctx) {
    free(rawData);
    return nil;
  }

  CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
  CGContextDrawImage(ctx, CGRectMake(0, 0, targetW, targetH), image);
  CGContextRelease(ctx);

  uint8_t *output = NULL;
  size_t outputSize = WebPEncodeRGBA(
    (const uint8_t *)rawData,
    (int)targetW,
    (int)targetH,
    (int)bytesPerRow,
    quality,
    &output
  );
  free(rawData);

  if (outputSize == 0 || !output) {
    return nil;
  }

  NSData *data = [NSData dataWithBytes:output length:outputSize];
  WebPFree(output);
  return data;
}

+ (nullable NSData *)encodeTrayPNG:(CGImageRef)image {
  if (!image) {
    return nil;
  }

  int targetW = 96;
  int targetH = 96;
  CGColorSpaceRef colorSpace = CGColorSpaceCreateDeviceRGB();
  CGContextRef ctx = CGBitmapContextCreate(
    NULL,
    targetW,
    targetH,
    8,
    targetW * 4,
    colorSpace,
    kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big
  );
  CGColorSpaceRelease(colorSpace);

  if (!ctx) {
    return nil;
  }

  CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
  CGContextDrawImage(ctx, CGRectMake(0, 0, targetW, targetH), image);
  CGImageRef scaled = CGBitmapContextCreateImage(ctx);
  CGContextRelease(ctx);

  if (!scaled) {
    return nil;
  }

  NSMutableData *data = [NSMutableData data];
  CGImageDestinationRef dest = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)data, (CFStringRef)@"public.png", 1, NULL);
  if (!dest) {
    CGImageRelease(scaled);
    return nil;
  }

  CGImageDestinationAddImage(dest, scaled, NULL);
  BOOL success = CGImageDestinationFinalize(dest);
  CFRelease(dest);
  CGImageRelease(scaled);

  return success ? data : nil;
}

@end
