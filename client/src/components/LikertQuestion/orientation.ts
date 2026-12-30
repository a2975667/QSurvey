export type LikertOrientationPreference = 'auto' | 'horizontal' | 'vertical';
export type LikertOrientation = Exclude<LikertOrientationPreference, 'auto'>;

export const LIKERT_LAYOUT = {
  smallestScaleBox: 226,
  gap: 4,
  cellPadding: 2,
  minimumTarget: 44,
  labelFont: '15px Arial, sans-serif',
  anchorFont: '13px Arial, sans-serif',
} as const;

export interface LikertOrientationResult {
  orientation: LikertOrientation;
  fitsHorizontal: boolean;
  reason?: string;
}

export const resolveLikertOrientation = (
  scale: string[],
  minLabel: string | undefined,
  maxLabel: string | undefined,
  preference: LikertOrientationPreference = 'auto',
  measureText: (text: string, anchor: boolean) => number = (text) =>
    Array.from(text).length * 15,
  availableScaleWidth: number = LIKERT_LAYOUT.smallestScaleBox,
): LikertOrientationResult => {
  const cleanScale = Array.isArray(scale) ? scale : [];
  if (
    cleanScale.length < 2 ||
    cleanScale.some((value) => typeof value !== 'string' || value.trim() === '') ||
    new Set(cleanScale).size !== cleanScale.length
  ) {
    return {
      orientation: preference === 'horizontal' ? 'horizontal' : 'vertical',
      fitsHorizontal: false,
      reason: 'Scale choices must be nonblank, unique, and contain at least two options.',
    };
  }

  const cellWidth =
    (availableScaleWidth - (cleanScale.length - 1) * LIKERT_LAYOUT.gap) /
    cleanScale.length;
  const availableLabelWidth = cellWidth - LIKERT_LAYOUT.cellPadding;
  if (cellWidth < LIKERT_LAYOUT.minimumTarget) {
    return {
      orientation: preference === 'horizontal' ? 'horizontal' : 'vertical',
      fitsHorizontal: false,
      reason: 'There is not enough width for 44 px response targets.',
    };
  }

  const labels = cleanScale.map((text) => ({ text, anchor: false }));
  if (minLabel) labels.push({ text: minLabel, anchor: true });
  if (maxLabel) labels.push({ text: maxLabel, anchor: true });
  const measuredWidths = labels.map(({ text, anchor }) => measureText(text, anchor));
  if (measuredWidths.some((width) => !Number.isFinite(width) || width < 0)) {
    return {
      orientation: preference === 'horizontal' ? 'horizontal' : 'vertical',
      fitsHorizontal: false,
      reason: 'Response labels could not be measured in the pinned layout.',
    };
  }

  const fitsHorizontal = measuredWidths.every(
    (width) => width <= availableLabelWidth,
  );
  const failingLabelIndex = measuredWidths.findIndex(
    (width) => width > availableLabelWidth,
  );
  const reason = fitsHorizontal
    ? undefined
    : `“${labels[failingLabelIndex].text}” does not fit an equal-width option at 320 px.`;

  return {
    orientation:
      preference === 'vertical'
        ? 'vertical'
        : preference === 'horizontal'
        ? 'horizontal'
        : fitsHorizontal
        ? 'horizontal'
        : 'vertical',
    fitsHorizontal,
    reason,
  };
};

export const measureLikertText = (text: string, anchor: boolean): number => {
  if (
    typeof document === 'undefined' ||
    typeof CanvasRenderingContext2D === 'undefined'
  ) {
    return Number.POSITIVE_INFINITY;
  }
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return Number.POSITIVE_INFINITY;
    context.font = anchor ? LIKERT_LAYOUT.anchorFont : LIKERT_LAYOUT.labelFont;
    return context.measureText(text).width;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
};

export const resolveMeasuredLikertOrientation = (
  scale: string[],
  minLabel: string | undefined,
  maxLabel: string | undefined,
  preference: LikertOrientationPreference = 'auto',
  availableScaleWidth: number = LIKERT_LAYOUT.smallestScaleBox,
): LikertOrientationResult =>
  resolveLikertOrientation(
    scale,
    minLabel,
    maxLabel,
    preference,
    measureLikertText,
    availableScaleWidth,
  );
