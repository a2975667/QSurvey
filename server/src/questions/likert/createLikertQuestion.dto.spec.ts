import { validateSync } from 'class-validator';
import { CreateLikertQuestionDto } from '../dtos/createLikertQuestion.dto';

describe('CreateLikertQuestionDto orientationPreference', () => {
  it.each(['auto', 'horizontal', 'vertical'])('accepts %s', (preference) => {
    const dto = Object.assign(new CreateLikertQuestionDto(), {
      orientationPreference: preference,
    });

    expect(
      validateSync(dto).some(
        (error) => error.property === 'orientationPreference',
      ),
    ).toBe(false);
  });

  it('rejects unknown preferences but leaves the field optional for old clients', () => {
    const invalidDto = Object.assign(new CreateLikertQuestionDto(), {
      orientationPreference: 'responsive',
    });
    const legacyDto = new CreateLikertQuestionDto();

    expect(
      validateSync(invalidDto).some(
        (error) => error.property === 'orientationPreference',
      ),
    ).toBe(true);
    expect(
      validateSync(legacyDto).some(
        (error) => error.property === 'orientationPreference',
      ),
    ).toBe(false);
  });
});
