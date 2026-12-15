/* global document */

const examples = {
  atlas: {
    name: 'atlas-api',
    handoff: {
      kind: 'Handoff',
      title: 'Finish webhook retry tests',
      summary:
        'The retry queue is in place. Delivery and duplicate-event tests pass. The rate-limit case is still open.',
      next: [
        'Cover HTTP 429 using a fake clock.',
        'Confirm that retry delay respects Retry-After.',
      ],
      files: 'src/webhooks/retry.test.ts · feature/webhooks',
    },
    records: [
      {
        kind: 'Decision',
        title: 'Use an outbox for webhook delivery',
        summary:
          'The outbox commits the event with the database change. The worker retries delivery with the same event ID.',
      },
      {
        kind: 'Session',
        title: 'Implemented the delivery queue',
        summary: 'Added retry jitter and verified duplicate event IDs with 12 passing tests.',
      },
    ],
  },
  ledger: {
    name: 'ledger-worker',
    handoff: {
      kind: 'Handoff',
      title: 'Verify the dry-run reconciliation',
      summary:
        'The debit/credit comparison works for the sample imports. The remaining check is how rounding differences are reported.',
      next: [
        'Add a fixture for a one-cent rounding difference.',
        'Check the dry-run report for the affected account.',
      ],
      files: 'src/reconcile/report.test.ts · feature/reconcile',
    },
    records: [
      {
        kind: 'Decision',
        title: 'Keep currency amounts in integer cents',
        summary: 'Integer cents prevent floating-point drift during reconciliation.',
      },
      {
        kind: 'Session',
        title: 'Added a dry-run command',
        summary: 'The command reports discrepancies without writing to the ledger.',
      },
    ],
  },
};

const ui = Object.fromEntries(
  [
    'project',
    'agent',
    'reset',
    'publish',
    'search',
    'query',
    'project-title',
    'result-count',
    'notice',
    'records',
  ].map((id) => [id, document.getElementById(id)]),
);
const handoffs = new Map();
let query = '';
let selected = '';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function announce(text = '') {
  ui.notice.textContent = text;
}

function render() {
  const project = examples[ui.project.value];
  const handoff = handoffs.get(ui.project.value);
  const records = (handoff ? [handoff, ...project.records] : project.records).filter((record) =>
    `${record.title} ${record.summary}`.toLowerCase().includes(query),
  );
  ui['project-title'].textContent = project.name;
  ui['result-count'].textContent =
    `${records.length} ${records.length === 1 ? 'record' : 'records'}`;
  ui.records.replaceChildren(...records.map(renderRecord));
  if (records.length === 0) ui.records.append(element('p', 'No matching records.'));
  ui.publish.disabled = Boolean(handoff);
}

function renderRecord(record) {
  const details = element('details', '', 'record');
  details.open = selected === record.title;
  const summary = element('summary');
  summary.append(element('span', record.kind, 'tag'), element('strong', record.title));
  if (record.status) summary.append(element('span', record.status, 'tag'));
  const body = element('div', '', 'record-body');
  body.append(element('p', record.summary));
  if (record.kind === 'Handoff') {
    body.append(element('p', `Published by ${record.author} · ${record.files}`));
    const steps = element('ul');
    steps.append(...record.next.map((step) => element('li', step)));
    body.append(steps);
    if (record.status === 'pending' && record.author !== ui.agent.value) {
      body.append(
        action(
          'Claim handoff',
          () => {
            record.status = 'claimed';
            record.owner = ui.agent.value;
            announce(`${record.owner} claimed the handoff.`);
          },
          record,
        ),
      );
    } else if (record.status === 'pending')
      body.append(element('p', 'Switch agents to claim the handoff.'));
    if (record.status === 'claimed' && record.owner === ui.agent.value) {
      body.append(
        action(
          'Complete',
          () => {
            record.status = 'completed';
            announce(`${record.owner} completed the sample handoff.`);
          },
          record,
        ),
        action(
          'Release',
          () => {
            record.status = 'pending';
            announce('Handoff released.');
          },
          record,
        ),
      );
    } else if (record.status === 'claimed')
      body.append(element('p', `Claimed by ${record.owner}.`));
  }
  details.append(summary, body);
  return details;
}

function action(label, change, record) {
  const button = element('button', label);
  button.type = 'button';
  button.addEventListener('click', () => {
    change();
    selected = record.title;
    render();
    ui.records.querySelector('details[open] summary')?.focus();
  });
  return button;
}

ui.publish.addEventListener('click', () => {
  const record = {
    ...examples[ui.project.value].handoff,
    status: 'pending',
    author: ui.agent.value,
  };
  handoffs.set(ui.project.value, record);
  selected = record.title;
  query = ui.query.value = '';
  announce(`${record.author} published a handoff.`);
  render();
  ui.agent.focus();
});
ui.agent.addEventListener('change', render);
ui.project.addEventListener('change', () => {
  selected = query = ui.query.value = '';
  announce();
  render();
});
ui.search.addEventListener('submit', (event) => {
  event.preventDefault();
  query = ui.query.value.trim().toLowerCase();
  selected = '';
  render();
  announce(query ? `Showing matches for “${query}”.` : 'Showing all project records.');
});
ui.reset.addEventListener('click', () => {
  handoffs.clear();
  selected = query = ui.query.value = '';
  ui.project.value = 'atlas';
  ui.agent.value = 'Codex';
  announce('Demo reset.');
  render();
});
render();
