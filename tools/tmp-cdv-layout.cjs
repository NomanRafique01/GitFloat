const EXPR = `JSON.stringify((()=>{
  const cdv=document.getElementById('cdv');
  if(!cdv) return 'no cdv';
  const kids=[...cdv.children].map(e=>({cls:e.className,id:e.id,w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height}));
  const ft=cdv.querySelector('.fileTree')||cdv.querySelector('ul');
  return {kids, ft: ft?{cls:ft.className,w:ft.getBoundingClientRect().width,h:ft.getBoundingClientRect().height,display:getComputedStyle(ft).display}:null, cdvW:cdv.getBoundingClientRect().width, cdvDisplay:getComputedStyle(cdv).display};
})())`;

async function main() {
  const l = await (await fetch('http://127.0.0.1:9222/json')).json();
  const ws = new WebSocket(l.find((t) => t.type === 'page').webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const send = (m, pr) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: pr })); });
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  await new Promise((r) => ws.addEventListener('open', r));
  await send('Runtime.enable');
  await send('Runtime.evaluate', { expression: `document.querySelectorAll("tr.commit")[3].dispatchEvent(new MouseEvent("click",{bubbles:true}))` });
  await new Promise((r) => setTimeout(r, 2000));
  const r = await send('Runtime.evaluate', { expression: EXPR, returnByValue: true });
  console.log(r.result?.result?.value ?? JSON.stringify(r).slice(0, 500));
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
