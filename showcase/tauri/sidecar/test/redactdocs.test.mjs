// I3: what is typed or pasted never reaches the activity log or Task History; only its length does.
import assert from 'node:assert/strict';
import { redactArgs } from '../safety.mjs';
const essay = 'My private essay about my family.';
assert.deepEqual(redactArgs('write_in_docs', { text: essay, doc_url: 'https://docs.google.com/document/d/1/edit' }), { text: `[${essay.length} chars]`, doc_url: 'https://docs.google.com/document/d/1/edit' });
assert.deepEqual(redactArgs('type_in_window', { app: 'Notes', field: 'Body', text: essay }), { app: 'Notes', field: 'Body', text: `[${essay.length} chars]` });
assert.ok(!JSON.stringify(redactArgs('write_in_docs', { text: essay })).includes('family'));
assert.ok(!JSON.stringify(redactArgs('act_in_app', { target: 'Notes', steps: [{ do: 'paste', text: essay }] })).includes('family'));
console.log('redactdocs ok');
