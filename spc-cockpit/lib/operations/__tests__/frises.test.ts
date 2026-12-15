import { describe, it, expect } from "vitest";
import { construireFrises, joursOuvresSemaine } from "../frises";
import type { Affectation, Mission } from "../types";

const mission = { id: 1, client: "Client", statut: "En cours", nbSurveillants: 2, nbSalles: 2, dateMission: "2026-12-14" } as unknown as Mission;
const aff = (id: number, matin: [string, string, string][], apm: [string, string, string][] = []): Affectation => ({
  id, missionId: 1, surveillantId: id, statut: "Confirmé", salle: "", presence: "En attente",
  matin: matin.length > 0, apm: apm.length > 0,
  matinCreneaux: matin.map(([debut, fin, salle]) => ({ debut, fin, salle })),
  apmCreneaux: apm.map(([debut, fin, salle]) => ({ debut, fin, salle })),
});

describe("frises — jour / semaine / vue salle", () => {
  it("donne les jours ouvrés de la semaine", () => {
    expect(joursOuvresSemaine("2026-12-16")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
  });

  it("construit la semaine (jours sans épreuve vides) et la vue par salle du jour", () => {
    const j15 = [aff(1, [["08:30", "11:15", "A04"]], [["13:30", "16:15", "A04"]]), aff(2, [["08:30", "12:15", "B12"]])];
    const journees = new Map([
      ["2026-12-15", { missions: [mission], affectations: j15, connu: true }],
      ["2026-12-16", { missions: [mission], affectations: [aff(1, [["09:30", "12:15", "E31"]])], connu: true }],
    ]);
    const f = construireFrises({
      aujourdhui: "2026-12-15", journees, salles: [], now: new Date("2026-12-15T09:00:00Z"),
      surveillants: [{ id: 1, nom: "MARTIN Alice" }, { id: 2, nom: "DUPONT Paul" }] as never,
    });
    expect(f.jour?.matin).toMatchObject({ debut: "08:30", fin: "12:15", salles: 2 });
    expect(f.semaine.map((s) => s.label)).toEqual(["lun. 14/12", "mar. 15/12", "mer. 16/12", "jeu. 17/12", "ven. 18/12"]);
    expect(f.semaine[0].timeline).toBeNull();
    expect(f.semaine[2].timeline?.matin?.salles).toBe(1);
    expect(f.semaine[2].timeline?.nowPct).toBeNull(); // « maintenant » seulement sur aujourd'hui
    expect(f.salles.map((s) => s.salle)).toEqual(["A04", "B12"]);
    expect(f.salles[0].creneaux.map((c) => c.periode)).toEqual(["matin", "apm"]);
  });
});
