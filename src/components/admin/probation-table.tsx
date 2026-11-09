"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { ProbationFormDialog } from "@/components/admin/probation-form-dialog";
import { computeProbationView, type ProbationCheckpointDay } from "@/lib/analytics/probation";
import { formatDate } from "@/lib/utils";

const ALL_MANAGERS = "__todos__";

interface ProbationRow {
  id: string;
  name: string;
  registration: string;
  admissionDate: Date;
  isActive?: boolean;
  position: { name: string } | null;
  costCenter: { name: string } | null;
  manager: { name: string } | null;
  probationTracking: {
    avaliador: string | null;
    status30: string;
    status60: string;
    status85?: string;
    foraDoPrazo30?: boolean;
    foraDoPrazo60?: boolean;
    foraDoPrazo85?: boolean;
    notes: string | null;
  } | null;
}

function StatusBadge({ status }: { status: string }) {
  if (status === "APROVADO") return <Badge variant="success">Aprovado</Badge>;
  if (status === "REPROVADO") return <Badge variant="danger">Reprovado</Badge>;
  if (status === "PRAZO_EXPIRADO_NAO_AVALIADO") return <Badge variant="danger">Prazo expirado — não avaliado</Badge>;
  return <Badge variant="outline">Em avaliação</Badge>;
}

function PrazoBadge({
  diasRestantes,
  alerta,
  proximoCheckpoint,
  diasProximoCheckpoint,
}: {
  diasRestantes: number;
  alerta: boolean;
  proximoCheckpoint: ProbationCheckpointDay | null;
  diasProximoCheckpoint: number | null;
}) {
  if (alerta && proximoCheckpoint !== null && diasProximoCheckpoint !== null) {
    return (
      <Badge variant="warning">
        {diasProximoCheckpoint === 0
          ? `Avaliação de ${proximoCheckpoint}d vence hoje`
          : `Avaliação de ${proximoCheckpoint}d: faltam ${diasProximoCheckpoint} dia${diasProximoCheckpoint === 1 ? "" : "s"}`}
      </Badge>
    );
  }
  if (diasRestantes < 0) return <Badge variant="outline">Prazo encerrado</Badge>;
  if (proximoCheckpoint !== null && diasProximoCheckpoint !== null) {
    return (
      <span className="text-xs text-muted-foreground">
        Próxima: {proximoCheckpoint}d em {diasProximoCheckpoint} dias
      </span>
    );
  }
  return <span className="text-xs text-muted-foreground">{diasRestantes} dias até o fim</span>;
}

function CheckpointCell({ date, status, foraDoPrazo, naoSeAplica }: { date: Date; status: string; foraDoPrazo: boolean; naoSeAplica?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{formatDate(date)}</span>
      {naoSeAplica ? (
        <span className="text-xs text-muted-foreground">Não se aplica (regra antiga 30/90)</span>
      ) : (
        <>
          <StatusBadge status={status} />
          {foraDoPrazo && <Badge variant="gold">Avaliado fora do prazo</Badge>}
        </>
      )}
    </div>
  );
}

export function ProbationTable({
  rows,
  variant = "andamento",
  showManagerFilter = false,
}: {
  rows: ProbationRow[];
  variant?: "andamento" | "historico";
  showManagerFilter?: boolean;
}) {
  const [managerFilter, setManagerFilter] = React.useState(ALL_MANAGERS);

  const managers = React.useMemo(
    () => Array.from(new Set(rows.map((r) => r.manager?.name).filter((n): n is string => !!n))).sort(),
    [rows]
  );

  const filteredRows =
    showManagerFilter && managerFilter !== ALL_MANAGERS
      ? rows.filter((r) => r.manager?.name === managerFilter)
      : rows;

  return (
    <div className="flex flex-col gap-3">
      {showManagerFilter && managers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={managerFilter} onValueChange={setManagerFilter}>
            <SelectTrigger className="w-[220px]"><SelectValue placeholder="Filtrar por gestor" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_MANAGERS}>Todos os gestores</SelectItem>
              {managers.map((m) => (
                <SelectItem key={m} value={m}>{m}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">{filteredRows.length} de {rows.length}</span>
        </div>
      )}

      <Table containerClassName="max-h-[65vh]">
      <TableHeader>
        <TableRow>
          <TableHead>Colaborador</TableHead>
          <TableHead>Cargo</TableHead>
          <TableHead>Setor</TableHead>
          <TableHead>Gestor</TableHead>
          <TableHead>Admissão</TableHead>
          <TableHead>Avaliação 30d</TableHead>
          <TableHead>Avaliação 60d</TableHead>
          <TableHead>Avaliação final (85d)</TableHead>
          {variant === "andamento" && <TableHead>Prazo</TableHead>}
          {variant === "historico" && <TableHead>Situação</TableHead>}
          <TableHead>Avaliador</TableHead>
          <TableHead>Ações</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {filteredRows.map((r) => {
          const v = computeProbationView(r.admissionDate, r.probationTracking);

          return (
            <TableRow key={r.id}>
              <TableCell>{r.name}</TableCell>
              <TableCell>{r.position?.name ?? "—"}</TableCell>
              <TableCell>{r.costCenter?.name ?? "—"}</TableCell>
              <TableCell>{r.manager?.name ?? "—"}</TableCell>
              <TableCell>{formatDate(r.admissionDate)}</TableCell>
              <TableCell>
                <CheckpointCell date={v.dates.checkpoint1} status={v.status30} foraDoPrazo={v.foraDoPrazo30} />
              </TableCell>
              <TableCell>
                <CheckpointCell date={v.dates.checkpoint2} status={v.status60} foraDoPrazo={v.foraDoPrazo60} naoSeAplica={v.regraAntiga} />
              </TableCell>
              <TableCell>
                <CheckpointCell date={v.dates.checkpoint3} status={v.status85} foraDoPrazo={v.foraDoPrazo85} />
              </TableCell>
              {variant === "andamento" && (
                <TableCell>
                  <PrazoBadge diasRestantes={v.diasRestantes} alerta={v.alerta} proximoCheckpoint={v.proximoCheckpoint} diasProximoCheckpoint={v.diasProximoCheckpoint} />
                </TableCell>
              )}
              {variant === "historico" && (
                <TableCell>
                  {r.isActive === false ? (
                    <Badge variant="outline">Inativo</Badge>
                  ) : (
                    <Badge variant="success">Ativo</Badge>
                  )}
                </TableCell>
              )}
              <TableCell>{r.probationTracking?.avaliador ?? r.manager?.name ?? "—"}</TableCell>
              <TableCell>
                <ProbationFormDialog
                  employeeId={r.id}
                  employeeName={r.name}
                  managerName={r.manager?.name ?? null}
                  defaultValues={{
                    avaliador: r.probationTracking?.avaliador ?? r.manager?.name ?? null,
                    status30: (r.probationTracking?.status30 as "EM_AVALIACAO" | "APROVADO" | "REPROVADO") ?? "EM_AVALIACAO",
                    status60: (r.probationTracking?.status60 as "EM_AVALIACAO" | "APROVADO" | "REPROVADO") ?? "EM_AVALIACAO",
                    status85: (r.probationTracking?.status85 as "EM_AVALIACAO" | "APROVADO" | "REPROVADO") ?? "EM_AVALIACAO",
                    foraDoPrazo30: r.probationTracking?.foraDoPrazo30 ?? false,
                    foraDoPrazo60: r.probationTracking?.foraDoPrazo60 ?? false,
                    foraDoPrazo85: r.probationTracking?.foraDoPrazo85 ?? false,
                    notes: r.probationTracking?.notes ?? null,
                  }}
                />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
      </Table>
    </div>
  );
}
