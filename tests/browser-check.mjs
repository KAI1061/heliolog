import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import {
  classifyLight,
  normalize180,
  solarPosition,
} from '../public/js/math.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.TEST_PORT) || 4173;
// Test under the same /heliolog/ project-site prefix GitHub Pages uses.
const BASE_PATH = '/heliolog';
const BASE_URL = `http://127.0.0.1:${PORT}${BASE_PATH}/`;
const SHOTS = join(ROOT, 'docs');
const ARTIFACTS = join(ROOT, '.artifacts');

const EDGE_PATHS = [
  process.env.BROWSER_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);
const executablePath = EDGE_PATHS.find((candidate) => existsSync(candidate));

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function aqiFixture() {
  const now = nowSeconds();
  const hour = Math.floor(now / 3600) * 3600;
  const start = hour - 12 * 3600;
  const times = [];
  const values = [];
  for (let i = 0; i < 37; i += 1) {
    const time = start + i * 3600;
    times.push(time);
    const index = i - 12;
    values.push(Math.max(0.04, 0.28 + index * 0.008 + 0.035 * Math.sin(index * 0.65)));
  }
  return {
    latitude: 31.23,
    longitude: 121.47,
    timezone: 'Asia/Shanghai',
    current: { time: hour, aerosol_optical_depth: 0.28, uv_index: 3.2 },
    hourly: { time: times, aerosol_optical_depth: values },
  };
}

function weatherFixture() {
  const now = nowSeconds();
  return {
    latitude: 31.23,
    longitude: 121.47,
    timezone: 'Asia/Shanghai',
    current: {
      time: now,
      cloud_cover: 32,
      visibility: 18000,
      relative_humidity_2m: 68,
    },
  };
}

async function startLocalServer() {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', BASE_PATH },
    stdio: 'ignore',
    windowsHide: true,
  });
  let exitedEarly = false;
  child.once('exit', () => { exitedEarly = true; });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (exitedEarly) throw new Error(`Preview server exited early on port ${PORT}.`);
    try {
      const response = await fetch(BASE_URL, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return child;
    } catch {
      /* Not listening yet. */
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
  }
  child.kill();
  throw new Error(`Preview server did not start on port ${PORT}.`);
}

async function installMockApis(context, requests) {
  await context.route('https://air-quality-api.open-meteo.com/**', async (route) => {
    requests.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(aqiFixture()),
    });
  });
  await context.route('https://api.open-meteo.com/**', async (route) => {
    requests.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(weatherFixture()),
    });
  });
}

async function augmentOrientation(context) {
  await context.addInitScript(() => {
    if (typeof window.DeviceOrientationEvent === 'undefined') {
      window.DeviceOrientationEvent = class DeviceOrientationEvent extends Event {};
    }
    if (typeof window.DeviceOrientationEvent.requestPermission !== 'function') {
      Object.defineProperty(window.DeviceOrientationEvent, 'requestPermission', {
        configurable: true,
        value: () => Promise.resolve('granted'),
      });
    }
  });
}

async function waitForAqi(page, grade = '微浊') {
  await page.waitForFunction(
    (expected) => document.querySelector('#aodGrade')?.textContent === expected,
    grade,
    { timeout: 8000 },
  );
}

async function fireOrientation(page, {
  alpha = 158, beta = 102, gamma = 0, absolute = true,
} = {}) {
  await page.evaluate(({ alpha: a, beta: b, gamma: g, absolute: abs }) => {
    const event = new Event(abs ? 'deviceorientationabsolute' : 'deviceorientation');
    Object.defineProperties(event, {
      alpha: { value: a },
      beta: { value: b },
      gamma: { value: g },
      absolute: { value: abs },
    });
    window.dispatchEvent(event);
  }, { alpha, beta, gamma, absolute });
}

async function settleOrientation(page, spec, repeats = 30) {
  for (let i = 0; i < repeats; i += 1) {
    await fireOrientation(page, spec);
    await page.waitForTimeout(20);
  }
}

async function bootPage(context) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await waitForAqi(page);
  await page.evaluate(() => document.fonts.ready);
  return { page, errors };
}

async function desktopScenario(browser) {
  const requests = [];
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await installMockApis(context, requests);
  await augmentOrientation(context);
  const { page, errors } = await bootPage(context);

  try {
    assert.equal(await page.title(), '逐光 HELIOLOG · 拍摄光线仪表');
    assert.equal(await page.locator('#aodValue').innerText(), '0.28');
    assert.equal(await page.locator('#aodGrade').innerText(), '微浊');
    assert.match(await page.locator('#aodNote').innerText(), /轻微散射/);
    assert.equal(await page.locator('#cloudValue').innerText(), '32');
    assert.equal(await page.locator('#visibilityValue').innerText(), '18.0');
    assert.equal(await page.locator('#humidityValue').innerText(), '68');
    assert.equal(await page.locator('#dialTicks line').count(), 72);
    assert.equal(await page.locator('#dialTicks text').count(), 12);
    assert.equal(await page.locator('#headingValue').innerText(), '--');
    assert.equal(await page.locator('#lightGrade').innerText(), '等待朝向');
    assert.equal(await page.locator('#calibrateBtn').isDisabled(), true);
    assert.equal(await page.locator('#aodSpark').isVisible(), true);
    assert.ok((await page.locator('#aodSparkline .spark-line').getAttribute('d')).length > 40);
    assert.equal(await page.locator('#windowList .window-row').count(), 4);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    const providerLink = page.locator('.footer-credit');
    assert.equal(await providerLink.getAttribute('href'), 'https://open-meteo.com/');
    assert.equal(await providerLink.getAttribute('target'), '_blank');
    assert.match(await providerLink.getAttribute('rel'), /noopener/);
    assert.match(await providerLink.innerText(), /Open-Meteo/);
    assert.ok(requests.some((url) => url.includes('latitude=31.2304') && url.includes('longitude=121.4737')));
    assert.ok(requests.some((url) => url.includes('hourly=aerosol_optical_depth')));
    assert.ok(requests.some((url) => url.includes('current=cloud_cover')));

    await mkdir(SHOTS, { recursive: true });
    await mkdir(ARTIFACTS, { recursive: true });

    await page.locator('#sensorBtn').click();
    await page.waitForFunction(() => document.querySelector('#sensorState').dataset.state === 'requesting');
    await fireOrientation(page, { alpha: 158, beta: 102, gamma: 0 });
    await page.waitForFunction(() => document.querySelector('#sensorStateText').textContent === '方向在线');
    await page.waitForFunction(() => document.querySelector('#headingValue').textContent === '202');
    assert.equal(await page.locator('#headingValue').innerText(), '202');
    assert.equal(await page.locator('#pitchValue').innerText(), '+12.0');
    assert.equal(await page.locator('#pitchDirection').innerText(), '仰');
    assert.equal(await page.locator('#sensorBtnText').innerText(), '暂停方向读取');
    assert.equal(await page.locator('#calibrateBtn').isDisabled(), false);
    const heading = Number(await page.locator('#headingValue').innerText());
    const sun = solarPosition(new Date(), 31.2304, 121.4737);
    const rel = normalize180(sun.azimuth - heading);
    assert.equal(await page.locator('#lightGrade').innerText(), classifyLight(rel).name);
    const relShown = Number((await page.locator('#relValue').innerText()).replace('−', '-'));
    assert.ok(Math.abs(relShown - rel) < 0.35, `relative azimuth: shown ${relShown}, expected ~${rel.toFixed(2)}`);
    assert.match(await page.locator('#worldRing').getAttribute('transform'), /rotate\(-202\.00 190 190\)/);
    assert.ok((await page.locator('#sunRotor').getAttribute('transform')).includes('rotate('));
    assert.ok((await page.locator('#cameraSector').getAttribute('d')).startsWith('M190 190 L'));
    assert.ok((await page.locator('#relArc').getAttribute('d')).startsWith('M '));
    assert.equal(await page.locator('#lightCard').getAttribute('data-tone'), classifyLight(rel).id);

    await page.waitForTimeout(160);
    await page.screenshot({ path: join(SHOTS, 'preview-desktop.png'), fullPage: true });

    await page.locator('#calibrateBtn').click();
    assert.equal(await page.locator('#pitchValue').innerText(), '0.0');
    assert.equal(await page.locator('#calibrationFlag').isVisible(), true);
    assert.equal(await page.locator('#resetPitchBtn').isVisible(), true);
    await fireOrientation(page, { alpha: 158, beta: 102, gamma: 0 });
    assert.equal(await page.locator('#pitchValue').innerText(), '0.0');

    await settleOrientation(page, { alpha: 158, beta: 90, gamma: 0 });
    assert.equal(await page.locator('#pitchValue').innerText(), '−12.0');
    assert.equal(await page.locator('#pitchDirection').innerText(), '俯');
    assert.equal(await page.locator('#calibrationFlag').isVisible(), true);
    await page.locator('#resetPitchBtn').click();
    assert.equal(await page.locator('#pitchValue').innerText(), '0.0');
    assert.equal(await page.locator('#calibrationFlag').isVisible(), false);
    assert.equal(await page.locator('#resetPitchBtn').isVisible(), false);

    const originalArc = await page.locator('#cameraArc').getAttribute('d');
    await page.locator('#settingsBtn').click();
    await page.waitForFunction(() => document.querySelector('#settingsDialog').open === true);
    await page.locator('#headingTrim').evaluate((input) => {
      input.value = '10';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await page.locator('#headingTrimOutput').innerText(), '+10°');
    assert.equal(await page.locator('#headingValue').innerText(), '212');
    await page.locator('#fovRange').evaluate((input) => {
      input.value = '50';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await page.locator('#fovOutput').innerText(), '50°');
    assert.notEqual(await page.locator('#cameraArc').getAttribute('d'), originalArc);
    await page.locator('#headingTrimReset').click();
    assert.equal(await page.locator('#headingValue').innerText(), '202');
    assert.equal(await page.locator('#headingTrimOutput').innerText(), '0°');
    await page.locator('#settingsDialog [data-close-dialog]').first().click();
    await page.waitForFunction(() => document.querySelector('#settingsDialog').open === false);

    await page.locator('#sensorBtn').click();
    assert.equal(await page.locator('#headingValue').innerText(), '--');
    assert.equal(await page.locator('#sensorStateText').innerText(), '传感器待启动');
    assert.equal(await page.locator('#demoBtn').isVisible(), true);
    await page.locator('#demoBtn').click();
    await page.waitForFunction(() => document.querySelector('#sensorStateText').textContent === '模拟姿态');
    assert.equal(await page.locator('#demoBtn').innerText(), '停止演示');
    assert.notEqual(await page.locator('#headingValue').innerText(), '--');
    assert.match(await page.locator('#pitchValue').innerText(), /^[+−]?\d/);
    assert.equal(await page.locator('#calibrateBtn').isDisabled(), false);
    assert.equal(await page.locator('#lightCard').getAttribute('data-tone') !== 'idle', true);
    await page.locator('#calibrateBtn').click();
    const demoCalibratedPitch = Number((await page.locator('#pitchValue').innerText()).replace('−', '-'));
    assert.ok(Math.abs(demoCalibratedPitch) < 0.6, `demo pitch near calibrated zero: ${demoCalibratedPitch}`);
    assert.equal(await page.locator('#calibrationFlag').isVisible(), true);
    await page.locator('#demoBtn').click();
    assert.equal(await page.locator('#headingValue').innerText(), '--');
    assert.equal(await page.locator('#demoBtn').innerText(), '模拟演示');

    const savedPrefs = await page.evaluate(() => JSON.parse(localStorage.getItem('heliolog.v1.prefs')));
    assert.equal(savedPrefs.fov, 50);
    assert.equal(savedPrefs.headingTrim, 0);
    assert.deepEqual(errors, []);
    console.log('  desktop, sensor, calibration, settings and demo: ok');
  } catch (error) {
    await page.screenshot({ path: join(ARTIFACTS, 'desktop-failure.png'), fullPage: true }).catch(() => {});
    console.error('Desktop errors:', errors);
    throw error;
  } finally {
    await context.close();
  }
}

async function locationScenario(browser) {
  const requests = [];
  const context = await browser.newContext({
    viewport: { width: 1100, height: 850 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    geolocation: { latitude: 39.9042, longitude: 116.4074 },
    permissions: ['geolocation'],
  });
  await installMockApis(context, requests);
  await augmentOrientation(context);
  const { page, errors } = await bootPage(context);

  try {
    await page.locator('#locationBtn').click();
    await page.waitForFunction(() => document.querySelector('#locationDialog').open === true);
    assert.equal(await page.locator('#cityGrid .city-btn').count(), 20);
    assert.equal(await page.locator('#cityGrid .city-btn.is-current').innerText(), '上海');
    await page.locator('#geoBtn').click();
    await page.waitForFunction(() => document.querySelector('#locationLabel').textContent === '我的位置');
    assert.equal(await page.locator('#locationDialog').evaluate((dialog) => dialog.open), false);
    assert.equal(await page.locator('#locationNote').innerText(), '定位');
    assert.match(await page.locator('#locationBtn').getAttribute('title'), /39\.9042°N 116\.4074°E/);
    assert.ok(requests.some((url) => url.includes('latitude=39.9042') && url.includes('longitude=116.4074')));
    await waitForAqi(page);

    await page.locator('#locationBtn').click();
    await page.locator('#cityGrid button[data-city="北京"]').click();
    await page.waitForFunction(() => document.querySelector('#locationLabel').textContent === '北京');
    assert.equal(await page.locator('#locationDialog').evaluate((dialog) => dialog.open), false);
    assert.equal(await page.locator('#locationNote').innerText(), '预设');
    await waitForAqi(page);
    const savedPreset = await page.evaluate(() => JSON.parse(localStorage.getItem('heliolog.v1.location')));
    assert.equal(savedPreset.name, '北京');
    assert.equal(savedPreset.source, 'preset');

    await page.locator('#locationBtn').click();
    await page.locator('.coord-details summary').click();
    await page.locator('#coordName').fill('测试机位');
    await page.locator('#coordLat').fill('95');
    await page.locator('#coordLon').fill('120');
    await page.locator('#coordForm button[type="submit"]').click();
    assert.equal(await page.locator('#locationDialog').evaluate((dialog) => dialog.open), true);
    assert.match(await page.locator('#coordError').innerText(), /有效的纬度/);
    assert.equal(await page.locator('#coordLat').evaluate((input) => input.classList.contains('invalid')), true);
    assert.equal(await page.locator('#locationDialog').evaluate((dialog) => dialog.open), true);

    await page.locator('#coordLat').fill('30.5');
    await page.locator('#coordLon').fill('114.2');
    await page.locator('#coordForm button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelector('#locationLabel').textContent === '测试机位');
    assert.equal(await page.locator('#coordError').innerText(), '');
    assert.equal(await page.locator('#locationDialog').evaluate((dialog) => dialog.open), false);
    assert.match(await page.locator('#locationBtn').getAttribute('title'), /30\.5000°N 114\.2000°E/);
    await waitForAqi(page);
    assert.ok(requests.some((url) => url.includes('latitude=30.5') && url.includes('longitude=114.2')));
    const savedCustom = await page.evaluate(() => JSON.parse(localStorage.getItem('heliolog.v1.location')));
    assert.equal(savedCustom.lat, 30.5);
    assert.equal(savedCustom.lon, 114.2);
    assert.equal(savedCustom.timezone, 'Asia/Shanghai');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForAqi(page);
    assert.equal(await page.locator('#locationLabel').innerText(), '测试机位');
    assert.equal(await page.locator('#locationNote').innerText(), '自定义');
    assert.equal(await page.locator('#aodValue').innerText(), '0.28');
    assert.deepEqual(errors, []);
    console.log('  geolocation, presets, coordinate validation and persistence: ok');
  } catch (error) {
    await page.screenshot({ path: join(ARTIFACTS, 'location-failure.png'), fullPage: true }).catch(() => {});
    console.error('Location errors:', errors);
    throw error;
  } finally {
    await context.close();
  }
}

function intersectsHorizontally(rect, width) {
  return rect.width > 0 && rect.height > 0 && rect.left >= -1 && rect.right <= width + 1;
}

async function mobileScenario(browser) {
  const requests = [];
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await installMockApis(context, requests);
  await augmentOrientation(context);
  const { page, errors } = await bootPage(context);

  try {
    await mkdir(ARTIFACTS, { recursive: true });
    const portraitMetrics = await page.evaluate(() => {
      const hero = document.querySelector('.dashboard-hero');
      const heroRect = hero.getBoundingClientRect();
      const columns = getComputedStyle(hero).gridTemplateColumns.split(' ').filter(Boolean).length;
      const rects = ['#orientationCard', '.compass-card', '#lightCard', '#aodCard', '#windowsCard']
        .map((selector) => {
          const r = document.querySelector(selector).getBoundingClientRect();
          return { selector, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        });
      return {
        columns,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        rects,
        sensorHeight: document.querySelector('#sensorBtn').getBoundingClientRect().height,
        demoHeight: document.querySelector('#demoBtn').getBoundingClientRect().height,
        scrollHeight: document.documentElement.scrollHeight,
      };
    });
    assert.equal(portraitMetrics.columns, 1);
    assert.ok(portraitMetrics.overflow <= 1, `portrait horizontal overflow: ${portraitMetrics.overflow}`);
    for (const rect of portraitMetrics.rects) assert.ok(intersectsHorizontally(rect, 390), JSON.stringify(rect));
    assert.ok(portraitMetrics.sensorHeight >= 44, `sensor tap target ${portraitMetrics.sensorHeight}`);
    assert.ok(portraitMetrics.demoHeight >= 44, `demo tap target ${portraitMetrics.demoHeight}`);

    await page.locator('#sensorBtn').tap();
    await page.waitForFunction(() => document.querySelector('#sensorState').dataset.state === 'requesting');
    await fireOrientation(page, { alpha: 158, beta: 102, gamma: 0 });
    await page.waitForFunction(() => document.querySelector('#headingValue').textContent === '202');
    assert.equal(await page.locator('#pitchValue').innerText(), '+12.0');
    assert.equal(await page.locator('#sensorStateText').innerText(), '方向在线');
    await page.waitForTimeout(120);
    await page.screenshot({ path: join(SHOTS, 'preview-mobile-portrait.png'), fullPage: false });
    await page.screenshot({ path: join(ARTIFACTS, 'mobile-portrait-full.png'), fullPage: true });

    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(180);
    const landscapeMetrics = await page.evaluate(() => {
      const hero = document.querySelector('.dashboard-hero');
      const h = hero.getBoundingClientRect();
      const header = document.querySelector('.site-header').getBoundingClientRect();
      const cardSelectors = ['#orientationCard', '.compass-card', '#lightCard'];
      const cards = cardSelectors.map((selector) => {
        const r = document.querySelector(selector).getBoundingClientRect();
        return { selector, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      });
      const btn = document.querySelector('#calibrateBtn').getBoundingClientRect();
      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        header: { top: header.top, bottom: header.bottom, height: header.height },
        hero: { top: h.top, bottom: h.bottom, height: h.height },
        cards,
        calibrate: { left: btn.left, right: btn.right, top: btn.top, bottom: btn.bottom, width: btn.width, height: btn.height },
        scrollHeight: document.documentElement.scrollHeight,
      };
    });
    assert.deepEqual(landscapeMetrics.viewport, { width: 844, height: 390 });
    assert.ok(landscapeMetrics.overflow <= 1, `landscape horizontal overflow: ${landscapeMetrics.overflow}`);
    assert.ok(landscapeMetrics.header.height <= 56, `landscape header height ${landscapeMetrics.header.height}`);
    for (const rect of landscapeMetrics.cards) {
      assert.ok(rect.width > 150 && rect.height > 260, JSON.stringify(rect));
      assert.ok(rect.top >= landscapeMetrics.header.bottom - 1, JSON.stringify(rect));
      assert.ok(rect.bottom <= 390 + 1, `card below landscape viewport: ${JSON.stringify(rect)}`);
    }
    assert.ok(landscapeMetrics.cards[0].left < landscapeMetrics.cards[1].left);
    assert.ok(landscapeMetrics.cards[1].left < landscapeMetrics.cards[2].left);
    assert.ok(Math.abs(landscapeMetrics.cards[0].top - landscapeMetrics.cards[2].top) < 3);
    assert.ok(landscapeMetrics.calibrate.top >= 0 && landscapeMetrics.calibrate.bottom <= 390);
    assert.ok(landscapeMetrics.calibrate.width >= 40 && landscapeMetrics.calibrate.height >= 30);
    assert.ok(landscapeMetrics.hero.bottom <= 390 + 1, `hero extends below landscape viewport: ${JSON.stringify(landscapeMetrics.hero)}`);

    await page.screenshot({ path: join(SHOTS, 'preview-mobile-landscape.png'), fullPage: false });
    await page.screenshot({ path: join(ARTIFACTS, 'mobile-landscape-full.png'), fullPage: true });

    await page.locator('#calibrateBtn').tap();
    assert.equal(await page.locator('#pitchValue').innerText(), '0.0');
    assert.equal(await page.locator('#calibrationFlag').isVisible(), true);
    assert.deepEqual(errors, []);
    console.log('  mobile portrait, 844×390 landscape first viewport and tap calibration: ok');
  } catch (error) {
    await page.screenshot({ path: join(ARTIFACTS, 'mobile-failure.png'), fullPage: true }).catch(() => {});
    console.error('Mobile errors:', errors);
    throw error;
  } finally {
    await context.close();
  }
}

async function offlineScenario(browser) {
  const requests = [];
  const context = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'reduce',
    serviceWorkers: 'allow',
  });
  await installMockApis(context, requests);
  await augmentOrientation(context);
  const { page } = await bootPage(context);
  try {
    await page.waitForFunction(
      () => !!navigator.serviceWorker.controller,
      null,
      { timeout: 10000 },
    );
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      const cache = await caches.open(keys.find((key) => key.startsWith('heliolog-shell-')));
      return {
        keys,
        urls: (await cache.keys()).map((request) => new URL(request.url).pathname),
      };
    });
    assert.ok(cached.keys.some((key) => key.startsWith('heliolog-shell-v')));
    for (const asset of ['/index.html', '/styles.css', '/js/app.js', '/js/math.js', '/manifest.webmanifest']) {
      const assetPath = `${BASE_PATH}${asset}`;
      assert.ok(cached.urls.includes(assetPath), `service worker cache missing ${assetPath}: ${cached.urls.join(', ')}`);
    }

    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
    await waitForAqi(page, '微浊');
    assert.equal(await page.title(), '逐光 HELIOLOG · 拍摄光线仪表');
    assert.equal(await page.locator('#aodValue').innerText(), '0.28');
    assert.equal(await page.locator('#dialTicks line').count(), 72);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.site-header')).position), 'sticky');
    assert.equal(await page.locator('#sensorBtn').isVisible(), true);
    console.log('  service worker app shell + offline reload with cached data: ok');
  } catch (error) {
    await page.screenshot({ path: join(ARTIFACTS, 'offline-failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await context.setOffline(false).catch(() => {});
    await context.close();
  }
}

async function responsiveMatrixScenario(browser) {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await installMockApis(context, []);
  await augmentOrientation(context);
  const { page, errors } = await bootPage(context);
  try {
    const landscapeSizes = [
      [932, 430], [844, 390], [780, 360], [740, 360], [667, 375], [640, 360],
    ];
    for (const [width, height] of landscapeSizes) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(120);
      const metrics = await page.evaluate(() => {
        const rect = (selector) => {
          const r = document.querySelector(selector).getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        };
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          header: rect('.site-header'),
          hero: rect('.dashboard-hero'),
          cards: ['#orientationCard', '.compass-card', '#lightCard'].map(rect),
          calibrate: rect('#calibrateBtn'),
          sensor: rect('#sensorBtn'),
          demo: rect('#demoBtn'),
        };
      });
      const tag = `${width}×${height}`;
      assert.ok(metrics.overflow <= 1, `${tag} horizontal overflow: ${metrics.overflow}`);
      assert.ok(metrics.header.height <= 56, `${tag} header height: ${metrics.header.height}`);
      assert.ok(metrics.hero.bottom <= height + 1, `${tag} hero bottom: ${metrics.hero.bottom}`);
      assert.ok(metrics.cards.every((card) => card.width >= 140 && card.height >= 250), `${tag} card size: ${JSON.stringify(metrics.cards)}`);
      assert.ok(metrics.cards.every((card) => card.top >= metrics.header.bottom - 1 && card.bottom <= height + 1), `${tag} cards outside viewport: ${JSON.stringify(metrics.cards)}`);
      assert.ok(metrics.cards[0].left < metrics.cards[1].left && metrics.cards[1].left < metrics.cards[2].left, `${tag} cards not in three columns`);
      assert.ok(Math.abs(metrics.cards[0].top - metrics.cards[2].top) < 3, `${tag} cards not horizontally aligned`);
      assert.ok(metrics.calibrate.bottom <= height && metrics.calibrate.height >= 30, `${tag} calibrate target: ${JSON.stringify(metrics.calibrate)}`);
      assert.ok(metrics.sensor.bottom <= height && metrics.sensor.height >= 30, `${tag} sensor target: ${JSON.stringify(metrics.sensor)}`);
      assert.ok(metrics.demo.bottom <= height && metrics.demo.height >= 30, `${tag} demo target: ${JSON.stringify(metrics.demo)}`);
    }

    for (const [width, height] of [[390, 844], [360, 800], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(120);
      const metrics = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        sensorHeight: document.querySelector('#sensorBtn').getBoundingClientRect().height,
        demoHeight: document.querySelector('#demoBtn').getBoundingClientRect().height,
        calibrateHeight: document.querySelector('#calibrateBtn').getBoundingClientRect().height,
        topbarWidth: document.querySelector('.topbar').getBoundingClientRect().width,
      }));
      const tag = `${width}×${height}`;
      assert.ok(metrics.overflow <= 1, `${tag} horizontal overflow: ${metrics.overflow}`);
      assert.ok(metrics.sensorHeight >= 44 && metrics.demoHeight >= 44 && metrics.calibrateHeight >= 44, `${tag} portrait tap target: ${JSON.stringify(metrics)}`);
      assert.ok(metrics.topbarWidth <= width, `${tag} top bar wider than viewport: ${metrics.topbarWidth}`);
    }
    assert.deepEqual(errors, []);
    console.log('  responsive matrix: 932×430 down to 640×360 landscape and 320px portrait: ok');
  } finally {
    await context.close();
  }
}

async function verifyStaticAssets() {
  const manifest = JSON.parse(await readFile(join(ROOT, 'public', 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
  for (const file of [
    'public/index.html', 'public/styles.css', 'public/js/app.js', 'public/js/math.js',
    'public/sw.js', 'public/manifest.webmanifest', 'public/assets/favicon.svg',
    'public/assets/icon-192.png', 'public/assets/icon-512.png',
    '.github/workflows/pages.yml', 'README.md',
  ]) {
    assert.ok(existsSync(join(ROOT, file)), `missing static asset: ${file}`);
  }
}

async function main() {
  if (!executablePath) {
    throw new Error('No local Edge/Chrome found. Set BROWSER_PATH to run browser checks.');
  }
  await verifyStaticAssets();
  await mkdir(SHOTS, { recursive: true });
  await mkdir(ARTIFACTS, { recursive: true });
  const server = await startLocalServer();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--force-device-scale-factor=1', '--hide-scrollbars'],
  });
  try {
    console.log(`Browser checks with ${executablePath}`);
    await desktopScenario(browser);
    await locationScenario(browser);
    await mobileScenario(browser);
    await responsiveMatrixScenario(browser);
    await offlineScenario(browser);
    console.log('All browser checks passed.');
  } finally {
    await browser.close();
    server.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
