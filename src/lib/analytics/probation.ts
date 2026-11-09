/**
 * Período de experiência — regra atual: 3 avaliações, aos 30, 60 e 85 dias
 * após a admissão. A avaliação de 85 dias é a decisão final (efetiva ou não),
 * feita antes de completar os 90 dias do contrato de experiência.
 */
export const PROBATION_CHECKPOINT_DAYS = [30, 60, 85] as const;
export type ProbationCheckpointDay = (typeof PROBATION_CHECKPOINT_DAYS)[number];

/** Dia do checkpoint final (fim do acompanhamento). */
export const PROBATION_FINAL_DAY = 85;

/**
 * Data em que a regra 30/60/85 começou a valer. Antes disso a regra era 30/90
 * e a decisão final ficava gravada no campo status60. Quem terminou o período
 * de experiência antes desta data continua mostrando a decisão antiga como
 * "final" no histórico — nada se perde.
 */
export const NOVA_REGRA_DESDE = new Date("2026-11-09T00:00:00-03:00");

export interface ProbationDates {
  checkpoint1: Date; // 30 dias após admissão (1ª avaliação)
  checkpoint2: Date; // 60 dias após admissão (2ª avaliação)
  checkpoint3: Date; // 85 dias após admissão (avaliação final)
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function computeProbationDates(admissionDate: Date): ProbationDates {
  return {
    checkpoint1: addDays(admissionDate, 30),
    checkpoint2: addDays(admissionDate, 60),
    checkpoint3: addDays(admissionDate, 85),
  };
}

export type StoredProbationStatus = "EM_AVALIACAO" | "APROVADO" | "REPROVADO";
export type DisplayProbationStatus = "EM_AVALIACAO" | "APROVADO" | "REPROVADO" | "PRAZO_EXPIRADO_NAO_AVALIADO";

/**
 * Se o gestor já decidiu (Aprovado/Reprovado), mostra a decisão. Se ainda não
 * decidiu e o prazo do checkpoint já passou, sinaliza "prazo expirado — não
 * avaliado" (alerta de atenção). Se o prazo ainda não chegou, mostra "Em avaliação".
 */
export function resolveDisplayStatus(stored: StoredProbationStatus, checkpointDate: Date, now: Date = new Date()): DisplayProbationStatus {
  if (stored === "APROVADO" || stored === "REPROVADO") return stored;
  if (now.getTime() > checkpointDate.getTime()) return "PRAZO_EXPIRADO_NAO_AVALIADO";
  return "EM_AVALIACAO";
}

/** Ainda dentro do período de experiência hoje (não passou do checkpoint final)? */
export function isWithinProbationWindow(admissionDate: Date, now: Date = new Date(), windowDays = PROBATION_FINAL_DAY, gracePeriodDays = 15): boolean {
  const daysSinceAdmission = Math.floor((now.getTime() - admissionDate.getTime()) / 86400000);
  return daysSinceAdmission >= 0 && daysSinceAdmission <= windowDays + gracePeriodDays;
}

export interface ProbationTrackingInput {
  status30?: string | null;
  status60?: string | null;
  status85?: string | null;
  foraDoPrazo30?: boolean | null;
  foraDoPrazo60?: boolean | null;
  foraDoPrazo85?: boolean | null;
}

export interface ProbationView {
  dates: ProbationDates;
  status30: DisplayProbationStatus;
  status60: DisplayProbationStatus;
  status85: DisplayProbationStatus;
  foraDoPrazo30: boolean;
  foraDoPrazo60: boolean;
  foraDoPrazo85: boolean;
  /** true quando o período terminou na regra antiga (30/90) — a decisão final veio do status60. */
  regraAntiga: boolean;
  /** Dias até o checkpoint final de 85 dias (negativo se já passou). */
  diasRestantes: number;
  /** Próximo checkpoint ainda sem decisão e que ainda não venceu (30, 60 ou 85), ou null. */
  proximoCheckpoint: ProbationCheckpointDay | null;
  /** Dias até o próximo checkpoint pendente (null se não houver). */
  diasProximoCheckpoint: number | null;
  /** true quando algum checkpoint sem decisão vence em 10 dias ou menos. */
  alerta: boolean;
}

function asStored(s: string | null | undefined): StoredProbationStatus {
  return s === "APROVADO" || s === "REPROVADO" ? s : "EM_AVALIACAO";
}

/**
 * Calcula tudo que a tela e o PDF precisam: datas dos 3 checkpoints, status de
 * cada um, dias restantes e o alerta de prazo (faltam 10 dias ou menos para um
 * checkpoint que ainda não foi avaliado).
 */
export function computeProbationView(admissionDate: Date, tracking: ProbationTrackingInput | null | undefined, now: Date = new Date()): ProbationView {
  const dates = computeProbationDates(admissionDate);

  const stored30 = asStored(tracking?.status30);
  let stored60 = asStored(tracking?.status60);
  let stored85 = asStored(tracking?.status85);
  let foraDoPrazo60 = tracking?.foraDoPrazo60 ?? false;
  let foraDoPrazo85 = tracking?.foraDoPrazo85 ?? false;

  // Regra antiga (30/90): a decisão final ficava no status60. Se o período já
  // tinha acabado antes da nova regra e o 85 está vazio, usa a decisão antiga
  // como final. O checkpoint de 60 dias não existia nessa regra — a tela
  // mostra "não se aplica" (campo regraAntiga).
  const regraAntiga = dates.checkpoint3.getTime() < NOVA_REGRA_DESDE.getTime() && stored85 === "EM_AVALIACAO";
  if (regraAntiga) {
    stored85 = stored60;
    stored60 = stored85;
    foraDoPrazo85 = foraDoPrazo60;
    foraDoPrazo60 = false;
  }

  const status30 = resolveDisplayStatus(stored30, dates.checkpoint1, now);
  const status60 = resolveDisplayStatus(stored60, dates.checkpoint2, now);
  const status85 = resolveDisplayStatus(stored85, dates.checkpoint3, now);

  const diasAte = (d: Date) => Math.ceil((d.getTime() - now.getTime()) / 86400000);
  const diasRestantes = diasAte(dates.checkpoint3);

  const checkpoints: { dia: ProbationCheckpointDay; data: Date; status: DisplayProbationStatus }[] = [
    { dia: 30, data: dates.checkpoint1, status: status30 },
    { dia: 60, data: dates.checkpoint2, status: status60 },
    { dia: 85, data: dates.checkpoint3, status: status85 },
  ];
  const proximo = checkpoints.find((c) => c.status === "EM_AVALIACAO" && diasAte(c.data) >= 0) ?? null;
  const diasProximoCheckpoint = proximo ? diasAte(proximo.data) : null;
  const alerta = diasProximoCheckpoint !== null && diasProximoCheckpoint <= 10;

  return {
    dates,
    status30,
    status60,
    status85,
    foraDoPrazo30: tracking?.foraDoPrazo30 ?? false,
    foraDoPrazo60,
    foraDoPrazo85,
    regraAntiga,
    diasRestantes,
    proximoCheckpoint: proximo?.dia ?? null,
    diasProximoCheckpoint,
    alerta,
  };
}
