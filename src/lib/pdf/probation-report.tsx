import { Document, Page, View, Text, StyleSheet } from "@react-pdf/renderer";
import { ReportHeader } from "@/lib/pdf/report-header";

interface ProbationReportRow {
  name: string;
  registration: string;
  position: string;
  costCenter: string;
  manager: string;
  admissionDate: Date;
  checkpoint1: Date;
  checkpoint2: Date;
  checkpoint3: Date;
  status30: string;
  status60: string;
  status85: string;
  alerta: boolean;
  proximoCheckpoint: number | null;
  diasProximoCheckpoint: number | null;
}

const STATUS_LABEL: Record<string, string> = {
  EM_AVALIACAO: "Em avaliação",
  APROVADO: "Aprovado",
  REPROVADO: "Reprovado",
  PRAZO_EXPIRADO_NAO_AVALIADO: "Expirado — não avaliado",
};

const styles = StyleSheet.create({
  page: { padding: 28, fontSize: 9, fontFamily: "Helvetica" },
  summaryRow: { flexDirection: "row", gap: 10, marginBottom: 16 },
  summaryBox: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#E5E1D8",
    borderRadius: 6,
    padding: 8,
  },
  summaryLabel: { fontSize: 7, color: "#6B7280", marginBottom: 2 },
  summaryValue: { fontSize: 16, fontWeight: 700, color: "#1E2A4A" },
  table: { display: "flex", width: "100%" },
  tableHeaderRow: {
    flexDirection: "row",
    backgroundColor: "#1E2A4A",
    paddingVertical: 5,
    paddingHorizontal: 4,
  },
  tableHeaderCell: { color: "#FDFBF6", fontSize: 7.5, fontWeight: 700 },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: "#E5E1D8",
  },
  tableRowAlert: { backgroundColor: "#FBF0DD" },
  cell: { fontSize: 7.5, color: "#1F2937" },
  colName: { width: "15%" },
  colReg: { width: "6%" },
  colPos: { width: "11%" },
  colSector: { width: "10%" },
  colManager: { width: "10%" },
  colAdm: { width: "7%" },
  colCheckpoint: { width: "11%" },
  colPrazo: { width: "8%" },
  subDate: { fontSize: 6.5, color: "#6B7280" },
  footer: { marginTop: 16, fontSize: 7.5, color: "#6B7280" },
});

function formatDate(d: Date): string {
  return new Intl.DateTimeFormat("pt-BR").format(d);
}

export function ProbationReportDocument({
  rows,
  logoDataUrl,
}: {
  rows: ProbationReportRow[];
  logoDataUrl: string | null;
}) {
  const emAlerta = rows.filter((r) => r.alerta).length;
  const reprovados = rows.filter((r) => r.status30 === "REPROVADO" || r.status60 === "REPROVADO" || r.status85 === "REPROVADO").length;

  return (
    <Document title="Relatório de Período de Experiência">
      <Page size="A4" orientation="landscape" style={styles.page}>
        <ReportHeader title="Período de Experiência — Status Atual" logoDataUrl={logoDataUrl} />

        <View style={styles.summaryRow}>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryLabel}>EM PERÍODO DE EXPERIÊNCIA</Text>
            <Text style={styles.summaryValue}>{rows.length}</Text>
          </View>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryLabel}>AVALIAÇÃO VENCENDO (10 DIAS OU MENOS)</Text>
            <Text style={styles.summaryValue}>{emAlerta}</Text>
          </View>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryLabel}>REPROVADOS NO PERÍODO</Text>
            <Text style={styles.summaryValue}>{reprovados}</Text>
          </View>
        </View>

        <View style={styles.table}>
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.tableHeaderCell, styles.colName]}>Colaborador</Text>
            <Text style={[styles.tableHeaderCell, styles.colReg]}>Matrícula</Text>
            <Text style={[styles.tableHeaderCell, styles.colPos]}>Cargo</Text>
            <Text style={[styles.tableHeaderCell, styles.colSector]}>Setor</Text>
            <Text style={[styles.tableHeaderCell, styles.colManager]}>Gestor</Text>
            <Text style={[styles.tableHeaderCell, styles.colAdm]}>Admissão</Text>
            <Text style={[styles.tableHeaderCell, styles.colCheckpoint]}>Avaliação 30d</Text>
            <Text style={[styles.tableHeaderCell, styles.colCheckpoint]}>Avaliação 60d</Text>
            <Text style={[styles.tableHeaderCell, styles.colCheckpoint]}>Avaliação final 85d</Text>
            <Text style={[styles.tableHeaderCell, styles.colPrazo]}>Prazo</Text>
          </View>
          {rows.map((r, i) => (
            <View key={i} style={[styles.tableRow, r.alerta ? styles.tableRowAlert : {}]}>
              <Text style={[styles.cell, styles.colName]}>{r.name}</Text>
              <Text style={[styles.cell, styles.colReg]}>{r.registration}</Text>
              <Text style={[styles.cell, styles.colPos]}>{r.position}</Text>
              <Text style={[styles.cell, styles.colSector]}>{r.costCenter}</Text>
              <Text style={[styles.cell, styles.colManager]}>{r.manager}</Text>
              <Text style={[styles.cell, styles.colAdm]}>{formatDate(r.admissionDate)}</Text>
              {[
                { date: r.checkpoint1, status: r.status30 },
                { date: r.checkpoint2, status: r.status60 },
                { date: r.checkpoint3, status: r.status85 },
              ].map((cp, j) => (
                <View key={j} style={styles.colCheckpoint}>
                  <Text style={styles.subDate}>{formatDate(cp.date)}</Text>
                  <Text style={styles.cell}>{STATUS_LABEL[cp.status] ?? cp.status}</Text>
                </View>
              ))}
              <Text style={[styles.cell, styles.colPrazo]}>
                {r.alerta && r.proximoCheckpoint !== null
                  ? `${r.proximoCheckpoint}d: faltam ${r.diasProximoCheckpoint} dia(s)`
                  : "—"}
              </Text>
            </View>
          ))}
        </View>

        <Text style={styles.footer}>
          Avaliações aos 30, 60 e 85 dias da admissão (a de 85 dias é a decisão final). Linhas destacadas: faltam 10
          dias ou menos para uma avaliação que ainda não foi registrada.
        </Text>
      </Page>
    </Document>
  );
}
