// The weather line on the Today tile: Open-Meteo's WMO weather code as a short
// word, and how often to ask again. The request itself is in moments.rs.

/** WMO weather codes (open-meteo.com/en/docs) as one or two words. */
export function weatherWord(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Cloudy";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "Rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "Snow";
  if (code >= 95) return "Thunderstorm";
  return "";
}

/** "24° Partly cloudy · 29° / 21°" */
export function weatherLine(w: { temp: number; code: number; high: number; low: number }): string {
  const r = (n: number) => `${Math.round(n)}°`;
  const word = weatherWord(w.code);
  return `${r(w.temp)}${word ? ` ${word}` : ""} · ${r(w.high)} / ${r(w.low)}`;
}

/** Weather changes slowly: ask again every 20 minutes. */
export const WEATHER_EVERY_MS = 20 * 60 * 1000;
