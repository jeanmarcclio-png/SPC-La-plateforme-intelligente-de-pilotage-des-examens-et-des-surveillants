"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, X } from "lucide-react";
import { Button } from "@/components/ops/Button";
import { showToast } from "@/components/Toast";
import { importerPlanning } from "@/app/actions/terrain";
import type { DossierTerrain } from "@/lib/operations/terrain/donnees";
import { lirePlanningClient, resoudreNoms, prenom, type FeuilleBrute, type PlanningImporte } from "@/lib/operations/terrain";
import { Pastille, champ } from "./ui";

/** Écritures courtes du coordinateur : « CLIO Jean-Marc » → jmc, jm clio, jean marc. */
export function aliasDe(nom?: string): string[] {
  if (!nom) return [];
  const p = prenom(nom);
  const nomFamille = nom.replace(p, "").trim();
  const initialesPrenom = p.split(/[\s-]+/).map((x) => x[0]).join("");
  return [`${initialesPrenom}${nomFamille[0] ?? ""}`, `${initialesPrenom} ${nomFamille}`, p].map((s) => s.toLowerCase());
}

export function ImportPlanning({ dossier, onFermer }: { dossier: DossierTerrain; onFermer: () => void }) {
  const { session, personnes, versions } = dossier;
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [fichier, setFichier] = useState<string>("");
  const [planning, setPlanning] = useState<PlanningImporte | null>(null);
  const [code, setCode] = useState("");
  const [creer, setCreer] = useState(true);
  const [enCours, setEnCours] = useState(false);

  const coordNom = personnes.find((p) => p.id === session.coordinateurId)?.nom;
  const resolu = useMemo(
    () => (planning ? resoudreNoms(planning, personnes, { coordinateurId: session.coordinateurId }) : null),
    [planning, personnes, session.coordinateurId],
  );

  async function lire(f: File) {
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
      const feuilles: FeuilleBrute[] = wb.SheetNames.map((nom, i) => ({
        nom,
        masquee: Boolean(wb.Workbook?.Sheets?.[i]?.Hidden),
        lignes: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[nom], { header: 1, raw: true, defval: null }),
      }));
      const p = lirePlanningClient(feuilles, { dateDebut: session.dateDebut, dateFin: session.dateFin, aliasCoordinateur: aliasDe(coordNom) });
      if (!p.epreuves.length) {
        showToast("Aucune épreuve reconnue : vérifiez les colonnes (Jour, Date, Début, Fin, Formation, Salle…).", "error");
        return;
      }
      setFichier(f.name);
      setPlanning(p);
      setCode(f.name.match(/V\d+(?:_V\d+)?/i)?.[0]?.toUpperCase() ?? `V${versions.length + 1}`);
    } catch {
      showToast("Fichier illisible. Importez le tableau Excel (.xlsx) du client.", "error");
    }
  }

  async function importer() {
    if (!planning) return;
    setEnCours(true);
    const r = await importerPlanning(session.id, planning, { code, sourceFichier: fichier, creerInconnus: creer });
    setEnCours(false);
    if (r.error) return showToast(r.details?.length ? `${r.error} ${r.details.join(", ")}` : r.error, "error");
    showToast(`Planning importé en version provisoire ${code}${r.data!.crees.length ? ` · ${r.data!.crees.length} surveillant(s) créé(s)` : ""}`);
    onFermer();
    router.push(`?onglet=planning&version=${r.data!.versionId}`);
    router.refresh();
  }

  const heures = planning ? planning.epreuves.length : 0;

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white shadow-sm p-4 md:p-5" aria-labelledby="titre-import">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 id="titre-import" className="text-[14px] font-bold text-slate-900">Importer le planning du client</h2>
          <p className="text-[12.5px] text-slate-500 mt-0.5">Le fichier devient une version <strong>provisoire</strong> : rien ne change pour l&apos;équipe tant que vous ne l&apos;avez pas validée.</p>
        </div>
        <button type="button" onClick={onFermer} aria-label="Fermer" className="p-1.5 rounded-lg hover:bg-slate-100"><X className="w-4 h-4" /></button>
      </div>

      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) lire(f); }}
        className="w-full rounded-xl border-2 border-dashed border-slate-200 hover:border-indigo-300 bg-slate-50/60 px-4 py-6 text-center"
      >
        <FileSpreadsheet className="w-6 h-6 mx-auto text-indigo-500" />
        <div className="mt-1.5 text-[13px] font-semibold text-slate-700">{fichier || "Déposer ou choisir le fichier .xlsx"}</div>
        <div className="text-[11.5px] text-slate-500">Colonnes attendues : Jour, Date, Début, Fin, Formation, Salle, Étudiants, Nb, Surveillant 1, Surveillant 2, Informations</div>
      </button>
      <input ref={input} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) lire(f); e.target.value = ""; }} />

      {planning && resolu && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <Pastille ton="accent">{heures} épreuves</Pastille>
            <Pastille ton="info">{planning.volant.length} créneaux volant</Pastille>
            <Pastille ton="neutre">{planning.noms.length} noms</Pastille>
            {planning.anomalies.length > 0 && <Pastille ton="attention">{planning.anomalies.length} anomalie(s) corrigée(s) ou ignorée(s)</Pastille>}
            {resolu.inconnus.length > 0 && <Pastille ton="critique">{resolu.inconnus.length} nom(s) absent(s) de l&apos;annuaire</Pastille>}
          </div>
          {planning.anomalies.length > 0 && (
            <details className="text-[12.5px] text-amber-800">
              <summary className="cursor-pointer font-semibold">Anomalies du fichier</summary>
              <ul className="mt-1 list-disc pl-5 space-y-0.5">{planning.anomalies.map((a, i) => <li key={i}>{a.feuille}, ligne {a.ligne} : {a.message}</li>)}</ul>
            </details>
          )}
          {resolu.inconnus.length > 0 && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-[12.5px] text-rose-900">
              <p className="font-semibold">Absents de l&apos;annuaire : {resolu.inconnus.join(", ")}</p>
              <label className="mt-1.5 flex items-center gap-2">
                <input type="checkbox" checked={creer} onChange={(e) => setCreer(e.target.checked)} />
                Les créer comme nouveaux surveillants (affichés en bleu gras sur cette session)
              </label>
            </div>
          )}
          <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
            <label className="text-[12px] font-semibold text-slate-600 sm:w-48">Code de version<input className={champ} value={code} onChange={(e) => setCode(e.target.value)} /></label>
            <Button disabled={enCours || !code.trim() || (resolu.inconnus.length > 0 && !creer)} onClick={importer}>
              {enCours ? "Import…" : "Créer la version provisoire"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
