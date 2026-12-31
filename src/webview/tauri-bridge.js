/**
 * Git Alpha Tauri v2 Bridge — maps `window.gitalpha` to Tauri IPC (`__TAURI__`)
 * when running inside Tauri, leaving Electron's preload untouched.
 */
(function () {
	'use strict';

	if (typeof window.gitalpha !== 'undefined') return;
	var tauri = window.__TAURI__;
	if (!tauri || !tauri.core || typeof tauri.core.invoke !== 'function') return;

	var invoke = tauri.core.invoke;
	var listen = tauri.event && typeof tauri.event.listen === 'function'
		? tauri.event.listen
		: function () { return Promise.resolve(function () {}); };

	var allowedEvents = { 'session:state': true };

	function subscribe(eventName, callback, transform) {
		if (typeof callback !== 'function') return function () {};
		var unlistenFn = null;
		var disposed = false;

		listen(eventName, function (event) {
			if (disposed) return;
			callback(transform ? transform(event.payload) : event.payload);
		}).then(function (unlisten) {
			if (disposed) {
				unlisten();
			} else {
				unlistenFn = unlisten;
			}
		}).catch(function () {});

		return function () {
			disposed = true;
			if (unlistenFn) {
				unlistenFn();
				unlistenFn = null;
			}
		};
	}

	var INITIAL_CACHE_KEY = '__gitalpha_initial_gg_state__';
	var ggResponseListeners = [];
	var pendingGGResponses = [];

	listen('gg:response', function (event) {
		if (ggResponseListeners.length === 0) {
			pendingGGResponses.push(event.payload);
			return;
		}
		for (var i = 0; i < ggResponseListeners.length; i++) {
			ggResponseListeners[i](event.payload);
		}
	}).catch(function () {});

	function refreshInitialCache(result) {
		if (!result || !result.root) return result;
		return invoke('gg_initial_state').then(function (fresh) {
			try {
				window.sessionStorage.setItem(INITIAL_CACHE_KEY, JSON.stringify(fresh));
			} catch (_) {}
			return result;
		}).catch(function () { return result; });
	}

	window.gitalpha = {
		getState: function () { return invoke('app_get_state'); },
		getGitStatus: function () { return invoke('app_get_git_status'); },
		chooseProject: function () { return invoke('project_choose').then(refreshInitialCache); },
		openLastProject: function () { return invoke('project_open_last').then(refreshInitialCache); },
		refreshProject: function () { return invoke('project_refresh'); },
		getCommits: function (options) { return invoke('git_get_commits', { options: options }); },
		loadMoreCommits: function () { return invoke('git_load_more'); },
		setFilters: function (filters) { return invoke('git_set_filters', { filters: filters }); },
		getCommitDetails: function (commitHash) { return invoke('git_get_commit_details', { commitHash: commitHash }); },
		getFileDiff: function (commitHash, filePath, oldPath) {
			return invoke('git_get_file_diff', { commitHash: commitHash, filePath: filePath, oldPath: oldPath });
		},
		fetchRemotes: function (prune) { return invoke('git_fetch', { prune: prune !== false }); },
		checkoutTarget: function (target) { return invoke('git_checkout', { target: target }); },
		createBranch: function (name, startPoint, checkout) {
			return invoke('git_create_branch', { name: name, startPoint: startPoint, checkout: Boolean(checkout) });
		},
		deleteBranch: function (name, force) {
			return invoke('git_delete_branch', { name: name, force: Boolean(force) });
		},
		cherryPickCommit: function (commitHash) { return invoke('git_cherry_pick', { commitHash: commitHash }); },
		revertCommit: function (commitHash) { return invoke('git_revert', { commitHash: commitHash }); },
		resetToCommit: function (commitHash, mode) {
			return invoke('git_reset', { commitHash: commitHash, mode: mode || 'mixed' });
		},
		openProjectFolder: function (projectPath) { return invoke('shell_open_path', { projectPath: projectPath }); },
		openExternalUrl: function (url) { return invoke('shell_open_external', { url: url }); },
		openTerminal: function () { return invoke('shell_open_terminal'); },
		copyText: function (text) { return invoke('clipboard_write', { text: text }); },
		readText: function () { return invoke('clipboard_read'); },
		minimize: function () { return invoke('window_minimize'); },
		toggleMaximize: function () { return invoke('window_toggle_maximize'); },
		close: function () { return invoke('window_close'); },
		onMaximizedChanged: function (callback) {
			return subscribe('window:maximized-changed', callback, Boolean);
		},
		setWindowTheme: function (theme) { invoke('window_set_theme', { theme: theme }).catch(function () {}); },
		toggleOverlay: function (enabled) { return invoke('window_toggle_overlay', { enabled: Boolean(enabled) }); },
		setOverlayClickThrough: function (ignore) {
			invoke('overlay_set_ignore_mouse', { ignore: Boolean(ignore) }).catch(function () {});
		},
		setOverlayWheelCapture: function (enabled) {
			invoke('overlay_set_wheel_capture', { enabled: Boolean(enabled) }).catch(function () {});
		},
		onOverlayWheel: function (callback) { return subscribe('overlay:wheel', callback); },
		checkGitEnv: function () { return invoke('setup_check_git'); },
		installGitEnv: function () { return invoke('setup_install_git'); },
		addGitToPath: function (executablePath) {
			return invoke('setup_add_git_to_path', { executablePath: executablePath || null });
		},
		locateGitExecutable: function () { return invoke('setup_locate_git'); },
		onInstallProgress: function (callback) { return subscribe('setup:install-progress', callback); },
		checkGitConfig: function () { return invoke('setup_check_git_config'); },
		saveGitConfig: function (userName, userEmail, defaultBranch) {
			return invoke('setup_save_git_config', { userName: userName, userEmail: userEmail, defaultBranch: defaultBranch || null });
		},
		getAuthStatus: function () { return invoke('auth_get_status'); },
		startDeviceFlow: function (clientId) { return invoke('auth_start_device_flow', { clientId: clientId || null }); },
		pollDeviceFlow: function (deviceCode, clientId) {
			return invoke('auth_poll_device_flow', { deviceCode: deviceCode, clientId: clientId || null });
		},
		loginWithPat: function (token) { return invoke('auth_login_pat', { token: token }); },
		autoConnectGitHub: function () { return invoke('auth_auto_connect'); },
		continueOffline: function () { return invoke('auth_continue_offline'); },
		getSshStatus: function () { return invoke('auth_ssh_status'); },
		generateSshKey: function (comment, forceRegenerate) {
			return invoke('auth_ssh_generate', { comment: comment || null, forceRegenerate: Boolean(forceRegenerate) });
		},
		verifySshConnection: function () { return invoke('auth_ssh_verify'); },
		cleanupSshKey: function (keyPath) {
			return invoke('auth_ssh_cleanup', { keyPath: keyPath });
		},
		logout: function () { return invoke('auth_logout'); },
		completeOnboarding: function () { return invoke('setup_complete_onboarding'); },
		getGGState: function () {
			try {
				var cached = window.sessionStorage.getItem(INITIAL_CACHE_KEY);
				if (cached) {
					window.sessionStorage.removeItem(INITIAL_CACHE_KEY);
					return JSON.parse(cached);
				}
			} catch (_) {}
			return window.__GITALPHA_INITIAL_GG_STATE__ || {};
		},
		sendGGRequest: function (msg) { return invoke('gg_request', { msg: msg }); },
		setWebviewState: function (state) {
			return invoke('gg_request', { msg: { command: '__setState', state: state } });
		},
		onGGResponse: function (callback) {
			if (typeof callback !== 'function') return function () {};
			ggResponseListeners.push(callback);
			if (pendingGGResponses.length > 0) {
				var queued = pendingGGResponses.splice(0, pendingGGResponses.length);
				for (var i = 0; i < queued.length; i++) {
					callback(queued[i]);
				}
			}
			return function () {
				var idx = ggResponseListeners.indexOf(callback);
				if (idx !== -1) ggResponseListeners.splice(idx, 1);
			};
		},
		on: function (eventName, callback) {
			if (!allowedEvents[eventName]) return function () {};
			return subscribe(eventName, callback);
		}
	};

	// Handle on-demand Git credential prompts (GIT_ASKPASS)
	subscribe('git:askpass', function (payload) {
		if (!payload || typeof payload.id !== 'number') return;
		var answer = window.prompt(payload.prompt || 'Git credential required:') || '';
		invoke('askpass_respond', { id: payload.id, value: answer }).catch(function () {});
	});
})();
