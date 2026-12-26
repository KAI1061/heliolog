/**
 * HELIOLOG · pure math
 * Orientation: W3C Device Orientation (intrinsic Z–X'–Y''), Sun: SunCalc/NOAA-style astronomy.
 * No DOM or network dependencies — everything here is covered by node:test.
 */

export const RAD = Math.PI / 180;
export const DEG = 180 / Math.PI;

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function normalize360(degrees) {
  const value = degrees % 360;
  return value < 0 ? value + 360 : value === 0 ? 0 : value;
}

export function normalize180(degrees) {
  const value = normalize360(degrees);
  return value > 180 ? value - 360 : value;
}

export function angleBetweenRadians(a, b) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

/* ------------------------------------------------------------------ */
/* Quaternions for the physical camera direction                       */
/* ------------------------------------------------------------------ */

export function quatMultiply(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function normalizeQuat(q) {
  const length = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return q.map((part) => part / length);
}

/**
 * R = Rz(alpha) · Rx(beta) · Ry(gamma). Angles in degrees.
 * Body x = screen right, y = screen top, z = out of the screen; world x = east,
 * y = north, z = up. The rear camera looks down body −z, not screen normal +z.
 */
export function quatFromEuler(alphaDeg, betaDeg, gammaDeg) {
  const a = alphaDeg * RAD * 0.5;
  const b = betaDeg * RAD * 0.5;
  const g = gammaDeg * RAD * 0.5;
  const qz = [0, 0, Math.sin(a), Math.cos(a)];
  const qx = [Math.sin(b), 0, 0, Math.cos(b)];
  const qy = [0, Math.sin(g), 0, Math.cos(g)];
  return normalizeQuat(quatMultiply(quatMultiply(qz, qx), qy));
}

export function rotateVector(vector, q) {
  const [x, y, z] = vector;
  const [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    x + qw * tx + (qy * tz - qz * ty),
    y + qw * ty + (qz * tx - qx * tz),
    z + qw * tz + (qx * ty - qy * tx),
  ];
}

export function slerp(a, b, amount) {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let target = b;
  if (dot < 0) {
    target = b.map((part) => -part);
    dot = -dot;
  }
  let result;
  if (dot > 0.9995) {
    result = a.map((part, index) => part + amount * (target[index] - part));
  } else {
    const theta = Math.acos(clamp(dot, -1, 1));
    const sinTheta = Math.sin(theta);
    const wa = Math.sin((1 - amount) * theta) / sinTheta;
    const wb = Math.sin(amount * theta) / sinTheta;
    result = a.map((part, index) => wa * part + wb * target[index]);
  }
  return normalizeQuat(result);
}

/**
 * The physical rear-camera optical axis in world coordinates.
 * heading: clockwise from true north (0..360), elevation: −90..+90 (up positive).
 */
export function cameraAttitudeFromQuat(q) {
  const forward = rotateVector([0, 0, -1], q);
  const horizontal = Math.hypot(forward[0], forward[1]);
  const elevation = Math.asin(clamp(forward[2], -1, 1)) * DEG;
  const heading = horizontal > 1e-7
    ? normalize360(Math.atan2(forward[0], forward[1]) * DEG)
    : null;
  return { heading, elevation, horizontal, forward };
}

/* ------------------------------------------------------------------ */
/* iOS: recover absolute alpha from webkitCompassHeading               */
/* ------------------------------------------------------------------ */

// iOS reports a compass heading that is the vertical-axis rotation left after
// removing tilt by the shortest rotation. It is NOT the camera azimuth when
// the phone is rolled/tilted. This derivation follows the measured behaviour
// documented in AR.js locar.js PR #39 (issue #36).
export function iosTiltTwist(betaRad, gammaRad, faceDown) {
  const sinB = Math.sin(betaRad / 2);
  const cosB = Math.cos(betaRad / 2);
  const sinG = Math.sin(gammaRad / 2);
  const cosG = Math.cos(gammaRad / 2);
  return faceDown
    ? 2 * Math.atan2(sinB * cosG, -cosB * sinG)
    : 2 * Math.atan2(sinB * sinG, cosB * cosG);
}

export function iosAlphaOffsetRadians(
  alpha,
  beta,
  gamma,
  compassHeading,
  previousOffset = null,
) {
  if (![alpha, beta, gamma, compassHeading].every(Number.isFinite)) {
    return previousOffset;
  }
  const b = beta * RAD;
  const g = gamma * RAD;
  const untilted = (360 - compassHeading - alpha) * RAD;
  const screenNormalZ = Math.cos(b) * Math.cos(g);
  const limit = -Math.SQRT1_2;
  let faceDown = screenNormalZ < limit;
  if (previousOffset !== null && Math.abs(screenNormalZ - limit) < 0.05) {
    const normal = untilted - iosTiltTwist(b, g, false);
    const flipped = untilted - iosTiltTwist(b, g, true);
    faceDown = angleBetweenRadians(flipped, previousOffset)
      < angleBetweenRadians(normal, previousOffset);
  }
  return untilted - iosTiltTwist(b, g, faceDown);
}

/* ------------------------------------------------------------------ */
/* Sun position — astronomy after SunCalc (BSD-2-Clause)                */
/* ------------------------------------------------------------------ */

const DAY_MS = 86400000;
const J1970 = 2440588;
const J2000 = 2451545;
const J0 = 0.0009;
const OBLIQUITY = 23.4397 * RAD;
const SUNRISE_ALTITUDE = -0.833;

function toDays(date) {
  return date.valueOf() / DAY_MS - 0.5 + J1970 - J2000;
}

function fromJulian(julian) {
  return new Date((julian + 0.5 - J1970) * DAY_MS);
}

function solarMeanAnomaly(days) {
  return RAD * (357.5291 + 0.98560028 * days);
}

function eclipticLongitude(meanAnomaly) {
  const equationOfCenter = RAD * (
    1.9148 * Math.sin(meanAnomaly)
    + 0.02 * Math.sin(2 * meanAnomaly)
    + 0.0003 * Math.sin(3 * meanAnomaly)
  );
  return meanAnomaly + equationOfCenter + RAD * 102.9372 + Math.PI;
}

function declination(eclipticLon, eclipticLat = 0) {
  return Math.asin(
    Math.sin(eclipticLat) * Math.cos(OBLIQUITY)
    + Math.cos(eclipticLat) * Math.sin(OBLIQUITY) * Math.sin(eclipticLon),
  );
}

function rightAscension(eclipticLon, eclipticLat = 0) {
  return Math.atan2(
    Math.sin(eclipticLon) * Math.cos(OBLIQUITY)
      - Math.tan(eclipticLat) * Math.sin(OBLIQUITY),
    Math.cos(eclipticLon),
  );
}

function siderealTime(days, longitudeWestRad) {
  return RAD * (280.16 + 360.9856235 * days) - longitudeWestRad;
}

/** Snapshot of the sun for a place and instant. */
export function solarPosition(date, latitude, longitude) {
  const longitudeWest = -longitude * RAD;
  const latitudeRad = latitude * RAD;
  const days = toDays(date);
  const meanAnomaly = solarMeanAnomaly(days);
  const eclipticLon = eclipticLongitude(meanAnomaly);
  const dec = declination(eclipticLon, 0);
  const ra = rightAscension(eclipticLon, 0);
  const hourAngle = siderealTime(days, longitudeWest) - ra;

  const sinAltitude = clamp(
    Math.sin(latitudeRad) * Math.sin(dec)
      + Math.cos(latitudeRad) * Math.cos(dec) * Math.cos(hourAngle),
    -1,
    1,
  );
  const altitude = Math.asin(sinAltitude) * DEG;
  const azimuthSouthWest = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(latitudeRad) - Math.tan(dec) * Math.cos(latitudeRad),
  );
  const azimuth = normalize360(azimuthSouthWest * DEG + 180);

  return {
    azimuth: altitude > 89.999 ? 0 : azimuth,
    altitude,
    declination: dec,
    rightAscension: ra,
    hourAngle,
  };
}

function solarHourAngle(altitudeRad, latitudeRad, declinationRad) {
  const denominator = Math.cos(latitudeRad) * Math.cos(declinationRad);
  if (Math.abs(denominator) < 1e-12) return NaN;
  const cosH = (
    Math.sin(altitudeRad) - Math.sin(latitudeRad) * Math.sin(declinationRad)
  ) / denominator;
  if (cosH < -1 || cosH > 1) return NaN;
  return Math.acos(cosH);
}

/**
 * Morning rise, solar transit and evening set for one altitude threshold.
 * Returns null for each event that does not happen on that local solar day.
 */
export function solarEvents(date, latitude, longitude, altitudeDegrees) {
  const longitudeWest = -longitude * RAD;
  const latitudeRad = latitude * RAD;
  const days = toDays(date);
  const cycle = Math.round(days - J0 - longitudeWest / (2 * Math.PI));
  const transitApprox = J0 + longitudeWest / (2 * Math.PI) + cycle;
  const meanAnomaly = solarMeanAnomaly(transitApprox);
  const eclipticLon = eclipticLongitude(meanAnomaly);
  const dec = declination(eclipticLon, 0);
  const noonJulian = J2000 + transitApprox
    + 0.0053 * Math.sin(meanAnomaly)
    - 0.0069 * Math.sin(2 * eclipticLon);
  const hourAngle = solarHourAngle(altitudeDegrees * RAD, latitudeRad, dec);
  const transit = fromJulian(noonJulian);
  if (!Number.isFinite(hourAngle)) return { rise: null, transit, set: null };
  const approxSet = J0 + (hourAngle + longitudeWest) / (2 * Math.PI) + cycle;
  const setJulian = J2000 + approxSet
    + 0.0053 * Math.sin(meanAnomaly)
    - 0.0069 * Math.sin(2 * eclipticLon);
  return {
    rise: fromJulian(noonJulian - (setJulian - noonJulian)),
    transit,
    set: fromJulian(setJulian),
  };
}

/** Sunrise, sunset, solar noon and the four photographic low-light windows. */
export function solarDay(date, latitude, longitude) {
  const horizon = solarEvents(date, latitude, longitude, SUNRISE_ALTITUDE);
  const low = solarEvents(date, latitude, longitude, 6);
  const goldenEdge = solarEvents(date, latitude, longitude, -4);
  const blueEdge = solarEvents(date, latitude, longitude, -6);
  return {
    sunrise: horizon.rise,
    sunset: horizon.set,
    solarNoon: horizon.transit,
    windows: {
      morningBlue: blueEdge.rise && goldenEdge.rise
        ? { start: blueEdge.rise, end: goldenEdge.rise, kind: 'blue', period: 'morning' }
        : null,
      morningGolden: goldenEdge.rise && low.rise
        ? { start: goldenEdge.rise, end: low.rise, kind: 'golden', period: 'morning' }
        : null,
      eveningGolden: low.set && goldenEdge.set
        ? { start: low.set, end: goldenEdge.set, kind: 'golden', period: 'evening' }
        : null,
      eveningBlue: goldenEdge.set && blueEdge.set
        ? { start: goldenEdge.set, end: blueEdge.set, kind: 'blue', period: 'evening' }
        : null,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Photography interpretation                                          */
/* ------------------------------------------------------------------ */

/**
 * Sun-vs-lens grades. |relative azimuth| 0 means the lens faces the sun.
 * Assumes the subject is in front of the lens. Boundaries are advisory.
 */
export const LIGHT_GRADES = [
  {
    id: 'back',
    max: 30,
    name: '逆光',
    english: 'BACKLIT',
    description: '太阳在镜头前方，主体容易收成剪影；轮廓、透光和光斑是主角，留意高光溢出。',
  },
  {
    id: 'side-back',
    max: 60,
    name: '侧逆光',
    english: 'SIDE-BACKLIT',
    description: '太阳在镜头侧前方，发丝与轮廓边缘容易亮起来；也更容易遇到眩光，建议遮光。',
  },
  {
    id: 'side',
    max: 120,
    name: '侧光',
    english: 'SIDE LIGHT',
    description: '太阳在镜头一侧，明暗过渡与表面纹理最立体，适合表现质感和形体。',
  },
  {
    id: 'side-front',
    max: 150,
    name: '侧顺光',
    english: 'SIDE-FRONT',
    description: '太阳在镜头侧后方，主体受光充分，同时保留一定的明暗层次，色彩自然。',
  },
  {
    id: 'front',
    max: 181,
    name: '顺光',
    english: 'FRONT LIT',
    description: '太阳在镜头后方，主体正面受光均匀、色彩直接；画面会显得更平，可以找些投影。',
  },
];

export function classifyLight(relativeAzimuth) {
  const absolute = Math.abs(normalize180(relativeAzimuth));
  return LIGHT_GRADES.find((grade) => absolute < grade.max) || LIGHT_GRADES[LIGHT_GRADES.length - 1];
}

export function sunSide(relativeAzimuth) {
  const value = normalize180(relativeAzimuth);
  if (Math.abs(value) < 1.5) return { key: 'front', label: '正前方' };
  if (Math.abs(value) > 178.5) return { key: 'behind', label: '正后方' };
  return value > 0
    ? { key: 'right', label: '太阳在镜头右侧' }
    : { key: 'left', label: '太阳在镜头左侧' };
}

export function lightQuality(altitude) {
  if (!Number.isFinite(altitude)) return { id: 'night', name: '未知', english: 'NO DATA' };
  if (altitude >= 60) return { id: 'overhead', name: '顶光', english: 'OVERHEAD' };
  if (altitude >= 30) return { id: 'day', name: '日间光', english: 'DAYLIGHT' };
  if (altitude >= 12) return { id: 'low', name: '斜阳', english: 'LOW SUN' };
  if (altitude >= 6) return { id: 'soft', name: '柔光', english: 'SOFT SUN' };
  if (altitude >= 0.5) return { id: 'golden', name: '黄金光', english: 'GOLDEN SUN' };
  if (altitude >= -4) return { id: 'golden-twilight', name: '金色暮光', english: 'GOLDEN TWILIGHT' };
  if (altitude >= -6) return { id: 'blue', name: '蓝调时刻', english: 'BLUE HOUR' };
  if (altitude >= -12) return { id: 'civil', name: '民用暮光', english: 'CIVIL TWILIGHT' };
  if (altitude >= -18) return { id: 'nautical', name: '航海暮光', english: 'NAUTICAL TWILIGHT' };
  return { id: 'night', name: '夜间', english: 'NIGHT' };
}

/**
 * AOD at 550 nm is unitless. These are photography-oriented communication
 * bands, not an official air quality or health standard.
 */
export const AOD_LEVELS = [
  {
    max: 0.10,
    name: '极清透',
    english: 'PRISTINE',
    note: '气溶胶很少，远山与暗部层次通常更清晰，直射光更利落。',
  },
  {
    max: 0.20,
    name: '清透',
    english: 'CLEAR',
    note: '大气较通透，色彩与远景细节通常表现良好。',
  },
  {
    max: 0.40,
    name: '微浊',
    english: 'LIGHT AEROSOL',
    note: '有轻微散射，远景色阶略柔，逆光时亮雾感可能更明显。',
  },
  {
    max: 0.70,
    name: '灰蒙',
    english: 'HAZY',
    note: '散射偏强，直射光通常会柔和一些，远景对比度可能下降。',
  },
  {
    max: Infinity,
    name: '浓浊',
    english: 'HEAVY AEROSOL',
    note: '气溶胶偏多，光线更漫散，轮廓光与远景清晰度往往受影响。',
  },
];

export function classifyAod(value) {
  if (!Number.isFinite(value)) return null;
  return AOD_LEVELS.find((level) => value < level.max) || AOD_LEVELS[AOD_LEVELS.length - 1];
}

export function cardinal16(degrees) {
  if (!Number.isFinite(degrees)) return { zh: '—', en: '—' };
  const names = [
    ['北', 'N'], ['北东北', 'NNE'], ['东北', 'NE'], ['东东北', 'ENE'],
    ['东', 'E'], ['东东南', 'ESE'], ['东南', 'SE'], ['南东南', 'SSE'],
    ['南', 'S'], ['南西南', 'SSW'], ['西南', 'SW'], ['西西南', 'WSW'],
    ['西', 'W'], ['西西北', 'WNW'], ['西北', 'NW'], ['北西北', 'NNW'],
  ];
  const index = Math.round(normalize360(degrees) / 22.5) % 16;
  return { zh: names[index][0], en: names[index][1] };
}
