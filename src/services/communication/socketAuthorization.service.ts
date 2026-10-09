import jwt from "jsonwebtoken";
import { prisma } from "../../lib/prisma";
import { config } from "../../shared/config";
import { AppError, ErrorCode } from "../../shared/error";
import {
  channelJoinSchema,
  conversationJoinSchema,
  getChannelRoom,
  getConversationRoom,
  getDirectConversationRoom,
} from "../../contracts/realtimeCommunication.contract";

export interface AuthenticatedSocketUser {
  userId: string;
  organizationId: string;
  role: string;
}

export interface ConversationAccessResult {
  canonicalRoom: string;
  conversationType: "DIRECT" | "WHATSAPP" | "ENTITY";
}

export class SocketAuthorizationService {
  /**
   * Authenticates socket handshake JWT token and resolves the server-validated user and tenant context.
   */
  public async authenticateSocket(rawToken?: string): Promise<AuthenticatedSocketUser> {
    if (!rawToken || typeof rawToken !== "string" || !rawToken.trim()) {
      throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
    }

    const token = rawToken.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
    }

    let decoded: any;
    try {
      decoded = jwt.verify(token, config.jwtSecret);
    } catch (err: unknown) {
      if (err instanceof jwt.TokenExpiredError) {
        throw new AppError(
          ErrorCode.TOKEN_EXPIRED,
          "Your session has expired. Please log in again.",
          401
        );
      }
      throw new AppError(ErrorCode.INVALID_TOKEN, "Invalid or malformed token.", 401);
    }

    if (!decoded || typeof decoded !== "object" || !decoded.userId) {
      throw new AppError(ErrorCode.INVALID_TOKEN, "Invalid token payload.", 401);
    }

    if (decoded.tokenType && decoded.tokenType !== "access") {
      throw new AppError(
        ErrorCode.INVALID_TOKEN,
        "Invalid token type. Access token required.",
        401
      );
    }

    // Verify user in PostgreSQL - DB is source of truth for active state and organizationId
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        isActive: true,
        isSuspended: true,
        organizationId: true,
        role: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError(ErrorCode.USER_NOT_FOUND, "User not found.", 401);
    }

    if (!user.isActive || user.isSuspended) {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        "Account is inactive or suspended. Please contact support.",
        401
      );
    }

    if (!user.organizationId) {
      throw new AppError(
        ErrorCode.ORGANIZATION_REQUIRED,
        "User is not assigned to an active organization.",
        403
      );
    }

    return {
      userId: user.id,
      organizationId: user.organizationId,
      role: user.role?.name || decoded.role || "MEMBER",
    };
  }

  /**
   * Authorizes channel join access. Validates channel identifier and ensures tenant context.
   */
  public async authorizeChannelAccess(params: {
    userId: string;
    organizationId: string;
    channel: string;
  }): Promise<{ room: string; channel: string }> {
    const parsed = channelJoinSchema.safeParse({ channel: params.channel });
    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid channel identifier",
        400
      );
    }

    const normalizedChannel = parsed.data.channel.toLowerCase();

    // Verify channel in database if it exists (enforce cross-tenant isolation and private channel membership)
    const dbChannel = prisma.channel
      ? await prisma.channel.findFirst({
          where: {
            OR: [
              { id: parsed.data.channel },
              { name: { equals: normalizedChannel, mode: "insensitive" } },
              { slug: { equals: normalizedChannel, mode: "insensitive" } },
            ],
          },
          select: {
            id: true,
            organizationId: true,
            visibility: true,
          },
        })
      : null;

    if (dbChannel) {
      if (dbChannel.organizationId !== params.organizationId) {
        throw new AppError(
          ErrorCode.CROSS_TENANT_FORBIDDEN,
          "Channel belongs to a different organization.",
          403
        );
      }

      if (dbChannel.visibility === "PRIVATE") {
        const membership = prisma.channelMember
          ? await prisma.channelMember.findFirst({
              where: {
                channelId: dbChannel.id,
                organizationId: params.organizationId,
                userId: params.userId,
              },
            })
          : null;

        if (!membership) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            "Private channel access requires channel membership.",
            403
          );
        }
      }
    }

    const room = getChannelRoom(params.organizationId, normalizedChannel);
    return { room, channel: normalizedChannel };
  }

  /**
   * Authorizes conversation room access.
   * Supports:
   * 1. Direct 1-on-1 team user conversations by recipient userId
   * 2. Direct 1-on-1 team user conversations by composite userId pair (`userA:userB`)
   * 3. WhatsApp conversations by WhatsApp conversation ID
   */
  public async authorizeConversationAccess(params: {
    userId: string;
    organizationId: string;
    conversationId: string;
  }): Promise<ConversationAccessResult> {
    const parsed = conversationJoinSchema.safeParse({
      conversationId: params.conversationId,
    });
    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid conversation identifier",
        400
      );
    }

    const convId = parsed.data.conversationId.trim();

    // Check 1: Composite user pair (`userA:userB`)
    if (convId.includes(":")) {
      const parts = convId.split(":");
      if (parts.length === 2) {
        const [u1, u2] = parts;
        if (params.userId !== u1 && params.userId !== u2) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            "You are not a participant in this conversation.",
            403
          );
        }
        const otherUserId = params.userId === u1 ? u2 : u1;
        const otherUser = await prisma.user.findUnique({
          where: { id: otherUserId },
          select: { id: true, organizationId: true, isActive: true },
        });

        if (!otherUser || otherUser.organizationId !== params.organizationId || !otherUser.isActive) {
          throw new AppError(
            ErrorCode.CROSS_TENANT_FORBIDDEN,
            "Participant does not belong to your organization or is inactive.",
            403
          );
        }

        return {
          canonicalRoom: getDirectConversationRoom(params.organizationId, u1, u2),
          conversationType: "DIRECT",
        };
      }
    }

    // Check 2: Direct user conversation (where convId is the other user's ID)
    const directPeer = await prisma.user.findUnique({
      where: { id: convId },
      select: { id: true, organizationId: true, isActive: true },
    });

    if (directPeer) {
      if (directPeer.organizationId !== params.organizationId) {
        throw new AppError(
          ErrorCode.CROSS_TENANT_FORBIDDEN,
          "User belongs to a different organization.",
          403
        );
      }
      if (!directPeer.isActive) {
        throw new AppError(ErrorCode.BAD_REQUEST, "User account is inactive.", 400);
      }
      return {
        canonicalRoom: getDirectConversationRoom(
          params.organizationId,
          params.userId,
          directPeer.id
        ),
        conversationType: "DIRECT",
      };
    }

    // Check 3: WhatsApp conversation
    const whatsAppConv = await prisma.whatsAppConversation.findUnique({
      where: { id: convId },
      select: { id: true, organizationId: true },
    });

    if (whatsAppConv) {
      if (whatsAppConv.organizationId !== params.organizationId) {
        throw new AppError(
          ErrorCode.CROSS_TENANT_FORBIDDEN,
          "Conversation belongs to a different organization.",
          403
        );
      }
      return {
        canonicalRoom: getConversationRoom(params.organizationId, whatsAppConv.id),
        conversationType: "WHATSAPP",
      };
    }

    // Check 4: Team Conversation model (Direct or Group)
    const dbConv = prisma.conversation
      ? await prisma.conversation.findUnique({
          where: { id: convId },
          select: {
            id: true,
            organizationId: true,
            members: {
              where: { userId: params.userId },
              select: { id: true },
            },
          },
        })
      : null;

    if (dbConv) {
      if (dbConv.organizationId !== params.organizationId) {
        throw new AppError(
          ErrorCode.CROSS_TENANT_FORBIDDEN,
          "Conversation belongs to a different organization.",
          403
        );
      }

      if (dbConv.members.length === 0) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          "You are not a member of this conversation.",
          403
        );
      }

      return {
        canonicalRoom: getConversationRoom(params.organizationId, dbConv.id),
        conversationType: "DIRECT",
      };
    }

    // If none found:
    throw new AppError(
      ErrorCode.NOT_FOUND,
      "Conversation not found or access denied.",
      404
    );
  }
}

export const socketAuthorizationService = new SocketAuthorizationService();
