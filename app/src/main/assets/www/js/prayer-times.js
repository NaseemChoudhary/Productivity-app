/**
 * High-precision, 100% offline astronomical Prayer Times & Qibla calculator.
 * Uses USNO/Meeus solar position equations (declination + equation of time)
 * with iterative refinement per prayer, matching PrayTimes / Adhan accuracy.
 */

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

const sinD = (d) => Math.sin(d * D2R);
const cosD = (d) => Math.cos(d * D2R);
const tanD = (d) => Math.tan(d * D2R);
const arcsinD = (x) => Math.asin(Math.max(-1, Math.min(1, x))) * R2D;
const arccosD = (x) => Math.acos(Math.max(-1, Math.min(1, x))) * R2D;
const arctan2D = (y, x) => Math.atan2(y, x) * R2D;
const arccotD = (x) => Math.atan(1 / x) * R2D;

function fix(val, period) {
  let a = val - period * Math.floor(val / period);
  if (a < 0) a += period;
  return a;
}

const fixAngle = (a) => fix(a, 360);
const fixHour = (h) => fix(h, 24);

export const CALCULATION_METHODS = {
  karachi: {
    id: 'karachi',
    label: 'University of Islamic Sciences, Karachi',
    short: 'Karachi (India/PK)',
    fajr: 18,
    isha: 18
  },
  mwl: {
    id: 'mwl',
    label: 'Muslim World League (MWL)',
    short: 'MWL (Global)',
    fajr: 18,
    isha: 17
  },
  isna: {
    id: 'isna',
    label: 'Islamic Society of North America (ISNA)',
    short: 'ISNA (N. America)',
    fajr: 15,
    isha: 15
  },
  egypt: {
    id: 'egypt',
    label: 'Egyptian General Authority of Survey',
    short: 'Egypt',
    fajr: 19.5,
    isha: 17.5
  },
  makkah: {
    id: 'makkah',
    label: 'Umm al-Qura University, Makkah',
    short: 'Makkah (Umm al-Qura)',
    fajr: 18.5,
    ishaMin: 90
  },
  dubai: {
    id: 'dubai',
    label: 'Dubai / UAE',
    short: 'Dubai',
    fajr: 18.2,
    isha: 18.2
  },
  tehran: {
    id: 'tehran',
    label: 'Institute of Geophysics, Tehran',
    short: 'Tehran',
    fajr: 17.7,
    maghrib: 4.5,
    isha: 14
  }
};

export const OFFLINE_CITY_PRESETS = [
  { name: 'Mumbai, India', lat: 19.076, lng: 72.8777 },
  { name: 'Delhi, India', lat: 28.6139, lng: 77.209 },
  { name: 'Hyderabad, India', lat: 17.385, lng: 78.4867 },
  { name: 'Bengaluru, India', lat: 12.9716, lng: 77.5946 },
  { name: 'Kolkata, India', lat: 22.5726, lng: 88.3639 },
  { name: 'Chennai, India', lat: 13.0827, lng: 80.2707 },
  { name: 'Lucknow, India', lat: 26.8467, lng: 80.9462 },
  { name: 'Navi Mumbai, India', lat: 19.033, lng: 73.0297 },
  { name: 'Pune, India', lat: 18.5204, lng: 73.8567 },
  { name: 'Ahmedabad, India', lat: 23.0225, lng: 72.5714 },
  { name: 'Karachi, Pakistan', lat: 24.8607, lng: 67.0011 },
  { name: 'Lahore, Pakistan', lat: 31.5204, lng: 74.3587 },
  { name: 'Dhaka, Bangladesh', lat: 23.8103, lng: 90.4125 },
  { name: 'Makkah, Saudi Arabia', lat: 21.4225, lng: 39.8262 },
  { name: 'Madinah, Saudi Arabia', lat: 24.4672, lng: 39.6112 },
  { name: 'Dubai, UAE', lat: 25.2048, lng: 55.2708 },
  { name: 'London, UK', lat: 51.5074, lng: -0.1278 },
  { name: 'New York, USA', lat: 40.7128, lng: -74.006 },
  { name: 'Toronto, Canada', lat: 43.6532, lng: -79.3832 },
  { name: 'Kuala Lumpur, Malaysia', lat: 3.139, lng: 101.6869 },
  { name: 'Singapore', lat: 1.3521, lng: 103.8198 }
];

function julianDate(year, month, day) {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return (
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    B -
    1524.5
  );
}

function sunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * sinD(g) + 0.02 * sinD(2 * g));
  const e = 23.439 - 0.00000036 * D;
  const RA = arctan2D(cosD(e) * sinD(L), cosD(L)) / 15;
  const eqt = q / 15 - fixHour(RA);
  const decl = arcsinD(sinD(e) * sinD(L));
  return { decl, eqt };
}

function midDay(jdBase, timeFrac) {
  const { eqt } = sunPosition(jdBase + timeFrac);
  return fixHour(12 - eqt);
}

function sunAngleTime(jdBase, lat, angleDeg, timeFrac, ccw = false) {
  const { decl } = sunPosition(jdBase + timeFrac);
  const noon = midDay(jdBase, timeFrac);
  const cosH =
    (-sinD(angleDeg) - sinD(lat) * sinD(decl)) /
    (cosD(lat) * cosD(decl));

  if (cosH > 1 || cosH < -1 || Number.isNaN(cosH)) {
    return NaN;
  }
  const t = arccosD(cosH) / 15;
  return noon + (ccw ? -t : t);
}

function asrTime(jdBase, lat, shadowFactor, timeFrac) {
  const { decl } = sunPosition(jdBase + timeFrac);
  const angle = -arccotD(shadowFactor + tanD(Math.abs(lat - decl)));
  return sunAngleTime(jdBase, lat, angle, timeFrac, false);
}

function timeDiff(t1, t2) {
  return fixHour(t2 - t1);
}

function getLocalTimezoneHours(date) {
  // JS getTimezoneOffset() returns minutes behind UTC (e.g. IST = -330)
  return -date.getTimezoneOffset() / 60;
}

/**
 * Calculates local prayer times for a given YYYY-MM-DD date string or Date object.
 * Returns fractional hours in local timezone + rounded minutes since midnight + Date objects.
 */
export function calculatePrayerTimes({
  date = new Date(),
  lat,
  lng,
  method = 'karachi',
  asrMethod = 'hanafi',
  adjustments = {},
  timezoneHours
}) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
    return null;
  }

  let dt;
  if (typeof date === 'string') {
    const [y, m, d] = date.split('-').map(Number);
    dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
  } else {
    dt = new Date(date);
  }

  const year = dt.getFullYear();
  const month = dt.getMonth() + 1;
  const day = dt.getDate();
  const tz = Number.isFinite(timezoneHours) ? timezoneHours : getLocalTimezoneHours(dt);

  const params = CALCULATION_METHODS[method] || CALCULATION_METHODS.karachi;
  const shadowFactor = asrMethod === 'hanafi' ? 2 : 1;
  const jdBase = julianDate(year, month, day) - numLng / (15 * 24);

  // Initial estimates (fraction of day)
  let tFajr = 5 / 24;
  let tSunrise = 6 / 24;
  let tDhuhr = 12 / 24;
  let tAsr = 13 / 24;
  let tSunset = 18 / 24;
  let tMaghrib = 18 / 24;
  let tIsha = 18 / 24;

  // Two iterations converge to sub-second solar accuracy
  for (let iter = 0; iter < 2; iter++) {
    tFajr = sunAngleTime(jdBase, numLat, params.fajr, tFajr, true);
    tSunrise = sunAngleTime(jdBase, numLat, 0.833, tSunrise, true);
    tDhuhr = midDay(jdBase, tDhuhr);
    tAsr = asrTime(jdBase, numLat, shadowFactor, tAsr);
    tSunset = sunAngleTime(jdBase, numLat, 0.833, tSunset, false);
    tMaghrib = params.maghrib
      ? sunAngleTime(jdBase, numLat, params.maghrib, tMaghrib, false)
      : tSunset;
    tIsha = params.ishaMin
      ? tMaghrib + params.ishaMin / 60
      : sunAngleTime(jdBase, numLat, params.isha, tIsha, false);

    // Prepare day fractions for second iteration (only if finite)
    if (iter === 0) {
      tFajr = Number.isFinite(tFajr) ? tFajr / 24 : 5 / 24;
      tSunrise = Number.isFinite(tSunrise) ? tSunrise / 24 : 6 / 24;
      tDhuhr = Number.isFinite(tDhuhr) ? tDhuhr / 24 : 12 / 24;
      tAsr = Number.isFinite(tAsr) ? tAsr / 24 : 13 / 24;
      tSunset = Number.isFinite(tSunset) ? tSunset / 24 : 18 / 24;
      tMaghrib = Number.isFinite(tMaghrib) ? tMaghrib / 24 : 18 / 24;
      tIsha = Number.isFinite(tIsha) ? tIsha / 24 : 19 / 24;
    }
  }

  // Shift solar hours to local timezone
  const shift = tz - numLng / 15;
  let fajr = tFajr + shift;
  let sunrise = tSunrise + shift;
  const dhuhr = tDhuhr + shift;
  const asr = tAsr + shift;
  const sunset = tSunset + shift;
  let maghrib = (params.maghrib ? tMaghrib : tSunset) + shift;
  let isha = (params.ishaMin ? tMaghrib + params.ishaMin / 60 : tIsha) + shift;

  // High-latitude angle-based fallback (prevents NaN near polar summer)
  if (Number.isFinite(sunrise) && Number.isFinite(sunset)) {
    const night = timeDiff(sunset, sunrise);
    if (!Number.isFinite(fajr) || timeDiff(fajr, sunrise) > (params.fajr / 60) * night) {
      fajr = sunrise - (params.fajr / 60) * night;
    }
    if (params.maghrib && (!Number.isFinite(maghrib) || timeDiff(sunset, maghrib) > (params.maghrib / 60) * night)) {
      maghrib = sunset + (params.maghrib / 60) * night;
    }
    if (!params.ishaMin && (!Number.isFinite(isha) || timeDiff(sunset, isha) > (params.isha / 60) * night)) {
      isha = sunset + (params.isha / 60) * night;
    }
  }

  const raw = { fajr, sunrise, dhuhr, asr, maghrib, isha };
  const result = {};

  ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'].forEach((key) => {
    const adjMin = Number(adjustments[key] || 0);
    const totalMin = Math.round(raw[key] * 60 + adjMin);
    const wrappedMin = ((totalMin % 1440) + 1440) % 1440;
    const hours = Math.floor(wrappedMin / 60);
    const mins = wrappedMin % 60;
    const timeDate = new Date(year, month - 1, day, hours, mins, 0, 0);

    result[key] = {
      minutes: wrappedMin,
      formatted: formatMinutes12h(wrappedMin),
      formatted24: `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
      date: timeDate
    };
  });

  return result;
}

export function formatMinutes12h(totalMinutes) {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function getNextPrayer(times, now = new Date()) {
  if (!times) return null;
  const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const order = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  const labels = {
    fajr: 'Fajr',
    dhuhr: 'Dhuhr',
    asr: 'Asr',
    maghrib: 'Maghrib',
    isha: 'Isha'
  };

  for (const id of order) {
    const target = times[id]?.minutes;
    if (typeof target === 'number' && target > nowMin) {
      return {
        id,
        label: labels[id],
        minutesUntil: Math.ceil(target - nowMin),
        time: times[id].formatted,
        isTomorrow: false
      };
    }
  }

  // After Isha → next prayer is tomorrow's Fajr
  const fajrMin = times.fajr?.minutes ?? 0;
  return {
    id: 'fajr',
    label: 'Fajr',
    minutesUntil: Math.ceil(1440 - nowMin + fajrMin),
    time: times.fajr?.formatted || '',
    isTomorrow: true
  };
}

export function formatCountdown(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h <= 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * Exact great-circle Qibla bearing from (lat, lng) to the Kaaba in Makkah.
 * Returns degrees clockwise from True North (0..360) + compass label.
 */
export function calculateQiblaBearing(lat, lng) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
    return null;
  }

  const kaabaLat = 21.422487;
  const kaabaLng = 39.826206;
  const dLng = kaabaLng - numLng;

  const y = sinD(dLng);
  const x = cosD(numLat) * tanD(kaabaLat) - sinD(numLat) * cosD(dLng);
  const bearing = fixAngle(arctan2D(y, x));

  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const dirLabel = dirs[Math.round(bearing / 22.5) % 16];

  return {
    degrees: Math.round(bearing * 10) / 10,
    rounded: Math.round(bearing),
    direction: dirLabel
  };
}
