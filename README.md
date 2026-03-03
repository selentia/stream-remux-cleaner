# Stream Remux Cleaner

[English](README.md) | [Korean](docs/README.ko.md)

![Verify](https://img.shields.io/badge/verify-pass-brightgreen)
![Coverage](https://img.shields.io/badge/coverage-96.41%25-brightgreen)
![Coverage Threshold](https://img.shields.io/badge/threshold-S%2FL%2FF%2085%25%20%7C%20B%2070%25-blue)

## Overview

Stream Remux Cleaner rebuilds video files whose extension does not match the real container format.

Typical case:

- file name says `.mp4`
- actual container is `MPEG-TS`

The app performs remux only (`-c copy`) and does not re-encode video or audio.

## Platform Support

- Official support: Windows 10/11 (x64)
- Release artifacts: portable `.exe`
- macOS/Linux builds are not officially supported

## Key Features

- Desktop app workflow for local files
- Multi-file queue processing
- Drag and drop and file picker input
- Automatic diagnostics:
  - extension vs actual format mismatch
  - TS-based container detection
  - timeline start offset warnings
- Completion summary per file:
  - format conversion result
  - size before and after
  - reduced size
  - processing time
  - output path

## Supported Input

- `.mp4`
- `.ts`
- `.mts`

## Output Mode

You can choose one of these modes in the app options:

- create `*.fixed.mp4`
- overwrite original file

## Quick Start (End Users)

1. Download the latest release build.
2. Launch `Stream Remux Cleaner.exe`.
3. Add files by drag and drop or `Add Files`.
4. Click `Start fix`.

## Trust & Security Notes

- Releases are built by GitHub Actions and published to GitHub Releases.
- The app analyzes and processes files locally without external network communication.
- Conversion is remux-only (`-c copy`) and does not re-encode video or audio.
- `Overwrite original` creates a temporary file first, then replaces the source file to reduce failure risk.
- FFmpeg/FFprobe executables are not committed to this repository, and dist builds verify downloaded archives with SHA256.
- Release assets include `.sha256` files for download verification.

Windows SHA256 check:

```powershell
certutil -hashfile "Stream Remux Cleaner.exe" SHA256
```

### FFmpeg Download & SHA256

- This project does not commit FFmpeg binaries to the repository.
- Dist builds prepare FFmpeg separately and require both `FFMPEG_WIN_ESSENTIALS_URL` and `FFMPEG_WIN_ESSENTIALS_SHA256`.
- Use a pinned version URL (for example, `.../builds/packages/ffmpeg-<version>-essentials_build.zip`) and update URL+SHA256 together.
- `FFMPEG_ALLOW_INSECURE_DOWNLOAD=1` skips verification and is not recommended.

## Build From Source

Requirements:

- Node.js 22.13+
- npm
- Windows 10/11 (x64)
- FFmpeg/FFprobe binaries downloaded by project scripts at dist time
- `FFMPEG_WIN_ESSENTIALS_URL` set to a pinned FFmpeg essentials archive URL (do not use mutable latest URL)
- `FFMPEG_WIN_ESSENTIALS_SHA256` set to the expected archive SHA256 (required unless explicitly opting out)

Commands:

```bash
npm install
npm run lint
npm run build
npm run dist
```

For secure dist builds, provide both `FFMPEG_WIN_ESSENTIALS_URL` and `FFMPEG_WIN_ESSENTIALS_SHA256` in your environment.

## Scripts

- `npm run dev`: watch build + run Electron
- `npm run build`: typecheck + compile + copy renderer assets
- `npm run dist`: production package build
- `npm run audit:prod`: audit runtime dependencies only (`--omit=dev`)
- `npm run audit:dist`: validate packaged output contents
- `npm run lint`: static lint checks
- `npm run test`: run Vitest in watch mode
- `npm run test:run`: run Vitest once
- `npm run test:ci`: run tests with verbose CI reporter
- `npm run test:coverage`: run tests with coverage report and threshold checks
- `npm run verify`: lint + typecheck + sync checks + coverage gate
- `npm run format`: format codebase with Prettier

Coverage is measured for core logic and stable interfaces (`src/core/**`, `src/main/settings.ts`, `src/main/preload.ts`,
`src/renderer/state/**`, `src/types/ipc.channels.ts`) with thresholds configured in `vitest.config.ts`.

## Packaging Notes

- Distribution target is Windows portable executable.
- Runtime binaries are bundled under `resources/bin/win` only.
- `resources/bin/win/*.exe` is intentionally not committed; binaries are prepared during `npm run dist`.
- FFmpeg source URL is pinned with `FFMPEG_WIN_ESSENTIALS_URL`, and archive integrity is verified with `FFMPEG_WIN_ESSENTIALS_SHA256`.
- Temporary opt-out is possible only with `FFMPEG_ALLOW_INSECURE_DOWNLOAD=1` (not recommended for CI/release).
- Source maps are excluded from packaged app output.

## License

- App: GPL-3.0-only
- Bundled FFmpeg: GPL terms
- Bundled Electron/Chromium notices: included in distribution

License texts are available from the app Help menu and from `licenses/`.
