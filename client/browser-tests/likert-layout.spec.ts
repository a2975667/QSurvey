import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    mountLikert: (question: Record<string, unknown>) => void;
  }
}

const componentPath = join(
  process.cwd(),
  'src/components/LikertQuestion/LikertQuestion.tsx',
);
const orientationPath = join(
  process.cwd(),
  'src/components/LikertQuestion/orientation.ts',
);
const likertStyles = readFileSync(
  join(process.cwd(), 'src/components/LikertQuestion/likertQuestion.css'),
  'utf8',
);
const surveyStyles = readFileSync(
  join(process.cwd(), 'src/pages/survey/components/multiQuestionSurvey.css'),
  'utf8',
);
const componentJavascript = ts.transpileModule(readFileSync(componentPath, 'utf8'), {
  compilerOptions: {
    jsx: ts.JsxEmit.React,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2019,
    esModuleInterop: true,
  },
}).outputText;
const orientationJavascript = ts.transpileModule(
  readFileSync(orientationPath, 'utf8'),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2019,
    },
  },
).outputText;
const mountReactLikert = `
  const orientationModule = { exports: {} };
  new Function('module', 'exports', ${JSON.stringify(orientationJavascript)})(
    orientationModule,
    orientationModule.exports,
  );
  const componentModule = { exports: {} };
  new Function('module', 'exports', 'require', ${JSON.stringify(componentJavascript)})(
    componentModule,
    componentModule.exports,
    (name) => {
      if (name === 'react') return window.React;
      if (name === './orientation') return orientationModule.exports;
      return {};
    },
  );
  window.mountLikert = (question) =>
    window.ReactDOM.render(
      window.React.createElement(componentModule.exports.default, {
        question,
        onAnswer: () => {},
      }),
      document.querySelector('.likert-host'),
    );
`;

const surveyShell = `
  <div class="multi-question-survey-container">
    <div class="question-groups-container">
      <section class="question-group" data-testid="question-group">
        <div class="group-questions">
          <div class="question-item question-item--likert">
            <div class="likert-host"></div>
          </div>
        </div>
      </section>
    </div>
  </div>
`;

const fivePointQuestion = {
  _id: 'browser-likert',
  question: 'How satisfied?',
  description: 'Choose one response.',
  scale: ['Short', 'A longer response label that wraps across multiple lines', 'Short', 'Short', 'Short'],
  minLabel: 'Low',
  maxLabel: 'High',
  orientationPreference: 'auto',
  required: true,
};

const prepareRenderer = async (page: import('@playwright/test').Page) => {
  await page.setContent(surveyShell);
  await page.addStyleTag({ content: surveyStyles });
  await page.addStyleTag({ content: likertStyles });
  await page.addScriptTag({
    path: join(process.cwd(), 'node_modules/react/umd/react.development.js'),
  });
  await page.addScriptTag({
    path: join(process.cwd(), 'node_modules/react-dom/umd/react-dom.development.js'),
  });
  await page.addScriptTag({ content: mountReactLikert });
  await page.evaluate((question) => window.mountLikert(question), fivePointQuestion);
};

const radioGeometry = async (page: import('@playwright/test').Page) =>
  page.locator('.likert-option__radio').evaluateAll((radios) =>
    radios.map((radio) => {
      const bounds = radio.getBoundingClientRect();
      return {
        centerX: bounds.left + bounds.width / 2,
        centerY: bounds.top + bounds.height / 2,
      };
    }),
  );

const expectEqualCenterGaps = (centers: number[]) => {
  const gaps = centers.slice(1).map((center, index) => center - centers[index]);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(0.25);
};

test('actual React Likert renderer contains the phone layout and equalizes five vertical radio centers', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await prepareRenderer(page);

  const group = await page.locator('[data-testid="question-group"]').boundingBox();
  const wrapper = await page.locator('.question-item--likert').boundingBox();
  const scale = await page.locator('.likert-scale').boundingBox();
  expect(group).not.toBeNull();
  expect(wrapper).not.toBeNull();
  expect(scale).not.toBeNull();
  expect(wrapper!.x).toBeGreaterThanOrEqual(group!.x);
  expect(wrapper!.x + wrapper!.width).toBeLessThanOrEqual(group!.x + group!.width);
  expect(scale!.x).toBeGreaterThanOrEqual(wrapper!.x);
  expect(scale!.x + scale!.width).toBeLessThanOrEqual(wrapper!.x + wrapper!.width);
  expect(scale!.width).toBeCloseTo(226, 0);
  expect(await page.locator('.likert-scale').getAttribute('data-orientation')).toBe('vertical');
  await expect(page.locator('[role="radiogroup"]')).toHaveAttribute(
    'aria-describedby',
    'likert-description-browser-likert',
  );
  await expect(page.locator('[role="radiogroup"]')).toHaveAttribute('aria-required', 'true');
  expect(await page.locator('.likert-option').count()).toBe(5);

  const originalGeometry = await radioGeometry(page);
  expectEqualCenterGaps(originalGeometry.map(({ centerY }) => centerY));
  const normalHeightBeforeZoom = await page.locator('.likert-scale').evaluate((scaleElement) =>
    scaleElement.getBoundingClientRect().height,
  );

  await page.addStyleTag({ content: '.likert-option__value { font-size: 30px !important; }' });
  await page.waitForTimeout(100);
  const enlargedGeometry = await radioGeometry(page);
  expectEqualCenterGaps(enlargedGeometry.map(({ centerY }) => centerY));
  const enlargedHeight = await page.locator('.likert-scale').evaluate((scaleElement) =>
    scaleElement.getBoundingClientRect().height,
  );
  expect(enlargedHeight).toBeGreaterThan(normalHeightBeforeZoom);
  const remainsContained = await page.locator('.likert-scale').evaluate((scaleElement) => {
    const scaleBounds = scaleElement.getBoundingClientRect();
    return Array.from(scaleElement.querySelectorAll('.likert-option')).every((option) => {
      const bounds = option.getBoundingClientRect();
      return bounds.left >= scaleBounds.left && bounds.right <= scaleBounds.right;
    });
  });
  expect(remainsContained).toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);

  await page.addStyleTag({ content: '.likert-option__value { font-size: 15px !important; }' });
  await page.waitForTimeout(100);
  const normalHeight = await page.locator('.likert-scale').evaluate((scaleElement) =>
    scaleElement.getBoundingClientRect().height,
  );
  expect(normalHeight).toBeLessThan(enlargedHeight);
  expectEqualCenterGaps((await radioGeometry(page)).map(({ centerY }) => centerY));

  const editedShortScale = {
    ...fivePointQuestion,
    scale: ['1', '2', '3', '4', '5'],
  };
  await page.evaluate((question) => window.mountLikert(question), editedShortScale);
  await page.waitForTimeout(100);
  const editedHeight = await page.locator('.likert-scale').evaluate((scaleElement) =>
    scaleElement.getBoundingClientRect().height,
  );
  expect(editedHeight).toBeLessThan(normalHeight);
  expectEqualCenterGaps((await radioGeometry(page)).map(({ centerY }) => centerY));
});

test('actual React renderer keeps canonical Auto stable and resets vertical tracks after definition changes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await prepareRenderer(page);
  const wideOrientation = await page.locator('.likert-scale').getAttribute('data-orientation');
  expect(wideOrientation).toBe('vertical');

  const shortHorizontal = {
    ...fivePointQuestion,
    scale: ['Definitely', 'No'],
    minLabel: undefined,
    maxLabel: undefined,
    orientationPreference: 'horizontal',
  };
  await page.evaluate((question) => window.mountLikert(question), shortHorizontal);
  await expect(page.locator('.likert-scale')).toHaveAttribute('data-orientation', 'horizontal');
  expectEqualCenterGaps((await radioGeometry(page)).map(({ centerX }) => centerX));

  await page.setViewportSize({ width: 320, height: 900 });
  await page.evaluate(() => {
    document.head.insertAdjacentHTML(
      'beforeend',
      '<style id="zoom-text">.likert-option__value { font-size: 30px !important; }</style>',
    );
    window.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.likert-scale')).toHaveAttribute('data-orientation', 'vertical');
  await page.locator('#zoom-text').evaluate((style) => style.remove());
  await page.waitForTimeout(100);
  await expect(page.locator('.likert-scale')).toHaveAttribute('data-orientation', 'vertical');

  const revised = {
    ...shortHorizontal,
    orientationPreference: 'vertical',
  };
  await page.evaluate((question) => window.mountLikert(question), revised);
  await expect(page.locator('.likert-scale')).toHaveAttribute('data-orientation', 'vertical');
  expect(await page.locator('[style*="likert-option-height"]').count()).toBe(0);
});
