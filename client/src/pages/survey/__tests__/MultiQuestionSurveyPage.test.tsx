import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import MultiQuestionSurveyPage from '../components/MultiQuestionSurveyPage';
import metadataSlice from '../../../features/metadataSlice';
import questionsSlice from '../../../features/questionsSlice';
import surveysSlice from '../../../features/surveysSlice';
import unifiedResponsesReducer from '../../../features/unifiedResponsesSlice';

const mockMarkdownRendererSpy = jest.fn();

jest.mock('../../../components/common/markdownRendererContract', () => {
  const React = require('react');
  const actual = jest.requireActual('../../../components/common/markdownRendererContract');
  return {
    __esModule: true,
    ...actual,
    MarkdownRenderer: (props: any) => {
      mockMarkdownRendererSpy(props);
      return React.createElement(actual.MarkdownRenderer, props);
    },
  };
});

jest.mock(
  'react-router-dom',
  () => ({
    useSearchParams: () => [new URLSearchParams(), jest.fn()],
  }),
  { virtual: true },
);

const buildStore = (required?: boolean, multiline = false) => {
  const metadataState = metadataSlice.reducer(undefined, { type: '@@INIT' });
  const surveysState = surveysSlice.reducer(undefined, { type: '@@INIT' });
  const unifiedState = unifiedResponsesReducer(undefined, { type: '@@INIT' });

  const questionsState = {
    loaded: true,
    byId: {
      q1: {
        questionId: 'q1',
        type: 'likert',
        question: 'How satisfied are you?',
        description: '',
        status: 'Incomplete',
        position: 0,
        scale: ['1', '2', '3', '4', '5'],
        minLabel: 'Low',
        maxLabel: 'High',
      },
      q2: {
        questionId: 'q2',
        type: 'text',
        question: 'Any additional feedback?',
        description: '',
        status: 'Incomplete',
        position: 1,
        multiline,
        required,
        maxLength: 120,
      },
    },
  };

  return configureStore({
    reducer: {
      metadata: metadataSlice.reducer,
      questions: questionsSlice.reducer,
      auth: (state = { isAuthenticated: false }) => state,
      surveys: surveysSlice.reducer,
      unifiedResponses: unifiedResponsesReducer,
    },
    preloadedState: {
      metadata: metadataState,
      questions: questionsState,
      auth: { isAuthenticated: false },
      surveys: surveysState,
      unifiedResponses: unifiedState,
    },
  });
};

describe('MultiQuestionSurveyPage', () => {
  beforeEach(() => {
    mockMarkdownRendererSpy.mockClear();
  });

  it('enables submission once non-QV questions are answered', async () => {
    const store = buildStore();
    const onSubmit = jest.fn();

    render(
      <Provider store={store}>
        <MultiQuestionSurveyPage onSubmit={onSubmit} />
      </Provider>,
    );

    const submitButton = screen.getByRole('button', { name: /submit responses/i });
    expect(submitButton).toBeDisabled();

    const likertOption = screen.getByLabelText('3');
    await act(async () => {
      fireEvent.click(likertOption);
    });

    const textInput = screen.getByPlaceholderText('Type your answer here...');
    await act(async () => {
      fireEvent.change(textInput, { target: { value: 'Looks great!' } });
    });

    expect(submitButton).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(submitButton);
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('allows untouched, whitespace and erased optional text (multiline: %p)', (multiline) => {
    const store = buildStore(false, multiline);
    render(
      <Provider store={store}>
        <MultiQuestionSurveyPage onSubmit={jest.fn()} hasNextPage />
      </Provider>,
    );
    const nextButton = screen.getByRole('button', { name: 'Next' });
    expect(nextButton).toBeDisabled();
    fireEvent.click(screen.getByLabelText('3'));
    expect(nextButton).toBeEnabled();
    const input = screen.getByPlaceholderText('Type your answer here...');
    expect(input).toHaveAttribute('maxlength', '120');
    fireEvent.change(input, { target: { value: '   ' } });
    expect(nextButton).toBeEnabled();
    fireEvent.change(input, { target: { value: 'Feedback' } });
    fireEvent.change(input, { target: { value: '' } });
    expect(nextButton).toBeEnabled();
  });

  it.each([true, undefined])('blocks blank required text (required: %p)', (required) => {
    const store = buildStore(required);
    render(
      <Provider store={store}>
        <MultiQuestionSurveyPage onSubmit={jest.fn()} />
      </Provider>,
    );
    fireEvent.click(screen.getByLabelText('3'));
    const submitButton = screen.getByRole('button', { name: /submit responses/i });
    expect(submitButton).toBeDisabled();
    const input = screen.getByPlaceholderText('Type your answer here...');
    fireEvent.change(input, { target: { value: '   ' } });
    expect(submitButton).toBeDisabled();
    fireEvent.change(input, { target: { value: 'Feedback' } });
    expect(submitButton).toBeEnabled();
    fireEvent.change(input, { target: { value: '' } });
    expect(submitButton).toBeDisabled();
  });

  it('renders text blocks and allows navigation without answers', () => {
    const metadataState = metadataSlice.reducer(undefined, { type: '@@INIT' });
    const surveysState = surveysSlice.reducer(undefined, { type: '@@INIT' });
    const unifiedState = unifiedResponsesReducer(undefined, { type: '@@INIT' });

    const questionsState = {
      loaded: true,
      byId: {
        tb1: {
          questionId: 'tb1',
          type: 'text_block',
          question: '',
          description: '',
          status: 'Incomplete',
          position: 0,
          content: '## Welcome\n\nPlease read. Tom &amp; Jerry&nbsp;stay.\n\n<a href="javascript:alert(1)">bad link</a><script>alert(2)</script>',
          newPage: false,
        },
      },
    };

    const store = configureStore({
      reducer: {
        metadata: metadataSlice.reducer,
        questions: questionsSlice.reducer,
        auth: (state = { isAuthenticated: false }) => state,
        surveys: surveysSlice.reducer,
        unifiedResponses: unifiedResponsesReducer,
      },
      preloadedState: {
        metadata: metadataState,
        questions: questionsState,
        auth: { isAuthenticated: false },
        surveys: surveysState,
        unifiedResponses: unifiedState,
      },
    });

    const onSubmit = jest.fn();

    render(
      <Provider store={store}>
        <MultiQuestionSurveyPage onSubmit={onSubmit} questionIds={['tb1']} />
      </Provider>,
    );

    expect(screen.getByRole('heading', { name: 'Welcome' })).toBeInTheDocument();
    expect(mockMarkdownRendererSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        content: '## Welcome\n\nPlease read. Tom &amp; Jerry&nbsp;stay.\n\n<a href="javascript:alert(1)">bad link</a><script>alert(2)</script>',
        className: 'text-block-content',
        allowImages: true,
      }),
    );
    expect(document.body.textContent).toContain('Tom & Jerry\u00a0stay.');
    expect(document.body.innerHTML).not.toContain('&amp;amp;');
    expect(document.body.innerHTML).not.toContain('&amp;nbsp;');
    expect(screen.getByText('bad link')).not.toHaveAttribute('href');
    const submitButton = screen.getByRole('button', { name: /submit responses/i });
    expect(submitButton).toBeEnabled();
  });
});
