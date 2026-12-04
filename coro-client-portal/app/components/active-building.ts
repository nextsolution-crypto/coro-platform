"use client";

/**
 * Bâtiment de travail retenu par l'utilisateur (console du poste, registre).
 * Simple préférence d'affichage par navigateur : l'API vérifie toujours
 * l'accès au bâtiment.
 */
const KEY = "coro_active_building";

export function readActiveBuilding(): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function writeActiveBuilding(buildingId: string) {
  try {
    window.localStorage.setItem(KEY, buildingId);
  } catch {
    /* stockage indisponible : sans effet */
  }
}

export function pickActiveBuilding<T extends { id: string }>(buildings: T[]): T | null {
  if (buildings.length === 0) return null;
  const saved = readActiveBuilding();
  return buildings.find((building) => building.id === saved) ?? buildings[0];
}
