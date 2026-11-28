"use strict";
/**
 * Minimal VS Code API shim so verbatim-ported Git Graph backend files
 * (dataSource.ts, askpassManager.ts) compile and run inside Electron's main process.
 * Only the members actually referenced by the ported code are implemented:
 *   - vscode.Uri.file(...).fsPath                    (dataSource.ts:553,583; utils.ts)
 *   - vscode.window.showErrorMessage / showInformationMessage / showInputBox
 *   - vscode.window.createOutputChannel / openTerminal
 *   - vscode.workspace.getConfiguration / onDidChangeConfiguration / workspaceFolders
 * Events emitted on `emitter` are consumed by electron/gg-ipc.cjs to render native dialogs.
 */
const EventEmitter = require("events");

const emitter = new EventEmitter();

class Uri {
	constructor(fsPath) {
		this.fsPath = fsPath;
		this.path = fsPath;
	}
	static file(p) {
		return new Uri(p);
	}
}

class ConfigurationChangeEvent {
	affectsConfiguration() {
		return false;
	}
}

let vscodeSettings = {};

function getConfiguration(section) {
	const values = (vscodeSettings || {})[section] || {};
	return {
		get: function (key, defaultValue) {
			return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : defaultValue;
		},
		inspect: function (key) {
			if (!Object.prototype.hasOwnProperty.call(values, key)) return undefined;
			return { key: section + "." + key, workspaceValue: values[key], globalValue: values[key] };
		},
		has: function (key) {
			return Object.prototype.hasOwnProperty.call(values, key);
		},
		update: function () {
			return Promise.resolve();
		}
	};
}

const ViewColumn = {
	Active: -1,
	Beside: -2,
	One: 1,
	Two: 2,
	Three: 3,
	Four: 4,
	Five: 5,
	Six: 6,
	Seven: 7,
	Eight: 8,
	Nine: 9
};

const window = {
	showErrorMessage: function (message) {
		emitter.emit("message", { type: "error", message: message });
		return Promise.resolve(undefined);
	},
	showInformationMessage: function (message) {
		emitter.emit("message", { type: "info", message: message });
		return Promise.resolve(undefined);
	},
	showInputBox: function (options) {
		return new Promise(function (resolve) {
			emitter.emit("input-box", { options: options, resolve: resolve });
		});
	},
	createOutputChannel: function () {
		return { appendLine: function () {}, dispose: function () {} };
	},
	openTerminal: function () {},
	showTextDocument: function () {
		return Promise.resolve(undefined);
	}
};

const workspace = {
	getConfiguration: getConfiguration,
	onDidChangeConfiguration: function () {
		return { dispose: function () {} };
	},
	workspaceFolders: undefined,
	openTextDocument: function () {
		return Promise.resolve({});
	}
};

function setVscodeSettings(settings) {
	vscodeSettings = settings || {};
}

module.exports = {
	Uri: Uri,
	ConfigurationChangeEvent: ConfigurationChangeEvent,
	ViewColumn: ViewColumn,
	window: window,
	workspace: workspace,
	emitter: emitter,
	setVscodeSettings: setVscodeSettings
};
