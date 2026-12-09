/** The home greeting for an hour of the day (0-23). Pure, so the clock stays outside. */
export function greetingFor(hour: number): string {
  if (hour < 12) return 'Good morning.'
  if (hour < 18) return 'Good afternoon.'
  return 'Good evening.'
}
