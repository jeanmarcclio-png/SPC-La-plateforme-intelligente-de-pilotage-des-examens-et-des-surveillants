"use server";

// Actions serveur du module Session terrain.
// Règles de la session ICP Reims (déc. 2026) appliquées côté serveur :
//  • toute modification du planning se fait dans une version PROVISOIRE ;
//  • seule une validation explicite (coordinateur) la rend version de référence ;
//  • un poste déjà pourvu ne change pas sans confirmation explicite ;
//  • aucun message n'est envoyé par l'application : brouillon → validé → envoyé
//    (l'envoi reste un geste humain : SMS depuis le téléphone, mail depuis la messagerie).

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireCapability } from "@/lib/auth/session";
import { getActiveOrgId } from "@/lib/auth/org";
import { journaliser } from "@/lib/operations/journal";
import { chargerDossierTerrain } from "@/lib/operations/terrain/donnees";
import {
  codeSuivant, controlerVersion, dureeMin, normaliserHeure, postesPourvusModifies, resoudreNoms,
  TYPES_EVENEMENT,
  type NaturePoste, type PlanningImporte, type StatutPresence, type TypeEvenement, type TypeMessage,
} from "@/lib/operations/terrain";

type Resultat<T = unknown> = { error?: string; details?: string[]; data?: T };

const DEMO = "Session de démonstration : connectez Supabase et appliquez la migration §31 pour enregistrer.";

function revalider(sessionId?: string) {
  revalidatePath("/operations/terrain");
  if (sessionId) revalidatePath(`/operations/terrain/${sessionId}`);
}

async function contexte(capability: "plan" | "validate" = "plan") {
  const auth = await requireCapability(capability);
  if (!auth.ok) return { error: auth.error ?? "Accès refusé" } as const;
  const supabase = await createClient();
  const org_id = await getActiveOrgId();
  const { data } = await supabase.auth.getUser();
  return { supabase, org_id, userId: data.user?.id ?? null } as const;
}

async function missionDe(supabase: Awaited<ReturnType<typeof createClient>>, sessionId: string): Promise<number | null> {
  const { data } = await supabase.from("terrain_sessions").select("mission_id").eq("id", sessionId).maybeSingle();
  return (data?.mission_id as number | null) ?? null;
}

// ─── Sessions ────────────────────────────────────────────────────────────────

export async function creerSessionTerrain(fd: FormData): Promise<Resultat<{ id: string }>> {
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const client = String(fd.get("client") ?? "").trim();
  const date_debut = String(fd.get("date_debut") ?? "");
  const date_fin = String(fd.get("date_fin") ?? "");
  if (!client) return { error: "Le client est obligatoire." };
  if (!date_debut || !date_fin || date_fin < date_debut) return { error: "Dates de session invalides." };
  const coord = Number(fd.get("coordinateur_id") || 0) || null;
  const mission = Number(fd.get("mission_id") || 0) || null;
  const { data, error } = await c.supabase
    .from("terrain_sessions")
    .insert({
      org_id: c.org_id, client, date_debut, date_fin,
      site: String(fd.get("site") ?? "").trim() || null,
      adresse: String(fd.get("adresse") ?? "").trim() || null,
      coordinateur_id: coord, mission_id: mission,
    })
    .select("id")
    .single();
  if (error) return { error: `Création impossible : ${error.message}` };
  await journaliser(c.supabase, { missionId: mission, objet: `Terrain — session créée (${client})`, nouvelle: `${date_debut} → ${date_fin}`, orgId: c.org_id });
  revalider();
  return { data: { id: String(data.id) } };
}

export async function changerStatutSession(sessionId: string, statut: "en_preparation" | "en_cours" | "terminee" | "archivee"): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const { error } = await c.supabase.from("terrain_sessions").update({ statut }).eq("id", sessionId);
  if (error) return { error: error.message };
  revalider(sessionId);
  return {};
}

// ─── Import d'un planning client → nouvelle version provisoire ───────────────

export async function importerPlanning(
  sessionId: string,
  planning: PlanningImporte,
  options: { code: string; sourceFichier?: string; creerInconnus: boolean; alias?: Record<string, number> },
): Promise<Resultat<{ versionId: string; crees: string[] }>> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const { supabase, org_id } = c;

  const [{ data: sess }, { data: annuaireBrut }, { data: versions }] = await Promise.all([
    supabase.from("terrain_sessions").select("coordinateur_id, mission_id").eq("id", sessionId).single(),
    supabase.from("surveillants").select("id, nom, prenom"),
    supabase.from("terrain_versions").select("id, code, statut").eq("session_id", sessionId),
  ]);
  const code = options.code.trim();
  if (!code) return { error: "Indiquez un code de version (ex. V17_V3)." };
  if ((versions ?? []).some((v) => v.code === code)) return { error: `La version ${code} existe déjà.` };

  let annuaire = (annuaireBrut ?? []).map((p) => ({ id: Number(p.id), nom: p.prenom && !String(p.nom).includes(p.prenom) ? `${p.nom} ${p.prenom}` : String(p.nom) }));
  const coordinateurId = (sess?.coordinateur_id as number | null) ?? undefined;
  let r = resoudreNoms(planning, annuaire, { coordinateurId, alias: options.alias });

  const crees: string[] = [];
  if (r.inconnus.length) {
    if (!options.creerInconnus) return { error: "Noms inconnus dans l'annuaire.", details: r.inconnus };
    const { data: nouveaux, error } = await supabase
      .from("surveillants")
      .insert(r.inconnus.map((nom) => ({ nom, org_id, statut: "Disponible", role: "Surveillant salle" })))
      .select("id, nom");
    if (error) return { error: `Création des surveillants impossible : ${error.message}` };
    crees.push(...r.inconnus);
    annuaire = [...annuaire, ...(nouveaux ?? []).map((p) => ({ id: Number(p.id), nom: String(p.nom) }))];
    r = resoudreNoms(planning, annuaire, { coordinateurId, alias: options.alias });
    // Les personnes créées à l'import sont « nouvelles » pour cette session.
    await supabase.from("terrain_equipe").upsert(
      (nouveaux ?? []).map((p) => ({ session_id: sessionId, org_id, surveillant_id: p.id, nouveau: true })),
      { onConflict: "session_id,surveillant_id" },
    );
  }

  const base = (versions ?? []).find((v) => v.statut === "validee");
  const { data: version, error: ev } = await supabase
    .from("terrain_versions")
    .insert({ session_id: sessionId, org_id, code, statut: "provisoire", base_version_id: base?.id ?? null, source_fichier: options.sourceFichier ?? null, created_by: c.userId })
    .select("id")
    .single();
  if (ev) return { error: `Version non créée : ${ev.message}` };

  const erreur = await ecrireEpreuves(supabase, String(version.id), org_id, r.epreuves, r.volant);
  if (erreur) {
    await supabase.from("terrain_versions").delete().eq("id", version.id);
    return { error: erreur };
  }
  await journaliser(supabase, { missionId: (sess?.mission_id as number | null) ?? null, objet: `Terrain — import du planning ${code}`, nouvelle: `${r.epreuves.length} épreuves, ${r.volant.length} créneaux volant`, orgId: org_id });
  revalider(sessionId);
  return { data: { versionId: String(version.id), crees } };
}

async function ecrireEpreuves(
  supabase: Awaited<ReturnType<typeof createClient>>,
  versionId: string,
  org_id: string | null,
  epreuves: { cle: string; jour: string; debut: string; fin: string; formation?: string; salle?: string; etudiants?: string; nbSurveillants?: number; infos?: string; noteInterne?: string; postes: { rang: 1 | 2; surveillantId?: number; libelle?: string; nature: NaturePoste; modifie?: boolean }[] }[],
  volant: { jour: string; debut: string; fin: string; surveillantId?: number; note?: string }[],
): Promise<string | null> {
  const { data: lignes, error } = await supabase
    .from("terrain_epreuves")
    .insert(epreuves.map((e, i) => ({
      version_id: versionId, org_id, cle: e.cle, jour: e.jour, debut: e.debut, fin: e.fin,
      formation: e.formation ?? null, salle: e.salle ?? null, etudiants: e.etudiants ?? null,
      nb_surveillants: e.nbSurveillants ?? null, infos: e.infos ?? null, note_interne: e.noteInterne ?? null, ordre: i,
    })))
    .select("id, cle");
  if (error) return `Épreuves non enregistrées : ${error.message}`;
  const idDe = new Map((lignes ?? []).map((l) => [String(l.cle), Number(l.id)]));
  const postes = epreuves.flatMap((e) => e.postes.map((p) => ({
    epreuve_id: idDe.get(e.cle), org_id, rang: p.rang, surveillant_id: p.surveillantId ?? null,
    libelle: p.libelle ?? null, nature: p.nature, modifie: p.modifie ?? false,
  })));
  if (postes.length) {
    const { error: ep } = await supabase.from("terrain_postes").insert(postes);
    if (ep) return `Postes non enregistrés : ${ep.message}`;
  }
  if (volant.length) {
    const { error: evo } = await supabase.from("terrain_volant").insert(volant.map((v) => ({
      version_id: versionId, org_id, jour: v.jour, debut: v.debut, fin: v.fin, surveillant_id: v.surveillantId ?? null, note: v.note ?? null,
    })));
    if (evo) return `Créneaux volant non enregistrés : ${evo.message}`;
  }
  return null;
}

// ─── Version provisoire à partir de la référence ─────────────────────────────

export async function creerVersionProvisoire(sessionId: string, note?: string): Promise<Resultat<{ versionId: string }>> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const dossier = await chargerDossierTerrain(sessionId);
  if (!dossier?.reference) return { error: "Aucune version validée à partir de laquelle travailler. Importez d'abord un planning." };
  const enCours = dossier.versions.find((v) => v.statut === "provisoire");
  if (enCours) return { error: `La version ${enCours.code} est déjà en cours de modification : validez-la ou supprimez-la d'abord.` };

  const code = codeSuivant(dossier.reference.code, dossier.versions.map((v) => v.code));
  const { data: version, error } = await c.supabase
    .from("terrain_versions")
    .insert({ session_id: sessionId, org_id: c.org_id, code, statut: "provisoire", base_version_id: dossier.reference.id, note: note?.trim() || null, created_by: c.userId })
    .select("id")
    .single();
  if (error) return { error: error.message };
  const erreur = await ecrireEpreuves(c.supabase, String(version.id), c.org_id, dossier.reference.epreuves.map((e) => ({ ...e, postes: e.postes.map((p) => ({ ...p, modifie: false })) })), dossier.volantReference);
  if (erreur) {
    await c.supabase.from("terrain_versions").delete().eq("id", version.id);
    return { error: erreur };
  }
  await journaliser(c.supabase, { missionId: dossier.session.missionId ?? null, objet: `Terrain — version provisoire ${code} ouverte`, ancienne: dossier.reference.code, orgId: c.org_id });
  revalider(sessionId);
  return { data: { versionId: String(version.id) } };
}

async function versionModifiable(supabase: Awaited<ReturnType<typeof createClient>>, versionId: string) {
  const { data } = await supabase.from("terrain_versions").select("id, statut, session_id, code").eq("id", versionId).maybeSingle();
  if (!data) return { error: "Version introuvable." } as const;
  if (data.statut !== "provisoire") return { error: "Seule une version PROVISOIRE peut être modifiée. Créez-en une à partir de la version validée." } as const;
  return { version: data } as const;
}

export async function modifierEpreuve(
  versionId: string,
  cle: string,
  champs: { fin?: string; debut?: string; infos?: string; noteInterne?: string; nbSurveillants?: number | null },
): Promise<Resultat> {
  if (versionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const v = await versionModifiable(c.supabase, versionId);
  if ("error" in v) return { error: v.error };
  const maj: Record<string, unknown> = {};
  if (champs.fin !== undefined) {
    const f = normaliserHeure(champs.fin);
    if (!f) return { error: `Heure de fin illisible : « ${champs.fin} ».` };
    maj.fin = f;
  }
  if (champs.infos !== undefined) maj.infos = champs.infos.trim() || null;
  if (champs.noteInterne !== undefined) maj.note_interne = champs.noteInterne.trim() || null;
  if (champs.nbSurveillants !== undefined) maj.nb_surveillants = champs.nbSurveillants;
  const { data: avant } = await c.supabase.from("terrain_epreuves").select("fin, infos, note_interne, salle, jour").eq("version_id", versionId).eq("cle", cle).single();
  const { error } = await c.supabase.from("terrain_epreuves").update(maj).eq("version_id", versionId).eq("cle", cle);
  if (error) return { error: error.message };
  await journaliser(c.supabase, {
    missionId: await missionDe(c.supabase, String(v.version.session_id)),
    objet: `Terrain — ${v.version.code} · ${avant?.jour} ${avant?.salle ?? ""}`,
    ancienne: JSON.stringify({ fin: avant?.fin, infos: avant?.infos, noteInterne: avant?.note_interne }),
    nouvelle: JSON.stringify(maj),
    orgId: c.org_id,
  });
  revalider(String(v.version.session_id));
  return {};
}

export async function modifierPoste(
  versionId: string,
  cle: string,
  rang: 1 | 2,
  poste: { surveillantId: number | null; nature: NaturePoste } | null,
): Promise<Resultat> {
  if (versionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const v = await versionModifiable(c.supabase, versionId);
  if ("error" in v) return { error: v.error };
  const { data: ep } = await c.supabase.from("terrain_epreuves").select("id, jour, salle").eq("version_id", versionId).eq("cle", cle).single();
  if (!ep) return { error: "Épreuve introuvable." };
  const { data: avant } = await c.supabase.from("terrain_postes").select("surveillant_id, nature").eq("epreuve_id", ep.id).eq("rang", rang).maybeSingle();

  if (!poste) {
    const { error } = await c.supabase.from("terrain_postes").delete().eq("epreuve_id", ep.id).eq("rang", rang);
    if (error) return { error: error.message };
  } else {
    const sansPersonne = poste.nature === "a_pourvoir" || poste.nature === "secretariat";
    const { error } = await c.supabase.from("terrain_postes").upsert(
      {
        epreuve_id: ep.id, org_id: c.org_id, rang, nature: poste.nature, modifie: true,
        surveillant_id: sansPersonne ? null : poste.surveillantId,
        libelle: poste.nature === "a_pourvoir" ? "À POURVOIR" : null,
      },
      { onConflict: "epreuve_id,rang" },
    );
    if (error) return { error: error.message };
  }
  await journaliser(c.supabase, {
    missionId: await missionDe(c.supabase, String(v.version.session_id)),
    objet: `Terrain — ${v.version.code} · ${ep.jour} ${ep.salle ?? ""} · surveillant ${rang}`,
    ancienne: avant ? `${avant.surveillant_id ?? "—"} (${avant.nature})` : "—",
    nouvelle: poste ? `${poste.surveillantId ?? "—"} (${poste.nature})` : "supprimé",
    orgId: c.org_id,
  });
  revalider(String(v.version.session_id));
  return {};
}

export async function supprimerVersionProvisoire(versionId: string): Promise<Resultat> {
  if (versionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const v = await versionModifiable(c.supabase, versionId);
  if ("error" in v) return { error: v.error };
  const { error } = await c.supabase.from("terrain_versions").delete().eq("id", versionId);
  if (error) return { error: error.message };
  await journaliser(c.supabase, { missionId: await missionDe(c.supabase, String(v.version.session_id)), objet: `Terrain — version provisoire ${v.version.code} abandonnée`, orgId: c.org_id });
  revalider(String(v.version.session_id));
  return {};
}

/**
 * Valide une version provisoire. Refuse s'il reste des contrôles bloquants ;
 * exige `confirmerPostesPourvus` si des postes déjà pourvus ont changé.
 */
export async function validerVersion(sessionId: string, versionId: string, confirmerPostesPourvus: boolean): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte("validate");
  if ("error" in c) return { error: c.error };
  const dossier = await chargerDossierTerrain(sessionId, versionId);
  if (!dossier?.courante || dossier.courante.id !== versionId) return { error: "Version introuvable." };
  if (dossier.courante.statut !== "provisoire") return { error: "Cette version n'est pas provisoire." };

  const nomDe = (id: number) => dossier.personnes.find((p) => p.id === id)?.nom ?? `#${id}`;
  const bloquants = controlerVersion(dossier.courante.epreuves, {
    coordinateurId: dossier.session.coordinateurId, equipe: dossier.equipe, exceptions: dossier.exceptions, nomDe,
    dateDebut: dossier.session.dateDebut, dateFin: dossier.session.dateFin,
  }).filter((a) => a.niveau === "bloquant");
  if (bloquants.length) return { error: "Validation impossible :", details: bloquants.map((a) => a.message) };

  if (dossier.base && !confirmerPostesPourvus) {
    const touches = postesPourvusModifies(dossier.base.epreuves, dossier.courante.epreuves, nomDe);
    if (touches.length) return { error: "Des postes déjà pourvus ont changé : confirmez-le explicitement.", details: touches.map((a) => a.message) };
  }

  const { error } = await c.supabase.rpc("terrain_valider_version", { p_version: versionId });
  if (error) return { error: `Validation refusée : ${error.message}` };
  await journaliser(c.supabase, {
    missionId: dossier.session.missionId ?? null,
    objet: "Terrain — version de référence",
    ancienne: dossier.reference?.code ?? null,
    nouvelle: dossier.courante.code,
    orgId: c.org_id,
  });
  revalider(sessionId);
  return {};
}

// ─── Présence ────────────────────────────────────────────────────────────────

export async function enregistrerPresence(
  sessionId: string,
  cle: string,
  rang: 1 | 2,
  saisie: { statut: StatutPresence; remplaceParId?: number | null; dureeReelleMin?: number | null; observation?: string } | null,
): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  if (!saisie) {
    const { error } = await c.supabase.from("terrain_presences").delete().eq("session_id", sessionId).eq("cle_epreuve", cle).eq("rang", rang);
    if (error) return { error: error.message };
    revalider(sessionId);
    return {};
  }
  if (saisie.statut === "remplace" && !saisie.remplaceParId) return { error: "Indiquez qui a remplacé." };
  if (saisie.dureeReelleMin != null && (saisie.dureeReelleMin < 0 || saisie.dureeReelleMin > 16 * 60)) return { error: "Durée réelle invalide." };
  const { error } = await c.supabase.from("terrain_presences").upsert(
    {
      session_id: sessionId, org_id: c.org_id, cle_epreuve: cle, rang, statut: saisie.statut,
      remplace_par_id: saisie.statut === "remplace" ? saisie.remplaceParId : null,
      duree_reelle_min: saisie.dureeReelleMin ?? null,
      observation: saisie.observation?.trim() || null,
      saisi_par: c.userId, saisi_le: new Date().toISOString(),
    },
    { onConflict: "session_id,cle_epreuve,rang" },
  );
  if (error) return { error: error.message };
  revalider(sessionId);
  return {};
}

/** Marque « présent » tous les postes pourvus non encore émargés d'un jour / demi-journée. */
export async function toutPresent(sessionId: string, jour: string, demiJournee: "matin" | "apm" | "jour"): Promise<Resultat<{ n: number }>> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const dossier = await chargerDossierTerrain(sessionId);
  if (!dossier?.reference) return { error: "Aucune version validée." };
  const dejaSaisis = new Set(dossier.presences.map((p) => `${p.cleEpreuve}#${p.rang}`));
  const lignes = dossier.reference.epreuves
    .filter((e) => e.jour === jour && (demiJournee === "jour" || (demiJournee === "matin" ? e.debut < "12:00" : e.debut >= "12:00")))
    .flatMap((e) => e.postes
      .filter((p) => p.surveillantId != null && (p.nature === "titulaire" || p.nature === "remplacement") && !dejaSaisis.has(`${e.cle}#${p.rang}`))
      .map((p) => ({ session_id: sessionId, org_id: c.org_id, cle_epreuve: e.cle, rang: p.rang, statut: "present", saisi_par: c.userId })));
  if (!lignes.length) return { data: { n: 0 } };
  const { error } = await c.supabase.from("terrain_presences").insert(lignes);
  if (error) return { error: error.message };
  revalider(sessionId);
  return { data: { n: lignes.length } };
}

// ─── Équipe & exceptions ─────────────────────────────────────────────────────

export async function majMembreEquipe(
  sessionId: string,
  surveillantId: number,
  champs: { nouveau?: boolean; covoiturage?: string | null; indisponibilites?: string[]; note?: string | null },
): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const { error } = await c.supabase.from("terrain_equipe").upsert(
    {
      session_id: sessionId, org_id: c.org_id, surveillant_id: surveillantId,
      ...(champs.nouveau !== undefined && { nouveau: champs.nouveau }),
      ...(champs.covoiturage !== undefined && { covoiturage: champs.covoiturage?.trim() || null }),
      ...(champs.indisponibilites !== undefined && { indisponibilites: champs.indisponibilites }),
      ...(champs.note !== undefined && { note: champs.note?.trim() || null }),
    },
    { onConflict: "session_id,surveillant_id" },
  );
  if (error) return { error: error.message };
  revalider(sessionId);
  return {};
}

export async function accorderException(sessionId: string, surveillantId: number, jour: string, motif: string): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte("validate");
  if ("error" in c) return { error: c.error };
  const { error } = await c.supabase.from("terrain_exceptions_pause").upsert(
    { session_id: sessionId, org_id: c.org_id, surveillant_id: surveillantId, jour, motif: motif.trim() || null, accordee_par: c.userId },
    { onConflict: "session_id,surveillant_id,jour" },
  );
  if (error) return { error: error.message };
  await journaliser(c.supabase, { missionId: await missionDe(c.supabase, sessionId), objet: `Terrain — exception accordée (surveillant ${surveillantId}, ${jour})`, nouvelle: motif || null, orgId: c.org_id });
  revalider(sessionId);
  return {};
}

export async function retirerException(sessionId: string, surveillantId: number, jour: string): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte("validate");
  if ("error" in c) return { error: c.error };
  const { error } = await c.supabase.from("terrain_exceptions_pause").delete().eq("session_id", sessionId).eq("surveillant_id", surveillantId).eq("jour", jour);
  if (error) return { error: error.message };
  revalider(sessionId);
  return {};
}

// ─── Messages (convocations, comptes rendus) ─────────────────────────────────

export async function enregistrerMessage(
  sessionId: string,
  m: { type: TypeMessage; canal: "sms" | "email"; destinataires?: string; objet?: string; corps: string; surveillantId?: number; jour?: string; versionId?: string },
): Promise<Resultat<{ id: number }>> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  if (!m.corps.trim()) return { error: "Message vide." };
  const { data, error } = await c.supabase
    .from("terrain_messages")
    .insert({
      session_id: sessionId, org_id: c.org_id, type: m.type, canal: m.canal,
      destinataires: m.destinataires?.trim() || null, objet: m.objet?.trim() || null, corps: m.corps,
      surveillant_id: m.surveillantId ?? null, jour: m.jour ?? null, version_id: m.versionId?.startsWith("demo") ? null : m.versionId ?? null,
      statut: "brouillon", created_by: c.userId,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };
  revalider(sessionId);
  return { data: { id: Number(data.id) } };
}

export async function changerStatutMessage(sessionId: string, id: number, statut: "valide" | "envoye", corps?: string): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte(statut === "valide" ? "validate" : "plan");
  if ("error" in c) return { error: c.error };
  const { data: avant } = await c.supabase.from("terrain_messages").select("statut").eq("id", id).single();
  if (statut === "envoye" && avant?.statut === "brouillon") return { error: "Validez le message avant de le marquer envoyé." };
  const maj: Record<string, unknown> = { statut };
  if (statut === "valide") maj.valide_le = new Date().toISOString();
  if (statut === "envoye") maj.envoye_le = new Date().toISOString();
  if (corps !== undefined && avant?.statut === "brouillon") maj.corps = corps;
  const { error } = await c.supabase.from("terrain_messages").update(maj).eq("id", id);
  if (error) return { error: error.message };
  revalider(sessionId);
  return {};
}

export async function supprimerMessage(sessionId: string, id: number): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const { error } = await c.supabase.from("terrain_messages").delete().eq("id", id).eq("statut", "brouillon");
  if (error) return { error: error.message };
  revalider(sessionId);
  return {};
}

// ─── Journal d'événements terrain (§34) ───────────────────────────────────────
// Les événements ne modifient jamais les heures (calculées uniquement par
// lib/operations/terrain/heures.ts) : aucune écriture ici ne touche
// terrain_presences, terrain_postes, terrain_epreuves ni terrain_volant.

const MIGRATION_34_ABSENTE = "Migration §34 non appliquée : journal des événements indisponible.";

/** Détecte l'absence de la table (migration §34 non appliquée) sans dépendre d'un driver précis. */
function estTableAbsente(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const m = error.message ?? "";
  return /terrain_evenements/i.test(m) && /(does not exist|could not find|schema cache)/i.test(m);
}

export interface SaisieEvenement {
  jour: string;
  cleEpreuve?: string | null;
  type: TypeEvenement;
  surveillantId?: number | null;
  remplacantId?: number | null;
  debut?: string | null;
  fin?: string | null;
  description?: string | null;
  visibleClient?: boolean;
}

/** Valide et normalise une saisie d'événement (bornes de session, horaires, type). */
async function validerSaisieEvenement(
  supabase: Awaited<ReturnType<typeof createClient>>,
  sessionId: string,
  input: SaisieEvenement,
): Promise<{ error: string } | { session: { dateDebut: string; dateFin: string; missionId: number | null }; debut: string | null; fin: string | null }> {
  if (!TYPES_EVENEMENT.includes(input.type)) return { error: "Type d'événement invalide." };
  const { data: sess } = await supabase.from("terrain_sessions").select("date_debut, date_fin, mission_id").eq("id", sessionId).maybeSingle();
  if (!sess) return { error: "Session introuvable." };
  if (input.jour < String(sess.date_debut) || input.jour > String(sess.date_fin)) {
    return { error: "Le jour de l'événement est hors des dates de la session." };
  }
  let debut: string | null = null;
  let fin: string | null = null;
  if (input.debut) {
    debut = normaliserHeure(input.debut);
    if (!debut) return { error: `Heure de début illisible : « ${input.debut} ».` };
  }
  if (input.fin) {
    fin = normaliserHeure(input.fin);
    if (!fin) return { error: `Heure de fin illisible : « ${input.fin} ».` };
  }
  if (debut && fin && dureeMin(debut, fin) <= 0) return { error: "L'heure de fin doit être après l'heure de début." };
  return { session: { dateDebut: String(sess.date_debut), dateFin: String(sess.date_fin), missionId: (sess.mission_id as number | null) ?? null }, debut, fin };
}

export async function ajouterEvenement(sessionId: string, input: SaisieEvenement): Promise<Resultat<{ id: number }>> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const v = await validerSaisieEvenement(c.supabase, sessionId, input);
  if ("error" in v) return { error: v.error };
  const { data, error } = await c.supabase
    .from("terrain_evenements")
    .insert({
      session_id: sessionId, org_id: c.org_id, jour: input.jour, cle_epreuve: input.cleEpreuve || null, type: input.type,
      surveillant_id: input.surveillantId || null, remplacant_id: input.remplacantId || null,
      debut: v.debut, fin: v.fin, description: input.description?.trim() || null,
      visible_client: input.visibleClient ?? false, created_by: c.userId,
    })
    .select("id")
    .single();
  if (error) return { error: estTableAbsente(error) ? MIGRATION_34_ABSENTE : error.message };
  await journaliser(c.supabase, {
    missionId: v.session.missionId,
    objet: `Terrain — événement (${input.type}) ajouté au journal (${input.jour})`,
    nouvelle: input.description ?? null,
    orgId: c.org_id,
  });
  revalider(sessionId);
  return { data: { id: Number(data.id) } };
}

export async function modifierEvenement(sessionId: string, id: number, input: SaisieEvenement): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const v = await validerSaisieEvenement(c.supabase, sessionId, input);
  if ("error" in v) return { error: v.error };
  const { error } = await c.supabase
    .from("terrain_evenements")
    .update({
      jour: input.jour, cle_epreuve: input.cleEpreuve || null, type: input.type,
      surveillant_id: input.surveillantId || null, remplacant_id: input.remplacantId || null,
      debut: v.debut, fin: v.fin, description: input.description?.trim() || null,
      visible_client: input.visibleClient ?? false,
    })
    .eq("id", id)
    .eq("session_id", sessionId);
  if (error) return { error: estTableAbsente(error) ? MIGRATION_34_ABSENTE : error.message };
  await journaliser(c.supabase, {
    missionId: v.session.missionId,
    objet: `Terrain — événement (${input.type}) modifié au journal (${input.jour})`,
    nouvelle: input.description ?? null,
    orgId: c.org_id,
  });
  revalider(sessionId);
  return {};
}

export async function supprimerEvenement(sessionId: string, id: number): Promise<Resultat> {
  if (sessionId.startsWith("demo")) return { error: DEMO };
  const c = await contexte();
  if ("error" in c) return { error: c.error };
  const { error } = await c.supabase.from("terrain_evenements").delete().eq("id", id).eq("session_id", sessionId);
  if (error) return { error: estTableAbsente(error) ? MIGRATION_34_ABSENTE : error.message };
  await journaliser(c.supabase, { missionId: await missionDe(c.supabase, sessionId), objet: `Terrain — événement #${id} retiré du journal`, orgId: c.org_id });
  revalider(sessionId);
  return {};
}
