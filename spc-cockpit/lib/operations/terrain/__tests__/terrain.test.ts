// Cas de référence tirés d'une vraie session (décembre 2026), noms anonymisés.
import { describe, it, expect } from "vitest";
import {
  parseHeure, normaliserHeure, dureeMin, formatDuree, dateCourte, cleEpreuve,
  trouverPersonne, lireLibelle, prenom,
  calculerHeures, posteCompte,
  controlerVersion,
  diffVersions, cellulesModifiees, postesPourvusModifies, codeSuivant, clonerEpreuves,
  lirePlanningClient, resoudreNoms, lireDate,
  smsConvocation, smsModification, compteRendu, creneauxDe, clauseIndicative, affectationsDuJour, affectationsDeSession,
} from "..";
import type { Epreuve, Personne, Presence, CreneauVolant } from "..";
import { construireVueSession } from "../../planification-vue";

const COORD = 99;
const annuaire: Personne[] = [
  { id: 1, nom: "MARTIN Alice" },
  { id: 2, nom: "DURAND Hélène" },
  { id: 3, nom: "PETIT Noé" },
  { id: 4, nom: "ROUX Grâce" },
  { id: COORD, nom: "COORD Jean-Marc" },
];
const nomDe = (id: number) => annuaire.find((p) => p.id === id)?.nom ?? `#${id}`;

function ep(jour: string, debut: string, fin: string, salle: string, postes: Epreuve["postes"], extra: Partial<Epreuve> = {}): Epreuve {
  return { cle: cleEpreuve(jour, debut, salle), jour, debut, fin, salle, postes, ...extra };
}

describe("temps", () => {
  it("lit toutes les écritures d'heure des plannings clients", () => {
    expect(parseHeure("8h30")).toBe(510);
    expect(parseHeure("08H30")).toBe(510);
    expect(parseHeure("12H15")).toBe(735);
    expect(parseHeure("9h")).toBe(540);
    expect(parseHeure("08:30")).toBe(510);
    expect(parseHeure("midi")).toBeNull();
    expect(normaliserHeure(" 8h30 ")).toBe("08:30");
  });
  it("calcule et formate les durées", () => {
    expect(dureeMin("08:30", "12:15")).toBe(225);
    expect(dureeMin("12:15", "08:30")).toBe(0);
    expect(formatDuree(225)).toBe("3h45");
    expect(dateCourte("2026-12-09")).toBe("mer. 09/12");
  });
});

describe("noms", () => {
  it("rapproche un nom quel que soit l'ordre, la casse et les accents", () => {
    expect(trouverPersonne("Grace ROUX", annuaire)?.id).toBe(4);
    expect(trouverPersonne("durand helene", annuaire)?.id).toBe(2);
    expect(trouverPersonne("Inconnu Total", annuaire)).toBeUndefined();
  });
  it("utilise un alias explicite (nom d'usage différent)", () => {
    expect(trouverPersonne("PETIT Noah", annuaire, { "petit noah": 3 })?.id).toBe(3);
  });
  it("lit les libellés de poste", () => {
    const alias = ["jmc", "jm coord"];
    expect(lireLibelle("JMC en renfort", alias)).toEqual({ nature: "renfort", nom: "JMC", coordinateur: true });
    expect(lireLibelle("Renfort JMC", alias)?.coordinateur).toBe(true);
    expect(lireLibelle("JMC en remplacement", alias)?.nature).toBe("remplacement");
    expect(lireLibelle("À POURVOIR")?.nature).toBe("a_pourvoir");
    expect(lireLibelle("Secrétaire pour lecture et reformulation consignes")?.nature).toBe("secretariat");
    expect(lireLibelle("MARTIN Alice")?.nature).toBe("titulaire");
    expect(lireLibelle("—")).toBeNull();
    expect(prenom("DURAND Hélène")).toBe("Hélène");
  });
});

describe("heures", () => {
  const J = "2026-12-09";
  const epreuves: Epreuve[] = [
    ep(J, "08:30", "12:15", "A04", [
      { rang: 1, surveillantId: 1, nature: "titulaire" },
      { rang: 2, surveillantId: COORD, nature: "renfort" },
    ]),
    ep(J, "08:30", "11:15", "A15", [{ rang: 1, surveillantId: 2, nature: "titulaire" }]),
    ep(J, "08:30", "10:15", "A25", [
      { rang: 1, surveillantId: 3, nature: "titulaire" },
      { rang: 2, surveillantId: COORD, nature: "remplacement" },
    ]),
    ep(J, "12:30", "18:20", "B22", [{ rang: 1, surveillantId: COORD, nature: "titulaire" }]),
    ep("2026-12-10", "08:30", "12:15", "A16", [{ rang: 1, surveillantId: 4, nature: "titulaire" }]),
  ];
  const volant: CreneauVolant[] = [
    { jour: J, debut: "08:30", fin: "12:30", surveillantId: COORD },
    { jour: "2026-12-10", debut: "08:30", fin: "13:15", surveillantId: COORD },
  ];

  it("ne compte ni les renforts ni les remplacements du coordinateur", () => {
    expect(posteCompte({ rang: 2, surveillantId: COORD, nature: "renfort" }, COORD)).toBe(false);
    expect(posteCompte({ rang: 2, surveillantId: COORD, nature: "remplacement" }, COORD)).toBe(false);
    expect(posteCompte({ rang: 2, surveillantId: 3, nature: "remplacement" }, COORD)).toBe(true);
    expect(posteCompte({ rang: 1, surveillantId: COORD, nature: "titulaire" }, COORD)).toBe(true);
  });

  it("calcule prévu / effectué avec absence remplacée et durée réelle", () => {
    const presences: Presence[] = [
      { cleEpreuve: epreuves[0].cle, rang: 1, statut: "present" },
      // Absente : salle reprise par une autre surveillante pendant 2h45.
      { cleEpreuve: epreuves[1].cle, rang: 1, statut: "remplace", remplaceParId: 4, dureeReelleMin: 165 },
      { cleEpreuve: epreuves[2].cle, rang: 1, statut: "retard", dureeReelleMin: 90 },
      { cleEpreuve: epreuves[3].cle, rang: 1, statut: "present" },
    ];
    const b = calculerHeures(epreuves, presences, volant, COORD);
    const de = (id: number) => b.parSurveillant.find((x) => x.surveillantId === id)!;
    expect(de(1).prevuesMin).toBe(225);
    expect(de(1).effectueesMin).toBe(225);
    expect(de(2).effectueesMin).toBe(0);
    expect(de(2).absences).toBe(1);
    // Règle 7 : le créneau remplacé est retiré des heures prévues du titulaire.
    expect(de(2).prevuesMin).toBe(0);
    expect(de(4).effectueesMin).toBe(165);
    expect(de(4).remplacementsAssures).toBe(1);
    expect(de(3).effectueesMin).toBe(90);
    expect(de(3).retards).toBe(1);
    // Coordinateur : B22 (5h50) + volant 4h00 le 09 + 4h45 le 10 ; effectué = 09 seulement (jour émargé).
    expect(de(COORD).prevuesMin).toBe(350 + 240 + 285);
    expect(de(COORD).effectueesMin).toBe(350 + 240);
    expect(b.prevuesHorsCoordinateurMin).toBe(225 + 0 + 105 + 225);
  });

  it("compte l'horaire réel du poste en cas de relais (pas d'heures prévues en double)", () => {
    const relais = [
      ep(J, "08:30", "11:15", "B23", [{ rang: 1, surveillantId: 5, nature: "titulaire" }]),
      ep(J, "08:30", "12:15", "A04", [
        { rang: 1, surveillantId: 1, nature: "titulaire" },
        { rang: 2, surveillantId: 5, nature: "titulaire", debut: "11:15", fin: "12:15" },
      ]),
    ];
    const presences: Presence[] = [
      { cleEpreuve: relais[0].cle, rang: 1, statut: "present" },
      { cleEpreuve: relais[1].cle, rang: 1, statut: "present" },
      { cleEpreuve: relais[1].cle, rang: 2, statut: "present" },
    ];
    const b = calculerHeures(relais, presences, [], COORD);
    const d5 = b.parSurveillant.find((x) => x.surveillantId === 5)!;
    expect(d5.prevuesMin).toBe(165 + 60);
    expect(d5.effectueesMin).toBe(165 + 60);
    expect(b.parSurveillant.find((x) => x.surveillantId === 1)!.prevuesMin).toBe(225);
  });
});

describe("contrôles avant validation", () => {
  const J = "2026-12-07";
  it("bloque une pause de 15 min entre deux créneaux, sauf exception accordée", () => {
    const eps = [
      ep(J, "08:30", "12:15", "E22", [{ rang: 1, surveillantId: 1, nature: "titulaire" }]),
      ep(J, "12:30", "17:15", "E31", [{ rang: 1, surveillantId: 1, nature: "titulaire" }]),
    ];
    const a = controlerVersion(eps, { nomDe });
    expect(a.map((x) => x.code)).toContain("pause_insuffisante");
    expect(a.find((x) => x.code === "pause_insuffisante")?.niveau).toBe("bloquant");
    const b = controlerVersion(eps, { nomDe, exceptions: [{ surveillantId: 1, jour: J }] });
    expect(b.map((x) => x.code)).not.toContain("pause_insuffisante");
  });
  it("détecte chevauchement, poste à pourvoir et besoin non couvert", () => {
    const eps = [
      ep(J, "08:30", "12:15", "A04", [{ rang: 1, surveillantId: 1, nature: "titulaire" }, { rang: 2, nature: "a_pourvoir" }], { nbSurveillants: 2 }),
      ep(J, "09:30", "12:15", "E21", [{ rang: 1, surveillantId: 1, nature: "titulaire" }]),
    ];
    const codes = controlerVersion(eps, { nomDe }).map((x) => x.code);
    expect(codes).toEqual(expect.arrayContaining(["chevauchement", "a_pourvoir", "besoin_non_couvert"]));
  });
  it("ignore le coordinateur qui jongle entre deux salles", () => {
    const eps = [
      ep(J, "08:30", "12:15", "A04", [{ rang: 2, surveillantId: COORD, nature: "renfort" }]),
      ep(J, "08:30", "12:15", "A25", [{ rang: 2, surveillantId: COORD, nature: "renfort" }]),
    ];
    expect(controlerVersion(eps, { coordinateurId: COORD }).filter((a) => a.code === "chevauchement")).toHaveLength(0);
  });
  it("contrôle indisponibilités et covoiturages", () => {
    const eps = [
      ep(J, "08:30", "12:15", "A04", [{ rang: 1, surveillantId: 1, nature: "titulaire" }, { rang: 2, surveillantId: 2, nature: "titulaire" }]),
      ep("2026-12-08", "08:30", "12:15", "A04", [{ rang: 1, surveillantId: 1, nature: "titulaire" }]),
    ];
    const codes = controlerVersion(eps, {
      nomDe,
      equipe: [
        { surveillantId: 1, nouveau: false, covoiturage: "A", indisponibilites: ["2026-12-08"] },
        { surveillantId: 2, nouveau: true, covoiturage: "A", indisponibilites: [] },
      ],
    }).map((x) => x.code);
    expect(codes).toEqual(expect.arrayContaining(["indisponible", "covoiturage_salle", "covoiturage_jours"]));
  });
});

describe("versions", () => {
  const J = "2026-12-09";
  const base = [
    ep(J, "08:30", "11:15", "A04", [{ rang: 1, surveillantId: 1, nature: "titulaire" }]),
    ep(J, "08:30", "11:15", "A15", [{ rang: 1, surveillantId: 2, nature: "titulaire" }]),
  ];
  const nouvelle = [
    ep(J, "08:30", "12:15", "A04", [{ rang: 1, surveillantId: 1, nature: "titulaire" }, { rang: 2, surveillantId: COORD, nature: "renfort" }]),
    ep(J, "08:30", "11:15", "A15", [{ rang: 1, surveillantId: 3, nature: "titulaire" }]),
  ];
  it("liste les cellules modifiées (surlignage jaune)", () => {
    const d = diffVersions(base, nouvelle, nomDe);
    expect(d.map((c) => c.champ)).toEqual(["fin", "poste2", "poste1"]);
    const s = cellulesModifiees(d);
    expect(s.has(`${base[0].cle}|fin`)).toBe(true);
  });
  it("signale toute modification d'un poste déjà pourvu", () => {
    const a = postesPourvusModifies(base, nouvelle, nomDe);
    expect(a).toHaveLength(2); // A04 : horaire ; A15 : titulaire changé
    expect(a[1].message).toContain("DURAND Hélène");
  });
  it("numérote la version suivante", () => {
    expect(codeSuivant("V17_V3")).toBe("V17_V4");
    expect(codeSuivant("V16_V1 PROVISOIRE")).toBe("V16_V2");
    expect(codeSuivant("V4", ["V5"])).toBe("V6");
  });
  it("ignore un changement de note interne SPC (jamais montrée au client, jamais surlignée)", () => {
    const avecNote = [{ ...base[0], noteInterne: "Relais à 10h15" }, base[1]];
    const sansChangementVisible = [{ ...base[0], noteInterne: "Autre note interne" }, base[1]];
    const d = diffVersions(avecNote, sansChangementVisible, nomDe);
    expect(d).toHaveLength(0);
    expect(postesPourvusModifies(avecNote, sansChangementVisible, nomDe)).toHaveLength(0);
  });
  it("conserve la note interne d'une épreuve lors du clonage (nouvelle version provisoire)", () => {
    const avecNote = [{ ...base[0], noteInterne: "Relais à 10h15 – heures comptées sur A04" }];
    const clone = clonerEpreuves(avecNote);
    expect(clone[0].noteInterne).toBe("Relais à 10h15 – heures comptées sur A04");
    expect(clone[0].postes.every((p) => p.modifie === false)).toBe(true);
  });
});

describe("import d'un planning client", () => {
  const entete = ["Jour", "Date", "Début Surveillance", "Fin surveillance", "Licence", "Salles", "Nbre d'étudiants", "Nbre de surveillants", "Surveillant 1", "Surveillant 2", "Informations"];
  const feuilles = [
    { nom: "Ancienne", masquee: true, lignes: [entete, ["Lundi", "07/12", "8h30", "9h30", "X", "Z99", 1, 1, "MARTIN Alice"]] },
    {
      nom: "Examens 07 au 11",
      lignes: [
        entete,
        ["Mercredi", new Date(2026, 11, 9), "08h30", "12h15", "L1 Droit", "A04", 42, 2, "MARTIN Alice", "JMC en renfort", "prolongée d'1h"],
        ["Mercredi", new Date(2026, 11, 9), "08H30", "11h15", "L3 Droit", "A15", 16, 1, "Hélène DURAND", ""],
        ["Mercredi", new Date(2026, 11, 9), "08h30", "12h10", "L1 ESPS", "E22", 1, null, "Secrétaire pour lecture", ""],
        ["Surveillant volant - 8h30 à 13h15", null, null, null, null, null, null, 1, "COORD Jean-Marc"],
        [],
        ["Mercredi ", "09/02", "12h30", "17h15", "TT", "E32", 2, 1, "Inconnu Total", "À POURVOIR"],
      ],
    },
  ];
  const lu = lirePlanningClient(feuilles, { dateDebut: "2026-12-07", dateFin: "2026-12-18", aliasCoordinateur: ["jmc"] });

  it("ignore les feuilles masquées et les en-têtes", () => {
    expect(lu.epreuves).toHaveLength(4);
    expect(lu.epreuves.some((e) => e.salle === "Z99")).toBe(false);
  });
  it("corrige une date erronée d'après le jour de la semaine", () => {
    const e32 = lu.epreuves.find((e) => e.salle === "E32")!;
    expect(e32.jour).toBe("2026-12-09");
    expect(lu.anomalies.some((a) => a.message.startsWith("Date corrigée"))).toBe(true);
  });
  it("lit les créneaux volant, renforts et postes à pourvoir", () => {
    expect(lu.volant).toEqual([expect.objectContaining({ jour: "2026-12-09", debut: "08:30", fin: "13:15" })]);
    const a04 = lu.epreuves.find((e) => e.salle === "A04")!;
    expect(a04.postes[1]).toMatchObject({ nature: "renfort", coordinateur: true });
    expect(lu.epreuves.find((e) => e.salle === "E22")!.postes[0].nature).toBe("secretariat");
  });
  it("rapproche les noms et signale les inconnus", () => {
    const r = resoudreNoms(lu, annuaire, { coordinateurId: COORD });
    expect(r.inconnus).toEqual(["Inconnu Total"]);
    const a15 = r.epreuves.find((e) => e.salle === "A15")!;
    expect(a15.postes[0].surveillantId).toBe(2);
    expect(r.epreuves.find((e) => e.salle === "A04")!.postes[1].surveillantId).toBe(COORD);
    expect(r.volant[0].surveillantId).toBe(COORD);
  });
  it("lit les dates Excel (numéro de série) et texte", () => {
    expect(lireDate(46365, 2026)).toBe("2026-12-09");
    expect(lireDate("9/12/2026", 2026)).toBe("2026-12-09");
  });
});

describe("messages", () => {
  const ctx = { session: { client: "Campus Test", adresse: "1 rue de l'Exemple" }, signataire: "Jean-Marc – SPC" };
  const eps = [
    ep("2026-12-14", "08:30", "12:15", "A04", [{ rang: 1, surveillantId: 1, nature: "titulaire" }]),
    ep("2026-12-14", "13:30", "15:30", "B12", [{ rang: 1, surveillantId: 1, nature: "titulaire" }, { rang: 2, surveillantId: 2, nature: "titulaire" }]),
  ];
  it("rédige une convocation avec total, lieu et clause indicative", () => {
    const sms = smsConvocation("MARTIN Alice", creneauxDe(eps, 1), ctx);
    expect(sms).toContain("Bonjour Alice,");
    expect(sms).toContain("- lun. 14/12 : 8h30-12h15 – salle A04");
    expect(sms).toContain("Soit 5h45 au total.");
    expect(sms).toContain("Campus Test (1 rue de l'Exemple)");
    expect(sms).toContain(clauseIndicative("Campus Test"));
    expect(sms.endsWith("Jean-Marc – SPC")).toBe(true);
  });
  it("ne génère un SMS de modification que s'il y a un changement", () => {
    const avant = creneauxDe(eps, 1);
    expect(smsModification("MARTIN Alice", avant, avant, ctx)).toBeNull();
    const apres = creneauxDe([eps[0]], 1);
    expect(smsModification("MARTIN Alice", avant, apres, ctx)).toContain("Annulé / remplacé");
  });
  it("rédige le compte rendu du soir pour SPC avec absences et heures", () => {
    const presences: Presence[] = [
      { cleEpreuve: eps[0].cle, rang: 1, statut: "present" },
      { cleEpreuve: eps[1].cle, rang: 1, statut: "present" },
      { cleEpreuve: eps[1].cle, rang: 2, statut: "remplace", remplaceParId: COORD },
    ];
    const cr = compteRendu({ periode: "journee", destinataire: "spc", jours: ["2026-12-14"], epreuves: eps, presences, volant: [], coordinateurId: COORD, nomDe, ctx });
    expect(cr.corps.startsWith("Bonsoir à tous,")).toBe(true);
    expect(cr.corps).toContain("DURAND Hélène (B12) – remplacé(e) par le surveillant volant");
    expect(cr.corps).toContain("Toutes les salles ont été couvertes.");
    // Règle 7 : le créneau remplacé (2h00) sort des heures prévues du titulaire.
    expect(cr.corps).toContain("Heures surveillants (hors volant) : 5h45 effectuées sur 5h45 prévues.");
    const client = compteRendu({ periode: "journee", destinataire: "client", jours: ["2026-12-14"], epreuves: eps, presences, volant: [], coordinateurId: COORD, nomDe, ctx });
    expect(client.corps).not.toContain("Heures surveillants");
  });
});

describe("pont vers le Dashboard / Cockpit", () => {
  const J = "2026-12-14";
  const eps = [
    ep(J, "08:30", "12:15", "A04", [{ rang: 1, surveillantId: 1, nature: "titulaire" }, { rang: 2, surveillantId: COORD, nature: "renfort" }]),
    ep(J, "08:30", "11:15", "A15", [{ rang: 1, surveillantId: 2, nature: "titulaire" }]),
    ep(J, "12:30", "16:15", "E31", [{ rang: 1, surveillantId: 1, nature: "titulaire" }, { rang: 2, nature: "a_pourvoir" }]),
    ep("2026-12-15", "08:30", "12:15", "A04", [{ rang: 1, surveillantId: 3, nature: "titulaire" }]),
  ];
  const volant = [{ jour: J, debut: "07:30", fin: "13:20", surveillantId: COORD }, { jour: J, debut: "13:20", fin: "17:15", surveillantId: COORD }];

  it("agrège la journée par personne (créneaux, salles, présence) sans les renforts", () => {
    const r = affectationsDuJour({
      missionId: 23, jour: J, epreuves: eps, volant, coordinateurId: COORD,
      presences: [{ cleEpreuve: eps[0].cle, rang: 1, statut: "present" }, { cleEpreuve: eps[1].cle, rang: 1, statut: "absent" }],
    });
    expect(r.requis).toBe(4); // 2 surveillants + volant + 1 poste à pourvoir
    expect(r.salles).toBe(3);
    const a1 = r.affectations.find((a) => a.surveillantId === 1)!;
    expect(a1).toMatchObject({ salle: "A04, E31", matin: true, apm: true, matinDebut: "08:30", apmFin: "16:15", presence: "En attente", missionId: 23 });
    expect(r.affectations.find((a) => a.surveillantId === 2)!.presence).toBe("Absent");
    const v = r.affectations.find((a) => a.surveillantId === COORD)!;
    expect(v).toMatchObject({ roleMission: "Surveillant volant", salle: "Volant", presence: "Présent", matinDebut: "07:30", apmFin: "17:15" });
    expect(r.affectations.some((a) => a.surveillantId === 3)).toBe(false);
    expect(a1.apmCreneaux).toEqual([{ debut: "12:30", fin: "16:15", salle: "E31", presence: "En attente", jour: J }]);
    // Le pointage est porté par chaque créneau : le matin pointé reste « Présent » même si l'après-midi est en attente.
    expect(a1.matinCreneaux?.[0].presence).toBe("Présent");
    expect(v.matinCreneaux?.[0].salle).toBeUndefined();
  });

  it("agrège la session entière par personne pour la vue Missions (salles réunies, créneaux cumulés)", () => {
    const r = affectationsDeSession({ missionId: 23, epreuves: eps, volant, coordinateurId: COORD, presences: [] });
    expect(r.salles).toBe(3); // A04, A15, E31 (le volant n'est pas une salle)
    const a1 = r.affectations.find((a) => a.surveillantId === 1)!;
    expect(a1.salle).toBe("A04, E31");
    expect(r.affectations.find((a) => a.surveillantId === 3)!.salle).toBe("A04"); // jour suivant inclus
    expect(r.personnes).toBe(4); // 1, 2, 3 + volant
  });

  it("utilise l'horaire réel du poste en cas de relais (pas de faux chevauchement)", () => {
    const relais = [
      ep(J, "08:30", "12:15", "A04", [{ rang: 1, surveillantId: 1, nature: "titulaire" }, { rang: 2, surveillantId: 5, nature: "titulaire", debut: "11:15", fin: "12:15" }]),
      ep(J, "08:30", "11:15", "B23", [{ rang: 1, surveillantId: 5, nature: "titulaire" }]),
    ];
    const a5 = affectationsDuJour({ missionId: 23, jour: J, epreuves: relais, volant: [], presences: [] }).affectations.find((a) => a.surveillantId === 5)!;
    expect(a5.matinCreneaux?.map((c) => [c.salle, c.debut, c.fin])).toEqual([["B23", "08:30", "11:15"], ["A04", "11:15", "12:15"]]);
    const lignes = construireVueSession({
      mission: { id: 23, reference: "R", client: "C", type: "Examen", nbSalles: 2, nbSurveillants: 2, montantHT: 0, statut: "Planifiée", dateMission: J },
      missions: [], affectations: [a5], surveillants: [],
    }).lignes;
    expect(lignes[0].alertes.filter((x) => x.code === "chevauchement")).toEqual([]);
  });
});
