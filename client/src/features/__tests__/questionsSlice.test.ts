import questionsSlice, { fetchSampleQuestions } from '../questionsSlice';

describe('questionsSlice fetch lifecycle', () => {
  it('clears loadedSurveyId when fetchSampleQuestions is rejected', () => {
    const surveyId = 'survey-1';
    const requestId = 'req-1';

    const pendingState = questionsSlice.reducer(
      undefined,
      fetchSampleQuestions.pending(requestId, surveyId),
    );

    expect(pendingState.loaded).toBe(false);
    expect(pendingState.loadedSurveyId).toBe(surveyId);

    const rejectedState = questionsSlice.reducer(
      pendingState,
      fetchSampleQuestions.rejected(new Error('network fail'), requestId, surveyId),
    );

    expect(rejectedState.loaded).toBe(false);
    expect(rejectedState.loadedSurveyId).toBeUndefined();
  });

  it('keeps explicit text required values and defaults legacy questions to required', () => {
    const questions = [
      {
        _id: 'text-optional',
        type: 'text',
        question: 'Optional',
        required: false,
        multiline: false,
        maxLength: 120,
      },
      {
        _id: 'text-legacy',
        type: 'text',
        question: 'Legacy required',
        multiline: true,
        maxLength: 500,
      },
      {
        _id: 'text-required',
        type: 'text',
        question: 'Required',
        required: true,
        multiline: false,
        maxLength: 200,
      },
    ];
    const state = questionsSlice.reducer(
      undefined,
      fetchSampleQuestions.fulfilled(questions, 'req-2', 'survey-2'),
    );

    expect(state.byId['text-optional']).toMatchObject({
      required: false,
      multiline: false,
      maxLength: 120,
    });
    expect(state.byId['text-legacy']).toMatchObject({
      required: true,
      multiline: true,
      maxLength: 500,
    });
    expect(state.byId['text-required']).toMatchObject({
      required: true,
      multiline: false,
      maxLength: 200,
    });
  });
});
