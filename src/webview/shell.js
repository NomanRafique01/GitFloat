/**
 * Git Alpha chrome glue: theme toggle, sidebar navigation, welcome overlay, project picking, git status.
 * All repository UI & graph rendering is handled by the vendored Git Graph webview code.
 */
(function () {
	'use strict';

	var THEME_STORAGE_KEY = 'gitalpha-theme';
	var payload = window.__ggPayload;
	var welcome = document.getElementById('welcome-overlay');
	var gitStatus = document.getElementById('git-status');
	var headerThemeToggle = document.getElementById('header-theme-toggle');
	var overlayToggle = document.getElementById('overlay-toggle');
	var isOverlayMode = new URLSearchParams(window.location.search).get('mode') === 'overlay';
	if (isOverlayMode) {
		document.documentElement.dataset.mode = 'overlay';
	}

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

		var nextLabel = next === 'dark' ? 'Light' : 'Dark';
		var switchLabel = 'Switch to ' + nextLabel.toLowerCase() + ' theme';
		if (headerThemeToggle) {
			headerThemeToggle.setAttribute('aria-label', switchLabel);
			headerThemeToggle.setAttribute('title', switchLabel);
		}
		if (window.gitalpha && typeof window.gitalpha.setWindowTheme === 'function') {
			window.gitalpha.setWindowTheme(next);
		}
		try {
			window.localStorage.setItem(THEME_STORAGE_KEY, next);
		} catch (_) {
			/* ignore storage restrictions */
		}
	}

	var activeThemeTransition = null;

	function transitionTheme(next) {
		var prefersReducedMotion = typeof window.matchMedia === 'function'
			&& window.matchMedia('(prefers-reduced-motion: reduce)').matches;

		if (prefersReducedMotion || typeof document.startViewTransition !== 'function') {
			applyTheme(next);
			return;
		}

		if (activeThemeTransition && typeof activeThemeTransition.skipTransition === 'function') {
			activeThemeTransition.skipTransition();
		}

		var root = document.documentElement;
		root.classList.add('theme-wiping');

		var transition = document.startViewTransition(function () {
			applyTheme(next);
		});
		activeThemeTransition = transition;

		transition.finished.finally(function () {
			if (activeThemeTransition === transition) {
				activeThemeTransition = null;
				root.classList.remove('theme-wiping');
			}
		});
	}

	function initTheme() {
		var saved = 'dark';
		try {
			saved = window.localStorage.getItem(THEME_STORAGE_KEY) || 'dark';
		} catch (_) {
			saved = 'dark';
		}
		applyTheme(saved);
		var toggleTheme = function () {
			var current = document.documentElement.getAttribute('data-theme');
			transitionTheme(current === 'light' ? 'dark' : 'light');
		};
		if (headerThemeToggle) {
			headerThemeToggle.addEventListener('click', toggleTheme);
		}
	}

	function initWindowControls() {
		var topbar = document.querySelector('.topbar');
		var minimizeButton = document.getElementById('window-minimize');
		var maximizeButton = document.getElementById('window-maximize');
		var closeButton = document.getElementById('window-close');
		var maximizeIcon = maximizeButton && maximizeButton.querySelector('.window-maximize-icon');
		var restoreIcon = maximizeButton && maximizeButton.querySelector('.window-restore-icon');

		if (minimizeButton) {
			minimizeButton.addEventListener('click', function () {
				if (window.gitalpha && typeof window.gitalpha.minimize === 'function') window.gitalpha.minimize();
			});
		}
		if (maximizeButton) {
			maximizeButton.addEventListener('click', function () {
				if (window.gitalpha && typeof window.gitalpha.toggleMaximize === 'function') window.gitalpha.toggleMaximize();
			});
		}
		if (closeButton) {
			closeButton.addEventListener('click', function () {
				if (window.gitalpha && typeof window.gitalpha.close === 'function') window.gitalpha.close();
			});
		}

		if (window.gitalpha && typeof window.gitalpha.onMaximizedChanged === 'function') {
			window.gitalpha.onMaximizedChanged(function (isMaximized) {
				if (!maximizeButton) return;
				if (maximizeIcon) maximizeIcon.hidden = isMaximized;
				if (restoreIcon) restoreIcon.hidden = !isMaximized;
				maximizeButton.setAttribute('aria-label', isMaximized ? 'Restore' : 'Maximize');
				maximizeButton.title = isMaximized ? 'Restore' : 'Maximize';
			});
		}

		if (topbar) {
			topbar.addEventListener('dblclick', function (event) {
				if (event.target.closest && event.target.closest('button, a, input, select, textarea, [role="button"]')) return;
				if (window.gitalpha && typeof window.gitalpha.toggleMaximize === 'function') window.gitalpha.toggleMaximize();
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
		if (!gitStatus) return;
		window.gitalpha.getGitStatus().then(function (status) {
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

	var isOpeningProject = false;
	var headerOpenProject = document.getElementById('header-open-project');
	var projectLoadingOverlay = document.getElementById('project-loading-overlay');
	var projectLoadingLabel = document.getElementById('project-loading-label');

	function setOpenProjectLoading(loading, labelText, showOverlay) {
		isOpeningProject = loading;
		if (projectLoadingOverlay) {
			if (labelText && projectLoadingLabel) {
				projectLoadingLabel.textContent = labelText;
			}
			projectLoadingOverlay.hidden = !(loading && showOverlay);
		}
		if (headerOpenProject) {
			headerOpenProject.disabled = loading;
		}
	}

	function openProject(kind) {
		if (isOpeningProject) return;
		setOpenProjectLoading(true, null, false);
		var p = kind === 'last' ? window.gitalpha.openLastProject() : window.gitalpha.chooseProject();
		p.then(function (result) {
			if (result && result.root) {
				var fresh = window.gitalpha && typeof window.gitalpha.getGGState === 'function'
					? window.gitalpha.getGGState()
					: null;
				var freshInit = fresh && fresh.initialState ? fresh.initialState : null;
				if (freshInit && freshInit.repos && Object.keys(freshInit.repos).length > 0 && document.getElementById('view')) {
					setOpenProjectLoading(true, 'Opening repository...', true);
					if (payload) {
						payload.initialState = freshInit;
						payload.globalState = fresh.globalState || payload.globalState;
						payload.workspaceState = fresh.workspaceState || payload.workspaceState;
						payload.projectRoot = result.root;
					}
					if (typeof initialState !== 'undefined') {
						initialState.repos = freshInit.repos;
						initialState.lastActiveRepo = freshInit.lastActiveRepo;
						initialState.loadViewTo = freshInit.loadViewTo;
					}
					updateProjectBadge(result.root);
					setWelcomeVisible(false);
					window.postMessage({
						command: 'loadRepos',
						repos: freshInit.repos,
						lastActiveRepo: freshInit.lastActiveRepo,
						loadViewTo: freshInit.loadViewTo
					}, '*');
				} else {
					window.location.reload();
				}
			} else {
				setOpenProjectLoading(false, null, false);
			}
		}, function () {
			setOpenProjectLoading(false, null, false);
		});
	}

	if (headerOpenProject) {
		headerOpenProject.addEventListener('click', function () { openProject('choose'); });
	}
	document.getElementById('choose-project').addEventListener('click', function () { openProject('choose'); });
	document.getElementById('open-last').addEventListener('click', function () { openProject('last'); });

	// Once the vendored view has rendered a repo, retire the welcome overlay.
	var topbarProjectBadge = document.getElementById('topbar-project-badge');
	var topbarProjectName = document.getElementById('topbar-project-name');
	var currentProjectRoot = null;

	function updateProjectBadge(rootPath) {
		currentProjectRoot = rootPath || null;
		if (!topbarProjectBadge || !topbarProjectName) return;
		if (!rootPath || typeof rootPath !== 'string') {
			topbarProjectBadge.hidden = true;
			return;
		}
		var cleaned = rootPath.replace(/[\\/]+$/, '');
		var parts = cleaned.split(/[\\/]/);
		var name = parts[parts.length - 1] || cleaned;
		topbarProjectName.textContent = name;
		topbarProjectBadge.title = rootPath;
		topbarProjectBadge.hidden = false;
	}

	function initTopbarMenus() {
		var menuButtons = Array.prototype.slice.call(document.querySelectorAll('.topbar-menu-item[data-menu]'));
		if (menuButtons.length === 0) return;

		var dropdown = document.createElement('div');
		dropdown.className = 'topbar-menu-dropdown';
		dropdown.setAttribute('role', 'menu');
		dropdown.hidden = true;
		document.body.appendChild(dropdown);

		var activeMenuKey = null;
		var focusedIndex = -1;

		function getMenuItems(key) {
			var hasRepo = Boolean(currentProjectRoot);
			switch (key) {
				case 'file':
					return [
						{ label: 'Open Project...', shortcut: 'Ctrl+O', action: function () { openProject('choose'); } },
						{ label: 'Open Last Project', action: function () { openProject('last'); } },
						{ separator: true },
						{ label: 'Open Folder in Explorer', disabled: !hasRepo, action: function () { if (currentProjectRoot && window.gitalpha && window.gitalpha.openProjectFolder) window.gitalpha.openProjectFolder(currentProjectRoot); } },
						{ label: 'Open Terminal Here', disabled: !hasRepo, action: function () { if (window.gitalpha && window.gitalpha.openTerminal) window.gitalpha.openTerminal(); } },
						{ separator: true },
						{ label: 'Refresh Repository', shortcut: 'Ctrl+R', disabled: !hasRepo, action: function () { var btn = document.getElementById('refreshBtn'); if (btn) btn.click(); else if (window.gitalpha && window.gitalpha.refreshProject) window.gitalpha.refreshProject(); } },
						{ separator: true },
						{ label: 'Exit', shortcut: 'Alt+F4', action: function () { if (window.gitalpha && window.gitalpha.close) window.gitalpha.close(); } }
					];
				case 'edit':
					return [
						{ label: 'Undo', shortcut: 'Ctrl+Z', action: function () { document.execCommand('undo'); } },
						{ label: 'Redo', shortcut: 'Ctrl+Y', action: function () { document.execCommand('redo'); } },
						{ separator: true },
						{ label: 'Cut', shortcut: 'Ctrl+X', action: function () { document.execCommand('cut'); } },
						{
							label: 'Copy',
							shortcut: 'Ctrl+C',
							action: function () {
								var sel = window.getSelection ? window.getSelection().toString() : '';
								if (sel && window.gitalpha && window.gitalpha.copyText) {
									window.gitalpha.copyText(sel);
								} else {
									document.execCommand('copy');
								}
							}
						},
						{ label: 'Paste', shortcut: 'Ctrl+V', action: function () { document.execCommand('paste'); } },
						{ label: 'Select All', shortcut: 'Ctrl+A', action: function () { document.execCommand('selectAll'); } },
						{ separator: true },
						{ label: 'Find in Commits', shortcut: 'Ctrl+F', disabled: !hasRepo, action: function () { var input = document.getElementById('findInput'); if (input) { input.focus(); input.select(); } } }
					];
				case 'view':
					return [
						{ label: 'Reload Window', shortcut: 'F5', action: function () { window.location.reload(); } },
						{ label: 'Toggle Theme', action: function () { if (headerThemeToggle) headerThemeToggle.click(); } },
						{ label: 'Toggle Float Overlay', action: function () { if (overlayToggle) overlayToggle.click(); } },
						{ separator: true },
						{ label: 'Scroll to HEAD', shortcut: 'H', disabled: !hasRepo, action: function () { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true })); } },
						{ label: 'Repository Settings', disabled: !hasRepo, action: function () { var btn = document.getElementById('settingsBtn'); if (btn) btn.click(); } }
					];
				case 'window':
					return [
						{ label: 'Minimize', action: function () { if (window.gitalpha && window.gitalpha.minimize) window.gitalpha.minimize(); } },
						{ label: 'Maximize / Restore', action: function () { if (window.gitalpha && window.gitalpha.toggleMaximize) window.gitalpha.toggleMaximize(); } },
						{ separator: true },
						{ label: 'Close Window', shortcut: 'Alt+F4', action: function () { if (window.gitalpha && window.gitalpha.close) window.gitalpha.close(); } }
					];
				case 'help':
					return [
						{ label: 'Git Alpha on GitHub', action: function () { if (window.gitalpha && window.gitalpha.openExternalUrl) window.gitalpha.openExternalUrl('https://github.com/NomanRafique01/GitAlpha'); } },
						{ label: 'Report an Issue', action: function () { if (window.gitalpha && window.gitalpha.openExternalUrl) window.gitalpha.openExternalUrl('https://github.com/NomanRafique01/GitAlpha/issues'); } },
						{ separator: true },
						{
							label: 'About Git Alpha',
							action: function () {
								var ver = gitStatus && gitStatus.textContent ? gitStatus.textContent : 'Git';
								window.alert('Git Alpha v0.1.0\nFocused desktop commit history workspace\n' + ver);
							}
						}
					];
				default:
					return [];
			}
		}

		function closeMenu() {
			activeMenuKey = null;
			focusedIndex = -1;
			dropdown.hidden = true;
			dropdown.innerHTML = '';
			menuButtons.forEach(function (b) { b.classList.remove('is-open'); });
		}

		function openMenu(btn) {
			var key = btn.getAttribute('data-menu');
			if (!key) return;
			activeMenuKey = key;
			focusedIndex = -1;
			menuButtons.forEach(function (b) { b.classList.toggle('is-open', b === btn); });

			var items = getMenuItems(key);
			dropdown.innerHTML = '';
			items.forEach(function (item) {
				if (item.separator) {
					var sep = document.createElement('div');
					sep.className = 'topbar-menu-separator';
					sep.setAttribute('role', 'separator');
					dropdown.appendChild(sep);
					return;
				}
				var el = document.createElement('button');
				el.type = 'button';
				el.className = 'topbar-menu-action';
				el.setAttribute('role', 'menuitem');
				if (item.disabled) el.disabled = true;

				var lbl = document.createElement('span');
				lbl.textContent = item.label;
				el.appendChild(lbl);

				if (item.shortcut) {
					var sc = document.createElement('span');
					sc.className = 'topbar-menu-shortcut';
					sc.textContent = item.shortcut;
					el.appendChild(sc);
				}

				el.addEventListener('click', function () {
					closeMenu();
					item.action();
				});
				dropdown.appendChild(el);
			});

			var rect = btn.getBoundingClientRect();
			dropdown.style.left = Math.max(6, Math.round(rect.left)) + 'px';
			dropdown.style.top = Math.round(rect.bottom + 2) + 'px';
			dropdown.hidden = false;
		}

		menuButtons.forEach(function (btn) {
			btn.addEventListener('click', function (e) {
				e.stopPropagation();
				var key = btn.getAttribute('data-menu');
				if (activeMenuKey === key) {
					closeMenu();
				} else {
					openMenu(btn);
				}
			});
			btn.addEventListener('mouseenter', function () {
				if (activeMenuKey !== null && activeMenuKey !== btn.getAttribute('data-menu')) {
					openMenu(btn);
				}
			});
		});

		document.addEventListener('click', function (e) {
			if (activeMenuKey === null) return;
			if (dropdown.contains(e.target)) return;
			closeMenu();
		});

		document.addEventListener('keydown', function (e) {
			if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
				var lower = e.key.toLowerCase();
				if (lower === 'o') {
					e.preventDefault();
					closeMenu();
					openProject('choose');
					return;
				}
				if (lower === 'r' && currentProjectRoot) {
					e.preventDefault();
					closeMenu();
					var rBtn = document.getElementById('refreshBtn');
					if (rBtn) rBtn.click();
					return;
				}
				if (lower === 'f' && currentProjectRoot) {
					e.preventDefault();
					closeMenu();
					var fToggle = document.getElementById('findToggleBtn');
					var fInput = document.getElementById('findInput');
					if (fToggle) fToggle.click();
					else if (fInput) { fInput.focus(); fInput.select(); }
					return;
				}
			}

			if (activeMenuKey === null) return;
			var actions = Array.prototype.slice.call(dropdown.querySelectorAll('.topbar-menu-action:not(:disabled)'));
			if (e.key === 'Escape') {
				e.preventDefault();
				closeMenu();
			} else if (e.key === 'ArrowDown' && actions.length > 0) {
				e.preventDefault();
				focusedIndex = (focusedIndex + 1) % actions.length;
				actions.forEach(function (a, idx) { a.classList.toggle('is-focused', idx === focusedIndex); });
			} else if (e.key === 'ArrowUp' && actions.length > 0) {
				e.preventDefault();
				focusedIndex = (focusedIndex - 1 + actions.length) % actions.length;
				actions.forEach(function (a, idx) { a.classList.toggle('is-focused', idx === focusedIndex); });
			} else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
				e.preventDefault();
				var curIdx = menuButtons.findIndex(function (b) { return b.getAttribute('data-menu') === activeMenuKey; });
				if (curIdx >= 0) {
					var nextIdx = (curIdx + (e.key === 'ArrowRight' ? 1 : -1) + menuButtons.length) % menuButtons.length;
					openMenu(menuButtons[nextIdx]);
				}
			} else if (e.key === 'Enter' && focusedIndex >= 0 && actions[focusedIndex]) {
				e.preventDefault();
				actions[focusedIndex].click();
			}
		});
	}

	initTopbarMenus();

	if (payload && payload.projectRoot) {
		updateProjectBadge(payload.projectRoot);
	} else if (window.gitalpha && typeof window.gitalpha.getState === 'function') {
		window.gitalpha.getState().then(function (st) {
			if (st && st.projectRoot) updateProjectBadge(st.projectRoot);
		}).catch(function () {});
	}

	window.addEventListener('message', function (event) {
		var msg = event.data;
		if (!msg) return;
		if (msg.command === 'loadCommits' && hasProject()) {
			setWelcomeVisible(false);
			setOpenProjectLoading(false, null, false);
		}
	});

	function initOverlayControls() {
		if (overlayToggle) {
			overlayToggle.addEventListener('click', function () {
				if (window.gitalpha && typeof window.gitalpha.toggleOverlay === 'function') {
					window.gitalpha.toggleOverlay(true);
				}
			});
		}

		if (!isOverlayMode) return;

		var controls = document.getElementById('overlay-controls');
		var passthroughBtn = document.getElementById('overlay-passthrough');
		var dragGraphBtn = document.getElementById('overlay-drag-graph');
		var exitBtn = document.getElementById('overlay-exit');
		if (controls) controls.hidden = false;

		var CONTROLS_POS_KEY = 'gitalpha-overlay-controls-pos';
		var GRAPH_HOOK_KEY = 'gitalpha-overlay-graph-hook-x';
		var graphEnabled = true;
		var dragGraphEnabled = false;
		var lastIgnored = false;
		var lastWheelCapture = false;
		var isDraggingControls = false;
		var isDraggingGraph = false;
		var graphHookX = null;
		document.documentElement.dataset.graphActive = 'true';
		document.documentElement.dataset.dragGraph = 'false';

		function clamp(val, min, max) {
			return Math.max(min, Math.min(max, val));
		}

		function applyControlsPosition(left, top) {
			if (!controls) return;
			var rect = controls.getBoundingClientRect();
			var viewport = document.documentElement.getBoundingClientRect();
			var viewportWidth = viewport.width || window.innerWidth;
			var viewportHeight = viewport.height || window.innerHeight;
			var maxLeft = Math.max(8, viewportWidth - rect.width - 8);
			var maxTop = Math.max(8, viewportHeight - rect.height - 8);
			var clampedLeft = clamp(left, 8, maxLeft);
			var clampedTop = clamp(top, 8, maxTop);
			controls.style.left = clampedLeft + 'px';
			controls.style.top = clampedTop + 'px';
			controls.style.right = 'auto';
			controls.style.bottom = 'auto';
			return { left: clampedLeft, top: clampedTop };
		}

		function restoreControlsPosition() {
			if (!controls) return;
			try {
				var raw = localStorage.getItem(CONTROLS_POS_KEY);
				if (!raw) return;
				var pos = JSON.parse(raw);
				if (typeof pos.left === 'number' && typeof pos.top === 'number') {
					applyControlsPosition(pos.left, pos.top);
				}
			} catch (_e) { /* ignore storage errors */ }
		}

		function getMainBranchCenterX() {
			var content = document.getElementById('content');
			var svg = document.querySelector('#commitGraph svg');
			var svgWidth = 0;
			if (svg) {
				svgWidth = svg.getBoundingClientRect().width || parseFloat(svg.getAttribute('width') || '0') || 0;
			}
			if (svgWidth <= 0 && content) {
				svgWidth = content.clientWidth;
			}
			if (svgWidth <= 0) {
				svgWidth = window.innerWidth;
			}
			return svgWidth / 2;
		}

		function applyGraphHookX(nextHookX) {
			var content = document.getElementById('content');
			if (nextHookX === null) {
				graphHookX = null;
				if (content) content.style.transform = '';
				return null;
			}
			var contentWidth = content && content.clientWidth > 0 ? content.clientWidth : window.innerWidth;
			var maxHookX = Math.max(24, contentWidth - 24);
			graphHookX = clamp(Math.round(nextHookX), 24, maxHookX);
			if (content) {
				var translateX = Math.round(graphHookX - getMainBranchCenterX());
				content.style.transform = translateX === 0 ? '' : 'translateX(' + translateX + 'px)';
			}
			return graphHookX;
		}

		function restoreGraphHookX() {
			try {
				var raw = localStorage.getItem(GRAPH_HOOK_KEY);
				if (raw !== null) {
					var parsed = parseFloat(raw);
					if (!isNaN(parsed)) applyGraphHookX(parsed);
				}
			} catch (_e) { /* ignore storage errors */ }
		}

		restoreControlsPosition();
		restoreGraphHookX();

		function setIgnored(ignore) {
			if (lastIgnored === ignore) return;
			lastIgnored = ignore;
			if (window.gitalpha && typeof window.gitalpha.setOverlayClickThrough === 'function') {
				window.gitalpha.setOverlayClickThrough(ignore);
			}
		}

		function setWheelCapture(enabled) {
			if (lastWheelCapture === enabled) return;
			lastWheelCapture = enabled;
			if (window.gitalpha && typeof window.gitalpha.setOverlayWheelCapture === 'function') {
				window.gitalpha.setOverlayWheelCapture(enabled);
			}
		}

		function updateGraphModeUi() {
			document.documentElement.dataset.graphActive = graphEnabled ? 'true' : 'false';
			if (passthroughBtn) {
				passthroughBtn.textContent = graphEnabled ? 'Graph: On' : 'Graph: Off';
				passthroughBtn.classList.toggle('is-active', graphEnabled);
			}
			if (graphEnabled) {
				setWheelCapture(false);
				setIgnored(false);
			} else {
				var closeBtn = document.getElementById('commitBadgeDetailsClose');
				if (closeBtn) closeBtn.click();
				setIgnored(true);
			}
		}

		function updateDragGraphUi() {
			document.documentElement.dataset.dragGraph = dragGraphEnabled ? 'true' : 'false';
			if (dragGraphBtn) {
				dragGraphBtn.textContent = dragGraphEnabled ? 'Drag: On' : 'Drag: Off';
				dragGraphBtn.classList.toggle('is-active', dragGraphEnabled);
			}
			if (dragGraphEnabled) {
				var closeBtn = document.getElementById('commitBadgeDetailsClose');
				if (closeBtn) closeBtn.click();
			}
		}

		updateGraphModeUi();
		updateDragGraphUi();

		if (passthroughBtn) {
			passthroughBtn.addEventListener('click', function () {
				graphEnabled = !graphEnabled;
				updateGraphModeUi();
			});
		}

		if (dragGraphBtn) {
			dragGraphBtn.addEventListener('click', function () {
				dragGraphEnabled = !dragGraphEnabled;
				updateDragGraphUi();
			});
		}

		if (exitBtn) {
			exitBtn.addEventListener('click', function () {
				if (window.gitalpha && typeof window.gitalpha.toggleOverlay === 'function') {
					window.gitalpha.toggleOverlay(false);
				}
			});
		}

		if (controls) {
			var suppressControlsClick = false;
			controls.addEventListener('click', function (e) {
				if (suppressControlsClick) {
					suppressControlsClick = false;
					e.stopImmediatePropagation();
					e.preventDefault();
				}
			}, true);

			controls.addEventListener('mousedown', function (e) {
				if (e.button !== 0) return;
				var startX = e.clientX;
				var startY = e.clientY;
				var rect = controls.getBoundingClientRect();
				var startLeft = rect.left;
				var startTop = rect.top;
				var moved = false;

				function onMove(ev) {
					var dx = ev.clientX - startX;
					var dy = ev.clientY - startY;
					if (!moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
						moved = true;
						isDraggingControls = true;
						controls.classList.add('is-dragging');
					}
					if (moved) {
						applyControlsPosition(startLeft + dx, startTop + dy);
					}
				}

				function onUp() {
					window.removeEventListener('mousemove', onMove);
					window.removeEventListener('mouseup', onUp);
					controls.classList.remove('is-dragging');
					isDraggingControls = false;
					if (moved) {
						suppressControlsClick = true;
						setTimeout(function () { suppressControlsClick = false; }, 0);
						var finalRect = controls.getBoundingClientRect();
						try {
							localStorage.setItem(CONTROLS_POS_KEY, JSON.stringify({
								left: Math.round(finalRect.left),
								top: Math.round(finalRect.top)
							}));
						} catch (_e) { /* ignore storage errors */ }
					}
				}

				window.addEventListener('mousemove', onMove);
				window.addEventListener('mouseup', onUp);
			});
		}

		window.addEventListener('mousedown', function (e) {
			if (!dragGraphEnabled || e.button !== 0) return;
			if (controls && controls.contains(e.target)) return;

			var startX = e.clientX;
			var startHookX = graphHookX !== null ? graphHookX : getMainBranchCenterX();
			var moved = false;

			function onGraphMove(ev) {
				var dx = ev.clientX - startX;
				if (!moved && Math.abs(dx) > 3) {
					moved = true;
					isDraggingGraph = true;
					document.documentElement.classList.add('is-dragging-graph');
				}
				if (moved) {
					applyGraphHookX(startHookX + dx);
				}
			}

			function onGraphUp() {
				window.removeEventListener('mousemove', onGraphMove);
				window.removeEventListener('mouseup', onGraphUp);
				document.documentElement.classList.remove('is-dragging-graph');
				isDraggingGraph = false;
				if (moved && graphHookX !== null) {
					try {
						localStorage.setItem(GRAPH_HOOK_KEY, String(graphHookX));
					} catch (_e) { /* ignore storage errors */ }
				}
			}

			window.addEventListener('mousemove', onGraphMove);
			window.addEventListener('mouseup', onGraphUp);
		});

		var commitGraphEl = document.getElementById('commitGraph');
		if (commitGraphEl && typeof MutationObserver === 'function') {
			var graphObserver = new MutationObserver(function () {
				if (graphHookX !== null) {
					applyGraphHookX(graphHookX);
				}
			});
			graphObserver.observe(commitGraphEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['width'] });
		}

		var cachedBadgeBoxes = [];
		var badgeCacheDirty = true;

		function rebuildBadgeCache() {
			badgeCacheDirty = false;
			cachedBadgeBoxes = [];
			var badgesRoot = document.getElementById('commitBadges');
			if (!badgesRoot) return;
			var nodes = badgesRoot.getElementsByClassName('commitBadge');
			for (var i = 0; i < nodes.length; i++) {
				var el = nodes[i];
				var left = el.offsetLeft;
				var top = el.offsetTop;
				var w = el.offsetWidth;
				var h = el.offsetHeight;
				if (w > 0 && h > 0) {
					cachedBadgeBoxes.push({
						left: left,
						top: top,
						right: left + w,
						bottom: top + h
					});
				}
			}
		}

		var commitBadgesEl = document.getElementById('commitBadges');
		if (commitBadgesEl && typeof MutationObserver === 'function') {
			var badgesObserver = new MutationObserver(function () {
				badgeCacheDirty = true;
			});
			badgesObserver.observe(commitBadgesEl, { childList: true, subtree: true });
		}

		window.addEventListener('resize', function () {
			badgeCacheDirty = true;
			if (controls && controls.style.left) {
				var rect = controls.getBoundingClientRect();
				applyControlsPosition(rect.left, rect.top);
			}
			if (graphHookX !== null) {
				applyGraphHookX(graphHookX);
			}
		});

		function isPointInRect(x, y, rect, padX) {
			var px = padX || 0;
			return x >= rect.left - px && x <= rect.right + px && y >= rect.top && y <= rect.bottom;
		}

		function isOverBadge(x, y) {
			var content = document.getElementById('content');
			if (!content) return false;
			if (badgeCacheDirty) rebuildBadgeCache();
			if (cachedBadgeBoxes.length === 0) return false;
			var contentRect = content.getBoundingClientRect();
			var localX = x - contentRect.left;
			var localY = y - contentRect.top;
			for (var i = 0; i < cachedBadgeBoxes.length; i++) {
				var b = cachedBadgeBoxes[i];
				if (localX >= b.left && localX <= b.right && localY >= b.top && localY <= b.bottom) {
					return true;
				}
			}
			return false;
		}

		function isOverGraphOrBadges(x, y) {
			var view = document.getElementById('graph-scroll');
			if (!view) return false;
			var viewRect = view.getBoundingClientRect();
			if (!isPointInRect(x, y, viewRect, 0)) return false;
			var graphGroup = document.querySelector('#commitGraph svg > g[mask]');
			if (graphGroup) {
				var graphRect = graphGroup.getBoundingClientRect();
				if (graphRect.width > 0 && graphRect.height > 0 && isPointInRect(x, y, graphRect, 10)) {
					return true;
				}
			}
			return isOverBadge(x, y);
		}

		var wheelHitRaf = 0;
		var pendingMouseX = 0;
		var pendingMouseY = 0;

		window.addEventListener('mousemove', function (e) {
			if (graphEnabled || dragGraphEnabled || isDraggingControls || isDraggingGraph) {
				if (wheelHitRaf) {
					cancelAnimationFrame(wheelHitRaf);
					wheelHitRaf = 0;
				}
				setWheelCapture(false);
				setIgnored(false);
				return;
			}
			var target = e.target;
			var overControls = Boolean(target && target.closest && target.closest('#overlay-controls'));
			setIgnored(!overControls);
			if (overControls) {
				if (wheelHitRaf) {
					cancelAnimationFrame(wheelHitRaf);
					wheelHitRaf = 0;
				}
				setWheelCapture(false);
				return;
			}
			pendingMouseX = e.clientX;
			pendingMouseY = e.clientY;
			if (!wheelHitRaf) {
				wheelHitRaf = requestAnimationFrame(function () {
					wheelHitRaf = 0;
					if (graphEnabled || dragGraphEnabled || isDraggingControls || isDraggingGraph) return;
					setWheelCapture(isOverGraphOrBadges(pendingMouseX, pendingMouseY));
				});
			}
		});

		var viewEl = document.getElementById('graph-scroll');
		if (viewEl) {
			viewEl.addEventListener('scroll', function () {
				if (viewEl.scrollLeft !== 0) {
					viewEl.scrollLeft = 0;
				}
			}, { passive: true });
		}

		if (window.gitalpha && typeof window.gitalpha.onOverlayWheel === 'function') {
			window.gitalpha.onOverlayWheel(function (delta) {
				if (graphEnabled) return;
				var view = document.getElementById('graph-scroll');
				if (!view) return;
				var dy = -Math.round((delta / 120) * 100);
				if (dy !== 0) {
					view.scrollBy(0, dy);
				}
			});
		}

		document.addEventListener('mouseleave', function () {
			if (wheelHitRaf) {
				cancelAnimationFrame(wheelHitRaf);
				wheelHitRaf = 0;
			}
			setWheelCapture(false);
			if (!graphEnabled && !dragGraphEnabled && !isDraggingControls && !isDraggingGraph) {
				setIgnored(true);
			}
		});

		window.addEventListener('keydown', function (e) {
			if (e.key === 'Escape' && window.gitalpha && typeof window.gitalpha.toggleOverlay === 'function') {
				window.gitalpha.toggleOverlay(false);
			}
		});
	}

	function initThemedTooltips() {
		var tooltip = document.createElement('div');
		tooltip.id = 'gg-tooltip';
		tooltip.className = 'gg-tooltip';
		tooltip.setAttribute('role', 'tooltip');
		tooltip.setAttribute('aria-hidden', 'true');
		document.body.appendChild(tooltip);

		var activeTarget = null;
		var showTimer = 0;
		var lastPointerX = 0;
		var lastPointerY = 0;
		var hasPointer = false;
		var usingPointer = false;

		function promoteTitle(el) {
			if (!el || el.nodeType !== 1) return '';
			if (el.hasAttribute && el.hasAttribute('title')) {
				var title = el.getAttribute('title');
				if (title) {
					el.setAttribute('data-tooltip', title);
				} else {
					el.removeAttribute('data-tooltip');
				}
				el.removeAttribute('title');
				if (activeTarget === el && tooltip.classList.contains('is-visible')) {
					if (title) {
						tooltip.textContent = title;
						positionTooltip(el, usingPointer);
					} else {
						hideTooltip();
					}
				}
			}
			return el.getAttribute ? (el.getAttribute('data-tooltip') || '') : '';
		}

		function stripTitlesInTree(root) {
			if (!root || root.nodeType !== 1) return;
			if (root.hasAttribute && root.hasAttribute('title')) {
				promoteTitle(root);
			}
			if (root.querySelectorAll) {
				var nodes = root.querySelectorAll('[title]');
				for (var i = 0; i < nodes.length; i++) {
					promoteTitle(nodes[i]);
				}
			}
		}

		function hideTooltip() {
			if (showTimer) {
				clearTimeout(showTimer);
				showTimer = 0;
			}
			activeTarget = null;
			tooltip.classList.remove('is-visible');
			tooltip.setAttribute('aria-hidden', 'true');
		}

		function positionTooltip(target, preferPointer) {
			var rect = target.getBoundingClientRect();
			if (rect.width === 0 && rect.height === 0) return false;
			var tipRect = tooltip.getBoundingClientRect();
			var margin = 8;
			var left;
			var top;

			if (preferPointer && hasPointer) {
				left = lastPointerX + 12;
				top = lastPointerY + 18;
				if (left + tipRect.width > window.innerWidth - margin) {
					left = Math.max(margin, lastPointerX - tipRect.width - 8);
				}
				if (top + tipRect.height > window.innerHeight - margin) {
					top = Math.max(margin, lastPointerY - tipRect.height - 10);
				}
			} else {
				var gap = 7;
				left = rect.left + (rect.width - tipRect.width) / 2;
				left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, left));
				top = rect.bottom + gap;
				if (top + tipRect.height > window.innerHeight - margin) {
					top = Math.max(margin, rect.top - tipRect.height - gap);
				}
			}

			tooltip.style.left = Math.round(left) + 'px';
			tooltip.style.top = Math.round(top) + 'px';
			return true;
		}

		function scheduleShow(target, delay, preferPointer) {
			var text = promoteTitle(target);
			if (!text) return;
			if (activeTarget === target && tooltip.classList.contains('is-visible')) return;
			if (showTimer) clearTimeout(showTimer);
			activeTarget = target;
			usingPointer = !!preferPointer;
			showTimer = setTimeout(function () {
				showTimer = 0;
				if (activeTarget !== target || !target.isConnected) return;
				var latest = promoteTitle(target);
				if (!latest) {
					hideTooltip();
					return;
				}
				tooltip.textContent = latest;
				tooltip.classList.remove('is-visible');
				if (!positionTooltip(target, usingPointer)) {
					hideTooltip();
					return;
				}
				tooltip.setAttribute('aria-hidden', 'false');
				tooltip.classList.add('is-visible');
			}, delay);
		}

		stripTitlesInTree(document.body);
		if (typeof MutationObserver === 'function') {
			var titleObserver = new MutationObserver(function (mutations) {
				for (var i = 0; i < mutations.length; i++) {
					var m = mutations[i];
					if (m.type === 'attributes' && m.attributeName === 'title') {
						promoteTitle(m.target);
					} else if (m.type === 'childList') {
						for (var j = 0; j < m.addedNodes.length; j++) {
							stripTitlesInTree(m.addedNodes[j]);
						}
					}
				}
			});
			titleObserver.observe(document.body, {
				subtree: true,
				childList: true,
				attributes: true,
				attributeFilter: ['title']
			});
		}

		document.addEventListener('mouseover', function (e) {
			lastPointerX = e.clientX;
			lastPointerY = e.clientY;
			hasPointer = true;
			var target = e.target && e.target.closest ? e.target.closest('[title], [data-tooltip]') : null;
			if (!target) {
				if (activeTarget) hideTooltip();
				return;
			}
			scheduleShow(target, 160, true);
		}, true);

		document.addEventListener('mousemove', function (e) {
			lastPointerX = e.clientX;
			lastPointerY = e.clientY;
			hasPointer = true;
		}, true);

		document.addEventListener('mouseout', function (e) {
			if (!activeTarget) return;
			if (e.relatedTarget && activeTarget.contains(e.relatedTarget)) return;
			var nextTarget = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[title], [data-tooltip]') : null;
			if (nextTarget === activeTarget) return;
			hideTooltip();
		}, true);

		document.addEventListener('focusin', function (e) {
			var target = e.target && e.target.closest ? e.target.closest('[title], [data-tooltip]') : null;
			if (!target) return;
			try {
				if (target.matches && !target.matches(':focus-visible')) return;
			} catch (_) {
				return;
			}
			scheduleShow(target, 120, false);
		}, true);

		document.addEventListener('focusout', hideTooltip, true);
		document.addEventListener('pointerdown', hideTooltip, true);
		document.addEventListener('scroll', hideTooltip, true);
		window.addEventListener('blur', hideTooltip);
		document.addEventListener('keydown', function (e) {
			if (e.key === 'Escape') hideTooltip();
		}, true);
	}

	function initSidebarToggle() {
		var SIDEBAR_STORAGE_KEY = 'gitalpha-sidebar-collapsed';
		var root = document.documentElement;
		var mainContent = document.querySelector('.main-content');
		var toggleBtn = document.getElementById('sidebar-toggle');
		if (!toggleBtn) return;

		var animTimer = 0;

		function finishAnimation() {
			if (animTimer) {
				clearTimeout(animTimer);
				animTimer = 0;
			}
			if (mainContent) {
				mainContent.style.transition = '';
				mainContent.style.transform = '';
			}
			root.classList.remove('is-sidebar-expanding');
			root.classList.remove('is-sidebar-expanding-start');
			root.classList.remove('is-sidebar-animating');
		}

		function applyCollapsed(collapsed, persist, animate) {
			if (animTimer) {
				clearTimeout(animTimer);
				animTimer = 0;
			}
			var reduceMotion = animate && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			var shouldAnimate = animate && !reduceMotion && !!mainContent;
			var prevLeft = shouldAnimate ? mainContent.getBoundingClientRect().left : 0;

			if (mainContent) {
				mainContent.style.transition = 'none';
				mainContent.style.transform = '';
			}
			root.classList.remove('is-sidebar-expanding');
			root.classList.remove('is-sidebar-expanding-start');
			root.classList.remove('is-sidebar-animating');

			root.classList.toggle('is-sidebar-collapsed', collapsed);
			toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
			var label = collapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)';
			toggleBtn.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
			toggleBtn.setAttribute('title', label);
			if (persist) {
				try {
					window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
				} catch (_) {
					/* ignore storage restrictions */
				}
			}

			if (shouldAnimate) {
				window.dispatchEvent(new Event('gitalpha:layout-sync'));
				var nextLeft = mainContent.getBoundingClientRect().left;
				var dx = prevLeft - nextLeft;
				if (Math.abs(dx) > 0.5) {
					root.classList.add('is-sidebar-animating');
					if (!collapsed) {
						root.classList.add('is-sidebar-expanding');
						root.classList.add('is-sidebar-expanding-start');
					}
					mainContent.style.transform = 'translate3d(' + dx + 'px, 0, 0)';
					void mainContent.offsetWidth;
					root.classList.remove('is-sidebar-expanding-start');
					mainContent.style.transition = 'transform 135ms cubic-bezier(0.22, 1, 0.36, 1)';
					mainContent.style.transform = 'translate3d(0, 0, 0)';
					animTimer = setTimeout(finishAnimation, 175);
				}
			}
		}

		var initialCollapsed = false;
		try {
			initialCollapsed = window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
		} catch (_) {
			initialCollapsed = false;
		}
		applyCollapsed(initialCollapsed, false, false);

		function toggleSidebar() {
			var next = !root.classList.contains('is-sidebar-collapsed');
			applyCollapsed(next, true, true);
		}

		toggleBtn.addEventListener('click', toggleSidebar);

		if (mainContent) {
			mainContent.addEventListener('transitionend', function (e) {
				if (e.target === mainContent && e.propertyName === 'transform') {
					finishAnimation();
				}
			});
		}

		document.addEventListener('keydown', function (e) {
			if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'b' || e.key === 'B')) {
				var target = e.target;
				var tag = target && target.tagName ? target.tagName.toLowerCase() : '';
				if (tag === 'input' || tag === 'textarea' || (target && target.isContentEditable)) return;
				e.preventDefault();
				toggleSidebar();
			}
		});
	}

	initTheme();
	initThemedTooltips();
	initWindowControls();
	initSidebarToggle();
	initSidebarNav();
	initOverlayControls();
	setWelcomeVisible(!isOverlayMode && !hasProject());
	if (payload.lastProjectPath) {
		document.getElementById('open-last').hidden = false;
	}
	refreshStatus();
})();
