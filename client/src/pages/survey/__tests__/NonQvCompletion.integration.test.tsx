import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';

import SurveyView from '../SurveyView';
import metadataSlice, { fetchMetaData } from '../../../features/metadataSlice';
import questionsSlice, { fetchSampleQuestions } from '../../../features/questionsSlice';
import surveysSlice, { fetchSurveyData } from '../../../features/surveysSlice';
import unifiedResponsesReducer, { setLikertSelection, setTextAnswer, startSurveySession } from '../../../features/unifiedResponsesSlice';
import { fetchSurveyResponseByUUID } from '../../../features/options/api/options.api';
import authReducer from '../../../features/authSlice';
import { completeSurveySubmission } from '../../../components/QsNavBar/submission';

const SURVEY_ID = 'survey-nonqv';
const defaultBackendQuestions = [
  {
    _id: 'likert-1',
    question: 'Satisfaction',
    description: 'Rate your satisfaction',
    type: 'likert',
    position: 0,
    scale: ['1', '2', '3'],
    minLabel: 'Low',
    maxLabel: 'High',
  },
  {
    _id: 'text-1',
    question: 'Comment',
    description: 'Tell us more',
    type: 'text',
    position: 1,
    multiline: true,
  },
];

const buildFetchSampleQuestionsAction = (payload: any, arg: any) => ({
  type: 'questions/fetchSampleQuestions/fulfilled',
  payload,
  meta: { arg },
});

const mockNavigate = jest.fn();

jest.mock(
  'react-router-dom',
  () => {
    const React = require('react');
    return {
      __esModule: true,
      useSearchParams: () => [new URLSearchParams(), jest.fn()],
      useNavigate: () => mockNavigate,
      useParams: () => ({ id: SURVEY_ID }),
      Link: ({ children, to }: { children: React.ReactNode; to?: string }) =>
        React.createElement('a', { href: to || '#' }, children),
    };
  },
  { virtual: true },
);

jest.mock('../../../components/QsNavBar/submission', () => {
  const completeSurveySubmission = jest.fn(async () => {});
  return {
    __esModule: true,
    completeSurveySubmission,
    submitQvQuestion: jest.fn(),
  };
});

jest.mock('../../../features/metadataSlice', () => {
  const actual = jest.requireActual('../../../features/metadataSlice');
  const fulfilledPayload = {
    _id: SURVEY_ID,
    surveyId: SURVEY_ID,
    settings: { isAvailable: true },
    sKey: null,
    uKey: null,
    uuid: null,
    resumeUuid: null,
  };
  const fetchMetaData = (...args: any[]) => ({
    type: 'questions/fetchMetaData/fulfilled',
    payload: fulfilledPayload,
    meta: { arg: args[0] },
  });
  (fetchMetaData as any).pending = { type: 'questions/fetchMetaData/pending' };
  (fetchMetaData as any).fulfilled = { type: 'questions/fetchMetaData/fulfilled', match: () => true };
  (fetchMetaData as any).rejected = { type: 'questions/fetchMetaData/rejected', match: () => false };

  return {
    __esModule: true,
    ...actual,
    fetchMetaData,
  };
});

jest.mock('../../../features/questionsSlice', () => {
  const actual = jest.requireActual('../../../features/questionsSlice');
  const fetchSampleQuestions = jest.fn((...args: any[]) =>
    buildFetchSampleQuestionsAction(defaultBackendQuestions, args[0]),
  );
  (fetchSampleQuestions as any).pending = { type: 'questions/fetchSampleQuestions/pending' };
  (fetchSampleQuestions as any).fulfilled = { type: 'questions/fetchSampleQuestions/fulfilled', match: () => true };
  (fetchSampleQuestions as any).rejected = { type: 'questions/fetchSampleQuestions/rejected', match: () => false };

  return {
    __esModule: true,
    ...actual,
    fetchSampleQuestions,
  };
});

jest.mock('../../../features/surveysSlice', () => {
  const actual = jest.requireActual('../../../features/surveysSlice');
  const fetchSurveyData = (...args: any[]) => ({
    type: 'surveys/fetchSurveyData/fulfilled',
    payload: { questionGroups: [] },
    meta: { arg: args[0] },
  });
  (fetchSurveyData as any).pending = { type: 'surveys/fetchSurveyData/pending' };
  (fetchSurveyData as any).fulfilled = { type: 'surveys/fetchSurveyData/fulfilled', match: () => true };
  (fetchSurveyData as any).rejected = { type: 'surveys/fetchSurveyData/rejected', match: () => false };

  return {
    __esModule: true,
    ...actual,
    fetchSurveyData,
  };
});

const buildStore = () =>
  configureStore({
    reducer: {
      metadata: metadataSlice.reducer,
      questions: questionsSlice.reducer,
      surveys: surveysSlice.reducer,
      unifiedResponses: unifiedResponsesReducer,
      auth: authReducer.reducer,
    },
  });

describe('Non-QV submission completes using result ids', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchSampleQuestions as jest.Mock).mockImplementation((arg: any) =>
      buildFetchSampleQuestionsAction(defaultBackendQuestions, arg),
    );
  });

  it('calls completion with ids returned from batch submission', async () => {
    const fetchMock = jest.fn(async (url: any) => {
      if (typeof url === 'string' && url.includes('/survey/responses/batch')) {
        return {
          ok: true,
          json: async () => ({
            surveyResponse: { _id: 'resp-123', uuid: 'uuid-123' },
            questionResponses: [],
          }),
        } as any;
      }
      return { ok: true, json: async () => ({}) } as any;
    });
    (global as any).fetch = fetchMock;

    const store = buildStore();
    store.dispatch(fetchMetaData(SURVEY_ID) as any);
    store.dispatch(fetchSampleQuestions(SURVEY_ID) as any);
    store.dispatch(fetchSurveyData(SURVEY_ID) as any);
    store.dispatch(setLikertSelection({ questionId: 'likert-1', selection: '3' }));
    store.dispatch(setTextAnswer({ questionId: 'text-1', text: 'hello' }));

    render(
      <Provider store={store}>
        <SurveyView />
      </Provider>,
    );

    const submitButton = await screen.findByRole('button', { name: /submit responses/i });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(completeSurveySubmission).toHaveBeenCalled();
    });

    const payload = (completeSurveySubmission as jest.Mock).mock.calls[0][0];
    expect(payload.surveyResponseId).toBe('resp-123');
    expect(payload.uuid).toBe('uuid-123');
    expect(mockNavigate).toHaveBeenCalledWith(`/survey/${SURVEY_ID}/complete`);
  });

  it('starts on the text block page when newPage is enabled without inserting a blank page', async () => {
    const textBlockQuestions = [
      {
        _id: 'tb-1',
        type: 'text_block',
        content: '<h1>Section 1</h1>',
        newPage: true,
        position: 0,
      },
      {
        _id: 'text-1',
        question: 'First question',
        description: 'Describe',
        type: 'text',
        position: 1,
        multiline: false,
      },
    ];
    (fetchSampleQuestions as jest.Mock).mockImplementation((arg: any) =>
      buildFetchSampleQuestionsAction(textBlockQuestions, arg),
    );

    const store = buildStore();
    store.dispatch(fetchMetaData(SURVEY_ID) as any);
    store.dispatch(fetchSampleQuestions(SURVEY_ID) as any);
    store.dispatch(fetchSurveyData(SURVEY_ID) as any);

    render(
      <Provider store={store}>
        <SurveyView />
      </Provider>,
    );

    await screen.findByRole('heading', { name: 'Section 1' });
    await screen.findByText('First question');
  });

  it('keeps one response across skipped-only first and last pages and completes once', async () => {
    const pageQuestions = [
      { ...defaultBackendQuestions[1], _id: 'first', question: 'First optional', position: 0, required: false },
      { _id: 'break-1', type: 'text_block', content: 'Rating page', newPage: true, position: 1 },
      { ...defaultBackendQuestions[0], position: 2 },
      { _id: 'break-2', type: 'text_block', content: 'Last page', newPage: true, position: 3 },
      { ...defaultBackendQuestions[1], _id: 'last', question: 'Last optional', position: 4, multiline: false, required: false },
    ];
    (fetchSampleQuestions as jest.Mock).mockImplementation((arg: any) =>
      buildFetchSampleQuestionsAction(pageQuestions, arg),
    );
    const batches: any[] = [];
    (global as any).fetch = jest.fn(async (_url: any, options: any) => {
      batches.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({ surveyResponse: { _id: 'resp-one', uuid: 'uuid-one' }, questionResponses: [] }),
      };
    });
    const store = buildStore();
    render(<Provider store={store}><SurveyView /></Provider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByText('Satisfaction');
    expect(batches[0]).toMatchObject({ skippedQuestionIds: ['first'] });
    expect(batches[0]).not.toHaveProperty('responses');
    expect(completeSurveySubmission).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: '3 High' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Last optional');
    fireEvent.change(screen.getByPlaceholderText('Type your answer here...'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: /submit responses/i }));
    await waitFor(() => expect(completeSurveySubmission).toHaveBeenCalledTimes(1));
    expect(batches).toHaveLength(3);
    expect(batches[1]).toMatchObject({ uuid: 'uuid-one', surveyResponseId: 'resp-one', responses: [{ questionId: 'likert-1' }] });
    expect(batches[2]).toMatchObject({ uuid: 'uuid-one', surveyResponseId: 'resp-one', skippedQuestionIds: ['last'] });
    expect(batches[2]).not.toHaveProperty('responses');
    expect(completeSurveySubmission).toHaveBeenCalledWith(expect.objectContaining({ uuid: 'uuid-one', surveyResponseId: 'resp-one' }));
  });

  it('completes an entirely skipped optional survey without an empty responses array', async () => {
    (fetchSampleQuestions as jest.Mock).mockImplementation((arg: any) =>
      buildFetchSampleQuestionsAction([{ ...defaultBackendQuestions[1], required: false }], arg),
    );
    const batches: any[] = [];
    (global as any).fetch = jest.fn(async (_url: any, options: any) => {
      batches.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ surveyResponse: { _id: 'resp-empty', uuid: 'uuid-empty' }, questionResponses: [] }) };
    });
    render(<Provider store={buildStore()}><SurveyView /></Provider>);
    fireEvent.click(await screen.findByRole('button', { name: /submit responses/i }));
    await waitFor(() => expect(completeSurveySubmission).toHaveBeenCalledTimes(1));
    expect(batches).toEqual([expect.objectContaining({ skippedQuestionIds: ['text-1'] })]);
    expect(batches[0]).not.toHaveProperty('responses');
    expect(completeSurveySubmission).toHaveBeenCalledWith(expect.objectContaining({ surveyResponseId: 'resp-empty', uuid: 'uuid-empty' }));
  });

  it.each([false, true])('clears saved optional text after Previous (resumed: %p)', async (resumed) => {
    const pageQuestions = [
      { ...defaultBackendQuestions[1], position: 0, required: false },
      { _id: 'break', type: 'text_block', content: 'Second page', newPage: true, position: 1 },
      { ...defaultBackendQuestions[0], position: 2 },
    ];
    (fetchSampleQuestions as jest.Mock).mockImplementation((arg: any) =>
      buildFetchSampleQuestionsAction(pageQuestions, arg),
    );
    const batches: any[] = [];
    let savedText: string | undefined = resumed ? 'Saved feedback' : undefined;
    (global as any).fetch = jest.fn(async (_url: any, options: any) => {
      const batch = JSON.parse(options.body);
      batches.push(batch);
      if (batch.skippedQuestionIds?.includes('text-1')) savedText = undefined;
      const textResponse = batch.responses?.find((entry: any) => entry.questionId === 'text-1');
      if (textResponse) savedText = textResponse.responseContent.text;
      return {
        ok: true,
        json: async () => ({
          surveyResponse: { _id: 'resp-saved', uuid: 'uuid-saved' },
          questionResponses: savedText === undefined ? [] : [{ _id: 'qr-text', questionId: 'text-1', responseContent: { text: savedText } }],
        }),
      };
    });
    const store = buildStore();
    store.dispatch(startSurveySession({ surveyId: SURVEY_ID, surveyResponseId: resumed ? 'resp-saved' : null, uuid: resumed ? 'uuid-saved' : undefined }));
    if (resumed) {
      store.dispatch(fetchSurveyResponseByUUID.fulfilled({
        _id: 'resp-saved', uuid: 'uuid-saved',
        questionResponses: [{ _id: 'qr-text', questionId: 'text-1', responseContent: { text: 'Saved feedback' } }],
      }, 'resume', { surveyId: SURVEY_ID, uuid: 'uuid-saved' }) as any);
    }
    render(<Provider store={store}><SurveyView /></Provider>);
    const input = await screen.findByPlaceholderText('Type your answer here...');
    expect(input).toHaveValue(resumed ? 'Saved feedback' : '');
    if (!resumed) fireEvent.change(input, { target: { value: 'Saved feedback' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Satisfaction');
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    fireEvent.change(await screen.findByPlaceholderText('Type your answer here...'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Satisfaction');
    expect(batches[1]).toMatchObject({ uuid: 'uuid-saved', surveyResponseId: 'resp-saved', skippedQuestionIds: ['text-1'] });
    expect(batches[1]).not.toHaveProperty('responses');
    expect(savedText).toBeUndefined();
    expect(store.getState().unifiedResponses.questionResponseIds['text-1']).toBeUndefined();
    fireEvent.click(screen.getByRole('radio', { name: '3 High' }));
    fireEvent.click(screen.getByRole('button', { name: /submit responses/i }));
    await waitFor(() => expect(completeSurveySubmission).toHaveBeenCalledTimes(1));
    expect(batches).toHaveLength(3);
    expect(completeSurveySubmission).toHaveBeenCalledWith(expect.objectContaining({ surveyResponseId: 'resp-saved', uuid: 'uuid-saved' }));
  });
});
