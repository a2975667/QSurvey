import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { API_PREFIX } from "../config";
import { IBackendQuestion } from "../types/backendTypes";
import { IQuestion } from "../types/coreTypes";
import { normalizeQuestionType } from "../utils/questionType";
import { debugLog } from "../utils/debugLog";

interface IQuestionSlice {
  loaded: Boolean;
  loadedSurveyId?: string;
  order: string[];
  byId: {
    [key: string]: IQuestion;
  }
}

export const fetchSampleQuestions = createAsyncThunk<IBackendQuestion[], string>(
  "questions/fetchSampleQuestions",
  async (surveyKey) => {
    try {
      debugLog('Fetching survey data from:', API_PREFIX + '/surveys/' + surveyKey);
      const response = await fetch(API_PREFIX + '/surveys/' + surveyKey);
      const data = await response.json();
      debugLog('Survey data response:', data);
      debugLog('Questions array:', data.questions);
      
      if (data.questions && Array.isArray(data.questions)) {
        // Check first question for debugging
        if (data.questions.length > 0) {
          const firstQuestion = data.questions[0];
          debugLog('First question:', firstQuestion);
          if (firstQuestion.options) {
            debugLog('First question has options:', firstQuestion.options.length);
          } else {
            debugLog('First question has no options array');
          }
        }
      } else {
        debugLog('No questions array found in response data:', data);
      }
      
      return data.questions || [];
    } catch (error) {
      console.error('Error fetching survey questions', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
      throw error;
    }
  }
);

const initialState: IQuestionSlice = {
  loaded: false,
  loadedSurveyId: undefined,
  order: [],
  byId: {}
}

const questionsSlice = createSlice({
  name: "questions",
  initialState,
  reducers: {
    initQuestionOptionsByQuestionID: (state, action) => {
      const { questionID, options } = action.payload;
      state.byId[questionID].options = options;
    },
    clearQuestionsState: (state) => {
      state.loaded = false;
      state.loadedSurveyId = undefined;
      state.order = [];
      state.byId = {};
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchSampleQuestions.fulfilled, (state, action) => {
        const tmpQuestionSlice: IQuestionSlice = {
          loaded: false,
          loadedSurveyId: action.meta?.arg,
          order: [],
          byId: {}
        }

        // Add null checks for action.payload and ensure safe access to properties
        if (Array.isArray(action.payload)) {
          action.payload.forEach((question: IBackendQuestion, index: number) => {
            try {
              // Ensure question has all required properties
              if (!question || !question._id) {
                console.warn('Invalid question data', {
                  index,
                  valueType: question === null ? 'null' : typeof question,
                });
                return; // Skip this invalid question
              }
              
              const rawQuestionType =
                question.type ||
                (question.setting && (question.setting as any).questionType) ||
                'unknown';
              const normalizedType =
                normalizeQuestionType(String(rawQuestionType || '')) || 'unknown';

              // Create base question properties
              let tmpQuestion: IQuestion = {
                question: question.question || '',
                questionId: question._id,
                description: question.description || '',
                type: normalizedType,
                status: "Incomplete",
                position: index,
                respondentResultsEnabled: question.respondentResultsEnabled,
              };
              
              // Add type-specific properties
              if (normalizedType === 'likert') {
                // Handle Likert question type
                tmpQuestion = {
                  ...tmpQuestion,
                  scale: question.scale || ['1', '2', '3', '4', '5'],
                  minLabel: question.minLabel,
                  maxLabel: question.maxLabel,
                  groupId: question.groupId
                };
              } else if (normalizedType === 'selection') {
                tmpQuestion = {
                  ...tmpQuestion,
                  options: Array.isArray(question.options) ? question.options : [],
                  selectionMode: question.selectionMode || 'single',
                  displayControl: question.displayControl || 'radio',
                  required: Boolean(question.required),
                  minSelections: question.minSelections,
                  maxSelections: question.maxSelections,
                  randomizeOptions: Boolean(question.randomizeOptions),
                  controlRuleThresholds: question.controlRuleThresholds,
                  groupId: question.groupId,
                };
              } else if (normalizedType === 'text') {
                // Handle Text question type
                tmpQuestion = {
                  ...tmpQuestion,
                  multiline: question.multiline || false,
                  required: question.required !== false,
                  maxLength: question.maxLength,
                  groupId: question.groupId
                };
              } else if (normalizedType === 'text_block') {
                // Handle Text block question type
                tmpQuestion = {
                  ...tmpQuestion,
                  content: question.content || '',
                  newPage: Boolean(question.newPage),
                };
              } else if (normalizedType === 'approval') {
                const maxApprovals =
                  typeof question.maxApprovals === 'number' &&
                  Number.isInteger(question.maxApprovals) &&
                  question.maxApprovals >= 1
                    ? question.maxApprovals
                    : undefined;
                tmpQuestion = {
                  ...tmpQuestion,
                  options: Array.isArray(question.options) ? question.options : [],
                  randomizeOptions: question.randomizeOptions !== false,
                  maxApprovals,
                  unlimitedApprovals: question.unlimitedApprovals === true,
                };
              } else {
                // Default to QV/QS question type
                if (!Array.isArray(question.options)) {
                  console.warn('Skipping question without options array', {
                    index,
                    questionType: normalizedType,
                    hasQuestionId: Boolean(question._id),
                  });
                  return;
                }

                tmpQuestion = {
                  ...tmpQuestion,
                  rawOptions: question.options || [],
                  options: Array.isArray(question.options) 
                    ? question.options.map(option => option?.optionId || '')
                    : [],
                  totalCredits: question.setting?.totalCredits || 0,
                  setting: question.setting,
                };
              }
              const questionId = question._id;
              tmpQuestionSlice.byId[questionId] = tmpQuestion;
              tmpQuestionSlice.order.push(questionId);
            } catch (e) {
              console.error('Error processing question', {
                index,
                errorName: e instanceof Error ? e.name : typeof e,
                hasQuestionId: Boolean(question?._id),
              });
            }
          });
        } else {
          console.warn('Expected array of questions but received', {
            payloadType:
              action.payload === null ? 'null' : typeof action.payload,
          });
        }

        // update the inital state with tmpQuestionSlice
        state.byId = tmpQuestionSlice.byId;
        state.order = tmpQuestionSlice.order;
        state.loaded = true;
        state.loadedSurveyId = action.meta?.arg;
      })
      .addCase(fetchSampleQuestions.rejected, (state, action) => {
        state.loaded = false;
        state.loadedSurveyId = undefined;
      })
      .addCase(fetchSampleQuestions.pending, (state, action) => {
        state.loaded = false;
        state.loadedSurveyId = action.meta?.arg;
      });
  },
});

// export const { updateQuestionByquestionID, updateQuestionStatusByQuestionID } = questionsSlice.actions;
export const { initQuestionOptionsByQuestionID, clearQuestionsState } = questionsSlice.actions;

export default questionsSlice;



// updateQuestionByquestionID: (state, action) => {
//   const { questionID, question }: { questionID: string, question: IQuestion } = action.payload;
//   state[questionID] = question;
// },
// updateQuestionStatusByQuestionID: (state, action) => {
//   const { questionID, status } = action.payload;
//   state[questionID].status = status;
// },


// addQuestion: (state, action) => {
//   const { question } = action.payload;
//   state.byId[question.questionID] = question;
//   state.allIds.push(question.questionID);
// },
