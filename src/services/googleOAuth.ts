import { google } from "googleapis";

const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/calendar.events",
];

function getOAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error(
      "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI must be set"
    );
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

/**
 * Encode organizationId + userId into an opaque state param.
 * There's no server session to tie the callback back to the request,
 * so we carry the identifiers through Google's redirect instead.
 */
export function encodeOAuthState(organizationId: string, userId: string) {
  return Buffer.from(JSON.stringify({ organizationId, userId })).toString(
    "base64url"
  );
}

export function decodeOAuthState(state: string): {
  organizationId: string;
  userId: string;
} {
  try {
    const decoded = Buffer.from(state, "base64url").toString("utf-8");
    const parsed = JSON.parse(decoded);
    if (!parsed.organizationId || !parsed.userId) {
      throw new Error("Malformed state payload");
    }
    return parsed;
  } catch {
    throw new Error("Invalid or corrupted OAuth state");
  }
}

export function getGoogleAuthUrl(state: string) {
  const client = getOAuthClient();
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent", // ensures refresh_token is returned even on repeat connects
    scope: GMAIL_SCOPES,
    state,
  });
}

export async function exchangeCodeForTokens(code: string) {
  const client = getOAuthClient();
  const { tokens } = await client.getToken(code);

  if (!tokens.access_token || !tokens.refresh_token) {
    throw new Error(
      "Google did not return an access_token/refresh_token. The user may need to revoke prior access and reconnect."
    );
  }

  client.setCredentials(tokens);

  const oauth2 = google.oauth2({ version: "v2", auth: client });
  const { data: profile } = await oauth2.userinfo.get();

  if (!profile.email) {
    throw new Error("Could not determine Gmail address from userinfo");
  }

  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: tokens.expiry_date
      ? new Date(tokens.expiry_date)
      : new Date(Date.now() + 3600 * 1000),
    scope: tokens.scope ?? null,
    emailAddress: profile.email,
  };
}