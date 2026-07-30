import { google } from "googleapis";
import { prisma } from "../lib/prisma";
import crypto from "crypto";

export type MeetingProvider = "GOOGLE_MEET" | "ZOOM" | "TEAMS";

function getOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
}

async function getAuthorizedGoogleClientForUser(userId: string) {
  const account = await prisma.emailAccount.findUnique({
    where: { userId_provider: { userId, provider: "GMAIL" } },
  });

  if (!account) {
    throw new Error(
      "No connected Google account found for this user. Connect Gmail via POST /email/oauth/gmail/connect to enable real Google Meet link generation."
    );
  }

  const client = getOAuthClient();
  client.setCredentials({
    access_token: account.accessToken,
    refresh_token: account.refreshToken,
    expiry_date: account.tokenExpiresAt.getTime(),
  });

  if (account.tokenExpiresAt.getTime() <= Date.now()) {
    const { credentials } = await client.refreshAccessToken();
    client.setCredentials(credentials);
    await prisma.emailAccount.update({
      where: { id: account.id },
      data: {
        accessToken: credentials.access_token ?? account.accessToken,
        tokenExpiresAt: credentials.expiry_date ? new Date(credentials.expiry_date) : account.tokenExpiresAt,
      },
    });
  }

  return client;
}

// Creates a real Google Meet link by creating a Google Calendar event with
// conferenceData requested. Requires the user to have a connected Google
// account with calendar scope granted (see GMAIL_SCOPES in googleOAuth.ts).
async function createGoogleMeetLink(
  userId: string,
  title: string,
  startTime: Date,
  endTime: Date,
  attendeeEmails: string[]
): Promise<string> {
  const client = await getAuthorizedGoogleClientForUser(userId);
  const calendar = google.calendar({ version: "v3", auth: client });

  const response = await calendar.events.insert({
    calendarId: "primary",
    conferenceDataVersion: 1,
    requestBody: {
      summary: title,
      start: { dateTime: startTime.toISOString() },
      end: { dateTime: endTime.toISOString() },
      attendees: attendeeEmails.map((email) => ({ email })),
      conferenceData: {
        createRequest: {
          requestId: crypto.randomUUID(),
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      },
    },
  });

  const meetLink = response.data.conferenceData?.entryPoints?.find(
    (ep) => ep.entryPointType === "video"
  )?.uri;

  if (!meetLink) {
    throw new Error("Google Calendar did not return a Meet link in the event response.");
  }

  return meetLink;
}

// Zoom and Teams don't have OAuth credentials configured in this environment
// yet. This generates a stable, uniquely-identifiable placeholder link so
// the meeting workflow (storage, retrieval, joinUrl field) works end-to-end
// now, and can be swapped for a real Zoom/Teams API call once those OAuth
// integrations are built — same pattern as this codebase's other provider
// stubs (e.g. the email sync stub before real Gmail integration landed).
function createStubProviderLink(provider: "ZOOM" | "TEAMS"): string {
  const id = crypto.randomBytes(8).toString("hex");
  if (provider === "ZOOM") {
    return `https://zoom.us/j/${id}`;
  }
  return `https://teams.microsoft.com/l/meetup-join/${id}`;
}

export async function generateJoinLink(
  provider: MeetingProvider,
  userId: string,
  title: string,
  startTime: Date,
  endTime: Date,
  attendeeEmails: string[]
): Promise<string> {
  if (provider === "GOOGLE_MEET") {
    return createGoogleMeetLink(userId, title, startTime, endTime, attendeeEmails);
  }
  return createStubProviderLink(provider);
}