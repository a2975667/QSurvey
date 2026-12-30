import { CoreLogicService } from 'src/core/core-logic.service';
import { CoreService } from 'src/core/core.service';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Question, QuestionDocument } from './../schemas/question.schema';
import { SurveysService } from 'src/surveys/surveys.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

@Injectable()
export class QuestionsService {
  constructor(
    @InjectModel(Question.name)
    private questionModel: Model<QuestionDocument>,
    private surveysService: SurveysService,
    private coreService: CoreService,
    private coreLogicService: CoreLogicService,
  ) {}

  async getAllQuestions(
    userId: Types.ObjectId,
  ): Promise<Question[] | undefined> {
    const userInfo = await this.coreService.getUserById(userId);
    this.coreLogicService.validateUserIsAdmin(userInfo);
    return await this.questionModel.find().exec();
  }

  async getQuestionById(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId,
    questionId: Types.ObjectId,
  ): Promise<Question | undefined> {
    const userInfo = await this.coreService.getUserById(userId);
    const survey = await this.coreService.getSurveyById(surveyId);
    this.coreLogicService.validateSurveyOwnership(userInfo, survey);
    const target = this.requireMemberQuestionId(survey?.questions, questionId);
    return await this.coreService.getQuestionById(target);
  }

  async removeQuestionById(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId,
    questionId: Types.ObjectId,
  ) {
    const user = await this.coreService.getUserById(userId);
    const survey = await this.coreService.getSurveyById(surveyId);
    this.coreLogicService.validateSurveyOwnership(user, survey);

    const target = this.requireMemberQuestionId(survey?.questions, questionId);
    const current = (survey.questions ?? []).map(id => new Types.ObjectId(id.toString()));
    const filtered = current.filter(id => !id.equals(target));

    // Unlink only from the authorized survey, removing all occurrences of this ID.
    const updated = await this.surveysService.updateSurveyQuestionsById(
      userId,
      surveyId,
      { questions: filtered },
      current,
    );
    // Keep the shared question record while any survey still references it.
    // Public reorder/create cannot introduce an existing ID, and trusted
    // membership writes reject stale snapshots rather than reattaching it.
    if (!(await this.surveysService.isQuestionReferenced(target))) {
      await this.questionModel.findByIdAndDelete(target).exec();
    }
    return updated;
  }

  private requireMemberQuestionId(
    questions: Types.ObjectId[] | undefined,
    rawQuestionId: Types.ObjectId | string,
  ): Types.ObjectId {
    if (!Types.ObjectId.isValid(rawQuestionId)) {
      throw new BadRequestException('questionId is invalid');
    }
    const questionId = new Types.ObjectId(rawQuestionId);
    if (!(questions ?? []).some(id => questionId.equals(id))) {
      throw new NotFoundException('Question is not part of this survey');
    }
    return questionId;
  }
}
