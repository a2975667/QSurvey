import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import './likertQuestion.css';
import {
  LikertOrientation,
  LikertOrientationPreference,
  resolveMeasuredLikertOrientation,
} from './orientation';

interface LikertQuestionProps {
  question: {
    _id: string;
    question: string;
    description?: string;
    scale: string[];
    minLabel?: string;
    maxLabel?: string;
    orientationPreference?: LikertOrientationPreference;
  };
  onAnswer: (questionId: string, selection: string) => void;
  initialSelection?: string;
  disabled?: boolean;
}

const LikertQuestion: React.FC<LikertQuestionProps> = ({ 
  question, 
  onAnswer, 
  initialSelection = '',
  disabled = false 
}) => {
  const [selection, setSelection] = useState<string>(initialSelection);
  const scaleRef = useRef<HTMLDivElement>(null);
  const preference = question.orientationPreference || 'auto';
  const resolveLayout = useCallback(
    (width: number) =>
      resolveMeasuredLikertOrientation(
        question.scale,
        question.minLabel,
        question.maxLabel,
        preference,
        width,
      ),
    [
      question.scale,
      question.minLabel,
      question.maxLabel,
      preference,
    ],
  );
  const [layout, setLayout] = useState(() =>
    resolveLayout(scaleRef.current?.clientWidth || 280),
  );
  const [actualOrientation, setActualOrientation] =
    useState<LikertOrientation>(layout.orientation);
  const orientationKey = JSON.stringify([
    question._id,
    question.scale,
    question.minLabel,
    question.maxLabel,
    preference,
  ]);
  const previousOrientationKey = useRef('');
  
  useEffect(() => {
    setSelection(initialSelection);
  }, [initialSelection]);

  useLayoutEffect(() => {
    const scaleElement = scaleRef.current;
    if (!scaleElement) return undefined;

    const updateLayout = () => {
      const availableWidth =
        scaleElement.clientWidth ||
        scaleElement.parentElement?.clientWidth ||
        280;
      const nextLayout = resolveLayout(availableWidth);
      setLayout((current) =>
        current.orientation === nextLayout.orientation &&
        current.fitsHorizontal === nextLayout.fitsHorizontal &&
        current.reason === nextLayout.reason
          ? current
          : nextLayout,
      );
      const options = Array.from(
        scaleElement.querySelectorAll<HTMLElement>('.likert-option'),
      );
      if (previousOrientationKey.current !== orientationKey) {
        previousOrientationKey.current = orientationKey;
        setActualOrientation(
          preference === 'horizontal' && !nextLayout.fitsHorizontal
            ? 'vertical'
            : nextLayout.orientation,
        );
      }
      if (actualOrientation === 'vertical' || !nextLayout.fitsHorizontal) {
        const rowHeight = Math.max(
          44,
          ...options.map((option) => option.scrollHeight),
        );
        scaleElement.style.setProperty('--likert-option-height', `${rowHeight}px`);
      }
      if (
        actualOrientation === 'horizontal' &&
        (!nextLayout.fitsHorizontal ||
        options.some(
          (option) =>
            option.getBoundingClientRect().width < 44 ||
            Array.from(
              option.querySelectorAll<HTMLElement>(
                '.likert-option__value, .likert-option__anchor',
              ),
            ).some((label) => label.scrollWidth > label.clientWidth),
        ))
      ) {
        setActualOrientation('vertical');
      }
    };

    updateLayout();
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateLayout)
        : undefined;
    observer?.observe(scaleElement);
    if (scaleElement.parentElement) observer?.observe(scaleElement.parentElement);
    window.addEventListener('resize', updateLayout);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateLayout);
    };
  }, [
    actualOrientation,
    orientationKey,
    preference,
    resolveLayout,
  ]);

  const handleSelectionChange = (value: string) => {
    if (disabled) return;
    setSelection(value);
    onAnswer(question._id, value);
  };

  return (
    <div className="likert-question">
      <div className="likert-question__header">
        <h3 className="likert-question__title">{question.question}</h3>
        {question.description && (
          <p className="likert-question__description">{question.description}</p>
        )}
      </div>

      <div className="likert-question__body">
        <div
          ref={scaleRef}
          className={`likert-scale likert-scale--${actualOrientation}`}
          role="radiogroup"
          aria-label={question.question}
          data-configured-orientation={question.orientationPreference || 'auto'}
          data-canonical-orientation={layout.orientation}
          data-orientation={actualOrientation}
          style={{ '--likert-option-count': question.scale.length } as React.CSSProperties}
        >
          {(Array.isArray(question.scale) ? question.scale : []).map((value, index) => {
            const isSelected = selection !== '' && selection === value;
            return (
              <label 
                key={`${value}-${index}`}
                className="likert-option"
              >
                <input
                  type="radio"
                  name={`likert-${question._id}`}
                  value={value}
                  aria-label={[
                    value,
                    index === 0 ? question.minLabel : undefined,
                    index === question.scale.length - 1
                      ? question.maxLabel
                      : undefined,
                  ]
                    .filter(Boolean)
                    .join(' ') || `Blank response option ${index + 1}`}
                  checked={isSelected}
                  onChange={() => handleSelectionChange(value)}
                  disabled={disabled}
                />
                <span className="likert-option__radio" aria-hidden="true" />
                <span className="likert-option__value">{value}</span>
                {index === 0 && question.minLabel && (
                  <span className="likert-option__anchor likert-option__anchor--min">
                    {question.minLabel}
                  </span>
                )}
                {index === question.scale.length - 1 && question.maxLabel && (
                  <span className="likert-option__anchor likert-option__anchor--max">
                    {question.maxLabel}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default LikertQuestion;
