type DiffRow =
	| { readonly type: 'hunk'; readonly header: string }
	| {
		readonly type: 'line';
		readonly kind: 'add' | 'del' | 'ctx';
		readonly oldLine: number | null;
		readonly newLine: number | null;
		readonly content: string;
		readonly pairedContent: string | null;
	};

interface ActiveDiffRequest {
	readonly repo: string;
	readonly fromHash: string;
	readonly toHash: string;
	readonly oldFilePath: string;
	readonly newFilePath: string;
	readonly fileType: GG.GitFileStatus;
	readonly force: boolean;
}

const DIFF_ROW_HEIGHT = 20;
const DIFF_OVERSCAN = 12;
const MAX_HIGHLIGHT_LINE_LEN = 500;
const MAX_LRU_DIFF_CACHE = 15;

const diffLruCache = new Map<string, GG.GitFileDiff>();

function makeDiffCacheKey(req: ActiveDiffRequest): string {
	return `${req.repo}|${req.fromHash}|${req.toHash}|${req.oldFilePath}|${req.newFilePath}|${req.force ? 1 : 0}`;
}

function getCachedDiff(req: ActiveDiffRequest): GG.GitFileDiff | null {
	if (req.fromHash === UNCOMMITTED || req.toHash === UNCOMMITTED) return null;
	const key = makeDiffCacheKey(req);
	const hit = diffLruCache.get(key);
	if (!hit) return null;
	diffLruCache.delete(key);
	diffLruCache.set(key, hit);
	return hit;
}

function setCachedDiff(req: ActiveDiffRequest, diff: GG.GitFileDiff): void {
	if (req.fromHash === UNCOMMITTED || req.toHash === UNCOMMITTED) return;
	const key = makeDiffCacheKey(req);
	if (diffLruCache.has(key)) diffLruCache.delete(key);
	diffLruCache.set(key, diff);
	if (diffLruCache.size > MAX_LRU_DIFF_CACHE) {
		const oldest = diffLruCache.keys().next().value;
		if (oldest !== undefined) diffLruCache.delete(oldest);
	}
}

function clearDiffCache(): void {
	diffLruCache.clear();
}

function getDiffLangFamily(filePath: string): string {
	const dot = filePath.lastIndexOf('.');
	const ext = dot >= 0 ? filePath.slice(dot + 1).toLowerCase() : '';
	switch (ext) {
		case 'ts': case 'tsx': case 'js': case 'jsx': case 'mjs': case 'cjs':
			return 'js';
		case 'rs':
			return 'rust';
		case 'py': case 'pyw':
			return 'py';
		case 'go':
			return 'go';
		case 'java': case 'kt': case 'kts': case 'cs': case 'c': case 'cpp': case 'cc': case 'h': case 'hpp':
			return 'c';
		case 'json': case 'jsonc':
			return 'json';
		case 'html': case 'htm': case 'xml': case 'svg': case 'vue':
			return 'html';
		case 'css': case 'scss': case 'less':
			return 'css';
		case 'sh': case 'bash': case 'zsh': case 'ps1': case 'yml': case 'yaml': case 'toml':
			return 'shell';
		case 'sql':
			return 'sql';
		case 'md': case 'markdown':
			return 'md';
		default:
			return 'plain';
	}
}

const KEYWORD_SETS: { [lang: string]: RegExp } = {
	js: /\b(async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|from|function|if|implements|import|in|instanceof|interface|let|new|null|of|package|private|protected|public|readonly|return|static|super|switch|this|throw|true|try|type|typeof|undefined|var|void|while|with|yield)\b/,
	rust: /\b(as|async|await|break|const|continue|crate|dyn|else|enum|extern|false|fn|for|if|impl|in|let|loop|match|mod|move|mut|pub|ref|return|self|Self|static|struct|super|trait|true|type|unsafe|use|where|while|Option|Result|Some|None|Ok|Err|String|Vec)\b/,
	py: /\b(and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b/,
	go: /\b(break|case|chan|const|continue|default|defer|else|fallthrough|false|for|func|go|goto|if|import|interface|map|nil|package|range|return|select|struct|switch|true|type|var)\b/,
	c: /\b(abstract|auto|bool|break|case|catch|char|class|const|continue|default|delete|do|double|else|enum|explicit|extern|false|final|float|for|friend|goto|if|implements|import|inline|int|interface|long|namespace|new|null|nullptr|operator|override|private|protected|public|return|short|signed|sizeof|static|struct|switch|template|this|throw|true|try|typedef|typename|unsigned|using|virtual|void|volatile|while)\b/,
	sql: /\b(SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|DROP|JOIN|INNER|LEFT|RIGHT|ON|AND|OR|NOT|NULL|AS|ORDER|BY|GROUP|HAVING|LIMIT|DISTINCT|UNION|ALL|select|from|where|insert|into|values|update|set|delete|create|table|alter|drop|join|inner|left|right|on|and|or|not|null|as|order|by|group|having|limit|distinct|union|all)\b/,
	json: /\b(true|false|null)\b/,
	shell: /\b(if|then|else|elif|fi|for|while|do|done|case|esac|in|function|return|exit|export|local|true|false)\b/
};

function computeIntralineRange(a: string, b: string): [number, number] | null {
	if (a.length === 0 || b.length === 0 || a === b) return null;
	if (a.length > MAX_HIGHLIGHT_LINE_LEN || b.length > MAX_HIGHLIGHT_LINE_LEN) return null;

	const minLen = Math.min(a.length, b.length);
	let prefix = 0;
	while (prefix < minLen && a.charCodeAt(prefix) === b.charCodeAt(prefix)) {
		prefix++;
	}

	let suffix = 0;
	while (
		suffix < minLen - prefix &&
		a.charCodeAt(a.length - 1 - suffix) === b.charCodeAt(b.length - 1 - suffix)
	) {
		suffix++;
	}

	const end = a.length - suffix;
	if (prefix >= end) return null;
	// Skip highlighting if almost the entire line changed (noise)
	if (prefix === 0 && suffix === 0) return null;
	return [prefix, end];
}

function highlightLineHtml(line: string, lang: string, intraRange: [number, number] | null): string {
	if (line.length === 0) return '&nbsp;';
	if (line.length > MAX_HIGHLIGHT_LINE_LEN || lang === 'plain') {
		return renderWithIntraline(line, intraRange, false);
	}

	return renderWithIntraline(line, intraRange, true, lang);
}

function tokenizeSegment(text: string, lang: string): string {
	if (text.length === 0) return '';
	if (lang === 'html') {
		return text.replace(/(<!--.*?-->|<\/?[A-Za-z0-9_-]+(?:\s|>|\/)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, (m) => {
			if (m.startsWith('<!--')) return '<span class="tok-comment">' + escapeHtml(m) + '</span>';
			if (m.startsWith('"') || m.startsWith("'")) return '<span class="tok-string">' + escapeHtml(m) + '</span>';
			return '<span class="tok-tag">' + escapeHtml(m) + '</span>';
		}).replace(/([^<]+)(?=<span|$)/g, (plain) => plain.indexOf('<') >= 0 ? plain : escapeHtml(plain));
	}

	const kwRegex = KEYWORD_SETS[lang];
	const tokenRegex = lang === 'py' || lang === 'shell'
		? /(#.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g
		: /(\/\/.*$|\/\*.*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

	let out = '';
	let lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = tokenRegex.exec(text)) !== null) {
		if (match.index > lastIndex) {
			out += escapeHtml(text.slice(lastIndex, match.index));
		}
		const tok = match[0];
		const first = tok.charCodeAt(0);
		if (tok.startsWith('//') || tok.startsWith('/*') || (first === 35 && (lang === 'py' || lang === 'shell'))) {
			out += '<span class="tok-comment">' + escapeHtml(tok) + '</span>';
		} else if (first === 34 || first === 39 || first === 96) {
			const isJsonKey = lang === 'json' && text.slice(match.index + tok.length).replace(/^\s+/, '').startsWith(':');
			out += '<span class="' + (isJsonKey ? 'tok-tag' : 'tok-string') + '">' + escapeHtml(tok) + '</span>';
		} else if (first >= 48 && first <= 57) {
			out += '<span class="tok-number">' + escapeHtml(tok) + '</span>';
		} else if (kwRegex && kwRegex.test(tok)) {
			out += '<span class="tok-keyword">' + escapeHtml(tok) + '</span>';
		} else if (first >= 65 && first <= 90 && tok.length > 1) {
			out += '<span class="tok-type">' + escapeHtml(tok) + '</span>';
		} else {
			out += escapeHtml(tok);
		}
		lastIndex = tokenRegex.lastIndex;
	}
	if (lastIndex < text.length) {
		out += escapeHtml(text.slice(lastIndex));
	}
	return out;
}

function renderWithIntraline(
	line: string,
	intraRange: [number, number] | null,
	highlight: boolean,
	lang: string = 'plain'
): string {
	const renderPart = (part: string) => (highlight ? tokenizeSegment(part, lang) : escapeHtml(part));
	if (!intraRange) {
		return renderPart(line);
	}
	const [start, end] = intraRange;
	return (
		renderPart(line.slice(0, start)) +
		'<mark class="cdvDiffIntraline">' +
		renderPart(line.slice(start, end)) +
		'</mark>' +
		renderPart(line.slice(end))
	);
}

function flattenDiffHunks(hunks: ReadonlyArray<GG.GitDiffHunk>): DiffRow[] {
	const rows: DiffRow[] = [];
	for (let h = 0; h < hunks.length; h++) {
		const hunk = hunks[h];
		rows.push({ type: 'hunk', header: hunk.header });

		const lines = hunk.lines;
		let i = 0;
		while (i < lines.length) {
			if (lines[i].kind === 'del') {
				const delStart = i;
				while (i < lines.length && lines[i].kind === 'del') i++;
				const delCount = i - delStart;

				const addStart = i;
				while (i < lines.length && lines[i].kind === 'add') i++;
				const addCount = i - addStart;

				const pairCount = Math.min(delCount, addCount);
				for (let d = 0; d < delCount; d++) {
					const ln = lines[delStart + d];
					rows.push({
						type: 'line',
						kind: 'del',
						oldLine: ln.oldLine,
						newLine: ln.newLine,
						content: ln.content,
						pairedContent: d < pairCount ? lines[addStart + d].content : null
					});
				}
				for (let a = 0; a < addCount; a++) {
					const ln = lines[addStart + a];
					rows.push({
						type: 'line',
						kind: 'add',
						oldLine: ln.oldLine,
						newLine: ln.newLine,
						content: ln.content,
						pairedContent: a < pairCount ? lines[delStart + a].content : null
					});
				}
			} else {
				const ln = lines[i];
				rows.push({
					type: 'line',
					kind: ln.kind,
					oldLine: ln.oldLine,
					newLine: ln.newLine,
					content: ln.content,
					pairedContent: null
				});
				i++;
			}
		}
	}
	return rows;
}

function formatByteSize(bytes: number | null): string {
	if (bytes === null) return 'Unknown size';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

class VirtualDiffViewer {
	private container: HTMLElement | null = null;
	private scrollElem: HTMLElement | null = null;
	private viewportElem: HTMLElement | null = null;
	private rows: DiffRow[] = [];
	private lang: string = 'plain';
	private rafId: number | null = null;
	private lastStart = -1;
	private lastEnd = -1;
	private onScrollBound: (() => void) | null = null;
	private onResizeBound: (() => void) | null = null;

	public mount(
		container: HTMLElement,
		diff: GG.GitFileDiff,
		req: ActiveDiffRequest,
		_onBack: () => void,
		onForceLoad: (req: ActiveDiffRequest) => void
	): void {
		this.destroy();
		this.container = container;
		const displayPath = diff.newFilePath || diff.oldFilePath;
		this.lang = getDiffLangFamily(displayPath);

		const statusLabel = diff.status === 'A' ? 'Added'
			: diff.status === 'D' ? 'Deleted'
				: diff.status === 'R' ? 'Renamed'
					: diff.status === 'U' ? 'Untracked'
						: 'Modified';
		const statusClass = diff.status === 'A' || diff.status === 'U' ? 'added'
			: diff.status === 'D' ? 'deleted'
				: diff.status === 'R' ? 'renamed'
					: 'modified';

		const pathHtml = diff.status === 'R' && diff.oldFilePath !== diff.newFilePath
			? `${escapeHtml(diff.oldFilePath)} <span class="cdvDiffArrow">&rarr;</span> ${escapeHtml(diff.newFilePath)}`
			: escapeHtml(displayPath);

		const statsHtml = diff.kind === 'text'
			? `<span class="cdvDiffStatAdd">+${diff.additions}</span><span class="cdvDiffStatDel">-${diff.deletions}</span>`
			: '';

		container.innerHTML =
			`<div class="cdvDiffRoot">` +
				`<div class="cdvDiffHeader">` +
					`<span class="cdvDiffBadge ${statusClass}">${escapeHtml(statusLabel)}</span>` +
					`<span class="cdvDiffFilePath" title="${escapeHtml(displayPath)}">${pathHtml}</span>` +
					`<span class="cdvDiffStats">${statsHtml}</span>` +
				`</div>` +
				`<div id="cdvDiffBody" class="cdvDiffBody"></div>` +
			`</div>`;

		const bodyElem = document.getElementById('cdvDiffBody');
		if (!bodyElem) return;

		if (diff.kind === 'text') {
			this.rows = flattenDiffHunks(diff.hunks);
			const totalHeight = this.rows.length * DIFF_ROW_HEIGHT;
			bodyElem.innerHTML =
				`<div class="cdvDiffSpacer" style="height:${totalHeight}px">` +
					`<div id="cdvDiffViewport" class="cdvDiffViewport"></div>` +
				`</div>`;
			this.scrollElem = bodyElem;
			this.viewportElem = document.getElementById('cdvDiffViewport');

			this.onScrollBound = () => this.scheduleRender();
			this.onResizeBound = () => {
				this.lastStart = -1;
				this.lastEnd = -1;
				this.scheduleRender();
			};
			bodyElem.addEventListener('scroll', this.onScrollBound, { passive: true });
			window.addEventListener('resize', this.onResizeBound);
			this.renderVisibleRows();
			return;
		}

		if (diff.kind === 'image') {
			const oldCard = diff.oldImageDataUrl
				? `<div class="cdvDiffImagePane"><div class="cdvDiffImageMeta">Before (${formatByteSize(diff.oldSize)})</div><img src="${diff.oldImageDataUrl}" alt="Before"></div>`
				: '';
			const newCard = diff.newImageDataUrl
				? `<div class="cdvDiffImagePane"><div class="cdvDiffImageMeta">After (${formatByteSize(diff.newSize)})</div><img src="${diff.newImageDataUrl}" alt="After"></div>`
				: '';
			bodyElem.innerHTML = `<div class="cdvDiffImageGrid">${oldCard}${newCard}</div>`;
			return;
		}

		if (diff.kind === 'too_large') {
			bodyElem.innerHTML =
				`<div class="cdvDiffNotice">` +
					`<div class="cdvDiffNoticeTitle">Large diff skipped for performance</div>` +
					`<div class="cdvDiffNoticeSub">${escapeHtml(diff.reason || 'File exceeds safe auto-render threshold.')}</div>` +
					`<button type="button" id="cdvDiffForceBtn" class="cdvDiffForceBtn">Load diff anyway</button>` +
				`</div>`;
			const forceBtn = document.getElementById('cdvDiffForceBtn');
			if (forceBtn) {
				forceBtn.addEventListener('click', () => {
					onForceLoad({
						repo: req.repo,
						fromHash: req.fromHash,
						toHash: req.toHash,
						oldFilePath: req.oldFilePath,
						newFilePath: req.newFilePath,
						fileType: req.fileType,
						force: true
					});
				});
			}
			return;
		}

		bodyElem.innerHTML =
			`<div class="cdvDiffNotice">` +
				`<div class="cdvDiffNoticeTitle">${diff.kind === 'binary' ? 'Binary file' : 'No text diff'}</div>` +
				`<div class="cdvDiffNoticeSub">${escapeHtml(diff.reason || 'No line changes to display.')}</div>` +
			`</div>`;
	}

	private scheduleRender(): void {
		if (this.rafId !== null) return;
		this.rafId = window.requestAnimationFrame(() => {
			this.rafId = null;
			this.renderVisibleRows();
		});
	}

	private renderVisibleRows(): void {
		if (!this.scrollElem || !this.viewportElem) return;
		const scrollTop = this.scrollElem.scrollTop;
		const viewHeight = this.scrollElem.clientHeight || 320;
		const start = Math.max(0, Math.floor(scrollTop / DIFF_ROW_HEIGHT) - DIFF_OVERSCAN);
		const end = Math.min(this.rows.length, Math.ceil((scrollTop + viewHeight) / DIFF_ROW_HEIGHT) + DIFF_OVERSCAN);

		if (start === this.lastStart && end === this.lastEnd) return;
		this.lastStart = start;
		this.lastEnd = end;

		this.viewportElem.style.transform = `translateY(${start * DIFF_ROW_HEIGHT}px)`;

		let html = '';
		for (let i = start; i < end; i++) {
			const row = this.rows[i];
			if (row.type === 'hunk') {
				html += `<div class="cdvDiffRow hunk"><span class="cdvDiffLn"></span><span class="cdvDiffLn"></span><span class="cdvDiffSign"></span><span class="cdvDiffCode">${escapeHtml(row.header)}</span></div>`;
			} else {
				const oldLn = row.oldLine !== null ? String(row.oldLine) : '';
				const newLn = row.newLine !== null ? String(row.newLine) : '';
				const sign = row.kind === 'add' ? '+' : row.kind === 'del' ? '-' : ' ';
				const intra = row.pairedContent !== null ? computeIntralineRange(row.content, row.pairedContent) : null;
				const codeHtml = highlightLineHtml(row.content, this.lang, intra);
				html += `<div class="cdvDiffRow ${row.kind}"><span class="cdvDiffLn">${oldLn}</span><span class="cdvDiffLn">${newLn}</span><span class="cdvDiffSign">${sign}</span><span class="cdvDiffCode">${codeHtml}</span></div>`;
			}
		}
		this.viewportElem.innerHTML = html;
	}

	public destroy(): void {
		if (this.rafId !== null) {
			window.cancelAnimationFrame(this.rafId);
			this.rafId = null;
		}
		if (this.scrollElem && this.onScrollBound) {
			this.scrollElem.removeEventListener('scroll', this.onScrollBound);
		}
		if (this.onResizeBound) {
			window.removeEventListener('resize', this.onResizeBound);
		}
		if (this.container) {
			this.container.innerHTML = '';
		}
		this.container = null;
		this.scrollElem = null;
		this.viewportElem = null;
		this.rows = [];
		this.lastStart = -1;
		this.lastEnd = -1;
		this.onScrollBound = null;
		this.onResizeBound = null;
	}
}
