'use strict';
const { test, expect } = require('@playwright/test');
const { makeTape, setupBasicMocks, gotoCollect } = require('./helpers');

const TWO_TAPES = [
  makeTape({ id: 'VHS-0001', title: 'Alien' }),
  makeTape({ id: 'VHS-0002', title: 'Jaws' }),
];

async function open(page, tapes) {
  await setupBasicMocks(page, { tapes });
  await gotoCollect(page);
}

test('r opens the detail modal for one of the tapes', async ({ page }) => {
  await open(page, TWO_TAPES);
  await page.keyboard.press('r');
  await expect(page.locator('#m-detail')).toBeVisible({ timeout: 3000 });
  await expect(page.locator('#d-title')).toHaveValue(/^(Alien|Jaws)$/);
});

test('a second r never repeats the previous title', async ({ page }) => {
  await open(page, TWO_TAPES);
  await page.keyboard.press('r');
  await expect(page.locator('#m-detail')).toBeVisible({ timeout: 3000 });
  const first = await page.locator('#d-title').inputValue();
  await page.click('#d-cancel');
  await expect(page.locator('#m-detail')).toBeHidden({ timeout: 2000 });
  await page.keyboard.press('r');
  await expect(page.locator('#m-detail')).toBeVisible({ timeout: 3000 });
  await expect(page.locator('#d-title')).not.toHaveValue(first);
});

test('r is ignored while the detail modal is open', async ({ page }) => {
  await open(page, TWO_TAPES);
  await page.keyboard.press('r');
  await expect(page.locator('#m-detail')).toBeVisible({ timeout: 3000 });
  const first = await page.locator('#d-title').inputValue();
  await page.keyboard.press('r');
  await expect(page.locator('#d-title')).toHaveValue(first);
});

test('r on an empty collection shows a toast and opens no modal', async ({ page }) => {
  await open(page, []);
  await page.keyboard.press('r');
  await expect(page.locator('#toast-wrap')).toContainText('No tapes to pick from.', { timeout: 3000 });
  await expect(page.locator('#m-detail')).toBeHidden();
});
