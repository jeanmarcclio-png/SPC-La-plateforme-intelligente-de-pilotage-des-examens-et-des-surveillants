// Exports Excel du module Session terrain — données de démonstration fictives
// uniquement (lib/operations/terrain/demo.ts).
import { describe, it, expect } from "vitest";
import type ExcelJS from "exceljs";
import { demoDossier } from "../demo";
import { calculerHeures } from "../heures";
import { lundiDe, parseHeure } from "../temps";
import { controlerVersion } from "../regles";
import { classeurPlanning, classeurPresence, classeurHeures, nomFichierExport } from "../export-xlsx";

const dossier = demoDossier("demo-v1"); // version de référence = courante ici
const nbSemaines = new Set([
  ...dossier.reference!.epreuves.map((e) => lundiDe(e.jour)),
  ...dossier.volantReference.map((v) => lundiDe(v.jour)),
]).size;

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

describe("classeurPlanning", () => {
  const wb = classeurPlanning(dossier);

  it("a une feuille par semaine de la version de référence", () => {
    expect(wb.worksheets).toHaveLength(nbSemaines);
    expect(nbSemaines).toBeGreaterThanOrEqual(2);
  });

  it("a les en-têtes exacts", () => {
    const entetes = wb.worksheets[0]!.getRow(1).values as unknown[];
    expect(entetes.slice(1)).toEqual([
      "Jour", "Date", "Début", "Fin", "Formation", "Salle", "Nb étudiants", "Nb surveillants",
      "Surveillant 1", "Surveillant 2", "Informations complémentaires",
    ]);
  });

  it("trie les lignes par jour puis début puis salle", () => {
    const ws = wb.worksheets[0]!;
    const cles: { date: string; minutes: number; salle: string }[] = [];
    for (let i = 2; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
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

  it("ne contient jamais d'email ni de numéro de téléphone", () => {
    for (const v of toutesLesCellules(wb)) {
      if (typeof v !== "string") continue;
      expect(EMAIL.test(v)).toBe(false);
      expect(TELEPHONE.test(v)).toBe(false);
    }
  });

  it("fige les volets sur la ligne d'en-tête (A2) pour chaque feuille", () => {
    for (const ws of wb.worksheets) {
      const vue = ws.views[0] as ExcelJS.WorksheetViewFrozen;
      expect(vue.state).toBe("frozen");
      expect(vue.ySplit).toBe(1);
      expect(vue.topLeftCell).toBe("A2");
    }
  });
});

describe("classeurPresence", () => {
  const wb = classeurPresence(dossier);

  it("a la feuille « Heures par surveillant » en premier, cohérente avec calculerHeures", () => {
    const bilan = calculerHeures(dossier.reference!.epreuves, dossier.presences, dossier.volantReference, dossier.session.coordinateurId);
    expect(wb.worksheets[0]!.name).toBe("Heures par surveillant");
    const ws = wb.worksheets[0]!;
    expect(ws.getRow(1).values as unknown[]).toEqual(
      [undefined, "Surveillant", "Heures prévues", "Heures effectuées", "Écart", "% réalisé", "Absences", "Retards"],
    );
    // En-tête + une ligne par surveillant (hors coordinateur) + TOTAL surveillants
    // + ligne de la surveillance volante + TOTAL session.
    const libelles: string[] = [];
    for (let i = 2; i <= ws.rowCount; i++) libelles.push(ws.getRow(i).getCell(1).text);
    expect(ws.rowCount).toBe(1 + (bilan.parSurveillant.length - 1) + 3);
    expect(libelles).toContain("TOTAL surveillants");
    expect(libelles.some((l) => l.startsWith("Surveillance volante ("))).toBe(true);
    expect(libelles).not.toContain("VOLANT Coordinateur");

    const ligneSurv = ws.getRow(2 + libelles.indexOf("TOTAL surveillants"));
    expect(ligneSurv.getCell(2).value as number).toBeCloseTo(bilan.prevuesHorsCoordinateurMin / 1440, 6);
    expect(ligneSurv.getCell(2).font?.bold).toBe(true);

    const ligneSession = ws.getRow(ws.rowCount);
    expect(ligneSession.getCell(1).text).toBe("TOTAL session (volant compris)");
    expect(ligneSession.getCell(2).value as number).toBeCloseTo(bilan.prevuesMin / 1440, 6);
    expect(ligneSession.getCell(3).value as number).toBeCloseTo(bilan.effectueesMin / 1440, 6);
    expect(ligneSession.getCell(2).font?.bold).toBe(true);
  });

  it("a une ligne par épreuve de la version de référence, par semaine", () => {
    const feuillesSemaine = wb.worksheets.slice(1);
    const totalLignes = feuillesSemaine.reduce((n, ws) => n + ws.rowCount - 1, 0);
    expect(totalLignes).toBe(dossier.reference!.epreuves.length);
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

  it("fige les volets sur la ligne d'en-tête (A2) pour chaque feuille", () => {
    for (const ws of wb.worksheets) {
      const vue = ws.views[0] as ExcelJS.WorksheetViewFrozen;
      expect(vue.ySplit).toBe(1);
      expect(vue.topLeftCell).toBe("A2");
    }
  });
});

describe("classeurHeures", () => {
  const wb = classeurHeures(dossier);
  const ws = wb.worksheets[0]!;

  it("a autant de colonnes « Effectuées » que de semaines", () => {
    const entetes = (ws.getRow(1).values as unknown[]).filter((v): v is string => typeof v === "string");
    const colonnesSemaine = entetes.filter((e) => e.startsWith("Effectuées "));
    expect(colonnesSemaine).toHaveLength(nbSemaines);
  });

  it("vaut la somme des semaines pour le total, et stocke les durées en minutes/1440", () => {
    const entetes = ws.getRow(1).values as unknown[];
    const colTotal = entetes.indexOf("Total effectuées");
    const colPrevu = entetes.indexOf("Heures prévues");
    const premiereSemaine = colPrevu + 1;
    const derniereColonneSemaine = colTotal - 1;

    for (let i = 2; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
      let somme = 0;
      for (let c = premiereSemaine; c <= derniereColonneSemaine; c++) somme += (row.getCell(c).value as number) ?? 0;
      expect(somme).toBeCloseTo(row.getCell(colTotal).value as number, 9);
    }

    // Les heures prévues sont bien stockées en fraction de jour (minutes / 1440), pas en texte.
    expect(typeof ws.getRow(2).getCell(colPrevu).value).toBe("number");
  });

  it("place le coordinateur hors du total surveillants, puis volant et total session", () => {
    const libelles = [];
    for (let i = 2; i <= ws.rowCount; i++) libelles.push(ws.getRow(i).getCell(1).text);
    expect(libelles).toContain("TOTAL surveillants");
    expect(libelles[libelles.length - 2]!.startsWith("Surveillance volante (")).toBe(true);
    expect(libelles[libelles.length - 1]).toBe("TOTAL session (volant compris)");
    const bilan = calculerHeures(dossier.reference!.epreuves, dossier.presences, dossier.volantReference, dossier.session.coordinateurId);
    const entetes = ws.getRow(1).values as unknown[];
    const colTotal = entetes.indexOf("Total effectuées");
    expect(ws.getRow(ws.rowCount).getCell(colTotal).value as number).toBeCloseTo(bilan.effectueesMin / 1440, 6);
    // Le coordinateur (900, « VOLANT Coordinateur ») n'apparaît pas comme ligne surveillant normale.
    expect(libelles).not.toContain("VOLANT Coordinateur");
  });

  it("fige les volets sur la ligne d'en-tête (A2)", () => {
    const vue = ws.views[0] as ExcelJS.WorksheetViewFrozen;
    expect(vue.ySplit).toBe(1);
    expect(vue.topLeftCell).toBe("A2");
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
