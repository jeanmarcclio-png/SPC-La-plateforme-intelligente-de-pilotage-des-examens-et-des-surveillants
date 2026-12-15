import { Users } from "lucide-react";
import type { CockpitTimeline } from "@/lib/operations/cockpit";

/**
 * Frise horaire — vue du jour (07:00 → 19:00) : une barre par demi-journée
 * (amplitude réelle, salles tenues, surveillants) et le repère « maintenant ».
 * Partagée par le Cockpit opérationnel et la Supervision live (thèmes sombres).
 */
export const FRISE_CSS = `
.frise{--f-line:rgba(141,167,218,.13);--f-muted:#8B95B8;--f-sec:#A4ADC8;--f-now:#F0444B;padding:16px 18px 20px}
.frise .grid{position:relative;margin-left:96px;height:16px;border-bottom:1px solid var(--f-line)}
.frise .grid .h{position:absolute;top:0;transform:translateX(-50%);font-size:10px;color:var(--f-muted);font-family:ui-monospace,Menlo,monospace}
.frise .grid .vg{position:absolute;top:16px;width:1px;height:96px;background:var(--f-line)}
.frise .row{display:flex;align-items:center;margin-top:14px}
.frise .row .lab{width:96px;flex:none}
.frise .row .lab .p{font-size:10.5px;font-weight:700;letter-spacing:.06em;color:var(--f-sec)}
.frise .row .lab .hh{font-size:11px;color:var(--f-muted);margin-top:2px}
.frise .track{position:relative;flex:1;height:34px;background:repeating-linear-gradient(90deg,transparent,transparent 8px,rgba(255,255,255,.018) 8px,rgba(255,255,255,.018) 9px);border-radius:6px}
.frise .bar{position:absolute;top:5px;height:24px;border-radius:6px;display:flex;align-items:center;padding:0 12px;font-size:11.5px;font-weight:650;color:#06122a;gap:7px;white-space:nowrap;overflow:hidden}
.frise .now{position:absolute;top:-6px;bottom:-14px;width:2px;background:var(--f-now);box-shadow:0 0 8px var(--f-now);z-index:3}
.frise .now .lbl{position:absolute;top:-18px;left:50%;transform:translateX(-50%);background:var(--f-now);color:#fff;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:5px;font-family:ui-monospace,monospace}
.frise .vide{font-size:12px;color:var(--f-muted);margin:14px 0 0 96px}
.frise .row.today .lab .p{color:#fff}
.frise .bar.demi{height:17px;font-size:10.5px;padding:0 9px;border-radius:5px}
.frise .bloc{position:absolute;top:5px;height:24px;border-radius:5px;padding:0 7px;font-size:10.5px;font-weight:650;color:#06122a;display:flex;align-items:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border:1px solid rgba(6,18,42,.25)}
.fv-head{display:flex;align-items:center;gap:10px;padding:13px 16px;border-bottom:1px solid rgba(141,167,218,.13);flex-wrap:wrap}
.fv-head .t{font-size:12px;font-weight:700;letter-spacing:.09em;color:#A4ADC8;text-transform:uppercase}
.fv-seg{margin-left:auto;display:flex;background:rgba(0,0,0,.25);border:1px solid rgba(141,167,218,.13);border-radius:10px;padding:3px}
.fv-seg button{font-size:11.5px;font-weight:600;padding:5px 12px;border-radius:7px;color:#A4ADC8;background:transparent;border:0;cursor:pointer}
.fv-seg button:hover{color:#fff}
.fv-seg button[aria-selected="true"]{background:#2E7BFF;color:#fff}
.fv-seg button:focus-visible{outline:2px solid #7fb0ff;outline-offset:1px}
`;

export const HEURES = ["07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00"];
export const pct = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return Math.max(0, Math.min(100, ((h * 60 + m - 420) / 720) * 100));
};

export function FriseHoraire({ timeline, avecStyle = true }: { timeline: CockpitTimeline; avecStyle?: boolean }) {
  const rows: Array<[string, CockpitTimeline["matin"], string]> = [
    ["MATIN", timeline.matin, "linear-gradient(90deg,#2E7BFF,#3f88ff)"],
    ["APRÈS-MIDI", timeline.apm, "linear-gradient(90deg,#2aa85e,#36D477)"],
  ];
  return (
    <div className="frise" role="img" aria-label={`Frise du jour : matin ${timeline.matin ? `${timeline.matin.debut}–${timeline.matin.fin}, ${timeline.matin.salles} salles` : "aucune épreuve"} ; après-midi ${timeline.apm ? `${timeline.apm.debut}–${timeline.apm.fin}, ${timeline.apm.salles} salles` : "aucune épreuve"}`}>
      {avecStyle ? <style dangerouslySetInnerHTML={{ __html: FRISE_CSS }} /> : null}
      <div className="grid">
        {HEURES.map((h, i) => <span className="h" key={h} style={{ left: `${(i / 12) * 100}%` }}>{h}</span>)}
        {[1, 3, 5, 7, 9, 11].map((i) => <span className="vg" key={i} style={{ left: `${(i / 12) * 100}%` }} />)}
        {timeline.nowPct != null ? <span className="now" style={{ left: `${timeline.nowPct}%` }}><span className="lbl">{timeline.nowLabel}</span></span> : null}
      </div>
      {rows.map(([lab, bar, bg]) => (
        <div className="row" key={lab}>
          <div className="lab"><div className="p">{lab}</div><div className="hh">{bar ? `${bar.debut} – ${bar.fin}` : "—"}</div></div>
          <div className="track">{bar ? (
            <div className="bar" style={{ left: `${pct(bar.debut)}%`, width: `${Math.max(6, pct(bar.fin) - pct(bar.debut))}%`, background: bg }}>
              <Users className="w-[13px] h-[13px]" style={{ color: "#06122a" }} aria-hidden />{bar.salles} salles · {bar.surveillants} surveillants
            </div>
          ) : null}</div>
        </div>
      ))}
    </div>
  );
}
