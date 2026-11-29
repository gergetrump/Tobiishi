/** Coarse time of day, used to tint the glow behind loading banners. */
export type TimeOfDay = "dawn" | "day" | "dusk" | "night";

export function timeOfDay(date = new Date()): TimeOfDay {
  const h = date.getHours();
  if (h >= 5 && h < 9) return "dawn";
  if (h >= 9 && h < 17) return "day";
  if (h >= 17 && h < 21) return "dusk";
  return "night";
}
