import { PresenceStatus } from "../../contracts/realtimeCommunication.contract";

export interface UserPresenceState {
  userId: string;
  organizationId: string;
  status: PresenceStatus;
  customStatus?: string;
  lastActiveAt: Date;
  sockets: Set<string>;
}

export class PresenceService {
  // orgId -> (userId -> UserPresenceState)
  private readonly orgPresence = new Map<string, Map<string, UserPresenceState>>();

  /**
   * Registers a socket connection for a user.
   * If this is the user's first active connection, status becomes ONLINE.
   */
  public handleUserConnect(
    organizationId: string,
    userId: string,
    socketId: string
  ): { isFirstConnection: boolean; status: PresenceStatus } {
    let usersMap = this.orgPresence.get(organizationId);
    if (!usersMap) {
      usersMap = new Map();
      this.orgPresence.set(organizationId, usersMap);
    }

    let userState = usersMap.get(userId);
    let isFirstConnection = false;

    if (!userState) {
      isFirstConnection = true;
      userState = {
        userId,
        organizationId,
        status: "ONLINE",
        lastActiveAt: new Date(),
        sockets: new Set([socketId]),
      };
      usersMap.set(userId, userState);
    } else {
      userState.sockets.add(socketId);
      userState.lastActiveAt = new Date();
      if (userState.status === "OFFLINE") {
        userState.status = "ONLINE";
        isFirstConnection = true;
      }
    }

    return { isFirstConnection, status: userState.status };
  }

  /**
   * Deregisters a socket connection for a user.
   * If the user has no remaining sockets, status transitions to OFFLINE.
   */
  public handleUserDisconnect(
    organizationId: string,
    userId: string,
    socketId: string
  ): { isLastConnection: boolean } {
    const usersMap = this.orgPresence.get(organizationId);
    if (!usersMap) return { isLastConnection: false };

    const userState = usersMap.get(userId);
    if (!userState) return { isLastConnection: false };

    userState.sockets.delete(socketId);
    userState.lastActiveAt = new Date();

    if (userState.sockets.size === 0) {
      userState.status = "OFFLINE";
      usersMap.delete(userId); // clean up memory for offline users
      return { isLastConnection: true };
    }

    return { isLastConnection: false };
  }

  /**
   * Explicitly updates a user's presence state (ONLINE, AWAY, BUSY, OFFLINE).
   */
  public updatePresence(
    organizationId: string,
    userId: string,
    status: PresenceStatus,
    customStatus?: string
  ): { status: PresenceStatus; customStatus?: string; lastActiveAt: Date } {
    let usersMap = this.orgPresence.get(organizationId);
    if (!usersMap) {
      usersMap = new Map();
      this.orgPresence.set(organizationId, usersMap);
    }

    let userState = usersMap.get(userId);
    const now = new Date();

    if (!userState) {
      userState = {
        userId,
        organizationId,
        status,
        customStatus,
        lastActiveAt: now,
        sockets: new Set(),
      };
      usersMap.set(userId, userState);
    } else {
      userState.status = status;
      if (customStatus !== undefined) userState.customStatus = customStatus;
      userState.lastActiveAt = now;
    }

    return {
      status: userState.status,
      customStatus: userState.customStatus,
      lastActiveAt: userState.lastActiveAt,
    };
  }

  /**
   * Returns current active presence entries for an organization.
   */
  public getOrganizationPresence(
    organizationId: string
  ): Array<{
    userId: string;
    status: PresenceStatus;
    customStatus?: string;
    lastActiveAt: Date;
  }> {
    const usersMap = this.orgPresence.get(organizationId);
    if (!usersMap) return [];

    return Array.from(usersMap.values()).map((u) => ({
      userId: u.userId,
      status: u.status,
      customStatus: u.customStatus,
      lastActiveAt: u.lastActiveAt,
    }));
  }

  /**
   * Retrieves presence for a specific user within an organization.
   */
  public getUserPresence(
    organizationId: string,
    userId: string
  ): {
    userId: string;
    status: PresenceStatus;
    customStatus?: string;
    lastActiveAt: Date;
  } | null {
    const usersMap = this.orgPresence.get(organizationId);
    if (!usersMap) return null;

    const userState = usersMap.get(userId);
    if (!userState) return null;

    return {
      userId: userState.userId,
      status: userState.status,
      customStatus: userState.customStatus,
      lastActiveAt: userState.lastActiveAt,
    };
  }

  /**
   * Resets all internal presence state (for testing / cleanup).
   */
  public clearAll(): void {
    this.orgPresence.clear();
  }
}

export const presenceService = new PresenceService();
