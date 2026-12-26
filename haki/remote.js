// Calls Haki's own voice cloning server (haki-server/). Used by the page and by worker.js.
async function hakiCall(server, name, data) {
  const base = server + '/gradio_api/call/' + name, bad = why => Object.assign(new Error('server: ' + why), { code: 'server' });
  const r = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data }) });
  if (!r.ok) throw bad(r.status);
  const s = await fetch(base + '/' + (await r.json()).event_id);
  if (!s.ok) throw bad(s.status);
  // The answer is a stream of events that ends with "complete" or "error".
  const end = (await s.text()).split(/\n\n+/).map(e => /^event: (\w+)\ndata: (.*)$/s.exec(e.trim())).filter(Boolean).pop();
  if (!end || end[1] !== 'complete') throw bad('no answer');
  const out = JSON.parse(end[2])[0];
  if (out.error) throw Object.assign(new Error('server: ' + out.error), { code: out.error });
  return out;
}
