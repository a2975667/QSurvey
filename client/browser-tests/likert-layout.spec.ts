import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const likertStyles = readFileSync(
  join(process.cwd(), 'src/components/LikertQuestion/likertQuestion.css'),
  'utf8',
);
const surveyStyles = readFileSync(
  join(process.cwd(), 'src/pages/survey/components/multiQuestionSurvey.css'),
  'utf8',
);

const options = [
  ['Short', 'Low'],
  ['A longer response label that wraps across several lines', ''],
  ['Short', 'High'],
];

const fixture = (orientation: 'horizontal' | 'vertical') => `
  <div class="multi-question-survey-container">
    <div class="question-groups-container">
      <section class="question-group">
        <div class="group-questions">
          <div class="question-item question-item--likert">
            <div class="likert-question">
              <div class="likert-question__header">
                <h3 class="likert-question__title">Question</h3>
              </div>
              <div class="likert-question__body">
                <div class="likert-scale likert-scale--${orientation}"
                     role="radiogroup" style="--likert-option-count: 3">
                  ${options
                    .map(
                      ([value, anchor], index) => `
                        <label class="likert-option">
                          <input type="radio" name="likert-test" value="${value}">
                          <span class="likert-option__radio" aria-hidden="true"></span>
                          <span class="likert-option__value">${value}</span>
                          ${anchor ? `<span class="likert-option__anchor">${anchor}</span>` : ''}
                        </label>
                      `,
                    )
                    .join('')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
`;

const equalizeVerticalTracks = async (page: import('@playwright/test').Page) => {
  await page.locator('.likert-scale--vertical').evaluate((scale) => {
    const options = Array.from(scale.querySelectorAll<HTMLElement>('.likert-option'));
    const rowHeight = Math.max(44, ...options.map((option) => option.scrollHeight));
    (scale as HTMLElement).style.setProperty('--likert-option-height', `${rowHeight}px`);
  });
};

test('vertical radio centers remain evenly spaced with wrapped and enlarged labels', async ({ page }) => {
  await page.setContent(fixture('vertical'));
  await page.addStyleTag({ content: surveyStyles });
  await page.addStyleTag({ content: likertStyles });
  await equalizeVerticalTracks(page);
  expect(
    await page.locator('.likert-scale').evaluate((scale) => scale.getBoundingClientRect().width),
  ).toBeCloseTo(226, 0);

  for (const fontSize of ['15px', '30px']) {
    await page.locator('.likert-option__value').evaluateAll((labels, size) => {
      labels.forEach((label) => {
        (label as HTMLElement).style.fontSize = size;
      });
    }, fontSize);
    await equalizeVerticalTracks(page);

    const geometry = await page.locator('.likert-option__radio').evaluateAll((radios) =>
      radios.map((radio) => {
        const box = radio.getBoundingClientRect();
        return {
          center: box.top + box.height / 2,
          left: box.left,
          right: box.right,
        };
      }),
    );
    const gaps = geometry.slice(1).map((item, index) => item.center - geometry[index].center);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(0.25);
    expect(geometry.every((item) => item.left >= 0 && item.right <= 320)).toBe(true);
    const contained = await page.locator('.likert-scale').evaluate((scale) => {
      const bounds = scale.getBoundingClientRect();
      return Array.from(scale.querySelectorAll('.likert-option')).every((option) => {
        const optionBounds = option.getBoundingClientRect();
        return optionBounds.left >= bounds.left && optionBounds.right <= bounds.right;
      });
    });
    expect(contained).toBe(true);
    expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(320);
  }
});

test('horizontal radio centers have equal tracks and stay inside the real parent width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.setContent(fixture('horizontal'));
  await page.addStyleTag({ content: surveyStyles });
  await page.addStyleTag({ content: likertStyles });

  const geometry = await page.locator('.likert-option__radio').evaluateAll((radios) =>
    radios.map((radio) => {
      const box = radio.getBoundingClientRect();
      return { center: box.left + box.width / 2, left: box.left, right: box.right };
    }),
  );
  const gaps = geometry.slice(1).map((item, index) => item.center - geometry[index].center);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(0.25);
  expect(geometry.every((item) => item.left >= 0 && item.right <= 1280)).toBe(true);
  const contained = await page.locator('.likert-scale').evaluate((scale) => {
    const bounds = scale.getBoundingClientRect();
    return Array.from(scale.querySelectorAll('.likert-option')).every((option) => {
      const optionBounds = option.getBoundingClientRect();
      return optionBounds.left >= bounds.left && optionBounds.right <= bounds.right;
    });
  });
  expect(contained).toBe(true);
  expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(1280);
});
