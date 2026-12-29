'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');
const cliEntry = path.join(repoRoot, 'electron', 'cli', 'git-alpha.cjs');
const localBinDir = path.join(process.env.LOCALAPPDATA || path.join(repoRoot, '.cli-bin'), 'Git Alpha', 'bin');

fs.mkdirSync(localBinDir, { recursive: true });

const cmdContent = `@echo off\r\nnode "${cliEntry}" %*\r\n`;
fs.writeFileSync(path.join(localBinDir, 'git-alpha.cmd'), cmdContent, 'utf8');

const shContent = `#!/bin/sh\nexec node "${cliEntry.replace(/\\/g, '/')}" "$@"\n`;
fs.writeFileSync(path.join(localBinDir, 'git-alpha'), shContent, 'utf8');

const gfgCmdContent = `@echo off\r\nnode "${cliEntry}" graph %*\r\n`;
fs.writeFileSync(path.join(localBinDir, 'gfg.cmd'), gfgCmdContent, 'utf8');

const gfgShContent = `#!/bin/sh\nexec node "${cliEntry.replace(/\\/g, '/')}" graph "$@"\n`;
fs.writeFileSync(path.join(localBinDir, 'gfg'), gfgShContent, 'utf8');

if (process.platform === 'win32') {
  try {
    const currentPath = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-Command', '[Environment]::GetEnvironmentVariable("Path", "User")'],
      { encoding: 'utf8', windowsHide: true }
    ).trim();
    const parts = currentPath ? currentPath.split(';').filter(Boolean) : [];
    if (!parts.some((p) => p.toLowerCase() === localBinDir.toLowerCase())) {
      const nextPath = [...parts, localBinDir].join(';');
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', `[Environment]::SetEnvironmentVariable("Path", '${nextPath.replace(/'/g, "''")}', "User")`],
        { windowsHide: true }
      );
      process.stdout.write(`Added ${localBinDir} to User PATH. Restart CMD/PowerShell to run 'git alpha graph'.\n`);
    } else {
      process.stdout.write(`Updated dev shim at ${localBinDir}. 'git alpha graph' is ready.\n`);
    }
  } catch (err) {
    process.stdout.write(`Created dev shim at ${localBinDir}. Add it to PATH to run 'git alpha graph'.\n`);
  }
}
