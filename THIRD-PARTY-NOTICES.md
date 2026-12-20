# Quick Converter

Copyright (c) 2026 ai-freer

You may redistribute and modify Quick Converter's own code and documentation under the GNU General Public License, version 3 or (at your option) any later version (`GPL-3.0-or-later`). This software is provided without warranty. See `LICENSE` for the full terms.

## Third-party components

This is a local development build, not a public distribution release.

- Node.js: MIT, with bundled dependencies listed in `engine/NODE-LICENSE`. The native app uses this runtime for its local media worker.
- The legacy frontend uses Electron, React and React DOM under the MIT license.
- FFmpeg and FFprobe 9.1: static Apple Silicon builds from https://www.osxexperts.net/ . Binary SHA-256 values and download URLs are pinned in `vendor/manifest.json`. This build enables GPL and version 3 components including x264/x265. See the accompanying `COPYING.GPLv3` and `engine/manifest.json`.
- Public release builds use FFmpeg and FFprobe built from pinned sources by `npm run pack:release`. The release build produces the corresponding source archive alongside the app ZIP. See `docs/release.md`.

No video, audio, subtitle or cover files are uploaded by Quick Converter. The packaged app does not fetch runtime scripts, fonts, models or updates.
