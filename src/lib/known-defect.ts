import { test } from '@playwright/test';
import CONVENTIONS from './run-conventions.json';
import { ANNOTATIONS, defectAnnotation } from './reporting/conventions';

/**
 * Known product defects, kept visible and narrow.
 *
 * A product layer declares its open defects once, with a register:
 *   export const DEFECTS = defineDefects({ 'TW-003': { title: '...', severity: 'blocker' } });
 * and a test wraps only the assertion that reproduces one:
 *   await DEFECTS.knownDefect('TW-003', /charged/, async () => { expect(...).toBe(...) });
 *
 * Setup runs as ordinary code before the call, so a broken setup is an ordinary failure. Outcomes:
 *   fails with the documented symptom -> expected failure (listed under known defects; the build stays green)
 *   fails for any other reason        -> real failure: the defect changed shape, or something else broke
 *   passes                            -> real failure: the defect looks fixed; promote the test to the regular suite
 * test.fail() alone cannot tell these apart, which is how known-failure lists rot.
 */
export type Severity = 'blocker' | 'major' | 'minor';
export interface DefectRecord {
  title: string;
  severity: Severity;
  /** Where the evidence lives: a document anchor or ticket URL. */
  evidence: string;
}

export interface DefectRegister<Id extends string> {
  readonly records: Readonly<Record<Id, DefectRecord>>;
  readonly knownDefect: (id: Id, symptom: RegExp, correct: () => Promise<void> | void) => Promise<void>;
  /** The tag for a test that is about one defect: "@known-defect:TW-003". */
  readonly tag: (id: Id) => string;
}

export function defineDefects<const R extends Record<string, DefectRecord>>(records: R): DefectRegister<Extract<keyof R, string>> {
  return {
    records,
    tag: id => `${CONVENTIONS.tags.knownDefect}${id}`,
    async knownDefect(id, symptom, correct) {
      const record = records[id];
      test.info().annotations.push({ type: ANNOTATIONS.knownDefect, description: defectAnnotation(id, record) });
      try {
        await correct();
      } catch (e) {
        const message = String((e as Error)?.message ?? e);
        if (symptom.test(message)) {
          test.fail(true, `${id} is open; failing for its documented reason`);
          throw e;
        }
        throw new Error(`${id}: failed, but not with the documented symptom ${symptom}. The defect changed or something else broke:\n${message}`);
      }
      throw new Error(`${id} no longer reproduces. Confirm the fix, then remove knownDefect() so this becomes a regular regression test.`);
    },
  };
}

/** Tags a test as one that must catch a planted defect: "@planted:refund-no-fee". */
export const planted = (...defects: string[]): string[] => defects.map(d => `${CONVENTIONS.tags.planted}${d}`);
