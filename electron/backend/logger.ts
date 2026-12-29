/**
 * Git Alpha replacement for vendor_lib/src/logger.ts (VS Code OutputChannel → appendable sink).
 */
export class Logger {
	private sink: (line: string) => void = () => { };

	public setSink(sink: (line: string) => void) {
		this.sink = sink;
	}

	public log(message: string) {
		const date = new Date();
		const pad2 = (n: number) => (n < 10 ? '0' + n : n.toString());
		const pad3 = (n: number) => (n < 10 ? '00' + n : n < 100 ? '0' + n : n.toString());
		const timestamp = date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) + ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds()) + '.' + pad3(date.getMilliseconds());
		this.sink('[' + timestamp + '] ' + message);
	}

	public logCmd(cmd: string, args: string[]) {
		this.log('> ' + cmd + ' ' + args.map((arg) => arg === ''
			? '""'
			: arg.startsWith('--format=')
				? '--format=...'
				: arg.includes(' ')
					? '"' + arg.replace(/"/g, '\\"') + '"'
					: arg
		).join(' '));
	}

	public logError(message: string) {
		this.log('ERROR: ' + message);
	}

	public dispose() { }
}
