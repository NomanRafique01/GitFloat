const fs = require('fs');

async function main() {
  const list = await (await fetch('http://127.0.0.1:9222/json')).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  const events = [];
  let id = 0;
  const send = (method, params) =>
    new Promise((res) => {
      const mid = ++id;
      pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    } else if (m.method === 'Runtime.consoleAPICalled' || m.method === 'Runtime.exceptionThrown') {
      events.push(m);
    }
  });
  await new Promise((res) => ws.addEventListener('open', res));
  await send('Runtime.enable');
  await send('Page.enable');

  // Check renderer state
  const expr = `(() => {
    try {
      return JSON.stringify({
        hasApi: !!window.acquireVsCodeApi,
        graphSvg: !!document.querySelector('#commitGraph svg'),
        svgPaths: document.querySelectorAll('#commitGraph svg path').length,
        commitRowsCount: document.querySelectorAll('#commitTable .commitRow, #commitTable > div > div').length,
        dropdownRepos: document.querySelector('#repoDropdown') ? document.querySelector('#repoDropdown').innerHTML.length : -1,
        dropdownBranches: document.querySelector('#branchDropdown') ? document.querySelector('#branchDropdown').innerHTML.length : -1,
        welcomeHidden: document.getElementById('welcome-overlay')?.hidden,
        footer: document.getElementById('footer')?.innerHTML.length,
        bootPayload: !!window.__ggPayload,
      });
    } catch (e) { return 'ERR:' + e.message; }
  })()`;
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  console.log('STATE:', r.result?.result?.value ?? JSON.stringify(r.result));

  const expr2 = `(() => {
    const rows = document.querySelectorAll('#commitTable .commitRow').length;
    const anyTableKids = document.getElementById('commitTable') ? document.getElementById('commitTable').children.length : -1;
    const graphKids = document.getElementById('commitGraph') ? document.getElementById('commitGraph').children.length : -1;
    return JSON.stringify({ rows, anyTableKids, graphKids, tableHTML: (document.getElementById('commitTable')||{}).innerHTML?.slice(0,300) });
  })()`;
  const r2 = await send('Runtime.evaluate', { expression: expr2, returnByValue: true });
  console.log('DETAIL:', r2.result?.result?.value ?? JSON.stringify(r2.result));

  console.log('EVENTS:', JSON.stringify(events.slice(0, 20), null, 1).slice(0, 4000));

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot.result?.data) {
    fs.writeFileSync('C:/Users/pc/Desktop/GitFloat/tmp-m1-screenshot.png', Buffer.from(shot.result.data, 'base64'));
    console.log('screenshot saved');
  } else {
    console.log('screenshot failed', JSON.stringify(shot).slice(0, 300));
  }
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
