/**
 * Copies the `vscode` API shim package (tools/vscode-shim) into node_modules so
 * that verbatim-ported Git Graph backend files can `import * as vscode from 'vscode'`
 * at both compile time (tsc typeRoots/node resolution) and runtime (dist/backend js).
 * Run automatically via postinstall and before each build.
 */
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, 'vscode-shim');
const dest = path.join(__dirname, '..', 'node_modules', 'vscode');

fs.mkdirSync(dest, { recursive: true });
for (const file of fs.readdirSync(src)) {
	const sourceFile = path.join(src, file);
	const destinationFile = path.join(dest, file);
	if (fs.existsSync(destinationFile)) {
		const sourceRealPath = fs.realpathSync(sourceFile);
		const destinationRealPath = fs.realpathSync(destinationFile);
		const sameFile = process.platform === 'win32'
			? sourceRealPath.toLowerCase() === destinationRealPath.toLowerCase()
			: sourceRealPath === destinationRealPath;
		if (sameFile) continue;
	}
	fs.copyFileSync(sourceFile, destinationFile);
}
