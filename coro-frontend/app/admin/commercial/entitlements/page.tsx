import CommercialOrganizationIndex from "../organization-index";
export default function Page() {
  return (
    <CommercialOrganizationIndex
      title="Droits d’accès"
      description="Choisissez une organisation pour consulter ses droits d’accès et leur périmètre."
      tab="capabilities"
      hrefBase="/admin/commercial/entitlements"
    />
  );
}
