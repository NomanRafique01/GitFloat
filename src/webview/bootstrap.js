/**
 * GitFloat bootstrap shim — bridges the verbatim-ported Git Graph webview code
 * (which expects the VS Code webview API) onto GitFloat's Electron IPC.
 * Must load BEFORE the compiled webview scripts.
 */
(function () {
	'use strict';

	var gg = window.gitfloat;

	/* ---- Synchronous boot state (main.ts reads VSCODE_API.getState() at eval time) ---- */
	var payload = gg.getGGState();
	var initialState = payload.initialState;
	var globalState = payload.globalState;
	var workspaceState = payload.workspaceState;
	var webviewState = payload.webviewState;

	/* Vendor (gitGraphView.ts) injects these as top-level script globals */
	window.initialState = initialState;
	window.globalState = globalState;
	window.workspaceState = workspaceState;

	window.__ggPayload = payload;

	/* No repository open: remove the vendored view skeleton so main.ts
	   (which early-exits when #view is missing) never boots; the welcome
	   overlay in shell.js covers the window instead. */
	if (!initialState.repos || Object.keys(initialState.repos).length === 0) {
		var viewSkeleton = document.getElementById('view');
		if (viewSkeleton && viewSkeleton.parentNode) viewSkeleton.parentNode.removeChild(viewSkeleton);
	}

	/* ---- acquireVsCodeApi() shim (web/utils.ts:2) ---- */
	var api = {
		postMessage: function (msg) {
			if (msg && msg.command === '__setState') {
				gg.setWebviewState(msg.state);
				return;
			}
			gg.sendGGRequest(msg);
		},
		getState: function () {
			return webviewState;
		},
		setState: function (state) {
			webviewState = state;
			gg.setWebviewState(state);
		}
	};
	window.acquireVsCodeApi = function () {
		return api;
	};

	/* ---- Response re-dispatch: gg:response -> window MessageEvent (web/main.ts:3192) ---- */
	gg.onGGResponse(function (msg) {
		window.postMessage(msg, '*');
	});

	/* ---- VS Code theme variables, inline on <html> (getVSCodeStyle reads inline styles) ---- */
	// Values from the VS Code Dark+ theme.
	var VSCODE_VARS = {
		'--vscode-font-family': '-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif',
		'--vscode-font-size': '13px',
		'--vscode-editor-font-family': 'Consolas, Courier New, monospace',
		'--vscode-editor-font-size': '14px',
		'--vscode-editor-background': '#1e1e1e',
		'--vscode-editor-foreground': '#cccccc',
		'--vscode-editor-findMatchHighlightBackground': 'rgba(234, 92, 0, 0.33)',
		'--vscode-editor-findMatchHighlightBorder': 'rgba(234, 92, 0, 0.65)',
		'--vscode-editorSuggestWidget-foreground': '#bbbbbb',
		'--vscode-editorWidget-background': '#252526',
		'--vscode-focusBorder': '#007fd4',
		'--vscode-gitDecoration-addedResourceForeground': '#81b88b',
		'--vscode-gitDecoration-deletedResourceForeground': '#c74e39',
		'--vscode-gitDecoration-modifiedResourceForeground': '#e2c08d',
		'--vscode-input-background': '#3c3c3c',
		'--vscode-input-foreground': '#cccccc',
		'--vscode-input-placeholderForeground': '#a6a6a6',
		'--vscode-inputOption-activeBackground': 'rgba(0, 127, 212, 0.4)',
		'--vscode-inputOption-activeBorder': '#007acc',
		'--vscode-inputValidation-errorBackground': '#5a1d1d',
		'--vscode-inputValidation-errorBorder': '#be1100',
		'--vscode-menu-background': '#252526',
		'--vscode-menu-border': '#454545',
		'--vscode-menu-foreground': '#cccccc',
		'--vscode-menu-selectionBackground': '#04395e',
		'--vscode-menu-selectionBorder': 'rgba(0, 0, 0, 0)',
		'--vscode-menu-selectionForeground': '#ffffff',
		'--vscode-menu-separatorBackground': '#454545',
		'--vscode-scrollbar-shadow': '#000000',
		'--vscode-selection-background': '#04395e',
		'--vscode-textLink-foreground': '#3794ff',
		'--vscode-textLink-activeForeground': '#3794ff',
		'--vscode-widget-shadow': 'rgba(0, 0, 0, 0.25)'
	};
	var root = document.documentElement;
	for (var name in VSCODE_VARS) {
		if (Object.prototype.hasOwnProperty.call(VSCODE_VARS, name)) {
			root.style.setProperty(name, VSCODE_VARS[name]);
		}
	}
	root.classList.add('vscode-dark');

	/* ---- Graph colour variables (mirrors gitGraphView.ts:706-710, 758) ---- */
	var colours = initialState.config.graph.colours;
	var colorVars = '', colorParams = '';
	for (var i = 0; i < colours.length; i++) {
		colorVars += '--git-graph-color' + i + ':' + colours[i] + '; ';
		colorParams += '[data-color="' + i + '"]{--git-graph-color:var(--git-graph-color' + i + ');} ';
	}
	var styleElem = document.createElement('style');
	styleElem.textContent = 'body{' + colorVars + '} ' + colorParams;
	document.head.appendChild(styleElem);
})();
