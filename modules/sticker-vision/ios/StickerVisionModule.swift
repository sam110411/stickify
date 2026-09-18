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

    AsyncFunction("getVideoDuration") { (videoUri: String) -> Double in
      let sourceURL = try self.resolveURL(videoUri)
      let asset = AVURLAsset(url: sourceURL, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
      return await Self.getVideoDuration(asset: asset)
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

  static func getVideoDuration(asset: AVAsset) async -> Double {
    var totalSeconds: Double = 0.0
    if #available(iOS 16.0, *) {
      if let duration = try? await asset.load(.duration) {
        totalSeconds = CMTimeGetSeconds(duration)
      }
    }
    if totalSeconds.isNaN || totalSeconds <= 0.05 {
      totalSeconds = CMTimeGetSeconds(asset.duration)
    }
    if totalSeconds.isNaN || totalSeconds <= 0.05 {
      if #available(iOS 16.0, *) {
        if let tracks = try? await asset.loadTracks(withMediaType: .video),
           let firstTrack = tracks.first,
           let timeRange = try? await firstTrack.load(.timeRange) {
          totalSeconds = CMTimeGetSeconds(timeRange.duration)
        }
      } else if let firstTrack = asset.tracks(withMediaType: .video).first {
        totalSeconds = CMTimeGetSeconds(firstTrack.timeRange.duration)
      }
    }
    return (totalSeconds.isNaN || totalSeconds <= 0.05) ? 0.0 : totalSeconds
  }

  static let maxAnimatedWebPBytes: Int = 495_000

  struct DecodedSourceFrame {
    let ptsSec: Double
    let rgbaData: Data
  }

  static func encodeFramesUnderBudget(frames: [SDImageFrame], maxBytes: Int = maxAnimatedWebPBytes) -> Data? {
    func test(frameList: [SDImageFrame], qualities: [Double]) -> Data? {
      for q in qualities {
        let options: [SDImageCoderOption: Any] = [.encodeCompressionQuality: q]
        if let encoded = SDImageWebPCoder.shared.encodedData(
          with: frameList,
          loopCount: 0,
          format: .webP,
          options: options
        ) {
          if encoded.count <= maxBytes {
            return encoded
          }
        }
      }
      return nil
    }

    // 1. Try full frame set first
    if let result = test(frameList: frames, qualities: [0.72, 0.58, 0.44, 0.32]) {
      return result
    }

    // 2. Downsample to ~20 FPS (skip every 4th frame if count > 16)
    if frames.count > 16 {
      var tier2Frames: [SDImageFrame] = []
      let newDuration = frames[0].duration * (4.0 / 3.0)
      for (idx, frame) in frames.enumerated() where idx % 4 != 3 {
        tier2Frames.append(SDImageFrame(image: frame.image, duration: newDuration))
      }
      if let result = test(frameList: tier2Frames, qualities: [0.65, 0.50, 0.36, 0.26]) {
        return result
      }
    }

    // 3. Downsample to ~15 FPS (keep 2 of every 3 frames if count > 14)
    if frames.count > 14 {
      var tier3Frames: [SDImageFrame] = []
      let newDuration = frames[0].duration * 1.5
      for (idx, frame) in frames.enumerated() where idx % 3 != 2 {
        tier3Frames.append(SDImageFrame(image: frame.image, duration: newDuration))
      }
      if let result = test(frameList: tier3Frames, qualities: [0.60, 0.46, 0.32, 0.22]) {
        return result
      }
    }

    // 4. Downsample to ~12 FPS (keep 1 of every 2 frames)
    if frames.count > 10 {
      var tier4Frames: [SDImageFrame] = []
      let newDuration = frames[0].duration * 2.0
      for (idx, frame) in frames.enumerated() where idx % 2 == 0 {
        tier4Frames.append(SDImageFrame(image: frame.image, duration: newDuration))
      }
      if let result = test(frameList: tier4Frames, qualities: [0.52, 0.38, 0.26, 0.18]) {
        return result
      }
    }

    // 5. Downsample to ~8 FPS (WhatsApp minimum supported animated sticker FPS)
    if frames.count > 8 {
      var tier5Frames: [SDImageFrame] = []
      let stride = max(2, frames.count / 35)
      let newDuration = frames[0].duration * Double(stride)
      for (idx, frame) in frames.enumerated() where idx % stride == 0 {
        tier5Frames.append(SDImageFrame(image: frame.image, duration: newDuration))
      }
      if let result = test(frameList: tier5Frames, qualities: [0.40, 0.26, 0.15]) {
        return result
      }
    }

    return nil
  }

  static func recompressAnimatedWebP(data: Data, maxBytes: Int = maxAnimatedWebPBytes) -> Data? {
    var width: Int32 = 0
    var height: Int32 = 0
    if let decodedFrames = try? AnimatedWebPEncoder.decodeAnimatedWebPData(data, width: &width, height: &height),
       !decodedFrames.isEmpty {
      let totalDurationMs: Int32
      if let last = decodedFrames.last {
        totalDurationMs = Int32(last.timestampMs + last.durationMs)
      } else {
        totalDurationMs = 5000
      }

      if let result = try? AnimatedWebPEncoder.searchBestQuality(
        withFrames: decodedFrames,
        width: width,
        height: height,
        endTimestampMs: totalDurationMs,
        maxBytes: UInt(maxBytes)
      ), result.data.count <= maxBytes {
        return result.data
      }
    }

    // Fallback to legacy SDWebImage recompression if needed
    guard let uiImage = SDImageWebPCoder.shared.decodedImage(with: data, options: nil) else {
      return nil
    }
    if let animatedImages = uiImage.images, !animatedImages.isEmpty {
      let durationPerFrame = uiImage.duration / Double(animatedImages.count)
      var sdFrames: [SDImageFrame] = []
      for img in animatedImages {
        sdFrames.append(SDImageFrame(image: img, duration: durationPerFrame))
      }
      return encodeFramesUnderBudget(frames: sdFrames, maxBytes: maxBytes)
    } else {
      for q in [0.70, 0.50, 0.30] {
        if let encoded = SDImageWebPCoder.shared.encodedData(
          with: uiImage,
          format: .webP,
          options: [.encodeCompressionQuality: q]
        ), encoded.count <= maxBytes {
          return encoded
        }
      }
    }
    return nil
  }

  func renderPixelBufferToRGBA(
    pixelBuffer: CVPixelBuffer,
    transform: CGAffineTransform,
    targetDimension: CGFloat = 512.0
  ) -> Data? {
    let ciImage = CIImage(cvPixelBuffer: pixelBuffer)
    var transformed = ciImage.transformed(by: transform)
    let extent = transformed.extent
    if extent.origin.x != 0 || extent.origin.y != 0 {
      transformed = transformed.transformed(by: CGAffineTransform(translationX: -extent.origin.x, y: -extent.origin.y))
    }

    let w = transformed.extent.width
    let h = transformed.extent.height
    guard w > 0, h > 0 else { return nil }

    // Center-crop to square
    let cropRect: CGRect
    if w > h {
      cropRect = CGRect(x: (w - h) / 2.0, y: 0, width: h, height: h)
    } else {
      cropRect = CGRect(x: 0, y: (h - w) / 2.0, width: w, height: w)
    }

    let cropped = transformed.cropped(to: cropRect)
      .transformed(by: CGAffineTransform(translationX: -cropRect.origin.x, y: -cropRect.origin.y))

    let scale = targetDimension / cropRect.width
    let lanczos = CIFilter.lanczosScaleTransform()
    lanczos.inputImage = cropped
    lanczos.scale = Float(scale)
    lanczos.aspectRatio = 1.0

    guard let outputCI = lanczos.outputImage else { return nil }

    let targetSizeInt = Int(targetDimension)
    var buffer = [UInt8](repeating: 0, count: targetSizeInt * targetSizeInt * 4)
    let bounds = CGRect(x: 0, y: 0, width: targetDimension, height: targetDimension)
    let srgb = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()

    ciContext.render(
      outputCI,
      toBitmap: &buffer,
      rowBytes: targetSizeInt * 4,
      bounds: bounds,
      format: .RGBA8,
      colorSpace: srgb
    )

    return Data(buffer)
  }

  func decodeSourceFrames(
    asset: AVAsset,
    requestedStart: Double,
    duration: Double
  ) async throws -> (frames: [DecodedSourceFrame], sourceFps: Double) {
    let tracks = try await asset.loadTracks(withMediaType: .video)
    guard let videoTrack = tracks.first else {
      throw StickerVisionError.decodeFailed
    }

    let nominalFps = (try? await videoTrack.load(.nominalFrameRate)) ?? 30.0
    let sourceFps = (nominalFps.isNaN || nominalFps <= 0.0) ? 30.0 : Double(nominalFps)
    let preferredTransform = (try? await videoTrack.load(.preferredTransform)) ?? .identity

    var decodedFrames: [DecodedSourceFrame] = []

    // 1. Deterministic sequential decoding via AVAssetReader
    do {
      let reader = try AVAssetReader(asset: asset)
      let startTime = CMTime(seconds: requestedStart, preferredTimescale: 600)
      let durationTime = CMTime(seconds: duration, preferredTimescale: 600)
      reader.timeRange = CMTimeRange(start: startTime, duration: durationTime)

      let outputSettings: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
      ]
      let trackOutput = AVAssetReaderTrackOutput(track: videoTrack, outputSettings: outputSettings)
      trackOutput.alwaysCopiesSampleData = false

      if reader.canAdd(trackOutput) {
        reader.add(trackOutput)
        if reader.startReading() {
          while reader.status == .reading {
            guard let sampleBuffer = trackOutput.copyNextSampleBuffer() else { break }
            let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
            let relativePtsSec = CMTimeGetSeconds(pts) - requestedStart

            if relativePtsSec < -0.05 {
              continue
            }
            if relativePtsSec > duration + 0.05 {
              break
            }

            guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else {
              continue
            }

            if let rgbaData = renderPixelBufferToRGBA(
              pixelBuffer: pixelBuffer,
              transform: preferredTransform,
              targetDimension: 512.0
            ) {
              decodedFrames.append(DecodedSourceFrame(ptsSec: max(0.0, relativePtsSec), rgbaData: rgbaData))
            }
          }
        }
      }
    } catch {
      // Fall through to fallback
    }

    // 2. Fallback to AVAssetImageGenerator if AVAssetReader produced no frames
    if decodedFrames.isEmpty {
      let generator = AVAssetImageGenerator(asset: asset)
      generator.appliesPreferredTrackTransform = true
      generator.requestedTimeToleranceBefore = CMTime(seconds: 0.02, preferredTimescale: 600)
      generator.requestedTimeToleranceAfter = CMTime(seconds: 0.02, preferredTimescale: 600)

      let sampleCount = max(8, Int(duration * min(30.0, sourceFps)))
      let step = duration / Double(sampleCount)

      var cmTimes: [CMTime] = []
      for i in 0..<sampleCount {
        let t = requestedStart + (Double(i) * step)
        cmTimes.append(CMTime(seconds: t, preferredTimescale: 600))
      }

      let targetSize = CGSize(width: 512, height: 512)
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1.0
      format.opaque = false
      let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)

      for await imageResult in generator.images(for: cmTimes) {
        do {
          let cgImage = try imageResult.image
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

          if let cg = scaledImage.cgImage,
             let dataProvider = cg.dataProvider,
             let data = dataProvider.data as Data? {
            let pts = Double(decodedFrames.count) * step
            decodedFrames.append(DecodedSourceFrame(ptsSec: pts, rgbaData: data))
          }
        } catch {
          continue
        }
      }
    }

    guard !decodedFrames.isEmpty else {
      throw StickerVisionError.decodeFailed
    }

    return (frames: decodedFrames, sourceFps: sourceFps)
  }

  func buildCandidateFrames(
    sourceFrames: [DecodedSourceFrame],
    candidateFps: Int,
    duration: Double
  ) -> [AnimatedWebPFrame] {
    let targetCount = max(6, Int(round(duration * Double(candidateFps))))
    let totalMs = Int(round(duration * 1000.0))
    let timeStepSec = duration / Double(targetCount)

    var frames: [AnimatedWebPFrame] = []
    var prevTimestampMs = -1

    for i in 0..<targetCount {
      let targetTimeSec = Double(i) * timeStepSec

      // Select frame directly against source PTS
      var bestFrame = sourceFrames[0]
      var minDiff = abs(sourceFrames[0].ptsSec - targetTimeSec)

      for sf in sourceFrames {
        let diff = abs(sf.ptsSec - targetTimeSec)
        if diff < minDiff {
          minDiff = diff
          bestFrame = sf
        }
      }

      var timestampMs = Int(round(Double(i) * (Double(totalMs) / Double(targetCount))))
      if timestampMs <= prevTimestampMs {
        timestampMs = prevTimestampMs + 1
      }
      prevTimestampMs = timestampMs

      let nextTimestampMs = (i + 1 < targetCount)
        ? Int(round(Double(i + 1) * (Double(totalMs) / Double(targetCount))))
        : totalMs
      let frameDurationMs = max(20, nextTimestampMs - timestampMs) // WhatsApp >= 20ms constraint

      frames.append(AnimatedWebPFrame(
        rgbaData: bestFrame.rgbaData,
        timestampMs: timestampMs,
        durationMs: frameDurationMs
      ))
    }

    return frames
  }

  func encodeTrayImageFromRGBA(rgbaData: Data, width: Int = 512, height: Int = 512) -> Data? {
    let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
    let bitmapInfo = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue)
    guard let provider = CGDataProvider(data: rgbaData as CFData),
          let cgImage = CGImage(
            width: width,
            height: height,
            bitsPerComponent: 8,
            bitsPerPixel: 32,
            bytesPerRow: width * 4,
            space: colorSpace,
            bitmapInfo: bitmapInfo,
            provider: provider,
            decode: nil,
            shouldInterpolate: true,
            intent: .defaultIntent
          ) else {
      return nil
    }
    return encodeTrayPNG(cgImage: cgImage)
  }

  func encodeTrayImage(uiImage: UIImage) -> Data? {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = false
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: 96, height: 96), format: format)
    let scaledImage = renderer.image { _ in
      let aspect = uiImage.size.width / max(1.0, uiImage.size.height)
      var drawRect = CGRect.zero
      if aspect > 1.0 {
        let w = 96.0 * aspect
        drawRect = CGRect(x: (96.0 - w) / 2.0, y: 0, width: w, height: 96.0)
      } else {
        let h = 96.0 / aspect
        drawRect = CGRect(x: 0, y: (96.0 - h) / 2.0, width: 96.0, height: h)
      }
      uiImage.draw(in: drawRect)
    }

    if let pngData = scaledImage.pngData(), pngData.count <= 49_000 {
      return pngData
    }
    return scaledImage.jpegData(compressionQuality: 0.8)
  }

  func performVideoConversion(options: VideoConvertOptions) async throws -> [String: Any] {
    if options.encoderEngine.lowercased() == "sdwebimage" {
      return try await performLegacyVideoConversion(options: options)
    }

    let sourceURL = try resolveURL(options.videoUri)
    let asset = AVURLAsset(url: sourceURL, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
    let totalDurationSeconds = await Self.getVideoDuration(asset: asset)

    let requestedStart = max(0.0, options.startTime)
    let effectiveDuration: Double
    if totalDurationSeconds > 0.1 {
      let available = max(0.0, totalDurationSeconds - requestedStart)
      let maxDuration = options.duration > 0 ? min(5.0, options.duration) : 5.0
      effectiveDuration = min(maxDuration, max(0.5, available > 0.2 ? available : maxDuration))
    } else {
      effectiveDuration = min(5.0, max(0.5, options.duration > 0 ? options.duration : 5.0))
    }

    // 1. Decode source video once into master frames tagged with authoritative source PTS
    let (sourceFrames, sourceFps) = try await decodeSourceFrames(
      asset: asset,
      requestedStart: requestedStart,
      duration: effectiveDuration
    )

    guard !sourceFrames.isEmpty else {
      throw StickerVisionError.decodeFailed
    }

    // 2. Determine candidate FPS list (capped by source FPS and 30 FPS maximum)
    let maxAllowedFps = min(30, max(12, options.fps > 0 ? options.fps : 30))
    let candidateFpsList = [30, 24, 20, 18, 15, 12].filter { $0 <= maxAllowedFps }
    let totalMs = Int32(round(effectiveDuration * 1000.0))

    var selectedFps: Int = candidateFpsList.last ?? 12
    var selectedResult: AnimatedWebPEncodeResult? = nil
    var evaluatedCandidates: [(fps: Int, result: AnimatedWebPEncodeResult, score: Double)] = []

    // 3. Evaluate candidates on the Pareto frontier directly against source PTS
    for candidateFps in candidateFpsList {
      let candidateFrames = buildCandidateFrames(
        sourceFrames: sourceFrames,
        candidateFps: candidateFps,
        duration: effectiveDuration
      )

      guard let encodeResult = try? AnimatedWebPEncoder.searchBestQuality(
        withFrames: candidateFrames,
        width: 512,
        height: 512,
        endTimestampMs: totalMs,
        maxBytes: UInt(Self.maxAnimatedWebPBytes)
      ), encodeResult.data.count <= Self.maxAnimatedWebPBytes else {
        continue
      }

      let q = encodeResult.quality
      // Explicit Pareto tier thresholds:
      let meetsTierThreshold: Bool
      switch candidateFps {
      case 30: meetsTierThreshold = q >= 42.0
      case 24: meetsTierThreshold = q >= 32.0
      case 20: meetsTierThreshold = q >= 25.0
      case 18: meetsTierThreshold = q >= 20.0
      case 15: meetsTierThreshold = q >= 15.0
      default: meetsTierThreshold = true
      }

      let fpsRatio: Double = Double(candidateFps) / 30.0
      let qualityRatio: Double = Double(q) / 100.0
      let compositeScore: Double = (fpsRatio * 0.4) + (qualityRatio * 0.6)
      evaluatedCandidates.append((fps: candidateFps, result: encodeResult, score: compositeScore))

      if meetsTierThreshold {
        selectedFps = candidateFps
        selectedResult = encodeResult
        break
      }
    }

    // Fallback to highest composite score candidate if no candidate strictly met tier threshold
    if selectedResult == nil {
      if let best = evaluatedCandidates.max(by: { $0.score < $1.score }) {
        selectedFps = best.fps
        selectedResult = best.result
      }
    }

    guard let finalResult = selectedResult,
          finalResult.data.count <= Self.maxAnimatedWebPBytes else {
      throw StickerVisionError.encodeFailed
    }

    let finalData = finalResult.data
    let outputURL = try Self.makeWebPOutputURL()
    try finalData.write(to: outputURL, options: .atomic)

    var trayUri = ""
    if let firstFrameData = sourceFrames.first?.rgbaData,
       let trayData = encodeTrayImageFromRGBA(rgbaData: firstFrameData, width: 512, height: 512) {
      let trayURL = try Self.makeTrayOutputURL()
      try trayData.write(to: trayURL, options: .atomic)
      trayUri = trayURL.absoluteString
    }

    if trayUri.isEmpty {
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1.0
      let fallbackRenderer = UIGraphicsImageRenderer(size: CGSize(width: 96, height: 96), format: format)
      let fallbackImage = fallbackRenderer.image { ctx in
        UIColor.systemPink.setFill()
        ctx.fill(CGRect(x: 0, y: 0, width: 96, height: 96))
      }
      if let fallbackData = fallbackImage.pngData() {
        let trayURL = try Self.makeTrayOutputURL()
        try fallbackData.write(to: trayURL, options: .atomic)
        trayUri = trayURL.absoluteString
      }
    }

    return [
      "uri": outputURL.absoluteString,
      "trayUri": trayUri,
      "width": 512,
      "height": 512,
      "duration": effectiveDuration,
      "frameCount": Int(finalResult.frameCount),
      "size": finalData.count,
      "isAnimated": true,
      "fps": selectedFps,
      "quality": Double(finalResult.quality),
      "sourceFps": sourceFps,
      "encoderEngine": "libwebp"
    ]
  }

  func performLegacyVideoConversion(options: VideoConvertOptions) async throws -> [String: Any] {
    let sourceURL = try resolveURL(options.videoUri)
    let asset = AVURLAsset(url: sourceURL, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
    let totalDurationSeconds = await Self.getVideoDuration(asset: asset)

    let requestedStart = max(0.0, options.startTime)
    let effectiveDuration: Double
    if totalDurationSeconds > 0.1 {
      let available = max(0.0, totalDurationSeconds - requestedStart)
      let maxDuration = options.duration > 0 ? min(5.0, options.duration) : 5.0
      effectiveDuration = min(maxDuration, max(0.5, available > 0.2 ? available : maxDuration))
    } else {
      effectiveDuration = min(5.0, max(0.5, options.duration > 0 ? options.duration : 5.0))
    }

    let targetFps = min(30, max(12, options.fps > 0 ? options.fps : 24))
    let frameCount = max(8, Int(effectiveDuration * Double(targetFps)))
    let frameDuration = effectiveDuration / Double(frameCount)

    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    let tolerance = CMTime(seconds: 0.02, preferredTimescale: 600)
    generator.requestedTimeToleranceBefore = tolerance
    generator.requestedTimeToleranceAfter = tolerance

    var cmTimes: [CMTime] = []
    for i in 0..<frameCount {
      let timeSec = requestedStart + (Double(i) * frameDuration)
      cmTimes.append(CMTime(seconds: timeSec, preferredTimescale: 600))
    }

    let targetSize = CGSize(width: 512, height: 512)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = false
    let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)

    var sdFrames: [SDImageFrame] = []
    var firstScaledImage: UIImage? = nil

    for await imageResult in generator.images(for: cmTimes) {
      do {
        let cgImage = try imageResult.image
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

        if firstScaledImage == nil {
          firstScaledImage = scaledImage
        }
        sdFrames.append(SDImageFrame(image: scaledImage, duration: frameDuration))
      } catch {
        continue
      }
    }

    if sdFrames.isEmpty {
      for cmTime in cmTimes {
        guard let cgImage = try? generator.copyCGImage(at: cmTime, actualTime: nil) else { continue }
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
        if firstScaledImage == nil { firstScaledImage = scaledImage }
        sdFrames.append(SDImageFrame(image: scaledImage, duration: frameDuration))
      }
    }

    guard !sdFrames.isEmpty, let firstFrame = firstScaledImage else {
      throw StickerVisionError.encodeFailed
    }

    let finalWebPData = Self.encodeFramesUnderBudget(frames: sdFrames, maxBytes: Self.maxAnimatedWebPBytes)

    guard let finalData = finalWebPData, finalData.count <= Self.maxAnimatedWebPBytes else {
      throw StickerVisionError.encodeFailed
    }

    let outputURL = try Self.makeWebPOutputURL()
    try finalData.write(to: outputURL, options: .atomic)

    var trayUri = ""
    if let trayData = encodeTrayImage(uiImage: firstFrame) {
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
      "isAnimated": true,
      "fps": targetFps,
      "encoderEngine": "sdwebimage"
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
    for q in [0.75, 0.60, 0.45, 0.30] {
      if let data = SDImageWebPCoder.shared.encodedData(
        with: scaledImage,
        format: .webP,
        options: [.encodeCompressionQuality: q]
      ), data.count <= 98_000 {
        return data
      }
    }
    return SDImageWebPCoder.shared.encodedData(
      with: scaledImage,
      format: .webP,
      options: [.encodeCompressionQuality: 0.50]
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
        var rawData = try Data(contentsOf: sourceURL)
        // Ensure sticker is strictly under WhatsApp limit (500KB for animated, 100KB for static)
        let maxAllowed = options.animated ? Self.maxAnimatedWebPBytes : 98_000
        if rawData.count > maxAllowed {
          if let compressed = Self.recompressAnimatedWebP(data: rawData, maxBytes: maxAllowed) {
            rawData = compressed
          }
        }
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
        if trayURL.pathExtension.lowercased() == "png", let data = try? Data(contentsOf: trayURL), data.count <= 50_000 {
          trayBase64 = data.base64EncodedString()
        } else if let trayData = try? Data(contentsOf: trayURL),
                  let uiImage = SDImageWebPCoder.shared.decodedImage(with: trayData, options: nil),
                  let pngData = encodeTrayImage(uiImage: uiImage) {
          trayBase64 = pngData.base64EncodedString()
        } else if let (trayCG, _) = try? loadDownscaledImage(url: trayURL, maxDimension: 512),
                  let pngData = encodeTrayPNG(cgImage: trayCG) {
          trayBase64 = pngData.base64EncodedString()
        }
      }
    }
    if trayBase64.isEmpty {
      if let firstURL = try? resolveURL(options.stickerUris[0]) {
        if let data = try? Data(contentsOf: firstURL),
           let uiImage = SDImageWebPCoder.shared.decodedImage(with: data, options: nil),
           let pngData = encodeTrayImage(uiImage: uiImage) {
          trayBase64 = pngData.base64EncodedString()
        } else if let (firstCG, _) = try? loadDownscaledImage(url: firstURL, maxDimension: 512),
                  let pngData = encodeTrayPNG(cgImage: firstCG) {
          trayBase64 = pngData.base64EncodedString()
        }
      }
    }
    // Safety net: never allow trayBase64 to be empty
    if trayBase64.isEmpty {
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1.0
      let fallbackRenderer = UIGraphicsImageRenderer(size: CGSize(width: 96, height: 96), format: format)
      let fallbackImage = fallbackRenderer.image { ctx in
        UIColor.systemPink.setFill()
        ctx.fill(CGRect(x: 0, y: 0, width: 96, height: 96))
      }
      trayBase64 = fallbackImage.pngData()?.base64EncodedString() ?? ""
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
      pasteboard.setData(jsonData, forPasteboardType: "net.whatsapp.third-party.sticker-pack")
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
  @Field var fps: Int = 24
  @Field var encoderEngine: String = "libwebp"
}
