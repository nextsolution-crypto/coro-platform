import { PilotCheckStatus, PilotRunStatus } from '@prisma/client';
import { pilotChecklist } from './pilot-scenario.checklist';
import {
  completedPilotStatus,
  runningPilotStatus,
} from './pilot-scenarios.service';

describe('PilotScenariosService', () => {
  it('publishes a stable, unique checklist spanning every pilot phase', () => {
    const checklist = pilotChecklist('PMU');
    const keys = checklist.map((check) => check.checkKey);
    expect(keys.length).toBeGreaterThanOrEqual(70);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(checklist.map((check) => check.phase)).size).toBe(12);
  });

  it('adapts the document labels to the targeted document type', () => {
    const psi = pilotChecklist('PSI');
    expect(psi.map((c) => c.checkKey)).toEqual(
      pilotChecklist('PMU').map((c) => c.checkKey),
    );
    expect(
      psi.find((c) => c.checkKey === 'document.generate')?.label,
    ).toContain('PSI');
    expect(psi.some((c) => c.label.includes('PMU'))).toBe(false);
  });

  it('covers the modules delivered since the first checklist', () => {
    const keys = pilotChecklist('PMU').map((c) => c.checkKey);
    for (const key of [
      'incident.panic',
      'incident.fire-alarm',
      'display.emergency',
      'client.partner-mandate',
      'client.uploaded-approval',
      'document.offline',
      'foundation.employee-import',
      'foundation.sms-consent',
      'commercial.offer',
      'commercial.activation',
      'network.activation',
    ]) {
      expect(keys).toContain(key);
    }
  });

  it('never reports a passing run while a check is unexecuted or blocked', () => {
    expect(
      runningPilotStatus([PilotCheckStatus.PASS, PilotCheckStatus.NOT_RUN]),
    ).toBe(PilotRunStatus.RUNNING);
    expect(
      runningPilotStatus([PilotCheckStatus.PASS, PilotCheckStatus.BLOCKED]),
    ).toBe(PilotRunStatus.RUNNING);
    expect(
      completedPilotStatus([PilotCheckStatus.PASS, PilotCheckStatus.BLOCKED]),
    ).toBe(PilotRunStatus.PARTIAL);
  });

  it('makes any demonstrated failure fail the run', () => {
    expect(
      runningPilotStatus([PilotCheckStatus.PASS, PilotCheckStatus.FAIL]),
    ).toBe(PilotRunStatus.FAILED);
    expect(
      completedPilotStatus([PilotCheckStatus.NOT_RUN, PilotCheckStatus.FAIL]),
    ).toBe(PilotRunStatus.FAILED);
  });

  it('accepts only PASS and NOT_APPLICABLE as a complete passing run', () => {
    expect(
      completedPilotStatus([
        PilotCheckStatus.PASS,
        PilotCheckStatus.NOT_APPLICABLE,
      ]),
    ).toBe(PilotRunStatus.PASSED);
  });
});
