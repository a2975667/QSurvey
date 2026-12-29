# Likert orientation specification

**Decision:** use the flat, plain-radio visual treatment in candidate A. Provide a designer setting for Auto (default), Horizontal, or Vertical. The stored orientation is resolved before the respondent sees the instrument. This document specifies a future implementation; PR #120 remains design-only.

## 1. Design and measurement

A single item presents its authored scale in its original order. Both orientations show every response label and authored endpoint, use equivalent label typography and native radio behavior, and maintain equal spacing between the response centers. The checked indicator is the only selection-specific emphasis (apart from focus/hover). There is no default answer, extra weight on selected or midpoint labels, fabricated neutral/N/A category, closed dropdown, or wrapping into multiple horizontal rows. Vertical uses the same flat styling as horizontal rather than a new card or segmented band.

Weijters, Millet and Cabooter (2021), [Extremity in horizontal and vertical Likert scale format responses](https://doi.org/10.1016/j.ijresmar.2020.04.002), report four experiments in which response extremity was associated with orientation and visual distance, with some resulting measurement differences. Orientation and spacing therefore belong to the administered instrument, not merely its responsive skin. Auto avoids systematically presenting long-label scales horizontally where they are unreadable, and a fixed resolution avoids assigning orientation chiefly by respondent device. Neither decision establishes measurement equivalence. Long options may already differ substantively from short options, so do not interpret distribution differences across Auto-selected scales as a causal orientation effect. See the [survey-methodology review](README.md#2-survey-methodology-evidence), including Tourangeau et al. (2004) on visual spacing and interpretation.

### Evidence and numerical results

The following numbers are human-study findings, not QSurvey measurements. ERS in Weijters et al. is a participant's proportion of endpoint selections across items. The [published paper, institutional full text](https://research.vu.nl/ws/portalfiles/portal/127420043/Extremity_in_horizontal_and_vertical_Likert_scale_format_responses_Some_evidence_on_how_visual_distance_between_response_categories_influences_extreme_responding.pdf) provides study methods, exclusions and results.

| Experiment | Sample and manipulation | Reported result |
|---|---|---|
| Weijters 2021, 1 (pp. 89–90) | N=504 desktop/laptop; 56 items; horizontal radios vs vertical dropdown widgets. | ERS 31.1% vs 36.2%, t(502)=3.050, p=.002, d=.272. |
| 2a (pp. 91–92) | N=382 US desktop/laptop; six mood items; compact vs expanded horizontal option boxes. | 33.5% vs 25.1%, t(380)=2.481, p=.014, d=.254. |
| 2b (pp. 92–93) | N=814 UK desktop/laptop; 60 items; horizontal radios, compact span just under 60% of expanded. | 17.6% vs 15.3%, t(812)=2.487, p=.013, d=.174. |
| 3 (pp. 95–96) | N=484 desktop/laptop; within-person horizontal vs vertical task, between-person vertical spacing manipulation; 24 items per task. | Regular vertical 26.9% vs horizontal 23.7%, p<.001, d=.164; expanded vertical 24.7% vs regular vertical, p=.048, d=.115; expanded vertical vs horizontal p=.169. |

These differences are 5.1, 8.4, 2.3, and approximately 3.2/2.2 percentage points, respectively (rounded means). Studies 2a/2b vary distance while holding orientation constant; Study 3 varies vertical spacing without changing response categories. Studies 1/3 also differ in control format, so they do not identify a pure causal orientation effect. The expanded vertical comparison's nonsignificant result is not an equivalence test. The studies do not set a universal ideal distance or label-length threshold. Avoid needlessly compact spacing; do not shrink a label to force a horizontal row.

Tourangeau, Couper & Conrad (2004), [DOI](https://doi.org/10.1093/poq/nfh035), [author-posted manuscript](https://www.researchgate.net/publication/253539839_Spacing_Position_and_Order_Interpretive_Heuristics_for_Visual_Features_of_Survey_Questions), experiments 1–3: in Study 3, 63.4% chose the three right-hand positions with asymmetric spacing versus 58.3% with symmetric spacing (chi-square(1)=7.54, p<.01); means 4.60 vs 4.45, F(1,2689)=6.78, p<.01. The first health item did not change. In Table 1 of the manuscript, Experiment 1 Q10's substantive mean was 3.69 (n=1,283) without division vs 3.57 (n=1,117) with division. Separation changed the perceived center; do not automatically attach non-substantive answers to a numeric continuum. QSurvey currently lacks explicit non-substantive metadata, so this feature remains out of scope.

Couper et al. (2004), [DOI and publisher abstract](https://doi.org/10.1177/0894439303256555), compared radios, partially visible scrollable boxes, and closed boxes, with randomized reversal of order for half the sample. The original results tables were not accessible through the inspected publisher/author sources; no original sample size or percentages are claimed. The [Galesic et al. (2008) full-text replication](https://pmc.ncbi.nlm.nih.gov/articles/PMC3022327/), Experiment 2, reports 120 recruited and 108 with usable eye tracking in at least one study (106 across all three). In cereal/auto items, respectively, 63%/78% chose from the first five when only those were initially visible, versus 52%/69% when all were visible and 52%/53% when none was initially visible. 43%/41% never revealed the remaining options. The visibility study concerns unordered choice lists; it supports avoiding concealed options, not reordering an ordinal scale.

Couper et al. (2013), [full-text article](https://pmc.ncbi.nlm.nih.gov/articles/PMC4172361/), Experiment 1, N=2,410 completed surveys: missing-item rates differed across five conditions, F(4,2405)=4.3, p=.0018; control averaged 0.107 missing of 13 items, with all alternative designs reducing missingness. Breakoff was 1.7% without significant condition differences. This supports preserving item-by-item controls without inferring aesthetic superiority or grouping changes.

**QSurvey engineering evidence (separate):** pinned current component at 900 px clipped a verbal midpoint (100 px available vs 124 px required) and the outer item protruded 38 px past its group; at 390 px, radios were replaced by a dropdown. The frozen A/B/C comparison passed 57 browser cases, with 48 px minimum label target and 0.015625 CSS px maximum adjacent radio-center gap difference. The corresponding `render-verification.json` and PNGs remain unchanged. They do not verify the new fixed-orientation algorithm or a participant measurement effect.

## 2. Designer control and preview

Place a field labelled **Response orientation** below the scale choices and endpoint labels in the Likert question editor. Use an ordinary single-select control with these choices.

| Setting | Meaning | Preview and publish behavior |
|---|---|---|
| Auto (default) | Use horizontal when the complete scale fits the smallest supported layout; otherwise use vertical. | Preview reports the resolved orientation and why it was chosen, e.g. “Vertical. The longest response label does not fit an equal-width option at 320 px.” |
| Horizontal | Request a single horizontal row at every supported viewport. | Preview that arrangement and the alternative vertical layout. If the canonical layout fails, show the exact failing label/anchor or insufficient target width, disable publishing this configuration, and recommend Auto or Vertical. Do not silently save a different setting. |
| Vertical | Use one ordered vertical list. | Preview the list on phone and desktop; no horizontal fit restriction. Validate all labels and accessibility requirements as usual. |

The preview uses the same proposed rendering component and layout tokens as respondents, exposes 320 px, phone, tablet and desktop sizes, and starts unanswered. The designer can switch orientation and see the actual scale, including translated labels, before publication. Changing an option or endpoint recomputes a draft Auto result and revalidates a Horizontal request. A draft may be saved with an invalid Horizontal choice and a persistent warning, but publishing/respondent access for that draft revision is blocked until fixed. Preview status is not an administered response. The original exploration images in the README compare visual styles; they are not screenshots of this proposed designer control.

## 3. Deterministic orientation resolution

The rule is a conservative readability contract, not an experimentally established cutoff on text length. The canonical responsive target is 320 CSS px (WCAG reflow test), with the approved flat layout's 20 px left/right padding, leaving 280 CSS px for the scale. Account for any additional real container inset in the implementation and use the narrowest supported scale box, never a larger assumed width. Pin the renderer/typography assets and layout tokens, including label styles, horizontal gap, per-cell padding and checked/focus geometry. If a loaded font cannot be verified, a measure fails, or the canonical layout is unsupported, block publication until the validation environment is available rather than deriving a plausible value.

Use the longest **complete rendered label width**, not character counts, word count, or an arbitrary maximum number of response categories. Measure each original plain string, plus each distinct endpoint anchor in its actual anchor font (omit only an exact duplicate string at its endpoint). The proposal favors single-line label and anchor text in the canonical horizontal layout; distinct endpoint text is already on its own line. Full one-line length is deliberately conservative and may select Vertical for a five-point numeric scale with long anchors. No options are renamed, truncated, hidden or split to make Horizontal fit. Font size and minimum target width are layout requirements, not psychometric thresholds. The existing exploration uses a different fit heuristic and does not validate this selection rule.

Tentative layout constants from A: response text 15 px (14 px for full-verbal labels in the exploration), endpoint text 13 px, compact horizontal gaps 4 px, horizontal cell padding 1 px each side, target minimum 44 × 44 px, actual candidate target height 48 px. The implementation must pin exact final token values and verify them on the actual renderer. Use measured DOM geometry for the authoritative publish check, including complete displayed label widths and the full target. Validate all supported authored locales and repeated members before assigning one resolution.

```ts
type OrientationPreference = 'auto' | 'horizontal' | 'vertical';
type Orientation = 'horizontal' | 'vertical';
type Validation = { ok: true } | { ok: false; reason: string };
type Fit = { horizontalFits: boolean; failure?: string };

function checkCanonicalHorizontal(scale: AuthoredScale, layout: PinnedLayout): Fit {
  // Validates distinct nonblank response strings, at least two categories.
  // Does not trim, normalize or deduplicate stored values.
  validateAuthoredScaleOrThrow(scale);
  const n = scale.values.length;
  const cell = (layout.smallestScaleBox - (n - 1) * layout.gap) / n;
  const inner = cell - layout.leftCellPadding - layout.rightCellPadding
                     - layout.cellBorderWidth;
  if (cell < layout.targetMinimum || inner < layout.radioWidth)
    return { horizontalFits: false, failure: 'Insufficient option width' };
  // Measured with the authoritative loaded font and exact rendered styles.
  const labels = measureFullDisplayedLabelsAndAnchors(scale, layout);
  if (labels.some(label => label.fullWidth > inner))
    return { horizontalFits: false, failure: 'Full label does not fit' };
  // Browser measurement confirms equal tracks, all labels and targets fit,
  // no clipping or overlap, and no horizontal overflow in actual shell.
  return verifyCanonicalDOM(scale, layout);
}

function resolve(preference: OrientationPreference, fits: Fit[]): Orientation {
  const allFit = fits.every(f => f.horizontalFits);
  if (preference === 'vertical') return 'vertical';
  if (preference === 'horizontal' && !allFit)
    throw new ValidationError('Horizontal cannot fit the smallest supported layout');
  return allFit ? 'horizontal' : 'vertical';
}
```

`fits` includes every item/locale of the same explicitly identified repeated instrument in the revision. In the absence of a shared instrument identifier, each Likert question is its own configuration; identical values alone do not establish the same construct. The author can explicitly link repeated items to a common orientation group, with one preference and resolution for that group; conflicting member-level overrides are invalid until reconciled. A changed label, locale, token/font version, or membership requires a new publish validation when creating a revision. A scale with empty/whitespace-only/duplicate choices, fewer than two choices or otherwise invalid data fails publication; no silent fallback repairs it. Preserve `"0"` as a valid answer.

### Deterministic illustrative boundary fixtures

Use synthetic measured widths as injected inputs in unit tests; these are not actual font measurements. For the compact proposed tokens (280 px box, 4 px gap, 1 px padding on each side, no border, 44 px minimum target), one-line fit is:

| Choices | Cell width (px) | Inner width (px) | Longest measured label/anchor (px) | Auto result |
|---:|---:|---:|---:|---|
| 2 | 138 | 136 | 100 | Horizontal |
| 5 | 52.8 | 50.8 | 50 | Horizontal |
| 5 | 52.8 | 50.8 | 51 | Vertical |
| 6 | 43.333… | 41.333… | 10 | Vertical (target fails) |
| 7 | 36.571… | 34.571… | 10 | Vertical (target fails) |
| 5, distinct anchor | 52.8 | 50.8 | label 20, anchor 65 | Vertical |

At an injected 236 px box with five options, tracks equal 44 px; a slightly smaller box fails. At 280 px with five options, width 50.8 px fits the arithmetic inner width exactly, and 50.8 px plus one layout quantum fails. The browser must verify the actual geometry and conservative rounding; no tolerance may permit clipping. Use the real fixture text and pinned font in browser tests, with exact measured values captured. The chosen minimum gives a count-dependent boundary as a consequence of target geometry, not a recommendation to design five-point scales.

## 4. Data and rendering contract

The source schema currently stores `scale: string[]`, `minLabel`, `maxLabel`; the response DTO stores the exact selected string. No orientation or instrument revision contract is established by this design package. The names below are proposed, with the implementation PR responsible for mapping them to existing revision/launch lifecycle and verifying the migration path.

```ts
type LikertDisplayDraft = {
  orientationPreference: 'auto' | 'horizontal' | 'vertical';
  // Optional explicit reusable instrument key, scoped to the draft survey.
  orientationGroupId?: string;
};

type PublishedLikertDisplay = {
  rendererVersion: 'likert-flat-v1';
  instrumentRevisionId: string;
  orientationPreference: OrientationPreference;
  resolvedOrientation: Orientation;
  resolverVersion: string;
  layoutVersion: string;
  // Hash of canonical, versioned choice/anchor/locale/group + layout inputs.
  resolutionInputHash: string;
};

type LikertPresentationRecord = {
  instrumentRevisionId: string;
  questionId: string;
  rendererVersion: string;
  configuredOrientation: OrientationPreference;
  resolvedOrientation: Orientation;
  initialActualOrientation: Orientation;
  actualOrientation: Orientation;
  fallbackReason?: 'horizontal-unreadable';
};
```

- Add an optional draft enum to the Likert schema and create/update DTOs. Apply Auto only when the author creates a new flat-renderer instrument or explicitly opts a new revision into it. For existing documents without the renderer version, preserve legacy behavior and do not infer Auto retrospectively. Update clone/import/template paths to preserve authored preference but recompute resolved orientation for a new revision. Never accept client-supplied resolved orientation as authoritative.
- On publish, validate all group members and locales against the pinned layout/typography. Resolve once, store the immutable snapshot and revision identity atomically with publication, and make respondent payloads reference that snapshot. A later edit creates a new instrument revision; it never mutates the version assigned to an existing participant or active study. If current survey lifecycle cannot associate respondents and resumed responses with an immutable revision, implement and test that boundary before enabling this renderer. No bulk migration or retroactive presentation metadata for legacy data.
- During respondent rendering, use the saved resolution on both desktop and phone. Keep consistent spacing rules across devices; actual endpoint distance still varies with screen width and viewing conditions, so fixed orientation is not a claim of equal visual distance. Keep all existing question/task semantics, exact response values, labels, order, required-answer behavior and page navigation. No viewport-driven recomputation of Auto; provide the same DOM and preserve focus and selection. A stored Vertical result remains Vertical at every width. A stored Horizontal result receives a one-way fallback within that respondent session for a shared orientation group if actual labels/targets cannot fit (e.g. enlarged text, narrower container, unforeseen font/localization). A normal layout width change within supported constraints does not change the resolution. If fallback becomes necessary before first paint, render vertical immediately; if during interaction, preserve radio focus and value, keep the vertical layout for the remainder of that session, and propagate to other items in the same group. No horizontal scrolling, clipped text, hidden alternative or disabled answer simply due to zoom. Accessibility takes priority even when the designer requested Horizontal.
- Preserve the existing Likert response payload and scoring. Store presentation metadata separately from selected value, with each response associated with the immutable revision. If fallback occurs after initial exposure, record both the initial and final actual orientation and a reason, rather than overwriting earlier exposure. A server retry must not duplicate metadata or change the answer. Record only the minimum presentation facts needed for approved research; do not collect exact device fingerprint, fonts, raw viewport or personal data for orientation alone. Missing presentation evidence stays unknown, never inferred as the resolved orientation.
- Report actual fallback frequency by condition/approved coarse device class only as permitted by study privacy policy. Designers may intentionally select a horizontal or vertical study condition, but research comparability and ethics review remain their responsibility; the interface must describe any fallback and make the distinction clear in exports.

## 5. Expected implementation touchpoints

| Existing source | Proposed implementation responsibility |
|---|---|
| `server/src/questions/schemas/likert/likert.question.schema.ts`, `server/src/questions/dtos/createLikertQuestion.dto.ts`, `updateLikertQuestion.dto.ts`, `server/src/questions/likert/likert.service.ts` | Optional author preference/group, strict enum and validation, preserve absence for legacy; no public mutation of a published resolution. |
| `server/src/surveys/schemas/survey.schema.ts`, `server/src/surveys/surveys.service.ts` | Immutable instrument/revision publication boundary, clone/import/template compatibility, server-controlled validation and respondent snapshot delivery. Inspect actual lifecycle before selecting schema locations and migration. |
| `client/src/pages/survey/SurveyEdit.tsx` | Response orientation field, shared group control, live preview and precise publish validation; explicit opt-in of eligible new revisions. |
| `client/src/types/responseTypes.ts::LikertQuestionState`, `client/src/features/unifiedResponsesSlice.ts` | Preserve exact selection and existing history/hydration behavior; new presentation metadata is separate, never an answer or source of answer completion. Confirm stale and zero cases, persistence and resume from revision. |
| `client/src/components/LikertQuestion/LikertQuestion.tsx`, `likertQuestion.css`, `client/src/pages/survey/components/MultiQuestionSurveyPage.tsx`, `multiQuestionSurvey.css` | Flat appearance for new renderer only, radio DOM shared across orientations, canonical fit and actual fallback behavior; legacy route untouched. |
| `server/src/response/dto/likert-response.dto.ts::ResponseTypeLikert`, `server/src/response/user-response.service.ts`, `server/src/questions/schemas/likert/likert-response.schema.ts`, response service/export | Maintain response compatibility. Add associated versioned presentation metadata through the established response lifecycle after its audit; do not overload selection or optionName. |

### Implementation sequence for Copilot

1. Audit public/respondent access: `SurveysService.findSurveyById`, `updateSurveyQuestionsById`, `cloneSurveyInternal`, respondent creation/resume, question DTO and the exported response path. Establish immutable assignment and safe publication on the actual lifecycle rather than assuming the project has a publish revision entity. Add a narrowly scoped new renderer version; existing versionless documents require no migration. If this boundary is broader than a reviewable change, split it into an independently tested prerequisite and leave the new rendering disabled until ready.
2. Implement a deterministic resolver with transport-independent pure geometry decision and pinned-font server validation. Record resolver/layout version and exact inputs, validate all locales/members atomically and reject invalid draft publish. Keep public payloads read-only; reject attempts to mutate resolved orientation. Test unit-level arithmetic with injected widths, and real browser geometry on the canonical 320 px shell. Establish failure behavior if pinned font assets are unavailable. Do not provision production infrastructure as part of this PR.
3. In `SurveyEdit.tsx` extend the `LikertQuestion` type and scale editor, preview both choices, show resolved layout and explanatory failure, and propagate preference through the actual existing create/update/clone/import request paths. Use server-backed preview result or an identical pinned check with server verification on publish. Test round-trip, invalid enum and conflicting shared group overrides.
4. In `MultiQuestionSurveyPage.tsx::renderLikertQuestion` and its readiness checks, select legacy vs flat renderer from immutable version, passing resolved display metadata to `LikertQuestion`. Retain old component behavior for legacy; scope CSS to versioned flat Likert wrappers so QV/QV+, Selection, Approval, Text Input and mixed groups do not change. Use the same native radio DOM in both orientations, accessible question and description, visible required group/state and reason for disabled Next, per-option exact value and anchors, explicit no-selection state, stable focus, no hidden duplicate controls. Keep respondent page navigation and order intact.
5. Verify `LikertQuestionState` and unified response reducers/selectors, save/restore and response serialization. Keep presentation metadata out of the answer object and preserve old submission/export contracts. Introduce idempotent versioned presentation metadata only under the study's approved collection policy; verify fallback exposure, reload/retry, and absence for legacy. Any new aggregate/reporting/export field needs a compatibility test.
6. Run existing client/server tests including `LikertSurvey.integration.test.tsx`, `NonQvCompletion.integration.test.tsx`, unified response reducer/selectors and survey update/clone/export tests. Add Jest/unit, real browser and integration coverage below. Render fresh desktop/phone/tablet comparison using the same unanswered fixture, and a separate restored fixture; compare styling to flat A and geometry to the fixed-orientation rules. Keep original visual-study artifacts unchanged. Report the exact files, test results, browser details, and remaining limitations, request independent review, and leave the implementation PR unmerged.

## 6. Acceptance tests for the implementation PR

| Case | Expected outcome |
|---|---|
| New flat-renderer question with 2–5 short labels; actual canonical geometry fits | Default Auto is visible; publish stores Horizontal; phone/tablet/desktop show the same orientation. |
| Same choice count, one long label or distinct long endpoint anchor | Auto selects Vertical everywhere; no clipping/ellipsis; all vertical radio centers evenly spaced. |
| Many short choices including 7, 10, 11; cell width fails target | Auto selects Vertical regardless of short text. Both odd/even scales preserve exact values. |
| Boundary cell exactly 44 px and complete labels fit, versus 44 px minus one layout quantum, and longest label exactly fits versus slightly exceeds | Deterministic decisions with exact measured geometry; no magic character limit. Confirm actual DOM and canonical box constraints. |
| Traditional Chinese, additional supported locale, RTL/bidi, long unbroken text, alternate font or failed font load | Respect authored order/direction and locale; one group resolution across all authored locales; complete labels, canonical validator reproducible; failed measurement blocks publication. |
| Explicit Horizontal with fitting and non-fitting scale | Fitting saves/publishes Horizontal. Non-fitting permits draft preview/save with warning, blocks publication; no server-side coercion or silent vertical publication. |
| Explicit Vertical with short fitting labels | Always Vertical, including wide viewport. |
| Repeated instrument group has one non-fitting member; conflicting overrides | Auto resolves Vertical for all members; conflicting settings rejected until designer reconciles; unrelated scales remain independently configured. |
| Normal responsive resize | Saved orientation, selected exact value, focus, required gating and navigation unchanged. |
| 200% text enlargement/custom font and forced Horizontal/Auto-resolved Horizontal become unreadable | Vertical fallback without hiding choices or losing selection/focus; do not switch back when widened; same group follows fallback; initial and eventual actual orientation recorded if exposure occurred; no fictitious historical values. |
| Malformed blank/duplicate/short scale, stale saved value, exact `"0"`, resumed participant, mixed types | New invalid scale fails publication; existing instrument behavior retained; stale value not treated as answered by new renderer; zero valid; other question types unchanged. |
| Existing active/published study, draft edit after publication, clone or import, restart, concurrent publish, failed validation | Legacy renderer/version intact; response resumes on assigned revision; clone/import preference preserved with fresh resolution; approval snapshot is atomic, stable, and server-authoritative; no partial publish. |
| Keyboard, pointer, focus, screen reader, forced colors and browser zoom | Native radio semantics, required group labels and response targets, no two-dimensional scrolling or hidden alternatives, no extra selected-label emphasis; manual verification in addition to tests. |
| Research metadata and export | Selected value unchanged; configured/resolved/actual orientation and revision are distinct; fallback recorded once per exposure transition; missing legacy metadata unknown. |

Compare fixed horizontal and fixed vertical versions of the same instrument in a randomized, pre-specified study before claiming equivalence; stratify relevant device classes, record actual accessibility fallback, and examine distributions (including extreme responding), completion and breakoffs, item missingness where allowed, and construct measurement as appropriate. Maintain the existing survey renderer for active instruments. This PR approves the design and test requirements only, not migration, production changes or research equivalence.
