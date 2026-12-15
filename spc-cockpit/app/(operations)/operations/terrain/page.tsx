export const dynamic = "force-dynamic";

import Link from "next/link";
import { MapPin, ChevronRight, Info } from "lucide-react";
import { PageHeader } from "@/components/ops/shell";
import { NouvelleSession } from "@/components/ops/terrain/NouvelleSession";
import { listerSessionsTerrain } from "@/lib/operations/terrain/donnees";
import { getMissions, getSurveillants } from "@/lib/operations/queries";
import { dateCourte } from "@/lib/operations/terrain";

const STATUT: Record<string, { label: string; cls: string }> = {
  en_preparation: { label: "En préparation", cls: "bg-amber-50 text-amber-700 ring-amber-600/15" },
  en_cours: { label: "En cours", cls: "bg-sky-50 text-sky-700 ring-sky-600/15" },
  terminee: { label: "Terminée", cls: "bg-emerald-50 text-emerald-700 ring-emerald-600/15" },
  archivee: { label: "Archivée", cls: "bg-slate-100 text-slate-600 ring-slate-500/15" },
};

export default async function TerrainPage() {
  const [{ demo, sessions }, surveillants, missions] = await Promise.all([listerSessionsTerrain(), getSurveillants(), getMissions()]);

  return (
    <div className="p-5 md:p-7 w-full max-w-[1560px] mx-auto pb-16">
      <PageHeader
        page="Sessions terrain"
        title="Sessions terrain"
        subtitle="Planning client versionné, présence, heures, convocations et comptes rendus — une session par client et par période."
        icon={<MapPin className="w-4 h-4" />}
        actions={
          <NouvelleSession
            demo={demo}
            personnes={surveillants.map((s) => ({ id: s.id, nom: s.nom }))}
            missions={missions.map((m) => ({ id: m.id, label: `${m.reference} — ${m.client}` }))}
          />
        }
      />

      {demo && (
        <div role="status" className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          <Info className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>Données de démonstration fictives : la migration <code className="font-mono">31_terrain-sessions.sql</code> n&apos;est pas encore appliquée sur cette base.</span>
        </div>
      )}

      {sessions.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-[13px] text-slate-500">
          Aucune session. Créez-en une, puis importez le planning Excel transmis par le client.
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {sessions.map((s) => {
            const st = STATUT[s.statut] ?? STATUT.en_preparation;
            return (
              <li key={s.id}>
                <Link
                  href={`/operations/terrain/${s.id}`}
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:border-indigo-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold text-slate-900 truncate">{s.client}</div>
                    <div className="text-[12.5px] text-slate-500 mt-0.5">{dateCourte(s.dateDebut)} → {dateCourte(s.dateFin)}{s.site ? ` · ${s.site}` : ""}</div>
                    <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                      <span className={`inline-flex items-center text-[11px] font-semibold px-2.5 py-1 rounded-full ring-1 ring-inset ${st.cls}`}>{st.label}</span>
                      <span className="text-[11.5px] text-slate-500">Référence : <strong className="text-slate-700">{s.reference ?? "aucune version validée"}</strong></span>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-indigo-500 flex-shrink-0" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
