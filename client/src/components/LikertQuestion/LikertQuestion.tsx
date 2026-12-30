import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  const layout = useMemo(
    () =>
      resolveMeasuredLikertOrientation(
        question.scale,
        question.minLabel,
        question.maxLabel,
        question.orientationPreference || 'auto',
      ),
    [
      question.scale,
      question.minLabel,
      question.maxLabel,
      question.orientationPreference,
    ],
  );
  const initialActualOrientation =
    question.orientationPreference === 'horizontal' && !layout.fitsHorizontal
      ? 'vertical'
      : layout.orientation;
  const [actualOrientation, setActualOrientation] =
    useState<LikertOrientation>(initialActualOrientation);
  
  useEffect(() => {
    setSelection(initialSelection);
  }, [initialSelection]);

  useEffect(() => {
    setActualOrientation(initialActualOrientation);
  }, [initialActualOrientation, question._id]);

  useEffect(() => {
    const scaleElement = scaleRef.current;
    if (!scaleElement) return undefined;

    const updateLayout = () => {
      const options = Array.from(
        scaleElement.querySelectorAll<HTMLElement>('.likert-option'),
      );
      if (actualOrientation === 'vertical') {
        const rowHeight = Math.max(
          44,
          ...options.map((option) => option.scrollHeight),
        );
        scaleElement.style.setProperty('--likert-option-height', `${rowHeight}px`);
      } else if (
        options.some(
          (option) =>
            option.getBoundingClientRect().width < 44 ||
            option.scrollWidth > option.clientWidth,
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
    window.addEventListener('resize', updateLayout);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateLayout);
    };
  }, [actualOrientation, initialActualOrientation, question._id]);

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
        >
          {(Array.isArray(question.scale) ? question.scale : []).map((value, index) => {
            const isSelected = selection === value;
            return (
              <label 
                key={`${value}-${index}`}
                className="likert-option"
              >
                <input
                  type="radio"
                  name={`likert-${question._id}`}
                  value={value}
                  checked={isSelected}
                  onChange={() => handleSelectionChange(value)}
                  disabled={disabled}
                />
                <span className="likert-option__radio" aria-hidden="true" />
                <span className="likert-option__value">{value}</span>
              </label>
            );
          })}
        </div>

        <div className="likert-scale-labels">
          <span className="likert-label likert-label--min">{question.minLabel || ''}</span>
          <span className="likert-label likert-label--max">{question.maxLabel || ''}</span>
        </div>
      </div>
    </div>
  );
};

export default LikertQuestion;
