import { CoreLogicService } from 'src/core/core-logic.service';
import { CoreService } from 'src/core/core.service';
import { CreateSurveyDto } from './dtos/createSurvey.dto';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, PipelineStage, Types } from 'mongoose';
import { plainToClass } from 'class-transformer';
import { Survey, SurveyDocument } from '../schemas/survey.schema';
import { UpdateSurveyDto } from './dtos/updateSurvey.dto';
import { UpdateSurveyQuestionsDto } from './dtos/updateSurveyQuestions.dto';
import { UpdateUserDto } from 'src/users/dtos/updateUser.dto';
import { UsersService } from 'src/users/users.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Response } from 'express';
import { ZipEntryWriter, ZipWriter } from 'src/utils/zip-writer';
import { Role } from 'src/auth/roles/role.enum';
import {
  normalizeQuestionId,
  OBJECT_ID_COLLATION,
  parseQuestionId,
} from 'src/utils/question-id';
import { detectQuestionType } from 'src/utils/question-type';
import {
  QVQuestion,
  QVQuestionDocument,
} from 'src/schemas/questions/qv/qv-question.schema';
import {
  ApprovalQuestion,
  ApprovalQuestionDocument,
} from 'src/schemas/questions/approval/approval-question.schema';
import {
  SelectionQuestion,
  SelectionQuestionDocument,
} from 'src/schemas/questions/selection/selection-question.schema';
import {
  LikertQuestion,
  LikertQuestionDocument,
} from 'src/schemas/questions/likert/likert.question.schema';
import {
  TextInputQuestion,
  TextInputQuestionDocument,
} from 'src/schemas/questions/textInput/text-input.question.schema';
import {
  TextBlockQuestion,
  TextBlockQuestionDocument,
} from 'src/schemas/questions/textBlock/text-block.question.schema';
import {
  Question,
  QuestionDocument,
} from 'src/schemas/question.schema';
import {
  SurveyResponse,
  SurveyResponseDocument,
} from 'src/schemas/surveyResponse.schema';
import { SurveyResultsQueryDto } from './dtos/surveyResultsQuery.dto';
import { QuestionResultsQueryDto } from 'src/questions/dtos/questionResultsQuery.dto';
import { debugLog, debugLogLazy } from 'src/config/runtime-flags';
import {
  isSurveyTemplateId,
  normalizeSurveyTemplateId,
} from './survey-template.config';

const MAX_SURVEYS_PER_ACCOUNT = 50;

type DecodedCursor = {
  date: Date;
  questionResponseId: Types.ObjectId;
  voteIndex: number;
};

type SurveyResultsScope = {
  sKey?: string;
};

@Injectable()
export class SurveysService {
  constructor(
    @InjectModel(Survey.name)
    private surveyModel: Model<SurveyDocument>,
    @InjectModel(Question.name)
    private questionModel: Model<QuestionDocument>,
    @InjectModel(QVQuestion.name)
    private qvQuestionModel: Model<QVQuestionDocument>,
    @InjectModel(ApprovalQuestion.name)
    private approvalQuestionModel: Model<ApprovalQuestionDocument>,
    @InjectModel(SelectionQuestion.name)
    private selectionQuestionModel: Model<SelectionQuestionDocument>,
    @InjectModel(LikertQuestion.name)
    private likertQuestionModel: Model<LikertQuestionDocument>,
    @InjectModel(TextInputQuestion.name)
    private textInputQuestionModel: Model<TextInputQuestionDocument>,
    @InjectModel(TextBlockQuestion.name)
    private textBlockQuestionModel: Model<TextBlockQuestionDocument>,
    @InjectModel(SurveyResponse.name)
    private surveyResponseModel: Model<SurveyResponseDocument>,
    private usersService: UsersService,
    private coreService: CoreService,
    private coreLogicService: CoreLogicService,
  ) {}

  async getAllSurveys(): Promise<Survey[] | undefined> {
    debugLog('[SurveysService] getAllSurveys() called');
    return this.surveyModel.find().exec();
  }

  async getSurveysForUser(userId: Types.ObjectId): Promise<Survey[] | undefined> {
    const isObjId = (userId as any)?._bsontype === 'ObjectID' || userId instanceof Types.ObjectId;
    debugLog('[SurveysService] getSurveysForUser called', { userId: userId?.toString(), userIdType: isObjId ? 'ObjectId' : typeof (userId as any) });
    const user = await this.coreService.getUserById(userId);
    if (!user) {
      debugLog('[SurveysService] getSurveysForUser invalid user');
      throw new BadRequestException('Invalid user');
    }

    const uidStr = userId.toString();
    const matchStage = this.surveyMembershipMatch(userId);

    const results = await this.surveyModel.aggregate([{ $match: matchStage }]).exec();
    const asObjIdCount = await this.surveyModel.countDocuments({ collaborators: userId }).exec();
    const asStringCount = await this.surveyModel.countDocuments({ collaborators: uidStr as any }).exec();
    debugLog('[SurveysService] Returning surveys for user by collaborators', {
      count: results?.length,
      counts: { asObjIdCount, asStringCount },
    });

    // Diagnostics: if empty, try to detect string-typed collaborators
    if (!results || results.length === 0) {
      // Re-run a plain find to collect type diagnostics without casting surprises
      const sampleStringMatches = await this.surveyModel
        .find({}, { _id: 1, collaborators: 1 })
        .limit(50)
        .lean()
        .exec();
      const hits = (sampleStringMatches || []).filter((d: any) => Array.isArray(d?.collaborators) && d.collaborators.includes(uidStr));
      const typedSamples = hits.slice(0, 3).map((d: any) => ({
        id: d?._id?.toString?.() ?? String(d?._id),
        collabTypes: d.collaborators.map((c: any) => (typeof c === 'string' ? 'string' : (c && c._bsontype === 'ObjectID' ? 'ObjectId' : typeof c))),
        collabSample: d.collaborators.slice(0, 3).map((c: any) => (c && c.toString ? c.toString() : String(c))),
      }));
      if (typedSamples.length > 0) {
        debugLog('[SurveysService][Diag] Found string-collaborator matches via lean scan', typedSamples);
      } else {
        debugLog('[SurveysService][Diag] No string-collaborator matches found in sample scan for', { uidStr });
      }
    }
    return results;
  }

  private surveyMembershipMatch(userId: Types.ObjectId | string) {
    const uidStr = userId.toString();
    const uidObj = this.ensureObjectId(uidStr, 'userId');
    // Match the same collaborator projects shown in the designer, including
    // legacy string IDs, without Mongoose casting those strings to ObjectIds.
    return {
      $or: [
        { collaborators: uidObj },
        { $expr: { $in: [uidStr, '$collaborators'] } },
      ],
    };
  }

  private async assertSurveyCreationAllowed(userId: Types.ObjectId | string) {
    const userObjectId = this.ensureObjectId(userId.toString(), 'userId');
    const user = await this.coreService.getUserById(userObjectId);
    if (!user) {
      throw new BadRequestException('Invalid user');
    }
    // Read the persisted role rather than accepting a DTO or cached JWT role
    // as authority for the quota exemption. No role is granted here.
    if (Array.isArray(user.roles) && user.roles.includes(Role.Admin)) {
      return;
    }
    const counts = await this.surveyModel.aggregate([
      { $match: this.surveyMembershipMatch(userObjectId) },
      { $count: 'total' },
    ]).exec();
    if ((counts[0]?.total ?? 0) >= MAX_SURVEYS_PER_ACCOUNT) {
      // A quota rejection is a resource conflict, not an authentication failure:
      // the frontend's protected fetch logs out on HTTP 403.
      throw new ConflictException(
        `Max surveys reached (${MAX_SURVEYS_PER_ACCOUNT})`,
      );
    }
  }

  async getAllSurveysAdmin(): Promise<Survey[] | undefined> {
    debugLog('[SurveysService] getAllSurveysAdmin() called');
    return this.surveyModel.find().exec();
  }

  async getSurveyResults(
    userId: Types.ObjectId | string,
    roles: Role[] = [],
    surveyIdParam: string,
    query: SurveyResultsQueryDto,
    scope: SurveyResultsScope = {},
  ) {
    if (!query?.questionId) {
      throw new BadRequestException('questionId is required');
    }

    const userIdStr = this.normalizeIdToString(userId, 'userId');
    const userObjectId = Types.ObjectId.isValid(userIdStr)
      ? new Types.ObjectId(userIdStr)
      : null;

    const surveyObjectId = this.ensureObjectId(surveyIdParam, 'surveyId');
    const questionObjectId = this.ensureObjectId(query.questionId, 'questionId');
    const surveyIdStr = surveyObjectId.toString();
    const questionIdStr = questionObjectId.toString();

    const survey = await this.surveyModel.findById(surveyObjectId).lean();
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }

    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    const isCollaborator = this.isUserCollaborator(
      survey.collaborators,
      userIdStr,
      userObjectId,
    );

    if (!isAdmin && !isCollaborator) {
      throw new ForbiddenException('You do not have access to this survey');
    }

    const questionIdList = Array.isArray(survey.questions)
      ? survey.questions.map((q: any) =>
          q && typeof q.toString === 'function' ? q.toString() : String(q),
        )
      : [];

    if (!questionIdList.includes(questionIdStr)) {
      throw new NotFoundException('Question not found in this survey');
    }

    const questionDoc = await this.coreService.getQuestionById(
      questionObjectId,
    );
    if (!questionDoc) {
      throw new NotFoundException('Question document not found');
    }

    const questionType = detectQuestionType(questionDoc, 'qv');
    const optionNameMap = this.buildOptionNameMap(questionDoc);
    const statusFilter = this.resolveStatusFilter(query.status);
    const effectiveLimit = this.resolveLimit(query.limit);
    const decodedCursor = this.decodeCursor(query.cursor);
    const asOfDate = this.resolveAsOf(query.asOf);

    const basePipeline = this.buildResultsBasePipeline({
      surveyIdStr,
      questionIdStr,
      questionObjectId,
      statusFilter,
      asOfDate,
      sKey: scope.sKey,
    });

    const allowedOptionIds =
      questionType === 'qv' ||
      questionType === 'approval' ||
      questionType === 'selection'
        ? this.resolveAllowedOptionIds(questionDoc)
        : undefined;

    return this.buildQuestionResultsPayload({
      questionType,
      surveyIdStr,
      questionIdStr,
      allowedOptionIds,
      optionNameMap,
      basePipeline,
      effectiveLimit,
      decodedCursor,
      statusFilter,
      asOfDate,
      includeRaw: true,
    });
  }

  async getSurveyResultsGrouped(
    userId: Types.ObjectId | string,
    roles: Role[] = [],
    surveyIdParam: string,
    query: SurveyResultsQueryDto,
  ) {
    const userIdStr = this.normalizeIdToString(userId, 'userId');
    const userObjectId = Types.ObjectId.isValid(userIdStr)
      ? new Types.ObjectId(userIdStr)
      : null;

    const surveyObjectId = this.ensureObjectId(surveyIdParam, 'surveyId');
    const surveyIdStr = surveyObjectId.toString();

    const survey = await this.surveyModel.findById(surveyObjectId).lean();
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }

    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    const isCollaborator = this.isUserCollaborator(
      survey.collaborators,
      userIdStr,
      userObjectId,
    );

    if (!isAdmin && !isCollaborator) {
      throw new ForbiddenException('You do not have access to this survey');
    }

    const statusFilter = this.resolveStatusFilter(query.status);
    const asOfDate = this.resolveAsOf(query.asOf);
    const questionIds = Array.isArray(survey.questions) ? survey.questions : [];
    const summaries = [];

    for (const rawId of questionIds) {
      try {
        const questionObjectId = this.ensureObjectId(rawId, 'questionId');
        const questionIdStr = questionObjectId.toString();
        const questionDoc = await this.coreService.getQuestionById(
          questionObjectId,
        );
        if (!questionDoc) {
          continue;
        }
        const questionType = detectQuestionType(questionDoc, 'qv');
        const optionNameMap = this.buildOptionNameMap(questionDoc);
        const basePipeline = this.buildResultsBasePipeline({
          surveyIdStr,
          questionIdStr,
          questionObjectId,
          statusFilter,
          asOfDate,
        });
        const allowedOptionIds =
          questionType === 'qv' ||
          questionType === 'approval' ||
          questionType === 'selection'
            ? this.resolveAllowedOptionIds(questionDoc)
            : undefined;
        const payload = await this.buildQuestionResultsPayload({
          questionType,
          surveyIdStr,
          questionIdStr,
          allowedOptionIds,
          optionNameMap,
          basePipeline,
          effectiveLimit: 1,
          statusFilter,
          asOfDate,
          includeRaw: false,
        });
        summaries.push({
          questionId: questionIdStr,
          questionType,
          meta: payload.meta,
        });
      } catch (error) {
        console.warn(
          '[SurveysService] Skipping question summary due to error',
          error?.message ?? error,
        );
      }
    }

    return {
      surveyId: surveyIdStr,
      asOf: asOfDate ? asOfDate.toISOString() : null,
      questions: summaries,
    };
  }

  async streamSurveyRespondentExport(
    userId: Types.ObjectId | string,
    roles: Role[] = [],
    surveyIdParam: string,
    query: { status?: string; asOf?: string },
    res: Response,
  ) {
    const userIdStr = this.normalizeIdToString(userId, 'userId');
    const userObjectId = Types.ObjectId.isValid(userIdStr)
      ? new Types.ObjectId(userIdStr)
      : null;

    const surveyObjectId = this.ensureObjectId(surveyIdParam, 'surveyId');
    const surveyIdStr = surveyObjectId.toString();

    const survey = await this.surveyModel.findById(surveyObjectId).lean();
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }

    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    const isCollaborator = this.isUserCollaborator(
      survey.collaborators,
      userIdStr,
      userObjectId,
    );

    if (!isAdmin && !isCollaborator) {
      throw new ForbiddenException('You do not have access to this survey');
    }

    const statusFilter = this.resolveStatusFilter(query?.status, { defaultAll: true });
    const asOfDate = this.resolveAsOf(query?.asOf);
    const exportedAt = new Date().toISOString();

    const surveyMeta = this.buildSurveyExportMeta(survey, statusFilter, asOfDate, exportedAt);
    const questionMetaMap = await this.buildQuestionMetaMap(survey.questions);

    const pipeline = this.buildExportBasePipeline({
      surveyIdStr,
      statusFilter,
      asOfDate,
    });

    pipeline.push({
      $sort: {
        respondentKey: 1,
        questionResponseId: 1,
      },
    });

    const filename = this.buildExportFilename(
      `survey-${surveyIdStr}_respondents`,
      exportedAt,
      'zip',
    );

    const disposition = this.buildContentDisposition(filename);

    res.status(200);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', disposition);
    const zipWriter = new ZipWriter(res);

    const cursor = this.surveyResponseModel
      .aggregate(pipeline)
      .cursor({ batchSize: 500 });

    let currentKey: string | null = null;
    let currentEntry: ZipEntryWriter | null = null;
    let currentFirst = true;
    let currentQuestionIds = new Set<string>();
    let shouldFinalize = true;
    const exportErrors: { message: string; timestamp: string }[] = [];

    const closeCurrentEntry = async () => {
      if (!currentEntry) return;
      await currentEntry.write('}}');
      await currentEntry.end();
      currentEntry = null;
    };

    const openNewEntry = async (row: any, respondentKey: string) => {
      await closeCurrentEntry();
      currentKey = respondentKey;
      currentFirst = true;
      currentQuestionIds = new Set<string>();

      const safeName = this.sanitizeFilename(`${respondentKey}.json`);
      currentEntry = await zipWriter.startFile(safeName, new Date(exportedAt));

      const respondent = {
        uuid: row?.uuid ?? null,
        uKey: row?.uKey ?? null,
        sKey: row?.sKey ?? null,
        surveyResponseId: this.toIdString(row?.surveyResponseId),
        status: row?.status ?? null,
        startTime: this.toIsoString(row?.startTime),
        endTime: this.toIsoString(row?.endTime),
      };

      await currentEntry.write('{');
      // Embed survey metadata for self-contained respondent exports.
      await currentEntry.write(`"survey":${JSON.stringify(surveyMeta)},`);
      await currentEntry.write(`"respondent":${JSON.stringify(respondent)},`);
      await currentEntry.write(
        `"qvNavigator":${JSON.stringify(row?.qvNavigator ?? null)},`,
      );
      await currentEntry.write('"questions":{');
    };

    try {
      // eslint-disable-next-line no-restricted-syntax
      for await (const row of cursor as any) {
        const respondentKey = this.resolveRespondentKey(row);
        if (!respondentKey) {
          continue;
        }

        if (currentKey !== respondentKey) {
          await openNewEntry(row, respondentKey);
        }

        // One response per question per survey submission; guard against duplicates.
        const questionId = this.toIdString(row?.questionId);
        if (!questionId || currentQuestionIds.has(questionId)) {
          if (questionId) {
            console.warn('[SurveysService] Duplicate question response in export', {
              responseCount: currentQuestionIds.size,
            });
          }
          continue;
        }

        currentQuestionIds.add(questionId);
        if (!currentFirst) {
          await currentEntry?.write(',');
        }
        currentFirst = false;

        const questionEntry = {
          questionMeta: questionMetaMap.get(questionId) ?? null,
          questionResponseId: this.toIdString(row?.questionResponseId),
          createdTime: this.toIsoString(row?.createdTime),
          derivedAt: this.toIsoString(row?.derivedAt),
          responseContent: row?.responseContent ?? null,
        };

        await currentEntry?.write(
          `${JSON.stringify(questionId)}:${JSON.stringify(questionEntry)}`,
        );
      }
    } catch (error) {
      console.error('[SurveysService] Failed to stream respondent export', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
      if (!res.headersSent) {
        shouldFinalize = false;
        res.status(500).json({ message: 'Failed to stream respondent export.' });
        return;
      }
      exportErrors.push({
        message: 'Failed to stream respondent export.',
        timestamp: new Date().toISOString(),
      });
    } finally {
      try {
        await (cursor as any)?.close?.();
      } catch (closeError) {
        console.error('[SurveysService] Failed to close respondent export cursor', {
          errorName: closeError instanceof Error ? closeError.name : typeof closeError,
        });
      }
      if (shouldFinalize) {
        await closeCurrentEntry();
        if (exportErrors.length > 0 && !res.writableEnded) {
          try {
            const errorEntry = await zipWriter.startFile(
              this.sanitizeFilename('__export_errors__.json'),
              new Date(exportedAt),
            );
            await errorEntry.write(JSON.stringify({ errors: exportErrors }, null, 2));
            await errorEntry.end();
          } catch (streamError) {
            console.error('[SurveysService] Failed to write export error manifest', {
              errorName:
                streamError instanceof Error ? streamError.name : typeof streamError,
            });
          }
        }
        await zipWriter.finalize();
      }
    }
  }

  async streamSurveyQuestionExport(
    userId: Types.ObjectId | string,
    roles: Role[] = [],
    surveyIdParam: string,
    questionIdParam: string,
    query: { status?: string; asOf?: string },
    res: Response,
  ) {
    const userIdStr = this.normalizeIdToString(userId, 'userId');
    const userObjectId = Types.ObjectId.isValid(userIdStr)
      ? new Types.ObjectId(userIdStr)
      : null;

    const surveyObjectId = this.ensureObjectId(surveyIdParam, 'surveyId');
    const questionObjectId = this.ensureObjectId(questionIdParam, 'questionId');
    const surveyIdStr = surveyObjectId.toString();
    const questionIdStr = questionObjectId.toString();

    const survey = await this.surveyModel.findById(surveyObjectId).lean();
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }

    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    const isCollaborator = this.isUserCollaborator(
      survey.collaborators,
      userIdStr,
      userObjectId,
    );

    if (!isAdmin && !isCollaborator) {
      throw new ForbiddenException('You do not have access to this survey');
    }

    const questionIdList = Array.isArray(survey.questions)
      ? survey.questions.map((q: any) =>
          q && typeof q.toString === 'function' ? q.toString() : String(q),
        )
      : [];

    if (!questionIdList.includes(questionIdStr)) {
      throw new NotFoundException('Question not found in this survey');
    }

    const questionDoc = await this.coreService.getQuestionById(questionObjectId);
    if (!questionDoc) {
      throw new NotFoundException('Question document not found');
    }

    const statusFilter = this.resolveStatusFilter(query?.status, { defaultAll: true });
    const asOfDate = this.resolveAsOf(query?.asOf);
    const exportedAt = new Date().toISOString();

    const surveyMeta = this.buildSurveyExportMeta(survey, statusFilter, asOfDate, exportedAt);
    const questionMeta = this.buildQuestionMeta(questionDoc);

    const pipeline = this.buildExportBasePipeline({
      surveyIdStr,
      questionIdStr,
      questionObjectId,
      statusFilter,
      asOfDate,
    });

    pipeline.push({
      $sort: {
        respondentKey: 1,
        questionResponseId: 1,
      },
    });

    const filename = this.buildExportFilename(
      `survey-${surveyIdStr}_question-${questionIdStr}`,
      exportedAt,
      'json',
    );

    const disposition = this.buildContentDisposition(filename);

    res.status(200);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', disposition);

    const cursor = this.surveyResponseModel
      .aggregate(pipeline)
      .cursor({ batchSize: 500 });

    const questionEnvelope = {
      questionId: questionIdStr,
      questionMeta,
    };

    res.write('{');
    res.write(`"survey":${JSON.stringify(surveyMeta)},`);
    res.write(`"question":${JSON.stringify(questionEnvelope)},`);
    res.write(`"responses":{${JSON.stringify(questionIdStr)}:{`);

    let first = true;
    let shouldClose = true;
    const exportErrors: { message: string; timestamp: string }[] = [];
    try {
      // eslint-disable-next-line no-restricted-syntax
      for await (const row of cursor as any) {
        const respondentKey = this.resolveRespondentKey(row);
        if (!respondentKey) {
          continue;
        }

        const payload = this.buildQuestionExportPayload(row);
        if (!first) {
          res.write(',');
        }
        first = false;
        res.write(`${JSON.stringify(respondentKey)}:${JSON.stringify(payload)}`);
      }
    } catch (error) {
      console.error('[SurveysService] Failed to stream question export', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
      if (!res.headersSent) {
        shouldClose = false;
        res.status(500).json({ message: 'Failed to stream question export.' });
        return;
      }
      exportErrors.push({
        message: 'Failed to stream question export.',
        timestamp: new Date().toISOString(),
      });
    } finally {
      try {
        await (cursor as any)?.close?.();
      } catch (closeError) {
        console.error('[SurveysService] Failed to close question export cursor', {
          errorName: closeError instanceof Error ? closeError.name : typeof closeError,
        });
      }
      if (shouldClose) {
        if (exportErrors.length > 0) {
          res.write(`}},"errors":${JSON.stringify(exportErrors)}}`);
        } else {
          res.write('}}}');
        }
        res.end();
      }
    }
  }

  async getGlobalQuestionResults(
    userId: Types.ObjectId | string,
    roles: Role[] = [],
    questionIdParam: string,
    query: QuestionResultsQueryDto,
  ) {
    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    if (!isAdmin) {
      throw new ForbiddenException('Only admins can access global results');
    }

    const questionObjectId = this.ensureObjectId(questionIdParam, 'questionId');
    const questionDoc = await this.coreService.getQuestionById(
      questionObjectId,
    );
    if (!questionDoc) {
      throw new NotFoundException('Question document not found');
    }

    const questionType = detectQuestionType(questionDoc, 'qv');
    const questionIdStr = questionObjectId.toString();
    const statusFilter = this.resolveStatusFilter(query.status);
    const effectiveLimit = this.resolveLimit(query.limit);
    const decodedCursor = this.decodeCursor(query.cursor);
    const asOfDate = this.resolveAsOf(query.asOf);
    const optionNameMap = this.buildOptionNameMap(questionDoc);

    const basePipeline = this.buildResultsBasePipeline({
      surveyIdStr: undefined,
      questionIdStr,
      questionObjectId,
      statusFilter,
      asOfDate,
    });

    const allowedOptionIds =
      questionType === 'qv' ||
      questionType === 'approval' ||
      questionType === 'selection'
        ? this.resolveAllowedOptionIds(questionDoc)
        : undefined;

    const payload = await this.buildQuestionResultsPayload({
      questionType,
      surveyIdStr: undefined,
      questionIdStr,
      allowedOptionIds,
      optionNameMap,
      basePipeline,
      effectiveLimit,
      decodedCursor,
      statusFilter,
      asOfDate,
      includeRaw: true,
    });

    payload.meta.surveyId = 'global';
    return payload;
  }

  async getCollaborators(
    userId: Types.ObjectId,
    roles: Role[],
    surveyIdParam: string,
  ) {
    const surveyObjectId = this.ensureObjectId(surveyIdParam, 'surveyId');
    const survey = await this.coreService.getSurveyById(surveyObjectId);
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }

    const requester = await this.coreService.getUserById(userId);
    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    if (!isAdmin) {
      this.coreLogicService.validateSurveyOwnership(requester, survey);
    }

    const normalizedIds = this.normalizeCollaboratorIds(
      survey.collaborators,
      false,
    );
    if (normalizedIds.length === 0) {
      throw new InternalServerErrorException('Survey has no collaborators; data integrity error');
    }

    const collaborators = await this.buildCollaboratorPayload(
      normalizedIds,
      requester?._id,
    );
    return { collaborators };
  }

  async replaceCollaborators(
    userId: Types.ObjectId,
    roles: Role[],
    surveyIdParam: string,
    collaboratorIds: (Types.ObjectId | string)[],
  ) {
    const surveyObjectId = this.ensureObjectId(surveyIdParam, 'surveyId');
    const survey = await this.coreService.getSurveyById(surveyObjectId);
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }
    const requester = await this.coreService.getUserById(userId);
    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    if (!isAdmin) {
      this.coreLogicService.validateSurveyOwnership(requester, survey);
    }

    const normalizedIds = this.normalizeCollaboratorIds(
      collaboratorIds,
      true,
    );
    const ensured = this.ensureSelfIncluded(
      normalizedIds,
      this.ensureObjectId(userId, 'userId'),
    );
    if (ensured.length === 0) {
      throw new BadRequestException('At least one collaborator is required');
    }

    await this.assertUsersExist(ensured);

    const updated = await this.surveyModel
      .findByIdAndUpdate(
        surveyObjectId,
        { $set: { collaborators: ensured } },
        { new: true },
      )
      .lean()
      .exec();

    const collaborators = await this.buildCollaboratorPayload(
      ensured,
      requester?._id,
    );
    return { collaborators, surveyId: updated?._id?.toString?.() ?? surveyIdParam };
  }

  async addCollaborator(
    userId: Types.ObjectId,
    roles: Role[],
    surveyIdParam: string,
    collaboratorId: Types.ObjectId | string,
  ) {
    const surveyObjectId = this.ensureObjectId(surveyIdParam, 'surveyId');
    const survey = await this.coreService.getSurveyById(surveyObjectId);
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }
    const requester = await this.coreService.getUserById(userId);
    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    if (!isAdmin) {
      this.coreLogicService.validateSurveyOwnership(requester, survey);
    }

    const nextIds = this.normalizeCollaboratorIds(
      [...(survey.collaborators || []), collaboratorId],
      true,
    );
    const ensured = this.ensureSelfIncluded(
      nextIds,
      this.ensureObjectId(userId, 'userId'),
    );
    await this.assertUsersExist(ensured);

    await this.surveyModel
      .findByIdAndUpdate(
        surveyObjectId,
        { $set: { collaborators: ensured } },
        { new: true },
      )
      .lean()
      .exec();

    const collaborators = await this.buildCollaboratorPayload(
      ensured,
      requester?._id,
    );
    return { collaborators, surveyId: surveyObjectId.toString() };
  }

  async removeCollaborator(
    userId: Types.ObjectId,
    roles: Role[],
    surveyIdParam: string,
    collaboratorId: Types.ObjectId | string,
  ) {
    const surveyObjectId = this.ensureObjectId(surveyIdParam, 'surveyId');
    const survey = await this.coreService.getSurveyById(surveyObjectId);
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }
    const requester = await this.coreService.getUserById(userId);
    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    if (!isAdmin) {
      this.coreLogicService.validateSurveyOwnership(requester, survey);
    }

    const normalized = this.normalizeCollaboratorIds(
      survey.collaborators,
      false,
    );
    const targetId = this.ensureObjectId(collaboratorId, 'collaboratorId');
    const filtered = normalized.filter(
      (id) => id.toString() !== targetId.toString(),
    );
    const ensured = this.ensureSelfIncluded(
      filtered,
      this.ensureObjectId(userId, 'userId'),
    );
    if (ensured.length === 0) {
      throw new BadRequestException('At least one collaborator is required');
    }

    await this.assertUsersExist(ensured);

    await this.surveyModel
      .findByIdAndUpdate(
        surveyObjectId,
        { $set: { collaborators: ensured } },
        { new: true },
      )
      .lean()
      .exec();

    const collaborators = await this.buildCollaboratorPayload(
      ensured,
      requester?._id,
    );
    return { collaborators, surveyId: surveyObjectId.toString() };
  }

  async findSurveyById(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId,
  ): Promise<Survey | undefined> {
    try {
      const user = await this.coreService.getUserById(userId);
      const survey = await this.coreService.getSurveyById(surveyId);

      if (!this.coreLogicService.validateSurveyOwnership(user, survey)) {
        throw new InternalServerErrorException(
          'Something went wrong getting survey [SS0050]',
        );
      }

      debugLog(
        '[DEBUG] Protected Serving survey with ID:',
        surveyId.toString(),
      );
      debugLogLazy(() => [
        '[DEBUG] Protected Survey questions IDs:',
        JSON.stringify(survey.questions),
      ]);

      // Get the full question documents using the same approach as public API
      const questions = await this.coreService.getQuestionsByManyIds(
        survey.questions,
      );
      debugLog(
        '[DEBUG] Protected Retrieved',
        questions.length,
        'question documents',
      );

      if (questions.length > 0) {
        questions.forEach((q, idx) => {
          const qa: any = q as any;
          if (qa && qa._id) {
            debugLog(
              `[DEBUG] Protected Question ${idx}: ID=${qa._id.toString()}, Type=${
                qa.type
              }, QuestionType=${qa.setting?.questionType}`,
            );
          } else {
            debugLog(
              `[DEBUG] Protected Question ${idx}: INVALID or MISSING`,
            );
          }
        });
      }

      const tempQuestionDocumentList = [];

      // Process each question (copied from servePublicSurveyById)
      questions.forEach((question) => {
        if (!question) {
          debugLog('Skipping undefined question');
          return;
        }

        if ((question as any).setting && (question as any).setting.questionType === 'qv') {
          try {
            const qAny: any = question as any;
            if (qAny.get && qAny.get('setting.sampleOption')) {
              const sampleCount = qAny.get('setting.sampleOption');
              const allOptions = qAny.get('options');

              const tmpQuestion = JSON.parse(JSON.stringify(question));
              const sampledOptions = allOptions
                .sort(() => Math.random() - 0.5)
                .slice(0, sampleCount);
              tmpQuestion.options = sampledOptions;

              // cast tmpQuestion to QuestionDocument
              const createQvModel = this.qvQuestionModel;
              const updatedQuestion = new createQvModel(tmpQuestion);

              tempQuestionDocumentList.push(updatedQuestion);
            } else {
              // backward compatibility
              tempQuestionDocumentList.push(question);
            }
          } catch (error) {
            console.error('[SurveysService] Error processing protected QV question', {
              errorName: error instanceof Error ? error.name : typeof error,
            });
            tempQuestionDocumentList.push(question);
          }
        } else if (this.isApprovalQuestionDoc(question)) {
          const randomized = this.randomizeApprovalOptions(question);
          tempQuestionDocumentList.push(randomized);
        } else {
          // Other question types
          tempQuestionDocumentList.push(question);
        }
      });

      // Merge questions with their IDs in survey - same as public API
      const mergedQuestions = this.coreLogicService.mergeIdListWithDocList(
        survey.questions,
        tempQuestionDocumentList,
        ['responses'],
      );

      debugLog(
        '[DEBUG] Protected Original question IDs count:',
        survey.questions?.length,
      );
      debugLog(
        '[DEBUG] Protected Merged questions count:',
        mergedQuestions?.length,
      );

      if (mergedQuestions.length > 0) {
        const sample = mergedQuestions[0];
        debugLog('[DEBUG] Protected Sample merged question:', {
          id: sample._id?.toString(),
          type: sample.type,
          optionsCount: sample.options?.length || 0,
        });
      }

      // Create a plain JavaScript object without Mongoose schema constraints, same as public API
      const plainSurvey = survey.toObject
        ? survey.toObject()
        : JSON.parse(JSON.stringify(survey));

      // Override the questions with the merged question objects
      plainSurvey.questions = mergedQuestions.map((q) => {
        return q.toObject ? q.toObject() : JSON.parse(JSON.stringify(q));
      });

      debugLog(
        '[DEBUG] Protected Plain survey object created with',
        plainSurvey.questions.length,
        'questions',
      );

      if (plainSurvey.questions.length > 0) {
        const sampleQ = plainSurvey.questions[0];
        debugLog(
          '[DEBUG] Protected Sample question keys:',
          Object.keys(sampleQ).join(', '),
        );
        if (sampleQ.options && Array.isArray(sampleQ.options)) {
          debugLog(
            '[DEBUG] Protected Sample question has',
            sampleQ.options.length,
            'options',
          );
        }
      }
      const qvSample = Array.isArray(plainSurvey.questions)
        ? plainSurvey.questions.find((q: any) => q?.setting?.questionType === 'qv')
        : undefined;
      if (qvSample) {
        debugLog('[DEBUG] Protected QV showInstructions sample:', {
          id: qvSample?._id?.toString?.() ?? qvSample?._id,
          showInstructions: qvSample?.setting?.showInstructions,
        });
      }

      return plainSurvey;
    } catch (error) {
      console.error('[SurveysService] Protected survey lookup failed', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
      throw error;
    }
  }

  async servePublicSurveyById(
    surveyId: Types.ObjectId,
    sKey?: string,
    uKey?: string,
    uuid?: string,
  ): Promise<any> {
    try {
      const survey = await this.coreService.getSurveyById(surveyId);
      this.coreLogicService.validateContentAvailable(survey, 'surveyId');

      debugLog('[DEBUG] Serving survey with ID:', surveyId.toString());
      debugLogLazy(() => [
        '[DEBUG] Survey questions IDs:',
        JSON.stringify(survey.questions),
      ]);

      const questions = await this.coreService.getQuestionsByManyIds(
        survey.questions,
      );

      debugLog('[DEBUG] Retrieved', questions.length, 'question documents');
      if (questions.length > 0) {
        questions.forEach((q, idx) => {
          const qa: any = q as any;
          if (qa && qa._id) {
            debugLog(
              `[DEBUG] Question ${idx}: ID=${qa._id.toString()}, Type=${
                qa.type
              }, QuestionType=${qa.setting?.questionType}`,
            );
          } else {
            debugLog(`[DEBUG] Question ${idx}: INVALID or MISSING`);
          }
        });
      }

      const tempQuestionDocumentList = [];

      // Process each question
      questions.forEach((question) => {
        if (!question) {
          debugLog('Skipping undefined question');
          return;
        }

        if ((question as any).setting && (question as any).setting.questionType === 'qv') {
          try {
            const qAny: any = question as any;
            if (qAny.get && qAny.get('setting.sampleOption')) {
              const sampleCount = qAny.get('setting.sampleOption');
              const allOptions = qAny.get('options');

              const tmpQuestion = JSON.parse(JSON.stringify(question));
              const sampledOptions = allOptions
                .sort(() => Math.random() - 0.5)
                .slice(0, sampleCount);
              tmpQuestion.options = sampledOptions;

              // cast tmpQuestion to QuestionDocument
              const createQvModel = this.qvQuestionModel;
              const updatedQuestion = new createQvModel(tmpQuestion);

              tempQuestionDocumentList.push(updatedQuestion);
            } else {
              // backward compatibility
              tempQuestionDocumentList.push(question);
            }
          } catch (error) {
            console.error('[SurveysService] Error processing public QV question', {
              errorName: error instanceof Error ? error.name : typeof error,
            });
            tempQuestionDocumentList.push(question);
          }
        } else {
          // Other question types
          tempQuestionDocumentList.push(question);
        }
      });

      // Validate survey permissions
      this.coreLogicService.validateSurveyOpen(survey);
      this.coreLogicService.validateSurveySKey(survey, sKey);
      this.coreLogicService.requireUkey(survey, uKey);

      // Merge questions with their IDs in survey
      const mergedQuestions = this.coreLogicService.mergeIdListWithDocList(
        survey.questions,
        tempQuestionDocumentList,
        ['responses'],
      );

      // Add debug log to see what's being returned
      debugLog(
        '[DEBUG] Original question IDs count:',
        survey.questions?.length,
      );
      debugLog('[DEBUG] Merged questions count:', mergedQuestions?.length);
      if (mergedQuestions.length > 0) {
        const sample = mergedQuestions[0];
        debugLog('[DEBUG] Sample merged question:', {
          id: sample._id?.toString(),
          type: sample.type,
          optionsCount: sample.options?.length || 0,
        });
      }

      // The native array assignment might not work due to Mongoose schema validation
      // Instead, create a new plain JavaScript object without Mongoose's schema constraints
      const plainSurvey = survey.toObject
        ? survey.toObject()
        : JSON.parse(JSON.stringify(survey));

      // Now override the questions with the merged question objects
      plainSurvey.questions = mergedQuestions.map((q) => {
        return q.toObject ? q.toObject() : JSON.parse(JSON.stringify(q));
      });

      // Log details about the plain survey object
      debugLog(
        '[DEBUG] Plain survey object created with',
        plainSurvey.questions.length,
        'questions',
      );
      if (plainSurvey.questions.length > 0) {
        const sampleQ = plainSurvey.questions[0];
        debugLog(
          '[DEBUG] Sample question keys:',
          Object.keys(sampleQ).join(', '),
        );
        if (sampleQ.options && Array.isArray(sampleQ.options)) {
          debugLog(
            '[DEBUG] Sample question has',
            sampleQ.options.length,
            'options',
          );
        }
      }
      const qvSample = Array.isArray(plainSurvey.questions)
        ? plainSurvey.questions.find((q: any) => q?.setting?.questionType === 'qv')
        : undefined;
      if (qvSample) {
        debugLog('[DEBUG] QV showInstructions sample:', {
          id: qvSample?._id?.toString?.() ?? qvSample?._id,
          showInstructions: qvSample?.setting?.showInstructions,
        });
      }

      // Check if survey.questions is still an array of objects after assignment
      debugLog(
        '[DEBUG] After assignment - survey.questions type:',
        typeof survey.questions,
      );
      debugLog(
        '[DEBUG] After assignment - survey.questions is array:',
        Array.isArray(survey.questions),
      );
      if (Array.isArray(survey.questions) && survey.questions.length > 0) {
        const firstItem = survey.questions[0];
        debugLog(
          '[DEBUG] First item type after assignment:',
          typeof firstItem,
        );
        debugLog(
          '[DEBUG] First item is ObjectId:',
          firstItem instanceof Types.ObjectId,
        );
        debugLog('[DEBUG] First item has properties:');
        if (typeof firstItem === 'object' && firstItem !== null) {
          debugLog('[DEBUG] Keys:', Object.keys(firstItem).join(', '));
          if ('options' in firstItem) {
            debugLog(
              '[DEBUG] Has options property:',
              Array.isArray(firstItem.options),
            );
            if (Array.isArray(firstItem.options)) {
              debugLog('[DEBUG] Options length:', firstItem.options.length);
            }
          }
        }
      }

      // Remove sensitive information
      plainSurvey.collaborators = undefined;

      // Validate UUID if provided
      if (uuid) {
        const surveyResponse = await this.coreService.getSurveyResponseByUUID(
          uuid,
        );
        if (this.coreLogicService.validateUUIDAvaliable(surveyResponse)) {
          if (surveyResponse.surveyId !== surveyId) {
            throw new ForbiddenException(
              'The uuid does not match the requested surveyId. Stop stealing the survey! [SS0089]',
            );
          }
          if (uKey || surveyResponse.uKey) {
            this.coreLogicService.validateSurveyResponseUKey(
              surveyResponse,
              uKey,
            );
          }
          return plainSurvey;
        } else {
          throw new BadRequestException('Something critical failed. [SS0092]');
        }
      }

      // Validate uKey if provided
      if (uKey) {
        const surveyResponse = await this.coreService.getSurveyResponseByUKey(
          uKey,
          surveyId,
        );
        if (this.coreLogicService.validateUKeyAvaliable(surveyResponse)) {
          return plainSurvey;
        } else {
          throw new BadRequestException(
            'The uKey is being consumed. Please provide UUID or use a new uKey. [SS0107]',
          );
        }
      }

      // Final debug log before returning
      debugLog('[DEBUG] Final survey object summary:');
      debugLog('[DEBUG] Survey ID:', survey._id?.toString());
      debugLog('[DEBUG] Survey title:', survey.title);
      debugLog(
        '[DEBUG] Questions array exists:',
        Array.isArray(survey.questions),
      );

      if (Array.isArray(survey.questions)) {
        debugLog('[DEBUG] Number of questions:', survey.questions.length);

        // Check the first question if available
        if (survey.questions.length > 0) {
          try {
            const firstQ = survey.questions[0];
            debugLog('[DEBUG] First question summary:');

            // Type guard for firstQ to ensure it's an object, not an ObjectId
            if (
              firstQ &&
              typeof firstQ === 'object' &&
              !Types.ObjectId.isValid(firstQ)
            ) {
              // Safe access to properties
              const qId = firstQ._id
                ? typeof firstQ._id === 'object' && firstQ._id !== null
                  ? typeof firstQ._id.toString === 'function'
                    ? firstQ._id.toString()
                    : String(firstQ._id)
                  : String(firstQ._id)
                : 'unknown';

              debugLog('[DEBUG] Question ID:', qId);

              // Safe property access with type assertions
              const qType = 'type' in firstQ ? String(firstQ.type) : 'unknown';
              debugLog('[DEBUG] Question type:', qType);

              // Check for options array with type guard
              if (
                'options' in firstQ &&
                firstQ.options &&
                Array.isArray(firstQ.options)
              ) {
                debugLog(
                  '[DEBUG] Question has',
                  firstQ.options.length,
                  'options',
                );
              } else {
                debugLog('[DEBUG] Question has no options array');
              }
            } else {
              debugLog(
                '[DEBUG] First question is not a full object, might be an ObjectId',
              );
              if (firstQ && typeof firstQ.toString === 'function') {
                debugLog('[DEBUG] ObjectId value:', firstQ.toString());
              }
            }
          } catch (err) {
            debugLog(
              '[DEBUG] Error accessing question properties:',
              err.message,
            );
          }
        }
      }

      return plainSurvey;
    } catch (error) {
      console.error('[SurveysService] Public survey lookup failed', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
      throw error;
    }
  }

  async createNewSurvey(
    userId: Types.ObjectId,
    createSurveyDto: CreateSurveyDto,
  ): Promise<Survey> {
    await this.assertSurveyCreationAllowed(userId);
    debugLog('[SurveysService] createNewSurvey called', { userId: userId?.toString(), title: createSurveyDto?.title });
    const createdSurvey = new this.surveyModel({
      title: createSurveyDto.title,
      description: createSurveyDto.description,
      settings: createSurveyDto.settings,
      tags: createSurveyDto.tags,
      questions: [],
      collaborators: [userId],
    });
    const completeCreatedSurvey = await createdSurvey.save();
    debugLog('[SurveysService] Survey created', {
      surveyId: completeCreatedSurvey?._id?.toString(),
      creator: userId?.toString(),
    });
    return completeCreatedSurvey;
  }

  async cloneSurvey(
    userId: Types.ObjectId | string,
    roles: Role[] = [],
    surveyIdParam: string,
  ): Promise<{ _id: Types.ObjectId }> {
    return this.cloneSurveyInternal(userId, roles, surveyIdParam, {
      requireCollaborator: true,
      forceRequesterCollaborator: false,
      titleSuffix: 'Cloned',
    });
  }

  async cloneSurveyTemplate(
    userId: Types.ObjectId | string,
    roles: Role[] = [],
    templateIdParam: string,
  ): Promise<{ _id: Types.ObjectId }> {
    const canCloneTemplate =
      Array.isArray(roles) &&
      (roles.includes(Role.Admin) || roles.includes(Role.Designer));
    if (!canCloneTemplate) {
      throw new ForbiddenException(
        'You do not have access to clone survey templates',
      );
    }
    if (!isSurveyTemplateId(templateIdParam)) {
      throw new ForbiddenException('This survey is not an approved template');
    }
    const normalizedTemplateId = normalizeSurveyTemplateId(templateIdParam);
    return this.cloneSurveyInternal(userId, roles, normalizedTemplateId, {
      requireCollaborator: false,
      forceRequesterCollaborator: true,
      titleSuffix: 'Template',
    });
  }

  private async cloneSurveyInternal(
    userId: Types.ObjectId | string,
    roles: Role[] = [],
    surveyIdParam: string,
    options: {
      requireCollaborator: boolean;
      forceRequesterCollaborator: boolean;
      titleSuffix: string;
    },
  ): Promise<{ _id: Types.ObjectId }> {
    const userIdStr = this.normalizeIdToString(userId, 'userId');
    const userObjectId = this.ensureObjectId(userIdStr, 'userId');
    const surveyObjectId = this.ensureObjectId(surveyIdParam, 'surveyId');

    const sourceSurvey = await this.surveyModel
      .findById(surveyObjectId)
      .lean()
      .exec();

    if (!sourceSurvey) {
      throw new NotFoundException('Survey not found');
    }

    const isAdmin = Array.isArray(roles) && roles.includes(Role.Admin);
    const isCollaborator = this.isUserCollaborator(
      sourceSurvey.collaborators,
      userIdStr,
      userObjectId,
    );

    if (options.requireCollaborator && !isAdmin && !isCollaborator) {
      throw new ForbiddenException('You do not have access to this survey');
    }

    await this.assertSurveyCreationAllowed(userObjectId);

    const sourceQuestionIds = Array.isArray(sourceSurvey.questions)
      ? sourceSurvey.questions.map(normalizeQuestionId)
      : [];

    const sourceQuestions = await this.coreService.getQuestionsByManyIds(
      sourceQuestionIds,
    );
    const sourceQuestionsById = new Map<string, any>(
      (sourceQuestions || []).map((question: any) => [
        question?._id?.toString?.(),
        question,
      ]),
    );

    const session = await this.surveyModel.db.startSession();
    let clonedSurveyId: Types.ObjectId | null = null;
    let usedManualFallback = false;

    try {
      try {
        await session.withTransaction(async () => {
          const clonedQuestionIds = await this.cloneQuestionsForSurvey(
            sourceQuestionIds,
            sourceQuestionsById,
            session,
          );
          const clonedSurveyPayload = this.buildClonedSurveyPayload(
            sourceSurvey,
            userObjectId,
            clonedQuestionIds,
            {
              forceRequesterCollaborator: options.forceRequesterCollaborator,
              titleSuffix: options.titleSuffix,
            },
          );
          const clonedSurvey = await this.createDocumentWithSession(
            this.surveyModel,
            clonedSurveyPayload,
            session,
          );
          clonedSurveyId = this.ensureObjectId(
            clonedSurvey?._id,
            'clonedSurveyId',
          );
        });
      } catch (error) {
        if (!this.isTransactionUnsupportedError(error)) {
          throw error;
        }
        usedManualFallback = true;
        clonedSurveyId = await this.cloneSurveyWithoutTransaction(
          sourceSurvey,
          userObjectId,
          sourceQuestionIds,
          sourceQuestionsById,
          {
            forceRequesterCollaborator: options.forceRequesterCollaborator,
            titleSuffix: options.titleSuffix,
          },
        );
      }
    } finally {
      await session.endSession();
    }

    if (!clonedSurveyId) {
      throw new InternalServerErrorException(
        'Failed to clone survey in transaction',
      );
    }

    if (usedManualFallback) {
      console.warn(
        '[SurveysService] cloneSurvey used non-transaction fallback (transaction unsupported by Mongo deployment)',
      );
    }

    return { _id: clonedSurveyId };
  }

  /**
   * Admin utility: Backfill missing owners on surveys and rebuild users.surveys from ownership
   */
  // Removed owner-based backfill in simplified collaborator-only model

  async updateSurveyById(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId,
    updateSurveyDto: UpdateSurveyDto,
  ) {
    const userInfo = await this.coreService.getUserById(userId);
    if (await this.coreLogicService.validateUserAccessBySurveyId(userInfo, surveyId)) {
      const allowedUpdate: Partial<UpdateSurveyDto> = {};
      if (Object.prototype.hasOwnProperty.call(updateSurveyDto, 'title')) {
        allowedUpdate.title = updateSurveyDto.title;
      }
      if (Object.prototype.hasOwnProperty.call(updateSurveyDto, 'description')) {
        allowedUpdate.description = updateSurveyDto.description;
      }
      if (Object.prototype.hasOwnProperty.call(updateSurveyDto, 'isPinned')) {
        allowedUpdate.isPinned = updateSurveyDto.isPinned;
      }
      if (Object.prototype.hasOwnProperty.call(updateSurveyDto, 'tags')) {
        allowedUpdate.tags = updateSurveyDto.tags;
      }
      if (Object.prototype.hasOwnProperty.call(updateSurveyDto, 'settings')) {
        allowedUpdate.settings = updateSurveyDto.settings;
      }

      return await this.surveyModel
        .findByIdAndUpdate(surveyId, allowedUpdate, { returnOriginal: false })
        .exec();
    }
  }

  private async surveyQuestionAccessFilter(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId | string,
  ) {
    const user = await this.coreService.getUserById(userId);
    if (!user) throw new ForbiddenException('User does not exist');
    const _id = this.ensureObjectId(surveyId, 'surveyId');
    if (user.roles?.includes(Role.Admin)) return { _id };
    const actor = this.ensureObjectId(userId, 'userId');
    return { _id, collaborators: { $in: [actor, actor.toHexString()] } };
  }

  private questionReferenceFilter(questionId: Types.ObjectId) {
    const values = [questionId, questionId.toHexString()];
    return {
      $or: [
        { questions: { $in: values } },
        { 'questions._id': { $in: values } },
        { questions: { $eq: { $oid: questionId.toHexString() } } },
      ],
    };
  }

  // Driver types reject $push and $pullAll on an untyped collection.
  private typedSurveyCollection() {
    return this.surveyModel.db.collection<{ questions: unknown[] }>(
      this.surveyModel.collection.name,
    );
  }

  async authorizeSurveyQuestion(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId,
    questionId: Types.ObjectId,
    mode: 'read' | 'edit',
  ) {
    const access = await this.surveyQuestionAccessFilter(userId, surveyId);
    const membership = this.questionReferenceFilter(normalizeQuestionId(questionId));
    // Read raw references so historical string IDs survive Mongoose casting.
    const exists = await this.surveyModel.collection.findOne(
      { ...access, ...membership },
      { projection: { _id: 1 }, collation: OBJECT_ID_COLLATION },
    );
    if (!exists) throw new NotFoundException('Question not found in this survey');
    if (mode === 'edit') {
      const shared = await this.surveyModel.collection.findOne(
        { _id: { $ne: access._id }, ...membership },
        { projection: { _id: 1 }, collation: OBJECT_ID_COLLATION },
      );
      if (shared) throw new ConflictException('This question is shared by multiple surveys');
    }
  }

  async saveNewSurveyQuestion<T extends QuestionDocument>(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId,
    question: T,
    insertPosition?: number,
  ): Promise<T> {
    const access = await this.surveyQuestionAccessFilter(userId, surveyId);
    const projection =
      insertPosition === undefined ? { __v: 1 } : { __v: 1, questions: 1 };
    let survey = await this.surveyModel.collection.findOne(access, {
      projection,
    });
    if (!survey) throw new NotFoundException('Survey not found');

    question._id = new Types.ObjectId();
    question.set('responses', []);
    await question.save();

    let awaitingAcknowledgement = false;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) {
          survey = await this.surveyModel.collection.findOne(access, {
            projection,
          });
          if (!survey) throw new NotFoundException('Survey not found');
        }
        const filter = {
          ...access,
          __v: survey.__v ?? { $exists: false },
          ...(insertPosition === undefined
            ? {}
            : { questions: survey.questions ?? { $exists: false } }),
        };
        const length = survey.questions?.length ?? 0;
        const update =
          insertPosition === undefined
            ? { $addToSet: { questions: question._id } }
            : {
                $push: {
                  questions: {
                    $each: [question._id],
                    $position:
                      insertPosition > length
                        ? length
                        : Math.trunc(insertPosition - 1),
                  },
                },
              };
        awaitingAcknowledgement = true;
        const result = await this.typedSurveyCollection().updateOne(
          filter,
          update,
        );
        awaitingAcknowledgement = false;
        if (result.matchedCount) return question;
      }
      throw new ConflictException('Survey questions changed. Reload the survey');
    } catch (error) {
      if (awaitingAcknowledgement) {
        // Invalidate a delayed attachment before deleting an unlinked question.
        // Only recovery advances this fence; ordinary appends can run concurrently.
        const state = await this.surveyModel.collection.findOneAndUpdate(
          { _id: access._id }, { $inc: { __v: 1 } },
          { projection: { questions: 1 }, returnDocument: 'after', includeResultMetadata: false },
        );
        if (state?.questions?.some((ref) => question._id.equals(ref)))
          return question;
      }
      await this.questionModel.deleteOne({ _id: question._id }).exec();
      throw error;
    }
  }

  async removeSurveyQuestion(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId,
    questionId: Types.ObjectId,
  ) {
    const access = await this.surveyQuestionAccessFilter(userId, surveyId);
    const id = normalizeQuestionId(questionId);
    const membership = this.questionReferenceFilter(id);
    const scope = { ...access, ...membership };
    const surveys = this.typedSurveyCollection();
    const survey = await surveys.findOne(scope, {
      projection: { questions: 1 },
      collation: OBJECT_ID_COLLATION,
    });
    if (!survey) throw new NotFoundException('Question not found in this survey');

    const references = survey.questions.filter((ref) =>
      parseQuestionId(ref)?.equals(id),
    );
    // A concurrent reorder can normalize a legacy reference before this pull.
    const detached = await surveys.findOneAndUpdate(
      scope,
      { $pullAll: { questions: [id, ...references] } },
      {
        returnDocument: 'after',
        includeResultMetadata: false,
        collation: OBJECT_ID_COLLATION,
      },
    );
    if (!detached)
      throw new NotFoundException('Question not found in this survey');

    // Existing references can only disappear: neither normal creation nor reordering
    // may attach a previously persisted question to another survey.
    const stillReferenced = await surveys.findOne(membership, {
      projection: { _id: 1 },
      collation: OBJECT_ID_COLLATION,
    });
    if (!stillReferenced) await this.questionModel.deleteOne({ _id: id }).exec();
    return this.surveyModel.hydrate(detached);
  }

  async updateSurveyQuestionsById(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId | string,
    dto: UpdateSurveyQuestionsDto,
  ) {
    const access = await this.surveyQuestionAccessFilter(userId, surveyId);
    const survey = await this.surveyModel.collection.findOne(access);
    if (!survey) throw new NotFoundException('Survey not found');
    if (!Array.isArray(dto.questions)) throw new BadRequestException('questions must be an array');
    const ordered = dto.questions.map(normalizeQuestionId);
    const previous = (survey.questions ?? []).map(normalizeQuestionId);
    const sortedIds = (ids: Types.ObjectId[]) => ids.map((id) => id.toHexString()).sort();
    const expected = sortedIds(previous);
    if (ordered.length !== previous.length || sortedIds(ordered).some((id, i) => id !== expected[i])) {
      throw new ConflictException('Survey questions changed. Reload the survey');
    }
    const update = await this.surveyModel.collection.updateOne(
      { ...access, questions: survey.questions ?? { $exists: false } }, { $set: { questions: ordered } },
    );
    if (!update.matchedCount) throw new ConflictException('Survey questions changed. Reload the survey');
    return this.coreService.getSurveyById(access._id);
  }

  private normalizeIdToString(
    value: Types.ObjectId | string | undefined,
    fieldName: string,
  ): string {
    if (!value) {
      throw new BadRequestException(`${fieldName} is required`);
    }
    if (value instanceof Types.ObjectId) {
      return value.toString();
    }
    if (typeof value === 'string') {
      return value;
    }
    return String(value);
  }

  private ensureObjectId(
    value: Types.ObjectId | string,
    fieldName: string,
  ): Types.ObjectId {
    if (value instanceof Types.ObjectId) {
      return value;
    }
    if (typeof value === 'string' && Types.ObjectId.isValid(value)) {
      return new Types.ObjectId(value);
    }
    throw new BadRequestException(`${fieldName} is invalid`);
  }

  private resolveStatusFilter(
    status?: string,
    options?: { defaultAll?: boolean },
  ): 'Complete' | undefined {
    const defaultAll = options?.defaultAll ?? false;
    if (!status || status.trim().length === 0) {
      return defaultAll ? undefined : 'Complete';
    }
    const normalized = status.trim().toLowerCase();
    if (normalized === 'all') {
      return undefined;
    }
    if (normalized === 'complete' || normalized === 'completed') {
      return 'Complete';
    }
    throw new BadRequestException(
      "status must be one of 'Complete', 'Completed', or 'All'",
    );
  }

  private resolveLimit(limit?: number): number {
    if (typeof limit !== 'number' || Number.isNaN(limit)) {
      return 100;
    }
    return Math.max(1, Math.min(limit, 1000));
  }

  private resolveAsOf(asOf?: string): Date | undefined {
    if (!asOf) {
      return undefined;
    }
    const parsed = new Date(asOf);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('asOf must be a valid ISO8601 timestamp');
    }
    return parsed;
  }

  private toIsoString(value: any): string | null {
    if (!value) {
      return null;
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (typeof value === 'string') {
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
    }
    if (typeof value?.toString === 'function') {
      return value.toString();
    }
    return null;
  }

  private toIdString(value: any): string | null {
    if (!value) {
      return null;
    }
    if (typeof value === 'string') {
      return value;
    }
    if (typeof value?.toString === 'function') {
      return value.toString();
    }
    return null;
  }

  private sanitizeFilename(value: string): string {
    const defaultFilename = 'export.json';
    if (!value) return defaultFilename;
    const sanitized = value.replace(/[\x00-\x1F\\\/?%*:|"<>]/g, '_');
    return sanitized ? sanitized : defaultFilename;
  }

  private buildContentDisposition(filename: string): string {
    const safeFilename = filename.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const encodedFilename = encodeURIComponent(filename);
    return `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodedFilename}`;
  }

  private buildExportFilename(prefix: string, exportedAt: string, ext: string): string {
    const timestamp = this.formatTimestampForFilename(exportedAt);
    return this.sanitizeFilename(`${prefix}_${timestamp}.${ext}`);
  }

  private formatTimestampForFilename(input: string | Date): string {
    const date = input instanceof Date ? input : new Date(input);
    const pad = (value: number) => value.toString().padStart(2, '0');
    return [
      date.getUTCFullYear(),
      pad(date.getUTCMonth() + 1),
      pad(date.getUTCDate()),
      pad(date.getUTCHours()),
      pad(date.getUTCMinutes()),
      pad(date.getUTCSeconds()),
    ].join('');
  }

  private buildSurveyExportMeta(
    survey: any,
    statusFilter: string | undefined,
    asOfDate: Date | undefined,
    exportedAt: string,
  ) {
    return {
      surveyId: this.toIdString(survey?._id ?? survey?.id),
      title: survey?.title ?? '',
      description: survey?.description ?? '',
      exportedAt,
      statusFilter: statusFilter ?? 'All',
      asOf: asOfDate ? asOfDate.toISOString() : null,
    };
  }

  private buildQuestionMeta(questionDoc: any) {
    if (!questionDoc) {
      return null;
    }
    const raw =
      typeof questionDoc?.toObject === 'function'
        ? questionDoc.toObject()
        : questionDoc;
    const questionId = this.toIdString(raw?._id);
    const meta: Record<string, any> = {
      questionId,
      type: detectQuestionType(raw, raw?.type ?? 'qv'),
      question: raw?.question,
      description: raw?.description,
      options: raw?.options,
      setting: raw?.setting,
      totalCredits: raw?.totalCredits ?? raw?.setting?.totalCredits,
      scale: raw?.scale,
      minLabel: raw?.minLabel,
      maxLabel: raw?.maxLabel,
      selectionMode: raw?.selectionMode,
      displayControl: raw?.displayControl,
      required: raw?.required,
      minSelections: raw?.minSelections,
      maxSelections: raw?.maxSelections,
      randomizeOptions: raw?.randomizeOptions,
      maxApprovals: raw?.maxApprovals,
      unlimitedApprovals: raw?.unlimitedApprovals,
      controlRuleThresholds: raw?.controlRuleThresholds,
      content: raw?.content,
      newPage: raw?.newPage,
      groupId: raw?.groupId ? this.toIdString(raw?.groupId) : undefined,
    };

    Object.keys(meta).forEach((key) => {
      if (meta[key] === undefined) {
        delete meta[key];
      }
    });

    return meta;
  }

  // Note: loads all question metadata for a survey into memory; acceptable for typical survey sizes.
  private async buildQuestionMetaMap(questionIds: any[]): Promise<Map<string, any>> {
    const map = new Map<string, any>();
    const ids = Array.isArray(questionIds) ? questionIds : [];
    if (ids.length === 0) {
      return map;
    }
    const questionDocs = await this.coreService.getQuestionsByManyIds(ids as any);
    questionDocs.forEach((doc: any) => {
      const id = this.toIdString(doc?._id);
      if (!id) return;
      map.set(id, this.buildQuestionMeta(doc));
    });
    return map;
  }

  private resolveRespondentKey(row: any): string | null {
    const key = row?.respondentKey ?? row?.uuid ?? row?.uKey ?? row?.surveyResponseId;
    return this.toIdString(key);
  }

  private buildQuestionExportPayload(row: any) {
    return {
      uuid: row?.uuid ?? null,
      uKey: row?.uKey ?? null,
      sKey: row?.sKey ?? null,
      surveyResponseId: this.toIdString(row?.surveyResponseId),
      questionResponseId: this.toIdString(row?.questionResponseId),
      status: row?.status ?? null,
      startTime: this.toIsoString(row?.startTime),
      endTime: this.toIsoString(row?.endTime),
      createdTime: this.toIsoString(row?.createdTime),
      derivedAt: this.toIsoString(row?.derivedAt),
      responseContent: row?.responseContent ?? null,
    };
  }

  private decodeCursor(cursor?: string): DecodedCursor | undefined {
    if (!cursor) {
      return undefined;
    }
    try {
      const decoded = Buffer.from(cursor, 'base64').toString('utf8');
      const payload = JSON.parse(decoded);
      const timestamp = payload?.t;
      const questionResponseId = payload?.qr;
      const voteIndex = Number(payload?.vi);

      const date = new Date(timestamp);
      if (!timestamp || Number.isNaN(date.getTime())) {
        throw new Error('Invalid timestamp');
      }
      if (!Types.ObjectId.isValid(questionResponseId)) {
        throw new Error('Invalid questionResponseId');
      }
      if (!Number.isInteger(voteIndex) || voteIndex < 0) {
        throw new Error('Invalid voteIndex');
      }

      return {
        date,
        questionResponseId: new Types.ObjectId(questionResponseId),
        voteIndex,
      };
    } catch (error) {
      throw new BadRequestException('cursor is invalid');
    }
  }

  private encodeCursor(cursor: DecodedCursor): string {
    const payload = {
      t: cursor.date.toISOString(),
      qr: cursor.questionResponseId.toString(),
      vi: cursor.voteIndex,
    };
    return Buffer.from(JSON.stringify(payload)).toString('base64');
  }

  private encodeCursorFromDoc(doc: any): string {
    const dateValue =
      doc?.at instanceof Date ? doc.at : doc?.at ? new Date(doc.at) : null;
    if (!dateValue || Number.isNaN(dateValue.getTime())) {
      throw new InternalServerErrorException(
        'Unable to create pagination cursor',
      );
    }
    const questionResponseId = doc?.questionResponseId;
    if (!Types.ObjectId.isValid(questionResponseId)) {
      throw new InternalServerErrorException(
        'Cursor questionResponseId invalid',
      );
    }
    const voteIndex = typeof doc?.voteIndex === 'number' ? doc.voteIndex : 0;
    const cursor: DecodedCursor = {
      date: dateValue,
      questionResponseId:
        questionResponseId instanceof Types.ObjectId
          ? questionResponseId
          : new Types.ObjectId(String(questionResponseId)),
      voteIndex,
    };
    return this.encodeCursor(cursor);
  }

  private resolveAllowedOptionIds(questionDoc: any): string[] | undefined {
    if (!questionDoc) {
      return undefined;
    }
    const opts: any[] = Array.isArray(questionDoc?.options)
      ? questionDoc.options
      : [];
    const ids = opts
      .map((o: any) => (o && typeof o.optionId === 'string' ? o.optionId : undefined))
      .filter((x: any) => typeof x === 'string' && x.length > 0);
    return ids.length > 0 ? ids : undefined;
  }

  private buildOptionNameMap(
    questionDoc: any,
  ): Record<string, string> | undefined {
    if (!questionDoc || !Array.isArray(questionDoc?.options)) {
      return undefined;
    }
    const map: Record<string, string> = {};
    questionDoc.options.forEach((opt: any) => {
      const optionId =
        opt && typeof opt.optionId === 'string' ? opt.optionId : undefined;
      if (!optionId || optionId.length === 0) {
        return;
      }
      const optionName =
        typeof opt.optionName === 'string' && opt.optionName.length > 0
          ? opt.optionName
          : optionId;
      map[optionId] = optionName;
    });
    return Object.keys(map).length ? map : undefined;
  }

  private async buildQuestionResultsPayload(
    params: BuildQuestionResultsParams,
  ): Promise<QuestionResultPayload> {
    switch (params.questionType) {
      case 'likert':
        return this.buildLikertResults(params);
      case 'text':
        return this.buildTextResults(params);
      case 'approval':
        return this.buildApprovalResults(params);
      case 'selection':
        return this.buildSelectionResults(params);
      case 'text_block':
        return this.buildTextBlockResults(params);
      default:
        return this.buildQvResults(params);
    }
  }

  private async buildTextBlockResults(
    params: BuildQuestionResultsParams,
  ): Promise<QuestionResultPayload> {
    const { surveyIdStr, questionIdStr, statusFilter, asOfDate } = params;
    const meta = {
      surveyId: surveyIdStr ?? 'global',
      questionId: questionIdStr,
      questionType: 'text_block',
      optionTotals: [],
      grandTotal: 0,
      asOf: asOfDate ? asOfDate.toISOString() : null,
      counts: {
        responses: 0,
        votes: 0,
        statusFilter: statusFilter ?? 'All',
      },
    };

    return { meta, raw: [], nextCursor: null };
  }

  private async buildQvResults(
    params: BuildQuestionResultsParams,
  ): Promise<QuestionResultPayload> {
    const {
      surveyIdStr,
      questionIdStr,
      allowedOptionIds,
      optionNameMap,
      basePipeline,
      effectiveLimit,
      decodedCursor,
      statusFilter,
      asOfDate,
      includeRaw,
    } = params;

    const totalsPipeline: PipelineStage[] = [
      ...basePipeline,
      {
        $unwind: {
          path: '$questionResponse.responseContent.votes',
          preserveNullAndEmptyArrays: false,
        },
      },
    ];

    if (allowedOptionIds && allowedOptionIds.length > 0) {
      totalsPipeline.push({
        $match: {
          'questionResponse.responseContent.votes.optionId': {
            $in: allowedOptionIds,
          },
        },
      });
    }

    totalsPipeline.push(
      {
        $group: {
          _id: '$questionResponse.responseContent.votes.optionId',
          optionName: {
            $first: '$questionResponse.responseContent.votes.optionName',
          },
          sum: {
            $sum: '$questionResponse.responseContent.votes.votes',
          },
          voteCount: { $sum: 1 },
        },
      },
      { $sort: { optionName: 1 } },
    );

    const optionTotalsRaw = await this.surveyResponseModel
      .aggregate(totalsPipeline)
      .exec();

    const optionTotals = optionTotalsRaw.map((row: any) => {
      const optionId = row?._id ? String(row._id) : 'unknown-option';
      return {
        optionId,
        optionName: row?.optionName ?? optionNameMap?.[optionId] ?? optionId,
        sum: Number(row?.sum ?? 0),
        voteCount: Number(row?.voteCount ?? 0),
      };
    });

    const grandTotal = optionTotals.reduce(
      (acc, row) => acc + (Number.isFinite(row.sum) ? row.sum : 0),
      0,
    );

    const totalVotes = optionTotals.reduce(
      (acc, row) => acc + (Number.isFinite(row.voteCount) ? row.voteCount : 0),
      0,
    );

    const responsesCount = await this.computeResponsesCount(basePipeline);

    let rawRows: any[] = [];
    let nextCursor: string | null = null;

    if (includeRaw) {
      const rawPipeline = this.buildRawVotesPipeline(
        basePipeline,
        effectiveLimit,
        decodedCursor,
        allowedOptionIds,
      );
      const rawAggregate = await this.surveyResponseModel
        .aggregate(rawPipeline)
        .exec();

      const hasMore = rawAggregate.length > effectiveLimit;
      const rawDocs = hasMore
        ? rawAggregate.slice(0, effectiveLimit)
        : rawAggregate;

      rawRows = rawDocs.map((doc: any) => {
        const dateValue =
          doc?.at instanceof Date ? doc.at : doc?.at ? new Date(doc.at) : null;
        const normalizedVote = Number(doc?.vote ?? 0);
        return {
          respondentId: doc?.respondentId
            ? String(doc.respondentId)
            : 'unknown',
          responseId: doc?.responseId ? String(doc.responseId) : '',
          optionId: doc?.optionId ? String(doc.optionId) : '',
          vote: Number.isFinite(normalizedVote) ? normalizedVote : 0,
          at: dateValue ? dateValue.toISOString() : null,
        };
      });

      if (hasMore && rawAggregate[effectiveLimit]) {
        nextCursor = this.encodeCursorFromDoc(rawAggregate[effectiveLimit]);
      }
    }

    const meta = {
      surveyId: surveyIdStr ?? 'global',
      questionId: questionIdStr,
      questionType: 'qv',
      optionTotals: optionTotals.map(({ optionId, optionName, sum }) => ({
        optionId,
        optionName,
        sum,
      })),
      grandTotal,
      asOf: asOfDate ? asOfDate.toISOString() : null,
      counts: {
        responses: responsesCount,
        votes: totalVotes,
        statusFilter: statusFilter ?? 'All',
      },
    };

    return {
      meta,
      raw: rawRows,
      nextCursor,
    };
  }

  private async buildLikertResults(
    params: BuildQuestionResultsParams,
  ): Promise<QuestionResultPayload> {
    const {
      surveyIdStr,
      questionIdStr,
      basePipeline,
      effectiveLimit,
      decodedCursor,
      statusFilter,
      asOfDate,
      includeRaw,
    } = params;

    const totalsPipeline: PipelineStage[] = [
      ...basePipeline,
      {
        $group: {
          _id: '$questionResponse.responseContent.selection',
          optionName: {
            $first: '$questionResponse.responseContent.optionName',
          },
          sum: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ];

    const optionTotalsRaw = await this.surveyResponseModel
      .aggregate(totalsPipeline)
      .exec();

    const optionTotals = optionTotalsRaw.map((row: any) => {
      const optionId = row?._id ? String(row._id) : 'unknown';
      return {
        optionId,
        optionName: row?.optionName ?? optionId,
        sum: Number(row?.sum ?? 0),
      };
    });

    const grandTotal = optionTotals.reduce(
      (acc, row) => acc + (Number.isFinite(row.sum) ? row.sum : 0),
      0,
    );

    const responsesCount = await this.computeResponsesCount(basePipeline);

    let rawRows: any[] = [];
    let nextCursor: string | null = null;

    if (includeRaw) {
      const rawPipeline = this.buildRawResponsePipeline(
        basePipeline,
        effectiveLimit,
        decodedCursor,
        {
          optionId: '$questionResponse.responseContent.selection',
          optionName: '$questionResponse.responseContent.optionName',
          selection: '$questionResponse.responseContent.selection',
          vote: { $literal: 1 },
        },
      );
      const rawAggregate = await this.surveyResponseModel
        .aggregate(rawPipeline)
        .exec();
      const hasMore = rawAggregate.length > effectiveLimit;
      const rawDocs = hasMore
        ? rawAggregate.slice(0, effectiveLimit)
        : rawAggregate;

      rawRows = rawDocs.map((doc: any) => {
        const dateValue =
          doc?.at instanceof Date ? doc.at : doc?.at ? new Date(doc.at) : null;
        return {
          respondentId: doc?.respondentId
            ? String(doc.respondentId)
            : 'unknown',
          responseId: doc?.responseId ? String(doc.responseId) : '',
          optionId: doc?.optionId ? String(doc.optionId) : '',
          selection: doc?.selection ? String(doc.selection) : '',
          optionName: doc?.optionName
            ? String(doc.optionName)
            : doc?.selection ?? '',
          vote: doc?.vote ?? 1,
          at: dateValue ? dateValue.toISOString() : null,
        };
      });

      if (hasMore && rawAggregate[effectiveLimit]) {
        nextCursor = this.encodeCursorFromDoc(rawAggregate[effectiveLimit]);
      }
    }

    const meta = {
      surveyId: surveyIdStr ?? 'global',
      questionId: questionIdStr,
      questionType: 'likert',
      optionTotals,
      grandTotal,
      asOf: asOfDate ? asOfDate.toISOString() : null,
      counts: {
        responses: responsesCount,
        votes: grandTotal,
        statusFilter: statusFilter ?? 'All',
      },
    };

    return { meta, raw: rawRows, nextCursor };
  }

  private async buildApprovalResults(
    params: BuildQuestionResultsParams,
  ): Promise<QuestionResultPayload> {
    const {
      surveyIdStr,
      questionIdStr,
      allowedOptionIds,
      optionNameMap,
      basePipeline,
      effectiveLimit,
      decodedCursor,
      statusFilter,
      asOfDate,
      includeRaw,
    } = params;

    const totalsPipeline: PipelineStage[] = [
      ...basePipeline,
      {
        $unwind: {
          path: '$questionResponse.responseContent.approvals',
          preserveNullAndEmptyArrays: false,
        },
      },
    ];

    if (allowedOptionIds && allowedOptionIds.length > 0) {
      totalsPipeline.push({
        $match: {
          'questionResponse.responseContent.approvals': {
            $in: allowedOptionIds,
          },
        },
      });
    }

    totalsPipeline.push(
      {
        $group: {
          _id: '$questionResponse.responseContent.approvals',
          sum: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    );

    const optionTotalsRaw = await this.surveyResponseModel
      .aggregate(totalsPipeline)
      .exec();

    const optionTotals = optionTotalsRaw.map((row: any) => {
      const optionId = row?._id ? String(row._id) : 'unknown';
      return {
        optionId,
        optionName: optionNameMap?.[optionId] ?? optionId,
        sum: Number(row?.sum ?? 0),
      };
    });

    const grandTotal = optionTotals.reduce(
      (acc, row) => acc + (Number.isFinite(row.sum) ? row.sum : 0),
      0,
    );

    const responsesCount = await this.computeResponsesCount(basePipeline);

    let rawRows: any[] = [];
    let nextCursor: string | null = null;

    if (includeRaw) {
      const rawPipeline = this.buildRawApprovalPipeline(
        basePipeline,
        effectiveLimit,
        decodedCursor,
        allowedOptionIds,
      );
      const rawAggregate = await this.surveyResponseModel
        .aggregate(rawPipeline)
        .exec();
      const hasMore = rawAggregate.length > effectiveLimit;
      const rawDocs = hasMore
        ? rawAggregate.slice(0, effectiveLimit)
        : rawAggregate;

      rawRows = rawDocs.map((doc: any) => {
        const optionId = doc?.optionId ? String(doc.optionId) : '';
        const dateValue =
          doc?.at instanceof Date ? doc.at : doc?.at ? new Date(doc.at) : null;
        return {
          respondentId: doc?.respondentId
            ? String(doc.respondentId)
            : 'unknown',
          responseId: doc?.responseId ? String(doc.responseId) : '',
          optionId,
          optionName: optionNameMap?.[optionId] ?? optionId,
          vote: 1,
          at: dateValue ? dateValue.toISOString() : null,
        };
      });

      if (hasMore && rawAggregate[effectiveLimit]) {
        nextCursor = this.encodeCursorFromDoc(rawAggregate[effectiveLimit]);
      }
    }

    const meta = {
      surveyId: surveyIdStr ?? 'global',
      questionId: questionIdStr,
      questionType: 'approval',
      optionTotals,
      grandTotal,
      asOf: asOfDate ? asOfDate.toISOString() : null,
      counts: {
        responses: responsesCount,
        votes: grandTotal,
        statusFilter: statusFilter ?? 'All',
      },
    };

    return { meta, raw: rawRows, nextCursor };
  }

  private async buildSelectionResults(
    params: BuildQuestionResultsParams,
  ): Promise<QuestionResultPayload> {
    const {
      surveyIdStr,
      questionIdStr,
      allowedOptionIds,
      optionNameMap,
      basePipeline,
      effectiveLimit,
      decodedCursor,
      statusFilter,
      asOfDate,
      includeRaw,
    } = params;

    const totalsPipeline: PipelineStage[] = [
      ...basePipeline,
      {
        $unwind: {
          path: '$questionResponse.responseContent.selectedOptionIds',
          preserveNullAndEmptyArrays: false,
        },
      },
    ];

    if (allowedOptionIds && allowedOptionIds.length > 0) {
      totalsPipeline.push({
        $match: {
          'questionResponse.responseContent.selectedOptionIds': {
            $in: allowedOptionIds,
          },
        },
      });
    }

    totalsPipeline.push(
      {
        $group: {
          _id: '$questionResponse.responseContent.selectedOptionIds',
          sum: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    );

    const optionTotalsRaw = await this.surveyResponseModel
      .aggregate(totalsPipeline)
      .exec();

    const optionTotals = optionTotalsRaw.map((row: any) => {
      const optionId = row?._id ? String(row._id) : 'unknown';
      return {
        optionId,
        optionName: optionNameMap?.[optionId] ?? optionId,
        sum: Number(row?.sum ?? 0),
      };
    });

    const grandTotal = optionTotals.reduce(
      (acc, row) => acc + (Number.isFinite(row.sum) ? row.sum : 0),
      0,
    );

    const responsesCount = await this.computeResponsesCount(basePipeline);

    let rawRows: any[] = [];
    let nextCursor: string | null = null;

    if (includeRaw) {
      const rawPipeline = this.buildRawSelectionPipeline(
        basePipeline,
        effectiveLimit,
        decodedCursor,
        allowedOptionIds,
      );
      const rawAggregate = await this.surveyResponseModel
        .aggregate(rawPipeline)
        .exec();
      const hasMore = rawAggregate.length > effectiveLimit;
      const rawDocs = hasMore
        ? rawAggregate.slice(0, effectiveLimit)
        : rawAggregate;

      rawRows = rawDocs.map((doc: any) => {
        const optionId = doc?.optionId ? String(doc.optionId) : '';
        const dateValue =
          doc?.at instanceof Date ? doc.at : doc?.at ? new Date(doc.at) : null;
        return {
          respondentId: doc?.respondentId
            ? String(doc.respondentId)
            : 'unknown',
          responseId: doc?.responseId ? String(doc.responseId) : '',
          optionId,
          optionName: optionNameMap?.[optionId] ?? optionId,
          vote: 1,
          at: dateValue ? dateValue.toISOString() : null,
        };
      });

      if (hasMore && rawAggregate[effectiveLimit]) {
        nextCursor = this.encodeCursorFromDoc(rawAggregate[effectiveLimit]);
      }
    }

    const meta = {
      surveyId: surveyIdStr ?? 'global',
      questionId: questionIdStr,
      questionType: 'selection',
      optionTotals,
      grandTotal,
      asOf: asOfDate ? asOfDate.toISOString() : null,
      counts: {
        responses: responsesCount,
        votes: grandTotal,
        statusFilter: statusFilter ?? 'All',
      },
    };

    return { meta, raw: rawRows, nextCursor };
  }

  private async buildTextResults(
    params: BuildQuestionResultsParams,
  ): Promise<QuestionResultPayload> {
    const {
      surveyIdStr,
      questionIdStr,
      basePipeline,
      effectiveLimit,
      decodedCursor,
      statusFilter,
      asOfDate,
      includeRaw,
    } = params;

    const responsesCount = await this.computeResponsesCount(basePipeline);

    let rawRows: any[] = [];
    let nextCursor: string | null = null;

    if (includeRaw) {
      const rawPipeline = this.buildRawResponsePipeline(
        basePipeline,
        effectiveLimit,
        decodedCursor,
        {
          text: '$questionResponse.responseContent.text',
        },
      );
      const rawAggregate = await this.surveyResponseModel
        .aggregate(rawPipeline)
        .exec();
      const hasMore = rawAggregate.length > effectiveLimit;
      const rawDocs = hasMore
        ? rawAggregate.slice(0, effectiveLimit)
        : rawAggregate;

      rawRows = rawDocs
        .filter((doc: any) => typeof doc?.text === 'string' && doc.text.length > 0)
        .map((doc: any) => {
          const dateValue =
            doc?.at instanceof Date ? doc.at : doc?.at ? new Date(doc.at) : null;
          return {
            respondentId: doc?.respondentId
              ? String(doc.respondentId)
              : 'unknown',
            responseId: doc?.responseId ? String(doc.responseId) : '',
            text: String(doc.text),
            at: dateValue ? dateValue.toISOString() : null,
          };
        });

      if (hasMore && rawAggregate[effectiveLimit]) {
        nextCursor = this.encodeCursorFromDoc(rawAggregate[effectiveLimit]);
      }
    }

    const meta = {
      surveyId: surveyIdStr ?? 'global',
      questionId: questionIdStr,
      questionType: 'text',
      optionTotals: [],
      grandTotal: 0,
      asOf: asOfDate ? asOfDate.toISOString() : null,
      counts: {
        responses: responsesCount,
        votes: 0,
        statusFilter: statusFilter ?? 'All',
      },
    };

    return { meta, raw: rawRows, nextCursor };
  }

  private async computeResponsesCount(basePipeline: PipelineStage[]) {
    const responsesCountResult = await this.surveyResponseModel
      .aggregate([
        ...basePipeline,
        { $group: { _id: '$_id' } },
        { $count: 'count' },
      ])
      .exec();
    return responsesCountResult?.[0]?.count ?? 0;
  }

  private buildRawResponsePipeline(
    basePipeline: PipelineStage[],
    limit: number,
    cursor?: DecodedCursor,
    projection?: Record<string, any>,
  ): PipelineStage[] {
    const pipeline: PipelineStage[] = [
      ...basePipeline,
      {
        $addFields: {
          respondentId: { $ifNull: ['$uuid', '$uKey'] },
          responseIdStr: { $toString: '$_id' },
          qrId: '$questionResponse._id',
          at: '$derivedAt',
        },
      },
    ];

    if (cursor) {
      pipeline.push({
        $match: {
          $expr: {
            $or: [
              { $lt: ['$at', cursor.date] },
              {
                $and: [
                  { $eq: ['$at', cursor.date] },
                  { $lt: ['$questionResponse._id', cursor.questionResponseId] },
                ],
              },
            ],
          },
        },
      });
    }

    pipeline.push({
      $project: {
        respondentId: '$respondentId',
        responseId: '$responseIdStr',
        questionResponseId: '$qrId',
        at: '$at',
        voteIndex: { $literal: 0 },
        ...(projection ?? {}),
      },
    });

    pipeline.push({
      $sort: {
        at: -1,
        questionResponseId: -1,
      },
    });

    pipeline.push({ $limit: limit + 1 });

    return pipeline;
  }

  private buildResultsBasePipeline(params: {
    surveyIdStr?: string;
    questionIdStr: string;
    questionObjectId: Types.ObjectId;
    statusFilter?: string;
    asOfDate?: Date;
    sKey?: string;
  }): PipelineStage[] {
    const {
      surveyIdStr,
      questionIdStr,
      questionObjectId,
      statusFilter,
      asOfDate,
      sKey,
    } = params;

    const derivedAtExpression = this.buildDerivedAtExpression();

    const matchStage: Record<string, any> = {};
    if (surveyIdStr) {
      matchStage.$expr = {
        $or: [
          { $eq: ['$surveyId', surveyIdStr] },
          { $eq: [{ $toString: '$surveyId' }, surveyIdStr] },
        ],
      };
    }

    if (statusFilter) {
      matchStage.status = statusFilter;
    }

    if (sKey) {
      matchStage.sKey = sKey;
    }

    const pipeline: PipelineStage[] = [];

    if (Object.keys(matchStage).length > 0) {
      pipeline.push({ $match: matchStage });
    }

    pipeline.push(
      {
        $lookup: {
          from: 'QuestionResponses',
          let: { responseIds: { $ifNull: ['$questionResponses', []] } },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $in: ['$_id', '$$responseIds'] },
                    {
                      $or: [
                        { $eq: ['$questionId', questionObjectId] },
                        {
                          $eq: [
                            { $toString: '$questionId' },
                            questionIdStr,
                          ],
                        },
                      ],
                    },
                  ],
                },
              },
            },
          ],
          as: 'questionResponseDocs',
        },
      },
      { $unwind: '$questionResponseDocs' },
      {
        $project: {
          _id: 1,
          uuid: 1,
          uKey: 1,
          startTime: 1,
          endTime: 1,
          questionResponse: '$questionResponseDocs',
        },
      },
    );

    pipeline.push({
      $addFields: {
        derivedAt: derivedAtExpression,
      },
    });

    if (asOfDate) {
      pipeline.push({
        $match: {
          derivedAt: { $lte: asOfDate },
        },
      });
    }

    return pipeline;
  }

  private buildExportBasePipeline(params: {
    surveyIdStr: string;
    questionIdStr?: string;
    questionObjectId?: Types.ObjectId;
    statusFilter?: string;
    asOfDate?: Date;
  }): PipelineStage[] {
    const {
      surveyIdStr,
      questionIdStr,
      questionObjectId,
      statusFilter,
      asOfDate,
    } = params;

    const derivedAtExpression = this.buildDerivedAtExpression();

    const matchStage: Record<string, any> = {};
    if (surveyIdStr) {
      matchStage.$expr = {
        $or: [
          { $eq: ['$surveyId', surveyIdStr] },
          { $eq: [{ $toString: '$surveyId' }, surveyIdStr] },
        ],
      };
    }

    if (statusFilter) {
      matchStage.status = statusFilter;
    }

    const pipeline: PipelineStage[] = [];

    if (Object.keys(matchStage).length > 0) {
      pipeline.push({ $match: matchStage });
    }

    const questionMatch: any[] = [
      { $in: ['$_id', '$$responseIds'] },
    ];

    if (questionIdStr && questionObjectId) {
      questionMatch.push({
        $or: [
          { $eq: ['$questionId', questionObjectId] },
          { $eq: [{ $toString: '$questionId' }, questionIdStr] },
        ],
      });
    }

    pipeline.push(
      {
        $lookup: {
          from: 'QuestionResponses',
          let: { responseIds: { $ifNull: ['$questionResponses', []] } },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: questionMatch,
                },
              },
            },
          ],
          as: 'questionResponseDocs',
        },
      },
      { $unwind: '$questionResponseDocs' },
      {
        $project: {
          _id: 1,
          uuid: 1,
          uKey: 1,
          sKey: 1,
          status: 1,
          startTime: 1,
          endTime: 1,
          qvNavigator: 1,
          questionResponse: '$questionResponseDocs',
        },
      },
    );

    pipeline.push({
      $addFields: {
        derivedAt: derivedAtExpression,
        respondentKey: {
          $ifNull: ['$uuid', { $ifNull: ['$uKey', { $toString: '$_id' }] }],
        },
        surveyResponseIdStr: { $toString: '$_id' },
        questionResponseId: '$questionResponse._id',
        questionId: '$questionResponse.questionId',
        createdTime: '$questionResponse.createdTime',
        responseContent: '$questionResponse.responseContent',
      },
    });

    if (asOfDate) {
      pipeline.push({
        $match: {
          derivedAt: { $lte: asOfDate },
        },
      });
    }

    pipeline.push({
      $project: {
        _id: 0,
        uuid: 1,
        uKey: 1,
        sKey: 1,
        status: 1,
        startTime: 1,
        endTime: 1,
        qvNavigator: 1,
        respondentKey: 1,
        surveyResponseId: '$surveyResponseIdStr',
        questionResponseId: 1,
        questionId: 1,
        createdTime: 1,
        derivedAt: 1,
        responseContent: 1,
      },
    });

    return pipeline;
  }

  private buildDerivedAtExpression() {
    return {
      $let: {
        vars: {
          qrCreated: {
            $cond: [
              {
                $eq: [
                  { $type: '$questionResponse.createdTime' },
                  'date',
                ],
              },
              '$questionResponse.createdTime',
              {
                $cond: [
                  {
                    $eq: [
                      { $type: '$questionResponse.createdTime' },
                      'string',
                    ],
                  },
                  {
                    $toDate: '$questionResponse.createdTime',
                  },
                  null,
                ],
              },
            ],
          },
        },
        in: {
          $ifNull: [
            '$$qrCreated',
            {
              $ifNull: [
                '$endTime',
                {
                  $ifNull: ['$startTime', { $toDate: '$_id' }],
                },
              ],
            },
          ],
        },
      },
    };
  }

  private buildRawApprovalPipeline(
    basePipeline: PipelineStage[],
    limit: number,
    cursor?: DecodedCursor,
    allowedOptionIds?: string[],
  ): PipelineStage[] {
    const pipeline: PipelineStage[] = [
      ...basePipeline,
      {
        $addFields: {
          respondentId: { $ifNull: ['$uuid', '$uKey'] },
          responseIdStr: { $toString: '$_id' },
        },
      },
      {
        $unwind: {
          path: '$questionResponse.responseContent.approvals',
          includeArrayIndex: 'voteIndex',
        },
      },
    ];

    if (allowedOptionIds && allowedOptionIds.length > 0) {
      pipeline.push({
        $match: {
          'questionResponse.responseContent.approvals': {
            $in: allowedOptionIds,
          },
        },
      });
    }

    pipeline.push({
      $addFields: {
        at: '$derivedAt',
      },
    });

    if (cursor) {
      pipeline.push({
        $match: {
          $expr: {
            $or: [
              { $lt: ['$at', cursor.date] },
              {
                $and: [
                  { $eq: ['$at', cursor.date] },
                  { $lt: ['$questionResponse._id', cursor.questionResponseId] },
                ],
              },
              {
                $and: [
                  { $eq: ['$at', cursor.date] },
                  { $eq: ['$questionResponse._id', cursor.questionResponseId] },
                  { $lt: ['$voteIndex', cursor.voteIndex] },
                ],
              },
            ],
          },
        },
      });
    }

    pipeline.push({
      $project: {
        respondentId: '$respondentId',
        responseId: '$responseIdStr',
        optionId: '$questionResponse.responseContent.approvals',
        questionResponseId: '$questionResponse._id',
        voteIndex: '$voteIndex',
        at: '$at',
      },
    });

    pipeline.push({
      $sort: {
        at: -1,
        questionResponseId: -1,
        voteIndex: -1,
      },
    });

    pipeline.push({ $limit: limit + 1 });

    return pipeline;
  }

  private buildRawSelectionPipeline(
    basePipeline: PipelineStage[],
    limit: number,
    cursor?: DecodedCursor,
    allowedOptionIds?: string[],
  ): PipelineStage[] {
    const pipeline: PipelineStage[] = [
      ...basePipeline,
      {
        $addFields: {
          respondentId: { $ifNull: ['$uuid', '$uKey'] },
          responseIdStr: { $toString: '$_id' },
        },
      },
      {
        $unwind: {
          path: '$questionResponse.responseContent.selectedOptionIds',
          includeArrayIndex: 'voteIndex',
        },
      },
    ];

    if (allowedOptionIds && allowedOptionIds.length > 0) {
      pipeline.push({
        $match: {
          'questionResponse.responseContent.selectedOptionIds': {
            $in: allowedOptionIds,
          },
        },
      });
    }

    pipeline.push({
      $addFields: {
        at: '$derivedAt',
      },
    });

    if (cursor) {
      pipeline.push({
        $match: {
          $expr: {
            $or: [
              { $lt: ['$at', cursor.date] },
              {
                $and: [
                  { $eq: ['$at', cursor.date] },
                  { $lt: ['$questionResponse._id', cursor.questionResponseId] },
                ],
              },
              {
                $and: [
                  { $eq: ['$at', cursor.date] },
                  { $eq: ['$questionResponse._id', cursor.questionResponseId] },
                  { $lt: ['$voteIndex', cursor.voteIndex] },
                ],
              },
            ],
          },
        },
      });
    }

    pipeline.push({
      $project: {
        respondentId: '$respondentId',
        responseId: '$responseIdStr',
        optionId: '$questionResponse.responseContent.selectedOptionIds',
        questionResponseId: '$questionResponse._id',
        voteIndex: '$voteIndex',
        at: '$at',
      },
    });

    pipeline.push({
      $sort: {
        at: -1,
        questionResponseId: -1,
        voteIndex: -1,
      },
    });

    pipeline.push({ $limit: limit + 1 });

    return pipeline;
  }

  private buildRawVotesPipeline(
    basePipeline: PipelineStage[],
    limit: number,
    cursor?: DecodedCursor,
    allowedOptionIds?: string[],
  ): PipelineStage[] {
    const pipeline: PipelineStage[] = [
      ...basePipeline,
      {
        $addFields: {
          respondentId: { $ifNull: ['$uuid', '$uKey'] },
          responseIdStr: { $toString: '$_id' },
        },
      },
      {
        $unwind: {
          path: '$questionResponse.responseContent.votes',
          includeArrayIndex: 'voteIndex',
        },
      },
    ];

    if (allowedOptionIds && allowedOptionIds.length > 0) {
      pipeline.push({
        $match: {
          'questionResponse.responseContent.votes.optionId': {
            $in: allowedOptionIds,
          },
        },
      });
    }

    pipeline.push(
      {
        $addFields: {
          at: '$derivedAt',
        },
      },
    );

    if (cursor) {
      pipeline.push({
        $match: {
          $expr: {
            $or: [
              { $lt: ['$at', cursor.date] },
              {
                $and: [
                  { $eq: ['$at', cursor.date] },
                  { $lt: ['$questionResponse._id', cursor.questionResponseId] },
                ],
              },
              {
                $and: [
                  { $eq: ['$at', cursor.date] },
                  { $eq: ['$questionResponse._id', cursor.questionResponseId] },
                  { $lt: ['$voteIndex', cursor.voteIndex] },
                ],
              },
            ],
          },
        },
      });
    }

    pipeline.push({
      $project: {
        respondentId: '$respondentId',
        responseId: '$responseIdStr',
        optionId: '$questionResponse.responseContent.votes.optionId',
        vote: '$questionResponse.responseContent.votes.votes',
        at: '$at',
        questionResponseId: '$questionResponse._id',
        voteIndex: '$voteIndex',
      },
    });

    pipeline.push({
      $sort: {
        at: -1,
        questionResponseId: -1,
        voteIndex: -1,
      },
    });

    pipeline.push({ $limit: limit + 1 });

    return pipeline;
  }

  private isApprovalQuestionDoc(question: any): boolean {
    if (!question) {
      return false;
    }
    const typeSource =
      typeof question?.type === 'string'
        ? question.type
        : question?.setting?.questionType;
    return (
      typeof typeSource === 'string' &&
      typeSource.toLowerCase() === 'approval'
    );
  }

  private randomizeApprovalOptions(question: any) {
    try {
      const shouldRandomize =
        question?.randomizeOptions === undefined
          ? true
          : Boolean(question.randomizeOptions);
      if (!shouldRandomize) {
        return question;
      }
      const originalOptions = Array.isArray(question?.options)
        ? question.options
        : [];
      if (originalOptions.length <= 1) {
        return question;
      }
      const shuffled = [...originalOptions];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      const clone =
        typeof question?.toObject === 'function'
          ? question.toObject()
          : JSON.parse(JSON.stringify(question));
      clone.options = shuffled;
      return clone;
    } catch (error) {
      return question;
    }
  }

  private getQuestionModelForType(questionType?: string): Model<any> {
    switch (questionType) {
      case 'approval':
        return this.approvalQuestionModel;
      case 'selection':
        return this.selectionQuestionModel;
      case 'likert':
        return this.likertQuestionModel;
      case 'text':
        return this.textInputQuestionModel;
      case 'text_block':
        return this.textBlockQuestionModel;
      case 'qv':
        return this.qvQuestionModel;
      default:
        throw new BadRequestException(
          `Unsupported question type for clone: ${questionType ?? 'unknown'}`,
        );
    }
  }

  private async createDocumentWithSession(
    model: Model<any>,
    payload: any,
    session: ClientSession,
  ) {
    const created = await model.create([payload], { session });
    if (Array.isArray(created)) {
      return created[0];
    }
    return created;
  }

  private async createDocumentWithoutSession(model: Model<any>, payload: any) {
    const created = await model.create(payload);
    if (Array.isArray(created)) {
      return created[0];
    }
    return created;
  }

  private async cloneQuestionsForSurvey(
    sourceQuestionIds: Types.ObjectId[],
    sourceQuestionsById: Map<string, any>,
    session?: ClientSession,
    onQuestionCloned?: (questionId: Types.ObjectId) => void,
  ) {
    const clonedQuestionIds: Types.ObjectId[] = [];
    // Keep clone writes sequential to preserve strict source order mapping
    // and avoid large concurrent write bursts inside a single transaction.
    for (const sourceQuestionId of sourceQuestionIds) {
      const sourceQuestion = sourceQuestionsById.get(sourceQuestionId.toString());
      if (!sourceQuestion) {
        throw new NotFoundException(
          `Question not found during clone: ${sourceQuestionId.toString()}`,
        );
      }

      const questionType = detectQuestionType(sourceQuestion);
      if (!questionType) {
        throw new BadRequestException(
          `Unable to determine question type for question ${sourceQuestionId.toString()} during clone`,
        );
      }
      const questionModel = this.getQuestionModelForType(questionType);
      const clonePayload = this.buildClonedQuestionPayload(
        sourceQuestion,
        questionType,
      );
      const clonedQuestion = session
        ? await this.createDocumentWithSession(questionModel, clonePayload, session)
        : await this.createDocumentWithoutSession(questionModel, clonePayload);
      const clonedQuestionId = this.ensureObjectId(
        clonedQuestion?._id,
        'clonedQuestionId',
      );
      clonedQuestionIds.push(clonedQuestionId);
      if (onQuestionCloned) {
        onQuestionCloned(clonedQuestionId);
      }
    }
    return clonedQuestionIds;
  }

  private buildClonedSurveyPayload(
    sourceSurvey: any,
    userObjectId: Types.ObjectId,
    clonedQuestionIds: Types.ObjectId[],
    options: {
      forceRequesterCollaborator?: boolean;
      titleSuffix?: string;
    } = {},
  ) {
    const normalizedCollaborators = this.normalizeCollaboratorIds(
      sourceSurvey.collaborators,
      false,
    );
    const collaborators = options.forceRequesterCollaborator
      ? [userObjectId]
      : normalizedCollaborators.length > 0
        ? normalizedCollaborators
        : [userObjectId];
    const titleSuffix = options.titleSuffix || 'Cloned';
    return {
      title: `${sourceSurvey.title} (${titleSuffix})`,
      description: sourceSurvey.description,
      tags: Array.isArray(sourceSurvey.tags) ? [...sourceSurvey.tags] : [],
      settings: this.deepCloneData(sourceSurvey.settings),
      collaborators,
      questions: clonedQuestionIds,
    };
  }

  private async cloneSurveyWithoutTransaction(
    sourceSurvey: any,
    userObjectId: Types.ObjectId,
    sourceQuestionIds: Types.ObjectId[],
    sourceQuestionsById: Map<string, any>,
    options: {
      forceRequesterCollaborator?: boolean;
      titleSuffix?: string;
    } = {},
  ) {
    const clonedQuestionIds: Types.ObjectId[] = [];
    let clonedSurveyId: Types.ObjectId | null = null;
    try {
      const createdQuestionIds = await this.cloneQuestionsForSurvey(
        sourceQuestionIds,
        sourceQuestionsById,
        undefined,
        (questionId) => clonedQuestionIds.push(questionId),
      );
      const clonedSurveyPayload = this.buildClonedSurveyPayload(
        sourceSurvey,
        userObjectId,
        createdQuestionIds,
        options,
      );
      const clonedSurvey = await this.createDocumentWithoutSession(
        this.surveyModel,
        clonedSurveyPayload,
      );
      clonedSurveyId = this.ensureObjectId(clonedSurvey?._id, 'clonedSurveyId');
      return clonedSurveyId;
    } catch (error) {
      if (clonedSurveyId) {
        await this.surveyModel.findByIdAndDelete(clonedSurveyId).exec();
      }
      if (clonedQuestionIds.length > 0) {
        await this.questionModel.deleteMany({ _id: { $in: clonedQuestionIds } }).exec();
      }
      throw error;
    }
  }

  private isTransactionUnsupportedError(error: any): boolean {
    const message = (error?.message || '').toString().toLowerCase();
    if (error?.code === 20) {
      return true;
    }
    return (
      message.includes('transaction numbers are only allowed on a replica set member or mongos') ||
      (message.includes('transaction') && message.includes('replica set')) ||
      message.includes('transaction is not supported')
    );
  }

  private buildClonedQuestionPayload(sourceQuestion: any, questionType?: string) {
    const payload = this.deepCloneData(
      typeof sourceQuestion?.toObject === 'function'
        ? sourceQuestion.toObject()
        : sourceQuestion,
    );

    if (!payload || typeof payload !== 'object') {
      throw new BadRequestException('Invalid source question for cloning');
    }

    delete payload._id;
    delete payload.id;
    delete payload.__v;
    delete payload.createdAt;
    delete payload.updatedAt;
    delete payload.responses;

    if (!payload.type && questionType) {
      payload.type = questionType;
    }

    return payload;
  }

  private deepCloneData<T>(value: T): T {
    if (value === undefined || value === null) {
      return value;
    }
    return JSON.parse(JSON.stringify(value));
  }

  private isUserCollaborator(
    collaborators: any,
    userIdStr: string,
    userObjectId: Types.ObjectId | null,
  ): boolean {
    if (!userIdStr) {
      return false;
    }
    const collabList = Array.isArray(collaborators) ? collaborators : [];
    return collabList.some((collaborator) =>
      this.matchesCollaborator(collaborator, userIdStr, userObjectId),
    );
  }

  private matchesCollaborator(
    collaborator: any,
    userIdStr: string,
    userObjectId: Types.ObjectId | null,
  ): boolean {
    if (!collaborator) {
      return false;
    }
    if (typeof collaborator === 'string') {
      return collaborator === userIdStr;
    }
    if (collaborator instanceof Types.ObjectId) {
      return userObjectId
        ? collaborator.equals(userObjectId)
        : collaborator.toString() === userIdStr;
    }
    if (collaborator?._id) {
      try {
        if (Types.ObjectId.isValid(collaborator._id)) {
          const collabId = new Types.ObjectId(collaborator._id);
          return userObjectId
            ? collabId.equals(userObjectId)
            : collabId.toString() === userIdStr;
        }
        return collaborator._id === userIdStr;
      } catch (error) {
        return false;
      }
    }
    if (collaborator?.$oid) {
      return collaborator.$oid === userIdStr;
    }
    return false;
  }

  private normalizeCollaboratorIds(
    collaborators: any,
    throwOnInvalid: boolean,
  ): Types.ObjectId[] {
    const rawList = Array.isArray(collaborators) ? collaborators : [];
    const seen = new Set<string>();
    const normalized: Types.ObjectId[] = [];

    for (const entry of rawList) {
      let objId: Types.ObjectId | null = null;
      if (entry instanceof Types.ObjectId) {
        objId = entry;
      } else if (typeof entry === 'string' && Types.ObjectId.isValid(entry)) {
        objId = new Types.ObjectId(entry);
      } else if (entry && typeof entry === 'object') {
        if (
          typeof (entry as any)._id === 'string' &&
          Types.ObjectId.isValid((entry as any)._id)
        ) {
          objId = new Types.ObjectId((entry as any)._id);
        } else if (
          typeof (entry as any).$oid === 'string' &&
          Types.ObjectId.isValid((entry as any).$oid)
        ) {
          objId = new Types.ObjectId((entry as any).$oid);
        }
      }

      if (!objId) {
        if (throwOnInvalid) {
          throw new BadRequestException(
            'collaborators must contain valid user ids',
          );
        }
        continue;
      }

      const key = objId.toString();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      normalized.push(objId);
    }

    return normalized;
  }

  private ensureSelfIncluded(
    collaborators: Types.ObjectId[],
    selfId: Types.ObjectId,
  ): Types.ObjectId[] {
    const ids = [...collaborators];
    const selfKey = selfId.toString();
    const hasSelf = ids.some((id) => id.toString() === selfKey);
    if (!hasSelf) {
      ids.push(selfId);
    }
    return ids;
  }

  private async assertUsersExist(userIds: Types.ObjectId[]) {
    const users = await this.usersService.findUsersByIds(userIds);
    const foundIds = new Set((users || []).map((u: any) => u?._id?.toString?.()));
    const missing = userIds
      .map((id) => id.toString())
      .filter((id) => !foundIds.has(id));
    if (missing.length > 0) {
      throw new BadRequestException(
        `One or more collaborator ids do not match an existing user: ${missing.join(
          ', ',
        )}`,
      );
    }
  }

  private async buildCollaboratorPayload(
    collaboratorIds: Types.ObjectId[],
    selfId?: Types.ObjectId,
  ) {
    const users = await this.usersService.findUsersByIds(collaboratorIds);
    const emailById = new Map<string, string>();
    (users || []).forEach((u: any) => {
      const key = u?._id?.toString?.();
      if (key) {
        emailById.set(key, u.email);
      }
    });

    return collaboratorIds.map((id) => {
      const idStr = id.toString();
      return {
        userId: idStr,
        email: emailById.get(idStr) || '',
        isSelf: selfId ? idStr === selfId.toString() : false,
      };
    });
  }

  async removeSurveyById(
    userId: Types.ObjectId,
    surveyId: Types.ObjectId,
  ): Promise<Survey | undefined> {
    const userInfo = await this.coreService.getUserById(userId);
    const survey = await this.coreService.getSurveyById(surveyId);
    this.coreLogicService.validateSurveyOwnership(userInfo, survey);

    const collaborators = survey.collaborators;

    await Promise.all(
      collaborators.map(async (uid) => {
        const currUserSurveys = (await this.usersService.findUserById(uid))
          .surveys;
        const updateUserDto = plainToClass(UpdateUserDto, {
          surveys: currUserSurveys.filter((n) => {
            return n != surveyId;
          }),
        });
        await this.usersService.updateUserbyId(uid, updateUserDto);
      }),
    );
    return await this.surveyModel.findByIdAndDelete(surveyId).exec();
  }
}
type QuestionResultPayload = {
  meta: {
    surveyId: string;
    questionId: string;
    questionType: string;
    optionTotals: { optionId: string; optionName: string; sum: number }[];
    grandTotal: number;
    asOf: string | null;
    counts: {
      responses: number;
      votes: number;
      statusFilter: string;
    };
  };
  raw: any[];
  nextCursor: string | null;
};

type BuildQuestionResultsParams = {
  questionType: string;
  surveyIdStr?: string;
  questionIdStr: string;
  allowedOptionIds?: string[];
  optionNameMap?: Record<string, string>;
  basePipeline: PipelineStage[];
  effectiveLimit: number;
  decodedCursor?: DecodedCursor;
  statusFilter?: string;
  asOfDate?: Date;
  includeRaw: boolean;
};
