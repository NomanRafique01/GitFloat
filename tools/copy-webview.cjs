/**
 * Copies hand-written webview scripts (bootstrap.js, shell.js) and the vendored
 * stylesheets into dist/webview. tsc only emits compiled .ts output.
 */
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'src', 'webview');
const dest = path.join(__dirname, '..', 'dist', 'webview');

for (const file of ['bootstrap.js', 'shell.js', 'tauri-bridge.js', 'onboarding.js']) {
	fs.copyFileSync(path.join(src, file), path.join(dest, file));
}

const stylesSrc = path.join(src, 'styles');
const stylesDest = path.join(dest, 'styles');
fs.mkdirSync(stylesDest, { recursive: true });
for (const file of fs.readdirSync(stylesSrc)) {
	if (file.endsWith('.css')) {
		fs.copyFileSync(path.join(stylesSrc, file), path.join(stylesDest, file));
	}
}
