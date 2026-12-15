export const dynamic = "force-dynamic";

import Link from "next/link";
import { getMissions, getSurveillants, getAffectations } from "@/lib/operations/queries";
import { PresenceBoard } from "@/components/ops/PresenceBoard";
import { PresenceJour } from "@/components/ops/terrain/PresenceJour";
import { Kpi } from "@/components/ops/Kpi";
import { dateFR } from "@/lib/operations/format";
import { chargerDossierTerrain, sessionTerrainDuJour } from "@/lib/operations/terrain/donnees";
import { dateLongue } from "@/lib/operations/terrain";
import { CheckCircle2, XCircle, Clock, MapPin } from "lucide-react";
import { PageHeader } from "@/components/ops/shell";

export default async function PresencePage() {
  // Une session terrain couvre aujourd'hui : l'émargement se fait créneau par créneau,
  // sur la version validée du planning (salles, horaires, remplacements, durées réelles).
  const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const sessionId = await sessionTerrainDuJour(aujourdhui);
  const dossier = sessionId ? await chargerDossierTerrain(sessionId) : null;
  if (dossier?.reference) {
    const jours = [...new Set(dossier.reference.epreuves.map((e) => e.jour))].sort();
    const jour = jours.includes(aujourdhui) ? aujourdhui : (jours.find((j) => j > aujourdhui) ?? jours[jours.length - 1]);
    return (
      <div className="p-5 md:p-7 w-full max-w-[1560px] mx-auto pb-16">
        <PageHeader
          page="Présence"
          title="Suivi des présences"
          subtitle={<>Émargement des surveillants — {dossier.session.client} · <span className="first-letter:uppercase inline-block">{dateLongue(jour)}</span> · planning {dossier.reference.code}</>}
          actions={
            <Link href={`/operations/terrain/${dossier.session.id}?onglet=presence&jour=${jour}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
              <MapPin className="w-4 h-4" aria-hidden /> Ouvrir la session terrain
            </Link>
          }
        />
        <PresenceJour key={jour} dossier={dossier} jourInitial={jour} />
      </div>
    );
  }

  const [missions, surveillants, affectations] = await Promise.all([
    getMissions(), getSurveillants(), getAffectations(),
  ]);

  const active = missions.find((m) => m.statut === "En cours") ?? missions.find((m) => m.statut === "Validée") ?? missions.find((m) => m.statut === "Planifiée");
  const rows = active ? affectations.filter((a) => a.missionId === active.id) : [];

  const presents = rows.filter((a) => a.presence === "Présent").length;
  const absents = rows.filter((a) => a.presence === "Absent").length;
  const attente = rows.filter((a) => a.presence === "En attente").length;

  return (
    <div className="p-5 md:p-7 w-full max-w-[1560px] mx-auto pb-16">
      <PageHeader
        page="Présence"
        title="Suivi des présences"
        subtitle={`Émargement numérique des surveillants${active ? ` — ${active.client}, ${dateFR(active.dateMission)}` : ""}`}
      />

      <div className="grid grid-cols-3 gap-3.5 mb-5">
        <Kpi variant="vivid" accent="emerald" label="Présents" value={String(presents)} sub="émargés" icon={<CheckCircle2 className="w-4 h-4" />} />
        <Kpi variant="vivid" accent="red" label="Absents" value={String(absents)} sub="signalés" icon={<XCircle className="w-4 h-4" />} />
        <Kpi variant="vivid" accent="amber" label="En attente" value={String(attente)} sub="pas encore émargés" icon={<Clock className="w-4 h-4" />} />
      </div>

      <PresenceBoard affectations={rows} surveillants={surveillants} />
    </div>
  );
}
