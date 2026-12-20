// Exports Excel du module Session terrain — données de démonstration fictives
// uniquement (lib/operations/terrain/demo.ts).
import { describe, it, expect } from "vitest";
import type ExcelJS from "exceljs";
import { demoDossier } from "../demo";
import { calculerHeures } from "../heures";
import { lundiDe, parseHeure } from "../temps";
import { controlerVersion } from "../regles";
import {
  classeurPlanning, classeurPresence, classeurHeures, nomFichierExport,
  LIGNE_ENTETE_STANDARD, LIGNE_ENTETE_SYNTHESE,
} from "../export-xlsx";

const dossier = demoDossier("demo-v1"); // version de référence = courante ici
const nbSemaines = new Set([
  ...dossier.reference!.epreuves.map((e) => lundiDe(e.jour)),
  ...dossier.volantReference.map((v) => lundiDe(v.jour)),
]).size;

/** Vue figée avec quadrillage (propriété portée par WorksheetViewCommon, hors de l'union discriminée). */
type VueFigee = ExcelJS.WorksheetViewFrozen & Pick<ExcelJS.WorksheetViewCommon, "showGridLines">;

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const TELEPHONE = /\b0[0-9](\s?[0-9]{2}){4}\b/;

function toutesLesCellules(wb: ExcelJS.Workbook): ExcelJS.CellValue[] {
  const valeurs: ExcelJS.CellValue[] = [];
  wb.eachSheet((ws) => {
    ws.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => valeurs.push(cell.value));
    });
  });
  return valeurs;
}

/**
 * Lignes « réelles » (une épreuve) d'une feuille hebdomadaire, en excluant les
 * bandeaux séparateurs de jour : une ligne d'épreuve a toujours une Date en
 * colonne 2, un bandeau de jour (fusionné sur toute la largeur) ne porte du
 * texte qu'en colonne 1 et laisse donc la colonne 2 vide.
 */
function lignesEpreuves(ws: ExcelJS.Worksheet, ligneEntete: number): ExcelJS.Row[] {
  const lignes: ExcelJS.Row[] = [];
  for (let i = ligneEntete + 1; i <= ws.rowCount; i++) {
    const row = ws.getRow(i);
    if (row.getCell(2).value instanceof Date) lignes.push(row);
  }
  return lignes;
}

/** Nombre de bandeaux séparateurs de jour sur une feuille (colonne 2 vide alors que la ligne existe). */
function nombreBannieresDeJour(ws: ExcelJS.Worksheet, ligneEntete: number): number {
  let n = 0;
  for (let i = ligneEntete + 1; i <= ws.rowCount; i++) {
    const row = ws.getRow(i);
    if (row.getCell(1).value && !(row.getCell(2).value instanceof Date)) n++;
  }
  return n;
}

describe("classeurPlanning", () => {
  const wb = classeurPlanning(dossier);

  it("a une feuille par semaine de la version de référence", () => {
    expect(wb.worksheets).toHaveLength(nbSemaines);
    expect(nbSemaines).toBeGreaterThanOrEqual(2);
  });

  it("a les en-têtes exacts en ligne 6 (bandeau de titre au-dessus)", () => {
    const entetes = wb.worksheets[0]!.getRow(LIGNE_ENTETE_STANDARD).values as unknown[];
    expect(entetes.slice(1)).toEqual([
      "Jour", "Date", "Début", "Fin", "Formation", "Salle", "Nb étudiants", "Nb surveillants",
      "Surveillant 1", "Surveillant 2", "Informations complémentaires",
    ]);
  });

  it("trie les lignes d'épreuves par jour puis début puis salle (hors bandeaux de jour)", () => {
    const ws = wb.worksheets[0]!;
    const cles: { date: string; minutes: number; salle: string }[] = [];
    for (const row of lignesEpreuves(ws, LIGNE_ENTETE_STANDARD)) {
      cles.push({
        date: (row.getCell(2).value as Date).toISOString().slice(0, 10),
        minutes: parseHeure(row.getCell(3).text)!,
        salle: row.getCell(6).text,
      });
    }
    const tri = [...cles].sort((a, b) =>
      a.date !== b.date ? a.date.localeCompare(b.date)
      : a.minutes !== b.minutes ? a.minutes - b.minutes
      : a.salle.localeCompare(b.salle, "fr"),
    );
    expect(cles).toEqual(tri);
    // Les horaires du 14/12 sont bien dans l'ordre chronologique (08:30 avant 13:30).
    const indexA04 = cles.findIndex((c) => c.salle === "A04");
    const indexB25 = cles.findIndex((c) => c.salle === "B25");
    expect(indexA04).toBeLessThan(indexB25);
  });

  it("insère un bandeau séparateur par jour d'épreuves", () => {
    const ws = wb.worksheets[0]!;
    const joursDistincts = new Set(lignesEpreuves(ws, LIGNE_ENTETE_STANDARD).map((row) => (row.getCell(2).value as Date).toISOString().slice(0, 10)));
    expect(nombreBannieresDeJour(ws, LIGNE_ENTETE_STANDARD)).toBe(joursDistincts.size);
  });

  it("affiche les créneaux volants en lignes distinctes, avec le nom résolu", () => {
    const texteComplet = wb.worksheets
      .flatMap((ws) => ws.getSheetValues().flat())
      .filter((v): v is string => typeof v === "string")
      .join(" | ");
    expect(texteComplet).toContain("Surveillant volant");
    expect(texteComplet).toContain("VOLANT Coordinateur");
  });

  it("reporte le code de la version de référence dans les métadonnées", () => {
    expect(wb.description).toContain(dossier.reference!.code);
  });

  it("affiche le bandeau de titre (marque, titre, code de version) sans quadrillage, sans mention interne", () => {
    for (const ws of wb.worksheets) {
      expect(ws.getRow(1).getCell(1).text).toContain("SPC");
      expect(ws.getRow(2).getCell(1).text).toContain("Planning des surveillances");
      expect(ws.getRow(3).getCell(1).text).toContain(dossier.reference!.code);
      expect(ws.getRow(3).getCell(1).text).not.toContain("Document interne SPC");
      const vue = ws.views[0] as VueFigee;
      expect(vue.showGridLines).toBe(false);
    }
  });

  it("ne contient jamais d'email ni de numéro de téléphone", () => {
    for (const v of toutesLesCellules(wb)) {
      if (typeof v !== "string") continue;
      expect(EMAIL.test(v)).toBe(false);
      expect(TELEPHONE.test(v)).toBe(false);
    }
  });

  it("ne contient jamais de note interne SPC (le jeu de démo en porte pourtant sur deux épreuves)", () => {
    const epreuvesAvecNote = dossier.reference!.epreuves.filter((e) => e.noteInterne);
    expect(epreuvesAvecNote.length).toBeGreaterThan(0);
    for (const v of toutesLesCellules(wb)) {
      if (typeof v !== "string") continue;
      for (const e of epreuvesAvecNote) expect(v).not.toContain(e.noteInterne!);
    }
    expect(wb.description ?? "").not.toContain("Document interne SPC");
  });

  it("fige les volets sous la ligne d'en-tête pour chaque feuille", () => {
    for (const ws of wb.worksheets) {
      const vue = ws.views[0] as VueFigee;
      expect(vue.state).toBe("frozen");
      expect(vue.ySplit).toBe(LIGNE_ENTETE_STANDARD);
      expect(vue.topLeftCell).toBe(`A${LIGNE_ENTETE_STANDARD + 1}`);
    }
  });
});

/** Feuilles hebdomadaires de présence uniquement (exclut « Heures par surveillant » et « Journal des événements »). */
function feuillesSemaine(wb: ExcelJS.Workbook): ExcelJS.Worksheet[] {
  return wb.worksheets.filter((ws) => ws.name.startsWith("Semaine du"));
}

describe("classeurPresence", () => {
  const wb = classeurPresence(dossier);

  it("a la feuille « Heures par surveillant » en premier, cohérente avec calculerHeures", () => {
    const bilan = calculerHeures(dossier.reference!.epreuves, dossier.presences, dossier.volantReference, dossier.session.coordinateurId);
    expect(wb.worksheets[0]!.name).toBe("Heures par surveillant");
    const ws = wb.worksheets[0]!;
    expect(ws.getRow(LIGNE_ENTETE_SYNTHESE).values as unknown[]).toEqual(
      [undefined, "Surveillant", "Heures prévues", "Heures effectuées", "Écart", "% réalisé", "Absences", "Retards"],
    );
    // En-tête + une ligne par surveillant (hors coordinateur) + TOTAL surveillants
    // + ligne de la surveillance volante + TOTAL session.
    const libelles: string[] = [];
    for (let i = LIGNE_ENTETE_SYNTHESE + 1; i <= ws.rowCount; i++) libelles.push(ws.getRow(i).getCell(1).text);
    expect(libelles.length).toBe((bilan.parSurveillant.length - 1) + 3);
    expect(libelles).toContain("TOTAL surveillants");
    expect(libelles.some((l) => l.startsWith("Surveillance volante ("))).toBe(true);
    expect(libelles).not.toContain("VOLANT Coordinateur");

    const ligneSurv = ws.getRow(LIGNE_ENTETE_SYNTHESE + 1 + libelles.indexOf("TOTAL surveillants"));
    expect(ligneSurv.getCell(2).value as number).toBeCloseTo(bilan.prevuesHorsCoordinateurMin / 1440, 6);
    expect(ligneSurv.getCell(2).font?.bold).toBe(true);

    const ligneSession = ws.getRow(ws.rowCount);
    expect(ligneSession.getCell(1).text).toBe("TOTAL session (volant compris)");
    expect(ligneSession.getCell(2).value as number).toBeCloseTo(bilan.prevuesMin / 1440, 6);
    expect(ligneSession.getCell(3).value as number).toBeCloseTo(bilan.effectueesMin / 1440, 6);
    expect(ligneSession.getCell(2).font?.bold).toBe(true);
    // Ligne « TOTAL session » : fond bleu nuit, texte blanc.
    expect((ligneSession.getCell(1).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FF1A2E4A");
    expect(ligneSession.getCell(1).font?.color?.argb).toBe("FFFFFFFF");
  });

  it("affiche le bloc de 4 indicateurs (lignes 5-6) au-dessus du tableau de synthèse", () => {
    const ws = wb.worksheets[0]!;
    expect(ws.getRow(2).getCell(1).text).toContain("Feuille de présence et d'émargement");
    // La première carte (lignes 5-6, colonne A) est en richText « libellé \n valeur ».
    const carte1 = ws.getRow(5).getCell(1).value as { richText: { text: string }[] };
    expect(carte1.richText[0]!.text).toContain("Heures prévues");
  });

  it("a une ligne par épreuve de la version de référence, par semaine (hors bandeaux de jour)", () => {
    const totalLignes = feuillesSemaine(wb).reduce((n, ws) => n + lignesEpreuves(ws, LIGNE_ENTETE_STANDARD).length, 0);
    expect(totalLignes).toBe(dossier.reference!.epreuves.length);
  });

  it("insère un bandeau séparateur par jour sur les feuilles hebdomadaires", () => {
    for (const ws of feuillesSemaine(wb)) {
      const joursDistincts = new Set(lignesEpreuves(ws, LIGNE_ENTETE_STANDARD).map((row) => (row.getCell(2).value as Date).toISOString().slice(0, 10)));
      expect(nombreBannieresDeJour(ws, LIGNE_ENTETE_STANDARD)).toBe(joursDistincts.size);
    }
  });

  it("traduit les statuts de présence en français et résout le remplaçant", () => {
    const texteComplet = wb.worksheets
      .flatMap((ws) => ws.getSheetValues().flat())
      .filter((v): v is string => typeof v === "string");
    expect(texteComplet).toContain("Présent");
    expect(texteComplet).toContain("Retard");
    expect(texteComplet).toContain("Remplacé");
    // Le remplaçant de la présence « remplacé » du jeu de démo est bien nommé.
    expect(texteComplet).toContain("FABRE Tom");
  });

  it("colore la pastille « Présent » en turquoise clair (#E6F6F4)", () => {
    let trouve = false;
    for (const ws of feuillesSemaine(wb)) {
      ws.eachRow({ includeEmpty: false }, (row) => {
        row.eachCell({ includeEmpty: false }, (cell) => {
          if (cell.text === "Présent") {
            expect((cell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFE6F6F4");
            trouve = true;
          }
        });
      });
    }
    expect(trouve).toBe(true);
  });

  it("fige les volets sous la ligne d'en-tête pour chaque feuille", () => {
    const wsHeures = wb.worksheets[0]!;
    const vueHeures = wsHeures.views[0] as VueFigee;
    expect(vueHeures.ySplit).toBe(LIGNE_ENTETE_SYNTHESE);
    expect(vueHeures.topLeftCell).toBe(`A${LIGNE_ENTETE_SYNTHESE + 1}`);
    for (const ws of feuillesSemaine(wb)) {
      const vue = ws.views[0] as VueFigee;
      expect(vue.ySplit).toBe(LIGNE_ENTETE_STANDARD);
      expect(vue.topLeftCell).toBe(`A${LIGNE_ENTETE_STANDARD + 1}`);
    }
  });

  it("porte la colonne « Note interne SPC » avec les notes internes du jeu de démo, et la mention « Document interne SPC » dans les bandeaux", () => {
    const entetes = wb.worksheets[1]!.getRow(LIGNE_ENTETE_STANDARD).values as unknown[];
    expect(entetes).toContain("Note interne SPC");
    const texteComplet = wb.worksheets
      .flatMap((ws) => ws.getSheetValues().flat())
      .filter((v): v is string => typeof v === "string");
    const epreuvesAvecNote = dossier.reference!.epreuves.filter((e) => e.noteInterne);
    expect(epreuvesAvecNote.length).toBeGreaterThan(0);
    for (const e of epreuvesAvecNote) expect(texteComplet).toContain(e.noteInterne);
    for (const ws of wb.worksheets) expect(ws.getRow(3).getCell(1).text).toContain("Document interne SPC");
  });
});

describe("Journal des événements (§34, classeurPresence)", () => {
  it("ajoute une feuille « Journal des événements » quand le dossier en porte (document interne)", () => {
    const wb = classeurPresence(dossier);
    const ws = wb.worksheets.find((w) => w.name === "Journal des événements");
    expect(ws).toBeDefined();
    expect(ws!.getRow(LIGNE_ENTETE_STANDARD).values as unknown[]).toEqual(
      [undefined, "Date", "Horaire", "Salle", "Type", "Surveillant", "Remplaçant", "Description", "Visible client"],
    );
    expect(ws!.getRow(3).getCell(1).text).toContain("Document interne SPC");
    const texte = ws!.getSheetValues().flat().filter((v): v is string => typeof v === "string");
    expect(texte).toContain("Absence");
    expect(texte).toContain("Incident");
    expect(texte.some((t) => t === "Oui")).toBe(true); // au moins un événement visible client
  });

  it("omet la feuille « Journal des événements » quand le dossier n'en porte aucun", () => {
    const sansEvenements = { ...dossier, evenements: [] };
    const wb = classeurPresence(sansEvenements);
    expect(wb.worksheets.find((w) => w.name === "Journal des événements")).toBeUndefined();
  });

  it("classeurPlanning (export client) ne contient jamais le texte d'un événement, même visible client", () => {
    const wb = classeurPlanning(dossier);
    const texteComplet = toutesLesCellules(wb).filter((v): v is string => typeof v === "string");
    for (const ev of dossier.evenements) {
      if (ev.description) expect(texteComplet.some((t) => t.includes(ev.description!))).toBe(false);
    }
    expect(texteComplet).not.toContain("Journal des événements");
  });
});

describe("classeurHeures", () => {
  const wb = classeurHeures(dossier);
  const ws = wb.worksheets[0]!;

  it("a autant de colonnes « Effectuées » que de semaines", () => {
    const entetes = (ws.getRow(LIGNE_ENTETE_SYNTHESE).values as unknown[]).filter((v): v is string => typeof v === "string");
    const colonnesSemaine = entetes.filter((e) => e.startsWith("Effectuées "));
    expect(colonnesSemaine).toHaveLength(nbSemaines);
  });

  it("vaut la somme des semaines pour le total, et stocke les durées en minutes/1440", () => {
    const entetes = ws.getRow(LIGNE_ENTETE_SYNTHESE).values as unknown[];
    const colTotal = entetes.indexOf("Total effectuées");
    const colPrevu = entetes.indexOf("Heures prévues");
    const premiereSemaine = colPrevu + 1;
    const derniereColonneSemaine = colTotal - 1;

    for (let i = LIGNE_ENTETE_SYNTHESE + 1; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
      let somme = 0;
      for (let c = premiereSemaine; c <= derniereColonneSemaine; c++) somme += (row.getCell(c).value as number) ?? 0;
      expect(somme).toBeCloseTo(row.getCell(colTotal).value as number, 9);
    }

    // Les heures prévues sont bien stockées en fraction de jour (minutes / 1440), pas en texte.
    expect(typeof ws.getRow(LIGNE_ENTETE_SYNTHESE + 1).getCell(colPrevu).value).toBe("number");
  });

  it("place le coordinateur hors du total surveillants, puis volant et total session", () => {
    const libelles = [];
    for (let i = LIGNE_ENTETE_SYNTHESE + 1; i <= ws.rowCount; i++) libelles.push(ws.getRow(i).getCell(1).text);
    expect(libelles).toContain("TOTAL surveillants");
    expect(libelles[libelles.length - 2]!.startsWith("Surveillance volante (")).toBe(true);
    expect(libelles[libelles.length - 1]).toBe("TOTAL session (volant compris)");
    const bilan = calculerHeures(dossier.reference!.epreuves, dossier.presences, dossier.volantReference, dossier.session.coordinateurId);
    const entetes = ws.getRow(LIGNE_ENTETE_SYNTHESE).values as unknown[];
    const colTotal = entetes.indexOf("Total effectuées");
    expect(ws.getRow(ws.rowCount).getCell(colTotal).value as number).toBeCloseTo(bilan.effectueesMin / 1440, 6);
    // Le coordinateur (900, « VOLANT Coordinateur ») n'apparaît pas comme ligne surveillant normale.
    expect(libelles).not.toContain("VOLANT Coordinateur");
  });

  it("fige les volets sous la ligne d'en-tête", () => {
    const vue = ws.views[0] as VueFigee;
    expect(vue.ySplit).toBe(LIGNE_ENTETE_SYNTHESE);
    expect(vue.topLeftCell).toBe(`A${LIGNE_ENTETE_SYNTHESE + 1}`);
  });

  it("masque le quadrillage", () => {
    const vue = ws.views[0] as VueFigee;
    expect(vue.showGridLines).toBe(false);
  });

  it("porte la mention « Document interne SPC » dans le bandeau", () => {
    expect(ws.getRow(3).getCell(1).text).toContain("Document interne SPC");
  });
});

describe("date_hors_session (regles.ts)", () => {
  const epreuves = dossier.reference!.epreuves;

  it("détecte un dépassement de période (bloquant)", () => {
    const alertes = controlerVersion(epreuves, { dateDebut: "2026-12-14", dateFin: "2026-12-15" });
    const codes = alertes.filter((a) => a.code === "date_hors_session");
    expect(codes.length).toBeGreaterThan(0);
    expect(codes.every((a) => a.niveau === "bloquant")).toBe(true);
  });

  it("ne signale rien quand toutes les épreuves sont dans la période", () => {
    const alertes = controlerVersion(epreuves, { dateDebut: dossier.session.dateDebut, dateFin: dossier.session.dateFin });
    expect(alertes.filter((a) => a.code === "date_hors_session")).toHaveLength(0);
  });

  it("ne signale rien si les bornes ne sont pas fournies", () => {
    const alertes = controlerVersion(epreuves, {});
    expect(alertes.filter((a) => a.code === "date_hors_session")).toHaveLength(0);
  });
});

describe("nomFichierExport", () => {
  it("n'utilise que des lettres, chiffres, espaces et . _ -", () => {
    for (const type of ["planning", "presence", "heures"] as const) {
      const nom = nomFichierExport(dossier, type);
      expect(nom).toMatch(/^[A-Za-z0-9 ._-]+$/);
      expect(nom.endsWith(".xlsx")).toBe(true);
      expect(nom).toContain(dossier.reference!.code);
    }
  });
});

describe("options.genereLe", () => {
  it("n'altère pas la signature publique (argument optionnel)", () => {
    const date = new Date(Date.UTC(2026, 11, 20));
    const wb = classeurPlanning(dossier, { genereLe: date });
    expect(wb.worksheets[0]!.headerFooter.oddFooter).toContain("20/12/2026");
  });
});

describe("libellé de présence non saisie selon le jour", () => {
  function libellesSemaine2(genereLe: Date): string[] {
    const wb = classeurPresence(dossier, { genereLe });
    const semaines = feuillesSemaine(wb);
    const ws = semaines[semaines.length - 1]!; // semaine du 21-12 (aucune présence saisie)
    const valeurs: string[] = [];
    ws.eachRow((row) => row.eachCell((cell) => { if (typeof cell.value === "string") valeurs.push(cell.value); }));
    return valeurs;
  }

  it("affiche « À pointer » le jour même et « À venir » pour les jours suivants", () => {
    const v = libellesSemaine2(new Date("2026-12-21T09:00:00+01:00"));
    expect(v).toContain("À pointer");
    expect(v).toContain("À venir");
    expect(v).not.toContain("Non pointé");
  });

  it("affiche « Non pointé » pour un jour passé sans saisie", () => {
    const v = libellesSemaine2(new Date("2026-12-23T09:00:00+01:00"));
    expect(v).toContain("Non pointé");
    expect(v).not.toContain("À pointer");
    expect(v).not.toContain("À venir");
  });

  it("n'a aucun poste non pointé sur la première semaine de la démo (déjà écoulée)", () => {
    const wb = classeurPresence(dossier, { genereLe: new Date("2026-12-23T09:00:00+01:00") });
    const ws = wb.worksheets[1]!; // semaine du 14-12
    const valeurs: string[] = [];
    ws.eachRow((row) => row.eachCell((cell) => { if (typeof cell.value === "string") valeurs.push(cell.value); }));
    expect(valeurs).not.toContain("Non pointé");
  });
});
