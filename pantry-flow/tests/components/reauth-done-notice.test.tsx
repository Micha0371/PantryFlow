import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { ReauthDoneNotice } from '../../components/ReauthDoneNotice';
import { armReauthDone, disarmReauthDone, takeReauthDone } from '../../lib/reauth-notice';
import { en } from '../../lib/i18n/en';

const mockAnnounce = jest.fn();
jest.mock('@/lib/accessibility', () => ({ announce: (m: string) => mockAnnounce(m) }));
jest.mock('@/lib/i18n', () => {
  const { en: catalogue } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: (key: string) => catalogue[key] ?? key }) };
});

beforeEach(() => { disarmReauthDone(); mockAnnounce.mockReset(); });

test('shows nothing unless a re-authentication armed it', async () => {
  await render(<ReauthDoneNotice />);
  expect(screen.queryByTestId('pantry-reauth-done')).toBeNull();
  expect(mockAnnounce).not.toHaveBeenCalled();
});

test('shows reauth_done once, announced once, and a later mount does not repeat it', async () => {
  armReauthDone();
  const first = await render(<ReauthDoneNotice />);
  expect(screen.getByTestId('pantry-reauth-done').props.children).toBe(en.reauth_done);
  expect(mockAnnounce).toHaveBeenCalledTimes(1);
  expect(mockAnnounce).toHaveBeenCalledWith(en.reauth_done);
  expect(takeReauthDone()).toBe(false);
  await first.rerender(<ReauthDoneNotice key="again" />);
  expect(screen.queryByTestId('pantry-reauth-done')).toBeNull();
  expect(mockAnnounce).toHaveBeenCalledTimes(1);
});
