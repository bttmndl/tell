import { createServerFn } from "@tanstack/react-start";

export type Answer = { title: string; extract: string };
export type Clip = { id: string | null };
export type Forecast = {
  place: string;
  temp: number;
  summary: string;
  days: { label: string; high: number; low: number }[];
};

const SUMMARY: Record<number, string> = {
  0: "Clear",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Cloudy",
  45: "Fog",
  48: "Fog",
  51: "Drizzle",
  53: "Drizzle",
  55: "Drizzle",
  61: "Rain",
  63: "Rain",
  65: "Heavy rain",
  71: "Snow",
  73: "Snow",
  75: "Heavy snow",
  80: "Showers",
  81: "Showers",
  82: "Heavy showers",
  95: "Thunder",
};

function summary(code: number): string {
  return SUMMARY[code] ?? "Weather";
}

function clipText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export const lookupAnswer = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const query = clipText((input as { query?: unknown })?.query, 160);
    if (query.length < 2) throw new Error("empty");
    return { query };
  })
  .handler(async ({ data }): Promise<Answer> => {
    const query = data.query;
    try {
      const search = await fetch(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=1&namespace=0&format=json`,
        { signal: AbortSignal.timeout(6000) },
      );
      const found = (await search.json()) as [string, string[]];
      const title = found[1]?.[0];
      if (title) {
        const page = await fetch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
          { signal: AbortSignal.timeout(6000) },
        );
        if (page.ok) {
          const body = (await page.json()) as { title?: string; extract?: string };
          const extract = clipText(body.extract, 420);
          if (extract) return { title: body.title || title, extract };
        }
      }
    } catch {
      /* try the next source */
    }
    try {
      const duck = await fetch(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
        { signal: AbortSignal.timeout(6000) },
      );
      if (duck.ok) {
        const body = (await duck.json()) as { Heading?: string; AbstractText?: string };
        const extract = clipText(body.AbstractText, 420);
        if (extract) return { title: body.Heading || query, extract };
      }
    } catch {
      /* no answer */
    }
    return { title: query, extract: "Nothing short came back for that." };
  });

export const findClip = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const query = clipText((input as { query?: unknown })?.query, 160);
    if (query.length < 2) throw new Error("empty");
    return { query };
  })
  .handler(async ({ data }): Promise<Clip> => {
    try {
      const response = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(data.query)}`,
        {
          signal: AbortSignal.timeout(7000),
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
          },
        },
      );
      if (!response.ok) return { id: null };
      const html = (await response.text()).slice(0, 400_000);
      const match = html.match(/"videoId":"([\w-]{11})"/);
      return { id: match?.[1] ?? null };
    } catch {
      return { id: null };
    }
  });

export const readForecast = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const record = (input ?? {}) as { place?: unknown; latitude?: unknown; longitude?: unknown };
    const place = clipText(record.place, 80);
    const latitude = typeof record.latitude === "number" ? record.latitude : null;
    const longitude = typeof record.longitude === "number" ? record.longitude : null;
    if (!place && (latitude === null || longitude === null)) throw new Error("empty");
    return { place, latitude, longitude };
  })
  .handler(async ({ data }): Promise<Forecast | null> => {
    try {
      let latitude = data.latitude;
      let longitude = data.longitude;
      let place = data.place;
      if (latitude === null || longitude === null) {
        const geo = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1`,
          { signal: AbortSignal.timeout(6000) },
        );
        const found = (await geo.json()) as {
          results?: { name: string; latitude: number; longitude: number }[];
        };
        const hit = found.results?.[0];
        if (!hit) return null;
        latitude = hit.latitude;
        longitude = hit.longitude;
        place = hit.name;
      }
      const forecast = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4`,
        { signal: AbortSignal.timeout(6000) },
      );
      if (!forecast.ok) return null;
      const body = (await forecast.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
        daily?: {
          time?: string[];
          weather_code?: number[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
        };
      };
      const days = (body.daily?.time ?? []).slice(0, 4).map((time, index) => ({
        label: new Date(`${time}T12:00:00`).toLocaleDateString([], { weekday: "short" }),
        high: Math.round(body.daily?.temperature_2m_max?.[index] ?? 0),
        low: Math.round(body.daily?.temperature_2m_min?.[index] ?? 0),
      }));
      return {
        place: place || "Here",
        temp: Math.round(body.current?.temperature_2m ?? 0),
        summary: summary(body.current?.weather_code ?? -1),
        days,
      };
    } catch {
      return null;
    }
  });
