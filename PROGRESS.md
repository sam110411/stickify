# PROGRESS.md — Stickify Development Log

Current Status: **Video Stickers & Export Flow Complete** (`v0.5.0`)  
Stack: React Native 0.86.2, Expo SDK 57 (strict TypeScript), Expo Router, Apple Vision, `UIVideoEditorController`, `AVFoundation`, `expo-sqlite`, Swift local modules  
Distribution: Unsigned IPAs compiled via GitHub Actions (`macos-26`), sideloaded & re-signed via SideStore  

---

## 1. Executive Summary

Stickify is an iOS-first, open-source sticker maker with zero backend, telemetry, ads, or accounts. All image processing (subject segmentation, transformations, styling, animated WebP encoding) executes 100% on-device.

As of version **v0.5.0**, the app supports:
1. Importing photos and on-device background removal with Apple Vision (`VNGenerateForegroundInstanceMaskRequest`).
2. Interactive photo sticker editor: canvas gestures, solid outline, glow, drop shadow, and aspect-ratio crop.
3. **Animated Video Stickers**: Direct video import, native iOS `UIVideoEditorController` trimming (up to 5s), frame extraction via `AVAssetImageGenerator`, and conversion to 512×512 animated WebP (≤ 500 KB) without manual canvas editing.
4. **Interactive Export & Save Prompt**: Replaced automatic Photos permission prompts with a prompt sheet offering **Export to WhatsApp**, **Save in Stickify**, and **Save to Photos**.
5. Permanent local sticker and pack management using SQLite and local document storage.
6. 1-tap WhatsApp Sticker Pack export complying with WhatsApp's third-party sticker specification for both static and animated packs, including automatic spoofing/padding for packs with fewer than 3 stickers.

---

## 2. Phase-by-Phase Progress

### Phase 0: Project Bootstrap & Build Pipeline — COMPLETED
- **Scaffold**: Initialized Expo SDK 57 app with strict TypeScript (`tsconfig.json`), Expo Router, and React Compiler enabled.
- **CI / CD Packaging**: Configured `.github/workflows/build-ios-unsigned.yml` running on macOS runners (`macos-26`). Compiles an unsigned release `.app` archive and packages it into `Stickify-unsigned.ipa` for direct sideloading and on-device re-signing via SideStore/AltStore.

### Phase 1: Native Vision Background Removal — COMPLETED
- **Module**: Built local Swift Expo Module (`modules/sticker-vision/`).
- **Algorithm**: Implemented `VNGenerateForegroundInstanceMaskRequest` (iOS 17+) to isolate subjects with clean alpha channel retention.
- **Resilience**: Handled permission checks, cancellation via `RequestRegistry`, memory bounds for high-res images, and graceful fallbacks.

### Phase 2: Photo Import & Ingestion — COMPLETED
- **Picker**: Integrated `expo-image-picker` with photo library permission handling.
- **Metadata**: Ingested dimensions, orientation, and source URIs without quality loss or color shifts.

### Phase 3: Interactive Sticker Editor — COMPLETED
- **Canvas & Gestures**: Smooth pan, pinch, and rotation gestures powered by `react-native-gesture-handler` and `react-native-reanimated`.
- **Styling Engine**: Remove background, Revert to original, Solid outline, Glow, Drop shadow, and Crop tool.
- **Export Prompt Integration**: Replaced immediate camera roll save with the unified ExportPromptModal.

### Phase 4: Local SQLite Library & Pack Management — COMPLETED
- **Database (`expo-sqlite`)**: `stickers` and `packs` tables with normalized indexes, foreign keys, and `is_animated` column tracking.
- **Persistent Storage (`expo-file-system`)**: Permanent storage in `${documentDirectory}stickify/stickers/` and `${documentDirectory}stickify/trays/` with dynamic runtime path evaluation.
- **Unified Home & Library UI**: Unified main screen (`src/app/(tabs)/index.tsx`) with segmented toggle (**All Stickers** | **Packs**), multi-select mode, and pack detail view (`src/app/pack/[id].tsx`).

### Phase 5: Native WhatsApp Export & Animated Video Stickers — COMPLETED
- **Video Sticker Functionality**:
  - Direct video import from photo library via `expo-image-picker`.
  - **Native iOS Trimming**: If video > 5 seconds, launches Apple's native `UIVideoEditorController` with `videoMaximumDuration = 5.0` seconds. Users can scrub and pick any 5-second window using iOS's native filmstrip handles.
  - **Animated WebP Conversion**: Reads trimmed video frames using `AVAssetImageGenerator` with `appliesPreferredTrackTransform = true`. Centers and crops each frame to 512×512 square, encodes frames via `SDImageWebPCoder`, and enforces WhatsApp's strict 500 KB limit with adaptive downsampling.
  - Automatically generates 96×96 PNG tray icons (≤ 50 KB).
  - Skips the manual image editor canvas for video stickers, converting directly.
- **WhatsApp Animated Compliance**:
  - Sets `"animated_sticker_pack": true` for animated sticker packs.
  - Streams raw WebP data directly to preserve animation frames without re-encoding.
  - Automatic duplicate padding spoofing for packs with < 3 stickers.
- **Interactive Export Prompt**:
  - Implemented `ExportPromptModal` for both photo and video stickers:
    1. **Export to WhatsApp** (1-tap direct export).
    2. **Save in Stickify** (saves to SQLite library).
    3. **Save to Photos** (optional user-triggered action).

---

## 3. Notable Fixes & Engineering Milestones

| **Direct Google libwebp Animated WebP Encoding** | SDImageWebPCoder lacked animation-level frame delta optimization, multi-pass analysis, and precision size targeting. | Replaced with native `AnimatedWebPEncoder` using Google `libwebp` (`WebPAnimEncoder`, `method=6`, `pass=10`, `thread_level=1`, `use_sharp_yuv=1`, `WebPValidateConfig()`). Employs Q100 test, 8-step binary search (0..100), and boundary sweep targeting centralized `495_000` byte budget. Decodes sequentially via `AVAssetReader` with authoritative PTS; selects Pareto-optimal candidate FPS (30/24/20/18/15/12) directly from source timeline. Preserves legacy SDWebImage path for A/B testing. |
| **Video Duration Clamped to <1s Glitched** | Synchronous `asset.duration` on `AVURLAsset` returned `0.0` in AVFoundation, causing `effectiveDuration` to evaluate to `0.5s` for every video. | Implemented `getVideoDuration` awaiting `asset.load(.duration)` with track fallbacks; updated `performVideoConversion` to preserve full trimmed length up to 5s. Added per-frame error resilience in `generator.images(for:)`. |
| **WhatsApp 500 KB Limit Rejection** | Multi-pass compression lacked a hard budget ceiling, returning >500 KB files under high video motion. | Implemented progressive tiered encoding (`encodeFramesUnderBudget`) targeting $\le 480$ KB, stepping down FPS (24 $\to$ 20 $\to$ 15 $\to$ 12 $\to$ 8) and quality down to 0.15; added automatic recompression for oversized WebP files during WhatsApp export. |
| **Empty Tray Icon on WhatsApp Export** | Decoding animated WebP for tray icon returned nil `cgImage`, causing empty `tray_image` in WhatsApp payload. | Rendered tray icon directly to 96×96 PNG via `UIGraphicsImageRenderer` from `UIImage` without requiring `cgImage`; added fallback placeholder rendering and registered pasteboard via both `setData` and `setItems`. |
| **Video Sticker FPS & Stuttering** | `AVAssetImageGenerator` had 0.05s keyframe tolerance causing repeated duplicate frames (~4–6 fps). | Set 0.02s tolerance; upgraded extraction pipeline to Swift `generator.images(for:)` AsyncSequence at **24 FPS** for ideal bit-rate distribution. |
| **Separate Photo vs Video Picker Prompt** | "+ Create Sticker" presented an ActionSheet asking "Photo Sticker" vs "Video Sticker". | Replaced with unified media picker directly opening iOS native gallery with `['images', 'videos']` enabled. |
| **Missing Pack Metadata on WhatsApp Export** | Unpackaged single stickers exported with hardcoded "Stickify Sticker" and "Stickify" author names. | Added `WhatsAppExportModal` and inline `ExportPromptModal` fields allowing users to specify custom **Sticker Pack Name** and **Sticker Pack Author**; automatically bypassed if sticker belongs to an existing pack. |
| **Video Sticker Trimming UI** | Creating a custom video trimmer in JS adds complexity and frame-scrubbing lag. | Used native iOS `UIVideoEditorController` via Swift module for Apple's built-in yellow handle trimmer. |
| **Premature Photos Permission Prompt** | Tapping save immediately requested camera roll access and wrote to Photos. | Replaced with `ExportPromptModal` prompting to export to WhatsApp or save in app. |
| **WhatsApp Export Failure** | iOS ImageIO lacks built-in WebP export writer in `CGImageDestination`. | Integrated `SDWebImageWebPCoder` for pure Swift static and animated WebP encoding. |
| **Tray Image Size Limit (> 51.2 KB)** | `UIGraphicsImageRenderer` defaulted to 3x screen scale, generating 288×288 PNGs. | Set `format.scale = 1.0` to lock output strictly to 96×96 pixels (~5–12 KB). |
| **Launch / Startup Crash** | `FileSystem.documentDirectory` evaluated at top-level module scope before bridge initialization. | Moved directory getters to dynamic on-demand functions and made database init resilient. |

---

## 4. Current Quality & Verification Metrics

- **Unit Tests**: `npm test` — **29/29 passing** across 4 test suites (`vision`, `editor-state`, `sticker-canvas`, `sticker-repository`).
- **Type Checking**: `npm run typecheck` — **0 errors** (TypeScript 6 strict mode).
- **Linting**: `npm run lint` — **0 errors, 0 warnings** (React Compiler & ESLint clean).
- **Metro Bundle Export**: `npx expo export --platform ios` — **Clean export (3.9 MB HBC bundle)**.

---

## 5. Next Steps (Phases 6–7)

1. **Phase 6: Polish & Native iOS Touches**
   - Incorporate iOS Liquid Glass (`expo-glass-effect`) accents into navigation headers and toolbar buttons.
   - Fine-tune haptic feedback patterns for canvas gestures and action completions.
   - Add spring transitions for modal presentations.

2. **Phase 7: Final Distribution & Documentation**
   - Update `README.md` with complete feature screenshots and SideStore installation guide.
   - Final release tag `v0.5.0` and automated IPA release artifact packaging.
