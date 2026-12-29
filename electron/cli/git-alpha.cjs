'use strict';

const { runGraphTui } = require('./graph-tui.cjs');

function printHelp() {
  process.stdout.write(
    'Git Alpha CLI\n\n' +
    'Usage:\n' +
    '  git alpha graph [options]   View interactive bidirectional commit graph in terminal\n' +
    '  git alpha --help            Show this help message\n'
  );
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = (args[0] || '').toLowerCase();

  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    printHelp();
    return;
  }

  if (cmd === 'graph' || cmd === '--graph' || cmd === '-graph') {
    await runGraphTui(args.slice(1));
    return;
  }

  process.stderr.write(`git alpha: unknown command '${args[0]}'. Run 'git alpha --help'.\n`);
  process.exit(1);
}

main().catch((err) => {
  process.stderr.write(`git alpha: ${err && err.message ? err.message : String(err)}\n`);
  process.exit(1);
});
