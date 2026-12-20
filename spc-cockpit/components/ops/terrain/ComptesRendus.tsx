"use client";

import { useMemo, useState } from "react";
import { Copy, Mail, Save } from "lucide-react";
import { Button } from "@/components/ops/Button";
import { enregistrerMessage } from "@/app/actions/terrain";
import type { DossierTerrain } from "@/lib/operations/terrain/donnees";
import { compteRendu, dateCourte, lundiDe, type ContexteMessage, type Destinataire, type Periode } from "@/lib/operations/terrain";
import { HistoriqueMessages } from "./HistoriqueMessages";
import { champ, copier, useAgir } from "./ui";

const TYPE: Record<Periode, "cr_matin" | "cr_journee" | "cr_semaine"> = { matin: "cr_matin", journee: "cr_journee", semaine: "cr_semaine" };

export function ComptesRendus({ dossier, ctx, aujourdhui }: { dossier: DossierTerrain; ctx: ContexteMessage; aujourdhui: string }) {
  const { session, reference, presences, volantReference, personnes, messages, evenements } = dossier;
  const { enCours, agir } = useAgir();
  const jours = useMemo(() => [...new Set((reference?.epreuves ?? []).map((e) => e.jour))].sort(), [reference]);
  const semaines = useMemo(() => [...new Set(jours.map(lundiDe))], [jours]);
  const [periode, setPeriode] = useState<Periode>("journee");
  const [destinataire, setDestinataire] = useState<Destinataire>("spc");
  const [jour, setJour] = useState(jours.includes(aujourdhui) ? aujourdhui : jours[jours.length - 1] ?? aujourdhui);
  const [semaine, setSemaine] = useState(lundiDe(jour));
  const [faits, setFaits] = useState("");
  const [a, setA] = useState("");
  const [edite, setEdite] = useState<{ cle: string; corps: string } | null>(null);

  const nomDe = useMemo(() => {
    const m = new Map(personnes.map((p) => [p.id, p.nom]));
    return (id: number) => m.get(id) ?? `#${id}`;
  }, [personnes]);

  const joursCouverts = periode === "semaine" ? jours.filter((j) => lundiDe(j) === semaine) : [jour];
  const cr = reference && joursCouverts.length
    ? compteRendu({
        periode, destinataire, jours: joursCouverts, epreuves: reference.epreuves, presences, volant: volantReference,
        coordinateurId: session.coordinateurId, nomDe, ctx, faits: faits.split("\n"), evenements,
      })
    : null;
  const cle = `${periode}|${destinataire}|${joursCouverts.join(",")}|${faits}`;
  const corps = edite?.cle === cle ? edite.corps : cr?.corps ?? "";

  if (!reference) {
    return <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-[13px] text-slate-500">Validez une version du planning pour rédiger les comptes rendus.</p>;
  }

  const historique = messages.filter((m) => m.type.startsWith("cr_"));
  const bouton = (actif: boolean) => `rounded-md py-1.5 px-3 ${actif ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(300px,380px)_1fr]">
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3.5" aria-label="Paramètres du compte rendu">
        <div>
          <span className="text-[12px] font-semibold text-slate-600">Période</span>
          <div role="radiogroup" className="mt-1 inline-flex rounded-lg bg-slate-100 p-1 text-[12px] font-semibold">
            {(["matin", "journee", "semaine"] as Periode[]).map((p) => (
              <button key={p} role="radio" aria-checked={periode === p} onClick={() => setPeriode(p)} className={bouton(periode === p)}>{p === "matin" ? "Matinée" : p === "journee" ? "Journée" : "Semaine"}</button>
            ))}
          </div>
        </div>
        <div>
          <span className="text-[12px] font-semibold text-slate-600">Destinataire</span>
          <div role="radiogroup" className="mt-1 inline-flex rounded-lg bg-slate-100 p-1 text-[12px] font-semibold">
            <button role="radio" aria-checked={destinataire === "spc"} onClick={() => setDestinataire("spc")} className={bouton(destinataire === "spc")}>Équipe SPC</button>
            <button role="radio" aria-checked={destinataire === "client"} onClick={() => setDestinataire("client")} className={bouton(destinataire === "client")}>Client ({session.client})</button>
          </div>
          <p className="mt-1 text-[11.5px] text-slate-500">{destinataire === "spc" ? "Inclut les heures effectuées / prévues." : "Sans données internes (heures, coûts)."}</p>
        </div>
        {periode === "semaine" ? (
          <label className="block text-[12px] font-semibold text-slate-600">Semaine
            <select className={champ} value={semaine} onChange={(e) => setSemaine(e.target.value)}>
              {semaines.map((s) => <option key={s} value={s}>Semaine du {dateCourte(s)}</option>)}
            </select>
          </label>
        ) : (
          <label className="block text-[12px] font-semibold text-slate-600">Jour
            <select className={champ} value={jour} onChange={(e) => setJour(e.target.value)}>
              {jours.map((j) => <option key={j} value={j}>{dateCourte(j)}</option>)}
            </select>
          </label>
        )}
        <label className="block text-[12px] font-semibold text-slate-600">Faits marquants <span className="font-normal text-slate-500">(un par ligne)</span>
          <textarea className={champ} rows={4} value={faits} onChange={(e) => setFaits(e.target.value)} placeholder={"Épreuve A04 prolongée d'1h à la demande de l'établissement\nVigilance renforcée sur les sorties toilettes"} />
        </label>
        <label className="block text-[12px] font-semibold text-slate-600">À (e-mails, séparés par des virgules)
          <input className={champ} value={a} onChange={(e) => setA(e.target.value)} placeholder="contact@exemple.fr" />
        </label>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3" aria-label="Aperçu du compte rendu">
        <div>
          <span className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-500">Objet</span>
          <p className="text-[13.5px] font-bold text-slate-900">{cr?.objet}</p>
        </div>
        <label className="block">
          <span className="sr-only">Corps du message</span>
          <textarea className={`${champ} leading-relaxed`} rows={16} value={corps} onChange={(e) => setEdite({ cle, corps: e.target.value })} />
        </label>
        <p className="text-[11.5px] text-slate-500">Brouillon à relire. L&apos;application n&apos;envoie rien : ouvrez l&apos;e-mail dans votre messagerie, puis marquez-le « envoyé ».</p>
        <div className="flex items-center gap-2 flex-wrap">
          <Button size="sm" variant="secondary" onClick={() => copier(corps, "Compte rendu")}><Copy className="w-4 h-4" /> Copier</Button>
          <a href={`mailto:${encodeURIComponent(a)}?subject=${encodeURIComponent(cr?.objet ?? "")}&body=${encodeURIComponent(corps)}`} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold bg-white text-slate-700 border border-slate-200 shadow-sm hover:bg-slate-50">
            <Mail className="w-4 h-4" /> Ouvrir dans la messagerie
          </a>
          <Button size="sm" disabled={enCours || !corps.trim()} onClick={() => agir(() => enregistrerMessage(session.id, { type: TYPE[periode], canal: "email", destinataires: a, objet: cr?.objet, corps, jour: joursCouverts[0], versionId: reference.id }), "Brouillon enregistré")}>
            <Save className="w-4 h-4" /> Enregistrer le brouillon
          </Button>
        </div>
        <div className="pt-2">
          <h3 className="text-[12px] font-bold uppercase tracking-wide text-slate-500 mb-1">Historique</h3>
          <HistoriqueMessages sessionId={session.id} messages={historique} vide="Aucun compte rendu enregistré." />
        </div>
      </section>
    </div>
  );
}
