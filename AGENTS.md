# AGENTS.md

## Project
iOS-first open-source sticker maker. No ads, subscriptions, accounts, analytics, tracking, backend, or cloud image processing.

## Stack
- React Native + latest stable Expo SDK
- TypeScript with strict mode
- Expo Router
- EAS Build for cloud builds when practical
- Small local Expo Modules in Swift for iOS-only/native features
- Target physical iPhone first; Android is not a current requirement

## Environment
- Primary development machine is Windows; assume no local Xcode/macOS.
- User installs IPAs with SideStore, which handles signing/re-signing.
- App is not intended for App Store distribution.
- Prefer workflows that can be executed from Windows or CI/cloud macOS.

## Architecture rules
- Keep UI/business logic in TypeScript unless native iOS APIs materially simplify the feature.
- For native code, prefer Expo Modules API + Swift.
- Do not depend on Expo Go once custom native code exists; use development/custom builds.
- Avoid direct edits to generated `ios/` files when a module/config plugin can express the change.
- No backend unless the user explicitly changes the product requirements.

## Core product flow
Choose photo → remove background → edit sticker → save/export/share.

## Native features
- Background removal must use Apple Vision on-device.
- Preserve alpha/transparency.
- iOS-specific visual features such as Liquid Glass should use real native APIs when available, with graceful fallbacks.
- WhatsApp integration should follow WhatsApp's official iOS sticker API/sample and validation rules.

## Data/privacy
- Images stay on-device.
- Store sticker files locally and persist only necessary metadata.
- Never add telemetry, ad SDKs, user accounts, or remote uploads.
- Never commit credentials, certificates, provisioning profiles, tokens, or secrets.

## Quality
- Prefer maintained official packages over third-party wrappers.
- Keep dependencies minimal.
- Run typecheck, lint, and relevant tests after meaningful changes.
- Handle permissions, cancellation, errors, large images, and unsupported OS versions explicitly.
- Do not leave buttons/features silently nonfunctional.

## Build/distribution
- First prove an unsigned/re-signable iOS IPA pipeline.
- Prefer EAS if it can produce the required artifact without Apple signing credentials.
- Otherwise use GitHub Actions/macOS as the packaging fallback.
- Release artifacts must be suitable for sideloading/re-signing with SideStore/AltStore.

## Scope
MVP: import photo, Vision background removal, basic transform editor, outline, transparent PNG export, local library, share sheet.
Next: sticker packs + WhatsApp export, polish, Liquid Glass, accessibility, GitHub Releases.
