import { resolveLikertOrientation } from './orientation';

const constantWidth = (width: number) => () => width;

describe('resolveLikertOrientation', () => {
  it.each([2, 4])('fits short labels with %i choices when the target fits', (count) => {
    const result = resolveLikertOrientation(
      Array.from({ length: count }, (_, index) => String(index + 1)),
      undefined,
      undefined,
      'auto',
      constantWidth(10),
    );

    expect(result.orientation).toBe('horizontal');
    expect(result.fitsHorizontal).toBe(true);
  });

  it('resolves five short labels vertically at the 226 px respondent scale width', () => {
    const result = resolveLikertOrientation(
      ['1', '2', '3', '4', '5'],
      undefined,
      undefined,
      'auto',
      constantWidth(10),
    );

    expect(result.orientation).toBe('vertical');
    expect(result.fitsHorizontal).toBe(false);
  });

  it.each([6, 7, 10, 11])('uses vertical tracks when %i targets cannot fit', (count) => {
    const result = resolveLikertOrientation(
      Array.from({ length: count }, (_, index) => String(index + 1)),
      undefined,
      undefined,
      'auto',
      constantWidth(10),
    );

    expect(result.orientation).toBe('vertical');
    expect(result.fitsHorizontal).toBe(false);
  });

  it('includes endpoint anchors and checks the exact text-width boundary', () => {
    const scale = ['1', '2', '3', '4', '5'];
    const fits = resolveLikertOrientation(
      scale,
      'Low',
      'High',
      'auto',
      (text, anchor) => (anchor ? 50.8 : 10),
      280,
    );
    const over = resolveLikertOrientation(
      scale,
      'Low',
      'High',
      'auto',
      (text, anchor) => (anchor ? 50.815625 : 10),
      280,
    );

    expect(fits.orientation).toBe('horizontal');
    expect(over.orientation).toBe('vertical');
  });

  it('supports an exact 44 px cell and rejects a cell one layout quantum smaller', () => {
    const scale = ['1', '2', '3', '4', '5'];
    expect(
      resolveLikertOrientation(scale, undefined, undefined, 'auto', constantWidth(42), 236)
        .orientation,
    ).toBe('horizontal');
    expect(
      resolveLikertOrientation(
        scale,
        undefined,
        undefined,
        'auto',
        constantWidth(42),
        235.984375,
      ).orientation,
    ).toBe('vertical');
  });

  it('uses the rendered parent width rather than the canonical box width', () => {
    const result = resolveLikertOrientation(
      ['1', '2', '3', '4', '5'],
      undefined,
      undefined,
      'auto',
      constantWidth(10),
      226,
    );

    expect(result.orientation).toBe('vertical');
    expect(result.fitsHorizontal).toBe(false);
    expect(result.reason).toMatch(/44 px response targets/);
  });

  it('honors explicit overrides while reporting an unfit horizontal request', () => {
    const scale = ['1', '2', '3', '4', '5', '6'];
    const horizontal = resolveLikertOrientation(
      scale,
      undefined,
      undefined,
      'horizontal',
      constantWidth(10),
    );
    const vertical = resolveLikertOrientation(
      ['1', '2'],
      undefined,
      undefined,
      'vertical',
      constantWidth(10),
    );

    expect(horizontal.orientation).toBe('horizontal');
    expect(horizontal.fitsHorizontal).toBe(false);
    expect(vertical.orientation).toBe('vertical');
  });

  it.each([
    ['blank choice', ['1', ' ']],
    ['duplicate choice', ['1', '1']],
    ['too few choices', ['1']],
  ])('does not resolve malformed scale: %s', (_description, scale) => {
    expect(
      resolveLikertOrientation(scale, undefined, undefined, 'auto').fitsHorizontal,
    ).toBe(false);
  });
});
