import ProjectActivePulse from '@/components/projects/ProjectActivePulse';

/** Mesure du pilote : minutes actives sur ce projet (voir ProjectActivePulse). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ProjectActivePulse param="projectId" surface="pca-configurator" />
      {children}
    </>
  );
}
