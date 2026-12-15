"use client";

import { useState } from "react";
import { FriseHoraire, FRISE_CSS, HEURES, pct } from "./FriseHoraire";
import type { FrisesData } from "@/lib/operations/frises";

type Vue = "jour" | "semaine" | "salle";
const TITRES: Record<Vue, string> = { jour: "Frise horaire — vue du jour", semaine: "Frise horaire — vue de la semaine", salle: "Frise horaire — vue par salle" };
const BLEU = "linear-gradient(90deg,#2E7BFF,#3f88ff)";
const ORANGE = "linear-gradient(90deg,#e8900c,#f5a524)"; // après-midi

function Grille({ nowPct, nowLabel, hauteur }: { nowPct?: number | null; nowLabel?: string; hauteur: number }) {
  return (
    <div className="grid">
      {HEURES.map((h, i) => <span className="h" key={h} style={{ left: `${(i / 12) * 100}%` }}>{h}</span>)}
      {[1, 3, 5, 7, 9, 11].map((i) => <span className="vg" key={i} style={{ left: `${(i / 12) * 100}%`, height: hauteur }} />)}
      {nowPct != null ? <span className="now" style={{ left: `${nowPct}%`, bottom: -hauteur }}><span className="lbl">{nowLabel}</span></span> : null}
    </div>
  );
}

const nomCourt = (nom: string) => {
  const m = nom.trim().split(/\s+/);
  return m.length > 1 ? `${m[m.length - 1]} ${m[0].charAt(0)}.` : nom;
};

/** Frise horaire avec ses trois vues (Jour / Semaine / Vue salle). Partagée par le Cockpit et la Supervision live. */
export function FriseVues({ data }: { data: FrisesData }) {
  const [vue, setVue] = useState<Vue>("jour");
  const nowPct = data.jour?.nowPct ?? null;
  const nowLabel = data.jour?.nowLabel ?? "";

  return (
    <div>
      <style dangerouslySetInnerHTML={{ __html: FRISE_CSS }} />
      <div className="fv-head">
        <span className="t">{TITRES[vue]}</span>
        <div className="fv-seg" role="tablist" aria-label="Vue de la frise">
          {(["jour", "semaine", "salle"] as Vue[]).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={vue === v} onClick={() => setVue(v)}>
              {v === "jour" ? "Jour" : v === "semaine" ? "Semaine" : "Vue salle"}
            </button>
          ))}
        </div>
      </div>

      {vue === "jour" && (data.jour
        ? <FriseHoraire timeline={data.jour} avecStyle={false} />
        : <div className="frise"><p className="vide" style={{ marginLeft: 0 }}>Aucune épreuve aujourd&apos;hui.</p></div>)}

      {vue === "semaine" && (
        <div className="frise" role="img" aria-label="Frise de la semaine, matin et après-midi par jour">
          <Grille nowPct={nowPct} nowLabel={nowLabel} hauteur={data.semaine.length * 54 + 6} />
          {data.semaine.map((j) => (
            <div className={`row${j.aujourdhui ? " today" : ""}`} key={j.jour}>
              <div className="lab"><div className="p">{j.label}{j.aujourdhui ? " ·" : ""}</div><div className="hh">{j.timeline ? `${(j.timeline.matin ?? j.timeline.apm)!.debut} – ${(j.timeline.apm ?? j.timeline.matin)!.fin}` : "—"}</div></div>
              <div className="track" style={{ height: 40 }}>
                {j.timeline?.matin ? <div className="bar demi" title={`Matin ${j.timeline.matin.debut}–${j.timeline.matin.fin}`} style={{ left: `${pct(j.timeline.matin.debut)}%`, width: `${Math.max(6, pct(j.timeline.matin.fin) - pct(j.timeline.matin.debut))}%`, background: BLEU, top: 2 }}>{j.timeline.matin.salles} salles · {j.timeline.matin.surveillants} surv.</div> : null}
                {j.timeline?.apm ? <div className="bar demi" title={`Après-midi ${j.timeline.apm.debut}–${j.timeline.apm.fin}`} style={{ left: `${pct(j.timeline.apm.debut)}%`, width: `${Math.max(6, pct(j.timeline.apm.fin) - pct(j.timeline.apm.debut))}%`, background: ORANGE, top: 21 }}>{j.timeline.apm.salles} salles · {j.timeline.apm.surveillants} surv.</div> : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {vue === "salle" && (
        <div className="frise" role="img" aria-label={`Frise par salle, ${data.salles.length} salles aujourd'hui`}>
          <Grille nowPct={nowPct} nowLabel={nowLabel} hauteur={Math.max(1, data.salles.length) * 42 + 6} />
          {data.salles.length === 0 && <p className="vide">Aucune salle aujourd&apos;hui.</p>}
          {data.salles.map((s) => (
            <div className="row" key={s.salle} style={{ marginTop: 8 }}>
              <div className="lab"><div className="p">{s.salle}</div><div className="hh">{s.creneaux.length} créneau{s.creneaux.length > 1 ? "x" : ""}</div></div>
              <div className="track" style={{ height: 34 }}>
                {s.creneaux.map((c, i) => (
                  <div key={i} className="bloc" title={`${c.debut}–${c.fin} · ${c.nom}`}
                    style={{ left: `${pct(c.debut)}%`, width: `${Math.max(3, pct(c.fin) - pct(c.debut))}%`, background: c.periode === "matin" ? BLEU : ORANGE }}>
                    {nomCourt(c.nom)}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
