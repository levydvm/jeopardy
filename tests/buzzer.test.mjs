/**
 * Run with: node tests/buzzer.test.mjs
 */
import assert from 'node:assert/strict';
import { iceServersFromLocation } from '../js/config.js';
import { normalizeTimers, timerOn } from '../js/timers.js';
import {
  allowsTeamBuzz,
  freshBuzz,
  isEarlyLocked,
  markIncorrect,
  noteEarlyBuzz,
  openBuzzWindow,
  phoneStatus,
  receiveBuzz,
  startAnswerClock,
  tickBuzz,
  acceptBuzzToggle,
} from '../js/buzzer.js';

const timers = normalizeTimers(null);
assert.equal(timers.buzzSeconds, 5);
assert.equal(timers.answerSeconds, 5);
assert.equal(timers.dailyDoubleSeconds, 15);
assert.equal(timers.earlyLockoutSeconds, 0.25);
assert.equal(timers.finalSeconds, 30);
assert.equal(timers.buzzEnabled, true);
assert.equal(timers.answerEnabled, true);
assert.equal(timers.finalEnabled, true);
assert.equal(timers.soundEnabled, false);
assert.equal(timers.themeShow, false);
assert.equal(timers.showCountdown, true);
assert.equal(timerOn(timers, 'buzzEnabled'), true);
assert.equal(timerOn({ ...timers, buzzEnabled: false }, 'buzzEnabled'), false);
assert.equal(timerOn({ ...timers, enabled: false }, 'answerEnabled'), false);
const quiet = openBuzzWindow(freshBuzz(), { ...timers, buzzEnabled: false }, 0, 2);
assert.equal(quiet.phase, 'window');
assert.equal(quiet.deadline, 0);
const noAnswer = startAnswerClock({ ...quiet, phase: 'answering', winner: 0 }, { ...timers, answerEnabled: false }, 0);
assert.equal(noAnswer.deadline, 0);
assert.equal(timers.autoMarkOnTimeout, false);
assert.equal(normalizeTimers({}).earlyLockoutSeconds, 0.25);
assert.equal(normalizeTimers({ earlyLockoutSeconds: 0 }).earlyLockoutSeconds, 0);
assert.equal(normalizeTimers({ earlyLockoutSeconds: 9 }).earlyLockoutSeconds, 0.25);
assert.equal(normalizeTimers({ buzzSeconds: 0 }).buzzSeconds, 5);

const off = normalizeTimers({ earlyLockoutSeconds: 0 });
let buzz = noteEarlyBuzz(freshBuzz(), 0, off, 1000);
assert.equal(isEarlyLocked(buzz, 0, 1000), false);

buzz = noteEarlyBuzz(freshBuzz(), 0, timers, 1000);
assert.equal(isEarlyLocked(buzz, 0, 1200), true);
assert.equal(isEarlyLocked(buzz, 0, 1250), false);
buzz = noteEarlyBuzz(buzz, 0, timers, 1100);
assert.equal(isEarlyLocked(buzz, 0, 1300), true, 'another early press restarts the lockout');

buzz = openBuzzWindow(buzz, timers, 1100, 2);
const blocked = receiveBuzz(buzz, 0, 1200);
assert.equal(blocked.accepted, false);
assert.equal(blocked.reason, 'early');
assert.equal(blocked.buzz.phase, 'window');
assert.equal(blocked.buzz.winner, null);
const other = receiveBuzz(buzz, 1, 1200);
assert.equal(other.accepted, true);
assert.equal(other.buzz.winner, 1);

const after = receiveBuzz(buzz, 0, 1400);
assert.equal(after.accepted, true);
assert.equal(after.buzz.winner, 0);

let answering = startAnswerClock(after.buzz, timers, 1400);
const waiting = tickBuzz(answering, timers, 5000, 2);
assert.equal(waiting.event, null);
const expired = tickBuzz(answering, timers, 1400 + 5000, 2);
assert.equal(expired.event.type, 'time-up');
assert.equal(expired.event.teamIndex, 0);
assert.equal(expired.buzz.phase, 'window');
assert.ok(expired.buzz.lockedOut.includes(0));
assert.equal(receiveBuzz(expired.buzz, 0, 7000).reason, 'locked-out');
assert.equal(receiveBuzz(expired.buzz, 1, 7000).accepted, true);

const auto = tickBuzz(answering, normalizeTimers({ autoMarkOnTimeout: true }), 1400 + 5000, 2);
assert.equal(auto.event.type, 'auto-incorrect');

const windowOnly = openBuzzWindow(freshBuzz(), timers, 0, 2);
const nobody = tickBuzz(windowOnly, timers, 5000, 2);
assert.equal(nobody.event.type, 'buzz-expired');
assert.equal(nobody.buzz.phase, 'closed');

const reopened = markIncorrect(after.buzz, 0, timers, 2000, 2);
assert.equal(reopened.phase, 'window');
assert.ok(reopened.lockedOut.includes(0));

const daily = {
  openClue: { categoryIndex: 0, rowIndex: 0, stage: 'clue' },
  categories: [{ clues: [{ dailyDouble: true }] }],
};
assert.equal(allowsTeamBuzz(daily), false);
const normal = {
  openClue: { categoryIndex: 0, rowIndex: 0, stage: 'clue' },
  categories: [{ clues: [{ dailyDouble: false }] }],
};
assert.equal(allowsTeamBuzz(normal), true);

const closedBuzz = { ...freshBuzz(), phase: 'closed' };
assert.equal(phoneStatus(closedBuzz, 1, true, false), 'closed');
const won = { ...freshBuzz(), phase: 'closed', winner: 0 };
assert.equal(phoneStatus(won, 0, true, false), 'you');
assert.equal(phoneStatus(won, 1, true, false), 'closed');

const defaults = iceServersFromLocation('');
assert.equal(defaults[0].urls, 'stun:stun.l.google.com:19302');
assert.ok(defaults[1].urls.includes('turn:openrelay.metered.ca:443?transport=tcp'));
assert.equal(defaults[1].username, 'openrelayproject');
const custom = iceServersFromLocation('?turn=turn:example:443&tu=user&tp=pass');
assert.deepEqual(custom[1], { urls: ['turn:example:443'], username: 'user', credential: 'pass' });
assert.equal(custom[0].urls, 'stun:stun.l.google.com:19302');

const blockedToggle = acceptBuzzToggle(1000, 1200);
assert.equal(blockedToggle.accept, false);
const allowedToggle = acceptBuzzToggle(blockedToggle.at, 1000 + 700);
assert.equal(allowedToggle.accept, true);

let windowBuzz = openBuzzWindow(freshBuzz(), timers, 1000, 2);
let stepped = tickBuzz(windowBuzz, timers, 1200, 2);
assert.equal(stepped.event, null);
assert.equal(stepped.buzz.phase, 'window');
stepped = tickBuzz(stepped.buzz, timers, 1000 + 5000, 2);
assert.equal(stepped.event.type, 'buzz-expired');
assert.equal(stepped.buzz.phase, 'closed');
stepped = tickBuzz(stepped.buzz, timers, 1000 + 5200, 2);
assert.equal(stepped.event, null);
assert.equal(stepped.buzz.phase, 'closed');

const wonBuzz = receiveBuzz(openBuzzWindow(freshBuzz(), timers, 0, 2), 0, 100);
const answeringBuzz = startAnswerClock(wonBuzz.buzz, timers, 100);
let afterAnswer = tickBuzz(answeringBuzz, timers, 100 + 5000, 2);
assert.equal(afterAnswer.event.type, 'time-up');
assert.equal(afterAnswer.buzz.phase, 'window');
assert.ok(afterAnswer.buzz.lockedOut.includes(0));
afterAnswer = tickBuzz(afterAnswer.buzz, timers, 100 + 5200, 2);
assert.equal(afterAnswer.event, null);
assert.equal(afterAnswer.buzz.phase, 'window');

console.log('buzzer tests passed');
