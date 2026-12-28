import { DurableObject } from 'cloudflare:workers';
import type { LobbiesListResponse, VerifyLobbyCodeResponse } from '@scommessata/engine';
import {
  LobbyDirectoryController,
  SqlLobbyDirectoryStorage,
  type RegisterLobbyInput,
  type RegisterLobbyResult,
  type UpsertLobbyInput,
  type UpsertLobbyResult,
} from './lobbyDirectoryController.js';

export const LOBBY_DIRECTORY_SINGLETON_NAME = 'global';

/**
 * Singleton SQLite-backed Durable Object maintaining the central registry of active
 * public and private Scommessata lobbies.
 */
export class LobbyDirectory extends DurableObject<unknown> {
  private readonly controller: LobbyDirectoryController;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    this.controller = new LobbyDirectoryController(
      new SqlLobbyDirectoryStorage(ctx.storage.sql),
    );
  }

  private async syncAlarm(): Promise<void> {
    const nextExpiryMs = this.controller.getNextExpiryMs();
    const existingAlarm = await this.ctx.storage.getAlarm();

    if (nextExpiryMs === null) {
      if (existingAlarm !== null) {
        await this.ctx.storage.deleteAlarm();
      }
      return;
    }

    const targetMs = Math.max(Date.now() + 1_000, nextExpiryMs);
    if (existingAlarm === null || Math.abs(existingAlarm - targetMs) > 1_000) {
      await this.ctx.storage.setAlarm(targetMs);
    }
  }

  public async registerLobby(input: RegisterLobbyInput): Promise<RegisterLobbyResult> {
    const result = this.controller.registerLobby(input);
    await this.syncAlarm();
    return result;
  }

  public async upsertLobby(input: UpsertLobbyInput): Promise<UpsertLobbyResult> {
    const result = this.controller.upsertLobby(input);
    await this.syncAlarm();
    return result;
  }

  public async unregisterLobby(roomCode: string): Promise<{ removed: boolean }> {
    const result = this.controller.unregisterLobby(roomCode);
    await this.syncAlarm();
    return result;
  }

  public async listLobbies(): Promise<LobbiesListResponse> {
    const result = this.controller.listLobbies();
    await this.syncAlarm();
    return result;
  }

  public async verifyLobbyCode(input: {
    lobbyId: string;
    roomCode: string;
  }): Promise<VerifyLobbyCodeResponse> {
    const result = this.controller.verifyLobbyCode(input);
    await this.syncAlarm();
    return result;
  }

  override async alarm(): Promise<void> {
    this.controller.pruneExpired();
    await this.syncAlarm();
  }

  override fetch(): Response {
    return new Response('Not Found', { status: 404 });
  }
}
