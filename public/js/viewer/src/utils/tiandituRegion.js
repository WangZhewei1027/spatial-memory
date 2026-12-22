import { rings } from "./tiandituRings.js";

// Classify the view, not the user. A bounding box alone would also match
// Seoul, Hanoi, Ulaanbaatar and many other places outside the service area.
export function isTiandituRegion(longitude, latitude) {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) ||
      longitude < 73 || longitude > 135 || latitude < 15 || latitude > 54) return false;
  const x = longitude * 1000;
  const y = latitude * 1000;
  return rings.some((ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const x1 = ring[j], y1 = ring[j + 1];
      const x2 = ring[i], y2 = ring[i + 1];
      if ((y1 > y) !== (y2 > y) && x < x1 + (x2 - x1) * (y - y1) / (y2 - y1)) {
        inside = !inside;
      }
    }
    return inside;
  });
}
