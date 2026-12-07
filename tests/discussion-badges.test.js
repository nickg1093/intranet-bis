import test from 'node:test';
import assert from 'node:assert/strict';
import { unreadBoatIds } from '../public/js/discussion-badges.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
test('count only boats with new colleague messages', () => {
  const entries=[{id:1,latest_id:20,latest_other_id:18,last_read_id:18},{id:2,latest_id:31,latest_other_id:31,last_read_id:25},{id:3,latest_id:50,latest_other_id:null}];
  assert.deepEqual([...unreadBoatIds(entries)],[2]);
  entries[1].last_read_id=31;
  assert.equal(unreadBoatIds(entries).size,0);
});
test('single internal notification center without Web Push', () => {
  const file=p=>readFileSync(join(process.cwd(),p),'utf8');
  const html=file('public/index.html'),app=file('public/js/app.js'),sw=file('public/sw.js'),server=file('src/app.js'),chat=file('src/routes/chat.routes.js');
  for(const id of ['home-discussion-unread','fleet-discussion-count','btn-admin','admin-pending-count'])
    assert.ok(html.includes('id="'+id+'"'));
  assert.doesNotMatch(html,/id="(?:btn-discussions|discussion-count)"/);
  assert.match(html,/id="modal-notifications"/);assert.match(html,/id="btn-notifications"/);assert.doesNotMatch(html,/notifications-push-enable/);
  assert.doesNotMatch(sw,/addEventListener\('push'|showNotification|pushsubscriptionchange/);
  assert.match(server,/\/api\/notifications/);
  const summary=file('src/services/discussion-notification-summary.js');
  assert.match(chat,/discussionNotificationSummary\(req.user.id\)/);assert.match(summary,/return discussionProjection\(id\)/);assert.match(file('src/services/discussion-authorization.js'),/latest_other_id/);
  assert.match(file('src/services/notifications.service.js'),/discussionNotificationSummary\(id\)/);
  assert.match(app,/setDiscussionBadgeUser\(u\)/);
});
