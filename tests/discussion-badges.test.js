import test from 'node:test';
import assert from 'node:assert/strict';
import { readKey, unreadBoatIds, initializeLocalReads } from '../public/js/discussion-badges.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
test('count only boats with new colleague messages', () => {
  const entries=[{id:1,latest_id:20,latest_other_id:18},{id:2,latest_id:31,latest_other_id:31},{id:3,latest_id:50,latest_other_id:null}];
  const reads=new Map([[readKey(7,1),'18'],[readKey(7,2),'25']]);
  assert.deepEqual([...unreadBoatIds(entries,7,key=>reads.get(key))],[2]);
  reads.set(readKey(7,2),'31');
  assert.equal(unreadBoatIds(entries,7,key=>reads.get(key)).size,0);
});
test('first initialization excludes earlier messages without overwriting read status', () => {
  const map=new Map([[readKey(7,1),'7']]);
  const storage={getItem:k=>map.has(k)?map.get(k):null,setItem:(k,v)=>map.set(k,v)};
  initializeLocalReads([{id:1,latest_id:20},{id:2,latest_id:30}],7,storage);
  assert.equal(map.get(readKey(7,1)),'7');
  assert.equal(map.get(readKey(7,2)),'30');
  initializeLocalReads([{id:2,latest_id:40}],7,storage);
  assert.equal(map.get(readKey(7,2)),'30');
});
test('internal badges without Web Push and without a notification center', () => {
  const file=p=>readFileSync(join(process.cwd(),p),'utf8');
  const html=file('public/index.html'),app=file('public/js/app.js'),sw=file('public/sw.js'),server=file('src/app.js'),chat=file('src/routes/chat.routes.js');
  for(const id of ['btn-discussions','discussion-count','fleet-discussion-count','btn-admin','admin-pending-count'])
    assert.ok(html.includes('id="'+id+'"'));
  assert.doesNotMatch(html,/modal-notifications|btn-notifications|notifications-push-enable/);
  assert.doesNotMatch(sw,/addEventListener\('push'|showNotification|pushsubscriptionchange/);
  assert.doesNotMatch(server,/\/api\/notifications/);
  assert.match(chat,/latest_other_id/);
  assert.match(app,/setDiscussionBadgeUser\(u\)/);
});
