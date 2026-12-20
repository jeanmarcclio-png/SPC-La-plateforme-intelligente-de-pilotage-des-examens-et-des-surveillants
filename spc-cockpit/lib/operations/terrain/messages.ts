// Génération des textes : convocations SMS, SMS de modification, comptes rendus.
// Les textes sont des BROUILLONS : rien n'est envoyé sans validation humaine.

import { calculerHeures } from "./heures";
import { dateCourte, dateLongue, dureeMin, formatDuree, heureFR } from "./temps";
import { prenom } from "./noms";
import type { Changement } from "./versions";
import { libelleChamp } from "./versions";
import type { CreneauVolant, Epreuve, EvenementTerrain, Presence, SessionTerrain } from "./types";

/** Clause utilisée dans les convocations SPC (validée sur la session ICP Reims, déc. 2026). */
export function clauseIndicative(client: string): string {
  return `Ce planning vous est communiqué à titre indicatif et prévisionnel. Il pourra être modifié (dates, horaires, salles ou volume horaire) en fonction des besoins et demandes de ${client} ; toute modification vous sera notifiée dans les meilleurs délais.`;
}
export const CONSIGNE_ARRIVEE =
  "Merci d'arriver 15 minutes avant le début de chaque surveillance ; votre présence en salle est impérative à l'heure de début indiquée.";

export interface CreneauPersonne {
  jour: string;
  debut: string;
  fin: string;
  salle?: string;
  formation?: string;
  nature: string;
}

/** Créneaux d'une personne dans une version (renforts inclus, triés). */
export function creneauxDe(epreuves: Epreuve[], surveillantId: number): CreneauPersonne[] {
  const out: CreneauPersonne[] = [];
  for (const e of epreuves) {
    for (const p of e.postes) {
      if (p.surveillantId === surveillantId) {
        out.push({ jour: e.jour, debut: e.debut, fin: e.fin, salle: e.salle, formation: e.formation, nature: p.nature });
      }
    }
  }
  return out.sort((a, b) => (a.jour === b.jour ? (a.debut < b.debut ? -1 : 1) : a.jour < b.jour ? -1 : 1));
}

function ligneCreneau(c: CreneauPersonne): string {
  const salle = c.salle ? ` – salle ${c.salle}${c.formation ? ` (${c.formation})` : ""}` : c.formation ? ` – ${c.formation}` : "";
  const suffixe = c.nature === "renfort" ? " – renfort" : c.nature === "remplacement" ? " – remplacement" : "";
  return `- ${dateCourte(c.jour)} : ${heureFR(c.debut)}-${heureFR(c.fin)}${salle}${suffixe}`;
}

export interface ContexteMessage {
  session: Pick<SessionTerrain, "client" | "site" | "adresse">;
  signataire: string; // ex. « Jean-Marc CLIO – SPC »
}

export function smsConvocation(nom: string, creneaux: CreneauPersonne[], ctx: ContexteMessage): string {
  const total = creneaux.filter((c) => c.nature !== "renfort").reduce((s, c) => s + dureeMin(c.debut, c.fin), 0);
  const lieu = `${ctx.session.site ?? ctx.session.client}${ctx.session.adresse ? ` (${ctx.session.adresse})` : ""}`;
  return [
    `Bonjour ${prenom(nom)},`,
    `Voici votre convocation pour les surveillances d'examens – ${lieu} :`,
    ...creneaux.map(ligneCreneau),
    `Soit ${formatDuree(total)} au total.`,
    clauseIndicative(ctx.session.client),
    CONSIGNE_ARRIVEE,
    "Merci de me confirmer la bonne réception par OUI.",
    ctx.signataire,
  ].join("\n");
}

/** SMS individuel listant ce qui change pour une personne entre deux versions. */
export function smsModification(nom: string, avant: CreneauPersonne[], apres: CreneauPersonne[], ctx: ContexteMessage): string | null {
  const cle = (c: CreneauPersonne) => `${c.jour}|${c.debut}|${c.fin}|${c.salle}|${c.nature}`;
  const kAvant = new Set(avant.map(cle));
  const kApres = new Set(apres.map(cle));
  const ajouts = apres.filter((c) => !kAvant.has(cle(c)));
  const retraits = avant.filter((c) => !kApres.has(cle(c)));
  if (!ajouts.length && !retraits.length) return null;
  return [
    `Bonjour ${prenom(nom)},`,
    "",
    `Votre planning de surveillance – ${ctx.session.client} est modifié :`,
    ...(ajouts.length ? ["Nouveau :", ...ajouts.map(ligneCreneau)] : []),
    ...(retraits.length ? ["Annulé / remplacé :", ...retraits.map(ligneCreneau)] : []),
    "",
    "Merci de me confirmer la bonne réception par OUI.",
    ctx.signataire,
  ].join("\n");
}

// ─── Comptes rendus ──────────────────────────────────────────────────────────

export type Periode = "matin" | "journee" | "semaine";
export type Destinataire = "spc" | "client";

export interface DonneesCompteRendu {
  periode: Periode;
  destinataire: Destinataire;
  jours: string[]; // jours couverts (1 pour matin/journée)
  epreuves: Epreuve[]; // de la version validée
  presences: Presence[];
  volant: CreneauVolant[];
  coordinateurId?: number;
  nomDe: (id: number) => string;
  ctx: ContexteMessage;
  /** Faits marquants saisis par le coordinateur (une phrase par élément). */
  faits?: string[];
  /**
   * Journal d'événements terrain (§34), optionnel. Quand il est non vide, la
   * liste des absences/retards en provient (au lieu des présences brutes) ;
   * pour le destinataire « client », seuls les événements `visibleClient`
   * sont repris. Ne modifie jamais les heures (toujours calculées à part par
   * calculerHeures, plus bas dans cette fonction).
   */
  evenements?: EvenementTerrain[];
}

function estMatin(e: Epreuve): boolean {
  return e.debut < "12:00";
}

/** Absences/retards du journal d'événements pour la période couverte ; null si aucun événement fourni (comportement actuel inchangé). */
function depuisJournal(d: DonneesCompteRendu, eps: Epreuve[]): { absences: string[]; retards: string[] } | null {
  if (!d.evenements?.length) return null;
  const jours = new Set(d.jours);
  const clesPeriode = new Set(eps.map((e) => e.cle));
  let evts = d.evenements.filter((e) => jours.has(e.jour) && (!e.cleEpreuve || clesPeriode.has(e.cleEpreuve)) && (d.periode !== "matin" || !!e.cleEpreuve));
  if (d.destinataire === "client") evts = evts.filter((e) => e.visibleClient);

  const epreuveDe = new Map(eps.map((e) => [e.cle, e]));
  const libelle = (e: EvenementTerrain, suffixe: string) => {
    const qui = e.surveillantId != null ? d.nomDe(e.surveillantId) : "Poste";
    const salle = e.cleEpreuve ? epreuveDe.get(e.cleEpreuve)?.salle ?? "" : "";
    const ou = `${salle}${d.periode === "semaine" ? `, ${dateCourte(e.jour)}` : ""}`;
    return `${qui} (${ou})${suffixe}`;
  };
  const absences = evts
    .filter((e) => e.type === "absence")
    .map((e) => libelle(e, e.remplacantId != null ? ` – remplacé(e) par ${e.remplacantId === d.coordinateurId ? "le surveillant volant" : d.nomDe(e.remplacantId)}` : " – non remplacé(e)"));
  const retards = evts.filter((e) => e.type === "retard").map((e) => libelle(e, ""));
  return { absences, retards };
}

export function compteRendu(d: DonneesCompteRendu): { objet: string; corps: string } {
  const jours = new Set(d.jours);
  const eps = d.epreuves.filter((e) => jours.has(e.jour) && (d.periode !== "matin" || estMatin(e)));
  const presenceDe = new Map(d.presences.map((p) => [`${p.cleEpreuve}#${p.rang}`, p]));

  const personnes = new Set<number>();
  const absencesPresence: string[] = [];
  const retardsPresence: string[] = [];
  let postesEmarges = 0;
  for (const e of eps) {
    for (const p of e.postes) {
      if (p.surveillantId == null || p.nature === "secretariat") continue;
      if (p.surveillantId !== d.coordinateurId) personnes.add(p.surveillantId);
      const pr = presenceDe.get(`${e.cle}#${p.rang}`);
      if (!pr) continue;
      postesEmarges++;
      const qui = d.nomDe(p.surveillantId);
      const ou = `${e.salle ?? ""}${d.periode === "semaine" ? `, ${dateCourte(e.jour)}` : ""}`;
      if (pr.statut === "absent" || pr.statut === "remplace") {
        const par = pr.remplaceParId != null ? ` – remplacé(e) par ${pr.remplaceParId === d.coordinateurId ? "le surveillant volant" : d.nomDe(pr.remplaceParId)}` : " – non remplacé(e)";
        absencesPresence.push(`${qui} (${ou})${par}`);
      }
      if (pr.statut === "retard") retardsPresence.push(`${qui} (${ou})`);
    }
  }
  // Le journal d'événements (§34) fait foi quand il est renseigné sur la période
  // (sinon on garde la déduction historique depuis les présences, ci-dessus).
  const parJournal = depuisJournal(d, eps);
  const absences = parJournal?.absences ?? absencesPresence;
  const retards = parJournal?.retards ?? retardsPresence;
  const salles = new Set(eps.map((e) => e.salle).filter(Boolean));
  const etudiants = eps.reduce((s, e) => s + (Number(e.etudiants) || 0), 0);

  const quand =
    d.periode === "semaine"
      ? `semaine du ${dateCourte(d.jours[0])} au ${dateCourte(d.jours[d.jours.length - 1])}`
      : `${d.periode === "matin" ? "matinée" : "journée"} du ${dateLongue(d.jours[0])}`;
  const objet = `${d.ctx.session.client} – compte rendu ${quand}`;
  const salut = d.destinataire === "spc" && d.periode !== "matin" ? "Bonsoir à tous," : "Bonjour,";

  const lignes: string[] = [salut, ""];
  lignes.push(
    d.destinataire === "spc"
      ? `Voici le point sur la ${quand} à ${d.ctx.session.client}.`
      : `Veuillez trouver ci-dessous le point sur la ${quand}.`,
  );
  lignes.push("");
  lignes.push(`• ${eps.length} épreuve(s) dans ${salles.size} salle(s)${etudiants ? `, ${etudiants} étudiant(s) attendu(s)` : ""}.`);
  lignes.push(`• ${personnes.size} surveillant(s) mobilisé(s)${d.coordinateurId != null ? " + le surveillant volant" : ""}.`);
  if (postesEmarges === 0) {
    lignes.push("• Émargement non encore saisi.");
  } else if (!absences.length && !retards.length) {
    lignes.push("• Tous les surveillants étaient présents.");
  }
  if (absences.length) {
    lignes.push(`• Absence(s) : ${absences.length}`);
    absences.forEach((a) => lignes.push(`  – ${a}`));
    const nonCouvertes = absences.filter((a) => a.endsWith("non remplacé(e)")).length;
    lignes.push(nonCouvertes ? `  ${nonCouvertes} poste(s) non couvert(s).` : "  Toutes les salles ont été couvertes.");
  }
  if (retards.length) lignes.push(`• Retard(s) : ${retards.join(", ")}.`);
  for (const f of d.faits ?? []) if (f.trim()) lignes.push(`• ${f.trim()}`);

  if (d.destinataire === "spc") {
    const b = calculerHeures(eps, d.presences, d.volant.filter((v) => jours.has(v.jour)), d.coordinateurId);
    lignes.push("");
    lignes.push(`Heures surveillants (hors volant) : ${formatDuree(b.effectueesHorsCoordinateurMin)} effectuées sur ${formatDuree(b.prevuesHorsCoordinateurMin)} prévues.`);
  }

  lignes.push("");
  lignes.push(d.destinataire === "spc" ? "Bonne soirée," : "Restant à votre disposition,");
  lignes.push(d.ctx.signataire);
  return { objet, corps: lignes.join("\n") };
}

/** Résumé lisible des changements d'une version provisoire (pour le mail client). */
export function resumeChangements(changements: Changement[]): string[] {
  return changements.map((c) => {
    if (c.type === "ajout") return `${c.libelle} : nouvelle épreuve`;
    if (c.type === "suppression") return `${c.libelle} : épreuve retirée`;
    return `${c.libelle} : ${libelleChamp(c.champ!)} « ${c.avant || "—"} » → « ${c.apres || "—"} »`;
  });
}
