import {
  AOD_LEVELS,
  DEG,
  LIGHT_GRADES,
  RAD,
  cameraAttitudeFromQuat,
  cardinal16,
  clamp,
  classifyAod,
  classifyLight,
  iosAlphaOffsetRadians,
  lightQuality,
  normalize180,
  normalize360,
  quatFromEuler,
  slerp,
  solarDay,
  solarPosition,
  sunSide,
} from './math.js';

/* ------------------------------------------------------------------ */
/* Constants and tiny utilities                                        */
/* ------------------------------------------------------------------ */

const SVG_NS = 'http://www.w3.org/2000/svg';
const STORAGE_PREFIX = 'heliolog.v1.';
const STORAGE_KEYS = {
  location: `${STORAGE_PREFIX}location`,
  prefs: `${STORAGE_PREFIX}prefs`,
};
const CACHE_TTL = {
  aqi: 15 * 60 * 1000,
  weather: 10 * 60 * 1000,
};
const AQI_BASE = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const WEATHER_BASE = 'https://api.open-meteo.com/v1/forecast';
const SENSOR_TIMEOUT_MS = 3400;

const DEFAULT_LOCATION = Object.freeze({
  name: '上海',
  note: '示例坐标',
  lat: 31.2304,
  lon: 121.4737,
  timezone: 'Asia/Shanghai',
  source: 'sample',
});
const DEFAULT_PREFS = Object.freeze({ headingTrim: 0, fov: 73 });

const CITIES = [
  { name: '上海', lat: 31.2304, lon: 121.4737, timezone: 'Asia/Shanghai' },
  { name: '北京', lat: 39.9042, lon: 116.4074, timezone: 'Asia/Shanghai' },
  { name: '广州', lat: 23.1291, lon: 113.2644, timezone: 'Asia/Shanghai' },
  { name: '深圳', lat: 22.5431, lon: 114.0579, timezone: 'Asia/Shanghai' },
  { name: '杭州', lat: 30.2741, lon: 120.1551, timezone: 'Asia/Shanghai' },
  { name: '成都', lat: 30.5728, lon: 104.0668, timezone: 'Asia/Shanghai' },
  { name: '武汉', lat: 30.5928, lon: 114.3055, timezone: 'Asia/Shanghai' },
  { name: '西安', lat: 34.3416, lon: 108.9398, timezone: 'Asia/Shanghai' },
  { name: '重庆', lat: 29.563, lon: 106.5516, timezone: 'Asia/Shanghai' },
  { name: '昆明', lat: 25.0389, lon: 102.7183, timezone: 'Asia/Shanghai' },
  { name: '拉萨', lat: 29.65, lon: 91.1, timezone: 'Asia/Shanghai' },
  { name: '三亚', lat: 18.2528, lon: 109.5119, timezone: 'Asia/Shanghai' },
  { name: '香港', lat: 22.3193, lon: 114.1694, timezone: 'Asia/Hong_Kong' },
  { name: '台北', lat: 25.033, lon: 121.5654, timezone: 'Asia/Taipei' },
  { name: '东京', lat: 35.6762, lon: 139.6503, timezone: 'Asia/Tokyo' },
  { name: '新加坡', lat: 1.3521, lon: 103.8198, timezone: 'Asia/Singapore' },
  { name: '悉尼', lat: -33.8688, lon: 151.2093, timezone: 'Australia/Sydney' },
  { name: '伦敦', lat: 51.5074, lon: -0.1278, timezone: 'Europe/London' },
  { name: '纽约', lat: 40.7128, lon: -74.006, timezone: 'America/New_York' },
  { name: '洛杉矶', lat: 34.0522, lon: -118.2437, timezone: 'America/Los_Angeles' },
];

const CARDINAL8 = [
  { zh: '北', en: 'N' },
  { zh: '东北', en: 'NE' },
  { zh: '东', en: 'E' },
  { zh: '东南', en: 'SE' },
  { zh: '南', en: 'S' },
  { zh: '西南', en: 'SW' },
  { zh: '西', en: 'W' },
  { zh: '西北', en: 'NW' },
];

const WINDOW_META = [
  { key: 'morningBlue', name: '晨间蓝调', english: 'MORNING BLUE', range: '−6° → −4°', kind: 'blue' },
  { key: 'morningGolden', name: '晨间黄金', english: 'MORNING GOLD', range: '−4° → +6°', kind: 'golden' },
  { key: 'eveningGolden', name: '晚间黄金', english: 'EVENING GOLD', range: '+6° → −4°', kind: 'golden' },
  { key: 'eveningBlue', name: '晚间蓝调', english: 'EVENING BLUE', range: '−4° → −6°', kind: 'blue' },
];

const els = Object.fromEntries(
  [
    'clockDate', 'clockTime', 'locationBtn', 'locationLabel', 'locationNote', 'settingsBtn',
    'orientationCard', 'sensorState', 'sensorStateText', 'headingValue', 'headingDegree',
    'headingCardinal', 'headingCardinalEn', 'headingCaption', 'calibrationFlag', 'pitchValue',
    'pitchDegree', 'pitchDirection', 'calibrateBtn', 'resetPitchBtn', 'pitchMarker', 'sensorBtn',
    'sensorBtnText', 'demoBtn', 'sensorHint', 'solarCompass', 'dialDesc', 'cameraSector',
    'cameraArc', 'worldRing', 'dialTicks', 'relArc', 'sunRotor', 'dialHint', 'lightCard',
    'lightGrade', 'lightEnglish', 'sunSide', 'lightDescription', 'relValue', 'relDegree',
    'relCaption', 'gradeMeter', 'gradeMarker', 'sunAz', 'sunAzCardinal', 'sunAlt', 'sunQuality',
    'aodCard', 'refreshBtn', 'aodValue', 'aodGrade', 'aodEnglish', 'aodSpark', 'aodSparkline',
    'aodTrend', 'aodMeter', 'aodMarker', 'aodScale', 'aodNote', 'aodStatus', 'cloudValue',
    'cloudNote', 'visibilityValue', 'visibilityNote', 'humidityValue', 'humidityNote',
    'sunriseTime', 'sunsetTime', 'nextWindow', 'dayRail', 'windowList', 'aboutBtn',
    'locationDialog', 'geoBtn', 'geoBtnText', 'locationFeedback', 'cityGrid', 'coordForm',
    'coordName', 'coordLat', 'coordLon', 'coordError', 'settingsDialog', 'settingsPitchState',
    'settingsCalibrate', 'settingsResetPitch', 'headingTrim', 'headingTrimOutput',
    'headingTrimReset', 'fovRange', 'fovOutput', 'settingsInfoBtn', 'infoDialog', 'infoGrades',
    'infoAodLevels', 'toast', 'toastText',
  ].map((id) => [id, document.getElementById(id)]),
);

const state = {
  now: Date.now(),
  location: { ...DEFAULT_LOCATION },
  timezone: DEFAULT_LOCATION.timezone,
  prefs: { ...DEFAULT_PREFS },
  sun: null,
  day: null,
  att: { valid: false, headingRaw: null, elevationRaw: null, headingUnstable: false, dirty: false },
  pitchOffset: 0,
  sensor: {
    mode: 'idle', error: null, source: null, gotReading: false, waitTimer: null,
    quat: null, lastQuatAt: 0, iosOffset: null, accuracy: null, hasAbsolute: false,
    demoStart: 0, handlers: null, uiKey: '',
  },
  aqi: { status: 'idle', data: null, source: null, savedAt: 0, stale: false, error: null },
  weather: { status: 'idle', data: null, source: null, savedAt: 0, stale: false, error: null },
  loadingData: false,
  dataGeneration: 0,
  lastRefreshAttempt: 0,
};

let locating = false;
let toastTimer = null;
let toastHideTimer = null;
let lastAttitudeFrame = 0;
let rafStarted = false;

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function numberOf(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function roundTo(value, digits) {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

function fmtNum(value, digits = 1) {
  if (!Number.isFinite(value)) return '—';
  const r = roundTo(value, digits);
  return r < 0 ? `−${Math.abs(r).toFixed(digits)}` : r.toFixed(digits);
}

function fmtSigned(value, digits = 1) {
  if (!Number.isFinite(value)) return '—';
  const r = roundTo(value, digits);
  if (r === 0) return (0).toFixed(digits);
  return `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(digits)}`;
}

function formatAod(value) {
  if (!Number.isFinite(value)) return '—';
  const digits = Math.abs(value) >= 10 ? 1 : 2;
  return roundTo(value, digits).toFixed(digits);
}

function cardinal8(deg) {
  const index = Math.round(normalize360(deg) / 45) % 8;
  return CARDINAL8[index];
}

function readStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeStorage(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* Storage may be disabled; the page still works for the current session. */
  }
}

function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function isValidTimezone(timezone) {
  if (!timezone || typeof timezone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function sanitizeLocation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lat = numberOf(raw.lat);
  const lon = numberOf(raw.lon);
  if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  const source = ['sample', 'geolocation', 'preset', 'custom'].includes(raw.source) ? raw.source : 'custom';
  const accuracy = numberOf(raw.accuracy);
  return {
    name: String(raw.name || '自定义坐标').trim().slice(0, 24) || '自定义坐标',
    note: String(raw.note || '').slice(0, 40),
    lat,
    lon,
    timezone: isValidTimezone(raw.timezone) ? raw.timezone : null,
    source,
    ...(accuracy !== null && source === 'geolocation' ? { accuracy: Math.round(accuracy) } : {}),
  };
}

function sanitizePrefs(raw) {
  const prefs = { ...DEFAULT_PREFS };
  if (raw && typeof raw === 'object') {
    const trim = numberOf(raw.headingTrim);
    const fov = numberOf(raw.fov);
    if (trim !== null) prefs.headingTrim = clamp(Math.round(trim), -30, 30);
    if (fov !== null) prefs.fov = clamp(Math.round(fov), 35, 110);
  }
  return prefs;
}

function saveLocation(location) {
  writeStorage(STORAGE_KEYS.location, {
    name: location.name,
    note: location.note,
    lat: location.lat,
    lon: location.lon,
    timezone: location.timezone,
    source: location.source,
    ...(location.accuracy !== undefined ? { accuracy: location.accuracy } : {}),
  });
}

function savePrefs() {
  writeStorage(STORAGE_KEYS.prefs, state.prefs);
}

/* ------------------------------------------------------------------ */
/* Clock and date formatting                                           */
/* ------------------------------------------------------------------ */

const dtfCache = new Map();

function dateFormatter(timezone, options) {
  const key = `${timezone}|${JSON.stringify(options)}`;
  let formatter = dtfCache.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, ...options });
    dtfCache.set(key, formatter);
  }
  return formatter;
}

function partsOf(date, timezone, options) {
  const map = {};
  for (const part of dateFormatter(timezone, options).formatToParts(date)) map[part.type] = part.value;
  return map;
}

function formatTime(date, timezone = state.timezone) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '—';
  const p = partsOf(date, timezone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${p.hour}:${p.minute}`;
}

function formatClockTime(date, timezone) {
  const p = partsOf(date, timezone, {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  return `${p.hour}:${p.minute}:${p.second}`;
}

function formatClockDate(date, timezone) {
  const p = partsOf(date, timezone, { month: '2-digit', day: '2-digit', weekday: 'short' });
  return `${p.month}.${p.day} ${p.weekday.toUpperCase()}`;
}

function updateClock() {
  const date = new Date(state.now);
  setText(els.clockDate, formatClockDate(date, state.timezone));
  setText(els.clockTime, formatClockTime(date, state.timezone));
}

function recomputeSky() {
  const date = new Date(state.now);
  state.sun = solarPosition(date, state.location.lat, state.location.lon);
  state.day = solarDay(date, state.location.lat, state.location.lon);
}

/* ------------------------------------------------------------------ */
/* Toast & dialogs                                                     */
/* ------------------------------------------------------------------ */

function showToast(message, kind = 'info') {
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  els.toast.dataset.kind = kind;
  setText(els.toastText, message);
  els.toast.hidden = false;
  requestAnimationFrame(() => els.toast.classList.add('is-visible'));
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('is-visible');
    toastHideTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 260);
  }, 3600);
}

function syncBodyModal() {
  document.body.classList.toggle('modal-open', !!document.querySelector('dialog[open]'));
}

function openDialog(dialog) {
  for (const other of document.querySelectorAll('dialog[open]')) {
    if (other !== dialog) other.close();
  }
  if (!dialog.open) dialog.showModal();
  document.body.classList.add('modal-open');
}

function closeDialog(dialog) {
  if (dialog && dialog.open) dialog.close();
}

/* ------------------------------------------------------------------ */
/* Location                                                            */
/* ------------------------------------------------------------------ */

function updateLocationUI() {
  const loc = state.location;
  const note = { sample: '示例', geolocation: '定位', preset: '预设', custom: '自定义' }[loc.source] || '位置';
  setText(els.locationLabel, loc.name);
  setText(els.locationNote, note);
  els.locationBtn.dataset.source = loc.source;
  const ns = loc.lat >= 0 ? 'N' : 'S';
  const ew = loc.lon >= 0 ? 'E' : 'W';
  const coords = `${Math.abs(loc.lat).toFixed(4)}°${ns} ${Math.abs(loc.lon).toFixed(4)}°${ew}`;
  const accuracy = loc.accuracy !== undefined ? ` · 定位精度约 ±${loc.accuracy} m` : '';
  els.locationBtn.title = `拍摄位置：${loc.name} · ${coords}${accuracy} · ${state.timezone}`;
  els.locationBtn.setAttribute('aria-label', `切换拍摄位置，当前为${loc.name}，${note}`);
}

function renderCityGrid() {
  const fragment = document.createDocumentFragment();
  for (const city of CITIES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'city-btn';
    button.dataset.city = city.name;
    button.textContent = city.name;
    button.title = `${city.name} · ${city.lat.toFixed(2)}°, ${city.lon.toFixed(2)}°`;
    const current = state.location.name === city.name
      && Math.abs(state.location.lat - city.lat) < 0.01
      && Math.abs(state.location.lon - city.lon) < 0.01;
    button.classList.toggle('is-current', current);
    button.setAttribute('aria-pressed', current ? 'true' : 'false');
    fragment.append(button);
  }
  els.cityGrid.replaceChildren(fragment);
}

function openLocationDialog() {
  els.locationFeedback.dataset.kind = '';
  setText(els.locationFeedback, '');
  setText(els.coordError, '');
  renderCityGrid();
  openDialog(els.locationDialog);
}

function setGeoState(loading) {
  locating = loading;
  els.geoBtn.disabled = loading;
  setText(els.geoBtnText, loading ? '正在获取位置…' : '使用我的位置');
}

function setLocationFeedback(text, kind = '') {
  els.locationFeedback.dataset.kind = kind;
  setText(els.locationFeedback, text);
}

function selectLocation(next, { announce = true, close = true, persist = true } = {}) {
  const loc = sanitizeLocation({ ...next, timezone: next.timezone || browserTimezone() });
  if (!loc) {
    showToast('这组位置坐标无效，请检查后再试。', 'error');
    return;
  }
  state.dataGeneration += 1;
  state.location = loc;
  state.timezone = loc.timezone || browserTimezone();
  state.aqi = { status: 'idle', data: null, source: null, savedAt: 0, stale: false, error: null };
  state.weather = { status: 'idle', data: null, source: null, savedAt: 0, stale: false, error: null };
  state.loadingData = false;
  state.lastRefreshAttempt = 0;
  if (persist) {
    if (loc.source === 'sample') removeStorage(STORAGE_KEYS.location);
    else saveLocation(loc);
  }
  recomputeSky();
  updateLocationUI();
  renderCityGrid();
  renderVisuals();
  renderDataViews();
  if (close && els.locationDialog.open) els.locationDialog.close();
  refreshData({ force: false, announce: false });
  if (announce) showToast(`已切换到${loc.name} · 正在更新当地读数`);
}

function useMyLocation() {
  if (locating) return;
  if (!('geolocation' in navigator)) {
    setLocationFeedback('此浏览器不支持定位，请选择城市或输入坐标。', 'error');
    return;
  }
  if (!window.isSecureContext) {
    setLocationFeedback('浏览器定位需要 HTTPS 或 localhost，请确认页面是通过安全连接打开的。', 'error');
    return;
  }
  setGeoState(true);
  setLocationFeedback('正在请求浏览器定位授权…');
  navigator.geolocation.getCurrentPosition(
    (position) => {
      setGeoState(false);
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        setLocationFeedback('没有拿到有效的坐标，请重试或选择城市。', 'error');
        return;
      }
      selectLocation({
        name: '我的位置',
        note: '设备定位',
        lat,
        lon,
        timezone: browserTimezone(),
        source: 'geolocation',
        accuracy: Math.round(position.coords.accuracy || 0),
      }, { announce: true, close: true, persist: true });
    },
    (error) => {
      setGeoState(false);
      const message = error && error.code === 1
        ? '未获得定位权限。请在浏览器地址栏的站点设置里允许定位，或选择城市。'
        : error && error.code === 3
          ? '定位超时了，请重试，或直接选择城市与输入坐标。'
          : '暂时无法获取位置，请检查系统定位服务是否开启，或选择城市。';
      setLocationFeedback(message, 'error');
    },
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 120000 },
  );
}

async function autoLocateIfGranted() {
  if (readStorage(STORAGE_KEYS.location)) return;
  if (!navigator.geolocation || !navigator.permissions || !navigator.permissions.query) return;
  try {
    const permission = await navigator.permissions.query({ name: 'geolocation' });
    if (permission.state !== 'granted') return;
  } catch {
    return;
  }
  if (readStorage(STORAGE_KEYS.location)) return;
  navigator.geolocation.getCurrentPosition(
    (position) => {
      if (readStorage(STORAGE_KEYS.location)) return;
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      selectLocation({
        name: '我的位置',
        note: '设备定位',
        lat,
        lon,
        timezone: browserTimezone(),
        source: 'geolocation',
        accuracy: Math.round(position.coords.accuracy || 0),
      }, { announce: false, close: false, persist: true });
    },
    () => {},
    { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 },
  );
}

/* ------------------------------------------------------------------ */
/* Static visual structures                                            */
/* ------------------------------------------------------------------ */

function polarPoint(angleDeg, radius, cx = 190, cy = 190) {
  const a = angleDeg * RAD;
  return [cx + radius * Math.sin(a), cy - radius * Math.cos(a)];
}

function buildDialTicks() {
  const fragment = document.createDocumentFragment();
  for (let deg = 0; deg < 360; deg += 5) {
    const cardinal = deg % 90 === 0;
    const major = deg % 30 === 0;
    const mid = deg % 10 === 0;
    const length = cardinal ? 15 : major ? 10 : mid ? 6 : 3.5;
    const [x1, y1] = polarPoint(deg, 172);
    const [x2, y2] = polarPoint(deg, 172 - length);
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', x1.toFixed(2));
    line.setAttribute('y1', y1.toFixed(2));
    line.setAttribute('x2', x2.toFixed(2));
    line.setAttribute('y2', y2.toFixed(2));
    line.setAttribute('class', `dial-tick${cardinal ? ' is-cardinal' : major ? ' is-major' : mid ? ' is-mid' : ''}`);
    fragment.append(line);
  }
  const names = ['N', 'E', 'S', 'W'];
  for (let deg = 0; deg < 360; deg += 30) {
    const cardinal = deg % 90 === 0;
    const [x, y] = polarPoint(deg, cardinal ? 139 : 146);
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('x', x.toFixed(2));
    text.setAttribute('y', y.toFixed(2));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'central');
    text.setAttribute('class', `dial-label${cardinal ? ' dial-cardinal' : ''}${deg === 0 ? ' is-north' : ''}`);
    text.textContent = cardinal ? names[deg / 90] : String(deg).padStart(3, '0');
    fragment.append(text);
  }
  els.dialTicks.replaceChildren(fragment);
}

function updateCameraGeometry() {
  const half = state.prefs.fov * RAD / 2;
  const radius = 172;
  const x1 = 190 + radius * Math.sin(-half);
  const y1 = 190 - radius * Math.cos(half);
  const x2 = 190 + radius * Math.sin(half);
  const y2 = y1;
  const arc = `M${x1.toFixed(2)} ${y1.toFixed(2)} A${radius} ${radius} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  els.cameraSector.setAttribute('d', `M190 190 L${x1.toFixed(2)} ${y1.toFixed(2)} A${radius} ${radius} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`);
  els.cameraArc.setAttribute('d', arc);
}

function buildAodScale() {
  const positions = [0, 10, 20, 40, 70, 100];
  const labels = ['0', '.10', '.20', '.40', '.70', '1.0+'];
  const fragment = document.createDocumentFragment();
  labels.forEach((label, index) => {
    const span = document.createElement('span');
    span.style.left = `${positions[index]}%`;
    span.textContent = label;
    fragment.append(span);
  });
  els.aodScale.replaceChildren(fragment);
}

function appendInfoItem(container, name, code, description) {
  const item = document.createElement('div');
  item.className = 'info-item';
  const left = document.createElement('div');
  left.className = 'info-item-name';
  const strong = document.createElement('strong');
  strong.textContent = name;
  const codeEl = document.createElement('code');
  codeEl.textContent = code;
  left.append(strong, codeEl);
  const p = document.createElement('p');
  p.textContent = description;
  item.append(left, p);
  container.append(item);
}

function buildInfoLists() {
  const lightRanges = [
    '0° ≤ |Δ| < 30°', '30° ≤ |Δ| < 60°', '60° ≤ |Δ| < 120°',
    '120° ≤ |Δ| < 150°', '150° ≤ |Δ| ≤ 180°',
  ];
  els.infoGrades.replaceChildren();
  LIGHT_GRADES.forEach((grade, index) => {
    appendInfoItem(els.infoGrades, grade.name, lightRanges[index], grade.description);
  });
  const aodRanges = ['AOD < 0.10', '0.10 ≤ AOD < 0.20', '0.20 ≤ AOD < 0.40', '0.40 ≤ AOD < 0.70', 'AOD ≥ 0.70'];
  els.infoAodLevels.replaceChildren();
  AOD_LEVELS.forEach((level, index) => {
    appendInfoItem(els.infoAodLevels, level.name, aodRanges[index], level.note);
  });
}

/* ------------------------------------------------------------------ */
/* Sensor UI                                                           */
/* ------------------------------------------------------------------ */

function sensorPresentation() {
  const { mode, error, source } = state.sensor;
  if (mode === 'requesting') return { state: 'requesting', text: '等待方向数据' };
  if (mode === 'live') {
    if (source === 'relative') return { state: 'warning', text: '相对朝向' };
    if (source === 'ios-compass') return { state: 'live', text: '罗盘在线' };
    return { state: 'live', text: '方向在线' };
  }
  if (mode === 'demo') return { state: 'demo', text: '模拟姿态' };
  if (error === 'denied') return { state: 'error', text: '未获授权' };
  if (error === 'insecure') return { state: 'error', text: '需要 HTTPS' };
  if (error === 'unsupported') return { state: 'error', text: '设备不支持' };
  if (error === 'unavailable') return { state: 'error', text: '无方向数据' };
  return { state: 'idle', text: '传感器待启动' };
}

function sensorHintText() {
  const { mode, error, source } = state.sensor;
  if (mode === 'requesting') return '如出现权限提示，请选择允许读取动作与方向。';
  if (mode === 'live') {
    if (source === 'relative') return '设备只给出了相对朝向；请在设置中微调真北，或对照已知方位。';
    if (source === 'ios-compass') return '已结合罗盘推算绝对姿态；姿态只在此设备处理。';
    return '绝对方向已读取；姿态只在此设备处理。';
  }
  if (mode === 'demo') return '演示模式：当前为模拟姿态与运动，不代表真实传感器读数。';
  if (error === 'denied') return '未获得动作与方向权限，请在浏览器站点设置中允许，或使用模拟演示。';
  if (error === 'insecure') return '方向传感器需要 HTTPS 或 localhost，请通过安全连接打开页面。';
  if (error === 'unsupported') return '这个浏览器没有提供 DeviceOrientation，可改用手机浏览器。';
  if (error === 'unavailable') return '3 秒内没有收到方向数据。请确认设备有方向传感器，或选择模拟演示。';
  return '仅在点击后读取方向；姿态不会离开此设备。';
}

function updateSensorUI(force = false) {
  const s = state.sensor;
  const key = `${s.mode}|${s.error || ''}|${s.source || ''}|${s.gotReading ? 1 : 0}`;
  if (!force && key === s.uiKey) return;
  s.uiKey = key;
  const presentation = sensorPresentation();
  els.sensorState.dataset.state = presentation.state;
  setText(els.sensorStateText, presentation.text);
  els.orientationCard.classList.toggle('is-live', s.mode === 'live');
  els.orientationCard.classList.toggle('is-demo', s.mode === 'demo');
  const requesting = s.mode === 'requesting';
  els.sensorBtn.disabled = requesting;
  els.demoBtn.hidden = requesting || s.mode === 'live';
  els.sensorBtn.hidden = false;
  if (requesting) {
    els.sensorBtn.className = 'btn btn-primary';
    setText(els.sensorBtnText, '等待方向数据…');
  } else if (s.mode === 'live') {
    els.sensorBtn.className = 'btn btn-ghost';
    setText(els.sensorBtnText, '暂停方向读取');
  } else if (s.mode === 'demo') {
    els.sensorBtn.className = 'btn btn-ghost';
    setText(els.sensorBtnText, '尝试真实传感器');
    els.demoBtn.hidden = false;
    setText(els.demoBtn, '停止演示');
    els.demoBtn.className = 'btn btn-ghost';
  } else {
    els.sensorBtn.className = 'btn btn-primary';
    setText(els.sensorBtnText, s.error ? '重试方向传感器' : '开启方向传感器');
    setText(els.demoBtn, '模拟演示');
    els.demoBtn.className = 'btn btn-ghost';
  }
  const hint = sensorHintText();
  setText(els.sensorHint, hint);
  els.sensorHint.title = hint;
}

/* ------------------------------------------------------------------ */
/* Attitude → UI                                                       */
/* ------------------------------------------------------------------ */

function getHeading() {
  if (!state.att.valid || !Number.isFinite(state.att.headingRaw)) return null;
  return normalize360(state.att.headingRaw + state.prefs.headingTrim);
}

function getDisplayPitch() {
  if (!state.att.valid || !Number.isFinite(state.att.elevationRaw)) return null;
  return normalize180(state.att.elevationRaw - state.pitchOffset);
}

function renderOrientation() {
  const att = state.att;
  const heading = getHeading();
  const pitch = getDisplayPitch();
  els.orientationCard.classList.toggle('has-attitude', att.valid && pitch !== null);
  els.orientationCard.classList.toggle('has-heading', heading !== null);
  els.orientationCard.classList.toggle('is-unstable', att.headingUnstable && heading !== null);

  if (heading !== null) {
    const rounded = Math.round(heading) % 360;
    setText(els.headingValue, String(rounded).padStart(3, '0'));
    els.headingDegree.hidden = false;
    const c8 = cardinal8(rounded);
    setText(els.headingCardinal, c8.zh);
    setText(els.headingCardinalEn, c8.en);
    let caption = `镜头指向${c8.zh}（${c8.en}）`;
    if (state.sensor.source === 'relative') caption += ' · 相对朝向待对齐真北';
    if (att.headingUnstable) caption = '镜头接近垂直，保持上一有效朝向';
    setText(els.headingCaption, caption);
  } else {
    setText(els.headingValue, '--');
    els.headingDegree.hidden = true;
    setText(els.headingCardinal, att.valid ? '垂直视角' : '等待信号');
    setText(els.headingCardinalEn, att.valid ? 'ZENITH' : 'NO SIGNAL');
    setText(els.headingCaption, att.valid ? '镜头接近垂直，水平朝向暂不可用' : '开启方向传感器，读取镜头指向');
  }

  if (pitch !== null) {
    setText(els.pitchValue, fmtSigned(pitch, 1));
    setText(els.pitchDirection, pitch > 0.6 ? '仰' : pitch < -0.6 ? '俯' : '平');
    els.pitchMarker.style.left = `${clamp((pitch + 90) / 180 * 100, 0, 100).toFixed(2)}%`;
  } else {
    setText(els.pitchValue, '--');
    setText(els.pitchDirection, '');
    els.pitchMarker.style.left = '50%';
  }

  const calibrated = state.pitchOffset !== 0 && att.valid;
  els.calibrationFlag.hidden = !calibrated;
  els.resetPitchBtn.hidden = state.pitchOffset === 0;
  els.calibrateBtn.disabled = !att.valid;
  els.settingsCalibrate.disabled = !att.valid;
  els.settingsResetPitch.hidden = state.pitchOffset === 0;
  setText(els.calibrationFlag, '俯仰已归零');
  setText(
    els.settingsPitchState,
    !att.valid ? '传感器未开启' : calibrated ? '已校准 · 当前为相对俯仰' : '物理水平为 0°',
  );
}

function renderLight() {
  const sun = state.sun;
  const heading = getHeading();
  const alt = sun.altitude;
  const az = sun.azimuth;
  setText(els.sunAz, `${fmtNum(az, 1)}°`);
  const cardinal = cardinal16(az);
  setText(els.sunAzCardinal, `${cardinal.zh} ${cardinal.en}`);
  setText(els.sunAlt, `${fmtNum(alt, 1)}°`);
  const quality = lightQuality(alt);
  setText(els.sunQuality, quality.name);
  els.sunQuality.dataset.id = quality.id;

  if (heading !== null) {
    const rel = normalize180(az - heading);
    const grade = classifyLight(rel);
    const side = sunSide(rel);
    const night = alt < -0.833;
    els.lightCard.dataset.tone = grade.id;
    els.lightCard.classList.add('has-reading');
    setText(els.lightGrade, grade.name);
    setText(els.lightEnglish, grade.english);
    setText(els.sunSide, night ? '太阳位于地平线下' : side.label);
    setText(
      els.lightDescription,
      night
        ? '当前太阳已落到地平线下，没有直射光；这里的顺逆光分档只表示相对几何方位，供夜拍或转场规划参考。'
        : grade.description,
    );
    setText(els.relValue, fmtSigned(rel, 1));
    els.relDegree.hidden = false;
    setText(
      els.relCaption,
      rel > 0.05 ? '太阳在镜头右侧（顺时针）' : rel < -0.05 ? '太阳在镜头左侧（逆时针）' : '太阳与镜头同向',
    );
    els.gradeMeter.dataset.active = grade.id;
    els.gradeMeter.style.setProperty('--grade-position', `${clamp(Math.abs(rel) / 180 * 100, 0, 100).toFixed(2)}%`);
    els.gradeMeter.setAttribute('aria-label', `相对光位：${grade.name}，太阳相对镜头 ${fmtSigned(rel, 1)} 度，${side.label}`);
  } else {
    els.lightCard.dataset.tone = 'idle';
    els.lightCard.classList.remove('has-reading');
    setText(els.lightGrade, '等待朝向');
    setText(els.lightEnglish, 'ENABLE COMPASS');
    setText(els.sunSide, '—');
    setText(els.lightDescription, '开启方向传感器后，这里会把太阳放进镜头的坐标系，读出顺逆光与拍摄提示。');
    setText(els.relValue, '--');
    els.relDegree.hidden = true;
    setText(els.relCaption, '正值在右 · 负值在左');
    els.gradeMeter.dataset.active = 'none';
    els.gradeMeter.style.setProperty('--grade-position', '0%');
    els.gradeMeter.setAttribute('aria-label', '顺逆光等级，等待方向传感器');
  }
}

function updateDialHint() {
  const heading = getHeading();
  const mode = state.sensor.mode;
  let hint;
  if (mode === 'demo') {
    hint = heading !== null
      ? `演示姿态 · 视角扇区 ${state.prefs.fov}° 仅作参考`
      : '演示姿态 · 镜头接近垂直';
  } else if (mode === 'live') {
    if (heading === null) hint = '镜头接近垂直，水平朝向暂不可用';
    else if (state.sensor.source === 'relative') hint = '相对朝向 · 请在设置中校准真北';
    else hint = `视角扇区 ${state.prefs.fov}° 为参考 · 非实际取景框`;
  } else {
    hint = '开启后，让罗盘跟随你的镜头转动。';
  }
  setText(els.dialHint, hint);
  els.dialHint.title = hint;
}

function updateDial() {
  const heading = getHeading();
  const az = state.sun.azimuth;
  const hasHeading = heading !== null;
  els.solarCompass.classList.toggle('has-heading', hasHeading);
  const ringRotation = hasHeading ? -heading : 0;
  els.worldRing.setAttribute('transform', `rotate(${ringRotation.toFixed(2)} 190 190)`);
  const markerAngle = hasHeading ? normalize180(az - heading) : normalize360(az);
  els.sunRotor.setAttribute('transform', `rotate(${markerAngle.toFixed(2)} 190 190)`);

  if (hasHeading) {
    const rel = normalize180(az - heading);
    let d = '';
    if (Math.abs(rel) >= 0.6) {
      const [sx, sy] = polarPoint(0, 116);
      const [ex, ey] = polarPoint(rel, 116);
      d = `M ${sx.toFixed(2)} ${sy.toFixed(2)} A 116 116 0 0 ${rel >= 0 ? 1 : 0} ${ex.toFixed(2)} ${ey.toFixed(2)}`;
    }
    els.relArc.setAttribute('d', d);
    const direction = rel > 0.05 ? '右侧' : rel < -0.05 ? '左侧' : '正前方';
    setText(
      els.dialDesc,
      `镜头朝${cardinal8(heading).zh} ${Math.round(heading)}°。青柠色扇区表示约 ${state.prefs.fov}° 水平参考视角；太阳在镜头${direction} ${Math.abs(rel).toFixed(0)}°。`,
    );
  } else {
    els.relArc.setAttribute('d', '');
    setText(els.dialDesc, '尚未读取镜头朝向。读取后，罗盘会同时显示镜头的参考视角扇区、太阳方位与相对角度。');
  }
}

function renderVisuals() {
  renderOrientation();
  renderLight();
  updateDial();
  updateDialHint();
}

/* ------------------------------------------------------------------ */
/* Sensor sessions                                                     */
/* ------------------------------------------------------------------ */

const isIOSDevice = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function clearSensorWaitTimer() {
  if (state.sensor.waitTimer !== null) {
    clearTimeout(state.sensor.waitTimer);
    state.sensor.waitTimer = null;
  }
}

function detachOrientationListeners() {
  const handlers = state.sensor.handlers;
  if (!handlers) return;
  window.removeEventListener('deviceorientationabsolute', handlers.absolute, true);
  window.removeEventListener('deviceorientation', handlers.orientation, true);
  state.sensor.handlers = null;
}

function resetAttitude() {
  state.att = { valid: false, headingRaw: null, elevationRaw: null, headingUnstable: false, dirty: false };
  state.pitchOffset = 0;
}

function stopSensorSession({ announce = false } = {}) {
  const wasDemo = state.sensor.mode === 'demo';
  const wasLive = state.sensor.mode === 'live';
  clearSensorWaitTimer();
  detachOrientationListeners();
  Object.assign(state.sensor, {
    mode: 'idle', error: null, source: null, gotReading: false, waitTimer: null,
    quat: null, lastQuatAt: 0, iosOffset: null, accuracy: null, hasAbsolute: false,
    handlers: null, uiKey: '',
  });
  resetAttitude();
  updateSensorUI(true);
  renderVisuals();
  if (announce) showToast(wasDemo ? '模拟演示已停止' : wasLive ? '方向读取已暂停' : '已停止读取方向');
}

function updateDemoAttitude(timestamp) {
  const s = state.sensor;
  if (s.mode !== 'demo') return;
  const t = (timestamp - s.demoStart) / 1000;
  const relative = 72 + 7 * Math.sin(t * 0.23);
  state.att.headingRaw = normalize360(state.sun.azimuth - relative);
  state.att.elevationRaw = 6 + 9 * Math.sin(t * 0.3);
  state.att.valid = true;
  state.att.headingUnstable = false;
  state.att.dirty = true;
}

function startDemo() {
  if (state.sensor.mode === 'demo') {
    stopSensorSession({ announce: true });
    return;
  }
  stopSensorSession({ announce: false });
  state.sensor.mode = 'demo';
  state.sensor.source = 'demo';
  state.sensor.demoStart = performance.now();
  state.sensor.error = null;
  updateDemoAttitude(state.sensor.demoStart);
  updateSensorUI(true);
  renderVisuals();
  showToast('已进入模拟演示 · 使用模拟姿态，不是真实传感器读数');
}

function failSensor(reason) {
  stopSensorSession({ announce: false });
  state.sensor.error = reason;
  updateSensorUI(true);
  renderVisuals();
  const messages = {
    insecure: '方向传感器需要 HTTPS 或 localhost，请通过安全连接打开页面。',
    unsupported: '这个浏览器没有提供方向传感器接口，可改用手机浏览器。',
    denied: '未获得动作与方向权限。请在浏览器站点设置中允许后重试。',
  };
  showToast(messages[reason] || '无法开启方向传感器，请稍后重试。', 'error');
}

async function startSensor() {
  if (state.sensor.mode === 'requesting') return;
  stopSensorSession({ announce: false });

  if (!window.isSecureContext) {
    failSensor('insecure');
    return;
  }
  const DOE = window.DeviceOrientationEvent;
  if (typeof DOE === 'undefined') {
    failSensor('unsupported');
    return;
  }

  state.sensor.mode = 'requesting';
  state.sensor.error = null;
  state.sensor.source = null;
  state.sensor.gotReading = false;
  updateSensorUI(true);
  renderVisuals();

  if (typeof DOE.requestPermission === 'function') {
    let permission;
    try {
      permission = await DOE.requestPermission();
    } catch {
      permission = 'denied';
    }
    if (state.sensor.mode !== 'requesting') return;
    if (permission !== 'granted') {
      state.sensor.mode = 'idle';
      state.sensor.error = 'denied';
      updateSensorUI(true);
      renderVisuals();
      showToast('未获得动作与方向权限。请在浏览器站点设置中允许后重试。', 'error');
      return;
    }
  }

  const absoluteHandler = (event) => processOrientation(event, 'deviceorientationabsolute');
  const orientationHandler = (event) => processOrientation(event, 'deviceorientation');
  state.sensor.handlers = { absolute: absoluteHandler, orientation: orientationHandler };
  window.addEventListener('deviceorientationabsolute', absoluteHandler, true);
  window.addEventListener('deviceorientation', orientationHandler, true);

  clearSensorWaitTimer();
  state.sensor.waitTimer = setTimeout(() => {
    state.sensor.waitTimer = null;
    if (state.sensor.mode !== 'requesting' || state.sensor.gotReading) return;
    stopSensorSession({ announce: false });
    state.sensor.error = 'unavailable';
    updateSensorUI(true);
    renderVisuals();
    showToast('没有收到方向数据。请确认设备支持方向传感器，或使用模拟演示。', 'error');
  }, SENSOR_TIMEOUT_MS);
}

function processOrientation(event, type) {
  const s = state.sensor;
  if (s.mode !== 'requesting' && s.mode !== 'live') return;
  const alpha = event.alpha;
  const beta = event.beta;
  const gamma = event.gamma;
  if (![alpha, beta, gamma].every(Number.isFinite)) return;

  let adjustedAlpha = alpha;
  let source;
  if (isIOSDevice) {
    const heading = event.webkitCompassHeading;
    const accuracy = event.webkitCompassAccuracy;
    const accuracyInvalid = Number.isFinite(accuracy) && accuracy < 0;
    const headingValid = Number.isFinite(heading) && heading >= 0 && heading <= 360 && !accuracyInvalid;
    if (headingValid) {
      const offset = iosAlphaOffsetRadians(alpha, beta, gamma, heading, s.iosOffset);
      if (Number.isFinite(offset)) s.iosOffset = offset;
    }
    s.accuracy = Number.isFinite(accuracy) ? accuracy : null;
    if (Number.isFinite(s.iosOffset)) {
      adjustedAlpha = alpha + s.iosOffset * DEG;
      source = 'ios-compass';
    } else {
      source = 'relative';
    }
  } else {
    const absolute = type === 'deviceorientationabsolute' || event.absolute === true;
    if (absolute) s.hasAbsolute = true;
    if (type === 'deviceorientation' && !absolute && s.hasAbsolute) return;
    source = absolute ? 'absolute' : 'relative';
  }

  const target = quatFromEuler(adjustedAlpha, beta, gamma);
  const now = performance.now();
  if (!s.quat) {
    s.quat = target;
    s.lastQuatAt = now;
  } else {
    const dt = clamp((now - s.lastQuatAt) / 1000, 0.001, 0.12);
    s.lastQuatAt = now;
    const tau = source === 'relative' ? 0.11 : 0.075;
    const factor = 1 - Math.exp(-dt / tau);
    s.quat = slerp(s.quat, target, factor);
  }

  const cam = cameraAttitudeFromQuat(s.quat);
  if (cam.heading !== null) state.att.headingRaw = cam.heading;
  state.att.elevationRaw = cam.elevation;
  state.att.headingUnstable = cam.heading === null && state.att.headingRaw !== null;
  state.att.valid = true;
  state.att.dirty = true;

  const wasRequesting = s.mode === 'requesting';
  s.gotReading = true;
  s.mode = 'live';
  const sourceChanged = s.source !== source;
  s.source = source;
  if (wasRequesting) clearSensorWaitTimer();
  if (wasRequesting || sourceChanged) updateSensorUI(true);
}

function handleSensorButton() {
  const mode = state.sensor.mode;
  if (mode === 'requesting') return;
  if (mode === 'live') {
    stopSensorSession({ announce: true });
    return;
  }
  startSensor();
}

function calibratePitch() {
  if (!state.att.valid || !Number.isFinite(state.att.elevationRaw)) return;
  state.pitchOffset = state.att.elevationRaw;
  renderVisuals();
  showToast(state.sensor.mode === 'demo' ? '俯仰已归零 · 当前模拟姿态作为取景基准' : '俯仰已归零 · 当前姿态作为取景基准');
}

function resetPitchBaseline() {
  if (state.pitchOffset === 0) return;
  state.pitchOffset = 0;
  renderVisuals();
  showToast('已恢复传感器物理水平基准');
}

/* ------------------------------------------------------------------ */
/* Attitude animation loop                                             */
/* ------------------------------------------------------------------ */

function attitudeFrame(timestamp) {
  if (state.sensor.mode === 'demo') updateDemoAttitude(timestamp);
  if (state.att.dirty && timestamp - lastAttitudeFrame >= 24) {
    lastAttitudeFrame = timestamp;
    state.att.dirty = false;
    renderVisuals();
  }
  requestAnimationFrame(attitudeFrame);
}

function startAnimationLoop() {
  if (rafStarted) return;
  rafStarted = true;
  requestAnimationFrame(attitudeFrame);
}

/* ------------------------------------------------------------------ */
/* Air quality, weather and caching                                    */
/* ------------------------------------------------------------------ */

function coordinateKey(location) {
  return `${location.lat.toFixed(2)}_${location.lon.toFixed(2)}`;
}

function cacheKey(kind, location) {
  return `${STORAGE_PREFIX}${kind}.${coordinateKey(location)}`;
}

function getCache(kind, location) {
  const entry = readStorage(cacheKey(kind, location));
  if (!entry || typeof entry !== 'object' || !entry.data || !Number.isFinite(entry.savedAt)) return null;
  return entry;
}

function storeCache(kind, location, data) {
  const entry = { savedAt: Date.now(), data };
  writeStorage(cacheKey(kind, location), entry);
  return entry;
}

function adoptTimezone(timezone) {
  if (!isValidTimezone(timezone) || timezone === state.timezone) return false;
  state.timezone = timezone;
  if (state.location.source !== 'sample') {
    state.location.timezone = timezone;
    saveLocation(state.location);
  }
  return true;
}

function applyCachedData(kind, entry, stale) {
  const value = {
    status: 'ready', data: entry.data, source: 'cache', savedAt: entry.savedAt, stale, error: null,
  };
  if (kind === 'aqi') state.aqi = value;
  else state.weather = value;
  adoptTimezone(entry.data && entry.data.timezone);
}

function applyNetworkData(kind, data, savedAt) {
  const value = {
    status: 'ready', data, source: 'network', savedAt, stale: false, error: null,
  };
  if (kind === 'aqi') state.aqi = value;
  else state.weather = value;
  adoptTimezone(data && data.timezone);
}

function handleDataFailure(kind, error) {
  const existing = state[kind];
  const message = error && error.message ? error.message : String(error || 'request failed');
  if (existing.data) {
    state[kind] = { ...existing, status: 'ready', source: 'cache', stale: true, error: message };
  } else {
    state[kind] = { status: 'error', data: null, source: null, savedAt: 0, stale: false, error: message };
  }
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 13000);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    if (error && error.name === 'AbortError') throw new Error('request timeout');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAqi(location) {
  const params = new URLSearchParams({
    latitude: String(location.lat),
    longitude: String(location.lon),
    current: 'aerosol_optical_depth,uv_index',
    hourly: 'aerosol_optical_depth',
    past_days: '1',
    forecast_days: '2',
    timezone: 'auto',
    timeformat: 'unixtime',
  });
  const data = await fetchJson(`${AQI_BASE}?${params.toString().replace(/%2C/g, ',')}`);
  if (!data || typeof data !== 'object' || data.error) {
    throw new Error(data && data.reason ? data.reason : 'invalid air-quality response');
  }
  return data;
}

async function fetchWeather(location) {
  const params = new URLSearchParams({
    latitude: String(location.lat),
    longitude: String(location.lon),
    current: 'cloud_cover,visibility,relative_humidity_2m',
    forecast_days: '1',
    timezone: 'auto',
    timeformat: 'unixtime',
  });
  const data = await fetchJson(`${WEATHER_BASE}?${params.toString().replace(/%2C/g, ',')}`);
  if (!data || typeof data !== 'object' || data.error) {
    throw new Error(data && data.reason ? data.reason : 'invalid weather response');
  }
  return data;
}

async function refreshData({ force = false, announce = false } = {}) {
  const location = { ...state.location };
  const gen = ++state.dataGeneration;
  const started = Date.now();
  const aqiCache = getCache('aqi', location);
  const weatherCache = getCache('weather', location);
  const aqiFresh = !!aqiCache && started - aqiCache.savedAt < CACHE_TTL.aqi;
  const weatherFresh = !!weatherCache && started - weatherCache.savedAt < CACHE_TTL.weather;
  const needAqi = force || !aqiFresh;
  const needWeather = force || !weatherFresh;

  if (!needAqi && !state.aqi.data && aqiCache) applyCachedData('aqi', aqiCache, false);
  if (!needWeather && !state.weather.data && weatherCache) applyCachedData('weather', weatherCache, false);

  if (needAqi) {
    if (aqiCache) applyCachedData('aqi', aqiCache, true);
    else if (state.aqi.data) state.aqi = { ...state.aqi, source: 'cache', stale: true };
    else state.aqi = { status: 'loading', data: null, source: null, savedAt: 0, stale: false, error: null };
  }
  if (needWeather) {
    if (weatherCache) applyCachedData('weather', weatherCache, true);
    else if (state.weather.data) state.weather = { ...state.weather, source: 'cache', stale: true };
    else state.weather = { status: 'loading', data: null, source: null, savedAt: 0, stale: false, error: null };
  }

  state.loadingData = needAqi || needWeather;
  state.lastRefreshAttempt = started;
  renderDataViews();
  if (!state.loadingData) return;

  const tasks = [];
  if (needAqi) {
    tasks.push(fetchAqi(location)
      .then((data) => ({ kind: 'aqi', ok: true, data }))
      .catch((error) => ({ kind: 'aqi', ok: false, error })));
  }
  if (needWeather) {
    tasks.push(fetchWeather(location)
      .then((data) => ({ kind: 'weather', ok: true, data }))
      .catch((error) => ({ kind: 'weather', ok: false, error })));
  }

  const results = await Promise.all(tasks);
  if (gen !== state.dataGeneration) return;

  let failed = false;
  for (const result of results) {
    if (result.ok) {
      const entry = storeCache(result.kind, location, result.data);
      applyNetworkData(result.kind, result.data, entry.savedAt);
    } else {
      failed = true;
      handleDataFailure(result.kind, result.error);
    }
  }
  state.loadingData = false;
  renderDataViews();
  if (announce) {
    showToast(failed ? '刷新未完全成功，已保留可用读数' : '环境读数已刷新', failed ? 'error' : 'success');
  }
}

function updateRefreshButton() {
  els.refreshBtn.classList.toggle('is-spinning', state.loadingData);
  els.refreshBtn.disabled = state.loadingData;
  els.refreshBtn.title = state.loadingData ? '正在刷新环境数据' : '刷新环境数据';
  els.refreshBtn.setAttribute('aria-label', state.loadingData ? '正在刷新环境数据' : '刷新气溶胶与天气数据');
}

/* ------------------------------------------------------------------ */
/* Data rendering                                                      */
/* ------------------------------------------------------------------ */

function renderAqi() {
  const status = state.aqi.status || 'idle';
  const waiting = status === 'loading' || status === 'idle';
  const data = state.aqi.data;
  if (!data) {
    els.aodCard.dataset.level = 'none';
    els.aodCard.classList.remove('has-value');
    els.aodCard.setAttribute('aria-busy', waiting ? 'true' : 'false');
    setText(els.aodValue, '—');
    setText(els.aodGrade, waiting ? '读取中' : '暂不可用');
    setText(els.aodEnglish, 'AEROSOL OPTICAL DEPTH');
    setText(
      els.aodNote,
      waiting
        ? '正在读取拍摄地的气溶胶光学厚度…'
        : '气溶胶模型暂时没有返回数据。太阳位置与方向传感器仍可使用；稍后点右上角的刷新再试。',
    );
    els.aodSpark.hidden = true;
    setText(els.aodTrend, '→ 平稳');
    setText(els.aodStatus, waiting ? '正在获取…' : '暂不可用 · 可重试');
    els.aodMarker.style.left = '0%';
    return;
  }

  const current = data.current || {};
  const aod = numberOf(current.aerosol_optical_depth);
  const modelTime = numberOf(current.time);
  const modelText = modelTime !== null ? formatTime(new Date(modelTime * 1000), state.timezone) : '—';

  if (aod === null) {
    els.aodCard.dataset.level = 'none';
    els.aodCard.classList.remove('has-value');
    els.aodCard.setAttribute('aria-busy', 'false');
    setText(els.aodValue, '—');
    setText(els.aodGrade, '暂无数据');
    setText(els.aodEnglish, 'AEROSOL OPTICAL DEPTH');
    setText(els.aodNote, '这个模型时刻没有提供 AOD 数值。太阳位置与方向读数不受影响，可以稍后刷新。');
    els.aodSpark.hidden = true;
    setText(els.aodTrend, '—');
    setText(els.aodStatus, `模型 ${modelText} · 无 AOD 值`);
    els.aodMarker.style.left = '0%';
    return;
  }

  const level = classifyAod(aod);
  const levelIndex = AOD_LEVELS.indexOf(level);
  els.aodCard.dataset.level = String(levelIndex);
  els.aodCard.classList.add('has-value');
  els.aodCard.setAttribute('aria-busy', 'false');
  setText(els.aodValue, formatAod(aod));
  setText(els.aodGrade, level.name);
  setText(els.aodEnglish, level.english);
  setText(els.aodNote, level.note);
  els.aodMarker.style.left = `${clamp(aod, 0, 1) * 100}%`;
  setText(
    els.aodStatus,
    state.aqi.source === 'cache'
      ? `模型 ${modelText} · 缓存读数${state.aqi.stale ? ' · 正在重试' : ''}`
      : `模型 ${modelText} · 已更新`,
  );
  renderSparkline(data);
}

function hourlyValueAt(points, time) {
  if (time <= points[0].t) return points[0].v;
  for (let i = 1; i < points.length; i += 1) {
    if (time <= points[i].t) {
      const span = points[i].t - points[i - 1].t;
      const ratio = span > 0 ? (time - points[i - 1].t) / span : 0;
      return points[i - 1].v + (points[i].v - points[i - 1].v) * ratio;
    }
  }
  return points[points.length - 1].v;
}

function renderSparkline(data) {
  const hourly = data.hourly || {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const values = Array.isArray(hourly.aerosol_optical_depth) ? hourly.aerosol_optical_depth : [];
  const nowSec = state.now / 1000;
  const points = [];
  for (let i = 0; i < times.length; i += 1) {
    const t = numberOf(times[i]);
    const v = numberOf(values[i]);
    if (t === null || v === null) continue;
    if (t >= nowSec - 6 * 3600 - 1800 && t <= nowSec + 18 * 3600 + 1800) points.push({ t, v });
  }
  if (points.length < 2) {
    els.aodSpark.hidden = true;
    setText(els.aodTrend, '—');
    return;
  }
  points.sort((a, b) => a.t - b.t);
  const W = 220;
  const H = 58;
  const P = 4;
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  let low = Infinity;
  let high = -Infinity;
  for (const point of points) {
    if (point.v < low) low = point.v;
    if (point.v > high) high = point.v;
  }
  const spread = Math.max(high - low, 0.04);
  low -= spread * 0.18;
  high += spread * 0.18;
  const x = (t) => P + (t - t0) / (t1 - t0) * (W - 2 * P);
  const y = (v) => H - P - (v - low) / (high - low) * (H - 2 * P);
  const d = points.map((point, index) => `${index ? 'L' : 'M'}${x(point.t).toFixed(1)} ${y(point.v).toFixed(1)}`).join(' ');
  const area = `${d} L ${x(t1).toFixed(1)} ${(H - P).toFixed(1)} L ${x(t0).toFixed(1)} ${(H - P).toFixed(1)} Z`;
  const nowT = clamp(nowSec, t0, t1);
  const nowV = hourlyValueAt(points, nowT);
  const nx = x(nowT);
  const ny = y(nowV);
  els.aodSparkline.innerHTML = [
    `<path class="spark-area" d="${area}"/>`,
    `<path class="spark-line" d="${d}"/>`,
    `<line class="spark-now-line" x1="${nx.toFixed(1)}" y1="${P}" x2="${nx.toFixed(1)}" y2="${H - P}"/>`,
    `<circle class="spark-dot" cx="${nx.toFixed(1)}" cy="${ny.toFixed(1)}" r="2.1"/>`,
  ].join('');
  els.aodSpark.hidden = false;

  const futureT = nowSec + 6 * 3600;
  if (futureT <= t1 + 3600) {
    const delta = hourlyValueAt(points, Math.min(futureT, t1)) - nowV;
    if (delta > 0.02) setText(els.aodTrend, `↗ ${fmtSigned(delta, 2)} / 6h`);
    else if (delta < -0.02) setText(els.aodTrend, `↘ ${fmtSigned(delta, 2)} / 6h`);
    else setText(els.aodTrend, '→ 平稳');
  } else {
    setText(els.aodTrend, '→ 平稳');
  }
  els.aodSparkline.setAttribute(
    'aria-label',
    `气溶胶光学厚度小时走势，当前约 ${formatAod(nowV)}，范围约 ${formatAod(points[0].v)} 至 ${formatAod(points[points.length - 1].v)}`,
  );
}

function cloudWord(value) {
  if (value < 10) return '晴空';
  if (value < 30) return '少云';
  if (value < 60) return '疏云';
  if (value < 85) return '多云';
  return '阴天';
}

function visibilityWord(km) {
  if (km >= 25) return '非常通透';
  if (km >= 15) return '通透';
  if (km >= 8) return '一般';
  return '能见度受限';
}

function humidityWord(value) {
  if (value < 40) return '干爽';
  if (value < 65) return '舒适';
  return '潮湿';
}

function renderWeather() {
  const status = state.weather.status || 'idle';
  const data = state.weather.data;
  const current = (data && data.current) || {};
  const waiting = status === 'loading' || status === 'idle';
  const missing = waiting ? '读取中' : status === 'error' ? '暂不可用' : '暂无数据';

  const cloud = numberOf(current.cloud_cover);
  setText(els.cloudValue, cloud === null ? '—' : String(Math.round(cloud)));
  setText(els.cloudNote, cloud === null ? missing : cloudWord(cloud));

  const visibilityMeters = numberOf(current.visibility);
  const visibilityKm = visibilityMeters === null ? null : visibilityMeters / 1000;
  setText(els.visibilityValue, visibilityKm === null ? '—' : fmtNum(visibilityKm, 1));
  setText(els.visibilityNote, visibilityKm === null ? missing : visibilityWord(visibilityKm));

  const humidity = numberOf(current.relative_humidity_2m);
  setText(els.humidityValue, humidity === null ? '—' : String(Math.round(humidity)));
  setText(els.humidityNote, humidity === null ? missing : humidityWord(humidity));
}

/* ------------------------------------------------------------------ */
/* Today's light windows                                               */
/* ------------------------------------------------------------------ */

function createWindowRow(entry, status, highlight) {
  const li = document.createElement('li');
  li.className = 'window-row';
  if (status === 'active') li.classList.add('is-active');
  else if (status === 'done') li.classList.add('is-done');
  else if (entry === highlight) li.classList.add('is-next');
  li.dataset.kind = entry.kind;

  const dot = document.createElement('span');
  dot.className = 'window-dot';
  const nameBox = document.createElement('div');
  nameBox.className = 'window-name';
  const name = document.createElement('strong');
  name.textContent = entry.name;
  const sub = document.createElement('small');
  sub.textContent = `${entry.english} · ${entry.range}`;
  nameBox.append(name, sub);
  const time = document.createElement('span');
  time.className = 'window-time';
  time.textContent = `${formatTime(entry.start, state.timezone)} – ${formatTime(entry.end, state.timezone)}`;
  li.append(dot, nameBox, time);
  return li;
}

function renderTimeline() {
  const day = state.day;
  const now = state.now;
  setText(els.sunriseTime, day.sunrise ? formatTime(day.sunrise, state.timezone) : '—');
  setText(els.sunsetTime, day.sunset ? formatTime(day.sunset, state.timezone) : '—');

  const entries = [];
  for (const meta of WINDOW_META) {
    const window = day.windows[meta.key];
    if (!window) continue;
    const start = window.start.getTime();
    const end = window.end.getTime();
    const status = now < start ? 'upcoming' : now <= end ? 'active' : 'done';
    entries.push({ ...meta, start: window.start, end: window.end, status });
  }
  entries.sort((a, b) => a.start.getTime() - b.start.getTime());
  const highlight = entries.find((entry) => entry.status === 'active')
    || entries.find((entry) => entry.status === 'upcoming')
    || null;
  els.nextWindow.classList.toggle('is-active', !!highlight && highlight.status === 'active');
  els.nextWindow.classList.toggle('is-empty', !highlight);
  if (highlight) {
    setText(els.nextWindow, `${highlight.status === 'active' ? '正在进行' : '下一段'} · ${highlight.name}`);
  } else {
    setText(els.nextWindow, entries.length ? '今日光时已结束' : '今日无低角度光时');
  }

  if (!entries.length) {
    els.dayRail.replaceChildren();
  } else {
    const first = entries[0].start.getTime();
    const last = entries[entries.length - 1].end.getTime();
    const span = Math.max(last - first, 1);
    const fragment = document.createDocumentFragment();
    let cursor = first;
    for (const entry of entries) {
      const start = entry.start.getTime();
      const end = entry.end.getTime();
      if (start - cursor > 60000) {
        const gap = document.createElement('span');
        gap.className = 'day-seg day-seg--gap';
        gap.style.flexGrow = String((start - cursor) / span);
        fragment.append(gap);
      }
      const segment = document.createElement('span');
      segment.className = `day-seg day-seg--${entry.kind}`;
      segment.style.flexGrow = String(Math.max(end - start, 1) / span);
      fragment.append(segment);
      cursor = end;
    }
    if (now >= first && now <= last) {
      const marker = document.createElement('span');
      marker.className = 'day-marker';
      marker.style.left = `${(now - first) / (last - first) * 100}%`;
      fragment.append(marker);
    }
    els.dayRail.replaceChildren(fragment);
  }

  const rows = document.createDocumentFragment();
  if (!entries.length) {
    const item = document.createElement('li');
    item.className = 'window-empty';
    item.textContent = '今天太阳没有升到蓝调与黄金时刻的高度范围，可能处于极昼或极夜。';
    rows.append(item);
  } else {
    for (const entry of entries) rows.append(createWindowRow(entry, entry.status, highlight));
  }
  els.windowList.replaceChildren(rows);
}

function renderDataViews() {
  updateRefreshButton();
  renderAqi();
  renderWeather();
  renderTimeline();
  updateClock();
}

function tick() {
  state.now = Date.now();
  recomputeSky();
  updateClock();
  renderLight();
  updateDial();
  renderTimeline();
  if (!state.loadingData && state.now - state.lastRefreshAttempt > 60000) {
    refreshData({ force: false, announce: false }).catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* Settings controls                                                   */
/* ------------------------------------------------------------------ */

function syncSettingsControls() {
  els.headingTrim.value = String(state.prefs.headingTrim);
  setText(els.headingTrimOutput, `${fmtSigned(state.prefs.headingTrim, 0)}°`);
  els.fovRange.value = String(state.prefs.fov);
  setText(els.fovOutput, `${state.prefs.fov}°`);
}

function openSettings() {
  syncSettingsControls();
  renderOrientation();
  openDialog(els.settingsDialog);
}

function onHeadingTrimInput() {
  state.prefs.headingTrim = clamp(Number(els.headingTrim.value) || 0, -30, 30);
  savePrefs();
  setText(els.headingTrimOutput, `${fmtSigned(state.prefs.headingTrim, 0)}°`);
  renderVisuals();
}

function onFovInput() {
  state.prefs.fov = clamp(Number(els.fovRange.value) || DEFAULT_PREFS.fov, 35, 110);
  savePrefs();
  setText(els.fovOutput, `${state.prefs.fov}°`);
  updateCameraGeometry();
  renderVisuals();
}

function resetHeadingTrim() {
  state.prefs.headingTrim = 0;
  savePrefs();
  syncSettingsControls();
  renderVisuals();
}

function openInfoDialog() {
  openDialog(els.infoDialog);
}

/* ------------------------------------------------------------------ */
/* Event bindings                                                      */
/* ------------------------------------------------------------------ */

function bindEvents() {
  els.sensorBtn.addEventListener('click', handleSensorButton);
  els.demoBtn.addEventListener('click', startDemo);
  els.calibrateBtn.addEventListener('click', calibratePitch);
  els.resetPitchBtn.addEventListener('click', resetPitchBaseline);
  els.settingsCalibrate.addEventListener('click', calibratePitch);
  els.settingsResetPitch.addEventListener('click', resetPitchBaseline);

  els.refreshBtn.addEventListener('click', () => {
    refreshData({ force: true, announce: true }).catch(() => {
      showToast('刷新失败，请稍后再试。', 'error');
    });
  });

  els.locationBtn.addEventListener('click', openLocationDialog);
  els.settingsBtn.addEventListener('click', openSettings);
  els.geoBtn.addEventListener('click', useMyLocation);
  els.aboutBtn.addEventListener('click', openInfoDialog);
  els.settingsInfoBtn.addEventListener('click', openInfoDialog);

  els.cityGrid.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-city]');
    if (!button) return;
    const city = CITIES.find((item) => item.name === button.dataset.city);
    if (!city) return;
    selectLocation({
      name: city.name,
      note: '预设城市',
      lat: city.lat,
      lon: city.lon,
      timezone: city.timezone,
      source: 'preset',
    }, { announce: true, close: true, persist: true });
  });

  els.coordForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const latRaw = els.coordLat.value.trim();
    const lonRaw = els.coordLon.value.trim();
    const lat = latRaw === '' ? NaN : Number(latRaw);
    const lon = lonRaw === '' ? NaN : Number(lonRaw);
    const latValid = Number.isFinite(lat) && lat >= -90 && lat <= 90;
    const lonValid = Number.isFinite(lon) && lon >= -180 && lon <= 180;
    els.coordLat.classList.toggle('invalid', !latValid);
    els.coordLon.classList.toggle('invalid', !lonValid);
    if (!latValid || !lonValid) {
      setText(els.coordError, '请输入有效的纬度（−90…90）与经度（−180…180）。');
      (latValid ? els.coordLon : els.coordLat).focus();
      return;
    }
    setText(els.coordError, '');
    selectLocation({
      name: els.coordName.value.trim().slice(0, 24) || '自定义坐标',
      note: '手动坐标',
      lat,
      lon,
      timezone: browserTimezone(),
      source: 'custom',
    }, { announce: true, close: true, persist: true });
  });

  els.coordForm.addEventListener('input', (event) => {
    if (event.target instanceof HTMLInputElement) event.target.classList.remove('invalid');
    setText(els.coordError, '');
  });

  els.headingTrim.addEventListener('input', onHeadingTrimInput);
  els.headingTrimReset.addEventListener('click', resetHeadingTrim);
  els.fovRange.addEventListener('input', onFovInput);

  for (const dialog of document.querySelectorAll('dialog.sheet')) {
    dialog.addEventListener('close', syncBodyModal);
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  }
  for (const button of document.querySelectorAll('[data-close-dialog]')) {
    button.addEventListener('click', () => closeDialog(button.closest('dialog')));
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });
  window.addEventListener('online', () => {
    if (!state.loadingData) refreshData({ force: false, announce: false }).catch(() => {});
  });
  window.addEventListener('offline', () => {
    showToast('网络已断开；太阳与方向仍可用，环境读数将使用缓存。', 'error');
  });
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

function boot() {
  state.prefs = sanitizePrefs(readStorage(STORAGE_KEYS.prefs));
  const savedLocation = sanitizeLocation(readStorage(STORAGE_KEYS.location));
  state.location = savedLocation || { ...DEFAULT_LOCATION };
  state.timezone = state.location.timezone || browserTimezone();
  state.now = Date.now();
  recomputeSky();

  buildDialTicks();
  buildAodScale();
  buildInfoLists();
  updateCameraGeometry();
  renderCityGrid();
  bindEvents();
  updateLocationUI();
  updateSensorUI(true);
  syncSettingsControls();
  renderVisuals();
  renderDataViews();
  startAnimationLoop();

  refreshData({ force: false, announce: false }).catch(() => {});
  setInterval(tick, 1000);
  setTimeout(autoLocateIfGranted, 500);

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

boot();
