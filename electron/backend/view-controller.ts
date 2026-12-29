/**
 * Electron analog of vendor_lib/src/gitGraphView.ts `onMessage` router (Git Graph v1.30.0, MIT).
 * Receives RequestMessages from the webview, calls the DataSource, and sends ResponseMessages back.
 * VS Code-only commands are answered with an error string so the vendored dialogs always resolve.
 */
import * as path from 'path';
import { DataSource, GitConfigKey } from './dataSource';
import { UNCOMMITTED, copyToClipboard } from './utils';
import {
	getGlobalState,
	getRepoState,
	setGlobalState,
	setRepoState,
	setWorkspaceState
} from './bootstrap';
import {
	GitGraphViewGlobalState,
	GitGraphViewWorkspaceState,
	GitRepoState,
	LoadGitGraphViewTo,
	RequestMessage,
	ResponseMessage
} from './types';

export interface ViewControllerHooks {
	getProjectRoot: () => string | null;
	setProjectRoot: (root: string | null) => void;
	openTerminal: (cwd: string) => void;
	openExternalUrl: (url: string) => Promise<string | null>;
	showErrorDialog: (message: string) => void;
	saveDialog: (defaultPath: string) => Promise<string | null>;
}

const NOT_AVAILABLE = 'This action is not available in Git Alpha.';

export class ViewController {
	private loadRepoInfoRefreshId = 0;
	private loadCommitsRefreshId = 0;
	private currentRepo: string | null = null;

	constructor(
		private readonly send: (msg: ResponseMessage) => void,
		private dataSource: DataSource | null,
		private readonly hooks: ViewControllerHooks
	) { }

	public setDataSource(dataSource: DataSource) {
		this.dataSource = dataSource;
	}

	/** Called by the repo watcher / refresh button. */
	public get refreshMessage(): ResponseMessage {
		return { command: 'refresh' } as ResponseMessage;
	}

	public isReady() {
		return this.dataSource !== null;
	}

	public async onMessage(msg: RequestMessage) {
		const m = msg as any;
		if (typeof m.command !== 'string') return;

		if (this.dataSource === null) {
			this.handleDemo(m);
			return;
		}

		const ds = this.dataSource;
		switch (m.command) {
			/* ---- Data Loading ---- */
			case 'loadRepos': {
				if (m.check) {
					const root = this.hooks.getProjectRoot();
					if (root !== null && (await ds.repoRoot(root)) === null) {
						this.hooks.setProjectRoot(null);
						this.send({ command: 'loadRepos', repos: {}, lastActiveRepo: null, loadViewTo: null } as ResponseMessage);
					}
				}
				break;
			}
			case 'loadRepoInfo': {
				this.loadRepoInfoRefreshId = m.refreshId;
				const repoInfo = await ds.getRepoInfo(m.repo, m.showRemoteBranches, m.showStashes, m.hideRemotes);
				let isRepo = true;
				if (repoInfo.error) {
					isRepo = (await ds.repoRoot(m.repo)) !== null;
					if (!isRepo) repoInfo.error = null;
				}
				this.send({
					command: 'loadRepoInfo',
					refreshId: m.refreshId,
					...repoInfo,
					isRepo: isRepo
				} as ResponseMessage);
				if (m.repo !== this.currentRepo) {
					this.currentRepo = m.repo;
					this.hooks.setProjectRoot(m.repo);
				}
				break;
			}
			case 'loadCommits': {
				this.loadCommitsRefreshId = m.refreshId;
				this.send({
					command: 'loadCommits',
					refreshId: m.refreshId,
					onlyFollowFirstParent: m.onlyFollowFirstParent,
					...await ds.getCommits(m.repo, m.branches, m.maxCommits, m.showTags, m.showRemoteBranches, m.includeCommitsMentionedByReflogs, m.onlyFollowFirstParent, m.commitOrdering, m.remotes, m.hideRemotes, m.stashes)
				} as ResponseMessage);
				break;
			}
			case 'loadConfig': {
				this.send({
					command: 'loadConfig',
					repo: m.repo,
					...await ds.getConfig(m.repo, m.remotes)
				} as ResponseMessage);
				break;
			}
			case 'commitDetails': {
				const data = await Promise.all([
					m.commitHash === UNCOMMITTED
						? ds.getUncommittedDetails(m.repo)
						: m.stash === null
							? ds.getCommitDetails(m.repo, m.commitHash, m.hasParents)
							: ds.getStashDetails(m.repo, m.commitHash, m.stash),
					Promise.resolve<string | null>(null) // avatars disabled
				]);
				this.send({
					command: 'commitDetails',
					...data[0],
					avatar: data[1],
					codeReview: null,
					refresh: m.refresh
				} as ResponseMessage);
				break;
			}
			case 'compareCommits': {
				this.send({
					command: 'compareCommits',
					commitHash: m.commitHash,
					compareWithHash: m.compareWithHash,
					...await ds.getCommitComparison(m.repo, m.fromHash, m.toHash),
					codeReview: null,
					refresh: m.refresh
				} as ResponseMessage);
				break;
			}
			case 'tagDetails': {
				this.send({
					command: 'tagDetails',
					tagName: m.tagName,
					commitHash: m.commitHash,
					...await ds.getTagDetails(m.repo, m.tagName)
				} as ResponseMessage);
				break;
			}

			/* ---- State Persistence ---- */
			case 'setGlobalViewState': {
				let error: string | null = null;
				try {
					setGlobalState(m.state as GitGraphViewGlobalState);
				} catch (err) {
					error = err instanceof Error ? err.message : 'Unknown error occurred';
				}
				this.send({ command: 'setGlobalViewState', error: error } as ResponseMessage);
				break;
			}
			case 'setWorkspaceViewState': {
				let error: string | null = null;
				try {
					setWorkspaceState(m.state as GitGraphViewWorkspaceState);
				} catch (err) {
					error = err instanceof Error ? err.message : 'Unknown error occurred';
				}
				this.send({ command: 'setWorkspaceViewState', error: error } as ResponseMessage);
				break;
			}
			case 'setRepoState': {
				setRepoState(m.repo, m.state as GitRepoState);
				break;
			}

			/* ---- Clipboard / Shell ---- */
			case 'copyToClipboard': {
				this.send({ command: 'copyToClipboard', type: m.type, error: await copyToClipboard(m.data) } as ResponseMessage);
				break;
			}
			case 'copyFilePath': {
				this.send({
					command: 'copyFilePath',
					error: await copyToClipboard(m.absolute ? path.join(m.repo, m.filePath) : m.filePath)
				} as ResponseMessage);
				break;
			}
			case 'openExternalUrl': {
				this.send({ command: 'openExternalUrl', error: await this.hooks.openExternalUrl(m.url) } as ResponseMessage);
				break;
			}
			case 'openTerminal': {
				try {
					this.hooks.openTerminal(m.repo);
					this.send({ command: 'openTerminal', error: null } as ResponseMessage);
				} catch (err) {
					this.send({ command: 'openTerminal', error: err instanceof Error ? err.message : 'Unknown error occurred' } as ResponseMessage);
				}
				break;
			}
			case 'showErrorMessage': {
				this.hooks.showErrorDialog(m.message);
				break;
			}
			case 'openFile': {
				this.send({ command: 'openFile', error: NOT_AVAILABLE } as ResponseMessage);
				break;
			}

			/* ---- Local Mutations ---- */
			case 'addTag': {
				const errorInfos = [await ds.addTag(m.repo, m.tagName, m.commitHash, m.type, m.message, m.force)];
				if (errorInfos[0] === null && m.pushToRemote !== null) {
					errorInfos.push(...await ds.pushTag(m.repo, m.tagName, [m.pushToRemote], m.commitHash, false));
				}
				this.send({
					command: 'addTag',
					repo: m.repo,
					tagName: m.tagName,
					pushToRemote: m.pushToRemote,
					commitHash: m.commitHash,
					errors: errorInfos
				} as ResponseMessage);
				break;
			}
			case 'applyStash': {
				this.send({ command: 'applyStash', error: await ds.applyStash(m.repo, m.selector, m.reinstateIndex) } as ResponseMessage);
				break;
			}
			case 'branchFromStash': {
				this.send({ command: 'branchFromStash', error: await ds.branchFromStash(m.repo, m.selector, m.branchName) } as ResponseMessage);
				break;
			}
			case 'checkoutBranch': {
				const errorInfos = [await ds.checkoutBranch(m.repo, m.branchName, m.remoteBranch)];
				if (errorInfos[0] === null && m.pullAfterwards !== null) {
					errorInfos.push(await ds.pullBranch(m.repo, m.pullAfterwards.branchName, m.pullAfterwards.remote, m.pullAfterwards.createNewCommit, m.pullAfterwards.squash));
				}
				this.send({ command: 'checkoutBranch', pullAfterwards: m.pullAfterwards, errors: errorInfos } as ResponseMessage);
				break;
			}
			case 'checkoutCommit': {
				this.send({ command: 'checkoutCommit', error: await ds.checkoutCommit(m.repo, m.commitHash) } as ResponseMessage);
				break;
			}
			case 'cherrypickCommit': {
				const errorInfos = [await ds.cherrypickCommit(m.repo, m.commitHash, m.parentIndex, m.recordOrigin, m.noCommit)];
				this.send({ command: 'cherrypickCommit', errors: errorInfos } as ResponseMessage);
				break;
			}
			case 'cleanUntrackedFiles': {
				this.send({ command: 'cleanUntrackedFiles', error: await ds.cleanUntrackedFiles(m.repo, m.directories) } as ResponseMessage);
				break;
			}
			case 'createArchive': {
				this.send({ command: 'createArchive', error: await this.createArchive(m.repo, m.ref) } as ResponseMessage);
				break;
			}
			case 'createBranch': {
				this.send({ command: 'createBranch', errors: await ds.createBranch(m.repo, m.branchName, m.commitHash, m.checkout, m.force) } as ResponseMessage);
				break;
			}
			case 'deleteBranch': {
				const errorInfos = [await ds.deleteBranch(m.repo, m.branchName, m.forceDelete)];
				if (errorInfos[0] === null) {
					for (let i = 0; i < m.deleteOnRemotes.length; i++) {
						errorInfos.push(await ds.deleteRemoteBranch(m.repo, m.branchName, m.deleteOnRemotes[i]));
					}
				}
				this.send({
					command: 'deleteBranch',
					repo: m.repo,
					branchName: m.branchName,
					deleteOnRemotes: m.deleteOnRemotes,
					errors: errorInfos
				} as ResponseMessage);
				break;
			}
			case 'deleteTag': {
				this.send({ command: 'deleteTag', error: await ds.deleteTag(m.repo, m.tagName, m.deleteOnRemote) } as ResponseMessage);
				break;
			}
			case 'dropCommit': {
				this.send({ command: 'dropCommit', error: await ds.dropCommit(m.repo, m.commitHash) } as ResponseMessage);
				break;
			}
			case 'dropStash': {
				this.send({ command: 'dropStash', error: await ds.dropStash(m.repo, m.selector) } as ResponseMessage);
				break;
			}
			case 'merge': {
				this.send({ command: 'merge', actionOn: m.actionOn, error: await ds.merge(m.repo, m.obj, m.actionOn, m.createNewCommit, m.squash, m.noCommit) } as ResponseMessage);
				break;
			}
			case 'popStash': {
				this.send({ command: 'popStash', error: await ds.popStash(m.repo, m.selector, m.reinstateIndex) } as ResponseMessage);
				break;
			}
			case 'pushStash': {
				this.send({ command: 'pushStash', error: await ds.pushStash(m.repo, m.message, m.includeUntracked) } as ResponseMessage);
				break;
			}
			case 'rebase': {
				this.send({ command: 'rebase', actionOn: m.actionOn, interactive: m.interactive, error: await ds.rebase(m.repo, m.obj, m.actionOn, m.ignoreDate, m.interactive) } as ResponseMessage);
				break;
			}
			case 'renameBranch': {
				this.send({ command: 'renameBranch', error: await ds.renameBranch(m.repo, m.oldName, m.newName) } as ResponseMessage);
				break;
			}
			case 'resetToCommit': {
				this.send({ command: 'resetToCommit', error: await ds.resetToCommit(m.repo, m.commit, m.resetMode) } as ResponseMessage);
				break;
			}
			case 'revertCommit': {
				this.send({ command: 'revertCommit', error: await ds.revertCommit(m.repo, m.commitHash, m.parentIndex) } as ResponseMessage);
				break;
			}
			case 'editUserDetails': {
				const errorInfos = [
					await ds.setConfigValue(m.repo, GitConfigKey.UserName, m.name, m.location),
					await ds.setConfigValue(m.repo, GitConfigKey.UserEmail, m.email, m.location)
				];
				if (errorInfos[0] === null && errorInfos[1] === null) {
					if (m.deleteLocalName) {
						errorInfos.push(await ds.unsetConfigValue(m.repo, GitConfigKey.UserName, m.location));
					}
					if (m.deleteLocalEmail) {
						errorInfos.push(await ds.unsetConfigValue(m.repo, GitConfigKey.UserEmail, m.location));
					}
				}
				this.send({ command: 'editUserDetails', errors: errorInfos } as ResponseMessage);
				break;
			}
			case 'deleteUserDetails': {
				const errorInfos: (string | null)[] = [];
				if (m.name) {
					errorInfos.push(await ds.unsetConfigValue(m.repo, GitConfigKey.UserName, m.location));
				}
				if (m.email) {
					errorInfos.push(await ds.unsetConfigValue(m.repo, GitConfigKey.UserEmail, m.location));
				}
				this.send({ command: 'deleteUserDetails', errors: errorInfos } as ResponseMessage);
				break;
			}

			/* ---- Network ---- */
			case 'fetch': {
				this.send({ command: 'fetch', error: await ds.fetch(m.repo, m.name, m.prune, m.pruneTags) } as ResponseMessage);
				break;
			}
			case 'pullBranch': {
				this.send({ command: 'pullBranch', error: await ds.pullBranch(m.repo, m.branchName, m.remote, m.createNewCommit, m.squash) } as ResponseMessage);
				break;
			}
			case 'pushBranch': {
				this.send({
					command: 'pushBranch',
					willUpdateBranchConfig: m.willUpdateBranchConfig,
					errors: await ds.pushBranchToMultipleRemotes(m.repo, m.branchName, m.remotes, m.setUpstream, m.mode)
				} as ResponseMessage);
				break;
			}
			case 'pushTag': {
				this.send({
					command: 'pushTag',
					repo: m.repo,
					tagName: m.tagName,
					remotes: m.remotes,
					commitHash: m.commitHash,
					errors: await ds.pushTag(m.repo, m.tagName, m.remotes, m.commitHash, getGlobalState().pushTagSkipRemoteCheck)
				} as ResponseMessage);
				break;
			}
			case 'fetchIntoLocalBranch': {
				this.send({ command: 'fetchIntoLocalBranch', error: await ds.fetchIntoLocalBranch(m.repo, m.remote, m.remoteBranch, m.localBranch, m.force) } as ResponseMessage);
				break;
			}
			case 'deleteRemoteBranch': {
				this.send({ command: 'deleteRemoteBranch', error: await ds.deleteRemoteBranch(m.repo, m.branchName, m.remote) } as ResponseMessage);
				break;
			}
			case 'addRemote': {
				this.send({ command: 'addRemote', error: await ds.addRemote(m.repo, m.name, m.url, m.pushUrl, m.fetch) } as ResponseMessage);
				break;
			}
			case 'editRemote': {
				this.send({ command: 'editRemote', error: await ds.editRemote(m.repo, m.nameOld, m.nameNew, m.urlOld, m.urlNew, m.pushUrlOld, m.pushUrlNew) } as ResponseMessage);
				break;
			}
			case 'deleteRemote': {
				this.send({ command: 'deleteRemote', error: await ds.deleteRemote(m.repo, m.name) } as ResponseMessage);
				break;
			}
			case 'pruneRemote': {
				this.send({ command: 'pruneRemote', error: await ds.pruneRemote(m.repo, m.name) } as ResponseMessage);
				break;
			}

			/* ---- VS Code-only / not (yet) supported — always error-ack so dialogs resolve ---- */
			case 'viewScm':
			case 'openExtensionSettings':
			case 'viewDiff':
			case 'viewDiffWithWorkingFile':
			case 'viewFileAtRevision':
			case 'resetFileToRevision':
			case 'openExternalDirDiff':
			case 'exportRepoConfig':
			case 'createPullRequest':
			case 'viewIssue':
			case 'startCodeReview':
			case 'updateCodeReview': {
				this.send({ command: m.command, error: NOT_AVAILABLE } as ResponseMessage);
				break;
			}
			case 'endCodeReview': {
				break;
			}
			case 'fetchAvatar': {
				break;
			}
			case 'rescanForRepos': {
				break;
			}
			default:
				break;
		}
	}

	/**
	 * M1 demo mode: no DataSource yet — answer load commands with canned data so the
	 * vendored webview can be booted and verified end to end.
	 */
	private handleDemo(m: any) {
		switch (m.command) {
			case 'loadRepos':
				break;
			case 'loadRepoInfo': {
				this.send({
					command: 'loadRepoInfo',
					refreshId: m.refreshId,
					branches: ['main', 'feature/demo'],
					head: 'main',
					remotes: ['origin'],
					stashes: [],
					error: null,
					isRepo: true
				} as any);
				break;
			}
			case 'loadCommits': {
				this.send({
					command: 'loadCommits',
					refreshId: m.refreshId,
					onlyFollowFirstParent: m.onlyFollowFirstParent,
					...demoCommitData()
				} as any);
				break;
			}
			case 'loadConfig': {
				this.send({
					command: 'loadConfig',
					repo: m.repo,
					config: {
						author: { name: { local: 'Demo User', global: 'Demo User' }, email: { local: 'demo@example.com', global: 'demo@example.com' } },
						branches: { main: { pushRemote: 'origin', remote: 'origin' } },
						detachedHead: false,
						remotes: [{ name: 'origin', url: 'https://example.com/demo.git', pushUrl: null }],
						userDetailsRequired: false,
						upstreamBranch: 'refs/remotes/origin/main'
					},
					error: null
				} as any);
				break;
			}
			case 'commitDetails': {
				this.send({ command: 'commitDetails', commitDetails: null, error: 'Demo mode', avatar: null, codeReview: null, refresh: m.refresh } as any);
				break;
			}
			case 'compareCommits': {
				this.send({ command: 'compareCommits', commitHash: m.commitHash, compareWithHash: m.compareWithHash, fileChanges: [], error: 'Demo mode', codeReview: null, refresh: m.refresh } as any);
				break;
			}
			case 'tagDetails': {
				this.send({ command: 'tagDetails', tagName: m.tagName, commitHash: m.commitHash, details: null, error: 'Demo mode' } as any);
				break;
			}
			default: {
				// error-ack anything that expects a response
				if (typeof m.command === 'string') {
					this.send({ command: m.command, error: NOT_AVAILABLE } as any);
				}
				break;
			}
		}
	}

	private async createArchive(repo: string, ref: string): Promise<string | null> {
		const filePath = await this.hooks.saveDialog(path.join(repo, 'archive.zip'));
		if (filePath === null) return 'No file name was provided for the archive.';
		const extension = filePath.substring(filePath.lastIndexOf('.') + 1).toLowerCase();
		if (extension !== 'tar' && extension !== 'zip') {
			return 'Invalid file extension "*.' + extension + '". The archive file must have a *.tar or *.zip extension.';
		}
		return this.dataSource !== null ? this.dataSource.archive(repo, ref, filePath, extension) : NOT_AVAILABLE;
	}
}

function hex(seed: string): string {
	const base = '0123456789abcdef';
	let out = seed;
	while (out.length < 40) out += base[(seed.charCodeAt(out.length % seed.length) + out.length) % 16];
	return out.substring(0, 40);
}

function demoCommitData() {
	const now = Math.floor(Date.now() / 1000);
	const h = (s: string) => hex(s);
	const c1 = h('a100'), c2 = h('b200'), c3 = h('c300'), c4 = h('d400'), c5 = h('e500');
	const commit = (hash: string, parents: string[], date: number, message: string, extra: Partial<{ heads: string[]; remotes: { name: string; remote: string }[]; tags: { name: string; annotated: boolean }[] }>) => ({
		hash, parents, author: 'Demo User', email: 'demo@example.com', date, message,
		heads: extra.heads || [], tags: extra.tags || [], remotes: extra.remotes || [], stash: null
	});
	return {
		commits: [
			commit(c1, [c2], now - 3600, 'feat: demo head commit', { heads: ['main'], remotes: [{ name: 'origin/main', remote: 'origin' }] }),
			commit(c2, [c3, c4], now - 7200, 'Merge branch feature/demo', {}),
			commit(c3, [c5], now - 9000, 'fix: demo fix', {}),
			commit(c4, [c5], now - 10800, 'wip: demo feature work', { heads: ['feature/demo'] }),
			commit(c5, [], now - 14400, 'initial commit', { tags: [{ name: 'v0.1.0', annotated: true }] })
		],
		head: c1,
		tags: ['v0.1.0'],
		moreCommitsAvailable: false,
		error: null
	};
}
