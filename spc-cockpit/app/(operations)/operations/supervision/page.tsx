export const dynamic = "force-dynamic";

import { getMissions, getAffectations, getSalles, getSurveillants } from "@/lib/operations/queries";
import { analyseCouverture } from "@/lib/operations/couverture";
import { dateFR } from "@/lib/operations/format";
import { sallesDe, buildCockpitView } from "@/lib/operations/cockpit";
import { surchargerJourneeTerrain, chargerFrises } from "@/lib/operations/terrain/donnees";
import { FriseVues } from "@/components/ops/FriseVues";
import { HorlogeLive } from "@/components/ops/HorlogeLive";
import { heureParis, periodeAffichee } from "@/lib/operations/horloge";
import type { Affectation, Presence } from "@/lib/operations/types";

/**
 * SUPERVISION LIVE — écran « salle de contrôle » du jour d'examen.
 * Thème sombre assumé (mono-thème), métier surveillance : plan des salles temps
 * réel, constantes vitales, flux d'événements, chronologie du jour.
 * Branché sur la mission active + affectations + salles réelles.
 */

const CSS = `
.svl{--bg:#0a0e13;--panel:#0f151b;--panel2:#121a21;--line:#1d2731;--line2:#161e26;
  --ink:#e9eff3;--dim:#9aa8b4;--dim2:#7e8c99;--brand:#2dd4bf;--ok:#34d399;--amber:#f5a524;--alert:#ff5d5d;--ia:#a99bff;
  --mono:ui-monospace,"SF Mono","JetBrains Mono",Menlo,Consolas,monospace;
  min-height:100%;background:var(--bg);color:var(--ink);font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;
  background-image:radial-gradient(1000px 500px at 72% -10%,rgba(45,212,191,.06),transparent 60%),
    linear-gradient(var(--line2) 1px,transparent 1px),linear-gradient(90deg,var(--line2) 1px,transparent 1px);
  background-size:auto,44px 44px,44px 44px;}
.svl .mono{font-family:var(--mono);}
/* Grand format : largeur utile élargie, typographie lisible à distance (salle de contrôle). */
.svl .wrap{max-width:1560px;margin:0 auto;padding:0 28px 24px;}
@media(max-width:640px){.svl .wrap{padding:0 16px 40px;}}
.svl .ribbon{display:flex;align-items:center;gap:20px;min-height:60px;border-bottom:1px solid var(--line);flex-wrap:wrap;
  position:sticky;top:0;background:linear-gradient(180deg,var(--bg),rgba(10,14,19,.85));backdrop-filter:blur(8px);z-index:5;}
.svl .logo{display:flex;align-items:center;gap:10px;font-weight:750;letter-spacing:.02em;font-size:18px;}
.svl .logo .m{width:22px;height:22px;border-radius:6px;background:var(--brand);position:relative;box-shadow:0 0 15px rgba(45,212,191,.5);}
.svl .logo .m::after{content:"";position:absolute;top:6px;right:6px;width:7px;height:7px;border-radius:50%;background:var(--bg);}
.svl .logo span{color:var(--dim);font-weight:600;font-size:12px;letter-spacing:.14em;text-transform:uppercase;}
.svl .sess{color:var(--dim);font-size:14.5px;} .svl .sess b{color:var(--ink);font-weight:600;}
.svl .rt{margin-left:auto;display:flex;align-items:center;gap:22px;}
.svl .clock{font-family:var(--mono);font-size:22px;letter-spacing:.06em;color:var(--brand);}
.svl .live{display:inline-flex;align-items:center;gap:10px;font-size:13px;font-weight:700;letter-spacing:.14em;color:var(--alert);}
.svl .live::before{content:"";width:11px;height:11px;border-radius:50%;background:var(--alert);animation:svlBip 1.6s ease-out infinite;}
@keyframes svlBip{0%{box-shadow:0 0 0 0 rgba(255,93,93,.55);}70%{box-shadow:0 0 0 9px transparent;}100%{box-shadow:0 0 0 0 transparent;}}
.svl h2.h{font-size:12.5px;font-weight:700;letter-spacing:.22em;text-transform:uppercase;color:var(--dim);margin:16px 0 10px;}
.svl .vitals{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;}
@media(max-width:900px){.svl .vitals{grid-template-columns:repeat(2,1fr);}}
.svl .vital{border:1px solid var(--line);border-radius:14px;background:var(--panel);padding:13px 18px 12px;}
.svl .vital .k{font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--dim);}
.svl .vital .n{font-family:var(--mono);font-size:38px;font-weight:600;letter-spacing:-.02em;line-height:1;margin-top:8px;}
.svl .vital .n small{font-size:17px;color:var(--dim);}
.svl .vital .g{height:5px;border-radius:3px;background:var(--line);margin-top:10px;overflow:hidden;}
.svl .vital .g i{display:block;height:100%;border-radius:3px;transform-origin:left;animation:svlGrow 1s cubic-bezier(.2,.7,.2,1) forwards;}
.svl .vital .sub{font-size:13px;color:var(--dim);margin-top:7px;}
.svl .vital.ok .n{color:var(--ok);text-shadow:0 0 22px rgba(52,211,153,.24);}
.svl .vital.brand .n{color:var(--brand);text-shadow:0 0 22px rgba(45,212,191,.2);}
.svl .vital.amber .n{color:var(--amber);text-shadow:0 0 22px rgba(245,165,36,.2);}
.svl .vital.alert .n{color:var(--alert);text-shadow:0 0 22px rgba(255,93,93,.24);}
@keyframes svlGrow{from{transform:scaleX(0);}}
.svl .board{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:18px;margin-top:16px;align-items:start;}
@media(max-width:1100px){.svl .board{grid-template-columns:1fr;}}
.svl .panel{border:1px solid var(--line);border-radius:14px;background:var(--panel);overflow:hidden;}
.svl .panel .ph{display:flex;align-items:center;justify-content:space-between;padding:11px 16px;border-bottom:1px solid var(--line2);flex-wrap:wrap;gap:10px;}
.svl .panel .ph .t{font-size:12.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--dim);}
.svl .panel .ph .leg{display:flex;gap:14px;font-size:12.5px;color:var(--dim);flex-wrap:wrap;}
.svl .panel .ph .leg i{display:inline-flex;align-items:center;gap:8px;font-style:normal;}
.svl .panel .ph .leg i::before{content:"";width:10px;height:10px;border-radius:3px;}
.svl .leg .lo::before{background:var(--ok);} .svl .leg .la::before{background:var(--amber);} .svl .leg .lv::before{background:var(--dim2);}
.svl .rooms{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;padding:14px;}
@media(max-width:560px){.svl .rooms{padding:12px;}}
.svl .room{border:1px solid var(--line);border-radius:10px;padding:11px 12px;background:var(--panel2);position:relative;min-height:88px;}
.svl .room .code{font-family:var(--mono);font-size:18px;font-weight:600;}
.svl .room .cap{font-size:13px;color:var(--dim);margin-top:3px;}
/* Statut : pastille + libellé texte (le statut ne repose plus sur la seule couleur — WCAG 1.4.1). */
.svl .room .top{display:flex;align-items:center;justify-content:space-between;gap:6px 10px;flex-wrap:wrap;}
.svl .room .stat{display:inline-flex;align-items:center;gap:5px;font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--dim);}
.svl .room .st{width:10px;height:10px;border-radius:50%;flex:none;}
.svl .room .surv{font-family:var(--mono);font-size:12px;color:var(--dim);margin-top:5px;}
.svl .room.ok{border-color:color-mix(in srgb,var(--ok) 40%,var(--line));} .svl .room.ok .st{background:var(--ok);box-shadow:0 0 8px var(--ok);} .svl .room.ok .stat{color:var(--ok);}
.svl .room.warn{border-color:color-mix(in srgb,var(--amber) 46%,var(--line));background:color-mix(in srgb,var(--amber) 8%,var(--panel2));} .svl .room.warn .st{background:var(--amber);box-shadow:0 0 8px var(--amber);} .svl .room.warn .stat{color:var(--amber);}
.svl .room.warn .surv{color:var(--amber);}
.svl .room.wait .st{background:var(--dim2);}
.svl .room.abs{border-color:color-mix(in srgb,var(--alert) 50%,var(--line));background:color-mix(in srgb,var(--alert) 8%,var(--panel2));} .svl .room.abs .st{background:var(--alert);box-shadow:0 0 8px var(--alert);} .svl .room.abs .stat{color:var(--alert);}
.svl .room .who{font-size:14px;color:var(--ink);margin-top:6px;line-height:1.25;}
.svl .room .who > div + div{margin-top:5px;}
.svl .room .who span{display:block;font-family:var(--mono);font-size:12.5px;color:var(--dim);margin-top:1px;}
.svl .leg .lw::before{background:var(--dim2);} .svl .leg .lx::before{background:var(--alert);}
.svl .room .tag{font-size:11px;color:var(--brand);font-weight:700;letter-spacing:.06em;margin-top:4px;}
.svl .feed{max-height:640px;overflow:auto;}
.svl .ev{display:flex;gap:11px;padding:10px 16px;border-bottom:1px solid var(--line2);font-size:14px;}
.svl .ev:last-child{border-bottom:0;}
.svl .ev .ts{font-family:var(--mono);color:var(--dim2);flex:none;font-size:12px;padding-top:2px;}
.svl .ev .d{width:9px;height:9px;border-radius:50%;margin-top:5px;flex:none;}
.svl .ev.a .d{background:var(--alert);box-shadow:0 0 7px var(--alert);} .svl .ev.w .d{background:var(--amber);} .svl .ev.o .d{background:var(--ok);} .svl .ev.i .d{background:var(--ia);}
.svl .ev .tx{line-height:1.35;} .svl .ev .tx b{font-weight:640;} .svl .ev.i .tx em{color:var(--ia);font-style:normal;font-weight:600;}
.svl .timeline{border:1px solid var(--line);border-radius:14px;background:var(--panel);margin-top:16px;padding:0;overflow:hidden;}
.svl .timeline .th{padding:18px 22px 0;font-size:13.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--dim);margin-bottom:15px;}
/* Frise partagée avec le Cockpit : agrandie ici uniquement (géométrie des pistes inchangée). */
@media(min-width:641px){
.svl .fv-head{padding:10px 16px;}
.svl .fv-head .t{font-size:12.5px;}
.svl .fv-seg button{font-size:12.5px;padding:6px 14px;}
.svl .frise{padding:12px 16px 12px;}
.svl .frise .grid{margin-left:116px;height:18px;}
.svl .frise .grid .h{font-size:11.5px;}
.svl .frise .grid .vg{top:18px;}
.svl .frise .row .lab{width:116px;}
.svl .frise .row{margin-top:8px;}
.svl .frise .row .lab .p{font-size:12px;}
.svl .frise .row .lab .hh{font-size:12px;}
.svl .frise .bar{font-size:12.5px;}
.svl .frise .bar.demi{font-size:11.5px;}
.svl .frise .bloc{font-size:12px;}
.svl .frise .now .lbl{font-size:11px;top:-20px;}
.svl .frise .vide{font-size:13px;margin-left:116px;}
}
/* Mobile : une heure sur deux pour éviter le chevauchement des repères. */
@media(max-width:640px){.svl .frise .grid .h:nth-child(2n){display:none;}}
.svl .foot{margin-top:12px;font-size:12.5px;color:var(--dim);}
.svl .foot b{color:var(--ink);}
@media(prefers-reduced-motion:reduce){.svl *{animation:none!important;}.svl .vital .g i{transform:none;}}
`;

const STATUT_LIBELLE: Record<"ok" | "wait" | "abs" | "warn", string> = {
  ok: "Présent", wait: "À pointer", abs: "Absent", warn: "Sous-effectif",
};

function toMin(t?: string | null): number | null {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export default async function SupervisionPage() {
  const [missionsBrutes, affectationsBrutes, salles, surveillants] = await Promise.all([
    getMissions(), getAffectations(), getSalles(), getSurveillants(),
  ]);
  // Heure de Paris (le serveur tourne en UTC).
  const now = new Date();
  const aujourdhui = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const nowClock = heureParis(now);
  const nowMin = (toMin(nowClock.slice(0, 5)) ?? 0);
  // Session terrain en cours : la journée réelle (planning validé + présences) fait foi.
  const { missions, affectations, jourLabel } = await surchargerJourneeTerrain(missionsBrutes, affectationsBrutes, aujourdhui);
  const salleByNom = new Map(salles.map((s) => [s.nom.trim(), s]));
  const nomDe = new Map(surveillants.map((s) => [s.id, s.nom]));

  const mission = missions.find((m) => m.statut === "En cours")
    ?? missions.find((m) => m.statut === "Validée")
    ?? missions.find((m) => m.statut === "Planifiée")
    ?? missions[0];

  const rows = affectations.filter((a) => mission && a.missionId === mission.id);
  const actifs = rows.filter((a) => a.matin || a.apm || a.matinCreneaux?.length || a.apmCreneaux?.length);
  const deployes = new Set(actifs.map((a) => a.surveillantId)).size;
  const requis = mission?.nbSurveillants ?? deployes;
  const couv = analyseCouverture({ requis, affectes: deployes });
  const renforts = couv.manque;

  // Salles réellement tenues (créneaux matin + après-midi), volant exclu.
  const estVolant = (a: Affectation) => /volant/i.test(a.roleMission ?? "");
  const sallesMatin = new Set(actifs.flatMap((a) => sallesDe(a, "matin")));
  const sallesApm = new Set(actifs.flatMap((a) => sallesDe(a, "apm")));
  const sallesJour = new Set([...sallesMatin, ...sallesApm]);

  // Plan « temps réel » : la demi-journée en cours (bascule à 12h30), ou l'autre s'il n'y a pas d'épreuve sur celle-ci.
  const { periode, etat: periodeEtat } = periodeAffichee(nowMin, sallesMatin.size, sallesApm.size);
  const periodeLabel = `${periode === "matin" ? "Matin" : "Après-midi"}${periodeEtat ? ` (${periodeEtat})` : ""}`;
  type Occupant = { nom: string; debut: string; fin: string; presence: Presence };
  const parSalle = new Map<string, Occupant[]>();
  for (const a of actifs) {
    const list = periode === "matin" ? a.matinCreneaux : a.apmCreneaux;
    for (const c of list ?? []) {
      const code = c.salle?.trim();
      if (!code) continue;
      const occ = parSalle.get(code) ?? [];
      occ.push({ nom: nomDe.get(a.surveillantId) ?? `#${a.surveillantId}`, debut: c.debut, fin: c.fin, presence: c.presence ?? a.presence });
      parSalle.set(code, occ);
    }
  }
  const roomList = [...parSalle.entries()].map(([code, occ]) => {
    const meta = salleByNom.get(code);
    occ.sort((x, y) => (x.debut < y.debut ? -1 : 1));
    const surv = new Set(occ.map((o) => o.nom)).size;
    const req = meta?.nbSurveillants ?? 1;
    const status: "ok" | "wait" | "abs" | "warn" =
      occ.some((o) => o.presence === "Absent") ? "abs"
      : surv < req ? "warn"
      : occ.every((o) => o.presence === "Présent") ? "ok" : "wait";
    return { code, occ, surv, req, cap: meta?.capacite, pmr: meta?.pmr, tt: meta?.tiersTemps, status };
  }).sort((a, b) => a.code.localeCompare(b.code));

  const sallesCouvertes = roomList.filter((r) => r.status === "ok" || r.status === "wait").length;
  const sousEffectif = roomList.filter((r) => r.status === "warn");
  const absences = roomList.filter((r) => r.status === "abs");
  const sansSalle = actifs.filter((a) => !estVolant(a) && !sallesDe(a, "matin").length && !sallesDe(a, "apm").length).length;
  const alertesN = sousEffectif.length + absences.length + (sansSalle > 0 ? 1 : 0);

  // Frise du jour : même calcul et même rendu que le Cockpit opérationnel.
  const vue = buildCockpitView({ missions, affectations, surveillants, salles, now, jourLabel });
  const frises = vue.demo ? null : await chargerFrises({ missions: missionsBrutes, affectations: affectationsBrutes, surveillants, salles, aujourdhui, now });

  // Flux d'événements dérivé du réel (sans invention de faits).
  type Ev = { c: "a" | "w" | "o" | "i"; t: string; tx: React.ReactNode };
  const feed: Ev[] = [];
  // Toutes les salles de la demi-journée y figurent, une ligne chacune, les alertes en tête.
  const occupants = (r: (typeof roomList)[number], filtre?: Presence) => r.occ.filter((o) => !filtre || o.presence === filtre).map((o) => o.nom).join(", ");
  for (const r of absences) feed.push({ c: "a", t: r.code, tx: <><b>{r.code}</b> — absence signalée ({occupants(r, "Absent")}).</> });
  for (const r of sousEffectif) feed.push({ c: "a", t: r.code, tx: <><b>{r.code}</b> — sous-effectif ({r.surv}/{r.req} surveillants).</> });
  if (sansSalle > 0) feed.push({ c: "w", t: "SALLE", tx: <>{sansSalle} surveillant(s) sans salle affectée.</> });
  if (renforts > 0) feed.push({ c: "i", t: "IA", tx: <><em>IA</em> — {renforts} renfort(s) recommandé(s) pour atteindre 100 % de couverture.</> });
  for (const r of roomList.filter((x) => x.status === "wait")) feed.push({ c: "w", t: r.code, tx: <><b>{r.code}</b> — en attente de pointage ({occupants(r)}).</> });
  for (const r of roomList.filter((x) => x.status === "ok")) feed.push({ c: "o", t: r.code, tx: <><b>{r.code}</b> — présence confirmée ({occupants(r)}).</> });
  for (const r of roomList.filter((x) => x.tt)) feed.push({ c: "w", t: r.code, tx: <><b>{r.code}</b> — tiers-temps activé.</> });
  for (const r of roomList.filter((x) => x.pmr)) feed.push({ c: "o", t: r.code, tx: <><b>{r.code}</b> — aménagement PMR en place.</> });

  return (
    <div className="svl">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="ribbon">
        <div className="wrap" style={{ display: "flex", alignItems: "center", gap: "20px 28px", width: "100%", minHeight: "60px", flexWrap: "wrap", paddingBottom: 0 }}>
          <span className="logo"><span className="m" />Survéo <span>Supervision live</span></span>
          <span className="sess">Session <b>{mission?.client ?? "—"}</b> · {jourLabel ?? (mission?.dateMission ? dateFR(mission.dateMission) : "—")} · <b>{sallesJour.size} salles</b> sur la journée</span>
          <span className="rt"><HorlogeLive initiale={nowClock} /><span className="live">En direct</span></span>
        </div>
      </div>

      <div className="wrap">
        <h2 className="h">Constantes de la session</h2>
        <div className="vitals">
          <div className="vital ok"><div className="k">Couverture</div><div className="n mono">{Math.round(couv.tauxCouverture * 100)}<small>%</small></div><div className="g"><i style={{ width: `${Math.round(couv.tauxCouverture * 100)}%`, background: "var(--ok)" }} /></div><div className="sub">{periodeLabel.toLowerCase()} · {sallesCouvertes} / {roomList.length} salles tenues</div></div>
          <div className="vital brand"><div className="k">Surveillants</div><div className="n mono">{deployes}</div><div className="g"><i style={{ width: `${requis ? Math.min(100, (deployes / requis) * 100) : 0}%`, background: "var(--brand)" }} /></div><div className="sub">déployés · {requis} requis</div></div>
          <div className="vital amber"><div className="k">Renforts requis</div><div className="n mono">{renforts}</div><div className="g"><i style={{ width: `${requis ? Math.min(100, (renforts / requis) * 100) : 0}%`, background: "var(--amber)" }} /></div><div className="sub">pour atteindre 100 %</div></div>
          <div className="vital alert"><div className="k">Alertes actives</div><div className="n mono">{alertesN}</div><div className="g"><i style={{ width: `${Math.min(100, alertesN * 20)}%`, background: "var(--alert)" }} /></div><div className="sub">{absences.length} absence{absences.length > 1 ? "s" : ""} · {sousEffectif.length} sous-effectif{sansSalle > 0 ? " · salles à compléter" : ""}</div></div>
        </div>

        <div className="board">
          <div className="panel">
            <div className="ph"><span className="t">Plan des salles · {periodeLabel.toLowerCase()} · {roomList.length} salle{roomList.length > 1 ? "s" : ""}</span>
              <span className="leg"><i className="lo">présent</i><i className="lw">à pointer</i><i className="lx">absent</i><i className="la">renfort</i></span>
            </div>
            <div className="rooms">
              {roomList.length === 0 && <div style={{ padding: "8px", color: "var(--dim)", fontSize: "15px" }}>Aucune salle {periode === "matin" ? "le matin" : "l'après-midi"} sur la journée en cours.</div>}
              {roomList.map((r) => (
                <div className={`room ${r.status}`} key={r.code}>
                  <div className="top">
                    <div className="code">{r.code}</div>
                    <span className="stat"><span className="st" aria-hidden />{STATUT_LIBELLE[r.status]}</span>
                  </div>
                  {r.cap ? <div className="cap">{r.cap} pl.</div> : null}
                  <div className="who">{r.occ.map((o, i) => <div key={i}>{o.nom}<span>{o.debut.replace(":", "h")}–{o.fin.replace(":", "h")}</span></div>)}</div>
                  {r.req > 1 && <div className="surv">{r.surv}/{r.req} surv.</div>}
                  {(r.pmr || r.tt) && <div className="tag">{r.pmr ? "PMR" : ""}{r.pmr && r.tt ? " · " : ""}{r.tt ? "TT" : ""}</div>}
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="ph"><span className="t">Flux en direct</span><span className="leg" style={{ color: "var(--dim)" }}>08:00 → maintenant</span></div>
            <div className="feed">
              {feed.length === 0 && <div className="ev o"><span className="ts">—</span><span className="d" /><span className="tx">Session sous contrôle · aucun incident.</span></div>}
              {feed.map((e, i) => (
                <div className={`ev ${e.c}`} key={i}><span className="ts">{e.t}</span><span className="d" /><span className="tx">{e.tx}</span></div>
              ))}
            </div>
          </div>
        </div>

        <div className="timeline">
          {frises ? <FriseVues data={frises} /> : <><div className="th">Frise horaire — vue du jour</div><p style={{ fontSize: "15px", color: "var(--dim)", padding: "0 22px 14px" }}>Aucune épreuve sur la journée.</p></>}
        </div>

        <p className="foot">Écran <b>Supervision live</b> · thème sombre dédié · données réelles de la session active ({mission?.reference ?? "—"}). Horloge en continu ; salles et flux actualisés chaque minute.</p>
      </div>
    </div>
  );
}
