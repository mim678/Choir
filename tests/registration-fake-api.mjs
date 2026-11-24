// Guarded, disposable HTTP integration transport; never copied to the app image.
import https from 'node:https';
import {readFileSync, appendFileSync} from 'node:fs';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
const dir = process.env.DATA_DIR;
if (process.env.TELEGRAM_BOT_TOKEN !== 'test-registration-token' ||
    !path.basename(dir || '').startsWith('choir-registration-test-')) throw Error('Disposable test runtime required');
https.request = function(options, callback) {
  assertTarget(options);
  const req = new EventEmitter();
  req.destroy = () => req.emit('close');
  req.end = body => {
    const state = JSON.parse(readFileSync(path.join(dir, 'transport.json'), 'utf8'));
    const payload = {method: options.path.split('/').at(-1), ...JSON.parse(body)};
    appendFileSync(path.join(dir, 'attempts.jsonl'), JSON.stringify(payload) + '\n');
    if (state.hold) return; // A stalled Telegram request must not delay signup.
    const response = new PassThrough();
    response.statusCode = state.fail || 200;
    queueMicrotask(() => {
      callback(response);
      response.end(JSON.stringify(state.fail
        ? {ok: false, error_code: state.fail, parameters: {retry_after: state.retryAfter}}
        : {ok: true, result: {message_id: 1756}}));
      req.emit('close');
    });
  };
  return req;
};
function assertTarget(options) {
  if (options.hostname !== 'api.telegram.org') throw Error('Unexpected outbound HTTPS in disposable test');
}
