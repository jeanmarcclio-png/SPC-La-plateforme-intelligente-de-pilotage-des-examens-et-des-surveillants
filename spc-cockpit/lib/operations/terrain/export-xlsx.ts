// Exports Excel (.xlsx) du module Session terrain — fonctions PURES (aucune I/O,
// aucun accès réseau ou disque) : elles reçoivent un DossierTerrain déjà chargé
// et rendent un classeur ExcelJS en mémoire. L'écriture du fichier (buffer HTTP)
// est faite par la route API qui les appelle.
//
// Règle du module : aucun calcul de durée « maison ». Toutes les durées viennent
// de temps.ts (dureeMin, formatDuree, heureFR, dateCourte, lundiDe, jourSemaine)
// et heures.ts (calculerHeures) ; ce fichier ne fait jamais fin − début lui-même.

import ExcelJS from "exceljs";
import { dureeMin, formatDuree, heureFR, dateCourte, lundiDe, jourSemaine } from "./temps";
import { textePoste } from "./versions";
import { calculerHeures } from "./heures";
import type { DossierTerrain } from "./donnees";
import type { Poste, Presence, StatutPresence } from "./types";

// ─── Petits formatages locaux (texte uniquement, aucun calcul de durée) ──────

/** « 2026-12-09 » → « 09/12 » (réutilise le format jour-court de temps.ts). */
function ddmm(iso: string): string {
  return dateCourte(iso).split(" ")[1]!;
}

/** « 2026-12-09 » → « 09-12 » : noms de feuille Excel (« / » interdit dans un nom d'onglet). */
function ddmmFeuille(iso: string): string {
  return ddmm(iso).replace("/", "-");
}

/** « epreuve » → « Epreuve » (première lettre en majuscule, pour le libellé « Jour »). */
function capitaliser(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Conversion d'une date ISO (yyyy-mm-dd) en objet Date pour une cellule Excel typée date. */
function dateExcel(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

const MOIS_FICHIER = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];

/** « 2026-12-07 », « 2026-12-18 » → « 07 au 18 decembre 2026 » (pour le nom de fichier). */
function periodeFichier(dateDebut: string, dateFin: string): string {
  const [yd, md, jd] = dateDebut.split("-");
  const [yf, mf, jf] = dateFin.split("-");
  const moisDebut = MOIS_FICHIER[Number(md) - 1];
  const moisFin = MOIS_FICHIER[Number(mf) - 1];
  if (yd === yf && md === mf) return `${jd} au ${jf} ${moisFin} ${yf}`;
  if (yd === yf) return `${jd} ${moisDebut} au ${jf} ${moisFin} ${yf}`;
  return `${jd} ${moisDebut} ${yd} au ${jf} ${moisFin} ${yf}`;
}

/** « 2026-12-14 », « 2026-12-18 » → « 14/12 – 18/12 » (lisible, en-tête/pied de page). */
function periodeLisible(dateDebut: string, dateFin: string): string {
  return `${ddmm(dateDebut)} – ${ddmm(dateFin)}`;
}

/** Regroupe des éléments par semaine (clé = lundi ISO), triés chronologiquement. */
function grouperParSemaine<T>(items: T[], jourDe: (t: T) => string): Map<string, T[]> {
  const groupes = new Map<string, T[]>();
  for (const it of items) {
    const lundi = lundiDe(jourDe(it));
    const liste = groupes.get(lundi) ?? [];
    liste.push(it);
    groupes.set(lundi, liste);
  }
  return new Map([...groupes.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
}

function nomDeDossier(dossier: Pick<DossierTerrain, "personnes">): (id: number) => string {
  return (id: number) => dossier.personnes.find((p) => p.id === id)?.nom ?? `#${id}`;
}

// ─── Valeurs de cellule typées (texte, nombre, date, durée, pourcentage) ─────

type ValeurCellule =
  | { kind: "texte"; v: string }
  | { kind: "nombre"; v: number }
  | { kind: "date"; v: Date }
  | { kind: "duree"; minutes: number; signe?: boolean }
  | { kind: "pct"; v: number };

function texte(v: string): ValeurCellule {
  return { kind: "texte", v };
}
function duree(minutes: number, signe = false): ValeurCellule {
  return { kind: "duree", minutes, signe };
}

function texteAffiche(c: ValeurCellule): string {
  switch (c.kind) {
    case "texte": return c.v;
    case "nombre": return String(c.v);
    case "date": return "00/00/0000"; // affichée en jj/mm/aaaa : largeur fixe de 10 caractères
    case "duree": return formatDuree(c.minutes);
    case "pct": return `${Math.round(c.v * 100)}%`;
  }
}

function valeurBrute(c: ValeurCellule): ExcelJS.CellValue {
  switch (c.kind) {
    case "texte": return c.v;
    case "nombre": return c.v;
    case "date": return c.v;
    case "duree": return c.minutes / 1440;
    case "pct": return c.v;
  }
}

function formaterCellule(cell: ExcelJS.Cell, c: ValeurCellule) {
  switch (c.kind) {
    case "date":
      cell.numFmt = "dd/mm/yyyy";
      cell.alignment = { horizontal: "center", vertical: "middle" };
      break;
    case "duree":
      cell.numFmt = c.signe ? '[h]"h"mm;-[h]"h"mm' : '[h]"h"mm';
      cell.alignment = { horizontal: "right", vertical: "middle" };
      break;
    case "pct":
      cell.numFmt = "0%";
      cell.alignment = { horizontal: "right", vertical: "middle" };
      break;
    case "nombre":
      cell.alignment = { horizontal: "center", vertical: "middle" };
      break;
    case "texte":
      cell.alignment = { vertical: "middle" };
      break;
  }
}

// ─── Mise en forme commune (police, en-tête, volets figés, impression…) ──────

const POLICE = { name: "Calibri", size: 12 } as const;
const ENTETE_POLICE = { name: "Calibri", size: 12, bold: true, color: { argb: "FFFFFFFF" } } as const;
const ENTETE_FOND: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A2E4A" } };
const ALTERNEE_FOND: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F6F9" } };

function colonneLettre(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

/** Hauteur d'une ligne de texte en Calibri 12 (points), marge comprise. */
const HAUTEUR_LIGNE_TEXTE = 16.5;
const HAUTEUR_MIN = 20;

/**
 * Hauteur de ligne (en points) pour qu'un texte enveloppé ne soit jamais tronqué.
 * Une unité de largeur Excel ≈ un caractère en Calibri 11 ; en 12 pt on en compte
 * un peu moins (0,9), avec une marge de sécurité.
 */
function hauteurTexte(txt: string, largeurColonne: number, gras = false): number {
  if (!txt) return HAUTEUR_MIN;
  const caracteresParLigne = Math.max(6, Math.floor(largeurColonne * (gras ? 0.82 : 0.9)));
  const lignes = txt.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / caracteresParLigne)), 0);
  return Math.max(HAUTEUR_MIN, Math.ceil(lignes * HAUTEUR_LIGNE_TEXTE + 4));
}

function largeurColonne(textes: string[]): number {
  const max = textes.reduce((m, t) => Math.max(m, (t ?? "").length), 0);
  return Math.min(60, Math.max(8, max + 2));
}

/**
 * Écrit un tableau (en-têtes + lignes typées) sur une feuille et applique la mise
 * en forme SPC : police Calibri 12, en-tête bleu nuit, volets figés sur la ligne
 * d'en-tête (A2), largeurs auto, retour à la ligne des colonnes longues, filtre
 * automatique, lignes alternées, ligne(s) TOTAL en gras, mise en page A4 paysage.
 */
function ecrireTableau(
  ws: ExcelJS.Worksheet,
  entetes: string[],
  lignes: ValeurCellule[][],
  options: { colonnesLongues?: number[]; lignesTotal?: number[] } = {},
) {
  const { colonnesLongues = [], lignesTotal = [] } = options;

  ws.addRow(entetes);
  for (const ligne of lignes) {
    const row = ws.addRow(ligne.map(valeurBrute));
    ligne.forEach((c, i) => formaterCellule(row.getCell(i + 1), c));
  }

  // Largeurs de colonnes d'après le contenu le plus long (en-tête compris).
  const textesParColonne: string[][] = entetes.map((h) => [h]);
  for (const ligne of lignes) ligne.forEach((c, i) => textesParColonne[i]?.push(texteAffiche(c)));
  entetes.forEach((_, i) => {
    ws.getColumn(i + 1).width = largeurColonne(textesParColonne[i]!);
  });

  // Police par défaut sur toutes les cellules déjà écrites.
  ws.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell) => {
      cell.font = { ...POLICE, ...cell.font };
    });
  });

  // En-tête : fond bleu nuit, texte blanc gras, retour à la ligne, hauteur adaptée.
  const entete = ws.getRow(1);
  entete.eachCell({ includeEmpty: false }, (cell) => {
    cell.font = ENTETE_POLICE;
    cell.fill = ENTETE_FOND;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  entete.height = entetes.reduce(
    (h, titre, i) => Math.max(h, hauteurTexte(titre, ws.getColumn(i + 1).width ?? 10, true)),
    HAUTEUR_MIN,
  );

  // Lignes alternées, retour à la ligne des colonnes longues, ligne(s) TOTAL en gras.
  for (let i = 0; i < lignes.length; i++) {
    const numeroLigne = i + 2;
    const row = ws.getRow(numeroLigne);
    const estTotal = lignesTotal.includes(i);
    const estAlternee = numeroLigne % 2 === 0;
    let hauteur = HAUTEUR_MIN;
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      if (estTotal) cell.font = { ...POLICE, bold: true };
      else if (estAlternee) cell.fill = ALTERNEE_FOND;
      if (colonnesLongues.includes(col)) {
        cell.alignment = { ...cell.alignment, wrapText: true, vertical: "middle" };
        hauteur = Math.max(hauteur, hauteurTexte(String(cell.value ?? ""), ws.getColumn(col).width ?? 20));
      }
    });
    row.height = hauteur;
  }

  // Volets figés sur la ligne d'en-tête uniquement (jamais ailleurs que A2).
  ws.views = [{ state: "frozen", ySplit: 1, topLeftCell: "A2", activeCell: "A2" }];
  // Filtre automatique sur l'en-tête.
  ws.autoFilter = `A1:${colonneLettre(entetes.length)}1`;
  // Mise en page A4 paysage, ajustée en largeur, ligne d'en-tête répétée à l'impression.
  ws.pageSetup = {
    orientation: "landscape",
    paperSize: 9, // A4
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: "1:1",
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
  } as Partial<ExcelJS.PageSetup>;
}

// ─── Métadonnées du classeur (client, site, période, code de version) ───────

function appliquerMetadonnees(wb: ExcelJS.Workbook, dossier: DossierTerrain, typeLabel: string) {
  const { session, reference } = dossier;
  const periode = periodeLisible(session.dateDebut, session.dateFin);
  const maintenant = new Date();
  wb.creator = "SPC";
  wb.lastModifiedBy = "SPC";
  wb.company = "SPC";
  wb.title = `${session.client} – ${typeLabel}`;
  wb.subject = typeLabel;
  wb.description = [session.client, session.site, periode, reference?.code].filter(Boolean).join(" · ");
  wb.created = maintenant;
  wb.modified = maintenant;
}

function appliquerEnTetePied(ws: ExcelJS.Worksheet, dossier: DossierTerrain, typeLabel: string) {
  const { session, reference } = dossier;
  const periode = periodeLisible(session.dateDebut, session.dateFin);
  const droite = [periode, reference?.code].filter(Boolean).join(" · ");
  ws.headerFooter.oddHeader = `&L&B${session.client}${session.site ? " – " + session.site : ""}&R${droite}`;
  ws.headerFooter.oddFooter = `&L${typeLabel}&C&P / &N`;
}

// ─── 1. Planning client ───────────────────────────────────────────────────────

const ENTETES_PLANNING = [
  "Jour", "Date", "Début", "Fin", "Formation", "Salle", "Nb étudiants", "Nb surveillants",
  "Surveillant 1", "Surveillant 2", "Informations complémentaires",
];

interface LigneDatee {
  jour: string;
  debut: string;
  salle: string;
  cellules: ValeurCellule[];
}

function triDateeDebutSalle(a: LigneDatee, b: LigneDatee): number {
  if (a.jour !== b.jour) return a.jour < b.jour ? -1 : 1;
  if (a.debut !== b.debut) return a.debut < b.debut ? -1 : 1;
  return a.salle.localeCompare(b.salle, "fr");
}

/** Classeur « Planning client » : une feuille par semaine, basé sur la version de référence. */
export function classeurPlanning(dossier: DossierTerrain): ExcelJS.Workbook {
  const reference = dossier.reference;
  if (!reference) throw new Error("Aucune version validée : impossible de générer le planning.");
  const nomDe = nomDeDossier(dossier);

  const wb = new ExcelJS.Workbook();
  appliquerMetadonnees(wb, dossier, "Planning client");

  const items: LigneDatee[] = [];
  for (const e of reference.epreuves) {
    const p1 = e.postes.find((p) => p.rang === 1);
    const p2 = e.postes.find((p) => p.rang === 2);
    items.push({
      jour: e.jour, debut: e.debut, salle: e.salle ?? "",
      cellules: [
        texte(capitaliser(jourSemaine(e.jour))),
        { kind: "date", v: dateExcel(e.jour) },
        texte(heureFR(e.debut)),
        texte(heureFR(e.fin)),
        texte(e.formation ?? ""),
        texte(e.salle ?? ""),
        texte(e.etudiants ?? ""),
        e.nbSurveillants != null ? { kind: "nombre", v: e.nbSurveillants } : texte(""),
        texte(textePoste(p1, nomDe)),
        texte(textePoste(p2, nomDe)),
        texte(e.infos ?? ""),
      ],
    });
  }
  for (const v of dossier.volantReference) {
    items.push({
      jour: v.jour, debut: v.debut, salle: "",
      cellules: [
        texte(capitaliser(jourSemaine(v.jour))),
        { kind: "date", v: dateExcel(v.jour) },
        texte(heureFR(v.debut)),
        texte(heureFR(v.fin)),
        texte(`Surveillant volant – ${heureFR(v.debut)} à ${heureFR(v.fin)}`),
        texte(""), texte(""), texte(""),
        texte(v.surveillantId != null ? nomDe(v.surveillantId) : ""),
        texte(""),
        texte(v.note ?? ""),
      ],
    });
  }

  const semaines = grouperParSemaine(items, (x) => x.jour);
  for (const [lundi, groupe] of semaines) {
    const tri = [...groupe].sort(triDateeDebutSalle);
    const dernierJour = tri.reduce((max, x) => (x.jour > max ? x.jour : max), lundi);
    const ws = wb.addWorksheet(`Semaine du ${ddmmFeuille(lundi)} au ${ddmmFeuille(dernierJour)}`);
    appliquerEnTetePied(ws, dossier, "Planning client");
    ecrireTableau(ws, ENTETES_PLANNING, tri.map((x) => x.cellules), { colonnesLongues: [11] });
  }
  return wb;
}

// ─── 2. Feuille de présence ──────────────────────────────────────────────────

const STATUT_LABEL: Record<StatutPresence, string> = { present: "Présent", retard: "Retard", absent: "Absent", remplace: "Remplacé" };

function nomPoste(p: Poste | undefined, nomDe: (id: number) => string): string {
  if (!p) return "";
  if (p.surveillantId != null) return nomDe(p.surveillantId);
  if (p.nature === "a_pourvoir") return "À POURVOIR";
  return p.libelle ?? "";
}

function libellePresence(p: Poste | undefined, pr: Presence | undefined): string {
  if (!p?.surveillantId) return "";
  if (p.nature === "renfort") return "Non émargé (renfort)";
  if (!pr) return "À pointer";
  return STATUT_LABEL[pr.statut];
}

/** Durée réelle (minutes) d'un poste émargé : seuls « présent »/« retard » comptent (règle heures.ts). */
function celluleDureeReelle(p: Poste | undefined, pr: Presence | undefined, dureePrevue: number): ValeurCellule {
  if (!p?.surveillantId || p.nature === "renfort" || !pr) return texte("");
  const minutes = pr.statut === "present" || pr.statut === "retard" ? pr.dureeReelleMin ?? dureePrevue : 0;
  return duree(minutes);
}

function observationLigne(o1?: string, o2?: string): string {
  const a = (o1 ?? "").trim();
  const b = (o2 ?? "").trim();
  if (a && b) return `S1 : ${a} / S2 : ${b}`;
  return a || b || "";
}

const ENTETES_PRESENCE = [
  "Jour", "Date", "Début", "Fin", "Formation", "Salle", "Étudiants",
  "Surveillant 1", "Présence S1", "Remplacé par (S1)",
  "Surveillant 2", "Présence S2", "Remplacé par (S2)",
  "Durée réelle S1", "Durée réelle S2", "Observation",
];

/** Classeur « Feuille de présence » : bilan par surveillant puis une feuille par semaine. */
export function classeurPresence(dossier: DossierTerrain): ExcelJS.Workbook {
  const reference = dossier.reference;
  if (!reference) throw new Error("Aucune version validée : impossible de générer la feuille de présence.");
  const { presences, volantReference, session } = dossier;
  const nomDe = nomDeDossier(dossier);
  const presenceDe = new Map(presences.map((p) => [`${p.cleEpreuve}#${p.rang}`, p]));

  const wb = new ExcelJS.Workbook();
  appliquerMetadonnees(wb, dossier, "Feuille de présence");

  // Feuille « Heures par surveillant », en premier.
  const bilan = calculerHeures(reference.epreuves, presences, volantReference, session.coordinateurId);
  const wsHeures = wb.addWorksheet("Heures par surveillant");
  appliquerEnTetePied(wsHeures, dossier, "Feuille de présence");
  // Même présentation que le classeur « Heures effectuées » : surveillants, total
  // surveillants (hors volant), ligne de la surveillance volante, total session.
  const coordId = session.coordinateurId;
  const lignesSurv = [...bilan.parSurveillant]
    .filter((b) => b.surveillantId !== coordId)
    .sort((a, b) => nomDe(a.surveillantId).localeCompare(nomDe(b.surveillantId), "fr"));
  const entetesHeures = ["Surveillant", "Heures prévues", "Heures effectuées", "Écart", "% réalisé", "Absences", "Retards"];
  const ligneBilan = (libelle: string, prevuesMin: number, effectueesMin: number, absences: number, retards: number): ValeurCellule[] => [
    texte(libelle), duree(prevuesMin), duree(effectueesMin), duree(effectueesMin - prevuesMin, true),
    { kind: "pct", v: prevuesMin ? effectueesMin / prevuesMin : 0 }, { kind: "nombre", v: absences }, { kind: "nombre", v: retards },
  ];
  const lignesHeures: ValeurCellule[][] = lignesSurv.map((b) =>
    ligneBilan(nomDe(b.surveillantId), b.prevuesMin, b.effectueesMin, b.absences, b.retards),
  );
  const totauxHeures: number[] = [];
  lignesHeures.push(ligneBilan(
    "TOTAL surveillants",
    bilan.prevuesHorsCoordinateurMin, bilan.effectueesHorsCoordinateurMin,
    lignesSurv.reduce((s, b) => s + b.absences, 0), lignesSurv.reduce((s, b) => s + b.retards, 0),
  ));
  totauxHeures.push(lignesHeures.length - 1);
  if (coordId != null) {
    const coord = bilan.parSurveillant.find((b) => b.surveillantId === coordId);
    lignesHeures.push(ligneBilan(
      `Surveillance volante (${nomDe(coordId)})`,
      coord?.prevuesMin ?? 0, coord?.effectueesMin ?? 0, coord?.absences ?? 0, coord?.retards ?? 0,
    ));
    lignesHeures.push(ligneBilan("TOTAL session (volant compris)", bilan.prevuesMin, bilan.effectueesMin, bilan.absences, bilan.retards));
    totauxHeures.push(lignesHeures.length - 1);
  }
  ecrireTableau(wsHeures, entetesHeures, lignesHeures, { lignesTotal: totauxHeures });

  // Feuilles hebdomadaires : une ligne par épreuve.
  const items: LigneDatee[] = reference.epreuves.map((e) => {
    const p1 = e.postes.find((p) => p.rang === 1);
    const p2 = e.postes.find((p) => p.rang === 2);
    const pr1 = presenceDe.get(`${e.cle}#1`);
    const pr2 = presenceDe.get(`${e.cle}#2`);
    const dureePrevue = dureeMin(e.debut, e.fin);
    return {
      jour: e.jour, debut: e.debut, salle: e.salle ?? "",
      cellules: [
        texte(capitaliser(jourSemaine(e.jour))),
        { kind: "date", v: dateExcel(e.jour) },
        texte(heureFR(e.debut)),
        texte(heureFR(e.fin)),
        texte(e.formation ?? ""),
        texte(e.salle ?? ""),
        texte(e.etudiants ?? ""),
        texte(nomPoste(p1, nomDe)),
        texte(libellePresence(p1, pr1)),
        texte(pr1?.remplaceParId != null ? nomDe(pr1.remplaceParId) : ""),
        texte(nomPoste(p2, nomDe)),
        texte(libellePresence(p2, pr2)),
        texte(pr2?.remplaceParId != null ? nomDe(pr2.remplaceParId) : ""),
        celluleDureeReelle(p1, pr1, dureePrevue),
        celluleDureeReelle(p2, pr2, dureePrevue),
        texte(observationLigne(pr1?.observation, pr2?.observation)),
      ],
    };
  });

  const semaines = grouperParSemaine(items, (x) => x.jour);
  for (const [lundi, groupe] of semaines) {
    const tri = [...groupe].sort(triDateeDebutSalle);
    const dernierJour = tri.reduce((max, x) => (x.jour > max ? x.jour : max), lundi);
    const ws = wb.addWorksheet(`Semaine du ${ddmmFeuille(lundi)} au ${ddmmFeuille(dernierJour)}`);
    appliquerEnTetePied(ws, dossier, "Feuille de présence");
    ecrireTableau(ws, ENTETES_PRESENCE, tri.map((x) => x.cellules), { colonnesLongues: [16] });
  }
  return wb;
}

// ─── 3. Heures effectuées ────────────────────────────────────────────────────

/** Classeur « Heures effectuées » : prévu, effectué par semaine, total, écart, % réalisé. */
export function classeurHeures(dossier: DossierTerrain): ExcelJS.Workbook {
  const reference = dossier.reference;
  if (!reference) throw new Error("Aucune version validée : impossible de générer les heures effectuées.");
  const { presences, volantReference, session } = dossier;
  const nomDe = nomDeDossier(dossier);
  const coordId = session.coordinateurId;

  const wb = new ExcelJS.Workbook();
  appliquerMetadonnees(wb, dossier, "Heures effectuées");
  const ws = wb.addWorksheet("Heures effectuées");
  appliquerEnTetePied(ws, dossier, "Heures effectuées");

  const bilanGlobal = calculerHeures(reference.epreuves, presences, volantReference, coordId);

  type Jalon = { jour: string };
  const semaines = grouperParSemaine<Jalon>(
    [...reference.epreuves.map((e) => ({ jour: e.jour })), ...volantReference.map((v) => ({ jour: v.jour }))],
    (x) => x.jour,
  );
  const bilansSemaines = [...semaines.entries()].map(([lundi, groupe]) => {
    const joursSemaine = new Set(groupe.map((x) => x.jour));
    const epreuvesSemaine = reference.epreuves.filter((e) => joursSemaine.has(e.jour));
    const volantSemaine = volantReference.filter((v) => joursSemaine.has(v.jour));
    const dernierJour = groupe.reduce((max, x) => (x.jour > max ? x.jour : max), lundi);
    return { lundi, dernierJour, bilan: calculerHeures(epreuvesSemaine, presences, volantSemaine, coordId) };
  });

  const entetes = [
    "Surveillant", "Heures prévues",
    ...bilansSemaines.map((s) => `Effectuées ${ddmm(s.lundi)}-${ddmm(s.dernierJour)}`),
    "Total effectuées", "Écart", "% réalisé", "Absences", "Retards",
  ];

  function ligneSurveillant(id: number, prevuesMin: number, absences: number, retards: number): ValeurCellule[] {
    const effSemaines = bilansSemaines.map((s) => s.bilan.parSurveillant.find((b) => b.surveillantId === id)?.effectueesMin ?? 0);
    const total = effSemaines.reduce((s, m) => s + m, 0);
    const ecart = total - prevuesMin;
    const pct = prevuesMin ? total / prevuesMin : 0;
    return [
      texte(nomDe(id)),
      duree(prevuesMin),
      ...effSemaines.map((m) => duree(m)),
      duree(total),
      duree(ecart, true),
      { kind: "pct", v: pct },
      { kind: "nombre", v: absences },
      { kind: "nombre", v: retards },
    ];
  }

  const surveillants = [...bilanGlobal.parSurveillant]
    .filter((b) => b.surveillantId !== coordId)
    .sort((a, b) => nomDe(a.surveillantId).localeCompare(nomDe(b.surveillantId), "fr"));
  const lignes: ValeurCellule[][] = surveillants.map((b) => ligneSurveillant(b.surveillantId, b.prevuesMin, b.absences, b.retards));

  const totalPrevu = bilanGlobal.prevuesHorsCoordinateurMin;
  const totalEff = bilanGlobal.effectueesHorsCoordinateurMin;
  const totalEffSemaines = bilansSemaines.map((s) => s.bilan.effectueesHorsCoordinateurMin);
  const ecartTotal = totalEff - totalPrevu;
  const pctTotal = totalPrevu ? totalEff / totalPrevu : 0;
  const absencesTotal = surveillants.reduce((s, b) => s + b.absences, 0);
  const retardsTotal = surveillants.reduce((s, b) => s + b.retards, 0);
  lignes.push([
    texte("TOTAL surveillants"),
    duree(totalPrevu),
    ...totalEffSemaines.map((m) => duree(m)),
    duree(totalEff),
    duree(ecartTotal, true),
    { kind: "pct", v: pctTotal },
    { kind: "nombre", v: absencesTotal },
    { kind: "nombre", v: retardsTotal },
  ]);
  const lignesTotal = [lignes.length - 1];

  if (coordId != null) {
    const coord = bilanGlobal.parSurveillant.find((b) => b.surveillantId === coordId);
    const ligneCoord = ligneSurveillant(coordId, coord?.prevuesMin ?? 0, coord?.absences ?? 0, coord?.retards ?? 0);
    ligneCoord[0] = texte(`Surveillance volante (${nomDe(coordId)})`);
    lignes.push(ligneCoord);
    // Total session, volant compris : tiré directement du moteur (bilan global et bilans hebdomadaires).
    lignes.push([
      texte("TOTAL session (volant compris)"),
      duree(bilanGlobal.prevuesMin),
      ...bilansSemaines.map((s) => duree(s.bilan.effectueesMin)),
      duree(bilanGlobal.effectueesMin),
      duree(bilanGlobal.effectueesMin - bilanGlobal.prevuesMin, true),
      { kind: "pct", v: bilanGlobal.prevuesMin ? bilanGlobal.effectueesMin / bilanGlobal.prevuesMin : 0 },
      { kind: "nombre", v: bilanGlobal.absences },
      { kind: "nombre", v: bilanGlobal.retards },
    ]);
    lignesTotal.push(lignes.length - 1);
  }

  ecrireTableau(ws, entetes, lignes, { lignesTotal });
  return wb;
}

// ─── Nom de fichier ──────────────────────────────────────────────────────────

const LABELS_TYPE = { planning: "Planning", presence: "Presence", heures: "Heures" } as const;

/** « <Client> - <Type> - <période> - <code>.xlsx », assaini (lettres, chiffres, espaces, . _ -). */
export function nomFichierExport(dossier: DossierTerrain, type: "planning" | "presence" | "heures"): string {
  const { session, reference } = dossier;
  const periode = periodeFichier(session.dateDebut, session.dateFin);
  const code = reference?.code ?? "sans-version";
  const brut = `${session.client} - ${LABELS_TYPE[type]} - ${periode} - ${code}.xlsx`;
  return brut
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ._-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
