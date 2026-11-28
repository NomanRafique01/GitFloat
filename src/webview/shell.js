/**
 * GitFloat chrome glue: theme toggle, sidebar navigation, welcome overlay, project picking, git status.
 * All repository UI & graph rendering is handled by the vendored Git Graph webview code.
 */
(function () {
	'use strict';

	var THEME_STORAGE_KEY = 'gitfloat-theme';
	var payload = window.__ggPayload;
	var welcome = document.getElementById('welcome-overlay');
	var gitStatus = document.getElementById('git-status');
	var themeToggle = document.getElementById('theme-toggle');
	var themeToggleLabel = document.getElementById('theme-toggle-label');

	var VSCODE_THEME_OVERRIDES = {
		dark: {
			'--vscode-editor-background': '#08080a',
			'--vscode-editor-foreground': '#f4f4f6',
			'--vscode-editorWidget-background': '#0e0e12',
			'--vscode-editorSuggestWidget-foreground': '#a1a1aa',
			'--vscode-focusBorder': '#e5141f',
			'--vscode-input-background': '#15151b',
			'--vscode-input-foreground': '#f4f4f6',
			'--vscode-input-placeholderForeground': '#6e6e78',
			'--vscode-inputOption-activeBackground': 'rgba(229, 20, 31, 0.2)',
			'--vscode-inputOption-activeBorder': '#e5141f',
			'--vscode-menu-background': '#0e0e12',
			'--vscode-menu-border': '#23232b',
			'--vscode-menu-foreground': '#f4f4f6',
			'--vscode-menu-selectionBackground': 'rgba(229, 20, 31, 0.22)',
			'--vscode-menu-selectionForeground': '#ffffff',
			'--vscode-menu-separatorBackground': '#23232b',
			'--vscode-selection-background': 'rgba(229, 20, 31, 0.25)',
			'--vscode-textLink-foreground': '#ff2a36',
			'--vscode-textLink-activeForeground': '#ff4d57',
			'--vscode-gitDecoration-addedResourceForeground': '#22c55e',
			'--vscode-gitDecoration-deletedResourceForeground': '#ef4444',
			'--vscode-gitDecoration-modifiedResourceForeground': '#f59e0b'
		},
		light: {
			'--vscode-editor-background': '#f7f7f8',
			'--vscode-editor-foreground': '#111114',
			'--vscode-editorWidget-background': '#ffffff',
			'--vscode-editorSuggestWidget-foreground': '#52525b',
			'--vscode-focusBorder': '#d1111b',
			'--vscode-input-background': '#ffffff',
			'--vscode-input-foreground': '#111114',
			'--vscode-input-placeholderForeground': '#71717a',
			'--vscode-inputOption-activeBackground': 'rgba(209, 17, 27, 0.14)',
			'--vscode-inputOption-activeBorder': '#d1111b',
			'--vscode-menu-background': '#ffffff',
			'--vscode-menu-border': '#e2e2e7',
			'--vscode-menu-foreground': '#111114',
			'--vscode-menu-selectionBackground': 'rgba(209, 17, 27, 0.12)',
			'--vscode-menu-selectionForeground': '#111114',
			'--vscode-menu-separatorBackground': '#e2e2e7',
			'--vscode-selection-background': 'rgba(209, 17, 27, 0.16)',
			'--vscode-textLink-foreground': '#d1111b',
			'--vscode-textLink-activeForeground': '#b00e17',
			'--vscode-gitDecoration-addedResourceForeground': '#16a34a',
			'--vscode-gitDecoration-deletedResourceForeground': '#dc2626',
			'--vscode-gitDecoration-modifiedResourceForeground': '#d97706'
		}
	};

	function applyTheme(theme) {
		var next = theme === 'light' ? 'light' : 'dark';
		var root = document.documentElement;
		root.setAttribute('data-theme', next);
		root.classList.remove('vscode-dark', 'vscode-light');
		root.classList.add(next === 'light' ? 'vscode-light' : 'vscode-dark');

		var vars = VSCODE_THEME_OVERRIDES[next];
		for (var key in vars) {
			if (Object.prototype.hasOwnProperty.call(vars, key)) {
				root.style.setProperty(key, vars[key]);
			}
		}

		if (themeToggle) {
			var label = next === 'dark' ? 'Light' : 'Dark';
			themeToggle.setAttribute('aria-label', 'Switch to ' + label.toLowerCase() + ' theme');
			if (themeToggleLabel) themeToggleLabel.textContent = label;
		}
		if (window.gitfloat && typeof window.gitfloat.setWindowTheme === 'function') {
			window.gitfloat.setWindowTheme(next);
		}
		try {
			window.localStorage.setItem(THEME_STORAGE_KEY, next);
		} catch (_) {
			/* ignore storage restrictions */
		}
	}

	function initTheme() {
		var saved = 'dark';
		try {
			saved = window.localStorage.getItem(THEME_STORAGE_KEY) || 'dark';
		} catch (_) {
			saved = 'dark';
		}
		applyTheme(saved);
		if (themeToggle) {
			themeToggle.addEventListener('click', function () {
				var current = document.documentElement.getAttribute('data-theme');
				applyTheme(current === 'light' ? 'dark' : 'light');
			});
		}
	}

	function initSidebarNav() {
		var items = document.querySelectorAll('.sidebar-nav-item');
		items.forEach(function (item) {
			item.addEventListener('click', function () {
				items.forEach(function (el) {
					el.classList.remove('is-active');
					el.removeAttribute('aria-current');
				});
				item.classList.add('is-active');
				item.setAttribute('aria-current', 'page');

				var target = item.getAttribute('data-nav');
				if (target === 'settings') {
					var settingsBtn = document.getElementById('settingsBtn');
					if (settingsBtn) settingsBtn.click();
				}
			});
		});
	}

	function hasProject() {
		return payload.initialState.repos && Object.keys(payload.initialState.repos).length > 0;
	}

	function setWelcomeVisible(visible) {
		welcome.hidden = !visible;
	}

	function refreshStatus() {
		window.gitfloat.getGitStatus().then(function (status) {
			if (status.available) {
				gitStatus.textContent = 'Ready';
				gitStatus.title = 'Git ' + (status.version || '');
				gitStatus.classList.remove('is-error');
			} else {
				gitStatus.textContent = 'Git not found';
				gitStatus.title = 'Git executable not found';
				gitStatus.classList.add('is-error');
			}
		}, function () {
			gitStatus.textContent = 'Git status unknown';
			gitStatus.classList.add('is-error');
		});
	}

	function openProject(kind) {
		var p = kind === 'last' ? window.gitfloat.openLastProject() : window.gitfloat.chooseProject();
		p.then(function (result) {
			if (result && result.root) window.location.reload();
		});
	}

	document.getElementById('open-project').addEventListener('click', function () { openProject('choose'); });
	document.getElementById('choose-project').addEventListener('click', function () { openProject('choose'); });
	document.getElementById('open-last').addEventListener('click', function () { openProject('last'); });

	// Once the vendored view has rendered a repo, retire the welcome overlay and update statusbar.
	var statusBranchName = document.getElementById('status-branch-name');
	var statusSync = document.getElementById('status-sync');
	var statusCommits = document.getElementById('status-commits');

	function updateStatusBar(msg) {
		if (!msg) return;
		if (statusCommits) {
			if (typeof msg.totalCommits === 'number') {
				statusCommits.textContent = 'Total Commits: ' + msg.totalCommits;
			} else if (Array.isArray(msg.commits)) {
				statusCommits.textContent = 'Total Commits: ' + msg.commits.length;
			}
		}
		if (statusBranchName) {
			var branchLabel = msg.head || '';
			if (!branchLabel && msg.branches && msg.branches.length > 0) {
				branchLabel = msg.branches[0];
			}
			if (branchLabel) statusBranchName.textContent = branchLabel;
		}
		if (statusSync) {
			statusSync.textContent = 'Up to date';
		}
	}

	window.addEventListener('message', function (event) {
		var msg = event.data;
		if (msg && msg.command === 'loadCommits' && hasProject()) {
			setWelcomeVisible(false);
			updateStatusBar(msg);
		}
	});

	initTheme();
	initSidebarNav();
	setWelcomeVisible(!hasProject());
	if (payload.lastProjectPath) {
		document.getElementById('open-last').hidden = false;
	}
	refreshStatus();
})();
