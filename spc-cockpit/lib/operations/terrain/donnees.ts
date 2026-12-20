// Chargement des données du module Session terrain (serveur uniquement).
// Repli sur une session de démonstration fictive si Supabase n'est pas
// configuré ou si la migration §31 n'est pas appliquée (même logique que
// lib/operations/queries.ts) : l'écran reste consultable, l'écriture est refusée.

import "server-only";
import { createClient } from "@/lib/supabase/server";
import { demoDossier, demoSessions } from "./demo";
import { affectationsDuJour, affectationsDeSession } from "./pont";
import { dateLongue } from "./temps";
import type { Affectation, Mission, Salle, Surveillant } from "../types";
import { construireFrises, joursOuvresSemaine, type FrisesData } from "../frises";
import type {
  CreneauVolant, Epreuve, EvenementTerrain, ExceptionPause, MembreEquipe, MessageTerrain, NaturePoste,
  Personne, Presence, SessionTerrain, StatutPresence, StatutVersion, TypeEvenement, VersionPlanning,
} from "./types";

export interface VersionResume {
  id: string;
  code: string;
  statut: StatutVersion;
  baseVersionId?: string;
  createdAt?: string;
  valideeLe?: string;
  note?: string;
  sourceFichier?: string;
}

export interface DossierTerrain {
  demo: boolean;
  session: SessionTerrain;
  versions: VersionResume[];
  reference?: VersionPlanning; // version validée
  courante?: VersionPlanning; // version affichée (provisoire ou validée)
  base?: VersionPlanning; // version de comparaison de la courante
  volant: CreneauVolant[]; // de la version courante
  volantReference: CreneauVolant[];
  presences: Presence[];
  equipe: MembreEquipe[];
  exceptions: ExceptionPause[];
  messages: MessageTerrain[];
  /** Journal d'événements terrain (§34) : absences, retards, remplacements, incidents… Ne modifie jamais les heures. */
  evenements: EvenementTerrain[];
  personnes: Personne[];
  precedenteValidee?: VersionPlanning; // dernière version « remplacée » (SMS de modification)
}

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? undefined : String(v));
const n = (v: unknown) => (v == null ? undefined : Number(v));

function versSession(r: Row): SessionTerrain {
  return {
    id: String(r.id), client: String(r.client), site: s(r.site), adresse: s(r.adresse),
    dateDebut: String(r.date_debut), dateFin: String(r.date_fin),
    coordinateurId: n(r.coordinateur_id), missionId: n(r.mission_id),
    statut: (r.statut as SessionTerrain["statut"]) ?? "en_preparation",
  };
}

function versResume(r: Row): VersionResume {
  return {
    id: String(r.id), code: String(r.code), statut: r.statut as StatutVersion,
    baseVersionId: s(r.base_version_id), createdAt: s(r.created_at), valideeLe: s(r.validee_le),
    note: s(r.note), sourceFichier: s(r.source_fichier),
  };
}

export async function listerSessionsTerrain(): Promise<{ demo: boolean; sessions: (SessionTerrain & { reference?: string })[] }> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("terrain_sessions")
      .select("*, terrain_versions(code, statut)")
      .order("date_debut", { ascending: false });
    if (error) return { demo: true, sessions: demoSessions() };
    return {
      demo: false,
      sessions: (data ?? []).map((r: Row) => ({
        ...versSession(r),
        reference: ((r.terrain_versions as Row[] | null) ?? []).find((v) => v.statut === "validee")?.code as string | undefined,
      })),
    };
  } catch {
    return { demo: true, sessions: demoSessions() };
  }
}

async function chargerVersion(supabase: Awaited<ReturnType<typeof createClient>>, resume: VersionResume): Promise<VersionPlanning> {
  const { data } = await supabase
    .from("terrain_epreuves")
    .select("*, terrain_postes(*)")
    .eq("version_id", resume.id)
    .order("jour")
    .order("debut")
    .order("ordre");
  const epreuves: Epreuve[] = (data ?? []).map((e: Row) => ({
    cle: String(e.cle), jour: String(e.jour), debut: String(e.debut), fin: String(e.fin),
    formation: s(e.formation), salle: s(e.salle), etudiants: s(e.etudiants),
    nbSurveillants: n(e.nb_surveillants), infos: s(e.infos), noteInterne: s(e.note_interne),
    postes: ((e.terrain_postes as Row[] | null) ?? [])
      .map((p) => ({
        rang: Number(p.rang) as 1 | 2, surveillantId: n(p.surveillant_id), libelle: s(p.libelle),
        nature: p.nature as NaturePoste, modifie: Boolean(p.modifie),
        debut: s(p.debut), fin: s(p.fin),
      }))
      .sort((a, b) => a.rang - b.rang),
  }));
  return { ...resume, epreuves };
}

async function chargerVolant(supabase: Awaited<ReturnType<typeof createClient>>, versionId?: string): Promise<CreneauVolant[]> {
  if (!versionId) return [];
  const { data } = await supabase.from("terrain_volant").select("*").eq("version_id", versionId).order("jour").order("debut");
  return (data ?? []).map((v: Row) => ({ jour: String(v.jour), debut: String(v.debut), fin: String(v.fin), surveillantId: n(v.surveillant_id), note: s(v.note) }));
}

export async function chargerDossierTerrain(sessionId: string, versionId?: string): Promise<DossierTerrain | null> {
  if (sessionId.startsWith("demo")) return demoDossier(versionId);
  try {
    const supabase = await createClient();
    const { data: sess, error } = await supabase.from("terrain_sessions").select("*").eq("id", sessionId).maybeSingle();
    if (error || !sess) return null;
    const session = versSession(sess);

    const [{ data: vers }, { data: pres }, { data: equ }, { data: exc }, { data: msg }, { data: pers }, { data: evt }] = await Promise.all([
      supabase.from("terrain_versions").select("*").eq("session_id", sessionId).order("created_at"),
      supabase.from("terrain_presences").select("*").eq("session_id", sessionId),
      supabase.from("terrain_equipe").select("*").eq("session_id", sessionId),
      supabase.from("terrain_exceptions_pause").select("*").eq("session_id", sessionId),
      supabase.from("terrain_messages").select("*").eq("session_id", sessionId).order("created_at", { ascending: false }).limit(200),
      supabase.from("surveillants").select("id, nom, prenom, email, telephone").order("nom"),
      // §34, migration éventuellement non appliquée (42P01 / PGRST205) : data reste null → [] ci-dessous, page intacte.
      supabase.from("terrain_evenements").select("*").eq("session_id", sessionId).order("jour").order("debut"),
    ]);

    const versions = (vers ?? []).map(versResume);
    const refResume = versions.find((v) => v.statut === "validee");
    const choisie = versions.find((v) => v.id === versionId)
      ?? [...versions].reverse().find((v) => v.statut === "provisoire")
      ?? refResume
      ?? versions[versions.length - 1];
    const precedenteResume = [...versions].reverse().find((v) => v.statut === "remplacee");

    const reference = refResume ? await chargerVersion(supabase, refResume) : undefined;
    const courante = choisie ? (choisie.id === reference?.id ? reference : await chargerVersion(supabase, choisie)) : undefined;
    const baseId = courante?.baseVersionId ?? (courante?.statut === "validee" ? precedenteResume?.id : undefined);
    const baseResume = versions.find((v) => v.id === baseId);
    const base = baseResume ? (baseResume.id === reference?.id ? reference : await chargerVersion(supabase, baseResume)) : undefined;
    const precedenteValidee = precedenteResume ? (precedenteResume.id === base?.id ? base : await chargerVersion(supabase, precedenteResume)) : undefined;

    return {
      demo: false,
      session,
      versions,
      reference,
      courante,
      base,
      precedenteValidee,
      volant: await chargerVolant(supabase, courante?.id),
      volantReference: await chargerVolant(supabase, reference?.id),
      presences: (pres ?? []).map((p: Row) => ({
        cleEpreuve: String(p.cle_epreuve), rang: Number(p.rang) as 1 | 2, statut: p.statut as StatutPresence,
        remplaceParId: n(p.remplace_par_id), dureeReelleMin: n(p.duree_reelle_min), observation: s(p.observation),
      })),
      equipe: (equ ?? []).map((m: Row) => ({
        surveillantId: Number(m.surveillant_id), nouveau: Boolean(m.nouveau), covoiturage: s(m.covoiturage),
        indisponibilites: ((m.indisponibilites as string[] | null) ?? []).map(String), note: s(m.note),
      })),
      exceptions: (exc ?? []).map((x: Row) => ({ surveillantId: Number(x.surveillant_id), jour: String(x.jour), motif: s(x.motif) })),
      messages: (msg ?? []).map((m: Row) => ({
        id: Number(m.id), type: m.type as MessageTerrain["type"], canal: m.canal as "sms" | "email",
        destinataires: s(m.destinataires), objet: s(m.objet), corps: String(m.corps),
        statut: m.statut as MessageTerrain["statut"], surveillantId: n(m.surveillant_id), jour: s(m.jour), createdAt: s(m.created_at),
      })),
      personnes: (pers ?? []).map((p: Row) => ({
        id: Number(p.id),
        nom: p.prenom && !String(p.nom).includes(String(p.prenom)) ? `${p.nom} ${p.prenom}` : String(p.nom),
        email: s(p.email), telephone: s(p.telephone),
      })),
      evenements: (evt ?? []).map((e: Row) => ({
        id: Number(e.id), jour: String(e.jour), cleEpreuve: s(e.cle_epreuve), type: e.type as TypeEvenement,
        surveillantId: n(e.surveillant_id), remplacantId: n(e.remplacant_id),
        debut: s(e.debut), fin: s(e.fin), description: s(e.description),
        visibleClient: Boolean(e.visible_client), createdAt: s(e.created_at),
      })),
    };
  } catch {
    return null;
  }
}

// ─── Journée en cours pour le Dashboard et le Cockpit opérationnel ───────────

export interface SurchargeJournee {
  missions: Mission[];
  affectations: Affectation[];
  /** Libellé de la journée affichée (« lundi 14 décembre »), si une session terrain est en cours. */
  jourLabel?: string;
}

/**
 * Si une mission est rattachée à une session terrain qui couvre `jour`, ses
 * affectations sont remplacées par la journée réelle (version validée +
 * présences + volant) et son besoin par les personnes attendues ce jour-là.
 * Aucune écriture : en cas d'erreur ou sans session, les données sont rendues telles quelles.
 */
export async function surchargerJourneeTerrain(missions: Mission[], affectations: Affectation[], jour: string): Promise<SurchargeJournee> {
  return (await surchargerJourneesTerrain(missions, affectations, [jour])).get(jour) ?? { missions, affectations };
}

/**
 * Même surcharge que surchargerJourneeTerrain, pour plusieurs jours d'un coup
 * (chaque dossier terrain n'est chargé qu'une fois). Un jour sans session terrain
 * est rendu tel quel, sans jourLabel.
 */
export async function surchargerJourneesTerrain(missions: Mission[], affectations: Affectation[], jours: string[]): Promise<Map<string, SurchargeJournee>> {
  const res = new Map<string, SurchargeJournee>(jours.map((j) => [j, { missions, affectations }]));
  try {
    const supabase = await createClient();
    const ids = missions.map((m) => m.id);
    if (!ids.length || !jours.length) return res;
    const tri = [...jours].sort();
    const { data } = await supabase
      .from("terrain_sessions")
      .select("id, mission_id")
      .in("mission_id", ids)
      .lte("date_debut", tri[tri.length - 1])
      .gte("date_fin", tri[0]);
    if (!data?.length) return res;
    for (const s of data) {
      const missionId = Number(s.mission_id);
      const dossier = await chargerDossierTerrain(String(s.id));
      if (!dossier?.reference) continue;
      for (const jour of jours) {
        const j = affectationsDuJour({
          missionId, jour, epreuves: dossier.reference.epreuves, presences: dossier.presences,
          volant: dossier.volantReference, coordinateurId: dossier.session.coordinateurId,
        });
        if (!j.affectations.length) continue;
        const cur = res.get(jour)!;
        res.set(jour, {
          affectations: [...cur.affectations.filter((a) => a.missionId !== missionId), ...j.affectations],
          missions: cur.missions.map((m) => (m.id === missionId ? { ...m, nbSurveillants: j.requis, nbSalles: j.salles || m.nbSalles } : m)),
          jourLabel: dateLongue(jour),
        });
      }
    }
    return res;
  } catch {
    return res;
  }
}

/**
 * Session terrain qui couvre `jour` (la plus récente si plusieurs), hors sessions archivées.
 * null sans base, sans session ou en cas d'erreur : l'appelant garde son affichage habituel.
 */
export async function sessionTerrainDuJour(jour: string): Promise<string | null> {
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("terrain_sessions")
      .select("id")
      .lte("date_debut", jour)
      .gte("date_fin", jour)
      .neq("statut", "archivee")
      .order("date_debut", { ascending: false })
      .limit(1);
    return data?.[0]?.id ? String(data[0].id) : null;
  } catch {
    return null;
  }
}

/** La mission a-t-elle une session terrain qui couvre `jour` ? (requête légère, pour l'en-tête). */
export async function missionCouverteLe(missionId: number, jour: string): Promise<boolean> {
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("terrain_sessions")
      .select("id")
      .eq("mission_id", missionId)
      .lte("date_debut", jour)
      .gte("date_fin", jour)
      .limit(1);
    return !!data?.length;
  } catch {
    return false;
  }
}

/**
 * Missions rattachées à une session terrain : leurs affectations sont remplacées
 * par la session entière (version validée + présences + volant), une ligne par
 * personne, et leur nombre de salles par les salles réellement planifiées.
 * Aucune écriture ; sans session ou en cas d'erreur, les données sont rendues telles quelles.
 */
export async function surchargerMissionsTerrain(missions: Mission[], affectations: Affectation[]): Promise<{ missions: Mission[]; affectations: Affectation[] }> {
  try {
    const ids = missions.map((m) => m.id);
    if (!ids.length) return { missions, affectations };
    const supabase = await createClient();
    const { data } = await supabase.from("terrain_sessions").select("id, mission_id").in("mission_id", ids).neq("statut", "archivee");
    if (!data?.length) return { missions, affectations };
    let ms = missions;
    let affs = affectations;
    for (const s of data) {
      const missionId = Number(s.mission_id);
      const dossier = await chargerDossierTerrain(String(s.id));
      if (!dossier?.reference) continue;
      const r = affectationsDeSession({
        missionId, epreuves: dossier.reference.epreuves, presences: dossier.presences,
        volant: dossier.volantReference, coordinateurId: dossier.session.coordinateurId,
      });
      if (!r.affectations.length) continue;
      affs = [...affs.filter((a) => a.missionId !== missionId), ...r.affectations];
      ms = ms.map((m) => (m.id === missionId ? { ...m, nbSalles: r.salles || m.nbSalles } : m));
    }
    return { missions: ms, affectations: affs };
  } catch {
    return { missions, affectations };
  }
}

/** Données des trois vues de la frise (jour, semaine, salle) pour la journée `aujourdhui`. */
export async function chargerFrises(input: {
  missions: Mission[]; affectations: Affectation[]; surveillants: Surveillant[]; salles: Salle[]; aujourdhui: string; now?: Date;
}): Promise<FrisesData> {
  const jours = [...new Set([...joursOuvresSemaine(input.aujourdhui), input.aujourdhui])];
  const parJour = await surchargerJourneesTerrain(input.missions, input.affectations, jours);
  const journees = new Map([...parJour.entries()].map(([j, v]) => [j, { missions: v.missions, affectations: v.affectations, connu: !!v.jourLabel || j === input.aujourdhui }]));
  return construireFrises({
    aujourdhui: input.aujourdhui, jourLabel: parJour.get(input.aujourdhui)?.jourLabel, journees,
    surveillants: input.surveillants, salles: input.salles, now: input.now,
  });
}
