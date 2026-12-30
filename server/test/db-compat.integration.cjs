// Use the production Node module loader: Jest 29's CommonJS sandbox
// cannot load the ESM dependency used by sanitize-html in the real AppModule.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { getConnectionToken, getModelToken } = require('@nestjs/mongoose');
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const { JwtService } = require('@nestjs/jwt');
const request = require('supertest');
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
const { QuestionsService } = require('../dist/questions/questions.service');
const { UserResponseService } = require('../dist/response/user-response.service');

const marker = 'QSurvey DB compatibility ' + randomUUID();
const questionNames = [marker + ' first', marker + ' second'];
const membershipQuestionNames = [];
const surveyNames = [marker, marker + ' (Cloned)'];
const userId = new Types.ObjectId();
const alternateUserId = new Types.ObjectId();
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
    collaborators: { $in: [userId, alternateUserId] },
  }).select('_id').lean().exec()).map((survey) => survey._id);
const testQuestionIds = async () =>
  (await textModel.find({
    question: { $in: [...questionNames, ...membershipQuestionNames] },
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
  app.useGlobalPipes(new ValidationPipe()); // production main.ts contract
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

  for (const id of [userId, alternateUserId]) {
    await userModel.create({ _id: id, email: randomUUID() + '@example.invalid', roles: [Role.Designer] });
  }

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
      await userModel.deleteMany({ _id: { $in: [userId, alternateUserId] } }).exec();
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


const fixtureSettings = {
  hasSKey: false, sKeyValue: '', hasUKey: false, isAvailable: true,
  respondentsCanViewResults: false, locale: 'en-US',
};
const fixtureAuthorization = () => 'Bearer ' + new JwtService({
  secret: 'db-compat-fixture-jwt',
}).sign({
  user_id: userId.toHexString(), user_roles: [Role.Designer],
  user_email: 'fixture@example.invalid',
}, { expiresIn: '10m' });

async function createMembershipFixture(label, owner = userId, count = 2) {
  const title = marker + ' membership ' + label;
  surveyNames.push(title);
  const surveys = app.get(SurveysService);
  const text = app.get(TextService);
  const survey = await surveys.createNewSurvey(owner, {
    title, description: 'Disposable membership fixture', settings: fixtureSettings,
  });
  const questions = [];
  for (let index = 0; index < count; index++) {
    const name = title + ' option ' + index;
    membershipQuestionNames.push(name);
    const question = await text.createTextQuestion(owner, {
      surveyId: survey._id, type: 'text', question: name, multiline: false, required: false,
    });
    questions.push(question._id);
  }
  const state = () => surveyModel.findById(survey._id).lean().exec();
  return { survey, questions, state };
}

async function createUnassignedQuestion(label) {
  const name = marker + ' independent ' + label;
  membershipQuestionNames.push(name);
  return (await textModel.create({ type: 'text', question: name, multiline: false }))._id;
}

function hasStatus(status) {
  return error => error.getStatus?.() === status;
}

test('new survey membership and settings are initialized by the service', async () => {
  const title = marker + ' creation defaults';
  surveyNames.push(title);
  const fixtureId = new Types.ObjectId();
  const created = await app.get(SurveysService).createNewSurvey(userId, {
    title, description: 'Disposable creation fixture', tags: ['fixture'],
    settings: { ...fixtureSettings, unsupportedSetting: true },
    questions: [fixtureId], collaborators: [alternateUserId], _id: fixtureId, isPinned: true,
  });
  const stored = await surveyModel.findById(created._id).lean().exec();
  assert.notEqual(created._id.toHexString(), fixtureId.toHexString());
  assert.deepEqual(stored.questions, []);
  assert.deepEqual(toIds(stored.collaborators), [userId.toHexString()]);
  assert.equal(stored.isPinned, false);
  assert.equal(stored.settings.unsupportedSetting, undefined);
  assert.equal(stored.settings.locale, 'en-US');
  assert.deepEqual(stored.tags, ['fixture']);
});

test('authenticated editor can create a survey with empty membership', async () => {
  const title = marker + ' authorized creation';
  surveyNames.push(title);
  const response = await request(app.getHttpServer())
    .post('/api/v1/protected/surveys')
    .set('Authorization', fixtureAuthorization())
    .send({ title, description: 'Disposable editor fixture', settings: fixtureSettings })
    .expect(201);
  const stored = await surveyModel.findById(response.body._id).lean().exec();
  assert.deepEqual(stored.questions, []);
  assert.deepEqual(toIds(stored.collaborators), [userId.toHexString()]);
});

test('authenticated editor can reorder its existing items', async () => {
  const { survey, questions, state } = await createMembershipFixture('valid ordering');
  const [first, second] = questions;
  await request(app.getHttpServer())
    .put('/api/v1/protected/surveys/' + survey._id + '/question-order')
    .set('Authorization', fixtureAuthorization())
    .send({ questions: [second.toHexString().toUpperCase(), first.toHexString()] })
    .expect(200);
  assert.deepEqual(toIds((await state()).questions), toIds([second, first]));
  assert.equal((await textModel.findById(first).lean().exec()).required, false);
});

test('authenticated editor can read a member using canonical identity', async () => {
  const { survey, questions } = await createMembershipFixture('valid read', userId, 1);
  await request(app.getHttpServer())
    .get('/api/v1/protected/questions/' + questions[0].toHexString().toUpperCase())
    .set('Authorization', fixtureAuthorization())
    .send({ surveyId: survey._id.toHexString() })
    .expect(200);
});

test('authenticated editor can remove an unshared member', async () => {
  const { survey, questions, state } = await createMembershipFixture('valid removal', userId, 1);
  await request(app.getHttpServer())
    .delete('/api/v1/protected/questions/' + questions[0].toHexString().toUpperCase())
    .set('Authorization', fixtureAuthorization())
    .send({ surveyId: survey._id.toHexString() })
    .expect(200);
  assert.deepEqual((await state()).questions, []);
  assert.equal(await textModel.findById(questions[0]).lean().exec(), null);
});

test('editor route requires authentication', async () => {
  const { survey, questions, state } = await createMembershipFixture('authentication', userId, 1);
  const before = await state();
  await request(app.getHttpServer())
    .put('/api/v1/protected/surveys/' + survey._id + '/question-order')
    .send({ questions: toIds(questions) })
    .expect(401);
  assert.deepEqual(await state(), before);
});

for (const operation of ['getQuestionById', 'removeQuestionById']) {
  test('question service preserves membership invariant: ' + operation, async () => {
    const { survey, state } = await createMembershipFixture('membership ' + operation, userId, 1);
    const independent = await createMembershipFixture('independent ' + operation, alternateUserId, 1);
    const before = await state();
    const independentBefore = await independent.state();
    await assert.rejects(app.get(QuestionsService)[operation](userId, survey._id, independent.questions[0]), hasStatus(404));
    assert.deepEqual(await state(), before);
    assert.deepEqual(await independent.state(), independentBefore);
    assert.ok(await textModel.findById(independent.questions[0]).lean().exec());
  });
}

for (const operation of ['getQuestionById', 'removeQuestionById']) {
  test('question service enforces survey access: ' + operation, async () => {
    const { survey, questions, state } = await createMembershipFixture('access ' + operation, alternateUserId, 1);
    const before = await state();
    await assert.rejects(app.get(QuestionsService)[operation](userId, survey._id, questions[0]), hasStatus(401));
    assert.deepEqual(await state(), before);
    assert.ok(await textModel.findById(questions[0]).lean().exec());
  });
}

test('ordering service enforces survey access', async () => {
  const { survey, questions, state } = await createMembershipFixture('order access');
  const before = await state();
  await assert.rejects(app.get(SurveysService).reorderSurveyQuestionsById(
    alternateUserId, survey._id, { questions: [...questions].reverse() },
  ), hasStatus(401));
  assert.deepEqual(await state(), before);
});

const orderCases = [
  ['replacement', ([a,b], c) => [c,b]],
  ['extension', ([a,b], c) => [a,b,c]],
  ['omission', ([a]) => [a]],
  ['empty', () => []],
  ['multiplicity', ([a]) => [a,a]],
];
for (const [label, requested] of orderCases) {
  test('ordering preserves the existing multiset: ' + label, async () => {
    const { survey, questions, state } = await createMembershipFixture('order ' + label);
    const independent = await createMembershipFixture('independent order ' + label, alternateUserId, 1);
    const before = await state();
    const independentBefore = await independent.state();
    await assert.rejects(app.get(SurveysService).reorderSurveyQuestionsById(
      userId, survey._id, { questions: requested(questions, independent.questions[0]) },
    ), hasStatus(400));
    assert.deepEqual(await state(), before);
    assert.deepEqual(await independent.state(), independentBefore);
    assert.ok(await textModel.findById(independent.questions[0]).lean().exec());
  });
}

test('valid ordering retains canonical duplicate multiplicity', async () => {
  const { survey, questions, state } = await createMembershipFixture('duplicate ordering');
  const [first, second] = questions;
  await surveyModel.collection.updateOne(
    { _id: survey._id }, { $set: { questions: [second, first, second] } },
  );
  await app.get(SurveysService).reorderSurveyQuestionsById(userId, survey._id, {
    questions: [first, second.toHexString().toUpperCase(), second],
  });
  assert.deepEqual(toIds((await state()).questions), toIds([first, second, second]));
});

test('authorized removal preserves a legacy shared reference and removes repeated local entries', async () => {
  const { survey, questions, state } = await createMembershipFixture('shared membership');
  const [first, shared] = questions;
  const other = await createMembershipFixture('shared reference', alternateUserId, 1);
  await surveyModel.collection.updateOne(
    { _id: survey._id }, { $set: { questions: [first, shared, shared] } },
  );
  await surveyModel.collection.updateOne(
    { _id: other.survey._id },
    { $set: { questions: [...other.questions, shared.toHexString().toUpperCase()] } },
  );
  const before = await surveyModel.collection.findOne({ _id: other.survey._id });
  await app.get(QuestionsService).removeQuestionById(userId, survey._id, shared);
  assert.deepEqual(toIds((await state()).questions), [first.toHexString()]);
  assert.deepEqual(await surveyModel.collection.findOne({ _id: other.survey._id }), before);
  assert.ok(await textModel.findById(shared).lean().exec());
});

test('trusted membership update preserves the current state when its snapshot is stale', async () => {
  const { survey, questions, state } = await createMembershipFixture('stale snapshot', userId, 1);
  const before = await state();
  await assert.rejects(app.get(SurveysService).updateSurveyQuestionsById(
    userId, survey._id, { questions }, [],
  ), /reload and retry/);
  assert.deepEqual(await state(), before);
  assert.ok(await textModel.findById(questions[0]).lean().exec());
});

for (const [shape, update] of [
  ['null', { $set: { questions: null } }],
  ['missing', { $unset: { questions: '' } }],
]) {
  test('trusted creation preserves the legacy field contract: ' + shape, async () => {
    const { survey, state } = await createMembershipFixture('legacy ' + shape, userId, 0);
    await surveyModel.collection.updateOne({ _id: survey._id }, update);
    const raw = await surveyModel.collection.findOne({ _id: survey._id });
    if (shape === 'null') assert.equal(raw.questions, null);
    else assert.equal(Object.hasOwn(raw, 'questions'), false);
    const name = marker + ' added ' + shape;
    membershipQuestionNames.push(name);
    const added = await app.get(TextService).createTextQuestion(userId, {
      surveyId: survey._id, type: 'text', question: name, multiline: false,
    });
    assert.deepEqual(toIds((await state()).questions), [added._id.toHexString()]);
    await app.get(QuestionsService).removeQuestionById(userId, survey._id, added._id);
    assert.deepEqual((await state()).questions, []);
  });
}

test('trusted creation compensates its own unassigned record on a known stale snapshot', async () => {
  const { survey, questions, state } = await createMembershipFixture('creation conflict', userId, 1);
  const before = await state();
  const unassigned = await createUnassignedQuestion('creation conflict');
  await assert.rejects(app.get(SurveysService).attachCreatedQuestionToSurvey(
    userId, survey._id, { questions: [unassigned] }, [], unassigned,
  ), /reload and retry/);
  assert.equal(await textModel.findById(unassigned).lean().exec(), null);
  assert.deepEqual(await state(), before);
  assert.ok(await textModel.findById(questions[0]).lean().exec());
});
