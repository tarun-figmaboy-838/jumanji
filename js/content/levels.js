// =====================================================================
// LEVELS - the single source of question content and the run before each gate.
// Words live in locales/locales.json (keys below); this file holds structure only.
//
//   question   key of the question line (narrated, shown on the door)
//   given      key of an extra given line shown under the question (optional)
//   choices    three choice descriptors, shown in this order (A, B, C):
//                { tri: [a, b, c], unit: 'cm' }      a triangle diagram with side labels  (layout "triple")
//                { angles: [p, q, r] }                a triangle diagram with angle labels (layout "triple")
//                { value: 70, unit: 'deg' | 'cm' }    a value label
//                { key: 'c3.0' }                      a locale key label
//   answer     index 0..2 of the correct choice (implementation key: never shown before solved)
//   diagram    id of the main diagram in js/ui/diagrams.js (layout "single"), or null
//   hints      [first hint key, second hint key]; highlight = diagram parts the second hint lights up
//   explain    key of the worked explanation shown with the check mark
//   run        the approach BEFORE this gate: target seconds, cruise speed (m/s), obstacles by contact time
//   opening    mechanism id in js/world/mechanisms.js
// To change a question: edit its keys in locales.json and its numbers here, then run
//   python3 tools/check_content.py   (verifies geometry, key order and locale keys)
// =====================================================================

export const ANSWER_KEY = 'AABBBAAC'; // checked by tools/tests: must match the answers below

export const LEVELS = [
  {
    id: 1, name: 'sealName.0', layout: 'triple',
    question: 'q1', given: null,
    choices: [{ tri: [5, 5, 5], unit: 'cm' }, { tri: [5, 5, 8], unit: 'cm' }, { tri: [4, 5, 6], unit: 'cm' }],
    answer: 0, diagram: null,
    hints: ['h1a', 'h1b'], highlight: ['sides'],
    explain: 'e1',
    run: { kind: 'practice' },
    opening: 'splitStone',
  },
  {
    id: 2, name: 'sealName.1', layout: 'triple',
    question: 'q2', given: null,
    choices: [{ angles: [50, 50, 80] }, { angles: [40, 60, 80] }, { angles: [70, 80, 30] }],
    answer: 0, diagram: null,
    hints: ['h2a', 'h2b'], highlight: ['angles'],
    explain: 'e2',
    run: { seconds: 9, speed: 4.4, instruction: 'run2', obstacles: [
      { type: 'pane', t: 3.6, x: 0 },
      { type: 'pane', t: 6.4, x: 0 },
    ] },
    opening: 'rootCourt',
  },
  {
    id: 3, name: 'sealName.2', layout: 'single',
    question: 'q3', given: null,
    choices: [{ key: 'c3.0' }, { key: 'c3.1' }, { key: 'c3.2' }],
    answer: 1, diagram: 'hypotenuse',
    hints: ['h3a', 'h3b'], highlight: ['rightAngle', 'sideB'],
    explain: 'e3',
    run: { seconds: 10, speed: 4.4, instruction: 'run3', obstacles: [
      { type: 'hanging', t: 3.5, x: -0.75 },
      { type: 'hanging', t: 5.4, x: 0.75 },
      { type: 'hanging', t: 7.3, x: -0.75 },
    ] },
    opening: 'skyBridge',
  },
  {
    id: 4, name: 'sealName.3', layout: 'single',
    question: 'q4', given: 'q4Given',
    choices: [{ value: 40, unit: 'deg' }, { value: 70, unit: 'deg' }, { value: 80, unit: 'deg' }],
    answer: 1, diagram: 'isoscelesApex',
    hints: ['h4a', 'h4b'], highlight: ['ticks', 'baseAngles'],
    explain: 'e4',
    run: { seconds: 9, speed: 4.4, instruction: 'run4', obstacles: [
      { type: 'slider', t: 5.0, x: 0, period: 3.2 },
    ] },
    opening: 'windGallery',
  },
  {
    id: 5, name: 'sealName.4', layout: 'single',
    question: 'q5', given: 'q5Given',
    choices: [{ value: 18, unit: 'cm' }, { value: 27, unit: 'cm' }, { value: 36, unit: 'cm' }],
    answer: 1, diagram: 'equilateralTicks',
    hints: ['h5a', 'h5b'], highlight: ['ticks'],
    explain: 'e5',
    run: { seconds: 11, speed: 4.4, instruction: 'run5', obstacles: [
      { type: 'shutter', t: 5.0, side: -1, period: 3.6 },
      { type: 'shutter', t: 6.6, side: 1, period: 3.6 },
    ] },
    opening: 'sunWheel',
  },
  {
    id: 6, name: 'sealName.5', layout: 'single',
    question: 'q6', given: 'q6Given',
    choices: [{ value: 30, unit: 'deg' }, { value: 45, unit: 'deg' }, { value: 60, unit: 'deg' }],
    answer: 0, diagram: 'rightSplit',
    hints: ['h6a', 'h6b'], highlight: ['abd', 'rightAngle'],
    explain: 'e6',
    run: { seconds: 11, speed: 4.4, instruction: 'run6', obstacles: [
      { type: 'arms', t: 6.0, side: -1, rpm: 13 },
    ] },
    opening: 'lotusVault',
  },
  {
    id: 7, name: 'sealName.6', layout: 'single',
    question: 'q7', given: 'q7Given',
    choices: [{ value: 10, unit: 'cm' }, { value: 12, unit: 'cm' }, { value: 14, unit: 'cm' }],
    answer: 0, diagram: 'pythagorasHyp',
    hints: ['h7a', 'h7b'], highlight: ['legs', 'rightAngle'],
    explain: 'e7',
    run: { seconds: 13, speed: 4.4, instruction: 'run7', obstacles: [
      { type: 'pane', t: 3.5, x: 0 },
      { type: 'slider', t: 6.0, x: 0, period: 3.0 },
      { type: 'arms', t: 9.0, side: 1, rpm: 14 },
    ] },
    opening: 'riverSteps',
  },
  {
    id: 8, name: 'sealName.7', layout: 'single',
    question: 'q8', given: 'q8Given',
    choices: [{ value: 8, unit: 'cm' }, { value: 10, unit: 'cm' }, { value: 12, unit: 'cm' }],
    answer: 2, diagram: 'pythagorasLeg',
    hints: ['h8a', 'h8b'], highlight: ['legs', 'hyp'],
    explain: 'e8',
    run: { seconds: 13, speed: 5.1, instruction: 'run8', motion: 1.2, obstacles: [
      { type: 'pane', t: 3.3, x: 0 },
      { type: 'slider', t: 5.8, x: 0, period: 2.6 },
      { type: 'arms', t: 8.8, side: 1, rpm: 16 },
    ] },
    opening: 'dawnSanctuary',
  },
];

/** Contact-time rules every run must satisfy (checked in tools/tests). */
export const RUN_RULES = { accel: 0.8, decel: 0.8, clearBeforeDecel: 1.0, minGap: 1.5 };
