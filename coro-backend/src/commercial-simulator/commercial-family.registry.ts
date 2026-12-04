import { CapabilityCode } from '@prisma/client';
import { PROPOSAL_INPUT_REGISTRY } from '../commercial-proposals/proposal-input-registry';

export type CommercialFamilyAvailability = 'AVAILABLE' | 'LIMITED' | 'FUTURE';

export type CommercialFamilyDefinition = Readonly<{
  code: string;
  labelFr: string;
  labelEn: string;
  descriptionFr: string;
  descriptionEn: string;
  displayOrder: number;
  availability: CommercialFamilyAvailability;
  capabilityCodes: readonly CapabilityCode[];
  applicableDriverCodes: readonly (keyof typeof PROPOSAL_INPUT_REGISTRY)[];
  optionalDriverCodes: readonly (keyof typeof PROPOSAL_INPUT_REGISTRY)[];
  includedFeatureKeys: readonly string[];
}>;

const family = (definition: CommercialFamilyDefinition) =>
  Object.freeze({
    ...definition,
    capabilityCodes: Object.freeze([...definition.capabilityCodes]),
    applicableDriverCodes: Object.freeze([...definition.applicableDriverCodes]),
    optionalDriverCodes: Object.freeze([...definition.optionalDriverCodes]),
    includedFeatureKeys: Object.freeze([...definition.includedFeatureKeys]),
  });

export const COMMERCIAL_FAMILY_REGISTRY_VERSION = 'v1';

export const COMMERCIAL_FAMILY_REGISTRY = Object.freeze([
  family({
    code: 'PROFESSIONAL',
    labelFr: 'CORO Professional',
    labelEn: 'CORO Professional',
    descriptionFr:
      'Abonnement professionnel annuel selon la capacité déclarée de sites actifs.',
    descriptionEn:
      'Annual professional subscription based on declared active-site capacity.',
    displayOrder: 5,
    availability: 'AVAILABLE',
    capabilityCodes: ['COMPLIANCE_OPERATIONS'],
    applicableDriverCodes: ['ACTIVE_SITES'],
    optionalDriverCodes: ['FOUNDER_DISCOUNT_PERCENT'],
    includedFeatureKeys: [
      'CLIENTS_BUILDINGS',
      'COMPLIANCE_DOCUMENTS',
      'PMU_PSI_PCA',
      'PROJECTS_MANDATES',
      'ACTIVITIES_TASKS_ASSIGNMENTS',
      'BOOKING',
      'PLANNER_AVAILABILITY',
      'EXERCISES_SIMULATIONS',
      'EXERCISE_REPORTS',
      'REX',
      'CORRECTIVE_ACTIONS',
      'CLIENT_PORTAL',
      'USER_ROLE_MANAGEMENT',
    ],
  }),
  family({
    code: 'PROFESSIONAL_FIRM',
    labelFr: 'CORO Professional — Firme-conseil',
    labelEn: 'CORO Professional — Consulting firm',
    descriptionFr:
      'Abonnement annuel d’une firme-conseil selon le nombre de mandats créés dans l’année; le socle est offert aux clients de la firme.',
    descriptionEn:
      'Annual consulting-firm subscription based on mandates created in the year; the core is provided to the firm’s clients.',
    displayOrder: 6,
    availability: 'AVAILABLE',
    capabilityCodes: ['COMPLIANCE_OPERATIONS'],
    applicableDriverCodes: ['ANNUAL_MANDATES'],
    optionalDriverCodes: ['FOUNDER_DISCOUNT_PERCENT'],
    includedFeatureKeys: [
      'CLIENTS_BUILDINGS',
      'COMPLIANCE_DOCUMENTS',
      'PMU_PSI_PCA',
      'PROJECTS_MANDATES',
      'ACTIVITIES_TASKS_ASSIGNMENTS',
      'BOOKING',
      'PLANNER_AVAILABILITY',
      'EXERCISES_SIMULATIONS',
      'EXERCISE_REPORTS',
      'REX',
      'CORRECTIVE_ACTIONS',
      'CLIENT_PORTAL',
      'USER_ROLE_MANAGEMENT',
    ],
  }),
  family({
    code: 'COMPLIANCE',
    labelFr: 'CORO Conformité',
    labelEn: 'CORO Compliance',
    descriptionFr: 'Conformité documentaire et opérations de conformité.',
    descriptionEn: 'Document compliance and compliance operations.',
    displayOrder: 10,
    availability: 'AVAILABLE',
    capabilityCodes: ['COMPLIANCE_OPERATIONS'],
    applicableDriverCodes: ['PROFESSIONALS', 'CLIENTS', 'SITES'],
    optionalDriverCodes: [
      'MANDATES_PER_YEAR',
      'AVG_HOURS_PER_MANDATE',
      'BILLABLE_RATE',
      'PRODUCTIVITY_GAIN',
    ],
    includedFeatureKeys: [
      'CLIENT_PORTAL',
      'PROJECTS_MANDATES',
      'REX',
      'CORRECTIVE_ACTIONS',
    ],
  }),
  family({
    code: 'SENTINELLE',
    labelFr: 'CORO Sentinelle',
    labelEn: 'CORO Sentinelle',
    descriptionFr: 'Couverture opérationnelle des sites Sentinelle.',
    descriptionEn: 'Operational coverage for Sentinelle sites.',
    displayOrder: 20,
    availability: 'AVAILABLE',
    capabilityCodes: ['SENTINELLE'],
    applicableDriverCodes: ['SITES'],
    optionalDriverCodes: ['IMPLEMENTATION_COMPLEXITY'],
    includedFeatureKeys: ['OCCUPANCY', 'EVACUATION', 'CHECK_IN'],
  }),
  family({
    code: 'INCIDENT_OPS',
    labelFr: 'CORO Incident et opérations',
    labelEn: 'CORO Incident & Operations',
    descriptionFr:
      'Gestion d’incident, alarme incendie et contexte opérationnel associé. Incluse dans le socle CORO Professional (portail client).',
    descriptionEn:
      'Incident management, fire alarm and related operational context. Included in the CORO Professional core (client portal).',
    displayOrder: 30,
    availability: 'LIMITED',
    capabilityCodes: ['INCIDENT'],
    applicableDriverCodes: ['SITES'],
    optionalDriverCodes: ['IMPLEMENTATION_COMPLEXITY'],
    includedFeatureKeys: ['INCIDENT', 'EXERCISES', 'REX'],
  }),
  family({
    code: 'POPULATION_PUE',
    labelFr: 'CORO Population / PUE',
    labelEn: 'CORO Population / PUE',
    descriptionFr: 'Programmes Population et contexte de planification PUE.',
    descriptionEn: 'Population programs and PUE planning context.',
    displayOrder: 40,
    availability: 'LIMITED',
    capabilityCodes: ['SENTINELLE_POPULATION'],
    applicableDriverCodes: ['POPULATION_INSTALLATIONS'],
    optionalDriverCodes: [
      'POPULATION_SITE',
      'POPULATION_MUNICIPALITY',
      'POPULATION_ZPU',
      'SUBSTANCE_COUNT',
      'SCENARIO_COUNT',
      'IMPACT_ZONE_COUNT',
      'SENSITIVE_ASSET_COUNT',
      'MAX_IMPACT_DISTANCE',
      'POTENTIAL_RECIPIENTS',
      'IMPLEMENTATION_COMPLEXITY',
    ],
    includedFeatureKeys: ['POPULATION_PORTAL', 'ALERTING', 'EVIDENCE'],
  }),
  family({
    code: 'BUILDING_BRIDGE',
    labelFr: 'Building Bridge / Intégrations',
    labelEn: 'Building Bridge / Integrations',
    descriptionFr: 'Intégrations de bâtiment à portée contrôlée.',
    descriptionEn: 'Controlled-scope building integrations.',
    displayOrder: 50,
    availability: 'LIMITED',
    capabilityCodes: [],
    applicableDriverCodes: ['SITES'],
    optionalDriverCodes: ['IMPLEMENTATION_COMPLEXITY'],
    includedFeatureKeys: ['INTEGRATIONS'],
  }),
  family({
    code: 'KNOWLEDGE_AI',
    labelFr: 'CORO Knowledge et IA',
    labelEn: 'CORO Knowledge & AI',
    descriptionFr: 'CORO Knowledge et CORO AI. Inclus dans CORO Professional.',
    descriptionEn: 'CORO Knowledge and CORO AI. Included in CORO Professional.',
    displayOrder: 60,
    availability: 'LIMITED',
    capabilityCodes: ['KNOWLEDGE', 'AI'],
    applicableDriverCodes: ['PROFESSIONALS'],
    optionalDriverCodes: ['CLIENTS'],
    includedFeatureKeys: ['KNOWLEDGE', 'AI'],
  }),
  family({
    code: 'NETWORK',
    labelFr: 'CORO Network',
    labelEn: 'CORO Network',
    descriptionFr:
      'Supervision consolidée d’un parc de bâtiments. Option sur devis, activée par le fondateur (pas encore au simulateur).',
    descriptionEn:
      'Consolidated building-portfolio supervision. Quoted option, enabled by the founder (not yet in the simulator).',
    displayOrder: 70,
    availability: 'FUTURE',
    capabilityCodes: ['NETWORK'],
    applicableDriverCodes: [],
    optionalDriverCodes: [],
    includedFeatureKeys: [],
  }),
  family({
    code: 'PROFESSIONAL_SERVICES',
    labelFr: 'Services professionnels',
    labelEn: 'Professional Services',
    descriptionFr:
      'Livraison, implantation et révision par des professionnels CORO.',
    descriptionEn: 'Delivery, implementation and review by CORO professionals.',
    displayOrder: 80,
    availability: 'AVAILABLE',
    capabilityCodes: [],
    applicableDriverCodes: [],
    optionalDriverCodes: [],
    includedFeatureKeys: ['DELIVERY', 'IMPLEMENTATION', 'SENIOR_REVIEW'],
  }),
] satisfies readonly CommercialFamilyDefinition[]);
