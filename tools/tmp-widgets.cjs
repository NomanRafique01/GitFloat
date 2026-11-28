const fs = require('fs');

async function main() {
  const l = await (await fetch('http://127.0.0.1:9222/json')).json();
  const ws = new WebSocket(l.find((t) => t.type === 'page').webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const evts = [];
  const send = (m, pr) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: pr })); });
  const ev = (expression) => send('Runtime.evaluate', { expression, returnByValue: true }).then((r) => r.result?.result?.value);
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') evts.push('EXC ' + String(m.params.exceptionDetails.exception?.description || m.params.text).slice(0, 400));
  });
  await new Promise((r) => ws.addEventListener('open', r));
  await send('Runtime.enable');

  // 1. CDV screenshot (row 3 clicked by caller earlier; click again fresh)
  await ev(`document.querySelectorAll("tr.commit")[3].dispatchEvent(new MouseEvent("click",{bubbles:true}))`);
  await new Promise((r) => setTimeout(r, 2000));
  let s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:/Users/pc/Desktop/GitFloat/tmp-cdv-fixed.png', Buffer.from(s.result.data, 'base64'));
  console.log('cdv shot saved');

  // close CDV
  await ev(`document.querySelectorAll("tr.commit")[3].dispatchEvent(new MouseEvent("click",{bubbles:true}))`);
  await new Promise((r) => setTimeout(r, 500));

  // 2. Settings widget
  await ev(`document.getElementById("settingsBtn").dispatchEvent(new MouseEvent("click",{bubbles:true}))`);
  await new Promise((r) => setTimeout(r, 1200));
  console.log('settings open:', await ev(`!!document.querySelector("#settingsWidget .sliding-announcement, #settingsWidget.visible") || !!document.getElementById("settingsWidget")`));
  console.log('settings html len:', await ev(`(document.getElementById("settingsWidget")||{innerHTML:''}).innerHTML.length`));
  s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:/Users/pc/Desktop/GitFloat/tmp-settings.png', Buffer.from(s.result.data, 'base64'));
  await ev(`document.getElementById("settingsBtn").dispatchEvent(new MouseEvent("click",{bubbles:true}))`);
  await new Promise((r) => setTimeout(r, 400));

  // 3. Find widget
  await ev(`document.getElementById("findBtn").dispatchEvent(new MouseEvent("click",{bubbles:true}))`);
  await new Promise((r) => setTimeout(r, 800));
  console.log('find input:', await ev(`!!document.querySelector("#findWidget input")`));
  await ev(`var i=document.querySelector("#findWidget input"); if(i){i.value="refactor(renderer)"; i.dispatchEvent(new Event("input",{bubbles:true}))}`);
  await new Promise((r) => setTimeout(r, 800));
  console.log('find matches:', await ev(`(document.querySelector("#findWidget .resultsCount")||{}).textContent`));
  s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:/Users/pc/Desktop/GitFloat/tmp-find.png', Buffer.from(s.result.data, 'base64'));

  // 4. Context menu on a commit row (right click)
  await ev(`document.querySelectorAll("tr.commit")[1].dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,clientX:300,clientY:250}))`);
  await new Promise((r) => setTimeout(r, 800));
  console.log('contextMenu items:', await ev(`document.querySelectorAll("#contextMenu ul li").length`));
  s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:/Users/pc/Desktop/GitFloat/tmp-ctx.png', Buffer.from(s.result.data, 'base64'));

  console.log(evts.join('\n') || '(no exceptions)');
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
