import { redirect } from "next/navigation";

/**
 * L'ancienne page « Carte » est fusionnée dans CORO Network (5 déc. 2026) :
 * une seule carte du parc, colorée selon ce qui demande de l'attention,
 * ouverte d'office aux comptes de gestion. Les anciens liens y mènent.
 */
export default function MapPage() {
  redirect("/network");
}
