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
	fs.copyFileSync(path.join(src, file), path.join(dest, file));
}
