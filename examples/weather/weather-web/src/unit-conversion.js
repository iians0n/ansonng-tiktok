// Deliberately isolated contract module: one Celsius value in, one display string out.
export function formatTemperature(value, unit = "C") {
  const converted = unit === "F" ? (value * 9) / 5 + 32 : value;
  return `${Math.round(converted)}°`;
}
