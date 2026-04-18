# Contributing

Thanks for helping improve TraceDrop.

## Before You Start

- Read the [Code of Conduct](./CODE_OF_CONDUCT.md).
- Open an issue before large changes so we can align on scope and direction.
- Never include real secrets, cookies, auth tokens, or private customer data in tests, fixtures, screenshots, or bug reports.

## Local Setup

```bash
npm install
npm run compile
npm test
npm run build
```

Load the unpacked extension from `.output/chrome-mv3` after a build.

## Pull Request Guidelines

- Keep pull requests focused and easy to review.
- Include tests for pure logic changes when practical.
- Update docs when user-facing behavior changes.
- Call out privacy or permission changes explicitly.
- Prefer small refactors over broad rewrites unless the rewrite is clearly safer.

## Coding Notes

- TypeScript is the source of truth.
- The extension is local-first; avoid introducing cloud dependencies into Stage 1 paths.
- Redaction and privacy behavior should be treated as product-critical.
- Browser-specific APIs should stay isolated behind small modules when possible.

## Testing

Run these before opening a PR:

```bash
npm run compile
npm test
npm run build
```

If you change Chrome API behavior, also do one manual extension pass in Chrome.
