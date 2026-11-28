import { DEFAULT_REPO_STATE } from '../../../electron/backend/extensionState';
import { GitRepoState } from '../../../electron/backend/types';

export function mockRepoState(custom: Partial<GitRepoState> = {}): GitRepoState {
	return Object.assign({}, DEFAULT_REPO_STATE, custom);
}
