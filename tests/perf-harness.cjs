const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const gitService = require('../electron/services/git-service.cjs');

function gitSync(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
}

function makeMatrixRepo(name, setup) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `gitfloat-perf-${name}-`));
  gitSync(['init', '-b', 'main'], dir);
  gitSync(['config', 'user.email', 'bench@example.com'], dir);
  gitSync(['config', 'user.name', 'Bench'], dir);
  setup(dir);
  return dir;
}

async function measure(label, fn) {
  const start = process.hrtime.bigint();
  const result = await fn();
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  return { label, ms: Number(ms.toFixed(2)), result };
}

(async () => {
  const repos = [];
  try {
    repos.push({ name: 'empty', dir: makeMatrixRepo('empty', () => {}) });
    repos.push({
      name: 'small-dirty',
      dir: makeMatrixRepo('small', (dir) => {
        for (let i = 0; i < 20; i += 1) {
          fs.writeFileSync(path.join(dir, `file-${i}.txt`), `content ${i}\n`, 'utf8');
          gitSync(['add', '.'], dir);
          gitSync(['commit', '-m', `Commit ${i}`], dir);
        }
        gitSync(['branch', 'feature/one'], dir);
        gitSync(['tag', 'v0.1.0'], dir);
        fs.writeFileSync(path.join(dir, 'dirty.txt'), 'uncommitted\n', 'utf8');
      })
    });
    repos.push({
      name: 'detached',
      dir: makeMatrixRepo('detached', (dir) => {
        fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n', 'utf8');
        gitSync(['add', '.'], dir);
        gitSync(['commit', '-m', 'First'], dir);
        fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n', 'utf8');
        gitSync(['add', '.'], dir);
        gitSync(['commit', '-m', 'Second'], dir);
        gitSync(['checkout', '--detach', 'HEAD~1'], dir);
      })
    });

    for (const item of repos) {
      const v = await measure('validate', () => gitService.validateProject(item.dir));
      const info = await measure('repoInfo', () => gitService.getRepoInfo(v.result));
      const commits = await measure('commits', () => gitService.getCommits(v.result, { maxCommits: 150 }));
      console.log(
        `${item.name.padEnd(12)} | validate=${v.ms}ms | repoInfo=${info.ms}ms | commits(${commits.result.commits.length})=${commits.ms}ms`
      );
    }
    const memMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
    console.log(`RSS memory: ${memMb} MB`);
  } finally {
    for (const item of repos) {
      fs.rmSync(item.dir, { recursive: true, force: true });
    }
  }
})();
