import { INestApplication } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { Connection, Model, mongo, Types, version as mongooseVersion } from 'mongoose';
import { resolveDatabaseConfig } from '../src/config/database-config';
import { Role } from '../src/auth/roles/role.enum';
import { Survey } from '../src/schemas/survey.schema';
import { User } from '../src/schemas/user.schema';
import { SurveyResponse } from '../src/schemas/surveyResponse.schema';
import { QuestionResponse } from '../src/schemas/questionResponse.schema';
import { TextInputQuestion } from '../src/schemas/questions/textInput/text-input.question.schema';
import { SurveysService } from '../src/surveys/surveys.service';
import { TextService } from '../src/questions/text/text.service';
import { UserResponseService } from '../src/response/user-response.service';

const marker = 'QSurvey DB compatibility ' + randomUUID();
const questionNames = [marker + ' first', marker + ' second'];
const surveyNames = [marker, marker + ' (Cloned)'];
const userId = new Types.ObjectId();
const originalEnv = process.env;
let app: INestApplication;
let connection: Connection;
let surveyModel: Model<any>;
let textModel: Model<any>;
let userModel: Model<any>;
let surveyResponseModel: Model<any>;
let questionResponseModel: Model<any>;

const toIds = (ids: any[]) => ids.map((id) => id.toString());
const testSurveyIds = async () =>
  (await surveyModel.find({
    title: { $in: surveyNames },
    collaborators: userId,
  }).select('_id').lean().exec()).map((survey) => survey._id);
const testQuestionIds = async () =>
  (await textModel.find({
    question: { $in: questionNames },
  }).select('_id').lean().exec()).map((question) => question._id);

async function verifyDeclaredIndexes(model: Model<any>) {
  const declared = model.schema.indexes();
  expect(declared.length).toBeGreaterThan(0);
  await model.createIndexes();
  const actual = await model.collection.indexes();
  for (const [key] of declared) {
    expect(actual.some((index) =>
      JSON.stringify(Object.entries(index.key)) === JSON.stringify(Object.entries(key)),
    )).toBe(true);
  }
}

beforeAll(async () => {
  // Never use ambient MONGO_URI, a developer .env file or a production database.
  // This suite is run only through the dedicated Jest configuration.
  const explicitProvider = process.env.QSURVEY_COMPAT_PROVIDER;
  if (!explicitProvider) throw new Error('QSURVEY_COMPAT_PROVIDER must be explicitly set.');
  const { uri } = resolveDatabaseConfig(explicitProvider, process.env.QSURVEY_COMPAT_MONGO_URI);
  const databaseName = new mongo.MongoClient(uri).options.dbName;
  if (!databaseName || !/^qsurvey_compat_[a-z0-9_]+$/.test(databaseName)) {
    throw new Error('Use an explicitly named, disposable qsurvey_compat_* database.');
  }

  process.env = {
    ...originalEnv,
    NODE_ENV: 'production',
    DB_PROVIDER: explicitProvider,
    MONGO_URI: uri,
    GOOGLE_CLIENTID: 'db-compat-fixture-client',
    GOOGLE_SECRET: 'db-compat-fixture-secret',
    REDIRECT_URL: 'http://localhost:6060/api/v1/redirect',
    JWT_SECRET: 'db-compat-fixture-jwt',
    ENABLE_DEBUG_LOGS: 'false',
    ENABLE_SWAGGER: 'false',
  };

  // AppModule evaluates its env-file policy at import time.
  const { AppModule } = await import('../src/app.module');
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = moduleFixture.createNestApplication({ logger: false });
  await app.init();
  connection = app.get<Connection>(getConnectionToken());
  if (connection.name !== databaseName) {
    throw new Error('Connection opened the wrong database; refusing test writes.');
  }
  surveyModel = app.get<Model<any>>(getModelToken(Survey.name));
  textModel = app.get<Model<any>>(getModelToken(TextInputQuestion.name));
  userModel = app.get<Model<any>>(getModelToken(User.name));
  surveyResponseModel = app.get<Model<any>>(getModelToken(SurveyResponse.name));
  questionResponseModel = app.get<Model<any>>(getModelToken(QuestionResponse.name));

  let reportedServerVersion = 'unavailable';
  try {
    const info = await connection.db.admin().command({ buildInfo: 1 });
    if (typeof info.version === 'string') reportedServerVersion = info.version;
  } catch {
    // A service may restrict admin commands; record the target version separately.
  }
  console.info('Compatibility test versions', {
    provider: explicitProvider,
    node: process.version,
    mongoose: mongooseVersion,
    driver: require('mongodb/package.json').version,
    reportedServerVersion,
  });
});

afterAll(async () => {
  try {
    if (surveyModel && textModel && userModel && surveyResponseModel && questionResponseModel) {
      const surveyIds = await testSurveyIds();
      const questionIds = await testQuestionIds();
      // These are run-owned model records only. Never drop any database,
      // remove indexes, or delete other fixtures.
      if (questionIds.length) {
        await questionResponseModel.deleteMany({ questionId: { $in: questionIds } }).exec();
      }
      if (surveyIds.length) {
        await surveyResponseModel.deleteMany({ surveyId: { $in: surveyIds } }).exec();
        await surveyModel.deleteMany({ _id: { $in: surveyIds } }).exec();
      }
      if (questionIds.length) {
        await textModel.deleteMany({ _id: { $in: questionIds } }).exec();
      }
      await userModel.deleteOne({ _id: userId }).exec();
      expect(await testSurveyIds()).toHaveLength(0);
      expect(await testQuestionIds()).toHaveLength(0);
      if (questionIds.length) {
        expect(await questionResponseModel.countDocuments({ questionId: { $in: questionIds } })).toBe(0);
      }
      if (surveyIds.length) {
        expect(await surveyResponseModel.countDocuments({ surveyId: { $in: surveyIds } })).toBe(0);
      }
    }
  } finally {
    try {
      if (app) await app.close();
    } finally {
      process.env = originalEnv;
    }
  }
});

it('creates indexes and round-trips a survey, response, and clone using the real application', async () => {
  await verifyDeclaredIndexes(surveyResponseModel);
  await verifyDeclaredIndexes(questionResponseModel);
  const surveys = app.get(SurveysService);
  const text = app.get(TextService);
  const responses = app.get(UserResponseService);
  await userModel.create({
    _id: userId,
    email: randomUUID() + '@example.invalid',
    roles: [Role.Designer],
  });

  const createdSurvey: any = await surveys.createNewSurvey(userId, {
    title: marker,
    description: 'Database compatibility fixture',
    settings: {
      hasSKey: false,
      sKeyValue: '',
      hasUKey: false,
      isAvailable: true,
      respondentsCanViewResults: true,
    },
  });
  const surveyId: Types.ObjectId = createdSurvey._id;
  const questionIds: Types.ObjectId[] = [];
  for (const [index, question] of questionNames.entries()) {
    const created = await text.createTextQuestion(userId, {
      surveyId,
      type: 'text',
      question,
      multiline: index === 1,
    });
    questionIds.push(created._id as Types.ObjectId);
  }
  const storedSurvey = await surveyModel.findById(surveyId).lean().exec();
  expect(toIds(storedSurvey.questions)).toEqual(toIds(questionIds));
  expect(toIds(storedSurvey.collaborators)).toEqual([userId.toString()]);
  const retrieved = await surveys.findSurveyById(userId, surveyId);
  expect(retrieved.title).toBe(marker);
  expect((retrieved.questions as any[]).map((q) => q._id.toString())).toEqual(toIds(questionIds));

  const recorded = await responses.createSurveyAndQuestionResponse({
    uuid: undefined,
    surveyResponseId: undefined,
    IsNewSurveyResponse: true,
    surveyId,
    questionId: questionIds[0],
    responseContent: { text: 'Compatibility test answer' },
    sKey: undefined,
    uKey: undefined,
  });
  const response = recorded.surveyResponse;
  const questionResponseId = recorded.questionResponse._id;
  const storedResponse = await surveyResponseModel.findById(response._id).lean().exec();
  expect(storedResponse.surveyId.toString()).toBe(surveyId.toString());
  expect(toIds(storedResponse.questionResponses)).toEqual([questionResponseId.toString()]);
  const storedQuestionResponse = await questionResponseModel.findById(questionResponseId).lean().exec();
  expect(storedQuestionResponse.questionId.toString()).toBe(questionIds[0].toString());
  expect(storedQuestionResponse.responseContent).toEqual({ text: 'Compatibility test answer' });
  const resumed: any = await responses.getIncompleteSurveyResponseByUUID({
    uuid: response.uuid, surveyId: surveyId.toString(), sKey: undefined, uKey: undefined,
  });
  expect(resumed.questionResponses[0]._id.toString()).toBe(questionResponseId.toString());
  expect(resumed.questionResponses[0].responseContent).toEqual({ text: 'Compatibility test answer' });

  await responses.markSurveyResponseAsCompleted({
    uuid: response.uuid,
    surveyId,
    surveyResponseId: response._id as Types.ObjectId,
    sKey: undefined,
    uKey: undefined,
  });
  const completed = await responses.getCompletedSurveyResponseSnapshot({
    uuid: response.uuid,
    surveyId: surveyId.toString(),
  });
  expect(completed.status).toBe('Complete');
  expect(completed.questionResponses).toHaveLength(1);
  expect(completed.questionResponses[0].responseContent).toEqual({ text: 'Compatibility test answer' });
  expect((await surveyResponseModel.findById(response._id).lean().exec()).expireCountdown).toBeUndefined();
  expect((await questionResponseModel.findById(questionResponseId).lean().exec()).expireCountdown).toBeUndefined();

  const clone = await surveys.cloneSurvey(userId, [Role.Designer], surveyId.toString());
  const clonedSurvey = await surveyModel.findById(clone._id).lean().exec();
  expect(clonedSurvey.title).toBe(marker + ' (Cloned)');
  expect(toIds(clonedSurvey.collaborators)).toEqual([userId.toString()]);
  const clonedQuestionIds = clonedSurvey.questions as Types.ObjectId[];
  expect(clonedQuestionIds).toHaveLength(2);
  expect(new Set([...toIds(questionIds), ...toIds(clonedQuestionIds)]).size).toBe(4);
  for (const [index, id] of clonedQuestionIds.entries()) {
    const clonedQuestion = await textModel.findById(id).lean().exec();
    expect(clonedQuestion.question).toBe(questionNames[index]);
    expect(clonedQuestion.multiline).toBe(index === 1);
    expect(clonedQuestion.responses ?? []).toHaveLength(0);
  }
  expect(await testSurveyIds()).toHaveLength(2);
  expect(await testQuestionIds()).toHaveLength(4);

  // Simulate a missing source question after the first clone write. The
  // actual transaction or existing manual fallback must leave no new records.
  const beforeSurveyIds = toIds(await testSurveyIds()).sort();
  const beforeQuestionIds = toIds(await testQuestionIds()).sort();
  const missingQuestion = new Types.ObjectId();
  await surveyModel.updateOne(
    { _id: surveyId, collaborators: userId },
    { $set: { questions: [questionIds[0], missingQuestion] } },
  ).exec();
  await expect(surveys.cloneSurvey(userId, [Role.Designer], surveyId.toString()))
    .rejects.toThrow('Question not found during clone');
  expect(toIds(await testSurveyIds()).sort()).toEqual(beforeSurveyIds);
  expect(toIds(await testQuestionIds()).sort()).toEqual(beforeQuestionIds);
});
