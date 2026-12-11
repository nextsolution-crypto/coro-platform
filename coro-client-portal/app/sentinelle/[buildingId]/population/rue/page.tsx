'use client';
import { useParams } from 'next/navigation';
import PortalLayout from '../../../../components/PortalLayout';
import RueConfigurator from './RueConfigurator';

// Données RUE du site, en page seule (lien direct). Le même configurateur est
// intégré à l'onglet « Préparer » de la page Sentinelle Population.
export default function RueConfigurationPage() {
  const { buildingId } = useParams<{ buildingId: string }>();
  return (
    <PortalLayout>
      <RueConfigurator buildingId={buildingId} />
    </PortalLayout>
  );
}
