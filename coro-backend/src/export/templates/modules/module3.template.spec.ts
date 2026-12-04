import { renderModule3, safeColor } from './module3.template';
it('PDF : quart lisible et couleur filtrée', () => {
  const { html31, html32 } = renderModule3([
    { id: '3.1', orgRoles: [{ id: 'a', label: 'COORD', label_en: 'COORD', column: 'top', isActive: true, order: 0, color: 'red;background:url(x)', textColor: '#FFF' }] },
    { id: '3.2', members: [{ id: 'm', roleLabel: 'COORD', roleLabel_en: 'COORD', shift: 'quart_a', schedule: 'semaine', personneDesignee: 'Julie', substitut: '' }] },
  ], 'fr');
  expect(html31).toContain('background-color:#2C3E50');
  expect(html31).not.toContain('url(x)');
  expect(html32).toContain('Quart a');
  expect(html32).not.toContain('quart_a');
  expect(safeColor('#C0392B', '#000')).toBe('#C0392B');
});
