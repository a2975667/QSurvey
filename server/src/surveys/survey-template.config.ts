import { EXAMPLE_SURVEYS } from '../examples/example-surveys';

export const normalizeSurveyTemplateId = (surveyId: string): string =>
  surveyId.trim().toLowerCase();

export const SURVEY_TEMPLATE_IDS = new Set<string>(
  EXAMPLE_SURVEYS.map(({ _id }) => _id),
);

export const isSurveyTemplateId = (surveyId: string): boolean =>
  SURVEY_TEMPLATE_IDS.has(normalizeSurveyTemplateId(surveyId));
