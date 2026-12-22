import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { serverClockAsFortaleza } from "@/lib/analytics/turnstile-timezone";
import type { TurnstileEventLike } from "@/lib/analytics/turnstile";

interface CandidatePairRow {
  employeeId: string;
  entrada: Date;
  saida: Date;
}

/**
 * Busca no banco SÓ as batidas que podem contar como tempo fora do posto.
 *
 * Antes, a tela carregava TODAS as batidas de catraca (e seis vezes, uma por
 * indicador). Com o crescimento da tabela, isso esgota tempo/memória do
 * servidor. Aqui o próprio banco junta cada "Entrada" com a batida seguinte
 * do mesmo colaborador no mesmo dia e devolve apenas os pares
 * Entrada → Saída com mais de 70 minutos.
 *
 * As regras de negócio (janela de almoço, tolerância de 60min) continuam
 * todas em src/lib/analytics/turnstile.ts: esta função devolve as batidas no
 * mesmo formato de antes. Pares de até 70min nunca são contados (o almoço só conta acima de 77min), então
 * descartá-los no banco não muda nenhum resultado. Se o limite de 70min
 * mudar lá, mude aqui também. O "- 3 hours" da consulta é o fuso de
 * Fortaleza (ver turnstile-timezone.ts).
 */
export async function fetchCandidateTurnstileEvents(
  options: { start?: Date; end?: Date; unitId?: string } = {}
): Promise<TurnstileEventLike[]> {
  const { unitId } = options;
  const start = options.start && serverClockAsFortaleza(options.start);
  const end = options.end && serverClockAsFortaleza(options.end);

  const rows = await prisma.$queryRaw<CandidatePairRow[]>`
    SELECT "employeeId", "timestamp" AS "entrada", "proximaBatida" AS "saida"
    FROM (
      SELECT
        ev."employeeId",
        ev."timestamp",
        ev."direction",
        LEAD(ev."timestamp") OVER w AS "proximaBatida",
        LEAD(ev."direction") OVER w AS "proximoSentido"
      FROM "TurnstileEvent" ev
      ${unitId ? Prisma.sql`JOIN "Employee" emp ON emp."id" = ev."employeeId" AND emp."unitId" = ${unitId}` : Prisma.empty}
      WHERE TRUE
      ${start ? Prisma.sql`AND ev."timestamp" >= ${start}` : Prisma.empty}
      ${end ? Prisma.sql`AND ev."timestamp" <= ${end}` : Prisma.empty}
      WINDOW w AS (
        PARTITION BY ev."employeeId", date_trunc('day', ev."timestamp" - INTERVAL '3 hours')
        ORDER BY ev."timestamp"
      )
    ) pares
    WHERE "direction" = 'ENTRADA'
      AND "proximoSentido" = 'SAIDA'
      AND "proximaBatida" - "timestamp" > INTERVAL '70 minutes'
    ORDER BY "timestamp" ASC
  `;

  return rows.flatMap((r) => [
    { employeeId: r.employeeId, timestamp: r.entrada, direction: "ENTRADA" },
    { employeeId: r.employeeId, timestamp: r.saida, direction: "SAIDA" },
  ]);
}
