/**
 * Type surface for the `vscode` runtime shim (node_modules/vscode).
 * Mirrors exactly the VS Code API members used by the ported Git Graph backend.
 */
declare module 'vscode' {
	export interface Disposable {
		dispose(): any;
	}

	export class ConfigurationChangeEvent {
		affectsConfiguration(section: string, scope?: Uri): boolean;
	}

	export class Uri {
		readonly fsPath: string;
		readonly path: string;
		static file(path: string): Uri;
	}

	export interface OutputChannel {
		appendLine(value: string): void;
		dispose(): void;
	}

	export interface InputBoxOptions {
		placeHolder?: string;
		prompt?: string;
		password?: boolean;
		ignoreFocusOut?: boolean;
		value?: string;
	}

	export interface Configuration {
		get<T>(section: string, defaultValue: T): T;
		get<T>(section: string): T | undefined;
		inspect<T>(section: string): { key: string; workspaceValue?: T; globalValue?: T } | undefined;
		has(section: string): boolean;
		update(section: string, value: any): Thenable<void>;
	}

	export type WorkspaceConfiguration = Configuration;

	/* Loose webview API types (only needed to compile the vendored test mocks) */
	export interface WebviewPanelOptions {
		[key: string]: any;
	}
	export interface WebviewOptions {
		[key: string]: any;
	}
	export interface Webview {
		[key: string]: any;
	}
	export interface WebviewPanel {
		[key: string]: any;
	}
	export interface WebviewPanelOnDidChangeViewStateEvent {
		readonly webviewPanel: WebviewPanel;
	}

	export enum ViewColumn {
		Active = -1,
		Beside = -2,
		One = 1,
		Two = 2,
		Three = 3,
		Four = 4,
		Five = 5,
		Six = 6,
		Seven = 7,
		Eight = 8,
		Nine = 9
	}

	export namespace window {
		function showErrorMessage(message: string, ...items: string[]): Thenable<string | undefined>;
		function showInformationMessage(message: string, ...items: string[]): Thenable<string | undefined>;
		function showInputBox(options?: InputBoxOptions): Thenable<string | undefined>;
		function createOutputChannel(name: string): OutputChannel;
		function openTerminal(options: any): void;
		function showTextDocument(document: any, column?: any, preserveFocus?: boolean): Thenable<any>;
	}

	export namespace workspace {
		function getConfiguration(section?: string, scope?: Uri | null): Configuration;
		function onDidChangeConfiguration(listener: (e: ConfigurationChangeEvent) => any): Disposable;
		export let workspaceFolders: ReadonlyArray<{ uri: Uri; name: string; index: number }> | undefined;
		function openTextDocument(uri: Uri): Thenable<any>;
	}
}
