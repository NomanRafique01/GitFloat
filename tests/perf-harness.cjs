/**
 * M3: Perf harness re-pointed at electron/backend/dataSource (vendor DataSource)
 * instead of the removed git-service.cjs.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// Bootstrap the backend dist so DataSource can be required
const bootstrap = require('../dist/backend/bootstrap');
bootstrap.initStateStore(os.tmpdir());

const { DataSource } = require('../dist/backend/dataSource');
const { findGit } = require('../dist/backend/utils');
const { Logger } = require('../dist/backend/logger');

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

const neverEvent = () => ({ dispose: () => {} });

(async () => {
  const repos = [];
  let gitExecutable = null;
  let dataSource = null;
  const logger = new Logger();

  try {
    gitExecutable = await findGit(null);
  } catch (_) {
    console.error('Git not found — cannot run perf harness.');
    process.exit(1);
  }

  dataSource = new DataSource(gitExecutable, neverEvent, neverEvent, logger);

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
      // repoRoot as the validate step
      const validate = await measure('validate', () => dataSource.repoRoot(item.dir));
      const root = validate.result || item.dir;

      const info = await measure('repoInfo', () =>
        dataSource.getRepoInfo(root, true, true, [])
      );
      const commits = await measure('commits', () =>
        dataSource.getCommits(root, null, 300, true, true, false, false, 'date', [], [], [])
      );
      console.log(
        `${item.name.padEnd(12)} | validate=${validate.ms}ms | repoInfo=${info.ms}ms | commits(${commits.result.commits.length})=${commits.ms}ms`
      );
    }

    const memMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
    console.log(`RSS memory: ${memMb} MB`);
  } finally {
    dataSource.dispose();
    logger.dispose();
    for (const item of repos) {
      fs.rmSync(item.dir, { recursive: true, force: true });
    }
  }
})();
