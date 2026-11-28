/**
 * GitFloat replacement for the VS Code extension settings + ExtensionState persistence.
 * Defaults are transcribed from vendor_lib/src/config.ts (Git Graph v1.30.0, MIT).
 */
import * as fs from 'fs';
import * as path from 'path';
import {
	BooleanOverride,
	CommitDetailsViewLocation,
	CommitOrdering,
	DateFormatType,
	DateType,
	FileViewType,
	GitGraphViewConfig,
	GitGraphViewGlobalState,
	GitGraphViewInitialState,
	GitGraphViewWorkspaceState,
	GitPushBranchMode,
	GitRepoSet,
	GitRepoState,
	GraphStyle,
	GraphUncommittedChangesStyle,
	GitResetMode,
	LoadGitGraphViewTo,
	RepoCommitOrdering,
	RepoDropdownOrder,
	SquashMessageFormat,
	TagType
} from './types';

export interface PersistedState {
	globalState: GitGraphViewGlobalState;
	workspaceState: GitGraphViewWorkspaceState;
	repoStates: { [repo: string]: Partial<GitRepoState> };
	webviewState: unknown;
	lastActiveRepo: string | null;
	gitExecutablePath: string | null;
}

const DEFAULT_GLOBAL_STATE: GitGraphViewGlobalState = {
	alwaysAcceptCheckoutCommit: false,
	issueLinkingConfig: null,
	pushTagSkipRemoteCheck: false
};

const DEFAULT_WORKSPACE_STATE: GitGraphViewWorkspaceState = {
	findIsCaseSensitive: false,
	findIsRegex: false,
	findOpenCommitDetailsView: false
};

export function buildDefaultRepoState(): GitRepoState {
	return {
		cdvDivider: 0.5,
		cdvHeight: 250,
		columnWidths: null,
		commitOrdering: RepoCommitOrdering.Default,
		fileViewType: FileViewType.Default,
		hideRemotes: [],
		includeCommitsMentionedByReflogs: BooleanOverride.Default,
		issueLinkingConfig: null,
		lastImportAt: 0,
		name: null,
		onlyFollowFirstParent: BooleanOverride.Default,
		onRepoLoadShowCheckedOutBranch: BooleanOverride.Default,
		onRepoLoadShowSpecificBranches: null,
		pullRequestConfig: null,
		showRemoteBranches: true,
		showRemoteBranchesV2: BooleanOverride.Default,
		showStashes: BooleanOverride.Default,
		showTags: BooleanOverride.Default,
		workspaceFolderIndex: null
	};
}

export function buildViewConfig(): GitGraphViewConfig {
	return {
		commitDetailsView: {
			autoCenter: true,
			fileTreeCompactFolders: true,
			fileViewType: FileViewType.Tree,
			location: CommitDetailsViewLocation.Inline
		},
		commitOrdering: CommitOrdering.Date,
		contextMenuActionsVisibility: {
			branch: { checkout: true, rename: true, delete: true, merge: true, rebase: true, push: true, viewIssue: true, createPullRequest: true, createArchive: true, selectInBranchesDropdown: true, unselectInBranchesDropdown: true, copyName: true },
			commit: { addTag: true, createBranch: true, checkout: true, cherrypick: true, revert: true, drop: true, merge: true, rebase: true, reset: true, copyHash: true, copySubject: true },
			commitDetailsViewFile: { viewDiff: true, viewFileAtThisRevision: true, viewDiffWithWorkingFile: true, openFile: true, markAsReviewed: true, markAsNotReviewed: true, resetFileToThisRevision: true, copyAbsoluteFilePath: true, copyRelativeFilePath: true },
			remoteBranch: { checkout: true, delete: true, fetch: true, merge: true, pull: true, viewIssue: true, createPullRequest: true, createArchive: true, selectInBranchesDropdown: true, unselectInBranchesDropdown: true, copyName: true },
			stash: { apply: true, createBranch: true, pop: true, drop: true, copyName: true, copyHash: true },
			tag: { viewDetails: true, delete: true, push: true, createArchive: true, copyName: true },
			uncommittedChanges: { stash: true, reset: true, clean: true, openSourceControlView: true }
		},
		customBranchGlobPatterns: [],
		customEmojiShortcodeMappings: [],
		customPullRequestProviders: [],
		dateFormat: { type: DateFormatType.DateAndTime, iso: false },
		defaultColumnVisibility: { author: true, commit: true, date: true },
		dialogDefaults: {
			addTag: { pushToRemote: false, type: TagType.Annotated },
			applyStash: { reinstateIndex: false },
			cherryPick: { noCommit: false, recordOrigin: false },
			createBranch: { checkout: false },
			deleteBranch: { forceDelete: false },
			fetchIntoLocalBranch: { forceFetch: false },
			fetchRemote: { prune: false, pruneTags: false },
			general: { referenceInputSpaceSubstitution: null },
			merge: { noCommit: false, noFastForward: true, squash: false },
			popStash: { reinstateIndex: false },
			pullBranch: { noFastForward: false, squash: false },
			rebase: { ignoreDate: true, interactive: false },
			resetCommit: { mode: GitResetMode.Mixed },
			resetUncommitted: { mode: GitResetMode.Mixed },
			stashUncommittedChanges: { includeUntracked: true }
		},
		enhancedAccessibility: false,
		fetchAndPrune: false,
		fetchAndPruneTags: false,
		fetchAvatars: false,
		graph: {
			colours: [
				'#D7263D', // 0 - Main Crimson Red
				'#B85C83', // 1 - Dusty Rose
				'#319B83', // 2 - Deep Jade
				'#C18A42', // 3 - Antique Amber
				'#8965B5', // 4 - Royal Violet
				'#5286B5', // 5 - Steel Blue
				'#BB624F', // 6 - Burnt Terracotta
				'#77994D', // 7 - Olive Green
				'#A45E9B', // 8 - Muted Plum
				'#41999B', // 9 - Deep Turquoise
				'#A78343', // 10 - Bronze Gold
				'#747FC0', // 11 - Indigo
			],
			style: GraphStyle.Rounded,
			grid: { x: 16, y: 24, offsetX: 16, offsetY: 12, expandY: 250 },
			uncommittedChanges: GraphUncommittedChangesStyle.OpenCircleAtTheUncommittedChanges
		},
		includeCommitsMentionedByReflogs: false,
		initialLoadCommits: 300,
		keybindings: { find: 'f', refresh: 'r', scrollToHead: 'h', scrollToStash: 's' },
		loadMoreCommits: 100,
		loadMoreCommitsAutomatically: true,
		markdown: true,
		mute: { commitsNotAncestorsOfHead: false, mergeCommits: true },
		onlyFollowFirstParent: false,
		onRepoLoad: { scrollToHead: false, showCheckedOutBranch: false, showSpecificBranches: [] },
		referenceLabels: { branchLabelsAlignedToGraph: false, combineLocalAndRemoteBranchLabels: true, tagLabelsOnRight: false },
		repoDropdownOrder: RepoDropdownOrder.FullPath,
		showRemoteBranches: true,
		showStashes: true,
		showTags: true
	};
}

/* State persistence (userData/gg-state.json) */

let cachedState: PersistedState | null = null;
let stateFile = '';
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lastPersistedJson = '';

export function initStateStore(userDataDir: string) {
	stateFile = path.join(userDataDir, 'gg-state.json');
	try {
		cachedState = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
	} catch (_) {
		cachedState = null;
	}
	if (cachedState === null || typeof cachedState !== 'object') {
		cachedState = {
			globalState: { ...DEFAULT_GLOBAL_STATE },
			workspaceState: { ...DEFAULT_WORKSPACE_STATE },
			repoStates: {},
			webviewState: null,
			lastActiveRepo: null,
			gitExecutablePath: null
		};
	}
	cachedState.globalState = { ...DEFAULT_GLOBAL_STATE, ...cachedState.globalState };
	cachedState.workspaceState = { ...DEFAULT_WORKSPACE_STATE, ...cachedState.workspaceState };
}

function persistNow() {
	if (stateFile === '' || cachedState === null) return;
	try {
		const nextJson = JSON.stringify(cachedState);
		if (nextJson === lastPersistedJson) return;
		fs.writeFileSync(stateFile, nextJson);
		lastPersistedJson = nextJson;
	} catch (_) { /* best effort */ }
}

function persistDebounced() {
	if (saveTimer !== null) clearTimeout(saveTimer);
	saveTimer = setTimeout(() => {
		saveTimer = null;
		persistNow();
	}, 1000);
}

export function flushState() {
	if (saveTimer !== null) {
		clearTimeout(saveTimer);
		saveTimer = null;
	}
	persistNow();
}

export function getGlobalState(): GitGraphViewGlobalState {
	return cachedState !== null ? cachedState.globalState : { ...DEFAULT_GLOBAL_STATE };
}

export function getWorkspaceState(): GitGraphViewWorkspaceState {
	return cachedState !== null ? cachedState.workspaceState : { ...DEFAULT_WORKSPACE_STATE };
}

export function setGlobalState(state: GitGraphViewGlobalState) {
	if (cachedState !== null) {
		cachedState.globalState = { ...state };
		persistDebounced();
	}
}

export function setWorkspaceState(state: GitGraphViewWorkspaceState) {
	if (cachedState !== null) {
		cachedState.workspaceState = { ...state };
		persistDebounced();
	}
}

export function getWebviewState(): unknown {
	return cachedState !== null ? cachedState.webviewState : null;
}

export function setWebviewState(state: unknown) {
	if (cachedState !== null) {
		// Avatars can dominate the payload and are re-fetched on demand
		cachedState.webviewState = state;
		persistDebounced();
	}
}

export function getRepoState(repo: string): GitRepoState {
	const base = buildDefaultRepoState();
	if (cachedState === null) return base;
	return { ...base, ...(cachedState.repoStates[repo] || {}) };
}

export function setRepoState(repo: string, state: GitRepoState) {
	if (cachedState !== null) {
		cachedState.repoStates[repo] = state;
		persistDebounced();
	}
}

export function getLastActiveRepo(): string | null {
	return cachedState !== null ? cachedState.lastActiveRepo : null;
}

export function setLastActiveRepo(repo: string) {
	if (cachedState !== null) {
		cachedState.lastActiveRepo = repo;
		persistDebounced();
	}
}

export function getGitExecutablePath(): string | null {
	return cachedState !== null ? cachedState.gitExecutablePath : null;
}

export function setGitExecutablePath(p: string) {
	if (cachedState !== null) {
		cachedState.gitExecutablePath = p;
		persistDebounced();
	}
}

export function buildRepos(projectRoot: string | null): GitRepoSet {
	if (projectRoot === null) return {};
	const repos: GitRepoSet = {};
	repos[projectRoot] = getRepoState(projectRoot);
	return repos;
}

export function buildInitialState(projectRoot: string | null, loadViewTo: LoadGitGraphViewTo): GitGraphViewInitialState {
	return {
		config: buildViewConfig(),
		lastActiveRepo: projectRoot,
		loadViewTo: loadViewTo,
		repos: buildRepos(projectRoot),
		loadRepoInfoRefreshId: 0,
		loadCommitsRefreshId: 0
	};
}
