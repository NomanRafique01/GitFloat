/**
 * Lightweight live-reload dev runner for Tauri + Rust.
 * Serves `dist-tauri/` on http://127.0.0.1:1420 with SSE hot-reload,
 * watches `src/` for CSS (instant hot-swap) and TS/HTML/JS (rebuild + reload),
 * and runs `cargo run` in `src-tauri/`.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');
const DIST_TAURI = path.join(ROOT, 'dist-tauri');
const PORT = 1420;
const HOST = '127.0.0.1';
const NPM_CMD = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const FORCE_LOGIN = process.argv.includes('--login') || process.argv.includes('login');

const MIME_TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'application/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.png': 'image/png',
	'.ico': 'image/x-icon',
	'.svg': 'image/svg+xml',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
};

const RELOAD_CLIENT_SCRIPT = `
<script>
(() => {
  const es = new EventSource('/__dev_reload');
  es.addEventListener('css', () => {
    const stamp = Date.now();
    document.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
      const base = link.getAttribute('href').split('?')[0];
      link.setAttribute('href', base + '?t=' + stamp);
    });
  });
  es.addEventListener('reload', () => {
    window.location.reload();
  });
})();
</script>
`;

function runBuildSync() {
	const res = spawnSync(NPM_CMD, ['run', 'build:tauri-frontend'], {
		cwd: ROOT,
		stdio: 'inherit',
		shell: process.platform === 'win32',
	});
	return res.status === 0;
}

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

console.log('[dev-tauri] Building initial frontend...');
if (!runBuildSync()) {
	process.exit(1);
}

const sseClients = new Set();

function broadcast(eventName) {
	const payload = `event: ${eventName}\ndata: ${Date.now()}\n\n`;
	for (const res of sseClients) {
		try {
			res.write(payload);
		} catch {
			sseClients.delete(res);
		}
	}
}

const server = http.createServer((req, res) => {
	const urlPath = (req.url || '/').split('?')[0];

	if (urlPath === '/__dev_reload') {
		res.writeHead(200, {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache, no-store',
			Connection: 'keep-alive',
		});
		res.write(': connected\n\n');
		sseClients.add(res);
		req.on('close', () => sseClients.delete(res));
		return;
	}

	const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
	const filePath = path.normalize(path.join(DIST_TAURI, relPath));

	if (!filePath.startsWith(DIST_TAURI)) {
		res.writeHead(403);
		res.end('Forbidden');
		return;
	}

	fs.readFile(filePath, (err, data) => {
		if (err) {
			res.writeHead(404);
			res.end('Not found');
			return;
		}
		const ext = path.extname(filePath).toLowerCase();
		const mime = MIME_TYPES[ext] || 'application/octet-stream';
		res.writeHead(200, {
			'Content-Type': mime,
			'Cache-Control': 'no-store',
		});
		if (ext === '.html') {
			let html = data.toString('utf8');
			if (FORCE_LOGIN) {
				html = html.replace('</head>', '<script>window.__GITALPHA_FORCE_LOGIN__ = true;</script></head>');
			}
			html = html.replace('</body>', `${RELOAD_CLIENT_SCRIPT}</body>`);
			res.end(html);
		} else {
			res.end(data);
		}
	});
});

let debounceTimer = null;
let pendingCssOnly = true;
let building = false;
let rerunNeeded = false;

function triggerUpdate() {
	if (pendingCssOnly) {
		try {
			copyDir(path.join(SRC_DIR, 'styles'), path.join(DIST_TAURI, 'styles'));
			const webviewStylesSrc = path.join(SRC_DIR, 'webview', 'styles');
			if (fs.existsSync(webviewStylesSrc)) {
				copyDir(webviewStylesSrc, path.join(DIST_TAURI, 'webview', 'styles'));
			}
			console.log('[dev-tauri] CSS hot-swapped');
			broadcast('css');
			return;
		} catch (err) {
			console.error('[dev-tauri] CSS copy failed, falling back to full build:', err);
		}
	}

	if (building) {
		rerunNeeded = true;
		return;
	}
	building = true;
	console.log('[dev-tauri] Rebuilding frontend...');
	const child = spawn(NPM_CMD, ['run', 'build:tauri-frontend'], {
		cwd: ROOT,
		stdio: 'inherit',
		shell: process.platform === 'win32',
	});
	child.on('exit', (code) => {
		building = false;
		if (code === 0) {
			console.log('[dev-tauri] Reloading window');
			broadcast('reload');
		}
		if (rerunNeeded) {
			rerunNeeded = false;
			triggerUpdate();
		}
	});
}

let watcher = null;
let cargoProc = null;

function shutdown(code = 0) {
	if (debounceTimer) clearTimeout(debounceTimer);
	if (watcher) {
		watcher.close();
		watcher = null;
	}
	for (const client of sseClients) {
		try { client.end(); } catch {}
	}
	sseClients.clear();
	server.close();
	if (cargoProc && !cargoProc.killed) {
		cargoProc.kill();
	}
	process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

server.listen(PORT, HOST, () => {
	console.log(`[dev-tauri] Dev server listening at http://${HOST}:${PORT}`);
	if (FORCE_LOGIN) {
		console.log('[dev-tauri] Force login page enabled');
	}

	watcher = fs.watch(SRC_DIR, { recursive: true }, (_eventType, filename) => {
		if (!filename) return;
		const isCss = filename.toLowerCase().endsWith('.css');
		if (!isCss) pendingCssOnly = false;
		if (debounceTimer) clearTimeout(debounceTimer);
		debounceTimer = setTimeout(() => {
			const cssOnly = pendingCssOnly;
			pendingCssOnly = true;
			if (cssOnly) {
				pendingCssOnly = true;
			}
			pendingCssOnly = cssOnly;
			triggerUpdate();
			pendingCssOnly = true;
		}, 120);
	});

	cargoProc = spawn('cargo', ['run'], {
		cwd: path.join(ROOT, 'src-tauri'),
		stdio: 'inherit',
	});

	cargoProc.on('exit', (code) => {
		shutdown(code ?? 0);
	});
});
