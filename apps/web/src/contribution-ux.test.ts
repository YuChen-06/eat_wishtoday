import { afterEach, describe, expect, it, vi } from 'vitest';
import { announcementDismissalKey, dismissAnnouncement, isAnnouncementDismissed, submissionStatus } from './ContributionForms';

describe('announcement dismissal', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('persists by announcement ID and revision', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    dismissAnnouncement('notice-1', 2);
    expect(isAnnouncementDismissed('notice-1', 2)).toBe(true);
    expect(isAnnouncementDismissed('notice-1', 3)).toBe(false);
    expect(announcementDismissalKey('notice-1')).toBe('eat:announcement-dismissed:notice-1');
  });
});

describe('submission status copy', () => {
  it('does not claim accepted suggestions changed the catalog', () => {
    expect(submissionStatus({ status: 'accepted', kind: 'offering_correction', mediaId: null } as never)).toBe('已受理');
    expect(submissionStatus({ status: 'accepted', kind: 'stall_wayfinding', mediaId: 'media' } as never)).toBe('照片已公开');
  });
});
