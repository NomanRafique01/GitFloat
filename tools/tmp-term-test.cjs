const path = require('node:path');
const { openGitTerminal } = require('../dist/backend/utils');
const cwd = process.cwd();
const git = require('child_process').execSync('where git').toString().split(/\r?\n/)[0].trim();
const out = path.win32.join(cwd, 'tmp-term-out.txt');
openGitTerminal(cwd, git, 'rev-parse --show-toplevel > "' + out + '"', 'Rebase on "develop"');
console.log('spawned with', git);
