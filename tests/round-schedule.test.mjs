import assert from 'node:assert/strict';
import {test} from 'node:test';
import {initialClock, scheduleStep} from '../src/lib/hub/round-schedule.ts';

const standard = {days: 5, nights: 4, sunday: false, startWeekday: 2, arrival: 930, opening: 420, closing: 960, service: 30};
const leg = minutes => ({miles: 0, minutes});

test('waiting and handling advance the work clock independently of driving', () => {
  const wait = scheduleStep(initialClock(360), leg(0), standard, true, 'Lasta terminalen');
  assert.equal(wait.clock.drive, 0);
  assert.equal(wait.clock.driveSinceBreak, 0);
  assert.equal(wait.clock.work, 90);
  assert.deepEqual(wait.stops.map(s => [s.label, s.minute, s.duration]), [
    ['Väntan till öppning', 360, 60], ['Lasta terminalen', 420, 30],
  ]);

  const drive = scheduleStep(wait.clock, leg(271), standard, false, 'Ankomst');
  assert.deepEqual(drive.stops.map(s => [s.label, s.duration]), [
    ['Körning', 270], ['Rast', 45], ['Körning', 1], ['Ankomst', undefined],
  ]);
  assert.equal(drive.clock.drive, 271);
  assert.equal(drive.clock.workSinceBreak, 1);
});

test('a late opening can include a separate break without increasing driving time', () => {
  const result = scheduleStep(initialClock(360), leg(0), standard, true, 'Lasta', {day: 0, earliest: 870});
  assert.equal(result.clock.drive, 0);
  assert.equal(result.clock.work, 495);
  assert.deepEqual(result.stops.map(s => [s.label, s.duration]), [
    ['Väntan till öppning', 360], ['Rast', 45], ['Väntan till öppning', 105], ['Lasta', 30],
  ]);
});

test('a future loading day has no phantom midnight start or premature cutoff', () => {
  const start = {...initialClock(360), minute: 732};
  const result = scheduleStep(start, leg(0), standard, true, 'Lasta', {day: 1});
  assert.equal(result.clock.start, 420);
  assert.deepEqual(result.stops.map(s => [s.label, s.day, s.minute, s.duration]), [
    ['Dygnsvila', 0, 732, 1128], ['Lasta', 1, 420, 30],
  ]);
  assert.equal(result.clock.work, 30);
});

test('four-day round can return on the last day with the required driving break', () => {
  // Estimate leg minutes from the reported timing to isolate the clock regression.
  let clock = initialClock(360);
  const overnight = [];
  for (const [day, positioning, loaded] of [[0, 0, 157], [1, 75, 269], [2, 0, 24], [2, 25, 90], [3, 101, 206]]) {
    const load = scheduleStep(clock, leg(positioning), standard, true, 'Lasta', {day});
    assert.ok(load);
    const unload = scheduleStep(load.clock, leg(loaded), standard, true, 'Lossa', {day});
    assert.ok(unload);
    overnight.push(...load.stops.filter(s => s.label === 'Dygnsvila'));
    clock = unload.clock;
  }
  assert.equal(overnight.length, 3);
  assert.ok(overnight.every(s => s.duration >= 660));
  const home = scheduleStep(clock, leg(68), standard, false, 'Ankomst depå');
  assert.deepEqual(home.stops.map(s => [s.label, s.day, s.minute, s.duration]), [
    ['Körning', 3, 686, 64], ['Rast', 3, 750, 45], ['Körning', 3, 795, 4], ['Ankomst depå', 3, 799, undefined],
  ]);
  assert.equal(home.clock.nights, 3);
});

test('overnight driving resumes at the planned departure time and only after 11 hours', () => {
  const clock = {...initialClock(360), minute: 1080, drive: 540};
  const result = scheduleStep(clock, leg(60), standard, false, 'Ankomst');
  assert.equal(result.stops[0].duration, 720);
  assert.equal(result.stops[1].day, 1);
  assert.equal(result.stops[1].minute, 360);
  assert.equal(scheduleStep(clock, leg(60), {...standard, nights: 0}, false, 'Ankomst'), null);

  const night = {...initialClock(60), minute: 700, work: 600, workSinceBreak: 300};
  const next = scheduleStep(night, leg(30), standard, false, 'Ankomst');
  assert.equal(next.stops[0].label, 'Dygnsvila');
});

test('daylight saving time uses elapsed rest time rather than clock-face difference', () => {
  const clock = {...initialClock(360), minute: 1140, drive: 540};
  const spring = {...standard, sunday: true, startWeekday: 6, utcOffsets: [60, 120, 120, 120, 120]};
  const result = scheduleStep(clock, leg(30), spring, false, 'Ankomst');
  assert.equal(result.stops[0].duration, 660);
  assert.deepEqual(result.stops[0].until, {day: 1, minute: 420});
});
