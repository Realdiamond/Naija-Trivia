import { describe, expect, it } from 'vitest';
import type { AdminQuestionInput } from '@sheyyousabi/shared-types';
import { editedInput, reviewedRow, toCsv } from '../src/scripts/apply-reviews';

const bankRow = {
  id: 'SLG-0010',
  category: 'slang',
  type: 'mcq4',
  question: 'What is a "buka" in Nigerian English?',
  option_a: 'A cheap casual eatery',
  option_b: 'A tricycle',
  option_c: 'A market stall',
  option_d: 'A school bag',
  correct_option: 'a',
  fact: 'Buka comes from the Hausa word bukka.',
  source_url: 'https://example.org/one | https://example.org/two',
  review_status: 'to check',
  reviewer: '',
  review_notes: '',
};

describe('reviewedRow', () => {
  it('writes the edits, the decision and one source link into a question-bank row', () => {
    const row = reviewedRow(bankRow, {
      decision: 'approved',
      edits: { right: 'A cheap eatery', wrong: ['', 'A fabric stall', ''] },
    });
    expect(row.option_a).toBe('A cheap eatery');
    expect(row.option_b).toBe('A tricycle');
    expect(row.option_c).toBe('A fabric stall');
    expect(row.review_status).toBe('approved');
    expect(row.source_url).toBe('https://example.org/one');
    expect(row.review_notes).toBe('Also confirmed by https://example.org/two');
  });

  it('marks a fix as "fix needed" with a note', () => {
    const row = reviewedRow({ ...bankRow, source_url: 'https://example.org/one' }, { decision: 'fix' });
    expect(row.review_status).toBe('fix needed');
    expect(row.review_notes).toBe('Marked "needs fix" on the review page.');
  });

  it('puts a closest-number answer in correct_option', () => {
    const row = reviewedRow(
      {
        ...bankRow,
        type: 'closest_number',
        correct_option: '6',
        option_a: '',
        option_b: '',
        option_c: '',
        option_d: '',
      },
      { decision: 'approved', edits: { right: '7' } },
    );
    expect(row.correct_option).toBe('7');
  });
});

describe('editedInput', () => {
  const input: AdminQuestionInput = {
    category_id: 'slang',
    subcategory: null,
    type: 'mcq4',
    text: 'What does "oga" mean?',
    options: ['Market', 'Boss', 'Friend', 'Child'],
    correct_index: 1,
    numeric_answer: null,
    fact: 'Old fact',
    difficulty: 1,
    family_safe: true,
    region_tag: 'ALL',
    valid_until: null,
    source_url: null,
    trending: false,
  };

  it('maps the right answer and the wrong ones onto the stored order', () => {
    const next = editedInput(input, {
      edits: { right: 'The boss', wrong: ['', 'A friend', ''], q: 'What does "ọ̀gá" mean?' },
    });
    expect(next?.options).toEqual(['Market', 'The boss', 'A friend', 'Child']);
    expect(next?.text).toBe('What does "ọ̀gá" mean?');
    expect(input.options[1]).toBe('Boss');
  });

  it('is null when nothing changes', () => {
    expect(editedInput(input, { decision: 'approved' })).toBeNull();
    expect(editedInput(input, { edits: { right: 'Boss' } })).toBeNull();
  });
});

describe('toCsv', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(toCsv(['a', 'b'], [{ a: 'x, y', b: 'say "hi"\nok' }])).toBe('a,b\n"x, y","say ""hi""\nok"');
  });
});
