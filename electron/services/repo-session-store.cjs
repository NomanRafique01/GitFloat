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

  setRepositoryData(repoInfo, commitPage) {
    this.repoInfo = repoInfo;
    this.commits = commitPage.commits;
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
      lastUpdated: this.lastUpdated
    };
  }
}

module.exports = { RepoSessionStore };
