import { BadRequestException } from '@nestjs/common';
import { mongo, Types } from 'mongoose';
import { SurveysService } from './surveys.service';

describe('SurveysService.updateSurveyQuestionsById', () => {
  const userId = new Types.ObjectId();
  const surveyId = new Types.ObjectId();

  const buildService = (overrides?: {
    surveyModel?: any;
    coreService?: any;
    coreLogicService?: any;
  }) => {
    const surveyModel =
      overrides?.surveyModel ??
      ({
        findByIdAndUpdate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({}),
        }),
      } as any);

    const coreService =
      overrides?.coreService ??
      ({
        getUserById: jest.fn().mockResolvedValue({}),
        getQuestionsByManyIds: jest.fn().mockResolvedValue([]),
      } as any);

    const coreLogicService =
      overrides?.coreLogicService ??
      ({
        validateUserAccessBySurveyId: jest.fn().mockResolvedValue(true),
      } as any);

    const service = new SurveysService(
      surveyModel as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      coreService as any,
      coreLogicService as any,
    );

    return { service, surveyModel, coreService, coreLogicService };
  };

  it('throws when referenced question IDs do not resolve in the shared collection', async () => {
    const { service, surveyModel, coreService } = buildService({
      coreService: {
        getUserById: jest.fn().mockResolvedValue({}),
        getQuestionsByManyIds: jest.fn().mockResolvedValue([]),
      },
    });

    await expect(
      service.updateSurveyQuestionsById(userId, surveyId, {
        questions: [new Types.ObjectId().toHexString()],
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(coreService.getQuestionsByManyIds).toHaveBeenCalled();
    expect(surveyModel.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('updates when all question IDs resolve', async () => {
    const questionId = new Types.ObjectId();
    const updateResult = { _id: surveyId, questions: [questionId] };

    const surveyModel = {
      findByIdAndUpdate: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(updateResult),
      }),
    };

    const coreService = {
      getUserById: jest.fn().mockResolvedValue({}),
      getQuestionsByManyIds: jest.fn().mockResolvedValue([
        { _id: questionId, type: 'text' },
      ]),
    };

    const coreLogicService = {
      validateUserAccessBySurveyId: jest.fn().mockResolvedValue(true),
    };

    const { service } = buildService({
      surveyModel,
      coreService,
      coreLogicService,
    });

    const result = await service.updateSurveyQuestionsById(userId, surveyId, {
      questions: [questionId.toHexString()],
    } as any);

    expect(result).toEqual(updateResult);
    expect(surveyModel.findByIdAndUpdate).toHaveBeenCalledWith(
      surveyId,
      { $set: { questions: [questionId] } },
      { new: true },
    );
  });

  it('supports $oid wrapper objects from raw JSON payloads', async () => {
    const questionId = new Types.ObjectId();
    const surveyModel = {
      findByIdAndUpdate: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: surveyId, questions: [questionId] }),
      }),
    };
    const coreService = {
      getUserById: jest.fn().mockResolvedValue({}),
      getQuestionsByManyIds: jest.fn().mockResolvedValue([
        { _id: questionId, type: 'text' },
      ]),
    };
    const coreLogicService = {
      validateUserAccessBySurveyId: jest.fn().mockResolvedValue(true),
    };

    const { service } = buildService({
      surveyModel,
      coreService,
      coreLogicService,
    });

    const result = await service.updateSurveyQuestionsById(userId, surveyId, {
      questions: [{ $oid: questionId.toHexString() }] as any,
    } as any);

    expect(result).toEqual({ _id: surveyId, questions: [questionId] });
    expect(surveyModel.findByIdAndUpdate).toHaveBeenCalledWith(
      surveyId,
      { $set: { questions: [questionId] } },
      { new: true },
    );
  });
  it('preserves native IDs, canonicalizes legacy inputs and keeps duplicate positions', async () => {
    const first = new Types.ObjectId();
    const second = new Types.ObjectId();
    const third = new Types.ObjectId();
    const duplicate = new Types.ObjectId(first.toHexString());
    const coreService = {
      getUserById: jest.fn().mockResolvedValue({}),
      getQuestionsByManyIds: jest.fn().mockResolvedValue([
        { _id: third }, { _id: first }, { _id: second },
      ]),
    };
    const { service, surveyModel } = buildService({ coreService });

    await service.updateSurveyQuestionsById(userId, surveyId, {
      questions: [first, second.toHexString().toUpperCase(), duplicate, { $oid: third.toHexString() }],
    } as any);

    const unique = coreService.getQuestionsByManyIds.mock.calls[0][0];
    expect(unique.map((id: Types.ObjectId) => id.toHexString())).toEqual([
      first.toHexString(), second.toHexString(), third.toHexString(),
    ]);
    expect(unique[0]).toBe(first);
    const written = surveyModel.findByIdAndUpdate.mock.calls[0][1].$set.questions;
    expect(written.map((id: Types.ObjectId) => id.toHexString())).toEqual([
      first.toHexString(), second.toHexString(), first.toHexString(), third.toHexString(),
    ]);
    expect(written.every((id: any) => id instanceof Types.ObjectId)).toBe(true);
    expect(written[0]).toBe(first);
    expect(written[2]).toBe(duplicate);
    expect(unique[1]).toBe(written[1]);
    expect(unique[2]).toBe(written[3]);
    // The old reconstruction produced these reference bytes. Identity
    // preservation must not change the driver-level BSON payload.
    const priorValues = [first, second, duplicate, third].map(
      (id) => new Types.ObjectId(id.toHexString()),
    );
    expect(mongo.BSON.serialize({ questions: written })).toEqual(
      mongo.BSON.serialize({ questions: priorValues }),
    );
  });

  it.each(['invalid', { $oid: 'invalid' }])('rejects malformed IDs without querying or writing (%p)', async (id) => {
    const { service, surveyModel, coreService } = buildService();
    await expect(service.updateSurveyQuestionsById(userId, surveyId, {
      questions: [id],
    } as any)).rejects.toThrow('questionId is invalid');
    expect(coreService.getQuestionsByManyIds).not.toHaveBeenCalled();
    expect(surveyModel.findByIdAndUpdate).not.toHaveBeenCalled();
  });
});
