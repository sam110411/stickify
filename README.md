# Stickify

iOS-first, open-source sticker maker. Choose a photo → remove the background
on-device → edit → export/share. No ads, no accounts, no analytics, no backend.
All image processing stays on your iPhone.

Built with [Expo](https://expo.dev) (SDK 57), React Native 0.86, TypeScript
(strict) and [Expo Router](https://docs.expo.dev/router/introduction/).

## Development

```sh
npm install
npm run start       # Metro / Expo dev server
npm run ios         # requires macOS for a local simulator run
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint (eslint-config-expo)
npm test            # jest via jest-expo
```

## Building an installable IPA from Windows

There is no App Store distribution; artifacts are unsigned IPAs re-signed on
device by tools like [SideStore](https://sidestore.io) or AltStore.

**Why not EAS Build for device IPAs?** EAS always code-signs iOS device builds
and requires Apple Developer credentials — even internal/ad-hoc distribution
needs a paid account. SideStore instead needs a fully *unsigned* IPA that it
signs itself with the user's Apple ID. EAS remains configured in this repo
(`eas.json`) for development/simulator builds, but release artifacts are built
by GitHub Actions:

- `.github/workflows/build-ios-unsigned.yml`
  - runs on a macOS runner, `expo prebuild` + `pod install`
  - archives with `CODE_SIGNING_ALLOWED=NO`
  - zips the `.app` into `Stickify-unsigned.ipa` (`Payload/App.app`)
  - uploads it as a workflow artifact, and attaches it to the GitHub Release
    when you push a tag like `v0.1.0`

Install the resulting IPA with SideStore as usual.

## Privacy

Photos never leave the device. No tracking, telemetry, accounts, ads or cloud
processing — enforced by the absence of any networking/uploading code paths.

## License

See [LICENSE](./LICENSE).
