# PROGRESS.md — Stickify Development Log

Current Status: **Phase 4 & 5 Complete** (`v0.4.0`)  
Stack: React Native 0.86.2, Expo SDK 57 (strict TypeScript), Expo Router, Apple Vision, `expo-sqlite`, Swift local modules  
Distribution: Unsigned IPAs compiled via GitHub Actions (`macos-26`), sideloaded & re-signed via SideStore  

---

## 1. Executive Summary

Stickify is an iOS-first, open-source sticker maker with zero backend, telemetry, ads, or accounts. All image processing (subject segmentation, transformations, styling, WebP encoding) executes 100% on-device.

As of version **v0.4.0**, the app supports:
1. Importing any photo from the device library.
2. Accurate on-device subject segmentation and background removal using Apple's Vision framework.
3. Interactive sticker editing: smooth dragging, pinching, rotating, solid outline, soft glow, drop shadow, and aspect-ratio cropping.
4. Saving transparent PNGs directly to the iOS Photos library.
5. Permanent local sticker and pack management using SQLite and the local app document directory.
6. 1-tap WhatsApp Sticker Pack export complying with WhatsApp's third-party sticker specification, including automatic spoofing/padding for packs with fewer than 3 stickers.

---

## 2. Phase-by-Phase Progress

### Phase 0: Project Bootstrap & Build Pipeline — COMPLETED
- **Scaffold**: Initialized Expo SDK 57 app with strict TypeScript (`tsconfig.json`), Expo Router, and React Compiler enabled.
- **CI / CD Packaging**: Configured `.github/workflows/build-ios-unsigned.yml` running on macOS runners (`macos-26`). Compiles an unsigned release `.app` archive and packages it into `Stickify-unsigned.ipa` for direct sideloading and on-device re-signing via SideStore/AltStore.
- **Verification**: Verified end-to-end on physical iPhone with release `v0.2.2`.

### Phase 1: Native Vision Background Removal — COMPLETED
- **Module**: Built local Swift Expo Module (`modules/sticker-vision/`).
- **Algorithm**: Implemented `VNGenerateForegroundInstanceMaskRequest` (iOS 17+) to isolate subjects with clean alpha channel retention.
- **Resilience**: Handled permission checks, cancellation via `RequestRegistry`, memory bounds for high-res images, and graceful fallbacks.

### Phase 2: Photo Import & Ingestion — COMPLETED
- **Picker**: Integrated `expo-image-picker` with photo library permission handling.
- **Metadata**: Ingested dimensions, orientation, and source URIs without quality loss or color shifts.

### Phase 3: Interactive Sticker Editor — COMPLETED
- **Canvas & Gestures**:
  - Transparent checkerboard canvas.
  - Smooth pan, pinch, and rotation gestures powered by `react-native-gesture-handler` and `react-native-reanimated`.
  - Eliminated gesture release flashing and rotation mirroring bugs.
- **Styling Engine**:
  - **Remove Background**: Toggles Vision mask with fresh on-demand execution.
  - **Revert to Original**: Restores unsegmented photo without losing user crop or placement.
  - **Solid Outline**: Crisp silhouette stroke rendered identically on preview canvas and exported output.
  - **Glow**: Soft feathered illumination around sticker contours.
  - **Drop Shadow**: CoreImage-based shadow rendering.
  - **Crop Tool**: Aspect-ratio preserving cropping modal with live frame adjustment.
- **Export**: Full-resolution transparent PNG export to iOS Photos (`expo-media-library`).

### Phase 4: Local SQLite Library & Pack Management — COMPLETED
- **Database (`expo-sqlite`)**:
  - `stickers` table: `id`, `file_path`, `width`, `height`, `emojis`, `pack_id`, `created_at`.
  - `packs` table: `id`, `name`, `author`, `tray_image_path`, `created_at`, `updated_at`.
  - Normalized indexes and foreign keys.
- **Persistent Storage (`expo-file-system`)**:
  - Permanent storage in `${documentDirectory}stickify/stickers/` and `${documentDirectory}stickify/trays/`.
  - Dynamic runtime path evaluation preventing startup race conditions.
- **Unified Home & Library UI**:
  - Unified main screen (`src/app/(tabs)/index.tsx`) with segmented toggle: **All Stickers** | **Packs**.
  - Multi-select mode: bulk delete and bulk add-to-pack.
  - In-pack "+ Add Stickers" selector modal (`SelectStickersModal.tsx`).
  - Pack Detail screen (`src/app/pack/[id].tsx`) with custom tray icon setting, sticker management, and WhatsApp export CTA.

### Phase 5: Native WhatsApp Export & Spoofing — COMPLETED
- **Format Compliance**:
  - WebP conversion: 512×512 transparent WebP encoded via `SDImageWebPCoder` at 1x scale (`target ≤ 100 KB`).
  - Tray Icon: 96×96 PNG at 1x scale (`target ≤ 50 KB`).
- **< 3 Sticker Spoofing**:
  - WhatsApp enforces a strict 3-sticker minimum during import validation.
  - The native Swift exporter automatically pads packs containing 1 or 2 stickers with duplicate entries, allowing single-sticker packs to import successfully.
- **Pasteboard & URL Scheme**:
  - Writes structured JSON to `UIPasteboard.general` under `net.whatsapp.third-party.sticker-pack`.
  - Triggers `whatsapp://stickerPack` with scheme registered in `LSApplicationQueriesSchemes`.

---

## 3. Notable Fixes & Engineering Milestones

| Issue | Root Cause | Resolution |
|---|---|---|
| **WhatsApp Export Failure** | iOS ImageIO lacks a built-in WebP export writer in `CGImageDestination`. | Switched to `SDWebImageWebPCoder` (already linked via `expo-image`) for pure Swift WebP encoding. |
| **Tray Image Size Limit (> 51.2 KB)** | `UIGraphicsImageRenderer` defaulted to 3x screen scale, generating 288×288 PNGs. | Set `format.scale = 1.0` on renderer format to lock output strictly to 96×96 pixels (~5–12 KB). |
| **Packs Section Crash** | Unsupported SF Symbol name (`square.stack.3d.up`) and unguarded undefined image URIs. | Switched to universal `"square.stack.fill"` and added non-null guards before passing URIs to `Image`. |
| **Launch / Startup Crash** | `FileSystem.documentDirectory` evaluated at top-level module scope before bridge initialization. | Moved directory getters to dynamic on-demand functions and made database init resilient. |
| **Gesture Flashing & Mirroring** | Reanimated shared values reset on release; inverted rotation angle passed to renderer. | Preserved active transform matrix across gesture state changes; normalized rotation coordinates. |
| **Crop Distortion** | Letterbox mismatch between container frame and image aspect ratio. | Calculated exact dimensions via `Image.getSize` to anchor crop frame to actual image bounds. |

---

## 4. Current Quality & Verification Metrics

- **Unit Tests**: `npm test` — **27/27 passing** across 4 test suites (`vision`, `editor-state`, `sticker-canvas`, `sticker-repository`).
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
   - Verify `LICENSE` (GPL-3.0) and on-device privacy guarantees.
   - Final release tag and automated IPA release artifact packaging.
