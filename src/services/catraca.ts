import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { resolvePeriod } from "@/services/period";
import { fetchCandidateTurnstileEvents } from "@/services/catraca-eventos";
import { pairTurnstileGaps } from "@/lib/analytics/turnstile";
import type { ExecutiveFilters } from "@/services/dashboard-executivo";

interface EmployeeMinutes {
  employeeId: string;
  name: string;
  unit: string;
  secondarySector: string | null;
  minutesOut: number;
  occurrences: number;
  lunchMinutes: number;
  otherMinutes: number;
}

// `cache` faz os cinco indicadores da tela (KPIs, ranking, unidade, setor e
// tabela) compartilharem UMA única consulta por carregamento de página.
const computeTimeOutside = cache(async (filters: ExecutiveFilters): Promise<EmployeeMinutes[]> => {
  const range = resolvePeriod(filters.period);

  const events = await fetchCandidateTurnstileEvents({ start: range.start, end: range.end, unitId: filters.unitId });

  const employeeIds = Array.from(new Set(events.map((e) => e.employeeId)));
  const employees = employeeIds.length
    ? await prisma.employee.findMany({
        where: { id: { in: employeeIds } },
        select: { id: true, name: true, unit: { select: { name: true } }, secondaryCostCenter: { select: { name: true } } },
      })
    : [];

  const employeeInfo = new Map<string, { name: string; unit: string; secondarySector: string | null }>();
  for (const emp of employees) {
    employeeInfo.set(emp.id, {
      name: emp.name,
      unit: emp.unit.name,
      secondarySector: emp.secondaryCostCenter?.name ?? null,
    });
  }

  const totals = pairTurnstileGaps(events);

  const results: EmployeeMinutes[] = [];
  for (const [employeeId, { minutesOut, occurrences, lunchMinutes }] of totals) {
    const info = employeeInfo.get(employeeId);
    if (!info) continue;
    results.push({
      employeeId,
      name: info.name,
      unit: info.unit,
      secondarySector: info.secondarySector,
      minutesOut: Math.round(minutesOut),
      occurrences,
      lunchMinutes: Math.round(lunchMinutes),
      otherMinutes: Math.round(minutesOut - lunchMinutes),
    });
  }

  return results.sort((a, b) => b.minutesOut - a.minutesOut);
});

export async function getCatracaKpis(filters: ExecutiveFilters) {
  const data = await computeTimeOutside(filters);
  const totalMinutes = data.reduce((acc, d) => acc + d.minutesOut, 0);
  const totalOccurrences = data.reduce((acc, d) => acc + d.occurrences, 0);
  const avgMinutesPerEmployee = data.length > 0 ? totalMinutes / data.length : 0;

  return {
    totalMinutes,
    totalHours: totalMinutes / 60,
    lunchHours: data.reduce((acc, d) => acc + d.lunchMinutes, 0) / 60,
    otherHours: data.reduce((acc, d) => acc + d.otherMinutes, 0) / 60,
    totalOccurrences,
    avgMinutesPerEmployee,
    criticalEmployees: data.filter((d) => d.minutesOut > 120).length,
  };
}

export async function getCatracaRanking(filters: ExecutiveFilters) {
  const data = await computeTimeOutside(filters);
  return data.slice(0, 15).map((d) => ({ name: d.name, value: d.minutesOut }));
}

export async function getCatracaByUnit(filters: ExecutiveFilters) {
  const data = await computeTimeOutside(filters);
  const map = new Map<string, number>();
  for (const d of data) map.set(d.unit, (map.get(d.unit) ?? 0) + d.minutesOut);
  return Array.from(map.entries()).map(([name, value]) => ({ name, value: Math.round(value) }));
}

export async function getCatracaBySecondarySector(filters: ExecutiveFilters) {
  const data = await computeTimeOutside(filters);
  const map = new Map<string, number>();
  for (const d of data) {
    const key = d.secondarySector ?? "Sem setor secundário";
    map.set(key, (map.get(key) ?? 0) + d.minutesOut);
  }
  return Array.from(map.entries())
    .map(([name, value]) => ({ name, value: Math.round(value) }))
    .sort((a, b) => b.value - a.value);
}

export async function getCatracaTable(filters: ExecutiveFilters) {
  const data = await computeTimeOutside(filters);
  return data.slice(0, 50);
}
