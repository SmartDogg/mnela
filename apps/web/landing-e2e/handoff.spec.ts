import { expect, test } from '@playwright/test';

test('passes a synthetic handoff between agents and isolates project searches', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Publish sample handoff' }).click();
  await expect(page.getByRole('status')).toHaveText('Codex published a handoff.');
  await page.getByLabel('Agent', { exact: true }).selectOption('Claude Code');
  await page.getByRole('button', { name: 'Claim handoff' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Claude Code completed the sample handoff.');
  await page.getByLabel('Project', { exact: true }).selectOption('ledger');
  await expect(page.getByText('Finish webhook retry tests')).toHaveCount(0);
  await page.getByRole('searchbox').fill('integer');
  await page.getByRole('button', { name: 'Run search' }).click();
  await expect(page.getByText('Keep currency amounts in integer cents')).toBeVisible();
  await expect(page.getByText('Added a dry-run command')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(page.getByLabel('Agent', { exact: true })).toHaveValue('Codex');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
