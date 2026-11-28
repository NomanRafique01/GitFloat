class RepoSessionStore {
  constructor() {
    this.reset();
  }

  reset() {
    this.repoInfo = null;
    this.commits = [];
    this.moreCommitsAvailable = false;
    this.selectedCommit = null;
    this.selectedCommitDetails = null;
    this.filters = {
      branches: [],
      showRemoteBranches: true,
      firstParentOnly: false
    };
    this.requestId = 0;
    this.lastUpdated = null;
  }

  beginRequest() {
    this.requestId += 1;
    return this.requestId;
  }

  isCurrent(requestId) {
    return requestId === this.requestId;
  }

  setFilters(nextFilters = {}) {
    this.filters = {
      branches: Array.isArray(nextFilters.branches) ? nextFilters.branches.filter(Boolean) : this.filters.branches,
      showRemoteBranches: typeof nextFilters.showRemoteBranches === 'boolean' ? nextFilters.showRemoteBranches : this.filters.showRemoteBranches,
      firstParentOnly: typeof nextFilters.firstParentOnly === 'boolean' ? nextFilters.firstParentOnly : this.filters.firstParentOnly
    };
  }

  setRepositoryData(repoInfo, commitPage) {
    this.repoInfo = repoInfo;
    this.commits = commitPage.commits;
    this.moreCommitsAvailable = commitPage.moreAvailable;
    this.lastUpdated = new Date().toISOString();
  }

  appendCommits(commitPage) {
    const existing = new Set(this.commits.map((c) => c.hash));
    for (const commit of commitPage.commits) {
      if (!existing.has(commit.hash)) {
        this.commits.push(commit);
        existing.add(commit.hash);
      }
    }
    this.moreCommitsAvailable = commitPage.moreAvailable;
    this.lastUpdated = new Date().toISOString();
  }

  setCommitDetails(commitHash, details) {
    this.selectedCommit = commitHash;
    this.selectedCommitDetails = details;
  }

  snapshot() {
    return {
      repoInfo: this.repoInfo,
      commits: this.commits,
      moreCommitsAvailable: this.moreCommitsAvailable,
      selectedCommit: this.selectedCommit,
      selectedCommitDetails: this.selectedCommitDetails,
      filters: { ...this.filters },
      lastUpdated: this.lastUpdated
    };
  }
}

module.exports = { RepoSessionStore };
