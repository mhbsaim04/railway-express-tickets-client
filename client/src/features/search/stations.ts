export interface StationOption {
  code: string;
  name: string;
  city: string;
}

/**
 * Placeholder stations for the design pass.
 * TODO(api): replace with `GET /api/v1/stations` via `services/search.service.ts`
 * once the Express search endpoints land. Codes follow docs/api-specification.md §10.1.
 */
export const STATIONS: StationOption[] = [
  { code: "DAC", name: "Kamalapur", city: "Dhaka" },
  { code: "CTG", name: "Chattogram", city: "Chattogram" },
  { code: "SYL", name: "Sylhet", city: "Sylhet" },
  { code: "KHU", name: "Khulna", city: "Khulna" },
  { code: "RAJ", name: "Rajshahi", city: "Rajshahi" },
  { code: "BAR", name: "Barishal", city: "Barishal" },
  { code: "RAN", name: "Rangpur", city: "Rangpur" },
  { code: "MYM", name: "Mymensingh", city: "Mymensingh" },
];
