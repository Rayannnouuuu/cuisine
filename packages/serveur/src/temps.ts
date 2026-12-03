function parties(instant: Date, fuseau: string): Record<string, string> {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  return Object.fromEntries(f.formatToParts(instant).map((p) => [p.type, p.value]));
}

/** Date locale 'YYYY-MM-DD' de l'instant dans le fuseau. */
export function dateLocale(instant: Date, fuseau: string): string {
  const p = parties(instant, fuseau);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Heure locale 'HH:MM' (24 h) de l'instant dans le fuseau. */
export function heureLocale(instant: Date, fuseau: string): string {
  const p = parties(instant, fuseau);
  return `${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}
