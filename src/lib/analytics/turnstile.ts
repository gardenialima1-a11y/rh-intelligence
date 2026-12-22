import { fortalezaCalendarDate, fortalezaDayKey, fortalezaMinutesOfDay } from "@/lib/analytics/turnstile-timezone";

export interface TurnstileEventLike {
  employeeId: string;
  timestamp: Date;
  direction: string;
}

/** Duração do almoço na Gosto Mineiro: 1h12 (turmas 11h00–12h12 e 11h30–12h42). */
export const LUNCH_DURATION_MIN = 72;
/** Atraso de até 5min na volta do almoço não vira ocorrência. */
export const LUNCH_TOLERANCE_MIN = 5;
// Pausa que COMEÇA nesta faixa é tratada como almoço (horário de Fortaleza).
const LUNCH_DEPARTURE_START_MIN = 10 * 60 + 30; // 10:30
const LUNCH_START_MIN = 11 * 60; // 11:00
const LUNCH_END_MIN = 12 * 60 + 42; // 12:42

// Demais pausas: só conta o que passar de 70min, descontando 60min.
const OTHER_THRESHOLD_MIN = 70;
const OTHER_DISCOUNT_MIN = 60;

export type OccurrenceKind = "almoco" | "outros";

/**
 * IMPORTANTE — sentido da catraca desta empresa (confirmado pela cliente):
 * "Saída" = entrando na fábrica/posto de trabalho (chegada, volta do almoço,
 * volta de qualquer pausa). "Entrada" = saindo do posto em direção ao
 * vestiário (início de pausa, almoço, ida embora no fim do dia).
 * Ou seja, o tempo fora do posto é o intervalo "Entrada" (saiu) → "Saída"
 * (voltou) — o contrário do que os nomes sugerem à primeira vista.
 *
 * Regras aplicadas (só pares Entrada → Saída no MESMO DIA):
 * - ALMOÇO: saiu entre 10h30 e 12h42. O almoço dura 72min; o que importa é a
 *   DURAÇÃO, não a hora da volta. Até 77min (72 + 5 de tolerância) não conta;
 *   acima disso, conta tudo o que passou de 72min.
 * - OUTROS HORÁRIOS: só conta acima de 70min, descontando 60min. Pausa que
 *   começou antes das 10h30 e terminou dentro do almoço continua ignorada
 *   (normalmente é batida faltando no meio).
 * - A primeira "Saída" do dia (chegada) nunca fecha um par sozinha.
 */
function classifyPair(entrada: Date, saida: Date): { kind: OccurrenceKind; minutesOut: number; ignoredAsLunch: boolean } {
  const diffMin = (saida.getTime() - entrada.getTime()) / 60000;
  const left = fortalezaMinutesOfDay(entrada);
  const back = fortalezaMinutesOfDay(saida);

  if (left >= LUNCH_DEPARTURE_START_MIN && left <= LUNCH_END_MIN) {
    const late = diffMin - LUNCH_DURATION_MIN;
    return { kind: "almoco", minutesOut: late > LUNCH_TOLERANCE_MIN ? late : 0, ignoredAsLunch: true };
  }
  if (back >= LUNCH_START_MIN && back <= LUNCH_END_MIN) return { kind: "outros", minutesOut: 0, ignoredAsLunch: true };
  return { kind: "outros", minutesOut: diffMin > OTHER_THRESHOLD_MIN ? diffMin - OTHER_DISCOUNT_MIN : 0, ignoredAsLunch: false };
}

export interface DailyMinutesOut {
  employeeId: string;
  date: Date;
  minutesOut: number;
}

function computeDayMinutesOut(sorted: TurnstileEventLike[]): { minutesOut: number; occurrences: number; lunchMinutes: number; lunchOccurrences: number } {
  const day = { minutesOut: 0, occurrences: 0, lunchMinutes: 0, lunchOccurrences: 0 };
  for (let i = 0; i < sorted.length - 1; i++) {
    if (sorted[i].direction === "ENTRADA" && sorted[i + 1].direction === "SAIDA") {
      const { kind, minutesOut } = classifyPair(sorted[i].timestamp, sorted[i + 1].timestamp);
      if (minutesOut <= 0) continue;
      day.minutesOut += minutesOut;
      day.occurrences += 1;
      if (kind === "almoco") {
        day.lunchMinutes += minutesOut;
        day.lunchOccurrences += 1;
      }
    }
  }
  return day;
}

/**
 * Igual ao pairTurnstileGaps, mas devolve o detalhamento dia a dia (em vez de
 * somar tudo num único total) — usado na comparação histórica por dia.
 */
export function pairTurnstileGapsByDay(events: TurnstileEventLike[]): DailyMinutesOut[] {
  const byEmployeeDay = new Map<string, TurnstileEventLike[]>();
  for (const ev of events) {
    const key = `${ev.employeeId}__${fortalezaDayKey(ev.timestamp)}`;
    const list = byEmployeeDay.get(key) ?? [];
    list.push(ev);
    byEmployeeDay.set(key, list);
  }

  const results: DailyMinutesOut[] = [];
  for (const [key, list] of byEmployeeDay) {
    const [employeeId] = key.split("__");
    const sorted = [...list].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

    const { minutesOut } = computeDayMinutesOut(sorted);

    if (minutesOut > 0) {
      const d = sorted[0].timestamp;
      results.push({ employeeId, date: fortalezaCalendarDate(d), minutesOut: Math.round(minutesOut) });
    }
  }

  return results;
}

export interface PairExplanation {
  entrada: Date | null;
  saida: Date | null;
  rawMinutes: number | null;
  countedMinutes: number;
  status: "contado" | "almoco_ignorado" | "abaixo_do_limite" | "sem_par";
}

/**
 * Mesma lógica de computeDayMinutesOut, mas devolve o passo a passo de cada
 * par Entrada→Saída (contado, almoço no tempo certo, abaixo do
 * limite, ou evento avulso sem par) — usado pra investigar um dia específico
 * de um colaborador quando o número parecer estranho.
 */
export function explainDayPairs(events: TurnstileEventLike[]): PairExplanation[] {
  const sorted = [...events].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const explanations: PairExplanation[] = [];
  const usedIndexes = new Set<number>();

  for (let i = 0; i < sorted.length - 1; i++) {
    if (sorted[i].direction === "ENTRADA" && sorted[i + 1].direction === "SAIDA") {
      usedIndexes.add(i);
      usedIndexes.add(i + 1);
      const entrada = sorted[i].timestamp;
      const saida = sorted[i + 1].timestamp;
      const diffMin = (saida.getTime() - entrada.getTime()) / 60000;

      const { minutesOut, ignoredAsLunch } = classifyPair(entrada, saida);
      explanations.push({
        entrada,
        saida,
        rawMinutes: Math.round(diffMin),
        countedMinutes: Math.round(minutesOut),
        status: minutesOut > 0 ? "contado" : ignoredAsLunch && diffMin > 30 ? "almoco_ignorado" : "abaixo_do_limite",
      });
    }
  }

  for (let i = 0; i < sorted.length; i++) {
    if (!usedIndexes.has(i)) {
      const isEntrada = sorted[i].direction === "ENTRADA";
      explanations.push({
        entrada: isEntrada ? sorted[i].timestamp : null,
        saida: isEntrada ? null : sorted[i].timestamp,
        rawMinutes: null,
        countedMinutes: 0,
        status: "sem_par",
      });
    }
  }

  return explanations.sort((a, b) => (a.entrada ?? a.saida ?? new Date(0)).getTime() - (b.entrada ?? b.saida ?? new Date(0)).getTime());
}

export function pairTurnstileGaps(events: TurnstileEventLike[]): Map<string, { minutesOut: number; occurrences: number; lunchMinutes: number; lunchOccurrences: number }> {
  const byEmployeeDay = new Map<string, TurnstileEventLike[]>();
  for (const ev of events) {
    const key = `${ev.employeeId}__${fortalezaDayKey(ev.timestamp)}`;
    const list = byEmployeeDay.get(key) ?? [];
    list.push(ev);
    byEmployeeDay.set(key, list);
  }

  const totals = new Map<string, { minutesOut: number; occurrences: number; lunchMinutes: number; lunchOccurrences: number }>();
  for (const [key, list] of byEmployeeDay) {
    const employeeId = key.split("__")[0];
    const sorted = [...list].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

    const { minutesOut, occurrences, lunchMinutes, lunchOccurrences } = computeDayMinutesOut(sorted);

    if (minutesOut > 0) {
      const cur = totals.get(employeeId) ?? { minutesOut: 0, occurrences: 0, lunchMinutes: 0, lunchOccurrences: 0 };
      cur.minutesOut += minutesOut;
      cur.occurrences += occurrences;
      cur.lunchMinutes += lunchMinutes;
      cur.lunchOccurrences += lunchOccurrences;
      totals.set(employeeId, cur);
    }
  }

  return totals;
}

export interface CountedPairDetail {
  employeeId: string;
  /** Dia (meia-noite) a que o par pertence — mesmo dia da "Entrada" que abriu o par. */
  date: Date;
  /** Horário em que o colaborador saiu do posto (início da pausa contada). */
  entrada: Date;
  /** Horário em que o colaborador voltou ao posto. */
  saida: Date;
  minutesOut: number;
  /** Atraso na volta do almoço ou pausa longa em outro horário. */
  kind: OccurrenceKind;
}

/**
 * Mesma regra de pareamento de pairTurnstileGaps/pairTurnstileGapsByDay, mas
 * devolve uma linha por ocorrência efetivamente contada (par Entrada→Saída
 * válido, acima do limite da sua categoria) em vez de só o
 * total agregado — usado para localizar EM QUE HORÁRIO do dia e EM QUE MÊS
 * essas ocorrências se concentram (ex.: relatório gerencial da Catraca).
 */
export function pairTurnstileGapsDetailed(events: TurnstileEventLike[]): CountedPairDetail[] {
  const byEmployeeDay = new Map<string, TurnstileEventLike[]>();
  for (const ev of events) {
    const key = `${ev.employeeId}__${fortalezaDayKey(ev.timestamp)}`;
    const list = byEmployeeDay.get(key) ?? [];
    list.push(ev);
    byEmployeeDay.set(key, list);
  }

  const details: CountedPairDetail[] = [];
  for (const [key, list] of byEmployeeDay) {
    const employeeId = key.split("__")[0];
    const sorted = [...list].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

    for (let i = 0; i < sorted.length - 1; i++) {
      if (sorted[i].direction === "ENTRADA" && sorted[i + 1].direction === "SAIDA") {
        const entrada = sorted[i].timestamp;
        const saida = sorted[i + 1].timestamp;
        const { kind, minutesOut } = classifyPair(entrada, saida);
        if (minutesOut > 0) {
          details.push({
            employeeId,
            date: fortalezaCalendarDate(entrada),
            entrada,
            saida,
            minutesOut: Math.round(minutesOut),
            kind,
          });
        }
      }
    }
  }

  return details;
}
