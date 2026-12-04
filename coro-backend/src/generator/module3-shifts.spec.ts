import { alignMembers, shiftDefs, shiftLabel } from './module3-shifts';

const roles = [
  { id: 'sys_coordonnateur', label: "COORDONNATEUR D'URGENCE", label_en: 'EMERGENCY COORDINATOR', isActive: true },
  { id: 'sys_epi', label: 'EPI', label_en: 'FRT', isActive: false },
  { id: 'sys_agent_liaison', label: 'AGENT', label_en: 'AGENT', isActive: true },
];

describe('Quarts de l’équipe d’urgence', () => {
  it('prend les quarts du configurateur, sinon les anciens indicateurs', () => {
    expect(shiftDefs([{ nomQuart: 'Quart A', occupantsSamedi: 4 }, { nomQuart: 'Nuit' }]).map((d) => [d.id, d.label, d.hasWeekend])).toEqual([
      ['quart_a', 'Quart A', true],
      ['nuit', 'Nuit', false],
    ]);
    expect(shiftDefs([], ['jour', 'nuit']).map((d) => d.label)).toEqual(['Jour', 'Nuit']);
    expect(shiftDefs(undefined).map((d) => d.id)).toEqual(['jour']);
  });

  it('n’affiche jamais l’identifiant brut d’un quart', () => {
    expect(shiftLabel({ shift: 'quart_a' }, 'fr')).toBe('Quart a');
    expect(shiftLabel({ shift: 'quart_a', shiftLabel: 'Quart A' }, 'fr')).toBe('Quart A');
    expect(shiftLabel({ shift: 'general' }, 'en')).toBe('General');
    expect(shiftLabel({ shift: 'soir' }, 'en')).toBe('Evening');
  });

  it('reporte les noms d’un ancien quart sur les nouveaux quarts sans rien perdre', () => {
    const members = [
      { id: 'a', roleId: 'sys_coordonnateur', roleLabel: 'X', roleLabel_en: 'X', shift: 'jour', schedule: 'semaine' as const, personneDesignee: 'Julie Roy', substitut: 'Marc Côté' },
      { id: 'b', roleId: 'sys_epi', roleLabel: 'EPI', roleLabel_en: 'FRT', shift: 'jour', schedule: 'semaine' as const, personneDesignee: 'Inactif', substitut: '' },
    ];
    const out = alignMembers(members, roles, shiftDefs([{ nomQuart: 'Quart A' }, { nomQuart: 'Quart B' }]));
    expect(out).toHaveLength(4);
    const a = out.find((m) => m.schedule === 'semaine' && m.shift === 'quart_a')!;
    expect(a).toMatchObject({ id: 'a', personneDesignee: 'Julie Roy', substitut: 'Marc Côté', shiftLabel: 'Quart A' });
    expect(out.find((m) => m.schedule === 'semaine' && m.shift === 'quart_b')!.personneDesignee).toBe('');
    expect(out.some((m) => m.roleId === 'sys_epi' || m.roleId === 'sys_agent_liaison')).toBe(false);
  });

  it('garde un rôle ajouté directement dans la liste des membres', () => {
    const members = [{ id: 'c', roleId: 'custom_role_x', roleLabel: 'GARDIEN', roleLabel_en: 'GUARD', shift: 'general', schedule: 'semaine' as const, personneDesignee: 'Luc', substitut: '' }];
    const out = alignMembers(members, roles, shiftDefs([], ['jour']));
    expect(out.filter((m) => m.roleId === 'custom_role_x')).toHaveLength(2);
    expect(out.find((m) => m.roleId === 'custom_role_x' && m.schedule === 'semaine')).toMatchObject({ shift: 'jour', personneDesignee: 'Luc' });
  });

  it('retire les lignes d’un rôle personnalisé supprimé de l’organigramme', () => {
    const roles = [{ id: 'sys_epi', label: 'EPI', label_en: 'FRT' }];
    const members = [
      { id: 'a', roleId: 'custom_abc1234', roleLabel: 'Essai', roleLabel_en: 'Test', shift: 'jour', schedule: 'semaine' as const, personneDesignee: '', substitut: '' },
      { id: 'b', roleId: 'custom_role_x', roleLabel: 'Tableau', roleLabel_en: 'Table', shift: 'jour', schedule: 'semaine' as const, personneDesignee: 'Luc', substitut: '' },
    ];
    const out = alignMembers(members, roles, shiftDefs([], ['jour']));
    expect(out.some((m) => m.roleId === 'custom_abc1234')).toBe(false);
    expect(out.filter((m) => m.roleId === 'custom_role_x')).toHaveLength(2);
  });
});
