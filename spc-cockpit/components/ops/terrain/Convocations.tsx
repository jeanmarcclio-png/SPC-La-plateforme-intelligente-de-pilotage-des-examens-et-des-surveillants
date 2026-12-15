"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Copy, MessageSquare, Mail, Save, UserCog } from "lucide-react";
import { Button } from "@/components/ops/Button";
import { enregistrerMessage } from "@/app/actions/terrain";
import type { DossierTerrain } from "@/lib/operations/terrain/donnees";
import { creneauxDe, dureeMin, formatDuree, smsConvocation, smsModification, type ContexteMessage } from "@/lib/operations/terrain";
import { HistoriqueMessages } from "./HistoriqueMessages";
import { NomPersonne, Pastille, champ, copier, useAgir } from "./ui";

type Mode = "convocation" | "modification";

export function Convocations({ dossier, ctx }: { dossier: DossierTerrain; ctx: ContexteMessage }) {
  const { session, reference, precedenteValidee, personnes, equipe, messages } = dossier;
  const { enCours, agir } = useAgir();
  const nouveaux = new Set(equipe.filter((m) => m.nouveau).map((m) => m.surveillantId));
  const [mode, setMode] = useState<Mode>("convocation");

  const membres = useMemo(() => {
    if (!reference) return [];
    const ids = new Set<number>();
    for (const e of reference.epreuves) for (const p of e.postes) if (p.surveillantId != null && p.surveillantId !== session.coordinateurId) ids.add(p.surveillantId);
    return personnes.filter((p) => ids.has(p.id)).map((p) => {
      const cr = creneauxDe(reference.epreuves, p.id);
      const modif = precedenteValidee ? smsModification(p.nom, creneauxDe(precedenteValidee.epreuves, p.id), cr, ctx) : null;
      return { ...p, creneaux: cr, minutes: cr.filter((c) => c.nature !== "renfort").reduce((s, c) => s + dureeMin(c.debut, c.fin), 0), modif };
    });
  }, [reference, precedenteValidee, personnes, session.coordinateurId, ctx]);

  const liste = mode === "modification" ? membres.filter((m) => m.modif) : membres;
  const [choisi, setChoisi] = useState<number | undefined>(liste[0]?.id);
  const courant = liste.find((m) => m.id === choisi) ?? liste[0];
  const genere = courant ? (mode === "modification" ? courant.modif ?? "" : smsConvocation(courant.nom, courant.creneaux, ctx)) : "";
  const [texte, setTexte] = useState<{ pour?: string; valeur: string }>({ valeur: "" });
  const cleCourante = `${mode}|${courant?.id}`;
  const corps = texte.pour === cleCourante ? texte.valeur : genere;

  if (!reference) {
    return <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-[13px] text-slate-500">Validez une version du planning pour générer les convocations.</p>;
  }

  const sansTel = membres.filter((m) => !m.telephone).length;
  const sansMail = membres.filter((m) => !m.email).length;
  const cci = membres.map((m) => m.email).filter(Boolean).join(", ");

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(260px,340px)_1fr]">
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden" aria-label="Surveillants">
          <div className="p-3 border-b border-slate-100">
            <div role="tablist" className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-[12px] font-semibold">
              <button role="tab" aria-selected={mode === "convocation"} onClick={() => setMode("convocation")} className={`rounded-md py-1.5 ${mode === "convocation" ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}>Convocations ({membres.length})</button>
              <button role="tab" aria-selected={mode === "modification"} disabled={!precedenteValidee} onClick={() => setMode("modification")} className={`rounded-md py-1.5 disabled:opacity-40 ${mode === "modification" ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`} title={precedenteValidee ? `Changements depuis ${precedenteValidee.code}` : "Aucune version précédente"}>
                Modifiés ({membres.filter((m) => m.modif).length})
              </button>
            </div>
          </div>
          <ul className="max-h-[560px] overflow-y-auto divide-y divide-slate-100">
            {liste.map((m) => {
              const envoye = messages.some((x) => x.surveillantId === m.id && x.type === mode && x.statut === "envoye");
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => setChoisi(m.id)} aria-current={courant?.id === m.id}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 ${courant?.id === m.id ? "bg-indigo-50" : "hover:bg-slate-50"}`}>
                    <span className="min-w-0">
                      <NomPersonne nom={m.nom} nouveau={nouveaux.has(m.id)} className="block truncate text-[13px]" />
                      <span className="text-[11.5px] text-slate-500">{m.creneaux.length} créneau(x) · {formatDuree(m.minutes)}{!m.telephone ? " · sans téléphone" : ""}</span>
                    </span>
                    {envoye && <Pastille ton="succes">envoyé</Pastille>}
                  </button>
                </li>
              );
            })}
            {liste.length === 0 && <li className="px-4 py-8 text-center text-[12.5px] text-slate-500">Aucun planning individuel modifié.</li>}
          </ul>
        </section>

        {courant && (
          <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3" aria-label={`Message pour ${courant.nom}`}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-[14px] font-bold"><NomPersonne nom={courant.nom} nouveau={nouveaux.has(courant.id)} /></h2>
                <p className="text-[12px] text-slate-500">{courant.telephone ?? "Téléphone manquant"} · {courant.email ?? "e-mail manquant"}</p>
              </div>
              <Pastille ton={mode === "modification" ? "attention" : "accent"}>{mode === "modification" ? `Modification depuis ${precedenteValidee?.code}` : `Version ${reference.code}`}</Pastille>
            </div>
            <label className="block">
              <span className="sr-only">Texte du SMS</span>
              <textarea value={corps} onChange={(e) => setTexte({ pour: cleCourante, valeur: e.target.value })} rows={14} className={`${champ} font-[inherit] leading-relaxed`} />
            </label>
            <p className="text-[11.5px] text-slate-500">{corps.length} caractères · rien n&apos;est envoyé par l&apos;application : envoyez depuis votre téléphone ou votre messagerie, puis marquez le message « envoyé ».</p>
            <div className="flex items-center gap-2 flex-wrap">
              <Button size="sm" variant="secondary" onClick={() => copier(corps, "SMS")}><Copy className="w-4 h-4" /> Copier</Button>
              {courant.telephone && (
                <a href={`sms:${courant.telephone.replace(/\s/g, "")}?body=${encodeURIComponent(corps)}`} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold bg-white text-slate-700 border border-slate-200 shadow-sm hover:bg-slate-50">
                  <MessageSquare className="w-4 h-4" /> Ouvrir dans Messages
                </a>
              )}
              {courant.email && (
                <a href={`mailto:${courant.email}?subject=${encodeURIComponent(`${session.client} – vos créneaux de surveillance`)}&body=${encodeURIComponent(corps)}`} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold bg-white text-slate-700 border border-slate-200 shadow-sm hover:bg-slate-50">
                  <Mail className="w-4 h-4" /> Ouvrir un e-mail
                </a>
              )}
              <Button size="sm" disabled={enCours || !corps.trim()} onClick={() => agir(() => enregistrerMessage(session.id, { type: mode, canal: "sms", destinataires: courant.telephone, corps, surveillantId: courant.id, versionId: reference.id }), "Brouillon enregistré")}>
                <Save className="w-4 h-4" /> Enregistrer le brouillon
              </Button>
            </div>
            <HistoriqueMessages sessionId={session.id} messages={messages.filter((m) => m.surveillantId === courant.id)} vide="Aucun message enregistré pour cette personne." compact />
          </section>
        )}
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden" aria-labelledby="titre-annuaire">
        <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 flex-wrap">
          <div>
            <h2 id="titre-annuaire" className="text-[14px] font-bold text-slate-900">Annuaire de la session</h2>
            <p className="text-[12px] text-slate-500">{membres.length} surveillant(s){sansTel ? ` · ${sansTel} sans téléphone` : ""}{sansMail ? ` · ${sansMail} sans e-mail` : ""}. Les coordonnées sont celles de la fiche surveillant (source unique).</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button size="sm" variant="secondary" disabled={!cci} onClick={() => copier(cci, "Liste Cci")}><Copy className="w-4 h-4" /> Copier la liste Cci</Button>
            <Link href="/operations/surveillants" className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-100"><UserCog className="w-4 h-4" /> Modifier les fiches</Link>
          </div>
        </div>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
              <tr>
                <th scope="col" className="text-left font-semibold px-4 py-2.5">Nom</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">Téléphone</th>
                <th scope="col" className="text-left font-semibold px-3 py-2.5">E-mail</th>
                <th scope="col" className="text-right font-semibold px-4 py-2.5">Heures prévues</th>
              </tr>
            </thead>
            <tbody>
              {[...membres].sort((a, b) => a.nom.localeCompare(b.nom, "fr")).map((m) => (
                <tr key={m.id} className="border-t border-slate-100">
                  <td className="px-4 py-2"><NomPersonne nom={m.nom} nouveau={nouveaux.has(m.id)} /></td>
                  <td className="px-3 py-2 tabular-nums">{m.telephone ? <a className="text-indigo-700 hover:underline" href={`tel:${m.telephone.replace(/\s/g, "")}`}>{m.telephone}</a> : <span className="text-rose-600">manquant</span>}</td>
                  <td className="px-3 py-2">{m.email ? <a className="text-indigo-700 hover:underline" href={`mailto:${m.email}`}>{m.email}</a> : <span className="text-rose-600">manquant</span>}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatDuree(m.minutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
