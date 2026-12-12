/** Libellés français des types d'incident (sans dépendance de service). */
export const INCIDENT_LABELS: Record<string, string> = {
  SMOKE_DISCOVERY: 'Découverte de fumée', FIRE_ALERT: 'Alerte incendie',
  FIRE_ALARM: 'Alarme incendie', GAS_LEAK: 'Fuite de gaz',
  ACTIVE_THREAT: 'Menace active / Confinement', MEDICAL: 'Urgence médicale',
  TOXIC_GAS: 'Gaz toxique', SUSPICIOUS_PACKAGE: 'Colis suspect',
  POWER_OUTAGE: 'Panne de courant', HAZMAT: 'Matières dangereuses',
  BOMB_THREAT: 'Alerte à la bombe', LITHIUM_BATTERY: 'Batterie lithium-ion',
  FLOODING: 'Inondation', VIOLENT_WINDS: 'Vents violents', OTHER: 'Incident général',
  ELEVATOR_ENTRAPMENT: 'Personne coincée dans un ascenseur',
  FIRE_PROTECTION_IMPAIRMENT: 'Protection incendie compromise',
  HAZARDOUS_ATMOSPHERE: 'Atmosphère dangereuse / ventilation de sécurité indisponible',
  EMERGENCY_POWER_FAILURE: "Perte de l'alimentation électrique d'urgence",
  SEVERE_ICE_CONDITIONS: 'Conditions dangereuses liées au verglas',
  CRITICAL_SAFETY_SYSTEM_LOSS: "Perte d'un système essentiel à la sécurité",
};

/** Libellés anglais des types d'incident (avis bilingues). */
export const INCIDENT_LABELS_EN: Record<string, string> = {
  SMOKE_DISCOVERY: 'Smoke discovery', FIRE_ALERT: 'Fire alert',
  FIRE_ALARM: 'Fire alarm', GAS_LEAK: 'Gas leak',
  ACTIVE_THREAT: 'Active threat / Lockdown', MEDICAL: 'Medical emergency',
  TOXIC_GAS: 'Toxic gas', SUSPICIOUS_PACKAGE: 'Suspicious package',
  POWER_OUTAGE: 'Power outage', HAZMAT: 'Hazardous materials',
  BOMB_THREAT: 'Bomb threat', LITHIUM_BATTERY: 'Lithium-ion battery',
  FLOODING: 'Flooding', VIOLENT_WINDS: 'High winds', OTHER: 'General incident',
  ELEVATOR_ENTRAPMENT: 'Person trapped in an elevator',
  FIRE_PROTECTION_IMPAIRMENT: 'Fire protection impairment',
  HAZARDOUS_ATMOSPHERE: 'Hazardous atmosphere / safety ventilation unavailable',
  EMERGENCY_POWER_FAILURE: 'Emergency power failure',
  SEVERE_ICE_CONDITIONS: 'Hazardous icing conditions',
  CRITICAL_SAFETY_SYSTEM_LOSS: 'Loss of a critical safety system',
};
