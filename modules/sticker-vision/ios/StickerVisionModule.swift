import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import ImageIO
import os
import Photos
import Vision

import ExpoModulesCore

enum StickerVisionError: String, LocalizedError {
  case unsupportedOS = "UNSUPPORTED_OS"
  case invalidInput = "INVALID_INPUT"
  case decodeFailed = "DECODE_FAILED"
  case noSubjectFound = "NO_SUBJECT_FOUND"
  case encodeFailed = "ENCODE_FAILED"
  case canceled = "CANCELED"

  var errorDescription: String? { rawValue }
}

public final class RequestRegistry: @unchecked Sendable {
  private let lock = OSAllocatedUnfairLock<[String: VNRequest]>(initialState: [:])

  public func register(_ request: VNRequest, id: String) {
    lock.withLock { $0[id] = request }
  }

  public func cancel(_ id: String) -> Bool {
    guard let request = lock.withLock({ $0[id] }) else { return false }
    request.cancel()
    lock.withLock { _ = $0.removeValue(forKey: id) }
    return true
  }

  public func unregister(_ id: String) {
    lock.withLock { _ = $0.removeValue(forKey: id) }
  }
}

public class StickerVisionModule: Module {
  static let maxDimensionLimit: CGFloat = 4096
  static let defaultMaxDimension: CGFloat = 2048

  private let registry = RequestRegistry()
  let workerQueue = DispatchQueue(label: "app.stickify.vision", qos: .userInitiated)
  lazy var ciContext = CIContext(options: [.cacheIntermediates: false])

  public func definition() -> ModuleDefinition {
    Name("StickerVision")

    AsyncFunction("removeBackground") { (uri: String, maxDimension: Double?, requestId: String?) -> [String: Any] in
      let effectiveRequestId = requestId ?? UUID().uuidString
      return try await withCheckedThrowingContinuation { continuation in
        workerQueue.async { [weak self] in
          guard let self else {
            continuation.resume(throwing: StickerVisionError.decodeFailed)
            return
          }
          do {
            let result = try self.process(
              uri: uri,
              maxDimension: Self.clampDimension(maxDimension),
              requestId: effectiveRequestId
            )
            continuation.resume(returning: result)
          } catch {
            self.registry.unregister(effectiveRequestId)
            continuation.resume(throwing: error)
          }
        }
      }
    }

    AsyncFunction("cancel") { (requestId: String) -> Bool in
      registry.cancel(requestId)
    }

    AsyncFunction("renderSticker") { (options: RenderStickerOptions) -> [String: Any] in
      try await withCheckedThrowingContinuation { continuation in
        workerQueue.async { [weak self] in
          guard let self else {
            continuation.resume(throwing: StickerVisionError.encodeFailed)
            return
          }
          do {
            let result = try self.performRender(options: options)
            continuation.resume(returning: result)
          } catch {
            continuation.resume(throwing: error)
          }
        }
      }
    }

    AsyncFunction("cropImage") { (uri: String, x: Double, y: Double, width: Double, height: Double) -> [String: Any] in
      try await withCheckedThrowingContinuation { continuation in
        workerQueue.async { [weak self] in
          guard let self else {
            continuation.resume(throwing: StickerVisionError.encodeFailed)
            return
          }
          do {
            let result = try self.performCrop(uri: uri, x: x, y: y, width: width, height: height)
            continuation.resume(returning: result)
          } catch {
            continuation.resume(throwing: error)
          }
        }
      }
    }

    AsyncFunction("exportToWhatsApp") { (options: WhatsAppExportOptions) -> Bool in
      try await withCheckedThrowingContinuation { continuation in
        workerQueue.async { [weak self] in
          guard let self else {
            continuation.resume(throwing: StickerVisionError.encodeFailed)
            return
          }
          do {
            let result = try self.performWhatsAppExport(options: options)
            continuation.resume(returning: result)
          } catch {
            continuation.resume(throwing: error)
          }
        }
      }
    }
  }

  func performCrop(uri: String, x: Double, y: Double, width: Double, height: Double) throws -> [String: Any] {
    let sourceURL = try resolveURL(uri)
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

    let clampX = min(max(CGFloat(x), 0), 1)
    let clampY = min(max(CGFloat(y), 0), 1)
    let clampW = min(max(CGFloat(width), 0.01), 1 - clampX)
    let clampH = min(max(CGFloat(height), 0.01), 1 - clampY)

    let pixelX = extent.origin.x + clampX * extent.width
    let pixelY = extent.origin.y + (1 - clampY - clampH) * extent.height
    let pixelW = clampW * extent.width
    let pixelH = clampH * extent.height

    let cropRect = CGRect(x: pixelX, y: pixelY, width: pixelW, height: pixelH)
    let cropped = image.cropped(to: cropRect)
      .transformed(by: CGAffineTransform(translationX: -cropRect.origin.x, y: -cropRect.origin.y))

    let outputURL = try Self.makeCropOutputURL()
    do {
      try ciContext.writePNGRepresentation(
        of: cropped,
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
      "width": Int(pixelW),
      "height": Int(pixelH),
    ]
  }

  static func makeCropOutputURL() throws -> URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let dir = caches.appendingPathComponent("stickify-crops", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("crop-\(UUID().uuidString).png")
  }

  static func clampDimension(_ value: Double?) -> CGFloat {
    guard let value, value.isFinite, value > 0 else {
      return defaultMaxDimension
    }
    return min(CGFloat(value), maxDimensionLimit)
  }

  private func process(uri: String, maxDimension: CGFloat, requestId: String) throws -> [String: Any] {
    guard #available(iOS 17.0, *) else {
      throw StickerVisionError.unsupportedOS
    }

    let inputURL = try resolveURL(uri)
    let (cgImage, exifOrientation) = try loadDownscaledImage(url: inputURL, maxDimension: maxDimension)

    let ciImage = CIImage(cgImage: cgImage)
      .oriented(CGImagePropertyOrientation(rawValue: exifOrientation) ?? .up)

    let handler = VNImageRequestHandler(ciImage: ciImage, options: [:])
    let request = VNGenerateForegroundInstanceMaskRequest()
    registry.register(request, id: requestId)

    do {
      try handler.perform([request])
    } catch {
      registry.unregister(requestId)
      throw Self.mapUnderlyingError(error)
    }

    guard let observation = request.results?.first, !observation.allInstances.isEmpty else {
      registry.unregister(requestId)
      throw StickerVisionError.noSubjectFound
    }

    let maskBuffer: CVPixelBuffer
    do {
      maskBuffer = try observation.generateScaledMaskForImage(
        forInstances: observation.allInstances,
        from: handler
      )
    } catch {
      registry.unregister(requestId)
      throw Self.mapUnderlyingError(error)
    }
    registry.unregister(requestId)

    let mask = CIImage(cvPixelBuffer: maskBuffer)
    let filter = CIFilter.blendWithMask()
    filter.inputImage = ciImage
    filter.maskImage = mask
    filter.backgroundImage = CIImage(color: .clear).cropped(to: ciImage.extent)

    guard let output = filter.outputImage else {
      throw StickerVisionError.encodeFailed
    }

    let outputURL = try Self.makeOutputURL()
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

  static func mapUnderlyingError(_ error: Error) -> Error {
    let nsError = error as NSError
    if nsError.domain == NSCocoaErrorDomain && nsError.code == NSUserCancelledError {
      return StickerVisionError.canceled
    }
    return error
  }

  static func makeOutputURL() throws -> URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let dir = caches.appendingPathComponent("stickify-vision", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("cutout-\(UUID().uuidString).png")
  }

  func resolveURL(_ uri: String) throws -> URL {
    if uri.hasPrefix("file://"), let url = URL(string: uri) {
      return url
    }
    if uri.hasPrefix("ph://") {
      return try copyPhotoLibraryAsset(uri)
    }
    if FileManager.default.fileExists(atPath: uri) {
      return URL(fileURLWithPath: uri)
    }
    if let url = URL(string: uri), url.scheme != nil {
      return url
    }
    return URL(fileURLWithPath: uri)
  }

  private func copyPhotoLibraryAsset(_ uri: String) throws -> URL {
    let identifier = uri.replacingOccurrences(of: "ph://", with: "")
    guard !identifier.isEmpty else {
      throw StickerVisionError.invalidInput
    }
    let fetch = PHAsset.fetchAssets(withLocalIdentifiers: [identifier], options: nil)
    guard let asset = fetch.firstObject else {
      throw StickerVisionError.invalidInput
    }
    let resources = PHAssetResource.assetResources(for: asset)
    guard let resource = resources.first(where: { $0.type == .photo }) ?? resources.first else {
      throw StickerVisionError.invalidInput
    }
    let ext = resource.originalFilename.split(separator: ".").last.map(String.init) ?? "jpg"
    let destination = FileManager.default.temporaryDirectory
      .appendingPathComponent("stickify-import-\(UUID().uuidString).\(ext)")

    var thrownError: Error?
    let semaphore = DispatchSemaphore(value: 0)
    PHAssetResourceManager.default().writeData(
      for: resource,
      toFile: destination,
      options: nil
    ) { error in
      thrownError = error
      semaphore.signal()
    }
    semaphore.wait()

    if let thrownError {
      throw thrownError
    }
    return destination
  }

  func loadDownscaledImage(url: URL, maxDimension: CGFloat) throws -> (CGImage, UInt32) {
    let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
    guard let source = CGImageSourceCreateWithURL(url as CFURL, sourceOptions) else {
      throw StickerVisionError.decodeFailed
    }

    let indexProps = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as Dictionary?
    let pixelWidth = indexProps?[kCGImagePropertyPixelWidth] as? CGFloat ?? 0
    let pixelHeight = indexProps?[kCGImagePropertyPixelHeight] as? CGFloat ?? 0
    guard pixelWidth > 0 && pixelHeight > 0 else {
      throw StickerVisionError.decodeFailed
    }

    let orientation = (indexProps?[kCGImagePropertyOrientation] as? NSNumber)?.uint32Value ?? 1

    let longestSide = max(pixelWidth, pixelHeight)
    let targetSize = min(longestSide, maxDimension)
    let thumbnailOptions = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: false,
      kCGImageSourceThumbnailMaxPixelSize: targetSize,
      kCGImageSourceShouldCacheImmediately: true
    ] as CFDictionary

    guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions) else {
      throw StickerVisionError.decodeFailed
    }
    return (cgImage, orientation)
  }

  func encodeToWebP(cgImage: CGImage, targetSize: CGSize = CGSize(width: 512, height: 512)) -> Data? {
    let resizedCG: CGImage
    if cgImage.width != Int(targetSize.width) || cgImage.height != Int(targetSize.height) {
      let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
      guard let ctx = CGContext(
        data: nil,
        width: Int(targetSize.width),
        height: Int(targetSize.height),
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
      ) else {
        return nil
      }
      ctx.interpolationQuality = .high
      ctx.draw(cgImage, in: CGRect(origin: .zero, size: targetSize))
      guard let scaled = ctx.makeImage() else { return nil }
      resizedCG = scaled
    } else {
      resizedCG = cgImage
    }

    let webpUTI = "org.webmproject.webp" as CFString
    let data = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(data, webpUTI, 1, nil) else {
      return nil
    }

    let options = [
      kCGImageDestinationLossyCompressionQuality: 0.8 as CFNumber
    ] as CFDictionary

    CGImageDestinationAddImage(destination, resizedCG, options)
    guard CGImageDestinationFinalize(destination) else {
      return nil
    }

    return data as Data
  }

  func encodeTrayPNG(cgImage: CGImage) -> Data? {
    let targetSize = CGSize(width: 96, height: 96)
    let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let ctx = CGContext(
      data: nil,
      width: 96,
      height: 96,
      bitsPerComponent: 8,
      bytesPerRow: 0,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
      return nil
    }
    ctx.interpolationQuality = .high
    ctx.draw(cgImage, in: CGRect(origin: .zero, size: targetSize))
    guard let scaled = ctx.makeImage() else { return nil }

    let data = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil) else {
      return nil
    }
    CGImageDestinationAddImage(destination, scaled, nil)
    guard CGImageDestinationFinalize(destination) else { return nil }
    return data as Data
  }

  func performWhatsAppExport(options: WhatsAppExportOptions) throws -> Bool {
    guard !options.stickerUris.isEmpty else {
      throw StickerVisionError.invalidInput
    }

    var processedStickers: [[String: Any]] = []

    for (index, uri) in options.stickerUris.enumerated() {
      let sourceURL = try resolveURL(uri)
      let (cgImage, exifOrientation) = try loadDownscaledImage(url: sourceURL, maxDimension: 1024)
      let orientedImage = CIImage(cgImage: cgImage).oriented(CGImagePropertyOrientation(rawValue: exifOrientation) ?? .up)
      guard let renderedCG = ciContext.createCGImage(orientedImage, from: orientedImage.extent) else {
        continue
      }
      guard let webpData = encodeToWebP(cgImage: renderedCG) else {
        continue
      }
      let base64 = webpData.base64EncodedString()
      let emojis = (options.stickerEmojis != nil && index < options.stickerEmojis!.count)
        ? options.stickerEmojis![index]
        : []
      processedStickers.append([
        "image_data": base64,
        "emojis": emojis
      ])
    }

    guard !processedStickers.isEmpty else {
      throw StickerVisionError.encodeFailed
    }

    // TRAY ICON: Use provided tray or first sticker
    var trayBase64 = ""
    if let trayUri = options.trayImageUri, !trayUri.isEmpty {
      if let trayURL = try? resolveURL(trayUri),
         let (trayCG, _) = try? loadDownscaledImage(url: trayURL, maxDimension: 512),
         let trayData = encodeTrayPNG(cgImage: trayCG) {
        trayBase64 = trayData.base64EncodedString()
      }
    }
    if trayBase64.isEmpty {
      if let firstURL = try? resolveURL(options.stickerUris[0]),
         let (firstCG, _) = try? loadDownscaledImage(url: firstURL, maxDimension: 512),
         let trayData = encodeTrayPNG(cgImage: firstCG) {
        trayBase64 = trayData.base64EncodedString()
      }
    }

    // SPOOFING: WhatsApp requires at least 3 stickers in a pack.
    // Duplicate the first sticker so single stickers or 2-sticker packs import seamlessly.
    while processedStickers.count < 3 {
      processedStickers.append(processedStickers[0])
    }
    if processedStickers.count > 30 {
      processedStickers = Array(processedStickers.prefix(30))
    }

    let packJSON: [String: Any] = [
      "identifier": options.identifier,
      "name": options.name,
      "publisher": options.publisher,
      "tray_image": trayBase64,
      "image_data_version": "1",
      "stickers": processedStickers
    ]

    let jsonData = try JSONSerialization.data(withJSONObject: packJSON, options: [])

    DispatchQueue.main.async {
      let pasteboard = UIPasteboard.general
      pasteboard.setItems([["net.whatsapp.third-party.sticker-pack": jsonData]], options: [:])

      if let url = URL(string: "whatsapp://stickerPack") {
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
      }
    }

    return true
  }
}

struct WhatsAppExportOptions: Record {
  @Field var identifier: String
  @Field var name: String
  @Field var publisher: String = "Stickify"
  @Field var trayImageUri: String?
  @Field var stickerUris: [String] = []
  @Field var stickerEmojis: [[String]]?
}
