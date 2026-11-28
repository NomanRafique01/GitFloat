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

	function applyTheme(theme) {
		var next = theme === 'light' ? 'light' : 'dark';
		document.documentElement.setAttribute('data-theme', next);
		if (themeToggle) {
			var label = next === 'dark' ? 'Light' : 'Dark';
			themeToggle.setAttribute('aria-label', 'Switch to ' + label.toLowerCase() + ' theme');
			if (themeToggleLabel) themeToggleLabel.textContent = label;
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
		if (statusCommits && Array.isArray(msg.commits)) {
			statusCommits.textContent = 'Total Commits: ' + msg.commits.length + (msg.moreCommitsAvailable ? '+' : '');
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
