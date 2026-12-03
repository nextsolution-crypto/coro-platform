/**
 * Une formation est réalisée quand sa tâche de livraison est faite : la tâche
 * « Formation client » (catégorie OPÉRATION) de la liste de tâches de l'activité.
 * Cocher la tâche marque l'activité « Fait » ; la décocher la remet « À faire ».
 */
const norm = (value: string | null | undefined) =>
  (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

export function isTrainingActivity(activity: { type?: string | null; activityType?: { code?: string | null } | null }) {
  return [activity.activityType?.code, activity.type].some((v) => norm(v).startsWith('formation'));
}

export function isTrainingDeliveryTask(task: { categoryName?: string | null; taskTitle?: string | null }) {
  return norm(task.categoryName) === 'operation' && norm(task.taskTitle).startsWith('formation');
}

/** Nouveau statut de l'activité après le changement de la tâche, ou null s'il ne change pas. */
export function trainingActivityStatusAfterTask(
  activityStatus: string,
  previousTaskStatus: string,
  nextTaskStatus: string,
): 'fait' | 'a_faire' | null {
  if (activityStatus === 'annule') return null;
  const done = ['fait', 'termine'].includes(activityStatus);
  if (nextTaskStatus === 'fait' && !done) return 'fait';
  if (previousTaskStatus === 'fait' && nextTaskStatus !== 'fait' && done) return 'a_faire';
  return null;
}
