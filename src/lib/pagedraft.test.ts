import { describe, expect, it } from 'vitest';
import { mergeDraft, mergeSite, mergeValue, stripSrc } from './pagedraft';

const ctx = { media: new Set([1, 2, 3]) };
const page = {
  heading: 'Paint Your Own *Pottery*',
  overview: ['One', 'Two'],
  facts: [['Duration', '1½ hours'], ['Group size', '2–12 people']],
  image_id: 1,
  book: { type: 'times', serviceSlugs: ['paint-your-own-pottery'] },
  parent: 'classes',
  primary: { label: 'Book', href: '/classes' },
  cards: [{ title: 'A', href: '/a', image_id: 1, slug: 'a' }, { title: 'B', href: '/b', image_id: 2, slug: 'b' }],
};

describe('page drafts', () => {
  it('changes words, lists, photos and links', () => {
    const out = mergeValue(page, {
      heading: '  Paint Your Own *Mugs* ', overview: ['One', '', 'Three '], facts: [['Length', '90 min'], ['Group size', 'Up to 5']],
      image_id: 2, primary: { label: 'Book now', href: '/classes/paint' },
    }, '', ctx);
    expect(out.heading).toBe('Paint Your Own *Mugs*');
    expect(out.overview).toEqual(['One', 'Three']);
    expect(out.facts).toEqual([['Length', '90 min'], ['Group size', 'Up to 5']]);
    expect(out.image_id).toBe(2);
    expect(out.primary).toEqual({ label: 'Book now', href: '/classes/paint' });
  });

  it('never adds keys or changes what a page sells, its slugs or its parent', () => {
    const out = mergeValue(page, { book: { type: 'enquiry' }, parent: 'events', extra: 'x', cards: [{ _src: 0, title: 'A2', slug: 'evil' }] }, '', ctx);
    expect(out.book).toEqual(page.book);
    expect(out.parent).toBe('classes');
    expect('extra' in out).toBe(false);
    expect(out.cards[0].slug).toBe('a');
    expect(out.cards[0].title).toBe('A2');
  });

  it('rejects unsafe links, unknown photos and non-text values', () => {
    const out = mergeValue(page, { primary: { label: 42, href: 'javascript:alert(1)' }, image_id: 99, heading: { a: 1 } }, '', ctx);
    expect(out.primary).toEqual(page.primary);
    expect(out.image_id).toBe(1);
    expect(out.heading).toBe(page.heading);
  });

  it('reorders, removes and adds cards; new cards start as an empty copy', () => {
    const out = mergeValue(page, { cards: [{ _src: 1, title: 'B' }, { title: 'New', href: '/new' }] }, '', ctx);
    expect(stripSrc(out.cards)).toEqual([{ title: 'B', href: '/b', image_id: 2, slug: 'b' }, { title: 'New', href: '/new', image_id: 2, slug: 'b' }]);
    expect(out.cards[0]._src).toBe(1);
    expect(out.cards[1]._src).toBeUndefined();
  });

  it('rejects links to other sites that look like links on this site, and script links in any field', () => {
    expect(mergeValue(page, { primary: { label: 'x', href: '//evil.example/login' } }, '', ctx).primary.href).toBe('/classes');
    expect(mergeValue('Hello', ' javascript:alert(1)', 'text', ctx)).toBe('Hello');
  });

  it('copies each card at most once', () => {
    const out = mergeValue(page, { cards: Array.from({ length: 5 }, () => ({ _src: 0, title: 'A' })) }, '', ctx);
    expect(out.cards.filter((x: any) => x._src === 0)).toHaveLength(1);
  });

  it('strips control characters and caps long text', () => {
    expect(mergeValue('x', 'a\u0000b\u0007c', 'heading', ctx)).toBe('abc');
    expect(mergeValue('x', 'y'.repeat(9000), 'heading', ctx)).toHaveLength(8000);
  });

  it('only lets sections be hidden on pages with several of them', () => {
    const one = { title: 'T', meta: 'M', sections: [{ id: 5, key: 'content', kind: 'detail', visible: true, data: { heading: 'H' } }] };
    expect(mergeDraft(one, { sections: { 5: { visible: false, data: { heading: 'H2' } } } }, ctx).sections[5]).toEqual({ visible: true, data: { heading: 'H2' } });
    const two = { ...one, sections: [...one.sections, { id: 6, key: 'gift', kind: 'giftcard', visible: true, data: {} }] };
    expect(mergeDraft(two, { sections: { 6: { visible: false } } }, ctx).sections[6].visible).toBe(false);
    expect(mergeDraft(one, { title: '   ' }, ctx).title).toBe('T');
  });

  it('keeps site-wide words when the draft sends nothing usable', () => {
    const pub = { banner_text: 'New classes', banner_link_label: 'See dates', brand_sub: 'Ceramic arts studio', footer_text: 'Footer' };
    expect(mergeSite(pub, { banner_text: ' ', brand_sub: 'Pottery studio', banner_link_label: '' })).toEqual({ ...pub, brand_sub: 'Pottery studio', banner_link_label: '' });
  });
});
