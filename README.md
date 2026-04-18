# TraceDrop

Local-first Chrome extension for macOS that shows an in-page floating recorder, captures the current tab with microphone audio, collects console/runtime errors plus DevTools-grade network activity, and downloads one zip bundle at the end of the session.

## Stage 1 scope

- `WXT + React + TypeScript`
- Chrome MV3 extension
- macOS only
- current-tab capture only
- tab video + microphone audio
- console events
- runtime exceptions
- DevTools-grade network lifecycle capture through `chrome.debugger`
- local zip export

Out of scope in this version:

- cloud upload
- LLM analysis
- service URL or settings
- webcam capture

## Privacy model

Stage 1 is fully local:

- no backend
- no analytics
- no cloud upload
- no remote processing

The exported bundle stays on-device until the user chooses what to do with it.

Network exports are redacted by default:

- auth and cookie-style headers are replaced with `[REDACTED]`
- obvious secret-like query params are replaced with `[REDACTED]`
- request and response text previews are capped and sanitized
- binary payloads are not exported

## Project structure

- `wxt.config.ts`: manifest and WXT configuration
- `entrypoints/background.ts`: session orchestration and action click handling
- `entrypoints/content.tsx`: floating in-page recorder UI
- `entrypoints/offscreen/`: hidden media recorder document
- `lib/debugger-capture.ts`: DevTools protocol capture and normalization
- `lib/bundle.ts`: local zip assembly with `jszip`
- `lib/redaction.ts`: header, query, and preview redaction helpers

## Open source baseline

- [Code of Conduct](./CODE_OF_CONDUCT.md)
- [Contributing Guide](./CONTRIBUTING.md)
- [Security Policy](./SECURITY.md)
- [Changelog](./CHANGELOG.md)

## Getting started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Start WXT dev mode:

   ```bash
   npm run dev
   ```

3. Or build the extension directly:

   ```bash
   npm run build
   ```

4. Open `chrome://extensions`
5. Turn on Developer mode
6. Load the unpacked extension from either:
   - the repo during dev if WXT instructs you to use its dev output
   - `.output/chrome-mv3` after `npm run build`

## How the recorder works

1. Open the page where you want to reproduce a bug.
2. Click the extension toolbar action.
3. Click the extension action to open the floating recorder on that page.
4. Press `Start`.
5. Grant microphone access when Chrome asks.
6. Reproduce the issue.
7. Press `Stop`.
8. Save the archive locally.

The recorder warns near 8 minutes and auto-stops at 10 minutes.

When element outline mode is enabled:

- regular click: outline only
- `Alt` / `Option` + click: outline plus screenshot added to the final report

## Bundle contents

- `metadata/session.json`
- `media/recording.webm`
- `runtime/console.ndjson`
- `runtime/errors.ndjson`
- `network/requests.ndjson`
- `page/navigation.ndjson`
- `screenshots/index.ndjson`
- `screenshots/highlight-001.png` and later captures when you `Alt` / `Option`-click a highlighted element
- `README.txt`

## Scripts

- `npm run dev`: start WXT dev mode
- `npm run build`: create a production build in `.output/chrome-mv3`
- `npm run zip`: create a zipped production package
- `npm run compile`: run TypeScript without emitting files
- `npm test`: run automated tests
- `npm run test:watch`: run tests in watch mode
