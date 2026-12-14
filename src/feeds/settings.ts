export type Settings = { every: number; idle: number; timeout: number; paused: boolean };

export const defaults: Settings = { every: 5_000, idle: 30_000, timeout: 280_000, paused: false };

const DAY = 86_400_000;
const UNITS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 };

export function parseSettings(sql: string): Settings {
  const [first = "", ...rest] = sql.replace(/^﻿/, "").split(/\r?\n/);
  if (rest.some((line) => /^\s*--\s*@cdc\b/.test(line))) throw new Error("`-- @cdc` must be the first line, and appear once");
  if (!isHeader(first)) return { ...defaults };

  const settings = { ...defaults };
  const given = readPairs(first);
  for (const [key, value] of given) apply(settings, key, value);

  if (!given.has("idle")) settings.idle = Math.max(settings.idle, settings.every);
  if (settings.idle < settings.every) throw new Error("idle is shorter than every");
  return settings;
}

function isHeader(line: string) {
  return /^\s*--\s*@/.test(line);
}

function readPairs(header: string) {
  const [name = "", ...words] = header.replace(/^\s*--\s*/, "").trim().split(/\s+/);
  if (name !== "@cdc") throw new Error(`unknown header "${name}", expected "@cdc"`);

  const pairs = new Map<string, string>();
  for (const word of words) {
    const [key = "", ...values] = word.split("=");
    if (pairs.has(key)) throw new Error(`"${key}" is set twice`);
    pairs.set(key, values.join("="));
  }
  return pairs;
}

function apply(settings: Settings, key: string, value: string) {
  switch (key) {
    case "every":
    case "idle":
    case "timeout":
      settings[key] = duration(value);
      return;
    case "paused":
      settings.paused = boolean(value);
      return;
    default:
      throw new Error(`unknown setting "${key}"`);
  }
}

function duration(text: string) {
  const [, amount = "", unit = ""] = /^(\d+)(ms|s|m|h)$/.exec(text) ?? [];
  const ms = Number(amount) * (UNITS[unit] ?? 0);
  if (ms <= 0 || ms > DAY) throw new Error(`"${text}" is not a duration from 1ms to 24h, such as 5s or 2m`);
  return ms;
}

function boolean(text: string) {
  if (text === "true") return true;
  if (text === "false") return false;
  throw new Error(`"${text}" is not true or false`);
}
