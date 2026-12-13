import { describe, it, expect } from "vitest";
import { haversineKm } from "../src/utils/geo";

describe("haversineKm", () => {
  it("is 0 for the same point", () => {
    expect(haversineKm({ lat: 24.86, lng: 67.01 }, { lat: 24.86, lng: 67.01 })).toBeCloseTo(0, 5);
  });

  it("matches the known ~111km-per-degree-of-latitude distance at the equator", () => {
    const km = haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(km).toBeCloseTo(111.19, 1);
  });

  it("matches the real-world Karachi-to-Lahore straight-line distance", () => {
    const karachi = { lat: 24.8607, lng: 67.0011 };
    const lahore = { lat: 31.5204, lng: 74.3587 };
    const km = haversineKm(karachi, lahore);
    // actual straight-line distance is ~1055km; this is a sanity range, not an exact figure
    expect(km).toBeGreaterThan(1000);
    expect(km).toBeLessThan(1150);
  });
});
