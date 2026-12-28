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
		if (themeToggle) {
			themeToggle.addEventListener('click', function () {
				var current = document.documentElement.getAttribute('data-theme');
				transitionTheme(current === 'light' ? 'dark' : 'light');
			});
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
				if (window.gitfloat && typeof window.gitfloat.minimize === 'function') window.gitfloat.minimize();
			});
		}
		if (maximizeButton) {
			maximizeButton.addEventListener('click', function () {
				if (window.gitfloat && typeof window.gitfloat.toggleMaximize === 'function') window.gitfloat.toggleMaximize();
			});
		}
		if (closeButton) {
			closeButton.addEventListener('click', function () {
				if (window.gitfloat && typeof window.gitfloat.close === 'function') window.gitfloat.close();
			});
		}

		if (window.gitfloat && typeof window.gitfloat.onMaximizedChanged === 'function') {
			window.gitfloat.onMaximizedChanged(function (isMaximized) {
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
				if (window.gitfloat && typeof window.gitfloat.toggleMaximize === 'function') window.gitfloat.toggleMaximize();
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

	function initOverlayControls() {
		if (overlayToggle) {
			overlayToggle.addEventListener('click', function () {
				if (window.gitfloat && typeof window.gitfloat.toggleOverlay === 'function') {
					window.gitfloat.toggleOverlay(true);
				}
			});
		}

		if (!isOverlayMode) return;

		var controls = document.getElementById('overlay-controls');
		var passthroughBtn = document.getElementById('overlay-passthrough');
		var dragGraphBtn = document.getElementById('overlay-drag-graph');
		var exitBtn = document.getElementById('overlay-exit');
		if (controls) controls.hidden = false;

		var CONTROLS_POS_KEY = 'gitfloat-overlay-controls-pos';
		var GRAPH_HOOK_KEY = 'gitfloat-overlay-graph-hook-x';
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
			if (window.gitfloat && typeof window.gitfloat.setOverlayClickThrough === 'function') {
				window.gitfloat.setOverlayClickThrough(ignore);
			}
		}

		function setWheelCapture(enabled) {
			if (lastWheelCapture === enabled) return;
			lastWheelCapture = enabled;
			if (window.gitfloat && typeof window.gitfloat.setOverlayWheelCapture === 'function') {
				window.gitfloat.setOverlayWheelCapture(enabled);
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
				if (window.gitfloat && typeof window.gitfloat.toggleOverlay === 'function') {
					window.gitfloat.toggleOverlay(false);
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

		if (window.gitfloat && typeof window.gitfloat.onOverlayWheel === 'function') {
			window.gitfloat.onOverlayWheel(function (delta) {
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
			if (e.key === 'Escape' && window.gitfloat && typeof window.gitfloat.toggleOverlay === 'function') {
				window.gitfloat.toggleOverlay(false);
			}
		});
	}

	initTheme();
	initWindowControls();
	initSidebarNav();
	initOverlayControls();
	setWelcomeVisible(!isOverlayMode && !hasProject());
	if (payload.lastProjectPath) {
		document.getElementById('open-last').hidden = false;
	}
	refreshStatus();
})();
