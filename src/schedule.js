'use strict';

function parseHHMM(value, fallback) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return fallback;
  return h * 60 + min;
}

/**
 * スケジュールから 0..1 のフェード係数を返す。
 * 開始直後の fadeMinutes で 0→1、終了直前の fadeMinutes で 1→0 になる。
 */
function scheduleFactor(schedule, now = new Date()) {
  const start = parseHHMM(schedule.start, 20 * 60);
  const end = parseHHMM(schedule.end, 6 * 60 + 30);
  const fade = Math.max(0, Math.min(180, Number(schedule.fadeMinutes) || 0));

  let duration = (end - start + 1440) % 1440;
  if (duration === 0) return 1; // 開始と終了が同じ = 常時オン

  const current = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const offset = (current - start + 1440) % 1440;
  if (offset >= duration) return 0;

  const ramp = Math.min(fade, duration / 2);
  if (ramp <= 0) return 1;
  if (offset < ramp) return offset / ramp;
  if (offset > duration - ramp) return (duration - offset) / ramp;
  return 1;
}

module.exports = { scheduleFactor, parseHHMM };
