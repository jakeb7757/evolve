import zipcodes from "zipcodes";

type Center = { longitude: number; latitude: number };

// Count shared ZIP coordinates only once, so PO boxes don't skew the center.
const cities = new Map<string, Map<string, Map<string, Center>>>();
for (const point of Object.values(zipcodes.codes)) {
  if (point.country !== "US") continue;
  const city = point.city.toLowerCase();
  if (!cities.has(city)) cities.set(city, new Map());
  const states = cities.get(city)!;
  if (!states.has(point.state)) states.set(point.state, new Map());
  states.get(point.state)!.set(point.longitude + "/" + point.latitude, point);
}

export function placeCenter(q: string): Center | undefined {
  if (/^\d{5}$/.test(q)) return zipcodes.lookup(q);
  const [city, state] = q.toLowerCase().split(/,\s*/);
  const states = cities.get(city);
  if (!states || q.split(",").length > 2) return;
  const points = state
    ? states.get(state.toUpperCase())
    : states.size === 1
      ? states.values().next().value
      : undefined;
  if (!points) return;
  let latitude = 0,
    longitude = 0;
  for (const p of points.values()) {
    latitude += p.latitude;
    longitude += p.longitude;
  }
  return {
    latitude: latitude / points.size,
    longitude: longitude / points.size,
  };
}
