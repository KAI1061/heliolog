import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RAD, DEG, normalize180, normalize360, quatFromEuler, cameraAttitudeFromQuat,
  slerp, iosAlphaOffsetRadians, quatMultiply, rotateVector,
  solarPosition, solarEvents, solarDay, classifyLight, lightQuality,
  classifyAod, cardinal16, sunSide,
} from '../public/js/math.js';

const close = (actual, expected, tolerance, message = '') => {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    `${message} expected ${actual} ≈ ${expected} ±${tolerance}`);
};
const angleClose = (actual, expected, tolerance, message = '') => {
  close(Math.abs(normalize180(actual - expected)), 0, tolerance, message);
};
const attitude = (alpha, beta, gamma) => cameraAttitudeFromQuat(quatFromEuler(alpha, beta, gamma));

test('upright portrait camera facing north is level', () => {
  const a = attitude(0, 90, 0);
  angleClose(a.heading, 0, 1e-7);
  close(a.elevation, 0, 1e-7);
});

test('alpha follows the W3C compass convention (opposite sense)', () => {
  angleClose(attitude(90, 90, 0).heading, 270, 1e-6);
  angleClose(attitude(270, 90, 0).heading, 90, 1e-6);
});

test('pitch is the physical optical-axis elevation, not raw beta', () => {
  close(attitude(0, 60, 0).elevation, -30, 1e-6);
  close(attitude(0, 120, 0).elevation, 30, 1e-6); // camera rolled past vertical, still looks up 30°
  close(attitude(0, 45, 0).elevation, -45, 1e-6);
  close(attitude(0, 0, 0).elevation, -90, 1e-6);
  close(attitude(0, 180, 0).elevation, 90, 1e-6);
});

test('landscape roll leaves the view direction heading intact', () => {
  const a = attitude(0, 0, 90);
  close(a.elevation, 0, 1e-6);
  angleClose(a.heading, 270, 1e-6);
  // Rotate the whole phone 40° clockwise about the vertical: heading +40°.
  angleClose(attitude(320, 0, 90).heading, 310, 1e-6);
});

test('quaternion rotation is orthonormal and agrees with the explicit forward formula', () => {
  for (const [alpha, beta, gamma] of [[25, 78, -12], [301, 112, 23], [133, 64, 57]]) {
    const q = quatFromEuler(alpha, beta, gamma);
    const got = rotateVector([0, 0, -1], q);
    // Derivation: Rz(alpha) Rx(beta) Ry(gamma) applied to (0,0,-1).
    const a = alpha * RAD, b = beta * RAD, g = gamma * RAD;
    const expected = [
      -Math.sin(g) * Math.cos(a) - Math.sin(b) * Math.cos(g) * Math.sin(a),
      -Math.sin(g) * Math.sin(a) + Math.sin(b) * Math.cos(g) * Math.cos(a),
      -Math.cos(b) * Math.cos(g),
    ];
    got.forEach((v, i) => close(v, expected[i], 1e-9));
    close(Math.hypot(got[0], got[1], got[2]), 1, 1e-9);
  }
  const q = quatFromEuler(20, 80, 30);
  const inv = [-q[0], -q[1], -q[2], q[3]];
  const product = quatMultiply(q, inv);
  [0, 0, 0, 1].forEach((v, i) => close(product[i], v, 1e-9));
});

test('slerp takes the short path through the ±180° seam', () => {
  const a = quatFromEuler(10, 90, 0); // heading 350°
  const b = quatFromEuler(350, 90, 0); // heading 10°
  const mid = cameraAttitudeFromQuat(slerp(a, b, 0.5));
  angleClose(mid.heading, 0, 1e-5);
  const quarter = cameraAttitudeFromQuat(slerp(a, b, 0.25));
  angleClose(quarter.heading, 355, 1e-4);
});

test('iOS tiltTwist recovers absolute alpha on level and tilted poses', () => {
  for (const [alphaAbs, beta, gamma, roll] of [
    [0, 90, 0, 0], [237, 90, 0, 0], [42, 65, -18, 0], [300, 55, 28, 22],
  ]) {
    // Use an arbitrary relative alpha with a constant offset, exactly like iOS.
    for (const base of [0, 37, 181]) {
      const alphaRel = normalize360(alphaAbs - base);
      const b = beta * RAD, g = gamma * RAD;
      const twist = roll === 0
        ? 2 * Math.atan2(Math.sin(b / 2) * Math.sin(g / 2), Math.cos(b / 2) * Math.cos(g / 2))
        : 0;
      // Where roll != 0, synthesise H from the known absolute alpha and the public formula.
      const H = normalize360(-(alphaAbs * RAD + 2 * Math.atan2(
        Math.sin(b / 2) * Math.sin(g / 2), Math.cos(b / 2) * Math.cos(g / 2),
      )) * DEG);
      void roll; void twist;
      const offset = iosAlphaOffsetRadians(alphaRel, beta, gamma, H);
      const reconstructed = normalize360(alphaRel + offset * DEG);
      angleClose(reconstructed, alphaAbs, roll === 0 ? 1e-6 : 1e-5);
    }
  }
});

test('iOS compass formula is not blindly mixed with roll', () => {
  // On this tilted, rolled pose webkitCompassHeading differs from camera azimuth.
  const alpha = 0, beta = 60, gamma = -20;
  const a = attitude(alpha, beta, gamma);
  const headingIos = -normalize180((alpha + 2 * Math.atan2(
    Math.sin(beta * RAD / 2) * Math.sin(gamma * RAD / 2),
    Math.cos(beta * RAD / 2) * Math.cos(gamma * RAD / 2),
  ) * DEG));
  assert.ok(Math.abs(normalize180(a.heading - headingIos)) > 5);
});

test('relative azimuth wrap and the five graded light regimes', () => {
  close(normalize180(350), -10, 1e-9);
  close(normalize180(-190), 170, 1e-9);
  close(normalize360(-1), 359, 1e-9);
  const names = [-179, -150, -119.9, -80, -59.9, -30, -1, 0, 15, 29.9, 30, 59.9, 60, 119.9, 120, 149.9, 150, 180]
    .map((v) => classifyLight(v).name);
  assert.deepEqual(names, [
    '顺光', '顺光', '侧光', '侧光', '侧逆光', '侧逆光', '逆光', '逆光', '逆光', '逆光',
    '侧逆光', '侧逆光', '侧光', '侧光', '侧顺光', '侧顺光', '顺光', '顺光',
  ]);
  assert.equal(sunSide(12).key, 'right');
  assert.equal(sunSide(-12).key, 'left');
});

test('sun altitude grades cover day, golden, blue and night', () => {
  assert.equal(lightQuality(72).name, '顶光');
  assert.equal(lightQuality(40).name, '日间光');
  assert.equal(lightQuality(18).name, '斜阳');
  assert.equal(lightQuality(8).name, '柔光');
  assert.equal(lightQuality(3).name, '黄金光');
  assert.equal(lightQuality(-2).name, '金色暮光');
  assert.equal(lightQuality(-5).name, '蓝调时刻');
  assert.equal(lightQuality(-9).name, '民用暮光');
  assert.equal(lightQuality(-15).name, '航海暮光');
  assert.equal(lightQuality(-21).name, '夜间');
});

test('AOD band boundaries and cardinal names', () => {
  assert.equal(classifyAod(0.05).name, '极清透');
  assert.equal(classifyAod(0.15).name, '清透');
  assert.equal(classifyAod(0.35).name, '微浊');
  assert.equal(classifyAod(0.6).name, '灰蒙');
  assert.equal(classifyAod(1.2).name, '浓浊');
  assert.equal(classifyAod(null), null);
  assert.deepEqual(cardinal16(135), { zh: '东南', en: 'SE' });
  assert.equal(cardinal16(359).en, 'N');
  assert.equal(cardinal16(225).en, 'SW');
});

test('Shanghai winter solstice: sun in the south, sunrise SE, sunset SW', () => {
  const lat = 31.2304, lon = 121.4737;
  const noonUtc = new Date('2026-12-26T04:05:00Z'); // around local solar noon
  const p = solarPosition(noonUtc, lat, lon);
  assert.ok(p.altitude > 34 && p.altitude < 37, `altitude ${p.altitude}`);
  assert.ok(p.azimuth > 175 && p.azimuth < 185, `azimuth ${p.azimuth}`);
  const day = solarDay(noonUtc, lat, lon);
  const hours = (d) => (d.getUTCHours() + 8 + d.getUTCMinutes() / 60) % 24; // Shanghai local time
  assert.ok(hours(day.sunrise) > 6.7 && hours(day.sunrise) < 7.05, `sunrise ${day.sunrise}`);
  assert.ok(hours(day.sunset) > 16.75 && hours(day.sunset) < 17.1, `sunset ${day.sunset}`);
  assert.ok(day.windows.morningGolden.start < day.windows.morningGolden.end);
  assert.ok(day.windows.eveningGolden.start < day.windows.eveningGolden.end);
});

test('sun path is continuous and symmetric around solar noon', () => {
  const lat = 39.9042, lon = 116.4074;
  const day = solarDay(new Date('2026-03-20T04:00:00Z'), lat, lon);
  assert.ok(day.sunrise && day.sunset);
  const span = day.sunset - day.sunrise;
  close((day.sunrise.getTime() + day.sunset.getTime()) / 2, day.solarNoon.getTime(), 180000);
  assert.ok(span > 11.8 * 3600000 && span < 12.3 * 3600000, `equinox day length ${span / 3600000}h`);
  const morning = solarPosition(day.sunrise, lat, lon).azimuth;
  const evening = solarPosition(day.sunset, lat, lon).azimuth;
  assert.ok(morning > 80 && morning < 100, `morning az ${morning}`);
  assert.ok(evening > 260 && evening < 280, `evening az ${evening}`);
  close(solarPosition(day.sunrise, lat, lon).altitude, -0.833, 0.15);
});

test('polar night produces no sunrise instead of throwing or inventing one', () => {
  const day = solarDay(new Date('2026-12-21T12:00:00Z'), 78, 15);
  assert.equal(day.sunrise, null);
  assert.equal(day.sunset, null);
  assert.ok(solarPosition(new Date('2026-12-21T12:00:00Z'), 78, 15).altitude < 0);
  assert.ok(solarEvents(new Date('2026-12-21T12:00:00Z'), 78, 15, -0.833).rise === null);
});
