import { Types } from 'mongoose';
import { TextBlockService } from './text-block.service';

describe('TextBlockService.createTextBlockQuestion', () => {
  it('appends the saved ID, preserving native references and normalizing legacy strings', async () => {
    const userId = new Types.ObjectId();
    const surveyId = new Types.ObjectId();
    const existing = new Types.ObjectId();
    const legacy = new Types.ObjectId();
    const savedId = new Types.ObjectId();
    const source = [existing, legacy.toHexString().toUpperCase(), existing];
    const saved = { _id: savedId };
    const textBlockModel = jest.fn().mockImplementation(() => ({
      save: jest.fn().mockResolvedValue(saved),
    }));
    const surveysService = { updateSurveyQuestionsById: jest.fn() };
    const coreService = {
      getUserById: jest.fn().mockResolvedValue({ _id: userId }),
      getSurveyById: jest.fn().mockResolvedValue({ _id: surveyId, questions: source }),
    };
    const coreLogicService = { validateSurveyOwnership: jest.fn() };
    const service = new TextBlockService(
      textBlockModel as any, surveysService as any,
      coreService as any, coreLogicService as any,
    );

    const result = await service.createTextBlockQuestion(userId, { surveyId } as any);
    const ids = surveysService.updateSurveyQuestionsById.mock.calls[0][2].questions;
    expect(result).toBe(saved);
    expect(ids.map((id: Types.ObjectId) => id.toHexString())).toEqual([
      existing.toHexString(), legacy.toHexString(), existing.toHexString(),
      savedId.toHexString(),
    ]);
    expect(ids[0]).toBe(existing);
    expect(ids[1]).toBeInstanceOf(Types.ObjectId);
    expect(ids[2]).toBe(existing);
    expect(ids[3]).toBe(savedId);
    expect(source).toHaveLength(3);
  });
});
