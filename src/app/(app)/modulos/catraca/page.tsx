import { resolveScopedFilters } from "@/lib/scope";
import { ScanFace, Clock3, AlertOctagon, ListChecks } from "lucide-react";
import { ModuleHeader } from "@/components/dashboard/module-header";
import { ModuleViewTabs } from "@/components/dashboard/module-view-tabs";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { RankingBarChart } from "@/components/dashboard/ranking-bar-chart";
import { RankingPieChart } from "@/components/dashboard/ranking-pie-chart";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { formatNumber } from "@/lib/utils";
import { TurnstileImportDialog } from "@/components/admin/turnstile-import-dialog";
import { CatracaDayDetailDialog } from "@/components/admin/catraca-day-detail-dialog";
import { CatracaHistoricoTable } from "@/components/dashboard/catraca-historico-table";
import { AttentionPointsCard } from "@/components/dashboard/attention-points-card";
import { CatracaReportExportDialog } from "@/components/dashboard/catraca-report-export-dialog";
import { buildCatracaAttentionPoints } from "@/lib/analytics/catraca-insight";
import { getCatracaKpis, getCatracaRanking, getCatracaByUnit, getCatracaBySecondarySector, getCatracaTable } from "@/services/catraca";
import { getCatracaHistorico } from "@/services/catraca-historico";

// Mesmo limite já usado em Absenteísmo e SST.
export const maxDuration = 60;

export default async function CatracaPage({
  searchParams,
}: {
  searchParams: Promise<{ unidade?: string; periodo?: string }>;
}) {
  const params = await searchParams;
  const filters = await resolveScopedFilters(params);

  const [kpis, ranking, byUnit, bySecondarySector, table, historico] = await Promise.all([
    getCatracaKpis(filters),
    getCatracaRanking(filters),
    getCatracaByUnit(filters),
    getCatracaBySecondarySector(filters),
    getCatracaTable(filters),
    getCatracaHistorico(),
  ]);

  const attentionPoints = buildCatracaAttentionPoints({
    criticalEmployees: kpis.criticalEmployees,
    ranking,
    byUnit,
    historico,
  });

  const executive = (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <KpiCard label="Atraso na volta do almoço" value={`${kpis.lunchHours.toFixed(1)} h`} icon={Clock3} accent="gold" tooltip={"Pausas iniciadas entre 10h30 e 12h42. O almoço dura 1h12; com até 5 min de atraso não conta, acima disso conta tudo o que passou de 1h12."} />
        <KpiCard label="Fora do posto em outros horários" value={`${kpis.otherHours.toFixed(1)} h`} icon={ScanFace} accent="navy" tooltip={"Pausas fora do almoço com mais de 70 min, descontando 60 min."} />
        <KpiCard label="Ocorrências" value={formatNumber(kpis.totalOccurrences)} icon={ListChecks} accent="navy" tooltip={"Total de atrasos na volta do almoço e pausas longas em outros horários no período."} />
        <KpiCard label="Colaboradores críticos" value={formatNumber(kpis.criticalEmployees)} icon={AlertOctagon} accent="danger" tooltip={"Colaboradores cujo total de minutos fora do posto no período passou de 120 minutos."} />
      </div>
      <AttentionPointsCard points={attentionPoints} />
      <Card>
        <CardHeader>
          <CardTitle>Tempo fora do posto por setor secundário (minutos)</CardTitle>
        </CardHeader>
        <CardContent>
          {bySecondarySector.length > 0 ? <RankingPieChart data={bySecondarySector} /> : <p className="text-sm text-muted-foreground">Sem ocorrências no período.</p>}
        </CardContent>
      </Card>
    </div>
  );

  const managerial = (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Ranking de colaboradores (minutos fora do posto)</CardTitle>
        </CardHeader>
        <CardContent>
          {ranking.length > 0 ? <RankingBarChart data={ranking} color="#B23A48" /> : <p className="text-sm text-muted-foreground">Sem ocorrências no período.</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Histórico comparativo por dia</CardTitle>
        </CardHeader>
        <CardContent>
          <CatracaHistoricoTable data={historico} />
        </CardContent>
      </Card>
    </div>
  );

  const operational = (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle>Detalhamento por colaborador</CardTitle>
        <div className="flex gap-2">
          <CatracaDayDetailDialog />
          <TurnstileImportDialog />
        </div>
      </CardHeader>
      <CardContent>
        {table.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhum registro de catraca ainda. Clique em &quot;Importar relatório de catraca&quot; para subir o arquivo.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Colaborador</TableHead>
                <TableHead>Unidade</TableHead>
                <TableHead>Ocorrências</TableHead>
                <TableHead>Atraso no almoço</TableHead>
                <TableHead>Outros horários</TableHead>
                <TableHead>Total</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.map((d) => (
                <TableRow key={d.employeeId}>
                  <TableCell>{d.name}</TableCell>
                  <TableCell>{d.unit}</TableCell>
                  <TableCell>{d.occurrences}</TableCell>
                  <TableCell>{d.lunchMinutes} min</TableCell>
                  <TableCell>{d.otherMinutes} min</TableCell>
                  <TableCell>{d.minutesOut} min</TableCell>
                  <TableCell>
                    {d.minutesOut > 120 ? <Badge variant="danger">Crítico</Badge> : <Badge variant="outline">Normal</Badge>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );

  const analytical = (
    <Card>
      <CardHeader>
        <CardTitle>Indicadores analíticos</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <KpiCard label="Tempo total" value={`${kpis.totalHours.toFixed(0)} h`} icon={Clock3} accent="gold" tooltip={"Soma de todos os minutos que os colaboradores ficaram fora do posto no período, convertida em horas."} />
        <KpiCard label="Colaboradores críticos" value={formatNumber(kpis.criticalEmployees)} icon={AlertOctagon} accent="danger" tooltip={"Colaboradores cujo total de minutos fora do posto no período passou de 120 minutos."} />
        <KpiCard label="Média por colaborador" value={`${kpis.avgMinutesPerEmployee.toFixed(0)} min`} icon={ScanFace} accent="navy" tooltip={"Tempo total fora do posto (em minutos) dividido pelo número de colaboradores com ao menos um registro de catraca no período."} />
      </CardContent>
    </Card>
  );

  return (
    <div className="flex flex-col gap-6">
      <ModuleHeader
        title="Catraca e Permanência Fora do Posto"
        description="Monitoramento do tempo fora do posto de trabalho a partir dos dados de catraca."
        moduleKey="catraca"
        actions={<CatracaReportExportDialog unitId={filters.unitId} />}
      />
      <ModuleViewTabs executive={executive} managerial={managerial} operational={operational} analytical={analytical} />
    </div>
  );
}
