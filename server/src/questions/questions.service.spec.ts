import { BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Types } from 'mongoose';
import { Role } from 'src/auth/roles/role.enum';
import { CoreLogicService } from 'src/core/core-logic.service';
import { QuestionsService } from './questions.service';

describe('QuestionsService survey membership', () => {
  const userId = new Types.ObjectId();
  const surveyId = new Types.ObjectId();
  const q1 = new Types.ObjectId();
  const q2 = new Types.ObjectId('abcdefabcdefabcdefabcdef');
  const otherQuestion = new Types.ObjectId();

  function fixture(questions = [q1, q2], collaborators = [userId]) {
    const survey = { _id: surveyId, questions, collaborators };
    const updated = { ...survey, questions: [q1] };
    const questionModel = {
      findByIdAndDelete: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({ _id: q2 }) }),
    };
    const surveysService = {
      updateSurveyQuestionsById: jest.fn().mockResolvedValue(updated),
      isQuestionReferenced: jest.fn().mockResolvedValue(false),
    };
    const coreService = {
      getUserById: jest.fn().mockResolvedValue({ _id: userId, roles: [Role.Designer] }),
      getSurveyById: jest.fn().mockResolvedValue(survey),
      getQuestionById: jest.fn().mockResolvedValue({ _id: q2 }),
    };
    const service = new QuestionsService(
      questionModel as any, surveysService as any, coreService as any,
      new CoreLogicService(coreService as any, {} as any),
    );
    return { service, questionModel, surveysService, coreService, updated };
  }

  it('rejects a nonmember before global lookup, unlink, reference check or deletion', async () => {
    const { service, questionModel, surveysService, coreService } = fixture();
    await expect(service.getQuestionById(userId, surveyId, otherQuestion)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.removeQuestionById(userId, surveyId, otherQuestion)).rejects.toBeInstanceOf(NotFoundException);
    expect(coreService.getQuestionById).not.toHaveBeenCalled();
    expect(surveysService.updateSurveyQuestionsById).not.toHaveBeenCalled();
    expect(surveysService.isQuestionReferenced).not.toHaveBeenCalled();
    expect(questionModel.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('rejects an unauthorized survey even when the target belongs to it', async () => {
    const { service, questionModel, surveysService, coreService } = fixture([q2], [new Types.ObjectId()]);
    await expect(service.getQuestionById(userId, surveyId, q2)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.removeQuestionById(userId, surveyId, q2)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(coreService.getQuestionById).not.toHaveBeenCalled();
    expect(surveysService.updateSurveyQuestionsById).not.toHaveBeenCalled();
    expect(questionModel.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('rejects a malformed target without mutation', async () => {
    const { service, surveysService, questionModel } = fixture();
    await expect(service.removeQuestionById(userId, surveyId, 'bad-id' as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(surveysService.updateSurveyQuestionsById).not.toHaveBeenCalled();
    expect(questionModel.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('accepts canonical uppercase IDs and removes every matching occurrence, preserving order', async () => {
    const { service, surveysService, questionModel, coreService, updated } = fixture([q2, q1, q2]);
    const uppercase = q2.toHexString().toUpperCase() as any;
    await expect(service.getQuestionById(userId, surveyId, uppercase)).resolves.toEqual({ _id: q2 });
    expect(coreService.getQuestionById).toHaveBeenCalledWith(q2);
    await expect(service.removeQuestionById(userId, surveyId, uppercase)).resolves.toEqual(updated);
    expect(surveysService.updateSurveyQuestionsById).toHaveBeenCalledWith(userId, surveyId, { questions: [q1] }, [q2, q1, q2]);
    expect(surveysService.isQuestionReferenced).toHaveBeenCalledWith(q2);
    expect(questionModel.findByIdAndDelete).toHaveBeenCalledWith(q2);
    expect(surveysService.updateSurveyQuestionsById.mock.invocationCallOrder[0]).toBeLessThan(surveysService.isQuestionReferenced.mock.invocationCallOrder[0]);
    expect(surveysService.isQuestionReferenced.mock.invocationCallOrder[0]).toBeLessThan(questionModel.findByIdAndDelete.mock.invocationCallOrder[0]);
  });

  it('unlinks shared legacy questions without deleting the global record', async () => {
    const { service, surveysService, questionModel, updated } = fixture();
    surveysService.isQuestionReferenced.mockResolvedValue(true);
    await expect(service.removeQuestionById(userId, surveyId, q2)).resolves.toEqual(updated);
    expect(surveysService.updateSurveyQuestionsById).toHaveBeenCalledTimes(1);
    expect(questionModel.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('does not hard delete if the relation write or reference check fails', async () => {
    const { service, surveysService, questionModel } = fixture();
    surveysService.updateSurveyQuestionsById.mockRejectedValueOnce(new Error('conflict'));
    await expect(service.removeQuestionById(userId, surveyId, q2)).rejects.toThrow('conflict');
    expect(surveysService.isQuestionReferenced).not.toHaveBeenCalled();
    surveysService.isQuestionReferenced.mockRejectedValueOnce(new Error('reference read failed'));
    await expect(service.removeQuestionById(userId, surveyId, q2)).rejects.toThrow('reference read failed');
    expect(questionModel.findByIdAndDelete).not.toHaveBeenCalled();
  });
});
