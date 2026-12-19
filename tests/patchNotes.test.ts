import { describe, expect, it } from 'vitest';
import { PATCH_NOTES, PATCH_TAG_LABEL } from '../src/data/patchNotes';

describe('patch journal', () => {
  it('has entries with a valid date, title and at least one item', () => {
    expect(PATCH_NOTES.length).toBeGreaterThan(0);
    for (const note of PATCH_NOTES) {
      expect(note.title.trim()).not.toBe('');
      expect(note.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(note.date))).toBe(false);
      expect(note.items.length).toBeGreaterThan(0);
      for (const item of note.items) {
        expect(item.text.trim()).not.toBe('');
        expect(PATCH_TAG_LABEL[item.tag]).toBeTruthy();
      }
    }
  });

  it('is ordered newest first', () => {
    const dates = PATCH_NOTES.map((n) => n.date);
    expect([...dates].sort().reverse()).toEqual(dates);
  });
});
