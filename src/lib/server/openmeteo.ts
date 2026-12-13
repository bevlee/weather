import type { Forecast, HourPoint } from '#lib/briefing.ts';

type Fetch = typeof fetch;

interface OpenMeteoResponse {
	utc_offset_seconds: number;
	hourly: {
		time: string[];
		temperature_2m: number[];
		apparent_temperature: number[];
		uv_index: (number | null)[];
		uv_index_clear_sky: (number | null)[];
		precipitation: (number | null)[];
		precipitation_probability: (number | null)[];
		wind_speed_10m: number[];
		weather_code: number[];
	};
}

export async function getForecast(lat: number, lon: number, fetchFn: Fetch = fetch): Promise<Forecast> {
	const url = new URL('https://api.open-meteo.com/v1/forecast');
	url.search = new URLSearchParams({
		latitude: String(lat),
		longitude: String(lon),
		hourly: 'temperature_2m,apparent_temperature,uv_index,uv_index_clear_sky,precipitation_probability,precipitation,wind_speed_10m,weather_code',
		timezone: 'auto',
		forecast_days: '7'
	}).toString();

	const res = await fetchFn(url);
	if (!res.ok) throw new Error(`Open-Meteo forecast failed: ${res.status} ${await res.text()}`);
	const data = (await res.json()) as OpenMeteoResponse;
	const h = data.hourly;
	const hours: HourPoint[] = h.time.map((time, i) => ({
		time,
		temp: h.temperature_2m[i],
		feels: h.apparent_temperature[i],
		uv: h.uv_index_clear_sky[i] ?? h.uv_index[i] ?? 0,
		uvCloud: h.uv_index[i] ?? 0,
		rain: h.precipitation_probability[i] ?? 0,
		rainMm: h.precipitation?.[i] ?? null,
		wind: h.wind_speed_10m[i],
		code: h.weather_code[i]
	}));
	return { utcOffsetSeconds: data.utc_offset_seconds, hours };
}

export interface Place {
	name: string;
	lat: number;
	lon: number;
}

export async function geocode(query: string, fetchFn: Fetch = fetch): Promise<Place | null> {
	const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
	url.search = new URLSearchParams({ name: query, count: '1', language: 'en', format: 'json' }).toString();
	const res = await fetchFn(url);
	if (!res.ok) throw new Error(`Open-Meteo geocoding failed: ${res.status}`);
	const data = (await res.json()) as {
		results?: { name: string; admin1?: string; country_code?: string; latitude: number; longitude: number }[];
	};
	const r = data.results?.[0];
	if (!r) return null;
	const name = [r.name, r.admin1].filter(Boolean).join(', ');
	return { name, lat: r.latitude, lon: r.longitude };
}
