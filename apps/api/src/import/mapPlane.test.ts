import assert from 'node:assert/strict';
import { test } from 'node:test';
import { htmlToText, mapPlaneProject, nearestColor, type PlaneDump, suggestUsername, urgencyFromPriority } from './mapPlane.ts';

let n = 0;
const newId = () => `id-${++n}`;

function dump(overrides: Partial<PlaneDump> = {}): PlaneDump {
  return {
    project: { id: 'p1', name: 'Website', identifier: 'WEB', description: '<p>Our site</p>' },
    states: [
      { id: 's-done', name: 'Done', color: '#16A34A', group: 'completed', sequence: 50 },
      { id: 's-back', name: 'Backlog', color: '#A3A3A3', group: 'backlog', sequence: 10 },
      { id: 's-prog', name: 'In Progress', color: '#F59E0B', group: 'started', sequence: 30 },
      { id: 's-triage', name: 'Triage', color: '#4E5355', group: 'triage', sequence: 5 },
    ],
    labels: [{ id: 'l1', name: 'bug' }, { id: 'l2', name: 'a, b' }],
    issues: [
      {
        id: 'i1', name: 'Parent', state: 's-prog', sequence_id: 1, sort_order: 2, priority: 'high',
        labels: ['l1', 'l2'], assignees: ['m-anna', 'm-ghost'], target_date: '2026-12-01',
        description_html: '<p>Hello <strong>world</strong> &amp; co</p><ul><li>one</li><li>two</li></ul>',
      },
      { id: 'i2', name: 'Child done', state: 's-done', sequence_id: 2, sort_order: 1, parent: 'i1' },
      { id: 'i3', name: 'Child open', state: 'missing-state', sequence_id: 3, sort_order: 3, parent: 'i1' },
    ],
    comments: new Map([['i1', [{ id: 'c1', actor: 'm-anna', created_at: '2026-01-02T10:00:00Z', comment_html: '<p>LGTM</p>' }]]]),
    modules: [{ id: 'mod1', name: 'Launch' }, { id: 'mod2', name: 'Docs' }],
    moduleIssues: new Map([['mod1', ['i1']], ['mod2', ['i1']]]),
    cycles: [{ id: 'cy1', name: 'Sprint 4' }],
    cycleIssues: new Map([['cy1', ['i1']]]),
    intake: [
      { id: 'in1', status: -2, issue_detail: { name: 'Pending request', description_html: '<p>pls</p>' } },
      { id: 'in2', status: 1, issue_detail: { name: 'Already accepted' } },
    ],
    members: [
      { id: 'm-anna', display_name: 'anna' },
      { id: 'm-ghost', display_name: 'ghost' },
      { id: 'm-me', display_name: 'me' },
    ],
    projectMembers: [{ id: 'm-me', role: 20 }, { id: 'm-bob', display_name: 'bob', role: 5 }],
    ...overrides,
  };
}

const opts = { ownerId: 'u-me', shipUsers: new Map([['m-anna', 'u-anna'], ['m-me', 'u-me'], ['m-bob', 'u-bob']]), newId };

test('nearestColor maps Plane defaults to ship colors', () => {
  assert.equal(nearestColor('#16A34A'), 'green');
  assert.equal(nearestColor('#F59E0B'), 'gold');
  assert.equal(nearestColor('#EF4444'), 'red');
  assert.equal(nearestColor('#3A3A3A'), 'gray');
  assert.equal(nearestColor('#3f76ff'), 'blue');
  assert.equal(nearestColor('nope'), 'gray');
});

test('htmlToText keeps structure readable', () => {
  assert.equal(htmlToText('<p>Hello <strong>world</strong> &amp; co</p><ul><li>one</li><li>two</li></ul>'), 'Hello world & co\n\n- one\n\n- two');
  assert.equal(htmlToText('<a href="https://x.dev">site</a><br>next'), 'site (https://x.dev)\nnext');
  assert.equal(htmlToText(null), '');
});

test('states become ordered columns, unused triage states are dropped', () => {
  const rows = mapPlaneProject(dump(), opts);
  assert.deepEqual(rows.columns.map((c) => [c.title, c.color, c.icon]), [
    ['Backlog', 'gray', 'inbox'],
    ['In Progress', 'gold', 'time'],
    ['Done', 'green', 'tick-circle'],
  ]);
});

test('work items carry labels, module, due date, assignees and a footer', () => {
  const rows = mapPlaneProject(dump(), opts);
  const parent = rows.tasks.find((t) => t.title === 'Parent')!;
  assert.equal(parent.labels, 'bug, a b, Cycle: Sprint 4');
  assert.equal(parent.urgency, 'high');
  assert.equal(rows.tasks.find((t) => t.title === 'Child done')!.urgency, 'low');
  assert.equal(parent.dueDate, '2026-12-01');
  assert.deepEqual(
    rows.taskModules.filter((row) => row.taskId === parent.id).map((row) => row.moduleId),
    rows.modules.map((module) => module.id),
  );
  assert.match(parent.description, /^Hello world & co/);
  assert.match(parent.description, /Imported from Plane: WEB-1/);
  assert.match(parent.description, /without a ship account: ghost/);
  assert.match(parent.description, /Comments from Plane —\n\nanna · 2026-01-02\nLGTM/);
  assert.deepEqual(rows.assignees.filter((a) => a.taskId === parent.id).map((a) => a.userId), ['u-anna']);
  assert.equal(rows.stats.unmatchedAssignees, 1);
});

test('sub-items stay tasks and become a checklist on the parent', () => {
  const rows = mapPlaneProject(dump(), opts);
  const parent = rows.tasks.find((t) => t.title === 'Parent')!;
  assert.deepEqual(parent.checklist.map((c) => [c.title, c.done]), [['Child done', true], ['Child open', false]]);
  const child = rows.tasks.find((t) => t.title === 'Child open')!;
  assert.equal(child.columnId, rows.columns[0]!.id, 'unknown state falls back to the first column');
  assert.match(child.description, /Sub-item of WEB-1/);
});

test('invites assignees and project members, never the owner', () => {
  const rows = mapPlaneProject(dump(), opts);
  assert.deepEqual(
    rows.invites.sort((a, b) => a.userId.localeCompare(b.userId)),
    [{ userId: 'u-anna', role: 'editor' }, { userId: 'u-bob', role: 'viewer' }],
  );
});

test('only pending intake is imported', () => {
  const rows = mapPlaneProject(dump(), opts);
  assert.deepEqual(rows.intake.map((i) => [i.title, i.description]), [['Pending request', 'pls']]);
});

test('long descriptions are truncated to the API limit', () => {
  const rows = mapPlaneProject(
    dump({ issues: [{ id: 'big', name: 'Big', description_html: '<p>' + 'x'.repeat(30_000) + '</p>' }] }),
    opts,
  );
  assert.ok(rows.tasks[0]!.description.length <= 20_000);
  assert.equal(rows.stats.truncated, 1);
});

test('suggestUsername makes a valid ship username', () => {
  const valid = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/;
  const cases: [Parameters<typeof suggestUsername>[0], string][] = [
    [{ id: '1', display_name: 'Anna Müller' }, 'anna.m.ller'],
    [{ id: '2', display_name: '', email: 'Bob.Smith@example.com' }, 'bob.smith'],
    [{ id: '3', display_name: '_x_' }, 'x.user'],
    [{ id: '4', display_name: 'a'.repeat(50) }, 'a'.repeat(32)],
    [{ id: '5' }, 'plane.user'],
  ];
  for (const [member, expected] of cases) {
    const name = suggestUsername(member);
    assert.equal(name, expected);
    assert.match(name, valid);
    assert.ok(name.length >= 3 && name.length <= 32);
  }
});

test('urgencyFromPriority maps Plane priorities, with none as low', () => {
  for (const p of ['low', 'medium', 'high', 'urgent'] as const) assert.equal(urgencyFromPriority(p), p);
  assert.equal(urgencyFromPriority('none'), 'low');
  assert.equal(urgencyFromPriority('URGENT'), 'urgent');
  assert.equal(urgencyFromPriority(null), 'low');
  assert.equal(urgencyFromPriority('critical'), 'low');
});
