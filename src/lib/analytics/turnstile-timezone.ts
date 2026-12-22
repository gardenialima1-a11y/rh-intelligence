/**
 * O servidor (Vercel) trabalha em UTC, 3 horas à frente de Fortaleza. As
 * batidas são gravadas como instantes exatos, então toda regra que depende
 * do RELÓGIO (janela de almoço, virada do dia, hora de pico) precisa
 * converter para o horário de Fortaleza antes de olhar hora ou dia.
 * Fortaleza não tem horário de verão: a diferença é sempre de 3 horas.
 */
export const FORTALEZA_OFFSET_HOURS = 3;
const OFFSET_MS = FORTALEZA_OFFSET_HOURS * 3_600_000;

/** Desloca o instante para que os getters UTC devolvam o relógio de Fortaleza. */
function toFortalezaClock(d: Date): Date {
  return new Date(d.getTime() - OFFSET_MS);
}

export function fortalezaHour(d: Date): number {
  return toFortalezaClock(d).getUTCHours();
}

export function fortalezaMinutesOfDay(d: Date): number {
  const local = toFortalezaClock(d);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

/** Dia do calendário em Fortaleza, no formato AAAA-MM-DD. */
export function fortalezaDayKey(d: Date): string {
  return toFortalezaClock(d).toISOString().slice(0, 10);
}

/** Dia do calendário em Fortaleza, representado como meia-noite UTC (padrão de "data sem hora" do sistema). */
export function fortalezaCalendarDate(d: Date): Date {
  return new Date(`${fortalezaDayKey(d)}T00:00:00.000Z`);
}

/** Lê a data/hora que o servidor montou no relógio dele como se fosse o relógio de Fortaleza (limites de período). */
export function serverClockAsFortaleza(d: Date): Date {
  return new Date(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()) + OFFSET_MS
  );
}
