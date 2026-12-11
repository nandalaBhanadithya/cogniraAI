import { describe, it, expect } from 'vitest';
import {
  normalizeCourseModules,
  reindexCourseModulesAndItems,
  stripLeadingNumericPrefix,
} from '../playlistClient';
import { evaluateSubModuleLock } from '../gatingEngine';

describe('Canonical module and lesson indexing', () => {
  it('strips stale hardcoded numeric prefixes while preserving version numbers', () => {
    expect(stripLeadingNumericPrefix('1.1 Intro to OS')).toBe('Intro to OS');
    expect(stripLeadingNumericPrefix('2.2 - Process Scheduling')).toBe('Process Scheduling');
    expect(stripLeadingNumericPrefix('4.1. Memory Management')).toBe('Memory Management');
    expect(stripLeadingNumericPrefix('Python 3.10 Basics')).toBe('Python 3.10 Basics');
  });

  it('enforces canonical 1.1..N.M ordering across add, reorder, delete, and sequential gating', () => {
    const store = {
      playlists: [{ id: 'pl-os', title: 'Operating Systems' }],
      modules: [
        { id: 'mod-b', playlistId: 'pl-os', number: '4', orderIndex: 4, title: '4. Scheduling' },
        { id: 'mod-a', playlistId: 'pl-os', number: '9', orderIndex: 1, title: '1. Foundations' },
      ],
      items: [
        { id: 'lec-2', playlistId: 'pl-os', moduleId: 'mod-a', order_index: 5, code: '1.1', title: '1.1 Deadlocks' },
        { id: 'lec-1', playlistId: 'pl-os', moduleId: 'mod-a', order_index: 2, code: '2.2', title: '2.2 Processes' },
        { id: 'lec-3', playlistId: 'pl-os', moduleId: 'mod-b', order_index: 3, title: '4.1 CPU Burst' },
        { id: 'lec-4', playlistId: 'pl-os', moduleId: 'mod-b', order_index: 4, title: '4.2 Round Robin' },
      ],
      itemChunks: [],
      assignments: [],
    };

    const mods = normalizeCourseModules('pl-os', store);
    expect(mods).toHaveLength(2);
    expect(mods[0].number).toBe('1');
    expect(mods[0].title).toBe('Foundations');
    expect(mods[0].lectures.map((l) => `${l.code} ${l.title}`)).toEqual([
      '1.1 Processes',
      '1.2 Deadlocks',
    ]);

    expect(mods[1].number).toBe('2');
    expect(mods[1].title).toBe('Scheduling');
    expect(mods[1].lectures.map((l) => `${l.code} ${l.title}`)).toEqual([
      '2.1 CPU Burst',
      '2.2 Round Robin',
    ]);

    const lockCheck = evaluateSubModuleLock({
      lesson: mods[0].lectures[1],
      lessonIndex: 1,
      module: mods[0],
      moduleLectures: mods[0].lectures,
      allModules: mods,
      progressMap: {},
    });
    expect(lockCheck.isLocked).toBe(true);
    expect(lockCheck.lockReason).toBe('Complete "1.1 Processes" first');

    store.items = store.items.filter((it) => it.id !== 'lec-1');
    reindexCourseModulesAndItems(store, 'pl-os');
    const afterDelete = normalizeCourseModules('pl-os', store);
    expect(afterDelete[0].lectures.map((l) => `${l.code} ${l.title}`)).toEqual([
      '1.1 Deadlocks',
    ]);
  });
});
