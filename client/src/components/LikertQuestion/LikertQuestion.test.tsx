import { fireEvent, render, screen } from '@testing-library/react';
import LikertQuestion from './LikertQuestion';

describe('LikertQuestion', () => {
  const question = {
    _id: 'l1',
    question: 'How satisfied are you?',
    description: '1 to 5 scale',
    scale: ['1', '2', '3', '4', '5'],
    minLabel: 'Low',
    maxLabel: 'High',
  };

  it('selects via radio buttons on desktop layout', () => {
    const onAnswer = jest.fn();
    render(
      <LikertQuestion
        question={question}
        onAnswer={onAnswer}
      />,
    );

    const option = screen.getByLabelText('3');
    fireEvent.click(option);

    expect(onAnswer).toHaveBeenCalledWith('l1', '3');
    expect((option as HTMLInputElement).checked).toBe(true);
  });

  it('keeps the same radio controls instead of replacing them with a dropdown', () => {
    const onAnswer = jest.fn();
    render(
      <LikertQuestion
        question={question}
        onAnswer={onAnswer}
      />,
    );

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    const option = screen.getByLabelText('4');
    fireEvent.click(option);

    expect(onAnswer).toHaveBeenCalledWith('l1', '4');
    expect((option as HTMLInputElement).checked).toBe(true);
  });

  it('renders all scale options and labels for wider scales without trimming', () => {
    const onAnswer = jest.fn();
    const wideQuestion = {
      ...question,
      _id: 'l-wide',
      minLabel: 'Lowest',
      maxLabel: 'Highest',
      scale: ['1','2','3','4','5','6','7','8','9','10'],
    };

    const { container } = render(
      <LikertQuestion
        question={wideQuestion}
        onAnswer={onAnswer}
      />,
    );

    const radioGroup = screen.getByRole('radiogroup', { name: wideQuestion.question });
    const options = radioGroup.querySelectorAll('.likert-option');

    expect(options.length).toBe(wideQuestion.scale.length);
    expect(screen.getByText('Lowest')).toBeInTheDocument();
    expect(screen.getByText('Highest')).toBeInTheDocument();
    const firstRadio = container.querySelector('input[type="radio"]');
    expect(firstRadio?.getAttribute('name')).toBe(`likert-${wideQuestion._id}`);
  });

  it('associates endpoint labels with their options and leaves an empty legacy choice unanswered', () => {
    render(
      <LikertQuestion
        question={{
          ...question,
          scale: ['', 'Agree', 'Agree'],
        }}
        onAnswer={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('Low')).toBeInTheDocument();
    expect(screen.getByLabelText('Agree High')).toBeInTheDocument();
    expect(screen.getByRole('radiogroup')).toHaveAttribute(
      'aria-describedby',
      'likert-description-l1',
    );
    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-required', 'true');
    expect(screen.getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
  });

  it('keeps each authored full label once when it is also an endpoint anchor', () => {
    render(
      <LikertQuestion
        question={{
          ...question,
          scale: ['Very dissatisfied', 'Neutral', 'Very satisfied'],
          minLabel: 'Very dissatisfied',
          maxLabel: 'Very satisfied',
          orientationPreference: 'vertical',
        }}
        onAnswer={jest.fn()}
      />,
    );
    expect(screen.getAllByText('Very dissatisfied')).toHaveLength(1);
    expect(screen.getAllByText('Very satisfied')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: 'Very dissatisfied' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Very satisfied' })).not.toBeChecked();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
  });

  it('uses the flat vertical layout for a stored Vertical preference and keeps zero selectable', () => {
    const onAnswer = jest.fn();
    render(
      <LikertQuestion
        question={{
          ...question,
          scale: ['0', '1'],
          orientationPreference: 'vertical',
        }}
        onAnswer={onAnswer}
        initialSelection="0"
      />,
    );

    const radioGroup = screen.getByRole('radiogroup', { name: question.question });
    expect(radioGroup).toHaveAttribute('data-configured-orientation', 'vertical');
    expect(radioGroup).toHaveAttribute('data-orientation', 'vertical');
    expect(screen.getByLabelText('0 Low')).toBeChecked();
    expect(radioGroup.querySelectorAll('input[type="radio"]')).toHaveLength(2);
  });

  it('renders disabled native radios without changing the saved selection', () => {
    render(
      <LikertQuestion
        question={question}
        onAnswer={jest.fn()}
        initialSelection="2"
        disabled
      />,
    );

    expect(screen.getByLabelText('2')).toBeChecked();
    expect(screen.getByLabelText('2')).toBeDisabled();
  });

  it('falls back to vertical when a horizontal target stops fitting and keeps the answer and focus', async () => {
    let narrowed = false;
    const canvasContext = {
      font: '',
      measureText: () => ({ width: 10 }),
    };
    const fontDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [{ status: 'loaded' }] } });
    const canvasDescriptor = Object.getOwnPropertyDescriptor(
      global,
      'CanvasRenderingContext2D',
    );
    const clientWidthDescriptor = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientWidth',
    );
    const scrollWidthDescriptor = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'scrollWidth',
    );
    Object.defineProperty(global, 'CanvasRenderingContext2D', {
      configurable: true,
      value: function CanvasRenderingContext2D() {},
    });
    const getContext = jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(canvasContext as any);
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return this.classList?.contains('likert-option') ? (narrowed ? 40 : 56) : 320;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get() {
        return this.classList?.contains('likert-option') && narrowed ? 56 : 10;
      },
    });
    const getBoundingClientRect = jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const width = this.classList?.contains('likert-option')
          ? narrowed
            ? 40
            : 56
          : 320;
        return { width, height: 44, top: 0, right: width, bottom: 44, left: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      });

    try {
      render(
        <LikertQuestion
          question={{
            ...question,
            scale: ['0', '1'],
            orientationPreference: 'horizontal',
          }}
          onAnswer={jest.fn()}
          initialSelection="0"
        />,
      );

      const radioGroup = await screen.findByRole('radiogroup', { name: question.question });
      const selectedRadio = screen.getByLabelText('0 Low');
      expect(radioGroup).toHaveAttribute('data-orientation', 'horizontal');
      selectedRadio.focus();

      narrowed = true;
      fireEvent.resize(window);

      expect(radioGroup).toHaveAttribute('data-orientation', 'vertical');
      expect(selectedRadio).toBeChecked();
      expect(document.activeElement).toBe(selectedRadio);

      narrowed = false;
      fireEvent.resize(window);
      expect(radioGroup).toHaveAttribute('data-orientation', 'vertical');
    } finally {
      if (fontDescriptor) Object.defineProperty(document, 'fonts', fontDescriptor);
      else delete (document as any).fonts;
      getContext.mockRestore();
      getBoundingClientRect.mockRestore();
      if (clientWidthDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidthDescriptor);
      } else {
        delete (HTMLElement.prototype as any).clientWidth;
      }
      if (scrollWidthDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'scrollWidth', scrollWidthDescriptor);
      } else {
        delete (HTMLElement.prototype as any).scrollWidth;
      }
      if (canvasDescriptor) {
        Object.defineProperty(global, 'CanvasRenderingContext2D', canvasDescriptor);
      } else {
        delete (global as any).CanvasRenderingContext2D;
      }
    }
  });
});
