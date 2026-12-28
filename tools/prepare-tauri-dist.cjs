/**
 * Prepares a self-contained frontendDist directory (`dist-tauri/`) for Tauri v2
 * without altering `src/index.html`'s Electron-compatible relative paths.
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'dist-tauri');

function copyDir(src, dest) {
	fs.mkdirSync(dest, { recursive: true });
	for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
		const srcPath = path.join(src, entry.name);
		const destPath = path.join(dest, entry.name);
		if (entry.isDirectory()) {
			copyDir(srcPath, destPath);
		} else {
			fs.copyFileSync(srcPath, destPath);
		}
	}
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const indexHtml = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8')
	.replace(/\.\.\/dist\/webview\//g, './webview/')
	.replace(/\.\.\/assets\//g, './assets/');

fs.writeFileSync(path.join(outDir, 'index.html'), indexHtml, 'utf8');
copyDir(path.join(root, 'src', 'styles'), path.join(outDir, 'styles'));
copyDir(path.join(root, 'dist', 'webview'), path.join(outDir, 'webview'));

fs.mkdirSync(path.join(outDir, 'assets'), { recursive: true });
for (const asset of ['icon.png', 'icon.ico', 'wolfdark.png', 'wolfwhite.png']) {
	const srcAsset = path.join(root, 'assets', asset);
	if (fs.existsSync(srcAsset)) {
		fs.copyFileSync(srcAsset, path.join(outDir, 'assets', asset));
	}
}
