"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ops/Button";
import { majMembreEquipe, retirerException } from "@/app/actions/terrain";
import type { DossierTerrain } from "@/lib/operations/terrain/donnees";
import { dateCourte, joursEntre, type MembreEquipe } from "@/lib/operations/terrain";
import { NomPersonne, champ, useAgir } from "./ui";

export function Equipe({ dossier }: { dossier: DossierTerrain }) {
  const { session, reference, personnes, equipe, exceptions } = dossier;
  const { enCours, agir } = useAgir();
  const jours = joursEntre(session.dateDebut, session.dateFin).filter((j) => ![0, 6].includes(new Date(j + "T12:00:00Z").getUTCDay()));
  const nomDe = (id: number) => personnes.find((p) => p.id === id)?.nom ?? `#${id}`;

  const ids = useMemo(() => {
    const s = new Set<number>(equipe.map((m) => m.surveillantId));
    for (const e of reference?.epreuves ?? []) for (const p of e.postes) if (p.surveillantId != null && p.surveillantId !== session.coordinateurId) s.add(p.surveillantId);
    return [...s].sort((a, b) => nomDe(a).localeCompare(nomDe(b), "fr"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipe, reference, session.coordinateurId, personnes]);
  const membre = (id: number): MembreEquipe => equipe.find((m) => m.surveillantId === id) ?? { surveillantId: id, nouveau: false, indisponibilites: [] };

  return (
    <div className="space-y-4">
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden" aria-labelledby="titre-equipe">
        <div className="px-4 pt-4 pb-3">
          <h2 id="titre-equipe" className="text-[14px] font-bold text-slate-900">Équipe de la session</h2>
          <p className="text-[12px] text-slate-500">Nouveaux (en bleu gras), covoiturages (mêmes jours, salles différentes) et indisponibilités : pris en compte par les contrôles avant validation.</p>
        </div>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[880px] text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
              <tr>
                <th scope="col" className="text-left font-semibold px-4 py-2.5">Surveillant</th>
                <th scope="col" className="text-center font-semibold px-3 py-2.5">Nouveau</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">Covoiturage</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">Indisponible le</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">Note</th>
              </tr>
            </thead>
            <tbody>
              {ids.map((id) => <LigneMembre key={id} m={membre(id)} nom={nomDe(id)} jours={jours} sessionId={session.id} />)}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4" aria-labelledby="titre-exceptions">
        <h2 id="titre-exceptions" className="text-[14px] font-bold text-slate-900">Exceptions accordées</h2>
        <p className="text-[12px] text-slate-500 mb-2">Dérogations à la règle « 1h entre deux créneaux » ou déplacements d&apos;une salle à l&apos;autre, accordées depuis les contrôles du planning.</p>
        {exceptions.length === 0 ? <p className="text-[12.5px] text-slate-500">Aucune exception.</p> : (
          <ul className="divide-y divide-slate-100">
            {exceptions.map((x) => (
              <li key={`${x.surveillantId}${x.jour}`} className="py-2 flex items-center justify-between gap-3 text-[12.5px]">
                <span><strong>{nomDe(x.surveillantId)}</strong> · {dateCourte(x.jour)}{x.motif ? ` — ${x.motif}` : ""}</span>
                <Button size="sm" variant="ghost" disabled={enCours} onClick={() => agir(() => retirerException(session.id, x.surveillantId, x.jour), "Exception retirée")}>Retirer</Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function LigneMembre({ m, nom, jours, sessionId }: { m: MembreEquipe; nom: string; jours: string[]; sessionId: string }) {
  const { enCours, agir } = useAgir();
  const [covoit, setCovoit] = useState(m.covoiturage ?? "");
  const [note, setNote] = useState(m.note ?? "");
  const maj = (champs: Parameters<typeof majMembreEquipe>[2]) => agir(() => majMembreEquipe(sessionId, m.surveillantId, champs), "Équipe mise à jour");

  return (
    <tr className="border-t border-slate-100 align-middle">
      <td className="px-4 py-2"><NomPersonne nom={nom} nouveau={m.nouveau} /></td>
      <td className="px-3 py-2 text-center">
        <input type="checkbox" aria-label={`${nom} nouveau sur la session`} checked={m.nouveau} disabled={enCours} onChange={(e) => maj({ nouveau: e.target.checked })} className="w-4 h-4 accent-blue-700" />
      </td>
      <td className="px-3 py-2 w-[170px]">
        <input aria-label={`Covoiturage de ${nom}`} className={champ} value={covoit} placeholder="ex. Voiture 1" onChange={(e) => setCovoit(e.target.value)} onBlur={() => covoit !== (m.covoiturage ?? "") && maj({ covoiturage: covoit })} />
      </td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap gap-1">
          {jours.map((j) => {
            const indispo = m.indisponibilites.includes(j);
            return (
              <button key={j} type="button" aria-pressed={indispo} disabled={enCours}
                onClick={() => maj({ indisponibilites: indispo ? m.indisponibilites.filter((x) => x !== j) : [...m.indisponibilites, j].sort() })}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold ring-1 ring-inset ${indispo ? "bg-rose-600 text-white ring-rose-600" : "bg-white text-slate-500 ring-slate-200 hover:ring-slate-300"}`}>
                {dateCourte(j)}
              </button>
            );
          })}
        </div>
      </td>
      <td className="px-3 py-2 min-w-[180px]">
        <input aria-label={`Note sur ${nom}`} className={champ} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (m.note ?? "") && maj({ note })} />
      </td>
    </tr>
  );
}
