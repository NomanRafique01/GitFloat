const fs = require('fs');

const PROBE = `JSON.stringify({
  rows: document.querySelectorAll('#commitTable tr.commit').length,
  svgPaths: document.querySelectorAll('#commitGraph svg path').length,
  branchLabels: [...document.querySelectorAll('#commitTable .reference.branch .referenceName')].slice(0, 4).map(e => e.textContent),
  tagLabels: document.querySelectorAll('#commitTable .reference.tag').length,
  remoteLabels: document.querySelectorAll('#commitTable .reference.remote').length,
  uncommittedRow: !!document.querySelector('#commitTable tr.uncommitted'),
  welcome: !document.getElementById('welcome-overlay').hidden,
  headBold: document.querySelector('#commitTable tr.commit .codeLink')?.textContent
})`;

async function main() {
  const l = await (await fetch('http://127.0.0.1:9222/json')).json();
  const p = l.find((t) => t.type === 'page');
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const evts = [];
  const send = (m, pr) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: pr })); });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') evts.push('EXC ' + String(m.params.exceptionDetails.exception?.description || m.params.text).slice(0, 300));
  });
  await new Promise((r) => ws.addEventListener('open', r));
  await send('Runtime.enable');
  const r = await send('Runtime.evaluate', { expression: PROBE, returnByValue: true });
  console.log('DOM:', r.result?.result?.value ?? JSON.stringify(r).slice(0, 400));
  console.log(evts.join('\n') || '(no exceptions)');
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:/Users/pc/Desktop/GitFloat/tmp-m2-screenshot.png', Buffer.from(s.result.data, 'base64'));
  console.log('screenshot saved');
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
