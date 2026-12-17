"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { heureParis } from "@/lib/operations/horloge";

/** Période d'actualisation des données, écran affiché. */
const ACTUALISATION_MS = 60_000;

/**
 * Horloge de la Supervision live : avance chaque seconde (heure de Paris, relue
 * à chaque battement, donc juste même après une mise en veille ou un passage
 * sur une autre application) et garde les données de l'écran à jour.
 * Les données sont relues toutes les minutes quand l'écran est affiché, et
 * immédiatement au retour sur l'onglet : un onglet resté ouvert depuis la veille
 * bascule ainsi sur les salles du jour.
 */
export function HorlogeLive({ initiale }: { initiale: string }) {
  const router = useRouter();
  const [heure, setHeure] = useState(initiale); // même valeur que le serveur : pas d'écart à l'hydratation

  useEffect(() => {
    let derniere = Date.now();
    const actualiser = () => { derniere = Date.now(); router.refresh(); };
    const battement = () => {
      setHeure(heureParis(new Date()));
      if (document.visibilityState === "visible" && Date.now() - derniere >= ACTUALISATION_MS) actualiser();
    };
    const retour = () => {
      if (document.visibilityState !== "visible") return;
      setHeure(heureParis(new Date()));
      // visibilitychange, focus et pageshow se suivent au retour : une seule relecture.
      if (Date.now() - derniere >= 2_000) actualiser();
    };
    const id = setInterval(battement, 1_000);
    document.addEventListener("visibilitychange", retour);
    window.addEventListener("focus", retour);
    window.addEventListener("pageshow", retour);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", retour);
      window.removeEventListener("focus", retour);
      window.removeEventListener("pageshow", retour);
    };
  }, [router]);

  return <span className="clock" role="timer" aria-label="Heure de Paris">{heure}</span>;
}
