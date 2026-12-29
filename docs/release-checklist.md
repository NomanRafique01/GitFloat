# Git Alpha Release Checklist

## Verification Gates
- [x] `npm run check` passes with zero syntax errors across main, preload, services, and renderer.
- [x] `npm test` passes all unit and integration tests (`GitService`, `RepoSessionStore`, `RepoWatcher`, `AppState`, error redaction).
- [x] `node tests/perf-harness.cjs` passes across empty, dirty/tagged, and detached HEAD repositories.
- [x] Security boundaries enforced: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, array-based `execFile` Git invocation, URL protocol sanitization (`http:`/`https:`), credential redaction in errors.
- [x] Idle policy verified: zero periodic polling timers, watcher disposal on project switch and `before-quit`, child-process cleanup on exit.

## Known Limitations
- Single active repository per window in v1.
- System `git` binary is required on `PATH` (not bundled).
- Windows packaging (`electron-builder` / installer) is left separate from the development tree until signing certificates are configured.
