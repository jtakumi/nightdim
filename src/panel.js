'use strict';

const $ = (id) => document.getElementById(id);

const el = {
  powerLabel: $('power-label'),
  powerSub: $('power-sub'),
  switch: $('switch'),
  presets: $('presets'),
  brightness: $('brightness'),
  brightnessOut: $('brightness-out'),
  temperature: $('temperature'),
  temperatureOut: $('temperature-out'),
  tint: $('tint'),
  tintOut: $('tint-out'),
  previewTint: $('preview-tint'),
  previewDim: $('preview-dim'),
  previewNote: $('preview-note'),
  scheduleSwitch: $('schedule-switch'),
  scheduleStart: $('schedule-start'),
  scheduleEnd: $('schedule-end'),
  scheduleFade: $('schedule-fade'),
  scheduleFadeOut: $('schedule-fade-out'),
  scheduleNote: $('schedule-note'),
  openAtLogin: $('open-at-login'),
  coverFull: $('cover-full'),
  kbdToggle: $('kbd-toggle'),
  kbdBrighter: $('kbd-brighter'),
  kbdDarker: $('kbd-darker'),
  shortcutWarn: $('shortcut-warn'),
  meta: $('meta'),
};

let state = null;
// スライダー操作中はサーバ側からの再描画で値が飛ばないようにする
let dragging = null;

function prettyAccelerator(accel) {
  if (!accel) return '—';
  const mac = state && state.platform === 'darwin';
  return accel
    .replace('CommandOrControl', mac ? '⌘' : 'Ctrl')
    .replace('Alt', mac ? '⌥' : 'Alt')
    .replace('Shift', mac ? '⇧' : 'Shift')
    .replace(/Up$/, '↑')
    .replace(/Down$/, '↓')
    .split('+')
    .join(mac ? '' : ' + ');
}

function renderPresets() {
  el.presets.innerHTML = '';
  for (const preset of state.presets) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = preset.id;
    button.innerHTML =
      `${preset.label}<small>${preset.id === 'off' ? '—' : `${preset.temperature}K / ${preset.brightness}%`}</small>`;
    button.addEventListener('click', async () => {
      state = await window.api.applyPreset(preset.id);
      render();
    });
    el.presets.appendChild(button);
  }
}

function markActivePreset() {
  const s = state.settings;
  for (const button of el.presets.querySelectorAll('button')) {
    const preset = state.presets.find((p) => p.id === button.dataset.id);
    const matches =
      preset &&
      preset.id !== 'off' &&
      s.enabled &&
      preset.temperature === s.temperature &&
      preset.brightness === s.brightness &&
      preset.tintStrength === s.tintStrength;
    button.classList.toggle('active', Boolean(matches));
  }
}

function renderPreview() {
  const { tint, dim } = state.layers;
  const live = tint.a > 0.001 || dim.a > 0.001;
  const total = Math.round((1 - (1 - tint.a) * (1 - dim.a)) * 100);

  // 適用中はこのウィンドウ自体も本物のオーバーレイに覆われている。
  // ここで重ねると二重掛けになるので、そのまま素の見本を見せる。
  if (live) {
    el.previewTint.style.opacity = '0';
    el.previewDim.style.opacity = '0';
    el.previewNote.textContent =
      `適用中（不透明度 合計 ${total}% = 暖色 ${Math.round(tint.a * 100)}% + 減光 ${Math.round(dim.a * 100)}%）。` +
      'この見本は実際のオーバーレイ越しに表示されています。';
    return;
  }

  // オフのときは、オンにした場合の見え方を同じ 2 レイヤー構成でシミュレートする
  const p = state.previewLayers;
  const pTotal = Math.round((1 - (1 - p.tint.a) * (1 - p.dim.a)) * 100);
  el.previewTint.style.backgroundColor = `rgb(${p.tint.r}, ${p.tint.g}, ${p.tint.b})`;
  el.previewTint.style.opacity = String(p.tint.a);
  el.previewDim.style.opacity = String(p.dim.a);
  el.previewNote.textContent = `オンにしたときの見え方（不透明度 合計 ${pTotal}%）。`;
}

function renderSchedule() {
  const sc = state.settings.schedule;
  el.scheduleSwitch.setAttribute('aria-checked', String(sc.enabled));
  if (dragging !== 'fade') {
    el.scheduleFade.value = sc.fadeMinutes;
    el.scheduleFadeOut.textContent = `${sc.fadeMinutes}分`;
  }
  el.scheduleStart.value = sc.start;
  el.scheduleEnd.value = sc.end;

  if (!sc.enabled) {
    el.scheduleNote.textContent = '手動で切り替えます。';
  } else {
    const percent = Math.round(state.factor * 100);
    el.scheduleNote.textContent =
      `${sc.start} に入り ${sc.end} に解除します。現在の適用度: ${percent}%` +
      (percent > 0 && percent < 100 ? '（切り替え中）' : '');
  }
}

function render() {
  if (!state) return;
  const s = state.settings;

  el.switch.setAttribute('aria-checked', String(s.enabled));
  el.powerLabel.textContent = s.enabled ? 'オン' : 'オフ';
  el.powerSub.textContent = s.enabled
    ? `${state.displayCount} 台のディスプレイに適用中`
    : '画面はそのままです';

  if (dragging !== 'brightness') el.brightness.value = s.brightness;
  if (dragging !== 'temperature') el.temperature.value = s.temperature;
  if (dragging !== 'tint') el.tint.value = s.tintStrength;
  el.brightnessOut.textContent = `${s.brightness}%`;
  el.temperatureOut.textContent = `${s.temperature}K`;
  el.tintOut.textContent = `${s.tintStrength}%`;

  el.openAtLogin.checked = s.openAtLogin;
  el.coverFull.checked = s.coverFullScreen;

  el.kbdToggle.textContent = prettyAccelerator(s.shortcuts.toggle);
  el.kbdBrighter.textContent = prettyAccelerator(s.shortcuts.brighter);
  el.kbdDarker.textContent = prettyAccelerator(s.shortcuts.darker);

  el.meta.textContent = `v${state.version} · ${state.displayCount} ディスプレイ`;

  markActivePreset();
  renderPreview();
  renderSchedule();
}

async function push(patch) {
  state = await window.api.setState(patch);
  render();
}

// ---------------------------------------------------------------- events

el.switch.addEventListener('click', () => push({ enabled: !state.settings.enabled }));

el.scheduleSwitch.addEventListener('click', () =>
  push({ schedule: { enabled: !state.settings.schedule.enabled } })
);

function wireSlider(input, output, key, format, mapValue = (v) => v) {
  const commit = () => {
    const value = Number(input.value);
    output.textContent = format(value);
    push({ [key]: mapValue(value) });
  };
  input.addEventListener('pointerdown', () => (dragging = input.id));
  input.addEventListener('input', commit);
  input.addEventListener('change', () => {
    dragging = null;
    commit();
  });
  window.addEventListener('pointerup', () => (dragging = null));
}

wireSlider(el.brightness, el.brightnessOut, 'brightness', (v) => `${v}%`);
wireSlider(el.temperature, el.temperatureOut, 'temperature', (v) => `${v}K`);
wireSlider(el.tint, el.tintOut, 'tintStrength', (v) => `${v}%`);

el.scheduleFade.addEventListener('pointerdown', () => (dragging = 'fade'));
el.scheduleFade.addEventListener('input', () => {
  el.scheduleFadeOut.textContent = `${el.scheduleFade.value}分`;
  push({ schedule: { fadeMinutes: Number(el.scheduleFade.value) } });
});
el.scheduleFade.addEventListener('change', () => (dragging = null));

el.scheduleStart.addEventListener('change', () =>
  push({ schedule: { start: el.scheduleStart.value } })
);
el.scheduleEnd.addEventListener('change', () => push({ schedule: { end: el.scheduleEnd.value } }));

el.coverFull.addEventListener('change', () => push({ coverFullScreen: el.coverFull.checked }));

el.openAtLogin.addEventListener('change', async () => {
  state = await window.api.setOpenAtLogin(el.openAtLogin.checked);
  render();
});

$('btn-minimize').addEventListener('click', () => window.api.minimizePanel());
$('btn-close').addEventListener('click', () => window.api.hidePanel());
$('btn-reveal').addEventListener('click', () => window.api.revealSettings());
$('btn-quit').addEventListener('click', () => window.api.quit());

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.api.hidePanel();
});

window.api.onStateChanged((next) => {
  state = next;
  render();
});

// ---------------------------------------------------------------- init

(async () => {
  state = await window.api.getState();
  renderPresets();
  render();

  const failed = await window.api.reloadShortcuts();
  if (failed && failed.length) {
    el.shortcutWarn.hidden = false;
    el.shortcutWarn.textContent =
      `次のショートカットは他のアプリに使われていて登録できませんでした: ${failed.join(', ')}`;
  }
})();
