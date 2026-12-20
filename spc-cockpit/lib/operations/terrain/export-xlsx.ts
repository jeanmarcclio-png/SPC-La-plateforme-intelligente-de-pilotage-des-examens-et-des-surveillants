// Exports Excel (.xlsx) du module Session terrain — fonctions PURES (aucune I/O,
// aucun accès réseau ou disque) : elles reçoivent un DossierTerrain déjà chargé
// et rendent un classeur ExcelJS en mémoire. L'écriture du fichier (buffer HTTP)
// est faite par la route API qui les appelle.
//
// Règle du module : aucun calcul de durée « maison ». Toutes les durées viennent
// de temps.ts (dureeMin, formatDuree, heureFR, dateCourte, lundiDe, jourSemaine,
// dateLongue) et heures.ts (calculerHeures) ; ce fichier ne fait jamais fin − début
// lui-même. Les seules dates « calculées » ici sont des mises en forme d'affichage
// (jj/mm/aaaa, libellé de jour), jamais des durées.
//
// Mise en page (charte SPC) : chaque feuille porte un bandeau de titre (lignes 1-4,
// + ligne 5 vide ou bloc d'indicateurs sur les feuilles de synthèse), puis le
// tableau. Voir LIGNE_ENTETE_STANDARD / LIGNE_ENTETE_SYNTHESE ci-dessous pour la
// ligne exacte de l'en-tête de tableau selon le type de feuille.

import ExcelJS from "exceljs";
import { dureeMin, formatDuree, heureFR, dateCourte, dateLongue, lundiDe, jourSemaine } from "./temps";
import { textePoste } from "./versions";
import { calculerHeures } from "./heures";
import { LIBELLES_EVENEMENT } from "./evenements";
import type { DossierTerrain } from "./donnees";
import type { EvenementTerrain, Poste, Presence, StatutPresence, VersionPlanning } from "./types";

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

/** « 2026-12-09 » → « Lundi 9 décembre 2026 » : libellé du bandeau séparateur de jour. */
function libelleJour(iso: string): string {
  return `${capitaliser(dateLongue(iso))} ${iso.slice(0, 4)}`;
}

/** « 2026-12-14 », « 2026-12-22 » → « 14/12 – 22/12/2026 » (affichage uniquement, pas une durée). */
function periodeAvecAnnee(dateDebut: string, dateFin: string): string {
  const anneeDebut = dateDebut.slice(0, 4);
  const anneeFin = dateFin.slice(0, 4);
  if (anneeDebut === anneeFin) return `${ddmm(dateDebut)} – ${ddmm(dateFin)}/${anneeFin}`;
  return `${ddmm(dateDebut)}/${anneeDebut} – ${ddmm(dateFin)}/${anneeFin}`;
}

/** Date ISO (avec heure) → « jj/mm/aaaa » (affichage, pas une durée). */
function dateFR(isoDatetime: string): string {
  const d = new Date(isoDatetime);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

/** Date (objet) → « jj/mm/aaaa » locale, pour le pied de page « généré le ». */
function dateFRLocale(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

/** « V1 (validée le 10/12/2026) » si validée et datée, sinon simplement « V1 ». */
function labelVersion(v: VersionPlanning): string {
  if (v.statut === "validee" && v.valideeLe) return `${v.code} (validée le ${dateFR(v.valideeLe)})`;
  return v.code;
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
//
// `accent` (duree/pct) et `texteStyle` portent les seules couleurs « métier »
// (dépassement, succès, alerte) prévues par la charte SPC — jamais codées en
// dur ailleurs dans le fichier, toujours via ces types + formaterCellule().

type Accent = "orange" | "anthracite" | "turquoise";

type ValeurCellule =
  | { kind: "texte"; v: string }
  | { kind: "nombre"; v: number }
  | { kind: "date"; v: Date }
  | { kind: "duree"; minutes: number; signe?: boolean; accent?: Accent }
  | { kind: "pct"; v: number; accent?: Accent }
  | { kind: "texteStyle"; v: string; fond?: string; couleurTexte?: string; italique?: boolean; gras?: boolean; centre?: boolean };

function texte(v: string): ValeurCellule {
  return { kind: "texte", v };
}
function duree(minutes: number, signe = false): ValeurCellule {
  return { kind: "duree", minutes, signe };
}
/** Écart (effectué − prévu) : orange gras si dépassement, anthracite sinon. */
function ecartDuree(minutes: number): ValeurCellule {
  return { kind: "duree", minutes, signe: true, accent: minutes > 0 ? "orange" : "anthracite" };
}
/** Pourcentage de réalisation : turquoise gras à 100 % ou plus. */
function pourcentage(v: number): ValeurCellule {
  return { kind: "pct", v, accent: v >= 1 ? "turquoise" : undefined };
}
/** Texte à mettre en évidence (« À POURVOIR » orange gras, pastilles de statut…). */
function celluleStyle(v: string, style: Omit<Extract<ValeurCellule, { kind: "texteStyle" }>, "kind" | "v">): ValeurCellule {
  return { kind: "texteStyle", v, ...style };
}

function texteAffiche(c: ValeurCellule): string {
  switch (c.kind) {
    case "texte": return c.v;
    case "nombre": return String(c.v);
    case "date": return "00/00/0000"; // affichée en jj/mm/aaaa : largeur fixe de 10 caractères
    case "duree": return formatDuree(c.minutes);
    case "pct": return `${Math.round(c.v * 100)}%`;
    case "texteStyle": return c.v;
  }
}

function valeurBrute(c: ValeurCellule): ExcelJS.CellValue {
  switch (c.kind) {
    case "texte": return c.v;
    case "nombre": return c.v;
    case "date": return c.v;
    case "duree": return c.minutes / 1440;
    case "pct": return c.v;
    case "texteStyle": return c.v;
  }
}

const ARGB_ACCENT: Record<Accent, string> = { orange: "FFFF6B35", anthracite: "FF2D3748", turquoise: "FF38B2AC" };

function formaterCellule(cell: ExcelJS.Cell, c: ValeurCellule) {
  switch (c.kind) {
    case "date":
      cell.numFmt = "dd/mm/yyyy";
      cell.alignment = { horizontal: "center", vertical: "middle" };
      break;
    case "duree":
      cell.numFmt = c.signe ? '[h]"h"mm;-[h]"h"mm' : '[h]"h"mm';
      cell.alignment = { horizontal: "right", vertical: "middle" };
      if (c.accent) cell.font = { bold: c.accent !== "anthracite", color: { argb: ARGB_ACCENT[c.accent] } };
      break;
    case "pct":
      cell.numFmt = "0%";
      cell.alignment = { horizontal: "right", vertical: "middle" };
      if (c.accent) cell.font = { bold: true, color: { argb: ARGB_ACCENT[c.accent] } };
      break;
    case "nombre":
      cell.alignment = { horizontal: "center", vertical: "middle" };
      break;
    case "texte":
      cell.alignment = { vertical: "middle", indent: 1 };
      break;
    case "texteStyle":
      cell.alignment = c.centre ? { horizontal: "center", vertical: "middle" } : { vertical: "middle", indent: 1 };
      if (c.fond) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.fond } };
      cell.font = { italic: c.italique, bold: c.gras, color: c.couleurTexte ? { argb: c.couleurTexte } : undefined };
      break;
  }
}

// ─── « À POURVOIR » et pastilles de présence : styles partagés entre feuilles ─

/** « À POURVOIR » en orange gras (planning et feuille de présence) ; sinon texte simple. */
function celluleNomPoste(libelle: string): ValeurCellule {
  if (libelle === "À POURVOIR") return celluleStyle(libelle, { couleurTexte: ARGB_ACCENT.orange, gras: true });
  return texte(libelle);
}

const STATUT_LABEL: Record<StatutPresence, string> = { present: "Présent", retard: "Retard", absent: "Absent", remplace: "Remplacé" };
const STATUT_STYLE: Record<StatutPresence, { fond: string; texte: string }> = {
  present: { fond: "FFE6F6F4", texte: "FF1F7A6F" },
  retard: { fond: "FFFFF1E8", texte: "FFC2410C" },
  absent: { fond: "FFFDECEC", texte: "FFB42318" },
  remplace: { fond: "FFEAF1FF", texte: "FF1E4FB5" },
};
const GRIS_A_POINTER = "FF718096";

const ORANGE_A_POINTER = "FFC2410C";

/**
 * Date ISO (aaaa-mm-jj) d'un instant à l'heure de Paris (le serveur tourne en UTC) —
 * sert seulement à comparer des jours.
 */
function jourISO(d: Date): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/**
 * Pastille de présence (fond + texte colorés). Sans saisie, le libellé dépend du jour
 * de l'épreuve par rapport à la date de génération :
 * jour passé → « Non pointé » (gris) ; aujourd'hui → « À pointer » (orange) ; à venir → « À venir » (gris).
 */
function celluleLibellePresence(p: Poste | undefined, pr: Presence | undefined, jour: string, aujourdhui: string): ValeurCellule {
  if (!p?.surveillantId) return texte("");
  if (p.nature === "renfort") return celluleStyle("Non émargé (renfort)", { couleurTexte: GRIS_A_POINTER, italique: true, centre: true });
  if (!pr) {
    if (jour < aujourdhui) return celluleStyle("Non pointé", { couleurTexte: GRIS_A_POINTER, italique: true, centre: true });
    if (jour === aujourdhui) return celluleStyle("À pointer", { couleurTexte: ORANGE_A_POINTER, gras: true, centre: true });
    return celluleStyle("À venir", { couleurTexte: GRIS_A_POINTER, italique: true, centre: true });
  }
  const style = STATUT_STYLE[pr.statut];
  return celluleStyle(STATUT_LABEL[pr.statut], { fond: style.fond, couleurTexte: style.texte, centre: true });
}

// ─── Mise en forme commune (police, bandeau, tableau, impression…) ───────────

const POLICE = { name: "Calibri", size: 12 } as const;
const ENTETE_POLICE = { name: "Calibri", size: 12, bold: true, color: { argb: "FFFFFFFF" } } as const;
const ENTETE_FOND: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A2E4A" } };
const ALTERNEE_FOND: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F6F9" } };
const BORDURE_LEGERE: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FFD9DEE5" } };

const NAVY = "FF1A2E4A";
const BLEU_ELECTRIQUE = "FF3A86FF";
const ANTHRACITE = "FF2D3748";
const FOND_BANNIERE_JOUR = "FFE8F0FE";
const STYLE_LIGNE_VOLANT = { fond: "FFFAFBFC", couleurTexte: "FF4A5568", italique: true };
const FOND_TOTAL = "FFDCE3EE";

/**
 * Ligne de l'en-tête de tableau (1-based) : fixe sur toutes les feuilles « liste »
 * (planning, feuilles hebdomadaires de présence) — bandeau de titre (lignes 1-4)
 * + une ligne vide (ligne 5, hauteur réduite) avant l'en-tête (ligne 6).
 */
export const LIGNE_ENTETE_STANDARD = 6;
/**
 * Ligne de l'en-tête de tableau sur les feuilles de synthèse (« Heures par
 * surveillant », « Heures effectuées ») : le bloc de 4 indicateurs occupe les
 * lignes 5-6 à la place de la ligne vide, puis une ligne d'espacement (7) avant
 * l'en-tête (ligne 8).
 */
export const LIGNE_ENTETE_SYNTHESE = 8;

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
const HAUTEUR_MIN = 22;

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
  return Math.min(60, Math.max(8, max + 3));
}

// ─── Bandeau de titre (lignes 1-4) + bloc d'indicateurs optionnel ────────────

interface InfosBandeau {
  titre: string;
  sousTitre?: string;
  client?: string;
  site?: string;
  periode?: string;
  version?: string;
  /** Document interne SPC (feuille de présence, heures effectuées) : mention « ne pas diffuser » dans le bandeau. */
  interne?: boolean;
}

/** Écrit les lignes 1 à 4 (marque, titre, méta, filet d'accent) ; laisse la ligne 5 vide (hauteur 8). */
function ecrireBandeauTitre(ws: ExcelJS.Worksheet, nbColonnes: number, infos: InfosBandeau) {
  const ligneMarque = ws.getRow(1);
  ligneMarque.getCell(1).value = "SPC – Services Pédagogie Conseils";
  ligneMarque.getCell(1).font = { name: "Calibri", size: 10, bold: true, color: { argb: BLEU_ELECTRIQUE } };
  ws.mergeCells(1, 1, 1, nbColonnes);
  ligneMarque.height = 15;

  const titreComplet = infos.sousTitre ? `${infos.titre} – ${infos.sousTitre}` : infos.titre;
  const ligneTitre = ws.getRow(2);
  ligneTitre.getCell(1).value = titreComplet;
  ligneTitre.getCell(1).font = { name: "Calibri", size: 18, bold: true, color: { argb: NAVY } };
  ligneTitre.getCell(1).alignment = { vertical: "middle" };
  ws.mergeCells(2, 1, 2, nbColonnes);
  ligneTitre.height = 26;

  const meta = [
    infos.client ? `Client : ${infos.client}` : null,
    infos.site ? `Site : ${infos.site}` : null,
    infos.periode ? `Période : ${infos.periode}` : null,
    infos.version ? `Version ${infos.version}` : null,
    infos.interne ? "Document interne SPC – ne pas diffuser" : null,
  ].filter((v): v is string => Boolean(v)).join(" · ");
  const ligneMeta = ws.getRow(3);
  ligneMeta.getCell(1).value = meta;
  ligneMeta.getCell(1).font = { name: "Calibri", size: 11, color: { argb: ANTHRACITE } };
  ws.mergeCells(3, 1, 3, nbColonnes);
  ligneMeta.height = 16;

  const ligneAccent = ws.getRow(4);
  for (let c = 1; c <= nbColonnes; c++) {
    ligneAccent.getCell(c).border = { bottom: { style: "medium", color: { argb: BLEU_ELECTRIQUE } } };
  }
  ligneAccent.height = 6;

  ws.getRow(5).height = 8;
}

interface Carte {
  libelle: string;
  valeur: ValeurCellule;
  accent?: Extract<Accent, "orange" | "turquoise">;
}

/** Bloc de 4 cartes indicateurs (lignes ligneDebut et ligneDebut+1), réparties sur toute la largeur du tableau. */
function ecrireCartesIndicateurs(ws: ExcelJS.Worksheet, ligneDebut: number, nbColonnes: number, cartes: Carte[]) {
  const parCarte = Math.max(1, Math.floor(nbColonnes / cartes.length));
  let debut = 1;
  cartes.forEach((carte, i) => {
    const estDerniere = i === cartes.length - 1;
    const fin = estDerniere ? nbColonnes : Math.min(nbColonnes, debut + parCarte - 1);
    ws.mergeCells(ligneDebut, debut, ligneDebut + 1, fin);
    const cell = ws.getRow(ligneDebut).getCell(debut);
    const couleurValeur = carte.accent ? ARGB_ACCENT[carte.accent] : NAVY;
    cell.value = {
      richText: [
        { font: { name: "Calibri", size: 10, color: { argb: GRIS_A_POINTER } }, text: `${carte.libelle}\n` },
        { font: { name: "Calibri", size: 16, bold: true, color: { argb: couleurValeur } }, text: texteAffiche(carte.valeur) },
      ],
    } as ExcelJS.CellValue;
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true, indent: 1 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F6F9" } };
    cell.border = {
      top: BORDURE_LEGERE, bottom: BORDURE_LEGERE, left: BORDURE_LEGERE, right: BORDURE_LEGERE,
    };
    debut = fin + 1;
  });
  ws.getRow(ligneDebut).height = 24;
  ws.getRow(ligneDebut + 1).height = 24;
}

/**
 * Ajuste la ligne méta (ligne 3, client/site/période/version/mention interne) une
 * fois les largeurs de colonnes connues (fixées par ecrireTableau, appelé après le
 * bandeau) : évite qu'un texte long — notamment la mention « Document interne SPC »
 * des classeurs internes — soit tronqué sur une feuille à peu de colonnes.
 */
function ajusterLigneMeta(ws: ExcelJS.Worksheet, nbColonnes: number) {
  const cell = ws.getRow(3).getCell(1);
  const texte = cell.text;
  if (!texte) return;
  let largeur = 0;
  for (let i = 1; i <= nbColonnes; i++) largeur += ws.getColumn(i).width ?? 8.43;
  if (texte.length <= largeur) return; // tient sur une ligne : pas d'ajustement nécessaire
  cell.alignment = { ...cell.alignment, wrapText: true, vertical: "middle" };
  ws.getRow(3).height = hauteurTexte(texte, largeur);
}

/** Bandeau standard (planning, feuilles hebdomadaires de présence) : en-tête de tableau en ligne 6. */
function ecrireBandeauStandard(ws: ExcelJS.Worksheet, nbColonnes: number, infos: InfosBandeau): number {
  ecrireBandeauTitre(ws, nbColonnes, infos);
  return LIGNE_ENTETE_STANDARD;
}

/** Bandeau de synthèse (heures) : bloc d'indicateurs en lignes 5-6, en-tête de tableau en ligne 8. */
function ecrireBandeauSynthese(ws: ExcelJS.Worksheet, nbColonnes: number, infos: InfosBandeau, cartes: Carte[]): number {
  ecrireBandeauTitre(ws, nbColonnes, infos);
  ecrireCartesIndicateurs(ws, 5, nbColonnes, cartes);
  ws.getRow(7).height = 8;
  return LIGNE_ENTETE_SYNTHESE;
}

// ─── Lignes de tableau : données ou bandeau séparateur de jour ───────────────

interface StyleLigne {
  fond?: string;
  couleurTexte?: string;
  italique?: boolean;
}

type LigneTableau =
  | { kind: "donnee"; cellules: ValeurCellule[]; style?: StyleLigne }
  | { kind: "banniere"; texte: string };

function ligneDonnee(cellules: ValeurCellule[], style?: StyleLigne): LigneTableau {
  return { kind: "donnee", cellules, style };
}

interface LigneDatee {
  jour: string;
  debut: string;
  salle: string;
  cellules: ValeurCellule[];
  volant?: boolean;
}

function triDateeDebutSalle(a: LigneDatee, b: LigneDatee): number {
  if (a.jour !== b.jour) return a.jour < b.jour ? -1 : 1;
  if (a.debut !== b.debut) return a.debut < b.debut ? -1 : 1;
  return a.salle.localeCompare(b.salle, "fr");
}

/** Insère un bandeau séparateur avant chaque changement de jour (tri déjà effectué). */
function avecBannieresDeJour(tri: LigneDatee[]): LigneTableau[] {
  const sortie: LigneTableau[] = [];
  let jourCourant = "";
  for (const item of tri) {
    if (item.jour !== jourCourant) {
      jourCourant = item.jour;
      sortie.push({ kind: "banniere", texte: libelleJour(item.jour) });
    }
    sortie.push(ligneDonnee(item.cellules, item.volant ? STYLE_LIGNE_VOLANT : undefined));
  }
  return sortie;
}

/**
 * Écrit un tableau (en-têtes + lignes typées, avec bandeaux séparateurs de jour
 * éventuels) sur une feuille et applique la mise en forme SPC : police Calibri 12,
 * en-tête bleu nuit, volets figés sur la ligne d'en-tête, largeurs auto, retour à
 * la ligne des colonnes longues, filtre automatique, lignes alternées, lignes
 * TOTAL en évidence, quadrillage masqué, mise en page A4 paysage.
 */
function ecrireTableau(
  ws: ExcelJS.Worksheet,
  entetes: string[],
  lignes: LigneTableau[],
  options: {
    colonnesLongues?: number[];
    /** Colonnes courtes (jour, horaires, salle, effectifs) centrées dans les lignes de données. */
    colonnesCentrees?: number[];
    lignesTotal?: number[];
    ligneTotalSession?: number;
    ligneEntete?: number;
  } = {},
) {
  const { colonnesLongues = [], colonnesCentrees = [], lignesTotal = [], ligneTotalSession, ligneEntete = 1 } = options;
  const nbCols = entetes.length;

  const headerRow = ws.getRow(ligneEntete);
  headerRow.values = entetes;

  const texteParColonne: string[][] = entetes.map((h) => [h]);
  for (let i = 0; i < lignes.length; i++) {
    const ligne = lignes[i]!;
    const row = ws.getRow(ligneEntete + 1 + i);
    if (ligne.kind === "banniere") {
      row.getCell(1).value = ligne.texte;
      continue;
    }
    row.values = ligne.cellules.map(valeurBrute);
    ligne.cellules.forEach((c, j) => formaterCellule(row.getCell(j + 1), c));
    for (const col of colonnesCentrees) {
      const cell = row.getCell(col);
      const k = ligne.cellules[col - 1]?.kind;
      if (k === "texte" || k === "texteStyle") cell.alignment = { horizontal: "center", vertical: "middle" };
    }
    ligne.cellules.forEach((c, j) => texteParColonne[j]?.push(texteAffiche(c)));
  }

  // Largeurs de colonnes d'après le contenu le plus long (en-tête compris).
  entetes.forEach((_, i) => {
    ws.getColumn(i + 1).width = largeurColonne(texteParColonne[i]!);
  });

  // Police par défaut sur toutes les cellules déjà écrites (hors bandeau, géré ci-dessous).
  for (let i = ligneEntete; i <= ligneEntete + lignes.length; i++) {
    ws.getRow(i).eachCell({ includeEmpty: false }, (cell) => {
      cell.font = { ...POLICE, ...cell.font };
    });
  }

  // Bandeaux séparateurs de jour : fusionnés sur toute la largeur, fond clair, texte bleu nuit gras.
  for (let i = 0; i < lignes.length; i++) {
    const ligne = lignes[i]!;
    if (ligne.kind !== "banniere") continue;
    const numeroLigne = ligneEntete + 1 + i;
    ws.mergeCells(numeroLigne, 1, numeroLigne, nbCols);
    const cell = ws.getRow(numeroLigne).getCell(1);
    cell.font = { ...POLICE, bold: true, color: { argb: NAVY } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FOND_BANNIERE_JOUR } };
    cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(numeroLigne).height = 22;
  }

  // En-tête : fond bleu nuit, texte blanc gras, retour à la ligne, hauteur adaptée, bordure d'accent.
  headerRow.eachCell({ includeEmpty: false }, (cell) => {
    cell.font = ENTETE_POLICE;
    cell.fill = ENTETE_FOND;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = { bottom: { style: "medium", color: { argb: BLEU_ELECTRIQUE } } };
  });
  headerRow.height = entetes.reduce(
    (h, titre, i) => Math.max(h, hauteurTexte(titre, ws.getColumn(i + 1).width ?? 10, true)),
    HAUTEUR_MIN,
  );

  // Lignes de données : bandes alternées, bordures fines, colonnes longues en retour à la ligne,
  // lignes TOTAL en évidence (fond clair ou bandeau bleu nuit pour le total de session).
  let indexDonnee = 0;
  for (let i = 0; i < lignes.length; i++) {
    const ligne = lignes[i]!;
    const numeroLigne = ligneEntete + 1 + i;
    if (ligne.kind === "banniere") continue;
    const row = ws.getRow(numeroLigne);
    const estTotalSession = ligneTotalSession === i;
    const estTotal = lignesTotal.includes(i);
    const estAlternee = indexDonnee % 2 === 1;
    let hauteur = HAUTEUR_MIN;
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const valeurColonne = ligne.cellules[col - 1];
      const estStyleProprio = valeurColonne?.kind === "texteStyle";
      if (estTotalSession) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
        cell.font = { ...POLICE, bold: true, color: { argb: "FFFFFFFF" } };
      } else if (estTotal) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FOND_TOTAL } };
        cell.font = { ...POLICE, bold: true, color: { argb: NAVY } };
        cell.border = { ...cell.border, top: { style: "medium", color: { argb: NAVY } } };
      } else {
        if (!estStyleProprio) {
          if (ligne.style?.fond) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ligne.style.fond } };
          else if (estAlternee) cell.fill = ALTERNEE_FOND;
        }
        if (ligne.style) {
          cell.font = {
            ...cell.font,
            italic: ligne.style.italique ?? cell.font?.italic,
            color: ligne.style.couleurTexte ? { argb: ligne.style.couleurTexte } : cell.font?.color,
          };
        }
      }
      cell.border = { ...cell.border, bottom: BORDURE_LEGERE, left: BORDURE_LEGERE, right: BORDURE_LEGERE };
      if (colonnesLongues.includes(col)) {
        cell.alignment = { ...cell.alignment, wrapText: true, vertical: "middle" };
        hauteur = Math.max(hauteur, hauteurTexte(String(cell.value ?? ""), ws.getColumn(col).width ?? 20));
      }
    });
    row.height = hauteur;
    indexDonnee++;
  }

  // Volets figés juste sous l'en-tête, filtre automatique sur l'en-tête, quadrillage masqué.
  ws.views = [{
    state: "frozen", ySplit: ligneEntete, topLeftCell: `A${ligneEntete + 1}`, activeCell: `A${ligneEntete + 1}`,
    showGridLines: false,
  }];
  ws.autoFilter = `A${ligneEntete}:${colonneLettre(nbCols)}${ligneEntete}`;
  // Mise en page A4 paysage, ajustée en largeur, centrée, bandeau + en-tête répétés à l'impression.
  ws.pageSetup = {
    orientation: "landscape",
    paperSize: 9, // A4
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    printTitlesRow: `1:${ligneEntete}`,
    margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
  } as Partial<ExcelJS.PageSetup>;
}

// ─── Métadonnées du classeur et pied de page ─────────────────────────────────

function appliquerMetadonnees(wb: ExcelJS.Workbook, dossier: DossierTerrain, typeLabel: string, genereLe: Date) {
  const { session, reference } = dossier;
  const periode = periodeAvecAnnee(session.dateDebut, session.dateFin);
  wb.creator = "SPC";
  wb.lastModifiedBy = "SPC";
  wb.company = "SPC";
  wb.title = `${session.client} – ${typeLabel}`;
  wb.subject = typeLabel;
  wb.description = [session.client, session.site, periode, reference?.code].filter(Boolean).join(" · ");
  wb.created = genereLe;
  wb.modified = genereLe;
}

/** Pied de page (item 6) : gauche « généré le », centre titre + client, droite pagination. */
function appliquerPiedDePage(ws: ExcelJS.Worksheet, dossier: DossierTerrain, typeLabel: string, genereLe: Date) {
  ws.headerFooter.oddFooter =
    `&LSPC – Document généré le ${dateFRLocale(genereLe)}&C${typeLabel} – ${dossier.session.client}&RPage &P / &N`;
}

function infosBandeau(dossier: DossierTerrain, titre: string, sousTitre: string | undefined, interne = false): InfosBandeau {
  const { session, reference } = dossier;
  return {
    titre,
    sousTitre,
    client: session.client,
    site: session.site,
    periode: periodeAvecAnnee(session.dateDebut, session.dateFin),
    version: reference ? labelVersion(reference) : undefined,
    interne,
  };
}

export interface OptionsExport {
  /** Date de génération injectée (tests, ou pour figer le pied de page) ; par défaut la date courante. */
  genereLe?: Date;
  /**
   * Journal d'événements terrain (§34) à inclure dans classeurPresence (feuille
   * « Journal des événements ») ; par défaut dossier.evenements. Jamais lu par
   * classeurPlanning (export client) : un événement interne ne doit jamais fuiter.
   */
  evenements?: EvenementTerrain[];
}

// ─── 1. Planning client ───────────────────────────────────────────────────────

const TITRE_PLANNING = "Planning des surveillances";

const ENTETES_PLANNING = [
  "Jour", "Date", "Début", "Fin", "Formation", "Salle", "Nb étudiants", "Nb surveillants",
  "Surveillant 1", "Surveillant 2", "Informations complémentaires",
];

/** Classeur « Planning client » : une feuille par semaine, basé sur la version de référence. */
export function classeurPlanning(dossier: DossierTerrain, options: OptionsExport = {}): ExcelJS.Workbook {
  const reference = dossier.reference;
  if (!reference) throw new Error("Aucune version validée : impossible de générer le planning.");
  const nomDe = nomDeDossier(dossier);
  const genereLe = options.genereLe ?? new Date();

  const wb = new ExcelJS.Workbook();
  appliquerMetadonnees(wb, dossier, TITRE_PLANNING, genereLe);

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
        celluleNomPoste(textePoste(p1, nomDe)),
        celluleNomPoste(textePoste(p2, nomDe)),
        texte(e.infos ?? ""),
      ],
    });
  }
  for (const v of dossier.volantReference) {
    items.push({
      jour: v.jour, debut: v.debut, salle: "", volant: true,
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
    const nomFeuille = `Semaine du ${ddmmFeuille(lundi)} au ${ddmmFeuille(dernierJour)}`;
    const ws = wb.addWorksheet(nomFeuille);
    appliquerPiedDePage(ws, dossier, TITRE_PLANNING, genereLe);
    const ligneEntete = ecrireBandeauStandard(ws, ENTETES_PLANNING.length, infosBandeau(dossier, TITRE_PLANNING, nomFeuille));
    ecrireTableau(ws, ENTETES_PLANNING, avecBannieresDeJour(tri), { colonnesLongues: [11], colonnesCentrees: [1, 3, 4, 6, 7], ligneEntete });
    ajusterLigneMeta(ws, ENTETES_PLANNING.length);
  }
  return wb;
}

// ─── 2. Feuille de présence ──────────────────────────────────────────────────

const TITRE_PRESENCE = "Feuille de présence et d'émargement";

function nomPoste(p: Poste | undefined, nomDe: (id: number) => string): string {
  if (!p) return "";
  if (p.surveillantId != null) return nomDe(p.surveillantId);
  if (p.nature === "a_pourvoir") return "À POURVOIR";
  return p.libelle ?? "";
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
  "Durée réelle S1", "Durée réelle S2", "Observation", "Note interne SPC",
];
const ENTETES_HEURES_PAR_SURVEILLANT = ["Surveillant", "Heures prévues", "Heures effectuées", "Écart", "% réalisé", "Absences", "Retards"];

function ligneBilan(libelle: string, prevuesMin: number, effectueesMin: number, absences: number, retards: number): ValeurCellule[] {
  return [
    texte(libelle), duree(prevuesMin), duree(effectueesMin), ecartDuree(effectueesMin - prevuesMin),
    pourcentage(prevuesMin ? effectueesMin / prevuesMin : 0), { kind: "nombre", v: absences }, { kind: "nombre", v: retards },
  ];
}

function cartesHeures(prevuesMin: number, effectueesMin: number, volantEffectueesMin: number): Carte[] {
  const pct = prevuesMin ? effectueesMin / prevuesMin : 0;
  return [
    { libelle: "Heures prévues", valeur: duree(prevuesMin) },
    { libelle: "Heures effectuées", valeur: duree(effectueesMin) },
    { libelle: "Taux de réalisation", valeur: pourcentage(pct), accent: pct >= 1 ? "turquoise" : undefined },
    { libelle: "Surveillance volante", valeur: duree(volantEffectueesMin) },
  ];
}

/** Classeur « Feuille de présence » : bilan par surveillant puis une feuille par semaine. */
export function classeurPresence(dossier: DossierTerrain, options: OptionsExport = {}): ExcelJS.Workbook {
  const reference = dossier.reference;
  if (!reference) throw new Error("Aucune version validée : impossible de générer la feuille de présence.");
  const { presences, volantReference, session } = dossier;
  const nomDe = nomDeDossier(dossier);
  const presenceDe = new Map(presences.map((p) => [`${p.cleEpreuve}#${p.rang}`, p]));
  const genereLe = options.genereLe ?? new Date();
  const aujourdhui = jourISO(genereLe);

  const wb = new ExcelJS.Workbook();
  appliquerMetadonnees(wb, dossier, TITRE_PRESENCE, genereLe);

  // Feuille « Heures par surveillant », en premier.
  const bilan = calculerHeures(reference.epreuves, presences, volantReference, session.coordinateurId);
  const wsHeures = wb.addWorksheet("Heures par surveillant");
  appliquerPiedDePage(wsHeures, dossier, TITRE_PRESENCE, genereLe);
  // Même présentation que le classeur « Heures effectuées » : surveillants, total
  // surveillants (hors volant), ligne de la surveillance volante, total session.
  const coordId = session.coordinateurId;
  const lignesSurv = [...bilan.parSurveillant]
    .filter((b) => b.surveillantId !== coordId)
    .sort((a, b) => nomDe(a.surveillantId).localeCompare(nomDe(b.surveillantId), "fr"));
  const lignesHeures: LigneTableau[] = lignesSurv.map((b) =>
    ligneDonnee(ligneBilan(nomDe(b.surveillantId), b.prevuesMin, b.effectueesMin, b.absences, b.retards)),
  );
  lignesHeures.push(ligneDonnee(ligneBilan(
    "TOTAL surveillants",
    bilan.prevuesHorsCoordinateurMin, bilan.effectueesHorsCoordinateurMin,
    lignesSurv.reduce((s, b) => s + b.absences, 0), lignesSurv.reduce((s, b) => s + b.retards, 0),
  )));
  const ligneTotalSurveillantsIdx = lignesHeures.length - 1;
  let ligneTotalSessionIdx: number | undefined;
  let volantEffectueesMin = 0;
  if (coordId != null) {
    const coord = bilan.parSurveillant.find((b) => b.surveillantId === coordId);
    volantEffectueesMin = coord?.effectueesMin ?? 0;
    lignesHeures.push(ligneDonnee(
      ligneBilan(`Surveillance volante (${nomDe(coordId)})`, coord?.prevuesMin ?? 0, coord?.effectueesMin ?? 0, coord?.absences ?? 0, coord?.retards ?? 0),
      { italique: true },
    ));
    lignesHeures.push(ligneDonnee(ligneBilan("TOTAL session (volant compris)", bilan.prevuesMin, bilan.effectueesMin, bilan.absences, bilan.retards)));
    ligneTotalSessionIdx = lignesHeures.length - 1;
  }
  const ligneEnteteSynthese = ecrireBandeauSynthese(
    wsHeures, ENTETES_HEURES_PAR_SURVEILLANT.length,
    infosBandeau(dossier, TITRE_PRESENCE, "Heures par surveillant", true),
    cartesHeures(bilan.prevuesHorsCoordinateurMin, bilan.effectueesHorsCoordinateurMin, volantEffectueesMin),
  );
  ecrireTableau(wsHeures, ENTETES_HEURES_PAR_SURVEILLANT, lignesHeures, {
    lignesTotal: [ligneTotalSurveillantsIdx], ligneTotalSession: ligneTotalSessionIdx, ligneEntete: ligneEnteteSynthese,
  });
  ajusterLigneMeta(wsHeures, ENTETES_HEURES_PAR_SURVEILLANT.length);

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
        celluleNomPoste(nomPoste(p1, nomDe)),
        celluleLibellePresence(p1, pr1, e.jour, aujourdhui),
        texte(pr1?.remplaceParId != null ? nomDe(pr1.remplaceParId) : ""),
        celluleNomPoste(nomPoste(p2, nomDe)),
        celluleLibellePresence(p2, pr2, e.jour, aujourdhui),
        texte(pr2?.remplaceParId != null ? nomDe(pr2.remplaceParId) : ""),
        celluleDureeReelle(p1, pr1, dureePrevue),
        celluleDureeReelle(p2, pr2, dureePrevue),
        texte(observationLigne(pr1?.observation, pr2?.observation)),
        // Document interne SPC uniquement : jamais dans classeurPlanning (export client).
        texte(e.noteInterne ?? ""),
      ],
    };
  });

  const semaines = grouperParSemaine(items, (x) => x.jour);
  for (const [lundi, groupe] of semaines) {
    const tri = [...groupe].sort(triDateeDebutSalle);
    const dernierJour = tri.reduce((max, x) => (x.jour > max ? x.jour : max), lundi);
    const nomFeuille = `Semaine du ${ddmmFeuille(lundi)} au ${ddmmFeuille(dernierJour)}`;
    const ws = wb.addWorksheet(nomFeuille);
    appliquerPiedDePage(ws, dossier, TITRE_PRESENCE, genereLe);
    const ligneEntete = ecrireBandeauStandard(ws, ENTETES_PRESENCE.length, infosBandeau(dossier, TITRE_PRESENCE, nomFeuille, true));
    ecrireTableau(ws, ENTETES_PRESENCE, avecBannieresDeJour(tri), { colonnesLongues: [16, 17], colonnesCentrees: [1, 3, 4, 6, 7], ligneEntete });
    ajusterLigneMeta(ws, ENTETES_PRESENCE.length);
  }

  // Feuille « Journal des événements » (§34) : omise si vide. Document interne
  // SPC uniquement — jamais dans classeurPlanning (export client).
  const evenements = options.evenements ?? dossier.evenements;
  if (evenements.length) {
    ecrireFeuilleEvenements(wb, dossier, evenements, nomDe, genereLe);
  }

  return wb;
}

const ENTETES_EVENEMENTS = ["Date", "Horaire", "Salle", "Type", "Surveillant", "Remplaçant", "Description", "Visible client"];

function ecrireFeuilleEvenements(
  wb: ExcelJS.Workbook,
  dossier: DossierTerrain,
  evenements: EvenementTerrain[],
  nomDe: (id: number) => string,
  genereLe: Date,
) {
  const epreuveDe = new Map((dossier.reference?.epreuves ?? []).map((e) => [e.cle, e]));
  const items: LigneDatee[] = evenements.map((ev) => {
    const ep = ev.cleEpreuve ? epreuveDe.get(ev.cleEpreuve) : undefined;
    const debut = ev.debut ?? ep?.debut ?? "";
    const fin = ev.fin ?? ep?.fin;
    const horaire = debut && fin ? `${heureFR(debut)}-${heureFR(fin)}` : debut ? heureFR(debut) : "";
    return {
      jour: ev.jour, debut, salle: ep?.salle ?? "",
      cellules: [
        { kind: "date", v: dateExcel(ev.jour) },
        texte(horaire),
        texte(ep?.salle ?? ""),
        texte(LIBELLES_EVENEMENT[ev.type]),
        texte(ev.surveillantId != null ? nomDe(ev.surveillantId) : ""),
        texte(ev.remplacantId != null ? nomDe(ev.remplacantId) : ""),
        texte(ev.description ?? ""),
        texte(ev.visibleClient ? "Oui" : "Non"),
      ],
    };
  });
  const tri = [...items].sort(triDateeDebutSalle);

  const ws = wb.addWorksheet("Journal des événements");
  appliquerPiedDePage(ws, dossier, TITRE_PRESENCE, genereLe);
  const ligneEntete = ecrireBandeauStandard(ws, ENTETES_EVENEMENTS.length, infosBandeau(dossier, TITRE_PRESENCE, "Journal des événements", true));
  ecrireTableau(ws, ENTETES_EVENEMENTS, avecBannieresDeJour(tri), { colonnesLongues: [7], colonnesCentrees: [1, 2, 3, 4, 8], ligneEntete });
  ajusterLigneMeta(ws, ENTETES_EVENEMENTS.length);
}

// ─── 3. Heures effectuées ────────────────────────────────────────────────────

const TITRE_HEURES = "Heures effectuées";

/** Classeur « Heures effectuées » : prévu, effectué par semaine, total, écart, % réalisé. */
export function classeurHeures(dossier: DossierTerrain, options: OptionsExport = {}): ExcelJS.Workbook {
  const reference = dossier.reference;
  if (!reference) throw new Error("Aucune version validée : impossible de générer les heures effectuées.");
  const { presences, volantReference, session } = dossier;
  const nomDe = nomDeDossier(dossier);
  const coordId = session.coordinateurId;
  const genereLe = options.genereLe ?? new Date();

  const wb = new ExcelJS.Workbook();
  appliquerMetadonnees(wb, dossier, TITRE_HEURES, genereLe);
  const ws = wb.addWorksheet("Heures effectuées");
  appliquerPiedDePage(ws, dossier, TITRE_HEURES, genereLe);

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
    return [
      texte(nomDe(id)),
      duree(prevuesMin),
      ...effSemaines.map((m) => duree(m)),
      duree(total),
      ecartDuree(total - prevuesMin),
      pourcentage(prevuesMin ? total / prevuesMin : 0),
      { kind: "nombre", v: absences },
      { kind: "nombre", v: retards },
    ];
  }

  const surveillants = [...bilanGlobal.parSurveillant]
    .filter((b) => b.surveillantId !== coordId)
    .sort((a, b) => nomDe(a.surveillantId).localeCompare(nomDe(b.surveillantId), "fr"));
  const lignes: LigneTableau[] = surveillants.map((b) => ligneDonnee(ligneSurveillant(b.surveillantId, b.prevuesMin, b.absences, b.retards)));

  const totalPrevu = bilanGlobal.prevuesHorsCoordinateurMin;
  const totalEff = bilanGlobal.effectueesHorsCoordinateurMin;
  const totalEffSemaines = bilansSemaines.map((s) => s.bilan.effectueesHorsCoordinateurMin);
  const absencesTotal = surveillants.reduce((s, b) => s + b.absences, 0);
  const retardsTotal = surveillants.reduce((s, b) => s + b.retards, 0);
  lignes.push(ligneDonnee([
    texte("TOTAL surveillants"),
    duree(totalPrevu),
    ...totalEffSemaines.map((m) => duree(m)),
    duree(totalEff),
    ecartDuree(totalEff - totalPrevu),
    pourcentage(totalPrevu ? totalEff / totalPrevu : 0),
    { kind: "nombre", v: absencesTotal },
    { kind: "nombre", v: retardsTotal },
  ]));
  const ligneTotalSurveillantsIdx = lignes.length - 1;

  let volantEffectueesMin = 0;
  let ligneTotalSessionIdx: number | undefined;
  if (coordId != null) {
    const coord = bilanGlobal.parSurveillant.find((b) => b.surveillantId === coordId);
    volantEffectueesMin = coord?.effectueesMin ?? 0;
    const ligneCoord = ligneSurveillant(coordId, coord?.prevuesMin ?? 0, coord?.absences ?? 0, coord?.retards ?? 0);
    ligneCoord[0] = texte(`Surveillance volante (${nomDe(coordId)})`);
    lignes.push(ligneDonnee(ligneCoord, { italique: true }));
    // Total session, volant compris : tiré directement du moteur (bilan global et bilans hebdomadaires).
    lignes.push(ligneDonnee([
      texte("TOTAL session (volant compris)"),
      duree(bilanGlobal.prevuesMin),
      ...bilansSemaines.map((s) => duree(s.bilan.effectueesMin)),
      duree(bilanGlobal.effectueesMin),
      ecartDuree(bilanGlobal.effectueesMin - bilanGlobal.prevuesMin),
      pourcentage(bilanGlobal.prevuesMin ? bilanGlobal.effectueesMin / bilanGlobal.prevuesMin : 0),
      { kind: "nombre", v: bilanGlobal.absences },
      { kind: "nombre", v: bilanGlobal.retards },
    ]));
    ligneTotalSessionIdx = lignes.length - 1;
  }

  const ligneEntete = ecrireBandeauSynthese(
    ws, entetes.length, infosBandeau(dossier, TITRE_HEURES, undefined, true),
    cartesHeures(totalPrevu, totalEff, volantEffectueesMin),
  );
  ecrireTableau(ws, entetes, lignes, { lignesTotal: [ligneTotalSurveillantsIdx], ligneTotalSession: ligneTotalSessionIdx, ligneEntete });
  ajusterLigneMeta(ws, entetes.length);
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
