import { BadRequestException, ConflictException, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { Types } from 'mongoose';
import { Role } from 'src/auth/roles/role.enum';
import { CoreLogicService } from 'src/core/core-logic.service';
import { SurveysService } from './surveys.service';
import { QvService } from 'src/questions/qv/qv.service';
import { QvPlusService } from 'src/questions/qvplus/qvplus.service';
import { ApprovalQuestionService } from 'src/questions/approval/approval-question.service';
import { SelectionQuestionService } from 'src/questions/selection/selection-question.service';
import { TextService } from 'src/questions/text/text.service';
import { TextBlockService } from 'src/questions/textBlock/text-block.service';
import { LikertService } from 'src/questions/likert/likert.service';

describe('survey membership writes', () => {
  const userId = new Types.ObjectId();
  const surveyId = new Types.ObjectId();
  const q1 = new Types.ObjectId('abcdefabcdefabcdefabcdef');
  const q2 = new Types.ObjectId();
  const q3 = new Types.ObjectId();

  function fixture(current: any[] = [q1, q2], collaborators = [userId]) {
    const raw = { _id: surveyId, questions: current, collaborators };
    const surveyModel = {
      collection: {
        findOne: jest.fn().mockResolvedValue(raw),
        findOneAndUpdate: jest.fn(async (_filter, update) => ({ ...raw, ...update.$set })),
      },
      hydrate: jest.fn(doc => doc),
    };
    const coreService = {
      getUserById: jest.fn().mockResolvedValue({ _id: userId, roles: [Role.Designer] }),
      getSurveyById: jest.fn().mockResolvedValue(raw),
      getQuestionsByManyIds: jest.fn(async ids => ids.map(_id => ({ _id }))),
    };
    const coreLogicService = new CoreLogicService(coreService as any, {} as any);
    const questionModel = {
      findByIdAndDelete: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({ _id: q3 }) }),
    };
    const service = new (SurveysService as any)(
      surveyModel, questionModel, ...Array(8).fill({}), coreService, coreLogicService,
    ) as SurveysService;
    return { service, surveyModel, coreService, coreLogicService, questionModel };
  }

  it('permutes the exact canonical multiset, preserving duplicate IDs and order', async () => {
    const { service, surveyModel } = fixture([q1, q2, q1]);
    const requested = [q2, q1, q1];
    await expect(service.reorderSurveyQuestionsById(userId, surveyId, {
      questions: [q2.toHexString(), q1.toHexString().toUpperCase(), q1.toHexString()] as any,
    })).resolves.toMatchObject({ questions: requested });
    expect(surveyModel.collection.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: surveyId, questions: [q1, q2, q1] },
      { $set: { questions: requested } },
      { returnDocument: 'after' },
    );
  });

  it.each([[[q3,q2]], [[q1,q2,q3]], [[q1]], [[]], [[q1,q1]]])(
    'rejects membership change %j before any write or foreign-question lookup', async (requested) => {
      const { service, surveyModel, coreService } = fixture();
      await expect(service.reorderSurveyQuestionsById(userId, surveyId, { questions: requested })).rejects.toBeInstanceOf(BadRequestException);
      expect(coreService.getQuestionsByManyIds).not.toHaveBeenCalled();
      expect(surveyModel.collection.findOneAndUpdate).not.toHaveBeenCalled();
    },
  );

  it('rejects unauthorized reorder, and an invalid/non-array request', async () => {
    const foreign = fixture([q1,q2], [new Types.ObjectId()]);
    await expect(foreign.service.reorderSurveyQuestionsById(userId,surveyId,{questions:[q2,q1]})).rejects.toBeInstanceOf(UnauthorizedException);
    expect(foreign.surveyModel.collection.findOneAndUpdate).not.toHaveBeenCalled();
    const {service,surveyModel} = fixture();
    await expect(service.reorderSurveyQuestionsById(userId,surveyId,{questions:undefined} as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.reorderSurveyQuestionsById(userId,surveyId,{questions:['bad-id']} as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(surveyModel.collection.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('allows trusted append and unlink, and normalizes legacy raw BSON string references', async () => {
    const legacy = q1.toHexString().toUpperCase();
    const {service,surveyModel} = fixture([legacy,q2]);
    await expect(service.updateSurveyQuestionsById(userId,surveyId,{questions:[q1,q2,q3]},[q1,q2])).resolves.toMatchObject({questions:[q1,q2,q3]});
    expect(surveyModel.collection.findOneAndUpdate).toHaveBeenCalledWith(
      {_id:surveyId,questions:[legacy,q2]},{$set:{questions:[q1,q2,q3]}},{returnDocument:'after'},
    );
    await expect(service.updateSurveyQuestionsById(userId,surveyId,{questions:[q2]},[q1,q2])).resolves.toMatchObject({questions:[q2]});
  });

  it('rejects stale trusted membership and failed compare-and-set', async () => {
    const {service,surveyModel,coreService} = fixture([q2]);
    await expect(service.updateSurveyQuestionsById(userId,surveyId,{questions:[q1,q2,q3]},[q1,q2])).rejects.toBeInstanceOf(ConflictException);
    expect(coreService.getQuestionsByManyIds).not.toHaveBeenCalled();
    expect(surveyModel.collection.findOneAndUpdate).not.toHaveBeenCalled();
    surveyModel.collection.findOneAndUpdate.mockResolvedValueOnce(null);
    await expect(service.reorderSurveyQuestionsById(userId,surveyId,{questions:[q2]})).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects unresolved referenced questions while supporting trusted $oid wrappers', async () => {
    const {service,surveyModel,coreService}=fixture([]);
    coreService.getQuestionsByManyIds.mockResolvedValueOnce([]);
    await expect(service.updateSurveyQuestionsById(userId,surveyId,{questions:[q3]},[])).rejects.toBeInstanceOf(BadRequestException);
    expect(surveyModel.collection.findOneAndUpdate).not.toHaveBeenCalled();
    await expect(service.updateSurveyQuestionsById(userId,surveyId,{questions:[{$oid:q3.toHexString()}]} as any,[])).resolves.toMatchObject({questions:[q3]});
  });

  it.each([
    ['missing', {_id: surveyId}, {$exists: false}],
    ['null', {_id: surveyId, questions: null}, {$eq: null, $exists: true}],
    ['empty', {_id: surveyId, questions: []}, []],
  ])('compares the exact %s legacy field shape', async (_name, raw, filter) => {
    const {service,surveyModel}=fixture([]);
    surveyModel.collection.findOne.mockResolvedValueOnce(raw);
    await expect(service.updateSurveyQuestionsById(userId,surveyId,{questions:[q3]},[])).resolves.toMatchObject({questions:[q3]});
    expect(surveyModel.collection.findOneAndUpdate).toHaveBeenCalledWith(
      {_id:surveyId,questions:filter},{$set:{questions:[q3]}},{returnDocument:'after'},
    );
  });

  it.each([
    ['qv', QvService, 'createQVQuestion', false, { insertPosition: 1, options: [{optionName:'A'}] }],
    ['qvplus', QvPlusService, 'createQVPlusQuestion', false, { insertPosition: 1, options: [{optionName:'A'}] }],
    ['approval', ApprovalQuestionService, 'createApprovalQuestion', true, { options: [{optionName:'A'}] }],
    ['selection', SelectionQuestionService, 'createSelectionQuestion', false, { options: [{optionName:'A'}], selectionMode:'single' }],
    ['text', TextService, 'createTextQuestion', true, { required:false }],
    ['text_block', TextBlockService, 'createTextBlockQuestion', false, { content:'Fixture' }],
    ['likert', LikertService, 'createLikertQuestion', true, { scale:['1','2'] }],
  ])('compensates only the saved question on stale snapshot in %s creator', async (type, Creator, method, needsBase, extra) => {
    const {service,surveyModel,coreService,coreLogicService,questionModel}=fixture();
    jest.spyOn(coreLogicService,'fixQVOptionID').mockImplementation(options => options);
    const save = jest.fn().mockImplementation(async () => ({ _id:q3, type }));
    const creatorModel = jest.fn().mockImplementation(data => ({ ...data, _id:q3, save }));
    surveyModel.collection.findOne.mockResolvedValueOnce({_id:surveyId,questions:[q2]});
    surveyModel.collection.findOne.mockResolvedValueOnce(null); // no reference to just-saved id
    const attach = jest.spyOn(service,'attachCreatedQuestionToSurvey');
    const args = [creatorModel,service,coreService,coreLogicService];
    const creator = new (Creator as any)(...(needsBase ? [questionModel,...args] : args));
    await expect(creator[method as string](userId,{surveyId,type,question:'Fixture',...(extra as object)})).rejects.toBeInstanceOf(ConflictException);
    expect(save).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledWith(userId,surveyId,
      {questions:type==='qv'||type==='qvplus'?[q3,q1,q2]:[q1,q2,q3]},[q1,q2],q3);
    expect(surveyModel.collection.findOneAndUpdate).not.toHaveBeenCalled();
    expect(questionModel.findByIdAndDelete).toHaveBeenCalledTimes(1);
    expect(questionModel.findByIdAndDelete).toHaveBeenCalledWith(q3);
  });

  it('requires exactly one new ID and unchanged prior order before attachment or compensation', async () => {
    const {service,surveyModel,questionModel}=fixture();
    for (const [requested, created] of [
      [[q1,q2,q3],q1],
      [[q1,q3,q3],q3],
      [[q2,q1,q3],q3],
      [[q1,q3],q3],
    ] as [Types.ObjectId[],Types.ObjectId][]) {
      await expect(service.attachCreatedQuestionToSurvey(userId,surveyId,{questions:requested},[q1,q2],created)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(surveyModel.collection.findOneAndUpdate).not.toHaveBeenCalled();
    expect(questionModel.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('compensates a known late CAS failure, but preserves any referenced created ID', async () => {
    const f=fixture();
    f.surveyModel.collection.findOneAndUpdate.mockResolvedValueOnce(null);
    f.surveyModel.collection.findOne.mockResolvedValueOnce({_id:surveyId,questions:[q1,q2]}).mockResolvedValueOnce(null);
    await expect(f.service.attachCreatedQuestionToSurvey(userId,surveyId,{questions:[q1,q2,q3]},[q1,q2],q3)).rejects.toBeInstanceOf(ConflictException);
    expect(f.questionModel.findByIdAndDelete).toHaveBeenCalledWith(q3);

    const shared=fixture();
    shared.surveyModel.collection.findOneAndUpdate.mockResolvedValueOnce(null);
    shared.surveyModel.collection.findOne.mockResolvedValueOnce({_id:surveyId,questions:[q1,q2]}).mockResolvedValueOnce({_id:new Types.ObjectId()});
    await expect(shared.service.attachCreatedQuestionToSurvey(userId,surveyId,{questions:[q1,q2,q3]},[q1,q2],q3)).rejects.toBeInstanceOf(ConflictException);
    expect(shared.questionModel.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('never compensates an uncertain write or unclassified conflict', async () => {
    const f=fixture();
    f.surveyModel.collection.findOneAndUpdate.mockRejectedValueOnce(new Error('unknown write outcome'));
    await expect(f.service.attachCreatedQuestionToSurvey(userId,surveyId,{questions:[q1,q2,q3]},[q1,q2],q3)).rejects.toThrow('unknown write outcome');
    expect(f.questionModel.findByIdAndDelete).not.toHaveBeenCalled();
    f.surveyModel.collection.findOneAndUpdate.mockRejectedValueOnce(new ConflictException('other conflict'));
    await expect(f.service.attachCreatedQuestionToSurvey(userId,surveyId,{questions:[q1,q2,q3]},[q1,q2],q3)).rejects.toThrow('other conflict');
    expect(f.questionModel.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('surfaces failed compensation instead of silently encouraging another retry', async () => {
    const f=fixture();
    f.surveyModel.collection.findOne.mockResolvedValueOnce({_id:surveyId,questions:[]}).mockRejectedValueOnce(new Error('reference check failed'));
    await expect(f.service.attachCreatedQuestionToSurvey(userId,surveyId,{questions:[q1,q2,q3]},[q1,q2],q3)).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(f.questionModel.findByIdAndDelete).not.toHaveBeenCalled();
    const g=fixture();
    g.surveyModel.collection.findOne.mockResolvedValueOnce({_id:surveyId,questions:[]}).mockResolvedValueOnce(null);
    g.questionModel.findByIdAndDelete.mockReturnValueOnce({exec:jest.fn().mockRejectedValue(new Error('delete failed'))});
    await expect(g.service.attachCreatedQuestionToSurvey(userId,surveyId,{questions:[q1,q2,q3]},[q1,q2],q3)).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('checks native ObjectId and case-insensitive raw legacy references', async () => {
    const {service,surveyModel}=fixture();
    await expect(service.isQuestionReferenced(q1)).resolves.toBe(true);
    expect(surveyModel.collection.findOne).toHaveBeenCalledWith(
      {$or:[{questions:q1},{questions:new RegExp(`^${q1.toHexString()}$`,'i')}]},{projection:{_id:1}},
    );
    surveyModel.collection.findOne.mockResolvedValueOnce(null);
    await expect(service.isQuestionReferenced(q1)).resolves.toBe(false);
  });
});
