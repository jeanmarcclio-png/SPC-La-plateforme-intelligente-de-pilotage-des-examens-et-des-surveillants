// Session de démonstration FICTIVE (aucune donnée réelle) — affichée quand
// Supabase n'est pas configuré ou que la migration §31 n'est pas appliquée.

import { cleEpreuve } from "./temps";
import type { DossierTerrain } from "./donnees";
import type { Epreuve, EvenementTerrain, Personne, Presence, SessionTerrain, VersionPlanning } from "./types";

const SESSION: SessionTerrain = {
  id: "demo",
  client: "Campus Démo",
  site: "Campus Démo – bâtiment A",
  adresse: "1 avenue de l'Exemple, 51100 Reims",
  dateDebut: "2026-12-14",
  dateFin: "2026-12-22",
  coordinateurId: 900,
  statut: "en_cours",
};

const PERSONNES: Personne[] = [
  { id: 900, nom: "VOLANT Coordinateur", telephone: "06 00 00 00 00", email: "coordination@exemple.fr" },
  { id: 901, nom: "ARNAUD Claire", telephone: "06 00 00 00 01", email: "claire.arnaud@exemple.fr" },
  { id: 902, nom: "BERNARD Lucas", telephone: "06 00 00 00 02", email: "lucas.bernard@exemple.fr" },
  { id: 903, nom: "COLIN Sarah", telephone: "06 00 00 00 03", email: "sarah.colin@exemple.fr" },
  { id: 904, nom: "DUMAS Karim", telephone: "06 00 00 00 04" },
  { id: 905, nom: "ETIENNE Maëlle", email: "maelle.etienne@exemple.fr" },
  { id: 906, nom: "FABRE Tom", telephone: "06 00 00 00 06", email: "tom.fabre@exemple.fr" },
];

function e(jour: string, debut: string, fin: string, salle: string, formation: string, etudiants: string, nb: number, postes: Epreuve["postes"], infos?: string, noteInterne?: string): Epreuve {
  return { cle: cleEpreuve(jour, debut, salle), jour, debut, fin, salle, formation, etudiants, nbSurveillants: nb, postes, infos, noteInterne };
}

const J1 = "2026-12-14";
const J2 = "2026-12-15";
// Semaine suivante (toujours fictive) : sert à vérifier les exports multi-semaines.
const J3 = "2026-12-21";
const J4 = "2026-12-22";

const V1: Epreuve[] = [
  e(J1, "08:30", "12:15", "A04", "L1 Droit", "42", 2, [{ rang: 1, surveillantId: 901, nature: "titulaire" }, { rang: 2, surveillantId: 902, nature: "titulaire" }]),
  e(J1, "08:30", "11:15", "A15", "L3 Droit", "16", 1, [{ rang: 1, surveillantId: 903, nature: "titulaire" }], undefined, "Relais à 10h15 – heures comptées sur la ligne A04"),
  e(J1, "08:30", "13:15", "E32", "Tiers-temps", "9", 1, [{ rang: 1, surveillantId: 904, nature: "titulaire" }], "Tiers-temps : 08h30-13h15"),
  e(J1, "13:30", "16:15", "E31", "L1 ScPo", "24", 1, [{ rang: 1, surveillantId: 901, nature: "titulaire" }]),
  e(J1, "13:30", "17:15", "B25", "L1 ScPo", "1", 1, [{ rang: 1, nature: "a_pourvoir", libelle: "À POURVOIR" }], "TT + secrétaire", "Poste à pourvoir : contact lancé auprès de FABRE Tom, confirmation attendue avant le 12/12"),
  e(J2, "08:30", "12:15", "A04", "L1 Droit", "42", 2, [{ rang: 1, surveillantId: 905, nature: "titulaire" }, { rang: 2, surveillantId: 906, nature: "titulaire" }]),
  e(J2, "08:30", "11:15", "A21", "L3 Droit", "15", 1, [{ rang: 1, surveillantId: 902, nature: "titulaire" }]),
  e(J3, "08:30", "11:30", "A04", "L2 Droit", "30", 1, [{ rang: 1, surveillantId: 903, nature: "titulaire" }]),
  e(J4, "08:30", "12:15", "A15", "L1 Droit", "20", 1, [{ rang: 1, surveillantId: 904, nature: "titulaire" }]),
];

const V2: Epreuve[] = V1.map((x) => ({ ...x, postes: x.postes.map((p) => ({ ...p })) }));
// Version provisoire : poste à pourvoir couvert, épreuve prolongée d'1h, renfort du volant.
V2[4].postes = [{ rang: 1, surveillantId: 906, nature: "titulaire", modifie: true }];
V2[5] = { ...V2[5], fin: "13:15", infos: "Épreuve prolongée d'1h", postes: [...V2[5].postes] };
V2[1].postes = [...V2[1].postes, { rang: 2, surveillantId: 900, nature: "renfort", modifie: true }];

const VERSION_1: VersionPlanning = { id: "demo-v1", code: "V1", statut: "validee", epreuves: V1, createdAt: "2026-12-10T09:00:00Z", valideeLe: "2026-12-10T10:00:00Z", sourceFichier: "planning-demo.xlsx" };
const VERSION_2: VersionPlanning = { id: "demo-v2", code: "V2", statut: "provisoire", baseVersionId: "demo-v1", epreuves: V2, createdAt: "2026-12-14T07:30:00Z", note: "Couverture B25 + prolongation A04 du 15/12" };

export function demoSessions(): (SessionTerrain & { reference?: string })[] {
  return [{ ...SESSION, reference: "V1" }];
}

/**
 * Présences fictives : quelques cas particuliers (remplacement, retard), puis
 * « présent » pour tous les autres postes pourvus de la première semaine, déjà
 * écoulée dans le scénario de démo. La seconde semaine reste à pointer.
 */
function presencesDemo(): Presence[] {
  const particulieres: Presence[] = [
    { cleEpreuve: V1[1].cle, rang: 1, statut: "remplace", remplaceParId: 906, dureeReelleMin: 120, observation: "Absente (transport) – remplacée à 9h15, volant de 8h30 à 9h15" },
    { cleEpreuve: V1[2].cle, rang: 1, statut: "retard", observation: "Arrivé à 8h45" },
  ];
  const dejaSaisies = new Set(particulieres.map((p) => `${p.cleEpreuve}#${p.rang}`));
  const presents: Presence[] = V1.filter((e) => e.jour <= J2).flatMap((e) =>
    e.postes
      .filter((p) => p.surveillantId != null && p.nature !== "renfort" && !dejaSaisies.has(`${e.cle}#${p.rang}`))
      .map((p) => ({ cleEpreuve: e.cle, rang: p.rang, statut: "present" as const })),
  );
  return [...particulieres, ...presents];
}

/**
 * Journal d'événements fictif, cohérent avec presencesDemo() : une absence
 * couverte par un remplacement, un retard, une prolongation, un candidat
 * absent et un incident visible client.
 */
function evenementsDemo(): EvenementTerrain[] {
  return [
    {
      id: 1, jour: J1, cleEpreuve: V1[1]!.cle, type: "absence", surveillantId: 903, remplacantId: 906,
      description: "Absente (transport) – volant de 8h30 à 9h15, puis remplacée par FABRE Tom.", visibleClient: false,
      createdAt: "2026-12-14T09:20:00Z",
    },
    {
      id: 2, jour: J1, cleEpreuve: V1[2]!.cle, type: "retard", surveillantId: 904,
      description: "Arrivé à 8h45 (15 min de retard).", visibleClient: false, createdAt: "2026-12-14T08:50:00Z",
    },
    {
      id: 3, jour: J2, cleEpreuve: V1[5]!.cle, type: "prolongation", debut: "12:15", fin: "13:15",
      description: "Épreuve prolongée d'1h à la demande de l'établissement.", visibleClient: true, createdAt: "2026-12-15T11:00:00Z",
    },
    {
      id: 4, jour: J1, cleEpreuve: V1[0]!.cle, type: "candidat_absent",
      description: "1 candidate absente (L1 Droit, A04).", visibleClient: false, createdAt: "2026-12-14T09:00:00Z",
    },
    {
      id: 5, jour: J1, cleEpreuve: V1[1]!.cle, type: "incident",
      description: "Coupure de courant d'environ 5 minutes en A15, sans impact sur l'épreuve.", visibleClient: true,
      createdAt: "2026-12-14T10:05:00Z",
    },
  ];
}

export function demoDossier(versionId?: string): DossierTerrain {
  const courante = versionId === "demo-v1" ? VERSION_1 : VERSION_2;
  const volant = [
    { jour: J1, debut: "08:30", fin: "13:15", surveillantId: 900 },
    { jour: J1, debut: "13:15", fin: "17:15", surveillantId: 900 },
    { jour: J2, debut: "08:30", fin: "13:15", surveillantId: 900 },
    { jour: J3, debut: "08:30", fin: "11:30", surveillantId: 900 },
  ];
  return {
    demo: true,
    session: SESSION,
    versions: [VERSION_1, VERSION_2].map((v) => ({ id: v.id, code: v.code, statut: v.statut, baseVersionId: v.baseVersionId, createdAt: v.createdAt, valideeLe: v.valideeLe, note: v.note, sourceFichier: v.sourceFichier })),
    reference: VERSION_1,
    courante,
    base: courante.id === "demo-v2" ? VERSION_1 : undefined,
    volant,
    volantReference: volant,
    presences: presencesDemo(),
    equipe: [
      { surveillantId: 905, nouveau: true, covoiturage: "Covoit. 1", indisponibilites: ["2026-12-16"] },
      { surveillantId: 906, nouveau: true, covoiturage: "Covoit. 1", indisponibilites: [] },
    ],
    exceptions: [],
    messages: [],
    evenements: evenementsDemo(),
    personnes: PERSONNES,
  };
}
