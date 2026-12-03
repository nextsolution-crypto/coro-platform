import { isTrainingActivity, isTrainingDeliveryTask, trainingActivityStatusAfterTask } from './training-delivery';

describe('Formation réalisée par sa tâche « Formation client »', () => {
  it('reconnaît une activité de formation et sa tâche de livraison', () => {
    expect(isTrainingActivity({ type: 'formation_equipe_urgence' })).toBe(true);
    expect(isTrainingActivity({ type: 'x', activityType: { code: 'formation_epi' } })).toBe(true);
    expect(isTrainingActivity({ type: 'exercice_evacuation' })).toBe(false);
    expect(isTrainingDeliveryTask({ categoryName: 'OPÉRATION', taskTitle: 'Formation client' })).toBe(true);
    expect(isTrainingDeliveryTask({ categoryName: 'PRÉPARATION', taskTitle: 'Fixer le rdv pour la formation' })).toBe(false);
    expect(isTrainingDeliveryTask({ categoryName: 'OPÉRATION', taskTitle: 'Déposer les fichiers dans le Drive' })).toBe(false);
  });

  it('cocher marque l’activité Fait, décocher la remet À faire, une annulation reste annulée', () => {
    expect(trainingActivityStatusAfterTask('a_faire', 'a_faire', 'fait')).toBe('fait');
    expect(trainingActivityStatusAfterTask('reporte', 'en_cours', 'fait')).toBe('fait');
    expect(trainingActivityStatusAfterTask('fait', 'fait', 'a_faire')).toBe('a_faire');
    expect(trainingActivityStatusAfterTask('fait', 'a_faire', 'fait')).toBeNull();
    expect(trainingActivityStatusAfterTask('annule', 'a_faire', 'fait')).toBeNull();
    expect(trainingActivityStatusAfterTask('a_faire', 'a_faire', 'en_cours')).toBeNull();
  });
});
