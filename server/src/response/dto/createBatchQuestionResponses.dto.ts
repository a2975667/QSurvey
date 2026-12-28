import {
  ArrayMinSize,
  IsArray,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
  ValidateIf,
  Length,
} from 'class-validator';
import { Types } from 'mongoose';
import { Type } from 'class-transformer';
import { ResponseTypeLikert } from './likert-response.dto';
import { QvNavigatorDto, ResponseTypeQV } from './qv-response.dto';
import { ResponseTypeText } from './text-response.dto';
import { ResponseTypeApproval } from './approval-response.dto';
import { ResponseTypeSelection } from './selection-response.dto';

export class BatchQuestionResponseDto {
  @IsMongoId()
  @IsNotEmpty()
  questionId: Types.ObjectId;

  @ValidateNested()
  responseContent:
    | ResponseTypeQV
    | ResponseTypeLikert
    | ResponseTypeText
    | ResponseTypeApproval
    | ResponseTypeSelection;

  @IsOptional()
  @ValidateNested()
  @Type(() => QvNavigatorDto)
  navigator?: QvNavigatorDto;
}

export class CreateBatchQuestionResponsesDto {
  @IsMongoId()
  @IsNotEmpty()
  surveyId: Types.ObjectId;

  @ValidateIf(
    (dto, value) => value !== undefined || dto.skippedQuestionIds === undefined,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BatchQuestionResponseDto)
  responses?: BatchQuestionResponseDto[];

  @ValidateIf(
    (dto, value) => value !== undefined || dto.responses === undefined,
  )
  @IsArray()
  @ArrayMinSize(1)
  @IsMongoId({ each: true })
  skippedQuestionIds?: Types.ObjectId[];

  @IsOptional()
  @IsString()
  sKey: string;

  @IsOptional()
  @Length(1)
  @IsString()
  uKey: string;

  @IsOptional()
  @IsUUID()
  uuid?: string;

  @IsOptional()
  @IsMongoId()
  surveyResponseId?: Types.ObjectId;
}
