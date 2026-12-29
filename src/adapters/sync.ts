import type { SyncRepository, UserProgressState } from '../data/types';

export class NoopSyncRepository implements SyncRepository {
  async pushProgress(_state: UserProgressState): Promise<{ syncedAt: number }> {
    return { syncedAt: Date.now() };
  }

  async pullProgress(): Promise<UserProgressState | null> {
    return null;
  }
}
