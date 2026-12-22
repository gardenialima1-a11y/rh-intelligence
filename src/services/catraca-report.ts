import { prisma } from "@/lib/prisma";
import { resolvePeriod } from "@/services/period";
import { fortalezaHour } from "@/lib/analytics/turnstile-timezone";
import { fetchCandidateTurnstileEvents } from "@/services/catraca-eventos";
import { pairTurnstileGaps, pairTurnstileGapsDetailed, type OccurrenceKind } from "@/lib/analytics/turnstile";
import { buildCatracaAttentionPoints, type AttentionPoint } from "@/lib/analytics/catraca-insight";
import type { ExecutiveFilters } from "@/services/dashboard-executivo";

const MONTH_LABELS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export interface CatracaReportKpis {
  totalMinutes: number;
  totalHours: number;
  totalOccurrences: number;
  avgMinutesPerEmployee: number;
  criticalEmployees: number;
  monitoredEmployees: number;
}

export interface CatracaReportHourBucket {
  hour: number;
  occurrences: number;
  minutes: number;
}

export interface CatracaReportAreaRow {
  name: string;
  hours: number;
  minutes: number;
  occurrences: number;
  employees: number;
}

export interface CatracaReportMonthRow {
  key: string;
  label: string;
  occurrences: number;
  minutes: number;
  daysWithData: number;
  occurrencesPerDay: number;
}

export interface CatracaReportEmployeeRow {
  employeeId: string;
  name: string;
  unit: string;
  area: string | null;
  sector: string | null;
  minutesOut: number;
  occurrences: number;
}

export interface CatracaReportKindSummary {
  occurrences: number;
  minutes: number;
  avgMinutes: number;
  employees: number;
}

/** Uma linha por ocorrência contada, para o leitor conferir a conta. */
export interface CatracaReportOccurrenceRow {
  name: string;
  kind: OccurrenceKind;
  entrada: Date;
  saida: Date;
  rawMinutes: number;
  minutesOut: number;
}

export interface CatracaReportData {
  periodStart: Date;
  periodEnd: Date;
  kpis: CatracaReportKpis;
  attentionPoints: AttentionPoint[];
  hourly: CatracaReportHourBucket[];
  peakHour: { hour: number; occurrences: number; pct: number } | null;
  byArea: CatracaReportAreaRow[];
  monthlyTrend: CatracaReportMonthRow[];
  criticalRanking: CatracaReportEmployeeRow[];
  ranking: CatracaReportEmployeeRow[];
  lunch: CatracaReportKindSummary;
  other: CatracaReportKindSummary;
  occurrences: CatracaReportOccurrenceRow[];
}

/**
 * Monta todos os dados do relatório gerencial da Catraca (KPIs, horário de
 * pico, distribuição por setor, evolução mensal e ranking de colaboradores
 * críticos) a partir de uma única leitura dos eventos de catraca no período
 * — usado pela exportação em PDF (src/app/api/reports/catraca).
 *
 * Reaproveita as mesmas regras de negócio já validadas em
 * src/lib/analytics/turnstile.ts (pairTurnstileGaps / pairTurnstileGapsDetailed)
 * e o mesmo texto de pontos de atenção do dashboard (buildCatracaAttentionPoints).
 */
export async function getCatracaReportData(filters: ExecutiveFilters): Promise<CatracaReportData> {
  const range = resolvePeriod(filters.period);

  // O banco já devolve só as batidas que podem contar como tempo fora do
  // posto (ver catraca-eventos.ts); os dados de cada funcionário são
  // buscados à parte, uma única vez por pessoa.
  const events = await fetchCandidateTurnstileEvents({ start: range.start, end: range.end, unitId: filters.unitId });

  const employeeIds = Array.from(new Set(events.map((e) => e.employeeId)));

  const employees = employeeIds.length
    ? await prisma.employee.findMany({
        where: { id: { in: employeeIds } },
        select: {
          id: true,
          name: true,
          unit: { select: { name: true } },
          costCenter: { select: { area: true, name: true } },
          secondaryCostCenter: { select: { name: true } },
        },
      })
    : [];

  const employeeInfo = new Map<
    string,
    { name: string; unit: string; area: string | null; sector: string | null; secondarySector: string | null }
  >();
  for (const emp of employees) {
    employeeInfo.set(emp.id, {
      name: emp.name,
      unit: emp.unit.name,
      area: emp.costCenter?.area ?? null,
      sector: emp.costCenter?.name ?? null,
      secondarySector: emp.secondaryCostCenter?.name ?? null,
    });
  }

  const totals = pairTurnstileGaps(events);
  const detailed = pairTurnstileGapsDetailed(events);

  // ---- KPIs -----------------------------------------------------------
  let totalMinutes = 0;
  let totalOccurrences = 0;
  let criticalEmployees = 0;
  for (const { minutesOut, occurrences } of totals.values()) {
    totalMinutes += minutesOut;
    totalOccurrences += occurrences;
    if (minutesOut > 120) criticalEmployees += 1;
  }
  const monitoredEmployees = totals.size;
  const avgMinutesPerEmployee = monitoredEmployees > 0 ? totalMinutes / monitoredEmployees : 0;

  // ---- Horário de pico (hora de saída do posto nas ocorrências contadas) --
  const hourMap = new Map<number, { occurrences: number; minutes: number }>();
  for (const d of detailed) {
    const cur = hourMap.get(fortalezaHour(d.entrada)) ?? { occurrences: 0, minutes: 0 };
    cur.occurrences += 1;
    cur.minutes += d.minutesOut;
    hourMap.set(fortalezaHour(d.entrada), cur);
  }
  const hourly = Array.from(hourMap.entries())
    .sort(([a], [b]) => a - b)
    .map(([hour, v]) => ({ hour, ...v }));
  const topHour = [...hourly].sort((a, b) => b.occurrences - a.occurrences)[0] ?? null;
  const peakHour = topHour && detailed.length > 0 ? { hour: topHour.hour, occurrences: topHour.occurrences, pct: Math.round((topHour.occurrences / detailed.length) * 100) } : null;

  // ---- Por área/setor (CostCenter.area — Produção, Logística, ...) -----
  const areaMap = new Map<string, { minutes: number; occurrences: number; employees: Set<string> }>();
  for (const [employeeId, { minutesOut, occurrences }] of totals) {
    const info = employeeInfo.get(employeeId);
    const key = info?.area ?? "Sem área definida";
    const cur = areaMap.get(key) ?? { minutes: 0, occurrences: 0, employees: new Set<string>() };
    cur.minutes += minutesOut;
    cur.occurrences += occurrences;
    cur.employees.add(employeeId);
    areaMap.set(key, cur);
  }
  const byArea = Array.from(areaMap.entries())
    .map(([name, v]) => ({
      name,
      hours: Math.round((v.minutes / 60) * 10) / 10,
      minutes: Math.round(v.minutes),
      occurrences: v.occurrences,
      employees: v.employees.size,
    }))
    .sort((a, b) => b.minutes - a.minutes);

  // ---- Evolução mensal (normalizada por dia com leitura de catraca) ----
  const monthMap = new Map<string, { occurrences: number; minutes: number; days: Set<string> }>();
  for (const d of detailed) {
    const key = d.date.toISOString().slice(0, 7);
    const cur = monthMap.get(key) ?? { occurrences: 0, minutes: 0, days: new Set<string>() };
    cur.occurrences += 1;
    cur.minutes += d.minutesOut;
    cur.days.add(d.date.toISOString().slice(0, 10));
    monthMap.set(key, cur);
  }
  const monthlyTrend = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => {
      const [year, month] = key.split("-").map(Number);
      return {
        key,
        label: `${MONTH_LABELS[month - 1]}/${year}`,
        occurrences: v.occurrences,
        minutes: Math.round(v.minutes),
        daysWithData: v.days.size,
        occurrencesPerDay: v.days.size > 0 ? Math.round((v.occurrences / v.days.size) * 10) / 10 : 0,
      };
    });

  // ---- Ranking de colaboradores ----------------------------------------
  const allRows: CatracaReportEmployeeRow[] = Array.from(totals.entries())
    .map(([employeeId, v]) => {
      const info = employeeInfo.get(employeeId);
      return {
        employeeId,
        name: info?.name ?? "—",
        unit: info?.unit ?? "—",
        area: info?.area ?? null,
        sector: info?.secondarySector ?? info?.sector ?? null,
        minutesOut: Math.round(v.minutesOut),
        occurrences: v.occurrences,
      };
    })
    .sort((a, b) => b.minutesOut - a.minutesOut);

  const criticalRanking = allRows.filter((r) => r.minutesOut > 120);

  // ---- Pontos de atenção (mesmo texto usado no dashboard) --------------
  const byUnitMap = new Map<string, number>();
  for (const [employeeId, { minutesOut }] of totals) {
    const key = employeeInfo.get(employeeId)?.unit ?? "—";
    byUnitMap.set(key, (byUnitMap.get(key) ?? 0) + minutesOut);
  }
  const byUnit = Array.from(byUnitMap.entries()).map(([name, value]) => ({ name, value: Math.round(value) }));

  // O comparativo "melhorou/piorou" usa TODO o histórico, não o período do
  // relatório — por isso não entra no PDF.
  const attentionPoints = buildCatracaAttentionPoints({
    criticalEmployees,
    ranking: allRows.slice(0, 15).map((r) => ({ name: r.name, value: r.minutesOut })),
    byUnit,
    historico: { dates: [], rows: [] },
  });

  const summarize = (kind: OccurrenceKind) => {
    const rows = detailed.filter((d) => d.kind === kind);
    const minutes = rows.reduce((acc, d) => acc + d.minutesOut, 0);
    return {
      occurrences: rows.length,
      minutes,
      avgMinutes: rows.length > 0 ? Math.round(minutes / rows.length) : 0,
      employees: new Set(rows.map((d) => d.employeeId)).size,
    };
  };

  const occurrences: CatracaReportOccurrenceRow[] = detailed
    .map((d) => ({
      name: employeeInfo.get(d.employeeId)?.name ?? "—",
      kind: d.kind,
      entrada: d.entrada,
      saida: d.saida,
      rawMinutes: Math.round((d.saida.getTime() - d.entrada.getTime()) / 60000),
      minutesOut: d.minutesOut,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.entrada.getTime() - b.entrada.getTime());

  return {
    periodStart: range.start,
    periodEnd: range.end,
    kpis: {
      totalMinutes: Math.round(totalMinutes),
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      totalOccurrences,
      avgMinutesPerEmployee: Math.round(avgMinutesPerEmployee),
      criticalEmployees,
      monitoredEmployees,
    },
    attentionPoints,
    hourly,
    peakHour,
    byArea,
    monthlyTrend,
    criticalRanking,
    ranking: allRows.slice(0, 15),
    lunch: summarize("almoco"),
    other: summarize("outros"),
    occurrences,
  };
}
