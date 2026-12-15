"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ops/Button";
import { creerSessionTerrain } from "@/app/actions/terrain";
import { showToast } from "@/components/Toast";
import { champ } from "./ui";

export function NouvelleSession({ personnes, missions, demo }: { personnes: { id: number; nom: string }[]; missions: { id: number; label: string }[]; demo: boolean }) {
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const router = useRouter();

  async function soumettre(fd: FormData) {
    setEnCours(true);
    const r = await creerSessionTerrain(fd);
    setEnCours(false);
    if (r.error) return showToast(r.error, "error");
    showToast("Session créée");
    router.push(`/operations/terrain/${r.data!.id}`);
  }

  if (!ouvert) {
    return (
      <Button onClick={() => setOuvert(true)} disabled={demo} title={demo ? "Connectez Supabase pour créer une session" : undefined}>
        <Plus className="w-4 h-4" /> Nouvelle session
      </Button>
    );
  }

  return (
    <form action={soumettre} className="w-full bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between">
        <h2 className="text-[14px] font-bold text-slate-900">Nouvelle session terrain</h2>
        <button type="button" onClick={() => setOuvert(false)} className="p-1.5 rounded-lg hover:bg-slate-100" aria-label="Fermer"><X className="w-4 h-4" /></button>
      </div>
      <label className="text-[12px] font-semibold text-slate-600">Client *<input name="client" required className={champ} placeholder="ICP Reims" /></label>
      <label className="text-[12px] font-semibold text-slate-600">Site<input name="site" className={champ} placeholder="Campus de Reims" /></label>
      <label className="text-[12px] font-semibold text-slate-600 sm:col-span-2">Adresse (reprise dans les convocations)<input name="adresse" className={champ} /></label>
      <label className="text-[12px] font-semibold text-slate-600">Début *<input type="date" name="date_debut" required className={champ} /></label>
      <label className="text-[12px] font-semibold text-slate-600">Fin *<input type="date" name="date_fin" required className={champ} /></label>
      <label className="text-[12px] font-semibold text-slate-600">Coordinateur / surveillant volant
        <select name="coordinateur_id" className={champ} defaultValue="">
          <option value="">—</option>
          {personnes.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
        </select>
      </label>
      <label className="text-[12px] font-semibold text-slate-600">Mission rattachée
        <select name="mission_id" className={champ} defaultValue="">
          <option value="">—</option>
          {missions.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
        <Button type="submit" disabled={enCours}>{enCours ? "Création…" : "Créer la session"}</Button>
      </div>
    </form>
  );
}
