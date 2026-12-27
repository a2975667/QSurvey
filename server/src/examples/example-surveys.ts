import { LikertQuestion } from '../questions/schemas/likert/likert.question.schema';
import { QVQuestion } from '../questions/schemas/qv/qv-question.schema';
import { SelectionQuestion } from '../questions/schemas/selection/selection-question.schema';
import { TextBlockQuestion } from '../questions/schemas/textBlock/text-block.question.schema';
import { TextInputQuestion } from '../questions/schemas/textInput/text-input.question.schema';
import { Survey } from '../surveys/schemas/survey.schema';

type Content<T> = Omit<T, 'type' | 'responses' | 'setting' | 'groupId'>;

type ExampleQuestion = { _id: string } & (
  | ({ type: 'likert' } & Content<LikertQuestion>)
  | ({ type: 'qv' } & Content<QVQuestion> & Pick<QVQuestion, 'setting'>)
  | ({ type: 'selection' } & Content<SelectionQuestion>)
  | ({ type: 'text' } & Content<TextInputQuestion>)
  | ({ type: 'text_block' } & Content<TextBlockQuestion>)
);

type ExampleSurvey = Pick<Survey, 'title' | 'description' | 'settings'> & {
  _id: string;
  questions: ExampleQuestion[];
};

// The IDs match the homepage links in client/src/demoSurveys.ts.
export const EXAMPLE_SURVEYS: ExampleSurvey[] = [
  {
    _id: '6a023b1ada049d7ebee72017',
    title: 'QSurvey Website Feature',
    description: 'What features do you think this site should prioritize?',
    settings: {
      hasSKey: false,
      hasUKey: false,
      isAvailable: true,
      respondentsCanViewResults: true,
      sKeyValue: '',
    },
    questions: [
      {
        _id: '6d89a65462a6c2f67c19ab5f',
        type: 'text_block',
        respondentResultsEnabled: false,
        content: `# Website Feature List

The QSurvey app is built with a human-agent workflow. Given limited time and resources, which features would you like to see prioritized? Which features are missing from the list? How was your experience with this demo?
`,
        newPage: false,
      },
      {
        _id: '062d9880487361bc15978ae0',
        type: 'qv',
        question: 'Show me the feature preferences!',
        description:
          'The following list contains features on the backlog. What features do you think we should prioritize?',
        setting: {
          questionType: 'qv',
          totalCredits: 58,
          version: 1,
          sampleOption: 0,
          showInstructions: true,
        },
        options: [
          {
            optionName: 'Internationalization',
            description:
              'The site should support more display languages for wider audiences.',
            optionId: 'roadmap_q2_o1',
          },
          {
            optionName: 'Self-defined categorizations',
            description:
              'There should be ways to define organization categories.',
            optionId: 'roadmap_q2_o2',
          },
          {
            optionName: 'Easier survey creation with LLMs',
            description:
              'The UI/UX for survey creation should be more streamlined, potentially with AI assistance.',
            optionId: 'roadmap_q2_o3',
          },
          {
            optionName: 'Plug-and-play databases',
            description:
              'The system should support survey designers to configure their own database endpoints for self-deployment.',
            optionId: 'roadmap_q2_o4',
          },
          {
            optionName: 'Better data export',
            description:
              'The system should support more data export layouts and files',
            optionId: 'roadmap_q2_o5',
          },
          {
            optionName: 'Better touch support',
            description:
              'The interface should better support touch interaction.',
            optionId: 'roadmap_q2_o6',
          },
        ],
        respondentResultsEnabled: true,
      },
      {
        _id: 'b2f2d689544de9182d07382b',
        type: 'text',
        question: 'What other features would you like to see implemented?',
        description: '',
        respondentResultsEnabled: false,
        multiline: true,
      },
      {
        _id: '2ce7ad9e11d79b4c83c969ae',
        type: 'likert',
        question: 'How likely are you to consider using QS in your work?',
        description: '',
        respondentResultsEnabled: false,
        scale: ['1', '2', '3', '4', '5'],
        minLabel: 'Very Unlikely',
        maxLabel: 'Very Likely',
      },
    ],
  },
  {
    _id: '680f38261354f9f2000e5db8',
    title: 'Where would you like the next conference to be hosted?',
    description:
      'This conference series has been hosted in multiple locations. This survey invites you to express your preferences for where the next conference should be hosted. Consider factors like accessibility, diversity, regional representation, and infrastructure when selecting your preferred cities or regions.',
    settings: {
      hasSKey: false,
      hasUKey: false,
      isAvailable: true,
      respondentsCanViewResults: true,
      sKeyValue: '',
    },
    questions: [
      {
        _id: '46f893eb52087f36d607b00e',
        type: 'qv',
        question: 'Where would you like the next conference to be hosted?',
        description:
          'This conference series has been hosted in multiple locations. This survey invites you to express your preferences for where the next conference should be hosted. Consider factors like accessibility, diversity, regional representation, and infrastructure when selecting your preferred cities or regions.',
        setting: {
          questionType: 'qv',
          totalCredits: 108,
          version: 1,
          sampleOption: 0,
          showInstructions: true,
        },
        options: [
          {
            optionName: 'Yokohama, Japan',
            description: ' ',
            optionId: 'meeting-place_q1_o1',
          },
          {
            optionName: 'Honolulu, Hawaiʻi, USA',
            description: ' ',
            optionId: 'meeting-place_q1_o2',
          },
          {
            optionName: 'Hamburg, Germany',
            description: ' ',
            optionId: 'meeting-place_q1_o3',
          },
          {
            optionName: 'New Orleans, Louisiana, USA',
            description: ' ',
            optionId: 'meeting-place_q1_o4',
          },
          {
            optionName: 'Virtual',
            description: ' ',
            optionId: 'meeting-place_q1_o5',
          },
          {
            optionName: 'Glasgow, Scotland, UK',
            description: '  ',
            optionId: 'meeting-place_q1_o6',
          },
          {
            optionName: 'Montréal, Québec, Canada',
            description: ' ',
            optionId: 'meeting-place_q1_o7',
          },
          {
            optionName: 'Paris, France',
            description: ' ',
            optionId: 'meeting-place_q1_o8',
          },
          {
            optionName: 'Austin, Texas, USA',
            description: ' ',
            optionId: 'meeting-place_q1_o9',
          },
        ],
        respondentResultsEnabled: true,
      },
    ],
  },
  {
    _id: '69764360249947669eb93cf8',
    title: 'Urbana City Demo',
    description: 'Budget allocation',
    settings: {
      hasSKey: false,
      hasUKey: false,
      isAvailable: true,
      sKeyValue: '',
    },
    questions: [
      {
        _id: '7664b36c94d7b44a572e71e4',
        type: 'text_block',
        content: `<h1>Urbana FY2026 Budget Priorities Survey</h1>

<p>The City of Urbana is exploring ways to understand how residents and community members would prioritize FY2026 budget actions when resources are limited. In practice, the City cannot fund every program at the level people want while also keeping taxes and fees unchanged. Choosing to expand one area can require reducing another, delaying something, or increasing revenue.</p>

<p>Your responses help summarize priorities and areas of disagreement across the community. This is a draft format for discussion and may be used to inform a small pilot.</p>

<h2>What you will do</h2>
<ol>
  <li><strong>Budget trade-off task</strong>. You will allocate a limited amount of voting strength across a short list of spending and revenue options. Put more votes on options you want the City to prioritize. Use downvotes only for options you would actively reject. Because your total voting strength is limited, voting more on some options means voting less on others.</li>
  <li><strong>Short follow-up questions</strong>. You will answer a brief demographic section and two short comment questions to help interpret results.</li>
</ol>

<h2>Time</h2>
<p>About 10 minutes.</p>

<p>Thank you for taking the time to share your input.</p>
`,
        newPage: false,
      },
      {
        _id: '3e61922893ea24b05164b318',
        type: 'qv',
        question: 'Urbana FY2026 budget priorities',
        description: `<p>The City of Urbana is seeking your input on which FY2026 budget actions to prioritize given limited resources.</p>
<p>Using the <strong>quadratic survey mechanism</strong>, cast votes to show both direction and strength. <em>Upvote more</em> for options you want the City to prioritize. <em>Downvote more</em> only for options you would actively reject, even if it means giving up support for other items. Leave an option at 0 if you are unsure or it is not a top priority.</p>
<p>Some options affect spending and some affect revenue. Please use your votes to reflect trade-offs across the full list.</p>`,
        setting: {
          questionType: 'qv',
          totalCredits: 44,
          version: 1,
          sampleOption: 0,
          showInstructions: true,
        },
        options: [
          {
            optionName: 'Fund 3 new patrol officers',
            description:
              "This proposal allocates funding to hire three additional patrol officers, covering salaries, training, and fleet expansion. The investment is intended to address ongoing staffing shortages and improve the department's capacity to respond to calls.",
            optionId: 'shared-budget_q2_o1',
          },
          {
            optionName: 'Create a Community Engagement Sergeant',
            description:
              'This item creates a new Sergeant position to provide dedicated supervision for the Community Engagement Team. The role aims to revitalize the currently unstaffed unit and ensure consistent oversight of community outreach initiatives.',
            optionId: 'shared-budget_q2_o2',
          },
          {
            optionName: 'Maintain or scale Alternative Response funding',
            description:
              'This option maintains the current funding level for non-police crisis response models, which represents a small percentage of the total police budget. Proponents of this level argue for sustaining the existing pilot program capacity rather than diverting police funds to scale it up immediately.',
            optionId: 'shared-budget_q2_o3',
          },
          {
            optionName: 'Reinstate a 1% grocery tax',
            description:
              'This measure implements a local 1% tax on grocery purchases to replace the expiring state tax and prevent a significant shortfall in city revenue. While the tax is necessary to maintain current service levels, it applies to all consumers regardless of income level.',
            optionId: 'shared-budget_q2_o4',
          },
          {
            optionName: 'Increase survivor relocation support',
            description:
              'This amendment allocates additional resources to a new grant fund specifically designed to help survivors of violence relocate to safety. This initiative targets a gap in current social services by providing direct financial assistance for emergency housing transitions.',
            optionId: 'shared-budget_q2_o5',
          },
        ],
      },
      {
        _id: '95f40c282f5fac501c584917',
        type: 'text_block',
        content: '<h2>Brief Demographic Questionnaire</h2>',
        newPage: false,
      },
      {
        _id: 'b6687b1ae6cf3a70f63f6070',
        type: 'text',
        question:
          'In 1–2 sentences, explain one option you upvoted or downvoted most strongly and why.',
        description: '',
        multiline: true,
      },
      {
        _id: 'b5c19adad7af9ef36a50e463',
        type: 'selection',
        question: 'What is your primary connection to Urbana?',
        description:
          'Choose the best option that describes your connection to Urbana.',
        options: [
          {
            optionName: 'I live in Urbana and I am not a student',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q5_o1',
          },
          {
            optionName: 'I live in Urbana and I am a student',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q5_o2',
          },
          {
            optionName:
              'I am a student living outside Urbana (for example Champaign or elsewhere)',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q5_o3',
          },
          {
            optionName:
              'I work in Urbana (including UIUC) but live outside Urbana',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q5_o4',
          },
          {
            optionName:
              'I am UIUC faculty or staff (primary workplace is UIUC)',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q5_o5',
          },
          {
            optionName: 'I own or manage a business in Urbana',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q5_o6',
          },
          {
            optionName:
              'I do not live or work in Urbana, but I use City services there',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q5_o7',
          },
          {
            optionName: 'Prefer not to say',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q5_o8',
          },
          {
            optionName: 'None of the Above',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q5_o9',
          },
        ],
        selectionMode: 'single',
        displayControl: 'dropdown',
        required: true,
        randomizeOptions: true,
      },
      {
        _id: '6435007949a78ec924b756ff',
        type: 'selection',
        question: 'How long have you lived in Urbana?',
        description: '',
        options: [
          {
            optionName: 'Less than 1 year',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q6_o1',
          },
          {
            optionName: '1–2 years',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q6_o2',
          },
          {
            optionName: '3–5 years',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q6_o3',
          },
          {
            optionName: '6–10 years',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q6_o4',
          },
          {
            optionName: 'More than 10 years',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q6_o5',
          },
          {
            optionName: 'I do not live in Urbana',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q6_o6',
          },
          {
            optionName: 'Prefer not to say',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q6_o7',
          },
        ],
        respondentResultsEnabled: true,
        selectionMode: 'single',
        displayControl: 'dropdown',
        required: true,
        randomizeOptions: false,
      },
      {
        _id: '8105fdfe620b79426f6aea0f',
        type: 'selection',
        question: 'What is your age range?',
        description: '',
        options: [
          {
            optionName: 'Under 18',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q7_o1',
          },
          {
            optionName: '18–24',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q7_o2',
          },
          {
            optionName: '25–34',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q7_o3',
          },
          {
            optionName: '35–44',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q7_o4',
          },
          {
            optionName: '45–54',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q7_o5',
          },
          {
            optionName: '55–64',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q7_o6',
          },
          {
            optionName: '65+',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q7_o7',
          },
          {
            optionName: 'Prefer not to say',
            description: '',
            isExclusive: false,
            optionId: 'shared-budget_q7_o8',
          },
        ],
        respondentResultsEnabled: true,
        selectionMode: 'single',
        displayControl: 'radio',
        required: true,
        randomizeOptions: false,
      },
      {
        _id: '0cc357e959e142fa1501a750',
        type: 'likert',
        question:
          'How familiar are you with Urbana’s budget and City services?',
        description: '',
        respondentResultsEnabled: true,
        scale: ['1', '2', '3', '4', '5'],
        minLabel: 'Not familiar',
        maxLabel: 'Very familiar',
      },
      {
        _id: 'fc091b6b301e929f72b56581',
        type: 'text',
        question:
          'Is there a budget option you think is missing? If so, please share it here.',
        description: '',
        respondentResultsEnabled: false,
        multiline: true,
      },
    ],
  },
];
