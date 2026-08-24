'use strict';

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  enabled: false,
  temperature: 3400,
  brightness: 65,
  tintStrength: 65,
  schedule: {
    enabled: false,
    start: '20:00',
    end: '06:30',
    fadeMinutes: 30,
  },
  openAtLogin: false,
  coverFullScreen: true,
  shortcuts: {
    toggle: 'CommandOrControl+Alt+N',
    brighter: 'CommandOrControl+Alt+Up',
    darker: 'CommandOrControl+Alt+Down',
  },
};

function deepMerge(base, override) {
  if (override === null || typeof override !== 'object' || Array.isArray(override)) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (!(key in base)) continue;
    out[key] =
      base[key] && typeof base[key] === 'object' && !Array.isArray(base[key])
        ? deepMerge(base[key], value)
        : value;
  }
  return out;
}

let filePath = null;
let cache = null;
let writeTimer = null;

function file() {
  if (!filePath) filePath = path.join(app.getPath('userData'), 'settings.json');
  return filePath;
}

function load() {
  if (cache) return cache;
  try {
    cache = deepMerge(DEFAULTS, JSON.parse(fs.readFileSync(file(), 'utf8')));
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

function save(patch) {
  cache = deepMerge(load(), patch);
  clearTimeout(writeTimer);
  writeTimer = setTimeout(flush, 400);
  return cache;
}

function flush() {
  clearTimeout(writeTimer);
  writeTimer = null;
  if (!cache) return;
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(cache, null, 2), 'utf8');
  } catch (err) {
    console.error('[nightdim] 設定の保存に失敗しました:', err.message);
  }
}

module.exports = { DEFAULTS, load, save, flush, file };
