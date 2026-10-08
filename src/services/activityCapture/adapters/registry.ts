import { ActivityChannel } from "../../../contracts/capturedActivity.contract";
import { AppError } from "../../../shared/error";
import { ActivityChannelAdapter } from "./base.adapter";
import { calendarActivityAdapter } from "./calendar.adapter";
import { callsActivityAdapter } from "./calls.adapter";
import { emailActivityAdapter } from "./email.adapter";
import { meetingsActivityAdapter } from "./meetings.adapter";
import { whatsAppActivityAdapter } from "./whatsapp.adapter";

export class ActivityAdapterRegistry {
  private adapters: ActivityChannelAdapter[] = [];

  constructor() {
    this.registerAdapter(emailActivityAdapter);
    this.registerAdapter(calendarActivityAdapter);
    this.registerAdapter(callsActivityAdapter);
    this.registerAdapter(meetingsActivityAdapter);
    this.registerAdapter(whatsAppActivityAdapter);
  }

  registerAdapter(adapter: ActivityChannelAdapter): void {
    this.adapters.push(adapter);
  }

  getAdapter(channelOrSource: string, payload?: unknown): ActivityChannelAdapter {
    const found = this.adapters.find((a) => a.supports(channelOrSource, payload));
    if (!found) {
      throw AppError.badRequest(
        `Unsupported activity channel or source: "${channelOrSource}". Supported channels: EMAIL, CALENDAR, CALLS, MEETINGS, WHATSAPP.`
      );
    }
    return found;
  }

  getSupportedChannels(): ActivityChannel[] {
    return Array.from(new Set(this.adapters.map((a) => a.channel)));
  }
}

export const activityAdapterRegistry = new ActivityAdapterRegistry();
