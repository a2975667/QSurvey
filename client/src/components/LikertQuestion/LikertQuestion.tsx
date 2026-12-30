import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import './likertQuestion.css';
import {
  LikertOrientation,
  LikertOrientationPreference,
  resolveReadyLikertOrientation,
  useLikertFontReadiness,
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
    required?: boolean;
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
  const fontReadiness = useLikertFontReadiness(question.scale, question.minLabel, question.maxLabel);
  const layout = resolveReadyLikertOrientation(question.scale, question.minLabel, question.maxLabel, preference, fontReadiness);
  const [actualOrientation, setActualOrientation] = useState<LikertOrientation>(
    layout.orientation,
  );
  const orientationKey = JSON.stringify([
    question._id,
    question.scale,
    question.minLabel,
    question.maxLabel,
    preference,
    fontReadiness,
  ]);
  const previousOrientationKey = useRef('');
  
  useEffect(() => {
    setSelection(initialSelection);
  }, [initialSelection]);

  useLayoutEffect(() => {
    const scaleElement = scaleRef.current;
    if (!scaleElement) return undefined;

    const updateLayout = () => {
      const options = Array.from(
        scaleElement.querySelectorAll<HTMLElement>('.likert-option'),
      );
      if (previousOrientationKey.current !== orientationKey) {
        previousOrientationKey.current = orientationKey;
        setActualOrientation(layout.orientation);
      }
      if (
        actualOrientation === 'horizontal' &&
        options.some(
          (option) =>
            option.getBoundingClientRect().width < 44 ||
            Array.from(
              option.querySelectorAll<HTMLElement>(
                '.likert-option__value, .likert-option__anchor',
              ),
            ).some((label) => label.scrollWidth > label.clientWidth),
        )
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
    layout.orientation,
    orientationKey,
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
          <p
            id={`likert-description-${question._id}`}
            className="likert-question__description"
          >
            {question.description}
          </p>
        )}
      </div>

      <div className="likert-question__body" aria-busy={fontReadiness === 'pending' || undefined}>
        {fontReadiness === 'pending' ? (
          <p role="status" className="likert-question__description">Loading response options…</p>
        ) : (
        <div
          ref={scaleRef}
          className={`likert-scale likert-scale--${actualOrientation}`}
          role="radiogroup"
          aria-label={question.question}
          aria-describedby={
            question.description
              ? `likert-description-${question._id}`
              : undefined
          }
          aria-required={question.required !== false}
          data-configured-orientation={question.orientationPreference || 'auto'}
          data-canonical-orientation={layout.orientation}
          data-orientation={actualOrientation}
          style={{ '--likert-option-count': question.scale.length } as React.CSSProperties}
        >
          {(Array.isArray(question.scale) ? question.scale : []).map((value, index) => {
            const isSelected = selection !== '' && selection === value;
            const minAnchor = index === 0 && question.minLabel !== value ? question.minLabel : undefined;
            const maxAnchor = index === question.scale.length - 1 && question.maxLabel !== value && question.maxLabel !== minAnchor ? question.maxLabel : undefined;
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
                    minAnchor,
                    maxAnchor,
                  ]
                    .filter(Boolean)
                    .join(' ') || `Blank response option ${index + 1}`}
                  checked={isSelected}
                  onChange={() => handleSelectionChange(value)}
                  disabled={disabled}
                />
                <span className="likert-option__radio" aria-hidden="true" />
                <span className="likert-option__labels">
                  <span className="likert-option__value">{value}</span>
                  {minAnchor && (
                    <span className="likert-option__anchor">{minAnchor}</span>
                  )}
                  {maxAnchor && (
                    <span className="likert-option__anchor">{maxAnchor}</span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
        )}
      </div>
    </div>
  );
};

export default LikertQuestion;
