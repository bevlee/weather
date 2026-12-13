import { cities, loadCities, type City } from './cities';

type Position = Pick<GeolocationCoordinates, 'latitude' | 'longitude' | 'accuracy'>;
const radians = Math.PI / 180;

// Compare the haversine of each angular distance. This also works across the date line.
function closest(position: Position, directory: City[], radiusKm: number) {
	const latitude = position.latitude * radians;
	let best = Math.sin(radiusKm / (2 * 6371)) ** 2;
	let match: City | undefined;
	for (const city of directory) {
		const dLat = (city.lat - position.latitude) * radians;
		const dLon = (city.lon - position.longitude) * radians;
		const distance = Math.sin(dLat / 2) ** 2 +
			Math.cos(latitude) * Math.cos(city.lat * radians) * Math.sin(dLon / 2) ** 2;
		if (distance < best) {
			match = city;
			best = distance;
		}
	}
	return match;
}

/** One device-side lookup. Only the matching city's ID goes into the form. */
export async function nearbyCity(position: Position): Promise<City | undefined> {
	if (!(position.accuracy >= 0 && position.accuracy <= 25_000) ||
		!(Math.abs(position.latitude) <= 90 && Math.abs(position.longitude) <= 180)) return;
	// Prefer a major centre to one of its districts in the inner city.
	// Outside the supported area, keep the current forecast rather than guessing.
	return closest(position, cities, 8) ?? closest(position, await loadCities(), 30);
}
