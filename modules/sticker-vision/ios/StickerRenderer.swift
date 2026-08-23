import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import ImageIO

import ExpoModulesCore

struct RenderStickerOptions: Record {
  @Field var uri: String = ""
  @Field var size: Double = 1024
  @Field var translationX: Double = 0
  @Field var translationYDown: Double = 0
  @Field var scale: Double = 1
  @Field var rotationRadians: Double = 0
  @Field var outlineWidth: Double = 0
  @Field var outlineColorHex: String = "#ffffff"
  @Field var glowRadius: Double = 0
  @Field var glowColorHex: String = "#ffffff"
  @Field var glowOpacity: Double = 0
  @Field var shadowOpacity: Double = 0
  @Field var shadowBlur: Double = 0
}

extension StickerVisionModule {
  static let renderMinSize: CGFloat = 256
  static let renderMaxSize: CGFloat = 2048
  static let renderCanvasPadding: CGFloat = 0.04

  func performRender(options: RenderStickerOptions) throws -> [String: Any] {
    guard !options.uri.isEmpty else {
      throw StickerVisionError.invalidInput
    }
    guard options.scale.isFinite, options.scale > 0 else {
      throw StickerVisionError.invalidInput
    }

    let canvasSide = min(
      max(CGFloat(options.size), Self.renderMinSize),
      Self.renderMaxSize
    )

    let sourceURL = try resolveURL(options.uri)
    let (cgImage, exifOrientation) = try loadDownscaledImage(
      url: sourceURL,
      maxDimension: StickerVisionModule.maxDimensionLimit
    )

    let image = CIImage(cgImage: cgImage)
      .oriented(CGImagePropertyOrientation(rawValue: exifOrientation) ?? .up)

    let extent = image.extent
    guard extent.width > 0 && extent.height > 0 else {
      throw StickerVisionError.decodeFailed
    }

    let fitScale = min(canvasSide / extent.width, canvasSide / extent.height)
    let totalScale = fitScale * CGFloat(options.scale)

    var transform = CGAffineTransform.identity
    transform = transform.translatedBy(
      x: canvasSide / 2 + CGFloat(options.translationX) * canvasSide,
      y: canvasSide / 2 - CGFloat(options.translationYDown) * canvasSide
    )
    transform = transform.rotated(by: -CGFloat(options.rotationRadians))
    transform = transform.scaledBy(x: totalScale, y: totalScale)
    transform = transform.translatedBy(
      x: -extent.midX,
      y: -extent.midY
    )

    let placed = image.transformed(by: transform)
    let canvasRect = CGRect(x: 0, y: 0, width: canvasSide, height: canvasSide)

    var composite = placed

    if options.outlineWidth > 0 {
      let radius = canvasSide * CGFloat(options.outlineWidth) / 2
      let silhouette = placed.applyingFilter("CIColorMatrix", parameters: [
        "inputRVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputGVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputBVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
        "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 0),
      ])
      let dilated = silhouette.applyingFilter("CIMorphologyMaximum", parameters: [
        "inputRadius": radius
      ])
      if let color = Self.ciColor(fromHex: options.outlineColorHex) {
        let colorImage = CIImage(color: color)
        let filter = CIFilter.blendWithAlphaMask()
        filter.inputImage = colorImage
        filter.maskImage = dilated
        filter.backgroundImage = CIImage(color: CIColor.clear)
        if let outline = filter.outputImage {
          composite = placed.composited(over: outline)
        }
      }
    }

    if options.glowRadius > 0, let glowColor = Self.ciColor(fromHex: options.glowColorHex) {
      let glowRadiusPx = canvasSide * CGFloat(options.glowRadius)
      let clampedGlowOpacity = min(max(CGFloat(options.glowOpacity), 0), 1)
      let glowSilhouette = placed.applyingFilter("CIColorMatrix", parameters: [
        "inputRVector": CIVector(x: 0, y: 0, z: 0, w: glowColor.red),
        "inputGVector": CIVector(x: 0, y: 0, z: 0, w: glowColor.green),
        "inputBVector": CIVector(x: 0, y: 0, z: 0, w: glowColor.blue),
        "inputAVector": CIVector(x: 0, y: 0, z: 0, w: glowColor.alpha * clampedGlowOpacity),
        "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 0),
      ])
      let blurredGlow = glowSilhouette.applyingGaussianBlur(sigma: Double(glowRadiusPx))
      composite = composite.composited(over: blurredGlow)
    }

    if options.shadowOpacity > 0 {
      let blurRadius = canvasSide * CGFloat(options.shadowBlur)
      let clampedOpacity = min(max(CGFloat(options.shadowOpacity), 0), 1)
      let shadowSilhouette = composite.applyingFilter("CIColorMatrix", parameters: [
        "inputRVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputGVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputBVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputAVector": CIVector(x: 0, y: 0, z: 0, w: clampedOpacity),
        "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 0),
      ])
      let blurred: CIImage
      if blurRadius > 0 {
        blurred = shadowSilhouette.applyingGaussianBlur(sigma: Double(blurRadius))
      } else {
        blurred = shadowSilhouette
      }
      let offset = CGAffineTransform(
        translationX: 0,
        y: -canvasSide * CGFloat(options.shadowBlur) * 0.5
      )
      let offsetShadow = blurred.transformed(by: offset)
      composite = composite.composited(over: offsetShadow)
    }

    let transparentCanvas = CIImage(color: CIColor.clear).cropped(to: canvasRect)
    let output = composite.composited(over: transparentCanvas).cropped(to: canvasRect)
    let outputURL = try StickerVisionModule.makeRenderOutputURL()
    do {
      try ciContext.writePNGRepresentation(
        of: output,
        to: outputURL,
        format: .RGBA8,
        colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
        options: [:]
      )
    } catch {
      throw StickerVisionError.encodeFailed
    }

    return [
      "uri": outputURL.absoluteString,
      "width": Int(output.extent.width),
      "height": Int(output.extent.height)
    ]
  }

  static func makeRenderOutputURL() throws -> URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let dir = caches.appendingPathComponent("stickify-stickers", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("sticker-\(UUID().uuidString).png")
  }

  static func ciColor(fromHex hex: String) -> CIColor? {
    var cleaned = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    if cleaned.hasPrefix("#") {
      cleaned.removeFirst()
    }
    guard cleaned.count == 6 || cleaned.count == 8,
          let value = UInt64(cleaned, radix: 16) else {
      return nil
    }

    let r: CGFloat
    let g: CGFloat
    let b: CGFloat
    let a: CGFloat
    if cleaned.count == 6 {
      r = CGFloat((value >> 16) & 0xFF) / 255
      g = CGFloat((value >> 8) & 0xFF) / 255
      b = CGFloat(value & 0xFF) / 255
      a = 1
    } else {
      r = CGFloat((value >> 24) & 0xFF) / 255
      g = CGFloat((value >> 16) & 0xFF) / 255
      b = CGFloat((value >> 8) & 0xFF) / 255
      a = CGFloat(value & 0xFF) / 255
    }
    return CIColor(red: r, green: g, blue: b, alpha: a)
  }
}
