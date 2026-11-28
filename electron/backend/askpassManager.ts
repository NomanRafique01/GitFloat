/*---------------------------------------------------------------------------------------------
 *  This code is based on the askpass implementation in the Microsoft Visual Studio Code Git Extension
 *  https://github.com/microsoft/vscode/blob/473af338e1bd9ad4d9853933da1cd9d5d9e07dc9/extensions/git/src/askpass.ts,
 *  which has the following copyright notice & license:
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See ./licenses/LICENSE_MICROSOFT for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { getNonce } from './utils';
import { Disposable, toDisposable } from './utils/disposable';

/** Electron-compatible askpass prompt: show a native input dialog. */
let electronAskpassPrompt: ((host: string, request: string, isPassword: boolean) => Promise<string>) | null = null;

/** Call once from gg-ipc to wire the Electron dialog. */
export function setAskpassPrompt(fn: typeof electronAskpassPrompt) {
  electronAskpassPrompt = fn;
}

export interface AskpassEnvironment {
	GIT_ASKPASS: string;
	ELECTRON_RUN_AS_NODE?: string;
	VSCODE_GIT_GRAPH_ASKPASS_NODE?: string;
	VSCODE_GIT_GRAPH_ASKPASS_MAIN?: string;
	VSCODE_GIT_GRAPH_ASKPASS_HANDLE?: string;
}

export interface AskpassRequest {
	host: string;
	request: string;
}

export class AskpassManager extends Disposable {
	private ipcHandlePath: string;
	private server: http.Server | null = null;
	private started = false;
	private enabled = true;

	constructor() {
		super();
		this.ipcHandlePath = getIPCHandlePath(getNonce());

		this.registerDisposable(
			// Close the Askpass Server
			toDisposable(() => {
				if (!this.server) return;
				try {
					this.server.close();
					if (process.platform !== 'win32') {
						fs.unlinkSync(this.ipcHandlePath);
					}
				} catch (e) { }
			})
		);
	}

	private ensureStarted(): void {
		if (this.started) return;
		this.started = true;
		this.server = http.createServer((req, res) => this.onRequest(req, res));
		try {
			this.server.listen(this.ipcHandlePath);
			this.server.on('error', () => { });
		} catch (err) {
			this.enabled = false;
		}
		if (process.platform !== 'win32') {
			fs.chmod(path.join(__dirname, 'askpass.sh'), '755', () => { });
			fs.chmod(path.join(__dirname, 'askpass-empty.sh'), '755', () => { });
		}
	}

	private onRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
		let reqData = '';
		req.setEncoding('utf8');
		req.on('data', (d) => reqData += d);
		req.on('end', () => {
			const data = JSON.parse(reqData) as AskpassRequest;
			const isPassword = /password/i.test(data.request);
			const prompt = electronAskpassPrompt
				? electronAskpassPrompt(data.host, data.request, isPassword)
				: Promise.resolve('');
			prompt.then((result) => {
				res.writeHead(200);
				res.end(JSON.stringify(result || ''));
			}, () => {
				res.writeHead(500);
				res.end();
			});
		});
	}

	public getEnv(): AskpassEnvironment {
		this.ensureStarted();
		return this.enabled
			? {
				ELECTRON_RUN_AS_NODE: '1',
				GIT_ASKPASS: path.join(__dirname, 'askpass.sh'),
				VSCODE_GIT_GRAPH_ASKPASS_NODE: process.execPath,
				VSCODE_GIT_GRAPH_ASKPASS_MAIN: path.join(__dirname, 'askpassMain.js'),
				VSCODE_GIT_GRAPH_ASKPASS_HANDLE: this.ipcHandlePath
			}
			: {
				GIT_ASKPASS: path.join(__dirname, 'askpass-empty.sh')
			};
	}
}

function getIPCHandlePath(nonce: string): string {
	if (process.platform === 'win32') {
		return '\\\\.\\pipe\\git-graph-askpass-' + nonce + '-sock';
	} else if (process.env['XDG_RUNTIME_DIR']) {
		return path.join(process.env['XDG_RUNTIME_DIR'] as string, 'git-graph-askpass-' + nonce + '.sock');
	} else {
		return path.join(os.tmpdir(), 'git-graph-askpass-' + nonce + '.sock');
	}
}
