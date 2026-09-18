import AVFoundation
import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import ImageIO
import os
import Photos
import UIKit
import Vision

import ExpoModulesCore
import SDWebImageWebPCoder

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

final class VideoEditorDelegateWrapper: NSObject, UIVideoEditorControllerDelegate, UINavigationControllerDelegate {
  private let promise: Promise
  private var strongSelf: VideoEditorDelegateWrapper?

  init(promise: Promise) {
    self.promise = promise
    super.init()
    self.strongSelf = self
  }

  func present(from viewController: UIViewController, videoPath: String, maxDuration: Double) {
    let editor = UIVideoEditorController()
    editor.videoPath = videoPath
    editor.videoMaximumDuration = maxDuration
    editor.videoQuality = .typeHigh
    editor.delegate = self
    viewController.present(editor, animated: true)
  }

  func videoEditorController(_ editor: UIVideoEditorController, didSaveEditedVideoToPath editedVideoPath: String) {
    editor.dismiss(animated: true) { [weak self] in
      self?.promise.resolve(editedVideoPath)
      self?.strongSelf = nil
    }
  }

  func videoEditorControllerDidCancel(_ editor: UIVideoEditorController) {
    editor.dismiss(animated: true) { [weak self] in
      self?.promise.reject("CANCELED", "User canceled video trimming")
      self?.strongSelf = nil
    }
  }

  func videoEditorController(_ editor: UIVideoEditorController, didFailWithError error: Error) {
    editor.dismiss(animated: true) { [weak self] in
      self?.promise.reject("EDIT_FAILED", error.localizedDescription)
      self?.strongSelf = nil
    }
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

    AsyncFunction("trimVideo") { (videoUri: String, maxDuration: Double?, promise: Promise) in
      DispatchQueue.main.async {
        guard let currentViewController = self.appContext?.utilities?.currentViewController() else {
          promise.reject("NO_VIEW_CONTROLLER", "Unable to find top view controller")
          return
        }
        guard let url = try? self.resolveURL(videoUri) else {
          promise.reject("INVALID_URL", "Unable to resolve video URL")
          return
        }
        let path = url.path
        guard UIVideoEditorController.canEditVideo(atPath: path) else {
          promise.reject("CANNOT_EDIT", "Video cannot be edited")
          return
        }

        let editor = VideoEditorDelegateWrapper(promise: promise)
        editor.present(from: currentViewController, videoPath: path, maxDuration: maxDuration ?? 5.0)
      }
    }

    AsyncFunction("convertVideoToAnimatedWebP") { (options: VideoConvertOptions) -> [String: Any] in
      try await Task.detached(priority: .userInitiated) { [weak self] in
        guard let self else {
          throw StickerVisionError.encodeFailed
        }
        return try await self.performVideoConversion(options: options)
      }.value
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

  static func makeWebPOutputURL() throws -> URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let dir = caches.appendingPathComponent("stickify-animated", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("anim-\(UUID().uuidString).webp")
  }

  static func makeTrayOutputURL() throws -> URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let dir = caches.appendingPathComponent("stickify-trays", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("tray-\(UUID().uuidString).png")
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

  func performVideoConversion(options: VideoConvertOptions) async throws -> [String: Any] {
    let sourceURL = try resolveURL(options.videoUri)
    let asset = AVURLAsset(url: sourceURL)
    let totalDurationSeconds = CMTimeGetSeconds(asset.duration)

    let requestedStart = max(0.0, options.startTime)
    let requestedDuration = min(5.0, max(0.5, options.duration))
    let effectiveEnd = min(totalDurationSeconds, requestedStart + requestedDuration)
    let effectiveDuration = max(0.5, effectiveEnd - requestedStart)

    // Support 30 FPS for silky-smooth animation
    let targetFps = min(30, max(15, options.fps > 0 ? options.fps : 30))
    let frameCount = max(8, Int(effectiveDuration * Double(targetFps)))
    let frameDuration = effectiveDuration / Double(frameCount)

    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero

    var cmTimes: [CMTime] = []
    for i in 0..<frameCount {
      let timeSec = requestedStart + (Double(i) * frameDuration)
      cmTimes.append(CMTime(seconds: timeSec, preferredTimescale: 600))
    }

    let targetSize = CGSize(width: 512, height: 512)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)

    var sdFrames: [SDImageFrame] = []
    var firstCGImage: CGImage? = nil

    do {
      for try await imageResult in generator.images(for: cmTimes) {
        let cgImage = try imageResult.image
        if firstCGImage == nil {
          firstCGImage = cgImage
        }

        let scaledImage = renderer.image { context in
          context.cgContext.interpolationQuality = .high
          let aspect = CGFloat(cgImage.width) / CGFloat(cgImage.height)
          var drawRect = CGRect.zero
          if aspect > 1.0 {
            let w = 512.0 * aspect
            drawRect = CGRect(x: (512.0 - w) / 2.0, y: 0, width: w, height: 512.0)
          } else {
            let h = 512.0 / aspect
            drawRect = CGRect(x: 0, y: (512.0 - h) / 2.0, width: 512.0, height: h)
          }
          UIImage(cgImage: cgImage).draw(in: drawRect)
        }

        sdFrames.append(SDImageFrame(image: scaledImage, duration: frameDuration))
      }
    } catch {
      // If some frames were collected, proceed; otherwise fallback to copyCGImage
      if sdFrames.count < 6 {
        sdFrames.removeAll()
        for cmTime in cmTimes {
          guard let cgImage = try? generator.copyCGImage(at: cmTime, actualTime: nil) else { continue }
          if firstCGImage == nil { firstCGImage = cgImage }
          let scaledImage = renderer.image { context in
            context.cgContext.interpolationQuality = .high
            let aspect = CGFloat(cgImage.width) / CGFloat(cgImage.height)
            var drawRect = CGRect.zero
            if aspect > 1.0 {
              let w = 512.0 * aspect
              drawRect = CGRect(x: (512.0 - w) / 2.0, y: 0, width: w, height: 512.0)
            } else {
              let h = 512.0 / aspect
              drawRect = CGRect(x: 0, y: (512.0 - h) / 2.0, width: 512.0, height: h)
            }
            UIImage(cgImage: cgImage).draw(in: drawRect)
          }
          sdFrames.append(SDImageFrame(image: scaledImage, duration: frameDuration))
        }
      }
    }

    guard !sdFrames.isEmpty, let firstCG = firstCGImage else {
      throw StickerVisionError.encodeFailed
    }

    // High quality encoding with adaptive size capping (WhatsApp hard ceiling: 500 KB)
    // 1. Try 30 FPS first with stepped high quality
    let qualityLevels: [Double] = [0.82, 0.72, 0.62, 0.52, 0.42, 0.35]
    var finalWebPData: Data? = nil

    for q in qualityLevels {
      let options: [SDImageCoderOption: Any] = [
        .encodeCompressionQuality: q,
        .encodeMaxFileSize: 490_000
      ]
      if let encoded = SDImageWebPCoder.shared.encodedData(
        with: sdFrames,
        loopCount: 0,
        format: .webP,
        options: options
      ) {
        if encoded.count <= 490_000 {
          finalWebPData = encoded
          break
        } else {
          finalWebPData = encoded
        }
      }
    }

    // 2. If 30 FPS still exceeds 490 KB under intense motion, adapt to 20 FPS (keeping 2 of every 3 frames)
    if (finalWebPData == nil || finalWebPData!.count > 490_000) && sdFrames.count > 15 {
      var smoothFrames: [SDImageFrame] = []
      let newDuration = frameDuration * 1.5
      for (idx, frame) in sdFrames.enumerated() where idx % 3 != 2 {
        smoothFrames.append(SDImageFrame(image: frame.image, duration: newDuration))
      }
      for q in [0.70, 0.55, 0.42] {
        let options: [SDImageCoderOption: Any] = [
          .encodeCompressionQuality: q,
          .encodeMaxFileSize: 490_000
        ]
        if let encoded = SDImageWebPCoder.shared.encodedData(
          with: smoothFrames,
          loopCount: 0,
          format: .webP,
          options: options
        ) {
          if encoded.count <= 490_000 {
            finalWebPData = encoded
            break
          }
        }
      }
    }

    // 3. Safe fallback to 15 FPS if video is exceptionally complex
    if (finalWebPData == nil || finalWebPData!.count > 490_000) && sdFrames.count > 12 {
      var reducedFrames: [SDImageFrame] = []
      for (idx, frame) in sdFrames.enumerated() where idx % 2 == 0 {
        reducedFrames.append(SDImageFrame(image: frame.image, duration: frame.duration * 2.0))
      }
      let options: [SDImageCoderOption: Any] = [
        .encodeCompressionQuality: 0.50,
        .encodeMaxFileSize: 490_000
      ]
      finalWebPData = SDImageWebPCoder.shared.encodedData(
        with: reducedFrames,
        loopCount: 0,
        format: .webP,
        options: options
      )
    }

    guard let finalData = finalWebPData else {
      throw StickerVisionError.encodeFailed
    }

    let outputURL = try Self.makeWebPOutputURL()
    try finalData.write(to: outputURL, options: .atomic)

    var trayUri = ""
    if let trayData = encodeTrayPNG(cgImage: firstCG) {
      let trayURL = try Self.makeTrayOutputURL()
      try trayData.write(to: trayURL, options: .atomic)
      trayUri = trayURL.absoluteString
    }

    return [
      "uri": outputURL.absoluteString,
      "trayUri": trayUri,
      "width": 512,
      "height": 512,
      "duration": effectiveDuration,
      "frameCount": sdFrames.count,
      "size": finalData.count,
      "isAnimated": true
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
    guard let resource = resources.first(where: { $0.type == .video }) ?? resources.first(where: { $0.type == .photo }) ?? resources.first else {
      throw StickerVisionError.invalidInput
    }
    let ext = resource.originalFilename.split(separator: ".").last.map(String.init) ?? "mp4"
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
    let uiImage = UIImage(cgImage: cgImage)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = false
    let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
    let scaledImage = renderer.image { _ in
      uiImage.draw(in: CGRect(origin: .zero, size: targetSize))
    }
    return SDImageWebPCoder.shared.encodedData(
      with: scaledImage,
      format: .webP,
      options: [.encodeCompressionQuality: 0.75]
    )
  }

  func encodeTrayPNG(cgImage: CGImage) -> Data? {
    let uiImage = UIImage(cgImage: cgImage)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = false
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: 96, height: 96), format: format)
    let scaledImage = renderer.image { _ in
      uiImage.draw(in: CGRect(origin: .zero, size: CGSize(width: 96, height: 96)))
    }
    return scaledImage.pngData()
  }

  func performWhatsAppExport(options: WhatsAppExportOptions) throws -> Bool {
    guard !options.stickerUris.isEmpty else {
      throw StickerVisionError.invalidInput
    }

    var processedStickers: [[String: Any]] = []

    for (index, uri) in options.stickerUris.enumerated() {
      let sourceURL = try resolveURL(uri)
      let emojis = (options.stickerEmojis != nil && index < options.stickerEmojis!.count)
        ? options.stickerEmojis![index]
        : []

      // If the sticker is already an animated or static WebP file, read raw bytes directly
      if sourceURL.pathExtension.lowercased() == "webp" {
        let rawData = try Data(contentsOf: sourceURL)
        let base64 = rawData.base64EncodedString()
        processedStickers.append([
          "image_data": base64,
          "emojis": emojis
        ])
        continue
      }

      // Static image fallback:
      let (cgImage, exifOrientation) = try loadDownscaledImage(url: sourceURL, maxDimension: 1024)
      let orientedImage = CIImage(cgImage: cgImage).oriented(CGImagePropertyOrientation(rawValue: exifOrientation) ?? .up)
      guard let renderedCG = ciContext.createCGImage(orientedImage, from: orientedImage.extent) else {
        continue
      }
      guard let webpData = encodeToWebP(cgImage: renderedCG) else {
        continue
      }
      let base64 = webpData.base64EncodedString()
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
      if let trayURL = try? resolveURL(trayUri) {
        if trayURL.pathExtension.lowercased() == "png", let data = try? Data(contentsOf: trayURL) {
          trayBase64 = data.base64EncodedString()
        } else if let (trayCG, _) = try? loadDownscaledImage(url: trayURL, maxDimension: 512),
                  let trayData = encodeTrayPNG(cgImage: trayCG) {
          trayBase64 = trayData.base64EncodedString()
        }
      }
    }
    if trayBase64.isEmpty {
      if let firstURL = try? resolveURL(options.stickerUris[0]) {
        if firstURL.pathExtension.lowercased() == "webp",
           let data = try? Data(contentsOf: firstURL),
           let uiImage = SDImageWebPCoder.shared.decodedImage(with: data, options: nil),
           let cg = uiImage.cgImage,
           let trayData = encodeTrayPNG(cgImage: cg) {
          trayBase64 = trayData.base64EncodedString()
        } else if let (firstCG, _) = try? loadDownscaledImage(url: firstURL, maxDimension: 512),
                  let trayData = encodeTrayPNG(cgImage: firstCG) {
          trayBase64 = trayData.base64EncodedString()
        }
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

    var packJSON: [String: Any] = [
      "identifier": options.identifier,
      "name": options.name,
      "publisher": options.publisher,
      "tray_image": trayBase64,
      "image_data_version": "1",
      "stickers": processedStickers
    ]
    if options.animated {
      packJSON["animated_sticker_pack"] = true
    }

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
  @Field var animated: Bool = false
}

struct VideoConvertOptions: Record {
  @Field var videoUri: String
  @Field var startTime: Double = 0.0
  @Field var duration: Double = 5.0
  @Field var fps: Int = 12
}
