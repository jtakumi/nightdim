'use strict';

/**
 * 色温度(K) を RGB 係数に変換する。最大チャンネルが 1.0 になるよう正規化。
 * Tanner Helland の近似式ベース。
 */
function kelvinToRgb(kelvin) {
  const t = Math.max(1000, Math.min(10000, kelvin)) / 100;
  let r, g, b;

  if (t <= 66) {
    r = 255;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
  }

  if (t <= 66) {
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
  } else {
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  }

  if (t >= 66) {
    b = 255;
  } else if (t <= 19) {
    b = 0;
  } else {
    b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  }

  const clamp255 = (v) => Math.max(0, Math.min(255, v));
  r = clamp255(r); g = clamp255(g); b = clamp255(b);

  const max = Math.max(r, g, b) || 255;
  return { r: r / max, g: g / max, b: b / max };
}

const LIMITS = {
  temperature: { min: 1900, max: 6500 },
  brightness: { min: 5, max: 100 },
  tintStrength: { min: 0, max: 100 },
};

// オーバーレイが真っ暗になって操作不能になるのを防ぐ上限
const MAX_TOTAL_OPACITY = 0.96;

function clampSettings(s) {
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const cl = (v, { min, max }) => Math.max(min, Math.min(max, v));
  return {
    temperature: Math.round(cl(num(s.temperature, 3400), LIMITS.temperature)),
    brightness: Math.round(cl(num(s.brightness, 70), LIMITS.brightness)),
    tintStrength: Math.round(cl(num(s.tintStrength, 65), LIMITS.tintStrength)),
  };
}

/**
 * 設定から実際に画面へ重ねる 2 レイヤーを計算する。
 *
 *   合成結果 = ( 画面 * (1 - tint.a) + tint.rgb * tint.a ) * (1 - dim.a)
 *
 * OS の合成は「通常合成」なので乗算フィルタは再現できない。
 * 白が目標の色温度になるよう tint を決め、その副作用（黒の浮き）は
 * tintStrength で連続的に調整できるようにしている。
 *
 * @param {object} settings ユーザー設定
 * @param {number} factor   0..1 スケジュールのフェード係数
 */
function computeLayers(settings, factor = 1) {
  const s = clampSettings(settings);
  const f = Math.max(0, Math.min(1, factor));

  if (f <= 0) {
    return { tint: { r: 0, g: 0, b: 0, a: 0 }, dim: { a: 0 } };
  }

  // --- 暖色レイヤー ---
  const target = kelvinToRgb(s.temperature);
  const strength = (s.tintStrength / 100) * f;
  const te = [
    1 - strength * (1 - target.r),
    1 - strength * (1 - target.g),
    1 - strength * (1 - target.b),
  ];
  const minT = Math.min(te[0], te[1], te[2]);
  const tintA = 1 - minT;
  const tintRgb = tintA < 1e-4 ? [0, 0, 0] : te.map((v) => (v - minT) / tintA);

  // --- 減光レイヤー（純黒なので黒つぶれを保てる） ---
  let dimA = (1 - s.brightness / 100) * f;

  // 合計不透明度が上限を超えないようにする（真っ暗で操作不能になるのを防ぐ）
  const total = 1 - (1 - tintA) * (1 - dimA);
  if (total > MAX_TOTAL_OPACITY) {
    dimA = 1 - (1 - MAX_TOTAL_OPACITY) / (1 - tintA);
  }

  const round = (v) => Math.round(v * 1000) / 1000;
  return {
    tint: {
      r: Math.round(tintRgb[0] * 255),
      g: Math.round(tintRgb[1] * 255),
      b: Math.round(tintRgb[2] * 255),
      a: round(tintA),
    },
    dim: { a: round(Math.max(0, dimA)) },
  };
}

const PRESETS = {
  off:      { label: '解除',       temperature: 6500, brightness: 100, tintStrength: 0 },
  evening:  { label: '夕方',       temperature: 4600, brightness: 85,  tintStrength: 55 },
  night:    { label: '夜',         temperature: 3400, brightness: 65,  tintStrength: 65 },
  latenight:{ label: '深夜',       temperature: 2600, brightness: 42,  tintStrength: 75 },
  reading:  { label: '読書',       temperature: 3000, brightness: 55,  tintStrength: 60 },
  blackout: { label: '真っ暗',     temperature: 2300, brightness: 12,  tintStrength: 70 },
};

module.exports = { kelvinToRgb, computeLayers, clampSettings, PRESETS, LIMITS };
