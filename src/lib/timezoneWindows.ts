export interface TimezoneWindowInfo {
  ianaZone: string;
  tzAbbr: string;
  localTimeStr: string;
  localHour24: number;
  windowStartHour: number;
  windowEndHour: number;
  windowRangeLabel: string;
  isWithinWindow: boolean;
  windowStatusLabel: string;
  minutesUntilWindow: number;
}

const TZ_MAP: Record<string, { iana: string; abbr: string }> = {
  EST: { iana: 'America/New_York', abbr: 'EST' },
  EDT: { iana: 'America/New_York', abbr: 'EDT' },
  ET: { iana: 'America/New_York', abbr: 'ET' },
  CST: { iana: 'America/Chicago', abbr: 'CST' },
  CDT: { iana: 'America/Chicago', abbr: 'CDT' },
  CT: { iana: 'America/Chicago', abbr: 'CT' },
  MST: { iana: 'America/Denver', abbr: 'MST' },
  MDT: { iana: 'America/Denver', abbr: 'MDT' },
  MT: { iana: 'America/Denver', abbr: 'MT' },
  PST: { iana: 'America/Los_Angeles', abbr: 'PST' },
  PDT: { iana: 'America/Los_Angeles', abbr: 'PDT' },
  PT: { iana: 'America/Los_Angeles', abbr: 'PT' },
  GMT: { iana: 'Europe/London', abbr: 'GMT' },
  BST: { iana: 'Europe/London', abbr: 'BST' },
  UK: { iana: 'Europe/London', abbr: 'GMT' },
  CET: { iana: 'Europe/Paris', abbr: 'CET' },
  CEST: { iana: 'Europe/Paris', abbr: 'CEST' },
  TRT: { iana: 'Europe/Istanbul', abbr: 'TRT' },
  IST: { iana: 'Asia/Kolkata', abbr: 'IST' },
  AEST: { iana: 'Australia/Sydney', abbr: 'AEST' },
  AEDT: { iana: 'Australia/Sydney', abbr: 'AEDT' },
  JST: { iana: 'Asia/Tokyo', abbr: 'JST' },
  SGT: { iana: 'Asia/Singapore', abbr: 'SGT' },
  UTC: { iana: 'UTC', abbr: 'UTC' },
};

function parseHourToken(token: string): number | null {
  const match = token.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!match) return null;
  let h = parseInt(match[1], 10);
  const meridiem = match[3];
  if (meridiem === 'pm' && h < 12) h += 12;
  if (meridiem === 'am' && h === 12) h = 0;
  if (h < 0 || h > 23) return null;
  return h;
}

export function evaluateTimezoneWindow(timezoneRaw: string = 'EST', referenceDate: Date = new Date()): TimezoneWindowInfo {
  const upper = (timezoneRaw || 'EST').toUpperCase();
  let matched = TZ_MAP.EST;

  for (const [key, val] of Object.entries(TZ_MAP)) {
    const regex = new RegExp(`\\b${key}\\b`);
    if (regex.test(upper)) {
      matched = val;
      break;
    }
  }

  // Parse window like "10am-2pm" or "11am-3pm", default 10am-2pm
  let windowStartHour = 10;
  let windowEndHour = 14;
  const rangeMatch = timezoneRaw.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s*[-–to]+\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm))/i);
  if (rangeMatch) {
    const parsedStart = parseHourToken(rangeMatch[1]);
    const parsedEnd = parseHourToken(rangeMatch[2]);
    if (parsedStart !== null && parsedEnd !== null && parsedEnd > parsedStart) {
      windowStartHour = parsedStart;
      windowEndHour = parsedEnd;
    }
  }

  let localTimeStr = '';
  let localHour24 = 12;
  let localMinute = 0;

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: matched.iana,
      hour: 'numeric',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(referenceDate);

    const hourPart = parts.find((p) => p.type === 'hour')?.value ?? '12';
    const minPart = parts.find((p) => p.type === 'minute')?.value ?? '00';
    localHour24 = parseInt(hourPart, 10) % 24;
    localMinute = parseInt(minPart, 10);

    localTimeStr = new Intl.DateTimeFormat('en-US', {
      timeZone: matched.iana,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(referenceDate);
  } catch {
    localTimeStr = referenceDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    localHour24 = referenceDate.getHours();
    localMinute = referenceDate.getMinutes();
  }

  const isWithinWindow = localHour24 >= windowStartHour && localHour24 < windowEndHour;

  const formatHour = (h: number) => {
    const period = h >= 12 ? 'pm' : 'am';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}${period}`;
  };

  const windowRangeLabel = `${formatHour(windowStartHour)}–${formatHour(windowEndHour)}`;

  let minutesUntilWindow = 0;
  if (!isWithinWindow) {
    const currentTotalMinutes = localHour24 * 60 + localMinute;
    const startTotalMinutes = windowStartHour * 60;
    if (currentTotalMinutes < startTotalMinutes) {
      minutesUntilWindow = startTotalMinutes - currentTotalMinutes;
    } else {
      minutesUntilWindow = 24 * 60 - currentTotalMinutes + startTotalMinutes;
    }
  }

  const hoursLeft = Math.floor(minutesUntilWindow / 60);
  const minsLeft = minutesUntilWindow % 60;

  const windowStatusLabel = isWithinWindow
    ? `In Window (${windowRangeLabel} ${matched.abbr})`
    : `Next Window in ${hoursLeft}h ${minsLeft}m (${formatHour(windowStartHour)} ${matched.abbr})`;

  return {
    ianaZone: matched.iana,
    tzAbbr: matched.abbr,
    localTimeStr,
    localHour24,
    windowStartHour,
    windowEndHour,
    windowRangeLabel,
    isWithinWindow,
    windowStatusLabel,
    minutesUntilWindow,
  };
}
