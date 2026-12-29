// Use the production Node module loader: Jest 29's CommonJS sandbox
// cannot load the ESM dependency used by sanitize-html in the real AppModule.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { getConnectionToken, getModelToken } = require('@nestjs/mongoose');
const { Test } = require('@nestjs/testing');
const { randomUUID } = require('node:crypto');
const { mongo, Types, version: mongooseVersion } = require('mongoose');
const { resolveDatabaseConfig } = require('../dist/config/database-config');
const { Role } = require('../dist/auth/roles/role.enum');
const { Survey } = require('../dist/schemas/survey.schema');
const { User } = require('../dist/schemas/user.schema');
const { SurveyResponse } = require('../dist/schemas/surveyResponse.schema');
const { QuestionResponse } = require('../dist/schemas/questionResponse.schema');
const { TextInputQuestion } = require('../dist/schemas/questions/textInput/text-input.question.schema');
const { SurveysService } = require('../dist/surveys/surveys.service');
const { TextService } = require('../dist/questions/text/text.service');
const { UserResponseService } = require('../dist/response/user-response.service');

const marker = 'QSurvey DB compatibility ' + randomUUID();
const questionNames = [marker + ' first', marker + ' second'];
const surveyNames = [marker, marker + ' (Cloned)'];
const userId = new Types.ObjectId();
const originalEnv = process.env;
let app;
let connection;
let surveyModel;
let textModel;
let userModel;
let surveyResponseModel;
let questionResponseModel;

const toIds = (ids) => ids.map((id) => id.toString());
const testSurveyIds = async () =>
  (await surveyModel.find({
    title: { $in: surveyNames },
    collaborators: userId,
  }).select('_id').lean().exec()).map((survey) => survey._id);
const testQuestionIds = async () =>
  (await textModel.find({
    question: { $in: questionNames },
  }).select('_id').lean().exec()).map((question) => question._id);

async function verifyDeclaredIndexes(model) {
  const declared = model.schema.indexes();
  assert.ok(declared.length > 0);
  await model.createIndexes();
  const actual = await model.collection.indexes();
  for (const [key] of declared) {
    assert.ok(actual.some((index) =>
      JSON.stringify(Object.entries(index.key)) === JSON.stringify(Object.entries(key)),
    ), 'Missing declared index: ' + JSON.stringify(key));
  }
}

before(async () => {
  // Never use ambient MONGO_URI, a developer .env file or a production database.
  // Run this suite explicitly, after compiling the application.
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
  const { AppModule } = require('../dist/app.module');
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = moduleFixture.createNestApplication({ logger: false });
  await app.init();
  connection = app.get(getConnectionToken());
  if (connection.name !== databaseName) {
    throw new Error('Connection opened the wrong database; refusing test writes.');
  }
  surveyModel = app.get(getModelToken(Survey.name));
  textModel = app.get(getModelToken(TextInputQuestion.name));
  userModel = app.get(getModelToken(User.name));
  surveyResponseModel = app.get(getModelToken(SurveyResponse.name));
  questionResponseModel = app.get(getModelToken(QuestionResponse.name));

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
}, { timeout: 120000 });

after(async () => {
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
      assert.equal((await testSurveyIds()).length, 0);
      assert.equal((await testQuestionIds()).length, 0);
      if (questionIds.length) {
        assert.equal(await questionResponseModel.countDocuments({ questionId: { $in: questionIds } }), 0);
      }
      if (surveyIds.length) {
        assert.equal(await surveyResponseModel.countDocuments({ surveyId: { $in: surveyIds } }), 0);
      }
    }
  } finally {
    try {
      if (app) await app.close();
    } finally {
      process.env = originalEnv;
    }
  }
}, { timeout: 120000 });

test('creates indexes and round-trips a survey, response, and clone using the real application', { timeout: 120000 }, async () => {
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

  const createdSurvey = await surveys.createNewSurvey(userId, {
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
  const surveyId = createdSurvey._id;
  const questionIds = [];
  for (const [index, question] of questionNames.entries()) {
    const created = await text.createTextQuestion(userId, {
      surveyId,
      type: 'text',
      question,
      multiline: index === 1,
    });
    questionIds.push(created._id);
  }
  const storedSurvey = await surveyModel.findById(surveyId).lean().exec();
  assert.deepEqual(toIds(storedSurvey.questions), toIds(questionIds));
  assert.deepEqual(toIds(storedSurvey.collaborators), [userId.toString()]);
  const retrieved = await surveys.findSurveyById(userId, surveyId);
  assert.equal(retrieved.title, marker);
  assert.deepEqual(retrieved.questions.map((q) => q._id.toString()), toIds(questionIds));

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
  assert.equal(storedResponse.surveyId.toString(), surveyId.toString());
  assert.deepEqual(toIds(storedResponse.questionResponses), [questionResponseId.toString()]);
  const storedQuestionResponse = await questionResponseModel.findById(questionResponseId).lean().exec();
  assert.equal(storedQuestionResponse.questionId.toString(), questionIds[0].toString());
  assert.deepEqual(storedQuestionResponse.responseContent, { text: 'Compatibility test answer' });
  const resumed = await responses.getIncompleteSurveyResponseByUUID({
    uuid: response.uuid, surveyId: surveyId.toString(), sKey: undefined, uKey: undefined,
  });
  assert.equal(resumed.questionResponses[0]._id.toString(), questionResponseId.toString());
  assert.deepEqual(resumed.questionResponses[0].responseContent, { text: 'Compatibility test answer' });

  await responses.markSurveyResponseAsCompleted({
    uuid: response.uuid,
    surveyId,
    surveyResponseId: response._id,
    sKey: undefined,
    uKey: undefined,
  });
  const completed = await responses.getCompletedSurveyResponseSnapshot({
    uuid: response.uuid,
    surveyId: surveyId.toString(),
  });
  assert.equal(completed.status, 'Complete');
  assert.equal(completed.questionResponses.length, 1);
  assert.deepEqual(completed.questionResponses[0].responseContent, { text: 'Compatibility test answer' });
  assert.equal((await surveyResponseModel.findById(response._id).lean().exec()).expireCountdown, undefined);
  assert.equal((await questionResponseModel.findById(questionResponseId).lean().exec()).expireCountdown, undefined);

  const clone = await surveys.cloneSurvey(userId, [Role.Designer], surveyId.toString());
  const clonedSurvey = await surveyModel.findById(clone._id).lean().exec();
  assert.equal(clonedSurvey.title, marker + ' (Cloned)');
  assert.deepEqual(toIds(clonedSurvey.collaborators), [userId.toString()]);
  const clonedQuestionIds = clonedSurvey.questions;
  assert.equal(clonedQuestionIds.length, 2);
  assert.equal(new Set([...toIds(questionIds), ...toIds(clonedQuestionIds)]).size, 4);
  for (const [index, id] of clonedQuestionIds.entries()) {
    const clonedQuestion = await textModel.findById(id).lean().exec();
    assert.equal(clonedQuestion.question, questionNames[index]);
    assert.equal(clonedQuestion.multiline, index === 1);
    assert.equal((clonedQuestion.responses ?? []).length, 0);
  }
  assert.equal((await testSurveyIds()).length, 2);
  assert.equal((await testQuestionIds()).length, 4);

  // Simulate a missing source question after the first clone write. The
  // actual transaction or existing manual fallback must leave no new records.
  const beforeSurveyIds = toIds(await testSurveyIds()).sort();
  const beforeQuestionIds = toIds(await testQuestionIds()).sort();
  const missingQuestion = new Types.ObjectId();
  await surveyModel.updateOne(
    { _id: surveyId, collaborators: userId },
    { $set: { questions: [questionIds[0], missingQuestion] } },
  ).exec();
  await assert.rejects(
    surveys.cloneSurvey(userId, [Role.Designer], surveyId.toString()),
    /Question not found during clone/,
  );
  assert.deepEqual(toIds(await testSurveyIds()).sort(), beforeSurveyIds);
  assert.deepEqual(toIds(await testQuestionIds()).sort(), beforeQuestionIds);
});
