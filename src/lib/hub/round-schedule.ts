export type Leg = {miles: number; minutes: number};
export type Clock = {
  day: number;
  minute: number;
  start: number;
  departure: number;
  drive: number;
  driveSinceBreak: number;
  work: number;
  workSinceBreak: number;
  weekDrive: number;
  weekWork: number;
  nights: number;
};
export type Stop = {day: number; minute: number; label: string; duration?: number; until?: {day: number; minute: number}};
export type Rules = {days: number; nights: number; sunday: boolean; startWeekday: number; arrival: number; opening: number; closing: number; service: number; utcOffsets?: number[]};
type ServiceWindow = {day: number; earliest?: number; latest?: number};

const dayMinutes = 24 * 60;
const dailyRest = 11 * 60;
const drivingBreak = 45;
const dailyDriving = 9 * 60;
const drivingBeforeBreak = 4 * 60 + 30;
const workBeforeBreak = 6 * 60;
const weeklyDriving = 56 * 60;
const weeklyWork = 60 * 60;

export const initialClock = (minute: number): Clock => ({
  day: 0, minute, start: minute, departure: minute, drive: 0, driveSinceBreak: 0,
  work: 0, workSinceBreak: 0, weekDrive: 0, weekWork: 0, nights: 0,
});

export function scheduleStep(
  clock: Clock,
  leg: Leg,
  rules: Rules,
  service: boolean,
  label: string,
  window?: ServiceWindow,
  tripLabel = 'Körning',
): {clock: Clock; stops: Stop[]} | null {
  const c = {...clock};
  const stops: Stop[] = [];
  if (!Number.isFinite(leg.minutes) || leg.minutes < 0 || !Number.isFinite(leg.miles) || leg.miles < 0) return null;

  const dayStart = (day: number) => day * dayMinutes - (rules.utcOffsets?.[day] ?? 0);
  // Without a driver's history the round is bounded as if weekly rest ended at departure.
  const weeklyRestDue = dayStart(0) + c.departure + 6 * dayMinutes;
  const weekday = (day: number) => (rules.startWeekday + day) % 7;
  const week = (day: number) => Math.floor((day + (rules.startWeekday + 6) % 7) / 7);
  const serviceDay = (day: number) => weekday(day) >= 1 && weekday(day) <= 5;
  const dutyEnd = () => Math.min(dayMinutes, c.start + dayMinutes - dailyRest, weeklyRestDue - dayStart(c.day));
  const workRemaining = () => Math.min(
    c.start < 5 * 60 ? 10 * 60 - c.work : Infinity,
    weeklyWork - c.weekWork,
  );
  const log = (label: string, duration?: number) => stops.push({day: c.day, minute: c.minute, label, duration});

  function overnight(nextServiceAt?: number) {
    const restStart = dayStart(c.day) + c.minute;
    let nextDay = nextServiceAt === undefined ? c.day + 1 : window?.day ?? c.day + 1;
    let resume: number;
    while (true) {
      if (nextDay <= c.day || nextDay >= rules.days || c.nights + nextDay - c.day > rules.nights) return false;
      if (window && nextDay > window.day) return false;
      const clockChanges = rules.utcOffsets?.[nextDay] !== rules.utcOffsets?.[nextDay - 1];
      const firstDuty = Math.max(nextServiceAt ?? c.departure, clockChanges ? 5 * 60 : 0);
      resume = Math.max(dayStart(nextDay) + firstDuty, restStart + dailyRest);
      if (resume >= weeklyRestDue) return false;
      const availableDay = nextServiceAt === undefined ? rules.sunday || weekday(nextDay) !== 0 : serviceDay(nextDay);
      if (availableDay && resume < dayStart(nextDay) + dayMinutes) break;
      nextDay++;
    }
    const resumeMinute = resume - dayStart(nextDay);
    stops.push({day: c.day, minute: c.minute, label: 'Dygnsvila', duration: resume - restStart,
      until: {day: nextDay, minute: resumeMinute}});
    if (week(nextDay) !== week(c.day)) {
      c.weekDrive = 0;
      c.weekWork = 0;
    }
    c.nights += nextDay - c.day;
    c.day = nextDay;
    c.start = c.minute = resumeMinute;
    c.drive = c.driveSinceBreak = c.work = c.workSinceBreak = 0;
    return true;
  }

  function takeBreak(nextWork: number) {
    if (c.minute + drivingBreak + nextWork > dutyEnd()) return false;
    log('Rast', drivingBreak);
    c.minute += drivingBreak;
    c.driveSinceBreak = c.workSinceBreak = 0;
    return true;
  }

  function addWork(minutes: number, label: string) {
    log(label, minutes);
    c.minute += minutes;
    c.work += minutes;
    c.workSinceBreak += minutes;
    c.weekWork += minutes;
  }

  let remaining = Math.ceil(leg.minutes);
  while (remaining > 0) {
    if ((!rules.sunday && weekday(c.day) === 0) || c.drive === dailyDriving ||
        c.weekDrive === weeklyDriving || workRemaining() <= 0 || c.minute >= dutyEnd()) {
      if (!overnight()) return null;
      continue;
    }
    if (c.driveSinceBreak === drivingBeforeBreak || c.workSinceBreak === workBeforeBreak) {
      if (!takeBreak(1) && !overnight()) return null;
      continue;
    }
    const step = Math.min(remaining, dailyDriving - c.drive, weeklyDriving - c.weekDrive,
      drivingBeforeBreak - c.driveSinceBreak, workBeforeBreak - c.workSinceBreak, workRemaining(), dutyEnd() - c.minute);
    addWork(step, tripLabel);
    c.drive += step;
    c.driveSinceBreak += step;
    c.weekDrive += step;
    remaining -= step;
  }

  if (!service) {
    log(label);
    return {clock: c, stops};
  }

  const earliest = Math.max(rules.opening, window?.earliest ?? 0);
  const latest = Math.min(rules.arrival, rules.closing - rules.service, (window?.latest ?? dayMinutes) - rules.service);
  if (earliest > latest) return null;
  while (true) {
    if (window && c.day > window.day) return null;
    const workingToday = serviceDay(c.day) && (!window || c.day === window.day);
    if (!workingToday || Math.max(c.minute, earliest) > latest ||
        Math.max(c.minute, earliest) + rules.service > dutyEnd()) {
      if (!overnight(earliest)) return null;
      continue;
    }

    const wait = Math.max(0, earliest - c.minute);
    const breakNeeded = c.driveSinceBreak === drivingBeforeBreak || c.workSinceBreak + wait + rules.service > workBeforeBreak;
    if (breakNeeded) {
      // Use a known opening window for a planned break when possible.
      const waitBeforeBreak = c.driveSinceBreak === drivingBeforeBreak ? 0
        : Math.min(Math.max(0, wait - drivingBreak), workBeforeBreak - c.workSinceBreak);
      if (Math.max(earliest, c.minute + waitBeforeBreak + drivingBreak) > latest ||
          waitBeforeBreak + rules.service > workRemaining() ||
          c.minute + waitBeforeBreak + drivingBreak + rules.service > dutyEnd()) {
        if (!overnight(earliest)) return null;
      } else {
        if (waitBeforeBreak) addWork(waitBeforeBreak, 'Väntan till öppning');
        takeBreak(rules.service);
      }
      continue;
    }
    if (wait + rules.service > workRemaining()) {
      if (!overnight(earliest)) return null;
      continue;
    }
    if (wait) addWork(wait, 'Väntan till öppning');
    addWork(rules.service, label);
    return {clock: c, stops};
  }
}
