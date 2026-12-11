jest.mock('@prisma/client', () => ({ Prisma: {}, DemoCommunicationChannel: { AI_PROVIDER: 'AI_PROVIDER' } }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../storage/storage.service', () => ({ StorageService: class {} }));
jest.mock('../demo-environment/demo-communication-policy.service', () => ({ DemoCommunicationPolicyService: class {} }));
jest.mock('../auth/project-access', () => ({
  projectReadWhere: () => ({}),
  projectAccessWhere: () => ({}),
  lockEditableProject: jest.fn().mockResolvedValue({ status: 'IN_PROGRESS' }),
}));

import { ConfiguratorService } from '../configurator/configurator.service';
import { buildPrefillPrompt, QuestionSection } from './field-visit-prefill';
import { FieldVisitNotesService } from './field-visit-notes.service';

const configurator = new ConfiguratorService({} as never, {} as never);
const actor = { userId: 'u1', organizationId: 'org1', role: 'ADMIN' } as never;

function harness(config: Record<string, unknown>, proposal: unknown) {
  const written: Record<string, unknown>[] = [];
  const runUpdates: Record<string, unknown>[] = [];
  const tx = {
    project: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ configData: config }),
      update: jest.fn().mockImplementation(({ data }: { data: { configData: Record<string, unknown> } }) => {
        written.push(data.configData);
        return Promise.resolve({});
      }),
    },
    fieldVisitPrefillRun: { update: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => { runUpdates.push(data); return Promise.resolve({}); }) },
  };
  const prisma = {
    project: { findFirst: jest.fn().mockResolvedValue({ id: 'p1', organizationId: 'org1', name: 'PMU', documentType: 'PMU' }) },
    fieldVisitPrefillRun: { findFirst: jest.fn().mockResolvedValue({ id: 'r1', status: 'READY', proposal }) },
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  const service = new FieldVisitNotesService(prisma as never, {} as never, configurator);
  return { service, written, runUpdates };
}

describe('relevé vocal → configurateur', () => {
  it('le vrai questionnaire tient dans une consigne raisonnable', async () => {
    const { sections } = (await configurator.getQuestions()) as unknown as { sections: QuestionSection[] };
    const prompt = buildPrefillPrompt({ documentType: 'PMU', projectName: 'x', buildingName: null, sections, config: {}, notes: [], photos: [] });
    expect(sections.length).toBeGreaterThan(10);
    expect(prompt.length).toBeLessThan(120_000);
    expect(prompt).toContain('- pointRassemblement [');
  });

  it('écrit seulement les propositions cochées, avec les corrections revérifiées', async () => {
    const proposal = {
      items: [
        { id: 'p1', section: 'S', fieldKey: 'floors', label: "Nombre d'étages", type: 'number', mode: 'SET', value: 12, current: null, source: { kind: 'NOTE', index: 1 }, quote: 'douze étages', confidence: 0.9 },
        { id: 'p2', section: 'S', fieldKey: 'pointRassemblement', label: 'Point', type: 'text', mode: 'SET', value: 'Parc', current: null, source: { kind: 'NOTE', index: 1 }, quote: 'le parc', confidence: 0.9 },
      ],
      unused: [],
    };
    const { service, written, runUpdates } = harness({ province: 'Quebec' }, proposal);
    const out = await service.applyPrefill('p1', 'r1', { itemIds: ['p1'], edits: { p1: '14' } }, actor);
    expect(out.applied).toBe(1);
    expect(written[0]).toEqual({ province: 'Quebec', floors: 14 });
    expect(runUpdates[0].appliedItems).toEqual([{ id: 'p1', fieldKey: 'floors', value: 14, source: { kind: 'NOTE', index: 1 }, quote: 'douze étages' }]);
  });

  it('refuse une correction qui ne respecte pas le champ', async () => {
    const proposal = { items: [{ id: 'p1', section: 'S', fieldKey: 'floors', label: "Nombre d'étages", type: 'number', mode: 'SET', value: 12, current: null, source: { kind: 'NOTE', index: 1 }, quote: 'q', confidence: 1 }], unused: [] };
    const { service } = harness({}, proposal);
    await expect(service.applyPrefill('p1', 'r1', { itemIds: ['p1'], edits: { p1: 'beaucoup' } }, actor)).rejects.toThrow('Valeur corrigée invalide');
    await expect(service.applyPrefill('p1', 'r1', { itemIds: [] }, actor)).rejects.toThrow('Cochez au moins une proposition');
  });
});
