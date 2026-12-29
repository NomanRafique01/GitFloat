'use strict';

const { spawn } = require('node:child_process');
const { computeGraphLayout, UNCOMMITTED } = require('./graph-layout.cjs');
const { loadCommitsPage, loadCommitDetails } = require('./git-loader.cjs');

const ESC = '\x1b[';
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

function fgHex(hex) {
  const { r, g, b } = hexToRgb(hex);
  return `${ESC}38;2;${r};${g};${b}m`;
}

function bgHex(hex) {
  const { r, g, b } = hexToRgb(hex);
  return `${ESC}48;2;${r};${g};${b}m`;
}

function fgRgb(r, g, b) {
  return `${ESC}38;2;${r};${g};${b}m`;
}

function bgRgb(r, g, b) {
  return `${ESC}48;2;${r};${g};${b}m`;
}

function blendHexToBg(hex, baseR, baseG, baseB, alpha) {
  const { r, g, b } = hexToRgb(hex || '#397FD0');
  return bgRgb(
    Math.round(r * alpha + baseR * (1 - alpha)),
    Math.round(g * alpha + baseG * (1 - alpha)),
    Math.round(b * alpha + baseB * (1 - alpha))
  );
}

function contrastFgForHex(hex) {
  const { r, g, b } = hexToRgb(hex || '#397FD0');
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? fgRgb(15, 23, 42) : fgRgb(255, 255, 255);
}

function relativeTime(unixSec) {
  if (!unixSec) return '';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 2592000) return `${Math.floor(diff / 86400)}d ago`;
  if (diff < 31536000) return `${Math.floor(diff / 2592000)}mo ago`;
  return `${Math.floor(diff / 31536000)}y ago`;
}

function formatExactDate(unixSec) {
  if (!unixSec) return '';
  const d = new Date(unixSec * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function wrapText(text, maxWidth) {
  const width = Math.max(8, maxWidth);
  const out = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/\t/g, '  ');
    if (!line.trim()) {
      out.push('');
      continue;
    }
    let remaining = line;
    while (remaining.length > width) {
      let cut = remaining.lastIndexOf(' ', width);
      if (cut <= 0) cut = width;
      out.push(remaining.slice(0, cut));
      remaining = remaining.slice(cut).replace(/^\s+/, '');
    }
    if (remaining.length > 0) out.push(remaining);
  }
  return out;
}

function truncateText(str, maxLen) {
  if (maxLen <= 0) return '';
  const s = String(str || '').replace(/[\r\n\t]+/g, ' ');
  if (s.length <= maxLen) return s;
  if (maxLen <= 1) return s.slice(0, maxLen);
  return s.slice(0, maxLen - 1) + '…';
}

function padRight(str, len) {
  if (str.length >= len) return str.slice(0, len);
  return str + ' '.repeat(len - str.length);
}

function padLeft(str, len) {
  if (str.length >= len) return str.slice(0, len);
  return ' '.repeat(len - str.length) + str;
}

/**
 * Clip an ANSI-colored string to at most `maxCols` visible characters so it
 * never wraps onto the next terminal row and corrupts left/right alignment.
 */
function clipAnsiToCols(str, maxCols) {
  if (maxCols <= 0) return '';
  let out = '';
  let visible = 0;
  let i = 0;
  let sawEsc = false;
  while (i < str.length) {
    if (str[i] === '\x1b' && str[i + 1] === '[') {
      const m = str.slice(i).match(/^\x1b\[[0-9;]*m/);
      if (m) {
        out += m[0];
        sawEsc = true;
        i += m[0].length;
        continue;
      }
    }
    if (visible >= maxCols) break;
    out += str[i];
    visible++;
    i++;
  }
  return sawEsc ? out + RESET : out;
}

/**
 * Build a clean, proportional rectangular notification card for the top-right corner.
 */
function buildTopRightNotification(msg, accentHex, cols) {
  const maxBoxW = Math.min(52, Math.max(24, Math.floor(cols * 0.48)));
  const cleanMsg = String(msg || '').replace(/[\r\n\t]+/g, ' ').trim();
  const desiredW = Math.max(30, cleanMsg.length + 6);
  const boxW = Math.min(maxBoxW, desiredW);
  const innerW = Math.max(16, boxW - 4); // inside "│ ... │"
  const borderFg = fgHex(accentHex || '#e5141f');
  const cardBg = bgRgb(14, 14, 18);

  const headerTxt = truncateText('✓ Copied to clipboard', innerW);
  const headerPad = Math.max(0, innerW - headerTxt.length);
  const bodyTxt = truncateText(cleanMsg, innerW);
  const bodyPad = Math.max(0, innerW - bodyTxt.length);
  const horiz = '─'.repeat(Math.max(2, boxW - 2));

  return {
    width: boxW,
    lines: [
      `${cardBg}${borderFg}▪${horiz}▪${RESET}`,
      `${cardBg}${borderFg}│${RESET}${cardBg} ${borderFg}${BOLD}${headerTxt}${RESET}${cardBg}${' '.repeat(headerPad)} ${borderFg}│${RESET}`,
      `${cardBg}${borderFg}│${RESET}${cardBg} ${fgRgb(226, 232, 240)}${bodyTxt}${' '.repeat(bodyPad)} ${borderFg}│${RESET}`,
      `${cardBg}${borderFg}▪${horiz}▪${RESET}`
    ]
  };
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*m/g, '');
}

/**
 * Highlight visible columns [selStart, selEnd] in an ANSI line using a muted
 * tint of the commit's branch hex color so the user can see what is selected.
 */
function applySelectionHighlight(ansiStr, selStart, selEnd, hexColor) {
  const plainLen = stripAnsi(ansiStr).length;
  const clampedStart = Math.max(0, selStart);
  const clampedEnd = Math.min(plainLen - 1, selEnd);
  if (clampedEnd < clampedStart) return ansiStr;
  const { r, g, b } = hexToRgb(hexColor || '#397FD0');
  // Muted card-matching tint blended against dark terminal background
  const bg = bgRgb(
    Math.round(r * 0.38 + 22),
    Math.round(g * 0.38 + 26),
    Math.round(b * 0.38 + 34)
  );
  const fg = fgRgb(255, 255, 255);

  let out = '';
  let visCol = 0;
  let i = 0;
  let inHighlight = false;
  let lastAnsi = '';

  while (i < ansiStr.length) {
    if (ansiStr[i] === '\x1b' && ansiStr[i + 1] === '[') {
      const m = ansiStr.slice(i).match(/^\x1b\[[0-9;]*m/);
      if (m) {
        if (m[0] === RESET) {
          lastAnsi = '';
        } else {
          lastAnsi += m[0];
        }
        if (!inHighlight) out += m[0];
        i += m[0].length;
        continue;
      }
    }

    const shouldHighlight = visCol >= clampedStart && visCol <= clampedEnd;
    if (shouldHighlight && !inHighlight) {
      out += `${bg}${fg}`;
      inHighlight = true;
    } else if (!shouldHighlight && inHighlight) {
      out += `${RESET}${lastAnsi}`;
      inHighlight = false;
    }

    out += ansiStr[i];
    visCol++;
    i++;
  }

  if (inHighlight) out += RESET;
  return out;
}

/**
 * Copy text to system clipboard via OSC 52 (modern terminals) and clip.exe (CMD/PowerShell).
 */
function copyToClipboard(text) {
  if (!text) return;
  try {
    if (process.stdout.isTTY) {
      const b64 = Buffer.from(text, 'utf8').toString('base64');
      process.stdout.write(`\x1b]52;c;${b64}\x07`);
    }
  } catch (_) {
    // ignore OSC 52 errors
  }
  if (process.platform === 'win32') {
    try {
      const child = spawn('clip', [], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
      child.on('error', () => {});
      child.stdin.end(text, 'utf8');
    } catch (_) {
      // ignore clip.exe errors
    }
  }
}

/**
 * Resolve dragged or double-clicked selection to either the full 40-char commit hash
 * (if the selection touches a commit's short/full hash) or the selected plain text.
 */
function resolveCopiedText(virtualLines, commits, start, end) {
  const top = start.lineIdx < end.lineIdx || (start.lineIdx === end.lineIdx && start.col <= end.col) ? start : end;
  const bot = top === start ? end : start;

  const chunks = [];
  let singleLineCommit = null;
  for (let li = top.lineIdx; li <= bot.lineIdx; li++) {
    const lineObj = virtualLines[li];
    if (!lineObj) continue;
    const plain = stripAnsi(lineObj.text);
    const cStart = li === top.lineIdx ? Math.max(0, top.col) : 0;
    const cEnd = li === bot.lineIdx ? Math.min(plain.length, bot.col + 1) : plain.length;
    if (cEnd > cStart) {
      chunks.push(plain.slice(cStart, cEnd));
      if (top.lineIdx === bot.lineIdx) {
        singleLineCommit = commits[lineObj.commitIdx] || null;
      }
    }
  }

  const joined = chunks.join('\n').replace(/[ \t]+/g, ' ').trim();
  if (!joined) return null;

  // If the user swiped specifically over a commit's short/prefix hash, expand to full 40-char SHA
  if (/^[0-9a-f]{4,40}$/i.test(joined)) {
    const prefix = joined.toLowerCase();
    if (singleLineCommit && singleLineCommit.hash && singleLineCommit.hash.toLowerCase().startsWith(prefix)) {
      return { text: singleLineCommit.hash, isHash: true };
    }
    const matched = commits.find((c) => c.hash && c.hash.toLowerCase().startsWith(prefix));
    if (matched) return { text: matched.hash, isHash: true };
  }

  return { text: joined, isHash: false };
}

/**
 * Build a 2D character + color grid for the graph lanes at a given commit row `idx`.
 * Returns { nodeRow: string, connRow: string, graphCols: number, trunkOffset: number }.
 */
function renderGraphRowCells(layout, idx, laneStep) {
  const minLane = layout.minLane;
  const maxLane = layout.maxLane;
  const totalLanes = maxLane - minLane + 1;
  const width = Math.max(1, (totalLanes - 1) * laneStep + 1);
  const trunkOffset = (0 - minLane) * laneStep;

  const nodeChars = new Array(width).fill(' ');
  const nodeColors = new Array(width).fill(null);
  const connChars = new Array(width).fill(' ');
  const connColors = new Array(width).fill(null);
  const extChars = new Array(width).fill(' ');
  const extColors = new Array(width).fill(null);

  const laneToCol = (laneX) => (laneX - minLane) * laneStep;

  // Draw branch lines passing through or transitioning out of row `idx`
  for (const branch of layout.branches) {
    for (const line of branch.lines) {
      const y1 = line.p1.y;
      const y2 = line.p2.y;
      if (y2 < idx || y1 > idx + 1) continue;

      const isUncommittedLine = line.isCommitted === false;
      const color = isUncommittedLine ? '#808080' : branch.colourHex;
      const vertChar = isUncommittedLine ? '┆' : '│';
      const c1 = laneToCol(line.p1.x);
      const c2 = laneToCol(line.p2.x);

      // Node row `idx`: draw vertical rails entering from `idx - 1` or leaving to `idx + 1`
      if (y2 === idx && c2 >= 0 && c2 < width && nodeChars[c2] === ' ') {
        nodeChars[c2] = vertChar;
        nodeColors[c2] = color;
      }
      if (y1 === idx && y2 > idx && c1 >= 0 && c1 < width && nodeChars[c1] === ' ') {
        nodeChars[c1] = vertChar;
        nodeColors[c1] = color;
      }

      // Connector row between `idx` and `idx + 1`
      if (y1 === idx && y2 === idx + 1) {
        if (c2 >= 0 && c2 < width && extChars[c2] === ' ') {
          extChars[c2] = vertChar;
          extColors[c2] = color;
        }
        if (c1 === c2) {
          if (c1 >= 0 && c1 < width && connChars[c1] === ' ') {
            connChars[c1] = vertChar;
            connColors[c1] = color;
          }
        } else {
          const left = Math.max(0, Math.min(c1, c2));
          const right = Math.min(width - 1, Math.max(c1, c2));
          for (let c = left + 1; c < right; c++) {
            if (connChars[c] === ' ') {
              connChars[c] = '─';
              connColors[c] = color;
            }
          }
          if (c1 < c2) {
            if (c1 >= 0 && c1 < width) {
              connChars[c1] = connChars[c1] === '│' ? '├' : '╰';
              connColors[c1] = color;
            }
            if (c2 >= 0 && c2 < width) {
              connChars[c2] = connChars[c2] === '│' ? '┤' : '╮';
              connColors[c2] = color;
            }
          } else {
            if (c1 >= 0 && c1 < width) {
              connChars[c1] = connChars[c1] === '│' ? '┤' : '╯';
              connColors[c1] = color;
            }
            if (c2 >= 0 && c2 < width) {
              connChars[c2] = connChars[c2] === '│' ? '├' : '╭';
              connColors[c2] = color;
            }
          }
        }
      }
    }
  }

  // Place commit node on top of rails
  const v = layout.vertices[idx];
  const nodeCol = v ? laneToCol(v.x) : trunkOffset;
  const nodeColor = v ? v.colourHex : '#E51D36';
  if (v && nodeCol >= 0 && nodeCol < width) {
    if (!v.isCommitted) {
      nodeChars[nodeCol] = '○';
    } else if (v.isCurrent) {
      nodeChars[nodeCol] = '◆';
    } else if (v.isStash) {
      nodeChars[nodeCol] = '◈';
    } else {
      nodeChars[nodeCol] = '●';
    }
    nodeColors[nodeCol] = nodeColor;
  }

  const formatRow = (chars, colors) => {
    let out = '';
    let activeColor = null;
    for (let i = 0; i < chars.length; i++) {
      const c = colors[i];
      if (c !== activeColor) {
        out += c ? fgHex(c) : RESET;
        activeColor = c;
      }
      out += chars[i];
    }
    if (activeColor) out += RESET;
    return out;
  };

  return {
    nodeStr: formatRow(nodeChars, nodeColors),
    connStr: formatRow(connChars, connColors),
    extStr: formatRow(extChars, extColors),
    nodeCol,
    graphCols: width,
    trunkOffset
  };
}

function getBranchLabels(heads, remotes) {
  const headLabels = [];
  const headLookup = {};
  for (let i = 0; i < heads.length; i++) {
    headLabels.push({ name: heads[i], remotes: [] });
    headLookup[heads[i]] = i;
  }
  const remainingRemotes = [];
  for (let i = 0; i < remotes.length; i++) {
    const r = remotes[i];
    if (r.remote) {
      const branchName = r.name.substring(r.remote.length + 1);
      if (typeof headLookup[branchName] === 'number') {
        headLabels[headLookup[branchName]].remotes.push(r.remote);
        continue;
      }
    }
    remainingRemotes.push(r);
  }
  return { heads: headLabels, remotes: remainingRemotes };
}

function buildRefPills(commit, isHead, headBranch, colourHex, boxBg, maxWidth) {
  if (maxWidth < 4) return { styled: '', plainLen: 0 };

  const pills = [];
  const heads = commit.heads || [];
  const remotes = commit.remotes || [];
  const tags = commit.tags || [];
  const branchLabels = getBranchLabels(heads, remotes);

  const activeBranch = isHead && headBranch && heads.includes(headBranch) ? headBranch : null;
  const branchPillBg = blendHexToBg(colourHex, 21, 21, 27, 0.24);
  const remotePillBg = bgRgb(35, 35, 43);

  // Detached HEAD (when HEAD points to this commit but not via a named local branch)
  if (isHead && !activeBranch) {
    const text = ' ◆ HEAD ';
    pills.push({
      plainLen: text.length,
      styled: `${bgHex(colourHex)}${contrastFgForHex(colourHex)}${BOLD}${text}${RESET}${boxBg}`
    });
  }

  // Active local branch first (with combined remote tracking suffix, matching app's getBranchLabels)
  const orderedHeads = [...branchLabels.heads].sort((a, b) => {
    if (a.name === activeBranch) return -1;
    if (b.name === activeBranch) return 1;
    return 0;
  });

  for (const h of orderedHeads) {
    const isActive = h.name === activeBranch;
    const remoteSuffix = h.remotes.length > 0 ? ` │ ${h.remotes.join(', ')}` : '';
    const mainText = ` ⎇ ${h.name}`;
    const fullPlain = `${mainText}${remoteSuffix} `;
    if (isActive) {
      const activeFg = contrastFgForHex(colourHex);
      const styled = remoteSuffix
        ? `${bgHex(colourHex)}${activeFg}${BOLD}${mainText} ${RESET}${remotePillBg}${fgRgb(244, 244, 246)} ${h.remotes.join(', ')} ${RESET}${boxBg}`
        : `${bgHex(colourHex)}${activeFg}${BOLD}${fullPlain}${RESET}${boxBg}`;
      pills.push({
        plainLen: remoteSuffix ? mainText.length + 1 + h.remotes.join(', ').length + 2 : fullPlain.length,
        styled
      });
    } else {
      const styled = remoteSuffix
        ? `${branchPillBg}${fgHex(colourHex)}${mainText} ${RESET}${remotePillBg}${fgRgb(203, 213, 225)} ${h.remotes.join(', ')} ${RESET}${boxBg}`
        : `${branchPillBg}${fgHex(colourHex)}${fullPlain}${RESET}${boxBg}`;
      pills.push({
        plainLen: remoteSuffix ? mainText.length + 1 + h.remotes.join(', ').length + 2 : fullPlain.length,
        styled
      });
    }
  }

  if (commit.stash) {
    const selector = (commit.stash.selector || 'stash@{0}').replace(/^refs\//, '');
    const text = ` ◈ ${selector} `;
    const stashBg = blendHexToBg('#a78bfa', 21, 21, 27, 0.24);
    pills.push({
      plainLen: text.length,
      styled: `${stashBg}${fgHex('#a78bfa')}${BOLD}${text}${RESET}${boxBg}`
    });
  }

  for (const r of branchLabels.remotes) {
    const text = ` ⎇ ${r.name} `;
    pills.push({
      plainLen: text.length,
      styled: `${remotePillBg}${fgRgb(226, 232, 240)}${text}${RESET}${boxBg}`
    });
  }

  for (const t of tags) {
    const text = ` ⚑ ${t.name} `;
    const tagBg = blendHexToBg('#f59e0b', 21, 21, 27, 0.24);
    pills.push({
      plainLen: text.length,
      styled: `${tagBg}${fgHex('#f59e0b')}${BOLD}${text}${RESET}${boxBg}`
    });
  }

  if (pills.length === 0) return { styled: '', plainLen: 0 };

  const chosen = [];
  let used = 0;
  for (let i = 0; i < pills.length; i++) {
    const p = pills[i];
    const gap = chosen.length > 0 ? 1 : 0;
    if (used + gap + p.plainLen <= maxWidth) {
      chosen.push(p);
      used += gap + p.plainLen;
    } else if (chosen.length === 0) {
      // Truncate the single most important pill so it still fits cleanly
      const avail = Math.max(4, maxWidth);
      const rawText = stripAnsi(p.styled);
      const clipped = truncateText(rawText.trim(), Math.max(2, avail - 2));
      const text = ` ${clipped} `;
      const pillStyled = isHead
        ? `${bgHex(colourHex)}${contrastFgForHex(colourHex)}${BOLD}${text}${RESET}${boxBg}`
        : `${branchPillBg}${fgHex(colourHex)}${text}${RESET}${boxBg}`;
      return { styled: pillStyled, plainLen: text.length };
    } else {
      const rem = pills.length - i;
      const moreTxt = `+${rem}`;
      if (used + 1 + moreTxt.length <= maxWidth) {
        chosen.push({
          plainLen: moreTxt.length,
          styled: `${fgRgb(148, 163, 184)}${moreTxt}${RESET}${boxBg}`
        });
        used += 1 + moreTxt.length;
      }
      break;
    }
  }

  return {
    styled: chosen.map((p) => p.styled).join(' '),
    plainLen: used
  };
}

const REFRESH_SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

function buildHeaderBar({ repoName, headBranch, activeFilter, totalCommits, accentHex, cols, isRefreshing = false, spinnerFrame = 0 }) {
  // Matches Git Alpha dark theme tokens: --color-surface (#0e0e12), --color-surface-raised (#15151b), --color-accent (#e5141f)
  const barBg = bgRgb(14, 14, 18);
  const raisedBg = bgRgb(21, 21, 27);
  const borderBg = bgRgb(35, 35, 43);
  const inkFg = fgRgb(244, 244, 246);
  const hex = accentHex || '#e5141f';

  const countNum = Number(totalCommits || 0).toLocaleString('en-US');
  const countWord = totalCommits === 1 ? 'commit' : 'commits';
  const countPlain = ` ${countNum} ${countWord} `;
  const countStyled = `${borderBg}${inkFg}${BOLD} ${countNum} ${RESET}${raisedBg}${inkFg}${countWord} ${RESET}${barBg}`;

  let rightPlain = countPlain;
  let rightStyled = countStyled;
  if (isRefreshing) {
    const glyph = REFRESH_SPINNER_FRAMES[spinnerFrame % REFRESH_SPINNER_FRAMES.length];
    const spinPlain = ` ${glyph} Refreshing… `;
    const spinBg = blendHexToBg('#e5141f', 21, 21, 27, 0.28);
    const spinStyled = `${spinBg}${fgHex('#ff2a36')}${BOLD}${spinPlain}${RESET}${barBg}`;
    rightPlain = `${spinPlain} ${countPlain}`;
    rightStyled = `${spinStyled} ${countStyled}`;
  }

  const brandPlain = ' ◆ Git Alpha ';
  const brandStyled = `${bgHex('#e5141f')}${fgRgb(255, 255, 255)}${BOLD}${brandPlain}${RESET}${barBg}`;

  const branchLabel = headBranch ? ` ⎇ ${headBranch} ` : ' ⎇ detached ';
  const branchBg = blendHexToBg(hex, 21, 21, 27, 0.28);
  const branchStyled = `${branchBg}${fgHex(hex)}${BOLD}${branchLabel}${RESET}${barBg}`;

  const repoPlain = ` ${repoName} `;
  const repoStyled = `${raisedBg}${inkFg}${BOLD}${repoPlain}${RESET}${barBg}`;

  const leftBudget = Math.max(10, cols - rightPlain.length - 3);
  let leftPlainLen = brandPlain.length;
  let leftStyled = brandStyled;

  if (leftPlainLen + 1 + repoPlain.length <= leftBudget) {
    leftStyled += ` ${repoStyled}`;
    leftPlainLen += 1 + repoPlain.length;
  }

  if (leftPlainLen + 1 + branchLabel.length <= leftBudget) {
    leftStyled += ` ${branchStyled}`;
    leftPlainLen += 1 + branchLabel.length;
  } else {
    const avail = leftBudget - leftPlainLen - 1;
    if (avail >= 6) {
      const clippedBranch = ` ${truncateText(branchLabel.trim(), avail - 2)} `;
      leftStyled += ` ${branchBg}${fgHex(hex)}${BOLD}${clippedBranch}${RESET}${barBg}`;
      leftPlainLen += 1 + clippedBranch.length;
    }
  }

  if (activeFilter) {
    const filterPlain = ` / "${truncateText(activeFilter, 18)}" `;
    if (leftPlainLen + 1 + filterPlain.length <= leftBudget) {
      const filterBg = blendHexToBg('#f59e0b', 21, 21, 27, 0.24);
      leftStyled += ` ${filterBg}${fgHex('#f59e0b')}${BOLD}${filterPlain}${RESET}${barBg}`;
      leftPlainLen += 1 + filterPlain.length;
    }
  }

  const pad = Math.max(1, cols - leftPlainLen - rightPlain.length - 1);
  return `${barBg}${leftStyled}${' '.repeat(pad)}${rightStyled} ${RESET}`;
}

function buildFooterBar({ searchMode, searchQuery, accentHex, cols }) {
  // Matches Git Alpha dark theme tokens: --color-surface (#0e0e12), --color-border (#23232b), --color-ink (#f4f4f6)
  const barBg = bgRgb(14, 14, 18);
  const keyBg = bgRgb(35, 35, 43);
  const keyFg = fgRgb(244, 244, 246);
  const labelFg = fgRgb(244, 244, 246);
  const hex = accentHex || '#e5141f';

  const makeItem = (key, label) => {
    const plain = ` ${key}  ${label}`;
    const styled = `${keyBg}${keyFg}${BOLD} ${key} ${RESET}${barBg} ${labelFg}${label}${RESET}${barBg}`;
    return { plainLen: plain.length, styled };
  };

  if (searchMode) {
    const tagPlain = ' / ';
    const tagStyled = `${bgHex('#e5141f')}${fgRgb(255, 255, 255)}${BOLD}${tagPlain}${RESET}${barBg}`;
    const hints = [makeItem('Enter', 'Filter'), makeItem('Esc', 'Cancel')];
    const hintsPlainLen = hints.reduce((acc, h) => acc + h.plainLen + 2, 0);
    const maxQueryLen = Math.max(4, cols - tagPlain.length - hintsPlainLen - 4);
    const qText = ` ${truncateText(searchQuery || '', maxQueryLen)}▌`;
    const qStyled = `${fgRgb(244, 244, 246)}${BOLD}${qText}${RESET}${barBg}`;
    const used = 1 + tagPlain.length + qText.length + hintsPlainLen;
    const pad = Math.max(1, cols - used);
    const hintsStr = hints.map((h) => h.styled).join('  ');
    return `${barBg} ${tagStyled}${qStyled}${' '.repeat(pad)}${hintsStr} ${RESET}`;
  }

  const items = [
    makeItem('↑↓/Wheel', 'Scroll'),
    makeItem('Drag/2×Click', 'Copy Hash'),
    makeItem('Enter', 'Details'),
    makeItem('Ctrl+R', 'Refresh'),
    makeItem('h', 'HEAD'),
    makeItem('/', 'Find'),
    makeItem('q', 'Quit')
  ];

  const chosen = [];
  let used = 1;
  for (const item of items) {
    const gap = chosen.length > 0 ? 2 : 0;
    if (used + gap + item.plainLen <= cols - 1) {
      chosen.push(item.styled);
      used += gap + item.plainLen;
    }
  }

  const pad = Math.max(0, cols - used);
  return `${barBg} ${chosen.join('  ')}${' '.repeat(pad)}${RESET}`;
}

class GraphTui {
  constructor(repoRoot, initialData) {
    this.repoRoot = repoRoot;
    this.headHash = initialData.headHash;
    this.headBranch = initialData.headBranch;
    this.commits = initialData.commits;
    this.moreAvailable = initialData.moreAvailable;
    this.totalCommits = typeof initialData.totalCommits === 'number'
      ? initialData.totalCommits
      : this.commits.filter((c) => c.hash !== UNCOMMITTED).length;
    this.firstParentOnly = Boolean(initialData.firstParentOnly);
    this.showRemoteBranches = initialData.showRemoteBranches !== false;
    this.layout = computeGraphLayout(this.commits, this.headHash);

    this.selectedIndex = 0;
    this.scrollLine = 0; // smooth 1-terminal-line scroll offset
    this.expandedIndex = -1;
    this.detailsCache = new Map();
    this.loadingMore = false;
    this.refreshing = false;
    this.manualRefreshing = false;
    this.refreshSpinnerFrame = 0;
    this.spinnerTimer = null;
    this.refreshTimer = null;

    this.searchMode = false;
    this.searchQuery = '';
    this.activeFilter = '';

    this.renderScheduled = false;
    this.destroyed = false;
    this.lineToCommit = [];
    this.detailsVersion = 0;
    this.cachedLinesKey = '';
    this.cachedVirtualLines = null;

    this.dragStart = null;
    this.dragCurrent = null;
    this.isDragging = false;
    this.lastClick = null;
    this.statusToast = '';
    this.statusToastHex = '#159B68';
    this.toastTimer = null;
  }

  start() {
    if (!process.stdout.isTTY || !process.stdin.isTTY) {
      this.renderStaticFallback();
      return;
    }

    // Alternate screen, hide cursor, enable SGR button-event mouse tracking (press, drag, release, wheel)
    process.stdout.write(
      `${ESC}?1049h` +
      `${ESC}?25l` +
      `${ESC}?1002h` +
      `${ESC}?1006h`
    );

    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    this.onData = (chunk) => this.handleInput(chunk);
    this.onResize = () => this.scheduleRender();
    this.onSignal = () => this.stop(0);

    process.stdin.on('data', this.onData);
    process.stdout.on('resize', this.onResize);
    process.on('SIGINT', this.onSignal);
    process.on('SIGTERM', this.onSignal);

    this.refreshTimer = setInterval(() => {
      if (!this.destroyed) this.refreshRepo();
    }, 2000);
    if (typeof this.refreshTimer.unref === 'function') {
      this.refreshTimer.unref();
    }

    this.render();
  }

  stop(exitCode = 0) {
    if (this.destroyed) return;
    this.destroyed = true;

    try {
      if (process.stdin.isTTY) {
        process.stdin.setRawMode(false);
        process.stdin.pause();
      }
      if (this.onData) process.stdin.off('data', this.onData);
      if (this.onResize) process.stdout.off('resize', this.onResize);
      if (this.onSignal) {
        process.off('SIGINT', this.onSignal);
        process.off('SIGTERM', this.onSignal);
      }
      if (this.toastTimer) {
        clearTimeout(this.toastTimer);
        this.toastTimer = null;
      }
      if (this.refreshTimer) {
        clearInterval(this.refreshTimer);
        this.refreshTimer = null;
      }
      if (this.spinnerTimer) {
        clearInterval(this.spinnerTimer);
        this.spinnerTimer = null;
      }
      process.stdout.write(
        `${ESC}?1006l` +
        `${ESC}?1002l` +
        `${ESC}?25h` +
        `${ESC}?1049l` +
        RESET
      );
    } catch (_) {
      // ignore teardown errors
    }
    process.exit(exitCode);
  }

  renderStaticFallback() {
    // Non-TTY fallback: print a clean static snapshot
    const cols = process.stdout.columns || 100;
    const lines = this.buildVirtualLines(cols);
    for (const line of lines.slice(0, 60)) {
      process.stdout.write(line.text + '\n');
    }
  }

  scheduleRender() {
    if (this.renderScheduled || this.destroyed) return;
    this.renderScheduled = true;
    setImmediate(() => {
      this.renderScheduled = false;
      if (!this.destroyed) this.render();
    });
  }

  async maybeLoadMore() {
    if (this.loadingMore || !this.moreAvailable) return;
    if (this.selectedIndex < this.commits.length - 40 && this.scrollLine < this.lineToCommit.length - 60) {
      return;
    }
    this.loadingMore = true;
    try {
      const skip = this.commits[0]?.hash === UNCOMMITTED ? this.commits.length - 1 : this.commits.length;
      const page = await loadCommitsPage(this.repoRoot, {
        skip,
        maxCommits: 100,
        search: this.activeFilter,
        firstParentOnly: this.firstParentOnly,
        showRemoteBranches: this.showRemoteBranches
      });
      if (page.commits.length > 0) {
        this.commits = this.commits.concat(page.commits);
        this.moreAvailable = page.moreAvailable;
        this.layout = computeGraphLayout(this.commits, this.headHash);
        this.scheduleRender();
      } else {
        this.moreAvailable = false;
      }
    } catch (_) {
      // ignore transient load-more errors
    } finally {
      this.loadingMore = false;
    }
  }

  startRefreshAnimation() {
    if (this.spinnerTimer) return;
    this.manualRefreshing = true;
    this.refreshSpinnerFrame = 0;
    this.spinnerTimer = setInterval(() => {
      if (this.destroyed) return;
      this.refreshSpinnerFrame = (this.refreshSpinnerFrame + 1) % REFRESH_SPINNER_FRAMES.length;
      this.scheduleRender();
    }, 80);
    if (typeof this.spinnerTimer.unref === 'function') {
      this.spinnerTimer.unref();
    }
    this.scheduleRender();
  }

  stopRefreshAnimation() {
    if (this.spinnerTimer) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }
    if (this.manualRefreshing) {
      this.manualRefreshing = false;
      this.scheduleRender();
    }
  }

  async refreshRepo({ manual = false } = {}) {
    if (this.destroyed || this.refreshing || this.loadingMore || this.searchMode) return;
    this.refreshing = true;
    const startedAt = Date.now();
    if (manual) {
      this.startRefreshAnimation();
    }
    try {
      const page = await loadCommitsPage(this.repoRoot, {
        skip: 0,
        maxCommits: Math.max(300, this.commits.length),
        search: this.activeFilter,
        firstParentOnly: this.firstParentOnly,
        showRemoteBranches: this.showRemoteBranches
      });

      const nextTotal = typeof page.totalCommits === 'number'
        ? page.totalCommits
        : page.commits.filter((c) => c.hash !== UNCOMMITTED).length;

      const prevTop = this.commits[0];
      const nextTop = page.commits[0];
      const changed =
        manual ||
        page.headHash !== this.headHash ||
        page.headBranch !== this.headBranch ||
        nextTotal !== this.totalCommits ||
        page.commits.length !== this.commits.length ||
        (prevTop && prevTop.hash) !== (nextTop && nextTop.hash) ||
        (prevTop && prevTop.message) !== (nextTop && nextTop.message) ||
        JSON.stringify(page.commits.slice(0, 5).map((c) => [c.hash, c.heads, c.remotes, c.tags, c.stash])) !==
          JSON.stringify(this.commits.slice(0, 5).map((c) => [c.hash, c.heads, c.remotes, c.tags, c.stash]));

      if (!changed) return;

      const selectedHash = this.commits[this.selectedIndex]?.hash || null;
      const expandedHash = this.expandedIndex >= 0 ? (this.commits[this.expandedIndex]?.hash || null) : null;

      this.headHash = page.headHash;
      this.headBranch = page.headBranch;
      this.commits = page.commits;
      this.moreAvailable = page.moreAvailable;
      this.totalCommits = nextTotal;
      this.layout = computeGraphLayout(this.commits, this.headHash);
      this.detailsCache.delete(UNCOMMITTED);

      if (selectedHash) {
        const idx = this.commits.findIndex((c) => c.hash === selectedHash);
        this.selectedIndex = idx >= 0 ? idx : Math.min(this.selectedIndex, Math.max(0, this.commits.length - 1));
      } else {
        this.selectedIndex = Math.min(this.selectedIndex, Math.max(0, this.commits.length - 1));
      }

      if (expandedHash) {
        const idx = this.commits.findIndex((c) => c.hash === expandedHash);
        this.expandedIndex = idx;
      }

      this.scheduleRender();
    } catch (_) {
      // ignore transient refresh errors
    } finally {
      if (manual) {
        const elapsed = Date.now() - startedAt;
        const remaining = Math.max(0, 420 - elapsed);
        if (remaining > 0) {
          await new Promise((resolve) => setTimeout(resolve, remaining));
        }
        this.stopRefreshAnimation();
      }
      this.refreshing = false;
    }
  }

  async applyFilter(query) {
    this.activeFilter = query.trim();
    try {
      const page = await loadCommitsPage(this.repoRoot, {
        skip: 0,
        maxCommits: 300,
        search: this.activeFilter,
        firstParentOnly: this.firstParentOnly,
        showRemoteBranches: this.showRemoteBranches
      });
      this.headHash = page.headHash;
      this.headBranch = page.headBranch;
      this.commits = page.commits;
      this.moreAvailable = page.moreAvailable;
      this.totalCommits = typeof page.totalCommits === 'number'
        ? page.totalCommits
        : this.commits.filter((c) => c.hash !== UNCOMMITTED).length;
      this.layout = computeGraphLayout(this.commits, this.headHash);
      this.selectedIndex = 0;
      this.scrollLine = 0;
      this.expandedIndex = -1;
      this.scheduleRender();
    } catch (_) {
      this.scheduleRender();
    }
  }

  async toggleExpandSelected() {
    if (this.commits.length === 0) return;
    if (this.expandedIndex === this.selectedIndex) {
      this.expandedIndex = -1;
      this.scheduleRender();
      return;
    }
    this.expandedIndex = this.selectedIndex;
    const commit = this.commits[this.selectedIndex];
    if (commit && !this.detailsCache.has(commit.hash)) {
      this.scheduleRender();
      const details = await loadCommitDetails(this.repoRoot, commit.hash).catch(() => null);
      if (details) {
        this.detailsCache.set(commit.hash, details);
        this.detailsVersion++;
      }
    }
    this.scheduleRender();
  }

  jumpToHead() {
    if (!this.headHash) return;
    const idx = this.commits.findIndex((c) => c.hash === this.headHash);
    if (idx >= 0) {
      this.selectedIndex = idx;
      this.ensureSelectedVisible();
      this.scheduleRender();
    }
  }

  ensureSelectedVisible() {
    const rows = Math.max(6, (process.stdout.rows || 30) - 2);
    const firstLine = this.lineToCommit.indexOf(this.selectedIndex);
    if (firstLine === -1) return;
    const lastLine = this.lineToCommit.lastIndexOf(this.selectedIndex);
    if (firstLine < this.scrollLine) {
      this.scrollLine = firstLine;
    } else if (lastLine >= this.scrollLine + rows) {
      this.scrollLine = Math.max(0, lastLine - rows + 1);
    }
  }

  moveSelection(delta) {
    if (this.commits.length === 0) return;
    const next = Math.max(0, Math.min(this.commits.length - 1, this.selectedIndex + delta));
    if (next !== this.selectedIndex) {
      this.selectedIndex = next;
      this.ensureSelectedVisible();
      this.maybeLoadMore();
      this.scheduleRender();
    }
  }

  scrollLines(delta) {
    const rows = Math.max(6, (process.stdout.rows || 30) - 2);
    const maxScroll = Math.max(0, this.lineToCommit.length - rows);
    const next = Math.max(0, Math.min(maxScroll, this.scrollLine + delta));
    if (next !== this.scrollLine) {
      this.scrollLine = next;
      // Keep selection inside viewport when scrolling with mouse wheel
      const topCommit = this.lineToCommit[this.scrollLine];
      const bottomCommit = this.lineToCommit[Math.min(this.lineToCommit.length - 1, this.scrollLine + rows - 1)];
      if (typeof topCommit === 'number' && this.selectedIndex < topCommit) {
        this.selectedIndex = topCommit;
      } else if (typeof bottomCommit === 'number' && this.selectedIndex > bottomCommit) {
        this.selectedIndex = bottomCommit;
      }
      this.maybeLoadMore();
      this.scheduleRender();
    }
  }

  showToast(msg, accentHex = '#159B68') {
    this.statusToast = msg;
    this.statusToastHex = accentHex;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      this.statusToast = '';
      if (!this.destroyed) this.scheduleRender();
    }, 2200);
    this.scheduleRender();
  }

  copyCommitHash(commitIdx) {
    const commit = this.commits[commitIdx];
    if (!commit || !commit.hash || commit.hash === UNCOMMITTED) return;
    const vertex = this.layout.vertices[commitIdx];
    const hex = vertex ? vertex.colourHex : '#159B68';
    copyToClipboard(commit.hash);
    this.showToast(commit.hash, hex);
  }

  handleInput(chunk) {
    if (this.searchMode) {
      this.handleSearchInput(chunk);
      return;
    }

    // Parse SGR mouse sequences: \x1b[<b;x;yM or m (coalesce rapid wheel bursts)
    let i = 0;
    let wheelDelta = 0;
    while (i < chunk.length) {
      if (chunk.startsWith('\x1b[<', i)) {
        const match = chunk.slice(i).match(/^\x1b\[<(\d+);(\d+);(\d+)([Mm])/);
        if (match) {
          const btn = Number(match[1]);
          const x = Number(match[2]) - 1; // 0-based col
          const y = Number(match[3]);
          const type = match[4];
          const bodyRow = y - 2; // header is row 1
          const lineIdx = this.scrollLine + bodyRow;

          if (btn === 64) {
            wheelDelta -= 2; // smooth wheel up
          } else if (btn === 65) {
            wheelDelta += 2; // smooth wheel down
          } else if (btn === 0 && type === 'M') {
            this.dragStart = { lineIdx, col: x };
            this.dragCurrent = { lineIdx, col: x };
            this.isDragging = false;
          } else if (btn === 32 && type === 'M' && this.dragStart) {
            if (lineIdx !== this.dragStart.lineIdx || x !== this.dragStart.col) {
              this.isDragging = true;
              this.dragCurrent = { lineIdx, col: x };
              this.scheduleRender();
            }
          } else if ((btn === 0 || btn === 32) && type === 'm') {
            if (this.isDragging && this.dragStart && this.dragCurrent && this.cachedVirtualLines) {
              const dragOriginLine = this.dragStart.lineIdx;
              const resolved = resolveCopiedText(this.cachedVirtualLines, this.commits, this.dragStart, this.dragCurrent);
              this.dragStart = null;
              this.dragCurrent = null;
              this.isDragging = false;
              if (resolved) {
                copyToClipboard(resolved.text);
                const commitIdx = this.lineToCommit[dragOriginLine];
                const vertex = typeof commitIdx === 'number' ? this.layout.vertices[commitIdx] : null;
                const hex = vertex ? vertex.colourHex : '#159B68';
                this.showToast(resolved.text, hex);
              } else {
                this.scheduleRender();
              }
            } else {
              this.dragStart = null;
              this.dragCurrent = null;
              this.isDragging = false;
              const rows = Math.max(6, (process.stdout.rows || 30) - 2);
              if (bodyRow >= 0 && bodyRow < rows) {
                const now = Date.now();
                const isDoubleClick =
                  this.lastClick &&
                  now - this.lastClick.time < 420 &&
                  this.lastClick.lineIdx === lineIdx &&
                  Math.abs(this.lastClick.col - x) <= 3;

                const targetIdx = this.lineToCommit[lineIdx];
                if (isDoubleClick && typeof targetIdx === 'number') {
                  this.lastClick = null;
                  this.copyCommitHash(targetIdx);
                } else {
                  this.lastClick = { lineIdx, col: x, time: now };
                  if (typeof targetIdx === 'number') {
                    if (this.selectedIndex === targetIdx) {
                      this.toggleExpandSelected();
                    } else {
                      this.selectedIndex = targetIdx;
                      this.scheduleRender();
                    }
                  }
                }
              }
            }
          }
          i += match[0].length;
          continue;
        }
      }

      // Arrow keys & navigation sequences
      if (chunk.startsWith('\x1b[A', i)) { this.moveSelection(-1); i += 3; continue; }
      if (chunk.startsWith('\x1b[B', i)) { this.moveSelection(1); i += 3; continue; }
      if (chunk.startsWith('\x1b[5~', i)) { this.moveSelection(-10); i += 4; continue; }
      if (chunk.startsWith('\x1b[6~', i)) { this.moveSelection(10); i += 4; continue; }
      if (chunk.startsWith('\x1b[H', i) || chunk.startsWith('\x1b[1~', i)) {
        this.selectedIndex = 0;
        this.scrollLine = 0;
        this.scheduleRender();
        i += chunk.startsWith('\x1b[H', i) ? 3 : 4;
        continue;
      }
      if (chunk.startsWith('\x1b[F', i) || chunk.startsWith('\x1b[4~', i)) {
        this.selectedIndex = Math.max(0, this.commits.length - 1);
        this.ensureSelectedVisible();
        this.maybeLoadMore();
        this.scheduleRender();
        i += chunk.startsWith('\x1b[F', i) ? 3 : 4;
        continue;
      }

      const ch = chunk[i];
      i++;

      if (ch === '\x03' || ch === 'q' || ch === 'Q') {
        this.stop(0);
        return;
      }
      if (ch === '\x1b' && chunk.length === 1) {
        if (this.expandedIndex !== -1) {
          this.expandedIndex = -1;
          this.scheduleRender();
        } else if (this.activeFilter) {
          this.applyFilter('');
        } else {
          this.stop(0);
        }
        return;
      }
      if (ch === 'j') this.moveSelection(1);
      else if (ch === 'k') this.moveSelection(-1);
      else if (ch === '\x04') this.scrollLines(8); // Ctrl+D
      else if (ch === '\x15') this.scrollLines(-8); // Ctrl+U
      else if (ch === 'g') { this.selectedIndex = 0; this.scrollLine = 0; this.scheduleRender(); }
      else if (ch === 'G') { this.selectedIndex = Math.max(0, this.commits.length - 1); this.ensureSelectedVisible(); this.maybeLoadMore(); this.scheduleRender(); }
      else if (ch === 'h' || ch === 'H') this.jumpToHead();
      else if (ch === '\x12' || ch === 'r' || ch === 'R') this.refreshRepo({ manual: true });
      else if (ch === 'c' || ch === 'C') this.copyCommitHash(this.selectedIndex);
      else if (ch === '\r' || ch === '\n' || ch === ' ') this.toggleExpandSelected();
      else if (ch === '/') {
        this.searchMode = true;
        this.searchQuery = this.activeFilter;
        this.scheduleRender();
      }
    }

    if (wheelDelta !== 0) {
      this.scrollLines(wheelDelta);
    }
  }

  handleSearchInput(chunk) {
    if (chunk === '\x1b') {
      this.searchMode = false;
      this.scheduleRender();
      return;
    }
    if (chunk === '\r' || chunk === '\n') {
      this.searchMode = false;
      this.applyFilter(this.searchQuery);
      return;
    }
    if (chunk === '\x7f' || chunk === '\b') {
      this.searchQuery = this.searchQuery.slice(0, -1);
      this.scheduleRender();
      return;
    }
    if (chunk === '\x03') {
      this.stop(0);
      return;
    }
    const printable = chunk.replace(/[\x00-\x1f\x7f]/g, '');
    if (printable) {
      this.searchQuery += printable;
      this.scheduleRender();
    }
  }

  buildVirtualLines(cols) {
    const lines = [];
    const totalLanes = this.layout.maxLane - this.layout.minLane + 1;
    // Always keep at least 1 space between vertical branch rails so lanes stay readable
    const laneStep = cols >= 120 && totalLanes <= 7 ? 3 : 2;
    const rawGraphCols = Math.max(1, (totalLanes - 1) * laneStep + 1);
    const bidirectional = cols >= Math.max(76, rawGraphCols + 44);

    const centerCol = Math.floor(cols / 2);
    const trunkOffset = (0 - this.layout.minLane) * laneStep;
    // Center the trunk (lane 0) at exact horizontal center of the terminal
    let graphStartCol = bidirectional
      ? Math.max(18, Math.min(cols - rawGraphCols - 18, centerCol - trunkOffset))
      : 1;

    const leftWidth = bidirectional ? Math.max(0, graphStartCol - 2) : 0;
    const rightStartCol = graphStartCol + rawGraphCols + 1;
    const rightWidth = Math.max(10, cols - rightStartCol - 1);

    const blankGraph = ' '.repeat(rawGraphCols);
    let prevGraphCells = null;

    for (let idx = 0; idx < this.commits.length; idx++) {
      const commit = this.commits[idx];
      const vertex = this.layout.vertices[idx];
      const isSelected = idx === this.selectedIndex;
      const isHead = commit.hash === this.headHash;
      const side = bidirectional ? (vertex ? vertex.cardSide : 1) : 1;

      const graphCells = renderGraphRowCells(this.layout, idx, laneStep);
      const colourHex = vertex ? vertex.colourHex : '#E51D36';
      const accentFg = fgHex(colourHex);
      const boxBg = '';
      const borderPrefix = `${accentFg}${isSelected ? BOLD : ''}`;

      const cardWidth = bidirectional
        ? (side === -1 ? leftWidth : rightWidth)
        : Math.max(18, cols - rawGraphCols - 3);
      const maxInnerW = Math.max(8, cardWidth - 4);
      const minInnerW = Math.min(maxInnerW, 20);

      const refsBudget = Math.max(0, maxInnerW - 10);
      const refsInfo = buildRefPills(commit, isHead, this.headBranch, colourHex, boxBg, refsBudget);

      const subjectMax = Math.max(4, maxInnerW - (refsInfo.plainLen > 0 ? refsInfo.plainLen + 1 : 0));
      const subjectText = truncateText(commit.message, subjectMax);
      const line1PlainLen = (refsInfo.plainLen > 0 ? refsInfo.plainLen + 1 : 0) + subjectText.length;

      const innerW = Math.min(maxInnerW, Math.max(minInnerW, line1PlainLen));
      const boxW = innerW + 4;
      const horiz = '─'.repeat(boxW - 2);

      const subjectStyled = isSelected
        ? `${BOLD}${fgRgb(255, 255, 255)}${subjectText}${RESET}${boxBg}`
        : `${fgRgb(226, 232, 240)}${subjectText}${RESET}${boxBg}`;

      const pad1 = Math.max(0, innerW - line1PlainLen);

      let line1Content;
      if (refsInfo.plainLen > 0) {
        line1Content = side === -1
          ? `${subjectStyled}${' '.repeat(pad1)} ${refsInfo.styled}`
          : `${refsInfo.styled} ${subjectStyled}${' '.repeat(pad1)}`;
      } else {
        line1Content = side === -1
          ? `${' '.repeat(pad1)}${subjectStyled}`
          : `${subjectStyled}${' '.repeat(pad1)}`;
      }

      const boxRow0 = `${borderPrefix}╭${horiz}╮${RESET}`;
      const boxRow1 = `${borderPrefix}│${RESET}${boxBg} ${line1Content} ${borderPrefix}│${RESET}`;
      const boxRow2 = `${borderPrefix}╰${horiz}╯${RESET}`;

      const graphTop = idx === 0 || !prevGraphCells ? blankGraph : prevGraphCells.extStr;
      const graphNode = graphCells.nodeStr;
      const graphBot = graphCells.connStr;
      prevGraphCells = graphCells;

      const boxRows = [boxRow0, boxRow1, boxRow2];
      const graphRows = [graphTop, graphNode, graphBot];

      for (let r = 0; r < 3; r++) {
        let rowText;
        if (bidirectional) {
          if (side === -1) {
            const leftPad = ' '.repeat(Math.max(0, leftWidth - boxW));
            const connector = r === 1 && isSelected ? `${accentFg}◂${RESET} ` : '  ';
            rowText = `${leftPad}${boxRows[r]}${connector}${graphRows[r]}`;
          } else {
            const leftBlank = ' '.repeat(leftWidth + 2);
            const connector = r === 1 && isSelected ? ` ${accentFg}▸${RESET}` : '  ';
            rowText = `${leftBlank}${graphRows[r]}${connector}${boxRows[r]}`;
          }
        } else {
          const connector = r === 1 && isSelected ? ` ${accentFg}▸${RESET}` : '  ';
          rowText = ` ${graphRows[r]}${connector}${boxRows[r]}`;
        }
        lines.push({ commitIdx: idx, text: rowText });
      }

      // Expanded inline commit details on the same side as the clicked commit
      if (this.expandedIndex === idx) {
        const details = this.detailsCache.get(commit.hash);
        const targetWidth = bidirectional && side === -1 ? leftWidth : rightWidth;
        const boxW = Math.max(22, targetWidth - 1);
        const innerW = Math.max(16, boxW - 4); // inside "│ ... │"
        const boxRows = [];

        const makeRow = (styledText, plainLen) => {
          const pad = Math.max(0, innerW - plainLen);
          return `${accentFg}│${RESET} ${styledText}${' '.repeat(pad)} ${accentFg}│${RESET}`;
        };

        const title = ' Commit Details ';
        const topDash = Math.max(2, boxW - 3 - title.length);
        boxRows.push(`${accentFg}╭─${BOLD}${fgRgb(241, 245, 249)}${title}${RESET}${accentFg}${'─'.repeat(topDash)}╮${RESET}`);

        const hashLabel = commit.hash === UNCOMMITTED ? 'Working Tree (Uncommitted)' : commit.hash;
        const hashVal = truncateText(hashLabel, innerW - 8);
        boxRows.push(makeRow(`${DIM}Commit:${RESET} ${fgRgb(248, 250, 252)}${hashVal}${RESET}`, 8 + hashVal.length));

        const authorStr = commit.email ? `${commit.author} <${commit.email}>` : commit.author;
        const authorVal = truncateText(authorStr, innerW - 8);
        boxRows.push(makeRow(`${DIM}Author:${RESET} ${fgRgb(226, 232, 240)}${authorVal}${RESET}`, 8 + authorVal.length));

        if (commit.date) {
          const dateStr = `${formatExactDate(commit.date)} (${relativeTime(commit.date)})`;
          const dateVal = truncateText(dateStr, innerW - 6);
          boxRows.push(makeRow(`${DIM}Date:${RESET}   ${fgRgb(203, 213, 225)}${dateVal}${RESET}`, 8 + dateVal.length));
        }

        if (commit.parents && commit.parents.length > 0) {
          const parentsVal = truncateText(commit.parents.map((p) => p.slice(0, 7)).join(', '), innerW - 9);
          boxRows.push(makeRow(`${DIM}Parents:${RESET} ${fgRgb(148, 163, 184)}${parentsVal}${RESET}`, 9 + parentsVal.length));
        }

        boxRows.push(makeRow('', 0));

        // Full commit message (subject + body), wrapped cleanly
        const fullMsg = details && details.body ? `${commit.message}\n\n${details.body}` : commit.message;
        const msgLines = wrapText(fullMsg, innerW).slice(0, 12);
        for (let m = 0; m < msgLines.length; m++) {
          const ml = truncateText(msgLines[m], innerW);
          const styled = m === 0 ? `${BOLD}${fgRgb(255, 255, 255)}${ml}${RESET}` : `${fgRgb(226, 232, 240)}${ml}${RESET}`;
          boxRows.push(makeRow(styled, ml.length));
        }

        if (!details) {
          const loadingTxt = 'Loading changed files...';
          boxRows.push(makeRow(`${DIM}${loadingTxt}${RESET}`, loadingTxt.length));
        } else if (details.files.length > 0) {
          boxRows.push(makeRow('', 0));
          const filesHdr = `Changed files (${details.totalFiles}):`;
          boxRows.push(makeRow(`${DIM}${filesHdr}${RESET}`, filesHdr.length));
          const shownFiles = details.files.slice(0, 8);
          for (const f of shownFiles) {
            const st = padRight(f.status, 2);
            const fp = truncateText(f.path, innerW - 4);
            boxRows.push(makeRow(` ${accentFg}${st}${RESET} ${fgRgb(203, 213, 225)}${fp}${RESET}`, 4 + fp.length));
          }
          if (details.totalFiles > shownFiles.length) {
            const moreTxt = ` ... and ${details.totalFiles - shownFiles.length} more`;
            boxRows.push(makeRow(`${DIM}${moreTxt}${RESET}`, moreTxt.length));
          }
        }

        boxRows.push(`${accentFg}╰${'─'.repeat(Math.max(2, boxW - 2))}╯${RESET}`);

        for (let b = 0; b < boxRows.length; b++) {
          const boxRow = boxRows[b];
          const railStr = graphCells.extStr;
          if (bidirectional) {
            if (side === -1) {
              const padLeftBox = ' '.repeat(Math.max(0, leftWidth - boxW));
              lines.push({ commitIdx: idx, text: `${padLeftBox}${boxRow}  ${railStr}` });
            } else {
              const leftBlank = ' '.repeat(leftWidth + 1);
              lines.push({ commitIdx: idx, text: `${leftBlank} ${railStr}  ${boxRow}` });
            }
          } else {
            lines.push({ commitIdx: idx, text: ` ${railStr}  ${boxRow}` });
          }
        }
      }
    }

    return lines;
  }

  render() {
    const cols = Math.max(40, process.stdout.columns || 100);
    const rows = Math.max(8, process.stdout.rows || 30);
    const bodyRows = rows - 2;

    const linesKey = `${cols}:${this.commits.length}:${this.selectedIndex}:${this.expandedIndex}:${this.detailsVersion}:${this.activeFilter}`;
    let virtualLines;
    if (this.cachedVirtualLines && this.cachedLinesKey === linesKey) {
      virtualLines = this.cachedVirtualLines;
    } else {
      virtualLines = this.buildVirtualLines(cols);
      this.cachedVirtualLines = virtualLines;
      this.cachedLinesKey = linesKey;
      this.lineToCommit = virtualLines.map((l) => l.commitIdx);
    }

    const maxScroll = Math.max(0, virtualLines.length - bodyRows);
    if (this.scrollLine > maxScroll) this.scrollLine = maxScroll;

    const repoName = this.repoRoot.split(/[\\/]/).pop() || this.repoRoot;
    const countValue = typeof this.totalCommits === 'number'
      ? this.totalCommits
      : this.commits.filter((c) => c.hash !== UNCOMMITTED).length;
    const headVertex = this.layout.vertices.find((v) => v && v.isCurrent) || this.layout.vertices[0];
    const headAccentHex = headVertex ? headVertex.colourHex : '#E51D36';

    const header = buildHeaderBar({
      repoName,
      headBranch: this.headBranch,
      activeFilter: this.activeFilter,
      totalCommits: countValue,
      accentHex: headAccentHex,
      cols,
      isRefreshing: this.manualRefreshing,
      spinnerFrame: this.refreshSpinnerFrame
    });

    const footer = buildFooterBar({
      searchMode: this.searchMode,
      searchQuery: this.searchQuery,
      accentHex: headAccentHex,
      cols
    });

    // Synchronized single-write buffered frame (no scrollbar, zero tearing/wrapping)
    let frame = `${ESC}?2026h${ESC}H`;
    frame += header + '\n';

    let selTop = null;
    let selBot = null;
    if (this.isDragging && this.dragStart && this.dragCurrent) {
      const s = this.dragStart;
      const e = this.dragCurrent;
      selTop = s.lineIdx < e.lineIdx || (s.lineIdx === e.lineIdx && s.col <= e.col) ? s : e;
      selBot = selTop === s ? e : s;
    }

    for (let r = 0; r < bodyRows; r++) {
      const absIdx = this.scrollLine + r;
      const lineObj = virtualLines[absIdx];
      frame += `${ESC}2K`;
      if (lineObj) {
        let rendered = clipAnsiToCols(lineObj.text, cols);
        if (selTop && selBot && absIdx >= selTop.lineIdx && absIdx <= selBot.lineIdx) {
          const selStart = absIdx === selTop.lineIdx ? Math.max(0, selTop.col) : 0;
          const selEnd = absIdx === selBot.lineIdx ? Math.max(0, selBot.col) : cols;
          const vertex = this.layout.vertices[lineObj.commitIdx];
          const tintHex = vertex ? vertex.colourHex : '#397FD0';
          rendered = applySelectionHighlight(rendered, selStart, selEnd, tintHex);
        }
        frame += rendered;
      }
      if (r < bodyRows - 1) frame += '\n';
    }

    frame += '\n' + footer;

    // Overlay proportional floating notification card in the top-right corner when active
    if (this.statusToast && bodyRows >= 4 && cols >= 28) {
      const banner = buildTopRightNotification(this.statusToast, this.statusToastHex, cols);
      const startCol = Math.max(1, cols - banner.width);
      for (let b = 0; b < banner.lines.length && b < bodyRows; b++) {
        frame += `${ESC}${b + 2};${startCol}H${banner.lines[b]}`;
      }
    }

    frame += `${ESC}?2026l`;
    process.stdout.write(frame);
  }
}

async function runGraphTui(args = []) {
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(
      'Usage: git alpha graph [--max-commits <n>] [--first-parent] [--no-remotes]\n\n' +
      'Controls:\n' +
      '  Up/Down, j/k, Mouse Wheel   Smooth scroll\n' +
      '  Enter / Space / Click       Expand commit details\n' +
      '  h                           Jump to HEAD\n' +
      '  /                           Filter commits\n' +
      '  q / Esc                     Quit\n'
    );
    return;
  }

  let maxCommits = 300;
  let firstParentOnly = false;
  let showRemoteBranches = true;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--max-commits' && args[i + 1]) {
      maxCommits = Number(args[i + 1]) || 300;
      i++;
    } else if (args[i] === '--first-parent') {
      firstParentOnly = true;
    } else if (args[i] === '--no-remotes') {
      showRemoteBranches = false;
    }
  }

  const { resolveRepoRoot } = require('./git-loader.cjs');
  let repoRoot;
  try {
    repoRoot = await resolveRepoRoot(process.cwd());
  } catch (err) {
    process.stderr.write(`git alpha graph: not a git repository (${err.message})\n`);
    process.exit(1);
  }

  const initialData = await loadCommitsPage(repoRoot, {
    maxCommits,
    skip: 0,
    firstParentOnly,
    showRemoteBranches
  });

  if (initialData.commits.length === 0) {
    process.stdout.write('Repository has no commits yet.\n');
    return;
  }

  const tui = new GraphTui(repoRoot, {
    ...initialData,
    firstParentOnly,
    showRemoteBranches
  });
  tui.start();
}

module.exports = {
  GraphTui,
  renderGraphRowCells,
  resolveCopiedText,
  applySelectionHighlight,
  buildTopRightNotification,
  buildHeaderBar,
  buildFooterBar,
  runGraphTui
};
