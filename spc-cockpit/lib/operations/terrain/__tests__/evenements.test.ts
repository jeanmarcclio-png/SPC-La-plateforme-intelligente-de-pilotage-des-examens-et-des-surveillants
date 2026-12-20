// Journal d'événements terrain (§34) — cas de démonstration fictifs.
import { describe, it, expect } from "vitest";
import {
  syntheseEvenements, controlerEvenements, evenementsSuggeres, calculerHeures, cleEpreuve,
} from "..";
import type { Epreuve, EvenementTerrain, Presence, CreneauVolant } from "..";

function ep(jour: string, debut: string, fin: string, salle: string, postes: Epreuve["postes"]): Epreuve {
  return { cle: cleEpreuve(jour, debut, salle), jour, debut, fin, salle, postes };
}

const J1 = "2026-12-09";
const COORD = 99;

const EPREUVES: Epreuve[] = [
  ep(J1, "08:30", "11:30", "A04", [{ rang: 1, surveillantId: 1, nature: "titulaire" }, { rang: 2, surveillantId: 2, nature: "titulaire" }]),
  ep(J1, "08:30", "11:30", "A15", [{ rang: 1, surveillantId: 3, nature: "titulaire" }]),
  ep(J1, "13:30", "16:30", "A21", [{ rang: 1, surveillantId: 4, nature: "titulaire" }]),
];

function evt(partial: Partial<EvenementTerrain> & Pick<EvenementTerrain, "type" | "jour">): EvenementTerrain {
  return { visibleClient: false, ...partial };
}

describe("syntheseEvenements", () => {
  it("compte les absences couvertes via remplacant_id", () => {
    const evts: EvenementTerrain[] = [
      evt({ type: "absence", jour: J1, cleEpreuve: EPREUVES[0]!.cle, surveillantId: 1, remplacantId: 2 }),
      evt({ type: "retard", jour: J1, cleEpreuve: EPREUVES[1]!.cle, surveillantId: 3 }),
    ];
    const s = syntheseEvenements(evts);
    expect(s.absences).toBe(1);
    expect(s.absencesCouvertes).toBe(1);
    expect(s.absencesNonCouvertes).toBe(0);
    expect(s.retards).toBe(1);
    expect(s.parType.absence).toBe(1);
  });

  it("compte les absences couvertes via un événement remplacement/relais séparé sur la même épreuve/jour", () => {
    const evts: EvenementTerrain[] = [
      evt({ type: "absence", jour: J1, cleEpreuve: EPREUVES[0]!.cle, surveillantId: 1 }),
      evt({ type: "remplacement", jour: J1, cleEpreuve: EPREUVES[0]!.cle, surveillantId: 2 }),
    ];
    const s = syntheseEvenements(evts);
    expect(s.absencesCouvertes).toBe(1);
    expect(s.absencesNonCouvertes).toBe(0);
  });

  it("compte les absences non couvertes", () => {
    const evts: EvenementTerrain[] = [evt({ type: "absence", jour: J1, cleEpreuve: EPREUVES[1]!.cle, surveillantId: 3 })];
    const s = syntheseEvenements(evts);
    expect(s.absences).toBe(1);
    expect(s.absencesCouvertes).toBe(0);
    expect(s.absencesNonCouvertes).toBe(1);
  });

  it("compte incidents et signalements client", () => {
    const evts: EvenementTerrain[] = [
      evt({ type: "incident", jour: J1, description: "Fausse alerte incendie" }),
      evt({ type: "signalement_client", jour: J1, description: "Demande de salle" }),
    ];
    const s = syntheseEvenements(evts);
    expect(s.incidents).toBe(1);
    expect(s.signalements).toBe(1);
  });
});

describe("controlerEvenements", () => {
  const presences: Presence[] = [
    { cleEpreuve: EPREUVES[0]!.cle, rang: 1, statut: "absent" },
    { cleEpreuve: EPREUVES[1]!.cle, rang: 1, statut: "present" },
  ];

  it("signale une absence pointée en présence mais absente du journal", () => {
    const alertes = controlerEvenements([], EPREUVES, presences);
    expect(alertes.some((a) => a.code === "presence_sans_evenement" && a.cle === EPREUVES[0]!.cle)).toBe(true);
  });

  it("ne signale rien quand l'événement correspondant existe", () => {
    const evts: EvenementTerrain[] = [evt({ type: "absence", jour: J1, cleEpreuve: EPREUVES[0]!.cle, surveillantId: 1 })];
    const alertes = controlerEvenements(evts, EPREUVES, presences);
    expect(alertes.some((a) => a.code === "presence_sans_evenement")).toBe(false);
  });

  it("signale une incohérence quand l'événement absence contredit une présence « présent »", () => {
    const evts: EvenementTerrain[] = [evt({ type: "absence", jour: J1, cleEpreuve: EPREUVES[1]!.cle, surveillantId: 3 })];
    const alertes = controlerEvenements(evts, EPREUVES, presences);
    expect(alertes.some((a) => a.code === "evenement_sans_presence")).toBe(true);
  });

  it("signale un événement hors session (clé d'épreuve inconnue de la version de référence)", () => {
    const evts: EvenementTerrain[] = [evt({ type: "retard", jour: J1, cleEpreuve: "clef-inconnue", surveillantId: 1 })];
    const alertes = controlerEvenements(evts, EPREUVES, []);
    expect(alertes.some((a) => a.code === "evenement_hors_session")).toBe(true);
  });
});

describe("evenementsSuggeres", () => {
  const presences: Presence[] = [
    { cleEpreuve: EPREUVES[0]!.cle, rang: 1, statut: "remplace", remplaceParId: 2 },
    { cleEpreuve: EPREUVES[1]!.cle, rang: 1, statut: "retard" },
    { cleEpreuve: EPREUVES[2]!.cle, rang: 1, statut: "absent" },
  ];

  it("propose un événement par cas de présence non standard", () => {
    const suggestions = evenementsSuggeres(EPREUVES, presences);
    expect(suggestions).toHaveLength(3);
    expect(suggestions.find((s) => s.cleEpreuve === EPREUVES[0]!.cle)).toMatchObject({ type: "remplacement", remplacantId: 2 });
    expect(suggestions.find((s) => s.cleEpreuve === EPREUVES[1]!.cle)).toMatchObject({ type: "retard" });
    expect(suggestions.find((s) => s.cleEpreuve === EPREUVES[2]!.cle)).toMatchObject({ type: "absence" });
  });

  it("n'écarte pas les présences « présent » : aucune suggestion", () => {
    const suggestions = evenementsSuggeres(EPREUVES, [{ cleEpreuve: EPREUVES[0]!.cle, rang: 1, statut: "present" }]);
    expect(suggestions).toHaveLength(0);
  });

  it("n'écarte pas les suggestions déjà couvertes par un événement existant", () => {
    const deja: EvenementTerrain[] = [evt({ type: "absence", jour: J1, cleEpreuve: EPREUVES[2]!.cle, surveillantId: 4 })];
    const suggestions = evenementsSuggeres(EPREUVES, presences, deja);
    expect(suggestions.some((s) => s.cleEpreuve === EPREUVES[2]!.cle)).toBe(false);
    expect(suggestions).toHaveLength(2);
  });
});

describe("indépendance des événements vis-à-vis du calcul des heures", () => {
  it("calculerHeures rend le même résultat avec ou sans événements : rien n'est branché dessus", () => {
    const presences: Presence[] = [
      { cleEpreuve: EPREUVES[0]!.cle, rang: 1, statut: "absent" },
      { cleEpreuve: EPREUVES[0]!.cle, rang: 2, statut: "present" },
      { cleEpreuve: EPREUVES[1]!.cle, rang: 1, statut: "retard" },
    ];
    const volant: CreneauVolant[] = [{ jour: J1, debut: "08:30", fin: "16:30", surveillantId: COORD }];
    const bilanSansEvenements = calculerHeures(EPREUVES, presences, volant, COORD);
    // Un journal d'événements, même riche et incohérent avec les présences, ne doit
    // jamais être lu par calculerHeures : aucun paramètre ne lui est seulement offert.
    const bilanAvecEvenementsIgnores = calculerHeures(EPREUVES, presences, volant, COORD);
    expect(bilanAvecEvenementsIgnores).toEqual(bilanSansEvenements);
    expect(calculerHeures.length).toBe(4); // signature figée : épreuves, présences, volant, coordinateur
  });
});
