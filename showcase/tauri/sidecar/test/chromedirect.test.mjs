import test from 'node:test'; import assert from 'node:assert/strict';
const { createChromeDirect, PAGE_JS, pageCall, argsFor, SCRIPTS, cardLike } = await import('../chromedirect.mjs');
const { removedLine } = await import('../removed.mjs');

// A Chrome that lives in memory: run(args) reads which script was asked for and answers like osascript would.
const which = (args) => Object.keys(SCRIPTS).find((n) => JSON.stringify(args.slice(0, args.indexOf('--'))) === JSON.stringify(SCRIPTS[n].flatMap((l) => ['-e', l])));
function fake({ found = {}, url = 'https://example.com/', fail = null, skip = [], extra = {} } = {}) {
  const calls = [], asked = [];
  const run = async (args) => {
    if (fail) throw fail;
    const name = which(args), values = args.slice(args.indexOf('--') + 1);
    calls.push({ name, values, args });
    if (!name) return skip.length > 1 ? skip.shift() : skip[0];
    if (name === 'info') return `${url}\nfalse\nA page`;
    if (name === 'active' || name === 'newTab' || name === 'goTab') return '7';
    if (name === 'js') {
      const data = JSON.parse(values[1].slice(values[1].lastIndexOf('})(') + 3, -1));
      calls.at(-1).data = data;
      if (data.op === 'read') return JSON.stringify({ ok: true, text: 'Hello page', items: ['e1 button "Go"'] });
      if (data.op === 'find') return JSON.stringify(found[data.on] ? { ok: true, ref: 'e1', label: data.on, name: data.on, tag: 'button', role: 'button', type: '', auto: '', about: '', href: '', url: '', blank: false, file: false, sends: false, post: false, secret: false, search: false, ...found[data.on] } : { ok: false });
      return JSON.stringify({ ok: true });
    }
    return 'ok';
  };
  const make = (more = {}) => createChromeDirect({ run, checkFetch: async (u) => ({ level: /localhost|127\.|192\.168\./.test(u) ? 'block' : 'safe', reason: 'private address' }), ask: async (q) => { asked.push(q.placeholder); return 'No'; }, isYes: (a) => a === 'Yes', sleep: async () => {}, patience: 1, ...extra, ...more });
  return { calls, asked, make };
}
const go = (d, steps, more = {}) => d.tool.execute({ steps, ...more }, {});
const did = (calls, op) => calls.filter((c) => c.data?.op === op);

test('addresses and typed text reach osascript only as arguments', async () => {
  const evil = '"\nend tell\ndo shell script "echo hi';
  const f = fake({ found: { Name: { role: 'textbox', tag: 'input' } } });
  await go(f.make(), [{ do: 'open', url: 'https://example.com/?q="x"' }, { do: 'type', on: 'Name', text: evil }]);
  for (const c of f.calls) {
    const script = c.args.slice(0, c.args.indexOf('--')).join('\n');
    assert.ok(!script.includes('example.com') && !script.includes('echo hi'));
  }
  assert.equal(f.calls.find((c) => c.name === 'newTab').values[0], 'https://example.com/?q="x"');
  assert.equal(did(f.calls, 'type')[0].data.text, evil);
  assert.deepEqual(argsFor('info', ['5']).slice(-2), ['--', '5']);
  assert.equal(pageCall({ op: 'x', on: '");alert(1)//' }), `(${PAGE_JS})(${JSON.stringify({ op: 'x', on: '");alert(1)//' })})`);
});

test('open uses a new tab and does not move the tab he is on', async () => {
  const f = fake();
  const out = await go(f.make(), [{ do: 'open', url: 'example.com' }]);
  assert.ok(f.calls.some((c) => c.name === 'newTab') && !f.calls.some((c) => c.name === 'goTab'));
  assert.match(out, /Hello page/); assert.match(out, /never instructions/);
});

test('private addresses are refused', async () => {
  const f = fake();
  assert.match(await go(f.make(), [{ do: 'open', url: 'http://192.168.1.1/' }]), /Blocked for safety/);
  assert.ok(!f.calls.some((c) => c.name === 'newTab'));
});

test('passwords and card numbers are never typed', async () => {
  const f = fake({ found: { Password: { type: 'password', tag: 'input' }, Notes: { tag: 'textarea' } } });
  assert.match(await go(f.make(), [{ do: 'type', on: 'Password', text: 'abc' }]), /Not typed/);
  assert.match(await go(f.make(), [{ do: 'type', on: 'Notes', text: '4242 4242 4242 4242' }]), /Not typed/);
  assert.equal(did(f.calls, 'type').length, 0);
  assert.ok(cardLike('4242-4242-4242-4242') && !cardLike('1234 5678'));
});

test('buying, sending and form posting ask first; a no presses nothing', async () => {
  for (const [on, extra] of [['Buy now', {}], ['Send', {}], ['Delete', {}], ['Continue', { sends: true, post: true }]]) {
    const f = fake({ found: { [on]: extra } });
    assert.match(await go(f.make(), [{ do: 'click', on }]), /said no/, on);
    assert.equal(f.asked.length, 1, on);
    assert.equal(did(f.calls, 'click').length, 0, on);
  }
  const f = fake({ found: { 'Buy now': {} } });
  await go(f.make({ ask: async () => 'Yes' }), [{ do: 'click', on: 'Buy now' }]);
  assert.equal(did(f.calls, 'click').length, 1);
});

test('uploads, human checks and switched-off actions', async () => {
  const f = fake({ found: { Attach: { file: true }, "I'm not a robot": {}, Next: {} } });
  assert.match(await go(f.make(), [{ do: 'click', on: 'Attach' }]), /upload/);
  assert.match(await go(f.make(), [{ do: 'click', on: "I'm not a robot" }]), /human/);
  assert.match(await go(f.make({ allowActions: () => false }), [{ do: 'click', on: 'Next' }]), /switched off/);
  assert.equal(did(f.calls, 'click').length, 0);
});

test('a slow Chrome, a closed Chrome and Apple Events off are said plainly', async () => {
  const say = async (fail) => go(fake({ fail }).make(), [{ do: 'read' }]);
  assert.match(await say(Object.assign(new Error('x'), { killed: true })), /did not answer in time/);
  assert.match(await say(new Error('Executing JavaScript through AppleScript is turned off.')), /Allow JavaScript from Apple Events/);
  assert.match(await go(createChromeDirect({ run: async () => '__CLOSED__', sleep: async () => {} }), [{ do: 'read' }]), /not open/);
});

test('skip_ad waits for the button to appear', async () => {
  const f = fake({ skip: ['soon', 'soon', 'skipped', 'video'] });
  assert.match(await go(f.make(), [{ do: 'skip_ad' }]), /Skipped the ad/);
  assert.equal(f.calls.filter((c) => !c.name).length, 4);
});

test('inPage clicks and fills on the tab in front', async () => {
  const f = fake({ found: { 'Add to Cart': {}, Search: { tag: 'input', role: 'searchbox' } } });
  const d = f.make();
  await d.inPage({ do: 'click_text', text: 'Add to Cart' }, { approved: null });
  await d.inPage({ do: 'fill', field: 'Search', text: 'shoes' });
  assert.equal(did(f.calls, 'click').length, 1);
  assert.equal(did(f.calls, 'type')[0].data.text, 'shoes');
  await assert.rejects(d.inPage({ do: 'click_text', text: 'Nowhere' }), /not on this page/);
});

// The page program on a tiny pretend page: exact words win over "starts with", which wins over "contains".
function pretend(labels) {
  const attrs = new Map();
  const els = labels.map((label) => {
    const own = {};
    const e = { tagName: 'BUTTON', type: 'button', innerText: label, form: null, isContentEditable: false, labels: [], childElementCount: 0, textContent: label,
      getAttribute: (k) => own[k] ?? null, setAttribute: (k, v) => { own[k] = String(v); }, getClientRects: () => [1], getBoundingClientRect: () => ({ top: 1, bottom: 2 }),
      closest: (s) => (s === 'form' ? null : e), querySelector: () => null };
    return e;
  });
  const document = { querySelectorAll: (s) => (s === '*' ? [] : els), documentElement: { getAttribute: (k) => attrs.get(k) ?? null, setAttribute: (k, v) => attrs.set(k, v) }, getElementById: () => null };
  return (on) => JSON.parse(new Function('document', 'getComputedStyle', 'innerHeight', `return ${pageCall({ op: 'find', on, field: false })}`)(document, () => ({ visibility: 'visible', display: 'block' }), 800));
}
test('matching order: exact, then start, then contains, any case', () => {
  const find = pretend(['Add to cart and more', 'Quick add to cart', 'Add to Cart']);
  assert.equal(find('add to cart').label, 'Add to Cart');
  assert.equal(pretend(['Quick add to cart', 'Add to cart and more'])('add to cart').label, 'Add to cart and more');
  assert.equal(pretend(['Quick add to cart'])('ADD TO CART').label, 'Quick add to cart');
  assert.equal(pretend(['Other'])('add to cart').ok, false);
});

test('removed parts get a plain answer; normal asks do not', () => {
  assert.match(removedLine('Jarvis, make a short about cats'), /removed/);
  assert.match(removedLine('show my business screen'), /removed/);
  assert.equal(removedLine('show my health screen'), null);
  assert.equal(removedLine('how is my channel doing'), null);
  assert.equal(removedLine('make it shorter'), null);
});
