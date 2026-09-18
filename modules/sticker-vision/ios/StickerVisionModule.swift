import AVFoundation
import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import ImageIO
import os
import Photos
import QuartzCore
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
    var totalDurationMs: Int32 = 0
    if let decodedFrames = try? AnimatedWebPEncoder.decodeAnimatedWebPData(
      data,
      width: &width,
      height: &height,
      totalDurationMs: &totalDurationMs
    ), !decodedFrames.isEmpty {
      let endMs = totalDurationMs > 0 ? totalDurationMs : 5000
      if let result = try? AnimatedWebPEncoder.searchBestQuality(
        with: decodedFrames,
        width: width,
        height: height,
        endTimestampMs: endMs,
        maxBytes: UInt(maxBytes),
        minQuality: 0.0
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
    duration: Double,
    maxCandidateFps: Int
  ) async throws -> (frames: [DecodedSourceFrame], sourceFps: Double, effectiveCandidates: [Int]) {
    let tracks = try await asset.loadTracks(withMediaType: .video)
    guard let videoTrack = tracks.first else {
      throw StickerVisionError.decodeFailed
    }

    let nominalFps = (try? await videoTrack.load(.nominalFrameRate)) ?? 30.0
    let initialSourceFps = (nominalFps.isNaN || nominalFps <= 0.0) ? 30.0 : Double(nominalFps)
    let preferredTransform = (try? await videoTrack.load(.preferredTransform)) ?? .identity

    let decodeStartTime = CACurrentMediaTime()

    let ptsScanStartTime = CACurrentMediaTime()
    // Pass 1: Fast sequential scan to collect exact source presentation timestamps (PTS)
    // outputSettings: nil reads compressed packets directly from the container WITHOUT pixel decoding (~5ms)
    var sourcePtsList: [Double] = []
    do {
      let reader1 = try AVAssetReader(asset: asset)
      let startTime = CMTime(seconds: requestedStart, preferredTimescale: 600)
      let durationTime = CMTime(seconds: duration, preferredTimescale: 600)
      reader1.timeRange = CMTimeRange(start: startTime, duration: durationTime)

      let trackOutput1 = AVAssetReaderTrackOutput(track: videoTrack, outputSettings: nil)
      trackOutput1.alwaysCopiesSampleData = false

      if reader1.canAdd(trackOutput1) {
        reader1.add(trackOutput1)
        if reader1.startReading() {
          while reader1.status == .reading {
            guard let sampleBuffer = trackOutput1.copyNextSampleBuffer() else { break }
            let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
            let relativePtsSec = CMTimeGetSeconds(pts) - requestedStart
            if relativePtsSec < -0.05 { continue }
            if relativePtsSec > duration + 0.05 { break }
            sourcePtsList.append(max(0.0, relativePtsSec))
          }
        }
      }
    } catch {
      // Pass 1 error handled below
    }

    // Crucial: Compressed packets may arrive in decode order (DTS), sort to ensure chronological PTS
    sourcePtsList.sort()
    let ptsScanDuration = CACurrentMediaTime() - ptsScanStartTime

    // Determine effective source cadence from decoded PTS (VFR-safe)
    let effectiveSourceFps: Double
    if sourcePtsList.count >= 2, let first = sourcePtsList.first, let last = sourcePtsList.last, (last - first) > 0.05 {
      effectiveSourceFps = Double(sourcePtsList.count - 1) / (last - first)
    } else {
      effectiveSourceFps = initialSourceFps
    }

    // Clamped candidate FPS list: strictly <= effectiveSourceFps + 0.5 (prevent upsampling low-FPS source)
    let maxAllowed = min(Double(maxCandidateFps), effectiveSourceFps + 0.5)
    let allTiers = [30, 24, 20, 18, 15, 12, 10, 8]
    let candidateFpsList = allTiers.filter { Double($0) <= maxAllowed }
    let effectiveCandidates = candidateFpsList.isEmpty ? [allTiers.last!] : candidateFpsList

    // Determine the exact required presentation timestamps needed across all candidate timelines
    var requiredPtsSet = Set<Double>()
    if !sourcePtsList.isEmpty {
      for candidateFps in effectiveCandidates {
        let count = max(6, Int(round(duration * Double(candidateFps))))
        let step = duration / Double(count)
        for i in 0..<count {
          let targetSec = Double(i) * step
          var bestPts = sourcePtsList[0]
          var minDiff = abs(sourcePtsList[0] - targetSec)
          for pts in sourcePtsList {
            let diff = abs(pts - targetSec)
            if diff < minDiff {
              minDiff = diff
              bestPts = pts
            }
          }
          requiredPtsSet.insert(bestPts)
        }
      }
    }
    let sortedRequiredPts = Array(requiredPtsSet).sorted()

    var decodedFrames: [DecodedSourceFrame] = []
    let bgraStartTime = CACurrentMediaTime()

    // Pass 2: Sequential AVAssetReader decompression - ONLY render needed candidate frames by timestamp proximity
    do {
      let reader2 = try AVAssetReader(asset: asset)
      let startTime = CMTime(seconds: requestedStart, preferredTimescale: 600)
      let durationTime = CMTime(seconds: duration, preferredTimescale: 600)
      reader2.timeRange = CMTimeRange(start: startTime, duration: durationTime)

      let outputSettings: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
      ]
      let trackOutput2 = AVAssetReaderTrackOutput(track: videoTrack, outputSettings: outputSettings)
      trackOutput2.alwaysCopiesSampleData = false

      if reader2.canAdd(trackOutput2) {
        reader2.add(trackOutput2)
        if reader2.startReading() {
          while reader2.status == .reading {
            guard let sampleBuffer = trackOutput2.copyNextSampleBuffer() else { break }
            let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
            let relativePtsSec = CMTimeGetSeconds(pts) - requestedStart

            if relativePtsSec < -0.05 { continue }
            if relativePtsSec > duration + 0.05 { break }
            let cleanPts = max(0.0, relativePtsSec)

            // Check timestamp proximity: match within 1.5ms to any required PTS
            let isNeeded = sortedRequiredPts.isEmpty || sortedRequiredPts.contains { abs($0 - cleanPts) < 0.0015 }
            if isNeeded {
              autoreleasepool {
                if let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer),
                   let rgbaData = renderPixelBufferToRGBA(
                     pixelBuffer: pixelBuffer,
                     transform: preferredTransform,
                     targetDimension: 512.0
                   ) {
                  decodedFrames.append(DecodedSourceFrame(ptsSec: cleanPts, rgbaData: rgbaData))
                }
              }
            }
          }
        }
      }
    } catch {
      // Fall through to fallback
    }

    decodedFrames.sort { $0.ptsSec < $1.ptsSec }
    let bgraDuration = CACurrentMediaTime() - bgraStartTime

    // Emergency Fallback to AVAssetImageGenerator if AVAssetReader produced no frames
    if decodedFrames.isEmpty {
      let generator = AVAssetImageGenerator(asset: asset)
      generator.appliesPreferredTrackTransform = true
      generator.requestedTimeToleranceBefore = .zero
      generator.requestedTimeToleranceAfter = .zero

      let sampleCount = max(8, Int(duration * min(30.0, effectiveSourceFps)))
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

    let decodeDuration = CACurrentMediaTime() - decodeStartTime
    #if DEBUG
    print(String(format: "[WebP] PTS scan: %.3fs (ptsCount=%d) | BGRA render: %.3fs (rendered=%d) | sourceFps=%.2f | totalDecode=%.2fs",
                 ptsScanDuration,
                 sourcePtsList.count,
                 bgraDuration,
                 decodedFrames.count,
                 effectiveSourceFps,
                 decodeDuration))
    #endif

    return (frames: decodedFrames, sourceFps: effectiveSourceFps, effectiveCandidates: effectiveCandidates)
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

      frames.append(AnimatedWebPFrame(
        rgbaData: bestFrame.rgbaData,
        timestampMs: timestampMs
      ))
    }

    return frames
  }

  static func tierThresholdQuality(for fps: Int) -> Float {
    switch fps {
    case 30: return 42.0
    case 24: return 32.0
    case 20: return 25.0
    case 18: return 20.0
    case 15: return 15.0
    case 12: return 12.0
    case 10: return 10.0
    case 8:  return 5.0
    default: return 5.0
    }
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

    let conversionStartTime = CACurrentMediaTime()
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

    let maxRequestedFps = min(30, max(8, options.fps > 0 ? options.fps : 30))

    // 1. Decode source video, calculate PTS cadence, and render only needed frames
    let (sourceFrames, sourceFps, effectiveCandidates) = try await decodeSourceFrames(
      asset: asset,
      requestedStart: requestedStart,
      duration: effectiveDuration,
      maxCandidateFps: maxRequestedFps
    )

    guard !sourceFrames.isEmpty else {
      throw StickerVisionError.decodeFailed
    }

    let totalMs = Int32(round(effectiveDuration * 1000.0))

    // 2. Candidate frames cache to avoid rebuilding and duplicate allocations
    var candidateFramesCache: [Int: [AnimatedWebPFrame]] = [:]
    func getCandidateFrames(fps: Int) -> [AnimatedWebPFrame] {
      if let cached = candidateFramesCache[fps] {
        return cached
      }
      let frames = buildCandidateFrames(
        sourceFrames: sourceFrames,
        candidateFps: fps,
        duration: effectiveDuration
      )
      candidateFramesCache[fps] = frames
      return frames
    }

    // 3. Fast search encoder helper (method = 3, minimize_size = 0, sharpYUV = 0, pass = 1)
    func fastEncode(frames: [AnimatedWebPFrame], quality: Float) -> Data? {
      return try? AnimatedWebPEncoder.encode(
        frames,
        width: 512,
        height: 512,
        endTimestampMs: totalMs,
        quality: quality,
        method: 3,
        pass: 1,
        preset: .picture,
        minimizeSize: false,
        sharpYUV: false,
        threadLevel: 1
      )
    }

    // 4. Final high-effort encoder helper (method = 5, minimize_size = 0, sharpYUV = 1, pass = 1)
    func finalEncode(frames: [AnimatedWebPFrame], quality: Float) -> Data? {
      return try? AnimatedWebPEncoder.encode(
        frames,
        width: 512,
        height: 512,
        endTimestampMs: totalMs,
        quality: quality,
        method: 5,
        pass: 1,
        preset: .picture,
        minimizeSize: false,
        sharpYUV: true,
        threadLevel: 1
      )
    }

    // 5. Stage 1: Fast FPS eligibility probes (descending order)
    var winningFps: Int? = nil
    var winningProbeThreshold: Float = 0.0

    let probesStartTime = CACurrentMediaTime()
    for candidateFps in effectiveCandidates {
      let probeQ = Self.tierThresholdQuality(for: candidateFps)
      let candidateFrames = getCandidateFrames(fps: candidateFps)

      let t0 = CACurrentMediaTime()
      guard let fastData = fastEncode(frames: candidateFrames, quality: probeQ) else {
        continue
      }
      let tElapsed = CACurrentMediaTime() - t0
      let passed = fastData.count <= Self.maxAnimatedWebPBytes

      #if DEBUG
      print(String(format: "[WebP] probe %dfps q=%.1f frames=%d fastSize=%d time=%.3fs %@",
                   candidateFps, probeQ, candidateFrames.count, fastData.count, tElapsed, passed ? "PASS" : "FAIL"))
      #endif

      if passed {
        winningFps = candidateFps
        winningProbeThreshold = probeQ
        break
      }
    }

    if winningFps == nil {
      let fallbackFps = effectiveCandidates.last ?? 8
      winningFps = fallbackFps
      winningProbeThreshold = 5.0
    }
    let probesDuration = CACurrentMediaTime() - probesStartTime

    guard let selectedFps = winningFps else {
      throw StickerVisionError.encodeFailed
    }
    let selectedFrames = getCandidateFrames(fps: selectedFps)

    // 6. Stage 2: Approximate Quality Search with FAST Encoder
    let searchStartTime = CACurrentMediaTime()
    var fastQEstimate: Float = winningProbeThreshold
    var fastSizeEstimate: Int = 0

    // Test Q100 with FAST encoder first
    let q100Start = CACurrentMediaTime()
    if let q100Data = fastEncode(frames: selectedFrames, quality: 100.0) {
      let q100Elapsed = CACurrentMediaTime() - q100Start
      #if DEBUG
      print(String(format: "[WebP] fast-search %dfps q=100.0 fastSize=%d time=%.3fs",
                   selectedFps, q100Data.count, q100Elapsed))
      #endif
      if q100Data.count <= 475_000 {
        fastQEstimate = 100.0
        fastSizeEstimate = q100Data.count
      }
    }

    // If Q100 exceeded 475_000, 5-step binary search with FAST encoder targeting ~470_000 bytes
    if fastQEstimate < 99.5 {
      var low = winningProbeThreshold
      var high: Float = 100.0
      let targetFastBytes = 470_000

      for iter in 0..<5 {
        let mid = (low + high) / 2.0
        let stepStart = CACurrentMediaTime()
        guard let midData = fastEncode(frames: selectedFrames, quality: mid) else { break }
        let stepElapsed = CACurrentMediaTime() - stepStart
        #if DEBUG
        print(String(format: "[WebP] fast-search %dfps step=%d q=%.1f fastSize=%d time=%.3fs",
                     selectedFps, iter + 1, mid, midData.count, stepElapsed))
        #endif

        if midData.count <= targetFastBytes {
          fastQEstimate = mid
          fastSizeEstimate = midData.count
          low = mid
        } else {
          high = mid
        }
      }
    }
    let searchDuration = CACurrentMediaTime() - searchStartTime

    // 7. Stage 3: High-Effort Final Encodes (Hard limit: 1 to 3 encodes)
    let finalPhaseStartTime = CACurrentMediaTime()
    var finalResultData: Data? = nil
    var finalResultQuality: Float = fastQEstimate
    var finalEncodeCount = 0

    // Final Encode #1
    let f1Start = CACurrentMediaTime()
    guard let final1Data = finalEncode(frames: selectedFrames, quality: fastQEstimate) else {
      throw StickerVisionError.encodeFailed
    }
    finalEncodeCount += 1
    let f1Elapsed = CACurrentMediaTime() - f1Start
    let size1 = final1Data.count
    #if DEBUG
    print(String(format: "[WebP] FINAL #1 %dfps q=%.1f size=%d time=%.3fs (budget=%d)",
                 selectedFps, fastQEstimate, size1, f1Elapsed, Self.maxAnimatedWebPBytes))
    #endif

    if (size1 <= Self.maxAnimatedWebPBytes && size1 >= 440_000) ||
       (size1 <= Self.maxAnimatedWebPBytes && fastQEstimate >= 99.5) {
      // 1 final encode is sufficient!
      finalResultData = final1Data
      finalResultQuality = fastQEstimate
    } else if size1 > Self.maxAnimatedWebPBytes {
      // Over budget: reduce quality using ~6500 bytes/Q slope
      let deltaBytes = size1 - 480_000
      let deltaQ = max(1.5, Float(deltaBytes) / 6500.0)
      let q2 = max(5.0, fastQEstimate - deltaQ)

      let f2Start = CACurrentMediaTime()
      if let final2Data = finalEncode(frames: selectedFrames, quality: q2) {
        finalEncodeCount += 1
        let f2Elapsed = CACurrentMediaTime() - f2Start
        let size2 = final2Data.count
        #if DEBUG
        print(String(format: "[WebP] FINAL #2 %dfps q=%.1f size=%d time=%.3fs",
                     selectedFps, q2, size2, f2Elapsed))
        #endif

        if size2 <= Self.maxAnimatedWebPBytes {
          finalResultData = final2Data
          finalResultQuality = q2
        } else {
          // Both size1 and size2 over budget; interpolate for #3
          let slope = max(2000.0, Float(size1 - size2) / max(0.5, fastQEstimate - q2))
          let q3 = max(5.0, q2 - Float(size2 - 475_000) / slope)
          let f3Start = CACurrentMediaTime()
          if let final3Data = finalEncode(frames: selectedFrames, quality: q3) {
            finalEncodeCount += 1
            let f3Elapsed = CACurrentMediaTime() - f3Start
            #if DEBUG
            print(String(format: "[WebP] FINAL #3 %dfps q=%.1f size=%d time=%.3fs",
                         selectedFps, q3, final3Data.count, f3Elapsed))
            #endif
            if final3Data.count <= Self.maxAnimatedWebPBytes {
              finalResultData = final3Data
              finalResultQuality = q3
            }
          }
        }
      }
    } else {
      // size1 < 440_000 and fastQEstimate < 99.5: Room to increase quality
      let deltaBytes = 485_000 - size1
      let deltaQ = min(100.0 - fastQEstimate, max(1.5, Float(deltaBytes) / 7000.0))
      let q2 = fastQEstimate + deltaQ

      let f2Start = CACurrentMediaTime()
      if let final2Data = finalEncode(frames: selectedFrames, quality: q2) {
        finalEncodeCount += 1
        let f2Elapsed = CACurrentMediaTime() - f2Start
        let size2 = final2Data.count
        #if DEBUG
        print(String(format: "[WebP] FINAL #2 %dfps q=%.1f size=%d time=%.3fs",
                     selectedFps, q2, size2, f2Elapsed))
        #endif

        if size2 <= Self.maxAnimatedWebPBytes {
          finalResultData = final2Data
          finalResultQuality = q2
        } else {
          // size1 was under budget, size2 was over budget; interpolate for #3
          let fraction = Float(485_000 - size1) / Float(max(1, size2 - size1))
          let q3 = fastQEstimate + fraction * (q2 - fastQEstimate)
          let f3Start = CACurrentMediaTime()
          if let final3Data = finalEncode(frames: selectedFrames, quality: q3) {
            finalEncodeCount += 1
            let f3Elapsed = CACurrentMediaTime() - f3Start
            #if DEBUG
            print(String(format: "[WebP] FINAL #3 %dfps q=%.1f size=%d time=%.3fs",
                         selectedFps, q3, final3Data.count, f3Elapsed))
            #endif
            if final3Data.count <= Self.maxAnimatedWebPBytes {
              finalResultData = final3Data
              finalResultQuality = q3
            } else {
              finalResultData = final1Data
              finalResultQuality = fastQEstimate
            }
          } else {
            finalResultData = final1Data
            finalResultQuality = fastQEstimate
          }
        }
      } else {
        finalResultData = final1Data
        finalResultQuality = fastQEstimate
      }
    }

    var finalData: Data
    if let result = finalResultData, result.count <= Self.maxAnimatedWebPBytes {
      finalData = result
    } else if let safeData = finalEncode(frames: selectedFrames, quality: 10.0), safeData.count <= Self.maxAnimatedWebPBytes {
      finalEncodeCount += 1
      finalData = safeData
      finalResultQuality = 10.0
    } else {
      throw StickerVisionError.encodeFailed
    }

    let finalPhaseDuration = CACurrentMediaTime() - finalPhaseStartTime
    let totalConversionElapsed = CACurrentMediaTime() - conversionStartTime

    #if DEBUG
    print(String(format: "[WebP] SUMMARY: probes=%.2fs fastSearch=%.2fs finalEncodes=%d (%.2fs) | TOTAL=%.2fs | fps=%d q=%.1f size=%d bytes",
                 probesDuration, searchDuration, finalEncodeCount, finalPhaseDuration, totalConversionElapsed, selectedFps, finalResultQuality, finalData.count))
    #endif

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
      "frameCount": selectedFrames.count,
      "size": finalData.count,
      "isAnimated": true,
      "fps": selectedFps,
      "quality": Double(finalResultQuality),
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
